import type { ArtifactSidecar } from "./artifact.js";
import type { ProductionBundle } from "./client-state.js";
import type { Take } from "./take.js";
import { orderedShots } from "./scene-flow.js";

export interface ActiveShotFrame {
  kind: "own" | "boundary" | "legacy";
  id: string;
  path: string;
  artifact?: ArtifactSidecar;
}

/** SPEC-036 R-20, SPEC-051 R-40. Review history records past choices. The current
 * slot, including an explicitly emptied one, decides what the shot can open on. */
export function activeShotFrame(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], shotId: string,
  index?: {takes:ReadonlyMap<string, Take>; artifacts:ReadonlyMap<string, ArtifactSidecar>; superseded:ReadonlySet<string>}): ActiveShotFrame | null {
  const selection = production.selections[shotId];
  if (!selection) return null;
  if (selection.startFrameArtifactId === undefined) {
    const take = selection.acceptedTakeId && (index ? index.takes.get(selection.acceptedTakeId) : production.takes.find(candidate => candidate.id === selection.acceptedTakeId));
    // A legacy selection can reuse a frame made for another shot in this production.
    return take && (take.kind === "frame" || take.kind === "still") && !take.boardSheetParent && take.media && /^[^/\\]+$/.test(take.media)
      ? {kind:"legacy", id:take.id, path:`productions/${production.meta.id}/takes/${take.id}/${take.media}`} : null;
  }
  if (selection.startFrameArtifactId === null) return null;
  const image = index ? index.artifacts.get(selection.startFrameArtifactId) : artifacts.find(item => item.id === selection.startFrameArtifactId);
  if (!image || image.retiredAt || (image.production && image.production !== production.meta.id) ||
    image.kind !== "image" || !/^[^/\\]+$/.test(image.file) || (index ? index.superseded.has(image.id) : artifacts.some(item => item.supersedes === image.id))) return null;
  if (image.boundaryExtraction) {
    // A boundary still from a neighbouring take travels only when asked for and
    // when the take it was cut from still opens this cut (SPEC-019 R-50).
    const source = image.boundaryExtraction.sourceTakeId;
    const opensOnSource = production.scenes.some(scene => {
      const shots = orderedShots(scene), index = shots.findIndex(shot => shot.id === shotId);
      return index > 0 && shots[index]!.continuity?.openOnPrevious === true && production.selections[shots[index - 1]!.id]?.acceptedTakeId === source;
    });
    if (!opensOnSource) return null;
  }
  return {kind:image.boundaryExtraction ? "boundary" : "own", id:image.id, path:`artifacts/${image.file}`, artifact:image};
}
