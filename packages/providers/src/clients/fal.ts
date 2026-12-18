import { createHash } from "node:crypto";
import { ARTIFACT_RESULT_LIMITS, artifactResultReadLimit, artifactTransferLimits, ReferenceMediaBindingsSchema, CharacterAudioPlanSchema, characterAudioRoute, referenceAudioAsset } from "@arke-studio/contracts";
import {
  PROVIDERS,
  FrozenPackModelSchema,
  isPackModelId,
  missingPackModel,
  packImagePayload,
  durationLimitsFor,
  dubInputProblem,
  referenceInputProblem,
  stemFileName,
  type CapabilityProbe,
  type ClientDeclarations,
  type TaskMode,
} from "@arke-studio/contracts";
import { responseReason, jsonRequest, tryProbe } from "./http.js";
import { readArtifactBody } from "./artifact-body.js";
import { withArtifactTransfer } from "./artifact-transfer.js";
// Generated beside the manifest rows, from the same fetch, so a model can never be offered
// with no route behind it — the failure that used to read "no endpoint mapping" at dispatch,
// long after the estimate had been shown and accepted.
import {
  FAL_EDIT_ENDPOINTS as EDIT_ENDPOINTS,
  FAL_ENDPOINTS as ENDPOINTS,
  FAL_MODELS,
} from "../fal-catalogue.generated.js";
import {
  ProviderRequestRejectedError,
  ProviderArtifactLimitError,
  type ArtifactFetchOptions,
  type ProviderCallContext,
  type FetchedArtifact,
  type FetchLike,
  type PollResult,
  type PreparedImageReference,
  type ProviderClient,
  type SubmitRequest,
  type SubmitResult,
} from "../types.js";

/**
 * Our own ceiling, not fal's. fal accepts data URIs for any file input, which keeps a reference
 * on the same request as the prompt and avoids depending on a second service to hold bytes we
 * already hold. The cost is body size, so refuse early and legibly rather than let a several-
 * megabyte request time out somewhere in the middle. Reference tiles and portraits sit far
 * under this; anything over it is a sign something unintended got attached.
 */
const MAX_INLINE_REFERENCE_BYTES = 8 * 1024 * 1024;

/**
 * The same ceiling one input up, for the footage a continuation extends (SPEC-019 R-50).
 *
 * Higher than the reference limit because the thing being carried is different in kind: a few
 * seconds of 720p is tens of megabytes where a portrait is hundreds of kilobytes, and holding
 * video to a limit written for tiles would refuse every real clip. Still a limit, and still
 * refused early and by name — the failure this prevents is a large body dying halfway through an
 * enqueue, where the request was neither sent nor cleanly refused.
 *
 * A data URI is the same trade the references make and has the same upgrade path: fal publishes
 * a storage endpoint, and moving to it would lift this ceiling at the cost of a second service
 * holding bytes we already hold. Worth doing when a real clip exceeds this, not before.
 */
const MAX_INLINE_VIDEO_BYTES = 48 * 1024 * 1024;

/**
 * Seconds → the word this route wants for that length, from the manifest rows generated beside
 * the endpoints. Every fal video route takes `duration` as a string out of a fixed list, and the
 * lists disagree: seedance and kling say "5", veo says "5s". We carried `durationSec` as a
 * number and sent it under that name, which is a field none of them declares — so every video
 * dispatch ran at the provider's default length while the estimate was computed from the seconds
 * the scene had planned.
 */
const MODELS = new Map(FAL_MODELS.map((model) => [model.id, model]));

/** Model id → what its reference route calls the image array. Absent means `image_urls`. */
const REFERENCES_FIELD = new Map(
  FAL_MODELS.filter((model) => model.limits.referencesField !== undefined).map((model) => [
    model.id,
    model.limits.referencesField!,
  ]),
);

/**
 * Model id → what its reference route calls the video array (issue 852). No default: a row that
 * names none takes no clip, and a clip sent to it is refused here rather than dropped.
 */
const REFERENCE_VIDEO_FIELD = new Map(
  FAL_MODELS.filter((model) => model.limits.referenceVideoField !== undefined).map((model) => [
    model.id,
    model.limits.referenceVideoField!,
  ]),
);

