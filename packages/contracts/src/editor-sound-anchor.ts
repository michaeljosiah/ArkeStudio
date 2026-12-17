import { z } from "zod";
import type { TimelineClip, TimelineClipId } from "./timeline.js";

/*
 * A sound that follows its picture (SPEC-043 R-23 – R-27).
 *
 * A dub, an effect or a line is spotted to a moment in a shot: the glass set down, the mouth that
 * opens. The Cut placed it at a frame of the film, so a re-cut that moved the shot left every sound
 * spotted to it where it was, silently, a second early or a scene away. An anchored sound is held
 * to a frame of its picture's own footage instead, and goes where that frame goes.
 *
 * The rules, as the owner agreed them on 17 December 2026:
 * - moving the picture, or a ripple that moves it, carries the sound;
 * - trimming the picture does not move it (turn 294: "a trim does not move them"), and a sound
 *   whose frames are trimmed away stays where it is;
 * - deleting the picture deletes its anchored sounds;
 * - splitting the picture keeps each sound with the half that holds its frame;
 * - a speed or direction change, or another take in the shot, re-anchors the sound where it stands;
 * - nudging the sound itself re-anchors it;
 * - a move that would put an anchored sound on another clip is refused, with the reason.
 */

const clipId = z.string().regex(/^cl_[A-Za-z0-9][A-Za-z0-9_-]*$/) as z.ZodType<TimelineClipId>;
/** As far either side of its picture as a frame clock goes: a pre-lap starts before the shot, a tail after it. */
const frame = z.number().int().min(-10_000_000).max(10_000_000);

/** Where a sound is held: the picture clip, and the frame of its footage, counted as its `sourceInFrames` is, that the sound starts on. */
export const SoundAnchorSchema = z.object({ clipId, atFrame: frame }).strict();
export type SoundAnchor = z.infer<typeof SoundAnchorSchema>;

export const SoundAnchorCommandSchema = z.object({ kind: z.literal("anchor-sound"), clipId, to: clipId.nullable() }).strict();
export type SoundAnchorCommand = z.infer<typeof SoundAnchorCommandSchema>;
export const isSoundAnchorCommand = (value: { kind: string }): value is SoundAnchorCommand => value.kind === "anchor-sound";

type Placed = Pick<TimelineClip, "startFrame" | "durationFrames" | "sourceInFrames" | "reverse">;

/**
 * The film frame a frame of a picture's footage plays at. Backwards, the window plays last first,
 * so its first frame is the window's last; a trim of either end leaves every other frame where it was.
 */
export function anchorFilmFrame(picture: Placed, atFrame: number): number {
  return picture.reverse === true
    ? picture.startFrame + (picture.sourceInFrames + picture.durationFrames - 1 - atFrame)
    : picture.startFrame + (atFrame - picture.sourceInFrames);
}

/** The frame of a picture's footage that plays at a film frame: the inverse of {@link anchorFilmFrame}, beyond the clip's ends as well. */
export function anchorFootageFrame(picture: Placed, filmFrame: number): number {
  return picture.reverse === true
    ? picture.sourceInFrames + picture.durationFrames - 1 - (filmFrame - picture.startFrame)
    : picture.sourceInFrames + (filmFrame - picture.startFrame);
}

/** Why a clip cannot be anchored, or null when it can: a take's or a file's sound on an audio track. */
export function soundAnchorProblem(trackKind: string, clip: Pick<TimelineClip, "source">): string | null {
  if (!["audio", "dialogue", "ambience", "music"].includes(trackKind)) return "Only a sound on an audio track follows a picture";
  // A reviewed performance is placed by its own timing against its shot (SPEC-038 R-19), and keeps it.
  if (clip.source.kind !== "artifact" && clip.source.kind !== "take") return "A reviewed performance keeps its own timing";
  return null;
}

/**
 * Whether an edit gave a picture other footage where it stands: another source, speed or direction.
 * Its sounds stay where they are and are anchored again to what now plays there. Another take in
 * a shot changes the production's choice and not the clip, so its frames, and its sounds, stay put.
 */
export function anchorFootageChanged(before: Pick<TimelineClip, "source" | "speed" | "reverse">, after: Pick<TimelineClip, "source" | "speed" | "reverse">): boolean {
  return before.speed !== after.speed || before.reverse !== after.reverse || JSON.stringify(before.source) !== JSON.stringify(after.source);
}
