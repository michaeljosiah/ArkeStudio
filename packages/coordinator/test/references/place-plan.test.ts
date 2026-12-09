import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  orderedShots, PLACE_PLAN_SCHEMA_VERSION, PlacePlanSchema, SceneRecordSchema, placePictureStale, planPrintPositions,
  type ClientMessage, type DomainEvent, type Job, type ManifestModel, type PlacePlan, type PlacePlanChange, type SceneRecord, type StagingFigure, type StagingSet,
} from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { encodePng } from "../../src/references/png.js";
import type { EnqueueInput } from "../../src/queue/dispatcher.js";
import { recordReferenceTake } from "../../src/references/takes.js";
import { acceptPositionPicture } from "../../src/references/position-picture.js";
import { preparePlacePlanAction, executePlacePlanAction, placePlanActionPreview } from "../../src/world-chat/place-plan.js";
import { fakeJobQueue } from "../fake-job-queue.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { readWorldMeta, scanWorld } from "../../src/world/scan.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

/**
 * A place's plan (design turn 285, issue 2302). The fixture's three scenes are all set on the
 * Vigil, which is the case the feature exists for: one room, shot in three scenes. What the tests
 * ask is whether the room stays one room. A set changed in one scene has changed in the others in
 * the same commit, a scene that never carried the place's set takes it rather than replacing it,
 * and a refusal leaves no half of a plan behind.
 */

const CLOCK = "2026-11-20T12:00:00.000Z";
const PRODUCTION = "saltlight";
const PLACE = "the-vigil";
const FIRST = { file: "04-the-verse-rises", id: "sc_04" };
const SECOND = { file: "02-the-tables-say-neap", id: "sc_02" };
const THIRD = { file: "06-slack-water", id: "sc_06" };

const DECK: StagingSet[] = [
  { name: "deck", x: 0, z: 0, w: 6, h: 3, d: 8, kit: { kind: "room" } },
  { name: "chart table", x: 1, z: -2, w: 1.2, h: .75, d: .8, kit: { kind: "table", seats: 2 } },
];
const HOLD: StagingSet[] = [{ name: "hold", x: 0, z: 0, w: 4, h: 2.2, d: 5 }];
const CAST = [{ sheetId: "maren-kest", x: -1, z: 0 }, { sheetId: "ione-vale", x: 1, z: 0 }];

