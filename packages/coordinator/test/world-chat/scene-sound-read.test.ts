import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { newId, orderedShots, seedStoryPictureTimeline, type WorldBundle } from "@arke-studio/contracts";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatTargetReads } from "../../src/world-chat/target-reads.js";
import { currentWorldObservation } from "../../src/world-chat/actions.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

/*
 * get_scene_sound (design turn 294, step 3): the Sound board Arke spots a scene from, read from the
 * same records the Sound view draws, and fenced so a card that cites it is checked again on both the
 * scene and the cut.
 */

const lease = () => new QueryLeaseRegistry(() => WORLD_ID).mint({ worldId: WORLD_ID, conversationId: newId("cv"), runId: newId("run") });
const args = { productionId: "saltlight", sceneId: "sc_04" };

async function opened(): Promise<WorldStore> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => "2026-12-18T12:00:00.000Z" });
  // The closer, not the store: an open WorldStore holds SQLite open and hangs the runner.
  closeOnCleanup(() => store.close());
  return store;
}

/** The world with the production's story laid out as its cut, and the scene's spots set. */
function cut(bundle: WorldBundle, spots: unknown[] = []): WorldBundle {
  return { ...bundle, productions: bundle.productions.map((production) => production.meta.id !== "saltlight" ? production : {
    ...production,
    timeline: { status: "ready" as const, timeline: seedStoryPictureTimeline(production) },
    scenes: production.scenes.map((scene) => scene.id !== "sc_04" ? scene : { ...scene, score: { ...scene.score, spots } }),
  }) } as WorldBundle;
}

describe("get_scene_sound", () => {
  it("says a scene the cut does not play has nothing to spot, on a fence the card check reads the same", async () => {
    const store = await opened();
    const read = (await new WorldChatTargetReads().call(lease(), store.getBundle(), "get_scene_sound", args)).result;
    assert.deepEqual(read.items, [{ onCut: false, spots: 0 }]);
    assert.equal(read.target.id, "saltlight:sc_04:sound");
    const now = currentWorldObservation(store, read.target.requirement, read.target.id);
    assert.equal(now?.target, read.target.id);
    assert.equal(now?.fence, read.observedRevisionOrDigest, "unchanged, so current");
  });

  it("reads the scene's stretch of the cut shot by shot on its takes' own clocks, and each cue where the cut plays it", async () => {
    const store = await opened();
    const scene = store.getBundle().productions.find((p) => p.meta.id === "saltlight")!.scenes.find((s) => s.id === "sc_04")!;
    // The fixture's first shot plays its accepted take from its start; a take nothing on the cut plays keeps its cue outside.
    const played = "tk_01J8F0000000000000000000B2", unplayed = "tk_01J8E0000000000000000000T1";
    const bundle = cut(store.getBundle(), [
      { id: "sp_bell", lane: "effect", takeId: played, atSec: 2.5, what: "A bell under water", by: "arke" },
      { id: "sp_gone", lane: "effect", takeId: unplayed, atSec: 2, what: "A door", by: "person" },
    ]);
    // One page: a long scene's board is paged as any read is, and Arke follows its cursor.
    const items = (await new WorldChatTargetReads().call(lease(), bundle, "get_scene_sound", { ...args, limit: 50 })).result.items as Array<Record<string, unknown>>;
    const head = items[0] as { onCut: boolean; sec: number; shots: number; lines: number; cues: number; outside: number };
    assert.deepEqual([head.onCut, head.shots, head.cues, head.outside], [true, orderedShots(scene).length, 2, 1]);
    const shots = items.slice(1, 1 + head.shots) as Array<{ n: number; shotId: string; atSec: number; take: unknown }>;
    assert.deepEqual(shots.map((shot) => shot.shotId), orderedShots(scene).map((shot) => shot.id));
    assert.deepEqual(shots[0]!.take, { takeId: played, fromSec: 0, toSec: 4 });
    assert.equal(shots[1]!.take, null, "a shot with no take made plays no take's clock");
    const cues = items.slice(1 + head.shots + head.lines);
    assert.deepEqual(cues, [
      { id: "sp_bell", lane: "effect", takeId: played, atSec: 2.5, what: "A bell under water", by: "arke", sceneAtSec: 2.5 },
      { id: "sp_gone", lane: "effect", takeId: unplayed, atSec: 2, what: "A door", by: "person", outside: true },
    ], "a cue the cut does not play is kept outside it, never dropped");
  });
});
