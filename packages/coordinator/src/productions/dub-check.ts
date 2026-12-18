import { join } from "node:path";
import {
  AGENT_MEDIA_LIMITS, DUB_LANES, judgeEffect, onsetsOf, sceneDubSet, voiceMatches, wordsMatch,
  type AgentMediaInventory, type ArtifactSidecar, type DubCheck, type DubLane, type SoundBoard,
} from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import type { MediaProbe } from "../media/probe.js";
import { onsetCurve, SONG_MAP_PROFILE, stepLevels } from "../media/song-map.js";
import { voicedStretches, SPEECH_STRETCH_PROFILE } from "../media/speech-stretches.js";
import { measureVoicePitch, VOICE_PITCH_RATE } from "../media/voice-pitch.js";
import { toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { dubVoices, sceneBoardFor } from "./scene-dub.js";

/*
 * The checks after a dub (design turn 294, rule 9; SPEC-036 R-55), measured on this machine from the
 * dub's split lanes (R-54) and judged by contracts `score-dub-check.ts`: each line heard where it is
 * timed, in its speaker's register and with its words; each effect on its frame or so many frames
 * off; the room; and a voice or a sharp sound no cue asked for. Nothing is sent anywhere and nothing
 * costs: the words are read by the Studio's own transcriber, and only where it has one.
 */

const KEPT: Record<DubLane, string> = { voices: "dialogue", effects: "effects", room: "room" };
/** Where a line is listened for: a little before its time and after its end, as a dub lands within a few tenths. */
const LINE_LEAD_SEC = 0.2, LINE_TAIL_SEC = 0.3;
/** A run of voice outside every line, at least this long, is a voice no line asked for. */
const UNASKED_VOICE_SEC = 0.4;
/** A room is heard when its lane sounds over this. */
const ROOM_FLOOR_DBFS = -55;

export interface DubCheckDeps {
  tools: AgentMediaTools;
  /** The Studio's own transcriber, when it has one: the words are checked only then. */
  transcribe?: (wav: Uint8Array, signal: AbortSignal) => Promise<string>;
  mediaProbe: MediaProbe | null;
  signal: AbortSignal;
}

/** The lanes split from one dub part, the newest of each. */
export function dubLanesOf(artifacts: readonly ArtifactSidecar[], dubId: string): Partial<Record<DubLane, ArtifactSidecar>> {
  const lanes: Partial<Record<DubLane, ArtifactSidecar>> = {};
  for (const artifact of [...artifacts].sort((a, b) => b.created.localeCompare(a.created))) {
    const generation = artifact.generation;
    if (artifact.retiredAt !== undefined || generation?.source !== "stem" || generation.from.kind !== "artifact" || generation.from.artifactId !== dubId) continue;
    const lane = DUB_LANES.find(candidate => KEPT[candidate] === generation.kept);
    if (lane !== undefined && lanes[lane] === undefined) lanes[lane] = artifact;
  }
  return lanes;
}

/** What a check is of, so the same stems against the same cues are measured once. */
export function dubCheckKey(store: WorldStore, productionId: string, sceneId: string, wordsChecked: boolean): string | null {
  const read = sceneBoardFor(store, productionId, sceneId);
  if (!read.ok) return null;
  const artifacts = store.getBundle().artifacts;
  const set = sceneDubSet(artifacts, productionId, sceneId);
  if (set === null || "refusal" in set) return null;
  const stems = set.parts.map(part => Object.values(dubLanesOf(artifacts, part.artifactId)).map(stem => `${stem.id}:${stem.hash}`).sort());
  if (stems.every(lanes => lanes.length === 0)) return null;
  const { board } = read;
  return JSON.stringify([productionId, sceneId, stems, wordsChecked, board.frameRate, board.endFrame - board.startFrame,
    board.lanes.flatMap(lane => lane.lines.map(line => [line.key, line.speaker, line.text, line.atSec, line.endSec])),
    board.cues.map(cue => [cue.spot.id, cue.spot.lane, cue.spot.dip === true, cue.outside, cue.atSec ?? null, cue.endSec ?? null])]);
}

export interface Decoded { path: string; stream: AgentMediaInventory["streams"][number]; durationSec: number }

async function opened(store: WorldStore, tools: AgentMediaTools, artifact: ArtifactSidecar, signal: AbortSignal): Promise<Decoded> {
  const path = toExtendedLength(join(store.dir, "artifacts", artifact.file));
  const inventory = await tools.probe(path, signal);
  const stream = inventory.streams.find(candidate => candidate.kind === "audio");
  if (stream === undefined) throw new Error(`${artifact.generation?.source === "stem" ? artifact.generation.name : "A dub lane"} has no sound to check`);
  return { path, stream, durationSec: stream.durationSec ?? inventory.durationSec ?? 0 };
}

/**
 * A lane decoded whole, a minute at a time: the media tools decode at most a minute in one read, and
 * a dub part runs to three (codex on PR 3775). Each piece starts on its own whole sample, so the
 * pieces join on the lane's own clock.
 */
export async function decodeLane(tools: AgentMediaTools, file: Decoded, rate: number, signal: AbortSignal): Promise<Float32Array> {
  if (!tools.monoAudio) throw new Error("The Studio's media tools cannot decode sound for the checks");
  const total = Math.ceil(file.durationSec * rate), out = new Float32Array(total);
  const step = AGENT_MEDIA_LIMITS.intervalSeconds;
  for (let from = 0; from < file.durationSec; from += step) {
    const to = Math.min(file.durationSec, from + step);
    const piece = await tools.monoAudio(file.path, file.stream, from, to, rate, signal);
    const at = Math.round(from * rate);
    out.set(piece.subarray(0, Math.max(0, Math.min(piece.length, total - at))), at);
  }
  return out;
}

/**
 * Where a voice actually sounds, as runs of the lane's own 50 ms steps over the level `voicedStretches`
 * finds for it, joined only across a gap shorter than a syllable's. The stretches made for the
 * transcriber are padded and bridge a second of silence, so a line missing between two spoken ones
 * would be heard in them (codex on PR 3775).
 */
function voiceRuns(pcm: Float32Array, rate: number, thresholdDbfs: number | null): Array<{ startSec: number; endSec: number }> {
  if (thresholdDbfs === null) return [];
  const stepSec = SPEECH_STRETCH_PROFILE.stepSec, levels = stepLevels(pcm, rate, stepSec), runs: Array<{ startSec: number; endSec: number }> = [];
  // A lane that is voice from end to end has no quiet to hang a level from: its "quiet" is the voice,
  // and a level 10 dB over it hears nothing (codex on PR 3775). The level is held 6 dB under the lane's
  // loud end, and never under the floor below which an empty track's hiss would count as a voice.
  const sorted = [...levels].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? -120;
  const threshold = Math.max(SPEECH_STRETCH_PROFILE.floorDbfs, Math.min(thresholdDbfs, loud - 6));
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! < threshold) continue;
    const startSec = i * stepSec, endSec = (i + 1) * stepSec, last = runs.at(-1);
    if (last !== undefined && startSec - last.endSec < 0.15) last.endSec = endSec;
    else runs.push({ startSec, endSec });
  }
  return runs;
}

