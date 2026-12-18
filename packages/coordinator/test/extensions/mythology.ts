import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import { tempDir } from "../tmp.js";

export const deity = "example.mythology/deity";
export const river = { title: "Luna", retired: false, values: [
  { field: "domain", value: "Tides" }, { field: "shrine", value: "the-drowned-chapel" },
] };

export async function mythology() {
  const root = await tempDir("arke-mythology-");
  const source = join(root, "myth.arke-extension");
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const manifest = JSON.parse(await readFile(new URL("../../../../docs/extensions/mythology/extension.json", import.meta.url), "utf8"));
  async function install(id = "example.mythology") {
    await writeFile(source, await writeZip([{ name: "extension.json", data: Buffer.from(JSON.stringify({ ...manifest, id })) }]));
    const { pack } = await registry.store.preview(source);
    await registry.store.install(source, pack.digest, null);
    await registry.refresh();
  }
  await install();
  return { registry, install };
}
