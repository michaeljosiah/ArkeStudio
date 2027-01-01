import type { ArtifactSidecar } from "./artifact.js";
import { latestAnimatic, retainedMediaPath } from "./animatic-approval.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import type { RenderPlan } from "./render-plan.js";
import { previewReturnSlot, returnLineGaps, returnScenePauses, returnSoundRange, returnTiming, type ReturnScenePause } from "./return-mapping.js";
import { matchesReturnVoiceWindow, returnDialogueAudition } from "./return-sound.js";
import { returnSlotConform } from "./return-conform.js";
import { returnPictureChange, returnSlotClip, singleShotClip } from "./return-picture-edit.js";
import { legacySceneView } from "./scene-flow.js";
import { linkedSoundCues } from "./score-record.js";
import { sha256Hex } from "./sha256.js";
import { captureAnimaticRange, type AnimaticRange } from "./take-timing.js";
import { matchesSentTake } from "./topview.js";
import { topviewReturnReview } from "./topview-return.js";
import { applyTimelineCommands, basePictureTrack, MixSettingsSchema, sourceLengthFramesFor, type ProductionTimeline, type TimelineClip, type TimelineClipCommand } from "./timeline.js";

type Reading = Extract<TimelineClip["source"], { kind: "performance" }>;
type Choice = NonNullable<Reading["takeSound"]>;

/** Which readings use this movie on the Cut. Placement alone cannot
 * tell us whether the director kept a line or its master. */
export function takeDialogueIds(timeline: ProductionTimeline, takeId: string): ReadonlySet<string> {
  return new Set(timeline.tracks.flatMap(track => track.clips.flatMap(({ source }) =>
    source.kind === "performance" && source.takeSound?.takeId === takeId ? [source.performanceId] : [])));
}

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

/** Restore only the named pass for rejection, or all groups for comparison. */
export function masterTracks(production: ProductionBundle, timeline: ProductionTimeline, takeId?: string) {
  const slips = appliedSlips(production, timeline, takeId);
  return timeline.tracks.map(track => ({ ...track, clips: track.clips.map(clip =>
    slips.has(clip.id) ? { ...clip, sourceInFrames: 0 } : master(clip, takeId)) }));
}

/** R-34. Compare on the master's clock, including after switching several groups. */
function originalMix(production: ProductionBundle) {
  const state = production.timeline;
  if (state?.status !== "ready") return production;
  const timeline = { ...state.timeline, tracks: masterTracks(production, state.timeline) };
  return { ...production, timeline: { ...state, timeline } };
}

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

/** R-32. Measure each shared pause once, using both returned word edges.
 * Show it before the reply if that moved, otherwise after the question. */
function pausesByLine({ sceneSpeech, slots, dialogue }: Review, sourceIn: number) {
  const outer = returnScenePauses(sceneSpeech, slots, dialogue, sourceIn);
  const gaps = returnLineGaps(slots, dialogue);
  if (!outer || gaps.length !== dialogue.cues.length - 1 || !outer.length && !gaps.length) return null;
  const changes = dialogue.cues.map((): PauseRevision["changes"] => []);
  for (const pause of outer) if (pause.side === "before") changes[0]!.push(pause);
  for (const { cue, masterFrames, wordFrames } of gaps) {
    if (masterFrames === undefined || wordFrames < 0) return null;
    const reply = dialogue.cues[cue]!;
    const moved = reply.firstWordFrame !== reply.master!.firstWordFrame + sourceIn - slots[0]!.takeStart;
    changes[moved ? cue : cue - 1]!.push({ side: moved ? "before" : "after", master: masterFrames, words: wordFrames });
  }
  for (const pause of outer) if (pause.side === "after") changes.at(-1)!.push(pause);
  return changes;
}

/** A shifted line must still fit its approved Dialogue window. Only an
 * automatic dip on a continuous bed can follow it without a wider conform. */
