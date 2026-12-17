import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFfmpegArgs, DEFAULT_MIX, masterLoudnessLabel, sendCopyRate, type ExportPlan } from "@arke-studio/contracts";
import { createNodeFfmpegRunner, createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";
import { parseLoudness } from "../../src/media/agent-media-tools.js";
import { masterLoudnessTarget, runExport } from "../../src/takes/export.js";

/**
 * A master brought to its loudness target, made by FFmpeg (SPEC-038 R-107 – R-109). Six seconds of
 * film is exported with a target: its loudness pass meters the mix, the encode brings it there by
 * one gain, and the film measures the target. A quiet film is raised under a lower ceiling, a loud
 * one is lowered, and a copy of a master already at its target raises only what is left. The
 * contracts and export tests hold the graph's text; this runs it, skipped without FFmpeg.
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

/** The integrated loudness and true peak of a file's sound, as FFmpeg's meter sums them. */
async function measured(path: string): Promise<{ lufs: number; peak: number }> {
  const stderr = await ffmpegRun(["-i", path, "-vn", "-af", "ebur128=framelog=quiet:peak=true", "-f", "null", "-"]);
  const { integratedLufs, truePeakDbtp } = parseLoudness(stderr);
  assert.ok(integratedLufs !== null && truePeakDbtp !== null, stderr);
  return { lufs: integratedLufs, peak: truePeakDbtp };
}

/** Six seconds of a voice-like tone that swells and falls, at `amplitude`, on the film's black, its mix carrying `targetLufs`. */
async function film(dir: string, amplitude: number, targetLufs?: number): Promise<{ plan: ExportPlan; sourceLufs: number }> {
  await mkdir(join(dir, "artifacts"), { recursive: true });
  const source = join(dir, "artifacts", "sound.wav");
  await ffmpegRun(["-y", "-f", "lavfi", "-i", `aevalsrc=${amplitude}*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.7*t))|${amplitude}*sin(2*PI*330*t):s=48000:d=6`, "-c:a", "pcm_s16le", source]);
  const plan: ExportPlan = { preset: "review-cut", frameRate: 24, totalSec: 6, items: [{ type: "black", durationSec: 6 }], overlays: [],
    audio: [{ path: "artifacts/sound.wav", startSec: 0, endSec: 6, gainDb: 0 }], mix: { ...DEFAULT_MIX, speechFirst: false, ...(targetLufs === undefined ? {} : { targetLufs }) }, speech: [] };
  return { plan, sourceLufs: (await measured(source)).lufs };
}

async function exported(dir: string, plan: ExportPlan, fitsInMb?: number) {
  const runner = createNodeFfmpegRunner(ffmpeg, "/fonts/unused.ttf");
  const fit = fitsInMb === undefined ? undefined : sendCopyRate(plan.totalSec, fitsInMb, true);
  if (fit !== undefined) assert.ok(fit.ok);
  const percents: number[] = [];
  const result = await runExport(dir, (stage, pass, gainDb) => buildFfmpegArgs(plan, dir, stage, runner.slateFont, undefined, pass, gainDb), "film.mp4", runner,
    percent => percents.push(percent), undefined, undefined, undefined, fit?.ok ? fit.copy : undefined, plan.totalSec, masterLoudnessTarget(plan, dir)).done;
  assert.equal(result.status, "done", result.status === "failed" ? result.error : undefined);
  if (result.status !== "done") throw new Error("not made");
  return { result, percents, ...(await measured(join(dir, result.output))) };
}

test("a master is brought to its target, up or down, by its own loudness pass", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-master-loudness-"));
  try {
    const quiet = await film(join(dir, "quiet"), 0.03, -16);
    assert.ok(quiet.sourceLufs < -26, `the film is quiet: ${quiet.sourceLufs}`);
    const raised = await exported(join(dir, "quiet"), quiet.plan);
    assert.ok(raised.result.master !== undefined && Math.abs(raised.result.master.measuredLufs - quiet.sourceLufs) < 0.3, JSON.stringify(raised.result.master));
    assert.equal(raised.result.master.gainDb, Math.round((-16 - raised.result.master.measuredLufs) * 10) / 10, "raised by the difference");
    assert.ok(Math.abs(raised.lufs - -16) <= 0.5, `the master plays at ${raised.lufs} LUFS`);
    assert.ok(raised.result.master.deliveredLufs !== undefined && Math.abs(raised.result.master.deliveredLufs - raised.lufs) <= 0.3, "what it delivered is what it says");
    assert.ok(raised.peak <= -0.5, `a raised master keeps clear of full scale: ${raised.peak} dBTP`);
    // The pass takes the front of the bar, and the bar still only rises.
    assert.ok(raised.percents.some(percent => percent < 10) && raised.percents.every((percent, i) => i === 0 || percent >= raised.percents[i - 1]!), JSON.stringify(raised.percents));
    // The pass's meter file goes with the export.
    assert.deepEqual((await readdir(join(dir, "quiet", ".cache", "exports"))).filter(name => name.includes("loudness")), []);

    const loud = await film(join(dir, "loud"), 0.4, -24);
    assert.ok(loud.sourceLufs > -20, `the film is loud: ${loud.sourceLufs}`);
    const lowered = await exported(join(dir, "loud"), loud.plan);
    assert.ok(lowered.result.master !== undefined && lowered.result.master.gainDb < -4, JSON.stringify(lowered.result.master));
    assert.ok(Math.abs(lowered.lufs - -24) <= 0.3, `the master plays at ${lowered.lufs} LUFS`);

    // With no target the film is the mix as it was, and says nothing of its loudness.
    const plain = await film(join(dir, "plain"), 0.4);
    const left = await exported(join(dir, "plain"), plain.plan);
    assert.equal(left.result.master, undefined);
    assert.ok(Math.abs(left.lufs - plain.sourceLufs) <= 0.5, `left as mixed: ${left.lufs} against ${plain.sourceLufs}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a copy of a master brought to its target measures the master's sound, and raises only what is left", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-master-copy-"));
  try {
    // A loud film with a quiet target: the master comes down to −24, and its copy back up to its floor of −20.
    const loud = await film(dir, 0.4, -24);
    const made = await exported(dir, loud.plan, 1);
    assert.ok(made.result.master !== undefined && made.result.master.gainDb < -4, JSON.stringify(made.result.master));
    assert.ok(made.result.loudness !== undefined && Math.abs(made.result.loudness.measuredLufs - -24) <= 0.5, `the copy measured the master's sound: ${JSON.stringify(made.result.loudness)}`);
    assert.ok(Math.abs(made.lufs - -20) <= 0.5, `the copy plays at ${made.lufs} LUFS`);
    assert.equal(made.result.master.deliveredLufs, made.result.loudness.measuredLufs, "the master's delivered sound is what the copy measured");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/*
 * A raise that drives peaks into the limiter. A quiet hum with a knock near full scale every two
 * seconds is raised a long way, so every knock meets the limiter: the master's true peak must keep
 * clear of full scale, as a raised copy's does (issue 3437), and the limiter's work costs the target
 * only what the knocks held back.
 */
test("a master raised into its limiter keeps clear of full scale", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-master-peak-"));
  try {
    await mkdir(join(dir, "artifacts"), { recursive: true });
    await ffmpegRun(["-y", "-f", "lavfi", "-i", "aevalsrc=0.01*sin(2*PI*180*t)+0.95*sin(2*PI*900*t)*exp(-200*mod(t\\,2))|0.01*sin(2*PI*240*t)+0.95*sin(2*PI*900*t)*exp(-200*mod(t\\,2)):s=48000:d=6",
      "-c:a", "pcm_s16le", join(dir, "artifacts", "sound.wav")]);
    const plan: ExportPlan = { preset: "review-cut", frameRate: 24, totalSec: 6, items: [{ type: "black", durationSec: 6 }], overlays: [],
      audio: [{ path: "artifacts/sound.wav", startSec: 0, endSec: 6, gainDb: 0 }], mix: { ...DEFAULT_MIX, speechFirst: false, targetLufs: -16 }, speech: [] };
    const made = await exported(dir, plan);
    assert.ok(made.result.master !== undefined && made.result.master.gainDb > 6, JSON.stringify(made.result.master));
    assert.ok(made.peak <= -0.5, `the master's true peak is ${made.peak} dBTP`);
    // Its loudness is all in its knocks, and the limiter holds them: the film is quieter than its target, and says so.
    assert.ok(made.lufs < -16 - 2, `the master plays at ${made.lufs} LUFS`);
    assert.ok(made.result.master.deliveredLufs !== undefined && Math.abs(made.result.master.deliveredLufs - made.lufs) <= 0.3, JSON.stringify(made.result.master));
    assert.match(masterLoudnessLabel(made.result.master), /was raised toward −16; it came out at −\d/);
    // A voice-like sound with the same knocks carries its loudness between them, and reaches its target.
    await ffmpegRun(["-y", "-f", "lavfi", "-i", "aevalsrc=0.1*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.7*t))+0.9*sin(2*PI*900*t)*exp(-200*mod(t\\,2))|0.1*sin(2*PI*330*t)+0.9*sin(2*PI*900*t)*exp(-200*mod(t\\,2)):s=48000:d=6",
      "-c:a", "pcm_s16le", join(dir, "artifacts", "sound.wav")]);
    const voiced = await exported(dir, plan);
    assert.ok(voiced.peak <= -0.5, `the master's true peak is ${voiced.peak} dBTP`);
    assert.ok(Math.abs(voiced.lufs - -16) <= 1, `the master plays at ${voiced.lufs} LUFS`);
    assert.ok(voiced.result.master !== undefined && Math.abs(voiced.result.master.deliveredLufs! - voiced.lufs) <= 0.3, JSON.stringify(voiced.result.master));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/*
 * A mix already in its limiter, lowered (codex on PR 3695). A loud tone at a clip's most, +12 dB,
 * is held by the mix's limiter, and that held sound is what the loudness pass measures. A gain put
 * ahead of the limiter took the limiting away with it: measured −3.2, lowered 15 dB toward −18.2,
 * it came out at −6.1. On the sound that was measured, it reaches its target.
 */
test("a mix already in its limiter is lowered to its target, not past the limiting it measured", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-master-limited-"));
  try {
    const hot = await film(dir, 0.9, -18);
    const plan: ExportPlan = { ...hot.plan, audio: [{ ...hot.plan.audio[0]!, gainDb: 12 }] };
    const made = await exported(dir, plan);
    assert.ok(made.result.master !== undefined && made.result.master.measuredLufs > -6, `the mix is in its limiter: ${JSON.stringify(made.result.master)}`);
    assert.ok(Math.abs(made.lufs - -18) <= 0.3, `the master plays at ${made.lufs} LUFS`);
    assert.ok(made.result.master.deliveredLufs !== undefined && Math.abs(made.result.master.deliveredLufs - -18) <= 0.3, JSON.stringify(made.result.master));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
