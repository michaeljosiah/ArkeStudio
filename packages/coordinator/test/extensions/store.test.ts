import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { inspectExtension, MAX_EXTENSION_BYTES } from "../../src/extensions/archive.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { tempDir } from "../tmp.js";

const id = "example.fantasy";
const sample = new URL("../../../../docs/extensions/example/", import.meta.url);

async function entries(version = "1.0.0", body = "Check the cost of magic.") {
  const manifest = JSON.parse(await readFile(new URL("extension.json", sample), "utf8"));
  return [
    { name: "extension.json", data: Buffer.from(JSON.stringify({ ...manifest, version })) },
    { name: "skills/magic.md", data: Buffer.from(body) },
  ];
}

async function fixture() {
  const root = await tempDir("arke-extensions-");
  const source = join(root, "sample.arke-extension");
  const store = new ExtensionStore(root);
  async function install(version: string, text?: string) {
    await writeFile(source, await writeZip(await entries(version, text)));
    const plan = await store.preview(source);
    await store.install(source, plan.pack.digest, plan.revision);
  }
  return { root, source, store, install };
}

it("installs offline, survives restart, updates, rolls back, disables and removes", async () => {
  const { root, store, install } = await fixture();
  assert.deepEqual(await store.ids(), []);
  await install("1.0.0");
  const reopened = new ExtensionStore(root);
  const first = (await reopened.get(id))!;
  assert.equal(first.pack.bodies.get("magic"), "Check the cost of magic.");
  assert.deepEqual(await reopened.ids(), [id]);
  await reopened.change(id, first.revision, "disable");
  await install("2.0.0", "Check the spell.");
  const second = (await reopened.get(id))!;
  assert.equal(second.enabled, false);
  assert.equal(second.previousVersion, "1.0.0");
  assert.equal(second.pack.bodies.get("magic"), "Check the spell.");
  await store.change(id, second.revision, "rollback");
  const restored = (await store.get(id))!;
  assert.equal(restored.pack.digest, first.pack.digest);
  await store.change(id, restored.revision, "enable");
  const enabled = (await store.get(id))!;
  assert.equal(enabled.enabled, true);
  await store.change(id, enabled.revision, "remove");
  assert.equal(await store.get(id), null);
  assert.equal(first.pack.bodies.get("magic"), "Check the cost of magic.");
});

it("binds approval to exact bytes and serializes concurrent changes", async () => {
  const { source, store, install } = await fixture();
  await writeFile(source, await writeZip(await entries()));
  const old = await store.preview(source);
  await writeFile(source, await writeZip(await entries("2.0.0")));
  await assert.rejects(store.install(source, old.pack.digest, null), /archive changed/);
  const plan = await store.preview(source);
  const results = await Promise.allSettled([store.install(source, plan.pack.digest, null),
    store.install(source, plan.pack.digest, null)]);
  assert.deepEqual(results.map(result => result.status).sort(), ["fulfilled", "rejected"]);
  await assert.rejects(install("2.0.0", "replacement"), /new package version/);
  assert.equal((await store.get(id))!.pack.digest, plan.pack.digest);
  await install("3.0.0");
  await install("4.0.0");
  await assert.rejects(install("2.0.0", "changed after two updates"), /new package version/);
  await assert.rejects(store.change("../escape", "x", "remove"));
});

it("keeps a complete previous installation on disk failure and ignores interrupted stages", async () => {
  const { root, store, source, install } = await fixture();
  await install("1.0.0");
  const before = await store.get(id);
  await writeFile(source, await writeZip(await entries("2.0.0")));
  const full = new ExtensionStore(root, async () => { throw new Error("ENOSPC"); });
  const plan = await full.preview(source);
  await assert.rejects(full.install(source, plan.pack.digest, plan.revision), /ENOSPC/);
  await writeFile(join(root, "extensions", ".tmp-interrupted"), "{");
  assert.deepEqual(await store.ids(), [id]);
  assert.deepEqual(await store.get(id), before);
});

it("sees a complete version on either side of process exit at publication", { timeout: 60000 }, async () => {
  const { root, source, store, install } = await fixture();
  await install("1.0.0");
  const first = (await store.get(id))!.pack.digest;
  await writeFile(source, await writeZip(await entries("2.0.0")));
  const second = (await store.preview(source)).pack.digest;
  const script = fileURLToPath(new URL("./interrupt-install.ts", import.meta.url));
  for (const phase of ["before", "after"]) {
    const child = spawnSync(process.execPath, ["--import", "tsx", script, root, source, phase],
      { encoding: "utf8", timeout: 25000, windowsHide: true });
    assert.equal(child.status, 73, child.error?.message ?? child.stderr);
    const reopened = new ExtensionStore(root);
    assert.deepEqual(await reopened.ids(), [id]);
    const current = (await reopened.get(id))!;
    assert.equal(current.pack.digest, phase === "before" ? first : second);
    assert.equal(current.previousVersion, phase === "before" ? undefined : "1.0.0");
  }
});

it("checks the exact inventory, UTF-8 and expansion limits before any install", async () => {
  const files = await entries();
  const extra = { name: "run.js", data: Buffer.from("unexpected") };
  await assert.rejects(inspectExtension(await writeZip([...files, extra])), /inventory/);
  await assert.rejects(inspectExtension(await writeZip([...files, files[1]!])), /distinct/);
  await assert.rejects(inspectExtension(await writeZip(files.slice(0, 1))), /Missing/);
  await assert.rejects(inspectExtension(await writeZip(await entries("1.0.0", " "))), /Markdown/);
  await assert.rejects(inspectExtension(await writeZip(await entries("1.0.0", "x".repeat(65537)))), /64 KiB/);
  await assert.rejects(inspectExtension(Buffer.alloc(MAX_EXTENSION_BYTES + 1)), /3 MiB/);
  await assert.rejects(inspectExtension(await writeZip(Array(34).fill(extra))), /33 files/);
  files[1]!.data = Buffer.from([0xff]);
  await assert.rejects(inspectExtension(await writeZip(files)), /utf-8/i);
});

it("refuses traversal, links, header mismatches and damaged bytes without extracting files", async () => {
  const { store, source, root } = await fixture();
  const archive = Buffer.from(await writeZip((await entries()).map(entry => ({ ...entry, stored: true }))));
  const central = archive.indexOf(Buffer.from("504b0102", "hex"));
  for (const change of ["path", "link", "header", "checksum"]) {
    const bad = Buffer.from(archive);
    if (change === "link") bad.writeUInt32LE(0xa1ff0000, central + 38);
    if (change === "path") bad.write("../", central + 46);
    if (change === "header") bad.write("x", 30);
    if (change === "checksum") bad.write("X", bad.indexOf("Check the cost"));
    await writeFile(source, bad);
    await assert.rejects(store.preview(source));
  }
  await mkdir(join(root, "extensions"));
});
