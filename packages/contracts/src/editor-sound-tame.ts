import { z } from "zod";
import { SOUND_RIDE, type SoundRideWindow } from "./editor-sound-ride.js";
import type { TimelineClip, TimelineClipId, TimelineTrack } from "./timeline.js";

/*
 * A room that tames its own loud events (SPEC-038 R-85..R-87).
 *
 * A made bed of a place carries events of its own at moments that belong to nothing in the
 * picture. The film's kitchen was a near-silent hum with three clunks 10 dB and more above it, and
 * a night gate had a clatter 10 dB up that landed on a goodnight, where a recogniser lost the line.
 * The script that laid those rooms pulled any quarter second more than 4 dB above the room's median
 * back down to that, a quarter second either side as well, so the room kept its texture and lost
 * the events (`rest_cut.py tame()`).
 *
 * Here that is measured once, as a gate is (D21): the sound's level a quarter second at a time, the
 * steps that stand over its median, and the dips that bring them down, kept on the clip in seconds
 * of its source. Playing them is a ride's arithmetic (R-82): each dip is a stretch the clip plays
 * that many decibels down, rising into it over a step and out of it over a step. So the Viewer and
 * the export read the one function rides read, and replaying a record measures nothing.
 */

const clipId = z.string().regex(/^cl_[A-Za-z0-9][A-Za-z0-9_-]*$/) as z.ZodType<TimelineClipId>;
/** The tracks whose clips are sound. Spelled here rather than read from the timeline, which reads this module. */
const SOUND_TRACK_KINDS: ReadonlySet<string> = new Set(["audio", "dialogue", "ambience", "music"]);

export const SOUND_TAME = Object.freeze({
  /** The sound is measured in steps this long: the script's quarter second. */
  stepSec: 0.25,
  /** A step standing more than this over the sound's median is pulled down to it. */
  overDb: 4,
  /**
   * Read at the film's own rate: a clunk's or a clatter's edge is where its level is, and the 16 kHz
   * a gate reads a voice at leaves out the top of it.
   */
  rate: 48_000,
  /** As many dips as a clip holds. A sound that needs more is not a room with events in it, and is refused in words. */
  maxDips: 400,
  /** A sound is tamed from at most this much of its file, as a gate is. */
  maxSourceSec: 600,
});

/** What was measured: the level the sound was pulled down to, and each dip as [from, to, dB] in seconds of its source file. */
export interface SoundTame { thresholdDb: number; dips: Array<[number, number, number]> }

const second = z.number().finite().min(-SOUND_TAME.stepSec).max(86_400 + SOUND_TAME.stepSec);
// Named, not inferred: a clip is embedded in every history entry and request (TS7056).
export const SoundTameSchema: z.ZodType<SoundTame> = z.object({
  /** The sound's median plus `overDb`, as it was measured. What plays is `dips`; this is for whoever reads the record. */
  thresholdDb: z.number().finite().min(-120).max(0),
  /** Where the sound is pulled down, in order: a dip ramps in over a step from its first second, and out over a step to its last. */
  dips: z.array(z.tuple([second, second, z.number().finite().min(SOUND_RIDE.minDb).lt(0)])).max(SOUND_TAME.maxDips),
}).strict().superRefine((tame, ctx) => {
  let from = -Infinity;
  for (const [start, end] of tame.dips) {
    if (start < from || end - start < 2 * SOUND_TAME.stepSec - 1e-6) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "A tame's dips are in order, and each ramps in and out over a step" }); return; }
    from = start;
  }
});

/** On, with what was measured; or off. On without a measurement is how it is asked for: the coordinator measures it (R-86). */
export const SoundTameCommandSchema = z.object({ kind: z.literal("sound-tame"), clipId, on: z.boolean(), tame: SoundTameSchema.optional() }).strict();
export type SoundTameCommand = z.infer<typeof SoundTameCommandSchema>;
export const isSoundTameCommand = (value: { kind: string }): value is SoundTameCommand => value.kind === "sound-tame";

/** Why a clip cannot be tamed, or null when it can: a take's or a file's own sound on an audio track, as a gate is. */
export function soundTameProblem(trackKind: string, clip: Pick<TimelineClip, "source">): string | null {
  if (!SOUND_TRACK_KINDS.has(trackKind)) return "Choose a clip on an audio track";
  // A reviewed performance is one voice recorded clean: no room, so no event in a room to tame.
  if (clip.source.kind !== "artifact" && clip.source.kind !== "take") return "Taming is for a take's or a file's own sound";
  return null;
}

const sameTame = (a: SoundTame, b: SoundTame) => a.thresholdDb === b.thresholdDb && a.dips.length === b.dips.length &&
  a.dips.every((dip, i) => dip[0] === b.dips[i]![0] && dip[1] === b.dips[i]![1] && dip[2] === b.dips[i]![2]);

