import { it } from "node:test";
import assert from "node:assert/strict";
import {
  compareReturnWords, matchesReturnVoiceWindow, previewReturnSlot, returnCadence, returnConforms, returnCueSlip, returnLineGaps, returnScenePauses, returnSpeakerCue, returnTiming, returnWindows, topviewFrame,
  applyTimelineCommands, redoTimelineHistory, returnGroupSlip, returnPictureEdits, returnPictureProposals, returnSlotConform, returnTailFrames, seedEmptyPictureTimeline, undoTimelineHistory,
  DialogueTimingIntentSchema, returnDialogue, returnSpeechWindow, ReturnSyncReviewSchema, type ProductionBundle, type Take, type TakeRequest, type TimelineClip,
  syncRepairReading, type ReturnSlot, type TakeDialogueCue,
} from "../src/index.js";

function slot(clipId: string, takeStart: number, takeEnd: number, sceneStart: number, from = takeStart, to = takeEnd): ReturnSlot {
  return { clipId, shotId: "sh_" + clipId, takeStart, takeEnd, sceneStart,
    startFrame: 300 + sceneStart, endFrame: 300 + sceneStart + takeEnd - takeStart,
    picture: clipId + ".png", segmentId: "tk_" + clipId,
    filed: { inSec: from / 24, outSec: to / 24, cut: { planned: { inSec: takeStart / 24, outSec: takeEnd / 24 },
      in: "cut", out: "cut" } } };
}
const scan = (frames: number, ...cuts: number[]) => ({ durationSec: frames / 24, cuts: cuts.map(at => at / 24) });
const guide = (startFrame: number, text = "Wait"): TakeDialogueCue => ({
  performanceId: "reading", speaker: "Ife", text, startFrame, endFrame: startFrame + 12, wholeReading: true,
});
const word = (frame: number, text = "Wait") => ({ frame, endFrame: frame + 6, text, probability: .95 });

it("uses only the ordered, measured tail when all picture cuts agree (#3827)", () => {
  const pieces = [slot("a", 0, 48, 12, 0, 54), slot("b", 48, 96, 60, 54, 102), slot("c", 96, 136, 108, 102, 142)];
  const request = { pieces, frameRate: 24, durationFrames: 136, tailFrames: 8 };
  const measured = scan(144, 54, 102);
  assert.equal(returnTailFrames(request, measured), 6);
  for (const other of [null, scan(141, 54, 102), scan(144, 54), scan(144, 54, 102, 143), scan(144, 54, 105),
    scan(144, 54.1, 102), scan(150, 57, 105), scan(144, 47, 95)]) {
    assert.equal(returnTailFrames(request, other), 0);
  }
  const dialogue = compareReturnWords([guide(60)], [word(62)]);
  const preview = (slots: ReturnSlot[]) => returnPictureProposals({
    slots, cuts: [54, 102], fps: 24, info: { hasAudio: true, hasVideo: true, durationSec: 6 },
    findings: [{ frame: 54, message: "Cut moved from frame 48" }],
    dialogue, mapping: returnWindows(slots, measured, 24, 6), tailSlip: returnTailFrames(request, measured),
  });
  assert.equal(preview(pieces)[0]?.sourceIn, 6, "do not follow a two-frame speech offset under the masters");
  assert.deepEqual(preview(pieces)[0]?.moves, []);
  assert.deepEqual(preview([...pieces.slice(0, 2), slot("c", 96, 136, 108, 102, 136)]), []);
  const gap = pieces.map((piece, i) => i === 2 ? { ...piece, sceneStart: 109 } : piece);
  assert.equal(returnTailFrames({ ...request, pieces: gap }, measured), 0);
  const { windows } = returnWindows(pieces, measured, 24, 6);
  assert.deepEqual(returnGroupSlip(windows, 6)?.slots.map(s => [s.sceneStart, s.takeStart, s.takeEnd]),
    [[12, 6, 54], [60, 54, 102], [108, 102, 142]]);
  assert.equal(returnGroupSlip(windows, 5), null);
  assert.equal(returnGroupSlip(windows.map((w, i) => i === 2 ? { ...w, sourceEnd: 141 } : w), 6), null);
  assert.equal(returnGroupSlip(windows.map((w, i) => i === 2 ? { ...w, sceneStart: 109 } : w), 6), null);
});

it("reserves only ordered, complete frames for checked speech (#3827)", () => {
  const pieces = [slot("a", 0, 48, 12), slot("b", 48, 96, 60)];
  const order = { pieces, frameRate: 24, durationFrames: 96, tailFrames: 6, sound: "checked-return-or-master" } as const;
  assert.equal(returnTailFrames(order, scan(104, 48)), 0, "no camera trim");
  assert.equal(returnTailFrames(order, scan(104, 48), "file"), 6);
  assert.equal(returnTailFrames(order, scan(99.75, 48), "file"), 3);
  assert.equal(returnTailFrames(order, scan(102, 51), "file"), 6);
  assert.equal(returnTailFrames({ ...order, sound: "local-master" }, scan(102, 51), "file"), 3);
  assert.equal(returnTailFrames(order, scan(102, 45)), 0, "an early cut cannot supply a head trim");
  assert.equal(returnTailFrames(order, scan(102, 45), "file"), 6);
  assert.equal(returnTailFrames({ ...order, sound: "local-master" }, scan(102, 45), "file"), 0);
  for (const other of [null, scan(102), scan(102, 41), scan(102, 48.1), scan(102, 48, 97), scan(95, 48)]) {
    assert.equal(returnTailFrames(order, other, "file"), 0);
  }
  const gap = [pieces[0]!, { ...pieces[1]!, sceneStart: 61 }];
  assert.equal(returnTailFrames({ ...order, pieces: gap }, scan(102, 48), "file"), 0);
});

