import { z } from "zod";
import { animaticDecision, latestAnimatic, matchesAnimatic, retainedMediaPath, type AnimaticApproval } from "./animatic-approval.js";
import type { ArtifactSidecar } from "./artifact.js";
import { currentPassSegments, segmentCutOf } from "./board-segments.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { returnConforms, returnGroupSlip, returnSlotConform, type ReturnConform } from "./return-conform.js";
import { returnDialogue } from "./return-dialogue.js";
import { approvedMovieSlots } from "./return-sync.js";
import { masterComparison, type PauseRevision } from "./return-voices.js";
import { returnCueSlip, returnTailFrames, returnWindows, type ReturnSceneLine, type ReturnSlot } from "./return-mapping.js";
import { measuredReturnPicture, returnPicture, topviewCutScan } from "./return-picture.js";
import { beforePictureConform, filedReturnSlots, returnSlotClip } from "./return-picture-edit.js";
import type { Take } from "./take.js";
import type { TakeRequest } from "./take-request.js";
import { basePictureTrack } from "./timeline.js";
import { captureAnimaticRange, takeTiming, type AnimaticRange } from "./take-timing.js";
import { TopviewDecisionSchema } from "./topview.js";

function frames(count: number) {
  return Math.abs(count) + (Math.abs(count) === 1 ? " frame" : " frames");
}

function matchesTiming(range: AnimaticRange, request: TakeRequest) {
  const timing = takeTiming(range, request.pieces.map(piece => piece.clipId));
  return timing.ok && range.plan.frameRate === request.frameRate && timing.durationFrames === request.durationFrames &&
    timing.pieces.every((slot, i) => {
      const piece = request.pieces[i]!;
      return slot.shotId === piece.shotId && slot.sceneStart === piece.sceneStart &&
        slot.takeStart === piece.takeStart && slot.takeEnd === piece.takeEnd;
    });
}

function currentScene(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], request: TakeRequest,
  approved: AnimaticApproval, retakeFor?: string) {
  const capture = captureAnimaticRange(production, artifacts, request.sceneId);
  const current = capture.ok && approvedTakeRange(production, artifacts, capture.range, approved, undefined, retakeFor);
  return current && matchesTiming(current.range, request) && current;
}

function sceneSpeech(range: AnimaticRange, decision: Extract<ReturnType<typeof animaticDecision>, { ok: true }>) {
  const lines = decision.readings.flatMap(({ performanceId, measured }) => measured && !measured.clipped
    ? [{ performanceId, start: measured.startFrame - range.startFrame, end: measured.endFrame - range.startFrame,
        sceneFrames: range.endFrame - range.startFrame }] : []);
  return lines.length === decision.reads.length ? lines : null;
}

function composition(request: TakeRequest, approved: AnimaticApproval | undefined, shotId: string) {
  if (!approved) return null;
  const camera = request.inputVideos?.[0];
  for (const input of camera ? [camera, ...request.inputImages] : request.inputImages) {
    const role = input === camera ? "camera" : "composition";
    const binding = input.bindings.find(item => item.role === role && item.shotId === shotId);
    if (!binding) continue;
    const pinned = approved.media.find(item => item.hash === input.digest && retainedMediaPath(approved, item.path) === binding.path);
    if (pinned) return binding.path;
  }
  return null;
}

// A partial final frame cannot cover a whole frame of the approved edit.
function coverageFrames(segment: Take["segment"], fps: number, durationSec: number) {
  const end = Math.min(segment?.outSec ?? durationSec, durationSec);
  return Math.max(0, Math.floor((end - (segment?.inSec ?? 0)) * fps + 1e-6));
}

