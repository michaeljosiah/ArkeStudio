import { BENCH_FOLLOW_FRAMES_MOST, benchFollowRuns, type BenchFollowRun, type BenchFollowState, type BenchSpotMark } from "@arke-studio/contracts";
import type { FfmpegRunner } from "../takes/export.js";
import { COARSE_WIDTH, planFollow, SpotPainter, type FollowPlan, type SpotAnchor } from "./spot-follow.js";

/**
 * Fix a spot on a take (design turn 297c), through the app's own FFmpeg: the take read as frames,
 * followed, painted, and for a fix written back as the next take with its sound copied. Nothing
 * here is written to the world: a fix's file is made in scratch and saved by the command.
 */

/** A take's frames, as FFmpeg writes them raw, cut into whole frames of `size` bytes. */
export async function* rawFrames(output: AsyncIterable<Uint8Array>, size: number): AsyncGenerator<Uint8Array> {
  let frame = new Uint8Array(size), have = 0;
  for await (const chunk of output) {
    let at = 0;
    while (at < chunk.length) {
      const n = Math.min(size - have, chunk.length - at);
      frame.set(chunk.subarray(at, at + n), have);
      have += n;
      at += n;
      if (have === size) {
        yield frame;
        frame = new Uint8Array(size);
        have = 0;
      }
    }
  }
}

/** The take's size, for reading its frames raw. */
export interface TakeSize {
  width: number;
  height: number;
  /** Frames a second; a take whose rate was never measured is read at 24. */
  frameRate?: number;
}

const needsPipe = (ffmpeg: FfmpegRunner) => {
  if (ffmpeg.stream === undefined) throw new Error("Needs FFmpeg");
  return ffmpeg.stream.bind(ffmpeg);
};

/**
 * The coarse pass: every frame small and grey, and the frames pressed at the take's own size, then
 * the plan. Null where no press found anything standing apart. Refuses a take longer than four
 * minutes, which a Bench take is not.
 */
export async function followTake(ffmpeg: FfmpegRunner, source: string, size: TakeSize, marks: readonly BenchSpotMark[], signal: AbortSignal): Promise<FollowPlan | null> {
  const stream = needsPipe(ffmpeg);
  const scale = Math.max(1, size.width / COARSE_WIDTH);
  const cw = Math.max(16, Math.round(size.width / scale)), ch = Math.max(16, Math.round(size.height / scale));
  const coarse: Uint8Array[] = [];
  const small = stream(["-v", "error", "-i", source, "-map", "0:v:0", "-vf", `scale=${cw}:${ch}:flags=area`, "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"], signal);
  for await (const frame of rawFrames(small.output, cw * ch)) {
    coarse.push(frame);
    if (coarse.length > BENCH_FOLLOW_FRAMES_MOST) throw new Error("That take is too long to follow a spot through");
  }
  await small.done;
  if (coarse.length === 0) throw new Error("The take could not be read");
  const anchors: SpotAnchor[] = marks.map((mark) => ({ ...mark, frame: Math.min(coarse.length - 1, mark.frame ?? 0) }));
  const pressed: Array<{ anchor: SpotAnchor; frame: Uint8Array }> = [];
  for (const anchor of anchors) {
    const one = stream(["-v", "error", "-i", source, "-map", "0:v:0", "-vf", `select=eq(n\\,${anchor.frame})`, "-fps_mode", "passthrough", "-frames:v", "1",
      "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"], signal);
    let frame: Uint8Array | null = null;
    for await (const got of rawFrames(one.output, size.width * size.height * 3)) frame ??= got;
    await one.done;
    if (frame !== null) pressed.push({ anchor, frame });
  }
  return planFollow({ width: cw, height: ch, scale: size.width / cw, frames: coarse }, size, pressed);
}

/**
 * Eight frames up close, before and after, as one JPEG: the top row as they are, the bottom as
 * fixed. Each is four by three, as the turn draws them.
 */
export const CROP_WIDTH = 96;
export const CROP_HEIGHT = 72;
export const CROPS_MOST = 8;

/** The frames shown up close: spread evenly over the frames the spot was followed on. */
export function cropFrames(plan: FollowPlan): number[] {
  const placed = plan.places.flatMap((place, frame) => (place === null ? [] : [frame]));
  if (placed.length <= CROPS_MOST) return placed;
  return Array.from({ length: CROPS_MOST }, (_, i) => placed[Math.round((i * (placed.length - 1)) / (CROPS_MOST - 1))]!);
}

