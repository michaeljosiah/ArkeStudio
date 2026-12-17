import {
  TimelineOperationRefused,
  applyTimelineCommands,
  orderedTrackClips,
  type FrameRate,
  type ProductionTimeline,
  type SourceLengthFrames,
  type TimelineClip,
  type TimelineClipCommand,
  type TimelineClipId,
} from "@arke-studio/contracts";

/**
 * What a pointer gesture on a Picture clip becomes (SPEC-037 R-23, SPEC-039 R-18).
 *
 * Pure and away from the handlers for the reason every gesture in this repo ends up there: the
 * handler measures pixels, and everything that can be wrong — an edge crossing its neighbour, a
 * trim reaching before the source's first frame, a drop that changes nothing — is arithmetic
 * that needs no DOM to be tested. A completed gesture yields exactly one command, or none.
 */

export type PictureGesture = "move" | "trim-start" | "trim-end";

/** Whole frames for a horizontal pointer delta across a lane that spans `totalFrames`. */
export function framesFromDelta(deltaPx: number, laneWidthPx: number, totalFrames: number): number {
  if (laneWidthPx <= 0 || totalFrames <= 0 || !Number.isFinite(deltaPx)) return 0;
  return Math.round((deltaPx / laneWidthPx) * totalFrames);
}

/** The frame under a pointer at `x` pixels into a lane that spans `totalFrames`. */
export function frameAtPixel(xPx: number, laneWidthPx: number, totalFrames: number): number {
  if (laneWidthPx <= 0 || totalFrames <= 0) return 0;
  return Math.max(0, Math.min(totalFrames, Math.round((xPx / laneWidthPx) * totalFrames)));
}

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

/**
 * The one command a completed gesture sends, or null when the pointer came back to where it
 * started. Trims are clamped to what the neighbours and the source allow, so the live preview
 * and the command agree and the coordinator is never asked for a range it will refuse.
 *
 * A move on a sequence track is a reorder: the clip lands where its centre was dropped among the
 * other clips' centres, and the holes stay in their slots (`move-to-order`). Dragging a clip
 * along by frames is a different intent and has its own command; the Picture track's drag is
 * the reorder because that is what the target editor's drag does.
 */
export function pictureDragCommand(
  clips: readonly TimelineClip[],
  clipId: TimelineClipId,
  gesture: PictureGesture,
  deltaFrames: number,
  sourceLength: SourceLengthFrames = () => undefined,
  /** A scene open in the Cut ripples its trims (design turn 293d): the neighbours move, so they bound nothing. */
  ripple = false,
): TimelineClipCommand | null {
  const ordered = orderedTrackClips({ clips: [...clips] });
  const index = ordered.findIndex((clip) => clip.id === clipId);
  if (index < 0 || deltaFrames === 0) return null;
  const clip = ordered[index]!;
  const previous = ripple ? undefined : ordered[index - 1];
  const following = ripple ? undefined : ordered[index + 1];
  if (gesture === "move") {
    const centre = clip.startFrame + clip.durationFrames / 2 + deltaFrames;
    const others = ordered.filter((candidate) => candidate.id !== clipId);
    const target = others.filter((candidate) => candidate.startFrame + candidate.durationFrames / 2 < centre).length;
    return target === index ? null : { kind: "move-to-order", clipId, index: target };
  }
  // What the source holds before the clip's window and after it. A clip playing backwards shows
  // the window's end at its head and its start at its tail, so the two bound the other edge.
  const available = sourceLength(clip);
  const after = available === undefined ? Number.MAX_SAFE_INTEGER : available - clip.sourceInFrames - clip.durationFrames;
  const [headRoom, tailRoom] = clip.reverse ? [after, clip.sourceInFrames] : [clip.sourceInFrames, after];
  if (gesture === "trim-start") {
    // Rippled, a longer head moves the film after it later, so only the source bounds it.
    const earliest = -Math.min(headRoom, ripple ? Number.MAX_SAFE_INTEGER : clip.startFrame - (previous ? previous.startFrame + previous.durationFrames : 0));
    const delta = clamp(deltaFrames, earliest, clip.durationFrames - 1);
    return delta === 0 ? null : { kind: "trim", clipId, edge: "start", deltaFrames: delta };
  }
  const bySource = tailRoom;
  const latest = Math.min(following ? following.startFrame - (clip.startFrame + clip.durationFrames) : Number.MAX_SAFE_INTEGER, bySource);
  const delta = clamp(deltaFrames, -(clip.durationFrames - 1), latest);
  return delta === 0 ? null : { kind: "trim", clipId, edge: "end", deltaFrames: delta };
}

/**
 * The one command a completed gesture on a Dialogue, Ambience, Music or overlay Picture track
 * sends. These tracks are not sequences: a move is a move by frame, and landing on a neighbour
 * is refused by the algebra rather than resolved by reordering (issue 681).
 */
