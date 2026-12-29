import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFfmpegArgs, type ExportItem, type ExportPlan, type RenderPictureLayer } from "@arke-studio/contracts";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";

/**
 * Frame n of an export is frame n of the cut, on both of the export's picture paths (issue 3808).
 *
 * The contracts tests hold the filters' text, and the text was right while a film lost frames:
 * a one-frame clip on the plain path was there in the graph and gone from the file, and every
 * clip after it played a frame early against sound that stayed on its frame. So these hand
 * `buildFfmpegArgs` to FFmpeg unchanged, encoder and container included, and read back which
 * source frame each delivered frame shows. Every source frame carries its own number and its
 * source's in grey blocks, which survive the encode: a frame is the one asked for or it is not.
 */

const ffmpeg = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const media = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const version = await media.run("ffmpeg", ["-version"], { signal: new AbortController().signal, timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;

const WIDTH = 64, HEIGHT = 36, RATE = 24, LEVELS = 10;
const level = (digit: number) => 30 + digit * 20;

async function run(args: string[], input?: Uint8Array): Promise<Buffer> {
  return await new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", ...args], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    child.stdout.on("data", chunk => stdout.push(chunk)); child.stderr.on("data", chunk => stderr.push(chunk));
    child.on("error", reject); child.on("close", code => code === 0 ? resolve(Buffer.concat(stdout)) : reject(new Error(Buffer.concat(stderr).toString())));
    child.stdin.on("error", () => {}); child.stdin.end(input);
  });
}

/**
 * A film whose frame `i` says so: units on the left, tens on the right, its source along the
 * bottom. H.264 with B-frames in MP4, as a generated take arrives, so a seek lands between
 * keyframes and the first frame's stamp is the container's to say.
 */
async function numbered(dir: string, name: string, source: number, frames: number, timescale?: number, rate = String(RATE)): Promise<void> {
  const pixels = new Uint8Array(frames * WIDTH * HEIGHT);
  for (let i = 0; i < frames; i++) for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    pixels[i * WIDTH * HEIGHT + y * WIDTH + x] = y >= HEIGHT * 2 / 3 ? level(source) : level(x < WIDTH / 2 ? i % LEVELS : Math.floor(i / LEVELS) % LEVELS);
  }
  await run(["-y", "-f", "rawvideo", "-pixel_format", "gray", "-video_size", `${WIDTH}x${HEIGHT}`, "-framerate", rate, "-i", "pipe:0",
    "-c:v", "libx264", "-bf", "2", "-g", "12", "-crf", "6", "-pix_fmt", "yuv420p", ...(timescale ? ["-video_track_timescale", String(timescale)] : []), join(dir, name)], pixels);
}

