import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildFfmpegArgs, type RenderPlan } from "../src/index.js";

// SPEC-069 §3.1, #3853. Four grey cards and three distinct tones stand in for the supper scene.
export function checkDialogueExport(ffmpeg: string, plan: RenderPlan, cut: number,
  cues: readonly (readonly [string, number, number])[], sources = plan.items) {
  const world = mkdtempSync(join(tmpdir(), "arke-supper-"));
  const run = (...args: string[]) => execFileSync(ffmpeg, ["-v", "error", ...args], {
    cwd: world, windowsHide: true, maxBuffer: 2_000_000, timeout: 60_000,
  });
  const grey = [32, 96, 160, 224];
  const tones = [480, 1440, 960];
  // A quiet breath within the first recording straddles the original reaction.
  // A steady tone alone would hide a restart at either picture boundary.
  const breath = { start: 70, end: 74 };
  try {
    // A split can use the same four source movies in more than four clips.
    assert.equal(sources.length, grey.length);
    for (const [i, item] of sources.entries()) {
      assert.ok(item.type === "clip");
      const color = grey[i]!.toString(16).repeat(3);
      assert.match(item.path, /^productions\/bell-watch\/takes\/tk_\w+\/clip\.mp4$/);
      // A conformed pass uses two filed segments of one movie. Its loud
      // soundtrack must stay muted under the original three cues.
      const second = sources[1]!;
      if (i < 2 && sources[0]!.type === "clip" && second.type === "clip" && sources[0]!.path === second.path) {
        if (i === 1) continue;
        mkdirSync(join(world, dirname(item.path)), { recursive: true });
        run("-f", "lavfi", "-i", `color=0x${color}:s=64x36:r=24:d=${cut / 24}`,
          "-f", "lavfi", "-i", `color=0x606060:s=64x36:r=24:d=${(120 - cut) / 24}`,
          "-f", "lavfi", "-i", "sine=frequency=2304:sample_rate=48000:duration=5",
          "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", "-map", "2:a", item.path);
        continue;
      }
      mkdirSync(join(world, dirname(item.path)), { recursive: true });
      // A guide-only return can still contain speech. This unwanted tone
      // would play both over the question and through the held pause.
      const ownSound = i === 1 ? ["-f", "lavfi", "-i", "sine=frequency=2880:sample_rate=48000:duration=3"] : [];
      run("-f", "lavfi", "-i", `color=0x${color}:s=64x36:r=24:d=3`, ...ownSound, item.path);
    }
    for (const [i, [name, start, end]] of cues.entries()) {
      const path = plan.audio.find(item => item.clipId === "cl_" + name)!.path;
      assert.match(path, /^(productions\/bell-watch\/performances\/pf_\w+\/(ade|ife)|artifacts\/click)\.wav$/);
      mkdirSync(join(world, dirname(path)), { recursive: true });
      const soften = i === 0 ? ["-af", `aeval='val(0)*if(between(n,${(breath.start - start) * 2000},${(breath.end - start) * 2000 - 1}),0.25,1)'`] : [];
      run("-f", "lavfi", "-i", `sine=frequency=${tones[i]}:sample_rate=48000`, ...soften, "-t", String((end - start) / 24), path);
    }
    const file = join(world, "supper.mp4");
    run(...buildFfmpegArgs(plan, world, file, "", []));
    const frames = run("-i", file, "-vf", "crop=16:16,scale=1:1", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1");
    const pcm = run("-i", file, "-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1");
    assert.equal(frames.length, 228);
    assert.ok(pcm.length >= frames.length * 4000);
    for (const [frame, pixel] of frames.entries()) {
      const card = frame < cut ? 0 : frame < 120 ? 1 : frame < 156 ? 2 : 3;
      assert.ok(Math.abs(pixel - grey[card]!) < 24, `picture at frame ${frame} was ${pixel}`);
      // Ignore the edges of each 2,000-sample frame to tolerate AAC ringing at cuts.
      const cue = cues.findIndex(([, start, end]) => start < frame + 1 && frame < end);
      // The longer reply begins 1,200 samples into frame 147. Check both sides of the entrance.
      const onset = cue < 0 ? 0 : Math.max(0, Math.round((cues[cue]![1] - frame) * 2000));
      for (let i = 250; i < onset - 250; i++) {
        assert.ok(Math.abs(pcm.readInt16LE((frame * 2000 + i) * 2)) < 200, `early sound at frame ${frame}, sample ${i}`);
      }
      let peak = 0, cycles = 0;
      for (let i = frame * 2000 + onset + 250; i < frame * 2000 + 1750; i++) {
        const sample = pcm.readInt16LE(i * 2);
        peak = Math.max(peak, Math.abs(sample));
        if (sample > 0 && pcm.readInt16LE(i * 2 - 2) <= 0) cycles++;
      }
      const detail = `frame ${frame}, peak ${peak}, cycles ${cycles}`;
      if (cue < 0) assert.ok(peak < 200, detail);
      else {
        if (frame >= breath.start && frame < breath.end) assert.ok(peak > 400 && peak < 1500, detail);
        else assert.ok(peak > 1500 && peak < 6000, detail);
        assert.ok(Math.abs(cycles - tones[cue]! * (1500 - onset) / 48000) <= 1, detail);
      }
    }
  } finally {
    rmSync(world, { recursive: true, force: true });
  }
}
