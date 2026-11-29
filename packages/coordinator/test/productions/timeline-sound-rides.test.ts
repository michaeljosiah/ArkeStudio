import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { newId, ProductionTimelineSchema, SOUND_TAME, soundRideExpression, soundTameFileWindows, storyTimelineFingerprint, type AgentMediaInventory, type ConversationId,
  type ModelEditorRequest, type TimelineCommand } from "@arke-studio/contracts";
import { writeSpeechWav } from "../../src/audio/speech-wav.js";
import type { AgentMediaTools } from "../../src/media/agent-media-tools.js";
import { decideEditorRequest, previewProductionEditorRequest, stageEditorRequests } from "../../src/productions/editor-requests.js";
import { applyHumanTimelineCommand, TimelineCommandRefused } from "../../src/productions/timeline.js";
import { carriesSoundGate, carriesSoundRides } from "../../src/productions/timeline-record.js";
import { measureEditorRequestSound, measureTimelineSound } from "../../src/productions/timeline-sound.js";
import { EDITOR_SOUND_RIDES_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/**
 * A track's rides, a clip's tame, a room laid tamed and every line of a track set to one loudness,
 * on the coordinator (SPEC-038 R-80..R-91). The decoder is a stand-in that answers from samples the
 * test made, so what is asserted is the coordinator's part: what is read and how much, what the
 * measured command is, what is left as it was and said, what is refused, and what the world is
 * raised to. `sound-rides-native.test.ts` runs the same on real FFmpeg and listens to the export.
 */

const AT = "2026-11-29T12:00:00.000Z", PRODUCTION = "saltlight", RATE = 16_000;
const relativeTimeline = `productions/${PRODUCTION}/timeline.json`, relativeRequests = `productions/${PRODUCTION}/editor-requests.json`;
const hash = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const signal = () => new AbortController().signal;

/** A room near -38 dBFS, with a clunk 18 dB over it from 2 s and from 5 s, each a quarter second long. */
function bedSound(seconds: number, rate: number): Float32Array {
  let state = 5;
  const noise = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2147483648 - 1; };
  const samples = new Float32Array(Math.round(seconds * rate)).map(() => .017 * noise());
  for (const at of [2, 5]) for (let i = Math.round(at * rate); i < Math.round((at + .25) * rate); i++) samples[i]! *= 8;
  return samples;
}

/** A still, a Voice track of four lines and a blip from two files, and a Room track with a kitchen's bed. */
async function placed() {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  const files = [{ name: "lines", seconds: 12 }, { name: "other", seconds: 6 }, { name: "bed", seconds: 8 }]
    .map(file => ({ ...file, id: newId("ar"), bytes: writeSpeechWav({ rate: RATE, samples: bedSound(file.seconds, RATE) }) }));
  await store.commit({ kind: "media-fixture", source: "test", files: files.flatMap(file => [
    { path: `artifacts/${file.name}.wav`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: Buffer.from(file.bytes).toString("base64") },
    { path: `artifacts/${file.name}.json`, action: "create" as const, baseHash: null, content: JSON.stringify({ id: file.id, kind: "audio", file: `${file.name}.wav`, hash: hash(file.bytes), links: [], origin: { by: "user" }, created: AT }) },
  ]) });
  const [lines, other, bed] = files as [typeof files[0], typeof files[0], typeof files[0]];
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  const rate = production.meta.frameRate ?? 24;
  const line = (id: string, artifactId: string, startSec: number, seconds: number, inSec: number): TimelineCommand => ({ kind: "place", trackId: "tr_voice",
    clip: { id: id as `cl_${string}`, startFrame: Math.round(startSec * rate), durationFrames: Math.round(seconds * rate), sourceInFrames: Math.round(inSec * rate),
      source: { kind: "artifact", artifactId, label: `Line ${id.slice(3)}` } } });
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 20 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Still" } } },
    { kind: "add-track", trackId: "tr_voice", trackKind: "dialogue", name: "Voice" },
    { kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room" },
    line("cl_one", lines.id, 1, 2, 0), line("cl_two", lines.id, 4, 2, 3), line("cl_blip", lines.id, 7, .25, 7), line("cl_three", lines.id, 8.5, 2, 8), line("cl_four", other.id, 11.5, 2, 1),
    { kind: "place", trackId: "tr_room", clip: { id: "cl_bed", startFrame: 0, durationFrames: 8 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: bed.id, label: "Kitchen" } } },
  ] });
  const raw = () => readFile(join(store.dir, relativeTimeline), "utf8");
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await raw()));
  const send = async (commands: TimelineCommand[], extra: { label?: string; notes?: string[] } = {}) => applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands",
    baseRevision: (await read()).revision, sourceFingerprint: storyTimelineFingerprint(production), commands, ...(extra.label ? { label: extra.label } : {}), ...(extra.notes?.length ? { notes: extra.notes } : {}) });
  const version = async () => (await readWorldMeta(store.dir)).schemaVersion;
  const clip = async (id: string) => (await read()).tracks.flatMap(track => track.clips).find(value => value.id === id)!;
  const measure = (commands: TimelineCommand[], tools: Pick<AgentMediaTools, "probe" | "monoAudio" | "loudness"> | undefined, notes?: string[]) =>
    measureTimelineSound(store, PRODUCTION, commands, tools, signal(), notes);
  return { store, files, lines, other, bed, raw, read, send, version, clip, measure, rate };
}

