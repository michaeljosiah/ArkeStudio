import { readFile } from "node:fs/promises";
import {
  canonicalJson, parseReturnSyncReviews, returnSyncIntervals, ReturnSyncReviewSchema, ReviewReturnSyncSchema,
  topviewReturnReview, type ClientMessage,
} from "@arke-studio/contracts";
import { containedWorldFilePath } from "../world/contained-file.js";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";

type Request = Extract<ClientMessage, { kind: "review-return-sync" }>;

/** SPEC-069 R-35. Rebuild the watched interval from the owned world.
 * The decision changes neither the edit nor any other approval. */
export async function reviewReturnSync(store: WorldStore, input: Request) {
  const { kind: _kind, worldId, ...request } = ReviewReturnSyncSchema.parse(input);
  if (store.worldId !== worldId) throw new Error("Reopen the return’s world.");
  return store.gateOp(async () => {
    const world = store.getBundle();
    const production = world.productions.find(item => item.meta.id === request.productionId);
    if (!production) throw new Error("Reopen the production.");
    const path = `productions/${request.productionId}/return-sync.jsonl`;
    const file = await containedWorldFilePath(store.dir, path, true);
    const raw = await readFile(file, "utf8").catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    const records = production.returnSyncReviews ?? [];
    if (canonicalJson(parseReturnSyncReviews(raw ?? "", request.productionId)) !== canonicalJson(records)) {
      throw new Error("Reload or repair the sync review history first.");
    }
    const prior = records.find(row => row.requestId === request.requestId);
    const row = ReturnSyncReviewSchema.parse({ ...request, format: 1, ts: prior?.ts ?? store.now(), by: "user" });
    if (prior) {
      if (canonicalJson(row) !== canonicalJson(prior)) throw new Error("This review ID was already used.");
      return;
    }
    const { interval } = request;
    const source = production.takes.find(take => take.id === interval.sourceId && !take.segment);
    const shot = source?.coversShots[0];
    const review = source && shot && topviewReturnReview(production, source, shot, world.artifacts);
    const passage = review && returnSyncIntervals(review, records).find(item =>
      canonicalJson(item.interval) === canonicalJson(interval));
    if (!review || !review.sourcePath || !passage) {
      throw new Error("The take, timing or approved reading changed. Review the current passage.");
    }
    const last = passage.latest;
    if ((last?.requestId ?? null) !== request.previousId) throw new Error("Another sync decision was recorded. Reload the passage.");
    const decided = !!last && last.decision.kind !== "reopen";
    if ((request.decision.kind === "reopen") !== decided) throw new Error("Check whether the passage is open for review.");
    if ("mouth" in request.decision && request.decision.mouth) {
      for (const edge of ["first", "last"] as const) {
        const mark = request.decision.mouth[edge];
        if (mark && (mark.source < passage.picture.start || mark.source >= passage.picture.end ||
          mark.master !== passage.master[edge])) throw new Error("Check the visible frames against the current shot and reading.");
      }
    }
    await hashContainedProductionMedia(store.dir, review.sourcePath, interval.sourceHash, store.closingSignal);
    await hashContainedProductionMedia(store.dir, passage.masterPath, interval.masterHash, store.closingSignal);
    await store.commitUnserialised({ kind: "review-return-sync", source: "user", requestId: request.requestId,
      files: [{ path, action: raw === null ? "create" : "replace", baseHash: raw === null ? null : sha256(raw),
        content: (raw ?? "") + JSON.stringify(row) + "\n" }] });
  }, () => null, { finalWrite: "commit" });
}
