import assert from "node:assert/strict";
import { it } from "node:test";
import { ExtensionSheetSchema } from "@arke-studio/contracts";
import { searchCustomSheets, sheetLibrary, stageSheet } from "../../src/extensions/sheets.js";
import { ProposalManager } from "../../src/gate/proposals.js";
import { readExtensionData } from "../../src/world/extension-data.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { deity, mythology, river } from "./mythology.js";

it("reviews, restores, retires and rebuilds custom sheets without a reader", async t => {
  const { registry, install } = await mythology();
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir);
  t.after(() => store.close());
  const gate = new ProposalManager(store, registry);
  const library = () => sheetLibrary(dir, registry);
  const { revision, schema } = (await library()).types[0]!;
  const propose = async (entry = river, id?: string) => stageSheet(store, gate, {
    type: deity, entry, id, revision, base: (await library()).base,
  }, { source: "form" });
  const accept = async (id: string) => {
    const result = await gate.accept(id);
    assert.equal(result.status, "accepted", JSON.stringify(result));
  };
  assert.ok(!ExtensionSheetSchema.safeParse({ ...schema, sections: [...schema.sections, ...schema.sections] }).success);
  assert.ok(!ExtensionSheetSchema.safeParse({ ...schema, dataVersion: 2 }).success);
  await assert.rejects(propose({ ...river, values: [] }), /Domain/);
  await assert.rejects(propose({ ...river, values: [...river.values, { field: "priest", value: "the-vigil" }] }), /character/);
  const draft = await propose();
  assert.equal((await library()).records.length, 0);
  assert.equal((await gate.project(draft.id)).review.targets[0]?.fields.find(row => row.field === "domain")?.proposed, "Tides");
  await accept(draft.id);
  const first = (await library()).records[0]!;
  assert.match(first.text, /Tides/);
  await assert.rejects(propose(), /taken/);
  const stale = await propose({ ...river, title: "Moon" }, first.id);
  await accept((await propose({ ...river, retired: true }, first.id)).id);
  assert.equal((await gate.accept(stale.id)).status, "stale");
  await assert.rejects(gate.rebase(stale.id), /Discard/);
  const second = (await library()).records[0]!;
  assert.ok(second.entry?.retired);
  assert.deepEqual(second.history?.[0], river);
  await accept((await propose(second.history![0] as typeof river, first.id)).id);
  const base = await readExtensionData(dir);
  base.document.records[0]!.payload["future"] = { key: "preserve" };
  await store.commit({ kind: "fixture", source: "test", files: [{ path: "extension-data.json",
    action: "replace", content: JSON.stringify(base.document), baseHash: base.hash }] });
  const pending = await propose({ ...river, title: "Moon" }, first.id);
  await registry.store.change("example.mythology", revision, "remove");
  await registry.refresh();
  assert.equal((await gate.accept(pending.id)).status, "invalid");
  await store.renameWorld("Another name");
  const fallback = (await library()).records[0]!;
  assert.equal(fallback.entry, undefined);
  assert.match(fallback.text, /the-drowned-chapel/);
  const found = await searchCustomSheets(dir, registry, "tidES");
  assert.equal(found?.records[0]?.id, first.id);
  assert.ok(!JSON.stringify(found).includes("preserve"));
  await install("other.mythology");
  assert.equal((await library()).records[0]?.entry, undefined);
  await install();
  const restored = await library();
  assert.equal(restored.types.length, 4);
  assert.deepEqual(restored.records[0]?.entry, river);
  const change = await stageSheet(store, gate, { id: first.id, type: deity, base: restored.base,
    revision: restored.types.find(row => row.type === deity)!.revision, entry: { ...river, title: "Moon" } }, { source: "form" });
  await accept(change.id);
  const saved = (await readExtensionData(dir)).document.records[0]!;
  assert.equal(saved.id, first.id);
  assert.deepEqual(saved.payload["future"], { key: "preserve" });
  const current = await readExtensionData(dir);
  current.document.records[0]!.dataVersion = 2;
  await store.commit({ kind: "fixture", source: "test", files: [{ path: "extension-data.json", action: "replace",
    content: JSON.stringify(current.document), baseHash: current.hash }] });
  const newer = await library();
  assert.equal(newer.records[0]?.entry, undefined);
  await assert.rejects(stageSheet(store, gate, { id: first.id, type: deity, base: newer.base,
    revision: restored.types.find(row => row.type === deity)!.revision, entry: river }, { source: "form" }), /matching pack/);
  assert.equal((await library()).base, newer.base);
});
