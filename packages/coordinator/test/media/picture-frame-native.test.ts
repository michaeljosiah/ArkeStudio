import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFfmpegArgs, letterboxBarRows, pictureReframeWindow, type ExportPlan, type PictureReframe, type RenderPictureLayer, type TimelineLetterbox } from "@arke-studio/contracts";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";

/**
 * A reframed and mirrored picture, and the letterbox, run (SPEC-038 R-67..R-75).
 *
 * The contracts tests hold the filters' text. This hands them to FFmpeg through `buildFfmpegArgs`
 * and reads the frames back, because what matters is in pixels: that the crop keeps the window
 * `pictureReframeWindow` names (the one the Viewer draws), that the mirror turns over what the
 * crop kept rather than choosing another window, and that the bars are black to their last row
 * and the picture keeps its colour to its first. The picture is a grid of flat colours, so each
 * sample is a block's colour or the wrong block's, whatever the scaling did at the block edges.
 */

const ffmpeg = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const media = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const signal = () => new AbortController().signal;
const version = await media.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;

const WIDTH = 128, HEIGHT = 72, RATE = 24, FRAMES = 2, COLUMNS = 4, ROWS = 4;
/** Block (i, j) of the grid: every block a colour of its own. */
const colour = (i: number, j: number) => [40 + i * 60, 40 + j * 60, 200 - i * 40 - j * 10];

/** FFmpeg with the given input on its stdin and its stdout collected, as the effects' native test runs it. */
async function run(args: string[], input?: Uint8Array): Promise<Buffer> {
  return await new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ["-hide_banner", "-loglevel", "error", ...args], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    child.stdout.on("data", chunk => stdout.push(chunk)); child.stderr.on("data", chunk => stderr.push(chunk));
    child.on("error", reject); child.on("close", code => code === 0 ? resolve(Buffer.concat(stdout)) : reject(new Error(Buffer.concat(stderr).toString())));
    child.stdin.on("error", () => {}); child.stdin.end(input);
  });
}

/** The grid as a still and as a two-second film, both lossless, so the only change is the export's. */
async function grid(dir: string): Promise<void> {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) pixels.set(colour(Math.floor(x * COLUMNS / WIDTH), Math.floor(y * ROWS / HEIGHT)), (y * WIDTH + x) * 3);
  await run(["-y", "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", `${WIDTH}x${HEIGHT}`, "-i", "pipe:0", "-frames:v", "1", join(dir, "grid.png")], pixels);
  await run(["-y", "-loop", "1", "-framerate", String(RATE), "-i", join(dir, "grid.png"), "-t", "2", "-c:v", "ffv1", "-pix_fmt", "bgr0", join(dir, "grid.mkv")]);
}

