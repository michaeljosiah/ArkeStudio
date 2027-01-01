import { readFile } from "node:fs/promises";
import {
  approvedTakeRange, captureAnimaticRange, checkHappyWanReferences, directTake, happyWanReference, latestAnimatic, retainedMediaPath, takeInputs,
  HAPPY_WAN_CAMERA_BYTES, orderedShots, takeCastPictures, retakeExclusions, takeMediaInputs, topviewReturnReview, TakeRequestSchema, takeReferencePieces, takeRequestMaterial, type ClientMessage, type TakeBinding,
  matchesSentTake, takeRequestChanges, TopviewDecisionSchema, type Job,
} from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import { sha256 } from "../world/text-files.js";
import { hashContainedProductionMedia, kitFilePath, readContainedMediaBytes } from "../world/reference-files.js";

type Inspection = Extract<ClientMessage, { kind: "inspect-take-score" }>;

/** R-33. A prompt or a reference can change without revising the animatic.
 * Rebuild only the ordered shots, including the original camera and retake
 * choices. A historical comparison can never authorize placement or spend. */
export async function takeScoreChangesAtArrival(store: WorldStore, job: Pick<Job, "params" | "productionId">, underWriteGate = false) {
  const decision = TopviewDecisionSchema.safeParse(job.params.topviewDecision).data;
  if (!decision || !matchesSentTake(decision) || decision.approval.worldId !== store.worldId ||
    decision.request.productionId !== job.productionId) return null;
  const { request, approval } = decision;
  const { productionId, sceneId, resolution, sound, pieces, retakeFor } = request;
  // Compare the ordered shots with today's approved scene. Only this
  // historical check may follow a newer approval. A quote or queued
  // permit still has to name the current approval itself.
  const production = store.getBundle().productions.find(item => item.meta.id === productionId);
  const latest = production && latestAnimatic(production, sceneId);
  if (!latest || !production?.animaticApprovals?.some(item => item.sceneId === sceneId &&
    item.requestId === request.approvalId && item.digest === request.approvalDigest)) return null;
  const camera = request.inputVideos?.[0]?.bindings.find(item => item.role === "camera");
  const cameraClipId = camera && pieces.find(piece => piece.shotId === camera.shotId)?.clipId;
  if (request.inputVideos && !cameraClipId) return null;
  const rebuilt = await inspect(store, {
    kind: "inspect-take-score", requestId: approval.requestId, worldId: store.worldId,
    productionId, sceneId, approvalId: latest.requestId, clipIds: pieces.map(piece => piece.clipId), resolution, sound,
    ...(cameraClipId && { cameraClipId }), ...(retakeFor && { retakeFor }),
  }, !!cameraClipId, underWriteGate);
  return rebuilt.ok ? takeRequestChanges(request, rebuilt.request) : null;
}

/** Local inspection only. No adapter, uploader, wallet, queue or dispatch capability. */
export function inspectTakeScore(store: WorldStore | null | undefined, inspection: Inspection, supportsCamera = false) {
  return inspect(store, inspection, supportsCamera, false);
}

