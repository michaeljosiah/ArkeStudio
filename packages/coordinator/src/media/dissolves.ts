/*
 * Dissolves inside a clip (#3358, SPEC-041 R-127). Wan's walk retake joined its first two shots with a dissolve
 * the model made, 4.30 to 4.63 s, and the take check, which finds a cut as one large step between
 * two frames, passed it: a dissolve spreads the same change over a third of a second, no step of
 * it larger than the people moving in the room. It was found by eye.
 *
 * A dissolve is two pictures laid over each other, the second rising as the first fades. So:
 * - the picture becomes another within half a second (its broad shapes);
 * - each frame between is the two pictures' fine detail laid over each other, a share of the
 *   second's rising from one frame to the next (motion moves one picture's detail, which matches
 *   neither end and reads as an even share all the way through);
 * - and in the middle there is less fine detail than at either end: two unrelated pictures' detail
 *   laid over each other at half strength holds about half the energy of either (motion keeps it).
 * Every take of chapter 1's boards was read this way: the walk's dissolve is the one found, and the
 * people standing, leaning in, walking past the lens and the camera swinging round a fridge, all of
 * which pass the first test, fail one of the other two or both.
 */

/** The steps of the structure read: a box of this many pixels each way, of the check's 256 px frames. */
const BOX = 4;
/** Two frames this far apart whose structure correlates under this are two different pictures, as across a cut. */
const LOOK_SEC = .5, DIFFERENT = .6;
/** A frame still the first picture, and one already the second, by the share of the second in it. */
const STILL_FIRST = .1, NOW_SECOND = .9;
/** The frames between the two ends of a dissolve: the second's share rises from under this to over that. */
const RISES_FROM = .35, RISES_TO = .65, RISES_BY = .4, SLIPS = .05;
/** In the middle of a dissolve the fine detail is at most this share of the ends'; motion keeps about all of it. */
const DETAIL_DIP = .7;
/**
 * Placing one already found, on every frame round it: its lowest detail is under this share of the
 * fuller end's, a little looser than finding it, since the ends' own motion is read here too.
 */
const PLACE_DIP = .85;

/** Mean of each box of `box` pixels: the frame's structure, its fine detail and its noise left out. */
function boxed(frame: Uint8Array, width: number, height: number, box: number): Float32Array {
  const w = Math.floor(width / box), h = Math.floor(height / box), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let dy = 0; dy < box; dy++) for (let dx = 0; dx < box; dx++) sum += frame[(y * box + dy) * width + x * box + dx]!;
    out[y * w + x] = sum / (box * box);
  }
  return out;
}

/** The frame less its 5x5 average: its fine detail alone. */
export function fineDetail(frame: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    let sum = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += frame[(y + dy) * width + x + dx]!;
    out[y * width + x] = frame[y * width + x]! - sum / 25;
  }
  return out;
}

/** How alike two pictures' structure is, -1 to 1: their zero-mean correlation. A flat picture is like anything. */
function likeness(a: Float32Array, b: Float32Array): number {
  let sa = 0, sb = 0, ab = 0, aa = 0, bb = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) { const u = a[i]!, v = b[i]!; sa += u; sb += v; ab += u * v; aa += u * u; bb += v * v; }
  const va = aa - sa * sa / n, vb = bb - sb * sb / n;
  return va > 0 && vb > 0 ? (ab - sa * sb / n) / Math.sqrt(va * vb) : 1;
}

const energy = (values: Float32Array) => { let sum = 0; for (const value of values) sum += value * value; return values.length ? sum / values.length : 0; };

/**
 * Each frame of a run as a mix of the run's first frame and its last: the share of the last in it
 * (by least squares), and its energy against what that mix of the two ends would hold.
 */
export function mixOfEnds(frames: readonly Float32Array[]): Array<{ share: number; detail: number }> {
  const first = frames[0]!, last = frames[frames.length - 1]!, ends = [energy(first), energy(last)];
  let span = 0;
  for (let p = 0; p < first.length; p++) span += (last[p]! - first[p]!) ** 2;
  return frames.map(frame => {
    let along = 0;
    for (let p = 0; p < first.length; p++) along += (frame[p]! - first[p]!) * (last[p]! - first[p]!);
    const share = span > 0 ? along / span : 0, expected = (1 - share) * ends[0]! + share * ends[1]!;
    return { share, detail: expected > 0 ? energy(frame) / expected : 1 };
  });
}

