import {
  canonicalJson, captureAnimaticRange, masterTracks, retainedMediaPath, returnPictureAndVoices, returnPictureChange,
  returnSpeechFrames, returnSyncIntervals, returnVoiceChange, topviewReturnReview, verifiedVoiceClips,
  type ClientMessage, type ProductionBundle,
} from "@arke-studio/contracts";
import { hashContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { sha256 } from "../world/text-files.js";
import { applyHumanTimelineCommand, applyTimelineCommand, applyWorkingReturnBatch } from "./timeline.js";

type Request = Extract<ClientMessage, { kind: "apply-return-conform" }>;

async function verify(store: WorldStore, path: string | null, hash: string) {
  if (!path || !await hashContainedProductionMedia(store.dir, path, hash, store.closingSignal).catch(() => null)) {
    throw new Error("The return or approved media changed. Restore the original files first.");
  }
}

/** Use the same fenced placement route as a selected performance. A
 * client can choose the source, never author a replacement clip. */
async function applyVoices(store: WorldStore, request: Request) {
  const { sourceId, productionId, requestId, expectedDigest, sound } = request;
  const current = (production?: ProductionBundle) => {
    const change = production && returnVoiceChange(production, store.getBundle().artifacts, sourceId);
    if (!change || request.groupId !== change.groupId || change.expectedDigest !== expectedDigest || change.sound !== sound) {
      throw new Error("The Cut, words or take changed. Review the dialogue again.");
    }
    return change;
  };
  const { commands, baseRevision } = current(store.getBundle().productions.find(item => item.meta.id === productionId));
  await applyTimelineCommand(store, productionId, { kind: "commands", commands, baseRevision, sourceFingerprint: "",
    requestId, label: request.groupId === "dialogue-pause" ? "Use take dialogue with reviewed pause"
      : sound === "take" ? "Use checked take dialogue" : "Restore master dialogue" }, async production => {
    const { checked, timelineHash } = current(production);
    await verify(store, "productions/" + productionId + "/timeline.json", timelineHash);
    for (const command of commands) {
      if (command.kind !== "place" || command.clip.source.kind !== "performance") continue;
      const source = command.clip.source;
      const read = production.performances.find(item => item.id === source.performanceId);
      if (!read || read.provenance.outputHash !== source.sourceHash) throw new Error("Restore the original master first.");
      await verify(store, "productions/" + productionId + "/performances/" + read.id + "/" + read.file, source.sourceHash);
    }
    if (!checked) return;
    const { record } = checked;
    if (sha256(record.snapshot) !== record.digest) throw new Error("Review the scene approval again.");
    await verify(store, checked.sourcePath, checked.sourceHash);
    for (const item of record.media) await verify(store, retainedMediaPath(record, item.path), item.hash);
  });
}

/** SPEC-069 R-32–35. Rebuild the inspected placement under the same write
 * gate that journals selections and Cut history. */
export async function applyReturnConform(store: WorldStore, request: Request, working?: (production: ProductionBundle) => Promise<boolean>) {
  const { productionId, sourceId, groupId, requestId, expectedDigest } = request;
  if (request.worldId !== store.worldId) throw new Error("Reopen the return’s world.");
  if (request.sound && request.sourceInFrame !== undefined &&
    (request.sound !== "picture-and-take" || groupId === "dialogue" || groupId === "dialogue-pause")) {
    throw new Error("Review the picture slot separately from the dialogue.");
  }
  if (request.sound === "take" || request.sound === "master") return applyVoices(store, request);
  const current = (production?: ProductionBundle) => {
    if (request.sound === "picture-and-take") {
      const slot = request.sourceInFrame === undefined ? undefined : { clipId: groupId, start: request.sourceInFrame };
      const pair = production && returnPictureAndVoices(production, store.getBundle().artifacts, sourceId, slot);
      if (!pair || pair.groupId !== groupId || pair.expectedDigest !== expectedDigest) {
        throw new Error("The Cut, words or take changed. Compare the picture and dialogue again.");
      }
      return pair;
    }
    const source = production?.takes.find(item => item.id === sourceId && !item.segment);
    const shotId = source?.coversShots[0];
    const review = production && source && shotId && topviewReturnReview(production, source, shotId, store.getBundle().artifacts);
    const change = production && review && returnPictureChange(production, review, groupId, request.sourceInFrame);
    if (!change || change.expectedDigest !== expectedDigest) {
      throw new Error("The proposed cuts, return or approved scene changed. Compare them again.");
    }
    return { ...change, shift: 0, checked: null };
  };
  const { commands, baseRevision, proposal } = current(store.getBundle().productions.find(item => item.meta.id === productionId));
  const label = working ? "Place checked take for final review" : request.sound === "picture-and-take" ? "Use picture and checked dialogue"
    : request.sourceInFrame !== undefined ? "Use slot with approved sound"
    : proposal.moves.length ? "Use proposed cuts with approved sound" : "Use matching shots with approved sound";
  const apply = working ? applyWorkingReturnBatch : applyHumanTimelineCommand;
  await apply(store, productionId, { kind: "commands", commands, baseRevision, sourceFingerprint: "",
    requestId, label, reviewedConform: true }, async (production, timeline, selections, hash) => {
    const { switches, record, sourcePath, sourceHash, timelineHash, proposal, shift, checked, shiftedMaster } = current(production);
    const state = production.timeline;
    if (state?.status !== "ready" || hash !== timelineHash) throw new Error("Reload the changed Cut before applying.");
    const expected = { ...production.selections };
    for (const { shotId, takeId } of switches) {
      expected[shotId] = { trimInSec: 0, ...expected[shotId], acceptedTakeId: takeId };
    }
    if (canonicalJson(expected) !== canonicalJson(selections)) {
      throw new Error("This would change another selection. Keep the current edit.");
    }
    if (sha256(record.snapshot) !== record.digest) throw new Error("Review the scene approval again.");
    await verify(store, sourcePath, sourceHash);
    for (const item of record.media) {
      await verify(store, item.path, item.hash);
      await verify(store, retainedMediaPath(record, item.path), item.hash);
    }
    const artifacts = store.getBundle().artifacts;
    const before = captureAnimaticRange(production, artifacts, record.sceneId);
    const placed = { ...production, selections, timeline: { ...state, timeline } };
    const after = captureAnimaticRange(placed, artifacts, record.sceneId);
    if (!after.ok) throw new Error(after.reason);
    const slippedGroup = !checked && proposal.slots.length > 1 && !proposal.moves.length && proposal.sourceIn > proposal.plannedIn;
    if (shiftedMaster || slippedGroup) {
      // The sync panel and delivery must be able to recover every master
      // under the new source frames before we commit the switch.
      const pass = placed.takes.find(take => take.id === sourceId);
      const review = pass && topviewReturnReview(placed, pass, proposal.slots[0]!.shotId, artifacts);
      if (review?.conform?.sourceIn !== proposal.sourceIn) throw new Error("Compare the new picture frames again.");
      const intervals = returnSyncIntervals(review);
      for (const part of proposal.slots) {
        const slot = { sceneStart: part.sceneStart, plannedIn: part.takeStart, duration: part.takeEnd - part.takeStart };
        const voices = after.range.plan.audio.filter(item => item.role === "dialogue" && returnSpeechFrames(slot, item, timeline.frameRate));
        const passages = intervals.filter(row => row.interval.clipId === part.clipId);
        if ((shiftedMaster && !passages.length) || passages.length !== voices.length) {
          throw new Error("Review the master against the new picture frames before placing this shot.");
        }
      }
    }
    let comparison = after.range;
    if (checked) {
      const verified = verifiedVoiceClips(placed, artifacts, after.range.plan);
      if (!verified || [...checked.voices.keys()].some(id => !verified.has(id))) {
        throw new Error("Check every line against the placed picture before using this dialogue.");
      }
      // Remove only this pass's dialogue and slip for comparison. All other
      // sound must still match what played before this edit.
      const tracks = masterTracks(placed, timeline, sourceId);
      const masters = captureAnimaticRange({ ...placed, timeline: { ...state, timeline: { ...timeline, tracks } } }, artifacts, record.sceneId);
      if (!masters.ok) throw new Error(masters.reason);
      comparison = masters.range;
    }
    if (!before.ok || before.range.startFrame !== after.range.startFrame || before.range.endFrame !== after.range.endFrame ||
      canonicalJson(before.range.plan.audio) !== canonicalJson(comparison.plan.audio)) {
      throw new Error("These cuts would change the approved sound or scene range. Keep the current edit.");
    }
    for (const part of proposal.slots) {
      const slot = after.range.slots.find(item => item.clipId === part.clipId);
      if (!slot || slot.sourceId !== sourceId || slot.startFrame !== after.range.startFrame + part.sceneStart ||
        slot.endFrame - slot.startFrame !== part.takeEnd - part.takeStart ||
        Math.abs(slot.sourceInSec * timeline.frameRate - part.takeStart - shift) > 1e-6) {
        throw new Error("The selected segments do not cover the previewed frames.");
      }
    }
    if (working && !await working(production)) throw new Error("The order or Cut changed before placement.");
  });
}
