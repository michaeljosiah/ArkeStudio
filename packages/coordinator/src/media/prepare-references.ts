import { ReferenceMediaBindingsSchema } from "@arke-studio/contracts";
import type { Job, ManifestModel } from "@arke-studio/contracts";
import type { WorldStore } from "../world/store.js";
import { clearDubVoice } from "../productions/scene-dub.js";
import { readContainedAudioReferences, readContainedVideoReferences } from "../world/reference-files.js";
import type { DispatchVideoSource, DispatchVoiceReference } from "../queue/dispatcher.js";
import type { FfmpegRunner } from "../takes/export.js";
import { readContinuationSource } from "../productions/continuation.js";
import type { MediaProbe } from "./probe.js";
import { prepareReferenceVideo, checkSeedanceVideo, measureReferenceAudio, referenceHash } from "./reference-media.js";

/** Use the dispatch checks before journal admission too, so oversized media is a refusal,
 * not a durable failed job. Dispatch repeats them because files can change after enqueue. */
export async function validatePreparedReferences(store: WorldStore, job: Pick<Job, "params" | "productionId">, model: ManifestModel,
  tools: { probe?: MediaProbe; ffmpeg?: FfmpegRunner }) {
  const paths = job.params.videoReferences ?? [];
  if (!Array.isArray(paths) || !paths.every(path => typeof path === "string")) throw new Error("Invalid video reference paths.");
  const videos = await readContainedVideoReferences(store.dir, paths);
  const signal = AbortSignal.timeout(60_000);
  if (job.params.continuedFrom !== undefined) {
    if (!tools.probe?.info) throw new Error("Video references need the local media tools.");
    videos.unshift(await readContinuationSource(store, job, tools.ffmpeg ?? null, signal,
      Math.min(48 * 1024 * 1024, model.limits.maxReferenceVideoBytes ?? Infinity)));
  }
  await prepareReferences(store, job, model, videos, tools, signal);
}

