import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  compilePasses,
  orderedShots,
  planScene,
  SceneRecordSchema,
  type BenchSession,
  type ManifestModel,
  type ModelManifest,
  type ReferenceKit,
  type Scene,
  type Shot,
  type WorldBundle,
} from "@arke-studio/contracts";
import { planBenchDispatch } from "../../src/bench/service.js";
import { prepareBenchSubject, subjectSessionReferenceRouting } from "../../src/bench/subject.js";
import { applySceneCommand, sceneCommandFrom } from "../../src/productions/scene-commands.js";
import { SHOT_VIEW_SCHEMA_VERSION } from "../../src/productions/scene-record.js";
import { productionRecord } from "../../src/world-chat/production-record.js";
import { SUPPORTED_SCHEMA_VERSION } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/**
 * A shot names the view of its place it is seen from (issue 3367; SPEC-044 R-18, SPEC-035).
 *
 * The film's next scene is one kitchen seen from its doorway and, in reverse, from the hob: one
 * place with two views. A board sent the place's establishing view for every shot in it, the
 * reverse included, and the model drew the wall behind the camera. These plan the fixture's
 * scene 4 for real, through the planner, the pass compiler and the Bench a board opens on,
 * with The Vigil given three views: the stair (its establishing view), the rail, and night.
 */

const CLOCK = () => "2026-11-29T12:00:00.000Z";
const PRODUCTION = "saltlight";

/** Wan 3.0's shape on Higgsfield: nine pictures, its own citation syntax. */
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

const VIEWS = [
  { id: "lv_stair", name: "From the stair", file: "takes/tk_stair/view.png" },
  { id: "lv_rail", name: "From the rail", file: "takes/tk_rail/view.png" },
  { id: "lv_night", name: "Night", file: "takes/tk_night/view.png" },
];

function vigilKit(): ReferenceKit {
  return {
    sheetId: "the-vigil",
    tiles: [],
    mainPhoto: { file: "main-photo.png", sheetVersion: 2, acceptedAt: "2026-08-01T12:00:00.000Z", source: "upload" },
    locationViews: VIEWS.map((view) => ({
      ...view,
      sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC",
      sheetVersion: 2,
      artDirectionVersion: 1,
      acceptedAt: "2026-08-01T12:00:00.000Z",
      status: "active" as const,
    })),
    establishingViewId: "lv_stair",
    compilations: [{
      file: "location-sheet-abc.png",
      format: "location-sheet",
      sheetVersion: 2,
      tiles: VIEWS.map((view) => view.file),
      compiledAt: "2026-08-01T12:00:00.000Z",
      source: "local",
      accepted: true,
    }],
  };
}

const view = (viewId: string) => ({ view: { location: "the-vigil", viewId } });

/** Scene 4's opening shot at the rail, and its reverse down the rail to the lamps. */
function shots(a: Partial<Shot> = {}, b: Partial<Shot> = {}): Shot[] {
  return [
    { id: "sh_12", number: 12, title: "She hears it first", description: "@maren-kest grips the rail of @the-vigil, head tilted. She hears it first.", durationSec: 4, ...a },
    { id: "sh_13", number: 13, title: "The lamps", description: "The green-white lamps of @the-vigil flare and settle, one by one, down the rail.", durationSec: 6, ...b },
  ];
}

const reader = { read: async () => ({ hash: "sha256:deadbeefdeadbeef" }), durationSec: async () => 9 };

async function fixture(): Promise<WorldBundle> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
  const bundle = structuredClone(store.getBundle());
  await store.close();
  return bundle;
}

/** The fixture with The Vigil's three views and scene 4 holding these shots. */
function worldWith(bundle: WorldBundle, sceneShots: Shot[], kit: ReferenceKit = vigilKit()): { world: WorldBundle; scene: Scene } {
  const world = structuredClone(bundle);
  world.referenceKits = [...world.referenceKits.filter((candidate) => candidate.sheetId !== "the-vigil"), kit];
  const production = world.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
  production.meta = { ...production.meta, models: { video: WAN.id } };
  const scene: Scene = {
    id: "sc_04", number: 4, slug: "the-verse-rises", title: "The verse rises", status: "draft", version: 2,
    inherits: { location: "the-vigil", timeOfDay: "night" }, shots: sceneShots,
  };
  production.scenes = production.scenes.map((candidate) => (candidate.id === "sc_04" ? scene : candidate));
  return { world, scene };
}