/** The decoder: each file known by its bytes, a loudness for each window from `lufsAt`, and samples from the file's own sound. */
function decoder(files: ReadonlyArray<{ name: string; seconds: number; bytes: Uint8Array }>, lufsAt: (file: string, from: number) => number | null = () => -27.4) {
  const probes: string[] = [], loud: Array<{ file: string; from: number; to: number; as: unknown; gain: string | undefined }> = [], reads: Array<[string, number, number, number]> = [];
  const fileAt = async (path: string) => { const bytes = await readFile(path); return files.find(file => Buffer.compare(Buffer.from(file.bytes), bytes) === 0)!; };
  const tools: Pick<AgentMediaTools, "probe" | "monoAudio" | "loudness"> = {
    probe: async path => {
      const file = await fileAt(path); probes.push(path);
      return { durationSec: file.seconds, streams: [{ index: 0, kind: "audio", codec: "pcm_s16le", sampleRate: RATE, channels: 1, durationSec: file.seconds, startTimeSec: 0 }] } as AgentMediaInventory;
    },
    monoAudio: async (path, _stream, from, to, rate) => {
      const file = await fileAt(path); reads.push([file.name, from, to, rate]);
      return bedSound(file.seconds, rate).slice(Math.round(from * rate), Math.round(to * rate));
    },
    loudness: async (path, _stream, from, to, _stop, as, gain) => {
      const file = await fileAt(path); loud.push({ file: file.name, from, to, as, gain });
      return { integratedLufs: lufsAt(file.name, from), rangeLu: 3, truePeakDbtp: -12, shortTermMaxLufs: -25 };
    },
  };
  return { tools, probes, loud, reads };
}

const near = (actual: number, expected: number, tolerance: number) => Math.abs(actual - expected) <= tolerance;

test("every clip on a track is set to one loudness in one command, a file at a time, and what cannot be measured is left as it was and said", async () => {
  const { store, files, send, clip, read, version, measure } = await placed();
  // The second line measures -24 LUFS, the one from the other file -22, the rest -27.4.
  const d = decoder(files, (file, from) => file === "other" ? -22 : near(from, 3, 1e-6) ? -24 : -27.4), notes: string[] = [];
  const measured = await measure([{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }], d.tools, notes);
  // One command still, carrying in the order the track plays each gain that brings what the clip measures, as the film plays it, to -16.7.
  assert.deepEqual(measured, [{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7, gains: [
    { clipId: "cl_one", gainDb: 10.7 }, { clipId: "cl_two", gainDb: 7.3 }, { clipId: "cl_three", gainDb: 10.7 }, { clipId: "cl_four", gainDb: 5.3 }] }]);
  // Each window the clip plays, measured as the film plays it; the blip plays too little to have a loudness and is not measured.
  assert.deepEqual(d.loud.map(row => [row.file, Math.round(row.from * 1000) / 1000, Math.round(row.to * 1000) / 1000, row.as, row.gain]),
    [["lines", 0, 2, "film", undefined], ["lines", 3, 5, "film", undefined], ["lines", 8, 10, "film", undefined], ["other", 1, 3, "film", undefined]]);
  assert.equal(new Set(d.probes).size, 2, "one private copy for each file, however many lines are cut from it");
  assert.ok(d.probes.every(path => !path.startsWith(store.dir)), "the decoder never opens a path in the world");
  assert.deepEqual(notes, ["Left as it was: Line blip plays too little sound to measure a loudness from (cl_blip)"]);

  // One write, one Undo: the gains a person sees and can change, and the entry says what was left.
  const before = await version();
  await send(measured, { label: "Set every clip on Voice to -16.7 LUFS", notes });
  assert.deepEqual(await Promise.all(["cl_one", "cl_two", "cl_blip", "cl_three", "cl_four"].map(async id => (await clip(id)).gainDb)), [10.7, 7.3, undefined, 10.7, 5.3]);
  const entry = (await read()).history.undo.at(-1)!;
  assert.deepEqual(entry.kind === "change" ? [entry.label, entry.notes, entry.clips.length] : null, ["Set every clip on Voice to -16.7 LUFS", notes, 4]);
  assert.equal(carriesSoundRides(await readFile(join(store.dir, relativeTimeline), "utf8")), false, "the record keeps the gains, never the figure");
  assert.equal(await version(), before, "a loudness is plain gains: an older build reads them, and the world is not raised");
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: (await read()).revision });
  assert.deepEqual(await Promise.all(["cl_one", "cl_four"].map(async id => (await clip(id)).gainDb)), [undefined, undefined]);
});