it("uses only the filed tail needed by every measured voice across early and late cuts (#3827)", () => {
  const pieces = [slot("a", 0, 48, 12, 0, 54), slot("b", 48, 96, 60, 54, 102)];
  const { windows } = returnWindows(pieces, scan(102, 54), 24, 102 / 24);
  const voices = (a: number, b = a) => {
    const dialogue = compareReturnWords([guide(12), guide(65, "Yes")], [word(12 + a), word(65 + b, "Yes")]);
    for (const cue of dialogue.cues) cue.master = { firstWordFrame: cue.startFrame, lastWordEnd: cue.startFrame + 6 };
    return dialogue;
  };
  for (let start = 0; start < 6; start++) {
    const edit = returnGroupSlip(windows, 6, voices(start));
    assert.deepEqual(edit?.slots.map(s => [s.sceneStart, s.takeStart, s.takeEnd]),
      [[12, start, 54], [66 - start, 54, 96 + start]]);
    assert.deepEqual(edit?.lines?.map(line => line.delta), [0, 0]);
  }
  const aligned = returnWindows([slot("a", 0, 48, 12), slot("b", 48, 96, 60, 48, 102)], scan(102, 48), 24, 102 / 24);
  assert.equal(returnGroupSlip(aligned.windows, 0, voices(3), 6)?.sourceIn, 3);
  assert.equal(returnGroupSlip(aligned.windows, 0, voices(3), 2)?.sourceIn, 0, "the file owns only two spare frames");
  assert.equal(returnGroupSlip(aligned.windows, 0, voices(7), 8)?.sourceIn, 0, "the measured file ends first");
  const early = returnWindows([slot("a", 0, 48, 12, 0, 45), slot("b", 48, 96, 60, 45, 102)], scan(102, 45), 24, 102 / 24);
  assert.equal(returnGroupSlip(early.windows, 0, voices(3)), null, "no filed tail");
  assert.equal(returnGroupSlip(early.windows, 0, voices(3), 6)?.sourceIn, 3);
  assert.equal(returnGroupSlip(early.windows, 0, voices(0), 6)?.sourceIn, 0);
  const uncertain = voices(3), partial = voices(3), clipped = voices(3);
  uncertain.heard[1]!.probability = .49;
  delete partial.cues[0]!.master;
  clipped.cues[1]!.lastWordEnd = 81;
  for (const words of [voices(-1), voices(7), voices(3, 2), uncertain, partial, clipped]) {
    assert.equal(returnGroupSlip(windows, 6, words)?.sourceIn, 6);
    assert.equal(returnGroupSlip(aligned.windows, 0, words, 6)?.sourceIn, 0);
    assert.equal(returnGroupSlip(early.windows, 0, words, 6)?.sourceIn, 0);
  }
});

it("keeps the last late cut when an earlier transition is early, on time or late (#3827)", () => {
  for (const [first, last] of [[54, 103], [55, 102], [48, 102], [45, 102], [40, 104]] as const) {
    const shift = last - 96;
    const pieces = [slot("a", 0, 48, 12, 0, first), slot("b", 48, 96, 60, first, last),
      slot("c", 96, 136, 108, last, 136 + shift)];
    const request = { pieces, frameRate: 24, durationFrames: 136, tailFrames: 8 };
    const measured = scan(144, first, last);
    assert.equal(returnTailFrames(request, measured), shift);
    for (const invalid of [scan(144, 39, last), scan(144, 47.5, last), scan(144, 57, last), scan(144, first, 96),
      scan(144, first, last + .1), scan(135 + shift, first, last)]) assert.equal(returnTailFrames(request, invalid), 0);
    const preview = () => returnPictureProposals({ slots: pieces, cuts: [first, last], fps: 24, info: null,
      findings: [{ frame: first, message: "Moved cut" }], dialogue: compareReturnWords([], []),
      mapping: returnWindows(pieces, measured, 24, 6), tailSlip: shift });
    const [proposal] = preview();
    assert.ok(proposal);
    assert.equal(returnGroupSlip(returnWindows(pieces, measured, 24, 6).windows, 0), null);
    assert.deepEqual(proposal.moves.map(move => [move.approvedStart, move.sceneStart]), [[60, 12 + first - shift]]);
    assert.deepEqual(proposal.slots.map(s => [s.takeStart, s.takeEnd]), [[shift, first], [first, last], [last, 136 + shift]]);
    pieces[2]!.filed!.outSec -= 1 / 24;
    assert.deepEqual(preview(), [], "the final segment must own every displayed frame");
  }
});

it("checks a complete line across three pictures once, on the original source clock (#3827)", () => {
  const shots = ["sh_before", "sh_start", "sh_insert", "sh_end", "sh_after"];
  const edges = [0, 1, 2, 2.25, 3, 4];
  const source = { id: "tk_source", kind: "clip", provider: "topview", jobId: "jb_one",
    coversShots: shots, media: "pass.mp4", mediaHash: "hash" } as Take;
  const parts = shots.map((shotId, i) => ({ id: "tk_" + i, kind: "clip", provider: "topview", jobId: source.jobId, params: {},
    coversShots: [shotId], segment: { passTakeId: source.id, inSec: edges[i], outSec: edges[i + 1] } } as Take));
  const takes = [source, ...parts];
  const slots = parts.map((take, i) => ({ shotId: shots[i]!, segmentId: take.id }));
  const request = { pieces: slots, frameRate: 24, durationFrames: 96, inputAudios: [],
    dialogueCues: [{ ...guide(24), endFrame: 72 }] } as unknown as TakeRequest;
  const span = { startSec: 1, endSec: 3 };
  assert.deepEqual(parts.map(take => returnSpeechWindow(takes, take, request)), [null, span, span, span, null]);
  const checks = Object.fromEntries(parts.map((take, i) => [take.id, {
    takeId: take.id, shotId: shots[i], sourceHash: source.mediaHash,
    returnSpeech: i === 0 || i === 4 ? { startSec: edges[i], endSec: edges[i + 1], words: [] } :
      { ...span, words: [{ text: "Wait", startSec: .875, endSec: 1.125, probability: .95 }] },
  }]));
  const film = { takes, takeChecks: checks } as unknown as ProductionBundle;
  const read = () => returnDialogue(film, source, request, slots);
  assert.deepEqual(read().heard, [word(45)]);
  assert.deepEqual(read().differences, []);
  assert.ok(returnDialogue(film, source, request, slots.slice(0, 2)).unavailable);
  const otherJob = parts.map(part => part === parts[2] ? { ...part, jobId: "jb_two" } : part);
  assert.equal(returnSpeechWindow(otherJob, parts[1]!, request), null);
  checks.tk_2!.returnSpeech = { startSec: 2, endSec: 2.25, words: [] };
  assert.ok(read().unavailable, "a partial recheck cannot reuse another shot's result");
  checks.tk_1!.returnSpeech = { startSec: 1, endSec: 2, words: [{ text: "Wait", startSec: .5, endSec: .75, probability: .95 }] };
  checks.tk_3!.returnSpeech = { startSec: 2.25, endSec: 3, words: [] };
  assert.deepEqual(read().heard, [word(36)], "older checks with adjoining individual windows still play");
  parts[2]!.segment!.inSec += .1;
  assert.ok(read().unavailable, "an uncovered interval must be checked again");
  assert.equal(returnSpeechWindow(takes, parts[1]!, request), null);
});