// R-31–33. Match within this pass, never against another attempt at the same
// set-up. The original scan stays distinct from later segment corrections.
function comparePass(production: ProductionBundle, source: Take, request: TakeRequest, approved: AnimaticApproval | undefined, durationSec: number | null) {
  const { pieces, frameRate: fps } = request;
  const current = currentPassSegments(production.takes, source.id);
  const scan = topviewCutScan(source);
  const findings: { frame: number; message: string }[] = [];
  const movedCuts: typeof findings = [];
  const detected = new Set<number>();
  const slots = pieces.map((piece, i) => {
    const { shotId, takeStart } = piece;
    const candidates = current.get(shotId) ?? [];
    const segment = candidates.length === 1 ? candidates[0] : undefined;
    const cut = segment && segmentCutOf(segment);
    const filed = segment?.segment;
    if (pieces.length > 1 && !filed) findings.push({ frame: takeStart,
      message: candidates.length ? "Conflicting segments for " + shotId : "Missing segment for " + shotId });
    if (durationSec !== null && pieces.length > 1 && filed) {
      const start = Math.round(filed.inSec * fps);
      const missing = piece.takeEnd - piece.takeStart - coverageFrames(filed, fps, durationSec);
      if (missing > 0) findings.push({ frame: start, message: shotId + " is short by " + frames(missing) });
    }
    if (i && filed) {
      const prev = current.get(pieces[i - 1]!.shotId);
      const previous = prev?.length === 1 ? prev[0] : undefined;
      const frame = Math.round(filed.inSec * fps);
      if (!previous?.segment || Math.abs(previous.segment.outSec - filed.inSec) > 1e-6) {
        findings.push({ frame, message: "Filed segments do not meet" });
      } else if (cut?.in !== "cut" || segmentCutOf(previous)?.out !== "cut") {
        findings.push({ frame: takeStart, message: "No confirmed cut between shots" });
      } else {
        const index = scan?.cuts.findIndex(at => Math.abs(at - filed.inSec) < 1e-6) ?? -1;
        if (index >= 0) detected.add(index);
        else if (scan) findings.push({ frame, message: "Filed boundary differs from the original scan" });
        if (frame !== takeStart) movedCuts.push({ frame, message: "Cut moved from frame " + takeStart });
      }
    }
    return { ...piece, picture: composition(request, approved, shotId), segmentId: segment?.id,
      filed: filed && segment?.jobId === source.jobId && segment.provider === source.provider
        ? { inSec: filed.inSec, outSec: filed.outSec, cut: cut ?? null } : null };
  });
  const cuts = scan?.cuts.map(at => Math.round(at * fps)) ?? null;
  cuts?.forEach((frame, i) => {
    if (!detected.has(i)) findings.push({ frame, message: frame >= request.durationFrames ? "Cut in the tail" : "Unmatched cut" });
  });
  const tail = returnTailFrames(request, scan);
  // Existing filings can end at the planned frame. Keep their original
  // mapping even when a new pass would reserve more of the ordered tail.
  const end = slots.at(-1)?.filed?.outSec;
  const reserved = returnTailFrames(request, scan, "file");
  const extra = end && reserved > tail && Math.abs(end * fps - request.durationFrames - reserved) < 1e-6;
  const uniform = tail && cuts?.every((frame, i) => frame === pieces[i + 1]!.takeStart + tail);
  const tailSlip = uniform || extra || (end && Math.abs(end * fps - request.durationFrames - tail) < 1e-6) ? tail : 0;
  return { slots, cuts, onlyMovedCuts: !findings.length, findings: [...findings, ...movedCuts].sort((a, b) => a.frame - b.frame),
    scan, tailSlip, ...(extra && { filedTail: reserved }) };
}

/** R-32, R-35. A mix edit can reopen the approval without changing which
 * pictures the director watched. Verify the whole placement on its own. */