test("a tamed clip is set to a loudness through its own dips, on its track and alone, and the clips beside it as they are", async () => {
  const { files, send, measure } = await placed(), d = decoder(files);
  // The second line plays 3 s to 5 s of its file; its tame, as one is measured, is in seconds of the file.
  const tame = { thresholdDb: -34, dips: [[3.625, 4.625, -12]] as Array<[number, number, number]> };
  await send([{ kind: "sound-tame", clipId: "cl_two", on: true, tame }]);
  // What the meter hears is what the export's graph plays: the same lines, written as a ride is.
  const through = soundRideExpression(soundTameFileWindows(tame), { startSec: 3, endSec: 5 });
  await measure([{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }], d.tools, []);
  assert.deepEqual(d.loud.map(row => [row.file, Math.round(row.from * 1000) / 1000, row.gain]),
    [["lines", 0, undefined], ["lines", 3, through], ["lines", 8, undefined], ["other", 1, undefined]]);
  await measure([{ kind: "match-loudness", clipId: "cl_two", lufs: -20 }], d.tools);
  assert.equal(d.loud.at(-1)!.gain, through, "one clip set alone is measured the same way");
});

test("Arke's track loudness is measured before it is checked, stays one command however many lines, and Accept sets the gains without listening", async () => {
  const { store, files, read, version, clip } = await placed(), d = decoder(files);
  const asked: ModelEditorRequest = { summary: "Every line to -16.7", commands: [{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }] };
  assert.deepEqual(previewProductionEditorRequest(store, PRODUCTION, asked, AT), { ok: false, reason: "A clip is set to a loudness by measuring it first; this host did not" });
  const [measured] = await measureEditorRequestSound(store, PRODUCTION, [asked], d.tools, signal());
  assert.equal(measured!.commands.length, 1, "a request holds fifty commands; a track's lines are one");
  const preview = previewProductionEditorRequest(store, PRODUCTION, measured!, AT);
  if (!preview.ok) assert.fail(preview.reason);
  assert.deepEqual(preview.digest.changed.sort(), ["Line four", "Line one", "Line three", "Line two"], "the card lists each line it sets");
  assert.match(preview.digest.effects.map(effect => effect.detail ?? "").join("\n"), /-> tr_voice, frames \d+-\d+, source \d+-\d+, 10\.7 dB/);
  const [request] = await stageEditorRequests(store, { conversationId: newId("cv") as ConversationId, entryContext: { kind: "production", productionId: PRODUCTION }, requests: [measured!], now: AT });
  assert.equal(carriesSoundRides(await readFile(join(store.dir, relativeRequests), "utf8")), true, "an older build's request reader refuses the command");
  assert.equal(await version(), EDITOR_SOUND_RIDES_SCHEMA_VERSION);
  const heard = d.loud.length;
  await decideEditorRequest(store, { productionId: PRODUCTION, requestId: request!.id, decision: "accept", now: AT });
  assert.equal(d.loud.length, heard, "Accept decodes nothing");
  assert.deepEqual(await Promise.all(["cl_one", "cl_blip", "cl_four"].map(async id => (await clip(id)).gainDb)), [10.7, undefined, 10.7]);
  assert.equal((await read()).history.undo.length > 0, true);
});

