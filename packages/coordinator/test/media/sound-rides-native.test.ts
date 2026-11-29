import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { audioLevelAt, buildCanonicalAudioGraph, buildRenderPlan, DEFAULT_MIX, newId, productionFrameRate, ProductionTimelineSchema, ROOM, SOUND_TAME, storyTimelineFingerprint,
  type ExportPlan, type RenderAudioItem, type TimelineCommand } from "@arke-studio/contracts";
import { createAgentMediaTools } from "../../src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { measureTimelineSound } from "../../src/productions/timeline-sound.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";

/**
 * Rides, a tamed room and every line of a track at one loudness, on real FFmpeg (SPEC-038 R-80..R-89).
 * What a stand-in decoder cannot show: that the export's graph plays a ridden track at the level
 * `audioLevelAt` states (the function the Viewer sets its gain to) through every ramp, that a room
 * measured by the real decoder pulls its own clunks down and is laid at its figure, and that sixty
 * lines set in one command each play at the figure in the export's own mix.
 */

const ffmpeg = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const media = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" }), tools = createAgentMediaTools(media);
const signal = () => new AbortController().signal;
const version = await media.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;

async function run(args: string[]): Promise<Uint8Array> {
  const result = await media.run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", ...args], {
    signal: signal(), timeoutMs: 120000, maxStdoutBytes: 64 * 1024 * 1024, maxStderrBytes: 16384,
  });
  assert.equal(result.code, 0, result.stderr); return result.stdout;
}

const RATE = 48000, TONE = 0.5, HEARD = TONE / Math.SQRT2, PRODUCTION = "saltlight", AT = "2026-11-29T12:00:00.000Z";
type Mix = Pick<ExportPlan, "audio" | "mix" | "speech" | "totalSec">;

