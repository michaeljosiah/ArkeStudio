import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { createAgentMediaTools, parseAgentMediaProbe } from "../../src/media/agent-media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { qualityInSnapshot } from "../../src/world-chat/media-measure.js";
import { hashDistance, repeatHash } from "../../src/world-chat/cut-repeats.js";
import { decodePng } from "../../src/references/png.js";
import { measureReturnPicture } from "../../src/takes/return-picture.js";
import { measureBoardCuts } from "../../src/takes/board-cuts.js";
import { tempDir } from "../tmp.js";
import { readSpeechWav } from "../../src/audio/speech-wav.js";
import { AnalyzeAudioArgsSchema, buildFfmpegArgs, returnPicture } from "@arke-studio/contracts";
import { compareMusicWindows } from "../../src/media/music-join.js";
import { decodeWav } from "@arke-studio/voice";
const signal = () => new AbortController().signal;
const runner = createNodeMediaProcessRunner({ ffmpeg: process.env["ARKE_FFMPEG"] ?? "ffmpeg", ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const version = await runner.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;
if (process.env["ARKE_AGENT_MEDIA_NATIVE_REQUIRED"] === "1") assert.ok(available, "Agent media acceptance requires FFmpeg");
const tools = createAgentMediaTools(runner);
async function generate(args: string[]) {
  const result = await runner.run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", ...args], { signal: signal(), timeoutMs: 20000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
  assert.equal(result.code, 0, result.stderr);
}
if (process.env["ARKE_PEOPLE_PYTHON"]) test("local OpenCV sees a portrait and standing figures enter and leave the strip (#3827)", async () => {
  const folder = await tempDir("arke-return-people-");
  for (const [file, channel] of [["head-front", "faces"], ["model-sheet-v4", "bodies"]] as const) {
    const image = fileURLToPath(new URL("../../../../fixtures/worlds/the-undersong/references/maren-kest/" + file + ".png", import.meta.url));
    const path = join(folder, file + ".mp4");
    await generate(["-loop", "1", "-framerate", "24", "-i", image, "-frames:v", "48",
      "-vf", "drawbox=color=black:t=fill:enable='lt(n,12)+gte(n,36)'", "-c:v", "mpeg4", "-q:v", "1", path]);
    const mediaHash = "sha256:" + "a".repeat(64);
    const scan = await measureReturnPicture(tools, path, mediaHash, signal());
    assert.ok(scan?.evidence.people);
    const strip = returnPicture({ id: "source", mediaHash, params: { topviewPicture: scan.evidence } }, "film", 24, 2)!;
    assert.deepEqual(strip.samples.filter(s => s.peopleChanged).map(s => s.frame), [12, 36]);
    assert.ok(strip.samples.find(s => s.frame === 24)!.counts![channel] > 0);
    assert.deepEqual(strip.samples[0]!.counts, { faces: 0, bodies: 0 });
    assert.deepEqual(strip.samples.at(-1)!.counts, strip.samples[0]!.counts);

    // One native frame between the regular samples, beside the change of view.
    const edge = join(folder, file + "-edge.mp4");
    await generate(["-loop", "1", "-framerate", "24", "-i", image, "-frames:v", "48",
      "-vf", "drawbox=color=0xababab:t=fill:enable='lt(n,15)',drawbox=color=black:t=fill:enable='gte(n,16)'",
      "-c:v", "mpeg4", "-q:v", "1", edge]);
    const cuts = await measureBoardCuts(tools, edge, signal());
    const checked = await measureReturnPicture(tools, edge, mediaHash, signal(), cuts);
    assert.ok(checked?.evidence.people);
    const index = checked.evidence.samples.findIndex(sample => sample.at === 15 / 24);
    assert.ok(index >= 0 && checked.evidence.people.counts[index]![channel] > 0);
  }
});

test("native return strip catches a figure in the last frame before the measured camera cut (#3827)", { skip: !available }, async () => {
  const folder = await tempDir("arke-return-edge-"), path = join(folder, "cut.mp4");
  await generate(["-f", "lavfi", "-i", "color=c=0x303030:size=160x90:rate=24:duration=2",
    "-vf", "drawbox=x=60:y=10:w=14:h=14:color=0x999999:t=fill:enable='eq(n,32)',drawbox=x=55:y=24:w=24:h=48:color=0x999999:t=fill:enable='eq(n,32)',drawbox=color=0x999999:t=fill:enable='gte(n,33)'",
    "-c:v", "mpeg4", "-q:v", "1", "-video_track_timescale", "12288", path]);
  const cuts = await measureBoardCuts(tools, path, signal());
  assert.deepEqual(cuts?.cuts, [33 / 24]);
  const scan = await measureReturnPicture(tools, path, "sha256:" + "a".repeat(64), signal(), cuts);
  assert.deepEqual(scan?.evidence.samples.filter(s => s.finding), [{ at: 32 / 24, endSec: 33 / 24, finding: "change" }]);
  assert.ok(scan?.evidence.samples.some(s => s.at === 33 / 24 && !s.finding));
});

test("native return strip holds a faint three-frame figure and source frame 35 alone at 24 fps (#3827)", { skip: !available }, async () => {
  const folder = await tempDir("arke-return-frame-"), path = join(folder, "frame.mp4");
  const visible = "enable='between(n,8,10)+eq(n,35)'";
  await generate(["-f", "lavfi", "-i", "color=c=0x707070:size=160x90:rate=24:duration=2",
    "-vf", `drawbox=x=60:y=10:w=12:h=14:color=0x888888:t=fill:${visible},drawbox=x=54:y=24:w=24:h=52:color=0x888888:t=fill:${visible}`,
    "-c:v", "mpeg4", "-q:v", "1", "-video_track_timescale", "12288", path]);
  const mediaHash = "sha256:" + "a".repeat(64);
  const scan = await measureReturnPicture(tools, path, mediaHash, signal());
  assert.ok(scan);
  const strip = returnPicture({ id: "source", mediaHash, params: { topviewPicture: scan.evidence } }, "film", 24, 2);
  assert.deepEqual(strip?.samples.filter(item => item.finding).map(item => [item.frame, item.at, item.endSec]),
    [[8, 8 / 24, 11 / 24], [35, 35 / 24, 36 / 24]]);
});

test("native return strip catches a figure fading in and out beside a closed door at 25 fps (#3827)", { skip: !available }, async () => {
  const folder = await tempDir("arke-return-door-");
  const raw = join(folder, "door.rgb"), path = join(folder, "door.mkv");
  const rgb = Buffer.alloc(64 * 36 * 3 * 25, 40);
  for (let i = 0; i < 25; i++) {
    // A fixed door and handle. Each step of the fade changes the figure by only 32 levels.
    const row = (y: number, x: number, width: number, value: number) => {
      const offset = ((i * 36 + y) * 64 + x) * 3;
      rgb.fill(value, offset, offset + width * 3);
    };
    for (let y = 12; y < 30; y++) row(y, 8, 24, 95);
    row(17, 24, 5, 160);
    // The same silhouette also intrudes for exactly one frame at each edge.
    const level = i === 0 || i === 24 ? 136 : 40 + 32 * Math.max(0, Math.min(i - 4, 3, 19 - i));
    for (let y = 6; y < 12; y++) row(y, 43, 6, level);
    for (let y = 12; y < 31; y++) row(y, 41, 10, level);
  }
  await writeFile(raw, rgb);
  await generate(["-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", "64x36", "-framerate", "25", "-i", raw, "-c:v", "ffv1", path]);
  const scan = await measureReturnPicture(tools, path, "sha256:" + "a".repeat(64), signal());
  assert.ok(scan);
  assert.deepEqual(scan.evidence.samples.filter(item => item.finding), [
    { at: 0, endSec: .04, finding: "change" },
    { at: .2, endSec: .32, finding: "change" }, { at: .68, endSec: .8, finding: "change" },
    { at: .96, endSec: 1, finding: "change" },
  ]);
  assert.ok(scan.evidence.samples.some(item => item.at === .24), "keep the quarter-second sample during the fade");
});
test("native return strip locates a one-frame flash at 25 fps and keeps the last frame (#3827)", { skip: !available }, async () => {
  const folder = await tempDir("arke-return-strip-");
  const rgb = Buffer.alloc(64 * 36 * 3 * 50, 40);
  const frameBytes = 64 * 36 * 3;
  rgb.fill(255, 9 * frameBytes, 10 * frameBytes);
  for (const i of [17, 18, 19]) rgb.fill(230, i * frameBytes, i * frameBytes + 64 * 3 * 5);
  const raw = join(folder, "flash.rgb"), path = join(folder, "flash.mkv");
  await writeFile(raw, rgb);
  await generate(["-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", "64x36", "-framerate", "25", "-i", raw, "-c:v", "ffv1", path]);
  const scan = await measureReturnPicture(tools, path, "sha256:" + "b".repeat(64), signal());
  assert.ok(scan);
  assert.deepEqual(scan.evidence.samples.filter(item => item.finding), [
    { at: .36, endSec: .4, finding: "flash" }, { at: .68, endSec: .8, finding: "flare" },
  ]);
  assert.equal(scan.evidence.samples.at(-1)!.at, 1.96);
  // On a 24 fps Cut the first sample showing the flash is .375 s.
  // Hold the segment's last frame, then exclude the flash at the out-point.
  for (const outSec of [.4, .36]) {
    const output = join(folder, "cut-" + outSec + ".mp4");
    await generate(buildFfmpegArgs({ preset: "review-cut", frameRate: 24, totalSec: .5, audio: [], overlays: [],
      items: [{ type: "clip", path: "flash.mkv", label: "Flash", durationSec: .5, outSec }] }, folder, output, "unused.ttf"));
    const stream = (await tools.probe(output, signal())).streams[0]!;
    const { frames } = await tools.grayFrames!(output, stream, 0, .5, { fps: null, edge: 64 }, signal());
    assert.equal(frames.length, 12);
    assert.deepEqual(frames.flatMap((frame, i) => frame[Math.floor(frame.length / 2)]! > 200 ? [i] : []),
      outSec === .4 ? [9, 10, 11] : []);
  }
});

test("native repeat review hashes the middle frame, tolerates a brighter composition and distinguishes a reversed gradient", { skip: !available }, async () => {
  const folder = await tempDir("arke-repeat-frame-");
  const make = async (name: string, lift: number) => {
    const rgb = Buffer.alloc(36 * 32 * 3 * 4);
    for (let frame = 0; frame < 4; frame++) for (let y = 0; y < 32; y++) for (let x = 0; x < 36; x++) {
      const value = (frame < 2 ? x : 35 - x) * 5 + lift;
      rgb.fill(value, ((frame * 32 + y) * 36 + x) * 3, ((frame * 32 + y) * 36 + x) * 3 + 3);
    }
    const raw = join(folder, name + ".rgb"), path = join(folder, name + ".mkv");
    await writeFile(raw, rgb);
    await generate(["-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", "36x32", "-framerate", "4", "-i", raw, "-c:v", "ffv1", path]);
    const stream = (await tools.probe(path, signal())).streams[0]!;
    return async (at: number) => repeatHash(await tools.tile!(path, stream, at, { width: 36, height: 32 }, signal()));
  };
  const original = await make("original", 0), brighter = await make("brighter", 40);
  assert.equal(hashDistance(await original(.5), await brighter(.5)), 0);
  assert.equal(hashDistance(await original(0), await brighter(.5)), 64);
});

test("probe output is a whitelist with no tags, path or title and refuses excessive streams", () => {
  const probe = { format: { duration: "2.5", filename: "PRIVATE", tags: { title: "PRIVATE" } }, streams: [{ index: 3, codec_type: "audio", codec_name: "pcm_f32le", channels: 2, sample_rate: "32000", tags: { secret: "PRIVATE" } }] };
  const result = parseAgentMediaProbe(Buffer.from(JSON.stringify(probe)));
  assert.equal(result.streams[0]!.sampleRate, 32000); assert.equal(result.durationSec, 2.5); assert.equal(JSON.stringify(result).includes("PRIVATE"), false);
  assert.throws(() => parseAgentMediaProbe(Buffer.from(JSON.stringify({ streams: Array(17).fill(probe.streams[0]) }))));
});

test("native speech extraction selects the named stream and exact window into a separate canonical derivative", { skip: !available }, async () => {
  const folder = await tempDir("arke-speech-native-"), wav = join(folder, "two-tracks.mkv");
  await generate(["-f", "lavfi", "-i", "aevalsrc=if(lt(t\\,1)\\,0.1\\,0.5)|0:s=48000:d=2",
    "-f", "lavfi", "-i", "aevalsrc=0:s=32000:d=2", "-map", "0:a", "-map", "1:a", "-c:a", "pcm_f32le", wav]);
  const inventory = await tools.probe(wav, signal()), first = inventory.streams[0]!, second = inventory.streams[1]!;
  const speech = await tools.speechAudio!(wav, first, 1, 2, signal()), decoded = decodeWav(speech.bytes)!;
  assert.equal(decoded.rate, 16000); assert.equal(decoded.channels, 1); assert.equal(decoded.encoding, "pcm16");
  assert.equal(speech.durationSec, 1); assert.equal(decoded.mono.length, 16000);
  assert.ok(readSpeechWav(speech.bytes).samples[8000]! > .1, "the requested second, rather than the first, was decoded");
  const silent = await tools.speechAudio!(wav, second, 1, 2, signal());
  assert.ok(readSpeechWav(silent.bytes).samples.every(value => value === 0), "the explicitly selected silent track stays silent");
  assert.equal(first.sampleRate, 48000); assert.equal(first.channels, 2);
  await assert.rejects(tools.speechAudio!(wav, first, 0, 61, signal()));
});
test("decoder bounds, aborts and raw diagnostics fail without leaking their contents", async () => {
  const fail = createAgentMediaTools({ run: async () => ({ code: 1, stdout: Buffer.from("PRIVATE"), stderr: "PRIVATE_PATH", timedOut: false, cancelled: false, outputLimitExceeded: false }) });
  await assert.rejects(fail.probe("private", signal()), error => error instanceof Error && !error.message.includes("PRIVATE"));
  const stop = new AbortController(); stop.abort(); await assert.rejects(tools.version(stop.signal));
});
test("a full 60 s measurement window at a fractional offset is still the 60 s window", async () => {
  let asked: readonly string[] = [];
  const fake = createAgentMediaTools({ run: async (_tool, args) => { asked = args; return { code: 0, stdout: Buffer.alloc(60 * 8000 * 4), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false }; } });
  const stream = { index: 0, kind: "audio" as const, codec: "pcm", sampleRate: 8000, channels: 1, durationSec: 100, startTimeSec: 0 };
  assert.equal((await fake.monoAudio!("source", stream, 4.4, 4.4 + 60, 8000, signal())).length, 60 * 8000);
  assert.ok(asked.includes("-ss") && asked[asked.indexOf("-ss") + 1] === "4.4");
  await assert.rejects(fake.monoAudio!("source", stream, 4.4, 4.4 + 60.01, 8000, signal()), /profile/);
});
test("separately configured decoder and probe versions remain distinct", async () => {
  const versions = createAgentMediaTools({ run: async tool => ({ code: 0, stdout: Buffer.from(`${tool} version ${tool === "ffmpeg" ? "8-fixture" : "7-fixture"}\n`), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false }) });
  assert.equal(await versions.version(signal()), "ffmpeg version 8-fixture"); assert.equal(await versions.probeVersion(signal()), "ffprobe version 7-fixture");
});
test("two film versions around the same music edit give exact quarter-second momentary and short-term LUFS", { skip: !available }, async () => {
  const dir = await tempDir("arke-loudness-"), stop = join(dir, "stop.mkv"), bed = join(dir, "bed.mkv");
  for (const [path, after] of [[stop, 0], [bed, .05]] as const) {
    await generate(["-f", "lavfi", "-i", "color=s=32x32:r=1:d=9", "-f", "lavfi", "-i",
      `aevalsrc=if(lt(t\\,4)\\,0.1\\,${after})*sin(2*PI*1000*t):s=48000:d=9`, "-c:v", "ffv1", "-c:a", "pcm_f32le", path]);
  }
  const stream = (await tools.probe(stop, signal())).streams.find(stream => stream.kind === "audio")!;
  const profile = (path: string, startSec: number, endSec: number, sourceStartSec = 0) =>
    tools.loudnessProfile!(path, stream, sourceStartSec, { startSec, endSec }, signal());
  const before = await profile(stop, 3.75, 8), after = await profile(bed, 3.75, 8);
  assert.deepEqual(before.rows.map(r => r.atSec), after.rows.map(r => r.atSec));
  assert.equal(before.rows.length, 17);
  assert.equal(before.rows[0]!.atSec, 3.75); assert.equal(before.rows.at(-1)!.atSec, 7.75);
  const initial = before.rows[0]!;
  assert.ok(Math.abs(initial.shortTermLufs! + 23) < .2);
  assert.equal(initial.momentaryLufs, initial.shortTermLufs);
  assert.equal(after.rows[0]!.momentaryLufs, initial.momentaryLufs);
  const quarter = before.rows[2]!; // at 4.25 s the 400 ms window still contains 150 ms of tone
  assert.ok(Math.abs(quarter.momentaryLufs! - (initial.momentaryLufs! + 10 * Math.log10(.15 / .4))) < .2);
  assert.ok(Math.abs(quarter.shortTermLufs! - (initial.shortTermLufs! + 10 * Math.log10(2.75 / 3))) < .2);
  // Moving the range start by a quarter switches which native meter supplies that same timestamp.
  const shifted = await profile(stop, 4, 4.6);
  assert.deepEqual(shifted.rows[1], quarter);
  assert.equal(before.rows.at(-1)!.shortTermLufs, null); assert.equal(before.rows.at(-1)!.momentaryLufs, null);
  assert.ok(Math.abs(after.rows.at(-1)!.shortTermLufs! - (initial.shortTermLufs! - 6.02)) < .2);
  assert.equal(after.rows.at(-1)!.shortTermLufs, after.rows.at(-1)!.momentaryLufs);
  // A segment that starts in the silence must not borrow the preceding loud sound from its parent.
  const segment = await profile(stop, .25, .55, 4);
  assert.deepEqual(segment.rows, [{ atSec: .25, momentaryLufs: null, shortTermLufs: null }, { atSec: .5, momentaryLufs: null, shortTermLufs: null }]);
  await assert.rejects(profile(stop, 0, 60.01), /exceeds/);
  await assert.rejects(profile(stop, 8, 11), /cover/);
});
test("a full 60-second loudness profile retains quiet stereo channels and all 240 fractional-source timestamps", { skip: !available }, async () => {
  const dir = await tempDir("arke-loudness-span-"), path = join(dir, "opposite.wav");
  await generate(["-f", "lavfi", "-i", "aevalsrc=0.0001*sin(2*PI*1000*t)|-0.0001*sin(2*PI*1000*t):s=48000:d=65", "-c:a", "pcm_f32le", path]);
  const stream = (await tools.probe(path, signal())).streams[0]!;
  const { range } = AnalyzeAudioArgsSchema.parse({ source: { kind: "artifact", id: "quiet" }, range: { startSec: 4.4, endSec: 64.4 } });
  const { rows } = await tools.loudnessProfile!(path, stream, 0, range, signal());
  assert.equal(rows.length, 240);
  for (const [i, row] of rows.entries()) {
    assert.equal(row.atSec, 4.4 + i * .25);
    // The two channels cancel in a downmix. EBU R128 sums their weighted powers even below the integrated loudness gate.
    assert.ok(Math.abs(row.momentaryLufs! + 80) < .2); assert.ok(Math.abs(row.shortTermLufs! + 80) < .2);
  }
});
test("native music join compares a true chord continuation against a louder unrelated chord and silence", { skip: !available }, async () => {
  const path = join(await tempDir("arke-music-join-"), "score.wav");
  const chord = (notes: number[]) => notes.map(hz => `sin(2*PI*${hz}*t)`).join("+");
  const c = chord([261.63, 329.63, 392]), fs = chord([369.99, 466.16, 554.37]);
  const score = `if(lt(t\\,3)\\,0.08*(${c})\\,if(lt(t\\,5)\\,0.16*(${fs})\\,0))`;
  // Opposite-phase stereo cancels in a mono downmix. Both channels must still contribute here.
  await generate(["-f", "lavfi", "-i", `aevalsrc=${score}|-(${score}):s=48000:d=7`, "-c:a", "pcm_f32le", path]);
  const stream = (await tools.probe(path, signal())).streams[0]!;
  const read = (at: number) => tools.musicWindow!(path, stream, at, signal());
  const before = await read(.5), continuation = compareMusicWindows(before, await read(1)), sameChord = compareMusicWindows(before, await read(2));
  const changed = compareMusicWindows(before, await read(3.5)), silent = compareMusicWindows(before, await read(5.5));
  assert.ok(continuation.chromaSimilarity! > .99 && sameChord.chromaSimilarity! > .99);
  assert.ok(Math.abs(continuation.loudnessStepLu!) < .3 && Math.abs(sameChord.loudnessStepLu!) < .3);
  assert.ok(changed.chromaSimilarity! < .1); assert.ok(changed.loudnessStepLu! > 5 && changed.loudnessStepLu! < 8);
  assert.deepEqual(silent, { chromaSimilarity: null, afterLufs: null, loudnessStepLu: null });
  await assert.rejects(read(6.8), /half-second|cover/);
});
test("native original-rate stereo stays distinct, including a silent channel and full-scale samples", { skip: !available }, async () => {
  const folder = await tempDir("arke-media-native-"), raw = join(folder, "source.f32"), wav = join(folder, "stereo.wav");
  const rate = 32000, bytes = Buffer.alloc(rate * 2 * 4);
  for (let i = 0; i < rate; i++) { bytes.writeFloatLE(i < rate / 2 ? 0 : 1, i * 8); bytes.writeFloatLE(.25, i * 8 + 4); }
  await writeFile(raw, bytes);
  await generate(["-f", "f32le", "-ar", String(rate), "-ac", "2", "-i", raw, "-c:a", "pcm_f32le", wav]);
  const inventory = await tools.probe(wav, signal()), stream = inventory.streams[0]!;
  assert.equal(stream.sampleRate, rate); assert.equal(stream.channels, 2);
  const measured = await tools.audio(wav, stream, 0, 1, signal());
  assert.equal(measured.sampleRate, rate); assert.equal(measured.sampleFrames, rate);
  assert.equal(measured.channels[0]!.samplesAtOrAboveFullScale, rate / 2); assert.equal(measured.channels[0]!.leadingSilenceSec, .5);
  assert.ok(Math.abs(measured.channels[1]!.samplePeakDbfs! + 12.0412) < .001);
  const silence = await tools.audio(wav, stream, 0, .25, signal()); assert.equal(silence.channels[0]!.samplePeakDbfs, null);
  assert.equal(silence.channels[1]!.silentSamples, 0);
});
test("native VFR frames carry actual decoded source times after seeking, distinct from requested times", { skip: !available }, async () => {
  const folder = await tempDir("arke-frame-native-"), video = join(folder, "vfr.mkv");
  await generate(["-f", "lavfi", "-i", "testsrc2=size=80x48:rate=10:duration=2", "-vf", "select=eq(mod(n\\,3)\\,0)", "-fps_mode", "vfr", "-c:v", "ffv1", video]);
  const inventory = await tools.probe(video, signal()); assert.equal(inventory.streams[0]!.kind, "video");
  const frame = await tools.frame(video, 0, .55, 1.5, signal());
  assert.ok(Math.abs(frame.sourceTimeSec - .6) < .000001, String(frame.sourceTimeSec));
  assert.notEqual(frame.sourceTimeSec, .55); assert.equal(decodePng(frame.bytes).width, 1024);
  await assert.rejects(tools.frame(video, 0, .55, .59, signal()), /inside the requested interval/);
});
test("native high-entropy RGBA footage fits the 1024px frame profile before rendition downsizing", { skip: !available }, async () => {
  const folder = await tempDir("arke-noisy-frame-"), raw = join(folder, "noise.rgba"), video = join(folder, "noise.mov");
  await writeFile(raw, randomBytes(1024 * 1024 * 4));
  await generate(["-f", "rawvideo", "-pixel_format", "rgba", "-video_size", "1024x1024", "-framerate", "1", "-i", raw, "-frames:v", "1", "-pix_fmt", "rgba", "-c:v", "png", video]);
  const frame = await tools.frame(video, 0, 0, 1, signal());
  assert.ok(frame.bytes.length > 3_000_000); assert.ok(frame.bytes.length <= 5 * 1024 * 1024); assert.equal(decodePng(frame.bytes).width, 1024);
});
test("native measurement audio is the named window, mixed to mono at the asked rate, and refuses a window the file does not cover", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-native-"), wav = join(folder, "stereo.wav");
  await generate(["-f", "lavfi", "-i", "aevalsrc=if(lt(t\\,1)\\,0\\,0.5)|if(lt(t\\,1)\\,0\\,0.1):s=48000:d=2", "-c:a", "pcm_f32le", wav]);
  const stream = (await tools.probe(wav, signal())).streams[0]!;
  const samples = await tools.monoAudio!(wav, stream, 1, 2, 16000, signal());
  // FFmpeg folds stereo to mono at -3 dB, (0.5 + 0.1) / sqrt(2); a level, not a sum, is all a lag needs.
  assert.equal(samples.length, 16000); assert.ok(Math.abs(samples[8000]! - .6 / Math.SQRT2) < .01, String(samples[8000]));
  // Resampling rings a little just before the step at 1 s; the quiet stays quiet away from it.
  assert.ok((await tools.monoAudio!(wav, stream, 0, 1, 16000, signal())).subarray(0, 14400).every(value => Math.abs(value) < .001), "the silent first second was not decoded");
  await assert.rejects(tools.monoAudio!(wav, stream, 1.5, 3, 16000, signal()), /cover/);
});
/* A take strip's band (issue 3500): a side window of every frame about a second apart, cut at the clip's own resolution. */
test("a tile of a box in the picture is cut ahead of the scale, a whole frame's is as it was, and a box outside the picture is refused", async () => {
  let asked: readonly string[] = [];
  const fake = createAgentMediaTools({ run: async (_tool, args) => { asked = args; return { code: 0, stdout: Buffer.alloc(84 * 162 * 4), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false }; } });
  const stream = { index: 0, kind: "video" as const, codec: "h264", width: 1280, height: 720, durationSec: 6, startTimeSec: 0 };
  await fake.tile!("source", stream, 2, { width: 84, height: 162 }, signal(), { x: .75, y: 0, width: .25, height: .6 });
  assert.match(asked[asked.indexOf("-vf") + 1]!, /^crop=iw\*0\.250000:ih\*0\.600000:iw\*0\.750000:ih\*0\.000000,scale=84:162:force_original_aspect_ratio=decrease/);
  await fake.tile!("source", stream, 2, { width: 84, height: 162 }, signal());
  assert.match(asked[asked.indexOf("-vf") + 1]!, /^scale=84:162:force_original_aspect_ratio=decrease/);
  await assert.rejects(fake.tile!("source", stream, 2, { width: 84, height: 162 }, signal(), { x: .9, y: 0, width: .25, height: .6 }), /region/);
});
test("native: a tile of a box is that box of the frame, fitted to the tile", { skip: !available }, async () => {
  const folder = await tempDir("arke-tile-box-"), video = join(folder, "halves.mkv");
  // Red on the left half, blue on the right.
  await generate(["-f", "lavfi", "-i", "color=c=red:s=160x90:d=1:r=10", "-f", "lavfi", "-i", "color=c=blue:s=160x90:d=1:r=10", "-filter_complex", "[0][1]hstack", "-c:v", "ffv1", video]);
  const stream = (await tools.probe(video, signal())).streams[0]!;
  const right = await tools.tile!(video, stream, .5, { width: 32, height: 36 }, signal(), { x: .75, y: 0, width: .25, height: .6 });
  const left = await tools.tile!(video, stream, .5, { width: 32, height: 36 }, signal(), { x: 0, y: 0, width: .25, height: .6 });
  // The middle of each tile, clear of any letterbox: blue from the right box, red from the left.
  const middle = (rgba: Uint8Array) => Array.from(rgba.subarray((18 * 32 + 16) * 4, (18 * 32 + 16) * 4 + 3));
  assert.ok(middle(right)[2]! > 200 && middle(right)[0]! < 60, middle(right).join());
  assert.ok(middle(left)[0]! > 200 && middle(left)[2]! < 60, middle(left).join());
});
test("native measurement frames are the box at the asked rate and size", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-frames-"), video = join(folder, "box.mkv");
  await generate(["-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=2", "-c:v", "ffv1", video]);
  const stream = (await tools.probe(video, signal())).streams[0]!;
  const read = await tools.grayFrames!(video, stream, .5, 1.5, { fps: 25, edge: 96, region: { x: .4, y: .5, width: .2, height: .15 } }, signal());
  // A 128x54 box (20% by 15% of 640x360) scaled to 96 wide.
  assert.equal(read.width, 96); assert.equal(read.height, 40); assert.equal(read.fps, 25);
  assert.ok(Math.abs(read.frames.length - 25) <= 1, String(read.frames.length)); assert.equal(read.frames[0]!.length, 96 * 40);
});
test("native: every decoded frame when no rate is asked, at a forced size; a 24 fps clip conformed to 30 repeats every fifth frame", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-cadence-"), source = join(folder, "24.mkv"), conformed = join(folder, "30.mkv");
  await generate(["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24:duration=3", "-c:v", "ffv1", source]);
  await generate(["-i", source, "-vf", "fps=30", "-c:v", "ffv1", conformed]);
  const stream = (await tools.probe(conformed, signal())).streams[0]!;
  const read = await tools.grayFrames!(conformed, stream, 0, 2, { fps: null, edge: 128, size: { width: 160, height: 90 } }, signal());
  assert.equal(read.fps, 30); assert.equal(read.width, 160); assert.equal(read.frames.length, 60);
  const { measureCadence } = await import("../../src/media/clip-quality.js");
  const cadence = measureCadence(read.frames, read.fps);
  assert.equal(cadence.repeatPeriod, 5); assert.ok(Math.abs(cadence.motionFps! - 24) < .5, String(cadence.motionFps));
});
test("native: a variable-rate read gives each frame its own decoded time, which its index and average rate do not", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-vfr-"), video = join(folder, "vfr.mkv");
  // A second at 60 then a second at 24: the average, 42, puts frame 60 at 1.43 s; it is at 1 s.
  await generate(["-f", "lavfi", "-i", "testsrc2=size=160x90:rate=60:duration=1", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=24:duration=1",
    "-filter_complex", "[0][1]concat=n=2:v=1", "-fps_mode", "vfr", "-c:v", "ffv1", video]);
  const stream = (await tools.probe(video, signal())).streams[0]!;
  const read = await tools.grayFrames!(video, stream, 0, 2, { fps: null, edge: 48, times: true }, signal());
  assert.equal(read.frames.length, 84); assert.equal(read.times!.length, 84);
  assert.ok(Math.abs(read.times![59]! - 59 / 60) < .002, String(read.times![59])); assert.ok(Math.abs(read.times![60]! - 1) < .002, String(read.times![60]));
  assert.ok(Math.abs(read.times![83]! - (1 + 23 / 24)) < .002, String(read.times![83]));
  // The public clip-quality measurement retains each frame's actual time and measured detail.
  const range = { startSec: 0, endSec: 2 };
  const quality = await qualityInSnapshot(folder, tools, signal(), { path: video, stream, ...range },
    { source: { kind: "artifact", id: "ar_vfr" }, range }, null);
  const samples = quality.detail.sharpnessByFrame!;
  assert.equal(samples.length, 84);
  assert.deepEqual(samples.map(sample => sample.viewTimeSec), read.times);
  assert.ok(samples.every(sample => sample.sharpness > 0));
  assert.equal(quality.detail.sharpness, samples.map(sample => sample.sharpness).sort((a, b) => a - b)[42]);
  // After a seek the times run from the read's own start.
  const later = await tools.grayFrames!(video, stream, 1, 2, { fps: null, edge: 48, times: true }, signal());
  assert.equal(later.frames.length, 24); assert.ok(Math.abs(later.times![0]!) < .002 && Math.abs(later.times![1]! - 1 / 24) < .002, later.times!.slice(0, 2).join());
  assert.equal((await tools.grayFrames!(video, stream, 0, 1, { fps: null, edge: 48 }, signal())).times, undefined);
});
test("native: a steady tone's EBU R128 loudness and true peak read from FFmpeg's own meter", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-loudness-"), tone = join(folder, "tone.wav");
  // FFmpeg's sine source plays at 1/8 amplitude: a 997 Hz tone peaking at -18 dBFS, the same in both channels.
  await generate(["-f", "lavfi", "-i", "sine=frequency=997:sample_rate=48000:duration=8", "-af", "pan=stereo|c0=c0|c1=c0", "-c:a", "pcm_f32le", tone]);
  const stream = (await tools.probe(tone, signal())).streams[0]!, loud = await tools.loudness!(tone, stream, 0, 8, signal());
  assert.ok(Math.abs(loud.truePeakDbtp! + 18.1) < 1, JSON.stringify(loud));
  assert.ok(loud.integratedLufs! < -14 && loud.integratedLufs! > -24, JSON.stringify(loud));
  assert.ok(Math.abs(loud.shortTermMaxLufs! - loud.integratedLufs!) < 1, JSON.stringify(loud));
});
test("native: a window's loudness is the window's alone, not everything before it as well, and a one-channel sound reads 3 LU up as a film plays it", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-window-"), steps = join(folder, "steps.wav");
  // Four seconds at 1/8 amplitude, then four seconds 20 dB under that, in one channel.
  await generate(["-f", "lavfi", "-i", "sine=frequency=997:sample_rate=48000:duration=8", "-af", "volume='if(lt(t,4),1,0.1)':eval=frame", "-c:a", "pcm_f32le", steps]);
  const stream = (await tools.probe(steps, signal())).streams[0]!;
  const first = (await tools.loudness!(steps, stream, 0, 4, signal())).integratedLufs!, second = (await tools.loudness!(steps, stream, 4, 8, signal())).integratedLufs!;
  // The meter answers to a tenth of a LU and its first blocks straddle nothing here, so half a LU is its own grain twice over.
  assert.ok(Math.abs(first - second - 20) < 0.5, `the quiet half reads ${second} LUFS after a half at ${first}`);
  assert.ok(Math.abs((await tools.loudness!(steps, stream, 4.5, 7.5, signal())).truePeakDbtp! + 38.1) < 1, "and its peak is its own");
  // The film's mix plays a one-channel sound whole in both of its channels.
  const inFilm = (await tools.loudness!(steps, stream, 4, 8, signal(), "film")).integratedLufs!;
  assert.ok(Math.abs(inFilm - second - 3) < 0.15, `as a film plays it: ${inFilm} LUFS, in its own file ${second}`);
});
test("native: a take that carries the reference 120 ms late measures 120 ms late", { skip: !available }, async () => {
  const folder = await tempDir("arke-measure-sync-"), reference = join(folder, "reference.wav"), take = join(folder, "take.mkv");
  // Bursts on two incommensurate periods, so no lag but the true one lines every burst up.
  const bursts = "random(0)*if(lt(mod(t\\,0.37)\\,0.15)\\,0.3+0.3*lt(mod(t\\,0.61)\\,0.3)\\,0)";
  await generate(["-f", "lavfi", "-i", `aevalsrc=${bursts}:s=16000:d=6`, "-c:a", "pcm_f32le", reference]);
  await generate(["-f", "lavfi", "-i", "testsrc2=size=160x90:rate=30:duration=6", "-i", reference, "-af", "adelay=120", "-map", "0:v", "-map", "1:a", "-c:v", "ffv1", "-c:a", "pcm_f32le", "-t", "6", take]);
  const takeStream = (await tools.probe(take, signal())).streams.find(stream => stream.kind === "audio")!, referenceStream = (await tools.probe(reference, signal())).streams[0]!;
  const { measureSoundtrackSync } = await import("../../src/media/measure-sync.js");
  const result = measureSoundtrackSync(await tools.monoAudio!(take, takeStream, 1, 4, 16000, signal()), await tools.monoAudio!(reference, referenceStream, 1, 4, 16000, signal()), 16000, .6);
  assert.equal(result.lagSec, .12); assert.equal(result.follows, true);
});
test("native GIF artifacts expose their metadata and decoded frame timestamps", { skip: !available }, async () => {
  const folder = await tempDir("arke-gif-frame-"), gif = join(folder, "animated.gif");
  await generate(["-f", "lavfi", "-i", "testsrc2=size=80x48:rate=5:duration=1", gif]);
  const inventory = await tools.probe(gif, signal()); assert.equal(inventory.streams[0]!.codec, "gif");
  const frame = await tools.frame(gif, 0, .3, 1, signal()); assert.ok(frame.sourceTimeSec >= .3 && frame.sourceTimeSec < 1);
  assert.equal(decodePng(frame.bytes).width, 1024);
});
