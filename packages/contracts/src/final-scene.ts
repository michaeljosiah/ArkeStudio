import type { ProductionBundle } from "./client-state.js";
import { retimedSourceFrames } from "./editor-clip-speed.js";
import type { AnimaticRange } from "./take-timing.js";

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
