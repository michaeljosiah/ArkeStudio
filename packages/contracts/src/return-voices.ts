import type { ArtifactSidecar } from "./artifact.js";
import { retainedMediaPath } from "./animatic-approval.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import type { RenderPlan } from "./render-plan.js";
import { previewReturnSlot, returnScenePauses, returnSoundRange, returnTiming } from "./return-mapping.js";
import { returnDialogueAudition } from "./return-sound.js";
import { returnSlotClip } from "./return-picture-edit.js";
import { sha256Hex } from "./sha256.js";
import type { AnimaticRange } from "./take-timing.js";
import { matchesSentTake } from "./topview.js";
import { topviewReturnReview } from "./topview-return.js";
import { basePictureTrack, type ProductionTimeline, type TimelineClip, type TimelineClipCommand } from "./timeline.js";

type Reading = Extract<TimelineClip["source"], { kind: "performance" }>;
type Choice = NonNullable<Reading["takeSound"]>;

// A manual trim or a different selected movie no longer belongs to this switch.
function appliedSlips(production: ProductionBundle, timeline: ProductionTimeline, takeId?: string) {
  const picture = basePictureTrack(timeline);
  const slips = new Map<string, number>();
  for (const track of timeline.tracks) for (const clip of track.clips) {
    const choice = clip.source.kind === "performance" && clip.source.takeSound;
    if (!choice || !choice.slip || (takeId && choice.takeId !== takeId)) continue;
    const { clipId, frames } = choice.slip;
    const shot = picture?.clips.find(item => item.id === clipId);
    if (shot?.source.kind === "shot" && shot.audio === "mute" &&
      production.selections[shot.source.shotId]?.acceptedTakeId === choice.takeId &&
      returnSlotClip(timeline, shot.source.shotId, clipId, choice.slip.duration, frames)) slips.set(clipId, frames);
  }
  return slips;
}

function master(clip: TimelineClip, takeId?: string) {
  if (clip.source.kind !== "performance" || !clip.source.takeSound || (takeId && clip.source.takeSound.takeId !== takeId)) return clip;
  const { takeSound: _choice, ...source } = clip.source;
  return { ...clip, source };
}

/** R-34. Compare on the master's clock, including after switching several groups. */
function originalMix(production: ProductionBundle) {
  const state = production.timeline;
  if (state?.status !== "ready") return production;
  const slips = appliedSlips(production, state.timeline);
  const timeline = { ...state.timeline, tracks: state.timeline.tracks.map(track =>
    ({ ...track, clips: track.clips.map(clip => slips.has(clip.id) ? { ...clip, sourceInFrames: 0 } : master(clip)) })) };
  return { ...production, timeline: { ...state, timeline } };
}

/** R-32. For a single shifted line with no spare footage, the approved
 * Dialogue window can still contain every word. Only an automatic dip
 * on a continuous bed can follow it without a wider conform. */
function changedPause(timeline: ProductionTimeline, review: NonNullable<ReturnType<typeof topviewReturnReview>>,
  approved: AnimaticRange, takeId: string, index: number, clipId: string, passStart: number, dip: Choice["dip"]) {
  const { dialogue, slots, sceneSpeech } = review;
  const cue = dialogue.cues[index];
  if (!cue?.master || cue.firstWordFrame === undefined || !sceneSpeech) return null;
  const shift = cue.firstWordFrame - cue.master.firstWordFrame;
  // All other lines are on their approved frames. Include them as neighbours
  // even when they were ordered and returned in this same pass.
  const changes = returnScenePauses(sceneSpeech, slots, { ...dialogue, cues: [cue] });
  if (!changes?.length || changes.some(item => item.words < 0)) return null;
  // The saved mix is scene-local. Check subtitles and effects on today's
  // Cut clock, even after a different episode moves the entire scene.
  const from = (slots[0]!.sceneStart + cue.startFrame) / review.fps;
  const to = (slots[0]!.sceneStart + cue.endFrame) / review.fps;
  const startFrame = passStart + cue.startFrame, endFrame = passStart + cue.endFrame;
  const { plan } = approved;
  if (plan.audio.some(item => item.startSec < to && item.endSec > from &&
    ((!dip && item.role !== "dialogue") || item.rides?.length || item.fadeIn || item.fadeOut)) ||
    timeline.tracks.some(track =>
      track.effects?.some(item => item.startFrame < endFrame && item.startFrame + item.durationFrames > startFrame) ||
      track.cues?.some(item => item.startFrame < endFrame && item.endFrame > startFrame) ||
      track.clips.some(({ source }) => source.kind === "performance" && source.takeSound?.pauseDigest &&
        source.takeSound.takeId !== takeId && sceneSpeech.some(line => line.performanceId === source.performanceId)))) return null;
  const digest = "sha256:" + sha256Hex(canonicalJson({ takeId, approval: review.decision.request.approvalDigest,
    performanceId: cue.performanceId, first: cue.firstWordFrame, end: cue.lastWordEnd, shift, changes }));
  return { changes, shift, digest, speaker: cue.speaker, dip, clipId, performanceId: cue.performanceId,
    approvedFrame: passStart + cue.master.firstWordFrame, workingFrame: passStart + cue.firstWordFrame };
}

