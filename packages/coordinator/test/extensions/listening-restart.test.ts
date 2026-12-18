import assert from "node:assert/strict";
import { it } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { makeTempRoot } from "../world/helpers.js";
import { WorldStore } from "../../src/world/store.js";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { listeningCopy } from "../../src/extensions/listening.js";
import { ListeningCommandSchema } from "@arke-studio/contracts";

it("a listening workflow resumes in a fresh process without resending an accepted request", async t => {
  const { root, worldDir } = await makeTempRoot();
  await promisify(execFile)(process.execPath, ["--import", "tsx",
    fileURLToPath(new URL("listening-process.ts", import.meta.url)), root, worldDir], { windowsHide: true });
  const store = await WorldStore.open(worldDir);
  t.after(() => store.close());
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  await registry.refresh();
  const pending = JSON.parse(await readFile(join(root, "accepted.json"), "utf8"));
  const command = ListeningCommandSchema.parse(pending.command);
  let calls = 0;
  const answer = await listeningCopy(store, command, {
    root, registry, current: () => true, jobs: () => [pending.job],
    recording: () => false, exporting: () => false, cancelExport: () => {},
    narrate: async () => { calls++; }, deliver: async () => { calls++; },
  });
  assert.equal(answer.run, command.run);
  assert.equal(answer.phase, "working");
  assert.equal(calls, 0);
});
