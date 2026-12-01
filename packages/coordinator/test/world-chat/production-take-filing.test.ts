import assert from "node:assert/strict";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BenchSessionSchema, newId, type ManifestModel, type ModelManifest, type SessionId, type WorldChatProductionTakeFileAction, type BenchRequestSnapshot } from "@arke-studio/contracts";
import { ProductionTakeFiling } from "../../src/world-chat/production-take-filing.js";
import { openSubjectBenchSession, planBenchDispatch } from "../../src/bench/service.js";
import { prepareBenchSubject } from "../../src/bench/subject.js";
import { BenchStore, sessionDir, sessionMediaDir } from "../../src/bench/store.js";
import { WorldStore } from "../../src/world/store.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { clearShotFrame } from "../../src/takes/boundary.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const AT = "2026-10-03T12:00:00.000Z";
const VIDEO_MODEL: ManifestModel = { id: "test-video", provider: "fal", capability: "video", displayName: "Test Video",
  accepts: { referenceImages: 4, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 20_000, maxDurationSec: 20, maxReferenceAudioSec: 20, aspects: ["16:9"], soundChoice: true,
    durations: { "4": "4", "6": "6", "8": "8", "10": "10", "12": "12", "15": "15", "20": "20" } },
  pricing: { kind: "perSecond", microUsdPerSecond: 100_000 } };
const VIDEO_MANIFEST: ModelManifest = { manifestVersion: 1, generated: "2026-10-03", models: [VIDEO_MODEL] };
async function setup(mode: "image" | "video" = "image") {
  const dir = await makeTempWorld();
  const world = await WorldStore.open(dir, { clock: () => AT });
  closeOnCleanup(() => world.close());
  const sessionId = newId("sess");
  const takeId = newId("tk");
  const bench = new BenchStore(sessionDir(dir, sessionId));
  await bench.create(sessionId, AT);
  const request: BenchRequestSnapshot = { mode, brief: "A Bench exploration", provider: "fal", model: "test-model",
    references: [], keyframes: [], params: mode === "image" ? { kind: "image", count: 1, aspect: "16:9" } : { kind: "video", durationSec: 5, aspect: "16:9", sound: true } };
  await bench.append({ type: "takes-reserved", takes: [{ id: takeId, n: 1, requestId: "test", request, createdAt: AT }] }, { at: AT });
  const file = mode === "image" ? "frame.png" : "clip.mp4";
  const box = (name: string) => [0, 0, 0, 8, ...new TextEncoder().encode(name)];
  const bytes = mode === "image" ? encodePng(solidImage(4, 4, [20, 40, 60, 255])) : Uint8Array.from([...box("ftyp"), ...box("moov"), ...box("mdat")]);
  await mkdir(join(dir, sessionMediaDir(sessionId, takeId)), { recursive: true });
  await writeFile(join(dir, sessionMediaDir(sessionId, takeId), file), bytes);
  await bench.append({ type: "take-completed", takeId, media: { file, hash: "sha256:deadbeefdeadbeef", ...(mode === "video" ? { info: { durationSec: 5, hasAudio: true, hasVideo: true } } : {}) }, completedAt: AT }, { at: AT });
  const ports: ConstructorParameters<typeof ProductionTakeFiling>[1] = { bench: async () => ({ session: (await bench.fold())!, store: bench }) };
  const service = () => new ProductionTakeFiling(world, ports);
  const action: WorldChatProductionTakeFileAction["action"] = { kind: "production-take-file", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12",
    sessionId, takeId, checkReceiptIds: [newId("check")] };
  return { dir, world, bench, service, action, file, bytes, ports };
}

