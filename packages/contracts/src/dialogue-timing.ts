import type { ProductionBundle } from "./client-state.js";
import { DialogueTimingIntentSchema, type DialogueTimingIntent } from "./cut.js";
import { orderedShots } from "./scene-flow.js";
import { resolvedAuthoredDuration, sortScenes } from "./scene.js";
import { basePictureTrack, clipSceneIds, effectiveAudioRole, framesToSeconds, orderedTrackClips, segmentSoundWindow, type ProductionTimeline, type TimelineClip } from "./timeline.js";
import { clipSourceInSec } from "./editor-clip-speed.js";
import { productionShape } from "./production-shape.js";
import { FrameRateSchema, type FrameRate } from "./world.js";
import type { PerformanceRecord } from "./performance.js";

// Adding measured seconds and a frame offset can straddle the same edge by a fraction of a nanosecond.
const edgeTolerance = 1e-9;
export type DialogueSlot = {
  shotId: string; sceneId?: string | undefined; startSec: number; endSec: number; source: "shot-duration" | "spine-anchor" | "timeline-clip";
  /** Earliest pre-lap over the adjacent picture in this scene, on the saved Cut only. */
  previousStartSec?: number;
};

/** Saved editor placement wins. A missing/duplicate picture placement is not an inferred slot. */
export function dialogueSlots(production: ProductionBundle): DialogueSlot[] {
  if (production.timeline?.status === "ready") {
    const timeline = production.timeline.timeline;
    const track = basePictureTrack(timeline);
    if (!track) return [];
    const shape = productionShape(production.meta);
    const scenes = shape.medium === "video" && (shape.kind === "film" || shape.kind === "series") && !production.spine
      ? clipSceneIds(production, timeline) : null;
    return orderedTrackClips(track).flatMap((clip, index, clips) => {
      if (clip.source.kind !== "shot") return [];
      const shotId = clip.source.shotId, previous = clips[index - 1];
      const sceneId = scenes?.get(clip.id);
      const adjacent = previous?.source.kind === "shot" && previous.startFrame + previous.durationFrames === clip.startFrame &&
        sceneId && sceneId === scenes?.get(previous.id);
      return [{
        shotId, sceneId, startSec: framesToSeconds(clip.startFrame, timeline.frameRate),
        endSec: framesToSeconds(clip.startFrame + clip.durationFrames, timeline.frameRate), source: "timeline-clip" as const,
        ...(adjacent ? { previousStartSec: framesToSeconds(previous.startFrame, timeline.frameRate) } : {}),
      }];
    });
  }
  if (production.timeline?.status === "invalid") return [];
  if (production.spine) return Object.entries(production.spine.anchors).map(([shotId, a]) => ({ shotId, ...a, source: "spine-anchor" as const })).sort((a,b) => a.startSec-b.startSec);
  let cursor = 0;
  return sortScenes(production.scenes).flatMap(scene => orderedShots(scene).map(shot => {
    const startSec = cursor; cursor += resolvedAuthoredDuration(shot);
    return { shotId: shot.id, startSec, endSec: cursor, source: "shot-duration" as const };
  }));
}
export type DialogueTiming = {
  /** Derived from the measured performance, never from a placement request. */
  blockId?: string | undefined;
  shotId: string; sourceInSec: number; sourceOutSec: number; spokenSec: number;
  speechStartSec: number; speechEndSec: number; requiredMinimumSec: number; slotDurationSec: number;
  deltaSec: number; audioOverflowSec: number; unusedSlotSec: number; intent: DialogueTimingIntent;
};
export function calculateDialogueTiming(slot: DialogueSlot, measuredSec: number | null, leadInSec: number,
  intent: DialogueTimingIntent = DialogueTimingIntentSchema.parse({})):
  { ok: true; timing: DialogueTiming } | { ok: false; reason: string } {
  if (measuredSec === null || !Number.isFinite(measuredSec) || measuredSec <= 0) return { ok: false, reason: "The performance needs a measured duration." };
  if (!Number.isFinite(leadInSec)) return { ok: false, reason: "Enter a lead-in in seconds." };
  if (leadInSec < 0 && (slot.source !== "timeline-clip" || slot.previousStartSec === undefined ||
    slot.startSec + leadInSec < slot.previousStartSec - edgeTolerance || slot.startSec + leadInSec < 0)) {
    return { ok: false, reason: "Start the read within the previous shot in this scene or use a lead-in of zero or more." };
  }
  const parsed = DialogueTimingIntentSchema.safeParse(intent);
  if (!parsed.success) return { ok: false, reason: parsed.error.message };
  intent = parsed.data;
  if (slot.endSec <= slot.startSec) return { ok: false, reason: "The picture slot must have positive duration." };
  const sourceInSec = intent.sourceRange?.inSec ?? 0, sourceOutSec = intent.sourceRange?.outSec ?? measuredSec;
  if (sourceOutSec > measuredSec || sourceInSec >= measuredSec) return { ok: false, reason: "The source range exceeds the measured performance." };
  if (intent.overflow.mode === "overlap" && intent.overflow.withShotId === slot.shotId) return { ok: false, reason: "A dialogue overlap cannot name its own shot." };
  const spokenSec = sourceOutSec-sourceInSec, speechStartSec = slot.startSec+leadInSec;
  if (intent.overflow.mode === "across-cuts" && (slot.source !== "timeline-clip" || !slot.sceneId || speechStartSec >= slot.endSec)) {
    return { ok: false, reason: "Start the read inside its shot or extend Picture first." };
  }
  const speechEndSec = speechStartSec+spokenSec, requiredMinimumSec = leadInSec+spokenSec+intent.postHandle.durationSec;
  const slotDurationSec = slot.endSec-slot.startSec;
  return { ok: true, timing: { shotId: slot.shotId, sourceInSec, sourceOutSec, spokenSec, speechStartSec, speechEndSec,
    requiredMinimumSec, slotDurationSec, deltaSec: slotDurationSec-requiredMinimumSec,
    audioOverflowSec: speechEndSec > slot.endSec + edgeTolerance ? speechEndSec-slot.endSec : 0, unusedSlotSec: Math.max(0,slot.endSec-speechEndSec), intent } };
}
/** The lane, mixed playback and any effects bound to the clip share one physical source. */
export function performanceSound(production: ProductionBundle, source: Extract<TimelineClip["source"], { kind: "performance" }>,
  read: PerformanceRecord) {
  const root = "productions/" + production.meta.id;
  const choice = source.takeSound;
  if (!choice) return { path: root + "/performances/" + read.id + "/" + read.file, offsetSec: 0, hash: source.sourceHash };
  const pass = production.takes.find(item => item.id === choice.takeId);
  const measured = production.takeMediaInfo[choice.takeId];
  if (!pass?.media || pass.segment || pass.provider !== "topview" || pass.mediaHash !== choice.sourceHash ||
    measured?.sourceHash !== choice.sourceHash || !measured.mediaInfo.hasAudio || !read.provenance.outputTechnical.durationSec ||
    choice.offsetSec + read.provenance.outputTechnical.durationSec > measured.mediaInfo.durationSec + 1e-6) return null;
  return { path: root + "/takes/" + pass.id + "/" + pass.media, offsetSec: choice.offsetSec, hash: choice.sourceHash };
}