it("keeps visible speech optional and separate from off-screen and reopened decisions (#3816)", () => {
  const decision = ReturnSyncReviewSchema.shape.decision;
  const accepts = (mouth: unknown, kind = "matched") => decision.safeParse({ kind, mouth }).success;
  assert.ok(decision.safeParse({ kind: "matched" }).success, "older review");
  assert.ok(accepts({ last: { source: 0 } }));
  assert.ok(accepts({ first: { source: 4 }, last: { source: 4 } }, "repair"));
  assert.ok(!accepts({}));
  assert.ok(!accepts({ first: { source: 7 }, last: { source: 6 } }));
  assert.ok(!accepts({ first: { source: 7, master: -1 } }));
  assert.ok(!accepts({ first: { source: .5 } }));
  for (const kind of ["offscreen", "reopen"]) assert.ok(!accepts({ last: { source: 6 } }, kind));
});

it("keeps the exact recording end when the Take Score rounds to a picture frame (#3828)", () => {
  const cue = { ...guide(72), endFrame: 127, firstWordFrame: 94, lastWordEnd: 116,
    guide: { name: "Audio2", sourceInSec: 0, sourceOutSec: 2.28, startSample: 0, endSample: 109440 } };
  const voice = { startSec: 4, endSec: 4 + 2.28 };
  assert.ok(matchesReturnVoiceWindow(voice, cue, 24, 24, 0));
  assert.ok(matchesReturnVoiceWindow({ startSec: 0, endSec: 2.28 }, cue, 24, -72, 0), "same reply in a shot audition");
  assert.ok(!matchesReturnVoiceWindow({ ...voice, endSec: voice.endSec - 1 / 48000 }, cue, 24, 24, 0));
  assert.ok(!matchesReturnVoiceWindow(voice, { ...cue, endFrame: 126 }, 24, 24, 0));
  assert.ok(!matchesReturnVoiceWindow(voice, { ...cue, lastWordEnd: 127 }, 24, 24, 0), "the last word would be trimmed");
  assert.ok(matchesReturnVoiceWindow(voice, { ...cue, lastWordEnd: 127 }, 24, 24, 1), "a measured slip covers it");
  const shorter = { ...cue, endFrame: 126, guide: { ...cue.guide, sourceOutSec: 2.26, endSample: 108480 } };
  assert.ok(matchesReturnVoiceWindow({ ...voice, endSec: 6.26 }, shorter, 24, 24, 0), "round down without cutting samples");
});

it("distinguishes a changed pace from a shifted start and follows repeated words (#3827)", () => {
  const cues = [guide(0), { ...guide(36, "Wait, wait here"), endFrame: 60 }];
  const dialogue = compareReturnWords(cues, [word(0), word(12), word(20), word(24, "here")]);
  const master = dialogue.cues[1]!.master = { firstWordFrame: 36, lastWordEnd: 54, wordStarts: [36, 42, 48] };
  assert.deepEqual([...returnCadence(dialogue)], [[1, { durationDelta: 0, word: { text: "Wait", frame: 20, delta: 2 } }]]);
  master.wordStarts[1] = 44;
  assert.equal(returnCadence(dialogue).size, 0, "the whole reply is early");
  dialogue.cues[1]!.master = { firstWordFrame: 36, lastWordEnd: 55 };
  assert.equal(returnCadence(dialogue).get(1)?.durationDelta, -1, "earlier masters retain the outside edges");
  dialogue.heard[2]!.probability = .49;
  assert.equal(returnCadence(dialogue).size, 0);
  dialogue.heard[2]!.probability = .95;
  dialogue.differences.push({ kind: "extra", text: "now", frame: 32 });
  assert.equal(returnCadence(dialogue).size, 0);
});

it("names the expected speaker on returned word frames, leaving pauses and ambiguous frames alone (#3827)", () => {
  const cues = [guide(72), { ...guide(90, "Yes"), speaker: "Ade" }];
  const measured = compareReturnWords(cues, [word(66), word(84, "Yes")]);
  assert.equal(returnSpeakerCue(measured, 66)?.speaker, "Ife");
  assert.equal(returnSpeakerCue(measured, 72), undefined);
  assert.equal(returnSpeakerCue(measured, 89)?.speaker, "Ade");
  assert.equal(returnSpeakerCue(measured, 90), undefined);
  measured.cues[0]!.master = { firstWordFrame: 72, lastWordEnd: 78 };
  assert.equal(returnTiming(measured, 0, 108), null, "a slip still needs a consistent reference");
  assert.deepEqual(returnSpeakerCue(measured, 84), { speaker: "Ade", text: "Yes", measured: true },
    "a missing guide measurement cannot change which returned line is playing");
  measured.heard[0]!.probability = .3;
  assert.equal(returnSpeakerCue(measured, 66), undefined);
  assert.equal(returnSpeakerCue(measured, 72)?.measured, false);
  const planned = compareReturnWords(cues, []);
  assert.equal(returnSpeakerCue(planned, 72)?.speaker, "Ife");
  assert.equal(returnSpeakerCue(planned, 84), undefined);
  assert.equal(returnSpeakerCue(compareReturnWords([guide(72), guide(73)], []), 75), undefined);
});

