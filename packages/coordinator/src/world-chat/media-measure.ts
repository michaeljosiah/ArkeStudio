import { AGENT_QUALITY_LIMITS, AGENT_REVIEW_LIMITS, AGENT_SCAN_LIMITS, AGENT_SHEET_LIMITS, AGENT_SYNC_LIMITS, AgentClipQualitySchema, AgentExportReviewSchema, AgentSongMapSchema, AgentSyncMeasurementSchema, EFFECT_ANALYSIS_PROFILE, SONG_SECTION_PROFILE,
  basePictureTrack, buildRenderPlan, clipSourceInSec, createEffectPcmAnalyzer, defaultExportPreset, findSongSections, productionExportFingerprint, type AgentClipQuality, type AgentContactSheet, type AgentExportReview, type AgentFrameScan, type AgentMediaInventory, type AgentMediaSource, type AgentMouthSync, type TimelineClip,
  type AgentSongMap, type AgentSyncMeasurement, type ClipQualityArgs, type MeasureSyncArgs, type ReviewExportArgs, type SongMapArgs } from "@arke-studio/contracts";
import { currentJoinVerdict, cutJoins, cutRangeOfFingerprint, orderedTrackClips, type JoinVerdict } from "@arke-studio/contracts";
import { hashContainedProductionMedia, withContainedProductionMedia } from "../world/reference-files.js";
import { matchesExportPictureClock, parseStreamRate, regionGeometry, type AgentMediaTools } from "../media/agent-media-tools.js";
import { cadenceFromSteps, droppedFromSteps, measureCadence, measureDetail } from "../media/clip-quality.js";
import { clockLabel, composeSeamPage, composeSheetPage, findCuts, tileLabel } from "../media/contact-sheet.js";
import { encodePngAsync } from "../references/png-runner.js";
import { IMAGE_MAX_BYTES } from "./image-rendition.js";
import { completedFilmCutScope, readCompletedExports, uniqueCompletedVideoExport } from "../productions/export-receipts.js";
import type { WorldStore } from "../world/store.js";
import { frameMotion, measureMouthSync, measureSoundtrackSync } from "../media/measure-sync.js";
import { SONG_MAP_PROFILE, songBeats, stepLevels, voiceIntervals } from "../media/song-map.js";
import { RetrievalError } from "./retrieval.js";
import type { InspectionSource } from "./media-inspection.js";
import { AGENT_REVIEW_SPEECH_LIMITS, orderedShots, type Shot } from "@arke-studio/contracts";
import { filmTurnsFinding, filmWordFindings, filmWordsAgainstScript, scriptLines, type FilmLine, type ScriptLine } from "../media/film-words.js";
import { castNames, lineOf, type HeardWord } from "../takes/checks.js";
import { laidKinds, levelProfileRefusal, mixBlocks, reviewSound, type LongDecode } from "./review-sound.js";
import { dialogueSyncReader, mouthSyncOnExport } from "./review-dialogue-sync.js";

/*
 * The measurements of epic #3070 that read a second source. The take is already open as a
 * verified snapshot; the reference gets its own, with the same identity checks, so neither path
 * a decoder sees can be replaced while it reads.
 */

/** 16 kHz mono holds a voice's envelope at 10 ms steps with room to spare. */
const MEASURE_RATE = 16000;
type Stream = AgentMediaInventory["streams"][number];

/**
 * Where a sound stream stops inside a window: its own end, when the probe knows it, else the
 * window's. A film's sound can stop before its picture: Seedance's 20.04 s boards carry 19.97 s
 * of it, and a read of the mix to the picture's end was refused as not covering its window, which
 * took the whole review with it (2026-11-27). Past this point the film is silent. The stream's
 * own start counts, so a sound that starts late still reads short and is refused: it cannot be
 * placed, and laying it from the window's start would misplace every lag.
 */
export function soundStopsAt(stream: Stream, startSec: number, endSec: number): number {
  return stream.durationSec === null ? endSec : Math.max(startSec, Math.min(endSec, (stream.startTimeSec ?? 0) + stream.durationSec));
}
/** A silence this long or longer at a film's end, where its sound has stopped and its picture has not, is said. */
const SILENT_TAIL_SEC = .5;

export const SYNC_LIMITATIONS = {
  common: [
    "Signal measurement: correlation over lags between the take and the reference's loudness. A high correlation says they rise and fall together, not that the words are the same.",
    "The lag is resolved to one step (10 ms for sound, 40 ms for a mouth); a lag outside the searched window is not found.",
    "No speech recognition, listening or judgement of the performance was made.",
  ],
  soundtrack: "Assumes the take's own soundtrack carries the sound it was made to; a take whose sound was replaced or muted says nothing here about its picture.",
  mouth: "Head and camera movement inside the box count as mouth movement, and a mouth that leaves the box is not measured: a coarse proxy for lip sync.",
} as const;

export const SONG_LIMITATIONS = [
  "Signal measurement of the decoded sound. Beats are tracked from where notes start, in 10 ms steps; accent strengths compare the onsets of those beats within this window, downbeats and bars are not found, a passage with no steady pulse gets no beats, and where the music is ambiguous the tempo can be read at double or half.",
  "Sections are where the level and low end change, found as the Cut proposes them: boundaries, never names. A verse turning into a chorus at the same level is not found.",
  "Voice is where the named stem is louder than its threshold; other instruments bleeding into the stem count as voice. Without a stem nothing is said about singing.",
  "No listening, word recognition or judgement of the music was made.",
];

/** Decode a window longer than one bounded read in 60 s pieces, joined end to end at exact sample counts. */
export async function decodeLong(pcm: NonNullable<AgentMediaTools["pcmAudio"]>, path: string, stream: Stream, startSec: number, endSec: number,
  format: { rate: number; channels: 1 | 2 }, signal: AbortSignal, each?: (chunk: Float32Array) => void): Promise<Float32Array | null> {
  const total = Math.round((endSec - startSec) * format.rate) * format.channels, out = each ? null : new Float32Array(total);
  let filled = 0;
  for (let at = startSec; filled < total; at += 60) {
    const to = Math.min(endSec, at + 60), chunk = await pcm(path, stream, at, to, format, signal);
    const want = Math.min(total, Math.round((to - startSec) * format.rate) * format.channels) - filled;
    // A piece a sample or two short is padded with silence; one that is long is cut at the window.
    const piece = new Float32Array(want); piece.set(chunk.subarray(0, Math.min(chunk.length, want)));
    if (each) each(piece); else out!.set(piece, filled);
    filled += want;
  }
  return out;
}

/**
 * Beats, sections and voice for a window of a song. Sections are found by the effects analysis
 * the Cut's proposals use, fed the window as 48 kHz stereo; beats and voice read a 16 kHz mono
 * derivative of the song and of the stem.
 */
export async function songMapInSnapshot(worldDir: string, tools: AgentMediaTools, signal: AbortSignal,
  song: { path: string; stream: Stream; startSec: number; endSec: number; viewStartSec: number }, args: SongMapArgs, vocal: InspectionSource | null): Promise<AgentSongMap> {
  const pcm = tools.pcmAudio;
  if (!pcm) throw new RetrievalError("unavailable", "Local song measurement is unavailable on this host.");
  const length = song.endSec - song.startSec, rate = SONG_MAP_PROFILE.rate, view = (at: number) => Math.round((song.viewStartSec + at) * 1000) / 1000;
  const mono = (await decodeLong(pcm, song.path, song.stream, song.startSec, song.endSec, { rate, channels: 1 }, signal))!;
  const { beatsSec, accentStrengths, tempoBpm } = await songBeats(mono, signal);
  const fps = SONG_SECTION_PROFILE.frameRate, frames = Math.floor(length * fps);
  let starts = [0];
  if (frames >= 1) {
    const analyzer = createEffectPcmAnalyzer({ frameRate: fps, startFrame: 0, endFrame: frames });
    await decodeLong(pcm, song.path, song.stream, song.startSec, song.startSec + frames / fps,
      { rate: EFFECT_ANALYSIS_PROFILE.sampleRate, channels: 2 }, signal, chunk => analyzer.push(chunk));
    starts = findSongSections(analyzer.finish(), fps).startsSec.filter(at => at < length);
  }
  let voice: AgentSongMap["vocal"] = null, sung: Array<{ startSec: number; endSec: number }> = [];
  if (vocal && args.vocal) {
    voice = await withContainedProductionMedia(worldDir, vocal.path, vocal.expectedHash, signal, async snapshot => {
      const inventory = await tools.probe(snapshot.path, signal), end = vocal.endSec ?? inventory.durationSec;
      const startSec = vocal.startSec + song.viewStartSec, endSec = startSec + length;
      if (end === null || endSec > end + .05) throw new RetrievalError("bad-argument", "The vocal stem does not cover the song's window.");
      const candidates = inventory.streams.filter(stream => stream.kind === "audio");
      const selected = args.vocal!.streamIndex === undefined ? candidates.length === 1 ? candidates[0] : undefined
        : candidates.find(stream => stream.index === args.vocal!.streamIndex);
      if (!selected) throw new RetrievalError("bad-argument", "Select one explicit audio stream of the vocal stem from inspect_media; ambiguous tracks are never guessed.");
      const found = voiceIntervals((await decodeLong(pcm, snapshot.path, selected, startSec, Math.min(endSec, end), { rate, channels: 1 }, signal))!, rate);
      sung = found.intervals;
      return { source: args.vocal!.source, sourceHash: snapshot.sourceHash, streamIndex: selected.index, thresholdDbfs: found.thresholdDbfs,
        // Never cut short: the limit holds every phrase a 15-minute window can have, and past it the schema refuses rather than a map going quiet.
        intervals: found.intervals.map(span => ({ startSec: view(span.startSec), endSec: view(Math.min(length, span.endSec)) })) };
    });
  }
  const levels = stepLevels(mono, rate, .1);
  const sections = starts.map((at, i) => {
    const endAt = starts[i + 1] ?? length, from = Math.floor(at * 10), to = Math.max(from + 1, Math.floor(endAt * 10));
    let power = 0, count = 0;
    for (let s = from; s < Math.min(to, levels.length); s++) { power += 10 ** (levels[s]! / 10); count++; }
    const overlap = sung.reduce((sum, span) => sum + Math.max(0, Math.min(endAt, span.endSec) - Math.max(at, span.startSec)), 0);
    return { startSec: view(at), endSec: view(endAt), loudnessDbfs: count && power > 0 ? Math.round(10 * Math.log10(power / count) * 10) / 10 : null,
      vocalFraction: voice ? Math.round(Math.min(1, overlap / (endAt - at)) * 1000) / 1000 : null };
  });
  const beats = beatsSec.filter(at => at <= length).map(view);
  return AgentSongMapSchema.parse({ streamIndex: song.stream.index, startSec: view(0), endSec: view(length),
    tempoBpm: beats.length ? tempoBpm : null, beats, accentStrengths: accentStrengths.slice(0, beats.length), sections, vocal: voice });
}

