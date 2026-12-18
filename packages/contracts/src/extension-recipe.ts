import { z } from "zod";
import { contributionId, label } from "./extension-names.js";

// SPEC-068 R-17. A closed SDXL graph. Even a new input on a known class needs
// a reviewed profile. The browser receives only the ordinary model projection.
function recipeSchema() {
  const link = (id: string, slot: number) => z.tuple([z.literal(id), z.literal(slot)]);
  const node = <T extends z.ZodRawShape>(type: string, inputs: T) =>
    z.object({ class_type: z.literal(type), inputs: z.object(inputs).strict() }).strict();
  const checkpoint = "sd_xl_base_1.0.safetensors";
  return z.object({
    id: contributionId, displayName: label(80), profile: z.literal("sdxl-core-v1"),
    revision: z.number().int().positive().max(2147483647),
    engine: z.object({ minVersion: z.literal("0.3.45"), exercisedThroughVersion: z.literal("0.38.1") }).strict(),
    checkpoint: z.object({
      file: z.literal(checkpoint), sizeBytes: z.literal(6938078334),
      sha256: z.literal("31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b"),
    }).strict(),
    params: z.object({
      prompt: z.object({
        kind: z.literal("string"), required: z.literal(true), maxChars: z.number().int().min(1).max(2000),
        bind: z.tuple([z.tuple([z.literal("6"), z.literal("text")])]),
      }).strict(),
    }).strict(),
    graph: z.object({
      "3": node("KSampler", {
        seed: z.literal(0), steps: z.number().int().min(1).max(25), cfg: z.number().min(1).max(10),
        sampler_name: z.literal("euler"), scheduler: z.literal("normal"), denoise: z.literal(1),
        model: link("4", 0), positive: link("6", 0), negative: link("7", 0), latent_image: link("5", 0),
      }),
      "4": node("CheckpointLoaderSimple", { ckpt_name: z.literal(checkpoint) }),
      "5": node("EmptyLatentImage", { width: z.literal(1024), height: z.literal(1024), batch_size: z.literal(1) }),
      "6": node("CLIPTextEncode", { text: z.literal(""), clip: link("4", 1) }),
      "7": node("CLIPTextEncode", { text: z.string().max(500), clip: link("4", 1) }),
      "8": node("VAEDecode", { samples: link("3", 0), vae: link("4", 2) }),
      "9": node("SaveImage", { images: link("8", 0), filename_prefix: z.literal("arke") }),
    }).strict(),
    outputNode: z.literal("9"),
  }).strict();
}

export const PackRecipeSchema = /* @__PURE__ */ recipeSchema();
export type PackRecipe = z.infer<typeof PackRecipeSchema>;
export interface PackRecipeSource { packageId: string; recipe: PackRecipe }
export const isPackRecipe = (id: string) => id.startsWith("sdxl-core-v1:");
