import { ROOM, roomCuts, roomFrames, roomPieceBound, roomPieces, roomSourceWindow, type LayRoomCommand, type RoomPiece } from "./editor-room.js";
import { AUDIO_TRACK_KINDS, effectiveAudioRole, type ProductionTimeline, type TimelineClip } from "./timeline.js";

/**
 * A room laid where the cut already plays its beds (SPEC-038 R-92).
 *
 * One place comes back within a scene: in the film's chapter 2 the gate opened the scene and came
 * back twice, and the hall came in three times between the kitchen and the gate. `lay-room` lays
 * one stretch of the timeline, and each laying cut its pieces from the same beds afresh, so the
 * second stretch of a place replayed what the first had laid and the cut checks said the room was
 * used twice. The chapter was laid outside the Studio: each bed split by hand into windows no two
 * stretches shared, and seeds picked that laid no piece twice. Nothing said when a room was longer
 * than its beds either: the kitchen's 238 s needed about 265 s of bed and had 53.
 *
 * Here is that arithmetic, pure, from fields a command already has (each bed's stretch and the
 * seed), so a measured room still replays to the room it showed (R-63) and an older build reads it.
 */

/** Two uses of one sound sharing this much of it are the same moment heard twice: the cut checks' repeat, and a room's. */
export const SOUND_REPEAT_SEC = 1;

/** Seeds tried, one after another, for one that lays no piece twice. Each try is the layout, a few milliseconds at most. */
const SEED_TRIES = 64;

/** A stretch of a sound file the cut plays, in frames of the film on the file's own clock. */
export interface RoomBedStretch { from: number; to: number }

/**
 * What the cut already plays of each sound file as a room (R-92), in frames of the film on the
 * file's own clock, by artifact id: every clip in the Ambience role cut from it, from its in-point
 * for as long as it sounds, which is no further than its file runs. This is the room check's own
 * reading of a room's stretches (design turn 288d), so a room cut from what it leaves is one the
 * check passes. Every audio track is read, muted and soloed alike, where the check reads only what
 * plays now: a room cut from a stretch that only a muted track holds is heard twice the moment
 * that track is.
 */
export function roomBedsPlayed(timeline: Pick<ProductionTimeline, "tracks">, lengthOf?: (clip: TimelineClip) => number | undefined): Map<string, RoomBedStretch[]> {
  const played = new Map<string, RoomBedStretch[]>();
  for (const track of timeline.tracks) {
    if (!AUDIO_TRACK_KINDS.has(track.kind)) continue;
    for (const clip of track.clips) {
      if (clip.source.kind !== "artifact" || effectiveAudioRole(track, clip) !== "ambience") continue;
      const id = clip.source.artifactId;
      if (clip.loop === true) {
        // A loop that comes round hears its file's top as well, up to where it stops (SPEC-038 R-104).
        const { loop: _loop, ...once } = clip, total = lengthOf?.(once);
        if (total !== undefined && total > 0) {
          const from = clip.sourceInFrames % total, end = from + clip.durationFrames;
          const heard = end <= total ? [{ from, to: end }] : end - total >= from ? [{ from: 0, to: total }] : [{ from, to: total }, { from: 0, to: end - total }];
          played.set(id, [...(played.get(id) ?? []), ...heard]);
          continue;
        }
      }
      const total = lengthOf?.(clip), frames = total === undefined ? clip.durationFrames : Math.min(clip.durationFrames, Math.max(0, total - clip.sourceInFrames));
      if (frames <= 0) continue;
      played.set(id, [...(played.get(id) ?? []), { from: clip.sourceInFrames, to: clip.sourceInFrames + frames }]);
    }
  }
  return played;
}

/**
 * What the cut leaves unheard of the stretch a bed is cut from (R-92): the stretch less every part
 * of it the cut already plays, in seconds of the file and in order. An edge that what plays sets is
 * kept to the millisecond on the side away from it, as a measured bed's end is, so nothing cut from
 * an unheard part reaches back into the part beside it.
 */
