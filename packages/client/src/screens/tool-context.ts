import type { Capability, ClientState } from "@arke-studio/contracts";
import { findHarnessModel, inheritsWriterModel, onboardingWritingReadiness, supportsVoiceUse } from "@arke-studio/contracts";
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

/** Existing Settings routes are the honest path for capabilities not installed by first-run. */
export function contextualSettingsPath(context: ToolContext | undefined, aceAvailable = false): string {
  if (context === "portrait" || context === "graphic") return "/settings/models?half=local&kind=image";
  if (context === "voice") return "/settings/models?half=local&kind=voice-tts";
  if (context === "music") return aceAvailable ? "/settings/providers?provider=ace-music" : "/settings/models?half=local&kind=music";
  return "/settings/general";
}

/** Never equate installed engines or a credential with an available task recipe. */
export function contextualReady(state: ClientState | null, context: ToolContext): boolean {
  if (!state) return false;
  if (context === "writing") {
    const plan = state.app.onboarding?.plan;
    // World Chat uses the world-builder role. A stale explicit override must not be masked by
    // an earlier successful onboarding check for the story-writer role.
    const explicit = state.app.agents.find(agent => agent.name === "world-builder")?.model;
    const inherited = inheritsWriterModel("world-builder") ? state.app.agents.find(agent => agent.name === "story-writer")?.model : undefined;
    const selected = explicit ?? inherited;
    if (selected) {
      if (languageChoiceReason(state, selected, true) !== undefined) return false;
      const model = findHarnessModel(selected, state.app.harnessModels, state.app.manifest?.models);
      if (!model) return false;
      if (model.provider === "ollama" && state.app.ollama?.state !== "ready") return false;
      const account = state.app.vendorAuth.vendors.find(vendor => vendor.id === model.provider);
      if (account?.needsSignIn) return false;
      // A Settings choice supersedes onboarding history. Only require its recorded local check
      // when the historic plan actually names the effective model.
      if (plan?.writing === "local" && model.provider === "ollama" &&
        findHarnessModel(plan.modelId ?? "", state.app.harnessModels, state.app.manifest?.models) === model &&
        !onboardingWritingReadiness(state.app, plan).ready) return false;
      return true;
    }
    return !!plan && onboardingWritingReadiness(state.app, plan).ready;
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
