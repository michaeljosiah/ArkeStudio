import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { parseHTML } from "linkedom";
import { NEW_ONBOARDING, onboardingReview, type ClientMessage, type SetupComponent } from "@arke-studio/contracts";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { GlobalChatContext } from "../src/components/global-chat-context.js";
import { createGlobalChatController } from "../src/lib/global-chat.js";
import { BibleScreen } from "../src/screens/bible.js";
import { SettingsGeneralScreen } from "../src/screens/settings.js";
import { contextualReady, contextualSettingsPath } from "../src/screens/tool-context.js";
import { ToolSetupButton } from "../src/screens/tool-setup-button.js";
import { ToolProgress } from "../src/screens/tool-progress.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, HTMLTextAreaElement: dom.window.HTMLTextAreaElement, HTMLInputElement: dom.window.HTMLInputElement, IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

function fixture() {
  const state = structuredClone(FIXTURE_STATE);
  state.world!.bible = { version: 3, updated: "2026-07-30", text: "One<br>two", present: true };
  state.app.onboarding = { plan: { ...NEW_ONBOARDING, persona: "guided", step: "done", media: true },
    workspace: null, localModel: null };
  const engine: SetupComponent = {
    id: "comfyui-runtime", displayName: "Picture tools", purpose: "Local engine", engine: "comfyui",
    sizeMb: 10, installLocation: "D:/Studio", licence: { name: "GPL-3.0", source: "github.com/Comfy-Org/ComfyUI" }, state: "downloading", bytesDone: 25, bytesTotal: 100,
    bytesPerSecond: null, pauseSupported: true,
  };
  state.app.setup = { running: true, diskFreeMb: null, diskCheckedAt: null,
    components: [engine, { ...engine, id: "unselected", displayName: "Other transfer" }] };
  return { state, engine, setup: state.app.setup, plan: state.app.onboarding.plan };
}

