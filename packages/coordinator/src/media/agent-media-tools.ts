import { createHash } from "node:crypto";
import { AGENT_MEDIA_LIMITS, buildCanonicalAudioGraph, LOUDNESS_STEP_SEC, loudnessRowCount, type AgentLoudnessProfile, AgentMediaInventorySchema, measureAudioSignal, MIX_FORMAT, MUSIC_JOIN_WINDOW_SEC, type AgentMediaInventory, type AgentMediaRegion, type AudioSignal, type RenderPlan } from "@arke-studio/contracts";
import type { MediaProcessRunner } from "../audio/media-tools.js";
import { decodePngAsync as decodePng } from "../references/png-runner.js";
import { MUSIC_CHROMA_RATE, musicChroma, type MusicWindow } from "./music-join.js";
import { writeSpeechWav } from "../audio/speech-wav.js";

type DialoguePlan = Pick<RenderPlan, "mix" | "speech" | "totalSec"> & {
  audio: (RenderPlan["audio"][number] & { deliverySourceInSec?: number })[];
};

export interface AgentMediaTools {
  version(signal: AbortSignal): Promise<string>;
  probeVersion(signal: AbortSignal): Promise<string>;
  probe(path: string, signal: AbortSignal): Promise<AgentMediaInventory>;
  /** One frame as a PNG; of a box in the picture when `region` is given (#3072). */
  frame(path: string, streamIndex: number, sourceTimeSec: number, endSec: number, signal: AbortSignal, region?: AgentMediaRegion): Promise<{
    bytes: Uint8Array; width: number; height: number; sourceTimeSec: number;
  }>;
  /**
   * EBU R128 over a window of a sound stream (#3073): integrated loudness, range, true peak and the loudest short-term second.
   * `as: "film"` measures it as the Cut's mix plays it, at the film's rate in its two channels (SPEC-038 R-51, R-59): a
   * one-channel take lands whole in both, so it plays 3 LU louder in a film than its own file measures.
   * `gain`, an FFmpeg expression in seconds of the file, is applied to the sound before it is measured, as the export's
   * graph applies it: a tamed room is measured as it will play (SPEC-038 R-87).
   */
  loudness?(path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number, signal: AbortSignal, as?: "film", gain?: string): Promise<{
    integratedLufs: number | null; rangeLu: number | null; truePeakDbtp: number | null; shortTermMaxLufs: number | null }>;
  /** Trailing EBU R128 windows on the named source's clock. History can reach back to its start only. */
  loudnessProfile?(path: string, stream: AgentMediaInventory["streams"][number], sourceStartSec: number,
    range: { startSec: number; endSec: number }, signal: AbortSignal): Promise<AgentLoudnessProfile>;
  /** A half-second of pitch-class energy and original-layout EBU R128 loudness for one side of a music edit. */
  musicWindow?(path: string, stream: AgentMediaInventory["streams"][number], atSec: number, signal: AbortSignal): Promise<MusicWindow>;
  /**
   * One frame fitted, letterboxed, into exactly width x height of RGBA, for a contact sheet's tile;
   * of a box in the picture when `region` is given, cut at the source's resolution (a take strip's band, issue 3500).
   */
  tile?(path: string, stream: AgentMediaInventory["streams"][number], atSec: number, size: { width: number; height: number }, signal: AbortSignal,
    region?: AgentMediaRegion): Promise<Uint8Array>;
  audio(path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number, signal: AbortSignal): Promise<AudioSignal>;
  speechAudio?(path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number, signal: AbortSignal): Promise<{ bytes: Uint8Array; durationSec: number }>;
  /** A mono derivative at `rate` for measurement (#3070); like the speech derivative, never original-channel QC. */
  monoAudio?(path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number, rate: number, signal: AbortSignal): Promise<Float32Array>;
  /** A bounded, isolated dialogue bus through the export's gain, fades, gate and rides, before master limiting. */
  dialoguePcm?(plan: DialoguePlan, paths: string[], signal: AbortSignal): Promise<Float32Array>;
  /** The same derivative with one or two channels interleaved (the effects analysis reads stereo at 48 kHz). */
  pcmAudio?(path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number, format: { rate: number; channels: 1 | 2 }, signal: AbortSignal): Promise<Float32Array>;
  /**
   * Greyscale frames of the whole picture or a box in it, for measurement: resampled to `fps`, or
   * every decoded frame when `fps` is null (cadence must see the repeats a resample would hide);
   * scaled so the longer side is at most `edge`, or to exactly `size` when two clips are compared.
   */
  grayFrames?(path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number,
    options: { fps: number | null; edge: number; region?: AgentMediaRegion; size?: { width: number; height: number };
      /** Cut finding only: skip the deblocking filter and frames nothing refers to, half the decode, nothing a 64 px picture shows. */
      fast?: boolean;
      /** Every decoded frame's own time from `startSec` (native reads only): a variable-rate file's frame count is no clock. */
      times?: boolean }, signal: AbortSignal): Promise<{ frames: Uint8Array[]; width: number; height: number; fps: number | null; times?: number[] }>;
}
/** FFmpeg's ebur128 log: the summary's integrated loudness, range and true peak, and the loudest short-term (3 s) value. */
export function parseLoudness(stderr: string) {
  const number = (value: string | undefined) => { if (value === undefined || /inf|nan/i.test(value)) return null; const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null; };
  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  if (!stderr.includes("Summary:")) throw new Error("No loudness summary");
  let shortTermMax: number | null = null;
  for (const match of stderr.matchAll(/\bS:\s*(-?[\d.]+|-inf)/g)) {
    const value = number(match[1]);
    // -120.7 is the meter's floor before three seconds of sound exist, not a level.
    if (value !== null && value > -70 && (shortTermMax === null || value > shortTermMax)) shortTermMax = value;
  }
  return { integratedLufs: number(summary.match(/\bI:\s*(-?[\d.]+|-inf)\s*LUFS/)?.[1]), rangeLu: number(summary.match(/\bLRA:\s*(-?[\d.]+)\s*LU\b/)?.[1]),
    truePeakDbtp: number(summary.match(/\bPeak:\s*(-?[\d.]+|-inf)\s*dBFS/)?.[1]), shortTermMaxLufs: shortTermMax };
}
/** A probe's `avg_frame_rate` ("30/1", "30000/1001") as frames a second; null when it says nothing usable. */
export function parseStreamRate(value: string | undefined): number | null {
  const match = value?.match(/^(\d+)(?:\/(\d+))?$/);
  if (!match) return null;
  const rate = Number(match[1]) / Number(match[2] ?? 1);
  return Number.isFinite(rate) && rate > 0 && rate <= 240 ? rate : null;
}
/** Match the complete delivered picture to the saved render, allowing a frame of duration rounding. */
export function matchesExportPictureClock(picture: AgentMediaInventory["streams"][number], containerDurationSec: number | null, rate: number, durationSec: number): boolean {
  const length = picture.durationSec ?? containerDurationSec, framesPerSecond = parseStreamRate(picture.frameRate);
  return length !== null && framesPerSecond !== null && Math.abs(length - durationSec) <= 1 / rate + .001 && Math.abs(framesPerSecond - rate) <= .001;
}
/** A whole 60 s window of 1080p decodes on one thread in well under this; the 20 s default suits single frames. */
const MEASURE_TIMEOUT_MS = 90_000;
/** A 60 s window moved to a fractional offset (4.4 to 64.4) subtracts to 60.00000000000001; that is still the 60 s window. */
const WINDOW_EPSILON = 1e-6;
const even = (value: number) => Math.max(2, 2 * Math.round(value / 2));
/** The crop and output size for a region of a `width` x `height` picture, its longer side at most `edge`. */
export function regionGeometry(width: number, height: number, region: AgentMediaRegion | undefined, edge: number) {
  const box = region ?? { x: 0, y: 0, width: 1, height: 1 };
  const cropWidth = Math.min(width, even(width * box.width)), cropHeight = Math.min(height, even(height * box.height));
  const x = Math.min(width - cropWidth, Math.max(0, Math.round(width * box.x))), y = Math.min(height - cropHeight, Math.max(0, Math.round(height * box.y)));
  const scale = Math.min(1, edge / Math.max(cropWidth, cropHeight));
  return { cropWidth, cropHeight, x, y, outWidth: even(cropWidth * scale), outHeight: even(cropHeight * scale) };
}
/** The crop filter of a box in the picture, ahead of the scale; empty without one. A box that is not inside the picture is refused. */
function regionCrop(region: AgentMediaRegion | undefined, refusal: string): string {
  if (!region) return "";
  if (![region.x, region.y, region.width, region.height].every(value => Number.isFinite(value) && value >= 0 && value <= 1) ||
    region.width < .02 || region.height < .02 || region.x + region.width > 1.000001 || region.y + region.height > 1.000001) throw new Error(refusal);
  return `crop=iw*${region.width.toFixed(6)}:ih*${region.height.toFixed(6)}:iw*${region.x.toFixed(6)}:ih*${region.y.toFixed(6)},`;
}
const FORMATS = "mov,matroska,webm,wav,mp3,ogg,flac,aac,gif,image2,png_pipe,jpeg_pipe,webp_pipe";
const finite = (value: unknown): number | null => {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const parsed = Number(value); return Number.isFinite(parsed) ? parsed : null;
};
const positive = (value: unknown): number | undefined => { const parsed = finite(value); return parsed !== null && Number.isInteger(parsed) && parsed > 0 ? parsed : undefined; };
const nonnegative = (value: unknown): number | null => { const parsed = finite(value); return parsed !== null && parsed >= 0 ? parsed : null; };
export function parseAgentMediaProbe(stdout: Uint8Array): AgentMediaInventory {
  const parsed = JSON.parse(new TextDecoder().decode(stdout)) as { streams?: Array<Record<string, unknown>>; format?: Record<string, unknown> };
  if (!Array.isArray(parsed.streams) || parsed.streams.length > AGENT_MEDIA_LIMITS.streams) throw new Error("Media stream inventory exceeds its profile");
  return AgentMediaInventorySchema.parse({ durationSec: nonnegative(parsed.format?.["duration"]), streams: parsed.streams.map(stream => ({
    index: finite(stream["index"]), kind: stream["codec_type"] === "audio" ? "audio" : stream["codec_type"] === "video" ? "video" : "other",
    codec: typeof stream["codec_name"] === "string" ? stream["codec_name"] : "unknown",
    ...(positive(stream["width"]) ? { width: positive(stream["width"]) } : {}),
    ...(positive(stream["height"]) ? { height: positive(stream["height"]) } : {}),
    ...(positive(stream["sample_rate"]) ? { sampleRate: positive(stream["sample_rate"]) } : {}),
    ...(positive(stream["channels"]) ? { channels: positive(stream["channels"]) } : {}),
    ...(typeof stream["time_base"] === "string" ? { timeBase: stream["time_base"] } : {}),
    ...(typeof stream["avg_frame_rate"] === "string" ? { frameRate: stream["avg_frame_rate"] } : {}),
    durationSec: nonnegative(stream["duration"]), startTimeSec: finite(stream["start_time"]),
  })) });
}
/** The existing kill-on-abort process boundary owns codecs. Only verified private snapshots enter. */
export function createAgentMediaTools(runner: MediaProcessRunner): AgentMediaTools {
  const run = async (tool: "ffmpeg" | "ffprobe", args: readonly string[], signal: AbortSignal, maxStdoutBytes: number, timeoutMs = 20_000, maxStderrBytes = 65_536) => {
    signal.throwIfAborted();
    const result = await runner.run(tool, args, { signal, timeoutMs, maxStdoutBytes, maxStderrBytes });
    signal.throwIfAborted();
    if (result.cancelled || result.timedOut || result.outputLimitExceeded || result.code !== 0) throw new Error("Bounded media decoder failed or was stopped");
    return result;
  };
  const version = async (tool: "ffmpeg" | "ffprobe", signal: AbortSignal) => {
      const result = await run(tool, ["-version"], signal, 16_384);
      const first = new TextDecoder().decode(result.stdout).split(/\r?\n/)[0] ?? "";
      if (!first.startsWith(`${tool} version `) || first.length > 200) throw new Error("Media tool version is unavailable");
      return first;
  };
  const pcmAudio = async (path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number,
    format: { rate: number; channels: 1 | 2 }, signal: AbortSignal): Promise<Float32Array> => {
    const duration = endSec - startSec, { rate, channels } = format;
    if (!stream.sampleRate || !stream.channels || stream.sampleRate > AGENT_MEDIA_LIMITS.sampleRate || stream.channels > AGENT_MEDIA_LIMITS.channels ||
      !Number.isInteger(stream.index) || stream.index < 0 || stream.index > 255 || !Number.isInteger(rate) || rate < 4000 || rate > 48000 || (channels !== 1 && channels !== 2) ||
      !Number.isFinite(startSec) || startSec < 0 || !Number.isFinite(duration) || duration <= 0 || duration > AGENT_MEDIA_LIMITS.intervalSeconds + WINDOW_EPSILON) throw new Error("Audio exceeds the measurement derivative profile");
    const result = await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
      "-i", path, "-ss", String(startSec), "-t", String(duration), "-map", `0:${stream.index}`, "-vn", "-sn", "-map_metadata", "-1",
      "-ac", String(channels), "-ar", String(rate), "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"], signal, Math.ceil(duration * rate + rate) * 4 * channels, MEASURE_TIMEOUT_MS);
    if (!result.stdout.length || result.stdout.length % (4 * channels)) throw new Error("Invalid measurement PCM");
    const samples = new Float32Array(result.stdout.length / 4), view = new DataView(result.stdout.buffer, result.stdout.byteOffset, result.stdout.byteLength);
    for (let i = 0; i < samples.length; i++) {
      const value = view.getFloat32(i * 4, true);
      if (!Number.isFinite(value)) throw new Error("Non-finite measurement PCM");
      samples[i] = value;
    }
    // A file shorter than the interval decodes short; measuring that as the whole interval would misplace every lag.
    if (Math.abs(samples.length / channels / rate - duration) > .05) throw new Error("Decoded audio does not cover the requested interval");
    return samples;
  };
  return {
    version: signal => version("ffmpeg", signal),
    probeVersion: signal => version("ffprobe", signal),
    async dialoguePcm(plan, paths, signal) {
      if (!(plan.totalSec > 0 && plan.totalSec <= AGENT_MEDIA_LIMITS.intervalSeconds + WINDOW_EPSILON) ||
        !plan.audio.length || plan.audio.length > 32 || plan.audio.some(item => item.role !== "dialogue")) throw new Error("Dialogue window exceeds its profile");
      // The export resets each input's first decoded audio sample to zero. When a window cuts
      // into that placement, count its skipped samples from the later of the seek and the
      // stream start. FFmpeg's input seeks are relative to the container start, not absolute PTS.
      const offsets = new Map<string, number>(), audio: RenderPlan["audio"] = [];
      for (const [i, clip] of plan.audio.entries()) {
        if (clip.deliverySourceInSec === undefined || clip.sourceInSec <= clip.deliverySourceInSec) { audio.push(clip); continue; }
        const path = paths[i]!;
        let offset = offsets.get(path);
        if (offset === undefined) {
          const read = await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
            "-select_streams", "a:0", "-show_entries", "format=start_time:stream=start_time", "-of", "json", path], signal, 4096);
          const info = JSON.parse(Buffer.from(read.stdout).toString("utf8")) as { streams?: { start_time?: string }[]; format?: { start_time?: string } };
          if (!info.streams?.[0]) throw new Error("Dialogue source has no audio stream");
          offset = (finite(info.streams[0].start_time) ?? 0) - (finite(info.format?.start_time) ?? 0);
          offsets.set(path, offset);
        }
        audio.push({ ...clip, sourceInSec: clip.sourceInSec + Math.max(0, offset - clip.deliverySourceInSec) });
      }
      const graph = buildCanonicalAudioGraph({ ...plan, audio }, paths);
      // These are the same summed dialogue samples the export feeds to its master limiter. Giving
      // this one bus its own limiter would move its peaks and introduce a delay the cut never laid.
      graph.filters[graph.filters.length - 1] = `${graph.preLimiter},pan=mono|c0=0.5*c0+0.5*c1,aresample=16000[aout]`;
      const args = graph.args.flatMap(arg => arg === "-i" ? ["-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS, "-i"] : [arg]);
      const frames = Math.round(plan.totalSec * 16000);
      const result = await run("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", "-filter_complex_threads", "1", ...args,
        "-filter_complex", graph.filters.join(";"), "-map", "[aout]", "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"], signal, (frames + 2) * 4, MEASURE_TIMEOUT_MS);
      if (!result.stdout.length || result.stdout.length % 4 || Math.abs(result.stdout.length / 4 - frames) > 2) throw new Error("Incomplete dialogue window");
      const samples = new Float32Array(Uint8Array.from(result.stdout).buffer);
      if (samples.some(sample => !Number.isFinite(sample))) throw new Error("Non-finite dialogue samples");
      return samples;
    },
    async probe(path, signal) {
      const result = await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-show_entries", "format=duration:stream=index,codec_type,codec_name,width,height,sample_rate,channels,time_base,avg_frame_rate,duration,start_time",
        "-of", "json", path], signal, 65_536);
      return parseAgentMediaProbe(result.stdout);
    },
    async frame(path, streamIndex, atSec, endSec, signal, region) {
      if (!Number.isInteger(streamIndex) || streamIndex < 0 || streamIndex > 255 || !Number.isFinite(atSec) || atSec < 0 || !Number.isFinite(endSec) || endSec <= atSec) throw new Error("Invalid video sample interval");
      // A box in the picture at the source's own resolution, cut before the scale so its detail survives.
      const crop = regionCrop(region, "Invalid video sample region");
      // copyts + start_at_zero preserves media-relative PTS through input seeking:
      // https://ffmpeg.org/ffmpeg.html#Advanced-options ; showinfo reports the decoded PTS.
      const result = await run("ffmpeg", ["-hide_banner", "-loglevel", "info", "-threads", "1", "-copyts", "-start_at_zero",
        "-ss", String(atSec), "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS, "-i", path,
        "-map", `0:${streamIndex}`, "-an", "-sn", "-frames:v", "1", "-vf",
        `select=gte(t\\,${atSec}),${crop}scale=${AGENT_MEDIA_LIMITS.edge}:${AGENT_MEDIA_LIMITS.edge}:force_original_aspect_ratio=decrease,showinfo`,
        "-fps_mode", "passthrough", "-map_metadata", "-1", "-pix_fmt", "rgba", "-threads", "1", "-c:v", "png", "-f", "image2pipe", "pipe:1"], signal, 5 * 1024 * 1024);
      const value = result.stderr.match(/\bpts_time:([+-]?[\d.]+(?:e[+-]?\d+)?)/i)?.[1], actual = value === undefined ? null : finite(value);
      if (actual === null || actual < atSec - 0.000001 || actual >= endSec) throw new Error("No timestamped frame exists inside the requested interval");
      const image = await decodePng(result.stdout, AGENT_MEDIA_LIMITS.edge ** 2, signal);
      return { bytes: result.stdout, width: image.width, height: image.height, sourceTimeSec: actual };
    },
    async audio(path, stream, startSec, endSec, signal) {
      const rate = stream.sampleRate, channels = stream.channels, duration = endSec - startSec;
      if (!rate || !channels || rate > AGENT_MEDIA_LIMITS.sampleRate || channels > AGENT_MEDIA_LIMITS.channels || !Number.isFinite(startSec) || startSec < 0 ||
        duration <= 0 || duration > AGENT_MEDIA_LIMITS.intervalSeconds || Math.ceil(duration * rate) * channels * 4 > AGENT_MEDIA_LIMITS.pcmBytes) throw new Error("Original-channel audio exceeds its decode profile");
      const result = await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-i", path, "-ss", String(startSec), "-t", String(duration), "-map", `0:${stream.index}`, "-vn", "-sn", "-map_metadata", "-1",
        // No -ac/-ar: downmixing/resampling would conceal original channel/rate defects.
        "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"], signal, AGENT_MEDIA_LIMITS.pcmBytes);
      const pcmHash = `sha256:${createHash("sha256").update(result.stdout).digest("hex")}`;
      const measured = measureAudioSignal(result.stdout, rate, channels, stream.index, pcmHash);
      if (Math.abs(measured.decodedDurationSec - duration) > 0.05) throw new Error("Decoded audio does not cover the requested interval");
      return measured;
    },
    async speechAudio(path, stream, startSec, endSec, signal) {
      const duration = endSec - startSec;
      if (!stream.sampleRate || !stream.channels || stream.sampleRate > AGENT_MEDIA_LIMITS.sampleRate || stream.channels > AGENT_MEDIA_LIMITS.channels ||
        !Number.isInteger(stream.index) || stream.index < 0 || stream.index > 255 || !Number.isFinite(startSec) || startSec < 0 ||
        !Number.isFinite(duration) || duration <= 0 || duration > AGENT_MEDIA_LIMITS.intervalSeconds) throw new Error("Audio exceeds the speech derivative profile");
      // This separate derivative must never stand in for original-channel signal QC.
      const result = await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-i", path, "-ss", String(startSec), "-t", String(duration), "-map", `0:${stream.index}`, "-vn", "-sn", "-map_metadata", "-1",
        "-ac", "1", "-ar", "16000", "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"], signal, 60 * 16000 * 4);
      if (!result.stdout.length || result.stdout.length % 4) throw new Error("Invalid speech PCM");
      const samples = new Float32Array(result.stdout.length / 4), view = new DataView(result.stdout.buffer, result.stdout.byteOffset, result.stdout.byteLength);
      for (let i = 0; i < samples.length; i++) {
        const value = view.getFloat32(i * 4, true);
        if (!Number.isFinite(value)) throw new Error("Non-finite speech PCM");
        samples[i] = value;
      }
      const durationSec = samples.length / 16000;
      if (Math.abs(durationSec - duration) > .025) throw new Error("Speech derivative does not cover the requested interval");
      return { bytes: writeSpeechWav({ rate: 16000, samples }), durationSec };
    },
    // A plain function, not a method: callers take it off the object.
    monoAudio: (path, stream, startSec, endSec, rate, signal) => pcmAudio(path, stream, startSec, endSec, { rate, channels: 1 }, signal),
    pcmAudio,
    async loudnessProfile(path, stream, sourceStartSec, range, signal) {
      const { startSec, endSec } = range, duration = endSec - startSec;
      if (stream.kind !== "audio" || !Number.isInteger(stream.index) || stream.index < 0 || stream.index >= 256 ||
        !stream.channels || stream.channels > AGENT_MEDIA_LIMITS.channels || !Number.isFinite(sourceStartSec) || sourceStartSec < 0 ||
        !Number.isFinite(startSec) || startSec < 0 || !Number.isFinite(duration) || duration <= 0 || duration > AGENT_MEDIA_LIMITS.intervalSeconds + WINDOW_EPSILON) {
        throw new Error("Audio exceeds the quarter-second loudness profile");
      }
      const history = Math.min(3, startSec), seek = sourceStartSec + startSec - history;
      // The meter emits every 100 ms. A second meter delayed by 50 ms covers the alternating
      // quarter-second endpoints exactly, without interpolating LUFS or decoding the file twice.
      // Leading padding aligns both clocks to the requested start. A partial history is never reported.
      const padding = Math.round((3 - history) * 48000);
      const graph = `[0:${stream.index}]aresample=48000:first_pts=0,adelay=${padding}S:all=1,asplit[a][b];`
        + "[a]ebur128@even=framelog=info[even];[b]adelay=2400S:all=1,ebur128@odd=framelog=info[odd]";
      const result = await run("ffmpeg", ["-hide_banner", "-nostats", "-loglevel", "info", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-ss", String(seek), "-t", String(history + duration), "-i", path, "-filter_complex_threads", "1", "-filter_complex", graph,
        "-map", "[even]", "-map", "[odd]", "-map_metadata", "-1", "-f", "null", "-"], signal, 4096, MEASURE_TIMEOUT_MS, 512 * 1024);
      // FFmpeg prints the last sample's timestamp, one sample before the endpoint. At 48 kHz
      // that rounds to the exact tenth in milliseconds. A meter's -120.7 LUFS floor is silence.
      const readings = new Map<number, { momentaryLufs: number | null; shortTermLufs: number | null }>();
      const level = (value: string) => Number.isFinite(Number(value)) && Number(value) > -120.7 ? Number(value) : null;
      for (const match of result.stderr.matchAll(/^\[ebur128@(even|odd) @ [^\]]+\]\s+t:\s*([\d.]+)\s+TARGET:[^\r\n]*?\bM:\s*(-?[\d.]+|-?inf|-?nan)\s+S:\s*(-?[\d.]+|-?inf|-?nan)/gim)) {
        const ms = Math.round(Number(match[2]) * 1000) - 3000 - (match[1] === "odd" ? 50 : 0);
        if (ms >= 0 && ms % 250 === 0) readings.set(ms, { momentaryLufs: level(match[3]!), shortTermLufs: level(match[4]!) });
      }
      const rows = Array.from({ length: loudnessRowCount(duration) }, (_, i) => {
        const atSec = startSec + i * LOUDNESS_STEP_SEC, reading = readings.get(i * LOUDNESS_STEP_SEC * 1000);
        if (!reading) throw new Error("Audio does not cover the loudness interval");
        return { atSec, momentaryLufs: atSec + WINDOW_EPSILON >= .4 ? reading.momentaryLufs : null,
          shortTermLufs: atSec + WINDOW_EPSILON >= 3 ? reading.shortTermLufs : null };
      });
      return { streamIndex: stream.index, rows };
    },
    async musicWindow(path, stream, atSec, signal) {
      if (stream.kind !== "audio" || !Number.isFinite(atSec) || atSec < 0 || !Number.isInteger(stream.index) || stream.index < 0 || stream.index > 255 ||
        !stream.channels || stream.channels > AGENT_MEDIA_LIMITS.channels) throw new Error("Invalid music window");
      // Seek before the input: even two points far apart need only three half-seconds. The meter
      // sees the original channel layout; only the chroma derivative is converted to 16 kHz stereo.
      const frames = MUSIC_CHROMA_RATE * MUSIC_JOIN_WINDOW_SEC;
      const graph = `[0:${stream.index}]atrim=duration=${MUSIC_JOIN_WINDOW_SEC},asplit[m][c];[m]ebur128=framelog=verbose,anullsink;[c]aresample=${MUSIC_CHROMA_RATE},atrim=end_sample=${frames}[chroma]`;
      const result = await run("ffmpeg", ["-hide_banner", "-nostats", "-loglevel", "info", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-ss", String(atSec), "-t", String(MUSIC_JOIN_WINDOW_SEC), "-i", path, "-filter_complex_threads", "1", "-filter_complex", graph, "-map", "[chroma]",
        "-ac", "2", "-ar", String(MUSIC_CHROMA_RATE), "-map_metadata", "-1", "-c:a", "pcm_f32le", "-f", "f32le", "pipe:1"], signal, frames * 2 * 4);
      const { integratedLufs } = parseLoudness(result.stderr);
      return { chroma: musicChroma(result.stdout), loudnessLufs: integratedLufs !== null && integratedLufs > -70 ? integratedLufs : null };
    },
    async loudness(path, stream, startSec, endSec, signal, as, gain) {
      const duration = endSec - startSec;
      if (stream.kind !== "audio" || !Number.isFinite(startSec) || startSec < 0 || !Number.isFinite(duration) || duration <= 0 || duration > 900 + WINDOW_EPSILON) throw new Error("Audio exceeds the loudness profile");
      // An expression is arithmetic on `t` and figures, and goes into the graph between quotes: anything else is refused, not passed on.
      if (gain !== undefined && !/^[0-9a-z+\-*/().,]+$/i.test(gain)) throw new Error("A loudness gain is an expression of figures and t");
      /*
       * The window is cut in the filter chain, ahead of the meter. FFmpeg applies an output's
       * `-ss` and `-t` after the filters, so with those the meter heard the stream from its first
       * sample to the window's end, and a window that did not start at zero came back as the
       * loudness of everything before it as well: a quiet line after a loud one read 6 LU high.
       * ebur128 logs a line each 100 ms (about 1.8 KB a second of sound) and a summary; nothing goes to stdout.
       * `atrim` keeps the file's own clock, so a gain's `t` is seconds of the file, which is what a tame's dips are in.
       */
      const shaped = gain === undefined ? "" : `asetnsamples=n=64:p=0,volume=eval=frame:volume='${gain}',`;
      const result = await run("ffmpeg", ["-hide_banner", "-nostats", "-loglevel", "info", "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-i", path, "-map", `0:${stream.index}`, "-vn", "-sn", "-af", `atrim=start=${startSec}:duration=${duration},${as === "film" ? `${MIX_FORMAT},` : ""}${shaped}ebur128=peak=true`, "-f", "null", "-"],
        signal, 4096, MEASURE_TIMEOUT_MS, Math.ceil(duration * 2400) + 65_536);
      return parseLoudness(result.stderr);
    },
    async tile(path, stream, atSec, size, signal, region) {
      if (stream.kind !== "video" || !Number.isFinite(atSec) || atSec < 0 || !Number.isInteger(size.width) || !Number.isInteger(size.height) ||
        size.width < 16 || size.height < 16 || size.width > 640 || size.height > 640 || size.width % 2 || size.height % 2) throw new Error("Invalid contact sheet tile");
      const bytes = size.width * size.height * 4, crop = regionCrop(region, "Invalid contact sheet tile region");
      const result = await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-threads", "1", "-ss", String(atSec), "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        "-i", path, "-map", `0:${stream.index}`, "-an", "-sn", "-frames:v", "1", "-map_metadata", "-1",
        "-vf", `${crop}scale=${size.width}:${size.height}:force_original_aspect_ratio=decrease:flags=area,pad=${size.width}:${size.height}:(ow-iw)/2:(oh-ih)/2:color=black,format=rgba`,
        "-f", "rawvideo", "pipe:1"], signal, bytes);
      if (result.stdout.length !== bytes) throw new Error("No frame exists at that time");
      return result.stdout;
    },
    async grayFrames(path, stream, startSec, endSec, options, signal) {
      const duration = endSec - startSec, { fps, edge, size } = options, native = parseStreamRate(stream.frameRate);
      if (stream.kind !== "video" || !stream.width || !stream.height || Math.max(stream.width, stream.height) > 3840 || stream.width * stream.height > 3840 * 2160 ||
        fps !== null && (!Number.isInteger(fps) || fps < 1 || fps > 60) || !Number.isInteger(edge) || edge < 16 || edge > 1280 ||
        size && (!Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width < 8 || size.height < 8 || size.width % 2 || size.height % 2 || Math.max(size.width, size.height) > 1280) ||
        !Number.isFinite(startSec) || startSec < 0 || !Number.isFinite(duration) || duration <= 0 || duration > AGENT_MEDIA_LIMITS.intervalSeconds + WINDOW_EPSILON) throw new Error("Video exceeds the measurement frame profile");
      const g = regionGeometry(stream.width, stream.height, options.region, edge), width = size?.width ?? g.outWidth, height = size?.height ?? g.outHeight;
      // A size is two clips met at one scale; bicubic, as the Cut's export enlarges a smaller clip.
      const scale = size ? `scale=${width}:${height}:flags=bicubic` : `scale=${width}:${height}:flags=area`, frameBytes = width * height;
      /*
       * Every native frame has no rate to budget by: a variable-rate file's average says nothing of
       * one interval, which may hold twice as many frames. So the output is bounded by bytes alone.
       */
      const maxFrames = fps === null ? Math.floor(AGENT_MEDIA_LIMITS.pcmBytes / frameBytes) : Math.ceil(duration * fps) + 2;
      if (maxFrames < 2 || maxFrames * frameBytes > AGENT_MEDIA_LIMITS.pcmBytes) throw new Error("Video exceeds the measurement frame profile");
      /*
       * showinfo logs each frame's decoded time, a line of a few hundred bytes, at info level. Its
       * log is bounded at 240 frames a second, the most a stream rate may claim; a file holding
       * more is refused rather than read short.
       */
      const times = options.times === true && fps === null;
      const result = await run("ffmpeg", ["-hide_banner", ...(times ? ["-nostats", "-loglevel", "info"] : ["-loglevel", "error"]), "-threads", "1", "-protocol_whitelist", "file,pipe", "-format_whitelist", FORMATS,
        ...(options.fast && fps !== null ? ["-skip_loop_filter", "all", "-skip_frame", "noref"] : []),
        "-ss", String(startSec), "-t", String(duration), "-i", path, "-map", `0:${stream.index}`, "-an", "-sn", "-map_metadata", "-1",
        "-vf", `crop=${g.cropWidth}:${g.cropHeight}:${g.x}:${g.y},${scale}${fps === null ? "" : `,fps=${fps}`},format=gray${times ? ",showinfo" : ""}`,
        ...(fps === null ? ["-fps_mode", "passthrough"] : []), "-f", "rawvideo", "pipe:1"], signal, maxFrames * frameBytes, MEASURE_TIMEOUT_MS,
        times ? Math.ceil(duration * 240) * 640 + 65_536 : undefined);
      if (!result.stdout.length || result.stdout.length % frameBytes) throw new Error("Invalid measurement frames");
      const frames: Uint8Array[] = [];
      for (let offset = 0; offset < result.stdout.length; offset += frameBytes) frames.push(result.stdout.subarray(offset, offset + frameBytes));
      // Only a resampled read has a known frame count to hold the interval to.
      if (fps !== null && Math.abs(frames.length / fps - duration) > 2 / fps + .05) throw new Error("Decoded video does not cover the requested interval");
      if (!times) return { frames, width, height, fps: fps ?? native };
      // showinfo rounds pts_time. At 24 fps it prints frame 35 as
      // 1.458333, just inside frame 34. Use the filter's own tick count.
      const bases = [...result.stderr.matchAll(/\[Parsed_showinfo_\d+ @ [^\]\r\n]+\]\s+config in time_base:\s*(\d+)\/(\d+)/g)];
      const base = bases.length === 1 ? bases[0] : undefined;
      const frameTimes = Array.from(result.stderr.matchAll(/\bn:\s*\d+\s+pts:\s*(-?\d+)\s+pts_time:([+-]?[\d.]+(?:e[+-]?\d+)?)/g), match => {
        const ticks = Number(match[1]);
        return base && Number(base[1]) > 0 && Number(base[2]) > 0 && Number.isSafeInteger(ticks)
          ? ticks * Number(base[1]) / Number(base[2]) : Number(match[2]);
      });
      if (frameTimes.length !== frames.length || frameTimes.some((at, i) => !Number.isFinite(at) || i > 0 && at <= frameTimes[i - 1]!)) throw new Error("Decoded frames carry no usable times");
      return { frames, width, height, fps: native, times: frameTimes };
    },
  };
}
