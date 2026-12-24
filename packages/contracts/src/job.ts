import { z } from "zod";
import { SpeechAttemptSchema, SpeechQuoteSchema, SpeechUsageSchema } from "./speech-pricing.js";
import { JobEngineIdentitySchema, RecipeIdentitySchema } from "./comfyui.js";
import { FrozenPackModelSchema } from "./extension-model.js";
import { FrozenImageProviderSchema } from "./extension-provider.js";
import { GenesisIdSchema, IsoDateTimeSchema, JobIdSchema, ShotIdSchema, SlugSchema, UlidSchema } from "./ids.js";
import { CapabilitySchema, PROVIDERS, type ProviderInfo } from "./provider.js";
import { ActualCostSourceSchema } from "./take.js";

/**
 * What a job or a ledger entry is scoped to (SPEC-031 R-55, amending SPEC-009): a world, or —
 * for the one generation that exists before any world does, the founding look preview — the
 * genesis conversation it was made in. Never a placeholder world. When the conversation
 * becomes a world at Begin, the job is re-associated; a ledger entry keeps the scope the money
 * was actually spent under, joinable to the world through its build record's genesisId.
 * Settings auditions use the explicit app:voice-previews scope (SPEC-011, design 176); they
 * remain app-owned and are never adopted by a world or a genesis conversation.
 */
export const JobScopeSchema = z.union([UlidSchema, GenesisIdSchema, z.literal("app:voice-previews")]);

/**
 * The job queue (master spec §10.1). App-level, durable, append-only at
 * `%USERPROFILE%\ArkeStudio\queue\jobs.jsonl` so the Activity screen shows everything at once.
 *
 * States: queued → submitting → running → succeeded | failed | cancelled.
 * A job found `submitting` on restart is of unknown remote state and is never blindly resent;
 * reconciliation either adopts the remote job or parks it `needs-reconciliation` for the user.
 */

