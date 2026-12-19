import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BenchSpotMark } from "@arke-studio/contracts";
import type { FfmpegRunner } from "../takes/export.js";

/**
 * Fix a spot (design turn 297): a speck painted out of a picture on this computer, free, never a
 * generation. Three parts, each its own function so each can be held to its rule:
 *
 * - the brush: where the person painted, in the picture's own pixels;
 * - the outline: what was pressed, inside the brush. A brush circle is the wrong thing to fill.
 *   On Episode 1's pepper (18 December 2026) a disc large enough to cover the speck also crossed
 *   the line of the lips, and every fill pulled that dark line down into the lower lip as a notch.
 *   Filling only the speck and its halo left the lip clean;
 * - the fill: each outlined pixel becomes the average of its four neighbours, solved from the
 *   outline's edge (a harmonic fill). On the same speck Telea's fill left a faint mark from the lip
 *   line; this left none. Nothing outside the outline changes.
 */

/** A picture as rows of pixels, red, green, blue and (where it has one) alpha. */
export interface SpotPicture {
  width: number;
  height: number;
  channels: 3 | 4;
  data: Uint8Array;
}

/** Where the person painted: one per pixel, 1 inside a mark. A mark's radius is a share of the width. */
export function brushMask(width: number, height: number, marks: readonly BenchSpotMark[]): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (const mark of marks) {
    const cx = mark.x * width, cy = mark.y * height, r = Math.max(1, mark.r * width), r2 = r * r;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(height - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(width - 1, Math.ceil(cx + r)); x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) mask[y * width + x] = 1;
      }
    }
  }
  return mask;
}

/** Connected regions of a mask, eight ways round; each region's pixels as indices. */
function regions(mask: Uint8Array, width: number, height: number): number[][] {
  const seen = new Uint8Array(mask.length), out: number[][] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1 || seen[start] === 1) continue;
    const region: number[] = [], stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const at = stack.pop()!;
      region.push(at);
      const x = at % width, y = (at - x) / width;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (mask[next] === 1 && seen[next] === 0) { seen[next] = 1; stack.push(next); }
      }
    }
    out.push(region);
  }
  return out;
}

/** A region grown by `by` pixels in every direction, as a set of indices. */
function grow(region: readonly number[], width: number, height: number, by: number): Set<number> {
  const out = new Set<number>();
  for (const at of region) {
    const x = at % width, y = (at - x) / width;
    for (let dy = -by; dy <= by; dy++) for (let dx = -by; dx <= by; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height) out.add(ny * width + nx);
    }
  }
  return out;
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/**
 * Below this far from its surroundings (in red, green and blue together) the brightest-standing
 * pixel is not a spot: the painted area is filled whole. A speck of pepper on a lip stood 150 apart.
 */
export const SPOT_STANDS_APART = 30;

/** The distance between two colours, in red, green and blue together. */
const between = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/**
 * What surrounds a press: the colours of the ring just outside it, as one or two. A speck on the
 * edge of a lip in profile has lip on one side and the dark room on the other; measured against
 * one colour between them, the lip itself stood further apart than the speck and was outlined in
 * its place (Episode 1's two-shot, 19 December 2026). Each colour that is a fair share of the ring
 * is kept; a sliver of something crossing the ring is not the surround. Three were tried and lost
 * the pepper in the close-up: the lip's own shadow was dark red enough to be its third colour.
 */