async function harness(models?: ManifestModel[]) {
  const { root, worldDir } = await makeTempRoot();
  const provider = new FsWorldProvider(root, { clock: () => CLOCK });
  await provider.listWorlds();
  await provider.loadWorld(WORLD_ID);
  // The world's lock beats until it is closed: left open, the file never ends.
  closeOnCleanup(() => provider.close());
  const events: DomainEvent[] = [];
  const coordinator = new Coordinator({
    provider, adapter: null, changeLogPath: join(root, "logs", "changes.jsonl"), appVersion: "test",
    ...(models ? { manifest: { manifestVersion: 1, generated: CLOCK, models } } : {}),
    observeEvent: (event) => events.push(event),
  });
  const send = (msg: ClientMessage) => coordinator.dispatch(msg);
  const store = () => provider.openStore()!;
  const bundle = () => store().getBundle();
  const scene = async (which: { file: string }): Promise<SceneRecord> =>
    SceneRecordSchema.parse(JSON.parse(await readFile(join(worldDir, "productions", PRODUCTION, "scenes", `${which.file}.json`), "utf8")));
  const planOnDisk = async (sheetId = PLACE): Promise<PlacePlan | null> => {
    try { return PlacePlanSchema.parse(JSON.parse(await readFile(join(worldDir, "references", sheetId, "plan.json"), "utf8"))); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  };
  /** A Keep on the scene's first shot: shared marks and set, and a still camera. */
  const stage = async (which: { file: string; id: string }, sets: StagingSet[], extra: { position?: number; baseVersion?: number; cast?: StagingFigure[] } = {}) => {
    const current = await scene(which);
    const shot = orderedShots(current)[0]!;
    const duration = shot.durationSec ?? 4;
    const camera = { p: [0, 1.5, 3] as [number, number, number], l: [0, 1, 0] as [number, number, number] };
    await send({
      kind: "scene-command", worldId: WORLD_ID, productionId: PRODUCTION, sceneFile: which.file, sceneId: which.id, baseVersion: extra.baseVersion ?? current.version,
      command: { kind: "edit-stage", shotId: shot.id, blocking: { cast: extra.cast ?? CAST, sets },
        staging: { keys: [{ t: 0, ...camera }, { t: duration, ...camera }], ...(extra.position === undefined ? {} : { position: extra.position }) } },
    });
  };
  const change = (value: PlacePlanChange, from?: { file: string; id: string }, sheetId = PLACE) => send({
    kind: "place-plan", worldId: WORLD_ID, sheetId, change: value,
    ...(from ? { from: { productionId: PRODUCTION, sceneFile: from.file, sceneId: from.id } } : {}),
  });
  const add = (from?: { file: string; id: string }, name?: string) =>
    change({ op: "add-position", p: [0, 1.5, 3], l: [0, 1, 0], focalMm: 35, ...(name === undefined ? {} : { name }) }, from);
  const failures = () => events.filter((event): event is Extract<DomainEvent, { type: "command.failed" }> => event.type === "command.failed" && event.command === "place-plan");
  const refusals = () => events.filter((event): event is Extract<DomainEvent, { type: "scene.write-refused" }> => event.type === "scene.write-refused");
  return { worldDir, send, store, bundle, scene, planOnDisk, stage, change, add, failures, refusals, coordinator, events };
}

it("refuses a reviewed first camera when another staged scene's pending set replacement changes", async () => {
  const h = await harness();
  await h.stage(FIRST, DECK);
  await h.stage(SECOND, HOLD);
  const edit = preparePlacePlanAction(h.store(), { kind: "production-place-plan", productionId: PRODUCTION, sheetId: PLACE, sceneId: FIRST.id,
    change: { op: "add-position", p: [0, 1.5, 4], l: [0, 1, 0], focalMm: 35 }, checkReceiptIds: ["check_01J00000000000000000000001"] });
  const preview = await placePlanActionPreview(h.store(), edit, [{ kind: "sheet", id: PLACE, label: PLACE }]);
  assert.match(preview.shown.ripples.join(" "), /other staged scene/);
  const shifted = HOLD.map(piece => ({ ...piece, x: 2 }));
  await h.stage(SECOND, shifted);
  const first = await h.scene(FIRST), second = await h.scene(SECOND);
  const requestId = "01J00000000000000000000002";
  // Bypass the outer read fence here to test the writer's own serialized verification.
  await assert.rejects(executePlacePlanAction(h.store(), edit, preview.changeDigest, { requestId, source: "test", precondition: () => null }), /changed after review/);
  assert.equal(await h.planOnDisk(), null);
  assert.deepEqual(await h.scene(FIRST), first);
  assert.deepEqual(await h.scene(SECOND), second);
  assert(!(await readFile(join(h.worldDir, "changes.jsonl"), "utf8")).includes(requestId));
});

it("queues the position's real grey and reviews the frozen take on its original camera, outside the six location views", async () => {
  const model: ManifestModel = { id: "plan-image", displayName: "Plan image", capability: "image", provider: "fal",
    accepts: { referenceImages: 2, startFrame: false, endFrame: false }, limits: { aspects: ["16:9"] },
    pricing: { kind: "perImage", microUsdPerImage: 40_000, microUsdPerReferenceImage: 5_000 } };
  const oneSlot = { ...model, id: "single-ref", accepts: { ...model.accepts, referenceImages: 1 } };
  const h = await harness([model, oneSlot]);
  const inputs: EnqueueInput[] = [];
  const jobIds = ["jb_01KZPR883W8B49PZTR1GE3F1S4", "jb_01KZPR883W8B49PZTR1GE3F1S5"] as const;
  const queue = fakeJobQueue(() => []);
  queue.enqueue = async input => { inputs.push(input); return { id: jobIds[inputs.length - 1] } as Job; };
  h.coordinator["jobQueue"] = queue;
  await h.stage(FIRST, DECK);
  await h.add(FIRST, "Bridge");
  const plan = (await h.planOnDisk())!, { p, l, focalMm } = plan.positions[0]!;
  const binding = { n: 1, setVersion: plan.version, aspect: "16:9", camera: { p, l, focalMm } };
  const grey = await readFile(new URL("../fixtures/position-grey.jpg", import.meta.url));
  const draw = { kind: "generate-location-view", modelId: model.id, sheetId: PLACE, worldId: WORLD_ID,
    name: "Bridge", count: 1, requestId: "01J8F3K2QW9VZX4N7M0RTYB6HC",
    positionPicture: { ...binding, jpegBase64: grey.toString("base64") } } as const;
  await h.send({ ...draw, positionPicture: { ...draw.positionPicture, setVersion: binding.setVersion + 1 } });
  await h.send({ ...draw, positionPicture: { ...draw.positionPicture, jpegBase64: "AAAA" } });
  await h.send({ ...draw, modelId: oneSlot.id });
  assert.match(JSON.stringify(h.events.at(-1)), /needs 2 reference images/);
  assert.equal(inputs.length, 0, "an obsolete capture, invalid grey or missing reference slot cannot incur spend");
  await h.send(draw);
  assert.equal(inputs.length, 1, JSON.stringify(h.events.at(-1)));
  const input = inputs[0]!;
  assert.equal(input.estimatedMicroUsd, 50_000, "grey and the fixture world's look both ride");
  const [pin] = input.params.generationQuoteReferences as { file: string; hash: string }[];
  assert.equal(pin!.file, (input.params.references as string[])[0]);
  assert.deepEqual(await readFile(join(h.worldDir, pin!.file)), grey);
  assert.deepEqual(input.params.positionPicture, binding);
  const land = async (request: EnqueueInput, id: string, bytes: Uint8Array = grey) => {
    const landed = `${request.landing!.dir}/${request.landing!.name}`;
    await mkdir(join(h.worldDir, request.landing!.dir), { recursive: true });
    await writeFile(join(h.worldDir, landed), bytes);
    const result = await recordReferenceTake(h.store(), { ...request, id, createdAt: CLOCK, landedFiles: [landed] } as Job);
    assert.ok(result);
    return result;
  };
  const take = await land(input, jobIds[0]);
  await h.change({ op: "edit-position", n: 1, p: [5, 2, 5] });
  await h.send({ kind: "accept-location-view", worldId: WORLD_ID, sheetId: PLACE, name: "Bridge",
    selection: { source: "take", takeId: take.id } });
  const saved = (await h.planOnDisk())!, position = saved.positions[0]!, picture = position.pictures?.[0];
  assert.ok(picture, JSON.stringify(h.events.at(-1)));
  assert.equal(picture.file, `takes/${take.id}/${take.media}`);
  assert.deepEqual(picture.camera, binding.camera);
  assert(placePictureStale(saved, position, picture));
  assert.equal(h.bundle().referenceReviews.filter(review => review.takeId === take.id && review.decision === "accept").length, 1);
  assert(!h.bundle().referenceKits.some(kit => kit.locationViews?.some(view => view.sourceTakeId === take.id)));
  await assert.rejects(acceptPositionPicture(h.store(), "elsewhere", take), /not this place/);
  await h.send(draw);
  assert.equal(inputs.length, 1, "a camera move before a second press refuses it without queuing");
  await h.send({ ...draw, requestId: "01J8F3K2QW9VZX4N7M0RTYB6HD", positionPicture: { ...draw.positionPicture, camera: { ...binding.camera, p: position.p } } });
  assert.equal(inputs.length, 2);
  assert.notEqual(inputs[0]!.idempotencyKey, inputs[1]!.idempotencyKey);
  const square = encodePng({ width: 96, height: 96, pixels: new Uint8Array(96 * 96 * 4) });
  // An APP1 Exif block with a single orientation tag (6 = display 90° clockwise).
  const exif = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
  const turned = Buffer.concat([grey.subarray(0, 2), exif, grey.subarray(2)]);
  for (const [id, bytes, reason] of [
    ["jb_01KZPR883W8B49PZTR1GE3F1S6", square, /96 × 96.*16:9/],
    ["jb_01KZPR883W8B49PZTR1GE3F1S7", turned, /720 × 1280.*16:9/],
  ] as const) {
    const wrongShape = await land(inputs[1]!, id, bytes);
    await h.send({ kind: "accept-location-view", worldId: WORLD_ID, sheetId: PLACE, name: "Bridge",
      selection: { source: "take", takeId: wrongShape.id } });
    const refused = h.events.at(-1);
    assert(refused?.type === "command.failed" && refused.command === "accept-location-view");
    assert.match(refused.reason, reason);
    assert.deepEqual((await h.planOnDisk())!.positions[0]!.pictures, [picture]);
    assert(!h.bundle().referenceReviews.some(review => review.takeId === wrongShape.id), "a wrong-shape take stays undecided");
  }
  const rounded = encodePng({ width: 320, height: 182, pixels: new Uint8Array(320 * 182 * 4) });
  const redraw = await land(inputs[1]!, jobIds[1], rounded);
  await h.send({ kind: "accept-location-view", worldId: WORLD_ID, sheetId: PLACE, name: "Bridge", selection: { source: "take", takeId: redraw.id } });
  const redrawn = (await h.planOnDisk())!.positions[0]!;
  assert.deepEqual(redrawn.pictures?.map(item => item.sourceTakeId), [redraw.id], "a redraw replaces only this aspect's slot");
  assert.deepEqual(await readFile(join(h.worldDir, "references", PLACE, picture.file)), grey, "the earlier reviewed take survives");
  await h.change({ op: "remove-position", n: 1 });
  await h.add(FIRST, "Bridge");
  await assert.rejects(acceptPositionPicture(h.store(), PLACE, take), /no longer exists/);
  const replacement = (await h.planOnDisk())!.positions[0]!;
  assert.equal(replacement.n, 2);
  assert.equal(replacement.pictures, undefined, "an identically named new camera cannot inherit the retired camera's take");
});

describe("filing a Plan export", () => {
  it("files owned scene and location PNGs, deduplicates retries, and refuses a moved scene or invalid image", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK); await h.add(FIRST);
    const image = Buffer.from(encodePng({ width: 3200, height: 8, pixels: new Uint8Array(3200 * 8 * 4) }));
    const scene = await h.scene(FIRST);
    const command = { kind: "export-place-plan", worldId: WORLD_ID, sheetId: PLACE, setVersion: 1,
      requestId: "01KBA000000000000000000001", positions: planPrintPositions((await h.planOnDisk())!.positions), png: image.toString("base64") } as const;
    const fromScene = { ...command, requestId: "01KBA000000000000000000002", scene: { productionId: PRODUCTION, sceneId: scene.id, version: scene.version } };
    for (const msg of [command, fromScene, fromScene]) await h.send(msg);
    const artifacts = (await scanWorld(h.worldDir)).bundle.artifacts.filter(row => row.origin.by === "system" && row.origin.producedBy.startsWith("place-plan:"));
    assert.equal(artifacts.length, 2, JSON.stringify(h.events.filter(e => e.type === "command.failed")));
    for (const artifact of artifacts) {
      assert.deepEqual(await readFile(join(h.worldDir, "artifacts", artifact.file)), image);
      if (artifact.id === `ar_${command.requestId}`) {
        assert.deepEqual(artifact.links, [PLACE]); assert.equal(artifact.production, undefined);
      } else {
        assert.deepEqual(artifact.links, [PRODUCTION, scene.id]); assert.equal(artifact.production, PRODUCTION);
      }
    }
    const other = { ...fromScene, requestId: "01KBA000000000000000000003" };
    await h.send({ ...other, scene: { ...fromScene.scene, version: scene.version + 1 } });
    await h.send({ ...other, png: "bm90IGEgcG5n" });
    const tiny = encodePng({ width: 1, height: 1, pixels: new Uint8Array(4) });
    await h.send({ ...other, png: Buffer.from(tiny).toString("base64") });
    const reasons = h.events.flatMap(e => e.type === "command.failed" && e.requestId === other.requestId ? [e.reason] : []);
    assert.equal(reasons.length, 3);
    assert.match(reasons[0]!, /plan changed/i);
    assert.match(reasons[1]!, /complete PNG/);
    assert.match(reasons[2]!, /3200 px/);
    await h.add(undefined, "At the hatch");
    await h.send(other);
    assert.equal(h.events.filter(e => e.type === "command.failed" && e.requestId === other.requestId && /plan changed/i.test(e.reason)).length, 2);
    assert(!h.bundle().artifacts.some(row => row.id === `ar_${other.requestId}`));
    const receipts = () => h.events.filter(e => e.type === "artifact.filed-batch" && e.requestId === fromScene.requestId);
    assert.equal(receipts().length, 2);
    await h.send(fromScene);
    assert.equal(receipts().length, 3, "a retry still acknowledges a print that was already filed before the change");
  });
});

