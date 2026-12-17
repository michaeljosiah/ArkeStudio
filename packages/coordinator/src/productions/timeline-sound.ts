import { randomInt } from "node:crypto";
import { AUDIO_TRACK_KINDS, clipSoundFile, clipSourceInSec, loopSourceSec, compileTrustedTimelineSteps, describeRoomShortfall, finishTrustedTimelineSteps, framesToSeconds, isLayRoomCommand,
  isMatchLoudnessCommand, isSoundGateCommand, isSoundTameCommand, matchLoudnessTargetProblem, migrateLegacyCut, needsSoundMeasure, orderedTrackClips, resolveProductionArtifact,
  roomBedNarrowed, roomBedsPlayed, roomNeedsMeasure, roomShortfall, roomSourceWindow, seedFirstPictureTimeline, settleRoomSeed, soundGateFromLevels, soundGateProblem,
  soundRideExpression, soundTameFileWindows, soundTameFromLevels, soundTameProblem, sourceLengthFramesFor, SOUND_GATE, SOUND_TAME, TimelineOperationRefused,
  type AgentMediaInventory, type LayRoomCommand, type ModelEditorRequest, type ProductionBundle, type ProductionTimeline, type RoomBedStretch, type RoomSource, type SoundGate,
  type SoundTame, type TimelineClip, type TimelineClipCommand, type TimelineCommand, type TimelineTrack } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { stepLevels } from "../media/song-map.js";
import { agentMediaSource } from "../world-chat/media-inspection.js";
import { RetrievalError } from "../world-chat/retrieval.js";
import { withContainedProductionMedia, WorldReferenceError } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { EditorRequestRefused } from "./editor-requests.js";
import { TimelineCommandRefused } from "./timeline.js";

/*
 * The timeline commands that need a sound measured before anything pure can apply them
 * (SPEC-038 R-58, R-59, R-63): a gate, kept as the stretches where a clip's sound stands over its
 * own floor; a clip set to a loudness, applied as the gain that reaches the figure; and a room,
 * laid from beds whose length and loudness the command carries from here on.
 *
 * They are measured here, before the write and outside the world's write gate, and never inside
 * it: decoding a take is seconds of FFmpeg, and the gate holds every other write in the world
 * while it is closed. What goes on to the reducer, to a request's file and to Undo is the
 * measured form: a `sound-gate` with its stretches, and a plain `set-clip-gain`. So a record
 * never holds a gate nobody measured, a card shows the gain it will apply, and replaying history
 * measures nothing.
 *
 * Nothing here is fenced by a revision, because nothing here depends on one: a sound clip's
 * source is a take or an artifact by identity, and its file is read through the same verified
 * snapshot the take checks use. The write that follows carries the fence it always did.
 */

/** Sound is measured at this rate, in one channel: level and loudness of a voice need no more. */
const RATE = 16_000;
/** The decoder gives a minute at most in one read. */
const READ_SEC = 60;

type SoundTools = Pick<AgentMediaTools, "probe" | "monoAudio" | "loudness">;

const refuse = (reason: string): never => { throw new TimelineCommandRefused(reason); };

/** The timeline as the commands will find it: the saved one, or the first one a production gets. */
function currentTimeline(store: WorldStore, production: ProductionBundle): ProductionTimeline {
  const seed = production.timeline?.status === "ready" ? production.timeline.timeline : seedFirstPictureTimeline(production);
  return migrateLegacyCut(seed, production, store.getBundle().artifacts).timeline;
}

function findClip(timeline: ProductionTimeline, clipId: string): { track: TimelineTrack; clip: TimelineClip } | null {
  for (const track of timeline.tracks) { const clip = track.clips.find(row => row.id === clipId); if (clip) return { track, clip }; }
  return null;
}