/** Include partial frames on either edge without adding a frame for rounding error.
 * Use the plan origin for Cut frames or omit it for scene time. The end is exclusive. */
export function soundFrames(cue: { startSec: number; endSec: number }, fps: number, originSec = 0) {
  const start = Math.floor((originSec + cue.startSec) * fps + 1e-7);
  return { start, end: Math.max(start + 1, Math.ceil((originSec + cue.endSec) * fps - 1e-7)) };
}

function cutFrames({ start, end }: { start: number; end: number }) {
  return end === start + 1 ? `Cut frame ${start}` : `Cut frames ${start}–${end - 1}`;
}

/** Include the last audible sample in both the placement preview and the saved clip. */
export function performanceClipFrames(spokenSec: number, rate: FrameRate): number {
  // Ignore floating-point noise at an exact boundary. A billionth of a
  // frame is far below a single sample, even at the highest audio rate.
  return Math.max(1, Math.ceil(spokenSec * FrameRateSchema.parse(rate) - 1e-9));
}

/** Export and readiness must agree when picture or dialogue edits invalidate a placement. */
export function performanceClipTiming(clip: TimelineClip, performances: readonly PerformanceRecord[], slots: readonly DialogueSlot[], frameRate: FrameRate):
  { ok: true; timing: DialogueTiming; performance: PerformanceRecord } | { ok: false; reason: string } {
  const source = clip.source;
  if (source.kind !== "performance") return { ok: false, reason: `${clip.id}: not a performance placement` };
  const performance = performances.find(p => p.id === source.performanceId);
  if (!performance || performance.target.shotId !== source.shotId || performance.provenance.outputHash !== source.sourceHash) return { ok: false, reason: `${clip.id}: performance identity is missing or changed` };
  const slot = slots.filter(s => s.shotId === source.shotId);
  if (slot.length !== 1) return { ok: false, reason: `${clip.id}: choose one picture slot for this dialogue` };
  if ((source.leadInSec < 0 || source.timing.overflow.mode === "across-cuts") && slot[0]!.sceneId !== performance.target.sceneId) {
    return { ok: false, reason: "Check the scene for this reading before playing it across cuts." };
  }
  const calculated = calculateDialogueTiming(slot[0]!, performance.provenance.outputTechnical.durationSec, source.leadInSec, source.timing);
  if (!calculated.ok) return calculated;
  const timing = calculated.timing, halfFrame = framesToSeconds(1, frameRate) / 2 + 0.000001;
  if (Math.abs(framesToSeconds(clip.startFrame, frameRate) - timing.speechStartSec) > halfFrame ||
    Math.abs(framesToSeconds(clip.sourceInFrames, frameRate) - timing.sourceInSec) > halfFrame ||
    Math.abs(framesToSeconds(clip.durationFrames, frameRate) - timing.spokenSec) > 2 * halfFrame) {
    const where = cutFrames({ start: clip.startFrame, end: clip.startFrame + clip.durationFrames });
    return { ok: false, reason: `${where} · The picture or dialogue trim moved. Review the performance placement again.` };
  }
  return { ok: true, timing: { ...timing, blockId: performance.target.blockId }, performance };
}

