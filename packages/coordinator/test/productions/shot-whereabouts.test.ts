import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { orderedShots, SceneRecordSchema, type Scene, type Shot, type WorldBundle } from "@arke-studio/contracts";
import { applySceneCommand, sceneCommandFrom } from "../../src/productions/scene-commands.js";
import { carriesShotWhereabouts, SHOT_WHEREABOUTS_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { beforeShotNotes } from "../../src/world-chat/before-shot.js";
import { SUPPORTED_SCHEMA_VERSION } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/**
 * Where everyone is at a cut, said by each shot and read before a clip is made (issue 3453;
 * SPEC-012 R-8, SPEC-036).
 *
 * A film's chapter was planned as clips, and one left a woman leaning on a man's arm at the hob
 * while the next opened on her across the room, setting her clutch down at the far end of the
 * island. The jump was in the plan before any clip was made, and nothing compared where one shot
 * leaves everyone with where the next finds them. These read the fixture's scene 4 as a plan, the
 * way a generation card reads it before it asks for approval.
 */

const CLOCK = () => "2026-12-06T12:00:00.000Z";
const PRODUCTION = "saltlight";
const TWO_SHOT = "two-shot across the chart table, handheld";
const AT_THE_RAIL = "@maren-kest at the rail, the lamp in her hand";

/** She is at the rail as one clip ends; the next opens on the two of them at the chart table, one take of it on one two-shot. */
function shots(change: { first?: Partial<Shot>; second?: Partial<Shot>; third?: Partial<Shot> } = {}): Shot[] {
  return [
    { id: "sh_12", number: 12, title: "She hears it", description: "@maren-kest grips the rail of @the-vigil, the lamp in her hand.", durationSec: 4,
      camera: "medium close-up at the rail, handheld", performance: "Maren wants to be wrong: her grip eases on the word.",
      whereabouts: { ends: AT_THE_RAIL }, ...change.first },
    { id: "sh_13", number: 13, title: "She asks", description: "@maren-kest sits across the chart table from @bray-half-hitch, the lamp on the chart.", durationSec: 4,
      camera: TWO_SHOT, performance: "Maren wants him to say it first: she keeps her eyes on him.",
      whereabouts: { opens: "@maren-kest at the chart table below deck, the lamp on the chart\n@bray-half-hitch across the table from her", ends: "@maren-kest at the chart table, leaning in" },
      ...change.second },
    { id: "sh_14", number: 14, title: "He answers", description: "@bray-half-hitch looks up at @maren-kest across the chart table.", durationSec: 4,
      camera: TWO_SHOT, performance: "Bray wants her gone: he answers the chart, not her.",
      whereabouts: { opens: "@maren-kest at the chart table, sitting back" }, ...change.third },
  ];
}

async function fixture(): Promise<WorldBundle> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
  const bundle = structuredClone(store.getBundle());
  await store.close();
  return bundle;
}

function worldWith(bundle: WorldBundle, sceneShots: Shot[]): WorldBundle {
  const world = structuredClone(bundle);
  const production = world.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
  const scene: Scene = {
    id: "sc_04", number: 4, slug: "the-verse-rises", title: "The verse rises", status: "draft", version: 2,
    inherits: { location: "the-vigil", timeOfDay: "night" }, shots: sceneShots,
  };
  production.scenes = production.scenes.map((candidate) => (candidate.id === "sc_04" ? scene : candidate));
  return world;
}

const notes = (world: WorldBundle, shotIds: string[], mode: "image" | "video" = "video") => beforeShotNotes(world, PRODUCTION, "sc_04", shotIds, mode).join("\n");

