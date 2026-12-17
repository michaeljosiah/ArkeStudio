import { z } from "zod";
import { ExportPresetSchema, type ExportPreset } from "./cut.js";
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
