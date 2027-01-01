import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dialogueLinkChoices, DialogueTimingIntentSchema, MEASURED_WORD_TIMING_ENGINE, performanceLineKey, resolvePerformanceLine, scoreClock, scoreDubPlan, sha256Hex, type PerformanceRecord } from "../src/index.js";
import { applyTimelineCommands, sceneSoundBoard, seedStoryPictureTimeline, soundBoardRead, soundBoardTakeAt, type ScoreSpot, type ProductionBundle, type Scene, type SceneScore, type ScoreLine } from "../src/index.js";

/**
 * The Score's Sound view, its board (design turn 294, step 1): the scene's stretch of the cut on its
 * own clock, each shot with its set-up, and each person's lines in the shot that plays them, before
 * any cue says where in that shot they are heard.
 */

const AT = "2026-12-17T12:00:00Z";
function scene(id: string, number: number, shots: Array<{ id: string; durationSec: number }>): Scene {
  return { id, number, order: number, slug: id, title: id, status: "accepted", version: 1,
    shots: shots.map((shot, index) => ({ id: shot.id, number: index + 1, title: shot.id, description: shot.id, durationSec: shot.durationSec })) };
}
function production(): ProductionBundle {
  return {
    rehearsals: [], performances: [], performanceReview: { reviews: [], selections: {}, reviewHash: null, selectionHash: null },
    meta: { id: "creek", format: "video", title: "Creek", status: "in-progress", frameRate: 24, failureModes: [], created: AT, updated: AT },
    story: null, season: null, routing: null, treatment: null, chapters: [],
    // The drive is 4 s; the creek is three shots of 2, 4 and 6 s; the bridge is not laid out.
    scenes: [scene("sc_drive", 1, [{ id: "sh_d1", durationSec: 4 }]), scene("sc_creek", 2, [{ id: "sh_c1", durationSec: 2 }, { id: "sh_c2", durationSec: 4 }, { id: "sh_c3", durationSec: 6 }]),
      scene("sc_bridge", 3, [{ id: "sh_b1", durationSec: 3 }])],
    sceneFiles: {}, episodes: [], episodeFiles: {}, takes: [], reviews: [], selections: {}, spine: null, cut: { audio: [], overlays: [] }, editorRequests: [], takeMediaInfo: {},
  };
}
const line = (key: string, speaker: string, text: string, shotId?: string, added = false): ScoreLine =>
  ({ key, kind: "dialogue", speaker, text, added, ...(shotId === undefined ? {} : { shotId }) });
const score = (lines: ScoreLine[]): Pick<SceneScore, "beats" | "setUpOf"> =>
  ({ beats: [{ number: 1, name: "One", shotIds: ["sh_c1", "sh_c2", "sh_c3"], lines }], setUpOf: new Map([["sh_c1", "A"], ["sh_c2", "B"], ["sh_c3", "A"]]) });

