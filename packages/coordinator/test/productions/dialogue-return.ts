import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  animaticDecision, captureAnimaticRange, ConversationActionCardSchema, episodeAnimaticProgress, filmDeliveryRefusal, finalSceneForReview, latestAnimatic, newId, ProductionCutExportModelActionSchema,
  findingWindow, matchesSentTake, MEASURED_WORD_TIMING_ENGINE, parseReturnSyncReviews, returnCadence, returnDialogueAudition, returnScenePauses, returnSyncIntervals, returnVoiceChange, topviewReturnReview, topviewSentTake, ulid,
  applyTimelineCommands, ClientMessageSchema, returnPictureAndVoices, returnPictureChange, returnPictureHold, ReturnPictureSchema, returnRestoration, storyTimelineFingerprint, TimelineClipIdSchema, undoTimelineHistory,
  audioGainDbAt, buildCanonicalAudioGraph, buildRenderPlan, canonicalJson, ProductionTimelineSchema, sha256Hex, takeRequestMaterial, type RenderPlan,
  confirmedCueFrames, migrateLegacyScene, orderedShots, sceneScore, scoreClock,
  type ClientMessage, type DomainEvent, type Job, type LedgerEntry, type Take,
} from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { approveAnimatic } from "../../src/productions/animatic-approval.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { applyReturnConform } from "../../src/productions/return-conform.js";
import { placeSelectedPerformance } from "../../src/audio/performance-placement.js";
import { readSpeechWav, writeSpeechWav } from "../../src/audio/speech-wav.js";
import { createNodeFfmpegRunner, createNodeMediaHost } from "../../src/media/node-media-host.js";
import { reviewReturnSync } from "../../src/productions/return-sync.js";
import { reviewReturnFinding } from "../../src/productions/return-finding.js";
import { inspectTakeScore } from "../../src/productions/take-request.js";
import { recordTakesFromJob, type TakeArrivalOptions } from "../../src/takes/arrival.js";
import type { PictureTools } from "../../src/takes/return-picture.js";
import { acceptPass, acceptTake } from "../../src/takes/review.js";
import { measureBoardCuts } from "../../src/takes/board-cuts.js";
import { checkTake } from "../../src/takes/checks.js";
import { WorldStore } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { animaticRows } from "../../src/world-chat/animatic-read.js";
import { sceneSoundRows } from "../../src/world-chat/scene-sound-read.js";
import { receiptBinding } from "../world-chat/production-context-fixtures.js";
import { readCompletedExports } from "../../src/productions/export-receipts.js";

const ffmpeg = process.env.ARKE_FFMPEG ?? "ffmpeg", ffprobe = process.env.ARKE_FFPROBE ?? "ffprobe";
export const hasMediaTools = [ffmpeg, ffprobe].every(file =>
  spawnSync(file, ["-version"], { windowsHide: true, timeout: 10000 }).status === 0);
const { mediaProbe, agentMediaTools: tools } = createNodeMediaHost({ ffmpeg, ffprobe, slateFont: "", workerPath: "" });

/** An offline provider double. Keep the two-second guides on their
 * original clock even when the picture cuts to the reaction early. */
