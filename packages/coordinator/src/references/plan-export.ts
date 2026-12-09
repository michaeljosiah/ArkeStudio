import { planPrintPositions, type ArtifactSidecar, type ClientMessage } from "@arke-studio/contracts";
import { isDeepStrictEqual } from "node:util";
import { artifactShortHash } from "../artifacts/short-hash.js";
import { verifyArtifact } from "../queue/verify.js";
import type { WorldStore } from "../world/store.js";
import { decodePngAsync } from "./png-runner.js";

/** The renderer supplies a still. The coordinator owns the target, identity, and atomic filing. */
export async function filePlanExport(store: WorldStore, msg: Extract<ClientMessage, { kind: "export-place-plan" }>, now: string): Promise<string> {
  const bytes = Buffer.from(msg.png, "base64");
  if (verifyArtifact({ name: "plan.png", contentType: "image/png", data: bytes })) {
    throw new Error("The exported plan is not a complete PNG.");
  }
  const decoded = await decodePngAsync(bytes, 3200 * 3200, store.closingSignal);
  if (Math.max(decoded.width, decoded.height) !== 3200) {
    throw new Error("The plan must be a PNG with a 3200 px long side.");
  }
  const id = `ar_${msg.requestId}`, hash = artifactShortHash(bytes);
  const target = msg.scene;
  const links = target ? [target.productionId, target.sceneId] : [msg.sheetId];
  const file = `plan-${msg.sheetId}-${msg.requestId}.png`;
  const producedBy = `place-plan:${msg.sheetId}@v${msg.setVersion}`;
  return store.gateOp(async () => {
    const bundle = store.getBundle();
    const existing = bundle.artifacts.find(a => a.id === id);
    if (existing) {
      if (existing.file !== file || existing.hash !== hash || existing.origin.by !== "system" || existing.origin.producedBy !== producedBy ||
          existing.production !== target?.productionId || JSON.stringify(existing.links) !== JSON.stringify(links)) {
        throw new Error("That export request has already been used.");
      }
      return id;
    }
    const plan = bundle.placePlans.find(p => p.sheetId === msg.sheetId);
    const place = bundle.sheets.find(s => s.id === msg.sheetId && s.type === "location");
    const production = target && bundle.productions.find(p => p.meta.id === target.productionId);
    const scene = production?.scenes.find(s => s.id === target?.sceneId);
    if (!place || (target && (!scene || scene.inherits?.location !== place.id || scene.version !== target.version)) ||
        (plan?.version ?? scene?.blocking?.version) !== msg.setVersion || !isDeepStrictEqual(planPrintPositions(plan?.positions ?? []), msg.positions)) {
      throw new Error("The plan changed. Open it again before exporting.");
    }
    const sidecar: ArtifactSidecar = { id, file, kind: "image", hash, created: now, links,
      ...(target ? { production: target.productionId } : {}), origin: { by: "system", producedBy } };
    await store.commitUnserialised({ kind: "place-plan-export", source: "form", files: [
      { path: `artifacts/${file}`, action: "create", encoding: "base64", content: msg.png, baseHash: null },
      { path: `artifacts/${file}.json`, action: "create", content: JSON.stringify(sidecar, null, 2) + "\n", baseHash: null },
    ] });
    return id;
  });
}
