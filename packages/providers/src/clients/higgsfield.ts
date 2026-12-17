import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  artifactResultReadLimit,
  artifactTransferLimits,
  CharacterAudioPlanSchema,
  characterAudioRoute,
  ReferenceMediaBindingsSchema,
  referenceAudioAsset,
  referenceInputProblem,
  separationPricedSeconds,
  type CapabilityProbe,
  type ClientDeclarations,
} from "@arke-studio/contracts";
import { readArtifactBody } from "./artifact-body.js";
import { withArtifactTransfer } from "./artifact-transfer.js";
import { HIGGSFIELD_MICRO_USD_PER_CREDIT, SHIPPED_MANIFEST } from "../manifest-data.js";
import {
  ProviderAuthError,
  ProviderBusyError,
  ProviderRequestRejectedError,
  type ArtifactFetchOptions,
  type ProviderCallContext,
  type CommandRunner,
  type FetchedArtifact,
  type FetchLike,
  type PollResult,
  type PreparedImageReference,
  type ProviderClient,
  type SubmitRequest,
  type SubmitResult,
} from "../types.js";

/**
 * Higgsfield — driven as a subprocess, not over HTTP (issue #137). The published API and the
 * client written against it disagreed on every path and on the auth scheme; rather than guess
 * at the HTTP surface again, this drives `higgsfield`, the vendor's own CLI, which is the
 * interface they document and keep working.
 *
 * The consequence that shapes everything here: **there is no credential of ours**. The CLI
 * authenticates with OAuth 2.0 PKCE over a loopback callback and holds its own token, so the
 * `key` every method takes is empty and unused. Sign-in state is a probe, not a file read.
 *
 * Declarations (T-9): no idempotency key, no lookup, and — despite `generate list` existing —
 * no usable listing either. The listing carries nothing we supplied, so reconciliation cannot
 * match a row to a job; SPEC-009's Strategy B needs an idempotency key to compare against and
 * would find none. Declaring `supportsListRecent` here would make `reconcileStrategy` report
 * `list-recent` while the dispatcher stayed on ask-the-user — a lie in the data. So: all false,
 * an interrupted submission asks the user, and no cost figure is reported (R-17).
 */

/** Seconds → the word a route wants for that length, from the shipped rows. */
const DURATIONS = new Map(
  SHIPPED_MANIFEST.models
    .filter((model) => model.provider === "higgsfield" && model.limits.durations !== undefined)
    .map((model) => [model.id, model.limits.durations!]),
);

/**
 * Params the coordinator carries for its own bookkeeping. They are not Higgsfield's, and the
 * CLI rejects a flag it does not declare, so they are dropped before the argument list is
 * built. `durationSec` is ours too: the length goes as `--duration`, in the route's vocabulary.
 */
const INTERNAL_PARAMS = new Set([
  "references",
  "referenceRoles",
  "artDirection",
  "provenance",
  "lookKind",
  "lookPrompt",
  "shotPlan",
  "providerPaddingSec",
  "dispatchTiming",
  "promptProvenance",
  "continuedFrom",
  // Ours too (issue 852): the clips these paths name travelled as the video array above.
  "videoReferences",
  "durationSec",
  "output",
  // A video job's own bookkeeping (issue 3348), the set fal's client already drops: the reviewed
  // voice plan and media bindings (their bytes travel as files below), the dispatch's authority and
  // task mode, a boundary frame's identity, and the two settings this route spells differently —
  // `aspect` goes as `--aspect_ratio` and `sound` as `--generate_audio`.
  "referenceMedia",
  "audioReferences",
  "referenceScript",
  "characterName",
  "taskMode",
  "route",
  "framesField",
  "startFrame",
  "frameArtifact",
  // The take and the still a clip opened on as a reference (issue 3450): the picture itself is
  // the first of `references`, and so the first file uploaded.
  "openedOn",
  "planId",
  "passIndex",
  "sound",
  "aspect",
]);

/**
 * A video job's length in seconds, however it was filed. A plan files `durationSec`; the Bench
 * files the route's own word for the length it was asked, as `duration` (`choice.wire`), which is
 * read back through the row's list so a word the row never offered is not a length at all (Codex
 * on PR 3362: a Bench job went out with no length and skipped the price check).
 */
function jobSeconds(model: string, params: Record<string, unknown>): number | null {
  const seconds = params["durationSec"];
  if (typeof seconds === "number") return seconds;
  const wire = params["duration"];
  if (typeof wire !== "string" && typeof wire !== "number") return null;
  const declared = DURATIONS.get(model);
  const match = declared === undefined ? undefined : Object.entries(declared).find(([, word]) => word === String(wire));
  return match === undefined ? null : Number(match[0]);
}

