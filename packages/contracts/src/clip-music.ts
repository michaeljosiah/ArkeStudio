import { resolveProductionArtifact } from "./artifact-access.js";
import type { ArtifactSidecar } from "./artifact.js";
import type { ProductionBundle } from "./client-state.js";
import { clipRetimed, clipSourceInSec } from "./editor-clip-speed.js";
import { clipSoundFile } from "./render-plan.js";
import {
  AUDIO_TRACK_KINDS,
  framesToSeconds,
  resolvePictureTimeline,
  TimelineOperationRefused,
  type ProductionTimeline,
  type TimelineClip,
  type TimelineClipCommand,
  type TimelineClipId,
  type TimelineTrack,
} from "./timeline.js";

/**
 * Remove music (issue 3564): the clip's own sound is sent to a stem separation and the dialogue
 * that comes back takes its place. Shared by the Cut's menu, which says why the item is off, and
 * the coordinator, which cuts the recording and places what comes back, so the two never disagree
 * about which file is heard or where the dialogue lands.
 */

/** What is sent: the clip's recording, the stretch of its file, and where the dialogue goes after. */
export interface ClipMusicSource {
  track: TimelineTrack;
  clip: TimelineClip;
  /** The take or the file the clip plays, as the dialogue's artifact records it. */
  from: { kind: "take"; takeId: string } | { kind: "artifact"; artifactId: string };
  /** The file, world-relative, and the stretch of it sent. */
  path: string;
  inSec: number;
  durationSec: number;
  /** The dialogue clip's in-point: the clip's own when the whole reach was sent, else none. */
  stemInFrames: number;
}

/**
 * The clip's sound and the stretch of it to separate, or the reason there is none.
 *
 * The whole reach of the clip in its recording is sent when it fits the route: everything its
 * in-point can be trimmed back to and its out-point drawn out to. The dialogue's first second is
 * then the clip's own zero, so it takes the clip's in-point exactly, and a trim or slip of the
 * dialogue later still finds words where the picture has them. A take is tens of seconds, so the
 * reach costs cents. A long file — an hour of interview — would cost its whole length and pass the
 * route's ceiling, so only the clip's own span goes, and the dialogue starts at its own zero.
 */
export function clipMusicSource(production: ProductionBundle, timeline: ProductionTimeline, artifacts: readonly ArtifactSidecar[],
  clipId: TimelineClipId, maxSec: number): ClipMusicSource {
  const track = timeline.tracks.find(candidate => candidate.clips.some(clip => clip.id === clipId));
  const clip = track?.clips.find(candidate => candidate.id === clipId);
  if (!track || !clip) throw new TimelineOperationRefused("That clip is no longer in the Cut");
  if (clip.source.kind === "text") throw new TimelineOperationRefused("Text has no sound");
  if (track.kind !== "picture" && !AUDIO_TRACK_KINDS.has(track.kind)) throw new TimelineOperationRefused("This clip has no sound of its own");
  if (clip.audio === "mute") throw new TimelineOperationRefused("This clip's sound is muted");
  // Its sound is not in the film at another speed (SPEC-037 R-41), and the dialogue has no speed to carry.
  if (clipRetimed(clip)) throw new TimelineOperationRefused("A clip at another speed or backwards plays no sound");
  let source = clip.source;
  if (source.kind === "shot") {
    // The take the Cut plays for the shot now, as Extract audio freezes it.
    const resolved = resolvePictureTimeline(production, { status: "ready", timeline }).entries.find(entry => entry.clipId === clip.id && !entry.hole);
    if (!resolved?.takeId) throw new TimelineOperationRefused("This shot has no take to hear");
    const offsetSec = production.selections[source.shotId]?.trimInSec;
    source = { kind: "take", takeId: resolved.takeId, label: source.label, ...(offsetSec ? { offsetSec } : {}) };
  }
  if (source.kind !== "take" && source.kind !== "artifact") throw new TimelineOperationRefused("This sound is a performance, not a clip's own");
  let measured: { hasAudio: boolean; durationSec?: number } | undefined;
  let from: ClipMusicSource["from"];
  if (source.kind === "artifact") {
    const resolved = resolveProductionArtifact(artifacts, source.artifactId, production.meta.id);
    if (!resolved.ok) throw new TimelineOperationRefused(`${clip.id} cites ${resolved.reason}`);
    measured = resolved.artifact.mediaInfo;
    from = { kind: "artifact", artifactId: source.artifactId };
  } else {
    const takeId = source.takeId;
    const take = production.takes.find(candidate => candidate.id === takeId);
    // A pass segment is measured as its pass, the file it plays.
    const pass = take?.segment ? production.takes.find(candidate => candidate.id === take.segment!.passTakeId) : take;
    measured = pass ? production.takeMediaInfo[pass.id]?.mediaInfo : undefined;
    from = { kind: "take", takeId };
  }
  if (!measured || measured.durationSec === undefined) throw new TimelineOperationRefused("Measure the clip's media first");
  if (!measured.hasAudio) throw new TimelineOperationRefused("This clip has no sound");
  // The file the mix plays for this clip, so what is separated is what is heard.
  const file = clipSoundFile({ source }, production, artifacts);
  if (!file.ok) throw new TimelineOperationRefused(file.reason);
  const frameRate = timeline.frameRate;
  const reachEnd = Math.min(file.sourceOutSec ?? Infinity, measured.durationSec);
  const reach = reachEnd - file.segmentInSec;
  // The MP3 cut can run a few milliseconds past the stretch asked of it, and the queue checks the
  // route's ceiling again on the cut's own length, so a stretch must clear the ceiling by a margin.
  const fits = (seconds: number) => seconds <= maxSec - 0.25;
  if (reach > 0 && fits(reach)) {
    return { track, clip, from, path: file.path, inSec: file.segmentInSec, durationSec: reach, stemInFrames: clip.sourceInFrames };
  }
  const inSec = file.segmentInSec + clipSourceInSec(clip, frameRate);
  const durationSec = Math.min(framesToSeconds(clip.durationFrames, frameRate), reachEnd - inSec);
  if (!(durationSec > 0)) throw new TimelineOperationRefused("This clip plays past the end of its sound");
  if (!fits(durationSec)) throw new TimelineOperationRefused(`Remove music takes up to ${maxSec} s at a time; split this clip first`);
  return { track, clip, from, path: file.path, inSec, durationSec, stemInFrames: 0 };
}