/** What each delivered frame shows, as `source:frame`. */
async function shown(file: string): Promise<string[]> {
  const bytes = await run(["-i", file, "-vf", `scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1"]);
  const digit = (frame: number, x: number, y: number) => Math.round((bytes[frame * WIDTH * HEIGHT + y * WIDTH + x]! - 30) / 20);
  return Array.from({ length: bytes.length / (WIDTH * HEIGHT) }, (_, frame) =>
    `${digit(frame, WIDTH / 2, HEIGHT - 4)}:${digit(frame, WIDTH * 3 / 4, HEIGHT / 3) * LEVELS + digit(frame, WIDTH / 4, HEIGHT / 3)}`);
}

/** Frames `from` to `from + count - 1` of a source, as `shown` reads them. */
const run_ = (source: number, from: number, count: number) => Array.from({ length: count }, (_, i) => `${source}:${from + i}`);

interface Placed { path: string; source: number; frames: number; inFrames?: number; inSec?: number }

/** The cut the plain path delivers: clips end to end. */
async function plain(dir: string, clips: readonly Placed[]): Promise<string[]> {
  const items: ExportItem[] = clips.map(clip => ({ type: "clip", path: clip.path, durationSec: clip.frames / RATE, label: clip.path,
    ...(clip.inSec !== undefined ? { inSec: clip.inSec } : clip.inFrames ? { inSec: clip.inFrames / RATE } : {}) }));
  const plan: ExportPlan = { preset: "review-cut", frameRate: RATE, items, overlays: [], audio: [], totalSec: clips.reduce((sum, clip) => sum + clip.frames, 0) / RATE };
  const output = join(dir, `plain-${Math.random().toString(36).slice(2)}.mp4`);
  await run(buildFfmpegArgs(plan, dir, output, "unused.ttf"));
  return shown(output);
}

/** The same cut through the compositor, which a fade anywhere in the film sends it to. */
async function composited(dir: string, clips: readonly Placed[]): Promise<string[]> {
  let at = 0;
  const pictureLayers: RenderPictureLayer[] = clips.map((clip, order) => {
    const startFrame = at; at += clip.frames;
    return { clipId: `cl_${order}`, trackId: "tr_picture", order, kind: "media", label: clip.path, path: clip.path, still: false, startFrame, endFrame: at,
      sourceInSec: clip.inSec ?? (clip.inFrames ?? 0) / RATE, sourceSize: { width: WIDTH, height: HEIGHT }, fit: "contain", matte: "source-alpha",
      // A fade on the last clip, off the end of what is asked about, as a film's fade out is.
      ...(order === clips.length - 1 ? { fadeOut: { startFrame: at - 1, durationFrames: 1 } } : {}) } as RenderPictureLayer;
  });
  const plan: ExportPlan = { preset: "review-cut", frameRate: RATE, items: [], overlays: [], audio: [], totalSec: at / RATE,
    effectRender: { rendererVersion: "software-rgba-v2", width: 128, height: 72, frameRate: RATE, startFrame: 0, endFrame: at, effectLayers: [], issues: [], pictureLayers } };
  const output = join(dir, `composited-${Math.random().toString(36).slice(2)}.mp4`);
  await run(buildFfmpegArgs(plan, dir, output, "unused.ttf", []));
  return shown(output);
}

test("29.97 fps footage at the exact viewer tolerance, deep in a 24 fps Cut and after a seek (#3828)", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-fractional-"));
  try {
    const clip = { path: "fractional.mp4", source: 6 };
    await numbered(dir, clip.path, clip.source, 3260, undefined, "30000/1001");
    // In 1/30000 s ticks each Cut frame is 1250 ticks, each source frame 1001,
    // and the Viewer's inclusive 0.1 ms margin is 3. The markers show the last two digits.
    const expected = (start: number, count: number) => Array.from({ length: count }, (_, i) =>
      `6:${Math.floor(((start + i) * 1250 + 3) / 1001) % 100}`);
    // Source frame 3253 starts exactly 0.1 ms after Cut frame 2605. Rounding its
    // timestamp to the nearest microsecond used to hold frame 3252 one frame too long.
    assert.deepEqual(await composited(dir, [{ ...clip, frames: 2607 }]), expected(0, 2607));
    // Exercise the same boundary after input seeking, with just a short HD encode.
    assert.deepEqual(await plain(dir, [{ ...clip, inFrames: 602, frames: 4 }]), expected(602, 4));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

const CUTS: Array<{ name: string; clips: Placed[]; expected: string[] }> = [
  { name: "a one-frame clip between two longer ones",
    clips: [{ path: "a.mp4", source: 1, frames: 10 }, { path: "one.mp4", source: 4, frames: 1 }, { path: "b.mp4", source: 2, frames: 10 }],
    expected: [...run_(1, 0, 10), ...run_(4, 0, 1), ...run_(2, 0, 10)] },
  { name: "one-frame clips in a row, and one to open on",
    clips: [{ path: "one.mp4", source: 4, frames: 1 }, { path: "a.mp4", source: 1, frames: 5 }, { path: "one.mp4", source: 4, frames: 1 }, { path: "one.mp4", source: 4, frames: 1 }, { path: "b.mp4", source: 2, frames: 5 }],
    expected: [...run_(4, 0, 1), ...run_(1, 0, 5), ...run_(4, 0, 1), ...run_(4, 0, 1), ...run_(2, 0, 5)] },
  { name: "held frames spread through a film, as an edit has them",
    clips: [{ path: "a.mp4", source: 1, frames: 5 }, { path: "one.mp4", source: 4, frames: 1 }, { path: "b.mp4", source: 2, frames: 5 }, { path: "c.mp4", source: 3, frames: 1, inFrames: 30 },
      { path: "a.mp4", source: 1, frames: 5, inFrames: 20 }, { path: "one.mp4", source: 4, frames: 1 }, { path: "b.mp4", source: 2, frames: 5, inFrames: 40 }, { path: "c.mp4", source: 3, frames: 1 }, { path: "a.mp4", source: 1, frames: 4 }],
    expected: [...run_(1, 0, 5), ...run_(4, 0, 1), ...run_(2, 0, 5), ...run_(3, 30, 1), ...run_(1, 20, 5), ...run_(4, 0, 1), ...run_(2, 40, 5), ...run_(3, 0, 1), ...run_(1, 0, 4)] },
  { name: "trims between two frames, near the head and deep in the film",
    clips: [{ path: "a.mp4", source: 1, frames: 4 }, { path: "b.mp4", source: 2, frames: 5, inSec: 0.55 }, { path: "c.mp4", source: 3, frames: 5, inSec: 0.53 },
      { path: "a.mp4", source: 1, frames: 4, inSec: 1.72 }, { path: "b.mp4", source: 2, frames: 4, inSec: 1.7 }],
    expected: [...run_(1, 0, 4), ...run_(2, 13, 5), ...run_(3, 12, 5), ...run_(1, 41, 4), ...run_(2, 40, 4)] },
  // A film whose clock ticks once a frame: a stamp cannot be moved by less than a frame there,
  // so the sample's tolerance has to be taken on a finer clock or frame 1 lands on frame 0.
  { name: "a film whose time base is one frame, whole, trimmed on a frame and between two",
    clips: [{ path: "coarse.mp4", source: 5, frames: 6 }, { path: "coarse.mp4", source: 5, frames: 5, inFrames: 12 }, { path: "coarse.mp4", source: 5, frames: 5, inFrames: 40 },
      { path: "coarse.mp4", source: 5, frames: 4, inSec: 0.55 }, { path: "coarse.mp4", source: 5, frames: 4, inSec: 1.72 }],
    expected: [...run_(5, 0, 6), ...run_(5, 12, 5), ...run_(5, 40, 5), ...run_(5, 13, 4), ...run_(5, 41, 4)] },
  { name: "a frame held out of the middle of a film",
    clips: [{ path: "a.mp4", source: 1, frames: 6 }, { path: "b.mp4", source: 2, frames: 1, inFrames: 17 }, { path: "c.mp4", source: 3, frames: 6 }],
    expected: [...run_(1, 0, 6), ...run_(2, 17, 1), ...run_(3, 0, 6)] },
  { name: "takes trimmed at the head, on a frame and as the selection holds it in seconds",
    clips: [{ path: "a.mp4", source: 1, frames: 8 }, { path: "b.mp4", source: 2, frames: 9, inFrames: 24 }, { path: "c.mp4", source: 3, frames: 7, inSec: 0.541667 },
      { path: "a.mp4", source: 1, frames: 6, inSec: 1.458333 }, { path: "b.mp4", source: 2, frames: 5 }],
    expected: [...run_(1, 0, 8), ...run_(2, 24, 9), ...run_(3, 13, 7), ...run_(1, 35, 6), ...run_(2, 0, 5)] },
];

for (const [path, render] of [["plain", plain], ["compositor", composited]] as const) {
  for (const cut of CUTS) {
    test(`${path} export: ${cut.name} delivers every frame on its frame`, { skip: !available }, async () => {
      const dir = await mkdtemp(join(tmpdir(), "arke-frame-exact-"));
      try {
        await numbered(dir, "a.mp4", 1, 60); await numbered(dir, "b.mp4", 2, 60); await numbered(dir, "c.mp4", 3, 60); await numbered(dir, "one.mp4", 4, 1); await numbered(dir, "coarse.mp4", 5, 60, RATE);
        assert.deepEqual(await render(dir, cut.clips), cut.expected);
      } finally { await rm(dir, { recursive: true, force: true }); }
    });
  }
}
