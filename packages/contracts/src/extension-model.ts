import { z } from "zod";
import { contributionId, ExtensionIdSchema, label, slug } from "./extension-names.js";
import { isPackRecipe } from "./extension-recipe.js";

// SPEC-068 R-15. One known payload, one result and one unit price per paid job.
export const PackModelSchema = z.object({
  id: contributionId,
  displayName: label(100),
  provider: z.literal("fal"),
  capability: z.literal("image"),
  profile: z.literal("fal-image-v1"),
  vendorModel: z.string().max(128).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use owner/model on fal."),
  limits: z.object({
    maxPromptChars: z.number().int().min(1).max(32000),
    referenceImages: z.literal(0),
  }).strict(),
  pricing: z.object({
    kind: z.literal("perImage"), microUsdPerImage: z.number().int().positive().max(1_000_000_000),
    source: label(100), asOf: z.string().date(),
  }).strict(),
}).strict();
export type PackModel = z.infer<typeof PackModelSchema>;

export const FrozenPackModelSchema = z.object({
  packageId: ExtensionIdSchema,
  version: z.string().min(1).max(80),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  model: PackModelSchema,
}).strict();
export type FrozenPackModel = z.infer<typeof FrozenPackModelSchema>;

export function packModelId(source: FrozenPackModel): string {
  return source.packageId + "/" + source.model.id + "@" + source.digest;
}

const qualified = new RegExp("^" + slug + "\\." + slug + "/" + slug + "@[a-f0-9]{64}$");
export function isPackModelId(id: string): boolean {
  return qualified.test(id) || isPackRecipe(id);
}
export const missingPackModel = "Enable or reinstall the original pack in Extensions.";

/** Map only fields implemented by fal-image-v1. Never forward arbitrary job params. */
export function packImagePayload(source: FrozenPackModel, request: {
  model: string; capability: string; params: Record<string, unknown>;
}) {
  if (request.model !== packModelId(source) || request.capability !== source.model.capability) throw new Error(missingPackModel);
  return { prompt: textImagePrompt(request.params, source.model.limits.maxPromptChars), num_images: 1 };
}

export function textImagePrompt(params: Record<string, unknown>, max: number): string {
  const { prompt, route, taskMode } = params;
  if (route !== undefined || (taskMode !== undefined && taskMode !== "generate")) throw new Error("This pack has one text-to-image route.");
  for (const field of ["references", "referenceMedia", "videoReferences", "audioReferences", "adapters", "startFrame", "continuedFrom"]) {
    const value = params[field];
    if (value !== undefined && !(Array.isArray(value) && !value.length)) throw new Error("This model takes only a text prompt.");
  }
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > max) throw new Error("Enter a prompt up to " + max + " characters.");
  return prompt;
}
