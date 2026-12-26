import type { SidecarHealthProbe } from "./clients/sidecar-health.js";
import type { ClientDeclarations, ProviderId } from "@arke-studio/contracts";
import { TopviewClient } from "./clients/topview.js";
import { MartLlmClient } from "./clients/martllm.js";
import { AnthropicClient } from "./clients/anthropic.js";
import { AceMusicClient } from "./clients/ace-music.js";
import {
  ComfyUiClient,
  type ComfyUiPreflight,
  type EngineBaseUrl,
  type EngineLocality,
  type ProgressSocket,
} from "./clients/comfyui.js";
import { BreezeBlueClient } from "./clients/breezeblue.js";
import { FishAudioClient } from "./clients/fishaudio.js";
import { ElevenLabsClient } from "./clients/elevenlabs.js";
import { FalClient } from "./clients/fal.js";
import { CodexClient, type CodexImageRunner } from "./clients/codex.js";
import { HiggsfieldClient, type HiggsfieldVoiceEncoder } from "./clients/higgsfield.js";
import { KokoroClient, type KokoroSynthesize, type SidecarBaseUrl } from "./clients/kokoro.js";
import { MistralClient } from "./clients/mistral.js";
import { MingClient, type MingSynthesis } from "./clients/ming.js";
import { GoogleClient } from "./clients/google.js";
import { OllamaClient } from "./clients/ollama.js";
import { OpenAiClient } from "./clients/openai.js";
import { WhisperCppClient, type WhisperTranscribe } from "./clients/whispercpp.js";
import { captureProviderClient } from "./capture.js";
import { missingHiggsfieldRunner } from "./higgsfield-cli.js";
import type { CommandRunner, FetchLike, ProviderCallCapture, ProviderClient, ProviderTransport } from "./types.js";

export interface ProviderClientDeps {
  /** A managed child exited after submission. Never poll an unrelated replacement. */
  aceMusicFailed?: (port: number) => boolean;
  ming?: MingSynthesis;
  fetch: FetchLike;
  /** Desktop-owned cloud HTTP policy. Local engines retain their own scoped transports. */
  transport?: ProviderTransport;
  /**
   * The Higgsfield CLI, already bound to a discovered command. Omitted when no CLI was found:
   * every call then fails with the remedy rather than an ENOENT, so an unset-up machine reads
   * as "Higgsfield is not installed" instead of as the shot having failed (R-4).
   */
  higgsfield?: CommandRunner;
  /**
   * The host's MP3 encoder for voice samples, which Higgsfield takes only as MP3 (issue 3394).
   * Omitted, a board carrying a WAV voice is refused before anything is made.
   */
  higgsfieldVoiceToMp3?: HiggsfieldVoiceEncoder | undefined;
  /**
   * Codex's image path, bound to the host's private app-server. Omitted where Codex cannot run:
   * the client is then absent, so Codex reads as unavailable rather than failing every call.
   */
  codexImage?: CodexImageRunner;
  /**
   * Where the Voxa sidecar is listening, resolved per call. Omitted where local voice cannot
   * run at all — the Kokoro and whisper.cpp clients are then absent rather than present and
   * always failing.
   */
  voxa?: SidecarBaseUrl;
  /** The host's explicitly selected Ollama runtime; never discover a personal service here. */
  ollama?: () => string | null;
  /** Selected endpoint remains probeable for cleanup even when inference health is unavailable. */
  ollamaCleanup?: () => string | null;
  /** Host-owned synthesis path shared with direct Voxa callers, including its global scheduler. */
  voxaSynthesize?: KokoroSynthesize;
  /** Host-owned transcription path shared with direct Voxa callers, including its cancellation. */
  voxaTranscribe?: WhisperTranscribe;
  /** Private authenticated readiness shared with the host speech client. */
  voxaHealth?: SidecarHealthProbe;
  /**
   * The ComfyUI engine (SPEC-021): where it listens right now, and the pre-flight verification
   * every submit re-runs before touching the wire (§2.5). Omitted where no engine service is
   * wired — the client is then absent rather than present and dispatching unverified.
   */
  comfyui?: {
    /** A transport scoped to the engine, where loopback connection policy may differ from cloud HTTP. */
    fetch?: FetchLike;
    baseUrl: EngineBaseUrl;
    allBaseUrls?: () => readonly string[];
    isEndpointGone?: (url: string) => boolean;
    preflight: ComfyUiPreflight;
    /** Opens the engine's progress socket (SPEC-021 D16); omitted, jobs simply report no figure. */
    openSocket?: (url: string) => ProgressSocket;
    locality?: EngineLocality;
    adapterGuard?: (recipeId: string, selections: unknown) => Promise<void>;
  };
  capture?: ProviderCallCapture;
}

/**
 * The client registry (T-9): one instance per provider, declarations included.
 *
 * Kokoro and whisper.cpp are here (design 70, issue 462) but are not cloud clients: they reach
 * the local Voxa sidecar over loopback and have no credential, so their manifest rows are gated
 * by runtime detection rather than by a secret. They exist so a local read is a job like any
 * other — numbered, priced at nothing, re-runnable and recoverable — instead of a second path
 * around the queue. Both are absent when no sidecar is wired, rather than present and always
 * failing; that absence is the whole point, because a keyless provider with no client reads as
 * *available* to `deriveCapabilityAvailability` and there is nothing behind it.
 *
 * Push-to-talk dictation is deliberately NOT this path and keeps calling the sidecar directly:
 * its recording is dropped the moment there is a transcript (SPEC-018 R-13), and a job would
 * journal the one thing that must not persist.
 *
 * Higgsfield is the one client driven partly as a subprocess (issue #137): submit, poll and
 * status calls are captured as ProviderCallRecords with method EXEC, while artifact bytes are
 * downloaded and captured over HTTP. Both seams pass through captureProviderClient.
 */
