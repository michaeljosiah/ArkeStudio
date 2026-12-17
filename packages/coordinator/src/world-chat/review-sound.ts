import { AGENT_REVIEW_LIMITS, audioLevelAt, loopSourceSec, type AgentExportReview, type AgentMediaInventory, type AgentMediaSource, type AgentReviewSoundKind,
  type AgentReviewSoundLevels, type RenderAudioItem, type RenderPlan, type WorldBundle } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { withContainedProductionMedia } from "../world/reference-files.js";
import type { InspectionSource } from "./media-inspection.js";

/*
 * A film's sound either side of every join, and over time (#3357, SPEC-041 R-124 to R-126). Chapter 1's joins were checked
 * with a script that measured the mix, the takes' own sound and the room 0.4 s either side of
 * each join, and another that gave a level every quarter second: that is how a room that dropped
 * under "Goodnight, Tunde" and a song that faded out before the table's end were found. Here the
 * mix is read from the film itself, and a film whose own cut the production still holds is also
 * measured apart, kind by kind, from the sources its clips play.
 *
 * Every level is the mean square over both channels of a 16 kHz derivative, in 10 ms blocks, as
 * RMS dBFS. A kind's blocks add the power of each of its clips: right where they do not overlap,
 * and where they do, right for two sounds that are not the same sound (a room laid over a song),
 * which is what a track holds.
 */

type Stream = AgentMediaInventory["streams"][number];
const RATE = 16000, BLOCK_SEC = .01, BLOCK = RATE * BLOCK_SEC;
/** Below this mean square a block is silence: -100 dBFS, under any room a film keeps. */
const SILENT = 1e-10;
/** A room or a song that drops this far at a join, or stops there, is said: the quiet between lines holds within about 3 dB from shot to shot. */
const JOIN_DROP_DB = 6;

/** How many 10 ms blocks a window of this length holds. */
export const blockCount = (seconds: number) => Math.max(1, Math.round(seconds / BLOCK_SEC));

/**
 * Add each block's mean square, over its channels, of samples that start `offset` samples into
 * the window. A sound that covers part of a block adds its share of the block's power, which is
 * what the mix it is part of holds there. `level` scales a block as the mix plays it.
 */
export function addBlockPowers(blocks: Float64Array, samples: Float32Array, channels: 1 | 2, offset: number, level: (block: number) => number = () => 1): void {
  const frames = Math.floor(samples.length / channels);
  let block = -1, sum = 0;
  const flush = () => {
    if (block < 0 || block >= blocks.length) return;
    const gain = level(block);
    blocks[block] = blocks[block]! + sum / BLOCK * gain * gain;
  };
  for (let j = 0; j < frames; j++) {
    const at = Math.floor((offset + j) / BLOCK);
    if (at !== block) { flush(); block = at; sum = 0; }
    let square = 0;
    for (let c = 0; c < channels; c++) { const value = samples[j * channels + c]!; square += value * value; }
    sum += square / channels;
  }
  flush();
}

/** The level over a stretch of the window, in RMS dBFS to a tenth; null for silence or a stretch with no blocks. */
export function levelOver(blocks: Float64Array, fromSec: number, toSec: number): number | null {
  const first = Math.max(0, Math.round(fromSec / BLOCK_SEC)), last = Math.min(blocks.length, Math.round(toSec / BLOCK_SEC));
  if (last <= first) return null;
  let sum = 0;
  for (let b = first; b < last; b++) sum += blocks[b]!;
  const mean = sum / (last - first);
  return mean > SILENT ? Math.round(10 * Math.log10(mean) * 10) / 10 : null;
}

/** The kind a clip's sound is measured as, by the role it plays in the mix. */
export const soundKindOf = (item: Pick<RenderAudioItem, "role">): AgentReviewSoundKind => item.role;

/** The media source a plan's sound file is, named by identity: a file on the shelf, a take's media, or a performance. */
export function soundSourceOf(bundle: Pick<WorldBundle, "artifacts">, productionId: string, path: string): AgentMediaSource | null {
  const artifact = /^artifacts\/([^/]+)$/.exec(path);
  if (artifact) { const found = bundle.artifacts.find(row => row.file === artifact[1]); return found ? { kind: "artifact", id: found.id } : null; }
  const take = /^productions\/([^/]+)\/takes\/([^/]+)\/[^/]+$/.exec(path);
  if (take && take[1] === productionId) return { kind: "production-take", productionId, takeId: take[2]! };
  const performance = /^productions\/([^/]+)\/performances\/([^/]+)\/[^/]+$/.exec(path);
  if (performance && performance[1] === productionId) return { kind: "performance", productionId, performanceId: performance[2]! };
  return null;
}

