import { filmReturnSources, type ProductionBundle, type RenderPlan } from "@arke-studio/contracts";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";

/** Do not treat a cached probe or a review of the old bytes as evidence
 * about a file replaced since the last scan. Check before starting FFmpeg. */
export async function returnMediaRefusal(store: WorldStore, production: ProductionBundle, plan: RenderPlan) {
  for (const { path, id, hash } of filmReturnSources(production, plan)) {
    if (!hash) return `No original file hash for ${id}. Replace this return before exporting.`;
    const actual = await hashContainedProductionMedia(store.dir, path, hash, store.closingSignal).catch(() => null);
    store.closingSignal.throwIfAborted();
    if (actual?.sourceHash !== hash) return `Could not verify ${id}. Restore the original return or choose another take.`;
  }
  return null;
}
