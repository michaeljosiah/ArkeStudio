import assert from "node:assert/strict";
import { test } from "node:test";
import { measureVoicePitch, VOICE_PITCH_RATE as rate } from "../../src/media/voice-pitch.js";

const signal = (seconds: number, sample: (t: number) => number) => Float32Array.from({ length: rate * seconds }, (_, i) => sample(i / rate));
const sine = (hz: number, t: number) => Math.sin(2 * Math.PI * hz * t);

test("reports pitch in Hz, voiced share and only the register comparison actually requested", async () => {
  for (const hz of [65, 110, 220, 440, 660]) {
    const result = await measureVoicePitch(signal(1, t => .4 * sine(hz, t)), 2);
    assert(Math.abs(result.medianHz! - hz) < hz * .01);
    assert.equal(result.voicedFraction, 1);
    assert.equal(result.comparison, undefined);
    assert.equal(result.streamIndex, 2);
  }
  const mixed = signal(4, t => t < 2 ? 0 : .14 * sine(t < 3 ? 95 : 200, t) + .32 * sine(t < 3 ? 190 : 400, t));
  const result = await measureVoicePitch(mixed, 0, { minHz: 230, maxHz: 300 });
  assert(Math.abs(result.minHz! - 95) < 2 && Math.abs(result.maxHz! - 200) < 3);
  assert(Math.abs(result.voicedFraction - .5) < .04);
  assert.equal(result.comparison, "below");
  assert.equal((await measureVoicePitch(signal(1, t => .3 * sine(180, t)), 0, { minHz: 90, maxHz: 100 })).comparison, "above");
});

test("silence, DC, noise and insufficient audio have no measured register", async () => {
  let seed = 41;
  const noise = signal(1, () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32 - .5; });
  for (const pcm of [new Float32Array(rate), Float32Array.from({ length: rate }, () => .4), noise, new Float32Array(5)]) {
    const result = await measureVoicePitch(pcm, 0, { minHz: 90, maxHz: 100 });
    assert.deepEqual([result.minHz, result.medianHz, result.maxHz, result.voicedFraction, result.comparison], [null, null, null, 0, "unmeasured"]);
  }
});