/**
 * The first Dialogue track free over the clip's stretch, or a new one to add. Only a track that
 * plays its clips as they are: a track's level and rides apply to every clip on it (SPEC-038 R-52,
 * R-80), so dialogue laid on one at −60 dB would all but vanish once the picture's sound is muted
 * (codex on PR 3565).
 */
function dialogueTrackFor(timeline: ProductionTimeline, clip: TimelineClip): { trackId: TimelineTrack["id"]; add?: Extract<TimelineClipCommand, { kind: "add-track" }> } {
  const end = clip.startFrame + clip.durationFrames;
  const free = timeline.tracks.find(track => (track.kind === "dialogue" || (AUDIO_TRACK_KINDS.has(track.kind) && track.defaultRole === "dialogue")) &&
    !track.muted && track.solo !== true && (track.levelDb ?? 0) === 0 && (track.rides?.length ?? 0) === 0 &&
    !track.clips.some(other => other.startFrame < end && other.startFrame + other.durationFrames > clip.startFrame));
  if (free) return { trackId: free.id };
  let number = 1;
  while (timeline.tracks.some(track => track.id === `tr_dialogue-${number}` || track.name === `Dialogue ${number}`)) number++;
  return { trackId: `tr_dialogue-${number}`, add: { kind: "add-track", trackId: `tr_dialogue-${number}`, trackKind: "dialogue", name: `Dialogue ${number}`, defaultRole: "dialogue" } };
}

/**
 * The dialogue in the clip's place, as ordinary edits so one Undo takes it back. On a picture
 * track the picture keeps its place and its sound is muted, and the dialogue sits on a Dialogue
 * track under it at its start; on a sound track the dialogue takes the clip's own place, with its
 * level and fades. A gate or a tame was measured from the old file, so neither is carried.
 */
export function removeMusicCommands(timeline: ProductionTimeline, source: Pick<ClipMusicSource, "track" | "clip" | "stemInFrames">,
  artifactId: ArtifactSidecar["id"], label: string, newClipId: TimelineClipId): TimelineClipCommand[] {
  const { track, clip } = source;
  const dialogue: TimelineClip = {
    id: newClipId, startFrame: clip.startFrame, durationFrames: clip.durationFrames, sourceInFrames: source.stemInFrames,
    source: { kind: "artifact", artifactId, label }, gainDb: clip.gainDb ?? 0, role: "dialogue",
    ...(track.kind !== "picture" && clip.soundFade !== undefined ? { soundFade: clip.soundFade } : {}),
  };
  if (track.kind !== "picture") return [{ kind: "delete", clipId: clip.id }, { kind: "place", trackId: track.id, clip: dialogue }];
  const destination = dialogueTrackFor(timeline, clip);
  return [
    ...(destination.add ? [destination.add] : []),
    { kind: "place", trackId: destination.trackId, clip: dialogue },
    { kind: "set-clip-audio", clipId: clip.id, audio: "mute" },
  ];
}
