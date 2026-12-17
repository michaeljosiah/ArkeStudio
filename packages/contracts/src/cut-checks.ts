import type { ArtifactSidecar } from "./artifact.js";
import type { ProductionBundle } from "./client-state.js";
import { SOUND_REPEAT_SEC } from "./editor-room-beds.js";
import { currentJoinVerdict, cutJoins } from "./join-verdicts.js";
import { audibleTracks } from "./render-plan.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import type { Shot } from "./scene.js";
import { sceneSetUps } from "./arke-score.js";
import { sceneUnderLook } from "./production-look.js";
import { comparedWords, cutToASong } from "./set-up.js";
import {
  AUDIO_TRACK_KINDS, basePictureTrack, effectiveAudioRole, orderedTrackClips, sourceLengthFramesFor,
  type ProductionTimeline, type TimelineClip,
} from "./timeline.js";

/**
 * What is read of a cut before anyone is shown it (design turns 287 and 288d): the third of the
 * director's lists, after the shot's and the take's. Gold on Gold's scene was cut outside the
 * Studio and shown with three lines playing over other shots while their own shots' mouths moved
 * in silence, a six-second crowd looped under two minutes of it so the same laugh came round, and
 * two shots of one man from one camera position back to back that read as a zoom. The owner found
 * each by watching. Each is in the cut's own record, so each is read here.
 *
 * Only what the saved timeline and the scene say is here: nothing is decoded. What needs the
 * film's sound and picture (the words heard in each shot, the lips under a laid line, the room's
 * level from shot to shot) is the measured pass over an export. An item with nothing to read is
 * left out, never passed, as the shot's list leaves its own out.
 *
 * Joins is the one looked item (issue 3451). What two clips look like either side of a join is
 * Arke's to see, on a page of joins; what is read here is the record of that look, and whether
 * it is still of the join as the cut has it.
 */
export const CUT_CHECKS = ["lines", "room", "set-ups", "joins"] as const;
export type CutCheckId = typeof CUT_CHECKS[number];

export const CUT_CHECK_NAMES: Readonly<Record<CutCheckId, string>> = { lines: "Lines", room: "Room tone", "set-ups": "Set-ups", joins: "Joins" };

export interface CutCheck {
  id: CutCheckId;
  result: "pass" | "fix";
  says: string;
  /** The clips a fix is about, the first to look at first. */
  clipIds?: readonly string[];
}

export interface CutChecksInput {
  production: ProductionBundle;
  timeline: ProductionTimeline;
  /** The shelf: a file placed in the cut is tied to a shot only by its links, and bounded by its length. */
  artifacts?: ReadonlyArray<Pick<ArtifactSidecar, "id" | "links"> & { mediaInfo?: { durationSec: number } }>;
}

/** A line may sit this far outside its own shot's picture in a film cut straight before it is one that has slipped. */
const STRAIGHT_CUT_SLACK_SEC = .5;
/** A hole in a room shorter than this is a join between two pieces of it, not a silence. */
const SHORTEST_GAP_SEC = .25;
/** Two uses of one sound sharing this much of it are the same moment heard twice. A room is laid to the same (SPEC-038 R-92). */
const REPEAT_SEC = SOUND_REPEAT_SEC;

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const short = (text: string, most = 28) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);
const more = (count: number) => (count > 1 ? ` · ${count - 1} more` : "");

/** The cut's checks, or none when the cut cannot be read (a flow that will not order, a record half written). */
export function cutChecks(input: CutChecksInput): CutCheck[] {
  try {
    const joins = joinsCheck(input);
    return joins === null ? read(input) : [...read(input), joins];
  } catch { return []; }
}

/*
 * Joins. Where one made clip ends and the next begins, the two were made apart, and neither's
 * record says the place, a person's hair or what a hand holds is the same on both sides: a film's
 * third chapter was shown with people or props jumping at nine of its sixteen joins, and each of
 * its clips had passed alone. A join is looked at, so what is read is whether it was: a verdict
 * filed for these two clips, their takes and the frames either side. One with none is to fix as
 * one that does not hold is, since nobody has seen it. It is read apart from the story's shots:
 * a cut of boards placed whole has no one shot under a clip, and its joins are the most it has.
 */
