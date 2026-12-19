import type { BenchSpotMark } from "@arke-studio/contracts";
import { fillSpots, SPOT_STANDS_APART, surroundColours, type SpotPicture } from "./spot-fill.js";

/**
 * Fix a spot on a take (design turn 297c): one press on a paused frame, the spot followed through
 * every frame of the take and painted out of each, free, on this computer.
 *
 * Two passes over the take, because the spot must be followed backwards from the press as well as
 * forwards, and a take's frames are too large to hold (a fifteen-second take at 1080p is 2.2 GB):
 *
 * - the coarse pass holds every frame small and grey (no wider than {@link COARSE_WIDTH}) and
 *   follows the place round the spot from frame to frame, both ways from each press, stopping at a
 *   cut between set-ups and where the place can no longer be found;
 * - the full pass reads each frame at its own size, finds the spot itself near the coarse place,
 *   by the colour the press found, and paints it out.
 *
 * Followed this way, one press a shot placed Episode 1's pepper on all 582 frames of a wide shot,
 * a close-up and a profile two-shot, which had taken seven hand-set stretches to follow by colour,
 * a median pixel from where that hand-made version put it. The close-up and the profile came out
 * clean; the wide's three-pixel speck, blurred as she moved, was left on some frames and marked
 * to check on more (19 December 2026).
 */

/** The coarse pass's frames are no wider than this: 640 by 360 for a 1080p take, 230 KB a frame. */
export const COARSE_WIDTH = 640;
/** The longest take a spot is followed through: four minutes at 24 frames a second. */
export const FOLLOW_FRAMES_MOST = 5760;

/** A press on a take: where on the frame, as a mark is, and which frame. */
export interface SpotAnchor extends BenchSpotMark {
  frame: number;
}

/** Where the spot is on one frame, in the take's own pixels. */
export interface SpotPlace {
  x: number;
  y: number;
  r: number;
}

/**
 * What became of each frame: followed and painted; painted but worth a look (the place was found
 * less surely, or the spot looked less like the one pressed); or not followed, so left as it was:
 * another set-up, or the spot out of sight.
 */
export type FollowState = "followed" | "check" | "off";

/** The coarse pass's frames, all the same size, grey, one byte a pixel. */
export interface CoarseTake {
  width: number;
  height: number;
  /** The take's own pixels to one coarse pixel. */
  scale: number;
  frames: Uint8Array[];
}

/** How different each frame is from the one before, on a sparse grid: 0 for the first. */
export function frameChanges(take: CoarseTake): number[] {
  const { width, height, frames } = take;
  return frames.map((frame, i) => {
    if (i === 0) return 0;
    const before = frames[i - 1]!;
    let sum = 0, n = 0;
    for (let y = 1; y < height; y += 3) for (let x = 1; x < width; x += 3) { sum += Math.abs(frame[y * width + x]! - before[y * width + x]!); n += 1; }
    return sum / Math.max(1, n);
  });
}

/**
 * The frames that open a new set-up: a jump in how different a frame is from the one before, well
 * above the frames round it. A fixed bar missed Episode 1's cut from a wide shot to a close-up of
 * the same lip, which changed less than a turn of the head elsewhere.
 */
export function findCuts(take: CoarseTake): Set<number> {
  const changes = frameChanges(take), cuts = new Set<number>();
  for (let i = 1; i < changes.length; i++) {
    const round = [];
    for (let j = Math.max(1, i - 6); j <= Math.min(changes.length - 1, i + 6); j++) if (j !== i) round.push(changes[j]!);
    round.sort((a, b) => a - b);
    const usual = round[Math.floor(round.length / 2)] ?? 0;
    if (changes[i]! >= 10 && changes[i]! > 4 * usual + 3) cuts.add(i);
  }
  return cuts;
}

/** A square of grey round a point, as numbers less their mean, with their spread: one side of a correlation. */
function patch(frame: Uint8Array, width: number, height: number, cx: number, cy: number, half: number): { values: Float32Array; spread: number } | null {
  const x0 = Math.round(cx) - half, y0 = Math.round(cy) - half, side = half * 2 + 1;
  if (x0 < 0 || y0 < 0 || x0 + side > width || y0 + side > height) return null;
  const values = new Float32Array(side * side);
  let mean = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) { const v = frame[(y0 + y) * width + x0 + x]!; values[y * side + x] = v; mean += v; }
  mean /= values.length;
  let spread = 0;
  for (let i = 0; i < values.length; i++) { values[i]! -= mean; spread += values[i]! * values[i]!; }
  return { values, spread };
}

