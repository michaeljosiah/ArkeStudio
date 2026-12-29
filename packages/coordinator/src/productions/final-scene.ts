import { readFile } from "node:fs/promises";
import {
  canonicalJson, captureAnimaticRange, finalSceneForReview, FinalSceneReviewSchema, parseFinalSceneReviews, type ClientMessage,
} from "@arke-studio/contracts";
import { containedWorldFilePath } from "../world/contained-file.js";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";

/** A final viewing never replaces an animatic approval or edits the film.
 * Recompute the watched range and check its physical sources under the world gate. */
export async function reviewFinalScene(store: WorldStore, request: Extract<ClientMessage, { kind: "review-final-scene" }>) {
  const { worldId, productionId, sceneId, requestId, expectedDigest } = request;
  if (store.worldId !== worldId) throw new Error("Reopen the scene’s world.");
  return store.gateOp(async () => {
    const world = store.getBundle();
    const production = world.productions.find(item => item.meta.id === productionId);
    if (!production) throw new Error("Reopen the production.");
    const path = `productions/${productionId}/final-scene-reviews.jsonl`;
    const file = await containedWorldFilePath(store.dir, path, true);
    const raw = await readFile(file, "utf8").catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    const history = parseFinalSceneReviews(raw ?? "", productionId);
    if (canonicalJson(history) !== canonicalJson(production.finalSceneReviews ?? [])) {
      throw new Error("Reload or repair the final review history first.");
    }
    const prior = history.find(record => record.requestId === requestId);
    if (prior) {
      if (prior.sceneId !== sceneId || prior.digest !== expectedDigest) throw new Error("This review ID was already used.");
      return;
    }
    const capture = captureAnimaticRange(production, world.artifacts, sceneId);
    if (!capture.ok) throw new Error(capture.reason);
    const { range } = capture;
    const review = finalSceneForReview(production, world.artifacts, range);
    if (!review.ok) throw new Error(review.reason);
    if (review.previousId !== request.previousId || review.digest !== expectedDigest) {
      throw new Error("The scene or its review changed. Watch the saved Cut again.");
    }
    if (review.reviewed) return;
    for (const [source, hash] of review.media) {
      await hashContainedProductionMedia(store.dir, source, hash, store.closingSignal);
    }
    const record = FinalSceneReviewSchema.parse({ format: 1, requestId, productionId, sceneId, by: "user", ts: store.now(),
      startFrame: range.startFrame, endFrame: range.endFrame, approvalId: review.approvalId, digest: review.digest });
    await store.commitUnserialised({ kind: "review-final-scene", source: "user", requestId,
      files: [{ path, action: raw === null ? "create" : "replace", baseHash: raw === null ? null : sha256(raw),
        content: (raw ?? "") + JSON.stringify(record) + "\n" }] });
  }, () => null, { finalWrite: "commit" });
}
