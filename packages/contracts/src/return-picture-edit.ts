import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { returnConforms, returnGroupSlip, returnSlotConform, type ReturnConform } from "./return-conform.js";
import { returnSpeechFrames } from "./return-sync.js";
import type { AnimaticRange } from "./take-timing.js";
import { orderedShots } from "./scene-flow.js";
import { sha256Hex } from "./sha256.js";
import type { topviewReturnReview } from "./topview-return.js";
import { returnCueSlip, type ReturnSlot } from "./return-mapping.js";
import { matchesSentTake } from "./topview.js";
import { basePictureTrack, holdDialogueStart, type ProductionTimeline, type TimelineClipCommand } from "./timeline.js";

/** Changing the source at fixed timing may keep a picture fade. */
export function singleShotClip(timeline: ProductionTimeline, shotId: string, clipId: string, duration: number, sourceIn = 0) {
  const picture = basePictureTrack(timeline);
  if (!picture || picture.muted) return null;
  const matches = picture.clips.filter(item => item.source.kind === "shot" && item.source.shotId === shotId);
  const clip = matches[0];
  if (!clip || matches.length !== 1 || clip.id !== clipId || clip.durationFrames !== duration ||
    clip.sourceInFrames !== sourceIn || clip.speed || clip.reverse || clip.loop || clip.linkedClipId || clip.performanceSourceClipId ||
    clip.motion || clip.soundFade || clip.soundGate || clip.soundTame ||
    timeline.transitions?.some(edge => edge.leftClipId === clip.id || edge.rightClipId === clip.id) ||
    timeline.tracks.some(track => track.clips.some(item => item.anchor?.clipId === clip.id ||
      item.linkedClipId === clip.id || item.performanceSourceClipId === clip.id))) return null;
  return clip;
}

/** Never slip or retime a fade as part of a return. */
export function returnSlotClip(timeline: ProductionTimeline, shotId: string, clipId: string, duration: number, sourceIn = 0) {
  const clip = singleShotClip(timeline, shotId, clipId, duration, sourceIn);
  return clip?.fade ? null : clip;
}

/** R-32–R-33. Translate a freshly measured preview into ordinary Cut edits.
 * The caller switches the corresponding filed segments in the same batch.
 * Keep the original clip IDs and every other track. No ripple or speed edits.
 */
export function returnPictureEdits(timeline: ProductionTimeline, slots: readonly ReturnSlot[], proposal: ReturnConform) {
  const picture = basePictureTrack(timeline);
  if (!picture || picture.muted || !proposal.slots.length) return null;
  const shrink: TimelineClipCommand[] = [], left: TimelineClipCommand[] = [];
  const right: TimelineClipCommand[] = [], grow: TimelineClipCommand[] = [];
  const holds: TimelineClipCommand[] = [];
  let origin: number | undefined;
  let before = proposal.sceneStart, after = proposal.sceneStart;
  const seen = new Set<string>();
  for (const part of proposal.slots) {
    const slot = slots.find(item => item.clipId === part.clipId);
    if (!slot?.segmentId || !slot.filed || slot.shotId !== part.shotId || seen.has(slot.shotId) ||
      slot.sceneStart !== before || part.approvedStart !== before || part.sceneStart !== after) return null;
    seen.add(slot.shotId);
    const clip = singleShotClip(timeline, slot.shotId, part.clipId, slot.takeEnd - slot.takeStart);
    if (!clip) return null;
    origin ??= clip.startFrame - before;
    if (origin < 0 || clip.startFrame !== origin + before) return null;

    // Preview has the entire pass. A filed segment may own fewer frames,
    // particularly at the tail. Never stretch it into the next shot.
    const sourceIn = slot.filed.inSec * timeline.frameRate;
    const skip = part.takeStart - Math.round(sourceIn);
    const duration = part.takeEnd - part.takeStart;
    // Keep a fade only on the approved source frames and both original Cut edges.
    if (clip.fade && (skip || part.takeStart !== slot.takeStart || after !== before || duration !== clip.durationFrames)) return null;
    if (Math.abs(sourceIn - Math.round(sourceIn)) > 1e-6 || skip < 0 || skip >= clip.durationFrames ||
      part.takeEnd > slot.filed.outSec * timeline.frameRate + 1e-6 || duration < 1 ||
      part.takeStart !== proposal.sourceIn + after - proposal.sceneStart) return null;
    const clipId = clip.id;
    if (clip.audio !== "mute") shrink.push({ kind: "set-clip-audio", clipId, audio: "mute" });
    if (skip) shrink.push({ kind: "trim", clipId, edge: "start", deltaFrames: skip });
    const deltaFrames = duration - (clip.durationFrames - skip);
    if (deltaFrames) (deltaFrames < 0 ? shrink : grow).push({ kind: "trim", clipId, edge: "end", deltaFrames });
    const startFrame = origin + after;
    if (startFrame !== clip.startFrame + skip) {
      (startFrame < clip.startFrame + skip ? left : right).push({ kind: "move-to-frame", clipId, startFrame });
    }
    if (startFrame !== clip.startFrame && timeline.tracks.some(track => track.clips.some(item =>
      item.source.kind === "performance" && item.source.shotId === part.shotId))) {
      holds.push({ kind: "keep-dialogue-start", clipId });
    }
    before += clip.durationFrames;
    after += duration;
  }
  if (before !== after || after !== proposal.sceneStart + proposal.duration) return null;
  // Make room first. Moving left from the front and right from the back
  // keeps every intermediate placement clear of its neighbours.
  return [...shrink, ...left, ...right.reverse(), ...grow, ...holds];
}

