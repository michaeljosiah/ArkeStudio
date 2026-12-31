import { performanceClipTiming, performanceSound, dialogueSlots, dialogueTimingProblems, soundClipRefusal, type DialogueTiming } from "./dialogue-timing.js";
import { resolveProductionArtifact } from "./artifact-access.js";
import type { ArtifactSidecar } from "./artifact.js";
import { activeShotFrame } from "./shot-frame.js";
import { productionAspect } from "./production-shape.js";
import { DEFAULT_SHOT_SEC, effectiveFraming, type Shot } from "./scene.js";
import { sha256Hex } from "./sha256.js";
import { stageFrameCount, stagePlayblastIsStale, stageSourceFingerprintInput, STAGE_FRAME_RATE } from "./staging.js";
import { linearizeSceneFlow, type SceneRecord } from "./scene-flow.js";
import type { MediaMeasurementSource } from "./media-measurement.js";
import type { ProductionBundle } from "./client-state.js";
import {
  audioSourceOf,
  buildExportPlan,
  deriveCut,
  deriveEpisodeCut,
  episodeExportRefusals,
  exportAudioClips,
  exportOverlays,
  PRESETS,
  type CutFile,
  type ExportAudioClip,
  type ExportItem,
  type ExportOverlay,
  type ExportPlan,
  type ExportPreset,
} from "./cut.js";
import { CUT_RANGE_NEEDS_TIMELINE, cutEndFrame, cutRangeRefusal } from "./cut-range.js";
import {
  AUDIO_TRACK_KINDS,
  effectiveAudioRole,
  DEFAULT_MIX,
  TimelineOperationRefused,
  basePictureTrack,
  episodeTimelineRange,
  framesToSeconds,
  secondsToFrames,
  orderedTrackClips,
  segmentSoundWindow,
  resolvePictureTimeline,
  trackEndFrame,
  type MixSettings,
  type ProductionTimeline,
  type TimelineClip,
  type TimelineState,
  type TimelineTrack,
} from "./timeline.js";
import { productionFrameRate, type FrameRate } from "./world.js";
import { DEFAULT_SUBTITLE_STYLE, orderedCues, type SidecarFormat, type SubtitleOutputMode, type SubtitleStyle } from "./subtitles.js";
import { projectEffectLayers, type EffectRenderProjection, type RenderPictureLayer } from "./editor-effect-render-plan.js";
import { effectRenderCapabilityProblem } from "./editor-effect-catalogue.js";
import { projectPictureTransitions } from "./editor-effect-render-plan.js";
import { textPictureFrame, textPicturePath } from "./editor-text-pictures.js";
import { clipRetimed, clipSourceInSec, PICTURE_SAMPLE_TOLERANCE_SEC } from "./editor-clip-speed.js";
import type { TextFrame } from "./editor-text.js";
import { soundFadeAt } from "./editor-sound-fade.js";
import { loopSourceSec } from "./editor-clip-loop.js";
import { soundGateAt, soundGateWindows } from "./editor-sound-gate.js";
import { soundRideAt, type SoundRideWindow } from "./editor-sound-ride.js";
import { soundTameWindows } from "./editor-sound-tame.js";

/**
 * One render plan, two executors (SPEC-038 R-1..R-11, D1; issue #680).
 *
 * Preview and export used to walk the story, the lanes and the timeline separately, and the
 * three walks disagreed in exactly the ways nobody noticed until the file played beside the
 * screen: a placed still the preview never showed (GitHub issue #486), a hole the export
 * slated with a shot's name. This module is the one projection both consume. It is data — not
 * FFmpeg arguments, not React elements — and the browser adapter and the FFmpeg builder read it
 * rather than reconstructing it.
 *
 * The plan extends the export plan the FFmpeg builder already renders, so a legacy production
 * with no saved timeline projects to *exactly* the plan it always did (asserted in the tests).
 * Timeline authority adds fields; it does not fork the shape.
 */

/** The whole cut, one episode of it, or a stretch of it in frames of the timeline (issue 3427). */
export type RenderScope =
  | { kind: "production" }
  | { kind: "episode"; episodeId: string }
  | { kind: "range"; startFrame: number; endFrame: number };

/** What a sound is for, which decides whether speech lowers it (SPEC-038 R-12, R-14). */
export type RenderAudioRole = "dialogue" | "ambience" | "music" | "picture" | "unspecified";

export interface RenderAudioItem extends ExportAudioClip {
  role: RenderAudioRole;
  /** Seconds into the source where the clip starts. */
  sourceInSec: number;
  clipId?: string;
}

function segmentSound(item: RenderAudioItem, sourceOutSec?: number): RenderAudioItem[] {
  return segmentSoundWindow(item, item.sourceInSec, sourceOutSec);
}

function unmeasuredLegacySound(placements: CutFile["overlays"], artifacts: readonly RenderArtifact[], totalSec = Infinity): NonNullable<RenderPlan["unmeasuredAudio"]> {
  // If omitted audio is all that was placed, there is no render duration to bound it by.
  // Keep the diagnosis without inventing playable content or an export length.
  const limit = totalSec > 0 ? totalSec : Infinity;
  return placements.flatMap(placement => {
    const artifact = artifacts.find(candidate => candidate.id === placement.artifactId);
    return placement.startSec < limit && placement.audio !== "mute" && artifact?.kind === "video" && artifact.mediaInfo === undefined
      ? [{ clipId: placement.id, label: artifact.file, startSec: placement.startSec, endSec: Math.min(placement.endSec, limit) }] : [];
  });
}

/** A measured source rounded to the timeline clock can be transcribed without a trim tool. */
export function playsWholeAudioSource(item: Pick<RenderAudioItem, "sourceInSec" | "startSec" | "endSec">,
  sourceLengthSec: number | null, frameRate: FrameRate): boolean {
  return item.sourceInSec === 0 && sourceLengthSec !== null && sourceLengthSec > 0 &&
    item.endSec - item.startSec + 0.000001 >= Math.max(1, secondsToFrames(sourceLengthSec, frameRate)) / frameRate;
}

export interface SpeechRegion {
  startSec: number;
  endSec: number;
}

export interface RenderCue {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  speaker?: string;
}

/** The subtitle track a plan shows and delivers (R-26, R-27): one language at a time. */
export interface RenderSubtitles {
  trackId: string;
  language: string;
  style: SubtitleStyle;
  cues: RenderCue[];
  mode: SubtitleOutputMode;
  sidecar: SidecarFormat;
}

export interface SubtitleChoice {
  trackId: string;
  mode: SubtitleOutputMode;
  sidecar?: SidecarFormat;
}

export interface RenderPlan extends ExportPlan {
  /** Picture sound omitted because its source has not been measured (#908). */
  unmeasuredAudio?: Array<{ clipId: string; label: string; startSec: number; endSec: number; source?: MediaMeasurementSource }>;
  /** The saved timeline revision this plan was frozen from; null for legacy derivation. */
  revision: number | null;
  /** The delivery window on the timeline, in seconds of the production clock. */
  range: { startSec: number; endSec: number };
  scope: RenderScope;
  audio: RenderAudioItem[];
  mix: MixSettings;
  /** Where speech is expected (R-16): the Dialogue clip windows, merged. */
  speech: SpeechRegion[];
  /** The chosen subtitle track, or null when none is viewed or delivered. */
  subtitles: RenderSubtitles | null;
}

export type RenderPlanResult = { ok: true; plan: RenderPlan } | { ok: false; reason: string };

/** Absolute base slots before compositing. A title above a missing drawing cannot fill its slot. */
type AnimaticResult = RenderPlanResult & {
  basePictures?: readonly RenderPictureLayer[];
  choices?: ReadonlyMap<string, AnimaticPictureChoice>;
  ambiguousShotIds?: ReadonlySet<string>;
};

/** What the plan needs to know about an artifact; the sidecar already holds it. */
export interface RenderArtifact {
  id: string;
  file: string;
  kind: string;
  production?: string | null;
  mediaInfo?: { hasAudio: boolean; durationSec?: number; width?: number; height?: number };
}

export interface RenderPlanInput {
  production: ProductionBundle;
  /** The whole world's catalog; this planner checks ownership before using a referenced file. */
  artifacts: readonly RenderArtifact[];
  timeline: TimelineState | undefined;
  scope: RenderScope;
  preset: ExportPreset;
  /** Which subtitle track to show and how to deliver it; absent means none (R-26, R-27). */
  subtitles?: SubtitleChoice;
}

const STILL_KINDS: ReadonlySet<string> = new Set(["image", "board"]);

/**
 * A picture clip that brings no sound of its own: muted, or playing at another speed or backwards
 * (SPEC-037 R-41). Sound stretched or turned round is a different sound, and the browser and
 * FFmpeg would not make the same one; the record's `audio` is left alone, so the sound is back
 * the moment the clip plays as it was shot.
 */
const silentPicture = (clip: TimelineClip): boolean => clip.audio === "mute" || clipRetimed(clip);

/** Legacy placed sound had no role: it is never ducked, exactly as it never was. */
function legacyAudio(clips: readonly ExportAudioClip[]): RenderAudioItem[] {
  return clips.map((clip) => ({ ...clip, role: "picture", sourceInSec: 0 }));
}

function withRender(plan: ExportPlan, scope: RenderScope, revision: number | null, mix: MixSettings): RenderPlan {
  return {
    ...plan,
    audio: legacyAudio(plan.audio),
    revision,
    range: { startSec: 0, endSec: plan.totalSec },
    scope,
    mix,
    speech: [],
    subtitles: null,
  };
}

/**
 * The chosen subtitle track as the plan carries it (R-26, R-27). Only a visible track is viewed or
 * delivered; a muted one is a named refusal rather than a quietly empty output. Cues past the
 * film are clipped to it, and a cue wholly past it is not delivered (R-19's rule for sound).
 */
