import { z } from "zod";
import type { ManifestModel } from "./manifest.js";
import { CharacterAudioPlanSchema, referenceAudioAsset } from "./audio-reference.js";

/** A reviewed media selection is durable; decoded or normalized bytes never are.
 * Existing artifact sidecars use a 16-digit SHA-256 prefix; newer files keep the full digest. */
export const ReferenceMediaBindingsSchema = z.array(z.object({
  kind: z.enum(["video", "audio"]), file: z.string().min(1),
  hash: z.string().regex(/^(sha256:)?(?:[a-f0-9]{16}|[a-f0-9]{64})$/), durationSec: z.number().positive(),
}).strict()).max(6);
export type ReferenceMediaBindings = z.infer<typeof ReferenceMediaBindingsSchema>;

/**
 * The seconds a separation is priced at (issue 3564): the whole seconds its recording starts, and
 * one more. Higgsfield's quote for Seed Audio's stem separation was 0.0264 credits a second of
 * input counted up to a whole second, then up to a hundredth of a credit (20.04 s asked 0.56, 60 s
 * 1.59, 600 s 15.86). The extra second covers a length its own reading of the MP3 rounds past ours.
 */
export function separationPricedSeconds(durationSec: number): number {
  return Math.ceil(durationSec) + 1;
}

/**
 * A separation's one recording (issue 3564): Seed Audio's own rules on Higgsfield are one audio
 * reference, no video, no voices and a prompt (`model get seed_audio_1_5`), and its length is the
 * row's to bound.
 */
function separationProblem(model: ManifestModel, params: Record<string, unknown>): string | null {
  const prompt = params.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || Array.from(prompt).length > (model.limits.maxPromptChars ?? Infinity))
    return `Separation needs a prompt of 1 to ${model.limits.maxPromptChars} characters.`;
  const media = ReferenceMediaBindingsSchema.safeParse(params.referenceMedia ?? []);
  if (!media.success) return "Invalid reviewed media references.";
  const images = Array.isArray(params.references) ? params.references.length : 0;
  const videos = Array.isArray(params.videoReferences) ? params.videoReferences.length : 0;
  if (images || videos || params.audioReferences !== undefined || params.continuedFrom !== undefined || params.taskMode !== undefined ||
      media.data.length !== 1 || media.data[0]!.kind !== "audio")
    return "Separation takes one recording and nothing else.";
  const seconds = media.data[0]!.durationSec;
  if (seconds < (model.limits.minReferenceAudioFileSec ?? 0) || seconds > (model.limits.maxReferenceAudioFileSec ?? Infinity))
    return `Separation takes a recording of up to ${model.limits.maxReferenceAudioFileSec} seconds.`;
  return null;
}

/**
 * A scene's dub (design turn 294, step 4): one video, the scene's cut picture rendered when the card
 * is approved, its people's voice clips and the prompt made from its cues. Seed Audio's video dubbing
 * takes a picture of 4 to 360 s and voice clips of 2 to 30 s, 180 s in all (fal's schema). Kept out of
 * `referenceInputProblem`, which the client's start-up script carries, since only the coordinator and
 * the FAL adapter ever hold a dub's job: each asks this directly.
 */