export const QUALITY_LIMITATIONS = [
  "Signal measurement of decoded frames. Cadence reads every frame of the interval at 128 px; detail reads the region at up to 960 px over at most 2 s from the interval's middle.",
  "Sharpness is fine detail (mean absolute Laplacian), not whether the right thing is in focus. Shimmer is how much that detail changes from frame to frame over the detail itself, so fast motion raises it too: compare like with like.",
  "A compared clip is met at one size, the smaller enlarged bicubic as the Cut's export would; clips of different shapes are not compared.",
  "Faces, anatomy, likeness, where a character looks and whether the picture suits the scene were not judged: those need frames looked at, and a person.",
];

export const SHEET_LIMITATIONS = [
  "Still frames only, one from the middle of each shot: no motion, sound or sync between them was reviewed.",
  "Shots are the production's picture clips when its cut is unchanged since this export; otherwise cuts found where the picture jumps, which misses dissolves and slow fades.",
  "Each tile is labelled with its shot number and start time; clip names are in the shot table.",
];
/** `layer` is where the export composes a timeline clip: 0 its base track, higher over it. A shot found in the picture has none. */
type SheetShot = { startSec: number; endSec: number; label: string | null; clipId: string | null; layer?: number };

/**
 * Run `work` over `items` three at a time, results in order. A sheet of a 4-minute film is about
 * 80 decodes; one at a time that was over a minute. Three bounded single-thread decoders at once
 * keep it near twenty seconds without taking the machine.
 *
 * The first failure stops the pool: nothing new starts, the decodes in flight are told to stop
 * through the signal each is given, and every one has finished before the failure goes on. A
 * bare `Promise.all` answered while its siblings still ran, so a refused read left FFmpeg
 * holding the snapshot the caller was about to release.
 */
export async function inParallel<T, R>(items: readonly T[], signal: AbortSignal, work: (item: T, signal: AbortSignal) => Promise<R>, width = 3): Promise<R[]> {
  const results: R[] = [], failures: unknown[] = [], stop = new AbortController(), either = AbortSignal.any([signal, stop.signal]);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
    while (!either.aborted && next < items.length) {
      const index = next++;
      try { results[index] = await work(items[index]!, either); }
      catch (error) { failures.push(error); stop.abort(); }
    }
  }));
  if (failures.length) throw failures[0];
  signal.throwIfAborted();
  return results;
}

type CutClip = TimelineClip & { startSec: number; endSec: number; layer: number };
/**
 * The cut an export was made from, when its production still holds it: its picture clips in time
 * order, its frame rate, and its length as the export's own render plan sets it (sound trimmed to
 * the picture, a base track's remembered end kept as black), null when that plan refuses.
 *
 * Each clip keeps its layer, as the plan composes them: the base track under everything, then the
 * other Picture tracks in their order, each over the last. Sorted by time, a scan once named an
 * insert on an upper track as the base clip that had started under it (codex on PR 3370).
 */
type CutMode = "whole" | "dialogue";
async function matchingExportCut(store: WorldStore, source: AgentMediaSource, mode: CutMode) {
  if (source.kind !== "export") return null;
  const record = uniqueCompletedVideoExport(await readCompletedExports(store), source.exportId), bundle = store.getBundle();
  const production = bundle.productions.find(row => row.meta.id === record?.productionId);
  const delivery = record && completedFilmCutScope(record);
  if (!delivery || (mode === "whole" && delivery.scope.kind !== "production") || !production || production.timeline?.status !== "ready" ||
    productionExportFingerprint(bundle, production) !== delivery.fingerprint) return null;
  return { bundle, production, saved: production.timeline, scope: delivery.scope };
}

export async function exportStillMatchesCut(store: WorldStore, source: AgentMediaSource): Promise<boolean> {
  return (await matchingExportCut(store, source, "dialogue")) !== null;
}

async function exportCut(store: WorldStore, source: AgentMediaSource, mode: CutMode = "whole") {
  const match = await matchingExportCut(store, source, mode);
  if (!match) return null;
  const { bundle, production, saved, scope } = match, timeline = saved.timeline, rate = timeline.frameRate;
  const planned = buildRenderPlan({ production, artifacts: bundle.artifacts, timeline: saved, scope, preset: defaultExportPreset(production.meta) });
  if (scope.kind === "range" && !planned.ok) return null;
  // A muted Picture track puts nothing in the export (render-plan's overlaysFromTimeline): above the base it is left out, and a muted base is black.
  const base = basePictureTrack(timeline), shown = timeline.tracks.filter(track => track.kind === "picture" && !track.muted)
    .sort((a, b) => (a.id === base?.id ? -1 : b.id === base?.id ? 1 : a.order - b.order));
  // A muted base is still layer 0, black under the rest.
  const above = shown[0] !== undefined && shown[0].id === base?.id ? 0 : 1;
  // Keep a leading clip's start before zero when the delivery cuts off its head: its source must advance by those frames too.
  const origin = scope.kind === "range" ? scope.startFrame : 0, end = scope.kind === "range" ? scope.endFrame : Infinity;
  const clips = shown.flatMap((track, index) => track.clips.filter(clip => clip.startFrame < end && clip.startFrame + clip.durationFrames > origin)
    .map(clip => ({ ...clip, startSec: (clip.startFrame - origin) / rate,
    endSec: (Math.min(clip.startFrame + clip.durationFrames, end) - origin) / rate,
    layer: index + above })))
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  // The plan rides along: it is what says which clip plays on which track, and how loud (#3357).
  return { bundle, productionId: production.meta.id, scope, rate, endSec: planned.ok ? planned.plan.totalSec : null, clips, plan: planned.ok ? planned.plan : null };
}

/** The export's own picture clips over a window, when its production still holds the cut it was made from; else null. */
async function timelineShots(store: WorldStore, source: AgentMediaSource, from: number, to: number): Promise<{ productionId: string; shots: Array<SheetShot & { clip: CutClip }> } | null> {
  return shotsOfCut(await exportCut(store, source), from, to);
}

function shotsOfCut(cut: Awaited<ReturnType<typeof exportCut>>, from: number, to: number) {
  const shots = (cut?.clips ?? []).filter(clip => clip.endSec > from && clip.startSec < to)
    .map(clip => ({ startSec: Math.max(from, clip.startSec), endSec: Math.min(to, clip.endSec), label: clip.source.label.slice(0, 160), clipId: clip.id, layer: clip.layer, clip }));
  return cut && shots.length ? { productionId: cut.productionId, shots } : null;
}

/** Cuts found where the picture jumps: small frames ten a second, in 60 s reads three at a time, each read's last frame carried into the next. */
async function pictureShots(tools: AgentMediaTools, film: { path: string; stream: Stream; startSec: number; endSec: number }, from: number, to: number, signal: AbortSignal): Promise<SheetShot[]> {
  const starts: number[] = [];
  for (let at = film.startSec; at < film.endSec - .05; at += 60) starts.push(at);
  const reads = await inParallel(starts, signal, (at, each) => tools.grayFrames!(film.path, film.stream, at, Math.min(film.endSec, at + 60), { fps: 10, edge: 64, fast: true }, each));
  const steps: number[] = [];
  let previous: Uint8Array | null = null;
  for (const read of reads) {
    steps.push(...frameMotion(previous ? [previous, ...read.frames] : read.frames));
    previous = read.frames[read.frames.length - 1] ?? previous;
  }
  const bounds = [from, ...findCuts(steps, 10).map(at => from + at).filter(at => at < to - .2), to];
  return bounds.slice(1).map((end, i) => ({ startSec: bounds[i]!, endSec: end, label: null, clipId: null }));
}

/** A join as its page's table gives it: the number under its pair, its time, its two clips, the key a verdict names it by, and the verdict it has now. */
export interface SheetJoin {
  shot: number; atSec: number; key: string;
  before: { clipId: string; label: string }; after: { clipId: string; label: string };
  verdict: JoinVerdict | null; note?: string;
}

