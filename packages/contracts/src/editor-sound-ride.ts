import { z } from "zod";
import type { TimelineTrack, TimelineTrackId } from "./timeline.js";

/*
 * A track's level rising or dipping between two moments (SPEC-038 R-80..R-84).
 *
 * The film's first chapter was mixed by a script outside the Studio, and its table's song followed
 * a plan the Cut could not hold: up 10 dB from the last half second of one line, through the
 * waitress, the insert and the montage, back down by the touch, and dipped 3 dB under one line and
 * 5 dB under another, where its sung words were heard over the talk. A clip had one gain and a
 * track one level, and speech-first ducking lowers a sound under every line or under none, so the
 * script drew the envelope itself (`up=DB:RIN:ROUT:PRE:POST`).
 *
 * A ride is that envelope as a record: a stretch of the timeline over which a track plays `db`
 * louder, or quieter, rising from the ride's first frame over `inFrames` and falling back over its
 * last `outFrames`, each a straight line of decibels, as a fader is moved. It is the script's own
 * arithmetic: `db × clip((t - start)/in, 0, 1) × clip((end - t)/out, 0, 1)`. Rides on one track add,
 * so a dip can sit inside a rise, and what they add together is held to what a gain may be.
 *
 * A ride belongs to the track, in frames of the timeline, because what it follows is the film: a
 * montage and a line are moments of the picture, not of the song. It is not ducking: a ride is put
 * where a person decides, and ducking still lowers the track under speech where the track ducks.
 */

const trackId = z.string().regex(/^tr_[A-Za-z0-9][A-Za-z0-9_-]*$/) as z.ZodType<TimelineTrackId>;
/** The tracks whose clips are sound. Spelled here rather than read from the timeline, which reads this module. */
const SOUND_TRACK_KINDS: ReadonlySet<string> = new Set(["audio", "dialogue", "ambience", "music"]);

export const SOUND_RIDE = Object.freeze({
  /** A ride moves its track by at most what a clip's gain may be, and the rides at one moment add to no more than that. */
  minDb: -60, maxDb: 12,
  /** Enough for a feature's score, few enough that a history entry holding a track's rides twice stays a record a person can open. */
  maxRides: 100,
});

export type SoundRideId = `rd_${string}`;
export const SoundRideIdSchema = z.string().regex(/^rd_[A-Za-z0-9][A-Za-z0-9_-]*$/, "expected a rd_<stable-id> id") as z.ZodType<SoundRideId>;

/** Where a ride is and how far it moves the track: what a command asks for and a record holds, less the ride's own id. */
export interface SoundRideShape { startFrame: number; durationFrames: number; db: number; inFrames: number; outFrames: number }
export interface SoundRide extends SoundRideShape { id: SoundRideId }

const wholeFrames = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const rampFrames = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const lengthFrames = z.number().int().min(2).max(Number.MAX_SAFE_INTEGER);
const tenths = (value: number) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6;
const fits = (ride: SoundRideShape) => ride.inFrames + ride.outFrames <= ride.durationFrames;

// Named, not inferred, as a reframe is: a track's props are embedded in every history entry, and the
// engine's declaration build writes an inferred member out in full wherever it is embedded (TS7056).
/** A ride as the record holds it: its level to a tenth of a decibel, never 0, and its two ramps inside its own length. */
export const SoundRideSchema: z.ZodType<SoundRide> = z.object({
  id: SoundRideIdSchema,
  startFrame: wholeFrames,
  durationFrames: lengthFrames,
  db: z.number().finite().min(SOUND_RIDE.minDb).max(SOUND_RIDE.maxDb).refine(tenths, "a ride is given to a tenth of a decibel").refine(value => value !== 0, "a ride of 0 dB is no ride"),
  inFrames: rampFrames,
  outFrames: rampFrames,
}).strict().refine(fits, "a ride rises and falls inside its own length");

