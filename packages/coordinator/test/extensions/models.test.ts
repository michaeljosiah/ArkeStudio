import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { estimateMicroUsd, ExtensionManifestSchema, modelForCapability, readExtensionManifest,
  type LedgerEntry, type ModelManifest } from "@arke-studio/contracts";
import { FalClient } from "@arke-studio/providers";
import { createStudioHost } from "../../src/application/studio-host.js";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { JobQueue, type EnqueueInput } from "../../src/queue/dispatcher.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { WorldStore } from "../../src/world/store.js";
import { setProductionModel } from "../../src/productions/ops.js";
import { makeTempWorld } from "../world/helpers.js";
import { tempDir } from "../tmp.js";
import { until } from "../wait.js";

const data = await readFile(new URL("../../../../docs/extensions/ink/extension.json", import.meta.url));
const pack = readExtensionManifest(data);
const descriptor = pack.contributes.models![0]!;
const base: ModelManifest = { manifestVersion: 1, generated: "2026-12-01", models: [] };

it("refuses collisions, hidden routes, unsupported carriers, trust claims and invalid rates", () => {
  const valid = (...models: unknown[]) => ExtensionManifestSchema.safeParse({ ...pack, contributes: { models } }).success;
  assert.equal(valid(descriptor, descriptor), false);
  for (const vendorModel of ["https://outside.invalid/path", "../escape", "user/%2e", "/root", "a/b?other", "a/b#fragment", "a/b/requests"])
    assert.equal(valid({ ...descriptor, vendorModel }), false);
  for (const changes of [{ provider: "any" }, { profile: "fal-image-v2" }, { unverified: false }, { endpoint: "elsewhere" },
    { limits: { ...descriptor.limits, referenceVideos: 1 } }, { limits: { ...descriptor.limits, referenceImages: 1 } },
    { pricing: { kind: "unmetered" } }, { pricing: { ...descriptor.pricing, microUsdPerImage: 0 } },
    { pricing: { ...descriptor.pricing, asOf: "2026-02-30" } }]) assert.equal(valid({ ...descriptor, ...changes }), false);
});

async function install(root: string, registry: ExtensionRegistry) {
  const source = join(root, "ink.arke-extension");
  await writeFile(source, await writeZip([{ name: "extension.json", data }]));
  const preview = await registry.store.preview(source);
  await registry.store.install(source, preview.pack.digest, null);
  await registry.refresh();
  const row = registry.snapshot().packages[0]!;
  assert("revision" in row);
  return row;
}

it("refreshes Settings and never substitutes a different model for a missing pack", async () => {
  const root = await tempDir("arke-model-host-");
  const provider = new FsWorldProvider(root);
  const { coordinator, server } = createStudioHost({ appRoot: root, provider, adapter: null, manifest: base,
    storageHealth: null, systemResources: null, recoveryControl: null, recoveryHistory: null,
    changeLogPath: join(root, "log.jsonl"), appVersion: "test" });
  try {
    await server.start(0);
    const registry = coordinator.extensions!;
    const row = await install(root, registry);
    const manifest = coordinator.getState().app.manifest!;
    const model = manifest.models[0]!;
    assert.equal(model.unverified, true);
    assert.equal(model.providerModelId, "example/ink-v1");
    assert.equal(modelForCapability(manifest, {}, "image"), null);
    const choice = { image: model.id };
    assert.equal(modelForCapability(manifest, choice, "image")?.id, model.id);
    await registry.store.change(row.id, row.revision, "disable");
    await registry.refresh();
    assert.equal(coordinator.getState().app.manifest!.models.length, 0);
    const fallback = { ...model, id: "another", packModel: undefined };
    assert.equal(modelForCapability({ ...base, models: [fallback] }, choice, "image"), null);
    assert.equal(choice.image, model.id);
  } finally {
    await server.stop();
    await provider.close();
  }
});