export async function dialogueReturn(dir: string, recordings: { path: string }[], fps: number, cut = 3, starts = [500, 3500], insert?: number) {
  // The same cut can carry new readings. FFmpeg on Windows can refuse
  // an existing path and still exit successfully, leaving the old sound.
  const out = join(dir, "return-" + ulid() + ".mp4");
  const duration = insert ? 9 : 6;
  const pictures = ["testsrc2=size=320x180:rate=" + fps + ":duration=" + cut,
    "smptebars=size=320x180:rate=" + fps + ":duration=" + ((insert ?? duration) - cut)];
  if (insert) pictures.push("color=black:size=320x180:rate=" + fps + ":duration=" + (duration - insert));
  const n = pictures.length;
  const result = spawnSync(ffmpeg, ["-nostdin", "-v", "error",
    ...pictures.flatMap(source => ["-f", "lavfi", "-i", source]),
    ...recordings.flatMap(read => ["-i", read.path]),
    "-filter_complex", pictures.map((_, i) => `[${i}:v]`).join("") + `concat=n=${n}:v=1:a=0[v];` +
      `[${n}:a]adelay=${starts[0]}[a];[${n + 1}:a]adelay=${starts[1]}[b];[a][b]amix=normalize=0,apad=whole_dur=${duration}[s]`,
    "-map", "[v]", "-map", "[s]", "-c:v", "mpeg4", "-q:v", "3", "-c:a", "aac", out],
  { windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, String(result.stderr));
  return readFile(out);
}

export async function lateReply(dir: string, recording: { path: string }, duration = 3) {
  const out = join(dir, "reply-" + ulid() + ".mp4");
  const result = spawnSync(ffmpeg, ["-nostdin", "-v", "error",
    "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=" + duration, "-i", recording.path,
    "-af", "adelay=750,apad=whole_dur=" + duration, "-c:v", "mpeg4", "-q:v", "3", "-c:a", "aac", out],
  { windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, String(result.stderr));
  return readFile(out);
}

// The cue windows are longer than the words. A six-frame delay to the
// question and six-frame advance of the reply lengthen both scene holds.
const laterQuestion = { side: "before", sceneEdge: true, master: 18, words: 24 };
const earlierReply = { side: "after", sceneEdge: true, master: 30, words: 36 };

export async function checkSegmentWords(store: WorldStore, shots: Take[], lines: string[],
  questionFrame: number, replyFrame: number, shortReply = false) {
  for (const take of shots) {
    const words = lines.flatMap((line, index) => line.split(" ").map((text, i) => {
      const startSec = (index ? replyFrame : questionFrame) / 24 + i * .25;
      return { text, startSec, endSec: startSec + .25, probability: .95 };
    }));
    if (shortReply) words.at(-1)!.endSec -= 2 / 24;
    let segment: Buffer | undefined;
    let origin = 0;
    await checkTake(store, "saltlight", take.id, { tools: { ...tools, speechAudio: (...args) => {
      origin = args[2];
      segment = undefined;
      return tools.speechAudio!(...args);
    } }, now: () => store.now(), speech: async bytes => {
      const { samples, rate } = readSpeechWav(bytes);
      // The repeat check may ask for just one side of a pause. Return
      // only words in the supplied samples, timed from that excerpt.
      const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
      segment ??= pcm;
      const offset = segment.indexOf(pcm);
      assert.ok(offset >= 0 && offset % samples.BYTES_PER_ELEMENT === 0);
      const start = origin + offset / samples.BYTES_PER_ELEMENT / rate, seconds = samples.length / rate;
      const heard = words.filter(w => w.startSec >= start && w.endSec <= start + seconds)
        .map(w => ({ ...w, startSec: w.startSec - start, endSec: w.endSec - start }));
      return { text: heard.map(word => word.text).join(" "), seconds, words: heard,
        engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" } };
    } }, store.closingSignal);
  }
}

/** A second local movie cuts to the reaction during the question. The
 * approved voice windows and both word checks stay on the same clock. */
export async function checkMeasuredCut(store: WorldStore, job: Job, recordings: { path: string }[], lines: string[]) {
  const productionId = "saltlight", sceneId = "sc_04";
  const { production, timeline, coordinator, deliver } = deliveryProbe(store, true);
  async function fileCut(cut: number, starts?: number[]) {
    const landing = "productions/saltlight/incoming/" + ulid();
    await mkdir(join(store.dir, landing), { recursive: true });
    await writeFile(join(store.dir, landing, "pass.mp4"), await dialogueReturn(store.dir, recordings, 24, cut, starts));
    return recordTakesFromJob(store, { ...job, id: "jb_" + ulid(),
      landing: { dir: landing }, landedFiles: [landing + "/pass.mp4"] }, 0,
      { mediaProbe, pictureTools: tools, boardCuts: (path, signal) => measureBoardCuts(tools, path, signal) });
  }
  const [pass, ...segments] = await fileCut(2.25);
  const checkWords = (question: number, reply: number, shots = segments, short = false) =>
    checkSegmentWords(store, shots, lines, question, reply, short);
  assert.ok(pass);
  assert.deepEqual(segments.map(take => take.segment?.inSec), [0, 2.25]);
  const artifacts = store.getBundle().artifacts;
  const review = () => topviewReturnReview(production(), pass, "sh_12", artifacts)!;
  const capture = () => {
    const result = captureAnimaticRange(production(), artifacts, sceneId);
    if (!result.ok) throw new Error(result.reason);
    return result.range;
  };
  const original = capture();
  const originalSelections = structuredClone(production().selections);
  const base = { kind: "apply-return-conform" as const, worldId: store.worldId, productionId, sourceId: pass.id };
  const state = production().timeline;
  const question = timeline().tracks.flatMap(track => track.clips).find(clip =>
    clip.source.kind === "performance" && clip.source.shotId === "sh_12")?.source;
  if (state?.status !== "ready" || question?.kind !== "performance") throw new Error("Expected the question on Dialogue");
  await placeSelectedPerformance(store, { kind: "place-selected-performance", worldId: store.worldId, productionId, requestId: ulid(),
    performanceId: question.performanceId, leadInSec: question.leadInSec, timing: { ...question.timing, overflow: { mode: "forbid" } },
    expectedTimelineRevision: state.timeline.revision, expectedTimelineHash: state.hash!,
    expectedSelectionHash: production().performanceReview.selectionHash });
  const restricted = returnPictureChange(production(), review(), original.slots[0]!.clipId);
  assert.ok(restricted);
  const held = structuredClone(timeline().tracks);
  await assert.rejects(applyReturnConform(store, { ...base, requestId: ulid(), groupId: restricted.groupId,
    expectedDigest: restricted.expectedDigest }), /speech exceeds its slot/);
  assert.deepEqual(timeline().tracks, held);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  assert.equal(returnPictureAndVoices(production(), artifacts, pass.id), null, "no timed words yet");
  // The reaction starts at 54, halfway through "light" (51–57).
  // The recognizer only reports whole words contained in the audio it received.
  await checkWords(21, 87);
  await store.reload();
  const across = review().dialogue;
  assert.deepEqual(across.differences, []);
  for (const shot of segments) {
    const items = production().takeChecks![shot.id]!.items;
    assert.equal(items.find(item => item.id === "words")?.result, "pass", "the question continues over the cut");
    assert.equal(items.find(item => item.id === "unwritten-voice")?.result, "pass");
  }
  assert.deepEqual(across.heard.filter(word => word.text === "light?").map(word => [word.frame, word.endFrame]), [[51, 57]]);
  assert.deepEqual(across.cues.map(cue => cue.firstWordFrame), [21, 87]);
  assert.equal(returnPictureAndVoices(production(), artifacts, pass.id)?.groupId, "dialogue-pause");
  assert.deepEqual(capture().slots, original.slots);
  const disagree = structuredClone(production());
  disagree.takeChecks![segments[1]!.id]!.returnSpeech!.words.at(-1)!.text = "air";
  assert.match(topviewReturnReview(disagree, pass, "sh_12", artifacts)!.dialogue.unavailable!, /recheck/i);
  assert.equal(returnPictureAndVoices(disagree, artifacts, pass.id), null);
  // The question crosses the picture cut. The whole six-second read
  // reports the answer once, but the final stretch contains it again.
  const samples = new Float32Array(96000).fill(.2, 16000, 40000).fill(.2, 52000, 68000).fill(.2, 76000, 92000);
  const repeated = writeSpeechWav({ rate: 16000, samples });
  const phrase = (line: string, at: number) => line.split(" ").map((text, i) =>
    ({ text, startSec: at + i * .25, endSec: at + (i + 1) * .25, probability: .95 }));
  for (const take of segments) {
    await checkTake(store, productionId, take.id, { tools: { ...tools, speechAudio: async () =>
      ({ bytes: repeated, durationSec: 6 }) }, now: () => store.now(), speech: async bytes => {
      const seconds = readSpeechWav(bytes).samples.length / 16000;
      const words = seconds === 1.5 ? phrase(lines[1]!, .25)
        : [...phrase(lines[0]!, 1), ...phrase(lines[1]!, 3.25)].filter(w => w.endSec <= seconds);
      return { text: words.map(w => w.text).join(" "), seconds, words,
        engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" } };
    } }, store.closingSignal);
  }
  await store.reload();
  assert.deepEqual(review().dialogue.differences.map(word => word.frame), [114, 120, 126, 132]);
  assert.equal(returnDialogueAudition(review()), null);
  assert.equal(returnPictureAndVoices(production(), artifacts, pass.id), null);
  // Both first words match. Only the end of the reply changes the closing pause.
  await checkWords(18, 90, segments, true);
  const ending = returnPictureAndVoices(production(), artifacts, pass.id);
  assert.ok(ending, "review an on-time reply ending two frames early");
  assert.equal(ending.groupId, "dialogue-pause");
  assert.equal(ending.checked.pauses.length, 1);
  const [reply] = ending.checked.pauses;
  assert.equal(reply!.shift, 0);
  assert.deepEqual(reply!.lastWord, { approved: 113, working: 111 });
  assert.deepEqual(reply!.changes, [{ side: "after", sceneEdge: true, master: 30, words: 32 }]);
  // Lengthen the question over the reaction. The review belongs on the shot
  // playing its last frame. Moving that edge past the recording must fail.
  const longer = structuredClone(production());
  const questionEnd = (frame: number) => {
    for (const take of segments) longer.takeChecks![take.id]!.returnSpeech!.words.at(-5)!.endSec = frame / 24;
    return returnPictureAndVoices(longer, artifacts, pass.id);
  };
  const overCut = questionEnd(56);
  assert.ok(overCut && overCut.expectedDigest !== ending.expectedDigest);
  assert.equal(overCut.checked.pauses[0]?.clipId, original.slots[1]!.clipId);
  assert.deepEqual(overCut.checked.pauses[0]?.lastWord, { approved: 53, working: 55 });
  assert.deepEqual(overCut.checked.pauses[0]?.changes.at(-1), { side: "after", master: 36, words: 34 });
  assert.equal(questionEnd(61), null);
  const useEnding = { ...base, requestId: ulid(), groupId: ending.groupId,
    sound: "picture-and-take", expectedDigest: ending.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(store, { ...useEnding, groupId: "dialogue" }), /changed/);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  await applyReturnConform(store, useEnding);
  await store.reload();
  assert.equal(timeline().revision, ending.baseRevision + 1);
  assert.deepEqual(capture().slots.map(slot => slot.startFrame), [0, 54]);
  assert.deepEqual(capture().plan.audio.map(item => [item.path, item.sourceInSec]), [[ending.sourcePath, .5], [ending.sourcePath, 3.5]]);
  const checkedEnding = finalSceneForReview(production(), artifacts, capture());
  assert.ok(checkedEnding.ok && !checkedEnding.reviewed);
  assert.deepEqual(animaticRows(store.getBundle(), productionId, sceneId).find(row => row.key.startsWith("pause:"))?.value,
    { kind: "pause-revision", clipId: original.slots[1]!.clipId, approvedFrame: 90, workingFrame: 90,
      lastWord: { approved: 113, working: 111 }, changes: reply!.changes });
  const restoreEnding = returnRestoration(production(), segments[1]!.id, "sh_13");
  assert.ok(restoreEnding?.combined);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision,
    restoreReturn: { takeId: segments[1]!.id, shotId: "sh_13", timelineHash: restoreEnding.timelineHash } });
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  assert.deepEqual(production().selections, originalSelections);
  // The reply starts six frames early and ends eight frames early.
  // Count the shared pause once, and bind approval to both word edges.
  await checkWords(24, 84, segments, true);
  const quicker = returnPictureAndVoices(production(), artifacts, pass.id);
  assert.ok(quicker, "review a shifted reply with a different duration");
  assert.equal(quicker.groupId, "dialogue-pause");
  assert.deepEqual(quicker.checked.pauses.map(item => [item.approvedFrame, item.workingFrame, item.lastWord]),
    [[18, 24, undefined], [90, 84, { approved: 113, working: 105 }]]);
  assert.deepEqual(quicker.checked.pauses.flatMap(item => item.changes), [
    { side: "before", sceneEdge: true, master: 18, words: 24 },
    { side: "before", master: 36, words: 24 },
    { side: "after", sceneEdge: true, master: 30, words: 38 },
  ]);
  await checkWords(24, 84);
  await assert.rejects(applyReturnConform(store, { ...useEnding, requestId: ulid(), expectedDigest: quicker.expectedDigest }), /changed/);
  await assert.rejects(applyReturnConform(store, { ...useEnding, requestId: ulid() }), /changed/);
  const pair = returnPictureAndVoices(production(), artifacts, pass.id);
  assert.ok(pair);
  assert.equal(pair.groupId, "dialogue-pause");
  assert.deepEqual(pair.checked.pauses.map(item => item.shift), [6, -6]);
  assert.deepEqual(pair.proposal.moves.map(move => move.sceneStart), [54]);
  const together = { ...base, requestId: ulid(), groupId: pair.groupId, sound: "picture-and-take",
    expectedDigest: pair.expectedDigest } satisfies ClientMessage;
  assert.ok(ClientMessageSchema.safeParse(together).success);
  await assert.rejects(applyReturnConform(store, { ...together, groupId: "dialogue" }), /changed/);
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  await applyReturnConform(store, together);
  await store.reload();
  assert.equal(timeline().revision, pair.baseRevision + 1);
  assert.deepEqual(capture().slots.map(slot => slot.startFrame), [0, 54]);
  assert.deepEqual(capture().plan.audio.map(item => item.path), [pair.sourcePath, pair.sourcePath]);
  const joint = returnRestoration(production(), segments[1]!.id, "sh_13");
  assert.ok(joint?.combined && joint.dialogue.length === 2 && !joint.soundUndos.length);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision,
    restoreReturn: { takeId: segments[1]!.id, shotId: "sh_13", timelineHash: joint.timelineHash } });
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  assert.deepEqual(production().selections, originalSelections);
  const picture = returnPictureChange(production(), review(), original.slots[0]!.clipId);
  assert.ok(picture, JSON.stringify(review().issues));
  await applyReturnConform(store, { ...base, requestId: ulid(), groupId: picture.groupId, expectedDigest: picture.expectedDigest });
  await store.reload();
  const placed = capture();
  assert.deepEqual(placed.slots.map(item => item.startFrame), [0, 54]);
  assert.deepEqual(placed.plan.audio, original.plan.audio);
  assert.ok(returnRestoration(production(), segments[1]!.id, "sh_13"));
  const shorter = production().takes.find(item => item.jobId === job.id && item.segment && item.coversShots[0] === "sh_13")!;
  assert.match(returnPictureHold(production(), shorter, artifacts)!, /Restore the previous pictures/);
  assert.deepEqual(review().conform?.moves.map(move => [move.approvedStart, move.sceneStart]), [[72, 54]]);
  const passages = returnSyncIntervals(review());
  assert.deepEqual(passages.map(({ interval }) => [interval.sourceIn, interval.sourceEnd]), [[12, 54], [54, 60], [84, 132]]);
  const warning = () => filmDeliveryRefusal(production(), { ...placed.plan, preset: "master" }, artifacts);
  for (const { interval } of passages) {
    assert.ok(warning()?.includes("needs review at Cut frame " + interval.sceneStart + "."), warning() ?? "Expected sync check");
    await reviewReturnSync(store, { kind: "review-return-sync", worldId: store.worldId, productionId, requestId: ulid(),
      previousId: null, interval, decision: { kind: "matched" } });
  }
  assert.equal(warning(), null);
  // A mix revision reopens approval. It cannot change the reaction that
  // was watched or let an old review of the unsplit question cover it.
  const mixed = structuredClone(production());
  if (mixed.timeline?.status !== "ready") throw new Error("Expected the measured cut");
  mixed.timeline.timeline.mix.duckingDb = -12;
  const changed = captureAnimaticRange(mixed, artifacts, sceneId);
  assert.ok(changed.ok);
  assert.equal(topviewReturnReview(mixed, pass, "sh_12", artifacts)?.remake, null);
  const checkMix = () => filmDeliveryRefusal(mixed, { ...changed.range.plan, preset: "master" }, artifacts);
  assert.equal(checkMix(), null);
  mixed.returnSyncReviews = mixed.returnSyncReviews!.filter(row => row.interval.sourceIn !== 54);
  assert.match(checkMix()!, /needs review at Cut frame 54/);
  mixed.returnSyncReviews.find(row => row.interval.sourceId === pass.id && row.interval.sourceIn === 12)!.interval.sourceEnd = 60;
  assert.match(checkMix()!, /needs review at Cut frame 12/);
  await checkWords(18, 90);
  const voices = returnVoiceChange(production(), artifacts, pass.id);
  assert.ok(voices?.checked, JSON.stringify(review().dialogue));
  await applyReturnConform(store, { ...base, requestId: ulid(), groupId: voices.groupId,
    sound: voices.sound, expectedDigest: voices.expectedDigest });
  await store.reload();
  const final = finalSceneForReview(production(), artifacts, capture());
  if (!final.ok) throw new Error(final.reason);
  assert.equal(final.reviewed, false);
  assert.deepEqual(final.plan.audio.map(item => [item.path, item.sourceInSec]),
    [[voices.checked.sourcePath, .5], [voices.checked.sourcePath, 3.5]]);
  assert.deepEqual(capture().slots, placed.slots);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  // The last word of the question now falls entirely on the reaction.
  // Confirm the shorter pause once, leaving the measured cut alone.
  await checkWords(24, 84);
  const shifted = returnVoiceChange(production(), artifacts, pass.id);
  assert.ok(shifted?.checked, JSON.stringify(review().dialogue));
  assert.equal(shifted.groupId, "dialogue-pause");
  assert.deepEqual(shifted.checked.pauses.map(item => item.shift), [6, -6]);
  const trimmed = structuredClone(production());
  if (trimmed.timeline?.status !== "ready") throw new Error("Expected the measured cut");
  const reaction = trimmed.timeline.timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === placed.slots[1]!.clipId)!;
  reaction.sourceInFrames++;
  assert.equal(returnVoiceChange(trimmed, artifacts, pass.id), null, "recheck the picture under the last word");
  const confirm = { ...base, requestId: ulid(), groupId: shifted.groupId, sound: shifted.sound, expectedDigest: shifted.expectedDigest };
  await assert.rejects(applyReturnConform(store, { ...confirm, groupId: "dialogue" }), /Review the dialogue/);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  await applyReturnConform(store, confirm);
  await store.reload();
  assert.deepEqual(animaticRows(store.getBundle(), productionId, sceneId)
    .filter(row => row.key.startsWith("pause:")).map(row => row.value), [
    { kind: "pause-revision", clipId: placed.slots[0]!.clipId, approvedFrame: 18, workingFrame: 24, changes: [laterQuestion] },
    { kind: "pause-revision", clipId: placed.slots[1]!.clipId, approvedFrame: 90, workingFrame: 84,
      changes: [{ side: "before", master: 36, words: 24 }, earlierReply] },
  ]);
  const revised = finalSceneForReview(production(), artifacts, capture());
  if (!revised.ok) throw new Error(revised.reason);
  assert.equal(revised.reviewed, false);
  assert.deepEqual(revised.plan.audio, final.plan.audio);
  assert.deepEqual(capture().slots, placed.slots);
  // Reject the reaction with its checked voices. Restore the held lead-in
  // and both masters in the same revision, keeping a later mix decision.
  const takeId = segments[1]!.id, shotId = "sh_13";
  const stale = returnRestoration(production(), takeId, shotId);
  assert.ok(stale, "the dialogue choice belongs to this placement");
  // Compare the two versions on the Cut, then reject the same pass.
  for (const sound of ["master", "take"] as const) {
    const choice = returnVoiceChange(production(), artifacts, pass.id);
    assert.ok(choice && choice.sound === sound);
    await applyReturnConform(store, { ...base, requestId: ulid(), groupId: choice.groupId, sound, expectedDigest: choice.expectedDigest });
    const preview = returnRestoration(production(), takeId, shotId);
    assert.ok(preview, "returning to the master must keep picture restoration available");
    assert.equal(preview.dialogue.length, sound === "take" ? 2 : 0);
  }
  const history = timeline().history.undo.slice(-4);
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: "", commands: [{ kind: "set-mix", mix: { duckingDb: -12 } }] });
  const mix = timeline().mix, reviews = production().reviews, takes = production().takes;
  const plan = returnRestoration(production(), takeId, shotId)!;
  assert.equal(plan.laterMixEdits, 1);
  const citation = { sheet: "maren-kest", field: "appearance" as const, note: "Check the coat over the last word." };
  const reject = (timelineHash: string) => applyHumanTimelineCommand(store, productionId, {
    kind: "undo", requestId: ulid(), baseRevision: plan.baseRevision, restoreReturn: { takeId, shotId, timelineHash, citation },
  });
  await assert.rejects(reject(stale.timelineHash), /changed/);
  const master = join(store.dir, original.plan.audio[0]!.path);
  const saved = await readFile(master);
  await writeFile(master, "different recording");
  try { await assert.rejects(reject(plan.timelineHash), /Performance bytes changed/); }
  finally { await writeFile(master, saved); }
  assert.deepEqual(production().reviews, reviews);
  assert.equal(timeline().revision, plan.baseRevision);
  assert.deepEqual(capture().plan.audio, revised.plan.audio);
  await reject(plan.timelineHash);
  await store.reload();
  assert.deepEqual(production().selections, originalSelections);
  assert.deepEqual(production().takes, takes, "the rejection leaves the movie and cost on file");
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  assert.deepEqual(timeline().mix, mix);
  assert.equal(timeline().revision, plan.baseRevision + 1);
  assert.deepEqual(timeline().history.redo.slice(-4), history.toReversed());
  const feedback = production().reviews;
  assert.deepEqual(feedback, [...reviews, { ts: feedback.at(-1)?.ts, takeId, shotId, decision: "reject", by: "user", citation }]);
  await assert.rejects(reject(plan.timelineHash), /changed/);
  await applyHumanTimelineCommand(store, productionId, { kind: "redo", baseRevision: timeline().revision });
  assert.deepEqual(capture().slots, placed.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  for (const expected of [revised, original, revised]) {
    await applyHumanTimelineCommand(store, productionId, { kind: "redo", baseRevision: timeline().revision });
    assert.deepEqual(capture().plan.audio, expected.plan.audio);
  }
  assert.deepEqual(production().reviews, feedback);
  assert.deepEqual(timeline().mix, mix);
  for (let i = 0; i < 4; i++) await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  // This return cuts a whole second early. Keep the first drawing and
  // its master. Use only the reply from the longer, measured segment.
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  assert.deepEqual(timeline().mix, original.plan.mix);
  const [early, ...shots] = await fileCut(2, [0, 2500]);
  assert.ok(early && shots[1]?.segment);
  assert.equal(shots[1].segment.inSec, 2);
  await checkWords(6, 66, shots);
  const clipId = original.slots[1]!.clipId;
  const preview = { clipId, start: 48 };
  const proposal = () => returnPictureAndVoices(production(), artifacts, early.id, preview);
  const compared = () => topviewReturnReview(production(), early, "sh_13", artifacts)!;
  assert.deepEqual(compared().dialogue.cues[1]!.master?.wordStarts, [90, 96, 102, 108]);
  assert.equal(returnCadence(compared().dialogue).size, 0, "a one-second slip keeps the pace");
  const rushed = structuredClone(production());
  for (const shot of shots) {
    const checked = rushed.takeChecks![shot.id]!.returnSpeech!;
    checked.words.at(-4)!.endSec -= 2 / 24;
    checked.words.at(-3)!.startSec -= 2 / 24;
  }
  const faster = topviewReturnReview(rushed, early, "sh_13", artifacts)!.dialogue;
  assert.deepEqual(returnCadence(faster).get(1), { durationDelta: 0, word: { text: "in", frame: 70, delta: -2 } });
  // The question stays on its drawing and master. Compare only the
  // returned reply against the words that will actually play around it.
  const earlier = returnPictureChange(production(), compared(), clipId, 48)!;
  const unchanged = proposal()!;
  await checkWords(6, 66, shots, true);
  const shortened = proposal();
  assert.ok(shortened, "offer a pause review for the shorter reply alone");
  assert.equal(shortened.checked.voices.size, 1);
  assert.equal(shortened.checked.pauses.length, 1);
  const [pause] = shortened.checked.pauses;
  assert.equal(pause!.clipId, clipId);
  assert.equal(pause!.workingFrame, 90);
  assert.deepEqual(pause!.lastWord, { approved: 113, working: 111 });
  assert.deepEqual(pause!.changes, [
    { side: "before", master: 36, words: 36 },
    { side: "after", sceneEdge: true, master: 30, words: 32 },
  ]);
  const acceptReply = { ...base, sourceId: early.id, requestId: ulid(), sound: "picture-and-take",
    groupId: clipId, sourceInFrame: preview.start, expectedDigest: shortened.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(store, { ...acceptReply, expectedDigest: unchanged.expectedDigest }), /changed/);
  assert.deepEqual(production().selections, originalSelections);
  await applyReturnConform(store, acceptReply);
  await store.reload();
  assert.equal(timeline().revision, shortened.baseRevision + 1);
  const solo = capture();
  assert.deepEqual(solo.slots[0], original.slots[0]);
  assert.deepEqual(solo.plan.audio[0], original.plan.audio[0]);
  assert.equal(solo.slots[1]!.sourceInSec, 2);
  assert.equal(solo.plan.audio.length, 2);
  assert.equal(solo.plan.audio[1]!.path, shortened.sourcePath);
  assert.equal(solo.plan.audio[1]!.sourceInSec, 2.5);
  assert.equal(filmDeliveryRefusal(production(), { ...solo.plan, preset: "master" }, artifacts), null);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  await store.reload();
  assert.deepEqual(production().selections, originalSelections);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  assert.deepEqual(capture().slots, original.slots);
  // The director can still keep the master and watch it with the same picture frames.
  const muted = returnPictureChange(production(), compared(), clipId, 48);
  assert.ok(muted?.shiftedMaster);
  assert.notEqual(muted.expectedDigest, earlier.expectedDigest);
  assert.equal(returnPictureChange(production(), compared(), clipId, 49), null);
  const keep = { ...base, sourceId: early.id, requestId: ulid(), groupId: clipId, sourceInFrame: 48,
    expectedDigest: muted.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(store, { ...keep, expectedDigest: earlier.expectedDigest }), /changed/);
  await assert.rejects(applyReturnConform(store, { ...keep, sourceInFrame: 49 }), /changed/);
  assert.deepEqual(production().selections, originalSelections);
  await applyReturnConform(store, keep);
  await store.reload();
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  assert.deepEqual(capture().slots[0], original.slots[0]);
  assert.equal(capture().slots[1]!.sourceInSec, 2);
  assert.equal(returnVoiceChange(production(), artifacts, early.id)?.groupId, "dialogue-pause");
  assert.match(filmDeliveryRefusal(production(), { ...capture().plan, preset: "master" }, artifacts)!, /needs review at Cut frame 84/);
  assert.deepEqual(returnSyncIntervals(compared()).map(({ interval }) =>
    [interval.clipId, interval.sourceIn, interval.sourceEnd]), [[clipId, 60, 108]]);
  const undoMuted = returnRestoration(production(), shots[1].id, "sh_13");
  assert.ok(undoMuted && !undoMuted.combined);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision,
    restoreReturn: { takeId: shots[1].id, shotId: "sh_13", timelineHash: undoMuted.timelineHash } });
  await store.reload();
  assert.deepEqual(production().selections, originalSelections);
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  await checkWords(6, 66, shots);
  const partial = proposal();
  assert.ok(partial, JSON.stringify([compared().dialogue, compared().findings]));
  assert.equal(partial.switches.length, 1);
  assert.equal(partial.checked.voices.size, 1);
  assert.deepEqual(partial.checked.pauses, []);
  const use = { ...base, sourceId: early.id, requestId: ulid(), sound: "picture-and-take",
    groupId: clipId, sourceInFrame: preview.start, expectedDigest: partial.expectedDigest } satisfies ClientMessage;
  assert.ok(ClientMessageSchema.safeParse(use).success);
  await assert.rejects(applyReturnConform(store, { ...use, sourceInFrame: 49 }), /changed/);
  await assert.rejects(applyReturnConform(store, { ...use, groupId: original.slots[0]!.clipId }), /changed/);
  assert.deepEqual(production().selections, originalSelections);
  const beforeReply = structuredClone(timeline().tracks);
  await applyReturnConform(store, use);
  await store.reload();
  assert.equal(timeline().revision, partial.baseRevision + 1);
  assert.deepEqual(production().selections.sh_12, originalSelections.sh_12);
  assert.equal(production().selections.sh_13?.acceptedTakeId, shots[1].id);
  const aligned = capture();
  assert.deepEqual(aligned.slots[0], original.slots[0]);
  assert.deepEqual(aligned.plan.audio[0], original.plan.audio[0]);
  assert.deepEqual(aligned.slots.map(item => item.startFrame), [0, 72]);
  assert.equal(aligned.slots[1]!.sourceInSec, 2);
  assert.equal(aligned.plan.audio.length, 2);
  assert.deepEqual(aligned.plan.audio.slice(1).map(item => [item.path, item.startSec, item.sourceInSec, item.endSec]),
    [[partial.sourcePath, 3.5, 2.5, 5.5]]);
  assert.equal(filmDeliveryRefusal(production(), { ...aligned.plan, preset: "master" }, artifacts), null);
  const manual = structuredClone(production());
  assert.ok(manual.timeline?.status === "ready");
  manual.timeline.timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === clipId)!.sourceInFrames++;
  assert.match(filmDeliveryRefusal(manual, { ...aligned.plan, preset: "master" }, artifacts)!, /restore the master/);
  const pcm = await tools.dialoguePcm!(aligned.plan, aligned.plan.audio.map(item => join(store.dir, item.path)), store.closingSignal);
  assert.equal(pcm.length, 6 * 16000);
  assert.ok(pcm.subarray(40100, 55900).every(sample => Math.abs(sample) < .001));
  for (const [index, start] of [8000, 56000].entries()) {
    const tone = pcm.subarray(start, start + 32000);
    const rises = tone.filter((sample, i) => i && tone[i - 1]! <= .02 && sample > .02);
    assert.ok(Math.abs(rises.length - 96000 / (2 * Math.PI * (9 + index))) < 4);
  }
  assert.deepEqual(returnSyncIntervals(compared()).map(({ interval }) =>
    [interval.clipId, interval.sourceIn, interval.sourceEnd]), [[clipId, 60, 108]]);
  const restore = returnVoiceChange(production(), artifacts, early.id);
  assert.equal(restore?.sound, "master");
  await applyReturnConform(store, { ...base, sourceId: early.id, requestId: ulid(), groupId: restore.groupId,
    sound: restore.sound, expectedDigest: restore.expectedDigest });
  assert.deepEqual(capture().plan.audio, original.plan.audio);
  assert.deepEqual(capture().slots, aligned.slots);
  assert.match(filmDeliveryRefusal(production(), { ...capture().plan, preset: "master" }, artifacts)!, /needs review at Cut frame 84/);
  assert.ok(returnRestoration(production(), shots[1].id, "sh_13"));
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  const inverse = returnRestoration(production(), shots[1].id, "sh_13");
  assert.ok(inverse?.combined && inverse.dialogue.length === 1 && inverse.selections.length === 1);
  assert.deepEqual(inverse.changes.map(({ from, to }) => [from.sourceInFrames, from.sourceFrame, to.sourceFrame]),
    [[0, 48, null]], "the untrimmed reply starts at movie frame 48 and restores a drawing");
  const feedbackBefore = production().reviews.length;
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", requestId: ulid(), baseRevision: timeline().revision,
    restoreReturn: { takeId: shots[1].id, shotId: "sh_13", timelineHash: inverse.timelineHash, citation } });
  assert.deepEqual(production().selections, originalSelections);
  assert.deepEqual(timeline().tracks, beforeReply);
  await applyHumanTimelineCommand(store, productionId, { kind: "redo", baseRevision: timeline().revision });
  await store.reload();
  assert.deepEqual(capture().plan.audio, aligned.plan.audio);
  assert.deepEqual(capture().slots, aligned.slots);
  assert.equal(production().reviews.length, feedbackBefore + 1);
  assert.equal(production().reviews.at(-1)?.takeId, shots[1].id);
  assert.equal(production().takes.find(item => item.id === early.id)?.cost.actualMicroUsd, 0);
  const exported = await deliver(72, 144);
  assert.ok(exported?.status === "done" && exported.output, exported?.error ?? "Expected a three-second reply");
  const file = join(store.dir, exported.output);
  const frames = spawnSync(ffprobe, ["-v", "error", "-select_streams", "v:0", "-count_frames",
    "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file], { windowsHide: true, timeout: 30000 });
  assert.equal(Number(frames.stdout), 72, String(frames.stderr));
  const decoded = spawnSync(ffmpeg, ["-nostdin", "-v", "error", "-i", file, "-vn", "-af",
    "pan=mono|c0=0.5*c0+0.5*c1,aresample=16000", "-f", "f32le", "pipe:1"], { windowsHide: true, timeout: 30000 });
  assert.equal(decoded.status, 0, String(decoded.stderr));
  assert.ok(decoded.stdout.length >= 48000 * 4);
  let signal = 0, noise = 0;
  for (let i = 0; i < 48000; i++) {
    const x = pcm[48000 + i]!;
    signal += x * x;
    noise += (decoded.stdout.readFloatLE(i * 4) - x) ** 2;
  }
  assert.ok(noise < signal * .02, "one reply at its original level and frame, including both pauses");
  await coordinator["changeLog"].drain();
}

export function fileDialogue(store: WorldStore, job: Job, entry: Pick<LedgerEntry, "actualMicroUsd" | "actualSource">,
  checks?: { analyzer: NonNullable<TakeArrivalOptions["analyzer"]>; countPeople: PictureTools["countPeople"] }) {
  return recordTakesFromJob(store, job, entry.actualMicroUsd, {
    mediaProbe, pictureTools: checks ? { ...tools, countPeople: checks.countPeople } : tools,
    ...(checks && { analyzer: checks.analyzer }), boardCuts: (path, signal) => measureBoardCuts(tools, path, signal),
  }, entry.actualSource);
}

function inspectRetake(store: WorldStore, review: NonNullable<ReturnType<typeof topviewReturnReview>>) {
  const { record, resolution, sourceId } = review.retake!;
  return inspectTakeScore(store, { kind: "inspect-take-score", requestId: ulid(), worldId: store.worldId,
    productionId: record.productionId, sceneId: record.sceneId, approvalId: record.requestId,
    clipIds: review.slots.map(slot => slot.clipId), resolution, retakeFor: sourceId, sound: review.decision.request.sound });
}

/** Read the actual samples handed to speech recognition. The timing and
 * tones are measured. Only the words come from a recognizer double. */
export async function checkDialogue(store: WorldStore, filed: Take[], lines: string[]) {
  const production = () => store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
  const [pass, ...segments] = filed.map(saved => production().takes.find(take => take.id === saved.id)!);
  assert.ok(pass?.mediaHash);
  assert.equal(pass.mediaHash, filed[0]!.mediaHash);
  assert.deepEqual(segments.map(take => [take.segment?.inSec, take.segment?.outSec]), [[0, 3], [3, 6]]);
  const review = () => topviewReturnReview(production(), segments[0]!, "sh_12", store.getBundle().artifacts)!;
  const sent = review().decision;
  assert.ok(matchesSentTake(sent), "the saved order still matches the quote and request after reopening");
  assert.deepEqual(topviewSentTake(production(), pass, "sh_12")?.decision, sent);
  assert.deepEqual(topviewSentTake(production(), segments[1]!, "sh_13")?.decision, sent);
  assert.equal(topviewSentTake(production(), segments[1]!, "sh_12"), null);
  assert.equal(review().info?.hasAudio, true);
  assert.ok(review().picture?.samples.length);
  assert.deepEqual(review().cuts, [3 * review().fps]);
  assert.deepEqual(review().issues, []);
  assert.ok(review().dialogue.unavailable);
  const checked = async (index: number, text: string, start = .5) => {
    const crossings: number[] = [];
    const result = await checkTake(store, "saltlight", segments[index]!.id, {
      tools, now: () => store.now(), speech: async bytes => {
        const { samples, rate } = readSpeechWav(bytes);
        for (let i = 1; i < samples.length; i++) {
          if (samples[i - 1]! <= .025 && samples[i]! > .025) crossings.push(i / rate);
        }
        return { text, seconds: samples.length / rate,
          engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" },
          words: text.split(" ").filter(Boolean).map((word, i) => ({ text: word, startSec: start + i * .25, endSec: start + .25 + i * .25, probability: .95 })) };
      },
    }, store.closingSignal);
    assert.equal(result, "checked");
    assert.ok(Math.abs(crossings[0]! - .5) < .01 && Math.abs(crossings.at(-1)! - 2.5) < .01);
    assert.ok(Math.abs(crossings.length - 96000 / (2 * Math.PI * (9 + index))) < 3, "correct guide exactly once");
  };
  await checked(0, "");
  assert.ok(review().dialogue.unavailable, "one checked shot cannot qualify the pass");
  assert.equal(returnDialogueAudition(review()), null);
  assert.equal((await inspectRetake(store, review())).ok, false);
  await checked(1, "");
  assert.equal(review().dialogue.unavailable, undefined);
  assert.deepEqual(review().dialogue.heard, []);
  const original = review().remake!.request;
  const omitted = await inspectRetake(store, review());
  if (!omitted.ok) throw new Error(omitted.reason);
  assert.equal(omitted.request.prompt, original.prompt + "\nDo not skip any words in the approved lines.");
  await checked(0, lines[0]!);
  await checked(1, lines[0]!);
  assert.ok(review().dialogue.differences.some(word => word.kind === "missing"));
  assert.ok(review().dialogue.differences.some(word => word.kind === "extra"));
  assert.equal(returnDialogueAudition(review()), null, "leave a repeated line out of the mix");
  assert.equal(returnPictureAndVoices(production(), store.getBundle().artifacts, pass.id), null);
  const retake = await inspectRetake(store, review());
  if (!retake.ok) throw new Error(retake.reason);
  assert.equal(retake.request.retakeFor, pass.id);
  assert.equal(retake.request.prompt, [original.prompt, "Do not skip any words in the approved lines.",
    "Do not repeat or add words or speak the stage directions."].join("\n"));
  assert.deepEqual(retake.request.inputAudios, original.inputAudios);
  assert.equal(retake.request.sound, original.sound);
  await checked(1, lines[1]!);
  assert.equal((await inspectRetake(store, review())).ok, false, "the corrected transcript clears the old retake");
  const { dialogue, fps } = review();
  assert.equal(dialogue.unavailable, undefined);
  assert.deepEqual(dialogue.differences, []);
  assert.deepEqual(dialogue.cues.map(cue => cue.firstWordFrame), [.5 * fps, 3.5 * fps]);
  const audition = returnDialogueAudition(review());
  assert.ok(audition);
  assert.deepEqual(audition.mix.audio.map(item => [item.path, item.startSec, item.sourceInSec, item.endSec]), [
    [review().sourcePath, .5, .5, 2.5], [review().sourcePath, 3.5, 3.5, 5.5],
  ]);
  const pcm = await tools.dialoguePcm!(audition.mix, audition.mix.audio.map(item => join(store.dir, item.path)), store.closingSignal);
  assert.equal(pcm.length, 6 * 16000);
  for (const [index, start] of [8000, 56000].entries()) {
    const tone = pcm.subarray(start, start + 32000);
    const rises = tone.filter((sample, i) => i && tone[i - 1]! <= .02 && sample > .02);
    assert.ok(Math.abs(rises.length - 96000 / (2 * Math.PI * (9 + index))) < 4,
      `guide ${index} must play once in its interval, got ${rises.length} rises, peak ${Math.max(...tone)}`);
  }
  assert.ok(pcm.subarray(40100, 55900).every(sample => Math.abs(sample) < .001), "the pause is quiet");
  const useVoices = () => checkVoiceChoice(store, pass, segments, (index, start = .75) => checked(index, lines[index]!, start));
  return { ...review(), useVoices };
}

/** Count the attempts that reach the encoder. Use the real runner for the dialogue switch. */
export function deliveryProbe(store: WorldStore, encode = false) {
  const productionId = "saltlight";
  const production = () => store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const timeline = () => {
    const state = production().timeline;
    if (state?.status !== "ready") throw new Error("Expected the saved Cut.");
    return state.timeline;
  };
  const events: DomainEvent[] = [];
  let calls = 0;
  const coordinator = new Coordinator({ provider: { listWorlds: async () => [], loadWorld: async () => store.getBundle(), openStore: () => store },
    adapter: null, appVersion: "test", changeLogPath: join(store.dir, ".cache/test-events.jsonl"),
    observeEvent: event => { events.push(event); },
    ffmpeg: { slateFont: "", async run(args, progress, signal, seconds) {
      calls++;
      if (encode) return createNodeFfmpegRunner(ffmpeg, "").run(args, progress, signal, seconds);
      await writeFile(args.at(-1)!, Buffer.alloc(2048));
    } } });
  const deliver = async (startFrame: number, endFrame: number, preset: "master" | "review-cut" = "master") => {
    events.length = 0;
    await coordinator.dispatch({ kind: "export-cut", worldId: store.worldId, productionId, preset,
      timelineRevision: timeline().revision, range: { startFrame, endFrame } });
    await Promise.all(coordinator["backgroundWork"]);
    return events.filter(event => event.type === "export.progress").at(-1);
  };
  return { timeline, production, productionId, coordinator, deliver, events, calls: () => calls };
}

/** The three patterns have no visible speakers. Check the full scene on the episode clock. */
export async function checkThreeShotExport(store: WorldStore, review: NonNullable<ReturnType<typeof topviewReturnReview>>,
  start: number, plan: RenderPlan, trim = 0, duration = 216) {
  const { productionId, coordinator, deliver } = deliveryProbe(store, true);
  for (const { interval } of returnSyncIntervals(review)) {
    await reviewReturnSync(store, { kind: "review-return-sync", worldId: store.worldId, productionId,
      requestId: ulid(), previousId: null, interval, decision: { kind: "offscreen" } });
  }
  assert.ok(trim + duration <= 216);
  const result = await deliver(start, start + duration);
  await coordinator["changeLog"].drain();
  assert.ok(result?.status === "done" && result.output, result?.error ?? "Expected a three-shot export");
  const output = join(store.dir, result.output), signal = store.closingSignal;
  const frames = async (path: string) => {
    const video = (await tools.probe(path, signal)).streams.find(stream => stream.kind === "video")!;
    const { frames } = await tools.grayFrames!(path, video, 0, 10, { fps: null, edge: 64 }, signal);
    return frames;
  };
  const expected = await frames(join(store.dir, review.sourcePath!)), actual = await frames(output);
  assert.equal(expected.length, 216);
  assert.equal(actual.length, duration);
  for (const [i, frame] of actual.entries()) {
    const difference = frame.reduce((sum, pixel, j) => sum + Math.abs(pixel - expected[i + trim]![j]!), 0);
    assert.ok(difference / frame.length < 8, "wrong picture at scene frame " + i);
  }
  const audio = (await tools.probe(output, signal)).streams.find(stream => stream.kind === "audio")!;
  const decoded = await tools.pcmAudio!(output, audio, 0, duration / 24, { rate: 16000, channels: 2 }, signal);
  const mix = await tools.dialoguePcm!(plan, plan.audio.map(item => join(store.dir, item.path)), signal);
  assert.equal(mix.length, duration / 24 * 16000);
  assert.equal(decoded.length, mix.length * 2);
  for (const channel of [0, 1]) {
    let noise = 0, signalPower = 0;
    for (const [i, value] of mix.entries()) {
      noise += (decoded[2 * i + channel]! - value) ** 2;
      signalPower += value * value;
    }
    assert.ok(noise < signalPower * .02, "both readings once with the original pauses, channel " + channel + " error " + noise / signalPower);
  }
}

/** Feed just the bed through the export mixer so the speech cannot mask its level. */
function checkRoomDip(plan: RenderPlan) {
  const audio = plan.audio.filter(item => item.clipId === "cl_room");
  const graph = buildCanonicalAudioGraph({ ...plan, audio }, ["room.wav"]);
  const mixed = spawnSync(ffmpeg, ["-nostdin", "-v", "error", "-f", "lavfi", "-i",
    "sine=frequency=440:sample_rate=48000:duration=6", "-filter_complex", graph.filters.join(";"),
    "-map", "[aout]", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], { windowsHide: true, timeout: 15000 });
  assert.equal(mixed.status, 0, String(mixed.stderr));
  const pcm = new Float32Array(Uint8Array.from(mixed.stdout).buffer);
  const power = (at: number) => pcm.subarray(at * 16000, (at + .1) * 16000).reduce((sum, x) => sum + x * x, 0);
  assert.equal(pcm.length, Math.round(plan.totalSec * 16000));
  const changeDb = (at: number) => 10 * Math.log10(power(at) / power(.65));
  assert.equal(power(.2), 0, "no room sound before the bed");
  assert.ok(Math.abs(changeDb(1.25) - plan.mix.duckingDb) < .1);
  assert.ok(Math.abs(changeDb(3)) < .1);
  assert.equal(power(3.5), 0, "the room recording ends before the reply");
}

/** Simulate a longer single-shot return on a copy. The filmmaker can
 * spend the spare second at the head without moving either reading. */
async function checkTailSlip(store: WorldStore, pass: Take, first: Take, withPin: boolean) {
  const { productions, artifacts } = store.getBundle();
  const productionId = "saltlight";
  const production = structuredClone(productions.find(p => p.meta.id === productionId)!);
  const source = production.takes.find(item => item.id === pass.id)!;
  const state = production.timeline;
  assert.ok(state?.status === "ready");
  const decision = topviewReturnReview(production, source, "sh_12", artifacts)!.decision;
  const { sceneId, approvalId, resolution, sound, pieces } = decision.request;
  const piece = pieces[0]!;
  const order = await inspectTakeScore(store, { kind: "inspect-take-score", requestId: ulid(), worldId: store.worldId,
    productionId, sceneId, approvalId, resolution, sound, clipIds: [piece.clipId] });
  if (!order.ok) throw new Error(order.reason);
  decision.request = order.request;
  decision.quote.digest = decision.approval.digest = order.digest;
  source.coversShots = [piece.shotId];
  source.params.topviewDecision = decision;
  const scan = source.params.topviewCuts as { cuts: number[] };
  scan.cuts = [];
  const checks = production.takeChecks!;
  const check = checks[source.id] = { ...checks[first.id]!, takeId: source.id };
  const speech = check.returnSpeech!;
  speech.endSec = 6;
  for (const word of speech.words) { word.startSec += 1; word.endSec += 1; }
  if (!withPin) {
    const single = { ...production, takes: production.takes.filter(item => item.segment?.passTakeId !== source.id) };
    const together = returnPictureAndVoices(single, artifacts, source.id);
    assert.equal(together?.shift, 24, "use the extra second of picture and sound together");
  }
  production.selections[piece.shotId]!.acceptedTakeId = source.id;
  const picture = () => state.timeline.tracks.flatMap(track => track.clips).find(item => item.id === piece.clipId)!;
  picture().audio = "mute";
  const choice = () => returnVoiceChange(production, artifacts, source.id);
  // The prior Stage choice belongs to this clip even while the selected
  // footage is playing. A dialogue switch cannot issue a new pin.
  const pinned = picture().source;
  assert.ok(pinned.kind === "shot");
  if (withPin) pinned.animaticBlockoutId = "ar_" + ulid();
  // Start history at the simulated one-shot edit.
  state.timeline.history = { undo: [], redo: [] };
  const selected = production.selections[piece.shotId]!;
  const { acceptedTakeId: _take, ...prior } = selected;
  state.timeline = applyTimelineCommands(state.timeline, [], { selections: [
    { shotId: piece.shotId, before: prior, after: selected },
  ] });
  const before = structuredClone(state.timeline.tracks);
  const change = choice();
  assert.ok(change?.checked, JSON.stringify(topviewReturnReview(production, source, piece.shotId, artifacts)?.issues));
  assert.equal(change.shift, 24);
  if (withPin) assert.ok(!change.commands.some(item => item.kind === "place" && item.clip.source.kind === "shot"));
  const review = topviewReturnReview(production, source, piece.shotId, artifacts)!;
  assert.deepEqual(review.sceneSpeech?.map(line => line.start), [18, 90]);
  assert.equal(review.dialogue.cues[0]!.lastWordEnd, 78);
  assert.equal(returnScenePauses(review.sceneSpeech, review.slots, review.dialogue), null,
    "at the original start the last six frames of speech would be missing");
  assert.deepEqual(returnScenePauses(review.sceneSpeech, review.slots, review.dialogue, 12), [
    { side: "before", sceneEdge: true, master: 18, words: 30 },
    { side: "after", master: 36, words: 24 },
  ], "the other line belongs to the scene even though it was outside this order");
  assert.deepEqual(returnScenePauses(review.sceneSpeech, review.slots, review.dialogue, change.shift), [
    { side: "before", sceneEdge: true, master: 18, words: 18 },
    { side: "after", master: 36, words: 36 },
  ]);
  scan.cuts = [3];
  assert.equal(choice(), null, "a further cut removes the handle");
  scan.cuts = [];
  speech.words.at(-1)!.endSec += 1 / 24;
  const longer = choice();
  assert.ok(longer?.checked, "align the entrance before reviewing the longer line");
  assert.equal(longer.groupId, "dialogue-pause");
  assert.equal(longer.shift, 24);
  assert.notEqual(longer.expectedDigest, change.expectedDigest);
  const [pause] = longer.checked.pauses;
  assert.ok(pause);
  assert.equal(pause.shift, 0);
  assert.equal(pause.workingFrame, picture().startFrame + 18);
  assert.deepEqual(pause.lastWord, { approved: picture().startFrame + 53, working: picture().startFrame + 54 });
  assert.deepEqual(pause.changes, [
    { side: "before", sceneEdge: true, master: 18, words: 18 },
    { side: "after", master: 36, words: 35 },
  ]);
  assert.deepEqual(state.timeline.tracks, before);
  state.timeline = applyTimelineCommands(state.timeline, longer.commands);
  assert.equal(picture().sourceInFrames, 24);
  assert.deepEqual(picture().source, pinned);
  const heardLonger = captureAnimaticRange(production, artifacts, sceneId);
  assert.ok(heardLonger.ok);
  assert.equal(heardLonger.range.plan.audio[0]?.sourceInSec, 1.5);
  const longerPlan = { ...heardLonger.range.plan, preset: "master" as const };
  assert.equal(filmDeliveryRefusal(production, longerPlan, artifacts), null);
  speech.words.at(-1)!.endSec -= 1 / 24;
  assert.match(filmDeliveryRefusal(production, longerPlan, artifacts) ?? "", /restore the master/);
  state.timeline = undoTimelineHistory(state.timeline);
  assert.deepEqual(state.timeline.tracks, before);
  state.timeline = applyTimelineCommands(state.timeline, change.commands);
  assert.deepEqual(undoTimelineHistory(state.timeline).tracks, before);
  assert.equal(picture().sourceInFrames, 24);
  assert.deepEqual(picture().source, pinned);
  const placement = () => returnRestoration(production, source.id, piece.shotId);
  const slipRestore = placement();
  assert.ok(slipRestore);
  assert.deepEqual(slipRestore.changes.map(row => [row.from.sourceInFrames, row.to.sourceInFrames]), [[24, 0]]);
  assert.deepEqual(undoTimelineHistory(slipRestore.pictureUndo).tracks, before);
  const cut = captureAnimaticRange(production, artifacts, sceneId);
  assert.ok(cut.ok);
  assert.deepEqual(cut.range.plan.audio.map(item => [item.startSec, item.sourceInSec]), [[.5, 1.5], [3.5, 0]]);
  const delivery = { ...cut.range.plan, preset: "master" as const };
  assert.equal(filmDeliveryRefusal(production, delivery, artifacts), null);
  picture().sourceInFrames--;
  assert.equal(placement(), null, "a manual slip protects the current selection");
  assert.match(filmDeliveryRefusal(production, delivery, artifacts) ?? "", /restore the master/);
  assert.equal(choice()?.restorePicture, false, "preserve a later manual trim");
  picture().sourceInFrames++;
  picture().durationFrames--;
  assert.equal(choice()?.restorePicture, false, "preserve a trim at the far end too");
  picture().durationFrames++;
  const restore = choice();
  assert.ok(restore?.restorePicture);
  if (withPin) assert.ok(!restore.commands.some(item => item.kind === "place" && item.clip.source.kind === "shot"));
  state.timeline = applyTimelineCommands(state.timeline, restore.commands);
  assert.deepEqual(state.timeline.tracks, before);
  assert.ok(placement(), "the confirmed slip and its inverse are both kept for Redo");

  // An early line with no head handle still fits entirely inside its
  // Dialogue clip. Compare both the opening hold and the gap to the reply.
  for (const word of speech.words) { word.startSec -= 1.25; word.endSec -= 1.25; }
  const early = choice();
  assert.ok(early?.checked?.pauses[0], "review the new pause before using the voice");
  assert.deepEqual(early.checked.pauses[0].changes, [
    { side: "before", sceneEdge: true, master: 18, words: 12 }, { side: "after", master: 36, words: 42 }]);
  assert.equal(early.checked.pauses[0].shift, -6);
  assert.equal(early.groupId, "dialogue-pause");
  assert.deepEqual(state.timeline.tracks, before, "cancel needs no undo");
  if (!withPin) {
    // Leave the full reaction in the scene, but give it no reply. The
    // three-second order must use both edges of the six-second scene.
    const solo = structuredClone(production);
    const scene = solo.scenes.find(item => item.id === sceneId)!;
    assert.ok("shots" in scene && scene.script && solo.timeline?.status === "ready");
    scene.script.blocks.pop();
    scene.shots[1]!.covers = [];
    const reply = review.sceneSpeech![1]!.performanceId;
    for (const track of solo.timeline.timeline.tracks) {
      track.clips = track.clips.filter(({ source }) => source.kind !== "performance" || source.performanceId !== reply);
    }
    delete solo.selections[piece.shotId]!.acceptedTakeId;
    const range = captureAnimaticRange(solo, artifacts, sceneId);
    assert.ok(range.ok);
    const pinned = animaticDecision(solo, range.range);
    assert.ok(pinned.ok);
    const approval = latestAnimatic(solo, sceneId)!;
    approval.snapshot = pinned.snapshot;
    const sent = structuredClone(decision);
    approval.digest = sent.request.approvalDigest = "sha256:" + sha256Hex(pinned.snapshot);
    sent.quote.digest = sent.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(sent.request));
    solo.takes.find(item => item.id === source.id)!.params.topviewDecision = sent;
    solo.selections[piece.shotId]!.acceptedTakeId = source.id;
    const tracks = structuredClone(solo.timeline.timeline.tracks);
    const offer = returnVoiceChange(solo, artifacts, source.id);
    assert.ok(offer?.checked);
    assert.equal(offer.groupId, "dialogue-pause");
    assert.deepEqual(solo.timeline.timeline.tracks, tracks);
    const changes = [{ side: "before", sceneEdge: true, master: 18, words: 12 },
      { side: "after", sceneEdge: true, master: 90, words: 96 }];
    assert.deepEqual(offer.checked.pauses[0]?.changes, changes);
    solo.timeline.timeline = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(
      applyTimelineCommands(solo.timeline.timeline, offer.commands))));
    const rows = animaticRows({ ...store.getBundle(), productions: [solo] }, productionId, sceneId);
    assert.deepEqual(rows.find(item => item.key.startsWith("pause:"))?.value, { kind: "pause-revision",
      clipId: piece.clipId, approvedFrame: picture().startFrame + 18, workingFrame: picture().startFrame + 12, changes });
    assert.deepEqual(undoTimelineHistory(solo.timeline.timeline).tracks, tracks);
  }
  const caption = { id: "cu_reply" as const, text: "Reply", startFrame: picture().startFrame, endFrame: picture().startFrame + 12 };
  state.timeline.tracks.push({ kind: "subtitle", id: "tr_titles", name: "Titles", order: 9, muted: false, clips: [], cues: [caption] });
  assert.ok(choice()?.checked?.pauses[0], "a caption that ends at the cue can stay in place");
  caption.endFrame++;
  assert.equal(choice(), null, "a caption on the affected line needs another review");
  state.timeline.tracks.pop();
  const previewStore = Object.create(store, {
    getBundle: { value: () => ({ ...store.getBundle(), productions: [production] }) },
  }) as WorldStore;
  const confirm = { kind: "apply-return-conform", worldId: store.worldId, productionId, sourceId: source.id,
    groupId: early.groupId, sound: early.sound, requestId: ulid(), expectedDigest: early.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(previewStore, { ...confirm, groupId: "dialogue" }), /Review the dialogue/);
  for (const word of speech.words) { word.startSec += 1 / 24; word.endSec += 1 / 24; }
  assert.notEqual(choice()?.expectedDigest, early.expectedDigest);
  await assert.rejects(applyReturnConform(previewStore, confirm), /Review the dialogue/);
  for (const word of speech.words) { word.startSec -= 1 / 24; word.endSec -= 1 / 24; }
  assert.equal(choice()?.expectedDigest, early.expectedDigest);
  state.timeline = applyTimelineCommands(state.timeline, early.commands);
  assert.equal(picture().sourceInFrames, 0);
  assert.deepEqual(undoTimelineHistory(state.timeline).tracks, before);
  const heard = captureAnimaticRange(production, artifacts, sceneId);
  assert.ok(heard.ok);
  const master = { ...heard.range.plan, preset: "master" as const };
  assert.deepEqual(master.audio.map(item => [item.startSec, item.sourceInSec]), [[.5, .5], [3.5, 0]]);
  assert.equal(filmDeliveryRefusal(production, master, artifacts), null);
  for (const word of speech.words) { word.startSec += 1 / 24; word.endSec += 1 / 24; }
  assert.match(filmDeliveryRefusal(production, master, artifacts) ?? "", /restore the master/);
  const original = choice();
  assert.equal(original?.sound, "master");
  state.timeline = applyTimelineCommands(state.timeline, original!.commands);
  assert.deepEqual(state.timeline.tracks, before);
  for (const word of speech.words) { word.startSec -= 2 / 24; word.endSec -= 2 / 24; }
  assert.equal(choice(), null, "the dialogue clip would lose the first spoken frame");

  // Six frames late with no spare picture at the end. The final word
  // still fits, but we must ask before shortening the following pause.
  const strip = ReturnPictureSchema.parse(source.params.topviewPicture);
  strip.durationSec = 3;
  speech.endSec = 3;
  production.takeMediaInfo[source.id]!.mediaInfo.durationSec = 3;
  // The native scan already kept the frame just before the cut at 72.
  strip.samples = strip.samples.filter(sample => sample.at < 3);
  assert.equal(Math.round(strip.samples.at(-1)!.at * 24), 71);
  source.params.topviewPicture = ReturnPictureSchema.parse(strip);
  source.params.topviewCuts = { ...scan, durationSec: 3 };
  const move = (18 + 6) / 24 - speech.words[0]!.startSec;
  for (const word of speech.words) { word.startSec += move; word.endSec += move; }
  const late = choice();
  assert.ok(late?.checked?.pauses[0], "a complete late line can be reviewed without a tail");
  assert.equal(late.groupId, "dialogue-pause");
  assert.equal(late.checked.pauses[0].shift, 6);
  assert.deepEqual(late.checked.pauses[0].changes, [laterQuestion, { side: "after", master: 36, words: 30 }]);
  assert.deepEqual(state.timeline.tracks, before);
  state.timeline = applyTimelineCommands(state.timeline, late.commands);
  state.timeline = ProductionTimelineSchema.parse(JSON.parse(JSON.stringify(state.timeline)));
  assert.equal(picture().sourceInFrames, 0);
  const revisions = () => animaticRows({ ...store.getBundle(), productions: [production] }, productionId, sceneId)
    .filter(row => row.key.startsWith("pause:")).map(row => row.value);
  assert.deepEqual(revisions(), [{ kind: "pause-revision", clipId: piece.clipId,
    approvedFrame: picture().startFrame + 18, workingFrame: picture().startFrame + 24,
    changes: [laterQuestion, { side: "after", master: 36, words: 30 }] }]);
  const played = captureAnimaticRange(production, artifacts, sceneId);
  assert.ok(played.ok);
  assert.equal(filmDeliveryRefusal(production, { ...played.range.plan, preset: "master" }, artifacts), null);
  speech.words[0]!.startSec -= 1 / 24;
  assert.deepEqual(revisions(), [], "a different measurement cannot claim the saved confirmation");
  speech.words[0]!.startSec += 1 / 24;
  state.timeline = undoTimelineHistory(state.timeline);
  assert.deepEqual(state.timeline.tracks, before);
  assert.deepEqual(revisions(), [], "Undo restores the approved pauses");
  for (const word of speech.words) { word.startSec += 1 / 24; word.endSec += 1 / 24; }
  assert.equal(choice(), null, "the dialogue clip would lose the last spoken frame");

  // On a copy, give the same scene a steady room bed and the normal
  // speech-first mix. Rebuild the pinned range and the single-shot order.
  if (withPin) return;
  for (const word of speech.words) { word.startSec -= 1 / 24; word.endSec -= 1 / 24; }
  const room = { ...artifacts[0]!, id: "ar_" + ulid(), file: "room.wav", kind: "audio" as const,
    hash: "sha256:" + sha256Hex("room"), mediaInfo: { hasAudio: true, durationSec: 6 } };
  const media = [...artifacts, room];
  delete production.selections[piece.shotId]!.acceptedTakeId;
  // The pause changes while the picture keeps both original Cut edges.
  if (!withPin) picture().fade = { inFrames: 12, outFrames: 12 };
  state.timeline.tracks.push({ id: "tr_room", name: "Room", kind: "ambience", muted: false, order: 8, clips: [
    { id: "cl_room", startFrame: picture().startFrame + 10, sourceInFrames: 0, durationFrames: 65,
      source: { kind: "artifact", artifactId: room.id, label: "Room" } },
  ] });
  const mixed = captureAnimaticRange(production, media, sceneId);
  assert.ok(mixed.ok);
  const pinnedMix = animaticDecision(production, mixed.range);
  assert.ok(pinnedMix.ok);
  const approval = latestAnimatic(production, sceneId)!;
  approval.snapshot = pinnedMix.snapshot;
  approval.media.push({ path: "artifacts/room.wav", hash: room.hash, file: sha256Hex("room") + ".wav" });
  approval.digest = decision.request.approvalDigest = "sha256:" + sha256Hex(approval.snapshot);
  decision.quote.digest = decision.approval.digest = "sha256:" + sha256Hex(takeRequestMaterial(decision.request));
  production.selections[piece.shotId]!.acceptedTakeId = source.id;
  const mixReview = topviewReturnReview(production, source, piece.shotId, media)!;
  const heardMix = returnDialogueAudition(mixReview);
  assert.ok(heardMix);
  assert.deepEqual(heardMix.mix.speech, [{ startSec: 1, endSec: 2.5 }]);
  // A second clip must cover the entire .42–2.9 s dip or miss it.
  // At 24 fps frames 10 to 69 suffice. Check both edges down to one sample.
  for (const [startSec, endSec, follows] of [
    [0, 6, true], [10 / 24, 70 / 24, true], [11 / 24, 70 / 24, false], [10 / 24, 69 / 24, false],
    [.42, 2.9, true], [.42 + 1 / 48000, 2.9, false], [.42, 2.9 - 1 / 48000, false],
    [.46, .50, false], [2.75, 2.85, false], [0, .40, true], [2.91, 3, true],
  ] as const) {
    const copy = structuredClone(mixReview);
    const snapshot = JSON.parse(copy.remake!.record.snapshot);
    const bed = snapshot.plan.audio.find((item: { clipId: string }) => item.clipId === "cl_room");
    snapshot.plan.audio.push({ ...bed, clipId: "cl_spot", startSec, endSec });
    copy.remake!.record.snapshot = JSON.stringify(snapshot);
    const audition = returnDialogueAudition(copy);
    assert.ok(audition);
    assert.equal(!!audition.dips[0], follows, `spot from ${startSec} to ${endSec}`);
    assert.deepEqual(audition.shortBackgroundFrames, follows ? [] : [24]);
  }
  for (const edit of ["music", "held level", "short spot", "joined speech", "no ducking", "early dip", "long release"]) {
    const copy = structuredClone(mixReview);
    const snapshot = JSON.parse(copy.remake!.record.snapshot);
    const background = snapshot.plan.audio.find((item: { clipId: string }) => item.clipId === "cl_room");
    if (edit === "music") background.role = "music";
    if (edit === "held level") background.ducks = false;
    if (edit === "short spot") background.startSec = .5;
    if (edit === "joined speech") snapshot.plan.speech[0].endSec = 2.75;
    if (edit === "no ducking") snapshot.plan.mix.speechFirst = false;
    if (edit === "early dip") snapshot.plan.mix.lookAheadMs = 600;
    if (edit === "long release") snapshot.plan.mix.releaseMs = 600;
    copy.remake!.record.snapshot = JSON.stringify(snapshot);
    const audition = returnDialogueAudition(copy);
    assert.equal(audition?.dips[0]?.startFrame, edit === "music" ? 24 : undefined, edit);
    assert.deepEqual(audition?.shortBackgroundFrames, edit === "short spot" ? [24] : [], edit);
  }
  const use = returnVoiceChange(production, media, source.id);
  assert.ok(use?.checked?.pauses[0]);
  assert.deepEqual(use.checked.pauses[0].dip, { startFrame: 24, endFrame: 60 });
  const tracks = structuredClone(state.timeline.tracks);
  state.timeline = applyTimelineCommands(state.timeline, use.commands);
  if (!withPin) assert.deepEqual(picture().fade, { inFrames: 12, outFrames: 12 });
  const result = captureAnimaticRange(production, media, sceneId);
  assert.ok(result.ok);
  const plan = result.range.plan;
  const bed = plan.audio.find(item => item.clipId === "cl_room")!;
  assert.deepEqual(bed, mixed.range.plan.audio.find(item => item.clipId === "cl_room"));
  assert.deepEqual(plan.speech, [{ startSec: 1, endSec: 2.5 }, { startSec: 3.5, endSec: 5.5 }]);
  assert.equal(audioGainDbAt(plan, bed, .65), bed.gainDb);
  assert.equal(audioGainDbAt(plan, bed, .95), bed.gainDb + plan.mix.duckingDb, "look-ahead follows the new start");
  assert.equal(audioGainDbAt(plan, bed, 1.25), bed.gainDb + plan.mix.duckingDb);
  assert.equal(audioGainDbAt(plan, bed, 3), bed.gainDb, "release before the next line");
  checkRoomDip(plan);
  assert.equal(filmDeliveryRefusal(production, { ...plan, preset: "master" }, media), null);
  assert.deepEqual(undoTimelineHistory(state.timeline).tracks, tracks);
  const restoreMix = returnVoiceChange(production, media, source.id);
  assert.equal(restoreMix?.sound, "master");
  state.timeline = applyTimelineCommands(state.timeline, restoreMix!.commands);
  assert.deepEqual(state.timeline.tracks, tracks);
  const restoredMix = captureAnimaticRange(production, media, sceneId);
  assert.ok(restoredMix.ok);
  assert.deepEqual(restoredMix.range.plan.speech, mixed.range.plan.speech);
}

