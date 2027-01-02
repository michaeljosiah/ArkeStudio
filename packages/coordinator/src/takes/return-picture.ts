import {
  RETURN_STRIP_COLUMNS, ReturnPictureSchema, type ReturnPicture, type ReturnPictureFinding,
} from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { localPeopleCounter } from "../media/local-people.js";
import { encodePng, solidImage } from "../references/png.js";
import type { BoardCuts } from "./board-cuts.js";

type Picture = { frames: Uint8Array[]; width: number; height: number; times?: number[] };
export type PictureTools = Pick<AgentMediaTools, "probe" | "grayFrames"> & { countPeople?: ReturnType<typeof localPeopleCounter> };
export type PictureScan = { evidence: ReturnPicture; png: Uint8Array };

function difference(a: Uint8Array, b: Uint8Array) {
  let moving = 0, changed = 0, lifted = 0;
  for (let i = 0; i < a.length; i++) {
    const delta = b[i]! - a[i]!;
    if (Math.abs(delta) >= 16) moving++;
    if (Math.abs(delta) >= 48) changed++;
    if (delta >= 72 && b[i]! >= 210) lifted++;
  }
  return { moving: moving / a.length, changed: changed / a.length, lifted: lifted / a.length };
}

// A figure can fade in over several frames without a single large jump.
// Require the same pixels to pass through an intermediate shade. An edge
// crossing the frame changes different pixels at each step.
function localFade(before: Uint8Array, middle: Uint8Array, after: Uint8Array) {
  let changed = 0, fading = 0;
  for (let i = 0; i < before.length; i++) {
    const a = before[i]!, b = middle[i]!, c = after[i]!;
    if (Math.abs(c - a) < 48) continue;
    changed++;
    if (b >= Math.min(a, c) + 16 && b <= Math.max(a, c) - 16) fading++;
  }
  return changed < before.length * .45 && fading >= before.length * .035;
}

// Look for light that rises and falls on the same pixels within 200 ms.
// A lasting exposure change or ordinary cut to daylight lacks the fall.
function lightPulse(before: Uint8Array, peak: Uint8Array, after: Uint8Array): ReturnPictureFinding | undefined {
  let lit = 0;
  for (let i = 0; i < peak.length; i++) {
    const value = peak[i]!;
    if (value >= 210 && value - Math.max(before[i]!, after[i]!) >= 72) lit++;
  }
  return lit >= peak.length * .4 ? "flash" : lit >= peak.length * .04 ? "flare" : undefined;
}

/** SPEC-069 R-68. Use native presentation times. A flash can fit entirely
 * between two strip samples. Include the actual onset in the strip as well.
 * A local jump in an otherwise settled shot calls for human inspection.
 * Luminance cannot establish what changed, who it was, or why. */