/** The duration field as this route wants it, or nothing when the row declares no lengths. */
function durationParam(
  model: string,
  taskMode: TaskMode,
  params: Record<string, unknown>,
): Record<string, string | number> {
  const seconds = params["durationSec"];
  if (typeof seconds !== "number") return {};
  const row = MODELS.get(model);
  const limits = row === undefined ? undefined : durationLimitsFor(row, taskMode);
  const declared = limits?.durations;
  // A model with no declared lengths never asks for one — the provider's default is the honest
  // answer there, and the estimate was computed the same way.
  if (declared === undefined) return {};
  const wire = declared[String(seconds)];
  if (wire === undefined) {
    // Refused, not dropped. Sending nothing is exactly the bug this replaced: the provider's
    // default length runs while the estimate was computed from the seconds the job carries.
    // A miss means the job was planned against a different manifest than the one shipped —
    // a job journalled before an upgrade, most likely, still holding an unsnapped length.
    throw new Error(
      `fal: ${model} cannot be asked for ${seconds}s — it offers ${Object.keys(declared).join(", ")}s`,
    );
  }
  // The route's own type: a number enum rejects the quoted form, and coercion is not a
  // promise any of these schemas makes.
  return { duration: limits?.durationWire === "number" ? Number(wire) : wire };
}

/** fal takes file inputs as URLs; a data URI is a URL that needs nobody's storage. */
function dataUri(reference: PreparedImageReference): string {
  return `data:${reference.contentType};base64,${Buffer.from(reference.data).toString("base64")}`;
}

function extensionFor(contentType: string): string {
  const type = contentType.toLowerCase().split(";", 1)[0];
  if (type === "image/jpeg") return "jpg";
  if (type === "image/webp") return "webp";
  if (type === "image/png") return "png";
  if (type === "video/mp4") return "mp4";
  if (type === "audio/wav" || type === "audio/x-wav" || type === "audio/wave") return "wav";
  if (type === "audio/mpeg" || type === "audio/mp3") return "mp3";
  return "bin";
}

/**
 * FAL — gateway: many models, one key (R-1). Queue API: submit to a model endpoint, poll the
 * request id under that endpoint, fetch the completed payload.
 *
 * Declarations (T-9, established from the queue API surface): no idempotency keys, no lookup
 * by key, no listing of recent requests → an interrupted submission reconciles by asking the
 * user (§2.9). No cost figure in any response → ledger actuals are manifest-derived (R-17).
 */

export class FalClient implements ProviderClient {
  readonly id = "fal" as const;
  readonly declarations: ClientDeclarations = {
    supportsIdempotencyKey: false,
    supportsLookupByKey: false,
    supportsListRecent: false,
    reportsCost: false,
  };

  constructor(
    private readonly fetchImpl: FetchLike,
    private readonly baseUrl = "https://queue.fal.run",
  ) {}

  private headers(key: string): Record<string, string> {
    return { Authorization: `Key ${key}`, "Content-Type": "application/json" };
  }

  /**
   * One free probe covers the gateway: a status read of a nonexistent request authenticates
   * without generating. One key unlocks every capability fal serves together (R-1) — the gateway
   * authenticates once and routes per model, so probing per capability would be three identical
   * requests answering one question.
   */
  async validateKey(key: string): Promise<CapabilityProbe[]> {
    const url = `${this.baseUrl}/fal-ai/flux-pro/requests/00000000-0000-0000-0000-000000000000/status`;
    const probe = await tryProbe(() => jsonRequest(this.fetchImpl, this.id, url, { headers: this.headers(key) }));
    // Every capability the provider table says fal serves, answered from the one probe. Listing
    // them here as well would be a second place to update, and the failure mode of forgetting is
    // silent: deriveCapabilityAvailability reads a missing probe as "not available", so a
    // capability fal genuinely unlocks would read as locked with a valid key in the box.
    const capabilities = PROVIDERS[this.id].capabilities;
    if (!probe.ok) {
      const reason = probe.auth ? "FAL rejected this key" : `FAL could not be reached: ${probe.message}`;
      return capabilities.map((capability) => ({ capability, available: false, reason }));
    }
    // Any non-auth status (404 for the bogus id) means the key authenticated the gateway.
    return capabilities.map((capability) => ({ capability, available: true }));
  }

  /**
   * A model is one row in the manifest and two routes on fal: the text route, and — for models
   * that declare they accept references — an `/edit` sibling that takes `image_urls`. Which one
   * a job lands on is decided by whether it carries references, so the studio offers one model
   * rather than two halves of one.
   */
  private endpointFor(model: string, withReferences: boolean): string {
    const endpoint = withReferences ? EDIT_ENDPOINTS[model] : ENDPOINTS[model];
    if (!endpoint) {
      throw new Error(
        withReferences
          ? `fal: ${model} has no reference-image route`
          : `fal: no endpoint mapping for model "${model}"`,
      );
    }
    return endpoint;
  }

