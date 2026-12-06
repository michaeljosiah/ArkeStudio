import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  CompiledPassRecordSchema,
  compilePasses,
  planScene,
  previousFrameWords,
  type ArtifactSidecar,
  type BenchSession,
  type BenchTake,
  type Job,
  type ManifestModel,
  type ModelManifest,
  type ReferenceKit,
  type Scene,
  type Shot,
  type Take,
  type WorldBundle,
} from "@arke-studio/contracts";
import { SHIPPED_MANIFEST } from "@arke-studio/providers";
import { planBenchDispatch } from "../../src/bench/service.js";
import { prepareBenchSubject } from "../../src/bench/subject.js";
import { compileDispatchPlan } from "../../src/productions/plans.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { WorldStore } from "../../src/world/store.js";
import { acceptVoiceSample } from "../audio/voice-sample.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";

/**
 * A clip made from references opens on the last frame of the shot before (issue 3450).
 *
 * A film's third chapter was made as seventeen Wan 3.0 clips, each from the same pictures and its
 * own words, and at nine of the sixteen joins a person or a prop jumped: nothing passed from the
 * end of one clip to the start of the next. Wan 3.0 takes no first frame, and where a route does,
 * the frame goes alone and the cast's pictures step aside. So the last frame rides as one more
 * picture, first, with everything else, and the clip is told what it is.
 *
 * These plan the fixture's scene 4 as two boards on the shipped Wan 3.0 row, through the planner
 * and the pass compiler, and through the Bench a board opens on, which is what Arke's generation
 * card compiles. Board A is shots 12 and 13 and has an accepted take; board B opens on shot 14.
 */

const CLOCK = () => "2026-12-01T12:00:00.000Z";
const PRODUCTION = "saltlight";
const WAN = SHIPPED_MANIFEST.models.find((row) => row.provider === "higgsfield" && row.id === "wan3_0")!;

const PASS = "tk_01J8G0000000000000000000P1";
const SEG_12 = "tk_01J8G0000000000000000000S2";
const SEG_13 = "tk_01J8G0000000000000000000S3";
const STILL_ID = "ar_01J8G0000000000000000000F1";
const STILL_FILE = "artifacts/boundary-sh_14-000000f1.png";

/** Scene 4 as two boards: Maren at the rail, then Maren and Bray on the stair. */
function shots(fourteen: Partial<Shot> = { continuity: { openOnPrevious: true } }): Shot[] {
  return [
    { id: "sh_12", number: 12, title: "She hears it first", description: "@maren-kest grips the rail of @the-vigil, head tilted.", camera: "MCU · slow push-in", durationSec: 4 },
    { id: "sh_13", number: 13, title: "She turns", description: "@maren-kest lets go of the rail and turns to the stair.", camera: "WS · static", durationSec: 6 },
    {
      id: "sh_14", number: 14, title: "The rest after", description: "@maren-kest faces @bray-half-hitch on the stair of @the-vigil.",
      camera: "MS over Bray's shoulder · handheld", audio: { kind: "dialogue", speaker: "maren-kest", line: "Tell me the rest after." }, durationSec: 5, ...fourteen,
    },
    { id: "sh_15", number: 15, title: "The water", description: "@bray-half-hitch looks past her at the water.", camera: "CU · static", durationSec: 4 },
  ];
}

function clip(id: string, coversShots: string[], over: Partial<Take> = {}): Take {
  return {
    id, coversShots, kind: "clip", provider: "higgsfield", model: WAN.id,
    provenance: { canonRevision: 42, sheets: { "maren-kest": 4 } }, prompt: "Board A", references: [], params: { durationSec: 10 },
    cost: { estimatedMicroUsd: 0, actualMicroUsd: null }, dispatchedAt: CLOCK(), completedAt: CLOCK(), ...over,
  } as Take;
}

/** The still an accept of board A cuts: the end of shot 13's own segment of the board's take. */
function still(over: Partial<ArtifactSidecar> = {}): ArtifactSidecar {
  return {
    id: STILL_ID, kind: "image", file: STILL_FILE.slice("artifacts/".length), hash: "sha256:0011223344556677",
    origin: { by: "system", producedBy: `boundary-frame:${SEG_13}` }, links: [PRODUCTION, "sh_14", SEG_13], production: PRODUCTION,
    boundaryExtraction: { sourceTakeId: SEG_13, mediaTakeId: PASS, atSec: 10, method: "ffmpeg-frame/1" }, created: CLOCK(), ...over,
  } as ArtifactSidecar;
}

/** The Vigil with two views, as a place a film shoots in holds them: the stair is its establishing view. */
function vigilKit(): ReferenceKit {
  const views = [
    { id: "lv_stair", name: "From the stair", file: "takes/tk_stair/view.png" },
    { id: "lv_rail", name: "From the rail", file: "takes/tk_rail/view.png" },
  ];
  return {
    sheetId: "the-vigil",
    tiles: [],
    mainPhoto: { file: "main-photo.png", sheetVersion: 2, acceptedAt: "2026-08-01T12:00:00.000Z", source: "upload" },
    locationViews: views.map((view) => ({
      ...view, sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 2, artDirectionVersion: 1,
      acceptedAt: "2026-08-01T12:00:00.000Z", status: "active" as const,
    })),
    establishingViewId: "lv_stair",
    compilations: [{
      file: "location-sheet-abc.png", format: "location-sheet", sheetVersion: 2, tiles: views.map((view) => view.file),
      compiledAt: "2026-08-01T12:00:00.000Z", source: "local", accepted: true,
    }],
  } as ReferenceKit;
}

/**
 * Bray with a main photo of his own (issue 3498). The fixture gives him none, so in every case
 * above this one Bray's face has only the frame to come from, and the words keep it there.
 */