function changedPause(timeline: ProductionTimeline, review: Review, approved: AnimaticRange, takeId: string,
  index: number, clipId: string, passStart: number, sourceIn: number, dip: Choice["dip"], changes: PauseRevision["changes"]) {
  const { dialogue, slots, sceneSpeech } = review;
  const cue = dialogue.cues[index];
  if (!cue?.master || cue.firstWordFrame === undefined || cue.lastWordEnd === undefined ||
    !sceneSpeech || changes.some(item => item.words < 0)) return null;
  const first = cue.firstWordFrame - sourceIn, end = cue.lastWordEnd - sourceIn;
  const shift = first - cue.master.firstWordFrame;
  // The saved mix is scene-local. Check subtitles and effects on today's
  // Cut clock, even after a different episode moves the entire scene.
  const origin = slots[0]!.sceneStart - slots[0]!.takeStart;
  const from = (origin + cue.startFrame) / review.fps;
  const to = (origin + cue.endFrame) / review.fps;
  const startFrame = passStart + cue.startFrame, endFrame = passStart + cue.endFrame;
  const { plan } = approved;
  if (plan.audio.some(item => item.startSec < to && item.endSec > from &&
    ((!dip && item.role !== "dialogue") || item.rides?.length || item.fadeIn || item.fadeOut)) ||
    timeline.tracks.some(track =>
      track.effects?.some(item => item.startFrame < endFrame && item.startFrame + item.durationFrames > startFrame) ||
      track.cues?.some(item => item.startFrame < endFrame && item.endFrame > startFrame) ||
      track.clips.some(({ source }) => source.kind === "performance" && source.takeSound?.pauseDigest &&
        source.takeSound.takeId !== takeId && sceneSpeech.some(line => line.performanceId === source.performanceId)))) return null;
  // Existing multi-line edits stored only the gaps between speakers.
  // The pinned scene and word edges already fix the two outside holds.
  const savedChanges = sceneSpeech.length === 1 ? changes : changes.filter(pause => !pause.sceneEdge);
  const digest = "sha256:" + sha256Hex(canonicalJson({ takeId, approval: review.decision.request.approvalDigest,
    performanceId: cue.performanceId, first: cue.firstWordFrame, end: cue.lastWordEnd, shift, changes: savedChanges }));
  // A different duration needs its own comparison. Word ends are exclusive.
  const lastWord = end === cue.master.lastWordEnd + shift ? undefined
    : { approved: passStart + cue.master.lastWordEnd - 1, working: passStart + end - 1 };
  return { changes, shift, digest, speaker: cue.speaker, dip, clipId, performanceId: cue.performanceId, lastWord,
    approvedFrame: passStart + cue.master.firstWordFrame, workingFrame: passStart + first };
}

/** A reading can run over a reaction. Check the entire Dialogue window
 * against the pictures actually playing there. One fixed boundary stops
 * the whole line slipping, but a missing or edited shot stops review. */
function pausePicture(timeline: ProductionTimeline, review: Review,
  line: NonNullable<ReturnType<typeof returnTiming>>["lines"][number]) {
  let passStart: number | undefined, clipId: string | undefined;
  // Slipping an on-time entrance cannot fix a change in the length of the line.
  const sourceIn = review.conform?.sourceIn ?? 0;
  let canSlip = line.offset !== sourceIn;
  const at = canSlip ? line.firstWordFrame : line.lastWordEnd - 1;
  for (const part of review.conform?.slots ?? review.slots) {
    // The first segment owns the spare frames. Later segments already
    // start on their measured cut. Compare clips on the approved clock.
    const start = part.takeStart - sourceIn;
    if (part.takeEnd - sourceIn <= line.startFrame || start >= line.endFrame) continue;
    const duration = part.takeEnd - part.takeStart;
    // Reviewing a different pause leaves the picture frames and their fades in place.
    const clip = singleShotClip(timeline, part.shotId, part.clipId, duration, start === 0 ? sourceIn : 0);
    const window = review.mapping?.windows.find(item => item.clipId === part.clipId);
    if (!clip || clip.audio !== "mute" || !window) return null;
    passStart ??= clip.startFrame - start;
    if (clip.startFrame !== passStart + start) return null;
    const placed = { ...window, duration };
    if (!previewReturnSlot(placed, part.takeStart)) return null;
    if (!previewReturnSlot(placed, start + line.offset)) canSlip = false;
    if (part.takeStart <= at && at < part.takeEnd) clipId = clip.id;
  }
  return !canSlip && clipId && passStart !== undefined ? { clipId, passStart } : null;
}

/** R-32, R-34–35, R-65. Prefer keeping the approved clock by slipping
 * the picture and voice together within the measured footage. */
