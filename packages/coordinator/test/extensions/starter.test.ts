import assert from "node:assert/strict";
import { buildSheetContent } from "../../src/sheets/authoring.js";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { ExtensionRegistry } from "../../src/extensions/registry.js";
import { starterProposal } from "../../src/extensions/starter.js";
import { ExtensionStore } from "../../src/extensions/store.js";
import { ProposalManager } from "../../src/gate/proposals.js";
import { writeZip } from "../../src/productions/zip.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

async function fixture(empty = false) {
  const root = await tempDir("arke-starter-");
  const source = join(root, "sample.arke-extension");
  const data = await readFile(new URL("../../../../docs/extensions/starter/extension.json", import.meta.url));
  await writeFile(source, await writeZip([{ name: "extension.json", data }]));
  const registry = new ExtensionRegistry(new ExtensionStore(root));
  const plan = await registry.store.preview(source);
  await registry.store.install(source, plan.pack.digest, null);
  await registry.refresh();
  const provider = new FsWorldProvider(root);
  closeOnCleanup(() => provider.close());
  const dir = empty ? join(root, "worlds", (await provider.createWorld({ name: "River" })).slug) : await makeTempWorld();
  const store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close().catch(() => {}));
  const gate = new ProposalManager(store);
  const row = registry.snapshot().packages[0]!;
  assert("hasStarter" in row && row.hasStarter);
  const input = { id: row.id, revision: row.revision, worldId: store.worldId };
  const preview = await starterProposal(store, gate, registry, { kind: "preview-starter", ...input }, () => true);
  assert(preview.status === "starter");
  const command = { ...input, kind: "stage-starter" as const, base: preview.base,
    sheets: preview.starter.sheets.map(sheet => sheet.id) };
  const apply = () => starterProposal(store, gate, registry, command, () => true);
  return { store, gate, registry, preview, command, row, apply };
}

it("lands a linked starter in one reviewed change and keeps native edits without the pack", async () => {
  const { store, gate, registry, command, row, apply } = await fixture(true);
  assert.equal((await starterProposal(store, gate, registry, { ...command, sheets: ["river-keeper"] }, () => true)).status, "failed");
  const proposal = await apply();
  assert(proposal.status === "staged");
  assert.equal(store.getBundle().sheets.length, 0);
  assert.equal((await apply()).status, "failed");
  assert.equal((await gate.listOpen()).length, 1);
  await gate.discard(proposal.proposalId);
  assert.equal(store.getBundle().sheets.length, 0);
  const accepted = await apply();
  assert(accepted.status === "staged");
  assert.equal((await gate.accept(accepted.proposalId)).status, "accepted");
  assert.equal(store.getBundle().sheets.length, 2);
  assert.equal((await apply()).status, "failed");
  const edit = await gate.stageSheetEdit("characters/river-keeper.md", "Change oath",
    [{ heading: "Essence", body: "My own oath." }], "form");
  assert.equal((await gate.accept(edit.id)).status, "accepted");
  await registry.store.change(row.id, row.revision, "disable");
  await registry.refresh();
  assert.equal((await apply()).status, "failed");
  await store.close();
  const copy = join(await tempDir("arke-another-pc-"), "River");
  await cp(store.dir, copy, { recursive: true });
  const reopened = await WorldStore.open(copy);
  closeOnCleanup(() => reopened.close());
  const keeper = reopened.getBundle().sheets.find(sheet => sheet.id === "river-keeper");
  assert.deepEqual(keeper?.links, ["forgotten-ford"]);
  assert.equal(keeper?.sections[0]?.body, "My own oath.");
  await assert.rejects(readFile(join(copy, "extension-data.json")), { code: "ENOENT" });
});

it("adds prose guidance to a populated story without overwriting its other sheets", async () => {
  const { store, gate, registry, command, preview } = await fixture();
  const productionId = "the-ledger-of-nights";
  assert(preview.stories.some(row => row.id === productionId && !row.occupied));
  const before = store.getBundle().sheets.length;
  const staged = await starterProposal(store, gate, registry, { ...command, productionId }, () => true);
  assert(staged.status === "staged");
  assert.equal((await gate.accept(staged.proposalId)).status, "accepted");
  assert.equal(store.getBundle().sheets.length, before + 2);
  assert.equal(store.getBundle().productions.find(p => p.meta.id === productionId)?.proseStyle?.tense, "past");
});

it("detects a proposed sheet with a different ID and the same name before and after preview", async () => {
  const { store, gate, registry, command, apply } = await fixture(true);
  const content = buildSheetContent({ id: "guardian", name: "River KEEPER", type: "character",
    status: "sketch", sections: { Essence: "A ferryman" }, date: store.now().slice(0, 10) });
  const pending = await gate.stage({ kind: "worldbuilding", source: "form", summary: "Another keeper",
    targets: [{ path: "characters/guardian.md", content, expectedBaseHash: null }] });
  assert.equal((await apply()).status, "failed");
  const fresh = await starterProposal(store, gate, registry, { kind: "preview-starter", id: command.id,
    revision: command.revision, worldId: command.worldId }, () => true);
  assert(fresh.status === "starter");
  assert.equal(fresh.conflicts[0]?.id, "river-keeper");
  assert.equal((await starterProposal(store, gate, registry, { ...command, base: fresh.base }, () => true)).status, "failed");
  await gate.discard(pending.id);
  assert.equal((await apply()).status, "staged");
});

it("refuses a stale world or lost ownership before staging", async () => {
  const { store, gate, registry, command, apply } = await fixture();
  const before = await gate.listOpen();
  assert.equal((await starterProposal(store, gate, registry, command, () => false)).status, "failed");
  await rm(join(store.dir, "world.lock"));
  await assert.rejects(apply(), /ownership lost/);
  assert.deepEqual(await gate.listOpen(), before);
});
