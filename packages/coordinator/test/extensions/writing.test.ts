import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { it, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import type { WritingCommand } from "@arke-studio/contracts";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { WritingBridge } from "../../src/extensions/writing.js";
import { pairWriter, pairingCode } from "../../src/harness/writing-wire.js";
import { writeZip } from "../../src/productions/zip.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempRoot } from "../world/helpers.js";

const ready = { type: "ready", protocol: "arke-writing", version: 1, roles: ["chapter-review"],
  model: "rule-based", features: ["stream", "cancel", "scoped-tools"], billing: "none" };

async function fixture(t: TestContext) {
  const { root, worldDir } = await makeTempRoot();
  const store = await WorldStore.open(worldDir);
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const archive = join(root, "writer.arke-extension");
  const data = await readFile(new URL("../../../../docs/extensions/writing/extension.json", import.meta.url));
  await writeFile(archive, await writeZip([{ name: "extension.json", data }]));
  const { pack } = await registry.store.preview(archive);
  await registry.store.install(archive, pack.digest, null);
  await registry.refresh();
  const row = registry.snapshot().packages[0]!;
  assert.ok(!("problem" in row));
  const production = store.getBundle().productions.find(row => row.meta.id === "the-ledger-of-nights")!;
  const chapter = production.chapters.find(row => row.id === "neap")!;
  const command = { kind: "writing-bridge" as const, id: row.id, revision: row.revision, runtime: "reader",
    request: randomUUID(), source: { worldId: store.worldId, productionId: production.meta.id,
      chapterId: chapter.id, hash: chapter.hash! } };
  const bridge = new WritingBridge(pairWriter, 900);
  let current = true;
  let behavior = "ok";
  let reads = 0, cancelled = 0;
  const sockets = new Set<Socket>();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
    const send = (value: object) => socket.write(JSON.stringify(value) + "\n");
    // The host intentionally resets the peer on malformed or excessive input.
    const lines = createInterface({ input: socket });
    lines.on("error", (err: NodeJS.ErrnoException) => assert.equal(err.code, "ECONNRESET"));
    lines.on("line", line => {
      const { type, request, text } = JSON.parse(line);
      if (type === "hello") return send(behavior === "version" ? { ...ready, version: 2 } : ready);
      if (type === "cancel") { cancelled++; return; }
      if (type === "review") {
        if (behavior === "disconnect") return socket.destroy();
        if (behavior === "broken") return socket.write("secret-/tmp/path\n");
        if (behavior === "stalled") return;
        return send({ type: "tool", name: behavior === "write" ? "edit_chapter" : "read_chapter", request });
      }
      if (type === "result") {
        reads++;
        assert.ok(text.length > 0 && !line.includes(worldDir));
        if (behavior === "twice") return send({ type: "tool", name: "read_chapter", request });
        if (behavior === "huge") return socket.write("a".repeat(65537));
        send({ type: "delta", request, text: "First" });
        if (behavior === "hold") return;
        send({ type: "delta", request, text: " note." });
        send({ type: "done", request, input: 4, output: 2 });
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  t.after(async () => {
    bridge.close();
    for (const socket of sockets) socket.destroy();
    server.close();
    await store.close();
  });
  const code = "arke-writing-v1:" + address.port + ":" + "a".repeat(64);
  const call = (action: WritingCommand["action"], confirm = async () => true) =>
    bridge.handle({ ...command, action }, registry, store, () => current, { ready: () => true, readToken: () => code, confirm });
  const pair = async (next: string) => {
    behavior = next;
    const reply = await call("pair");
    assert.ok(reply.status === "writing-bridge" && reply.phase === "paired");
  };
  async function poll(first = false) {
    for (let i = 0; i < 100; i++) {
      const reply = await call("poll");
      if (reply.status !== "writing-bridge" || reply.phase !== "reviewing" || first && reply.text) return reply;
      await delay(20);
    }
    throw new Error("Review did not finish.");
  }
  return { call, pair, poll, command, registry, revoke: () => { current = false; },
    reads: () => reads, cancelled: () => cancelled, behavior: (value: string) => { behavior = value; } };
}

it("negotiates a free role and discloses one approved chapter, keeping diagnostics opaque", async t => {
  const h = await fixture(t);
  assert.equal(pairingCode("https://localhost/"), undefined);
  h.behavior("version");
  assert.equal((await h.call("pair")).status, "failed");
  await h.pair("ok");
  assert.equal((await h.call("review", async () => false)).status, "cancelled");
  assert.equal(h.reads(), 0);
  await h.call("review");
  assert.deepEqual(await h.poll(), { status: "writing-bridge", phase: "complete", text: "First note.", usage: { input: 4, output: 2 } });
  assert.equal(h.reads(), 1);
  for (const scenario of ["write", "broken", "disconnect", "twice", "huge"]) {
    await h.pair(scenario);
    await h.call("review");
    const reply = await h.poll();
    assert.equal(reply.status, "failed", scenario);
    assert.ok(!JSON.stringify(reply).includes("secret"));
  }
  assert.equal(h.reads(), 3);
});

it("revokes a pending prompt, a stalled writer, an expired lease and a switched world", async t => {
  const h = await fixture(t);
  await h.pair("ok");
  assert.equal((await h.call("review", async () => { await h.call("cancel"); return true; })).status, "failed");
  assert.equal(h.reads(), 0);
  await h.pair("stalled");
  await h.call("review");
  await h.call("cancel");
  await delay(200);
  assert.equal((await h.call("poll")).status, "failed");
  assert.ok(h.cancelled() >= 1);
  await h.pair("stalled");
  await h.call("review");
  assert.equal((await h.poll()).status, "failed");
  await h.pair("hold");
  await h.call("review");
  assert.equal((await h.poll(true)).status, "writing-bridge");
  h.revoke();
  assert.equal((await h.call("poll")).status, "failed");
});

it("drops a partial review on pack disable", async t => {
  const h = await fixture(t);
  await h.pair("hold");
  await h.call("review");
  assert.equal((await h.poll(true)).status, "writing-bridge");
  await h.registry.store.change(h.command.id, h.command.revision, "disable");
  await h.registry.refresh();
  assert.equal((await h.call("poll")).status, "failed");
});