/** R-32–33. Reconstruct the approved timing for comparison only. */
export function beforePictureConform(production: ProductionBundle, range: AnimaticRange, sourceId: string,
  slots: ReturnSlot[], proposal: ReturnConform): ProductionBundle | null {
  const state = production.timeline;
  if (state?.status !== "ready") return null;
  const { timeline } = state;
  const timing = new Map<string, { startFrame: number; durationFrames: number }>();
  for (const part of proposal.slots) {
    const slot = slots.find(item => item.clipId === part.clipId);
    const played = range.slots.find(item => item.clipId === part.clipId);
    if (!slot || played?.sourceId !== sourceId || Math.abs(played.sourceInSec * timeline.frameRate - part.takeStart) > 1e-6) return null;
    timing.set(part.clipId, { startFrame: range.startFrame + slot.sceneStart, durationFrames: slot.takeEnd - slot.takeStart });
  }
  try {
    const tracks = timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip => {
      const before = timing.get(clip.id);
      if (before) return { ...clip, ...before, sourceInFrames: 0 };
      const { source } = clip;
      if (source.kind !== "performance") return clip;
      const moved = proposal.moves.find(part => part.shotId === source.shotId);
      return moved ? holdDialogueStart(clip, range.startFrame + moved.sceneStart,
        range.startFrame + moved.approvedStart, timeline.frameRate) : clip;
    }) }));
    return { ...production, timeline: { ...state, timeline: { ...timeline, tracks } } };
  } catch { return null; }
}

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

/** R-32–33. A pass which cut exactly on the approved frames still belongs
 * in one edit. Only join a complete run. Never play across an omitted shot
 * or use the extra tail of a file to stand in for a short filed segment. */
export function returnPictureProposals(review: Pick<Review, "mapping" | "slots" | "cuts" | "findings" | "fps" | "info" | "dialogue">): ReturnConform[] {
  const { slots, cuts, mapping, fps } = review;
  if (!mapping || mapping.reason) return [];
  const moved = returnConforms(mapping.windows, review.info?.hasAudio ? review.dialogue : undefined);
  const first = slots[0];
  if (moved.length || !first || slots.length < 2 || review.findings.length || cuts?.length !== slots.length - 1 ||
    mapping.windows.length !== slots.length) return moved;
  const parts = [];
  for (const [i, slot] of slots.entries()) {
    const { clipId, shotId, picture, sceneStart, takeStart, takeEnd, filed } = slot;
    const window = mapping.windows[i]!;
    if (sceneStart !== first.sceneStart + takeStart || window.suggestedIn !== takeStart || !filed ||
      Math.abs(filed.inSec * fps - takeStart) > 1e-6 || Math.abs(filed.outSec * fps - takeEnd) > 1e-6) return [];
    parts.push({ clipId, shotId, picture, sceneStart, approvedStart: sceneStart, takeStart, takeEnd });
  }
  const duration = slots.at(-1)!.takeEnd;
  return [{ id: first.clipId, sceneStart: first.sceneStart, duration, plannedIn: 0, sourceIn: 0, sourceEnd: duration,
    slots: parts, moves: [], lines: null }];
}

