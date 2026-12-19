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

/**
 * What was pressed, inside the brush: each mark looks for its spot where it was pressed (the inner
 * half of the mark), as the pixel there standing furthest from its painted region's surroundings.
 * A press large enough to reach an edge, the line of the lips, must not outline the edge because
 * it stands further apart than the speck: the person pressed on the speck. Each spot found is
 * outlined as the pixels nearer in colour to it than to the surroundings, joined to it, then grown
 * two pixels for the halo a compressed picture smears round a speck; the growth takes no pixel
 * standing further apart than the spot itself, which is another feature, not its halo.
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
  const apart = (at: number, from: readonly number[]) => {
    const [r, g, b] = colour(at);
    return Math.hypot(r - from[0]!, g - from[1]!, b - from[2]!);
  };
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
  let spots = 0;
  for (const region of painted) {
    const inside = new Set(region);
    const ring = [...grow(region, width, height, 3)].filter((at) => brush[at] !== 1);
    if (ring.length === 0) { for (const at of region) mask[at] = 1; spots += 1; continue; }
    const surround = [0, 1, 2].map((c) => median(ring.map((at) => colour(at)[c]!)));
    const presses = cores.map((core) => underCore(core, inside)).filter((looked) => looked.length > 0);
    // A seed per press, the furthest-standing pixel under it; presses on one speck share a seed.
    const seeds = new Map<number, number>();
    for (const looked of presses.length > 0 ? presses : [region]) {
      let seed = looked[0]!, furthest = -1;
      for (const at of looked) { const d = apart(at, surround); if (d > furthest) { furthest = d; seed = at; } }
      if (furthest >= SPOT_STANDS_APART) seeds.set(seed, furthest);
    }
    if (seeds.size === 0) { for (const at of region) mask[at] = 1; spots += 1; continue; }
    for (const [seed, furthest] of [...seeds].sort((a, b) => b[1] - a[1])) {
      if (mask[seed] === 1) continue;
      const spotColour = colour(seed);
      const near = new Uint8Array(brush.length);
      for (const at of region) if (apart(at, spotColour) < apart(at, surround)) near[at] = 1;
      const joined = regions(near, width, height).find((candidate) => candidate.includes(seed)) ?? [seed];
      const joinedSet = new Set(joined);
      for (const at of grow(joined, width, height, 2)) if (inside.has(at) && (joinedSet.has(at) || apart(at, surround) <= furthest)) mask[at] = 1;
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
