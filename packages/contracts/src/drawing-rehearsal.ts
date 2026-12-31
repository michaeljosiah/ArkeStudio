import type { ArtifactSidecar } from "./artifact.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { productionShape } from "./production-shape.js";
import { animaticPictures } from "./render-plan.js";
import { singleShotClip } from "./return-picture-edit.js";
import { sha256Hex } from "./sha256.js";
import { activeShotFrame } from "./shot-frame.js";
import type { AnimaticRange } from "./take-timing.js";

function takeSteersAnotherShot(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], takeId: string) {
  const openings = new Set(artifacts.filter(item => item.boundaryExtraction?.sourceTakeId === takeId).map(item => item.id));
  const continuations = new Set(production.takes.filter(item => item.continuedFrom === takeId).map(item => item.id));
  return Object.values(production.selections).some(other => other.startFrameTakeId === takeId ||
    (other.startFrameArtifactId && openings.has(other.startFrameArtifactId)) ||
    (other.acceptedTakeId && continuations.has(other.acceptedTakeId)));
}

/** A drawing may stand in for one ordinary, muted take. Never break a
 * continuation, a reviewed return or another use of the same shot. */
export function drawingRehearsal(production: ProductionBundle, artifacts: readonly ArtifactSidecar[],
  range: AnimaticRange, clipId: string) {
  const state = production.timeline;
  const shape = productionShape(production.meta);
  const slot = range.slots.find(item => item.clipId === clipId);
  if (!slot || slot.still || production.spine || state?.status !== "ready" || shape.medium !== "video" ||
    (shape.kind !== "film" && !shape.isEpisodic)) return null;
  const { shotId } = slot;
  const before = production.selections[shotId];
  const take = production.takes.find(item => item.id === before?.acceptedTakeId);
  if (!before || !take?.mediaHash || take.id !== slot.sourceId || take.kind !== "clip" || take.segment ||
    take.continuedFrom || take.params.topviewDecision || take.coversShots.length !== 1 || take.coversShots[0] !== shotId) return null;
  const clip = singleShotClip(state.timeline, shotId, clipId, slot.endFrame - slot.startFrame);
  if (clip?.source.kind !== "shot" || clip.source.animaticBlockoutId || clip.source.finalStillId) return null;
  if (clip.audio !== "mute") return { reason: "Check the take’s sound and mute it on Picture before rehearsing." };
  const drawing = activeShotFrame(production, artifacts, shotId);
  if (drawing?.kind !== "own" || !drawing.artifact) return { reason: "Choose a drawing on this shot first." };
  if (takeSteersAnotherShot(production, artifacts, take.id)) {
    return { reason: "Another shot uses this take. Check its opening frame or continuation first." };
  }
  const after = { ...before, acceptedTakeId: null, trimInSec: 0 };
  const selections = { ...production.selections, [shotId]: after };
  const choice = animaticPictures({ ...production, selections }, artifacts, state.timeline).choices.get(clipId);
  if (choice?.drawingId !== drawing.id) return null;
  const media = [{ path: slot.path, hash: take.mediaHash }, { path: drawing.path, hash: drawing.artifact.hash }];
  const digest = "sha256:" + sha256Hex(canonicalJson({ before, slot, media, choice, revision: state.timeline.revision }));
  const command = { kind: "choose-animatic-picture", picture: "drawing", clipId: clip.id, drawingId: drawing.id,
    blockoutId: choice.blockoutId, setAside: { sceneId: range.sceneId, digest } } as const;
  return { command, change: { shotId, before, after }, media, drawing: drawing.path };
}