describe("the Score's sound board", () => {
  it("repairs the right occurrence of identical dialogue without hiding shot speech or moving a reading (#3818)", () => {
    const made = production(), current = made.scenes[1]!;
    if (!("shots" in current)) throw new Error("linear scene");
    made.meta.kind = "film";
    const text = "Wait.", textDigest = "sha256:" + sha256Hex(text);
    const first = { id: "blk_first", kind: "dialogue" as const, speaker: "ife", text };
    const reply = { ...first, id: "blk_reply", speaker: "ade" };
    current.script = { blocks: [first, reply] };
    const [one, two, three] = current.shots;
    one!.covers = [{ blockId: first.id, textDigest }];
    three!.audio = { kind: "vo", speaker: "ife", line: "Later." };
    const choices = () => dialogueLinkChoices(made, current, reply.id);
    assert.deepEqual(choices().map(item => item.shot.id), [one!.id, two!.id]);
    assert.deepEqual(dialogueLinkChoices(made, current, first.id).map(item => item.shot.id), [two!.id],
      "the listener can cover the question without displacing the voiceover");
    const target = { productionId: made.meta.id, sceneId: current.id, shotId: two!.id, sceneVersion: 1,
      blockId: reply.id, speakerSheetId: reply.speaker, authoredTextHash: textDigest };
    made.performanceReview.selections[performanceLineKey(target)] = {
      target, performanceId: "pf_01J8G0000000000000000000P1", selectedAt: AT, selectedBy: "user",
    };
    const before = structuredClone(made);
    assert.deepEqual(choices().map(item => item.shot.id), [two!.id]);
    const change = choices()[0]!.confirm();
    assert.deepEqual(made, before);
    Object.assign(two!, change);
    assert.deepEqual(resolvePerformanceLine(current, two!.id), { ok: true, text, speakerSheetId: "ade", blockId: reply.id });
    assert.deepEqual(resolvePerformanceLine(current, one!.id), { ok: true, text, speakerSheetId: "ife", blockId: first.id });
    assert.deepEqual(resolvePerformanceLine(current, three!.id), { ok: true, text: "Later.", speakerSheetId: "ife" });
    assert.deepEqual(choices(), [], "never move the reply onto an earlier shot or hide the voiceover");
    delete three!.audio;
    assert.deepEqual(choices().map(item => item.shot.id), [three!.id]);
    reply.text = "Wait here.";
    assert.deepEqual(choices(), [], "confirm the changed wording first");
    reply.text = text;
    Object.assign(three!, choices()[0]!.confirm());
    assert.deepEqual(three!.covers, change.covers);
    assert.deepEqual(choices(), [], "no duplicate links");
    assert.deepEqual(made.performanceReview, before.performanceReview);
    two!.covers = [...change.covers, ...change.covers];
    assert.deepEqual(choices().map(item => item.duplicates), [2]);
    current.script.blocks.push({ ...reply });
    assert.deepEqual(choices(), []);
    current.script.blocks.pop();
    current.shots.push({ ...two! });
    assert.deepEqual(choices(), []);
  });

  it("uses the saved placement across a cut without replacing a hand-timed spot (#3820)", () => {
    const made = production(), sceneId = "sc_creek", shotId = "sh_c1", blockId = "blk_wait";
    const current = made.scenes[1]!;
    if (!("shots" in current)) throw new Error("linear scene");
    made.meta.kind = "film";
    const speaker = "ife", text = "Wait.", digest = "sha256:" + sha256Hex(text);
    current.script = { blocks: [{ id: blockId, kind: "dialogue", speaker, text }] };
    current.shots[0]!.covers = [{ blockId, textDigest: digest }];
    const target = { sceneId, shotId, blockId, speakerSheetId: speaker, authoredTextHash: digest, sceneVersion: 1, productionId: made.meta.id };
    const id = "pf_01J8G0000000000000000000P1", hash = "sha256:" + "1".repeat(64);
    const durationSec = 2 + 1 / 48000;
    made.performances.push({ id, target, file: "read.wav", provenance: { outputHash: hash, outputTechnical: { durationSec } } } as PerformanceRecord);
    made.performanceReview.reviews.push({ target, performanceId: id, decision: "accept", by: "user", requestId: id.slice(3), ts: AT });
    made.performanceReview.selections[performanceLineKey(target)] = { target, performanceId: id, selectedAt: AT, selectedBy: "user" };
    const timing = DialogueTimingIntentSchema.parse({ overflow: { mode: "across-cuts" } });
    const timeline = applyTimelineCommands(seedStoryPictureTimeline(made), [
      { kind: "add-track", trackId: "tr_voice", trackKind: "dialogue", name: "Voice" },
      { kind: "place", trackId: "tr_voice", clip: { id: "cl_wait", startFrame: 120, durationFrames: 49, sourceInFrames: 0,
        source: { kind: "performance", performanceId: id, shotId, label: "Wait", sourceHash: hash, leadInSec: 1, timing } } },
    ]);
    made.timeline = { status: "ready", timeline };
    const lines = [{ ...line("l1", speaker, text, shotId), blockId }];
    const sound = (spots: ScoreSpot[] = []) => sceneSoundBoard({ production: made, timeline, sceneId, score: score(lines), spots })!;
    const board = (spots?: ScoreSpot[]) => sound(spots).lanes[0]!.lines[0]!;
    const direct = () => scoreClock({ shots: [current.shots[0]!], lines, saved: { production: made, sceneId } });
    assert.deepEqual(board().cutFrames, { start: 120, end: 169 });
    assert.deepEqual(direct().lines[0]!.cutFrames, board().cutFrames);
    assert.equal(direct().lines[0]!.start, 1);
    assert.equal(direct().lengthSec, board().endSec);
    assert.equal(Math.round(board().endSec * 48000), 144001);
    const chat = soundBoardRead(sound()).lines[0]!;
    assert.equal(chat.endSec, 3);
    assert.deepEqual(chat.cutFrames, board().cutFrames);
    assert.equal(direct().cut[0]!.end, 2);
    // A second beat within this picture owns no separate shot.
    assert.deepEqual(scoreClock({ shots: [], lines, saved: { production: made, sceneId } }), direct());
    const angle = { id: "sh_new", durationSec: 3 };
    const draft = scoreClock({ shots: [current.shots[0]!, angle], saved: { production: made, sceneId },
      lines: [...lines, line("l2", speaker, "Not recorded yet.", angle.id)] });
    assert.deepEqual(draft.cut, direct().cut);
    assert.deepEqual(draft.lines[0], direct().lines[0]);
    assert.equal(draft.lines[1]!.cutFrames, undefined);
    assert.ok(draft.lines[1]!.start >= draft.cut[0]!.end);
    const takeId = "tk_01J8E0000000000000000000T2";
    made.takes.push({ id: takeId, kind: "clip", coversShots: [shotId] } as ProductionBundle["takes"][number]);
    made.selections[shotId] = { acceptedTakeId: takeId, trimInSec: 0 };
    const cue: ScoreSpot = { id: "sp_wait", lane: "line", takeId, atSec: .25, endSec: 1, blockId, by: "person" };
    const hand = board([cue]);
    assert.deepEqual([hand.atSec, hand.endSec, hand.spotId, hand.cutFrames], [.25, 1, cue.id, undefined]);
    assert.ok(hand.hasReading, "a hand-timed line can still offer its audible recording to an effect");
    const effect: ScoreSpot = { id: "sp_click", lane: "effect", what: "Click", takeId, atSec: .5, by: "person" };
    const spots: ScoreSpot[] = [effect, { ...effect, id: "sp_latch", what: "Latch", followWord: blockId },
      { id: "sp_hush", lane: "room", dip: true, takeId, atSec: .25, endSec: .75, followWord: blockId, by: "person" }];
    assert.equal(sound(spots).outside, 2, "no measured start yet");
    assert.match(scoreDubPlan({ board: sound(spots), speakers: [] }).refusals.join(" "), /first word/i);
    made.performanceWordChecks = [{ requestId: id.slice(3), ts: AT, performanceId: id,
      comparison: { status: "compared", audioHash: hash, targetTextHash: digest, observedText: text,
        transcriber: { id: "test", version: "1", normalizationVersion: 1 }, result: "exact", differences: [], boundaryAlignment: "unavailable" },
      speech: { startSec: .25, endSec: 2, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" } } }];
    const linked = sound(spots);
    const spotted = sound([...spots, cue]);
    assert.equal(spotted.lanes[0]!.lines[0]!.atSec, .25);
    assert.equal(spotted.cues[1]!.atSec, 1.25, "link to the word, even when the line itself is spotted on the take");
    assert.deepEqual(linked.cues.map(item => [item.atSec, item.endSec]), [[.5, undefined], [1.25, undefined], [1.25, 1.75]]);
    assert.equal(soundBoardRead(linked).cues[1]!.sceneAtSec, 1.25);
    const bed: ScoreSpot = { ...effect, id: "sp_bed", lane: "room", what: "Surf" };
    const dub = scoreDubPlan({ board: sound([...spots, bed]), speakers: [{ sheetId: speaker, name: "Ife" }] });
    assert.match(dub.parts[0]!.prompt, /1\.3 Latch/);
    assert.match(dub.parts[0]!.prompt, /falls away from 1\.3 to 1\.8/);
    assert.equal(linked.lanes[0]!.lines[0]!.cueFrame, 126, "Cut frames include the preceding scene");
    assert.equal(spots[1]!.atSec, .5, "the take's own placement survives");
    assert.equal(sound([{ ...spots[2]!, endSec: 59 }]).outside, 1, "never shorten a linked dip to fit");
    const voice = timeline.tracks.find(track => track.id === "tr_voice")!;
    voice.muted = true;
    assert.equal(board([cue]).hasReading, undefined);
    assert.equal(sound(spots).outside, 2, "a muted reading cannot time a sound");
    assert.equal(board().timed, false);
    voice.muted = false;
    voice.clips.push({ ...voice.clips[0]!, id: "cl_copy" });
    assert.equal(direct().lines[0]!.cutFrames, undefined);
    voice.clips.pop();
    delete made.performanceReview.selections[performanceLineKey(target)];
    assert.equal(board().timed, false);
  });

  it("draws the scene's stretch of the cut on its own clock, each shot with its set-up", () => {
    const made = production();
    const timeline = seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) });
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([]) })!;
    assert.deepEqual([board.startFrame, board.endFrame, board.sec], [96, 384, 12], "the creek starts after the drive's 4 s, and runs 12 s");
    assert.deepEqual(board.shots.map(shot => [shot.atSec, shot.sec, shot.setUp]), [[0, 2, "A"], [2, 4, "B"], [6, 6, "A"]]);
    assert.equal(sceneSoundBoard({ production: made, timeline, sceneId: "sc_bridge", score: score([]) }), null, "a scene the cut has no stretch of has no board");
  });

  it("puts each line in the shot that plays it, a lane a speaker in the order they first speak, and counts what the cut does not play", () => {
    const made = production();
    const timeline = seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) });
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([
      line("l1", "ife", "Wait.", "sh_c1"),
      line("l2", "ade", "Nobody has called me that since.", "sh_c2"),
      line("l3", "ife", "You have something on your lips.", "sh_c2", true),
      line("l4", "ade", "No.", "sh_c3"),
      line("l5", "ade", "Not yet shot.", undefined),
      { key: "l6", kind: "action", text: "She leans in.", added: false, shotId: "sh_c2" },
    ]) })!;
    assert.deepEqual(board.lanes.map(lane => lane.speaker), ["ife", "ade"]);
    const at = (key: string) => board.lanes.flatMap(lane => lane.lines).find(entry => entry.key === key)!;
    assert.deepEqual([at("l1").atSec, at("l1").endSec], [0, 2], "alone in its shot, a line has the whole of it");
    // Two lines in one shot share its span, in the script's order, until a cue times them.
    assert.deepEqual([at("l2").atSec, at("l2").endSec, at("l3").atSec, at("l3").endSec], [2, 4, 4, 6]);
    assert.equal(at("l3").added, true);
    assert.deepEqual([at("l4").atSec, at("l4").endSec], [6, 12]);
    assert.equal(board.unplaced, 1, "a line with no shot in the cut is counted, not drawn; an action is neither");
  });

  it("finds a line in whichever angle of it the cut plays, and draws a placed take's own picture (codex on PR 3699)", () => {
    const made = production();
    // The first angle on the line is cut out; the third covers the same block and stays.
    const timeline = applyTimelineCommands(seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) }), [{ kind: "delete", clipId: "cl_sh-c1" }]);
    const covered = { ...line("l1", "ife", "Wait.", "sh_c1"), blockId: "blk_wait" };
    const shots = [{ id: "sh_c1", covers: [{ blockId: "blk_wait" }] }, { id: "sh_c2" }, { id: "sh_c3", covers: [{ blockId: "blk_wait" }] }];
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([covered]), shots })!;
    assert.deepEqual(board.lanes.flatMap(lane => lane.lines).map(entry => entry.shotId), ["sh_c3"]);
    assert.equal(board.unplaced, 0);
    assert.equal(sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score([covered]) })!.unplaced, 1, "without the shots' covers, the Score's own first angle is all there is");
    // A take placed by its own choice keeps its id on the board, so its picture is that take's.
    const take = { id: "tk_01J8E0000000000000000000T9", jobId: "jb_01J8E0000000000000000000J9", coversShots: ["sh_c2"], kind: "clip", provider: "fal", model: "m",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" } as ProductionBundle["takes"][number];
    const withTake = { ...made, takes: [take] };
    const swapped = { ...timeline, tracks: timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip => clip.id === "cl_sh-c2" ? { ...clip, source: { kind: "take" as const, takeId: take.id, label: "Take 9" } } : clip) })) };
    assert.equal(sceneSoundBoard({ production: withTake, timeline: swapped, sceneId: "sc_creek", score: score([]) })!.shots.find(shot => shot.shotId === "sh_c2")?.takeId, take.id);
  });

  it("places each spot where the cut plays its take's moment, keeps one a trim took away outside the cut, and times a line by its spot (step 2)", () => {
    const T2 = "tk_01J8E0000000000000000000T2", PASS = "tk_01J8E0000000000000000000P1", T3 = "tk_01J8E0000000000000000000T3";
    const clipTake = (id: string, extra: object = {}) => ({ id, jobId: "jb_01J8E0000000000000000000J2", coversShots: ["sh_c2"], kind: "clip", provider: "fal", model: "m",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4", ...extra }) as ProductionBundle["takes"][number];
    // The second shot plays its take from a second in; the third is a set-up cut from a pass, ten seconds into it.
    const made = { ...production(), takes: [clipTake(T2), clipTake(T3, { segment: { passTakeId: PASS, inSec: 10, outSec: 16 } })],
      selections: { sh_c2: { acceptedTakeId: T2, trimInSec: 1 }, sh_c3: { acceptedTakeId: T3, trimInSec: 0 } } } as ProductionBundle;
    const timeline = seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) });
    const spot = (id: string, lane: ScoreSpot["lane"], takeId: string, atSec: number, extra: Partial<ScoreSpot> = {}): ScoreSpot => ({ id, lane, takeId, atSec, by: "person", ...extra });
    const spots = [
      spot("sp_seat", "effect", T2, 2.5, { what: "Leather seat creaks" }),
      spot("sp_early", "effect", T2, 0.5, { what: "Before the trim" }),
      spot("sp_crack", "effect", PASS, 13, { what: "Bottle cracks" }),
      spot("sp_room", "room", T2, 4, { what: "Creek at night" }),
      spot("sp_wait", "line", T2, 2, { blockId: "blk_wait", endSec: 2.6 }),
    ];
    const lines = [{ ...line("l1", "ife", "Wait.", "sh_c2"), blockId: "blk_wait" }, line("l2", "ade", "No.", "sh_c3")];
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score(lines), spots })!;
    const at = (id: string) => board.cues.find(cue => cue.spot.id === id)!;
    assert.equal(at("sp_seat").atSec, 3.5, "the take's 2.5 s plays a second and a half into the shot, which starts at 2 s");
    assert.equal(at("sp_early").outside, true, "a moment before the selection's in-point is not in the cut, and is kept");
    assert.equal(at("sp_crack").atSec, 9, "a set-up keeps its pass's clock: 13 s on the pass is 3 s into the set-up, which starts at 6 s");
    assert.deepEqual([at("sp_room").atSec, at("sp_room").endSec], [0, 12], "a room's bed is the scene's");
    const wait = board.lanes.find(lane => lane.speaker === "ife")!.lines[0]!;
    assert.deepEqual([wait.atSec, wait.endSec, wait.timed, wait.spotId], [3, 3.6, true, "sp_wait"]);
    assert.equal(board.lanes.find(lane => lane.speaker === "ade")!.lines[0]!.timed, false, "a line with no spot shares its shot's span, as before");
    assert.equal(board.outside, 1);
    assert.deepEqual(soundBoardTakeAt(board, 3.5), { takeId: T2, sec: 2.5 }, "a press on the board is kept in the take's own seconds");
    // Trim a second off the shot's head in the cut: the seat moves with its take, not with the cut.
    const trimmed = { ...timeline, tracks: timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip => clip.id === "cl_sh-c2" ? { ...clip, sourceInFrames: 24 } : clip) })) };
    assert.equal(sceneSoundBoard({ production: made, timeline: trimmed, sceneId: "sc_creek", score: score(lines), spots })!.cues.find(cue => cue.spot.id === "sp_seat")!.atSec, 2.5);
  });

  it("draws a line where its spot puts it after the shot that covered it leaves the cut (codex on PR 3700)", () => {
    const T3 = "tk_01J8E0000000000000000000T3";
    const made = { ...production(), takes: [{ id: T3, jobId: "jb_01J8E0000000000000000000J3", coversShots: ["sh_c3"], kind: "clip", provider: "fal", model: "m",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" }],
      selections: { sh_c3: { acceptedTakeId: T3, trimInSec: 0 } } } as unknown as ProductionBundle;
    // The line is the second shot's; its spot was moved onto the third shot's take; then the second shot is cut.
    const timeline = applyTimelineCommands(seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) }), [{ kind: "delete", clipId: "cl_sh-c2" }]);
    const lines = [{ ...line("l1", "ife", "Wait.", "sh_c2"), blockId: "blk_wait" }, line("l2", "ife", "Gone.", "sh_c2")];
    const spots: ScoreSpot[] = [{ id: "sp_wait", lane: "line", takeId: T3, atSec: 1, blockId: "blk_wait", by: "person" }];
    const board = sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score(lines), spots })!;
    const drawn = board.lanes.flatMap(lane => lane.lines);
    assert.deepEqual(drawn.map(entry => [entry.key, entry.timed, entry.shotId, entry.atSec]), [["l1", true, "sh_c3", 7]], "a delete leaves its gap: sh_c3 still starts at 6 s, and its take's 1 s plays at 7 s");
    assert.equal(board.unplaced, 1, "the untimed line of the cut shot is counted, not drawn");
  });

  it("reads to Arke with each shot's stretch of its take's own clock, so a cue is placed on the clock it is kept on (step 3)", () => {
    const T2 = "tk_01J8E0000000000000000000T2", PASS = "tk_01J8E0000000000000000000P1", T3 = "tk_01J8E0000000000000000000T3";
    const clipTake = (id: string, extra: object = {}) => ({ id, jobId: "jb_01J8E0000000000000000000J2", coversShots: ["sh_c2"], kind: "clip", provider: "fal", model: "m",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4", ...extra }) as ProductionBundle["takes"][number];
    const made = { ...production(), takes: [clipTake(T2), clipTake(T3, { segment: { passTakeId: PASS, inSec: 10, outSec: 16 } })],
      selections: { sh_c2: { acceptedTakeId: T2, trimInSec: 1 }, sh_c3: { acceptedTakeId: T3, trimInSec: 0 } } } as ProductionBundle;
    const timeline = seedStoryPictureTimeline({ ...made, scenes: made.scenes.slice(0, 2) });
    const spots: ScoreSpot[] = [
      { id: "sp_crack", lane: "effect", takeId: PASS, atSec: 13, what: "Bottle cracks", by: "arke" },
      { id: "sp_early", lane: "effect", takeId: T2, atSec: 0.5, what: "Before the trim", by: "arke" },
      { id: "sp_wait", lane: "line", takeId: T2, atSec: 2, endSec: 2.6, blockId: "blk_wait", by: "arke" },
    ];
    const lines = [{ ...line("l1", "ife", "Wait.", "sh_c2"), blockId: "blk_wait" }, { ...line("l2", "ade", "No.", "sh_c3", true), blockId: "blk_no" }];
    const read = soundBoardRead(sceneSoundBoard({ production: made, timeline, sceneId: "sc_creek", score: score(lines), spots })!, spots);
    assert.deepEqual(read.shots.map(shot => [shot.n, shot.shotId, shot.atSec, shot.endSec, shot.take]), [
      [1, "sh_c1", 0, 2, null],
      [2, "sh_c2", 2, 6, { takeId: T2, fromSec: 1, toSec: 5 }],
      [3, "sh_c3", 6, 12, { takeId: PASS, fromSec: 10, toSec: 16 }],
    ], "a set-up cut from a pass reads on the pass's clock, which is the take a spot names");
    assert.deepEqual(read.lines, [
      { blockId: "blk_wait", speaker: "ife", text: "Wait.", atSec: 3, endSec: 3.6, timed: true, spot: { id: "sp_wait", takeId: T2, atSec: 2, endSec: 2.6, by: "arke" } },
      { blockId: "blk_no", speaker: "ade", text: "No.", added: true, atSec: 6, endSec: 12, timed: false },
    ]);
    assert.deepEqual(read.cues.map(cue => [cue.id, cue.sceneAtSec, cue.outside]), [["sp_crack", 9, undefined], ["sp_early", undefined, true]]);
    assert.deepEqual([read.sec, read.frameRate, read.unplaced, read.outside], [12, 24, 0, 1]);
  });
});
