import { basePictureTrack, framesToSeconds, sceneStretches, type ProductionTimeline, type TimelineClip } from "./timeline.js";
import { clipSourceInSec } from "./editor-clip-speed.js";
import type { ProductionBundle } from "./client-state.js";
import type { ArtifactSidecar } from "./artifact.js";
import type { SceneScore } from "./arke-score.js";
import type { ScoreSpot } from "./score-record.js";
import { scoreReadings } from "./score-readings.js";

/*
 * The Score's Sound view, its board (design turn 294, step 1 of its build): the scene as it is cut,
 * on its own clock, and the Score's lines on it, before any cue.
 *
 * The board reads the scene's stretch of the one timeline (turn 293) and the Score (turn 291) and
 * writes nothing. Each shot is its picture with its set-up letter, where the cut has it. Each person
 * who speaks has a lane, in the order they first speak, and each of their lines is drawn in the shot
 * that plays it. Where in that shot it is heard is a cue's to say, and cues come with the next step:
 * until then a shot's lines share its span in the script's order, and the view draws them as the
 * design draws what is not settled, outlined. A line whose shot is not in the cut is counted, not
 * drawn.
 *
 * Spots (step 2) are the Score's timed sounds, each kept in its take's own seconds (turn 294 rule 6).
 * Each clip carries its take's clock, so a spot is drawn wherever the scene's cut plays its moment, a
 * trim that took the moment away leaving it outside the cut, kept. A line with a spot is drawn where
 * the spot puts it, solid.
 */

export interface SoundBoardShot {
  clipId: string;
  /** Where the clip starts and how long it plays, in seconds from the scene's first frame. */
  atSec: number;
  sec: number;
  /** The scene shot the clip shows first, and its set-up letter where the Score has one. */
  shotId?: string;
  /** The take a clip plays by its own choice, not the shot's accepted one: its picture is that take's (codex on PR 3699). */
  takeId?: string;
  /** The take the clip plays, and that take's own second at the clip's first frame: how a spot finds its place. */
  clock?: TakeClock;
  setUp?: string;
  title: string;
}

export interface SoundBoardLine {
  key: string;
  /** The script block it is, where it is one: what a line's spot names. */
  blockId?: string;
  speaker: string;
  text: string;
  /** An adaptation's join, not the book's words (`screen-dialogue` v1): drawn with its +. */
  added: boolean;
  /** The scene shot it is drawn in: the one its spot falls in, or the first covering it that the cut plays. */
  shotId?: string;
  /** Seconds from the scene's first frame, from a spot, a placed reading or a rehearsal estimate. */
  atSec: number;
  endSec: number;
  /** A placed recording or a spot times this line. */
  timed: boolean;
  /** A hand spot can draw the line while its audible recording still supplies the words. */
  hasReading?: true;
  cutFrames?: { start: number; end: number };
  /** First word on the Cut for a sound cue tied to this block. */
  cueFrame?: number;
  spotId?: string;
}

/** How long a timed line is drawn where its spot gives no end: about a short line's length. */
const LINE_SEC = 1.5;

/** A take a clip plays forwards, and the take's own second at the clip's first frame and how fast it runs. */
export interface TakeClock { takeId: string; inSec: number; speed: number }

/** A spot on the board: where the cut plays it, or outside the cut, kept, where a trim took its moment away. */
export interface SoundBoardCue {
  spot: ScoreSpot;
  atSec?: number;
  endSec?: number;
  outside: boolean;
}

export interface SoundBoardLane { speaker: string; lines: SoundBoardLine[] }

export interface SoundBoard {
  /** The cut's frames a second: a nudge is one of them. */
  frameRate: number;
  startFrame: number;
  endFrame: number;
  sec: number;
  shots: SoundBoardShot[];
  lanes: SoundBoardLane[];
  /** Spoken lines whose shot the cut does not play. */
  unplaced: number;
  /** Every spot but a line's, placed or outside the cut. */
  cues: SoundBoardCue[];
  /** Spots the cut no longer plays: kept, counted, and sent with no dub (turn 294 rule 6). */
  outside: number;
}

/**
 * The take a base clip plays and the take's own second at its first frame, read as the join checks
 * read it: a shot's clip plays its accepted take from the selection's in-point, a take's clip its
 * take from its own offset, and a set-up cut from a longer pass is that pass, from where the set-up
 * begins in it, so every set-up of one pass keeps one clock. A clip played backwards has none, nor
 * one that plays no made clip: its moments are not a take's in order.
 */
