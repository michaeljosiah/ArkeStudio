import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFfmpegArgs, DEFAULT_MIX, sendCopyRate, type ExportPlan } from "@arke-studio/contracts";
import { createNodeFfmpegRunner, createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";
import { parseLoudness } from "../../src/media/agent-media-tools.js";
import { runExport } from "../../src/takes/export.js";

/**
 * A copy's sound, made by FFmpeg (issue 3430). Six seconds of film whose sound is quieter than a
 * phone plays well is made into a copy that fits a megabyte: its first pass meters the mix, its
 * second raises it, and the copy measures about −20 LUFS. A louder film's copy is left as mixed.
 * The contracts and export tests hold the graph's text; this runs it, skipped without FFmpeg.
 */

const ffmpeg = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const media = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const signal = () => new AbortController().signal;
const version = await media.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;

async function ffmpegRun(args: string[]): Promise<string> {
  const result = await media.run("ffmpeg", ["-hide_banner", "-nostdin", ...args], { signal: signal(), timeoutMs: 60000, maxStdoutBytes: 65536, maxStderrBytes: 262_144 });
  assert.equal(result.code, 0, result.stderr);
  return result.stderr;
}

/** The integrated loudness of a file's sound, as FFmpeg's meter sums it. */
async function integratedLufs(path: string): Promise<number> {
  const stderr = await ffmpegRun(["-i", path, "-vn", "-af", "ebur128=framelog=quiet", "-f", "null", "-"]);
  const lufs = parseLoudness(stderr).integratedLufs;
  assert.ok(lufs !== null, stderr);
  return lufs;
}

/** Six seconds of a voice-like tone that swells and falls, at `amplitude`, on the film's black. */
async function film(dir: string, amplitude: number): Promise<{ plan: ExportPlan; sourceLufs: number }> {
  await mkdir(join(dir, "artifacts"), { recursive: true });
  const source = join(dir, "artifacts", "sound.wav");
  await ffmpegRun(["-y", "-f", "lavfi", "-i", `aevalsrc=${amplitude}*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.7*t))|${amplitude}*sin(2*PI*330*t):s=48000:d=6`, "-c:a", "pcm_s16le", source]);
  const plan: ExportPlan = { preset: "review-cut", frameRate: 24, totalSec: 6, items: [{ type: "black", durationSec: 6 }], overlays: [],
    audio: [{ path: "artifacts/sound.wav", startSec: 0, endSec: 6, gainDb: 0 }], mix: { ...DEFAULT_MIX, speechFirst: false }, speech: [] };
  return { plan, sourceLufs: await integratedLufs(source) };
}

async function copyOf(dir: string, plan: ExportPlan) {
  const fit = sendCopyRate(plan.totalSec, 1, true);
  assert.ok(fit.ok);
  const runner = createNodeFfmpegRunner(ffmpeg, "/fonts/unused.ttf");
  const result = await runExport(dir, (stage, pass) => buildFfmpegArgs(plan, dir, stage, runner.slateFont, undefined, pass), "copy.mp4", runner, () => {},
    undefined, undefined, undefined, fit.copy).done;
  assert.equal(result.status, "done", result.status === "failed" ? result.error : undefined);
  if (result.status !== "done") throw new Error("not made");
  return { result, lufs: await integratedLufs(join(dir, result.output)) };
}

/** A copy's true peak as delivered, with the meter's 4× look between samples. */
async function truePeakDbtp(path: string): Promise<number> {
  const stderr = await ffmpegRun(["-i", path, "-vn", "-af", "ebur128=framelog=quiet:peak=true", "-f", "null", "-"]);
  const peak = parseLoudness(stderr).truePeakDbtp;
  assert.ok(peak !== null, stderr);
  return peak;
}

/*
 * A raise that drives peaks into the limiter (issue 3437). The owner's chapter 2, raised from −23.9
 * under the mix's −1 dB ceiling, measured −0.1 dBTP as delivered: AAC lifts a held peak about a
 * decibel between samples. A quiet bed with loud knocks is raised a long way, so every knock meets
 * the limiter, and the copy's true peak must still keep clear of full scale.
 */
// The same knock can overshoot differently a quarter of an AAC frame later (#3828).
for (const offset of [0, 256]) test(`a raised copy's peaks keep clear of full scale at sample ${offset}`, { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-copy-peak-"));
  try {
    await mkdir(join(dir, "artifacts"), { recursive: true });
    const source = join(dir, "artifacts", "sound.wav");
    // A low hum, and a short knock near full scale every two seconds: quiet as a whole, with peaks to hold.
    await ffmpegRun(["-y", "-f", "lavfi", "-i", "aevalsrc=0.01*sin(2*PI*180*t)+0.95*sin(2*PI*900*t)*exp(-200*mod(t\\,2))|0.01*sin(2*PI*240*t)+0.95*sin(2*PI*900*t)*exp(-200*mod(t\\,2)):s=48000:d=6", "-c:a", "pcm_s16le", source]);
    const plan: ExportPlan = { preset: "review-cut", frameRate: 24, totalSec: 6, items: [{ type: "black", durationSec: 6 }], overlays: [],
      audio: [{ path: "artifacts/sound.wav", startSec: offset / 48_000, endSec: 6, gainDb: 0 }], mix: { ...DEFAULT_MIX, speechFirst: false }, speech: [] };
    const made = await copyOf(dir, plan);
    assert.ok(made.result.loudness !== undefined && made.result.loudness.gainDb > 0, `raised: ${JSON.stringify(made.result.loudness)}`);
    const peak = await truePeakDbtp(join(dir, made.result.output));
    assert.ok(peak <= -0.5, `the copy's true peak is ${peak} dBTP`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a quiet film's copy is raised to about −20 LUFS, and a loud one's is left as mixed", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-copy-loudness-"));
  try {
    const quiet = await film(join(dir, "quiet"), 0.03);
    assert.ok(quiet.sourceLufs < -26, `the film is quiet: ${quiet.sourceLufs}`);
    const raised = await copyOf(join(dir, "quiet"), quiet.plan);
    assert.ok(raised.result.loudness !== undefined && Math.abs(raised.result.loudness.measuredLufs - quiet.sourceLufs) < 0.3, JSON.stringify(raised.result.loudness));
    assert.ok(raised.result.loudness.gainDb > 6, "raised by the difference");
    assert.ok(Math.abs(raised.lufs - -20) <= 0.5, `the copy plays at ${raised.lufs} LUFS`);

    const loud = await film(join(dir, "loud"), 0.4);
    assert.ok(loud.sourceLufs > -20, `the film is loud: ${loud.sourceLufs}`);
    const left = await copyOf(join(dir, "loud"), loud.plan);
    assert.equal(left.result.loudness?.gainDb, 0);
    assert.ok(Math.abs(left.lufs - loud.sourceLufs) <= 0.5, `left as mixed: ${left.lufs} against ${loud.sourceLufs}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
