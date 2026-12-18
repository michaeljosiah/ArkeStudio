// Time the real loopback host with no renderer, external engines or network providers.
// Run from the repository root with node --import tsx scripts/measure-extensions.mjs.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStudioHost, ExtensionRegistry, ExtensionStore, FsWorldProvider } from "@arke-studio/coordinator";
import { writeZip } from "../packages/coordinator/src/productions/zip.ts";

const root = await mkdtemp(join(tmpdir(), "arke-extension-timing-"));
const pack = JSON.parse(await readFile(new URL("../docs/extensions/fireflies/extension.json", import.meta.url), "utf8"));
const { version } = JSON.parse(await readFile(new URL("../apps/desktop/package.json", import.meta.url), "utf8"));
const rounds = 7;

async function measure(count) {
  const appRoot = join(root, String(count));
  const store = new ExtensionStore(appRoot);
  const path = join(root, "sample.arke-extension");
  for (let i = 0; i < count; i++) {
    const data = Buffer.from(JSON.stringify({ ...pack, id: "timing.fireflies-" + i }));
    await writeFile(path, await writeZip([{ name: "extension.json", data }]));
    const { pack: installed } = await store.preview(path);
    await store.install(path, installed.digest, null);
  }
  const times = [];
  for (let i = 0; i <= rounds; i++) {
    const start = performance.now();
    const provider = new FsWorldProvider(appRoot);
    const extensions = count < 0 ? null : new ExtensionRegistry(store);
    const { server } = createStudioHost({ appRoot, provider, extensions, adapter: null, appVersion: version,
      changeLogPath: join(appRoot, "log.jsonl"), storageHealth: null, systemResources: null,
      recoveryControl: null, recoveryHistory: null });
    try {
      await server.start(0);
      const ready = performance.now();
      await extensions?.refresh();
      const refreshed = performance.now();
      assert.equal(extensions?.snapshot().packages.filter(row => row.enabled).length ?? 0, Math.max(count, 0));
      if (i) times.push({ start: ready - start, refresh: refreshed - ready });
    } finally {
      await server.stop();
      await provider.close();
    }
  }
  const median = field => Number(times.map(row => row[field]).sort((a, b) => a - b)[Math.floor(rounds / 2)].toFixed(1));
  return { packs: count < 0 ? "no registry" : count, startMs: median("start"), refreshMs: count < 0 ? null : median("refresh") };
}

try {
  const timings = [];
  for (const count of [-1, 0, 100]) timings.push(await measure(count));
  console.log(JSON.stringify({ version, platform: process.platform, node: process.version, rounds, timings }, null, 2));
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
