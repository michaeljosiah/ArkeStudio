import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  directionSchemaVersion, needsExpressiveDirection, PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION, estimateMicroUsd, formatMicroUsd, legacyVoiceModel, normalizeSpeechText, orderedShots, productionShape, voiceSourceFor,
  PerformanceGenerationQuoteSchema, VoiceSampleReviewSchema,
  type AppSettings, type ArkeGenerationBody, type Job, type ManifestModel, type ModelManifest, type ModelWorldChatAction, type ProviderStatus,
} from "@arke-studio/contracts";
// Every refusal here is written for the person and for Arke, so each is a preparation error: a
// plain Error reaches the chat as "could not prepare this action", and three room-tone cards for
// an ElevenLabs nobody had tested since the restart said nothing more (issue 3420).
import { ConversationActionPreparationError } from "../arke-actions/lifecycle.js";
import { characterSpeakingRequest, prepareCharacterSample, resumeCharacterSample } from "../audio/character-sample.js";
import { compilePerformanceGeneration, performanceGenerationJob, retainPerformanceGenerationQuote } from "../audio/performance-generation.js";
import { performanceTarget } from "../audio/performances.js";
import { audioHash } from "../audio/qc.js";
import { resolveAudioSource } from "../audio/storage.js";
import { planTableRead, type TableReadNarrator } from "../audio/table-read.js";
import type { AudioMediaTools } from "../audio/media-tools.js";
import { inspectBenchVoiceInputs } from "../bench/chat-voice.js";
import type { MediaProbe } from "../media/probe.js";
import { fileSound, filedSound, planSound, soundJob, soundName, AMBIENCE_LOOPS } from "../productions/audio-drama-sound.js";
import { fileLandedDubs, sceneDubQuote } from "../productions/scene-dub.js";
import type { FfmpegRunner } from "../takes/export.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import { voiceLineRequest } from "../voice/service.js";
import { atomicWriteFile } from "../world/atomic.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import type { GenerationQuoteSource } from "./generation-quotes.js";