export const JobStatusSchema = z.enum([
  "queued",
  "submitting",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "needs-reconciliation",
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

/** SPEC-009's retry vocabulary, retained on a job so every consumer reaches the same decision. */
export const JobFailureClassSchema = z.enum(["transient", "terminal", "provider-fault", "offline"]);
export type JobFailureClass = z.infer<typeof JobFailureClassSchema>;

export const JobTargetSchema = z
  .object({
    /** What the job produces for: "shot" | "scene-pass" | "model-sheet" | "voice-line" | "extraction" | … */
    kind: z.string().min(1),
    /** The primary target id (shot id, sheet slug, artifact id …), when there is one. */
    id: z.string().optional(),
    coversShots: z.array(ShotIdSchema).optional(),
  })
  .strict();
export type JobTarget = z.infer<typeof JobTargetSchema>;

/**
 * Reference kits assembled from a landed artifact: finalization copies the file into a take and
 * records its provenance.
 */
export const REFERENCE_FINALIZATION_TARGETS: ReadonlySet<string> = new Set([
  "main-photo-candidate",
  "establish-candidate",
  "character-sheet",
  "character-voice-sample",
  "character-look",
  "location-view-candidate",
  "prop-state-candidate",
]);

/**
 * Finalizations the queue may replay: re-running one touches no provider and spends nothing, so a
 * failed one can always be handed back to the user as a retry.
 *
 * Every kind listed here MUST be offered `retry-finalization` by `computeNeedsYou`. A failed
 * finalization is undeletable by `canDeleteJob` — deliberately, since it still owes the user an
 * outcome — so a replayable kind with no retry action strands the row in Needs You forever with
 * nothing the user can do about it. The two lists are asserted equal in the activity tests.
 */
export const REPLAYABLE_FINALIZATION_TARGETS: ReadonlySet<string> = new Set([
  "performance-conversion",
  "performance-generation",
  "table-read-cache",
  "genesis-image",
  ...REFERENCE_FINALIZATION_TARGETS,
  "voice-line",
  "voice-preview",
  /** A bench take (issue 305): media lands in the session, the log records hash/info/cost. */
  "bench-take",
]);

/**
 * Whether a job's finalization can be replayed: named targets, frame-slot landing (SPEC-036
 * §2.8), and quoted production candidates (SPEC-051 R-4). These paths rejoin durable take
 * identities after media moves; quoted passes also repair missing segments. A retry only
 * files local results and spends nothing. Legacy bare shots and passes keep their old policy.
 */
export function isReplayableFinalization(job: {
  target: { kind: string };
  params: Record<string, unknown>;
}): boolean {
  if (REPLAYABLE_FINALIZATION_TARGETS.has(job.target.kind)) return true;
  if ((job.target.kind === "shot" || job.target.kind === "scene-pass") && job.params.generationQuoteProduction === true) return true;
  return (job.target.kind === "shot" || job.target.kind === "board-sheet") && job.params["landing"] === "frame-slot";
}

export const JobFinalizationSchema = z
  .object({
    status: z.enum(["pending", "complete", "failed"]),
    error: z.string().nullable(),
    /** Operational cause retained separately from the stable user-facing recovery copy. */
    cause: z.string().min(1).optional(),
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type JobFinalization = z.infer<typeof JobFinalizationSchema>;

export const JobSchema = z
  .object({
    id: JobIdSchema,
    /** Generated before any network call; attached to the provider request where honoured (§10.1). */
    idempotencyKey: UlidSchema,
    worldId: JobScopeSchema,
    productionId: SlugSchema.optional(),
    target: JobTargetSchema,
    capability: CapabilitySchema,
    provider: z.string().min(1),
    model: z.string().min(1),
    params: z.record(z.string(), z.unknown()).default({}),
    /** Manifest-derived pre-dispatch estimate in integer micro-dollars (R-PROV-4, SPEC-008 R-14). */
    estimatedMicroUsd: z.number().int().min(0),
    speechQuote: SpeechQuoteSchema.optional(),
    speechUsage: SpeechUsageSchema.optional(),
    speechAttempts: z.array(SpeechAttemptSchema).optional(),
    /**
     * Which recipe, exactly, a local-recipe job was dispatched as (SPEC-021 §2.11, R-15).
     * Frozen at enqueue: a job that outlives an app update executes and is recorded as what it
     * was dispatched as, never as whatever the catalogue holds by the time it lands.
     */
    recipe: RecipeIdentitySchema.optional(),
    packModel: FrozenPackModelSchema.optional(),
    imageService: FrozenImageProviderSchema.optional(),
    /**
     * Which engine it was dispatched against, as source kind, opaque instance digest and (for
     * spawned engines) process epoch — job rows reach the renderer, so never a path
     * (SPEC-021 §2.11). Recovery policy reads this; an old prompt id is never polled against a
     * different engine, including a replacement process launched from the same path.
     */
    engine: JobEngineIdentitySchema.optional(),
    /** Opaque engine instance explicitly approved for a biometric voice upload. */
    voiceUploadConfirmedFor: z.string().min(1).optional(),
    status: JobStatusSchema,
    /** Transient local engine contention, never a failed attempt. */
    waitingFor: z.string().optional(),
    /**
     * What the engine is counting right now (SPEC-021 D16), or null when it counts nothing.
     *
     * Carried with its stage rather than as a bare fraction: a recipe is a graph, and one node's
     * steps are not the job's own percentage. Transient — it is whatever the last poll saw, and
     * it goes back to null the moment the job stops running.
     */
    step: z
      .object({ stage: z.string().min(1), done: z.number().int().min(0), total: z.number().int().min(1) })
      .strict()
      .nullable()
      .optional(),
    /** The provider's own job id, recorded before the state moves to running. */
    providerJobId: z.string().nullable().default(null),
    /** Inline responses cannot be recovered by polling an accepted request id. */
    providerResultKind: z.enum(["inline", "remote"]).optional(),
    /** Flushed before one submission: historical attempt folding cannot rebind its result receipt. */
    resultReceiptId: UlidSchema.optional(),
    /** Physical submission calls authorized, persisted before provider I/O (SPEC-009 R-9). */
    attempt: z.number().int().min(0).default(0),
    /** The last submit response proved that attempt was rejected, so cancellation cannot imply a charge. */
    submissionRejected: z.boolean().optional(),
    /**
     * Of `attempt`, the submissions a provider refused before anything was sent, on a condition
     * it declared would clear by itself — a local card still short of room. They are waited out
     * over a window rather than counted against the retry bound.
     */
    busyRefusals: z.number().int().min(0).optional(),
    /** Cancellation ended local work but a provider outcome/charge may remain unresolved. */
    cancellationUncertain: z.boolean().optional(),
    /** Where artifacts land, world-relative — the caller's meaning, not this spec's (§1.2). */
    landing: z
      .object({
        dir: z.string().min(1),
        /** Rename the first artifact on landing (cache-keyed previews, SPEC-011 R-10). */
        name: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    /** Files landed on success, world-relative, in artifact order. */
    landedFiles: z.array(z.string()).optional(),
    /** Domain follow-on after provider success, durable and retryable without another charge. */
    finalization: JobFinalizationSchema.optional(),
    error: z.string().nullable().default(null),
    /** The last classified failure, durable even when its handling puts the job back in a queue. */
    failureClass: JobFailureClassSchema.nullable().optional(),
    /** Exact provider-reported terminal charge, persisted across the terminal-row/ledger window. */
    providerCostMicroUsd: z.number().int().min(0).optional(),
    /** Topview reports credits. Preserve that measurement independently of the user's USD rate. */
    providerCostCreditMicros: z.number().int().nonnegative().safe().optional(),
    /**
     * The user removed this job from Activity's history. A deletion is a record like any other
     * transition — the journal stays append-only, and the fold drops the id rather than the file
     * losing lines. The ledger entry is untouched: what was spent stays spent (SPEC-008 R-15).
     */
    deletedAt: IsoDateTimeSchema.optional(),
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
  })
  .strict();
export type Job = z.infer<typeof JobSchema>;

/**
 * Whether a failed job can be asked about again (issue 3397). On 2026-11-30 a Higgsfield board was
 * accepted and charged, the queue failed it on a status word it did not know, and Higgsfield made
 * the clip with nothing in the Studio watching. A job qualifies when its provider accepted it,
 * gave it an id the provider still keeps (`answersById`), and owed its result to a later read
 * rather than handing it back inline. Asking sends nothing again, so it charges nothing again.
 */
export function canRecoverFailedJob(job: Pick<Job, "status" | "provider" | "providerJobId" | "providerResultKind">): boolean {
  return job.status === "failed" && typeof job.providerJobId === "string" && job.providerJobId.length > 0 &&
    job.providerResultKind === "remote" &&
    (PROVIDERS as Record<string, ProviderInfo | undefined>)[job.provider]?.answersById === true;
}

/** The output format frozen in a voice job, with legacy provider defaults for older journals. */
export function voiceJobFormat(job: Pick<Job, "provider" | "params">): "wav" | "mp3" | "flac" {
  const format = job.params["audioFormat"];
  if (format === "wav" || format === "mp3" || format === "flac") return format;
  return job.provider === "kokoro" ? "wav" : job.provider === "comfyui" ? "flac" : "mp3";
}

/** Rebuild the document identity frozen into a durable voice-preview job. */
export function voiceJobReadIdentity(job: Pick<Job, "params">): {
  purpose: "candidate-preview" | "sheet-section" | "sheet-page" | "bible-section" | "prose" | "audiobook";
  sheetId?: string;
} {
  const rawPurpose = job.params["purpose"];
  const purpose =
    rawPurpose === "sheet-section" ||
    rawPurpose === "sheet-page" ||
    rawPurpose === "bible-section" ||
    rawPurpose === "prose" ||
    rawPurpose === "audiobook"
      ? rawPurpose
      : "candidate-preview";
  // Neither belongs to a sheet: the bible is the world's, and a prose read addresses a canon
  // entry, a production record or a conversation reply (issue 857).
  // An audiobook take belongs to a chapter block, not a sheet, even when a sheet's voice reads it (turn 146).
  if (purpose === "bible-section" || purpose === "prose" || purpose === "audiobook") return { purpose };
  const sheetId = job.params["sheetId"];
  return typeof sheetId === "string" && sheetId.length > 0 ? { purpose, sheetId } : { purpose };
}

/**
 * Where a page read's block sits in the page it belongs to (issue 859), frozen into the job.
 *
 * A page is enqueued as one job per block, and they land in whatever order the provider
 * finishes them. Without this the player would have to guess an order from arrival times,
 * which is exactly the order a page read must not be read in.
 */
export function voiceJobPart(job: Pick<Job, "params">): { part: number; parts: number } | Record<string, never> {
  const part = job.params["part"];
  const parts = job.params["parts"];
  return typeof part === "number" && typeof parts === "number" ? { part, parts } : {};
}

/** Only character auditions feed `voice.preview`; document reads feed `voice.audio` alone. */
export function voiceJobIsCandidatePreview(job: Pick<Job, "params">): boolean {
  return voiceJobReadIdentity(job).purpose === "candidate-preview";
}

/** One provider's queue state (SPEC-009 R-8, R-11): paused-with-reason, and what is held. */
export const QueueStatusSchema = z
  .object({
    provider: z.string().min(1),
    paused: z.boolean(),
    pauseKind: z.enum(["fault", "offline", "credential"]).optional(),
    /** Why: "FAL rejected the key (HTTP 401)", "offline", "no credential stored" … */
    reason: z.string().optional(),
    /** Non-terminal jobs currently held behind the pause or awaiting the user. */
    held: z.number().int().min(0),
  })
  .strict();
export type QueueStatus = z.infer<typeof QueueStatusSchema>;

/** What start-up reconciliation did to one job (SPEC-009 R-18). */
export const ReconcileActionSchema = z
  .object({
    jobId: JobIdSchema,
    action: z.enum(["adopted", "resubmitted", "held-for-user", "resumed-polling", "ledger-completed", "requeued", "failed"]),
    detail: z.string().optional(),
  })
  .strict();
export type ReconcileAction = z.infer<typeof ReconcileActionSchema>;

/** ledger.jsonl — one line per completed job (§14.4). Estimate and actual recorded separately. */
export const LedgerEntrySchema = z
  .object({
    ts: IsoDateTimeSchema,
    worldId: JobScopeSchema,
    productionId: SlugSchema.optional(),
    jobId: JobIdSchema,
    provider: z.string().min(1),
    model: z.string().min(1),
    outcome: z.enum(["succeeded", "failed", "cancelled"]),
    estimatedMicroUsd: z.number().int().min(0),
    actualMicroUsd: z.number().int().min(0).nullable(),
    actualSource: ActualCostSourceSchema.optional(),
    speechQuote: SpeechQuoteSchema.optional(),
    speechUsage: SpeechUsageSchema.optional(),
    speechAttempts: z.array(SpeechAttemptSchema).optional(),
  })
  .strict();
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;
