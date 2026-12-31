import {
  animaticContinuity, animaticDecision, approvedTakeRange, canSuggestTake, captureAnimaticRange, finalSceneForReview, isStagePicture, latestAnimatic,
  productionFrameRate, productionShape, sceneFootageIssue, suggestTakeGroups, temporaryAudio, type WorldBundle,
} from "@arke-studio/contracts";
import { sha256 } from "../world/text-files.js";
import { productionReadFence, type ProductionReadRow } from "./production-reads.js";

/** A planning read. Never a scene edit receipt, proof of retained bytes or permission to send. */
export const animaticTargetId = (productionId: string, sceneId: string) => `${productionId}:${sceneId}:animatic`;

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
    ...sounds,
  ];

  const { range } = capture;
  const played = animaticDecision(production, range);
  const current = approved && approved.digest === sha256(approved.snapshot)
    ? approvedTakeRange(production, bundle.artifacts, range, approved, played) : null;
  // As in the Cut, checked movie voices can play while the approved guides
  // still supply the next Take Score. Only a verified replacement qualifies.
  const decision = current && !played.ok ? animaticDecision(production, current.range) : played;
  // Check what plays on the Cut. The range rebuilt for the next take can still contain drawings.
  const gap = approved && sceneFootageIssue(production, range);
  const final = current && !gap ? finalSceneForReview(production, bundle.artifacts, range) : null;
  const rows: ProductionReadRow[] = [{
    key: "scene", value: { ...info, startFrame: range.startFrame, endFrame: range.endFrame,
      status: current ? "approved" : approved ? "changed" : "unapproved",
      ...(gap && { footageIssue: { shotId: gap.shotId, frame: gap.frame, reason: gap.reason } }),
      ...(final?.ok && { finalReview: final.reviewed ? "reviewed" : "needed" }),
      ...(decision.ok ? { editDigest: sha256(decision.snapshot) } : decision.issues.length ? {} : { reason: decision.reason }),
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
  current?.pauses.forEach(pause => {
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
  return rows;
}

export function animaticFence(bundle: WorldBundle, productionId: string, sceneId: string) {
  return productionReadFence(animaticRows(bundle, productionId, sceneId));
}
