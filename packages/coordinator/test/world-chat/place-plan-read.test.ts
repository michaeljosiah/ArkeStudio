import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { newId, orderedShots, placePositionKeys, ulid, type ArkeTargetReadPage, type PlacePosition, type WorldBundle } from "@arke-studio/contracts";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { placePlanFence } from "../../src/world-chat/place-plan-read.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { TARGET_READ_TOOLS } from "../../src/world-chat/target-tool-catalog.js";
import { fixtureBundle } from "../index-db/helpers.js";
import { tempDir } from "../tmp.js";

const productionId = "saltlight", sheetId = "the-vigil", sceneId = "sc_04";
const bridge = { name: "Bridge", x: -2, y: 1, z: 0, w: 8, h: 1, d: 4 };
const camera: PlacePosition = { n: 3, name: "Rail", p: [1, 2, 3], l: [-1, 1, 0], focalMm: 50,
  words: { subject: { kind: "set", name: "Bridge" }, size: "wide", angle: "eye", side: "front" } };
let fixture: WorldBundle;
let attachments: WorldChatAttachmentStore;
before(async () => {
  fixture = await fixtureBundle();
  attachments = new WorldChatAttachmentStore(await tempDir("read-place-plan-"));
});

function setUp() {
  const bundle = structuredClone(fixture);
  const film = bundle.productions.find(p => p.meta.id === productionId)!;
  const scene = film.scenes.find(s => s.id === sceneId)!;
  const sheet = bundle.sheets.find(s => s.id === sheetId)!;
  const leases = new QueryLeaseRegistry(() => bundle.meta.worldId);
  const mint = (scope?: string) => leases.mint({ worldId: bundle.meta.worldId, conversationId: newId("cv"), runId: newId("run"),
    ...(scope ? { productionId: scope } : {}) });
  const lease = mint(productionId);
  const retrieval = new WorldChatRetrieval({ leases, getBundle: () => bundle, getIndex: () => null, attachments, findAttachment: async () => null });
  const read = async (args: Record<string, unknown> = {}, token = lease.token) => {
    const { result, receipt } = await retrieval.call(token, "get_place_plan", { productionId, sheetId, ...args });
    return { page: result as ArkeTargetReadPage, receipt };
  };
  return { bundle, film, scene, sheet, mint, read };
}

