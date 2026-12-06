import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assembleBoardPrompt,
  beforeShotChecks,
  boardClipTakes,
  newId,
  orderedShots,
  sceneUnderLook,
  segmentCutOf,
  segmentPlanEdges,
  takesAskedFor,
  UNBROKEN_TAKE,
  type BenchSession,
  type BenchTake,
  type Job,
  type ManifestModel,
  type ModelManifest,
  type Scene,
  type Shot,
  type Take,
  type WorldBundle,
} from "@arke-studio/contracts";
import { fileBenchSubjectTake } from "../../src/bench/filing.js";
import { planBenchDispatch } from "../../src/bench/service.js";
import { sessionMediaDir } from "../../src/bench/store.js";
import { prepareBenchSubject } from "../../src/bench/subject.js";
import { applySceneCommand } from "../../src/productions/scene-commands.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { boardSegmentBounds, boundariesOnCuts } from "../../src/takes/board-cuts.js";
import { judgeCuts } from "../../src/takes/checks.js";
import { recutPass } from "../../src/takes/review.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";

/**
 * Shots of one board that share a set-up play as one unbroken take (issue 3455; SPEC-012, SPEC-019).
 *
 * A shot holds one line by one speaker, and a board cut hard at every shot, so two people could
 * not talk in one take: a film's third chapter came out at 77 cuts in six and a half minutes, with
 * every line of dialogue in a shot of its own. These send a board of four shots, the middle two an
 * exchange held on one two-shot, through the way a board's clip is made, for real, and read what
 * the model is sent and where the clip that comes back is cut.
 */

const CLOCK = () => "2026-12-06T12:00:00.000Z";
const PRODUCTION = "saltlight";
const TWO_SHOT = "two-shot across the chart table, handheld";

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
const MANIFEST = { manifestVersion: 1, generated: "2026-12-06", models: [WAN] } satisfies ModelManifest;
const reader = { read: async () => ({ hash: "sha256:deadbeefdeadbeef" }), durationSec: async () => 9 };

/** Four shots: she comes in, the two of them talk across the table on one two-shot, and his hand. */
function shots(change: { second?: Partial<Shot>; third?: Partial<Shot> } = {}): Shot[] {
  return [
    { id: "sh_12", number: 12, title: "She comes in", description: "@maren-kest ducks in from the deck of @the-vigil, rain on her shoulders.", durationSec: 4,
      camera: "wide from the companionway, handheld" },
    { id: "sh_13", number: 13, title: "She asks", description: "@maren-kest sits across the chart table from @bray-half-hitch and leans in.", durationSec: 4,
      camera: TWO_SHOT, performance: "Maren wants him to say it first: she keeps her eyes on him and her hands flat on the chart",
      audio: { kind: "dialogue", speaker: "maren-kest", line: "You heard it too." }, ...change.second },
    { id: "sh_14", number: 14, title: "He answers", description: "@bray-half-hitch looks down at the chart, then back up at @maren-kest.", durationSec: 5,
      camera: TWO_SHOT, performance: "Bray wants the subject closed: he answers too fast, then cannot hold her look",
      audio: { kind: "dialogue", speaker: "bray-half-hitch", line: "I heard the wind." }, ...change.third },
    { id: "sh_15", number: 15, title: "His hand", description: "The hand of @bray-half-hitch closes over the brass dividers on the chart.", durationSec: 3,
      camera: "close on his hand, handheld" },
  ];
}
const MEMBERS = ["sh_12", "sh_13", "sh_14", "sh_15"];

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

async function sent(world: WorldBundle): Promise<{ brief: string; prompt: string }> {
  const prepared = await prepareBenchSubject(world, { productionId: PRODUCTION, sceneId: "sc_04",
    subject: { kind: "board", memberShotIds: MEMBERS }, settings: null, manifest: MANIFEST, sources: reader });
  assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
  const dispatched = planBenchDispatch(session(prepared.prefill), world, MANIFEST, { worldId: world.meta.worldId, requestId: "board", at: CLOCK() });
  assert.ok(dispatched.ok, dispatched.ok ? "" : dispatched.reason);
  return { brief: prepared.prefill.composer.brief, prompt: String(dispatched.inputs[0]!.params.prompt) };
}