  async submit(key: string, request: SubmitRequest): Promise<SubmitResult> {
    if (request.packModel || isPackModelId(request.model)) {
      if (!request.packModel) throw new Error(missingPackModel);
      const source = FrozenPackModelSchema.parse(request.packModel);
      if (request.imageReferences?.length || request.videoReferences?.length || request.audioReferences?.length ||
          request.mediaAudioReferences?.length || request.voiceReference || request.videoSource || request.audioSource || request.audioInputs?.length)
        throw new Error("This model takes only a text prompt.");
      return this.enqueue(key, source.model.vendorModel, packImagePayload(source, request));
    }
    const row = MODELS.get(request.model);
    if (row?.capability === "scene-dub" || request.capability === "scene-dub") return this.submitDub(key, request);
    if (row?.capability === "sound-separation" || request.capability === "sound-separation") return this.submitSeparation(key, request);
    const sceneAudio = row?.capability === "scene-audio";
    if (sceneAudio || request.capability === "scene-audio") {
      if (!sceneAudio || request.capability !== row.capability) throw new Error("fal: incompatible scene audio model");
      const problem = referenceInputProblem(row, request.params);
      if (problem) throw new Error(`fal: ${problem}`);
      if (request.videoSource || request.videoReferences?.length || request.audioReferences?.length ||
          request.voiceReference || request.audioSource || request.audioInputs?.length)
        throw new Error("fal: scene audio takes only a script and its reviewed image or voice clips");
    }
    const durable = request.params["references"];
    const withImages = Array.isArray(durable) && durable.length > 0;
    // A clip alone is still a reference dispatch (issue 852): the video array lives on the
    // reference route, so a carried predecessor with no sheet beside it lands there too.
    const clips = request.videoReferences ?? [];
    const standaloneAudio = request.mediaAudioReferences ?? [];
    const withReferences = withImages || clips.length > 0 || standaloneAudio.length > 0;
    const prepared = request.imageReferences ?? [];
    // A task mode is a ROUTE on this provider (SPEC-019 T-1): a dispatch that planned one sends
    // its endpoint in `route`, resolved from the manifest's own mode spec via routeFor. Route
    // first either way: a model with no `/edit` sibling cannot take references at all, and
    // saying so is more use than complaining about the bytes for a request that could never
    // have gone.
    const routeOverride = typeof request.params["route"] === "string" ? (request.params["route"] as string) : null;
    const endpoint = routeOverride ?? this.endpointFor(request.model, withReferences);
    const taskMode =
      typeof request.params["taskMode"] === "string" ? (request.params["taskMode"] as TaskMode) : "generate";
    // The durable list is what the job promised; the prepared list is what actually resolved to
    // bytes. A mismatch means a reference went missing between planning and dispatch, and
    // submitting the remainder would quietly generate against a smaller set than was priced.
    if ((withImages && prepared.length !== durable.length) || (sceneAudio && !withImages && prepared.length)) {
      throw new Error("fal: not every image reference was prepared");
    }
    const inlineBytes = prepared.reduce((total, reference) => total + reference.data.byteLength, 0);
    if (withImages && inlineBytes > MAX_INLINE_REFERENCE_BYTES) {
      throw new Error(
        `fal: ${prepared.length} reference images total ${Math.round(inlineBytes / 1024 / 1024)}MB, over the inline limit`,
      );
    }
    const imageUrls = withImages ? prepared.map(dataUri) : [];
    // The frame task modes name their images differently per route, read from the routes' own
    // schemas: image-to-video takes `image_url` (start, required) and `end_image_url`;
    // reference-to-video takes `image_urls`. The counts are structural — a first-and-last
    // dispatch that arrives with one image was mis-planned, and refusing beats animating the
    // wrong thing.
    const referencesField = REFERENCES_FIELD.get(request.model) ?? "image_urls";
    let imagePayload: Record<string, unknown> = imageUrls.length > 0 ? { [referencesField]: sceneAudio ? imageUrls[0] : imageUrls } : {};
    if (taskMode === "first-frame" || taskMode === "first-and-last-frame") {
      const wanted = taskMode === "first-frame" ? 1 : 2;
      if (imageUrls.length !== wanted) {
        throw new Error(`fal: ${taskMode} needs ${wanted} frame image${wanted === 1 ? "" : "s"}, got ${imageUrls.length}`);
      }
      imagePayload = {
        image_url: imageUrls[0],
        ...(taskMode === "first-and-last-frame" ? { end_image_url: imageUrls[1] } : {}),
      };
    } else if (taskMode === "continue") {
      // The one input this route has, and the reason the mode exists (SPEC-019 R-50). Every
      // extend route read while curating this — veo 3.1, PixVerse v6, LTX 2.3, Flux 3 — requires
      // a field spelled exactly `video_url`, so it is a constant here rather than manifest data.
      const clip = request.videoSource;
      if (!clip) throw new Error("fal: continue needs the footage being extended");
      if (clip.data.byteLength > MAX_INLINE_VIDEO_BYTES) {
        throw new Error(
          `fal: the clip being extended is ${Math.round(clip.data.byteLength / 1024 / 1024)}MB, over the inline limit`,
        );
      }
      imagePayload = {
        video_url: `data:${clip.contentType};base64,${Buffer.from(clip.data).toString("base64")}`,
      };
    } else if (taskMode === "keyframe-sequence") {
      if (imageUrls.length === 0) throw new Error("fal: keyframe-sequence needs at least one frame image");
      // Seedance's reference route says `image_urls`; minimax's and wan's say
      // `reference_image_urls`. The planner sends the route's own word for it.
      const field = typeof request.params["framesField"] === "string" ? (request.params["framesField"] as string) : "image_urls";
      imagePayload = { [field]: imageUrls };
    }
    if (clips.length > 0) {
      // Motion references (issue 852) go in the array the row names for its reference route, and
      // only there: a frame or extend route declares no such field, and a row that names none
      // cannot take a clip at all. Refused here rather than dropped, so a clip the plan carried
      // never silently fails to reach the wire.
      const field = REFERENCE_VIDEO_FIELD.get(request.model);
      if (field === undefined) throw new Error(`fal: ${request.model} names no field for a video reference`);
      if (taskMode !== "generate") throw new Error(`fal: a video reference rides on the reference route, not ${taskMode}`);
      const model = FAL_MODELS.find(row => row.id === request.model);
      if (model?.limits.referenceSyntax === "seedance") {
        const seconds = clips.reduce((sum, clip) => sum + (clip.durationSec ?? Infinity), 0);
        if (clips.length > (model.accepts.referenceVideos ?? 0) || seconds < (model.limits.minReferenceVideoSec ?? 0) ||
            seconds > (model.limits.maxReferenceVideoSec ?? 0) ||
            clips.some(clip => !["video/mp4", "video/quicktime"].includes(clip.contentType) ||
              clip.data.byteLength > (model.limits.maxReferenceVideoFileBytes ?? Infinity)))
          throw new Error("fal: video references exceed this Seedance route's limits");
      }
      const clipBytes = clips.reduce((total, clip) => total + clip.data.byteLength, 0);
      if (clipBytes > Math.min(MAX_INLINE_VIDEO_BYTES, model?.limits.maxReferenceVideoBytes ?? Infinity)) {
        throw new Error(
          `fal: ${clips.length} reference clip${clips.length === 1 ? "" : "s"} total ${Math.round(clipBytes / 1024 / 1024)}MB, over the inline limit`,
        );
      }
      imagePayload = {
        ...imagePayload,
        [field]: clips.map((clip) => `data:${clip.contentType};base64,${Buffer.from(clip.data).toString("base64")}`),
      };
    }
    const audioPlan = request.params.audioReferences === undefined ? null : CharacterAudioPlanSchema.parse(request.params.audioReferences);
    const audio = request.audioReferences ?? [];
    const audioRoute = characterAudioRoute({ provider: "fal", id: request.model }, taskMode);
    if (audioPlan?.problems.length || (audioPlan?.disabled && (audio.length || audioPlan.references.length)) ||
      audio.length !== (audioPlan?.references.length ?? 0)) throw new Error("fal: incomplete audio reference plan");
    if (audio.length && (!audioRoute || endpoint !== audioRoute.endpoint || audioPlan?.route !== endpoint || (!imageUrls.length && !clips.length) ||
      imageUrls.length > audioRoute.maxImages || audio.length > 3 || audio.length + imageUrls.length + clips.length > 12)) throw new Error("fal: unsupported audio reference route or budget");
    if (new Set(audioPlan?.references.map(ref => ref.intent)).size > 1) throw new Error("fal: mixed audio intents");
    if (audioPlan && audioPlan.references.reduce((sum, ref) => sum + (referenceAudioAsset(ref).provenance.outputTechnical.durationSec ?? Infinity), 0) > 15) throw new Error("fal: audio duration exceeds route limit");
    const audioUrls = audio.map((clip, index) => {
      const frozen = audioPlan!.references[index]!;
      if (!audioRoute!.formats.includes(clip.contentType) || clip.data.byteLength > audioRoute!.maxBytesPerFile ||
        frozen.label !== `@Audio${index + 1}` || `sha256:${createHash("sha256").update(clip.data).digest("hex")}` !== referenceAudioAsset(frozen).provenance.outputHash) {
        throw new Error("fal: audio bytes do not match the reviewed binding");
      }
      return `data:${clip.contentType};base64,${Buffer.from(clip.data).toString("base64")}`;
    });
    const audioBindings = ReferenceMediaBindingsSchema.parse(request.params.referenceMedia ?? []).filter(ref => ref.kind === "audio");
    if (standaloneAudio.length !== audioBindings.length) throw new Error("fal: incomplete standalone audio references");
    if (standaloneAudio.length && (row?.limits.referenceAudioField !== "audio_urls" || taskMode !== "generate" || (!sceneAudio && !withImages && !clips.length)))
      throw new Error("fal: unsupported standalone audio route");
    const allAudio = [...standaloneAudio, ...audio];
    if (allAudio.length > (row?.accepts.referenceAudio ?? 3) || allAudio.length + imageUrls.length + clips.length > (row?.limits.maxCombinedReferences ?? Infinity))
      throw new Error("fal: combined reference count exceeds route limit");
    const standaloneUrls = standaloneAudio.map((clip, index) => {
      const binding = audioBindings[index]!;
      if (!["audio/mpeg", "audio/wav", "audio/x-wav"].includes(clip.contentType) || clip.data.byteLength > 15_000_000 ||
          !createHash("sha256").update(clip.data).digest("hex").startsWith(binding.hash.replace(/^sha256:/, "")) ||
          !Number.isFinite(clip.durationSec) || clip.durationSec < (row?.limits.minReferenceAudioFileSec ?? 0) ||
          clip.durationSec > (row?.limits.maxReferenceAudioFileSec ?? Infinity) ||
          Math.abs(clip.durationSec - binding.durationSec) > 0.15) throw new Error("fal: audio bytes do not match reviewed binding");
      return `data:${clip.contentType};base64,${Buffer.from(clip.data).toString("base64")}`;
    });
    const audioSeconds = standaloneAudio.reduce((sum, clip) => sum + clip.durationSec, 0) +
      (audioPlan?.references.reduce((sum, ref) => sum + (referenceAudioAsset(ref).provenance.outputTechnical.durationSec ?? Infinity), 0) ?? 0);
    if (audioSeconds > (row?.limits.maxReferenceAudioSec ?? 0)) throw new Error("fal: combined audio duration exceeds route limit");
    const allAudioUrls = [...standaloneUrls, ...audioUrls];
    const internal = new Set([
      "referenceMedia",
      "audioReferences",
      "references",
      "referenceRoles",
      "artDirection",
      "provenance",
      "lookKind",
      "lookPrompt",
      "referenceScript",
      "characterName",
      "shotPlan",
  "providerPaddingSec",
  "dispatchTiming",
  "promptProvenance",
      // Ours, not fal's: the mode already chose the endpoint and the image field names.
      "taskMode",
      "route",
      "framesField",
      // Ours, not fal's: the durable identity of a boundary frame (issue 154) — the picture
      // itself already travelled as the mode's image field.
      "startFrame",
      "frameArtifact",
      // Ours, not fal's: the take and the still a clip made from references opened on (issue
      // 3450) — recorded on the take; the picture itself travelled first among the references.
      "openedOn",
      // Ours, not fal's: which authorization spent this (SPEC-024 R-26) — recorded on the take,
      // never sent to a provider.
      "planId",
      "passIndex",
      // Ours, not fal's: the immutable predecessor edge recorded on a continued take. The
      // footage itself already travelled as this route's `video_url`.
      "continuedFrom",
      // Ours too (issue 852): the clips these paths name travelled as the video array above.
      "videoReferences",
      // Ours, not fal's: the routes that offer the choice spell it `generate_audio`.
      "sound",
      // Ours, not fal's: the length goes as `duration`, in this route's own vocabulary.
      "durationSec",
      // Ours, not fal's: the video routes spell the shape `aspect_ratio` (issue 389). Passed
      // through bare it was a field no route ever declared, which fal silently ignored — the
      // chosen ratio never reached the model at all.
      "aspect",
    ]);
    const { output, ...params } = Object.fromEntries(
      Object.entries(request.params).filter(([key]) => !internal.has(key)),
    );
    const size = output as { width?: unknown; height?: unknown; aspect?: unknown; resolution?: unknown } | undefined;
    const imageOutput =
      request.capability === "image" &&
      typeof size?.width === "number" &&
      typeof size.height === "number"
        ? request.model.startsWith("nano-banana-")
          ? {
              ...(typeof size.aspect === "string" ? { aspect_ratio: size.aspect } : {}),
              ...(typeof size.resolution === "string" ? { resolution: size.resolution } : {}),
            }
          : { image_size: { width: size.width, height: size.height } }
        : {};
    return this.enqueue(key, endpoint, sceneAudio ? {
        prompt: request.params.prompt,
        output_format: row.limits.audioFormat,
        ...imagePayload,
        ...(standaloneUrls.length ? { audio_urls: standaloneUrls } : {}),
      } : {
        ...params,
        ...(typeof request.params["sound"] === "boolean" ? { generate_audio: request.params["sound"] } : {}),
        ...durationParam(request.model, taskMode, request.params),
        // The shape, in the video routes' own vocabulary (issue 389). Image requests carry
        // theirs inside `output` above; a mode that locks the ratio never sends one here,
        // because the planner already dropped it.
        ...(request.capability === "video" && typeof request.params["aspect"] === "string"
          ? { aspect_ratio: request.params["aspect"] }
          : {}),
        ...imageOutput,
        ...imagePayload,
        ...(allAudioUrls.length ? { audio_urls: allAudioUrls } : {}),
        ...(audioUrls.length ? { generate_audio: audioPlan!.references[0]!.intent !== "performance-sync" } : {}),
      });
  }

