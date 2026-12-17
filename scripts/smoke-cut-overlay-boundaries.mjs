// A native oracle for SPEC-038 picture boundaries. Run with Node's tsx import hook.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildFfmpegArgs } from "../packages/contracts/src/cut.ts";
import { pictureAtSec } from "../packages/contracts/src/render-plan.ts";
import { DEFAULT_SUBTITLE_STYLE } from "../packages/contracts/src/subtitles.ts";

const dir = await mkdtemp(join(tmpdir(), "arke-cut-edges-"));
const ffmpeg = args => execFileSync(process.env.ARKE_FFMPEG ?? "ffmpeg",
  ["-hide_banner", "-loglevel", "error", "-y", ...args], { windowsHide: true });
const colours = new Map([["red", [255, 0, 0]], ["blue", [0, 0, 255]], ["lime", [0, 255, 0]]]);
try {
  for (const name of colours.keys()) {
    ffmpeg(["-f", "lavfi", "-i", `color=c=${name}:s=16x16`, "-frames:v", "1", join(dir, name + ".png")]);
  }
  // Authored production clocks support 24/25/30. Exercise the encoder directly on two
  // fractional clocks as well: rounding a timestamp expressed in microseconds is observable
  // there even with a simple sequence, and native input media need not have integral rates.
  for (const fps of [24, 25, 30, 24_000 / 1001, 30_000 / 1001]) {
    const frames = 30;
    const overlays = [["red", 3, 11], ["blue", 11, 19], ["lime", 15, 17], ["red", 20.2, 22.4]]
      .map(([name, start, end]) => ({ path: name + ".png", startSec: start / fps, endSec: end / fps, still: true }));
    const plan = { preset: "review-cut", frameRate: fps, totalSec: frames / fps,
      items: [{ type: "black", durationSec: frames / fps }], overlays, audio: [] };
    const output = join(dir, "cut.mp4");
    ffmpeg(buildFfmpegArgs(plan, dir, output, "unused"));
    const pixels = ffmpeg(["-i", output, "-vf", "crop=2:2:(iw-2)/2:(ih-2)/2,scale=1:1",
      "-fps_mode", "passthrough", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]);
    assert.equal(pixels.length, 3 * frames, "the decoded film retains the requested frame count");
    for (let frame = 0; frame < frames; frame++) {
      const visible = pictureAtSec(plan, frame / fps);
      const expected = visible.path ? colours.get(visible.path.split(".")[0]) : [0, 0, 0];
      const actual = [...pixels.subarray(frame * 3, (frame + 1) * 3)];
      for (const channel of [0, 1, 2]) {
        assert.ok(Math.abs(actual[channel] - expected[channel]) < 10,
          `${fps} fps frame ${frame}: monitor expects ${expected}, MP4 contains ${actual}`);
      }
    }
    console.log(`${fps} fps: all ${frames} decoded frames match the monitor projection`);
  }

  // A wide caption must disappear on the exact frame a narrow caption takes its place.
  // Frame 29 is a one-frame cue at EOF. The old floating-point predicate could miss it entirely.
  const fps = 24, frames = 30, totalSec = frames / fps;
  const cues = [[0, 12, "THE LAST LIGHT"], [12, 13, "I"], [29, 30, "I"]]
    .map(([start, end, text]) => ({ startSec: start / fps, endSec: end / fps, text }));
  const plan = { preset: "review-cut", frameRate: fps, totalSec, items: [{ type: "black", durationSec: totalSec }],
    overlays: [], audio: [], burnIn: { style: DEFAULT_SUBTITLE_STYLE, cues } };
  const output = join(dir, "captions.mp4");
  ffmpeg(buildFfmpegArgs(plan, dir, output, resolve("apps/desktop/assets/Geist-Regular.ttf")));
  const width = 320, height = 45, size = width * height;
  const strip = ffmpeg(["-i", output, "-vf", "crop=iw:ih/4:0:3*ih/4,scale=320:45",
    "-fps_mode", "passthrough", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"]);
  assert.equal(strip.length, frames * size);
  for (let frame = 0; frame < frames; frame++) {
    const letters = strip.subarray(frame * size, (frame + 1) * size);
    let left = width, right = -1;
    for (const [pixel, value] of letters.entries()) {
      if (value < 96) continue;
      left = Math.min(left, pixel % width);
      right = Math.max(right, pixel % width);
    }
    const span = Math.max(0, right - left + 1);
    if (frame < 12) assert.ok(span > 20, `missing wide caption on frame ${frame}`);
    else if (frame === 12 || frame === 29) assert.ok(span > 0 && span < 5, `expected only the narrow cue on frame ${frame}, measured ${span} px`);
    else assert.equal(span, 0, `caption remained on frame ${frame}`);
  }
  console.log("Caption burn-in matches all 30 expected frames, including the last one.");
} finally {
  await rm(dir, { recursive: true, force: true });
}
