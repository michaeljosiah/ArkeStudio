import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { SceneRecordSchema, type ProductionCardPreview } from "@arke-studio/contracts";
import { applySceneCommand } from "../../src/productions/scene-commands.js";
import { carriesSceneScore, carriesScoreSpots, previewCarriesSceneScore, previewCarriesScoreSpots, previewCarriesScoreWordLink,
  SCENE_SCORE_SCHEMA_VERSION, SCENE_SCORE_SPOTS_SCHEMA_VERSION, SCORE_WORD_LINK_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { SUPPORTED_SCHEMA_VERSION } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/**
 * A scene's Score as a record (epic 3511, slice 2; SPEC-012 R-8 as amended): written by its one
 * scene command, on the scene's own file beside the script and shots it directs, and raising the
 * world past the builds that would drop a scene carrying it.
 */

const CLOCK = () => "2026-12-07T12:00:00.000Z";
const PRODUCTION = "saltlight";
const base = { productionId: PRODUCTION, sceneFile: "04-the-verse-rises", sceneId: "sc_04" };

async function open(): Promise<{ store: WorldStore; dir: string }> {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir, { clock: CLOCK });
  closeOnCleanup(() => store.close());
  return { store, dir };
}
const file = (dir: string) => join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json");
const onDisk = async (dir: string) => SceneRecordSchema.parse(JSON.parse(await readFile(file(dir), "utf8")));