function brayKit(): ReferenceKit {
  return {
    sheetId: "bray-half-hitch", tiles: [], compilations: [],
    mainPhoto: { file: "main-photo.png", sheetVersion: 1, acceptedAt: "2026-08-01T12:00:00.000Z", source: "upload" },
  } as unknown as ReferenceKit;
}

/** `voice` gives Maren her designated sample with its cloud right, so her line in shot 14 sends her voice on Wan 3.0. */
async function fixture(voice = true): Promise<WorldBundle> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
  if (voice) await acceptVoiceSample(store, "maren-kest", true);
  const bundle = structuredClone(store.getBundle());
  await store.close();
  return bundle;
}

/**
 * The fixture making its clips from references on Wan 3.0, with board A accepted and its last
 * frame filed onto shot 14, as an accept leaves it. `edit` changes what the case is about.
 */
function worldWith(bundle: WorldBundle, sceneShots: Shot[], edit: (production: WorldBundle["productions"][number], world: WorldBundle) => void = () => {}): { world: WorldBundle; scene: Scene } {
  const world = structuredClone(bundle);
  world.referenceKits = [...world.referenceKits.filter((candidate) => candidate.sheetId !== "the-vigil"), vigilKit()];
  const production = world.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
  production.meta = { ...production.meta, clipsFrom: "references", models: { video: WAN.id } };
  const scene: Scene = {
    id: "sc_04", number: 4, slug: "the-verse-rises", title: "The verse rises", status: "draft", version: 2,
    inherits: { location: "the-vigil", timeOfDay: "night" }, shots: sceneShots, boards: { splits: ["sh_14"], merges: [] },
  } as Scene;
  production.scenes = production.scenes.map((candidate) => (candidate.id === "sc_04" ? scene : candidate));
  production.takes = [
    ...production.takes,
    clip(PASS, ["sh_12", "sh_13"], { media: "clip.mp4" }),
    clip(SEG_12, ["sh_12"], { segment: { passTakeId: PASS, inSec: 0, outSec: 4 } } as Partial<Take>),
    clip(SEG_13, ["sh_13"], { segment: { passTakeId: PASS, inSec: 4, outSec: 10 } } as Partial<Take>),
  ];
  production.selections = {
    sh_12: { trimInSec: 0, acceptedTakeId: SEG_12 }, sh_13: { trimInSec: 0, acceptedTakeId: SEG_13 },
    sh_14: { trimInSec: 0, startFrameArtifactId: STILL_ID },
  } as typeof production.selections;
  world.artifacts = [...world.artifacts, still()];
  edit(production, world);
  return { world, scene };
}

function plan(world: WorldBundle, scene: Scene, mode: "per-shot" | "whole-scene", model: ManifestModel = WAN) {
  const production = world.productions.find((candidate) => candidate.meta.id === PRODUCTION)!;
  return planScene({
    world: world.meta, sheets: world.sheets, kits: world.referenceKits, scene, selections: production.selections, takes: production.takes,
    artifacts: world.artifacts, model, productionId: PRODUCTION, aspect: "16:9",
    production: production.meta.clipsFrom !== undefined ? { clipsFrom: production.meta.clipsFrom } : {},
  }, mode);
}

function compiled(world: WorldBundle, scene: Scene, mode: "per-shot" | "whole-scene", model: ManifestModel = WAN) {
  return compilePasses({ productionId: PRODUCTION, scene, plan: plan(world, scene, mode, model), model, world });
}

const reader = { read: async () => ({ hash: "sha256:deadbeefdeadbeef" }), durationSec: async () => 1 };
const manifestOf = (model: ManifestModel): ModelManifest => ({ manifestVersion: 1, generated: "2026-12-01", models: [model] });

function subject(world: WorldBundle, target: { kind: "board"; memberShotIds: string[] } | { kind: "shot"; shotId: string }, model: ManifestModel = WAN) {
  return prepareBenchSubject(world, {
    productionId: PRODUCTION, sceneId: "sc_04", subject: target, ...(target.kind === "shot" ? { mode: "video" as const } : {}),
    settings: null, manifest: manifestOf(model), sources: reader,
  });
}
const boardB = (world: WorldBundle, model: ManifestModel = WAN) => subject(world, { kind: "board", memberShotIds: ["sh_14", "sh_15"] }, model);

type Prefill = Extract<Awaited<ReturnType<typeof subject>>, { ok: true }>["prefill"];

/** A prefill opened as a Bench session and planned for dispatch, as the Bench and Arke's card do. */
function dispatch(world: WorldBundle, prefill: Prefill, model: ManifestModel = WAN, active?: string[]) {
  const session = {
    schemaVersion: 1, id: "sess_01J8F3K2QW9VZX4N7M0RTYB6HC", ...prefill,
    ...(active !== undefined ? { composer: { ...prefill.composer, activeTokens: active } } : {}),
    tokenRegistry: prefill.references, subjectTokens: prefill.references.map((reference) => reference.token),
    nextToken: { image: 9, audio: 2, video: 1 }, nextTake: 1, takes: [], createdAt: CLOCK(), updatedAt: CLOCK(),
  } as BenchSession;
  return planBenchDispatch(session, world, manifestOf(model), { worldId: world.meta.worldId, requestId: "board-b", at: CLOCK() });
}

/** A take of that session made again, as Re-run asks: its own words and pictures. */
function rerun(world: WorldBundle, prefill: Prefill, take: BenchTake, model: ManifestModel = WAN) {
  const session = {
    schemaVersion: 1, id: "sess_01J8F3K2QW9VZX4N7M0RTYB6HC", ...prefill, tokenRegistry: prefill.references, subjectTokens: prefill.references.map((reference) => reference.token),
    nextToken: { image: 9, audio: 2, video: 1 }, nextTake: 2, takes: [take], createdAt: CLOCK(), updatedAt: CLOCK(),
  } as BenchSession;
  return planBenchDispatch(session, world, manifestOf(model), { worldId: world.meta.worldId, requestId: "board-b-again", at: CLOCK(), fromTake: take });
}