describe("a place's first plan", () => {
  it("is refused while there is no set to stand a camera in, and leaves nothing behind", async () => {
    const h = await harness();
    const before = (await readWorldMeta(h.worldDir)).schemaVersion;
    await h.add();
    assert.match(h.failures().at(-1)!.reason, /no set yet/);
    await h.add(THIRD);
    assert.match(h.failures().at(-1)!.reason, /no set yet/, "a scene nobody has staged has no set to give");
    await h.change({ op: "add-position", p: [0, 1.5, 3], l: [0, 1, 0], focalMm: 35 }, FIRST, "maren-kest");
    assert.match(h.failures().at(-1)!.reason, /not a location/);
    assert.equal(await h.planOnDisk(), null);
    assert.equal((await readWorldMeta(h.worldDir)).schemaVersion, before, "a refusal raises nothing");
    assert.deepEqual(h.bundle().placePlans, []);
  });

  it("takes its set from the scene it was made in, and every other staged scene set there follows in the same commit", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.stage(SECOND, HOLD);
    const second = await h.scene(SECOND), third = await h.scene(THIRD);
    assert.deepEqual(second.blocking!.sets, HOLD, "until the place has a plan, each scene keeps its own set");

    await h.add(FIRST);
    assert.deepEqual(h.failures(), []);
    const plan = (await h.planOnDisk())!;
    assert.deepEqual(plan, { sheetId: PLACE, version: 1, sets: DECK, positions: [{ n: 1, name: "Position 1", p: [0, 1.5, 3], l: [0, 1, 0], focalMm: 35 }], next: 2 });
    assert.deepEqual(h.bundle().placePlans, [plan], "the bundle carries it");

    const followed = await h.scene(SECOND);
    assert.deepEqual(followed.blocking!.sets, DECK, "the other staged scene now stands in the place's set");
    assert.deepEqual(followed.blocking!.cast, second.blocking!.cast, "its marks are its own");
    assert.equal(followed.blocking!.version, second.blocking!.version + 1, "so a playblast of the old room reads stale");
    assert.equal(followed.version, second.version + 1, "and a Keep composed against the old room is refused");
    assert.deepEqual(await h.scene(THIRD), third, "a scene nobody has staged has nowhere to hold a set");

    assert.equal((await readWorldMeta(h.worldDir)).schemaVersion, PLACE_PLAN_SCHEMA_VERSION);
    await assert.rejects(readWorldMeta(h.worldDir, { supports: PLACE_PLAN_SCHEMA_VERSION - 1 }), /newer|version|schema/i, "a build before the Plan refuses the world by name");
    assert.deepEqual((await scanWorld(h.worldDir)).problems, []);
  });
});