export function checkedReturnVoices(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], takeId: string) {
  return compareVoices(production, artifacts, takeId);
}

// A report can be reopened after placement. Reconstruct the original mix
// for that report, a retake, or delivery that excluded the affected frames.
// Verify the words, bindings, pause and every other source as usual.
function compareVoices(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], takeId: string, retakeFor?: string) {
  const state = production.timeline;
  const pass = production.takes.find(item => item.id === takeId && !item.segment);
  const shot = pass?.coversShots[0];
  if (state?.status !== "ready" || !pass?.mediaHash || !shot) return null;
  const original = originalMix(production);
  const review = topviewReturnReview(original, pass, shot, artifacts, retakeFor);
  if (!review?.remake || !review.sourcePath || !review.sourceFrames || !review.info?.hasAudio ||
    !review.picture || (review.findings.length && !review.conform) ||
    (takeId !== retakeFor && review.picture.samples.some(item => item.finding && !item.excepted)) ||
    !review.dialogue.heard.length || !matchesSentTake(review.decision)) return null;
  const { record, request } = review.remake;
  const { fps, slots, dialogue } = review;
  if (request.sound !== "checked-return-or-master") return null;
  // A director can keep one on-time line, then place the next picture
  // muted. Recover the first choice from its readings, even when both
  // pictures now come from this pass. A new choice still uses the pictures.
  let part = review.conform?.slots.length === 1 ? review.conform : null;
  if (!review.conform && slots.length > 1) {
    let selected = slots.filter(slot => slot.segmentId && production.selections[slot.shotId]?.acceptedTakeId === slot.segmentId);
    if (selected.length > 1) {
      const kept = takeDialogueIds(state.timeline, takeId);
      const lines = dialogue.cues.filter(cue => kept.has(cue.performanceId));
      if (lines.length && lines.length < dialogue.cues.length) {
        selected = selected.filter(slot => lines.every(cue => cue.startFrame >= slot.takeStart && cue.endFrame <= slot.takeEnd));
      }
    }
    if (selected.length === 1) {
      const slot = review.mapping?.windows.find(item => item.clipId === selected[0]!.clipId);
      if (!slot || singleShotClip(state.timeline, slot.shotId, slot.clipId, slot.duration)?.audio !== "mute") return null;
      part = returnSlotConform(slot, slot.plannedIn);
      if (!part) return null;
    }
  }
  const range = part ? { sourceIn: part.plannedIn, sourceEnd: part.plannedIn + part.duration, sceneStart: part.sceneStart }
    : returnSoundRange(slots, 0, review.sourceFrames);
  if (!range || (!part && range.sourceEnd !== request.durationFrames) ||
    slots.some(slot => (!part || slot.clipId === part.id) &&
      production.selections[slot.shotId]?.acceptedTakeId !== (slots.length === 1 ? takeId : slot.segmentId))) return null;
  const cues = part ? dialogue.cues.filter(cue => cue.startFrame >= range.sourceIn && cue.endFrame <= range.sourceEnd) : dialogue.cues;
  const timing = returnTiming(dialogue, range.sourceIn, range.sourceEnd);
  if (!timing?.measured || timing.lines.length !== cues.length || timing.lines.some(line => !line.master)) return null;
  const changed = (line: typeof timing.lines[number], sourceIn: number) =>
    line.offset !== sourceIn || line.lastWordEnd !== line.master!.lastWordEnd + sourceIn;
  const approved = JSON.parse(record.snapshot) as AnimaticRange;
  let slip: Choice["slip"];
  const pauses = [];
  if (part || review.conform?.sourceIn || timing.lines.some(line => changed(line, 0))) {
    if (original.timeline?.status !== "ready") return null;
    const audition = returnDialogueAudition(review, part ? { clipId: part.id, start: part.sourceIn } : undefined);
    if (!audition) return null;
    const offset = audition.sourceIn - range.sourceIn;
    let comparison = review;
    let slippedPicture: { clipId: string; passStart: number } | undefined;
    if (part) {
      // Only this shot uses the returned words. Its neighbours still
      // play the approved readings and its picture is already aligned.
      const slot = slots.find(item => item.clipId === part.id);
      const clip = basePictureTrack(original.timeline.timeline)?.clips.find(item => item.id === part.id);
      if (!slot || !clip || offset !== timing.shift) return null;
      comparison = { ...review, slots: [slot], dialogue: { ...dialogue, cues } };
      slippedPicture = { clipId: clip.id, passStart: clip.startFrame - slot.takeStart };
    } else if (review.conform?.sourceIn) {
      // The measured group already includes the trim. Compare the
      // remaining pauses there without slipping the picture twice.
      if (timing.shift !== review.conform.sourceIn || audition.sourceIn !== timing.shift) return null;
    } else if (audition.sourceIn) {
      const [slot] = slots;
      if (!slot || slots.length !== 1 || audition.sourceIn !== timing.shift) return null;
      const clip = returnSlotClip(original.timeline.timeline, slot.shotId, slot.clipId, slot.takeEnd - slot.takeStart);
      if (clip?.source.kind !== "shot" || clip.audio !== "mute") return null;
      slip = { clipId: clip.id, frames: audition.sourceIn, duration: clip.durationFrames };
      slippedPicture = { clipId: clip.id, passStart: clip.startFrame };
    }
    // Align the first word before comparing pauses. A different ending
    // still needs confirmation even if the shot has enough spare frames.
    if (timing.lines.some(line => changed(line, offset))) {
      const changes = pausesByLine(comparison, audition.sourceIn);
      if (!changes) return null;
      for (const [i, line] of timing.lines.entries()) {
        if (!changed(line, offset)) continue;
        const picture = slippedPicture ?? pausePicture(original.timeline.timeline, review, line);
        if (!picture) return null;
        const pause = changedPause(state.timeline, comparison, approved, takeId, i, picture.clipId,
          picture.passStart, offset, audition.dips[i], changes[i]!);
        if (!pause) return null;
        const target = production.performances.find(read => read.id === pause.performanceId)?.target;
        const scene = production.scenes.find(item => item.id === target?.sceneId);
        const spots = linkedSoundCues(scene?.score?.spots).filter(cue => cue.blockId === target?.blockId);
        const notes = scene?.score?.sound?.cues?.filter(cue => cue.blockId === target?.blockId) ?? [];
        const linked = [...notes, ...spots].map(cue => cue.text);
        pauses.push({ ...pause, ...(linked.length && { cues: linked }),
          ...(spots.length && { spots: spots.map(cue => cue.spot) }) });
      }
    }
  }
  const guides = new Set(request.inputAudios.map(item => item.digest));
  if (approved.plan.audio.some(item => item.role !== "dialogue" &&
    record.media.some(file => file.path === item.path && guides.has(file.hash)))) return null;
  const voices = new Map<string, Choice>();
  const origin = range.sceneStart - range.sourceIn;
  const shift = part ? part.sourceIn - part.plannedIn : slip?.frames ?? review.conform?.sourceIn ?? 0;
  for (const cue of cues) {
    const guide = request.inputAudios.find(item => item.name === cue.guide?.name);
    const voice = approved.plan.audio.find(item => item.role === "dialogue" && item.clipId &&
      approved.cues[item.clipId]?.sourceId === cue.performanceId);
    if (!voice?.clipId || !guide || voices.has(voice.clipId) || voice.loopSec || voice.sourceInSec ||
      !record.media.some(item => item.path === voice.path && item.hash === guide.digest) ||
      !guide.bindings.some(item => item.role === "guide" && item.path === retainedMediaPath(record, voice.path)) ||
      Math.abs(voice.startSec * fps - origin - cue.startFrame) > 1e-6 ||
      !matchesReturnVoiceWindow(voice, cue, fps, origin, shift)) return null;
    const change = pauses.find(item => item.performanceId === cue.performanceId);
    voices.set(voice.clipId, { takeId, sourceHash: pass.mediaHash, offsetSec: (cue.startFrame + shift) / fps,
      ...(slip ? { slip } : {}), ...(change ? { pauseDigest: change.digest } : {}), ...(change?.dip && { dip: change.dip }) });
  }
  return { voices, record, sourcePath: review.sourcePath, sourceHash: pass.mediaHash, slip, pauses,
    singleShot: !!part && slots.length > 1 };
}

