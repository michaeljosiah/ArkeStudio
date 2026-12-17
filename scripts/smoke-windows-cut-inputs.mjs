// node --import tsx scripts/smoke-windows-cut-inputs.mjs (FFmpeg on PATH)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { applyTimelineCommands, ArtifactSidecarSchema, buildFfmpegArgs, buildRenderPlan, pictureTransitionWeight, seedEmptyPictureTimeline } from "@arke-studio/contracts";
import { DEFAULT_SUBTITLE_STYLE } from "../packages/contracts/src/subtitles.ts";
import { createNodeFfmpegRunner } from "../packages/coordinator/src/media/node-media-host.ts";
import { runExport } from "../packages/coordinator/src/takes/export.ts";

const [mode, baseline] = process.argv.slice(2);
if ((mode && mode !== "--crossfade") || process.argv.length > 4) throw new Error("Usage: smoke-windows-cut-inputs.mjs [--crossfade [baseline.mp4]]");
const world = await mkdtemp(join(tmpdir(), "arke-windows-long-cut-"));
const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
const font = resolve("apps/desktop/assets/Geist-Regular.ttf");
const runner = createNodeFfmpegRunner(ffmpeg, font);
const run = args => execFileSync(ffmpeg, ["-v", "error", "-y", ...args], { windowsHide: true, maxBuffer: 32_000_000 });
const media = "productions/مدينة الذاكرة — Cinéma des mondes/素材 accepted picture sources with long names";
const staging = join(world, ".cache", "exports");

function compareOutput(file, references, count) {
  const frames = path => run(["-i", path, "-map", "0:v", "-f", "framemd5", "pipe:1"]).toString().split(/\r?\n/).filter(line => line.startsWith("0,"));
  const pcm = path => run(["-i", path, "-map", "0:a", "-f", "s16le", "pipe:1"]);
  const target = frames(file), samples = pcm(file);
  assert.equal(target.length, count);
  for (const reference of references) {
    assert.deepEqual(target, frames(reference));
    assert.deepEqual(samples, pcm(reference));
  }
  return { frames: target.length, pcmBytes: samples.length, pcmSha256: createHash("sha256").update(samples).digest("hex") };
}

async function runPlainCut() {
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
  const compared = compareOutput(join(world, "exports", "long.mp4"), [join(world, "exports", "reference.mp4")], 800);
  console.log("400 picture inputs; all 800 frames including 3 scene transitions equal the four-input reference; " + compared.pcmBytes + " PCM bytes match: " + compared.pcmSha256);
}