/** A clip's sound file, read through a verified private snapshot: its path, its hash, and where the clip's window starts in it. */
async function soundOf<T>(store: WorldStore, production: ProductionBundle, clip: TimelineClip, signal: AbortSignal,
  consume: (file: { path: string; inSec: number; outSec: number | undefined }) => Promise<T>): Promise<T> {
  const artifacts = store.getBundle().artifacts, file = clipSoundFile(clip, production, artifacts);
  if (!file.ok) return refuse(file.reason);
  try {
    const source = clip.source.kind === "artifact" ? await agentMediaSource(store, { kind: "artifact", id: clip.source.artifactId })
      : clip.source.kind === "take" ? await agentMediaSource(store, { kind: "production-take", productionId: production.meta.id, takeId: clip.source.takeId }) : null;
    // The plan's file is the one to measure. Where the catalogue names another, a gate would keep the wrong stretches.
    if (!source || source.path !== file.path) return refuse(`${clip.source.label} cannot be measured: its file is not the one the cut plays`);
    return await withContainedProductionMedia(store.dir, file.path, source.expectedHash, signal, snapshot =>
      consume({ path: snapshot.path, inSec: file.segmentInSec, outSec: file.sourceOutSec }));
  } catch (error) {
    // A file that is gone, or is no longer the one the world recorded, is said as a refusal: a screen and Arke both show those.
    if (error instanceof RetrievalError || error instanceof WorldReferenceError) return refuse(`${clip.source.label} cannot be measured: its sound file is missing or has changed`);
    throw error;
  }
}

/**
 * Where a sound's own loud events are pulled down, measured from `fromSec` to `toSec` of its file
 * (R-86): its level a quarter second at a time, at the film's rate, a minute at a time. A read that
 * comes back a sample short would lose a step and move every later step a quarter second early,
 * so each read is held to the steps its stretch holds.
 */
async function measureSoundTame(tools: SoundTools, path: string, audio: AgentMediaInventory["streams"][number], fromSec: number, toSec: number, label: string,
  signal: AbortSignal): Promise<SoundTame> {
  if (!tools.monoAudio) return refuse("This sound cannot be measured on this host");
  const { rate, stepSec } = SOUND_TAME, levels: number[] = [];
  for (let at = fromSec; at < toSec - .001; at += READ_SEC) {
    const end = Math.min(toSec, at + READ_SEC), want = Math.floor((end - at) / stepSec + 1e-6);
    const read = Array.from(stepLevels(await tools.monoAudio(path, audio, at, end, rate, signal), rate, stepSec)).slice(0, want);
    while (read.length < want) read.push(read.at(-1) ?? -120);
    levels.push(...read);
  }
  try { return soundTameFromLevels(levels, { startSec: fromSec, endSec: toSec }); }
  catch (error) { return refuse(`${label}: ${error instanceof Error ? error.message : String(error)}`); }
}

/**
 * One of a room's beds, measured (R-63): where the stretch it is cut from ends, held to the file's
 * own length, and how loud that stretch plays in a film. The laying is arithmetic on these two.
 * A tamed room measures the bed's loud events first and its loudness through them (R-87): a bed's
 * clunks are what set its figure, and its hum, measured with them, was laid far under the room.
 * The stretch is narrowed first to the longest part of it the cut does not already play (R-92),
 * and both are measured over what is left: that is the stretch the pieces are cut from.
 */