export interface PauseRevision {
  clipId: string;
  approvedFrame: number;
  workingFrame: number;
  lastWord?: { approved: number; working: number };
  changes: ReturnScenePause[];
}

/** R-34–36. Recheck an already placed voice against the mix that supplied
 * the order. Only the film-wide controls can differ. The actual review and
 * export always use today's Cut, and new orders still need a current edit. */
export function dialogueAtApprovedMix(production: ProductionBundle, sceneId: string) {
  const state = production.timeline;
  const approval = latestAnimatic(production, sceneId);
  if (state?.status !== "ready" || !approval || approval.digest !== "sha256:" + sha256Hex(approval.snapshot)) return null;
  try {
    const mix = MixSettingsSchema.parse(JSON.parse(approval.snapshot).plan.mix);
    if (canonicalJson(mix) === canonicalJson(state.timeline.mix)) return null;
    return { ...production, timeline: { ...state, timeline: { ...state.timeline, mix } } };
  } catch { return null; }
}

/** An ordinary clip from the same movie cannot stand in for a line. Only
 * consider the bindings heard in the inspected or delivered interval. */
function verifiedVoices(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], plan: RenderPlan,
  retakeFor?: string, playback?: { holdsOutsideRange?: ReadonlySet<string> }) {
  const state = production.timeline;
  if (state?.status !== "ready") return null;
  const heard = new Set(plan.audio.map(item => item.clipId));
  const checked = new Map<string, Choice>();
  const cueFrames = new Map<string, number>();
  const pauses: PauseRevision[] = [];
  const slips = appliedSlips(production, state.timeline);
  const passes = new Map<string, ReturnType<typeof checkedReturnVoices>>();
  for (const track of state.timeline.tracks) for (const clip of track.clips) {
    const source = clip.source;
    const choice = source.kind === "performance" && source.takeSound;
    if (!choice || !heard.has(clip.id)) continue;
    const id = choice.takeId;
    if (!passes.has(id)) {
      const comparing = playback?.holdsOutsideRange?.has(id) ? id : retakeFor;
      let pass = compareVoices(production, artifacts, id, comparing);
      if (!pass && playback) {
        const scene = production.performances.find(item => item.id === source.performanceId)?.target.sceneId;
        const original = scene && dialogueAtApprovedMix(production, scene);
        if (original) pass = compareVoices(original, artifacts, id, comparing);
      }
      passes.set(id, pass);
    }
    const pass = passes.get(id);
    const expected = pass?.voices.get(clip.id);
    if (!pass || !expected || canonicalJson(expected) !== canonicalJson(choice) ||
      (choice.slip && slips.get(choice.slip.clipId) !== choice.slip.frames) ||
      plan.audio.some(item => item.path === pass.sourcePath && (!item.clipId || !pass.voices.has(item.clipId)))) return null;
    checked.set(clip.id, choice);
    if (choice.pauseDigest) {
      const pause = pass.pauses.find(item => item.digest === choice.pauseDigest);
      if (!pause) return null;
      cueFrames.set(clip.id, pause.workingFrame);
      const { clipId, approvedFrame, workingFrame, lastWord, changes } = pause;
      pauses.push({ clipId, approvedFrame, workingFrame, ...(lastWord && { lastWord }), changes });
    }
  }
  // A shared pause no longer describes the mix if one of the two
  // shifted voices has reverted to its master. Respect range exports.
  for (const pass of passes.values()) {
    if (!pass || pass.pauses.length < 2) continue;
    for (const [id, choice] of pass.voices) {
      if (choice.pauseDigest && heard.has(id) && checked.get(id)?.pauseDigest !== choice.pauseDigest) return null;
    }
  }
  return { checked, cueFrames, pauses: pauses.sort((a, b) => a.workingFrame - b.workingFrame) };
}