/** R-12. Only distinct, identified lines can share a shot. An older
 * shot-only read needs explicit resolution before switching to blocks. */
export function sameShotReading(production: ProductionBundle, performanceId: string, next: PerformanceRecord) {
  const prior = production.performances.find(item => item.id === performanceId);
  if (!prior || prior.target.shotId !== next.target.shotId || prior.target.sceneId !== next.target.sceneId) return "unknown";
  const before = prior.target.blockId, after = next.target.blockId;
  return before === after ? "same" : before && after ? "different" : "unknown";
}

// SPEC-069 R-12. A reaction changes the picture under a single continuous
// reading. It grants no permission for another voice to talk over it.
export function continuousDialoguePicture(timing: DialogueTiming, slots: readonly DialogueSlot[]): boolean {
  const start = slots.findIndex(slot => slot.shotId === timing.shotId);
  const first = slots[start];
  if (!first?.sceneId || timing.speechStartSec >= first.endSec) return false;
  let end = first.endSec;
  for (let i = start + 1; end + edgeTolerance < timing.speechEndSec; i++) {
    const next = slots[i];
    if (!next || next.sceneId !== first.sceneId || next.startSec !== end) return false;
    end = next.endSec;
  }
  return true;
}

/** Imported voices have no performance timing intent. Check their actual Cut intervals too. */
export function dialogueIntersects(clip: TimelineClip, rate: FrameRate, timing: DialogueTiming, takes: ProductionBundle["takes"]): boolean {
  const startSec = framesToSeconds(clip.startFrame, rate);
  const endSec = framesToSeconds(clip.startFrame + clip.durationFrames, rate);
  if (startSec + edgeTolerance >= timing.speechEndSec || endSec <= timing.speechStartSec + edgeTolerance) return false;
  const source = clip.source;
  if (source.kind !== "take") return true;
  const segment = takes.find(take => take.id === source.takeId)?.segment;
  if (!segment) return true;
  const sourceIn = segment.inSec + (source.offsetSec ?? 0) + clipSourceInSec(clip, rate);
  const [played] = segmentSoundWindow({ startSec, endSec }, sourceIn, segment.outSec);
  return !!played && played.endSec > timing.speechStartSec + edgeTolerance;
}