function savedPicture(slots: ReturnSlot[]) {
  const timeline = seedEmptyPictureTimeline({ meta: { frameRate: 24 } as ProductionBundle["meta"] });
  const clips = slots.map((item, i): TimelineClip => {
    item.clipId = "cl_" + item.shotId;
    return { id: `cl_${item.shotId}`, startFrame: 731 + item.sceneStart, durationFrames: item.takeEnd - item.takeStart,
      sourceInFrames: 0, source: { kind: "shot", shotId: item.shotId, sceneNumber: 5, shotNumber: i + 1, label: "Drawing" } };
  });
  return applyTimelineCommands(timeline, clips.map(clip => ({ kind: "place", trackId: "tr_picture", clip })));
}

it("opens a repair on the first and last partially audible frames of the master (#3828)", () => {
  const timeline = savedPicture([slot("1", 0, 48, 0)]);
  const target = { sceneId: "sc_05", shotId: "sh_1" };
  const interval = { performanceId: "reading", masterHash: "sha256:" + "a".repeat(64) };
  const read = { id: interval.performanceId, target, provenance: { outputHash: interval.masterHash, outputTechnical: { durationSec: 1 } } };
  const production = { meta: { medium: "video", kind: "film" }, takes: [], timeline: { status: "ready", timeline },
    scenes: [{ id: target.sceneId, number: 5, shots: [{ id: target.shotId, number: 1 }] }],
    performances: [read], performanceReview: { selections: { "sc_05/sh_1/legacy": { performanceId: read.id } } } } as unknown as ProductionBundle;
  timeline.tracks.push({ ...timeline.tracks[0]!, id: "tr_dialogue", kind: "dialogue", clips: [] });
  const repair = (frame: number) => syncRepairReading(production, target.sceneId, interval, 731 + frame);
  for (const [leadInSec, rounded, first, last] of [[.15, 4, 3, 27], [.1, 2, 2, 26], [.125, 3, 3, 26]] as const) {
    const clip: TimelineClip = { id: "cl_read", startFrame: 731 + rounded, durationFrames: 24, sourceInFrames: 0,
      source: { kind: "performance", performanceId: read.id, shotId: target.shotId, sourceHash: interval.masterHash,
        label: "Reading", leadInSec, timing: DialogueTimingIntentSchema.parse({}) } };
    timeline.tracks.at(-1)!.clips = [clip];
    assert.equal(repair(first - 1), null);
    assert.equal(repair(first), clip);
    assert.equal(repair(last), clip);
    assert.equal(repair(last + 1), null);
    clip.startFrame++;
    assert.equal(repair(first), null, "a stale placement cannot reuse the passage");
  }
});

it("groups only a continuous, fully filed match and leaves unused tail frames out (#3827)", () => {
  const pair = [slot("1", 0, 48, 10), slot("2", 48, 96, 58)];
  const timeline = savedPicture(pair);
  const preview = (slots: ReturnSlot[], cuts = [48], frames = 120) => returnPictureProposals({
    slots, cuts, fps: 24, info: null, findings: [], dialogue: compareReturnWords([], []), tailSlip: 0,
    mapping: returnWindows(slots, scan(frames, ...cuts), 24, frames / 24),
  });
  const [group] = preview(pair);
  assert.ok(group);
  assert.deepEqual([group.sceneStart, group.sourceIn, group.sourceEnd, group.duration], [10, 0, 96, 96]);
  assert.deepEqual(returnPictureEdits(timeline, pair, group), pair.map(({ clipId }) => ({ kind: "set-clip-audio", clipId, audio: "mute" })));
  assert.deepEqual(preview([pair[0]!], []), []);
  assert.deepEqual(preview([pair[0]!, { ...pair[1]!, sceneStart: 59 }]), []);
  assert.deepEqual(preview(pair, [48, 110]), []);
  assert.deepEqual(preview(pair, [48], 95), []);
  assert.deepEqual(preview([pair[0]!, slot("2", 48, 96, 58, 48, 95.75)]), []);
  assert.deepEqual(preview([pair[0]!, { ...pair[1]!, filed: null }]), []);
});

it("keeps a picture fade on an exact return and refuses to move or shorten it (#3827)", () => {
  const pair = [slot("1", 0, 48, 10), slot("2", 48, 96, 58)];
  const timeline = savedPicture(pair);
  const clips = timeline.tracks[0]!.clips;
  clips[0]!.fade = { inFrames: 12 };
  clips[1]!.fade = { outFrames: 8 };
  const [match] = returnPictureProposals({ slots: pair, cuts: [48], fps: 24, info: null, findings: [], tailSlip: 0,
    dialogue: compareReturnWords([], []), mapping: returnWindows(pair, scan(96, 48), 24, 4) });
  assert.ok(match);
  const edits = returnPictureEdits(timeline, pair, match);
  assert.ok(edits);
  const next = applyTimelineCommands(timeline, edits);
  assert.deepEqual(next.tracks[0]!.clips, clips.map(clip => ({ ...clip, audio: "mute" })));
  assert.deepEqual(undoTimelineHistory(next).tracks, timeline.tracks);
  const tail = [slot("1", 0, 48, 10, 0, 50)];
  const single = savedPicture(tail);
  const slip = returnSlotConform(returnWindows(tail, scan(50), 24, 50 / 24).windows[0]!, 1);
  assert.ok(slip && returnPictureEdits(single, tail, slip));
  single.tracks[0]!.clips[0]!.fade = { inFrames: 12 };
  assert.equal(returnPictureEdits(single, tail, slip), null, "even a one-frame slip changes the faded picture");
  const moved = structuredClone(pair);
  moved[0]!.filed!.outSec = moved[1]!.filed!.inSec = 40 / 24;
  const [change] = returnConforms(returnWindows(moved, scan(96, 40), 24, 4).windows);
  assert.ok(change);
  assert.equal(returnPictureEdits(timeline, moved, change), null);
  delete clips[0]!.fade;
  assert.equal(returnPictureEdits(timeline, moved, change), null);
  delete clips[1]!.fade;
  assert.ok(returnPictureEdits(timeline, moved, change));
});