it("retains world and production choices across removal, restart and exact reinstall", async () => {
  const dir = await makeTempWorld();
  const root = await tempDir("arke-model-choice-");
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const row = await install(root, registry);
  const id = registry.withModels(base).models[0]!.id;
  const world = await WorldStore.open(dir);
  try {
    await world.setWorldModel("image", id);
    await setProductionModel(world, world.getBundle().productions[0]!.meta.id, "image", id);
  } finally { await world.close(); }
  await registry.store.change(row.id, row.revision, "remove");
  await registry.refresh();
  const reopened = await WorldStore.open(dir);
  try {
    const { meta, productions } = reopened.getBundle();
    assert.equal(meta.models?.image, id);
    assert.equal(productions[0]!.meta.models?.image, id);
    assert.equal(modelForCapability(registry.withModels(base), meta.models, "image"), null);
    await install(root, registry);
    assert.equal(modelForCapability(registry.withModels(base), meta.models, "image")?.id, id);
  } finally { await reopened.close(); }
});

it("quotes four jobs, freezes the vendor route and rate, then reopens their history without the pack", async () => {
  const root = await tempDir("arke-model-jobs-");
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const row = await install(root, registry);
  const model = registry.withModels(base).models[0]!;
  const estimate = estimateMicroUsd(model, { images: 4 });
  assert.equal(estimate, 100000);
  const ledger: LedgerEntry[] = [];
  const requests: string[] = [];
  const fal = new FalClient(async (url, init) => {
    requests.push(url);
    assert.deepEqual(JSON.parse(String(init?.body)), { prompt: "Ink bridge", num_images: 1 });
    return Response.json({ request_id: "request-" + requests.length });
  });
  const create = () => new JobQueue({
    journalPath: join(root, "jobs.jsonl"), clients: { fal: {
      declarations: fal.declarations, submit: (key, request) => fal.submit(key, request),
      poll: async () => ({ state: "succeeded" }), fetchArtifacts: async () => [], cancel: async () => {},
    } },
    packModel: id => registry.withModels(base).models.find(candidate => candidate.id === id)?.packModel,
    getKey: async () => "test", emit: () => {}, baseIntervalMs: 1, pollIntervalMs: 1,
    ledger: { readJobIds: async () => new Set(ledger.map(entry => entry.jobId)), has: async id => ledger.some(entry => entry.jobId === id),
      append: async entry => { ledger.push(entry); } },
    landInWorld: async (_world, fn) => { await fn(root); return true; },
  });
  const input: EnqueueInput = { worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", target: { kind: "bench-take", id: "page/ink" },
    provider: "fal", capability: "image", model: model.id, estimatedMicroUsd: estimateMicroUsd(model, { images: 1 }),
    params: { prompt: "Ink bridge", output: { width: 512, height: 512 }, ignored: "never sent" } };
  const queue = create();
  await queue.start();
  try {
    await assert.rejects(queue.enqueue({ ...input, estimatedMicroUsd: 1 }), /price/);
    for (const change of [{ videoReferences: ["hidden"] }, { route: "different/model" }, { prompt: "x".repeat(1001) }])
      await assert.rejects(queue.enqueue({ ...input, params: { ...input.params, ...change } }), /prompt|route/);
    assert.equal(queue.listJobs().length, 0);
    for (let i = 0; i < 4; i++) await queue.enqueue(input);
    await registry.store.change(row.id, row.revision, "remove");
    await registry.refresh();
    await assert.rejects(queue.enqueue(input), /original pack/);
    await until(() => ledger.length === 4, "all four terminal entries", 30000);
    assert.deepEqual(requests, Array(4).fill("https://queue.fal.run/example/ink-v1"));
    assert.equal(ledger.reduce((sum, entry) => sum + (entry.actualMicroUsd ?? 0), 0), estimate);
    assert.ok(ledger.every(entry => entry.actualSource === "manifest-derived" && entry.model === model.id));
  } finally { queue.dispose(); }
  const reopened = create();
  try {
    await reopened.start();
    assert.equal(reopened.listJobs().length, 4);
    for (const job of reopened.listJobs()) {
      assert.deepEqual(job.packModel, model.packModel);
      assert.equal(job.estimatedMicroUsd, 25000);
    }
    assert.equal(requests.length, 4);
    assert.equal(ledger.length, 4);
  } finally { reopened.dispose(); }
});
