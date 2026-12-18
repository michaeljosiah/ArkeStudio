import type { JobEngineIdentity, PackRecipeSource, RecipeIdentity } from "@arke-studio/contracts";
import type { EnqueueInput } from "../queue/dispatcher.js";

/** Admit the same recipe, engine and quote the user reviewed. Recheck the live engine again at submission. */
export function recipeRefusal(input: EnqueueInput, source: PackRecipeSource | undefined,
  current: { recipe: RecipeIdentity; engine: JobEngineIdentity | null } | null, disabled: boolean): string | null {
  if (!source) return "Restore the original recipe in Extensions before submitting.";
  if (!current?.recipe.engineVersion || current.engine?.locality !== "local" || !input.recipe ||
      input.provider !== "comfyui" || input.model !== current.recipe.id ||
      current.recipe.id !== input.recipe.id || current.recipe.version !== input.recipe.version ||
      current.recipe.templateDigest !== input.recipe.templateDigest ||
      current.recipe.dependencyDigest !== input.recipe.dependencyDigest ||
      current.recipe.engineVersion !== input.recipe.engineVersion ||
      current.engine.instanceId !== input.engine?.instanceId || current.engine.processEpoch !== input.engine.processEpoch)
    return "The recipe or engine changed. Preview this request again.";
  if (disabled) return "Enable the local recipe in AI models.";
  if (input.capability !== "image" || input.estimatedMicroUsd !== 0) return "Review the local image quote again.";
  const limit = source.recipe.params.prompt.maxChars;
  const prompt = input.params.prompt;
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > limit) return "Enter a prompt up to " + limit + " characters.";
  for (const key of ["references", "referenceMedia", "videoReferences", "audioReferences", "startFrame", "continuedFrom", "adapters", "sampling", "recipeRoute"]) {
    const value = input.params[key];
    if (value !== undefined && !(Array.isArray(value) && value.length === 0)) return "This recipe accepts only a prompt and seed.";
  }
  return null;
}
