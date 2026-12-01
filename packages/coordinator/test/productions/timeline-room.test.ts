import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { applyTimelineCommands, cutChecks, describeEditorRequestDigest, describeRoomShortfall, newId, ProductionTimelineSchema, ROOM, roomBedsPlayed, roomFrames, roomPieces,
  roomRepeats, roomShortfall, storyTimelineFingerprint, type AgentMediaInventory, type ConversationId, type ModelEditorRequest, type ProductionTimeline, type TimelineClipCommand,
  type TimelineCommand } from "@arke-studio/contracts";
import { writeSpeechWav } from "../../src/audio/speech-wav.js";
import type { AgentMediaTools } from "../../src/media/agent-media-tools.js";
import { decideEditorRequest, EditorRequestRefused, previewProductionEditorRequest, stageEditorRequests } from "../../src/productions/editor-requests.js";
import { applyHumanTimelineCommand, TimelineCommandRefused } from "../../src/productions/timeline.js";
import { carriesLaidRoom, carriesSoundLevels } from "../../src/productions/timeline-record.js";
import { measureEditorRequestSound, measureTimelineSound } from "../../src/productions/timeline-sound.js";
import { EDITOR_ROOM_SCHEMA_VERSION, EDITOR_SOUND_LEVELS_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/**
 * A room's beds are measured before it is laid (SPEC-038 R-61..R-64). The decoder here is a
 * stand-in, so what is asserted is the coordinator's part: which files are read and how much of
 * each, what the measured command carries, what is refused and in what words, and what raises the
 * world. `sound-room-native.test.ts` lays a room from real sound and listens to the export.
 */

const AT = "2026-11-26T12:00:00.000Z", PRODUCTION = "saltlight", RATE = 16_000;
const relativeTimeline = `productions/${PRODUCTION}/timeline.json`, relativeRequests = `productions/${PRODUCTION}/editor-requests.json`;
const hash = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const signal = () => new AbortController().signal;

/** A bed: a room's tone, never silent, as long as asked. Each seed is a different file. */
function bedSound(seconds: number, seed: number): Uint8Array {
  let state = seed;
  const noise = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2147483648 - 1; };
  return writeSpeechWav({ rate: RATE, samples: new Float32Array(Math.round(seconds * RATE)).map(() => .05 * noise()) });
}

/** A still on the Picture track, and three beds in the world: 20.5 s, 14 s and one only 3 s long, or the beds a test names. */
async function placed(named: ReadonlyArray<{ name: string; seconds: number; lufs: number }> = [{ name: "crowd", seconds: 20.5, lufs: -25 }, { name: "bar", seconds: 14, lufs: -18.4 },
  { name: "blip", seconds: 3, lufs: -30 }]) {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  const beds = named.map((bed, index) => ({ ...bed, id: newId("ar"), bytes: bedSound(bed.seconds, index + 3) }));
  await store.commit({ kind: "media-fixture", source: "test", files: beds.flatMap(bed => [
    { path: `artifacts/${bed.name}.wav`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: Buffer.from(bed.bytes).toString("base64") },
    { path: `artifacts/${bed.name}.json`, action: "create" as const, baseHash: null, content: JSON.stringify({ id: bed.id, kind: "audio", file: `${bed.name}.wav`, hash: hash(bed.bytes), links: [], origin: { by: "user" }, created: AT }) },
  ]) });
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 2400, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Still" } } }] });
  const raw = () => readFile(join(store.dir, relativeTimeline), "utf8");
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await raw()));
  const send = async (commands: TimelineCommand[], extra: { label?: string; notes?: string[] } = {}) => applyHumanTimelineCommand(store, PRODUCTION, { kind: "commands",
    baseRevision: (await read()).revision, sourceFingerprint: storyTimelineFingerprint(production), commands,
    ...(extra.label ? { label: extra.label } : {}), ...(extra.notes?.length ? { notes: extra.notes } : {}) });
  const version = async () => (await readWorldMeta(store.dir)).schemaVersion;
  // The decoder answers by the file it is shown, which is a private copy with no name of its own.
  const asked: Array<{ bed: string; what: "probe" | "loudness"; from?: number; to?: number; as?: unknown }> = [];
  const bedAt = async (path: string) => { const bytes = await readFile(path); return beds.find(bed => Buffer.compare(Buffer.from(bed.bytes), bytes) === 0) ?? null; };
  const tools = (over: { lufs?: number | null; silent?: boolean } = {}): Pick<AgentMediaTools, "probe" | "monoAudio" | "loudness"> => ({
    probe: async path => {
      const bed = await bedAt(path); asked.push({ bed: bed?.name ?? "other", what: "probe" });
      assert.ok(!path.startsWith(store.dir), "the decoder never opens a path in the world");
      const seconds = bed?.seconds ?? 1;
      return { durationSec: seconds, streams: over.silent ? [] : [{ index: 0, kind: "audio", codec: "pcm_s16le", sampleRate: RATE, channels: 1, durationSec: seconds, startTimeSec: 0 }] } as AgentMediaInventory;
    },
    monoAudio: async () => assert.fail("a room decodes no samples here"),
    loudness: async (path, _stream, from, to, _stop, as) => {
      const bed = await bedAt(path); asked.push({ bed: bed?.name ?? "other", what: "loudness", from, to, as });
      return { integratedLufs: over.lufs === undefined ? bed!.lufs : over.lufs, rangeLu: 2, truePeakDbtp: -9, shortTermMaxLufs: -20 };
    },
  });
  const [crowd, bar, blip] = beds;
  const room = (over: Record<string, unknown> = {}): TimelineCommand => ({ kind: "lay-room", clipId: "cl_room", trackIds: ["tr_room1", "tr_room2"],
    sources: [{ artifactId: crowd!.id, label: "Crowd" }, { artifactId: bar!.id, label: "Bar", inSec: 2 }], startFrame: 48, durationFrames: 720, lufs: -33, ...over }) as TimelineCommand;
  /** `null` is a host that cannot measure sound; `notes` is where the entry's lines are said. */
  const measure = (commands: TimelineCommand[], decoder: ReturnType<typeof tools> | null = tools(), notes?: string[]) =>
    measureTimelineSound(store, PRODUCTION, commands, decoder ?? undefined, signal(), notes);
  return { store, beds, crowd: crowd!, bar: bar!, blip: blip!, still, raw, read, send, version, asked, tools, room, measure, rate: (await read()).frameRate };
}

