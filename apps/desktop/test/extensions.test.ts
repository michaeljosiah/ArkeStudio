import assert from "node:assert/strict";
import { it } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExtensionRegistry, ExtensionStore } from "@arke-studio/coordinator";
import { writeZip } from "../../../packages/coordinator/src/productions/zip.js";
import { manageExtensions } from "../src/extensions.js";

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