  private async enqueue(key: string, endpoint: string, payload: object): Promise<SubmitResult> {
    const { status, body } = await jsonRequest(this.fetchImpl, this.id, `${this.baseUrl}/${endpoint}`, {
      method: "POST",
      headers: this.headers(key),
      body: JSON.stringify(payload),
      // Deliberately NOT abortable, unlike the synchronous providers. This POST is an enqueue:
      // fal takes the work and answers with the `request_id` that `cancel()` needs to call it off.
      // Aborting discards that id while the remote job keeps running — the request was still
      // accepted, and we would have thrown away the only handle for stopping it. Letting a
      // sub-second enqueue finish is what makes the remote cancel at dispatcher.ts:701 reachable;
      // there is no long local wait here to save, which is the thing abort exists for.
    });
    const requestId = (body as { request_id?: string } | null)?.request_id;
    if (status >= 500) throw new Error(`fal: submit failed (HTTP ${status})`);
    if (status >= 400) throw new ProviderRequestRejectedError(`fal: submit failed (HTTP ${status})`);
    if (!requestId) throw new Error(`fal: submit response carried no request id (HTTP ${status})`);
    // The remote id carries its endpoint — polling is endpoint-scoped on FAL.
    return { remoteId: `${endpoint}::${requestId}`, acceptedAt: new Date().toISOString() };
  }