/** Sync reviews cover the original source frames under each voice. */
export function slotShiftsDialogue(review: Review, clipId: string, sourceInFrame: number) {
  const slot = review.mapping?.windows.find(item => item.clipId === clipId);
  if (!slot || !review.retake || slot.plannedIn === sourceInFrame) return false;
  const { plan } = JSON.parse(review.retake.record.snapshot) as AnimaticRange;
  return plan.audio.some(line => line.role === "dialogue" && returnSpeechFrames(slot, line, review.fps));
}

/** Both the inspector and the writer derive the batch from the filed
 * pass. Under dialogue only a measured reply can start off its planned frame. */
export function returnPictureChange(production: ProductionBundle, review: Review, groupId: string, sourceInFrame?: number,
  withDialogue = false) {
  const state = production.timeline;
  const { mapping, picture, retake, sourcePath, slots, cuts } = review;
  if (state?.status !== "ready" || !state.hash || !mapping || !retake || !sourcePath || !picture ||
    state.timeline.frameRate !== review.fps || !cuts || cuts.length !== slots.length - 1 ||
    picture.samples.some(sample => sample.finding && !sample.excepted)) return null;
  const source = production.takes.find(take => take.id === retake.sourceId);
  if (!source || source.qc?.status === "degraded" || source.segment || source.mediaHash !== picture.sourceHash) return null;
  const slot = mapping.windows.find(item => item.clipId === groupId);
  if (!slot) return null;
  const shiftedMaster = !withDialogue && sourceInFrame !== undefined && slotShiftsDialogue(review, groupId, sourceInFrame);
  if (shiftedMaster) {
    // A different line ending can rule out keeping the movie's sound
    // while its first word still tells us exactly where to start picture.
    const cue = returnCueSlip(slot, review.dialogue);
    if (slots.length < 2 || !review.info?.hasAudio || !matchesSentTake(review.decision) ||
      cue?.kind !== "fits" || !cue.measured || cue.start !== sourceInFrame ||
      slots.some(item => item.segmentId && production.selections[item.shotId]?.acceptedTakeId === item.segmentId)) return null;
  }
  const proposal = sourceInFrame !== undefined ? returnSlotConform(slot, sourceInFrame)
    : withDialogue && review.tailSlip ? returnGroupSlip(mapping.windows, review.tailSlip)
    : returnPictureProposals(review).find(item => item.id === groupId);
  if (!proposal || proposal.id !== groupId) return null;
  // A single-shot file has no segment. Only its measured video bounds apply.
  const direct = slots.length === 1 && !slots[0]!.segmentId && review.info?.hasVideo;
  const targets = direct ? [{ ...slots[0]!, segmentId: source.id,
    filed: { inSec: 0, outSec: review.info!.durationSec, cut: null } }] : slots;
  const edits = returnPictureEdits(state.timeline, targets, proposal);
  if (!edits) return null;
  const switches = [];
  const shots = production.scenes.flatMap(orderedShots);
  for (const { shotId, clipId } of proposal.slots) {
    const slot = targets.find(item => item.clipId === clipId)!;
    const take = production.takes.find(item => item.id === slot.segmentId);
    const selected = production.selections[shotId];
    const camera = review.decision.request.inputVideos?.[0]?.bindings[0];
    const blockout = camera?.role === "camera" && camera.shotId === shotId && camera.path === slot.picture;
    if (shots.filter(shot => shot.id === shotId).length !== 1 || !slot.picture || !take || take.kind !== "clip" || take.provider !== "topview" ||
      (!direct && take.segment?.passTakeId !== source.id) || take.coversShots.length !== 1 || take.coversShots[0] !== shotId ||
      selected?.acceptedTakeId || selected?.trimInSec || (!selected?.startFrameArtifactId && !blockout)) return null;
    switches.push({ kind: "switch-take" as const, shotId, takeId: take.id });
  }
  const commands = [...switches, ...edits];
  const expectedDigest = "sha256:" + sha256Hex(canonicalJson({
    sourceId: source.id, sourceHash: source.mediaHash, approval: retake.record.digest, approvalId: retake.record.requestId,
    ...(shiftedMaster && { dialogue: review.dialogue.cues }),
    timeline: state.hash, selections: switches.map(item => production.selections[item.shotId] ?? null), proposal, commands,
  }));
  return { expectedDigest, sourceId: source.id, groupId, baseRevision: state.timeline.revision, timelineHash: state.hash,
    record: retake.record, sourcePath, sourceHash: picture.sourceHash, switches, edits, commands, proposal, shiftedMaster };
}
