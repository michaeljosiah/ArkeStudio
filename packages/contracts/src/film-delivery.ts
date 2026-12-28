import { z } from "zod";
import type { ProductionBundle } from "./client-state.js";
import { ExportPresetSchema, type ExportPreset } from "./cut.js";
import type { RenderPlan } from "./render-plan.js";
import { TopviewDecisionSchema } from "./topview.js";
import { FitsInMbSchema } from "./send-copy.js";
import { SidecarFormatSchema, SubtitleOutputModeSchema, type SidecarFormat, type SubtitleOutputMode } from "./subtitles.js";
import { sceneStretches, TimelineTrackIdSchema, type TimelineTrackId } from "./timeline.js";

const options = z.object({
  preset: ExportPresetSchema, fitsInMb: FitsInMbSchema.nullable(),
  subtitles: z.object({ trackId: TimelineTrackIdSchema, mode: SubtitleOutputModeSchema, sidecar: SidecarFormatSchema.nullable() }).strict().nullable(),
}).strict();
export type FilmDeliveryOptions = z.infer<typeof options>;
export const FilmDeliveryReviewSchema = z.object({
  timelineRevision: z.number().int().nonnegative().nullable(), options,
}).strict();
export type FilmDeliveryReview = z.infer<typeof FilmDeliveryReviewSchema>;

export function filmDeliveryOptions(preset: ExportPreset, subtitles?: { trackId: TimelineTrackId; mode: SubtitleOutputMode; sidecar?: SidecarFormat | undefined }, fitsInMb?: number): FilmDeliveryOptions {
  return { preset, fitsInMb: fitsInMb ?? null, subtitles: !subtitles || subtitles.mode === "none" ? null : {
    trackId: subtitles.trackId, mode: subtitles.mode,
    sidecar: subtitles.mode === "burn-in" ? null : subtitles.sidecar ?? "srt",
  } };
}

export function sameFilmDeliveryOptions(left: FilmDeliveryOptions, right: FilmDeliveryOptions): boolean {
  return left.preset === right.preset && left.fitsInMb === right.fitsInMb && left.subtitles?.trackId === right.subtitles?.trackId &&
    left.subtitles?.mode === right.subtitles?.mode && left.subtitles?.sidecar === right.subtitles?.sidecar;
}

/** SPEC-069 R-34, R-36. Check the audible windows of this delivery only.
 * A filed segment plays its original pass. A separate scene can use either
 * file without ever mixing the two. Never change the director's mute choices. */
export function filmDialogueConflict(production: ProductionBundle, plan: RenderPlan) {
  if (!production.performances.length || plan.audio.length < 2) return null;
  const root = "productions/" + production.meta.id;
  const paths = new Set(plan.audio.map(item => item.path));
  for (const take of production.takes) {
    if (take.provider !== "topview" || take.segment || !take.media) continue;
    const path = root + "/takes/" + take.id + "/" + take.media;
    if (!paths.has(path)) continue;
    const saved = TopviewDecisionSchema.safeParse(take.params.topviewDecision);
    if (!saved.success) continue;
    const { request } = saved.data;
    if (request.productionId !== production.meta.id || request.sound !== "mute-return-keep-master") continue;
    if (!request.inputAudios.length) continue;
    const guides = new Set(request.inputAudios.map(item => item.digest));
    const masters = new Set(production.performances.filter(read => guides.has(read.provenance.outputHash))
      .map(read => root + "/performances/" + read.id + "/" + read.file));
    const readings = plan.audio.filter(item => masters.has(item.path));
    for (const sound of plan.audio) {
      if (sound.path !== path) continue;
      for (const read of readings) {
        const start = Math.max(read.startSec, sound.startSec);
        if (start >= Math.min(read.endSec, sound.endSec) - 1e-9) continue;
        const frame = Math.floor((plan.range.startSec + start) * plan.frameRate + 1e-6);
        return "Take audio and its approved recording overlap at Cut frame " + frame +
          ". The Take Score keeps the recording. Mute the take or choose a review cut.";
      }
    }
  }
  return null;
}

// Splitting a line is harmless if both sides still play the same samples.
function firstMissing(audio: RenderPlan["audio"], path: string | undefined, offset: number, start: number, end: number) {
  const parts = audio.filter(item => item.path === path && Math.abs(item.sourceInSec - item.startSec - offset) < 1e-7);
  let at = start;
  for (const part of parts.sort((a, b) => a.startSec - b.startSec)) {
    if (part.startSec > at + 1e-9) break;
    at = Math.max(at, part.endSec);
  }
  return at < end - 1e-9 ? at : null;
}

// R-34. A muted return contributes no audio item. Start from the visible
// pass instead. A picture slip never moves the master's scene clock.
export function filmDialogueWarning(production: ProductionBundle, plan: RenderPlan) {
  const overlap = filmDialogueConflict(production, plan);
  if (overlap || production.timeline?.status !== "ready") return overlap;
  const root = "productions/" + production.meta.id;
  const passes = new Map(production.takes.flatMap(take => take.provider === "topview" && !take.segment && take.media
    ? [[root + "/takes/" + take.id + "/" + take.media, take] as const] : []));
  if (!passes.size) return null;
  const scenes = sceneStretches(production, production.timeline.timeline);
  const fps = plan.frameRate;
  let cursor = 0;
  for (const picture of plan.items) {
    const start = cursor;
    cursor += picture.durationSec;
    if (picture.type !== "clip") continue;
    const pass = passes.get(picture.path);
    if (!pass) continue;
    const saved = TopviewDecisionSchema.safeParse(pass.params.topviewDecision);
    if (!saved.success) continue;
    const { request } = saved.data;
    const scene = scenes.get(request.sceneId);
    if (!scene || request.productionId !== production.meta.id || request.sound !== "mute-return-keep-master") continue;
    const latest = production.animaticApprovals?.findLast(item => item.sceneId === request.sceneId);
    // Do not reinstate an older reading over a later director decision.
    if (latest && latest.requestId !== request.approvalId) continue;
    // Take pieces can skip intervening shots. Scope the expected voice to
    // the intersection of this piece, this picture and this export range.
    for (const piece of request.pieces) {
      const origin = scene.startFrame / fps + (piece.sceneStart - piece.takeStart) / request.frameRate - plan.range.startSec;
      for (const cue of request.dialogueCues ?? []) {
        const guide = cue.guide;
        if (!guide) continue; // Old scores did not pin the source window.
        const cueStart = origin + cue.startFrame / request.frameRate;
        const from = Math.max(start, origin + piece.takeStart / request.frameRate, cueStart);
        const end = Math.min(cursor, origin + piece.takeEnd / request.frameRate, cueStart + guide.sourceOutSec - guide.sourceInSec);
        if (from >= end - 1e-9) continue;
        const input = request.inputAudios.find(item => item.name === guide.name);
        const read = production.performances.find(item => item.id === cue.performanceId && item.provenance.outputHash === input?.digest);
        const path = read && root + "/performances/" + read.id + "/" + read.file;
        const at = firstMissing(plan.audio, path, guide.sourceInSec - cueStart, from, end);
        if (at !== null) {
          const frame = Math.floor((plan.range.startSec + at) * fps + 1e-6);
          return "Restore " + cue.speaker + "’s approved recording at Cut frame " + frame +
            ". Check the Dialogue track, timing and source trim or choose a review cut.";
        }
      }
    }
  }
  return null;
}

export function filmDialogueRefusal(production: ProductionBundle, plan: RenderPlan) {
  return plan.preset === "review-cut" ? null : filmDialogueWarning(production, plan);
}