/**
 * Where a patch is best found on a frame, near a point: the place whose grey correlates best with
 * it, and how well (1 is the same picture). Searched every coarse pixel within `reach`.
 */
export function bestMatch(template: { values: Float32Array; spread: number }, frame: Uint8Array, width: number, height: number, near: { x: number; y: number }, half: number, reach: number): { x: number; y: number; score: number } {
  const side = half * 2 + 1, n = side * side;
  let best = { x: near.x, y: near.y, score: -1 };
  for (let oy = -reach; oy <= reach; oy++) for (let ox = -reach; ox <= reach; ox++) {
    const cx = Math.round(near.x) + ox, cy = Math.round(near.y) + oy, x0 = cx - half, y0 = cy - half;
    if (x0 < 0 || y0 < 0 || x0 + side > width || y0 + side > height) continue;
    let mean = 0;
    for (let y = 0; y < side; y++) { const row = (y0 + y) * width + x0; for (let x = 0; x < side; x++) mean += frame[row + x]!; }
    mean /= n;
    let cross = 0, spread = 0, k = 0;
    for (let y = 0; y < side; y++) {
      const row = (y0 + y) * width + x0;
      for (let x = 0; x < side; x++) { const v = frame[row + x]! - mean; cross += v * template.values[k++]!; spread += v * v; }
    }
    const score = cross / Math.sqrt(template.spread * spread + 1e-6);
    if (score > best.score) best = { x: cx, y: cy, score };
  }
  return best;
}

/** Below this a frame's place was not found; between it and {@link FOLLOW_SURE}, found less surely. */
export const FOLLOW_FOUND = 0.5;
export const FOLLOW_SURE = 0.75;
/** Frames in a row a place may go unfound before following stops: a blink, a hand passing. */
export const FOLLOW_GAP_MOST = 6;

/**
 * The coarse pass: from each press, the place followed frame to frame both ways, until a cut or a
 * place not found for longer than {@link FOLLOW_GAP_MOST}. Each frame's place is matched against
 * the frame before it, so a head turning slowly is followed, then nudged to where the press's own
 * frame matches best if that is close and sure, so the place does not drift off the spot over a
 * long take. A frame two presses both reach takes the nearer press's place.
 */
export function followCoarse(take: CoarseTake, anchors: ReadonlyArray<{ frame: number; x: number; y: number; r: number }>): Array<{ x: number; y: number; score: number; from: number } | null> {
  const { width, height, frames } = take;
  const cuts = findCuts(take);
  const places: Array<{ x: number; y: number; score: number; from: number } | null> = frames.map(() => null);
  const distance = (i: number, a: number) => Math.abs(i - anchors[a]!.frame);
  anchors.forEach((anchor, a) => {
    if (anchor.frame < 0 || anchor.frame >= frames.length) return;
    const half = Math.max(4, Math.min(16, Math.round(Math.max(3 * anchor.r, 20) / take.scale)));
    const reach = Math.max(3, Math.min(12, Math.round((anchor.r * 1.5 + 14) / take.scale)));
    const start = { x: anchor.x / take.scale, y: anchor.y / take.scale };
    const own = patch(frames[anchor.frame]!, width, height, start.x, start.y, half);
    const set = (i: number, place: { x: number; y: number; score: number }) => {
      const held = places[i];
      if (held === null || held === undefined || distance(i, a) < distance(i, held.from)) places[i] = { ...place, from: a };
    };
    set(anchor.frame, { ...start, score: 1 });
    if (own === null) return;
    for (const step of [1, -1]) {
      let at = start, last = anchor.frame, vx = 0, vy = 0, misses = 0;
      for (let i = anchor.frame + step; i >= 0 && i < frames.length; i += step) {
        if (cuts.has(step === 1 ? i : i + 1)) break;
        const template = patch(frames[last]!, width, height, at.x, at.y, half);
        if (template === null || template.spread < 1) break;
        let found = bestMatch(template, frames[i]!, width, height, { x: at.x + vx, y: at.y + vy }, half, reach);
        if (found.score >= FOLLOW_FOUND) {
          const pulled = bestMatch(own, frames[i]!, width, height, found, half, 1);
          if (pulled.score >= FOLLOW_SURE) found = { ...pulled, score: Math.max(found.score, pulled.score) };
          vx = (found.x - at.x) / Math.abs(i - last); vy = (found.y - at.y) / Math.abs(i - last);
          at = found; last = i; misses = 0;
          set(i, found);
        } else {
          misses += 1;
          if (misses > FOLLOW_GAP_MOST) break;
        }
      }
    }
  });
  // A frame between two found frames, unfound itself, takes the place between them: a blink.
  for (let i = 1; i < places.length - 1; i++) {
    if (places[i] !== null) continue;
    let before = i - 1, after = i + 1;
    while (after < places.length && places[after] === null && after - before <= FOLLOW_GAP_MOST + 1) after += 1;
    const b = places[before], f = places[after];
    if (b === null || b === undefined || f === null || f === undefined || after - before > FOLLOW_GAP_MOST + 1) continue;
    if ([...cuts].some((cut) => cut > before && cut <= after)) continue;
    for (let j = i; j < after; j++) {
      const t = (j - before) / (after - before);
      places[j] = { x: b.x + (f.x - b.x) * t, y: b.y + (f.y - b.y) * t, score: 0, from: b.from };
    }
  }
  return places;
}