async function checkVoiceChoice(store: WorldStore, pass: Take, segments: Take[], matchWords: (index: number, start?: number) => Promise<void>) {
  const { timeline, production, productionId, coordinator, deliver, calls } = deliveryProbe(store, true);
  const choice = () => returnVoiceChange(production(), store.getBundle().artifacts, pass.id);
  const score = topviewReturnReview(production(), pass, "sh_12", store.getBundle().artifacts)!.decision.request;
  assert.equal(score.sound, "checked-return-or-master");
  const history = (kind: "undo" | "redo") => applyHumanTimelineCommand(store, productionId, { kind, baseRevision: timeline().revision });
  // A newer edit can supersede a job before anyone approves a second version.
  const reading = timeline().tracks.flatMap(track => track.clips).find(clip => clip.source.kind === "performance")!;
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "set-clip-gain", clipId: reading.id, gainDb: -7 }] });
  const edited = structuredClone(production());
  const target = { shotId: score.pieces[0]!.shotId, takeId: segments[0]!.id };
  const diagnose = () => topviewReturnReview(production(), segments[0]!, target.shotId, store.getBundle().artifacts)!;
  assert.equal(diagnose().changedScene, score.sceneId);
  await assert.rejects(acceptTake(store, production(), { ...target, by: "user" }), /approved edit/i);
  await assert.rejects(applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "switch-take", ...target }] }), /approved edit/i);
  assert.deepEqual(production().selections, edited.selections);
  assert.deepEqual(production().reviews, edited.reviews);
  assert.deepEqual(production().timeline, edited.timeline);
  await history("undo");
  assert.equal(diagnose().changedScene, null);
  const placePictures = (count: number) => applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: score.pieces.slice(0, count).flatMap((piece, index) => [
      { kind: "switch-take" as const, shotId: piece.shotId, takeId: segments[index]!.id },
      { kind: "set-clip-audio" as const, clipId: TimelineClipIdSchema.parse(piece.clipId), audio: "mute" as const },
    ]) });
  await placePictures(1);
  const firstOnly = structuredClone(production());
  assert.equal(returnPictureAndVoices(firstOnly, store.getBundle().artifacts, pass.id), null, "keep an existing selection");
  const source = firstOnly.takes.find(item => item.id === pass.id)!;
  const strip = ReturnPictureSchema.parse(source.params.topviewPicture);
  source.params.topviewPicture = strip;
  const artifacts = store.getBundle().artifacts;
  const current = () => topviewReturnReview(firstOnly, segments[0]!, target.shotId, artifacts)!;
  assert.equal(current().changedScene, null);
  const boundary = strip.samples.find(sample => sample.at === segments[1]!.segment!.inSec)!;
  boundary.finding = "change";
  assert.match(returnPictureHold(firstOnly, segments[1]!, artifacts)!, /picture at frame/);
  assert.ok(current().remake, "a finding in the next segment cannot invalidate the clean selection");
  assert.equal(returnPictureHold(firstOnly, segments[0]!, artifacts), null);
  strip.samples[0]!.finding = "flash";
  assert.match(returnPictureHold(firstOnly, segments[0]!, artifacts)!, /picture at frame 0/);
  const flagged = current();
  assert.equal(flagged.mapping, null);
  assert.equal(flagged.remake, null, "a finding inside the selected segment still blocks reconstruction");
  assert.equal(flagged.retake?.sourceId, pass.id, "the reported movie can still be reviewed for a retake");
  await history("undo");
  // The question now matches exactly. A six-frame change to the
  // reply's pause must not travel with the independent first shot.
  await matchWords(0);
  const preview = { clipId: score.pieces[0]!.clipId, start: 0 };
  const question = returnPictureAndVoices(production(), artifacts, pass.id, preview);
  assert.ok(question);
  assert.equal(question.checked.voices.size, 1);
  assert.deepEqual(question.checked.pauses, []);
  assert.equal(returnPictureAndVoices(production(), artifacts, pass.id, { ...preview, start: 1 }), null);
  const beforeQuestion = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(beforeQuestion.ok);
  const priorTracks = structuredClone(timeline().tracks);
  const priorSelections = structuredClone(production().selections);
  const useQuestion = { kind: "apply-return-conform", worldId: store.worldId, productionId, sourceId: pass.id,
    requestId: ulid(), groupId: preview.clipId, sound: "picture-and-take", sourceInFrame: 0,
    expectedDigest: question.expectedDigest } satisfies ClientMessage;
  await matchWords(0, .5);
  await assert.rejects(applyReturnConform(store, useQuestion), /changed/);
  await matchWords(0);
  await applyReturnConform(store, { ...useQuestion, requestId: ulid() });
  await store.reload();
  assert.equal(production().selections.sh_12?.acceptedTakeId, segments[0]!.id);
  assert.deepEqual(production().selections.sh_13, priorSelections.sh_13);
  const kept = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(kept.ok);
  const heard = kept.range.plan.audio.filter(item => item.role === "dialogue");
  assert.equal(heard[0]!.path, diagnose().sourcePath);
  assert.deepEqual(heard[1], beforeQuestion.range.plan.audio.filter(item => item.role === "dialogue")[1]);
  // Finish the picture from the same pass without taking the early reply.
  // Only that second shot needs sync review against the original recording.
  const replySlot = score.pieces[1]!;
  const muted = returnPictureChange(production(), diagnose(), replySlot.clipId, replySlot.takeStart);
  assert.ok(muted);
  await applyReturnConform(store, { kind: "apply-return-conform", worldId: store.worldId, productionId,
    sourceId: pass.id, requestId: ulid(), groupId: replySlot.clipId, sourceInFrame: replySlot.takeStart,
    expectedDigest: muted.expectedDigest });
  await store.reload();
  const mixed = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(mixed.ok);
  assert.deepEqual(mixed.range.plan.audio, kept.range.plan.audio);
  const delivery = { ...mixed.range.plan, preset: "master" as const };
  const shorter = structuredClone(production());
  shorter.takeChecks![segments[1]!.id]!.returnSpeech!.words.at(-1)!.endSec -= 1 / score.frameRate;
  assert.match(filmDeliveryRefusal(shorter, delivery, artifacts) ?? "", /needs review at Cut frame 84/);
  shorter.takeChecks![segments[0]!.id]!.returnSpeech!.words.at(-1)!.endSec -= 1 / score.frameRate;
  assert.match(filmDeliveryRefusal(shorter, delivery, artifacts) ?? "", /restore the master/);
  const secondShot = { takeId: segments[1]!.id, shotId: "sh_13" };
  const pictureOnly = returnRestoration(production(), secondShot.takeId, secondShot.shotId);
  assert.ok(pictureOnly && !pictureOnly.combined && pictureOnly.dialogue.length === 0);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision,
    restoreReturn: { ...secondShot, timelineHash: pictureOnly.timelineHash } });
  await store.reload();
  const remaining = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(remaining.ok);
  assert.deepEqual(remaining.range.slots, kept.range.slots);
  assert.deepEqual(remaining.range.plan.audio, kept.range.plan.audio);
  const restoration = returnRestoration(production(), segments[0]!.id, "sh_12");
  assert.ok(restoration?.combined && restoration.dialogue.length === 1);
  assert.equal(choice()?.sound, "master");
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision,
    restoreReturn: { ...target, timelineHash: restoration.timelineHash } });
  await store.reload();
  assert.deepEqual(production().selections, priorSelections);
  assert.deepEqual(timeline().tracks, priorTracks);
  await matchWords(0, .5);
  await placePictures(2);
  const before = structuredClone(timeline().tracks);
  const revisions = () => animaticRows(store.getBundle(), productionId, score.sceneId)
    .filter(row => row.key.startsWith("pause:")).map(row => row.value);
  const early = choice();
  assert.ok(early?.checked);
  assert.equal(early.groupId, "dialogue-pause");
  assert.deepEqual(early.checked.pauses.map(item => item.shift), [-6, -6]);
  assert.deepEqual(early.checked.pauses.flatMap(item => item.changes), [
    { side: "before", sceneEdge: true, master: 18, words: 12 }, { side: "before", master: 36, words: 36 }, earlierReply]);
  // A late question and early reply consume twelve frames of one pause.
  await matchWords(0, 1);
  const both = choice();
  assert.ok(both?.checked);
  assert.deepEqual(both.checked.pauses.map(item => item.shift), [6, -6]);
  const cueFrames = (bundle = store.getBundle()) => {
    const film = bundle.productions.find(item => item.meta.id === productionId)!;
    const scene = film.scenes.find(item => item.id === score.sceneId)!;
    const shots = orderedShots(scene);
    const view = sceneScore({ scene, beats: [shots.map(item => item.id)], defaults: undefined, nameOf: id => id });
    const clock = scoreClock({ shots, lines: view.beats.flatMap(beat => beat.lines), sound: scene.score!.sound!,
      saved: { production: film, sceneId: scene.id, artifacts } });
    const rows = sceneSoundRows(bundle, productionId, scene.id);
    const frames = clock.cues.slice(0, 2).map(cue => Math.round(cue.at * 24));
    assert.deepEqual(clock.cues.map(cue => cue.text), ["Bell", "Latch", "Room dip", "Box closes"]);
    assert.deepEqual(clock.cues.slice(2).map(cue => cue.cutFrame), frames);
    assert.deepEqual(rows.filter(item => item.key.startsWith("line:")).map(item => (item.value as { cueFrame?: number }).cueFrame), frames);
    const spots = rows.filter(item => item.key.startsWith("cue:")).map(item => item.value as { sceneAtSec: number; sceneEndSec?: number });
    assert.deepEqual(spots.map(item => item.sceneAtSec * 24), frames);
    assert.equal(spots[0]!.sceneEndSec, spots[0]!.sceneAtSec + .5);
    return frames;
  };
  assert.deepEqual(cueFrames(), [18, 90], "the sound marks follow first words, not the heads of the files");
  assert.deepEqual(both.checked.pauses.map(item => item.cues), [["Bell", "Room dip"], ["Latch", "Box closes"]]);
  const renamed = structuredClone(production());
  renamed.scenes.find(item => item.id === score.sceneId)!.score!.sound!.cues![0]!.text = "Knock";
  const recheck = returnVoiceChange(renamed, artifacts, pass.id);
  assert.notEqual(recheck?.expectedDigest, both.expectedDigest, "a renamed sound cannot use the earlier comparison");
  const longer = structuredClone(production());
  longer.scenes.find(item => item.id === score.sceneId)!.score!.spots![0]!.endSec = 1;
  const longerDip = returnVoiceChange(longer, artifacts, pass.id);
  assert.ok(longerDip?.checked);
  assert.notEqual(longerDip.expectedDigest, both.expectedDigest, "a longer dip needs a new comparison even with the same label");
  const exchange = { kind: "apply-return-conform", worldId: store.worldId, productionId, sourceId: pass.id,
    groupId: both.groupId, sound: both.sound, requestId: ulid(), expectedDigest: both.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(store, { ...exchange, expectedDigest: early.expectedDigest }), /Review the dialogue/);
  await assert.rejects(applyReturnConform(store, { ...exchange, groupId: "dialogue" }), /Review the dialogue/);
  assert.deepEqual(timeline().tracks, before);
  await applyReturnConform(store, exchange);
  await store.reload();
  assert.deepEqual(cueFrames(), [24, 84], "only the two confirmed words move their cue marks");
  const draft = structuredClone(store.getBundle());
  const draftFilm = draft.productions.find(item => item.meta.id === productionId)!;
  const scene = draftFilm.scenes.find(item => item.id === score.sceneId)!;
  if (!("shots" in scene)) throw new Error("Expected a linear scene");
  scene.shots.push({ id: "sh_new", number: 14, title: "Another angle", description: "The latch.", durationSec: 3 });
  scene.version++;
  const layout = captureAnimaticRange(draftFilm, artifacts, score.sceneId);
  assert.ok(!layout.ok && layout.layout?.unplaced.length === 1);
  assert.deepEqual(cueFrames(draft), [24, 84], "drafting an angle keeps confirmed words in Direct and Chat");
  assert.deepEqual(captureAnimaticRange(draftFilm, artifacts, score.sceneId), layout, "the draft still needs placement");
  draftFilm.scenes[draftFilm.scenes.indexOf(scene)] = migrateLegacyScene(scene);
  assert.deepEqual(cueFrames(draft), [24, 84], "an unplaced angle in Flow keeps the same timing");
  assert.deepEqual(revisions(), [
    { kind: "pause-revision", clipId: score.pieces[0]!.clipId, approvedFrame: 18, workingFrame: 24, changes: [laterQuestion] },
    { kind: "pause-revision", clipId: score.pieces[1]!.clipId, approvedFrame: 90, workingFrame: 84,
      changes: [{ side: "before", master: 36, words: 24 }, earlierReply] },
  ]);
  const changed = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(changed.ok);
  const check = finalSceneForReview(production(), artifacts, changed.range);
  assert.ok(check.ok && !check.reviewed);
  assert.deepEqual(check.plan.audio.map(item => [item.path, item.sourceInSec]),
    [[both.checked.sourcePath, .5], [both.checked.sourcePath, 3.5]]);
  const partial = structuredClone(production());
  if (partial.timeline?.status !== "ready") throw new Error("Expected a saved exchange");
  const first = partial.timeline.timeline.tracks.flatMap(track => track.clips)
    .find(clip => clip.source.kind === "performance" && clip.source.takeSound?.offsetSec === .5);
  if (first?.source.kind !== "performance") throw new Error("Expected the returned question");
  delete first.source.takeSound;
  assert.equal(confirmedCueFrames(partial, artifacts, score.sceneId), undefined);
  assert.equal(confirmedCueFrames({ ...partial, scenes: draftFilm.scenes }, artifacts, score.sceneId), undefined,
    "ignoring a draft picture cannot restore a broken pair of voices");
  const broken = captureAnimaticRange(partial, artifacts, score.sceneId);
  assert.ok(broken.ok);
  assert.equal(finalSceneForReview(partial, artifacts, broken.range).ok, false, "the reply alone cannot keep a shared pause");
  assert.match(filmDeliveryRefusal(partial, { ...broken.range.plan, preset: "master" }, artifacts) ?? "", /restore the master/);
  await history("undo");
  assert.deepEqual(timeline().tracks, before);
  assert.deepEqual(revisions(), []);
  assert.deepEqual(cueFrames(), [18, 90]);
  await matchWords(0);
  // Only the reply is early. It has no head handle across the verified
  // picture cut. Check the pause against the other speaker in this pass.
  const reply = choice();
  assert.ok(reply?.checked?.pauses[0]);
  assert.equal(reply.groupId, "dialogue-pause");
  const shared = { side: "before", master: 36, words: 30 };
  const pause = { clipId: score.pieces[1]!.clipId, approvedFrame: 90, workingFrame: 84, changes: [shared, earlierReply] };
  assert.deepEqual(reply.checked.pauses[0].changes, pause.changes);
  assert.deepEqual(timeline().tracks, before, "a preview leaves both masters in place");
  const confirm = { kind: "apply-return-conform", worldId: store.worldId, productionId, sourceId: pass.id,
    groupId: reply.groupId, sound: reply.sound, requestId: ulid(), expectedDigest: reply.expectedDigest } satisfies ClientMessage;
  // An older preview omitted the closing hold. Refresh it, but preserve
  // the saved clip identity of an already confirmed edit.
  const oldPreview = sha256(canonicalJson({ takeId: pass.id, sound: reply.sound, commands: reply.commands,
    timeline: reply.timelineHash, approvalId: score.approvalId, approvalDigest: score.approvalDigest }));
  await assert.rejects(applyReturnConform(store, { ...confirm, expectedDigest: oldPreview }), /Review the dialogue/);
  assert.deepEqual(timeline().tracks, before);
  assert.equal(reply.checked.pauses[0].digest, sha256(canonicalJson({ takeId: pass.id, approval: score.approvalDigest,
    performanceId: score.dialogueCues![1]!.performanceId, first: 84, end: 108, shift: -6, changes: [shared] })));
  await assert.rejects(applyReturnConform(store, { ...confirm, groupId: "dialogue" }), /Review the dialogue/);
  await applyReturnConform(store, confirm);
  await store.reload();
  assert.deepEqual(revisions(), [{ kind: "pause-revision", ...pause }]);
  const played = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(played.ok);
  const viewing = finalSceneForReview(production(), artifacts, played.range);
  assert.ok(viewing.ok && !viewing.reviewed);
  assert.deepEqual(viewing.plan.audio.map(item => [item.path, item.sourceInSec]),
    [[reply.checked.sourcePath, .5], [reply.checked.sourcePath, 3.5]]);
  assert.deepEqual(timeline().tracks.filter(track => track.kind === "picture"), before.filter(track => track.kind === "picture"));
  await matchWords(1);
  assert.match(filmDeliveryRefusal(production(), viewing.plan, artifacts) ?? "", /restore the master/);
  await history("undo");
  assert.deepEqual(timeline().tracks, before, "one Undo restores both masters");
  assert.deepEqual(revisions(), []);
  await assert.rejects(applyReturnConform(store, { ...confirm, requestId: ulid() }), /Review the dialogue/);
  await history("undo");
  // Both lines now match. A single-shot choice must never bring in
  // the first voice along with the reply on an already edited Cut.
  const second = { clipId: score.pieces[1]!.clipId, start: score.pieces[1]!.takeStart };
  assert.equal(returnPictureAndVoices(production(), artifacts, pass.id, second)?.checked.voices.size, 1);
  assert.ok(firstOnly.timeline?.status === "ready");
  assert.equal(returnPictureAndVoices({ ...production(), selections: firstOnly.selections, timeline: firstOnly.timeline },
    artifacts, pass.id, second), null);
  // The cached measurement still names the reviewed movie. Swap one byte
  // on disk without changing its size, path, job or any selection.
  const file = join(store.dir, diagnose().sourcePath!);
  const original = await readFile(file), replaced = Buffer.from(original);
  replaced[replaced.length - 1] = replaced.at(-1)! ^ 1;
  const prior = structuredClone(production());
  for (const choose of [
    () => acceptTake(store, production(), { ...target, by: "user" }),
    () => acceptPass(store, production(), { takeId: pass.id, by: "user" }),
    () => placePictures(2),
    () => history("redo"),
  ]) {
    await writeFile(file, replaced);
    try {
      await assert.rejects(choose(), /restore the original return/i);
    } finally {
      // A refused write rescans the world. Restore the known measurement
      // so every route has to detect the replacement for itself.
      await writeFile(file, original);
      await store.reload();
    }
    assert.deepEqual(production().selections, prior.selections);
    assert.deepEqual(production().timeline, prior.timeline);
    assert.deepEqual(production().reviews, prior.reviews);
  }
  for (const withPin of [false, true]) await checkTailSlip(store, pass, segments[0]!, withPin);
  await history("redo");
  const change = choice();
  assert.ok(change?.checked, "both timed lines match the masters");
  const message = { kind: "apply-return-conform", worldId: store.worldId, productionId, sourceId: pass.id, groupId: "dialogue",
    sound: change.sound, requestId: ulid(), expectedDigest: change.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(store, { ...message, sourceInFrame: 0 }), /picture slot separately/);
  assert.deepEqual(timeline().tracks, before);
  const movie = join(store.dir, change.checked.sourcePath), saved = await readFile(movie);
  await writeFile(movie, "changed");
  await assert.rejects(applyReturnConform(store, message), /changed/);
  await writeFile(movie, saved);
  await store.reload();
  assert.deepEqual(timeline().tracks, before);
  assert.equal(choice()?.expectedDigest, message.expectedDigest, "reopen after restoring the original file");
  await applyReturnConform(store, message);
  await assert.rejects(applyReturnConform(store, message), /changed/);
  const savedCut = production().timeline;
  const voice = timeline().tracks.flatMap(track => track.clips).find(clip =>
    clip.source.kind === "performance" && clip.source.takeSound?.takeId === pass.id)?.source;
  if (savedCut?.status !== "ready" || voice?.kind !== "performance") throw new Error("Expected checked dialogue");
  await assert.rejects(placeSelectedPerformance(store, {
    kind: "place-selected-performance", requestId: ulid(), worldId: store.worldId, productionId,
    performanceId: voice.performanceId, leadInSec: voice.leadInSec, timing: voice.timing,
    expectedTimelineRevision: savedCut.timeline.revision, expectedTimelineHash: savedCut.hash!,
    expectedSelectionHash: production().performanceReview.selectionHash,
  }), /Restore master dialogue/);
  assert.deepEqual(production().timeline, savedCut, "placing a read cannot silently detach a line from the pass");
  const captured = captureAnimaticRange(production(), store.getBundle().artifacts, score.sceneId);
  if (!captured.ok) throw new Error(captured.reason);
  const again = await inspectTakeScore(store, { kind: "inspect-take-score", requestId: ulid(), worldId: store.worldId,
    productionId, sceneId: score.sceneId, approvalId: score.approvalId, resolution: score.resolution, sound: score.sound,
    clipIds: score.pieces.map(item => item.clipId) });
  if (!again.ok) throw new Error(again.reason);
  assert.deepEqual(again.request, score, "a new score keeps the approved voice guides");
  assert.deepEqual(captured.range.plan.audio.map(item => [item.path, item.startSec, item.sourceInSec, item.endSec]), [
    [change.checked.sourcePath, .5, .5, 2.5], [change.checked.sourcePath, 3.5, 3.5, 5.5],
  ]);
  const { plan } = captured.range;
  const final = finalSceneForReview(production(), store.getBundle().artifacts, captured.range);
  if (!final.ok) throw new Error(final.reason);
  const chat = animaticRows(store.getBundle(), productionId, score.sceneId);
  assert.match(JSON.stringify(chat[0]?.value), /"status":"approved"/);
  assert.deepEqual(chat.filter(row => row.key.startsWith("check:")), []);
  assert.match(JSON.stringify(chat[0]?.value), /"editDigest":"sha256:/);
  assert.deepEqual(final.plan.audio.map(item => item.path), [change.checked.sourcePath, change.checked.sourcePath],
    "final viewing plays the two checked lines even though a new Score keeps the original guides");
  const incomplete = { ...production(), takeChecks: {} };
  const progress = (value: ReturnType<typeof production>) => episodeAnimaticProgress({
    ...value, episodes: [{ id: "ep_2", version: 1, order: 2, title: "Episode 2", scenes: [score.sceneId] }],
  }, store.getBundle().artifacts, "ep_2");
  assert.equal(progress(production()).next?.step, "review", "checked take dialogue needs final viewing, not another master");
  const watched = { ...production(), finalSceneReviews: [{ format: 1 as const, requestId: ulid(), productionId,
    sceneId: score.sceneId, approvalId: final.approvalId, digest: final.digest, by: "user" as const, ts: new Date().toISOString(),
    startFrame: captured.range.startFrame, endFrame: captured.range.endFrame }] };
  assert.equal(progress(watched).rows[0]?.step, "reviewed");
  assert.equal(progress(watched).next, undefined);
  assert.equal(progress({ ...watched, takeChecks: {} }).next?.step, "coverage", "lost evidence reopens the scene");
  const missing = animaticRows({ ...store.getBundle(), productions: [incomplete] }, productionId, score.sceneId);
  assert.match(JSON.stringify(missing[0]?.value), /"status":"changed"/);
  const repair = animaticDecision(incomplete, captured.range);
  assert.ok(!repair.ok);
  assert.deepEqual(repair.issues.map(item => [item.startFrame, item.endFrame]), [[12, 60], [84, 132]]);
  const checks = missing.filter(row => row.key.startsWith("check:"));
  assert.equal(checks.length, 2, "one repair per line, without an extra placement");
  for (const { value } of checks) assert.match(JSON.stringify(value), /Take diagnostics or restore the master/);
  assert.match(filmDeliveryRefusal(incomplete, { ...plan, preset: "master" }, store.getBundle().artifacts) ?? "", /restore the master/);
  assert.equal(returnVoiceChange(incomplete, store.getBundle().artifacts, pass.id)?.sound, "master");
  const pcm = await tools.dialoguePcm!(plan, plan.audio.map(item => join(store.dir, item.path)), store.closingSignal);
  assert.equal(pcm.length, 6 * 16000);
  for (const [index, start] of [8000, 56000].entries()) {
    const tone = pcm.subarray(start, start + 32000);
    const rises = tone.filter((sample, i) => i && tone[i - 1]! <= .02 && sample > .02);
    assert.ok(Math.abs(rises.length - 96000 / (2 * Math.PI * (9 + index))) < 4, "one complete reading on the Cut");
  }
  assert.ok(pcm.subarray(40100, 55900).every(sample => Math.abs(sample) < .001), "keep the pause on the Cut");
  const excerpt = await deliver(13, 14);
  assert.equal(excerpt?.status, "done", "a checked voice needs no master playback review");
  assert.equal(excerpt?.filmDelivery?.draftReviewFrame, 13, "verified dialogue still needs a final scene viewing");
  const film = await deliver(0, 144);
  assert.ok(film?.status === "done" && film.output, film?.error ?? "Expected the rendered scene");
  const output = join(store.dir, film.output);
  const frames = spawnSync(ffprobe, ["-v", "error", "-select_streams", "v:0", "-count_frames",
    "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", output], { windowsHide: true, timeout: 30000 });
  assert.equal(Number(frames.stdout), 144, String(frames.stderr));
  // Compare with dialoguePcm's arithmetic mean, including its resampling rate.
  const decoded = spawnSync(ffmpeg, ["-nostdin", "-v", "error", "-i", output, "-vn", "-af", "pan=mono|c0=0.5*c0+0.5*c1,aresample=16000",
    "-f", "f32le", "pipe:1"], { windowsHide: true, timeout: 30000 });
  assert.equal(decoded.status, 0, String(decoded.stderr));
  assert.ok(decoded.stdout.length >= pcm.length * 4);
  for (const [from, end] of [[8000, 40000], [56000, 88000]] as const) {
    let dot = 0, a = 0, b = 0;
    for (let i = from; i < end; i++) {
      const x = pcm[i]!, y = decoded.stdout.readFloatLE(i * 4);
      dot += x * y; a += x * x; b += y * y;
    }
    assert.ok(dot / Math.sqrt(a * b) > .99, "the decoded voice stays on the Cut clock");
    assert.ok(Math.abs(Math.sqrt(b / a) - 1) < .08, "expected a single reading, got a level ratio of " + Math.sqrt(b / a));
  }
  for (let i = 40320; i < 55680; i++) assert.ok(Math.abs(decoded.stdout.readFloatLE(i * 4)) < .002);
  assert.equal(calls(), 2);
  await history("undo");
  assert.deepEqual(timeline().tracks, before);
  await history("redo");
  await store.reload();
  const restore = choice()!;
  assert.equal(restore.sound, "master");
  await writeFile(movie, "changed");
  await assert.rejects(deliver(13, 14), /Restore the original take audio/);
  assert.equal(calls(), 2);
  await applyReturnConform(store, { ...message, requestId: ulid(), sound: restore.sound, expectedDigest: restore.expectedDigest });
  await writeFile(movie, saved);
  await store.reload();
  assert.equal((await deliver(13, 14))?.status, "failed", "restored master still needs review");
  await history("undo");
  await history("undo");
  await history("undo");
  // The same delivered mix can be placed directly from the drawings.
  const drawings = structuredClone(timeline().tracks);
  const originalSelections = structuredClone(production().selections);
  const pair = returnPictureAndVoices(production(), artifacts, pass.id);
  assert.ok(pair && !pair.checked.pauses.length && pair.groupId === "dialogue");
  assert.equal(returnPictureAndVoices({ ...production(), takeChecks: {} }, artifacts, pass.id), null);
  await assert.rejects(applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: pair.baseRevision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: pair.commands, reviewedConform: true }), /selected-performance placement/);
  const together = { ...message, requestId: ulid(), sound: "picture-and-take", expectedDigest: pair.expectedDigest } satisfies ClientMessage;
  await assert.rejects(applyReturnConform(store, { ...together, expectedDigest: message.expectedDigest }), /changed/);
  await assert.rejects(applyReturnConform(store, { ...together, sourceInFrame: 0 }), /separately/);
  await applyReturnConform(store, together);
  await assert.rejects(applyReturnConform(store, together), /changed/);
  await store.reload();
  assert.equal(timeline().revision, pair.baseRevision + 1);
  const combined = captureAnimaticRange(production(), artifacts, score.sceneId);
  assert.ok(combined.ok);
  assert.deepEqual(combined.range.plan.audio, plan.audio);
  assert.deepEqual(combined.range.slots, captured.range.slots);
  const review = finalSceneForReview(production(), artifacts, combined.range);
  assert.ok(review.ok && !review.reviewed);
  const inverse = returnRestoration(production(), target.takeId, target.shotId);
  assert.ok(inverse?.combined && !inverse.soundUndos.length);
  await history("undo");
  assert.deepEqual(production().selections, originalSelections);
  assert.deepEqual(timeline().tracks, drawings);
  await history("redo");
  assert.equal(choice()?.sound, "master");
  await history("undo");
  // Correct words can come from the wrong mouth. Hold only this footage
  // and keep the reason and the replacement order reviewable after Redo.
  const at = diagnose().dialogue.cues[0]!.firstWordFrame! / score.frameRate;
  const interval = findingWindow(at, diagnose().picture!.durationSec);
  const flag = { kind: "review-return-finding", requestId: ulid(), productionId, worldId: store.worldId, at,
    sourceId: pass.id, sourceHash: pass.mediaHash!, approvalId: score.approvalId, approvalDigest: score.approvalDigest,
    previousId: null, finding: "change", decision: { kind: "flag", issue: "wrong-speaker", ...interval } } satisfies ClientMessage;
  await assert.rejects(reviewReturnFinding(store, { ...flag, at: 0 }), /one dialogue line/);
  await reviewReturnFinding(store, flag);
  await store.reload();
  assert.deepEqual(diagnose().dialogue.differences, []);
  assert.equal(diagnose().picture!.samples.find(item => item.at === at)?.reported, "wrong-speaker");
  assert.equal(returnPictureAndVoices(production(), artifacts, pass.id), null);
  await assert.rejects(history("redo"), /picture at frame/);
  assert.deepEqual(production().selections, originalSelections);
  assert.deepEqual(timeline().tracks, drawings);
  const retake = await inspectRetake(store, diagnose());
  if (!retake.ok) throw new Error(retake.reason);
  assert.match(retake.request.prompt, /Only the assigned speaker/);
  assert.deepEqual(retake.request.inputAudios, score.inputAudios);
  const allow = { ...flag, requestId: ulid(), previousId: flag.requestId,
    decision: { kind: "allow", reason: "The listener is yawning.", ...interval } } satisfies ClientMessage;
  await reviewReturnFinding(store, allow);
  await history("redo");
  const placed = structuredClone(production().timeline);
  const reopen = { ...flag, requestId: ulid(), previousId: allow.requestId, decision: { kind: "reopen" } } satisfies ClientMessage;
  await reviewReturnFinding(store, reopen);
  await store.reload();
  assert.deepEqual(production().timeline, placed);
  assert.equal(diagnose().remake, null);
  assert.equal(finalSceneForReview(production(), artifacts, combined.range).ok, false);
  assert.ok(diagnose().retake, "keep the report reviewable when picture and voices are already on the Cut");
  assert.equal(topviewReturnReview({ ...production(), takeChecks: {} }, pass, target.shotId, artifacts)?.retake, null,
    "a report cannot stand in for checked words");
  for (const retakeFor of [undefined, segments[0]!.id]) {
    const other = await inspectTakeScore(store, { kind: "inspect-take-score", requestId: ulid(), worldId: store.worldId,
      productionId, sceneId: score.sceneId, approvalId: score.approvalId, resolution: score.resolution, sound: score.sound,
      clipIds: score.pieces.map(item => item.clipId), ...(retakeFor && { retakeFor }) });
    assert.ok(!other.ok && /scene changed/.test(other.reason));
  }
  const afterReopen = await inspectRetake(store, diagnose());
  if (!afterReopen.ok) throw new Error(afterReopen.reason);
  assert.deepEqual(afterReopen.request, retake.request);
  assert.equal((await deliver(23, 24))?.status, "failed", "an open speaker report still holds the take's voice");
  await reviewReturnFinding(store, { ...allow, requestId: ulid(), previousId: reopen.requestId });
  assert.ok(finalSceneForReview(production(), artifacts, combined.range).ok);
  // A picture fault in the same shot must block only the sampled frames.
  // Both excerpts use the returned voice, including the frame just before it.
  const entrance = { ...flag, at: 1, requestId: ulid(), previousId: null,
    decision: { kind: "flag", issue: "entrance", ...findingWindow(1, 6) } } satisfies ClientMessage;
  await reviewReturnFinding(store, entrance);
  const held = await deliver(24, 25);
  assert.equal(held?.status, "failed");
  assert.match(held?.error ?? "", /Cut frame 24.*source frame 24/);
  assert.equal(calls(), 2, "the reports stop delivery before encoding");
  const clean = await deliver(23, 24);
  assert.equal(clean?.status, "done", clean?.error ?? "unaffected frame");
  assert.equal(clean?.filmDelivery?.draftReviewFrame, 23, "the scene still needs review");
  const excerptPlan = buildRenderPlan({ production: production(), artifacts, timeline: placed, preset: "master",
    scope: { kind: "range", startFrame: 23, endFrame: 24 } });
  assert.ok(excerptPlan.ok);
  assert.equal(filmDeliveryRefusal(production(), excerptPlan.plan, artifacts), null);
  assert.match(filmDeliveryRefusal({ ...production(), takeChecks: {} }, excerptPlan.plan, artifacts) ?? "", /restore the master/);
  assert.equal(finalSceneForReview(production(), artifacts, combined.range).ok, false);
  assert.equal(diagnose().remake, null);
  assert.deepEqual(production().timeline, placed);
  await reviewReturnFinding(store, { ...allow, at: entrance.at, requestId: ulid(), previousId: entrance.requestId,
    decision: { kind: "allow", reason: "A reflection in the window.", ...findingWindow(entrance.at, 6) } });
  assert.ok(finalSceneForReview(production(), artifacts, combined.range).ok);
  await history("undo");
  assert.equal(calls(), 3, "only the clean excerpt added an export");
  await coordinator["changeLog"].drain();
}

