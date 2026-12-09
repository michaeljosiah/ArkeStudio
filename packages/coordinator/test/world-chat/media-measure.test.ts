import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AGENT_REVIEW_SPEECH_SCHEMA_VERSION, AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION, AGENT_SEAM_SCHEMA_VERSION, CHAT_IMAGES_SCHEMA_VERSION, MEASURED_WORD_TIMING_ENGINE, cutRangeFingerprint, newId, productionExportFingerprint, storyTimelineFingerprint, WorldChatCheckReceiptSchema, type ArkeTargetReadPage, type AgentMediaInventory, type AgentMediaRegion, type HarnessAdapter, type TimelineClip, type TimelineClipCommand } from "@arke-studio/contracts";
import { AGENT_REVIEW_DIALOGUE_SCHEMA_VERSION, AGENT_REVIEW_MOUTH_SCHEMA_VERSION, AgentExportReviewSchema, AGENT_SHEET_LIMITS, takeLookKey, TAKE_STRIP_BANDS } from "@arke-studio/contracts";
import { encodePng, solidImage } from "../../src/references/png.js";
import { readSpeechWav, writeSpeechWav } from "../../src/audio/speech-wav.js";
import { recordCompletedExport } from "../../src/productions/export-receipts.js";
import { fileJoinVerdicts, savedCutJoins } from "../../src/productions/join-verdicts.js";
import { fileTakeLooks } from "../../src/productions/take-looks.js";
import { applyHumanTimelineCommand } from "../../src/productions/timeline.js";
import { WorldStore } from "../../src/world/store.js";
import { saveDesignedVoice } from "../../src/voice/designed-library.js";
import { BenchStore, sessionDir, sessionMediaDir } from "../../src/bench/store.js";
import { analyzePcmWav } from "../../src/audio/qc.js";
import { voiceSampleReadRows } from "../../src/world-chat/production-reads.js";
import { AGENT_VOICE_PITCH_SCHEMA_VERSION } from "@arke-studio/contracts";
import { WorldChatStore, conversationDir } from "../../src/world-chat/store.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { ConversationImages } from "../../src/world-chat/images.js";
import { ConversationMediaInspection } from "../../src/world-chat/media-inspection.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { WorldQueryServer } from "../../src/harness/world-query.js";
import { regionGeometry, type AgentMediaTools } from "../../src/media/agent-media-tools.js";
import { bandCellWidth, nameLabel } from "../../src/media/contact-sheet.js";
import { kitFilePath } from "../../src/world/reference-files.js";
import { takeStripImageId } from "../../src/world-chat/take-strip.js";
import { frameScanInSnapshot } from "../../src/world-chat/media-measure.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

const hash = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const FRAME_PNG = encodePng(solidImage(3, 2, [22, 33, 44, 255]));
const RATE = 16000, TAKE = Buffer.from("TAKE fixture"), SONG = Buffer.from("SONG fixture");

/** Ten seconds of syllables of noise: the song. */
const song = (() => {
  let state = 17;
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const envelope = new Float32Array(10 * RATE), samples = new Float32Array(10 * RATE);
  for (let at = 0; at < envelope.length;) {
    const length = Math.round((.08 + random() * .22) * RATE), level = .1 + random() * .7;
    for (let i = at; i < Math.min(envelope.length, at + length); i++) envelope[i] = level;
    at += length + Math.round((.04 + random() * .16) * RATE);
  }
  for (let i = 0; i < samples.length; i++) samples[i] = envelope[i]! * (random() * 2 - 1);
  return { envelope, samples };
})();
/** The take was made from the slice at 2.0 s and sings 120 ms late; its mouth moves 80 ms late. */
const SLICE = 2, SOUND_LATE = .12, MOUTH_LATE = .08;
const songAt = (sec: number) => { const i = Math.round(sec * RATE); return i >= 0 && i < song.samples.length ? song.samples[i]! : 0; };
const envelopeAt = (sec: number) => { const i = Math.round(sec * RATE); return i >= 0 && i < song.envelope.length ? song.envelope[i]! : 0; };

/** Thirty seconds at 100 bpm from 0.3 s, a kick on each beat; and its stem, sung from 2 to 9 s and from 14 to 20 s. */
const GROOVE = Buffer.from("GROOVE fixture"), STEM = Buffer.from("STEM fixture"), GROOVE_SEC = 30;
const grooveAt = (sec: number) => {
  const sinceBeat = (sec - .3) % .6;
  if (sec < .3 || sinceBeat > .15) return 0;
  return .8 * Math.exp(-sinceBeat / .04) * Math.sin(2 * Math.PI * 60 * sinceBeat) + .4 * Math.exp(-sinceBeat / .003) * Math.sin(1e5 * sec * sec);
};
const stemAt = (sec: number) => sec >= 2 && sec < 9 || sec >= 14 && sec < 20 ? .3 * Math.sin(2 * Math.PI * 220 * sec) : 0;
/**
 * A 20 s film, for a contact sheet found in the picture, and a 6 s export of a two-clip timeline.
 * The film's shots change on its own 30 fps frames 97, 225 and 362: 3.233, 7.5 and 12.067 s. Read
 * ten frames a second they are found at 3.2, 7.5 and 12.1 s, because the resampler's frame for a
 * tenth is the film's last frame before a twentieth of a second past it. So the first cut falls a
 * frame after the time it is found at, and the last a frame before.
 */
const FILM = Buffer.from("FILM fixture"), EXPORT = Buffer.from("EXPORT fixture"), FILM_CUT_FRAMES = [97, 225, 362];
const filmFrame = (frame: number, pixels: number) => new Uint8Array(pixels).fill(40 + 50 * FILM_CUT_FRAMES.filter(cut => cut <= frame).length + frame % 3);
/** The film's picture, and sound of `soundSec` when it has any: a sound can stop before its picture, as Seedance's boards' do. */
const filmInventory = (durationSec: number, soundSec?: number, fps = 30): AgentMediaInventory => ({ durationSec, streams: [
  { index: 0, kind: "video", codec: "fixture", width: 1280, height: 720, frameRate: `${fps}/1`, durationSec, startTimeSec: 0 },
  ...(soundSec === undefined ? [] : [{ index: 1, kind: "audio" as const, codec: "fixture", sampleRate: 48000, channels: 2, durationSec: soundSec, startTimeSec: 0 }])] });
/** As FFmpeg's decoders do, through the media tools' own check: a read past a stream's own end decodes short, and is refused. */
const covers = (stream: AgentMediaInventory["streams"][number], endSec: number, slack: number) => {
  if (stream.durationSec !== null && endSec > (stream.startTimeSec ?? 0) + stream.durationSec + slack) throw new Error("Decoded audio does not cover the requested interval");
};
/** A second, sharper 1080p version of the take for clip_quality's comparison. */
const TAKE2 = Buffer.from("TAKE2 fixture");
const take2Inventory: AgentMediaInventory = { durationSec: 6, streams: [{ index: 0, kind: "video", codec: "fixture", width: 1920, height: 1080, frameRate: "30/1", durationSec: 6, startTimeSec: 0 }] };
/**
 * A pattern panned about two pixels a frame, 24 fps motion carried at 30 (every fifth frame
 * repeats). The sharper copy is the same clip with its detail strengthened, as an upscale gives.
 */
const panFrame = (width: number, height: number, shift: number, contrast: number) => {
  const frame = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = (x + shift) * 1280 / width, v = y * 720 / height;
    frame[y * width + x] = Math.max(0, Math.min(255, Math.round(128 + contrast * (40 * Math.sin(u * .37) * Math.cos(v * .23) + 20 * Math.sin(u * .9 + v * .7)))));
  }
  return frame;
};
const takeInventory: AgentMediaInventory = { durationSec: 6, streams: [
  { index: 0, kind: "video", codec: "fixture", width: 1280, height: 720, frameRate: "30/1", durationSec: 6, startTimeSec: 0 },
  { index: 1, kind: "audio", codec: "fixture", sampleRate: RATE, channels: 1, durationSec: 6, startTimeSec: 0 },
] };
const songInventory: AgentMediaInventory = { durationSec: 10, streams: [{ index: 0, kind: "audio", codec: "fixture", sampleRate: RATE, channels: 1, durationSec: 10, startTimeSec: 0 }] };

/** A word of the film's sound, on the film's own clock, for a harness that can hear; `untimed` is one the measured reader cannot place. */
type Said = { text: string; startSec: number; probability?: number; untimed?: boolean };
async function harness(options: { onTile?: (signal: AbortSignal) => Promise<void>; onDialogue?: () => Promise<void>; songStreams?: AgentMediaInventory["streams"]; noMeasure?: boolean; said?: () => Said[]; filmSoundSec?: number; exportSoundSec?: number; exportDurationSec?: number; exportFps?: number } = {}) {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir); closeOnCleanup(() => store.close());
  const cv = newId("cv"), runId = newId("run"), takeId = newId("ar"), songId = newId("ar"), chat = new WorldChatStore(conversationDir(dir, cv));
  await chat.create(cv, "2026-11-17T00:00:00Z"); await chat.append({ type: "conversation.created", title: "Sync", entryContext: { kind: "world" } });
  const artifact = (id: string, kind: string, file: string, bytes: Buffer) => [
    { path: `artifacts/${file}`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: bytes.toString("base64") },
    { path: `artifacts/${file.replace(/\.\w+$/, "")}.json`, action: "create" as const, baseHash: null, content: JSON.stringify({ id, kind, file, hash: hash(bytes), links: [], origin: { by: "user" }, created: "2026-11-17T00:00:00Z" }) }];
  const grooveId = newId("ar"), stemId = newId("ar"), take2Id = newId("ar"), filmId = newId("ar");
  await store.commit({ kind: "media-fixture", source: "test", files: [...artifact(takeId, "video", "take.mp4", TAKE), ...artifact(songId, "audio", "song.mp3", SONG),
    ...artifact(grooveId, "audio", "groove.mp3", GROOVE), ...artifact(stemId, "audio", "stem.wav", STEM), ...artifact(take2Id, "video", "take2.mp4", TAKE2),
    ...artifact(filmId, "video", "film.mp4", FILM)] });
  const leases = new QueryLeaseRegistry(() => store.worldId), lease = leases.mint({ worldId: store.worldId, conversationId: cv, runId, allowedAttachmentIds: [] });
  const stop = new AbortController();
  const adapter = { imageInput: true, imageInputForSession: () => true, imageDestinationForSession: () => ({ provider: "test-provider", local: true }) } as unknown as HarnessAdapter;
  const images = new ConversationImages(store, leases, { adapter, allowed: async () => true, publish: async () => {} }); images.start(runId, "session", stop.signal);
  const calls: Array<{ what: string; startSec: number; endSec: number; region?: AgentMediaRegion; fps?: number; width?: number }> = [];
  let heardFrom = 0;
  const which = async (path: string) => { const bytes = await readFile(path); return bytes.equals(GROOVE) ? "groove" : bytes.equals(STEM) ? "stem" : bytes.equals(SONG) ? "song" : bytes.equals(TAKE2) ? "take2"
    : bytes.equals(FILM) ? "film" : bytes.equals(EXPORT) ? "export" : "take"; };
  const tools: AgentMediaTools = {
    version: async () => "ffmpeg version fixture", probeVersion: async () => "ffprobe version fixture",
    probe: async path => {
      const kind = await which(path);
      if (kind === "groove" || kind === "stem") return { durationSec: GROOVE_SEC, streams: [{ ...songInventory.streams[0]!, durationSec: GROOVE_SEC }] };
      if (kind === "take2") return take2Inventory;
      if (kind === "film") return filmInventory(20, options.filmSoundSec);
      if (kind === "export") return filmInventory(options.exportDurationSec ?? 6, options.exportSoundSec ?? options.exportDurationSec ?? 6, options.exportFps);
      return kind === "song" ? { ...songInventory, streams: options.songStreams ?? songInventory.streams } : takeInventory;
    },
    frame: async (_path, _stream, at, end, _signal, region) => { calls.push({ what: "frame", startSec: at, endSec: end, region }); return { bytes: FRAME_PNG, width: 3, height: 2, sourceTimeSec: at }; },
    audio: async () => { throw new Error("no channel QC in this fixture"); },
    ...(options.noMeasure ? {} : {
      dialoguePcm: async plan => {
        await options.onDialogue?.();
        const startSec = plan.audio[0]!.sourceInSec;
        calls.push({ what: "isolated dialogue", startSec, endSec: startSec + plan.totalSec });
        return Float32Array.from({ length: Math.round(plan.totalSec * RATE) }, (_, i) => {
          const at = i / RATE, line = plan.audio.find(item => item.startSec <= at && item.endSec > at);
          return line ? songAt(SLICE + line.sourceInSec + at - line.startSec - SOUND_LATE) : 0;
        });
      },
      pcmAudio: async (path, _stream, startSec, endSec, format) => {
        const kind = await which(path), frames = Math.round((endSec - startSec) * format.rate), out = new Float32Array(frames * format.channels);
        calls.push({ what: `${kind}@${format.rate}x${format.channels}`, startSec, endSec });
        for (let i = 0; i < frames; i++) {
          const t = startSec + i / format.rate, value = kind === "stem" ? stemAt(t) : grooveAt(t);
          for (let c = 0; c < format.channels; c++) out[i * format.channels + c] = value;
        }
        return out;
      },
      monoAudio: async (path, stream, startSec, endSec, rate) => {
        if (rate === 8000) {
          const pcm = readSpeechWav(await readFile(path));
          const stride = pcm.rate / rate;
          assert(Number.isInteger(stride));
          return Float32Array.from({ length: Math.round((endSec - startSec) * rate) }, (_, i) => pcm.samples[Math.round(startSec * pcm.rate) + i * stride]!);
        }
        const kind = await which(path), songSide = kind === "song"; calls.push({ what: kind, startSec, endSec });
        covers(stream, endSec, .05);
        assert.equal(rate, RATE);
        const out = new Float32Array(Math.round((endSec - startSec) * rate));
        // The export's mix is the song from the slice; a take carries that same sound 120 ms late; a film's sound is a steady tone, the same room under every shot.
        for (let i = 0; i < out.length; i++) {
          const t = startSec + i / rate;
          out[i] = songSide ? songAt(t) : kind === "export" ? songAt(SLICE + t) : kind === "film" ? .05 * Math.sin(2 * Math.PI * 220 * t) : songAt(SLICE + t - SOUND_LATE);
        }
        return out;
      },
      loudnessProfile: async (_path, stream, _sourceStart, range) => ({ streamIndex: stream.index,
        rows: Array.from({ length: Math.ceil((range.endSec - range.startSec) * 4) }, (_, i) => ({
          atSec: range.startSec + i * .25, momentaryLufs: -20 - i, shortTermLufs: -19,
        })) }),
      musicWindow: async (_path, _stream, atSec) => {
        calls.push({ what: "music window", startSec: atSec, endSec: atSec + .5 });
        const chroma = new Float64Array(12); chroma[atSec < 10 ? 0 : 6] = 1;
        return { chroma, loudnessLufs: atSec < 10 ? -18 : -12 };
      },
      loudness: async () => ({ integratedLufs: -14, rangeLu: 5, truePeakDbtp: -.4, shortTermMaxLufs: -11 }),
      /*
       * The derivative the local readers are given: a tone under each word of `said` and quiet
       * between, so the stretches of voice are found where the words are. The first sample of each
       * twentieth of a second holds that step's number, which is how the readers below know where
       * in the window a stretch they are handed begins.
       */
      ...(options.said ? { speechAudio: async (_path: string, stream: AgentMediaInventory["streams"][number], startSec: number, endSec: number) => {
        heardFrom = startSec; calls.push({ what: "speech", startSec, endSec });
        covers(stream, endSec, .025);
        const samples = new Float32Array(Math.round((endSec - startSec) * 16000));
        for (const word of options.said!()) {
          const from = Math.round((word.startSec - startSec) * 16000);
          for (let i = Math.max(0, from); i < Math.min(samples.length, from + 3200); i++) samples[i] = .25 * Math.sin(2 * Math.PI * 220 * i / 16000);
        }
        for (let step = 0; step * 800 < samples.length; step++) samples[step * 800] = (step + 1) / 32768;
        return { bytes: writeSpeechWav({ rate: 16000, samples }), durationSec: samples.length / 16000 };
      } } : {}),
      // A box of the frame (a take strip's band, issue 3500) is told apart by its region and its width.
      tile: async (_path, _stream, atSec, size, _signal, region) => {
        await options.onTile?.(_signal);
        calls.push({ what: "tile", startSec: atSec, endSec: atSec, ...(region ? { region, width: size.width } : {}) });
        return new Uint8Array(size.width * size.height * 4).fill(Math.round(atSec * 10) % 256);
      },
      grayFrames: async (path, stream, startSec, endSec, frameOptions) => {
        if (frameOptions.fps === 10 && await which(path) === "film") {
          // Each shot a flat grey of its own, with a little movement inside it; each tenth shows the film's last frame before a twentieth past it.
          calls.push({ what: "film@10", startSec, endSec });
          return { frames: Array.from({ length: Math.round((endSec - startSec) * 10) }, (_, k) => filmFrame(Math.ceil((startSec + k / 10 + .05) * 30 - 1e-6) - 1, 64 * 36)),
            width: 64, height: 36, fps: 10 };
        }
        if (frameOptions.fps === null) {
          const kind = await which(path), size = frameOptions.size ?? (() => { const g = regionGeometry(stream.width!, stream.height!, frameOptions.region, frameOptions.edge); return { width: g.outWidth, height: g.outHeight }; })();
          calls.push({ what: `${kind}@${size.width}x${size.height}`, startSec, endSec, region: frameOptions.region });
          if (kind === "film") {
            // The film's own frames in the interval, each at its own time from the read's start.
            const first = Math.ceil(startSec * 30 - 1e-6), count = Math.ceil(endSec * 30 - 1e-6) - first;
            const frames = Array.from({ length: count }, (_, k) => filmFrame(first + k, size.width * size.height));
            return { frames, width: size.width, height: size.height, fps: 30, ...(frameOptions.times ? { times: frames.map((_, k) => (first + k) / 30 - startSec) } : {}) };
          }
          const fps = kind === "export" ? options.exportFps ?? 30 : 30;
          const count = Math.round((endSec - startSec) * fps), first = Math.round(startSec * fps);
          const frames = Array.from({ length: count }, (_, k) => {
            const n = first + k, shown = Math.floor(n * 24 / fps) * 2.5;
            return panFrame(size.width, size.height, shown, kind === "take2" ? 1.5 : 1);
          });
          return { frames, width: size.width, height: size.height, fps, ...(frameOptions.times ? { times: frames.map((_, k) => k / fps) } : {}) };
        }
        const exported = await which(path) === "export";
        calls.push({ what: exported ? "export mouth" : "mouth", startSec, endSec, region: frameOptions.region, fps: frameOptions.fps ?? undefined });
        const frames: Uint8Array[] = [];
        const fps = frameOptions.fps;
        // The export's picture trails its isolated dialogue by six steps. Its left edge stays still.
        const delay = exported ? SOUND_LATE + .24 : MOUTH_LATE;
        for (let k = 0; k < Math.round((endSec - startSec) * fps); k++) {
          const from = SLICE + startSec + k / fps - delay; let sum = 0;
          for (let s = 0; s < 40; s++) sum += envelopeAt(from + s / 1000);
          const value = exported && frameOptions.region?.x === 0 ? 40 : Math.round(40 + 200 * sum / 40);
          frames.push(new Uint8Array(96 * 40).fill(value));
        }
        return { frames, width: 96, height: 40, fps };
      },
    }),
  };
  // The words `said` puts in the stretch a reader is handed, each at its time from the stretch's start.
  const inStretch = (bytes: Uint8Array) => {
    const pcm = readSpeechWav(bytes), seconds = pcm.samples.length / 16000, from = heardFrom + (Math.round(pcm.samples[0]! * 32768) - 1) * .05;
    return { seconds, words: options.said!().filter(word => word.startSec >= from - 1e-6 && word.startSec < from + seconds - 1e-6)
      .map(word => ({ word, startSec: Math.max(0, word.startSec - from) })) };
  };
  // The measured reader hears them with their times, and refuses a stretch holding a word it cannot time; the plain reader gives the stretch's text alone.
  const speech = options.said && (async (bytes: Uint8Array) => {
    const { seconds, words } = inStretch(bytes);
    if (words.some(({ word }) => word.untimed)) throw new Error("a word has no usable timing or an unresolved pause");
    const timed = words.map(({ word, startSec }) => ({ text: word.text, startSec, endSec: Math.min(seconds, startSec + .2), probability: word.probability ?? .9 }));
    return { text: timed.map(word => word.text).join(" "), seconds, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" }, words: timed };
  });
  const speechText = options.said && (async (bytes: Uint8Array) => inStretch(bytes).words.map(({ word }) => word.text).join(" "));
  const media = new ConversationMediaInspection(store, leases, { images, tools, ...(speech && speechText ? { speech, speechText } : {}) }); media.start(runId, stop.signal);
  const retrieval = new WorldChatRetrieval({ leases, getBundle: () => store.getBundle(), getIndex: () => null, attachments: new WorldChatAttachmentStore(dir), findAttachment: async () => null,
    getCutRepeatRows: (lease, productionId, revision, block, fingerprint) => media.cutRepeats(lease, productionId, revision, block, fingerprint),
    readImage: (lease, args) => images.read(lease, args), readMedia: (lease, name, args) => media.read(lease, name, args) });
  return { store, lease, retrieval, calls, stop, take: { kind: "artifact" as const, id: takeId }, song: { kind: "artifact" as const, id: songId },
    groove: { kind: "artifact" as const, id: grooveId }, stem: { kind: "artifact" as const, id: stemId }, take2: { kind: "artifact" as const, id: take2Id },
    film: { kind: "artifact" as const, id: filmId }, takeId, take2Id,
    loaded: () => new WorldChatService(dir).load(cv) };
}