function joinsCheck({ production, timeline }: CutChecksInput): CutCheck | null {
  const joins = cutJoins(production, timeline);
  if (joins.length === 0) return null;
  const verdicts = joins.map((join) => currentJoinVerdict(production, join)?.verdict);
  const unseen = verdicts.filter((verdict) => verdict === undefined).length, failing = verdicts.filter((verdict) => verdict === "does-not-hold").length;
  if (unseen + failing > 0) {
    return { id: "joins", result: "fix",
      says: [unseen > 0 ? `${unseen} of ${joins.length} not looked at` : null, failing > 0 ? `${failing} ${failing === 1 ? "does" : "do"} not hold` : null].filter((part) => part !== null).join(" · "),
      // The clip each join leads into: the playhead at its first frame is on the join.
      clipIds: joins.filter((_, i) => verdicts[i] === undefined || verdicts[i] === "does-not-hold").map((join) => join.after.clipId) };
  }
  const deliberate = verdicts.filter((verdict) => verdict === "deliberate").length, holding = joins.length - deliberate;
  return { id: "joins", result: "pass",
    says: [holding > 0 ? `${holding} ${holding === 1 ? "holds" : "hold"}` : null, deliberate > 0 ? `${deliberate} deliberate` : null].filter((part) => part !== null).join(" · ") };
}

/** What the checks read of a cut: its story's shots, its base Picture clips and the shots each shows, and where each plays from. Null with nothing to read. */
function readingOf({ production, timeline, artifacts = [] }: CutChecksInput) {
  const rate = timeline.frameRate, base = basePictureTrack(timeline);
  // A muted Picture track renders black: there is no picture on screen to hold a line or a cut to.
  if (base === null || base.muted) return null;
  const story = new Map<string, { scene: SceneRecord; shot: Shot; at: number }>();
  for (const scene of production.scenes) {
    let shots: Shot[];
    try { shots = orderedShots(scene); } catch { continue; }
    shots.forEach((shot, at) => story.set(shot.id, { scene, shot, at }));
  }
  const takes = new Map(production.takes.map((take) => [take.id as string, take]));
  /** The story shots a clip's source is of: its own, its take's, or the ones a shelf file is linked to. */
  const shotsOf = (clip: TimelineClip): string[] => {
    const source = clip.source;
    if (source.kind === "shot" || source.kind === "performance") return story.has(source.shotId) ? [source.shotId] : [];
    if (source.kind === "take") return (takes.get(source.takeId)?.coversShots ?? []).filter((id) => story.has(id));
    if (source.kind === "artifact") return (artifacts.find((artifact) => artifact.id === source.artifactId)?.links ?? []).filter((id) => story.has(id));
    return [];
  };
  const inStory = (a: string, b: string) => story.get(a)!.scene.number - story.get(b)!.scene.number || story.get(a)!.at - story.get(b)!.at;
  const lengthOf = sourceLengthFramesFor(production, artifacts);
  const picture = orderedTrackClips(base).map((clip) => {
    const shots = shotsOf(clip), ordered = [...shots].sort(inStory);
    /*
     * A take placed whole shows its shots one after another with no cut between them: it comes in
     * on one and goes out on another, which is what a join to the clips either side is between. Which
     * is known only where the clip plays that end of the take as made: trimmed into, played at
     * another speed, or of a take whose length is unmeasured, an end is unknown and its join is left
     * unjudged; played backwards, it comes in on its last and goes out on its first (codex on PR 3691).
     */
    let first = ordered[0] ?? null, last = ordered.at(-1) ?? null;
    if (ordered.length > 1) {
      const total = lengthOf(clip), speed = clip.speed ?? 1;
      const headCut = clip.sourceInFrames > 0 || (clip.source.kind === "take" && (clip.source.offsetSec ?? 0) > 0);
      const tailCut = total === undefined || clip.sourceInFrames + clip.durationFrames < total - 1;
      if (speed !== 1 || headCut) first = null;
      if (speed !== 1 || tailCut) last = null;
      if (clip.reverse === true) [first, last] = [last, first];
    }
    return { clip, start: clip.startFrame, end: clip.startFrame + clip.durationFrames, shotId: shots.length === 1 ? shots[0]! : null, first, last };
  });
  // A cut with no story shot under it (a music video of placed clips, a reel of files) has no shots to hold anything to.
  if (!picture.some((entry) => entry.shotId !== null || entry.first !== null)) return null;
  /**
   * What a clip plays, on its file's own clock, as the render resolves it: the pass a segment is a
   * range of, and where in it the clip starts once the segment's in-point, a placed take's offset
   * or a shot's chosen trim, and the clip's own are added. Two clips are the same sound, or one
   * stretch of picture played on, only when they agree here; by take id and clip in-point alone,
   * two halves of one take read as a repeat and two segments replaying one stretch of a pass did not.
   */
  const sourceAt = (clip: TimelineClip): { key: string; fromSec: number } | null => {
    const source = clip.source;
    if (source.kind === "artifact") return { key: `artifact:${source.artifactId}`, fromSec: clip.sourceInFrames / rate };
    if (source.kind !== "take" && source.kind !== "shot") return null;
    const take = takes.get(source.kind === "take" ? source.takeId : production.selections[source.shotId]?.acceptedTakeId ?? "");
    if (!take) return null;
    const own = source.kind === "take" ? source.offsetSec ?? 0 : production.selections[source.shotId]?.trimInSec ?? 0;
    return { key: `take:${take.segment?.passTakeId ?? take.id}`, fromSec: (take.segment?.inSec ?? 0) + own + clip.sourceInFrames / rate };
  };
  return { rate, story, takes, shotsOf, picture, sourceAt };
}