export function trackDragCommand(
  clips: readonly TimelineClip[],
  clipId: TimelineClipId,
  gesture: PictureGesture,
  deltaFrames: number,
  sourceLength: SourceLengthFrames = () => undefined,
): TimelineClipCommand | null {
  if (gesture !== "move") return pictureDragCommand(clips, clipId, gesture, deltaFrames, sourceLength);
  const clip = clips.find((candidate) => candidate.id === clipId);
  if (clip === undefined || deltaFrames === 0) return null;
  const startFrame = Math.max(0, clip.startFrame + deltaFrames);
  return startFrame === clip.startFrame ? null : { kind: "move-to-frame", clipId, startFrame };
}

/** The Inspector's timing rows: where the clip sits, its two edges, and how long it runs. */
export type TimingField = "position" | "in" | "out" | "duration";

/**
 * `HH:MM:SS:FF`, `MM:SS:FF`, `MM:SS` or `SS` to whole frames, or null. Strict where the scrub
 * bar's parser is forgiving: that one strips whatever it does not understand, so "1.5" would
 * read as fifteen seconds, and "00:00:00:99" as nearly four — and here a misread commits a trim.
 * Digits and colons only, seconds under sixty once minutes are named, minutes under sixty once
 * hours are, frames under the rate.
 */
export function timecodeFrames(text: string, frameRate: FrameRate): number | null {
  const trimmed = text.trim();
  if (!/^\d+(?::\d+){0,3}$/.test(trimmed)) return null;
  const parts = trimmed.split(":").map(Number);
  if (parts.some((part) => !Number.isSafeInteger(part))) return null;
  const at = (index: number): number => parts[index] ?? 0;
  const [hours, minutes, seconds, frames] =
    parts.length === 1 ? [0, 0, at(0), 0]
    : parts.length === 2 ? [0, at(0), at(1), 0]
    : parts.length === 3 ? [0, at(0), at(1), at(2)]
    : [at(0), at(1), at(2), at(3)];
  if (parts.length > 1 && seconds >= 60) return null;
  if (parts.length > 3 && minutes >= 60) return null;
  if (frames >= frameRate) return null;
  const total = ((hours * 60 + minutes) * 60 + seconds) * frameRate + frames;
  return Number.isSafeInteger(total) ? total : null;
}

/**
 * The one command a typed timecode becomes, or null. Typing is the keyboard path of the same
 * edges the grips drag, so an edge reduces through the same clamp: a value past the source or
 * into a neighbour lands on the nearest legal frame rather than being refused, and the row then
 * shows where it landed. Text that is not a timecode, or a value that changes nothing, sends
 * nothing — a write with no change is not an edit.
 */
export function timingEntryCommand(
  clips: readonly TimelineClip[],
  clipId: TimelineClipId,
  field: TimingField,
  text: string,
  frameRate: FrameRate,
  sourceLength: SourceLengthFrames = () => undefined,
  /** A scene open in the Cut ripples its trims (design turn 293d), so the neighbours bound nothing. */
  ripple = false,
): TimelineClipCommand | null {
  const clip = clips.find((candidate) => candidate.id === clipId);
  const frames = timecodeFrames(text, frameRate);
  if (clip === undefined || frames === null) return null;
  switch (field) {
    case "position":
      return frames === clip.startFrame ? null : { kind: "move-to-frame", clipId, startFrame: frames };
    case "in":
      return pictureDragCommand(clips, clipId, "trim-start", frames - clip.startFrame, sourceLength, ripple);
    case "out":
      return pictureDragCommand(clips, clipId, "trim-end", frames - (clip.startFrame + clip.durationFrames), sourceLength, ripple);
    case "duration":
      return pictureDragCommand(clips, clipId, "trim-end", frames - clip.durationFrames, sourceLength, ripple);
  }
}

/** The timeline as it would read after `commands`, or null when the batch would be refused. */
export function previewTimeline(
  timeline: ProductionTimeline,
  commands: readonly TimelineClipCommand[],
  sourceLength?: SourceLengthFrames,
): ProductionTimeline | null {
  if (commands.length === 0) return timeline;
  try {
    return applyTimelineCommands(timeline, commands, sourceLength === undefined ? {} : { sourceLength });
  } catch (error) {
    if (error instanceof TimelineOperationRefused) return null;
    throw error;
  }
}

/** The clip playing at `frame`, or null on empty timeline. */
export function clipAtFrame(clips: readonly TimelineClip[], frame: number): TimelineClip | null {
  return clips.find((clip) => frame >= clip.startFrame && frame < clip.startFrame + clip.durationFrames) ?? null;
}

/**
 * What a clip is called aloud: a text clip by all its words on one line, any other by the name it
 * shows. The chip shows a text clip's first line only (SPEC-065 R-6), so a screen reader that
 * heard just that would never learn the rest of the title (SPEC-065 R-33).
 */
export function clipSpokenName(clip: TimelineClip, shown: string): string {
  return clip.source.kind === "text" ? clip.source.text.replace(/\s*\n\s*/g, " ") : shown;
}

/** How far the track reaches, so the canvas has an end to draw to. */
export function trackEndFrame(clips: readonly TimelineClip[]): number {
  return clips.reduce((end, clip) => Math.max(end, clip.startFrame + clip.durationFrames), 0);
}