export function surroundColours(ring: ReadonlyArray<readonly number[]>): number[][] {
  if (ring.length === 0) return [[0, 0, 0]];
  const light = (c: readonly number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
  const sorted = [...ring].sort((a, b) => light(a) - light(b));
  let centres = [[...sorted[Math.floor(sorted.length * 0.1)]!], [...sorted[Math.floor(sorted.length * 0.9)]!]];
  let counts = [0, 0];
  for (let pass = 0; pass < 8; pass++) {
    const sums = centres.map(() => [0, 0, 0]);
    counts = centres.map(() => 0);
    for (const c of ring) {
      const k = between(c, centres[0]!) <= between(c, centres[1]!) ? 0 : 1;
      const sum = sums[k]!;
      for (let i = 0; i < 3; i++) sum[i] = sum[i]! + c[i]!;
      counts[k] = counts[k]! + 1;
    }
    centres = centres.map((centre, k) => (counts[k]! > 0 ? sums[k]!.map((v) => v / counts[k]!) : centre));
  }
  const kept: number[][] = [];
  for (const k of centres.map((_, k) => k).sort((a, b) => counts[b]! - counts[a]!)) {
    if (counts[k]! < ring.length * 0.15) continue;
    if (kept.every((other) => between(other, centres[k]!) >= SPOT_STANDS_APART)) kept.push(centres[k]!);
  }
  if (kept.length > 0) return kept;
  return [[0, 1, 2].map((i) => median(ring.map((c) => c[i]!)))];
}

/**
 * What was pressed, inside the brush: each mark looks for its spot where it was pressed (the inner
 * half of the mark), as the pixel there standing furthest from its painted region's surroundings.
 * A press large enough to reach an edge, the line of the lips, must not outline the edge because
 * it stands further apart than the speck: the person pressed on the speck.
 *
 * The spot is what is nearer in colour to that pixel than to the surroundings, joined to it, with
 * anything it encloses. A shiny speck's highlight stands further apart than the speck itself, and
 * outlining only the highlight's colour painted out the highlight and left the pepper (Episode 1's
 * close-up, 19 December 2026), so the press looks again: what stands apart beside the outline,
 * under the same press, is the same spot, and its colour is outlined too. What stands apart and
 * is joined to the seed through other pixels standing apart is not: through the speck's dark edge
 * that reached the line of the lips. It is grown two pixels for the halo a compressed picture
 * smears round a speck; the growth takes no pixel standing further apart than the spot itself,
 * which is another feature, not its halo.
 *
 * Every mark finds its own spot, not one per painted region: two specks pressed close together
 * paint one joined region, and a single spot per region painted out the first and silently left
 * the second (codex on PR 3786). A region where no press finds anything standing apart is filled
 * whole. `spots` counts what was painted out: each spot outlined, and each region filled whole.
 */
export function outlineSpots(picture: SpotPicture, brush: Uint8Array, marks: readonly BenchSpotMark[] = []): { mask: Uint8Array; spots: number } {
  const { width, height, channels, data } = picture;
  const mask = new Uint8Array(brush.length);
  const painted = regions(brush, width, height);
  const colour = (at: number) => [data[at * channels]!, data[at * channels + 1]!, data[at * channels + 2]!] as const;
  const cores = marks.map((mark) => ({ x: mark.x * width, y: mark.y * height, r: Math.max(1.5, (mark.r * width) / 2) }));
  /** The region's pixels under one press's inner half. */
  const underCore = (core: (typeof cores)[number], inside: ReadonlySet<number>) => {
    const out: number[] = [];
    for (let y = Math.max(0, Math.floor(core.y - core.r)); y <= Math.min(height - 1, Math.ceil(core.y + core.r)); y++) {
      for (let x = Math.max(0, Math.floor(core.x - core.r)); x <= Math.min(width - 1, Math.ceil(core.x + core.r)); x++) {
        const at = y * width + x;
        if (inside.has(at) && (x + 0.5 - core.x) ** 2 + (y + 0.5 - core.y) ** 2 <= core.r ** 2) out.push(at);
      }
    }
    return out;
  };
  /** The pixels of `within` joined to `seed`, eight ways round. */
  const joinedTo = (seed: number, within: Uint8Array) => {
    const out: number[] = [], seen = new Uint8Array(within.length), stack = [seed];
    seen[seed] = 1;
    while (stack.length > 0) {
      const at = stack.pop()!;
      out.push(at);
      const x = at % width, y = (at - x) / width;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (within[next] === 1 && seen[next] === 0) { seen[next] = 1; stack.push(next); }
      }
    }
    return out;
  };
  /** A set of pixels with every hole it encloses: a highlight inside a speck is the speck's. */
  const withHoles = (spot: readonly number[]) => {
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (const at of spot) { const x = at % width, y = (at - x) / width; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(width - 1, x1 + 1); y1 = Math.min(height - 1, y1 + 1);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, solid = new Uint8Array(bw * bh), outside = new Uint8Array(bw * bh);
    for (const at of spot) { const x = at % width, y = (at - x) / width; solid[(y - y0) * bw + (x - x0)] = 1; }
    const stack: number[] = [];
    for (let i = 0; i < bw * bh; i++) {
      const x = i % bw, y = (i - x) / bw;
      if ((x === 0 || y === 0 || x === bw - 1 || y === bh - 1) && solid[i] === 0) { outside[i] = 1; stack.push(i); }
    }
    while (stack.length > 0) {
      const i = stack.pop()!, x = i % bw, y = (i - x) / bw;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
        const next = ny * bw + nx;
        if (solid[next] === 0 && outside[next] === 0) { outside[next] = 1; stack.push(next); }
      }
    }
    const out = [...spot];
    for (let i = 0; i < bw * bh; i++) if (solid[i] === 0 && outside[i] === 0) { const x = i % bw, y = (i - x) / bw; out.push((y + y0) * width + x + x0); }
    return out;
  };
  let spots = 0;
  for (const region of painted) {
    const inside = new Set(region);
    const ring = [...grow(region, width, height, 3)].filter((at) => brush[at] !== 1);
    if (ring.length === 0) { for (const at of region) mask[at] = 1; spots += 1; continue; }
    const surround = surroundColours(ring.map((at) => colour(at)));
    const apart = (at: number) => Math.min(...surround.map((c) => between(colour(at), c)));
    const presses = cores.map((core) => underCore(core, inside)).filter((looked) => looked.length > 0);
    // A seed per press, the furthest-standing pixel under it; presses on one speck share a seed.
    const seeds = new Map<number, { furthest: number; looked: number[] }>();
    for (const looked of presses.length > 0 ? presses : [region]) {
      let seed = looked[0]!, furthest = -1;
      for (const at of looked) { const d = apart(at); if (d > furthest) { furthest = d; seed = at; } }
      if (furthest >= SPOT_STANDS_APART && !seeds.has(seed)) seeds.set(seed, { furthest, looked });
    }
    if (seeds.size === 0) { for (const at of region) mask[at] = 1; spots += 1; continue; }
    /** What is nearer in colour to the seed than to the surroundings, joined to it, with its holes. */
    const outlineFrom = (seed: number) => {
      const seedColour = colour(seed), near = new Uint8Array(brush.length);
      for (const at of region) if (between(colour(at), seedColour) < apart(at)) near[at] = 1;
      return withHoles(joinedTo(seed, near)).filter((at) => inside.has(at));
    };
    for (const [seed, { furthest, looked }] of [...seeds].sort((a, b) => b[1].furthest - a[1].furthest)) {
      if (mask[seed] === 1) continue;
      const spot = new Set(outlineFrom(seed));
      for (let again = 0; again < 3; again++) {
        const beside = grow([...spot], width, height, 2);
        let next = -1, nextApart = Math.max(SPOT_STANDS_APART, furthest * 0.4);
        for (const at of looked) if (!spot.has(at) && beside.has(at)) { const d = apart(at); if (d >= nextApart) { nextApart = d; next = at; } }
        if (next < 0) break;
        // What fills most of the press is the surface the spot sits on, not the spot: a lip round
        // a speck pressed with a brush larger than the speck (Episode 1's wide, 19 December).
        const more = outlineFrom(next);
        if (more.length > region.length * 0.5) break;
        for (const at of more) spot.add(at);
      }
      const whole = withHoles([...spot]).filter((at) => inside.has(at));
      const wholeSet = new Set(whole);
      for (const at of grow(whole, width, height, 2)) if (inside.has(at) && (wholeSet.has(at) || apart(at) <= furthest)) mask[at] = 1;
      spots += 1;
    }
  }
  return { mask, spots };
}