export function scanReturnPicture(picture: Picture, durationSec: number, sourceHash: string, cuts: readonly number[] = []): PictureScan | null {
  const { frames, times, width, height } = picture;
  if (!times || frames.length < 2 || frames.length > 60 * 240 || frames.length !== times.length || !(durationSec > 0 && durationSec <= 60) ||
    width < 1 || height < 1 || width > 128 || height > 128 ||
    frames.some((frame, i) => frame.length !== width * height || !Number.isFinite(times[i]) ||
      (i > 0 && (times[i]! <= times[i - 1]! || times[i]! - times[i - 1]! > .125)))) return null;
  const selected = new Set([0, frames.length - 1]);
  // A measured cut names the first frame of the next view. Keep both
  // neighbours even when neither falls on a quarter second (SPEC-069 R-68).
  const boundaries = new Set([0, frames.length]);
  for (const at of cuts) {
    const first = times.findIndex(time => time >= at);
    if (first < 1) continue;
    boundaries.add(first);
    selected.add(first - 1);
    selected.add(first);
  }
  // The frame already on screen at each quarter second, not the next one.
  for (let tick = .25, i = 0; tick < durationSec; tick += .25) {
    while (i + 1 < times.length && times[i + 1]! <= tick) i++;
    selected.add(i);
  }
  const findings = new Map<number, { finding: ReturnPictureFinding; endSec: number }>();
  const steps = frames.slice(1).map((frame, i) => difference(frames[i]!, frame));
  const quiet = (index: number) => !boundaries.has(index + 1) && (steps[index]?.moving ?? 1) < .01;
  const restoredFrames = new Set<number>();
  for (let i = 1; i < frames.length; i++) {
    const step = steps[i - 1]!;
    let finding: ReturnPictureFinding | undefined;
    let start = i, end = i + 1;
    if (step.lifted >= .04) {
      for (let j = i + 1; j < times.length && j <= i + 48 && times[j]! - times[i]! <= .200001; j++) {
        finding = lightPulse(frames[i - 1]!, frames[i]!, frames[j]!);
        if (!finding) continue;
        end = j;
        // The light falling is part of this pulse. A different picture
        // revealed by the fall still needs its own check.
        if (difference(frames[i - 1]!, frames[j]!).moving < .01) restoredFrames.add(j);
        break;
      }
    }
    if (!finding && restoredFrames.has(i)) continue;
    // A faint figure may stay still for several frames between samples.
    // Only join two jumps if the same settled picture returns within 200 ms.
    if (!finding && step.moving >= .035 && step.moving < .45) {
      let back = i + 1;
      while (back < frames.length && steps[back - 1]!.moving < .01) back++;
      if (back < frames.length && times[back]! - times[i]! <= .200001 && steps[back - 1]!.moving >= .035 &&
        [i - 3, i - 2, back, back + 1].every(j => (steps[j]?.moving ?? 0) < .01) &&
        difference(frames[i - 1]!, frames[back]!).moving < .01) {
        finding = "change";
        end = back;
        restoredFrames.add(back);
      }
    }
    // At either edge only one side can be checked. Require two quiet
    // steps there and hold only the isolated first or last native frame.
    if (!finding && step.changed >= .035 && step.changed < .45) {
      if (boundaries.has(i - 1)) {
        if (!boundaries.has(i) && quiet(i) && quiet(i + 1) && !findings.has(i - 1)) {
          finding = "change";
          start = i - 1;
          end = i;
        }
      } else if (boundaries.has(i + 1)) {
        if (!boundaries.has(i) && quiet(i - 2) && quiet(i - 3)) finding = "change";
      } else if (steps[i - 2]!.changed < .01 && steps[i]!.changed < .01) finding = "change";
    }
    if (finding) {
      selected.add(start);
      findings.set(start, { finding, endSec: times[end] ?? durationSec });
      if (selected.size > 512) return null;
    }
  }
  // A short run between two quiet frames. Keep a single finding from
  // the first visible change through the frame that reaches the new level.
  for (let first = 2; first < steps.length; first++) {
    if (steps[first - 2]!.moving >= .01 || steps[first - 1]!.moving < .01) continue;
    let last = first;
    while (last < steps.length && steps[last]!.moving >= .01) last++;
    if (last === first || last === steps.length || times[last + 1]! - times[first]! > .200001) continue;
    const middle = Math.floor((first + last) / 2);
    if (!localFade(frames[first - 1]!, frames[middle]!, frames[last]!)) continue;
    // Keep the more specific flash or flare if it starts on this frame.
    if (findings.has(first) && findings.get(first)!.finding !== "change") continue;
    for (let i = first + 1; i <= last; i++) {
      if (findings.get(i)?.finding === "change") findings.delete(i);
    }
    selected.add(first);
    findings.set(first, { finding: "change", endSec: times[last + 1]! });
    if (selected.size > 512) return null;
  }
  const indices = [...selected].sort((a, b) => a - b);
  const parsed = ReturnPictureSchema.safeParse({
    format: 1, sourceHash, durationSec, width, height,
    samples: indices.map(i => ({ at: times[i], ...findings.get(i) })),
  });
  if (!parsed.success) return null;
  const sheet = solidImage(RETURN_STRIP_COLUMNS * width, Math.ceil(indices.length / RETURN_STRIP_COLUMNS) * height, [0, 0, 0, 255]);
  indices.forEach((index, cell) => {
    const frame = frames[index]!;
    const left = cell % RETURN_STRIP_COLUMNS * width, top = Math.floor(cell / RETURN_STRIP_COLUMNS) * height;
    for (let y = 0; y < height; y++) {
      let dest = ((top + y) * sheet.width + left) * 4;
      for (let x = 0; x < width; x++, dest += 4) {
        const level = frame[y * width + x]!;
        sheet.pixels[dest] = sheet.pixels[dest + 1] = sheet.pixels[dest + 2] = level;
      }
    }
  });
  return { evidence: parsed.data, png: encodePng(sheet, { level: 2 }) };
}

/** Optional bounded local analysis. A failed decode must never lose a paid
 * take, and a missing strip can never be read as a clean check. */
export async function measureReturnPicture(tools: PictureTools, file: string, sourceHash: string, signal: AbortSignal,
  measured: BoardCuts | null = null) {
  if (!tools.grayFrames || signal.aborted) return null;
  try {
    const { streams, durationSec } = await tools.probe(file, signal);
    const video = streams.find(stream => stream.kind === "video");
    if (!video || !durationSec || durationSec > 60) return null;
    const picture = await tools.grayFrames(file, video, 0, durationSec, { fps: null, times: true, edge: 112 }, signal);
    const cuts = measured && Math.abs(measured.durationSec - durationSec) <= .025 ? measured.cuts : [];
    const scan = signal.aborted ? null : scanReturnPicture(picture, durationSec, sourceHash, cuts);
    const countPeople = tools.countPeople ?? localPeopleCounter();
    if (!scan || !countPeople) return scan;
    try {
      const times = picture.times!;
      const positions = new Map(times.map((time, i) => [time, i]));
      const { width, height, samples } = scan.evidence;
      const indices = samples.map(sample => positions.get(sample.at)!);
      const counts = await countPeople(width, height, indices.map(i => picture.frames[i]!), signal);
      // A count describes the frame on screen, whose length can vary. A
      // flash or fade may already cover a longer interval on that frame.
      const result = ReturnPictureSchema.safeParse({ ...scan.evidence, people: { method: "opencv-hog-haar-v1", counts },
        samples: samples.map((sample, i) => ({ ...sample, endSec: sample.endSec ?? times[indices[i]! + 1] ?? durationSec })) });
      if (result.success) scan.evidence = result.data;
    } catch { /* A missing or failed detector leaves the original strip and light checks intact. */ }
    return signal.aborted ? null : scan;
  } catch { return null; }
}