export function placedReturnConform(production: ProductionBundle, source: Take, request: TakeRequest, sceneStart: number,
  comparison?: ReturnType<typeof comparePass>) {
  const state = production.timeline;
  const measured = production.takeMediaInfo[source.id];
  if (state?.status !== "ready" || !source.mediaHash || measured?.sourceHash !== source.mediaHash ||
    !measured.mediaInfo.hasVideo || request.frameRate !== state.timeline.frameRate) return null;
  const { durationSec } = measured.mediaInfo;
  const { slots, scan, tailSlip, filedTail = tailSlip } = comparison ?? comparePass(production, source, request, undefined, durationSec);
  if (!scan || scan.cuts.length !== slots.length - 1) return null;
  const { windows } = returnWindows(slots, scan, request.frameRate, durationSec);
  // A reply may have its own file or be one segment of a longer pass.
  // Rebuild its interval from the current words and scan, never a preview.
  const selected = filedReturnSlots(slots, source.id, durationSec)
    .filter(slot => slot.segmentId && production.selections[slot.shotId]?.acceptedTakeId === slot.segmentId);
  if (selected.length === 1) {
    const slot = selected[0]!, window = windows.find(item => item.clipId === slot.clipId);
    if (!window || !slot.filed || production.selections[slot.shotId]?.trimInSec) return null;
    const cue = returnCueSlip(window, returnDialogue(production, source, request, slots));
    if (cue?.kind !== "fits" || !cue.measured || !cue.shift) return null;
    const skip = cue.start - slot.filed.inSec * request.frameRate;
    if (skip < -1e-6 || Math.abs(skip - Math.round(skip)) > 1e-6 ||
      cue.start + window.duration > slot.filed.outSec * request.frameRate + 1e-6) return null;
    const clip = returnSlotClip(state.timeline, slot.shotId, slot.clipId, window.duration, Math.round(skip));
    if (clip?.audio !== "mute" || clip.startFrame !== sceneStart + slot.sceneStart) return null;
    return returnSlotConform(window, cue.start);
  }
  // Keep the exact camera-based trim of an older edit. A different
  // trim must still match the checked words and the filed picture.
  const start = basePictureTrack(state.timeline)?.clips.find(clip => clip.id === slots[0]?.clipId)?.sourceInFrames;
  const checked = filedTail && start !== tailSlip && measured.mediaInfo.hasAudio && request.sound === "checked-return-or-master";
  const proposal = filedTail ? returnGroupSlip(windows, tailSlip,
    checked ? returnDialogue(production, source, request, slots) : undefined, filedTail) : returnConforms(windows)[0];
  if (!proposal || proposal.sourceIn !== (filedTail ? start : 0) || proposal.slots.length !== slots.length) return null;
  for (const [i, part] of proposal.slots.entries()) {
    const { filed, segmentId } = slots[i]!;
    const selected = production.selections[part.shotId];
    const skip = i === 0 ? proposal.sourceIn : 0;
    const end = i === slots.length - 1 ? slots[i]!.takeEnd + filedTail : part.takeEnd;
    const clip = returnSlotClip(state.timeline, part.shotId, part.clipId, part.takeEnd - part.takeStart, skip);
    if (!clip || clip.audio !== "mute" || clip.startFrame !== sceneStart + part.sceneStart ||
      !filed || !segmentId || selected?.acceptedTakeId !== segmentId || selected.trimInSec ||
      Math.abs(filed.inSec * request.frameRate + skip - part.takeStart) > 1e-6 ||
      Math.abs(filed.outSec * request.frameRate - end) > 1e-6) return null;
  }
  return proposal;
}

/** SPEC-069 R-21. Play the actual Cut, but plan from its approved pictures.
 * Rebuild only the picture selections of exact, measured returns. A changed
 * drawing, performance, mix, effect or edit must still pass the full comparison. */