test("voice_pitch measures the audition saved with a voice's acoustic revision and journals its register", async () => {
  const h = await harness();
  const sample = writeSpeechWav({ rate: 8000, samples: Float32Array.from({ length: 8000 }, (_, i) => .4 * Math.sin(2 * Math.PI * i * 176 / 8000)) });
  const voice = await saveDesignedVoice(h.store, { voice: { remoteId: "voice_pitch_example", model: "gemini-3.8-flash-tts",
    name: "Speaker", description: "Median register between 200 and 230 Hz", language: "en", expiresAt: new Date(Date.now() + 86_400_000).toISOString() },
    sample: { name: "audition.wav", contentType: "audio/wav", data: sample } }, { requestId: "voice-pitch-test" });
  const source = { kind: "designed-voice", voiceId: voice.id, revision: voice.revision };
  assert(voiceSampleReadRows(h.store.getBundle(), []).some(row => JSON.stringify(row.value).includes(voice.id)));
  const args = { source, range: { startSec: 0, endSec: 1 }, expectedRegister: { minHz: 200, maxHz: 230 } };
  const result = await h.retrieval.call(h.lease.token, "voice_pitch", args);
  const media = result.receipt.media!;
  assert.equal(media.sourceHash, hash(sample));
  assert.deepEqual(media.source, source);
  assert.equal(media.coverage, "measured-pitch");
  assert(Math.abs(media.pitch!.medianHz! - 176) < 2);
  assert.equal(media.pitch!.voicedFraction, 1);
  assert.equal(media.pitch!.comparison, "below");
  assert.equal(WorldChatCheckReceiptSchema.safeParse(result.receipt).success, true);
  assert.equal((await h.loaded())!.mediaReceipts!.length, 1);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_VOICE_PITCH_SCHEMA_VERSION);
  await assert.rejects(h.retrieval.call(h.lease.token, "voice_pitch", { ...args, range: { startSec: 0, endSec: 61 } }), /valid interval/);
  assert.equal((await h.retrieval.call(h.lease.token, "voice_pitch", { ...args, source: { ...source, revision: 2 } })).receipt.status, "unavailable");
});

test("voice_pitch reads the named character sample, production take and Bench voice take independently of selection", async () => {
  const h = await harness(), at = "2026-11-17T00:00:00Z", sheetId = "maren-kest";
  const wav = writeSpeechWav({ rate: 48_000, samples: Float32Array.from({ length: 48_000 }, (_, i) => .4 * Math.sin(2 * Math.PI * i * 132 / 48_000)) });
  const sampleHash = hash(wav), report = analyzePcmWav(wav, at);
  const kitDir = join(h.store.dir, "references", sheetId), kitPath = join(kitDir, "kit.json");
  const kit = JSON.parse(await readFile(kitPath, "utf8"));
  const file = `voice/${sampleHash.replace(":", "-")}.wav`;
  kit.designatedVoiceSample = { schemaVersion: 1, file, operationId: randomUUID(), designatedAt: at, warningCodes: [], attestations: [],
    provenance: { schemaVersion: 1, source: { kind: "legacy-character-sample", sheetId, sourceFile: "voice/clone.wav", legacySource: "cloning-recording",
      legacyDesignatedAt: at, sourceMediaHash: sampleHash }, sourceTechnical: report.technical, outputHash: sampleHash, outputTechnical: report.technical,
      preparation: [], qualityReport: report, createdAt: at } };
  await mkdir(join(kitDir, "voice"), { recursive: true });
  await writeFile(join(kitDir, file), wav);
  await writeFile(kitPath, JSON.stringify(kit));
  const productionId = "saltlight", base = h.store.getBundle().productions.find(p => p.meta.id === productionId)!.takes[0]!, takeId = newId("tk");
  await h.store.commit({ kind: "voice-pitch-fixture", source: "test", files: [
    { path: `productions/${productionId}/takes/${takeId}/take.json`, action: "create", baseHash: null,
      content: JSON.stringify({ ...base, id: takeId, media: "line.wav", mediaHash: sampleHash }) },
    { path: `productions/${productionId}/takes/${takeId}/line.wav`, action: "create", baseHash: null, encoding: "base64", content: Buffer.from(wav).toString("base64") },
  ] });
  const sessionId = newId("sess"), benchId = newId("tk"), bench = new BenchStore(sessionDir(h.store.dir, sessionId));
  await bench.create(sessionId, at);
  await bench.append({ type: "takes-reserved", takes: [{ id: benchId, n: 1, requestId: "fixture", request: { mode: "voice", brief: "Line", references: [], keyframes: [],
    provider: "google", model: "fixture", params: { kind: "voice", count: 1 } }, createdAt: at }] });
  const media = join(h.store.dir, sessionMediaDir(sessionId, benchId));
  await mkdir(media, { recursive: true }); await writeFile(join(media, "line.wav"), wav);
  await bench.append({ type: "take-completed", takeId: benchId, media: { file: "line.wav", hash: sampleHash }, completedAt: at });
  const range = { startSec: 0, endSec: 1 };
  for (const source of [{ kind: "voice-sample", sheetId, hash: sampleHash }, { kind: "production-take", productionId, takeId }, { kind: "bench-take", sessionId, takeId: benchId }]) {
    const result = await h.retrieval.call(h.lease.token, "voice_pitch", { source, range });
    assert.deepEqual(result.receipt.media?.source, source);
    assert(Math.abs(result.receipt.media!.pitch!.medianHz! - 132) < 2);
  }
  const wrongHash = `sha256:${"0".repeat(64)}`;
  const mismatch = await h.retrieval.call(h.lease.token, "voice_pitch", { source: { kind: "voice-sample", sheetId, hash: wrongHash }, range });
  assert.equal(mismatch.receipt.status, "unavailable");
});

test("a take that sings 120 ms late against the song: measured, follows, start it 120 ms later; the receipt raises schema 140", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "measure_sync", { source: h.take, range: { startSec: .5, endSec: 3.5 }, reference: { source: h.song, startSec: 2.5 } });
  const media = outcome.receipt.media!, sync = media.sync!;
  assert.equal(outcome.receipt.status, "complete"); assert.equal(outcome.receipt.tool, "measure-sync"); assert.equal(media.coverage, "measured-sync");
  assert.equal(sync.method, "soundtrack"); assert.equal(sync.streamIndex, 1); assert.equal(sync.lagSec, .12); assert.ok(sync.correlation! > .9);
  assert.equal(sync.follows, true); assert.equal(sync.sourceShiftSec, .12);
  assert.deepEqual({ ...sync.reference }, { source: h.song, sourceHash: hash(SONG), streamIndex: 0, startSec: 2.5, endSec: 5.5 });
  assert.deepEqual(h.calls.map(call => [call.what, call.startSec, call.endSec]), [["song", 2.5, 5.5], ["take", .5, 3.5]]);
  assert.match(outcome.receipt.querySummary!, /^Lip sync measured/); assert.match(media.limitations.join(" "), /not that the words are the same/);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal((await h.loaded())!.mediaReceipts!.length, 1);
  assert.equal(h.store.getBundle().meta.schemaVersion, 140);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: 139 }), /newer|version|schema/i);
});

test("the mouth method reads frames from the box round the mouth and finds a mouth 80 ms late", async () => {
  const h = await harness(), region = { x: .4, y: .5, width: .2, height: .15 };
  const outcome = await h.retrieval.call(h.lease.token, "measure_sync", { source: h.take, range: { startSec: .5, endSec: 4.5 }, reference: { source: h.song, startSec: 2.5 }, method: "mouth", region });
  const sync = outcome.receipt.media!.sync!;
  assert.equal(sync.method, "mouth"); assert.equal(sync.streamIndex, 0); assert.deepEqual({ ...sync.region }, region);
  assert.equal(sync.stepSec, .04); assert.equal(sync.lagSec, .08); assert.equal(sync.takeActiveFraction, null);
  const mouth = h.calls.find(call => call.what === "mouth")!;
  assert.deepEqual({ ...mouth.region }, region); assert.equal(mouth.fps, 25);
  assert.match(outcome.receipt.media!.limitations.join(" "), /coarse proxy/);
});

test("a measurement refuses a mouth without its box, a reference interval past its end, and an ambiguous reference track", async () => {
  const h = await harness();
  const args = { source: h.take, range: { startSec: .5, endSec: 3.5 }, reference: { source: h.song, startSec: 2.5 } };
  await assert.rejects(h.retrieval.call(h.lease.token, "measure_sync", { ...args, method: "mouth" }), /region round the mouth/);
  await assert.rejects(h.retrieval.call(h.lease.token, "measure_sync", { ...args, reference: { source: h.song, startSec: 8 } }), /past the end of the reference/);
  const two = await harness({ songStreams: [songInventory.streams[0]!, { ...songInventory.streams[0]!, index: 1 }] });
  await assert.rejects(two.retrieval.call(two.lease.token, "measure_sync", { ...args, source: two.take, reference: { source: two.song, startSec: 2.5 } }), /explicit audio stream of the reference/);
  const chosen = await two.retrieval.call(two.lease.token, "measure_sync", { ...args, source: two.take, reference: { source: two.song, startSec: 2.5, streamIndex: 1 } });
  assert.equal(chosen.receipt.media!.sync!.reference.streamIndex, 1);
  assert.equal((await h.loaded())!.mediaReceipts, undefined);
});

test("a host without the measurement decoder refuses without a receipt or a schema raise", async () => {
  const h = await harness({ noMeasure: true }), before = h.store.getBundle().meta.schemaVersion;
  const outcome = await h.retrieval.call(h.lease.token, "measure_sync", { source: h.take, range: { startSec: .5, endSec: 3.5 }, reference: { source: h.song, startSec: 2.5 } });
  assert.equal(outcome.receipt.status, "unavailable");
  assert.equal(h.store.getBundle().meta.schemaVersion, before); assert.equal((await h.loaded())!.mediaReceipts, undefined);
});

test("song_map: 100 bpm, beats on the kicks, the Studio's sections, and where the stem sings; the accents raise schema 183", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "song_map", { source: h.groove, vocal: { source: h.stem } });
  const media = outcome.receipt.media!, song = media.song!;
  assert.equal(outcome.receipt.status, "complete"); assert.equal(outcome.receipt.tool, "song-map"); assert.equal(media.coverage, "measured-song"); assert.equal(media.range, undefined);
  assert.equal(song.startSec, 0); assert.equal(song.endSec, GROOVE_SEC); assert.ok(Math.abs(song.tempoBpm! - 100) < .5, String(song.tempoBpm));
  for (const beat of song.beats) assert.ok(Math.abs(((beat - .3) / .6) - Math.round((beat - .3) / .6)) * .6 < .03, `beat ${beat} off the kicks`);
  assert.ok(song.beats.length >= 45, String(song.beats.length));
  assert.equal(song.sections[0]!.startSec, 0); assert.equal(song.sections[song.sections.length - 1]!.endSec, GROOVE_SEC);
  assert.deepEqual(song.vocal!.intervals, [{ startSec: 2, endSec: 9 }, { startSec: 14, endSec: 20 }]);
  assert.equal(song.vocal!.sourceHash, hash(STEM));
  assert.ok(Math.abs(song.sections.reduce((sum, s) => sum + s.vocalFraction! * (s.endSec - s.startSec), 0) - 13) < .2);
  // Sections come from the effects analysis, fed 48 kHz stereo; beats and voice from 16 kHz mono.
  assert.ok(h.calls.some(call => call.what === "groove@48000x2") && h.calls.some(call => call.what === "groove@16000x1") && h.calls.some(call => call.what === "stem@16000x1"));
  assert.match(outcome.receipt.querySummary!, /^Song mapped/);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(h.store.getBundle().meta.schemaVersion, 183);
  assert.equal(song.accentStrengths!.length, song.beats.length); assert.equal(Math.max(...song.accentStrengths!), 1);
  const old = { ...song }; delete old.accentStrengths;
  assert.ok(WorldChatCheckReceiptSchema.safeParse({ ...outcome.receipt, media: { ...media, song: old } }).success);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: 182 }), /newer|version|schema/i);
});

test("a persisted legacy song map reads at schema 141; recording an empty accent array raises 183", async () => {
  const h = await harness(), span = { startSec: 0, endSec: .25 };
  const metadata = (await h.retrieval.call(h.lease.token, "inspect_media", { source: h.groove })).receipt;
  const legacy = WorldChatCheckReceiptSchema.parse({ ...metadata, id: newId("check"), tool: "song-map", media: {
    ...metadata.media!, coverage: "measured-song", song: { streamIndex: 0, ...span, tempoBpm: null, beats: [], vocal: null,
      sections: [{ ...span, loudnessDbfs: null, vocalFraction: null }] },
  } });
  await h.store.raiseSchemaBoundary(141, "agent-media-evidence");
  const chat = new WorldChatStore(conversationDir(h.store.dir, h.lease.conversationId));
  await h.store.ownedWrite(() => chat.append({ type: "media.receipt", receipt: legacy }));
  assert.equal((await h.loaded())!.mediaReceipts!.find(row => row.id === legacy.id)!.media!.song!.accentStrengths, undefined);
  await readWorldMeta(h.store.dir, { supports: 141 });
  assert.equal(h.store.getBundle().meta.schemaVersion, 141);

  // The first quarter-second precedes the groove's first attack.
  const current = (await h.retrieval.call(h.lease.token, "song_map", { source: h.groove, window: span })).receipt;
  const observed = (await h.loaded())!.mediaReceipts!.find(row => row.id === current.id)!.media!.song!;
  assert.deepEqual(observed.beats, []); assert.deepEqual(observed.accentStrengths, []);
  assert.equal(h.store.getBundle().meta.schemaVersion, 183);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: 182 }), /newer|version|schema/i);
});