function subtitlesFromTimeline(
  timeline: ProductionTimeline,
  choice: SubtitleChoice | undefined,
  frameRate: FrameRate,
  totalSec: number,
): { ok: true; subtitles: RenderSubtitles | null } | { ok: false; reason: string } {
  if (choice === undefined) return { ok: true, subtitles: null };
  const track = timeline.tracks.find((candidate) => candidate.id === choice.trackId);
  if (track === undefined) return { ok: false, reason: `subtitle track ${choice.trackId} is not on the timeline` };
  if (track.kind !== "subtitle") return { ok: false, reason: `${track.name} is not a Subtitle track` };
  if (track.muted) return { ok: false, reason: `${track.name} is muted; unmute it or choose another subtitle track` };
  const cues: RenderCue[] = orderedCues(track.cues ?? [])
    .map((cue) => ({
      id: cue.id,
      text: cue.text,
      startSec: framesToSeconds(cue.startFrame, frameRate),
      endSec: Math.min(framesToSeconds(cue.endFrame, frameRate), totalSec),
      ...(cue.speaker !== undefined ? { speaker: cue.speaker } : {}),
    }))
    .filter((cue) => cue.endSec > cue.startSec);
  return {
    ok: true,
    subtitles: {
      trackId: track.id,
      language: track.language ?? "und",
      style: track.style ?? DEFAULT_SUBTITLE_STYLE,
      cues,
      mode: choice.mode,
      sidecar: choice.sidecar ?? "srt",
    },
  };
}

/** The cue showing at a moment, if the plan carries subtitles (R-26). */
export function cueAtSec(plan: Pick<RenderPlan, "subtitles">, sec: number): RenderCue | null {
  return plan.subtitles?.cues.find((cue) => sec >= cue.startSec && sec < cue.endSec) ?? null;
}

/**
 * Which tracks sound (R-6): a muted track is out, and once anything is solo, only solo audio
 * tracks are in. Saved Mute values are never touched by solo; this is a read.
 */
export function audibleTracks(timeline: Pick<ProductionTimeline, "tracks">): TimelineTrack[] {
  const audio = timeline.tracks.filter((track) => AUDIO_TRACK_KINDS.has(track.kind));
  const soloed = audio.filter((track) => track.solo === true);
  if (soloed.length > 0) return soloed.filter((track) => !track.muted);
  return timeline.tracks.filter((track) => !track.muted);
}

function mergeRegions(regions: SpeechRegion[]): SpeechRegion[] {
  const sorted = [...regions].sort((a, b) => a.startSec - b.startSec);
  const merged: SpeechRegion[] = [];
  for (const region of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && region.startSec <= last.endSec) last.endSec = Math.max(last.endSec, region.endSec);
    else merged.push({ ...region });
  }
  return merged;
}

/**
 * Picture clips on tracks above the base one composite over it (R-8). Each becomes an overlay
 * item at its frame window; a still holds, a video shifts. A missing or non-picture artifact is
 * a named refusal rather than a silent omission (R-5): the clip is on the timeline, so something
 * was meant to be seen there.
 */
/** A take's playable file and the in-point a segment adds, or null when nothing can play. */
function resolveTakeMedia(production: ProductionBundle, takeId: string): { path: string; inSec: number; outSec?: number; measuredId: string } | null {
  const take = production.takes.find((candidate) => candidate.id === takeId);
  const segment = take?.segment;
  const pass = take === undefined ? undefined : segment === undefined ? take : production.takes.find((candidate) => candidate.id === segment.passTakeId);
  if (take === undefined || pass?.media === undefined) return null;
  return {
    path: `productions/${production.meta.id}/takes/${pass.id}/${pass.media}`,
    inSec: segment?.inSec ?? 0,
    ...(segment !== undefined ? { outSec: segment.outSec } : {}),
    measuredId: pass.id,
  };
}

function overlaysFromTimeline(
  timeline: ProductionTimeline,
  production: ProductionBundle,
  artifacts: readonly RenderArtifact[],
  frameRate: FrameRate,
  frame: TextFrame,
): { ok: true; overlays: ExportOverlay[]; pictures: RenderPictureLayer[]; sound: RenderAudioItem[]; unmeasuredAudio: NonNullable<RenderPlan["unmeasuredAudio"]> } | { ok: false; reason: string } {
  const base = basePictureTrack(timeline);
  const overlays: ExportOverlay[] = [];
  const pictures: RenderPictureLayer[] = [];
  const sound: RenderAudioItem[] = [];
  const unmeasuredAudio: NonNullable<RenderPlan["unmeasuredAudio"]> = [];
  const audible = new Set(audibleTracks(timeline).map((track) => track.id));
  const anySolo = timeline.tracks.some((track) => track.solo === true);
  const upper = timeline.tracks
    .filter((track) => track.kind === "picture" && track.id !== base?.id && !track.muted)
    .sort((a, b) => a.order - b.order);
  for (const track of upper) {
    for (const clip of orderedTrackClips(track)) {
      const startSec = framesToSeconds(clip.startFrame, frameRate);
      const endSec = framesToSeconds(clip.startFrame + clip.durationFrames, frameRate);
      if (clip.source.kind === "take") {
        // A take on an upper track is a video insert from its pass (round nine).
        const takeId = clip.source.takeId;
        const resolved = resolveTakeMedia(production, takeId);
        if (resolved === null) return { ok: false, reason: `${clip.source.label} cites a take with no media` };
        const sourceInSec = resolved.inSec + (clip.source.offsetSec ?? 0) + clipSourceInSec(clip, frameRate);
        if (!silentPicture(clip) && audible.has(track.id) && !anySolo && production.takeMediaInfo[resolved.measuredId] === undefined && production.takes.find(take => take.id === resolved.measuredId)?.kind === "clip") {
          unmeasuredAudio.push(...segmentSoundWindow({ clipId: clip.id, label: clip.source.label, startSec, endSec, source: { kind: "take" as const, takeId: resolved.measuredId } }, sourceInSec, resolved.outSec));
        }
        overlays.push({ path: resolved.path, startSec, endSec, still: false, ...(sourceInSec > 0 ? { sourceInSec } : {}) });
        pictures.push(pictureLayer(clip, track, resolved.path, false, sourceInSec, resolved.outSec,
          production.takeMediaInfo[resolved.measuredId]?.mediaInfo));
        if (!silentPicture(clip) && production.takeMediaInfo[resolved.measuredId]?.mediaInfo.hasAudio === true && audible.has(track.id) && !anySolo) {
          sound.push(...segmentSound({ path: resolved.path, startSec, endSec, gainDb: clip.gainDb ?? 0, role: "picture", sourceInSec, clipId: clip.id }, resolved.outSec));
        }
        continue;
      }
      if (clip.source.kind === "text") {
        // A muted upper track was filtered out above, so hidden text never asks its typeface.
        const text = textPicture(clip, track, frame);
        if (!text.ok) return text;
        overlays.push({ path: text.path, startSec, endSec, still: true });
        pictures.push(text.layer);
        continue;
      }
      if (clip.source.kind !== "artifact") {
        return { ok: false, reason: `${clip.source.label} on ${track.name} is a shot; shots live on the base Picture track` };
      }
      const artifactId = clip.source.artifactId;
      const resolved = resolveProductionArtifact(artifacts, artifactId, production.meta.id);
      if (!resolved.ok) return { ok: false, reason: `${clip.source.label} cites ${resolved.reason}` };
      const artifact = resolved.artifact;
      const still = STILL_KINDS.has(artifact.kind);
      if (!still && artifact.kind !== "video") {
        return { ok: false, reason: `${clip.source.label} is ${artifact.kind} and has no picture` };
      }
      const sourceInSec = clipSourceInSec(clip, frameRate);
      if (!still && !silentPicture(clip) && audible.has(track.id) && !anySolo && artifact.mediaInfo === undefined) {
        unmeasuredAudio.push({ clipId: clip.id, label: clip.source.label, startSec, endSec, source: { kind: "artifact", artifactId } });
      }
      overlays.push({ path: `artifacts/${artifact.file}`, startSec, endSec, still, ...(!still && sourceInSec > 0 ? { sourceInSec } : {}) });
      pictures.push(pictureLayer(clip, track, `artifacts/${artifact.file}`, still, sourceInSec, artifact.mediaInfo?.durationSec, artifact.mediaInfo));
      // A placed video's own sound plays while it is kept and the world knows it has some (R-12).
      if (!still && !silentPicture(clip) && artifact.mediaInfo?.hasAudio === true && audible.has(track.id) && !anySolo) {
        sound.push({
          path: `artifacts/${artifact.file}`,
          startSec,
          endSec,
          gainDb: clip.gainDb ?? 0,
          role: "picture",
          sourceInSec: clipSourceInSec(clip, frameRate),
          clipId: clip.id,
        });
      }
    }
  }
  return { ok: true, overlays, pictures, sound, unmeasuredAudio };
}

function pictureLayer(clip: TimelineClip, track: TimelineTrack, path: string, still: boolean, sourceInSec: number,
  sourceOutSec?: number, size?: { width?: number; height?: number }): RenderPictureLayer {
  return { clipId: clip.id, trackId: track.id, order: track.order, kind: "media", label: clip.source.label,
    path, still, startFrame: clip.startFrame, endFrame: clip.startFrame + clip.durationFrames, sourceInSec,
    ...(!still && sourceOutSec !== undefined ? { sourceOutSec } : {}),
    ...(size?.width && size.height ? { sourceSize: { width: size.width, height: size.height } } : {}),
    fit: "contain", matte: "source-alpha", ...(clip.visual ? { blendMode: clip.visual.blendMode, opacity: clip.visual.opacity } : {}),
    ...(still && clip.motion ? { motion: clip.motion } : {}),
    ...(!still && clip.speed !== undefined && clip.speed !== 1 ? { speed: clip.speed } : {}), ...(!still && clip.reverse ? { reverse: true as const } : {}),
    // A still and a video alike (SPEC-038 R-69); a text clip never holds either, and a slate is not drawn from here.
    ...(clip.reframe ? { reframe: clip.reframe } : {}), ...(clip.mirror ? { mirror: true as const } : {}) };
}

/**
 * A text clip is a transparent still the compositor places (SPEC-065 R-3): its kept picture,
 * named for the frame it is drawn at, contained, with its own alpha. Nothing here reads or paints
 * a file; the name is all a plan needs, and the host keeps the picture before it renders. A clip
 * that moves is read from a picture painted at twice the frame, the size a moving still is read
 * at (R-17, SPEC-054 R-19), and the layer says so in its `sourceSize`; a crossfade needs nothing
 * of its own, since the plan's transitions find the layer as they find any still's.
 */
