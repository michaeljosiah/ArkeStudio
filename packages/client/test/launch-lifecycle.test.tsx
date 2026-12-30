import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import { parseHTML } from "linkedom";
import { StartupScreen } from "../src/screens/launch.js";
import { __handleFrameForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { NEW_ONBOARDING, type ClientMessage, type LocalAiSetupReadiness } from "@arke-studio/contracts";
import type { ArkeBridge } from "../src/arke-bridge.js";

const localAi: LocalAiSetupReadiness = { ready: true, engines: {
  comfyui: { installed: true, healthy: true, detail: null },
  ollama: { installed: true, healthy: true, detail: null },
} };

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
let where = "";
function Where() { where = useLocation().pathname; return null; }
afterEach(() => { __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

async function mount() {
  const element = document.createElement("div"); document.body.append(element);
  const root = createRoot(element);
  await act(async () => {
    root.render(<MemoryRouter><StartupScreen /><Where /></MemoryRouter>);
    await flush();
  });
  return { element, unmount: async () => { await act(async () => root.unmount()); element.remove(); } };
}

function fresh() {
  const state = structuredClone(FIXTURE_STATE);
  state.worlds = [];
  state.app.onboarding = { plan: NEW_ONBOARDING, workspace: null, localModel: null };
  state.app.health.harness = { status: "starting" };
  state.app.health.voice = { status: "starting" };
  const commands: ClientMessage[] = [];
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  return { state, commands };
}
async function press(element: Element, title: string) {
  const button = [...element.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes(title));
  assert.ok(button && !button.disabled, title);
  await act(async () => { button.click(); await flush(); });
}
async function applyPlan(commands: ClientMessage[]) {
  const saved = commands.findLast(command => command.kind === "save-onboarding");
  assert.ok(saved);
  await act(async () => {
    __handleFrameForTest({ kind: "event", seq: 5, event: { type: "onboarding.changed", at: "2026-12-28T12:00:00Z",
      onboarding: { plan: saved.plan, workspace: { path: "D:/Arke", ready: true, detail: null }, localModel: null } } });
    await flush();
  });
}

for (const delayed of [false, true]) it(`enters a fresh local library with a single ${delayed ? "pre-snapshot" : "Welcome"} press (#3967)`, async () => {
  const { state, commands } = fresh();
  __setStateForTest(state, delayed ? { connection: "connecting", state: null } : {});
  const { element, unmount } = await mount();
  try {
    if (delayed) {
      await press(element, "Continue Locally");
      assert.deepEqual(commands, []);
      await act(async () => { __setStateForTest(state); await flush(); });
    } else {
      assert.match(element.textContent!, /Welcome to Arke Studio/);
      assert.deepEqual(commands, [{ kind: "check-onboarding", scope: "workspace" }]);
      await press(element, "Start creating");
    }
    assert.equal(where, "/starting");
    const saves = commands.filter(c => c.kind === "save-onboarding");
    assert.deepEqual(saves, [{ kind: "save-onboarding", action: "finish", plan: { ...NEW_ONBOARDING, persona: "lightweight", step: "done" } }]);
    assert.match(element.textContent!, /Saving your choice/);
    await applyPlan(commands);
    assert.equal(where, "/worlds");
  } finally { await unmount(); }
});

for (const persona of ["guided", "advanced"] as const) it(`keeps the ${persona} setup route available from Welcome (#3967)`, async () => {
  const { state, commands } = fresh();
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    assert.equal(element.querySelector<HTMLButtonElement>(".ij-alternatives button")?.disabled, true);
    state.app.onboarding!.workspace = { path: "D:/Arke", ready: true, detail: null };
    await act(async () => { __setStateForTest(structuredClone(state)); await flush(); });
    await press(element, persona === "guided" ? "Set up AI now" : "Advanced setup");
    assert.deepEqual(commands.at(-1), { kind: "save-onboarding", action: "save", plan: { ...NEW_ONBOARDING, persona, step: "check" } });
    await applyPlan(commands);
    assert.equal(where, "/setup");
  } finally { await unmount(); }
});

it("keeps a failed write local, offers folder recovery and permits a deliberate retry (#3967)", async () => {
  const { state, commands } = fresh();
  const previous = window.arke;
  window.arke = { chooseWorkspaceFolder: async () => ({ reason: "Could not use that folder" }) } as ArkeBridge;
  state.app.env = { pathBudgetOk: true, pathBudgetDetail: null, diskFreeMb: 100000, nativeIndexOk: false, nativeIndexDetail: "Search unavailable" };
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    assert.match(element.textContent!, /The search index could not load/);
    await press(element, "Start creating");
    await act(async () => {
      __handleFrameForTest({ kind: "event", seq: 1, event: { type: "command.failed", at: "2026-12-28T12:00:00Z",
        command: "save-onboarding", requestId: null, reason: "Write refused" } });
      await flush();
    });
    assert.equal(where, "/starting");
    assert.match(element.textContent!, /Write refused/);
    state.app.onboarding!.workspace = { path: "C:/Arke", ready: false, detail: "Write refused" };
    await act(async () => { __setStateForTest(structuredClone(state)); await flush(); });
    assert.match(element.textContent!, /Choose a folder where Arke can save/);
    await press(element, "Choose another folder");
    assert.match(element.textContent!, /Could not use that folder/);
    assert.match(element.textContent!, /C:\/Arke/);
    await press(element, "Check again");
    assert.deepEqual(commands.at(-1), { kind: "check-onboarding", scope: "workspace" });
    state.app.onboarding!.workspace = { path: "C:/Arke", ready: true, detail: null };
    await act(async () => { __setStateForTest(structuredClone(state)); await flush(); });
    await press(element, "Start creating"); await applyPlan(commands);
    assert.equal(where, "/worlds");
  } finally { await unmount(); window.arke = previous; }
});

it("recovers a confirmed local choice on reconnect without resending it (#3967)", async () => {
  const { state, commands } = fresh();
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    await press(element, "Start creating");
    await act(async () => { __setStateForTest(state, { connection: "closed" }); await flush(); });
    assert.match(element.textContent!, /Reconnecting/);
    state.app.onboarding!.plan = { ...NEW_ONBOARDING, persona: "lightweight", step: "done" };
    await act(async () => { __setStateForTest(structuredClone(state)); await flush(); });
    assert.equal(where, "/worlds");
    assert.equal(commands.filter(c => c.kind === "save-onboarding").length, 1);
  } finally { await unmount(); }
});