  /**
   * A scene's dub (design turn 294, step 4): Seed Audio 1.5's video dubbing takes the scene's cut
   * picture, its people's voice clips and the prompt the Studio made from the Score's cues, and
   * answers with audio alone. Every file goes inline and is held to the binding the card approved,
   * as a scene's voice clips are, and nothing else rides with them.
   */
  private async submitDub(key: string, request: SubmitRequest): Promise<SubmitResult> {
    const row = MODELS.get(request.model);
    if (row?.capability !== "scene-dub" || request.capability !== "scene-dub") throw new Error("fal: incompatible dubbing model");
    const problem = dubInputProblem(row, request.params);
    if (problem) throw new Error(`fal: ${problem}`);
    if (request.videoSource || request.audioReferences?.length || request.voiceReference || request.audioSource || request.audioInputs?.length)
      throw new Error("fal: a dub takes the scene's picture and its people's voice clips only");
    const bindings = ReferenceMediaBindingsSchema.parse(request.params.referenceMedia ?? []);
    const [picture] = request.videoReferences ?? [];
    const pictureBinding = bindings.find(ref => ref.kind === "video")!;
    if (picture === undefined || (request.videoReferences?.length ?? 0) !== 1 || !["video/mp4", "video/quicktime"].includes(picture.contentType) ||
        picture.data.byteLength > MAX_INLINE_VIDEO_BYTES ||
        !createHash("sha256").update(picture.data).digest("hex").startsWith(pictureBinding.hash.replace(/^sha256:/, "")))
      throw new Error("fal: the dub's picture does not match the reviewed binding");
    const audioBindings = bindings.filter(ref => ref.kind === "audio");
    const voices = request.mediaAudioReferences ?? [];
    if (voices.length !== audioBindings.length) throw new Error("fal: incomplete voice clips");
    const audioUrls = voices.map((clip, index) => {
      const binding = audioBindings[index]!;
      if (!["audio/mpeg", "audio/wav", "audio/x-wav"].includes(clip.contentType) || clip.data.byteLength > 15_000_000 ||
          !createHash("sha256").update(clip.data).digest("hex").startsWith(binding.hash.replace(/^sha256:/, "")) ||
          !Number.isFinite(clip.durationSec) || Math.abs(clip.durationSec - binding.durationSec) > 0.15)
        throw new Error("fal: a voice clip does not match the reviewed binding");
      return `data:${clip.contentType};base64,${Buffer.from(clip.data).toString("base64")}`;
    });
    const endpoint = this.endpointFor(request.model, false);
    const { status, body } = await jsonRequest(this.fetchImpl, this.id, `${this.baseUrl}/${endpoint}`, {
      method: "POST",
      headers: this.headers(key),
      body: JSON.stringify({
        video_url: `data:${picture.contentType};base64,${Buffer.from(picture.data).toString("base64")}`,
        prompt: request.params.prompt,
        output_format: row.limits.audioFormat,
        ...(audioUrls.length ? { audio_urls: audioUrls } : {}),
      }),
      // Not abortable, as every enqueue here: the request id is the only handle for calling it off.
    });
    const requestId = (body as { request_id?: string } | null)?.request_id;
    if (status >= 500) throw new Error(`fal: submit failed (HTTP ${status})`);
    if (status >= 400) throw new ProviderRequestRejectedError(`fal: submit failed (HTTP ${status})`);
    if (!requestId) throw new Error(`fal: submit response carried no request id (HTTP ${status})`);
    return { remoteId: `${endpoint}::${requestId}`, acceptedAt: new Date().toISOString() };
  }