function read(input: CutChecksInput): CutCheck[] {
  const reading = readingOf(input);
  if (reading === null) return [];
  const { production, timeline, artifacts = [] } = input;
  const { rate, story, shotsOf, picture, sourceAt } = reading;
  const numberOf = (shotId: string) => story.get(shotId)!.shot.number;
  // The lines and the room are held to a clip's one shot. A cut of takes placed whole has none, and
  // only its joins and the set-ups across them are read.
  if (!picture.some((entry) => entry.shotId !== null)) return setUpCheck(production, reading);
  const sound = audibleTracks(timeline).filter((track) => AUDIO_TRACK_KINDS.has(track.kind)).flatMap((track) => track.clips.map((clip) => (
    { clip, role: effectiveAudioRole(track, clip), start: clip.startFrame, end: clip.startFrame + clip.durationFrames })));
  const look = production.meta.look, items: CutCheck[] = [];

  /*
   * Lines. A line belongs under the picture of the shot it was made for. One lying wholly under
   * another shot's picture has lost its place: that is how a film was shown with a line over the
   * wrong face. Running over the next shot, or starting under the one before, is a split cut and
   * a choice, unless the look says the film is cut straight. A line tied to no shot cannot be
   * placed against anything, and says so rather than passing. A line under no picture at all plays
   * over black; under a title or a placed file alone it is not judged, and is not counted as
   * under its shot either.
   */
  const lines = sound.filter((entry) => entry.role === "dialogue");
  if (lines.length > 0) {
    const astray: Array<{ clipId: string; says: string }> = [], untied: string[] = [];
    const slack = look?.cutting?.splitCuts === false ? Math.round(STRAIGHT_CUT_SLACK_SEC * rate) : null;
    let placed = 0;
    for (const line of lines) {
      const own = shotsOf(line.clip);
      if (own.length === 0) { untied.push(line.clip.id); continue; }
      const under = picture.filter((entry) => entry.start < line.end && entry.end > line.start);
      const onOwn = under.filter((entry) => entry.shotId !== null && own.includes(entry.shotId));
      const other = under.find((entry) => entry.shotId !== null && !own.includes(entry.shotId));
      if (onOwn.length === 0) {
        if (other) astray.push({ clipId: line.clip.id, says: `shot ${numberOf(own[0]!)}'s under shot ${numberOf(other.shotId!)}` });
        else if (under.length === 0) astray.push({ clipId: line.clip.id, says: `shot ${numberOf(own[0]!)}'s under no picture` });
        continue;
      }
      const from = Math.min(...onOwn.map((entry) => entry.start)), to = Math.max(...onOwn.map((entry) => entry.end));
      if (slack !== null && (from - line.start > slack || line.end - to > slack)) astray.push({ clipId: line.clip.id, says: `shot ${numberOf(own[0]!)}'s runs past its shot` });
      else placed++;
    }
    if (astray.length > 0) items.push({ id: "lines", result: "fix", says: `${astray[0]!.says}${more(astray.length)}`, clipIds: astray.map((line) => line.clipId) });
    else if (untied.length > 0) items.push({ id: "lines", result: "fix", says: `${untied.length} tied to no shot`, clipIds: untied });
    else if (placed > 0) items.push({ id: "lines", result: "pass", says: `${placed} under their shots` });
  }

  /*
   * Room tone. A scene that has a room has it throughout: a gap is the room dropping out under
   * the talk. And no stretch of a sound is used twice: a room looped under a scene brings its
   * laugh and its glass back on the same beat, and the ear finds it within a minute. A clip
   * sounds only as far as its file runs, however long it was drawn, unless it loops; and a loop's
   * every pass is a use of its file, as the same bed laid again by hand is (SPEC-038 R-104).
   */
  const beds = sound.filter((entry) => entry.role === "ambience");
  if (beds.length > 0) {
    const lengthOf = sourceLengthFramesFor(production, artifacts);
    const sounding = beds.map((bed) => {
      const total = lengthOf(bed.clip);
      return { ...bed, end: total === undefined ? bed.end : Math.min(bed.end, bed.start + Math.max(0, total - bed.clip.sourceInFrames)) };
    }).filter((bed) => bed.end > bed.start);
    const gaps: Array<{ at: number; frames: number }> = [];
    if (look?.sound?.roomTonePerPlace !== false) {
      const scenes = new Map<string, Array<{ start: number; end: number }>>();
      for (const entry of picture) {
        if (entry.shotId === null) continue;
        const id = story.get(entry.shotId)!.scene.id;
        scenes.set(id, [...(scenes.get(id) ?? []), { start: entry.start, end: entry.end }]);
      }
      for (const shots of scenes.values()) {
        // A scene cut with no room at all is a choice; one with a room is held to it. Asked of the
        // beds as they were drawn: one whose file ran out before the scene began was still meant for it.
        if (!shots.some((window) => beds.some((bed) => bed.start < window.end && bed.end > window.start))) continue;
        // Shots that touch are one stretch of the scene: a silence across a cut is one gap, not one a shot.
        const windows: Array<{ start: number; end: number }> = [];
        for (const shot of [...shots].sort((a, b) => a.start - b.start)) {
          const last = windows[windows.length - 1];
          if (last && shot.start <= last.end) last.end = Math.max(last.end, shot.end); else windows.push({ ...shot });
        }
        for (const window of windows) {
          let at = window.start;
          for (const bed of sounding.filter((candidate) => candidate.start < window.end && candidate.end > window.start).sort((a, b) => a.start - b.start)) {
            if (bed.start - at >= SHORTEST_GAP_SEC * rate) gaps.push({ at, frames: bed.start - at });
            at = Math.max(at, bed.end);
          }
          if (window.end - at >= SHORTEST_GAP_SEC * rate) gaps.push({ at, frames: window.end - at });
        }
      }
    }
    const uses = new Map<string, Array<{ from: number; to: number; clip: TimelineClip }>>();
    for (const bed of sounding) {
      const played = sourceAt(bed.clip);
      if (played === null) continue;
      const from = Math.round(played.fromSec * rate), { loop: _loop, ...once } = bed.clip, pass = bed.clip.loop === true ? lengthOf(once) : undefined;
      const ranges: Array<{ from: number; to: number }> = [];
      if (pass === undefined || pass <= 0) ranges.push({ from, to: from + (bed.end - bed.start) });
      else for (let at = bed.start, into = from % pass; at < bed.end; at += pass - into, into = 0) ranges.push({ from: into, to: into + Math.min(pass - into, bed.end - at) });
      uses.set(played.key, [...(uses.get(played.key) ?? []), ...ranges.map(range => ({ ...range, clip: bed.clip }))]);
    }
    const repeated = [...uses.values()].map((ranges) => {
      const sorted = [...ranges].sort((a, b) => a.from - b.from);
      let reach = sorted[0]!.to; const again: TimelineClip[] = [];
      for (const range of sorted.slice(1)) {
        if (Math.min(reach, range.to) - range.from >= REPEAT_SEC * rate) again.push(range.clip);
        reach = Math.max(reach, range.to);
      }
      return { first: sorted[0]!.clip, again };
    }).filter((source) => source.again.length > 0);
    gaps.sort((a, b) => a.at - b.at);
    items.push(repeated.length > 0 ? { id: "room", result: "fix", says: `${short(repeated[0]!.first.source.label)} used ${repeated[0]!.again.length + 1} times${more(repeated.length)}`,
        clipIds: [...new Set(repeated.flatMap((source) => source.again.map((clip) => clip.id)))] }
      : gaps.length > 0 ? { id: "room", result: "fix", says: `gap at ${clock(gaps[0]!.at / rate)} · ${(gaps[0]!.frames / rate).toFixed(1)} s${more(gaps.length)}` }
      : { id: "room", result: "pass", says: "no gap, none repeated" });
  }

  items.push(...setUpCheck(production, reading));
  return items;
}

