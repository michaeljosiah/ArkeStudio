import type { ArtifactSidecar } from "./artifact.js";
import type { SoundBoard, SoundBoardCue } from "./score-sound.js";
import {
  AUDIO_TRACK_KINDS, basePictureTrack,
  type AudioRole, type ProductionTimeline, type TimelineClipCommand, type TimelineClipId, type TimelineTrack, type TimelineTrackKind,
} from "./timeline.js";

/*
 * Lay on Cut (design turn 294, step 5; SPEC-036 R-54): a scene's dub is split by Seed Audio 1.5's
 * stem separation into its voices, its effects and its room, and each is laid on a track of its own
 * beside the scene's clips, with the takes' own sound muted and kept (rule 8). From there the Cut's
 * mix is as it is today.
 *
 * The split's prompt names the scene's cues in their own words, as the film's toast dub was split by
 * hand (12 December 2026): asked for the bite, the chewing, the plate, the chair, the footsteps and
 * the room, it returned each as a track of its own, the room's described as room tone. What comes
 * back is sorted into the three lanes by each track's type and description, and a lane with several
 * tracks is mixed into one file per part.
 */

/** What the stem separation reads of a prompt, and how long a recording it splits (fal's schema, read 18 December 2026). */
export const DUB_SPLIT_PROMPT_CHARS = 10_000;
export const DUB_SPLIT_SEC = { min: 2, max: 360 } as const;

export type DubLane = "voices" | "effects" | "room";
export const DUB_LANES: readonly DubLane[] = ["voices", "effects", "room"];

/** One part of a scene's dub as it was filed: the artifact, and the cut's frames it was made against. */
export interface DubSetPart {
  artifactId: string;
  part: number;
  parts: number;
  fromSec: number;
  toSec: number;
  startFrame: number;
  endFrame: number;
}

/**
 * The scene's dub to lay: the newest part filed sets how many parts there are, and each part is the
 * newest filed for it. The parts must follow on from each other on the cut, so two dubs made against
 * different cuts are never laid as one. Null where the scene has no dub.
 */
export function sceneDubSet(artifacts: readonly ArtifactSidecar[], productionId: string, sceneId: string): { parts: DubSetPart[] } | { refusal: string } | null {
  const dubs = artifacts.flatMap(artifact => artifact.retiredAt === undefined && artifact.generation?.source === "dub" &&
    artifact.generation.productionId === productionId && artifact.generation.sceneId === sceneId ? [{ artifact, generation: artifact.generation }] : [])
    .sort((a, b) => b.artifact.created.localeCompare(a.artifact.created));
  if (dubs.length === 0) return null;
  const count = dubs[0]!.generation.parts;
  const parts: DubSetPart[] = [];
  for (let part = 1; part <= count; part++) {
    const found = dubs.find(dub => dub.generation.parts === count && dub.generation.part === part);
    if (found === undefined) return { refusal: `Part ${part} of the dub has not come back yet.` };
    const { fromSec, toSec, startFrame, endFrame } = found.generation;
    parts.push({ artifactId: found.artifact.id, part, parts: count, fromSec, toSec, startFrame, endFrame });
  }
  if (parts.some((part, index) => index > 0 && part.startFrame !== parts[index - 1]!.endFrame)) {
    return { refusal: "The dub's parts were made against different cuts. Dub the scene again." };
  }
  return { parts };
}

/** A cue's words, in the part, for the split to name: a bed with no end sounds to the scene's end, an effect with none at its moment. */
function cueWords(board: SoundBoard, part: { fromSec: number; toSec: number }, lane: "effect" | "room"): string[] {
  const heard = (cue: SoundBoardCue) => {
    if (cue.outside || cue.atSec === undefined || cue.spot.lane !== lane || cue.spot.dip === true) return false;
    const end = cue.endSec ?? (lane === "room" ? board.sec : cue.atSec);
    return cue.atSec < part.toSec - 1e-6 && end >= part.fromSec - 1e-6;
  };
  return [...new Set(board.cues.filter(heard).flatMap(cue => {
    const what = cue.spot.what?.trim().replace(/[.]+$/, "");
    return what === undefined || what === "" ? [] : [what];
  }))];
}

/** The split's prompt for one part of the dub, made by code from the scene's cues (rule 7), as the dub's own prompt is. */
export function dubSplitPrompt(board: SoundBoard, part: { fromSec: number; toSec: number }): string {
  const effects = cueWords(board, part, "effect"), room = cueWords(board, part, "room");
  const head = [
    "Split this recording into separate tracks, and name and describe each one.",
    "Voices: every spoken word, breath and laugh, as one track.",
  ];
  const tail = [
    room.length > 0 ? `Room tone: ${room.join("; ")}.` : "Room tone: the place's steady background sound.",
    "Keep any music as a track of its own.",
  ];
  // The effects are listed last to go: a prompt past what the model reads loses effects, never the voices or the room.
  const budget = DUB_SPLIT_PROMPT_CHARS - [...head, ...tail].join("\n").length - 80;
  const named: string[] = [];
  for (const effect of effects) {
    if ([...named, effect].join("; ").length > budget) break;
    named.push(effect);
  }
  const effectLine = named.length > 0 ? `Sound effects, each as a track of its own: ${named.join("; ")}.` : "Sound effects: every sound that is not a voice, the room or music.";
  return [...head, effectLine, ...tail].join("\n");
}

