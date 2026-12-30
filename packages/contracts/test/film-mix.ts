import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildFfmpegArgs, type RenderPlan } from "../src/index.js";

// SPEC-069 R-34, R-36. 24 fps, 2,000 samples per frame. The two last
// columns distinguish the original and returned readings without a provider.
export const mixShots = [[0, 36, 32], [36, 72, 96], [72, 73, 224], [73, 96, 160]] as const;
export const mixCues = [
  ["first", "dialogue", 12, 60, 480, 672],
  ["second", "dialogue", 48, 72, 960, 1152],
  ["room", "ambience", 0, 96, 192],
  ["hit", "audio", 72, 73, 1440],
  ["tail", "music", 60, 96, 288],
] as const;

export function checkFilmMix(ffmpeg: string, masters: RenderPlan, returned: RenderPlan) {
  const world = mkdtempSync(join(tmpdir(), "arke-film-mix-"));
  const run = (args: string[], input?: Buffer) => execFileSync(ffmpeg, ["-v", "error", "-nostdin", ...args],
    { cwd: world, input, windowsHide: true, timeout: 60000, maxBuffer: 2_000_000 });
  const tone = (hz: number, n: number) => 2400 * Math.sin(2 * Math.PI * hz * n / 48000);
  const wav = (file: string, frames: number, value: (frame: number, sample: number) => number) => {
    const bytes = Buffer.alloc(frames * 4000);
    for (let i = 0; i < frames * 2000; i++) bytes.writeInt16LE(Math.round(value(Math.floor(i / 2000), i)), i * 2);
    run(["-f", "s16le", "-ar", "48000", "-ac", "1", "-i", "pipe:0", file], bytes);
  };
  try {
    mkdirSync(join(world, "artifacts"));
    for (const [name, , start, end, hz] of mixCues) wav("artifacts/" + name + ".wav", end - start, (_, i) => tone(hz, i));
    for (const [i, [start, end, grey]] of mixShots.entries()) {
      const item = masters.items[i]!;
      assert.ok(item.type === "clip");
      assert.match(item.path, /^productions\/bell-watch\/takes\/tk_\w+\/clip\.mp4$/);
      mkdirSync(join(world, dirname(item.path)), { recursive: true });
      // A white guard and a distinct sound on either side catch bad trims.
      const frames = end - start + 6, file = "shot-" + i + ".wav";
      const picture = Buffer.alloc(frames * 64 * 36, 255);
      picture.fill(grey, 3 * 64 * 36, (frames - 3) * 64 * 36);
      wav(file, frames, (f, n) => {
        if (f < 3 || f >= frames - 3) return tone(1728, n);
        const frame = start + f - 3;
        return mixCues.reduce((sum, [, , a, b, , hz]) => sum + (hz && frame >= a && frame < b ? tone(hz, n) : 0), 0);
      });
      run(["-f", "rawvideo", "-pix_fmt", "gray", "-s", "64x36", "-framerate", "24", "-i", "pipe:0", "-i", file,
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", item.path], picture);
    }
    const verify = (name: "master" | "return" | "both" | "leak", plan: RenderPlan) => {
      const file = join(world, name + ".mp4");
      run(buildFfmpegArgs(plan, world, file, "", []));
      const frames = run(["-i", file, "-vf", "crop=16:16,scale=1:1", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1"]);
      const pcm = run(["-i", file, "-ar", "48000", "-ac", "2", "-f", "s16le", "pipe:1"]);
      assert.equal(frames.length, 96);
      assert.ok(pcm.length >= 96 * 8000 && pcm.length < 97 * 8000);
      for (const [f, grey] of frames.entries()) {
        const expected = mixShots.find(([start, end]) => f >= start && f < end)![2];
        assert.ok(Math.abs(grey - expected) < 16, `${name} picture ${f} was ${grey}, expected ${expected}`);
        const active = mixCues.filter(([, , start, end]) => f >= start && f < end)
          .map(([, , , , hz, other]) => name === "return" && other ? other : hz);
        for (const hz of [192, 288, 480, 672, 960, 1152, 1440, 1728]) for (const channel of [0, 1]) {
          // Each test tone has a whole number of cycles in the middle 1,500
          // samples. Skip AAC ringing at the edges and measure both phases.
          let x = 0, y = 0;
          for (let n = 250; n < 1750; n++) {
            const sample = pcm.readInt16LE((f * 2000 + n) * 4 + channel * 2);
            const phase = 2 * Math.PI * hz * n / 48000;
            x += sample * Math.sin(phase);
            y += sample * Math.cos(phase);
          }
          const level = Math.hypot(x, y) / 750;
          const audible = active.some(value => value === hz);
          assert.ok(audible ? level > 1000 && level < 3100 : level < 250,
            `${name} frame ${f} channel ${channel} ${hz} Hz level ${level} expected ${audible ? "one" : "silent"}`);
        }
      }
    };
    // The first voice has stopped. An effect carrying its tone would
    // repeat it over the insert, even with the movie correctly muted.
    wav("artifacts/leak.wav", 1, (_, n) => tone(1440, n) + tone(480, n));
    const leak = { ...masters, audio: masters.audio.map(item => item.path === "artifacts/hit.wav"
      ? { ...item, path: "artifacts/leak.wav" } : item) };
    assert.throws(() => verify("leak", leak), /leak frame 72 channel 0 480 Hz .*expected silent/);
    verify("master", masters);
    verify("return", returned);
    // A bad mix passes the master through alongside the take's dialogue.
    const both = { ...masters, audio: [...masters.audio, ...returned.audio.filter(item => item.role === "picture")] };
    assert.throws(() => verify("both", both), /both frame 12 channel 0 672 Hz .*expected silent/);
  } finally {
    rmSync(world, { recursive: true, force: true });
  }
}
