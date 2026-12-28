import { z } from "zod";
import type { ProductionBundle } from "./client-state.js";
import { ExportPresetSchema, type ExportPreset } from "./cut.js";
import type { RenderPlan } from "./render-plan.js";
import { TopviewDecisionSchema } from "./topview.js";
import { FitsInMbSchema } from "./send-copy.js";
import { SidecarFormatSchema, SubtitleOutputModeSchema, type SidecarFormat, type SubtitleOutputMode } from "./subtitles.js";
import { TimelineTrackIdSchema, type TimelineTrackId } from "./timeline.js";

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

/** SPEC-069 R-20, R-34, R-36. Report audible overlaps on the plan's own clock.
 * A filed segment plays its original pass. A separate scene can use either
 * file without ever mixing the two. Never change the director's mute choices. */
export function* filmDialogueOverlaps(production: ProductionBundle, plan: RenderPlan) {
  if (!production.performances.length || plan.audio.length < 2) return;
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
        const startSec = Math.max(read.startSec, sound.startSec);
        const endSec = Math.min(read.endSec, sound.endSec);
        if (startSec < endSec - 1e-9) yield { startSec, endSec };
      }
    }
  }
}

export function filmDialogueConflict(production: ProductionBundle, plan: RenderPlan) {
  const first = filmDialogueOverlaps(production, plan).next().value;
  if (!first) return null;
  const frame = Math.floor((plan.range.startSec + first.startSec) * plan.frameRate + 1e-6);
  return "Take audio and its approved recording overlap at Cut frame " + frame +
    ". The Take Score keeps the recording. Mute the take or choose a review cut.";
}

// R-20, R-36. Follow the actual mix after mute, solo and range trimming.
// A track label is editorial metadata. It does not alter the approved sound.
export function temporaryAudio(production: ProductionBundle, plan: RenderPlan) {
  if (production.timeline?.status !== "ready") return [];
  const tracks = new Map<string, string>();
  for (const track of production.timeline.timeline.tracks) {
    if (track.temporary) for (const clip of track.clips) tracks.set(clip.id, track.name);
  }
  if (!tracks.size) return [];
  return plan.audio.flatMap(cue => {
    const name = cue.clipId && tracks.get(cue.clipId);
    return name ? [{ name, startFrame: Math.floor((plan.range.startSec + cue.startSec) * plan.frameRate + 1e-6) }] : [];
  }).sort((a, b) => a.startFrame - b.startFrame);
}

export function temporarySoundWarning(production: ProductionBundle, plan: RenderPlan) {
  const first = temporaryAudio(production, plan)[0];
  return first ? `Temporary track “${first.name}” plays at Cut frame ${first.startFrame}. Replace or mute it, or clear Temporary track in the sound clip’s settings.` : null;
}

export function filmDialogueRefusal(production: ProductionBundle, plan: RenderPlan) {
  return plan.preset === "review-cut" ? null : filmDialogueConflict(production, plan) ?? temporarySoundWarning(production, plan);
}
