import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router";
import { parseHTML } from "linkedom";
import { NEW_ONBOARDING, onboardingComponents, SetupComponentSchema, type ClientMessage, type OnboardingPlan, type SetupComponent } from "@arke-studio/contracts";
import { OnboardingScreen } from "../src/screens/onboarding.js";
import { __setBridgeForTest, __setStateForTest, __handleFrameForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import type { ArkeBridge } from "../src/arke-bridge.js";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
let where = "", commands: ClientMessage[] = [];
function Where() { where = useLocation().pathname; return null; }
afterEach(() => { __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); commands = []; });

async function mount(plan: OnboardingPlan = NEW_ONBOARDING, delayed = false) {
  const state = structuredClone(FIXTURE_STATE);
  state.app.onboarding = { plan, workspace: { path: "C:/Test/Arke", ready: true, detail: null }, localModel: null };
  state.app.runtime = null; state.app.harness = { engine: "opencode", claudePath: null, codexPath: null, harnesses: [] };
  __setStateForTest(state, delayed ? { connection: "connecting", state: null } : {});
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw) as ClientMessage) } as unknown as ArkeBridge);
  const element = document.createElement("div"); document.body.append(element); const root = createRoot(element);
  await act(async () => { root.render(<MemoryRouter initialEntries={["/setup"]}><OnboardingScreen /><Where /></MemoryRouter>); await flush(); });
  return { element, state, unmount: async () => { await act(async () => root.unmount()); element.remove(); } };
}
async function click(element: Element, label: string) {
  const button = [...element.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes(label));
  assert.ok(button, label); assert.equal(button.disabled, false, `${label} should be enabled`);
  await act(async () => { button.click(); await flush(); });
}
async function acknowledge() {
  const command = commands.findLast(c => c.kind === "save-onboarding");
  assert.ok(command?.kind === "save-onboarding");
  await act(async () => { __handleFrameForTest({ kind: "event", seq: commands.length, event: { at: "2026-10-28T12:00:00Z", type: "onboarding.changed",
    onboarding: { plan: command.plan, workspace: { path: "C:/Test/Arke", ready: true, detail: null }, localModel: null } } }); await flush(); });
}

async function supportedComputer(state: typeof FIXTURE_STATE) {
  const { app } = state;
  const engine = { state: "missing" as const };
  app.voiceRuntime = {
    source: "bundled", configured: true, bundledAvailable: true, executableName: "voxa.exe", version: null,
    protocolVersion: 1, architecture: "x64", expectedArchitecture: "x64", processState: "stopped", endpointCompatible: true,
    failureCategory: null, detail: "Available", configurationWarning: null, engines: ["kokoro", "whisper"],
    engineStatus: { kokoro: engine, whisper: engine, phonemizer: engine },
  };
  app.manifest!.models.push({
    id: "writer", provider: "ollama", capability: "llm", displayName: "Local writer",
    accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: { maxContextTokens: 32000 }, pricing: { kind: "unmetered" },
  });
  app.runtime = {
    probes: { vramMb: 24000, memMb: 64000, diskFreeMb: 100000, accelerators: ["cuda"], platform: "win32" },
    detectedAt: "2026-12-28T12:00:00Z", recommended: {},
    models: [
      { modelId: "writer", provider: "ollama", displayName: "Local writer", capability: "llm", locality: "local", fit: "runs-well" },
      { modelId: "picture", provider: "comfyui", displayName: "Picture", capability: "image", locality: "local", fit: "runs-well" },
    ],
  };
  const part = (id: string, engine: SetupComponent["engine"], sizeMb: number, patch: Partial<SetupComponent> = {}) =>
    SetupComponentSchema.parse({ id, engine, displayName: id, purpose: id, sizeMb, installLocation: "D:/Models", state: "available", ...patch });
  app.setup = { running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [
    part("ollama-runtime", "ollama", 100), part("model", "ollama", 400, { requires: ["ollama-runtime"], provides: ["writer"] }),
    part("tts-kokoro-82m", "voxa", 80), part("stt-whisper-base-en", "voxa", 30, { bytesDone: 10 * 1048576 }),
    part("comfyui-runtime", "comfyui", 300, { installedMb: 700, blockedBy: "disk", state: "blocked", detail: "D: has 600 MB free" }),
  ] };
  await act(async () => { __setStateForTest(state); await flush(); });
}
function option(element: Element, title: string) {
  const input = [...element.querySelectorAll("label")].find(l => l.textContent?.includes(title))?.querySelector("input");
  assert.ok(input, title);
  return input;
}
async function toggle(element: Element, title: string) {
  const input = option(element, title);
  await act(async () => { input.checked = !input.checked; input.click(); await flush(); });
}
const saves = () => commands.filter(c => c.kind === "save-onboarding");