test("song_map reads a window on the source's clock and refuses one past the end", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "song_map", { source: h.groove, window: { startSec: 10, endSec: 25 } });
  const song = outcome.receipt.media!.song!;
  assert.equal(song.startSec, 10); assert.equal(song.endSec, 25); assert.equal(song.vocal, null);
  assert.ok(song.beats.every(beat => beat >= 10 && beat <= 25) && song.beats.length >= 20);
  assert.ok(h.calls.filter(call => call.what.startsWith("groove")).every(call => call.startSec >= 10 && call.endSec <= 25));
  await assert.rejects(h.retrieval.call(h.lease.token, "song_map", { source: h.groove, window: { startSec: 20, endSec: 40 } }), /past the end/);
  // A window that overshoots the end by a rounding is the song to its end, and the result says so; a longer one is told the length.
  const loose = await h.retrieval.call(h.lease.token, "song_map", { source: h.groove, window: { startSec: 10, endSec: GROOVE_SEC + .4 } });
  assert.equal(loose.receipt.media!.song!.endSec, GROOVE_SEC);
  await assert.rejects(h.retrieval.call(h.lease.token, "song_map", { source: h.groove, window: { startSec: 10, endSec: GROOVE_SEC + .6 } }), new RegExp(`past the end of the source, which is ${GROOVE_SEC} s long`));
  await assert.rejects(h.retrieval.call(h.lease.token, "song_map", { source: h.groove, window: { startSec: 0, endSec: 1000 } }), /song_map/);
});

test("clip_quality: the take's 24-in-30 repeats every fifth frame; a sharper 1080p copy, met at one size, is sharper without shimmer; schema 184", async () => {
  const h = await harness();
  // A summary from an earlier studio reopens at its original world floor.
  const metadata = (await h.retrieval.call(h.lease.token, "inspect_media", { source: h.take })).receipt;
  const legacy = WorldChatCheckReceiptSchema.parse({ ...metadata, id: newId("check"), tool: "clip-quality", media: {
    ...metadata.media!, coverage: "measured-quality", range: { startSec: 0, endSec: 1 }, quality: { streamIndex: 0, compare: null,
      cadence: { frameRate: 30, framesDecoded: 30, medianStep: 0, unevenness: null, still: true, repeatedFrames: null, repeatPeriod: null, motionFps: null },
      detail: { width: 32, height: 18, frames: 30, sharpness: 0, sharpnessLow: 0, sharpnessHigh: 0, shimmer: 0, motion: 0 } },
  } });
  await h.store.raiseSchemaBoundary(142, "agent-media-evidence");
  const journal = new WorldChatStore(conversationDir(h.store.dir, h.lease.conversationId));
  await h.store.ownedWrite(() => journal.append({ type: "media.receipt", receipt: legacy }));
  assert.equal((await h.loaded())!.mediaReceipts!.find(row => row.id === legacy.id)!.media!.quality!.detail.sharpnessByFrame, undefined);
  await readWorldMeta(h.store.dir, { supports: 142 });

  const outcome = await h.retrieval.call(h.lease.token, "clip_quality", { source: h.take, range: { startSec: 0, endSec: 4 }, compare: { source: h.take2, range: { startSec: 1, endSec: 5 } } });
  const quality = outcome.receipt.media!.quality!;
  assert.equal(outcome.receipt.tool, "clip-quality"); assert.equal(outcome.receipt.media!.coverage, "measured-quality");
  assert.equal(quality.streamIndex, 0); assert.equal(quality.cadence.repeatPeriod, 5); assert.ok(Math.abs(quality.cadence.motionFps! - 24) < .2, String(quality.cadence.motionFps));
  assert.equal(quality.compare!.cadence.repeatPeriod, 5); assert.equal(quality.compare!.sourceHash, hash(TAKE2));
  // Met at the larger clip's size, its longer side 960: the 720p take enlarged to meet the 1080p one.
  assert.equal(quality.detail.width, 960); assert.equal(quality.detail.height, 540); assert.equal(quality.compare!.detail.width, 960);
  assert.ok(quality.compare!.sharpnessChangePct! > 40, String(quality.compare!.sharpnessChangePct));
  assert.ok(Math.abs(quality.compare!.shimmerChangePct!) < 5, String(quality.compare!.shimmerChangePct));
  // Detail reads the interval's middle two seconds; cadence the whole interval.
  assert.ok(h.calls.some(call => call.what === "take@960x540" && call.startSec === 1 && call.endSec === 3));
  assert.ok(h.calls.some(call => call.what === "take@128x72" && call.startSec === 0 && call.endSec === 4));
  assert.match(outcome.receipt.querySummary!, /^Clip quality measured/);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(quality.detail.sharpnessByFrame!.length, quality.detail.frames);
  assert.equal(quality.detail.sharpnessByFrame![0]!.viewTimeSec, 1);
  assert.equal(quality.compare!.detail.sharpnessByFrame![0]!.viewTimeSec, 2);
  assert.deepEqual((await h.loaded())!.mediaReceipts!.find(row => row.id === outcome.receipt.id)!.media!.quality, quality);
  assert.equal(h.store.getBundle().meta.schemaVersion, 184);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: 183 }), /newer|version|schema/i);
});

test("clip_quality measures a region alone, and refuses a compared clip of another shape", async () => {
  const h = await harness(), region = { x: .4, y: .1, width: .3, height: .5 };
  const one = await h.retrieval.call(h.lease.token, "clip_quality", { source: h.take, range: { startSec: 0, endSec: 3 }, region });
  const quality = one.receipt.media!.quality!;
  assert.deepEqual({ ...quality.region }, region); assert.equal(quality.compare, null);
  assert.equal(quality.detail.width, 384); assert.equal(quality.detail.height, 360);
  await assert.rejects(h.retrieval.call(h.lease.token, "clip_quality", { source: h.take, range: { startSec: 0, endSec: 3 }, compare: { source: h.groove } }), /video stream of the compared clip/);
  // A small region rounds to 128x44 at 720p and 192x64 at 1080p; the pictures are one shape, so they are compared.
  const small = await h.retrieval.call(h.lease.token, "clip_quality", { source: h.take, range: { startSec: 0, endSec: 3 }, region: { x: .4, y: .4, width: .1, height: .06 }, compare: { source: h.take2 } });
  assert.equal(small.receipt.status, "complete"); assert.equal(small.receipt.media!.quality!.compare!.detail.width, 192);
  await assert.rejects(h.retrieval.call(h.lease.token, "clip_quality", { source: h.take, range: { startSec: 0, endSec: 3 }, compare: { source: h.take2, range: { startSec: 0, endSec: 2 } } }), /clip_quality/);
});

test("cut_contact_sheet on a film with no cut behind it: shots found where the picture jumps, a tile from each one's middle, one page; schema 143", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film });
  const sheet = outcome.receipt.media!.sheet!;
  assert.equal(outcome.receipt.tool, "cut-contact-sheet"); assert.equal(outcome.receipt.media!.coverage, "contact-sheet");
  assert.equal(sheet.shotsFrom, "picture"); assert.equal(sheet.productionId, null);
  assert.deepEqual(sheet.shots.map(shot => [shot.startSec, shot.endSec, shot.label]), [[0, 3.2, null], [3.2, 7.5, null], [7.5, 12.1, null], [12.1, 20, null]]);
  assert.deepEqual(h.calls.filter(call => call.what === "tile").map(call => call.startSec), [1.6, 5.35, 9.8, 16.05]);
  assert.equal(sheet.pages.length, 1); assert.equal(outcome.imageContent!.length, 1);
  assert.equal(sheet.pages[0]!.image.width, 1488); assert.equal(sheet.pages[0]!.image.sourceHash, hash(FILM));
  assert.match(outcome.receipt.querySummary!, /^Contact sheet/);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(h.store.getBundle().meta.schemaVersion, 143);
});

test("cut_contact_sheet with seams: the frame either side of each cut, three cuts on one image, on any film; schema 151", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, seams: true });
  const sheet = outcome.receipt.media!.sheet!;
  /*
   * Each cut is placed on the film's own frames: the first frame of the new shot and the frame
   * before it. Found ten frames a second they read 3.2, 7.5 and 12.1 s; the film's frame at 3.2 s
   * is still the old shot, and its frame at 12.1 s is the new shot's second (codex on PR 3330).
   */
  assert.deepEqual(sheet.seams, [{ shot: 2, atSec: 3.233, beforeSec: 3.2, afterSec: 3.233 }, { shot: 3, atSec: 7.5, beforeSec: 7.467, afterSec: 7.5 }, { shot: 4, atSec: 12.067, beforeSec: 12.033, afterSec: 12.067 }]);
  // The frames around each found time are read small, every one of them, to find the step that is the cut.
  assert.deepEqual(h.calls.filter(call => call.what === "film@64x36").map(call => [Math.round(call.startSec * 10) / 10, Math.round(call.endSec * 10) / 10]).sort((a, b) => a[0]! - b[0]!), [[2.9, 3.3], [7.2, 7.6], [11.8, 12.2]]);
  // Each is asked for a hair before its frame's time: the decoder gives the next frame at or after the time it is asked for.
  assert.deepEqual(h.calls.filter(call => call.what === "tile").map(call => Math.round(call.startSec * 1000) / 1000).sort((a, b) => a - b), [3.199, 3.232, 7.466, 7.499, 12.032, 12.066]);
  assert.deepEqual(sheet.shots.map(shot => [shot.startSec, shot.endSec]), [[0, 3.233], [3.233, 7.5], [7.5, 12.067], [12.067, 20]], "the shots' table rides with the cuts, on the same frames");
  assert.deepEqual(sheet.pages.map(page => [page.firstShot, page.lastShot, page.image.width]), [[2, 4, 1196]]);
  assert.equal(outcome.imageContent!.length, 1, "one image of the budget, however many cuts it holds");
  assert.match(outcome.receipt.media!.limitations.join(" "), /Two still frames a cut/);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_SEAM_SCHEMA_VERSION);
  // One shot has no cut to show.
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, seams: true, window: { startSec: 0, endSec: 3 } }), /one shot/);
});

test("a contact sheet with no image left for its pages is refused before the film is read or a media call spent", async () => {
  const h = await harness();
  for (let i = 0; i < 3; i++) assert.equal((await h.retrieval.call(h.lease.token, "sample_video", { source: h.take, range: { startSec: 0, endSec: 1 }, count: 8 })).receipt.status, "complete");
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film });
  assert.deepEqual(outcome.result, { unavailable: true, reason: "cut_contact_sheet: this run has reached its 24-image inspection limit. Left in this run: 4 speech, 13 media and 2 listening calls, 0 images." });
  assert.deepEqual(h.calls.filter(call => call.what === "tile" || call.what === "film@10"), []);
});

/*
 * A frame scan (issue 3356): a stretch at a fixed step, each frame the one on screen at its time,
 * stamped with its shot and time. Chapter 1's continuity faults were found on tiles like these.
 */
test("cut_contact_sheet with a step scans a stretch: a frame every step, each the one on screen then, in its shot; schema 160", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, window: { startSec: 2, endSec: 14 }, stepSec: 1.5 });
  const media = outcome.receipt.media!, scan = media.scan!;
  assert.equal(outcome.receipt.tool, "cut-contact-sheet"); assert.equal(media.coverage, "frame-scan"); assert.equal(media.sheet, undefined);
  assert.match(outcome.receipt.querySummary!, /^Frame scan/); assert.match(media.limitations.join(" "), /each the frame on screen at its time/);
  assert.equal(scan.stepSec, 1.5); assert.equal(scan.shotsFrom, "picture");
  assert.deepEqual(scan.shots.map(shot => [shot.number, shot.startSec, shot.endSec]), [[1, 2, 3.2], [2, 3.2, 7.5], [3, 7.5, 12.1], [4, 12.1, 14]]);
  assert.deepEqual(scan.frames.map(frame => [frame.atSec, frame.shot]), [[2, 1], [3.5, 2], [5, 2], [6.5, 2], [8, 3], [9.5, 3], [11, 3], [12.5, 4]]);
  // Each tile is asked half a millisecond before the time of the frame on screen then, read off the film's own frames from a second before the window.
  assert.deepEqual(h.calls.filter(call => call.what === "tile").map(call => Math.round(call.startSec * 10000) / 10000).sort((a, b) => a - b),
    [1.9995, 3.4995, 4.9995, 6.4995, 7.9995, 9.4995, 10.9995, 12.4995]);
  assert.deepEqual(h.calls.filter(call => call.what === "film@16x10").map(call => [call.startSec, call.endSec]), [[1, 14]]);
  assert.deepEqual(scan.pages.map(page => [page.firstFrame, page.lastFrame]), [[1, 8]]); assert.equal(outcome.imageContent!.length, 1);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION);
  // Thirty frames to a page: a quarter second over the same twelve seconds is 48 frames, two pages, two images.
  const fine = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, window: { startSec: 2, endSec: 14 }, stepSec: .25 });
  assert.deepEqual(fine.receipt.media!.scan!.pages.map(page => [page.firstFrame, page.lastFrame]), [[1, 30], [31, 48]]); assert.equal(fine.imageContent!.length, 2);
});

test("a scan of an export whose production holds its cut names each frame's clip; one is never asked with the cuts", async () => {
  const h = await harness(); await cutAndExport(h, "ex_scan");
  const scan = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_scan" }, stepSec: 1 })).receipt.media!.scan!;
  assert.equal(scan.shotsFrom, "timeline"); assert.equal(scan.productionId, "saltlight");
  assert.deepEqual(scan.frames.map(frame => [frame.atSec, scan.shots[frame.shot! - 1]!.label]), [[0, "The opening"], [1, "The opening"], [2, "The opening"], [3, "The opening"], [4, "The close"], [5, "The close"]]);
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, seams: true, stepSec: 1 }), /stepSec is 0\.1 to 60 seconds, and not asked with seams/);
});

/*
 * A second Picture track over the base: the export shows the upper clip where the two run
 * together. By start time alone the scan named the base clip under it (codex on PR 3370).
 */
test("a scan names the clip the export shows: an upper track's clip over the base one where both run", async () => {
  const h = await harness(); await cutAndExport(h, "ex_scan_over", { over: true });
  const scan = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_scan_over" }, stepSec: 1 })).receipt.media!.scan!;
  assert.deepEqual(scan.shots.map(shot => [shot.clipId, shot.startSec, shot.endSec]), [["cl_over", 0, 2], ["cl_open", 0, 4], ["cl_close", 4, 6]]);
  assert.deepEqual(scan.frames.map(frame => [frame.atSec, scan.shots[frame.shot! - 1]!.label]),
    [[0, "Over the opening"], [1, "Over the opening"], [2, "The opening"], [3, "The opening"], [4, "The close"], [5, "The close"]]);
});

test("a scan that needs more pages than the run's pictures have room for is refused before the film is read", async () => {
  const h = await harness();
  // Twenty-two of the run's twenty-four images seen: room for two pages, sixty frames.
  for (const count of [8, 8, 6]) await h.retrieval.call(h.lease.token, "sample_video", { source: h.take, range: { startSec: 0, endSec: 1 }, count });
  const before = h.calls.length;
  // A named window is refused before a media call is spent; the whole film once its length is read, still before a frame is.
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, window: { startSec: 0, endSec: 20 }, stepSec: .25 }),
    /At 0\.25 s apart this window takes 3 pages, and this run's pictures have room for 2: name a window of at most 15 s, or a longer step\. Left in this run: 4 speech, 13 media/);
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, stepSec: .25 }),
    /At 0\.25 s apart this window takes 3 pages, and this run's pictures have room for 2: name a window of at most 15 s, or a longer step\. Left in this run: 4 speech, 12 media/);
  assert.deepEqual(h.calls.slice(before), [], "nothing was decoded");
  // A run's encoded pictures count as well: 7 MB left holds one page of the most a page can be, 4 MB as it is sent.
  const unread = async () => { throw new Error("nothing is read before the refusal"); };
  await assert.rejects(frameScanInSnapshot(h.store, { tile: unread, grayFrames: unread } as never, new AbortController().signal,
    { path: "unread", stream: filmInventory(20).streams[0]!, startSec: 0, endSec: 20, viewStartSec: 0 }, h.film, .5, { images: 24, bytes: 7_000_000 }),
    /^RetrievalError: At 0\.5 s apart this window takes 2 pages, and this run's pictures have room for 1: name a window of at most 15 s, or a longer step\.$/);
});