/**
 * The joins an export's window holds and the stretches they divide it into (issue 3451). Which of
 * a film's cuts lies between two made clips is in its timeline, not its picture: a chapter of
 * seventeen boards has some fifty cuts, and the sixteen to be judged are told apart only by the
 * clips either side of them. So the export has to be of the cut as it stands, whole or one
 * stretch of it (issue 3427), whose frames say where in it a join of the cut falls. A film the cut
 * has moved on from shows joins a verdict could not be filed for, and is refused.
 *
 * Each stretch between two joins stands as one shot of the page's table, named for the clip it
 * opens on: that keeps the receipt a page of cuts as every build reads one, with a cut for each
 * shot after the first.
 */
async function exportJoins(store: WorldStore, source: AgentMediaSource, from: number, to: number):
  Promise<{ productionId: string; shots: SheetShot[]; joins: Array<Omit<SheetJoin, "shot" | "atSec">> }> {
  if (source.kind !== "export") throw new RetrievalError("bad-argument", "Joins are read from an export of a production's cut: name one by its id from list_exports.");
  const record = (await readCompletedExports(store)).find(row => row.id === source.exportId), bundle = store.getBundle();
  const production = bundle.productions.find(row => row.meta.id === record?.productionId);
  const stretch = cutRangeOfFingerprint(record?.sourceFingerprint);
  if (!record || record.episodeId || !production || production.timeline?.status !== "ready" ||
    productionExportFingerprint(bundle, production) !== (stretch?.productionFingerprint ?? record.sourceFingerprint)) {
    throw new RetrievalError("bad-argument", "This export is not of the cut as it stands, so its joins cannot be told from its other cuts. Export the cut again, then ask for its joins.");
  }
  const timeline = production.timeline.timeline, rate = timeline.frameRate, firstFrame = stretch?.range.startFrame ?? 0;
  const at = (frame: number) => (frame - firstFrame) / rate;
  const found = cutJoins(production, timeline).map(join => ({ join, atSec: at(join.cutFrame) })).filter(({ atSec }) => atSec > from + 1e-6 && atSec < to - 1e-6);
  if (found.length === 0) throw new RetrievalError("bad-argument", "This window holds no join between two made clips. Ask with seams alone to see its cuts.");
  const base = basePictureTrack(timeline);
  const opening = (base ? orderedTrackClips(base) : []).find(clip => at(clip.startFrame + clip.durationFrames) > from + 1e-6);
  const bounds = [from, ...found.map(entry => entry.atSec), to];
  const shots = bounds.slice(1).map((endSec, i) => {
    const opens = i === 0 ? { label: opening?.source.label ?? found[0]!.join.before.label, clipId: opening?.id ?? found[0]!.join.before.clipId } : found[i - 1]!.join.after;
    return { startSec: bounds[i]!, endSec, label: opens.label.slice(0, 160), clipId: opens.clipId };
  });
  return { productionId: production.meta.id, shots, joins: found.map(({ join }) => {
    const verdict = currentJoinVerdict(production, join);
    return { key: join.key, before: { clipId: join.before.clipId, label: join.before.label }, after: { clipId: join.after.clipId, label: join.after.label },
      verdict: verdict?.verdict ?? null, ...(verdict?.note !== undefined ? { note: verdict.note } : {}) };
  }) };
}

/** How far before and after a found cut's time the film's own frames are read to place it on them. */
const FOUND_CUT_BEFORE_SEC = .3, FOUND_CUT_AFTER_SEC = .1;

/**
 * A cut found in the picture, placed on the film's own frames: the time of the frame it leads into
 * and of the frame before that. It was found ten frames a second, and the resampler's frame for a
 * tenth is the film's last frame up to a twentieth of a second past it, so the new shot's first
 * frame lies a frame or more either side of the time found. Asked for that time, the decoder gave
 * the old shot on both sides of a cut that fell just after it, and the page hid the cut it was
 * made to show (codex on PR 3330). The frames around the time are read small, every one of them,
 * and the cut is the largest step between two: found cuts are half a second apart at least, so
 * no other lies in the read.
 */
async function foundCutFrames(grayFrames: NonNullable<AgentMediaTools["grayFrames"]>, film: { path: string; stream: Stream; startSec: number; endSec: number; viewStartSec: number },
  atSec: number, signal: AbortSignal): Promise<{ beforeSec: number; atSec: number }> {
  const from = film.viewStartSec, low = Math.max(from, atSec - FOUND_CUT_BEFORE_SEC), high = Math.min(from + (film.endSec - film.startSec), atSec + FOUND_CUT_AFTER_SEC);
  const read = await grayFrames(film.path, film.stream, film.startSec + (low - from), film.startSec + (high - from), { fps: null, edge: 64, times: true }, signal);
  const steps = frameMotion(read.frames), times = read.times;
  if (!times || times.length !== read.frames.length || !steps.length) throw new RetrievalError("unavailable", "The film's frames carry no times to place its cuts on.");
  let most = 0;
  for (let i = 1; i < steps.length; i++) if (steps[i]! > steps[most]!) most = i;
  return { beforeSec: low + times[most]!, atSec: low + times[most + 1]! };
}

/**
 * The shots of a window of a film and a sheet of their frames. `film` times are the decoder's;
 * shots are on the source's own clock (its view), as every receipt's times are.
 */
export async function contactSheetInSnapshot(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal,
  film: { path: string; stream: Stream; startSec: number; endSec: number; viewStartSec: number }, source: AgentMediaSource, seams = false, joins = false):
  Promise<{ sheet: Omit<AgentContactSheet, "pages">; pages: Array<{ bytes: Uint8Array; firstShot: number; lastShot: number }>; joins?: SheetJoin[] }> {
  const { tile, grayFrames } = tools;
  if (!tile || !grayFrames) throw new RetrievalError("unavailable", "Local contact sheets are unavailable on this host.");
  const from = film.viewStartSec, to = film.viewStartSec + (film.endSec - film.startSec), decodeAt = (view: number) => film.startSec + (view - film.viewStartSec);
  // Asked for its joins alone, the page's shots are the stretches between them, which follow one another by their making.
  const joined = seams && joins ? await exportJoins(store, source, from, to) : null;
  const timeline = joined ?? await timelineShots(store, source, from, to);
  /*
   * A page of cuts needs shots that follow one another. A cut with a second Picture track lists
   * every clip of every track, and two of those can start together or lie one over the other:
   * that is no run of cuts, and a cut whose two frames were one time was refused by the receipt's
   * own schema once every frame had been decoded (codex on PR 3330). Nor is a cut with a hole
   * between two clips, or after the last: the export fills it with black, and the cut to black
   * and the cut back are both cuts the clip list holds one of (codex on PR 3333). Either way its
   * cuts are found in the picture instead, which is the film as it was composed. Clips meet on
   * the cut's own frames, so one follows the last exactly; the window's ends are the film's
   * length, which is held to a twentieth of a second.
   */
  const follow = (shots: readonly SheetShot[]) => shots.every((shot, i) => Math.abs(shot.startSec - (i === 0 ? from : shots[i - 1]!.endSec)) <= (i === 0 ? .05 : 1e-6)) &&
    Math.abs(shots[shots.length - 1]!.endSec - to) <= .05;
  const fromTimeline = joined ?? (timeline && (!seams || follow(timeline.shots)) ? timeline : null);
  let shots: SheetShot[] = fromTimeline?.shots ?? await pictureShots(tools, film, from, to, signal);
  if (shots.length > AGENT_SHEET_LIMITS.maxShots) throw new RetrievalError("bad-argument", `This window holds ${shots.length} shots, more than a sheet shows (${AGENT_SHEET_LIMITS.maxShots}); name a shorter window.`);
  const round = (value: number) => Math.round(value * 1000) / 1000, { seamsPerPage, maxPages } = AGENT_SHEET_LIMITS;
  // For a page of found cuts: the time of the last frame before each, once the cut is placed on the film's frames.
  let lastBefore: number[] | null = null;
  if (seams) {
    if (shots.length < 2) throw new RetrievalError("bad-argument", "This window is one shot: it has no cut to show.");
    if (shots.length - 1 > seamsPerPage * maxPages) throw new RetrievalError("bad-argument", `This window holds ${shots.length - 1} ${joined ? "joins" : "cuts"}, more than its pages show (${seamsPerPage * maxPages}); name a shorter window.`);
    if (!fromTimeline) {
      const placed = await inParallel(shots.slice(1), signal, (shot, each) => foundCutFrames(grayFrames, film, shot.startSec, each));
      shots = shots.map((shot, i) => ({ ...shot, startSec: i ? placed[i - 1]!.atSec : shot.startSec, endSec: i < placed.length ? placed[i]!.atSec : shot.endSec }));
      lastBefore = placed.map(cut => cut.beforeSec);
    }
  }
  const numbered = shots.map((shot, i) => ({ number: i + 1, startSec: round(shot.startSec), endSec: round(shot.endSec),
    frameSec: round(Math.min(shot.endSec - .001, (shot.startSec + shot.endSec) / 2)), label: shot.label, clipId: shot.clipId }));
  const size = { width: AGENT_SHEET_LIMITS.tileWidth, height: AGENT_SHEET_LIMITS.tileHeight }, pages = [];
  const about = { streamIndex: film.stream.index, startSec: round(from), endSec: round(to), shotsFrom: fromTimeline ? "timeline" as const : "picture" as const,
    productionId: fromTimeline?.productionId ?? null, shots: numbered };
  if (seams) {
    /*
     * The last frame before each cut and the first after it, by the film's own frames. The first
     * frame after is the one at the cut. The last before is one frame earlier for a timeline's
     * cut, which is exact, and the frame a found cut was placed after. A fixed lead would not do:
     * at 24 frames a second, 40 ms before a cut is already past the last frame's own time, and
     * the decoder, asked for a time, gives the next frame at or after it, which is the new
     * shot's (codex on PR 3330).
     */
    const frame = 1 / (parseStreamRate(film.stream.frameRate) ?? 30);
    const cuts = numbered.slice(1).map((shot, i) => ({ shot: shot.number, atSec: shot.startSec,
      beforeSec: round(Math.max(numbered[i]!.startSec, lastBefore ? lastBefore[i]! : shot.startSec - frame)), afterSec: shot.startSec }));
    // Asked for a hair before a frame's time, the decoder's next frame is that frame, whatever rounding did to the time.
    const frameAt = (view: number) => Math.max(film.startSec, decodeAt(view) - .001);
    for (let first = 0; first < cuts.length; first += seamsPerPage) {
      const group = cuts.slice(first, first + seamsPerPage);
      const pairs = await inParallel(group, signal, async (cut, each) => ({ before: await tile(film.path, film.stream, frameAt(cut.beforeSec), size, each),
        after: await tile(film.path, film.stream, frameAt(cut.afterSec), size, each), label: tileLabel(cut.shot, cut.atSec) }));
      pages.push({ bytes: await encodePngAsync(composeSeamPage(pairs), {}, signal), firstShot: group[0]!.shot, lastShot: group[group.length - 1]!.shot });
    }
    return { sheet: { ...about, seams: cuts }, pages,
      ...(joined ? { joins: joined.joins.map((join, i) => ({ shot: cuts[i]!.shot, atSec: cuts[i]!.atSec, ...join })) } : {}) };
  }
  for (let first = 0; first < numbered.length; first += AGENT_SHEET_LIMITS.perPage) {
    const group = numbered.slice(first, first + AGENT_SHEET_LIMITS.perPage);
    const tiles = await inParallel(group, signal, async (shot, each) => ({ rgba: await tile(film.path, film.stream, decodeAt(shot.frameSec), size, each), label: tileLabel(shot.number, shot.startSec) }));
    pages.push({ bytes: await encodePngAsync(composeSheetPage(tiles), {}, signal), firstShot: group[0]!.number, lastShot: group[group.length - 1]!.number });
  }
  return { sheet: about, pages };
}

