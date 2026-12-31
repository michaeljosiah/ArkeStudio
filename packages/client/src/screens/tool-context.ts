import type { Capability, ClientState } from "@arke-studio/contracts";
import { onboardingWritingReadiness, supportsVoiceUse } from "@arke-studio/contracts";
import { languageChoiceReason } from "../components/harness-models.js";
import { usableModels } from "../components/dispatch-bar.js";

export type ToolContext = "writing" | "portrait" | "graphic" | "voice" | "music";
export const CONTEXT_COPY: Record<ToolContext, { title: string; preparation: string; capability?: Capability }> = {
  writing: { title: "AI writing help is available", preparation: "Keep writing" },
  portrait: { title: "AI portrait tools are available", preparation: "Keep creating", capability: "image" },
  graphic: { title: "AI illustration tools are available", preparation: "Keep creating", capability: "image" },
  voice: { title: "AI voice tools are available", preparation: "Keep creating", capability: "voice-tts" },
  music: { title: "AI music tools are available", preparation: "Keep creating", capability: "music" },
};

/** Never equate installed engines or a credential with an available task recipe. */
export function contextualReady(state: ClientState | null, context: ToolContext): boolean {
  if (!state) return false;
  if (context === "writing") {
    const plan = state.app.onboarding?.plan;
    if (plan && onboardingWritingReadiness(state.app, plan).ready) return true;
    // Existing installations can have their own explicit world-builder model, independent of the first-run plan.
    const selected = state.app.agents.find(agent => agent.name === "world-builder")?.model;
    return !!selected && languageChoiceReason(state, selected, true) === undefined;
  }
  const capability = CONTEXT_COPY[context].capability!;
  return usableModels(state, capability).some(model => {
    if (context === "voice" && !supportsVoiceUse(model, "line")) return false;
    if (model.imageService) return model.imageService.ready === true;
    if (model.provider === "comfyui") return state.app.comfyui?.engine.state === "ready" &&
      state.app.comfyui.recipes.some(recipe => recipe.recipeId === model.id && recipe.state === "ready" && !recipe.untested);
    return state.app.providers.some(provider => provider.id === model.provider && provider.validation === "valid" && !provider.fault);
  });
}