/** The board as Wan 3.0 is sent it, from the clip's shape on: the pictures' list above it is the fixture's. */
const WIRE = `A 16-second scene from a feature film, 16:9: 3 shots joined by 2 hard cuts, each at the second given below.

The Vigil, night. Maren Kest — Salt-crusted braids, pale grey eyes, oilskin coat with a bioluminescent thread at the collar. Bray Half-Hitch — Wind-burned, broad, forearms mapped with rope scars. Continuous cast, light and grade across every shot.

SPATIAL LAYOUT
The Vigil — A watchtower of black stone at the harbour mouth, ringed by a rail worn smooth by two hundred years of gripping hands. Lamps burn green-white. The waterline never quite agrees with the tide tables.

Shot 1, 0.0 to 4.0 seconds: CAMERA ANCHOR
wide from the companionway, handheld
Maren Kest ducks in from the deck of The Vigil, rain on her shoulders.

Hard cut at 4.0 seconds.

Shot 2, 4.0 to 13.0 seconds, one unbroken take with no cut inside it: CAMERA ANCHOR
two-shot across the chart table, handheld
4.0 to 8.0 seconds: Maren Kest sits across the chart table from Bray Half-Hitch and leans in. Performance: Maren wants him to say it first: she keeps her eyes on him and her hands flat on the chart. Maren Kest, dialogue: "You heard it too."
8.0 to 13.0 seconds: Bray Half-Hitch looks down at the chart, then back up at Maren Kest. Performance: Bray wants the subject closed: he answers too fast, then cannot hold her look. Bray Half-Hitch, dialogue: "I heard the wind."

Hard cut at 13.0 seconds.

Shot 3, 13.0 to 16.0 seconds: CAMERA ANCHOR
close on his hand, handheld
The hand of Bray Half-Hitch closes over the brass dividers on the chart.`;