/** R-32, R-34–35, R-65. Prefer keeping the approved clock by slipping
 * the picture and voice together within the measured footage. */
export function checkedReturnVoices(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], takeId: string) {
  const state = production.timeline;
  const pass = production.takes.find(item => item.id === takeId && !item.segment);
  const shot = pass?.coversShots[0];
  if (state?.status !== "ready" || !pass?.mediaHash || !shot) return null;
  const original = originalMix(production);
  const review = topviewReturnReview(original, pass, shot, artifacts);
  if (!review?.remake || !review.sourcePath || !review.sourceFrames || !review.info?.hasAudio ||
    !review.picture || review.findings.length || review.picture.samples.some(item => item.finding && !item.excepted) ||
    !review.dialogue.heard.length || !matchesSentTake(review.decision)) return null;
  const { record, request } = review.remake;
  const { fps, slots, dialogue } = review;
  const range = returnSoundRange(slots, 0, review.sourceFrames);
  if (request.sound !== "checked-return-or-master" || !range || range.sourceEnd !== request.durationFrames ||
    slots.some(slot => production.selections[slot.shotId]?.acceptedTakeId !== (slots.length === 1 ? takeId : slot.segmentId))) return null;
  const timing = returnTiming(dialogue, 0, range.sourceEnd);
  if (!timing?.measured || timing.lines.length !== dialogue.cues.length ||
    timing.lines.some(line => !line.master || line.lastWordEnd !== line.master.lastWordEnd + line.offset)) return null;
  const approved = JSON.parse(record.snapshot) as AnimaticRange;
  let slip: Choice["slip"];
  let pause: ReturnType<typeof changedPause> = null;
  const moved = timing.lines.findIndex(line => line.offset !== 0);
  if (moved >= 0) {
    if (original.timeline?.status !== "ready") return null;
    const line = timing.lines[moved]!;
    const slot = slots.find(item => item.takeStart <= line.startFrame && item.takeEnd >= line.endFrame);
    if (!slot) return null;
    const clip = returnSlotClip(original.timeline.timeline, slot.shotId, slot.clipId, slot.takeEnd - slot.takeStart);
    if (clip?.source.kind !== "shot" || clip.audio !== "mute") return null;
    const audition = returnDialogueAudition(review);
    if (!audition) return null;
    if (audition.sourceIn) {
      if (slots.length !== 1 || audition.sourceIn !== timing.shift) return null;
      slip = { clipId: clip.id, frames: audition.sourceIn, duration: clip.durationFrames };
    } else {
      // Keep the cut if the shifted line has no handle. A second moved
      // line or an unverified boundary needs a wider timing comparison.
      const window = review.mapping?.windows.find(item => item.clipId === clip.id);
      if (!window || !previewReturnSlot(window, slot.takeStart) || previewReturnSlot(window, slot.takeStart + line.offset) ||
        timing.lines.some((item, i) => i !== moved && item.offset !== 0)) return null;
      pause = changedPause(state.timeline, review, approved, takeId, moved, clip.id, clip.startFrame - slot.takeStart, audition.dip);
      if (!pause) return null;
    }
  }
  const guides = new Set(request.inputAudios.map(item => item.digest));
  if (approved.plan.audio.some(item => item.role !== "dialogue" &&
    record.media.some(file => file.path === item.path && guides.has(file.hash)))) return null;
  const voices = new Map<string, Choice>();
  for (const cue of dialogue.cues) {
    const guide = request.inputAudios.find(item => item.name === cue.guide?.name);
    const voice = approved.plan.audio.find(item => item.role === "dialogue" && item.clipId &&
      approved.cues[item.clipId]?.sourceId === cue.performanceId);
    if (!voice?.clipId || !guide || voices.has(voice.clipId) || voice.loopSec || voice.sourceInSec ||
      !record.media.some(item => item.path === voice.path && item.hash === guide.digest) ||
      !guide.bindings.some(item => item.role === "guide" && item.path === retainedMediaPath(record, voice.path)) ||
      Math.abs(voice.startSec * fps - range.sceneStart - cue.startFrame) > 1e-6 ||
      Math.abs(voice.endSec * fps - range.sceneStart - cue.endFrame) > 1e-6) return null;
    const change = pause?.performanceId === cue.performanceId ? pause : null;
    voices.set(voice.clipId, { takeId, sourceHash: pass.mediaHash, offsetSec: (cue.startFrame + (slip?.frames ?? 0)) / fps,
      ...(slip ? { slip } : {}), ...(change ? { pauseDigest: change.digest } : {}), ...(change?.dip && { dip: change.dip }) });
  }
  return { voices, record, sourcePath: review.sourcePath, sourceHash: pass.mediaHash, slip, pause };
}

export interface PauseRevision {
  clipId: string;
  approvedFrame: number;
  workingFrame: number;
  changes: NonNullable<ReturnType<typeof returnScenePauses>>;
}

/** An ordinary clip from the same movie cannot stand in for a line. Only
 * consider the bindings heard in the inspected or delivered interval. */
