import { z } from "zod";
import { animaticDecision, latestAnimatic, sceneMaterial } from "./animatic-approval.js";
import type { ArtifactSidecar } from "./artifact.js";
import type { ProductionBundle } from "./client-state.js";
import { retimedSourceFrames } from "./editor-clip-speed.js";
import { filmDeliveryRefusal } from "./film-delivery.js";
import { SceneIdSchema, SlugSchema, UlidSchema } from "./ids.js";
import { buildRenderPlan } from "./render-plan.js";
import { sha256Hex } from "./sha256.js";
import { animaticLayers, captureAnimaticRange, type AnimaticRange } from "./take-timing.js";
import { approvedTakeRange } from "./topview-return.js";
import { sceneStretches } from "./timeline.js";

export const FinalSceneReviewSchema = z.object({
  format: z.literal(1), requestId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
  approvalId: UlidSchema, digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  by: z.literal("user"), ts: z.string().datetime(),
  startFrame: z.number().int().nonnegative(), endFrame: z.number().int().positive(),
}).strict().refine(item => item.startFrame < item.endFrame);

export function parseFinalSceneReviews(raw: string, productionId: string) {
  if (raw && !raw.endsWith("\n")) throw new Error("Incomplete final scene review.");
  const ids = new Set<string>();
  return raw.split("\n").filter(Boolean).map(line => {
    const record = FinalSceneReviewSchema.parse(JSON.parse(line));
    if (record.productionId !== productionId || ids.has(record.requestId)) throw new Error("Invalid final scene review.");
    ids.add(record.requestId);
    return record;
  });
}

/** SPEC-069 R-33, R-36. Check the working shots, never the retained drawings
 * used for another Take Score. A renderer can hold the last available frame
 * until a slot ends. That keeps the Cut playable but does not supply footage. */
export function sceneFootageIssue(production: ProductionBundle, range: AnimaticRange) {
  const { plan } = range;
  const layers = new Map(plan.effectRender?.pictureLayers.map(layer => [layer.clipId, layer]));
  const takes = new Map(production.takes.map(take => [take.id, take]));
  for (const slot of range.slots) {
    const issue = (reason: string, frame = slot.startFrame, measure?: string) =>
      ({ frame, shotId: slot.shotId, number: slot.number, reason, measure });
    if (slot.still) return issue("Replace the provisional drawing with footage.");
    if (slot.path.startsWith("artifacts/")) return issue("Replace the Stage blockout with footage.");
    const source = takes.get(slot.sourceId);
    const measured = production.takeMediaInfo[slot.sourceId];
    if (!measured) return issue("Measure the source video.", slot.startFrame, slot.sourceId);
    if (!source || !measured.mediaInfo.hasVideo) return issue("Choose a take with a verified video stream.");
    if (source.mediaHash && !measured.sourceHash.startsWith(source.mediaHash)) return issue("Restore the original video and check it in Takes.");
    const layer = layers.get(slot.clipId);
    const selection = production.selections[slot.shotId]?.acceptedTakeId;
    const segment = selection && takes.get(selection)?.segment;
    // A filed piece ends at its own out-point, even if the pass runs on.
    // The saved slot already accounts for the segment start and both trims.
    const end = Math.min(measured.mediaInfo.durationSec, segment ? segment.outSec : Infinity);
    const available = retimedSourceFrames((end - slot.sourceInSec) * plan.frameRate, layer?.speed ?? 1);
    if (available < slot.endFrame - slot.startFrame) {
      return issue("The footage runs short. Check the trim or choose a longer take.",
        slot.startFrame + (layer?.reverse ? 0 : available));
    }
  }
  return null;
}

/** SPEC-069 R-49. The saved order includes holes. Keep them visible without
 * sending the director to a scene that no longer exists. A changed picture or
 * mix must reopen the same decision that the scene inspector would show. */
