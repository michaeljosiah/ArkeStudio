import assert from "node:assert/strict";
import { it } from "node:test";
import { ExtensionToolSchema, qualifiedToolId, wireToolName } from "@arke-studio/contracts";
import { ToolGrants } from "../../src/extensions/tools.js";
import { createChapter, saveChapter } from "../../src/productions/ops.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

const tool = ExtensionToolSchema.parse({ id: "cost", target: "continuity-pair-v1", access: "read",
  when: "magic", expect: "toll" });
const source = { packageId: "writer.rules", version: "1.0.0", tool, current: async () => true };
const name = wireToolName(source.packageId, tool.id);
const productionId = "the-ledger-of-nights";

it("has reversible qualified names and rejects unbounded or active metadata", () => {
  assert.equal(name, "ext_writer_rules_cost");
  assert.equal(qualifiedToolId(name), "writer.rules/cost");
  assert.equal(qualifiedToolId("get_chapter"), null);
  assert.notEqual(name, wireToolName("other.rules", "cost"));
  assert.throws(() => wireToolName("writer.rules", "a".repeat(60)));
  for (const bad of [{ access: "write" }, { when: "a\nb" }, { expect: "*.*" }, { endpoint: "https://example.org" }])
    assert.equal(ExtensionToolSchema.safeParse({ ...tool, ...bad }).success, false);
});

it("pins each grant to a world, audience and lease and returns only bounded advice", async () => {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const file = await createChapter(store, productionId, { title: "Candle", order: 30 });
  await saveChapter(store, productionId, file, "A magic candle.");
  const args = { productionId, chapterId: "candle" };
  const scope = { worldId: store.worldId };
  const grants = new ToolGrants();
  const earlier = grants.lease(store, "arke");
  grants.allow(store, "agent:one", source);
  const lease = grants.lease(store, "agent:one");
  assert.equal(lease.list()[0]!.name, name);
  assert.deepEqual(grants.lease(store, "agent:two").list(), []);
  assert.deepEqual(grants.lease(store, "arke").list(), []);
  assert.deepEqual((await lease.check(name, args, scope)).result,
    { identity: "writer.rules/cost@1.0.0", advisory: true, outcome: "review", ...args });
  await assert.rejects(lease.check(name, { ...args, extra: 1 }, scope));
  await assert.rejects(lease.check(name, args, { ...scope, productionId: "another" }));
  await assert.rejects(lease.check(name, args, { worldId: "elsewhere" }));
  grants.allow(store, "arke", source);
  assert.deepEqual(earlier.list(), []);
  grants.release("one");
  grants.allow(store, "agent:one", source);
  await assert.rejects(lease.check(name, args, scope));
  assert.deepEqual(lease.list(), []);
  await saveChapter(store, productionId, file, "A MAGIC candle and a toll.");
  const arke = grants.lease(store, "arke");
  assert.equal((await arke.check(name, args, scope)).result.outcome, "both-present");
  grants.allow(store, "agent:one", { ...source, version: "x".repeat(600) });
  await assert.rejects(grants.lease(store, "agent:one").check(name, args, scope), /too large/);
  grants.allow(store, "agent:one", { ...source, current: async () => { grants.release("one"); return true; } });
  await assert.rejects(grants.lease(store, "agent:one").check(name, args, scope));
  await store.close();
  assert.deepEqual(arke.list(), []);
});