export const SEAM_LIMITATIONS = [
  "Two still frames a cut, the last before it and the first after it: the movement across a cut, sound and sync were not reviewed.",
  "Shots are the production's picture clips when its cut is unchanged since this export and no two of them overlap; otherwise cuts found where the picture jumps, which misses dissolves and slow fades. A found cut is placed on the film's own frames, at the largest change within a few tenths of a second of where it was found.",
  "Each pair is labelled with the number of the shot the cut leads into and the cut's time; clip names are in the shot table.",
];

export const JOIN_LIMITATIONS = [
  "Two still frames a join, the last before it and the first after it: the movement across a join, sound and sync were not reviewed.",
  "Only the joins are shown: where one made clip ends and another begins on the cut's base Picture track. A cut inside one take, a cut to or from black, a title and a file placed from the shelf are not joins and are not on these pages; a clip laid over a join on an upper track is what its pair shows, and the join's key is of the pair as shown, so a verdict stops counting once that clip is changed or taken away.",
  "The shot table lists the stretches between joins, each named for the clip it opens on. Each pair is labelled with the number of the stretch it leads into and the join's time.",
];

export const SCAN_LIMITATIONS = [
  "Still frames a fixed step apart, each the frame on screen at its time: what happens between two of them, sound and sync were not reviewed.",
  "Each tile is labelled with the shot it is in and its time in hundredths of a second; clip names are in the shot table.",
  "Shots are the production's picture clips when its cut is unchanged since this export; otherwise cuts found where the picture jumps, which misses dissolves and slow fades.",
];

/**
 * The most a page of the sheet can cost a run's encoded pictures: an image is re-encoded until it
 * is at most 3 MB of PNG, which is 4 MB as it is sent. A page of thirty film frames came to 2.5 to
 * 2.8 MB of PNG on chapter 1's cut, so a run's 20 MB holds about five of them, not its 24 images.
 */
const PAGE_BYTES_AT_MOST = 4 * Math.ceil(IMAGE_MAX_BYTES / 3);

/** Why a scan of this long a window at this step does not fit the scan's frames or the run's pictures, or null when it does (SPEC-041 R-123). */
export function scanRoomRefusal(lengthSec: number, stepSec: number, room: { images: number; bytes: number }): string | null {
  const { perPage } = AGENT_SHEET_LIMITS, count = Math.max(1, Math.ceil(lengthSec / stepSec - 1e-6));
  const pagesFit = Math.min(room.images, Math.floor(room.bytes / PAGE_BYTES_AT_MOST)), most = Math.min(AGENT_SCAN_LIMITS.maxFrames, pagesFit * perPage);
  const longest = Math.round(most * stepSec * 1000) / 1000;
  if (count > AGENT_SCAN_LIMITS.maxFrames) return `At ${stepSec} s apart this window holds ${count} frames, more than a scan shows (${AGENT_SCAN_LIMITS.maxFrames}): name a window of at most ${longest} s, or a longer step.`;
  if (count <= most) return null;
  return most === 0 ? "This run's pictures have no room left for a page of a scan."
    : `At ${stepSec} s apart this window takes ${Math.ceil(count / perPage)} pages, and this run's pictures have room for ${pagesFit}: name a window of at most ${longest} s, or a longer step.`;
}

/**
 * A stretch of a film at a fixed step (#3356, SPEC-041 R-122): a tile every `stepSec` from the window's start,
 * each stamped with its shot and its time. Chapter 1's continuity faults were found this way,
 * from tiles made outside the Studio: one frame every 1.5 s across a stretch, or two to four a
 * second round a join. The scan is refused before anything is decoded when it would run past the
 * scan's frames or what the run's pictures have room for, counted both ways, its images and its
 * encoded bytes: a scan cut short, or one refused once its pages were drawn, would leave the
 * stretch unseen after the work was done.
 */
export async function frameScanInSnapshot(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal,
  film: { path: string; stream: Stream; startSec: number; endSec: number; viewStartSec: number }, source: AgentMediaSource, stepSec: number,
  room: { images: number; bytes: number }):
  Promise<{ scan: Omit<AgentFrameScan, "pages">; pages: Array<{ bytes: Uint8Array; firstFrame: number; lastFrame: number }> }> {
  const { tile, grayFrames } = tools;
  if (!tile || !grayFrames) throw new RetrievalError("unavailable", "Local contact sheets are unavailable on this host.");
  const from = film.viewStartSec, to = from + (film.endSec - film.startSec), round = (value: number) => Math.round(value * 1000) / 1000;
  const { perPage } = AGENT_SHEET_LIMITS, count = Math.max(1, Math.ceil((to - from) / stepSec - 1e-6)), tooMany = scanRoomRefusal(to - from, stepSec, room);
  if (tooMany) throw new RetrievalError("bad-argument", tooMany);
  const timeline = await timelineShots(store, source, from, to);
  const shots = timeline?.shots ?? await pictureShots(tools, film, from, to, signal);
  if (shots.length > AGENT_SHEET_LIMITS.maxShots) throw new RetrievalError("bad-argument", `This window holds ${shots.length} shots, more than a scan names (${AGENT_SHEET_LIMITS.maxShots}); name a shorter window.`);
  const numbered = shots.map((shot, i) => ({ number: i + 1, startSec: round(shot.startSec), endSec: round(shot.endSec), label: shot.label, clipId: shot.clipId }));
  // A frame is in the shot the export shows then: of the shots that run at its time, the one on the highest layer, and on one layer the latest to start.
  const shotAt = (atSec: number) => {
    let best = -1;
    for (const [i, shot] of numbered.entries()) {
      if (!(shot.startSec <= atSec + 1e-6 && atSec < shot.endSec - 1e-6)) continue;
      const layer = shots[i]!.layer ?? 0, over = best < 0 ? -Infinity : shots[best]!.layer ?? 0;
      if (layer > over || layer === over && shot.startSec >= numbered[best]!.startSec) best = i;
    }
    return best < 0 ? null : best + 1;
  };
  // A last step a hair short of the end is no frame: to the millisecond the receipt keeps, it would be the end.
  const frames = Array.from({ length: count }, (_, i) => round(from + i * stepSec)).filter(atSec => atSec < round(to)).map((atSec, i) => ({ number: i + 1, atSec, shot: shotAt(atSec) }));
  if (!frames.length) throw new RetrievalError("bad-argument", "This window is too short to scan.");
  /*
   * The frame on screen at each time is the last to start at or before it. Asked for a time, the
   * decoder gives the first frame at or after it, so each tile is asked for its frame's own time,
   * less half a millisecond, read off every frame of the window and the second before it, small.
   * A frame's length taken off by the stream's average rate missed in a variable-rate film, and a
   * window opening between two frames began on the next one: from 2.01 s at 30 fps, the frame of
   * 2.033 s rather than the one on screen since 2 s (codex on PR 3370).
   */
  const sourceStart = film.startSec - film.viewStartSec, readFrom = Math.max(sourceStart, film.startSec - 1), starts: number[] = [];
  for (let at = readFrom; at < film.endSec - 1e-6; at += 60) starts.push(at);
  const times = (await inParallel(starts, signal, (at, each) => grayFrames(film.path, film.stream, at, Math.min(film.endSec, at + 60), { fps: null, edge: 16, times: true }, each)
    .then(read => {
      if (!read.times || read.times.length !== read.frames.length) throw new RetrievalError("unavailable", "The film's frames carry no times to scan it by.");
      return read.times.map(time => at + time);
    }))).flat();
  if (!times.length) throw new RetrievalError("unavailable", "The film has no frames in this window to scan.");
  const frameAt = (view: number) => {
    const at = film.startSec + (view - from);
    let low = 0, high = times.length - 1;
    // The last frame time at or before `at`: the first frame when none starts that early.
    while (low < high) { const middle = (low + high + 1) >> 1; if (times[middle]! <= at + 1e-6) low = middle; else high = middle - 1; }
    return Math.max(0, times[low]! - .0005);
  };
  const size = { width: AGENT_SHEET_LIMITS.tileWidth, height: AGENT_SHEET_LIMITS.tileHeight }, pages = [];
  for (let first = 0; first < frames.length; first += perPage) {
    const group = frames.slice(first, first + perPage);
    const tiles = await inParallel(group, signal, async (frame, each) => ({ rgba: await tile(film.path, film.stream, frameAt(frame.atSec), size, each),
      label: frame.shot === null ? clockLabel(frame.atSec, 2) : tileLabel(frame.shot, frame.atSec, 2) }));
    pages.push({ bytes: await encodePngAsync(composeSheetPage(tiles), {}, signal), firstFrame: group[0]!.number, lastFrame: group[group.length - 1]!.number });
  }
  return { scan: { streamIndex: film.stream.index, startSec: round(from), endSec: round(to), stepSec, shotsFrom: timeline ? "timeline" : "picture",
    productionId: timeline?.productionId ?? null, shots: numbered, frames }, pages };
}