describe("Production Chat Bench take filing (SPEC-051 R-7, R-13)", () => {
  for (const mode of ["image", "video"] as const) it(`reviews and files a loose ${mode} take through acceptance, preserving its source`, async () => {
    const h = await setup(mode);
    const id = newId("act");
    const before = structuredClone(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!);
    const sourceBefore = structuredClone((await h.bench.fold())!.takes[0]!.request);
    const card = await h.service().prepare(h.action, id);
    assert.equal(card.family, "take-review");
    assert.equal(card.mediaKind, mode);
    assert.ok(card.mediaPath?.includes(h.action.takeId));
    assert.deepEqual(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!.selections, before.selections);
    const filed = await h.service().file(h.action, id, () => null);
    await h.world.reload();
    const production = h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    assert.ok(filed.takes.every(t => t.coversShots.includes("sh_12")));
    assert.equal(filed.takes[0]!.prompt, sourceBefore.brief);
    assert.deepEqual(filed.takes[0]!.params, sourceBefore.params);
    assert.equal(filed.takes[0]!.provenance.canonRevision, 0, "filing cannot invent provenance for a loose Bench generation");
    assert.equal(production.scenes.find(s => s.id === "sc_04")!.version, before.scenes.find(s => s.id === "sc_04")!.version);
    if (mode === "image") assert.equal(production.selections.sh_12!.startFrameArtifactId, filed.artifactId);
    else assert.equal(production.selections.sh_12!.acceptedTakeId, filed.productionTakeIds.at(-1));
    assert.deepEqual((await h.bench.fold())!.takes[0]!.request, sourceBefore);
    assert.deepEqual(await readFile(join(h.dir, sessionMediaDir(h.action.sessionId, h.action.takeId), h.file)), Buffer.from(h.bytes));
    assert.deepEqual((await h.service().file(h.action, id, () => "Changed after completed filing")).productionTakeIds, filed.productionTakeIds);
    await rm(join(h.dir, sessionMediaDir(h.action.sessionId, h.action.takeId), h.file));
    assert.deepEqual((await h.service().reconcile(id))?.productionTakeIds, filed.productionTakeIds, "production metadata recovers completion even after source cleanup");
    if (mode === "image") {
      const selectedVideo = production.selections.sh_12!.acceptedTakeId;
      const count = production.takes.length;
      assert.equal((await clearShotFrame(h.world, "saltlight", "sh_12", { precondition: () => null })).ok, true);
      const after = h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!;
      assert.equal(after.selections.sh_12!.startFrameArtifactId, null);
      assert.equal(after.selections.sh_12!.acceptedTakeId, selectedVideo);
      assert.equal(after.takes.length, count);
    }
  });
  it("leaves the Bench session valid after filing a loose take (issue 3399)", async () => {
    // A loose take has no dispatch plan; its filed ids once failed the session's own schema, and
    // every snapshot carrying that session failed with them.
    const h = await setup("video");
    const id = newId("act");
    await h.service().prepare(h.action, id);
    await h.service().file(h.action, id, () => null);
    const session = (await h.bench.fold())!;
    assert.ok(session.takes[0]!.filedTakeIds?.length);
    assert.doesNotThrow(() => BenchSessionSchema.parse(session));
  });

  it("files a board take by its own plan across every shot it was made for, and keeps its session valid (issue 3399)", async () => {
    // A 19-second board filed through a card named only its first shot: it landed there whole,
    // and the session recorded filed ids its own plan contradicted, which froze the Studio.
    // Made the way the scene's Render board makes one: its subject prepared from the scene, and
    // its request, with the board's own filing plan, from the dispatch plan.
    const dir = await makeTempWorld();
    // A split before shot 14 makes two boards of the scene, so a card can name a shot of the scene
    // this board was not made for.
    const sceneFile = join(dir, "productions", "saltlight", "scenes", "04-the-verse-rises.json");
    await writeFile(sceneFile, JSON.stringify({ ...JSON.parse(await readFile(sceneFile, "utf8")), boards: { splits: ["sh_14"], merges: [] } }, null, 2));
    const world = await WorldStore.open(dir, { clock: () => AT });
    closeOnCleanup(() => world.close());
    const bundle = world.getBundle();
    const scene = bundle.productions.find(p => p.meta.id === "saltlight")!.scenes.find(s => s.id === "sc_04")!;
    assert.deepEqual(scene.boards?.splits, ["sh_14"]);
    const members = ["sh_12", "sh_13"];
    // Two sheets without readable pictures keep the board inside the route's four references.
    const prepared = await prepareBenchSubject(bundle, { productionId: "saltlight", sceneId: "sc_04", subject: { kind: "board", memberShotIds: members },
      settings: null, manifest: VIDEO_MANIFEST, sources: {
        read: async (path: string) => ["bray-half-hitch", "the-saltmarket"].some(sheet => path.includes(sheet)) ? { refused: "no picture" } : { hash: "sha256:deadbeefdeadbeef" },
        durationSec: async () => 9 } });
    assert.ok(prepared.ok, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    const sessionId = newId("sess") as SessionId;
    const opened = await openSubjectBenchSession(dir, sessionId, AT, prepared.prefill);
    const plan = planBenchDispatch((await opened.store.fold())!, bundle, VIDEO_MANIFEST, { worldId: world.worldId, requestId: "board", at: AT });
    assert.ok(plan.ok, plan.ok ? "" : plan.reason);
    if (!plan.ok) return;
    const reserved = plan.reserved[0]!, filing = reserved.request.filing;
    assert.equal(filing?.kind, "board");
    if (filing?.kind !== "board") return;
    const takeId = reserved.id, wholeId = filing.productionTakeId, memberIds = filing.members.map(member => member.takeId);
    await opened.store.append({ type: "takes-reserved", takes: plan.reserved }, { at: AT });
    const box = (name: string) => [0, 0, 0, 8, ...new TextEncoder().encode(name)];
    await mkdir(join(dir, sessionMediaDir(sessionId, takeId)), { recursive: true });
    await writeFile(join(dir, sessionMediaDir(sessionId, takeId), "clip.mp4"), Uint8Array.from([...box("ftyp"), ...box("moov"), ...box("mdat")]));
    const seconds = (reserved.request.params.kind === "video" ? reserved.request.params.durationSec : undefined) ?? 1;
    await opened.store.append({ type: "take-completed", takeId, media: { file: "clip.mp4", hash: "sha256:deadbeefdeadbeef", info: { durationSec: seconds, hasAudio: true, hasVideo: true } }, completedAt: AT }, { at: AT });
    const bench = opened.store;
    const service = new ProductionTakeFiling(world, { bench: async () => ({ session: (await bench.fold())!, store: bench }) });
    const action: WorldChatProductionTakeFileAction["action"] = { kind: "production-take-file", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12",
      sessionId, takeId, checkReceiptIds: [newId("check")] };
    // A card naming a shot the board was not made for is refused before anything is filed.
    await assert.rejects(service.prepare({ ...action, shotId: "sh_14" }, newId("act")), /other shots/);
    // Nor is a take filed by its own plan once the scene's boards no longer hold that board.
    scene.boards = { splits: [], merges: [] };
    await assert.rejects(service.prepare(action, newId("act")), /changed after this take was made/);
    scene.boards = { splits: ["sh_14"], merges: [] };
    const id = newId("act");
    const card = await service.prepare(action, id);
    assert.match(card.reason, /across its 2 shots/);
    const filed = await service.file(action, id, () => null);
    assert.deepEqual(filed.productionTakeIds, [wholeId, ...memberIds], "the ids its own plan named");
    await world.reload();
    const takes = world.getBundle().productions.find(p => p.meta.id === "saltlight")!.takes;
    assert.deepEqual(takes.find(t => t.id === wholeId)?.coversShots, members);
    assert.deepEqual(memberIds.map(id => takes.find(t => t.id === id)?.coversShots), members.map(shot => [shot]));
    const after = (await bench.fold())!;
    assert.doesNotThrow(() => BenchSessionSchema.parse(after));
  });

  it("refuses changed media and source settings and honors a destination fence inside the write gate", async () => {
    const h = await setup();
    const id = newId("act");
    await h.service().prepare(h.action, id);
    const path = join(h.dir, sessionMediaDir(h.action.sessionId, h.action.takeId), h.file);
    await writeFile(path, encodePng(solidImage(4, 4, [90, 80, 70, 255])));
    await assert.rejects(h.service().file(h.action, id, () => null), /changed/);
    await writeFile(path, h.bytes);
    const events = await readFile(h.bench.eventsPath, "utf8");
    await writeFile(h.bench.eventsPath, events.replace("A Bench exploration", "Changed source prompt"));
    await assert.rejects(h.service().file(h.action, id, () => null), /changed/);
    await writeFile(h.bench.eventsPath, events);
    await assert.rejects(h.service().file(h.action, id, () => "The selection changed"), /selection changed/);
    const fresh = newId("act");
    await h.service().prepare(h.action, fresh);
    await h.service().abandon(fresh);
    await assert.rejects(h.service().file(h.action, fresh, () => null), /unavailable/);
    assert.equal((await h.bench.fold())!.takes[0]!.filedTakeIds, undefined);
  });
  it("abandons a plan without rescanning the world (issue 3441)", async () => {
    // Every denied card abandons its plan again on every open, and a rescan for each was a full
    // read of the world: the owner's had 32 of them.
    const h = await setup();
    const id = newId("act");
    await h.service().prepare(h.action, id);
    const rescans = { n: 0 };
    const live = h.world as unknown as { rescan: (paths?: string[]) => Promise<void> };
    const rescan = live.rescan.bind(h.world);
    live.rescan = (paths) => { rescans.n++; return rescan(paths); };
    try {
      await h.service().abandon(id);
      await h.service().abandon(id);
    } finally {
      live.rescan = rescan;
    }
    assert.equal(rescans.n, 0);
    await assert.rejects(h.service().file(h.action, id, () => null), /unavailable/, "and the plan is gone");
  });
  it("refuses a Bench result that was filed elsewhere after its review card was prepared", async () => {
    const h = await setup();
    const id = newId("act");
    await h.service().prepare(h.action, id);
    const before = structuredClone(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!.selections);
    await h.bench.append({ type: "take-subject-filed", takeId: h.action.takeId, productionTakeIds: [newId("tk")] }, { at: AT });
    await assert.rejects(h.service().file(h.action, id, () => null), /changed/);
    assert.deepEqual(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!.selections, before);
  });
  for (const recover of ["file", "reconcile"] as const) it(`repairs a missing Bench filing event through ${recover} without copying or accepting again`, async t => {
    const h = await setup();
    const id = newId("act");
    await h.service().prepare(h.action, id);
    const append = h.bench.append.bind(h.bench);
    let failed = false;
    t.mock.method(h.bench, "append", (...args: Parameters<BenchStore["append"]>) => {
      if (!failed && typeof args[0] !== "function" && args[0].type === "take-subject-filed") { failed = true; return Promise.reject(new Error("Interrupted Bench append")); }
      return append(...args);
    });
    const committed = await h.service().file(h.action, id, () => null);
    assert.equal(committed.benchRecorded, false);
    assert.equal((await h.bench.fold())!.takes[0]!.filedTakeIds, undefined);
    const before = structuredClone(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!);
    const repaired = recover === "file" ? await h.service().file(h.action, id, () => "Selection moved") : await h.service().reconcile(id);
    assert.deepEqual(repaired?.productionTakeIds, committed.productionTakeIds);
    assert.deepEqual((await h.bench.fold())!.takes[0]!.filedTakeIds, committed.productionTakeIds);
    assert.deepEqual(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!, before);
    const count = (await h.bench.read()).length;
    await h.service().reconcile(id);
    assert.equal((await h.bench.read()).length, count, "the recovery event is idempotent");
  });
  for (const recover of ["file", "reconcile"] as const) it(`retries interrupted loose-video boundary extraction through ${recover}`, async t => {
    const h = await setup("video");
    assert.equal((await clearShotFrame(h.world, "saltlight", "sh_13")).ok, true);
    let calls = 0;
    h.ports.toPng = { write: async (_input, output, atSec) => {
      assert.equal(atSec, 5, "the frozen source duration is the segment's out-point");
      if (++calls === 1) return { ok: false, reason: "timeout" };
      await writeFile(output, encodePng(solidImage(4, 4, [255, 0, 0, 255])));
      return { ok: true };
    } };
    const id = newId("act");
    await h.service().prepare(h.action, id);
    const append = h.bench.append.bind(h.bench);
    let interrupted = false;
    t.mock.method(h.bench, "append", (...args: Parameters<BenchStore["append"]>) => {
      if (!interrupted && typeof args[0] !== "function" && args[0].type === "take-subject-filed") { interrupted = true; return Promise.reject(new Error("Interrupted filing")); }
      return append(...args);
    });
    const committed = await h.service().file(h.action, id, () => null);
    assert.equal(committed.benchRecorded, false);
    assert.equal(committed.boundaryFrame?.ok, false);
    await rm(join(h.dir, sessionMediaDir(h.action.sessionId, h.action.takeId), h.file));
    const repaired = recover === "file" ? await h.service().file(h.action, id, () => "Already accepted") : await h.service().reconcile(id);
    assert.equal(repaired?.boundaryFrame?.ok, true);
    assert.deepEqual(repaired?.productionTakeIds, committed.productionTakeIds);
    const production = h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    const artifactId = production.selections.sh_13!.startFrameArtifactId;
    assert.ok(artifactId);
    assert.equal(h.world.getBundle().artifacts.find(a => a.id === artifactId)!.boundaryExtraction!.sourceTakeId, committed.productionTakeIds.at(-1));
    const before = structuredClone(production);
    await h.service().reconcile(id);
    assert.equal(calls, 2, "recovery reuses the committed boundary artifact");
    assert.deepEqual(h.world.getBundle().productions.find(p => p.meta.id === "saltlight")!, before);
  });
});
