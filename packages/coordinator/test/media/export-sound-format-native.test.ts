import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCanonicalAudioGraph, buildFfmpegArgs, DEFAULT_MIX, type ExportPlan, type RenderAudioItem } from "@arke-studio/contracts";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-host.js";

/**
 * A film is mixed at 48 kHz in two channels whatever its first sound is (SPEC-038 R-51).
 *
 * The film this was found on had a voice take first on its first sound track: 24 kHz, one channel.
 * FFmpeg's mixer took that as the format of the whole mix, and the music came out with nothing
 * above 12 kHz and no stereo. The contracts test holds the graph's text; this runs it, with a
 * voice like that first and a bed whose only content a 24 kHz mono mix cannot hold: a tone at
 * 15 kHz, on the left alone.
 */

const ffmpeg = process.env["ARKE_FFMPEG"] ?? "ffmpeg";
const media = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env["ARKE_FFPROBE"] ?? "ffprobe" });
const signal = () => new AbortController().signal;
const version = await media.run("ffmpeg", ["-version"], { signal: signal(), timeoutMs: 10000, maxStdoutBytes: 65536, maxStderrBytes: 16384 });
const available = version.code === 0;

async function run(tool: "ffmpeg" | "ffprobe", args: string[]): Promise<Uint8Array> {
  const result = await media.run(tool, tool === "ffmpeg" ? ["-hide_banner", "-nostdin", "-loglevel", "error", ...args] : args, {
    signal: signal(), timeoutMs: 30000, maxStdoutBytes: 4 * 1024 * 1024, maxStderrBytes: 16384,
  });
  assert.equal(result.code, 0, result.stderr); return result.stdout;
}

test("delivers a cue in the last partial AAC packet of a composited scene (#3828)", { skip: !available }, () => checkLastPacket("composited", 91));
test("keeps plain Cut audio on time through the last partial AAC packet (#3828)", { skip: !available }, () => checkLastPacket("plain", 392));
test("keeps the 142-frame dialogue edit on the sample clock in a two-pass copy (#3828)", { skip: !available }, () => checkLastPacket("copy", 142));

