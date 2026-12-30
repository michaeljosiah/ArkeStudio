import assert from "node:assert/strict";
import { it } from "node:test";
import { join } from "node:path";
import WebSocket from "ws";
import { FrameSchema, NEW_ONBOARDING, onboardingReview, type Frame } from "@arke-studio/contracts";
import { Coordinator, type CoordinatorOptions } from "../../src/coordinator.js";
import { AppSettingsFile } from "../../src/app-settings.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { tempDir } from "../tmp.js";

async function start(root: string, options: Pick<CoordinatorOptions, "chooseWorldFolder" | "detectHarnesses" | "setup"> = {}) {
  const provider = new FsWorldProvider(root); await provider.ensureAppRoot();
  const coordinator = new Coordinator({ provider, adapter: null, appRoot: root, appVersion: "test", changeLogPath: join(root, "logs", "changes.jsonl"), ...options });
  const { port, token } = await coordinator.start(0);
  const socket = new WebSocket(`ws://127.0.0.1:${port}`); const frames: Frame[] = [];
  socket.on("message", raw => frames.push(FrameSchema.parse(JSON.parse(String(raw)))));
  await new Promise<void>((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
  const until = async (predicate: (f: Frame) => boolean, from = 0) => {
    const end = Date.now() + 8000;
    while (Date.now() < end) { const hit = frames.slice(from).find(predicate); if (hit) return hit; await new Promise(resolve => setTimeout(resolve, 10)); }
    throw new Error("Expected onboarding reply did not arrive.");
  };
  const send = (message: unknown) => socket.send(JSON.stringify(message));
  send({ kind: "hello", token, lastSeq: 0 }); await until(f => f.kind === "snapshot");
  return { coordinator, send, until, frames, close: async () => { socket.close(); await coordinator.stop(); } };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

it("adds only the reviewed tool over the authenticated connection without reopening first run", async t => {
  const root = await tempDir("arke-optional-tools-");
  const file = new AppSettingsFile(join(root, "settings.json"));
  const previous = { ...NEW_ONBOARDING, persona: "lightweight" as const, step: "done" as const, voice: true };
  await file.setOnboarding(previous);
  const session = await start(root, { setup: {
    fetchStream: async () => { throw new Error("Unexpected download"); },
    run: async () => ({ code: 1, output: "" }), which: async () => null, probeUrl: async () => false,
    diskFreeMb: async () => 100000,
  } });
  try {
    const setup = session.coordinator["setup"]!;
    const run = t.mock.method(setup, "run", async () => {});
    const queue = t.mock.method(setup, "installClosure");
    session.coordinator["readModel"].seedAppConfig({ runtime: {
      probes: { vramMb: 20000, memMb: 64000, diskFreeMb: 100000, accelerators: ["cuda"], platform: "win32" },
      detectedAt: "2026-12-28T12:00:00Z", recommended: {},
      models: [{ modelId: "picture", provider: "comfyui", displayName: "Pictures", capability: "image", locality: "local", fit: "runs-well" }],
    } });
    const plan = { ...previous, voice: false, media: true };
    const request = { kind: "save-onboarding", action: "extend", plan };
    session.send({ ...request, review: "stale" });
    await session.until(f => f.kind === "event" && f.event.type === "command.failed" && f.event.command === "save-onboarding");
    assert.equal(queue.mock.callCount(), 0);
    assert.deepEqual((await file.load()).onboarding, previous);
    const review = onboardingReview(session.coordinator.getState().app, plan);
    session.send({ ...request, review });
    await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.plan.media);
    assert.deepEqual((await file.load()).onboarding, { ...previous, media: true });
    assert.deepEqual(queue.mock.calls.map(c => c.arguments[0]), ["comfyui-runtime"]);
    assert.ok(run.mock.callCount() > 0);
    assert.ok(session.frames.every(f => f.kind !== "event" || f.event.type !== "onboarding.changed" || f.event.onboarding.plan.step === "done"));
  } finally { await session.close(); }
});

for (const persona of ["lightweight", "guided"] as const) it(`a ${persona} save keeps the workspace check delivered while its write is pending`, async t => {
  const root = await tempDir("arke-onboarding-overlap-");
  const session = await start(root);
  const entered = deferred(), release = deferred();
  const write = AppSettingsFile.prototype.setOnboarding;
  t.mock.method(AppSettingsFile.prototype, "setOnboarding", async function (this: AppSettingsFile, ...args: Parameters<typeof write>) {
    entered.resolve();
    await release.promise;
    return write.apply(this, args);
  });
  try {
    const step = persona === "lightweight" ? "lightweight" : "check";
    session.send({ kind: "save-onboarding", action: "save", plan: { ...NEW_ONBOARDING, persona, step } });
    await entered.promise;
    session.send({ kind: "check-onboarding" });
    await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.workspace?.ready === true);
    release.resolve();
    const saved = await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.plan.step === step);
    assert.ok(saved.kind === "event" && saved.event.type === "onboarding.changed");
    assert.equal(saved.event.onboarding.workspace?.ready, true);
  } finally { release.resolve(); await session.close(); }
});