export function roomBedUnheard(stretch: { inSec: number; outSec: number }, played: readonly RoomBedStretch[], frameRate: number): Array<{ inSec: number; outSec: number }> {
  const parts: Array<{ inSec: number; outSec: number }> = [];
  let at = stretch.inSec;
  for (const range of [...played].sort((a, b) => a.from - b.from)) {
    const from = range.from / frameRate, to = range.to / frameRate;
    if (from >= stretch.outSec) break;
    if (to <= at) continue;
    const end = Math.floor(from * 1000 + 1e-6) / 1000;
    if (end > at) parts.push({ inSec: at, outSec: end });
    at = Math.max(at, Math.ceil(to * 1000 - 1e-6) / 1000);
  }
  if (stretch.outSec > at) parts.push({ inSec: at, outSec: stretch.outSec });
  return parts;
}

/**
 * The stretch to cut a bed into pieces from, where the cut already plays some of it (R-92): its
 * longest unheard part, the earliest of equals, where that holds a piece. Null leaves the bed as it
 * was given: nothing of it plays, or no unheard part of it is long enough for a piece, and a room
 * still has to be laid. Only ever inside the stretch given, never past it.
 */
export function roomBedNarrowed(stretch: { inSec: number; outSec: number }, played: readonly RoomBedStretch[], frameRate: number): { inSec: number; outSec: number } | null {
  const longest = roomBedUnheard(stretch, played, frameRate)
    .reduce<{ inSec: number; outSec: number } | null>((best, part) => best === null || part.outSec - part.inSec > best.outSec - best.inSec ? part : best, null);
  if (longest === null || longest.outSec - longest.inSec < ROOM.pieceMinSec) return null;
  return longest.inSec === stretch.inSec && longest.outSec === stretch.outSec ? null : longest;
}

/**
 * How many of a room's pieces replay what was heard (R-92), its own pieces or the cut's: counted by
 * the room check's own rule, each bed's stretches in the order they start and each held against all
 * that started before it, a repeat where it shares a second or more. What the cut played twice
 * before the room came is not the room's, and is taken off. `played` is by the room's bed, in order.
 */
export function roomRepeats(pieces: readonly RoomPiece[], played: ReadonlyArray<readonly RoomBedStretch[]>, frameRate: number): number {
  const least = SOUND_REPEAT_SEC * frameRate;
  const again = (ranges: readonly RoomBedStretch[]) => {
    let reach = Number.NEGATIVE_INFINITY, count = 0;
    for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
      if (Math.min(reach, range.to) - range.from >= least) count++;
      reach = Math.max(reach, range.to);
    }
    return count;
  };
  let count = 0;
  for (const source of new Set(pieces.map(piece => piece.source))) {
    const before = played[source] ?? [];
    const laid = pieces.filter(piece => piece.source === source).map(piece => ({ from: piece.sourceInFrames, to: piece.sourceInFrames + piece.durationFrames }));
    count += again([...before, ...laid]) - again(before);
  }
  return count;
}

/**
 * A seed under which a room lays no piece twice (R-92): from `from`, up to `tries` seeds one after
 * another, the first that repeats nothing, or else the one that repeats least, the first of equals.
 * A room this cannot lay, too short or of more pieces than one command takes, is not searched: the
 * laying refuses it in words, and the seed it is handed back is `from`.
 */
export function settleRoomSeed(input: { sources: ReadonlyArray<{ inSec: number; outSec: number }>; played: ReadonlyArray<readonly RoomBedStretch[]>; durationFrames: number;
  frameRate: number; layers: 1 | 2; from: number; tries?: number }): number {
  const { sources, played, durationFrames, frameRate, layers } = input;
  if (durationFrames < roomFrames(frameRate).least || roomPieceBound(durationFrames, frameRate, layers) > ROOM.maxPieces) return input.from;
  let best = { seed: input.from, repeats: Number.POSITIVE_INFINITY };
  for (let tried = 0; tried < (input.tries ?? SEED_TRIES); tried++) {
    // Seeds are whole numbers to 0x7fffffff: past it, the next one is 0.
    const seed = (input.from + tried) % 0x80000000;
    const repeats = roomRepeats(roomPieces({ sources, durationFrames, frameRate, layers, seed }), played, frameRate);
    if (repeats === 0) return seed;
    if (repeats < best.repeats) best = { seed, repeats };
  }
  return best.seed;
}

