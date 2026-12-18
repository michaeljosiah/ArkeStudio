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

/**
 * One sound of a dub lane moved onto its cue on the Cut (rule 9: "a sound off its cue is moved onto it
 * by moving its piece of the stem"), as ordinary edits, so one Undo takes it back. The lane's clip is
 * split round the sound, the piece moved by `deltaFrames`, and the clip beside it trimmed to make room.
 * Moved back later, the clip before it is lengthened again into its own sound, so a move and its
 * reverse leave the lane as it was. Null where the piece cannot move that far: it would cover a whole
 * clip beside it.
 */
export function moveDubPieceCommands(timeline: ProductionTimeline, clipId: TimelineClipId, piece: { fromFrame: number; toFrame: number },
  deltaFrames: number, newClipId: () => TimelineClipId): TimelineClipCommand[] | null {
  const track = timeline.tracks.find(candidate => candidate.clips.some(clip => clip.id === clipId));
  const clip = track?.clips.find(candidate => candidate.id === clipId);
  if (track === undefined || clip === undefined || deltaFrames === 0) return null;
  const end = clip.startFrame + clip.durationFrames;
  const from = Math.max(clip.startFrame, Math.round(piece.fromFrame)), to = Math.min(end, Math.round(piece.toFrame));
  if (to <= from) return null;
  const commands: TimelineClipCommand[] = [];
  // The lane on this track as it will be once split: each clip's span on the Cut and in its file.
  type Span = { id: TimelineClipId; start: number; end: number; sourceIn: number; source: string };
  const sourceOf = (candidate: typeof clip) => candidate.source.kind === "artifact" ? candidate.source.artifactId : candidate.id;
  const spans: Span[] = track.clips.filter(other => other.id !== clip.id)
    .map(other => ({ id: other.id, start: other.startFrame, end: other.startFrame + other.durationFrames, sourceIn: other.sourceInFrames, source: sourceOf(other) }));
  let pieceId = clip.id;
  if (from > clip.startFrame) {
    const id = newClipId();
    commands.push({ kind: "split", clipId: clip.id, atFrame: from, newClipId: id });
    spans.push({ id: clip.id, start: clip.startFrame, end: from, sourceIn: clip.sourceInFrames, source: sourceOf(clip) });
    pieceId = id;
  }
  if (to < end) {
    const id = newClipId();
    commands.push({ kind: "split", clipId: pieceId, atFrame: to, newClipId: id });
    spans.push({ id, start: to, end, sourceIn: clip.sourceInFrames + (to - clip.startFrame), source: sourceOf(clip) });
  }
  const pieceSourceIn = clip.sourceInFrames + (from - clip.startFrame);
  const before = spans.filter(span => span.end <= from).sort((a, b) => b.end - a.end)[0];
  const after = spans.filter(span => span.start >= to).sort((a, b) => a.start - b.start)[0];
  const newStart = from + deltaFrames, newEnd = to + deltaFrames;
  if (newStart < 0) return null;
  if (deltaFrames < 0 && before !== undefined && before.end > newStart) {
    if (before.start >= newStart) return null;
    commands.push({ kind: "trim", clipId: before.id, edge: "end", deltaFrames: newStart - before.end });
  }
  if (deltaFrames > 0 && after !== undefined && after.start < newEnd) {
    if (after.end <= newEnd) return null;
    commands.push({ kind: "trim", clipId: after.id, edge: "start", deltaFrames: newEnd - after.start });
  }
  commands.push({ kind: "move-to-frame", clipId: pieceId, startFrame: newStart });
  // Moved later, the clip before lengthens back into its own sound, never into the piece's; moved
  // earlier, the clip after does the same at its head. A move and its reverse so leave the lane as it
  // was, whichever way the first one went (codex on PR 3779).
  if (deltaFrames > 0 && before !== undefined && before.source === sourceOf(clip) && before.end < newStart) {
    const room = Math.min(newStart - before.end, pieceSourceIn - (before.sourceIn + (before.end - before.start)));
    if (room > 0) commands.push({ kind: "trim", clipId: before.id, edge: "end", deltaFrames: room });
  }
  if (deltaFrames < 0 && after !== undefined && after.source === sourceOf(clip) && after.start > newEnd) {
    const room = Math.min(after.start - newEnd, after.sourceIn - (pieceSourceIn + (to - from)));
    if (room > 0) commands.push({ kind: "trim", clipId: after.id, edge: "start", deltaFrames: -room });
  }
  return commands;
}

/**
 * The Cut as the scene sounded before its dub (294d's Original): the dub's lanes taken off and the
 * scene's takes playing their own sound again, every other track as it is. Only for watching: it is
 * never written.
 */
export function originalSoundTimeline(timeline: ProductionTimeline, stretch: { startFrame: number; endFrame: number },
  laneIds: ReadonlySet<string>): ProductionTimeline {
  const plays = (clip: { startFrame: number; durationFrames: number }) => clip.startFrame < stretch.endFrame && clip.startFrame + clip.durationFrames > stretch.startFrame;
  const base = basePictureTrack(timeline);
  return {
    ...timeline,
    tracks: timeline.tracks.map(track => ({
      ...track,
      clips: track.clips
        .filter(clip => !(clip.source.kind === "artifact" && laneIds.has(clip.source.artifactId)))
        .map(clip => {
          if (track !== base || !plays(clip) || clip.audio !== "mute") return clip;
          const { audio: _muted, ...own } = clip;
          return own;
        }),
    })),
  };
}