export function approvedTakeRange(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], range: AnimaticRange,
  approved: AnimaticApproval, decision: ReturnType<typeof animaticDecision> = animaticDecision(production, range), retakeFor?: string):
  { range: AnimaticRange; replacements: Map<string, string>; speech: ReturnSceneLine[] | null; pauses: PauseRevision[];
    conforms: Map<string, ReturnConform> } | null {
  let pauses: PauseRevision[] = [];
  if (!decision.ok) {
    const original = masterComparison(production, artifacts, range, retakeFor);
    if (!original) return null;
    const captured = captureAnimaticRange(original.production, artifacts, range.sceneId);
    if (!captured.ok) return null;
    production = original.production;
    pauses = original.pauses;
    range = captured.range;
    decision = animaticDecision(production, range);
    if (!decision.ok) return null;
  }
  const replacements = new Map<string, string>();
  const conforms = new Map<string, ReturnConform>();
  if (matchesAnimatic(approved, decision.snapshot)) return { range, replacements, speech: sceneSpeech(range, decision), pauses, conforms };
  // Only a drawing or a Stage movie can supply a reference. Leave footage
  // already approved in the rebuilt scene for the full snapshot check below.
  let references: Map<string, AnimaticRange["slots"][number]>;
  try {
    const { slots } = JSON.parse(approved.snapshot) as AnimaticRange;
    references = new Map(slots.filter(slot => slot.still || slot.path.startsWith("artifacts/")).map(slot => [slot.clipId, slot]));
  } catch { return null; }
  const selections = { ...production.selections };
  const requests = new Map<string, TakeRequest>();
  for (const slot of range.slots) {
    const original = references.get(slot.clipId);
    if (slot.still || !original || original.path === slot.path) continue;
    const selection = selections[slot.shotId];
    const take = production.takes.find(item => item.id === selection?.acceptedTakeId);
    if (!selection || selection.trimInSec || !take || take.kind !== "clip" ||
      take.provider !== "topview" || take.coversShots.length !== 1 || take.coversShots[0] !== slot.shotId) return null;
    const source = take.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
    if (!source?.mediaHash || source.segment || source.id !== slot.sourceId || source.jobId !== take.jobId ||
      source.provider !== "topview" || slot.path !== `productions/${range.productionId}/takes/${source.id}/${source.media}`) return null;
    const parsed = TopviewDecisionSchema.safeParse(source.params.topviewDecision);
    const measured = production.takeMediaInfo[source.id];
    if (!parsed.success || measured?.sourceHash !== source.mediaHash || !measured.mediaInfo.hasVideo ||
      source.qc?.status === "degraded") return null;
    const { request } = parsed.data;
    if (request.approvalId !== approved.requestId || request.approvalDigest !== approved.digest ||
      request.productionId !== range.productionId || request.sceneId !== range.sceneId) return null;
    requests.set(source.id, request);
    const { durationSec } = measured.mediaInfo;
    const frames = Math.floor(durationSec * request.frameRate + 1e-6);
    const pass = comparePass(production, source, request, approved, durationSec);
    const piece = pass.slots.find(item => item.clipId === slot.clipId);
    if (!piece?.picture || piece.picture !== retainedMediaPath(approved, original.path)) return null;
    if (original.still ? selection.startFrameArtifactId !== original.sourceId :
      !request.inputVideos?.[0]?.bindings.some(item => item.role === "camera" && item.shotId === slot.shotId && item.path === piece.picture)) return null;
    if (frames < request.durationFrames || !pass.scan || Math.abs(pass.scan.durationSec - durationSec) > .025) return null;
    const shifted = Math.abs(slot.sourceInSec * request.frameRate - piece.takeStart) > 1e-6;
    // A speech trim can move every working cut even if the scan matched the order.
    if (pass.findings.length || conforms.has(source.id) || (shifted && (pass.slots.length === 1 || pass.filedTail))) {
      // Verify the actual selected frames, including an isolated reply.
      // Keep the unplaced short neighbour on its previous picture.
      if (!conforms.has(source.id)) {
        const proposal = placedReturnConform(production, source, request, range.startFrame, pass);
        if (!proposal || proposal.slots.some(item => !references.has(item.clipId))) return null;
        const prior = beforePictureConform(production, range, source.id, pass.slots, proposal);
        if (!prior) return null;
        production = prior;
        conforms.set(source.id, proposal);
      }
      if (!conforms.get(source.id)!.slots.some(item => item.clipId === slot.clipId)) return null;
    } else if (shifted ||
      (take.segment ? piece.segmentId !== take.id || !piece.filed ||
        Math.abs(piece.filed.outSec * request.frameRate - piece.takeEnd -
          (piece === pass.slots.at(-1) ? pass.filedTail ?? 0 : 0)) > 1e-6 : pass.slots.length !== 1)) return null;
    const strip = returnPicture(source, range.productionId, request.frameRate, durationSec, production.findingReviews, request);
    // An open report on already placed footage must not prevent its own
    // review or retake. Keep every other replacement and the edit checked.
    if (!strip || (source.id !== retakeFor && openPictureFinding(strip, take))) return null;
    replacements.set(slot.path, source.mediaHash);
    const { acceptedTakeId: _take, ...previous } = selection;
    selections[slot.shotId] = previous;
  }
  if (!replacements.size) return null;
  const capture = captureAnimaticRange({ ...production, selections }, artifacts, range.sceneId);
  if (!capture.ok || canonicalJson(capture.range.plan.audio) !== canonicalJson(range.plan.audio) ||
    [...requests.values()].some(request => !matchesTiming(capture.range, request))) return null;
  const original = animaticDecision(production, capture.range);
  return original.ok && matchesAnimatic(approved, original.snapshot)
    ? { range: capture.range, replacements, speech: sceneSpeech(capture.range, original), pauses, conforms } : null;
}

/** Source time stays continuous across a jump to a non-adjacent scene slot.
 * A Stage blockout covers exactly its slot, starting at movie time zero.
 * Never loop or extend the approved picture into the tail. */
