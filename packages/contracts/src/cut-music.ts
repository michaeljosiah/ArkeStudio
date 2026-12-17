import { z } from "zod";
import type { SceneRecord } from "./scene-flow.js";
import { orderedShots } from "./scene-flow.js";
import { sceneScore } from "./arke-score.js";
import { scoreClock } from "./score-clock.js";
import { basePictureTrack, orderedTrackClips, secondsToFrames, type ProductionTimeline, type TimelineClip,
  type TimelineClipCommand, type TimelineClipId, type TimelineTrackId } from "./timeline.js";
import { soundFadeWindows, type RenderAudioItem } from "./render-plan.js";
import type { ArtifactSidecar } from "./artifact.js";
import type { FrameRate } from "./world.js";

/** The host retains the installation path and the native worker handle. */
export const AceMusicRuntimeStatusSchema = z.object({
  state: z.enum(["idle", "starting", "ready", "external", "stopping", "failed"]),
  configured: z.boolean(),
  port: z.number().int().min(23765).max(23784).optional(),
  detail: z.string().optional(),
}).strict();
export type AceMusicRuntimeStatus = z.infer<typeof AceMusicRuntimeStatusSchema>;

// Keep dialogue, picture prompts and filenames out of the editable music brief.
export function sceneMusicBrief(scene?: SceneRecord): string {
  if (!scene) return "Instrumental film underscore. Sparse felt piano and low strings. Leave room for dialogue. No vocals.";
  const music = scene.score?.sound?.music?.trim();
  if (/^(none|no music|no|silence|silent)[.!]?$/i.test(music ?? "")) return "";
  const tone = scene.inherits?.tone?.trim();
  const score = sceneScore({ scene, beats: [], defaults: undefined, nameOf: () => undefined });
  const arc = score.beats.map(beat => [beat.feel, beat.tempo].filter(Boolean).join(", ")).filter(Boolean);
  const palette = /dread|fear|dark|uneas|tens|ominous/i.test(tone ?? "")
    ? "Low bowed strings and distant felt piano. Build tension slowly and leave the final chord unresolved."
    : "Soft piano and a warm string ensemble. Let a small motif unfold, then fall away gently.";
  return [
    "Instrumental film underscore. No vocals or sound effects.",
    tone && "Mood: " + tone + ".", music || palette,
    arc.length && "Progression: " + arc.join(" into ") + ".",
    score.beats.some(beat => beat.lines.some(line => line.kind === "dialogue")) && "Keep the middle register sparse under speech.",
    scene.score?.sound?.cues?.length && "Leave room for the scene’s sound cues.",
  ].filter(Boolean).join(" ");
}

/** Use the actual shot placements, including trims, before falling back to a scene's planned length. */
export function sceneMusicWindows(scenes: readonly SceneRecord[], timeline: ProductionTimeline) {
  const picture = basePictureTrack(timeline);
  const clips = picture ? orderedTrackClips(picture) : [];
  return scenes.map(scene => {
    const shots = orderedShots(scene);
    const ids = new Set(shots.map(shot => shot.id));
    const placed = clips.filter(clip => clip.source.kind === "shot" && clip.source.sceneNumber === scene.number && ids.has(clip.source.shotId));
    const first = placed[0];
    const end = Math.max(0, ...placed.map(clip => clip.startFrame + clip.durationFrames));
    const planned = scoreClock({ shots, lines: [], sound: scene.score?.sound });
    return { scene, startFrame: first?.startFrame, frames: first ? end - first.startFrame :
      secondsToFrames(planned.cut.at(-1)?.end ?? planned.lengthSec, timeline.frameRate) };
  });
}

export interface ScoreFit {
  startFrame: number;
  durationFrames: number;
  sourceInFrames: number;
  gainDb: number;
  soundFade?: TimelineClip["soundFade"];
}

export function fitSceneMusic(startFrame: number, frames: number, frameRate: FrameRate, sourceFrames: number,
  sourceInFrames: number, gainDb: number): ScoreFit {
  if (![startFrame, frames, sourceFrames, sourceInFrames].every(Number.isSafeInteger) || startFrame < 0 ||
      frames < 1 || frames > frameRate * 120 || sourceFrames < 1 || sourceInFrames < 0 ||
      !Number.isFinite(gainDb) || gainDb < -60 || gainDb > 0) throw new Error("Check the music range and level.");
  const durationFrames = Math.min(frames, sourceFrames);
  const attack = Math.min(Math.round(0.25 * frameRate), Math.floor(durationFrames / 4));
  const release = Math.min(Math.round(1.25 * frameRate), Math.floor(durationFrames / 3));
  return { startFrame, durationFrames, sourceInFrames: Math.min(sourceFrames - durationFrames, sourceInFrames), gainDb,
    ...(release ? { soundFade: { ...(attack ? { inFrames: attack } : {}), outFrames: release } } : {}) };
}

export function auditionMusic(path: string, fit: ScoreFit, rate: FrameRate): RenderAudioItem {
  return { path, role: "music", startSec: fit.startFrame / rate, endSec: (fit.startFrame + fit.durationFrames) / rate,
    sourceInSec: fit.sourceInFrames / rate, gainDb: fit.gainDb, ...soundFadeWindows(fit, rate) };
}

/** Match the audition's level and ducking. Never change another clip or the settings of its track. */
export function placeSceneMusic(timeline: ProductionTimeline, artifact: ArtifactSidecar, fit: ScoreFit,
  clipId: TimelineClipId, label: string): TimelineClipCommand[] {
  const commands: TimelineClipCommand[] = [];
  if (!timeline.library.some(item => item.kind === "artifact" && item.artifactId === artifact.id)) {
    commands.push({ kind: "add-to-library", items: [{ kind: "artifact", artifactId: artifact.id }] });
  }
  // A volume ride can span an empty gap and change the approved mix (SPEC-051 R-28b).
  const overlaps = ({ startFrame, durationFrames }: Pick<ScoreFit, "startFrame" | "durationFrames">) =>
    startFrame < fit.startFrame + fit.durationFrames && startFrame + durationFrames > fit.startFrame;
  let trackId = timeline.tracks.find(track => track.kind === "music" && !track.muted && !track.levelDb && track.ducks !== false &&
    !track.clips.some(overlaps) && !track.rides?.some(overlaps))?.id;
  if (!trackId) {
    let n = 1;
    const id = (): TimelineTrackId => n === 1 ? "tr_music" : `tr_music-${n}`;
    while (timeline.tracks.some(track => track.id === id())) n++;
    trackId = id();
    commands.push({ kind: "add-track", trackId, trackKind: "music", name: n === 1 ? "Music" : "Music " + n });
  }
  commands.push({ kind: "place", trackId, clip: { id: clipId, ...fit, role: "music",
    source: { kind: "artifact", artifactId: artifact.id, label } } });
  return commands;
}