test("a room's beds are measured from private copies, as a film plays them, and the room is laid from what was measured", async () => {
  const { store, crowd, bar, raw, read, send, version, asked, room, measure, rate } = await placed();
  const [measured] = await measure([room()]);
  if (measured!.kind !== "lay-room") assert.fail("still a room");
  // Each bed's own length and loudness, over the stretch it is cut from; nothing else about the command moves.
  assert.deepEqual(measured.sources, [{ artifactId: crowd.id, label: "Crowd", outSec: 20.5, measuredLufs: -25 }, { artifactId: bar.id, label: "Bar", inSec: 2, outSec: 14, measuredLufs: -18.4 }]);
  assert.ok(Number.isInteger(measured.seed) && measured.seed! >= 0, "and a seed is settled, so the card and Accept lay one room");
  assert.deepEqual(asked, [{ bed: "crowd", what: "probe" }, { bed: "crowd", what: "loudness", from: 0, to: 20.5, as: "film" }, { bed: "bar", what: "probe" }, { bed: "bar", what: "loudness", from: 2, to: 14, as: "film" }]);
  assert.deepEqual({ ...measured, sources: null, seed: null }, { ...room(), sources: null, seed: null });
  // A seed that was given is kept, and a room already measured is handed on untouched and unheard.
  assert.equal(((await measure([room({ seed: 7 })]))[0] as { seed?: number }).seed, 7);
  const before = asked.length;
  assert.deepEqual(await measure([measured], null), [measured]);
  assert.equal(asked.length, before);

  // Laid: two held Ambience tracks and the pieces, as one write. The timeline holds clips an older build reads.
  await send([measured]);
  const timeline = await read(), tracks = timeline.tracks.filter(track => track.id.startsWith("tr_room")), pieces = tracks.flatMap(track => track.clips), { cross } = roomFrames(rate);
  assert.deepEqual(tracks.map(track => [track.kind, track.name, track.ducks]), [["ambience", "Room 1", false], ["ambience", "Room 2", false]]);
  assert.ok(pieces.length >= 4);
  assert.deepEqual([Math.min(...pieces.map(clip => clip.startFrame)), Math.max(...pieces.map(clip => clip.startFrame + clip.durationFrames))], [48, 48 + 720]);
  for (const clip of pieces) {
    const bed = clip.source.kind === "artifact" && clip.source.artifactId === crowd.id ? "Crowd" : "Bar";
    assert.deepEqual([clip.gainDb, clip.soundFade, clip.role], [bed === "Crowd" ? -8 : -14.6, { inFrames: cross, outFrames: cross, power: true }, "ambience"]);
    if (bed === "Bar") assert.ok(clip.sourceInFrames >= 2 * rate && clip.sourceInFrames + clip.durationFrames <= 14 * rate, "cut from the stretch named, inside the file");
    else assert.ok(clip.sourceInFrames + clip.durationFrames <= 20.5 * rate);
  }
  assert.deepEqual([carriesLaidRoom(await raw()), carriesSoundLevels(await raw()), await version()], [false, true, EDITOR_SOUND_LEVELS_SCHEMA_VERSION], "the record is held tracks and even-power fades, no more");
  await applyHumanTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: timeline.revision });
  assert.deepEqual((await read()).tracks.map(track => track.id), ["tr_picture"], "one Undo takes the room and the tracks it made");
});