/**
 * The outlined pixels painted out: each the average of its four neighbours, solved from the edge.
 * Started from the edge's colours weighted by nearness, so a few hundred sweeps settle it; alpha,
 * where there is one, is left as it was. Every pixel outside the mask is the source's byte for byte.
 */
export function fillSpots(picture: SpotPicture, mask: Uint8Array, sweeps = 400): SpotPicture {
  const { width, height, channels, data } = picture;
  const out = new Uint8Array(data);
  const holes: number[] = [];
  for (let at = 0; at < mask.length; at++) if (mask[at] === 1) holes.push(at);
  if (holes.length === 0) return { ...picture, data: out };
  const edge: number[] = [];
  for (const at of grow(holes, width, height, 1)) if (mask[at] !== 1) edge.push(at);
  const value = new Float32Array(mask.length * 3);
  for (let at = 0; at < mask.length; at++) for (let c = 0; c < 3; c++) value[at * 3 + c] = data[at * channels + c]!;
  // A start near the answer: each hole pixel the edge's colours weighted by the inverse square of distance.
  const sampled = edge.length > 400 ? edge.filter((_, i) => i % Math.ceil(edge.length / 400) === 0) : edge;
  for (const at of holes) {
    const x = at % width, y = (at - x) / width;
    let weight = 0;
    const sum = [0, 0, 0];
    for (const from of sampled) {
      const fx = from % width, fy = (from - fx) / width;
      const w = 1 / ((fx - x) ** 2 + (fy - y) ** 2);
      weight += w;
      for (let c = 0; c < 3; c++) sum[c]! += w * value[from * 3 + c]!;
    }
    for (let c = 0; c < 3; c++) value[at * 3 + c] = sum[c]! / weight;
  }
  for (let sweep = 0; sweep < sweeps; sweep++) {
    let moved = 0;
    for (const at of holes) {
      const x = at % width, y = (at - x) / width;
      const around = [x > 0 ? at - 1 : at + 1, x < width - 1 ? at + 1 : at - 1, y > 0 ? at - width : at + width, y < height - 1 ? at + width : at - width];
      for (let c = 0; c < 3; c++) {
        const next = (value[around[0]! * 3 + c]! + value[around[1]! * 3 + c]! + value[around[2]! * 3 + c]! + value[around[3]! * 3 + c]!) / 4;
        moved = Math.max(moved, Math.abs(next - value[at * 3 + c]!));
        value[at * 3 + c] = next;
      }
    }
    if (moved < 0.05) break;
  }
  for (const at of holes) for (let c = 0; c < 3; c++) out[at * channels + c] = Math.max(0, Math.min(255, Math.round(value[at * 3 + c]!)));
  return { width, height, channels, data: out };
}

