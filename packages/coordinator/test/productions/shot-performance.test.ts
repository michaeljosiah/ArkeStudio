import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assembleBoardPrompt,
  compilePasses,
  newId,
  orderedShots,
  planScene,
  promptFor,
  SceneRecordSchema,
  type BenchSession,
  type ManifestModel,
  type ModelManifest,
  type Scene,
  type Shot,
  type WorldBundle,
} from "@arke-studio/contracts";
import { planBenchDispatch } from "../../src/bench/service.js";
import { prepareBenchSubject } from "../../src/bench/subject.js";
import { compilePromptInspection } from "../../src/productions/prompt-tools.js";
import { applySceneCommand, sceneCommandFrom } from "../../src/productions/scene-commands.js";
import { carriesShotPerformance, SHOT_PERFORMANCE_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatTargetReads } from "../../src/world-chat/target-reads.js";
import { SUPPORTED_SCHEMA_VERSION } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";

/**
 * A shot says how it is acted (issue 3449; SPEC-012, SPEC-019 R-5c).
 *
 * Midnight Kitchen, a feature's third chapter, was seventy-five shots that said where hands stayed
 * and who held a look, and nothing of what anyone wanted or felt; its takes stood still. A shot
 * now carries a performance note, and these send the fixture's scene 4 through each way a clip is
 * made, for real, to see the note arrive in what the model is sent.
 */

const CLOCK = () => "2026-12-01T12:00:00.000Z";
const PRODUCTION = "saltlight";
const NOTE = "Maren wants to be wrong: her grip eases on \"first\", then her head comes up and she stops breathing to listen";

/** Wan 3.0's shape on Higgsfield: nine pictures, a board of shots, its own citation syntax. */
const WAN: ManifestModel = {
  id: "wan-test",
  provider: "higgsfield",
  capability: "video",
  displayName: "Wan Test",
  accepts: { referenceImages: 9, startFrame: false, endFrame: false },
  limits: {
    maxDurationSec: 30,
    durations: Object.fromEntries(Array.from({ length: 29 }, (_, i) => [String(i + 2), String(i + 2)])),
    soundChoice: true,
    aspects: ["16:9"],
    referenceSyntax: "wan3",
  },
  pricing: { kind: "perSecond", microUsdPerSecond: 100_000 },
  family: "wan",
};
const MANIFEST = { manifestVersion: 1, generated: "2026-12-01", models: [WAN] } satisfies ModelManifest;
const reader = { read: async () => ({ hash: "sha256:deadbeefdeadbeef" }), durationSec: async () => 9 };

/** Scene 4's opening shot at the rail, played, and the lamps answering, with nobody in it. */
function shots(a: Partial<Shot> = {}): Shot[] {
  return [
    { id: "sh_12", number: 12, title: "She hears it first", description: "@maren-kest grips the rail of @the-vigil, head tilted. She hears it first.", durationSec: 4,
      camera: "medium close-up, handheld", performance: NOTE, beats: [{ span: "0–2s", text: "her grip eases" }], ...a },
    { id: "sh_13", number: 13, title: "The lamps", description: "The green-white lamps of @the-vigil flare and settle, one by one, down the rail.", durationSec: 6 },
  ];
}

async function fixture(): Promise<WorldBundle> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
  const bundle = structuredClone(store.getBundle());
  await store.close();
  return bundle;
}

function worldWith(bundle: WorldBundle, sceneShots: Shot[]): { world: WorldBundle; scene: Scene } {
  const world = structuredClone(bundle);
  const production = world.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
  production.meta = { ...production.meta, models: { video: WAN.id } };
  const scene: Scene = {
    id: "sc_04", number: 4, slug: "the-verse-rises", title: "The verse rises", status: "draft", version: 2,
    inherits: { location: "the-vigil", timeOfDay: "night" }, shots: sceneShots,
  };
  production.scenes = production.scenes.map((candidate) => (candidate.id === "sc_04" ? scene : candidate));
  return { world, scene };
}

function compiled(world: WorldBundle, scene: Scene, mode: "per-shot" | "whole-scene") {
  const plan = planScene({ world: world.meta, sheets: world.sheets, kits: world.referenceKits, scene, selections: {}, model: WAN, productionId: PRODUCTION, aspect: "16:9" }, mode);
  return compilePasses({ productionId: PRODUCTION, scene, plan, model: WAN, world });
}

