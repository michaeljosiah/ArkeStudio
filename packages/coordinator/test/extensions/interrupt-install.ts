// Child process only. Exit immediately before or after the single publication rename.
import { rename } from "node:fs/promises";
import { ExtensionStore } from "../../src/extensions/store.js";
import { atomicWriteFile } from "../../src/world/atomic.js";

const [, , root, archive, phase] = process.argv;
if (!root || !archive || (phase !== "before" && phase !== "after")) throw new Error("Invalid fixture arguments");
const store = new ExtensionStore(root, (path, bytes) => atomicWriteFile(path, bytes, {
  rename: async (from, to) => {
    if (phase === "after") await rename(from, to);
    process.exit(73);
  },
}));
const { pack, revision } = await store.preview(archive);
await store.install(archive, pack.digest, revision);