function plan(world: WorldBundle, scene: Scene, mode: "per-shot" | "whole-scene", model: ManifestModel = WAN) {
  return planScene({ world: world.meta, sheets: world.sheets, kits: world.referenceKits, scene, selections: {}, model, productionId: PRODUCTION, aspect: "16:9" }, mode);
}

function compiled(world: WorldBundle, scene: Scene, mode: "per-shot" | "whole-scene", model: ManifestModel = WAN) {
  return compilePasses({ productionId: PRODUCTION, scene, plan: plan(world, scene, mode, model), model, world });
}

function board(world: WorldBundle, model: ManifestModel = WAN) {
  return prepareBenchSubject(world, {
    productionId: PRODUCTION,
    sceneId: "sc_04",
    subject: { kind: "board", memberShotIds: ["sh_12", "sh_13"] },
    settings: null,
    manifest: { manifestVersion: 1, generated: "2026-11-29", models: [model] } satisfies ModelManifest,
    sources: reader,
  });
}

/** The board's prefill opened as a Bench session and planned for dispatch, as the Bench and Arke's card do. */
function dispatchBoard(world: WorldBundle, prefill: Extract<Awaited<ReturnType<typeof board>>, { ok: true }>["prefill"], model: ManifestModel = WAN) {
  const session = {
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
  return planBenchDispatch(session, world, { manifestVersion: 1, generated: "2026-11-29", models: [model] }, { worldId: world.meta.worldId, requestId: "board", at: CLOCK() });
}

/**
 * A prefill opened as a Bench session, its route then switched to `model` the way the Bench's
 * picker reroutes a subject's pictures, and planned for dispatch. `active` stands for a person
 * taking pictures off the request by hand.
 */
function dispatchOn(world: WorldBundle, prefill: Extract<Awaited<ReturnType<typeof board>>, { ok: true }>["prefill"], model: ManifestModel, models: ManifestModel[], active?: string[]) {
  const session = {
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
  const routed = subjectSessionReferenceRouting(session, model)!;
  const switched = { ...session, composer: { ...session.composer, provider: model.provider, model: model.id, ...routed, ...(active !== undefined ? { activeTokens: active } : {}) } };
  return planBenchDispatch(switched, world, { manifestVersion: 1, generated: "2026-11-29", models }, { worldId: world.meta.worldId, requestId: "rerouted", at: CLOCK() });
}

const STAIR = "references/the-vigil/takes/tk_stair/view.png";
const RAIL = "references/the-vigil/takes/tk_rail/view.png";

describe("a shot names the view of its place it is seen from (issue 3367)", () => {
  it("a shot and its reverse in one board send both views, labelled, and each shot's line cites its own", async () => {
    const { world, scene } = worldWith(await fixture(), shots(view("lv_stair"), view("lv_rail")));

    // Plan video: the two shots are one pass, and the pass sends both sides of the place.
    const whole = plan(world, scene, "whole-scene");
    assert.equal(whole.passReferences.length, 1, "one board, one clip");
    const vigil = whole.passReferences[0]!.bound.filter((reference) => reference.sheetId === "the-vigil");
    assert.deepEqual(vigil.map((reference) => [reference.file, reference.rolePhrase]), [
      [STAIR, 'location view "From the stair"'],
      [RAIL, 'location view "From the rail"'],
    ]);
    assert.equal(whole.warnings.shotViews, undefined, "nothing to refuse");
    const [pass] = compiled(world, scene, "whole-scene");
    const prompt = String(pass!.params.prompt);
    assert.deepEqual(pass!.params.references, ["references/maren-kest/model-sheet-v4.png", STAIR, RAIL, "references/maren-kest/head-front.png"]);
    assert.ok(prompt.includes('@Image2: The Vigil — location view "From the stair".'), prompt);
    assert.ok(prompt.includes('@Image3: The Vigil — location view "From the rail", same subject as @Image2.'), prompt);
    assert.ok(prompt.includes("[shot 12 · 4s] At The Vigil, as in @Image2 (From the stair). Maren Kest grips the rail"), prompt);
    assert.ok(prompt.includes("[shot 13 · 6s] At The Vigil, as in @Image3 (From the rail). The green-white lamps"), prompt);

    // Render board, and Arke's card, which prepares the same Bench subject.
    const prepared = await board(world);
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    assert.deepEqual(prepared.prefill.references.map((reference) => [reference.token, reference.label]), [
      ["Image 1", "Maren Kest · v5"],
      ["Image 2", "The Vigil · From the stair"],
      ["Image 3", "The Vigil · From the rail"],
    ]);
    assert.deepEqual(prepared.prefill.composer.activeTokens, ["Image 1", "Image 2", "Image 3"]);
    const brief = prepared.prefill.composer.brief;
    assert.ok(brief.includes("Shot 1, 0.0 to 4.0 seconds: At The Vigil, as in @Image 2 (From the stair). Maren Kest grips"), brief);
    assert.ok(brief.includes("Shot 2, 4.0 to 10.0 seconds: At The Vigil, as in @Image 3 (From the rail). The green-white lamps"), brief);
    const dispatched = dispatchBoard(world, prepared.prefill);
    assert.ok(dispatched.ok, dispatched.ok ? "" : dispatched.reason);
    if (!dispatched.ok) return;
    const wire = String(dispatched.inputs[0]!.params.prompt);
    assert.deepEqual(dispatched.inputs[0]!.params.references, ["references/maren-kest/model-sheet-v4.png", STAIR, RAIL]);
    assert.ok(wire.includes('@Image2: The Vigil — location view "From the stair".'), wire);
    assert.ok(wire.includes('@Image3: The Vigil — location view "From the rail", same subject as @Image2.'), wire);
    assert.ok(wire.includes("Shot 1, 0.0 to 4.0 seconds: At The Vigil, as in @Image2 (From the stair)."), wire);
    assert.ok(wire.includes("Shot 2, 4.0 to 10.0 seconds: At The Vigil, as in @Image3 (From the rail)."), wire);
  });

  it("a shot beside a reverse that names no view keeps the place's own picture, and says which it is", async () => {
    const { world, scene } = worldWith(await fixture(), shots({}, view("lv_rail")));
    const [pass] = compiled(world, scene, "whole-scene");
    const prompt = String(pass!.params.prompt);
    // Left out, the model would see only the rail and draw both shots facing it.
    assert.deepEqual((pass!.params.references as string[]).filter((file) => file.includes("the-vigil")), [STAIR, RAIL]);
    assert.ok(prompt.includes("[shot 12 · 4s] At The Vigil, as in @Image2 (From the stair)."), prompt);
    assert.ok(prompt.includes("[shot 13 · 6s] At The Vigil, as in @Image3 (From the rail)."), prompt);
    // Alone, the shot that names no view is sent as it always was.
    const alone = plan(world, scene, "per-shot").shots[0]!.bound.find((reference) => reference.sheetId === "the-vigil")!;
    assert.deepEqual([alone.file, alone.rolePhrase], [STAIR, "location reference — environment and composition"]);
  });

  it("a board whose shots face one way sends that view alone, in place of the establishing view", async () => {
    const { world, scene } = worldWith(await fixture(), shots(view("lv_rail"), view("lv_rail")));
    const [pass] = compiled(world, scene, "whole-scene");
    const references = pass!.params.references as string[];
    assert.deepEqual(references.filter((file) => file.includes("the-vigil")), [RAIL], "one picture of the place, the one both shots face");
    assert.ok(!references.includes(STAIR), "the establishing view stays home");
    const prompt = String(pass!.params.prompt);
    assert.ok(prompt.includes("[shot 12 · 4s] At The Vigil, as in @Image2 (From the rail)."), prompt);
    assert.ok(prompt.includes("[shot 13 · 6s] At The Vigil, as in @Image2 (From the rail)."), prompt);

    // One shot on its own sends its view and no other picture of the place.
    const single = plan(world, scene, "per-shot").shots[1]!;
    assert.deepEqual(single.bound.map((reference) => [reference.file, reference.rolePhrase]), [[RAIL, 'location view "From the rail"']]);
    const prepared = await board(world);
    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    assert.deepEqual(prepared.prefill.references.filter((reference) => reference.sheetId === "the-vigil").map((reference) => reference.label), ["The Vigil · From the rail"]);
  });

  /*
   * A scene that names no view plans byte for byte as it did before views existed. The strings
   * below are what the base of this change (origin/claude/higgsfield-wan3 at a0ffb9268) planned,
   * compiled and briefed for this same scene and kit, compared whole against it when this was
   * written; any later change here is a change to scenes that never asked for a view.
   */
  it("a scene that names no view plans exactly what it planned before", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const room = "SPATIAL LAYOUT\nThe Vigil — A watchtower of black stone at the harbour mouth, ringed by a rail worn smooth by two hundred years of gripping hands. Lamps burn green-white. The waterline never quite agrees with the tide tables.";
    const binding = (lines: string[]) => ["Reference assets, by upload order:", ...lines, "Keep each subject consistent with its own reference images throughout; do not blend subjects or repeat one as another."].join("\n");
    const negatives = "No subtitles. No background music — environmental and action sound only.";

    const whole = plan(world, scene, "whole-scene");
    assert.deepEqual(whole.passReferences[0]!.bound.map((reference) => [reference.file, reference.rolePhrase]), [
      ["references/maren-kest/model-sheet-v4.png", "subject reference — appearance identity"],
      [STAIR, "location reference — environment and composition"],
      ["references/maren-kest/head-front.png", "additional reference for the same subject"],
    ]);
    assert.equal(whole.passReferences[0]!.views, undefined);
    assert.equal(whole.warnings.shotViews, undefined);
    const [pass] = compiled(world, scene, "whole-scene");
    assert.equal(pass!.params.prompt, [
      "One continuous clip: 10s, 16:9, 2 shots. Cut between shots only at the boundaries given below, in that order.",
      binding([
        "@Image1: Maren Kest — subject reference — appearance identity.",
        "@Image2: The Vigil — location reference — environment and composition.",
        "@Image3: Maren Kest — additional reference for the same subject, same subject as @Image1.",
      ]),
      "Maren Kest at The Vigil, night. She hears it first.",
      room,
      "[shot 12 · 4s] Maren Kest grips the rail of The Vigil, head tilted. She hears it first.\n[shot 13 · 6s] The green-white lamps of The Vigil flare and settle, one by one, down the rail.",
      negatives,
    ].join("\n\n"));

    const perShot = compiled(world, scene, "per-shot");
    assert.deepEqual(plan(world, scene, "per-shot").shots.map((entry) => entry.bound.map((reference) => [reference.file, reference.rolePhrase])), [
      [
        ["references/maren-kest/model-sheet-v4.png", "subject reference — appearance identity"],
        [STAIR, "location reference — environment and composition"],
        ["references/maren-kest/head-front.png", "additional reference for the same subject"],
      ],
      [[STAIR, "location reference — environment and composition"]],
    ]);
    assert.equal(perShot[1]!.params.prompt, [
      binding(["@Image1: The Vigil — location reference — environment and composition."]),
      "The Vigil, night. The lamps.",
      room,
      "The green-white lamps of The Vigil flare and settle, one by one, down the rail.",
      negatives,
    ].join("\n\n"));

    const prepared = await board(world);
    assert.ok(prepared.ok);
    if (!prepared.ok) return;
    assert.deepEqual(prepared.prefill.references.map((reference) => [reference.token, reference.label, reference.detail]), [
      ["Image 1", "Maren Kest · v5", "@maren-kest · subject reference — appearance identity"],
      ["Image 2", "The Vigil · v2", "@the-vigil · location reference — environment and composition"],
    ]);
    const brief = [
      "A 10-second scene from a feature film, 16:9: 2 shots joined by 1 hard cut, each at the second given below.",
      "The Vigil, night. Maren Kest — Salt-crusted braids, pale grey eyes, oilskin coat with a bioluminescent thread at the collar. Continuous cast, light and grade across every shot.",
      room,
      "Shot 1, 0.0 to 4.0 seconds: Maren Kest grips the rail of The Vigil, head tilted. She hears it first.",
      "Hard cut at 4.0 seconds.",
      "Shot 2, 4.0 to 10.0 seconds: The green-white lamps of The Vigil flare and settle, one by one, down the rail.",
    ].join("\n\n");
    assert.equal(prepared.prefill.composer.brief, brief);
    const dispatched = dispatchBoard(world, prepared.prefill);
    assert.ok(dispatched.ok);
    if (!dispatched.ok) return;
    assert.equal(dispatched.inputs[0]!.params.prompt, [
      binding(["@Image1: Maren Kest — subject reference — appearance identity.", "@Image2: The Vigil — location reference — environment and composition."]),
      brief,
    ].join("\n\n"));
  });

  it("refuses a view the place has replaced or no longer holds, by name, at plan and at dispatch", async () => {
    const bundle = await fixture();
    // Opened on the rail while it was current, as a Bench session would have been.
    const before = worldWith(bundle, shots({}, view("lv_rail")));
    const opened = await board(before.world);
    assert.ok(opened.ok);
    if (!opened.ok) return;

    // The rail is then made again: the old view is superseded and a new one takes its slot.
    const kit = vigilKit();
    kit.locationViews = [
      ...kit.locationViews!.map((entry) => (entry.id === "lv_rail" ? { ...entry, status: "superseded" as const } : entry)),
      { ...kit.locationViews![1]!, id: "lv_rail_2", file: "takes/tk_rail_2/view.png", slotAt: "2026-08-01T12:00:00.000Z", acceptedAt: "2026-11-01T12:00:00.000Z" },
    ];
    const { world, scene } = worldWith(bundle, shots({}, view("lv_rail")), kit);
    const replaced = 'shot 13\'s view "From the rail" of The Vigil was replaced · choose its view again';
    for (const mode of ["per-shot", "whole-scene"] as const) {
      assert.deepEqual(plan(world, scene, mode).warnings.shotViews, [
        { shotId: "sh_13", number: 13, place: "The Vigil", view: "From the rail", problem: "replaced" },
      ], `${mode}: named before money moves`);
      assert.throws(() => compiled(world, scene, mode), (error: Error) => error.message === replaced, `${mode}: refused, never sent with another side`);
    }
    assert.deepEqual(await board(world), { ok: false, reason: `S${replaced.slice(1)}.` });
    // The session opened before the replacement still holds the old picture: dispatch refuses it.
    assert.deepEqual(dispatchBoard(world, opened.prefill), { ok: false, reason: `S${replaced.slice(1)}.` });

    // A view the kit holds no record of at all.
    const gone = worldWith(bundle, shots({}, view("lv_somewhere")));
    assert.throws(() => compiled(gone.world, gone.scene, "whole-scene"), /shot 13 names a view The Vigil no longer has · choose its view again/);
    const refused = await board(gone.world);
    assert.equal(refused.ok, false);
  });

  it("refuses by name the views a route's pictures cannot hold", async () => {
    // The production's own route, taking two pictures.
    const small: ManifestModel = { ...WAN, displayName: "Wan Small", accepts: { ...WAN.accepts, referenceImages: 2 } };
    const { world, scene } = worldWith(await fixture(), shots(view("lv_stair"), view("lv_rail")));
    const refusal = 'shot 13 cannot send its view "From the rail" of The Vigil: Wan Small takes 2 pictures and this clip needs 3 · take a picture out or choose another model';
    assert.throws(() => compiled(world, scene, "whole-scene", small), (error: Error) => error.message === refusal);
    assert.deepEqual(await board(world, small), { ok: false, reason: `S${refusal.slice(1)}.` });
    // Each shot on its own fits: Maren and one side of the place.
    assert.equal(compiled(world, scene, "per-shot", small).length, 2);
  });

  /*
   * Codex on PR 3371: the prefill refuses what its own route cannot carry, but a Bench session
   * outlives its prefill. Switched to a smaller route, the reroute dropped the view, and a single
   * shot's brief cites no picture for the mention check to miss: the paid clip went out without
   * the side of the room its shot named. The dispatch gate asks again, of the files going.
   */
  it("refuses at dispatch a view a rerouted session leaves out, in the prefill's own words", async () => {
    const { world } = worldWith(await fixture(), shots(view("lv_rail")));
    const one: ManifestModel = { ...WAN, id: "wan-one", displayName: "Wan One", accepts: { ...WAN.accepts, referenceImages: 1 } };
    const opened = await prepareBenchSubject(world, {
      productionId: PRODUCTION, sceneId: "sc_04", subject: { kind: "shot", shotId: "sh_12" }, mode: "video", settings: null,
      manifest: { manifestVersion: 1, generated: "2026-11-29", models: [WAN, one] }, sources: reader,
    });
    assert.ok(opened.ok, opened.ok ? "" : opened.reason);
    if (!opened.ok) return;
    assert.deepEqual(opened.prefill.composer.activeTokens, ["Image 1", "Image 2"], "Maren and the rail ride on the roomy route");
    assert.equal(/@Image/.test(opened.prefill.composer.brief), false, "a single shot's brief cites no picture");
    assert.deepEqual(dispatchOn(world, opened.prefill, one, [WAN, one]), {
      ok: false,
      reason: 'Shot 12 cannot send its view "From the rail" of The Vigil: Wan One takes 1 picture and this clip needs 2 · take a picture out or choose another model.',
    });
    // Back on the roomy route, it rides.
    const back = dispatchOn(world, opened.prefill, WAN, [WAN, one]);
    assert.ok(back.ok, back.ok ? "" : back.reason);
    if (back.ok) assert.ok((back.inputs[0]!.params.references as string[]).includes(RAIL));
    // Taken off by hand where the route had room for it, it is said so.
    assert.deepEqual(dispatchOn(world, opened.prefill, WAN, [WAN, one], ["Image 1"]), {
      ok: false,
      reason: 'Shot 12 cannot send its view "From the rail" of The Vigil: it is not attached · attach it again.',
    });
  });

  it("refuses the same at dispatch for a board opened with no model chosen", async () => {
    const { world } = worldWith(await fixture(), shots(view("lv_stair"), view("lv_rail")));
    const two: ManifestModel = { ...WAN, id: "wan-two", displayName: "Wan Two", accepts: { ...WAN.accepts, referenceImages: 2 } };
    // The production's own route is not in this manifest, so the board opens with nothing riding yet.
    const opened = await prepareBenchSubject(world, {
      productionId: PRODUCTION, sceneId: "sc_04", subject: { kind: "board", memberShotIds: ["sh_12", "sh_13"] }, settings: null,
      manifest: { manifestVersion: 1, generated: "2026-11-29", models: [two] }, sources: reader,
    });
    assert.ok(opened.ok, opened.ok ? "" : opened.reason);
    if (!opened.ok) return;
    assert.equal(opened.prefill.composer.model, "");
    assert.deepEqual(opened.prefill.composer.activeTokens, []);
    // Chosen now, two pictures: the reroute keeps Maren and the stair and drops the rail. The
    // board's brief cites the rail as well, and what the refusal names is the view, not the mention.
    assert.deepEqual(dispatchOn(world, opened.prefill, two, [two]), {
      ok: false,
      reason: 'Shot 13 cannot send its view "From the rail" of The Vigil: Wan Two takes 2 pictures and this clip needs 3 · take a picture out or choose another model.',
    });
    const roomy = dispatchOn(world, opened.prefill, WAN, [WAN, two]);
    assert.ok(roomy.ok, roomy.ok ? "" : roomy.reason);
    if (roomy.ok) assert.deepEqual((roomy.inputs[0]!.params.references as string[]).filter((file) => file.includes("the-vigil")), [STAIR, RAIL]);
  });

  it("names nothing it sends for a place the shot is no longer at", async () => {
    // The shot's words moved to the Saltmarket; its old view of the Vigil names no picture it sends.
    const { world, scene } = worldWith(await fixture(), shots({ description: "@maren-kest on the pilings of @the-saltmarket.", ...view("lv_rail") }));
    const shotPlan = plan(world, scene, "per-shot");
    assert.equal(shotPlan.warnings.shotViews, undefined);
    assert.equal(shotPlan.shots[0]!.bound.some((reference) => reference.sheetId === "the-vigil"), false);
  });
});

describe("a shot's view as a command and on disk (issue 3367)", () => {
  async function open(): Promise<{ store: WorldStore; dir: string }> {
    const dir = await makeTempWorld();
    // The Vigil's kit with its views, on disk before the world opens, as a world that made them holds it.
    await mkdir(join(dir, "references", "the-vigil"), { recursive: true });
    await writeFile(join(dir, "references", "the-vigil", "kit.json"), `${JSON.stringify(vigilKit(), null, 2)}\n`);
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    return { store, dir };
  }
  const base = { productionId: PRODUCTION, sceneFile: "04-the-verse-rises", sceneId: "sc_04" };
  const onDisk = async (dir: string) => SceneRecordSchema.parse(JSON.parse(await readFile(join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json"), "utf8")));

  it("sets a shot's view, refuses one it cannot face by name, and clears it", async () => {
    const { store, dir } = await open();
    const before = await onDisk(dir);
    // Shot 12 cites the Vigil; shot 14 is set there too, citing no place; shot 15 looks at the Saltmarket.
    for (const [shotId, chosen, refusal] of [
      ["sh_12", { location: "the-vigil", viewId: "lv_nowhere" }, /that view is not one of The Vigil's/],
      ["sh_12", { location: "the-saltmarket", viewId: "lv_rail" }, /shot 12 is not set at The Saltmarket/],
      ["sh_12", { location: "maren-kest", viewId: "lv_rail" }, /maren-kest is not a place in this world/],
    ] as const) {
      await assert.rejects(applySceneCommand(store, { ...base, baseVersion: before.version, command: { kind: "edit-shot", shotId, change: { view: chosen } } }), refusal);
    }
    assert.equal((await onDisk(dir)).version, before.version, "a refused view writes nothing");

    await applySceneCommand(store, { ...base, baseVersion: before.version, command: { kind: "edit-shot", shotId: "sh_14", change: { view: { location: "the-vigil", viewId: "lv_rail" } } } });
    const viewed = await onDisk(dir);
    assert.deepEqual(orderedShots(viewed).find((shot) => shot.id === "sh_14")!.view, { location: "the-vigil", viewId: "lv_rail" }, "the scene's place, for a shot that cites none");
    assert.equal(orderedShots(viewed).find((shot) => shot.id === "sh_12")!.view, undefined, "one shot, not the scene");
    await applySceneCommand(store, { ...base, baseVersion: viewed.version, command: sceneCommandFrom({ kind: "edit-shot", shotId: "sh_14", change: {}, clear: ["view"] }) });
    assert.equal(orderedShots(await onDisk(dir)).find((shot) => shot.id === "sh_14")!.view, undefined);
  });

  it("raises the world past builds that would drop the scene, with the first view written", async () => {
    const { store, dir } = await open();
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { durationSec: 5 } } });
    assert.ok(store.getBundle().meta.schemaVersion < SHOT_VIEW_SCHEMA_VERSION, "a scene write with no view leaves it");
    await applySceneCommand(store, { ...base, baseVersion: (await onDisk(dir)).version, command: { kind: "edit-shot", shotId: "sh_12", change: { view: { location: "the-vigil", viewId: "lv_rail" } } } });
    assert.equal(store.getBundle().meta.schemaVersion, SHOT_VIEW_SCHEMA_VERSION);
    assert.equal(JSON.parse(await readFile(join(dir, "world.json"), "utf8")).schemaVersion, SHOT_VIEW_SCHEMA_VERSION);
    assert.ok(SHOT_VIEW_SCHEMA_VERSION <= SUPPORTED_SCHEMA_VERSION, "this build reads what it writes");
  });

  it("lists each place's views for Arke by id and name", async () => {
    const { store } = await open();
    const record = productionRecord(store.getBundle(), PRODUCTION) as { places: Array<{ sheetId: string; name: string; views: unknown[] }> };
    assert.deepEqual(record.places.find((place) => place.sheetId === "the-vigil"), {
      sheetId: "the-vigil",
      name: "The Vigil",
      // In panel order: the establishing view first, then by when each slot opened.
      views: [
        { id: "lv_stair", name: "From the stair", establishing: true },
        { id: "lv_night", name: "Night" },
        { id: "lv_rail", name: "From the rail" },
      ],
    });
  });
});
