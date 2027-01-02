import type { SegmentCut } from "./board-segments.js";
import type { ReturnDialogue } from "./return-dialogue.js";
import type { TakeRequest } from "./take-request.js";

type Piece = TakeRequest["pieces"][number];
export type ReturnSlot = Piece & {
  picture: string | null;
  segmentId: string | undefined;
  filed: { inSec: number; outSec: number; cut: SegmentCut | null } | null;
};
type Scan = { cuts: readonly number[]; durationSec: number };

export interface ReturnWindow {
  clipId: string;
  shotId: string;
  sceneStart: number;
  duration: number;
  plannedIn: number;
  picture: string | null;
  sourceIn: number;
  sourceEnd: number;
  /** Nearest complete interval to the original plan. Never fill a shortage. */
  suggestedIn: number | null;
  missing: number;
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** R-32. A new filing can keep spare frames for checked speech before
 * words are measured. The last camera cut still sets the default trim. */
export function returnTailFrames(request: Pick<TakeRequest, "pieces" | "tailFrames" | "durationFrames" | "frameRate"> &
  Partial<Pick<TakeRequest, "sound">>, scan: Scan | null, use: "camera" | "file" = "camera") {
  const { pieces, tailFrames, frameRate, durationFrames } = request;
  if (!scan || !tailFrames ||
    pieces.length < 2 || scan.cuts.length !== pieces.length - 1 ||
    pieces.some(piece => piece.sceneStart !== pieces[0]!.sceneStart + piece.takeStart)) return 0;
  let shift = 0;
  for (const [i, cut] of scan.cuts.entries()) {
    const frame = Math.round(cut * frameRate);
    shift = frame - pieces[i + 1]!.takeStart;
    if (!Number.isSafeInteger(shift) || !same(cut * frameRate, frame) || Math.abs(shift) > tailFrames ||
      (i && cut <= scan.cuts[i - 1]!)) return 0;
  }
  if (shift < 0 || shift >= Math.round(scan.cuts[0]! * frameRate) || durationFrames + shift > scan.durationSec * frameRate + 1e-6) return 0;
  if (use === "file" && request.sound === "checked-return-or-master" &&
    (shift || scan.cuts.every((at, i) => same(at * frameRate, pieces[i + 1]!.takeStart)))) {
    return Math.min(tailFrames, Math.floor(scan.durationSec * frameRate + 1e-6) - durationFrames);
  }
  return shift;
}

// SPEC-069 R-31–R-33. The same camera can be used on either side of a
// reaction. Keep the clip destinations, never concatenate their scene times.
export function returnWindows(slots: readonly ReturnSlot[], scan: Scan | null, fps: number, durationSec: number) {
  const unavailable = (reason: string) => ({ reason, windows: [] as ReturnWindow[] });
  if (!scan || ![fps, durationSec, scan.durationSec].every(value => Number.isFinite(value) && value > 0) ||
    Math.abs(scan.durationSec - durationSec) > .025) return unavailable("Check the original cut scan and source duration.");
  const limit = Math.min(durationSec, scan.durationSec);
  if (scan.cuts.some((at, i) => !Number.isFinite(at) || at <= 0 || at >= scan.durationSec || (i > 0 && at <= scan.cuts[i - 1]!))) {
    return unavailable("Check the order and range of the detected cuts.");
  }
  const windows: ReturnWindow[] = [];
  const clips = new Set<string>();
  const segments = new Set<string>();
  for (const [i, slot] of slots.entries()) {
    const { clipId, shotId, takeStart, takeEnd, sceneStart, filed, segmentId, picture } = slot;
    const duration = takeEnd - takeStart;
    const previous = slots[i - 1];
    if (clips.has(clipId) || ![takeStart, takeEnd, sceneStart].every(Number.isSafeInteger) || duration <= 0 ||
      takeStart !== (previous?.takeEnd ?? 0) || sceneStart < (previous ? previous.sceneStart + previous.takeEnd - previous.takeStart : 0)) {
      return unavailable("Check the approved slot order and frame ranges.");
    }
    clips.add(clipId);
    if (slots.length > 1) {
      if (!segmentId || segments.has(segmentId) || !filed?.cut || filed.inSec < 0 || filed.outSec <= filed.inSec ||
        !same(filed.cut.planned.inSec, takeStart / fps) || !same(filed.cut.planned.outSec, takeEnd / fps)) {
        return unavailable("Resolve the filed segments for this group.");
      }
      segments.add(segmentId);
      const verified = previous ? previous.filed && same(previous.filed.outSec, filed.inSec) &&
        previous.filed.cut?.out === "cut" && filed.cut.in === "cut" && scan.cuts.some(at => same(at, filed.inSec))
        : same(filed.inSec, 0);
      if (!verified) return unavailable("Verify the boundaries between the filed shots.");
    }
    const start = slots.length === 1 ? 0 : filed!.inSec;
    // Preview can reach beyond the filed end, up to the next transition.
    // Placement also checks the frames the segment actually owns.
    const next = scan.cuts.find(at => at > start + 1e-6);
    const end = Math.min(limit, next ?? limit, i === slots.length - 1 ? limit : filed!.outSec);
    // Conservative inward rounding avoids granting a fractional frame as a handle.
    const sourceIn = Math.ceil(start * fps - 1e-6);
    const sourceEnd = Math.floor(end * fps + 1e-6);
    const missing = Math.max(0, duration - Math.max(0, sourceEnd - sourceIn));
    const suggestedIn = missing ? null : Math.min(Math.max(takeStart, sourceIn), sourceEnd - duration);
    windows.push({ clipId, shotId, sceneStart, duration, plannedIn: takeStart, picture, sourceIn, sourceEnd, missing, suggestedIn });
  }
  return { reason: null, windows };
}

/** Half-open, normal-speed mapping. Accept only a whole-frame in point that
 * fits the verified picture. The source, scene and Cut remain untouched. */
export function previewReturnSlot(window: ReturnWindow, start: number) {
  if (!Number.isSafeInteger(start) || start < window.sourceIn || start + window.duration > window.sourceEnd) return null;
  return { ...window, takeStart: start, takeEnd: start + window.duration };
}

/** R-35. The sound stays on the approved scene clock. It can run through
 * consecutive slots, but never across an omitted reaction or into the tail. */
export function returnSoundRange(slots: readonly Pick<Piece, "takeStart" | "takeEnd" | "sceneStart">[], frame: number, sourceFrames: number) {
  const index = slots.findIndex(slot => slot.takeStart <= frame && frame < slot.takeEnd);
  const first = slots[index];
  if (!first || frame >= sourceFrames) return null;
  let end = first.takeEnd;
  for (const slot of slots.slice(index + 1)) {
    if (slot.takeStart !== end || slot.sceneStart !== first.sceneStart + end - first.takeStart) break;
    end = slot.takeEnd;
  }
  return { sourceIn: first.takeStart, sourceEnd: Math.min(end, sourceFrames), sceneStart: first.sceneStart };
}

/** R-31. Compare the gap between complete guides to the corresponding
 * transcript gap. A skipped reaction shot is not silence, and the margins
 * of the approved audio are not word timestamps. */
export function returnLineGaps(slots: readonly Pick<Piece, "takeStart" | "takeEnd" | "sceneStart">[], dialogue: ReturnDialogue) {
  const gaps: { cue: number; guideFrames: number; wordFrames: number; masterFrames?: number }[] = [];
  if (dialogue.unavailable || dialogue.differences.length || dialogue.heard.some(word => word.probability < .5)) return gaps;
  const breaks = slots.filter((slot, i) => {
    const previous = slots[i - 1];
    return previous && previous.sceneStart + previous.takeEnd - previous.takeStart !== slot.sceneStart;
  });
  for (const [i, cue] of dialogue.cues.entries()) {
    const previous = dialogue.cues[i - 1];
    if (!previous?.wholeReading || !cue.wholeReading || previous.lastWordEnd === undefined || cue.firstWordFrame === undefined) continue;
    const left = Math.min(previous.endFrame, previous.lastWordEnd);
    const right = Math.max(cue.startFrame, cue.firstWordFrame);
    if (breaks.some(slot => slot.takeStart >= left && slot.takeStart <= right)) continue;
    gaps.push({ cue: i, guideFrames: cue.startFrame - previous.endFrame, wordFrames: cue.firstWordFrame - previous.lastWordEnd,
      ...(cue.master && previous.master ? { masterFrames: cue.master.firstWordFrame - previous.master.lastWordEnd } : {}) });
  }
  return gaps;
}

/** R-31. Follow the ordered words across cuts, even for a speaker off
 * screen. Never infer a speaker from the cast or pick between two lines. */
export function returnSpeakerCue(dialogue: ReturnDialogue, frame: number) {
  const timing = returnWordTimings(dialogue);
  const measured = timing?.length === dialogue.cues.length;
  const lines = dialogue.cues.filter((cue, i) => {
    const words = measured && timing?.[i];
    return words ? words.firstWordFrame <= frame && frame < words.lastWordEnd
      : cue.startFrame <= frame && frame < cue.endFrame;
  });
  if (lines.length !== 1) return;
  const { speaker, text } = lines[0]!;
  return { speaker, text, measured };
}

/** R-2. A return can have reliable word times even when only some of the
 * guides have measured speech. Only those lines can give a master offset. */
export function returnWordTimings(dialogue: ReturnDialogue | undefined, from = 0, end = Infinity) {
  if (!dialogue || dialogue.unavailable || dialogue.differences.length ||
    dialogue.heard.some(word => word.probability < .5)) return null;
  const lines = [];
  for (const cue of dialogue.cues) {
    const { startFrame, endFrame, firstWordFrame, lastWordEnd, speaker, master } = cue;
    if (startFrame >= end || endFrame <= from) continue;
    if (!cue.wholeReading || startFrame < from || endFrame > end ||
      firstWordFrame === undefined || lastWordEnd === undefined ||
      firstWordFrame >= lastWordEnd || firstWordFrame < 0) return null;
    lines.push({ startFrame, endFrame, firstWordFrame, lastWordEnd, speaker, master,
      offset: firstWordFrame - (master?.firstWordFrame ?? startFrame) });
  }
  return lines;
}

/** R-32. A file edge and a measured onset are different clocks. Compare
 * all the lines to the same reference, both for one shot and across cuts. */
export function returnTiming(dialogue: ReturnDialogue | undefined, from: number, end: number) {
  const lines = returnWordTimings(dialogue, from, end);
  if (!lines) return null;
  const measured = lines.some(line => line.master);
  if (measured && lines.some(line => !line.master)) return null;
  const shift = lines[0]?.offset;
  return { lines, measured, shift: lines.every(line => line.offset === shift) ? shift : undefined };
}

export type ReturnSceneLine = { performanceId: string; start: number; end: number; sceneFrames?: number };
export type ReturnScenePause = { side: "before" | "after"; master: number; words: number; sceneEdge?: true };

/** R-32. Measure up to the neighbouring words on the approved scene
 * clock, even if only the reply was ordered. A gap inside the order is
 * handled by returnLineGaps. Never infer silence from a guide margin. */
export function returnScenePauses(scene: readonly ReturnSceneLine[] | null, slots: readonly ReturnSlot[],
  dialogue: ReturnDialogue, sourceIn = 0): ReturnScenePause[] | null {
  // One selected shot can start partway through the order. The master
  // uses the planned in-point, the returned words the measured one.
  const from = slots[0]?.takeStart ?? 0;
  const end = slots.at(-1)?.takeEnd;
  if (!scene?.length || !end || !Number.isSafeInteger(sourceIn) || sourceIn < 0) return null;
  const range = returnSoundRange(slots, from, end);
  const timing = returnTiming(dialogue, from, end);
  if (range?.sourceEnd !== end || !timing?.measured || timing.lines.length !== dialogue.cues.length) return null;
  const origin = range.sceneStart - from;
  const lines = [...scene].sort((a, b) => a.start - b.start);
  const first = lines.findIndex(line => line.performanceId === dialogue.cues[0]!.performanceId);
  const after = first + timing.lines.length;
  if (first < 0 || lines.some((line, i) => i > 0 && lines[i - 1]!.end > line.start)) return null;
  for (const [i, line] of timing.lines.entries()) {
    const saved = lines[first + i];
    if (!line.master || saved?.performanceId !== dialogue.cues[i]!.performanceId ||
      saved.start !== origin + line.master.firstWordFrame || saved.end !== origin + line.master.lastWordEnd ||
      line.firstWordFrame < sourceIn || line.lastWordEnd > sourceIn + end - from) return null;
  }
  const pauses: ReturnScenePause[] = [];
  const left = lines[first - 1], right = lines[after];
  const at = range.sceneStart - sourceIn;
  // First and last speakers can be in different orders. The hold on
  // either side includes every silent shot up to the approved scene edge.
  const sceneFrames = lines[0]!.sceneFrames;
  if (sceneFrames !== undefined && (!Number.isSafeInteger(sceneFrames) || range.sceneStart < 0 ||
    origin + end > sceneFrames || lines.some(line => line.start < 0 || line.end > sceneFrames))) return null;
  if (left) pauses.push({ side: "before", master: lines[first]!.start - left.end,
    words: at + timing.lines[0]!.firstWordFrame - left.end });
  else if (sceneFrames !== undefined) pauses.push({ side: "before", sceneEdge: true,
    master: lines[first]!.start, words: at + timing.lines[0]!.firstWordFrame });
  if (right) pauses.push({ side: "after", master: right.start - lines[after - 1]!.end,
    words: right.start - (at + timing.lines.at(-1)!.lastWordEnd) });
  else if (sceneFrames !== undefined) pauses.push({ side: "after", sceneEdge: true,
    master: sceneFrames - lines[after - 1]!.end, words: sceneFrames - (at + timing.lines.at(-1)!.lastWordEnd) });
  return pauses;
}

export function returnCueSlip(window: ReturnWindow, dialogue: ReturnDialogue) {
  const { plannedIn, duration, sourceIn, sourceEnd } = window;
  const end = plannedIn + duration;
  const timing = returnTiming(dialogue, plannedIn, end);
  if (!timing?.lines.length) return null;
  const { shift, measured, lines } = timing;
  if (shift === undefined) return { kind: "different" as const };
  const start = plannedIn + shift;
  const before = Math.max(0, sourceIn - start);
  const after = Math.max(0, start + duration - sourceEnd);
  if (before || after) return { kind: "short" as const, before, after };
  if (lines.some(line => line.lastWordEnd > start + duration) ||
    dialogue.cues.some(cue => (cue.startFrame >= end || cue.endFrame <= plannedIn) && cue.firstWordFrame !== undefined && cue.lastWordEnd !== undefined &&
      cue.firstWordFrame < start + duration && cue.lastWordEnd > start) ||
    dialogue.heard.some(word => word.frame < start + duration && word.endFrame > start &&
    (word.frame < start || word.endFrame > start + duration))) return { kind: "split" as const };
  return { kind: "fits" as const, start, shift, ...(measured ? { measured: true } : {}) };
}