it("resumes an interrupted build before offering first-run setup (#3967)", async () => {
  const { state, commands } = fresh();
  state.app.builds = [{
    buildId: "fb_01J8E0000000000000000000B1", worldId: FIXTURE_WORLD_ID, genesisId: "gen-test", worldName: "Test",
    status: "running", stages: [], progress: { terminal: 0, authorized: 2 }, working: [], items: [], shortfall: null,
    noticeDismissed: false, capMicroUsd: 0, estimatedSpendMicroUsd: 0,
  }];
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    await press(element, "Continue");
    assert.equal(where, `/building/${FIXTURE_WORLD_ID}`);
    assert.deepEqual(commands, []);
  } finally { await unmount(); }
});

it("keeps an interrupted setup and a remote visitor on their existing routes (#3967)", async () => {
  for (const remote of [false, true]) {
    const { state, commands } = fresh();
    const marker = document.createElement("meta");
    if (remote) {
      marker.setAttribute("name", "arke-remote"); marker.setAttribute("content", "true"); document.head.append(marker);
    } else state.app.onboarding!.plan = { ...NEW_ONBOARDING, persona: "guided", step: "writing" };
    __setStateForTest(state);
    const { element, unmount } = await mount();
    try {
      assert.doesNotMatch(element.textContent!, /Start creating/);
      await press(element, "Continue");
      assert.equal(where, remote ? "/worlds" : "/setup");
      assert.deepEqual(commands, []);
    } finally { marker.remove(); await unmount(); }
  }
});

