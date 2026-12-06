import { z } from "zod";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import type { PictureMotion } from "./editor-picture-motion.js";
import type { PictureReframe } from "./editor-picture-reframe.js";
import { crossfadeWeight } from "./editor-transitions.js";
import { IsoDateTimeSchema, TakeIdSchema } from "./ids.js";
import { sha256Hex } from "./sha256.js";
import { basePictureTrack, orderedTrackClips, TimelineClipIdSchema, type ProductionTimeline, type TimelineClip, type TimelineTrack } from "./timeline.js";

/**
 * The joins of a cut, and what was said of each once it was looked at (issue 3451): the first of
 * turn 287's looked items to be kept as a check. A film's third chapter was made as seventeen
 * clips placed back to back, and shown with people or props jumping at nine of its sixteen joins.
 * Every clip had passed its own checks: what was wrong lay between two of them, where nothing set
 * the last frame of one beside the first frame of the next, and nothing kept what was seen when
 * someone did.
 *
 * A join cannot be measured, so it is looked at, and its verdict is recorded: it holds, it does
 * not hold (with what changed), or the jump is deliberate. A verdict is of two pictures. It is
 * keyed by the two clips, the takes they play, the frame of each that the join shows, how each is
 * shown there and what is laid over it, so an edit to either picture makes it another join's,
 * which has no verdict yet.
 */
export const JOIN_VERDICTS = ["holds", "does-not-hold", "deliberate"] as const;
export const JoinVerdictSchema = z.enum(JOIN_VERDICTS);
export type JoinVerdict = z.infer<typeof JoinVerdictSchema>;

/** A verdict as a card's line says it. */
export const JOIN_VERDICT_NAMES: Readonly<Record<JoinVerdict, string>> = { holds: "Holds", "does-not-hold": "Does not hold", deliberate: "Deliberate" };

/** A join's key, as the page of joins gives it and a verdict names it. */
export const JoinKeySchema = z.string().regex(/^jn_[0-9a-f]{16}$/, "expected a join's key from the page of joins: jn_ and 16 hex digits");
/** What changed across a join in a few words: who is where, a prop, clothes, hair, a face, the set, the light. */
export const JOIN_NOTE_MAX = 200;
/** One card files a cut's joins: eight pages of them, and room for a second look at some. */
export const MAX_JOIN_VERDICTS = 200;

const JoinSideSchema = z
  .object({
    clipId: TimelineClipIdSchema,
    /** The made take the clip plays: its own, its shot's accepted one, or the pass a segment was cut from. */
    takeId: TakeIdSchema,
    /** Seconds into that take's own file of the frame the join shows: its last before the cut, or its first after. */
    frameSec: z.number().finite().min(0),
  })
  .strict();

/** A verdict as Arke files it: the join by the key its page gave, and what was seen. */
export const JoinVerdictInputSchema = z
  .object({
    key: JoinKeySchema,
    verdict: JoinVerdictSchema,
    note: z.string().trim().min(1).max(JOIN_NOTE_MAX).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    // "Does not hold" alone sends the next person back to the frames to find out what does not.
    if (value.verdict === "does-not-hold" && value.note === undefined) ctx.addIssue({ code: "custom", path: ["note"], message: "A join that does not hold says what changed." });
  });
export type JoinVerdictInput = z.infer<typeof JoinVerdictInputSchema>;

/**
 * One join's verdict, a line of `productions/<id>/join-verdicts.jsonl`. Beside the cut, never in
 * it, as a take's checks are beside the take: the timeline is what plays, and a judgement of it
 * made afterwards is not. The newest line for a key is that join's verdict, and it counts only
 * while the cut still has a join with that key. The two sides say which clips, takes and frames
 * it was of, for a person reading the record; the key alone is the join, and holds more than they do.
 */
export const JoinVerdictRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    ts: IsoDateTimeSchema,
    key: JoinKeySchema,
    before: JoinSideSchema,
    after: JoinSideSchema,
    verdict: JoinVerdictSchema,
    note: z.string().min(1).max(JOIN_NOTE_MAX).optional(),
    /** Who filed it: the conversation whose card a person approved. */
    by: z.string().min(1).max(200),
    /** The card that filed it, so a card run twice files once. */
    requestId: z.string().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.verdict === "does-not-hold" && value.note === undefined) ctx.addIssue({ code: "custom", path: ["note"], message: "A join that does not hold says what changed." });
  });
export type JoinVerdictRecord = z.infer<typeof JoinVerdictRecordSchema>;

