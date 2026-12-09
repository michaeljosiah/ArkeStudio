import { deriveCut, isCutRangeFingerprint, orderedShots, sortScenes, type ProductionBundle } from "@arke-studio/contracts";
import type { ExportState } from "./store/takes.js";

/** Use the same playable entries that the timeline assembler places. A song is assembled on its own clock. */
export function firstAssemblyScene(production: ProductionBundle) {
  if (production.spine !== null || production.timeline?.status === "invalid") return null;
  const playable = new Set(deriveCut(production).entries.filter(entry => entry.media !== null).map(entry => `${entry.sceneNumber}/${entry.shot.id}`));
  if (playable.size === 0) return null;
  for (const scene of sortScenes(production.scenes)) {
    const shots = orderedShots(scene);
    const ready = shots.filter(shot => playable.has(`${scene.number}/${shot.id}`)).length;
    if (ready > 0) return { id: scene.id, title: scene.title, number: scene.number, ready, shots: shots.length };
  }
  return null;
}

/** Only a finished, whole-production film can attest to this delivery. Export ids are sortable ULIDs. */
export function latestFilmReceipt(exports: Record<string, ExportState>, worldId: string, productionId: string) {
  return Object.entries(exports).filter(([, entry]) =>
    entry.worldId === worldId && entry.productionId === productionId && entry.status === "done" && !!entry.output &&
    entry.episodeId === undefined && !isCutRangeFingerprint(entry.sourceFingerprint) &&
    (entry.deliveryKind === "video" || (entry.deliveryKind === undefined && entry.output.toLowerCase().endsWith(".mp4"))),
  ).sort(([left], [right]) => right.localeCompare(left))[0]?.[1];
}
