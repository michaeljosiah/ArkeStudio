import { z } from "zod";
import { TakeIdSchema } from "./ids.js";
import type { Take } from "./take.js";

/*
 * Where a board's segments were cut (issue 3410).
 *
 * A board lands as one clip and a segment take a shot. The segments used to be cut at the seconds
 * the plan named, and a model does not cut there: on chapter 2's seventeen Wan boards the picture
 * cut up to 1.3 s from the plan, later and later across a board, and sometimes where nothing was
 * asked. So each segment opened on the tail of the shot before. Now a segment is cut where its
 * picture cuts wherever that cut can be told from the plan, and says which of its edges could not.
 *
 * What it says rides in the take's `params`, the record of how it was made, as `segmentCut`: a key
 * the take's schema already admits, so a world holding one opens in a build from before it.
 */

/**
 * Which of a board's own frames an edge between two of its shots sits on: a cut found in its
 * picture, or the plan's second. `take` is the plan's second too, between two shots the clip was
 * asked to play as one unbroken take (issue 3455): no cut was asked for there, so none is looked
 * for and none is missing. A build from before it reads the word as no edge said, which is the
 * right reading of it: nothing to fix.
 */
export const SegmentEdgeSchema = z.enum(["cut", "plan", "take"]);
export type SegmentEdge = z.infer<typeof SegmentEdgeSchema>;

/**
 * Read leniently, unlike the take around it: a later build may say more of a cut, and a build that
 * cannot read what it adds must still see which segment replaced which, or it would find two
 * segments of a shot and refuse to accept the board.
 */
export const SegmentCutSchema = z.object({
  /** The shot's seconds in its board as planned, which a later cut of the board is matched against again. */
  planned: z.object({ inSec: z.number().min(0), outSec: z.number().min(0) }),
  /** The edge with the shot before, when there is one: the first shot starts where the clip does. */
  in: SegmentEdgeSchema.optional().catch(undefined),
  /** The edge with the shot after, when there is one: the last shot ends where its plan did. */
  out: SegmentEdgeSchema.optional().catch(undefined),
  /** The segment of the same shot this one was cut again from; that one is kept, as every take is. */
  replaces: TakeIdSchema.optional(),
});
export type SegmentCut = z.infer<typeof SegmentCutSchema>;

/** A segment's record of where it was cut, or null for one cut before it was kept (all of those at the plan's seconds). */
export function segmentCutOf(take: Pick<Take, "params" | "segment">): SegmentCut | null {
  if (take.segment === undefined) return null;
  const parsed = SegmentCutSchema.safeParse(take.params["segmentCut"]);
  return parsed.success ? parsed.data : null;
}

/**
 * A board's segments as it is cut now, shot by shot: each shot's segments of that pass that no
 * later cut of the same board replaced. One a shot, unless something filed two by hand; a caller
 * that needs one answer says so.
 */
export function currentPassSegments(takes: readonly Take[], passTakeId: string): Map<string, Take[]> {
  const segments = takes.filter((take) => take.segment?.passTakeId === passTakeId && take.coversShots.length === 1);
  const shotOf = new Map(segments.map((take) => [take.id as string, take.coversShots[0]!]));
  // A replacement counts only within the board and the shot: no record can retire another shot's segment.
  const replaced = new Set(segments.flatMap((take) => {
    const old = segmentCutOf(take)?.replaces;
    return old !== undefined && shotOf.get(old) === take.coversShots[0] ? [old as string] : [];
  }));
  const byShot = new Map<string, Take[]>();
  for (const take of segments) {
    if (replaced.has(take.id)) continue;
    const shotId = take.coversShots[0]!;
    byShot.set(shotId, [...(byShot.get(shotId) ?? []), take]);
  }
  return byShot;
}

/**
 * The edges of a segment that sit on its plan's second rather than on a cut in its picture: what
 * its checks say. A segment cut since issue 3410 records each edge. One cut before it was cut at
 * the plan's seconds, every one, as arrival and the Bench's filing then did. A clip filed from
 * outside records how it was divided (`segmentsFrom`, 2026-11-26), and only one divided by the
 * plan has edges on it. The first shot's start and the last's end are the clip's own, never an edge.
 * Nor is an edge inside an unbroken take (issue 3455) one to fix: it sits on the plan's second
 * because that is where its shot's span of the take begins, and no cut was asked for at it.
 */
export function segmentPlanEdges(takes: readonly Take[], take: Take): { start: boolean; end: boolean } {
  const recorded = segmentCutOf(take);
  if (recorded !== null) return { start: recorded.in === "plan", end: recorded.out === "plan" };
  if (take.segment === undefined || take.params["segmentsFrom"] === "cuts") return { start: false, end: false };
  const pass = takes.find((candidate) => candidate.id === take.segment!.passTakeId);
  const at = pass?.coversShots.indexOf(take.coversShots[0]!) ?? -1;
  if (pass === undefined || at < 0) return { start: false, end: false };
  return { start: at > 0, end: at < pass.coversShots.length - 1 };
}