type Prefill = Extract<Awaited<ReturnType<typeof prepareBenchSubject>>, { ok: true }>["prefill"];
/** A Bench prefill opened as the session the Bench and Arke's card both dispatch from. */
function session(prefill: Prefill): BenchSession {
  return {
    schemaVersion: 1,
    id: "sess_01J8F3K2QW9VZX4N7M0RTYB6HC",
    ...prefill,
    tokenRegistry: prefill.references,
    subjectTokens: prefill.references.map((reference) => reference.token),
    nextToken: { image: 9, audio: 1, video: 1 },
    nextTake: 1,
    takes: [],
    createdAt: CLOCK(),
    updatedAt: CLOCK(),
  } as BenchSession;
}

describe("a shot's performance note in what a clip is made from (issue 3449)", () => {
  it("is sent with one shot's clip, after the camera and ahead of its timed rows, and with no other shot", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const [first, second] = compiled(world, scene, "per-shot");
    const prompt = String(first!.params.prompt);
    assert.ok(prompt.includes(`Performance: ${NOTE}. Shot timing 0–2s: her grip eases.`), prompt);
    assert.ok(prompt.indexOf("medium close-up, handheld") < prompt.indexOf("Performance:"), "the camera, then how it is played");
    assert.ok(prompt.indexOf("grips the rail of The Vigil") < prompt.indexOf("Performance:"), "and after what happens");
    assert.ok(!String(second!.params.prompt).includes("Performance:"), "a shot with no note says nothing of one");
  });

  it("is sent in its own shot's row of a whole-scene pass", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const [pass] = compiled(world, scene, "whole-scene");
    const [one, two] = String(pass!.params.prompt).split("[shot 13 · 6s]");
    assert.ok(one!.includes("[shot 12 · 4s]") && two !== undefined, "one row a shot");
    assert.ok(one!.includes(`Performance: ${NOTE}. Shot timing 0–2s: her grip eases.`), one);
    assert.ok(!two!.includes("Performance:"), two);
  });

  it("is in a board's brief, in what the Bench sends, and in Inspect request", async () => {
    const { world } = worldWith(await fixture(), shots());
    const prepared = await prepareBenchSubject(world, { productionId: PRODUCTION, sceneId: "sc_04",
      subject: { kind: "board", memberShotIds: ["sh_12", "sh_13"] }, settings: null, manifest: MANIFEST, sources: reader });
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    const brief = prepared.prefill.composer.brief;
    const [one, two] = brief.split("Hard cut at 4.0 seconds.");
    assert.ok(one!.includes(`Performance: ${NOTE}.`), brief);
    assert.ok(!two!.includes("Performance:"), "each shot's own, on Wan's clock as on a pass's");
    const options = { worldId: world.meta.worldId, requestId: "board", at: CLOCK() };
    const dispatched = planBenchDispatch(session(prepared.prefill), world, MANIFEST, options);
    assert.ok(dispatched.ok, dispatched.ok ? "" : dispatched.reason);
    if (!dispatched.ok) return;
    assert.ok(String(dispatched.inputs[0]!.params.prompt).includes(`Performance: ${NOTE}.`), "the request as sent");
    const inspected = compilePromptInspection(session(prepared.prefill), world, MANIFEST, options, "generator-draft", "sess_01J8F3K2QW9VZX4N7M0RTYB6HC");
    assert.ok(inspected.prompt.includes(`Performance: ${NOTE}.`), "and as Inspect request shows it");
  });

  it("is in one shot's clip on the Bench, and never in its still", async () => {
    const { world } = worldWith(await fixture(), shots());
    const open = (mode: "image" | "video") => prepareBenchSubject(world, { productionId: PRODUCTION, sceneId: "sc_04",
      subject: { kind: "shot", shotId: "sh_12" }, mode, settings: null, manifest: MANIFEST, sources: reader });
    const clip = await open("video"), still = await open("image");
    assert.ok(clip.ok && still.ok);
    if (!clip.ok || !still.ok) return;
    assert.ok(clip.prefill.composer.brief.includes(`Performance: ${NOTE}.`), clip.prefill.composer.brief);
    // What a body does on which words is a change, and one still cannot play a change.
    assert.ok(!still.prefill.composer.brief.includes("Performance"), still.prefill.composer.brief);
    const { scene } = worldWith(world, shots());
    const sheet = assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene, shots: orderedShots(scene), aspect: "16:9" });
    assert.ok(!sheet.includes("Performance"), "nor in a board's sheet of stills");
  });

  it("leaves a prompt written by hand its own words", async () => {
    const written = shots({ promptOverride: { text: "Maren at the rail, written by hand.", capability: "video", sheetVersions: {} } });
    const { world, scene } = worldWith(await fixture(), written);
    const body = promptFor(world.meta, world.sheets, scene, orderedShots(scene)[0]!, undefined, undefined, "video");
    assert.deepEqual(body, { text: "Maren at the rail, written by hand.", overridden: true });
    const [pass] = compiled(world, scene, "whole-scene");
    assert.ok(!String(pass!.params.prompt).includes("Performance:"), "nothing generated is merged into it");
  });
});

