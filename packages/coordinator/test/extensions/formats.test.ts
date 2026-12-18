import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { ExtensionCommandSchema, ExtensionFormatSchema, type FormatCommand } from "@arke-studio/contracts";
import { stereoWavHeader } from "../../src/audio/stereo-wav.js";
import { FormatTransfers } from "../../src/extensions/formats.js";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

async function setup() {
  const root = await tempDir("formats-");
  const path = join(root, "reading.arke-extension");
  const data = await readFile(new URL("../../../../docs/extensions/formats/extension.json", import.meta.url));
  await writeFile(path, await writeZip([{ name: "extension.json", data }]));
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const pack = await registry.store.preview(path);
  await registry.store.install(path, pack.pack.digest, null);
  await registry.refresh();
  const row = registry.snapshot().packages[0]!;
  assert("enabled" in row && row.enabled && row.formats?.length === 3);
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const broker = new FormatTransfers();
  const request = randomUUID();
  const productionId = "the-ledger-of-nights";
  const preview = { kind: "preview-format" as const, request, id: row.id, revision: row.revision,
    worldId: store.worldId, productionId, format: "quiet", chapters: [] };
  const host = {
    store, registry, ready: () => true, saved: async () => {}, confirm: async () => true,
    pick: async (ext: string) => join(root, "input." + ext),
    append: async (commit: () => Promise<{ created: string[] }>) => (await commit()).created.length,
  };
  const run = (command: FormatCommand) => broker.handle(command, host);
  const accept = { kind: "accept-format" as const, request };
  return { root, store, registry, host, preview, accept, run };
}

it("inspects a WAV candidate, consumes approval once and never overwrites the input", async () => {
  const { root, store, run, preview, accept } = await setup();
  const bytes = Buffer.concat([Buffer.from(stereoWavHeader(1)), Buffer.from([8, 0, 4, 0])]);
  const path = join(root, "input.wav");
  await writeFile(path, bytes);
  assert.equal(ExtensionCommandSchema.safeParse({ ...preview, path }).success, false);
  assert.equal(ExtensionFormatSchema.safeParse({ id: "test", title: "Test", target: "pcm16-gain-v1", gain: 3 }).success, false);
  const result = await run(preview);
  assert(result.status === "format-preview" && result.audio);
  const sample = Buffer.from(result.audio, "base64");
  assert.equal(sample.readInt16LE(44), 4);
  assert.equal((await run({ ...accept, request: randomUUID() })).status, "failed");
  const [done, duplicate] = await Promise.all([run(accept), run(accept)]);
  assert.equal(done.status, "format-done");
  assert.equal(duplicate.status, "failed");
  const dir = join(store.dir, "exports");
  const files = await readdir(dir);
  assert.equal(files.length, 1);
  assert.deepEqual(await readFile(join(dir, files[0]!)), sample);
  assert.deepEqual(await readFile(path), bytes);
});

it("refuses cancelled, stale, declined and replayed imports", async () => {
  const { root, run, preview, host, registry, accept } = await setup();
  await writeFile(join(root, "input.json"), JSON.stringify({ chapters: [{ title: "冬", body: "雪" }] }));
  const command = { ...preview, format: "outline" };
  assert.equal((await run(command)).status, "format-preview");
  await run({ ...accept, kind: "cancel-format" });
  assert.equal((await run(accept)).status, "failed");
  assert.equal((await run(command)).status, "format-preview");
  host.confirm = async () => false;
  assert.equal((await run(accept)).status, "cancelled");
  host.confirm = async () => true;
  assert.equal((await run(command)).status, "format-preview");
  await registry.refresh();
  assert.equal((await run(accept)).status, "failed");
  assert.equal((await run(command)).status, "format-preview");
  assert.equal((await run(accept)).status, "format-done");
  assert.equal((await run(accept)).status, "failed");
});