async function checkLastPacket(kind: "composited" | "plain" | "copy", frames: number) {
  const dir = await mkdtemp(join(tmpdir(), "arke-scene-tail-"));
  try {
    // Short FLAC blocks reproduce the timestamp gap of a long episode in just over 16 seconds.
    // The last picture and last cue end between whole milliseconds.
    const composited = kind === "composited", totalSec = frames / 24, samples = frames * 2000;
    await run("ffmpeg", ["-f", "lavfi", "-i", `aevalsrc=0.4*sin(2*PI*800*t)*gte(n\\,${samples - 600}):s=48000`,
      "-af", `atrim=end_sample=${samples}`, "-ac", "2", "-frame_size", composited ? "4096" : "256", join(dir, "sound.flac")]);
    const clip = (role: RenderAudioItem["role"], start: number, end: number): RenderAudioItem => ({
      path: "sound.flac", role, gainDb: 0, startSec: start / 24, endSec: end / 24, sourceInSec: 0,
    });
    const out = join(dir, "scene.mp4");
    const plan: ExportPlan = { preset: "review-cut", frameRate: 24, overlays: [], totalSec,
      items: composited ? [] : [{ type: "black", durationSec: totalSec }],
      audio: composited ? [clip("music", 71, 84), clip("dialogue", 0, 90), clip("ambience", 0, frames)] : [clip("dialogue", 0, frames)],
      ...(composited && { effectRender: { rendererVersion: "software-rgba-v2", width: 128, height: 72, frameRate: 24, startFrame: 0, endFrame: frames,
        pictureLayers: [], effectLayers: [], issues: [] } }),
    };
    if (kind === "copy") {
      const passLog = join(dir, "pass");
      for (const pass of [1, 2] as const) {
        await run("ffmpeg", buildFfmpegArgs(plan, dir, out, "unused.ttf", [], { pass, passLog, videoKbps: 500 }));
      }
    } else await run("ffmpeg", buildFfmpegArgs(plan, dir, out, "unused.ttf", []));
    const count = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
      "stream=nb_read_frames", "-of", "csv=p=0", out]);
    assert.equal(Number(new TextDecoder().decode(count)), frames);
    const sound = await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries",
      "stream=time_base,duration_ts", "-of", "json", out]);
    const [track] = JSON.parse(new TextDecoder().decode(sound)).streams;
    assert.equal(track.time_base, "1/48000");
    assert.equal(track.duration_ts, samples, "the MP4 must declare the full mix before AAC padding");
    const pcm = await run("ffmpeg", ["-i", out, "-map", "0:a:0", "-ac", "1", "-f", "s16le", "pipe:1"]);
    assert.ok(pcm.length / 2 >= samples && pcm.length / 2 < samples + 1024);
    const data = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let peak = 0;
    for (let i = samples - 480; i < samples; i++) peak = Math.max(peak, Math.abs(data.getInt16(i * 2, true)));
    assert.ok(peak > 1000, "heard the last cue");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("keeps both ends of a cue on the Cut samples through one or two limiters (#3828)", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-sound-edges-"));
  try {
    const path = join(dir, "cue.wav");
    await run("ffmpeg", ["-f", "lavfi", "-i", "aevalsrc=0.2*(eq(n\\,0)+eq(n\\,3999)):s=48000",
      "-af", "atrim=end_sample=4000", "-c:a", "pcm_f32le", path]);
    for (const start of [0, 2000]) for (const gainDb of [0, 3]) {
      const totalSec = (start + 4000) / 48000;
      const audio: RenderAudioItem[] = [{ path, role: "dialogue", gainDb: 0, startSec: start / 48000,
        endSec: totalSec, sourceInSec: 0 }];
      const graph = buildCanonicalAudioGraph({ audio, totalSec, mix: { ...DEFAULT_MIX }, speech: [] },
        [path], 0, false, undefined, { gainDb });
      const bytes = await run("ffmpeg", [...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-f", "f32le", "pipe:1"]);
      const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      assert.equal(pcm.length, (start + 4000) * 2);
      for (let channel = 0; channel < 2; channel++) {
        const peaks: number[] = [];
        for (let i = channel; i < pcm.length; i += 2) if (Math.abs(pcm[i]!) > .1) peaks.push((i - channel) / 2);
        assert.deepEqual(peaks, [start, start + 3999], `channel ${channel} at ${gainDb} dB`);
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the mixer itself reaches the last frame after two late cues end (#3828)", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-mix-tail-"));
  try {
    const path = join(dir, "cue.wav");
    await run("ffmpeg", ["-f", "lavfi", "-i", "aevalsrc=0.2*(eq(n\\,0)+eq(n\\,3999)):s=48000",
      "-af", "atrim=end_sample=4000", "-c:a", "pcm_f32le", path]);
    const totalSec = 165 / 24;
    const audio: RenderAudioItem[] = [46, 94].map(frame => ({ path, role: "dialogue", gainDb: 0,
      startSec: frame / 24, endSec: (frame + 2) / 24, sourceInSec: 0 }));
    const graph = buildCanonicalAudioGraph({ audio, totalSec, mix: { ...DEFAULT_MIX }, speech: [] }, [path, path]);
    // A final apad after the mixer intermittently stopped at the last cue.
    // Check the stream before that padding as well as the delivered mix.
    for (const limited of [false, true]) {
      const filters = limited ? graph.filters : graph.filters.slice(0, -1);
      const bytes = await run("ffmpeg", [...graph.args, "-filter_complex", filters.join(";"),
        "-map", limited ? "[aout]" : "[amix]", "-f", "f32le", "pipe:1"]);
      const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
      assert.equal(pcm.length, 165 * 2000 * 2);
      for (const channel of [0, 1]) {
        const peaks: number[] = [];
        for (let i = channel; i < pcm.length; i += 2) if (Math.abs(pcm[i]!) > 1e-6) peaks.push((i - channel) / 2);
        assert.deepEqual(peaks, [92000, 95999, 188000, 191999]);
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a trimmed movie starts with the same AAC samples as a continuous decode (#3828)", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-aac-edges-"));
  try {
    const pcm = async (args: string[]) => {
      const bytes = await run("ffmpeg", [...args, "-f", "f32le", "pipe:1"]);
      return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    };
    for (const delay of [0, .3]) {
      const path = join(dir, "take-" + delay + ".mp4");
      await run("ffmpeg", ["-f", "lavfi", "-i", "color=size=64x36:rate=24:duration=4",
        "-itsoffset", String(delay), "-f", "lavfi", "-i", "aevalsrc=0.1*sin(n/10):s=48000:d=4",
        "-c:v", "mpeg4", "-c:a", "aac", path]);
      for (const sourceInSec of [3.5, .125, .375]) {
        // Use timestamps so a stream starting after the trim keeps its
        // first samples. The Cut places them at the start of the clip.
        const continuous = await pcm(["-i", path, "-map", "0:a", "-af",
          `atrim=start=${sourceInSec},asetpts=PTS-STARTPTS,atrim=end_sample=4800`]);
        const audio: RenderAudioItem[] = [{ path, role: "dialogue", gainDb: 0, startSec: 0,
          endSec: .1, sourceInSec }];
        const graph = buildCanonicalAudioGraph({ audio, totalSec: .1, mix: { ...DEFAULT_MIX }, speech: [] }, [path]);
        const cut = await pcm([...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]"]);
        assert.equal(continuous.length, 4800);
        assert.equal(cut.length, 9600);
        const error = Math.max(...cut.map((sample, i) => Math.abs(sample - continuous[Math.floor(i / 2)]!)));
        assert.ok(error < .002, `movie offset ${delay}, trim ${sourceInSec}, peak sample error ${error}`);
      }
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

/** How much of one frequency a run of samples holds, as the amplitude of a sine at it. */
function amplitudeAt(samples: Float32Array, hz: number, rate: number): number {
  let re = 0, im = 0;
  for (let n = 0; n < samples.length; n++) { const phase = 2 * Math.PI * hz * n / rate; re += samples[n]! * Math.cos(phase); im += samples[n]! * Math.sin(phase); }
  return 2 * Math.hypot(re, im) / samples.length;
}

test("a film whose first sound is a 24 kHz voice in one channel is mixed at 48 kHz in two", { skip: !available }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "arke-sound-format-"));
  try {
    const voice = join(dir, "voice.wav"), bed = join(dir, "bed.wav"), film = join(dir, "film.wav");
    await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "aevalsrc=0.25*sin(2*PI*300*t):s=24000:d=2", "-c:a", "pcm_s16le", voice]);
    await run("ffmpeg", ["-y", "-f", "lavfi", "-i", "aevalsrc=0.25*sin(2*PI*15000*t)|0:s=48000:d=2", "-c:a", "pcm_s16le", bed]);
    // The voice is first, as it was on the film: the order of the inputs is what decided the mix.
    const audio: RenderAudioItem[] = [
      { path: voice, clipId: "cl_voice", startSec: 0, endSec: 2, gainDb: 0, role: "dialogue", sourceInSec: 0 },
      { path: bed, clipId: "cl_bed", startSec: 0, endSec: 2, gainDb: 0, role: "music", sourceInSec: 0 },
    ];
    const graph = buildCanonicalAudioGraph({ audio, totalSec: 2, mix: { ...DEFAULT_MIX, speechFirst: false }, speech: [] }, audio.map(clip => clip.path));
    // No rate and no channel count asked of the output: the file holds what the graph made, as an export's does.
    await run("ffmpeg", ["-y", ...graph.args, "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-c:a", "pcm_f32le", film]);
    const format = new TextDecoder().decode(await run("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", film])).trim();
    assert.equal(format, "48000,2", "the film's sound is 48 kHz in two channels");

    const bytes = await run("ffmpeg", ["-i", film, "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"]);
    const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    // The middle second, clear of the limiter's first moments.
    const left = new Float32Array(48000), right = new Float32Array(48000);
    for (let n = 0; n < 48000; n++) { left[n] = samples[(24000 + n) * 2]!; right[n] = samples[(24000 + n) * 2 + 1]!; }
    const high = amplitudeAt(left, 15000, 48000);
    assert.ok(high > 0.2, `the bed's 15 kHz tone is still in the film: ${high.toFixed(4)} of 0.25`);
    assert.ok(amplitudeAt(right, 15000, 48000) < high * 0.02, "and still on the left alone");
    // The one-channel voice is in both channels at the level it was recorded at, as the Viewer plays it;
    // a plain conversion to stereo would put it 3 dB down in each (0.177).
    const voiceLeft = amplitudeAt(left, 300, 48000), voiceRight = amplitudeAt(right, 300, 48000);
    assert.ok(Math.abs(voiceLeft - 0.25) < 0.005 && Math.abs(voiceRight - 0.25) < 0.005, `the voice is whole in both channels: ${voiceLeft.toFixed(4)} left, ${voiceRight.toFixed(4)} right`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