/** Decode a long window in 60 s pieces, each handed on as it is read. */
export type LongDecode = (path: string, stream: Stream, startSec: number, endSec: number, format: { rate: number; channels: 1 | 2 }, signal: AbortSignal,
  each: (chunk: Float32Array) => void) => Promise<unknown>;

/** The film's own mix, in blocks over the window: read as far as its sound runs, the rest silence. */
export async function mixBlocks(decode: LongDecode, film: { path: string; audio: Stream; startSec: number }, soundingSec: number, lengthSec: number, signal: AbortSignal): Promise<Float64Array> {
  const blocks = new Float64Array(blockCount(lengthSec)), channels: 1 | 2 = film.audio.channels === 1 ? 1 : 2;
  if (soundingSec <= .05) return blocks;
  let offset = 0;
  await decode(film.path, film.audio, film.startSec, film.startSec + soundingSec, { rate: RATE, channels }, signal, chunk => {
    addBlockPowers(blocks, chunk, channels, offset); offset += chunk.length / channels;
  });
  return blocks;
}

/**
 * Each kind of sound the cut holds in the window, in blocks, as it was laid: every clip at its
 * gain and its track's level, through its fades and its gate. Speech's dip is left out, so a drop
 * is the sound's own and never the duck under a line, which a speech-first mix makes at every one.
 * Each source is read once, from its own contained snapshot; a kind any of whose clips could not
 * be read is unread, and has no figures, rather than a level short of a clip.
 *
 * A film whose sound is one channel is measured the way it was folded: an export made before films
 * were mixed in two channels took its first sound's single channel, and its stereo music, folded
 * into it, read 2 dB above the same music measured over two channels.
 */
export async function laidKinds(input: { worldDir: string; bundle: Pick<WorldBundle, "artifacts">; productionId: string; plan: RenderPlan; fromSec: number; toSec: number; filmChannels?: number | undefined },
  tools: Pick<AgentMediaTools, "probe">, decode: LongDecode, resolve: (source: AgentMediaSource) => Promise<InspectionSource>, signal: AbortSignal):
  Promise<{ kinds: Map<AgentReviewSoundKind, Float64Array>; unread: Set<AgentReviewSoundKind> }> {
  const { plan, fromSec, toSec } = input, kinds = new Map<AgentReviewSoundKind, Float64Array>(), unread = new Set<AgentReviewSoundKind>();
  const laid = { mix: { ...plan.mix, speechFirst: false }, speech: [] };
  const items = plan.audio.filter(item => item.endSec > fromSec && item.startSec < toSec), byPath = new Map<string, RenderAudioItem[]>();
  for (const item of items) {
    if (!kinds.has(soundKindOf(item))) kinds.set(soundKindOf(item), new Float64Array(blockCount(toSec - fromSec)));
    byPath.set(item.path, [...byPath.get(item.path) ?? [], item]);
  }
  for (const [path, group] of byPath) {
    signal.throwIfAborted();
    const named = soundSourceOf(input.bundle, input.productionId, path), resolved = named ? await resolve(named).catch(() => null) : null;
    // A source the plan plays that is not the one its identity names now cannot be vouched for.
    if (!resolved || resolved.path !== path) { for (const item of group) unread.add(soundKindOf(item)); continue; }
    await withContainedProductionMedia(input.worldDir, resolved.path, resolved.expectedHash, signal, async snapshot => {
      const inventory = await tools.probe(snapshot.path, signal), stream = inventory.streams.find(candidate => candidate.kind === "audio");
      // A source with no sound adds none: the plan lays its window as silence.
      if (!stream) return;
      /*
       * Where the sound ends: its stream's own length, else the file's. A stream that gave none was
       * read for the whole of its clip's time, the decoder refused the short read, and the whole
       * kind went unread; the export plays such a source and pads its slot with silence (codex on PR 3370).
       */
      const streamEnd = stream.durationSec !== null ? (stream.startTimeSec ?? 0) + stream.durationSec : inventory.durationSec ?? Infinity;
      const channels: 1 | 2 = stream.channels === 1 || input.filmChannels === 1 ? 1 : 2;
      for (const item of group) {
        const spanEnd = Math.min(toSec, item.endSec), blocks = kinds.get(soundKindOf(item))!, level = (block: number) => audioLevelAt(laid, item, fromSec + (block + .5) * BLOCK_SEC);
        // A loop is read a pass at a time from its file's top, as the export reads it (SPEC-038 R-105); any other sound once.
        for (let spanStart = Math.max(fromSec, item.startSec); spanStart < spanEnd;) {
          const into = item.sourceInSec + (spanStart - item.startSec), at = item.loopSec === undefined ? into : loopSourceSec(into, item.loopSec);
          const sourceStart = resolved.startSec + at, sourceEnd = Math.min(streamEnd, sourceStart + (spanEnd - spanStart));
          // Past its source's end a clip is padded with silence, as the export pads it.
          if (sourceEnd - sourceStart > .02) {
            let offset = Math.round((spanStart - fromSec) * RATE);
            await decode(snapshot.path, stream, sourceStart, sourceEnd, { rate: RATE, channels }, signal, chunk => {
              addBlockPowers(blocks, chunk, channels, offset, level); offset += chunk.length / channels;
            });
          }
          if (item.loopSec === undefined) break;
          // The next pass starts where the plan's does, at the top, a whole pass after this one's.
          spanStart += Math.max(.02, item.loopSec - at);
        }
      }
    }).catch(error => { if (signal.aborted) throw error; for (const item of group) unread.add(soundKindOf(item)); });
  }
  for (const kind of unread) kinds.delete(kind);
  return { kinds, unread };
}