/** A two-clip cut of the fixture's production, both clips' own sound muted under the mix, and an export stamped with that cut. */
async function cutAndExport(h: Awaited<ReturnType<typeof harness>>, id: string, options: { label?: string; bed?: boolean; over?: boolean; hole?: boolean; room?: boolean; extraCommands?: TimelineClipCommand[]; opening?: Pick<TimelineClip, "source" | "sourceInFrames"> } = {}) {
  const production = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  // A bed that runs on past the picture: the export trims sound to the picture's end.
  const bed: TimelineClipCommand[] = options.bed ? [{ kind: "add-track", trackId: "tr_bed", trackKind: "audio", name: "Bed" },
    { kind: "place", trackId: "tr_bed", clip: { id: "cl_bed", startFrame: 0, durationFrames: 400, sourceInFrames: 0, source: { kind: "artifact", artifactId: h.song.id, label: "Bed" } } }] : [];
  // A room laid under the opening alone, which stops at the cut into the close.
  const room: TimelineClipCommand[] = options.room ? [{ kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room", defaultRole: "ambience" },
    { kind: "place", trackId: "tr_room", clip: { id: "cl_room", startFrame: 0, durationFrames: 96, sourceInFrames: 0, source: { kind: "artifact", artifactId: h.song.id, label: "Room" } } }] : [];
  // A second Picture track that is shown: its clip starts with the opening and lies over it.
  const over: TimelineClipCommand[] = options.over ? [{ kind: "add-track", trackId: "tr_over", trackKind: "picture", name: "Over" },
    { kind: "place", trackId: "tr_over", clip: { id: "cl_over", startFrame: 0, durationFrames: 48, sourceInFrames: 0, audio: "mute", source: { kind: "artifact", artifactId: h.take2Id, label: "Over the opening" } } }] : [];
  await applyHumanTimelineCommand(h.store, "saltlight", { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands: [
    // With a hole, the opening stops a second short of the close, and the export shows black between them.
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_open", startFrame: 0, durationFrames: options.hole ? 72 : 96, sourceInFrames: 0, audio: "mute", source: { kind: "artifact", artifactId: h.takeId, label: options.label ?? "The opening" }, ...options.opening } },
    ...bed, ...room,
    { kind: "place", trackId: "tr_picture", clip: { id: "cl_close", startFrame: 96, durationFrames: 48, sourceInFrames: 0, audio: "mute", source: { kind: "artifact", artifactId: h.take2Id, label: "The close" } } },
    // A muted upper track puts nothing in the export, so its clip is no shot of the sheet or the review.
    { kind: "add-track", trackId: "tr_hidden", trackKind: "picture", name: "Hidden" },
    { kind: "place", trackId: "tr_hidden", clip: { id: "cl_hidden", startFrame: 24, durationFrames: 24, sourceInFrames: 0, source: { kind: "artifact", artifactId: h.take2Id, label: "Not shown" } } },
    { kind: "set-track", trackId: "tr_hidden", muted: true },
    ...over, ...(options.extraCommands ?? [])] });
  const current = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  assert.equal(current.timeline?.status, "ready");
  await mkdir(join(h.store.dir, "exports"), { recursive: true }); await writeFile(join(h.store.dir, "exports", `${id}.mp4`), EXPORT);
  const stamp = { worldId: h.store.worldId, productionId: "saltlight", status: "done" as const, createdAt: "2026-11-17T00:00:00Z", deliveryKind: "video" as const };
  await recordCompletedExport(h.store, { ...stamp, id, output: `exports/${id}.mp4`, sourceFingerprint: productionExportFingerprint(h.store.getBundle(), current) });
  return { stamp, rate: (current.timeline as { timeline: { frameRate: number } }).timeline.frameRate };
}

test("review_cut_repeats reports each kind with source windows and clip numbers; paging reuses verified middle frames", async () => {
  const h = await harness(), productionId = "saltlight";
  const production = h.store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const place = (n: number, artifactId: string, sourceInFrames: number): TimelineClipCommand => ({
    kind: "place", trackId: "tr_picture", clip: { id: `cl_repeat${n}`, startFrame: (n - 1) * 24, durationFrames: 24, sourceInFrames,
      source: { kind: "artifact", artifactId, label: `Placement ${n}` } } });
  await applyHumanTimelineCommand(h.store, productionId, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production),
    commands: [place(1, h.takeId, 0), place(2, h.take2Id, 0), place(3, h.takeId, 12), place(4, h.takeId, 60)] });
  const state = h.store.getBundle().productions.find(p => p.meta.id === productionId)!.timeline!;
  assert.ok(state.status === "ready");
  const revision = state.timeline.revision;
  const read = (extra: Record<string, unknown> = {}) => h.retrieval.call(h.lease.token, "review_cut_repeats", { productionId, revision, ...extra });
  const first = await read({ limit: 1 });
  const page = first.result as ArkeTargetReadPage;
  assert.equal(first.receipt.complete, false);
  assert.equal(first.receipt.target?.id, `saltlight:cut-repeats:${revision}:0`);
  assert.deepEqual(h.calls.filter(c => c.what === "tile").map(call => call.startSec).sort((a, b) => a - b), [.5, .5, 1, 3]);
  const last = await read({ cursor: page.nextCursor, limit: 20 });
  const items = (last.result as ArkeTargetReadPage).items as Array<{ kind: string; number?: number; sourceRange?: unknown; middleSec?: number; clips?: Array<{ number: number; startSec: number }>; evidence?: Array<{ kind: string; distance?: number; fromSec?: number; toSec?: number; insert?: { number: number } }> }>;
  assert.equal(last.receipt.complete, true);
  assert.equal(h.calls.filter(c => c.what === "tile").length, 4);
  assert.deepEqual(items.find(c => c.kind === "picture-clip" && c.number === 3)?.sourceRange, { fromSec: .5, toSec: 1.5 });
  const pair = (a: number, b: number) => items.find(c => c.clips?.[0]?.number === a && c.clips?.[1]?.number === b)!;
  assert.deepEqual(pair(1, 3).clips?.map(c => c.startSec), [0, 2]);
  assert.deepEqual(pair(1, 3).evidence?.map(row => row.kind), ["same-source", "overlapping-source-frames", "cut-in-return"]);
  assert.deepEqual(pair(1, 3).evidence?.[1], { kind: "overlapping-source-frames", fromSec: .5, toSec: 1 });
  assert.equal(pair(1, 3).evidence?.[2]?.insert?.number, 2);
  assert.deepEqual(pair(3, 4).evidence?.at(-1), { kind: "split-take", sourceGapSec: 1 });
  assert.deepEqual(pair(1, 2).evidence, [{ kind: "similar-composition", distance: 0, bits: 64 }]);
  await assert.rejects(read({ revision: revision + 1 }), /timeline or its revision changed/);
  await assert.rejects(read({ block: 1 }), /Comparison block/);
});

test("review_cut_repeats compares clips across block boundaries and fences the whole cut", async () => {
  const h = await harness(), productionId = "saltlight";
  const production = h.store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const commands: TimelineClipCommand[] = Array.from({ length: 33 }, (_, index) => ({ kind: "place", trackId: "tr_picture",
    clip: { id: `cl_block${index}`, startFrame: index * 24, durationFrames: 24, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: index === 0 || index === 32 ? h.takeId : h.take2Id, label: "Picture" } } }));
  await applyHumanTimelineCommand(h.store, productionId, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production), commands });
  const state = h.store.getBundle().productions.find(p => p.meta.id === productionId)!.timeline!;
  assert.ok(state.status === "ready");
  const read = async (extra: Record<string, unknown>) => (await h.retrieval.call(h.lease.token, "review_cut_repeats",
    { productionId, revision: state.timeline.revision, ...extra })).result as ArkeTargetReadPage;
  const [head] = (await read({ limit: 1 })).items as Array<{ pictureFingerprint: string; blocks: number; nextBlock: number }>;
  assert.equal(head!.blocks, 3); assert.equal(head!.nextBlock, 1);
  await assert.rejects(read({ block: 1 }), /current pictureFingerprint/);
  await assert.rejects(read({ block: 1, pictureFingerprint: "sha256:" + "0".repeat(64) }), /current pictureFingerprint/);
  const rows: unknown[] = [];
  let cursor: string | null = null;
  do {
    const page = await read({ block: 1, pictureFingerprint: head!.pictureFingerprint, limit: 20, ...(cursor ? { cursor } : {}) });
    rows.push(...page.items); cursor = page.nextCursor;
  } while (cursor);
  const pairs = rows.filter((row): row is { kind: string; clips: Array<{ number: number }>; evidence: Array<{ kind: string }> } =>
    typeof row === "object" && row !== null && "kind" in row && row.kind === "repeat-pair");
  assert.equal(pairs.length, 32);
  assert.equal(pairs.filter(pair => pair.evidence.some(item => item.kind === "overlapping-source-frames")).length, 1);
  assert.deepEqual(pairs[0]!.clips.map(c => c.number), [1, 33]);
  assert.equal((await read({ block: 2, pictureFingerprint: head!.pictureFingerprint })).nextCursor, null);
});

test("review_cut_repeats stops its running decoders when the lease's run is cancelled", async () => {
  let decoding!: () => void;
  const started = new Promise<void>(resolve => { decoding = resolve; });
  const h = await harness({ onTile: async signal => {
    decoding();
    await new Promise<void>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  } });
  await cutAndExport(h, "ex_stopped");
  const state = h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!.timeline!;
  assert.ok(state.status === "ready");
  const read = h.retrieval.call(h.lease.token, "review_cut_repeats", { productionId: "saltlight", revision: state.timeline.revision });
  try {
    await Promise.race([started, read.then(() => { throw new Error("No decoder started"); })]);
  } finally { h.stop.abort(); }
  await assert.rejects(read, /abort|stopped/i);
  assert.equal(h.calls.filter(c => c.what === "tile").length, 0);
});

test("review_cut_repeats distinguishes a measured clean cut from missing visual evidence", async () => {
  for (const noMeasure of [false, true]) {
    const h = await harness({ noMeasure }), productionId = "saltlight";
    const production = h.store.getBundle().productions.find(p => p.meta.id === productionId)!;
    await applyHumanTimelineCommand(h.store, productionId, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production),
      commands: [{ kind: "place", trackId: "tr_picture", clip: { id: "cl_only", startFrame: 0, durationFrames: 24, sourceInFrames: 0, source: { kind: "artifact", artifactId: h.takeId, label: "Opening" } } }] });
    const state = h.store.getBundle().productions.find(p => p.meta.id === productionId)!.timeline!;
    assert.ok(state.status === "ready");
    const answer = await h.retrieval.call(h.lease.token, "review_cut_repeats", { productionId, revision: state.timeline.revision });
    const [summary] = (answer.result as ArkeTargetReadPage).items as Array<{ result: string; findings: number; missingMiddleFrames: number }>;
    assert.equal(summary!.findings, 0);
    assert.equal(summary!.result, noMeasure ? "visual-comparison-incomplete" : "no-repeats-in-block");
    assert.equal(summary!.missingMiddleFrames, Number(noMeasure));
  }
});

test("cut_contact_sheet on an export whose production still holds its cut: the timeline's clips, named", async () => {
  const h = await harness(), { stamp, rate } = await cutAndExport(h, "ex_sheet");
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_sheet" } });
  const sheet = outcome.receipt.media!.sheet!;
  assert.equal(sheet.shotsFrom, "timeline"); assert.equal(sheet.productionId, "saltlight");
  assert.deepEqual(sheet.shots.map(shot => [shot.label, shot.clipId, shot.startSec, shot.endSec]), [["The opening", "cl_open", 0, 96 / rate], ["The close", "cl_close", 96 / rate, 144 / rate]]);
  // The timeline's cut is exact: its page of cuts shows the frame at the cut and the one frame before it (codex on PR 3330).
  const cut = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_sheet" }, seams: true })).receipt.media!.sheet!.seams![0]!;
  assert.deepEqual([cut.shot, cut.atSec, cut.afterSec], [2, 96 / rate, 96 / rate]);
  assert.ok(cut.atSec - cut.beforeSec > 0 && cut.atSec - cut.beforeSec <= 1 / 23, `one frame before, not a fixed lead: ${cut.beforeSec}`);
  // A changed fingerprint (the cut moved on since) falls back to the picture.
  await writeFile(join(h.store.dir, "exports", "ex_old.mp4"), EXPORT);
  await recordCompletedExport(h.store, { ...stamp, id: "ex_old", output: "exports/ex_old.mp4", sourceFingerprint: "production-export-v1:an-older-cut" });
  const old = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_old" } });
  assert.equal(old.receipt.media!.sheet!.shotsFrom, "picture");
});

test("a page of cuts of an export whose picture clips overlap finds its cuts in the picture: two clips that start together are no cut", async () => {
  const h = await harness(); await cutAndExport(h, "ex_over", { over: true });
  const source = { kind: "export" as const, exportId: "ex_over" };
  // The sheet of shots still lists every clip the export shows, the upper track's with the base's.
  const plain = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source })).receipt.media!.sheet!;
  assert.equal(plain.shotsFrom, "timeline"); assert.deepEqual(plain.shots.map(shot => [shot.clipId, shot.startSec]), [["cl_over", 0], ["cl_open", 0], ["cl_close", 4]]);
  /*
   * Its page of cuts cannot: "cl_open" would be a cut at 0 s whose two frames are one time, which
   * the receipt's schema refused once every frame had been decoded (codex on PR 3330). The cuts
   * are found in the film's own picture instead, and each is placed on its frames.
   */
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source, seams: true });
  const sheet = outcome.receipt.media!.sheet!;
  assert.equal(sheet.shotsFrom, "picture"); assert.equal(sheet.productionId, null); assert.equal(sheet.seams!.length, sheet.shots.length - 1);
  assert.ok(sheet.seams!.every(seam => seam.beforeSec < seam.atSec && seam.afterSec === seam.atSec), JSON.stringify(sheet.seams));
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
});

test("a page of cuts of an export with a hole between two clips finds its cuts in the picture: black is two cuts, and the clips hold one", async () => {
  const h = await harness(); await cutAndExport(h, "ex_hole", { hole: true });
  const source = { kind: "export" as const, exportId: "ex_hole" };
  const plain = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source })).receipt.media!.sheet!;
  assert.equal(plain.shotsFrom, "timeline"); assert.deepEqual(plain.shots.map(shot => [shot.clipId, shot.startSec, shot.endSec]), [["cl_open", 0, 3], ["cl_close", 4, 6]]);
  // From the clips, the page would show the cut out of black at 4 s and miss the cut into it at 3 s (codex on PR 3333).
  const sheet = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source, seams: true })).receipt.media!.sheet!;
  assert.equal(sheet.shotsFrom, "picture"); assert.equal(sheet.productionId, null);
});

/*
 * The joins alone (issue 3451). A chapter of seventeen clips made apart has some fifty cuts, and
 * the sixteen where one made clip meets another are where people and props jumped. A page of every
 * cut does not say which those are; this page shows only them, each with the key its verdict is
 * filed by.
 */
const RAIL_TAKE = "tk_01J8F0000000000000000000B2", LAMPS_TAKE = "tk_01J8D0000000000000000000D4";
/** Shot 12's take, a second clip of that take, then shot 13's take: two cuts, one of them a join. Exported whole, or as the stretch given. */
async function joinedCutAndExport(h: Awaited<ReturnType<typeof harness>>, id: string, range?: { startFrame: number; endFrame: number }) {
  const production = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  const take = (clipId: `cl_${string}`, takeId: string, startFrame: number, durationFrames: number, sourceInFrames: number, label: string): TimelineClipCommand => ({ kind: "place", trackId: "tr_picture",
    clip: { id: clipId, startFrame, durationFrames, sourceInFrames, source: { kind: "take", takeId: takeId as never, label } } });
  await applyHumanTimelineCommand(h.store, "saltlight", { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production),
    commands: [take("cl_rail", RAIL_TAKE, 0, 48, 0, "Maren at the rail"), take("cl_rail_on", RAIL_TAKE, 48, 24, 48, "Maren at the rail"), take("cl_lamps", LAMPS_TAKE, 72, 72, 0, "The lamps answer")] });
  const current = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!, whole = productionExportFingerprint(h.store.getBundle(), current);
  await mkdir(join(h.store.dir, "exports"), { recursive: true }); await writeFile(join(h.store.dir, "exports", `${id}.mp4`), EXPORT);
  await recordCompletedExport(h.store, { worldId: h.store.worldId, productionId: "saltlight", status: "done", createdAt: "2026-12-06T00:00:00Z", deliveryKind: "video",
    id, output: `exports/${id}.mp4`, sourceFingerprint: range ? cutRangeFingerprint(whole, range) : whole });
  return { key: savedCutJoins(current)[0]!.key };
}
type JoinRow = { shot: number; atSec: number; key: string; before: { clipId: string; label: string }; after: { clipId: string; label: string }; verdict: string | null; note?: string };

test("a contact sheet cannot attribute an old export's joins to the cut after a crossfade changes", async () => {
  const h = await harness();
  const production = () => h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
  const board = h.store.getBundle().artifacts.find(artifact => artifact.kind === "board")!;
  const edit = (commands: TimelineClipCommand[]) => {
    const current = production();
    return applyHumanTimelineCommand(h.store, current.meta.id, {kind:"commands", commands,
      baseRevision: current.timeline?.status === "ready" ? current.timeline.timeline.revision : null,
      sourceFingerprint: storyTimelineFingerprint(current)});
  };
  const pair = {trackId: "tr_picture" as const, leftClipId: "cl_left" as const, rightClipId: "cl_right" as const};
  await edit([pair.leftClipId, pair.rightClipId].map((id, index) => ({kind:"place",trackId:pair.trackId,
    clip:{id,startFrame:index * 72,durationFrames:72,sourceInFrames:0,source:{kind:"artifact",artifactId:board.id,label:board.file}}})));
  await mkdir(join(h.store.dir, "exports"), {recursive:true});
  await writeFile(join(h.store.dir, "exports", "before-fade.mp4"), EXPORT);
  await recordCompletedExport(h.store, {id:"ex_before_fade", worldId:h.store.worldId, productionId:"saltlight", status:"done",
    createdAt:"2026-12-06T00:00:00Z", deliveryKind:"video", output:"exports/before-fade.mp4",
    sourceFingerprint:productionExportFingerprint(h.store.getBundle(), production())});
  await edit([{kind:"transition-set",...pair,durationFrames:12}]);
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", {
    source:{kind:"export",exportId:"ex_before_fade"}, seams:true, joins:true,
  }), /not of the cut as it stands/);
});

test("cut_contact_sheet with seams and joins: only where one made clip meets another, each with its two clips, its time, its key and its verdict", async () => {
  const h = await harness(), { key } = await joinedCutAndExport(h, "ex_joins"), source = { kind: "export" as const, exportId: "ex_joins" };
  // Every cut: the one inside shot 12's take at 2 s, and the join at 3 s.
  const every = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source, seams: true })).receipt.media!.sheet!;
  assert.deepEqual(every.seams!.map(seam => seam.atSec), [2, 3]);
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source, seams: true, joins: true });
  const sheet = outcome.receipt.media!.sheet!, joins = (outcome.result as { joins: JoinRow[] }).joins;
  assert.deepEqual(joins, [{ shot: 2, atSec: 3, key, before: { clipId: "cl_rail_on", label: "Maren at the rail" }, after: { clipId: "cl_lamps", label: "The lamps answer" }, verdict: null }]);
  // The receipt is a page of cuts as every build reads one: the stretches between joins are its shots, and nothing is added to its shape.
  assert.deepEqual(sheet.seams!.map(seam => [seam.shot, seam.atSec, seam.afterSec]), [[2, 3, 3]]);
  assert.deepEqual(sheet.shots.map(shot => [shot.number, shot.startSec, shot.endSec, shot.label, shot.clipId]), [[1, 0, 3, "Maren at the rail", "cl_rail"], [2, 3, 6, "The lamps answer", "cl_lamps"]]);
  assert.equal(sheet.shotsFrom, "timeline"); assert.equal("joins" in outcome.receipt.media!, false);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.match(outcome.receipt.querySummary!, /^Page of joins: export:ex_joins$/); assert.match(outcome.receipt.media!.limitations.join(" "), /Only the joins are shown/);
  assert.match(sheet.pages[0]!.image.id, /:joins:2-2$/); assert.equal(outcome.imageContent!.length, 1);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_SEAM_SCHEMA_VERSION, "no boundary past a page of cuts'");
  // A verdict filed for the join is on its next page, and filing one does not make the export another cut's.
  await fileJoinVerdicts(h.store, "saltlight", [{ key, verdict: "does-not-hold", note: "her coat is open, then buttoned" }], { by: "test", requestId: "rq_page" });
  const again = (await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source, seams: true, joins: true })).result as { joins: JoinRow[] };
  assert.deepEqual(again.joins.map(row => [row.key, row.verdict, row.note]), [[key, "does-not-hold", "her coat is open, then buttoned"]]);
  // The cut moves on: this film's joins are no longer the cut's, and a verdict on them could not be filed.
  const current = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  await applyHumanTimelineCommand(h.store, "saltlight", { kind: "commands", baseRevision: (current.timeline as { timeline: { revision: number } }).timeline.revision,
    sourceFingerprint: storyTimelineFingerprint(current), commands: [{ kind: "trim", clipId: "cl_lamps", edge: "end", deltaFrames: -12 }] });
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source, seams: true, joins: true }), /not of the cut as it stands, so its joins cannot be told from its other cuts\. Export the cut again/);
});

