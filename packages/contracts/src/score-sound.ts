import { basePictureTrack, framesToSeconds, sceneStretches, type ProductionTimeline, type TimelineClip } from "./timeline.js";
import type { ProductionBundle } from "./client-state.js";
import type { SceneScore } from "./arke-score.js";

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
  setUp?: string;
  title: string;
}

export interface SoundBoardLine {
  key: string;
  speaker: string;
  text: string;
  /** An adaptation's join, not the book's words (`screen-dialogue` v1): drawn with its +. */
  added: boolean;
  shotId: string;
  /** Its place in its shot's span, in seconds from the scene's first frame, until a cue times it. */
  atSec: number;
  endSec: number;
}

export interface SoundBoardLane { speaker: string; lines: SoundBoardLine[] }

export interface SoundBoard {
  startFrame: number;
  endFrame: number;
  sec: number;
  shots: SoundBoardShot[];
  lanes: SoundBoardLane[];
  /** Spoken lines whose shot the cut does not play. */
  unplaced: number;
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
  production: Pick<ProductionBundle, "scenes" | "takes">;
  timeline: Pick<ProductionTimeline, "tracks" | "frameRate">;
  sceneId: string;
  score: Pick<SceneScore, "beats" | "setUpOf">;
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
    shots.push({ clipId: clip.id, atSec, sec: length, title: clip.source.label, ...(clip.source.kind === "take" ? { takeId: clip.source.takeId } : {}),
      ...(first !== undefined ? { shotId: first } : {}), ...(first !== undefined && score.setUpOf.has(first) ? { setUp: score.setUpOf.get(first)! } : {}) });
    shown.forEach((shotId, index) => {
      if (!spans.has(shotId)) spans.set(shotId, { atSec: atSec + length * index / shown.length, endSec: atSec + length * (index + 1) / shown.length });
    });
  }
  const spoken = score.beats.flatMap(beat => beat.lines).filter(line => line.kind === "dialogue" && line.speaker !== undefined);
  // A line is in the cut where any shot that covers its block is: the first of them the cut plays.
  const covering = new Map<string, string[]>();
  for (const shot of input.shots ?? []) for (const cover of shot.covers ?? []) covering.set(cover.blockId, [...(covering.get(cover.blockId) ?? []), shot.id]);
  const playedIn = (line: (typeof spoken)[number]): string | undefined =>
    (line.blockId === undefined ? [] : covering.get(line.blockId) ?? []).find(shotId => spans.has(shotId))
      ?? (line.shotId !== undefined && spans.has(line.shotId) ? line.shotId : undefined);
  const placed = spoken.flatMap(line => { const shotId = playedIn(line); return shotId === undefined ? [] : [{ line, shotId }]; });
  const byShot = new Map<string, typeof placed>();
  for (const entry of placed) byShot.set(entry.shotId, [...(byShot.get(entry.shotId) ?? []), entry]);
  const lanes: SoundBoardLane[] = [];
  for (const entry of placed) {
    const { line, shotId } = entry, span = spans.get(shotId)!, siblings = byShot.get(shotId)!, index = siblings.indexOf(entry), share = (span.endSec - span.atSec) / siblings.length;
    let lane = lanes.find(row => row.speaker === line.speaker);
    if (lane === undefined) lanes.push(lane = { speaker: line.speaker!, lines: [] });
    lane.lines.push({ key: line.key, speaker: line.speaker!, text: line.text, added: line.added, shotId,
      atSec: span.atSec + share * index, endSec: span.atSec + share * (index + 1) });
  }
  return { startFrame: stretch.startFrame, endFrame: stretch.endFrame, sec: sec(stretch.endFrame - stretch.startFrame), shots, lanes, unplaced: spoken.length - placed.length };
}
