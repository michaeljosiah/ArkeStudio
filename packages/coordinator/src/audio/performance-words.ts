import { readFile } from "node:fs/promises";
import {
  AcousticWordsSchema, performanceLineKey, performanceWords, PerformanceWordCheckSchema, sameVoiceAssignment, spokenWords, validateAcousticWords,
  type AcousticWords, type ClientMessage, type PerformanceWordCheck,
} from "@arke-studio/contracts";
import { sha256 } from "../world/text-files.js";
import type { WorldStore } from "../world/store.js";
import { readAudioBytes } from "./media-tools.js";
import { currentPerformanceTarget, performanceTarget, readPerformance } from "./performances.js";
import { audioWorldPath } from "./storage.js";
import { compareAudioTranscript, transcribeReading, type AudioTranscriber } from "./transcript-comparison.js";

type Request = Extract<ClientMessage, { kind: "check-performance-words" }>;
type LocalSpeech = AudioTranscriber & { transcribeWords?: (wav: Uint8Array, signal: AbortSignal) => Promise<AcousticWords> };

/** SPEC-069 R-65. Inference is local and outside the write gate. The director
 * may explain a particular difference but cannot supply a transcript. */
export async function checkPerformanceWords(store: WorldStore, request: Request, transcriber?: LocalSpeech) {
  if (store.worldId !== request.worldId) throw new Error("Open the recording’s world first.");
  const { productionId, performanceId, expectedHash, expectedTextHash, exception, measureTiming, alternateFor } = request;
  if (alternateFor !== undefined && (measureTiming || exception || alternateFor === performanceId)) {
    throw new Error("Only check the words of another reading here.");
  }
  if (measureTiming && exception) throw new Error("Measure only a reading that matches the script.");
  const root = `productions/${productionId}`;
  const inspect = async () => {
    const read = await readPerformance(store, productionId, performanceId);
    const production = store.getBundle().productions.find(item => item.meta.id === productionId);
    const selected = production?.performanceReview.selections[performanceLineKey(read.target)]?.performanceId ?? null;
    if (!production || read.provenance.outputHash !== expectedHash || read.target.authoredTextHash !== expectedTextHash ||
      selected !== (alternateFor === undefined ? performanceId : alternateFor) ||
      (alternateFor !== undefined && production.performanceReview.reviews.findLast(item => item.performanceId === performanceId)?.decision === "reject") ||
      !currentPerformanceTarget(store, read.target)) throw new Error("The recording or line changed. Review the current reading.");
    const bytes = await readAudioBytes(await audioWorldPath(store.dir, `${root}/performances/${read.id}/${read.file}`), store.closingSignal);
    if (sha256(bytes) !== expectedHash) throw new Error("The recording changed on disk. Restore it before checking words.");
    const { text, sheet } = performanceTarget(store, read.target);
    if (alternateFor !== undefined && read.kind !== "scratch" && !sameVoiceAssignment(sheet.voice, read.voiceAssignment)) {
      throw new Error("This performance uses an earlier voice assignment.");
    }
    const history = production.performanceWordChecks ?? [];
    return { read, bytes, text, history, words: performanceWords(read, text, history) };
  };
  const initial = await inspect();
  let observedText: string | undefined;
  let speech: PerformanceWordCheck["speech"];
  if (measureTiming && !initial.history.some(item => item.requestId === request.requestId)) {
    if (initial.words.status !== "match" || initial.words.speech || !initial.read.file.endsWith(".wav")) {
      throw new Error("Choose an unmeasured WAV reading that matches the script.");
    }
    if (!transcriber?.transcribeWords) throw new Error("Start local word timing and try again.");
    const measured = AcousticWordsSchema.safeParse(await transcriber.transcribeWords(initial.bytes, store.closingSignal));
    const duration = initial.read.provenance.outputTechnical.durationSec;
    if (!measured.success || !duration || Math.abs(measured.data.seconds - duration) > .025 ||
      spokenWords(initial.text).join(" ") !== spokenWords(measured.data.text).join(" ")) {
      throw new Error("Local timing could not match this reading. The word check is unchanged.");
    }
    const aligned = validateAcousticWords(initial.text, measured.data);
    if (!aligned.ok || aligned.words.at(-1)!.endSec > duration) {
      throw new Error("Local timing could not place every word confidently. The word check is unchanged.");
    }
    const endSec = aligned.words.at(-1)!.endSec;
    speech = { startSec: aligned.words[0]!.startSec, endSec, engine: measured.data.engine };
    // A compound may align as one acoustic unit but several script words.
    // Keep its outer bounds without assigning the parts guessed starts.
    const tokens = spokenWords(initial.text);
    if (tokens.length > 1 && tokens.length === aligned.words.length && aligned.words.every((word, i, all) =>
      spokenWords(word.text).join(" ") === tokens[i] && word.startSec < endSec &&
      (i === 0 || word.startSec > all[i - 1]!.startSec))) {
      speech.wordStartsSec = aligned.words.map(word => word.startSec);
    }
  } else if (!measureTiming && !exception && initial.words.status === "unchecked") {
    if (!transcriber) throw new Error("Start local speech recognition and check again.");
    try {
      const signal = store.closingSignal;
      observedText = initial.read.file.endsWith(".mp3")
        ? await transcriber.transcribe(initial.bytes, "audio/mpeg", signal)
        : await transcribeReading(initial.bytes, initial.text, bytes => transcriber.transcribe(bytes, "audio/wav", signal), signal);
    } catch { throw new Error("Local speech recognition failed. Check the voice service and try again."); }
    if (typeof observedText !== "string" || observedText.length > 100_000) throw new Error("Local speech recognition returned an unusable transcript.");
  }
  await store.gateOp(async () => {
    const { history, words, text } = await inspect();
    const prior = history.find(item => item.requestId === request.requestId);
    if (prior) {
      if (prior.performanceId !== performanceId || prior.comparison.audioHash !== expectedHash ||
        prior.comparison.targetTextHash !== expectedTextHash || prior.reason !== exception?.reason ||
        !!prior.speech !== !!measureTiming ||
        (exception && sha256(prior.comparison.observedText) !== exception.expectedTranscriptHash)) {
        throw new Error("This word check ID was already used.");
      }
      return;
    }
    if (exception && (words.status !== "mismatch" || sha256(words.comparison.observedText) !== exception.expectedTranscriptHash)) {
      throw new Error("Review the current word differences before making an exception.");
    }
    if (measureTiming && (words.status !== "match" || words.speech || !speech)) {
      throw new Error("The word check changed. Review the current reading.");
    }
    if (!measureTiming && !exception && (words.status !== "unchecked" || !transcriber || observedText === undefined)) {
      throw new Error("Words already checked. Review the current result.");
    }
    const comparison = words.status === "mismatch" || words.status === "match" ? words.comparison : compareAudioTranscript({
      audioHash: expectedHash, authoredText: text, transcriber: transcriber!, observedText,
    });
    const record = PerformanceWordCheckSchema.parse({ requestId: request.requestId, ts: store.now(), performanceId,
      comparison, ...(speech ? { speech } : {}), ...(exception ? { reason: exception.reason } : {}) });
    const path = `${root}/performance-words.jsonl`;
    const raw = await readFile(await audioWorldPath(store.dir, path, true), "utf8").catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    const saved = raw?.split("\n").filter(Boolean).map(line => PerformanceWordCheckSchema.parse(JSON.parse(line))) ?? [];
    if ((raw !== null && !raw.endsWith("\n")) || JSON.stringify(saved) !== JSON.stringify(history)) {
      throw new Error("Reload the changed word checks before reviewing.");
    }
    await store.commitUnserialised({ kind: "check-performance-words", source: "user", requestId: request.requestId, files: [
      { path, action: raw === null ? "create" : "replace", baseHash: raw === null ? null : sha256(raw),
        content: (raw ?? "") + JSON.stringify(record) + "\n" },
    ] });
  });
}
