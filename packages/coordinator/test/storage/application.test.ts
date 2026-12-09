import assert from "node:assert/strict";
import { it } from "node:test";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import WebSocket from "ws";
import { FrameSchema, type Frame } from "@arke-studio/contracts";
import { createStudioCoordinator } from "../../src/application/studio-host.js";
import { AppStorageService } from "../../src/storage/service.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";
import { until } from "../wait.js";

it("projects startup/world/wake readings into authenticated reconnect snapshots without a model", async () => {
  const { root } = await makeTempRoot(), provider = new FsWorldProvider(root);
  let now = 600_000, stopped = false;
  const storageHealth = new AppStorageService({ appRoot: root, now: () => now, native: {
    setRoots: () => {}, stop: async () => { stopped = true; },
    probe: async (rootId, _signal, after) => {
      if (after !== undefined) now = Math.max(now, after + 1);
      return { state: "measured", source: "host-provided", limitations: [], capacity: {
        volumeId: "volume-a", mappingRevision: rootId, measuredAt: now, availableBytes: 20 * 1024 ** 3, totalBytes: 500 * 1024 ** 3,
      } };
    },
  } });
  const log = join(root, "logs", "coordinator.jsonl");
  const coordinator = createStudioCoordinator({ provider, adapter: null, appRoot: root, storageHealth, changeLogPath: log, appVersion: "storage-test" });
  let client: WebSocket | null = null;
  try {
    const session = await coordinator.start(0);
    await until(() => coordinator.getState().app.storageHealth?.roots[0]?.state === "measured", "startup storage reading");
    await coordinator.openWorld(WORLD_ID);
    await until(() => coordinator.getState().app.storageHealth?.roots.length === 2, "active world destination");
    assert(!JSON.stringify(coordinator.getState().app.storageHealth).includes(root));
    now += 1_000; await coordinator.wakeStorage();
    await until(() => coordinator.getState().app.storageHealth?.roots.every(value => value.state === "measured") === true, "wake refresh");
    const rootId = storageHealth.snapshot().roots[0]!.rootId;
    assert.equal((await storageHealth.reservations.reserve({ id: "private-request", owner: { kind: "export", id: "private-export" },
      demands: [{ rootId, remainingBytes: 24 * 1024 ** 3 }] })).status, "held");
    await until(() => coordinator.getState().app.storageHealth?.spaceChecks?.length === 1, "known storage shortfall");
    client = new WebSocket(`ws://127.0.0.1:${session.port}`);
    const frames: Frame[] = []; client.on("message", raw => frames.push(FrameSchema.parse(JSON.parse(raw.toString()))));
    await once(client, "open"); client.send(JSON.stringify({ kind: "hello", token: session.token, lastSeq: 0 }));
    await until(() => frames.some(frame => frame.kind === "snapshot"), "authenticated snapshot");
    const snapshot = frames.find(frame => frame.kind === "snapshot"); assert(snapshot?.kind === "snapshot");
    assert.equal(snapshot.state.app.storageHealth!.roots.length, 2);
    assert.equal(snapshot.state.app.storageHealth!.admission!.state, "available");
    assert.equal(snapshot.state.app.storageHealth!.spaceChecks![0]!.volumes[0]!.deficitBytes, 5 * 1024 ** 3);
    assert(!JSON.stringify(snapshot.state.app.storageHealth).includes("private-"));
  } finally {
    client?.close(); await coordinator.stop(); await provider.close();
  }
  assert(stopped); assert(!(await readFile(log, "utf8")).includes('"type":"storage.health"'), "replaceable readings are not journal authority");
});

it("the production factory enables scoped observation by default", { timeout: 60_000 }, async t => {
  const { root } = await makeTempRoot(), provider = new FsWorldProvider(root);
  const start = t.mock.method(AppStorageService.prototype, "start");
  const coordinator = createStudioCoordinator({ provider, adapter: null, appRoot: root, changeLogPath: join(root, "logs", "coordinator.jsonl"), appVersion: "storage-test" });
  try {
    await coordinator.start(0);
    // Storage startup opens its ledger before launching the native observer. Wait for the
    // factory's actual startup read even when the server becomes ready before it finishes.
    const startup = start.mock.calls[0]?.result;
    assert(startup, "the factory started storage observation");
    await startup;
    assert.equal(coordinator.getState().app.storageHealth!.roots.length, 1);
    const reading = coordinator.getState().app.storageHealth!.roots[0]!;
    if (process.platform === "win32") { assert.equal(reading.state, "measured", JSON.stringify(reading)); assert.equal(reading.source, "windows-volume-api"); }
    else if (process.platform === "linux") {
      assert.equal(reading.source, "linux-mountinfo");
      if (reading.state === "measured") { assert(reading.capacity); assert(reading.limitations.includes("quota-unavailable")); }
      else { assert.equal(reading.capacity, null); assert.deepEqual(reading.limitations, ["unsupported-filesystem"]); }
    } else { assert.equal(reading.state, "unsupported"); assert.equal(reading.capacity, null); }
  } finally { await coordinator.stop(); await provider.close(); }
});