  /**
   * A recording split into its tracks by Seed Audio's stem separation (design turn 294, step 5): the
   * one recording the job was priced for, inline, and the prompt saying which tracks to make. Every
   * track comes back (`fetchResult`), each named with what the split said of it.
   */
  private async submitSeparation(key: string, request: SubmitRequest): Promise<SubmitResult> {
    const row = MODELS.get(request.model);
    if (row?.capability !== "sound-separation" || request.capability !== "sound-separation") throw new Error("fal: incompatible separation model");
    const problem = referenceInputProblem(row, request.params);
    if (problem) throw new Error(`fal: ${problem}`);
    if (request.imageReferences?.length || request.videoReferences?.length || request.videoSource || request.audioReferences?.length ||
        request.voiceReference || request.audioSource || request.audioInputs?.length)
      throw new Error("fal: a separation takes one recording and nothing else");
    const binding = ReferenceMediaBindingsSchema.parse(request.params.referenceMedia ?? []).filter(ref => ref.kind === "audio");
    const recording = request.mediaAudioReferences?.length === 1 ? request.mediaAudioReferences[0] : undefined;
    if (binding.length !== 1 || recording === undefined || !["audio/mpeg", "audio/wav", "audio/x-wav"].includes(recording.contentType) ||
        recording.data.byteLength > 15_000_000 ||
        !createHash("sha256").update(recording.data).digest("hex").startsWith(binding[0]!.hash.replace(/^sha256:/, "")) ||
        !Number.isFinite(recording.durationSec) || Math.abs(recording.durationSec - binding[0]!.durationSec) > 0.15)
      throw new Error("fal: the recording does not match the one priced");
    return this.enqueue(key, this.endpointFor(request.model, false), {
      audio_url: `data:${recording.contentType};base64,${Buffer.from(recording.data).toString("base64")}`,
      prompt: request.params.prompt,
      output_format: row.limits.audioFormat ?? "wav",
    });
  }