/** A four-by-three box of a frame round a point, `half` wide each way, scaled to a close-up by averaging. */
function closeUp(frame: Uint8Array, width: number, height: number, cx: number, cy: number, half: number): Uint8Array {
  const out = new Uint8Array(CROP_WIDTH * CROP_HEIGHT * 3), step = (half * 2) / CROP_WIDTH, top = cy - half * (CROP_HEIGHT / CROP_WIDTH);
  for (let y = 0; y < CROP_HEIGHT; y++) for (let x = 0; x < CROP_WIDTH; x++) {
    const sum = [0, 0, 0];
    let n = 0;
    for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
      const fx = Math.max(0, Math.min(width - 1, Math.floor(cx - half + (x + (sx + 0.5) / 2) * step)));
      const fy = Math.max(0, Math.min(height - 1, Math.floor(top + (y + (sy + 0.5) / 2) * step)));
      for (let c = 0; c < 3; c++) sum[c]! += frame[(fy * width + fx) * 3 + c]!;
      n += 1;
    }
    for (let c = 0; c < 3; c++) out[(y * CROP_WIDTH + x) * 3 + c] = Math.round(sum[c]! / n);
  }
  return out;
}

export interface PaintedTake {
  states: BenchFollowState[];
  /** How many frames had their spot painted out. */
  painted: number;
  runs: BenchFollowRun[];
  /** The frames shown up close and what became of each. */
  crops: Array<{ frame: number; state: BenchFollowState }>;
  /** Their before and after as one JPEG, a data URL; absent where none was asked for. */
  sprite?: string;
}

/**
 * The full pass: every frame read at its own size and painted in order. With `target`, the
 * painted frames are written there as the next take, at the take's own rate and quality, its
 * sound copied as it was; without, nothing is written and only what became of the frames is
 * kept. With `crops`, the frames shown up close are kept before and after.
 */
export async function paintTake(ffmpeg: FfmpegRunner, source: string, size: TakeSize, plan: FollowPlan, signal: AbortSignal,
  options: { target?: string; crops?: boolean } = {},
): Promise<PaintedTake> {
  const stream = needsPipe(ffmpeg);
  const frameBytes = size.width * size.height * 3;
  const painter = new SpotPainter(plan);
  const wanted = options.crops === true ? cropFrames(plan) : [];
  const before = new Map<number, Uint8Array>(), after = new Map<number, Uint8Array>();
  const read = stream(["-v", "error", "-i", source, "-map", "0:v:0", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"], signal);
  // The painted frames, handed on to the encoder as they are made; the encoder reads them as
  // fast as it encodes, and the read waits for it.
  const painted = (async function* () {
    for await (const frame of rawFrames(read.output, frameBytes)) {
      const i = painter.states.length;
      const place = plan.places[i];
      const half = place === null || place === undefined ? 0 : Math.round(Math.max(24, Math.min(120, (plan.presses[place.from]?.model.r ?? 6) * 4 + 12)));
      // Up close before and after on the same square, so the two line up.
      const shown = wanted.includes(i) && place !== null && place !== undefined;
      if (shown) before.set(i, closeUp(frame, size.width, size.height, place.x, place.y, half));
      painter.paint(frame);
      if (shown) after.set(i, closeUp(frame, size.width, size.height, place.x, place.y, half));
      yield frame;
    }
  })();
  if (options.target !== undefined) {
    const rate = String(size.frameRate !== undefined && size.frameRate > 0 ? size.frameRate : 24);
    const write = stream(["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", `${size.width}x${size.height}`, "-framerate", rate, "-i", "pipe:0",
      "-i", source, "-map", "0:v:0", "-map", "1:a?", "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "copy",
      "-movflags", "+faststart", options.target], signal, painted);
    for await (const _ of write.output) { /* the encoder writes to its file, not here */ }
    await Promise.all([read.done, write.done]);
  } else {
    for await (const _ of painted) { /* each frame painted and let go */ }
    await read.done;
  }
  if (painter.states.length !== plan.frames) throw new Error("The take could not be read");
  const crops = wanted.filter((frame) => before.has(frame) && after.has(frame)).map((frame) => ({ frame, state: painter.states[frame]! }));
  const result: PaintedTake = { states: painter.states, painted: painter.places.filter((place) => place !== null).length, runs: benchFollowRuns(painter.states), crops };
  if (crops.length > 0) {
    // One picture: each before across the top row, each after under it.
    const w = CROP_WIDTH * crops.length, h = CROP_HEIGHT * 2, sheet = new Uint8Array(w * h * 3);
    crops.forEach(({ frame }, i) => {
      for (const [row, tile] of [[0, before.get(frame)!], [1, after.get(frame)!]] as const) {
        for (let y = 0; y < CROP_HEIGHT; y++) sheet.set(tile.subarray(y * CROP_WIDTH * 3, (y + 1) * CROP_WIDTH * 3), ((row * CROP_HEIGHT + y) * w + i * CROP_WIDTH) * 3);
      }
    });
    const jpeg = stream(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", `${w}x${h}`, "-i", "pipe:0", "-frames:v", "1", "-q:v", "4", "-f", "mjpeg", "pipe:1"],
      signal, (async function* () { yield sheet; })());
    const parts: Uint8Array[] = [];
    for await (const chunk of jpeg.output) parts.push(chunk);
    await jpeg.done;
    result.sprite = `data:image/jpeg;base64,${Buffer.concat(parts).toString("base64")}`;
  }
  return result;
}