it("accepts Continue before the snapshot, holds the press, then enters the ready studio", async () => {
  __setStateForTest(FIXTURE_STATE, { connection: "connecting", state: null });
  const { element, unmount } = await mount();
  try {
    const button = element.querySelector<HTMLButtonElement>(".fy-launch__action")!;
    assert.equal(button.disabled, false);
    await act(async () => { button.click(); await flush(); });
    assert.equal(where, "/starting");
    assert.ok(element.textContent?.includes("Connecting"));
    await act(async () => { __setStateForTest(FIXTURE_STATE); await flush(); });
    assert.equal(where, "/worlds");
  } finally { await unmount(); }
});

it("greets a new studio truthfully and reserves Welcome back for completed setup (#2790)", async () => {
  const { element, unmount } = await mount();
  try {
    assert.equal(element.querySelector(".fy-launch__hello h1")?.textContent, "Welcome");
    assert.doesNotMatch(element.textContent!, /Cloud Login|Create account|Coming soon/);
    const state = structuredClone(FIXTURE_STATE);
    state.app.onboarding = { plan: { version: 1, persona: "lightweight", step: "done", writing: "none", harness: "opencode", account: null, modelId: null, voice: false, media: false }, workspace: null, localModel: null };
    await act(async () => { __setStateForTest(state); await flush(); });
    assert.equal(element.querySelector(".fy-launch__hello h1")?.textContent, "Welcome back");
  } finally { await unmount(); }
});

it("does not draw failed startup checks as passed (#2790)", async () => {
  const state = structuredClone(FIXTURE_STATE);
  state.app.env = { pathBudgetOk: false, pathBudgetDetail: "Folder too deep", nativeIndexOk: true, nativeIndexDetail: null, diskFreeMb: 100000 };
  state.app.health.harness = { status: "unavailable", reason: "Offline" };
  state.app.setup = { running: true, diskFreeMb: 100000, diskCheckedAt: null, components: [{
    id: "tts-kokoro-82m", displayName: "Voice", purpose: "Read aloud", sizeMb: 88, installLocation: "models", state: "downloading", bytesDone: 1, bytesTotal: 100, bytesPerSecond: null, pauseSupported: false,
  }] };
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
    for (const label of ["Your data folder", "Authoring"]) {
      const row = [...element.querySelectorAll(".fy-launch__steps li")].find(li => li.textContent?.includes(label));
      assert.ok(row);
      assert.equal(row.querySelector(".fy-launch__dot--ok"), null);
    }
    assert.match(element.textContent!, /needs attention/);
  } finally { await unmount(); }
});

for (const componentState of ["queued", "downloading", "paused", "installing"] as const) {
  it("keeps " + componentState + " setup on the surface until settled", async () => {
    const state = structuredClone(FIXTURE_STATE);
    state.app.setup = { localAi, running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [{
      id: "voxa-kokoro", displayName: "Voxa", state: componentState, purpose: "Voice", sizeMb: 88,
      installLocation: "models", bytesDone: 20, bytesTotal: 100, bytesPerSecond: null, pauseSupported: true,
    }] };
    __setStateForTest(state);
    const { element, unmount } = await mount();
    try {
      assert.ok(!element.textContent?.includes("Setting up your studio"), "setup waits for Continue");
      await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
      assert.equal(where, "/starting");
      assert.ok(element.textContent?.includes("Setting up your studio"));
      assert.equal(element.querySelector<HTMLButtonElement>(".fy-launch__once button")!.disabled, false);
      await act(async () => { __setStateForTest(FIXTURE_STATE); await flush(); });
      assert.equal(where, "/worlds");
    } finally { await unmount(); }
  });
}

it("skips the setup panel when its running flag has no fetching components", async () => {
  const state = structuredClone(FIXTURE_STATE);
  state.app.setup = { localAi, running: true, diskFreeMb: 100000, diskCheckedAt: null, components: [] };
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
    assert.equal(where, "/worlds");
    assert.ok(!element.textContent?.includes("Setting up your studio"));
  } finally { await unmount(); }
});

