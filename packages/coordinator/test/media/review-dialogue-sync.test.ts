import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import { buildRenderPlan, DEFAULT_MIX, defaultExportPreset, deriveCut, storyTimelineFingerprint, type AgentMediaSource, type RenderAudioItem, type TimelineClip } from "@arke-studio/contracts";
import { writeSpeechWav } from "../../src/audio/speech-wav.js";
import { createAgentMediaTools, type AgentMediaTools } from "../../src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { dialogueSyncReader } from "../../src/world-chat/review-dialogue-sync.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const runner = createNodeMediaProcessRunner({ ffmpeg: process.env["ARKE_FFMPEG"] ?? "ffmpeg", ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const signal = new AbortController().signal;
const version = await runner.run("ffmpeg", ["-version"], { signal, timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
if (process.env["ARKE_AGENT_MEDIA_NATIVE_REQUIRED"] === "1") assert.equal(version.code, 0, "Dialogue comparison requires FFmpeg");

test("a storyboard shot uses its export-selected immutable take, clip trim, and actual overlapping film interval", async () => {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  const original = store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const entry = deriveCut(original).entries.find(item => item.media && item.takeId)!;
  assert.ok(entry.media && entry.takeId);
  const file = entry.media.path, bytes = Buffer.from("Selected take fixture"), hash = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  await writeFile(join(dir, file), bytes);
  const clip: TimelineClip = { id: "cl_selected", startFrame: 24, durationFrames: 96, sourceInFrames: 12, audio: "mute",
    source: { kind: "shot", sceneNumber: entry.sceneNumber, shotNumber: entry.shot.number, shotId: entry.shot.id, label: entry.label } };
  await applyHumanTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(original),
    commands: [{ kind: "place", trackId: "tr_picture", clip }] });
  const bundle = store.getBundle(), production = bundle.productions.find(item => item.meta.id === "saltlight")!;
  assert.ok(production.timeline?.status === "ready");
  const planned = buildRenderPlan({ production, artifacts: bundle.artifacts, timeline: production.timeline, scope: { kind: "production" }, preset: defaultExportPreset(production.meta) });
  assert.ok(planned.ok);
  const plan = { ...planned.plan, audio: [{ path: file, role: "dialogue" as const, startSec: 2, endSec: 4, sourceInSec: .25, gainDb: 0 }] };
  const sources: AgentMediaSource[] = [];
  let croppedHead = 0;
  const voice = Float32Array.from({ length: 2 * 16000 }, (_, i) => Math.sin(i * .09) * (.1 + .5 * Math.sin(i * .0004) ** 4));
  const tools: AgentMediaTools = { ...createAgentMediaTools(runner), probe: async () => ({ durationSec: 6, streams: [{ index: 0, kind: "audio", codec: "fixture", durationSec: 6, startTimeSec: 0 }] }),
    monoAudio: async (_path, _stream, from, to) => {
      assert.ok(Math.abs(from - ((entry.media!.inSec ?? 0) + 1.5 + croppedHead)) < 1e-6);
      assert.ok(Math.abs(to - from - (2 - croppedHead)) < 1e-6); return voice.subarray(0, Math.round((2 - croppedHead) * 16000));
    }, dialoguePcm: async window => {
      assert.equal(window.audio[0]!.deliverySourceInSec, .25, "the review carries the delivery's original source seek");
      assert.ok(Math.abs(window.audio[0]!.sourceInSec - (.25 + croppedHead)) < 1e-6); assert.equal(window.audio[0]!.startSec, 0);
      assert.ok(Math.abs(window.totalSec - (2 - croppedHead)) < 1e-6); return voice.subarray(0, Math.round((2 - croppedHead) * 16000));
    } };
  const resolve = async (source: AgentMediaSource) => { sources.push(source); return { id: "selected", path: file, expectedHash: hash, startSec: 0, endSec: 6 }; };
  const read = dialogueSyncReader(dir, bundle, "saltlight", plan, 24, 1, 5, tools, resolve)!;
  const result = await read({ clip: { ...clip, startSec: 1 }, startSec: 1, endSec: 5 }, signal);
  assert.deepEqual(result, { status: "measured", source: { kind: "production-take", productionId: "saltlight", takeId: entry.takeId },
    sourceHash: hash, range: { startSec: 2, endSec: 4 }, lagSec: 0, correlation: 1, follows: true });
  assert.deepEqual(sources[0], result.status === "measured" && result.source);
  croppedHead = .4;
  const clipped = await read({ clip: { ...clip, startSec: 1 }, startSec: 2.4, endSec: 4 }, signal);
  assert.equal(clipped.status, "measured");
});

test("isolated dialogue renders trim, delay, gain and fades and sums overlapping waveforms before measurement", { skip: version.code !== 0 }, async () => {
  const dir = await tempDir("arke-isolated-dialogue-"), voice = join(dir, "voice.wav"), inverse = join(dir, "inverse.wav");
  const rate = 16000;
  const samples = Float32Array.from({ length: rate * 2 }, (_, i) => i < rate / 2 ? 0 : .4 * Math.sin(2 * Math.PI * 320 * i / rate));
  await writeFile(voice, writeSpeechWav({ rate, samples }));
  await writeFile(inverse, writeSpeechWav({ rate, samples: samples.map(value => -value / 2) }));
  const first: RenderAudioItem = { path: "voice.wav", role: "dialogue", sourceInSec: .5, startSec: .25, endSec: 1, gainDb: -20 * Math.log10(2),
    fadeIn: { startSec: .25, durationSec: .1 } };
  const second: RenderAudioItem = { path: "inverse.wav", role: "dialogue", sourceInSec: .75, startSec: .5, endSec: .75, gainDb: 0 };
  const tools = createAgentMediaTools(runner);
  const audio = await tools.dialoguePcm!({ audio: [first, second], totalSec: 1.25, mix: DEFAULT_MIX, speech: [] }, [voice, inverse], signal);
  const rms = (start: number, end: number) => {
    const slice = audio.subarray(Math.round(start * rate), Math.round(end * rate));
    return Math.sqrt(slice.reduce((power, value) => power + value * value, 0) / slice.length);
  };
  assert.equal(audio.length, 20000);
  assert.ok(rms(.05, .2) < .0001);
  assert.ok(rms(.26, .28) < .06);
  assert.ok(Math.abs(rms(.36, .48) - .2 / Math.SQRT2) < .002);
  assert.ok(rms(.51, .74) < .0001, "equal opposite dialogue cancels in the overlap");
  assert.ok(Math.abs(rms(.77, .98) - .2 / Math.SQRT2) < .002);
  assert.ok(rms(1.02, 1.2) < .0001);
});

test("a dialogue window matches the full render when the same delayed audio stream is placed at different in-points", { skip: version.code !== 0 }, async () => {
  const dir = await tempDir("arke-late-dialogue-"), wave = join(dir, "line.wav"), flac = join(dir, "line.flac"), file = join(dir, "delayed.mkv");
  let seed = 17;
  const samples = Float32Array.from({ length: 48000 * 4 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 2 ** 32 - .5) / 4;
  });
  await writeFile(wave, writeSpeechWav({ rate: 48000, samples }));
  const encode = async (args: string[]) => {
    const result = await runner.run("ffmpeg", ["-v", "error", ...args], { signal, timeoutMs: 15000, maxStdoutBytes: 1024, maxStderrBytes: 4096 });
    assert.equal(result.code, 0, Buffer.from(result.stderr).toString());
  };
  await encode(["-i", wave, "-c:a", "flac", flac]);
  // Common PTS origin 2 s, selected audio starts at 2.6 s. The stream's delay within this file is 0.6 s.
  await encode(["-f", "lavfi", "-i", "color=black:size=32x32:rate=25:duration=5", "-itsoffset", "0.6", "-i", flac,
    "-map", "0:v:0", "-map", "1:a:0", "-c:v", "ffv1", "-c:a", "copy", "-output_ts_offset", "2", file]);
  const tools = createAgentMediaTools(runner), streams = (await tools.probe(file, signal)).streams;
  assert.deepEqual(streams.map(s => s.startTimeSec), [2, 2.6]);
  const item: RenderAudioItem = { path: file, role: "dialogue", sourceInSec: .2, startSec: 0, endSec: 2.5, gainDb: 0 };
  const placements = [item, { ...item, sourceInSec: .8, gainDb: -6 }];
  const plan = { audio: placements, mix: DEFAULT_MIX, speech: [], totalSec: 2.5 };
  const full = await tools.dialoguePcm!(plan, [file, file], signal);
  const startSec = .4, duration = 1;
  const window = placements.map(row => ({ ...row, deliverySourceInSec: row.sourceInSec, sourceInSec: row.sourceInSec + startSec, endSec: duration }));
  const part = await tools.dialoguePcm!({ ...plan, totalSec: duration, audio: window }, [file, file], signal);
  // Only the resampler's filter history differs immediately at the two independently decoded edges.
  assert.deepEqual(part.subarray(80, part.length - 80), full.subarray(6400 + 80, 6400 + part.length - 80));
});
