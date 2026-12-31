import { mkdir, rename, rmdir } from "node:fs/promises";
import { topviewLedgerCost, topviewProblem, TopviewDecisionSchema, type TopviewPricing, type TopviewSubmission } from "@arke-studio/contracts";
import { createHash } from "node:crypto";
import { mingReferenceHash } from "../local-ai/ming-reference.js";
import { dirname, extname, join } from "node:path";
import {
  ARTIFACT_RETRIEVAL_HELD_MESSAGE,
  isPackModelId,
  isPackRecipe,
  imageProviderPrompt,
  isImageProviderId,
  type FrozenImageProvider,
  missingPackModel,
  packImagePayload,
  type FrozenPackModel,
  type PackRecipeSource,
  ArtifactTransferSettingsSchema,
  type ArtifactTransferSettings,
  canDeleteJob,
  canRecoverFailedJob,
  freeLimitReason,
  GOOGLE_BILLED,
  nextPacificMidnight,
  type FreePlanLimit,
  quoteSpeech,
  quoteGroupedSpeech,
  type SpeechTurn,
  quoteVoiceDesign,
  isDesignedVoiceTarget,
  speechQuoteIsCurrent,
  speechSettlement,
  SpeechUsageSchema,
  type SpeechQuote,
  type SpeechUsage,
  type ManifestModel,
  credentialKindOf,
  formatMicroUsd,
  PROVIDERS,
  providerName,
  usesCodexImagePlan,
  REPLAYABLE_FINALIZATION_TARGETS,
  isReplayableFinalization,
  ulid,
  UlidSchema,
  type PreparedAudioInput,
  type Capability,
  type ClientDeclarations,
  type ComfyUiRecoveryDecision,
  type DomainEvent,
  type Job,
  type JobSummary,
  type JobStorageWait,
  type JobEngineIdentity,
  type JobTarget,
  type LedgerEntry,
  type QueueStatus,
  type RecipeIdentity,
  type ReconcileAction,
} from "@arke-studio/contracts";
import { toExtendedLength } from "../world/paths.js";
import { describeCoordinatorError } from "../errors/user-message.js";
import { backoffMs, classifyError, isRateLimit, type FailureClass } from "./classify.js";
import { JobJournal, type JobStateStore } from "./journal.js";
import { audioFormatOf, imageFormatOf, verifyArtifact } from "./verify.js";
import { atomicWriteFile } from "../world/atomic.js";
import { ArtifactCheckpointInvalid, ArtifactResultFiles, artifactFileMatches, ARTIFACT_FILE_OVERHEAD, type SavedArtifactResult } from "./artifact-files.js";
import { ArtifactStorageHeld, SubmissionStorageHeld, type ArtifactWriteSpace } from "../storage/job-artifacts.js";

/**
 * Submission holds that mean "could not confirm", as opposed to "measured too little" (space),
 * "the destination is gone" (destination-unavailable) or "the service is stopping" (stopped).
 * These become an advisory and the job submits. A hold with no typed detail stays a hold: it is
 * an unexplained failure, not a known-unknown measurement.
 */
const UNVERIFIED_STORAGE: ReadonlySet<string> = new Set(["capacity-unavailable", "capacity-stale", "mapping-changed", "audit-unavailable", "reconciliation-required", "reservation-limit"]);
const unverifiedStorage = (held: SubmissionStorageHeld) =>
  held.result?.admission?.status !== "held" && held.detail !== undefined && UNVERIFIED_STORAGE.has(held.detail.code);

/**
 * The dispatch engine (SPEC-009): durable before the network, and never trust silence. Every
 * state transition is appended to the journal before the action it authorises (D1), and a gap
 * in observation is an unknown to reconcile, never a failure to retry (D2).
 */

// ---- the provider surface this engine dispatches through --------------------

export interface DispatchArtifact {
  name: string;
  contentType: string;
  data: Uint8Array;
}

export interface DispatchImageReference {
  name: string;
  contentType: "image/png" | "image/jpeg" | "image/webp";
  data: Uint8Array;
}

export interface DispatchVoiceReference {
  transcript?: string;
  language?: string;
  name: string;
  contentType: "audio/wav" | "audio/mpeg";
  data: Uint8Array;
  /** For a hosted reader that keeps the clip on its account: the id it keeps it under (SPEC-046 R-13). */
  remoteVoiceId?: string;
}

/** The footage a continuation extends (SPEC-019 R-50), resolved immediately before submit. */
export interface DispatchVideoSource {
  durationSec?: number;
  referenceVideo24fps?: true;
  contentType: "video/mp4" | "video/quicktime" | "video/webm";
  data: Uint8Array;
}

export interface DispatchClient {
  topviewPricing?: TopviewPricing;
  readonly declarations: ClientDeclarations;
  /** Drop source-bound optional transports while keeping the client reusable. */
  resetTransport?(): void;
  /** Given `only`, just those loaded models (issue 1289); without, everything, as a GPU handover needs. */
  unload?(signal?: AbortSignal, only?: ReadonlySet<string>): Promise<void>;
  /** The local models this client has sent work to in this run. */
  usedModels?(): ReadonlySet<string>;
  residency?(signal?: AbortSignal): Promise<import("@arke-studio/contracts").ModelResidency[]>;
  /** Release optional long-lived transports when the queue shuts down. */
  dispose?(): void | Promise<void>;
  submit(
    key: string,
    request: {
      topview?: TopviewSubmission;
      model: string;
      capability: Capability;
      signal?: AbortSignal;
      params: Record<string, unknown>;
      designedVoice?: { target: string; remoteId: string };
      voiceDesign?: true;
      imageReferences?: DispatchImageReference[];
      audioReferences?: DispatchVoiceReference[];
      mediaAudioReferences?: Array<DispatchVoiceReference & { durationSec: number }>;
      audioInputs?: PreparedAudioInput[];
      voiceReference?: DispatchVoiceReference;
      videoSource?: DispatchVideoSource;
      /** Clips riding as motion references (issue 852), resolved at submit like the footage above. */
      videoReferences?: DispatchVideoSource[];
      idempotencyKey?: string;
      maxCostMicroUsd?: number;
      /** The recipe identity frozen at enqueue, so the client can refuse a moved catalogue (R-15). */
      recipe?: RecipeIdentity;
      packModel?: FrozenPackModel;
      packRecipe?: PackRecipeSource;
    },
    context?: { jobId?: string; attempt?: number; model?: string },
  ): Promise<{ remoteId: string; artifacts?: DispatchArtifact[]; speechUsage?: SpeechUsage; costMicroUsd?: number; error?: string }>;
  poll(
    key: string,
    remoteId: string,
    context?: { jobId?: string; attempt?: number; model?: string },
  ): Promise<{
    state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
    costCreditMicros?: number;
    costMicroUsd?: number;
    speechUsage?: SpeechUsage;
    error?: string;
    /** What the engine is counting, where it counts anything (SPEC-021 D16). */
    step?: { stage: string; done: number; total: number };
    /** How long a succeeded run took by the engine's own clock, where it keeps one (issue 2401). */
    engineSec?: number;
  }>;
  fetchArtifacts(key: string, remoteId: string, context?: { jobId?: string; attempt?: number; model?: string }, options?: { signal?: AbortSignal; transferSettings?: ArtifactTransferSettings }): Promise<DispatchArtifact[]>;
  cancel(key: string, remoteId: string, context?: { jobId?: string; attempt?: number; model?: string }): Promise<void>;
  /** The lane has drained after `model`'s job settled: a local engine may put down what it loaded (issue 846). */
  release?(model: string, context?: { jobId?: string; attempt?: number; model?: string }): Promise<void>;
  /** Reconciliation strategy A (SPEC-008 declarations): found → adopt; null → provably absent. */
  lookupByKey?(key: string, idempotencyKey: string, context?: { jobId?: string; attempt?: number; model?: string }): Promise<{ remoteId: string } | null>;
  /** Reconciliation strategy B: recent jobs, newest first, carrying the caller's key. */
  listRecent?(key: string, context?: { jobId?: string; attempt?: number; model?: string }): Promise<Array<{ remoteId: string; idempotencyKey?: string; createdAt: string }>>;
}

/** What asking a provider again about a failed job found (issue 3397). */
export type RecoverFailedOutcome =
  /** Not a job that can be asked about, or one being asked about already, or changed meanwhile. */
  | { status: "ignored" }
  /** The provider still has the work or has finished it, and the job is watched again. */
  | { status: "watching"; state: "queued" | "running" | "succeeded" }
  /** The job stays as it was, for the reason given. */
  | { status: "unchanged"; reason: string };

export interface EnqueueInput {
  worldId: string;
  productionId?: string;
  target: JobTarget;
  capability: Capability;
  provider: string;
  model: string;
  params: Record<string, unknown>;
  /** Host-only hint. Converted to `params.voiceReference = true` in the durable row. */
  voiceReference?: boolean;
  /** Opaque engine instance explicitly approved as a remote voice-upload destination. */
  voiceUploadConfirmedFor?: string;
  estimatedMicroUsd: number;
  landing?: { dir: string; name?: string };
  /** Frozen recipe identity for a local-recipe dispatch (SPEC-021 §2.11, R-15). */
  recipe?: RecipeIdentity;
  /** Frozen engine identity — source kind and opaque instance digest, never a path. */
  engine?: JobEngineIdentity;
  /**
   * A pre-allocated idempotency key (SPEC-024 D2). A dispatch-plan pass mints its key at plan
   * creation so the crash window between materialisation and enqueue has nothing to invent —
   * re-enqueueing the same key returns the existing job rather than journalling a second spend.
   * Absent means the queue mints one, exactly as before.
   */
  idempotencyKey?: string;
}

export interface JobQueueOptions {
  /** An unrepeatable host grant, separate from the durable request. */
  prepareTopview?: (job: Job) => Promise<TopviewSubmission>;
  checkStorageBeforeSubmission?: () => boolean;
  artifactTransferSettings?: () => ArtifactTransferSettings | undefined;
  /** Host-resolved result writes and optional unsent headroom checks; no renderer path or replay authority. */
  artifactSpace?: ArtifactWriteSpace;
  /** Local result persistence retries never call submit/poll/fetch again. */
  artifactRetryMs?: number;
  /** Unsent storage holds yield the lane and recheck without spending an attempt. */
  submissionStorageRetryMs?: number;
  /** `params` are the job's, for a narration job's coordinator-only binding (SPEC-049 R-12). */
  readDesignedVoice?: (worldId: string, target: string, params?: Record<string, unknown>) => Promise<{ target: string; remoteId: string }>;
  /** Resolve qualified speech pricing at admission and immediately before paid I/O. */
  speechModel?: (provider: string, model: string) => ManifestModel | undefined;
  packModel?: (id: string) => FrozenPackModel | undefined;
  packRecipe?: (id: string) => PackRecipeSource | undefined;
  imageService?: (id: string, provider: string) => FrozenImageProvider | undefined;
  imageClient?: (job: Job) => DispatchClient | undefined;
  /**
   * A read on a key the author marked free was billed or refused for payment (design turn 182).
   * The host records it so later reads are priced; the switch itself is never turned off here.
   */
  onFreePlanBilled?: (job: Job) => void;
  /** A free tier refused for the day (design turn 182): what it said of the limit, for the host's log. */
  onFreeLimit?: (limit: FreePlanLimit) => void;
  /** Recheck host authorization after preparation and before the durable submission boundary. */
  beforeSubmit?: (job: Job) => Promise<void>;
  /** The host owns durability; journalPath still locates disposable inline-artifact staging. */
  journal?: JobStateStore;
  journalPath: string;
  clients: Record<string, DispatchClient>;
  getKey: (provider: string, job: Job) => Promise<string | null>;
  emit: (event: DomainEvent) => void;
  /**
   * The idempotency seam (R-16): startup snapshots once; runtime checks the live ledger.
   * The reads MUST reject when the ledger exists but cannot be read, never answer empty —
   * "empty" here means "never billed", and the queue would append a duplicate entry for work
   * that was. The queue treats a rejection as unknown: it parks the ledger-gated reconciliation
   * and appends nothing, leaving entries missing rather than doubled, because a missing entry
   * is completed idempotently by the next start-up and a duplicate is permanent.
   */
  ledger: {
    readJobIds(): Promise<ReadonlySet<string>>;
    has(jobId: string): Promise<boolean>;
    append(entry: LedgerEntry): Promise<void>;
  };
  /**
   * Run landing under the owning world's lock. False means the destination is temporarily
   * unavailable; provider success stays running and retries locally without another submit.
   */
  landInWorld: (worldId: string, fn: (worldDir: string, assertOwnership?: () => Promise<void>) => Promise<void>) => Promise<boolean>;
  /** Resolve durable portable paths into ephemeral verified bytes before paid provider I/O. */
  readAudioInputs?: (job: Job) => Promise<PreparedAudioInput[]>;
  readAudioReferences?: (job: Job) => Promise<DispatchVoiceReference[]>;
  prepareReferences?: (job: Job, videos: DispatchVideoSource[], signal: AbortSignal) => Promise<{
    videos: DispatchVideoSource[]; audio: Array<DispatchVoiceReference & { durationSec: number }>;
  }>;
  readImageReferences?: (worldId: string, paths: readonly string[]) => Promise<DispatchImageReference[]>;
  /** Resolve a durable voice id into ephemeral confined bytes immediately before provider I/O. */
  readVoiceReference?: (worldId: string, provider: string, model: string, voiceId: string, signal?: AbortSignal) => Promise<DispatchVoiceReference>;
  /**
   * Resolve the footage a continuation extends into bytes, cutting a pass segment out of its
   * backing file first where the predecessor is one (SPEC-019 R-50, T-32).
   *
   * A seam rather than inline work for the reason the other two are: the dispatcher owns when
   * paid I/O happens and nothing else, and cutting video needs a world lock and ffmpeg, neither
   * of which belongs in a queue.
   */
  readVideoSource?: (job: Job) => Promise<DispatchVideoSource>;
  /**
   * Clips a job carries as motion references, by world-relative path (issue 852) — the bench's
   * video tokens. A seam for the reason `readImageReferences` is: bytes are read at submit and
   * never journalled, and containment is the world's to enforce.
   */
  readVideoReferences?: (worldId: string, paths: readonly string[]) => Promise<DispatchVideoSource[]>;
  /** A provider fault surfaced once, in provider terms (SPEC-008 R-4). */
  onProviderFault?: (provider: string, message: string) => void;
  /** Fired after a job reaches terminal state and its ledger entry landed (SPEC-010 tile flows). */
  onTerminal?: (job: Job) => void | Promise<void>;
  /** Safe operational notice for a persisted domain-finalization failure. */
  onFinalizationFailure?: (job: Job, cause: string) => void;
  /**
   * Coordinator enqueue admission (SPEC-021 §2.12, R-16): consulted before anything is
   * journalled, so a stale picker can never commit work the coordinator knows cannot run.
   * A refusal's reason is the readiness reason, and it reaches the caller as the failure.
   */
  admit?: (input: EnqueueInput) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * Recovery policy for a local provider's non-terminal jobs (SPEC-021 §2.11): a decision per
   * engine source instead of the declaration-driven default. Null means "no policy — use the
   * standing behaviour", which is what every cloud job gets.
   */
  recoverLocal?: (job: Job, prior: Job | undefined) => ComfyUiRecoveryDecision | null;
  /**
   * Last transform before verification and landing (SPEC-021 §2.10): media sanitisation for
   * providers whose engines embed workflow metadata. A refusal fails the job with the reason —
   * an unsanitisable artifact is never landed as-is.
   */
  prepareArtifact?: (
    job: Job,
    artifact: DispatchArtifact,
  ) => { ok: true; artifact: DispatchArtifact } | { ok: false; reason: string };
  clock?: () => string;
  /** Milliseconds, for measuring how long a provider's declared busy condition has lasted. */
  now?: () => number;
  rng?: () => number;
  maxAttempts?: number;
  backoffBaseMs?: number;
  backoffCapMs?: number;
  pollIntervalMs?: number;
  /** How long after an offline pause the lane retries by itself (R-17). */
  offlineRetryMs?: number;
  baseConcurrency?: number;
  /** Provider-specific safe caps. A local GPU runtime normally supplies one here. */
  providerConcurrency?: Readonly<Record<string, number>>;
  /** Held across local inference; waiting stays on the queued side of the outbox. */
  acquireLocalGpu?: (job: Job, signal: AbortSignal, waiting: (reason: string | null) => void) => Promise<(() => void) | undefined>;
  /** Recovered work for this provider is not pumped until the runtime has settled. */
  awaitRecoveryReady?: (provider: string) => Promise<boolean>;
  /** Keep a restarting model queued while healthy siblings may use the same provider lane. */
  runtimeReady?: (job: Job) => boolean;
  baseIntervalMs?: number;
}

interface Lane {
  provider: string;
  fifo: string[];
  inFlight: Set<string>;
  paused: { kind: "fault" | "offline" | "credential"; reason: string } | null;
  maxConcurrent: number;
  minIntervalMs: number;
  nextAllowedAt: number;
  /** Earliest dispatch time per queued job — a retry's backoff (R-9), held by the job itself. */
  notBefore: Map<string, number>;
  successStreak: number;
  timer: NodeJS.Timeout | null;
  /** When `timer` fires, so an earlier request can replace it. */
  timerAt: number;
  recoveryGate: Promise<void> | null;
  recoveryBlocked: boolean;
  deferredRecovery: Array<() => Promise<void>>;
}

type DurableInlineArtifacts = SavedArtifactResult;

const POLL_FAST_WINDOW_MS = 20_000;
const POLL_MAX_MS = 10_000;

/**
 * The wait before the next poll of a job still running: the base interval for the first 20 s
 * after any news (a step or state change), then half as long again each poll, up to 10 s. A
 * five-minute job polled every 1.5 s made about 200 provider calls, each with two flushed call
 * records, for one answer (issue 2782). Polling itself is unchanged: never a resubmit (R-5).
 * The cap is also at most seven bases, so a small configured interval stays small.
 */
export function nextPollDelay(baseMs: number, previousMs: number, sinceNewsMs: number): number {
  if (sinceNewsMs < POLL_FAST_WINDOW_MS) return baseMs;
  return Math.min(Math.max(baseMs, Math.min(POLL_MAX_MS, baseMs * 7)), Math.round(previousMs * 1.5));
}

const TERMINAL = new Set(["succeeded", "failed", "cancelled"]);
const FORMAT_PRESERVING_IMAGE_TARGETS = new Set([
  "main-photo-candidate",
  "prop-state-candidate",
  "establish-candidate",
  "character-sheet",
  "character-look",
  "reference-tile",
  "story-page-illustration",
  // The look preview may be promoted to the master look (SPEC-031 R-54); a JPEG under a
  // .png name would then be carried under a name its bytes contradict.
  "look-preview",
  "genesis-image",
]);
const FOLLOW_ON_TARGETS = new Set([
  ...REPLAYABLE_FINALIZATION_TARGETS,
  "reference-tile",
  "shot",
  "board-sheet",
  "scene-pass",
]);
/**
 * Params the coordinator keeps on the job for itself and never sends. `voiceClipHash` is the
 * recording a cloned voice was made from: part of an audiobook part's durable identity
 * (`priorPartJob`, SPEC-046 R-39), not a control of any reader.
 */
