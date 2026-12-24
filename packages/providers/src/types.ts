import { ARTIFACT_RETRIEVAL_HELD_MESSAGE } from "@arke-studio/contracts";
import type {
  PreparedAudioInput,
  SpeechUsage,
  Capability,
  CapabilityProbe,
  ClientDeclarations,
  ProviderId,
  ProviderTransportDiagnostic,
  RecipeIdentity,
  VoiceCandidate,
} from "@arke-studio/contracts";

/**
 * The provider client interface (SPEC-008 §2.9, R-23): submit, poll, fetch, cancel, plus the
 * declarations reconciliation selects its strategy from. Nothing outside a client knows a
 * provider's HTTP shape; nothing in a client knows about jobs or the queue.
 */

export interface SubmitRequest {
  topview?: import("@arke-studio/contracts").TopviewSubmission;
  packModel?: import("@arke-studio/contracts").FrozenPackModel;
  packRecipe?: import("@arke-studio/contracts").PackRecipeSource;
  voiceDesign?: true;
  /** Host-resolved stable world target, never supplied directly by the renderer. */
  designedVoice?: { target: string; remoteId: string };
  model: string;
  capability: Capability;
  /** Host cancellation for work still inside a synchronous submit. Never serialized or sent. */
  signal?: AbortSignal;
  /** Coordinator-neutral parameters; each client must validate and map its provider boundary. */
  params: Record<string, unknown>;
  /** Ephemeral verified bytes, resolved immediately before submission and never journalled. */
  imageReferences?: PreparedImageReference[];
  /** Verified scene audio inputs, ordered by frozen @AudioN bindings. Never journal bytes. */
  audioReferences?: Array<{ name: string; contentType: "audio/wav" | "audio/mpeg"; data: Uint8Array }>;
  mediaAudioReferences?: Array<{ name: string; contentType: "audio/wav" | "audio/mpeg"; data: Uint8Array; durationSec: number }>;
  /**
   * The footage a continuation extends (SPEC-019 R-50), resolved immediately before submission
   * and never journalled.
   *
   * Deliberately not `params`, on exactly the grounds `audioSource` gives: params are written
   * verbatim into the durable job row, and several megabytes of clip landing there would
   * outlive the take it produced. The job records WHICH take was extended — `continuedFrom`,
   * which is durable and small — and the bytes are resolved from that at submit time.
   */
  videoSource?: PreparedVideoSource;
  /**
   * Clips carried as motion references (issue 852), resolved at submit time like the footage
   * above and for the same reason: the job journals which files, never their bytes. Sent in the
   * field the row names for its reference route (`limits.referenceVideoField`), and refused by a
   * client whose row names none.
   */
  videoReferences?: PreparedVideoSource[];
  /** A host-read voice reference, resolved immediately before submission and never journalled. */
  voiceReference?: PreparedVoiceReference;
  /**
   * The recording a transcription reads, resolved immediately before submission and never
   * journalled (SPEC-018 R-13, R-15). Deliberately not `params`: params are written verbatim
   * into the durable job row, and a recording that landed there would outlive the transcript it
   * produced — the transcript is the artefact, the audio is a buffer. Separate from
   * `voiceReference` because that one is a *voice* being cloned, restricted to the two formats
   * a cloning endpoint accepts; this is whatever the microphone or the file on disk produced.
   */
  audioSource?: PreparedAudioSource;
  audioInputs?: PreparedAudioInput[];
  /** Attached when the provider honours it (declared via supportsIdempotencyKey). */
  idempotencyKey?: string;
  /** Spend ceiling frozen with the job, independent of current catalogue rates. */
  maxCostMicroUsd?: number;
  /**
   * The recipe identity frozen onto the job at enqueue (SPEC-021 R-15). Carried to the wire
   * because freezing it is only half the guarantee: the client must refuse when the shipped
   * catalogue has moved past what this job was accepted as, rather than resolving the current
   * graph under an old job's name.
   */
  recipe?: RecipeIdentity;
}

export interface PreparedImageReference {
  name: string;
  contentType: "image/png" | "image/jpeg" | "image/webp";
  data: Uint8Array;
}

