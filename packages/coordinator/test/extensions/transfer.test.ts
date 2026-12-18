import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile, readdir, stat, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { stereoWavHeader } from "../../src/audio/stereo-wav.js";
import { checkPcm, inspectPcm } from "../../src/extensions/pcm.js";
import { CHUNK_BYTES, writeTransfer } from "../../src/extensions/transfer.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest("hex");
}

async function* sample() { yield Buffer.alloc(8); yield Buffer.alloc(8); }

async function fixture() {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  const controller = new AbortController();
  const options = { productionId: "story", format: "wav" as const, limit: 1024, signal: controller.signal,
    current: async () => true };
  return { dir, store, controller, options };
}

it("streams 32 MiB with one block of backpressure and leaves the source unchanged", { timeout: 60000 }, async () => {
  const { store, dir, options } = await fixture();
  const source = join(await tempDir("pcm-"), "source.wav");
  const header = Buffer.from(stereoWavHeader(8 * 1024 * 1024));
  await writeFile(source, Buffer.concat([header, Buffer.from([0xff, 0x7f, 0, 0x80])]));
  await truncate(source, header.length + 32 * 1024 * 1024);
  const before = await digest(source);
  const pcm = await inspectPcm(source);
  let sent = 0;
  let received = 0;
  async function* chunks() {
    for await (const chunk of pcm.transform(0.5, options.signal)) {
      assert.equal(sent, received);
      assert(chunk.byteLength <= CHUNK_BYTES);
      sent += chunk.length;
      yield chunk;
    }
  }
  const result = await writeTransfer(store, { ...options, limit: pcm.size, current: pcm.current,
    progress: bytes => { received = bytes; } }, chunks());
  const file = join(dir, result.output);
  assert.equal(received, pcm.size);
  assert.equal(result.bytes, pcm.size);
  assert.equal(result.sha256, await digest(file));
  assert.equal(before, await digest(source));
  const handle = await open(file, "r");
  try {
    const frames = Buffer.alloc(4);
    await handle.read(frames, 0, frames.length, 44);
    assert.deepEqual([...frames], [0, 64, 0, 192]);
  } finally { await handle.close(); }
});

it("refuses an invalid WAV, a changed file, bad names, excess output and stale authorisation", async () => {
  const { store, dir, options } = await fixture();
  const source = join(await tempDir("pcm-"), "source.wav");
  const header = Buffer.from(stereoWavHeader(1));
  assert.throws(() => checkPcm(header, 56));
  await writeFile(source, Buffer.concat([header, Buffer.alloc(4)]));
  const pcm = await inspectPcm(source);
  await truncate(source, 44);
  await assert.rejects(writeTransfer(store, options, pcm.transform(1, options.signal)), /changed/);
  await assert.rejects(writeTransfer(store, { ...options, productionId: "../notes" }, sample()));
  await assert.rejects(writeTransfer(store, { ...options, limit: 7 }, sample()), /limit/);
  await assert.rejects(writeTransfer(store, { ...options, current: async () => false }, sample()), /changed/);
  await assert.rejects(writeTransfer(store, { ...options, current: async () => {
    const root = join(dir, ".cache/exports");
    await writeFile(join(root, (await readdir(root))[0]!), "damaged");
    return true;
  } }, sample()), /staged file changed/);
  assert.deepEqual(await readdir(join(dir, ".cache/exports")), []);
  assert.deepEqual(await readdir(join(dir, "exports")), []);
});

it("checks bytes even if a same-length edit happened before the final stat", async () => {
  const { store, dir, options } = await fixture();
  async function* overwritten() {
    yield Buffer.alloc(8);
    const root = join(dir, ".cache/exports");
    const [stage] = await readdir(root);
    await writeFile(join(root, stage!), Buffer.alloc(8, 42));
    yield Buffer.alloc(8);
  }
  await assert.rejects(writeTransfer(store, options, overwritten()), /staged file changed/);
  assert.deepEqual(await readdir(join(dir, "exports")), []);
});

it("cleans up after cancellation and a full disk without publishing a partial", async () => {
  const { store, dir, options, controller } = await fixture();
  let failed = 0;
  let settled = 0;
  const space = { reserve: async () => ({
    consumed: async () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); },
    writeFailed: () => { failed++; }, settle: async () => { settled++; },
  }) };
  await assert.rejects(writeTransfer(store, { ...options, space }, sample()), /full/);
  assert.equal(failed, 2);
  assert.equal(settled, 2);
  await assert.rejects(writeTransfer(store, { ...options, progress: () => controller.abort() }, sample()), /aborted/);
  assert.deepEqual(await readdir(join(dir, ".cache/exports")), []);
  assert.deepEqual(await readdir(join(dir, "exports")), []);
});

it("a writable reopen removes only the interrupted output after process death", { timeout: 60000 }, async () => {
  const dir = await makeTempWorld();
  const child = spawnSync(process.execPath, ["--import", "tsx",
    fileURLToPath(new URL("./crash-transfer.ts", import.meta.url)), dir],
    { encoding: "utf8", windowsHide: true, timeout: 30000 });
  assert.equal(child.status, 42, child.error?.message ?? child.stderr);
  const root = join(dir, ".cache/exports");
  const [stage] = await readdir(root);
  assert.equal((await stat(join(root, stage!))).size, 10);
  await writeFile(join(root, "unrelated.part"), "keep");
  const reader = await WorldStore.open(dir, { readOnly: true });
  await reader.close();
  assert.equal((await readdir(root)).length, 2);
  const reopened = await WorldStore.open(dir);
  closeOnCleanup(() => reopened.close());
  assert.deepEqual(await readdir(root), ["unrelated.part"]);
  assert.equal(await readFile(join(root, "unrelated.part"), "utf8"), "keep");
  assert.deepEqual(await readdir(join(dir, "exports")), []);
});
