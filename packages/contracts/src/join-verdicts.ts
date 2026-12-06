import { z } from "zod";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { IsoDateTimeSchema, TakeIdSchema } from "./ids.js";
import { sha256Hex } from "./sha256.js";
import { basePictureTrack, orderedTrackClips, TimelineClipIdSchema, type ProductionTimeline, type TimelineClip } from "./timeline.js";

/**
 * The joins of a cut, and what was said of each once it was looked at (issue 3451): the first of
 * turn 287's looked items to be kept as a check. A film's third chapter was made as seventeen
 * clips placed back to back, and shown with people or props jumping at nine of its sixteen joins.
 * Every clip had passed its own checks: what was wrong lay between two of them, where nothing set
 * the last frame of one beside the first frame of the next, and nothing kept what was seen when
 * someone did.
 *
 * A join cannot be measured, so it is looked at, and its verdict is recorded: it holds, it does
 * not hold (with what changed), or the jump is deliberate. A verdict is of two frames. It is keyed
 * by the two clips, the takes they play and the frame of each that the join shows, so an edit to
 * either side makes it another join's, which has no verdict yet.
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
 * while the cut still has a join with that key.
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

export interface CutJoinSide {
  clipId: string;
  /** The clip's name in the cut. */
  label: string;
  takeId: string;
  frameSec: number;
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

/** A join's key: sixteen hex digits of what it is a join of. */
export function joinKey(before: Omit<CutJoinSide, "label">, after: Omit<CutJoinSide, "label">): string {
  const side = (value: Omit<CutJoinSide, "label">) => ({ clipId: value.clipId, takeId: value.takeId, frameSec: value.frameSec });
  return `jn_${sha256Hex(canonicalJson({ before: side(before), after: side(after) })).slice(0, 16)}`;
}

/**
 * The cut's joins, in the order they play: each place on the base Picture track where one clip
 * ends on the frame the next begins and the two play different made takes. A cut inside one take
 * is the model's own, or an editor's trim of footage that was made as one, and is not a join; nor
 * is a hole, which the film fills with black. A muted Picture track shows nothing to join.
 */
export function cutJoins(production: Pick<ProductionBundle, "takes" | "selections">, timeline: Pick<ProductionTimeline, "tracks" | "frameRate">): CutJoin[] {
  const base = basePictureTrack(timeline);
  if (base === null || base.muted) return [];
  const takes = new Map(production.takes.map((take) => [take.id as string, take]));
  const clips = orderedTrackClips(base), joins: CutJoin[] = [];
  for (let i = 1; i < clips.length; i++) {
    const out = clips[i - 1]!, into = clips[i]!;
    if (out.startFrame + out.durationFrames !== into.startFrame) continue;
    const before = playedAt(production, takes, out, "last", timeline.frameRate), after = playedAt(production, takes, into, "first", timeline.frameRate);
    if (before === null || after === null || before.takeId === after.takeId) continue;
    const sides = { before: { clipId: out.id, label: out.source.label, ...before }, after: { clipId: into.id, label: into.source.label, ...after } };
    joins.push({ key: joinKey(sides.before, sides.after), cutFrame: into.startFrame, ...sides });
  }
  return joins;
}

/** A join's verdict, when one was filed for the join as it stands. */
export function currentJoinVerdict(production: Pick<ProductionBundle, "joinVerdicts">, join: Pick<CutJoin, "key">): JoinVerdictRecord | null {
  return production.joinVerdicts?.[join.key] ?? null;
}