export function clipTakeClock(clip: TimelineClip, production: Pick<ProductionBundle, "takes" | "selections">, frameRate: number): TakeClock | null {
  const source = clip.source;
  if (clip.reverse === true || (source.kind !== "take" && source.kind !== "shot")) return null;
  const take = production.takes.find(row => row.id === (source.kind === "take" ? source.takeId : production.selections[source.shotId]?.acceptedTakeId));
  if (take === undefined || take.kind !== "clip") return null;
  const own = source.kind === "take" ? source.offsetSec ?? 0 : production.selections[source.shotId]?.trimInSec ?? 0;
  return { takeId: take.segment?.passTakeId ?? take.id, inSec: (take.segment?.inSec ?? 0) + own + clipSourceInSec(clip, frameRate), speed: clip.speed ?? 1 };
}

/** Where the cut plays a take's second, and how fast: the first clip of the take whose window holds it. */
export function soundBoardPlace(board: Pick<SoundBoard, "shots">, takeId: string, at: number): { sec: number; speed: number } | undefined {
  for (const shot of board.shots) {
    if (shot.clock?.takeId !== takeId) continue;
    const into = (at - shot.clock.inSec) / shot.clock.speed;
    if (into >= -1e-6 && into < shot.sec) return { sec: shot.atSec + Math.max(0, into), speed: shot.clock.speed };
  }
  return undefined;
}

/** The take's own second a board time plays, on the shot under it: where a spot placed there by hand is kept. */
export function soundBoardTakeAt(board: Pick<SoundBoard, "shots">, atSec: number): { takeId: string; sec: number } | null {
  const shot = board.shots.find(row => atSec >= row.atSec && atSec < row.atSec + row.sec);
  if (shot?.clock === undefined) return null;
  return { takeId: shot.clock.takeId, sec: Math.round((shot.clock.inSec + (atSec - shot.atSec) * shot.clock.speed) * 1000) / 1000 };
}

/**
 * The shots a clip on the base track shows, in order: a shot's own, or every shot a take covers (a
 * board's take placed whole shows each in turn).
 */
function clipShots(clip: TimelineClip, takes: ReadonlyMap<string, { coversShots: readonly string[] }>): string[] {
  const source = clip.source;
  if (source.kind === "shot" || source.kind === "performance") return [source.shotId];
  if (source.kind === "take") return [...(takes.get(source.takeId)?.coversShots ?? [])];
  return [];
}

