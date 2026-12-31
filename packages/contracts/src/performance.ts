import { CadencePlanSchema, CadenceMappingSchema } from "./cadence.js";
import { z } from "zod";
import { prefixedIdSchema, SlugSchema, SceneIdSchema, ShotIdSchema, IsoDateTimeSchema, JobIdSchema } from "./ids.js";
import { AudioAssetProvenanceSchema, AudioTranscriptComparisonSchema, AudioAttestationSchema, FullSha256Schema } from "./audio.js";
import { TakeCostSchema } from "./take.js";
import { VoiceAssignmentSchema } from "./world.js";
import { VoiceAudioFormatSchema } from "./voice.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";

export const MAX_PERFORMANCE_RECORDING_BYTES = 128 * 1024 * 1024;
export const PERFORMANCE_AUDIO_FILES = [
  { extension: "wav", contentType: "audio/wav" },
  { extension: "mp3", contentType: "audio/mpeg" },
  { extension: "m4a", contentType: "audio/mp4" },
] as const;

/** Only fixed suffixes cross into the spool and the world. The native probe checks the audio itself. */
export function performanceRecordingExtension(contentType: string) {
  const type = contentType.toLowerCase();
  if (type === "audio/webm" || type === "audio/webm;codecs=opus") return "webm";
  return PERFORMANCE_AUDIO_FILES.find(item => item.contentType === type)?.extension;
}

export const PerformanceIdSchema = prefixedIdSchema("pf");
export const PerformanceTargetSchema = z.object({
  productionId: SlugSchema, sceneId: SceneIdSchema, sceneVersion: z.number().int().positive(), shotId: ShotIdSchema,
  speakerSheetId: SlugSchema, blockId: z.string().min(1).optional(), authoredTextHash: FullSha256Schema,
}).strict();
export const PerformanceRecordBaseSchema = z.object({
  id: PerformanceIdSchema, target: PerformanceTargetSchema,
  file: z.string().regex(/^sha256-[a-f0-9]{64}\.(wav|mp3)$/), provenance: AudioAssetProvenanceSchema,
  createdAt: IsoDateTimeSchema,
  captureAcknowledgement: z.object({ basis: z.enum(["self", "authorized", "licensed"]), statementVersion: z.literal(1), at: IsoDateTimeSchema }).strict().optional(),
  transcript: AudioTranscriptComparisonSchema.optional(), wordingConfirmedAt: IsoDateTimeSchema.optional(),
  // Said once, at Keep (SPEC-044 R-14): what a dispatch needs attested about this audio, and the
  // permission to send it, so no surface asks again per dispatch.
  attestations: z.array(AudioAttestationSchema).optional(),
  cloudBasis: z.enum(["self", "authorized", "licensed"]).optional(),
}).strict();
export const ScratchPerformanceSchema = PerformanceRecordBaseSchema.extend({ captureAcknowledgement: PerformanceRecordBaseSchema.shape.captureAcknowledgement.unwrap(), kind: z.literal("scratch"), recordedAt: IsoDateTimeSchema }).strict();
export const SpeechToSpeechPerformanceSchema = PerformanceRecordBaseSchema.extend({
  captureAcknowledgement: PerformanceRecordBaseSchema.shape.captureAcknowledgement.unwrap(),
  kind: z.literal("speech-to-speech"), sourcePerformanceId: PerformanceIdSchema, sourcePerformanceHash: FullSha256Schema,
  jobId: JobIdSchema, voiceAssignment: VoiceAssignmentSchema,
  conversion: z.object({ provider: z.literal("elevenlabs"), model: z.string().min(1),
    retention: z.enum(["provider-history", "zero-retention"]), preservesTiming: z.boolean(), preservesProsody: z.boolean() }).strict(),
  cost: TakeCostSchema,
}).strict();
export const GeneratedTtsPerformanceSchema = PerformanceRecordBaseSchema.omit({ captureAcknowledgement: true }).extend({
  kind: z.literal("generated-tts"), operationId: z.string().uuid(), authoredText: z.string().min(1), voiceAssignment: VoiceAssignmentSchema,
  cadencePlan: CadencePlanSchema, cadencePlanHash: FullSha256Schema, mapping: CadenceMappingSchema,
  cost: TakeCostSchema, jobId: JobIdSchema.optional(),
}).strict();
export const PerformanceRecordSchema = z.discriminatedUnion("kind", [ScratchPerformanceSchema, SpeechToSpeechPerformanceSchema, GeneratedTtsPerformanceSchema]);
export type PerformanceRecord = z.infer<typeof PerformanceRecordSchema>;
export type PerformanceTarget = z.infer<typeof PerformanceTargetSchema>;

export const PerformanceConversionInputSchema = z.object({
  sourcePerformanceId: PerformanceIdSchema, sourceHash: FullSha256Schema, outputPerformanceId: PerformanceIdSchema,
  target: PerformanceTargetSchema, voiceAssignment: VoiceAssignmentSchema,
  acknowledgementId: z.string().min(1), warningCodes: z.array(z.string()), attestations: z.array(AudioAttestationSchema),
  wordingConfirmedAt: IsoDateTimeSchema, retention: z.enum(["provider-history", "zero-retention"]),
  /** Said at the request (SPEC-044 R-14) and carried to the record; optional because queued jobs predate it. */
  cloudBasis: z.enum(["self", "authorized", "licensed"]).optional(),
}).strict();