/** One approval owns one stable local preparation or performance, including after restart. */
export function productionAudioOperationId(actionId: string): string {
  const hex = createHash("sha256").update(`production-audio/${actionId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function jobKey(actionId: string, index: number): string {
  if (index === 0) return actionId.slice(4);
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let entropy = BigInt(`0x${createHash("sha256").update(`${actionId}/${index}`).digest("hex").slice(0, 20)}`);
  let encoded = "";
  for (let i = 0; i < 16; i++) { encoded = alphabet[Number(entropy & 31n)] + encoded; entropy >>= 5n; }
  return actionId.slice(4, 14) + encoded;
}

type SoundOperation = Extract<Extract<ModelWorldChatAction, { kind: "production-audio-generation" }>["request"], { operation: "sound" }>;

/**
 * A film's sounds are filed as their jobs land (issue 3409), in the order they were asked for, so
 * an ambience's second loop names its first as a drama's does. A loop still being made holds the
 * ones after it until it ends; one that failed, or whose job is gone, leaves the other unpaired.
 * Each is filed once: a job already filed is found by its id, and its landed file is gone.
 */
async function fileQuotedSounds(store: WorldStore, productionId: string, request: SoundOperation, inputs: readonly EnqueueInput[],
  jobs: readonly Job[], mediaProbe: MediaProbe | null): Promise<void> {
  let first: string | undefined;
  for (const [index, input] of inputs.entries()) {
    const job = jobs.find(candidate => candidate.worldId === store.worldId && candidate.idempotencyKey === input.idempotencyKey);
    if (job && !["succeeded", "failed", "cancelled"].includes(job.status)) return;
    if (job?.status !== "succeeded" || job.landedFiles?.[0] === undefined) continue;
    let artifact = filedSound(store.getBundle(), job.id);
    const landed = join(store.dir, fromPortable(job.landedFiles[0]));
    if (!artifact && await access(toExtendedLength(landed)).then(() => true, () => false)) {
      const durationSec = Number(input.params.durationSec);
      // What was priced and approved is what is filed: the sealed quote's request, not today's catalogue.
      artifact = await fileSound(store, productionId,
        { cue: request.cue, heard: request.heard, prompt: request.prompt, name: soundName(request.name, durationSec, inputs.length) },
        { model: input.model, durationSec, loop: input.params.loop === true, estimatedMicroUsd: input.estimatedMicroUsd }, job,
        { ...(index > 0 && first !== undefined ? { pair: first } : {}), mediaProbe });
    }
    if (index === 0) first = artifact?.id;
  }
}

export function productionAudioGenerationSource(store: WorldStore, ports: {
  manifest: ModelManifest | null;
  settings(): Promise<AppSettings | null>;
  providers(): readonly ProviderStatus[];
  jobs(): readonly import("@arke-studio/contracts").Job[];
  reader(model: ManifestModel, voiceId: string): Promise<void>;
  narrator(productionId: string): Promise<TableReadNarrator | null>;
  freeze(input: EnqueueInput): EnqueueInput;
  tools: AudioMediaTools | null;
  confirmUploads(inputs: readonly EnqueueInput[], actionId: string): Promise<void>;
  /** Measures a filed sound, so a cue can place it by its length at once. */
  mediaProbe?: MediaProbe | null;
  /** Draws a scene's picture for its dub (design turn 294, step 4). */
  ffmpeg?: FfmpegRunner | null;
}): GenerationQuoteSource {
  const deliveryPath = (id: string) => join(store.dir, ".history", "world", "prepared", `${id}.audio-delivery.json`);
  const readDelivery = async (id: string) => {
    const raw = await readFile(deliveryPath(id), "utf8").catch(error => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    });
    return raw === null ? null : VoiceSampleReviewSchema.parse(JSON.parse(raw));
  };
  return {
    compile: async (action, actionId, at) => {
      if (action.kind !== "production-audio-generation") throw new ConversationActionPreparationError("The production audio request is unavailable.");
      const production = store.getBundle().productions.find(p => p.meta.id === action.productionId);
      if (!production) throw new ConversationActionPreparationError("This production is no longer available.");
      const request = action.request;
      const settings = await ports.settings();
      const modelForVoice = (voice: NonNullable<import("@arke-studio/contracts").Sheet["voice"]>, named?: string) => {
        const id = voice.model ?? legacyVoiceModel(voice.provider, voice.voiceId, store.getBundle().clonedVoices);
        if (!id || (named !== undefined && named !== id)) throw new ConversationActionPreparationError("Choose the character's assigned speech model.");
        const model = ports.manifest?.models.find(m => m.id === id && m.provider === voice.provider && m.capability === "voice-tts");
        if (!model || settings?.models.disabled.includes(model.id)) throw new ConversationActionPreparationError("The assigned speech model is unavailable or disabled.");
        return model;
      };
      let inputs: EnqueueInput[] = [];
      let authority: unknown;
      let materialization: unknown;
      let purpose: string = request.operation;
      let output = "Unselected audio candidates; review and placement require separate decisions";
      let medium: ArkeGenerationBody["medium"] = "audio";
      let prompt = "";
      let options: NonNullable<ArkeGenerationBody["options"]> | undefined;
      let durationSec: number | undefined;
      const exclusions: string[] = [];
      const references: ArkeGenerationBody["references"] = [];
      if (request.operation === "voice-line") {
        const scene = production.scenes.find(s => orderedShots(s).some(shot => shot.id === request.shotId));
        const shot = scene && orderedShots(scene).find(s => s.id === request.shotId);
        const sheet = store.getBundle().sheets.find(s => s.id === shot?.audio?.speaker && !s.retired);
        if (!shot?.audio?.line || !sheet?.voice) throw new ConversationActionPreparationError("This shot needs a spoken line and a character with an assigned voice.");
        const model = modelForVoice(sheet.voice, request.modelId ?? production.meta.models?.["voice-tts"]);
        await ports.reader(model, sheet.voice.voiceId);
        const source = voiceSourceFor(store.getBundle().clonedVoices, model.provider, model.id, sheet.voice.voiceId);
        if (source.kind === "missing-clone") throw new ConversationActionPreparationError("The assigned cloned voice is unavailable.");
        inputs = [voiceLineRequest({ at, confirmedSpeechMicroUsd: Number.MAX_SAFE_INTEGER, worldId: store.worldId,
          productionId: action.productionId, shotId: shot.id, sheet, text: shot.audio.line, model,
          ...(request.delivery ? { delivery: request.delivery } : {}),
          ...(source.kind === "cloned" ? { voiceReference: true, language: source.voice.language } : {}) })];
        authority = { scene, sheet, model };
        references.push({ id: sheet.id, role: `Speaker: ${sheet.name}` });
        purpose = `Voice line: ${shot.title}`;
      } else if (request.operation === "performance") {
        const line = performanceTarget(store, { productionId: action.productionId, ...request });
        if (!line.sheet.voice) throw new ConversationActionPreparationError("Assign the speaking character a voice first.");
        const model = modelForVoice(line.sheet.voice);
        await ports.reader(model, line.sheet.voice.voiceId);
        const source = voiceSourceFor(store.getBundle().clonedVoices, model.provider, model.id, line.sheet.voice.voiceId);
        if (source.kind === "missing-clone") throw new ConversationActionPreparationError("The assigned cloned voice is unavailable.");
        const quote = compilePerformanceGeneration(store, model, { kind: "prepare-performance-generation", requestId: actionId.slice(4),
          worldId: store.worldId, productionId: action.productionId, sceneId: request.sceneId, shotId: request.shotId,
          ...(request.blockId ? { blockId: request.blockId } : {}), expectedSceneVersion: line.target.sceneVersion,
          expectedVoiceId: line.sheet.voice.voiceId, modelId: model.id,
          cadencePlan: { schemaVersion: 1, sourceTextHash: audioHash(Buffer.from(normalizeSpeechText(line.text))),
            speed: 1, cues: [], ...request.direction } }, { operationId: productionAudioOperationId(actionId), createdAt: at });
        // Fence the sealed conversation quote before it can retain the new plan or enqueue paid work.
        if (needsExpressiveDirection(quote.cadencePlan)) await store.ensureSchemaVersion(directionSchemaVersion(quote.cadencePlan), "voice-direction");
        inputs = [performanceGenerationJob(store, quote, actionId.slice(4), { voiceReference: source.kind === "cloned" })];
        authority = { quote, model };
        references.push({ id: line.sheet.id, role: `Speaker: ${line.sheet.name}` });
        materialization = quote;
        purpose = "Generate a performance";
      } else if (request.operation === "table-read") {
        if (!ports.manifest) throw new ConversationActionPreparationError("The voice catalogue is unavailable.");
        const planned = await planTableRead(store, action.productionId, request.sceneId, ports.manifest, ports.jobs(), ports.providers(),
          async (model, voiceId) => { try { if (settings?.models.disabled.includes(model.id)) return "The assigned speech model is disabled."; await ports.reader(model, voiceId); return null; } catch (error) { return error instanceof Error ? error.message : "This reader is unavailable."; } }, await ports.narrator(action.productionId));
        inputs = planned.queued;
        if (!inputs.length) {
          const unavailable = planned.plan.items.filter(item => item.route === "unavailable" || item.route === "generating");
          throw new ConversationActionPreparationError(unavailable.length ? `This table read has no available new preparation: ${unavailable.map(item => `${item.lineId}: ${item.reason ?? item.route}`).join("; ")}`
            : "This table read has no new lines to prepare. Existing audio is already available in Rehearsal.");
        }
        exclusions.push(...planned.plan.items.filter(item => item.route === "unavailable" || item.route === "generating").map(item => `${item.lineId}: ${item.reason ?? item.route}`));
        authority = planned.plan;
        purpose = "Prepare the scene table read";
        output = "Derived rehearsal audio; performance selections remain unchanged";
      } else if (request.operation === "voice-sample") {
        const model = ports.manifest?.models.find(m => m.id === request.modelId && m.capability === "video");
        if (!model || settings?.models.disabled.includes(model.id)) throw new ConversationActionPreparationError("The speaking video model is unavailable or disabled.");
        const runtime = ports.providers().find(provider => provider.id === model.provider);
        if (!runtime?.configured || runtime.fault !== null || runtime.validation !== "valid" || !runtime.probes.some(probe => probe.capability === "video" && probe.available)) throw new ConversationActionPreparationError("Validate the speaking-video provider in Settings before preparation.");
        const resolution = model.limits.resolutions?.[0] ?? "720p";
        inputs = [characterSpeakingRequest(store, model, { kind: "generate-character-voice-sample", worldId: store.worldId,
          requestId: actionId.slice(4), ...request, confirmedMicroUsd: estimateMicroUsd(model, { durationSec: request.durationSec, resolution }) })];
        inputs[0]!.productionId = action.productionId;
        authority = { model, sheet: store.getBundle().sheets.find(s => s.id === request.sheetId), kit: store.getBundle().referenceKits.find(k => k.sheetId === request.sheetId) };
        references.push({ id: request.sheetId, role: "Accepted character photo; sent to the speaking-video provider" });
        purpose = "Generate a character speaking sample";
        medium = "video";
        output = "Unassigned speaking video; sample preparation, audition and rights are separate human decisions";
      } else if (request.operation === "sound") {
        // A film's own sounds (issue 3409). A drama's are made on its cues, where the cue keeps the
        // sound it placed; a book or an album has no Cut to lay one in.
        const shape = productionShape(production.meta);
        if (shape.isAudioDrama) throw new ConversationActionPreparationError("An audio drama's sounds are made on its cues: Add a sound in its script.");
        if (!shape.hasScenes) throw new ConversationActionPreparationError(`${production.meta.title} has no Cut to lay a sound in.`);
        // An ambience is its two loops (SPEC-057 R-42): a length or a loop asked of one is a sound it never makes.
        if (request.cue === "ambience" && (request.durationSec != null || request.loop !== undefined)) {
          throw new ConversationActionPreparationError(`An ambience is two seamless loops of ${AMBIENCE_LOOPS.join(" s and ")} s; leave out durationSec and loop.`);
        }
        // The drama's planner refuses in plain Errors, each written for the person (a prompt past the
        // model's limit, a length it never makes); here they are this card's refusals.
        const requests = (() => {
          try { return planSound({ cue: request.cue, prompt: request.prompt, durationSec: request.durationSec ?? null, loop: request.loop }, ports.manifest?.models ?? []); }
          catch (error) { throw new ConversationActionPreparationError(error instanceof Error ? error.message : String(error)); }
        })();
        const model = requests[0]!.model;
        if (settings?.models.disabled.includes(model.id)) throw new ConversationActionPreparationError(`${model.displayName} is turned off in Settings.`);
        const runtime = ports.providers().find(provider => provider.id === model.provider);
        if (!runtime?.configured || runtime.fault !== null || runtime.validation !== "valid" || !runtime.probes.some(probe => probe.capability === "sound-effect" && probe.available)) {
          throw new ConversationActionPreparationError("Validate ElevenLabs in Settings before making a sound.");
        }
        // Landed under the card's own id rather than a fresh one, so checking the quote again at
        // approval compiles the very request it sealed.
        inputs = requests.map((made, index) => soundJob(store.worldId, action.productionId, request.prompt, made, {
          target: { kind: "production-sound", id: request.name },
          landing: { dir: `.staging/production-sound/${action.productionId}`, name: `${actionId.slice(4)}-${index}.mp3` },
        }));
        authority = { model };
        // Each request's seconds are on the card before anything is sent: a sound's in its line of
        // facts, an ambience's two loops in its title, and each with its price under Details.
        purpose = request.cue === "ambience" ? `Ambience: ${request.name} · two seamless loops, ${AMBIENCE_LOOPS.join(" s and ")} s`
          : `Sound: ${request.name}${request.loop ? " · seamless loop" : ""}`;
        prompt = request.prompt;
        output = "On the production's shelf; placing it is a separate card";
        if (request.cue === "sound") durationSec = requests[0]!.durationSec;
        options = [{ label: "Heard", value: request.heard }, ...requests.map((made, index) => ({
          label: request.cue === "ambience" ? `Loop ${index + 1}` : "Length",
          value: [`${made.durationSec} s${request.cue === "sound" && request.durationSec == null ? " (automatic)" : ""}`,
            ...(request.cue === "sound" && made.loop ? ["seamless loop"] : []), formatMicroUsd(made.estimatedMicroUsd)].join(" · "),
        }))];
      } else if (request.operation === "dub") {
        // A scene's dub (design turn 294, step 4; SPEC-036 R-53): its cut's picture, its people's voices and
        // a prompt made from its cues, all settled here, so the card says exactly what goes and what it costs.
        const model = ports.manifest?.models.find(m => m.capability === "scene-dub" && !settings?.models.disabled.includes(m.id));
        if (!model) throw new ConversationActionPreparationError("Seed Audio 1.5 dubbing is turned off in Settings or missing from this build.");
        const runtime = ports.providers().find(provider => provider.id === model.provider);
        if (!runtime?.configured || runtime.fault !== null || runtime.validation !== "valid" || !runtime.probes.some(probe => probe.capability === "scene-dub" && probe.available))
          throw new ConversationActionPreparationError("Validate FAL in Settings before dubbing a scene.");
        if (!ports.ffmpeg || !ports.mediaProbe) throw new ConversationActionPreparationError("The local media tools are unavailable, so the scene's picture cannot be drawn.");
        const scene = production.scenes.find(s => s.id === request.sceneId);
        if (!scene) throw new ConversationActionPreparationError("That scene is no longer in this production.");
        const quoted = await sceneDubQuote(store, { productionId: action.productionId, sceneId: scene.id, model, landingStem: actionId.slice(4),
          runner: ports.ffmpeg, probe: ports.mediaProbe, signal: store.closingSignal });
        if ("refusals" in quoted) throw new ConversationActionPreparationError(quoted.refusals.join(" "));
        inputs = quoted.inputs;
        const seconds = quoted.parts.reduce((sum, part) => sum + part.picture.durationSec, 0);
        const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
        const lines = quoted.parts.reduce((sum, part) => sum + part.lines, 0), untimed = quoted.parts.reduce((sum, part) => sum + part.untimed, 0);
        const effects = quoted.parts.reduce((sum, part) => sum + part.effects, 0);
        authority = { model, scene: { id: scene.id, version: scene.version }, pictures: quoted.parts.map(part => part.picture.hash) };
        quoted.voices.forEach(voice => references.push({ id: voice.sheetId, role: `Voice: ${voice.name}` }));
        purpose = `Dub scene ${scene.number}`;
        output = "The scene's sound, filed on the production's shelf; it is laid on the Cut as a later step";
        prompt = quoted.parts.length === 1 ? quoted.parts[0]!.prompt
          : quoted.parts.map((part, index) => `Part ${index + 1}, ${part.fromSec.toFixed(1)} to ${part.toSec.toFixed(1)} s\n${part.prompt}`).join("\n\n");
        durationSec = Math.round(seconds * 10) / 10;
        options = [
          { label: "Picture", value: `The cut · ${seconds.toFixed(1)} s${quoted.parts.length > 1 ? ` · ${quoted.parts.length} parts` : ""}` },
          { label: "Voices", value: quoted.voices.map(voice => voice.name).join(" · ") || "None" },
          { label: "Cues", value: [count(lines, "line"), count(effects, "effect"), ...(quoted.parts.some(part => part.room) ? ["room"] : [])].join(" · ") },
          { label: "Music", value: "None" },
          ...(untimed > 0 ? [{ label: "Untimed", value: `${count(untimed, "line")}, sent where the board draws them` }] : []),
          ...(quoted.parts.length > 1 ? quoted.parts.map((part, index) => ({ label: `Part ${index + 1}`,
            value: `${part.fromSec.toFixed(1)} to ${part.toSec.toFixed(1)} s · ${formatMicroUsd(inputs[index]!.estimatedMicroUsd)}` })) : []),
        ];
      } else {
        if (!ports.tools) throw new ConversationActionPreparationError("Local audio preparation is unavailable.");
        const resolved = await resolveAudioSource(store, request.source);
        const sheet = store.getBundle().sheets.find(s => s.id === request.sheetId && s.type === "character" && !s.retired);
        if (!sheet) throw new ConversationActionPreparationError("The sample's character is unavailable.");
        authority = { source: resolved.source, sheet, kit: store.getBundle().referenceKits.find(k => k.sheetId === sheet.id) ?? null };
        references.push({ id: request.sheetId, role: "Character sample source" });
        purpose = `Prepare ${sheet.name}'s voice sample`;
        prompt = "Convert the named source to a retained mono PCM sample and report audio quality.";
        output = "A prepared sample for human audition, quality acknowledgement and rights; no voice assignment";
      }
      inputs = inputs.map((input, index) => ports.freeze({ ...input, idempotencyKey: jobKey(actionId, index) }));
      const voice = await inspectBenchVoiceInputs(store, inputs);
      for (const consent of voice.consents) if (consent.token) inputs[consent.index]!.voiceUploadConfirmedFor = consent.token;
      prompt ||= inputs.map((input, index) => `${inputs.length > 1 ? `${index + 1}. ` : ""}${[input.params.prompt ?? input.params.text, input.params.instructions].filter(Boolean).join("\n")}`).join("\n\n");
      const body: ArkeGenerationBody = { family: "generation", medium, purpose, prompt, references: [...references, ...voice.references], exclusions,
        options: [{ label: "Production", value: action.productionId }, ...(options ?? inputs.map(input => ({ label: `Voice and route: ${input.target.id}`,
          value: JSON.stringify({ provider: input.provider, model: input.model, voice: input.params.voiceId ?? null,
            settings: input.params.voiceSettings ?? null, script: input.params.referenceScript ?? null,
            duration: input.params.durationSec ?? null, estimatedMicroUsd: input.estimatedMicroUsd }) })))],
        provider: [...new Set(inputs.map(input => input.provider))].join(", ") || "Local media tools",
        model: [...new Set(inputs.map(input => input.model))].join(", ") || "PCM preparation", quantity: Math.max(1, inputs.length), output, cost: "Pending quote",
        ...(durationSec !== undefined ? { durationSec } : {}),
        privacy: [...(inputs.length ? ["The shown text and referenced media go to the configured provider runtimes."] : ["Source preparation runs on this device."]), ...voice.privacy],
        cancellationSupported: inputs.length > 0 };
      return { inputs, body, authority: { source: authority, voicePins: voice.pins, voicePrivacy: voice.privacy }, materialization };
    },
    beforeDispatch: async (action, id, inputs, materialization) => {
      if (action.kind !== "production-audio-generation") throw new ConversationActionPreparationError("The production audio request is unavailable.");
      await store.ensureSchemaVersion(PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION, "production-chat-audio");
      await ports.confirmUploads(inputs, id);
      if (action.request.operation === "performance") await retainPerformanceGenerationQuote(store, PerformanceGenerationQuoteSchema.parse(materialization));
      if (action.request.operation === "prepare-voice-sample" && !await readDelivery(id)) {
        if (!ports.tools) throw new ConversationActionPreparationError("Local audio preparation is unavailable.");
        const review = await prepareCharacterSample(store, ports.tools, { kind: "prepare-character-voice-sample", worldId: store.worldId,
          requestId: id.slice(4), ...action.request }, { operationId: productionAudioOperationId(id) });
        await store.ownedWrite(() => atomicWriteFile(deliveryPath(id), JSON.stringify(review)));
      }
    },
    reconcile: async (card, action, inputs) => {
      if (action.kind !== "production-audio-generation") return undefined;
      if (action.request.operation === "dub") {
        // Each part is filed as its job lands, as a film's sound is; the shared fold then reports it.
        const sceneId = action.request.sceneId;
        const title = store.getBundle().productions.find(p => p.meta.id === action.productionId)?.scenes.find(s => s.id === sceneId)?.title ?? sceneId;
        try { await fileLandedDubs(store, action.productionId, title, inputs, ports.jobs(), ports.mediaProbe ?? null); }
        catch { return { status: "running", detail: "A dub that came back is not filed yet. It is filed when the world next opens." }; }
        return undefined;
      }
      if (action.request.operation === "sound") {
        // Nothing in the queue files a film's sound, so it is filed here as each job lands; the shared
        // fold then reports the card, each sound's result its artifact id, which a cue or a room places.
        // The fold reads the queue again after this, so a loop that ends while the one before it is
        // filed is filed now, from a fresh read, rather than left for the fold to find unfiled: a
        // kitchen's second loop was paid for, landed and never filed that way (issue 3425).
        try {
          for (let read = 0; read < 3; read++) {
            await fileQuotedSounds(store, action.productionId, action.request, inputs, ports.jobs(), ports.mediaProbe ?? null);
            const jobs = ports.jobs();
            if (!inputs.some(input => {
              const job = jobs.find(candidate => candidate.worldId === store.worldId && candidate.idempotencyKey === input.idempotencyKey);
              return job?.status === "succeeded" && job.landedFiles?.[0] !== undefined && !filedSound(store.getBundle(), job.id);
            })) break;
          }
        }
        // The landed file stays where it is, so nothing paid for is lost: the next check files it.
        catch { return { status: "running", detail: "A made sound is not filed yet. It is filed when the world next opens." }; }
        return undefined;
      }
      if (action.request.operation !== "prepare-voice-sample") return undefined;
      let review = await readDelivery(card.actionId);
      if (!review) {
        review = await resumeCharacterSample(store, action.request.sheetId, productionAudioOperationId(card.actionId)).catch(() => null);
        if (!review) return { status: "running", detail: "Local sample preparation needs reconciliation; it was not repeated." };
        await store.ownedWrite(() => atomicWriteFile(deliveryPath(card.actionId), JSON.stringify(review)));
      }
      return { status: "completed", receipt: { kind: "voice-sample-preparation", id: review.operationId,
        summary: "Sample prepared; audition, quality and rights remain human decisions." } };
    },
  };
}