export function topviewFrame(slots: readonly Pick<ReturnSlot, "takeStart" | "takeEnd" | "sceneStart" | "shotId" | "picture">[], frame: number) {
  const slot = slots.find(item => frame >= item.takeStart && frame < item.takeEnd);
  if (!slot) return null;
  const local = frame - slot.takeStart;
  return { shotId: slot.shotId, sceneFrame: slot.sceneStart + local, picture: slot.picture,
    ...(slot.picture?.endsWith(".mp4") ? { cameraFrame: local } : {}) };
}

// Reconstruct an earlier choice with the same interval used to select it.
function openPictureFinding(picture: NonNullable<ReturnType<typeof returnPicture>>, take: Take) {
  const from = take.segment?.inSec ?? 0, end = take.segment?.outSec ?? picture.durationSec;
  return picture.samples.find(sample => sample.finding && !sample.excepted && sample.at < end &&
    (sample.endSec === undefined ? sample.at >= from : sample.endSec > from));
}

/** SPEC-069 R-33, R-68. Check the original strip even when selecting a
 * manually cut segment. For a new choice, pass artifacts to check the current
 * edit. Redo replays an earlier choice and can retain later mix changes. */
export function returnPictureHold(production: ProductionBundle, take: Take, artifacts?: readonly ArtifactSidecar[],
  reviewedConform = false): string | null {
  const source = take.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
  if (!source && take.provider === "topview") return "Restore the original pass before using this segment.";
  if (source?.provider !== "topview") return null;
  if (source.params.topviewDecision === undefined && source.params.topviewPicture === undefined) return null;
  const request = TopviewDecisionSchema.safeParse(source.params.topviewDecision).data?.request;
  if (!request || request.productionId !== production.meta.id) return "Check the original Take Score before using this footage.";
  // A late result remains available to compare. It cannot take over a
  // newer scene approval or restore a segment the director recut.
  const current = latestAnimatic(production, request.sceneId);
  if (!current || current.requestId !== request.approvalId || current.digest !== request.approvalDigest) {
    return "This take needs its original scene approval. Compare it with the latest animatic.";
  }
  if (take.segment) {
    const segments = currentPassSegments(production.takes, source.id).get(take.coversShots[0]!);
    if (segments?.length !== 1 || segments[0]!.id !== take.id) return "Check the current cut of this shot in the original pass.";
  }
  if (source.params.topviewPicture === undefined) return null;
  if (source.params.topviewPicture === null) return "Picture check unavailable. Keep the current picture or choose a checked take.";
  const picture = measuredReturnPicture(production, source, request);
  if (!picture) return "The original take or its picture check changed. Review the source file.";
  const open = openPictureFinding(picture, take);
  if (open) return `Review the picture at frame ${open.frame} in Take diagnostics before using this footage.`;
  // A checked conform validates its proposed slot lengths under the write
  // gate. Ordinary choices must cover the original slot at normal speed.
  if (artifacts && !reviewedConform) {
    const piece = request.pieces.find(item => item.shotId === take.coversShots[0]);
    if (!piece) return "Check the shot in the original Take Score.";
    const missing = piece.takeEnd - piece.takeStart - coverageFrames(take.segment, request.frameRate, picture.durationSec);
    if (missing > 0) return `Short by ${frames(missing)}. Review the cuts in Take diagnostics or choose another take.`;
  }
  // A job can arrive between changing the scene and approving the revision.
  if (artifacts) {
    const edit = currentScene(production, artifacts, request, current);
    if (!edit) return "The scene has changed since the approved edit. Compare this take with the animatic before choosing new footage.";
    // A new segment sized for the original drawing can leave the longer
    // reaction short. Replacing one shot must not break the measured pair.
    for (const [id, conform] of edit.conforms) {
      if (id !== source.id && conform.slots.some(slot => take.coversShots.includes(slot.shotId))) {
        return "Restore the previous pictures and timing before replacing part of this measured cut.";
      }
    }
  }
  return null;
}

/** SPEC-069 R-29. The filed pass owns the original decision for all its
 * segments. Do not rebuild a historical request from the current Score. */