export async function checkDeliverySound(store: WorldStore, review: NonNullable<ReturnType<typeof topviewReturnReview>>) {
  const { timeline, production, productionId, coordinator, deliver, events, calls } = deliveryProbe(store);
  const [first] = review.slots;
  assert.ok(first?.segmentId);
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [
      { kind: "add-track", trackId: "tr_return", trackKind: "audio", name: "Return" },
      { kind: "place", trackId: "tr_return", clip: { id: "cl_return", startFrame: 0, durationFrames: first.takeEnd,
        sourceInFrames: 0, source: { kind: "take", takeId: first.segmentId, label: "Return" } } },
    ] });
  const sceneId = review.remake!.request.sceneId;
  const approval = latestAnimatic(production(), sceneId)!;
  const reviewMix = () => {
    const captured = captureAnimaticRange(production(), store.getBundle().artifacts, sceneId);
    if (!captured.ok) throw new Error(captured.reason);
    return animaticDecision(production(), captured.range);
  };
  const mix = reviewMix();
  assert.ok(!mix.ok, "a returned voice playing over its master cannot be approved");
  assert.deepEqual(mix.issues.map(issue => [issue.startFrame, issue.endFrame]), [[12, 60]]);
  assert.match(mix.reason, /Mute the take/);
  await assert.rejects(approveAnimatic(store, { kind: "approve-animatic", requestId: ulid(), worldId: store.worldId,
    productionId, sceneId, previousId: approval.requestId, expectedDigest: approval.digest }), /Mute the take/);
  assert.deepEqual(latestAnimatic(production(), sceneId), approval);
  const blocked = await deliver(8, first.takeEnd);
  assert.equal(blocked?.status, "failed");
  assert.match(blocked?.error ?? "", /recording overlap at Cut frame 12/);
  const card = ConversationActionCardSchema.parse({ ...receiptBinding("cv_" + ulid(), store.worldId),
    actionKind: "world-chat-production-cut-export", authorityKind: "export", authority: { kind: "export", id: "ex_" + ulid() },
    cardFamily: "host-action", status: "running", availableDecisions: [] });
  const action = ProductionCutExportModelActionSchema.parse({ kind: "production-cut-export", productionId,
    scope: { kind: "production" }, preset: "master", checkReceiptIds: [newId("check")] });
  const result = await coordinator["startProductionExportForConversationAction"](store, action, card);
  assert.equal(result.status, "failed");
  assert.equal(events.findLast(event => event.type === "export.progress")?.error, blocked.error);
  assert.equal(calls(), 0);
  // Same path, size, Cut revision and cached probe. Only the bytes changed.
  const path = join(store.dir, review.sourcePath!);
  const original = await readFile(path);
  const changed = Buffer.from(original);
  changed[changed.length - 1] = changed.at(-1)! ^ 1;
  await writeFile(path, changed);
  const alteredSound = await deliver(11, 12);
  assert.equal(alteredSound?.status, "failed", "one frame of changed return audio must not reach the encoder");
  assert.match(alteredSound.error ?? "", /Restore the original return/);
  assert.equal(calls(), 0);
  const next = await deliver(first.takeEnd, first.takeEnd * 2);
  assert.equal(next?.status, "done", "the next shot uses just its own guide");
  assert.equal(next.filmDelivery?.draftSlateFrame, first.takeEnd);
  await writeFile(path, original);
  const lead = await deliver(0, 12);
  assert.equal(lead?.status, "done", "touching the master start is safe");
  assert.match(lead.output!, /-draft-master-/);
  assert.equal(lead.filmDelivery?.draftSlateFrame, 0);
  assert.equal((await readCompletedExports(store)).find(row => row.id === lead.exportId)?.filmDelivery?.draftSlateFrame, 0);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  assert.ok(reviewMix().ok, "Undo restores an approvable mix");
  const voiceTrack = timeline().tracks.find(track => track.clips.some(clip => clip.source.kind === "performance"))!;
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "set-track", trackId: voiceTrack.id, temporary: true }] });
  assert.ok(reviewMix().ok, "a temporary track may play in rehearsal");
  const temporary = await deliver(12, 13);
  assert.equal(temporary?.status, "failed");
  assert.match(temporary?.error ?? "", /Temporary track.*Cut frame 12/);
  assert.equal((await coordinator["startProductionExportForConversationAction"](store, action, card)).status, "failed");
  assert.equal(events.findLast(event => event.type === "export.progress")?.error, temporary.error);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  const draft = await deliver(8, first.takeEnd, "review-cut");
  assert.equal(draft?.status, "done");
  assert.equal(draft.filmDelivery?.draftSlateFrame, 8);
  assert.match(draft.output!, /-draft-review-cut-/);
  assert.equal(calls(), 3);
  const dialogue = timeline().tracks.find(track => track.clips.some(clip => clip.source.kind === "performance"))!;
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [
      { kind: "switch-take", shotId: first.shotId, takeId: first.segmentId },
      { kind: "set-clip-audio", clipId: TimelineClipIdSchema.parse(first.clipId), audio: "mute" },
      { kind: "set-track", trackId: dialogue.id, muted: true },
    ] });
  // The same source is now on Picture only. Its last frame matters.
  await writeFile(path, changed);
  const alteredPicture = await deliver(first.takeEnd - 1, first.takeEnd);
  assert.equal(alteredPicture?.status, "failed");
  assert.equal(alteredPicture.error, alteredSound.error);
  assert.equal((await coordinator["startProductionExportForConversationAction"](store, action, card)).status, "failed");
  assert.equal(events.findLast(event => event.type === "export.progress")?.error, alteredPicture.error);
  assert.equal(calls(), 3);
  await writeFile(path, original);
  const restored = await deliver(first.takeEnd - 1, first.takeEnd);
  assert.equal(restored?.status, "done");
  assert.equal(restored.filmDelivery?.draftSlateFrame, undefined);
  assert.equal(restored.filmDelivery?.draftReviewFrame, first.takeEnd - 1);
  assert.match(restored.output!, /-draft-master-/, "placement alone is not a final review");
  assert.equal((await readCompletedExports(store)).find(row => row.id === restored.exportId)?.filmDelivery?.draftReviewFrame, first.takeEnd - 1);
  const missing = await deliver(12, 13);
  assert.equal(missing?.status, "failed");
  assert.match(missing?.error ?? "", /Restore.*recording.*Cut frame 12/);
  assert.equal((await coordinator["startProductionExportForConversationAction"](store, action, card)).status, "failed");
  assert.equal(events.findLast(event => event.type === "export.progress")?.error, missing.error);
  assert.equal(calls(), 4);
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "set-track", trackId: dialogue.id, muted: false }] });
  const unchecked = await deliver(13, first.takeEnd);
  assert.equal(unchecked?.status, "failed");
  assert.match(unchecked?.error ?? "", /needs review at Cut frame 13/);
  assert.equal((await coordinator["startProductionExportForConversationAction"](store, action, card)).status, "failed");
  assert.match(events.findLast(event => event.type === "export.progress")?.error ?? "", /needs review at Cut frame 12/);
  assert.equal(calls(), 4, "restoring the recording cannot stand in for watching the return");
  for (let i = 0; i < 2; i++) await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision });
  await coordinator["changeLog"].drain();
}