it("deferring writing on a capable computer starts with zero downloads (#3965)", async () => {
  const { element, state, unmount } = await mount();
  try {
    await supportedComputer(state);
    await click(element, "Set it up for me"); await acknowledge(); await acknowledge();
    await click(element, "Set up writing later"); await acknowledge();
    assert.match(element.textContent!, /No downloads selected/);
    for (const name of ["Writing help", "Read aloud", "Picture and video"]) assert.equal(option(element, name).checked, false);
    await click(element, "Start using Arke"); await acknowledge();
    assert.equal(where, "/worlds");
    assert.equal(saves().some(c => c.action === "install" || c.plan.voice || c.plan.media || c.plan.writing !== "none"), false);
  } finally { await unmount(); }
});

it("recalculates independent tools, retains choices through Back and accepts only the writing dependencies (#3965)", async () => {
  const { element, state, unmount } = await mount();
  try {
    await supportedComputer(state);
    await click(element, "Set it up for me"); await acknowledge(); await acknowledge();
    await click(element, "On this computer"); await acknowledge();
    const total = () => element.querySelector(".ij-facts strong")?.textContent;
    assert.equal(total(), "500 MB");
    await toggle(element, "Read aloud"); assert.equal(total(), "600 MB");
    await toggle(element, "Picture and video"); assert.equal(total(), "900 MB");
    assert.match(element.textContent!, /Choose a recipe/);
    assert.match(element.textContent!, /D:\/Models · 700 MB setup space/);
    assert.match(element.textContent!, /D: has 600 MB free/);
    await toggle(element, "Writing help"); assert.equal(total(), "400 MB");
    await click(element, "Back"); await acknowledge();
    await click(element, "Set up writing later"); await acknowledge();
    await click(element, "Check again"); assert.equal(total(), "400 MB");
    await toggle(element, "Read aloud"); assert.equal(total(), "300 MB");
    await toggle(element, "Picture and video"); assert.equal(total(), "No downloads selected");
    await toggle(element, "Writing help"); assert.equal(total(), "500 MB");
    assert.equal(saves().some(c => c.action === "install"), false);
    await click(element, "Set up and start");
    const accepted = saves().at(-1)!;
    assert.equal(accepted.action, "install");
    assert.deepEqual(onboardingComponents(accepted.plan, state.app.setup!.components).map(c => c.id), ["ollama-runtime", "model"]);
    await acknowledge(); await acknowledge(); assert.equal(where, "/worlds");
  } finally { await unmount(); }
});

it("skipping drops the missing writer and media while retaining installed speech (#3965)", async () => {
  const { element, state, unmount } = await mount({ ...NEW_ONBOARDING, persona: "guided", step: "review", writing: "local", modelId: "writer", voice: true, media: true });
  try {
    await supportedComputer(state);
    for (const c of state.app.setup!.components) if (c.engine === "voxa") c.state = "present";
    await act(async () => { __setStateForTest(structuredClone(state)); await flush(); });
    assert.match(element.textContent!, /Already here/);
    await click(element, "Skip downloads");
    assert.deepEqual(saves().map(c => c.action), ["finish"]);
    assert.deepEqual(saves()[0]!.plan, { ...NEW_ONBOARDING, persona: "guided", step: "done", voice: true });
  } finally { await unmount(); }
});

