import assert from "node:assert/strict";
import { it } from "node:test";
import { join } from "node:path";
import { NEW_ONBOARDING, SetupComponentSchema, type OnboardingPlan } from "@arke-studio/contracts";
import { AppSettingsFile } from "../../src/app-settings.js";
import { ReadModel } from "../../src/read-model.js";
import { OnboardingWriter } from "../../src/setup/onboarding-writer.js";
import { tempDir } from "../tmp.js";

const endpoint = "http://127.0.0.1:11434";
const plan: OnboardingPlan = { ...NEW_ONBOARDING, persona: "guided", step: "progress", writing: "local", modelId: "writer" };
const done: OnboardingPlan = { ...plan, step: "done" };
const reference = "ollama/local:4b";

async function fixture() {
  const path = join(await tempDir("arke-local-writer-"), "settings.json");
  const settings = new AppSettingsFile(path);
  const app = new ReadModel("test").getState().app;
  const stop = new AbortController();
  const work: Promise<void>[] = [];
  const calls: string[] = [];
  const hooks = { check: async (_signal: AbortSignal) => {}, validate: async () => {}, selected: reference, released: 0 };
  app.onboarding = { plan: done, workspace: null, localModel: null };
  app.harness = { engine: "opencode", launchEngine: "opencode", claudePath: null, codexPath: null, harnesses: [] };
  app.health.harness = { status: "healthy" };
  app.harnessModels = [{ id: "local:4b", provider: "ollama", tools: true }];
  app.harnessModelStatus = { status: "ready" };
  app.ollama = { source: "managed", state: "ready", url: endpoint, version: "test", detail: null };
  app.manifest = { manifestVersion: 9, generated: "2026-12-28", models: [{
    id: "writer", providerModelId: "local:4b", provider: "ollama", capability: "llm", displayName: "Writer",
    accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: { maxContextTokens: 32000 },
    pricing: { kind: "unmetered" },
  }] };
  const file = SetupComponentSchema.parse({ id: "local", displayName: "Writer", engine: "ollama", provides: ["writer"],
    purpose: "Local writing", sizeMb: 10, installLocation: "models", state: "present" });
  app.setup = { components: [file], diskFreeMb: 100000, diskCheckedAt: null, running: false };
  const writer = new OnboardingWriter({
    settings: new AppSettingsFile(path), signal: stop.signal, current: () => app, endpoint: () => app.ollama?.url ?? null,
    acquire: async () => () => { hooks.released++; },
    check: async (model, signal) => { calls.push(model); await hooks.check(signal); },
    validate: async id => { assert.equal(id, reference); await hooks.validate(); return hooks.selected; },
    publish: observation => { app.onboarding!.localModel = observation; },
    track: task => work.push(task),
  });
  const restore = async () => writer.restore((await new AppSettingsFile(path).load()).onboardingWriter);
  const drain = async () => { while (work.length) await work.shift(); };
  return { app, file, settings, stop, calls, hooks, writer, restore, drain };
}

it("checks an accepted local install once after leaving setup and delayed discovery (#3966)", async () => {
  const f = await fixture();
  await f.settings.setAgent("story-writer", { brief: "Keep this" });
  await f.settings.setOnboarding(plan, undefined, endpoint);
  await f.settings.setOnboarding(done);
  f.file.state = "paused";
  await f.restore(); await f.drain();
  assert.deepEqual(f.calls, []);
  f.file.state = "ready";
  f.app.ollama!.state = "starting";
  f.writer.observe(); await f.drain();
  assert.deepEqual(f.calls, []);
  f.app.ollama!.state = "ready";
  const models = f.app.harnessModels;
  f.app.harnessModels = [];
  f.writer.observe(); await f.drain();
  assert.deepEqual(f.calls, []);
  f.app.harnessModels = models;
  f.writer.observe(); f.writer.observe(); await f.drain();
  assert.deepEqual(f.calls, ["local:4b"]);
  assert.equal(f.hooks.released, 1);
  const saved = await f.settings.load();
  assert.equal(saved.onboarding?.step, "done");
  assert.equal(saved.onboardingWriter, undefined);
  assert.deepEqual(saved.agents, { "story-writer": { model: reference, brief: "Keep this" } });
  assert.equal(f.app.onboarding?.localModel?.ready, true);
  await f.restore(); await f.drain(); assert.equal(f.calls.length, 1);
});

