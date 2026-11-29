import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentMediaInventory, RenderPlan } from "@arke-studio/contracts";
import { addBlockPowers, blockCount, laidKinds, levelOver, levelProfileRefusal, reviewSound, soundSourceOf, type LongDecode } from "../../src/world-chat/review-sound.js";
import { tempDir } from "../tmp.js";

/*
 * A film's sound either side of every join and over time (issue 3357): the levels chapter 1's
 * join and profile scripts gave, read as the Studio reads a film. Levels are RMS over both
 * channels in 10 ms blocks of a 16 kHz derivative.
 */

const RATE = 16000;
const constant = (value: number, seconds: number, channels: 1 | 2) => new Float32Array(Math.round(seconds * RATE) * channels).fill(value);

test("a block's level is its mean square over both channels, the same for a sound in one channel played in both", () => {
  const stereo = new Float64Array(blockCount(1)), mono = new Float64Array(blockCount(1));
  addBlockPowers(stereo, constant(.5, 1, 2), 2, 0); addBlockPowers(mono, constant(.5, 1, 1), 1, 0);
  assert.equal(levelOver(stereo, 0, 1), -6); assert.equal(levelOver(mono, 0, 1), -6);
  // At a level of a half, as a gain of -6 dB plays it: 6 dB down.
  const quiet = new Float64Array(blockCount(1)); addBlockPowers(quiet, constant(.5, 1, 2), 2, 0, () => .5);
  assert.equal(levelOver(quiet, 0, 1), -12);
  // Silence, and a stretch with no blocks, have no level.
  assert.equal(levelOver(new Float64Array(blockCount(1)), 0, 1), null); assert.equal(levelOver(stereo, .5, .5), null);
});

test("a sound that starts partway into the window fills its own blocks, and a block it half covers holds half its power", () => {
  const blocks = new Float64Array(blockCount(1));
  // A quarter second of sound from 0.505 s: the block at 0.50 holds it for half its length.
  addBlockPowers(blocks, constant(.5, .25, 1), 1, Math.round(.505 * RATE));
  assert.equal(levelOver(blocks, 0, .5), null);
  assert.equal(levelOver(blocks, .51, .75), -6);
  assert.ok(Math.abs(blocks[50]! - .125) < 1e-9, String(blocks[50]));
});

test("a sound file is named by its identity: the shelf's file, a take of this production, or its performance", () => {
  const bundle = { artifacts: [{ id: "ar_room", file: "room.wav" }] } as never;
  assert.deepEqual(soundSourceOf(bundle, "saltlight", "artifacts/room.wav"), { kind: "artifact", id: "ar_room" });
  assert.deepEqual(soundSourceOf(bundle, "saltlight", "productions/saltlight/takes/tk_A/take.mp4"), { kind: "production-take", productionId: "saltlight", takeId: "tk_A" });
  assert.deepEqual(soundSourceOf(bundle, "saltlight", "productions/saltlight/performances/pf_A/line.wav"), { kind: "performance", productionId: "saltlight", performanceId: "pf_A" });
  for (const path of ["artifacts/unknown.wav", "productions/other/takes/tk_A/take.mp4", "../room.wav"]) assert.equal(soundSourceOf(bundle, "saltlight", path), null, path);
});

test("the review's sound: each join's levels before and after, a room that stops and a song that drops named, and a row a step", () => {
  const seconds = 10, mix = new Float64Array(blockCount(seconds)).fill(.01), ambience = new Float64Array(blockCount(seconds)), music = new Float64Array(blockCount(seconds));
  // The room runs to 4 s and stops at the cut; the music falls 10 dB at the cut at 7 s.
  ambience.fill(1e-4, 0, 400); music.fill(1e-3, 0, 700); music.fill(1e-4, 700);
  const laid = { kinds: new Map([["ambience" as const, ambience], ["music" as const, music]]), unread: new Set(["dialogue" as const]) };
  const joins = [{ shot: 2, atSec: 4, name: "Shot 2 (The close)" }, { shot: 3, atSec: 7, name: "Shot 3" }, { shot: 4, atSec: 10, name: "Shot 4" }];
  const { sound, findings } = reviewSound(mix, laid, joins, { fromSec: 0, toSec: seconds }, 2.5);
  assert.equal(sound.from, "cut"); assert.deepEqual(sound.unread, ["dialogue"]);
  // A join at the window's very end is no join of this window.
  assert.deepEqual(sound.joins, [
    { shot: 2, atSec: 4, before: { mix: -20, ambience: -40, music: -30 }, after: { mix: -20, ambience: null, music: -30 } },
    { shot: 3, atSec: 7, before: { mix: -20, ambience: null, music: -30 }, after: { mix: -20, ambience: null, music: -40 } },
  ]);
  assert.deepEqual(findings, ["Shot 2 (The close): the ambience stops at the cut into it, at 4 s.", "Shot 3: the music drops 10 dB at the cut into it, at 7 s (-30 to -40 dB)."]);
  // A row is the step's mean power: from 2.5 s the room plays for 1.5 s of 2.5, 2.2 dB under its own level.
  assert.deepEqual(sound.levels!.rows.map(row => [row.atSec, row.ambience]), [[0, -40], [2.5, -42.2], [5, null], [7.5, null]]);
  // A film with no cut record: the mix alone, and nothing said of rooms or songs.
  const alone = reviewSound(mix, null, joins, { fromSec: 0, toSec: seconds }, undefined);
  assert.equal(alone.sound.from, "mix"); assert.deepEqual(alone.sound.joins[0], { shot: 2, atSec: 4, before: { mix: -20 }, after: { mix: -20 } });
  assert.equal(alone.sound.levels, undefined); assert.deepEqual(alone.findings, []);
});

