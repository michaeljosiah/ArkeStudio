import {
  ARTIFACT_RESULT_LIMITS,
  artifactResultReadLimit,
  characterAudioRoute,
  estimateMicroUsd,
  referenceInputProblem,
  type CapabilityProbe,
  type ClientDeclarations,
} from "@arke-studio/contracts";
import { SHIPPED_MANIFEST } from "../manifest-data.js";
import {
  ProviderAuthError,
  ProviderBusyError,
  ProviderPaymentRequiredError,
  ProviderRequestRejectedError,
  type ArtifactFetchOptions,
  type FetchedArtifact,
  type FetchLike,
  type PollResult,
  type ProviderCallContext,
  type ProviderClient,
  type SubmitRequest,
  type SubmitResult,
} from "../types.js";
import { readArtifactBody } from "./artifact-body.js";
import { withArtifactTransfer } from "./artifact-transfer.js";
import { classifyRefusal, tryProbe } from "./http.js";
import { wanVoices } from "./wan-voices.js";

const API = "https://api.martllm.com/v1";
const VIDEO = API + "/video/generations";
const HAPPY = SHIPPED_MANIFEST.models.find(row => row.provider === "martllm" && row.id === "happy-wan-martllm")!;
const MODEL = characterAudioRoute(HAPPY)!.endpoint;
const MAX_BODY = 40_000_000;

function headers(key: string) {
  return { Authorization: "Bearer " + key, "Content-Type": "application/json" };
}

function jobId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,255}$/.test(value)) throw new Error("MartLLM returned an invalid job ID.");
  return value;
}

function microUsd(value: unknown): number | undefined {
  if (typeof value !== "number" || value < 0) return undefined;
  const amount = Math.round(value * 1_000_000);
  return Number.isSafeInteger(amount) ? amount : undefined;
}

function reject(message: string): never {
  throw new ProviderRequestRejectedError("MartLLM: " + message);
}

function payload(request: SubmitRequest) {
  const { params, imageReferences: pictures = [] } = request;
  if (request.model !== HAPPY.id || request.capability !== "video" || (params.taskMode ?? "generate") !== "generate" ||
      request.videoReferences?.length || request.videoSource || request.mediaAudioReferences?.length || request.audioInputs?.length ||
      request.audioSource || request.voiceReference) reject("Happy Wan takes pictures and character voices only.");
  const problem = referenceInputProblem(HAPPY, params);
  if (problem) reject(problem);
  if (!Array.isArray(params.references) || pictures.length !== params.references.length ||
      pictures.some(picture => !picture.data.length || !["image/png", "image/jpeg", "image/webp"].includes(picture.contentType)))
    reject("A reference picture is missing or unsupported.");
  const voices = wanVoices("martllm", request, "generate", pictures.length);
  // The Bench stores the duration's wire value and a scene stores seconds.
  const duration = typeof params.durationSec === "number" ? params.durationSec
    : typeof params.duration === "string" || typeof params.duration === "number" ? Number(params.duration) : NaN;
  const resolution = params.resolution ?? "720p", aspect = params.aspect ?? "16:9";
  if (!Number.isInteger(duration) || !HAPPY.limits.durations?.[duration] ||
      typeof resolution !== "string" || !HAPPY.limits.resolutions?.includes(resolution) ||
      typeof aspect !== "string" || !HAPPY.limits.aspects?.includes(aspect) ||
      typeof params.prompt !== "string" || !params.prompt.trim() || (params.sound !== undefined && typeof params.sound !== "boolean"))
    reject("Check the prompt, duration, resolution, shape and sound for Happy Wan.");
  const ceiling = estimateMicroUsd(HAPPY, { durationSec: duration, resolution });
  const approved = request.maxCostMicroUsd ?? ceiling;
  if (!Number.isSafeInteger(approved) || approved <= 0) reject("Review the price before generating.");
  const bytes = [...pictures, ...voices].reduce((sum, file) => sum + 4 * Math.ceil(file.data.length / 3), 0);
  if (bytes > MAX_BODY) reject("Reduce the reference files to fit a 40 MB request.");
  const inline = (file: { contentType: string; data: Uint8Array }) =>
    "data:" + file.contentType + ";base64," + Buffer.from(file.data).toString("base64");
  return {
    model: MODEL, prompt: params.prompt, duration_seconds: duration, aspect_ratio: aspect, resolution,
    input_images: pictures.map(inline),
    ...(voices.length ? { audio_url: voices.map(inline) } : {}),
    ...(typeof params.sound === "boolean" ? { audio: params.sound } : {}),
    max_cost: Math.min(ceiling, approved) / 1_000_000,
  };
}

interface Reply {
  id?: unknown;
  status?: unknown;
  model?: unknown;
  valid?: unknown;
  corrected?: unknown;
  within_max_cost?: unknown;
  cost_usd?: unknown;
  progress?: unknown;
  usage?: { cost_usd?: unknown; cost_pending?: boolean };
  available_usd?: unknown;
}

function changed(reply: Reply): boolean {
  return (reply.model !== undefined && reply.model !== MODEL) ||
    (reply.corrected != null && (!Array.isArray(reply.corrected) || reply.corrected.length > 0));
}

/** https://martllm.com/docs/media — always construct URLs here. The key belongs only to MartLLM. */
export class MartLlmClient implements ProviderClient {
  readonly id = "martllm";
  readonly declarations: ClientDeclarations = {
    supportsIdempotencyKey: true, holdUncertainSubmit: true, supportsLookupByKey: false,
    supportsListRecent: false, reportsCost: true,
  };