it("keeps outer frames and clip identities through one Undo and Redo (#3827)", () => {
  for (const [a, b, c] of [[15, 37, 80], [66, 120, 155], [24, 118, 126], [66, 81, 164]] as const) {
    const slots = [slot("1", 0, 48, 10, 0, a), slot("2", 48, 96, 58, a, b),
      slot("3", 96, 144, 106, b, c), slot("4", 144, 192, 154, c, 192)];
    const timeline = savedPicture(slots);
    const before = structuredClone(timeline);
    const [plan] = returnConforms(returnWindows(slots, scan(192, a, b, c), 24, 8).windows);
    assert.ok(plan);
    const edits = returnPictureEdits(timeline, slots, plan);
    assert.ok(edits);
    const changed = applyTimelineCommands(timeline, edits);
    const edges = [0, a, b, c, 192];
    const original = before.tracks[0]!.clips;
    assert.deepEqual(changed.tracks[0]!.clips, original.map((clip, i) =>
      ({ ...clip, audio: "mute", startFrame: 741 + edges[i]!, durationFrames: edges[i + 1]! - edges[i]! })));
    assert.equal(changed.history.undo.length, before.history.undo.length + 1);
    const undone = undoTimelineHistory(changed);
    assert.deepEqual(undone.tracks, before.tracks);
    assert.deepEqual(redoTimelineHistory(undone).tracks, changed.tracks);
    assert.deepEqual(timeline, before);
  }
});

it("holds the exact sample between two moved edges only for a reviewed group (#3827)", () => {
  const slots = [slot("1", 0, 48, 0, 0, 52), slot("2", 48, 96, 48, 52, 92), slot("3", 96, 144, 96, 92, 144)];
  const timeline = savedPicture(slots);
  const leadInSec = .5 + 1 / 48000;
  const read = { id: "cl_read", startFrame: 731 + 60, durationFrames: 18, sourceInFrames: 0,
    source: { kind: "performance", performanceId: "pf_01J8G0000000000000000000P1", shotId: "sh_2",
      label: "Reply", sourceHash: "sha256:" + "a".repeat(64), leadInSec, timing: DialogueTimingIntentSchema.parse({}) } } satisfies TimelineClip;
  timeline.tracks.push({ id: "tr_dialogue", kind: "dialogue", name: "Dialogue", order: 1, muted: false, clips: [read] });
  const [plan] = returnConforms(returnWindows(slots, scan(144, 52, 92), 24, 6).windows);
  assert.ok(plan);
  const edits = returnPictureEdits(timeline, slots, plan);
  assert.ok(edits);
  assert.throws(() => applyTimelineCommands(timeline, edits, { effectAuthority: "human" }), /without changing its end/);
  assert.throws(() => applyTimelineCommands(timeline, edits, { reviewedConform: true }), /requires a human/);
  const options = { effectAuthority: "human", reviewedConform: true } as const;
  const next = applyTimelineCommands(timeline, edits, options);
  const held = next.tracks[1]!.clips[0]!;
  assert.ok(held.source.kind === "performance");
  assert.equal(Math.round(held.source.leadInSec * 48000), 16001);
  assert.equal(held.startFrame, read.startFrame);
  assert.deepEqual(undoTimelineHistory(next).tracks, timeline.tracks);
  read.startFrame++;
  assert.throws(() => applyTimelineCommands(timeline, edits, options), /existing dialogue placement/);
});

it("keeps the reaction outside a conform and refuses an unfiled tail, manual trim or changed picture", () => {
  const slots = [slot("1", 0, 48, 0, 0, 24), slot("2", 48, 96, 120, 24, 96), slot("3", 96, 144, 168)];
  const timeline = savedPicture(slots);
  const [plan] = returnConforms(returnWindows(slots, scan(144, 24, 96), 24, 6).windows,
    compareReturnWords([guide(124)], [word(100)]));
  assert.ok(plan);
  const edits = returnPictureEdits(timeline, slots, plan);
  assert.ok(edits);
  const changed = applyTimelineCommands(timeline, edits);
  assert.deepEqual(changed.tracks[0]!.clips[0], timeline.tracks[0]!.clips[0]);
  assert.equal(changed.tracks[0]!.clips[2]!.startFrame, 731 + 192);
  const clip = timeline.tracks[0]!.clips[1]!;
  clip.sourceInFrames = 1;
  assert.equal(returnPictureEdits(timeline, slots, plan), null);
  clip.sourceInFrames = 0;
  slots[2]!.filed!.outSec = 119 / 24;
  assert.equal(returnPictureEdits(timeline, slots, plan), null);
  slots[2]!.filed!.outSec = 144 / 24;
  clip.durationFrames -= 1;
  assert.equal(returnPictureEdits(timeline, slots, plan), null);
});

