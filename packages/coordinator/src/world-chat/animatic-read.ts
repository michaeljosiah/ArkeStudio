import {
  animaticContinuity, animaticDecision, approvedTakeRange, canSuggestTake, captureAnimaticRange, finalSceneForReview, isStagePicture, latestAnimatic,
  productionFrameRate, productionShape, sceneFootageIssue, suggestTakeGroups, takeReferenceChecks, temporaryAudio, type WorldBundle,
  ConversationActionSemanticIdSchema, FilmReviewLinkSchema, type TakeRequest, type WorldChatCheckReceipt,
} from "@arke-studio/contracts";
import { sha256 } from "../world/text-files.js";
import { productionReadFence, type ProductionReadRow } from "./production-reads.js";

/** A planning read. Never a scene edit receipt, proof of retained bytes or permission to send. */
export const animaticTargetId = (productionId: string, sceneId: string) => `${productionId}:${sceneId}:animatic`;

/** A score read identifies its ordered group, never media paths or permission.
 * Older or unusually long targets still open the scene's normal Takes view. */
export function takeScoreTarget(request: TakeRequest) {
  const { productionId, sceneId, approvalId, resolution, sound, pieces, retakeFor } = request;
  const parts = retakeFor ? ["retake", retakeFor, pieces[0]!.shotId]
    : ["take-score", approvalId, resolution, sound, ...pieces.map(piece => piece.clipId)];
  const id = [productionId, sceneId, ...parts].join(":");
  return ConversationActionSemanticIdSchema.safeParse(id).success ? id : null;
}

/** Project an existing journal receipt, never a destination supplied in reply text. */
export function filmReviewLink(receipt: WorldChatCheckReceipt) {
  if (receipt.status !== "complete" || receipt.target?.requirement !== "scenes") return;
  const [productionId, sceneId, kind, ...parts] = receipt.target.id.split(":");
  const scene = { productionId, sceneId };
  if (kind === "animatic" && !parts.length) return FilmReviewLinkSchema.safeParse({ ...scene, kind }).data;
  if ((kind === "return" || kind === "retake") && parts.length === 2) {
    return FilmReviewLinkSchema.safeParse({ ...scene, kind: "return", takeId: parts[0], shotId: parts[1] }).data;
  }
  if (kind !== "take-score") return;
  if (!parts.length) return FilmReviewLinkSchema.safeParse({ ...scene, kind: "takes" }).data;
  const [approvalId, size, sound, ...clipIds] = parts;
  return FilmReviewLinkSchema.safeParse({ ...scene, kind: "score", approvalId, resolution: Number(size), sound,
    clipIds, digest: receipt.observedRevisionOrDigest }).data;
}