/** The same checked mix used for delivery. Never project one side of a broken shared pause. */
export function confirmedCueFrames(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], sceneId: string) {
  let current = captureAnimaticRange(production, artifacts, sceneId);
  if (!current.ok && current.layout?.unplaced.length && !current.layout.gaps.length) {
    // A draft angle blocks approval, but it makes no sound on the saved Cut.
    // Omit it only for this readout. Recheck the whole mix and both voices.
    const unplaced = new Set(current.layout.unplaced.map(item => item.shotId));
    const scenes = production.scenes.map(record => {
      if (record.id !== sceneId) return record;
      const scene = legacySceneView(record);
      return { ...scene, shots: scene.shots.filter(shot => !unplaced.has(shot.id)) };
    });
    production = { ...production, scenes };
    current = captureAnimaticRange(production, artifacts, sceneId);
  }
  return current.ok ? verifiedVoices(production, artifacts, current.range.plan, undefined, {})?.cueFrames : undefined;
}

/** Only delivery can establish that a picture finding lies outside all
 * sampled windows of the pass. Placement still checks the entire source. */
export function verifiedVoiceClips(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], plan: RenderPlan,
  holdsOutsideRange?: ReadonlySet<string>) {
  return verifiedVoices(production, artifacts, plan, undefined, holdsOutsideRange && { holdsOutsideRange })?.checked ?? null;
}