describe("a place's positions", () => {
  it("are changed one at a time, numbered once, and a refusal keeps the plan as it was", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.add(FIRST, "The wide");
    await h.add(undefined, "On Maren");
    await h.add(undefined, "the  WIDE");
    assert.match(h.failures().at(-1)!.reason, /Another position is named/);
    await h.change({ op: "edit-position", n: 2, name: "On Maren, close", focalMm: 65, words: { subject: { kind: "cast", sheetId: "maren-kest" }, size: "close-up", angle: "eye", side: "front" } });
    await h.change({ op: "remove-position", n: 1 });
    await h.add();
    const plan = (await h.planOnDisk())!;
    assert.deepEqual(plan.positions.map((position) => [position.n, position.name, position.focalMm]), [[2, "On Maren, close", 65], [3, "Position 3", 35]]);
    assert.equal(plan.positions[0]!.words?.size, "close-up");
    assert.equal(plan.next, 4, "a number is never reused");
    assert.equal(plan.version, 1, "moving a camera is not a change to the set");
    assert.deepEqual((await h.scene(FIRST)).blocking!.sets, DECK);
    await h.change({ op: "edit-position", n: 1, name: "Gone" });
    assert.match(h.failures().at(-1)!.reason, /Position 1 is not on this plan/);
  });
});