for (const engine of ["comfyui", "ollama"] as const) {
  it("enters manual authoring when " + engine + " is unhealthy without claiming AI readiness", async () => {
    const state = structuredClone(FIXTURE_STATE);
    const checks = structuredClone(localAi);
    checks.ready = false;
    checks.engines[engine] = { installed: true, healthy: false, detail: "Not answering." };
    state.app.setup = { localAi: checks, running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [] };
    __setStateForTest(state);
    const { element, unmount } = await mount();
    try {
      await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
      assert.equal(where, "/worlds");
      assert.equal(state.app.setup.localAi!.ready, false);
      assert.ok(!element.textContent?.includes("Setting up your studio"));
    } finally { await unmount(); }
  });
}

it("does not require local runtime checks before manual authoring", async () => {
  const state = structuredClone(FIXTURE_STATE);
  state.app.setup = { running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [] };
  __setStateForTest(state);
  const { element, unmount } = await mount();
  try {
    await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
    assert.equal(where, "/worlds");
  } finally { await unmount(); }
});

it("keeps entry disabled until the core connects, even with a selected download in flight", async () => {
  const state = structuredClone(FIXTURE_STATE);
  state.app.setup = { running: true, diskFreeMb: 100000, diskCheckedAt: null, components: [{
    id: "comfyui-runtime", displayName: "ComfyUI", state: "downloading", purpose: "Local media", sizeMb: 100,
    installLocation: "runtime", bytesDone: 20, bytesTotal: 100, bytesPerSecond: null, pauseSupported: true,
  }] };
  __setStateForTest(state, { connection: "connecting" });
  const { element, unmount } = await mount();
  try {
    await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
    assert.equal(where, "/starting");
    assert.equal(element.querySelector<HTMLButtonElement>(".fy-launch__once button")!.disabled, true);
    await act(async () => { __setStateForTest(state); await flush(); });
    assert.equal(element.querySelector<HTMLButtonElement>(".fy-launch__once button")!.disabled, false);
    await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__once button")!.click(); await flush(); });
    assert.equal(where, "/worlds");
    assert.equal(state.app.setup.components[0]!.state, "downloading", "entering does not cancel or complete a transfer");
  } finally { await unmount(); }
});

it("reports the active transfer without counting unselected catalogue sizes as downloaded or completed setup", async () => {
  const MiB = 1024 ** 2, state = structuredClone(FIXTURE_STATE);
  state.app.setup = { localAi: { ...localAi, ready: false }, running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [{
    id: "comfyui-runtime", displayName: "ComfyUI", state: "paused", purpose: "Local AI", sizeMb: 100,
    installLocation: "runtime", bytesDone: 50 * MiB, bytesTotal: 100 * MiB, bytesPerSecond: null, pauseSupported: true,
  }] };
  __setStateForTest(state); const { element, unmount } = await mount();
  try {
    await act(async () => { element.querySelector<HTMLButtonElement>(".fy-launch__action")!.click(); await flush(); });
    const progress = element.querySelector(".fy-launch__pct")!.textContent, transfer = element.querySelector(".fy-launch__meta")!.textContent;
    assert.match(transfer!, /50 MB of 100 MB/);
    for (const status of ["available", "skipped", "blocked", "failed", "present", "ready"] as const) {
      state.app.setup!.components.push({ id: `unselected-${status}`, displayName: "Unrelated model", state: status, purpose: "Optional model", sizeMb: 200000,
        installLocation: "models", bytesDone: status === "present" ? 200000 * MiB : 0, bytesTotal: 200000 * MiB, bytesPerSecond: null, pauseSupported: false });
    }
    await act(async () => { __setStateForTest(state); await flush(); });
    assert.equal(element.querySelector(".fy-launch__meta")!.textContent, transfer);
    assert.equal(element.querySelector(".fy-launch__pct")!.textContent, progress);
    assert.equal(element.querySelector<HTMLButtonElement>(".fy-launch__once button")!.disabled, false);
  } finally { await unmount(); }
});