function textPicture(clip: TimelineClip, track: TimelineTrack, frame: TextFrame):
  { ok: true; path: string; layer: RenderPictureLayer } | { ok: false; reason: string } {
  const source = clip.source;
  if (source.kind !== "text") return { ok: false, reason: `${source.label} on ${track.name} is not text` };
  const size = textPictureFrame(frame, clip.motion !== undefined);
  const kept = textPicturePath(source, size);
  if (!kept.ok) return { ok: false, reason: `${source.label} on ${track.name}: ${kept.reason}` };
  return { ok: true, path: kept.path, layer: pictureLayer(clip, track, kept.path, true, 0, undefined, size) };
}

/** A timeline the software compositor must draw: an effect, a crossfade, an appearance, a move, a fade,
 *  text, a video at another speed or backwards, or a picture reframed or mirrored. The Viewer's preset and
 *  the export's projection ask this one question, so the two cannot drift: a text clip is a picture only the
 *  compositor places (SPEC-065 R-18), a re-timed clip's frames are chosen by the one rule the compositor
 *  reads (SPEC-037 R-40), and so is the part of a reframed picture that is shown (SPEC-038 R-69). */
export function timelineUsesCompositor(timeline: Pick<ProductionTimeline, "tracks" | "transitions">): boolean {
  return Boolean(timeline.transitions?.length) || timeline.tracks.some(track => Boolean(track.effects?.length)
    || track.clips.some(clip => Boolean(clip.visual || clip.motion || clip.fade || clip.reframe || clip.mirror) || clip.source.kind === "text" || clipRetimed(clip)));
}

/** The effect clock and bindings remain authored; a delivery window never restarts their phase. */
function effectProjection(record: ProductionTimeline, pictures: RenderPictureLayer[], preset: ExportPreset,
  frameRate: FrameRate, totalSec: number): EffectRenderProjection | undefined {
  if (!timelineUsesCompositor(record)) return undefined;
  const { effectLayers, issues } = projectEffectLayers(record);
  const dimensions = PRESETS[preset];
  return { rendererVersion: "software-rgba-v2", width: dimensions.width, height: dimensions.height, frameRate,
    startFrame: 0, endFrame: secondsToFrames(totalSec, frameRate), pictureLayers: projectPictureTransitions(record, pictures).map((picture, order) => ({ ...picture, order })),
    effectLayers, issues };
}

/**
 * A clip's fades as windows on the production clock, each no longer than the clip (SPEC-038 R-37).
 *
 * Read from the clip's frames and never from the sound it makes: a performance speaks inside its
 * clip and a filed segment can stop before its clip does, and a fade measured from either would
 * move when the take was swapped. The record keeps what the author set; the limit is applied here,
 * so a clip trimmed shorter than its fade plays it whole again once it is lengthened (R-41).
 */
export function soundFadeWindows(clip: Pick<TimelineClip, "startFrame" | "durationFrames" | "soundFade">, frameRate: FrameRate): Pick<ExportAudioClip, "fadeIn" | "fadeOut"> {
  const inFrames = Math.min(clip.soundFade?.inFrames ?? 0, clip.durationFrames), outFrames = Math.min(clip.soundFade?.outFrames ?? 0, clip.durationFrames);
  // The shape rides on each window, so a part of a clip, or one edge alone, draws the curve the whole draws (R-54).
  const power = clip.soundFade?.power === true ? { power: true as const } : {};
  return {
    ...(inFrames > 0 ? { fadeIn: { startSec: framesToSeconds(clip.startFrame, frameRate), durationSec: framesToSeconds(inFrames, frameRate), ...power } } : {}),
    ...(outFrames > 0 ? { fadeOut: { startSec: framesToSeconds(clip.startFrame + clip.durationFrames - outFrames, frameRate), durationSec: framesToSeconds(outFrames, frameRate), ...power } } : {}),
  };
}

/**
 * A clip's gain with its track's level added, held to what a gain may be (SPEC-038 R-52). A track
 * is a second hand on the same fader, not a second fader: forty pieces of a room come down
 * together, and no sum plays louder than a clip alone may be set.
 */
export function trackedGainDb(clip: Pick<TimelineClip, "gainDb">, track: Pick<TimelineTrack, "levelDb">): number {
  return Math.max(-60, Math.min(12, (clip.gainDb ?? 0) + (track.levelDb ?? 0)));
}

/**
 * A track's rides and a clip's tamed dips, as rides on the production clock (SPEC-038 R-82, R-85):
 * those the item can hear, whole, never cut to it, as a fade's windows are. A track's rides are in
 * frames of the timeline and a clip's dips in seconds of its file, so they come here by two roads
 * and leave as one list, which the browser's level function and the export's graph both read. A
 * clip with neither carries none, and its plan is the plan it was.
 */
export function soundRideWindows(track: Pick<TimelineTrack, "rides">, clip: Pick<TimelineClip, "soundTame">,
  item: { startSec: number; endSec: number; sourceInSec: number }, frameRate: FrameRate): { rides?: SoundRideWindow[] } {
  const seconds = (frames: number) => framesToSeconds(frames, frameRate);
  const rides = [
    ...(track.rides ?? []).map((ride) => ({ startSec: seconds(ride.startFrame), endSec: seconds(ride.startFrame + ride.durationFrames), db: ride.db, inSec: seconds(ride.inFrames), outSec: seconds(ride.outFrames) }))
      .filter((window) => window.endSec > item.startSec && window.startSec < item.endSec),
    ...soundTameWindows(clip, item),
  ];
  return rides.length > 0 ? { rides } : {};
}

/**
 * The file a sound clip plays, for a clip of an artifact or a take: its path in the world, the
 * seconds into it the clip's own in-point is counted from, and where a filed segment's sound has
 * to stop. One answer for the plan and for whoever measures the clip's sound (SPEC-038 R-58,
 * R-59): a gate measured from another file than the plan plays would keep the wrong stretches.
 */
export function clipSoundFile(clip: Pick<TimelineClip, "source">, production: ProductionBundle, artifacts: readonly RenderArtifact[]):
  { ok: true; path: string; segmentInSec: number; sourceOutSec: number | undefined; lengthSec?: number } | { ok: false; reason: string } {
  if (clip.source.kind === "artifact") {
    const resolved = resolveProductionArtifact(artifacts, clip.source.artifactId, production.meta.id);
    if (!resolved.ok) return { ok: false, reason: `${clip.source.label} cites ${resolved.reason}` };
    const artifact = resolved.artifact;
    const carries = artifact.kind === "audio" || (artifact.kind === "video" && artifact.mediaInfo?.hasAudio === true);
    if (!carries) return { ok: false, reason: `${clip.source.label} is not known to carry sound` };
    const lengthSec = artifact.mediaInfo?.durationSec;
    return { ok: true, path: `artifacts/${artifact.file}`, segmentInSec: 0, sourceOutSec: undefined, ...(lengthSec !== undefined ? { lengthSec } : {}) };
  }
  if (clip.source.kind === "take") {
    // A pass segment plays its pass's file from the segment's in-point (round nine), the
    // same resolution the placement check and the base track apply.
    const resolved = resolveTakeMedia(production, clip.source.takeId);
    if (resolved === null) return { ok: false, reason: `${clip.source.label} cites a take with no media` };
    return { ok: true, path: resolved.path, segmentInSec: resolved.inSec + (clip.source.offsetSec ?? 0), sourceOutSec: resolved.outSec };
  }
  return { ok: false, reason: `${clip.source.label} has no sound file of its own` };
}