describe("the place's set, once it has one", () => {
  it("moves with a Stage edit in any scene that carries it, for every scene set there", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.stage(SECOND, HOLD);
    await h.add(FIRST);
    const stale = await h.scene(SECOND);

    // The second scene carries the place's set now, so a Keep there that changes it is the place's change.
    const wider: StagingSet[] = [...DECK, { name: "binnacle", x: -1, z: 1, w: .5, h: 1.2, d: .5 }];
    await h.stage(SECOND, wider);
    assert.deepEqual(h.refusals(), []);
    const plan = (await h.planOnDisk())!;
    assert.deepEqual(plan.sets, wider);
    assert.equal(plan.version, 2, "the set's own version moved");
    assert.equal(plan.positions.length, 1, "and its positions stand where they stood");
    assert.deepEqual((await h.scene(FIRST)).blocking!.sets, wider, "the first scene follows");

    // A Keep that changes nothing about the set leaves the place alone.
    await h.stage(FIRST, wider);
    assert.equal((await h.planOnDisk())!.version, 2);

    // A Keep composed against the room as it was is refused by the scene's own version.
    const before = await h.scene(SECOND);
    await h.stage(SECOND, HOLD, { baseVersion: stale.version });
    assert.equal(h.refusals().length, 1);
    assert.deepEqual(await h.scene(SECOND), before);
    assert.deepEqual((await h.planOnDisk())!.sets, wider);
  });

  it("is not changed under a scene whose people ride a piece the new set lacks", async () => {
    const h = await harness();
    const CAR: StagingSet[] = [...DECK, { name: "launch", group: "launch", x: 2, z: 2, w: 2, h: 1, d: 4 }];
    const aboard: StagingFigure[] = [{ sheetId: "maren-kest", x: 0, z: 0, parent: "launch" }, { sheetId: "ione-vale", x: 1, z: 0 }];
    await h.stage(FIRST, DECK);
    await h.stage(SECOND, CAR, { cast: aboard });
    const second = await h.scene(SECOND);

    // The first plan would take the first scene's set, which has no launch for her to stand in.
    await h.add(FIRST);
    assert.match(h.failures().at(-1)!.reason, /rides a piece this set does not have/);
    assert.match(h.failures().at(-1)!.reason, /The tables say neap|shot \d+/i, "the scene and the shot are named");
    assert.equal(await h.planOnDisk(), null, "nothing of the plan is written");
    assert.deepEqual(await h.scene(SECOND), second, "and the other scene is as it was");

    // Made from the scene that has the launch, the plan lands, and a later edit that takes the launch away is refused.
    await h.add(SECOND);
    assert.deepEqual((await h.planOnDisk())!.sets, CAR);
    assert.deepEqual((await h.scene(FIRST)).blocking!.sets, CAR, "the first scene follows: nothing of its own rode a piece");
    const first = await h.scene(FIRST);
    await h.stage(FIRST, DECK);
    assert.equal(h.refusals().length, 1, "refused where the edit was made");
    assert.deepEqual(await h.scene(FIRST), first);
    assert.deepEqual([(await h.planOnDisk())!.version, (await h.planOnDisk())!.sets], [1, CAR]);
  });

  it("is taken by a scene that did not carry it, whatever that scene's command said about sets", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.add(FIRST);
    // The third scene was never staged: its first Keep arrives with a set of its own.
    await h.stage(THIRD, HOLD);
    assert.deepEqual(h.refusals(), []);
    const third = await h.scene(THIRD);
    assert.deepEqual(third.blocking!.sets, DECK, "the place's set, not the one the command brought");
    assert.deepEqual(third.blocking!.cast, CAST, "its marks are kept");
    const plan = (await h.planOnDisk())!;
    assert.deepEqual([plan.version, plan.sets], [1, DECK], "a scene that never carried the set cannot change it");
  });

  it("goes with a scene that is moved into the place, and stays behind when a scene leaves", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.add(FIRST);
    await h.stage(SECOND, DECK);
    const edit = async (which: { file: string; id: string }, location: string) => h.send({
      kind: "scene-command", worldId: WORLD_ID, productionId: PRODUCTION, sceneFile: which.file, sceneId: which.id, baseVersion: (await h.scene(which)).version,
      command: { kind: "edit-scene", inherits: { location } },
    });
    await edit(SECOND, "the-saltmarket");
    await h.stage(SECOND, HOLD);
    assert.deepEqual((await h.scene(SECOND)).blocking!.sets, HOLD, "elsewhere, its set is its own again");
    assert.deepEqual((await h.planOnDisk())!.sets, DECK);
    assert.equal(await h.planOnDisk("the-saltmarket"), null, "and no plan is made for a place nobody planned");

    const away = await h.scene(SECOND);
    await edit(SECOND, PLACE);
    const back = await h.scene(SECOND);
    assert.deepEqual(back.blocking!.sets, DECK, "back on the Vigil, it stands in the Vigil's set");
    assert.equal(back.blocking!.version, away.blocking!.version + 1, "the room under its marks changed");
    assert.equal((await h.planOnDisk())!.version, 1);
  });
});