/**
 * The job type `generate create` dispatches a row to, where the row's id is not one (issue 3564).
 * Rows are keyed on the CLI's `job_type`; a separation is the scene row's model in another mode,
 * and a second row named `seed_audio_1_5` would answer every lookup by id for both.
 */
const JOB_TYPE = new Map<string, string>([["seed_audio_1_5_separation", "seed_audio_1_5"]]);

/** The seconds a separation was priced at, from its one recording; null where it carries none. */
function separatedSeconds(params: Record<string, unknown>): number | null {
  const media = ReferenceMediaBindingsSchema.safeParse(params["referenceMedia"] ?? []);
  return media.success && media.data.length === 1 ? separationPricedSeconds(media.data[0]!.durationSec) : null;
}

/**
 * What the estimate was made of, in Higgsfield's credits: seconds × the row's rate at this size
 * for a video, the row's rate at this size for one picture. Null where the row prices neither way,
 * or a video job names no length.
 */
function pricedCredits(request: SubmitRequest): number | null {
  const row = SHIPPED_MANIFEST.models.find((entry) => entry.provider === "higgsfield" && entry.id === request.model);
  const pricing = row?.pricing;
  if (pricing?.kind === "perSecond") {
    // A scene's length is the model's to choose from its script, so it is priced at the row's
    // ceiling, as its estimate and its admission are (prompt-directed timing). A separation's is
    // the recording's, which it returns whole.
    const seconds = row?.capability === "scene-audio" ? (row.limits.maxDurationSec ?? null)
      : row?.capability === "sound-separation" ? separatedSeconds(request.params) : jobSeconds(request.model, request.params);
    if (seconds === null) return null;
    const resolution = typeof request.params["resolution"] === "string" ? request.params["resolution"] : undefined;
    const rate = (resolution !== undefined ? pricing.byResolution?.[resolution] : undefined) ?? pricing.microUsdPerSecond;
    return (seconds * rate) / HIGGSFIELD_MICRO_USD_PER_CREDIT;
  }
  if (pricing?.kind === "perImage") {
    const resolution = (request.params["output"] as { resolution?: unknown } | undefined)?.resolution;
    const rate = (typeof resolution === "string" ? pricing.byResolution?.[resolution] : undefined) ?? pricing.microUsdPerImage;
    return rate / HIGGSFIELD_MICRO_USD_PER_CREDIT;
  }
  return null;
}

/**
 * Which flag carries the size tier, per route. Most take `--resolution`; Soul takes
 * `--quality` for the same idea, and sending it `--resolution` would be an undeclared flag the
 * CLI rejects. The manifest's `tiers` already holds the provider's own *word* for each tier —
 * this holds the provider's own *name for the field*, which is the other half of the same
 * translation and the only part that varies by route.
 */
const SIZE_FLAG = new Map<string, string>([["text2image_soul_v2", "quality"]]);

/** The CLI says so itself: "tokens are short-lived. Re-run `higgsfield auth login`." */
function looksUnauthenticated(message: string): boolean {
  return /not authenticated|session expired|unauthori[sz]ed|auth login|401|403/i.test(message);
}

function firstLine(text: string): string {
  return text.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
}

function extensionFor(contentType: string): string {
  const type = contentType.toLowerCase().split(";", 1)[0];
  if (type === "image/jpeg") return "jpg";
  if (type === "image/webp") return "webp";
  if (type === "image/png") return "png";
  if (type === "video/mp4") return "mp4";
  if (type === "audio/wav" || type === "audio/x-wav" || type === "audio/wave") return "wav";
  if (type === "audio/mpeg") return "mp3";
  return "bin";
}

function extensionForReference(reference: PreparedImageReference): string {
  return extensionFor(reference.contentType);
}

/** Writes `input` (a voice sample) to `output` as MP3, with the host's own encoder (issue 3394). */
export type HiggsfieldVoiceEncoder = (input: string, output: string, signal?: AbortSignal) => Promise<void>;

/** One job as `generate create|get|list` reports it. Only the fields we act on are named. */
interface HiggsfieldJob {
  id?: string;
  status?: string;
  job_type?: string;
  result_url?: string;
  created_at?: string;
}