/**
 * A clip being extended, and the type it is. Shaped like `PreparedImageReference` rather than
 * `PreparedAudioSource` because it does travel as a named file input on the wire — the extend
 * routes all declare a `video_url`, and a data URI needs its type spelled out to be one.
 */
export interface PreparedVideoSource {
  durationSec?: number;
  referenceVideo24fps?: true;
  contentType: "video/mp4" | "video/quicktime" | "video/webm";
  data: Uint8Array;
}

export interface PreparedVoiceReference {
  /** Exact reference words for local acoustic conditioning; ephemeral with the clip bytes. */
  transcript?: string;
  language?: string;
  /** Opaque, content-addressed upload name. It carries no world, character, or local path. */
  name: string;
  contentType: "audio/wav" | "audio/mpeg";
  data: Uint8Array;
  /**
   * For a reader that keeps the clip on its account (SPEC-046 R-13): the id it keeps it under,
   * ensured by the host before this read. Breeze reads from the slot and never from the bytes;
   * Mistral sends the bytes and has no id. Absent where the reader has no such state.
   */
  remoteVoiceId?: string;
}

/**
 * Bytes and the type they are, and nothing else. Unlike the image and voice references there is
 * no `name` here: a transcription posts the recording as the request body, so there is no
 * filename for a name to become, and a field the wire never carries is one somebody will
 * eventually fill in with a local path.
 */
export interface PreparedAudioSource {
  /** The recording's own type, as the engine must be told it — `audio/webm`, `audio/wav`, … */
  contentType: string;
  data: Uint8Array;
}

export interface SubmitResult {
  /** A witnessed terminal result, with any reported usage, that produced no usable artifact. */
  error?: string;
  /** Reported quantities, not a provider-reported charge (SPEC-049 R-8). */
  speechUsage?: SpeechUsage;
  costMicroUsd?: number;
  remoteId: string;
  acceptedAt: string;
  /** Synchronous providers can return final artifacts without an in-memory poll cache. */
  artifacts?: FetchedArtifact[];
}

export interface PollResult {
  costCreditMicros?: number;
  speechUsage?: SpeechUsage;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  /** 0..1 where the provider reports one. */
  progress?: number;
  /**
   * What the engine is counting right now, when it counts anything (SPEC-021 D16).
   *
   * A number on its own is the thing that exclusion was written against: a graph is not a step,
   * so a bare fraction sits at nothing through a model load, sweeps to full while one node
   * samples, then waits on the rest. Carrying the stage with the count is what lets a surface
   * say `speaking · step 20 of 25` instead of implying the job is 80 per cent done.
   */
  step?: { stage: string; done: number; total: number };
  /**
   * How long a succeeded run took by the engine's own clock (issue 2401), where it keeps one. It
   * excludes time waiting in the engine's queue and survives a coordinator restart, neither of
   * which timing from our own poll sightings can do.
   */
  engineSec?: number;
  /** Actual charge in micro-USD, only when the provider reports real cost (reportsCost). */
  costMicroUsd?: number;
  error?: string;
}

export interface FetchedArtifact {
  /** Suggested filename, e.g. "frame.png". */
  name: string;
  contentType: string;
  data: Uint8Array;
}

/** The remote operation already exists. This refuses local retrieval, never a new submit. */
export class ProviderArtifactLimitError extends Error {
  readonly artifactRetrievalHeld = true;
  constructor() {
    super(ARTIFACT_RETRIEVAL_HELD_MESSAGE);
    this.name = "ProviderArtifactLimitError";
  }
}

/** Ephemeral host controls, separate from serializable transport/diagnostic context. */
export interface ArtifactFetchOptions { signal?: AbortSignal; transferSettings?: import("@arke-studio/contracts").ArtifactTransferSettings }

/** A credential failure is a provider fault, never a work failure (R-4). */
export class ProviderAuthError extends Error {
  readonly submissionRejected = true;

  constructor(
    readonly provider: ProviderId,
    message: string,
  ) {
    super(message);
    this.name = "ProviderAuthError";
  }
}

/** The provider returned a response proving the paid operation was rejected, not accepted. */
export class ProviderRequestRejectedError extends Error {
  readonly submissionRejected = true;