export async function prepareReferences(store: WorldStore, job: Pick<Job, "params">, model: ManifestModel | undefined,
  videos: DispatchVideoSource[], tools: { ffmpeg?: FfmpegRunner; probe?: MediaProbe }, signal: AbortSignal) {
  const audio: Array<DispatchVoiceReference & { durationSec: number }> = [];
  // A separation's one recording (issue 3564) is read and checked as a scene's voice clips are.
  // A dub's picture and voices (design turn 294) are read and checked the same way.
  if (model && (model.limits.referenceSyntax === "seedance" || model.capability === "scene-audio" || model.capability === "sound-separation" || model.capability === "scene-dub")) {
    const bindings = ReferenceMediaBindingsSchema.parse(job.params.referenceMedia ?? []);
    const videoBindings = bindings.filter(ref => ref.kind === "video");
    const paths = Array.isArray(job.params.videoReferences) ? job.params.videoReferences : [];
    const predecessorCount = job.params.continuedFrom ? 1 : 0;
    if (job.params.referenceMedia !== undefined && (videoBindings.length + predecessorCount !== videos.length ||
        videoBindings.length !== paths.length || videoBindings.some((ref, index) => ref.file !== paths[index])))
      throw new Error("Video reference order changed.");
    const checked = [];
    for (const [index, video] of videos.entries()) {
      const binding = videoBindings[index - predecessorCount];
      if (binding && !referenceHash(video.data).replace(/^sha256:/, "").startsWith(binding.hash.replace(/^sha256:/, ""))) throw new Error("Reference media changed since review.");
      checked.push(await checkSeedanceVideo(video, model, tools.probe, signal));
      if (binding && Math.abs(checked[index]!.durationSec! - binding.durationSec) > 0.15) throw new Error("Video duration changed since review.");
    }
    const audioBindings = bindings.filter(ref => ref.kind === "audio");
    const clips = await readContainedAudioReferences(store.dir, audioBindings.map(ref => ref.file), model.accepts.referenceAudio ?? 0);
    for (const [index, clip] of clips.entries()) {
      const binding = audioBindings[index]!;
      if (!referenceHash(clip.data).replace(/^sha256:/, "").startsWith(binding.hash.replace(/^sha256:/, ""))) throw new Error("Reference media changed since review.");
      // A dub's voices are cleared again with the bytes that go, just before they are sent (codex on PR 3731).
      if (model.capability === "scene-dub") await clearDubVoice(store, binding.file, clip.data);
      const durationSec = await measureReferenceAudio(clip, tools.probe, signal, { min: model.limits.minReferenceAudioFileSec ?? 0,
        max: model.limits.maxReferenceAudioFileSec ?? model.limits.maxReferenceAudioSec ?? 0 });
      if (Math.abs(durationSec - binding.durationSec) > 0.15) throw new Error("Audio duration changed since review.");
      audio.push({ ...clip, durationSec });
    }
    const seconds = checked.reduce((sum, clip) => sum + clip.durationSec!, 0);
    const bytes = checked.reduce((sum, clip) => sum + clip.data.byteLength, 0);
    if (checked.length > (model.accepts.referenceVideos ?? 0) ||
        (checked.length > 0 && (seconds < (model.limits.minReferenceVideoSec ?? 0) || seconds > (model.limits.maxReferenceVideoSec ?? 0))) ||
        bytes > (model.limits.maxReferenceVideoBytes ?? Infinity))
      throw new Error("Video references exceed this Seedance route's combined duration, count or size limit.");
    return { videos: checked as DispatchVideoSource[], audio };
  }
  if (!model?.limits.durationFromAudio && model?.limits.referenceSyntax !== "minimax-h3") {
    if (job.params.referenceMedia !== undefined) throw new Error("This route cannot carry standalone audio references.");
    return { videos, audio };
  }
  const bindings = ReferenceMediaBindingsSchema.parse(job.params.referenceMedia ?? []);
  const videoBindings = bindings.filter(ref => ref.kind === "video"), audioBindings = bindings.filter(ref => ref.kind === "audio");
  if (model.limits.durationFromAudio && (videos.length || bindings.length !== 1 || audioBindings.length !== 1)) throw new Error("The avatar needs exactly one recording.");
  const paths = Array.isArray(job.params.videoReferences) ? job.params.videoReferences : [];
  if (job.params.referenceMedia !== undefined && (videoBindings.length !== paths.length || videoBindings.some((ref, index) => ref.file !== paths[index]))) throw new Error("Video reference order changed.");
  if (videos.length > 3 || audioBindings.length > 3) throw new Error("Too many multimedia references.");
  const check = (data: Uint8Array, hash: string) => {
    if (!referenceHash(data).replace(/^sha256:/, "").startsWith(hash.replace(/^sha256:/, ""))) throw new Error("Reference media changed since review.");
  };
  const preparedVideos: DispatchVideoSource[] = [];
  for (const [index, video] of videos.entries()) {
    const binding = videoBindings[index - (job.params.continuedFrom ? 1 : 0)];
    if (binding) check(video.data, binding.hash);
    const prepared = await prepareReferenceVideo(video, tools, signal);
    if (binding && Math.abs(prepared.durationSec! - binding.durationSec) > 0.15) throw new Error("Video duration changed since review.");
    preparedVideos.push({ ...prepared, contentType: "video/mp4" });
  }
  const clips = await readContainedAudioReferences(store.dir, audioBindings.map(ref => ref.file));
  for (const [index, clip] of clips.entries()) {
    check(clip.data, audioBindings[index]!.hash);
    const durationSec = await measureReferenceAudio(clip, tools.probe, signal, model.limits.durationFromAudio ? { min: 0, max: Infinity } : undefined);
    if (Math.abs(durationSec - audioBindings[index]!.durationSec) > 0.15) throw new Error("Audio duration changed since review.");
    audio.push({ ...clip, durationSec });
  }
  return { videos: preparedVideos, audio };
}