async function runAuthoredCrossfade() {
  const width = 32, height = 18, fps = 24, frameCount = 892, joinFrame = 446;
  const at = "2026-12-09T00:00:00Z";
  const production = {
    meta: { id: "crossfade-film", format: "video", medium: "video", kind: "microdrama", title: "Crossfade film", status: "in-progress", frameRate: fps, failureModes: [], created: at, updated: at },
    story: null, season: null, routing: null, treatment: null, chapters: [], scenes: [], sceneFiles: {}, episodes: [], episodeFiles: {},
    takes: [], reviews: [], selections: {}, spine: null, cut: { audio: [], overlays: [] }, editorRequests: [], takeMediaInfo: {},
  };
  // Each flanking run lasts 398 frames in both films. Only its cut segmentation changes.
  const shots = [
    { color: "lime", ext: ".y4m", count: 199, frames: 2 }, { color: "blue", ext: ".png", count: 1, frames: 48 },
    { color: "red", ext: ".png", count: 1, frames: 48 }, { color: "yellow", ext: ".y4m", count: 199, frames: 2 },
  ];
  const audio = media + "/son d’ambiance.wav";
  run(["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-t", String(frameCount / fps), join(world, audio)]);
  for (const shot of shots) {
    run(["-f", "lavfi", "-i", `color=c=${shot.color}:s=${width}x${height}:r=${fps}`, "-frames:v", shot.ext === ".png" ? "1" : "480", join(world, media, shot.color + shot.ext)]);
  }
  async function render(split) {
    const timeline = seedEmptyPictureTimeline(production), clips = timeline.tracks[0].clips;
    const artifacts = [], paths = new Map(), centers = [];
    let startFrame = 0;
    for (const shot of shots) {
      const still = shot.ext === ".png", source = media + "/" + shot.color + shot.ext;
      const count = split ? shot.count : 1, durationFrames = shot.count * shot.frames / count;
      for (let i = 0; i < count; i++) {
        const index = clips.length, id = "ar_01J8G" + String(index + 1).padStart(21, "0"), clipId = "cl_s" + index;
        const file = split ? media + "/plan " + index + " — lumière matinale" + shot.ext : source;
        if (split) await link(join(world, source), join(world, file));
        artifacts.push(ArtifactSidecarSchema.parse({ id, kind: still ? "image" : "video", file, hash: "sha256:" + "a".repeat(64),
          origin: { by: "system", producedBy: "accepted-film" }, links: [], created: at, ...(!still && { mediaInfo: { width, height, durationSec: 20, hasAudio: false } }) }));
        clips.push({ id: clipId, startFrame, durationFrames, sourceInFrames: still ? 0 : 24, source: { kind: "artifact", artifactId: id, label: shot.color } });
        if (still) centers.push(clipId);
        paths.set(clipId, file);
        startFrame += durationFrames;
      }
    }
    assert.equal(startFrame, frameCount);
    const authored = applyTimelineCommands(timeline, [{ kind: "transition-set", trackId: "tr_picture", leftClipId: centers[0], rightClipId: centers[1], durationFrames: 12 }],
      { sources: { production, artifacts }, effectAuthority: "human" });
    const result = buildRenderPlan({ production, artifacts, timeline: { status: "ready", timeline: authored }, scope: { kind: "production" }, preset: "review-cut" });
    assert.ok(result.ok, result.reason);
    const projection = result.plan.effectRender;
    assert.ok(projection);
    const pictureLayers = projection.pictureLayers.map(layer => ({ ...layer, path: paths.get(layer.clipId), sourceSize: { width, height } }));
    assert.equal(pictureLayers.length, split ? 400 : 4);
    assert.deepEqual(centers.map(id => pictureTransitionWeight(pictureLayers.find(layer => layer.clipId === id), joinFrame)), [0.5, 0.5]);
    const plan = { ...result.plan, effectRender: { ...projection, width, height, pictureLayers }, audio: [{ path: audio, startSec: 0.25, endSec: frameCount / fps, gainDb: 0 }] };
    const name = split ? "long.mp4" : "reference.mp4", started = performance.now();
    const outcome = await runExport(world, output => buildFfmpegArgs(plan, world, output, font, []), name, runner, () => {}).done;
    const elapsedMs = Math.round(performance.now() - started);
    assert.equal(outcome.status, "done", JSON.stringify(outcome));
    assert.deepEqual(await readdir(staging), []);
    return { file: join(world, "exports", name), elapsedMs };
  }
  const reference = await render(false), target = await render(true);
  const compared = compareOutput(target.file, baseline ? [reference.file, resolve(baseline)] : [reference.file], frameCount);
  const rgb = run(["-i", target.file, "-map", "0:v", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
  const centerPixels = {};
  for (const frame of [439, 440, 443, 446, 449, 452, 453]) {
    const pos = (frame * width * height + Math.floor(height / 2) * width + Math.floor(width / 2)) * 3;
    centerPixels[frame] = [...rgb.subarray(pos, pos + 3)];
  }
  assert.ok(centerPixels[439][2] > 200 && centerPixels[453][0] > 200);
  const [red, , blue] = centerPixels[joinFrame];
  assert.ok(red > 65 && blue > 65 && Math.abs(red - blue) < 15);
  console.log(JSON.stringify({ referenceMs: reference.elapsedMs, longMs: target.elapsedMs, frameRate: fps, clipInputs: 400, referenceInputs: 4, crossfadeFrames: 12, joinFrame, ...compared, centerPixels }));
}

try {
  await mkdir(join(world, media), { recursive: true });
  if (mode === "--crossfade") await runAuthoredCrossfade();
  else await runPlainCut();
} finally {
  await rm(world, { recursive: true, force: true });
}