test("the joins of a stretch's export are found on the stretch's own clock; a film with no join, or no cut behind it, has none to show", async () => {
  // Frames 48 to 144 of the cut: the join at frame 72 is one second into the stretch, which opens inside shot 12's second clip.
  const h = await harness(), { key } = await joinedCutAndExport(h, "ex_stretch", { startFrame: 48, endFrame: 144 });
  const outcome = await h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_stretch" }, seams: true, joins: true });
  assert.deepEqual((outcome.result as { joins: JoinRow[] }).joins.map(row => [row.atSec, row.key, row.before.clipId, row.after.clipId]), [[1, key, "cl_rail_on", "cl_lamps"]]);
  assert.deepEqual(outcome.receipt.media!.sheet!.shots.map(shot => [shot.startSec, shot.endSec, shot.clipId]), [[0, 1, "cl_rail_on"], [1, 6, "cl_lamps"]]);
  // A window that ends on the join holds none.
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_stretch" }, seams: true, joins: true, window: { startSec: 0, endSec: 1 } }), /holds no join between two made clips/);
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, seams: true, joins: true }), /Joins are read from an export of a production's cut/);
  await assert.rejects(h.retrieval.call(h.lease.token, "cut_contact_sheet", { source: h.film, joins: true }), /joins is asked only with seams true/);
  // Two files from the shelf laid back to back are a cut, and no join: neither is a made take.
  const shelf = await harness(); await cutAndExport(shelf, "ex_shelf");
  await assert.rejects(shelf.retrieval.call(shelf.lease.token, "cut_contact_sheet", { source: { kind: "export", exportId: "ex_shelf" }, seams: true, joins: true }), /holds no join between two made clips\. Ask with seams alone/);
});

/*
 * A people sheet (issue 3451). One person's hair was black in one shot of a chapter, greying in
 * the next and grey in a third, and each clip had passed alone: the drift shows only with the
 * shots side by side, beside the sheet they were made from.
 */
test("people_sheet: a frame from the middle of every shot that names a character, after their sheet picture, and the shots with no clip named", async () => {
  const h = await harness(), dir = h.store.dir, before = h.store.getBundle().meta.schemaVersion;
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", sceneRaw = await readFile(join(dir, scenePath)), scene = JSON.parse(sceneRaw.toString("utf8"));
  // Shots 13, 14 and 15 name her too.
  scene.shots = scene.shots.map((shot: { id: string; description: string }) => (shot.id === "sh_12" ? shot : { ...shot, description: `${shot.description} @maren-kest watches.` }));
  const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8")), { media: _media, ...unfiled } = base;
  const rail = Buffer.from("RAIL clip"), lamps = Buffer.from("LAMPS clip"), board = Buffer.from("BOARD clip");
  const id = (n: number) => `tk_01M8SHEET${"0".repeat(16)}${n}`, ids = { rail: id(1), lamps: id(2), board: id(3), cut: id(4) };
  const selectionsRaw = await readFile(join(dir, "productions/saltlight/selections.json")), selections = JSON.parse(selectionsRaw.toString("utf8"));
  const file = (takeId: string, take: object, bytes?: Buffer) => [
    { path: `productions/saltlight/takes/${takeId}/take.json`, action: "create" as const, baseHash: null, content: JSON.stringify(take) },
    ...(bytes ? [{ path: `productions/saltlight/takes/${takeId}/clip.mp4`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: bytes.toString("base64") }] : [])];
  await h.store.commit({ kind: "media-fixture", source: "test", files: [
    // Shot 12's accepted take, used from one second in.
    ...file(ids.rail, { ...base, id: ids.rail, coversShots: ["sh_12"], mediaHash: hash(rail) }, rail),
    // Shot 13: an older clip of its own, and a newer one cut from a board of shots 13 and 14 at 2 to 6 s. Neither is accepted.
    ...file(ids.lamps, { ...base, id: ids.lamps, coversShots: ["sh_13"], mediaHash: hash(lamps), completedAt: "2026-07-30T14:10:00Z" }, lamps),
    ...file(ids.board, { ...base, id: ids.board, coversShots: ["sh_13", "sh_14"], mediaHash: hash(board) }, board),
    ...file(ids.cut, { ...unfiled, id: ids.cut, coversShots: ["sh_13"], segment: { passTakeId: ids.board, inSec: 2, outSec: 6 }, completedAt: "2026-07-30T15:00:00Z" }),
    { path: "productions/saltlight/selections.json", action: "replace", baseHash: hash(selectionsRaw), content: JSON.stringify({ ...selections, sh_12: { ...selections.sh_12, acceptedTakeId: ids.rail, trimInSec: 1 } }) },
    { path: scenePath, action: "replace", baseHash: hash(sceneRaw), content: JSON.stringify(scene, null, 2) },
  ] });
  const ask = { productionId: "saltlight", sceneId: "sc_04", sheetId: "maren-kest" };
  const outcome = await h.retrieval.call(h.lease.token, "people_sheet", ask);
  const result = outcome.result as { character: object; scene: object; picture: string | null; page: number; pages: number; tiles: object[]; noTake: object[]; limitations: string[]; remaining: { images: number; mediaCalls: number } };
  assert.deepEqual([result.character, result.scene, result.picture, result.page, result.pages],
    [{ sheetId: "maren-kest", name: "Maren Kest" }, { id: "sc_04", number: 4, title: "The verse rises" }, "references/maren-kest/head-front.png", 1, 1]);
  assert.deepEqual(result.tiles, [
    // The middle of what the shot uses of its accepted take: one second in, to its end at six.
    { shot: 12, shotId: "sh_12", title: "Maren at the rail, listening", takeId: ids.rail, accepted: true, atSec: 3.5 },
    // The newest clip where none is accepted: the middle of its range of the board, on the take's own clock.
    { shot: 13, shotId: "sh_13", title: "The lamps answer", takeId: ids.cut, accepted: false, atSec: 2 }]);
  assert.deepEqual(result.noTake, [
    { shot: 14, shotId: "sh_14", title: "Bray stops mid-story", why: "Only in a clip of several shots that is not cut into its shots" },
    { shot: 15, shotId: "sh_15", title: "The harbour holds its breath", why: "No clip made" }]);
  // The sheet picture, then each shot's frame: every one fitted to one tile size by the decoder.
  assert.deepEqual(h.calls.filter(call => call.what === "tile").map(call => call.startSec), [0, 3.5, 4]);
  // One picture of several sources is recorded as a picture looked at, which every build reads: no media receipt, and no boundary past view_image's.
  assert.equal(outcome.receipt.tool, "view-image"); assert.equal(outcome.receipt.media, undefined);
  assert.deepEqual([outcome.receipt.image!.id, outcome.receipt.image!.label, outcome.receipt.image!.width], ["people:saltlight:sc_04:maren-kest:1", "People sheet: Maren Kest in scene 4", 1488]);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(outcome.imageContent!.length, 1); assert.deepEqual([result.remaining.images, result.remaining.mediaCalls], [23, 15]);
  assert.equal(h.store.getBundle().meta.schemaVersion, Math.max(before, CHAT_IMAGES_SCHEMA_VERSION));
  assert.match(result.limitations.join(" "), /Nothing was detected/);
  assert.ok((await h.loaded())!.imageReceipts!.some(receipt => receipt.id === outcome.receipt.id), "the receipt is kept with the conversation");

  // A clip that cannot be read is one shot named, and the rest of the sheet still made.
  await writeFile(join(dir, "productions/saltlight/takes", ids.rail, "clip.mp4"), "replaced by hand");
  const partly = (await h.retrieval.call(h.lease.token, "people_sheet", ask)).result as typeof result;
  assert.deepEqual([partly.tiles.map(tile => (tile as { shot: number }).shot), partly.noTake[0]], [[13], { shot: 12, shotId: "sh_12", title: "Maren at the rail, listening", why: "Its clip could not be read" }]);

  // Asked of what it cannot show.
  await assert.rejects(h.retrieval.call(h.lease.token, "people_sheet", { ...ask, page: 2 }), /this sheet has 1 page\./);
  await assert.rejects(h.retrieval.call(h.lease.token, "people_sheet", { ...ask, sheetId: "the-vigil" }), /not a character of this world/);
  await assert.rejects(h.retrieval.call(h.lease.token, "people_sheet", { ...ask, sceneId: "sc_99" }), /that scene is not in that production/);
  await assert.rejects(h.retrieval.call(h.lease.token, "people_sheet", { ...ask, sheetId: "bray-half-hitch" }), /the one shot of this scene that names Bray Half-Hitch has no clip of its own to show yet/);
  await assert.rejects(h.retrieval.call(h.lease.token, "people_sheet", { productionId: "saltlight", sceneId: "sc_04" }), /people_sheet: name a production, one of its scenes and a character's sheet/);
});

/*
 * A take's strip (issue 3452). A man stood motionless for seven seconds of a take while the woman
 * opposite spoke, and a hurt line was played smiling, after every take had passed its checks:
 * nothing set what a take did beside what its shot asked.
 */
test("take_strip: the take from where its shot plays it to its last frame, with the words it is held against and the key a look is filed by", async () => {
  const h = await harness(), dir = h.store.dir;
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", sceneRaw = await readFile(join(dir, scenePath)), scene = JSON.parse(sceneRaw.toString("utf8"));
  const note = "She wants him to stay and will not ask; on 'listen' her hands stop on the rail.";
  scene.shots = scene.shots.map((shot: { id: string }) => (shot.id === "sh_12" ? { ...shot, performance: note, whereabouts: { opens: "@maren-kest at the rail, both hands on it" } } : shot));
  // The scene's Score holds a lock the look is held to (epic 3511 slice 7); it records no beat, so no intent.
  scene.score = { locks: [{ kind: "light", text: "The lamps the only light" }] };
  const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
  const rail = Buffer.from("RAIL clip"), board = Buffer.from("BOARD clip"), id = `tk_01M8STR1P${"0".repeat(16)}1`, boardId = `tk_01M8STR1P${"0".repeat(16)}2`, longId = `tk_01M8STR1P${"0".repeat(16)}3`;
  const selectionsRaw = await readFile(join(dir, "productions/saltlight/selections.json")), selections = JSON.parse(selectionsRaw.toString("utf8"));
  const file = (takeId: string, take: object, bytes: Buffer) => [
    { path: `productions/saltlight/takes/${takeId}/take.json`, action: "create" as const, baseHash: null, content: JSON.stringify(take) },
    { path: `productions/saltlight/takes/${takeId}/clip.mp4`, action: "create" as const, baseHash: null, encoding: "base64" as const, content: bytes.toString("base64") }];
  await h.store.commit({ kind: "media-fixture", source: "test", files: [
    ...file(id, { ...base, id, coversShots: ["sh_12"], mediaHash: hash(rail), prompt: "Maren at the rail. Handheld, no push-in." }, rail),
    ...file(boardId, { ...base, id: boardId, coversShots: ["sh_12", "sh_13"], mediaHash: hash(board) }, board),
    // Another take of shot 12, twenty seconds long: more half seconds than a page has tiles.
    ...file(longId, { ...base, id: longId, coversShots: ["sh_12"], mediaHash: hash(FILM) }, FILM),
    // Chosen, and played from one second in.
    { path: "productions/saltlight/selections.json", action: "replace", baseHash: hash(selectionsRaw), content: JSON.stringify({ ...selections, sh_12: { ...selections.sh_12, acceptedTakeId: id, trimInSec: 1 } }) },
    { path: scenePath, action: "replace", baseHash: hash(sceneRaw), content: JSON.stringify(scene, null, 2) },
  ] });
  const production = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!, take = production.takes.find(row => row.id === id)!;
  const before = h.store.getBundle().meta.schemaVersion;
  const outcome = await h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: id });
  const strip = outcome.result as { key: string; accepted: boolean; trimInSec: number; shot: { number: number; id: string }; frames: Array<{ number: number; atSec: number }>;
    asked: { performance: string | null; description: string; prompt: string | null; named: string[]; whereabouts: object; opensOn: string | null; intent: string | null; locks: string[] };
    photos: Array<{ sheetId: string; name: string; picture: string | null }>; band: { of: string; frames: number[] }; checks: unknown; look: unknown; limitations: string[]; remaining: { images: number } };
  assert.equal(strip.key, takeLookKey(production, take));
  assert.deepEqual([strip.accepted, strip.trimInSec, strip.shot.number, strip.asked.performance, strip.asked.prompt, strip.checks, strip.look],
    [true, 1, 12, note, "Maren at the rail. Handheld, no push-in.", null, null]);
  // Who the shot names is its description's @mentions of a character: the ship it also mentions is no one.
  assert.deepEqual([strip.asked.named, strip.asked.description], [["Maren Kest"], "@maren-kest grips the rail of @the-vigil, head tilted. She hears it first."]);
  // Where the shot puts everyone, to hold places against (issue 3496); it says where they are, so no last frame is named.
  assert.deepEqual([strip.asked.whereabouts, strip.asked.opensOn], [{ opens: "@maren-kest at the rail, both hands on it", ends: null }, null]);
  // What the scene's Score asks of it: its beat's intent (none recorded) and its locks (epic 3511 slice 7).
  assert.deepEqual([strip.asked.intent, strip.asked.locks], [null, ["The lamps the only light"]]);
  // The page opens on the main photo of each person the shot names (issue 3498), so a face is judged beside the face it should be.
  assert.deepEqual(strip.photos, [{ sheetId: "maren-kest", name: "Maren Kest", picture: "references/maren-kest/head-front.png" }]);
  // From the trim to the take's last frame at 30 fps, every half second or closer: ten frames, the first and last among them.
  assert.equal(strip.frames.length, 10);
  assert.deepEqual([strip.frames[0], strip.frames[9]], [{ number: 1, atSec: 1 }, { number: 10, atSec: 5.967 }]);
  const tiles = h.calls.filter(call => call.what === "tile" && call.region === undefined);
  assert.deepEqual([tiles.length, tiles[0]!.startSec], [11, 0], "the photo, then the frames");
  // Then the band (issue 3500): the frame's edges, since nothing puts her inside a vehicle, about a second apart, the first and last frames among them.
  assert.deepEqual(strip.band, { of: "edges", place: "The Vigil", left: TAKE_STRIP_BANDS.edges.left, right: TAKE_STRIP_BANDS.edges.right, frames: [1, 3, 5, 6, 8, 10] });
  const crops = h.calls.filter(call => call.what === "tile" && call.region !== undefined);
  assert.deepEqual(crops.map(call => [call.region, call.width]), [...Array(6).fill([TAKE_STRIP_BANDS.edges.left, bandCellWidth(6)]), ...Array(6).fill([TAKE_STRIP_BANDS.edges.right, bandCellWidth(6)])]);
  assert.deepEqual(crops.slice(0, 6).map(call => call.startSec), strip.band.frames.map(number => tiles[number]!.startSec), "each crop at its own frame's time");
  // One page: the photo and the frames, three rows, then the band's row.
  assert.equal(outcome.receipt.image!.height, 4 * (AGENT_SHEET_LIMITS.tileHeight + 22) + 5 * 8);
  assert.equal(nameLabel("Maren Kest"), "MAREN KEST", "the label under it");
  // Recorded as a picture looked at, named by the key a look is filed by, with no boundary past view_image's.
  assert.equal(outcome.receipt.tool, "view-image"); assert.equal(outcome.receipt.media, undefined);
  // Named by its key and the photo it opens on (review of PR 3499): shown before her photo was replaced, it is another page.
  assert.deepEqual([outcome.receipt.image!.id, outcome.receipt.image!.label], [takeStripImageId("saltlight", strip.key, { "maren-kest": "head-front.png" }), `Take strip: shot 12, take ${id}`]);
  assert.match(outcome.receipt.image!.id, new RegExp(`^strip:saltlight:${strip.key}:[0-9a-f]{16}$`));
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  assert.equal(outcome.imageContent!.length, 1); assert.equal(strip.remaining.images, 23);
  assert.equal(h.store.getBundle().meta.schemaVersion, Math.max(before, CHAT_IMAGES_SCHEMA_VERSION));
  assert.match(strip.limitations.join(" "), /Nothing was detected: the tiles are whole frames/);
  assert.match(strip.limitations.join(" "), /The band under the frames crops the same two fixed boxes/);
  assert.match(strip.limitations.join(" "), /The tiles named in capitals open the page: the main photo of each person in photos/);

  // A take longer than a page holds: the photo and the band's row take frames' tiles, and the page stays one page of thirty.
  const longOutcome = await h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: longId }), long = longOutcome.result as typeof strip;
  assert.deepEqual([long.photos.length, long.frames.length], [1, 24]);
  assert.deepEqual([long.frames[0]!.atSec, long.frames[23]!.atSec], [0, 19.967], "the first and last frames still among them");
  assert.deepEqual(long.band.frames, [1, 4, 8, 11, 14, 17, 21, 24], "eight crops a side at most, a little under three seconds apart");
  assert.equal(longOutcome.receipt.image!.height, 6 * (AGENT_SHEET_LIMITS.tileHeight + 22) + 7 * 8, "the height of a page of thirty tiles");

  // A look filed by the key rides with the take where Arke reads takes, and on its next strip.
  const answers = { performance: { answer: "does-not-play", note: "smiles through the line" }, presence: { answer: "throughout" }, places: { answer: "as-placed" },
    likeness: { answer: "does-not-match", note: "Maren's jaw wider than her photo" }, set: { answer: "moves", note: "the quay slides past behind her from 2 s" },
    light: { answer: "holds" }, camera: { answer: "as-written" } } as const;
  await fileTakeLooks(h.store, "saltlight", [{ key: strip.key, ...answers }], { by: "test", requestId: "rq_strip" });
  const read = await h.retrieval.call(h.lease.token, "list_takes", { productionId: "saltlight", shotId: "sh_12" });
  const rows = (read.result as { items: Array<{ kind: string; take?: { id: string }; look?: { performance: object; places?: object; likeness?: object; set?: object } }> }).items;
  const row = rows.find(candidate => candidate.kind === "take" && candidate.take!.id === id);
  assert.deepEqual([row?.look?.performance, row?.look?.places, row?.look?.likeness, row?.look?.set], [answers.performance, answers.places, answers.likeness, answers.set],
    "what says whether its faces and its world can be carried");
  assert.equal(rows.some(row => row.kind === "take" && row.take!.id !== id && row.look !== undefined), false, "a take nobody looked at keeps the row it had");
  assert.deepEqual(((await h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: id })).result as { look: object }).look,
    { ...answers, performance: { ...answers.performance } });

  // Asked of what it cannot show.
  await assert.rejects(h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: boardId }), /take_strip: that take is not a clip of one shot/);
  await assert.rejects(h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: `tk_01M8STR1P${"0".repeat(16)}9` }), /take_strip: that take is not in that production/);
  await assert.rejects(h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight" }), /take_strip: name a production and one of its takes/);
});