export const REVIEW_LIMITATIONS = [
  "Signal measurements include film length, stream format, EBU R128 loudness and repeated frames per shot.",
  "Shots and their clips come from the production's timeline only when its cut is unchanged since this export; otherwise cuts are found in the picture and no clip's sync can be measured.",
  "A muted clip's sound is compared with the film's whole mix. Where the matching timeline places dialogue, dialogueSync compares the picture soundtrack with the isolated dialogue before master limiting. The offset and correlation measure sound timing. They do not verify words or visible mouth movement.",
  "Lines are set against recognised words: a recogniser can mishear, and how a line is said (its delivery, its accent, whether a name is said right) was not judged. A turn's wait runs from the measured end of one line's last word to the first word of the next line, by another speaker of the same scene; a pause the scene means counts like one it does not.",
  "A named script's lines inside its action are read from its quotes: a quote taken for speech that is not (a text read off a phone) shows as a line not heard, and speech taken for a title as words nobody wrote.",
  "Sound levels are RMS over both channels, 0.4 s either side of a join. A film with no cut record is measured as its one mix, with its joins found in the picture: its dialogue, room and music cannot be told apart in it. A cut's own kinds of sound are measured as laid, from their sources: gain, level, fades and gate, without speech's dip and before the limiter.",
  "Use caption_sheet on a matching export to inspect each subtitle cue at its midpoint. This numeric review leaves caption appearance, colour, faces, likeness, mix balance and meaning to the viewer.",
];

/**
 * A film checked before it is shared: its length against its cut, its streams, its loudness, the
 * shots whose frames repeat, and the muted clips' own sound against the mix. Every clip source is
 * read from its own contained snapshot and its bytes rechecked after it is decoded.
 */