test("a track's loudness that one line cannot reach is refused whole, with its figures, and a track it cannot set says why", async () => {
  const { files, measure } = await placed();
  const refused = async (commands: TimelineCommand[], lufsAt: ((file: string, from: number) => number | null) | null, reason: string) =>
    assert.rejects(measure(commands, lufsAt === null ? undefined : decoder(files, lufsAt).tools), (error: unknown) => error instanceof TimelineCommandRefused && error.reason === reason, reason);
  // Sixty lines set and one left 9 dB short would be found by ear: the whole is refused, naming the line.
  await refused([{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }], (_file, from) => near(from, 8, 1e-6) ? -30.1 : -27.4,
    "Line three measures -30.1 LUFS: -16.7 LUFS would take a gain of +13.4 dB, and a clip's gain is -60 to +12");
  await refused([{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }], () => null, "Nothing on Voice can be set to a loudness: Line one is too quiet to measure a loudness from (cl_one)");
  await refused([{ kind: "match-loudness", trackId: "tr_picture", lufs: -16.7 }], () => -27.4, "Picture is not an audio track, and only sound has a loudness");
  await refused([{ kind: "match-loudness", trackId: "tr_gone", lufs: -16.7 }], () => -27.4, "track tr_gone is not on the timeline");
  await refused([{ kind: "match-loudness", trackId: "tr_voice", clipId: "cl_one", lufs: -16.7 }], () => -27.4, "A loudness is set on a clip or on every clip of a track: name one of them");
  await refused([{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }], null, "Sound cannot be measured on this host, so a gate, a tame, a loudness or a room cannot be set here");
  // One clip, as before, still refuses what it cannot measure.
  await refused([{ kind: "match-loudness", clipId: "cl_blip", lufs: -20 }], () => -27.4, "Line blip plays too little sound to measure a loudness from");
});

