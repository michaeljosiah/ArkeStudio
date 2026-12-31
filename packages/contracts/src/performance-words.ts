import { z } from "zod";
import { AudioTranscriptComparisonSchema } from "./audio.js";
import { AcousticWordsSchema, MEASURED_WORD_TIMING_ENGINE } from "./audiobook-word-timing.js";
import { IsoDateTimeSchema, UlidSchema } from "./ids.js";
import { PerformanceIdSchema, type PerformanceRecord } from "./performance.js";
import { sha256Hex } from "./sha256.js";
import { matchedHeard, spokenWords } from "./spoken-words.js";

// A later local check or a director's exception leaves the original recording,
// its original transcript and the choice on the Cut untouched.
export const PerformanceWordCheckSchema = z.object({
  requestId: UlidSchema, ts: IsoDateTimeSchema, performanceId: PerformanceIdSchema,
  comparison: AudioTranscriptComparisonSchema.refine(value => value.status === "compared"),
  speech: z.object({
    startSec: z.number().finite().nonnegative(), endSec: z.number().finite().positive(),
    wordStartsSec: z.array(z.number().finite().nonnegative()).min(2).max(1024).optional(),
    engine: AcousticWordsSchema.shape.engine,
  }).strict().refine(span => span.endSec > span.startSec && span.engine.id === MEASURED_WORD_TIMING_ENGINE &&
    (!span.wordStartsSec || span.wordStartsSec.every((start, i, all) =>
      start < span.endSec && (i === 0 ? start === span.startSec : start > all[i - 1]!)))).optional(),
  reason: z.string().trim().min(1).max(1000).optional(),
}).strict().refine(item => !item.reason || !item.speech);
export type PerformanceWordCheck = z.infer<typeof PerformanceWordCheckSchema>;

export function wordDifferences(words: { missing: string[]; extra: string[] }): string {
  return [words.missing.length && `Missing “${words.missing.join(" ")}”.`,
    words.extra.length && `Extra “${words.extra.join(" ")}”.`].filter(Boolean).join(" ");
}

/** SPEC-069 R-65. Use the same spelling and in-order matching as returned sound.
 * Never infer word times from a plain transcript. */
export function performanceWords(read: PerformanceRecord, text: string, history: readonly PerformanceWordCheck[] = []) {
  const audioHash = read.provenance.outputHash, targetTextHash = read.target.authoredTextHash;
  if ("sha256:" + sha256Hex(text) !== targetTextHash) return { status: "stale" as const };
  const check = history.findLast(item => item.performanceId === read.id &&
    item.comparison.audioHash === audioHash && item.comparison.targetTextHash === targetTextHash);
  const comparison = check?.comparison ?? read.transcript;
  if (comparison?.status !== "compared" || comparison.audioHash !== audioHash || comparison.targetTextHash !== targetTextHash) {
    return { status: "unchecked" as const };
  }
  const expected = spokenWords(text), observed = spokenWords(comparison.observedText);
  if (!expected.length || !observed.length || expected.length > 1024 || observed.length > 1024) {
    return { status: "unavailable" as const };
  }
  if (expected.length === observed.length && expected.every((word, i) => word === observed[i])) {
    return { status: "match" as const, comparison, speech: check?.speech };
  }
  if (check?.reason) return { status: "exception" as const, check };
  const matches = matchedHeard(expected, observed);
  const found = new Set(matches.map(pair => pair.line)), used = new Set(matches.map(pair => pair.heard));
  return { status: "mismatch" as const, comparison,
    missing: expected.filter((_, i) => !found.has(i)), extra: observed.filter((_, i) => !used.has(i)) };
}
