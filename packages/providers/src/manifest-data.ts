import { HIGGSFIELD_MICRO_USD_PER_CREDIT, ModelManifestSchema, type ModelManifest } from "@arke-studio/contracts";
import { BREEZE_DELIVERY, BREEZE_SOUNDS, ELEVEN_V3_SOUNDS, ELEVEN_V4_SOUNDS, FISH_DELIVERY, FISH_SOUNDS } from "./voice-direction.js";
import { COMFYUI_MANIFEST_MODELS } from "./comfyui/recipes.js";
import { geminiSpeechModel } from "./gemini-tts-models.js";
import { MING_MANIFEST_MODELS } from "./ming-models.js";
import { FAL_MODELS, FAL_ENDPOINTS, FAL_EDIT_ENDPOINTS } from "./fal-catalogue.generated.js";

/**
 * The shipped model manifest (SPEC-008 §2.5, D9): read at start, never fetched at run time.
 * Drift detection (R-13) is the guard against it going stale.
 *
 * The FAL rows are generated from fal's own catalogue — see
 * scripts/sync-fal-catalogue.mjs. They used to be written from memory, and were wrong: a model
 * named "Seedance 2.0" pointed at the v1 route. Everything else here is still hand-maintained
 * from provider pricing pages, because those providers publish no catalogue we can read.
 *
 * Prices are integer micro-dollars (R-14).
 */
/**
 * The models whose tile has a poster in the client's bundled `samples/` (SPEC-042 R-17), each
 * made by that model — scripts/generate-model-samples.mjs makes them. Kept beside the rows rather
 * than on them because the fal rows are regenerated from fal's catalogue, which would drop a
 * field written onto them. An id with no file behind it draws a broken image, so an id joins
 * this list only with its poster.
 */
const MODEL_SAMPLES: ReadonlySet<string> = new Set([
  "flux-2-pro", "nano-banana-2", "nano-banana-pro", "gpt-image-2-fal", "gpt-image-2",
  "seedance-2.0", "seedance-2.0-fast", "seedance-2.5", "veo-3.1", "veo-3.1-fast", "minimax-h3", "wan-2.7",
  "kling-3-pro", "kling-3-standard",
  "comfyui-krea2-image", "comfyui-draft-image", "comfyui-draft-video",
  "comfyui-h3-video", "comfyui-h3-video-768", "comfyui-h3-reference-video",
  "text2image_soul_v2",
]);

function withSamples<T extends { id: string }>(models: T[]): T[] {
  return models.map((model) => (MODEL_SAMPLES.has(model.id) ? { ...model, sample: { poster: `${model.id}.webp` } } : model));
}

/**
 * The image models whose vendors document legible text rendering (SPEC-064 R-24): OpenAI for GPT
 * Image 2, on its own endpoint, behind fal and through Codex on the ChatGPT plan, and Google for
 * Nano Banana Pro. Kept beside the rows for the same reason as the samples: the fal rows are
 * regenerated and would drop a field. Codex Image was left off at first, which refused every
 * graphic novel page on the included plan, the one picture route most authors have (issue 2249);
 * its turn 248 sample pages came back with every balloon spelled exactly. The measured English
 * results are in ../measurements/codex-image-en.jsonl (#2219). Eligibility leaves the book's
 * lettering mode to its settings.
 */
const LETTERING_MODELS: ReadonlySet<string> = new Set(["gpt-image-2", "gpt-image-2-fal", "codex-image", "nano-banana-pro"]);

function withLettering<T extends { id: string; limits?: object }>(models: T[]): T[] {
  return models.map((model) => (LETTERING_MODELS.has(model.id) ? { ...model, limits: { ...model.limits, lettering: true } } : model));
}

// The credit's price lives with the money type, where the card that shows credits can read it.
export { HIGGSFIELD_MICRO_USD_PER_CREDIT };

// Both Happy Wan routes carry the same pictures and character voices, with different bills.
const happyWanInputs = {
  accepts: { referenceImages: 50, referenceAudio: 10, referenceRoles: false, startFrame: false, endFrame: false },
  limits: {
    maxDurationSec: 45,
    durations: Object.fromEntries(Array.from({ length: 44 }, (_, i) => [String(i + 2), String(i + 2)])),
    soundChoice: true,
    resolutions: ["720p", "1080p", "480p"],
    aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    maxReferenceAudioSec: 45,
    minReferenceAudioFileSec: 2,
    maxReferenceAudioFileSec: 45,
    maxCombinedReferences: 60,
    referenceSyntax: "wan3" as const,
  },
};

