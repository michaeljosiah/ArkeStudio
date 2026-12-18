import { createHash } from "node:crypto";
import { artifactResultReadLimit, FrozenImageProviderSchema, imageProviderPrompt,
  type FrozenImageProvider, type ImageProviderId } from "@arke-studio/contracts";
import { ProviderArtifactLimitError, ProviderRequestRejectedError, type ArtifactFetchOptions, type FetchLike,
  type PollResult, type ProviderCallCapture, type ProviderCallContext, type ProviderOperation, type SubmitRequest } from "../types.js";
import { readArtifactBody } from "./artifact-body.js";
import { withArtifactTransfer } from "./artifact-transfer.js";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

// Changing the origin requires new consent. Updating the price does not move a key.
export function imageProviderId({ packageId, provider }: FrozenImageProvider): ImageProviderId {
  return `image-jobs-v1:${packageId}/${provider.id}@${hash(provider.origin)}`;
}

export interface ImageJobsHost {
  fetch: FetchLike;
  normalizePng(bytes: Uint8Array): Uint8Array;
  capture?: ProviderCallCapture<ImageProviderId>;
}

function jobId(value: unknown, key: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{32}$/.test(value) || value.includes(key))
    throw new Error("Invalid image job identifier.");
  return value;
}

const invalid = "The image service did not return a valid reply.";
const maxPng = 16 * 1024 * 1024;

/** SPEC-068 R-19. A host adapter for one fixed protocol, bound to one frozen destination. */
export class ImageJobsClient {
  readonly declarations = { supportsIdempotencyKey: true, supportsLookupByKey: true, supportsListRecent: false, reportsCost: false };
  readonly id: ImageProviderId;
  private readonly source: FrozenImageProvider;

  constructor(source: FrozenImageProvider, private readonly host: ImageJobsHost) {
    this.source = FrozenImageProviderSchema.parse(source);
    this.id = imageProviderId(this.source);
  }

  // Capture routing and outcome only. A service can echo credentials in any response field.
  private async request<T>(operation: ProviderOperation, key: string, path: string, method: string,
    context: ProviderCallContext | undefined, read: (response: Response, signal: AbortSignal) => Promise<T>,
    options: { signal?: AbortSignal; payload?: string; replayKey?: string } = {}): Promise<T> {
    if (!/^[\x21-\x7e]{8,4096}$/.test(key)) throw new ProviderRequestRejectedError("Check this service's bearer token in Extensions.");
    const endpoint = this.source.provider.origin + "/v1/" + path;
    const capture = this.host.capture;
    const call = await capture?.start({ provider: this.id, operation, context, method, endpoint, headers: {}, body: null });
    let recorded = false;
    let credentialFault: number | undefined;
    const timeout = AbortSignal.timeout(operation === "fetch-artifacts" ? 60_000 : 15_000);
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    try {
      const response = await this.host.fetch(endpoint, {
        method, redirect: "manual", credentials: "omit", signal, body: options.payload,
        headers: {
          Authorization: "Bearer " + key,
          ...(options.payload ? { "Content-Type": "application/json" } : {}),
          ...(options.replayKey ? { "Idempotency-Key": options.replayKey } : {}),
        },
      });
      const status = response.status;
      if (status === 401 || status === 403) credentialFault = status;
      if (call) await capture!.respond(call, { status, headers: {} });
      if (!response.ok || response.redirected || (response.url && response.url !== endpoint)) {
        await response.body?.cancel().catch(() => {});
        if (call) await capture!.finish(call, { status, headers: {}, body: null });
        recorded = true;
        throw new Error(invalid);
      }
      const value = await read(response, signal);
      if (call) await capture!.finish(call, { status, headers: {}, body: null });
      return value;
    } catch (error) {
      if (call && !recorded) await capture!.fail(call, new Error(invalid)).catch(() => {});
      if (credentialFault) throw new Error("HTTP " + credentialFault + " · Check this service's token in Extensions.");
      if (error instanceof ProviderArtifactLimitError && operation === "fetch-artifacts") throw error;
      throw new Error(invalid);
    }
  }

  private json(operation: ProviderOperation, key: string, path: string, method: string,
    context?: ProviderCallContext, options?: { signal?: AbortSignal; payload?: string; replayKey?: string }) {
    return this.request(operation, key, path, method, context, async (response, signal) => {
      if (response.headers.get("content-type")?.split(";")[0] !== "application/json") {
        await response.body?.cancel();
        throw new Error(invalid);
      }
      const bytes = await readArtifactBody(response, 4096, signal);
      const result: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error(invalid);
      return result as Record<string, unknown>;
    }, options);
  }

  async probe(key: string): Promise<void> {
    const reply = await this.json("validate", key, "capabilities", "GET");
    if (reply.protocol !== "image-jobs-v1" || reply.image !== true || reply.idempotencyLookup !== true)
      throw new Error("This account needs image generation and job lookup.");
  }

  async submit(key: string, request: SubmitRequest, context?: ProviderCallContext) {
    if (!request.idempotencyKey || request.imageReferences?.length || request.videoReferences?.length ||
        request.audioReferences?.length || request.videoSource || request.mediaAudioReferences?.length)
      throw new ProviderRequestRejectedError("This service needs one text prompt and a job key.");
    let prompt: string;
    try { prompt = imageProviderPrompt(this.source, request); }
    catch { throw new ProviderRequestRejectedError("Review the image model and prompt in Extensions."); }
    const reply = await this.json("submit", key, "jobs", "POST", context, {
      signal: request.signal, payload: JSON.stringify({ prompt }), replayKey: hash(request.idempotencyKey),
    });
    return { remoteId: jobId(reply.id, key) };
  }

  async lookupByKey(key: string, idempotencyKey: string, context?: ProviderCallContext) {
    const reply = await this.json("lookup-by-key", key, "requests/" + hash(idempotencyKey), "GET", context);
    // A failed or empty lookup is inconclusive. The queue must never infer safe resubmission.
    return { remoteId: jobId(reply.id, key) };
  }

  async poll(key: string, remoteId: string, context?: ProviderCallContext): Promise<PollResult> {
    const { state } = await this.json("poll", key, "jobs/" + jobId(remoteId, key), "GET", context);
    if (state === "queued" || state === "running" || state === "succeeded" || state === "cancelled") return { state };
    if (state === "failed") return { state, error: "The image service reported a failure." };
    throw new Error(invalid);
  }

  async cancel(key: string, remoteId: string, context?: ProviderCallContext): Promise<void> {
    const reply = await this.json("cancel", key, "jobs/" + jobId(remoteId, key), "DELETE", context);
    if (reply.state !== "cancelled") throw new Error(invalid);
  }

  fetchArtifacts(key: string, remoteId: string, context?: ProviderCallContext, options?: ArtifactFetchOptions) {
    return withArtifactTransfer(options, (signal, limits) =>
      this.request("fetch-artifacts", key, "jobs/" + jobId(remoteId, key) + "/image", "GET", context, async (res, readSignal) => {
        if (res.headers.get("content-type") !== "image/png") {
          await res.body?.cancel();
          throw new Error(invalid);
        }
        const limit = Math.min(maxPng, artifactResultReadLimit(0, limits));
        const data = this.host.normalizePng(await readArtifactBody(res, limit, readSignal));
        if (!data.length || data.length > limit) throw new ProviderArtifactLimitError();
        return [{ name: "image.png", contentType: "image/png", data }];
      }, { signal }));
  }
}