export function topviewSentTake(production: ProductionBundle, take: Take, shotId: string) {
  if (take.provider !== "topview") return null;
  const source = take.segment ? production.takes.find(item => item.id === take.segment!.passTakeId) : take;
  const decision = TopviewDecisionSchema.safeParse(source?.params.topviewDecision);
  if (!source || !decision.success || source.provider !== "topview") return null;
  const { request } = decision.data;
  const pieces = request.pieces.filter(piece => piece.shotId === shotId);
  if (request.productionId !== production.meta.id || !take.coversShots.includes(shotId) || pieces.length !== 1) return null;
  return { source, decision: decision.data, piece: pieces[0]! };
}

// A newer approval may keep this muted movie under a different reading.
// Offer playback and sync decisions only. Never revive placement or a remake.
function revisedMovieSync(production: ProductionBundle, artifacts: readonly ArtifactSidecar[],
  record: AnimaticApproval, source: Take, fps: number, sourceFrames: number) {
  const path = `productions/${production.meta.id}/takes/${source.id}/${source.media}`;
  if (!record.media.some(item => item.path === path && item.hash === source.mediaHash)) return;
  const capture = captureAnimaticRange(production, artifacts, record.sceneId);
  if (!capture.ok || capture.range.plan.frameRate !== fps) return;
  const decision = animaticDecision(production, capture.range);
  const edit = approvedTakeRange(production, artifacts, capture.range, record, decision);
  if (!edit) return;
  const windows = approvedMovieSlots(record, source.id).map(slot => ({
    ...slot, takeId: production.selections[slot.shotId]?.acceptedTakeId,
  }));
  if (!windows.length || windows.some(slot => slot.takeStart < 0 || slot.takeEnd > sourceFrames)) return;
  return { record, sourceId: source.id, windows, speech: edit.speech,
    ...(decision.ok && { readings: decision.readings.map(({ performanceId, label }) => ({ performanceId, label })) }) };
}

/** SPEC-069 R-31. A duration probe can bound coverage, never certify motion,
 * speech or alignment. Report the sent plan, even after the Cut moves on. */
