// node --import tsx scripts/smoke-windows-cut-inputs.mjs (FFmpeg on PATH)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { buildFfmpegArgs } from "../packages/contracts/src/cut.ts";
import { DEFAULT_SUBTITLE_STYLE } from "../packages/contracts/src/subtitles.ts";
import { createNodeFfmpegRunner } from "../packages/coordinator/src/media/node-media-host.ts";
import { runExport } from "../packages/coordinator/src/takes/export.ts";

const world = await mkdtemp(join(tmpdir(), "arke-windows-long-cut-"));
const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
const font = resolve("apps/desktop/assets/Geist-Regular.ttf");
const runner = createNodeFfmpegRunner(ffmpeg, font);
const run = args => execFileSync(ffmpeg, ["-v", "error", "-y", ...args], { windowsHide: true, maxBuffer: 32_000_000 });
try {
  const media = "productions/مدينة الذاكرة — Cinéma des mondes/素材 accepted picture sources with long names";
  await mkdir(join(world, media), { recursive: true });
  const colors = ["red", "green", "blue", "yellow"];
  const totalSec = 800 / 24;
  const audio = media + "/son d’ambiance.wav";
  run(["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", String(totalSec), join(world, audio)]);
  const items = [], referenceItems = [];
  const item = (path, durationSec) => ({ type: "clip", path, durationSec, label: "Plate" });
  for (const [group, color] of colors.entries()) {
    const source = media + "/" + color + ".y4m";
    run(["-f", "lavfi", "-i", "color=c=" + color + ":s=32x18:r=24", "-frames:v", "200", join(world, source)]);
    referenceItems.push(item(source, 200 / 24));
    for (let i = 0; i < 100; i++) {
      const path = media + "/plan " + (group * 100 + i) + " — lumière matinale.y4m";
      await link(join(world, source), join(world, path));
      items.push(item(path, 2 / 24));
    }
  }
  const make = (clips, name) => {
    const plan = { preset: "review-cut", frameRate: 24, items: clips, totalSec,
      audio: [{ path: audio, startSec: 0.25, endSec: totalSec, gainDb: 0 }],
      overlays: [{ path: referenceItems[3].path, startSec: 8, endSec: 9, sourceInSec: 0.25, still: false }],
      burnIn: { style: DEFAULT_SUBTITLE_STYLE, cues: [{ text: "A new scene", startSec: 8.5, endSec: 10 }] } };
    return runExport(world, output => buildFfmpegArgs(plan, world, output, font), name, runner, () => {});
  };
  const staging = join(world, ".cache", "exports");
  if (process.platform === "win32") {
    const cancelled = make(items, "cancelled.mp4");
    let stagingSeen = false;
    for (let tries = 0; tries < 200; tries++) {
      if ((await readdir(staging).catch(() => [])).some(name => name.includes("-inputs-"))) { stagingSeen = true; break; }
      await delay(25);
    }
    cancelled.cancel();
    assert.equal((await cancelled.done).status, "cancelled");
    assert.ok(stagingSeen, "cancel exercised the long-input staging path");
    assert.deepEqual(await readdir(staging), []);
    assert.deepEqual(await readdir(join(world, "exports")), []);
  }
  for (const [clips, name] of [[referenceItems, "reference.mp4"], [items, "long.mp4"]]) {
    const result = await make(clips, name).done;
    assert.equal(result.status, "done", JSON.stringify(result));
  }
  assert.deepEqual(await readdir(staging), []);
  const frames = name => run(["-i", join(world, "exports", name), "-map", "0:v", "-f", "framemd5", "pipe:1"]).toString().split(/\r?\n/).filter(line => line.startsWith("0,"));
  const target = frames("long.mp4");
  assert.equal(target.length, 800);
  assert.deepEqual(target, frames("reference.mp4"));
  const pcm = name => run(["-i", join(world, "exports", name), "-map", "0:a", "-f", "s16le", "pipe:1"]);
  const samples = pcm("long.mp4");
  assert.deepEqual(samples, pcm("reference.mp4"));
  console.log("400 picture inputs; all 800 frames including 3 scene transitions equal the four-input reference; " + samples.length + " PCM bytes match: " + createHash("sha256").update(samples).digest("hex"));
} finally {
  await rm(world, { recursive: true, force: true });
}