test("a clip's tame is measured from its whole file at the film's rate, and the first one raises the world in the write that holds it", async () => {
  const { store, files, raw, send, clip, version, measure, read } = await placed(), d = decoder(files);
  const measured = await measure([{ kind: "sound-tame", clipId: "cl_bed", on: true }], d.tools);
  const tame = measured[0]!.kind === "sound-tame" ? measured[0]!.tame! : assert.fail("still a tame");
  assert.deepEqual(d.reads, [["bed", 0, 8, SOUND_TAME.rate]], "the whole file, once, at 48 kHz");
  // Each clunk, a step either side: down from the middle of the step before it to the middle of the step after, by its height less the 4 dB.
  assert.equal(tame.dips.length, 2, JSON.stringify(tame));
  for (const [index, at] of [2, 5].entries()) {
    const [from, to, db] = tame.dips[index]!;
    assert.deepEqual([from, to], [at - .375, at + .625], `the clunk at ${at}s`);
    assert.ok(db < -13 && db > -15.2, `pulled down by ${db} dB`);
  }
  assert.equal(carriesSoundRides(await raw()), false, "measuring writes nothing");
  assert.ok(await version() < EDITOR_SOUND_RIDES_SCHEMA_VERSION);
  await send(measured);
  assert.deepEqual((await clip("cl_bed")).soundTame, tame);
  assert.equal(await version(), EDITOR_SOUND_RIDES_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(store.dir, { supports: EDITOR_SOUND_RIDES_SCHEMA_VERSION - 1 }), /newer Arke Studio/);
  const lines = (await readFile(join(store.dir, "changes.jsonl"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const raised = lines.find(line => line.entity === "world" && line.toVersion === EDITOR_SOUND_RIDES_SCHEMA_VERSION), written = lines.filter(line => line.path === relativeTimeline).at(-1);
  assert.ok(raised && written);
  assert.equal(written.commitId, raised.commitId, "an older build never sees the tame without the boundary");
  // Off needs no decoder; Undo and Redo keep the floor, since Redo still holds it.
  await send(await measure([{ kind: "sound-tame", clipId: "cl_bed", on: false }], undefined));
  assert.equal("soundTame" in await clip("cl_bed"), false);
  assert.equal(carriesSoundRides(await raw()), true, "Undo still holds it");
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: (await read()).revision });
  assert.deepEqual((await clip("cl_bed")).soundTame, tame);
  await assert.rejects(measure([{ kind: "sound-tame", clipId: "cl_still", on: true }], d.tools), (error: unknown) => error instanceof TimelineCommandRefused && error.reason === "Choose a clip on an audio track");
});

test("a room laid tamed measures each bed's events over the stretch it is cut from, and its loudness through them", async () => {
  const { files, bed, other, send, read, measure, rate } = await placed(), d = decoder(files, file => file === "bed" ? -31.5 : -29);
  const room = { kind: "lay-room", clipId: "cl_room", trackIds: ["tr_r1", "tr_r2"], sources: [{ artifactId: bed.id, label: "Kitchen" }, { artifactId: other.id, label: "Gate", inSec: 0.5 }],
    startFrame: 0, durationFrames: 12 * rate, lufs: -33, seed: 9, tame: true } as TimelineCommand;
  const [measured] = await measure([room], d.tools);
  if (measured!.kind !== "lay-room") assert.fail("still a room");
  assert.deepEqual(d.reads, [["bed", 0, 8, SOUND_TAME.rate], ["other", 0.5, 6, SOUND_TAME.rate]], "each bed over its own stretch, at the film's rate");
  // Its loudness is measured through its dips, written as the export's graph writes a ride.
  assert.deepEqual(d.loud.map(row => [row.file, row.from, row.to, row.as]), [["bed", 0, 8, "film"], ["other", 0.5, 6, "film"]]);
  assert.ok(d.loud.every(row => row.gain?.startsWith("pow(10,clip(")), JSON.stringify(d.loud));
  const [kitchen, gate] = measured.sources;
  assert.deepEqual([kitchen!.measuredLufs, gate!.measuredLufs], [-31.5, -29]);
  assert.deepEqual(kitchen!.tame!.dips.map(([from, to]) => [from, to]), [[1.625, 2.625], [4.625, 5.625]]);
  assert.deepEqual(gate!.tame!.dips.map(([from, to]) => [from, to]), [[1.625, 2.625], [4.625, 5.625]], "in seconds of its file, from the stretch's own start");
  // A source handed a tame it did not measure is measured again; a room not tamed carries none.
  const [again] = await measure([{ ...room, tame: undefined, sources: measured.sources.map(({ outSec: _out, measuredLufs: _lufs, ...rest }) => rest) } as TimelineCommand], d.tools);
  assert.ok(again!.kind === "lay-room" && again!.sources.every(source => source.tame === undefined));

  await send([measured]);
  const pieces = (await read()).tracks.flatMap(track => track.clips).filter(clip => clip.id.startsWith("cl_room-"));
  assert.ok(pieces.length >= 2 && pieces.every(clip => clip.soundTame !== undefined));
  assert.ok(pieces.some(clip => clip.soundTame!.dips.length > 0), "a piece that plays a clunk carries its dip");
});

test("a ride raises the world in the write that holds it, and Arke's request carries one at that floor and lands it on Accept", async () => {
  const { store, raw, send, read, version } = await placed();
  const ride: TimelineCommand = { kind: "sound-ride", trackId: "tr_room", rideId: "rd_up", ride: { startFrame: 24, durationFrames: 96, db: 6, inFrames: 12, outFrames: 12 } };
  assert.ok(await version() < EDITOR_SOUND_RIDES_SCHEMA_VERSION);
  await send([ride]);
  assert.deepEqual((await read()).tracks.find(track => track.id === "tr_room")!.rides, [{ id: "rd_up", startFrame: 24, durationFrames: 96, db: 6, inFrames: 12, outFrames: 12 }]);
  assert.equal(await version(), EDITOR_SOUND_RIDES_SCHEMA_VERSION);
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: (await read()).revision });
  assert.equal("rides" in (await read()).tracks.find(track => track.id === "tr_room")!, false);
  assert.equal(carriesSoundRides(await raw()), true, "Redo holds the ride, so the floor stays");

  // Arke's request: nothing to measure, previewed, staged into the request file, and Accept lays the same ride.
  const asked: ModelEditorRequest = { summary: "Bring the room up under the look", commands: [{ ...ride, rideId: "rd_look", ride: { startFrame: 48, durationFrames: 48, db: 4, inFrames: 12, outFrames: 12 } }] };
  assert.equal(await measureEditorRequestSound(store, PRODUCTION, [asked], undefined, signal()).then(requests => requests[0]), asked, "a ride needs nothing measured");
  const preview = previewProductionEditorRequest(store, PRODUCTION, asked, AT);
  if (!preview.ok) assert.fail(preview.reason);
  assert.match(preview.digest.tracks[0]!, /^changes tr_room \(rides \+4 dB 2\.00s-4\.00s, in 0\.50s, out 0\.50s\)$/);
  const [request] = await stageEditorRequests(store, { conversationId: newId("cv") as ConversationId, entryContext: { kind: "production", productionId: PRODUCTION }, requests: [asked], now: AT });
  assert.equal(carriesSoundRides(await readFile(join(store.dir, relativeRequests), "utf8")), true);
  await decideEditorRequest(store, { productionId: PRODUCTION, requestId: request!.id, decision: "accept", now: AT });
  assert.deepEqual((await read()).tracks.find(track => track.id === "tr_room")!.rides!.map(value => value.id), ["rd_look"]);
});