it("Lightweight enters Worlds with no installation command or account requirement", async () => {
  const { element, unmount } = await mount();
  try {
    await click(element, "Start lightweight"); await acknowledge();
    assert.match(element.textContent!, /Extra downloadsNone/);
    assert.doesNotMatch(element.textContent!, /Ollama|ComfyUI|Ming|Voxa/);
    await click(element, "Start using Arke"); await acknowledge();
    assert.equal(where, "/worlds");
    assert.equal(commands.some(c => c.kind === "save-onboarding" && c.action === "install"), false);
  } finally { await unmount(); }
});

it("unknown hardware offers online/manual writing and only the approved account shortlist", async () => {
  const { element, unmount } = await mount({ ...NEW_ONBOARDING, persona: "guided", step: "writing" });
  try {
    assert.doesNotMatch(element.textContent!, /Works offline after setup/);
    assert.match(element.textContent!, /Online writing is a better fit/);
    await click(element, "Use an online account"); await acknowledge();
    assert.match(element.textContent!, /Set up your AI writing agent/);
    assert.match(element.textContent!, /ChatGPT/); assert.match(element.textContent!, /GitHub Copilot/);
    const future = [...element.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes("Coming later"));
    assert.equal(future?.disabled, true);
    await click(element, "Set up writing later"); await acknowledge();
    await click(element, "Start using Arke"); await acknowledge(); assert.equal(where, "/worlds");
  } finally { await unmount(); }
});

it("a delayed earlier check cannot undo a newly submitted setup choice", async () => {
  const { element, state, unmount } = await mount();
  try {
    await click(element, "Start lightweight");
    await act(async () => { __setStateForTest(structuredClone(state)); await flush(); });
    assert.match(element.textContent!, /Start small/);
    assert.match(element.textContent!, /Saving your choices/);
    await acknowledge(); assert.doesNotMatch(element.textContent!, /Saving your choices/);
  } finally { await unmount(); }
});

it("restores the saved step when the opening snapshot arrives after the screen mounts", async () => {
  const { element, state, unmount } = await mount({ ...NEW_ONBOARDING, persona: "guided", writing: "account", account: "github-copilot", step: "account" }, true);
  try {
    await act(async () => { __setStateForTest(state); await flush(); });
    assert.match(element.textContent!, /Connect GitHub Copilot/);
    assert.doesNotMatch(element.textContent!, /Make Arke yours/);
  } finally { await unmount(); }
});

it("failed downloads and an unavailable AI model do not trap manual authoring", async () => {
  const { element, state, unmount } = await mount({ ...NEW_ONBOARDING, persona: "advanced", writing: "account", account: "openai", step: "progress" });
  try {
    state.app.health.harness = { status: "unavailable", reason: "offline" };
    await act(async () => { __setStateForTest(state); await flush(); });
    assert.match(element.textContent!, /Not ready/);
    await click(element, "Start using Arke"); await acknowledge(); assert.equal(where, "/worlds");
  } finally { await unmount(); }
});

it("a stale setup address returns to Worlds without restarting completed onboarding (#2238)", async () => {
  for (const delayed of [false, true]) {
    const plan: OnboardingPlan = { ...NEW_ONBOARDING, persona: "guided", step: "done", writing: "account", account: "github-copilot", modelId: "github-copilot/selected" };
    const { element, state, unmount } = await mount(plan, delayed);
    try {
      if (delayed) await act(async () => { __setStateForTest(state); await flush(); });
      assert.equal(where, "/worlds");
      assert.doesNotMatch(element.textContent!, /Make Arke yours/);
      assert.equal(commands.some(command => command.kind === "save-onboarding" || command.kind === "check-onboarding"), false);
      assert.deepEqual(state.app.onboarding!.plan, plan);
    } finally { await unmount(); commands = []; }
  }
});

