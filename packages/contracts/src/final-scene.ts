import { z } from "zod";
import { animaticDecision, latestAnimatic, sceneMaterial } from "./animatic-approval.js";
import type { ArtifactSidecar } from "./artifact.js";
import type { ProductionBundle } from "./client-state.js";
import { retimedSourceFrames } from "./editor-clip-speed.js";
import { draftSlateFrame, filmDeliveryRefusal, type FilmDeliveryReview } from "./film-delivery.js";
import { SceneIdSchema, SlugSchema, UlidSchema } from "./ids.js";
import { buildRenderPlan, type RenderPlan } from "./render-plan.js";
import { sha256Hex } from "./sha256.js";
import { animaticLayers, captureAnimaticRange, type AnimaticRange } from "./take-timing.js";
import { basePictureTrack, clipSceneIds, orderedTrackClips, sceneStretches } from "./timeline.js";
import { approvedTakeRange } from "./topview-return.js";
import { dialogueAtApprovedMix } from "./return-voices.js";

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
    if (slot.still && slot.finalStill) continue;
    if (slot.still) return issue("Replace the provisional drawing with footage or keep it as a final still.");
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
    const approval = latestAnimatic(production, sceneId);
    // A checked take can play in place of the selected master. Compare its
    // retained guide before sending the director back to place a reading.
    const current = approval && approvedTakeRange(production, artifacts, range, approval, decision);
    const final = approval && finalSceneForReview(production, artifacts, range);
    if (!current && !decision.ok && !final?.ok) return row("coverage", decision.reason);
    if (!final) return row("watch", "Watch and review the animatic.");
    if (!current && !final.ok) return row("compare", "Compare this edit with the approved animatic.");
    const gap = sceneFootageIssue(production, range);
    if (gap) return row("footage", `Shot ${gap.number} · ${gap.reason}`);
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
  if (!approval) return refuse("Compare this edit with the approved animatic before final review.");
  const played = animaticDecision(production, range);
  const ordered = approvedTakeRange(production, artifacts, range, approval, played);
  // A placed voice prevents reapproving the animatic over its own guide.
  // Reconstruct the guides and prove the full pinned edit for comparison
  // only. The new mix still needs its own viewing and digest below.
  const original = !ordered && !played.ok && dialogueAtApprovedMix(production, sceneId);
  const current = ordered || (original && approvedTakeRange(original, artifacts, range, approval, played));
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
  // A held image renders as a still overlay above black. Only an explicit
  // still in this same shot slot can account for a black base item.
  if (plan.items.some((item, index) => item.type !== "clip" && !(item.type === "black" && range.slots[index]?.finalStill))) {
    return refuse("Check the missing footage on Picture.");
  }
  const refusal = filmDeliveryRefusal(production, plan, artifacts);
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
  const snapshot = JSON.stringify({ ...range, plan: render, sources: [...media], approvalId: approval.requestId,
    approvalDigest: approval.digest });
  const digest = "sha256:" + sha256Hex(sceneMaterial(snapshot));
  const previous = production.finalSceneReviews?.findLast(item => item.sceneId === sceneId);
  // Older final reviews also hashed the surrounding speech. Accept that
  // exact edit without rewriting the saved review or its receipt.
  const reviewed = previous?.approvalId === approval.requestId &&
    (previous.digest === digest || previous.digest === "sha256:" + sha256Hex(sceneMaterial(snapshot, "legacy")));
  return { ok: true as const, plan, digest, media, approvalId: approval.requestId, previousId: previous?.requestId ?? null,
    reviewed, ...(!ordered && { mixRevision: { decision, pauses: current.pauses } }) };
}

type Evidence = Pick<FilmDeliveryReview, "draftSlateFrame" | "draftReviewFrame" | "draftMissingScene" | "finalReviewIds">;

/** SPEC-069 R-36, R-47. A one-frame excerpt uses the same decision as
 * the scene. Unfinished shots in another episode cannot hold it up. */
export function filmReviewEvidence(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], plan: RenderPlan): Evidence {
  if (!production.animaticApprovals?.length || production.timeline?.status !== "ready") return {};
  const { timeline } = production.timeline;
  const base = basePictureTrack(timeline);
  if (!base) return {};
  const owners = clipSceneIds(production, timeline);
  const start = Math.round(plan.range.startSec * plan.frameRate);
  const end = Math.round(plan.range.endSec * plan.frameRate);
  const pending = new Set(production.animaticApprovals.map(item => item.sceneId));
  // SPEC-069 R-51. Once an episode uses animatic review, every listed
  // scene must be on Picture and reviewed. Other episodes stay independent.
  const { scope } = plan;
  if (scope.kind === "episode") {
    const scenes = production.episodes.find(item => item.id === scope.episodeId)?.scenes;
    if (scenes?.some(id => pending.has(id))) {
      const placed = new Set(base.clips.map(clip => owners.get(clip.id)));
      const missing = scenes.findIndex(id => !placed.has(id));
      if (missing >= 0) return { draftMissingScene: missing + 1 };
      for (const id of scenes) pending.add(id);
    }
  }
  const slate = draftSlateFrame(production, plan);
  if (slate !== null) return { draftSlateFrame: slate };
  const ids: string[] = [];
  for (const clip of orderedTrackClips(base)) {
    if (clip.startFrame >= end) break;
    if (clip.startFrame + clip.durationFrames <= start) continue;
    const sceneId = owners.get(clip.id);
    if (!sceneId || !pending.delete(sceneId)) continue;
    const draftReviewFrame = Math.max(start, clip.startFrame);
    if (!production.finalSceneReviews?.some(item => item.sceneId === sceneId)) return { draftReviewFrame };
    const capture = captureAnimaticRange(production, artifacts, sceneId);
    const current = capture.ok && finalSceneForReview(production, artifacts, capture.range);
    if (!current || !current.ok || !current.reviewed || !current.previousId) return { draftReviewFrame };
    ids.push(current.previousId);
  }
  return ids.length ? { finalReviewIds: ids } : {};
}

export function filmDraftReason(review: Evidence) {
  if (review.draftMissingScene !== undefined) return `Scene ${review.draftMissingScene} in this episode is missing from Picture. Check the episode list and lay out the scene.`;
  if (review.draftSlateFrame !== undefined) return `The approved scene has a slate at Cut frame ${review.draftSlateFrame}. Place footage or a still on Picture for final delivery.`;
  if (review.draftReviewFrame !== undefined) return `The scene at Cut frame ${review.draftReviewFrame} needs final review. Open the scene in Animatic → Take Score timing.`;
  return null;
}