/** The scene's sound board, or null where the scene has no stretch of the cut to draw it on. */
export function sceneSoundBoard(input: {
  production: ProductionBundle;
  artifacts?: readonly ArtifactSidecar[];
  timeline: Pick<ProductionTimeline, "tracks" | "frameRate">;
  sceneId: string;
  score: Pick<SceneScore, "beats" | "setUpOf">;
  /** The Score's timed sounds, from its record. */
  spots?: readonly ScoreSpot[];
  /**
   * The scene's shots in its order, with the script blocks each covers. The Score gives a line the
   * first shot that covers it; the cut may hold another angle of it instead (codex on PR 3699).
   */
  shots?: readonly { id: string; covers?: readonly { blockId: string }[] }[];
}): SoundBoard | null {
  const { production, timeline, sceneId, score } = input;
  const stretch = sceneStretches(production, timeline).get(sceneId);
  const base = basePictureTrack(timeline);
  if (stretch === undefined || base === null) return null;
  const rate = timeline.frameRate, sec = (frames: number) => framesToSeconds(frames, rate);
  const takes = new Map(production.takes.map(take => [take.id as string, take]));
  const clips = stretch.clipIds.map(id => base.clips.find(clip => clip.id === id)!).filter(Boolean);
  const shots: SoundBoardShot[] = [];
  // Each scene shot's span in the cut: the first clip that shows it. A take that shows several
  // shots shares its span among them, in order, until spotting says where each begins.
  const spans = new Map<string, { atSec: number; endSec: number }>();
  for (const clip of clips) {
    const atSec = sec(clip.startFrame - stretch.startFrame), length = sec(clip.durationFrames), shown = clipShots(clip, takes);
    const first = shown[0];
    const clock = clipTakeClock(clip, production, rate);
    shots.push({ clipId: clip.id, atSec, sec: length, title: clip.source.label, ...(clip.source.kind === "take" ? { takeId: clip.source.takeId } : {}), ...(clock === null ? {} : { clock }),
      ...(first !== undefined ? { shotId: first } : {}), ...(first !== undefined && score.setUpOf.has(first) ? { setUp: score.setUpOf.get(first)! } : {}) });
    shown.forEach((shotId, index) => {
      if (!spans.has(shotId)) spans.set(shotId, { atSec: atSec + length * index / shown.length, endSec: atSec + length * (index + 1) / shown.length });
    });
  }
  const spoken = score.beats.flatMap(beat => beat.lines).filter(line => line.kind === "dialogue" && line.speaker !== undefined);
  const readings = production.timeline?.status === "ready" && production.timeline.timeline === timeline
    ? scoreReadings(production, sceneId, spoken, input.artifacts, input.spots) : null;
  // A line is in the cut where any shot that covers its block is: the first of them the cut plays.
  const covering = new Map<string, string[]>();
  for (const shot of input.shots ?? []) for (const cover of shot.covers ?? []) covering.set(cover.blockId, [...(covering.get(cover.blockId) ?? []), shot.id]);
  const playedIn = (line: (typeof spoken)[number]): string | undefined =>
    (line.blockId === undefined ? [] : covering.get(line.blockId) ?? []).find(shotId => spans.has(shotId))
      ?? (line.shotId !== undefined && spans.has(line.shotId) ? line.shotId : undefined);
  const length = sec(stretch.endFrame - stretch.startFrame);
  const placeSpot = (spot: ScoreSpot): SoundBoardCue => {
    if (spot.followWord) {
      const time = readings?.linked.get(spot.id);
      if (!time) return { spot, outside: true };
      return { spot, atSec: time.atSec, ...(time.endSec !== undefined && { endSec: time.endSec }), outside: false };
    }
    // A room's bed and the scene's "no music" are the scene's, start to end, wherever they were placed.
    if (spot.endSec === undefined && ((spot.lane === "room" && spot.dip !== true) || (spot.lane === "music" && spot.none === true))) return { spot, atSec: 0, endSec: length, outside: false };
    const at = soundBoardPlace({ shots }, spot.takeId, spot.atSec);
    if (at === undefined) return { spot, outside: true };
    // Its end runs on from its start at the start's speed, and stops where the scene does.
    return { spot, atSec: at.sec, ...(spot.endSec === undefined ? {} : { endSec: Math.min(length, at.sec + (spot.endSec - spot.atSec) / at.speed) }), outside: false };
  };
  const lineSpots = new Map((input.spots ?? []).filter(spot => spot.lane === "line" && spot.blockId !== undefined).map(spot => [spot.blockId!, placeSpot(spot)] as const));
  // A line its spot places is drawn there, whatever became of the shot that first covered it (codex on
  // PR 3700). A placed reading times an unspotted line. Untimed lines share their shot's span.
  const shotAt = (at: number) => shots.find(row => at >= row.atSec && at < row.atSec + row.sec)?.shotId;
  // `timed`: the cue that places it; `spot`: its spot, placed or kept outside the cut.
  type Placed = { line: (typeof spoken)[number]; shotId: string | undefined;
    timed?: Pick<SoundBoardCue, "atSec" | "endSec">; spot?: ScoreSpot; cutFrames?: { start: number; end: number } };
  const placed = spoken.flatMap((line): Placed[] => {
    const cue = line.blockId === undefined ? undefined : lineSpots.get(line.blockId);
    if (cue !== undefined && !cue.outside) return [{ line, shotId: shotAt(cue.atSec!) ?? playedIn(line), timed: cue, spot: cue.spot }];
    // A spot belongs to its take, even if that take has left the edit.
    // A recording can replace the estimate without writing a new spot.
    const read = !cue && readings?.byLine.get(line.key);
    if (read) {
      const atSec = read.start - sec(stretch.startFrame), endSec = read.end - sec(stretch.startFrame);
      return [{ line, shotId: shotAt(atSec) ?? playedIn(line), timed: { atSec, endSec }, cutFrames: read.frames }];
    }
    const shotId = playedIn(line);
    return shotId === undefined ? [] : [{ line, shotId, ...(cue === undefined ? {} : { spot: cue.spot }) }];
  });
  const untimed = new Map<string, Placed[]>();
  for (const entry of placed) if (entry.timed === undefined) untimed.set(entry.shotId!, [...(untimed.get(entry.shotId!) ?? []), entry]);
  const lanes: SoundBoardLane[] = [];
  for (const entry of placed) {
    const { line, shotId, timed, spot } = entry;
    let lane = lanes.find(row => row.speaker === line.speaker);
    if (lane === undefined) lanes.push(lane = { speaker: line.speaker!, lines: [] });
    let at: { atSec: number; endSec: number };
    if (timed !== undefined) at = { atSec: timed.atSec!, endSec: timed.endSec ?? Math.min(timed.atSec! + LINE_SEC, length) };
    else {
      const span = spans.get(shotId!)!, siblings = untimed.get(shotId!)!, index = siblings.indexOf(entry), share = (span.endSec - span.atSec) / siblings.length;
      at = { atSec: span.atSec + share * index, endSec: span.atSec + share * (index + 1) };
    }
    const reading = readings?.byLine.get(line.key);
    lane.lines.push({ key: line.key, ...(line.blockId === undefined ? {} : { blockId: line.blockId }), speaker: line.speaker!, text: line.text, added: line.added, ...(shotId === undefined ? {} : { shotId }), ...at,
      ...(reading && { hasReading: true as const }),
      ...(reading?.cueFrame === undefined ? {} : { cueFrame: reading.cueFrame }),
      timed: timed !== undefined, ...(entry.cutFrames && { cutFrames: entry.cutFrames }), ...(spot !== undefined ? { spotId: spot.id } : {}) });
  }
  const cues = (input.spots ?? []).filter(spot => spot.lane !== "line").map(placeSpot);
  // A line's spot outside the cut counts once: as a spot where its line is drawn, as the line where it is not.
  const drawn = new Set(placed.flatMap(entry => entry.line.blockId === undefined ? [] : [entry.line.blockId]));
  const outside = cues.filter(cue => cue.outside).length + [...lineSpots].filter(([blockId, cue]) => cue.outside && drawn.has(blockId)).length;
  return { startFrame: stretch.startFrame, endFrame: stretch.endFrame, frameRate: rate, sec: length, shots, lanes, unplaced: spoken.length - placed.length, cues, outside };
}

