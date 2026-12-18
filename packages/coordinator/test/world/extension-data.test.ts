import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { captureReviewSource } from "../../src/productions/chapter-review.js";
import { saveChapter } from "../../src/productions/ops.js";
import { exportWorld } from "../../src/takes/export-world.js";
import { CrashSignal } from "../../src/world/commit.js";
import { EXTENSION_DATA_FILE, EXTENSION_DATA_SCHEMA_VERSION, planExtensionRecord, readExtensionData, worldDependencies } from "../../src/world/extension-data.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { tempDir } from "../tmp.js";
import { makeTempWorld } from "./helpers.js";

async function fixture() {
  const dir = await makeTempWorld();
  const root = await tempDir("arke-profile-");
  const source = join(root, "sample.arke-extension");
  const sample = new URL("../../../../docs/extensions/example/", import.meta.url);
  const files = await Promise.all(["extension.json", "skills/magic.md"].map(async name =>
    ({ name, data: await readFile(new URL(name, sample)) })));
  await writeFile(source, await writeZip(files));
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const { pack } = await registry.store.preview(source);
  await registry.store.install(source, pack.digest, null);
  await registry.refresh();
  // An internal reader fixture. No skill activation or native copy creates this file.
  const record = { id: randomUUID(), contribution: "example.fantasy/magic", dataVersion: 1,
    packageVersion: pack.manifest.version, digest: pack.digest,
    fallback: { title: "Price", text: "A memory per spell" }, payload: { rule: "one", unknown: [1, 2] } };
  const base = await readExtensionData(dir);
  const create = { kind: "fixture", source: "test", files: [planExtensionRecord(base, record, registry)] };
  return { dir, registry, record, create, source };
}

it("copies a closed world without grants and restores an exact reader on another profile", async t => {
  const { dir, registry, record, create, source } = await fixture();
  const store = await WorldStore.open(dir);
  t.after(() => store.close());
  const before = store.schemaVersion;
  assert.deepEqual(await worldDependencies(dir, registry), []);
  await store.renameWorld("Ordinary writing");
  assert.equal(store.schemaVersion, before);
  assert.equal((await readExtensionData(dir)).hash, null);
  await store.commit(create);
  assert.equal(store.schemaVersion, EXTENSION_DATA_SCHEMA_VERSION);
  await store.close();
  await assert.rejects(readWorldMeta(dir, { supports: EXTENSION_DATA_SCHEMA_VERSION - 1 }), /newer/);
  const b = await tempDir("arke-second-profile-");
  const copy = join(b, "world");
  await cp(dir, copy, { recursive: true });
  const other = new ExtensionRegistry(new ExtensionStore(b));
  await other.refresh();
  const report = async () => (await worldDependencies(copy, other))[0]!;
  const second = await WorldStore.open(copy);
  t.after(() => second.close());
  assert.equal((await report()).status, "missing");
  assert.deepEqual((await report()).fallback, record.fallback);
  assert(!JSON.stringify(await report()).includes("unknown"));
  const current = await readExtensionData(copy);
  assert.throws(() => planExtensionRecord(current, record, other), /matching pack/);
  const target = { worldId: second.worldId, productionId: "the-ledger-of-nights", chapterId: "neap" };
  const { chapter } = await captureReviewSource(second, target, undefined, ["prose"]);
  await saveChapter(second, target.productionId, chapter.file, "A new opening.", { baseHash: chapter.hash });
  assert.deepEqual(await readExtensionData(copy), current);
  const out = join(b, "export");
  await exportWorld(copy, out);
  assert.deepEqual(await readExtensionData(out), current);
  assert.match(await readFile(join(out, "productions", target.productionId, "chapters", chapter.file + ".md"), "utf8"), /A new opening/);
  assert.deepEqual(await other.store.ids(), []);
  await other.store.install(source, record.digest, null);
  await other.refresh();
  assert.equal((await report()).status, "available");
  assert.equal(other.dependencyStatus({ ...record, digest: "0".repeat(64) }), "mismatched");
  const change = planExtensionRecord(current, { ...record, payload: { rule: "two" } }, other);
  await second.commit({ ...create, files: [change] });
  assert.deepEqual((await readExtensionData(copy)).document.records[0]?.payload, { rule: "two", unknown: [1, 2] });
  await assert.rejects(second.commit({ ...create, files: [change] }), /stale|changed/i);
  const installed = await other.store.get("example.fantasy");
  await other.store.change(installed!.id, installed!.revision, "disable");
  await other.refresh();
  assert.equal((await report()).status, "disabled");
});

it("keeps opaque newer data byte-for-byte through an unrelated save", async t => {
  const { dir, registry, record, create } = await fixture();
  const store = await WorldStore.open(dir);
  t.after(() => store.close());
  const future = { ...record, dataVersion: 3, future: { source: "preserve" } };
  const content = JSON.stringify({ format: 1, records: [future], extra: 42 });
  await store.commit({ ...create, files: [{ ...create.files[0]!, content }] });
  const base = await readExtensionData(dir);
  assert.equal((await worldDependencies(dir, registry))[0]?.status, "unsupported");
  assert.throws(() => planExtensionRecord(base, record, registry), /matching pack/);
  await store.renameWorld("An unrelated change");
  assert.equal(await readFile(join(dir, EXTENSION_DATA_FILE), "utf8"), content);
});

for (const point of ["prepared-written", "committing-marked"]) {
  it("recovers the payload with its reader fence after " + point, async () => {
    const { dir, create } = await fixture();
    const store = await WorldStore.open(dir);
    const original = store.schemaVersion;
    try {
      await assert.rejects(store.commit(create, { at: step => {
        if (step === point) throw new CrashSignal();
      } }), CrashSignal);
    } finally { await store.close(); }
    const reopened = await WorldStore.open(dir);
    try {
      const applied = point === "committing-marked";
      assert.equal(reopened.schemaVersion, applied ? EXTENSION_DATA_SCHEMA_VERSION : original);
      assert.equal((await readExtensionData(dir)).document.records.length, applied ? 1 : 0);
    } finally { await reopened.close(); }
  });
}

it("refuses the file and fence after ownership loss", async () => {
  const { dir, create } = await fixture();
  const store = await WorldStore.open(dir);
  try {
    await rm(join(dir, "world.lock"));
    await assert.rejects(store.commit(create), /ownership lost/);
    assert.equal((await readExtensionData(dir)).hash, null);
    assert.equal((await readWorldMeta(dir)).schemaVersion, store.schemaVersion);
  } finally { await assert.rejects(store.close(), /ownership lost/); }
});
