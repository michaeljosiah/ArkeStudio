import { imageProviderModelId, ManifestModelSchema, type FrozenImageProvider, type ImageProviderId,
  type Job, type ManifestModel } from "@arke-studio/contracts";
import { ImageJobsClient, imageProviderId, type ImageJobsHost } from "@arke-studio/providers";
import type { CredentialStore } from "../credentials/store.js";
import type { SecretRegistry } from "../redact.js";
import { decodePng, encodePng } from "../references/png.js";

export function serviceModel(source: FrozenImageProvider, ready: boolean): ManifestModel {
  const { provider } = source;
  return ManifestModelSchema.parse({
    id: imageProviderModelId(source), provider: imageProviderId(source), imageService: { ...source, ready },
    displayName: provider.displayName + " · " + source.packageId, capability: "image", unverified: true,
    accepts: { referenceImages: 0, startFrame: false, endFrame: false },
    limits: { providerSelectedSize: true, maxPromptChars: provider.limits.maxPromptChars },
    pricing: { kind: "perImage", microUsdPerImage: provider.pricing.microUsdPerImage },
  });
}

// SPEC-068 R-21. Only an explicit desktop action probes an installed service.
// Accepted jobs keep their own descriptor and can finish after removal.
export class ImageServices {
  private readonly checked = new Set<ImageProviderId>();

  constructor(private readonly credentials: CredentialStore<ImageProviderId>,
    private readonly secrets: SecretRegistry, private readonly capture: ImageJobsHost["capture"],
    private readonly resume: (id: ImageProviderId) => void) {}

  async status(source: FrozenImageProvider) {
    const id = imageProviderId(source);
    const configured = await this.credentials.has(id);
    return { configured, ready: configured && this.checked.has(id) };
  }

  markFault(id: ImageProviderId) {
    this.checked.delete(id);
  }

  private client(source: FrozenImageProvider) {
    return new ImageJobsClient(source, { fetch, capture: this.capture,
      normalizePng: data => encodePng(decodePng(data, 4096 * 4096)) });
  }

  async configure(source: FrozenImageProvider, action: "connect" | "check" | "forget", token?: string) {
    const id = imageProviderId(source);
    this.checked.delete(id);
    if (action === "forget") return this.credentials.clear(id);
    const key = action === "connect" ? token : await this.credentials.get(id);
    if (!key || !/^[\x21-\x7e]{8,4096}$/.test(key)) throw new Error("Invalid service credential.");
    this.secrets.register(key);
    await this.client(source).probe(key);
    if (action === "connect") await this.credentials.set(id, key);
    this.checked.add(id);
    this.resume(id);
  }

  clientFor(job: Job) {
    const source = job.imageService;
    if (!source || job.provider !== imageProviderId(source) || job.model !== imageProviderModelId(source) ||
        job.capability !== "image" || job.estimatedMicroUsd !== source.provider.pricing.microUsdPerImage) return undefined;
    return this.client(source);
  }

  async keyFor(job: Job) {
    return job.imageService && job.provider === imageProviderId(job.imageService)
      ? this.credentials.get(imageProviderId(job.imageService)) : null;
  }
}
