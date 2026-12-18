import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ListeningCommand } from "@arke-studio/contracts";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { writeZip } from "../../src/productions/zip.js";
import type { WorldStore } from "../../src/world/store.js";

export async function listeningFixture(root: string, store: WorldStore, productionId: string) {
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const source = join(root, "listening.arke-extension");
  const data = await readFile(new URL("../../../../docs/extensions/listening/extension.json", import.meta.url));
  await writeFile(source, await writeZip([{ name: "extension.json", data }]));
  const { pack } = await registry.store.preview(source);
  await registry.store.install(source, pack.digest, null);
  await registry.refresh();
  const chapter = store.getBundle().productions.find(p => p.meta.id === productionId)!.chapters.find(c => c.id === "neap")!;
  if (!chapter.hash) throw new Error("Missing saved chapter.");
  const row = registry.snapshot().packages[0]!;
  if ("problem" in row) throw new Error(row.problem);
  const command: ListeningCommand = { kind: "listening-copy", id: row.id, revision: row.revision, workflow: "listening-copy",
    worldId: store.worldId, productionId, chapterId: chapter.id, hash: chapter.hash, action: "inspect" };
  return { registry, command, manifest: JSON.parse(data.toString()) };
}
