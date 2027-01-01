import { z } from "zod";
import { retainedMediaPath, type AnimaticApproval } from "./animatic-approval.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { dialogueSlots, performanceClipTiming, soundFrames } from "./dialogue-timing.js";
import { clipRetimed, pictureSourceSec } from "./editor-clip-speed.js";
import { IsoDateTimeSchema, SlugSchema, TakeIdSchema, UlidSchema } from "./ids.js";
import { performanceLineKey } from "./performance.js";
import { pictureExclusions } from "./return-picture.js";
import type { AnimaticRange } from "./take-timing.js";
import type { topviewReturnReview } from "./topview-return.js";

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const frame = z.number().int().nonnegative();
const intervalSchema = z.object({
  approvalId: UlidSchema, approvalDigest: digest, sourceId: TakeIdSchema, sourceHash: digest,
  takeId: TakeIdSchema, clipId: z.string().min(1), performanceId: z.string().min(1), masterHash: digest,
  sourceIn: frame, sourceEnd: frame, sceneStart: frame,
}).strict().refine(item => item.sourceIn < item.sourceEnd);

// Source frames are inclusive. A cut or occlusion can hide either edge.
const edge = z.object({ source: frame, master: frame.optional() }).strict();
const mouth = z.object({ first: edge.optional(), last: edge.optional() }).strict()
  .refine(({ first, last }) => first && last ? first.source <= last.source : !!(first || last)).optional();

const review = {
  requestId: UlidSchema, productionId: SlugSchema, previousId: UlidSchema.nullable(), interval: intervalSchema,
  decision: z.discriminatedUnion("kind", [
    z.object({ kind: z.enum(["offscreen", "reopen"]) }).strict(),
    z.object({ kind: z.enum(["matched", "repair"]), mouth }).strict(),
    z.object({ kind: z.literal("exception"), reason: z.string().trim().min(1).max(500), mouth }).strict(),
  ]),
};
export const ReviewReturnSyncSchema = z.object({
  kind: z.literal("review-return-sync"), worldId: UlidSchema, ...review,
}).strict();
export const ReturnSyncReviewSchema = z.object({
  format: z.literal(1), ts: IsoDateTimeSchema, by: z.literal("user"), ...review,
}).strict();
export type ReturnSyncReview = z.infer<typeof ReturnSyncReviewSchema>;

export function parseReturnSyncReviews(raw: string, productionId: string): ReturnSyncReview[] {
  if (raw && !raw.endsWith("\n")) throw new Error("Incomplete sync review history.");
  const seen = new Set<string>();
  const latest = new Map<string, ReturnSyncReview>();
  return raw.split("\n").filter(line => line.trim()).map(line => {
    const row = ReturnSyncReviewSchema.parse(JSON.parse(line));
    const key = canonicalJson(row.interval);
    const prior = latest.get(key);
    const decided = !!prior && prior.decision.kind !== "reopen";
    if (row.productionId !== productionId || seen.has(row.requestId) ||
      row.previousId !== (prior?.requestId ?? null) || (row.decision.kind === "reopen") !== decided) {
      throw new Error("Invalid sync review history.");
    }
    seen.add(row.requestId);
    latest.set(key, row);
    return row;
  });
}

/** The same approved passage in the return monitor and in a partial export. */
export function returnSpeechFrames(
  slot: { sceneStart: number; duration: number; plannedIn: number },
  line: { startSec: number; endSec: number },
  fps: number,
) {
  const sceneStart = Math.max(slot.sceneStart, Math.floor(line.startSec * fps + 1e-6));
  const end = Math.min(slot.sceneStart + slot.duration, Math.ceil(line.endSec * fps - 1e-6));
  if (sceneStart >= end) return null;
  const sourceIn = slot.plannedIn + sceneStart - slot.sceneStart;
  return { sceneStart, sourceIn, sourceEnd: sourceIn + end - sceneStart };
}

/** R-35. Once the director approves footage in place of the drawing,
 * the new snapshot owns the trims and scene times. The order stays sealed. */