describe("a scene's Score on disk (epic 3511)", () => {
  it("raises the world on the first spoken link, preserves it on reload and restores take time on unlink", async () => {
    const dir = await makeTempWorld();
    await writeFile(file(dir), JSON.stringify({ ...await onDisk(dir), script: { blocks: [
      { id: "blk_stop", kind: "action", text: "She stops." },
      { id: "blk_wait", kind: "dialogue", speaker: "maren-kest", text: "Wait." },
    ] } }));
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    const effect = { lane: "effect" as const, takeId: "tk_01J8E0000000000000000000T1", what: "Knock", atSec: .25 };
    const link = async (followWord: string | null) => applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version,
      command: { kind: "set-score", score: { spots: { sp_knock: { ...effect, followWord } } } } });
    await assert.rejects(link("blk_stop"), /spoken line/);
    assert.ok(store.getBundle().meta.schemaVersion < SCORE_WORD_LINK_SCHEMA_VERSION);
    await link("blk_wait");
    await store.reload();
    const scene = await onDisk(dir);
    assert.equal(scene.score?.spots?.[0]?.followWord, "blk_wait");
    assert.equal(store.getBundle().meta.schemaVersion, SCORE_WORD_LINK_SCHEMA_VERSION);
    assert.ok(previewCarriesScoreWordLink({ kind: "scene", before: scene, after: scene } as ProductionCardPreview));
    await link(null);
    assert.deepEqual((await onDisk(dir)).score?.spots, [{ id: "sp_knock", ...effect, by: "person" }]);
    assert.equal(store.getBundle().meta.schemaVersion, SCORE_WORD_LINK_SCHEMA_VERSION);
  });

  it("is written by set-score, raises the world past builds that would drop the scene, and is cleared", async () => {
    const { store, dir } = await open();
    assert.ok(store.getBundle().meta.schemaVersion < SCENE_SCORE_SCHEMA_VERSION, "a world from before it");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "set-score", score: {
      goingIn: "The bells have stopped. Maren has not slept.",
      people: { "maren-kest": { want: "to be wrong", hide: "that she heard it first" } },
      locks: [{ kind: "light", text: "The lamp in her hand, the only light" }],
    } } });
    const written = await onDisk(dir);
    assert.equal(written.score?.goingIn, "The bells have stopped. Maren has not slept.");
    assert.deepEqual(written.score?.locks, [{ kind: "light", text: "The lamp in her hand, the only light" }]);
    assert.equal(store.getBundle().meta.schemaVersion, SCENE_SCORE_SCHEMA_VERSION);
    assert.equal(JSON.parse(await readFile(join(dir, "world.json"), "utf8")).schemaVersion, SCENE_SCORE_SCHEMA_VERSION);
    assert.ok(SCENE_SCORE_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
    assert.ok(written.version > 2, "the scene versions on the write");
    // The client sees it in the bundle as it is on disk.
    assert.equal(store.getBundle().productions.find((one) => one.meta.id === PRODUCTION)!.scenes.find((one) => one.id === "sc_04")!.score?.goingIn,
      "The bells have stopped. Maren has not slept.");

    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "set-score", score: { goingIn: null, people: { "maren-kest": null }, locks: null } } });
    assert.equal((await onDisk(dir)).score, undefined, "an emptied Score leaves no field behind");
  });

  it("refuses a stave for a line the scene's script does not hold, and writes nothing", async () => {
    const { store, dir } = await open();
    const before = await readFile(file(dir), "utf8");
    await assert.rejects(
      applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "set-score", score: { lines: { blk_gone: { playing: "to go" } } } } }),
      /blk_gone is not a line of this scene's script/,
    );
    assert.equal(await readFile(file(dir), "utf8"), before);
    assert.ok(store.getBundle().meta.schemaVersion < SCENE_SCORE_SCHEMA_VERSION, "a refused write raises nothing");
  });

  it("reads a scene from before the Score as it always did, and knows one that carries it", async () => {
    const { dir } = await open();
    const raw = await readFile(file(dir), "utf8");
    assert.equal(carriesSceneScore(raw), false);
    assert.equal(carriesSceneScore(JSON.stringify({ ...JSON.parse(raw), score: {} })), true, "an empty Score is still the key an older build refuses");
    const scene = JSON.parse(raw);
    const preview: ProductionCardPreview = { kind: "scene", before: scene, after: { ...scene, score: { goingIn: "Quiet." } } } as ProductionCardPreview;
    assert.equal(previewCarriesSceneScore(preview), true, "a card proposing one raises the world before it is kept");
    assert.equal(previewCarriesSceneScore({ kind: "scene", before: scene, after: scene } as ProductionCardPreview), false);
  });

  it("writes a spotted sound in its take's own seconds, raising the world past builds before spots, and clears it (turn 294)", async () => {
    const { store, dir } = await open();
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "set-score", score: { goingIn: "Quiet." } } });
    assert.equal(store.getBundle().meta.schemaVersion, SCENE_SCORE_SCHEMA_VERSION, "a Score with no spots raises only as far as the Score");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "set-score", score: {
      spots: { "sp_crack": { lane: "effect", takeId: "tk_01J8E0000000000000000000T1", atSec: 4.25, what: "Plastic bottle cracks in his fist", loud: "loud" } },
    } } });
    assert.deepEqual((await onDisk(dir)).score?.spots, [{ id: "sp_crack", lane: "effect", takeId: "tk_01J8E0000000000000000000T1", atSec: 4.25, what: "Plastic bottle cracks in his fist", loud: "loud", by: "person" }]);
    assert.equal(store.getBundle().meta.schemaVersion, SCENE_SCORE_SPOTS_SCHEMA_VERSION);
    assert.ok(SCENE_SCORE_SPOTS_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "set-score", score: { spots: { "sp_crack": null } } } });
    assert.equal((await onDisk(dir)).score?.spots, undefined, "the last spot taken away leaves no field behind");
    const raw = await readFile(file(dir), "utf8");
    assert.equal(carriesScoreSpots(raw), false);
    const scene = JSON.parse(raw);
    assert.equal(carriesScoreSpots(JSON.stringify({ ...scene, score: { spots: [] } })), true, "an empty list is still the key an older build refuses");
    const spotted = { ...scene, score: { spots: [{ id: "sp_room", lane: "room", takeId: "tk_01J8E0000000000000000000T1", atSec: 0, what: "Creek at night", by: "arke" }] } };
    assert.equal(previewCarriesScoreSpots({ kind: "scene", before: scene, after: spotted } as ProductionCardPreview), true, "Arke's spotting card raises the world before it is kept");
    assert.equal(previewCarriesScoreSpots({ kind: "scene", before: scene, after: scene } as ProductionCardPreview), false);
  });
});