export function applySoundTameCommand(tracks: readonly TimelineTrack[], command: SoundTameCommand): TimelineTrack[] {
  const track = tracks.find(row => row.clips.some(clip => clip.id === command.clipId)), clip = track?.clips.find(row => row.id === command.clipId);
  const problem = !track || !clip ? "Choose a clip on an audio track" : soundTameProblem(track.kind, clip);
  if (!track || !clip || problem !== null) throw new Error(problem ?? "Choose a clip on an audio track");
  if (command.on && command.tame === undefined) throw new Error("A tame is measured from the clip's sound before it is set");
  // As a gate: its dips are the file's own seconds, and would hold only on a loop's first pass (SPEC-038 R-103).
  if (command.on && clip.loop === true) throw new Error("A looped sound is not tamed");
  const { soundTame: was, ...rest } = clip;
  if (!command.on) return was === undefined ? [...tracks] : tracks.map(row => row.id !== track.id ? row : { ...row, clips: row.clips.map(value => value.id !== clip.id ? value : rest) });
  // Measured again from the same sound, it is the tame it was, and writes no revision.
  if (was !== undefined && sameTame(was, command.tame!)) return [...tracks];
  return tracks.map(row => row.id !== track.id ? row : { ...row, clips: row.clips.map(value => value.id !== clip.id ? value : { ...rest, soundTame: command.tame! }) });
}

const milli = (value: number) => Math.round(value * 1000) / 1000;
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * Where a sound's loud events are pulled down, from its level in dBFS one step at a time, the first
 * step starting at `startSec` of its file (R-86). The script's own rule, in its own order: each step
 * more than `overDb` over the median is brought down to that, the step either side by at least as
 * much, and the level drawn in a straight line of decibels from the middle of one step to the middle
 * of the next. That line is kept as dips: a run of steps brought down by one figure is one dip, full
 * from its first step's middle to its last's and back to nothing a step either side, and dips that
 * meet add, so two of different depths draw the line between them. At either end of what was
 * measured the level is held, as the script held it, rather than drawn up from nothing.
 * Pure, so the coordinator's measurement from decoded samples is this one and no other.
 */
export function soundTameFromLevels(levels: ArrayLike<number>, stretch: { startSec: number; endSec: number }, stepSec: number = SOUND_TAME.stepSec): SoundTame {
  const steps = levels.length;
  const sorted = Float64Array.from(levels).sort();
  // The median as the script's numpy took it: the middle step, or the mean of the two middle steps.
  const median = steps === 0 ? -120 : steps % 2 ? sorted[(steps - 1) / 2]! : (sorted[steps / 2 - 1]! + sorted[steps / 2]!) / 2;
  const threshold = median + SOUND_TAME.overDb, thresholdDb = Math.max(-120, Math.min(0, tenth(threshold)));
  // Fewer than three steps is too little to tell a room from an event in it, and the script left such a sound as it was.
  if (steps < 3) return { thresholdDb, dips: [] };
  const down = Array.from(levels, level => Math.min(0, threshold - level));
  const spread = down.map((value, i) => Math.min(i > 0 ? down[i - 1]! : 0, value, i + 1 < steps ? down[i + 1]! : 0));
  const dips: Array<[number, number, number]> = [];
  for (let i = 0; i < steps;) {
    const depth = Math.max(SOUND_RIDE.minDb, tenth(spread[i]!));
    if (!(depth < 0)) { i++; continue; }
    let last = i;
    while (last + 1 < steps && Math.max(SOUND_RIDE.minDb, tenth(spread[last + 1]!)) === depth) last++;
    const middle = (step: number) => stretch.startSec + (step + 0.5) * stepSec;
    // Held at the ends: full from the stretch's first second where the first step is down, and to its last where the last is.
    const from = i === 0 ? stretch.startSec - stepSec : middle(i) - stepSec, to = last === steps - 1 ? stretch.endSec + stepSec : middle(last) + stepSec;
    dips.push([milli(from), milli(to), depth]);
    i = last + 1;
  }
  if (dips.length > SOUND_TAME.maxDips) throw new Error(`This sound is pulled down in ${dips.length} places, more than the ${SOUND_TAME.maxDips} a clip holds: it is not a room with events in it`);
  return { thresholdDb, dips };
}

/** The dips that reach a stretch of the source, in seconds of the file: what a piece of a tamed room can hear. */
export function soundTameWithin(tame: SoundTame, fromSec: number, toSec: number): SoundTame {
  return { thresholdDb: tame.thresholdDb, dips: tame.dips.filter(([start, end]) => end > fromSec && start < toSec) };
}

/**
 * A clip's dips as rides on the production clock (R-82): those the item can hear, moved from seconds
 * of the source to seconds of the film, each ramping over a step. `startSec` is where the item starts
 * on the film and `sourceInSec` where it starts in its file.
 */
export function soundTameWindows(clip: Pick<TimelineClip, "soundTame">, item: { startSec: number; endSec: number; sourceInSec: number }): SoundRideWindow[] {
  if (clip.soundTame === undefined) return [];
  const shift = item.startSec - item.sourceInSec, step = SOUND_TAME.stepSec;
  return clip.soundTame.dips.map(([from, to, db]) => ({ startSec: milli(from + shift), endSec: milli(to + shift), db, inSec: step, outSec: step }))
    .filter(window => window.endSec > item.startSec && window.startSec < item.endSec);
}

/** The same dips as rides in seconds of the file, for a measurement that reads the file itself. */
export function soundTameFileWindows(tame: SoundTame): SoundRideWindow[] {
  const step = SOUND_TAME.stepSec;
  return tame.dips.map(([startSec, endSec, db]) => ({ startSec, endSec, db, inSec: step, outSec: step }));
}