/*
 * A main photo accepted from a take is kept in the kit's own folder, `takes/<take>/<file>`, which is
 * how the real worlds' photos are named; a check that took bare names only left them off the strip
 * and off the people sheet (review of PR 3499).
 */
test("take_strip and people_sheet open on a main photo kept in its kit's own takes folder", async () => {
  const h = await harness(), dir = h.store.dir;
  const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
  const rail = Buffer.from("RAIL clip"), id = `tk_01M8STR1P${"0".repeat(16)}4`;
  const kitRaw = await readFile(join(dir, "references/maren-kest/kit.json")), kit = JSON.parse(kitRaw.toString("utf8"));
  const photo = "takes/tk_01M8PH0T0000000000000000P1/main-photo-1.png";
  await mkdir(join(dir, "references/maren-kest/takes/tk_01M8PH0T0000000000000000P1"), { recursive: true });
  await writeFile(join(dir, "references/maren-kest", photo), await readFile(join(dir, "references/maren-kest/head-front.png")));
  await h.store.commit({ kind: "media-fixture", source: "test", files: [
    { path: `productions/saltlight/takes/${id}/take.json`, action: "create", baseHash: null, content: JSON.stringify({ ...base, id, coversShots: ["sh_12"], mediaHash: hash(rail) }) },
    { path: `productions/saltlight/takes/${id}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: rail.toString("base64") },
    { path: "references/maren-kest/kit.json", action: "replace", baseHash: hash(kitRaw), content: JSON.stringify({ ...kit, mainPhoto: { ...kit.mainPhoto, file: photo, source: "upload" } }) },
  ] });
  const strip = (await h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: id })).result as { photos: Array<{ sheetId: string; picture: string | null }> };
  assert.deepEqual(strip.photos, [{ sheetId: "maren-kest", name: "Maren Kest", picture: `references/maren-kest/${photo}` }]);
  const sheet = (await h.retrieval.call(h.lease.token, "people_sheet", { productionId: "saltlight", sceneId: "sc_04", sheetId: "maren-kest" })).result as { picture: string | null };
  assert.equal(sheet.picture, `references/maren-kest/${photo}`);
  // Words that would step out of the kit are never read.
  assert.equal(kitFilePath("maren-kest", "../bray-half-hitch/head-front.png"), null);
  assert.equal(kitFilePath("maren-kest", "takes\\tk_1\\photo.png"), null);
  assert.equal(kitFilePath("maren-kest", "/head-front.png"), null);
  assert.equal(kitFilePath("../maren-kest", "head-front.png"), null);
});

/*
 * The band (issue 3500): a dozen takes in a car parked by a creek, and about half of those carried from
 * the take before came back with the kerb and the houses sliding past the side windows while the two
 * inside talked as if parked. Where the shot puts its people inside a vehicle, the band is its windows.
 */
test("take_strip ends on a vehicle's side windows where the shot puts its people inside one, and stays one page", async () => {
  const h = await harness(), dir = h.store.dir;
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", sceneRaw = await readFile(join(dir, scenePath)), scene = JSON.parse(sceneRaw.toString("utf8"));
  scene.shots = scene.shots.map((shot: { id: string }) => (shot.id === "sh_12" ? { ...shot, whereabouts: { opens: "@maren-kest in the passenger seat, the side window behind her" } } : shot));
  const base = JSON.parse(await readFile(join(dir, "productions/saltlight/takes/tk_01J8C0000000000000000000C3/take.json"), "utf8"));
  const parked = Buffer.from("PARKED clip"), id = `tk_01M8STR1P${"0".repeat(16)}5`;
  await h.store.commit({ kind: "media-fixture", source: "test", files: [
    { path: `productions/saltlight/takes/${id}/take.json`, action: "create", baseHash: null, content: JSON.stringify({ ...base, id, coversShots: ["sh_12"], mediaHash: hash(parked) }) },
    { path: `productions/saltlight/takes/${id}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: parked.toString("base64") },
    { path: scenePath, action: "replace", baseHash: hash(sceneRaw), content: JSON.stringify(scene, null, 2) },
  ] });
  const outcome = await h.retrieval.call(h.lease.token, "take_strip", { productionId: "saltlight", takeId: id });
  const strip = outcome.result as { frames: unknown[]; band: { of: string; place: string | null; frames: number[] }; limitations: string[] };
  // Six seconds from its first frame: twelve frames, and seven crops a side about a second apart, the first and last among them.
  assert.equal(strip.frames.length, 12);
  assert.deepEqual(strip.band, { of: "windows", place: "The Vigil", left: TAKE_STRIP_BANDS.windows.left, right: TAKE_STRIP_BANDS.windows.right, frames: [1, 3, 5, 7, 8, 10, 12] });
  const crops = h.calls.filter(call => call.what === "tile" && call.region !== undefined);
  assert.deepEqual(crops.map(call => [call.region, call.width]),
    [...Array(7).fill([TAKE_STRIP_BANDS.windows.left, bandCellWidth(7)]), ...Array(7).fill([TAKE_STRIP_BANDS.windows.right, bandCellWidth(7)])], "each side window, cut from the clip");
  assert.match(strip.limitations.join(" "), /a vehicle's side windows where band\.of is windows/);
  // The photo and the frames, three rows, then the band's: within the thirty tiles a page holds.
  assert.equal(outcome.receipt.image!.height, 4 * (AGENT_SHEET_LIMITS.tileHeight + 22) + 5 * 8);
  assert.equal(outcome.receipt.image!.width, AGENT_SHEET_LIMITS.columns * AGENT_SHEET_LIMITS.tileWidth + (AGENT_SHEET_LIMITS.columns + 1) * 8, "and no wider");
});

test("review_export excludes ambiguous output filenames, including a competing export written during dialogue measurement", async () => {
  let compete: (() => Promise<void>) | undefined;
  const h = await harness({ onDialogue: async () => { await compete?.(); } });
  const { stamp } = await cutAndExport(h, "ex_shared_file", { extraCommands: [
    { kind: "add-track", trackId: "tr_lines", trackKind: "dialogue", name: "Lines", defaultRole: "dialogue" },
    { kind: "place", trackId: "tr_lines", clip: { id: "cl_line", startFrame: 0, durationFrames: 96, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: h.song.id, label: "Line" } } },
  ] });
  const source = { kind: "export", exportId: "ex_shared_file" };
  compete = async () => {
    compete = undefined;
    await recordCompletedExport(h.store, { ...stamp, id: "ex_other_cut", output: "exports/ex_shared_file.mp4", sourceFingerprint: "another-cut" });
  };
  const refused = await h.retrieval.call(h.lease.token, "review_export", { source });
  assert.equal(refused.receipt.status, "unavailable");
  assert.match((refused.result as { reason: string }).reason, /can no longer be attributed/);
  assert.ok(!(await h.loaded())?.mediaReceipts?.some(receipt => receipt.tool === "review-export"));
  const second = await h.retrieval.call(h.lease.token, "review_export", { source });
  assert.equal(second.receipt.media!.review!.shotsFrom, "picture");
  assert.ok(second.receipt.media!.review!.shots.every(shot => shot.dialogueSync === undefined && shot.sync === null));
});

test("review_export keeps isolated dialogue sync distinct from mix sync in the saved receipt", async () => {
  const h = await harness();
  await cutAndExport(h, "ex_dialogue", { extraCommands: [
    { kind: "add-track", trackId: "tr_words", trackKind: "dialogue", defaultRole: "dialogue", name: "Dialogue" },
    { kind: "place", trackId: "tr_words", clip: { id: "cl_words", startFrame: 0, durationFrames: 96, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: h.song.id, label: "Recorded line" } } },
  ] });
  const outcome = await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_dialogue" } });
  const review = outcome.receipt.media!.review!, first = review.shots[0]!, dialogue = first.dialogueSync;
  assert.equal(first.sync?.lagSec, SOUND_LATE);
  assert.ok(dialogue?.status === "measured", JSON.stringify(dialogue));
  assert.ok(Math.abs(dialogue.lagSec) < .01);
  assert.ok(dialogue.correlation > .99 && dialogue.follows);
  assert.ok(!review.findings.some(finding => finding.includes("against the mix: start it")), "the score must not prompt a retime of aligned dialogue");
  assert.deepEqual((outcome.result as { review: typeof review }).review.shots[0]?.dialogueSync, dialogue);
  assert.deepEqual(dialogue.source, h.take);
  assert.equal(dialogue.sourceHash, hash(TAKE));
  const saved = (await h.loaded())!.mediaReceipts!.find(row => row.id === outcome.receipt.id);
  assert.deepEqual(saved?.media?.review?.shots[0]?.dialogueSync, dialogue);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_REVIEW_DIALOGUE_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: AGENT_REVIEW_DIALOGUE_SCHEMA_VERSION - 1 }), /newer|version|schema/i);
  const shots = review.shots.map(shot => ({ ...shot, sync: null }));
  assert.equal(AgentExportReviewSchema.safeParse({ ...review, productionId: null, shotsFrom: "picture", shots }).success, false);
  shots[0]!.dialogueSync = { ...dialogue, range: { startSec: first.startSec, endSec: first.endSec + 1 } };
  assert.equal(AgentExportReviewSchema.safeParse({ ...review, shots }).success, false);
});

async function mouthReviewFixture({ exportFps = 24, exportDurationSec = 6, over = false } = {}) {
  const h = await harness({ exportFps, exportDurationSec }), region = { x: .4, y: .5, width: .2, height: .15 };
  const { rate } = await cutAndExport(h, "ex_mouth", { over, extraCommands: [
    { kind: "add-track", trackId: "tr_voice", trackKind: "dialogue", defaultRole: "dialogue", name: "Voice" },
    { kind: "place", trackId: "tr_voice", clip: { id: "cl_voice", startFrame: 0, durationFrames: 48, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: h.song.id, label: "Recorded line" } } },
    { kind: "place", trackId: "tr_voice", clip: { id: "cl_reply", startFrame: 51, durationFrames: 93, sourceInFrames: 51,
      source: { kind: "artifact", artifactId: h.song.id, label: "Recorded line" } } },
  ] });
  assert.equal(rate, 24);
  return { h, region, source: { kind: "export", exportId: "ex_mouth" } };
}

test("review_export checks the named mouth in the exported picture against dialogue and saves only numeric evidence", async () => {
  const { h, region, source } = await mouthReviewFixture(), window = { startSec: .5, endSec: 4.5 };
  const outcome = await h.retrieval.call(h.lease.token, "review_export", { source, window, mouth: { clipId: "cl_open", region } });
  const review = outcome.receipt.media!.review!, [opening, close] = review.shots, mouth = opening!.mouthSync;
  assert.ok(mouth?.status === "measured", JSON.stringify(mouth));
  assert.deepEqual(mouth.range, { startSec: .5, endSec: 4 });
  assert.deepEqual(mouth.region, region);
  assert.equal(mouth.stepSec, .04);
  assert.equal(mouth.lagSec, .24);
  assert.ok(mouth.follows && mouth.correlation > .8);
  assert.ok(review.findings.some(finding => /mouth region.*trails.*240 ms/i.test(finding)), JSON.stringify(review.findings));
  assert.equal(close!.mouthSync, undefined);
  assert.ok(opening!.dialogueSync?.status === "measured" && opening!.dialogueSync.lagSec === 0);
  assert.deepEqual(h.calls.filter(call => call.what === "export mouth"), [{ what: "export mouth", startSec: .5, endSec: 4, region, fps: 25 }]);
  assert.equal(outcome.imageContent, undefined);
  assert.deepEqual((outcome.result as { review: typeof review }).review.shots[0]!.mouthSync, mouth);
  const saved = (await h.loaded())!.mediaReceipts!.find(row => row.id === outcome.receipt.id);
  assert.deepEqual(saved?.media?.review?.shots[0]?.mouthSync, mouth);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_REVIEW_MOUTH_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: AGENT_REVIEW_MOUTH_SCHEMA_VERSION - 1 }), /newer|version|schema/i);

  // The close comes from a video-only file. Its visible motion can still follow the placed line.
  const check = async (clipId: string, box: typeof region) => {
    const answer = await h.retrieval.call(h.lease.token, "review_export", { source, mouth: { clipId, region: box } });
    return answer.receipt.media!.review!.shots.find(row => row.clipId === clipId)!;
  };
  const silent = await check("cl_close", region);
  assert.equal(silent.dialogueSync?.status, "unavailable");
  assert.ok(silent.mouthSync?.status === "measured" && silent.mouthSync.lagSec === .24);
  const still = (await check("cl_open", { ...region, x: 0 })).mouthSync;
  assert.ok(still?.status === "unavailable" && still.reason.length > 0);
  const reads = h.calls.filter(call => call.what === "export mouth").length;
  for (const clipId of ["cl_hidden", "cl_missing"]) {
    const refused = await h.retrieval.call(h.lease.token, "review_export", { source, mouth: { clipId, region } });
    assert.equal(refused.receipt.status, "unavailable");
  }
  assert.equal(h.calls.filter(call => call.what === "export mouth").length, reads);
});

for (const [clock, fps, duration] of [["frame rate", 30, 6], ["duration", 24, 5.5]] as const) {
  test(`review_export refuses mouth timing when the exported picture's ${clock} differs from the saved cut`, async () => {
    const { h, region, source } = await mouthReviewFixture({ exportFps: fps, exportDurationSec: duration });
    // Both files contain the entire requested window. A window-local check would miss the shorter delivery.
    const result = await h.retrieval.call(h.lease.token, "review_export", { source, window: { startSec: .5, endSec: 3 }, mouth: { clipId: "cl_open", region } });
    const mouth = result.receipt.media!.review!.shots[0]?.mouthSync;
    assert.equal(result.receipt.status, "complete");
    assert.ok(mouth?.status === "unavailable", JSON.stringify(mouth));
    assert.deepEqual(mouth.region, region);
    assert.match(mouth.reason, /picture clock/i);
    assert.ok(!h.calls.some(call => call.what === "export mouth"));
  });
}

test("review_export checks a layered picture clip only in a window where it is visible alone", async () => {
  const { h, region, source } = await mouthReviewFixture({ over: true });
  const read = (startSec: number) => h.retrieval.call(h.lease.token, "review_export", { source, mouth: { clipId: "cl_open", region }, window: { startSec, endSec: 4 } });
  const covered = await read(1);
  assert.equal(covered.receipt.status, "unavailable");
  assert.ok(!h.calls.some(call => call.what === "export mouth"));
  const visible = await read(2);
  const shot = visible.receipt.media!.review!.shots.find(row => row.clipId === "cl_open");
  assert.ok(shot?.mouthSync?.status === "measured", JSON.stringify(visible.result));
  assert.equal(shot.mouthSync.lagSec, .24);
});

test("review_export measures a trimmed leading shot against its placed line on the frame-stamped export clock", async () => {
  const h = await harness({ exportDurationSec: 3.5 });
  const { stamp, rate } = await cutAndExport(h, "ex_original", {
    opening: { source: { kind: "artifact", artifactId: h.take.id, label: "Trimmed opening" }, sourceInFrames: 12 },
    extraCommands: [
      { kind: "add-track", trackId: "tr_words", trackKind: "dialogue", defaultRole: "dialogue", name: "Dialogue" },
      { kind: "place", trackId: "tr_words", clip: { id: "cl_words", startFrame: 6, durationFrames: 90, sourceInFrames: 18,
        source: { kind: "artifact", artifactId: h.song.id, label: "Recorded line" } } },
    ],
  });
  const bundle = h.store.getBundle(), production = bundle.productions.find(row => row.meta.id === stamp.productionId)!;
  const fingerprint = productionExportFingerprint(bundle, production);
  const addExport = async (id: string, sourceFingerprint: string, episodeId?: string) => {
    await writeFile(join(h.store.dir, "exports", id + ".mp4"), EXPORT);
    await recordCompletedExport(h.store, { ...stamp, id, output: "exports/" + id + ".mp4", sourceFingerprint, ...(episodeId ? { episodeId } : {}) });
  };
  const read = async (id: string, window?: { startSec: number; endSec: number }) =>
    (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: id }, window })).receipt.media!.review!;
  const range = cutRangeFingerprint(fingerprint, { startFrame: 48, endFrame: 132 });
  // The film opens two seconds into the timeline. Its first frame is 2.5 s into each independent source.
  await addExport("ex_clipped", range);
  const review = await read("ex_clipped");
  assert.equal(rate, 24);
  assert.deepEqual(review.shots.map(row => [row.clipId, row.startSec, row.endSec]), [["cl_open", 0, 2], ["cl_close", 2, 3.5]]);
  assert.equal(review.length.expectedSec, 3.5);
  const check = (row: typeof review.shots[number], startSec: number) => {
    const sync = row.dialogueSync;
    assert.ok(sync?.status === "measured", JSON.stringify(sync));
    assert.deepEqual(sync.range, { startSec, endSec: 2 });
    assert.equal(sync.sourceHash, hash(TAKE));
    assert.equal(sync.lagSec, 0);
    assert.ok(sync.follows && sync.correlation > .99);
    assert.equal(row.sync, null);
    for (const what of ["take", "isolated dialogue"]) assert.ok(h.calls.some(call => call.what === what && call.startSec === 2.5 + startSec && call.endSec === 4.5));
  };
  check(review.shots[0]!, 0);
  // A review window on a stamped episode starts at the delivered film's own time too.
  await addExport("ex_episode_range", range, "ep_one");
  check((await read("ex_episode_range", { startSec: .5, endSec: 2 })).shots[0]!, .5);
  assert.equal((await read("ex_clipped", { startSec: 2, endSec: 3.5 })).shotsFrom, "picture");
  await addExport("ex_episode_old", fingerprint, "ep_one");
  const historic = await read("ex_episode_old");
  assert.equal(historic.shotsFrom, "picture");
  assert.ok(historic.shots.every(row => row.dialogueSync === undefined));
});

