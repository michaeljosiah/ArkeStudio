import { retainedMediaPath, type AnimaticApproval } from "./animatic-approval.js";
import { isDuckable, windowPlan, type RenderAudioItem, type RenderPlan } from "./render-plan.js";
import type { ReturnDialogue } from "./return-dialogue.js";
import { returnGroupSlip } from "./return-conform.js";
import { previewReturnSlot, returnCueSlip, returnScenePauses, returnSoundRange, returnTiming } from "./return-mapping.js";
import type { TakeRequest } from "./take-request.js";
import type { AnimaticRange } from "./take-timing.js";
import type { topviewReturnReview } from "./topview-return.js";

export interface ApprovedSound {
  record: AnimaticApproval;
  mix: RenderPlan;
  sourceIn: number;
  sourceEnd: number;
  /** Only for an audition. Never evidence for watching with the master. */
  returnPath?: string;
}

// R-34. The Score rounds a whole reading to picture frames. Its exact
// duration stays in the guide. A rounded-up end cannot cover another word.
export function matchesReturnVoiceWindow(voice: Pick<RenderAudioItem, "startSec" | "endSec">,
  cue: ReturnDialogue["cues"][number], fps: number, origin: number, shift: number) {
  const start = voice.startSec * fps - origin, end = voice.endSec * fps - origin;
  return !!cue.guide && cue.wholeReading && cue.guide.sourceInSec === 0 &&
    Math.abs(voice.endSec - voice.startSec - cue.guide.sourceOutSec) < 1e-6 &&
    Math.round(start) === cue.startFrame && Math.round(end) === cue.endFrame &&
    cue.firstWordFrame !== undefined && cue.firstWordFrame - shift >= start - 1e-6 &&
    cue.lastWordEnd !== undefined && cue.lastWordEnd - shift <= end + 1e-6;
}

/** Audition and placement must identify the same retained recording.
 * A guide playing on another track would double the returned voice. */
export function returnGuideCheck(record: AnimaticApproval, request: TakeRequest, mix: RenderPlan, origin: number, shift: number) {
  const guides = new Set(request.inputAudios.map(item => item.digest));
  if (mix.audio.some(item => item.role !== "dialogue" &&
    record.media.some(file => file.path === item.path && guides.has(file.hash)))) return null;
  return (voice: RenderAudioItem, cue: ReturnDialogue["cues"][number]) => {
    const guide = request.inputAudios.find(item => item.name === cue.guide?.name);
    return guide && !voice.loopSec && !voice.sourceInSec &&
      record.media.some(item => item.path === voice.path && item.hash === guide.digest) &&
      guide.bindings.some(item => item.role === "guide" && item.path === retainedMediaPath(record, voice.path)) &&
      matchesReturnVoiceWindow(voice, cue, mix.frameRate, origin, shift);
  };
}

// R-32. The bed must cover the full dip, including look ahead and release.
// Its edges outside that interval do not move with the words.
function speechDip(plan: RenderPlan, voice: RenderAudioItem, line: { firstWordFrame: number; lastWordEnd: number }, fps: number, sourceIn: number) {
  if (!plan.mix.speechFirst || !plan.mix.duckingDb) return null;
  // The returned words fit inside the approved clip, so its envelope
  // covers both dips. A cue just outside the audition is unverified.
  const from = voice.startSec - plan.mix.lookAheadMs / 1000;
  const to = voice.endSec + plan.mix.releaseMs / 1000;
  if (from < 0 || to > plan.totalSec) return null;
  const background = plan.audio.filter(item => item !== voice && item.startSec < to && item.endSec > from);
  if (!background.length || background.some(item => !isDuckable(item.role) || item.ducks === false ||
    item.gate || item.fadeIn || item.fadeOut || item.rides?.length)) return null;
  const region = plan.speech.find(item => item.startSec === voice.startSec && item.endSec === voice.endSec);
  if (!region) return null;
  if (background.some(item => item.startSec > from + 1e-9 || item.endSec < to - 1e-9)) return "short-background";
  const dip = { startFrame: line.firstWordFrame, endFrame: line.lastWordEnd };
  // The saved dip stays on the movie clock. The audition starts at the chosen frame.
  const speech = plan.speech.map(item => item === region
    ? { startSec: (dip.startFrame - sourceIn) / fps, endSec: (dip.endFrame - sourceIn) / fps } : item);
  return { dip, speech };
}

export function approvedReturnSound(record: AnimaticApproval | undefined, fps: number,
  range: ReturnType<typeof returnSoundRange>): ApprovedSound | null {
  if (!record || !range) return null;
  try {
    const { plan } = JSON.parse(record.snapshot) as AnimaticRange;
    const { sourceIn, sourceEnd, sceneStart } = range;
    const sceneEnd = sceneStart + sourceEnd - sourceIn;
    if (plan.frameRate !== fps || sceneEnd > Math.round(plan.totalSec * fps)) return null;
    const mix = windowPlan(plan, sceneStart / fps, sceneEnd / fps, { kind: "range", startFrame: sceneStart, endFrame: sceneEnd });
    if (!mix.audio.length || mix.audio.some(item => !retainedMediaPath(record, item.path))) return null;
    return { record, mix, sourceIn, sourceEnd };
  } catch { return null; }
}