export function approvedMovieSlots(record: AnimaticApproval, sourceId: string) {
  const range = JSON.parse(record.snapshot) as AnimaticRange;
  const { frameRate: fps, effectRender } = range.plan;
  return range.slots.filter(slot => slot.sourceId === sourceId && !slot.still).map(slot => {
    const layer = effectRender?.pictureLayers.find(item => item.clipId === slot.clipId && item.path === slot.path);
    const sample = (frame: number) => Math.floor((layer ? pictureSourceSec(layer, frame, fps) * fps
      : slot.sourceInSec * fps + frame - slot.startFrame) + 1e-6);
    const first = sample(slot.startFrame), last = sample(slot.endFrame - 1);
    const takeStart = Math.min(first, last), takeEnd = Math.max(first, last) + 1;
    const duration = slot.endFrame - slot.startFrame;
    return { clipId: slot.clipId, shotId: slot.shotId, sceneStart: slot.startFrame - range.startFrame,
      duration, plannedIn: first, suggestedIn: first, takeStart, takeEnd, ...(layer && clipRetimed(layer) && { retimed: true }) };
  });
}

/** R-35. Split the approved master at every picture boundary. Include
 * reactions and overlapping voices. Only a viewer can say who is visible.
 * A shortened slot or a slip preview cannot qualify the planned frames. */
export function returnSyncIntervals(review: NonNullable<ReturnType<typeof topviewReturnReview>>,
  history: readonly ReturnSyncReview[] = []) {
  const { remake, retake, sourceHash, mapping, slots, fps, revisedSync } = review;
  const approved = revisedSync ?? remake;
  const sourceId = revisedSync?.sourceId ?? retake?.sourceId;
  const windows = revisedSync?.windows ?? mapping?.windows;
  if (!approved || !sourceId || !sourceHash || !windows?.length) return [];
  const { record } = approved;
  const { plan, cues, sources } = JSON.parse(record.snapshot) as AnimaticRange;
  if (!Array.isArray(plan.audio) || !Array.isArray(sources) || !cues || plan.frameRate !== fps) return [];
  const latest = new Map(history.map(row => [canonicalJson(row.interval), row]));
  return windows.flatMap((window, i) => {
    // The raw movie player can certify only forward, normal-speed playback.
    if ("retimed" in window && window.retimed) return [];
    const part = review.conform?.slots.find(item => item.clipId === window.clipId);
    if (!part && window.suggestedIn !== window.plannedIn) return [];
    const slot = part ? { ...part, plannedIn: part.takeStart, duration: part.takeEnd - part.takeStart } : window;
    const takeId = revisedSync ? revisedSync.windows[i]?.takeId : slots.length === 1 ? sourceId : slots[i]?.segmentId;
    if (!takeId) return [];
    return plan.audio.flatMap(item => {
      if (item.role !== "dialogue" || !item.clipId) return [];
      const cue = cues[item.clipId];
      const performanceId = cue?.sourceId;
      const voice = sources.find(source => source.kind === "performance" && source.id === performanceId && source.path === item.path);
      const retained = record.media.find(media => media.path === item.path);
      const masterPath = retainedMediaPath(record, item.path);
      if (!performanceId || !voice?.hash || !masterPath || !retained || retained.hash !== voice.hash) return [];
      const frames = returnSpeechFrames(slot, item, fps);
      if (!frames) return [];
      const interval = { sourceId, sourceHash, approvalId: record.requestId, approvalDigest: record.digest,
        takeId, clipId: slot.clipId, performanceId, masterHash: retained.hash, ...frames };
      const line = review.decision.request.dialogueCues?.find(cue => cue.performanceId === performanceId);
      // R-2. Compare against measured speech in the approved scene, even
      // on a silent return. Never substitute a cut or the edge of a file.
      const speech = approved.speech?.find(item => item.performanceId === performanceId);
      const masterAt = (at: number) => at >= frames.sceneStart && at < frames.sceneStart + frames.sourceEnd - frames.sourceIn
        ? frames.sourceIn + at - frames.sceneStart : undefined;
      const master = { first: speech && masterAt(speech.start), last: speech && masterAt(speech.end - 1) };
      // A trim can make a late mouth look punctual. Keep the ordered frame
      // alongside the playback frame, but never extrapolate across a cut.
      const originalAt = (at: number) => at >= window.sceneStart && at < window.sceneStart + window.duration
        ? window.plannedIn + at - window.sceneStart : undefined;
      const originalMaster = speech && part && { first: originalAt(speech.start), last: originalAt(speech.end - 1) };
      const picture = { start: slot.plannedIn, end: slot.plannedIn + slot.duration };
      const label = line ? line.speaker + " · " + line.text : revisedSync
        ? revisedSync.readings?.find(item => item.performanceId === performanceId)?.label ?? "Dialogue" : cue.label;
      return [{ interval, masterPath, master, ...(originalMaster && { originalMaster }), picture, label,
        shotId: slot.shotId, latest: latest.get(canonicalJson(interval)) }];
    });
  });
}