export function topviewReturnReview(production: ProductionBundle, take: Take, shotId: string, artifacts?: readonly ArtifactSidecar[],
  comparingForRetake?: string) {
  const sent = topviewSentTake(production, take, shotId);
  if (!sent) return null;
  const { source, decision, piece } = sent;
  const { request, approval, quote } = decision;
  const fps = request.frameRate;
  const latest = latestAnimatic(production, request.sceneId);
  const approved = production.animaticApprovals?.find(record => record.sceneId === request.sceneId &&
    record.requestId === request.approvalId && record.digest === request.approvalDigest);
  const measurement = production.takeMediaInfo[source.id];
  const info = measurement && source.mediaHash && source.mediaHash === measurement.sourceHash ? measurement.mediaInfo : null;
  const sourceFrames = info ? Math.floor(info.durationSec * fps + 1e-6) : null;
  const { scan, onlyMovedCuts, ...comparison } = comparePass(production, source, request, approved, info?.hasVideo ? info.durationSec : null);
  // Match the original scan to the probe. A cut in an unused handle does not split the edit.
  const editCutCount = scan && comparison.cuts && info?.hasVideo && Math.abs(scan.durationSec - info.durationSec) <= .025
    ? comparison.cuts.filter(frame => frame < request.durationFrames).length : null;
  const issues: string[] = [];
  const current = latest && request.approvalId === latest.requestId && request.approvalDigest === latest.digest;
  const matches = current && artifacts && currentScene(production, artifacts, request, latest, comparingForRetake);
  const picture = info?.hasVideo ? returnPicture(source, production.meta.id, fps, info.durationSec, production.findingReviews, request) : null;
  const reviewable = matches || (current && artifacts && picture?.samples.some(item => item.finding && !item.excepted) &&
    currentScene(production, artifacts, request, latest, source.id));
  const changedScene = current && artifacts && !reviewable ? request.sceneId : null;
  if (!latest) issues.push("The scene approval is unavailable.");
  else if (request.approvalId !== latest.requestId || request.approvalDigest !== latest.digest) {
    issues.push("This take belongs to an earlier approval.");
  } else if (changedScene) {
    issues.push("The current scene no longer matches the approved Take Score.");
  }
  const changes = source.params.topviewScoreChanges;
  if (changes !== undefined) {
    const result = z.array(z.string().min(1).max(200)).max(80).safeParse(changes);
    if (!result.success) issues.push("Could not compare the Take Score on arrival. Check the sent order before using this take.");
    else if (result.data.length) issues.push("Take Score when this take arrived · " + result.data.join(" · "));
  }
  const superseded = take.segment && comparison.slots.find(slot => slot.shotId === shotId)?.segmentId !== take.id;
  if (superseded) {
    issues.push("This segment is no longer the unique current version.");
  }
  if (!comparison.cuts) issues.push("Original cut scan unavailable.");
  if (!info) issues.push("No matching measurement for the source file.");
  else if (info.hasVideo !== true) issues.push(info.hasVideo === false ? "No video stream found." : "Video stream unverified.");
  if (source.qc?.status === "degraded") issues.push("Review repeated frames in the source.");
  const wanted = piece.takeEnd - piece.takeStart;
  const cut = segmentCutOf(take);
  const start = take.segment ? Math.round(take.segment.inSec * fps) : 0;
  const end = take.segment ? Math.round(take.segment.outSec * fps) : sourceFrames;
  const unresolved = !take.segment && request.pieces.length > 1;
  if (unresolved) issues.push("Select the shot segment to check its boundaries.");
  if (take.segment && !cut) issues.push("Boundary evidence unavailable.");
  if (cut?.in === "plan" || cut?.out === "plan") issues.push("At least one boundary follows the plan without a detected cut.");
  const moved: string[] = [];
  if (!unresolved && end !== null) {
    if (start !== piece.takeStart) moved.push(`Start moved ${frames(start - piece.takeStart)} ${start < piece.takeStart ? "earlier" : "later"}.`);
    // With on-time cuts the last segment can own unused frames beyond the edit.
    const spare = piece.takeEnd === request.durationFrames && !comparison.tailSlip ? comparison.filedTail ?? 0 : 0;
    if (take.segment && end !== piece.takeEnd + spare) moved.push(`End moved ${frames(end - piece.takeEnd)} ${end < piece.takeEnd ? "earlier" : "later"}.`);
    if (info?.hasVideo) {
      const available = coverageFrames(take.segment, fps, info.durationSec);
      if (available < wanted) issues.push(`Short by ${frames(wanted - available)} at the planned speed.`);
    }
  }
  const mapping = matches && !superseded && info?.hasVideo
    ? returnWindows(comparison.slots, scan, fps, info.durationSec) : null;
  const revisedSync = !current && latest && artifacts && info?.hasVideo && sourceFrames !== null && !superseded
    ? revisedMovieSync(production, artifacts, latest, source, fps, sourceFrames) : undefined;
  if (revisedSync?.windows.some(slot => slot.retimed)) {
    issues.push("To check sync on retimed footage, play it forward at normal speed on the Cut and approve the scene again.");
  }
  // Keep the original offsets visible even when a measured slip can
  // absorb them. Never infer eligibility by parsing diagnostic text.
  return { fps, sourceFrames, editCutCount, info, wanted, start, end, unresolved, cut, piece, mapping, approved, decision, changedScene,
    issues: [...issues, ...moved], onlyOffsets: onlyMovedCuts && !issues.length,
    conform: matches && !superseded ? matches.conforms.get(source.id) : undefined,
    dialogue: returnDialogue(production, source, request, comparison.slots),
    sceneSpeech: matches && !superseded && info?.hasAudio && sourceFrames !== null && sourceFrames >= request.durationFrames
      ? matches.speech : null,
    picture, ...(revisedSync && { revisedSync }),
    // Placement can make the Cut differ from the approved drawing. Withdrawing
    // an exception must remain possible without approving that changed edit.
    reopenFinding: current ? { record: latest, sourceId: source.id } : null,
    remake: matches && !superseded ? { record: latest, request, ...(matches.speech && { speech: matches.speech }) } : null,
    retake: reviewable ? { record: latest, sourceId: source.id, resolution: request.resolution,
      ...(request.sound !== "mute-return-keep-master" ? { sound: request.sound } : {}) } : null,
    ...comparison, sourceHash: info ? source.mediaHash : null,
    sourcePath: source.media ? `productions/${production.meta.id}/takes/${source.id}/${source.media}` : null,
    requestedFrames: request.duration * fps, budgetMicros: approval.budgetMicros,
    estimateMicros: quote.payableMicros, cost: source.cost };
}