/** Typed audio tracks become mixed sound (R-12, R-13, R-19); each clip conformed to its window. */
function audioFromTimeline(
  timeline: ProductionTimeline,
  production: ProductionBundle,
  artifacts: readonly RenderArtifact[],
  frameRate: FrameRate,
): { ok: true; audio: RenderAudioItem[]; speech: SpeechRegion[] } | { ok: false; reason: string } {
  const audio: RenderAudioItem[] = [];
  const speech: SpeechRegion[] = [];
  const slots = dialogueSlots(production), timings: DialogueTiming[] = [];
  const tracks = audibleTracks(timeline).filter(track => AUDIO_TRACK_KINDS.has(track.kind)).sort((a, b) => a.order - b.order);
  for (const track of tracks) {
    for (const clip of orderedTrackClips(track)) {
      let startSec = framesToSeconds(clip.startFrame, frameRate);
      let endSec = framesToSeconds(clip.startFrame + clip.durationFrames, frameRate);
      let path: string;
      let segmentInSec = 0;
      let physicalInSec: number | undefined;
      let sourceOutSec: number | undefined;
      let loopSec: number | undefined;
      if (clip.source.kind === "artifact" || clip.source.kind === "take") {
        const file = clipSoundFile(clip, production, artifacts);
        if (!file.ok) return production.spine ? file : soundClipRefusal(clip, `${file.reason}. Restore the source or replace the sound clip.`);
        ({ path, segmentInSec, sourceOutSec } = file);
        /*
         * A loop comes round after one pass of its file (SPEC-038 R-105), and the pass is the file's
         * measured length. A file never measured has none to come round at: it plays once, as any
         * clip drawn past its file does, rather than guessing where its top is.
         */
        if (clip.loop === true && file.lengthSec !== undefined && file.lengthSec > 0) loopSec = file.lengthSec;
      } else if (clip.source.kind === "performance") {
        const calculated = performanceClipTiming(clip, production.performances, slots, frameRate);
        if (!calculated.ok) return calculated;
        const { timing, performance } = calculated;
        // Frame windows draw the editor, but the immutable audio plays its exact physical range.
        const voice = performanceSound(production, clip.source, performance);
        if (!voice) return soundClipRefusal(clip, "Restore the checked take or switch back to the master recording.");
        startSec=timing.speechStartSec; endSec=timing.speechEndSec; physicalInSec=timing.sourceInSec + voice.offsetSec;
        timings.push(timing);
        path = voice.path;
      } else if (clip.source.kind === "text") {
        // The record refuses this already (R-2); the backstop names it as text, not as a shot.
        return { ok: false, reason: `${clip.source.label} on ${track.name} is text; text lives on a Picture track` };
      } else {
        return { ok: false, reason: `${clip.source.label} is a shot on ${track.name}; shots are picture` };
      }
      const playedInSec = physicalInSec ?? (segmentInSec + clipSourceInSec(clip, frameRate));
      // The right half of a split loop can start past its file's end: its in-point is brought back inside one pass.
      const sourceInSec = loopSec === undefined ? playedInSec : loopSourceSec(playedInSec, loopSec);
      const sound = segmentSound({
        path,
        startSec,
        endSec,
        gainDb: trackedGainDb(clip, track),
        role: effectiveAudioRole(track, clip),
        sourceInSec,
        clipId: clip.id,
        ...(loopSec !== undefined ? { loopSec } : {}),
        // Said only where it differs, so a plan from a cut with no such track is the plan it was (R-53).
        ...(track.ducks === false ? { ducks: false as const } : {}),
        ...soundFadeWindows(clip, frameRate),
        // A gate's kept stretches, moved from the file's seconds to the film's (R-57); a clip with no gate carries none.
        ...soundGateWindows(clip, { startSec, endSec, sourceInSec }),
        // The track's rides over the item, and the clip's own tamed dips (R-82, R-85); a clip under neither carries none.
        ...soundRideWindows(track, clip, { startSec, endSec, sourceInSec }, frameRate),
      }, sourceOutSec);
      audio.push(...sound);
      if (effectiveAudioRole(track, clip) === "dialogue") {
        // R-32. A reviewed return can narrow the automatic dip to the
        // actual words. Do not move or shorten the sound clip itself.
        const choice = clip.source.kind === "performance" ? clip.source.takeSound : undefined;
        const dip = choice?.pauseDigest && choice.dip;
        for (const item of sound) {
          const origin = item.startSec - item.sourceInSec;
          const startSec = dip ? Math.max(item.startSec, origin + dip.startFrame / frameRate) : item.startSec;
          const endSec = dip ? Math.min(item.endSec, origin + dip.endFrame / frameRate) : item.endSec;
          if (startSec < endSec) speech.push({ startSec, endSec });
        }
      }
    }
  }
  const problems = dialogueTimingProblems(timings,slots,Math.max(0,...slots.map(s=>s.endSec)), { tracks, frameRate, takes: production.takes });
  if (problems.length) return {ok:false,reason:problems.join(" ")};
  return { ok: true, audio, speech: mergeRegions(speech) };
}

/** Legacy rows have no stable IDs: kind/label and normalized placement survive deletion's index shifts. */
export function legacyCutArtifactReferences(cut: CutFile): Array<{ key: string; label: string; id: string }> {
  const references = cut.overlays.map(overlay => ({ key: `overlay:${overlay.id}:${overlay.artifactId}`, label: overlay.id, id: overlay.artifactId }));
  for (const track of cut.audio) for (const [index, entry] of track.entries.entries()) {
    const source = audioSourceOf(entry);
    if (source?.kind === "artifact") references.push({
      key: `audio:${JSON.stringify({ trackKind: track.kind, trackLabel: track.label, source, shotId: entry.shotId ?? null, offsetSec: entry.offsetSec, timing: entry.timing ?? null })}`,
      label: `${track.label} entry ${index + 1}`, id: source.artifactId,
    });
  }
  return references;
}

/** Legacy clocks still need scope checks even where they bypass the saved-timeline planner. */
export function legacyArtifactScopeRefusal(production: ProductionBundle,
  artifacts: readonly { id: string; production?: string | null }[], timeline: TimelineState | undefined = production.timeline,
  scope: RenderScope = { kind: "production" }): string | null {
  // Legacy episodes include only their scene cut, and the song clock includes only its master
  // and anchored takes. Neither reads the legacy overlay/audio placements.
  if (timeline?.status !== "ready" && scope.kind === "episode") return null;
  if (timeline?.status !== "ready" && production.spine) {
    const master = resolveProductionArtifact(artifacts, production.spine.trackArtifactId, production.meta.id);
    // The song clock already has its own missing/unmeasured-master diagnostics.
    if (!master.ok && master.code === "other-production") return `Master track cites ${master.reason}`;
    return null;
  }
  if (timeline?.status === "ready" && timeline.timeline.migratedCut === true) return null;
  for (const reference of legacyCutArtifactReferences(production.cut)) {
    const resolved = resolveProductionArtifact(artifacts, reference.id, production.meta.id);
    if (!resolved.ok) return `${reference.label} cites ${resolved.reason}`;
  }
  return null;
}

/**
 * Turn a timeline revision and a delivery scope into the plan both executors consume (R-1, R-4).
 *
 * With no saved timeline the current derivations stay authoritative (SPEC-037 R-2), and the plan
 * is the export plan those derivations always produced. With one, the resolver's saved order is
 * the base sequence: holes are black, unresolved shots are labelled slates, and every Picture
 * track above the base lands as an overlay at its frame window.
 */
export function buildRenderPlan(input: RenderPlanInput): RenderPlanResult {
  return planForCut(input);
}

// An approval can outlive its source. Only a measured, verifiable Stage export
// may stand in for the shot. Scene Preview still supports legacy pins.
function stagePicture(production: ProductionBundle, scene: SceneRecord, shot: Shot,
  artifact: ArtifactSidecar | undefined) {
  const stage = shot.staging, pin = stage?.playblast;
  const media = artifact?.mediaInfo;
  if (!stage || !pin?.sourceFingerprint || artifact?.kind !== "video" || artifact.production !== production.meta.id ||
    artifact.origin.by !== "system" || artifact.origin.producedBy !== "stage:" + shot.id ||
    artifact.retiredAt || !/^[^/\\]+\.mp4$/i.test(artifact.file) || media?.frameRate !== STAGE_FRAME_RATE) return;
  const durationSec = shot.durationSec ?? DEFAULT_SHOT_SEC;
  const aspect = productionAspect(production.meta);
  if (stagePlayblastIsStale(scene, stage, { durationSec, aspect, lens: effectiveFraming(scene, shot).lens }) ||
    Math.abs(media.durationSec - stageFrameCount(durationSec) / STAGE_FRAME_RATE) > .02 ||
    pin.sourceFingerprint !== sha256Hex(stageSourceFingerprintInput(scene, shot, aspect))) return;
  return { still: false as const, path: "artifacts/" + artifact.file, media, durationSec };
}

type RehearsalPicture = { still: true; path: string } | NonNullable<ReturnType<typeof stagePicture>>;
export type AnimaticPictureChoice = {
  sceneId: string; blockoutId: string | null; drawingId: string | null;
  canKeepStill?: boolean; finalStill?: boolean; hasStage?: boolean;
};

/**
 * SPEC-069 R-17–R-19, R-69. The monitor may show a shot's own drawing or blockout for its authored
 * interval. Only a drawing explicitly kept as a final still can enter delivery.
 * Use the Cut's measured dialogue clips and mix, including a partial word at a range edge.
 */
export function buildAnimaticPreview(input: Omit<RenderPlanInput, "artifacts"> & { artifacts: readonly ArtifactSidecar[] }): RenderPlanResult {
  const result = buildAnimaticWithSlots(input);
  return result.ok ? { ok: true, plan: result.plan } : result;
}

export function buildAnimaticWithSlots(input: Omit<RenderPlanInput, "artifacts"> & { artifacts: readonly ArtifactSidecar[] }): AnimaticResult {
  const { production, artifacts } = input;
  if (production.spine || input.timeline?.status !== "ready") return buildRenderPlan(input);
  const { frames, choices, ambiguousShotIds } = animaticPictures(production, artifacts, input.timeline.timeline);
  return { ...planForCut(input, frames), choices, ambiguousShotIds };
}

/** Resolve on the same edit for playback, the inspector and the write gate.
 * A later Stage render cannot silently take the place of a chosen movie. */
export function animaticPictures(production: ProductionBundle, artifacts: readonly ArtifactSidecar[], timeline: ProductionTimeline) {
  const frames = new Map<string, RehearsalPicture>();
  const choices = new Map<string, AnimaticPictureChoice>();
  const ambiguousShotIds = new Set<string>();
  const base = basePictureTrack(timeline);
  if (production.spine || !base || base.muted) return { frames, choices, ambiguousShotIds };
  const shots = new Map<string, { scene: SceneRecord; shot: Shot } | null>();
  for (const scene of production.scenes) {
    const sequence = linearizeSceneFlow(scene);
    if (sequence.kind === "invalid") return { frames, choices, ambiguousShotIds };
    for (const { shot } of sequence.shots) {
      // An ambiguous legacy ID cannot safely borrow a picture.
      shots.set(shot.id, shots.has(shot.id) ? null : { scene, shot });
    }
  }
  const index = {
    artifacts: new Map(artifacts.map(item => [item.id, item])),
    superseded: new Set(artifacts.flatMap(item => item.supersedes ? [item.supersedes] : [])),
    takes: new Map(production.takes.map(take => [take.id, take])),
  };
  for (const clip of base.clips) {
    if (clip.source.kind !== "shot") continue;
    const subject = shots.get(clip.source.shotId);
    if (subject === null) ambiguousShotIds.add(clip.source.shotId);
    if (!subject) continue;
    const { shot, scene } = subject;
    const selection = production.selections[shot.id];
    const accepted = selection?.acceptedTakeId;
    const take = accepted ? index.takes.get(accepted) : undefined;
    // A vanished accepted clip or a missing selected picture stays a gap.
    if (accepted && take?.kind !== "frame" && take?.kind !== "still") continue;
    if (selection?.startFrameArtifactId && index.artifacts.get(selection.startFrameArtifactId)?.boundaryExtraction) continue;
    const drawing = activeShotFrame(production, artifacts, shot.id, index);
    if (drawing) frames.set(clip.id, { still: true, path: drawing.path });
    else if (accepted || selection?.startFrameArtifactId) continue;
    // Clearing a drawing saves null. Respect a movie already chosen on this
    // clip, but never turn the clear itself into a choice of Stage footage.
    else if (selection?.startFrameArtifactId === null && !clip.source.animaticBlockoutId) continue;
    const pin = shot.staging?.playblast;
    const hasStage = !!(pin || clip.source.animaticBlockoutId);
    const canKeepStill = drawing?.kind === "own" && !accepted;
    if (!hasStage && !canKeepStill) continue;
    // Keep Edit Stage reachable when the chosen movie no longer fits. A
    // replacement stays out of playback until the director selects it.
    const choice: AnimaticPictureChoice = { sceneId: scene.id, blockoutId: null, drawingId: drawing?.id ?? null,
      hasStage, canKeepStill, finalStill: canKeepStill && !clip.source.animaticBlockoutId && clip.source.finalStillId === drawing.id };
    choices.set(clip.id, choice);
    if (!pin || index.superseded.has(pin.artifactId) || clipRetimed(clip) || clip.sourceInFrames) continue;
    const stage = stagePicture(production, scene, shot, index.artifacts.get(pin.artifactId));
    if (!stage || clip.durationFrames !== secondsToFrames(stage.durationSec, timeline.frameRate)) continue;
    choice.blockoutId = pin.artifactId;
    if (clip.source.animaticBlockoutId === pin.artifactId || (!drawing && !clip.source.animaticBlockoutId)) {
      frames.set(clip.id, stage);
    }
  }
  return { frames, choices, ambiguousShotIds };
}

