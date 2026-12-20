import { createHash } from "node:crypto";
import { CharacterAudioPlanSchema, characterAudioRoute, referenceAudioAsset } from "@arke-studio/contracts";
import { ProviderRequestRejectedError, type SubmitRequest } from "../types.js";

/**
 * The voice samples, checked against the plan the person reviewed before any is written out
 * (issue 3348), as fal's client checks its own: the same count, the labels in order, the same
 * bytes, inside the route's budget. Wan takes a sample's timbre for lines written in the prompt;
 * a recorded performance to play back is not what this route was proven on, so it is refused.
 */
export function wanVoices(provider: "higgsfield" | "martllm", request: SubmitRequest, taskMode: string, images: number): NonNullable<SubmitRequest["audioReferences"]> {
  const plan = request.params["audioReferences"] === undefined ? null : CharacterAudioPlanSchema.parse(request.params["audioReferences"]);
  const audio = request.audioReferences ?? [];
  if (plan?.problems.length || (plan?.disabled && (audio.length || plan.references.length)) || audio.length !== (plan?.references.length ?? 0)) {
    throw new ProviderRequestRejectedError(provider + ": incomplete audio reference plan");
  }
  if (plan === null || audio.length === 0) return [];
  const route = characterAudioRoute({ provider, id: request.model }, taskMode);
  if (!route || plan.route !== route.endpoint || images === 0 || images > route.maxImages || audio.length > route.maxFiles ||
      images + audio.length > route.maxCombinedReferences) {
    throw new ProviderRequestRejectedError(provider + ": unsupported audio reference route or budget");
  }
  if (!route.supportsPerformanceSync && plan.references.some((ref) => ref.intent === "performance-sync")) {
    throw new ProviderRequestRejectedError(provider + ": this route takes voice samples, not recorded performances");
  }
  const seconds = plan.references.reduce((sum, ref) => sum + (referenceAudioAsset(ref).provenance.outputTechnical.durationSec ?? Infinity), 0);
  if (seconds > route.maxTotalDurationSec) throw new ProviderRequestRejectedError(provider + ": audio duration exceeds route limit");
  for (const [index, clip] of audio.entries()) {
    const frozen = plan.references[index]!;
    if (!route.formats.includes(clip.contentType) || clip.data.byteLength > route.maxBytesPerFile || frozen.label !== `@Audio${index + 1}` ||
        `sha256:${createHash("sha256").update(clip.data).digest("hex")}` !== referenceAudioAsset(frozen).provenance.outputHash) {
      throw new ProviderRequestRejectedError(provider + ": audio bytes do not match the reviewed binding");
    }
  }
  return audio;
}