export function episodeAnimaticProgress(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], episodeId: string) {
  const episode = production.episodes.find(item => item.id === episodeId);
  const scenes = new Map(production.scenes.map(scene => [scene.id, scene]));
  const placed = production.timeline?.status === "ready" && sceneStretches(production, production.timeline.timeline);
  const rows = (episode?.scenes ?? []).map((sceneId, index) => {
    const scene = scenes.get(sceneId);
    const row = <T extends string>(step: T, action: string) =>
      ({ sceneId, position: index + 1, title: scene?.title ?? "Missing scene", step, action });
    if (!scene) return row("missing", "Check the episode’s scene list.");
    if (!placed || !placed.has(sceneId)) return row("layout", "Lay out this scene on Picture.");
    const capture = captureAnimaticRange(production, artifacts, sceneId);
    if (!capture.ok) return row("coverage", capture.reason);
    const { range } = capture;
    const decision = animaticDecision(production, range);
    if (!decision.ok) return row("coverage", decision.reason);
    const approval = latestAnimatic(production, sceneId);
    if (!approval) return row("watch", "Watch and review the animatic.");
    if (!approvedTakeRange(production, artifacts, range, approval, decision)) {
      return row("compare", "Compare this edit with the approved animatic.");
    }
    const gap = sceneFootageIssue(production, range);
    if (gap) return row("footage", `Shot ${gap.number} · ${gap.reason}`);
    const final = finalSceneForReview(production, artifacts, range);
    if (!final.ok) return row("review", final.reason);
    return final.reviewed ? row("reviewed", "Final scene reviewed.") : row("review", "Watch the scene for final review.");
  });
  return { rows, next: rows.find(row => row.step !== "missing" && row.step !== "reviewed") };
}

/** SPEC-069 R-36, R-47, R-66. Only the working picture and actual mix can be
 * watched for delivery. Never substitute an approved drawing for a movie. */
export function finalSceneForReview(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], range: AnimaticRange) {
  const refuse = (reason: string) => ({ ok: false as const, reason });
  const { sceneId, startFrame, endFrame } = range;
  const approval = latestAnimatic(production, sceneId);
  const gap = sceneFootageIssue(production, range);
  if (gap) return refuse(`Shot ${gap.number} · ${gap.reason}`);
  // The saved animatic cannot pin a reaction manifest. Do not accept a
  // viewing of the base effect while its sound-driven version is pending.
  if (range.plan.effectRender?.issues.some(issue => issue.kind === "analysis-required")) {
    return refuse("Audio-reactive effects need a separate playback check. Final scene review is unavailable for this range.");
  }
  const current = approval && approvedTakeRange(production, artifacts, range, approval);
  if (!current) return refuse("Compare this edit with the approved animatic before final review.");
  const decision = animaticDecision(production, current.range);
  if (!decision.ok) return refuse(decision.reason);
  const clipped = decision.readings.find(item => item.measured?.clipped);
  if (clipped) return refuse(`Restore the full spoken line “${clipped.label}” before final review.`);
  const result = buildRenderPlan({ production, artifacts, timeline: production.timeline,
    scope: { kind: "range", startFrame, endFrame }, preset: range.aspect === "9:16" ? "vertical-master" : "master" });
  if (!result.ok) return result;
  const { plan } = result;
  if (plan.effectRender) plan.effectRender = animaticLayers(plan.effectRender);
  if (plan.effectRender?.issues.length) return refuse("Resolve the picture effects before final review.");
  if (plan.items.some(item => item.type !== "clip")) return refuse("Check the missing footage on Picture.");
  const refusal = filmDeliveryRefusal(production, plan);
  if (refusal) return refuse(refusal);
  // Use full measured identities, including layers beneath an insert. An
  // older short hash can be completed by the retained approval of that file.
  const media = new Map<string, string>();
  for (const item of [...plan.items, ...plan.audio, ...plan.overlays, ...plan.effectRender?.pictureLayers ?? []]) {
    if (!("path" in item) || !item.path || media.has(item.path)) continue;
    const hashes = new Set(range.sources.filter(source => source.path === item.path).map(source => source.hash));
    const hash = hashes.size === 1 && [...hashes][0];
    const full = hash && (/^sha256:[a-f0-9]{64}$/.test(hash) ? hash :
      approval.media.find(file => file.path === item.path && file.hash.startsWith(hash))?.hash);
    if (!full) return refuse("Check the source media before final review.");
    media.set(item.path, full);
  }
  const { revision: _revision, ...render } = plan;
  const material = sceneMaterial(JSON.stringify({ ...range, plan: render, sources: [...media], approvalId: approval.requestId,
    approvalDigest: approval.digest }));
  const digest = "sha256:" + sha256Hex(material);
  const previous = production.finalSceneReviews?.findLast(item => item.sceneId === sceneId);
  return { ok: true as const, plan, digest, media, approvalId: approval.requestId, previousId: previous?.requestId ?? null,
    reviewed: previous?.approvalId === approval.requestId && previous.digest === digest };
}
