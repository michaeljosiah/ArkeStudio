import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MEASURED_WORD_TIMING_ENGINE, topviewReturnReview, type Job, type LedgerEntry, type Take } from "@arke-studio/contracts";
import { readSpeechWav } from "../../src/audio/speech-wav.js";
import { createNodeMediaHost } from "../../src/media/node-media-host.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { measureBoardCuts } from "../../src/takes/board-cuts.js";
import { checkTake } from "../../src/takes/checks.js";
import type { WorldStore } from "../../src/world/store.js";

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
          words: text.split(" ").map((word, i) => ({ text: word, startSec: .5 + i * .25, endSec: .75 + i * .25, probability: .95 })) };
      },
    }, store.closingSignal);
    assert.equal(result, "checked");
    assert.ok(Math.abs(crossings[0]! - .5) < .01 && Math.abs(crossings.at(-1)! - 2.5) < .01);
    assert.ok(Math.abs(crossings.length - 96000 / (2 * Math.PI * (9 + index))) < 3, "correct guide exactly once");
  };
  await checked(0, lines[0]!);
  assert.ok(review().dialogue.unavailable, "one checked shot cannot qualify the pass");
  await checked(1, lines[0]!);
  assert.ok(review().dialogue.differences.some(word => word.kind === "missing"));
  assert.ok(review().dialogue.differences.some(word => word.kind === "extra"));
  await checked(1, lines[1]!);
  const { dialogue, fps } = review();
  assert.equal(dialogue.unavailable, undefined);
  assert.deepEqual(dialogue.differences, []);
  assert.deepEqual(dialogue.cues.map(cue => cue.firstWordFrame), [.5 * fps, 3.5 * fps]);
  return review();
}
