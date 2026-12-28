import { readFile } from "node:fs/promises";
import { performanceLineKey, performanceWords, PerformanceWordCheckSchema, type ClientMessage } from "@arke-studio/contracts";
import { sha256 } from "../world/text-files.js";
import type { WorldStore } from "../world/store.js";
import { readAudioBytes } from "./media-tools.js";
import { currentPerformanceTarget, performanceTarget, readPerformance } from "./performances.js";
import { audioWorldPath } from "./storage.js";
import { compareAudioTranscript, type AudioTranscriber } from "./transcript-comparison.js";

type Request = Extract<ClientMessage, { kind: "check-performance-words" }>;

/** SPEC-069 R-65. Inference is local and outside the write gate. The director
 * may explain a particular difference but cannot supply a transcript. */
export async function checkPerformanceWords(store: WorldStore, request: Request, transcriber?: AudioTranscriber) {
  if (store.worldId !== request.worldId) throw new Error("Open the recording’s world first.");
  const { productionId, performanceId, expectedHash, expectedTextHash, exception } = request;
  const root = `productions/${productionId}`;
  const inspect = async () => {
    const read = await readPerformance(store, productionId, performanceId);
    const production = store.getBundle().productions.find(item => item.meta.id === productionId);
    if (!production || read.provenance.outputHash !== expectedHash || read.target.authoredTextHash !== expectedTextHash ||
      production.performanceReview.selections[performanceLineKey(read.target)]?.performanceId !== performanceId ||
      !currentPerformanceTarget(store, read.target)) throw new Error("The recording or line changed. Review the current reading.");
    const bytes = await readAudioBytes(await audioWorldPath(store.dir, `${root}/performances/${read.id}/${read.file}`), store.closingSignal);
    if (sha256(bytes) !== expectedHash) throw new Error("The recording changed on disk. Restore it before checking words.");
    const { text } = performanceTarget(store, read.target);
    const history = production.performanceWordChecks ?? [];
    return { read, bytes, text, history, words: performanceWords(read, text, history) };
  };
  const initial = await inspect();
  let observedText: string | undefined;
  if (!exception && initial.words.status === "unchecked") {
    if (!transcriber) throw new Error("Start local speech recognition and check again.");
    try {
      observedText = await transcriber.transcribe(initial.bytes, initial.read.file.endsWith(".mp3") ? "audio/mpeg" : "audio/wav", store.closingSignal);
    } catch { throw new Error("Local speech recognition failed. Check the voice service and try again."); }
    if (typeof observedText !== "string" || observedText.length > 100_000) throw new Error("Local speech recognition returned an unusable transcript.");
  }
  await store.gateOp(async () => {
    const { history, words, text } = await inspect();
    const prior = history.find(item => item.requestId === request.requestId);
    if (prior) {
      if (prior.performanceId !== performanceId || prior.comparison.audioHash !== expectedHash ||
        prior.comparison.targetTextHash !== expectedTextHash || prior.reason !== exception?.reason ||
        (exception && sha256(prior.comparison.observedText) !== exception.expectedTranscriptHash)) {
        throw new Error("This word check ID was already used.");
      }
      return;
    }
    if (exception && (words.status !== "mismatch" || sha256(words.comparison.observedText) !== exception.expectedTranscriptHash)) {
      throw new Error("Review the current word differences before making an exception.");
    }
    if (!exception && (words.status !== "unchecked" || !transcriber || observedText === undefined)) {
      throw new Error("Words already checked. Review the current result.");
    }
    const comparison = words.status === "mismatch" ? words.comparison : compareAudioTranscript({
      audioHash: expectedHash, authoredText: text, transcriber: transcriber!, observedText,
    });
    const record = PerformanceWordCheckSchema.parse({ requestId: request.requestId, ts: store.now(), performanceId,
      comparison, ...(exception ? { reason: exception.reason } : {}) });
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