export async function checkSyncReviews(store: WorldStore, review: NonNullable<ReturnType<typeof topviewReturnReview>>) {
  const { fps } = review;
  const [first, second] = returnSyncIntervals(review);
  assert.ok(first && second && review.sourcePath);
  assert.deepEqual([first, second].map(({ interval }) => [interval.sourceIn, interval.sourceEnd]),
    [[.5 * fps, 2.5 * fps], [3.5 * fps, 5.5 * fps]]);
  assert.equal(first.master.first, .75 * fps, "approved words, not the guide edge or returned voice");
  assert.equal(first.master.last, review.dialogue.cues[0]!.master!.lastWordEnd - 1);
  const unmeasured = structuredClone(review);
  delete unmeasured.remake!.speech;
  assert.deepEqual(returnSyncIntervals(unmeasured)[0]?.master, { first: undefined, last: undefined });
  // One voice carries into a reaction, overlapping the reply. Derive
  // both sides from the approved mix even if returned words differ.
  const crossing = structuredClone(review);
  const snapshot = JSON.parse(crossing.remake!.record.snapshot);
  snapshot.plan.audio[0].endSec = 3.51;
  crossing.remake!.record.snapshot = JSON.stringify(snapshot);
  crossing.remake!.speech![0]!.end = 3 * fps + 1;
  assert.deepEqual(returnSyncIntervals(crossing).slice(0, 2).map(item => item.master), [
    { first: .75 * fps, last: undefined }, { first: undefined, last: 3 * fps },
  ]);
  assert.deepEqual(returnSyncIntervals(crossing).map(({ interval: p }) => [p.takeId, p.sourceIn, p.sourceEnd]), [
    [first.interval.takeId, .5 * fps, 3 * fps], [second.interval.takeId, 3 * fps, Math.ceil(3.51 * fps)],
    [second.interval.takeId, 3.5 * fps, 5.5 * fps],
  ]);
  crossing.mapping!.windows[1]!.suggestedIn = null;
  assert.equal(returnSyncIntervals(crossing).length, 1, "no decision can refer to a short shot");
  const mouth = { first: { source: first.interval.sourceIn - 1, master: first.master.first } };
  const request = { kind: "review-return-sync", worldId: store.worldId, productionId: "saltlight", requestId: ulid(),
    previousId: null, interval: first.interval, decision: { kind: "exception", mouth, reason: "The cut hides the last syllable." } } satisfies ClientMessage;
  const { interval } = request;
  for (const change of [{ master: interval.sourceIn }, { source: 3 * fps }, { master: undefined }]) {
    await assert.rejects(reviewReturnSync(store, { ...request, decision: { kind: "matched",
      mouth: { first: { ...mouth.first, ...change } } } }), /visible frames/);
  }
  await assert.rejects(reviewReturnSync(store, { ...request, decision: { ...request.decision, reason: " " } }));
  for (const change of [{ sourceIn: interval.sourceIn + 1 }, { sceneStart: interval.sceneStart + 1 },
    { takeId: second.interval.takeId }, { approvalId: ulid() }, { masterHash: second.interval.masterHash }]) {
    await assert.rejects(reviewReturnSync(store, { ...request, interval: { ...interval, ...change } }), /changed/);
  }
  for (const media of [first.masterPath, review.sourcePath]) {
    const path = join(store.dir, media);
    const bytes = await readFile(path);
    await writeFile(path, "changed");
    await assert.rejects(reviewReturnSync(store, request));
    await writeFile(path, bytes);
  }
  await reviewReturnSync(store, request);
  await reviewReturnSync(store, request);
  await assert.rejects(reviewReturnSync(store, { ...request, decision: { kind: "matched" } }), /already used/);
  await assert.rejects(reviewReturnSync(store, { ...request, requestId: ulid() }), /Another sync/);
  const reopen = { ...request, requestId: ulid(), previousId: request.requestId, decision: { kind: "reopen" } } satisfies ClientMessage;
  await reviewReturnSync(store, reopen);
  await reviewReturnSync(store, { ...request, requestId: ulid(), previousId: reopen.requestId, decision: { kind: "repair", mouth } });
  await reviewReturnSync(store, { ...request, requestId: ulid(), interval: second.interval, decision: { kind: "offscreen" } });
  const path = join(store.dir, "productions", request.productionId, "return-sync.jsonl");
  const raw = await readFile(path, "utf8");
  const rows = parseReturnSyncReviews(raw, request.productionId);
  assert.deepEqual(rows[0]?.decision, request.decision);
  assert.equal(returnSyncIntervals(review, rows)[0]?.latest?.decision.kind, "repair");
  assert.equal(returnSyncIntervals({ ...review, sourceHash: interval.masterHash }, rows)[0]?.latest, undefined);
  assert.equal(returnSyncIntervals(crossing, rows)[0]?.latest, undefined);
  assert.deepEqual(rows.map(row => row.decision.kind), ["exception", "reopen", "repair", "offscreen"]);
  assert.throws(() => parseReturnSyncReviews(raw.slice(0, -1), request.productionId), /Incomplete/);
  assert.throws(() => parseReturnSyncReviews(raw.split("\n").slice(1).join("\n"), request.productionId), /Invalid/);
  await store.close();
  const saved = await WorldStore.open(store.dir);
  try {
    const production = saved.getBundle().productions.find(p => p.meta.id === request.productionId)!;
    assert.deepEqual(production.returnSyncReviews, rows);
    const pass = production.takes.find(item => item.id === interval.sourceId)!;
    const current = topviewReturnReview(production, pass, first.shotId, saved.getBundle().artifacts)!;
    assert.deepEqual(returnSyncIntervals(current, production.returnSyncReviews).map(item => item.latest?.decision.kind), ["repair", "offscreen"]);
    const retake = await inspectRetake(saved, current);
    if (!retake.ok) throw new Error(retake.reason);
    assert.equal(retake.request.prompt, current.remake!.request.prompt +
      "\n[0.500–2.500s] Keep visible mouth movements in time with the dialogue guide.");
    await writeFile(path, raw + "{");
    await assert.rejects(reviewReturnSync(saved, { ...reopen, requestId: ulid(), previousId: rows[2]!.requestId }), /Incomplete/);
    assert.equal(await readFile(path, "utf8"), raw + "{");
    await writeFile(path, raw);
    const { timeline, coordinator, deliver, calls } = deliveryProbe(saved);
    await applyHumanTimelineCommand(saved, request.productionId, { kind: "commands", baseRevision: timeline().revision,
      sourceFingerprint: storyTimelineFingerprint(production), commands: [first, second].flatMap(item => [
        { kind: "switch-take" as const, shotId: item.shotId, takeId: item.interval.takeId },
        { kind: "set-clip-audio" as const, clipId: TimelineClipIdSchema.parse(item.interval.clipId), audio: "mute" as const },
      ]) });
    const held = await deliver(13, 14);
    assert.equal(held?.status, "failed");
    assert.match(held?.error ?? "", /needs repair at Cut frame 13/);
    assert.equal(calls(), 0, "the unresolved repair survived reopening and stopped the encoder");
    assert.equal((await deliver(0, 12))?.status, "done", "the silent lead is clear");
    assert.equal((await deliver(second.interval.sceneStart, second.interval.sceneStart + 1))?.status, "done", "deliberately off-screen");
    assert.equal(calls(), 2);
    const revision = timeline().revision;
    const again = { ...reopen, requestId: ulid(), previousId: rows[2]!.requestId };
    await reviewReturnSync(saved, again);
    assert.match((await deliver(13, 14))?.error ?? "", /review reopened at Cut frame 13/);
    assert.equal((await inspectRetake(saved, current)).ok, false, "a reopened repair clears the old directions");
    const exception = { ...request, requestId: ulid(), previousId: again.requestId };
    await reviewReturnSync(saved, exception);
    assert.equal((await deliver(13, 14))?.status, "done", "a timed exception with a reason clears this passage");
    const recheck = { ...reopen, requestId: ulid(), previousId: exception.requestId };
    await reviewReturnSync(saved, recheck);
    assert.match((await deliver(13, 14))?.error ?? "", /review reopened at Cut frame 13/);
    await reviewReturnSync(saved, { ...request, requestId: ulid(), previousId: recheck.requestId, decision: { kind: "matched" } });
    assert.equal(timeline().revision, revision, "a sync review needs no Undo or edit after placement");
    assert.equal((await deliver(13, 14))?.status, "done", "the resolved passage can now be delivered in place");
    assert.equal(calls(), 4);
    // Moving one previously watched frame over another word does not
    // carry the sync decision with it. The original passage stays reviewed.
    await applyHumanTimelineCommand(saved, request.productionId, { kind: "commands", baseRevision: timeline().revision,
      sourceFingerprint: storyTimelineFingerprint(production), commands: [
        { kind: "add-track", trackId: "tr_insert", trackKind: "picture", name: "Cutaway" },
        { kind: "place", trackId: "tr_insert", clip: { id: "cl_insert", startFrame: 13, durationFrames: 1,
          sourceInFrames: 14, audio: "mute", source: { kind: "take", takeId: interval.takeId, label: "Reaction" } } },
      ] });
    await saved.reload();
    const shifted = await deliver(13, 14);
    assert.equal(shifted?.status, "failed");
    assert.match(shifted.error ?? "", /timing changed at Cut frame 13.*source frame 13/);
    assert.equal(calls(), 4, "no encode of the wrong source frame");
    await applyHumanTimelineCommand(saved, request.productionId, { kind: "undo", baseRevision: timeline().revision });
    assert.equal((await deliver(13, 14))?.status, "done", "Undo restores the exact reviewed frames");
    assert.equal(calls(), 5);
    await coordinator["changeLog"].drain();
    await applyHumanTimelineCommand(saved, request.productionId, { kind: "undo", baseRevision: timeline().revision });
  } finally { await saved.close(); }
}