it("slips inside a filed segment only when the shifted group has all its frames", () => {
  const slots = [slot("1", 0, 48, 0), slot("2", 48, 96, 48, 48, 120)];
  const timeline = savedPicture(slots);
  const [plan] = returnConforms(returnWindows(slots, scan(120, 48), 24, 5).windows,
    compareReturnWords([guide(12)], [word(36)]));
  assert.ok(plan);
  const edits = returnPictureEdits(timeline, slots, plan);
  assert.ok(edits);
  const track = applyTimelineCommands(timeline, edits).tracks[0]!;
  assert.deepEqual(track.clips.map(clip => [clip.startFrame, clip.durationFrames, clip.sourceInFrames]),
    [[731, 24, 24], [755, 72, 0]]);
  slots[1]!.filed!.outSec = 4;
  assert.equal(returnPictureEdits(timeline, slots, plan), null, "the file has a tail but the segment does not own it");
});

it("moves only the interior cut for short picture and shows the residual first-word and gap changes", () => {
  const pair = [slot("1", 0, 48, 100, 0, 24), slot("2", 48, 96, 148, 24, 96)];
  const { windows } = returnWindows(pair, scan(96, 24), 24, 4);
  const dialogue = compareReturnWords([guide(12), guide(60, "Now")], [word(12), word(68, "Now")]);
  const before = structuredClone({ windows, dialogue });
  const [plan] = returnConforms(windows, dialogue);
  assert.ok(plan);
  assert.deepEqual(plan.moves.map(move => [move.approvedStart, move.sceneStart]), [[148, 124]]);
  assert.deepEqual(plan.slots.map(item => [item.clipId, item.takeStart, item.takeEnd]), [["1", 0, 24], ["2", 24, 96]]);
  assert.equal(topviewFrame(plan.slots, 0)?.sceneFrame, 100);
  assert.equal(topviewFrame(plan.slots, 95)?.sceneFrame, 195);
  assert.equal(topviewFrame(plan.slots, 96), null);
  assert.deepEqual(plan.lines?.map(line => [line.guideFrame, line.wordFrame, line.delta]), [[112, 112, 0], [160, 168, 8]]);
  assert.deepEqual(plan.lines?.[1]!.gap, { guide: 36, words: 50 });
  assert.deepEqual({ windows, dialogue }, before);
  assert.equal(returnConforms(windows, compareReturnWords([guide(12)], [word(12, "Wrong")]))[0]!.lines, null);
});

it("can align an early line using a neighbour's spare head, never the omitted reaction", () => {
  const slots = [slot("1", 0, 48, 0, 0, 24), slot("2", 48, 96, 120, 24, 96), slot("3", 96, 144, 168)];
  const { windows } = returnWindows(slots, scan(144, 24, 96), 24, 6);
  const early = compareReturnWords([guide(124)], [word(100)]);
  const [plan] = returnConforms(windows, early);
  assert.ok(plan);
  assert.deepEqual(plan.slots.map(item => item.clipId), ["2", "3"]);
  assert.equal(plan.sourceIn, 24);
  assert.equal(plan.sourceEnd, 120);
  assert.equal(plan.moves[0]!.sceneStart, 192);
  assert.equal(plan.lines?.[0]!.delta, 0);
  assert.equal(topviewFrame(plan.slots, 100)?.sceneFrame, 196);
  assert.equal(topviewFrame(plan.slots, 119)?.sceneFrame, 215);
  assert.deepEqual(returnConforms(windows), [], "no change when both original slots fit");
  assert.deepEqual(returnConforms(windows, compareReturnWords([guide(124)], [{ ...word(100), probability: .1 }])), []);
  assert.deepEqual(returnConforms([{ ...windows[1]!, sourceIn: 48 }, windows[2]!], early), [], "no head handles");
});

it("compares a late line only when all measured speech fits and a single slip is insufficient", () => {
  const pair = [slot("1", 0, 48, 0), slot("2", 48, 96, 48)];
  const { windows } = returnWindows(pair, scan(120, 48), 24, 5);
  const late = compareReturnWords([guide(12)], [word(36)]);
  const [plan] = returnConforms(windows, late);
  assert.ok(plan);
  assert.deepEqual([plan.sourceIn, plan.sourceEnd, plan.moves[0]!.sceneStart], [24, 120, 24]);
  assert.deepEqual(returnConforms(windows, compareReturnWords([guide(60)], [word(84)])), [], "single-slot slip fits");
  assert.deepEqual(returnConforms(windows, compareReturnWords([guide(12), guide(60, "Now")], [word(36), word(62, "Now")])), []);
  assert.deepEqual(returnConforms(windows, compareReturnWords([guide(12, "Wait here")], [word(36), word(116, "here")])), []);
});

it("does not slip for leading silence and uses only the residual delay in a neighbouring cut", () => {
  const pair = [slot("1", 0, 48, 0), slot("2", 48, 96, 48)];
  const { windows } = returnWindows(pair, scan(120, 48), 24, 5);
  const onTime = compareReturnWords([guide(12)], [word(17)]);
  onTime.cues[0]!.master = { firstWordFrame: 17, lastWordEnd: 23 };
  assert.deepEqual(returnCueSlip(windows[0]!, onTime), { kind: "fits", shift: 0, start: 0, measured: true });
  assert.deepEqual(returnConforms(windows, onTime), []);
  const late = compareReturnWords([guide(12), guide(60, "Now")], [word(36), word(82, "Now")]);
  late.cues[0]!.master = onTime.cues[0]!.master;
  assert.deepEqual(returnConforms(windows, late), [], "never mix a measured start with a guide edge");
  late.cues[1]!.master = { firstWordFrame: 63, lastWordEnd: 68 };
  const [plan] = returnConforms(windows, late);
  assert.ok(plan);
  assert.equal(plan.sourceIn, 19);
  assert.equal(plan.moves[0]!.sceneStart, 29);
  assert.deepEqual(plan.lines?.map(line => [line.masterFrame, line.wordFrame, line.delta]), [[17, 17, 0], [63, 63, 0]]);
  assert.deepEqual(plan.lines?.[1]!.gap, { guide: 36, master: 40, words: 40 });
});

