import type { ArtifactSidecar } from "./artifact.js";
import { retainedMediaPath } from "./animatic-approval.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import type { RenderPlan } from "./render-plan.js";
import { returnSoundRange, returnTiming } from "./return-mapping.js";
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
    if (shot?.source.kind === "shot" && !shot.source.animaticBlockoutId && shot.audio === "mute" &&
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

/** R-32, R-34–35, R-65. Reuse the measured preview. A single shot
 * can use its spare tail without moving a scene boundary or any cue. */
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
  if (!timing?.measured || timing.shift === undefined || timing.lines.length !== dialogue.cues.length) return null;
  const shift = timing.shift;
  if (timing.lines.some(line => !line.master || line.lastWordEnd !== line.master.lastWordEnd + shift)) return null;
  let slip: Choice["slip"];
  if (shift) {
    if (slots.length !== 1 || returnDialogueAudition(review)?.sourceIn !== shift || original.timeline?.status !== "ready") return null;
    const clip = returnSlotClip(original.timeline.timeline, shot, slots[0]!.clipId, request.durationFrames);
    if (clip?.source.kind !== "shot" || clip.source.animaticBlockoutId || clip.audio !== "mute") return null;
    slip = { clipId: clip.id, frames: shift, duration: clip.durationFrames };
  }
  const approved = JSON.parse(record.snapshot) as AnimaticRange;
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
    voices.set(voice.clipId, { takeId, sourceHash: pass.mediaHash, offsetSec: (cue.startFrame + shift) / fps, ...(slip ? { slip } : {}) });
  }
  return { voices, record, sourcePath: review.sourcePath, sourceHash: pass.mediaHash, slip };
}

/** An ordinary clip from the same movie cannot stand in for a line. Only
 * consider the bindings heard in the inspected or delivered interval. */
export function verifiedVoiceClips(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], plan: RenderPlan) {
  const state = production.timeline;
  if (state?.status !== "ready") return null;
  const heard = new Set(plan.audio.map(item => item.clipId));
  const checked = new Map<string, Choice>();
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
  }
  return checked;
}

/** Rebuilding a Take Score must still name the original guide. */
export function masterComparison(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], range: AnimaticRange) {
  return verifiedVoiceClips(production, artifacts, range.plan)?.size ? originalMix(production) : null;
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
    if (!picture || clip.source.kind !== "shot" || clip.source.animaticBlockoutId) return null;
    commands.push({ kind: "delete", clipId: clip.id }, { kind: "place", trackId: picture.id,
      clip: { ...clip, sourceInFrames: slip?.frames ?? 0 } });
  }
  const sound = checked ? "take" as const : "master" as const;
  const expectedDigest = "sha256:" + sha256Hex(canonicalJson({ takeId, sound, commands, timeline: state.hash,
    approvalId: checked?.record.requestId ?? null, approvalDigest: checked?.record.digest ?? null }));
  return { sound, commands, expectedDigest, checked, shift: slip?.frames ?? 0, restorePicture: !!restoring?.size,
    baseRevision: state.timeline.revision, timelineHash: state.hash };
}