/** R-35. A reaction may show a different shot from the one that owns the line. */
export function syncRepairReading(production: ProductionBundle, sceneId: string,
  { performanceId, masterHash }: Pick<ReturnSyncReview["interval"], "performanceId" | "masterHash">, cutFrame?: number) {
  const state = production.timeline;
  const read = production.performances.find(item => item.id === performanceId);
  if (state?.status !== "ready" || !read || read.target.sceneId !== sceneId || read.provenance.outputHash !== masterHash ||
    production.performanceReview.selections[performanceLineKey(read.target)]?.performanceId !== performanceId) return null;
  const uses = state.timeline.tracks.flatMap(track => track.clips.filter(clip =>
    clip.source.kind === "performance" && clip.source.performanceId === performanceId));
  const clip = uses[0];
  if (uses.length !== 1 || clip?.source.kind !== "performance" || clip.source.takeSound ||
    clip.source.shotId !== read.target.shotId || clip.source.sourceHash !== masterHash) return null;
  // On arrival check every frame containing audio. The editor rounds the clip start.
  if (cutFrame !== undefined) {
    const rate = state.timeline.frameRate;
    const placed = performanceClipTiming(clip, production.performances, dialogueSlots(production), rate);
    if (!placed.ok) return null;
    const { speechStartSec, speechEndSec } = placed.timing;
    const { start, end } = soundFrames({ startSec: speechStartSec, endSec: speechEndSec }, rate);
    if (cutFrame < start || cutFrame >= end) return null;
  }
  return clip;
}

/** A previous scene can change length without changing this reviewed passage. */
export function syncRepairFrame(review: NonNullable<ReturnType<typeof topviewReturnReview>>,
  history: readonly ReturnSyncReview[], requestId: string, clip: { id: string; startFrame: number; durationFrames: number }) {
  const slot = review.conform?.slots.find(item => item.clipId === clip.id) ??
    (review.revisedSync?.windows ?? review.mapping?.windows)?.find(item => item.clipId === clip.id);
  if (!slot || ("duration" in slot ? slot.duration : slot.takeEnd - slot.takeStart) !== clip.durationFrames) return null;
  const passage = returnSyncIntervals(review, history).find(item => item.interval.clipId === clip.id &&
    item.latest?.requestId === requestId && item.latest.decision.kind === "repair");
  return passage ? clip.startFrame + passage.interval.sceneStart - slot.sceneStart : null;
}

/** Only approved words belong in a new prompt. Local transcripts and
 * the director's notes stay here, even when they describe the fault. */
export function retakeExclusions(review: NonNullable<ReturnType<typeof topviewReturnReview>>,
  history: readonly ReturnSyncReview[] = []) {
  const { picture, dialogue, fps } = review;
  if (!picture) return [];
  const lines: string[] = pictureExclusions(picture.samples);
  const { editCutCount, sourceFrames, decision: { request } } = review;
  if (editCutCount !== null) {
    const expected = request.pieces.length - 1;
    if (editCutCount < expected) lines.push("Keep every planned shot separate. Do not merge shots.");
    if (editCutCount > expected) lines.push("Cut only at the planned shot boundaries. Do not add cuts.");
  }
  if (sourceFrames !== null && sourceFrames < request.durationFrames) {
    lines.push("Hold the final shot through the full planned duration. Do not end early.");
  }
  // Completed checks can hear no words at all. Incomplete checks set unavailable.
  if (request.sound !== "local-master" && review.info?.hasAudio && dialogue.cues.length && !dialogue.unavailable &&
    dialogue.heard.every(word => word.probability >= .5)) {
    if (dialogue.differences.some(word => word.kind === "missing")) lines.push("Do not skip any words in the approved lines.");
    if (dialogue.differences.some(word => word.kind === "extra")) lines.push("Do not repeat or add words or speak the stage directions.");
  }
  if (history.length) {
    const sec = (frame: number) => (frame / fps).toFixed(3);
    for (const { latest, interval } of returnSyncIntervals(review, history)) {
      if (latest?.decision.kind === "repair") {
        const target = request.sound === "local-master" ? "timed words" : "dialogue guide";
        lines.push(`[${sec(interval.sourceIn)}–${sec(interval.sourceEnd)}s] Keep visible mouth movements in time with the ${target}.`);
      }
    }
  }
  return [...new Set(lines)];
}
