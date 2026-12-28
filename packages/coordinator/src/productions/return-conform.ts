import { readFile } from "node:fs/promises";
import {
  applyTimelineCommands, canonicalJson, captureAnimaticRange, retainedMediaPath, returnPictureChange,
  sourceLengthFramesFor, topviewReturnReview, type ClientMessage, type ProductionBundle,
} from "@arke-studio/contracts";
import { applyTakeAcceptance } from "../takes/review.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";
import { applyHumanTimelineCommand } from "./timeline.js";

type Request = Extract<ClientMessage, { kind: "apply-return-conform" }>;

/** SPEC-069 R-32–33. The inspected shift can change picture only. Rebuild
 * it under the same write gate that journals selections and Cut history. */
export async function applyReturnConform(store: WorldStore, request: Request) {
  const { productionId, sourceId, groupId, requestId, expectedDigest } = request;
  if (request.worldId !== store.worldId) throw new Error("Reopen the return’s world.");
  const current = (production?: ProductionBundle) => {
    const source = production?.takes.find(item => item.id === sourceId && !item.segment);
    const shotId = source?.coversShots[0];
    const review = production && source && shotId && topviewReturnReview(production, source, shotId, store.getBundle().artifacts);
    const change = production && review && returnPictureChange(production, review, groupId);
    if (!change || change.expectedDigest !== expectedDigest) {
      throw new Error("The proposed cuts, return or approved scene changed. Compare them again.");
    }
    return change;
  };
  const { commands, baseRevision } = current(store.getBundle().productions.find(item => item.meta.id === productionId));
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", commands, baseRevision, sourceFingerprint: "",
    requestId, label: "Use proposed cuts with approved sound" }, async production => {
    const { edits, switches, record, sourcePath, sourceHash, timelineHash, proposal } = current(production);
    const state = production.timeline;
    if (state?.status !== "ready") throw new Error("Save the Cut first.");
    const root = "productions/" + productionId + "/";
    const read = async (path: string) => readFile(await containedWorldFilePath(store.dir, root + path), "utf8");
    if (sha256(await read("timeline.json")) !== timelineHash ||
      canonicalJson(JSON.parse(await read("selections.json"))) !== canonicalJson(production.selections)) {
      throw new Error("Reload the changed Cut or selections before applying.");
    }
    if (sha256(record.snapshot) !== record.digest) throw new Error("Review the scene approval again.");
    const verify = async (path: string | null, hash: string) => {
      if (!path || !await hashContainedProductionMedia(store.dir, path, hash, store.closingSignal).catch(() => null)) {
        throw new Error("The return or approved media changed. Restore the original files first.");
      }
    };
    await verify(sourcePath, sourceHash);
    for (const item of record.media) {
      await verify(item.path, item.hash);
      await verify(retainedMediaPath(record, item.path), item.hash);
    }
    const artifacts = store.getBundle().artifacts;
    let selections = production.selections;
    for (const command of switches) {
      selections = applyTakeAcceptance(production, artifacts, selections, { ...command, at: store.now(), by: "user" }).selections;
    }
    const selected = { ...production, selections };
    const timeline = applyTimelineCommands(state.timeline, edits, { sourceLength: sourceLengthFramesFor(selected, artifacts),
      sources: { production: selected, artifacts }, effectAuthority: "human" });
    const before = captureAnimaticRange(production, artifacts, record.sceneId);
    const after = captureAnimaticRange({ ...selected, timeline: { ...state, timeline } }, artifacts, record.sceneId);
    if (!before.ok || !after.ok || before.range.startFrame !== after.range.startFrame || before.range.endFrame !== after.range.endFrame ||
      canonicalJson(before.range.plan.audio) !== canonicalJson(after.range.plan.audio)) {
      throw new Error("These cuts would change the approved sound or scene range. Keep the current edit.");
    }
    for (const part of proposal.slots) {
      const slot = after.range.slots.find(item => item.clipId === part.clipId);
      if (!slot || slot.sourceId !== sourceId || slot.startFrame !== after.range.startFrame + part.sceneStart ||
        slot.endFrame - slot.startFrame !== part.takeEnd - part.takeStart ||
        Math.abs(slot.sourceInSec * timeline.frameRate - part.takeStart) > 1e-6) {
        throw new Error("The selected segments do not cover the previewed frames.");
      }
    }
  });
}