export const SHIPPED_MANIFEST: ModelManifest = ModelManifestSchema.parse({
  manifestVersion: 36,
  takeRoutes: [{
    id: "topview-happywan", provider: "topview", model: "HappyWan", qualification: "preview",
    pricing: "live-credits", exactVoicePlayback: false, durationSeconds: [2, 45], resolutions: [480, 720, 1080],
    maxImages: 50, maxAudio: 10, maxAudioSeconds: 45, maxVideo: 0,
  }],
  dialogueGuidance: [],
  generated: "2026-12-24",
  /**
   * Which local model to reach for first, per capability (SPEC-033 R-33). Authored, and about
   * the models rather than about any machine: the gate filters this order by what was measured
   * here, and recommends the first entry that runs well (R-35).
   *
   * `music` is absent because no local provider declares it. That is an absence, not a gap to
   * fill — the row states it and the recommendation for it is simply not there (R-37, R-50).
   */
  localPreference: {
    image: ["comfyui-draft-image"],
    // Quality order, the voice-tts pattern applied to video: H3 generates the better take (with
    // its own audio) and needs the bigger card, so it leads and a machine under its floor falls
    // through to the Wan draft.
    // The native size leads where the card runs it well (issue 849): the 768p row shares H3's
    // floors, so on a 10 GB card both are offered and neither recommended, and the draft still
    // catches a machine under H3's floor.
    video: ["comfyui-h3-video-768", "comfyui-h3-video", "comfyui-draft-video"],
    "voice-tts": ["kokoro-82m"],
    "voice-stt": ["whisper-large-v3"],
    // Gemma leads Llama here on what this app actually asks of a writing model: Gemma 4 reads
    // images and holds a 256K context, and reference images are half the work.
    llm: ["gemma4-26b", "gemma4-12b", "llama3.3-70b", "llama3.1-8b", "gemma4-e2b-it-qat"],
  },
  models: withLettering(withSamples([
    // ---- fal: generated from the live catalogue ---------------------------
    ...FAL_MODELS.map((model) => ({
      ...model,
      dispatchEndpoints: { text: FAL_ENDPOINTS[model.id]!, ...(FAL_EDIT_ENDPOINTS[model.id] ? { reference: FAL_EDIT_ENDPOINTS[model.id] } : {}), version: "arke-fal-payload-v1" },
      accepts: { ...model.accepts, referenceRoles: false },
    })),
    // ---- comfyui: projected from the shipped recipe catalogue (SPEC-021 R-3) ----
    // Rows like any other — capability copy, estimates and pass packing need no special case —
    // and deliberately no graph: the projection in comfyui/recipes.ts is the whole boundary.
    ...COMFYUI_MANIFEST_MODELS,
      ...MING_MANIFEST_MODELS,
    // ---- image ------------------------------------------------------------
    // A stable route to Codex's built-in image tool, not a selectable inference model.
    // Four references is what has been verified through Arke's own adapter: on 2026-10-07 two,
    // three and four character looks each came back with every face and outfit kept, where one
    // reference had left the second person in a two-shot drawn from the prompt alone. Codex itself
    // set no lower limit; raise this only after the same check. The tool has no size field, so no
    // size control is promised; the shape comes from the prompt instead. A "tall 9:16 portrait"
    // prompt came back 941×1672 (2026-10-23, and twice more on 2026-11-14) and wide 16:9 prompts
    // 1672×941, so those two are declared (issue 3106). Add another only once a real call returns it.
    {
      id: "codex-image",
      provider: "codex",
      capability: "image",
      displayName: "Codex Image",
      accepts: { referenceImages: 4, referenceRoles: false, startFrame: false, endFrame: false },
      limits: {
        providerSelectedSize: true,
        promptedSizes: { "9:16": { width: 941, height: 1672 }, "16:9": { width: 1672, height: 941 } },
      },
      pricing: { kind: "included-plan" },
    },
    // Higgsfield rows are keyed on the CLI's `job_type`, because that is the string
    // `generate create` dispatches to. `higgsfield model list --json` is the authority for
    // them, not the CLI repository's MODELS.md: the live catalogue carries 77 job types
    // against MODELS.md's 55, and `display_name` is not unique — four distinct job types all
    // report "Nano Banana Pro". The previous rows were written from the HTTP docs and neither
    // one dispatched: "soul-2.0" is spelled `text2image_soul_v2`, and "halcyon-1.5" does not
    // exist in the catalogue at all, under that or any other name.
    {
      id: "text2image_soul_v2",
      provider: "higgsfield",
      capability: "image",
      displayName: "Higgsfield Soul 2.0",
      accepts: { referenceImages: 1, referenceRoles: false, startFrame: false, endFrame: false },
      limits: {
        // The route calls this `quality`, not `resolution` — see SIZE_FLAG in the client.
        resolutions: ["1.5k", "2k"],
        tiers: { "1K": "1.5k", "2K": "2k" },
        aspects: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
      },
      pricing: { kind: "perImage", microUsdPerImage: 60000 },
    },
    // Seedream 5.5 (issue 3349): the model the plates of Gold on Gold's table were drawn on,
    // outside the Studio — each set dressed and empty in the film's own light, drawn from another
    // plate as its reference ("the same club, seen from beside the booth"), and every board after
    // started from them. Ten reference pictures is the route's own rule (`model get`). Priced from
    // Higgsfield's quote on 2026-11-29: 1 credit a picture at 1k and 1.5k, 1.5 at 2k, 2.5 at 4k,
    // at HIGGSFIELD_MICRO_USD_PER_CREDIT; 2k first, the size the plates were drawn at.
    {
      id: "seedream_5_5",
      provider: "higgsfield",
      capability: "image",
      displayName: "Seedream 5.5",
      accepts: { referenceImages: 10, referenceRoles: false, startFrame: false, endFrame: false },
      limits: {
        resolutions: ["2k", "1k", "4k"],
        tiers: { "1K": "1k", "2K": "2k", "4K": "4k" },
        aspects: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3", "21:9"],
      },
      pricing: {
        kind: "perImage",
        microUsdPerImage: 1.5 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
        byResolution: {
          "1k": 1 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
          "2k": 1.5 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
          "4k": 2.5 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
        },
      },
    },
    // ---- video ------------------------------------------------------------
    // Wan 3.0's reference mode (issue 3348): the route Gold on Gold's table and the rest of its
    // first chapter were made on, outside the Studio, as boards of the dressed plate, every
    // person's pictures and each speaker's voice sample. Priced from Higgsfield's own quote,
    // `generate cost`, which on 2026-11-29 asked 0.75 credits a second at 480p, 1.5 at 720p and 3
    // at 1080p, at every length tried and whatever rode with it, each credit at
    // HIGGSFIELD_MICRO_USD_PER_CREDIT. The client asks for that quote again before every job and
    // refuses one above this row (R-14): a price rise at Higgsfield stops the work rather than
    // spending past an estimate somebody accepted. Nine pictures and two voices are what one job
    // carried; Alibaba's own ceiling is ten and five. Higgsfield's other 21 video job types still
    // wait for a price of their own.
    {
      id: "wan3_0",
      provider: "higgsfield",
      capability: "video",
      displayName: "Wan 3.0",
      accepts: { referenceImages: 9, referenceAudio: 2, referenceRoles: false, startFrame: false, endFrame: false },
      limits: {
        maxDurationSec: 30,
        durations: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [String(i + 2), String(i + 2)])),
        soundChoice: true,
        // 720p first: an estimate made before a size is chosen reads the first, and 720p is what
        // the film was made at.
        resolutions: ["720p", "1080p", "480p"],
        aspects: ["16:9", "9:16", "1:1", "4:3", "3:4"],
        maxReferenceAudioSec: 15,
        maxReferenceAudioFileSec: 15,
        maxCombinedReferences: 11,
        referenceSyntax: "wan3",
      },
      pricing: {
        kind: "perSecond",
        microUsdPerSecond: 1.5 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
        byResolution: {
          "480p": 0.75 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
          "720p": 1.5 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
          "1080p": 3 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
        },
      },
      family: "wan",
      speechVideo: "verified",
    },
    // Happy Wan, Wan 4.0's reference mode (issue 3537): the route the film was standardised on on
    // 2026-12-08, after its take of a creek shot held the set-up picture, the camera and the seats
    // where Wan 3's, from the same prompt, pictures and voices, did not. Offered at the model's own
    // ceilings, as fal publishes them for the same Alibaba model (`alibaba/happy-wan/
    // reference-to-video`): fifty pictures and ten voices, each clip 2 to 45 seconds and 45 in
    // all, a take of 2 to 45 seconds. The film's takes carried five pictures and two voices. No
    // clips: this client sends pictures and voices only. Priced from Higgsfield's own quote,
    // `generate cost happy_wan`, which on 2026-12-07 asked 1.5 credits a second at 480p, 2.75 at
    // 720p and 5.25 at 1080p (a 14-second take at 720p was 38.5, and was charged that).
    {
      id: "happy_wan",
      provider: "higgsfield",
      capability: "video",
      displayName: "Happy Wan",
      ...happyWanInputs,
      pricing: {
        kind: "perSecond",
        microUsdPerSecond: 2.75 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
        byResolution: {
          "480p": 1.5 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
          "720p": 2.75 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
          "1080p": 5.25 * HIGGSFIELD_MICRO_USD_PER_CREDIT,
        },
      },
      family: "wan",
      speechVideo: "verified",
    },
    // MartLLM's Happy Wan reference route, 2026-12-20. Round marketplace offers
    // ($0.037769/$0.075538/$0.151077) up to stable ceilings. Submit enforces them.
    {
      id: "happy-wan-martllm",
      provider: "martllm",
      capability: "video",
      displayName: "Happy Wan (MartLLM)",
      ...happyWanInputs,
      pricing: {
        kind: "perSecond",
        microUsdPerSecond: 80_000,
        byResolution: { "480p": 40_000, "720p": 80_000, "1080p": 160_000 },
      },
      family: "wan",
      speechVideo: "untested",
    },
    // ---- scene audio ------------------------------------------------------
    // Seed Audio 1.5 through Higgsfield (issue 3519): the same model fal serves as `seed-audio-1.5`,
    // for the account the film's boards are paid from. A script performed with its sound, from up
    // to six voice clips (`model get seed_audio_1_5`); no picture. Priced from Higgsfield's own
    // quotes on 2026-12-07: 0.476 credits a second, whether a 28-second clip was re-voiced (13.32)
    // or a script was read at the length Higgsfield expects of it (9.52 for 20 s), each credit at
    // HIGGSFIELD_MICRO_USD_PER_CREDIT. A scene's length is the model's to choose, so like fal's row
    // it is estimated and admitted at its six-minute ceiling.
    {
      id: "seed_audio_1_5",
      provider: "higgsfield",
      capability: "scene-audio",
      displayName: "Seed Audio 1.5",
      accepts: { referenceImages: 0, referenceAudio: 6, startFrame: false, endFrame: false },
      limits: {
        maxPromptChars: 2048,
        maxDurationSec: 360,
        audioFormat: "wav",
        referenceAudioField: "audio_references",
        minReferenceAudioFileSec: 2,
        maxReferenceAudioFileSec: 30,
        maxReferenceAudioSec: 180,
      },
      pricing: { kind: "perSecond", microUsdPerSecond: 0.476 * HIGGSFIELD_MICRO_USD_PER_CREDIT },
    },
    // The same model's stem separation (issue 3564): a clip's sound split, its dialogue kept and its
    // music dropped, as was done by hand for the film on 2026-12-08. A row of its own, under a
    // capability of its own, so no scene picker offers it; its id is not a job type, and the client
    // sends it as `seed_audio_1_5` with `--mode stem_separation`. One recording, no voices and a
    // prompt are the route's own rules. Priced from Higgsfield's quotes, which go by the input's
    // length: 0.0264 credits a second counted up to a whole second (60 s asked 1.59, 600 s 15.86),
    // set here at 0.0265 and priced at a second more than the recording (separationPricedSeconds).
    // 120 s is the longest separation made through the Studio; nothing longer has been proved.
    {
      id: "seed_audio_1_5_separation",
      provider: "higgsfield",
      capability: "sound-separation",
      displayName: "Seed Audio 1.5 separation",
      accepts: { referenceImages: 0, referenceAudio: 1, startFrame: false, endFrame: false },
      limits: {
        maxPromptChars: 2048,
        audioFormat: "wav",
        referenceAudioField: "audio_references",
        maxReferenceAudioFileSec: 120,
        maxReferenceAudioSec: 120,
      },
      pricing: { kind: "perSecond", microUsdPerSecond: 0.0265 * HIGGSFIELD_MICRO_USD_PER_CREDIT },
    },
    {
      id: "gpt-image-2",
      provider: "openai",
      capability: "image",
      displayName: "GPT Image 2",
      accepts: { referenceImages: 16, referenceRoles: false, startFrame: false, endFrame: false },
      limits: {
        // 32000 is what OpenAI documents for the GPT image models on the images endpoint (the
        // older DALL·E rows are 1000 and 4000), and what fal's schema for the same model behind
        // its own gateway declares — two sources, one of them the provider's. Transcribed, not
        // chosen: a cap invented here would refuse briefs the model would have taken.
        maxPromptChars: 32000,
        // One tier, because the route has one size per shape: `size` is an enum — 1024x1024,
        // 1536x1024, 1024x1536 — and nothing else is accepted. The row used to claim 2048 as
        // well, which put a 2K button in the picker that scaled portrait to 1366x2048 and was
        // rejected at validation every time, in 1.3s, for the same estimated price as the 1K
        // that works (#223). A tier the picker offers has to be one dispatch can reach.
        resolutions: ["1024"],
        tiers: { "1K": "1024" },
        aspects: ["1:1", "3:2", "2:3"],
      },
      // Medium output is documented up to $0.053. The $0.10/reference allowance deliberately
      // errs high because OpenAI bills mandatory high-fidelity input tokens but does not publish
      // a GPT Image 2 input-token formula.
      pricing: { kind: "perImage", microUsdPerImage: 53000, microUsdPerReferenceImage: 100000 },
    },
    // ---- llm (direct, non-authoring — authoring routes through the harness) -
    {
      id: "gpt-5.2",
      provider: "openai",
      capability: "llm",
      displayName: "GPT-5.2",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 400000 },
      pricing: { kind: "perToken", microUsdPerMillionInput: 1250000, microUsdPerMillionOutput: 10000000 },
    },
    {
      id: "claude-sonnet-5",
      provider: "anthropic",
      capability: "llm",
      displayName: "Claude Sonnet 5",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 1000000 },
      pricing: { kind: "perToken", microUsdPerMillionInput: 3000000, microUsdPerMillionOutput: 15000000 },
    },
    {
      id: "llama3.3-70b",
      providerModelId: "llama3.3:70b",
      provider: "ollama",
      capability: "llm",
      displayName: "Llama 3.3 70B",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 128000 },
      pricing: { kind: "unmetered" },
      requires: { vramMb: 42000, diskMb: 40000 },
    },
    {
      id: "llama3.1-8b",
      providerModelId: "llama3.1:8b",
      provider: "ollama",
      capability: "llm",
      displayName: "Llama 3.1 8B",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 128000 },
      pricing: { kind: "unmetered" },
      requires: { vramMb: 6000, diskMb: 5000 },
    },
    {
      id: "gemma4-e2b-it-qat",
      providerModelId: "gemma4:e2b-it-qat",
      provider: "ollama",
      capability: "llm",
      displayName: "Gemma 4 E2B (quantised)",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 128000 },
      pricing: { kind: "unmetered" },
      requires: { vramMb: 6300, diskMb: 4300 },
    },
    {
      id: "gemma4-12b",
      providerModelId: "gemma4:12b",
      provider: "ollama",
      capability: "llm",
      displayName: "Gemma 4 12B",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 256000 },
      pricing: { kind: "unmetered" },
      requires: { vramMb: 9600, diskMb: 7600 },
    },
    {
      // Optional community variant (SPEC-008 R-9); explicit selection keeps the authored
      // recommendation order above independent of the availability of these weights.
      id: "gemma4-12b-balanced",
      providerModelId: "hf.co/HauhauCS/Gemma4-12B-QAT-Uncensored-HauhauCS-Balanced:Q4_K_M",
      provider: "ollama",
      capability: "llm",
      displayName: "Gemma 4 12B Uncensored Balanced · HauhauCS",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 256000 },
      pricing: { kind: "unmetered" },
      // 7,381,381,760-byte Q4_K_M download plus working space; context allocations vary.
      requires: { vramMb: 9600, diskMb: 7382 },
    },
    {
      id: "gemma4-26b",
      providerModelId: "gemma4:26b",
      provider: "ollama",
      capability: "llm",
      displayName: "Gemma 4 26B",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxContextTokens: 256000 },
      pricing: { kind: "unmetered" },
      requires: { vramMb: 20000, diskMb: 18000 },
    },
    // ---- voice ------------------------------------------------------------
    {
      // Verified 2026-09-05: https://elevenlabs.io/docs/api-reference/speech-to-speech/convert
      // https://help.elevenlabs.io/hc/en-us/articles/20349793097233-What-is-Voice-Changer
      // https://join.elevenlabs.io/api/developer-api — $0.12/minute = 2,000 micro-USD/second.
      id: "eleven_multilingual_sts_v2", provider: "elevenlabs", capability: "voice-conversion",
      displayName: "ElevenLabs Multilingual Speech-to-Speech v2",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxDurationSec: 300, audioFormat: "mp3" }, pricing: { kind: "perSecond", microUsdPerSecond: 2000 },
    },
    {
      // Read 2026-10-18 (SPEC-057 R-39): https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert —
      // 0.5–30 s, `loop` on v2 only. https://elevenlabs.io/pricing/api — $0.12/minute = 2,000 micro-USD/second.
      id: "eleven_text_to_sound_v2", provider: "elevenlabs", capability: "sound-effect",
      displayName: "ElevenLabs Sound Effects v2",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { maxDurationSec: 30, audioFormat: "mp3", maxPromptChars: 450 },
      pricing: { kind: "perSecond", microUsdPerSecond: 2000 },
    },
    {
      // Read 2026-10-18 (SPEC-057 R-40): https://elevenlabs.io/docs/api-reference/music/compose —
      // a prompt up to 10 minutes. https://elevenlabs.io/pricing/api — $0.15/minute = 2,500 micro-USD/second.
      id: "music_v1", provider: "elevenlabs", capability: "music",
      displayName: "Eleven Music",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      // `music_length_ms` makes a song that long (3 s – 5 min), and `force_instrumental` one with
      // no voice (SPEC-060 R-9, read 2026-10-25 from the same compose reference).
      limits: { maxDurationSec: 300, audioFormat: "mp3", maxPromptChars: 2000, musicLength: "exact", musicInstrumental: true },
      pricing: { kind: "perSecond", microUsdPerSecond: 2500 },
    },
    // New cloud creative choices start with Flash; saved routing and casting win first.
    geminiSpeechModel("flash"),
    geminiSpeechModel("lite"),
    {
      // Reviewed 2026-10-07: https://elevenlabs.io/pricing/api — $0.08/1,000 characters.
      id: "eleven_multilingual_v2",
      provider: "elevenlabs",
      capability: "voice-tts",
      displayName: "Eleven Multilingual v2",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { audioFormat: "mp3", maxPromptChars: 10000 },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 80 },
      // Read 2026-10-02 (design turn 181): Multilingual v2 reads no audio tag — a bracket is
      // spoken — and takes one direction in the text, an SSML break up to three seconds, plus
      // capitals for emphasis and `voice_settings.speed` 0.7–1.2. Its stability and style
      // numbers are a voice's character, not a delivery, so deliveries and sounds are held here
      // rather than approximated by settings that cannot whisper.
      cadence: { deliveries: [], speed: { min: 0.7, max: 1.2 }, pause: "best-effort-break", emphasis: "best-effort-capitalization",
        breath: "unsupported", outputTimestamps: "none", deliveryMappings: {} },
    },
    {
      // Reviewed 2026-09-05: official best-practices documents tags, capitalization and native speed.
      // https://elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices
      // https://elevenlabs.io/pricing/api — v3 $0.08/1,000 characters (2026-10-07), 5,000-character maximum.
      id: "eleven-v3", providerModelId: "eleven_v3", provider: "elevenlabs", capability: "voice-tts", displayName: "Eleven v3",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: { audioFormat: "mp3", maxPromptChars: 5000 },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 80 },
      // A phrase goes in as one more bracket tag (SPEC-047 R-7): v3 reads `[to the water, flat]`
      // as it reads `[whispers]`, best effort, and the audiobook's block panel offers it.
      cadence: { deliveries: ["measured", "whispered", "breaking", "cold", "warm", "urgent"], speed: { min: 0.7, max: 1.2 },
        pause: "best-effort-audio-tag", emphasis: "best-effort-capitalization", breath: "best-effort-audio-tag", outputTimestamps: "none", phrase: "best-effort-tag",
        sounds: ELEVEN_V3_SOUNDS,
        deliveryMappings: { measured: { settings: { stability: 0.5 } }, whispered: { settings: { stability: 0.5 }, tag: "whispers" },
          breaking: { settings: { stability: 0 }, tag: "crying" }, cold: { settings: { stability: 1 }, tag: "coldly" },
          warm: { settings: { stability: 0.5 }, tag: "warmly" }, urgent: { settings: { stability: 0 }, tag: "urgent" } } },
    },
    {
      // Read 2026-10-07: https://elevenlabs.io/docs/overview/capabilities/text-to-speech/eleven-v4,
      // .../best-practices#prompting-eleven-v4 and https://elevenlabs.io/docs/overview/models —
      // released 2026-09-28, 10,000 characters a request, $0.08/1,000 at the standard rate (the
      // launch discount is not modelled, so a quote errs high). v4 reads the same bracket tags as
      // v3 and follows descriptive ones — `[Quiet, measured narration]` — more reliably, so the
      // note rides as a tag here too. Only stability and similarity apply: there is no speed (nor
      // style, nor SSML), so a direction's speed is held rather than sent and silently ignored.
      // The wire id is the row's id. Its realtime sibling, eleven_v4_turbo, is not a reader here:
      // nothing in Arke reads live, and a row is a price and a behaviour someone has to check.
      // Issue 1753: descriptive tags are supported; bound their characters, not their word count.
      // WAV at 24 kHz permits the existing local alignment and durable block splitting.
      id: "eleven_v4", provider: "elevenlabs", capability: "voice-tts", displayName: "Eleven v4",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: { audioFormat: "wav", maxPromptChars: 10000 },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 80 },
      cadence: { deliveries: ["measured", "whispered", "breaking", "cold", "warm", "urgent"], speed: null,
        pause: "best-effort-audio-tag", emphasis: "best-effort-capitalization", breath: "best-effort-audio-tag", outputTimestamps: "none", phrase: "best-effort-tag", tagChars: 160, groupable: true,
        sounds: ELEVEN_V4_SOUNDS,
        deliveryMappings: { measured: { settings: {} }, whispered: { settings: {}, tag: "whispers" },
          breaking: { settings: {}, tag: "crying" }, cold: { settings: {}, tag: "coldly" },
          warm: { settings: {}, tag: "warmly" }, urgent: { settings: {}, tag: "urgent" } } },
    },
    {
      // Read 2026-09-13: https://mistral.ai/pricing/api/ — $0.016 per 1,000 characters = 16 micro-USD
      // per character; https://docs.mistral.ai/models/voxtral-tts-26-03 (GA, not Labs). The version
      // is pinned, not the `-latest` alias: a row is a price and a behaviour, and an alias that moves
      // under it moves both. WAV at 24 kHz; never `pcm`, which is float32 on this API and 16-bit on the
      // open server. The 2,000-character cap is OURS: Mistral says "keep prompts under 300 words" and
      // publishes no hard limit (SPEC-046 R-9). Voxtral takes no direction — no tags, no speed, no
      // seed — so `measured` is the one honest delivery: the read is however the recording was
      // spoken (R-19). A retake is not reproducible, because there is no seed field (§2.3).
      id: "voxtral-mini-tts", providerModelId: "voxtral-mini-tts-2603", provider: "mistral", capability: "voice-tts", displayName: "Voxtral TTS",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { audioFormat: "wav", maxPromptChars: 2000 },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 16 },
      // No text direction at all; a pause is punctuation, which every reader reads (turn 181).
      cadence: { deliveries: ["measured"], speed: null, pause: "best-effort-punctuation", emphasis: "unsupported", breath: "unsupported", outputTimestamps: "none",
        deliveryMappings: { measured: { settings: {} } } },
    },
    {
      // Read 2026-09-13: https://breezeblue.ai/pricing — $40 per million characters on the Free plan's
      // top-ups ($1 = 2,500 credits, 10 billable units a credit), $36/$32/$28 on the paid plans. The
      // row carries the FREE-plan rate so an estimate never sits below what the person could be
      // charged; a paid plan's bill then reads under the estimate, which SPEC-008 R-13 reports as
      // drift rather than hides (SPEC-046 R-7). Breeze counts a CJK character as two billable units,
      // and `unit: "cjk-double"` makes the estimate count them the same way (R-8; codex on PR 1153
      // found the half-estimate). `text` is 1,000 characters by default per the TtsRequest schema (an
      // approved account may send up to 2,000). No providerModelId: Breeze picks `breeze-tts-2` for
      // en/zh and the multilingual model — `breeze-tts-2-preview` on the live `/v1/models` of
      // 2026-09-13, `-multilingual` in the docs — from the language code, at one price (§2.4).
      // Measured 2026-09-13 (issue 1143): exactly 0.1 credit a character, and a delivery's tag is
      // billed as characters too; the Free plan's pool is three generations, the fourth gets a 429. Direction is the richest in the catalogue — a tag in the text, a sentence
      // beside it, a guidance scale, speed 0.5–2.0 — declared here in Breeze's parenthesised tag
      // syntax; the sentences and the guidance value are unprobed and issue 1143 tunes them (R-22).
      // Emphasis stays unsupported until the probe shows what capitalisation does (R-20).
      id: "breeze-tts-2", provider: "breezeblue", capability: "voice-tts", displayName: "Breeze TTS 2",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { audioFormat: "wav", maxPromptChars: 1000 },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 40, unit: "cjk-double" },
      cadence: { deliveries: ["measured", "whispered", "breaking", "cold", "warm", "urgent"], speed: { min: 0.7, max: 1.2 },
        pause: "best-effort-audio-tag", emphasis: "unsupported", breath: "best-effort-audio-tag", outputTimestamps: "none", tagSyntax: "paren",
        // A phrase is a sentence beside the text, after the delivery's (SPEC-047 R-7): Breeze's
        // `instructions` field takes prose, so the author's words go there and never into the line.
        phrase: "best-effort-instruction",
        // Breeze's documented English events (design turn 181): `(sigh)`, `(inhale)`, `(exhale)`.
        sounds: BREEZE_SOUNDS, cueTags: { inhale: "inhale", exhale: "exhale" },
        // The one table (`voice-direction.ts`): every surface reaches it through this row.
        deliveryMappings: BREEZE_DELIVERY },
    },
    {
      // Read 2026-09-13: https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits
      // — $15 per million UTF-8 bytes on `s2.1-pro`, Fish's recommended production model (83
      // languages, `[bracket]` natural-language cues, multi-speaker). A byte is a character for
      // Latin text and up to three for CJK, so `unit: "utf8-byte"` makes the estimate count bytes
      // as the bill does (SPEC-046 R-8). The 2,000-character
      // cap is OURS: Fish publishes no text limit and chunks internally (`chunk_length` 100–300).
      // Direction is a phrase in the text — Fish's S2 reads `[whispering]` as language, not a
      // control token — declared in `voice-direction.ts`'s FISH_DELIVERY table in the default bracket
      // syntax; every phrase is unprobed and the listen tunes them (R-22). Speed is `prosody.speed`
      // 0.5–2.0, held to the plan's range. Emphasis stays unsupported until the probe shows what
      // capitalisation, or a `[emphasis]` cue, does (R-20). The free twin `s2.1-pro-free` is the
      // same model at $0 under fair use with no guarantees; it is not a row until the probe says
      // what "fair use" is on a scene's worth of lines.
      id: "fish-s2.1-pro", providerModelId: "s2.1-pro", provider: "fishaudio", capability: "voice-tts", displayName: "Fish Audio S2.1 Pro",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { audioFormat: "wav", maxPromptChars: 2000 },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 15, unit: "utf8-byte" },
      cadence: { deliveries: ["measured", "whispered", "breaking", "cold", "warm", "urgent"], speed: { min: 0.7, max: 1.3 },
        pause: "best-effort-audio-tag", emphasis: "unsupported", breath: "best-effort-audio-tag", outputTimestamps: "none",
        // A phrase is one more bracket phrase in the text (SPEC-047 R-7), read as language like
        // the delivery's; unprobed like every phrase here, and the listen tunes it (SPEC-046 R-22).
        phrase: "best-effort-tag",
        // Fish's documented effects and breath (design turn 181): `[sighing]`, `[inhale]`.
        sounds: FISH_SOUNDS, cueTags: { inhale: "inhale", exhale: "exhale" },
        deliveryMappings: FISH_DELIVERY },
    },
    {
      // Speed is the only shaping Kokoro takes (§2.8); a pause is punctuation (design turn 181).
      cadence: { deliveries: ["measured", "urgent"], speed: null, pause: "best-effort-punctuation", emphasis: "unsupported", breath: "unsupported", outputTimestamps: "none",
        deliveryMappings: { measured: { settings: { speed: 0.92 } }, urgent: { settings: { speed: 1.15 } } } },
      id: "kokoro-82m",
      provider: "kokoro",
      capability: "voice-tts",
      displayName: "Kokoro 82M",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: { audioFormat: "wav" },
      pricing: { kind: "unmetered" },
      requires: { memMb: 4000, diskMb: 400 },
    },
    {
      // The row named Large v3 and setup has always fetched base.en — 141 MB against a stated
      // 3.1 GB, and a memory floor Large v3's rather than this model's. Nothing sends this id
      // anywhere: the whisper.cpp client posts audio to Voxa and never names a model, so the
      // string is a routing key and a persisted default, and renaming it would strand one. The
      // name, the size and the floors are what a row states, and those are now the shipped
      // model's own.
      id: "whisper-large-v3",
      provider: "whispercpp",
      capability: "voice-stt",
      displayName: "Whisper base.en",
      accepts: { referenceImages: 0, startFrame: false, endFrame: false },
      limits: {},
      pricing: { kind: "unmetered" },
      requires: { memMb: 1000, diskMb: 141 },
    },
  ])),
});

/** Manifest lookup that refuses the unknown (R-12, D4): a reason, never an attempt. */
export function requireModel(
  manifest: ModelManifest,
  modelId: string,
): { ok: true; model: ModelManifest["models"][number] } | { ok: false; reason: string } {
  const model = manifest.models.find((m) => m.id === modelId);
  if (!model) {
    return {
      ok: false,
      reason: `"${modelId}" is not in the model manifest (v${manifest.manifestVersion}, ${manifest.generated}) — dispatching without an estimate is refused`,
    };
  }
  return { ok: true, model };
}
