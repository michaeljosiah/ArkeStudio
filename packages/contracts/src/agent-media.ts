import { z } from "zod";
import { FullSha256Schema } from "./audio.js";
import { ImageObservationSchema } from "./world-chat-images.js";
import { AgentSpeechTranscriptSchema, AgentTranscriptTextSchema, type AgentSpeechTranscript } from "./agent-audio.js";

import { AgentAudioListeningSchema, AgentListeningFocusesSchema, type AgentAudioListening } from "./agent-listening.js";
import { AgentVoicePitchSchema, AgentVoiceSampleSourceSchema, type AgentVoicePitch, type AgentVoiceSampleSource } from "./agent-measure.js";
import { AGENT_MEDIA_LIMITS, AgentMediaRangeSchema, AgentMediaSourceSchema, agentMediaTime as time, type AgentMediaSource } from "./agent-media-source.js";
import { AgentLoudnessProfileSchema, LOUDNESS_STEP_SEC, loudnessRowCount, type AgentLoudnessProfile, AgentMusicJoinSchema, MUSIC_JOIN_WINDOW_SEC, type AgentMusicJoin, AgentClipQualitySchema, AgentContactSheetSchema, AgentExportReviewSchema, AgentFrameScanSchema, AgentMediaRegionSchema, AgentSongMapSchema, AgentSyncMeasurementSchema,
  type AgentClipQuality, type AgentContactSheet, type AgentExportReview, type AgentFrameScan, type AgentMediaRegion, type AgentSongMap, type AgentSyncMeasurement } from "./agent-measure.js";

export * from "./agent-media-source.js";

export const AGENT_MEDIA_SCHEMA_VERSION = 79;
export const AGENT_PERFORMANCE_MEDIA_SCHEMA_VERSION = 104;
/** A finished export named in a saved media receipt (#2956); older builds cannot replay that source. */
export const AGENT_EXPORT_MEDIA_SCHEMA_VERSION = 128;
export const AGENT_MEDIA_PROFILE = "arke-media-evidence-v1";
export const InspectMediaArgsSchema = z.object({ source: AgentMediaSourceSchema }).strict();
export const SampleVideoArgsSchema = z.object({ source: AgentMediaSourceSchema, range: AgentMediaRangeSchema,
  count: z.number().int().min(1).max(AGENT_MEDIA_LIMITS.frames).default(3),
  streamIndex: z.number().int().min(0).max(255).optional(),
  /** A box to look at closely (eyes, a mouth, a hand), at the source's own resolution (#3072). */
  region: AgentMediaRegionSchema.optional() }).strict();
export const AnalyzeAudioArgsSchema = z.object({ source: AgentMediaSourceSchema, range: AgentMediaRangeSchema,
  streamIndex: z.number().int().min(0).max(255).optional() }).strict();
export const ListenAudioArgsSchema = z.object({ source: AgentMediaSourceSchema, range: AgentMediaRangeSchema.refine(range => range.endSec - range.startSec <= 30, "Listening clips are at most 30 seconds"),
  streamIndex: z.number().int().min(0).max(255).optional(), focuses: AgentListeningFocusesSchema }).strict();
export const ReviewAudioContentArgsSchema = z.object({ source: AgentMediaSourceSchema, range: AgentMediaRangeSchema,
  streamIndex: z.number().int().min(0).max(255).optional(), expectedText: AgentTranscriptTextSchema }).strict();
export const AgentMediaStreamSchema = z.object({ index: z.number().int().min(0).max(255),
  kind: z.enum(["video", "audio", "other"]), codec: z.string().max(80),
  width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
  sampleRate: z.number().int().positive().optional(), channels: z.number().int().positive().optional(),
  timeBase: z.string().max(80).optional(), frameRate: z.string().max(80).optional(),
  durationSec: time.nullable(), startTimeSec: z.number().finite().nullable() }).strict();
export const AgentMediaInventorySchema = z.object({ durationSec: time.nullable(),
  streams: z.array(AgentMediaStreamSchema).max(AGENT_MEDIA_LIMITS.streams) }).strict().refine(value => new Set(value.streams.map(stream => stream.index)).size === value.streams.length, "Stream indices must be unique");