function planForCut(input: RenderPlanInput, frames?: ReadonlyMap<string, RehearsalPicture>): AnimaticResult {
  const { production, artifacts, timeline, scope, preset, subtitles: subtitleChoice } = input;
  const frameRate = productionFrameRate(production.meta);
  if (timeline?.status === "invalid") return { ok: false, reason: `timeline is invalid: ${timeline.message}` };
  if (scope.kind === "range") {
    // A stretch is frames of the saved timeline (issue 3427). Neither the legacy derivation nor a
    // song's cut before it is on the timeline has frames to name, so there is nothing to cut it from.
    if (timeline?.status !== "ready") return { ok: false, reason: CUT_RANGE_NEEDS_TIMELINE };
    const refusal = cutRangeRefusal(scope, null);
    if (refusal !== null) return { ok: false, reason: refusal };
    return windowedDelivery(input, timeline, scope, scope, frames);
  }
  const legacyRefusal = scope.kind === "episode" ? null : legacyArtifactScopeRefusal(production, artifacts, timeline, scope);
  if (legacyRefusal !== null) return { ok: false, reason: legacyRefusal };
  // A music-timed production renders through the spine plan until its timeline is materialised
  // (SPEC-037 R-2); once it is, the song is a Music clip and the picture is the saved order.
  if (production.spine !== null && (timeline === undefined || timeline.status === "absent")) {
    return { ok: false, reason: "music-timed delivery renders through the spine plan until its timeline is materialised" };
  }

  if (scope.kind === "episode") {
    if (timeline !== undefined && timeline.status === "ready") {
      const range = episodeTimelineRange(production, timeline.timeline, scope.episodeId);
      if (!range.ok) return { ok: false, reason: `episode export refused: ${range.reason}` };
      return windowedDelivery(input, timeline, range, scope, frames);
    }
    // The legacy refusals — a spine with no episode authority among them — belong to the legacy
    // cut alone; a saved timeline has its own episode range above (round six).
    const refusal = episodeExportRefusals(production, scope.episodeId);
    if (refusal) return { ok: false, reason: `episode export refused: ${refusal.detail}` };
    const plan = buildExportPlan(deriveEpisodeCut(production, scope.episodeId), preset, [], [], frameRate);
    return { ok: true, plan: withRender(plan, scope, null, DEFAULT_MIX) };
  }

  if (timeline === undefined || timeline.status === "absent") {
    if (subtitleChoice !== undefined) return { ok: false, reason: "subtitles live on the saved timeline; there is none yet" };
    const overlays = exportOverlays(production.cut.overlays, artifacts);
    const audio = exportAudioClips(production.cut.overlays, artifacts);
    const plan = buildExportPlan(deriveCut(production), preset, overlays, audio, frameRate);
    const unmeasuredAudio = unmeasuredLegacySound(production.cut.overlays, artifacts, plan.totalSec);
    return { ok: true, plan: { ...withRender(plan, scope, null, DEFAULT_MIX), ...(unmeasuredAudio.length ? { unmeasuredAudio } : {}) } };
  }

  let cut;
  try {
    cut = resolvePictureTimeline(production, timeline, artifacts);
  } catch (error) {
    if (error instanceof TimelineOperationRefused) return { ok: false, reason: `timeline is not ready to render: ${error.reason}` };
    throw error;
  }
  const record = timeline.timeline;
  // Text is drawn at the delivery's own frame, so the Viewer at a preset and an export at it name
  // one picture (SPEC-065 R-20).
  const frame: TextFrame = { width: PRESETS[preset].width, height: PRESETS[preset].height };
  const upper = overlaysFromTimeline(record, production, artifacts, frameRate, frame);
  if (!upper.ok) return upper;
  const typed = audioFromTimeline(record, production, artifacts, frameRate);
  if (!typed.ok) return typed;
  // Until the legacy placements are folded into typed tracks they are still read here (SPEC-037
  // R-30): the file remains readable, and there is still only one writable copy.
  const legacyOverlays = record.migratedCut === true ? [] : exportOverlays(production.cut.overlays, artifacts);
  const legacySound = record.migratedCut === true ? [] : legacyAudio(exportAudioClips(production.cut.overlays, artifacts));

  /*
   * The base sequence, in the export plan's own terms. A hole is black and says nothing, because
   * nothing asked for picture there; a shot with no usable take is a slate that names it, exactly
   * as the legacy plan slates it. Artifact-sourced clips on the base track are placed media: a
   * video is a clip, a still is black under a held overlay — the one still path FFmpeg has been
   * verified on.
   */
  const base = basePictureTrack(record);
  const baseAudible = base !== null && !base.muted && !record.tracks.some((track) => track.solo === true);
  const items: ExportItem[] = [];
  const stillOverlays: ExportOverlay[] = [];
  const basePictures: RenderPictureLayer[] = [];
  const baseSound: RenderAudioItem[] = [];
  const unmeasuredAudio = [...upper.unmeasuredAudio];
  let cursorSec = 0;
  for (const entry of cut.entries) {
    const startSec = cursorSec;
    cursorSec = frameEdge(cursorSec + entry.durationSec, frameRate);
    // A muted base track contributes no picture (R-6): its time stays, black, so nothing above
    // it moves and the film keeps its length.
    if (entry.hole === true || base?.muted === true) {
      items.push({ type: "black", durationSec: entry.durationSec });
      continue;
    }
    const clip: TimelineClip | undefined = base?.clips.find((candidate) => candidate.id === entry.clipId);
    const artifactId = clip?.source.kind === "artifact" ? clip.source.artifactId : entry.finalStillId;
    if (clip && artifactId) {
      const resolved = resolveProductionArtifact(artifacts, artifactId, production.meta.id);
      if (!resolved.ok) return { ok: false, reason: `${clip.source.label} cites ${resolved.reason}` };
      const artifact = resolved.artifact;
      const inSec = clipSourceInSec(clip, frameRate);
      if (base !== null) basePictures.push(pictureLayer(clip, base, `artifacts/${artifact.file}`, STILL_KINDS.has(artifact.kind), inSec, artifact.mediaInfo?.durationSec, artifact.mediaInfo));
      if (STILL_KINDS.has(artifact.kind)) {
        items.push({ type: "black", durationSec: entry.durationSec });
        stillOverlays.push({ path: `artifacts/${artifact.file}`, startSec, endSec: cursorSec, still: true });
        continue;
      }
      if (artifact.kind !== "video") return { ok: false, reason: `${clip.source.label} is ${artifact.kind} and has no picture` };
      if (baseAudible && !silentPicture(clip) && artifact.mediaInfo === undefined) {
        unmeasuredAudio.push({ clipId: clip.id, label: clip.source.label, startSec, endSec: cursorSec, source: { kind: "artifact", artifactId } });
      }
      items.push({
        type: "clip",
        path: `artifacts/${artifact.file}`,
        ...(inSec > 0 ? { inSec } : {}),
        durationSec: entry.durationSec,
        label: entry.label,
      });
      if (baseAudible && !silentPicture(clip) && artifact.mediaInfo?.hasAudio === true) {
        baseSound.push({
          path: `artifacts/${artifact.file}`,
          startSec,
          endSec: cursorSec,
          gainDb: clip.gainDb ?? 0,
          role: "picture",
          sourceInSec: inSec,
          clipId: clip.id,
        });
      }
      continue;
    }
    if (clip !== undefined && clip.source.kind === "take") {
      // A take placed on the base track plays its media like a shot's accepted take would: the
      // pass's file for a segment, windowed to the segment (round seven).
      const takeId = clip.source.takeId;
      const take = production.takes.find((candidate) => candidate.id === takeId);
      const segment = take?.segment;
      const pass = take === undefined ? undefined : segment === undefined ? take : production.takes.find((candidate) => candidate.id === segment.passTakeId);
      if (take === undefined || pass?.media === undefined) return { ok: false, reason: `${clip.source.label} cites a take with no media` };
      const inSec = (segment?.inSec ?? 0) + (clip.source.offsetSec ?? 0) + clipSourceInSec(clip, frameRate);
      if (baseAudible && !silentPicture(clip) && pass.kind === "clip" && production.takeMediaInfo[pass.id] === undefined) {
        unmeasuredAudio.push(...segmentSoundWindow({ clipId: clip.id, label: clip.source.label, startSec, endSec: cursorSec, source: { kind: "take" as const, takeId: pass.id } }, inSec, segment?.outSec));
      }
      const path = `productions/${production.meta.id}/takes/${pass.id}/${pass.media}`;
      if (base !== null) basePictures.push(pictureLayer(clip, base, path, false, inSec, segment?.outSec ?? production.takeMediaInfo[pass.id]?.mediaInfo.durationSec, production.takeMediaInfo[pass.id]?.mediaInfo));
      items.push({
        type: "clip",
        path,
        ...(inSec > 0 ? { inSec } : {}),
        ...(segment !== undefined ? { outSec: segment.outSec } : {}),
        durationSec: entry.durationSec,
        label: entry.label,
      });
      if (baseAudible && !silentPicture(clip) && production.takeMediaInfo[pass.id]?.mediaInfo.hasAudio === true) {
        baseSound.push(...segmentSound({ path, startSec, endSec: cursorSec, gainDb: clip.gainDb ?? 0, role: "picture", sourceInSec: inSec, clipId: clip.id }, segment?.outSec));
      }
      continue;
    }
    if (entry.media) {
      if (clip !== undefined && base !== null) {
        const take = production.takes.find(candidate => candidate.id === entry.takeId);
        const measured = production.takeMediaInfo[take?.segment?.passTakeId ?? entry.takeId ?? ""]?.mediaInfo;
        basePictures.push(pictureLayer(clip, base, entry.media.path, false, entry.media.inSec ?? 0, entry.media.outSec ?? measured?.durationSec, measured));
      }
      items.push({
        type: "clip",
        path: entry.media.path,
        ...(entry.media.inSec !== undefined ? { inSec: entry.media.inSec } : {}),
        ...(entry.media.outSec !== undefined ? { outSec: entry.media.outSec } : {}),
        durationSec: entry.durationSec,
        label: entry.label,
      });
      // A shot that keeps its own sound — the spine's kept diegetic audio — rides under the mix
      // at its stated gain, and only when the take is measured to carry a stream (SPEC-013 R-5a).
      // A segment has no measurement of its own; its pass carries the stream the media path
      // already resolves to (round eight).
      const takeId = entry.takeId;
      const accepted = takeId === null ? undefined : production.takes.find((candidate) => candidate.id === takeId);
      const measuredId = accepted?.segment !== undefined ? accepted.segment.passTakeId : takeId;
      if (clip !== undefined && !silentPicture(clip) && baseAudible && measuredId !== null && production.takeMediaInfo[measuredId] === undefined && accepted?.kind === "clip") {
        unmeasuredAudio.push(...segmentSoundWindow({ clipId: clip.id, label: clip.source.label, startSec, endSec: cursorSec, source: { kind: "take" as const, takeId: measuredId } }, entry.media.inSec ?? 0, entry.media.outSec));
      }
      if (clip !== undefined && !silentPicture(clip) && baseAudible && measuredId !== null && production.takeMediaInfo[measuredId]?.mediaInfo.hasAudio === true) {
        baseSound.push(...segmentSound({
          path: entry.media.path,
          startSec,
          endSec: cursorSec,
          gainDb: clip.gainDb ?? 0,
          role: "picture",
          sourceInSec: entry.media.inSec ?? 0,
          clipId: clip.id,
        }, entry.media.outSec));
      }
      continue;
    }
    if (clip !== undefined && base !== null && clip.source.kind === "text") {
      // The artifact still's path with the kept picture in it: black under a held overlay, never a
      // slate (SPEC-065 R-3). The overlay is what an export finds, the layer what the compositor draws.
      const text = textPicture(clip, base, frame);
      if (!text.ok) return text;
      basePictures.push(text.layer);
      items.push({ type: "black", durationSec: entry.durationSec });
      stillOverlays.push({ path: text.path, startSec, endSec: cursorSec, still: true });
      continue;
    }
    const picture = clip && frames?.get(clip.id);
    if (picture && clip && base) {
      if (picture.still) {
        basePictures.push(pictureLayer(clip, base, picture.path, true, 0));
        items.push({ type: "black", durationSec: entry.durationSec });
        stillOverlays.push({ path: picture.path, startSec, endSec: cursorSec, still: true });
        continue;
      }
      basePictures.push(pictureLayer(clip, base, picture.path, false, 0, picture.media.durationSec, picture.media));
      items.push({ type: "clip", path: picture.path, label: "Blockout · " + entry.label, durationSec: entry.durationSec });
      continue;
    }
    const slateLabel = `${entry.label} · ${entry.durationSec.toFixed(1)}s`;
    items.push({ type: "slate", label: slateLabel, durationSec: entry.durationSec });
    if (clip !== undefined && base !== null) basePictures.push({ clipId: clip.id, trackId: base.id, order: base.order,
      kind: "slate", label: slateLabel, still: true, startFrame: clip.startFrame, endFrame: clip.startFrame + clip.durationFrames,
      sourceInSec: 0, fit: "contain", matte: "source-alpha", ...(clip.visual ? { blendMode: clip.visual.blendMode, opacity: clip.visual.opacity } : {}) });
  }

  const overlays = [...stillOverlays, ...legacyOverlays, ...upper.overlays];
  const placedSound = [...legacySound, ...baseSound, ...upper.sound, ...typed.audio];
  /*
   * The picture decides how long the film is (R-19, SPEC-037 R-32): placed picture reaching past
   * the last clip is still in the film, but sound never lengthens it — a bed that runs long is
   * conformed to the picture's end, not answered with black. Only a film with no picture at all
   * runs as long as what was placed on it, exactly as a media-only production always did.
   */
  const baseEnd = frameEdge(cut.totalSec, frameRate);
  const pictureEnd = Math.max(baseEnd, ...overlays.map((overlay) => overlay.endSec), 0);
  const totalSec = pictureEnd > 0 ? pictureEnd : Math.max(...placedSound.map((clip) => clip.endSec), 0);
  if (record.migratedCut !== true) unmeasuredAudio.push(...unmeasuredLegacySound(production.cut.overlays, artifacts, totalSec));
  const audio = placedSound
    .filter((clip) => clip.startSec < totalSec)
    .map((clip) => (clip.endSec > totalSec ? { ...clip, endSec: totalSec } : clip));
  if (totalSec > baseEnd && items.length > 0) {
    items.push({ type: "black", durationSec: totalSec - baseEnd });
  }
  if (items.length === 0 && totalSec > 0) items.push({ type: "black", durationSec: totalSec });
  const subtitles = subtitlesFromTimeline(record, subtitleChoice, frameRate, totalSec);
  if (!subtitles.ok) return subtitles;
  const burnIn = subtitles.subtitles !== null && (subtitles.subtitles.mode === "burn-in" || subtitles.subtitles.mode === "burn-in+sidecar");
  const legacyPictures: RenderPictureLayer[] = legacyOverlays.map((overlay, index) => ({
    clipId: `legacy-overlay-${index}`, trackId: "legacy-overlays", order: index, kind: "media", label: overlay.path,
    path: overlay.path, still: overlay.still, startFrame: secondsToFrames(overlay.startSec, frameRate), endFrame: secondsToFrames(overlay.endSec, frameRate),
    sourceInSec: overlay.sourceInSec ?? 0, fit: "contain", matte: "source-alpha",
  }));
  const effectRender = effectProjection(record, [...basePictures, ...legacyPictures, ...upper.pictures], preset, frameRate, totalSec);
  if (effectRender !== undefined) {
    const problem = effectRenderCapabilityProblem(effectRender);
    if (problem !== null) return { ok: false, reason: problem };
  }
  const plan: RenderPlan = {
    preset,
    frameRate,
    items,
    overlays,
    audio,
    totalSec,
    ...(effectRender === undefined ? {} : { effectRender }),
    ...(unmeasuredAudio.length ? { unmeasuredAudio } : {}),
    revision: record.revision,
    range: { startSec: 0, endSec: totalSec },
    scope,
    mix: record.mix,
    // Sound cannot extend the delivery range (R-19): a speech window is clipped to the film.
    speech: record.mix.speechFirst ? typed.speech.map((region) => ({ startSec: region.startSec, endSec: Math.min(region.endSec, totalSec) })) : [],
    subtitles: subtitles.subtitles,
    // Burned pixels are an output (R-27, D4): the builder reads this and never the cues' source.
    ...(burnIn && subtitles.subtitles !== null
      ? { burnIn: { style: subtitles.subtitles.style, cues: subtitles.subtitles.cues.map(({ text, startSec, endSec }) => ({ text, startSec, endSec })) } }
      : {}),
    // The look is laid over whatever picture the plan makes (SPEC-038 R-45..R-50), so it changes neither
    // the items nor which of the two renderers draws them: a film with none plans as it always did.
    ...(record.pictureLook !== undefined ? { pictureLook: record.pictureLook } : {}),
    // So are the letterbox's bars (R-73), over the look: a film without them plans as it did.
    ...(record.letterbox !== undefined ? { letterbox: record.letterbox } : {}),
  };
  return frames ? { ok: true, plan, basePictures } : { ok: true, plan };
}

