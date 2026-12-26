import { segmentCutOf } from "./board-segments.js";
import type { ProductionBundle } from "./client-state.js";
import type { Take } from "./take.js";
import { TopviewDecisionSchema } from "./topview.js";

function frames(count: number) {
  return Math.abs(count) + (Math.abs(count) === 1 ? " frame" : " frames");
}

/** SPEC-069 R-31. A duration probe can bound coverage, never certify motion,
 * speech or alignment. Report the sent plan, even after the Cut moves on. */
export function topviewReturnReview(production: ProductionBundle, take: Take, shotId: string) {
  if (take.provider !== "topview") return null;
  const source = take.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
  const decision = TopviewDecisionSchema.safeParse(source?.params.topviewDecision);
  if (!source || !decision.success || source.provider !== "topview") return null;
  const { request, approval, quote } = decision.data;
  const pieces = request.pieces.filter(piece => piece.shotId === shotId);
  if (request.productionId !== production.meta.id || !take.coversShots.includes(shotId) || pieces.length !== 1) return null;
  const piece = pieces[0]!;
  const fps = request.frameRate;
  const latest = production.animaticApprovals?.findLast(record => record.sceneId === request.sceneId);
  const measurement = production.takeMediaInfo[source.id];
  const info = measurement && source.mediaHash && source.mediaHash === measurement.sourceHash ? measurement.mediaInfo : null;
  const issues: string[] = [];
  if (!latest) issues.push("The scene approval is unavailable.");
  else if (request.approvalId !== latest.requestId || request.approvalDigest !== latest.digest) {
    issues.push("This take belongs to an earlier approval.");
  }
  if (!info) issues.push("No matching measurement for the source file.");
  else if (info.hasVideo !== true) issues.push(info.hasVideo === false ? "No video stream found." : "Video stream unverified.");
  if (source.qc?.status === "degraded") issues.push("Review repeated frames in the source.");
  const sourceFrames = info ? Math.floor(info.durationSec * fps + 1e-6) : null;
  const wanted = piece.takeEnd - piece.takeStart;
  const cut = segmentCutOf(take);
  const start = take.segment ? Math.round(take.segment.inSec * fps) : 0;
  const end = take.segment ? Math.round(take.segment.outSec * fps) : sourceFrames;
  const unresolved = !take.segment && request.pieces.length > 1;
  if (unresolved) issues.push("Select the shot segment to check its boundaries.");
  if (take.segment && !cut) issues.push("Boundary evidence unavailable.");
  if (cut?.in === "plan" || cut?.out === "plan") issues.push("At least one boundary follows the plan without a detected cut.");
  if (!unresolved && end !== null) {
    if (start !== piece.takeStart) issues.push(`Start moved ${frames(start - piece.takeStart)} ${start < piece.takeStart ? "earlier" : "later"}.`);
    if (take.segment && end !== piece.takeEnd) issues.push(`End moved ${frames(end - piece.takeEnd)} ${end < piece.takeEnd ? "earlier" : "later"}.`);
    if (sourceFrames !== null && info?.hasVideo === true) {
      const available = Math.max(0, Math.min(end, sourceFrames) - start);
      if (available < wanted) issues.push(`Short by ${frames(wanted - available)} at the planned speed.`);
    }
  }
  return { fps, sourceFrames, info, wanted, start, end, unresolved, cut, piece, issues,
    requestedFrames: request.duration * fps, budgetMicros: approval.budgetMicros,
    estimateMicros: quote.payableMicros, cost: source.cost };
}
