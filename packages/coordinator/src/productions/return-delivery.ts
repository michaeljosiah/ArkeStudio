import { filmReturnSources, type ProductionBundle, type RenderPlan } from "@arke-studio/contracts";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";

/** Do not treat a cached probe or a review of the old bytes as evidence
 * about a file replaced since the last scan. */
async function checkSources(store: WorldStore, sources: ReturnType<typeof filmReturnSources>) {
  for (const { path, id, hash } of sources) {
    if (!hash) return `No original file hash for ${id}. Replace this return before exporting.`;
    const actual = await hashContainedProductionMedia(store.dir, path, hash, store.closingSignal).catch(() => null);
    store.closingSignal.throwIfAborted();
    if (actual?.sourceHash !== hash) return `Could not verify ${id}. Restore the original return or choose another take.`;
  }
  return null;
}

export function returnMediaRefusal(store: WorldStore, production: ProductionBundle, plan: RenderPlan) {
  return checkSources(store, filmReturnSources(production, plan));
}

/** Several shots can share one measured movie. Verify it only once, under
 * the write gate. Leave older takes without picture checks alone. */
export function returnSelectionRefusal(store: WorldStore, production: ProductionBundle, takeIds: readonly string[]) {
  const originals = new Set(takeIds.map(id => production.takes.find(take => take.id === id)?.segment?.passTakeId ?? id));
  const sources = production.takes.flatMap(take => {
    if (!originals.has(take.id) || take.provider !== "topview" || take.params.topviewPicture === undefined) return [];
    const path = `productions/${production.meta.id}/takes/${take.id}/${take.media}`;
    return [{ path, id: take.id, hash: take.mediaHash }];
  });
  return checkSources(store, sources);
}