  private split(remoteId: string): { endpoint: string; requestId: string } {
    const i = remoteId.lastIndexOf("::");
    return { endpoint: remoteId.slice(0, i), requestId: remoteId.slice(i + 2) };
  }

  /**
   * The queue is keyed on the APP, not the route.
   *
   * A job is submitted to the full path — `fal-ai/wan/v2.7/text-to-video` — but its status,
   * result and cancel live under the first two segments alone: `fal-ai/wan/requests/<id>/…`.
   * fal's per-endpoint OpenAPI templates the full path for all four, and the server answers
   * 405 to it; the two-segment form answers 401 unauthenticated, which is a path that exists.
   *
   * This was invisible while every route we shipped had exactly two segments. Every video
   * model has more, so every video job submitted, was charged, and then failed on the first
   * status read with its result still sitting in the queue — the worst shape a bug can take,
   * because the money leaves and nothing comes back.
   */
  private queueApp(endpoint: string): string {
    return endpoint.split("/").slice(0, 2).join("/");
  }

  async poll(key: string, remoteId: string): Promise<PollResult> {
    const { endpoint, requestId } = this.split(remoteId);
    const { status, body } = await jsonRequest(
      this.fetchImpl,
      this.id,
      `${this.baseUrl}/${this.queueApp(endpoint)}/requests/${requestId}/status`,
      { headers: this.headers(key) },
    );
    if (status >= 400) return { state: "failed", error: `fal: status read failed (HTTP ${status})` };
    const remote = (body as { status?: string } | null)?.status ?? "UNKNOWN";
    if (remote === "COMPLETED") {
      // fal completes queue processing even when generation produced a validation error.
      // Read that outcome before the coordinator settles a successful job for finalization.
      const result = await jsonRequest(this.fetchImpl, this.id,
        `${this.baseUrl}/${this.queueApp(endpoint)}/requests/${requestId}`, { headers: this.headers(key) });
      if (result.status >= 400 && result.status < 500 && result.status !== 429)
        return { state: "failed", error: `fal: ${responseReason(result.body) ?? "Generation failed"} (HTTP ${result.status})` };
      if (result.status >= 400) throw new Error(`fal: result unavailable (HTTP ${result.status})`);
      return { state: "succeeded" };
    }
    if (remote === "IN_PROGRESS") return { state: "running" };
    if (remote === "IN_QUEUE") return { state: "queued" };
    return { state: "failed", error: `fal: unexpected status "${remote}"` };
  }