/** Read a PAM (what FFmpeg writes for `-c:v pam`): its size, its depth, then its pixels. */
export function readPam(bytes: Uint8Array): SpotPicture {
  const text = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 512)));
  const end = text.indexOf("ENDHDR\n");
  if (!text.startsWith("P7") || end < 0) throw new Error("the picture could not be read");
  const field = (name: string) => Number(new RegExp(`\\n${name} (\\d+)`).exec(text)?.[1]);
  const width = field("WIDTH"), height = field("HEIGHT"), depth = field("DEPTH"), maxval = field("MAXVAL");
  if (!(width > 0 && height > 0) || (depth !== 3 && depth !== 4) || maxval !== 255) throw new Error("the picture could not be read");
  const start = end + "ENDHDR\n".length;
  const data = bytes.subarray(start, start + width * height * depth);
  if (data.length !== width * height * depth) throw new Error("the picture could not be read");
  return { width, height, channels: depth, data: new Uint8Array(data) };
}

/** Write a PAM: three channels where every pixel is opaque, so the PNG made from it carries none. */
export function writePam(picture: SpotPicture): Uint8Array {
  let { channels, data } = picture;
  if (channels === 4) {
    let opaque = true;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
    if (opaque) {
      const rgb = new Uint8Array(picture.width * picture.height * 3);
      for (let p = 0, q = 0; p < data.length; p += 4, q += 3) { rgb[q] = data[p]!; rgb[q + 1] = data[p + 1]!; rgb[q + 2] = data[p + 2]!; }
      data = rgb;
      channels = 3;
    }
  }
  const head = new TextEncoder().encode(`P7\nWIDTH ${picture.width}\nHEIGHT ${picture.height}\nDEPTH ${channels}\nMAXVAL 255\nTUPLTYPE ${channels === 4 ? "RGB_ALPHA" : "RGB"}\nENDHDR\n`);
  const out = new Uint8Array(head.length + data.length);
  out.set(head, 0);
  out.set(data, head.length);
  return out;
}

/**
 * The whole fix, from the source picture's file to the fixed PNG's: decoded by the app's own FFmpeg
 * to a PAM, outlined and filled here, written back as a PNG. Returns how many spots were painted.
 */
export async function fixSpotsInPicture(
  ffmpeg: FfmpegRunner,
  source: string,
  target: string,
  marks: readonly BenchSpotMark[],
  signal: AbortSignal,
): Promise<{ spots: number; width: number; height: number }> {
  const scratch = await mkdtemp(join(tmpdir(), "arke-fix-spot-"));
  try {
    const read = join(scratch, "source.pam"), written = join(scratch, "fixed.pam");
    await ffmpeg.run(["-v", "error", "-y", "-i", source, "-frames:v", "1", "-c:v", "pam", "-pix_fmt", "rgba", "-f", "image2", read], () => {}, signal);
    const picture = readPam(await readFile(read));
    const { mask, spots } = outlineSpots(picture, brushMask(picture.width, picture.height, marks), marks);
    await writeFile(written, writePam(fillSpots(picture, mask)));
    await ffmpeg.run(["-v", "error", "-y", "-i", written, "-frames:v", "1", "-c:v", "png", "-f", "image2", target], () => {}, signal);
    return { spots, width: picture.width, height: picture.height };
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}