for (const choice of ["Set up and start", "Skip downloads", "refused"] as const) {
  it(`review handles ${choice} without silently losing selected downloads (#2790)`, async () => {
    const { element, state, unmount } = await mount({ ...NEW_ONBOARDING, persona: "guided", step: "review", voice: true });
    try {
      state.app.setup = { running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [{
        id: "tts-kokoro-82m", displayName: "Voice", purpose: "Read aloud", sizeMb: 88, installLocation: "models",
        state: "available", bytesDone: 0, bytesTotal: 0, bytesPerSecond: null, pauseSupported: false,
      }] };
      await act(async () => { __setStateForTest(state); await flush(); });
      assert.equal(element.querySelectorAll(".ij-primary").length, 1);
      assert.match(element.querySelector(".ij-primary")!.textContent!, /Set up and start/);
      await click(element, choice === "refused" ? "Set up and start" : choice);
      const saved = () => commands.filter(c => c.kind === "save-onboarding");
      assert.equal(saved().at(-1)?.action, choice === "Skip downloads" ? "finish" : "install");
      assert.equal(saved().at(-1)?.verifyLocal, undefined);
      assert.equal(where, "/setup", "wait for the authoritative acknowledgement");
      if (choice === "refused") {
        await act(async () => {
          __handleFrameForTest({ kind: "event", seq: 1, event: { at: "2026-11-13T12:00:00Z", type: "command.failed",
            command: "save-onboarding", requestId: null, reason: "Not enough space" } }); await flush();
        });
        assert.match(element.textContent!, /Not enough space/);
        assert.match(element.textContent!, /Set up and start/);
        assert.equal(saved().some(c => c.action === "finish"), false);
        await click(element, "Set up and start");
        assert.deepEqual(saved().map(c => c.action), ["install", "install"]);
        assert.deepEqual(saved()[1]!.plan, saved()[0]!.plan);
        await acknowledge(); await acknowledge();
        assert.equal(where, "/worlds");
      } else {
        await acknowledge();
        if (choice === "Set up and start") {
          assert.deepEqual(saved().map(c => c.action), ["install", "finish"]);
          assert.equal(where, "/setup");
          await acknowledge();
        } else assert.equal(saved().some(c => c.action === "install"), false);
        assert.equal(where, "/worlds");
      }
    } finally { await unmount(); }
  });
}

it("keeps environment warnings visible on lightweight setup (#2790)", async () => {
  const { element, state, unmount } = await mount({ ...NEW_ONBOARDING, persona: "lightweight", step: "lightweight" });
  try {
    state.app.env = { pathBudgetOk: true, pathBudgetDetail: null, diskFreeMb: 100000, nativeIndexOk: false, nativeIndexDetail: "Search is unavailable." };
    await act(async () => { __setStateForTest(state); await flush(); });
    assert.match(element.textContent!, /The search index could not load/);
    assert.match(element.textContent!, /Search is unavailable/);
    await click(element, "Start using Arke"); await acknowledge();
    assert.equal(where, "/worlds", "a search problem does not block manual writing");
  } finally { await unmount(); }
});

it("explicitly accepts verification of an already-present local writer without queuing an install (#3966)", async () => {
  const { element, state, unmount } = await mount({ ...NEW_ONBOARDING, persona: "guided", step: "review", writing: "local", modelId: "writer" });
  try {
    state.app.setup = { running: false, diskFreeMb: 100000, diskCheckedAt: null, components: [{
      id: "model", engine: "ollama", provides: ["writer"], displayName: "Writer", purpose: "Text", sizeMb: 100,
      installLocation: "models", state: "present", bytesDone: 0, bytesTotal: 0, bytesPerSecond: null, pauseSupported: false,
    }] };
    await act(async () => { __setStateForTest(state); await flush(); });
    await click(element, "Start using Arke");
    const saves = commands.filter(c => c.kind === "save-onboarding");
    assert.equal(saves.length, 1);
    assert.equal(saves[0]?.action, "finish");
    assert.equal(saves[0]?.verifyLocal, true);
  } finally { await unmount(); }
});
