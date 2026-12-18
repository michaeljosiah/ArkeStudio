import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import WebSocket from "ws";
import { defaultEffectClip, EffectClipSchema, FrameSchema, renderEffectLayersRgba, type Frame } from "@arke-studio/contracts";
import { createStudioHost } from "../../src/application/studio-host.js";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { tempDir } from "../tmp.js";
import { until } from "../wait.js";

const skillId = "example.fantasy/magic";

it("keeps edited firefly frames when the installed source goes away", async () => {
  const root = await tempDir("arke-fireflies-");
  const source = join(root, "summer.arke-extension");
  const data = await readFile(new URL("../../../../docs/extensions/fireflies/extension.json", import.meta.url));
  await writeFile(source, await writeZip([{ name: "extension.json", data }]));
  const store = new ExtensionStore(root);
  const plan = await store.preview(source);
  await store.install(source, plan.pack.digest, null);
  const registry = new ExtensionRegistry(store);
  await registry.refresh();
  const row = registry.snapshot().packages[0]!;
  assert("revision" in row && row.enabled);
  const preset = row.effects![0]!;
  const clip = defaultEffectClip({ id: "cl_summer", lineageId: "ef_summer", seed: 42, preset: preset.base.id,
    startFrame: 0, durationFrames: 240 }, preset.controls);
  clip.appearance.opacity = .81;
  const file = join(root, "clip.json");
  await writeFile(file, JSON.stringify(clip));
  const frames = (item: typeof clip) => [48, 96, 192].map(frame => renderEffectLayersRgba([item], frame, 24, 144, 80));
  const before = frames(clip);
  assert.notDeepEqual(before[0], before[1]);
  await store.change(row.id, row.revision, "remove");
  await registry.refresh();
  assert.equal(registry.snapshot().packages.length, 0);
  const saved = EffectClipSchema.parse(JSON.parse(await readFile(file, "utf8")));
  assert.deepEqual(saved, clip);
  assert.deepEqual(frames(saved), before);
});

async function installExample(root: string) {
  const sample = new URL("../../../../docs/extensions/example/", import.meta.url);
  const source = join(root, "example.arke-extension");
  const entries = await Promise.all(["extension.json", "skills/magic.md"].map(async name =>
    ({ name, data: await readFile(new URL(name, sample)) })));
  await writeFile(source, await writeZip(entries));
  const store = new ExtensionStore(root);
  const plan = await store.preview(source);
  await store.install(source, plan.pack.digest, plan.revision);
  return store;
}

it("orders discovery by qualified name regardless of installation order", async () => {
  for (const order of [["zen", "amber"], ["amber", "zen"]]) {
    const root = await tempDir("arke-ordered-");
    const store = await installExample(root);
    const pack = (await store.get("example.fantasy"))!.pack;
    for (const publisher of order) {
      const id = publisher + ".fantasy";
      const path = join(root, id + ".arke-extension");
      await writeFile(path, await writeZip([
        { name: "extension.json", data: Buffer.from(JSON.stringify({ ...pack.manifest, id })) },
        { name: "skills/magic.md", data: Buffer.from("From " + publisher) },
      ]));
      const plan = await store.preview(path);
      await store.install(path, plan.pack.digest, null);
    }
    const registry = new ExtensionRegistry(store);
    await registry.refresh();
    const snapshot = registry.snapshot();
    assert.deepEqual(snapshot.packages.map(row => row.id), ["amber.fantasy", "example.fantasy", "zen.fantasy"]);
    assert.equal((await registry.readSkill("zen.fantasy/magic", snapshot.revision))?.body, "From zen");
    assert.equal(await registry.readSkill("magic", snapshot.revision), null);
  }
});

it("isolates corrupt packages and refuses stale or disabled reads", async () => {
  const root = await tempDir("arke-catalogue-");
  const store = await installExample(root);
  await writeFile(join(root, "extensions", "pack-broken.pack.json"), "{");
  const registry = new ExtensionRegistry(store);
  await registry.refresh();
  const snapshot = registry.snapshot();
  assert.deepEqual(snapshot.packages[0], { id: "broken.pack", problem: "unreadable" });
  const row = snapshot.packages[1]!;
  assert("revision" in row);
  const pinned = await registry.readSkill(skillId, snapshot.revision);
  assert.match(pinned!.body, /caster/);
  assert.equal((await registry.readSkill("continuity-across-cuts", snapshot.revision))?.skill.id, "continuity-across-cuts");
  snapshot.packages.length = 0;
  assert.equal(registry.snapshot().packages.length, 2);
  await store.change(row.id, row.revision, "disable");
  assert.equal(await registry.readSkill(skillId, snapshot.revision), null);
  await registry.refresh();
  assert.equal(await registry.readSkill(skillId, registry.snapshot().revision), null);
  assert.match(pinned!.body, /caster/);
});

it("safe startup bypasses discovery and still resolves bundled skills", async () => {
  const store = new ExtensionStore(await tempDir("arke-safe-mode-"));
  let scans = 0;
  store.ids = async () => { scans++; return []; };
  const registry = new ExtensionRegistry(store, true);
  await registry.refresh();
  assert.equal(scans, 0);
  assert.equal(registry.snapshot().status, "safe-mode");
  assert.ok(await registry.readSkill("continuity-across-cuts", registry.snapshot().revision));
});

it("publishes only display data through the shared host and on authenticated reconnect", { timeout: 30000 }, async () => {
  const root = await tempDir("arke-host-");
  const provider = new FsWorldProvider(root);
  const log = join(root, "log.jsonl");
  const { coordinator, server } = createStudioHost({ appRoot: root, provider, adapter: null,
    storageHealth: null, systemResources: null, recoveryControl: null, recoveryHistory: null,
    changeLogPath: log, appVersion: "test" });
  let socket: WebSocket | undefined;
  try {
    const session = await server.start(0);
    const registry = coordinator.extensions!;
    assert.deepEqual(coordinator.getState().app.extensions?.packages, []);
    await installExample(root);
    await registry.refresh();
    const current = registry.snapshot();
    socket = new WebSocket("ws://127.0.0.1:" + session.port);
    const frames: Frame[] = [];
    socket.on("message", raw => frames.push(FrameSchema.parse(JSON.parse(raw.toString()))));
    await once(socket, "open");
    socket.send(JSON.stringify({ kind: "hello", token: session.token, lastSeq: 0 }));
    await until(() => frames.some(frame => frame.kind === "snapshot"), "snapshot");
    const snapshot = frames.find(frame => frame.kind === "snapshot");
    assert(snapshot?.kind === "snapshot");
    assert.equal(snapshot.state.app.extensions?.revision, current.revision);
    const visible = JSON.stringify(snapshot.state.app.extensions);
    assert.match(visible, /example.fantasy\/magic/);
    assert.doesNotMatch(visible, /bodyPath|caster|digest|archive|skills\/magic.md/);
    const row = current.packages[0]!;
    assert("revision" in row);
    await registry.store.change(row.id, row.revision, "remove");
    await registry.refresh();
    await until(() => frames.some(frame => frame.kind === "event" && frame.event.type === "extensions.changed"
      && !frame.event.catalogue.packages.length), "live removal");
  } finally {
    socket?.close();
    await server.stop();
    await provider.close();
  }
  assert(!(await readFile(log, "utf8")).includes("extensions.changed"));
});