export function dubInputProblem(model: ManifestModel, params: Record<string, unknown>): string | null {
  const prompt = params.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || Array.from(prompt).length > (model.limits.maxPromptChars ?? Infinity))
    return `A dub needs a prompt of 1 to ${model.limits.maxPromptChars} characters.`;
  const media = ReferenceMediaBindingsSchema.safeParse(params.referenceMedia ?? []);
  if (!media.success) return "Invalid reviewed media references.";
  if (params.audioReferences !== undefined || params.references !== undefined || params.continuedFrom !== undefined)
    return "A dub takes the scene's picture and its people's voice clips, nothing else.";
  const [video, ...others] = media.data.filter(ref => ref.kind === "video");
  const paths = Array.isArray(params.videoReferences) ? params.videoReferences : [];
  if (video === undefined || others.length > 0 || paths.length !== 1 || paths[0] !== video.file) return "A dub takes the scene's picture as one video.";
  if (video.durationSec < (model.limits.minReferenceVideoSec ?? 0) || video.durationSec > (model.limits.maxReferenceVideoSec ?? Infinity))
    return `A dub's picture runs ${model.limits.minReferenceVideoSec} to ${model.limits.maxReferenceVideoSec} seconds.`;
  const audio = media.data.filter(ref => ref.kind === "audio").map(ref => ref.durationSec);
  if (audio.length > (model.accepts.referenceAudio ?? 0)) return `A dub takes at most ${model.accepts.referenceAudio} voice clips.`;
  if (audio.some(seconds => seconds < (model.limits.minReferenceAudioFileSec ?? 0) || seconds > (model.limits.maxReferenceAudioFileSec ?? Infinity)))
    return `A dub's voice clips each run ${model.limits.minReferenceAudioFileSec} to ${model.limits.maxReferenceAudioFileSec} seconds.`;
  if (audio.reduce((sum, seconds) => sum + seconds, 0) > (model.limits.maxReferenceAudioSec ?? Infinity))
    return `A dub's voice clips run ${model.limits.maxReferenceAudioSec} seconds in all.`;
  return null;
}