  constructor(message: string) {
    super(message);
    this.name = "ProviderRequestRejectedError";
  }
}

/**
 * A free tier's allowance for the day is used up (design turn 182): Google's free daily quota.
 * Waiting minutes changes nothing, so it is terminal — never retried on backoff, which would
 * only spend the attempts and say "came back dark" about a limit that resets at midnight.
 */
export class ProviderFreeLimitError extends ProviderRequestRejectedError {
  readonly failureClass = "terminal" as const;
  readonly freeLimit = true;

  /**
   * What the refusal said of the limit, where it said it: the requests a day, and the instant
   * its "retry in" hint points at. The queue keeps them so the rest of a batch is not sent to
   * meet the same refusal, and a later read can be weighed against them before it starts.
   */
  constructor(message: string, readonly limit?: number, readonly resetsAt?: string) {
    super(message);
    this.name = "ProviderFreeLimitError";
  }
}

/** Included-plan allowance exhaustion is terminal and also stops siblings before submission. */
export class ProviderPlanLimitError extends ProviderRequestRejectedError {
  readonly failureClass = "terminal" as const;
  readonly planLimit = true;

  constructor(message: string, readonly resetsAt?: string) {
    super(message);
    this.name = "ProviderPlanLimitError";
  }
}

/**
 * A paid key's own daily quota is used up (codex on PR 1475): terminal like the free tier's,
 * since minutes cannot clear it, but neither the free plan's words nor its remedy.
 */
export class ProviderDailyLimitError extends ProviderRequestRejectedError {
  readonly failureClass = "terminal" as const;
  readonly dailyLimit = true;

  constructor(message: string) {
    super(message);
    this.name = "ProviderDailyLimitError";
  }
}

/**
 * The provider refused for payment (HTTP 402). On a paid key it is a billing fault, and the
 * message's status classes it so; on a key the author marked free it is the evidence the key is
 * paid, which the queue reads from `paymentRequired` (design turn 182).
 */
export class ProviderPaymentRequiredError extends ProviderRequestRejectedError {
  readonly paymentRequired = true;

  constructor(message: string) {
    super(message);
    this.name = "ProviderPaymentRequiredError";
  }
}

/**
 * The provider cannot take the request right now, and nothing about the request is why — a
 * graphics card without room for the recipe, most likely, with another job's model still on it.
 * The same request is expected to succeed later, so this is SPEC-009's transient: the queue
 * backs off and retries it, bounded, and a failure it gives up on keeps a live Retry (SPEC-036
 * R-18). A rejection of the request itself is `ProviderRequestRejectedError`, and terminal.
 *
 * Found by a run of six local frames (#692): the card ran short on alternate shots, the message
 * told the user to try again, and the queue had classed the failure terminal — so no surface
 * could offer the retry the message promised. The class is declared here, where the condition
 * is witnessed, because no reading of the message can tell it from a refusal.
 */
export class ProviderBusyError extends Error {
  readonly failureClass = "transient" as const;
  /**
   * Set when a response proved the request was not taken — a witnessed 429, a "not ready" 425.
   * Without it the queue cannot tell this from a call that vanished mid-flight, and a cloud
   * client with no idempotency key is held for the person to reconcile instead of retried on
   * backoff (codex on PR 1153). A full card names no status and leaves it unset; so does a 5xx,
   * because a response alone does not prove paid work was rejected. `declare`, not a field: a
   * class field is defined as `undefined` on every instance, and the ComfyUI client's test reads
   * the marker's absence with `in`, as the queue's own uncertainty branch could.
   */
  declare readonly submissionRejected?: true;
  /**
   * How long the condition can take to clear by itself, when the client knows it is that kind:
   * the queue re-checks on backoff for this long instead of for its attempt bound, and the
   * refusals inside the window do not spend attempts. Set only where nothing reached the
   * provider — a local card measured short before `/prompt` — because a wait of minutes on a
   * request that may have been taken would be the uncertain retry SPEC-009 forbids.
   *
   * Found on 2026-10-01: an engine still putting the last run's models down climbed from 1.1 to
   * 6.3 GB free across the four attempts the queue's one-second backoff spent in about twelve
   * seconds, and the job gave up just short of the floor. `declare` for the reason above.
   */
  declare readonly patienceMs?: number;