test("a room that cannot be laid says why, and is never laid from what nobody measured", async () => {
  const { store, bar, blip, still, raw, send, asked, tools, room, measure } = await placed(), before = await raw();
  const refused = async (commands: TimelineCommand[], decoder: ReturnType<typeof tools> | null, reason: string | RegExp) =>
    assert.rejects(measure(commands, decoder), (error: unknown) => error instanceof TimelineCommandRefused && (typeof reason === "string" ? error.reason === reason : reason.test(error.reason)), String(reason));
  await refused([room({ sources: [{ artifactId: blip.id, label: "Blip" }] })], tools(), "Blip has 3 s to cut from, and a room's piece is at least 4.5 s");
  await refused([room({ sources: [{ artifactId: bar.id, label: "Bar", inSec: 11 }] })], tools(), "Bar has 3 s to cut from, and a room's piece is at least 4.5 s");
  await refused([room({ sources: [{ artifactId: "ar_01J8G0000000000000000000ZZ", label: "Gone" }] })], tools(), "Gone cites a file which this world does not have");
  await refused([room()], tools({ lufs: null }), "Crowd is too quiet to measure a loudness from");
  await refused([room({ sources: [{ artifactId: still.id, label: "Still" }] })], tools({ silent: true }), /^Still (cannot be measured: its sound file is missing or has changed|has no sound a room can be cut from)$/);
  await refused([room()], null, "Sound cannot be measured on this host, so a gate, a tame, a loudness or a room cannot be set here");
  // The unmeasured command straight to the reducer, a bed that is a picture, and a gain no clip may have.
  await assert.rejects(send([room()]), /A room is laid from its beds as they were measured; this host did not measure them/);
  const loud = await measure([room({ lufs: -6 })], tools({ lufs: -40 }));
  // Whichever bed the seed plays first is the one named.
  await assert.rejects(send(loud), /: (Crowd|Bar) measures -40 LUFS: a room at -6 LUFS would take a gain of \+34 dB, and a clip's gain is -60 to \+12$/);
  assert.deepEqual(previewProductionEditorRequest(store, PRODUCTION, { summary: "Lay the room", commands: [room({ sources: [{ artifactId: still.id, label: "Still", outSec: 20, measuredLufs: -25 }], seed: 1 })] as never }, AT),
    { ok: false, reason: `Still cites ${still.file}, which is not known to carry sound` });
  assert.equal(await raw(), before, "nothing was written");
  // A file changed on disk is not the bed the world recorded.
  const from = asked.length;
  await writeFile(join(store.dir, "artifacts", "crowd.wav"), "changed");
  await refused([room()], tools(), "Crowd cannot be measured: its sound file is missing or has changed");
  assert.equal(asked.length, from, "and nothing is decoded from it");
});

test("Arke's room is measured before it is checked, its request raises the world, and Accept lays it without listening again", async () => {
  const { store, raw, read, version, asked, tools, room } = await placed();
  const wanted: ModelEditorRequest = { summary: "Lay the club's room under the scene", commands: [room()] as never };
  assert.deepEqual(previewProductionEditorRequest(store, PRODUCTION, wanted, AT), { ok: false, reason: "A room is laid from its beds as they were measured; this host did not measure them" });
  const [measured] = await measureEditorRequestSound(store, PRODUCTION, [wanted], tools(), signal());
  const preview = previewProductionEditorRequest(store, PRODUCTION, measured!, AT);
  if (!preview.ok) assert.fail(preview.reason);
  assert.deepEqual(preview.digest.tracks, ["adds tr_room1", "adds tr_room2"]);
  assert.ok(preview.digest.added.length >= 4 && preview.digest.added.every(label => label === "Crowd" || label === "Bar"));
  assert.match(preview.digest.effects.map(effect => effect.detail ?? "").join("\n"), /not present -> tr_room1, frames 48-\d+, source \d+-\d+, -(8|14\.6) dB, sound fade in \d+ out \d+ even-power/);
  await assert.rejects(measureEditorRequestSound(store, PRODUCTION, [{ summary: "Lay a room from nothing", commands: [room({ sources: [{ artifactId: "ar_01J8G0000000000000000000ZZ", label: "Gone" }] })] as never }], tools(), signal()),
    (error: unknown) => error instanceof EditorRequestRefused && error.reason === "\"Lay a room from nothing\" cannot apply: Gone cites a file which this world does not have");

  // The request holds the command whole, with what was measured, so a build that cannot read it is kept out.
  const before = await raw();
  assert.ok(await version() < EDITOR_ROOM_SCHEMA_VERSION);
  const [request] = await stageEditorRequests(store, { conversationId: newId("cv") as ConversationId, entryContext: { kind: "production", productionId: PRODUCTION }, requests: [measured!], now: AT });
  assert.equal(carriesLaidRoom(await readFile(join(store.dir, relativeRequests), "utf8")), true);
  assert.equal(await version(), EDITOR_ROOM_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(store.dir, { supports: EDITOR_ROOM_SCHEMA_VERSION - 1 }), /newer Arke Studio/);
  assert.equal(await raw(), before, "a staged request lays nothing");
  const heard = asked.length;
  await decideEditorRequest(store, { productionId: PRODUCTION, requestId: request!.id, decision: "accept", now: AT });
  assert.equal(asked.length, heard, "Accept decodes nothing");
  const laid = (await read()).tracks.filter(track => track.id.startsWith("tr_room")).flatMap(track => track.clips);
  assert.deepEqual(laid.map(clip => clip.id).sort(), preview.timeline.tracks.filter(track => track.id.startsWith("tr_room")).flatMap(track => track.clips).map(clip => clip.id).sort(), "the room the card showed");
});

/*
 * One place comes back within a scene (issue 3423): the film's chapter 2 opened on the gate and came
 * back to it twice. Each stretch was one command and each cut its pieces from the same beds afresh,
 * so the second replayed the first and the cut checks said the room was used twice (SPEC-038 R-92).
 */
test("a second stretch of a place is cut from what the first does not play of its beds, and the cut checks find nothing twice", async () => {
  const { store, beds, read, send, asked, measure, rate } = await placed([{ name: "gate", seconds: 40, lufs: -27 }, { name: "yard", seconds: 40, lufs: -29 }]);
  const sources = beds.map(bed => ({ artifactId: bed.id, label: bed.name }));
  const stretch = (clipId: string, startSec: number) => ({ kind: "lay-room", clipId, trackIds: ["tr_room1", "tr_room2"], sources, startFrame: startSec * rate,
    durationFrames: 12 * rate, lufs: -33 }) as TimelineCommand;
  const [open] = await measure([stretch("cl_open", 0)]);
  if (open!.kind !== "lay-room") assert.fail("a room");
  assert.deepEqual(open.sources.map(source => [source.inSec, source.outSec]), [[undefined, 40], [undefined, 40]], "nothing plays them yet, so each is cut as it was given");
  await send([open]);
  const opened = await read(), played = roomBedsPlayed(opened), heard = asked.length;

  const [back] = await measure([stretch("cl_back", 12)]);
  if (back!.kind !== "lay-room") assert.fail("a room");
  // Each bed narrowed to the longest stretch the first does not play, inside its file, and measured over that stretch alone.
  for (const source of back.sources) {
    const first = played.get(source.artifactId) ?? [], from = (source.inSec ?? 0) * rate, to = source.outSec! * rate;
    assert.ok(first.length > 0 && to - from < 40 * rate, `${source.label} is narrowed: the first room plays some of it`);
    assert.ok(to - from >= ROOM.pieceMinSec * rate && from >= 0 && to <= 40 * rate, `${source.label} ${source.inSec}-${source.outSec} holds a piece, inside its file`);
    for (const range of first) assert.ok(range.to <= from || range.from >= to, `${source.label} ${source.inSec}-${source.outSec} holds none of frames ${range.from}-${range.to}`);
  }
  const loud = asked.slice(heard).filter(row => row.what === "loudness");
  assert.deepEqual(loud.map(row => row.bed), ["gate", "yard"]);
  loud.forEach((row, index) => assert.ok(row.from === (back.sources[index]!.inSec ?? 0) && Math.abs(row.to! - back.sources[index]!.outSec!) < 1e-6, JSON.stringify(row)));

  await send([back]);
  const timeline = await read(), clips = timeline.tracks.flatMap(track => track.clips), of = (room: string) => clips.filter(clip => new RegExp(`^${room}-\\d+$`).test(clip.id));
  assert.ok(of("cl_open").length >= 2 && of("cl_back").length >= 2);
  for (const piece of of("cl_back")) for (const earlier of of("cl_open")) {
    if (piece.source.kind !== "artifact" || earlier.source.kind !== "artifact" || piece.source.artifactId !== earlier.source.artifactId) continue;
    assert.ok(piece.sourceInFrames >= earlier.sourceInFrames + earlier.durationFrames || piece.sourceInFrames + piece.durationFrames <= earlier.sourceInFrames, `${piece.id} plays none of ${earlier.id}`);
  }
  // Under a shot of the scene, the cut checks find the place's room whole and nothing of it twice.
  const production = store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, artifacts = store.getBundle().artifacts;
  const underShot = (cut: ProductionTimeline): ProductionTimeline => ({ ...cut, tracks: cut.tracks.map(track => track.id !== "tr_picture" ? track : { ...track,
    clips: [{ id: "cl_shot", startFrame: 0, durationFrames: 24 * rate, sourceInFrames: 0, source: { kind: "shot", shotId: "sh_12", sceneNumber: 4, shotNumber: 12, label: "Shot 12" } }] }) });
  assert.deepEqual(cutChecks({ production, timeline: underShot(timeline), artifacts }).find(item => item.id === "room"), { id: "room", result: "pass", says: "no gap, none repeated" });
  // Cut afresh as the first was, as every stretch was before, the second replays the first, and the check finds it: once for
  // each piece of a bed heard again, so a bed whose two pieces both come back is used three times.
  const afresh = applyTimelineCommands(opened, [{ ...open, clipId: "cl_back", startFrame: 12 * rate } as TimelineClipCommand]);
  assert.match(cutChecks({ production, timeline: underShot(afresh), artifacts }).find(item => item.id === "room")?.says ?? "", /^(gate|yard) used \d+ times/);
});

test("a room given no seed is laid with one that lays no piece twice, where its beds hold one", async () => {
  const { measure, room, rate } = await placed();
  // 26 s from the crowd's 20.5 s and the bar's 12: more than half the seeds there are bring a piece round.
  for (let tried = 0; tried < 6; tried++) {
    const [laid] = await measure([room({ durationFrames: 26 * rate })]);
    if (laid!.kind !== "lay-room" || laid.seed === undefined) assert.fail("a room with its seed");
    const pieces = roomPieces({ sources: [{ inSec: 0, outSec: 20.5 }, { inSec: 2, outSec: 14 }], durationFrames: 26 * rate, frameRate: rate, layers: 1, seed: laid.seed });
    assert.equal(roomRepeats(pieces, [[], []], rate), 0, `seed ${laid.seed}`);
    for (const a of pieces) for (const b of pieces) {
      if (a !== b && a.source === b.source) assert.ok(Math.min(a.sourceInFrames + a.durationFrames, b.sourceInFrames + b.durationFrames) - Math.max(a.sourceInFrames, b.sourceInFrames) < rate, `seed ${laid.seed}: no two pieces of one bed share a second`);
    }
  }
});

test("a room longer than its beds is laid all the same, and says the bed it needs and the bed it has unheard, on its entry and on Arke's card", async () => {
  const { store, read, send, measure, room, tools, rate } = await placed();
  // Arke asks for a minute of room from the crowd's 20.5 s and the bar's 12: the card says what still comes round.
  const [request] = await measureEditorRequestSound(store, PRODUCTION, [{ summary: "Lay the club's room under the minute", commands: [room({ durationFrames: 60 * rate })] as never }], tools(), signal());
  const asked = request!.commands[0]!;
  if (asked.kind !== "lay-room") assert.fail("a room");
  const preview = previewProductionEditorRequest(store, PRODUCTION, request!, AT);
  if (!preview.ok) assert.fail(preview.reason);
  const card = describeRoomShortfall(roomShortfall(await read(), asked)!, asked.startFrame, rate);
  assert.match(card, /^Room at 0:02 repeats: needs \d+ s of bed, has 32 s unheard$/);
  assert.deepEqual(preview.digest.rooms, [card]);
  assert.ok(describeEditorRequestDigest(preview.digest, rate).includes(card), "a line of the card");

  // A person lays the same from the Inspector: it is measured, laid, and the entry that records it says it.
  const notes: string[] = [];
  const [laid] = await measure([room({ durationFrames: 60 * rate })], tools(), notes);
  if (laid!.kind !== "lay-room") assert.fail("a room");
  const short = roomShortfall(await read(), laid)!;
  assert.ok(short.repeats > 0 && short.needSec > 60 && short.unheardSec === 32.5, JSON.stringify(short));
  assert.deepEqual(notes, [describeRoomShortfall(short, 48, rate)]);
  assert.ok(Number(/needs (\d+) s/.exec(notes[0]!)![1]) > 32, notes[0]);
  await send([laid], { label: "Lay a room", notes });
  const entry = (await read()).history.undo.at(-1)!;
  assert.deepEqual(entry.kind === "change" ? [entry.label, entry.notes] : null, ["Lay a room", notes]);
  assert.ok((await read()).tracks.flatMap(track => track.clips).filter(clip => clip.id.startsWith("cl_room-")).length > 0, "laid, never refused");
});

test("a seed the command came with is kept as it is, and what it lays twice is said", async () => {
  const { read, measure, room, tools, rate } = await placed();
  const notes: string[] = [];
  const [laid] = await measure([room({ durationFrames: 60 * rate, seed: 7 })], tools(), notes);
  if (laid!.kind !== "lay-room") assert.fail("a room");
  assert.equal(laid.seed, 7, "the seed asked for, so a room picked by hand is the room laid");
  assert.deepEqual(notes, [describeRoomShortfall(roomShortfall(await read(), laid)!, 48, rate)]);
  assert.deepEqual(await measure([laid], null), [laid], "and a measured room is handed on as it is");
});

test("the room's floor is read from a request's command and from nothing a laid room leaves behind", () => {
  const command = { kind: "lay-room", clipId: "cl_room", trackIds: ["tr_room1", "tr_room2"], sources: [{ artifactId: "ar_01J8G0000000000000000000R1", label: "Crowd", outSec: 20, measuredLufs: -25 }], startFrame: 0, durationFrames: 720, lufs: -33, seed: 3 };
  assert.equal(carriesLaidRoom(JSON.stringify({ schemaVersion: 1, requests: [{ commands: [command] }] })), true);
  assert.equal(carriesLaidRoom(JSON.stringify({ schemaVersion: 1, requests: [{ commands: [{ kind: "set-clip-gain", clipId: "cl_a", gainDb: -3 }, { ...command, sources: [{ artifactId: "ar_01J8G0000000000000000000R1", label: "Crowd" }] }] }] })), true);
  for (const [where, value] of [
    ["a laid room's clips", { tracks: [{ id: "tr_room1", kind: "ambience", ducks: false, clips: [{ id: "cl_room-1", gainDb: -8, role: "ambience", soundFade: { inFrames: 29, outFrames: 29, power: true } }] }] }],
    ["its Undo entry", { tracks: [], history: { undo: [{ kind: "change", label: "Lay a room", clips: [{ before: null, after: { id: "cl_room-1" } }], tracks: [{ trackId: "tr_room1", kind: "ambience", before: null, after: { name: "Room 1", order: 2, muted: false, ducks: false } }] }], redo: [] } }],
    ["a summary that says it", { schemaVersion: 1, requests: [{ summary: "lay-room under the scene", commands: [{ kind: "set-clip-gain", clipId: "cl_a", gainDb: -3 }] }] }],
    ["words that say it", { tracks: [{ kind: "picture", clips: [{ source: { kind: "text", text: "lay-room", label: "lay-room" } }] }] }],
  ] as Array<[string, unknown]>) assert.equal(carriesLaidRoom(JSON.stringify(value)), false, where);
  assert.equal(carriesLaidRoom("not json"), false);
});
