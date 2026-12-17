import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { it } from "node:test";
import { AceMusicService } from "../../src/local-ai/ace-music.js";
import { LocalGpu } from "../../src/local-ai/gpu.js";
import type { SupervisorStatus } from "../../src/supervisor.js";
import { JobQueue, type JobQueueOptions } from "../../src/queue/dispatcher.js";
import { FakeProvider } from "../queue/fake-provider.js";
import { tempDir } from "../tmp.js";
import { until } from "../wait.js";

class FakeWorker extends EventEmitter {
  status: SupervisorStatus = "stopped";
  starts = 0;
  stops = 0;
  refuseStop = false;
  warmup: Promise<void> = Promise.resolve();
  cleanup: Promise<void> = Promise.resolve();
  async start() {
    this.starts++;
    this.status = "starting";
    await this.warmup;
    if (this.status === "starting") this.status = "healthy";
  }
  quiesce() { this.status = "stopped"; this.emit("quiesce"); }
  async stopAndConfirm() {
    this.stops++;
    await this.cleanup;
    if (this.refuseStop) throw new Error("still alive");
    this.status = "stopped";
  }
}

function harness({ free = true, idleMs = 60_000 } = {}) {
  const worker = new FakeWorker();
  const saved: Array<string | null> = [];
  let removed = 0;
  const service = new AceMusicService({
    idleMs, load: async () => "local", verify: async root => { assert.equal(root, "local"); },
    save: async root => { saved.push(root); }, select: async () => "local",
    create: () => ({ worker, unregister: () => { removed++; } }), portFree: async () => free,
  });
  const gpu = new LocalGpu(async engine => { if (engine === "ACE Music") await service.stop(); }, ["ACE Music", "ComfyUI"]);
  const take = (controller = new AbortController()) => service.acquire(gpu, 23765, controller.signal, () => {});
  const other = () => gpu.acquire("ComfyUI", new AbortController().signal);
  return { worker, service, saved, removed: () => removed, take, other };
}

it("starts on the first request, reuses the worker for adjacent takes and confirms idle exit", async () => {
  const h = harness({ idleMs: 5 });
  await h.service.initialize();
  assert.equal(h.worker.starts, 0);
  const release = await h.take();
  assert.equal(h.service.status().state, "ready");
  await assert.rejects(h.service.configure("disconnect"), /Finish or cancel/);
  release();
  const last = await h.take();
  release(); // a duplicate release from the old take cannot end the next one
  assert.equal(h.worker.starts, 1);
  assert.equal(h.worker.stops, 0);
  last();
  await until(() => h.service.status().state === "idle", "automatic ACE shutdown");
  assert.equal(h.worker.stops, 1);
  assert.equal(h.removed(), 1);
  await h.service.dispose();
  assert.equal(h.worker.stops, 1);
});

it("confirms native exit before admitting a different GPU engine, even during the warm grace period", async () => {
  const h = harness();
  await h.service.initialize();
  const release = await h.take();
  let finish!: () => void;
  h.worker.cleanup = new Promise<void>(resolve => { finish = resolve; });
  let admitted = false;
  const pending = h.other().then(end => { admitted = true; end(); });
  release();
  await until(() => h.worker.stops === 1, "stop on handover");
  assert.equal(admitted, false);
  assert.equal(h.service.status().state, "stopping");
  const shutdown = h.service.dispose();
  finish();
  await Promise.all([pending, shutdown]);
  assert.equal(h.worker.stops, 1);
  assert.ok(admitted);
});

it("blocks GPU handover until failed cleanup is retried against the same worker", async () => {
  const h = harness();
  await h.service.initialize();
  (await h.take())();
  h.worker.refuseStop = true;
  await assert.rejects(h.other(), /not confirmed GPU release/);
  assert.equal(h.service.status().state, "failed");
  assert.equal(h.removed(), 0);
  h.worker.refuseStop = false;
  await h.service.configure("release");
  assert.equal(h.removed(), 1);
  (await h.other())();
  assert.equal(h.worker.stops, 2);
});

it("never takes ownership of an existing service or an explicitly disconnected installation", async () => {
  for (const free of [false, true]) {
    const h = harness({ free });
    await h.service.initialize();
    if (free) {
      await h.service.configure("disconnect");
      assert.deepEqual(h.saved, [null]);
    }
    const release = await h.take();
    assert.equal(h.service.status().state, "external");
    release();
    await h.service.dispose();
    assert.equal(h.worker.starts, 0);
    assert.equal(h.worker.stops, 0);
  }
});

it("cancellation or exit during warmup stops only the owned child and returns the GPU", async () => {
  for (const quit of [false, true]) {
    const h = harness();
    await h.service.initialize();
    h.worker.warmup = new Promise<void>(resolve => h.worker.once("quiesce", resolve));
    const controller = new AbortController();
    const starting = h.take(controller);
    await until(() => h.worker.starts === 1, "warmup");
    if (quit) h.service.beginShutdown(); else controller.abort();
    await assert.rejects(starting, { name: "AbortError" });
    (await h.other())();
    assert.equal(h.worker.stops, 1);
    assert.equal(h.removed(), 1);
    await h.service.dispose();
  }
});

it("reports a worker crash to its own pending poll and never restarts an accepted request", async () => {
  const h = harness();
  await h.service.initialize();
  const release = await h.take();
  h.worker.status = "failed";
  h.worker.emit("status");
  assert.equal(h.service.failed(23765), true);
  assert.equal(h.service.failed(23766), false);
  release();
  await h.service.dispose();
  assert.equal(h.worker.starts, 1);
});

it("holds an accepted session on a recovery launch failure, then resumes polling without a second submission", async () => {
  const dir = await tempDir("arke-ace-recovery-");
  const client = new FakeProvider();
  let blocked = false, stopped = false, starts = 0;
  client.poll = async () => ({ state: stopped ? "cancelled" : "running" });
  const options: JobQueueOptions = {
    journalPath: join(dir, "jobs.jsonl"), clients: { acemusic: client }, getKey: async () => "", emit: () => {},
    landInWorld: async () => false,
    ledger: { readJobIds: async () => new Set(), has: async () => false, append: async () => {} },
    acquireLocalGpu: async () => {
      starts++;
      if (blocked) throw new Error("Model could not warm up");
      return () => {};
    },
    pollIntervalMs: 1, baseIntervalMs: 1,
  };
  let queue = new JobQueue(options);
  const close = async () => { await queue.dispose(); await queue.waitForIdle(); await queue.drain(); };
  try {
    await queue.start();
    const job = await queue.enqueue({
      worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", target: { kind: "bench-take", id: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC" },
      capability: "music", provider: "acemusic", model: "ace-music-v1-flash", params: { port: 23765 }, estimatedMicroUsd: 0,
    });
    await until(() => queue.listJobs()[0]?.status === "running", "accepted job");
    const remoteId = queue.listJobs()[0]?.providerJobId;
    assert.ok(remoteId);
    await close();
    blocked = true;
    queue = new JobQueue(options);
    await queue.start();
    await until(() => queue.queueStatus("acemusic").paused, "failed ACE recovery");
    await close();
    blocked = false;
    queue = new JobQueue(options);
    await queue.start();
    assert.equal(starts, 2, "no model launch while paused");
    stopped = true;
    queue.resume("acemusic");
    await until(() => queue.listJobs()[0]?.status === "cancelled", "original session status");
    assert.equal(queue.listJobs()[0]?.id, job.id);
    assert.equal(queue.listJobs()[0]?.providerJobId, remoteId);
    assert.equal(client.submitCount, 1);
  } finally { await close(); }
});