/** What a measured room asks of its beds, where it will repeat (R-92). */
export interface RoomShortfall {
  /**
   * The seconds of bed it needs to lay no piece twice: a cut of its beds for every piece it lays,
   * each taking the bed one cut of these beds takes. A piece shares a whole join with the next one
   * laid and half a join with the next one cut, so about 1.1 s of bed goes to each second of a
   * layer, and more where each bed's lead and its end too short for a piece are a larger share.
   */
  needSec: number;
  /** The seconds of the stretches it is cut from that the cut does not already play. */
  unheardSec: number;
  /** How many of its pieces replay what was heard, its own or the cut's. */
  repeats: number;
}

/**
 * What a measured room laid into this cut needs of its beds, or null where it lays nothing twice
 * (R-92). Read from the command as it was measured and the cut as it stood before it, so the card
 * that asks for the room and the entry that records it say the same, and Accept decodes nothing.
 * A room that is not measured, or that the laying refuses, says nothing here: its refusal does.
 */
export function roomShortfall(timeline: Pick<ProductionTimeline, "tracks" | "frameRate">, command: LayRoomCommand, lengthOf?: (clip: TimelineClip) => number | undefined): RoomShortfall | null {
  const fps = timeline.frameRate, layers = command.trackIds.length === 4 ? 2 : 1;
  if (command.seed === undefined || command.durationFrames < roomFrames(fps).least || roomPieceBound(command.durationFrames, fps, layers) > ROOM.maxPieces) return null;
  const windows: Array<{ inSec: number; outSec: number }> = [];
  for (const source of command.sources) {
    if (source.outSec === undefined) return null;
    const window = roomSourceWindow(source, source.outSec);
    if (!window.ok) return null;
    windows.push(window);
  }
  const heard = roomBedsPlayed(timeline, lengthOf), played = command.sources.map(source => heard.get(source.artifactId) ?? []);
  const pieces = roomPieces({ sources: windows, durationFrames: command.durationFrames, frameRate: fps, layers, seed: command.seed });
  const repeats = roomRepeats(pieces, played, fps);
  if (repeats === 0) return null;
  // Counted from the very cuts it lays, not from a rule of thumb: with nothing played, a piece comes round exactly when it lays
  // more pieces than its beds hold cuts, which is exactly when it needs more bed than it has.
  const cuts = roomCuts({ sources: windows, frameRate: fps, seed: command.seed }).length, bedSec = windows.reduce((sum, window) => sum + window.outSec - window.inSec, 0);
  const unheardSec = windows.reduce((sum, window, index) => sum + roomBedUnheard(window, played[index]!, fps).reduce((total, part) => total + part.outSec - part.inSec, 0), 0);
  return { needSec: pieces.length * bedSec / cuts, unheardSec, repeats };
}

/**
 * The line the card and the entry give a room that will repeat (R-92): where it starts, the bed it
 * needs and the bed it has unheard, in whole seconds, the need rounded up and what it has down.
 * Said, never refused: a room that comes round is a room, and the person decides whether to make
 * more of the place's sound.
 */
export function describeRoomShortfall(shortfall: RoomShortfall, startFrame: number, frameRate: number): string {
  const at = Math.floor(startFrame / frameRate);
  return `Room at ${Math.floor(at / 60)}:${String(at % 60).padStart(2, "0")} repeats: needs ${Math.ceil(shortfall.needSec - 1e-9)} s of bed, has ${Math.floor(shortfall.unheardSec + 1e-9)} s unheard`;
}