  async fetchArtifacts(key: string, remoteId: string, _context?: ProviderCallContext, options?: ArtifactFetchOptions): Promise<FetchedArtifact[]> {
    return withArtifactTransfer(options, (signal, limits) => this.fetchResult(key, remoteId, signal, limits));
  }

  private async fetchResult(key: string, remoteId: string, signal: AbortSignal, limits: ReturnType<typeof artifactTransferLimits>): Promise<FetchedArtifact[]> {
    signal.throwIfAborted();
    const { endpoint, requestId } = this.split(remoteId);
    const { status, body } = await jsonRequest(
      this.fetchImpl,
      this.id,
      `${this.baseUrl}/${this.queueApp(endpoint)}/requests/${requestId}`,
      { headers: this.headers(key), signal },
      ARTIFACT_RESULT_LIMITS.maxRemoteMetadataBytes,
    );
    if (status >= 400) throw new Error(`fal: ${responseReason(body) ?? "Result unavailable"} (HTTP ${status})`);
    const out: FetchedArtifact[] = [];
    const payload = body as {
      images?: Array<{ url?: string; content_type?: string }>;
      video?: { url?: string };
      audio?: { url?: string; content_type?: string };
      stems?: Array<{ audio?: { url?: string; content_type?: string }; type?: string; description?: string }>;
    } | null;
    const urls: Array<{ url: string; contentType: string; name?: string }> = [];
    if (Array.isArray(payload?.images) && payload.images.length > limits.maxFiles) throw new ProviderArtifactLimitError();
    for (const img of payload?.images ?? []) {
      if (img.url) urls.push({ url: img.url, contentType: img.content_type ?? "application/octet-stream" });
    }
    if (payload?.video?.url) urls.push({ url: payload.video.url, contentType: "video/mp4" });
    // Audio results (minimax/music-3 §Music3Output: `audio`, a File, 44.1 kHz 16-bit stereo
    // WAV). Without this a music job submits, is charged, polls COMPLETED and hands back
    // nothing — the money-leaves-and-nothing-comes-back shape `queueApp` above was written
    // about. The route declares its content type, so it is read rather than assumed.
    if (payload?.audio?.url) {
      urls.push({ url: payload.audio.url, contentType: payload.audio.content_type ?? "audio/wav" });
    }
    // A stem separation's tracks (design turn 294, step 5), each named with its type and what the
    // split said it holds: the landed job keeps files and not words, and the Studio sorts each track
    // into the dub's voices, effects or room by that name.
    if (Array.isArray(payload?.stems) && payload.stems.length > limits.maxFiles) throw new ProviderArtifactLimitError();
    for (const [index, stem] of (payload?.stems ?? []).entries()) {
      if (!stem.audio?.url) continue;
      const contentType = stem.audio.content_type ?? "audio/wav";
      urls.push({ url: stem.audio.url, contentType, name: stemFileName(index, stem.type ?? "track", stem.description ?? "", extensionFor(contentType)) });
    }
    if (urls.length > limits.maxFiles) throw new ProviderArtifactLimitError();
    let received = 0;
    for (const [i, item] of urls.entries()) {
      signal.throwIfAborted();
      const res = await this.fetchImpl(item.url, { signal });
      if (!res.ok) {
        void res.body?.cancel().catch(() => {});
        throw new Error(`fal: artifact retrieval failed (HTTP ${res.status})`);
      }
      const data = await readArtifactBody(res, artifactResultReadLimit(received, limits), signal);
      received += data.byteLength;
      const ext = extensionFor(item.contentType);
      out.push({ name: item.name ?? `output-${i + 1}.${ext}`, contentType: item.contentType, data });
    }
    signal.throwIfAborted();
    return out;
  }

  async cancel(key: string, remoteId: string): Promise<void> {
    const { endpoint, requestId } = this.split(remoteId);
    await jsonRequest(this.fetchImpl, this.id, `${this.baseUrl}/${this.queueApp(endpoint)}/requests/${requestId}/cancel`, {
      method: "PUT",
      headers: this.headers(key),
    });
  }
}
