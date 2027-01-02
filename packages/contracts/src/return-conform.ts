import type { ReturnDialogue } from "./return-dialogue.js";
import { previewReturnSlot, returnCueSlip, returnTiming, type ReturnWindow } from "./return-mapping.js";

type Lines = NonNullable<ReturnType<typeof returnTiming>>["lines"];

function compareLines(lines: Lines, sceneStart: number, plannedIn: number, sourceIn: number) {
  return lines.map((line, i) => {
    const prev = lines[i - 1];
    const guideFrame = sceneStart + line.startFrame - plannedIn;
    const masterFrame = line.master && sceneStart + line.master.firstWordFrame - plannedIn;
    const wordFrame = sceneStart + line.firstWordFrame - sourceIn;
    const gap = prev ? {
      guide: line.startFrame - prev.endFrame,
      ...(line.master && prev.master ? { master: line.master.firstWordFrame - prev.master.lastWordEnd } : {}),
      words: line.firstWordFrame - prev.lastWordEnd,
    } : null;
    return { speaker: line.speaker, guideFrame, ...(masterFrame !== undefined ? { masterFrame } : {}),
      wordFrame, delta: wordFrame - (masterFrame ?? guideFrame), gap };
  });
}

/** SPEC-069 R-32. Try a continuous, normal-speed source interval only
 * after a slot is short or a first-word comparison runs out of handles.
 * Keep both outside scene edges fixed and retain every interior shot. */
function propose(group: readonly ReturnWindow[], dialogue?: ReturnDialogue) {
  if (group.length < 2) return null;
  const first = group[0]!, last = group.at(-1)!;
  const { plannedIn } = first;
  const end = last.plannedIn + last.duration;
  const duration = end - plannedIn;
  // Cropping the outer handles must leave at least one complete frame
  // on each side of the first and last detected transitions.
  const min = Math.max(first.sourceIn, last.sourceIn + 1 - duration);
  const max = Math.min(first.sourceEnd - 1, last.sourceEnd - duration);
  if (max < min) return null;

  const short = group.some(slot => slot.missing > 0);
  const timing = returnTiming(dialogue, plannedIn, end);
  const lines = timing?.lines;
  const fitsSpeech = (start: number) => lines && dialogue && lines.every(line =>
    line.firstWordFrame >= start && line.lastWordEnd <= start + duration) &&
    !dialogue.cues.some(cue => (cue.endFrame <= plannedIn || cue.startFrame >= end) &&
      cue.firstWordFrame !== undefined && cue.lastWordEnd !== undefined &&
      cue.firstWordFrame < start + duration && cue.lastWordEnd > start);

  // A picture-only proposal prefers the existing source start. An early
  // or late line may move it only when every measured line agrees.
  let sourceIn = Math.min(max, Math.max(min, plannedIn));
  let aligned = false;
  if (timing?.shift !== undefined) {
    const target = plannedIn + timing.shift;
    if (target >= min && target <= max && fitsSpeech(target)) {
      sourceIn = target;
      aligned = true;
    }
  }
  if (!short && !(aligned && dialogue && group.some(slot => returnCueSlip(slot, dialogue)?.kind === "short"))) return null;
  const proposal = mapGroup(group, sourceIn, lines && fitsSpeech(sourceIn) ? lines : undefined);
  return proposal.moves.length ? proposal : null;
}

/** One continuous source interval. Only its two outer edges can be trimmed. */
function mapGroup(group: readonly ReturnWindow[], sourceIn: number, lines?: Lines) {
  const first = group[0]!, last = group.at(-1)!;
  const { sceneStart, plannedIn } = first;
  const duration = last.plannedIn + last.duration - plannedIn;
  const sourceEnd = sourceIn + duration;
  const slots = group.map((slot, i) => {
    const takeStart = i === 0 ? sourceIn : slot.sourceIn;
    const takeEnd = i === group.length - 1 ? sourceEnd : slot.sourceEnd;
    return { clipId: slot.clipId, shotId: slot.shotId, picture: slot.picture, takeStart, takeEnd,
      sceneStart: sceneStart + takeStart - sourceIn, approvedStart: slot.sceneStart };
  });
  const moves = slots.filter(slot => slot.sceneStart !== slot.approvedStart);
  return { id: first.clipId, sceneStart, duration, plannedIn, sourceIn, sourceEnd, slots, moves,
    lines: lines ? compareLines(lines, sceneStart, plannedIn, sourceIn) : null };
}

export type ReturnConform = NonNullable<ReturnType<typeof propose>>;

/** Fit one preview without changing either cut or consuming a neighbour. */
export function returnSlotConform(slot: ReturnWindow, sourceIn: number): ReturnConform | null {
  return previewReturnSlot(slot, sourceIn) && mapGroup([slot], sourceIn);
}

/** The last cut sets the camera trim. Measured words may need more
 * or less of the tail that the last filed segment actually owns. */
export function returnGroupSlip(windows: readonly ReturnWindow[], shift: number, dialogue?: ReturnDialogue, filedTail = shift): ReturnConform | null {
  const first = windows[0], last = windows.at(-1);
  if (!first || !last || windows.length < 2 || !Number.isSafeInteger(shift) || shift < 0 ||
    shift < first.sourceIn || shift >= first.sourceEnd || shift !== Math.max(0, last.sourceIn - last.plannedIn) ||
    last.plannedIn + last.duration + shift > last.sourceEnd) return null;
  let duration = 0;
  for (const [i, window] of windows.entries()) {
    if (window.sourceEnd <= window.sourceIn || window.plannedIn !== duration || window.sceneStart !== first.sceneStart + duration) return null;
    if (i && window.sourceIn !== windows[i - 1]!.sourceEnd) return null;
    if (!filedTail && window.sourceIn !== duration) return null;
    duration += window.duration;
  }
  if (filedTail && dialogue) {
    const timing = returnTiming(dialogue, 0, duration);
    const start = timing?.shift;
    // Keep a complete final picture and every word. Never infer a slip
    // from a guide margin, one speaker alone or a different delivery.
    if (timing?.measured && start !== undefined && Number.isSafeInteger(start) && start >= first.sourceIn && start !== shift &&
      start <= filedTail && start < first.sourceEnd && start + duration <= last.sourceEnd &&
      start + duration > last.sourceIn && timing.lines.length === dialogue.cues.length &&
      timing.lines.every(line => line.firstWordFrame >= line.startFrame + start && line.lastWordEnd <= line.endFrame + start)) {
      return mapGroup(windows, start, timing.lines);
    }
  }
  return mapGroup(windows, shift);
}

/** Input is the verified mapping from returnWindows. Never bridge a
 * skipped scene interval, unmatched cut or partially covered frame. */
export function returnConforms(windows: readonly ReturnWindow[], dialogue?: ReturnDialogue): ReturnConform[] {
  const proposals: ReturnConform[] = [];
  let group: ReturnWindow[] = [];
  const flush = () => {
    const proposal = propose(group, dialogue);
    if (proposal) proposals.push(proposal);
    group = [];
  };
  for (const slot of windows) {
    const prev = group.at(-1);
    if (prev && (prev.sceneStart + prev.duration !== slot.sceneStart ||
      prev.plannedIn + prev.duration !== slot.plannedIn || prev.sourceEnd !== slot.sourceIn)) flush();
    if (slot.sourceEnd <= slot.sourceIn) { flush(); continue; }
    group.push(slot);
  }
  flush();
  return proposals;
}
