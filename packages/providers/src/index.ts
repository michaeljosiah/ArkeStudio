/**
 * The provider layer (SPEC-008): clients with capability declarations, the shipped model
 * manifest, and local runtime detection. Vocabulary (capabilities, provider ids, pricing,
 * declarations) lives in @arke-studio/contracts so the renderer shares it.
 */
export { AnthropicClient } from "./clients/anthropic.js";
export { falImageModel } from "./pack-models.js";
export { ImageJobsClient, imageProviderId, type ImageJobsHost } from "./clients/image-jobs.js";
export { GoogleClient, GEMINI_TTS_MODELS, GEMINI_PRESETS } from "./clients/google.js";
export { GEMINI_VOICE_DESIGN_AVAILABILITY } from "./clients/google-voices.js";
export { geminiSpeechModel } from "./gemini-tts-models.js";
export { cloudVoiceSources } from "./voice-catalogues.js";
export {
  ComfyUiClient,
  COMFYUI_VERSION_FLOOR,
  meetsVersionFloor,
  type ComfyUiPreflight,
  type EngineBaseUrl,
} from "./clients/comfyui.js";
export {
  callerParamNames,
  canonicalJson,
  COMFYUI_MANIFEST_MODELS,
  COMFYUI_RECIPES,
  comfyUiRecipeById,
  comfyUiRouteRecipe,
  comfyUiRecipeIdentity,
  compilePackRecipe,
  packRecipeModel,
  H3_DIMENSIONS,
  h3FramesForSeconds,
  recipeDependencyDigest,
  recipeNodeClasses,
  recipeTemplateDigest,
  SAMPLING_PARAMS,
  SDXL_BUCKETS,
  substituteRecipeParams,
  VIDEO_DERIVATIONS,
  WAN_DIMENSIONS,
  wanFramesForSeconds,
  type ComfyUiRecipe,
  type RecipeCheckpoint,
  type RecipeCustomNode,
  type RecipeGraph,
  type RecipeParamSpec,
  type RecipeParamValues,
} from "./comfyui/recipes.js";
export { redactComfyUiBody } from "./comfyui/redact.js";
export { BreezeBlueClient, BREEZE_MODEL } from "./clients/breezeblue.js";
export { FishAudioClient, FISH_MODEL, FISH_PROVIDER_MODEL } from "./clients/fishaudio.js";
export { ElevenLabsClient } from "./clients/elevenlabs.js";
export { TopviewClient } from "./clients/topview.js";
export { MartLlmClient } from "./clients/martllm.js";
export { FalClient } from "./clients/fal.js";
export { HiggsfieldClient, type HiggsfieldVoiceEncoder } from "./clients/higgsfield.js";
export { KokoroClient, type KokoroSynthesize, type SidecarBaseUrl } from "./clients/kokoro.js";
export { MistralClient, VOXTRAL_MODEL, VOXTRAL_PRESETS } from "./clients/mistral.js";
export { MingClient, type MingSynthesis } from "./clients/ming.js";
export { OllamaClient } from "./clients/ollama.js";
export { OpenAiClient } from "./clients/openai.js";
export { CodexClient, type CodexImageRunner } from "./clients/codex.js";
export { WhisperCppClient, type WhisperTranscribe } from "./clients/whispercpp.js";
export { jsonRequest, tryProbe } from "./clients/http.js";
export { requireModel, SHIPPED_MANIFEST } from "./manifest-data.js";
export { AceMusicClient } from "./clients/ace-music.js";
export { ACE_MUSIC_MODEL } from "@arke-studio/contracts";
export { HEARMEMAN_ADAPTERS } from "./comfyui/hearmeman.generated.js";
export { H3_ADAPTER_BUNDLES } from "./comfyui/adapter-bundles.js";
export { recipeWithAdapters } from "./comfyui/adapters.js";
export { createProviderClients, PROVIDER_DECLARATIONS, type ProviderClientDeps } from "./registry.js";
export {
  discoverHiggsfield,
  higgsfieldRunner,
  higgsfieldSignIn,
  higgsfieldSelectWorkspace,
  higgsfieldWhoAmI,
  higgsfieldWorkspaces,
  lazyHiggsfieldRunner,
  missingHiggsfieldRunner,
  type DiscoveredHiggsfield,
  type HiggsfieldDiscoveryOptions,
} from "./higgsfield-cli.js";
export { captureProviderClient } from "./capture.js";
export {
  diagnoseProviderTransportError,
  providerResponseTransportError,
  PROVIDER_RESPONSE_ERROR,
  ProviderTransportError,
} from "./transport.js";
export { probeRuntime, type ProbeDeps } from "./runtime-detect.js";
export { gateLocalRuntimes } from "@arke-studio/contracts";
export {
  ProviderAuthError,
  ProviderArtifactLimitError,
  ProviderBusyError,
  ProviderRequestRejectedError,
  ProviderDailyLimitError,
  ProviderFreeLimitError,
  ProviderPlanLimitError,
  ProviderPaymentRequiredError,
  type CommandResult,
  type CommandRunner,
  type FetchedArtifact,
  type ArtifactFetchOptions,
  type FetchLike,
  type PollResult,
  type PreparedAudioSource,
  type ProviderClient,
  type ProviderCallCapture,
  type ProviderCallContext,
  type ProviderOperation,
  type ProviderTransport,
  type ProviderTransportScope,
  type VoiceCatalogueClient,
  type VoiceDesignClient,
  type VoiceDesignInput,
  type VoiceDesignResult,
  type DesignedVoice,
  type VoiceSlotClient,
  type SubmitRequest,
  type SubmitResult,
} from "./types.js";