export type AgentMediaInventory = z.infer<typeof AgentMediaInventorySchema>;
const db = z.number().finite().nullable();
export const AudioSignalChannelSchema = z.object({ channel: z.number().int().min(0), samplePeakDbfs: db, rmsDbfs: db,
  samplesAtOrAboveFullScale: z.number().int().min(0), silentSamples: z.number().int().min(0),
  leadingSilenceSec: time, trailingSilenceSec: time, longestSilenceSec: time }).strict();
export const AudioSignalSchema = z.object({ streamIndex: z.number().int().min(0),
  sampleRate: z.number().int().positive().max(AGENT_MEDIA_LIMITS.sampleRate), channels: z.array(AudioSignalChannelSchema).min(1).max(AGENT_MEDIA_LIMITS.channels),
  sampleFrames: z.number().int().positive(), decodedDurationSec: time, pcmHash: FullSha256Schema,
  silenceThresholdDbfs: z.literal(-60), fullScaleThreshold: z.literal(1),
  truePeak: z.literal("not-measured"), integratedLufs: z.literal("not-measured"), loudnessRange: z.literal("not-measured") }).strict();
export type AudioSignal = z.infer<typeof AudioSignalSchema>;
export const AgentMediaFrameSchema = z.object({ requestedSourceTimeSec: time, sourceTimeSec: time,
  viewTimeSec: time, streamIndex: z.number().int().min(0), image: ImageObservationSchema }).strict();
export type AgentMediaObservation = { profile: typeof AGENT_MEDIA_PROFILE; source: AgentMediaSource | AgentVoiceSampleSource; decoderVersion: string; probeVersion: string;
  sourceHash: string; byteLength: number; sourceStartSec: number; sourceEndSec: number | null; inventory: AgentMediaInventory;
  range?: { startSec: number; endSec: number }; frames?: Array<z.infer<typeof AgentMediaFrameSchema>>; audio?: AudioSignal;
  transcript?: AgentSpeechTranscript; listening?: AgentAudioListening; sync?: AgentSyncMeasurement; song?: AgentSongMap; musicJoin?: AgentMusicJoin; quality?: AgentClipQuality; loudness?: AgentLoudnessProfile;
  sheet?: AgentContactSheet; scan?: AgentFrameScan; region?: AgentMediaRegion; review?: AgentExportReview; pitch?: AgentVoicePitch;
  coverage: "metadata-only" | "sampled-frames-only" | "decoded-audio-samples" | "recognized-speech" | "model-audio-listening" | "measured-sync" | "measured-song" | "measured-music-join"
    | "measured-loudness" | "measured-pitch" | "measured-quality" | "contact-sheet" | "frame-scan" | "export-review"; limitations: string[] };
