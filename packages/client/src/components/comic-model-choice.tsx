import { credentialFaulted, modelEligible, modelForCapability, modelProviderInfo, type ClientState, type ModelChoices } from "@arke-studio/contracts";
import { eligibilityInputs } from "./dispatch-bar.js";
import { Select } from "./ui.js";

/** The quote prices what is routed; after its provider refused, that model can't run until someone fixes it. */
export function comicModelRefused(state: ClientState | null, modelId: string): boolean {
  const provider = state?.app.manifest?.models.find(model => model.id === modelId)?.provider;
  const status = state?.app.providers.find(entry => entry.id === provider);
  return status !== undefined && (credentialFaulted(status) || status.validation === "invalid");
}

/** Setup and Pages share the production's image choice; only lettering models are offered, unless the book draws no words (R-24). */
export function ComicModelChoice({ state, choices, disabled, onChange, wordless = false }: {
  state: ClientState | null; choices: ModelChoices | undefined; disabled: boolean; onChange: (model: string | null) => void; wordless?: boolean;
}) {
  const manifest = state?.app.manifest;
  const defaultModel = manifest ? modelForCapability(manifest, state?.app.routing.defaults, "image") : undefined;
  const eligibility = eligibilityInputs(state);
  const offered = (manifest?.models ?? []).filter(model => model.capability === "image" && model.upscale === undefined && (wordless || model.limits.lettering === true) && modelEligible(model, eligibility));
  const own = choices?.image;
  const held = manifest?.models.find(model => model.id === own);
  const usableDefault = defaultModel != null && offered.some(model => model.id === defaultModel.id);
  return <Select label="Picture model" value={own ?? ""} disabled={disabled} onChange={event => onChange(event.target.value || null)}>
    <option value="" disabled={!usableDefault}>{usableDefault ? `${defaultModel!.displayName} (default)` : wordless ? "Choose a model" : "Choose a model that letters"}</option>
    {own !== undefined && !offered.some(model => model.id === own) && <option value={own} disabled>{held?.displayName ?? own} · unavailable</option>}
    {offered.map(model => <option key={model.id} value={model.id}>{modelProviderInfo(model).displayName} · {model.displayName}</option>)}
  </Select>;
}