/** Which lane a track the split returns belongs in, from its type and its description. Music is none of the dub's. */
export function dubStemLane(stem: { type: string; description: string }): DubLane | "music" {
  const type = stem.type.toLowerCase(), said = stem.description.toLowerCase();
  if (/speak|voice|vocal|speech|dialog/.test(type)) return "voices";
  if (/bgm|music/.test(type)) return "music";
  return /room tone|ambien|background|atmospher/.test(said) ? "room" : "effects";
}

/**
 * A split track's file name, which carries what the split said of it: the fal client names each track
 * so, and the Studio reads its lane back from the name, since a landed job keeps files and not words.
 */
export function stemFileName(index: number, type: string, description: string, extension: string): string {
  const slug = (text: string, max: number) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/g, "");
  return `stem-${index + 1}-${slug(type, 20) || "track"}-${slug(description, 80) || "track"}.${extension}`;
}
export function parseStemFileName(name: string): { index: number; type: string; description: string } | null {
  const match = /^stem-(\d+)-([a-z0-9]+)-([a-z0-9-]+)\.[a-z0-9]+$/.exec(name.split(/[\\/]/).pop() ?? "");
  return match === null ? null : { index: Number(match[1]) - 1, type: match[2]!, description: match[3]!.replace(/-/g, " ") };
}

/** One part's lanes, laid at the part's stretch of the cut. */
export interface DubLayPart {
  startFrame: number;
  endFrame: number;
  lanes: Partial<Record<DubLane, { artifactId: ArtifactSidecar["id"]; label: string }>>;
}

/**
 * Where each lane goes. Sound effects have no track kind of their own (an `effect` track holds the
 * picture's procedural effects), so they go on a plain sound track named Effects, and only a track so
 * named is taken for them.
 */
const LANE_TRACK: Record<DubLane, { kind: TimelineTrackKind; id: string; name: string; role: AudioRole }> = {
  voices: { kind: "dialogue", id: "dialogue", name: "Dialogue", role: "dialogue" },
  effects: { kind: "audio", id: "effects", name: "Effects", role: "unspecified" },
  room: { kind: "ambience", id: "ambience", name: "Ambience", role: "ambience" },
};

/** A track of the lane's kind with the stretch free and nothing set on it, or a new one. */
function laneTrackFor(timeline: ProductionTimeline, lane: DubLane, stretch: { startFrame: number; endFrame: number }):
  { trackId: TimelineTrack["id"]; add?: Extract<TimelineClipCommand, { kind: "add-track" }> } {
  const { kind, id, name, role } = LANE_TRACK[lane];
  const free = timeline.tracks.find(track => AUDIO_TRACK_KINDS.has(track.kind) && track.kind === kind && (kind !== "audio" || track.name.startsWith(name)) &&
    !track.muted && track.solo !== true && (track.levelDb ?? 0) === 0 && (track.rides?.length ?? 0) === 0 &&
    !track.clips.some(clip => clip.startFrame < stretch.endFrame && clip.startFrame + clip.durationFrames > stretch.startFrame));
  if (free) return { trackId: free.id };
  let number = 1;
  while (timeline.tracks.some(track => track.id === `tr_${id}-${number}` || track.name === `${name} ${number}`)) number++;
  return { trackId: `tr_${id}-${number}`, add: { kind: "add-track", trackId: `tr_${id}-${number}`, trackKind: kind, name: `${name} ${number}`,
    ...(role === "unspecified" ? {} : { defaultRole: role }) } };
}

/**
 * The dub on the Cut as ordinary edits, so one Undo takes it back (rule 8): each lane on a track of
 * its own (voices on Dialogue, effects on Effects, the room on Ambience), each part at its
 * stretch, and the sound of every picture clip in the scene's stretch muted, not deleted.
 */
export function layDubCommands(timeline: ProductionTimeline, stretch: { startFrame: number; endFrame: number }, parts: readonly DubLayPart[],
  newClipId: () => TimelineClipId): TimelineClipCommand[] {
  const commands: TimelineClipCommand[] = [];
  for (const lane of DUB_LANES) {
    const laid = parts.flatMap(part => part.lanes[lane] === undefined ? [] : [{ part, file: part.lanes[lane]! }]);
    if (laid.length === 0) continue;
    const destination = laneTrackFor(timeline, lane, stretch);
    if (destination.add) commands.push(destination.add);
    for (const { part, file } of laid) {
      commands.push({ kind: "place", trackId: destination.trackId, clip: {
        id: newClipId(), startFrame: part.startFrame, durationFrames: part.endFrame - part.startFrame, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: file.artifactId, label: file.label }, gainDb: 0, role: LANE_TRACK[lane].role,
      } });
    }
  }
  for (const clip of basePictureTrack(timeline)?.clips ?? []) {
    const plays = clip.startFrame < stretch.endFrame && clip.startFrame + clip.durationFrames > stretch.startFrame;
    if (plays && clip.audio !== "mute") commands.push({ kind: "set-clip-audio", clipId: clip.id, audio: "mute" });
  }
  return commands;
}