/**
 * The review's sound: levels either side of each join, the profile when asked for, and the
 * findings a join gives where the kinds were measured apart: a room or a song that drops at a cut,
 * or stops there.
 */
export function reviewSound(mix: Float64Array, laid: { kinds: Map<AgentReviewSoundKind, Float64Array>; unread: Set<AgentReviewSoundKind> } | null,
  joins: ReadonlyArray<{ shot: number; atSec: number; name: string }>, window: { fromSec: number; toSec: number }, stepSec: number | undefined):
  { sound: NonNullable<AgentExportReview["sound"]>; findings: string[] } {
  const { fromSec, toSec } = window, side = AGENT_REVIEW_LIMITS.joinSideSec, round = (value: number) => Math.round(value * 1000) / 1000;
  const levels = (startSec: number, endSec: number): AgentReviewSoundLevels => {
    const a = Math.max(0, startSec - fromSec), b = Math.min(toSec - fromSec, endSec - fromSec), row: AgentReviewSoundLevels = { mix: levelOver(mix, a, b) };
    for (const [kind, blocks] of laid?.kinds ?? []) row[kind] = levelOver(blocks, a, b);
    return row;
  };
  const findings: string[] = [];
  // Inside the window to the millisecond the receipt keeps: a join on its edge is no join of it.
  const atJoins = joins.filter(join => round(join.atSec) > round(fromSec) && round(join.atSec) < round(toSec)).map(join => {
    const before = levels(join.atSec - side, join.atSec), after = levels(join.atSec, join.atSec + side);
    for (const kind of ["ambience", "music"] as const) {
      const was = before[kind], now = after[kind];
      if (was === undefined || was === null || now !== null && now !== undefined && was - now < JOIN_DROP_DB) continue;
      const what = kind === "ambience" ? "the ambience" : "the music";
      findings.push(now === null || now === undefined ? `${join.name}: ${what} stops at the cut into it, at ${round(join.atSec)} s.`
        : `${join.name}: ${what} drops ${Math.round(was - now)} dB at the cut into it, at ${round(join.atSec)} s (${was} to ${now} dB).`);
    }
    return { shot: join.shot, atSec: round(join.atSec), before, after };
  });
  const sound: NonNullable<AgentExportReview["sound"]> = { from: laid ? "cut" : "mix", unread: [...laid?.unread ?? []].sort(), joins: atJoins };
  if (stepSec !== undefined) {
    // A last step a hair short of the end is no row: to the millisecond the receipt keeps, it would start at the end.
    const count = Math.max(1, Math.ceil((toSec - fromSec) / stepSec - 1e-6));
    sound.levels = { stepSec, rows: Array.from({ length: count }, (_, k) => round(fromSec + k * stepSec)).filter((atSec, k) => k === 0 || atSec < round(toSec))
      .map(atSec => ({ atSec, ...levels(atSec, Math.min(toSec, atSec + stepSec)) })) };
  }
  return { sound, findings };
}

/** The rows a profile of this window at this step holds, and the refusal when there are too many. */
export function levelProfileRefusal(lengthSec: number, stepSec: number): string | null {
  const count = Math.ceil(lengthSec / stepSec - 1e-6), most = AGENT_REVIEW_LIMITS.maxLevelSteps;
  return count <= most ? null : `A level over time holds at most ${most} rows: at ${stepSec} s, name a window of at most ${Math.round(most * stepSec * 1000) / 1000} s, or a longer step.`;
}