/** Rebuilding a Take Score must still name the original guide. */
export function masterComparison(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], range: AnimaticRange, retakeFor?: string) {
  const verified = verifiedVoices(production, artifacts, range.plan, retakeFor);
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
  // Require a new preview before confirming a change to the displayed pauses.
  const expectedDigest = "sha256:" + sha256Hex(canonicalJson({ takeId, sound, commands, timeline: state.hash,
    ...(checked?.pauses.length && { pauses: checked.pauses.map(pause => pause.changes) }),
    ...(checked?.pauses.some(pause => pause.cues) && { cues: checked.pauses.map(pause => pause.cues ?? []) }),
    ...(checked?.pauses.some(pause => pause.spots) && { spots: checked.pauses.map(pause => pause.spots ?? []) }),
    approvalId: checked?.record.requestId ?? null, approvalDigest: checked?.record.digest ?? null }));
  return { sound, commands, expectedDigest, checked, groupId: checked?.pauses.length ? "dialogue-pause" : "dialogue",
    shift: slip?.frames ?? 0, restorePicture: !!restoring?.size,
    baseRevision: state.timeline.revision, timelineHash: state.hash };
}

/** R-32–35. Check the voices against the picture that would actually play.
 * The muted intermediate cut is local to this calculation. The host commits
 * both sets of commands in one revision or leaves both alone. */
export function returnPictureAndVoices(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], takeId: string,
  preview?: { clipId: string; start: number }) {
  const state = production.timeline;
  const pass = production.takes.find(item => item.id === takeId && !item.segment);
  const shot = pass?.coversShots[0];
  if (state?.status !== "ready" || !pass || !shot) return null;
  const review = topviewReturnReview(production, pass, shot, artifacts);
  const first = review?.slots[0];
  if (!review || !first || review.decision.request.sound !== "checked-return-or-master") return null;
  const audition = returnDialogueAudition(review, preview);
  if (!audition || (preview && (review.slots.length < 2 || review.slots.some(slot =>
    slot.segmentId && production.selections[slot.shotId]?.acceptedTakeId === slot.segmentId)))) return null;
  const picture = preview ? returnPictureChange(production, review, preview.clipId, preview.start, true)
    : returnPictureChange(production, review, first.clipId, review.slots.length === 1 ? 0 : undefined, true);
  if (!picture || picture.switches.length !== (preview ? 1 : review.slots.length)) return null;
  const selections = { ...production.selections };
  for (const { shotId, takeId } of picture.switches) {
    selections[shotId] = { trimInSec: 0, ...selections[shotId], acceptedTakeId: takeId };
  }
  const projected = { ...production, selections };
  let timeline = state.timeline;
  if (picture.edits.length) {
    try {
      timeline = applyTimelineCommands(timeline, picture.edits, { effectAuthority: "human", reviewedConform: true,
        sources: { production: projected, artifacts }, sourceLength: sourceLengthFramesFor(projected, artifacts) });
    } catch { return null; }
  }
  const voice = returnVoiceChange({ ...projected, timeline: { ...state, timeline } }, artifacts, takeId);
  if (!voice?.checked || picture.proposal.sourceIn + voice.shift !== audition.sourceIn ||
    (preview && (!voice.checked.singleShot || voice.shift))) return null;
  const groupId = preview?.clipId ?? voice.groupId;
  const expectedDigest = "sha256:" + sha256Hex(canonicalJson({
    picture: picture.expectedDigest, dialogue: voice.expectedDigest, groupId,
  }));
  return { ...picture, groupId, expectedDigest, commands: [...picture.commands, ...voice.commands],
    shift: voice.shift, checked: voice.checked };
}
