import type { ProductionBundle } from "./client-state.js";
import { returnCadence } from "./return-dialogue.js";
import { returnPictureChange } from "./return-picture-edit.js";
import { returnPictureAndVoices } from "./return-voices.js";
import { currentTakeChecks, TAKE_CHECKS } from "./take-checks.js";
import { currentTakeLook, type TakeLookKits } from "./take-looks.js";
import type { Take } from "./take.js";
import { topviewReturnReview } from "./topview-return.js";
import type { ArtifactSidecar } from "./artifact.js";

/** SPEC-069 R-31–35, R-68. Only the complete original order can take its
 * place without another decision. A correction, exception or changed pause
 * belongs in the existing comparison. Missing evidence never means a pass. */
export function checkedWorkingReturn(production: ProductionBundle, source: Take,
  world: TakeLookKits & { artifacts: readonly ArtifactSidecar[] }) {
  const changes = source.params.topviewScoreChanges;
  const first = source.coversShots[0];
  if (!first || source.segment || source.provider !== "topview" || source.qc?.status !== "clean" ||
    !Array.isArray(changes) || changes.length || source.cost.actualMicroUsd === null) return null;
  const review = topviewReturnReview(production, source, first, world.artifacts);
  if (!review?.remake || !review.picture || typeof review.info?.hasAudio !== "boolean" || !review.mapping || review.mapping.reason ||
    review.editCutCount !== review.slots.length - 1 ||
    review.picture.samples.some(item => !item.counts || item.finding || item.records.length)) return null;
  const { request } = review.decision;
  const tail = request.sound === "checked-return-or-master" ? review.tailSlip : 0;
  if (review.findings.length && !tail) return null;
  const shots = review.slots.map(slot => review.slots.length === 1 ? source :
    production.takes.find(item => item.id === slot.segmentId));
  const ids = new Set([source.id, ...shots.map(take => take?.id)]);
  if (production.reviews.some(row => ids.has(row.takeId)) || production.feedback?.some(row => ids.has(row.takeId))) return null;
  let waiting = false;
  for (const [i, take] of shots.entries()) {
    const shotId = review.slots[i]!.shotId;
    if (!take || take.jobId !== source.jobId || take.coversShots[0] !== shotId ||
      (take !== source && take.segment?.passTakeId !== source.id)) return null;
    const part = take === source ? review : topviewReturnReview(production, take, shotId, world.artifacts);
    if (!part?.onlyOffsets || (part.issues.length && !tail)) return null;
    const checks = currentTakeChecks(production, take);
    if (checks && (checks.takeId !== take.id || checks.shotId !== shotId ||
      checks.items.length + checks.skipped.length !== TAKE_CHECKS.length ||
      checks.items.some(item => item.result !== "pass") || checks.skipped.some(item => item.reason === "unavailable") ||
      !checks.items.some(item => item.id === "cuts-inside"))) return null;
    // Counts can miss a substitution or an impossible entrance. Keep the
    // visual assessment tied to the same trim, shot direction and cast photos.
    const look = currentTakeLook(production, take, world);
    if (look && (look.takeId !== take.id || look.shotId !== shotId || look.sourceHash !== source.mediaHash ||
      look.performance.answer !== "plays" || look.presence.answer !== "throughout" || look.places?.answer !== "as-placed" ||
      look.likeness?.answer !== "matches" || !look.likenessPhotos || look.set?.answer !== "holds" ||
      look.light.answer !== "holds" || look.camera.answer !== "as-written")) return null;
    if (!checks || !look) waiting = true;
  }
  if (waiting) return "waiting" as const;
  const { dialogue } = review;
  if (review.info.hasAudio && (dialogue.unavailable || dialogue.differences.length ||
    dialogue.heard.some(word => word.probability < .5) || returnCadence(dialogue).size)) return null;
  const groupId = review.slots[0]!.clipId;
  if (request.sound === "checked-return-or-master") {
    const pair = returnPictureAndVoices(production, world.artifacts, source.id);
    if (!pair || pair.checked.pauses.length || pair.proposal.moves.length) return null;
    // A group uses its measured cuts. A single shot uses the measured
    // line. Extra footage beyond the ordered tail needs manual review.
    const slip = pair.proposal.sourceIn + pair.shift;
    if (slip < 0 || slip > request.tailFrames || (shots.length > 1 && slip !== tail) ||
      dialogue.cues.some(cue => !cue.master || cue.master.firstWordFrame + slip !== cue.firstWordFrame)) return null;
    return { groupId: pair.groupId, expectedDigest: pair.expectedDigest, sound: "picture-and-take" as const };
  }
  const single = shots.length === 1;
  const change = returnPictureChange(production, review, groupId, single ? 0 : undefined);
  if (!change || change.proposal.moves.length || change.proposal.sourceIn || change.switches.length !== shots.length) return null;
  return { groupId, expectedDigest: change.expectedDigest, ...(single && { sourceInFrame: 0 }) };
}