async function measureRoomBed(store: WorldStore, production: ProductionBundle, bed: RoomSource, tame: boolean, tools: SoundTools, signal: AbortSignal,
  played: readonly RoomBedStretch[], frameRate: number): Promise<RoomSource> {
  const resolved = resolveProductionArtifact(store.getBundle().artifacts, bed.artifactId, production.meta.id);
  if (!resolved.ok) return refuse(`${bed.label} cites ${resolved.reason}`);
  // Whatever the command came with is measured again, a tame included, or left out where the room is not tamed.
  const { tame: _handed, ...plain } = bed;
  try {
    const file = await agentMediaSource(store, { kind: "artifact", id: bed.artifactId });
    return await withContainedProductionMedia(store.dir, file.path, file.expectedHash, signal, async snapshot => {
      const inventory = await tools.probe(snapshot.path, signal), audio = inventory.streams.find(stream => stream.kind === "audio");
      if (!audio || inventory.durationSec === null || !tools.loudness) return refuse(`${bed.label} has no sound a room can be cut from`);
      const asked = roomSourceWindow(bed, inventory.durationSec);
      if (!asked.ok) return refuse(asked.reason);
      // Narrowed inside the stretch asked for, never past it, and before the ten-minute hold: a long file whose first ten minutes
      // the cut plays still has the rest. Its end is the file's own, to the millisecond, so a narrowed end is only ever set by what plays.
      const given = { inSec: asked.inSec, outSec: Math.floor(Math.min(bed.outSec ?? inventory.durationSec, inventory.durationSec) * 1000) / 1000 };
      const narrowed = roomBedNarrowed(given, played, frameRate);
      const window = narrowed === null ? asked : roomSourceWindow({ label: bed.label, ...narrowed }, inventory.durationSec);
      if (!window.ok) return refuse(window.reason);
      const tamed = tame ? await measureSoundTame(tools, snapshot.path, audio, window.inSec, window.outSec, bed.label, signal) : undefined;
      const through = tamed === undefined ? null : soundRideExpression(soundTameFileWindows(tamed), { startSec: window.inSec, endSec: window.outSec });
      const measured = (await tools.loudness(snapshot.path, audio, window.inSec, window.outSec, signal, "film", through ?? undefined)).integratedLufs;
      if (measured === null) return refuse(`${bed.label} is too quiet to measure a loudness from`);
      // Down to the millisecond and never up: a piece cut to the bed's last frame is still inside the file. A narrowed edge is on
      // a millisecond already, and is kept there through the arithmetic that would otherwise drop it to the one before.
      const outSec = narrowed === null ? Math.floor(window.outSec * 1000) / 1000 : Math.floor(window.outSec * 1000 + 1e-6) / 1000;
      return { ...plain, ...(narrowed === null ? {} : { inSec: window.inSec }), outSec, measuredLufs: measured, ...(tamed === undefined ? {} : { tame: tamed }) };
    });
  } catch (error) {
    if (error instanceof RetrievalError || error instanceof WorldReferenceError) return refuse(`${bed.label} cannot be measured: its sound file is missing or has changed`);
    throw error;
  }
}

/**
 * A seed for a room that was given none (R-92): from a random start, the first of the seeds tried
 * that lays no piece twice, or else the one that repeats least. Searched over the stretches the
 * laying will cut, as they were measured, and what the cut already plays of each.
 */
function roomSeed(command: LayRoomCommand, sources: readonly RoomSource[], played: ReadonlyMap<string, readonly RoomBedStretch[]>, frameRate: number): number {
  const from = randomInt(0x7fffffff), windows: Array<{ inSec: number; outSec: number }> = [];
  for (const source of sources) {
    const window = roomSourceWindow(source, source.outSec!);
    // Every bed was measured, so this holds; a room the laying refuses carries any seed to its refusal.
    if (!window.ok) return from;
    windows.push(window);
  }
  return settleRoomSeed({ sources: windows, played: sources.map(source => played.get(source.artifactId) ?? []), durationFrames: command.durationFrames, frameRate,
    layers: command.trackIds.length === 4 ? 2 : 1, from });
}