describe("where everyone is at a cut, read before a clip is made (issue 3453)", () => {
  it("flags a plan whose next clip opens with someone where the last did not leave them, naming who and both places", async () => {
    const world = worldWith(await fixture(), shots());
    assert.match(notes(world, ["sh_13", "sh_14"]), /^Shot 13 before it is made: .*continuity Maren at the rail, the lamp in her hand → at the chart table below deck, the lamp on the chart\.$/m);
    // A still is a frame of the clip it opens; the clip is where the cut is asked for.
    assert.doesNotMatch(notes(world, ["sh_13"], "image"), /continuity/);
  });

  it("leaves a cut marked as a jump, and one that opens on the last frame of the shot before", async () => {
    const jump = worldWith(await fixture(), shots({ second: { whereabouts: { ...shots()[1]!.whereabouts, jump: true } } }));
    assert.doesNotMatch(notes(jump, ["sh_13"]), /continuity/);
    const carried = worldWith(await fixture(), shots({ second: { whereabouts: undefined, continuity: { openOnPrevious: true } } }));
    assert.doesNotMatch(notes(carried, ["sh_13"]), /continuity/, "its picture carries everyone across");
  });

  it("compares a take's shots only at its clip's edge, and a shot made apart at its own", async () => {
    const world = worldWith(await fixture(), shots());
    // 13 and 14 share a set-up and are one take where the card makes both: the cut is before 13, not inside the take.
    const both = notes(world, ["sh_13", "sh_14"]);
    assert.match(both, /^Shot 13 before it is made: .*continuity /m);
    assert.doesNotMatch(both, /^Shot 14 .*continuity/m);
    // Made alone, 14 is a clip of its own, and its opening is held to where 13 ends.
    assert.match(notes(world, ["sh_14"]), /^Shot 14 before it is made: .*continuity Maren at the chart table, leaning in → at the chart table, sitting back\.$/m);
  });

  it("says a cut nobody has stated is not stated, without holding anything for it", async () => {
    const plain = (shot: Shot): Shot => { const { whereabouts: _notes, ...rest } = shot; return rest; };
    const world = worldWith(await fixture(), shots().map(plain));
    assert.match(notes(world, ["sh_13"]), /^Shot 13 before it is made: .*continuity not stated\.$/m);
  });
});

describe("a shot's whereabouts as a command, on disk and in an older world (issue 3453)", () => {
  async function open(): Promise<{ store: WorldStore; dir: string }> {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    return { store, dir };
  }
  const base = { productionId: PRODUCTION, sceneFile: "04-the-verse-rises", sceneId: "sc_04" };
  const onDisk = async (dir: string) => SceneRecordSchema.parse(JSON.parse(await readFile(join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json"), "utf8")));
  const whereabouts = async (dir: string, shotId: string) => orderedShots(await onDisk(dir)).find((shot) => shot.id === shotId)!.whereabouts;

  it("is written on a shot, raises the world past builds that would drop the scene, and is cleared", async () => {
    const { store, dir } = await open();
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { durationSec: 5 } } });
    assert.ok(store.getBundle().meta.schemaVersion < SHOT_WHEREABOUTS_SCHEMA_VERSION, "a scene write with none leaves it");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { whereabouts: { ends: AT_THE_RAIL } } } });
    assert.deepEqual(await whereabouts(dir, "sh_12"), { ends: AT_THE_RAIL });
    assert.equal(store.getBundle().meta.schemaVersion, SHOT_WHEREABOUTS_SCHEMA_VERSION);
    assert.equal(JSON.parse(await readFile(join(dir, "world.json"), "utf8")).schemaVersion, SHOT_WHEREABOUTS_SCHEMA_VERSION);
    assert.ok(SHOT_WHEREABOUTS_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: sceneCommandFrom({ kind: "edit-shot", shotId: "sh_12", change: {}, clear: ["whereabouts"] }) });
    assert.equal(await whereabouts(dir, "sh_12"), undefined);
  });

  it("reads a world from before the notes as it always did", async () => {
    const { store, dir } = await open();
    // The fixture's scenes were written before the field: nothing to raise, nothing filled in.
    assert.ok(store.getBundle().meta.schemaVersion < SHOT_WHEREABOUTS_SCHEMA_VERSION);
    const raw = await readFile(join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json"), "utf8");
    assert.equal(carriesShotWhereabouts(raw), false);
    assert.ok(orderedShots(SceneRecordSchema.parse(JSON.parse(raw))).every((shot) => shot.whereabouts === undefined));
    // An empty note is still the key an older build refuses, so it raises as words do.
    const empty = JSON.parse(raw) as { flow?: { nodes: Array<{ kind: string; shot?: Record<string, unknown> }> }; shots?: Array<Record<string, unknown>> };
    const first = empty.shots?.[0] ?? empty.flow!.nodes.find((node) => node.kind === "shot")!.shot!;
    first["whereabouts"] = {};
    assert.equal(carriesShotWhereabouts(JSON.stringify(empty)), true);
  });
});
