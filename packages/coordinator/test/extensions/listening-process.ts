import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { WorldStore } from "../../src/world/store.js";
import { listeningCopy, type ListeningHost } from "../../src/extensions/listening.js";
import { listeningFixture } from "./listening.js";

// Disposable fixture process. Leave the synthetic provider's receipt running when the host closes.
const root = process.argv[2]!;
const store = await WorldStore.open(process.argv[3]!);
try {
  const { registry, command } = await listeningFixture(root, store, "the-ledger-of-nights");
  let submitted: Promise<void> | undefined;
  const host: ListeningHost = { root, registry, current: () => true, jobs: () => [],
    recording: () => false, exporting: () => false, cancelExport: () => {},
    narrate: () => submitted = writeFile(join(root, "accepted.json"), JSON.stringify({ command,
      job: { worldId: command.worldId, status: "running", params: {
        productionId: command.productionId, chapterId: command.chapterId, purpose: "audiobook" } } }), { flag: "wx" }),
    deliver: async () => { throw new Error("Unexpected export"); } };
  command.run = (await listeningCopy(store, { ...command, action: "review" }, host)).run;
  command.action = "narrate";
  await listeningCopy(store, command, host);
  if (!submitted) throw new Error("Missing submission.");
  await submitted;
} finally { await store.close(); }
