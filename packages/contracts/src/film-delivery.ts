import { z } from "zod";
import type { ProductionBundle } from "./client-state.js";
import type { ArtifactSidecar } from "./artifact.js";
import { verifiedVoiceClips } from "./return-voices.js";
import { ExportPresetSchema, type ExportPreset } from "./cut.js";
import type { RenderPlan } from "./render-plan.js";
import { temporaryAudio } from "./take-timing.js";
import { UlidSchema } from "./ids.js";
import { pictureSourceSec, PICTURE_SAMPLE_TOLERANCE_SEC } from "./editor-clip-speed.js";
import { measuredReturnPicture } from "./return-picture.js";
import { approvedMovieSlots, returnSpeechFrames } from "./return-sync.js";
import { placedReturnConform } from "./topview-return.js";
import { TopviewDecisionSchema } from "./topview.js";
import { FitsInMbSchema } from "./send-copy.js";
import { SidecarFormatSchema, SubtitleOutputModeSchema, type SidecarFormat, type SubtitleOutputMode } from "./subtitles.js";
import { basePictureTrack, clipSceneIds, orderedTrackClips, sceneStretches, TimelineTrackIdSchema, type TimelineTrackId } from "./timeline.js";

const options = z.object({
  preset: ExportPresetSchema, fitsInMb: FitsInMbSchema.nullable(),
  subtitles: z.object({ trackId: TimelineTrackIdSchema, mode: SubtitleOutputModeSchema, sidecar: SidecarFormatSchema.nullable() }).strict().nullable(),
}).strict();
export type FilmDeliveryOptions = z.infer<typeof options>;
export const FilmDeliveryReviewSchema = z.object({
  timelineRevision: z.number().int().nonnegative().nullable(), options,
  /** A draft at the requested resolution. Never a finished delivery. */
  draftSlateFrame: z.number().int().nonnegative().optional(),
  draftReviewFrame: z.number().int().nonnegative().optional(),
  /** One-based position in the episode list. An unplaced scene has no Cut frame. */
  draftMissingScene: z.number().int().positive().optional(),
  finalReviewIds: z.array(UlidSchema).min(1).optional(),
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
    if (request.productionId !== production.meta.id) continue;
    const guides = new Set(request.inputAudios.map(item => item.digest));
    for (const cue of request.dialogueCues ?? []) if (cue.localMaster) guides.add(cue.localMaster.digest);
    if (!guides.size) continue;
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

export function temporarySoundWarning(production: ProductionBundle, plan: RenderPlan) {
  const first = temporaryAudio(production, plan)[0];
  return first ? `Temporary track “${first.name}” plays at Cut frame ${first.startFrame}. Replace or mute it, or clear Temporary track in the sound clip’s settings.` : null;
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

// R-34. A muted return contributes no audio item. Include both the base
// picture and inserts. Composited layers retain production-clock frames.
function pictureWindows(plan: RenderPlan) {
  if (plan.effectRender) {
    const { startFrame, endFrame, pictureLayers } = plan.effectRender;
    return pictureLayers.flatMap(layer => {
      if (!layer.path || layer.still || layer.opacity === 0) return [];
      const startSec = (Math.max(startFrame, layer.startFrame) - startFrame) / plan.frameRate;
      const endSec = (Math.min(endFrame, layer.endFrame) - startFrame) / plan.frameRate;
      const sourceAt = (frame: number) => pictureSourceSec(layer, startFrame + frame, plan.frameRate);
      return startSec < endSec ? [{ path: layer.path, startSec, endSec, sourceAt, sourceOutSec: layer.sourceOutSec }] : [];
    }).sort((a, b) => a.startSec - b.startSec);
  }
  // Plain clips and inserts have already been trimmed to this export.
  const source = (start: number, offset = 0) => (frame: number) => offset + frame / plan.frameRate - start;
  let at = 0;
  const base = plan.items.flatMap(item => {
    const startSec = at;
    at += item.durationSec;
    return item.type === "clip" ? [{ path: item.path, startSec, endSec: at, sourceAt: source(startSec, item.inSec),
      sourceOutSec: item.outSec }] : [];
  });
  const inserts = plan.overlays.filter(item => !item.still).map(item =>
    // Plain overlays pass through at EOF. Only the base and compositor hold the last picture.
    ({ ...item, sourceAt: source(item.startSec, item.sourceInSec), sourceOutSec: Infinity }));
  return [...base, ...inserts].sort((a, b) => a.startSec - b.startSec);
}

/** SPEC-069 R-36. Segments, inserts and detached audio all read the
 * original file. Verify each used Take Score return once per export. */
export function filmReturnSources(production: ProductionBundle, plan: RenderPlan) {
  const passes = production.takes.filter(take => !take.segment && take.provider === "topview" &&
    take.params.topviewDecision !== undefined && take.media);
  if (!passes.length) return [];
  const used = new Set(plan.audio.map(item => item.path));
  for (const picture of pictureWindows(plan)) used.add(picture.path);
  return passes.flatMap(take => {
    const path = `productions/${production.meta.id}/takes/${take.id}/${take.media}`;
    return used.has(path) ? [{ path, id: take.id, hash: take.mediaHash }] : [];
  });
}

const approvedSound = z.object({
  startFrame: z.number().int(),
  slots: z.array(z.object({ clipId: z.string(), startFrame: z.number().int() })),
  cues: z.record(z.string(), z.object({ sourceId: z.string().optional() })),
  plan: z.object({ audio: z.array(z.object({
    role: z.string(), clipId: z.string().optional(), path: z.string().optional(), startSec: z.number().finite(),
    endSec: z.number().finite(), sourceInSec: z.number().finite(),
  })) }),
});

export function filmReturnWarning(production: ProductionBundle, plan: RenderPlan, artifacts: readonly ArtifactSidecar[] = []) {
  const overlap = filmDialogueConflict(production, plan);
  if (overlap || production.timeline?.status !== "ready") return overlap;
  const root = "productions/" + production.meta.id;
  const passes = new Map(production.takes.flatMap(take => take.provider === "topview" && !take.segment && take.media
    ? [[root + "/takes/" + take.id + "/" + take.media, take] as const] : []));
  if (!passes.size) return null;
  const windows = pictureWindows(plan).flatMap(picture => {
    const pass = passes.get(picture.path);
    if (!pass) return [];
    const request = TopviewDecisionSchema.safeParse(pass.params.topviewDecision).data?.request;
    return [{ picture, pass, request }];
  });
  const holdsOutsideRange = new Set<string>();
  for (const { picture, pass, request } of windows) {
    // A finding can reopen after the footage is already on Picture. Follow
    // the frames this export samples, including a reversed or slipped insert.
    if (pass.params.topviewPicture !== undefined) {
      const strip = request?.productionId === production.meta.id && measuredReturnPicture(production, pass, request);
      const start = Math.round(picture.startSec * plan.frameRate);
      const origin = Math.round(plan.range.startSec * plan.frameRate);
      if (pass.params.topviewPicture === null) return "Picture check unavailable at Cut frame " + (origin + start) + ". Choose a checked take or a review cut.";
      if (!strip) return "The picture check changed at Cut frame " + (origin + start) + ". Review the source file or choose a review cut.";
      const open = strip.samples.filter(item => item.finding && !item.excepted);
      if (open.length) {
        const out = picture.sourceOutSec ?? strip.durationSec;
        const rate = production.takeMediaInfo[pass.id]?.mediaInfo.frameRate || request.frameRate;
        const end = Math.round(picture.endSec * plan.frameRate);
        for (let i = start; i < end; i++) {
          // Apply the renderer's tolerance before clamping to the exclusive
          // segment end. A native frame can straddle two Cut frame numbers.
          const shown = Math.min(picture.sourceAt(i) + PICTURE_SAMPLE_TOLERANCE_SEC, out - 1e-9);
          const hit = open.find(item => item.at <= shown && shown < (item.endSec ?? item.at + 1 / rate));
          if (hit) return "Check the picture at Cut frame " + (origin + i) +
            ". Open Take diagnostics at source frame " + hit.frame + " (" + hit.at.toFixed(3) + " s) or choose a review cut.";
        }
        // A wrong-speaker report also disputes the voice. A picture-only
        // change outside every sampled interval does not.
        if (!open.some(item => item.reported === "wrong-speaker")) holdsOutsideRange.add(pass.id);
      }
    }
  }
  // R-34–35. Recheck the exact original order, approved picture and word
  // edges. A bare audio clip from the same movie cannot stand in for a line.
  const checked = verifiedVoiceClips(production, artifacts, plan, holdsOutsideRange);
  if (!checked) return "Check the take’s dialogue and picture again or restore the master recordings in Take diagnostics.";
  const timeline = production.timeline.timeline;
  const scenes = sceneStretches(production, timeline);
  const positions = new Map<string, number>(basePictureTrack(timeline)?.clips.map(clip => [clip.id, clip.startFrame]));
  for (const { picture, pass, request } of windows) {
    if (!request) continue;
    const scene = scenes.get(request.sceneId);
    if (request.productionId !== production.meta.id) continue;
    // Do not reinstate an older reading over a later director decision.
    const latest = production.animaticApprovals?.findLast(item => item.sceneId === request.sceneId);
    if (!latest) continue;
    const revised = latest.requestId !== request.approvalId || latest.digest !== request.approvalDigest;
    let approved;
    try { approved = approvedSound.parse(JSON.parse(latest.snapshot)); }
    catch { continue; }
    // A non-ripple deletion can leave a gap before the first remaining
    // shot. Follow the first surviving approved clip through the edit. If
    // only an insert remains, keep the approved position on the film clock.
    const remaining = new Set<string>(scene?.clipIds);
    const anchor = approved.slots.find(slot => remaining.has(slot.clipId));
    const sceneStart = anchor
      ? positions.get(anchor.clipId)! / plan.frameRate - (anchor.startFrame - approved.startFrame) / request.frameRate
      : scene ? scene.startFrame / plan.frameRate : approved.startFrame / request.frameRate;
    const origin = sceneStart - plan.range.startSec;
    // A verified conform splits sync review at the measured cut. Do not
    // carry a decision across a different division of the same line.
    const startFrame = Math.round(sceneStart * plan.frameRate);
    // A single reply may have slipped inside its segment without a moved cut.
    const conform = !revised && placedReturnConform(production, pass, request, startFrame);
    const pieces = revised ? approvedMovieSlots(latest, pass.id)
      : conform ? request.pieces.map(piece => conform.slots.find(part => part.clipId === piece.clipId) ?? piece)
      : request.pieces;
    if (!pieces.length) continue;
    if (revised && (request.frameRate !== plan.frameRate ||
      !latest.media.some(file => file.path === picture.path && file.hash === pass.mediaHash))) {
      return "Check the approved movie and its frame rate before delivery.";
    }
    // Take cues round to picture frames. The approved mix retains the
    // exact voice start and source trim, including a subframe lead-in.
    for (const line of approved.plan.audio) {
      if (!line.clipId || line.role !== "dialogue") continue;
      const id = approved.cues[line.clipId]?.sourceId;
      const cue = request.dialogueCues?.find(item => item.performanceId === id);
      if (!revised && !cue?.guide && !cue?.localMaster) continue;
      const speaker = cue?.speaker ?? "Dialogue";
      const masterHash = revised ? latest.media.find(file => file.path === line.path)?.hash
        : cue?.localMaster?.digest ?? request.inputAudios.find(item => item.name === cue?.guide?.name)?.digest;
      const read = production.performances.find(item => item.id === id && item.provenance.outputHash === masterHash);
      const path = read && root + "/performances/" + read.id + "/" + read.file;
      // A take may skip intervening shots. A picture slip never moves the master.
      for (const piece of pieces) {
        const start = origin + piece.sceneStart / request.frameRate;
        const from = Math.max(picture.startSec, start, origin + line.startSec);
        const duration = "duration" in piece ? piece.duration : piece.takeEnd - piece.takeStart;
        const end = Math.min(picture.endSec, start + duration / request.frameRate, origin + line.endSec);
        if (from >= end - 1e-9) continue;
        if ("retimed" in piece && piece.retimed) {
          const frame = Math.floor((plan.range.startSec + from) * plan.frameRate + 1e-6);
          return "Retimed dialogue picture at Cut frame " + frame +
            ". Play it forward at normal speed and approve the scene again, or choose a review cut.";
        }
        const voice = checked.get(line.clipId);
        if (voice?.takeId === pass.id) {
          const supplied = plan.audio.filter(item => item.clipId === line.clipId);
          // A one-shot dialogue choice already carries its source trim.
          const at = (voice.slip?.frames ?? piece.takeStart) / request.frameRate - start;
          if (firstMissing(supplied, picture.path, at, from, end) === null) continue;
        }
        const at = firstMissing(plan.audio, path, line.sourceInSec - (origin + line.startSec), from, end);
        if (at !== null) {
          const frame = Math.floor((plan.range.startSec + at) * plan.frameRate + 1e-6);
          return "Restore " + (cue ? speaker + "’s" : "the") + " approved recording at Cut frame " + frame +
            ". Check the Dialogue track, timing and source trim or choose a review cut.";
        }
        // A range can begin mid-word. Look up the director's decision on the
        // whole passage, then point to the first frame inside this export.
        if (!pass.mediaHash) continue;
        const frames = returnSpeechFrames({ sceneStart: piece.sceneStart, plannedIn: piece.takeStart,
          duration: piece.takeEnd - piece.takeStart }, line, request.frameRate);
        if (!frames) continue;
        const decision = production.returnSyncReviews?.findLast(({ interval: item }) =>
          item.sourceId === pass.id && item.sourceHash === pass.mediaHash &&
          item.approvalId === latest.requestId && item.approvalDigest === latest.digest &&
          item.performanceId === id && item.masterHash === masterHash && item.clipId === piece.clipId &&
          item.sceneStart === frames.sceneStart && item.sourceIn === frames.sourceIn && item.sourceEnd === frames.sourceEnd
        )?.decision.kind;
        // Older approvals without the retained guide cannot offer this
        // comparison. Keep their recording and overlap checks above.
        if (!decision && !revised && !cue?.localMaster && !latest.media.some(file => file.path === path && file.hash === masterHash)) continue;
        // The same pass can supply a cutaway, even in reverse. Within the
        // watched passage, match each source frame to its place in the line.
        const limit = Math.ceil(end * plan.frameRate - 1e-6);
        for (let i = Math.floor(from * plan.frameRate + 1e-6); i < limit; i++) {
          const sample = Math.floor(picture.sourceAt(i) * request.frameRate + 1e-6);
          if (sample < frames.sourceIn || sample >= frames.sourceEnd) continue;
          const frame = Math.round(plan.range.startSec * plan.frameRate) + i;
          if (!decision || decision === "repair" || decision === "reopen") {
            const reason = decision === "repair" ? "needs repair" : decision === "reopen" ? "review reopened" : "needs review";
            return speaker + " · Sync " + reason + " at Cut frame " + frame +
              ". Check the return with the master or choose a review cut.";
          }
          const sceneFrame = Math.floor((frame - startFrame) * request.frameRate / plan.frameRate + 1e-6);
          const expected = frames.sourceIn + sceneFrame - frames.sceneStart;
          if (sample !== expected) return speaker + " · Picture timing changed at Cut frame " + frame +
            ". Restore source frame " + expected + " instead of " + sample + ", use a cutaway or choose a review cut.";
        }
      }
    }
  }
  return null;
}

export function filmDeliveryRefusal(production: ProductionBundle, plan: RenderPlan, artifacts: readonly ArtifactSidecar[] = []) {
  return plan.preset === "review-cut" ? null : filmReturnWarning(production, plan, artifacts) ?? temporarySoundWarning(production, plan);
}

/** SPEC-069 R-36, R-61. Limit the picture check to scenes the director
 * opted into by approving an animatic. Ordinary exports with gaps stay available. */
export function draftSlateFrame(production: ProductionBundle, plan: RenderPlan): number | null {
  if (!production.animaticApprovals?.length || production.timeline?.status !== "ready") return null;

  // Items are already trimmed to this delivery. A slate is an unresolved
  // base clip. Black may be intentional or carry a placed still.
  const slates = new Set<number>();
  let at = plan.range.startSec;
  for (const item of plan.items) {
    if (item.type === "slate") slates.add(Math.round(at * plan.frameRate));
    at += item.durationSec;
  }
  if (!slates.size) return null;
  const { timeline } = production.timeline;
  const base = basePictureTrack(timeline);
  if (!base) return null;
  const owners = clipSceneIds(production, timeline);
  const approved = new Set(production.animaticApprovals.map(record => record.sceneId));
  const start = Math.round(plan.range.startSec * plan.frameRate);
  for (const clip of orderedTrackClips(base)) {
    const frame = Math.max(start, clip.startFrame);
    if (frame >= clip.startFrame + clip.durationFrames || !slates.has(frame)) continue;
    const owner = owners.get(clip.id);
    if (owner && approved.has(owner)) return frame;
  }
  return null;
}
