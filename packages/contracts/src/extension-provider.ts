import { z } from "zod";
import { FrozenPackModelSchema, PackModelSchema, textImagePrompt } from "./extension-model.js";
import { slug } from "./extension-names.js";

// One exact destination. Only a dedicated local development server can use HTTP.
function allowedOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.origin !== value) return false;
    if (url.protocol === "http:") return url.hostname === "127.0.0.1" && Number(url.port) >= 1024;
    return url.protocol === "https:" && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname);
  } catch { return false; }
}

export const ImageProviderSchema = PackModelSchema.pick({
  id: true, displayName: true, capability: true, limits: true, pricing: true,
}).extend({
  protocol: z.literal("image-jobs-v1"),
  authentication: z.literal("bearer"),
  origin: z.string().max(255).refine(allowedOrigin, "Use an HTTPS origin or http://127.0.0.1:PORT for development."),
}).strict();
export type ImageProvider = z.infer<typeof ImageProviderSchema>;

export const FrozenImageProviderSchema = FrozenPackModelSchema.omit({ model: true }).extend({
  provider: ImageProviderSchema,
}).strict();
export type FrozenImageProvider = z.infer<typeof FrozenImageProviderSchema>;

export type ImageProviderId = `image-jobs-v1:${string}`;
export const isImageProviderId = (id: string): id is ImageProviderId => id.startsWith("image-jobs-v1:");
const scoped = new RegExp("^image-jobs-v1:" + slug + "\\." + slug + "/" + slug + "@[a-f0-9]{64}$");
export const ImageProviderIdSchema = z.string().max(245).refine((v): v is ImageProviderId => scoped.test(v));

export function imageProviderModelId(source: FrozenImageProvider): string {
  return source.packageId + "/" + source.provider.id + "@" + source.digest;
}

export function imageProviderPrompt(source: FrozenImageProvider, request: {
  model: string; capability: string; params: Record<string, unknown>;
}): string {
  if (request.model !== imageProviderModelId(source) || request.capability !== "image")
    throw new Error("Review the installed image provider again.");
  return textImagePrompt(request.params, source.provider.limits.maxPromptChars);
}