test("a join or a row a hair inside the window's end is none of it, to the millisecond the receipt keeps", () => {
  const mix = new Float64Array(blockCount(10.0003)).fill(.01);
  const { sound } = reviewSound(mix, null, [{ shot: 2, atSec: 9.9999, name: "Shot 2" }, { shot: 3, atSec: 5, name: "Shot 3" }], { fromSec: 0, toSec: 10.0003 }, 1);
  assert.deepEqual(sound.joins.map(join => join.shot), [3]);
  assert.deepEqual(sound.levels!.rows.map(row => row.atSec), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("a level over time is refused past 400 rows, saying how long a window fits the step", () => {
  assert.equal(levelProfileRefusal(100, .25), null);
  assert.equal(levelProfileRefusal(100.25, .25), "A level over time holds at most 400 rows: at 0.25 s, name a window of at most 100 s, or a longer step.");
});

const stream = (channels: number): AgentMediaInventory["streams"][number] => ({ index: 0, kind: "audio", codec: "pcm", sampleRate: 48000, channels, durationSec: 30, startTimeSec: 0 });

test("each kind of sound is measured as it was laid, at its gain and fade, without speech's dip; a kind with a clip that cannot be read is unread", async () => {
  // A plan with a room under speech that ducks it 12 dB, music at -6 dB fading out over its last second, and a line whose file has changed.
  const plan = {
    audio: [
      { path: "artifacts/room.wav", startSec: 0, endSec: 4, gainDb: 0, role: "ambience", sourceInSec: 2 },
      { path: "artifacts/song.wav", startSec: 1, endSec: 4, gainDb: -6, role: "music", sourceInSec: 0, fadeOut: { startSec: 3, durationSec: 1 } },
      { path: "productions/saltlight/performances/pf_line/line.wav", startSec: 1, endSec: 2, gainDb: 0, role: "dialogue", sourceInSec: 0 },
    ],
    mix: { speechFirst: true, duckingDb: -12, lookAheadMs: 0, releaseMs: 0, limiterCeilingDb: -1 }, speech: [{ startSec: 1, endSec: 2 }],
  } as unknown as RenderPlan;
  const bundle = { artifacts: [{ id: "ar_room", file: "room.wav" }, { id: "ar_song", file: "song.wav" }] } as never;
  const reads: Array<[string, number, number, number]> = [];
  const decode: LongDecode = async (path, read, startSec, endSec, format, _signal, each) => {
    reads.push([path, startSec, endSec, format.channels]);
    each(constant(.5, endSec - startSec, format.channels));
  };
  // Each source is read from a contained snapshot of its own, checked against the hash its identity names.
  const dir = await tempDir("arke-review-sound-"), files: Record<string, Buffer> = { "artifacts/room.wav": Buffer.from("ROOM"), "artifacts/song.wav": Buffer.from("SONG") };
  await mkdir(join(dir, "artifacts"), { recursive: true });
  for (const [path, bytes] of Object.entries(files)) await writeFile(join(dir, path), bytes);
  const hashOf = (bytes: Buffer) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const resolve = async (source: { kind: string; id?: string }) => {
    if (source.kind === "performance") throw new Error("That immutable performance's media is unavailable.");
    const path = source.id === "ar_room" ? "artifacts/room.wav" : "artifacts/song.wav";
    return { id: source.id!, path, expectedHash: hashOf(files[path]!), startSec: 0, endSec: null };
  };
  const tools = { probe: async () => ({ durationSec: 30, streams: [stream(2)] }) };
  const laid = await laidKinds({ worldDir: dir, bundle, productionId: "saltlight", plan, fromSec: 0, toSec: 4 }, tools as never, decode, resolve as never, new AbortController().signal);
  assert.deepEqual([...laid.unread], ["dialogue"]); assert.deepEqual([...laid.kinds.keys()].sort(), ["ambience", "music"]);
  // Read from where each clip is in its source: the room from 2 s in, the song from its start.
  assert.deepEqual(reads.map(([path, from, to, channels]) => [path.endsWith(".wav"), from, to, channels]), [[true, 2, 6, 2], [true, 0, 3, 2]]);
  const room = laid.kinds.get("ambience")!, song = laid.kinds.get("music")!;
  // The room under the line is laid at its own level: the dip under speech is not the room's.
  assert.equal(levelOver(room, 1.2, 1.8), -6); assert.equal(levelOver(room, 0, .9), -6);
  // The song at -6 dB, and falling through its fade.
  assert.equal(levelOver(song, 1.5, 2.5), -12); assert.ok(levelOver(song, 3.5, 3.9)! < -18, String(levelOver(song, 3.5, 3.9)));
  // A film in one channel is measured as it was folded: every source read in one channel too.
  reads.length = 0;
  await laidKinds({ worldDir: dir, bundle, productionId: "saltlight", plan, fromSec: 0, toSec: 4, filmChannels: 1 }, tools as never, decode, resolve as never, new AbortController().signal);
  assert.deepEqual(reads.map(([, , , channels]) => channels), [1, 1]);
  // A source whose bytes are not the ones its identity names is unread, never measured.
  await writeFile(join(dir, "artifacts/song.wav"), Buffer.from("CHANGED"));
  const changed = await laidKinds({ worldDir: dir, bundle, productionId: "saltlight", plan, fromSec: 0, toSec: 4 }, tools as never, decode, resolve as never, new AbortController().signal);
  assert.deepEqual([...changed.unread].sort(), ["dialogue", "music"]); assert.deepEqual([...changed.kinds.keys()], ["ambience"]);
});

/*
 * A source whose sound stream gives no length, in a file that does: its clip runs past it, and the
 * export pads the rest with silence. Asked for the whole clip, the decoder refused the short read
 * and the whole kind went unread (codex on PR 3370).
 */
test("a source whose stream gives no length is read to the file's end, and the rest of its clip is silence", async () => {
  const plan = { audio: [{ path: "artifacts/room.wav", startSec: 0, endSec: 4, gainDb: 0, role: "ambience", sourceInSec: 2 }],
    mix: { speechFirst: false, duckingDb: -12, lookAheadMs: 0, releaseMs: 0, limiterCeilingDb: -1 }, speech: [] } as unknown as RenderPlan;
  const bytes = Buffer.from("ROOM"), dir = await tempDir("arke-review-sound-");
  await mkdir(join(dir, "artifacts"), { recursive: true }); await writeFile(join(dir, "artifacts/room.wav"), bytes);
  const resolve = async () => ({ id: "ar_room", path: "artifacts/room.wav", expectedHash: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, startSec: 0, endSec: null });
  // Three seconds of sound in all; the decoder refuses a read past them, as FFmpeg's coverage check does.
  const reads: Array<[number, number]> = [];
  const decode: LongDecode = async (_path, _stream, startSec, endSec, format, _signal, each) => {
    if (endSec > 3.05) throw new Error("Decoded audio does not cover the requested interval");
    reads.push([startSec, endSec]); each(constant(.5, endSec - startSec, format.channels));
  };
  const tools = { probe: async () => ({ durationSec: 3, streams: [{ ...stream(2), durationSec: null }] }) };
  const laid = await laidKinds({ worldDir: dir, bundle: { artifacts: [{ id: "ar_room", file: "room.wav" }] } as never, productionId: "saltlight", plan, fromSec: 0, toSec: 4 },
    tools as never, decode, resolve as never, new AbortController().signal);
  assert.deepEqual([...laid.unread], []); assert.deepEqual(reads, [[2, 3]]);
  const room = laid.kinds.get("ambience")!;
  assert.equal(levelOver(room, 0, .9), -6); assert.equal(levelOver(room, 1.1, 4), null, "past the source's end, the clip is silence");
});
