import { ToolGrants } from "./tools.js";
import { randomUUID } from "node:crypto";
import { compilePackRecipe, comfyUiRecipeIdentity, falImageModel, packRecipeModel } from "@arke-studio/providers";
import type { PackRecipeSource } from "@arke-studio/contracts";
import type { ManifestModel, ModelManifest } from "@arke-studio/contracts";
import { extensionSkillId, type ExtensionCatalogue, type ReviewedSkill, type WorldDependency } from "@arke-studio/contracts";
import { loadCraftSkill } from "../harness/skills.js";
import { ExtensionStore } from "./store.js";
import { serviceModel, type ImageServices } from "./image-services.js";
import { imageProviderModelId, type FrozenImageProvider } from "@arke-studio/contracts";

type Row = ExtensionCatalogue["packages"][number];

// SPEC-068 R-6. Bundled skills keep their short names. An installed skill always
// uses publisher.package/skill and can never satisfy a bundled receipt by name.
export class ExtensionRegistry {
  readonly toolGrants = new ToolGrants();
  services?: ImageServices;
  private installedServices = new Map<string, FrozenImageProvider>();

  serviceSource(model: string, revision?: string) {
    const source = this.installedServices.get(model);
    if (!source || (revision && !this.catalogue.packages.some(row =>
      row.id === source.packageId && "revision" in row && row.revision === revision))) return undefined;
    return structuredClone(source);
  }
  private catalogue: ExtensionCatalogue = { revision: randomUUID(), status: "unavailable", packages: [] };
  private readonly listeners = new Set<(value: ExtensionCatalogue) => void>();
  private scan = 0;
  private digests = new Map<string, string>();
  private models: ManifestModel[] = [];
  private recipes = new Map<string, PackRecipeSource>();

  recipeSource(id: string): PackRecipeSource | undefined {
    return structuredClone(this.recipes.get(id));
  }

  recipeFacts() {
    return Array.from(this.recipes.values(), source => {
      const recipe = compilePackRecipe(source);
      return { id: recipe.id, displayName: recipe.displayName, version: recipe.recipeVersion,
        identity: comfyUiRecipeIdentity(recipe), minEngineVersion: recipe.engine.minVersion,
        exercisedThroughVersion: recipe.engine.exercisedThroughVersion };
    });
  }

  withModels(manifest: ModelManifest): ModelManifest {
    if (!this.models.length) return manifest;
    return { ...manifest, models: [...manifest.models, ...this.models] };
  }

  constructor(readonly store: ExtensionStore, private readonly safeMode = false) {}

  snapshot(): ExtensionCatalogue {
    return structuredClone(this.catalogue);
  }