export class HiggsfieldClient implements ProviderClient {
  readonly id = "higgsfield" as const;
  readonly declarations: ClientDeclarations = {
    supportsIdempotencyKey: false,
    supportsLookupByKey: false,
    supportsListRecent: false,
    reportsCost: false,
  };

  constructor(
    private readonly run: CommandRunner,
    /** Results are URLs; the bytes still come over HTTP. */
    private readonly fetchImpl: FetchLike,
    /** The host's MP3 encoder for voice samples, which Higgsfield takes only as MP3 (issue 3394). */
    private readonly voiceToMp3?: HiggsfieldVoiceEncoder,
  ) {}

  /**
   * One CLI call, JSON in hand. `--no-color` because ANSI escapes would land in the parse and
   * in anything that later logs this; `--json` because the human tables are not a contract.
   */
  private async json(operation: string, args: readonly string[]): Promise<unknown> {
    const result = await this.run([...args, "--json", "--no-color"]);
    if (result.code !== 0) {
      const message = firstLine(result.stderr) || firstLine(result.stdout) || `exited ${result.code}`;
      // A signed-out CLI is a provider fault, never a work failure (R-4): the remedy is to sign
      // in, not to retry the shot.
      if (looksUnauthenticated(message)) throw new ProviderAuthError(this.id, `higgsfield: ${message}`);
      throw new Error(`higgsfield: ${operation} failed — ${message}`);
    }
    const text = result.stdout.trim();
    if (text.length === 0) return null;
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`higgsfield: ${operation} returned output that is not JSON — ${firstLine(text)}`);
    }
  }

  /**
   * What the signed-in account can actually do (R-3, D5). `account status` is the free probe
   * §2.4 asks for: it proves authentication and reports the credit balance without generating
   * anything. `auth token` would also prove it, but it prints the live token to stdout, and a
   * probe that handles a secret is a probe that can leak one.
   */
  async validateKey(_key: string): Promise<CapabilityProbe[]> {
    const unavailable = (reason: string): CapabilityProbe[] => [
      { capability: "image", available: false, reason },
      { capability: "video", available: false, reason },
      { capability: "scene-audio", available: false, reason },
      { capability: "sound-separation", available: false, reason },
    ];
    let body: unknown;
    try {
      body = await this.json("account status", ["account", "status"]);
    } catch (err) {
      if (err instanceof ProviderAuthError) {
        return unavailable("the Higgsfield CLI is not signed in — run `higgsfield auth login`");
      }
      return unavailable(err instanceof Error ? err.message : String(err));
    }
    const credits = (body as { credits?: unknown } | null)?.credits;
    // A key that authenticates and cannot pay is exactly the case R-3 exists for: say it here,
    // not at the end of composing a scene.
    if (typeof credits === "number" && credits <= 0) {
      return unavailable("this Higgsfield account has no credit left");
    }
    return [
      { capability: "image", available: true },
      { capability: "video", available: true },
      { capability: "scene-audio", available: true },
      { capability: "sound-separation", available: true },
    ];
  }

  /**
   * The length flag as this route wants it, or nothing when the row declares no lengths — the
   * provider's default is the honest answer there, and the estimate was computed the same way.
   */
  private durationArgs(model: string, params: Record<string, unknown>): string[] {
    const seconds = jobSeconds(model, params);
    if (seconds === null) return [];
    const declared = DURATIONS.get(model);
    if (declared === undefined) return [];
    const wire = declared[String(seconds)];
    if (wire === undefined) {
      // Refused, not dropped: sending nothing runs the provider's default length while the
      // estimate was computed from the seconds the job carries.
      throw new ProviderRequestRejectedError(
        `higgsfield: ${model} cannot be asked for ${seconds}s — it offers ${Object.keys(declared).join(", ")}s`,
      );
    }
    return ["--duration", wire];
  }

  // Every refusal before `generate create` is a ProviderRequestRejectedError, as the other
  // clients' local refusals are: nothing was made, so nothing was charged. A plain error here
  // read as an uncertain submit — Higgsfield takes no idempotency key — and the queue held the
  // job for the person to say whether it had been made, over the reason it had not (issue 3348).
  async submit(_key: string, request: SubmitRequest): Promise<SubmitResult> {
    const row = SHIPPED_MANIFEST.models.find((entry) => entry.provider === "higgsfield" && entry.id === request.model);
    if (row?.capability === "scene-audio" || request.capability === "scene-audio") return this.submitSceneAudio(request);
    if (row?.capability === "sound-separation" || request.capability === "sound-separation") return this.submitSeparation(request);
    const durable = request.params["references"];
    const withReferences = Array.isArray(durable) && durable.length > 0;
    const prepared = request.imageReferences ?? [];
    // The durable list is what the job promised; the prepared list is what resolved to bytes.
    // Submitting the remainder would quietly generate against a smaller set than was priced.
    if (withReferences && prepared.length !== durable.length) {
      throw new ProviderRequestRejectedError("higgsfield: not every image reference was prepared");
    }
    // Pictures and voice samples are the only media with a path to the wire here (issue 3348). A
    // clip or a loose audio file the plan carried would be dropped while the estimate counted it.
    if ((request.videoReferences?.length ?? 0) > 0 || (request.mediaAudioReferences?.length ?? 0) > 0 || request.videoSource) {
      throw new ProviderRequestRejectedError("higgsfield: this route carries pictures and voice samples only");
    }
    const taskMode = typeof request.params["taskMode"] === "string" ? request.params["taskMode"] : "generate";
    const voices = this.voiceReferences(request, taskMode, prepared.length);
    // Said before the price is asked or a picture goes up: a WAV voice cannot reach Higgsfield
    // without the host's encoder (issue 3394).
    if (this.voiceToMp3 === undefined && voices.some((voice) => voice.contentType !== "audio/mpeg")) {
      throw new ProviderRequestRejectedError("higgsfield: voice samples go up as MP3, and this host has no encoder for them");
    }

    const size = request.params["output"] as { aspect?: unknown; resolution?: unknown } | undefined;
    const video = request.capability === "video";
    const args = [
      "generate",
      "create",
      request.model,
      // A job carries many fields of the coordinator's own (an image job its `count`, a video job
      // its plan and pass), and the CLI refuses a flag its route does not declare, so only the
      // words a route reads as they stand pass through: the prompt, and a video's resolution
      // (issues 3348, 3349). Everything else is translated below or travels as a file.
      ...(video ? (["prompt", "resolution"] as const) : (["prompt"] as const)).flatMap((key) =>
        typeof request.params[key] === "string" && !INTERNAL_PARAMS.has(key) ? [`--${key}`, request.params[key] as string] : [],
      ),
      ...this.durationArgs(request.model, request.params),
      ...(request.capability === "image" && typeof size?.aspect === "string"
        ? ["--aspect_ratio", size.aspect]
        : []),
      ...(request.capability === "image" && typeof size?.resolution === "string"
        ? [`--${SIZE_FLAG.get(request.model) ?? "resolution"}`, size.resolution]
        : []),
      // The video routes' own spellings of the shape and the sound switch.
      ...(video && typeof request.params["aspect"] === "string" ? ["--aspect_ratio", request.params["aspect"]] : []),
      ...(video && typeof request.params["sound"] === "boolean" ? ["--generate_audio", String(request.params["sound"])] : []),
    ];
    await this.checkPrice(request, args);

    // The CLI takes media as a media id or a local path, and uploads a path itself inside
    // `generate create`. On Windows that upload sent an empty Content-Type to a URL signed for one:
    // S3 answered SignatureDoesNotMatch for all fifteen boards of 2026-11-30, from inside the
    // create, so each was held as an uncertain submit though nothing had been made (issue 3388).
    // Each file is uploaded first with `upload create`, the path the film's chapter 1 boards were
    // made through, and the create carries the media ids. The files are ephemeral verified bytes
    // (never journalled), so the directory is temporary and removed on every exit from here.
    const dir = withReferences || voices.length > 0 ? await mkdtemp(join(tmpdir(), "arke-higgsfield-")) : null;
    try {
      if (dir !== null) {
        for (const [index, reference] of prepared.entries()) {
          const file = join(dir, `reference-${index + 1}.${extensionForReference(reference)}`);
          await writeFile(file, reference.data);
          args.push("--image-references", await this.upload(file, request.signal));
        }
        // In the order the plan labelled them, so the prompt's @Audio1 is the first file sent.
        for (const [index, voice] of voices.entries()) {
          const file = join(dir, `voice-${index + 1}.${voice.contentType === "audio/mpeg" ? "mp3" : "wav"}`);
          await writeFile(file, voice.data);
          args.push("--audio-references", await this.upload(await this.asMp3(file, voice.contentType, request.signal), request.signal));
        }
      }
      return await this.create(args, request.signal);
    } finally {
      if (dir !== null) await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /** `generate create`, once its media are up: the job id, or the reason nothing was made. */
  private async create(args: readonly string[], signal?: AbortSignal): Promise<SubmitResult> {
    // A cancel that landed while the price was asked or the files written aborts this signal
    // and nothing else: the CLI runs take none. Unchecked, the clip was made after it.
    signal?.throwIfAborted();
    let body: unknown;
    try {
      body = await this.json("submit", args);
    } catch (err) {
      // Higgsfield refuses a job past the plan's concurrent limit with rate_limit_reached before
      // making anything. From inside the create it read as an uncertain submit, and Board 10 was
      // held for the person to reconcile though no job existed (issue 3401): a busy account is
      // waited out, as any witnessed refusal of a full lane is.
      if (err instanceof Error && /"error_type"\s*:\s*"rate_limit_reached"/.test(err.message)) {
        const limit = /"concurrent_jobs_limit"\s*:\s*(\d+)/.exec(err.message)?.[1];
        throw new ProviderBusyError(`higgsfield: the account is already running ${limit ?? "its limit of"} jobs; this one waits`, { witnessed: true });
      }
      throw err;
    }
    // A single create returns one job; the CLI wraps batches in an array. Its current answer is
    // an array of bare job ids (`["<id>"]`, every create of 2026-11-28 and 29, issue 3348), where
    // older releases sent job objects; both are read, or every job dies here unsubmitted.
    const first = Array.isArray(body) ? body[0] : body;
    const jobId = typeof first === "string" ? first : (first as HiggsfieldJob | null)?.id;
    if (typeof jobId !== "string" || jobId.length === 0) {
      throw new Error("higgsfield: submit returned no job id");
    }
    return { remoteId: jobId, acceptedAt: new Date().toISOString() };
  }

  /**
   * Seed Audio 1.5's scene (issue 3519): a script performed with its sound, from up to six of the
   * characters' voice clips, as fal's text-to-audio performs it. The clips are the reviewed ones,
   * checked byte for byte and second for second against their bindings before any goes up, as
   * fal's client checks them. Higgsfield's route takes no picture, so a scene with one is refused.
   *
   * The CLI checks its own flags, and on Seed Audio its defaults fail that check: a create without
   * `--dialogue_enhancement` set was refused with "dubbing settings are only supported for
   * translation" (2026-12-07), at every combination of script, voices and clip. The setting belongs
   * to translation, so it goes out as off, with the mode said out loud.
   */
  private async submitSceneAudio(request: SubmitRequest): Promise<SubmitResult> {
    const row = SHIPPED_MANIFEST.models.find((entry) => entry.provider === "higgsfield" && entry.id === request.model);
    if (row?.capability !== "scene-audio" || request.capability !== "scene-audio") {
      throw new ProviderRequestRejectedError("higgsfield: incompatible scene audio model");
    }
    const problem = referenceInputProblem(row, request.params);
    if (problem) throw new ProviderRequestRejectedError(`higgsfield: ${problem}`);
    if ((request.imageReferences?.length ?? 0) > 0 || (request.videoReferences?.length ?? 0) > 0 || request.videoSource ||
        (request.audioReferences?.length ?? 0) > 0 || request.voiceReference || request.audioSource || (request.audioInputs?.length ?? 0) > 0) {
      throw new ProviderRequestRejectedError("higgsfield: scene audio takes only a script and its reviewed voice clips");
    }
    const bindings = ReferenceMediaBindingsSchema.parse(request.params["referenceMedia"] ?? []).filter((ref) => ref.kind === "audio");
    const clips = request.mediaAudioReferences ?? [];
    if (clips.length !== bindings.length) throw new ProviderRequestRejectedError("higgsfield: incomplete scene voice clips");
    for (const [index, clip] of clips.entries()) {
      const binding = bindings[index]!;
      if (!["audio/mpeg", "audio/wav", "audio/x-wav"].includes(clip.contentType) || clip.data.byteLength > 15_000_000 ||
          !createHash("sha256").update(clip.data).digest("hex").startsWith(binding.hash.replace(/^sha256:/, "")) ||
          !Number.isFinite(clip.durationSec) || clip.durationSec < (row.limits.minReferenceAudioFileSec ?? 0) ||
          clip.durationSec > (row.limits.maxReferenceAudioFileSec ?? Infinity) || Math.abs(clip.durationSec - binding.durationSec) > 0.15) {
        throw new ProviderRequestRejectedError("higgsfield: voice clip bytes do not match the reviewed binding");
      }
    }
    if (this.voiceToMp3 === undefined && clips.some((clip) => clip.contentType !== "audio/mpeg")) {
      throw new ProviderRequestRejectedError("higgsfield: voice samples go up as MP3, and this host has no encoder for them");
    }
    const args = ["generate", "create", request.model, "--prompt", request.params["prompt"] as string,
      "--mode", "generate", "--format", "wav", "--dialogue_enhancement", "off"];
    await this.checkPrice(request, args);
    const dir = clips.length > 0 ? await mkdtemp(join(tmpdir(), "arke-higgsfield-")) : null;
    try {
      // In the order they were reviewed, so the script's "reference 1" is the first clip sent.
      for (const [index, clip] of clips.entries()) {
        const file = join(dir!, `voice-${index + 1}.${clip.contentType === "audio/mpeg" ? "mp3" : "wav"}`);
        await writeFile(file, clip.data);
        args.push("--audio-references", await this.upload(await this.asMp3(file, clip.contentType, request.signal), request.signal));
      }
      return await this.create(args, request.signal);
    } finally {
      if (dir !== null) await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /**
   * Seed Audio 1.5's stem separation (issue 3564): one recording split, as the Cut's Remove music
   * asks it, with the arguments that passed the CLI's own rules on 2026-12-08. Its defaults fail
   * them: without the dubbing setting said off it refuses with "dubbing settings are only supported
   * for translation", without the three voice controls said 0 "voice controls are only supported
   * for generation", and without one variation "translation and separation support one variation".
   *
   * The recording is checked against the one priced, byte for byte and second for second, before it
   * goes up. It goes up before the price is asked: the price is the recording's length, so a quote
   * without it is no quote, and an upload is free and makes nothing.
   */
  private async submitSeparation(request: SubmitRequest): Promise<SubmitResult> {
    const row = SHIPPED_MANIFEST.models.find((entry) => entry.provider === "higgsfield" && entry.id === request.model);
    const jobType = row === undefined ? undefined : JOB_TYPE.get(row.id) ?? row.id;
    if (row?.capability !== "sound-separation" || request.capability !== "sound-separation" || jobType === undefined) {
      throw new ProviderRequestRejectedError("higgsfield: incompatible separation model");
    }
    const problem = referenceInputProblem(row, request.params);
    if (problem) throw new ProviderRequestRejectedError(`higgsfield: ${problem}`);
    if ((request.imageReferences?.length ?? 0) > 0 || (request.videoReferences?.length ?? 0) > 0 || request.videoSource ||
        (request.audioReferences?.length ?? 0) > 0 || request.voiceReference || request.audioSource || (request.audioInputs?.length ?? 0) > 0) {
      throw new ProviderRequestRejectedError("higgsfield: a separation takes one recording and nothing else");
    }
    const binding = ReferenceMediaBindingsSchema.parse(request.params["referenceMedia"])[0]!;
    const recording = request.mediaAudioReferences?.length === 1 ? request.mediaAudioReferences[0] : undefined;
    if (!recording || !["audio/mpeg", "audio/wav", "audio/x-wav"].includes(recording.contentType) || recording.data.byteLength > 15_000_000 ||
        !createHash("sha256").update(recording.data).digest("hex").startsWith(binding.hash.replace(/^sha256:/, "")) ||
        !Number.isFinite(recording.durationSec) || Math.abs(recording.durationSec - binding.durationSec) > 0.15) {
      throw new ProviderRequestRejectedError("higgsfield: the recording does not match the one priced");
    }
    if (this.voiceToMp3 === undefined && recording.contentType !== "audio/mpeg") {
      throw new ProviderRequestRejectedError("higgsfield: recordings go up as MP3, and this host has no encoder for them");
    }
    const args = ["generate", "create", jobType, "--prompt", request.params["prompt"] as string,
      "--mode", "stem_separation", "--format", "wav", "--dialogue_enhancement", "off",
      "--speech_rate", "0", "--loudness_rate", "0", "--pitch_rate", "0", "--batch_size", "1"];
    const dir = await mkdtemp(join(tmpdir(), "arke-higgsfield-"));
    try {
      const file = join(dir, `recording.${recording.contentType === "audio/mpeg" ? "mp3" : "wav"}`);
      await writeFile(file, recording.data);
      args.push("--audio-references", await this.upload(await this.asMp3(file, recording.contentType, request.signal), request.signal));
      await this.checkPrice(request, args);
      return await this.create(args, request.signal);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /**
   * A voice sample as Higgsfield takes it: MP3 (issue 3394). For a WAV, its upload service signs a
   * URL for a `.mp3` object, and the WAV bytes the CLI sends never match it: all thirteen voiced
   * boards of 2026-11-30 were refused with SignatureDoesNotMatch, while the same sample converted
   * to MP3 went up. The sample's bytes have already been checked against the reviewed binding
   * (`voiceReferences`), so what is converted is the reviewed recording. A host with no encoder
   * refuses the job here, before anything is made.
   */
  private async asMp3(file: string, contentType: string, signal?: AbortSignal): Promise<string> {
    if (contentType === "audio/mpeg") return file;
    if (this.voiceToMp3 === undefined) {
      throw new ProviderRequestRejectedError("higgsfield: voice samples go up as MP3, and this host has no encoder for them");
    }
    const mp3 = file.replace(/\.[^.\\/]+$/, "") + ".mp3";
    try {
      await this.voiceToMp3(file, mp3, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new ProviderRequestRejectedError(`higgsfield: the voice sample could not be converted to MP3 — ${err instanceof Error ? err.message : String(err)}`);
    }
    return mp3;
  }

  /**
   * One reference file uploaded on its own, answered with the media id `generate create` takes in
   * its place (issue 3388). An upload that failed made nothing, so it is marked as a submission
   * that was not made, as a failed price check is: the queue reads its class (offline, transient,
   * refused) instead of asking whether a clip was made.
   */
  private async upload(file: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    let body: unknown;
    try {
      body = await this.json("upload", ["upload", "create", file]);
    } catch (err) {
      if (err instanceof ProviderAuthError || !(err instanceof Error)) throw err;
      throw Object.assign(err, { submissionRejected: true as const });
    }
    const id = (body as { id?: unknown } | null)?.id;
    if (typeof id !== "string" || id.length === 0) throw new ProviderRequestRejectedError("higgsfield: an upload returned no media id");
    return id;
  }

  /**
   * The voice samples, checked against the plan the person reviewed before any is written out
   * (issue 3348), as fal's client checks its own: the same count, the labels in order, the same
   * bytes, inside the route's budget. Wan takes a sample's timbre for lines written in the prompt;
   * a recorded performance to play back is not what this route was proven on, so it is refused.
   */
  private voiceReferences(request: SubmitRequest, taskMode: string, images: number): NonNullable<SubmitRequest["audioReferences"]> {
    const plan = request.params["audioReferences"] === undefined ? null : CharacterAudioPlanSchema.parse(request.params["audioReferences"]);
    const audio = request.audioReferences ?? [];
    if (plan?.problems.length || (plan?.disabled && (audio.length || plan.references.length)) || audio.length !== (plan?.references.length ?? 0)) {
      throw new ProviderRequestRejectedError("higgsfield: incomplete audio reference plan");
    }
    if (plan === null || audio.length === 0) return [];
    const route = characterAudioRoute({ provider: "higgsfield", id: request.model }, taskMode);
    if (!route || plan.route !== route.endpoint || images === 0 || images > route.maxImages || audio.length > route.maxFiles ||
        images + audio.length > route.maxCombinedReferences) {
      throw new ProviderRequestRejectedError("higgsfield: unsupported audio reference route or budget");
    }
    if (!route.supportsPerformanceSync && plan.references.some((ref) => ref.intent === "performance-sync")) {
      throw new ProviderRequestRejectedError("higgsfield: this route takes voice samples, not recorded performances");
    }
    const seconds = plan.references.reduce((sum, ref) => sum + (referenceAudioAsset(ref).provenance.outputTechnical.durationSec ?? Infinity), 0);
    if (seconds > route.maxTotalDurationSec) throw new ProviderRequestRejectedError("higgsfield: audio duration exceeds route limit");
    for (const [index, clip] of audio.entries()) {
      const frozen = plan.references[index]!;
      if (!route.formats.includes(clip.contentType) || clip.data.byteLength > route.maxBytesPerFile || frozen.label !== `@Audio${index + 1}` ||
          `sha256:${createHash("sha256").update(clip.data).digest("hex")}` !== referenceAudioAsset(frozen).provenance.outputHash) {
        throw new ProviderRequestRejectedError("higgsfield: audio bytes do not match the reviewed binding");
      }
    }
    return audio;
  }

  /**
   * Higgsfield's own price for this job, asked before it is made (issues 3348, 3349; R-14), for a
   * picture as for a clip. The row's figure is what the person accepted; a quote above it means
   * Higgsfield's price has moved, and the job is refused rather than charged at a rate nobody saw.
   * `generate cost` is free, and is asked without the media, which the price does not depend on:
   * the film's boards were quoted 1.5 credits a second at 720p carrying nine pictures and two
   * voices, and so was a bare prompt. A separation is the exception: it is priced by its recording,
   * which is asked with it, and one that cannot say its price is not made (issue 3564).
   */
  private async checkPrice(request: SubmitRequest, createArgs: readonly string[]): Promise<void> {
    const priced = pricedCredits(request);
    if (priced === null && request.capability === "sound-separation") throw new ProviderRequestRejectedError("higgsfield: a separation needs its recording's length to be priced");
    if (priced === null) return;
    let body: unknown;
    try {
      body = await this.json("price check", ["generate", "cost", ...createArgs.slice(2)]);
    } catch (err) {
      // A price check that failed made nothing, so the queue may read its class (offline,
      // transient, refused) and act on it, instead of asking whether a clip was made. A signed-out
      // CLI already says so, as a provider fault.
      if (err instanceof ProviderAuthError || !(err instanceof Error)) throw err;
      throw Object.assign(err, { submissionRejected: true as const });
    }
    const credits = (body as { credits?: unknown } | null)?.credits;
    if (typeof credits !== "number") throw new ProviderRequestRejectedError("higgsfield: the price check returned no credits");
    // A hundredth of a credit of slack for floating point in a quote made of halves and quarters.
    if (credits > priced + 0.01) {
      throw new ProviderRequestRejectedError(
        `higgsfield: ${request.model} now asks ${credits} credits for this job, above the ${priced} it was priced at — update the Studio before making it`,
      );
    }
  }

  async poll(_key: string, remoteId: string): Promise<PollResult> {
    const body = await this.json("status read", ["generate", "get", remoteId]);
    const remote = (body as HiggsfieldJob | null)?.status ?? "unknown";
    switch (remote) {
      case "completed":
      case "succeeded":
        return { state: "succeeded" };
      case "queued":
      case "pending":
      // A charged Wan board's first poll answered "waiting" (2026-11-30), and the job was failed
      // and left unwatched while Higgsfield went on making it (issue 3394).
      case "waiting":
        return { state: "queued" };
      case "in_progress":
      case "processing":
      case "running":
      case "started":
        return { state: "running" };
      case "canceled":
      case "cancelled":
        return { state: "cancelled" };
      case "failed":
      case "error":
      case "rejected":
      case "nsfw":
        return { state: "failed", error: `higgsfield: status "${remote}"` };
      default:
        // Loud, like fal's: an unrecognised value is named rather than watched forever. Only
        // "completed" has been seen against a live account, so a miss here should read as a
        // legible failure with the provider's own word in it.
        return { state: "failed", error: `higgsfield: unexpected status "${remote}"` };
    }
  }

  async fetchArtifacts(_key: string, remoteId: string, _context?: ProviderCallContext, options?: ArtifactFetchOptions): Promise<FetchedArtifact[]> {
    return withArtifactTransfer(options, (signal, limits) => this.fetchResult(remoteId, signal, limits));
  }

  private async fetchResult(remoteId: string, signal: AbortSignal, limits: ReturnType<typeof artifactTransferLimits>): Promise<FetchedArtifact[]> {
    const body = await this.json("result fetch", ["generate", "get", remoteId]);
    // The CLI retains its own bounded command lifetime; cancellation cannot start a later download.
    signal.throwIfAborted();
    const job = body as (HiggsfieldJob & { result_url?: string }) | null;
    const url = job?.result_url;
    // `min_result_url` is deliberately ignored: it is a webp thumbnail of the result, not the
    // result, and filing it would land a preview where the take should be.
    if (typeof url !== "string" || url.length === 0) return [];
    const res = await this.fetchImpl(url, { signal });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new Error(`higgsfield: result download failed (HTTP ${res.status})`);
    }
    const contentType = res.headers.get("content-type") ?? "application/octet-stream";
    return [
      {
        name: `output-1.${extensionFor(contentType)}`,
        contentType,
        data: await readArtifactBody(res, artifactResultReadLimit(0, limits), signal),
      },
    ];
  }

  /**
   * The CLI has no cancel verb — `generate` is cost, create, get, list, wait and workflow, and
   * nothing else. Stopping here means we stop watching; the remote job runs on and bills. The
   * dispatcher already tolerates a cancel that does nothing, but the user must be told that
   * this one does (§2.10), which is the UI's job rather than this method's.
   */
  async cancel(_key: string, _remoteId: string): Promise<void> {
    return;
  }
}