describe("a shot's performance note as a command, on disk and for Arke (issue 3449)", () => {
  async function open(): Promise<{ store: WorldStore; dir: string }> {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    return { store, dir };
  }
  const base = { productionId: PRODUCTION, sceneFile: "04-the-verse-rises", sceneId: "sc_04" };
  const onDisk = async (dir: string) => SceneRecordSchema.parse(JSON.parse(await readFile(join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json"), "utf8")));
  const noteOf = async (dir: string, shotId: string) => orderedShots(await onDisk(dir)).find((shot) => shot.id === shotId)!.performance;

  it("is written on a shot, read back by Arke with the shot, and cleared", async () => {
    const { store, dir } = await open();
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { performance: NOTE } } });
    assert.equal(await noteOf(dir, "sh_12"), NOTE);
    assert.equal(await noteOf(dir, "sh_13"), undefined, "one shot, not the scene");

    // Arke reads a scene's shots whole, so the note is in what it reads before it writes the next.
    const lease = new QueryLeaseRegistry(() => WORLD_ID).mint({ worldId: WORLD_ID, conversationId: newId("cv"), runId: newId("run") });
    const page = await new WorldChatTargetReads().call(lease, store.getBundle(), "get_scene_shots", { productionId: PRODUCTION, sceneId: "sc_04" });
    const read = page.result.items as Array<{ id: string; performance?: string }>;
    assert.equal(read.find((shot) => shot.id === "sh_12")!.performance, NOTE);

    // A new shot carries its note from the start.
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "insert-shot", at: { after: "sh_12" },
      shot: { title: "She turns", description: "@maren-kest turns from the rail.", performance: "Maren wants to tell someone: she is moving before she has decided to." } } });
    const inserted = orderedShots(await onDisk(dir))[1]!;
    assert.equal(inserted.performance, "Maren wants to tell someone: she is moving before she has decided to.");

    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: sceneCommandFrom({ kind: "edit-shot", shotId: "sh_12", change: {}, clear: ["performance"] }) });
    assert.equal(await noteOf(dir, "sh_12"), undefined);
  });

  it("raises the world past builds that would drop the scene, with the first note written", async () => {
    const { store, dir } = await open();
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { durationSec: 5 } } });
    assert.ok(store.getBundle().meta.schemaVersion < SHOT_PERFORMANCE_SCHEMA_VERSION, "a scene write with no note leaves it");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { performance: NOTE } } });
    assert.equal(store.getBundle().meta.schemaVersion, SHOT_PERFORMANCE_SCHEMA_VERSION);
    assert.equal(JSON.parse(await readFile(join(dir, "world.json"), "utf8")).schemaVersion, SHOT_PERFORMANCE_SCHEMA_VERSION);
    assert.ok(SHOT_PERFORMANCE_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
  });

  it("reads a world from before the note as it always did", async () => {
    const { store, dir } = await open();
    // The fixture's scenes were written before the field: nothing to raise, nothing to fill in.
    assert.ok(store.getBundle().meta.schemaVersion < SHOT_PERFORMANCE_SCHEMA_VERSION);
    const raw = await readFile(join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json"), "utf8");
    assert.equal(carriesShotPerformance(raw), false);
    assert.ok(orderedShots(SceneRecordSchema.parse(JSON.parse(raw))).every((shot) => shot.performance === undefined));
    // An empty note is still the key an older build refuses, so it raises as words do.
    const empty = JSON.parse(raw) as { flow?: { nodes: Array<{ kind: string; shot?: Record<string, unknown> }> }; shots?: Array<Record<string, unknown>> };
    const first = empty.shots?.[0] ?? empty.flow!.nodes.find((node) => node.kind === "shot")!.shot!;
    first["performance"] = "";
    assert.equal(carriesShotPerformance(JSON.stringify(empty)), true);
  });
});