export async function reviewInSnapshot(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal,
  film: { path: string; video: Stream; audio: Stream | null; containerDurationSec: number | null; startSec: number; endSec: number; viewStartSec: number; whole: boolean }, source: AgentMediaSource,
  resolve: (source: AgentMediaSource) => Promise<InspectionSource>, hearing?: FilmHearing, options: { levelStepSec?: number | undefined; mouth?: ReviewExportArgs["mouth"] } = {}): Promise<AgentExportReview> {
  const { grayFrames, monoAudio, loudness } = tools;
  if (!grayFrames || !monoAudio || !loudness) throw new RetrievalError("unavailable", "Local film review is unavailable on this host.");
  const from = film.viewStartSec, length = film.endSec - film.startSec, to = from + length, rate = parseStreamRate(film.video.frameRate);
  // Said before anything is decoded: a profile cut short would leave its window's end unread without saying so.
  const tooMany = options.levelStepSec === undefined ? null : levelProfileRefusal(length, options.levelStepSec);
  if (tooMany) throw new RetrievalError("bad-argument", tooMany);
  const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
  const matched = await exportCut(store, source, "dialogue");
  const dialogue = matched?.plan ? dialogueSyncReader(store.dir, matched.bundle, matched.productionId, matched.plan, matched.rate, from, to, tools, resolve) : null;
  // A framed delivery gains timeline shots only when its dialogue is being compared. Other range reviews still find cuts in the picture.
  const cut = matched?.scope.kind === "range" && !dialogue && !options.mouth ? null : matched, fromTimeline = shotsOfCut(cut, from, to);
  const target = options.mouth && fromTimeline?.shots.filter(shot => shot.clipId === options.mouth!.clipId);
  if (options.mouth && (!cut?.plan || !target || target.length !== 1)) {
    throw new RetrievalError("unavailable", "A mouth comparison needs one visible timeline clip in this window of a uniquely identified, fingerprint-matched export.");
  }
  const targetShot = target?.[0];
  if (targetShot && fromTimeline?.shots.some(other => other !== targetShot && other.layer >= targetShot.layer &&
    other.startSec < targetShot.endSec && other.endSec > targetShot.startSec)) {
    throw new RetrievalError("unavailable", "Another picture clip overlaps the selected shot on the same or a higher layer. Choose a window where the speaker is visible in that clip alone.");
  }
  const shots = fromTimeline?.shots ?? (await pictureShots(tools, { path: film.path, stream: film.video, startSec: film.startSec, endSec: film.endSec }, from, to, signal))
    .map(shot => ({ ...shot, clip: null as CutClip | null }));
  if (shots.length > AGENT_REVIEW_LIMITS.maxShots) throw new RetrievalError("bad-argument", `This window holds ${shots.length} shots, more than a review covers (${AGENT_REVIEW_LIMITS.maxShots}); name a shorter window.`);

  /*
   * Every native frame, small, in 60 s reads three at a time; only the steps between them are
   * kept, each at the decoded time of the frame it leads into. A frame's index over the average
   * rate is no clock in a variable-rate film: 60 fps then 24 averages 42 and puts the frames at
   * the change seconds late, in the wrong shot.
   */
  const starts: number[] = [];
  for (let at = film.startSec; at < film.endSec - .05; at += 60) starts.push(at);
  const reads = await inParallel(starts, signal, (at, each) => grayFrames(film.path, film.video, at, Math.min(film.endSec, at + 60), { fps: null, edge: 48, times: true }, each)
    .then(read => {
      const offset = from + (at - film.startSec), times = read.times;
      if (!times || times.length !== read.frames.length) throw new RetrievalError("unavailable", "The film's frames carry no times to place them in their shots.");
      return { steps: Array.from(frameMotion(read.frames)), times: times.map(time => offset + time), first: read.frames[0], last: read.frames[read.frames.length - 1] };
    }));
  const steps: number[] = [], stepTimes: number[] = [];
  for (const [i, read] of reads.entries()) {
    const before = reads[i - 1]?.last;
    if (before && read.first) { steps.push(...frameMotion([before, read.first])); stepTimes.push(read.times[0]!); }
    steps.push(...read.steps); stepTimes.push(...read.times.slice(1));
  }

  /*
   * The film's own mix, once, for the clips' sync and the room under each shot; each clip's source
   * read from its own snapshot. It is read as far as its sound runs and laid out to the window's
   * length with silence, which is what plays there, so every later sample keeps its time.
   */
  const sounding = film.audio ? soundStopsAt(film.audio, film.startSec, film.endSec) - film.startSec : 0;
  const mix = film.audio ? withSilenceTo(sounding > .05 ? await decodeMono(monoAudio, film.path, film.audio, film.startSec, film.startSec + sounding, signal) : new Float32Array(0),
    Math.round(length * MEASURE_RATE)) : null;
  // A window that opens inside a clip reads the clip's sound from that point in, not from its in-point.
  const syncs = await inParallel(shots, signal, async (shot, each) => mix && cut?.scope.kind === "production" && shot.clip ? clipSync(store, tools, each, resolve, cut, shot.clip, mix,
    shot.startSec - from, shot.endSec - shot.startSec, Math.max(0, shot.startSec - shot.clip.startSec)) : null);
  const dialogues = dialogue && fromTimeline ? await inParallel(shots, signal, async (shot, each) => {
    const endSec = Math.min(shot.endSec, from + sounding);
    return endSec > shot.startSec ? dialogue({ ...shot, endSec }, each)
      : { status: "unavailable" as const, reason: "The export has no audio covering this shot." };
  }) : [];

  const decodeOffsetSec = film.startSec - from;
  let mouthSync: AgentMouthSync | null = null;
  if (options.mouth && targetShot && cut?.plan) {
    mouthSync = matchesExportPictureClock(film.video, film.containerDurationSec, cut.rate, cut.plan.totalSec)
      ? await mouthSyncOnExport(store.dir, cut.bundle, cut.productionId, cut.plan, tools, resolve,
        { path: film.path, video: film.video, decodeOffsetSec },
        { startSec: Math.max(targetShot.startSec, (film.audio?.startTimeSec ?? 0) - decodeOffsetSec, (film.video.startTimeSec ?? 0) - decodeOffsetSec),
          endSec: Math.min(targetShot.endSec, from + sounding, soundStopsAt(film.video, film.startSec, film.endSec) - decodeOffsetSec) }, options.mouth.region, signal)
      : { status: "unavailable", region: options.mouth.region, reason: "The export's measured picture clock does not match the saved cut." };
  }

  const loud = film.audio && sounding > .05 ? await loudness(film.path, film.audio, film.startSec, film.startSec + sounding, signal) : null;
  const findings: string[] = [];
  // A finding is at most 300 characters and a label up to 160; the shot table keeps the whole label.
  const name = (shot: { label: string | null }, number: number) => `Shot ${number}${shot.label ? ` (${shot.label.length > 60 ? `${shot.label.slice(0, 59)}…` : shot.label})` : ""}`;
  const reviewed = shots.map((shot, i) => {
    const inside = steps.filter((_, k) => stepTimes[k]! > shot.startSec + .001 && stepTimes[k]! < shot.endSec - .001);
    const cadence = inside.length >= 4 ? cadenceFromSteps(inside, rate, inside.length + 1) : null;
    if (cadence?.repeatPeriod && rate) findings.push(`${name(shot, i + 1)} repeats a frame about every ${cadence.repeatPeriod}: its motion moves at ${cadence.motionFps} fps in a ${round(rate, 2)} fps film, and will look choppy.`);
    const dropped = inside.length >= 8 ? droppedFromSteps(inside) : { jumps: null, jumpPeriod: null };
    if (dropped.jumpPeriod) findings.push(`${name(shot, i + 1)} steps twice as far about every ${dropped.jumpPeriod} frames, as dropped frames do (a faster take played at this film's rate): look at it for choppy motion.`);
    const sync = syncs[i] ?? null, dialogueSync = dialogues[i];
    const mouth = shot.clipId === options.mouth?.clipId ? mouthSync : null;
    const matchedDialogue = dialogueSync?.status === "measured" && dialogueSync.follows;
    const matchedMouth = mouth?.status === "measured" && mouth.follows;
    if (!matchedDialogue && !matchedMouth && sync?.follows && sync.lagSec !== null && rate && Math.abs(sync.lagSec) > 1 / rate) {
      findings.push(`${name(shot, i + 1)} is ${Math.round(Math.abs(sync.lagSec) * 1000)} ms ${sync.lagSec > 0 ? "late" : "early"} against the mix: start it ${Math.abs(sync.lagSec)} s ${sync.lagSec > 0 ? "later" : "earlier"} in its source.`);
    }
    if (matchedDialogue && rate && Math.abs(dialogueSync.lagSec) > 1 / rate) {
      findings.push(`${name(shot, i + 1)}: the picture soundtrack is ${Math.round(Math.abs(dialogueSync.lagSec) * 1000)} ms ${dialogueSync.lagSec > 0 ? "late" : "early"} against the isolated placed dialogue (correlation ${dialogueSync.correlation}).`);
    }
    if (matchedMouth && Math.abs(mouth.lagSec) >= mouth.stepSec) {
      findings.push(`${name(shot, i + 1)}: motion in the selected mouth region ${mouth.lagSec > 0 ? "trails" : "leads"} the isolated dialogue by ${Math.round(Math.abs(mouth.lagSec) * 1000)} ms (correlation ${mouth.correlation}).`);
    }
    return { number: i + 1, startSec: round(shot.startSec), endSec: round(shot.endSec), label: shot.label, clipId: shot.clipId,
      repeatedFrames: cadence?.repeatedFrames ?? null, repeatPeriod: cadence?.repeatPeriod ?? null, motionFps: cadence?.motionFps ?? null,
      jumpedSteps: dropped.jumps, jumpPeriod: dropped.jumpPeriod, sync, ...(dialogueSync ? { dialogueSync } : {}),
      ...(mouth ? { mouthSync: mouth } : {}) };
  });
  /*
   * The room under each shot: its quiet, the tenth of its tenth-of-a-second levels that is lowest.
   * A bed that stops or a song that reaches its end drops it under the talk, and the ear hears the
   * room go. Held against the film's own middle, so a film mixed quiet throughout says nothing.
   */
  if (mix) {
    // Where there is sound only: past its end a shot has no room to measure, and the silence is said once, below.
    const levels = stepLevels(mix.subarray(0, Math.round(sounding * MEASURE_RATE)), MEASURE_RATE, .1), floors = reviewed.map(shot => {
      if (shot.endSec - shot.startSec < ROOM_SHOT_SEC) return null;
      const own = Array.from(levels.slice(Math.round((shot.startSec - from) * 10), Math.round((shot.endSec - from) * 10))).sort((a, b) => a - b);
      return own.length ? own[Math.floor(own.length / 10)]! : null;
    });
    const known = floors.filter((floor): floor is number => floor !== null).sort((a, b) => a - b), middle = known.length >= 3 ? known[known.length >> 1]! : null;
    for (const [i, floor] of floors.entries()) {
      if (middle === null || floor === null || middle - floor < ROOM_DROP_DB) continue;
      findings.push(`${name(shots[i]!, i + 1)}: the room drops ${Math.round(middle - floor)} dB under it against the rest of the film, as a bed or a song that stops does.`);
    }
  }
  /*
   * The sound either side of every join, and over time when asked (#3357, SPEC-041 R-124, R-125):
   * the film's own mix, and, where the production still holds the cut this export was made from,
   * each kind of sound apart as it was laid. A film with no cut record holds one mixed sound, and
   * only its mix is measured (R-126): its dialogue, room and music cannot be told apart in it.
   */
  let sound: AgentExportReview["sound"];
  const joins = reviewed.slice(1).filter(shot => shot.startSec > round(from) && shot.startSec < round(to)).map(shot => ({ shot: shot.number, atSec: shot.startSec, name: name(shot, shot.number) }));
  // A window of one shot with no profile asked for has nothing to measure here, and its receipt stays the review it was.
  if (film.audio && tools.pcmAudio && (joins.length || options.levelStepSec !== undefined)) {
    const pcm = tools.pcmAudio, decode: LongDecode = (path, stream, startSec, endSec, format, readSignal, each) => decodeLong(pcm, path, stream, startSec, endSec, format, readSignal, each);
    const mixed = await mixBlocks(decode, { path: film.path, audio: film.audio, startSec: film.startSec }, sounding, length, signal);
    const laid = cut?.plan ? await laidKinds({ worldDir: store.dir, bundle: store.getBundle(), productionId: cut.productionId, plan: cut.plan, fromSec: from, toSec: to,
      filmChannels: film.audio.channels }, tools, decode, resolve, signal) : null;
    const measured = reviewSound(mixed, laid, joins, { fromSec: from, toSec: to }, options.levelStepSec);
    sound = measured.sound; findings.push(...measured.findings);
  }
  // The film's words against the lines it is held to, when it has lines and this host can hear.
  const held = hearing ? filmLines(store, fromTimeline?.productionId ?? null, shots, hearing.script) : null;
  let speech: AgentExportReview["speech"];
  if (held?.over) findings.unshift(`The scene holds ${held.over} spoken lines, more than a review sets beside a film (${AGENT_REVIEW_SPEECH_LIMITS.maxLines}), so its lines were not checked.`);
  else if (held && hearing && film.audio) {
    const heard = await hearing.hear(signal);
    if (heard === null) findings.unshift("The film's words could not be read on this host, so its lines were not checked.");
    else {
      const whole = heard.readSec >= length - .5;
      // Only the lines the read reached: a line of a shot past it was not listened for, so it is not "not heard".
      const lines = whole || held.from === "script" ? held.lines : held.lines.filter(line => line.shot !== null && reviewed[line.shot - 1]!.startSec < from + heard.readSec);
      const words = lines.length ? filmWordsAgainstScript(lines, heard.words, castNames(store.getBundle().sheets)) : null;
      if (words === null) findings.unshift("The film and its lines are too long to set side by side in one read; name a shorter window.");
      else {
        /*
         * A script is the whole scene, in the film's order. Only a film read from its first second
         * to its last was listened to for all of it: there, a line not heard is a line the film
         * does not have. A window, or a read that stopped at five minutes, covers part of the
         * scene, and which part is known only by what was heard: the lines from the first one
         * heard to the last. A window on the second half of a film reported every line of the
         * first half as not heard (codex on PR 3333).
         */
        const all = held.from === "cut" || film.whole && whole;
        const first = all ? 0 : words.lines.findIndex(line => line.said !== "not-heard"), end = all ? words.lines.length : words.lines.reduce((last, line, i) => (line.said === "not-heard" ? last : i + 1), 0);
        const keptLines = first < 0 ? [] : words.lines.slice(first, end), numbers = new Set(keptLines.map(line => line.number));
        const kept = { lines: keptLines, unwritten: words.unwritten, misplaced: words.misplaced.filter(moved => numbers.has(moved.number)) };
        /*
         * Which shot is on screen at a time, to find a line under the wrong one. A cut with a
         * second Picture track holds two clips at one time, and which of them the film shows is
         * the render's to say, not this list's: a line spoken by an insert laid over the base read
         * as under the base (codex on PR 3333). Such a cut's lines are heard and not placed.
         */
        const layered = reviewed.some((shot, i) => i > 0 && shot.startSec < reviewed[i - 1]!.endSec - 1e-6);
        const shotAt = held.from === "cut" && !layered ? (seconds: number) => { const at = reviewed.findIndex(shot => seconds >= shot.startSec && seconds < shot.endSec); return at < 0 ? null : at + 1; } : undefined;
        const said = filmWordFindings(lines, kept, shotAt);
        // Turns (issue 3451): the waits between a line and its reply, which no take's check hears. After the lines' own findings, which say what was not heard at all.
        const turns = filmTurnsFinding(lines, kept.lines);
        if (turns) said.push(turns);
        if (keptLines.length === 0) said.push("None of the scene's lines is heard in this part of the film.");
        if (!whole) said.push(`Words were read for the first ${Math.round(heard.readSec)} s of this window; name a later window for the rest.`);
        findings.unshift(...said);
        if (kept.lines.length) speech = { linesFrom: held.from, lines: kept.lines.map(line => ({ number: line.number, shot: line.shot, said: line.said, startSec: line.startSec === null ? null : round(line.startSec) })),
          unwritten: kept.unwritten.length, misplaced: kept.misplaced.length, readSec: round(Math.min(length, heard.readSec)) };
      }
    }
  }
  const expectedSec = film.whole && cut && cut.endSec !== null ? round(cut.endSec) : null, differenceSec = expectedSec === null ? null : round(length - expectedSec);
  if (differenceSec !== null && rate && Math.abs(differenceSec) > 1 / rate) findings.unshift(`The film runs ${round(length, 2)} s and its cut ${expectedSec} s: ${Math.abs(differenceSec)} s ${differenceSec > 0 ? "longer" : "shorter"}.`);
  if (!film.audio) findings.unshift("The film has no sound.");
  else {
    const silentSec = round(length - sounding, 2);
    if (silentSec >= SILENT_TAIL_SEC) findings.unshift(`The sound stops at ${round(from + sounding, 2)} s, ${silentSec} s before the picture: the rest is silent.`);
    if (film.audio.sampleRate && film.audio.sampleRate < 44100) findings.unshift(`The sound is at ${film.audio.sampleRate} Hz, under the 44.1 kHz a release needs.`);
    if (film.audio.channels === 1) findings.unshift("The sound is mono.");
  }
  if (loud?.truePeakDbtp !== null && loud?.truePeakDbtp !== undefined && loud.truePeakDbtp > AGENT_REVIEW_LIMITS.truePeakCeilingDbtp) {
    findings.push(`The true peak is ${loud.truePeakDbtp} dBTP, over ${AGENT_REVIEW_LIMITS.truePeakCeilingDbtp} dBTP: it can clip once the film is encoded for delivery.`);
  }
  const unfollowed = reviewed.filter(shot => shot.sync && !shot.sync.follows && shot.sync.correlation !== null).length;
  if (unfollowed) findings.push(`${unfollowed} muted clip${unfollowed === 1 ? "'s" : "s'"} own sound does not follow the mix: expected for a clip not meant to be heard, a fault for a sung or spoken one.`);
  const shown = findings.slice(0, AGENT_REVIEW_LIMITS.maxFindings - 1);
  if (findings.length > shown.length) shown.push(`And ${findings.length - shown.length} more of the same kinds; the shot table has them all.`);
  return AgentExportReviewSchema.parse({ startSec: round(from), endSec: round(to), shotsFrom: fromTimeline ? "timeline" : "picture", productionId: fromTimeline?.productionId ?? null,
    length: { durationSec: round(length), expectedSec, differenceSec },
    format: { videoStreamIndex: film.video.index, width: film.video.width!, height: film.video.height!, frameRate: rate && round(rate, 3), videoCodec: film.video.codec,
      audioStreamIndex: film.audio?.index ?? null, sampleRate: film.audio?.sampleRate ?? null, channels: film.audio?.channels ?? null, audioCodec: film.audio?.codec ?? null },
    loudness: loud, shots: reviewed, findings: shown, ...(speech ? { speech } : {}), ...(sound ? { sound } : {}) });
}