it("Welcome checks the folder and finishes directly without starting AI discovery (#3967)", async () => {
  const root = await tempDir("arke-onboarding-welcome-");
  let detections = 0;
  const session = await start(root, { detectHarnesses: async () => { detections++; return []; } });
  try {
    const baseline = detections;
    session.send({ kind: "check-onboarding", scope: "workspace" });
    const preview = await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.workspace?.ready === true);
    assert.ok(preview.kind === "event" && preview.event.type === "onboarding.changed");
    assert.deepEqual(preview.event.onboarding.plan, NEW_ONBOARDING);
    assert.equal(preview.event.onboarding.workspace?.path, root);
    const plan = { ...NEW_ONBOARDING, persona: "lightweight", step: "done" };
    session.send({ kind: "save-onboarding", action: "finish", plan });
    await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.plan.step === "done");
    assert.equal(detections, baseline);
    assert.deepEqual((await new AppSettingsFile(join(root, "settings.json")).load()).onboarding, plan);
  } finally { await session.close(); }
});

it("a lightweight first run can finish while optional AI detection is waiting", async () => {
  const root = await tempDir("arke-onboarding-lightweight-");
  const entered = deferred(), release = deferred();
  let hold = false;
  const session = await start(root, { detectHarnesses: async () => {
    if (hold) { entered.resolve(); await release.promise; }
    return [];
  } });
  const plan = { ...NEW_ONBOARDING, persona: "lightweight", step: "lightweight" };
  try {
    hold = true;
    session.send({ kind: "check-onboarding" });
    await entered.promise;
    session.send({ kind: "save-onboarding", action: "save", plan });
    await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.plan.step === "lightweight" && f.event.onboarding.workspace?.ready === true);
    session.send({ kind: "save-onboarding", action: "finish", plan });
    const finished = (f: Frame) => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.plan.step === "done" && f.event.onboarding.workspace?.ready === true;
    await session.until(finished);
    const atRelease = session.frames.length;
    release.resolve();
    await session.until(finished, atRelease);
  } finally { release.resolve(); await session.close(); }
});

it("a name-only first world can be recovered by its reservation after restarting offline (#3968)", async () => {
  const root = await tempDir("arke-first-world-");
  const genesisId = "gen-firstworld";
  const create = { kind: "create-world", name: "River light", genesisId };
  const confirmed = (f: Frame) => f.kind === "event" && f.event.type === "genesis.loaded" &&
    f.event.genesisId === genesisId && f.event.formHandoff === "completed";
  let session = await start(root);
  try {
    session.send(create);
    const first = await session.until(confirmed);
    assert.ok(first.kind === "event" && first.event.type === "genesis.loaded" && first.event.worldId);
    const id = first.event.worldId;
    await session.close();
    session = await start(root);
    session.send({ kind: "genesis-load", genesisId });
    const recovered = await session.until(confirmed);
    assert.ok(recovered.kind === "event" && recovered.event.type === "genesis.loaded");
    assert.equal(recovered.event.worldId, id);
    const afterLoad = session.frames.length;
    session.send(create);
    await session.until(confirmed, afterLoad);
    assert.deepEqual(session.coordinator.getState().worlds.map(w => w.worldId), [id]);
    assert.equal(session.coordinator.getState().world?.meta.name, "River light");
  } finally { await session.close(); }
});

it("authenticated first run checks, saves, reopens and imports without any AI service", async () => {
  const root = await tempDir("arke-onboarding-wire-");
  const sourceRoot = await tempDir("arke-onboarding-source-");
  const source = new FsWorldProvider(sourceRoot);
  const world = await source.createWorld({ name: "First world" });
  await source.close();
  let choose: string | null = join(sourceRoot, "worlds", world.slug);
  const connect = () => start(root, { chooseWorldFolder: async () => choose });
  let session = await connect();
  try {
    assert.equal(session.coordinator.getState().app.onboarding?.plan.step, "choose");
    session.send({ kind: "check-onboarding" });
    await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.workspace?.ready === true);
    session.send({ kind: "save-onboarding", action: "install", plan: { ...NEW_ONBOARDING, persona: "guided", writing: "local", modelId: "invented" } });
    await session.until(f => f.kind === "event" && f.event.type === "command.failed" && f.event.command === "save-onboarding");
    assert.equal(session.coordinator.getState().app.onboarding?.plan.step, "choose");
    session.send({ kind: "save-onboarding", action: "finish", plan: { ...NEW_ONBOARDING, persona: "lightweight", step: "lightweight" } });
    await session.until(f => f.kind === "event" && f.event.type === "onboarding.changed" && f.event.onboarding.plan.step === "done");
  } finally { await session.close(); }
  session = await connect();
  try {
    assert.equal(session.coordinator.getState().app.onboarding?.plan.step, "done");
    assert.equal(session.coordinator.getState().app.setup, null);
    session.send({ kind: "import-world", requestId: "import-one" });
    const imported = await session.until(f => f.kind === "event" && f.event.type === "world.import-result" && f.event.requestId === "import-one");
    assert.ok(imported.kind === "event" && imported.event.type === "world.import-result" && imported.event.worldId);
    assert.notEqual(imported.event.worldId, world.worldId);
    assert.deepEqual(session.coordinator.getState().worlds.map(row => row.worldId), [imported.event.worldId]);
    choose = null;
    session.send({ kind: "import-world", requestId: "cancelled" });
    const cancelled = await session.until(f => f.kind === "event" && f.event.type === "world.import-result" && f.event.requestId === "cancelled");
    assert.ok(cancelled.kind === "event" && cancelled.event.type === "world.import-result" && cancelled.event.cancelled);
    assert.equal(session.coordinator.getState().worlds.length, 1);
  } finally { await session.close(); }
});