  constructor(message: string, options: { witnessed?: boolean; patienceMs?: number } = {}) {
    super(message);
    this.name = "ProviderBusyError";
    if (options.witnessed === true) Object.defineProperty(this, "submissionRejected", { value: true, enumerable: true });
    if (options.patienceMs !== undefined && Number.isFinite(options.patienceMs) && options.patienceMs > 0) {
      Object.defineProperty(this, "patienceMs", { value: options.patienceMs, enumerable: true });
    }
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface CommandResult {
  /** The exit status, or null when the process never produced one (spawn failure, timeout). */
  code: number | null;
  stdout: string;
  stderr: string;
}

/**
 * A provider driven as a subprocess rather than over HTTP. The runner is already bound to a
 * discovered command, so a client composes arguments and never learns where the binary lives —
 * the same seam `FetchLike` gives the HTTP clients, and the same reason: tests need no CLI.
 */
export type CommandRunner = (
  args: readonly string[],
  options?: { timeoutMs?: number },
) => Promise<CommandResult>;

export interface ProviderCallContext {
  jobId?: string;
  attempt?: number;
  model?: string;
}

export type ProviderOperation =
  | "provider"
  | "validate"
  | "submit"
  | "poll"
  | "fetch-artifacts"
  | "cancel"
  | "lookup-by-key"
  | "list-recent"
  | "list-voices"
  | "design-voice"
  | "get-designed-voice"
  | "list-designed-voices"
  | "save-voice"
  | "delete-voice"
  | "lookup-voice"
  | "release";

export interface ProviderTransportScope extends ProviderCallContext {
  provider: ProviderId;
  operation: ProviderOperation;
  capability?: Capability;
  /** Ephemeral host policy for result retrieval; never part of recorded call context. */
  artifactTransferSettings?: import("@arke-studio/contracts").ArtifactTransferSettings;
}

/** Host-owned operation policy. Provider clients continue to receive an ordinary FetchLike. */
export interface ProviderTransport {
  run<T>(scope: ProviderTransportScope, operation: (fetch: FetchLike) => Promise<T>): Promise<T>;
}

export interface ProviderCallCapture<Id extends string = ProviderId> {
  /** Keep detached response-body capture alive through the host's final drain. */
  track(task: Promise<void>): void;
  start(input: {
    provider: Id;
    operation: string;
    context?: ProviderCallContext;
    /** An HTTP verb, or "EXEC" for a provider driven as a subprocess. */
    method: string;
    endpoint: string;
    headers: Record<string, string>;
    body: unknown;
  }): Promise<string>;
  /** Response headers arrived. Persist this before a body timeout can erase that fact. */
  respond(id: string, input: { status: number; headers: Record<string, string> }): Promise<void>;
  /** `status` for HTTP, `exitCode` for a subprocess — whichever the call actually produced. */
  finish(
    id: string,
    input: { status?: number; exitCode?: number | null; headers: Record<string, string>; body: unknown },
  ): Promise<void>;
  fail(id: string, error: unknown, diagnostic?: ProviderTransportDiagnostic): Promise<void>;
}

export interface VoiceCatalogueClient extends ProviderClient {
  listVoicesCatalog(key: string): Promise<VoiceCandidate[]>;
}

/** Protocol only. A coordinator must durably authorise a verified creation quote before calling. */
export interface VoiceDesignInput {
  model: string;
  name: string;
  description: string;
  language: string;
  gender?: "female" | "male" | "neutral";
}

/** Vendor metadata, not a portable Arke identity or proof of access with another credential. */
export interface DesignedVoice {
  remoteId: string;
  model: string;
  name: string;
  description: string;
  language: string;
  expiresAt: string;
}

export interface VoiceDesignResult {
  /** Preserve a witnessed id even if the remaining response or audition is unusable. */
  remoteId?: string;
  voice?: DesignedVoice;
  sample?: FetchedArtifact;
  speechUsage?: SpeechUsage;
  problem?: string;
}

export interface VoiceDesignClient extends ProviderClient {
  /** No retries or lookup-by-name: a lost create response has an unknown, potentially paid outcome. */
  createDesignedVoice(key: string, input: VoiceDesignInput, signal?: AbortSignal): Promise<VoiceDesignResult>;
  /** Exact-id lookup only; this cannot recover a create whose id was never witnessed. */
  getDesignedVoice(key: string, remoteId: string, signal?: AbortSignal): Promise<VoiceDesignResult | null>;
  /** One bounded page of the active project's designed voices, without sample downloads. */
  listDesignedVoices(key: string, pageToken?: string, signal?: AbortSignal): Promise<{ voices: DesignedVoice[]; nextPageToken?: string }>;
}

/**
 * A hosted reader that keeps a cloned voice on the account (SPEC-046 R-13): the clip is saved
 * once as a slot the reads then address, and removed when the library lets go of it (R-15).
 */
export interface VoiceSlotClient extends ProviderClient {
  /**
   * The slot's id, and the language the vendor saved the voice under when it overrode the one
   * stated — its own analysis of the recording (Breeze, probed 2026-09-15). Absent when the
   * stated language stood, or the vendor keeps none.
   */
  saveVoice(
    key: string,
    input: { name: string; clip: Uint8Array; contentType: "audio/wav" | "audio/mpeg"; language?: string },
    signal?: AbortSignal,
  ): Promise<{ voiceId: string; language?: string }>;
  deleteVoice(key: string, voiceId: string, signal?: AbortSignal): Promise<void>;
  /** The id of the account's own voice saved under exactly this name, or null when the listing answered and holds none; a listing that fails throws. */
  findVoice(key: string, name: string, signal?: AbortSignal): Promise<string | null>;
  /** Whether the account still holds the voice: gone, or another account's, is false — never a throw. */
  hasVoice(key: string, voiceId: string, signal?: AbortSignal): Promise<boolean>;
}

export interface ProviderClient {
  topviewPricing?: import("@arke-studio/contracts").TopviewPricing;
  readonly id: ProviderId;
  readonly declarations: ClientDeclarations;

  /**
   * Per-capability validation (R-3, D5): free or near-free probes — a models list, a balance
   * read — never a real generation. Reports what the key unlocks, not that it authenticates.
   */
  validateKey(key: string): Promise<CapabilityProbe[]>;

  submit(key: string, request: SubmitRequest, context?: ProviderCallContext): Promise<SubmitResult>;
  poll(key: string, remoteId: string, context?: ProviderCallContext): Promise<PollResult>;
  fetchArtifacts(key: string, remoteId: string, context?: ProviderCallContext, options?: ArtifactFetchOptions): Promise<FetchedArtifact[]>;
  cancel(key: string, remoteId: string, context?: ProviderCallContext): Promise<void>;
  /** Drop source-bound optional transports while keeping the client reusable. */
  resetTransport?(): void;
  /** Coordinator-owned local GPU handover; remote engines must leave their models alone. */
  /**
   * Given `only`, just the loaded models named in it: quitting hands back what this run used and
   * leaves another application's models where they are (issue 1289). A handover takes them all.
   */
  unload?(signal?: AbortSignal, only?: ReadonlySet<string>): Promise<void>;
  /** The local models this client has sent work to since it was made. */
  usedModels?(): ReadonlySet<string>;
  residency?(signal?: AbortSignal): Promise<import("@arke-studio/contracts").ModelResidency[]>;
  /** Release optional long-lived transports. No provider call may occur after this. */
  dispose?(): void | Promise<void>;
  /**
   * The provider's lane has drained after `model`'s job settled (issue 846): a local engine may
   * put down what it loaded. Never awaited by a terminal row, and nothing the queue can see fails.
   */
  release?(model: string, context?: ProviderCallContext): Promise<void>;
  lookupByKey?(key: string, idempotencyKey: string, context?: ProviderCallContext): Promise<{ remoteId: string } | null>;
  listRecent?(key: string, context?: ProviderCallContext): Promise<Array<{ remoteId: string; idempotencyKey?: string; createdAt: string }>>;
}