/** SPEC-069 R-32, R-34–35, R-65. Compare a continuous pass or one
 * measured shot in the scene mix. Keep guide frames on the original
 * order and movie frames on the selected interval. */
export function returnDialogueAudition(review: NonNullable<ReturnType<typeof topviewReturnReview>>,
  preview?: { clipId: string; start: number }) {
  const { remake, sourceFrames, sourcePath, info, fps, slots, dialogue } = review;
  if (!remake || !sourceFrames || !sourcePath || !info?.hasAudio || !dialogue.heard.length) return null;
  const { record, request } = remake;
  const windows = review.mapping?.windows;
  const slot = preview && windows?.find(item => item.clipId === preview.clipId);
  if (preview && !slot) return null;
  const range = slot ? { sourceIn: slot.plannedIn, sourceEnd: slot.plannedIn + slot.duration, sceneStart: slot.sceneStart }
    : returnSoundRange(slots, 0, sourceFrames);
  if (!range || (!slot && (range.sourceIn !== 0 || range.sourceEnd !== request.durationFrames))) return null;
  const timing = returnTiming(dialogue, range.sourceIn, range.sourceEnd);
  const lines = slot ? dialogue.cues.filter(cue => cue.startFrame >= range.sourceIn && cue.endFrame <= range.sourceEnd) : dialogue.cues;
  if (!timing?.lines.length || timing.lines.length !== lines.length) return null;
  // The complete pass must play from the same frame as its picture.
  // With measured words, compare any remaining differences after that trim.
  const filedTail = review.filedTail ?? review.tailSlip;
  const group = !slot && timing.measured && filedTail && windows?.length === slots.length
    ? returnGroupSlip(windows, review.tailSlip, request.sound === "checked-return-or-master" &&
      review.conform?.sourceIn !== review.tailSlip ? dialogue : undefined, filedTail) : null;
  const shift = group?.sourceIn ?? timing.shift ?? 0;
  const aligned = timing.lines.every(line => line.master && line.lastWordEnd === line.master.lastWordEnd + shift);
  let slip = 0;
  if (slot) {
    // The head of a later shot can precede its planned cut. Never borrow
    // another line or audition an arbitrary trim as a measured match.
    const cue = returnCueSlip(slot, dialogue);
    if (cue?.kind !== "fits" || !cue.measured || cue.start !== preview?.start ||
      cue.start + slot.duration > sourceFrames) return null;
    if (!aligned) {
      const selected = slots.find(item => item.clipId === slot.clipId);
      if (slots.length < 2 || !selected || !returnScenePauses(review.sceneSpeech, [selected],
        { ...dialogue, cues: lines }, cue.start)) return null;
    }
    if (!cue.shift && (slots.length < 2 || review.findings.length || request.sound !== "checked-return-or-master")) return null;
    slip = cue.shift;
  } else if (group) {
    if (group.sourceEnd <= sourceFrames) slip = group.sourceIn;
  } else if (shift > 0 && (aligned || (timing.measured && slots.length === 1)) &&
    range.sourceEnd + shift <= sourceFrames && windows?.length === slots.length &&
    windows.every(item => previewReturnSlot(item, item.plannedIn + shift))) {
    slip = shift;
  }
  const sourceIn = range.sourceIn + slip;
  const sound = approvedReturnSound(record, fps, range);
  if (!sound) return null;
  const { cues } = JSON.parse(record.snapshot) as AnimaticRange;
  const check = returnGuideCheck(record, request, sound.mix, -range.sourceIn, slip);
  const voices = sound.mix.audio.filter(item => item.role === "dialogue").sort((a, b) => a.startSec - b.startSec);
  if (!check || voices.length !== lines.length) return null;
  for (const [i, voice] of voices.entries()) {
    const cue = lines[i]!;
    if (!voice.clipId || cues?.[voice.clipId]?.sourceId !== cue.performanceId ||
      voice.startSec < (voices[i - 1]?.endSec ?? 0) || !check(voice, cue)) return null;
  }
  const audio = sound.mix.audio.map(item => item.role === "dialogue"
    ? { ...item, path: sourcePath, sourceInSec: item.startSec + sourceIn / fps } : item);
  // Keep each dip with its own cue, including two voices in the same shot.
  const mix = { ...sound.mix };
  const shortBackgroundFrames: number[] = [];
  const dips = timing.lines.map((line, i) => {
    if (!line.master || (line.offset === slip && line.lastWordEnd === line.master.lastWordEnd + slip)) return;
    const linked = speechDip(mix, voices[i]!, line, fps, sourceIn);
    if (linked === "short-background") {
      shortBackgroundFrames.push(line.firstWordFrame);
      return;
    }
    if (linked) mix.speech = linked.speech;
    return linked?.dip;
  });
  return { ...sound, sourceIn, sourceEnd: range.sourceEnd + slip, returnPath: sourcePath,
    dips, shortBackgroundFrames, mix: { ...mix, audio } };
}