/** The spot as the press found it: its colour, and how big it is. */
export interface SpotModel {
  colour: number[];
  r: number;
}

/**
 * The spot under a press on a take, on the press's own frame: its colour, its centre and its
 * size. Null where nothing at the press stands apart from what is round it.
 *
 * The colour is what was pressed: the middle of the nine pixels under the press. A take's press
 * has no brush size, and outlining under one larger than the speck took what the speck sat on
 * (Episode 1's three-pixel speck in a wide shot came back as the lower lip); a contrast search
 * round the press took the shine on her lip, brighter than the pepper, instead (19 December
 * 2026). The person pressed on the spot. Where the press landed just beside a speck too small to
 * hit on a scaled-down player, the nearest place within a few pixels that does stand apart is
 * taken. The spot is then found as every later frame finds it, from a first guess at its size
 * corrected by what is found.
 */
export function spotAtPress(picture: SpotPicture, mark: BenchSpotMark): { model: SpotModel; place: SpotPlace } | null {
  const { width, height, channels, data } = picture;
  const px = Math.round(mark.x * width - 0.5), py = Math.round(mark.y * height - 0.5);
  const pressed = (x: number, y: number) => {
    const values: number[][] = [[], [], []];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = Math.max(0, Math.min(width - 1, x + dx)), ny = Math.max(0, Math.min(height - 1, y + dy)), at = (ny * width + nx) * channels;
      for (let c = 0; c < 3; c++) values[c]!.push(data[at + c]!);
    }
    return values.map((v) => v.sort((a, b) => a - b)[4]!);
  };
  // Measured against rings further out until one is clear of the spot: the blurred edge of a
  // large speck reached the nearest ring on the close-up's first frame and nothing stood apart.
  const ringOf = (x: number, y: number, inner: number) => surroundColours(ringAround(width, height, x + 0.5, y + 0.5, inner, inner + 3).map((at) => [data[at * channels]!, data[at * channels + 1]!, data[at * channels + 2]!]));
  const standsApart = (x: number, y: number) => {
    const colour = pressed(x, y);
    return Math.max(...[12, 18, 26].map((inner) => Math.min(...ringOf(x, y, inner).map((s) => Math.hypot(colour[0]! - s[0]!, colour[1]! - s[1]!, colour[2]! - s[2]!)))));
  };
  let at = { x: px, y: py }, apartBy = standsApart(px, py);
  if (apartBy < SPOT_STANDS_APART) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      if (dx * dx + dy * dy > 16) continue;
      const d = standsApart(px + dx, py + dy) - Math.hypot(dx, dy) * 2;
      if (d > apartBy) { apartBy = d; at = { x: px + dx, y: py + dy }; }
    }
  }
  if (apartBy < SPOT_STANDS_APART) return null;
  let model: SpotModel = { colour: pressed(at.x, at.y), r: 6 };
  let place: SpotPlace | null = null;
  for (let pass = 0; pass < 2; pass++) {
    const half = Math.ceil(model.r * 4 + 16);
    const { picture: crop, x0, y0 } = cropFrame(picture.channels === 3 ? data : toRgb(picture), width, height, at.x + 0.5, at.y + 0.5, half);
    const found = findSpot(crop, { x: at.x + 0.5 - x0, y: at.y + 0.5 - y0 }, model);
    if (found === null) break;
    place = { x: found.place.x + x0, y: found.place.y + y0, r: found.place.r };
    model = { colour: model.colour, r: Math.max(1, found.place.r) };
  }
  return place === null ? null : { model, place };
}