async function inspect(store: WorldStore | null | undefined, inspection: Inspection, supportsCamera: boolean, underWriteGate: boolean) {
  try {
    if (!store || store.worldId !== inspection.worldId) throw new Error("Open this scene’s world.");
    const rebuild = async () => {
      const world = store.getBundle();
      const { productionId, sceneId, clipIds, resolution, cameraClipId } = inspection;
      if (cameraClipId && !supportsCamera) throw new Error("This route cannot accept a camera clip. Approve a drawing or change route.");
      const production = world.productions.find(item => item.meta.id === productionId);
      const approved = production && latestAnimatic(production, sceneId);
      if (!production || !approved || approved.requestId !== inspection.approvalId) throw new Error("Review the latest scene approval.");
      const capture = captureAnimaticRange(production, world.artifacts, sceneId);
      if (!capture.ok) throw new Error(capture.reason);
      const current = approvedTakeRange(production, world.artifacts, capture.range, approved, undefined, inspection.retakeFor);
      if (!current || approved.digest !== sha256(approved.snapshot)) {
        throw new Error("The scene changed. Compare it with the approved animatic first.");
      }
      const { range, replacements } = current;
      for (const [path, hash] of replacements) {
        const verified = await hashContainedProductionMedia(store.dir, path, hash, store.closingSignal).catch(() => null);
        if (!verified) throw new Error("The selected return changed on disk. Restore the original file and review the take again.");
      }
      const { bindings, durations, direction, dialogueOverlap, ...timing } = directTake(world, production, range, clipIds, resolution, inspection.sound, cameraClipId);
      // An earlier edit can move the whole scene. Seal its pieces on the
      // approved film clock while the player follows the live Cut slots.
      const approvedStart: number = JSON.parse(approved.snapshot).startFrame;
      const shift = approvedStart - range.startFrame;
      for (const piece of timing.pieces) {
        piece.startFrame += shift;
        piece.endFrame += shift;
      }
      const entries: Array<{ binding: TakeBinding; digest: string; durationSec?: number }> = [];
      const hashes = new Map<string, string>();
      const localMasters = new Set<string>();
      for (const binding of bindings) {
        const pinned = binding.role === "composition" || binding.role === "guide" || binding.role === "camera";
        const path = pinned ? retainedMediaPath(approved, binding.path) : binding.path;
        if (!path || (!pinned && !/^references\/[a-z0-9_-]+\//i.test(path))) throw new Error("Repair the missing " + binding.role + " reference.");
        if (binding.role === "camera") {
          const original = approved.media.find(item => item.path === binding.path);
          const verified = original && await hashContainedProductionMedia(store.dir, binding.path, original.hash, store.closingSignal).catch(() => null);
          if (!verified) throw new Error("The camera clip changed. Restore the approved movie or review a new blockout.");
          if (verified.byteLength > HAPPY_WAN_CAMERA_BYTES) throw new Error("Choose a camera clip no larger than 200 MiB.");
          const copy = await hashContainedProductionMedia(store.dir, path, verified.sourceHash, store.closingSignal).catch(() => null);
          if (!copy) throw new Error("Approved camera media changed on disk. Restore it before planning.");
          hashes.set(path, copy.sourceHash);
        }
        let digest = hashes.get(path);
        if (!digest) {
          const bytes = await containedWorldFilePath(store.dir, path).then(file => readFile(file)).catch(() => null);
          if (!bytes?.length) {
            if (pinned) throw new Error(`Restore the approved ${binding.role} for ${binding.subject} before planning.`);
            const shot = range.slots.find(slot => slot.shotId === binding.shotId);
            throw new Error(`${shot ? "Shot " + shot.number : "This take"} needs a readable ${binding.role} image for ${binding.subject}. Restore it or choose another image and rebuild the Take Score.`);
          }
          digest = sha256(bytes);
          hashes.set(path, digest);
        }
        if (pinned && !approved.media.some(item => item.path === binding.path && item.hash === digest)) {
          throw new Error("Approved media changed on disk. Restore it before planning.");
        }
        // Verify the retained recording on every rebuild, even when it
        // stays out of the provider manifest and its guide limits.
        if (binding.role === "guide" && timing.sound === "local-master") {
          localMasters.add(digest);
          continue;
        }
        if (binding.role === "composition") {
          // A look can leave the kit while its picture stays on the Cut.
          // Match the selected record, never another filing of the same bytes.
          const slot = range.slots.find(item => item.shotId === binding.shotId);
          const origin = world.artifacts.find(item => item.id === slot?.sourceId && item.hash === digest)?.generation;
          if (origin?.source === "character-reference" &&
            (origin.workflow === "character-look" || origin.workflow === "character-sheet" ||
             origin.workflow === "main-photo-candidate" || (origin.workflow === "reference-tile" &&
               world.sheets.some(item => item.id === origin.sheetId && item.type === "character")))) {
            binding.characterReference = origin.sheetId;
          }
        }
        const durationSec = durations.get(binding.path);
        entries.push({ binding: { ...binding, path }, digest, ...(durationSec ? { durationSec } : {}) });
      }
      const manifest = takeInputs(entries);
      const scene = production.scenes.find(item => item.id === sceneId);
      const shots = scene ? orderedShots(scene) : [];
      const compositions = manifest.inputImages.filter(item => item.bindings.some(b => b.role === "composition"));
      for (const cue of timing.dialogueCues ?? []) {
        const input = manifest.inputAudios.find(item => item.name === cue.guide?.name);
        const read = production.performances.find(item => item.id === cue.performanceId);
        const digest = cue.localMaster && localMasters.has(cue.localMaster.digest) ? cue.localMaster.digest : input?.digest;
        if (!read || digest !== read.provenance.outputHash) {
          throw new Error("A timed line no longer matches its guide. Check the recording and rebuild the Take Score.");
        }
        const { checks, measurements } = read.provenance.qualityReport;
        if (input && checks.silence.outcome === "warning" && checks.silence.code === "boundary-silence") {
          const { leadingSilenceSec, trailingSilenceSec } = measurements;
          if (leadingSilenceSec !== null && trailingSilenceSec !== null) {
            input.boundarySilence = { leadingSec: leadingSilenceSec, trailingSec: trailingSilenceSec };
          }
        }
        // An off-screen speaker can wear different looks on different lines.
        // Check the recording's shot locally, without creating cast bindings.
        const sheetId = read.target.speakerSheetId;
        const shot = shots.find(item => item.id === read.target.shotId);
        if (!shot || !compositions.length) continue;
        const pictures = takeCastPictures(world, productionId, sceneId, shot, sheetId);
        for (const role of ["face", "body", "wardrobe"] as const) {
          const file = pictures[role];
          const path = file && kitFilePath(sheetId, file);
          if (!path || bindings.some(item => item.role === role && item.path === path)) continue;
          const digest = hashes.get(path) ?? await readContainedMediaBytes(store.dir, path, store.closingSignal)
            .then(sha256).catch(() => null);
          store.closingSignal.throwIfAborted();
          if (!digest) continue;
          hashes.set(path, digest);
          const match = compositions.find(item => item.digest === digest);
          if (!match || match.guidePortraits?.some(item => item.sheetId === sheetId && (item.role ?? "face") === role)) continue;
          (match.guidePortraits ??= []).push({ sheetId, subject: cue.speaker, ...(role !== "face" && { role }) });
        }
      }
      const numbers = new Map(range.slots.map(slot => [slot.clipId, slot.number]));
      const seconds = (frame: number) => (frame / range.plan.frameRate).toFixed(3);
      const reference = (binding: TakeBinding) => {
        const pictures = takeReferencePieces(timing.pieces, binding);
        if (!pictures.length) throw new Error("Check where this reference belongs in the take.");
        const shots = pictures.map(piece => {
          const interval = `[${seconds(piece.takeStart)}–${seconds(piece.takeEnd)}s]`;
          return binding.role === "composition" || binding.role === "camera" ? interval : `shot ${numbers.get(piece.clipId)} ${interval}`;
        });
        return `${binding.role} for ${binding.subject} (${shots.join(", ")})`;
      };
      const references = takeMediaInputs(manifest).map(item =>
        `${happyWanReference(item)} ${item.bindings.map(reference).join(", ")}`);
      // Rebuild the exclusions from this world's measured source on every
      // inspection, quote and dispatch. No client-authored prompt fragment.
      const { retakeFor } = inspection;
      const exclusions: string[] = [];
      if (retakeFor) {
        const source = production.takes.find(take => take.id === retakeFor && !take.segment);
        const review = source && topviewReturnReview(production, source, timing.pieces[0]!.shotId, world.artifacts);
        if (!review?.picture || review.retake?.record.requestId !== approved.requestId ||
          review.slots.length !== clipIds.length || review.slots.some((slot, i) => slot.clipId !== clipIds[i])) {
          throw new Error("Reopen the measured return for this approved group before preparing a retake.");
        }
        // A read-only inspection does not rescan the world. Recheck the
        // footage behind the findings, even though it is never uploaded.
        const verified = review.sourcePath && await hashContainedProductionMedia(
          store.dir, review.sourcePath, review.picture.sourceHash, store.closingSignal,
        ).catch(() => null);
        if (!verified) {
          throw new Error("The return file is unavailable or changed. Restore the original file and review the take again.");
        }
        exclusions.push(...retakeExclusions(review, production.returnSyncReviews));
        if (!exclusions.length) throw new Error("This return has no current picture or dialogue findings for a retake.");
      }
      const prompt = [...references, direction, ...exclusions].join("\n");
      if (prompt.length > 20000) throw new Error("Split the group or shorten the direction to fit 20,000 characters.");
      const request = TakeRequestSchema.parse({ approvalId: approved.requestId, approvalDigest: approved.digest,
        productionId, sceneId, provider: "Topview", model: "HappyWan", endpoint: "/v1/common_task/omni_reference/task/submit",
        omniReferenceTaskType: "auto", generatingCount: 1, aspectRatio: range.aspect, frameRate: range.plan.frameRate,
        resolution, ...timing, ...manifest, ...(retakeFor ? { retakeFor } : {}), prompt });
      checkHappyWanReferences(request);
      return { ok: true as const, request, digest: sha256(takeRequestMaterial(request)), ...(dialogueOverlap ? { dialogueOverlap: true as const } : {}) };
    };
    // Placement already owns the write gate. Queuing an owned read there would wait on itself.
    return await (underWriteGate ? rebuild() : store.ownedRead(rebuild));
  } catch (error) {
    const reason = error instanceof Error && !("code" in error) && error.name === "Error"
      ? error.message : "Check that all the approved media and kit files are available locally.";
    return { ok: false as const, reason };
  }
}