/** A sound's loud events across its whole file, as a gate is measured, so a clip trimmed wider later is still tamed by what was measured. */
export async function measureClipTame(tools: SoundTools, path: string, label: string, signal: AbortSignal): Promise<SoundTame> {
  const inventory = await tools.probe(path, signal), audio = inventory.streams.find(stream => stream.kind === "audio"), seconds = inventory.durationSec;
  if (!audio || !tools.monoAudio) return refuse("This sound cannot be measured on this host");
  if (seconds === null || !(seconds > 0)) return refuse("This sound has no known length to measure");
  if (seconds > SOUND_TAME.maxSourceSec) return refuse(`A sound is tamed from up to ${SOUND_TAME.maxSourceSec / 60} minutes of it; this is ${Math.round(seconds / 60)}`);
  return measureSoundTame(tools, path, audio, 0, seconds, label, signal);
}

/** Where a sound stands over its own floor, across its whole file, so a clip trimmed wider later is still gated by what was measured. */
export async function measureSoundGate(tools: SoundTools, path: string, signal: AbortSignal): Promise<SoundGate> {
  const inventory = await tools.probe(path, signal), audio = inventory.streams.find(stream => stream.kind === "audio"), seconds = inventory.durationSec;
  if (!audio || !tools.monoAudio) return refuse("This sound cannot be measured on this host");
  if (seconds === null || !(seconds > 0)) return refuse("This sound has no known length to measure");
  if (seconds > SOUND_GATE.maxSourceSec) return refuse(`A gate is measured from sound up to ${SOUND_GATE.maxSourceSec / 60} minutes long; this is ${Math.round(seconds / 60)}`);
  const levels: number[] = [];
  // A minute at a time, each on whole steps, so the steps of one read follow the last read's with none split between them.
  for (let at = 0; at < seconds - .001; at += READ_SEC) {
    const samples = await tools.monoAudio(path, audio, at, Math.min(seconds, at + READ_SEC), RATE, signal);
    levels.push(...stepLevels(samples, RATE, SOUND_GATE.stepSec));
  }
  return soundGateFromLevels(levels);
}

/**
 * The gain that brings the stretch a clip plays to a loudness, with its track's level in the sum,
 * to a tenth of a decibel. Measured as the film plays it and not as the file holds it: a take in
 * one channel lands whole in both of the film's, 3 LU louder than its file measures, and a line
 * set from the file's own figure would sit that far over every stereo sound set to the same one.
 * A tamed clip plays its dips, so it is measured through them, as a tamed bed is (R-87, R-89). An
 * event is what a loudness hears most: measured with its thump still in it, a tamed line set to
 * -22 LUFS took the gain of the same line untamed and played at -34.9.
 */
async function loudnessGain(tools: SoundTools, path: string, askedFromSec: number, toSec: number, lufs: number, track: TimelineTrack, label: string, signal: AbortSignal,
  tame?: SoundTame, loop = false): Promise<{ kind: "gain"; gainDb: number } | { kind: "unmeasured"; reason: string }> {
  const inventory = await tools.probe(path, signal), audio = inventory.streams.find(stream => stream.kind === "audio");
  if (!audio || !tools.loudness) return refuse("This sound cannot be measured on this host");
  const length = inventory.durationSec ?? toSec;
  /*
   * A loop plays its file round from its in-point brought inside one pass (SPEC-038 R-105): the right
   * half of a split loop can start past its file's end. One that comes round is heard whole, again
   * and again, and is measured whole; one that does not is measured over what it plays.
   */
  let fromSec = askedFromSec, end = Math.min(toSec, length);
  if (loop && length > 0) {
    const at = loopSourceSec(askedFromSec, length), plays = toSec - askedFromSec;
    [fromSec, end] = at + plays > length ? [0, length] : [at, at + plays];
  }
  if (!(end - fromSec >= .4)) return { kind: "unmeasured", reason: `${label} plays too little sound to measure a loudness from` };
  // The dips are in seconds of the file, the clock `t` keeps after the measuring tool's trim.
  const through = tame === undefined ? null : soundRideExpression(soundTameFileWindows(tame), { startSec: fromSec, endSec: end });
  const measured = (await tools.loudness(path, audio, fromSec, end, signal, "film", through ?? undefined)).integratedLufs;
  if (measured === null) return { kind: "unmeasured", reason: `${label} is too quiet to measure a loudness from` };
  const level = track.levelDb ?? 0, played = Math.round((lufs - measured) * 10) / 10, gain = Math.round((lufs - measured - level) * 10) / 10;
  const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;
  // Said, not clamped: a clip quietly left 9 dB short of what was asked would be found by ear in the mix.
  if (gain > 12 || gain < -60) return refuse(`${label} measures ${measured} LUFS: ${lufs} LUFS would take a gain of ${signed(gain)} dB, and a clip's gain is -60 to +12`);
  // What plays is the clip's gain and its track's level together, held to the same range (R-52). A gain that fits
  // on a track turned up can still ask for more than plays, and the clip would sit short of its figure unsaid.
  if (played > 12 || played < -60) return refuse(`${label} measures ${measured} LUFS: ${lufs} LUFS would take ${signed(played)} dB with its track's level of ${signed(level)} dB, and a clip plays at -60 to +12`);
  return { kind: "gain", gainDb: gain };
}

