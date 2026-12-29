import { createHash } from "node:crypto";
import { ARTIFACT_RESULT_LIMITS, artifactResultReadLimit, checkHappyWanReferences, happyWanBody, takeRequestMaterial, topviewBudget, topviewProblem, topviewRefusal,
  HAPPY_WAN_CAMERA_BYTES, takeMediaInputs, type CapabilityProbe, type TopviewPricing, type TopviewSubmission } from "@arke-studio/contracts";
import { ProviderArtifactLimitError, ProviderAuthError, ProviderPaymentRequiredError, ProviderRequestRejectedError,
  type ArtifactFetchOptions, type FetchLike, type PollResult, type ProviderCallContext, type ProviderClient,
  type SubmitRequest, type SubmitResult } from "../types.js";
import { withArtifactTransfer } from "./artifact-transfer.js";
import { readArtifactBody } from "./artifact-body.js";
import { ProviderTransportError, providerResponseTransportError } from "../transport.js";

const api = "https://api.topview.ai";
const route = "/v1/common_task/omni_reference/task";
const sha = (value: Uint8Array | string) => "sha256:" + createHash("sha256").update(value).digest("hex");
const reject = (reason: string): never => { throw new ProviderRequestRejectedError(reason); };
function identity(key: string) {
  const match = /^([a-zA-Z0-9_.@-]{1,160}):([^\s:]+)$/.exec(key);
  if (!match) throw new ProviderAuthError("topview", "Enter the Topview UID and API key together as UID:API_KEY.");
  return { uid: match[1]!, token: match[2]! };
}

function credits(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") throw new Error("Missing Topview credit amount.");
  const raw = String(value);
  if (!/^\d+(?:\.\d{1,6})?$/.test(raw)) throw new Error("Invalid Topview credit amount.");
  const [units, fraction = ""] = raw.split(".");
  const micros = Number(units + fraction.padEnd(6, "0"));
  if (!Number.isSafeInteger(micros)) throw new Error("Topview credit amount out of range.");
  return micros;
}

type Reply = Record<string, unknown>;
function object(value: unknown): Reply {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Unexpected Topview reply.");
  return value as Reply;
}
function handle(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.-]{1,256}$/.test(value)) throw new Error("Invalid Topview task or file ID.");
  return value;
}
const r2Account = "5b6c981ebeb77b3e3566ffc9ba8be751.r2.cloudflarestorage.com";
function mediaUrl(value: unknown, purpose: "upload" | "download") {
  if (typeof value !== "string") throw new Error("Missing Topview media.");
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Invalid Topview media address."); }
  // Pin the signed bucket returned by Topview. Other tenants can also create an "aigc" bucket.
  // Result URLs can put the same bucket in the path instead of the host.
  const r2 = !!url.searchParams.get("X-Amz-Signature") && (
    url.hostname === "aigc." + r2Account ||
    (purpose === "download" && url.hostname === r2Account && url.pathname.startsWith("/aigc/") && url.pathname.length > 6));
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
    (!r2 && !/(?:^|\.)(?:topview\.ai|amazonaws\.com|cloudfront\.net)$/.test(url.hostname))) throw new Error("Unrecognized Topview storage host.");
  return url.href;
}

export class TopviewClient implements ProviderClient {
  readonly id = "topview";
  readonly declarations = { supportsIdempotencyKey: false, holdUncertainSubmit: true as const, supportsLookupByKey: false,
    supportsListRecent: false, reportsCost: true };
  constructor(private readonly fetchImpl: FetchLike) {}