function verifiedVoices(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], plan: RenderPlan) {
  const state = production.timeline;
  if (state?.status !== "ready") return null;
  const heard = new Set(plan.audio.map(item => item.clipId));
  const checked = new Map<string, Choice>();
  const pauses: PauseRevision[] = [];
  const slips = appliedSlips(production, state.timeline);
  const passes = new Map<string, ReturnType<typeof checkedReturnVoices>>();
  for (const track of state.timeline.tracks) for (const clip of track.clips) {
    const choice = clip.source.kind === "performance" && clip.source.takeSound;
    if (!choice || !heard.has(clip.id)) continue;
    const id = choice.takeId;
    if (!passes.has(id)) passes.set(id, checkedReturnVoices(production, artifacts, id));
    const pass = passes.get(id);
    const expected = pass?.voices.get(clip.id);
    if (!pass || !expected || canonicalJson(expected) !== canonicalJson(choice) ||
      (choice.slip && slips.get(choice.slip.clipId) !== choice.slip.frames) ||
      plan.audio.some(item => item.path === pass.sourcePath && (!item.clipId || !pass.voices.has(item.clipId)))) return null;
    checked.set(clip.id, choice);
    if (choice.pauseDigest && pass.pause) {
      const { clipId, approvedFrame, workingFrame, changes } = pass.pause;
      pauses.push({ clipId, approvedFrame, workingFrame, changes });
    }
  }
  return { checked, pauses };
}

export function verifiedVoiceClips(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], plan: RenderPlan) {
  return verifiedVoices(production, artifacts, plan)?.checked ?? null;
}

/** Rebuilding a Take Score must still name the original guide. */
export function masterComparison(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], range: AnimaticRange) {
  const verified = verifiedVoices(production, artifacts, range.plan);
  return verified?.checked.size ? { production: originalMix(production), pauses: verified.pauses } : null;
}

function changeClips(timeline: ProductionTimeline, takeId: string, voices?: ReturnType<typeof checkedReturnVoices>) {
  const commands: TimelineClipCommand[] = [];
  for (const track of timeline.tracks) for (const clip of track.clips) {
    const source = clip.source;
    if (source.kind !== "performance") continue;
    let next = master(clip, takeId);
    if (voices) {
      const takeSound = voices.voices.get(clip.id);
      if (!takeSound) continue;
      // Source-relative analysis cannot be reused on a different recording.
      if (source.takeSound || clip.soundGate || clip.soundTame || clip.loop) return null;
      next = { ...clip, source: { ...source, takeSound } };
    }
    if (next === clip) continue;
    commands.push({ kind: "delete", clipId: clip.id }, { kind: "place", trackId: track.id, clip: next });
  }
  return commands.length && (!voices || commands.length === voices.voices.size * 2) ? commands : null;
}

/** Restoring the original readings must also work after the return fails
 * a new check or becomes unavailable. Never replace a different pass. */
export function returnVoiceChange(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], takeId: string) {
  const state = production.timeline;
  if (state?.status !== "ready" || !state.hash) return null;
  const restore = changeClips(state.timeline, takeId);
  const checked = restore ? null : checkedReturnVoices(production, artifacts, takeId);
  const commands = restore ?? (checked && changeClips(state.timeline, takeId, checked));
  if (!commands) return null;
  const slip = checked?.slip;
  const restoring = restore && appliedSlips(production, state.timeline, takeId);
  const picture = basePictureTrack(state.timeline);
  for (const clip of picture?.clips ?? []) {
    if (clip.id !== slip?.clipId && !restoring?.has(clip.id)) continue;
    if (!picture || clip.source.kind !== "shot") return null;
    if (clip.source.animaticBlockoutId) {
      // Only the Animatic inspector can choose a blockout. Move the source
      // window on the existing clip without placing or clearing its pin.
      const deltaFrames = (slip?.frames ?? 0) - clip.sourceInFrames;
      if (!deltaFrames || Math.abs(deltaFrames) >= clip.durationFrames) return null;
      const clipId = clip.id;
      commands.push({ kind: "trim", clipId, edge: deltaFrames > 0 ? "start" : "end", deltaFrames },
        { kind: "move-to-frame", clipId, startFrame: clip.startFrame + Math.max(0, -deltaFrames) },
        { kind: "trim", clipId, edge: deltaFrames > 0 ? "end" : "start", deltaFrames });
    } else {
      commands.push({ kind: "delete", clipId: clip.id }, { kind: "place", trackId: picture.id,
        clip: { ...clip, sourceInFrames: slip?.frames ?? 0 } });
    }
  }
  const sound = checked ? "take" as const : "master" as const;
  const expectedDigest = "sha256:" + sha256Hex(canonicalJson({ takeId, sound, commands, timeline: state.hash,
    approvalId: checked?.record.requestId ?? null, approvalDigest: checked?.record.digest ?? null }));
  return { sound, commands, expectedDigest, checked, groupId: checked?.pause ? "dialogue-pause" : "dialogue",
    shift: slip?.frames ?? 0, restorePicture: !!restoring?.size,
    baseRevision: state.timeline.revision, timelineHash: state.hash };
}