/** Bench review and queue admission budget all audio together before a job becomes durable. */
export function referenceInputProblem(model: ManifestModel, params: Record<string, unknown>): string | null {
  if (model.capability === "sound-separation") return separationProblem(model, params);
  const sceneAudio = model.capability === "scene-audio";
  if (!sceneAudio && !model.limits.durationFromAudio && model.limits.referenceSyntax !== "minimax-h3" && model.limits.referenceSyntax !== "seedance" && model.limits.referenceSyntax !== "wan3") return null;
  const media = ReferenceMediaBindingsSchema.safeParse(params.referenceMedia ?? []);
  const voices = CharacterAudioPlanSchema.safeParse(params.audioReferences ?? { version: 1, route: null, disabled: true, references: [], problems: [] });
  if (!media.success) return "Invalid reviewed media references.";
  if (params.audioReferences !== undefined && !voices.success) return "Invalid reviewed character audio.";
  const audio = media.data.filter(ref => ref.kind === "audio").map(ref => ref.durationSec);
  if (voices.success && !voices.data.disabled) audio.push(...voices.data.references.map(ref => referenceAudioAsset(ref).provenance.outputTechnical.durationSec ?? Infinity));
  const images = Array.isArray(params.references) ? params.references.length : 0;
  const videos = (Array.isArray(params.videoReferences) ? params.videoReferences.length : 0) + (params.continuedFrom ? 1 : 0);
  if (sceneAudio) {
    const prompt = params.prompt;
    if (typeof prompt !== "string" || !prompt.trim() || Array.from(prompt).length > (model.limits.maxPromptChars ?? Infinity))
      return `Scene audio needs a script of 1 to ${model.limits.maxPromptChars} characters.`;
    if (params.route !== undefined || (params.taskMode !== undefined && params.taskMode !== "generate"))
      return "Scene audio uses its text-to-audio route.";
    if (params.audioReferences !== undefined || videos || media.data.some(ref => ref.kind !== "audio"))
      return "Scene audio takes a script and optional image or voice reference files.";
    if ((params.references !== undefined && (!Array.isArray(params.references) || !params.references.every(path => typeof path === "string"))) ||
        images > model.accepts.referenceImages || (images && audio.length))
      return "Choose one reference image or voice clips for this scene.";
    if (audio.some(seconds => seconds < (model.limits.minReferenceAudioFileSec ?? 0) || seconds > (model.limits.maxReferenceAudioFileSec ?? Infinity)))
      return "A voice reference is outside this route's per-clip duration limits.";
  }
  if (model.limits.durationFromAudio) {
    if (params.taskMode !== undefined && params.taskMode !== "generate") return "Use the Reference lane for the avatar portrait.";
    if ((params.aspect !== undefined && params.aspect !== "16:9") || (params.resolution !== undefined && params.resolution !== "480p")) {
      return "The avatar uses the 480p landscape preset.";
    }
    if (images !== 1 || videos || media.data.length !== 1 || media.data[0]?.kind !== "audio" || audio.length !== 1 ||
        (voices.success && (voices.data.problems.length || voices.data.references.length))) {
      return "Attach one portrait and one WAV or MP3 recording to direct the avatar.";
    }
    if (params.sound === false || params.generate_audio === false) return "The avatar uses the attached recording as its soundtrack.";
    const recordingSec = media.data[0].durationSec;
    if (!Number.isFinite(recordingSec) || [params.duration, params.durationSec].some(value => value !== undefined && value !== recordingSec)) {
      return "The avatar takes its duration from the recording.";
    }
    return null;
  }
  if (model.limits.referenceSyntax === "seedance") {
    if (audio.some(duration => duration < (model.limits.minReferenceAudioFileSec ?? 0))) return "Audio reference is shorter than this route's per-file minimum.";
    if (audio.length && images + videos === 0) return "Seedance audio references need an image or video reference.";
    if (images + videos + audio.length > (model.limits.maxCombinedReferences ?? Infinity)) return "Too many combined references.";
    if (videos > (model.accepts.referenceVideos ?? 0)) return "Too many video references.";
    const duration = media.data.filter(ref => ref.kind === "video").reduce((sum, ref) => sum + ref.durationSec, 0);
    // The planner validates a carried predecessor; its bytes are resolved separately from
    // Bench bindings. Do not treat that absent binding as a zero-second clip here.
    if (videos && ((!params.continuedFrom && duration < (model.limits.minReferenceVideoSec ?? 0)) || duration > (model.limits.maxReferenceVideoSec ?? Infinity)))
      return "Video references exceed the route's combined duration limits.";
  }
  if (model.limits.referenceSyntax === "minimax-h3" && images + videos + audio.length === 0) return "H3 Reference Video needs at least one image, video or audio reference.";
  // Wan 3.0 and Happy Wan carry no clips from the Studio yet (issues 3348, 3537), and their voices
  // are heard only beside the pictures they belong to. Each is named for itself: one syntax serves
  // both rows.
  if (model.limits.referenceSyntax === "wan3") {
    if (model.provider === "martllm") {
      if (params.taskMode !== undefined && params.taskMode !== "generate") return "Happy Wan on MartLLM uses reference pictures.";
      if (images < 1 || images > model.accepts.referenceImages) return "Happy Wan on MartLLM needs 1 to 50 reference pictures.";
      if (videos || media.data.length) return "Happy Wan on MartLLM takes pictures and character voices only.";
    }
    if (videos > 0) return `${model.displayName} on Higgsfield takes no video references.`;
    if (audio.length && images === 0) return `${model.displayName} voice references need the speakers' pictures beside them.`;
    if (images + audio.length > (model.limits.maxCombinedReferences ?? Infinity)) return "Too many combined references.";
    if (audio.some(seconds => seconds < (model.limits.minReferenceAudioFileSec ?? 0) || seconds > (model.limits.maxReferenceAudioFileSec ?? Infinity)))
      return "A voice reference is outside this route's per-clip duration limits.";
  }
  if (audio.length > (model.accepts.referenceAudio ?? 0)) return "Standalone audio and character voices exceed the route's audio reference budget.";
  if (audio.reduce((sum, duration) => sum + duration, 0) > (model.limits.maxReferenceAudioSec ?? 0)) return "Standalone audio and character voices together exceed the route duration limit. Trim a reference before dispatch.";
  return null;
}