const COORDINATOR_ONLY_PARAMS = new Set(["productionWork", "frameRun", "frameRunStep", "landing", "request", "engineOperation", "voiceClipHash", "designedBinding", "positionPicture", "generationQuoteReferences", "generationQuoteVideoReferences", "generationQuoteProduction", "generationQuoteLocalIdentity", "generationQuotePendingSelection"]);

/** Attempts that count against the retry bound: refusals waited out as busy never reached the engine. */
function spentAttempts(job: Job): number {
  return Math.max(0, job.attempt - (job.busyRefusals ?? 0));
}

/** How long a provider said its busy condition may take to clear, or null where it said nothing. */
function declaredPatience(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const patience = (err as { patienceMs?: unknown }).patienceMs;
  return typeof patience === "number" && Number.isFinite(patience) && patience > 0 ? patience : null;
}

function describeWait(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

/**
 * The quote a token-priced read is recorded and revalidated under: the words with the style the
 * reader is sent beside them — the sentence, or the delivery's, as the Google client resolves it.
 */
function speechQuoteFor(model: ManifestModel, job: Pick<Job, "target" | "params">, at: string): SpeechQuote {
  const text = String(job.params.text ?? "");
  if (job.target.kind === "voice-design") return quoteVoiceDesign(model, text, at);
  // A grouped read (design turn 185) is one request, priced once with every turn's style: its
  // `text` is the turns' words, which the provider refuses to send if they differ.
  const turns = speechTurnsOf(job.params);
  if (turns !== null) return quoteGroupedSpeech(model, turns, { at });
  const { instructions, delivery } = job.params;
  return quoteSpeech(model, text, { at,
    ...(typeof instructions === "string" ? { instructions } : {}),
    ...(typeof delivery === "string" ? { delivery } : {}) });
}

/** A grouped read's turns as its job holds them, or null for a solo read; read defensively, as durable params outlive the code that wrote them. */
function speechTurnsOf(params: Record<string, unknown>): SpeechTurn[] | null {
  const turns = params["turns"];
  if (!Array.isArray(turns)) return null;
  return turns.map((turn) => {
    const held = (turn ?? {}) as { text?: unknown; instructions?: unknown };
    return { text: String(held.text ?? ""), ...(typeof held.instructions === "string" ? { instructions: held.instructions } : {}) };
  });
}

function providerParams(params: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).filter(([key]) => !COORDINATOR_ONLY_PARAMS.has(key) && (key !== "audioReferences" || (Array.isArray((params.audioReferences as { references?: unknown })?.references) && ((params.audioReferences as { references: unknown[] }).references.length > 0)))));
}

/**
 * Fold current state, prior state, and durable submission count in one history pass. A job whose
 * latest record carries `deletedAt` is dropped: the user removed it from Activity, and recovery
 * has nothing to do with a row that no longer exists. Its ledger entry is unaffected.
 */
export function foldJobHistory(history: Iterable<Job>): Array<{ job: Job; prior: Job | undefined }> {
  const byId = new Map<string, { latest: Job; prior: Job | undefined; submitting: number }>();
  for (const row of history) {
    const folded = byId.get(row.id);
    if (folded) {
      folded.prior = folded.latest;
      folded.latest = row;
      if (row.status === "submitting") folded.submitting += 1;
    } else {
      byId.set(row.id, {
        latest: row,
        prior: undefined,
        submitting: row.status === "submitting" ? 1 : 0,
      });
    }
  }
  return [...byId.values()]
    .filter(({ latest }) => latest.deletedAt === undefined)
    .map(({ latest, prior, submitting }) => ({
      job: submitting > latest.attempt ? { ...latest, attempt: submitting } : latest,
      prior,
    }));
}

function landedName(job: Job, artifact: DispatchArtifact, index: number): string {
  const requested = index === 0 && job.landing?.name !== undefined ? job.landing.name : artifact.name;
  if (!FORMAT_PRESERVING_IMAGE_TARGETS.has(job.target.kind) && !(usesCodexImagePlan(job) && job.capability === "image")) return requested;
  const format = imageFormatOf(artifact.data);
  if (format === null) return requested;
  const extension = extname(requested);
  return `${extension.length > 0 ? requested.slice(0, -extension.length) : requested}${format.extension}`;
}

export class JobQueue {
  private readonly journal: JobStateStore;
  private readonly jobs = new Map<string, Job>();
  private readonly storageWaits = new Map<string, JobStorageWait>();
  /** What the engine's clock said of a run that finished, held until its success is published. */
  private readonly engineSeconds = new Map<string, number>();
  private readonly usageWrites = new Map<string, Promise<boolean>>();
  private readonly acceptedSubmissions = new Map<string, Job>();
  private readonly lanes = new Map<string, Lane>();
  private readonly clock: () => string;
  private readonly now: () => number;
  private readonly rng: () => number;
  private readonly maxAttempts: number;
  private readonly backoffBaseMs: number;
  private readonly backoffCapMs: number;
  private readonly pollIntervalMs: number;
  private readonly offlineRetryMs: number;
  private readonly baseConcurrency: number;
  private readonly providerConcurrency: Readonly<Record<string, number>>;
  private readonly baseIntervalMs: number;
  private disposed = false;
  private accepting = false;
  /** Set when `start()`'s recovery sweep ends, just before its closing pump (see `pollInLane`). */
  private recoverySwept = false;
  private admissionClosed = false;
  private readonly resolvingHeld = new Set<string>();
  /** Failed jobs whose provider is being asked about them again (issue 3397). */
  private readonly recovering = new Set<string>();
  /**
   * Jobs being settled, from their terminal row through their ledger entry and follow-on. A failed
   * job is not asked about again until its failure has settled: a run brought back in that window
   * would race the failure's own ledger read for the job's one entry (R-16).
   */
  private readonly settling = new Set<string>();
  private readonly finalizing = new Set<string>();
  private readonly activeRuns = new Set<Promise<void>>();
  private readonly artifactAborts = new Map<string, AbortController>();
  private readonly artifactFiles: ArtifactResultFiles;
  private readonly artifactLimitHeld = new Set<string>();
  private artifactLimitRetry: Promise<void> | null = null;
  private readonly artifactAuditHeld = new Set<string>();
  private readonly artifactReadAbort = new AbortController();
  private readonly sleepTimers = new Map<NodeJS.Timeout, () => void>();
  private readonly retryTimers = new Set<NodeJS.Timeout>();
  /** Submits without a remote id can still be interrupted, notably queue-backed local speech. */
  private readonly submitAborts = new Map<string, AbortController>();
  /** A poll fault pauses observation, not the engine's work. Retain its card until settled. */
  private readonly gpuReservations = new Map<string, () => void>();
  /** Recovery may already own the card while waiting for the other engine to unload. */
  private readonly pendingGpuReservations = new Set<string>();
  /**
   * Jobs whose cancellation is underway, held from the moment the abort fires until the terminal
   * row is written. The abort makes the in-flight submit reject, and that rejection reaches the
   * submit catch before `cancel()` has written `cancelled` — one microtask is not enough for a
   * transition. Reading the status alone therefore saw `submitting` and sent a *deliberate* user
   * cancellation into `handleSubmitError`, where a paid non-idempotent provider takes the hold
   * branch: the job settled as needs-reconciliation, telling the user Arke could not witness the
   * outcome and might charge again for something they had just called off. The intent is the fact
   * the error path needs, and the status is only a lagging record of it.
   */
  private readonly cancelling = new Set<string>();
  /**
   * When each job's current run of patient refusals began (`ProviderBusyError.patienceMs`).
   * Memory only: a restart is a new wait, and the window starts again from the next refusal.
   */
  private readonly busySince = new Map<string, number>();
  /** Old spawned-engine runs fenced off before their durable requeue is awaited. */
  private readonly retiredEngineRuns = new Set<string>();
  /**
   * A free tier's day, used up, by provider and model, until the reset its refusal named
   * (design turn 182). Memory only: after a restart the first free read meets the refusal once
   * and puts it back, and the ledger's count still asks before a read the day cannot cover.
   */
  private readonly freeLimits = new Map<string, FreePlanLimit>();
  private readonly planLimits = new Map<string, { message: string; resetsAt: number | null }>();

  constructor(private readonly opts: JobQueueOptions) {
    this.journal = opts.journal ?? new JobJournal(opts.journalPath);
    this.artifactFiles = new ArtifactResultFiles(opts.journalPath, opts.artifactSpace, undefined, opts.artifactTransferSettings);
    this.clock = opts.clock ?? (() => new Date().toISOString());
    this.now = opts.now ?? Date.now;
    this.rng = opts.rng ?? Math.random;
    this.maxAttempts = opts.maxAttempts ?? 4;
    this.backoffBaseMs = opts.backoffBaseMs ?? 1000;
    this.backoffCapMs = opts.backoffCapMs ?? 30_000;
    this.pollIntervalMs = opts.pollIntervalMs ?? 1500;
    this.offlineRetryMs = opts.offlineRetryMs ?? 15_000;
    this.baseConcurrency = opts.baseConcurrency ?? 2;
    this.providerConcurrency = opts.providerConcurrency ?? {};
    this.baseIntervalMs = opts.baseIntervalMs ?? 200;
  }

  // ---- plumbing -------------------------------------------------------------

  private lane(provider: string): Lane {
    let lane = this.lanes.get(provider);
    if (!lane) {
      lane = {
        provider,
        fifo: [],
        inFlight: new Set(),
        paused: null,
        maxConcurrent: this.concurrencyFor(provider),
        minIntervalMs: this.baseIntervalMs,
        nextAllowedAt: 0,
        notBefore: new Map(),
        successStreak: 0,
        timer: null,
        timerAt: 0,
        recoveryGate: null,
        recoveryBlocked: false,
        deferredRecovery: [],
      };
      this.lanes.set(provider, lane);
    }
    return lane;
  }

