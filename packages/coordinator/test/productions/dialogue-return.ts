import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  MEASURED_WORD_TIMING_ENGINE, parseReturnSyncReviews, returnSyncIntervals, topviewReturnReview, ulid,
  type ClientMessage, type Job, type LedgerEntry, type Take,
} from "@arke-studio/contracts";
import { readSpeechWav } from "../../src/audio/speech-wav.js";
import { createNodeMediaHost } from "../../src/media/node-media-host.js";
import { reviewReturnSync } from "../../src/productions/return-sync.js";
import { inspectTakeScore } from "../../src/productions/take-request.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { measureBoardCuts } from "../../src/takes/board-cuts.js";
import { checkTake } from "../../src/takes/checks.js";
import { WorldStore } from "../../src/world/store.js";

const ffmpeg = process.env.ARKE_FFMPEG ?? "ffmpeg", ffprobe = process.env.ARKE_FFPROBE ?? "ffprobe";
export const hasMediaTools = [ffmpeg, ffprobe].every(file =>
  spawnSync(file, ["-version"], { windowsHide: true, timeout: 10000 }).status === 0);
const { mediaProbe, agentMediaTools: tools } = createNodeMediaHost({ ffmpeg, ffprobe, slateFont: "", workerPath: "" });

/** An offline provider double. Keep each two-second guide half a second
 * inside its shot, with one real picture cut at exactly three seconds. */
export async function dialogueReturn(dir: string, recordings: { path: string }[], fps: number) {
  const out = join(dir, "return.mp4");
  const result = spawnSync(ffmpeg, ["-nostdin", "-v", "error",
    "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=" + fps + ":duration=3",
    "-f", "lavfi", "-i", "smptebars=size=320x180:rate=" + fps + ":duration=3",
    ...recordings.flatMap(read => ["-i", read.path]),
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]adelay=500[a];[3:a]adelay=3500[b];[a][b]amix=normalize=0,apad=whole_dur=6[s]",
    "-map", "[v]", "-map", "[s]", "-c:v", "mpeg4", "-q:v", "3", "-c:a", "aac", out],
  { windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, String(result.stderr));
  return readFile(out);
}

export function fileDialogue(store: WorldStore, job: Job, entry: LedgerEntry) {
  return recordTakesFromJob(store, job, entry.actualMicroUsd, {
    mediaProbe, pictureTools: tools, boardCuts: (path, signal) => measureBoardCuts(tools, path, signal),
  }, entry.actualSource);
}

function inspectRetake(store: WorldStore, review: NonNullable<ReturnType<typeof topviewReturnReview>>) {
  const { record, resolution, sourceId } = review.retake!;
  return inspectTakeScore(store, { kind: "inspect-take-score", requestId: ulid(), worldId: store.worldId,
    productionId: record.productionId, sceneId: record.sceneId, approvalId: record.requestId,
    clipIds: review.slots.map(slot => slot.clipId), resolution, retakeFor: sourceId });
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
  assert.equal(review().info?.hasAudio, true);
  assert.ok(review().picture?.samples.length);
  assert.deepEqual(review().cuts, [3 * review().fps]);
  assert.deepEqual(review().issues, []);
  assert.ok(review().dialogue.unavailable);
  const checked = async (index: number, text: string) => {
    const crossings: number[] = [];
    const result = await checkTake(store, "saltlight", segments[index]!.id, {
      tools, now: () => store.now(), speech: async bytes => {
        const { samples, rate } = readSpeechWav(bytes);
        for (let i = 1; i < samples.length; i++) {
          if (samples[i - 1]! <= .025 && samples[i]! > .025) crossings.push(i / rate);
        }
        return { text, seconds: samples.length / rate,
          engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" },
          words: text.split(" ").filter(Boolean).map((word, i) => ({ text: word, startSec: .5 + i * .25, endSec: .75 + i * .25, probability: .95 })) };
      },
    }, store.closingSignal);
    assert.equal(result, "checked");
    assert.ok(Math.abs(crossings[0]! - .5) < .01 && Math.abs(crossings.at(-1)! - 2.5) < .01);
    assert.ok(Math.abs(crossings.length - 96000 / (2 * Math.PI * (9 + index))) < 3, "correct guide exactly once");
  };
  await checked(0, "");
  assert.ok(review().dialogue.unavailable, "one checked shot cannot qualify the pass");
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
  const retake = await inspectRetake(store, review());
  if (!retake.ok) throw new Error(retake.reason);
  assert.equal(retake.request.retakeFor, pass.id);
  assert.equal(retake.request.prompt, [original.prompt, "Do not skip any words in the approved lines.",
    "Do not repeat or add words or speak the stage directions."].join("\n"));
  assert.deepEqual(retake.request.inputAudios, original.inputAudios);
  assert.equal(retake.request.sound, "mute-return-keep-master");
  await checked(1, lines[1]!);
  assert.equal((await inspectRetake(store, review())).ok, false, "the corrected transcript clears the old retake");
  const { dialogue, fps } = review();
  assert.equal(dialogue.unavailable, undefined);
  assert.deepEqual(dialogue.differences, []);
  assert.deepEqual(dialogue.cues.map(cue => cue.firstWordFrame), [.5 * fps, 3.5 * fps]);
  return review();
}

export async function checkSyncReviews(store: WorldStore, review: NonNullable<ReturnType<typeof topviewReturnReview>>) {
  const { fps } = review;
  const [first, second] = returnSyncIntervals(review);
  assert.ok(first && second && review.sourcePath);
  assert.deepEqual([first, second].map(({ interval }) => [interval.sourceIn, interval.sourceEnd]),
    [[.5 * fps, 2.5 * fps], [3.5 * fps, 5.5 * fps]]);
  // One voice carries into a reaction, overlapping the reply. Derive
  // both sides from the approved mix even if returned words differ.
  const crossing = structuredClone(review);
  const snapshot = JSON.parse(crossing.remake!.record.snapshot);
  snapshot.plan.audio[0].endSec = 3.51;
  crossing.remake!.record.snapshot = JSON.stringify(snapshot);
  assert.deepEqual(returnSyncIntervals(crossing).map(({ interval: p }) => [p.takeId, p.sourceIn, p.sourceEnd]), [
    [first.interval.takeId, .5 * fps, 3 * fps], [second.interval.takeId, 3 * fps, Math.ceil(3.51 * fps)],
    [second.interval.takeId, 3.5 * fps, 5.5 * fps],
  ]);
  crossing.mapping!.windows[1]!.suggestedIn = null;
  assert.equal(returnSyncIntervals(crossing).length, 1, "no decision can refer to a short shot");
  const request = { kind: "review-return-sync", worldId: store.worldId, productionId: "saltlight", requestId: ulid(),
    previousId: null, interval: first.interval, decision: { kind: "exception", reason: "The cut hides the last syllable." } } satisfies ClientMessage;
  const { interval } = request;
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
  await reviewReturnSync(store, { ...request, requestId: ulid(), previousId: reopen.requestId, decision: { kind: "repair" } });
  await reviewReturnSync(store, { ...request, requestId: ulid(), interval: second.interval, decision: { kind: "offscreen" } });
  const path = join(store.dir, "productions", request.productionId, "return-sync.jsonl");
  const raw = await readFile(path, "utf8");
  const rows = parseReturnSyncReviews(raw, request.productionId);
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
    await reviewReturnSync(saved, { ...reopen, requestId: ulid(), previousId: rows[2]!.requestId });
    assert.equal((await inspectRetake(saved, current)).ok, false, "a reopened repair clears the old directions");
  } finally { await saved.close(); }
}
