import { PromptDispatchProvenanceSchema } from "@arke-studio/contracts";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type { ArtifactTransferSettings, Capability, ProviderId } from "@arke-studio/contracts";
import { redactComfyUiBody } from "./comfyui/redact.js";
import {
  diagnoseProviderTransportError,
  providerResponseTransportError,
  ProviderTransportError,
} from "./transport.js";
import type {
  CommandResult,
  CommandRunner,
  FetchLike,
  ProviderCallCapture,
  ProviderCallContext,
  ProviderClient,
  ProviderOperation,
  ProviderTransport,
  VoiceCatalogueClient,
  VoiceSlotClient,
  VoiceDesignClient,
} from "./types.js";

interface Scope extends ProviderCallContext {
  operation: ProviderOperation;
  capability?: Capability;
  operationSettled: boolean;
  settleResponses: Set<(error?: unknown) => void>;
}

const RESPONSE_CAPTURE_MS = 5_000;
const CAPTURE_DEADLINE = Symbol("capture-deadline");

const SAFE_RESPONSE_HEADERS = new Set([
  "content-length",
  "content-type",
  "date",
  "retry-after",
  "x-request-id",
  "request-id",
  "openai-request-id",
]);

function safeResponseHeader(key: string): boolean {
  return SAFE_RESPONSE_HEADERS.has(key) || key.startsWith("x-ratelimit-") || key.startsWith("ratelimit-");
}

function headersOf(input?: RequestInit["headers"], request = false): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of new Headers(input).entries()) {
    if (request ? key === "content-type" || key === "content-length" : safeResponseHeader(key)) {
      out[key] = value;
    }
  }
  return out;
}