/** A shot shorter than this has too little quiet between its words to say what its room is. */
const ROOM_SHOT_SEC = 2;
/** The room under a shot this far below the film's middle has dropped: a bed that stopped, a song that ended. */
const ROOM_DROP_DB = 9;

/**
 * How a review hears its film: the words of the window on the window's own clock, as far as
 * they were read, or null where this host cannot hear; and the scene whose script a film with no
 * cut behind it is held to.
 */
export interface FilmHearing {
  hear: (signal: AbortSignal) => Promise<{ words: HeardWord[]; readSec: number } | null>;
  script?: { productionId: string; sceneId: string } | undefined;
}

/**
 * The lines a film is held to. A scene named in the call gives its script's spoken lines in the
 * script's order: that is a cut made outside the Studio, which has no shots of the production's
 * to say whose line is whose. Otherwise the cut's own story shots give theirs, each with the
 * shot it belongs to, so a line can be found under the wrong one. Null when there are none.
 */
function filmLines(store: WorldStore, productionId: string | null, shots: ReadonlyArray<{ clip: CutClip | null }>, script: FilmHearing["script"]): { from: "cut" | "script"; lines: FilmLine[]; over?: number } | null {
  const bundle = store.getBundle(), most = AGENT_REVIEW_SPEECH_LIMITS.maxLines;
  if (script) {
    const scene = bundle.productions.find(row => row.meta.id === script.productionId)?.scenes.find(row => row.id === script.sceneId);
    if (!scene) throw new RetrievalError("bad-argument", "That scene is not in this world: name the production and the scene whose script the film is held to.");
    /*
     * A script written as prose keeps speech inside its action blocks (`Ife: "Good evening." Her
     * eyes go over him once.`), so its lines are its dialogue blocks and the lines its action
     * quotes, in its order (issue 3355). The scene's shots stood in for those before they were
     * read: a film scene's 46 dialogue blocks against its shots' 60, and a cut held to the 46 read
     * four lines the reader had heard word for word, "Good evening." among them, as "not heard"
     * (2026-11-27). They still do for a script whose action quotes no line, as prose that reports
     * speech without quoting it does: where its shots say more lines than its dialogue, they are
     * the scene's lines. A script that quotes its lines is the film's record of them, as the call
     * that names it asks, and a shot split in two does not outnumber it.
     */
    const blocks = scene.script?.blocks ?? [], written = scriptLines(blocks, bundle.sheets);
    const quotesAction = written.length > blocks.filter(block => block.kind === "dialogue" && block.text.trim()).length;
    let planned: ScriptLine[] = [];
    try { if (!quotesAction) planned = orderedShots(scene).flatMap(shot => { const line = lineOf(shot); return line?.trim() ? [{ text: line, speaker: shot.audio?.speaker ?? null }] : []; }); } catch { /* a scene whose flow will not order has its script alone */ }
    const spoken = planned.length > written.length ? planned : written;
    // More lines than a review sets beside a film. Cut short at the limit, the lines past it were read as words nobody wrote (codex on PR 3333).
    if (spoken.length > most) return { from: "script", lines: [], over: spoken.length };
    const lines = spoken.map((line, i) => ({ number: i + 1, shot: null, text: line.text, speaker: line.speaker, scene: scene.id }));
    return lines.length ? { from: "script", lines } : null;
  }
  const production = bundle.productions.find(row => row.meta.id === productionId);
  if (!production) return null;
  const story = new Map<string, Shot>(), sceneOf = new Map<string, string>();
  for (const scene of production.scenes) {
    try { for (const shot of orderedShots(scene)) { story.set(shot.id, shot); sceneOf.set(shot.id, scene.id); } } catch { /* a scene whose flow will not order has no shots to take lines from */ }
  }
  const lines: FilmLine[] = [], said = new Map<string, FilmLine>();
  for (const [i, entry] of shots.entries()) {
    const source = entry.clip?.source, covered = source?.kind === "take" ? production.takes.find(take => take.id === source.takeId)?.coversShots : undefined;
    const shot = story.get(source?.kind === "shot" ? source.shotId : covered?.length === 1 ? covered[0]! : "");
    const line = shot ? lineOf(shot) : null;
    if (!shot || !line) continue;
    // A story shot split round an insert is two clips of the cut and says its line once: the later clip is another of the line's own shots.
    const before = said.get(shot.id);
    if (before) { before.shots = [...(before.shots ?? [before.shot!]), i + 1]; continue; }
    if (lines.length >= most) continue;
    const held: FilmLine = { number: lines.length + 1, shot: i + 1, text: line, speaker: shot.audio?.speaker ?? null, scene: sceneOf.get(shot.id)! };
    lines.push(held); said.set(shot.id, held);
  }
  return lines.length ? { from: "cut", lines } : null;
}

/** Samples laid out to `length` with silence after them; as they are when they already reach it. */
function withSilenceTo(samples: Float32Array, length: number) {
  if (samples.length >= length) return samples;
  const out = new Float32Array(length); out.set(samples); return out;
}

/** A long window of mono sound, read in 60 s pieces. */
async function decodeMono(monoAudio: NonNullable<AgentMediaTools["monoAudio"]>, path: string, stream: Stream, startSec: number, endSec: number, signal: AbortSignal) {
  const pieces: Float32Array[] = [];
  for (let at = startSec; at < endSec - .01; at += 60) pieces.push(await monoAudio(path, stream, at, Math.min(endSec, at + 60), 16000, signal));
  const out = new Float32Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0; for (const piece of pieces) { out.set(piece, at); at += piece.length; }
  return out;
}

