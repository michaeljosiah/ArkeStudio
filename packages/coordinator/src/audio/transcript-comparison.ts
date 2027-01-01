import { AudioTranscriptComparisonSchema, FullSha256Schema, spokenWords, type AudioTranscriptComparison } from "@arke-studio/contracts";
import { audioHash } from "./qc.js";
import { readFile, stat } from "node:fs/promises";
import type { WorldStore } from "../world/store.js";
import { atomicWriteFile } from "../world/atomic.js";
import { audioWorldPath } from "./storage.js";
import { readSpeechWav, sliceSpeech, soundSpans, speechSeconds, speechWavMediaInfo, writeSpeechWav } from "./speech-wav.js";

export const AUDIO_TEXT_NORMALIZATION_VERSION = 1;
export interface AudioTranscriberIdentity { id: string; version: string }
export interface AudioTranscriber extends AudioTranscriberIdentity {
  transcribe: (bytes: Uint8Array, contentType: string, signal?: AbortSignal) => Promise<string>;
}
/** NFKC + whitespace only: punctuation/case differences remain reviewable, never rewritten. */
const normalize = (text: string) => text.normalize("NFKC").trim().replace(/\s+/gu, " ");
export function transcriptCacheKey(audio: string, text: string, transcriber: { id: string; version: string }): string {
  const target = audioHash(Buffer.from(text));
  const engine = audioHash(Buffer.from(JSON.stringify(transcriber))).slice(7);
  return `${FullSha256Schema.parse(audio).slice(7)}/${target.slice(7)}-${engine}-n${AUDIO_TEXT_NORMALIZATION_VERSION}.json`;
}
export function compareAudioTranscript(input: { audioHash: string; authoredText: string;
  observedText?: string; transcriber: { id: string; version: string }; unavailableReason?: "stt-not-configured" | "stt-failed" }): AudioTranscriptComparison {
  const base = { audioHash: FullSha256Schema.parse(input.audioHash), targetTextHash: audioHash(Buffer.from(input.authoredText)) };
  if (!input.authoredText.trim() || input.observedText === undefined) {
    return AudioTranscriptComparisonSchema.parse({ status: "unavailable", ...base,
      reason: !input.authoredText.trim() ? "no-authored-text" : input.unavailableReason ?? "stt-not-configured" });
  }
  const authored = normalize(input.authoredText), observed = normalize(input.observedText);
  // A bounded word LCS supplies deterministic spans without inventing acoustic timestamps.
  const a = authored ? authored.split(" ") : [], b = observed ? observed.split(" ") : [];
  if (a.length > 2000 || b.length > 2000) throw new Error("audio-text-too-large");
  const width = b.length + 1, dp = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    dp[i * width + j] = a[i] === b[j] ? 1 + dp[(i + 1) * width + j + 1]! :
      Math.max(dp[(i + 1) * width + j]!, dp[i * width + j + 1]!);
  }
  const differences: Array<{ kind: "inserted" | "omitted" | "changed"; authored: string; observed: string }> = [];
  let i = 0, j = 0, removed: string[] = [], added: string[] = [];
  const flush = () => {
    if (removed.length || added.length) differences.push({ kind: removed.length ? added.length ? "changed" : "omitted" : "inserted",
      authored: removed.join(" "), observed: added.join(" ") });
    removed = []; added = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); i++; j++; }
    else if (j < b.length && (i === a.length || dp[i * width + j + 1]! > dp[(i + 1) * width + j]!)) added.push(b[j++]!);
    else removed.push(a[i++]!);
  }
  flush();
  return AudioTranscriptComparisonSchema.parse({ status: "compared", ...base, transcriber: { id: input.transcriber.id, version: input.transcriber.version,
    normalizationVersion: AUDIO_TEXT_NORMALIZATION_VERSION }, observedText: input.observedText,
    result: authored === observed ? "exact" : "mismatch", differences, boundaryAlignment: "unavailable" });
}

/** SPEC-069 R-65. Local recognition can collapse a repeated line into one.
 * Check one internal pause and use the two actual transcripts only when
 * each side independently contains the complete line and nothing else. */
export async function transcribeReading(bytes: Uint8Array, text: string,
  transcribe: (audio: Uint8Array) => Promise<string>, signal: AbortSignal): Promise<string> {
  const checked = (result: string) => {
    signal.throwIfAborted();
    if (typeof result !== "string" || result.length > 100_000 || normalize(result).split(" ").length > 2000) {
      throw new Error("audio-text-too-large");
    }
    return result;
  };
  signal.throwIfAborted();
  const whole = checked(await transcribe(bytes));
  if (spokenWords(whole).join(" ") !== spokenWords(text).join(" ")) return whole;
  const repeated = await repeatedSpeech(bytes, whole, value => value, async part => checked(await transcribe(part)));
  return repeated ? checked(repeated.join(" ")) : whole;
}

/** Check one pause. The first part must reproduce the whole transcript.
 * The second must repeat it or the complete last line of a measured exchange. */