/** How a clip is shown at one frame of the cut, where that is not whole, as it was shot and at full strength. */
export interface JoinShown {
  mirror?: true;
  reframe?: PictureReframe;
  blendMode?: string;
  opacity?: number;
  /** How much of the clip its own fades leave at that frame, under 1. */
  fade?: number;
  /** A still's move, and how far through it that frame is. */
  motion?: PictureMotion;
  progress?: number;
}

/** A clip on an upper Picture track over one of a join's two frames: what it plays, where in it, and how it is shown. */
export interface JoinCover extends JoinShown {
  /** The clip's source without its name. */
  plays: Readonly<Record<string, unknown>>;
  /** Seconds past the clip's source's own in-point of the frame laid over the join; none for drawn words, which have no frames. */
  frameSec?: number;
}

/**
 * What decides the picture on one side of a join besides the frame of the take: how the clip is
 * shown, and the clips over it on the upper Picture tracks, lowest first. A page of joins is
 * taken from the export, which is the cut composited. The key was first of the two takes' frames
 * alone, so a verdict that a join holds, given to a pair with a title or an insert over it,
 * stood after that clip was taken away, and after either clip was turned over or reframed, for
 * two pictures nobody had looked at (review of PR 3479).
 */
export interface JoinPicture {
  shown?: JoinShown;
  over?: JoinCover[];
}

export interface CutJoinSide {
  clipId: string;
  /** The clip's name in the cut. */
  label: string;
  takeId: string;
  frameSec: number;
  /** Absent where the frame plays whole with nothing over it, which is most joins. */
  picture?: JoinPicture;
}

export interface CutJoin {
  key: string;
  /** The timeline frame the clip coming in starts on. */
  cutFrame: number;
  before: CutJoinSide;
  after: CutJoinSide;
}

/**
 * The made take a picture clip plays and the frame of it shown at one of the clip's edges, on the
 * take's own clock as the render resolves it: a segment's in-point, a placed take's offset or a
 * shot's chosen trim, the clip's own in-point, its speed and its direction. Null for a clip that
 * plays no made clip: a title, a file from the shelf, a still, a shot with no take chosen.
 */
function playedAt(production: Pick<ProductionBundle, "takes" | "selections">, takes: ReadonlyMap<string, ProductionBundle["takes"][number]>,
  clip: TimelineClip, edge: "first" | "last", rate: number): { takeId: string; frameSec: number } | null {
  const source = clip.source;
  if (source.kind !== "take" && source.kind !== "shot") return null;
  const take = takes.get(source.kind === "take" ? source.takeId : production.selections[source.shotId]?.acceptedTakeId ?? "");
  if (!take || take.kind !== "clip") return null;
  const own = source.kind === "take" ? source.offsetSec ?? 0 : production.selections[source.shotId]?.trimInSec ?? 0;
  // Backwards, a clip's first frame on screen is the last of its window.
  const sample = (edge === "last") !== (clip.reverse === true) ? clip.durationFrames - 1 : 0;
  const frameSec = (take.segment?.inSec ?? 0) + own + (clip.sourceInFrames + sample) * (clip.speed ?? 1) / rate;
  return { takeId: take.segment?.passTakeId ?? take.id, frameSec: Math.round(frameSec * 1000) / 1000 };
}

const rounded = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/**
 * How a clip is shown at one frame of the cut, or nothing where it plays whole, as it was shot and
 * at full strength. Each figure is read from where the frame falls in the clip, never from where
 * the clip sits in the cut, so a clip moved with its neighbours is shown as it was. The fades are
 * the render's (`projectPictureTransitions`): each no longer than the clip, in from its first
 * frame and out to its last, so a fade at the clip's far end is nothing at the join.
 */
function shownAt(clip: TimelineClip, frame: number): JoinShown | undefined {
  const span = clip.durationFrames, inFrames = Math.min(clip.fade?.inFrames ?? 0, span), outFrames = Math.min(clip.fade?.outFrames ?? 0, span);
  const fade = rounded((inFrames ? crossfadeWeight(frame, clip.startFrame, inFrames) : 1) * (outFrames ? 1 - crossfadeWeight(frame, clip.startFrame + span - outFrames, outFrames) : 1), 4);
  const blendMode = clip.visual?.blendMode ?? "normal", opacity = clip.visual?.opacity ?? 1;
  const shown: JoinShown = {
    ...(clip.mirror ? { mirror: true as const } : {}),
    ...(clip.reframe ? { reframe: clip.reframe } : {}),
    ...(blendMode !== "normal" ? { blendMode } : {}),
    ...(opacity !== 1 ? { opacity } : {}),
    ...(fade !== 1 ? { fade } : {}),
    ...(clip.motion ? { motion: clip.motion, progress: rounded((frame - clip.startFrame) / span, 4) } : {}),
  };
  return Object.keys(shown).length > 0 ? shown : undefined;
}

