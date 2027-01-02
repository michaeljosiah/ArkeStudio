import { useState } from "react";
import { useSearchParams } from "react-router";
import { useResolvedModel } from "../components/dispatch-bar.js";
import type { SizeTier, WorldBundle } from "@arke-studio/contracts";

/** Only a scene in this world can offer attachment or a way back to the film. */
export function useReferenceScene(world: WorldBundle | null) {
  const [params] = useSearchParams();
  const [scope, productionId, sceneId, extra] = (params.get("attach") ?? "").split(":");
  if (!world || scope !== "scene" || !productionId || !sceneId || extra !== undefined) return null;
  const production = world.productions.find(p => p.meta.id === productionId);
  const scene = production?.scenes.find(s => s.id === sceneId);
  if (!production || !scene) return null;
  const film = params.get("film") === "Animatic";
  return {
    productionId, sceneId, number: scene.number, modelId: production.meta.models?.image,
    search: film ? `?attach=scene:${productionId}:${sceneId}&film=Animatic` : "",
    animatic: film ? `/w/${world.meta.worldId}/p/${productionId}/scenes/${sceneId}?film=Animatic` : null,
  };
}

/** Seed only this request, including on a direct link while the world is still opening. */
export function useReferenceChoice(state: Parameters<typeof useResolvedModel>[0], modelId: string | undefined) {
  const [override, setChoice] = useState<{ modelId?: string; tier?: SizeTier }>({});
  const choice = override.modelId || !modelId ? override : { ...override, modelId };
  const { model, stranded } = useResolvedModel(state, "image", choice.modelId);
  // A missing model must never become a request without a model, priced on a different default.
  const unavailable = !!choice.modelId && (!model || !!stranded);
  return { choice, setChoice, model, unavailable };
}