export const AgentMediaObservationSchema: z.ZodType<AgentMediaObservation> = z.object({ profile: z.literal(AGENT_MEDIA_PROFILE), source: z.union([AgentMediaSourceSchema, AgentVoiceSampleSourceSchema]),
  decoderVersion: z.string().min(1).max(200),
  probeVersion: z.string().min(1).max(200),
  sourceHash: FullSha256Schema, byteLength: z.number().int().positive(),
  sourceStartSec: time, sourceEndSec: time.nullable(), inventory: AgentMediaInventorySchema,
  range: AgentMediaRangeSchema.optional(), frames: z.array(AgentMediaFrameSchema).min(1).max(AGENT_MEDIA_LIMITS.frames).optional(),
  listening: AgentAudioListeningSchema.optional(), audio: AudioSignalSchema.optional(), transcript: AgentSpeechTranscriptSchema.optional(),
  sync: AgentSyncMeasurementSchema.optional(), song: AgentSongMapSchema.optional(), musicJoin: AgentMusicJoinSchema.optional(), quality: AgentClipQualitySchema.optional(), loudness: AgentLoudnessProfileSchema.optional(), pitch: AgentVoicePitchSchema.optional(),
  sheet: AgentContactSheetSchema.optional(), scan: AgentFrameScanSchema.optional(), review: AgentExportReviewSchema.optional(),
  /** Sampled frames of a box in the picture, when one was asked for. */
  region: AgentMediaRegionSchema.optional(),
  coverage: z.enum(["metadata-only", "sampled-frames-only", "decoded-audio-samples", "recognized-speech", "model-audio-listening", "measured-sync", "measured-song", "measured-music-join",
    "measured-loudness", "measured-pitch", "measured-quality", "contact-sheet", "frame-scan", "export-review"]),
  limitations: z.array(z.string().min(1).max(500)).min(1).max(8) }).strict().superRefine((value, context) => {
    if (value.sourceEndSec !== null && value.sourceEndSec < value.sourceStartSec) context.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid source interval" });
    if (value.coverage === "sampled-frames-only" && (!value.range || !value.frames || value.audio) ||
      value.coverage === "decoded-audio-samples" && (!value.range || !value.audio || value.frames) ||
      value.coverage === "metadata-only" && (value.frames || value.audio || value.range) ||
      value.coverage === "recognized-speech" && (!value.range || !value.transcript || value.frames || value.audio) ||
      value.coverage !== "recognized-speech" && value.transcript ||
      value.coverage === "model-audio-listening" && (!value.range || !value.listening || value.frames || value.audio || value.transcript) ||
      value.coverage !== "model-audio-listening" && value.listening ||
      value.coverage === "measured-sync" && (!value.range || !value.sync || value.frames || value.audio) ||
      value.coverage !== "measured-sync" && value.sync ||
      value.coverage === "measured-pitch" && (!value.range || !value.pitch || value.frames || value.audio) ||
      value.coverage !== "measured-pitch" && (value.pitch || value.source.kind === "designed-voice" || value.source.kind === "voice-sample") ||
      // A song map can run past the 60 s inspection interval, so it carries its own window instead of a range.
      value.coverage === "measured-song" && (value.range || !value.song || value.frames || value.audio) ||
      value.coverage !== "measured-song" && value.song ||
      value.coverage === "measured-loudness" && (!value.range || !value.loudness || value.frames || value.audio) ||
      value.coverage !== "measured-loudness" && value.loudness ||
      value.coverage === "measured-music-join" && (value.range || !value.musicJoin || value.frames || value.audio) ||
      value.coverage !== "measured-music-join" && value.musicJoin ||
      value.coverage === "measured-quality" && (!value.range || !value.quality || value.frames || value.audio) ||
      value.coverage !== "measured-quality" && value.quality ||
      // A sheet runs past the 60 s inspection interval, so like a song map it carries its own window.
      value.coverage === "contact-sheet" && (value.range || !value.sheet || value.frames || value.audio) ||
      value.coverage !== "contact-sheet" && value.sheet ||
      value.coverage === "frame-scan" && (value.range || !value.scan || value.frames || value.audio) ||
      value.coverage !== "frame-scan" && value.scan ||
      value.coverage === "export-review" && (value.range || !value.review || value.frames || value.audio) ||
      value.coverage !== "export-review" && value.review ||
      value.source.kind !== "export" && value.review?.shots.some(shot => shot.mouthSync !== undefined) ||
      value.region && value.coverage !== "sampled-frames-only") {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Evidence must match its declared coverage" });
    }
    if (value.song && (value.sourceEndSec === null || value.sourceStartSec + value.song.endSec > value.sourceEndSec + .000001 ||
      !value.inventory.streams.some(stream => stream.kind === "audio" && stream.index === value.song!.streamIndex))) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A song map must retain its audio stream and lie inside its source" });
    }
    if (value.pitch && !value.inventory.streams.some(stream => stream.kind === "audio" && stream.index === value.pitch!.streamIndex)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A pitch measurement must retain its selected audio stream" });
    }
    if (value.loudness) {
      const { range, loudness } = value;
      if (!range || !value.inventory.streams.some(stream => stream.kind === "audio" && stream.index === loudness.streamIndex) ||
        loudness.rows.length !== loudnessRowCount(range.endSec - range.startSec) ||
        loudness.rows.some((row, i) => Math.abs(row.atSec - (range.startSec + i * LOUDNESS_STEP_SEC)) > .000001)) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "Loudness rows must cover the selected audio interval on its quarter-second grid" });
      }
    }
    if (value.musicJoin && (value.sourceEndSec === null || value.sourceStartSec + value.musicJoin.toSec + MUSIC_JOIN_WINDOW_SEC > value.sourceEndSec + .000001 ||
      !value.inventory.streams.some(stream => stream.kind === "audio" && stream.index === value.musicJoin!.streamIndex))) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A music join must retain its audio stream and all three windows inside its source" });
    }
    if (value.quality && !value.inventory.streams.some(stream => stream.kind === "video" && stream.index === value.quality!.streamIndex)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A quality measurement must retain its video stream" });
    }
    if (value.sheet && (value.sourceEndSec === null || value.sourceStartSec + value.sheet.endSec > value.sourceEndSec + .001 ||
      !value.inventory.streams.some(stream => stream.kind === "video" && stream.index === value.sheet!.streamIndex) ||
      value.sheet.pages.some(page => page.image.sourceHash !== value.sourceHash || !page.image.posterOnly))) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A contact sheet must retain its video stream, lie inside its source and show only that source" });
    }
    if (value.scan && (value.sourceEndSec === null || value.sourceStartSec + value.scan.endSec > value.sourceEndSec + .001 ||
      !value.inventory.streams.some(stream => stream.kind === "video" && stream.index === value.scan!.streamIndex) ||
      value.scan.pages.some(page => page.image.sourceHash !== value.sourceHash || !page.image.posterOnly))) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "A frame scan must retain its video stream, lie inside its source and show only that source" });
    }
    if (value.sync) {
      const sync = value.sync, kind = sync.method === "mouth" ? "video" : "audio";
      // The reference interval is the take's interval moved onto the reference, so the two have one length.
      if (!value.range || Math.abs((sync.reference.endSec - sync.reference.startSec) - (value.range.endSec - value.range.startSec)) > .000001 ||
        !value.inventory.streams.some(stream => stream.kind === kind && stream.index === sync.streamIndex)) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "A sync measurement must retain the take's measured stream and an interval of the take's length" });
      }
    }
    if (value.listening && (!value.range || Math.abs(value.listening.derivative.durationSec - (value.range.endSec - value.range.startSec)) > .025 ||
      !value.inventory.streams.some(stream => stream.kind === "audio" && stream.index === value.listening!.streamIndex))) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Listening must retain its selected audio stream and interval" });
    }
    if (value.transcript) {
      const transcript = value.transcript;
      if (!value.range || !value.inventory.streams.some(stream => stream.kind === "audio" && stream.index === transcript.streamIndex) ||
        Math.abs(transcript.derivative.durationSec - (value.range.endSec - value.range.startSec)) > .025 ||
        transcript.words.some(word => Math.abs(word.viewStartSec - (value.range!.startSec + word.startSec)) > .000001 ||
          Math.abs(word.viewEndSec - (value.range!.startSec + word.endSec)) > .000001 ||
          Math.abs(word.sourceStartSec - (value.sourceStartSec + word.viewStartSec)) > .000001 ||
          Math.abs(word.sourceEndSec - (value.sourceStartSec + word.viewEndSec)) > .000001) ||
        transcript.stretches?.some(stretch => Math.abs(stretch.viewStartSec - (value.range!.startSec + stretch.startSec)) > .000001 ||
          Math.abs(stretch.viewEndSec - (value.range!.startSec + stretch.endSec)) > .000001)) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "Speech word and stretch times must retain the selected stream and source/view interval" });
      }
    }
    if (value.range && (value.sourceEndSec === null || value.sourceStartSec + value.range.endSec > value.sourceEndSec + .000001)) context.addIssue({ code: z.ZodIssueCode.custom, message: "Evidence interval exceeds its source" });
    for (const frame of value.frames ?? []) {
      if (!value.range || frame.sourceTimeSec < value.sourceStartSec + value.range.startSec || frame.sourceTimeSec >= value.sourceStartSec + value.range.endSec ||
        frame.sourceTimeSec < frame.requestedSourceTimeSec - .000001 || Math.abs(frame.viewTimeSec - (frame.sourceTimeSec - value.sourceStartSec)) > .000001 ||
        frame.image.sourceHash !== value.sourceHash || !frame.image.posterOnly || !value.inventory.streams.some(stream => stream.index === frame.streamIndex && stream.kind === "video")) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "Frame identity and timestamps must belong to the inspected source interval" });
      }
    }
    if (value.audio) {
      const stream = value.inventory.streams.find(stream => stream.kind === "audio" && stream.index === value.audio!.streamIndex);
      if (!stream || stream.sampleRate !== value.audio.sampleRate || stream.channels !== value.audio.channels.length ||
        Math.abs(value.audio.decodedDurationSec - value.audio.sampleFrames / value.audio.sampleRate) > .000001 ||
        !value.range || Math.abs(value.audio.decodedDurationSec - (value.range.endSec - value.range.startSec)) > .05 ||
        value.audio.channels.some((channel, index) => channel.channel !== index || channel.silentSamples > value.audio!.sampleFrames || channel.samplesAtOrAboveFullScale > value.audio!.sampleFrames)) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "Audio measurements must retain the selected stream's sample rate, channel layout and sample coverage" });
      }
    }
  });