export function animaticRows(bundle: WorldBundle, productionId: string, sceneId: string): ProductionReadRow[] {
  const production = bundle.productions.find(item => item.meta.id === productionId);
  const scene = production?.scenes.find(item => item.id === sceneId);
  if (!production || !scene) return [];
  const shape = productionShape(production.meta);
  if (production.spine || !(shape.kind === "film" || shape.isEpisodic)) return [];
  const approved = latestAnimatic(production, sceneId);
  const capture = captureAnimaticRange(production, bundle.artifacts, sceneId);
  const temporary = capture.ok ? temporaryAudio(production, capture.range.plan) : capture.temporary ?? [];
  const sounds = temporary.map(({ clipId, startFrame, endFrame }, i) => ({
    key: `temporary:${i}`, value: { kind: "temporary-sound", clipId, startFrame, endFrame },
  }));
  const referencesToCheck = takeReferenceChecks(bundle, productionId, scene).map((issue, i) => ({
    key: "reference:" + i, value: { kind: "take-reference", advisory: true, ...issue },
  }));
  const info = { sceneId, frameRate: productionFrameRate(production.meta), lastApproval: approved?.requestId ?? null,
    ...(temporary.length > 0 && { temporaryClips: temporary.length }),
    ...(approved && { finalReview: "blocked" }) };
  if (!capture.ok) return [
    { key: "scene", value: { ...info, status: "unavailable", reason: capture.reason } },
    ...(capture.layout?.unplaced ?? []).map(shot => ({ key: "unplaced:" + shot.shotId, value: {
      kind: "unplaced-shot", ...shot, repair: "Place the shot on Picture or review the scene layout.",
    } })),
    ...(capture.layout?.gaps ?? []).map((gap, i) => ({ key: "empty:" + i, value: {
      kind: "empty-picture", ...gap, repair: "Cover the empty frames on Picture or review the scene layout.",
    } })),
    ...(capture.pictureGaps ?? []).map((gap, i) => ({ key: `gap:${i}`, value: { kind: "picture-gap", ...gap } })),
    ...sounds, ...referencesToCheck,
  ];

  const { range } = capture;
  const played = animaticDecision(production, range);
  const current = approved && approved.digest === sha256(approved.snapshot)
    ? approvedTakeRange(production, bundle.artifacts, range, approved, played) : null;
  // Review today's mix without offering the old edit digest for a new order.
  const gap = approved && sceneFootageIssue(production, range);
  const final = approved && !gap ? finalSceneForReview(production, bundle.artifacts, range) : null;
  const mix = final?.ok ? final.mixRevision : undefined;
  const decision = current && !played.ok ? animaticDecision(production, current.range) : mix?.decision ?? played;
  const rows: ProductionReadRow[] = [{
    key: "scene", value: { ...info, startFrame: range.startFrame, endFrame: range.endFrame,
      status: current ? "approved" : approved ? "changed" : "unapproved",
      ...(gap && { footageIssue: { shotId: gap.shotId, frame: gap.frame, reason: gap.reason } }),
      ...(final?.ok && { finalReview: final.reviewed ? "reviewed" : "needed" }),
      ...(mix ? { changedMix: true } : decision.ok ? { editDigest: sha256(decision.snapshot) } : decision.issues.length ? {} : { reason: decision.reason }),
    },
  }];
  if (!decision.ok) decision.issues.forEach(({ reason, shotId, startFrame, endFrame }, i) => {
    rows.push({ key: `check:${i}`, value: { kind: "check", reason, shotId, startFrame, endFrame } });
  });
  for (const { performanceId, frames, reason } of decision.speechTrims) {
    rows.push({ key: "speech-trim:" + performanceId, value: { kind: "speech-trim", performanceId, cutFrames: frames, reason } });
  }
  // The Cut shows the two frames at the join. Keep the director's notes there.
  for (const { before, after, moved } of animaticContinuity(production, range)) {
    rows.push({ key: "continuity:" + after.clipId, value: { kind: "continuity", advisory: true,
      beforeShotId: before.shotId, shotId: after.shotId, startFrame: before.endFrame - 1,
      endFrame: after.startFrame + 1, changes: moved.length } });
  }
  rows.push(...sounds);
  (current ?? mix)?.pauses.forEach(pause => {
    rows.push({ key: `pause:${pause.clipId}:${pause.approvedFrame}`, value: { kind: "pause-revision", ...pause } });
  });
  // One returned movie may span a drawing and a Stage slot. Match by Cut clip.
  const playing = new Map(range.slots.map(slot => [slot.clipId, slot]));
  const references = current?.range ?? range;
  for (const original of references.slots) {
    if (canSuggestTake(original)) continue;
    const { finalStill, clipId, shotId, number, startFrame, endFrame } = playing.get(original.clipId)!;
    const bounds = { clipId, shotId, number, startFrame, endFrame };
    if (finalStill) rows.push({ key: "still:" + clipId, value: { kind: "final-still", ...bounds } });
    else rows.push({ key: "footage:" + clipId, value: { kind: "timing-only", picture: "footage", ...bounds } });
  }
  suggestTakeGroups(references, production.performances).forEach(({ slots, seconds }, i) => {
    rows.push({ key: `group:${i}`, value: { kind: "suggestion", happyWanSeconds: seconds,
      shots: slots.map(original => {
        const slot = playing.get(original.clipId)!;
        const { number, shotId, clipId, setUp, startFrame, endFrame } = slot;
        return { number, shotId, clipId, setUp, startFrame, endFrame,
          picture: slot.still ? "drawing" : isStagePicture(slot) ? "blockout" : "footage",
          ...(original.path !== slot.path ? { approvedReference: original.still ? "drawing" : "blockout" } : {}),
        };
      }),
    } });
  });
  return [...rows, ...referencesToCheck];
}

export function animaticFence(bundle: WorldBundle, productionId: string, sceneId: string) {
  return productionReadFence(animaticRows(bundle, productionId, sceneId));
}