/** Stable script blocks win when coverage exists. Multiple lines require an explicit block choice. */
export function resolvePerformanceLine(scene: SceneRecord, shotId: string, blockId?: string):
  { ok: true; text: string; speakerSheetId: string; blockId?: string } | { ok: false; reason: string } {
  const shot = orderedShots(scene).find(s => s.id === shotId);
  if (!shot) return { ok: false, reason: "This shot is no longer in the scene." };
  if (shot.covers?.length) {
    const blocks = shot.covers.map(c => scene.script?.blocks.find(b => b.id === c.blockId));
    if (blocks.some(b => !b)) return { ok: false, reason: "Repair this shot's missing script coverage first." };
    const dialogue = blocks.filter(b => b?.kind === "dialogue" && (blockId === undefined || b.id === blockId));
    const line = dialogue[0];
    if (dialogue.length !== 1 || !line?.speaker) return { ok: false, reason: "Choose one covered dialogue block with a named speaker." };
    return { ok: true, text: line.text, speakerSheetId: line.speaker, blockId: line.id };
  }
  if (blockId !== undefined || !["dialogue", "vo"].includes(shot.audio?.kind ?? "") || !shot.audio?.speaker || !shot.audio.line?.trim()) {
    return { ok: false, reason: "This shot needs one authored spoken line and a named character." };
  }
  return { ok: true, text: shot.audio.line, speakerSheetId: shot.audio.speaker };
}

export const PerformancePurgeSchema = z.object({
  performanceId: PerformanceIdSchema, purgedAt: IsoDateTimeSchema,
  reason: z.enum(["user-request", "capture-discarded"]),
}).strict();

export function performanceLineKey(target: Pick<PerformanceTarget, "sceneId" | "shotId" | "blockId">): string {
  return `${target.sceneId}/${target.shotId}/${target.blockId ?? "legacy"}`;
}
export const PerformanceReviewDecisionSchema = z.object({
  requestId: z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/), ts: IsoDateTimeSchema,
  performanceId: PerformanceIdSchema, target: PerformanceTargetSchema,
  decision: z.enum(["accept", "reject"]), by: z.literal("user"), note: z.string().max(1000).optional(),
}).strict();
export const PerformanceSelectionSchema = z.object({
  performanceId: PerformanceIdSchema.nullable(), target: PerformanceTargetSchema,
  selectedAt: IsoDateTimeSchema, selectedBy: z.literal("user"),
}).strict();
export const PerformanceSelectionsSchema = z.record(z.string().min(1).max(300), PerformanceSelectionSchema);
export const PerformanceReviewStateSchema = z.object({
  reviews: z.array(PerformanceReviewDecisionSchema), selections: PerformanceSelectionsSchema,
  reviewHash: z.string().nullable(), selectionHash: z.string().nullable(),
}).strict();
export function emptyPerformanceReviewState(): z.infer<typeof PerformanceReviewStateSchema> {
  return { reviews: [], selections: {}, reviewHash: null, selectionHash: null };
}
export type PerformanceReviewState = z.infer<typeof PerformanceReviewStateSchema>;

/** SPEC-069 R-10. Several camera angles can cover one spoken occurrence. */
export function readingSelectionConflict(scene: SceneRecord, target: PerformanceTarget, selections: PerformanceReviewState["selections"]) {
  if (!target.blockId) return;
  const other = orderedShots(scene).find(shot => shot.id !== target.shotId &&
    shot.covers?.some(cover => cover.blockId === target.blockId) &&
    selections[performanceLineKey({ ...target, shotId: shot.id })]?.performanceId);
  if (other) return `Shot ${other.number} already has a reading for this line. Choose another reading on that shot or clear its selection first.`;
}

export const PerformanceGenerationQuoteSchema = z.object({
  operationId: z.string().uuid(), target: PerformanceTargetSchema, authoredText: z.string().min(1),
  voiceAssignment: VoiceAssignmentSchema, cadencePlan: CadencePlanSchema, cadencePlanHash: FullSha256Schema,
  mapping: CadenceMappingSchema, modelHash: FullSha256Schema, estimatedMicroUsd: z.number().int().nonnegative(),
  local: z.boolean(), createdAt: IsoDateTimeSchema,
  // The container the row delivers (issue 1149): the hosted readers answer WAV where ElevenLabs
  // answered MP3, and the landing name and the kept file follow the row. MP3 for a quote written
  // before this was recorded — every such quote was ElevenLabs' or a local one.
  audioFormat: VoiceAudioFormatSchema.default("mp3"),
  /** The cloned voice's language (ISO 639-1), when the voice is one: it decides the R-23 tag and rides the job. */
  language: z.string().optional(),
}).strict();
export type PerformanceGenerationQuote = z.infer<typeof PerformanceGenerationQuoteSchema>;