/** The count beside Export: how many passed, of how many, and how many to fix. */
export function cutChecksCount(items: readonly CutCheck[]): { passed: number; of: number; toFix: number } {
  const passed = items.filter((item) => item.result === "pass").length;
  return { passed, of: items.length, toFix: items.length - passed };
}

type Reading = NonNullable<ReturnType<typeof readingOf>>;
export interface SetUpRepeat { clipId: string; shots: [number, number]; /** The Score's set-up letter both shots are from; null where their staged position is what is the same. */ setUp: string | null }

/*
 * Set-ups. Two shots in a row from one camera position read as a jump, or as a zoom when the
 * second is only tighter: the eye sees the same picture change size. Two shots are from one set-up
 * when they were staged from one position on their place's plan (SPEC-036) or, where they were not,
 * when the scene's Score gives them one set-up letter from their cameras' words (SPEC-039 R-54): the
 * Checks and a scene's own panel are one rule, so they cannot say different things of one join (the
 * editor review, 2026-12-17). Only a cut is judged: clips that touch, of one scene, a take placed
 * whole coming in on its first shot and going out on its last. Not held against a film cut to a
 * song, where a jump is the style; nor a shot written to carry on from the one before it; nor two
 * ranges of one clip played straight on, which have no cut between them to jump. That last is what
 * a board's unbroken take is in the cut while it stays as made (issue 3455): two shots of one take
 * are two ranges of the board's clip, end to start. Trimmed apart, or with another take put in for
 * one of them, there is a cut again and it is read.
 */