  subscribe(listener: (value: ExtensionCatalogue) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async refresh(): Promise<void> {
    const scan = ++this.scan;
    const packages: Row[] = [];
    const models: ManifestModel[] = [];
    const recipes = new Map<string, PackRecipeSource>();
    const installed = new Map<string, FrozenImageProvider>();
    const digests = new Map<string, string>();
    let status: ExtensionCatalogue["status"] = this.safeMode ? "safe-mode" : "ready";
    if (!this.safeMode) {
      try {
        for (const id of await this.store.ids()) {
          if (scan !== this.scan) return;
          try {
            const record = await this.store.get(id);
            if (!record) continue;
            const { manifest } = record.pack;
            const descriptors = manifest.contributes.models;
            const local = manifest.contributes.recipes;
            const services = await Promise.all((manifest.contributes.providers ?? []).map(async provider => {
              const source = { packageId: manifest.id, version: manifest.version, digest: record.pack.digest, provider };
              const model = imageProviderModelId(source);
              const status = await this.services?.status(source) ?? { configured: false, ready: false };
              return { source, row: { model, origin: provider.origin, name: provider.displayName, ...status } };
            }));
            if (record.enabled && local) {
              const sources = local.map(recipe => ({ packageId: manifest.id, recipe }));
              const compiled = sources.map(compilePackRecipe);
              compiled.forEach((recipe, index) => recipes.set(recipe.id, sources[index]!));
              models.push(...compiled.map(packRecipeModel));
            }
            if (record.enabled && descriptors) models.push(...descriptors.map(model => falImageModel({
              model, packageId: manifest.id, version: manifest.version, digest: record.pack.digest,
            })));
            digests.set(id, record.pack.digest);
            if (record.enabled) for (const { source, row } of services) {
              models.push(serviceModel(source, row.ready));
              installed.set(row.model, source);
            }
            packages.push({ id, revision: record.revision, name: manifest.name, version: manifest.version,
              ...(manifest.contributes.writing ? { writing: manifest.contributes.writing } : {}),
              ...(manifest.contributes.workflows ? { workflows: manifest.contributes.workflows } : {}),
              ...(manifest.contributes.sheets ? { sheets: manifest.contributes.sheets } : {}),
              ...(manifest.contributes.panels ? { panels: manifest.contributes.panels } : {}),
              ...(manifest.contributes.tools ? { tools: manifest.contributes.tools.map(({ id }) => ({ id })) } : {}),
              ...(manifest.contributes.formats ? { formats: manifest.contributes.formats } : {}),
              ...(manifest.contributes.reports ? { reports: manifest.contributes.reports.map(({ id, title, chapter }) =>
                ({ id, title, ...(chapter ? { chapter } : {}) })) } : {}),
              ...(services.length ? { services: services.map(service => service.row) } : {}),
              ...(manifest.contributes.starter ? { hasStarter: true as const } : {}),
              ...(manifest.contributes.effects ? { effects: manifest.contributes.effects } : {}),
              ...(descriptors || local ? { models: [
                ...(descriptors ?? []).map(model => model.displayName + " · unverified price"),
                ...(local ?? []).map(recipe => recipe.displayName + " · Local SDXL"),
              ] } : {}),
              previousVersion: record.previousVersion, enabled: record.enabled,
              skills: manifest.contributes.skills.map(skill => ({ id: extensionSkillId(manifest, skill), title: skill.title })) });
          } catch {
            packages.push({ id, problem: "unreadable" });
          }
        }
      } catch {
        status = "unavailable";
      }
    }
    if (scan !== this.scan) return;
    this.digests = digests;
    this.models = status === "ready" ? models : [];
    this.recipes = status === "ready" ? recipes : new Map();
    this.installedServices = status === "ready" ? installed : new Map();
    this.toolGrants.release();
    this.catalogue = { revision: randomUUID(), status, packages };
    for (const listener of this.listeners) listener(this.snapshot());
  }

  dependencyStatus(record: Pick<WorldDependency, "contribution" | "packageVersion" | "dataVersion"> & { digest: string }): WorldDependency["status"] {
    if (record.dataVersion !== 1) return "unsupported";
    const [id] = record.contribution.split("/");
    const row = this.catalogue.packages.find(entry => entry.id === id);
    if (this.catalogue.status === "safe-mode") return "disabled";
    if (!row || "problem" in row) return "missing";
    if (!row.enabled) return "disabled";
    if (row.version !== record.packageVersion || this.digests.get(row.id) !== record.digest) return "mismatched";
    if (row.sheets?.some(sheet => row.id + "/" + sheet.id === record.contribution)) return "available";
    return row.skills.some(skill => skill.id === record.contribution) ? "available" : "unsupported";
  }

  async enabledPack(id: string, revision: string) {
    const row = this.catalogue.packages.find(entry => entry.id === id);
    if (this.catalogue.status !== "ready" || !row || "problem" in row || !row.enabled ||
        row.revision !== revision) return null;
    const record = await this.store.get(id);
    if (!record?.enabled || record.revision !== revision || !this.catalogue.packages.includes(row) ||
        record.pack.digest !== this.digests.get(id)) return null;
    return record.pack;
  }

  async readFormat(id: string, revision: string, format: string) {
    const pack = await this.enabledPack(id, revision);
    const item = pack?.manifest.contributes.formats?.find(item => item.id === format);
    return pack && item ? { ...item, digest: pack.digest, version: pack.manifest.version } : null;
  }

  async readReport(id: string, revision: string, report: string) {
    const pack = await this.enabledPack(id, revision);
    const item = pack?.manifest.contributes.reports?.find(item => item.id === report);
    return pack && item ? { ...item, digest: pack.digest, version: pack.manifest.version } : null;
  }

  async readStarter(id: string, revision: string) {
    const row = this.catalogue.packages.find(entry => entry.id === id);
    if (!row || "problem" in row || !row.enabled || !row.hasStarter || row.revision !== revision) return null;
    const record = await this.store.get(id);
    if (!record?.enabled || record.revision !== revision || !this.catalogue.packages.includes(row)) return null;
    const { contributes } = record.pack.manifest;
    return contributes.starter ?? null;
  }

  async reviewedSkill({ id, revision, digest }: ReviewedSkill) {
    const read = await this.readSkill(id, revision);
    return read && "digest" in read && read.digest === digest ? read : null;
  }

  async readSkill(id: string, revision: string) {
    if (!id.includes("/")) return loadCraftSkill(id);
    if (revision !== this.catalogue.revision) return null;
    const [packageId] = id.split("/");
    const row = this.catalogue.packages.find(entry => entry.id === packageId);
    if (!row || "problem" in row || !row.enabled || !row.skills.some(skill => skill.id === id)) return null;
    const record = await this.store.get(row.id);
    if (revision !== this.catalogue.revision || !record?.enabled || record.revision !== row.revision) return null;
    const { manifest, bodies, digest } = record.pack;
    const skill = manifest.contributes.skills.find(candidate => extensionSkillId(manifest, candidate) === id);
    if (!skill) return null;
    return { skill: { ...skill, id }, body: bodies.get(skill.id)!, digest, packageVersion: manifest.version };
  }
}