/** The picture on one side of a join past its take's own frame: how the base clip is shown at `frame`, and what the upper tracks lay over it. */
function pictureAt(clip: TimelineClip, upper: readonly TimelineTrack[], frame: number, rate: number): JoinPicture | undefined {
  const shown = shownAt(clip, frame);
  const over = upper.flatMap((track) => track.clips.filter((cover) => cover.startFrame <= frame && frame < cover.startFrame + cover.durationFrames).map((cover): JoinCover => {
    const { label: _name, ...plays } = cover.source;
    // The frame of its source the cover shows, as `pictureSourceSec` counts it: a cover trimmed at an end the join is not under shows the frame it did.
    const sample = cover.reverse ? cover.startFrame + cover.durationFrames - 1 - frame : frame - cover.startFrame;
    return { plays, ...(cover.source.kind === "text" ? {} : { frameSec: rounded((cover.sourceInFrames + sample) * (cover.speed ?? 1) / rate, 3) }), ...shownAt(cover, frame) };
  }));
  return shown === undefined && over.length === 0 ? undefined : { ...(shown !== undefined ? { shown } : {}), ...(over.length > 0 ? { over } : {}) };
}

/**
 * A join's key: sixteen hex digits of what it is a join of. A side with nothing but its take's
 * frame is digested as the three figures alone, so a plain cut's key says only what plays.
 */
export function joinKey(before: Omit<CutJoinSide, "label">, after: Omit<CutJoinSide, "label">): string {
  const side = (value: Omit<CutJoinSide, "label">) => ({ clipId: value.clipId, takeId: value.takeId, frameSec: value.frameSec, ...(value.picture !== undefined ? { picture: value.picture } : {}) });
  return `jn_${sha256Hex(canonicalJson({ before: side(before), after: side(after) })).slice(0, 16)}`;
}

/**
 * The cut's joins, in the order they play: each place on the base Picture track where one clip
 * ends on the frame the next begins and the two play different made takes. A cut inside one take
 * is the model's own, or an editor's trim of footage that was made as one, and is not a join; nor
 * is a hole, which the film fills with black. A muted Picture track shows nothing to join.
 *
 * Each side carries what else makes its picture, the last frame before the cut and the first
 * after it read apart: a clip laid over one alone changes that side. Left out is what the
 * program draws rather than places: the film's look and its bars, which are on every frame
 * alike, and an effect's particles. They leave who and what is in the frame where they were,
 * and a look changed for the whole film would otherwise ask for every join again.
 */
export function cutJoins(production: Pick<ProductionBundle, "takes" | "selections">, timeline: Pick<ProductionTimeline, "tracks" | "frameRate">): CutJoin[] {
  const base = basePictureTrack(timeline);
  if (base === null || base.muted) return [];
  const takes = new Map(production.takes.map((take) => [take.id as string, take]));
  // As the render composites them (`overlaysFromTimeline`): a muted track shows nothing, and the higher order lies on top.
  const upper = timeline.tracks.filter((track) => track.kind === "picture" && track.id !== base.id && !track.muted).sort((a, b) => a.order - b.order);
  const clips = orderedTrackClips(base), joins: CutJoin[] = [];
  for (let i = 1; i < clips.length; i++) {
    const out = clips[i - 1]!, into = clips[i]!;
    if (out.startFrame + out.durationFrames !== into.startFrame) continue;
    const before = playedAt(production, takes, out, "last", timeline.frameRate), after = playedAt(production, takes, into, "first", timeline.frameRate);
    if (before === null || after === null || before.takeId === after.takeId) continue;
    const beforePicture = pictureAt(out, upper, into.startFrame - 1, timeline.frameRate), afterPicture = pictureAt(into, upper, into.startFrame, timeline.frameRate);
    const sides = {
      before: { clipId: out.id, label: out.source.label, ...before, ...(beforePicture !== undefined ? { picture: beforePicture } : {}) },
      after: { clipId: into.id, label: into.source.label, ...after, ...(afterPicture !== undefined ? { picture: afterPicture } : {}) },
    };
    joins.push({ key: joinKey(sides.before, sides.after), cutFrame: into.startFrame, ...sides });
  }
  return joins;
}

/** A join's verdict, when one was filed for the join as it stands. */
export function currentJoinVerdict(production: Pick<ProductionBundle, "joinVerdicts">, join: Pick<CutJoin, "key">): JoinVerdictRecord | null {
  return production.joinVerdicts?.[join.key] ?? null;
}