/** A picture's pixels as red, green and blue alone. */
function toRgb(picture: SpotPicture): Uint8Array {
  const out = new Uint8Array(picture.width * picture.height * 3);
  for (let p = 0, q = 0; q < out.length; p += picture.channels, q += 3) { out[q] = picture.data[p]!; out[q + 1] = picture.data[p + 1]!; out[q + 2] = picture.data[p + 2]!; }
  return out;
}

/** The pixels of a ring round a point, between two radii. */
function ringAround(width: number, height: number, cx: number, cy: number, inner: number, outer: number): number[] {
  const out: number[] = [];
  for (let y = Math.max(0, Math.floor(cy - outer)); y <= Math.min(height - 1, Math.ceil(cy + outer)); y++) {
    for (let x = Math.max(0, Math.floor(cx - outer)); x <= Math.min(width - 1, Math.ceil(cx + outer)); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d >= inner && d <= outer) out.push(y * width + x);
    }
  }
  return out;
}

/**
 * The spot on one frame, near where the coarse pass placed it: the pixels nearer in colour to the
 * spot as pressed than to what surrounds them, joined, nearest the place, with what they enclose
 * (a shiny speck's highlight), grown two pixels for the halo. Its place, and whether it looked
 * enough like the spot pressed to be sure. Null where nothing near the place is the spot.
 *
 * `picture` is a crop of the frame; `near` is in the crop's pixels.
 */
export function findSpot(picture: SpotPicture, near: { x: number; y: number }, model: SpotModel): { mask: Uint8Array; place: SpotPlace; sure: boolean; seen: number[] } | null {
  const { width, height, channels, data } = picture;
  const colourAt = (at: number) => [data[at * channels]!, data[at * channels + 1]!, data[at * channels + 2]!];
  const reach = model.r * 1.2 + 4;
  const ring: number[][] = ringAround(width, height, near.x, near.y, reach + model.r + 2, reach + model.r + 5).map(colourAt);
  if (ring.length === 0) return null;
  const surround = surroundColours(ring);
  const distance = (c: readonly number[], to: readonly number[]) => Math.hypot(c[0]! - to[0]!, c[1]! - to[1]!, c[2]! - to[2]!);
  const apart = (c: readonly number[]) => Math.min(...surround.map((s) => distance(c, s)));
  const modelApart = apart(model.colour);
  if (modelApart < SPOT_STANDS_APART / 2) return null;
  const limit = reach + model.r + 2;
  const candidate = new Uint8Array(width * height);
  for (let y = Math.max(0, Math.floor(near.y - limit)); y <= Math.min(height - 1, Math.ceil(near.y + limit)); y++) {
    for (let x = Math.max(0, Math.floor(near.x - limit)); x <= Math.min(width - 1, Math.ceil(near.x + limit)); x++) {
      if (Math.hypot(x + 0.5 - near.x, y + 0.5 - near.y) > limit) continue;
      const at = y * width + x, c = colourAt(at);
      if (distance(c, model.colour) < apart(c) && distance(c, model.colour) < modelApart) candidate[at] = 1;
    }
  }
  // The joined pieces of candidate pixels; the one to take is the nearest the place of a fitting size.
  const seen = new Uint8Array(width * height);
  let chosen: number[] | null = null, chosenScore = Infinity;
  const area = Math.PI * model.r * model.r;
  for (let start = 0; start < candidate.length; start++) {
    if (candidate[start] !== 1 || seen[start] === 1) continue;
    const piece: number[] = [], stack = [start];
    seen[start] = 1;
    let sx = 0, sy = 0;
    while (stack.length > 0) {
      const at = stack.pop()!;
      piece.push(at);
      const x = at % width, y = (at - x) / width;
      sx += x; sy += y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (candidate[next] === 1 && seen[next] === 0) { seen[next] = 1; stack.push(next); }
      }
    }
    if (piece.length < Math.max(1, area * 0.15) || piece.length > Math.max(12, area * 5)) continue;
    const d = Math.hypot(sx / piece.length + 0.5 - near.x, sy / piece.length + 0.5 - near.y);
    if (d > reach) continue;
    // Nearest the place, and most like the spot pressed: in a wide shot the corner of the mouth,
    // dark and red, sat closer to a misplaced guess than the pale three-pixel speck did.
    const looks = [0, 1, 2].map((i) => piece.reduce((sum, at) => sum + data[at * channels + i]!, 0) / piece.length);
    const score = d / Math.max(1, model.r) + distance(looks, model.colour) / Math.max(1, modelApart);
    if (score < chosenScore) { chosen = piece; chosenScore = score; }
  }
  if (chosen === null) return null;
  // What the piece encloses is the spot's: the highlight on a shiny speck.
  const solid = new Uint8Array(width * height);
  for (const at of chosen) solid[at] = 1;
  let x0 = width, y0 = height, x1 = 0, y1 = 0;
  for (const at of chosen) { const x = at % width, y = (at - x) / width; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const outside = new Uint8Array(width * height), stack: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const at = y * width + x;
    if ((x === x0 || x === x1 || y === y0 || y === y1) && solid[at] === 0) { outside[at] = 1; stack.push(at); }
  }
  while (stack.length > 0) {
    const at = stack.pop()!, x = at % width, y = (at - x) / width;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < x0 || ny < y0 || nx > x1 || ny > y1) continue;
      const next = ny * width + nx;
      if (solid[next] === 0 && outside[next] === 0) { outside[next] = 1; stack.push(next); }
    }
  }
  const mask = new Uint8Array(width * height);
  let n = 0, cx = 0, cy = 0;
  const spot: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const at = y * width + x;
    if (solid[at] === 1 || outside[at] === 0) { spot.push(at); n += 1; cx += x; cy += y; }
  }
  // The halo, two pixels round a small speck and more round a large one, whose soft edge is
  // wider: two pixels left a faint ring round the close-up's pepper. Nothing standing further
  // apart than the spot itself is taken.
  const furthest = apart(model.colour), halo = Math.max(2, Math.round(Math.sqrt(n / Math.PI) * 0.35) + 1);
  for (const at of spot) {
    const x = at % width, y = (at - x) / width;
    for (let dy = -halo; dy <= halo; dy++) for (let dx = -halo; dx <= halo; dx++) {
      if (dx * dx + dy * dy > halo * halo + 1) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (mask[next] === 1) continue;
      // A hole is only a hole inside the spot's box: `outside` is marked there alone, so beyond it
      // every pixel would read as enclosed and a highlight beside the spot would be taken whole.
      const hole = nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1 && outside[next] === 0;
      if (solid[next] === 1 || hole || apart(colourAt(next)) <= furthest * 1.1) mask[next] = 1;
    }
  }
  const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  const seenColour = [0, 1, 2].map((i) => middle(chosen!.map((at) => colourAt(at)[i]!)));
  const r = Math.max(1, Math.sqrt(n / Math.PI));
  const place = { x: cx / n + 0.5, y: cy / n + 0.5, r };
  const sure = distance(seenColour, model.colour) < modelApart * 0.5 && r < model.r * 2.2 + 1 && r > model.r * 0.4 - 1
    && Math.hypot(place.x - near.x, place.y - near.y) <= Math.max(3, model.r * 0.8);
  return { mask, place, sure, seen: seenColour };
}