describe("what an older build must not open", () => {
  it("is fenced by a shot that names a position, before any plan is written", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    assert.ok((await readWorldMeta(h.worldDir)).schemaVersion < PLACE_PLAN_SCHEMA_VERSION);
    await h.stage(FIRST, DECK, { position: 3 });
    assert.deepEqual(h.refusals(), []);
    assert.equal(orderedShots(await h.scene(FIRST))[0]!.staging!.position, 3);
    assert.equal((await readWorldMeta(h.worldDir)).schemaVersion, PLACE_PLAN_SCHEMA_VERSION);
  });

  it("lets a scene be edited while its place's plan cannot be read, and never writes over that plan", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.add(FIRST);
    const broken = "{ not a plan";
    await writeFile(join(h.worldDir, "references", PLACE, "plan.json"), broken);
    await h.stage(FIRST, HOLD);
    assert.deepEqual(h.refusals(), [], "a broken plan does not stop an edit to a scene set there");
    assert.deepEqual((await h.scene(FIRST)).blocking!.sets, HOLD);
    await h.add();
    assert.equal(h.failures().length, 1, "but a change to the plan itself is refused");
    assert.equal(await readFile(join(h.worldDir, "references", PLACE, "plan.json"), "utf8"), broken, "and the file a person may yet mend is left alone");
  });

  it("reports a plan moved by hand to another place's folder, and draws it nowhere", async () => {
    const h = await harness();
    await h.stage(FIRST, DECK);
    await h.add(FIRST);
    const raw = await readFile(join(h.worldDir, "references", PLACE, "plan.json"), "utf8");
    await mkdir(join(h.worldDir, "references", "the-saltmarket"), { recursive: true });
    await writeFile(join(h.worldDir, "references", "the-saltmarket", "plan.json"), raw);
    const scan = await scanWorld(h.worldDir);
    assert.deepEqual(scan.bundle.placePlans.map((plan) => plan.sheetId), [PLACE]);
    assert.ok(scan.problems.some((problem) => problem.path === "references/the-saltmarket/plan.json"), "named by the path a person can open");
  });
});