test("the floor is read from a track's rides, a clip's tame, a tamed room and a track's loudness, and never from a gain or typed words", () => {
  const ride = { id: "rd_up", startFrame: 0, durationFrames: 48, db: 6, inFrames: 12, outFrames: 12 }, tame = { thresholdDb: -34, dips: [[1.625, 2.625, -14]] };
  const carried: Array<[string, unknown]> = [
    ["a track's rides", { tracks: [{ id: "tr_music", kind: "music", rides: [ride], clips: [] }] }],
    ["rides in Undo", { tracks: [], history: { undo: [{ kind: "change", tracks: [{ trackId: "tr_music", kind: "music", before: { name: "Music", rides: [ride] }, after: { name: "Music" } }] }], redo: [] } }],
    ["a clip's tame", { tracks: [{ kind: "ambience", clips: [{ id: "cl_bed", soundTame: tame }] }] }],
    ["a tame in Redo", { tracks: [], history: { undo: [], redo: [{ kind: "change", clips: [{ before: { id: "cl_bed" }, after: { id: "cl_bed", soundTame: tame } }] }] } }],
    ["a request's ride", { schemaVersion: 1, requests: [{ commands: [{ kind: "sound-ride", trackId: "tr_music", rideId: "rd_up", ride: null }] }] }],
    ["a request's tame", { schemaVersion: 1, requests: [{ commands: [{ kind: "sound-tame", clipId: "cl_bed", on: false }] }] }],
    ["a tamed room asked for", { schemaVersion: 1, requests: [{ commands: [{ kind: "lay-room", clipId: "cl_room", sources: [{ artifactId: "ar_x", label: "Kitchen" }], tame: true }] }] }],
    ["a track's loudness", { schemaVersion: 1, requests: [{ commands: [{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }] }] }],
  ];
  for (const [where, value] of carried) assert.equal(carriesSoundRides(JSON.stringify(value)), true, where);
  const plain: Array<[string, unknown]> = [
    ["a clip's own gain", { tracks: [{ kind: "dialogue", clips: [{ id: "cl_line", gainDb: 7.4 }] }] }],
    ["a loudness on one clip", { schemaVersion: 1, requests: [{ commands: [{ kind: "match-loudness", clipId: "cl_line", lufs: -20 }] }] }],
    ["a room not tamed", { schemaVersion: 1, requests: [{ commands: [{ kind: "lay-room", clipId: "cl_room", sources: [{ artifactId: "ar_x", label: "Kitchen" }] }] }] }],
    ["a picture's own sound muted", { tracks: [{ kind: "picture", clips: [{ id: "cl_shot", audio: "mute" }] }] }],
    ["words that say it", { tracks: [{ kind: "picture", clips: [{ source: { kind: "text", text: "rides soundTame sound-ride tame", label: "rides" } }] }] }],
    ["a summary that says it", { schemaVersion: 1, requests: [{ summary: "sound-ride up, sound-tame on", commands: [{ kind: "set-clip-gain", clipId: "cl_line", gainDb: -3 }] }] }],
  ];
  for (const [where, value] of plain) assert.equal(carriesSoundRides(JSON.stringify(value)), false, where);
  assert.equal(carriesSoundGate(JSON.stringify(carried[0]![1])), false, "a ride is its own floor");
  assert.equal(carriesSoundRides("not json"), false);
});
