import { comfyUiWeightsComponentId } from "@arke-studio/contracts";
import type { CatalogueEntry } from "../setup/catalogue.js";
import type { ComfyUiRecipe } from "@arke-studio/providers";

/**
 * Weights whose licence the repository has on record, by recipe (SPEC-067 R-30). Krea 2's is the
 * one THIRD-PARTY-NOTICES.md names. A recipe not listed here has no licence for a setup card to
 * print, so an agent's card does not install it; add one only with the upstream terms in hand.
 */
const WEIGHT_LICENCES: Readonly<Record<string, { name: string; source: string }>> = {
  "comfyui-krea2-image": { name: "Krea 2 Community License", source: "huggingface.co/Comfy-Org/Krea-2" },
  "comfyui-longcat-avatar": { name: "MIT (LongCat and Whisper) · Apache-2.0 (UMT5 and Wan VAE)", source: "huggingface.co/PedroMarinhoDev/LongCat-Video-Avatar-1.6-ComfyUI" },
};

/** Setup and verification use the same paths/digests. Unsupported builds offer no partial install. */
export function comfyUiWeightCatalogue(recipes: readonly ComfyUiRecipe[]): CatalogueEntry[] {
  return recipes.filter(recipe => recipe.requires.checkpoints.length > 0 && recipe.requires.unavailableReason === undefined)
    .map(recipe => ({
      id: comfyUiWeightsComponentId(recipe.id),
      displayName: `${recipe.displayName} · weights`,
      purpose: `Model files for ${recipe.displayName} — landed in the selected engine's mapped models folder`,
      sizeMb: recipe.requires.checkpoints.reduce((sum, file) => sum + file.sizeMb, 0),
      optional: true,
      requires: ["comfyui-runtime"],
      engine: "comfyui",
      ...(WEIGHT_LICENCES[recipe.id] ? { licence: WEIGHT_LICENCES[recipe.id]! } : {}),
      // Every managed recipe runs on the NVIDIA build; the floors are the recipe's own.
      needs: { gpu: "nvidia" as const, vramMb: recipe.hardware.minVramMb, ...(recipe.hardware.minMemMb ? { memMb: recipe.hardware.minMemMb } : {}) },
      spec: {
        kind: "files", dir: "", externalRoot: "comfyui-models",
        files: recipe.requires.checkpoints.map(file => ({ url: file.url, file: file.file, sizeMb: file.sizeMb, sha256: file.sha256 })),
      },
    }));
}