describe("get_place_plan", () => {
  it("reads an existing location by sheet alone and adds only the named scene's cast and shot uses when asked", async () => {
    const { bundle, scene, sheet, read } = setUp();
    const take = newId("tk"), acceptedAt = "2026-12-09T10:00:00Z";
    const picture = { aspect: "16:9", sourceTakeId: take, acceptedAt, file: "takes/saved.png", setVersion: 2,
      camera: { p: camera.p, l: camera.l, focalMm: camera.focalMm } };
    bundle.placePlans = [{ sheetId, version: 4, next: 6, sets: [bridge], positions: [{ ...camera, pictures: [picture] }] }];
    const mark = { sheetId: "maren-kest", x: 0, z: -1 };
    scene.blocking = { version: 1, cast: [mark], sets: [bridge] };
    const [atRail, moved, removed] = orderedShots(scene);
    for (const shot of [atRail!, moved!, removed!]) shot.staging = { position: 3, version: 1, keys: placePositionKeys(camera, shot.durationSec!) };
    moved!.staging!.keys[0]!.focalMm = 60;
    removed!.staging!.position = 2;

    const { page, receipt } = await read();
    assert.deepEqual(receipt.target, { requirement: "place-plan", id: "saltlight:place-plan:the-vigil" });
    assert.equal(receipt.tool, "target-read");
    assert.equal(receipt.status, "complete");
    assert.equal(receipt.complete, true);
    assert.equal(receipt.observedRevisionOrDigest, placePlanFence(bundle, productionId, sheetId));
    assert.deepEqual(page.items, [
      { kind: "place-plan", productionId, sheetId, name: sheet.name, sceneId: null, aspect: "16:9", state: "ready", setVersion: 4,
        setPieces: 1, positions: 1, nextPosition: 6, maxPositions: 24 },
      { kind: "set-piece", index: 0, ...bridge },
      { kind: "camera-position", ...camera, pictures: [{ aspect: "16:9", sourceTakeId: take, acceptedAt, stale: true }] },
    ]);
    const contextual = await read({ sceneId });
    assert.equal(contextual.receipt.target?.id, "saltlight:place-plan:the-vigil:sc_04");
    assert.deepEqual(contextual.page.items.slice(3), [
      { kind: "cast-mark", ...mark },
      { kind: "shot-position", shotId: atRail!.id, number: atRail!.number, n: 3, status: "at-position" },
      { kind: "shot-position", shotId: moved!.id, number: moved!.number, n: 3, status: "nudged" },
      { kind: "shot-position", shotId: removed!.id, number: removed!.number, n: 2, status: "removed" },
    ]);
    bundle.productions.find(p => p.meta.id === productionId)!.scenes = [];
    assert.deepEqual((await read()).page, page, "a place can be read before any scene uses it");
    assert.deepEqual(TARGET_READ_TOOLS.find(t => t.name === "get_place_plan")?.inputSchema.required, ["productionId", "sheetId"]);
  });

  it("names a seedable scene or explains where to build a missing set; it never creates a Plan by reading", async () => {
    const { scene, film, bundle, read } = setUp();
    bundle.placePlans = [];
    film.scenes = [scene];
    scene.blocking = { version: 1, cast: [], sets: [] };
    assert.match(JSON.stringify((await read()).page.items), /No scene in this production has a saved shared set/);
    assert.match(JSON.stringify((await read({ sceneId })).page.items), /This scene has no saved shared set/);
    scene.blocking.sets.push(bridge);
    const bare = await read();
    assert.equal(bare.receipt.complete, true);
    assert.deepEqual(bare.page.items[1], { kind: "seed-scene", sceneId, number: scene.number, title: scene.title, setPieces: 1 });
    const contextual = await read({ sceneId });
    assert.deepEqual(contextual.page.items[1], { kind: "set-piece", index: 0, ...bridge });
    assert.match(JSON.stringify(contextual.page.items[0]), /"state":"uninitialized"/);
    assert.match(JSON.stringify(contextual.page.items[0]), /"nextPosition":1/);
    assert.deepEqual(bundle.placePlans, []);
  });

  it("restricts the read to a production-bound conversation, its world and its locations", async () => {
    const { bundle, sheet, scene, mint, read } = setUp();
    await assert.rejects(read({}, mint().token), /production conversation/);
    await assert.rejects(read({}, mint("another-film").token), /production conversation/);
    for (const args of [{ sheetId: "maren-kest" }, { sheetId: "missing" }, { sceneId: "sc_99" }])
      await assert.rejects(read(args), /location or scene is unavailable/);
    scene.inherits = { ...scene.inherits, location: "another-place" };
    await assert.rejects(read({ sceneId }), /scene is set somewhere else/);
    sheet.production = "another-film";
    await assert.rejects(read(), /location or scene is unavailable/);
    sheet.production = productionId;
    assert.equal((await read()).receipt.complete, true);
    bundle.meta.worldId = ulid();
    await assert.rejects(read(), /no longer the open world/);
  });

  it("pages a large mesh compactly and rejects continuation after camera or mesh changes at the same set version", async () => {
    const { bundle, read } = setUp();
    const vertices: [number, number, number][] = Array.from({ length: 2048 }, (_, n) => [0, n, 0]);
    bundle.placePlans = [{ sheetId, version: 4, next: 4, sets: [{ ...bridge, shape: "mesh", vertices, triangles: [0, 1, 2] }], positions: [structuredClone(camera)] }];
    const first = await read({ limit: 1 });
    assert.equal(first.receipt.complete, false);
    const cursor = first.page.nextCursor;
    const rest = await read({ cursor });
    assert.equal(rest.receipt.complete, true);
    assert.match(JSON.stringify(rest.page.items[0]), /"mesh":\{"vertices":2048,"triangles":1,"digest":/);
    assert.ok(JSON.stringify(rest.page.items[0]).length < 400);
    await assert.rejects(read({ sceneId, cursor }), /different target/);
    const plan = bundle.placePlans[0]!;
    const initial = first.page.observedRevisionOrDigest;
    for (const change of [() => { plan.positions[0]!.name = "Reverse"; }, () => { plan.positions[0]!.p[0] += 1; },
      () => { vertices[0]![0] += 2; }, () => { plan.next += 1; }, () => { plan.positions.pop(); }]) {
      const prior = await read({ limit: 1 });
      change();
      await assert.rejects(read({ cursor: prior.page.nextCursor }), /changed while it was being read/);
    }
    assert.notEqual(placePlanFence(bundle, productionId, sheetId), initial);
    assert.equal(plan.version, 4);
  });
});