  /**
   * Re-associate a conversation-scoped job with the world its conversation became
   * (SPEC-031 R-55): one appended row folding latest-wins, like every other transition.
   * The ledger entry is untouched — it keeps the scope the money was actually spent under.
   */
  async adoptWorld(jobId: string, worldId: string, landedFiles?: string[]): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || job.worldId === worldId) return;
    await this.transition({ ...job, worldId, ...(landedFiles ? { landedFiles } : {}), updatedAt: this.clock() });
  }

  /** Durable transition: journal first, then memory, then the event (D1). */
  private async transition(job: Job): Promise<boolean> {
    if (this.disposed) return false;
    job = { ...job, waitingFor: undefined };
    await this.journal.append(job);
    if (this.disposed) return true; // killed mid-write: the journal decides on recovery
    this.jobs.set(job.id, job);
    if (["succeeded", "failed", "cancelled", "needs-reconciliation"].includes(job.status)) this.artifactLimitHeld.delete(job.id);
    this.publishJob(job);
    return true;
  }

  /** Typed presentation stays outside the journal, like progress. Never parse error copy. */
  private jobObservation(job: Job): JobSummary {
    const wait = this.storageWaits.get(job.id);
    // An advisory travels with the submitted job; a hold only exists while it keeps the job back.
    const live = wait?.advisory ? job.status === "queued" || job.status === "submitting" || job.status === "running"
      : wait?.phase === "submission" ? job.status === "queued" : job.status === "running" || job.status === "submitting";
    if (wait && live) return { ...job, storageWait: { ...wait } };
    this.storageWaits.delete(job.id);
    if (job.status === "queued" || job.status === "submitting" || job.status === "running") return job;
    // Once, with the success it describes: a finalization publishes this job again, and a measure
    // read twice would count one run as two.
    const engineSec = this.engineSeconds.get(job.id);
    this.engineSeconds.delete(job.id);
    return engineSec !== undefined && job.status === "succeeded" ? { ...job, engineSec } : job;
  }

  private publishJob(job: Job): void {
    this.opts.emit({ at: this.clock(), type: "job.updated", job: this.jobObservation(job) });
  }

  private storageWaiting(job: Job, phase: JobStorageWait["phase"], error?: unknown): void {
    if (this.disposed || this.cancelling.has(job.id)) return;
    const current = this.jobs.get(job.id);
    if (!current || current.attempt !== job.attempt || current.resultReceiptId !== job.resultReceiptId) return;
    const before = this.storageWaits.get(job.id);
    const typed = error instanceof SubmissionStorageHeld || error instanceof ArtifactStorageHeld;
    if (typed) {
      const reason = error.result?.admission?.status === "held" ? "space" : "unavailable";
      if (before?.phase === phase && before.reason === reason && !before.checking && JSON.stringify(before.detail) === JSON.stringify(error.detail)) return;
      this.storageWaits.set(job.id, { phase, reason, observedAt: this.clock(), ...(error.detail ? { detail: error.detail } : {}) });
    } else if (!this.storageWaits.delete(job.id)) return;
    this.publishJob(current);
  }

  /** The warning that replaces an unverified submission hold: observation only, like a hold. */
  private storageAdvisory(job: Job, held: SubmissionStorageHeld): void {
    if (this.disposed || this.cancelling.has(job.id)) return;
    const current = this.jobs.get(job.id);
    if (!current || current.attempt !== job.attempt || current.resultReceiptId !== job.resultReceiptId) return;
    this.storageWaits.set(job.id, { phase: "submission", reason: "unavailable", observedAt: this.clock(), advisory: true, ...(held.detail ? { detail: held.detail } : {}) });
    this.publishJob(current);
  }

  private checkingStorage(job: Job): void {
    const previous = this.storageWaits.get(job.id);
    if (previous) { this.storageWaits.set(job.id, { ...previous, checking: true }); this.publishJob(this.jobs.get(job.id) ?? job); }
  }

  /** Cancellation must retain a response whose usage is already being made durable. */
  private async persistUsage(job: Job): Promise<void> {
    const pending = this.transition(job);
    this.usageWrites.set(job.id, pending);
    try { await pending; }
    finally { if (this.usageWrites.get(job.id) === pending) this.usageWrites.delete(job.id); }
  }

  private withAcceptedSpeech(job: Job): Job {
    const accepted = this.acceptedSubmissions.get(job.id);
    if (accepted?.attempt !== job.attempt) return job;
    return { ...job, providerJobId: accepted.providerJobId,
      speechUsage: accepted.speechUsage ?? job.speechUsage,
      providerCostMicroUsd: accepted.providerCostMicroUsd ?? job.providerCostMicroUsd };
  }

  /**
   * A step count from the engine (SPEC-021 D16). Memory and the event, never the journal.
   *
   * `transition` exists to make a state change durable, and this is not one: progress is
   * whatever the last poll saw, it is meaningless after a restart, and journalling twenty-five
   * of them per line would write a file per step to record something already stale.
   */
  private progressed(job: Job, step: Job["step"]): void {
    if (this.disposed) return;
    const updated = { ...job, step };
    this.jobs.set(job.id, updated);
    this.publishJob(updated);
  }

  private emitQueueStatus(provider: string): void {
    if (this.disposed) return;
    this.opts.emit({ at: this.clock(), type: "queue.status", queue: this.queueStatus(provider) });
  }

  queueStatus(provider: string): QueueStatus {
    const lane = this.lane(provider);
    let held = 0;
    for (const job of this.jobs.values()) {
      if (job.provider !== provider) continue;
      if (job.status === "needs-reconciliation") held += 1;
      else if (lane.paused && !TERMINAL.has(job.status)) held += 1;
    }
    return {
      provider,
      paused: lane.paused !== null,
      ...(lane.paused ? { pauseKind: lane.paused.kind } : {}),
      ...(lane.paused ? { reason: lane.paused.reason } : {}),
      held,
    };
  }

  /** FIFO position among not-yet-running jobs of this provider (R-11). 0 = next up. */
  queuePosition(jobId: string): number | null {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== "queued") return null;
    const i = this.dispatchOrder(this.lane(job.provider)).indexOf(jobId);
    return i === -1 ? null : i;
  }

  /**
   * The FIFO as the pump will take it, walked gate by gate: the pump dispatches one job per
   * lane interval, taking the first queued job whose backoff has ended by that gate, so a retry
   * whose backoff ends between two gates goes out ahead of the FIFO entries behind it. The raw
   * FIFO put a backing-off retry ahead of the job that was actually next, and a one-off split
   * into ready and waiting put it behind jobs it would in fact precede; "0 = next up" (R-11)
   * was wrong either way for the length of every backoff.
   */
  private dispatchOrder(lane: Lane): string[] {
    const remaining = lane.fifo.filter((id) => this.jobs.get(id)?.status === "queued");
    const order: string[] = [];
    let gate = Math.max(Date.now(), lane.nextAllowedAt);
    while (remaining.length > 0) {
      const at = remaining.findIndex((id) => (lane.notBefore.get(id) ?? 0) <= gate);
      if (at === -1) {
        gate = Math.min(...remaining.map((id) => lane.notBefore.get(id) ?? 0));
        continue;
      }
      order.push(remaining.splice(at, 1)[0]!);
      gate += lane.minIntervalMs;
    }
    return order;
  }

  listJobs(): JobSummary[] {
    return [...this.jobs.values()].map(job => this.jobObservation(job));
  }

  /**
   * One job as listJobs shows it. Lookups by id copied every job in the history to find one, and
   * observed every job on the way (issue 2792); this observes only the job it returns.
   */
  get(id: string): JobSummary | undefined {
    const job = this.jobs.get(id);
    return job === undefined ? undefined : this.jobObservation(job);
  }

  /** The first job a test accepts, as listJobs shows it. */
  find(match: (job: Job) => unknown): JobSummary | undefined {
    for (const job of this.jobs.values()) if (match(job)) return this.jobObservation(job);
    return undefined;
  }

  /** The jobs still queued, submitting or running, as listJobs shows them. */
  active(): JobSummary[] {
    const live: JobSummary[] = [];
    for (const job of this.jobs.values()) {
      if (job.status === "queued" || job.status === "submitting" || job.status === "running") live.push(this.jobObservation(job));
    }
    return live;
  }

  /** A cancelled row can still have a submit unwinding or a GPU reservation in flight. */
  adapterInUse(sha256: string): boolean {
    return [...this.jobs.values()].some(job => Array.isArray(job.params.adapters) &&
      job.params.adapters.some(row => (row as { sha256?: string }).sha256 === sha256) &&
      (["queued", "submitting", "running"].includes(job.status) || this.submitAborts.has(job.id) ||
        this.finalizing.has(job.id) || this.lane(job.provider).inFlight.has(this.engineRunKey(job)) ||
        this.gpuReservations.has(this.engineRunKey(job)) || this.pendingGpuReservations.has(this.engineRunKey(job))));
  }

  // ---- enqueue and pump -----------------------------------------------------

  private requireAccepting(): void {
    if (!this.accepting || this.disposed) throw new Error("the queue is not accepting new work");
  }

  /** Permanently close admission while allowing already-journalled work to finish. */
  stopAccepting(): void {
    this.admissionClosed = true;
    this.accepting = false;
  }

  /** Durable before any network call (R-1): the returned job is already journalled. */
  async enqueue(input: EnqueueInput): Promise<Job> {
    this.requireAccepting();
    // A pre-allocated key that already journalled a job is a redelivery, not a request
    // (SPEC-024 R-19): the crash between a plan's materialised event and this call must land on
    // the same job, never a second spend. Serialised per key — the map check alone was
    // check-then-act across the admit and journal awaits, so two concurrent enqueues with one
    // key both missed it and both journalled.
    if (input.idempotencyKey !== undefined) {
      const key = input.idempotencyKey;
      const existing = [...this.jobs.values()].find((job) => job.idempotencyKey === key);
      if (existing !== undefined) return existing;
      const inFlight = this.enqueueingByKey.get(key);
      if (inFlight !== undefined) return inFlight;
      const promise = this.enqueueNew(input).finally(() => this.enqueueingByKey.delete(key));
      this.enqueueingByKey.set(key, promise);
      return promise;
    }
    return this.enqueueNew(input);
  }

  private readonly enqueueingByKey = new Map<string, Promise<Job>>();

  private async enqueueNew(input: EnqueueInput): Promise<Job> {
    if ("speakerFile" in input.params) {
      throw new Error(
        "absolute voice clip paths cannot be stored in jobs; use the host voice-reference seam",
      );
    }
    if (
      input.voiceReference === true &&
      (typeof input.params["voiceId"] !== "string" || input.params["voiceId"].length === 0)
    ) {
      throw new Error("a voice reference requires a voice id");
    }
    if (
      input.voiceReference === true &&
      input.engine?.source === "user-url" &&
      input.engine.locality !== "local" &&
      input.voiceUploadConfirmedFor !== input.engine.instanceId
    ) {
      throw new Error("a remote voice upload requires explicit confirmation for this engine destination");
    }
    const durableParams = { ...input.params };
    if (input.voiceReference === true) durableParams["voiceReference"] = true;
    if (input.provider === "ming") {
      if (input.voiceReference !== true || !this.opts.readVoiceReference) throw new Error("Ming requires a host-resolved saved voice recording.");
      const reference = await this.opts.readVoiceReference(input.worldId, input.provider, input.model, String(input.params["voiceId"]));
      const identity = mingReferenceHash(reference);
      if (input.params["voiceClipHash"] !== undefined && input.params["voiceClipHash"] !== identity) throw new Error("This Ming voice reference changed. Prepare the reading again.");
      durableParams["voiceClipHash"] = identity;
    }
    // Admission before durability (SPEC-021 R-16): a dispatch the coordinator knows cannot run
    // is refused with the readiness reason, and nothing is journalled for it.
    const admitted = await this.opts.admit?.(input);
    if (admitted !== undefined && !admitted.ok) throw new Error(admitted.reason);
    // Admission may probe a runtime. Shutdown can close the queue while that probe is pending;
    // never mint and return an id after that boundary without a durable journal row behind it.
    this.requireAccepting();
    const now = this.clock();
    const model = input.capability === "voice-tts" ? this.opts.speechModel?.(input.provider, input.model) : undefined;
    // A read drawn from a free credit is quoted too, though nothing about its price is checked
    // here: the quote is the record that it was a credit read, and of the characters it drew
    // (design turn 182). Token-priced speech is quoted and checked, as it always was.
    const speechQuote = model?.pricing.kind === "perToken"
      ? speechQuoteFor(model, input, now)
      : model?.speechPlan === "free-credit" && input.target.kind !== "voice-design" ? quoteSpeech(model, String(input.params.text ?? ""), { at: now }) : undefined;
    // What the author approved is the estimate (SPEC-049 R-6): refused when these words now
    // estimate higher, as at a rate boundary. Priced by the words alone, for the reason
    // estimateSpeechMicroUsd gives; the quote's service-limit authorisation is the cap the read
    // can never pass. Voice design approves its allowance, which is that authorisation.
    if (speechQuote?.unit === "token" && model !== undefined && (input.target.kind === "voice-design"
      ? speechQuote.authorisedMicroUsd : quoteSpeech(model, String(input.params.text ?? ""), { at: now }).expectedMicroUsd) > input.estimatedMicroUsd) {
      throw new Error("Speech pricing changed. Review the new quote before reading.");
    }
    let packModel: FrozenPackModel | undefined;
    let imageService: FrozenImageProvider | undefined;
    if (isImageProviderId(input.provider)) {
      imageService = this.opts.imageService?.(input.model, input.provider);
      if (!imageService) throw new Error(missingPackModel);
      imageProviderPrompt(imageService, input);
      if (input.estimatedMicroUsd !== imageService.provider.pricing.microUsdPerImage)
        throw new Error("Review this service's per-image price before submitting.");
    } else if (isPackModelId(input.model) && !isPackRecipe(input.model)) {
      packModel = this.opts.packModel?.(input.model);
      if (!packModel || input.provider !== packModel.model.provider) throw new Error(missingPackModel);
      packImagePayload(packModel, input);
      if (input.estimatedMicroUsd !== packModel.model.pricing.microUsdPerImage)
        throw new Error("Review this model's per-image price before submitting.");
    }
    const job: Job = {
      id: `jb_${["performance-conversion", "performance-generation"].includes(input.target.kind) ? UlidSchema.parse(input.idempotencyKey) : ulid()}`,
      idempotencyKey: input.idempotencyKey ?? ulid(), // persisted before submission (R-2)
      worldId: input.worldId,
      ...(input.productionId !== undefined ? { productionId: input.productionId } : {}),
      target: input.target,
      capability: input.capability,
      provider: input.provider,
      model: input.model,
      params: durableParams,
      estimatedMicroUsd: input.estimatedMicroUsd,
      ...(packModel ? { packModel: structuredClone(packModel) } : {}),
      ...(imageService ? { imageService } : {}),
      ...(speechQuote ? { speechQuote } : {}),
      // Identity frozen before the journal line exists (SPEC-021 §2.11): what this job IS can
      // never depend on what the catalogue or Settings hold by the time it runs.
      ...(input.recipe !== undefined ? { recipe: input.recipe } : {}),
      ...(input.engine !== undefined ? { engine: input.engine } : {}),
      ...(input.voiceUploadConfirmedFor !== undefined
        ? { voiceUploadConfirmedFor: input.voiceUploadConfirmedFor }
        : {}),
      status: "queued",
      providerJobId: null,
      attempt: 0,
      ...(input.landing !== undefined ? { landing: input.landing } : {}),
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    if (!(await this.transition(job))) this.requireAccepting();
    this.lane(job.provider).fifo.push(job.id);
    this.pump(job.provider);
    return job;
  }

  /**
   * The last job in a run has settled and nothing is behind it: ask the engine to put down what
   * it loaded (issue 846).
   *
   * Between two queued jobs the cache is worth keeping — the second would only reload it, a cold
   * start per line — which is why this reads the lane rather than the job. After the last job the
   * unload costs nothing extra, because the next run reloads after the idle gap anyway, and what
   * it gives back is the system memory a long session otherwise never sees again. Fired and
   * forgotten: the reclaim is a courtesy to the next run, never something a terminal row waits
   * on, and a failure to ask changes nothing the queue can see.
   */
  private releaseLane(lane: Lane, last: Job): void {
    if (this.disposed) return;
    // The shared owner unloads before a handover. A late courtesy /free could race the next job.
    if (this.opts.acquireLocalGpu && (lane.provider === "comfyui" || lane.provider === "ollama")) return;
    const client = this.opts.clients[lane.provider];
    if (!client?.release) return;
    void client.release(last.model, { jobId: last.id, attempt: last.attempt, model: last.model }).catch(() => undefined);
  }

  private pump(provider: string): void {
    if (this.disposed) return;
    const lane = this.lane(provider);
    if (lane.paused || lane.recoveryGate !== null || lane.recoveryBlocked) return;
    const now = Date.now();
    if (now < lane.nextAllowedAt) {
      this.schedule(lane, lane.nextAllowedAt - now);
      return;
    }
    while (lane.inFlight.size < lane.maxConcurrent && lane.fifo.length > 0) {
      const jobId = this.nextDispatchable(lane);
      if (jobId === null) break;
      const job = this.jobs.get(jobId)!;
      const runKey = this.engineRunKey(job);
      lane.inFlight.add(runKey);
      lane.nextAllowedAt = Date.now() + lane.minIntervalMs;
      const run = this.runJob(job).finally(() => {
        lane.inFlight.delete(runKey);
        this.retiredEngineRuns.delete(this.engineRunKey(job));
        const current = this.jobs.get(job.id);
        // A job whose pre-submit phase was aborted by a cancel is still "queued" for the tick
        // between the abort and the cancel's terminal write; putting it back would dispatch it
        // again with nobody left to abort the second run (the clip read found this).
        if (current?.status === "queued" && !this.cancelling.has(job.id) && !lane.fifo.includes(job.id)) lane.fifo.push(job.id);
        this.pump(provider);
        // Read after the pump, not before: a job the pump just started is in flight, and a retry
        // sitting out its backoff is still in the FIFO. Only a lane with nothing running and
        // nothing waiting has drained.
        if (current !== undefined && TERMINAL.has(current.status) && lane.inFlight.size === 0 && lane.fifo.length === 0) {
          this.releaseLane(lane, current);
        }
        this.activeRuns.delete(run);
      });
      this.activeRuns.add(run);
      if (Date.now() < lane.nextAllowedAt) {
        this.schedule(lane, lane.nextAllowedAt - Date.now());
        break;
      }
    }
  }

  /**
   * The first job in the FIFO whose turn has come, taken out of it — or null, with a pump
   * scheduled for the earliest one still waiting out its backoff.
   *
   * A retry used to go back into the FIFO with only a lane timer to hold it, and the timer held
   * nothing: the failing attempt's own completion pumps the lane, and an attempt that outlasted
   * the dispatch interval — every real provider call — met an open gate and went straight back
   * out. R-9's backoff was computed and never waited on, and a card still putting a model down
   * (#692) was asked four times over in the time it takes to ask once. The wait belongs to the
   * job rather than the lane: the sibling behind it is not what failed, and holding the whole
   * lane for one retry's backoff would let a single 503 stall everything queued behind it.
   */
  private nextDispatchable(lane: Lane): string | null {
    const now = Date.now();
    let earliest = Infinity;
    for (let i = 0; i < lane.fifo.length; i += 1) {
      const jobId = lane.fifo[i]!;
      const job = this.jobs.get(jobId);
      if (!job || job.status !== "queued") {
        lane.fifo.splice(i, 1);
        lane.notBefore.delete(jobId);
        i -= 1;
        continue;
      }
      const at = lane.notBefore.get(jobId) ?? 0;
      if (this.opts.runtimeReady?.(job) === false) continue;
      if (at <= now) {
        lane.fifo.splice(i, 1);
        lane.notBefore.delete(jobId);
        return jobId;
      }
      earliest = Math.min(earliest, at);
    }
    if (earliest !== Infinity) this.schedule(lane, earliest - now);
    return null;
  }

  /**
   * Wake the pump `delayMs` from now. A timer is a promise to wake by a time, so an earlier
   * request replaces a later one: with a retry sitting out a thirty-second backoff, the lane's
   * own interval wakeup and a sibling's enqueue were both dropped because a timer already
   * existed, and every ready job waited out a backoff that was never theirs.
   */
  private schedule(lane: Lane, delayMs: number): void {
    if (this.disposed) return;
    const delay = Math.max(1, delayMs);
    const at = Date.now() + delay;
    if (lane.timer) {
      if (at >= lane.timerAt) return;
      clearTimeout(lane.timer);
    }
    lane.timerAt = at;
    lane.timer = setTimeout(() => {
      lane.timer = null;
      this.pump(lane.provider);
    }, delay);
    lane.timer.unref?.();
  }

  private trackRun(work: Promise<void>): void {
    this.activeRuns.add(work);
    void work.finally(() => this.activeRuns.delete(work)).catch(() => {});
  }

  private pauseLane(provider: string, kind: "fault" | "offline" | "credential", reason: string): void {
    const lane = this.lane(provider);
    const previousKind = lane.paused?.kind;
    lane.paused = { kind, reason };
    if (previousKind !== kind) {
      // Told once (R-8) — and only a real fault is a provider fault upstream.
      if (kind === "fault") this.opts.onProviderFault?.(provider, reason);
      this.emitQueueStatus(provider);
    }
    if (kind === "offline") {
      // Offline resumes by itself when connectivity returns (R-17): the retry is the probe.
      const timer = setTimeout(() => {
        this.retryTimers.delete(timer);
        if (this.disposed) return;
        const current = this.lane(provider);
        if (current.paused?.kind === "offline") this.resume(provider);
      }, this.offlineRetryMs);
      this.retryTimers.add(timer);
      timer.unref?.();
    }
  }

  /** Resume a paused lane. For fault pauses this is the user's explicit confirmation (D7). */
  resume(provider: string): void {
    const lane = this.lane(provider);
    if (!lane.paused) return;
    lane.paused = null;
    // Whatever was mid-flight when the pause hit went back to queued; rebuild the FIFO.
    this.rebuildFifo(provider);
    this.emitQueueStatus(provider);
    this.pump(provider);
    for (const job of this.jobs.values()) {
      if (job.provider !== provider || job.status !== "running" || job.failureClass !== "provider-fault") continue;
      this.trackRun(this.resumeProviderHeldPolling(job));
    }
  }

  private async resumeProviderHeldPolling(job: Job): Promise<void> {
    const lane = this.lane(job.provider);
    while (lane.inFlight.has(this.engineRunKey(job)) && !this.disposed) await this.sleep(1);
    const current = this.jobs.get(job.id);
    if (current?.status !== "running" || current.failureClass !== "provider-fault" || lane.paused) return;
    const resumed = { ...current, failureClass: null, error: null, updatedAt: this.clock() };
    await this.transition(resumed);
    await this.resumePolling(resumed);
  }

  private rebuildFifo(provider: string): void {
    const lane = this.lane(provider);
    const queued = [...this.jobs.values()]
      .filter((j) => j.provider === provider && j.status === "queued" && !lane.inFlight.has(this.engineRunKey(j)))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    lane.fifo = queued.map((j) => j.id);
  }

  // ---- the outbox protocol (§2.3) ------------------------------------------

  private async runJob(job: Job): Promise<void> {
    if (!this.opts.acquireLocalGpu) return this.runQueuedJob(job);
    const waiting = new AbortController();
    this.submitAborts.set(job.id, waiting);
    let release: (() => void) | undefined;
    try {
      release = await this.opts.acquireLocalGpu(job, waiting.signal, (reason) => {
        const current = this.jobs.get(job.id);
        if (!this.disposed && current?.status === "queued") {
          const updated = { ...current, waitingFor: reason ?? undefined };
          this.jobs.set(job.id, updated);
          this.publishJob(updated);
        }
      });
      if (release) this.gpuReservations.set(this.engineRunKey(job), release);
      if (waiting.signal.aborted || this.disposed || !this.stillQueued(job)) return;
      this.submitAborts.delete(job.id);
      await this.runQueuedJob(job);
    } catch (error) {
      if (!waiting.signal.aborted && !this.disposed && this.stillQueued(job)) {
        await this.terminalize(job, "failed", describeCoordinatorError(error));
      }
    } finally {
      if (this.submitAborts.get(job.id) === waiting) this.submitAborts.delete(job.id);
      const current = this.jobs.get(job.id);
      if (release && (this.disposed || current?.status !== "running" || this.engineRunKey(current) !== this.engineRunKey(job))) this.releaseGpu(job);
    }
  }

  private async runQueuedJob(job: Job): Promise<void> {
    if (this.disposed || this.opts.runtimeReady?.(job) === false) return;
    const client = this.clientFor(job);
    if (!client) {
      await this.terminalize({ ...job, attempt: job.attempt }, "failed", `no client for provider "${job.provider}"`);
      return;
    }
    const key = await this.keyFor(job);
    if (key === null) {
      // Not the job's fault: hold the lane, keep the job queued (R-8 posture).
      await this.transition({ ...job, status: "queued", updatedAt: this.clock() });
      this.lane(job.provider).fifo.unshift(job.id);
      this.pauseLane(job.provider, "credential", "no credential stored for this provider");
      return;
    }
    if (!this.stillQueued(job)) return;

    if (!await this.checkSubmissionStorage(job) || this.disposed || !this.stillQueued(job) || this.lane(job.provider).paused) return;

    let audioInputs: PreparedAudioInput[] | undefined;
    let audioReferences: DispatchVoiceReference[] | undefined;
    let mediaAudioReferences: Array<DispatchVoiceReference & { durationSec: number }> | undefined;
    let imageReferences: DispatchImageReference[] | undefined;
    let voiceReference: DispatchVoiceReference | undefined;
    let designedVoice: { target: string; remoteId: string } | undefined;
    if (job.provider === "google" && typeof job.params.voiceId === "string" && isDesignedVoiceTarget(job.params.voiceId)) {
      try {
        if (!this.opts.readDesignedVoice) throw new Error("Saved voice resolution is unavailable.");
        designedVoice = await this.opts.readDesignedVoice(job.worldId, job.params.voiceId, job.params);
      } catch (error) {
        if (this.stillQueued(job)) await this.terminalize(job, "failed", describeCoordinatorError(error));
        return;
      }
    }
    let videoSource: DispatchVideoSource | undefined;
    let videoReferences: DispatchVideoSource[] | undefined;
    const referencePaths = job.params["references"];
    if (Array.isArray(referencePaths) && referencePaths.length > 0) {
      if (!referencePaths.every((path): path is string => typeof path === "string")) {
        await this.terminalize(job, "failed", "image reference paths are invalid");
        return;
      }
      if (!this.opts.readImageReferences) {
        await this.terminalize(job, "failed", "image reference transport is not configured");
        return;
      }
      try {
        imageReferences = await this.opts.readImageReferences(job.worldId, referencePaths);
      } catch (error) {
        await this.terminalize(
          job,
          "failed",
          describeCoordinatorError(error),
        );
        return;
      }
      if (imageReferences.length !== referencePaths.length || imageReferences.length > 16) {
        await this.terminalize(job, "failed", "not every image reference could be prepared safely");
        return;
      }
      const pins = job.params["generationQuoteReferences"];
      if (pins !== undefined && (!Array.isArray(pins) || pins.length !== referencePaths.length || pins.some((pin, index) =>
        !pin || pin.file !== referencePaths[index] || pin.hash !== createHash("sha256").update(imageReferences![index]!.data).digest("hex")))) {
        await this.terminalize(job, "failed", "Image references changed after generation approval. Prepare a fresh card.");
        return;
      }
    }
    // Clips the bench attached as motion references (issue 852): the same shape as the image
    // list above — world-relative paths journalled, bytes read here — and the same refusals,
    // because a clip that went missing between planning and dispatch would quietly generate
    // against a smaller set than was priced.
    const videoPaths = job.params["videoReferences"];
    if (Array.isArray(videoPaths) && videoPaths.length > 0) {
      if (!videoPaths.every((path): path is string => typeof path === "string")) {
        await this.terminalize(job, "failed", "video reference paths are invalid");
        return;
      }
      if (!this.opts.readVideoReferences) {
        await this.terminalize(job, "failed", "video reference transport is not configured");
        return;
      }
      try {
        videoReferences = await this.opts.readVideoReferences(job.worldId, videoPaths);
      } catch (error) {
        await this.terminalize(
          job,
          "failed",
          describeCoordinatorError(error),
        );
        return;
      }
      if (videoReferences.length !== videoPaths.length) {
        await this.terminalize(job, "failed", "not every video reference could be prepared safely");
        return;
      }
      const pins = job.params.generationQuoteVideoReferences;
      if (pins !== undefined && (!Array.isArray(pins) || pins.length !== videoPaths.length || pins.some((pin, index) =>
        !pin || pin.file !== videoPaths[index] || pin.hash !== createHash("sha256").update(videoReferences![index]!.data).digest("hex")))) {
        await this.terminalize(job, "failed", "Video references changed after generation approval. Prepare a fresh card.");
        return;
      }
    }
    if (job.params["voiceReference"] === true) {
      if (
        job.engine?.source === "user-url" &&
        job.engine.locality !== "local" &&
        job.voiceUploadConfirmedFor !== job.engine.instanceId
      ) {
        await this.terminalize(job, "failed", "the remote voice-upload destination was not explicitly confirmed");
        return;
      }
      const voiceId = job.params["voiceId"];
      if (typeof voiceId !== "string" || voiceId.length === 0) {
        await this.terminalize(job, "failed", "voice reference identity is invalid");
        return;
      }
      if (!this.opts.readVoiceReference) {
        await this.terminalize(job, "failed", "voice reference transport is not configured");
        return;
      }
      // A hosted reader's clip read can create a slot on the vendor's account (SPEC-046 R-13),
      // so it takes the job's cancellation like reference preparation does: a cancel or a
      // shutdown while the save is pending aborts the call rather than letting the recording
      // leave and a slot bill after the person said stop (codex on PR 1153).
      const reading = new AbortController();
      this.submitAborts.set(job.id, reading);
      try {
        voiceReference = await this.opts.readVoiceReference(job.worldId, job.provider, job.model, voiceId, reading.signal);
        if (job.provider === "ming" && job.params["voiceClipHash"] !== mingReferenceHash(voiceReference)) throw new Error("This Ming voice reference changed after it was queued. Prepare the reading again.");
      } catch (error) {
        if (!this.disposed && !this.cancelling.has(job.id) && this.stillQueued(job)) {
          const message = describeCoordinatorError(error);
          // A hosted reader's clip read talks to the vendor before submit, so a revoked key
          // shows up here first: the job was never wrong, the credential was (R-8). Back to
          // queued behind a paused lane, as a submit's credential fault is — not a failed job
          // per queued read (codex on PR 1156).
          const klass = classifyError(error);
          if (klass === "provider-fault") {
            await this.transition({ ...job, status: "queued", failureClass: "provider-fault", error: message, updatedAt: this.clock() });
            this.lane(job.provider).fifo.unshift(job.id);
            this.pauseLane(job.provider, "fault", message);
            return;
          }
          // A busy vendor met before submit — a full pool on the listing, the slot save the probe
          // saw answer 429 — is the same bounded backoff a submit gets. The retry counts as an
          // attempt so the bound holds; nothing was sent, so nothing is held for reconciliation.
          if (klass === "transient") {
            if (isRateLimit(error)) this.noteRateLimit(job.provider);
            const attempt = job.attempt + 1;
            if (attempt >= this.maxAttempts) {
              await this.terminalize(job, "failed", `gave up after ${attempt} attempts: ${message}`, undefined, klass);
              return;
            }
            await this.transition({ ...job, status: "queued", attempt, failureClass: klass, error: message, updatedAt: this.clock() });
            const lane = this.lane(job.provider);
            lane.notBefore.set(job.id, Date.now() + backoffMs(attempt, this.backoffBaseMs, this.backoffCapMs, this.rng));
            lane.fifo.push(job.id);
            return;
          }
          await this.terminalize(job, "failed", message);
        }
        return;
      } finally {
        if (this.submitAborts.get(job.id) === reading) this.submitAborts.delete(job.id);
      }
      if (this.disposed || !this.stillQueued(job)) return;
    }
    // The footage a continuation extends, resolved last of the three (SPEC-019 R-50). A failure
    // here is terminal rather than a lane pause: the predecessor is named on the job and cannot
    // become resolvable by waiting, and a continuation that silently fell back to generating from
    // scratch would be the exact "looks implemented" failure this capability was built out of.
    if (typeof job.params["continuedFrom"] === "string") {
      if (!this.opts.readVideoSource) {
        await this.terminalize(job, "failed", "continuation transport is not configured");
        return;
      }
      try {
        const clip = await this.opts.readVideoSource(job);
        // The same predecessor, two wire positions (issue 852): an extend route reads it as the
        // footage being continued, and a row with no such route carries it as the first motion
        // reference — `taskMode: "continue"` is what the compiler writes for the former and
        // nothing else, so its absence beside `continuedFrom` is the carry.
        if (job.params["taskMode"] === "continue") videoSource = clip;
        else videoReferences = [clip, ...(videoReferences ?? [])];
      } catch (error) {
        await this.terminalize(
          job,
          "failed",
          describeCoordinatorError(error),
        );
        return;
      }
    }
    if (!this.stillQueued(job)) return;

    if (job.params.audioReferences !== undefined) {
      try {
        if (!this.opts.readAudioReferences) throw new Error("Audio reference transport is not configured.");
        audioReferences = await this.opts.readAudioReferences(job);
      } catch (error) {
        await this.terminalize(job, "failed", describeCoordinatorError(error));
        return;
      }
      if (!this.stillQueued(job)) return;
    }

    if (job.capability === "voice-conversion") {
      try {
        if (!this.opts.readAudioInputs) throw new Error("Performance conversion input transport is not configured.");
        audioInputs = await this.opts.readAudioInputs(job);
      } catch (error) {
        await this.terminalize(job, "failed", describeCoordinatorError(error));
        return;
      }
      if (!this.stillQueued(job)) return;
    }

    // Host preparation has no provider side effect. Keep it on the queued side of the outbox
    // boundary, and let cancellation terminate its bounded encoder before any submission.
    if (this.opts.prepareReferences) {
      const preparing = new AbortController();
      this.submitAborts.set(job.id, preparing);
      try {
        const prepared = await this.opts.prepareReferences(job, videoReferences ?? [], preparing.signal);
        videoReferences = prepared.videos;
        mediaAudioReferences = prepared.audio;
      } catch (error) {
        if (!this.disposed && !this.cancelling.has(job.id) && this.stillQueued(job)) await this.terminalize(job, "failed", error instanceof Error ? error.message : "Reference preparation failed.");
        return;
      } finally { if (this.submitAborts.get(job.id) === preparing) this.submitAborts.delete(job.id); }
      if (this.disposed || !this.stillQueued(job)) return;
    } else if (job.params.referenceMedia !== undefined) {
      await this.terminalize(job, "failed", "Multimedia reference preparation is unavailable.");
      return;
    }

    if (this.disposed || !this.stillQueued(job) || this.opts.runtimeReady?.(job) === false) return;

    try {
      await this.opts.beforeSubmit?.(job);
      const pricedModel = job.capability === "voice-tts" ? this.opts.speechModel?.(job.provider, job.model) : undefined;
      if (pricedModel?.pricing.kind === "perToken" && !job.speechQuote) throw new Error("Speech needs a fresh token quote before reading.");
      // A read drawn from a free credit asked nothing; once the author says the key is paid, it
      // must be asked about again rather than sent on the paid key unasked (design turn 182).
      if (job.speechQuote?.plan === "free-credit" && pricedModel?.speechPlan !== "free-credit") throw new Error("Speech pricing changed. Review the new quote before reading.");
      if (job.speechQuote?.unit === "token") {
        const model = this.opts.speechModel?.(job.provider, job.model);
        if (!model || !speechQuoteIsCurrent(job.speechQuote, this.clock())) throw new Error("Speech quote expired. Review the new price before reading.");
        const current = speechQuoteFor(model, job, this.clock());
        if (current.rateVersion !== job.speechQuote.rateVersion || current.authorisedMicroUsd > job.speechQuote.authorisedMicroUsd) {
          throw new Error("Speech pricing changed. Review the new quote before reading.");
        }
      }
    }
    catch (error) {
      if (this.stillQueued(job)) await this.terminalize(job, "failed", error instanceof Error ? error.message : "Dispatch authorization failed.");
      return;
    }
    if (this.disposed || !this.stillQueued(job)) return;
    const planLimit = usesCodexImagePlan(job) ? this.planLimits.get(job.provider) : undefined;
    if (planLimit && (planLimit.resetsAt === null || planLimit.resetsAt > this.now())) {
      await this.terminalize(job, "failed", `${planLimit.message} · not submitted`, undefined, "terminal");
      return;
    }
    // The rest of a batch once a free tier has refused for the day. On 2026-10-02 every block of
    // a chapter and two page reads went to Google to meet the same refusal. Failed rather than
    // held: a held read would sit in the journal for hours, resume unasked after the reset — on
    // a key the author may meanwhile have said is paid — and leave the reader at `reading…`
    // until then. Failed, the batch's own stop runs (a page read cancels the rest, a chapter or
    // a book ends) and the free-limit stop offers the shipped narrator at once. Only reads quoted
    // free are held to it: a paid read is not the free tier's to refuse.
    const used = job.speechQuote?.plan === "free-plan" ? this.freeLimitFor(job.provider, job.model) : null;
    if (used !== null) {
      await this.terminalize(job, "failed", `${freeLimitReason({ allowed: used.limit ?? 0, resetsAt: used.resetsAt })} · not sent`, undefined, "terminal");
      return;
    }
    // Preparation and authorization may have taken time or written media. Recheck before the
    // outbox flush; an earlier headroom observation is not a lasting grant.
    if (!await this.checkSubmissionStorage(job) || this.disposed || !this.stillQueued(job) || this.lane(job.provider).paused) return;
    // Persist the physical call before I/O. A crash may overcount one authorized call, but the
    // journal can never undercount requests that may have reached a paid provider.
    const submitting: Job = {
      ...job,
      status: "submitting",
      attempt: job.attempt + 1,
      error: null,
      submissionRejected: undefined,
      providerResultKind: undefined,
      resultReceiptId: ulid(),
      updatedAt: this.clock(),
    };
    await this.transition(submitting);
    if (this.disposed) return;
    if (this.cancelling.has(job.id) || !this.stillSubmitting(submitting)) return;

    const submitAbort = new AbortController();
    this.submitAborts.set(job.id, submitAbort);
    if (this.jobs.get(job.id)?.status !== "submitting") {
      this.submitAborts.delete(job.id);
      return;
    }
    try {
      let topview: TopviewSubmission | undefined;
      if (job.provider === "topview") {
        try {
          if (!this.opts.prepareTopview || submitting.attempt !== 1) throw new Error("Approve a fresh Take Score.");
          topview = await this.opts.prepareTopview(submitting);
        } catch (error) {
          if (this.stillSubmitting(submitting)) await this.terminalize({ ...submitting, submissionRejected: true }, "failed",
            error instanceof Error ? error.message : "Review the Topview request again.", undefined, "terminal");
          return;
        }
        if (this.disposed || submitAbort.signal.aborted || !this.stillSubmitting(submitting)) return;
      }
      // ③ the point of uncertainty.
      const accepted = await client.submit(
        key,
        {
          model: job.model,
          capability: job.capability,
          signal: submitAbort.signal,
          ...(topview ? { topview } : {}),
          params: providerParams(job.params),
          ...(job.packModel ? { packModel: job.packModel } : {}),
          ...(isPackRecipe(job.model) ? { packRecipe: this.opts.packRecipe?.(job.model) } : {}),
          ...(designedVoice ? { designedVoice } : {}),
          ...(job.target.kind === "voice-design" ? { voiceDesign: true as const } : {}),
          ...(imageReferences ? { imageReferences } : {}),
          ...(audioReferences ? { audioReferences } : {}),
          ...(mediaAudioReferences ? { mediaAudioReferences } : {}),
          ...(audioInputs ? { audioInputs } : {}),
          ...(voiceReference ? { voiceReference } : {}),
          ...(videoSource ? { videoSource } : {}),
          ...(videoReferences ? { videoReferences } : {}),
          ...(job.provider === "martllm" ? { maxCostMicroUsd: job.estimatedMicroUsd } : {}),
          ...(client.declarations.supportsIdempotencyKey ? { idempotencyKey: job.idempotencyKey } : {}),
          // What this job IS, frozen before it was journalled (R-15). Carried unconditionally:
          // a client that does not use it ignores it, and one that does can refuse a graph that
          // is no longer the one the job was accepted as.
          ...(job.recipe !== undefined ? { recipe: job.recipe } : {}),
        },
        { jobId: job.id, attempt: submitting.attempt, model: job.model },
      ).catch(async (error: unknown): Promise<Awaited<ReturnType<DispatchClient["submit"]>>> => {
        if (!job.imageService || !client.lookupByKey || submitAbort.signal.aborted ||
            (error as { submissionRejected?: boolean } | null)?.submissionRejected) throw error;
        const found = await client.lookupByKey(key, job.idempotencyKey,
          { jobId: job.id, attempt: submitting.attempt, model: job.model });
        if (!found) throw error;
        return found;
      });
      if (this.disposed) return; // killed between accept and the record landing → reconciliation
      if (this.jobs.get(job.id)?.status === "cancelled") {
        // Cancelled while the submit was in flight: cancel remotely, never resurrect (§2.10).
        await client.cancel(key, accepted.remoteId, { jobId: job.id, attempt: submitting.attempt, model: job.model }).catch(() => {});
        return;
      }
      // A lifecycle replacement can requeue this job while submit is in flight. The accepted id
      // belongs to the retired process; never let its late response resurrect the old run over
      // the durable queued row for the replacement process.
      if (!this.stillSubmitting(submitting)) return;
      const usage = SpeechUsageSchema.safeParse(accepted.speechUsage);
      const reported = typeof accepted.costMicroUsd === "number" && Number.isFinite(accepted.costMicroUsd) && accepted.costMicroUsd >= 0
        && Number.isSafeInteger(Math.round(accepted.costMicroUsd)) ? Math.round(accepted.costMicroUsd) : undefined;
      const completedSubmission: Job = { ...submitting, providerJobId: accepted.remoteId,
        resultReceiptId: submitting.resultReceiptId,
        providerResultKind: accepted.artifacts !== undefined ? "inline" : "remote",
        ...(usage.success ? { speechUsage: usage.data } : {}),
        ...(client.declarations.reportsCost && reported !== undefined ? { providerCostMicroUsd: reported } : {}) };
      // Capture the accepted facts before cancellation can discard the response. Cancellation
      // owns the terminal row and merges these facts without reviving the job.
      this.acceptedSubmissions.set(job.id, completedSubmission);
      if (this.cancelling.has(job.id)) {
        await client.cancel(key, accepted.remoteId, { jobId: job.id, attempt: submitting.attempt, model: job.model }).catch(() => {});
        return;
      }
      // Usage must survive artifact landing failure and restart, just as the audio does.
      if (usage.success || completedSubmission.providerCostMicroUsd !== undefined || completedSubmission.providerResultKind === "inline") {
        try { await this.persistUsage(completedSubmission); }
        catch (error) {
          if (accepted.artifacts === undefined) throw error;
          // The pre-submit row already flushed this response's nonce. Preserve its exact bytes
          // and usage in that nonce's private receipt despite an unavailable accepted-facts append.
          this.artifactAuditHeld.add(job.id);
        }
      }
      if (this.disposed || this.cancelling.has(job.id) || !this.stillSubmitting(completedSubmission)) return;
      if (accepted.error !== undefined) {
        await this.terminalize(completedSubmission, "failed", accepted.error, accepted.costMicroUsd, "terminal");
        return;
      }
      if (accepted.artifacts) {
        if (!await this.retainCompletedResult(completedSubmission, accepted.artifacts)) return;
        await this.landDurableInline(
          completedSubmission,
          client,
          key,
          accepted.artifacts,
        );
        return;
      }
      // ④ the uncertainty closes.
      const running: Job = { ...completedSubmission, status: "running", updatedAt: this.clock() };
      await this.transition(running);
      this.acceptedSubmissions.delete(job.id);
      this.noteSuccess(job.provider);
      await this.pollToTerminal(running, client, key, true);
    } catch (err) {
      if (this.disposed) return;
      // Cancelled by the user, or being cancelled right now: the abort IS the error, and `cancel()`
      // owns the terminal row. Never let it reach handleSubmitError.
      if (this.cancelling.has(job.id) || this.jobs.get(job.id)?.status === "cancelled") return;
      // Once acceptance was witnessed, local persistence/finalization failure cannot enter
      // submit retry. A saved result may already exist even if a journal append rejected.
      if (this.acceptedSubmissions.has(job.id)) return;
      if (!this.stillSubmitting(submitting)) return;
      await this.handleSubmitError(submitting, client, err);
    } finally {
      if (!this.cancelling.has(job.id) && !this.artifactAuditHeld.has(job.id)) this.acceptedSubmissions.delete(job.id);
      if (this.submitAborts.get(job.id) === submitAbort) this.submitAborts.delete(job.id);
    }
  }

  private async checkSubmissionStorage(job: Job): Promise<boolean> {
    if (this.opts.checkStorageBeforeSubmission?.() === false) { this.storageWaiting(job, "submission"); return true; }
    const check = this.opts.artifactSpace?.checkSubmission;
    if (!check) { this.storageWaiting(job, "submission"); return true; }
    const checking = new AbortController(); this.submitAborts.set(job.id, checking);
    this.checkingStorage(job);
    try {
      const directories = [{ directory: join(dirname(this.opts.journalPath), "inline-artifacts"), role: "working-files" as const }];
      if (job.landing) {
        let failure: unknown;
        const available = await this.opts.landInWorld(job.worldId, async (worldDir, assertOwnership) => {
          try {
            checking.signal.throwIfAborted(); await assertOwnership?.();
            await check.call(this.opts.artifactSpace, [...directories,
              { directory: join(worldDir, ".staging"), role: "generated-media" },
              { directory: join(worldDir, job.landing!.dir), role: "generated-media" },
            ], checking.signal);
            checking.signal.throwIfAborted(); await assertOwnership?.();
          } catch (error) { failure = error; throw error; }
        });
        if (failure) throw failure;
        if (!available) throw new SubmissionStorageHeld(undefined, { code: "destination-unavailable", roles: ["generated-media"] });
      } else await check.call(this.opts.artifactSpace, directories, checking.signal);
      this.storageWaiting(job, "submission");
      return !this.disposed && !checking.signal.aborted && this.stillQueued(job) && !this.lane(job.provider).paused;
    } catch (error) {
      if (this.disposed || checking.signal.aborted || !this.stillQueued(job)) return false;
      const held = error instanceof SubmissionStorageHeld ? error : new SubmissionStorageHeld();
      // Unverified is not short (owner, 2026-11-02; SPEC-062 R-5 amendment). A check that could
      // not confirm capacity or accounting held work for as long as its probe stayed unavailable
      // (#2239: twelve holds in an evening on a disk with 38 GB free, each cleared only by a
      // restart), so it now warns and submits. A measured shortage or a lost destination still
      // holds, and the result's own landing reservation still protects the write itself.
      if (unverifiedStorage(held)) {
        this.storageAdvisory(job, held);
        return !this.disposed && this.stillQueued(job) && !this.lane(job.provider).paused;
      }
      this.storageWaiting(job, "submission", held);
      const message = held.message;
      const current = this.jobs.get(job.id)!;
      if (current.error !== message) {
        // This is observation, like progress: the queued identity/attempt already flushed.
        // Reporting a full app disk must not require another journal write. Restart rechecks
        // capacity; this presentation neither authorizes I/O nor changes durable job status.
        const waiting = { ...current, error: message, updatedAt: this.clock() };
        this.jobs.set(job.id, waiting); this.publishJob(waiting);
      }
      if (!this.disposed && this.stillQueued(job)) this.lane(job.provider).notBefore.set(job.id, Date.now() + (this.opts.submissionStorageRetryMs ?? 30_000));
      return false;
    } finally { if (this.submitAborts.get(job.id) === checking) this.submitAborts.delete(job.id); }
  }

  private async handleSubmitError(job: Job, client: DispatchClient, err: unknown): Promise<void> {
    // A payment refusal on a read the author priced free is the evidence the key is paid
    // (design turn 182): said on the read, terminal — a paused lane would leave the reader
    // waiting on a plan only the author can correct — and recorded so later reads are priced.
    if (job.speechQuote?.plan === "free-plan" && typeof err === "object" && err !== null && (err as { paymentRequired?: unknown }).paymentRequired === true) {
      this.opts.onFreePlanBilled?.(job);
      await this.terminalize(job, "failed", `${GOOGLE_BILLED} · key looks paid (${describeCoordinatorError(err)})`, undefined, "terminal");
      return;
    }
    const message = describeCoordinatorError(err);
    const klass: FailureClass = classifyError(err);
    if (usesCodexImagePlan(job) && typeof err === "object" && err !== null && (err as { planLimit?: unknown }).planLimit === true) {
      const said = (err as { resetsAt?: unknown }).resetsAt;
      const reset = typeof said === "string" ? Date.parse(said) : NaN;
      this.planLimits.set(job.provider, { message, resetsAt: Number.isFinite(reset) ? reset : null });
      await this.terminalize(job, "failed", message, undefined, "terminal");
      return;
    }
    // A daily limit, free or paid, is the key's, not the lane's pace: it must not slow other reads.
    const freeLimit = typeof err === "object" && err !== null && (err as { freeLimit?: unknown }).freeLimit === true;
    const dailyLimit = freeLimit || (typeof err === "object" && err !== null && (err as { dailyLimit?: unknown }).dailyLimit === true);
    if (isRateLimit(err) && !dailyLimit) this.noteRateLimit(job.provider);
    if (freeLimit) this.noteFreeLimit(job, err);
    const local = (PROVIDERS as Record<string, { local: boolean } | undefined>)[job.provider]?.local === true;
    const submissionRejected =
      typeof err === "object" && err !== null && (err as { submissionRejected?: unknown }).submissionRejected === true;
    if (submissionRejected && job.provider === "topview") {
      await this.terminalize({ ...job, submissionRejected }, "failed", message, undefined, "terminal");
      return;
    }
    if (submissionRejected && klass === "terminal") {
      // A witnessed request/content rejection is terminal. A witnessed 429 still takes the
      // transient branch below, and a credential fault returns to queued behind a paused lane.
      // A 5xx never reaches this branch: a response alone does not prove paid work was rejected.
      await this.terminalize(job, "failed", message, undefined, klass);
      return;
    }
    // ACE persists songs outside the app. A lost POST response can already mean a
    // complete song in its library, even though another attempt would cost no money.
    const noSafeRetry = (local === false || job.provider === "acemusic") && (!client.declarations.supportsIdempotencyKey || client.declarations.holdUncertainSubmit);
    if (!submissionRejected && (job.imageService || noSafeRetry)) {
      const detail = job.provider === "topview" && err instanceof Error && "topviewCode" in err
        ? topviewProblem(err.topviewCode) : undefined;
      await this.holdForUser(job, klass, detail);
      if (klass === "provider-fault") this.pauseLane(job.provider, "fault", message);
      return;
    }
    switch (klass) {
      case "provider-fault": {
        // The job was never wrong — the credential was (R-8). Back to queued, lane paused.
        await this.transition({
          ...job,
          status: "queued",
          failureClass: klass,
          submissionRejected,
          error: message,
          updatedAt: this.clock(),
        });
        this.lane(job.provider).fifo.unshift(job.id);
        this.pauseLane(job.provider, "fault", message);
        return;
      }
      case "offline": {
        this.busySince.delete(job.id);
        if (spentAttempts(job) >= this.maxAttempts) {
          await this.terminalize(job, "failed", `gave up after ${spentAttempts(job)} attempts: ${message}`, undefined, klass);
          return;
        }
        await this.transition({
          ...job,
          status: "queued",
          failureClass: klass,
          submissionRejected,
          error: message,
          updatedAt: this.clock(),
        });
        this.lane(job.provider).fifo.unshift(job.id);
        this.pauseLane(job.provider, "offline", "offline — jobs stay queued and resume with connectivity");
        return;
      }
      case "transient": {
        const patience = local ? declaredPatience(err) : null;
        if (patience !== null) {
          await this.waitOutBusy(job, klass, message, submissionRejected, patience);
          return;
        }
        this.busySince.delete(job.id);
        if (spentAttempts(job) >= this.maxAttempts) {
          // The class the queue retried on is the class the failed row keeps: an exhausted
          // transient reads `came back dark · Retry` (SPEC-036 R-18), and re-reading the wrapped
          // message would lose a class that was only ever declared on the error object (#692).
          await this.terminalize(job, "failed", `gave up after ${spentAttempts(job)} attempts: ${message}`, undefined, klass);
          return;
        }
        await this.transition({
          ...job,
          status: "queued",
          failureClass: klass,
          submissionRejected,
          error: message,
          updatedAt: this.clock(),
        });
        const lane = this.lane(job.provider);
        const wait = backoffMs(job.attempt, this.backoffBaseMs, this.backoffCapMs, this.rng);
        // The gate is the job's own (nextDispatchable), and the pump that follows this return
        // arms the wakeup for it; a timer armed here for the whole backoff used to outrank the
        // lane's interval wakeup and hold every ready sibling. A 429 is deliberately not pushed
        // onto the lane-wide gate as well: noteRateLimit has already widened the lane's interval
        // (R-10), which is the lane's answer to it, and this backoff is the job's.
        lane.notBefore.set(job.id, Date.now() + wait);
        lane.fifo.push(job.id);
        return;
      }
      case "terminal": {
        await this.terminalize(job, "failed", message);
        return;
      }
    }
  }

  /**
   * A local engine refused for want of room and said the condition clears by itself: re-check
   * on backoff until its patience runs out, rather than for the attempt bound.
   *
   * The bound is four attempts on a one-second backoff — about twelve seconds, each attempt
   * including the client's own two-second wait after `/free`. On 2026-10-01 that was not long
   * enough three ways: an engine still putting the last run's models down (free graphics memory
   * climbing from 1.1 to 6.3 GB across the four attempts, just short), an H3 job queued straight
   * after a direct engine run, and another program briefly holding RAM. Each would have gone
   * through tens of seconds later.
   *
   * The wait is spent queued, with the job's own gate, so the lane and the card are free in
   * between and a crash leaves a queued job rather than one in `submitting`. Only a local
   * provider's declaration is believed: the refusal happened before `/prompt`, so nothing was
   * sent, and a cloud request that may have been taken must never be retried for minutes. The
   * refusals are recorded on the job (`busyRefusals`) so they never spend the attempts an
   * ordinary transient is bounded by, and a machine still short when the window ends fails
   * with the client's own words, Retry still live.
   */
  private async waitOutBusy(job: Job, klass: FailureClass, message: string, submissionRejected: boolean, patience: number): Promise<void> {
    const now = this.now();
    const since = this.busySince.get(job.id) ?? now;
    const refusals = (job.busyRefusals ?? 0) + 1;
    const waited = now - since;
    if (waited >= patience) {
      await this.terminalize({ ...job, busyRefusals: refusals }, "failed", `gave up after waiting ${describeWait(waited)}: ${message}`, undefined, klass);
      return;
    }
    this.busySince.set(job.id, since);
    const queued: Job = {
      ...job,
      status: "queued",
      busyRefusals: refusals,
      failureClass: klass,
      submissionRejected,
      error: message,
      updatedAt: this.clock(),
    };
    if (!(await this.transition(queued)) || this.disposed) return;
    // The last check lands on the window's end rather than past it: the backoff grows towards
    // its cap, and a machine that frees up at the deadline should not be refused a cap early.
    const wait = Math.max(0, Math.min(backoffMs(refusals, this.backoffBaseMs, this.backoffCapMs, this.rng), patience - waited));
    const lane = this.lane(job.provider);
    lane.notBefore.set(job.id, Date.now() + wait);
    lane.fifo.push(job.id);
    // Said on the row, which is otherwise a silent queued job for up to the whole window.
    // Memory only, like the graphics-card wait: the next transition clears it.
    const current = this.jobs.get(job.id);
    if (current?.status !== "queued") return;
    const waiting: Job = { ...current, waitingFor: "Waiting for free memory" };
    this.jobs.set(job.id, waiting);
    this.publishJob(waiting);
  }

  private async pollToTerminal(job: Job, client: DispatchClient, key: string, reserved = false): Promise<void> {
    if (!reserved && this.opts.acquireLocalGpu) {
      const abort = new AbortController();
      const runKey = this.engineRunKey(job);
      this.submitAborts.set(job.id, abort);
      this.pendingGpuReservations.add(runKey);
      let release: (() => void) | undefined;
      try {
        try {
          release = this.gpuReservations.get(runKey) ?? await this.opts.acquireLocalGpu(job, abort.signal, () => {});
        } catch (error) {
          // Never strand an accepted ACE session behind a failed cold start after restart.
          // Resuming this lane polls the original id, and cannot submit a second song.
          if (job.provider !== "acemusic") throw error;
          if (!abort.signal.aborted && !this.disposed && this.stillPolling(job) && !this.cancelling.has(job.id)) {
            const message = describeCoordinatorError(error);
            await this.transition({ ...job, failureClass: "provider-fault", error: message, updatedAt: this.clock() });
            this.pauseLane(job.provider, "fault", message);
          }
          return;
        }
        if (release) this.gpuReservations.set(runKey, release);
        this.pendingGpuReservations.delete(runKey);
        if (!abort.signal.aborted && !this.disposed) await this.pollToTerminal(job, client, key, true);
      } finally {
        this.pendingGpuReservations.delete(runKey);
        if (this.submitAborts.get(job.id) === abort) this.submitAborts.delete(job.id);
        if (release && (this.disposed || !this.stillPolling(job))) this.releaseGpu(job);
      }
      return;
    }
    let current = job;
    // The wait lengthens while nothing changes and resets on news (`nextPollDelay`).
    let delay = this.pollIntervalMs, newsAt = this.now(), lastState: string | undefined;
    for (;;) {
      if (this.disposed) return;
      if (!this.stillPolling(current)) return;
      let poll;
      try {
        poll = await client.poll(key, current.providerJobId!, { jobId: job.id, attempt: job.attempt, model: job.model });
        if (job.provider === "topview" && poll.costCreditMicros !== undefined) {
          const decision = TopviewDecisionSchema.parse(job.params.topviewDecision);
          poll.costMicroUsd = topviewLedgerCost(poll.costCreditMicros, decision.approval.microUsdPerCredit);
          current = { ...current, providerCostCreditMicros: poll.costCreditMicros };
        }
      } catch (err) {
        if (this.disposed) return;
        const klass = classifyError(err);
        if (klass === "provider-fault") {
          // Keep the job running (the remote work exists); pause the lane for new work.
          const message = describeCoordinatorError(err);
          current = { ...current, failureClass: klass, error: message, updatedAt: this.clock() };
          await this.transition(current);
          this.pauseLane(job.provider, "fault", message);
          return;
        }
        // Transient/offline/unknown poll noise: keep polling — never resubmit (R-5).
        delay = nextPollDelay(this.pollIntervalMs, delay, this.now() - newsAt);
        await this.sleep(delay);
        continue;
      }
      if (this.disposed) return;
      if (this.cancelling.has(job.id) || !this.stillPolling(current)) return;
      const usage = SpeechUsageSchema.safeParse(poll.speechUsage);
      if (usage.success) {
        const merged = { ...current.speechUsage, ...Object.fromEntries(Object.entries(usage.data).filter(([, value]) => value !== undefined)) };
        if (merged.inputTextTokens !== current.speechUsage?.inputTextTokens || merged.outputAudioTokens !== current.speechUsage?.outputAudioTokens) {
          current = { ...current, speechUsage: merged };
          await this.persistUsage(current);
          if (this.disposed || this.cancelling.has(job.id) || !this.stillPolling(current)) return;
        }
      }
      if (poll.state === "succeeded") {
        if (poll.engineSec === undefined) this.engineSeconds.delete(job.id);
        else this.engineSeconds.set(job.id, poll.engineSec);
        const cost = poll.costMicroUsd, rounded = typeof cost === "number" ? Math.round(cost) : NaN;
        if (client.declarations.reportsCost && typeof cost === "number" && Number.isFinite(cost) && Number.isSafeInteger(rounded) && rounded >= 0 && current.providerCostMicroUsd !== rounded) {
          current = { ...current, providerCostMicroUsd: rounded }; await this.persistUsage(current);
          if (this.disposed || this.cancelling.has(job.id) || !this.stillPolling(current)) return;
        }
        await this.landAndSucceed(current, client, key, poll.costMicroUsd);
        return;
      }
      if (poll.state === "failed") {
        const message = poll.error ?? "the provider reported failure";
        const klass = classifyError(message);
        if (klass === "provider-fault") {
          // This is a terminal verdict for remote work that actually ran, not submit uncertainty.
          // Reusing the job would discard a reported charge and later ledger only the replacement.
          this.pauseLane(job.provider, "fault", message);
          await this.terminalize(current, "failed", message, poll.costMicroUsd, klass);
          return;
        }
        await this.terminalize(current, "failed", message, poll.costMicroUsd);
        return;
      }
      if (poll.state === "cancelled") {
        await this.terminalize({...current, cancellationUncertain: false}, "cancelled", null, poll.costMicroUsd);
        return;
      }
      // Only when it actually moved: a poll that sees the same step as the last one is not news,
      // and re-emitting it would put a frame on the wire per poll rather than per step.
      const step = poll.step ?? null;
      const held = this.jobs.get(job.id)?.step ?? null;
      const moved = JSON.stringify(step) !== JSON.stringify(held);
      if (moved) {
        this.progressed(this.jobs.get(job.id) ?? current, step);
      }
      if (moved || poll.state !== lastState) newsAt = this.now();
      lastState = poll.state;
      delay = nextPollDelay(this.pollIntervalMs, delay, this.now() - newsAt);
      await this.sleep(delay);
    }
  }

  private stillPolling(job: Job): boolean {
    const current = this.jobs.get(job.id);
    return current?.status === "running" &&
      current.providerJobId === job.providerJobId &&
      current.attempt === job.attempt &&
      this.engineRunKey(current) === this.engineRunKey(job);
  }

  private releaseGpu(job: Job): void {
    const key = this.engineRunKey(job);
    const release = this.gpuReservations.get(key);
    this.gpuReservations.delete(key);
    release?.();
  }

  private async reserveHeldGpu(job: Job): Promise<void> {
    // A paused ACE job is a saved session reference. Only an explicit resume may start its model.
    if (job.provider === "acemusic") return;
    if (!this.opts.acquireLocalGpu || !this.stillPolling(job)) return;
    const abort = new AbortController();
    const runKey = this.engineRunKey(job);
    this.submitAborts.set(job.id, abort);
    this.pendingGpuReservations.add(runKey);
    try {
      const release = await this.opts.acquireLocalGpu(job, abort.signal, () => {});
      if (!release) return;
      if (this.disposed || !this.stillPolling(job)) release();
      else this.gpuReservations.set(runKey, release);
    } finally {
      this.pendingGpuReservations.delete(runKey);
      if (this.submitAborts.get(job.id) === abort) this.submitAborts.delete(job.id);
    }
  }

  // ---- artifacts (§2.9) ----------------------------------------------------

  private artifactSignal(job: Job): AbortSignal {
    const key = `${this.engineRunKey(job)}|${job.attempt}`;
    let abort = this.artifactAborts.get(key);
    if (!abort) { abort = new AbortController(); this.artifactAborts.set(key, abort); }
    if (this.disposed || this.cancelling.has(job.id) || !this.stillActiveRun(job)) abort.abort();
    return abort.signal;
  }

  /** Accepted facts are already durable. Retry only these exact bytes, never provider work.
   * A rejected disk append is not evidence that the result or a charge did not exist. */
  private async retainCompletedResult(job: Job, artifacts: DispatchArtifact[], admittedSettings?: ArtifactTransferSettings): Promise<boolean> {
    const signal = this.artifactSignal(job);
    // Callers have witnessed a complete inline response or terminal success plus retrieval
    // of every result byte. Only local storage remains: holding inference here would block
    // unrelated engines indefinitely on a full disk. The next GPU owner still performs its
    // normal unload/handover; result bytes, storage leases and accounting stay with this job.
    if (!signal.aborted && this.stillActiveRun(job)) this.releaseGpu(job);
    // An empty response has no result bytes. Its durable job/usage facts cannot stand in for
    // a missing media result on restart (notably inline-only speech and voice creation).
    if (artifacts.length === 0) return !signal.aborted && this.stillActiveRun(job);
    while (!signal.aborted && !this.disposed && this.stillActiveRun(job)) {
      this.checkingStorage(job);
      try { await this.artifactFiles.save(job, artifacts, signal, admittedSettings); this.storageWaiting(job, "result"); return !signal.aborted && this.stillActiveRun(job); }
      catch (error) {
        if (signal.aborted || this.disposed || !this.stillActiveRun(job)) return false;
        this.storageWaiting(job, "result", error);
        const detail = error instanceof ArtifactStorageHeld || error instanceof ArtifactCheckpointInvalid ? error.message
          : "The provider completed; saving its result is waiting for local storage or folder access. No generation was repeated.";
        const current = this.jobs.get(job.id)!;
        if (current.error !== detail || current.status !== "running") {
          const held: Job = { ...current, ...job, status: "running", error: detail, updatedAt: this.clock() };
          if (!this.artifactAuditHeld.has(job.id)) {
            try { await this.transition(held); }
            catch { this.artifactAuditHeld.add(job.id); }
          }
          if (this.artifactAuditHeld.has(job.id) && !this.disposed && !this.cancelling.has(job.id)) {
            this.jobs.set(job.id, held); this.publishJob(held);
          }
        }
        await this.sleep(this.opts.artifactRetryMs ?? 30_000, signal);
      }
    }
    return false;
  }

  private async readInlineArtifacts(job: Job): Promise<DurableInlineArtifacts | null> {
    return this.artifactFiles.read(job, this.artifactReadAbort.signal);
  }

  private async landDurableInline(
    job: Job,
    client: DispatchClient,
    key: string,
    artifacts: DispatchArtifact[],
  ): Promise<void> {
    await this.landAndSucceed(job, client, key, job.providerCostMicroUsd, artifacts);
    const settled = this.jobs.get(job.id);
    if (settled?.status === "succeeded" && settled.landedFiles?.length && (!settled.finalization || settled.finalization.status === "complete")) await this.artifactFiles.removeFiled(settled);
  }

  private async landAndSucceed(
    job: Job,
    client: DispatchClient,
    key: string,
    costMicroUsd: number | undefined,
    suppliedArtifacts?: DispatchArtifact[],
    fetchAttempt = 1,
  ): Promise<void> {
    // A verified legacy inline receipt remains authoritative until filing succeeds. Minting
    // a nonce here without migrating supplied bytes would hide it on the next restart.
    if (!job.resultReceiptId && job.landing && suppliedArtifacts === undefined) {
      job = { ...job, resultReceiptId: ulid() };
      await this.persistUsage(job); // Legacy accepted work gains a durable local receipt identity, never another submit.
    }
    let landed: string[] = [];
    if (job.landing) {
      let artifacts: DispatchArtifact[];
      const transferSettings = ArtifactTransferSettingsSchema.parse(this.opts.artifactTransferSettings?.() ?? {});
      try {
        artifacts = suppliedArtifacts ?? (await client.fetchArtifacts(key, job.providerJobId!, { jobId: job.id, attempt: job.attempt, model: job.model }, { signal: this.artifactSignal(job), transferSettings }));
      } catch (err) {
        if (this.disposed || !this.stillActiveRun(job)) return;
        if (err && typeof err === "object" && "artifactRetrievalHeld" in err && err.artifactRetrievalHeld === true) {
          this.artifactLimitHeld.add(job.id);
          // A supported-receipt ceiling cannot be repaired by repeatedly downloading the
          // same oversized result. Keep its durable remote identity; no poll/submit replay.
          this.releaseGpu(job);
          const current = this.jobs.get(job.id)!;
          const waiting = { ...current, error: ARTIFACT_RETRIEVAL_HELD_MESSAGE, updatedAt: this.clock() };
          this.jobs.set(job.id, waiting); this.publishJob(waiting);
          return;
        }
        // An interrupted download restarts the fetch (R-12); nothing partial exists yet.
        const klass = classifyError(err);
        if (klass === "terminal") {
          await this.terminalize(job, "failed", `artifact fetch failed: ${describeCoordinatorError(err)}`);
        } else {
          // Bounded backoff (R-9) rather than the poll cadence, and the job re-checked before every
          // re-fetch. A cancelled job kept re-fetching every 1.5s for as long as the app ran, its
          // poller orphaned from the record the screen said was no longer in flight (#630).
          await this.sleep(backoffMs(fetchAttempt, this.backoffBaseMs, this.backoffCapMs, this.rng));
          if (this.disposed || !this.stillActiveRun(job)) return;
          await this.landAndSucceed(job, client, key, costMicroUsd, suppliedArtifacts, fetchAttempt + 1);
        }
        return;
      }
      if (this.disposed) return;
      if (!this.stillActiveRun(job)) return; // cancelled or retired while bytes were in flight
      if (suppliedArtifacts === undefined && !await this.retainCompletedResult(job, artifacts, transferSettings)) return;
      // Sanitisation before verification (SPEC-021 §2.10): an engine that embeds workflow
      // metadata has it stripped here, and a container the sanitiser cannot process fails the
      // job with the reason — never landed as-is.
      if (this.opts.prepareArtifact) {
        const prepared: DispatchArtifact[] = [];
        for (const artifact of artifacts) {
          const result = this.opts.prepareArtifact(job, artifact);
          if (!result.ok) {
            await this.terminalize(job, "failed", `artifact "${artifact.name}" was refused: ${result.reason}`, undefined, "transient");
            return;
          }
          prepared.push(result.artifact);
        }
        artifacts = prepared;
      }
      if (job.target.kind === "story-page-illustration" && artifacts.length === 0) {
        await this.terminalize(job, "failed", "Page illustration returned no artifacts.", costMicroUsd, "transient");
        return;
      }
      if (job.target.kind === "story-chapter-narration" && artifacts.length !== 1) {
        await this.terminalize(job, "failed", "Chapter narration requires exactly one complete audio artifact.", costMicroUsd, "transient");
        return;
      }
      if (job.target.kind === "story-page-illustration" || job.target.kind === "story-chapter-narration") {
        const names = artifacts.map((artifact, index) => landedName(job, artifact, index).toLowerCase());
        const problem = new Set(names).size !== names.length ? "Story artifacts have colliding output names."
          : artifacts.some(artifact => artifact.data.length > 32 * 1024 * 1024) ? "Story artifact exceeds the engine media read limit." : null;
        if (problem) {
          await this.terminalize(job, "failed", problem, costMicroUsd, "transient");
          return;
        }
      }
      // Verify everything before anything lands (R-13): all-or-nothing.
      for (const artifact of artifacts) {
        const verified = verifyArtifact(artifact);
        const problem =
          verified ??
          (job.target.kind === "story-chapter-narration" && audioFormatOf(artifact.data) !== job.params.audioFormat
            ? "narration format differs from the requested audio format"
            : null) ??
          (job.capability === "image" && imageFormatOf(artifact.data) === null
            ? "not a supported PNG, JPEG, or WebP image"
            : null);
        if (problem !== null) {
          await this.terminalize(job, "failed", `artifact "${artifact.name}" failed verification: ${problem}`, costMicroUsd, "transient");
          return;
        }
      }
      // Stage outside the visible dir, rename in (R-12) — the SPEC-002 discipline. The whole
      // landing runs inside the world's suppression envelope when one is supplied, so our own
      // writes never trip the external-edit watcher.
      const landing = job.landing;
      for (;;) {
        landed = [];
        let storageHold: string | null = null;
        const available = await this.opts.landInWorld(job.worldId, async (worldDir, assertOwnership) => {
          const stagingDir = join(worldDir, ".staging", job.id);
          const targetDir = join(worldDir, job.landing!.dir);
          const signal = this.artifactSignal(job);
          let lease: Awaited<ReturnType<ArtifactWriteSpace["reserve"]>> | undefined;
          let filed = false, ownershipLost = false;
          const verifyOwner = async () => { try { await assertOwnership?.(); } catch (error) { ownershipLost = true; throw error; } };
          try {
            await mkdir(toExtendedLength(stagingDir), { recursive: true });
            await mkdir(toExtendedLength(targetDir), { recursive: true });
            const entries = [];
            for (const [index, artifact] of artifacts.entries()) {
              const name = landedName(job, artifact, index), from = join(stagingDir, name), to = join(targetDir, name), rel = `${landing.dir}/${name}`;
              const published = await artifactFileMatches(to, artifact.data, signal);
              entries.push({ artifact, name, from, to, rel, published, ready: published || await artifactFileMatches(from, artifact.data, signal) });
            }
            const remainingBytes = entries.reduce((sum, value) => sum + (value.published ? 0 : ARTIFACT_FILE_OVERHEAD + (value.ready ? 0 : value.artifact.data.length + ARTIFACT_FILE_OVERHEAD)), 0);
            this.checkingStorage(job);
            lease = remainingBytes ? await this.opts.artifactSpace?.reserve(job.id, [
              { directory: stagingDir, remainingBytes, role: "generated-media" },
              { directory: targetDir, remainingBytes: 0, role: "generated-media" },
            ], signal, true) : undefined;
            await verifyOwner();
            for (const { artifact, from, ready } of entries) {
              signal.throwIfAborted();
              if (!ready) {
                await atomicWriteFile(from, artifact.data);
                await lease?.consumed(stagingDir, artifact.data.length + ARTIFACT_FILE_OVERHEAD);
              }
            }
            if (this.disposed || !this.stillActiveRun(job)) return; // killed/retired during staging
            for (const s of entries) {
              signal.throwIfAborted();
              await verifyOwner();
              if (s.published) {
                // A previous partial rename already occupied these bytes. Verify again at
                // adoption; it needs neither another payload copy nor a new space grant.
                if (!await artifactFileMatches(s.to, s.artifact.data, signal)) throw new ArtifactCheckpointInvalid();
              } else {
                await rename(toExtendedLength(s.from), toExtendedLength(s.to));
                await lease?.consumed(stagingDir, ARTIFACT_FILE_OVERHEAD);
              }
              landed.push(s.rel);
            }
            filed = true;
          } catch (error) {
            if (!ownershipLost) lease?.writeFailed();
            this.storageWaiting(job, "result", ownershipLost ? undefined : error);
            storageHold = ownershipLost ? null : error instanceof ArtifactStorageHeld || error instanceof ArtifactCheckpointInvalid ? error.message : "The provider completed; local filing is waiting for storage or folder access. Its saved result is retained. No generation was repeated.";
            throw error;
          } finally {
            // Valid completed bytes survive a failed filing. The durable private receipt can
            // recover them independently; no generic cleanup or resubmission follows.
            if (filed) await rmdir(toExtendedLength(stagingDir)).catch(() => {});
            await lease?.settle();
          }
        }).catch(() => false);
        if (!available) {
          if (!this.stillActiveRun(job)) return;
          if (!storageHold) this.storageWaiting(job, "result");
          const waiting: Job = {
            ...job,
            status: "running",
            error: storageHold ?? "the provider completed; waiting for the owning world to become available for landing",
            updatedAt: this.clock(),
          };
          if (this.jobs.get(job.id)?.error !== waiting.error) await this.transition(waiting);
          await this.sleep(storageHold ? this.opts.artifactRetryMs ?? 30_000 : this.pollIntervalMs, this.artifactSignal(job));
          if (this.disposed || this.cancelling.has(job.id) || !this.stillActiveRun(job)) return;
          job = waiting; continue;
        }
        this.storageWaiting(job, "result");
        break;
      }
    }
    if (this.disposed) return;
    if (!this.stillActiveRun(job)) return;
    const landedJob = { ...job, ...(landed.length > 0 ? { landedFiles: landed } : {}) };
    const needsFollowOn = FOLLOW_ON_TARGETS.has(landedJob.target.kind) && landedJob.landedFiles?.[0] !== undefined;
    await this.terminalize(
      needsFollowOn
        ? {
            ...landedJob,
            finalization: { status: "pending", error: null, updatedAt: this.clock() },
          }
        : landedJob,
      "succeeded",
      null,
      costMicroUsd,
    );
    const settled = this.jobs.get(job.id);
    if (settled?.status === "succeeded" && settled.landedFiles?.length && (!settled.finalization || settled.finalization.status === "complete")) await this.artifactFiles.removeFiled(settled);
  }

  // ---- terminal states and the ledger (§2.11) ------------------------------

  /** ⑦ terminal row first, then exactly one ledger entry (R-15, R-16). */
  private async terminalize(
    job: Job,
    outcome: "succeeded" | "failed" | "cancelled",
    error: string | null,
    costMicroUsd?: number,
    failureClass?: FailureClass,
  ): Promise<void> {
    if (this.retiredEngineRuns.has(this.engineRunKey(job))) return;
    this.settling.add(job.id);
    try { await this.settleTerminal(job, outcome, error, costMicroUsd, failureClass); }
    finally { this.settling.delete(job.id); }
  }

  private async settleTerminal(
    job: Job,
    outcome: "succeeded" | "failed" | "cancelled",
    error: string | null,
    costMicroUsd?: number,
    failureClass?: FailureClass,
  ): Promise<void> {
    this.busySince.delete(job.id);
    // Every failed row carries the decision the retry surfaces consume. Centralising it here
    // covers provider verdicts, local preparation, recovery, verification and exhausted retries;
    // a caller cannot add a new terminal failure path and accidentally leave the class transient.
    let terminal: Job = {
      ...(outcome === "cancelled" ? this.withAcceptedSpeech(job) : job),
      status: outcome,
      error,
      failureClass: outcome === "failed" ? (failureClass ?? classifyError(error ?? "terminal failure")) : null,
      ...(costMicroUsd !== undefined ? { providerCostMicroUsd: Math.round(costMicroUsd) } : {}),
      updatedAt: this.clock(),
    };
    await this.transition(terminal);
    const artifactKey = `${this.engineRunKey(job)}|${job.attempt}`;
    this.artifactAborts.get(artifactKey)?.abort(); this.artifactAborts.delete(artifactKey); this.artifactAuditHeld.delete(job.id);
    if (outcome === "cancelled") {
      // A submit can answer while the cancelled row is flushing. Make its now-known facts
      // durable in another cancelled row before the single ledger settlement.
      const accepted = this.withAcceptedSpeech(terminal);
      if (accepted.providerJobId !== terminal.providerJobId || accepted.speechUsage !== terminal.speechUsage || accepted.providerCostMicroUsd !== terminal.providerCostMicroUsd) {
        terminal = accepted;
        await this.transition(terminal);
      }
    }
    this.releaseGpu(job);
    if (this.disposed) return;
    // An append that landed this pass is proof enough; asking the file again could only be
    // wrong. A lock arriving in that window (a scanner opening the file we just wrote) used to
    // answer "no entry" and fail a finalization whose spend record was durably in place —
    // settled, so no later start-up replayed it, and the user got a needs-you row for work that
    // had wholly succeeded. Only when nothing was appended is presence still an open question,
    // and there `catch → false` is the honest read: unknown means the follow-on waits.
    const ledgered = await this.appendLedgerOnce(terminal, costMicroUsd);
    if (this.disposed) return;
    if (
      terminal.finalization?.status === "pending" &&
      !ledgered &&
      !(await this.opts.ledger.has(terminal.id).catch(() => false))
    ) {
      await this.failFinalization(terminal, "the job's ledger entry could not be confirmed");
      return;
    }
    try {
      await this.opts.onTerminal?.(terminal);
      if (terminal.finalization?.status === "pending") await this.completeFinalization(terminal);
      else if (terminal.status === "succeeded") this.emitReady(terminal);
    } catch (error) {
      if (terminal.finalization?.status === "pending") await this.failFinalization(terminal, error);
    }
  }

  private async appendLedgerOnce(
    job: Job,
    costMicroUsd?: number,
    startupJobIds?: Set<string>,
  ): Promise<boolean> {
    try {
      if (startupJobIds ? startupJobIds.has(job.id) : await this.opts.ledger.has(job.id)) return false;
      await this.appendLedgerEntry(job, costMicroUsd ?? job.providerCostMicroUsd);
      startupJobIds?.add(job.id);
      return true;
    } catch {
      // A failed ledger write is the ⑦ crash window: the terminal row is already durable, and
      // the next start-up completes the missing entry idempotently (R-16). Never crash a pump.
      // A failed ledger READ lands here too, and deliberately skips the append: with presence
      // unknowable, appending risks the permanent duplicate while skipping risks only the
      // missing entry that ⑦ recovery already completes.
      if (startupJobIds && (await this.opts.ledger.has(job.id).catch(() => false))) {
        startupJobIds.add(job.id);
        return true;
      }
      return false;
    }
  }

  private async appendLedgerEntry(job: Job, costMicroUsd?: number): Promise<void> {
    const outcome = job.status as "succeeded" | "failed" | "cancelled";
    const client = this.clientFor(job);
    const local = (PROVIDERS as Record<string, { local: boolean } | undefined>)[job.provider]?.local === true;
    let actualMicroUsd: number | null;
    let actualSource: LedgerEntry["actualSource"];
    if (local) {
      actualMicroUsd = 0;
      actualSource = "local-zero"; // unmetered (SPEC-008 R-18)
    } else if (usesCodexImagePlan(job)) {
      // Zero additional API cost. Only jobs crossing the durable submission boundary may have
      // consumed allowance; preparation failures and queued cancellations never did (SPEC-008 R-30).
      actualMicroUsd = 0;
      actualSource = job.attempt > 0 || job.providerJobId !== null ? "included-plan" : "manifest-derived";
    } else if (job.speechQuote?.unit === "token") {
      const reported = job.providerCostMicroUsd ?? (client?.declarations.reportsCost && costMicroUsd !== undefined ? Math.round(costMicroUsd) : undefined);
      ({ actualMicroUsd, actualSource } = speechSettlement({ ...job, providerCostMicroUsd: reported }));
      // A charge reported on a read priced free is a billed usage report: the key is paid.
      if (job.speechQuote.plan === "free-plan" && (reported ?? 0) > 0) this.opts.onFreePlanBilled?.(job);
    } else if (job.speechQuote?.plan === "free-credit" && outcome === "succeeded") {
      // Drawn from the month's free credit at its estimate (design turn 182): no charge to a
      // card, but the allowance is real money spent, recorded apart from what was billed.
      actualMicroUsd = client?.declarations.reportsCost && costMicroUsd !== undefined ? Math.round(costMicroUsd) : job.estimatedMicroUsd;
      actualSource = "free-credit";
    } else if (client?.declarations.reportsCost && costMicroUsd !== undefined) {
      actualMicroUsd = Math.round(costMicroUsd);
      actualSource = "provider-reported";
    } else if (outcome === "succeeded" && job.provider !== "topview") {
      actualMicroUsd = job.estimatedMicroUsd;
      actualSource = "manifest-derived"; // derived, not measured (SPEC-008 R-17)
    } else {
      // Failed or cancelled with no provider figure: the charge is unknown, recorded as such.
      actualMicroUsd = null;
      actualSource = undefined;
    }
    await this.opts.ledger.append({
      ts: this.clock(),
      worldId: job.worldId,
      ...(job.productionId !== undefined ? { productionId: job.productionId } : {}),
      jobId: job.id,
      provider: job.provider,
      model: job.model,
      outcome,
      estimatedMicroUsd: job.estimatedMicroUsd,
      actualMicroUsd,
      ...(job.speechQuote ? { speechQuote: job.speechQuote } : {}),
      ...(job.speechUsage ? { speechUsage: job.speechUsage } : {}),
      ...(job.speechAttempts ? { speechAttempts: job.speechAttempts } : {}),
      ...(actualSource !== undefined ? { actualSource } : {}),
    });
  }

  // ---- a free tier's day (design turn 182) ----------------------------------

  /** An explicit connection test permits another try when the provider named no reset time. */
  forgetUnknownPlanLimit(provider: string): void {
    if (this.planLimits.get(provider)?.resetsAt === null) this.planLimits.delete(provider);
  }

  /** The day a free tier said is used up for this model, or null once the reset it named has come. */
  freeLimitFor(provider: string, model: string): FreePlanLimit | null {
    const held = this.freeLimitSeen(provider, model);
    return held !== null && Date.parse(held.resetsAt) > this.now() ? held : null;
  }

  /**
   * The last refusal for the day, kept past its reset (codex on PR 1475): it no longer refuses,
   * but where Google named a reset other than midnight Pacific the new day began there, and the
   * ledger's count starts from it rather than from the midnight before the old day's reads.
   */
  freeLimitSeen(provider: string, model: string): FreePlanLimit | null {
    return this.freeLimits.get(`${provider}\n${model}`) ?? null;
  }

  /** A new key is another project's quota (codex on PR 1475): what the old one was refused says nothing of it. */
  forgetFreeLimits(provider: string): void {
    // Deleting the entry being visited is safe for a Map's live iterator.
    for (const key of this.freeLimits.keys()) if (key.startsWith(`${provider}\n`)) this.freeLimits.delete(key);
  }

  /** Keep what a daily-limit refusal said: its reset, else midnight Pacific, when Google resets the free quota. */
  private noteFreeLimit(job: Job, err: unknown): void {
    const said = err as { limit?: unknown; resetsAt?: unknown };
    const resetsAt = typeof said.resetsAt === "string" && Number.isFinite(Date.parse(said.resetsAt)) ? said.resetsAt : nextPacificMidnight(new Date(this.now())).toISOString();
    const limit: FreePlanLimit = { provider: job.provider, model: job.model,
      ...(typeof said.limit === "number" && said.limit > 0 ? { limit: said.limit } : {}), resetsAt, observedAt: this.clock() };
    this.freeLimits.set(`${job.provider}\n${job.model}`, limit);
    this.opts.onFreeLimit?.(limit);
  }

  // ---- cancellation (§2.10) ------------------------------------------------

  async cancel(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || TERMINAL.has(job.status)) return;
    try {
      await this.cancelInner(jobId, job);
    } finally {
      this.cancelling.delete(jobId);
      this.acceptedSubmissions.delete(jobId);
    }
  }

  private async cancelInner(jobId: string, job: Job): Promise<void> {
    for (const [key, abort] of this.artifactAborts) if (key.startsWith(`${jobId}|`)) abort.abort();
    const lane = this.lane(job.provider);
    lane.fifo = lane.fifo.filter((id) => id !== jobId);
    lane.notBefore.delete(jobId);
    const submitAbort = this.submitAborts.get(jobId);
    const runKey = this.engineRunKey(job);
    const recoveringGpu = this.pendingGpuReservations.has(runKey) && this.stillPolling(job);
    // Claimed before the abort, not after: the rejection it causes races this method, and the
    // submit's error path has to be able to tell a cancellation from a transport failure.
    this.cancelling.add(jobId);
    await this.usageWrites.get(jobId);
    const accepted = this.jobs.get(jobId);
    if (accepted?.attempt === job.attempt) job = accepted;
    // A recovered running job may already be executing in its engine. Keep its pending
    // reservation alive until the engine acknowledges cancellation.
    if (!recoveringGpu) {
      submitAbort?.abort();
      if (submitAbort !== undefined) await Promise.resolve();
    }
    if (TERMINAL.has(this.jobs.get(jobId)?.status ?? "")) return;
    // Attempt the remote cancel where there is remote work to cancel; best-effort.
    if (job.providerJobId) {
      const client = this.clientFor(job);
      const key = await this.keyFor(job);
      // `key !== null`, not a truthiness test: keyFor returns the EMPTY STRING for every
      // provider whose credential is not ours to hold — every local runtime, and Higgsfield,
      // whose credential lives in its own CLI. An empty string is falsy, so the truthiness
      // test skipped the remote cancel for all of them: a Higgsfield job kept running after
      // the user cancelled it, and SPEC-021 R-17's targeted cancellation was unreachable.
      // Only a genuinely missing in-app credential (null) means there is nobody to ask.
      let acknowledged = false;
      if (client && key !== null) {
        acknowledged = await client
          .cancel(key, job.providerJobId, { jobId: job.id, attempt: job.attempt, model: job.model })
          .then(() => true, () => false);
      }
      if (!acknowledged && (this.gpuReservations.has(runKey) || this.pendingGpuReservations.has(runKey)) && this.stillPolling(job)) {
        const error = "Cancellation was not acknowledged; the local engine may still be running. Retry cancellation or resume checking its result.";
        await this.transition({ ...job, failureClass: "provider-fault", error, updatedAt: this.clock() });
        this.pauseLane(job.provider, "fault", error);
        return;
      }
    }
    if (recoveringGpu) submitAbort?.abort();
    // A local abort ends our wait, not necessarily the provider's work. Preserve that distinction
    // without turning a deliberate cancellation into a reconciliation hold.
    const local = (PROVIDERS as Record<string, { local: boolean } | undefined>)[job.provider]?.local === true;
    const outcomeMayBeRemote =
      !local &&
      (job.status === "submitting" ||
        job.providerJobId != null ||
        (job.attempt > 0 && job.submissionRejected !== true));
    const reason = outcomeMayBeRemote
      ? usesCodexImagePlan(job) ? "Cancelled in Arke. Codex may still complete this request and use your allowance."
        : "Cancelled in Arke. The provider may still complete or charge for this request."
      : null;
    // A cancelled job still writes a ledger entry (R-15, D10).
    const latest = this.jobs.get(job.id);
    const withUsage = latest?.attempt === job.attempt ? { ...job, speechUsage: latest.speechUsage, providerCostMicroUsd: latest.providerCostMicroUsd, providerJobId: latest.providerJobId } : job;
    await this.terminalize({...withUsage, cancellationUncertain: outcomeMayBeRemote}, "cancelled", reason);
    this.emitQueueStatus(job.provider);
  }

  // ---- deletion from history (SPEC-014 R-13) -------------------------------

  /**
   * Drop a finished job from Activity's history. Journal first, like every other transition (D1):
   * the tombstone is a full row carrying `deletedAt`, so the file stays append-only and the fold
   * stops returning the id. Refused for anything `canDeleteJob` says the state cannot perform —
   * work in flight is cancelled, not deleted, and an unfinished finalization still owes the user
   * an outcome. The ledger entry and any landed files are untouched: this removes a row, not what
   * it produced or what it cost.
   */
  async delete(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job || !canDeleteJob(job)) return;
    const tombstone: Job = { ...job, deletedAt: this.clock(), updatedAt: this.clock() };
    if (this.disposed) return;
    await this.journal.append(tombstone);
    if (this.disposed) return; // killed mid-write: the journal decides on recovery
    this.jobs.delete(jobId);
    this.storageWaits.delete(jobId);
    this.opts.emit({ at: this.clock(), type: "job.deleted", jobId: tombstone.id });
  }

  // ---- reconciliation (§2.5) and start-up (R-18) ---------------------------

  async start(): Promise<ReconcileAction[]> {
    const history = await this.journal.readHistory();
    try { await this.opts.artifactSpace?.reconcileIdleJobs?.(new Set(history.map(job => job.id))); }
    catch { /* Unknown storage accounting stays held. It cannot authorize provider replay. */ }
    const folded = foldJobHistory(history);
    // `null` when the ledger exists but could not be read. Not an empty set: an empty snapshot
    // says every terminal job in history was never billed, and the ⑦ completion pass below
    // would append a second entry for each — permanent duplicates in an append-only file,
    // doubling every spend total and reading exactly like the double-charge bug (R-16, D11).
    // Unknown parks the ledger-gated work instead; entries stay missing until a start-up that
    // can read the file completes them, the same idempotent recovery a ⑦ crash relies on.
    // Job recovery itself proceeds — none of it consults the ledger, and R-18 still holds.
    const ledgerJobIds = await this.opts.ledger
      .readJobIds()
      .then((ids) => new Set(ids), () => null);
    const missingLedger: Job[] = [];
    for (const { job } of folded) this.jobs.set(job.id, job);
    const report: ReconcileAction[] = [];

    // Recovery may fold and report immediately, but a provider with a spawned runtime does not
    // pump or poll recovered work until that runtime is ready. The gate runs in the background so
    // an importing GPU stack cannot hold the whole application startup hostage.
    if (this.opts.awaitRecoveryReady) {
      const providers = new Set(
        folded
          .filter(({ job }) => !TERMINAL.has(job.status) && job.status !== "needs-reconciliation")
          .map(({ job }) => job.provider),
      );
      for (const provider of providers) {
        const lane = this.lane(provider);
        lane.recoveryBlocked = true;
        const gate = this.opts
          .awaitRecoveryReady(provider)
          .then(
            (ready) => {
              lane.recoveryBlocked = !ready;
            },
            () => {},
          )
          .finally(() => {
            if (lane.recoveryGate === gate) lane.recoveryGate = null;
            this.pump(provider);
          });
        lane.recoveryGate = gate;
        this.trackRun(gate);
      }
    }

    for (const { job, prior } of folded) {
      if (TERMINAL.has(job.status)) {
        // Only what the ledger can answer parks. The append and the replay both turn on
        // "was this billed", so an unreadable snapshot withholds them; the fail verdict below
        // never asked, and parking it stranded the job as an undeletable, uncancellable
        // "preparing result" row for the rest of the session (Codex round 1).
        if (ledgerJobIds !== null) {
          // Crash window ⑦: terminal without its ledger entry → append exactly one (R-16).
          if (!ledgerJobIds.has(job.id)) missingLedger.push(job);
        }
        // A replayable follow-on's verdict turns on the ledger — entry present replays it,
        // entry absent fails it — so an unreadable snapshot withholds that one. Every other
        // pending follow-on is failed either way, which is why withholding it bought nothing.
        const replayable =
          job.status === "succeeded" && this.needsReplayableFinalization(job) && this.finalizationUnsettled(job);
        if (replayable && ledgerJobIds?.has(job.id) === true) {
          await this.retryFinalization(job.id, ledgerJobIds);
        } else if (
          job.status === "succeeded" &&
          job.finalization?.status === "pending" &&
          !(replayable && ledgerJobIds === null)
        ) {
          // Follow-ons outside the replayable set are not crash-safe. Surface the interrupted
          // preparation honestly instead of duplicating takes or mutating domain state.
          await this.failFinalization(job, "finalization was interrupted before completion");
        }
        if (job.status === "succeeded" && job.landedFiles?.length && (!job.finalization || job.finalization.status === "complete")) await this.artifactFiles.removeFiled(job);
        continue;
      }
      let inline: DurableInlineArtifacts | null;
      try { inline = job.status === "queued" ? null : await this.readInlineArtifacts(job); }
      catch {
        if (this.disposed) return report;
        const held = { ...job, status: "needs-reconciliation" as const, error: new ArtifactCheckpointInvalid().message, updatedAt: this.clock() };
        await this.transition(held); report.push({ jobId: job.id, action: "held-for-user", detail: held.error }); continue;
      }
      if (inline !== null) {
        const client = this.clientFor(job);
        if (!client) {
          const reason = `no client for provider "${job.provider}"`;
          await this.terminalize(job, "failed", reason);
          report.push({ jobId: job.id, action: "failed", detail: reason });
          continue;
        }
        const recovering: Job = {
          ...job,
          providerJobId: inline.remoteId,
          ...(inline.resultKind ? { providerResultKind: inline.resultKind } : {}),
          ...(inline.providerCostMicroUsd !== undefined ? { providerCostMicroUsd: inline.providerCostMicroUsd } : {}),
          ...(inline.speechUsage ? { speechUsage: inline.speechUsage } : {}),
          error: null,
          updatedAt: this.clock(),
        };
        report.push({ jobId: job.id, action: "resumed-polling", detail: job.providerResultKind === "inline" ? "resumed durable inline artifacts" : "resumed durable provider result" });
        this.trackRun(
          this.runAfterRecoveryGate(job.provider, async () => {
            const current = this.jobs.get(job.id);
            if (!current || TERMINAL.has(current.status)) return;
            await this.transition({ ...recovering, status: "running", updatedAt: this.clock() });
            await this.landDurableInline({ ...recovering, status: "running" }, client, "", inline.artifacts);
          }),
        );
        continue;
      }
      if (job.status === "needs-reconciliation") {
        report.push({ jobId: job.id, action: "held-for-user", detail: job.error ?? "awaiting your answer" });
        continue;
      }
      if (job.providerResultKind === "inline" && (job.status === "running" || job.status === "submitting")) {
        report.push(await this.holdForUser(job)); continue;
      }
      if (job.status === "queued") {
        if (job.failureClass === "provider-fault") {
          this.pauseLane(job.provider, "fault", job.error ?? "the provider requires attention");
          report.push({ jobId: job.id, action: "held-for-user", detail: job.error ?? "provider fault" });
          continue;
        }
        const client = this.clientFor(job);
        const local = (PROVIDERS as Record<string, { local: boolean } | undefined>)[job.provider]?.local === true;
        if (
          (!local || job.provider === "acemusic") &&
          (!client?.declarations.supportsIdempotencyKey || client.declarations.holdUncertainSubmit) &&
          prior?.status === "submitting" &&
          job.submissionRejected !== true
        ) {
          const action = await this.holdForUser(job);
          report.push(action);
          continue;
        }
        this.lane(job.provider).fifo.push(job.id);
        report.push({ jobId: job.id, action: "requeued" });
        continue;
      }
      if (job.status === "running") {
        // A local engine's job first consults the per-source policy (SPEC-021 §2.11): a spawned
        // engine's old prompt id means nothing, and an old id is never polled against a
        // different engine. Cloud jobs keep the standing behaviour untouched.
        const decision = this.opts.recoverLocal?.(job, prior) ?? null;
        if (decision !== null && decision.action !== "resume") {
          report.push(await this.applyLocalRecovery(job, decision));
          continue;
        }
        if (job.failureClass === "provider-fault") {
          this.pauseLane(job.provider, "fault", job.error ?? "the provider requires attention");
          const lane = this.lane(job.provider), runKey = this.engineRunKey(job);
          lane.inFlight.add(runKey);
          this.trackRun(this.runAfterRecoveryGate(job.provider, () => this.reserveHeldGpu(job))
            .finally(() => lane.inFlight.delete(runKey)));
          report.push({ jobId: job.id, action: "held-for-user", detail: job.error ?? "provider fault" });
          continue;
        }
        // R-5: a recorded remote id resumes by polling, never by resubmitting.
        report.push({ jobId: job.id, action: "resumed-polling" });
        // The place is held through the recovery gate, and taken again by a poll the gate defers.
        this.trackRun(this.pollInLane(job, () =>
          this.runAfterRecoveryGate(job.provider, () => this.pollInLane(job, () => this.resumePolling(job)))));
        continue;
      }
      if (job.status === "submitting") {
        // "resume" cannot apply to a job with no recorded remote id; it falls through to the
        // standing reconciliation, which for an all-false local provider is the honest hold.
        const decision = this.opts.recoverLocal?.(job, prior) ?? null;
        if (decision !== null && decision.action !== "resume") {
          report.push(await this.applyLocalRecovery(job, decision));
          continue;
        }
        const action = await this.reconcileSubmitting(job);
        report.push(action);
      }
    }

    // missingLedger is only ever populated from a readable snapshot; the guard restates that
    // for the types and keeps the completion pass structurally unreachable while parked.
    if (ledgerJobIds !== null) {
      for (const job of missingLedger) {
        if (await this.appendLedgerOnce(job, undefined, ledgerJobIds)) {
          report.push({ jobId: job.id, action: "ledger-completed" });
        }
      }
    }

    // New work only after every non-terminal job is resolved (R-18), unless shutdown closed
    // admission while recovery was in flight.
    if (!this.disposed && !this.admissionClosed) this.accepting = true;
    if (report.length > 0) this.opts.emit({ at: this.clock(), type: "queue.reconciled", report });
    this.recoverySwept = true;
    for (const provider of this.lanes.keys()) this.pump(provider);
    return report;
  }

  /**
   * Poll a job recovery found already at its provider while it holds a place in its lane, as a
   * job the pump sent holds one until its run ends. Recovery used to poll outside the lane (issue
   * 3403): after a restart the Higgsfield lane polled the boards it had sent, counted none of
   * them, and sent a fifth that the account's limit of four refused. The place is claimed before
   * this returns, so the pump that ends recovery, or a recovery gate's, fills only what is left. A
   * poll a blocked lane defers frees it while nothing can pump, so the deferred work claims it
   * again, before `releaseRecovery` pumps.
   */
  private pollInLane(job: Job, poll: () => Promise<void>): Promise<void> {
    const lane = this.lane(job.provider), runKey = this.engineRunKey(job);
    lane.inFlight.add(runKey);
    return poll().finally(() => {
      lane.inFlight.delete(runKey);
      // A poll that ends while `start()` is still reconciling later jobs leaves the lane to the
      // sweep's closing pump: until then a later job may yet claim a place, or a fault pause its
      // lane, and a pump here would pay for work recovery had not made room for (codex on PR 3404).
      if (this.recoverySwept) this.pump(job.provider);
    });
  }

  private async resumePolling(job: Job): Promise<void> {
    if (!this.stillPolling(job)) return;
    const client = this.clientFor(job);
    const key = await this.keyFor(job);
    if (!client || key === null) {
      this.pauseLane(job.provider, "credential", "no credential stored for this provider");
      return;
    }
    await this.pollToTerminal(job, client, key);
  }

  private async runAfterRecoveryGate(provider: string, work: () => Promise<void>): Promise<void> {
    const lane = this.lane(provider);
    const gate = lane.recoveryGate;
    if (gate !== null) await gate;
    if (this.disposed) return;
    if (lane.recoveryBlocked) {
      lane.deferredRecovery.push(work);
      return;
    }
    await work();
  }

  /** A saved human preference retries only witnessed completed remote results, sequentially.
   * It never submits/polls a generation or adopts an uncertain job. */
  retryHeldArtifactTransfers(): void {
    if (this.disposed || this.artifactLimitRetry) return;
    const ids = [...this.artifactLimitHeld];
    const task = (async () => {
      for (const id of ids) {
        if (this.disposed) return;
        const job = this.jobs.get(id), client = job && this.clientFor(job);
        if (!job || !client || !this.stillActiveRun(job) || !job.providerJobId || job.status !== "running" || this.lane(job.provider).paused) continue;
        this.artifactLimitHeld.delete(id);
        const key = await this.opts.getKey(job.provider, job).catch(() => null);
        if (!key) { this.artifactLimitHeld.add(id); continue; }
        if (!this.disposed && this.stillActiveRun(job) && !this.lane(job.provider).paused) await this.landAndSucceed(job, client, key, job.providerCostMicroUsd);
      }
    })();
    this.artifactLimitRetry = task;
    this.trackRun(task.finally(() => { if (this.artifactLimitRetry === task) this.artifactLimitRetry = null; }));
  }

  /** A runtime that became ready after a failed startup releases its recovered work. */
  releaseRecovery(provider: string): void {
    const lane = this.lane(provider);
    lane.recoveryBlocked = false;
    const deferred = lane.deferredRecovery.splice(0);
    for (const work of deferred) this.trackRun(work());
    this.pump(provider);
  }

  /** The unwitnessed-submission window (§2.4 rows ②→③ and ④): observe, never guess (D2). */
  private async reconcileSubmitting(job: Job): Promise<ReconcileAction> {
    // The durable-artifact recovery above has already tried the local response. An id from
    // an inline-only response cannot recover audio that was never saved.
    if (job.providerResultKind === "inline") return this.holdForUser(job);
    const client = this.clientFor(job);
    const key = client ? await this.keyFor(job) : null;
    if (!client || key === null) {
      this.pauseLane(job.provider, "credential", "no credential stored for this provider");
      return { jobId: job.id, action: "held-for-user", detail: "no credential to reconcile with" };
    }

    // A durable accepted identity is stronger evidence than a later lookup/list absence.
    if (job.providerJobId !== null) {
      const running: Job = { ...job, status: "running", updatedAt: this.clock() };
      await this.transition(running);
      this.trackRun(this.pollInLane(running, () => this.pollToTerminal(running, client, key)));
      return { jobId: job.id, action: "adopted", detail: job.providerJobId };
    }

    // Strategy A — definite in both directions.
    if (client.declarations.supportsIdempotencyKey && client.declarations.supportsLookupByKey && client.lookupByKey) {
      let found;
      try {
        found = await client.lookupByKey(key, job.idempotencyKey, { jobId: job.id, attempt: job.attempt, model: job.model });
      } catch {
        return this.holdForUser(job);
      }
      if (found) {
        const running: Job = { ...job, status: "running", providerJobId: found.remoteId, updatedAt: this.clock() };
        await this.transition(running);
        this.trackRun(this.pollInLane(running, () => this.pollToTerminal(running, client, key)));
        return { jobId: job.id, action: "adopted", detail: found.remoteId };
      }
      await this.requeueSafely(job);
      return { jobId: job.id, action: "resubmitted", detail: "provably absent remotely" };
    }

    // Strategy B — conclusive on a match; bounded by how far the listing reaches.
    if (client.declarations.supportsIdempotencyKey && client.declarations.supportsListRecent && client.listRecent) {
      const recent = await client.listRecent(key, { jobId: job.id, attempt: job.attempt, model: job.model }).catch(() => null);
      if (recent) {
        const match = recent.find((r) => r.idempotencyKey === job.idempotencyKey);
        if (match) {
          const running: Job = { ...job, status: "running", providerJobId: match.remoteId, updatedAt: this.clock() };
          await this.transition(running);
          this.trackRun(this.pollInLane(running, () => this.pollToTerminal(running, client, key)));
          return { jobId: job.id, action: "adopted", detail: match.remoteId };
        }
        // Absence only means anything if the listing would have shown our key at all.
        const carriesKeys = recent.some((r) => r.idempotencyKey !== undefined);
        const oldest = recent.length > 0 ? recent[recent.length - 1]!.createdAt : null;
        if (carriesKeys && oldest !== null && oldest <= job.updatedAt) {
          // The listing reaches back past the submission: absence is definite in-window.
          await this.requeueSafely(job);
          return { jobId: job.id, action: "resubmitted", detail: "absent within the listing window" };
        }
      }
      // Outside the window, a keyless listing, or a failed listing: escalate to C, never guess.
      return this.holdForUser(job);
    }

    // Strategy C — the honest position (D4).
    return this.holdForUser(job);
  }

  private async requeueSafely(job: Job): Promise<void> {
    await this.transition({ ...job, status: "queued", updatedAt: this.clock() });
    this.lane(job.provider).fifo.push(job.id);
  }

  /** The per-source policy's outcome, applied (SPEC-021 §2.11). `resume` is handled by the caller. */
  private async applyLocalRecovery(
    job: Job,
    decision: Exclude<ComfyUiRecoveryDecision, { action: "resume" }>,
  ): Promise<ReconcileAction> {
    if (decision.action === "requeue") {
      await this.requeueSafely(decision.engine ? { ...job, engine: decision.engine } : job);
      return { jobId: job.id, action: "requeued", detail: "the engine was relaunched and holds no old work" };
    }
    if (decision.action === "fail") {
      await this.terminalize(job, "failed", decision.reason);
      return { jobId: job.id, action: "failed", detail: decision.reason };
    }
    return this.holdForUser(job);
  }

  private async holdForUser(job: Job, failureClass?: FailureClass, topviewDetail?: string): Promise<ReconcileAction> {
    const local = (PROVIDERS as Record<string, { local: boolean } | undefined>)[job.provider]?.local === true;
    // A duplicate on a local engine costs this machine's own GPU time and nothing else (R-12) —
    // wording that said "charge" here would be a hold nobody can price honestly.
    const duplicateCost = local
      ? "re-runs it on this machine's own GPU time — no charge"
      : usesCodexImagePlan(job) ? "may use your Codex allowance again"
      : job.estimatedMicroUsd > 0
        ? `may charge about ${formatMicroUsd(job.estimatedMicroUsd)} again`
        : "may create another charge of unknown size";
    const held: Job = {
      ...job,
      status: "needs-reconciliation",
      ...(failureClass !== undefined ? { failureClass } : {}),
      error: job.provider === "topview"
        ? (topviewDetail ? topviewDetail + " " : "") +
          "Topview may have accepted and charged this take. Check the account before approving a new Take Score. No automatic retry was made."
        : job.providerResultKind === "inline"
        ? `The provider accepted this request, but its inline result was not saved before restart. No automatic retry was made. Resubmitting ${duplicateCost}.`
        : usesCodexImagePlan(job)
        ? `Arke lost track of this picture. Codex may have used your allowance; how much is unknown. Nothing was retried. Resubmitting ${duplicateCost}.`
        : local
        ? `Arke restarted while this was running, so it can't tell what happened. Nothing was retried. Resubmitting ${duplicateCost}.`
        : `Arke lost track of this request. ${job.provider} may have accepted and charged it. Nothing was retried. Resubmitting ${duplicateCost}; the earlier cost is unknown.`,
      updatedAt: this.clock(),
    };
    await this.transition(held);
    this.emitQueueStatus(job.provider);
    return { jobId: job.id, action: "held-for-user", detail: held.error ?? undefined };
  }

  private needsReplayableFinalization(job: Job): boolean {
    return isReplayableFinalization(job) && job.landedFiles?.[0] !== undefined;
  }

  /**
   * A finalization nobody has an answer for yet: never attempted (a legacy row carries no record
   * of one) or interrupted mid-flight by a crash. Both are worth replaying unasked. One that has
   * already failed is not — it is a needs-you row carrying its own retry (`canDeleteJob`), and a
   * permanent cause replays identically every launch and every world open, refilling the app log
   * with an outcome the user has already been told about.
   */
  private finalizationUnsettled(job: Job): boolean {
    const status = job.finalization?.status;
    return status === undefined || status === "pending";
  }

  private async completeFinalization(job: Job): Promise<void> {
    const completed: Job = {
      ...job,
      finalization: { status: "complete", error: null, updatedAt: this.clock() },
      updatedAt: this.clock(),
    };
    await this.transition(completed);
    this.emitReady(completed);
  }

  private emitReady(job: Job): void {
    this.opts.emit({ at: this.clock(), type: "job.ready", job });
  }

  private async failFinalization(job: Job, cause: unknown): Promise<void> {
    const detail = (cause instanceof Error ? cause.message : String(cause)) || "unknown finalization failure";
    const error = this.needsReplayableFinalization(job)
      ? "Generation completed, but its result could not be prepared. Retry finalization; this will not contact the provider or charge again."
      : "Generation completed, but its result could not be prepared. Open Activity for details; no additional provider charge was made.";
    const failed: Job = {
      ...job,
      finalization: { status: "failed", error, cause: detail, updatedAt: this.clock() },
      updatedAt: this.clock(),
    };
    await this.transition(failed);
    this.opts.onFinalizationFailure?.(failed, detail);
  }

  async retryFinalization(jobId: string, billed?: ReadonlySet<string>): Promise<void> {
    // Opening the world can see a pending row while the live callback is still writing it.
    if (this.settling.has(jobId) || this.finalizing.has(jobId)) return;
    this.finalizing.add(jobId);
    try {
      const job = this.jobs.get(jobId);
      if (!job || job.status !== "succeeded" || !this.needsReplayableFinalization(job)) return;
      // An explicit retry can arrive before the next restart repairs a missing spend entry.
      // A reading saved now would keep an unknown cost even after the ledger recovered.
      if (!(billed?.has(jobId) ?? await this.opts.ledger.has(jobId).catch(() => false))) {
        throw new Error("Studio couldn’t confirm the cost record. Restart Studio and try saving the result again in Activity.");
      }
      const pending: Job = {
        ...job,
        finalization: { status: "pending", error: null, updatedAt: this.clock() },
        updatedAt: this.clock(),
      };
      await this.transition(pending);
      try {
        await this.opts.onTerminal?.(pending);
        await this.completeFinalization(pending);
      } catch (error) {
        await this.failFinalization(pending, error);
      }
    } finally {
      this.finalizing.delete(jobId);
    }
  }

  /**
   * The world-open sweep (SPEC-014): replay every finalization this world is still owed.
   *
   * Ledger-gated like start-up's replay, and for the same reason — this is the one automatic
   * path that reaches a *pending* row, so without the gate a job whose verdict start-up
   * deliberately withheld got replayed the moment its world opened, running the follow-on
   * ahead of a spend record nobody could confirm (Codex round 1). The park has to hold until
   * a start-up that can read the file, not until the first world open.
   */
  async retryFinalizationsForWorld(worldId: string): Promise<void> {
    const jobs = [...this.jobs.values()].filter(
      (job) =>
        job.worldId === worldId &&
        job.status === "succeeded" &&
        this.needsReplayableFinalization(job) &&
        this.finalizationUnsettled(job),
    );
    if (jobs.length === 0) return;
    // One probe for the sweep, not one per job: the answer cannot change mid-pass in a way
    // that would make a withheld replay safe.
    const billed = await this.opts.ledger.readJobIds().catch(() => null);
    if (billed === null) return;
    for (const job of jobs) if (billed.has(job.id)) await this.retryFinalization(job.id, billed);
  }

  /**
   * Terminate non-terminal work that belonged to an engine that is no longer configured
   * (SPEC-021 §2.11). Settings changing under running work is the same "different instance"
   * case recovery handles at start-up, except nothing restarts — so it has to be handled the
   * moment the location changes, or a poll loop keeps asking a *new* engine about an id only
   * the old one ever knew.
   *
   * `stillOurs` answers whether a job's frozen engine identity matches what is configured now.
   */
  async failJobsForRetiredEngine(
    provider: string,
    stillOurs: (job: Job) => boolean,
    reason: string,
    requeueAs?: (job: Job) => JobEngineIdentity | null,
  ): Promise<Job[]> {
    const orphans = [...this.jobs.values()].filter(
      (job) => job.provider === provider && !TERMINAL.has(job.status) && job.status !== "needs-reconciliation" && !stillOurs(job),
    );
    for (const job of orphans) {
      const lane = this.lane(job.provider);
      lane.fifo = lane.fifo.filter((id) => id !== job.id);
      lane.notBefore.delete(job.id);
      const replacement = requeueAs?.(job) ?? null;
      if (replacement !== null) {
        const retiredRun = this.engineRunKey(job);
        this.retiredEngineRuns.add(retiredRun);
        this.releaseGpu(job);
        lane.inFlight.delete(retiredRun);
        this.submitAborts.get(job.id)?.abort();
        const requeued: Job = {
          ...job,
          engine: replacement,
          status: "queued",
          providerJobId: null,
          step: null,
          error: null,
          updatedAt: this.clock(),
        };
        // Publish the epoch fence before awaiting disk so old poll/submit continuations stop
        // immediately. The journal append still precedes the pump that may contact replacement.
        this.jobs.set(job.id, requeued);
        await this.transition(requeued);
        if (!lane.fifo.includes(job.id)) lane.fifo.push(job.id);
        continue;
      }
      // Deliberately no remote cancel: the engine that holds this work is the one we can no
      // longer address, and the engine we CAN address never had it.
      await this.terminalize(job, "failed", reason);
    }
    if (orphans.length > 0) this.emitQueueStatus(provider);
    this.pump(provider);
    return orphans;
  }

  /** Hold dispatch and recovered polling while a provider's replacement runtime starts. */
  blockRecovery(provider: string): void {
    this.lane(provider).recoveryBlocked = true;
  }

  resetProviderTransport(provider: string): void {
    this.opts.clients[provider]?.resetTransport?.();
  }

  /** The user's answer to strategy C (D4): resubmit with eyes open, or abandon honestly. */
  async resolveHeld(jobId: string, decision: "resubmit" | "discard"): Promise<void> {
    if (this.resolvingHeld.has(jobId)) return;
    this.resolvingHeld.add(jobId);
    try {
      const job = this.jobs.get(jobId);
      if (!job || job.status !== "needs-reconciliation") return;
      if (job.provider === "topview" && decision === "resubmit") return;
      if (decision === "resubmit") {
        const priorSpeech = job.speechQuote?.unit === "token" && job.attempt > 0
          ? { speechAttempts: [...job.speechAttempts ?? [], { attempt: job.attempt, quote: job.speechQuote, usage: job.speechUsage ?? {},
                ...(job.providerCostMicroUsd !== undefined ? { providerCostMicroUsd: job.providerCostMicroUsd } : {}) }],
            speechUsage: undefined, providerCostMicroUsd: undefined }
          : {};
        await this.transition({ ...job, ...priorSpeech, status: "queued", error: null, updatedAt: this.clock() });
        this.lane(job.provider).fifo.push(job.id);
        this.emitQueueStatus(job.provider);
        this.pump(job.provider);
        return;
      }
      // Abandoned — but the ledger still records it (R-15): the charge is unknown, not zero.
      await this.terminalize(
        job,
        "cancelled",
        usesCodexImagePlan(job) ? "Abandoned in Arke. Codex may still complete the unwitnessed request and use your allowance."
          : "Abandoned in Arke. The provider may still complete or charge for the unwitnessed request.",
      );
      this.emitQueueStatus(job.provider);
    } finally {
      this.resolvingHeld.delete(jobId);
    }
  }

  /**
   * Ask the provider again about a job it accepted and the queue then failed (issue 3397).
   *
   * On 2026-11-30 a Higgsfield board was accepted and charged, the queue failed it on a status word
   * it did not know, and Higgsfield made the clip with nothing here watching it. Bringing it in
   * took a CLI read, a download, a prompt copied out of the provider-call log and a take import.
   * Now a failed job the provider still keeps under the id it gave (`canRecoverFailedJob`) is read
   * by that id once, before anything is written. Only an answer that the work is waiting, running
   * or done brings the job back: one appended `running` row, its id, attempt, target and params as
   * they were, and from there it is watched in its lane as restart recovery watches one (R-5). So
   * it lands where it would have, through its own follow-on, with its own prompt and provenance.
   * Nothing is submitted, so nothing is charged again, and the job keeps the one ledger entry its
   * failure wrote (R-16). A provider that says it failed, or does not answer, leaves the job as it
   * was, with the reason in the outcome.
   */
  async recoverFailed(jobId: string): Promise<RecoverFailedOutcome> {
    const job = this.jobs.get(jobId);
    // Not before start-up's sweep has completed missing ledger entries from its snapshot, nor
    // while this failure's own entry is being written: either would race the recovered run's
    // ledger read for the job's one entry (R-16).
    if (!job || !canRecoverFailedJob(job) || this.disposed || !this.recoverySwept || this.recovering.has(jobId) || this.settling.has(jobId)) {
      return { status: "ignored" };
    }
    const provider = providerName(job.provider);
    const client = this.clientFor(job);
    if (!client) return { status: "unchanged", reason: `${provider} is not available here` };
    this.recovering.add(jobId);
    try {
      const key = await this.keyFor(job);
      if (key === null) return { status: "unchanged", reason: `No ${provider} key is stored` };
      let poll: Awaited<ReturnType<DispatchClient["poll"]>>;
      try {
        poll = await client.poll(key, job.providerJobId!, { jobId: job.id, attempt: job.attempt, model: job.model });
      } catch (error) {
        return { status: "unchanged", reason: `${provider} did not answer · ${describeCoordinatorError(error)}` };
      }
      // The answer is about this row: one deleted or changed while the provider was asked is not it.
      if (this.disposed || this.jobs.get(jobId) !== job) return { status: "ignored" };
      if (poll.state === "failed") return { status: "unchanged", reason: `Still failed at ${provider}${poll.error ? ` · ${poll.error}` : ""}` };
      if (poll.state === "cancelled") return { status: "unchanged", reason: `Cancelled at ${provider}` };
      // A fresh result receipt: bytes the failed run saved under its own may not be the bytes a new
      // download brings, and a receipt never takes different bytes (`ArtifactResultFiles.save`).
      const running: Job = { ...job, status: "running", error: null, failureClass: null, resultReceiptId: ulid(), updatedAt: this.clock() };
      // Its downloads run under a signal of their own: the key is the failed run's, and an abort
      // left under it would end every fetch, each retried as an interrupted download, without end.
      this.artifactAborts.delete(`${this.engineRunKey(job)}|${job.attempt}`);
      if (!(await this.transition(running))) return { status: "ignored" };
      // Killed mid-write leaves the journal to decide, and a running row resumes by polling.
      if (!this.disposed) this.trackRun(this.pollInLane(running, () => this.pollToTerminal(running, client, key)));
      return { status: "watching", state: poll.state };
    } finally {
      this.recovering.delete(jobId);
    }
  }

  // ---- adaptive rate (§2.8) ------------------------------------------------

  private noteRateLimit(provider: string): void {
    const lane = this.lane(provider);
    lane.maxConcurrent = 1;
    lane.minIntervalMs = Math.min(Math.max(lane.minIntervalMs * 4, 1000), 10_000);
    lane.successStreak = 0;
  }

  private noteSuccess(provider: string): void {
    const lane = this.lane(provider);
    lane.successStreak += 1;
    if (lane.successStreak >= 5) {
      lane.successStreak = 0;
      // Gradual recovery (R-10): interval first, then concurrency.
      if (lane.minIntervalMs > this.baseIntervalMs) {
        lane.minIntervalMs = Math.max(this.baseIntervalMs, Math.floor(lane.minIntervalMs * 0.7));
      } else if (lane.maxConcurrent < this.concurrencyFor(provider)) {
        lane.maxConcurrent += 1;
      }
    }
  }

  // ---- misc -----------------------------------------------------------------

  private clientFor(job: Job): DispatchClient | undefined {
    return isImageProviderId(job.provider) ? this.opts.imageClient?.(job) : this.opts.clients[job.provider];
  }

  private async keyFor(job: Job): Promise<string | null> {
    const provider = job.provider;
    // Only an in-app credential is ours to hand over. A local runtime takes none, and an
    // external one is held by the tool the client drives — both dispatch with an empty key
    // rather than being held for a credential that was never going to be in `credentials.dat`.
    if (credentialKindOf(provider) !== "in-app") return "";
    return this.opts.getKey(provider, job);
  }

  private concurrencyFor(provider: string): number {
    const configured = this.providerConcurrency[provider];
    return configured !== undefined && Number.isInteger(configured) && configured > 0
      ? configured
      : this.baseConcurrency;
  }

  private stillQueued(job: Job): boolean {
    const current = this.jobs.get(job.id);
    return !this.cancelling.has(job.id) && current?.status === "queued" && this.engineRunKey(current) === this.engineRunKey(job);
  }

  private stillSubmitting(job: Job): boolean {
    const current = this.jobs.get(job.id);
    // Accepted responses still need their remote cancellation and usage recorded while the
    // cancel row is flushing. Pending cancellation gates new I/O, not response identity.
    return current?.status === "submitting" && current.attempt === job.attempt && this.engineRunKey(current) === this.engineRunKey(job);
  }

  private stillActiveRun(job: Job): boolean {
    const current = this.jobs.get(job.id);
    return current !== undefined &&
      !TERMINAL.has(current.status) &&
      current.status !== "needs-reconciliation" &&
      current.attempt === job.attempt &&
      this.engineRunKey(current) === this.engineRunKey(job);
  }

  private engineRunKey(job: Job): string {
    return `${job.id}|${job.engine?.source ?? "legacy"}|${job.engine?.instanceId ?? "legacy"}|${job.engine?.processEpoch ?? "legacy"}`;
  }

  private sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => { clearTimeout(timer); this.sleepTimers.delete(timer); signal?.removeEventListener("abort", finish); resolve(); };
      const timer = setTimeout(finish, ms);
      this.sleepTimers.set(timer, finish);
      signal?.addEventListener("abort", finish, { once: true });
      if (signal?.aborted) finish();
      timer.unref?.();
    });
  }

  /** Simulated kill for the crash suite, and clean shutdown: no further writes or events. */
  private clientDisposal: Promise<void> | null = null;
  dispose(): Promise<void> {
    if (this.clientDisposal) return this.clientDisposal;
    this.stopAccepting();
    this.disposed = true;
    this.storageWaits.clear();
    this.artifactReadAbort.abort();
    for (const abort of this.artifactAborts.values()) abort.abort();
    this.artifactAborts.clear(); this.artifactAuditHeld.clear(); this.artifactLimitHeld.clear();
    this.clientDisposal = Promise.allSettled([...new Set(Object.values(this.opts.clients))]
      .map(client => Promise.resolve().then(() => client.dispose?.()))).then(() => {});
    for (const controller of this.submitAborts.values()) controller.abort();
    this.submitAborts.clear();
    for (const release of this.gpuReservations.values()) release();
    this.gpuReservations.clear();
    this.pendingGpuReservations.clear();
    for (const lane of this.lanes.values()) {
      if (lane.timer) clearTimeout(lane.timer);
      lane.timer = null;
      lane.deferredRecovery = [];
    }
    for (const [timer, resolve] of this.sleepTimers) {
      clearTimeout(timer);
      resolve();
    }
    this.sleepTimers.clear();
    for (const timer of this.retryTimers) clearTimeout(timer);
    this.retryTimers.clear();
    this.busySince.clear();
    return this.clientDisposal;
  }

  async waitForIdle(): Promise<void> {
    await this.clientDisposal;
    await Promise.allSettled(this.activeRuns);
  }

  drain(): Promise<void> {
    return this.journal.drain();
  }
}