/** A square of a full frame round a point, as its own picture, with where it sits. */
export function cropFrame(frame: Uint8Array, width: number, height: number, cx: number, cy: number, half: number): { picture: SpotPicture; x0: number; y0: number } {
  const x0 = Math.max(0, Math.min(width - 1, Math.round(cx) - half)), y0 = Math.max(0, Math.min(height - 1, Math.round(cy) - half));
  const w = Math.max(1, Math.min(width - x0, half * 2 + 1)), h = Math.max(1, Math.min(height - y0, half * 2 + 1));
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) data.set(frame.subarray(((y0 + y) * width + x0) * 3, ((y0 + y) * width + x0 + w) * 3), y * w * 3);
  return { picture: { width: w, height: h, channels: 3, data }, x0, y0 };
}

/**
 * One frame painted: the spot found near its coarse place and filled from round it, written back
 * into the frame. The fill is steadied against the frame before where it overlaps the spot's place
 * there, moved with it, so a fill that changes a little from frame to frame does not flicker.
 * Returns the spot's place and whether it was sure, or null where it was not found.
 */
export function paintFrame(frame: Uint8Array, width: number, height: number, near: { x: number; y: number }, model: SpotModel,
  before: { place: SpotPlace; fill: Map<number, number[]> } | null,
): { place: SpotPlace; sure: boolean; seen: number[]; fill: Map<number, number[]> } | null {
  const half = Math.ceil(model.r * 4 + 16);
  const { picture, x0, y0 } = cropFrame(frame, width, height, near.x, near.y, half);
  const found = findSpot(picture, { x: near.x - x0, y: near.y - y0 }, model);
  if (found === null) return null;
  const filled = fillSpots(picture, found.mask);
  const place = { x: found.place.x + x0, y: found.place.y + y0, r: found.place.r };
  const fill = new Map<number, number[]>();
  const dx = before === null ? 0 : Math.round(place.x - before.place.x), dy = before === null ? 0 : Math.round(place.y - before.place.y);
  for (let at = 0; at < found.mask.length; at++) {
    if (found.mask[at] !== 1) continue;
    const x = (at % picture.width) + x0, y = Math.floor(at / picture.width) + y0;
    let value = [filled.data[at * 3]!, filled.data[at * 3 + 1]!, filled.data[at * 3 + 2]!];
    const held = before?.fill.get((y - dy) * width + (x - dx));
    if (held !== undefined) value = value.map((v, c) => v * 0.6 + held[c]! * 0.4);
    fill.set(y * width + x, value);
    const o = (y * width + x) * 3;
    frame[o] = Math.round(value[0]!); frame[o + 1] = Math.round(value[1]!); frame[o + 2] = Math.round(value[2]!);
  }
  return { place, sure: found.sure, seen: found.seen, fill };
}

