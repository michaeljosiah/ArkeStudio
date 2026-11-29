import assert from "node:assert/strict";
import { test } from "node:test";
import { findCuts } from "../../src/media/contact-sheet.js";
import { findDissolves, outsideDissolves, placeDissolve } from "../../src/media/dissolves.js";
import { frameMotion } from "../../src/media/measure-sync.js";

/*
 * Dissolves inside a take (issue 3358). The walk retake's dissolve, 4.30 to 4.63 s, passed the
 * cut check: no step of it was larger than the room's own movement. These pictures stand in for
 * a take: two of them, each with broad shapes and fine detail, joined every way a take can join
 * them, read as the check reads a take, 256 px wide and ten frames a second.
 */
const W = 256, H = 144;
function picture(seed: number): Float32Array {
  let state = seed;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  const blobs = Array.from({ length: 12 }, () => ({ x: random() * W, y: random() * H, r: 10 + random() * 30, v: random() * 160 - 80 }));
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let value = 110;
    for (const blob of blobs) if ((x - blob.x) ** 2 + (y - blob.y) ** 2 < blob.r ** 2) value += blob.v;
    out[y * W + x] = value + (random() * 60 - 30);
  }
  return out;
}
const frame = (values: Float32Array) => Uint8Array.from(values, value => Math.max(0, Math.min(255, Math.round(value))));
const mix = (a: Float32Array, b: Float32Array, share: number) => frame(a.map((value, i) => (1 - share) * value + share * b[i]!));
/** The picture moved `dx` pixels to the left, its far edge wrapped round. */
const moved = (a: Float32Array, dx: number) => frame(a.map((_, i) => a[Math.floor(i / W) * W + (i % W + dx) % W]!));
const A = picture(7), B = picture(91);
const read = (frames: Uint8Array[]) => findDissolves(frames, W, H, 10);

test("a dissolve of four tenths of a second between two pictures is found, from the last frame of the first to the first of the second", () => {
  const frames = [...Array.from({ length: 30 }, () => frame(A)), ...[.2, .4, .6, .8].map(share => mix(A, B, share)), ...Array.from({ length: 26 }, () => frame(B))];
  const dissolves = read(frames);
  assert.deepEqual(dissolves, [{ startSec: 2.9, endSec: 3.4 }]);
  assert.deepEqual(outsideDissolves(findCuts([...frameMotion(frames)], 10), dissolves), [], "no step of it is left as a cut");
  // Between two still, sharp pictures a step of a dissolve can be as large as a cut's: a cut found inside one is the dissolve's.
  assert.deepEqual(outsideDissolves([1, 3, 3.4, 5], dissolves), [1, 5]);
});

test("a hard cut is a cut, not a dissolve; a picture that only moves, or holds, has neither", () => {
  const cut = [...Array.from({ length: 30 }, () => frame(A)), ...Array.from({ length: 30 }, () => frame(B))];
  assert.deepEqual(findCuts([...frameMotion(cut)], 10), [3]); assert.deepEqual(read(cut), []);
  // A camera panning steadily across one picture: every frame is another, and none is two laid over each other.
  assert.deepEqual(read(Array.from({ length: 60 }, (_, k) => moved(A, k * 3))), []);
  assert.deepEqual(read(Array.from({ length: 60 }, () => frame(A))), []);
});

test("a dissolve is placed on the take's own frames: from the first frame the second picture is in to the first that is the second alone", () => {
  // Thirty frames a second: the first picture for half a second, nine frames of dissolve, then the second.
  const frames = [...Array.from({ length: 15 }, () => frame(A)), ...Array.from({ length: 9 }, (_, k) => mix(A, B, (k + 1) / 10)), ...Array.from({ length: 15 }, () => frame(B))];
  const times = frames.map((_, k) => k / 30);
  const placed = placeDissolve(frames, times, W, H)!;
  assert.equal(placed.startSec, .5); assert.ok(Math.abs(placed.endSec - .8) < 1e-9, String(placed.endSec));
  // Frames with no dip in their detail place nothing: the coarse times stand.
  assert.equal(placeDissolve(Array.from({ length: 20 }, () => frame(A)), times.slice(0, 20), W, H), null);
});