export function createProviderClients(deps: ProviderClientDeps): Partial<Record<ProviderId, ProviderClient>> {
  const { fetch: fetchImpl, capture, transport } = deps;
  const higgsfield = deps.higgsfield ?? missingHiggsfieldRunner();
  return {
    topview: captureProviderClient("topview", fetch => new TopviewClient(fetch), fetchImpl, capture, undefined, transport),
    martllm: captureProviderClient("martllm", fetch => new MartLlmClient(fetch), fetchImpl, capture, undefined, transport),
    fal: captureProviderClient("fal", (fetch) => new FalClient(fetch), fetchImpl, capture, undefined, transport),
    acemusic: captureProviderClient("acemusic", fetch => new AceMusicClient(fetch, deps.aceMusicFailed), fetchImpl, capture),
    // The only client taking both seams: the CLI carries submit, poll and status, and the
    // artifact bytes still arrive over HTTP. Both halves are instrumented.
    higgsfield: captureProviderClient(
      "higgsfield",
      (fetch, run) => new HiggsfieldClient(run, fetch, deps.higgsfieldVoiceToMp3),
      fetchImpl,
      capture,
      higgsfield,
      transport,
      (operation) => operation === "fetch-artifacts",
    ),
    ...(deps.codexImage === undefined
      ? {}
      // No fetch seam and no subprocess seam: the app-server is the host's, so there is no wire
      // of ours to record, and an unobserved fetch is never made.
      : { codex: captureProviderClient("codex", () => new CodexClient(deps.codexImage!), fetchImpl, capture) }),
    openai: captureProviderClient("openai", (fetch) => new OpenAiClient(fetch), fetchImpl, capture, undefined, transport),
    anthropic: captureProviderClient(
      "anthropic",
      (fetch) => new AnthropicClient(fetch),
      fetchImpl,
      capture,
      undefined,
      transport,
    ),
    elevenlabs: captureProviderClient(
      "elevenlabs",
      (fetch) => new ElevenLabsClient(fetch),
      fetchImpl,
      capture,
      undefined,
      transport,
    ),
    // The hosted readers of the world's cloned voices (SPEC-046): cloud clients like ElevenLabs,
    // keyed and captured the same way. Their voice catalogues reach the picker through the host's
    // `cloudSources`, not through anything here.
    mistral: captureProviderClient("mistral", (fetch) => new MistralClient(fetch), fetchImpl, capture, undefined, transport),
    google: captureProviderClient("google", (fetch) => new GoogleClient(fetch), fetchImpl, capture, undefined, transport),
    breezeblue: captureProviderClient("breezeblue", (fetch) => new BreezeBlueClient(fetch), fetchImpl, capture, undefined, transport),
    fishaudio: captureProviderClient("fishaudio", (fetch) => new FishAudioClient(fetch), fetchImpl, capture, undefined, transport),
    ...(deps.ming ? { ming: new MingClient(deps.ming) } : {}),
    ollama: captureProviderClient("ollama", (fetch) => new OllamaClient(fetch, deps.ollama ?? (() => null), undefined, deps.ollamaCleanup), fetchImpl, capture),
    ...(deps.voxa === undefined
      ? {}
      : {
          kokoro: captureProviderClient(
            "kokoro",
            (fetch) => new KokoroClient(fetch, deps.voxa!, deps.voxaSynthesize, deps.voxaHealth),
            fetchImpl,
            capture,
          ),
          whispercpp: captureProviderClient(
            "whispercpp",
            (fetch) => new WhisperCppClient(fetch, deps.voxa!, deps.voxaTranscribe, deps.voxaHealth),
            fetchImpl,
            capture,
          ),
        }),
    ...(deps.comfyui === undefined
      ? {}
      : {
          comfyui: captureProviderClient(
            "comfyui",
            (fetch) =>
              new ComfyUiClient(
                fetch,
                deps.comfyui!.baseUrl,
                deps.comfyui!.preflight,
                deps.comfyui!.openSocket,
                deps.comfyui!.locality,
                deps.comfyui!.allBaseUrls,
                deps.comfyui!.isEndpointGone,
                deps.comfyui!.adapterGuard,
              ),
            deps.comfyui!.fetch ?? fetchImpl,
            capture,
          ),
        }),
  };
}

/** The declarations table alone, for consumers that never dispatch (SPEC-009 strategy tests). */
export const PROVIDER_DECLARATIONS: Partial<Record<ProviderId, ClientDeclarations>> = Object.fromEntries(
  Object.entries(
    createProviderClients({
      fetch: (() => Promise.reject(new Error("declarations-only"))) as FetchLike,
      higgsfield: () => Promise.reject(new Error("declarations-only")),
      codexImage: { status: () => Promise.reject(new Error("declarations-only")), generate: () => Promise.reject(new Error("declarations-only")) },
      // Wired so the table covers the sidecar-backed providers too. A null base URL is the
      // "not running" answer every one of their calls already handles, and reading declarations
      // makes no call at all.
      voxa: () => null,
      ming: { status: async () => ({ready: false}), synthesize: () => Promise.reject(new Error("declarations-only")) },
      comfyui: {
        baseUrl: () => null,
        preflight: () => Promise.reject(new Error("declarations-only")),
      },
    }),
  ).map(([id, client]) => [id, client.declarations]),
);