/** A missing reading is independent only if its whole shot and saved
 * placement are clear of this mix, including any speech ducking. */
export function missingReadOutsideMix(production: ProductionBundle, timeline: ProductionTimeline,
  range: { startFrame: number; endFrame: number }) {
  const frameRate = productionFrameRate(production.meta);
  const startSec = framesToSeconds(range.startFrame, frameRate), endSec = framesToSeconds(range.endFrame, frameRate);
  const base = basePictureTrack(timeline);
  const { mix } = timeline;
  const before = startSec - (mix.speechFirst ? mix.releaseMs / 1000 : 0);
  const after = endSec + (mix.speechFirst ? mix.lookAheadMs / 1000 : 0);
  const reachesMix = (clip: TimelineClip) => framesToSeconds(clip.startFrame, frameRate) < after &&
    framesToSeconds(clip.startFrame + clip.durationFrames, frameRate) > before;
  const recordings = new Set(production.performances.map(read => read.id));
  return (clip: TimelineClip) => {
    const source = clip.source;
    if (source.kind !== "performance" || recordings.has(source.performanceId) || source.takeSound ||
      source.leadInSec < 0 || source.timing.overflow.mode !== "forbid" || reachesMix(clip)) return false;
    if (timeline.tracks.some(track => track.clips.some(item => item.performanceSourceClipId === clip.id && reachesMix(item)))) return false;
    const shots = base?.clips.filter(item => item.source.kind === "shot" && item.source.shotId === source.shotId);
    if (shots?.length !== 1) return false;
    const shot = shots[0]!;
    return !reachesMix(shot) && clip.startFrame >= shot.startFrame &&
      clip.startFrame + clip.durationFrames <= shot.startFrame + shot.durationFrames;
  };
}