export function dialogueTimingProblems(timings: readonly DialogueTiming[], slots: readonly DialogueSlot[], timelineEndSec: number,
  mix?: Pick<ProductionTimeline, "tracks" | "frameRate"> & Pick<ProductionBundle, "takes">): string[] {
  const problems: string[] = [];
  for (const timing of timings) {
    const own = slots.filter(s => s.shotId === timing.shotId);
    if (own.length !== 1) problems.push(`${timing.shotId}: choose one unambiguous picture placement.`);
    if (timing.speechEndSec > timelineEndSec + edgeTolerance) problems.push(`${timing.shotId}: speech exceeds the production timeline by ${timing.speechEndSec-timelineEndSec}s.`);
    if (timing.audioOverflowSec > 0 && timing.intent.overflow.mode === "forbid") problems.push(`${timing.shotId}: speech exceeds its slot by ${timing.audioOverflowSec}s; review an overlap or extend picture.`);
    if (timing.intent.overflow.mode === "across-cuts") {
      if (!continuousDialoguePicture(timing, slots)) {
        problems.push("The read needs continuous Picture in this scene. Adjust the lead-in or extend Picture first.");
      }
      // A later Cut edit can move an imported voice under an already placed reading.
      if (mix?.tracks.some(track => track.clips.some(clip => clip.source.kind !== "performance" &&
        effectiveAudioRole(track, clip) === "dialogue" && dialogueIntersects(clip, mix.frameRate, timing, mix.takes)))) {
        problems.push("Dialogue already plays here. Review the overlap in the Cut.");
      }
    }
    if (timing.intent.overflow.mode === "overlap") {
      const partnerId = timing.intent.overflow.withShotId;
      const partners = timings.filter(t => t.shotId === partnerId && overlapSeconds(timing, t) > 0);
      const partner = partners.length === 1 ? partners[0] : undefined;
      const targetSlots = slots.filter(s => s.shotId === partnerId);
      if (targetSlots.length !== 1 || (timing.audioOverflowSec > 0 && !targetSlots.some(s => Math.min(s.endSec,timing.speechEndSec)>Math.max(s.startSec,timing.speechStartSec)))) {
        problems.push(`${timing.shotId}: the named overlap has no intersecting picture slot.`);
      }
      if (!partner || partner.intent.overflow.mode !== "overlap" || partner.intent.overflow.withShotId !== timing.shotId || overlapSeconds(timing,partner) <= 0) {
        problems.push(`${timing.shotId}: overlap needs a positive speech intersection and mutual approval with ${partnerId}.`);
      }
    }
  }
  for (let i=0;i<timings.length;i++) for (let j=i+1;j<timings.length;j++) {
    const a=timings[i]!, b=timings[j]!;
    if (a.shotId === b.shotId && (!a.blockId || !b.blockId || a.blockId === b.blockId)) {
      if (mix) {
        const windows = [a, b].sort((x, y) => x.speechStartSec - y.speechStartSec)
          .map(t => cutFrames(soundFrames({ startSec: t.speechStartSec, endSec: t.speechEndSec }, mix.frameRate)));
        problems.push(`Duplicate dialogue placements at ${[...new Set(windows)].join(" and ")}. Keep one placement for this line.`);
        continue; // Moving the duplicate would still play the same line twice.
      } else problems.push(`${a.shotId}: review duplicate dialogue placements for this line.`);
    }
    const seconds=overlapSeconds(a,b);
    if (seconds > 0 && !(a.intent.overflow.mode === "overlap" && a.intent.overflow.withShotId === b.shotId &&
      b.intent.overflow.mode === "overlap" && b.intent.overflow.withShotId === a.shotId)) {
      if (mix) {
        const where = cutFrames(soundFrames({ startSec: Math.max(a.speechStartSec, b.speechStartSec),
          endSec: Math.min(a.speechEndSec, b.speechEndSec) }, mix.frameRate));
        problems.push(`Dialogue overlap lacks mutual approval at ${where}. Move one reading or review both placements.`);
      } else problems.push(`${a.shotId} / ${b.shotId}: ${seconds}s of dialogue overlap lacks mutual approval.`);
    }
  }
  return [...new Set(problems)];
}
function overlapSeconds(a: DialogueTiming,b: DialogueTiming): number {
  const seconds = Math.min(a.speechEndSec,b.speechEndSec)-Math.max(a.speechStartSec,b.speechStartSec);
  return seconds > edgeTolerance ? seconds : 0;
}