/**
 * Every clip on a track brought to one loudness (R-89): each measured over the stretch it plays,
 * as the film plays it and through its own tame, exactly as one clip is, and set with the gain
 * that reaches the figure. The clips are read a file at a time, so twenty lines cut from one take
 * copy it once. A clip that cannot be measured (it plays too little, or too quietly, to have a
 * loudness) holds no line to bring up and is left as it was, and so is a reviewed performance,
 * whose level is its recording's; each is named in `notes`. A gain a clip cannot take refuses the
 * whole, with its figures, as it refuses one clip: sixty lines set but one left 9 dB short would be
 * found by ear.
 */
async function trackLoudnessGains(store: WorldStore, production: ProductionBundle, track: TimelineTrack, rate: ProductionTimeline["frameRate"], lufs: number,
  tools: SoundTools, signal: AbortSignal, notes: string[]): Promise<TimelineCommand[]> {
  const artifacts = store.getBundle().artifacts, left: string[] = [], gains = new Map<string, number>();
  const groups = new Map<string, TimelineClip[]>();
  for (const clip of orderedTrackClips(track)) {
    const file = soundGateProblem(track.kind, clip) === null ? clipSoundFile(clip, production, artifacts) : null;
    if (file === null) { left.push(`${clip.source.label} (${clip.id}) is a reviewed performance, at its recording's level`); continue; }
    if (!file.ok) return refuse(file.reason);
    groups.set(file.path, [...(groups.get(file.path) ?? []), clip]);
  }
  for (const group of groups.values()) {
    await soundOf(store, production, group[0]!, signal, async snapshot => {
      for (const clip of group) {
        const own = clipSoundFile(clip, production, artifacts);
        if (!own.ok) return refuse(own.reason);
        const from = own.segmentInSec + clipSourceInSec(clip, rate), to = Math.min(from + framesToSeconds(clip.durationFrames, rate), own.sourceOutSec ?? Infinity);
        const measured = await loudnessGain(tools, snapshot.path, from, to, lufs, track, clip.source.label, signal, clip.soundTame, clip.loop === true);
        if (measured.kind === "unmeasured") left.push(`${measured.reason} (${clip.id})`);
        else gains.set(clip.id, measured.gainDb);
      }
    });
  }
  if (gains.size === 0) return refuse(`Nothing on ${track.name} can be set to a loudness${left.length ? `: ${left[0]}` : ": it has no clips"}`);
  // Each said where a person reads what the edit did: one line a clip, the last of eight saying how many more.
  if (left.length > 0) notes.push(...(left.length > 8 ? [...left.slice(0, 7), `and ${left.length - 7} more left as they were`] : left).map(line => `Left as it was: ${line}`.slice(0, 200)));
  // One command, carrying each gain in the order the track plays, the order the card lists them in: a request holds fifty
  // commands, and a scene's sixty lines would not fit as sixty gains. What the record keeps is the gains.
  return [{ kind: "match-loudness", trackId: track.id, lufs, gains: orderedTrackClips(track).filter(clip => gains.has(clip.id)).map(clip => ({ clipId: clip.id, gainDb: gains.get(clip.id)! })) }];
}