/**
 * One stretch of the cut delivered alone: an episode's validated range (SPEC-037 R-33, SPEC-038 R-3,
 * R-33) or the frames a stretch names (issue 3427). It is the production's plan windowed to those
 * frames: the same tracks, the same resolution, the same mix, cut at the frame the stretch starts and
 * the frame it ends. Building the whole and windowing it is what keeps the delivery scopes from ever
 * disagreeing about what a clip is, or about a fade, a room or a cue that crosses the edge.
 */
function windowedDelivery(input: RenderPlanInput, timeline: Extract<TimelineState, { status: "ready" }>,
  range: { startFrame: number; endFrame: number }, scope: RenderScope, frames?: ReadonlyMap<string, RehearsalPicture>): AnimaticResult {
  const { production, artifacts } = input;
  const frameRate = productionFrameRate(production.meta);
  const startSec = framesToSeconds(range.startFrame, frameRate), endSec = framesToSeconds(range.endFrame, frameRate);
  const intersects = (clip: TimelineClip) => clip.startFrame < range.endFrame && clip.startFrame + clip.durationFrames > range.startFrame;
  const audible = new Set(audibleTracks(timeline.timeline).map(track => track.id));
  const base = basePictureTrack(timeline.timeline);
  const unrelatedMissingRead = missingReadOutsideMix(production, timeline.timeline, range);
  const excludedSpeech: SpeechRegion[] = [];
  // How far the picture left out below reached, in frames: a base clip, or a clip on a Picture track
  // that shows. Sound is not counted: it never makes a film with picture longer.
  let reach = 0;
  // Remove only unavailable references outside delivery. The surrounding timeline
  // still supplies performance overlap validation and speech look-ahead/release context.
  const tracks = timeline.timeline.tracks.map(track => ({ ...track,
    clips: track.clips.filter(clip => {
      if (unrelatedMissingRead(clip)) return false;
      if (intersects(clip) || clip.source.kind !== "artifact" || resolveProductionArtifact(artifacts, clip.source.artifactId, production.meta.id).ok) return true;
      if (track.kind === "picture" && (track.id === base?.id || !track.muted)) reach = Math.max(reach, clip.startFrame + clip.durationFrames);
      // A recorded Voice window controls ducking without reading the excluded file.
      if (audible.has(track.id) && AUDIO_TRACK_KINDS.has(track.kind) && effectiveAudioRole(track, clip) === "dialogue") {
        excludedSpeech.push({ startSec: framesToSeconds(clip.startFrame, frameRate), endSec: framesToSeconds(clip.startFrame + clip.durationFrames, frameRate) });
      }
      return false;
    }),
  }));
  /*
   * What is left out still keeps the cut as long as it was (codex on PR 3429). A picture left out
   * past the last one kept had made the cut longer, and without it the cut ended at the picture
   * kept: a stretch into the black the whole film plays there was refused as past the cut's end, and
   * the sound under that black was cut to the shorter film. The base track remembers the reach as it
   * remembers the end a deleted last clip leaves, and the cut runs to it in black.
   */
  const scopedBase = tracks.find(track => track.id === base?.id);
  const scopedTimeline = { ...timeline.timeline, tracks: scopedBase !== undefined && reach > trackEndFrame(scopedBase)
    ? tracks.map(track => track === scopedBase ? { ...track, endFrame: reach } : track) : tracks };
  const scopedProduction = { ...production, cut: { ...production.cut,
    overlays: production.cut.overlays.filter(overlay => (overlay.startSec < endSec && overlay.endSec > startSec) || resolveProductionArtifact(artifacts, overlay.artifactId, production.meta.id).ok),
    // Named legacy audio is migration input; legacy rendering only reads overlay sound.
    audio: [],
  } };
  const whole = planForCut({ ...input, production: scopedProduction, timeline: { status: "ready", timeline: scopedTimeline }, scope: { kind: "production" } }, frames);
  if (!whole.ok) return whole;
  // An episode's range is its own clips', so it lies inside the cut; a stretch's frames were named
  // by whoever asked, and one that runs past the cut's end is refused rather than padded with nothing.
  const end = cutEndFrame(whole.plan);
  const past = scope.kind === "range" ? cutRangeRefusal(range, end) : null;
  if (past !== null) return { ok: false, reason: past };
  if (whole.plan.mix.speechFirst) whole.plan.speech = mergeRegions([...whole.plan.speech, ...excludedSpeech]);
  // A stretch to the cut's last frame ends where the cut ends: exactly, though the cut's clips, added
  // up in seconds, land a hair either side of that frame, and though a cut of sound alone ends inside one.
  const to = scope.kind === "range" && range.endFrame === end ? whole.plan.totalSec : endSec;
  const basePictures = whole.basePictures?.filter(layer => layer.startFrame < range.endFrame && layer.endFrame > range.startFrame);
  return { ok: true, plan: windowPlan(whole.plan, startSec, to, scope), ...(basePictures ? { basePictures } : {}) };
}

/**
 * Less of a window than this is nothing (issue 3427). The base sequence's seconds are its clips'
 * lengths added one after another, so a few hundred clips in, the edge between two of them sits a
 * picosecond either side of its frame. A window cut at that frame kept a picosecond of the clip
 * before it, or started the clip after it a picosecond in, and FFmpeg reads neither:
 * `1.1368683772161603e-12` is no duration it parses. A microsecond is far under any frame and far
 * over any such residue.
 */
const WINDOW_RESIDUE_SEC = 1e-6;

// A seek uses frame / fps. Adding clip lengths or subtracting an episode origin
// can put the very same edge just after that instant, leaving the old shot or
// voice active. Remove only sub-nanosecond residue, well below one audio sample.
function frameEdge(sec: number, fps: FrameRate): number {
  const exact = Math.round(sec * fps) / fps;
  return Math.abs(exact - sec) < 1e-9 ? exact : sec;
}

/**
 * The plan windowed to `[startSec, endSec)` on the production clock (SPEC-038 R-3, R-33): every
 * item, overlay, sound, speech region and cue that intersects the window, cut at its edges and
 * moved so the window starts at zero. Sources advance by whatever was cut from their heads, so
 * the same frame plays at the same moment in the whole and in the part.
 */
export function windowPlan(plan: RenderPlan, startSec: number, endSec: number, scope: RenderScope): RenderPlan {
  const items: ExportItem[] = [];
  let at = 0;
  for (const item of plan.items) {
    const itemStart = at;
    const itemEnd = frameEdge(at + item.durationSec, plan.frameRate);
    at = itemEnd;
    const from = Math.max(itemStart, startSec);
    const to = Math.min(itemEnd, endSec);
    if (to - from < WINDOW_RESIDUE_SEC) continue;
    const head = from - itemStart;
    // An item the window does not cut keeps its exact duration rather than a re-derived one, so
    // a full-range window is the plan it came from and no float residue creeps in.
    const uncut = head < WINDOW_RESIDUE_SEC && itemEnd - to < WINDOW_RESIDUE_SEC;
    const durationSec = uncut ? item.durationSec : to - from;
    if (item.type === "clip") {
      items.push({ ...item, durationSec, ...(head >= WINDOW_RESIDUE_SEC ? { inSec: (item.inSec ?? 0) + head } : {}) });
    } else if (item.type === "slate") {
      items.push({ type: "slate", label: item.label, durationSec });
    } else {
      items.push({ type: "black", durationSec });
    }
  }
  const clipRange = <T extends { startSec: number; endSec: number }>(entry: T): T | null => {
    const from = Math.max(entry.startSec, startSec);
    const to = Math.min(entry.endSec, endSec);
    return to - from < WINDOW_RESIDUE_SEC ? null : { ...entry,
      startSec: from - startSec < WINDOW_RESIDUE_SEC ? 0 : frameEdge(from - startSec, plan.frameRate),
      endSec: frameEdge(to - startSec, plan.frameRate) };
  };
  // What was cut from the head of a source, where anything was.
  const headOf = (entry: { startSec: number }) => startSec - entry.startSec < WINDOW_RESIDUE_SEC ? 0 : startSec - entry.startSec;
  const overlays = plan.overlays.flatMap((overlay) => {
    const cut = clipRange(overlay);
    if (cut === null) return [];
    const head = headOf(overlay);
    return [overlay.still || head === 0 ? cut : { ...cut, sourceInSec: (overlay.sourceInSec ?? 0) + head }];
  });
  const audio = plan.audio.flatMap((clip) => {
    const cut = clipRange(clip);
    if (cut === null) return [];
    const head = headOf(clip);
    // A fade moves onto the window's clock whole and is never cut to it: a window that opens
    // inside a fade starts partway up the slope, where the whole film is at that moment (R-42).
    const fades = {
      ...(clip.fadeIn ? { fadeIn: { ...clip.fadeIn, startSec: clip.fadeIn.startSec - startSec } } : {}),
      ...(clip.fadeOut ? { fadeOut: { ...clip.fadeOut, startSec: clip.fadeOut.startSec - startSec } } : {}),
      // A gate's kept stretches move with them, whole: a window that opens inside one starts open, as the whole film is there (R-57).
      ...(clip.gate ? { gate: clip.gate.map((window) => ({ startSec: window.startSec - startSec, endSec: window.endSec - startSec })) } : {}),
      // And a ride's, whole: a part that opens halfway up a rise starts there, as the whole film does (R-82).
      ...(clip.rides ? { rides: clip.rides.map((ride) => ({ ...ride, startSec: ride.startSec - startSec, endSec: ride.endSec - startSec })) } : {}),
    };
    // A loop's in-point moves on round its file, never past it (SPEC-038 R-105).
    const sourceInSec = head === 0 ? clip.sourceInSec : clip.loopSec === undefined ? clip.sourceInSec + head : loopSourceSec(clip.sourceInSec + head, clip.loopSec);
    return [{ ...cut, ...fades, ...(head === 0 ? {} : { sourceInSec }) }];
  });
  /*
   * A speech region outside the window still ducks inside it through its look-ahead and release
   * (R-15), so every region whose envelope reaches the window travels with it — whole, shifted
   * onto the scoped clock, never cut to it. The ducking expression reads the region's own edges,
   * and a region cut at the window would start or end the scoped mix unducked (round five).
   */
  const lookAheadSec = (plan.mix?.lookAheadMs ?? 0) / 1000;
  const releaseSec = (plan.mix?.releaseMs ?? 0) / 1000;
  const speech = plan.speech.flatMap((region) =>
    region.endSec + releaseSec <= startSec || region.startSec - lookAheadSec >= endSec
      ? []
      : [{ startSec: region.startSec - startSec, endSec: region.endSec - startSec }],
  );
  const subtitles = plan.subtitles === null ? null : { ...plan.subtitles, cues: plan.subtitles.cues.flatMap((cue) => { const cut = clipRange(cue); return cut === null ? [] : [cut]; }) };
  const burnIn = plan.burnIn === undefined ? undefined : { ...plan.burnIn, cues: plan.burnIn.cues.flatMap((cue) => { const cut = clipRange(cue); return cut === null ? [] : [cut]; }) };
  return {
    ...plan,
    items,
    overlays,
    audio,
    ...(plan.unmeasuredAudio ? { unmeasuredAudio: plan.unmeasuredAudio.flatMap(entry => { const scoped = clipRange(entry); return scoped ? [scoped] : []; }) } : {}),
    speech,
    subtitles,
    ...(burnIn !== undefined ? { burnIn } : {}),
    ...(plan.effectRender === undefined ? {} : { effectRender: { ...plan.effectRender,
      startFrame: plan.effectRender.startFrame + secondsToFrames(startSec, plan.frameRate),
      endFrame: plan.effectRender.startFrame + secondsToFrames(endSec, plan.frameRate) } }),
    totalSec: frameEdge(endSec - startSec, plan.frameRate),
    range: { startSec, endSec },
    scope,
  };
}