/** One muted clip's own sound against the film's mix over the clip's time; null for a clip whose source has no sound to read here. */
async function clipSync(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal, resolve: (source: AgentMediaSource) => Promise<InspectionSource>,
  cut: { productionId: string; rate: number }, clip: CutClip, mix: Float32Array, atSec: number, lengthSec: number, headSec: number) {
  if (clip.audio !== "mute" || clip.speed !== undefined && clip.speed !== 1 || clip.reverse) return null;
  // A clip placed as a shot plays whichever take is accepted at render; only a named take or artifact is a fixed source to read.
  const named: AgentMediaSource | null = clip.source.kind === "artifact" ? { kind: "artifact", id: clip.source.artifactId }
    : clip.source.kind === "take" ? { kind: "production-take", productionId: cut.productionId, takeId: clip.source.takeId } : null;
  if (!named) return null;
  const rate = cut.rate, resolved = await resolve(named).catch(() => null);
  if (!resolved) return null;
  const length = Math.min(lengthSec, 60);
  return withContainedProductionMedia(store.dir, resolved.path, resolved.expectedHash, signal, async snapshot => {
    const inventory = await tools.probe(snapshot.path, signal), sound = inventory.streams.find(stream => stream.kind === "audio");
    const frozenOffset = clip.source.kind === "take" ? clip.source.offsetSec ?? 0 : 0;
    const sourceIn = resolved.startSec + frozenOffset + clipSourceInSec(clip, rate) + headSec, end = resolved.endSec ?? inventory.durationSec;
    if (!sound || end === null || sourceIn + length > end + .05) return null;
    const own = await tools.monoAudio!(snapshot.path, sound, sourceIn, Math.min(end, sourceIn + length), 16000, signal);
    const from = Math.round(atSec * 16000), slice = mix.subarray(from, from + own.length);
    const measured = measureSoundtrackSync(own, slice, 16000, AGENT_SYNC_LIMITS.defaultMaxLagSec);
    await hashContainedProductionMedia(store.dir, resolved.path, resolved.expectedHash, signal);
    return { source: named, sourceHash: snapshot.sourceHash, lagSec: measured.lagSec, correlation: measured.correlation, follows: measured.follows };
  });
}

/** From nought there is no percentage: null says so, where 0 would read as no change (a still picture against one that flickers). */
export const percentChange = (from: number, to: number) => from > 0 ? Math.round((to / from - 1) * 1000) / 10 : null;

/**
 * Cadence over the whole interval and detail over its middle, of one clip or of two met at one
 * size. The compared clip is a second contained snapshot, rechecked like the first.
 */
export async function qualityInSnapshot(worldDir: string, tools: AgentMediaTools, signal: AbortSignal,
  clip: { path: string; stream: Stream; startSec: number; endSec: number }, args: ClipQualityArgs, compareSource: InspectionSource | null): Promise<AgentClipQuality> {
  const grayFrames = tools.grayFrames;
  if (!grayFrames) throw new RetrievalError("unavailable", "Local clip measurement is unavailable on this host.");
  const limits = AGENT_QUALITY_LIMITS, length = clip.endSec - clip.startSec, detailLength = Math.min(limits.detailSeconds, length);
  const measure = async (path: string, stream: Stream, startSec: number, viewStartSec: number, size?: { width: number; height: number }) => {
    const all = await grayFrames(path, stream, startSec, startSec + length, { fps: null, edge: limits.cadenceEdge }, signal);
    const from = startSec + (length - detailLength) / 2;
    const middle = await grayFrames(path, stream, from, from + detailLength, { fps: null, edge: limits.detailEdge, times: true, region: args.region, ...(size ? { size } : {}) }, signal);
    if (middle.frames.length < 2) throw new RetrievalError("unavailable", "The interval holds too few frames to measure detail.");
    if (!middle.times || middle.times.length !== middle.frames.length) throw new RetrievalError("unavailable", "The detail frames carry no decoded presentation times.");
    return { streamIndex: stream.index, cadence: measureCadence(all.frames, parseStreamRate(stream.frameRate)),
      detail: measureDetail(middle.frames, middle.width, middle.height, { viewStartSec: viewStartSec + (length - detailLength) / 2, times: middle.times }) };
  };
  if (!compareSource || !args.compare) return AgentClipQualitySchema.parse({ ...await measure(clip.path, clip.stream, clip.startSec, args.range.startSec), ...(args.region ? { region: args.region } : {}), compare: null });
  const compare = args.compare;
  return withContainedProductionMedia(worldDir, compareSource.path, compareSource.expectedHash, signal, async snapshot => {
    const inventory = await tools.probe(snapshot.path, signal), end = compareSource.endSec ?? inventory.durationSec;
    const range = compare.range ?? args.range, startSec = compareSource.startSec + range.startSec;
    if (end === null || startSec + length > end + .000001) throw new RetrievalError("bad-argument", "The compared interval runs past the end of the compared clip.");
    const candidates = inventory.streams.filter(stream => stream.kind === "video");
    const selected = compare.streamIndex === undefined ? candidates.length === 1 ? candidates[0] : undefined : candidates.find(stream => stream.index === compare.streamIndex);
    if (!selected?.width || !selected.height) throw new RetrievalError("bad-argument", "Select one explicit video stream of the compared clip from inspect_media; ambiguous tracks are never guessed.");
    // The pictures' shapes, not the crops': one region rounds to even pixels differently at two sizes.
    const shapeA = clip.stream.width! / clip.stream.height!, shapeB = selected.width / selected.height;
    if (Math.abs(shapeA - shapeB) > .02 * shapeA) throw new RetrievalError("bad-argument", "Two clips of different shapes are not compared detail for detail.");
    const a = regionGeometry(clip.stream.width!, clip.stream.height!, args.region, 4096), b = regionGeometry(selected.width, selected.height, args.region, 4096);
    // The larger of the two, its longer side at most the detail edge: the smaller is enlarged to meet it.
    const larger = a.cropWidth * a.cropHeight >= b.cropWidth * b.cropHeight ? a : b, scale = Math.min(1, limits.detailEdge / Math.max(larger.cropWidth, larger.cropHeight));
    const even = (value: number) => Math.max(8, 2 * Math.round(value / 2)), size = { width: even(larger.cropWidth * scale), height: even(larger.cropHeight * scale) };
    const first = await measure(clip.path, clip.stream, clip.startSec, args.range.startSec, size), second = await measure(snapshot.path, selected, startSec, range.startSec, size);
    return AgentClipQualitySchema.parse({ ...first, ...(args.region ? { region: args.region } : {}),
      compare: { ...second, source: compare.source, sourceHash: snapshot.sourceHash, range,
        sharpnessChangePct: percentChange(first.detail.sharpness, second.detail.sharpness), shimmerChangePct: percentChange(first.detail.shimmer, second.detail.shimmer) } });
  });
}

export async function measureSyncInSnapshot(worldDir: string, tools: AgentMediaTools, signal: AbortSignal,
  take: { path: string; stream: Stream; startSec: number; endSec: number }, args: MeasureSyncArgs, reference: InspectionSource): Promise<AgentSyncMeasurement> {
  const monoAudio = tools.monoAudio, grayFrames = tools.grayFrames;
  if (!monoAudio || args.method === "mouth" && !grayFrames) throw new RetrievalError("unavailable", "Local sync measurement is unavailable on this host.");
  const length = take.endSec - take.startSec;
  return withContainedProductionMedia(worldDir, reference.path, reference.expectedHash, signal, async snapshot => {
    const inventory = await tools.probe(snapshot.path, signal);
    const end = reference.endSec ?? inventory.durationSec, startSec = reference.startSec + args.reference.startSec, endSec = startSec + length;
    if (end === null || endSec > end + .000001) throw new RetrievalError("bad-argument", "The reference interval runs past the end of the reference.");
    const candidates = inventory.streams.filter(stream => stream.kind === "audio");
    const selected = args.reference.streamIndex === undefined ? candidates.length === 1 ? candidates[0] : undefined
      : candidates.find(stream => stream.index === args.reference.streamIndex);
    if (!selected) throw new RetrievalError("bad-argument", "Select one explicit audio stream of the reference from inspect_media; ambiguous tracks are never guessed.");
    const referencePcm = await monoAudio(snapshot.path, selected, startSec, endSec, MEASURE_RATE, signal);
    let measured;
    if (args.method === "mouth") {
      const video = await grayFrames!(take.path, take.stream, take.startSec, take.endSec,
        { fps: AGENT_SYNC_LIMITS.mouthFps, edge: AGENT_SYNC_LIMITS.mouthEdge, region: args.region }, signal);
      measured = measureMouthSync(video.frames, video.fps ?? AGENT_SYNC_LIMITS.mouthFps, referencePcm, MEASURE_RATE, args.maxLagSec);
    } else {
      measured = measureSoundtrackSync(await monoAudio(take.path, take.stream, take.startSec, take.endSec, MEASURE_RATE, signal), referencePcm, MEASURE_RATE, args.maxLagSec);
    }
    return AgentSyncMeasurementSchema.parse({ method: args.method, streamIndex: take.stream.index, ...(args.region ? { region: args.region } : {}),
      reference: { source: args.reference.source, sourceHash: snapshot.sourceHash, streamIndex: selected.index,
        startSec: args.reference.startSec, endSec: args.reference.startSec + length },
      maxLagSec: args.maxLagSec, threshold: AGENT_SYNC_LIMITS.follows, ...measured });
  });
}