  constructor(private readonly fetchImpl: FetchLike) {}

  private async json(key: string, url: string, init: RequestInit = {}): Promise<Reply> {
    const res = await this.fetchImpl(url, { ...init, redirect: "error", headers: { ...headers(key), ...init.headers } });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      const failed = `MartLLM request failed (HTTP ${res.status}).`;
      if (res.status === 402) throw new ProviderPaymentRequiredError("MartLLM needs more credit (HTTP 402).");
      // A conflict can mean a previous job already exists under this key.
      if (res.status === 409 || res.status === 408) throw new Error(failed);
      throw classifyRefusal(this.id, res.status, {
        auth: "MartLLM rejected this key (HTTP 401).", busy: "MartLLM is busy (HTTP 429).", failed,
      });
    }
    const bytes = await readArtifactBody(res, ARTIFACT_RESULT_LIMITS.maxRemoteMetadataBytes, init.signal ?? undefined);
    if (!bytes.length && init.method === "DELETE") return {};
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid MartLLM response.");
    return body;
  }

  async validateKey(key: string): Promise<CapabilityProbe[]> {
    const result = await tryProbe(() => this.json(key, API + "/balance"));
    const reason = !result.ok ? (result.auth ? "MartLLM rejected this key" : "Could not check the MartLLM balance")
      : typeof result.value.available_usd !== "number" ? "MartLLM returned no balance"
      : result.value.available_usd <= 0 ? "Add credit to MartLLM and test again" : null;
    return [{ capability: "video", available: reason === null, ...(reason ? { reason } : {}) }];
  }

  async submit(key: string, request: SubmitRequest): Promise<SubmitResult> {
    request.signal?.throwIfAborted();
    const input = payload(request);
    const check = JSON.stringify({ ...input, validate: true });
    if (Buffer.byteLength(check) > MAX_BODY) reject("Reduce the reference files to fit a 40 MB request.");
    // Validation is free. A lost response here cannot mean a paid job was started.
    const quote = await this.json(key, VIDEO, { method: "POST", body: check, ...(request.signal ? { signal: request.signal } : {}) })
      .catch(error => {
        request.signal?.throwIfAborted();
        if (error instanceof ProviderAuthError || error instanceof ProviderBusyError || error instanceof ProviderRequestRejectedError) throw error;
        return reject("Could not check the price. No generation was submitted.");
      });
    if (quote.valid !== true || changed(quote)) reject("The exact Happy Wan settings are unavailable. Review the request.");
    const price = microUsd(quote.cost_usd);
    if (price === undefined || price > Math.round(input.max_cost * 1_000_000) || quote.within_max_cost === false)
      reject("The current offer exceeds the approved price or has no quote.");
    request.signal?.throwIfAborted();
    // Let enqueue return its ID even if the user cancels mid-flight. The dispatcher can then
    // cancel that exact job. Keep the payload stable across attempts and cap any seller change.
    const accepted = await this.json(key, VIDEO, {
      method: "POST", body: JSON.stringify(input),
      ...(request.idempotencyKey ? { headers: { "Idempotency-Key": request.idempotencyKey } } : {}),
    });
    return { remoteId: jobId(accepted.id), acceptedAt: new Date().toISOString() };
  }

  async poll(key: string, remoteId: string): Promise<PollResult> {
    const reply = await this.json(key, VIDEO + "/" + jobId(remoteId));
    if (reply.id !== remoteId) throw new Error("MartLLM returned another job's status.");
    switch (reply.status) {
      case "queued": return { state: "queued" };
      case "running": {
        const progress = reply.progress;
        return { state: "running", ...(typeof progress === "number" && progress >= 0 && progress <= 1 ? { progress } : {}) };
      }
      case "canceled": return { state: "cancelled", costMicroUsd: 0 };
      case "failed":
      case "expired": return { state: "failed", error: "MartLLM generation " + reply.status + ".", costMicroUsd: 0 };
      case "succeeded": {
        // The file can be ready before the final bill. Keep polling the same job in that gap.
        if (reply.usage?.cost_pending) return { state: "running" };
        const costMicroUsd = microUsd(reply.usage?.cost_usd);
        if (costMicroUsd === undefined) throw new Error("MartLLM has not reported a final charge.");
        if (changed(reply)) return { state: "failed", costMicroUsd, error: "MartLLM changed the requested settings. Check the result in MartLLM Activity." };
        return { state: "succeeded", costMicroUsd };
      }
      default: throw new Error("Unknown MartLLM job status.");
    }
  }

  async fetchArtifacts(key: string, remoteId: string, _context?: ProviderCallContext, options?: ArtifactFetchOptions): Promise<FetchedArtifact[]> {
    return withArtifactTransfer(options, async (signal, limits) => {
      const res = await this.fetchImpl(API + "/media/artifacts/" + jobId(remoteId) + "/0", { headers: headers(key), signal });
      const type = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (!res.ok || (type !== "video/mp4" && type !== "application/octet-stream")) {
        void res.body?.cancel().catch(() => {});
        throw new Error(`MartLLM video unavailable (HTTP ${res.status}).`);
      }
      const data = await readArtifactBody(res, artifactResultReadLimit(0, limits), signal);
      if (!data.length) throw new Error("MartLLM returned an empty video.");
      return [{ name: "output-1.mp4", contentType: "video/mp4", data }];
    });
  }

  async cancel(key: string, remoteId: string): Promise<void> {
    await this.json(key, VIDEO + "/" + jobId(remoteId), { method: "DELETE" });
  }
}