/** What the viewer sees at one moment (R-8): the last overlay covering it, else the base item. */
export interface VisiblePicture {
  /** World-relative media path, or null for a slate, black or hole. */
  path: string | null;
  still: boolean;
  /** Seconds into the source at this moment, for a clip; 0 otherwise. */
  sourceSec: number;
  /** Exclusive end of this segment, even if its shot continues into a hold. */
  sourceOutSec?: number;
  label: string;
  /** 0 is the base sequence; overlays count upward in composition order. */
  layer: number;
  /**
   * The base clip an overlay sits on, so a logo, a title or an insert composites over the
   * picture rather than replacing it with black (rounds eight and nine). Absent when the base
   * is not a clip.
   */
  under?: { path: string; sourceSec: number; label: string };
}

function itemPicture(item: ExportItem, offset: number): VisiblePicture {
  if (item.type !== "clip") return { path: null, still: false, sourceSec: 0, label: item.type === "slate" ? item.label : "", layer: 0 };
  const from = item.inSec ?? 0;
  const picture: VisiblePicture = { path: item.path, still: false, sourceSec: from + offset, label: item.label, layer: 0 };
  if (item.outSec !== undefined) {
    picture.sourceOutSec = item.outSec;
    picture.sourceSec = Math.max(from, Math.min(picture.sourceSec, item.outSec - PICTURE_SAMPLE_TOLERANCE_SEC));
  }
  return picture;
}

function overlayPicture(overlay: ExportOverlay, layer: number, sec: number): VisiblePicture {
  return { path: overlay.path, still: overlay.still, layer, label: overlay.path.split("/").pop() ?? overlay.path,
    sourceSec: overlay.still ? 0 : (overlay.sourceInSec ?? 0) + (sec - overlay.startSec) };
}

function baseAtSec(plan: ExportPlan, sec: number): VisiblePicture | null {
  let at = 0;
  for (const item of plan.items) {
    const end = frameEdge(at + item.durationSec, plan.frameRate);
    if (sec < end) return itemPicture(item, sec - at);
    at = end;
  }
  return null;
}

/** Back to front, so a contained or transparent overlay leaves every lower picture visible. */
export function pictureLayersAtSec(plan: ExportPlan, sec: number): VisiblePicture[] {
  if (sec < 0 || sec >= plan.totalSec) return [];
  const base = baseAtSec(plan, sec);
  const layers = base === null ? [] : [base];
  for (let index = 0; index < plan.overlays.length; index += 1) {
    const overlay = plan.overlays[index]!;
    if (sec >= overlay.startSec && sec < overlay.endSec) {
      layers.push(overlayPicture(overlay, index + 1, sec));
    }
  }
  return layers;
}

/** Enumerate the same half-open picture stacks in order. The base cursor walks the story once,
 * and an overlay joins or leaves the stack only at its edges. */
export function* pictureWindows(plan: ExportPlan) {
  const edges = pictureEdges(plan), changes = new Map<number, number[]>();
  for (const [index, overlay] of plan.overlays.entries()) {
    const first = Math.max(0, overlay.startSec), last = Math.min(plan.totalSec, overlay.endSec);
    if (first >= last) continue;
    for (const edge of [first, last]) {
      const list = changes.get(edge);
      if (list) list.push(index); else changes.set(edge, [index]);
    }
  }
  const active = new Set<number>();
  let ordered: number[] = [], itemIndex = 0, itemStart = 0, item = plan.items[0];
  for (let i = 0; i + 1 < edges.length; i++) {
    const startSec = edges[i]!, endSec = edges[i + 1]!;
    while (item && startSec >= frameEdge(itemStart + item.durationSec, plan.frameRate)) {
      itemStart = frameEdge(itemStart + item.durationSec, plan.frameRate);
      item = plan.items[++itemIndex];
    }
    const changed = changes.get(startSec);
    if (changed) {
      for (const index of changed) {
        if (startSec < plan.overlays[index]!.endSec) active.add(index); else active.delete(index);
      }
      ordered = [...active].sort((a, b) => a - b);
    }
    const layers = item ? [itemPicture(item, startSec - itemStart)] : [];
    for (const index of ordered) layers.push(overlayPicture(plan.overlays[index]!, index + 1, startSec));
    yield { startSec, endSec, layers };
  }
}

export function pictureAtSec(plan: ExportPlan, sec: number): VisiblePicture | null {
  const layers = pictureLayersAtSec(plan, sec);
  const top = layers.at(-1);
  if (!top) return null;
  const base = layers[0]!;
  return top !== base && base.layer === 0 && base.path !== null
    ? { ...top, under: { path: base.path, sourceSec: base.sourceSec, label: base.label } }
    : top;
}

/** Every moment the visible picture can change: item boundaries and overlay edges. */
export function pictureEdges(plan: ExportPlan): number[] {
  const edges = new Set<number>([0, plan.totalSec]);
  let at = 0;
  for (const item of plan.items) {
    at = frameEdge(at + item.durationSec, plan.frameRate);
    edges.add(at);
  }
  for (const overlay of plan.overlays) {
    edges.add(overlay.startSec);
    edges.add(overlay.endSec);
  }
  return [...edges].filter((edge) => edge >= 0 && edge <= plan.totalSec).sort((a, b) => a - b);
}

/**
 * How far speech lowers the background at one moment, 0 through 1 (R-14, R-15). Fully down from
 * the look-ahead before a region to its end, then back up over the release. Regions overlap by
 * taking the deepest, so a pause shorter than the release never lets the bed swell.
 */
export function duckingEnvelope(speech: readonly SpeechRegion[], mix: Pick<MixSettings, "lookAheadMs" | "releaseMs">, sec: number): number {
  const lookAhead = mix.lookAheadMs / 1000;
  const release = mix.releaseMs / 1000;
  let depth = 0;
  for (const region of speech) {
    if (sec >= region.startSec - lookAhead && sec < region.endSec) return 1;
    if (release > 0 && sec >= region.endSec && sec < region.endSec + release) {
      depth = Math.max(depth, 1 - (sec - region.endSec) / release);
    }
  }
  return depth;
}

/** Whether speech-first mixing lowers this sound at all (R-14): Music and Ambience, nothing else. */
export function isDuckable(role: RenderAudioRole): boolean {
  return role === "music" || role === "ambience";
}

/** The gain a sound plays at, in dB, after its own gain and any ducking (R-13, R-14, R-17). A sound on a track that holds under speech is never lowered (R-53). */
export function audioGainDbAt(plan: Pick<RenderPlan, "mix" | "speech">, item: Pick<RenderAudioItem, "gainDb" | "role" | "ducks">, sec: number): number {
  if (!plan.mix.speechFirst || !isDuckable(item.role) || item.ducks === false || plan.speech.length === 0) return item.gainDb;
  return item.gainDb + plan.mix.duckingDb * duckingEnvelope(plan.speech, plan.mix, sec);
}

/**
 * The level a sound plays at, as a linear multiplier: its gain and any ducking, times its fade
 * (R-38). Linear because a fade reaches silence, which no figure in dB states. The browser sets
 * its gain node to this, and the export's two volume stages multiply to the same number.
 */
export function audioLevelAt(plan: Pick<RenderPlan, "mix" | "speech">, item: Pick<RenderAudioItem, "gainDb" | "role" | "ducks" | "fadeIn" | "fadeOut" | "gate" | "rides">, sec: number): number {
  // A gate is one more share of the level, as a fade is (R-57): whole where the sound is kept, 15 dB down where it is not.
  // A ride, and a tamed dip, is one more again (R-81): what the track's rides add at this moment, on top of its gain and its duck.
  return Math.pow(10, audioGainDbAt(plan, item, sec) / 20) * soundFadeAt(item, sec) * soundGateAt(item, sec) * soundRideAt(item, sec);
}

/** The sound mixed under one moment, each at the gain it plays at and how far through a fade it is (R-12..R-19, R-37). */
export function audioAtSec(plan: RenderPlan, sec: number): Array<RenderAudioItem & { effectiveGainDb: number; fade: number }> {
  return plan.audio
    .filter((clip) => sec >= clip.startSec && sec < clip.endSec)
    .map((clip) => ({ ...clip, effectiveGainDb: audioGainDbAt(plan, clip, sec), fade: soundFadeAt(clip, sec) }));
}