export async function repeatedSpeech<T>(bytes: Uint8Array, whole: T, text: (part: T) => string,
  read: (wav: Uint8Array, startSec: number, durationSec: number) => Promise<T>,
  exchange?: { lines: string[]; endSec: number }): Promise<[T, T] | undefined> {
  const expected = spokenWords(text(whole)).join(" ");
  if (!expected || !speechWavMediaInfo(bytes)) return;
  const pcm = readSpeechWav(bytes), spans = soundSpans(pcm);
  const ending = exchange && exchange.lines.length > 1 && spokenWords(exchange.lines.join(" ")).join(" ") === expected
    ? exchange : undefined;
  let longest = 0, split = 0, reply = "";
  for (let i = 1; i < spans.length; i++) {
    const end = spans[i - 1]!.end, gap = spans[i]!.start - end;
    // The longest pause can be between the question and reply, leaving
    // two copies of the reply together. Isolate sound after the last word.
    if (ending && end + gap / 2 >= ending.endSec) {
      split = end + gap / 2;
      reply = spokenWords(ending.lines.at(-1)!).join(" ");
      break;
    }
    if (gap > longest) { longest = gap; split = end + gap / 2; }
  }
  if (!split) return;
  const left = sliceSpeech(pcm, 0, split);
  const first = await read(writeSpeechWav(left), 0, speechSeconds(left));
  if (spokenWords(text(first)).join(" ") !== expected) return;
  const right = sliceSpeech(pcm, split, speechSeconds(pcm));
  const second = await read(writeSpeechWav(right), speechSeconds(left), speechSeconds(right));
  const heard = spokenWords(text(second)).join(" ");
  if (heard === expected || (reply && heard === reply)) return [first, second];
}

/** Reading a cache never invokes recognition. Unavailable entries remain evidence, not hits
 * that prevent an explicit retry. Old or malformed entries simply remain unchecked. */
export async function readAudioTranscriptCache(store: WorldStore, input: {
  expectedHash: string; authoredText: string; transcriber: AudioTranscriberIdentity;
}): Promise<AudioTranscriptComparison | null> {
  const key = transcriptCacheKey(input.expectedHash, input.authoredText, input.transcriber);
  const path = await audioWorldPath(store.dir, `.cache/audio-transcripts/${key}`).catch(() => null);
  if (path === null) return null;
  const size = (await stat(path).catch(() => null))?.size;
  if (size === undefined || size > 256_000) return null;
  const cached = await readFile(path, "utf8").then(text => text.length > 256_000 ? null : AudioTranscriptComparisonSchema.parse(JSON.parse(text))).catch(() => null);
  if (cached?.audioHash !== input.expectedHash || cached.targetTextHash !== audioHash(Buffer.from(input.authoredText))) return null;
  if (cached.status === "compared" && (cached.transcriber.id !== input.transcriber.id || cached.transcriber.version !== input.transcriber.version ||
    cached.transcriber.normalizationVersion !== AUDIO_TEXT_NORMALIZATION_VERSION)) return null;
  return cached;
}

/** The existing local VoiceService.transcribe supplies this seam. Inference runs outside the
 * world gate; only the checked result is written under ownership, after caller freshness. */
export async function cachedAudioTranscript(store: WorldStore, input: {
  bytes: Uint8Array; expectedHash: string; authoredText: string;
  transcriber: AudioTranscriber | null;
  signal?: AbortSignal;
  beforeWrite?: () => Promise<void>;
}): Promise<AudioTranscriptComparison> {
  const signal = input.signal ? AbortSignal.any([input.signal, store.closingSignal]) : store.closingSignal;
  signal.throwIfAborted();
  if (audioHash(input.bytes) !== input.expectedHash) throw new Error("audio-source-changed");
  const transcriber = input.transcriber ?? { id: "not-configured", version: "1" };
  if (!input.transcriber || !input.authoredText.trim()) return compareAudioTranscript({ audioHash: input.expectedHash,
    authoredText: input.authoredText, transcriber });
  const cached = await readAudioTranscriptCache(store, { ...input, transcriber });
  if (cached?.status === "compared") { signal.throwIfAborted(); await input.beforeWrite?.(); return cached; }
  let comparison: AudioTranscriptComparison;
  try {
    const observedText = await input.transcriber.transcribe(input.bytes, "audio/wav", signal);
    signal.throwIfAborted();
    if (typeof observedText !== "string" || observedText.length > 100_000) throw new Error("audio-text-too-large");
    comparison = compareAudioTranscript({ audioHash: input.expectedHash, authoredText: input.authoredText, transcriber, observedText });
  } catch {
    signal.throwIfAborted();
    comparison = compareAudioTranscript({ audioHash: input.expectedHash, authoredText: input.authoredText, transcriber, unavailableReason: "stt-failed" });
  }
  await store.derivedWrite(async () => {
    signal.throwIfAborted();
    await input.beforeWrite?.();
    signal.throwIfAborted();
    const key = transcriptCacheKey(input.expectedHash, input.authoredText, transcriber);
    const path = await audioWorldPath(store.dir, `.cache/audio-transcripts/${key}`, true);
    await atomicWriteFile(path, JSON.stringify(comparison));
  });
  return comparison;
}
