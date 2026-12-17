import assert from "node:assert/strict";
import { it } from "node:test";
import { join } from "node:path";
import { Coordinator } from "../../src/coordinator.js";
import { ComfyUiEngineService } from "../../src/comfyui/engine.js";
import { JobQueue } from "../../src/queue/dispatcher.js";
import { JobJournal } from "../../src/queue/journal.js";
import { SubmissionStorageHeld } from "../../src/storage/job-artifacts.js";
import { AppStorageService } from "../../src/storage/service.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";
import { until } from "../wait.js";
import { FakeProvider } from "./fake-provider.js";

it("shutdown and restart preserve a submission-held job without waiting for capacity or buying it", { timeout: 120_000 }, async t => {
  const { root } = await makeTempRoot(), journalPath = join(root, "queue", "jobs.jsonl");
  const client = new FakeProvider();
  const seed = new JobQueue({ journalPath, clients: { comfyui: client }, getKey: async () => "", emit() {},
    ledger: { async readJobIds() { return new Set(); }, async has() { return false; }, async append() {} },
    artifactSpace: { async checkSubmission() { throw new SubmissionStorageHeld(); }, async reserve() { throw new Error("unsubmitted"); } },
    landInWorld: async () => false,
  });
  await seed.start();
  const job = await seed.enqueue({ worldId: WORLD_ID, provider: "comfyui", model: "comfyui-draft-image", capability: "image",
    target: { kind: "shot", id: "shot_one" }, params: {}, estimatedMicroUsd: 0, landing: { dir: "incoming" } });
  await seed.dispose(); await seed.waitForIdle(); await seed.drain();
  const before = await new JobJournal(journalPath).readHistory();

  for (let restart = 0; restart < 2; restart++) {
    const provider = new FsWorldProvider(root);
    await provider.loadWorld(WORLD_ID);
    const service = new ComfyUiEngineService({ appRoot: root, recipes: [],
      fetch: async () => { throw new Error("offline"); }, fileExists: async () => false,
      listDirectories: async () => [], hashFile: async () => null, writeTextFile: async () => {}, readNodeRef: async () => null,
      createSupervisor: () => { throw new Error("no worker may start"); }, registerSupervisorExitBackstop: () => () => {},
      createProcessEpoch: () => "test", homeDir: root,
    });
    // A ready external engine, with dispatch held before any provider request.
    service.baseUrl = () => "http://127.0.0.1:8188";
    service.waitUntilReady = async () => true;
    const owners: string[] = [];
    const storage = new AppStorageService({ appRoot: root, native: {
      setRoots() {}, async stop() {}, async probe(rootId) {
        return { state: "measured", source: "host-provided", limitations: [], capacity: {
          volumeId: "full-volume", mappingRevision: rootId, measuredAt: Date.now(), availableBytes: 0, totalBytes: 100 * 1024 ** 3,
        } };
      },
    } });
    const coordinator = new Coordinator({ provider, adapter: null, appRoot: root, appVersion: "test",
      dispatchClients: { comfyui: client }, comfyui: { service }, storageHealth: storage, changeLogPath: join(root, "changes.jsonl"),
      onShutdownWait: owner => owners.push(owner),
    });
    await coordinator.start(0);
    try {
      const lanes = coordinator["jobQueue"]!["lanes"];
      // The first timer may only release the provider's ordinary dispatch interval. Wait for
      // the job's actual storage retry before proving that Stop disarms that exact timer.
      await until(() => {
        const lane = lanes.get("comfyui"), eligibleAt = lane?.notBefore.get(job.id);
        return lane?.timer != null && eligibleAt !== undefined && lane.timerAt >= eligibleAt;
      }, "submission storage retry to be armed");
      const wait = coordinator.getState().app.jobs.find(row => row.id === job.id)?.storageWait;
      assert.equal(wait?.phase, "submission"); assert.equal(wait.reason, "space");
      const retry = lanes.get("comfyui")!.timer;
      const clear = t.mock.method(globalThis, "clearTimeout");
      try {
        await coordinator.stop();
        assert(clear.mock.calls.some(call => call.arguments[0] === retry), "shutdown clears the pending storage retry");
      } finally { clear.mock.restore(); }
      const after = await new JobJournal(journalPath).readHistory();
      assert.deepEqual(after, before, "shutdown writes no cancellation or submission for saved queued work");
      assert.equal(after.at(-1)?.status, "queued");
      assert.equal(after.at(-1)?.attempt, 0);
      assert.equal(client.submitCount, 0);
      assert(owners.includes("active jobs and queue journal"));
      assert.equal(owners.at(-1), "recovery control");
    } finally { await coordinator.stop(); await provider.close(); }
  }
});