describe("a board's shots that share a set-up, as its clip is asked for (issue 3455)", () => {
  it("sends four shots, the middle two on one set-up, as three shots with two hard cuts", async () => {
    const { world } = worldWith(await fixture(), shots());
    const { brief, prompt } = await sent(world);
    assert.equal(prompt.slice(prompt.indexOf("A 16-second scene")), WIRE);
    // The same in the brief the Bench opens with, before a route's syntax is put on its citations.
    assert.ok(brief.includes(`Shot 2, 4.0 to 13.0 seconds, ${UNBROKEN_TAKE}: CAMERA ANCHOR\n${TWO_SHOT}\n4.0 to 8.0 seconds: `), brief);
    assert.equal(prompt.split("Hard cut at").length - 1, 2, "a cut either side of the take, and none inside it");
    assert.equal(prompt.split("CAMERA ANCHOR").length - 1, 3, "the take's camera is said once, at its head");
    assert.equal(prompt.split(TWO_SHOT).length - 1, 1);
    // Both lines inside the second shot, each with who says it and when.
    const second = prompt.slice(prompt.indexOf("Shot 2,"), prompt.indexOf("Hard cut at 13.0 seconds."));
    assert.match(second, /^4\.0 to 8\.0 seconds: .*Maren Kest, dialogue: "You heard it too\."$/m);
    assert.match(second, /^8\.0 to 13\.0 seconds: .*Bray Half-Hitch, dialogue: "I heard the wind\."$/m);
  });

  it("says the take in a pass's words on a route with none of its own for cuts", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const clip = assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene, shots: orderedShots(scene), aspect: "16:9", capability: "video" });
    assert.ok(clip.startsWith("One continuous clip: 16s, 16:9, 3 shots. Cut between shots only at the boundaries given below, in that order."), clip);
    assert.ok(clip.includes(`[shot 12 · 4s] CAMERA ANCHOR\nwide from the companionway, handheld\n`), clip);
    // The take's own clock, as the label says a length and no second of the clip.
    assert.ok(clip.includes(`[shots 13–14 · 9s, ${UNBROKEN_TAKE}] CAMERA ANCHOR\n${TWO_SHOT}\n0–4s: Maren Kest sits`), clip);
    assert.match(clip, /^4–9s: Bray Half-Hitch looks down .*Bray Half-Hitch, dialogue: "I heard the wind\."$/m);
    assert.ok(clip.includes("\n[shot 15 · 3s] CAMERA ANCHOR\nclose on his hand, handheld\n"), clip);
    // A sheet of stills is cells, as it was: a cell is a picture and has no cut to leave out.
    const sheet = assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene, shots: orderedShots(scene), aspect: "16:9" });
    assert.ok(!sheet.includes("unbroken") && /^2\. /m.test(sheet) && /^3\. /m.test(sheet) && /^4\. /m.test(sheet), sheet);
  });

  it("says a lens or a move that changes as the take runs, in the line of the shot it changes in", async () => {
    // One set-up: the size and the angle are the scene's for both, and the second pushes in.
    const { world, scene } = worldWith(await fixture(), shots({ third: { framing: { movement: "slow push-in" } } }));
    const withCamera = { ...scene, defaults: { size: "medium", angle: "eye level" } };
    const clip = assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene: withCamera, shots: orderedShots(withCamera), aspect: "16:9", capability: "video", cuts: "hard-cut-times" });
    assert.ok(clip.includes(`${UNBROKEN_TAKE}: CAMERA ANCHOR\n${TWO_SHOT}\nmedium, eye level\n4.0 to 8.0 seconds: Maren Kest sits`), clip);
    assert.match(clip, /^8\.0 to 13\.0 seconds: Bray Half-Hitch looks down at the chart, then back up at Maren Kest\. medium, eye level, slow push-in\. Performance: /m);
    assert.equal(clip.split("Hard cut at").length - 1, 2);
  });

  it("heads the take with what its first shot opens on, where the board opens on the board before", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const members = orderedShots(scene).slice(1);
    const opening = "Carries on from @Image 1 at the same moment.";
    const clip = assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene, shots: members, aspect: "16:9", capability: "video", cuts: "hard-cut-times",
      opening: (shot) => (shot.id === "sh_13" ? opening : "") });
    assert.ok(clip.includes(`Shot 1, 0.0 to 9.0 seconds, ${UNBROKEN_TAKE}: ${opening}\nCAMERA ANCHOR\n${TWO_SHOT}\n0.0 to 4.0 seconds: Maren Kest sits`), clip);
    assert.equal(clip.split(opening).length - 1, 1, "once, ahead of the take's camera");
    assert.ok(clip.includes("Hard cut at 9.0 seconds.\n\nShot 2, 9.0 to 12.0 seconds: CAMERA ANCHOR\nclose on his hand, handheld"), clip);
    // With no room to anchor a camera in, the same in sentences.
    const nowhere = { ...scene, inherits: { timeOfDay: "night" } } as Scene;
    const said = assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene: nowhere, shots: members, aspect: "16:9", capability: "video", cuts: "hard-cut-times",
      opening: (shot) => (shot.id === "sh_13" ? opening : "") });
    assert.ok(said.includes(`Shot 1, 0.0 to 9.0 seconds, ${UNBROKEN_TAKE}: ${opening} ${TWO_SHOT}.\n0.0 to 4.0 seconds: Maren Kest sits`), said);
  });

  it("keeps the cut wherever the set-up changes, is not said, or is not the words' to say", async () => {
    const { world } = worldWith(await fixture(), shots());
    const takes = (sceneShots: Shot[], cutEveryShot = false) => {
      const scene = worldWith(world, sceneShots).scene;
      return boardClipTakes({ scene: sceneUnderLook(scene, undefined), shots: orderedShots(scene), sheets: world.sheets, cutEveryShot }).map((take) => take.map((shot) => shot.number));
    };
    const apart = [[12], [13], [14], [15]];
    assert.deepEqual(takes(shots()), [[12], [13, 14], [15]]);
    // Compared as words: case and punctuation do not make another set-up.
    assert.deepEqual(takes(shots({ third: { camera: "Two-shot, across the chart table — handheld." } })), [[12], [13, 14], [15]]);
    assert.deepEqual(takes(shots({ third: { camera: "over her shoulder, on him, handheld" } })), apart, "another camera");
    assert.deepEqual(takes(shots({ third: { view: { location: "the-vigil", viewId: "lv_rail" } } })), apart, "another view of the place");
    assert.deepEqual(takes(shots({ third: { framing: { size: "close-up" } } })), apart, "another size of frame");
    assert.deepEqual(takes(shots({ third: { framing: { angle: "low" } } })), apart, "another angle");
    assert.deepEqual(takes(shots({ third: { framing: { lens: "85mm", movement: "slow push-in" } } })), [[12], [13, 14], [15]], "a lens or a move alone is the same set-up");
    // Shots that say nothing of their camera all resolve to the scene's: a scene written that way keeps its cuts.
    assert.deepEqual(takes(shots({ second: { camera: undefined }, third: { camera: undefined } }).map(({ camera: _camera, ...shot }) => shot as Shot)), apart, "no set-up named");
    assert.deepEqual(takes(shots({ third: { description: "@bray-half-hitch looks up from a stall in @the-saltmarket." } })), apart, "another place");
    assert.deepEqual(takes(shots({ third: { promptOverride: { text: "Bray, written by hand.", capability: "video", sheetVersions: {} } } })), apart, "a prompt written for the clip owns its shot");
    assert.deepEqual(takes(shots({ third: { promptOverride: { text: "Bray, a still written by hand.", capability: "image", sheetVersions: {} } } })), [[12], [13, 14], [15]], "one written for its still does not");
    assert.deepEqual(takes(shots({ third: { staging: {} as NonNullable<Shot["staging"]> } })), apart, "a staged shot's camera is the Stage's");
    assert.deepEqual(takes(shots(), true), apart, "a film cut to a song cuts at every shot");
    // Issue 3453: a cut marked as a jump in time or place keeps its cut, whatever the set-up.
    assert.deepEqual(takes(shots({ third: { whereabouts: { jump: true } } })), apart, "a jump on purpose is a cut");
    assert.deepEqual(takes(shots({ second: { whereabouts: { jump: true } } })), [[12], [13, 14], [15]], "the jump is into its own shot, not out of it");
    // Three in a row are one take; a set-up come back to after another is a new one.
    const back = shots();
    back[3] = { ...back[3]!, camera: TWO_SHOT };
    assert.deepEqual(takes(back), [[12], [13, 14, 15]]);
    back[2] = { ...back[2]!, camera: "close on his hand, handheld" };
    assert.deepEqual(takes(back), apart);
  });

  it("reads the same set-up as the check before a shot does", async () => {
    const { world, scene } = worldWith(await fixture(), shots({ third: { continuity: { openOnPrevious: true } } }));
    const angle = (members: Shot[]) => beforeShotChecks({ scene, shot: members[2]!, previous: members[1]!, look: undefined, clipsFrom: "references", hasFrame: false,
      characters: world.sheets.filter((sheet) => sheet.type === "character").map((sheet) => ({ id: sheet.id, name: sheet.name })), board: null })
      .find((item) => item.id === "angle");
    const played = (members: Shot[]) => boardClipTakes({ scene, shots: members, sheets: world.sheets }).map((take) => take.length);
    // The shot a clip of its own would be held for, opening on the frame before from that frame's set-up, is the one a board plays on.
    assert.deepEqual(angle(orderedShots(scene)), { id: "angle", result: "fix", says: "same angle as the shot before" });
    assert.deepEqual(played(orderedShots(scene)), [1, 2, 1]);
    const moved = shots({ third: { continuity: { openOnPrevious: true }, camera: "over her shoulder, on him, handheld" } });
    assert.equal(angle(moved)?.result, "pass");
    assert.deepEqual(played(moved), [1, 1, 1, 1]);
  });
});