/** What the coarse pass knows of a take: every frame's place, the presses' spots, the cuts. */
export interface FollowPlan {
  frames: number;
  width: number;
  height: number;
  /** Each frame's coarse place, in the take's own pixels, and which press it was followed from. */
  places: Array<{ x: number; y: number; score: number; from: number } | null>;
  presses: Array<{ frame: number; model: SpotModel; place: SpotPlace }>;
}

/**
 * The coarse pass, from the take's coarse frames and its frames at the presses: each press's spot,
 * then every frame's place. A press where nothing stands apart is left out; null where none found
 * anything.
 */
export function planFollow(coarse: CoarseTake, size: { width: number; height: number }, pressed: ReadonlyArray<{ anchor: SpotAnchor; frame: Uint8Array }>): FollowPlan | null {
  const presses: FollowPlan["presses"] = [];
  for (const { anchor, frame } of pressed) {
    const found = spotAtPress({ width: size.width, height: size.height, channels: 3, data: frame }, anchor);
    if (found !== null) presses.push({ frame: anchor.frame, ...found });
  }
  if (presses.length === 0) return null;
  const coarsePlaces = followCoarse(coarse, presses.map((press) => ({ frame: press.frame, x: press.place.x, y: press.place.y, r: press.place.r })));
  return {
    frames: coarse.frames.length,
    width: size.width,
    height: size.height,
    places: coarsePlaces.map((place) => (place === null ? null : { x: place.x * coarse.scale, y: place.y * coarse.scale, score: place.score, from: place.from })),
    presses,
  };
}

/**
 * The full pass, one frame at a time in order: the spot found near its coarse place and painted
 * out, the frame changed in place. Each frame's place is guessed from the frame before's, moved as
 * the coarse place moved, so the coarse pass's slow drift does not carry. The spot's colour stays
 * the press's: following what was found let it drift to the lip's own colour, which smeared the
 * mouth in a wide shot and lost the pepper in profile (19 December 2026).
 */
export class SpotPainter {
  readonly states: FollowState[] = [];
  readonly places: Array<SpotPlace | null> = [];
  private before: { place: SpotPlace; fill: Map<number, number[]> } | null = null;
  private readonly models = new Map<number, SpotModel>();

  constructor(private readonly plan: FollowPlan) {
    plan.presses.forEach((press, i) => this.models.set(i, { ...press.model, colour: [...press.model.colour] }));
  }

  /** Paint the next frame; returns what became of it. */
  paint(frame: Uint8Array): FollowState {
    const i = this.states.length, coarse = this.plan.places[i] ?? null, previous = i > 0 ? this.plan.places[i - 1] ?? null : null;
    let state: FollowState = "off", place: SpotPlace | null = null;
    if (coarse !== null) {
      const model = this.models.get(coarse.from)!;
      const near = this.before !== null && previous !== null
        ? { x: this.before.place.x + coarse.x - previous.x, y: this.before.place.y + coarse.y - previous.y }
        : { x: coarse.x, y: coarse.y };
      const painted = paintFrame(frame, this.plan.width, this.plan.height, near, model, this.before);
      if (painted === null) {
        state = "check";
        this.before = null;
      } else {
        state = painted.sure && coarse.score >= FOLLOW_SURE ? "followed" : "check";
        place = painted.place;
        this.before = painted;
      }
    } else {
      this.before = null;
    }
    this.states.push(state);
    this.places.push(place);
    return state;
  }
}
