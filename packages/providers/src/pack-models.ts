import { ManifestModelSchema, packModelId, type FrozenPackModel, type ManifestModel } from "@arke-studio/contracts";

// Only the host declares capabilities, field mapping, trust and delivery policy.
export function falImageModel(source: FrozenPackModel): ManifestModel {
  const { model } = source;
  return ManifestModelSchema.parse({
    id: packModelId(source), providerModelId: model.vendorModel, packModel: source,
    provider: model.provider, capability: model.capability, unverified: true,
    displayName: model.displayName + " · " + source.packageId,
    accepts: { referenceImages: 0, startFrame: false, endFrame: false },
    limits: { providerSelectedSize: true, maxPromptChars: model.limits.maxPromptChars },
    pricing: { kind: "perImage", microUsdPerImage: model.pricing.microUsdPerImage },
    dispatchEndpoints: { text: model.vendorModel, version: model.profile },
  });
}