  private async call(key: string, path: string, signal?: AbortSignal, body?: object): Promise<unknown> {
    const { uid, token } = identity(key);
    const res = await this.fetchImpl(api + path, { method: body ? "POST" : "GET", redirect: "error",
      headers: { Authorization: "Bearer " + token, "Topview-Uid": uid, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}), ...(signal ? { signal } : {}) })
      .catch(error => { throw error instanceof ProviderTransportError ? error : new ProviderTransportError(error); });
    let response: Reply | undefined;
    try {
      const bytes = await readArtifactBody(res, ARTIFACT_RESULT_LIMITS.maxRemoteMetadataBytes, signal);
      response = object(JSON.parse(new TextDecoder().decode(bytes)));
    } catch { if (res.ok) throw new Error("Unreadable Topview response."); }
    const code = response?.code;
    if (res.ok && (code === "200" || code === 200)) return response!.result;
    const detail = topviewProblem(code);
    const reason = detail ?? `Topview returned HTTP ${res.status}.`;
    // A server error can follow acceptance. Never infer a refusal from free text.
    if (res.status < 500) {
      if (res.status === 402 || code === "4100" || code === 4100) {
        throw new ProviderPaymentRequiredError(detail ?? "Insufficient Topview credit. Review the balance.");
      }
      if (res.status === 401 || res.status === 403) {
        throw new ProviderAuthError("topview", `Topview returned HTTP ${res.status}. Check the credential in Settings.`);
      }
      if ([400, 404, 413, 422].includes(res.status) || (detail && /^4(\d\d|00[0-7])$/.test(String(code)))) {
        return reject(detail ?? reason + " Check the task settings and media.");
      }
    }
    if (detail) throw Object.assign(new Error(detail), { topviewCode: String(code) });
    throw new Error(res.ok ? "Topview returned an unrecognized response code." : reason);
  }

  private async balance(key: string, signal?: AbortSignal) {
    const data = object(await this.call(key, "/user/credit/detail", signal));
    if (String(data.uid) !== identity(key).uid) throw new Error("Topview account mismatch.");
    return credits(data.remainCredit);
  }

  async validateKey(key: string): Promise<CapabilityProbe[]> {
    try {
      await this.balance(key);
      return [{ capability: "video", available: true }];
    } catch {
      return [{ capability: "video", available: false, reason: "Could not read the Topview API balance. Check UID:API_KEY." }];
    }
  }

  // https://docs.topview.ai/reference/estimate-task-credits
  // No prompt, local path, file ID, media or user-supplied URL is sent for pricing.
  topviewPricing: TopviewPricing = async (key, request, signal) => {
    checkHappyWanReferences(request);
    const { resolution, duration, aspectRatio, model } = request;
    const balanceMicros = await this.balance(key, signal).catch(() => null);
    const data = object(await this.call(key, "/v1/agent/topview/generation/credit/estimate", signal,
      { taskType: "omni_reference", model, resolution, duration, aspectRatio, count: 1, hasReferenceVideo: !!request.inputVideos?.length }));
    const listMicros = credits(data.estimatedCredits), payableMicros = credits(data.estimatedPayableCredits);
    if ((data.billingMode !== undefined && data.billingMode !== "estimated") ||
        (data.model !== undefined && data.model !== model) ||
        (data.count !== undefined && data.count !== 1 && data.count !== "1") ||
        (data.taskType !== undefined && data.taskType !== "omni_reference")) return reject("Topview returned incompatible pricing.");
    return { listMicros, payableMicros, balanceMicros, account: sha(identity(key).uid) };
  };

  private async upload(key: string, path: string, digest: string, permit: TopviewSubmission, signal?: AbortSignal) {
    const format = path.split(".").at(-1)?.toLowerCase();
    if (!format || !/^(png|jpg|jpeg|webp|wav|mp3|mp4)$/.test(format)) return reject("Unsupported Topview reference format.");
    const receipt = object(await this.call(key, "/v1/upload/credential?format=" + format, signal));
    const fileId = handle(receipt.fileId);
    const url = mediaUrl(receipt.uploadUrl, "upload");
    // Getting the URL can outlast a permission or the quote. Check again before each file leaves.
    await permit.revalidate();
    signal?.throwIfAborted();
    const bytes = permit.bytes.get(digest);
    if (!bytes || sha(bytes) !== digest) return reject("A reference changed. Review the Take Score again.");
    if (Date.now() >= Date.parse(permit.decision.quote.expiresAt)) return reject("Quote expired during upload. Review the Take Score again.");
    const res = await this.fetchImpl(url, { method: "PUT", redirect: "error",
      body: Uint8Array.from(bytes), ...(signal ? { signal } : {}) });
    await res.body?.cancel().catch(() => {});
    if (!res.ok || await this.call(key, "/v1/upload/check?fileId=" + fileId, signal) !== true) return reject("Topview could not verify a reference.");
    return fileId;
  }

  async submit(key: string, input: SubmitRequest): Promise<SubmitResult> {
    const permit = input.topview;
    if (!permit || input.capability !== "video" || input.model !== "topview-happywan") return reject("Approve a current Take Score in Studio first.");
    const { request, quote, approval } = permit.decision;
    const files = new Map<string, string>();
    const check = async () => {
      // Preparing the bytes or finishing the last upload can outlive the grant.
      await permit.revalidate();
      input.signal?.throwIfAborted();
      const terms = await this.topviewPricing(key, request, input.signal);
      const reason = topviewRefusal(request, terms, quote);
      if (reason) return reject(reason);
    };
    try {
      if (topviewRefusal(request, quote, quote) || sha(takeRequestMaterial(request)) !== quote.digest || quote.account !== sha(identity(key).uid) ||
        approval.budgetMicros !== topviewBudget(request, quote) ||
        (request.inputAudios.length && !approval.guideBasis) || approval.productionId !== request.productionId ||
        approval.quoteId !== quote.id || approval.digest !== quote.digest || approval.payableMicros !== quote.payableMicros ||
        !approval.allowUploadAndSpend || !approval.reviewedRightsAndLikenesses || !approval.acceptsUnreservedPrice) return reject("Review this Take Score again.");
      try { checkHappyWanReferences(request); } catch {
        return reject("Review the Take Score again. A Topview reference does not match its media.");
      }
      const entries = takeMediaInputs(request);
      for (const entry of entries) {
        const bytes = permit.bytes.get(entry.digest);
        if (entry === request.inputVideos?.[0] && bytes && bytes.byteLength > HAPPY_WAN_CAMERA_BYTES) {
          return reject("Choose a camera reference no larger than 200 MiB.");
        }
        if (!bytes || sha(bytes) !== entry.digest) return reject("A reference changed. Review the Take Score again.");
      }
      input.signal?.throwIfAborted();
      await check();
      for (const entry of entries) {
        input.signal?.throwIfAborted();
        if (Date.now() >= Date.parse(quote.expiresAt)) return reject("Quote expired during upload. Review the Take Score again.");
        files.set(entry.digest, await this.upload(key, entry.bindings[0]!.path, entry.digest, permit, input.signal));
      }
      await check();
      await permit.revalidate();
      input.signal?.throwIfAborted();
      if (Date.now() >= Date.parse(quote.expiresAt) || sha(takeRequestMaterial(request)) !== quote.digest) {
        return reject("The quote expired or the request changed. Review the Take Score again.");
      }
    } catch (error) {
      if (error instanceof ProviderRequestRejectedError) throw error;
      if (error instanceof Error && "topviewCode" in error) {
        return reject(topviewProblem(error.topviewCode) ?? "Topview preflight failed.");
      }
      return reject("Topview preflight failed. No generation submitted. Check the references, price and balance.");
    }
    // From this point a lost response is uncertain. Never retry the POST.
    const body = happyWanBody(request, digest => files.get(digest) ?? "");
    const result = object(await this.call(key, route + "/submit", input.signal, body));
    return { remoteId: handle(result.taskId), acceptedAt: new Date().toISOString() };
  }

  private async query(key: string, remoteId: string, signal?: AbortSignal) {
    const data = object(await this.call(key, route + "/query?taskId=" + handle(remoteId), signal));
    if (data.taskId !== remoteId) throw new Error("Topview returned a different task.");
    return data;
  }

  async poll(key: string, remoteId: string): Promise<PollResult> {
    const data = await this.query(key, remoteId);
    let costCreditMicros: number | undefined;
    try { costCreditMicros = credits(data.costCredit); } catch { /* No reported cost. */ }
    const cost = costCreditMicros === undefined ? {} : { costCreditMicros };
    switch (data.status) {
      case "init": return { state: "queued" };
      case "running": return { state: "running" };
      case "success": return { state: "succeeded", ...cost };
      case "fail": return { state: "failed", error: "Topview reported failure. Check the task before any new approval.", ...cost };
      default: throw new Error("Unknown Topview task state.");
    }
  }

  async fetchArtifacts(key: string, id: string, _context?: ProviderCallContext, options?: ArtifactFetchOptions) {
    return withArtifactTransfer(options, async (signal, limits) => {
      const result = await this.query(key, id, signal);
      if (result.status !== "success" || !Array.isArray(result.videos) || result.videos.length !== 1) throw new Error("Expected one Topview result.");
      const video = object(result.videos[0]);
      if (video.status !== "success") throw new Error("Topview video unavailable.");
      const response = await this.fetchImpl(mediaUrl(video.filePath, "download"), { redirect: "error", signal })
        .catch(error => { throw error instanceof ProviderTransportError ? error : new ProviderTransportError(error); });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error("Topview result download returned HTTP " + response.status + ".");
      }
      const data = await readArtifactBody(response, artifactResultReadLimit(0, limits), signal)
        .catch(error => {
          if (error instanceof ProviderArtifactLimitError || error instanceof ProviderTransportError) throw error;
          throw providerResponseTransportError(response, error) ?? new ProviderTransportError(error);
        });
      if (!data.length) throw new Error("Topview returned an empty result.");
      return [{ name: "take.mp4", contentType: "video/mp4", data }];
    });
  }

  async cancel(): Promise<void> {
    throw new Error("Topview has no documented Omni Reference cancellation endpoint. The task may still be billed.");
  }
}
