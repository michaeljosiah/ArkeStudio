import { WorldStore } from "../../src/world/store.js";
import { writeTransfer } from "../../src/extensions/transfer.js";

const store = await WorldStore.open(process.argv[2]!);
async function* interrupted() {
  yield Buffer.from("incomplete");
  process.exit(42);
}
await writeTransfer(store, { signal: new AbortController().signal, limit: 128, productionId: "story",
  format: "html", current: async () => true }, interrupted());