const VIGIL = "references/the-vigil/takes/tk_stair/view.png";
const WORDS = previousFrameWords(1, "@Image1");
const LIST_LINE = "@Image1: the last frame of the shot before this clip. The scene as it stands at this moment: every person's place, clothes and hair, what is in each hand, every prop and the light.";
// The last sentence came of the hand test of 2026-12-06: the clip had opened on a wide of its own and dissolved in.
// These are the words where someone the clip names has no picture of their own riding: the frame is their only face.
const OPENING = "Carries on from @Image1 at the same moment, seen from a different camera position. Keep every person, their place, clothes and hair, what each hand holds, every prop and the light exactly as in @Image1. The framing is this shot's own, not @Image1's. The clip opens directly on this framing: no wider shot first and no dissolve.";
// And where everyone's own pictures ride (issue 3498): the frame holds where they are, not their faces.
const OWN_FACES = "Carries on from @Image1 at the same moment, seen from a different camera position. Keep every person's place, pose, clothes and hair, what each hand holds, every prop and the light exactly as in @Image1. Take each person's face from their own reference pictures, not from @Image1. The framing is this shot's own, not @Image1's. The clip opens directly on this framing: no wider shot first and no dissolve.";
const OPENED_ON = { takeId: SEG_13, shotId: "sh_13", artifact: { id: STILL_ID, hash: "sha256:0011223344556677" }, atSec: 10 };