/** The compositor's frames, read back losslessly in RGB. */
async function composited(dir: string, layer: Partial<RenderPictureLayer>, letterbox?: TimelineLetterbox): Promise<Uint8Array> {
  const picture: RenderPictureLayer = { clipId: "cl_grid", trackId: "tr_picture", order: 0, kind: "media", label: "Grid", path: "grid.mkv", still: false, startFrame: 0, endFrame: FRAMES,
    sourceInSec: 0, sourceSize: { width: WIDTH, height: HEIGHT }, fit: "contain", matte: "source-alpha", ...layer };
  const plan: ExportPlan = { preset: "review-cut", frameRate: RATE, items: [], overlays: [], audio: [], totalSec: FRAMES / RATE, ...(letterbox ? { letterbox } : {}),
    effectRender: { rendererVersion: "software-rgba-v2", width: WIDTH, height: HEIGHT, frameRate: RATE, startFrame: 0, endFrame: FRAMES, effectLayers: [], issues: [], pictureLayers: [picture] } };
  const output = join(dir, `framed-${Math.random().toString(36).slice(2)}.mkv`), args = buildFfmpegArgs(plan, dir, output, "unused.ttf", []);
  args[args.indexOf("-pix_fmt") + 1] = "bgr0"; args.splice(args.length - 1, 0, "-c:v", "ffv1");
  await run(args);
  return run(["-i", output, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"]);
}

/**
 * Every sample of the first frame against the block the window puts there: a point maps through
 * the reframe's window, turned over when mirrored, to a point of the grid. Points within two grid
 * pixels of a block's edge are where scaling blends two blocks, and are not asked about.
 */
function assertShows(frame: Uint8Array, reframe: PictureReframe | undefined, mirror: boolean, label: string): number {
  const window = reframe ? pictureReframeWindow(reframe, WIDTH, HEIGHT) : { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  let asked = 0;
  for (let v = 2; v < HEIGHT; v += 4) for (let u = 2; u < WIDTH; u += 4) {
    const across = (u + 0.5) * window.width / WIDTH, down = (v + 0.5) * window.height / HEIGHT;
    const x = window.x + (mirror ? window.width - across : across), y = window.y + down;
    const blockX = x * COLUMNS / WIDTH, blockY = y * ROWS / HEIGHT;
    const edge = Math.min(Math.abs(x - Math.round(blockX) * WIDTH / COLUMNS), Math.abs(y - Math.round(blockY) * HEIGHT / ROWS));
    if (edge < 2) continue;
    const expected = colour(Math.floor(blockX), Math.floor(blockY)), at = (v * WIDTH + u) * 3;
    const got = [frame[at]!, frame[at + 1]!, frame[at + 2]!];
    assert.ok(got.every((value, channel) => Math.abs(value - expected[channel]!) <= 3), `${label}: at ${u},${v} shows ${got}, the window puts ${expected} there`);
    asked++;
  }
  return asked;
}

test("the export shows the window the Viewer draws, turned over after it is cut, for the film's two real reframes", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-picture-frame-"));
  try {
    await grid(dir);
    const frame = (bytes: Uint8Array) => bytes.subarray(0, WIDTH * HEIGHT * 3);
    assert.ok(assertShows(frame(await composited(dir, {})), undefined, false, "as shot") > 300);
    const close: PictureReframe = { zoom: 1.33, x: 1, y: 0 }, car: PictureReframe = { zoom: 1.5, x: 0, y: 0.1 }, corner: PictureReframe = { zoom: 2, x: 1, y: 1 };
    for (const [reframe, mirror, label] of [[close, false, "close"], [car, true, "car, mirrored"], [corner, false, "corner"], [corner, true, "corner, mirrored"], [undefined, true, "mirrored"]] as const) {
      const bytes = await composited(dir, { ...(reframe ? { reframe } : {}), ...(mirror ? { mirror: true as const } : {}) });
      assert.equal(bytes.length, FRAMES * WIDTH * HEIGHT * 3, label);
      assert.ok(assertShows(frame(bytes), reframe, mirror, label) > 150, `${label}: enough of the frame is away from an edge to say`);
    }
    // A still is cut and turned the same way.
    await run(["-y", "-i", join(dir, "grid.png"), join(dir, "still.png")]);
    assert.ok(assertShows(frame(await composited(dir, { still: true, path: "still.png", reframe: car, mirror: true })), car, true, "still car, mirrored") > 150);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the letterbox is black to its last row over a reframed picture, and the picture keeps its colour to its first", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-letterbox-"));
  try {
    await grid(dir);
    // The compositor's picture, reframed and mirrored under the bars: every row of a bar is black, the next one is the picture.
    const bars: TimelineLetterbox = { height: 0.0556 }, bar = letterboxBarRows(bars, HEIGHT);
    assert.equal(bar, 4);
    const framed = (await composited(dir, { reframe: { zoom: 1.5, x: 0, y: 0.1 }, mirror: true }, bars)).subarray(0, WIDTH * HEIGHT * 3);
    const row = (y: number) => framed.subarray(y * WIDTH * 3, (y + 1) * WIDTH * 3);
    for (const y of [0, bar - 1, HEIGHT - bar, HEIGHT - 1]) assert.ok(row(y).every(value => value === 0), `row ${y} is a bar`);
    for (const y of [bar, HEIGHT - bar - 1]) assert.ok(row(y).some(value => value > 30), `row ${y} is picture`);

    // A plain cut, where the picture reaches the bars in 4:2:0 at the delivery's size: 40 rows of 720.
    await run(["-y", "-f", "lavfi", "-i", "color=c=red:s=1280x720:r=24", "-frames:v", "4", "-c:v", "ffv1", join(dir, "red.mkv")]);
    const plan: ExportPlan = { preset: "review-cut", frameRate: RATE, items: [{ type: "clip", path: "red.mkv", durationSec: FRAMES / RATE, label: "red" }], overlays: [], audio: [],
      totalSec: FRAMES / RATE, letterbox: bars };
    const args = buildFfmpegArgs(plan, dir, "pipe:1", "unused.ttf");
    assert.ok(args[args.indexOf("-filter_complex") + 1]!.endsWith("[out]drawbox=x=0:y=0:w=1280:h=40:color=black:t=fill,drawbox=x=0:y=680:w=1280:h=40:color=black:t=fill[letterbox]"));
    args.splice(args.length - 1, 0, "-pix_fmt", "yuv420p", "-c:v", "rawvideo", "-f", "rawvideo");
    const yuv = await run(args), plane = 1280 * 720;
    assert.equal(yuv.length, FRAMES * plane * 3 / 2);
    const luma = (y: number) => yuv[y * 1280 + 640]!, red = (y: number) => yuv[plane + plane / 4 + Math.floor(y / 2) * 640 + 320]!;
    for (const y of [0, 39, 680, 719]) assert.deepEqual([luma(y), red(y)], [16, 128], `row ${y} is black`);
    // The colour of the picture's first and last rows beside the bars is the colour inside it: an odd bar would have greyed it.
    for (const y of [40, 679]) assert.deepEqual([luma(y), red(y)], [luma(360), red(360)], `row ${y} is the picture's red`);
    assert.ok(red(360) > 200, "and red it is");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