describe("a board's unbroken take, where the clip that comes back is cut (issue 3455)", () => {
  it("looks for a cut only where the clip was asked for one", () => {
    const plan = [{ shotId: "a", inSec: 0, outSec: 4 }, { shotId: "b", inSec: 4, outSec: 8 }, { shotId: "c", inSec: 8, outSec: 13, playsOn: true }, { shotId: "d", inSec: 13, outSec: 16 }];
    const edges = (bounds: ReturnType<typeof boardSegmentBounds>) => bounds.map((bound) => [bound.shotId, bound.inSec, bound.outSec, bound.cut.in ?? null, bound.cut.out ?? null]);
    const cut = boardSegmentBounds(plan, { durationSec: 16, cuts: [4.6, 13.9] });
    assert.deepEqual(edges(cut), [["a", 0, 4.6, null, "cut"], ["b", 4.6, 8, "cut", "take"], ["c", 8, 13.9, "take", "cut"], ["d", 13.9, 16, "cut", null]]);
    assert.deepEqual(cut[2]!.cut.planned, { inSec: 8, outSec: 13 }, "each shot keeps its own span of the take");
    assert.deepEqual(boundariesOnCuts(cut), { onCuts: 2, of: 2 }, "two cuts were asked for, and both are found");
    // No picture read: the cuts sit on the plan and say so; the take's inner edge is not a cut that is missing.
    assert.deepEqual(edges(boardSegmentBounds(plan, null)), [["a", 0, 4, null, "plan"], ["b", 4, 8, "plan", "take"], ["c", 8, 13, "take", "plan"], ["d", 13, 16, "plan", null]]);
    // A cut the model made inside the take moves nothing: it is found inside the segment it falls in.
    assert.deepEqual(edges(boardSegmentBounds(plan, { durationSec: 16, cuts: [4.6, 8.3, 13.9] })).map((edge) => [edge[1], edge[2]]), [[0, 4.6], [4.6, 8], [8, 13.9], [13.9, 16]]);
    // Short shots: left in the matching, the take's inner boundary is within reach of the cut for its start, and neither would take it.
    const short = [{ shotId: "a", inSec: 0, outSec: 4 }, { shotId: "b", inSec: 4, outSec: 6 }, { shotId: "c", inSec: 6, outSec: 8 }, { shotId: "d", inSec: 8, outSec: 12 }];
    assert.deepEqual(edges(boardSegmentBounds(short, { durationSec: 12, cuts: [5.1, 9] })).map((edge) => [edge[1], edge[2]]), [[0, 4], [4, 6], [6, 9], [9, 12]]);
    const held = short.map((shot) => (shot.shotId === "c" ? { ...shot, playsOn: true } : shot));
    assert.deepEqual(edges(boardSegmentBounds(held, { durationSec: 12, cuts: [5.1, 9] })), [["a", 0, 5.1, null, "cut"], ["b", 5.1, 6, "cut", "take"], ["c", 6, 9, "take", "cut"], ["d", 9, 12, "cut", null]]);
  });

  it("is told which shots play on by the words the clip was made from, in either wording", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const { brief, prompt } = await sent(world);
    // The plan a clip is sent with: each shot's number, and where it starts on the clip's clock.
    const plan = [{ number: 12, startSec: 0 }, { number: 13, startSec: 4 }, { number: 14, startSec: 8 }, { number: 15, startSec: 13 }];
    const none = [false, false, false, false];
    assert.deepEqual(takesAskedFor(prompt, plan), [false, false, true, false]);
    assert.deepEqual(takesAskedFor(brief, plan), [false, false, true, false], "the Bench's brief says it, before a route's syntax is put on its citations");
    const clip = (of: Scene, cuts: boolean, cutEveryShot = false) => assembleBoardPrompt({ world: world.meta, sheets: world.sheets, scene: of, shots: orderedShots(of), aspect: "16:9",
      capability: "video", ...(cuts ? { cuts: "hard-cut-times" as const } : {}), ...(cutEveryShot ? { cutEveryShot } : {}) });
    assert.deepEqual(takesAskedFor(clip(scene, false), plan), [false, false, true, false], "a pass's wording names the take's shots");
    // Held to the end of the board, in both wordings: three shots, the last two playing on.
    const held = shots();
    held[3] = { ...held[3]!, camera: TWO_SHOT };
    const toTheEnd = worldWith(world, held).scene;
    assert.deepEqual(takesAskedFor(clip(toTheEnd, true), plan), [false, false, true, true]);
    assert.deepEqual(takesAskedFor(clip(toTheEnd, false), plan), [false, false, true, true]);
    // A brief rewritten by hand before it was sent may have taken the take out, and a clip made before these words has none.
    assert.deepEqual(takesAskedFor("Four shots, each a hard cut from the last.", plan), none);
    assert.deepEqual(takesAskedFor("[shot 12 · 4s] She comes in.\n[shot 13 · 4s] She asks.\n[shot 14 · 5s] He answers.\n[shot 15 · 3s] His hand.", plan), none);
    // Words that give a take on another clock, or of other shots, ask nothing of this plan.
    assert.deepEqual(takesAskedFor(prompt, plan.map((shot) => ({ ...shot, startSec: shot.startSec + 1 }))), none);
    assert.deepEqual(takesAskedFor(clip(scene, false), plan.map((shot) => ({ ...shot, number: shot.number + 10 }))), none);
    // What keeps its cut is settled when the words are written: a film cut to a song is given no take to read.
    assert.deepEqual(takesAskedFor(clip(scene, true, true), plan), none);
    // And a cut marked as a jump in time or place (issue 3453): its clip is not asked for as one take, and the
    // cut the filing looks for is where the jump is, in both wordings.
    const jumped = worldWith(world, shots({ third: { whereabouts: { jump: true } } })).scene;
    for (const cuts of [true, false]) {
      assert.ok(!clip(jumped, cuts).includes(UNBROKEN_TAKE), clip(jumped, cuts));
      assert.deepEqual(takesAskedFor(clip(jumped, cuts), plan), none);
    }
    // A board prompt written by hand says its own cuts; it asks for a take only in the words a take is asked in.
    assert.deepEqual(takesAskedFor(`Written by hand: the two of them talk in ${UNBROKEN_TAKE}.`, plan), none);
  });

  /** The fixture's scene 4 landed as one board of three shots, the second playing on into the third. */
  const job = (landed: string): Job => ({
    id: "jb_01J8E0000000000000000000T1", idempotencyKey: "01J8E1000000000000000000T1", worldId: WORLD_ID, productionId: PRODUCTION,
    target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13", "sh_14"] }, capability: "video", provider: "higgsfield", model: "wan-3.0",
    params: {
      prompt: "the board prompt",
      shotPlan: [{ shotId: "sh_12", number: 12, startSec: 0, endSec: 6 }, { shotId: "sh_13", number: 13, startSec: 6, endSec: 12 },
        { shotId: "sh_14", number: 14, startSec: 12, endSec: 19.5, playsOn: true }],
      provenance: { canonRevision: 42, sheets: { "maren-kest": 4 } },
    },
    estimatedMicroUsd: 300000, status: "succeeded", providerJobId: "hf_t1", attempt: 1, landing: { dir: "productions/saltlight/incoming/t1" },
    landedFiles: [landed], error: null, createdAt: "2026-12-06T11:00:00Z", updatedAt: "2026-12-06T11:05:00Z",
  });
  const edges = (take: Take) => [take.coversShots[0], take.segment!.inSec, take.segment!.outSec, segmentCutOf(take)?.in ?? null, segmentCutOf(take)?.out ?? null];

  it("lands with each shot's own span of the take, and nothing to fix where the take runs on", async () => {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    const landed = "productions/saltlight/incoming/t1/clip.mp4";
    await mkdir(join(dir, "productions/saltlight/incoming/t1"), { recursive: true });
    await writeFile(join(dir, landed), Buffer.from("board bytes"));
    // The model cut late for shot 13, as it does, and nowhere near the take's inner second.
    const [pass, ...segments] = await recordTakesFromJob(store, job(landed), 300000, { boardCuts: async () => ({ durationSec: 19.5, cuts: [6.9] }) });
    assert.deepEqual(segments.map(edges), [["sh_12", 0, 6.9, null, "cut"], ["sh_13", 6.9, 12, "cut", "take"], ["sh_14", 12, 19.5, "take", null]]);
    const filed = () => store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
    // Each shot has its own take of the board, as it had: its line, its checks and its place in the Cut hang on that.
    assert.deepEqual(segments.map((take) => take.coversShots), [["sh_12"], ["sh_13"], ["sh_14"]]);
    for (const take of segments.slice(1)) {
      assert.deepEqual(segmentPlanEdges(filed().takes, filed().takes.find((candidate) => candidate.id === take.id)!), { start: false, end: false }, "no edge kept on the plan for want of a cut");
    }
    assert.deepEqual(judgeCuts([], 7.5, [], segmentPlanEdges(filed().takes, segments[2]!)), { id: "cuts-inside", result: "pass", says: "none" });

    // Cut again from its picture, the take is still one take: the same cuts move nothing, and the count is of cuts.
    const same = await recutPass(store, filed(), { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6.9] } });
    assert.equal(same.takes.length, 0);
    assert.deepEqual([same.onCuts, same.boundaries], [1, 1]);
    // A cut the model made near the take's inner second is not that second's: it stays inside the shot it falls in.
    const inside = await recutPass(store, filed(), { takeId: pass!.id, measured: { durationSec: 19.5, cuts: [6.9, 12.4] } });
    assert.equal(inside.takes.length, 0);
  });

  it("is filed from the Bench the same way, read from the words the take was made from", async () => {
    const SHARED = "MCU · slow push-in", OLD = "[shot 12 · 4s] The lamps.\n[shot 13 · 6s] Maren answers.";
    /** Shot 13's camera when the take is made and, where it is changed between then and the filing, after. */
    const file = async (cameras: { made: string; filed?: string }, brief: (assembled: string) => string = (assembled) => assembled) => {
      const dir = await makeTempWorld();
      const store = await WorldStore.open(dir, { clock: CLOCK });
      closeOnCleanup(() => store.close());
      const scenes = join(dir, "productions", PRODUCTION, "scenes", "04-the-verse-rises.json");
      const camera = async (words: string) => applySceneCommand(store, { productionId: PRODUCTION, sceneFile: "04-the-verse-rises", sceneId: "sc_04",
        baseVersion: (JSON.parse(await readFile(scenes, "utf8")) as { version: number }).version, command: { kind: "edit-shot", shotId: "sh_13", change: { camera: words } } });
      await camera(cameras.made);
      const prepared = await prepareBenchSubject(store.getBundle(), { productionId: PRODUCTION, sceneId: "sc_04",
        subject: { kind: "board", memberShotIds: ["sh_12", "sh_13"] }, settings: null, manifest: null, sources: reader });
      assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
      // On the set-up the lamps are held on, the two shots are asked for as one take; on its own, with a cut.
      assert.equal(prepared.prefill.composer.brief.includes(`[shots 12–13 · 10s, ${UNBROKEN_TAKE}]`), cameras.made === SHARED, prepared.prefill.composer.brief);
      const parentId = newId("tk"), firstId = newId("tk"), secondId = newId("tk");
      const take: BenchTake = {
        id: newId("tk") as BenchTake["id"], n: 1, requestId: "subject-dispatch", status: "succeeded",
        request: { mode: "video", brief: brief(prepared.prefill.composer.brief), references: [], keyframes: [], provider: "higgsfield", model: "wan-3.0",
          params: { kind: "video", aspect: "16:9", durationSec: 10, sound: true },
          productionProvenance: { canonRevision: store.getBundle().meta.canonRevision, sheets: {} },
          filing: { kind: "board", productionId: PRODUCTION, sceneId: "sc_04", productionTakeId: parentId, members: [
            { shotId: "sh_12", number: 12, startSec: 0, endSec: 4, takeId: firstId }, { shotId: "sh_13", number: 13, startSec: 4, endSec: 10, takeId: secondId }] } },
        media: { file: "take.mp4", hash: "sha256:cafebabecafebabe" }, disposition: "open", createdAt: CLOCK(), completedAt: CLOCK(),
      } as BenchTake;
      const bench = { ...session(prepared.prefill), id: newId("sess"), selectedTakeId: take.id, takes: [take] } as BenchSession;
      await mkdir(join(dir, sessionMediaDir(bench.id, take.id)), { recursive: true });
      await writeFile(join(dir, sessionMediaDir(bench.id, take.id), "take.mp4"), "video bytes");
      // The take is made. A shot's camera changed now keeps the board's members and its timing, so the filing's checks all pass.
      if (cameras.filed !== undefined) await camera(cameras.filed);
      await fileBenchSubjectTake(store, bench, take, { boardCuts: async () => ({ durationSec: 10, cuts: [5.2] }) });
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
      return [firstId, secondId].map((id) => edges(production.takes.find((candidate) => candidate.id === id)!));
    };
    const oneTake = [["sh_12", 0, 4, null, "take"], ["sh_13", 4, 10, "take", null]], cut = [["sh_12", 0, 5.2, null, "cut"], ["sh_13", 5.2, 10, "cut", null]];
    // Asked for as one take: the cut 1.2 s past the plan's 4 s is not looked for, and stays inside shot 13's span.
    assert.deepEqual(await file({ made: SHARED }), oneTake);
    // The same board, its brief rewritten by hand to cut: the cut is the boundary's own, as it was before.
    assert.deepEqual(await file({ made: SHARED }, () => "Two shots, with a hard cut between them."), cut);
    // Shot 13 given a camera of its own after the take was made (codex on PR 3489): the clip was still asked for
    // as one take, and a cut in its picture is not made the shots' boundary because the scene now reads otherwise.
    assert.deepEqual(await file({ made: SHARED, filed: "wide from the rail, handheld" }), oneTake);
    // And the other way: made with a cut between two set-ups, then the second brought onto the first's.
    assert.deepEqual(await file({ made: "wide from the rail, handheld", filed: SHARED }), cut);
    // A take whose request was recorded before a take could be asked for files as it did, whatever the scene reads now.
    assert.deepEqual(await file({ made: SHARED }, () => OLD), cut);
  });
});
