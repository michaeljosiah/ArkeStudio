import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import { join } from "node:path";
import { it } from "node:test";
import { estimateMicroUsd, FrozenImageProviderSchema, imageProviderModelId, modelEligible, modelForCapability, type LedgerEntry, type ManifestModel } from "@arke-studio/contracts";
import { ImageJobsClient } from "@arke-studio/providers";
import { JobQueue } from "../../src/queue/dispatcher.js";
import { createStudioHost } from "../../src/application/studio-host.js";
import { devCipher } from "../../src/credentials/dev-cipher.js";
import { writeZip } from "../../src/productions/zip.js";
import { ProviderCallStore } from "../../src/providers/call-store.js";
import { JobJournal } from "../../src/queue/journal.js";
import { SecretRegistry } from "../../src/redact.js";
import { decodePng } from "../../src/references/png.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { tempDir } from "../tmp.js";
import { until } from "../wait.js";

const docs = new URL("../../../../docs/extensions/", import.meta.url);
const { mockImageService } = await import(new URL("mock-image-service.mjs", docs).href);
const sample = JSON.parse(await readFile(new URL("image-service/extension.json", docs), "utf8"));

for (const lost of [true, false]) it(lost ? "holds an inconclusive reply for the user" : "recovers polling after token replacement and cancels once", async () => {
  const root = await tempDir("arke-image-cancel-");
  const source = FrozenImageProviderSchema.parse({ packageId: sample.id, version: sample.version,
    digest: "2".repeat(64), provider: sample.contributes.providers[0] });
  let posts = 0, deletes = 0;
  let key = "original-token", resumed = false;
  const ledger: LedgerEntry[] = [];
  const client = new ImageJobsClient(source, {
    normalizePng: () => assert.fail("no result"),
    fetch: async (_url, init) => {
      if (init?.method === "POST") {
        posts++;
        if (lost) throw new Error("dropped");
        return Response.json({ id: "c".repeat(32) });
      }
      if (lost) return Response.json({}, { status: 404 });
      if (new Headers(init?.headers).get("Authorization") !== "Bearer replacement-token")
        return Response.json({ error: "original-token" }, { status: 401 });
      if (init?.method === "DELETE") { deletes++; return Response.json({ state: "cancelled" }); }
      resumed = true;
      return Response.json({ state: "running" });
    },
  });
  const queue = new JobQueue({ journalPath: join(root, "jobs.jsonl"), clients: {}, imageClient: () => client,
    imageService: () => source, getKey: async () => key, emit() {}, pollIntervalMs: 10, baseIntervalMs: 1,
    ledger: { readJobIds: async () => new Set(), has: async id => ledger.some(e => e.jobId === id),
      append: async entry => { ledger.push(entry); } }, landInWorld: async () => assert.fail("no image") });
  try {
    await queue.start();
    const job = await queue.enqueue({ provider: client.id, model: imageProviderModelId(source), worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC",
      capability: "image", estimatedMicroUsd: 15000, params: { prompt: "Sunrise" }, target: { kind: "bench-take", id: "page/sketch" } });
    await until(() => queue.listJobs()[0]?.status === (lost ? "needs-reconciliation" : "running"), "job status");
    if (lost) {
      assert.equal(ledger.length, 0);
    } else {
      await until(() => queue.queueStatus(client.id).paused, "expired token pauses polling");
      assert(!JSON.stringify(queue.listJobs()).includes(key));
      key = "replacement-token";
      queue.resume(client.id);
      await until(() => resumed, "polling resumed with the new token");
      await queue.cancel(job.id);
      assert.equal(queue.listJobs()[0]?.status, "cancelled");
      assert.equal(deletes, 1);
      assert.equal(ledger.length, 1);
    }
    assert.equal(posts, 1);
  } finally { queue.dispose(); }
});
const eligible = (model: ManifestModel) => modelEligible(model, { providers: [], recipes: [], disabled: [], comfyUiLocality: undefined });