describe("a clip made from references opens on the last frame of the shot before (issue 3450)", () => {
  it("keeps the words in one place, as they were drafted and then tuned by a take", () => {
    // Tuned after a test, in one function: the list line as a generated binding, the opening as cited.
    assert.equal(previousFrameWords(1).reference.replace("Image 1", "@Image1"), LIST_LINE);
    assert.equal(WORDS.opening, OPENING);
    assert.equal(previousFrameWords(1, "@Image1", true).opening, OWN_FACES);
    assert.equal(previousFrameWords(1, "@Image1", true).reference, WORDS.reference, "the list line never spoke of faces");
  });

  /*
   * Issue 3498. A chapter's three takes in a car were chained this way. The first, drawn from a
   * woman's costume picture alone, gave her a face close to hers and not hers, and every take after
   * it, her photo riding too, came back with that face: "keep every person exactly as in" the frame
   * outranked her own pictures. Where everyone's own pictures ride, the frame keeps where they are
   * and their faces come from those pictures.
   */
  it("leaves each face to the person's own pictures where everyone's ride, and keeps the frame's where one does not", async () => {
    const bundle = await fixture();
    const own = worldWith(bundle, shots(), (_production, world) => { world.referenceKits = [...world.referenceKits.filter((kit) => kit.sheetId !== "bray-half-hitch"), brayKit()]; });
    const BRAY = "references/bray-half-hitch/main-photo.png";

    // Plan video: board B names Maren and Bray, and both have a picture riding beside the frame.
    const [, pass] = compiled(own.world, own.scene, "whole-scene");
    assert.ok((pass!.params.references as string[]).includes(BRAY), "Bray's own picture rides");
    const prompt = String(pass!.params.prompt);
    assert.ok(prompt.includes(`[shot 14 · 5s] ${OWN_FACES}\nCAMERA ANCHOR\nMS over Bray's shoulder · handheld`), prompt);
    assert.equal(prompt.split(OWN_FACES).length, 2, "said once");
    assert.ok(!prompt.includes(OPENING));
    assert.ok(prompt.includes(`Reference assets, by upload order:\n${LIST_LINE}\n`), "the list line is as it was");
    // One shot on its own.
    const single = String(compiled(own.world, own.scene, "per-shot").find((request) => request.target.id === "sh_14")!.params.prompt);
    assert.ok(single.includes(`\n\n${OWN_FACES}\n\n`), single);

    // Render board, and Arke's card: the brief and what goes on the wire.
    const prepared = await boardB(own.world);
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    assert.ok(prepared.prefill.composer.brief.includes(`Shot 1, 0.0 to 5.0 seconds: ${previousFrameWords(1, "@Image 1", true).opening}\nCAMERA ANCHOR`), prepared.prefill.composer.brief);
    const going = dispatch(own.world, prepared.prefill);
    assert.ok(going.ok, going.ok ? "" : going.reason);
    if (!going.ok) return;
    assert.ok(String(going.inputs[0]!.params.prompt).includes(`Shot 1, 0.0 to 5.0 seconds: ${OWN_FACES}\nCAMERA ANCHOR`), String(going.inputs[0]!.params.prompt));
    // A re-run sends the words its take first sent (review of PR 3499): Ines, with no picture, named in shot 14 since,
    // does not turn them, and the pictures are the take's own.
    const made = { ...going.reserved[0]!, status: "succeeded", disposition: "open", createdAt: CLOCK() } as BenchTake;
    assert.equal(made.request.brief, prepared.prefill.composer.brief, "the take keeps the words that went");
    const named = worldWith(bundle, shots({ description: "@maren-kest faces @bray-half-hitch on the stair of @the-vigil; @ines-half-hitch watches from below." }),
      (_production, world) => { world.referenceKits = [...world.referenceKits.filter((kit) => kit.sheetId !== "bray-half-hitch"), brayKit()]; });
    const again = rerun(named.world, prepared.prefill, made);
    assert.ok(again.ok, again.ok ? "" : again.reason);
    if (again.ok) assert.ok(String(again.inputs[0]!.params.prompt).includes(`Shot 1, 0.0 to 5.0 seconds: ${OWN_FACES}\nCAMERA ANCHOR`), String(again.inputs[0]!.params.prompt));
    const alone = await subject(own.world, { kind: "shot", shotId: "sh_14" });
    assert.ok(alone.ok && alone.prefill.composer.brief.startsWith(`${previousFrameWords(1, "@Image 1", true).opening}\n\n`), alone.ok ? alone.prefill.composer.brief : alone.reason);
    // A session outlives its prefill: Bray's picture taken off, the words that go keep his face the frame's.
    const bray = prepared.prefill.references.find((reference) => reference.sheetId === "bray-half-hitch")!;
    const without = dispatch(own.world, prepared.prefill, WAN, prepared.prefill.composer.activeTokens.filter((token) => token !== bray.token));
    assert.ok(without.ok, without.ok ? "" : without.reason);
    if (!without.ok) return;
    assert.ok(!(without.inputs[0]!.params.references as string[]).includes(BRAY));
    assert.ok(String(without.inputs[0]!.params.prompt).includes(`Shot 1, 0.0 to 5.0 seconds: ${OPENING}\nCAMERA ANCHOR`), String(without.inputs[0]!.params.prompt));
    // That take keeps the frame's words it sent, and a re-run sends them again.
    const kept = { ...without.reserved[0]!, status: "succeeded", disposition: "open", createdAt: CLOCK() } as BenchTake;
    assert.ok(kept.request.brief.includes(`${previousFrameWords(1, "@Image 1").opening}\nCAMERA ANCHOR`), kept.request.brief);
    const once = rerun(own.world, prepared.prefill, kept);
    assert.ok(once.ok && String(once.inputs[0]!.params.prompt).includes(`Shot 1, 0.0 to 5.0 seconds: ${OPENING}\nCAMERA ANCHOR`), once.ok ? String(once.inputs[0]!.params.prompt) : once.reason);

    // A board that plays as one unbroken take heads the take with them (issue 3455's board prompt).
    const held = worldWith(bundle, shots().map((shot) => (shot.id === "sh_15" ? { ...shot, camera: "MS over Bray's shoulder · handheld" } : shot)),
      (_production, world) => { world.referenceKits = [...world.referenceKits.filter((kit) => kit.sheetId !== "bray-half-hitch"), brayKit()]; });
    const take = await boardB(held.world);
    assert.ok(take.ok, take.ok ? "" : take.reason);
    if (!take.ok) return;
    const wire = dispatch(held.world, take.prefill);
    assert.ok(wire.ok && String(wire.inputs[0]!.params.prompt).includes(`Shot 1, 0.0 to 9.0 seconds, one unbroken take with no cut inside it: ${OWN_FACES}\nCAMERA ANCHOR`),
      wire.ok ? String(wire.inputs[0]!.params.prompt) : wire.reason);

    // Bray with no picture of his own: the frame is his only face, and the words keep it, byte for byte.
    const plain = worldWith(bundle, shots());
    assert.ok(String(compiled(plain.world, plain.scene, "whole-scene")[1]!.params.prompt).includes(`[shot 14 · 5s] ${OPENING}\n`));
    // Nor where the route has no room for his picture: it gives way, and the words keep the frame's face.
    const two: ManifestModel = { ...WAN, displayName: "Wan Two", accepts: { ...WAN.accepts, referenceImages: 2 } };
    const tight = compiled(own.world, own.scene, "whole-scene", two)[1]!;
    assert.ok(!(tight.params.references as string[]).includes(BRAY), "his picture gave way");
    assert.ok(String(tight.params.prompt).includes(`[shot 14 · 5s] ${OPENING}\n`), String(tight.params.prompt));
  });

  it("a board sends the last frame of the board before first, with every picture and the voice it had, and says what it is", async () => {
    const bundle = await fixture();
    const { world, scene } = worldWith(bundle, shots());
    // The same board with nothing asked of the shot before: what "everything else" is.
    const plain = worldWith(bundle, shots({}));

    // Plan video: board B is the second pass.
    const whole = plan(world, scene, "whole-scene");
    assert.equal(whole.passReferences.length, 2, "two boards, two clips");
    assert.equal(whole.warnings.previousFrames, undefined, "nothing to refuse");
    const [, pass] = compiled(world, scene, "whole-scene");
    const [, before] = compiled(plain.world, plain.scene, "whole-scene");
    const sent = pass!.params.references as string[];
    assert.equal(sent[0], STILL_FILE, "the frame is the first picture sent");
    assert.deepEqual(sent.slice(1), before!.params.references, "and every other picture still rides, in its order");
    assert.deepEqual(before!.params.references, ["references/maren-kest/model-sheet-v4.png", VIGIL, "references/maren-kest/head-front.png"], "the cast and the place");
    assert.deepEqual(pass!.params.audioReferences, before!.params.audioReferences, "the voice is untouched");
    assert.deepEqual((pass!.params.audioReferences as { references: Array<{ characterName: string; label: string }> }).references.map((ref) => [ref.characterName, ref.label]),
      [["Maren Kest", "@Audio1"]]);
    assert.deepEqual(pass!.dropped, before!.dropped, "nothing stepped aside for it");
    assert.equal(pass!.route.kind, "reference", "it is a picture among pictures, not a first frame");
    assert.equal(pass!.params.taskMode, undefined);
    assert.equal(pass!.params.startFrame, undefined);

    const prompt = String(pass!.params.prompt);
    assert.ok(prompt.includes(`Reference assets, by upload order:\n${LIST_LINE}\n@Image2: Maren Kest — `), prompt);
    // Ahead of its camera and its action: the first thing the shot says.
    assert.ok(prompt.includes(`[shot 14 · 5s] ${OPENING}\nCAMERA ANCHOR\nMS over Bray's shoulder · handheld\nMaren Kest faces Bray Half-Hitch on the stair of The Vigil.`), prompt);
    assert.equal(prompt.split(OPENING).length, 2, "said once, at the head of the shot that opens the clip");
    assert.ok(!String(before!.params.prompt).includes("last frame"), "a board that does not ask says nothing of one");
    // Every picture the board had is still numbered, one place on.
    const numbered = (text: string) => [...text.matchAll(/^@Image(\d+): ([^—.]+)/gm)].map((match) => [Number(match[1]), match[2]!.trim()]);
    assert.deepEqual(numbered(prompt).slice(1), numbered(String(before!.params.prompt)).map(([n, who]) => [(n as number) + 1, who]));

    // The take keeps the take and the still it opened on, and the durable plan's record admits the pass.
    assert.deepEqual(pass!.params.openedOn, OPENED_ON);
    assert.deepEqual(pass!.frame, { artifactId: STILL_ID, file: STILL_FILE, hash: "sha256:0011223344556677" });
    assert.deepEqual(pass!.references[0], { index: 1, file: STILL_FILE, sheetId: "sh_13", sheetVersion: null, role: "the last frame of the shot before", subject: "Shot 13 · last frame" });
    CompiledPassRecordSchema.parse(pass);

    // Render board, and Arke's card, which prepares the same Bench subject.
    const prepared = await boardB(world);
    const base = await boardB(plain.world);
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    assert.ok(base.ok, base.ok ? "" : base.reason);
    if (!prepared.ok || !base.ok) return;
    assert.deepEqual(prepared.prefill.references[0], {
      token: "Image 1", kind: "image", source: { source: "artifact", artifactId: STILL_ID, hash: "sha256:0011223344556677" },
      label: "Shot 13 · last frame", detail: "the last frame of the shot before", ride: "when-supported", subjectRole: "reference",
    });
    assert.deepEqual(prepared.prefill.references.slice(1).map((reference) => [reference.label, reference.source]),
      base.prefill.references.map((reference) => [reference.label, reference.source]), "every tile the board had is still there");
    assert.equal(prepared.prefill.composer.activeTokens[0], "Image 1");
    assert.ok(prepared.prefill.composer.brief.includes(`Shot 1, 0.0 to 5.0 seconds: ${previousFrameWords(1, "@Image 1").opening}\nCAMERA ANCHOR\nMS over Bray's shoulder · handheld\nMaren Kest faces`), prepared.prefill.composer.brief);

    const going = dispatch(world, prepared.prefill);
    const was = dispatch(plain.world, base.prefill);
    assert.ok(going.ok, going.ok ? "" : going.reason);
    assert.ok(was.ok, was.ok ? "" : was.reason);
    if (!going.ok || !was.ok) return;
    const params = going.inputs[0]!.params;
    assert.deepEqual(params.references, [STILL_FILE, ...(was.inputs[0]!.params.references as string[])]);
    assert.deepEqual(params.audioReferences, was.inputs[0]!.params.audioReferences);
    assert.deepEqual((params.audioReferences as { references: Array<{ characterName: string }> }).references.map((ref) => ref.characterName), ["Maren Kest"]);
    const wire = String(params.prompt);
    assert.ok(wire.includes(`Reference assets, by upload order:\n${LIST_LINE}\n@Image2: Maren Kest — `), wire);
    assert.ok(wire.includes(`Shot 1, 0.0 to 5.0 seconds: ${OPENING}\nCAMERA ANCHOR\nMS over Bray's shoulder · handheld\nMaren Kest faces Bray Half-Hitch on the stair of The Vigil.`), wire);
    assert.equal(wire.split(OPENING).length, 2, "said once");
    assert.deepEqual(params.openedOn, OPENED_ON);
    assert.equal(params.taskMode, undefined, "never a first frame");
  });

  it("one shot on its own does the same, with the words at its head", async () => {
    const { world, scene } = worldWith(await fixture(), shots());
    const entry = plan(world, scene, "per-shot").shots.find((candidate) => candidate.shot.id === "sh_14")!;
    assert.deepEqual(entry.bound.map((reference) => [reference.index, reference.mode, reference.sheetId]).slice(0, 2), [[1, "previous-frame", "sh_13"], [2, "designated", "maren-kest"]]);
    assert.equal(entry.frame, undefined, "it opens on no first frame");
    const request = compiled(world, scene, "per-shot").find((pass) => pass.target.id === "sh_14")!;
    const prompt = String(request.params.prompt);
    assert.equal((request.params.references as string[])[0], STILL_FILE);
    assert.ok(prompt.startsWith(`Reference assets, by upload order:\n${LIST_LINE}\n@Image2: Maren Kest — `), prompt);
    assert.ok(prompt.includes(`\n\n${OPENING}\n\n`), prompt);
    assert.deepEqual(request.params.openedOn, OPENED_ON);

    const prepared = await subject(world, { kind: "shot", shotId: "sh_14" });
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    assert.equal(prepared.prefill.references[0]!.label, "Shot 13 · last frame");
    assert.ok(prepared.prefill.composer.brief.startsWith(`${previousFrameWords(1, "@Image 1").opening}\n\n`), prepared.prefill.composer.brief);
    const going = dispatch(world, prepared.prefill);
    assert.ok(going.ok, going.ok ? "" : going.reason);
    if (!going.ok) return;
    assert.equal((going.inputs[0]!.params.references as string[])[0], STILL_FILE);
    assert.deepEqual(going.inputs[0]!.params.openedOn, OPENED_ON);
  });

  it("takes its slot first: a lower picture gives way and is named, never the frame", async () => {
    // The row's own id, so its voice route still answers: only the pictures it takes are fewer.
    const two: ManifestModel = { ...WAN, displayName: "Wan Two", accepts: { ...WAN.accepts, referenceImages: 2 } };
    const { world, scene } = worldWith(await fixture(), shots());
    const whole = plan(world, scene, "whole-scene", two);
    const passB = whole.passReferences[1]!;
    assert.deepEqual(passB.bound.map((reference) => reference.sheetId), ["sh_13", "maren-kest"], "the frame, then the lead");
    assert.ok(passB.budget.dropped.length > 0, "something gave way");
    assert.ok(passB.budget.dropped.every((candidate) => candidate.sheetId !== "sh_13"));
    assert.match(passB.budget.notice!, /^Wan Two accepts 2 references: carrying the last frame of shot 13, maren-kest — dropping /);
    const [, pass] = compiled(world, scene, "whole-scene", two);
    assert.deepEqual(pass!.params.references, [STILL_FILE, "references/maren-kest/model-sheet-v4.png"]);
    assert.ok(pass!.dropped.some((drop) => drop.reason === "over the model's reference budget"), "named as a budget drop always was");
  });

  it("refuses, with what to do, where the shot before has no accepted take or its last frame is not cut", async () => {
    const bundle = await fixture();
    const unaccepted = worldWith(bundle, shots(), (production) => { delete (production.selections as Record<string, unknown>)["sh_13"]; });
    const first = "shot 14 opens on shot 13's last frame · accept a take of shot 13 first";
    for (const mode of ["per-shot", "whole-scene"] as const) {
      assert.deepEqual(plan(unaccepted.world, unaccepted.scene, mode).warnings.previousFrames, [{ shotId: "sh_14", number: 14, reason: first }], mode);
      assert.throws(() => compiled(unaccepted.world, unaccepted.scene, mode), (error: Error) => error.message === first, `${mode}: never made from the pictures alone`);
    }
    assert.deepEqual(await boardB(unaccepted.world), { ok: false, reason: `S${first.slice(1)}.` });
    assert.deepEqual(await subject(unaccepted.world, { kind: "shot", shotId: "sh_14" }), { ok: false, reason: `S${first.slice(1)}.` });

    // Accepted, but no still of that take is on the shelf: an accept on a host with no picture tools.
    const uncut = worldWith(bundle, shots(), (_production, world) => { world.artifacts = world.artifacts.filter((artifact) => artifact.id !== STILL_ID); });
    const again = "shot 14 opens on shot 13's last frame, which is not cut yet · accept shot 13's take again";
    assert.throws(() => compiled(uncut.world, uncut.scene, "whole-scene"), (error: Error) => error.message === again);
    assert.deepEqual(await boardB(uncut.world), { ok: false, reason: `S${again.slice(1)}.` });

    // A still of a take the shot before no longer uses is the end of other footage.
    const reselected = worldWith(bundle, shots(), (production) => {
      production.takes.push(clip("tk_01J8G0000000000000000000N9", ["sh_13"], { media: "clip.mp4" }));
      (production.selections as Record<string, { acceptedTakeId?: string; trimInSec: number }>)["sh_13"] = { trimInSec: 0, acceptedTakeId: "tk_01J8G0000000000000000000N9" };
    });
    assert.throws(() => compiled(reselected.world, reselected.scene, "per-shot"), (error: Error) => error.message === again);

    // A model that takes no pictures cannot carry it, and says so.
    const blind: ManifestModel = { ...WAN, id: "wan-blind", displayName: "Wan Blind", accepts: { ...WAN.accepts, referenceImages: 0, referenceAudio: 0 } };
    const { world, scene } = worldWith(await fixture(false), shots());
    assert.throws(() => compiled(world, scene, "per-shot", blind), /shot 14 opens on shot 13's last frame, and Wan Blind takes no pictures · choose a model that takes them/);
  });

  it("finds the still by the take it was cut from, whatever the shot's own frame slot holds", async () => {
    // Shot 14 was drawn first: its slot holds its own frame, which the chain never overwrites.
    const drawn: ArtifactSidecar = { id: "ar_01J8G0000000000000000000D1", kind: "image", file: "frame-sh_14.png", hash: "sha256:8899aabbccddeeff",
      origin: { by: "user" }, links: [], created: CLOCK() } as ArtifactSidecar;
    const { world, scene } = worldWith(await fixture(), shots(), (production, bundle) => {
      bundle.artifacts.push(drawn);
      (production.selections as Record<string, { startFrameArtifactId?: string; trimInSec: number }>)["sh_14"] = { trimInSec: 0, startFrameArtifactId: drawn.id };
    });
    const [, pass] = compiled(world, scene, "whole-scene");
    assert.equal((pass!.params.references as string[])[0], STILL_FILE);
    assert.ok(!(pass!.params.references as string[]).includes("artifacts/frame-sh_14.png"), "a clip made from references sends no frame of its own");
    const prepared = await subject(world, { kind: "shot", shotId: "sh_14" });
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    assert.deepEqual(prepared.prefill.references.filter((reference) => reference.source.source === "artifact").map((reference) => reference.label), ["Shot 13 · last frame"]);
  });

  it("is not asked of a shot inside a board, or of a scene's first shot", async () => {
    const bundle = await fixture();
    // Shot 15 follows shot 14 inside board B: one clip, nothing to carry. Shot 12 has nothing before it.
    const sceneShots = shots({}).map((shot) => (shot.id === "sh_15" || shot.id === "sh_12" ? { ...shot, continuity: { openOnPrevious: true } } : shot));
    const { world, scene } = worldWith(bundle, sceneShots);
    const whole = plan(world, scene, "whole-scene");
    assert.equal(whole.warnings.previousFrames, undefined, "shot 14 has no accepted take, and no pass opens on it");
    assert.ok(whole.passReferences.every((pass) => pass.previousFrame === undefined));
    const passes = compiled(world, scene, "whole-scene");
    assert.ok(passes.every((pass) => pass.params.openedOn === undefined && !String(pass.params.prompt).includes("last frame")));
    // Shot by shot it is its own clip, and is asked.
    assert.deepEqual(plan(world, scene, "per-shot").warnings.previousFrames, [
      { shotId: "sh_15", number: 15, reason: "shot 15 opens on shot 14's last frame · accept a take of shot 14 first" },
    ]);
  });

  it("heads an unbroken take with the words, where the shot that opens the board shares its set-up with the next (issue 3455)", async () => {
    // Shot 15 holds shot 14's set-up, so the board is one take: it opens on the frame before, from another angle, and runs on.
    const held = shots().map((shot) => (shot.id === "sh_15" ? { ...shot, camera: "MS over Bray's shoulder · handheld" } : shot));
    const { world } = worldWith(await fixture(), held);
    const prepared = await boardB(world);
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    const going = dispatch(world, prepared.prefill);
    assert.ok(going.ok, going.ok ? "" : going.reason);
    if (!going.ok) return;
    const wire = String(going.inputs[0]!.params.prompt);
    assert.ok(wire.includes(`Shot 1, 0.0 to 9.0 seconds, one unbroken take with no cut inside it: ${OPENING}\nCAMERA ANCHOR\nMS over Bray's shoulder · handheld\n0.0 to 5.0 seconds: Maren Kest faces Bray Half-Hitch on the stair of The Vigil.`), wire);
    assert.match(wire, /^5\.0 to 9\.0 seconds: Bray Half-Hitch looks past her at the water\.$/m);
    assert.equal(wire.split(OPENING).length, 2, "said once, at the head of the take");
    assert.ok(!wire.includes("Hard cut"), "one take has no cut to place");
    assert.equal((going.inputs[0]!.params.references as string[])[0], STILL_FILE, "and the frame still rides first");
    assert.deepEqual(going.inputs[0]!.params.openedOn, OPENED_ON);
  });

  it("leaves a route that opens on a true first frame as it was", async () => {
    const framed: ManifestModel = {
      id: "seedance-like", provider: "fal", capability: "video", displayName: "Seedance-like",
      accepts: { referenceImages: 9, startFrame: false, endFrame: false },
      limits: { maxDurationSec: 15, durations: { "5": "5", "10": "10", "15": "15" } }, pricing: { kind: "perSecond", microUsdPerSecond: 20_000 },
      modes: { "first-frame": { route: "acme/seedance-like/image-to-video", locked: ["aspect"] } },
    };
    const bundle = await fixture(false);
    // Clips from frames, as every production made before the choice: the frame goes alone.
    const frames = worldWith(bundle, shots(), (production) => { production.meta = { ...production.meta, clipsFrom: "frames" }; });
    const first = compiled(frames.world, frames.scene, "per-shot", framed).find((pass) => pass.target.id === "sh_14")!;
    assert.deepEqual(first.route, { kind: "frame", mode: "first-frame", endpoint: "acme/seedance-like/image-to-video" });
    assert.deepEqual(first.params.references, [STILL_FILE]);
    assert.equal(first.params.startFrame, STILL_FILE);
    assert.deepEqual(first.params.frameArtifact, { id: STILL_ID, hash: "sha256:0011223344556677" });
    assert.equal(first.params.openedOn, undefined);
    assert.ok(!String(first.params.prompt).includes("the last frame of the shot before"));
    assert.ok(first.dropped.some((drop) => drop.reason === "the frame route takes one image — the boundary frame rides instead"));
    // The same model, where the production makes its clips from references: a picture among pictures.
    const references = worldWith(bundle, shots());
    const second = compiled(references.world, references.scene, "per-shot", framed).find((pass) => pass.target.id === "sh_14")!;
    assert.equal(second.route.kind, "reference");
    assert.equal((second.params.references as string[])[0], STILL_FILE);
    assert.ok((second.params.references as string[]).length > 1);
    assert.ok(String(second.params.prompt).includes("Image 1: the last frame of the shot before this clip."), "a route with no syntax of its own reads the plain words");
    assert.ok(String(second.params.prompt).includes("Carries on from image 1 at the same moment"));
  });

  it("asks again at dispatch: a session that outlived the take, or lost the picture, is refused", async () => {
    const bundle = await fixture();
    const { world } = worldWith(bundle, shots());
    const opened = await boardB(world);
    assert.ok(opened.ok, opened.ok ? "" : opened.reason);
    if (!opened.ok) return;

    // Shot 13's take is accepted again: a second still of the same end is cut, and shot 14's slot moves to it.
    // The session holds the first, which is as much the end of that take as it was, and goes as it stands.
    const AGAIN = "ar_01J8G0000000000000000000F3";
    const again = worldWith(bundle, shots(), (production, next) => {
      next.artifacts.push(still({ id: AGAIN as never, file: "boundary-sh_14-000000f3.png", hash: "sha256:8899aabbccddeeff" as never, created: "2026-12-02T12:00:00.000Z" }));
      (production.selections as Record<string, { startFrameArtifactId?: string; trimInSec: number }>)["sh_14"] = { trimInSec: 0, startFrameArtifactId: AGAIN };
    });
    const held = dispatch(again.world, opened.prefill);
    assert.ok(held.ok, held.ok ? "" : held.reason);
    if (held.ok) assert.deepEqual(held.inputs[0]!.params.openedOn, OPENED_ON, "and the take names the still it carried");

    // Shot 13 accepts another take, and its end is cut and filed: the session still holds the old still.
    const NEW_TAKE = "tk_01J8G0000000000000000000N9", NEW_STILL = "ar_01J8G0000000000000000000F2";
    const moved = worldWith(bundle, shots(), (production, next) => {
      production.takes.push(clip(NEW_TAKE, ["sh_13"], { media: "clip.mp4" }));
      (production.selections as Record<string, { acceptedTakeId?: string; trimInSec: number }>)["sh_13"] = { trimInSec: 0, acceptedTakeId: NEW_TAKE };
      next.artifacts.push(still({ id: NEW_STILL as never, file: "boundary-sh_14-000000f2.png", boundaryExtraction: { sourceTakeId: NEW_TAKE as never, mediaTakeId: NEW_TAKE as never, atSec: null, method: "ffmpeg-frame/1" } }));
    });
    assert.deepEqual(dispatch(moved.world, opened.prefill), {
      ok: false, reason: "Shot 14 opens on shot 13's last frame, and shot 13 has accepted another take since · rebuild the session.",
    });
    // Opened again, it carries the new one.
    const rebuilt = await boardB(moved.world);
    assert.ok(rebuilt.ok, rebuilt.ok ? "" : rebuilt.reason);
    if (!rebuilt.ok) return;
    const going = dispatch(moved.world, rebuilt.prefill);
    assert.ok(going.ok, going.ok ? "" : going.reason);
    if (going.ok) assert.deepEqual(going.inputs[0]!.params.openedOn, { takeId: NEW_TAKE, shotId: "sh_13", artifact: { id: NEW_STILL, hash: "sha256:0011223344556677" }, atSec: null });

    // A session opened before the shot asked carries no frame, and is not sent without one.
    const before = await boardB(worldWith(bundle, shots({})).world);
    assert.ok(before.ok, before.ok ? "" : before.reason);
    if (!before.ok) return;
    assert.deepEqual(dispatch(world, before.prefill), { ok: false, reason: "Shot 14 opens on shot 13's last frame, which is not attached · rebuild the session." });
    // The shot before loses its take: the same words the plan refuses in.
    const unaccepted = worldWith(bundle, shots(), (production) => { delete (production.selections as Record<string, unknown>)["sh_13"]; });
    assert.deepEqual(dispatch(unaccepted.world, opened.prefill), { ok: false, reason: "Shot 14 opens on shot 13's last frame · accept a take of shot 13 first." });
  });

  it("the durable plan holds the pass as compiled: waiting on nothing, its frame and its references named", async () => {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    const { world, scene } = worldWith(structuredClone(store.getBundle()), shots());
    const aggregate = await compileDispatchPlan(store, {
      worldId: WORLD_ID, productionId: PRODUCTION, scene, plan: plan(world, scene, "whole-scene"), model: WAN, world,
      policy: "review-gated", requestId: "01J8G2000000000000000000R1", clock: CLOCK,
    });
    const passB = aggregate.passes[1]!;
    // The still exists when the plan is made, so nothing is bound later and nothing is waited for.
    assert.deepEqual(passB.dependsOn, []);
    assert.deepEqual(passB.compiled.frame, { artifactId: STILL_ID, file: STILL_FILE, hash: "sha256:0011223344556677" });
    assert.deepEqual(passB.compiled.params["openedOn"], OPENED_ON);
    assert.deepEqual(passB.carries?.frame, { shotId: "sh_14", number: 14 }, "the card names the shot the frame is on");
    assert.equal(passB.carries?.fromReferences, true, "and that the clip is made from references");
    assert.equal(aggregate.passes[0]!.compiled.frame, undefined, "the first board opens on nothing");
  });

  it("the landed take, and each shot's segment of it, says which take and still it opened on", async () => {
    const dir = await makeTempWorld();
    const store = await WorldStore.open(dir, { clock: CLOCK });
    closeOnCleanup(() => store.close());
    const landingDir = "productions/saltlight/incoming/sc_04-pass-1";
    await mkdir(join(dir, landingDir), { recursive: true });
    await writeFile(join(dir, landingDir, "output-1.mp4"), Buffer.from("fake-mp4"));
    const job: Job = {
      id: "jb_01J8G0000000000000000000J1", idempotencyKey: "01J8G1000000000000000000J1", worldId: WORLD_ID, productionId: PRODUCTION,
      target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_14", "sh_15"] }, capability: "video", provider: "higgsfield", model: WAN.id,
      params: {
        prompt: "board B", references: [STILL_FILE, "references/maren-kest/model-sheet-v4.png"], openedOn: OPENED_ON, durationSec: 9,
        shotPlan: [{ shotId: "sh_14", number: 14, startSec: 0, endSec: 5 }, { shotId: "sh_15", number: 15, startSec: 5, endSec: 9 }],
        provenance: { canonRevision: 1, sheets: {} },
      },
      estimatedMicroUsd: 100_000, status: "succeeded", providerJobId: "hf_1", attempt: 1, landing: { dir: landingDir },
      landedFiles: [`${landingDir}/output-1.mp4`], error: null, createdAt: "2026-12-01T11:00:00Z", updatedAt: "2026-12-01T11:05:00Z",
    };
    const takes = await recordTakesFromJob(store, job, null);
    assert.equal(takes.length, 3, "the board's take and a segment a shot");
    for (const take of takes) assert.deepEqual(take.params["openedOn"], OPENED_ON, take.id);
    assert.equal(takes[0]!.references[0], STILL_FILE, "and the picture is the first of its references");
    assert.equal(takes[0]!.startFrame, undefined, "it is the frame before the clip, not the clip's own first");
  });
});