test("review_export: length against the cut, format, loudness, the shots that repeat frames and the clip 120 ms late, in findings; its join's levels raise schema 160", async () => {
  const h = await harness(), { rate } = await cutAndExport(h, "ex_review");
  const outcome = await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_review" } });
  const review = outcome.receipt.media!.review!;
  assert.equal(outcome.receipt.tool, "review-export"); assert.equal(outcome.receipt.media!.coverage, "export-review");
  assert.equal(review.shotsFrom, "timeline"); assert.equal(review.productionId, "saltlight");
  assert.equal(review.length.expectedSec, Math.round(144 / rate * 1000) / 1000); assert.equal(review.length.durationSec, 6);
  assert.deepEqual({ ...review.format, videoCodec: undefined }, { videoStreamIndex: 0, width: 1280, height: 720, frameRate: 30, videoCodec: undefined, audioStreamIndex: 1, sampleRate: 48000, channels: 2, audioCodec: "fixture" });
  assert.deepEqual(review.loudness, { integratedLufs: -14, rangeLu: 5, truePeakDbtp: -.4, shortTermMaxLufs: -11 });
  // The opening's own sound is the mix 120 ms late; the close has no sound of its own to set against it.
  const [open, close] = review.shots;
  assert.equal(open!.sync!.lagSec, .12); assert.equal(open!.sync!.follows, true); assert.equal(open!.sync!.sourceHash, hash(TAKE)); assert.equal(close!.sync, null);
  assert.equal(open!.repeatPeriod, 5);
  assert.ok(review.findings.some(line => line.startsWith("Shot 1 (The opening) is 120 ms late against the mix: start it 0.12 s later")), review.findings.join(" | "));
  assert.ok(review.findings.some(line => line.startsWith("Shot 1 (The opening) repeats a frame about every 5")));
  assert.ok(review.findings.some(line => /true peak is -0\.4 dBTP/.test(line)));
  assert.match(outcome.receipt.querySummary!, /^Film reviewed/);
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  // Its one join's levels (#3357): the cut is known, and holds no sound but its muted pictures'.
  assert.equal(review.sound!.from, "cut"); assert.deepEqual(review.sound!.joins.map(join => [join.shot, join.atSec, Object.keys(join.before)]), [[2, 4, ["mix"]]]);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION - 1 }), /newer|version|schema/i);
  // A window of one shot has no join, and with no levels asked for its review is the review it was.
  const one = await harness(); await cutAndExport(one, "ex_one");
  const single = (await one.retrieval.call(one.lease.token, "review_export", { source: { kind: "export", exportId: "ex_one" }, window: { startSec: .5, endSec: 3.5 } })).receipt.media!.review!;
  assert.equal(single.sound, undefined); assert.equal(one.store.getBundle().meta.schemaVersion, 144);
});

test("review_export holds the film to its render plan's length, reads a clip's sound from where the window opens in it, and names a long label short", async () => {
  const h = await harness(), long = "A long name for the opening shot of the film, ".repeat(4).slice(0, 160);
  const { rate } = await cutAndExport(h, "ex_window", { label: long, bed: true });
  const current = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  assert.ok((current.timeline as { timeline: { tracks: Array<{ id: string }> } }).timeline.tracks.some(track => track.id === "tr_bed"), "the bed was placed");
  const whole = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_window" } })).receipt.media!.review!;
  // The bed runs 400 frames, the picture 144: the film is the picture's length, as the export made it.
  assert.equal(whole.length.expectedSec, Math.round(144 / rate * 1000) / 1000); assert.equal(whole.length.differenceSec, 0);
  const named = whole.findings.find(line => line.startsWith("Shot 1 ("))!;
  assert.ok(named.startsWith(`Shot 1 (${long.slice(0, 59)}…) `), named); assert.equal(whole.shots[0]!.label, long);
  // A window opening a second into the opening shot: its own sound is read from a second in, and is still 120 ms late.
  const part = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_window" }, window: { startSec: 1, endSec: 3.5 } })).receipt.media!.review!;
  assert.equal(part.shots[0]!.startSec, 1); assert.equal(part.shots[0]!.sync!.lagSec, .12); assert.equal(part.shots[0]!.sync!.follows, true);
});

test("review_export reads a named take from its frozen offset and frame trim when the review opens partway through the clip", async () => {
  const h = await harness();
  const production = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  const original = production.takes.find(take => take.kind === "clip" && take.media)!;
  const takeId = newId("tk");
  const dir = `productions/saltlight/takes/${takeId}`;
  await h.store.commit({ kind: "media-fixture", source: "test", files: [
    { path: `${dir}/take.json`, action: "create", baseHash: null, content: JSON.stringify({ ...original, id: takeId, media: "clip.mp4", mediaHash: hash(TAKE) }) },
    { path: `${dir}/clip.mp4`, action: "create", baseHash: null, encoding: "base64", content: TAKE.toString("base64") },
  ] });
  await cutAndExport(h, "ex_frozen_trim", { opening: { sourceInFrames: 6,
    source: { kind: "take", takeId, offsetSec: .25, label: "Trimmed opening" } } });
  const outcome = await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_frozen_trim" }, window: { startSec: 1, endSec: 3 } });
  // At 24 fps the six-frame trim and frozen offset add half a second to both ends of the source window.
  assert.deepEqual(h.calls.filter(call => call.what === "take"), [{ what: "take", startSec: 1.5, endSec: 3.5 }]);
  const sync = outcome.receipt.media!.review!.shots[0]!.sync!;
  assert.equal(sync.sourceHash, hash(TAKE));
  assert.equal(sync.lagSec, -.38); // The fixture's 120 ms delay minus the 500 ms trim.
  assert.equal(sync.follows, true);
});

/*
 * The sound either side of every join, and over time (issue 3357): how a room that dropped under
 * a line and a song that faded out early were found on chapter 1, by scripts outside the Studio.
 */
test("review_export of a film with no cut record measures its one mix either side of every join it finds, and over time when asked", async () => {
  const h = await harness({ filmSoundSec: 20 });
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: h.film, levels: { stepSec: 2 } })).receipt.media!.review!;
  const sound = review.sound!;
  assert.equal(sound.from, "mix"); assert.deepEqual(sound.unread, []);
  assert.deepEqual(sound.joins.map(join => [join.shot, join.atSec, Object.keys(join.before), Object.keys(join.after)]),
    [[2, 3.2, ["mix"], ["mix"]], [3, 7.5, ["mix"], ["mix"]], [4, 12.1, ["mix"], ["mix"]]]);
  // The film's sound is kicks a beat apart: the 0.4 s before 7.5 s falls between two of them, and is silence.
  assert.deepEqual(sound.joins.map(join => [join.before.mix === null, join.after.mix === null]), [[false, false], [true, false], [false, false]], JSON.stringify(sound.joins));
  assert.deepEqual(sound.levels!.rows.map(row => row.atSec), [0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
  assert.ok(sound.levels!.rows.every(row => Object.keys(row).sort().join() === "atSec,mix"), "a mixed sound is not told apart");
  // The mix read for its levels is the film's two channels at 16 kHz.
  assert.ok(h.calls.some(call => call.what === "film@16000x2"), h.calls.map(call => call.what).join());
});

test("review_export measures an export's own kinds of sound as laid, and names a room that stops at a cut", async () => {
  const h = await harness(); await cutAndExport(h, "ex_room", { room: true });
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_room" }, levels: { stepSec: 1 } })).receipt.media!.review!;
  const sound = review.sound!, [join] = sound.joins;
  assert.equal(sound.from, "cut"); assert.deepEqual(sound.unread, []);
  assert.equal(join!.shot, 2); assert.equal(join!.atSec, 4);
  assert.equal(typeof join!.before.ambience, "number", JSON.stringify(sound)); assert.equal(join!.after.ambience, null, "the room stops at the cut");
  assert.ok(review.findings.includes("Shot 2 (The close): the ambience stops at the cut into it, at 4 s."), review.findings.join(" | "));
  assert.deepEqual(sound.levels!.rows.map(row => [row.atSec, row.ambience === null]), [[0, false], [1, false], [2, false], [3, false], [4, true], [5, true]]);
  // The room is read from its own source, the song on the shelf, from the clip's in-point.
  assert.ok(h.calls.some(call => call.what === "song@16000x1" && call.startSec === 0 && call.endSec === 4), h.calls.map(call => `${call.what} ${call.startSec}-${call.endSec}`).join(", "));
  assert.equal(WorldChatCheckReceiptSchema.safeParse((await h.loaded())!.mediaReceipts!.at(-1)).success, true);
});

test("review_export of a film with no cut behind it finds its shots in the picture and measures no sync", async () => {
  const h = await harness();
  const outcome = await h.retrieval.call(h.lease.token, "review_export", { source: h.film });
  const review = outcome.receipt.media!.review!;
  assert.equal(review.shotsFrom, "picture"); assert.equal(review.length.expectedSec, null); assert.equal(review.shots.length, 4);
  assert.ok(review.shots.every(shot => shot.sync === null)); assert.equal(review.loudness, null); assert.ok(review.findings.includes("The film has no sound."));
});

/** A cut of two of the fixture's story shots, shot 12's voice-over then shot 14's line, and an export stamped with it. */
async function storyCutAndExport(h: Awaited<ReturnType<typeof harness>>, id: string, options: { split?: boolean; layered?: boolean } = {}) {
  const production = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  const shot = (clipId: `cl_${string}`, shotId: string, number: number, startFrame: number, durationFrames: number, trackId: `tr_${string}` = "tr_picture"): TimelineClipCommand => ({ kind: "place", trackId,
    clip: { id: clipId, startFrame, durationFrames, sourceInFrames: 0, source: { kind: "shot", shotId: shotId as never, sceneNumber: 4, shotNumber: number, label: `SC 4 · SH ${number}` } } });
  await applyHumanTimelineCommand(h.store, "saltlight", { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production),
    // Split: shot 12 shown in two clips, with shot 14 between them as an insert would be.
    commands: options.split ? [shot("cl_verse", "sh_12", 12, 0, 48), shot("cl_rest", "sh_14", 14, 48, 48), shot("cl_verse_on", "sh_12", 12, 96, 48)]
      // Layered: shot 12 under the whole film, and shot 14 laid over it from 1 s to 3 s on a second Picture track.
      : options.layered ? [shot("cl_verse", "sh_12", 12, 0, 144), { kind: "add-track", trackId: "tr_over", trackKind: "picture", name: "Over" }, shot("cl_rest", "sh_14", 14, 24, 48, "tr_over")]
      : [shot("cl_verse", "sh_12", 12, 0, 96), shot("cl_rest", "sh_14", 14, 96, 48)] });
  const current = h.store.getBundle().productions.find(row => row.meta.id === "saltlight")!;
  assert.equal(current.timeline?.status, "ready");
  await mkdir(join(h.store.dir, "exports"), { recursive: true }); await writeFile(join(h.store.dir, "exports", `${id}.mp4`), EXPORT);
  await recordCompletedExport(h.store, { worldId: h.store.worldId, productionId: "saltlight", status: "done", createdAt: "2026-11-26T00:00:00Z", deliveryKind: "video",
    id, output: `exports/${id}.mp4`, sourceFingerprint: productionExportFingerprint(h.store.getBundle(), current) });
}
const say = (text: string, from: number, step = .3): Said[] => text.split(" ").map((word, i) => ({ text: word, startSec: Math.round((from + i * step) * 1000) / 1000 }));

test("review_export hears the film: every line of the cut's shots heard under its own shot; schema 152", async () => {
  const h = await harness({ said: () => [...say("the verse under the water", .5), ...say("tell you the rest after", 4.3)] });
  await storyCutAndExport(h, "ex_heard");
  const outcome = await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_heard" } });
  const review = outcome.receipt.media!.review!;
  assert.deepEqual(review.speech, { linesFrom: "cut", unwritten: 0, misplaced: 0, readSec: 6,
    lines: [{ number: 1, shot: 1, said: "as-written", startSec: .5 }, { number: 2, shot: 2, said: "as-written", startSec: 4.3 }] });
  assert.deepEqual(review.findings.filter(line => /^Line |^Words nobody|words could not/.test(line)), [], review.findings.join(" | "));
  // Turns (issue 3451): Maren's line ends at 1.9 s and Bray's reply, in the same scene, starts at 4.3 s.
  assert.deepEqual(review.findings.filter(line => line.startsWith("Turns:")),
    ["Turns: 1 reply starts more than 1.2 s after the line before it ended; the longest wait is 2.4 s, before line 2 at 0:04.3. Listen to it."]);
  assert.deepEqual(h.calls.filter(call => call.what === "speech").map(call => [call.startSec, call.endSec]), [[0, 6]], "read once, a minute at a time");
  assert.equal(WorldChatCheckReceiptSchema.safeParse(outcome.receipt).success, true);
  // Past speech's boundary, since the review carries its join's levels as well.
  assert.ok(AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION > AGENT_REVIEW_SPEECH_SCHEMA_VERSION);
  assert.equal(h.store.getBundle().meta.schemaVersion, AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION);
});

test("review_export reads a film whose sound stops before its picture as far as the sound runs, and says when the rest is silent", async () => {
  // Seedance's 20.04 s boards carry 19.97 s of sound: the mix was read to the picture's end, and the film refused outright (2026-11-27).
  const near = await harness({ filmSoundSec: 19.93 });
  const review = (await near.retrieval.call(near.lease.token, "review_export", { source: near.film })).receipt.media!.review!;
  assert.equal(review.length.durationSec, 20); assert.deepEqual(review.loudness, { integratedLufs: -14, rangeLu: 5, truePeakDbtp: -.4, shortTermMaxLufs: -11 });
  assert.deepEqual(near.calls.filter(call => call.what === "film").map(call => [call.startSec, call.endSec]), [[0, 19.93]]);
  assert.ok(!review.findings.some(line => /silent|room drops/.test(line)), review.findings.join(" | "));
  // Ten seconds short is said once, and the shot wholly past the sound has no room to call dropped.
  const early = await harness({ filmSoundSec: 10 });
  const half = (await early.retrieval.call(early.lease.token, "review_export", { source: early.film })).receipt.media!.review!;
  assert.ok(half.findings.includes("The sound stops at 10 s, 10 s before the picture: the rest is silent."), half.findings.join(" | "));
  assert.ok(!half.findings.some(line => /room drops/.test(line)), half.findings.join(" | "));
});

test("review_export hears a film whose sound stops short of its picture to the sound's end, and counts the silence after it as heard", async () => {
  const h = await harness({ exportSoundSec: 5.93, said: () => [...say("the verse under the water", .5), ...say("tell you the rest after", 4.3)] });
  await storyCutAndExport(h, "ex_short");
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_short" } })).receipt.media!.review!;
  assert.deepEqual(review.speech, { linesFrom: "cut", unwritten: 0, misplaced: 0, readSec: 6,
    lines: [{ number: 1, shot: 1, said: "as-written", startSec: .5 }, { number: 2, shot: 2, said: "as-written", startSec: 4.3 }] });
  assert.deepEqual(h.calls.filter(call => call.what === "speech").map(call => [call.startSec, call.endSec]), [[0, 5.93]]);
  assert.ok(!review.findings.some(line => /could not be read|Words were read for the first/.test(line)), review.findings.join(" | "));
});

test("review_export finds a line the mix moved under another shot, words nobody wrote, and says when it cannot hear", async () => {
  // Shot 14's line lost its place and plays at the top, under shot 12; a take's "oh no" follows the voice-over.
  const moved = await harness({ said: () => [...say("tell you the rest after", .3), ...say("the verse under the water", 2), ...say("oh no", 5)] });
  await storyCutAndExport(moved, "ex_moved");
  const review = (await moved.retrieval.call(moved.lease.token, "review_export", { source: { kind: "export", exportId: "ex_moved" } })).receipt.media!.review!;
  const heard = review.findings.filter(line => /^Line |^Words nobody/.test(line));
  assert.ok(heard.some(line => /^Line 2 is heard at 0:00\.3 under shot 1, not its own shot 2\.$/.test(line)) || heard.some(line => /^Line 2 .* is not heard in its place; words like it are heard at 0:00\.3\.$/.test(line)), heard.join(" | "));
  assert.ok(heard.some(line => /^Words nobody wrote at 0:05\.0: "oh no"\.$/.test(line)), heard.join(" | "));
  // A host with no local reader does not report silence: it says the lines were not checked.
  const deaf = await harness(); await storyCutAndExport(deaf, "ex_deaf");
  const unheard = (await deaf.retrieval.call(deaf.lease.token, "review_export", { source: { kind: "export", exportId: "ex_deaf" } })).receipt.media!.review!;
  assert.equal(unheard.speech, undefined);
  assert.ok(unheard.findings.includes("The film's words could not be read on this host, so its lines were not checked."));
  assert.equal(deaf.store.getBundle().meta.schemaVersion, AGENT_SCAN_AND_LEVELS_SCHEMA_VERSION, "a review with no words in it is raised by its join's levels alone");
});