it("keeps the Bible field mounted and uses only explicit per-file commands across live updates", async () => {
  const { state, engine, setup, plan } = fixture();
  const before = structuredClone(plan);
  const commands: ClientMessage[] = [];
  __setStateForTest(state);
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/bible`]}>
      <Routes><Route path="/w/:worldId/bible" element={<BibleScreen />} /></Routes>
    </MemoryRouter>));
    const editor = element.querySelector("textarea");
    assert.ok(editor);
    const details = element.querySelector(".fy-tool-progress details")!;
    details.setAttribute("open", "");
    assert.match(details.textContent!, /Downloading.*25%/);
    assert.doesNotMatch(details.textContent!, /Other transfer|Stop all/);
    assert.deepEqual(commands, []);
    const click = async (label: string) => {
      const button = [...details.querySelectorAll("button")].find(node => node.textContent === label);
      assert.ok(button, label);
      await act(async () => button.click());
    };
    await click("Pause");
    await act(async () => __applyEventForTest({ type: "setup.status", at: "2026-12-20T12:00:00Z",
      setup: { ...setup, running: false, components: [{ ...engine, state: "paused" }] } }));
    assert.match(details.textContent!, /paused · 25%/);
    assert.equal(element.querySelector("textarea"), editor);
    assert.equal(editor.value, "One<br>two");
    assert.ok(details.hasAttribute("open"));
    await click("Resume");
    assert.deepEqual(commands, [{ kind: "setup-pause", componentId: engine.id }, { kind: "setup-resume", componentId: engine.id }]);
    assert.deepEqual(plan, before);
  } finally {
    await act(async () => root.unmount());
    element.remove();
  }
});

it("offers the same targeted recovery in Settings and hides stale commands when disconnected", () => {
  const { state, engine } = fixture();
  Object.assign(engine, { state: "blocked", blockedBy: "disk", detail: "Needs more space on D" });
  __setStateForTest(state);
  const html = renderToString(<MemoryRouter><SettingsGeneralScreen /></MemoryRouter>);
  assert.match(html, /Needs attention/);
  assert.match(html, /Needs more space on D/);
  assert.match(html, /Retry/);
  __setStateForTest(state, { connection: "connecting" });
  const offline = renderToString(<ToolProgress />);
  assert.match(offline, /Reconnect/);
  assert.doesNotMatch(offline, /Retry|Pause|Resume/);
});

it("does not equate engine files with a recipe or show progress for a skipped tool", () => {
  const { state, engine, plan } = fixture();
  engine.state = "present";
  __setStateForTest(state);
  const html = renderToString(<ToolProgress />);
  assert.match(html, /Check media engine|Review recipes/);
  assert.doesNotMatch(html, /Ready/);
  plan.media = false;
  const empty = renderToString(<ToolProgress />);
  assert.match(empty, /Set up tools/);
  assert.doesNotMatch(empty, /<details|Ready/);
});

it("never displays the previous service’s successful check after an endpoint change", () => {
  const { state, plan } = fixture();
  Object.assign(plan, { media: false, writing: "local", modelId: "chosen" });
  state.app.onboarding!.localModel = { modelId: "chosen", ready: true, endpoint: "http://127.0.0.1:11436", detail: "Old service passed" };
  __setStateForTest(state);
  const html = renderToString(<ToolProgress />);
  assert.match(html, /service changed/);
  assert.doesNotMatch(html, /Old service passed/);
});

it("shows optional writing help before typing, retains a quiet AI tools affordance after dismissal and remount", async () => {
  const { state, plan } = fixture();
  plan.media = false;
  state.world!.bible = { ...state.world!.bible!, text: "" };
  const commands: ClientMessage[] = [];
  __setStateForTest(state);
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  const element = document.createElement("div"); document.body.append(element);
  const root = createRoot(element);
  const entry = <MemoryRouter><ToolSetupButton context="writing" /></MemoryRouter>;
  try {
    await act(async () => root.render(entry));
    assert.match(element.textContent!, /AI writing help is available/);
    assert.match(element.textContent!, /Set up AI/);
    const keep = [...element.querySelectorAll("button")].find(button => button.textContent === "Keep writing")!;
    await act(async () => keep.click());
    assert.doesNotMatch(element.textContent!, /AI writing help is available/);
    assert.match(element.textContent!, /AI tools/);
    assert.deepEqual(commands, []);
    await act(async () => root.render(null));
    await act(async () => root.render(entry));
    assert.doesNotMatch(element.textContent!, /AI writing help is available/);
    assert.match(element.textContent!, /AI tools/);
  } finally { await act(async () => root.unmount()); element.remove(); }
});

it("reveals only a task's cloud providers, exact catalogue price and no connection request until an explicit action", async () => {
  const { state, plan } = fixture(); plan.media = false;
  state.app.manifest!.models.push({ id: "fixture-image", provider: "openai", capability: "image", displayName: "Fixture image model", accepts: { referenceImages: 0, referenceRoles: false, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perImage", microUsdPerImage: 40_000 } });
  const commands: ClientMessage[] = [];
  __setStateForTest(state);
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  const element = document.createElement("div"); document.body.append(element); const root = createRoot(element);
  try {
    await act(async () => root.render(<MemoryRouter><ToolSetupButton context="portrait" /></MemoryRouter>));
    await act(async () => element.querySelector<HTMLButtonElement>(".fy-tool-open")!.click());
    for (let attempt = 0; attempt < 40 && !document.querySelector(".fy-tool-setup"); attempt++) await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
    const select = document.querySelector<HTMLSelectElement>(".fy-tool-setup select")!;
    assert.deepEqual([...select.options].map(option => option.value), ["", "openai"]);
    await act(async () => { Object.defineProperty(select, "value", { value: "openai", writable: true, configurable: true }); select.dispatchEvent(new dom.window.Event("change", { bubbles: true })); });
    assert.match(document.querySelector(".fy-tool-setup")!.textContent!, /Fixture image model.*\$0\.04/);
    assert.ok(document.querySelector('input[aria-label="OpenAI API key"]'));
    assert.match(document.querySelector(".fy-tool-setup")!.textContent!, /may restart your writing assistant/);
    await act(async () => __setStateForTest(state, { connection: "closed" }));
    assert.equal(document.querySelector('input[aria-label="OpenAI API key"]'), null);
    assert.match(document.querySelector(".fy-tool-setup")!.textContent!, /Reconnect before entering or testing a provider key/);
    assert.deepEqual(commands.map(command => command.kind), ["check-onboarding"]);
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>(".fy-tool-setup button")].find(button => button.textContent === "Not now")!.click());
    assert.deepEqual(commands.map(command => command.kind), ["check-onboarding"]);
  } finally { await act(async () => root.unmount()); element.remove(); }
});

it("legacy completed profiles open existing settings without reopening first run", () => {
  const { state, plan } = fixture(); plan.persona = null; plan.media = false;
  __setStateForTest(state);
  const html = renderToString(<MemoryRouter><ToolSetupButton context="music" /></MemoryRouter>);
  assert.match(html, /settings\/models\?half=local&amp;kind=music/);
  assert.equal(contextualSettingsPath("music", true), "/settings/providers?provider=ace-music");
  assert.equal(contextualSettingsPath("portrait"), "/settings/models?half=local&kind=image");
  assert.equal(contextualSettingsPath("voice"), "/settings/models?half=local&kind=voice-tts");
});

it("ready Bible actions stage a real World Chat request without sending or replacing a parked draft", async () => {
  const { state, plan } = fixture();
  Object.assign(plan, { writing: "none", media: false });
  state.app.harnessInfo = null;
  state.app.harness = { engine: "opencode", launchEngine: "opencode", claudePath: null, codexPath: null, harnesses: [] };
  state.app.health.harness = { status: "healthy" };
  state.app.vendorAuth.vendors[0]!.connections = [{ kind: "stored", id: "fixture", label: "Fixture" }];
  state.app.harnessModels = [{ provider: "openai", id: "writing", displayName: "Writer", isDefault: true }];
  state.app.harnessModelStatus = { status: "ready" };
  state.app.agents.push({ name: "story-writer", model: "openai/writing", description: "Fixture", brief: "Fixture", shippedBrief: "Fixture", edited: false });
  assert.equal(contextualReady(state, "writing"), true, "manual onboarding later gains an inherited Settings writer");
  const staleWriter = structuredClone(state);
  staleWriter.app.agents.find(agent => agent.name === "story-writer")!.model = "other/missing";
  assert.equal(contextualReady(staleWriter, "writing"), false, "subsequent unavailable Settings writer must not look ready");
  staleWriter.app.agents.push({ name: "world-builder", model: "openai/writing", description: "Fixture", brief: "Fixture", shippedBrief: "Fixture", edited: false });
  assert.equal(contextualReady(staleWriter, "writing"), true, "explicit role choice supersedes the inherited writer");
  const commands: ClientMessage[] = [], owner = createGlobalChatController();
  __setStateForTest(state);
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  const element = document.createElement("div"); document.body.append(element); const root = createRoot(element);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/bible`]}><GlobalChatContext.Provider value={owner}>
      <Routes><Route path="/w/:worldId/bible" element={<BibleScreen />} /></Routes>
    </GlobalChatContext.Provider></MemoryRouter>));
    assert.match(element.textContent!, /AI tools ready/);
    const editor = element.querySelector("textarea");
    const press = async (label: string) => { const button = [...element.querySelectorAll("button")].find(candidate => candidate.textContent === label)!; await act(async () => button.click()); };
    await press("Tighten");
    const destination = owner.getSnapshot().selected!;
    assert.equal(destination.entry.kind, "world"); assert.equal(owner.getSnapshot().open, true);
    const draft = owner.value(destination.key, "draft", "");
    assert.match(draft, /Tighten this.*Bible/);
    await press("Critique");
    assert.equal(owner.value(destination.key, "draft", ""), draft);
    assert.match(element.textContent!, /existing World Chat draft is retained/);
    assert.equal(element.querySelector("textarea"), editor);
    assert.deepEqual(commands, []);
  } finally { await act(async () => root.unmount()); element.remove(); }
});