/**
 * The dissolves in a clip read `fps` frames a second, as `[startSec, endSec]` on the read's clock
 * to the nearest frame of it: the last frame still the first picture and the first that is the
 * second. A hard cut has no frame between its two pictures, so it is never one. A dissolve
 * between two still, sharp pictures can have a step large enough to read as a cut as well: a cut
 * found inside a dissolve is the dissolve's (see `outsideDissolves`).
 */
export function findDissolves(frames: readonly Uint8Array[], width: number, height: number, fps: number): Array<{ startSec: number; endSec: number }> {
  if (frames.length < 4 || width < 4 * BOX || height < 4 * BOX) return [];
  const look = Math.max(2, Math.round(LOOK_SEC * fps));
  const structure = frames.map(frame => boxed(frame, width, height, BOX)), found: Array<{ startSec: number; endSec: number }> = [];
  const differs = (k: number) => k + look < frames.length && likeness(structure[k]!, structure[k + look]!) < DIFFERENT;
  for (let k = 0; k + look < frames.length; k++) {
    if (!differs(k)) continue;
    let last = k;
    while (differs(last + 1)) last++;
    const a = k, b = last + look;
    k = b;
    // The change's own ends: the last frame still the first picture, and the first that is the second.
    const coarse = mixOfEnds(structure.slice(a, b + 1));
    let s = 0;
    while (s + 1 < coarse.length && coarse[s + 1]!.share <= STILL_FIRST) s++;
    let e = coarse.length - 1;
    while (e - 1 > s && coarse[e - 1]!.share >= NOW_SECOND) e--;
    if (e - s < 3) continue;
    const between = mixOfEnds(frames.slice(a + s, a + e + 1).map(frame => fineDetail(frame, width, height))).slice(1, -1);
    const firstShare = between[0]!.share, lastShare = between[between.length - 1]!.share;
    const rises = firstShare <= RISES_FROM && lastShare >= RISES_TO && lastShare - firstShare >= RISES_BY && between.every((frame, i) => i === 0 || frame.share >= between[i - 1]!.share - SLIPS);
    const middle = between.filter(frame => frame.share >= .25 && frame.share <= .75);
    if (rises && middle.length > 0 && Math.min(...middle.map(frame => frame.detail)) <= DETAIL_DIP) found.push({ startSec: (a + s) / fps, endSec: (a + e) / fps });
  }
  return found;
}

/** The cuts that are not a step inside one of the dissolves: each cut is the time of the frame it leads into. */
export function outsideDissolves(cuts: readonly number[], dissolves: ReadonlyArray<{ startSec: number; endSec: number }>): number[] {
  return cuts.filter(at => !dissolves.some(dissolve => at > dissolve.startSec + 1e-6 && at <= dissolve.endSec + 1e-6));
}

/**
 * A dissolve placed on a clip's own frames: from the first frame laid over by the second picture
 * to the first frame that is the second alone. Two pictures laid over each other lose fine detail
 * fastest as the second comes in and gain it back fastest as the first goes, so the ends are the
 * largest one-frame fall in detail before its lowest and the largest rise after. On the walk retake
 * those are 4.30 and 4.63 s, where the dissolve was seen by eye. Null where the frames show no
 * such dip, and the times found on the coarse read stand. `times` are the frames' own.
 */
export function placeDissolve(frames: readonly Uint8Array[], times: readonly number[], width: number, height: number): { startSec: number; endSec: number } | null {
  if (frames.length < 4 || times.length !== frames.length) return null;
  const detail = frames.map(frame => energy(fineDetail(frame, width, height)));
  let lowest = 0;
  for (let k = 1; k < detail.length; k++) if (detail[k]! < detail[lowest]!) lowest = k;
  const ends = Math.max((detail[0]! + detail[1]!) / 2, (detail[detail.length - 1]! + detail[detail.length - 2]!) / 2);
  if (!(detail[lowest]! <= PLACE_DIP * ends)) return null;
  let start = lowest, end = lowest, fall = 0, rise = 0;
  for (let k = 1; k <= lowest; k++) if (detail[k - 1]! - detail[k]! > fall) { fall = detail[k - 1]! - detail[k]!; start = k; }
  for (let k = lowest + 1; k < detail.length; k++) if (detail[k]! - detail[k - 1]! > rise) { rise = detail[k]! - detail[k - 1]!; end = k; }
  return end > start ? { startSec: times[start]!, endSec: times[end]! } : null;
}