/** Keep channel measurements on the original rate/layout; a mono STT derivative is separate. */
export function measureAudioSignal(bytes: Uint8Array, sampleRate: number, channels: number, streamIndex: number, pcmHash: string): AudioSignal {
  if (!Number.isInteger(sampleRate) || sampleRate <= 0 || sampleRate > AGENT_MEDIA_LIMITS.sampleRate ||
    !Number.isInteger(channels) || channels < 1 || channels > AGENT_MEDIA_LIMITS.channels || !bytes.length ||
    bytes.length > AGENT_MEDIA_LIMITS.pcmBytes || bytes.length % (4 * channels)) throw new Error("Unsupported or oversized original-channel PCM");
  const frames = bytes.length / (4 * channels), data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stats = Array.from({ length: channels }, () => ({ peak: 0, squares: 0, full: 0, silent: 0, run: 0, leading: 0, longest: 0, heard: false }));
  for (let frame = 0; frame < frames; frame++) for (let channel = 0; channel < channels; channel++) {
    const value = data.getFloat32((frame * channels + channel) * 4, true), current = stats[channel]!;
    if (!Number.isFinite(value)) throw new Error("Non-finite decoded PCM");
    const magnitude = Math.abs(value); current.peak = Math.max(current.peak, magnitude); current.squares += value * value;
    if (magnitude >= 1) current.full++;
    if (magnitude <= 0.001) { current.silent++; current.run++; }
    else { if (!current.heard) current.leading = current.run; current.longest = Math.max(current.longest, current.run); current.run = 0; current.heard = true; }
  }
  const decibels = (value: number) => value > 0 ? 20 * Math.log10(value) : null;
  return AudioSignalSchema.parse({ streamIndex, sampleRate, sampleFrames: frames, decodedDurationSec: frames / sampleRate, pcmHash,
    silenceThresholdDbfs: -60, fullScaleThreshold: 1, truePeak: "not-measured", integratedLufs: "not-measured", loudnessRange: "not-measured",
    channels: stats.map((current, channel) => ({ channel, samplePeakDbfs: decibels(current.peak), rmsDbfs: decibels(Math.sqrt(current.squares / frames)),
      samplesAtOrAboveFullScale: current.full, silentSamples: current.silent,
      leadingSilenceSec: (current.heard ? current.leading : frames) / sampleRate, trailingSilenceSec: current.run / sampleRate,
      longestSilenceSec: Math.max(current.longest, current.run) / sampleRate })) });
}