/**
 * The commands with every measurement made: each `sound-gate` that asked for a gate carrying its
 * stretches, each `sound-tame` its dips, each `match-loudness` on a clip as the `set-clip-gain`
 * that reaches its figure and on a track as itself carrying each clip's gain, and each room its
 * beds' figures, each bed narrowed to what the cut does not already play of it, and a seed that
 * lays no piece twice where one does (R-92). Commands that need nothing measured come back as they
 * went in, and a batch with none is not looked at.
 * What a measurement left as it was, and a room that will still repeat, are said in `notes`, for
 * the entry that records the edit; Arke's card says the room's from the request itself.
 */
export async function measureTimelineSound(store: WorldStore, productionId: string, commands: readonly TimelineCommand[],
  tools: SoundTools | undefined, signal: AbortSignal, notes: string[] = []): Promise<TimelineCommand[]> {
  if (!commands.some(needsSoundMeasure)) return [...commands];
  const production = store.getBundle().productions.find(candidate => candidate.meta.id === productionId);
  if (!production) return refuse(`production ${productionId} is not in this world`);
  if (!tools?.monoAudio || !tools.loudness) return refuse("Sound cannot be measured on this host, so a gate, a tame, a loudness or a room cannot be set here");
  const artifacts = store.getBundle().artifacts, base = currentTimeline(store, production), measured: TimelineCommand[] = [];
  // A clip placed earlier in the same batch is found by applying what comes before it, on a copy nothing keeps.
  const before = (): ProductionTimeline => {
    // A take switch is the coordinator's own write and changes no clip a measurement reads, so the copy goes without it.
    const pure = measured.filter((command): command is TimelineClipCommand => command.kind !== "switch-take");
    if (pure.length === 0) return base;
    try {
      // The commands before a measured one may change nothing on their own (a track set to the level it has, a gate
      // set again): only the whole batch is held to changing something, so here "unchanged" is the timeline as it was.
      const options = { label: "measure", sourceLength: sourceLengthFramesFor(production, artifacts), sources: { production, artifacts } };
      return finishTrustedTimelineSteps(base, compileTrustedTimelineSteps(base, [{ id: "measure", authority: "human", commands: pure }], options), options).timeline;
    } catch (error) { return error instanceof TimelineOperationRefused ? refuse(error.reason) : (() => { throw error; })(); }
  };
  const clipFor = (clipId: string, what: "gate" | "loudness" | "tame") => {
    const timeline = before(), found = findClip(timeline, clipId);
    if (!found) return refuse(`${clipId} is not on the timeline`);
    const problem = what === "tame" ? soundTameProblem(found.track.kind, found.clip) : soundGateProblem(found.track.kind, found.clip);
    if (problem !== null) return refuse(what === "loudness" ? problem.replace("A gate is", "A loudness is set") : problem);
    return { ...found, rate: timeline.frameRate };
  };
  for (const command of commands) {
    if (isSoundGateCommand(command) && command.on && command.gate === undefined) {
      const { clip } = clipFor(command.clipId, "gate");
      const gate = await soundOf(store, production, clip, signal, file => measureSoundGate(tools, file.path, signal));
      measured.push({ kind: "sound-gate", clipId: command.clipId, on: true, gate });
    } else if (isSoundTameCommand(command) && command.on && command.tame === undefined) {
      const { clip } = clipFor(command.clipId, "tame");
      const tame = await soundOf(store, production, clip, signal, file => measureClipTame(tools, file.path, clip.source.label, signal));
      measured.push({ kind: "sound-tame", clipId: command.clipId, on: true, tame });
    } else if (isMatchLoudnessCommand(command)) {
      const target = matchLoudnessTargetProblem(command);
      if (target !== null) return refuse(target);
      if (command.trackId !== undefined) {
        const timeline = before(), track = timeline.tracks.find(row => row.id === command.trackId);
        if (!track) return refuse(`track ${command.trackId} is not on the timeline`);
        if (!AUDIO_TRACK_KINDS.has(track.kind)) return refuse(`${track.name} is not an audio track, and only sound has a loudness`);
        measured.push(...await trackLoudnessGains(store, production, track, timeline.frameRate, command.lufs, tools, signal, notes));
        continue;
      }
      const { clip, track, rate } = clipFor(command.clipId!, "loudness"), playsSec = framesToSeconds(clip.durationFrames, rate);
      const gain = await soundOf(store, production, clip, signal, file => {
        const from = file.inSec + clipSourceInSec(clip, rate), to = Math.min(from + playsSec, file.outSec ?? Infinity);
        return loudnessGain(tools, file.path, from, to, command.lufs, track, clip.source.label, signal, clip.soundTame, clip.loop === true);
      });
      if (gain.kind === "unmeasured") return refuse(gain.reason);
      measured.push({ kind: "set-clip-gain", clipId: command.clipId!, gainDb: gain.gainDb });
    } else if (isLayRoomCommand(command) && roomNeedsMeasure(command)) {
      // Every bed again, whatever the command came with: a room is laid from what this host heard, not from figures it was handed.
      // Each is cut first from what the cut, this batch's earlier rooms in it, does not already play of it (R-92): a place that
      // comes back in a scene is laid in several stretches from the same beds, and cut afresh each one replayed the last.
      const timeline = before(), lengthOf = sourceLengthFramesFor(production, artifacts), played = roomBedsPlayed(timeline, lengthOf);
      const sources: RoomSource[] = [];
      for (const bed of command.sources) {
        sources.push(await measureRoomBed(store, production, bed, command.tame === true, tools, signal, played.get(bed.artifactId) ?? [], timeline.frameRate));
      }
      // The seed is settled here and kept, so the card, Accept and a replay all lay the same room; one given is kept as it is.
      const room: LayRoomCommand = { ...command, sources, seed: command.seed ?? roomSeed(command, sources, played, timeline.frameRate) };
      // What still comes round is said, never refused: the bed it needs and the bed it has unheard, so more of the place can be made.
      const short = roomShortfall(timeline, room, lengthOf);
      if (short !== null) notes.push(describeRoomShortfall(short, room.startFrame, timeline.frameRate));
      measured.push(room);
    } else measured.push(command);
  }
  return measured;
}

/**
 * A turn's editor requests with every measurement made (R-60), for the production the thread is
 * about. Each request is measured against the timeline as it stands, as each is previewed, and a
 * sound that cannot be measured refuses the turn in the words a request that cannot apply is
 * refused in, so the model reads which of its requests it was.
 */
export async function measureEditorRequestSound(store: WorldStore, productionId: string | null, requests: readonly ModelEditorRequest[],
  tools: SoundTools | undefined, signal: AbortSignal): Promise<readonly ModelEditorRequest[]> {
  if (productionId === null || !requests.some(request => request.commands.some(needsSoundMeasure))) return requests;
  const measured: ModelEditorRequest[] = [];
  for (const request of requests) {
    try {
      // What comes back is a gate with its stretches or a plain gain: both commands a request may carry.
      measured.push({ ...request, commands: await measureTimelineSound(store, productionId, request.commands, tools, signal) as ModelEditorRequest["commands"] });
    } catch (error) {
      if (error instanceof TimelineCommandRefused) throw new EditorRequestRefused(`"${request.summary.slice(0, 80)}" cannot apply: ${error.reason}`);
      throw error;
    }
  }
  return measured;
}