function setUpPairs(production: ProductionBundle, { rate, story, picture, sourceAt }: Reading, within?: { sceneId: string; startFrame: number; endFrame: number }) {
  const twice: SetUpRepeat[] = [];
  let judged = 0;
  const letters = new Map<string, Map<string, string>>();
  /** A shot's set-up letter in its scene's Score, when its camera says where it stands; a camera with no words is no set-up to compare. */
  const letterOf = (scene: SceneRecord, shot: Shot): string | undefined => {
    if (comparedWords(shot.camera ?? "").length === 0) return undefined;
    let of = letters.get(scene.id);
    if (of === undefined) {
      try { of = sceneSetUps(orderedShots(scene), sceneUnderLook(scene, production.meta.look).defaults, scene.score?.setUps ?? []).setUpOf; } catch { of = new Map(); }
      letters.set(scene.id, of);
    }
    return of.get(shot.id);
  };
  for (let i = 1; i < picture.length; i++) {
    const before = picture[i - 1]!, after = picture[i]!;
    if (within !== undefined && (before.start < within.startFrame || after.end > within.endFrame)) continue;
    if (before.end !== after.start || before.last === null || after.first === null || before.last === after.first) continue;
    const out = story.get(before.last)!, into = story.get(after.first)!;
    // A scene's own joins only: its stretch can hold another scene's clips where the two interleave (codex on PR 3691).
    if (out.scene.id !== into.scene.id || (within !== undefined && out.scene.id !== within.sceneId)) continue;
    const staged = out.shot.staging?.position !== undefined && into.shot.staging?.position !== undefined;
    const from = staged ? out.shot.staging!.position : letterOf(out.scene, out.shot), to = staged ? into.shot.staging!.position : letterOf(into.scene, into.shot);
    if (from === undefined || to === undefined) continue;
    judged++;
    if (from !== to) continue;
    if (into.at === out.at + 1 && (into.shot.continuity?.openOnPrevious === true || into.shot.continuity?.continuesPrevious === true)) continue;
    // Straight on means at its own speed, forwards: a clip played faster or backwards ends somewhere else in its file.
    const plain = (clip: TimelineClip) => (clip.speed === undefined || clip.speed === 1) && clip.reverse !== true;
    const a = sourceAt(before.clip), b = sourceAt(after.clip);
    if (plain(before.clip) && plain(after.clip) && a !== null && b !== null && a.key === b.key
      && Math.abs(a.fromSec + before.clip.durationFrames / rate - b.fromSec) <= 2 / rate) continue;
    twice.push({ clipId: after.clip.id, shots: [out.shot.number, into.shot.number], setUp: staged ? null : String(from) });
  }
  return { judged, twice };
}

function setUpCheck(production: ProductionBundle, reading: Reading): CutCheck[] {
  if (cutToASong(production)) return [];
  const { judged, twice } = setUpPairs(production, reading);
  if (judged === 0) return [];
  return [twice.length > 0 ? { id: "set-ups", result: "fix", says: `shots ${twice[0]!.shots.join(", ")}${more(twice.length)}`, clipIds: twice.map((pair) => pair.clipId) }
    : { id: "set-ups", result: "pass", says: "none twice running" }];
}

/**
 * The set-ups of a stretch of the cut, a scene's, as the Checks read the whole: how many cuts
 * there were judged and which joined one set-up to itself. Null with nothing to read, and for a film
 * cut to a song.
 */
export function setUpRepeats(input: CutChecksInput, within: { sceneId: string; startFrame: number; endFrame: number }): { judged: number; twice: SetUpRepeat[] } | null {
  try {
    const reading = readingOf(input);
    if (reading === null || cutToASong(input.production)) return null;
    return setUpPairs(input.production, reading, within);
  } catch { return null; }
}