const slice = (pcm: Float32Array, rate: number, fromSec: number, toSec: number) =>
  pcm.subarray(Math.max(0, Math.floor(fromSec * rate)), Math.min(pcm.length, Math.ceil(toSec * rate)));

function levelDbfs(pcm: Float32Array): number {
  if (pcm.length === 0) return -Infinity;
  let sum = 0;
  for (const sample of pcm) sum += sample * sample;
  return 10 * Math.log10(sum / pcm.length + 1e-20);
}

/** The scene's dub checked against its cues, or null where no part of the dub is split yet. */
export async function checkSceneDub(store: WorldStore, productionId: string, sceneId: string, deps: DubCheckDeps): Promise<DubCheck | null> {
  const read = sceneBoardFor(store, productionId, sceneId);
  if (!read.ok) throw new Error(read.refusal);
  const { board } = read;
  const artifacts = store.getBundle().artifacts;
  const set = sceneDubSet(artifacts, productionId, sceneId);
  if (set === null) return null;
  if ("refusal" in set) throw new Error(set.refusal);
  // A dub is checked against the scene it was made for: recut to another length, cues past its end
  // would drop out of the count and "every cue heard" would be said of a dub that never had them
  // (codex on PR 3775). Lay on Cut refuses the same scene for the same reason.
  const then = set.parts.at(-1)!.endFrame - set.parts[0]!.startFrame, now = board.endFrame - board.startFrame;
  if (then !== now) {
    throw new Error(`Scene ${read.scene.number} was ${(then / board.frameRate).toFixed(1)} s when it was dubbed and is ${(now / board.frameRate).toFixed(1)} s now. Dub it again.`);
  }
  const parts = set.parts.map(part => ({ part, lanes: dubLanesOf(artifacts, part.artifactId) }));
  if (parts.every(({ lanes }) => Object.keys(lanes).length === 0)) return null;
  const { signal } = deps;

  // Each speaker's register, from the voice the dub was given for them.
  const speakers = [...new Set(board.lanes.map(lane => lane.speaker))];
  const registers = new Map<string, number>();
  const { voices } = await dubVoices(store, speakers, deps.mediaProbe);
  for (const voice of voices) {
    try {
      const file: Decoded = { path: toExtendedLength(join(store.dir, voice.file)), stream: undefined as never, durationSec: voice.durationSec };
      const inventory = await deps.tools.probe(file.path, signal);
      const stream = inventory.streams.find(candidate => candidate.kind === "audio");
      if (stream === undefined) continue;
      const pitch = await measureVoicePitch(await decodeLane(deps.tools, { ...file, stream }, VOICE_PITCH_RATE, signal), stream.index, undefined, signal);
      if (pitch.medianHz !== null) registers.set(voice.sheetId, pitch.medianHz);
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }

  const check: DubCheck = { lines: [], effects: [], room: [], unasked: [], wordsChecked: deps.transcribe !== undefined };
  const inPart = (sec: number, part: { fromSec: number; toSec: number }, last: boolean) => sec >= part.fromSec - 1e-6 && (sec < part.toSec - 1e-6 || (last && sec <= part.toSec + 1e-6));
  for (const [index, { part, lanes }] of parts.entries()) {
    const last = index === parts.length - 1;
    const lines = board.lanes.flatMap(lane => lane.lines).filter(line => inPart(line.atSec, part, last));
    const effects = board.cues.filter(cue => cue.spot.lane === "effect" && !cue.outside && cue.atSec !== undefined && inPart(cue.atSec, part, last));
    const beds = board.cues.filter(cue => cue.spot.lane === "room" && cue.spot.dip !== true && !cue.outside && cue.atSec !== undefined &&
      cue.atSec < part.toSec - 1e-6 && (cue.endSec ?? board.sec) > part.fromSec + 1e-6);

    // Voices: each line where it is timed, its register and its words; and a voice where no line is.
    if (lanes.voices !== undefined) {
      const file = await opened(store, deps.tools, lanes.voices, signal);
      const rate = SONG_MAP_PROFILE.rate;
      const pcm = await decodeLane(deps.tools, file, rate, signal), low = await decodeLane(deps.tools, file, VOICE_PITCH_RATE, signal);
      const runs = voiceRuns(pcm, rate, voicedStretches(pcm, rate).thresholdDbfs);
      // Each line's window reaches a little either side of it, but never into the lines beside it:
      // where lines abut, a missing one would otherwise be heard in its neighbours' voices.
      const windows = lines.map(line => {
        const before = lines.filter(other => other !== line && other.atSec < line.atSec).reduce((end, other) => Math.max(end, other.endSec), -Infinity);
        const after = lines.filter(other => other !== line && other.atSec > line.atSec).reduce((at, other) => Math.min(at, other.atSec), Infinity);
        const from = Math.max(line.atSec - LINE_LEAD_SEC, Math.min(line.atSec, before)), to = Math.min(line.endSec + LINE_TAIL_SEC, Math.max(line.endSec, after));
        return { line, from: Math.max(0, from - part.fromSec), to: to - part.fromSec };
      });
      for (const { line, from, to } of windows) {
        const voiced = runs.reduce((sum, run) => sum + Math.max(0, Math.min(to, run.endSec) - Math.max(from, run.startSec)), 0);
        const heard = voiced >= Math.min(0.4, (to - from) * 0.4);
        let voice: DubCheck["lines"][number]["voice"] = "unchecked", words: DubCheck["lines"][number]["words"] = "unchecked", said: string | undefined;
        const register = registers.get(line.speaker);
        if (heard && register !== undefined) {
          const pitch = await measureVoicePitch(slice(low, VOICE_PITCH_RATE, from, to), file.stream.index, undefined, signal);
          if (pitch.medianHz !== null) voice = voiceMatches(pitch.medianHz, register) ? "right" : "wrong";
        }
        if (heard && deps.transcribe && deps.tools.speechAudio) {
          try {
            const piece = await deps.tools.speechAudio(file.path, file.stream, from, Math.min(to, file.durationSec), signal);
            const text = await deps.transcribe(piece.bytes, signal);
            const matched = wordsMatch(line.text, text);
            words = matched === null ? "unchecked" : matched ? "right" : "wrong";
            if (words === "wrong") said = text.trim().slice(0, 400);
          } catch (error) {
            if (signal.aborted) throw error;
          }
        }
        check.lines.push({ key: line.key, heard, voice, words, ...(said !== undefined ? { said } : {}) });
      }
      for (const run of runs) {
        const start = run.startSec, end = run.endSec;
        if (end - start < UNASKED_VOICE_SEC) continue;
        if (windows.some(window => start < window.to + 0.3 && end > window.from - 0.3)) continue;
        check.unasked.push({ lane: "voices", atSec: Math.round((part.fromSec + start) * 100) / 100 });
      }
    } else {
      for (const line of lines) check.lines.push({ key: line.key, heard: false, voice: "unchecked", words: "unchecked" });
    }

    // Effects: each on its frame, or so many frames off; and a sound as sharp as theirs where no effect is.
    if (lanes.effects !== undefined) {
      const file = await opened(store, deps.tools, lanes.effects, signal);
      const rate = SONG_MAP_PROFILE.rate;
      // The curve rises as a sound enters its window, half a window before the sound itself: measured
      // on a click, every onset came a frame early without this.
      const lead = SONG_MAP_PROFILE.fftSize / 2 / rate;
      const onsets = onsetsOf(await onsetCurve(await decodeLane(deps.tools, file, rate, signal), signal), SONG_MAP_PROFILE.hop / rate)
        .map(onset => ({ ...onset, sec: onset.sec + lead }));
      const matched: number[] = [];
      for (const cue of effects) {
        const at = cue.atSec! - part.fromSec;
        const judged = judgeEffect(at, onsets, board.frameRate);
        check.effects.push({ spotId: cue.spot.id, heard: judged.heard, offsetFrames: judged.offsetFrames });
        if (judged.sound !== null) matched.push(judged.sound.strength);
      }
      if (matched.length > 0) {
        const bar = Math.min(...matched);
        for (const onset of onsets) {
          if (onset.strength < bar || effects.some(cue => Math.abs(cue.atSec! - part.fromSec - onset.sec) <= 1)) continue;
          check.unasked.push({ lane: "effects", atSec: Math.round((part.fromSec + onset.sec) * 100) / 100 });
        }
      }
    } else {
      for (const cue of effects) check.effects.push({ spotId: cue.spot.id, heard: false, offsetFrames: null });
    }

    // The room: heard where its lane sounds through the bed's stretch of this part.
    if (lanes.room !== undefined && beds.length > 0) {
      const file = await opened(store, deps.tools, lanes.room, signal);
      const pcm = await decodeLane(deps.tools, file, SONG_MAP_PROFILE.rate, signal);
      for (const bed of beds) {
        const from = Math.max(0, bed.atSec! - part.fromSec), to = Math.min(part.toSec, bed.endSec ?? board.sec) - part.fromSec;
        const heard = levelDbfs(slice(pcm, SONG_MAP_PROFILE.rate, from, to)) > ROOM_FLOOR_DBFS;
        check.room.push({ spotId: bed.spot.id, heard });
      }
    } else {
      for (const bed of beds) check.room.push({ spotId: bed.spot.id, heard: false });
    }
  }
  // A bed under several parts is heard where every part carries it.
  const room = new Map<string, boolean>();
  for (const bed of check.room) room.set(bed.spotId, (room.get(bed.spotId) ?? true) && bed.heard);
  check.room = [...room].map(([spotId, heard]) => ({ spotId, heard }));
  check.unasked = check.unasked.slice(0, 40);
  return check;
}

export type { SoundBoard };
