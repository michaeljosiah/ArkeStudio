import { z } from "zod";
import type { ExportPlan } from "./cut.js";

/*
 * A stretch of a film's cut, exported alone (issue 3427).
 *
 * A film's Cut held chapter 1 at frames 0–6123 and chapter 2 at 6123–17900, and watching or sending
 * chapter 2 alone meant exporting the whole film and cutting the chapter out with FFmpeg outside the
 * Studio. A series could deliver one episode; a film could deliver only everything, and a copy made
 * to fit a size spread that size over the whole film rather than the chapter. A stretch is delivered
 * as an episode is: the whole cut's plan, cut at the frame the stretch starts and the frame it ends,
 * so its picture, its sound and its subtitles are the ones the whole film plays at those frames.
 */

/**
 * Frames of the timeline, from `startFrame` up to and not including `endFrame`. Whole frames and
 * nothing more: an empty stretch, a reversed one and one past the cut's end are refused by the export
 * in words (`cutRangeRefusal`), since a command this schema refused would be dropped without a word.
 */
export const CutRangeSchema = z
  .object({
    startFrame: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    endFrame: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export type CutRange = z.infer<typeof CutRangeSchema>;

/**
 * A world is raised to this boundary before it holds an Arke card that asks for a stretch (issue
 * 3427). The card's action is kept in the world and read strictly, so a build from before the
 * `range` scope could not read the card: it would refuse the conversation the card is in. A card
 * for the whole cut or one episode raises nothing. 166 is the next after the agent grants' 165
 * (161 lies unused below them, and a build that reads 165 would open a world raised to it).
 */
export const CUT_RANGE_SCHEMA_VERSION = 166;

/** Said of a stretch asked of a production that has no saved timeline to cut it from. */
export const CUT_RANGE_NEEDS_TIMELINE = "A stretch is cut from the saved timeline, and this production has none yet";

/**
 * Where a cut ends, in whole frames: the frame after its last. A cut that ends inside a frame (sound
 * alone, or a placement made in seconds) counts that frame as its last, so a stretch can reach it.
 */
export function cutEndFrame(plan: Pick<ExportPlan, "totalSec" | "frameRate">): number {
  return Math.max(0, Math.ceil(plan.totalSec * plan.frameRate - 1e-6));
}

/**
 * Why a stretch cannot be exported, in the words the export says it; null when it can. Where the cut
 * ends is null until its plan is built, so the shape of the stretch can be judged before then.
 */
export function cutRangeRefusal(range: CutRange, endOfCut: number | null): string | null {
  if (range.endFrame === range.startFrame) return `The stretch is empty: it starts and ends at frame ${range.startFrame}`;
  if (range.endFrame < range.startFrame) return `The stretch ends at frame ${range.endFrame}, before it starts at frame ${range.startFrame}`;
  if (endOfCut !== null && range.endFrame > endOfCut) return `The stretch runs to frame ${range.endFrame}, past the end of the cut at frame ${endOfCut}`;
  return null;
}

/*
 * A stretch's export says it is one in its source fingerprint (codex on PR 3429). Without that, a
 * finished stretch read exactly as a whole film of the same cut: no episode, the production's own
 * fingerprint. Readiness then took a chapter for the production's last export and passed it, and
 * Arke's measures read the stretch's first second as the cut's. The receipt has no field to say it
 * in, and is strict: a build from before such a field skips every receipt that carries one. The
 * fingerprint is a string a receipt already keeps, and qualified with the frames it never matches
 * the production's, so whatever asks for the current whole film passes a stretch over.
 */
const CUT_RANGE_FINGERPRINT = /#frames:\d+-\d+$/;

/** The source fingerprint a stretch's export carries: its production's, and its frames. */
export function cutRangeFingerprint(productionFingerprint: string, range: CutRange): string {
  return `${productionFingerprint}#frames:${range.startFrame}-${range.endFrame}`;
}

/** Whether an export's source fingerprint is a stretch's rather than its whole production's. */
export function isCutRangeFingerprint(fingerprint: string | undefined): boolean {
  return fingerprint !== undefined && CUT_RANGE_FINGERPRINT.test(fingerprint);
}

/**
 * The stretch a stretch's export was made of and the fingerprint of the cut it was cut from, or
 * null for a whole production's. A chapter's export is the natural thing to look at a chapter's
 * joins on (issue 3451), and its frames are how a join of the cut is found in it.
 */
export function cutRangeOfFingerprint(fingerprint: string | undefined): { productionFingerprint: string; range: CutRange } | null {
  const found = fingerprint === undefined ? null : /^(.*)#frames:(\d+)-(\d+)$/s.exec(fingerprint);
  return found === null ? null : { productionFingerprint: found[1]!, range: { startFrame: Number(found[2]), endFrame: Number(found[3]) } };
}