/** A track's rides: each id once, in the order they start. */
export const SoundRidesSchema: z.ZodType<SoundRide[]> = z.array(SoundRideSchema).min(1).max(SOUND_RIDE.maxRides).superRefine((rides, ctx) => {
  if (new Set(rides.map(ride => ride.id)).size !== rides.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a track names each ride once" });
  for (let i = 1; i < rides.length; i++) {
    if (rides[i]!.startFrame < rides[i - 1]!.startFrame) { ctx.addIssue({ code: z.ZodIssueCode.custom, message: "a track's rides are in the order they start" }); return; }
  }
});

/**
 * Set one ride on a track, by its id: added where the track has none of that id, replaced where it
 * has. `null`, or a level that comes to 0 dB, takes it away. The whole ride, never a patch: where it
 * starts, how long it is, how far it moves and its two ramps are one envelope.
 */
export const SoundRideCommandSchema = z.object({
  kind: z.literal("sound-ride"),
  trackId,
  rideId: SoundRideIdSchema,
  ride: z.object({ startFrame: wholeFrames, durationFrames: lengthFrames, db: z.number().finite().min(SOUND_RIDE.minDb).max(SOUND_RIDE.maxDb), inFrames: rampFrames, outFrames: rampFrames })
    .strict().nullable(),
}).strict();
export type SoundRideCommand = z.infer<typeof SoundRideCommandSchema>;
export const isSoundRideCommand = (value: { kind: string }): value is SoundRideCommand => value.kind === "sound-ride";

/** A ride as the record holds it: its level to a tenth, and none where that comes to 0 dB. */
export function soundRideWritten(ride: SoundRideShape | null): SoundRideShape | undefined {
  if (ride === null) return undefined;
  const db = Math.round(ride.db * 10) / 10;
  return db === 0 ? undefined : { startFrame: ride.startFrame, durationFrames: ride.durationFrames, db, inFrames: ride.inFrames, outFrames: ride.outFrames };
}

/** In the order they start, and by id where two start together, so the file a person opens reads as the track plays. */
const ordered = (rides: readonly SoundRide[]): SoundRide[] => [...rides].sort((a, b) => a.startFrame - b.startFrame || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** A track with these rides, and no key at all where it has none: a track with no ride writes as it did. */
export function withSoundRides<T extends Pick<TimelineTrack, "rides">>(track: T, rides: readonly SoundRide[]): T {
  const { rides: _was, ...rest } = track;
  return (rides.length > 0 ? { ...rest, rides: ordered(rides) } : rest) as T;
}

const signed = (db: number) => `${db > 0 ? "+" : ""}${db} dB`;

export function describeSoundRideCommand(command: SoundRideCommand): string {
  const ride = soundRideWritten(command.ride);
  return ride === undefined ? "Remove ride" : `Ride ${signed(ride.db)} from frame ${ride.startFrame} for ${ride.durationFrames} frames`;
}

export function applySoundRideCommand(tracks: readonly TimelineTrack[], command: SoundRideCommand): TimelineTrack[] {
  const track = tracks.find(row => row.id === command.trackId);
  if (track === undefined) throw new Error(`track ${command.trackId} is not on the timeline`);
  // A picture's own sound has no level of its own to ride, as it has no gain (SPEC-038 R-39).
  if (!SOUND_TRACK_KINDS.has(track.kind)) throw new Error(`${track.name} is not an audio track and has no level to ride`);
  const rides = track.rides ?? [], held = rides.find(ride => ride.id === command.rideId), asked = soundRideWritten(command.ride);
  if (asked !== undefined && !fits(asked)) {
    throw new Error(`A ride rises and falls inside its own length: ${asked.inFrames} frames up and ${asked.outFrames} down need ${asked.inFrames + asked.outFrames}, and it is ${asked.durationFrames}`);
  }
  if (!Number.isSafeInteger(asked === undefined ? 0 : asked.startFrame + asked.durationFrames)) throw new Error("A ride would leave the frame clock");
  // The ride the track already has, or none where it has none, comes back as the same track and writes no revision.
  if (asked === undefined ? held === undefined
    : held !== undefined && held.startFrame === asked.startFrame && held.durationFrames === asked.durationFrames && held.db === asked.db && held.inFrames === asked.inFrames && held.outFrames === asked.outFrames) return [...tracks];
  if (held === undefined && rides.length >= SOUND_RIDE.maxRides) throw new Error(`${track.name} holds ${SOUND_RIDE.maxRides} rides, the most a track holds`);
  const next = [...rides.filter(ride => ride.id !== command.rideId), ...(asked === undefined ? [] : [{ id: command.rideId, ...asked }])];
  return tracks.map(row => row.id !== track.id ? row : withSoundRides(row, next));
}

/** Rides on a track of any other kind, which a record may not hold; null where there are none. */
export function soundRideStructureProblem(tracks: readonly Pick<TimelineTrack, "kind" | "rides">[]): string | null {
  return tracks.some(track => track.rides !== undefined && !SOUND_TRACK_KINDS.has(track.kind)) ? "Rides belong only to audio tracks" : null;
}

/** One ride on the production clock, in seconds: where it starts and ends, how far it moves, and its two ramps. */
export interface SoundRideWindow { startSec: number; endSec: number; db: number; inSec: number; outSec: number }

/**
 * What a sound's rides add to its level at one moment, in decibels (R-80, R-82): each ride's line
 * up across its ramp in and down across its ramp out, the rides at one moment summed, and the sum
 * held to what a gain may be. The browser calls this, and the export spells the same lines into its
 * graph (R-42); a sound with no rides is 0.
 */
export function soundRideDbAt(item: { rides?: readonly SoundRideWindow[] }, sec: number): number {
  if (item.rides === undefined || item.rides.length === 0) return 0;
  let sum = 0;
  for (const ride of item.rides) {
    if (!(sec > ride.startSec && sec < ride.endSec)) continue;
    sum += ride.db * Math.min(1, (sec - ride.startSec) / ride.inSec) * Math.min(1, (ride.endSec - sec) / ride.outSec);
  }
  return Math.max(SOUND_RIDE.minDb, Math.min(SOUND_RIDE.maxDb, sum));
}

/** The same as a share of the level, a multiplier as a fade's and a gate's are: 1 where nothing rides. */
export function soundRideAt(item: { rides?: readonly SoundRideWindow[] }, sec: number): number {
  const db = soundRideDbAt(item, sec);
  return db === 0 ? 1 : Math.pow(10, db / 20);
}

/**
 * The rides as an FFmpeg expression in the seconds `t` counts, a multiplier: the same lines
 * `soundRideDbAt` draws, summed and held, then turned into a share of the level. Only the rides that
 * reach `within` are written. They are summed as a balanced tree rather than one long chain: a room's
 * piece can carry a dip at each of a bed's loud events, and a chain is an expression as deep as it is
 * long. Null where nothing is left, and the stage it would have gone into is the one it always was.
 */
export function soundRideExpression(rides: readonly SoundRideWindow[] | undefined, within: { startSec: number; endSec: number }): string | null {
  let terms = (rides ?? []).filter(ride => ride.endSec > within.startSec && ride.startSec < within.endSec)
    .map(ride => `(${ride.db})*clip((t-(${ride.startSec}))/${ride.inSec},0,1)*clip(((${ride.endSec})-t)/${ride.outSec},0,1)`);
  if (terms.length === 0) return null;
  while (terms.length > 1) terms = terms.flatMap((value, i) => i % 2 ? [] : [i + 1 < terms.length ? `(${value}+${terms[i + 1]})` : value]);
  return `pow(10,clip(${terms[0]},${SOUND_RIDE.minDb},${SOUND_RIDE.maxDb})/20)`;
}