it("binds a managed acceptance to its new loopback port after restart (#3966)", async () => {
  const f = await fixture();
  await f.settings.setOnboarding(done, undefined, endpoint);
  f.app.ollama!.url = "http://127.0.0.1:52701";
  await f.restore(); await f.drain();
  assert.deepEqual(f.calls, ["local:4b"]);
  assert.equal(f.app.onboarding?.localModel?.endpoint, f.app.ollama!.url);
  assert.equal((await f.settings.load()).agents["story-writer"]?.model, reference);
});

it("keeps an external acceptance bound to the exact original service (#3966)", async () => {
  const f = await fixture();
  await f.settings.setOllama({ engineUrl: endpoint });
  await f.settings.setOnboarding(done, undefined, endpoint);
  f.app.ollama!.source = "user-url";
  f.app.ollama!.url = "http://127.0.0.1:52701";
  await f.restore(); await f.drain();
  assert.deepEqual(f.calls, []);
  f.app.ollama!.url = endpoint;
  f.writer.observe(); await f.drain();
  assert.deepEqual(f.calls, ["local:4b"]);
});

it("joins a catalogue refresh after the probe while keeping a single claim (#3966)", async () => {
  const f = await fixture();
  await f.settings.setOnboarding(done, undefined, endpoint);
  f.hooks.check = async () => { f.app.harnessModelStatus = { status: "loading" }; };
  f.hooks.validate = async () => {
    assert.equal(f.app.harnessModelStatus.status, "loading");
    f.app.harnessModelStatus = { status: "ready" };
    f.writer.observe();
  };
  await f.restore(); await f.drain();
  assert.deepEqual(f.calls, ["local:4b"]);
  assert.equal(f.app.onboarding?.localModel?.ready, true);
  assert.equal((await f.settings.load()).agents["story-writer"]?.model, reference);
});

it("a draft, old completed plan or skipped download cannot trigger a local probe (#3966)", async () => {
  const f = await fixture();
  for (const step of ["review", "progress", "done"] as const) {
    await f.settings.setOnboarding({ ...plan, step });
    await f.restore(); await f.drain();
  }
  assert.deepEqual(f.calls, []);
});

it("verifies already-present files from durable acceptance without replacing a writer override (#3966)", async () => {
  const f = await fixture();
  await f.settings.setAgent("story-writer", { model: "user/choice" });
  await f.settings.setOnboarding(done, undefined, endpoint);
  await f.restore(); await f.drain();
  assert.deepEqual(f.calls, ["local:4b"]);
  assert.equal((await f.settings.load()).agents["story-writer"]?.model, "user/choice");
});

for (const change of ["endpoint", "replacement", "override", "shutdown", "failure", "different model"] as const) {
  it(`discards a local check on ${change} without retry or fallback (#3966)`, async () => {
    const f = await fixture();
    await f.settings.setOnboarding(done, undefined, endpoint);
    f.hooks.check = async signal => {
      switch (change) {
        case "endpoint": f.app.ollama!.url = "http://127.0.0.1:11500"; break;
        case "replacement": await f.settings.setOnboarding({ ...done, modelId: "other" }); break;
        case "override": await f.settings.setAgent("story-writer", { model: "user/choice" }); break;
        case "shutdown": f.stop.abort(); assert.equal(signal.aborted, true); break;
        case "failure": throw new Error("test failure");
        case "different model": f.hooks.selected = "other/choice"; break;
      }
    };
    await f.restore(); await f.drain(); await f.restore(); await f.drain();
    assert.deepEqual(f.calls, ["local:4b"]);
    assert.equal(f.hooks.released, 1);
    assert.notEqual(f.app.onboarding?.localModel?.ready, true);
    assert.equal((await f.settings.load()).agents["story-writer"]?.model, change === "override" ? "user/choice" : undefined);
  });
}

it("rejects a stale acceptance even if the service was changed back before discovery (#3966)", async () => {
  const f = await fixture();
  const accepted = await f.settings.setOnboarding(done, undefined, endpoint);
  await f.settings.setOllama({ engineUrl: "http://127.0.0.1:11500" });
  await f.settings.setOllama({ engineUrl: null });
  f.writer.restore(accepted.onboardingWriter);
  await f.drain();
  assert.deepEqual(f.calls, []);
});