/*
 * The board as Arke reads it to spot a scene (get_scene_sound; design turn 294, step 3). Every shot
 * says which take it plays and which of that take's own seconds, since that is the clock a cue is
 * kept on and the clock take_strip, sample_video and transcribe_audio read a take by: what Arke sees
 * or hears at a take's second goes into the cue as it is, and the scene's seconds are only where the
 * board draws it. Seconds are rounded to the millisecond.
 */
export interface SoundBoardRead {
  frameRate: number;
  sec: number;
  shots: Array<{ n: number; clipId: string; shotId?: string; setUp?: string; title: string; atSec: number; endSec: number;
    /** The take and the stretch of its own clock this shot plays; null where it plays no take forwards. */
    take: { takeId: string; fromSec: number; toSec: number; speed?: number } | null }>;
  lines: Array<{ blockId?: string; speaker: string; text: string; added?: true; atSec: number; endSec: number; timed: boolean;
    /** Absolute Cut frames, end exclusive. Millisecond rounding can hide a final frame. */
    cutFrames?: SoundBoardLine["cutFrames"];
    cueFrame?: number;
    /** Its spot, on its take's clock, where one times it. */
    spot?: { id: string; takeId: string; atSec: number; endSec?: number; by: "arke" | "person" } }>;
  cues: Array<ScoreSpot & { sceneAtSec?: number; sceneEndSec?: number; outside?: true }>;
  /** Spoken lines the cut does not play, and spots whose moment it no longer plays. */
  unplaced: number;
  outside: number;
}

export function soundBoardRead(board: SoundBoard, spots: readonly ScoreSpot[] = []): SoundBoardRead {
  const ms = (sec: number) => Math.round(sec * 1000) / 1000;
  const byId = new Map(spots.map(spot => [spot.id, spot]));
  return {
    frameRate: board.frameRate,
    sec: ms(board.sec),
    shots: board.shots.map((shot, index) => ({ n: index + 1, clipId: shot.clipId, ...(shot.shotId === undefined ? {} : { shotId: shot.shotId }),
      ...(shot.setUp === undefined ? {} : { setUp: shot.setUp }), title: shot.title, atSec: ms(shot.atSec), endSec: ms(shot.atSec + shot.sec),
      take: shot.clock === undefined ? null : { takeId: shot.clock.takeId, fromSec: ms(shot.clock.inSec), toSec: ms(shot.clock.inSec + shot.sec * shot.clock.speed),
        ...(shot.clock.speed === 1 ? {} : { speed: shot.clock.speed }) } })),
    lines: board.lanes.flatMap(lane => lane.lines).sort((a, b) => a.atSec - b.atSec).map(line => {
      const spot = line.spotId === undefined ? undefined : byId.get(line.spotId);
      return { ...(line.blockId === undefined ? {} : { blockId: line.blockId }), speaker: line.speaker, text: line.text, ...(line.added ? { added: true as const } : {}),
        atSec: ms(line.atSec), endSec: ms(line.endSec), timed: line.timed,
        ...(line.cutFrames && { cutFrames: line.cutFrames }),
        ...(line.cueFrame === undefined ? {} : { cueFrame: line.cueFrame }),
        ...(spot === undefined ? {} : { spot: { id: spot.id, takeId: spot.takeId, atSec: spot.atSec, ...(spot.endSec === undefined ? {} : { endSec: spot.endSec }), by: spot.by } }) };
    }),
    cues: board.cues.map(cue => ({ ...cue.spot, ...(cue.outside ? { outside: true as const } : { sceneAtSec: ms(cue.atSec!), ...(cue.endSec === undefined ? {} : { sceneEndSec: ms(cue.endSec) }) }) })),
    unplaced: board.unplaced,
    outside: board.outside,
  };
}