test("review_export holds a shot shown in two clips of the cut to its line once", async () => {
  // Shot 12 runs to 2 s, shot 14 to 4 s, and shot 12 again to 6 s: the voice-over is said once, under the first of them.
  const h = await harness({ said: () => [...say("the verse under the water", .3), ...say("tell you the rest after", 2.2)] });
  await storyCutAndExport(h, "ex_split", { split: true });
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_split" } })).receipt.media!.review!;
  assert.equal(review.shots.length, 3);
  // Counted for each clip, the line read as said and then not heard (codex on PR 3333).
  assert.deepEqual(review.speech!.lines, [{ number: 1, shot: 1, said: "as-written", startSec: .3 }, { number: 2, shot: 2, said: "as-written", startSec: 2.2 }]);
  assert.deepEqual(review.findings.filter(line => /^Line |^Words nobody/.test(line)), [], review.findings.join(" | "));
});

test("review_export hears the lines of a cut with a second Picture track, and does not say which shot they are under", async () => {
  // Shot 14 is laid over shot 12 from 1 s to 3 s and says its line there. Both clips hold that second: which one the film shows is the render's to say.
  const h = await harness({ said: () => [...say("the verse under the water", .1, .15), ...say("tell you the rest after", 1.2)] });
  await storyCutAndExport(h, "ex_layered", { layered: true });
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_layered" } })).receipt.media!.review!;
  assert.deepEqual(review.speech!.lines.map(line => [line.number, line.shot, line.said]), [[1, 1, "as-written"], [2, 2, "as-written"]]);
  // Looked up by the first clip holding the time, the insert's line read as under the base (codex on PR 3333).
  assert.deepEqual(review.findings.filter(line => /^Line |^Words nobody/.test(line)), [], review.findings.join(" | "));
});

test("review_export does not hold a film to a scene with more lines than it sets beside one", async () => {
  const h = await harness({ said: () => say("the verse under the water", .5) });
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", raw = await readFile(join(h.store.dir, scenePath)), scene = JSON.parse(raw.toString("utf8"));
  scene.script = { blocks: Array.from({ length: 401 }, (_, i) => ({ id: `blk_${i}`, kind: "dialogue", speaker: "maren-kest", text: "Yes." })) };
  await h.store.commit({ kind: "media-fixture", source: "test", files: [{ path: scenePath, action: "replace", baseHash: hash(raw), content: JSON.stringify(scene, null, 2) }] });
  await mkdir(join(h.store.dir, "exports"), { recursive: true }); await writeFile(join(h.store.dir, "exports", "ex_long.mp4"), EXPORT);
  await recordCompletedExport(h.store, { worldId: h.store.worldId, productionId: "saltlight", status: "done", createdAt: "2026-11-26T00:00:00Z", deliveryKind: "video",
    id: "ex_long", output: "exports/ex_long.mp4", sourceFingerprint: "production-export-v1:a-cut-made-elsewhere" });
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_long" }, script: { productionId: "saltlight", sceneId: "sc_04" } })).receipt.media!.review!;
  // Cut short at 400, the lines past it were read as words nobody wrote (codex on PR 3333).
  assert.equal(review.speech, undefined);
  assert.ok(review.findings.includes("The scene holds 401 spoken lines, more than a review sets beside a film (400), so its lines were not checked."), review.findings.join(" | "));
  assert.deepEqual(h.calls.filter(call => call.what === "speech"), [], "and the film is not read for them");
});

test("review_export keeps a line the measured reader cannot time: heard, with no time, and its stretch is never words nobody wrote", async () => {
  // Film sound: the second line sits over a room the measured reader refuses, and the plain reader adds words of its own after it.
  const h = await harness({ said: () => [...say("the verse under the water", .5), ...say("tell you the rest after la la", 4.3, .2).map(word => ({ ...word, untimed: true }))] });
  await storyCutAndExport(h, "ex_untimed");
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_untimed" } })).receipt.media!.review!;
  assert.deepEqual(review.speech, { linesFrom: "cut", unwritten: 0, misplaced: 0, readSec: 6,
    lines: [{ number: 1, shot: 1, said: "as-written", startSec: .5 }, { number: 2, shot: 2, said: "as-written", startSec: null }] });
  assert.deepEqual(review.findings.filter(line => /^Line |^Words nobody|words could not/.test(line)), [], review.findings.join(" | "));
});

test("review_export holds a cut made outside the Studio to the script of the scene the call names", async () => {
  // The film says the first line, never the second, and a name the script has is said as something else.
  const h = await harness({ said: () => [...say("the verse under the water", .5), ...say("i do it in a bag go and greet her before i die", 3, .2)] });
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", raw = await readFile(join(h.store.dir, scenePath));
  const scene = JSON.parse(raw.toString("utf8"));
  scene.script = { blocks: [{ id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
    { id: "blk_rest", kind: "dialogue", speaker: "maren-kest", text: "Tell you the rest after." },
    { id: "blk_name", kind: "dialogue", speaker: "maren-kest", text: "Maren Kest, abeg, go and greet her before I die." },
    { id: "blk_look", kind: "action", text: "She looks at the water." }] };
  await h.store.commit({ kind: "media-fixture", source: "test", files: [{ path: scenePath, action: "replace", baseHash: hash(raw), content: JSON.stringify(scene, null, 2) }] });
  // An export whose cut the production no longer holds: a film with no cut behind it, as a file from outside is.
  await mkdir(join(h.store.dir, "exports"), { recursive: true }); await writeFile(join(h.store.dir, "exports", "ex_outside.mp4"), EXPORT);
  await recordCompletedExport(h.store, { worldId: h.store.worldId, productionId: "saltlight", status: "done", createdAt: "2026-11-26T00:00:00Z", deliveryKind: "video",
    id: "ex_outside", output: "exports/ex_outside.mp4", sourceFingerprint: "production-export-v1:a-cut-made-elsewhere" });
  const source = { kind: "export" as const, exportId: "ex_outside" };
  const review = (await h.retrieval.call(h.lease.token, "review_export", { source, script: { productionId: "saltlight", sceneId: "sc_04" } })).receipt.media!.review!;
  assert.equal(review.shotsFrom, "picture");
  assert.deepEqual(review.speech!.lines.map(line => [line.number, line.shot, line.said]), [[1, null, "as-written"], [2, null, "not-heard"], [3, null, "partly"]]);
  assert.equal(review.speech!.linesFrom, "script");
  const heard = review.findings.filter(line => line.startsWith("Line "));
  assert.deepEqual(heard, ["Line 2 \"Tell you the rest after.\" is not heard.", "Line 3: nothing like the name maren kest is heard (the line is at 0:03.8); listen to it."], review.findings.join(" | "));
  /*
   * A window on the film's second half hears only the third line. The lines before the first one
   * heard were not listened for, so they are not reported: the first read "not heard" for line 1,
   * which the film says in its first two seconds (codex on PR 3333).
   */
  const later = (await h.retrieval.call(h.lease.token, "review_export", { source, window: { startSec: 2.5, endSec: 6 }, script: { productionId: "saltlight", sceneId: "sc_04" } })).receipt.media!.review!;
  assert.deepEqual(later.speech!.lines.map(line => [line.number, line.said]), [[3, "partly"]]);
  assert.deepEqual(later.findings.filter(line => line.startsWith("Line ")), ["Line 3: nothing like the name maren kest is heard (the line is at 0:03.8); listen to it."], later.findings.join(" | "));
  // A window with none of the scene's lines in it says so, rather than nothing at all.
  const none = (await h.retrieval.call(h.lease.token, "review_export", { source, window: { startSec: 5.5, endSec: 6 }, script: { productionId: "saltlight", sceneId: "sc_04" } })).receipt.media!.review!;
  assert.equal(none.speech, undefined); assert.ok(none.findings.includes("None of the scene's lines is heard in this part of the film."), none.findings.join(" | "));
  // Without the scene named it has no lines to be held to, and says nothing of words.
  const unheld = (await h.retrieval.call(h.lease.token, "review_export", { source })).receipt.media!.review!;
  assert.equal(unheld.speech, undefined); assert.equal(unheld.findings.some(line => /^Line |words could not/.test(line)), false);
  await assert.rejects(h.retrieval.call(h.lease.token, "review_export", { source, script: { productionId: "saltlight", sceneId: "sc_99" } }), /not in this world/);
});

/** An outside cut of scene 4 held to the script `blocks`, the film saying `said`. */
async function outsideCutReview(said: () => Said[], blocks: unknown[]) {
  const h = await harness({ said });
  const scenePath = "productions/saltlight/scenes/04-the-verse-rises.json", raw = await readFile(join(h.store.dir, scenePath));
  const scene = JSON.parse(raw.toString("utf8"));
  scene.script = { blocks };
  await h.store.commit({ kind: "media-fixture", source: "test", files: [{ path: scenePath, action: "replace", baseHash: hash(raw), content: JSON.stringify(scene, null, 2) }] });
  await mkdir(join(h.store.dir, "exports"), { recursive: true }); await writeFile(join(h.store.dir, "exports", "ex_outside.mp4"), EXPORT);
  await recordCompletedExport(h.store, { worldId: h.store.worldId, productionId: "saltlight", status: "done", createdAt: "2026-11-27T00:00:00Z", deliveryKind: "video",
    id: "ex_outside", output: "exports/ex_outside.mp4", sourceFingerprint: "production-export-v1:a-cut-made-elsewhere" });
  return (await h.retrieval.call(h.lease.token, "review_export", { source: { kind: "export", exportId: "ex_outside" }, script: { productionId: "saltlight", sceneId: "sc_04" } })).receipt.media!.review!;
}

test("review_export holds an outside cut to the lines its script quotes inside action, beside its dialogue (issue 3355)", async () => {
  // A script written as prose keeps speech inside an action block: two lines there, and the scene's shots hold only the first of them.
  const review = await outsideCutReview(() => [...say("the verse under the water", .5), ...say("tell you the rest after", 3, .2), ...say("bray", 5)], [
    { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
    { id: "blk_stair", kind: "action", text: "Bray on the stair: \"Tell you the rest after.\" The water goes wrong. Maren, very quiet: \"Bray.\"" }]);
  // Three lines from the script, in its order, against the two its shots hold: each heard as written.
  assert.deepEqual(review.speech!.lines.map(line => [line.number, line.shot, line.said]), [[1, null, "as-written"], [2, null, "as-written"], [3, null, "as-written"]], review.findings.join(" | "));
  assert.equal(review.speech!.unwritten, 0, "the lines the script keeps in its action are not words nobody wrote");
  assert.deepEqual(review.findings.filter(line => /^Line |^Words nobody/.test(line)), [], review.findings.join(" | "));
  // A script that quotes its lines is the record of them: its shots holding one more do not outnumber it, and the film is not held to theirs.
  const one = await outsideCutReview(() => say("the verse under the water", .5), [{ id: "blk_verse", kind: "action", text: "Maren, under the water: \"The verse, under the water.\"" }]);
  assert.deepEqual(one.speech!.lines.map(line => [line.number, line.said]), [[1, "as-written"]], one.findings.join(" | "));
  assert.deepEqual(one.findings.filter(line => /^Line |^Words nobody/.test(line)), [], one.findings.join(" | "));
});

test("review_export holds an outside cut to the scene's shots where they say more lines than its script, whose prose reports a line without quoting it", async () => {
  const review = await outsideCutReview(() => [...say("the verse under the water", .5), ...say("tell you the rest after", 3, .2)], [
    { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
    { id: "blk_stair", kind: "action", text: "Bray calls down from the stair that he will tell her the rest after. The water goes wrong." }]);
  // Two lines from the shots, in shot order, against the one the script holds: the second is a line, heard as written.
  assert.deepEqual(review.speech!.lines.map(line => [line.number, line.shot, line.said]), [[1, null, "as-written"], [2, null, "as-written"]], review.findings.join(" | "));
  assert.equal(review.speech!.unwritten, 0, "the line the shots hold is not words nobody wrote");
  assert.deepEqual(review.findings.filter(line => /^Line |^Words nobody/.test(line)), [], review.findings.join(" | "));
});

test("sample_video looks closely at a box: the region reaches the decoder and the receipt, and raises schema 143", async () => {
  const h = await harness(), region = { x: .4, y: .5, width: .2, height: .15 };
  const outcome = await h.retrieval.call(h.lease.token, "sample_video", { source: h.take, range: { startSec: 0, endSec: 1 }, count: 1, region });
  assert.equal(outcome.receipt.media!.coverage, "sampled-frames-only"); assert.deepEqual({ ...outcome.receipt.media!.region }, region);
  assert.deepEqual({ ...h.calls.find(call => call.what === "frame")!.region }, region);
  assert.equal(h.store.getBundle().meta.schemaVersion, 143);
  // Without a box nothing changes: no region on the receipt, and no new boundary.
  const plain = await harness(), whole = await plain.retrieval.call(plain.lease.token, "sample_video", { source: plain.take, range: { startSec: 0, endSec: 1 }, count: 1 });
  assert.equal(whole.receipt.media!.region, undefined); assert.ok(plain.store.getBundle().meta.schemaVersion < 140);
  await assert.rejects(h.retrieval.call(h.lease.token, "sample_video", { source: h.take, range: { startSec: 0, endSec: 1 }, region: { x: .9, y: .5, width: .2, height: .15 } }), /sample_video/);
});

test("loudness_profile reads a finished export through leased MCP, records the numeric evidence, and refuses ambiguous tracks", async () => {
  const h = await harness({ songStreams: [songInventory.streams[0]!, { ...songInventory.streams[0]!, index: 1 }] });
  await cutAndExport(h, "ex_loudness");
  const server = new WorldQueryServer(() => h.store); await server.start(); closeOnCleanup(() => server.stop());
  let served = ""; server.attachLease(h.lease.token, { retrieval: h.retrieval, onReceipt: receipt => { served = receipt.tool; } });
  const rpc = async (method: string, params?: unknown) => (await fetch(server.leasedUrl(h.lease.token)!, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  const listed = await rpc("tools/list") as { result: { tools: Array<{ name: string }> } };
  assert.ok(listed.result.tools.some(tool => tool.name === "loudness_profile"));
  const range = { startSec: 3, endSec: 3.5 };
  const answer = await rpc("tools/call", { name: "loudness_profile", arguments: { source: { kind: "export", exportId: "ex_loudness" }, range } });
  assert.equal(served, "loudness-profile");
  assert.match(JSON.stringify(answer), /momentaryLufs/);
  const receipt = (await h.loaded())!.mediaReceipts!.find(row => row.tool === "loudness-profile")!;
  assert.equal(receipt.media!.coverage, "measured-loudness"); assert.deepEqual(receipt.media!.range, range);
  assert.deepEqual(receipt.media!.loudness!.rows.map(row => row.atSec), [3, 3.25]);
  assert.equal(h.store.getBundle().meta.schemaVersion, 181);
  await assert.rejects(h.retrieval.call(h.lease.token, "loudness_profile", { source: h.song, range }), /ambiguous/);
  const selected = await h.retrieval.call(h.lease.token, "loudness_profile", { source: h.song, range, streamIndex: 1 });
  assert.equal(selected.receipt.media!.loudness!.streamIndex, 1);
  await assert.rejects(h.retrieval.call(h.lease.token, "loudness_profile", { source: h.song, range: { startSec: 0, endSec: 61 } }), /bounded/);
});

test("music_join reaches the leased tool, compares only its three windows, and records the continuation and candidate", async () => {
  const h = await harness(), server = new WorldQueryServer(() => h.store); await server.start(); closeOnCleanup(() => server.stop());
  let served = ""; server.attachLease(h.lease.token, { retrieval: h.retrieval, onReceipt: receipt => { served = receipt.tool; } });
  const rpc = async (method: string, params?: unknown) => (await fetch(server.leasedUrl(h.lease.token)!, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  const list = await rpc("tools/list") as { result: { tools: Array<{ name: string }> } };
  assert.ok(list.result.tools.some(tool => tool.name === "music_join"));
  await rpc("tools/call", { name: "music_join", arguments: { source: h.groove, fromSec: 2, toSec: 20 } });
  assert.equal(served, "music-join");
  const receipt = (await h.loaded())!.mediaReceipts!.find(row => row.tool === "music-join")!;
  assert.deepEqual(receipt.media!.musicJoin, { streamIndex: 0, fromSec: 2, toSec: 20, beforeLufs: -18,
    continuation: { chromaSimilarity: 1, afterLufs: -18, loudnessStepLu: 0 }, candidate: { chromaSimilarity: 0, afterLufs: -12, loudnessStepLu: 6 } });
  assert.equal(h.store.getBundle().meta.schemaVersion, 183);
  await assert.rejects(h.retrieval.call(h.lease.token, "music_join", { source: h.groove, fromSec: 2, toSec: 2 }), /later/);
  await assert.rejects(h.retrieval.call(h.lease.token, "music_join", { source: h.groove, fromSec: .25, toSec: 2 }), /fromSec/);
  await assert.rejects(h.retrieval.call(h.lease.token, "music_join", { source: h.groove, fromSec: 2, toSec: 29.75 }), /half a second/);
  assert.deepEqual(h.calls.filter(call => call.what === "music window").map(call => call.startSec), [1.5, 2, 20]);
});

test("the shared leased MCP catalogue lists measure_sync and serves it", async () => {
  const h = await harness(), server = new WorldQueryServer(() => h.store); await server.start(); closeOnCleanup(() => server.stop());
  let served = ""; server.attachLease(h.lease.token, { retrieval: h.retrieval, onReceipt: receipt => { served = receipt.tool; } });
  const rpc = async (method: string, params?: unknown) => (await fetch(server.leasedUrl(h.lease.token)!, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  const listed = await rpc("tools/list") as { result: { tools: Array<{ name: string }> } };
  for (const name of ["measure_sync", "song_map", "clip_quality", "cut_contact_sheet", "caption_sheet", "review_export"]) assert.ok(listed.result.tools.some(tool => tool.name === name), name);
  await rpc("tools/call", { name: "measure_sync", arguments: { source: h.take, range: { startSec: .5, endSec: 3.5 }, reference: { source: h.song, startSec: 2.5 } } });
  assert.equal(served, "measure-sync");
});