it("refuses a gap, an unplanned transition, fractional boundaries and a short group", () => {
  const pair = (cut: number) => [slot("1", 0, 48, 0, 0, cut), slot("2", 48, 96, 48, cut, 96)];
  const withReaction = pair(24);
  withReaction[1]!.sceneStart = 120;
  for (const { windows } of [
    returnWindows(withReaction, scan(96, 24), 24, 4),
    returnWindows(pair(24), scan(96, 17, 24), 24, 4),
    returnWindows(pair(24.25), scan(96, 24.25), 24, 4),
    returnWindows(pair(24), scan(95, 24), 24, 95 / 24),
  ]) assert.deepEqual(returnConforms(windows), []);
});

it("keeps all three shots, shows both shifts and never picks a slip that clips the last word", () => {
  const slots = [slot("1", 0, 48, 0, 0, 40), slot("2", 48, 96, 48, 40, 108), slot("3", 96, 144, 96, 108, 144)];
  const { windows } = returnWindows(slots, scan(156, 40, 108), 24, 6.5);
  const dialogue = compareReturnWords([guide(12, "Wait here")], [word(20), word(148, "here")]);
  const [proposal] = returnConforms(windows, dialogue);
  assert.ok(proposal);
  assert.equal(proposal.sourceIn, 0);
  assert.equal(proposal.lines, null);
  assert.deepEqual(proposal.moves.map(move => move.sceneStart - move.approvedStart), [-8, 12]);
  assert.deepEqual(proposal.slots.map(slot => slot.takeEnd - slot.takeStart), [40, 68, 36]);
});

it("maps a repeated setup to its own scene slot and holds a short neighbour without rippling it", () => {
  const slots = [slot("12", 0, 48, 0, 0, 24), slot("14", 48, 96, 120, 24, 96)];
  const before = structuredClone(slots);
  const { windows, reason } = returnWindows(slots, scan(108, 24), 24, 108 / 24);
  assert.equal(reason, null);
  assert.equal(windows[0]!.missing, 24);
  assert.equal(windows[0]!.suggestedIn, null);
  assert.equal(previewReturnSlot(windows[0]!, 0), null);
  const second = windows[1]!;
  assert.equal(second.suggestedIn, 48);
  const slipped = previewReturnSlot(second, 24)!;
  assert.deepEqual(topviewFrame([slipped], 24), { shotId: "sh_14", sceneFrame: 120, picture: "14.png" });
  assert.equal(topviewFrame([slipped], 71)?.sceneFrame, 167);
  assert.equal(topviewFrame([slipped], 72), null);
  assert.equal(previewReturnSlot(second, 23), null);
  assert.equal(previewReturnSlot(second, 24.25), null);
  assert.equal(previewReturnSlot(second, 61), null);
  assert.equal(previewReturnSlot(second, 60)?.takeEnd, 108);
  assert.deepEqual(slots, before);
});

it("does not stretch a partial frame, cross an unmatched cut or trust inconsistent segment evidence", () => {
  const pair = [slot("1", 0, 48, 0), slot("2", 48, 96, 48)];
  const windows = returnWindows(pair, scan(100, 30.75, 48, 95.75), 24, 100 / 24).windows;
  assert.deepEqual(windows.map(item => item.missing), [18, 1]);
  const single = [slot("1", 0, 48, 0)];
  assert.equal(returnWindows(single, scan(47.9), 24, 47.9 / 24).windows[0]!.missing, 1);
  assert.equal(returnWindows(pair, null, 24, 4).windows.length, 0);
  assert.equal(returnWindows(pair, scan(120, 48), 24, 4).windows.length, 0);
  assert.equal(returnWindows(pair, scan(96, 45), 24, 4).windows.length, 0);
  assert.equal(returnWindows(pair, scan(96, 48, 46), 24, 4).windows.length, 0);
  assert.equal(returnWindows([pair[0]!, { ...pair[1]!, segmentId: pair[0]!.segmentId }], scan(96, 48), 24, 4).windows.length, 0);
  pair[1]!.filed!.cut!.in = "plan";
  assert.equal(returnWindows(pair, scan(96, 48), 24, 4).windows.length, 0);
});

it("compares a line one second early with and without head handles and one second late with tail handles", () => {
  const second = (at: number) => returnWindows([slot("1", 0, 48, 0, 0, at), slot("2", 48, 120, 48, at, 120)],
    scan(144, at), 24, 6).windows[1]!;
  const early = compareReturnWords([guide(78)], [word(54)]);
  assert.deepEqual(returnCueSlip(second(24), early), { kind: "fits", start: 24, shift: -24 });
  assert.deepEqual(returnCueSlip(second(48), early), { kind: "short", before: 24, after: 0 });
  const late = compareReturnWords([guide(78)], [word(102)]);
  assert.deepEqual(returnCueSlip(second(48), late), { kind: "fits", start: 72, shift: 24 });
  const short = returnWindows([slot("1", 0, 120, 0)], scan(132), 24, 132 / 24).windows[0]!;
  assert.deepEqual(returnCueSlip(short, late), { kind: "short", before: 0, after: 12 });
});

it("withholds a cue slip for ambiguous words, excerpts, low confidence, split lines or different offsets", () => {
  const interval = returnWindows([slot("1", 0, 96, 0)], scan(120), 24, 5).windows[0]!;
  const cue = guide(12);
  const proposed = (cues: TakeDialogueCue[], words: ReturnType<typeof word>[]) =>
    returnCueSlip(interval, compareReturnWords(cues, words));
  assert.equal(proposed([cue], [word(12), word(26)]), null);
  assert.equal(proposed([{ ...cue, wholeReading: false }], [word(12)]), null);
  assert.equal(proposed([cue], [{ ...word(12), probability: .1 }]), null);
  assert.equal(proposed([guide(90)], [word(90)]), null);
  assert.equal(proposed([guide(12, "Wait here")], [word(12), word(92, "here")])?.kind, "split");
  assert.equal(proposed([cue, guide(46, "Now")], [word(16), word(58, "Now")])?.kind, "different");
});