async function openTools(generic = false) {
  const { state, engine, plan } = fixture();
  plan.media = false;
  plan.persona = "lightweight";
  state.app.runtime = {
    probes: { vramMb: 24000, memMb: 64000, diskFreeMb: 100000, accelerators: ["cuda"], platform: "win32" },
    detectedAt: "2026-12-28T12:00:00Z", recommended: {},
    models: [{ modelId: "picture", provider: "comfyui", displayName: "Picture", capability: "image", locality: "local", fit: "runs-well" }],
  };
  state.app.harnessInfo = null;
  state.app.harness = { engine: "opencode", launchEngine: "opencode", claudePath: null, codexPath: null, harnesses: [] };
  engine.state = "available";
  const commands: ClientMessage[] = [];
  __setStateForTest(state);
  __setBridgeForTest({ send: (raw: string) => commands.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/bible`]}>
    <Routes><Route path="/w/:worldId/bible" element={generic ? <><ToolProgress inEditor /><BibleScreen /></> : <BibleScreen />} /></Routes>
  </MemoryRouter>));
  const editor = element.querySelector("textarea")!;
  const click = async (text: string) => {
    const control = [...document.querySelectorAll("button")].find(b => b.textContent === text);
    assert.ok(control && !control.disabled, text);
    await act(async () => control.click());
  };
  await click(generic ? "Set up tools" : element.querySelector(".fy-tool-open")!.textContent!);
  for (let attempt = 0; attempt < 40 && !document.querySelector(".fy-tool-setup"); attempt++) {
    await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
  }
  assert.ok(document.querySelector(".fy-tool-setup"));
  const close = async () => { await act(async () => root.unmount()); element.remove(); };
  return { state, engine, commands, element, editor, click, close };
}

it("reviews only new choices and returns to the same editor after the completed plan is acknowledged", async () => {
  const { state, commands, editor, element, click, close } = await openTools(true);
  try {
    assert.deepEqual(commands.map(c => c.kind), ["check-onboarding"]);
    const media = [...document.querySelectorAll(".ij-tool")].find(node => node.textContent?.includes("Picture"))!.querySelector("input")!;
    await act(async () => { media.checked = true; media.click(); });
    assert.match(document.querySelector(".fy-tool-setup")!.textContent!, /D:\/Studio/);
    assert.match(document.querySelector(".fy-tool-setup")!.textContent!, /GPL-3.0/);
    assert.equal(document.querySelector('.fy-tool-setup a[href="https://github.com/Comfy-Org/ComfyUI"]')?.textContent, "Review upstream terms");
    assert.equal(commands.length, 1);
    await click("Set up selected tools");
    const next = { ...state.app.onboarding!.plan, media: true };
    assert.deepEqual(commands[1], { kind: "save-onboarding", action: "extend", plan: next, review: onboardingReview(state.app, next) });
    assert.ok(document.querySelector(".fy-tool-setup"));
    await act(async () => __applyEventForTest({ type: "onboarding.changed", at: "2026-12-29T10:00:00Z",
      onboarding: { plan: next, workspace: null, localModel: null } }));
    assert.equal(document.querySelector(".fy-tool-setup"), null);
    assert.equal(element.querySelector("textarea"), editor);
    assert.equal(editor.value, "One<br>two");
    assert.equal(commands.length, 2);
  } finally { await close(); }
});

async function choose(index: number, value: string) {
  const select = document.querySelectorAll(".fy-tool-setup select")[index]!;
  await act(async () => {
    Object.defineProperty(select, "value", { value, writable: true, configurable: true });
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
}

it("stopping an explicitly started sign-in closes the sheet without sending work or changing setup", async () => {
  const { state, commands, editor, element, click, close } = await openTools();
  try {
    assert.doesNotMatch(document.querySelector(".fy-tool-setup")!.textContent!, /Picture and video tools|Read aloud and dictate/);
    await choose(0, "openai");
    await click("ChatGPT Pro/Plus (browser)");
    const waiting = structuredClone(state);
    waiting.app.vendorAuth.signIn = { vendor: "openai", method: "Browser", phase: "waiting", instructions: "Complete sign-in", detail: null, codeEntry: false };
    await act(async () => __setStateForTest(waiting));
    await click("Stop waiting");
    assert.deepEqual(commands.map(c => c.kind), ["check-onboarding", "refresh-vendor-auth", "begin-vendor-sign-in", "cancel-vendor-sign-in"]);
    assert.equal(document.querySelector(".fy-tool-setup"), null);
    assert.equal(element.querySelector("textarea"), editor);
    assert.equal(editor.value, "One<br>two");
  } finally { await close(); }
});

it("waits for an explicit model choice after sign-in and never sends the open draft", async () => {
  const { state, commands, editor, element, click, close } = await openTools();
  try {
    assert.doesNotMatch(document.querySelector(".fy-tool-setup")!.textContent!, /Picture and video tools|Read aloud and dictate/);
    await choose(0, "openai");
    await click("ChatGPT Pro/Plus (browser)");
    const linked = structuredClone(state);
    linked.app.vendorAuth.vendors[0]!.connections = [{ kind: "stored", id: "test", label: "Account" }];
    linked.app.health.harness = { status: "healthy" };
    linked.app.harnessModels = [{ provider: "openai", id: "writing", displayName: "Writer", isDefault: true },
      { provider: "other", id: "fallback", displayName: "Wrong account" }];
    linked.app.harnessModelStatus = { status: "ready" };
    await act(async () => __setStateForTest(linked));
    assert.doesNotMatch(document.querySelector(".fy-tool-setup")!.textContent!, /Wrong account/);
    assert.ok(document.querySelector<HTMLButtonElement>(".fy-tool-setup .ij-primary")!.disabled);
    await choose(1, "openai/writing");
    assert.equal(commands.some(c => c.kind === "save-onboarding"), false);
    await click("Add tools");
    const submission = commands.at(-1);
    assert.ok(submission?.kind === "save-onboarding" && submission.action === "extend");
    assert.equal(submission.plan.modelId, "openai/writing");
    assert.equal(submission.plan.voice || submission.plan.media, false);
    assert.doesNotMatch(JSON.stringify(commands), /One<br>two/);
    await act(async () => __applyEventForTest({ type: "onboarding.changed", at: "2026-12-29T10:00:00Z",
      onboarding: { plan: submission.plan, workspace: null, localModel: null } }));
    assert.equal(document.querySelector(".fy-tool-setup"), null);
    assert.match(element.textContent!, /AI tools ready/);
    const changed = structuredClone(linked);
    changed.app.onboarding = { plan: submission.plan, workspace: null, localModel: null };
    changed.app.agents.push({ name: "world-builder", model: "other/missing", description: "Fixture", brief: "Fixture", shippedBrief: "Fixture", edited: true });
    await act(async () => __setStateForTest(changed));
    assert.doesNotMatch(element.textContent!, /AI tools ready/, "stale World Chat override takes precedence over a previously verified onboarding writer");
    assert.equal(element.querySelector("textarea"), editor);
  } finally { await close(); }
});
