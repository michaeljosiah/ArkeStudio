import { retainedMediaPath, type AnimaticApproval } from "./animatic-approval.js";
import { isDuckable, windowPlan, type RenderAudioItem, type RenderPlan } from "./render-plan.js";
import { previewReturnSlot, returnSoundRange, returnTiming } from "./return-mapping.js";
import type { AnimaticRange } from "./take-timing.js";
import type { topviewReturnReview } from "./topview-return.js";

export interface ApprovedSound {
  record: AnimaticApproval;
  mix: RenderPlan;
  sourceIn: number;
  sourceEnd: number;
  /** Only for an audition. Never evidence for watching with the master. */
  returnPath?: string;
  dip?: { startFrame: number; endFrame: number };
}

// R-32. Only a continuous bed with automatic ducking follows the line.
// A spot, level ride, fade or joined speech region needs a wider review.
function speechDip(plan: RenderPlan, voice: RenderAudioItem, line: { firstWordFrame: number; lastWordEnd: number }, fps: number) {
  if (!plan.mix.speechFirst || !plan.mix.duckingDb) return null;
  // The returned words fit inside the approved clip, so its envelope
  // covers both dips. A cue just outside the audition is unverified.
  const from = voice.startSec - plan.mix.lookAheadMs / 1000;
  const to = voice.endSec + plan.mix.releaseMs / 1000;
  if (from < 0 || to > plan.totalSec) return null;
  const background = plan.audio.filter(item => item !== voice && item.startSec < to && item.endSec > from);
  if (!background.length || background.some(item => !isDuckable(item.role) || item.ducks === false ||
    item.startSec > 0 || item.endSec < plan.totalSec || item.gate || item.fadeIn || item.fadeOut || item.rides?.length)) return null;
  const region = plan.speech.find(item => item.startSec === voice.startSec && item.endSec === voice.endSec);
  if (!region) return null;
  const dip = { startFrame: line.firstWordFrame, endFrame: line.lastWordEnd };
  const speech = plan.speech.map(item => item === region ? { startSec: dip.startFrame / fps, endSec: dip.endFrame / fps } : item);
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

/** SPEC-069 R-32, R-34–35, R-65. Compare a continuous pass in the scene
 * mix. Play the movie's sound just inside complete dialogue windows. Do
 * not retime a line, join across an omitted shot or change the saved Cut. */
export function returnDialogueAudition(review: NonNullable<ReturnType<typeof topviewReturnReview>>): ApprovedSound | null {
  const { remake, sourceFrames, sourcePath, info, fps, slots, dialogue } = review;
  if (!remake || !sourceFrames || !sourcePath || !info?.hasAudio || !dialogue.heard.length) return null;
  const { record, request } = remake;
  const range = returnSoundRange(slots, 0, sourceFrames);
  if (!range || range.sourceIn !== 0 || range.sourceEnd !== request.durationFrames) return null;
  const timing = returnTiming(dialogue, 0, range.sourceEnd);
  if (!timing?.lines.length || timing.lines.length !== dialogue.cues.length) return null;
  // Try the same slip for the entire movie only when both edges of
  // every measured line and all the scanned picture cuts agree. Keep
  // the original audition when that would move a pause or lose a frame.
  const shift = timing.shift ?? 0;
  const windows = review.mapping?.windows;
  const slip = shift > 0 && range.sourceEnd + shift <= sourceFrames &&
    timing.lines.every(line => line.master && line.lastWordEnd === line.master.lastWordEnd + shift) &&
    windows?.length === slots.length && windows.every(slot => previewReturnSlot(slot, slot.plannedIn + shift))
    ? shift : 0;
  const sound = approvedReturnSound(record, fps, range);
  if (!sound) return null;
  const { cues } = JSON.parse(record.snapshot) as AnimaticRange;
  const guides = new Set(request.inputAudios.map(item => item.digest));
  if (sound.mix.audio.some(item => item.role !== "dialogue" &&
    record.media.some(file => file.path === item.path && guides.has(file.hash)))) return null;
  const voices = sound.mix.audio.filter(item => item.role === "dialogue").sort((a, b) => a.startSec - b.startSec);
  if (voices.length !== dialogue.cues.length) return null;
  for (const [i, voice] of voices.entries()) {
    const cue = dialogue.cues[i]!, line = timing.lines[i]!;
    const input = request.inputAudios.find(item => item.name === cue.guide?.name);
    if (!voice.clipId || cues?.[voice.clipId]?.sourceId !== cue.performanceId || !input ||
      !input.bindings.some(item => item.role === "guide" && item.path === retainedMediaPath(record, voice.path)) ||
      !record.media.some(item => item.path === voice.path && item.hash === input.digest) ||
      voice.loopSec || voice.sourceInSec || voice.startSec < (voices[i - 1]?.endSec ?? 0) ||
      Math.round(voice.startSec * fps) !== cue.startFrame || Math.round(voice.endSec * fps) !== cue.endFrame ||
      line.firstWordFrame - slip < voice.startSec * fps - 1e-6 || line.lastWordEnd - slip > voice.endSec * fps + 1e-6) return null;
  }
  const audio = sound.mix.audio.map(item => item.role === "dialogue"
    ? { ...item, path: sourcePath, sourceInSec: item.startSec + slip / fps } : item);
  const moved = timing.lines.findIndex(line => line.offset !== 0);
  const line = timing.lines[moved];
  const linked = !slip && line?.master && line.lastWordEnd === line.master.lastWordEnd + line.offset &&
    timing.lines.every((item, i) => i === moved || item.offset === 0)
    ? speechDip(sound.mix, voices[moved]!, line, fps) : null;
  return { ...sound, sourceIn: slip, sourceEnd: range.sourceEnd + slip, returnPath: sourcePath,
    ...(linked && { dip: linked.dip }), mix: { ...sound.mix, audio, speech: linked?.speech ?? sound.mix.speech } };
}