it("keeps word gaps separate from guide margins and never measures across an omitted reaction", () => {
  const lines = compareReturnWords([guide(12), guide(46, "Now")], [word(16), word(58, "Now")]);
  const a = slot("1", 0, 32, 0);
  const b = slot("2", 32, 96, 32);
  assert.deepEqual(returnLineGaps([a, b], lines), [{ cue: 1, guideFrames: 22, wordFrames: 36 }]);
  lines.cues[0]!.master = { firstWordFrame: 13, lastWordEnd: 22 };
  assert.equal(returnLineGaps([a, b], lines)[0]!.masterFrames, undefined);
  lines.cues[1]!.master = { firstWordFrame: 52, lastWordEnd: 57 };
  assert.deepEqual(returnLineGaps([a, b], lines), [{ cue: 1, guideFrames: 22, wordFrames: 36, masterFrames: 30 }]);
  assert.deepEqual(returnLineGaps([a, { ...b, sceneStart: 56 }], lines), []);
  lines.heard[0]!.probability = .3;
  assert.deepEqual(returnLineGaps([a, b], lines), []);
});

it("compares just the slipped reply to the preceding master and the end of the scene (#3827)", () => {
  const scene = [
    { performanceId: "question", start: 118, end: 154, sceneFrames: 244 },
    { performanceId: "reading", start: 190, end: 214, sceneFrames: 244 },
  ];
  const shots = [slot("2", 72, 144, 172)];
  const reply = compareReturnWords([{ ...guide(84), endFrame: 132 }], [{ ...word(66), endFrame: 88 }]);
  reply.cues[0]!.master = { firstWordFrame: 90, lastWordEnd: 114 };
  assert.deepEqual(returnScenePauses(scene, shots, reply, 48), [
    { side: "before", master: 36, words: 36 },
    { side: "after", sceneEdge: true, master: 30, words: 32 },
  ]);
  assert.equal(returnScenePauses(scene, shots, reply, 67), null, "the entrance was trimmed away");
  reply.cues[0]!.lastWordEnd = 121;
  assert.equal(returnScenePauses(scene, shots, reply, 48), null, "the last word would overrun the selected shot");
});

it("compares both pauses around a single shot, including an early reply without a handle (#3827)", () => {
  const shots = [slot("4", 0, 72, 156)];
  const scene = [
    { performanceId: "next", start: 246, end: 271 },
    { performanceId: "reading", start: 186, end: 192 },
    { performanceId: "earlier", start: 26, end: 95 },
  ];
  const reply = (frame: number) => {
    const dialogue = compareReturnWords([{ ...guide(6), endFrame: 60 }], [word(frame)]);
    dialogue.cues[0]!.master = { firstWordFrame: 30, lastWordEnd: 36 };
    return dialogue;
  };
  const early = reply(6);
  const before = structuredClone({ scene, shots, early });
  // The only reading sits well inside the scene. Neither the shot edges
  // nor the guide margins are the approved start and end of the scene.
  const solo = [{ ...scene[1]!, sceneFrames: 288 }];
  assert.deepEqual(returnScenePauses(solo, shots, early), [
    { side: "before", sceneEdge: true, master: 186, words: 162 },
    { side: "after", sceneEdge: true, master: 96, words: 120 },
  ]);
  assert.deepEqual(returnScenePauses(solo, shots, reply(54), 24), [
    { side: "before", sceneEdge: true, master: 186, words: 186 },
    { side: "after", sceneEdge: true, master: 96, words: 96 },
  ]);
  assert.equal(returnScenePauses([{ ...scene[1]!, sceneFrames: 191 }], shots, early), null);
  assert.equal(returnScenePauses(solo, shots, reply(0), 1), null);
  const measured = scene.map(line => ({ ...line, sceneFrames: 288 }));
  assert.deepEqual(returnScenePauses(measured.slice(0, 2), shots, early), [
    { side: "before", sceneEdge: true, master: 186, words: 162 },
    { side: "after", master: 54, words: 78 },
  ], "opening line and the next speaker outside the order");
  assert.deepEqual(returnScenePauses(measured.slice(1), shots, early), [
    { side: "before", master: 91, words: 67 },
    { side: "after", sceneEdge: true, master: 96, words: 120 },
  ], "last reply and the previous speaker outside the order");
  assert.deepEqual(returnScenePauses(measured, shots, early), returnScenePauses(scene, shots, early));
  assert.equal(returnScenePauses(measured.slice(1).map(line => ({ ...line, sceneFrames: 220 })), shots, early), null);
  assert.deepEqual(returnScenePauses(scene, shots, early), [
    { side: "before", master: 91, words: 67 },
    { side: "after", master: 54, words: 78 },
  ]);
  assert.deepEqual(returnScenePauses(scene, shots, reply(54), 24), [
    { side: "before", master: 91, words: 91 },
    { side: "after", master: 54, words: 54 },
  ]);
  assert.deepEqual({ scene, shots, early }, before);
  assert.equal(returnScenePauses(scene, shots, reply(0), 1), null, "do not cut off the onset");
  assert.equal(returnScenePauses(scene, [slot("4", 0, 32, 156), slot("6", 32, 72, 204)], early), null);
  assert.equal(returnScenePauses(scene, [slot("4", 0, 72, 157)], early), null, "different master timing");
  assert.equal(returnScenePauses([...scene, { performanceId: "other", start: 180, end: 191 }], shots, early), null);
  early.heard[0]!.probability = .3;
  assert.equal(returnScenePauses(scene, shots, early), null);
  assert.equal(returnScenePauses(solo, shots, early), null);
});
