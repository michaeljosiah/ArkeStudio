import { z } from "zod";
import type { TimelineClip, TimelineClipId, TimelineTrack } from "./timeline.js";

/*
 * A sound file that comes round again (SPEC-038 R-102 – R-106).
 *
 * A room's tone is recorded for a few seconds and played under a scene of minutes. The Cut drew a
 * clip only as long as its file: a bed of twelve seconds under a scene of four minutes was twenty
 * clips laid end to end by hand, or a file looped outside the Studio and uploaded again, which lost
 * the bed it came from. A loop is one clip: drawn as long as the scene, it plays its file from its
 * in-point to the end, then from the top, for as long as it is drawn.
 *
 * Only a sound file placed on an audio track loops. A take's sound is a stretch of a longer file
 * cut for one shot, and coming round again it would replay the line it was cut for. A gate or a
 * tame is measured from the file once, in its own seconds, and would hold only on the first pass.
 */

const clipId = z.string().regex(/^cl_[A-Za-z0-9][A-Za-z0-9_-]*$/) as z.ZodType<TimelineClipId>;
/** The tracks whose clips are sound. Spelled here rather than read from the timeline, which reads this module. */
const SOUND_TRACK_KINDS: ReadonlySet<string> = new Set(["audio", "dialogue", "ambience", "music"]);

export const ClipLoopCommandSchema = z.object({ kind: z.literal("set-clip-loop"), clipId, loop: z.boolean() }).strict();
export type ClipLoopCommand = z.infer<typeof ClipLoopCommandSchema>;
export const isClipLoopCommand = (value: { kind: string }): value is ClipLoopCommand => value.kind === "set-clip-loop";

/** Why a clip cannot loop, or null when it can: a sound file of its own on an audio track, neither gated nor tamed. */
export function clipLoopProblem(trackKind: string, clip: Pick<TimelineClip, "source" | "soundGate" | "soundTame">): string | null {
  if (!SOUND_TRACK_KINDS.has(trackKind)) return "Only a sound on an audio track loops";
  if (clip.source.kind !== "artifact") return "Only a sound file loops; a take's sound is cut for its shot";
  if (clip.soundGate !== undefined || clip.soundTame !== undefined) return "A gated or tamed sound does not loop";
  return null;
}

/**
 * Turn a clip's loop on or off. Turning it off leaves the clip as long as it was drawn: a clip
 * longer than its file then plays what the file has and is silent for the rest, which is what any
 * clip drawn past its file does, and is named by the Cut's checks rather than cut short here.
 */
export function applyClipLoopCommand(tracks: readonly TimelineTrack[], command: ClipLoopCommand): TimelineTrack[] {
  const track = tracks.find(row => row.clips.some(clip => clip.id === command.clipId)), clip = track?.clips.find(row => row.id === command.clipId);
  if (!track || !clip) throw new Error("Choose a clip on an audio track");
  if (command.loop === (clip.loop === true)) return [...tracks];
  if (command.loop) {
    const problem = clipLoopProblem(track.kind, clip);
    if (problem !== null) throw new Error(problem);
  }
  const { loop: _was, ...rest } = clip;
  const next: TimelineClip = command.loop ? { ...rest, loop: true } : rest;
  return tracks.map(row => row.id !== track.id ? row : { ...row, clips: row.clips.map(value => value.id !== clip.id ? value : next) });
}

/** A loop's position in its file: seconds past the in-point, brought back inside one pass. */
export function loopSourceSec(sec: number, lengthSec: number): number {
  if (!(lengthSec > 0)) return sec;
  const wrapped = sec % lengthSec;
  return wrapped < 0 ? wrapped + lengthSec : wrapped;
}