function endpointOf(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname}`;
  } catch {
    return raw.split("?", 1)[0] ?? raw;
  }
}

function sha256(data: Uint8Array): string {
  return `sha256:${createHash("sha256").update(data).digest("hex")}`;
}

const SLOT_RESPONSE_KEYS = new Set(["generated_voice_id", "voice_id", "_id", "state", "status", "code", "detail", "error", "message"]);

/** What a voice-slot save's answer keeps in the call history: identity and outcome, never the transcript. */
export function redactSlotResponse(body: unknown): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return body;
  const kept = Object.fromEntries(Object.entries(body as Record<string, unknown>).filter(([key]) => SLOT_RESPONSE_KEYS.has(key)));
  const dropped = Object.keys(body as Record<string, unknown>).filter((key) => !SLOT_RESPONSE_KEYS.has(key));
  return dropped.length > 0 ? { ...kept, redacted: dropped } : kept;
}

async function requestBody(body: RequestInit["body"]): Promise<unknown> {
  if (body === undefined || body === null) return null;
  if (typeof body === "string") {
    try {
      return summarizeMedia(JSON.parse(body));
    } catch {
      return summarizeMedia(body);
    }
  }
  if (body instanceof URLSearchParams) return summarizeMedia(Object.fromEntries(body.entries()));
  if (body instanceof FormData) {
    return {
      multipart: await Promise.all(
        [...body.entries()].map(async ([name, value]) =>
          typeof value === "string"
            ? { name, value: summarizeMedia(value, name) }
            : {
                name,
                file: value.name,
                contentType: value.type,
                sizeBytes: value.size,
                sha256: sha256(new Uint8Array(await value.arrayBuffer())),
              },
        ),
      ),
    };
  }
  if (body instanceof Blob) {
    const bytes = new Uint8Array(await body.arrayBuffer());
    return { binary: true, contentType: body.type, sizeBytes: body.size, sha256: sha256(bytes) };
  }
  if (body instanceof ArrayBuffer) {
    const bytes = new Uint8Array(body);
    return { binary: true, sizeBytes: body.byteLength, sha256: sha256(bytes) };
  }
  if (ArrayBuffer.isView(body)) {
    const bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    return { binary: true, sizeBytes: body.byteLength, sha256: sha256(bytes) };
  }
  return { bodyType: body.constructor?.name ?? "unknown" };
}

function summarizeMedia(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => summarizeMedia(item, key));
  if (value !== null && typeof value === "object") {
    const media = value as Record<string, unknown>;
    const mediaKind = typeof media.type === "string" && ["audio", "image", "video"].includes(media.type)
      ? media.type : typeof media.mime_type === "string" ? media.mime_type.split("/")[0] : undefined;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 100)
        .map(([name, item]) => [name, summarizeMedia(item, name === "data" && mediaKind ? `${mediaKind}_base64` : name)]),
    );
  }
  if (typeof value === "string") {
    // Stateless Google voice keys are bearer-like credentials, including in unexpected error
    // fields. Never retain one just because the current client asks for stored voices only.
    if (value.includes("voicekey_")) return "[redacted voice key]";
    // A data URI is media regardless of its field name or length. Strip its header before
    // hashing: provenance describes the decoded bytes, not a base64 decoder's view of the URI.
    const uri = /^data:([^;,]*)(?:;[^,]*)?,([\s\S]*)$/i.exec(value);
    if (/^data:/i.test(value) && !uri) return { binary: true, unavailable: "malformed-media" };
    // A media-named field is media when it is long, or when it is plainly base64 at any length:
    // a cloned recording small enough to encode under 4 KB is still the recording, and
    // `ref_audio` carries one on every Mistral read (codex on PR 1153). A short media-named
    // word like `audio_format: "wav"` is not base64 and stays as it is.
    const base64Shaped = value.length >= 64 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
    if (uri || /(?:b64|base64)/i.test(key) || (/(?:audio|image|video)/i.test(key) && (value.length > 4096 || base64Shaped))) {
      let bytes: Buffer;
      try {
        bytes = uri
          ? /;base64,/i.test(value.slice(0, value.indexOf(",") + 1))
            ? Buffer.from(uri[2]!, "base64")
            : Buffer.from(decodeURIComponent(uri[2]!), "utf8")
          : Buffer.from(value, "base64");
      } catch {
        return { binary: true, unavailable: "malformed-media" };
      }
      return { binary: true, ...(uri ? { contentType: (uri[1] || "application/octet-stream").toLowerCase() } : {}),
        sizeBytes: bytes.byteLength, sha256: sha256(bytes) };
    }
  }
  return value;
}

async function responseBytes(response: Response): Promise<Uint8Array | null> {
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const deadline = new Promise<typeof CAPTURE_DEADLINE>((resolve) => {
    timer = setTimeout(() => resolve(CAPTURE_DEADLINE), RESPONSE_CAPTURE_MS);
    timer.unref?.();
  });
  try {
    for (;;) {
      const read = await Promise.race([reader.read(), deadline]);
      if (read === CAPTURE_DEADLINE) {
        void reader.cancel().catch(() => {});
        return null;
      }
      if (read.done) break;
      chunks.push(read.value);
      size += read.value.byteLength;
    }
  } finally {
    if (timer !== null) clearTimeout(timer);
    try {
      reader.releaseLock();
    } catch {
      /* cancellation can retain the lock until the pending read rejects */
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

interface CapturedResponseBody {
  body: unknown;
  complete: boolean;
}

async function responseBody(response: Response): Promise<CapturedResponseBody> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const length = Number(response.headers.get("content-length"));
  const bytes = await responseBytes(response);
  if (bytes === null) {
    return {
      body: { truncated: true, reason: "provider response capture exceeded 5 seconds" },
      complete: false,
    };
  }
  if (!contentType.includes("json") && !contentType.startsWith("text/")) {
    return {
      body: {
        binary: true,
        contentType: contentType || "application/octet-stream",
        sizeBytes: bytes.byteLength || (Number.isFinite(length) ? length : null),
        sha256: sha256(bytes),
      },
      complete: true,
    };
  }
  const text = new TextDecoder().decode(bytes);
  if (text.length === 0) return { body: null, complete: true };
  try {
    return { body: summarizeMedia(JSON.parse(text)), complete: true };
  } catch {
    return { body: text, complete: true };
  }
}

const BODY_READ_METHODS = new Set<PropertyKey>(["arrayBuffer", "blob", "bytes", "formData", "json", "text"]);

function observeResponseBody(response: Response, succeeded: () => void, failed: (error: unknown) => void): Response {
  return new Proxy(response, {
    get(target, property) {
      if (property === "clone") return () => observeResponseBody(target.clone(), succeeded, failed);
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      if (BODY_READ_METHODS.has(property)) {
        return (...args: unknown[]) => {
          try {
            return Promise.resolve(Reflect.apply(value, target, args)).then(
              (result) => {
                succeeded();
                return result;
              },
              (error) => {
                failed(error);
                throw error;
              },
            );
          } catch (error) {
            failed(error);
            throw error;
          }
        };
      }
      return value.bind(target);
    },
  });
}

/**
 * The subcommand path a CLI was invoked with, stopping at the first flag: "generate create
 * text2image_soul_v2", "account status". Values are left out of the endpoint because they
 * belong in the body — the same split a URL and its request payload already have.
 */
function commandPath(args: readonly string[]): string {
  const end = args.findIndex((arg) => arg.startsWith("-"));
  const path = (end === -1 ? args : args.slice(0, end)).join(" ");
  return path.length > 0 ? path : "(no arguments)";
}

/**
 * What a subprocess said, structured where it can be. JSON is parsed so the record carries a
 * walkable object — the store's sanitiser strips signed query strings and registered secrets
 * as it descends, and it cannot descend into a single opaque string.
 */
function commandResponseBody(result: CommandResult): unknown {
  const stdout = result.stdout.trim();
  let parsed: unknown = stdout.length > 0 ? stdout : null;
  if (stdout.length > 0) {
    try {
      parsed = summarizeMedia(JSON.parse(stdout));
    } catch {
      /* not JSON: the text is the honest record of what came back */
    }
  }
  const stderr = result.stderr.trim();
  return stderr.length > 0 ? { stdout: parsed, stderr } : { stdout: parsed };
}

/** Stands in for a runner the provider does not have, so a miswiring fails loudly. */
const noRunner: CommandRunner = async () => {
  throw new Error("this provider is not driven as a subprocess");
};

export function captureProviderClient(
  provider: ProviderId,
  factory: (fetch: FetchLike, run: CommandRunner) => ProviderClient,
  fetchImpl: FetchLike,
  capture?: ProviderCallCapture,
  runImpl: CommandRunner = noRunner,
  transport?: ProviderTransport,
  transportOperation?: (operation: ProviderOperation) => boolean,
): ProviderClient {
  const scope = new AsyncLocalStorage<Scope>();
  const activeFetch = new AsyncLocalStorage<FetchLike>();
  // Graph confidentiality (SPEC-021 §2.10): a ComfyUI /prompt request IS the recipe's graph,
  // and history/queue responses can carry it back. What persists is a summary — digest, node
  // count, byte count — because payload history is displayed and copied in Activity, and R-1
  // says no graph reaches a user or a stored file. Other providers pass through untouched.
  const redact = (direction: "request" | "response", endpoint: string, body: unknown, operation: ProviderOperation): unknown =>
    provider === "comfyui" ? redactComfyUiBody(direction, endpoint, body)
      // A voice-slot save answers with the service's transcript of the recording — words the
      // person spoke, which the client discards and the call history must not keep (codex on
      // PR 1153). Only the ids and the state survive into calls.jsonl.
      : direction === "response" && operation === "save-voice" ? redactSlotResponse(body) : body;
  const observedFetch: FetchLike = async (url, init) => {
    const request = activeFetch.getStore() ?? fetchImpl;
    if (!capture) return request(url, init);
    const current = scope.getStore() ?? {
      operation: "provider",
      operationSettled: false,
      settleResponses: new Set<(error?: unknown) => void>(),
    };
    // Balance replies can contain an API key map. Storage requests carry signed URLs.
    // Record only the operation and status, before reading or copying any body.
    if (provider === "topview") {
      const endpoint = url.startsWith("https://api.topview.ai/") ? new URL(url).pathname : "topview-media";
      const id = await capture.start({ provider, operation: current.operation, context: current,
        method: init?.method?.toUpperCase() ?? "GET", endpoint, headers: {}, body: null });
      try {
        const response = await request(url, init);
        // A diagnostic write cannot erase an acknowledged paid task's only ID.
        try { await capture.respond(id, { status: response.status, headers: {} }); } catch { /* best effort */ }
        try { await capture.finish(id, { status: response.status, headers: {}, body: null }); } catch { /* best effort */ }
        return response;
      } catch (error) {
        const failure = error instanceof ProviderTransportError ? error : new ProviderTransportError(error);
        await capture.fail(id, failure).catch(() => {});
        throw failure;
      }
    }
    const endpoint = endpointOf(url);
    const id = await (async () => capture.start({
      provider,
      operation: current.operation,
      context: current,
      method: init?.method?.toUpperCase() ?? "GET",
      endpoint,
      headers: headersOf(init?.headers, true),
      body: redact("request", endpoint, await requestBody(init?.body), current.operation),
    }))().catch(() => null);
    if (id === null) return request(url, init);
    try {
      const response = await request(url, init);
      const clone = response.clone();
      const responded = capture.respond(id, { status: response.status, headers: headersOf(response.headers) }).catch(() => {});
      let finalized = false;
      let captureTimedOut = false;
      let originalBodySucceeded = false;
      const track = (task: Promise<void>): Promise<void> => {
        capture.track?.(task);
        return task;
      };
      const finish = (body: unknown): Promise<void> => {
        if (finalized) return Promise.resolve();
        finalized = true;
        current.settleResponses.delete(settle);
        return track(
          responded.then(() =>
            capture.finish(id, {
              status: response.status,
              headers: headersOf(response.headers),
              body: redact("response", endpoint, body, current.operation),
            }).catch(() => {}),
          ),
        );
      };
      const fail = (error: unknown): Promise<void> => {
        if (finalized) return Promise.resolve();
        finalized = true;
        current.settleResponses.delete(settle);
        const failure = providerResponseTransportError(response, error);
        return track(
          responded.then(() =>
            capture
              .fail(id, failure ?? error, failure?.diagnostic ?? diagnoseProviderTransportError(error))
              .catch(() => {}),
          ),
        );
      };
      const truncatedBody = { truncated: true, reason: "provider response capture exceeded 5 seconds" };
      const settle = (operationError?: unknown) => {
        if (!captureTimedOut) return;
        if (operationError instanceof ProviderTransportError) void fail(operationError);
        else if (current.operationSettled || originalBodySucceeded) void finish(truncatedBody);
      };
      current.settleResponses.add(settle);
      const bodyCapture = responseBody(clone).then(
        (captured) => {
          if (captured.complete) return finish(captured.body);
          captureTimedOut = true;
          settle();
        },
        (error) => fail(error),
      );
      capture.track?.(bodyCapture);
      return observeResponseBody(
        response,
        () => {
          originalBodySucceeded = true;
          settle();
        },
        (error) => void fail(error),
      );
    } catch (error) {
      await capture.fail(id, error, diagnoseProviderTransportError(error)).catch(() => {});
      throw error;
    }
  };
  /**
   * The same instrumentation for a provider we drive as a CLI (issue 137). Without this the
   * payload history simply has no rows for Higgsfield: submit and poll leave no trace, and the
   * only calls that would appear are the artifact downloads at the end.
   */
  const observedRun: CommandRunner = async (args, options) => {
    if (!capture) return runImpl(args, options);
    const current = scope.getStore() ?? {
      operation: "provider",
      operationSettled: false,
      settleResponses: new Set<(error?: unknown) => void>(),
    };
    const id = await (async () => capture.start({
      provider,
      operation: current.operation,
      context: current,
      method: "EXEC",
      endpoint: commandPath(args),
      headers: {},
      body: summarizeMedia({ args: [...args] }),
    }))().catch(() => null);
    if (id === null) return runImpl(args, options);
    try {
      const result = await runImpl(args, options);
      // A process that never produced an exit status did not reject anything — it failed to
      // run, which is the transport failure `fail` records.
      if (result.code === null) {
        await capture.fail(id, new Error(result.stderr.trim() || "the process produced no exit status"));
        return result;
      }
      const finish = capture
        .finish(id, { exitCode: result.code, headers: {}, body: commandResponseBody(result) })
        .catch(() => {});
      capture.track?.(finish);
      return result;
    } catch (error) {
      await capture.fail(id, error);
      throw error;
    }
  };
  const client = factory(observedFetch, observedRun);
  const run = <T>(
    operation: ProviderOperation,
    context: (ProviderCallContext & { capability?: Capability }) | undefined,
    fn: () => Promise<T>,
    artifactTransferSettings?: ArtifactTransferSettings,
  ) => {
    const current = {
      operation,
      ...context,
      operationSettled: false,
      settleResponses: new Set<(error?: unknown) => void>(),
    } as Scope;
    const invoke = (fetch: FetchLike) => activeFetch.run(fetch, () => scope.run(current, fn));
    const executed = transport && (transportOperation?.(operation) ?? true)
      ? transport.run(
          {
            provider,
            operation,
            ...(current.jobId !== undefined ? { jobId: current.jobId } : {}),
            ...(current.attempt !== undefined ? { attempt: current.attempt } : {}),
            ...(current.model !== undefined ? { model: current.model } : {}),
            ...(current.capability !== undefined ? { capability: current.capability } : {}),
            ...(operation === "fetch-artifacts" && artifactTransferSettings ? { artifactTransferSettings } : {}),
          },
          invoke,
        )
      : invoke(fetchImpl);
    return executed.then(
      (value) => {
        current.operationSettled = true;
        for (const settle of current.settleResponses) settle();
        return value;
      },
      (error) => {
        current.operationSettled = true;
        for (const settle of current.settleResponses) settle(error);
        throw error;
      },
    );
  };
  const wrapped = {
    id: client.id,
    declarations: client.declarations,
    validateKey: (key) => run("validate", undefined, () => client.validateKey(key)),
    ...(client.topviewPricing ? { topviewPricing: ((key, request, signal) =>
      run("provider", undefined, () => client.topviewPricing!(key, request, signal))) as import("@arke-studio/contracts").TopviewPricing } : {}),
    submit: async (key, request, context) => {
      if(request.params.promptProvenance!==undefined){
        const provenance=PromptDispatchProvenanceSchema.parse(request.params.promptProvenance);
        const hash=`sha256:${createHash("sha256").update(String(request.params.prompt??"")).digest("hex")}`;
        if(provenance.adapter.provider!==client.id||provenance.adapter.model!==request.model||provenance.adapter.creativePromptHash!==hash)throw new Error("The provider prompt differs from its approved provenance.");
      }
      return run("submit", { ...context, model: request.model, capability: request.capability }, () =>
        client.submit(key, request, context),
      );
    },
    poll: (key, remoteId, context) => run("poll", context, () => client.poll(key, remoteId, context)),
    fetchArtifacts: (key, remoteId, context, options) =>
      run("fetch-artifacts", context, () => client.fetchArtifacts(key, remoteId, context, options), options?.transferSettings),
    cancel: (key, remoteId, context) => run("cancel", context, () => client.cancel(key, remoteId, context)),
    ...(client.resetTransport ? { resetTransport: () => client.resetTransport!() } : {}),
    ...(client.unload ? { unload: (signal?: AbortSignal, only?: ReadonlySet<string>) => client.unload!(signal, only) } : {}),
    ...(client.usedModels ? { usedModels: () => client.usedModels!() } : {}),
    ...(client.residency ? { residency: (signal?: AbortSignal) => client.residency!(signal) } : {}),
    ...(client.dispose ? { dispose: () => client.dispose!() } : {}),
    ...(client.release
      ? {
          release: (model: string, context?: ProviderCallContext) =>
            run("release", { ...context, model }, () => client.release!(model, context)),
        }
      : {}),
    ...(client.lookupByKey
      ? {
          lookupByKey: (key: string, idempotencyKey: string, context?: ProviderCallContext) =>
            run("lookup-by-key", context, () => client.lookupByKey!(key, idempotencyKey, context)),
        }
      : {}),
    ...(client.listRecent
      ? {
          listRecent: (key: string, context?: ProviderCallContext) =>
            run("list-recent", context, () => client.listRecent!(key, context)),
        }
      : {}),
  } as ProviderClient & Partial<Pick<VoiceCatalogueClient, "listVoicesCatalog">> & Partial<Pick<VoiceSlotClient, "saveVoice" | "deleteVoice" | "findVoice" | "hasVoice">> & Partial<Pick<VoiceDesignClient, "createDesignedVoice" | "getDesignedVoice" | "listDesignedVoices">>;
  const catalogue = (client as Partial<VoiceCatalogueClient>).listVoicesCatalog;
  if (catalogue)
    wrapped.listVoicesCatalog = (key) => run("list-voices", undefined, () => catalogue.call(client, key));
  // The voice-slot calls ride the same seam, so a saved clip is in calls.jsonl like every other
  // request that leaves — and so the host cannot reach a method the wrapper forgot to carry
  // (the cast in desktop main once hid exactly that).
  const slots = client as Partial<VoiceSlotClient>;
  if (slots.saveVoice)
    wrapped.saveVoice = (key, input, signal) => run("save-voice", undefined, () => slots.saveVoice!.call(client, key, input, signal));
  if (slots.deleteVoice)
    wrapped.deleteVoice = (key, voiceId, signal) => run("delete-voice", undefined, () => slots.deleteVoice!.call(client, key, voiceId, signal));
  if (slots.findVoice)
    wrapped.findVoice = (key, name, signal) => run("lookup-voice", undefined, () => slots.findVoice!.call(client, key, name, signal));
  if (slots.hasVoice)
    wrapped.hasVoice = (key, voiceId, signal) => run("lookup-voice", undefined, () => slots.hasVoice!.call(client, key, voiceId, signal));
  const designs = client as Partial<VoiceDesignClient>;
  if (designs.createDesignedVoice)
    wrapped.createDesignedVoice = (key, input, signal) => run("design-voice", { model: input.model }, () => designs.createDesignedVoice!.call(client, key, input, signal));
  if (designs.getDesignedVoice)
    wrapped.getDesignedVoice = (key, remoteId, signal) => run("get-designed-voice", undefined, () => designs.getDesignedVoice!.call(client, key, remoteId, signal));
  if (designs.listDesignedVoices)
    wrapped.listDesignedVoices = (key, pageToken, signal) => run("list-designed-voices", undefined, () => designs.listDesignedVoices!.call(client, key, pageToken, signal));
  return wrapped;
}