/** The mix's left channel, read before the limiter, which is transparent here and delays what it passes. */
async function heard(plan: Mix, paths: string[] = plan.audio.map(clip => clip.path)): Promise<Float32Array> {
  const graph = buildCanonicalAudioGraph(plan, paths);
  graph.filters[graph.filters.length - 1] = `${graph.preLimiter}[aout]`;
  const bytes = await run([...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-ar", String(RATE), "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"]);
  const both = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return both.filter((_, index) => index % 2 === 0);
}

/** The mix written to a file, limiter and all, as the export writes it, so the real meter can read it. */
async function mixed(plan: Mix, paths: string[], out: string): Promise<void> {
  const graph = buildCanonicalAudioGraph(plan, paths);
  await run(["-y", ...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-ar", String(RATE), "-c:a", "pcm_s16le", out]);
}

/** The level over `spanSec` around `sec`; a fiftieth of a second is whole cycles of the 400 Hz tone, so a steady level measures exactly. */
function rms(samples: Float32Array, sec: number, spanSec = .02): number {
  const half = Math.round(spanSec * RATE / 2), from = Math.max(0, Math.round(sec * RATE) - half), window = samples.slice(from, from + 2 * half);
  return Math.sqrt(window.reduce((sum, value) => sum + value * value, 0) / window.length);
}

/** A world holding these sound files as artifacts, a still under them on the Picture track, and a way to send it commands. */
async function world(dir: string, sounds: Array<{ name: string; make: string[] }>) {
  const made = [];
  for (const sound of sounds) {
    const path = join(dir, `${sound.name}.wav`);
    await run(["-y", ...sound.make, path]);
    made.push({ ...sound, path, id: newId("ar"), bytes: await readFile(path) });
  }
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT }); closeOnCleanup(() => store.close());
  await store.commit({ kind: "media-fixture", source: "test", files: made.flatMap(sound => [
    { path: `artifacts/${sound.name}.wav`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: sound.bytes.toString("base64") },
    { path: `artifacts/${sound.name}.json`, action: "create" as const, baseHash: null, content: JSON.stringify({ id: sound.id, kind: "audio", file: `${sound.name}.wav`,
      hash: `sha256:${createHash("sha256").update(sound.bytes).digest("hex")}`, links: [], origin: { by: "user" }, created: AT }) },
  ]) });
  const production = () => store.getBundle().productions.find(value => value.meta.id === PRODUCTION)!, still = store.getBundle().artifacts.find(value => value.kind === "board")!;
  const read = async () => ProductionTimelineSchema.parse(JSON.parse(await readFile(join(store.dir, "productions", PRODUCTION, "timeline.json"), "utf8")));
  let first = true;
  const send = async (commands: TimelineCommand[]) => {
    const write = { kind: "commands" as const, baseRevision: first ? null : (await read()).revision, sourceFingerprint: storyTimelineFingerprint(production()), commands };
    first = false;
    return applyHumanTimelineCommand(store, PRODUCTION, write);
  };
  const rate = productionFrameRate(production().meta);
  await send([{ kind: "place", trackId: "tr_picture", clip: { id: "cl_still", startFrame: 0, durationFrames: 30 * rate, sourceInFrames: 0, source: { kind: "artifact", artifactId: still.id, label: "Still" } } }]);
  const plan = async () => {
    const planned = buildRenderPlan({ production: production(), artifacts: store.getBundle().artifacts, timeline: { status: "ready", timeline: await read() }, scope: { kind: "production" }, preset: "review-cut" });
    if (!planned.ok) assert.fail(planned.reason);
    return planned.plan;
  };
  return { store, sounds: made, send, read, plan, rate, at: (item: RenderAudioItem) => join(store.dir, item.path) };
}

test("the export rides a track at the plan's level: up and down its ramps in decibels, rides adding, under a duck and through a fade", { skip: !available }, async () => {
  const dir = await tempDir("arke-sound-rides-");
  const tone = join(dir, "tone.wav");
  await run(["-y", "-f", "lavfi", "-i", `aevalsrc=${TONE}*sin(2*PI*400*t):s=${RATE}:d=8`, "-c:a", "pcm_f32le", tone]);
  // The table's song: up 10 dB from 1 s, full at 1.5 s, back down from 5 s to 6 s; a dip of 3 dB inside it; and a line from 4.2 s that ducks it.
  const mix = { ...DEFAULT_MIX }, speech = [{ startSec: 4.2, endSec: 4.6 }];
  const song: RenderAudioItem = { path: tone, clipId: "cl_song", startSec: 0, endSec: 8, gainDb: -6, role: "music", sourceInSec: 0,
    rides: [{ startSec: 1, endSec: 6, db: 10, inSec: 0.5, outSec: 1 }, { startSec: 3, endSec: 4, db: -3, inSec: 0.25, outSec: 0.25 }] };
  const film = await heard({ audio: [song], totalSec: 8, mix, speech });
  assert.equal(film.length, 8 * RATE, "a ride changes no length");
  // Away from the duck's look-ahead and release, which step a decoder's frame at a time as they always have (2.5); the ride steps 64 samples at a time.
  for (const sec of [0.5, 1.1, 1.25, 1.4, 2, 3.05, 3.125, 3.5, 3.9, 4.3, 4.5, 5.25, 5.5, 5.75, 5.95, 6.5, 7.5]) {
    const want = HEARD * audioLevelAt({ mix, speech }, song, sec), got = rms(film, sec);
    assert.ok(Math.abs(got - want) <= want * 0.025 + 0.0005, `at ${sec}s the export plays ${got.toFixed(5)}, the plan says ${want.toFixed(5)}`);
  }
  const db = (sec: number) => 20 * Math.log10(rms(film, sec) / HEARD);
  // The script's own figures: a ramp is a straight line of decibels, so halfway up a 10 dB rise is 5 dB up, not 0.5 of the amplitude.
  assert.ok(Math.abs(db(0.5) + 6) < 0.05 && Math.abs(db(2) - 4) < 0.05, `the song at its gain, then 10 dB over it: ${db(0.5).toFixed(2)}, ${db(2).toFixed(2)}`);
  assert.ok(Math.abs(db(1.25) - -1) < 0.15, `halfway up the rise it is 5 dB up: ${db(1.25).toFixed(2)}`);
  assert.ok(Math.abs(db(3.5) - 1) < 0.05, `the dip inside the rise: 10 less 3, ${db(3.5).toFixed(2)}`);
  assert.ok(Math.abs(db(4.4) - -5) < 0.05, `the duck under the line on top of the rise: -6 + 10 - 9, ${db(4.4).toFixed(2)}`);
  assert.ok(Math.abs(db(5.5) - -1) < 0.15, `halfway down the fall it is 5 dB up: ${db(5.5).toFixed(2)}`);
  // With an even-power fade at its head as well, the fade and the ride multiply in the one stage.
  const faded: RenderAudioItem = { ...song, fadeIn: { startSec: 0, durationSec: 2, power: true } }, both = await heard({ audio: [faded], totalSec: 8, mix, speech: [] });
  for (const sec of [0.5, 1.25, 1.75, 3.5]) {
    const want = HEARD * audioLevelAt({ mix, speech: [] }, faded, sec), got = rms(both, sec);
    assert.ok(Math.abs(got - want) <= want * 0.03 + 0.0005, `with a fade, at ${sec}s the export plays ${got.toFixed(5)}, the plan says ${want.toFixed(5)}`);
  }
});

test("a ride set in the Cut is heard in the export where it was set, and a dip of 5 dB lets a line through", { skip: !available }, async () => {
  const dir = await tempDir("arke-sound-rides-");
  const w = await world(dir, [{ name: "song", make: ["-f", "lavfi", "-i", `aevalsrc=${TONE}*sin(2*PI*400*t):s=${RATE}:d=12`, "-c:a", "pcm_s16le"] }]);
  const [song] = w.sounds, rate = w.rate;
  const frames = (seconds: number) => Math.round(seconds * rate);
  await w.send([{ kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
    { kind: "place", trackId: "tr_music", clip: { id: "cl_song", startFrame: 0, durationFrames: frames(12), sourceInFrames: 0, source: { kind: "artifact", artifactId: song!.id, label: "Song" }, gainDb: -6 } },
    { kind: "sound-ride", trackId: "tr_music", rideId: "rd_montage", ride: { startFrame: frames(2), durationFrames: frames(6), db: 10, inFrames: frames(.5), outFrames: frames(1) } },
    { kind: "sound-ride", trackId: "tr_music", rideId: "rd_goodnight", ride: { startFrame: frames(9), durationFrames: frames(2), db: -5, inFrames: frames(.25), outFrames: frames(.25) } }]);
  const plan = await w.plan(), item = plan.audio.find(value => value.clipId === "cl_song")!;
  assert.equal(item.rides?.length, 2, "the plan carries both rides on the song's item");
  const film = await heard({ audio: [item], totalSec: plan.totalSec, mix: plan.mix, speech: plan.speech }, [w.at(item)]);
  const db = (sec: number) => 20 * Math.log10(rms(film, sec, .1) / HEARD);
  for (const [sec, want] of [[1, -6], [2.25, -1], [4, 4], [7.5, -1], [8.5, -6], [10, -11], [11.5, -6]] as const) {
    assert.ok(Math.abs(db(sec) - want) < 0.15, `at ${sec}s the song plays ${db(sec).toFixed(2)} dB, the ride says ${want}`);
  }
});

test("a room laid tamed pulls its own clunks down to its median and 4 dB, and is laid at its figure measured through them", { skip: !available }, async () => {
  const dir = await tempDir("arke-sound-tame-");
  // A kitchen's hum, and a clunk far over it a quarter second long at 3, 6, 9 and 11.5 s of the file: wherever the pieces fall, some play one.
  const CLUNKS = [3, 6, 9, 11.5];
  const w = await world(dir, [{ name: "kitchen", make: ["-f", "lavfi", "-i", `anoisesrc=color=pink:amplitude=0.04:seed=4:r=${RATE}:d=14`,
    "-f", "lavfi", "-i", `aevalsrc=0.45*sin(2*PI*180*t)*(${CLUNKS.map(at => `between(t\\,${at}\\,${at + .25})`).join("+")}):s=${RATE}:d=14`,
    "-filter_complex", "[0:a][1:a]amix=inputs=2:normalize=0[a]", "-map", "[a]", "-c:a", "pcm_s16le"] }]);
  const [kitchen] = w.sounds, rate = w.rate;
  const room = (tame: boolean): TimelineCommand => ({ kind: "lay-room", clipId: tame ? "cl_tamed" : "cl_plain", trackIds: tame ? ["tr_t1", "tr_t2"] : ["tr_p1", "tr_p2"],
    sources: [{ artifactId: kitchen!.id, label: "Kitchen" }], startFrame: tame ? 0 : 14 * rate, durationFrames: 12 * rate, lufs: -30, seed: 5, ...(tame ? { tame: true as const } : {}) }) as TimelineCommand;
  const [tamed] = await measureTimelineSound(w.store, PRODUCTION, [room(true)], tools, signal()), [plain] = await measureTimelineSound(w.store, PRODUCTION, [room(false)], tools, signal());
  if (tamed!.kind !== "lay-room" || plain!.kind !== "lay-room") assert.fail("rooms");
  const tame = tamed.sources[0]!.tame!;
  // The clunks, found by the real decoder, each pulled down over its own step and the step either side.
  assert.equal(tame.dips.length, CLUNKS.length, JSON.stringify(tame));
  for (const [index, at] of CLUNKS.entries()) {
    const [from, to, depth] = tame.dips[index]!;
    assert.ok(from <= at - SOUND_TAME.stepSec && from >= at - 2 * SOUND_TAME.stepSec - .01 && to >= at + 2 * SOUND_TAME.stepSec && to <= at + 3 * SOUND_TAME.stepSec + .01, `the clunk at ${at}s: ${from}–${to}`);
    assert.ok(depth < -6, `pulled down ${depth} dB`);
  }
  // Measured through its dips, the hum is what sets the room's figure; with the clunks in it, they did.
  assert.ok(tamed.sources[0]!.measuredLufs! < plain.sources[0]!.measuredLufs! - 1, `tamed ${tamed.sources[0]!.measuredLufs} LUFS, as it was ${plain.sources[0]!.measuredLufs}`);
  await w.send([tamed, plain]);

  const plan = await w.plan(), pieces = (prefix: string) => plan.audio.filter(item => item.clipId?.startsWith(prefix));
  assert.ok(pieces("cl_tamed-").every(item => item.ducks === false) && pieces("cl_tamed-").some(item => (item.rides?.length ?? 0) > 0), "the plan carries the pieces' dips as rides");
  for (const [prefix, offset] of [["cl_tamed-", 0], ["cl_plain-", 14]] as const) {
    const audio = pieces(prefix), out = join(dir, `${prefix}.wav`);
    await mixed({ audio, totalSec: plan.totalSec, mix: plan.mix, speech: [] }, audio.map(w.at), out);
    // Where each clunk lands in the film, in the middle of a piece, away from the joins where two pieces cross.
    const landed = audio.flatMap(item => CLUNKS.map(at => item.startSec + at - item.sourceInSec).filter(sec => sec >= item.startSec + ROOM.crossSec && sec + .25 <= item.endSec - ROOM.crossSec));
    const bytes = await run(["-i", out, "-ac", "1", "-ar", String(RATE), "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"]);
    const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const level = (sec: number) => { let sum = 0; for (let i = Math.round(sec * RATE); i < Math.round((sec + .25) * RATE); i++) sum += samples[i]! * samples[i]!; return 10 * Math.log10(sum / (.25 * RATE)); };
    const steps: number[] = [];
    for (let sec = offset + ROOM.crossSec + .3; sec + .25 <= offset + 12 - ROOM.crossSec - .3; sec += .25) steps.push(level(sec));
    const median = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)]!;
    const loudest = Math.max(...landed.map(level)) - median;
    if (prefix === "cl_tamed-") assert.ok(landed.length > 0 && loudest < 5.5, `tamed, the clunks stand ${loudest.toFixed(2)} dB over the room's median`);
    else assert.ok(landed.length > 0 && loudest > 12, `untamed, they stand ${loudest.toFixed(2)} dB over it`);
    // And the tamed room is at the figure asked for, measured by the real meter over its middle.
    if (prefix === "cl_tamed-") {
      const stream = (await tools.probe(out, signal())).streams.find(value => value.kind === "audio")!;
      const loud = (await tools.loudness!(out, stream, offset + ROOM.crossSec + .3, offset + 12 - ROOM.crossSec - .3, signal())).integratedLufs!;
      assert.ok(Math.abs(loud + 30) <= 1, `the tamed room plays at ${loud} LUFS, asked for -30`);
    }
  }
});

test("every line on a track set to one loudness in one command plays at that figure in the export's own mix, one channel or two", { skip: !available }, async () => {
  const dir = await tempDir("arke-sound-lines-");
  // Three speakers' lines a few seconds apart at three levels: one recorded at 24 kHz in one channel, two in stereo.
  const voice = (amplitude: number, seed: number) => `anoisesrc=color=pink:amplitude=${amplitude}:seed=${seed}:r=${RATE}:d=10`;
  const shaped = (from: number, to: number) => `volume='between(t\\,${from}\\,${to})*(0.6+0.4*sin(2*PI*3*t))':eval=frame`;
  const w = await world(dir, [
    { name: "tunde", make: ["-f", "lavfi", "-i", voice(0.6, 1), "-af", `${shaped(1, 3.5)},aresample=24000`, "-ac", "1", "-c:a", "pcm_s16le"] },
    { name: "ade", make: ["-f", "lavfi", "-i", voice(0.35, 2), "-af", shaped(2, 4.5), "-ac", "2", "-c:a", "pcm_s16le"] },
    { name: "ife", make: ["-f", "lavfi", "-i", voice(0.9, 3), "-af", shaped(0.5, 3), "-ac", "2", "-c:a", "pcm_s16le"] },
  ]);
  const [tunde, ade, ife] = w.sounds, rate = w.rate;
  const line = (id: `cl_${string}`, artifactId: string, startSec: number, inSec: number, seconds: number): TimelineCommand => ({ kind: "place", trackId: "tr_voice",
    clip: { id, startFrame: Math.round(startSec * rate), durationFrames: Math.round(seconds * rate), sourceInFrames: Math.round(inSec * rate), source: { kind: "artifact", artifactId, label: id.slice(3) } } });
  await w.send([{ kind: "add-track", trackId: "tr_voice", trackKind: "dialogue", name: "Voice" },
    line("cl_tunde", tunde!.id, 1, 1, 2.5), line("cl_ade", ade!.id, 5, 2, 2.5), line("cl_ife", ife!.id, 9, 0.5, 2.5)]);
  const notes: string[] = [];
  const measured = await measureTimelineSound(w.store, PRODUCTION, [{ kind: "match-loudness", trackId: "tr_voice", lufs: -16.7 }], tools, signal(), notes);
  const [setting] = measured;
  assert.deepEqual([setting!.kind === "match-loudness" ? setting!.gains?.map(gain => gain.clipId) : null, notes], [["cl_tunde", "cl_ade", "cl_ife"], []], "one command, each line's gain in it");
  await w.send(measured);
  const plan = await w.plan(), audio = plan.audio.filter(item => ["cl_tunde", "cl_ade", "cl_ife"].includes(item.clipId ?? "")), out = join(dir, "lines.wav");
  assert.equal(audio.length, 3);
  await mixed({ audio, totalSec: plan.totalSec, mix: plan.mix, speech: [] }, audio.map(w.at), out);
  const stream = (await tools.probe(out, signal())).streams.find(value => value.kind === "audio")!;
  for (const item of audio) {
    const loud = (await tools.loudness!(out, stream, item.startSec, item.endSec, signal())).integratedLufs!;
    assert.ok(Math.abs(loud + 16.7) <= 0.3, `${item.clipId} plays at ${loud} LUFS in the export, asked for -16.7`);
  }
});

test("a tamed line set to a loudness plays at its figure, measured through its own dips: beside the same line untamed on one track, and alone", { skip: !available }, async () => {
  const dir = await tempDir("arke-sound-tamed-lines-");
  // A voice for seven seconds with a thump far over it from 3 s to 3.5 s of the file, which the tame pulls down.
  const w = await world(dir, [{ name: "line", make: ["-f", "lavfi", "-i", `anoisesrc=color=pink:amplitude=0.3:seed=7:r=${RATE}:d=7`,
    "-f", "lavfi", "-i", `aevalsrc=0.6*sin(2*PI*180*t)*between(t\\,3\\,3.5):s=${RATE}:d=7`,
    "-filter_complex", "[0:a]volume='0.6+0.4*sin(2*PI*3*t)':eval=frame[voice];[voice][1:a]amix=inputs=2:normalize=0[a]", "-map", "[a]", "-ac", "2", "-c:a", "pcm_s16le"] }]);
  const [line] = w.sounds, rate = w.rate;
  // The same six seconds of it twice on one track, the thump in both, and one of the two tamed.
  const place = (id: `cl_${string}`, startSec: number): TimelineCommand => ({ kind: "place", trackId: "tr_voice", clip: { id, startFrame: Math.round(startSec * rate),
    durationFrames: Math.round(6 * rate), sourceInFrames: Math.round(0.5 * rate), source: { kind: "artifact", artifactId: line!.id, label: id.slice(3) } } });
  await w.send([{ kind: "add-track", trackId: "tr_voice", trackKind: "dialogue", name: "Voice" }, place("cl_kept", 1), place("cl_tamed", 9)]);
  await w.send(await measureTimelineSound(w.store, PRODUCTION, [{ kind: "sound-tame", clipId: "cl_tamed", on: true }], tools, signal()));

  const notes: string[] = [];
  const [every] = await measureTimelineSound(w.store, PRODUCTION, [{ kind: "match-loudness", trackId: "tr_voice", lufs: -22 }], tools, signal(), notes);
  if (every?.kind !== "match-loudness" || every.gains === undefined) assert.fail("one command, carrying each line's gain");
  const gain = (clipId: string) => every.gains!.find(value => value.clipId === clipId)!.gainDb;
  // Through its dips the tamed line is quieter than the same stretch with its thump, so it takes more to reach the figure.
  // Measured without them, both took -6.2 dB, and the tamed one played at -34.9 LUFS for -22.
  assert.ok(gain("cl_tamed") > gain("cl_kept") + 3, `the tamed line takes ${gain("cl_tamed")} dB, the line as it was ${gain("cl_kept")} dB`);
  assert.deepEqual(notes, []);
  await w.send([every]);

  const plays = async (lufs: number, clipIds: string[]) => {
    const plan = await w.plan(), audio = plan.audio.filter(item => clipIds.includes(item.clipId ?? "")), out = join(dir, `lines${lufs}.wav`);
    assert.equal(audio.length, clipIds.length);
    await mixed({ audio, totalSec: plan.totalSec, mix: plan.mix, speech: [] }, audio.map(w.at), out);
    const stream = (await tools.probe(out, signal())).streams.find(value => value.kind === "audio")!;
    for (const item of audio) {
      const loud = (await tools.loudness!(out, stream, item.startSec, item.endSec, signal())).integratedLufs!;
      assert.ok(Math.abs(loud - lufs) <= 0.3, `${item.clipId} plays at ${loud} LUFS in the export, asked for ${lufs}`);
    }
  };
  await plays(-22, ["cl_kept", "cl_tamed"]);
  // One clip set alone is measured the same way, through its dips.
  const [alone] = await measureTimelineSound(w.store, PRODUCTION, [{ kind: "match-loudness", clipId: "cl_tamed", lufs: -25 }], tools, signal());
  assert.equal(alone!.kind, "set-clip-gain");
  await w.send([alone!]);
  await plays(-25, ["cl_tamed"]);
});
