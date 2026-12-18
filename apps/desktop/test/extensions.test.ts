import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExtensionRegistry, ExtensionStore } from "@arke-studio/coordinator";
import { writeZip } from "../../../packages/coordinator/src/productions/zip.js";
import { manageExtensions } from "../src/extensions.js";
import { createStudioHost, FsWorldProvider } from "@arke-studio/coordinator";
import { devCipher } from "../../../packages/coordinator/src/credentials/dev-cipher.js";

it("confirms the exact service before reading a token and rejects stale or injected destinations", async t => {
  const root = await mkdtemp(join(tmpdir(), "arke-service-dialogs-"));
  const provider = new FsWorldProvider(root);
  const { server, coordinator } = createStudioHost({ appRoot: root, provider, adapter: null, appVersion: "test",
    cipher: devCipher(), changeLogPath: join(root, "log.jsonl"), storageHealth: null, systemResources: null,
    recoveryControl: null, recoveryHistory: null });
  t.after(async () => { await server.stop(); await provider.close(); await rm(root, { force: true, recursive: true }); });
  await server.start(0);
  const registry = coordinator.extensions!;
  const source = join(root, "service.arke-extension");
  const data = await readFile(new URL("../../../docs/extensions/image-service/extension.json", import.meta.url));
  await writeFile(source, await writeZip([{ name: "extension.json", data }]));
  const plan = await registry.store.preview(source);
  await registry.store.install(source, plan.pack.digest, null);
  await registry.refresh();
  const row = registry.snapshot().packages[0]!;
  assert("revision" in row);
  const command = { kind: "image-service", action: "connect", revision: row.revision, model: row.services![0]!.model };
  let reads = 0, confirmations = 0;
  const dialogs = { ready: () => true, pick: async () => undefined, readToken() { reads++; return ""; },
    confirm: async (_: string, message: string) => {
      confirmations++;
      assert.match(message, /http:\/\/127\.0\.0\.1:49184/);
      return false;
    } };
  assert.equal((await manageExtensions(registry, { ...command, origin: "https://other.invalid" }, dialogs)).status, "failed");
  assert.equal((await manageExtensions(registry, command, dialogs)).status, "cancelled");
  assert.equal(confirmations, 1);
  assert.equal((await manageExtensions(registry, command, { ...dialogs, confirm: async () => {
    await registry.store.change(row.id, row.revision, "disable");
    await registry.refresh();
    return true;
  } })).status, "cancelled");
  assert.equal(reads, 0);
});

it("the host owns selection and requires the reviewed archive and a live session", async t => {
  const root = await mkdtemp(join(tmpdir(), "arke-extension-dialogs-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  await registry.refresh();
  const source = join(root, "sample.arke-extension");
  const sample = new URL("../../../docs/extensions/example/", import.meta.url);
  const files = await Promise.all(["extension.json", "skills/magic.md"].map(async name =>
    ({ name, data: await readFile(new URL(name, sample)) })));
  const original = await writeZip(files);
  await writeFile(source, original);
  let picked = 0;
  let ready = true;
  let approved = false;
  let review = "";
  const dialogs = {
    ready: () => ready,
    pick: async () => { picked++; return source; },
    confirm: async (_action: string, _message: string, detail: string) => { review = detail; return approved; },
  };
  const command = { kind: "install" };
  assert.equal((await manageExtensions(registry, { ...command, path: source }, dialogs)).status, "failed");
  assert.equal(picked, 0);
  assert.equal((await manageExtensions(registry, command, dialogs)).status, "cancelled");
  assert.match(review, /No additional permissions/);
  assert.match(review, /Magic consistency/);
  assert.deepEqual(await registry.store.ids(), []);
  const replaced = await manageExtensions(registry, command, { ...dialogs, confirm: async () => {
    await writeFile(source, await writeZip([...files].reverse()));
    return true;
  } });
  assert.equal(replaced.status, "failed");
  assert(!JSON.stringify(replaced).includes(root));
  assert.deepEqual(await registry.store.ids(), []);
  assert.equal((await manageExtensions(registry, command, { ...dialogs, confirm: async () => {
    ready = false;
    return true;
  } })).status, "cancelled");
  ready = true;
  approved = true;
  assert.equal((await manageExtensions(registry, command, dialogs)).status, "changed");
  const row = registry.snapshot().packages[0]!;
  assert("revision" in row);
  const preview = { kind: "preview-skill", id: "example.fantasy/magic", revision: registry.snapshot().revision };
  const result = await manageExtensions(registry, preview, dialogs);
  assert(result.status === "preview");
  assert.equal(result.body, files[1]!.data.toString());
  assert.equal(result.selection.id, preview.id);
  assert.match(result.selection.digest, /^[0-9a-f]{64}$/);
  const manifest = JSON.parse(files[0]!.data.toString());
  await writeFile(source, await writeZip([
    { name: "extension.json", data: Buffer.from(JSON.stringify({ ...manifest, version: "2.0.0", permissions: ["chapter:read"] })) },
    files[1]!,
  ]));
  const denied = await manageExtensions(registry, command, { ...dialogs, confirm: async () => assert.fail("Cannot approve additional access") });
  assert(denied.status === "failed");
  assert.match(denied.reason, /must request no permissions/);
  assert.deepEqual(await manageExtensions(registry, preview, dialogs), result);
  const remove = { kind: "remove", id: row.id, revision: row.revision };
  approved = false;
  assert.equal((await manageExtensions(registry, remove, dialogs)).status, "cancelled");
  assert.equal((await manageExtensions(registry, { ...remove, kind: "disable" }, dialogs)).status, "changed");
  assert.equal((await manageExtensions(registry, preview, dialogs)).status, "failed");
  approved = true;
  assert.equal((await manageExtensions(registry, remove, dialogs)).status, "failed");
  assert.deepEqual(await registry.store.ids(), [row.id]);
});
