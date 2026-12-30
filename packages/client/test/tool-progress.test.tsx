import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { parseHTML } from "linkedom";
import { NEW_ONBOARDING, type ClientMessage, type SetupComponent } from "@arke-studio/contracts";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { BibleScreen } from "../src/screens/bible.js";
import { SettingsGeneralScreen } from "../src/screens/settings.js";
import { ToolProgress } from "../src/screens/tool-progress.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
afterEach(() => { __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

function fixture() {
  const state = structuredClone(FIXTURE_STATE);
  state.world!.bible = { version: 3, updated: "2026-07-30", text: "One<br>two", present: true };
  state.app.onboarding = { plan: { ...NEW_ONBOARDING, persona: "guided", step: "done", media: true },
    workspace: null, localModel: null };
  const engine: SetupComponent = {
    id: "comfyui-runtime", displayName: "Picture tools", purpose: "Local engine", engine: "comfyui",
    sizeMb: 10, installLocation: "D:/Studio", state: "downloading", bytesDone: 25, bytesTotal: 100,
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
    const details = element.querySelector(".fy-tool-progress")!;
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

it("does not equate engine files with a recipe, or show setup for a skipped tool", () => {
  const { state, engine, plan } = fixture();
  engine.state = "present";
  __setStateForTest(state);
  const html = renderToString(<ToolProgress />);
  assert.match(html, /Check media engine|Review recipes/);
  assert.doesNotMatch(html, /Ready/);
  plan.media = false;
  assert.equal(renderToString(<ToolProgress />), "");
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
