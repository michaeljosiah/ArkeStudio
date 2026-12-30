import { readFile } from "node:fs/promises";
import {
  canonicalJson, FindingReviewSchema, findingWindow, parseFindingReviews, returnSpeakerCue, ReviewFindingSchema, topviewReturnReview, type ClientMessage,
} from "@arke-studio/contracts";
import { containedWorldFilePath } from "../world/contained-file.js";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";

type Request = Extract<ClientMessage, { kind: "review-return-finding" }>;

/** SPEC-069 R-68. A decision about one measured event only. No selection,
 * take edit, delivery approval, queue or ledger operation belongs here. */
export async function reviewReturnFinding(store: WorldStore, input: Request) {
  const { kind: _kind, worldId, ...request } = ReviewFindingSchema.parse(input);
  if (store.worldId !== worldId) throw new Error("Reopen the return’s world.");
  return store.gateOp(async () => {
    const world = store.getBundle();
    const production = world.productions.find(item => item.meta.id === request.productionId);
    if (!production) throw new Error("Reopen the production.");
    const path = `productions/${request.productionId}/return-reviews.jsonl`;
    const file = await containedWorldFilePath(store.dir, path, true);
    const raw = await readFile(file, "utf8").catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    const records = production.findingReviews ?? [];
    if (canonicalJson(parseFindingReviews(raw ?? "", request.productionId)) !== canonicalJson(records)) {
      throw new Error("Reload or repair the return review history first.");
    }
    const prior = records.find(row => row.requestId === request.requestId);
    const row = FindingReviewSchema.parse({ ...request, format: 1, ts: prior?.ts ?? store.now(), by: "user" });
    if (prior) {
      if (canonicalJson(row) !== canonicalJson(prior)) throw new Error("This review ID was already used.");
      return;
    }
    const source = production.takes.find(take => take.id === request.sourceId && !take.segment);
    const shot = source?.coversShots[0];
    const review = source && shot ? topviewReturnReview(production, source, shot, world.artifacts) : null;
    const target = request.decision.kind === "reopen" ? review?.reopenFinding : review?.retake;
    if (!review?.picture || !target || review.picture.sourceHash !== request.sourceHash ||
      target.record.requestId !== request.approvalId || target.record.digest !== request.approvalDigest) {
      throw new Error("The source or approved scene changed. Review the current take.");
    }
    const { decision } = request;
    const sample = review.picture.samples.find(item => item.at === request.at && (decision.kind === "flag"
      ? request.finding === "change" && item.canFlag : item.finding === request.finding));
    if (!sample) throw new Error("This finding is no longer on the measured strip.");
    if (decision.kind === "flag" && decision.issue === "wrong-speaker" && !returnSpeakerCue(review.dialogue, sample.frame)) {
      throw new Error("Choose a frame with one dialogue line to check the speaker.");
    }
    if ((sample.records.at(-1)?.requestId ?? null) !== request.previousId) {
      throw new Error("Another decision was recorded. Review the latest finding.");
    }
    if (decision.kind !== "reopen") {
      const window = findingWindow(sample.at, review.picture.durationSec);
      if (sample.excepted || decision.startSec !== window.startSec || decision.endSec !== window.endSec) {
        throw new Error("Watch the full interval before recording a decision.");
      }
    } else if (!sample.excepted) throw new Error("This finding is already open.");
    await store.commitUnserialised({ kind: "review-return-finding", source: "user", requestId: request.requestId,
      files: [{ path, action: raw === null ? "create" : "replace", baseHash: raw === null ? null : sha256(raw),
        content: (raw ?? "") + JSON.stringify(row) + "\n" }] });
  }, () => null, { finalWrite: "commit" });
}