it("checks scoped access, adopts a dropped reply and settles one image across uninstall and restart", { timeout: 90000 }, async t => {
  const root = await tempDir("arke-sunrise-");
  const mock: { server: Server; token: string; count(): { posts: number; jobs: number } } =
    mockImageService({ dropFirstReply: true, delayMs: 2400 });
  mock.server.listen(0, "127.0.0.1");
  await once(mock.server, "listening");
  t.after(() => { mock.server.close(); mock.server.closeAllConnections(); });
  const address = mock.server.address();
  assert(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  const cipher = devCipher();
  const calls = join(root, "calls.jsonl");
  async function start() {
    const provider = new FsWorldProvider(root);
    const secretRegistry = new SecretRegistry();
    const { coordinator, server } = createStudioHost({ appRoot: root, provider, adapter: null,
      manifest: { manifestVersion: 1, generated: "2026-12-01", models: [] }, cipher, secretRegistry,
      providerCalls: new ProviderCallStore(calls, secretRegistry), dispatchClients: {},
      storageHealth: null, systemResources: null, recoveryControl: null, recoveryHistory: null,
      changeLogPath: join(root, "log.jsonl"), appVersion: "test" });
    await server.start(0);
    return { coordinator, provider, stop: async () => { await server.stop(); await provider.close(); } };
  }
  let host = await start();
  try {
    const { coordinator, provider } = host;
    const { worldId } = await provider.createWorld({ name: "Service smoke" });
    await coordinator.openWorld(worldId);
    const registry = coordinator.extensions!;
    const file = join(root, "example.arke-extension");
    async function install(origin: string, version: string) {
      const data = structuredClone(sample);
      data.version = version;
      data.contributes.providers[0].origin = origin;
      await writeFile(file, await writeZip([{ name: "extension.json", data: Buffer.from(JSON.stringify(data)) }]));
      const preview = await registry.store.preview(file);
      await registry.store.install(file, preview.pack.digest, preview.revision);
      await registry.refresh();
      const row = registry.snapshot().packages[0]!;
      assert("revision" in row);
      return row;
    }
    const first = await install(origin, "1.0.0");
    const current = () => coordinator.getState().app.manifest!.models[0]!;
    assert(!eligible(current()));
    const model = current();
    assert.equal(modelForCapability(coordinator.getState().app.manifest!, {}, "image"), null);
    const source = registry.serviceSource(model.id, first.revision)!;
    assert.equal(source.provider.origin, origin);
    const quote = estimateMicroUsd(model, { images: 1 });
    assert.equal(quote, 15000);
    const request = { worldId, provider: model.provider, model: model.id, capability: "image" as const, estimatedMicroUsd: quote,
      target: { kind: "sunrise-test" }, params: { prompt: "Warm sunrise" }, landing: { dir: "media/sunrise" } };
    await assert.rejects(coordinator.enqueueJob(request), /Extensions/);
    assert(registry.services);
    await registry.services.configure(source, "connect", mock.token);
    await registry.refresh();
    assert(eligible(current()));
    await assert.rejects(coordinator.enqueueJob({ ...request, estimatedMicroUsd: 0 }), /price/);
    await assert.rejects(coordinator.enqueueJob({ ...request, provider: "fal" }));
    const job = await coordinator.enqueueJob(request);
    const find = () => host.coordinator.getState().app.jobs.find(row => row.id === job.id);
    await until(() => find()?.status === "running", "lookup by request key", 20000);
    const next = await install("https://images.example.invalid", "1.1.0");
    assert(!eligible(current()));
    assert(!next.services?.[0]?.configured);
    assert.equal(registry.serviceSource(model.id, first.revision), undefined);
    await assert.rejects(coordinator.enqueueJob(request));
    await registry.store.change(next.id, next.revision, "remove");
    await registry.refresh();
    assert.equal(coordinator.getState().app.manifest?.models.length, 0);
    assert(!JSON.stringify(coordinator.getState()).includes(mock.token));
    await host.stop();
    host = await start();
    await host.coordinator.openWorld(worldId);
    await until(() => find()?.status === "succeeded", "recovered image", 25000);
    const journal = join(root, "queue/jobs.jsonl");
    const latest = (await new JobJournal(journal).readFolded()).find(row => row.id === job.id)!;
    assert.deepEqual(latest.imageService, source);
    const png = await readFile(join(host.provider.openStore()!.dir, latest.landedFiles![0]!));
    assert.equal(decodePng(png).width, 256);
    const ledgerPath = join(root, "ledger.jsonl");
    const ledger = (await readFile(ledgerPath, "utf8")).trim().split("\n").map(line => JSON.parse(line) as LedgerEntry);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0]?.provider, model.provider);
    assert.equal(ledger[0]?.actualMicroUsd, quote);
    assert.equal(ledger[0]?.actualSource, "manifest-derived");
    assert.deepEqual(mock.count(), { posts: 1, jobs: 1 });
    const history = await readFile(calls, "utf8");
    assert.match(history, /lookup-by-key/);
    assert.match(history, /fetch-artifacts/);
    for (const path of [calls, ledgerPath, journal, join(root, "image-services.dat")])
      assert(!(await readFile(path, "utf8")).includes(mock.token));
  } finally { await host.stop(); }
});
