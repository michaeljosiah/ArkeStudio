import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes } from "react-router";
import { GenesisBlueprintSchema, NEW_ONBOARDING, newId, type ClientMessage } from "@arke-studio/contracts";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { NewWorldScreen } from "../src/screens/new-world.js";
import { WorldPickerScreen } from "../src/screens/shell.js";
import { WorldLayout, WorldOverviewScreen } from "../src/screens/world.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
const at = "2026-12-28T12:00:00Z";
afterEach(() => { __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

async function mount() {
  const state = structuredClone(FIXTURE_STATE);
  state.worlds = [];
  state.world = null;
  state.app.onboarding = { plan: { ...NEW_ONBOARDING, persona: "lightweight", step: "done" },
    workspace: { path: "D:\\Library", ready: true, detail: null }, localModel: null };
  const sent: ClientMessage[] = [];
  __setStateForTest(state);
  __setBridgeForTest({ send: (raw: string) => sent.push(JSON.parse(raw)) } as unknown as ArkeBridge);
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  await act(async () => root.render(<MemoryRouter initialEntries={["/worlds"]}><Routes>
    <Route path="/worlds" element={<WorldPickerScreen />} />
    <Route path="/worlds/new" element={<NewWorldScreen />} />
    <Route path="/w/:worldId" element={<WorldLayout />}><Route index element={<WorldOverviewScreen />} /></Route>
  </Routes></MemoryRouter>));
  const form = element.querySelector("form")!;
  const input = form.querySelector("input")!;
  const fill = async (value: string) => act(async () => {
    input.value = value;
    input.dispatchEvent(new dom.Event("input", { bubbles: true }));
  });
  const submit = () => form.dispatchEvent(new dom.Event("submit", { bubbles: true, cancelable: true }));
  const created = () => sent.filter(command => command.kind === "create-world");
  return { state, element, input, fill, submit, created, sent, unmount: async () => { await act(async () => root.unmount()); element.remove(); } };
}

it("creates once by form submit, retains the typed name on rejection and reuses the reservation (#3968)", async () => {
  const f = await mount();
  try {
    assert.equal(f.input.value, "");
    assert.ok(f.element.textContent!.includes("D:\\Library\\worlds"));
    assert.match(f.element.textContent!, /Explore sample world/);
    assert.match(f.element.textContent!, /Import a world/);
    assert.match(f.element.textContent!, /Open publication/);
    await f.fill("   "); await act(async () => { f.submit(); });
    assert.equal(f.created().length, 0);
    await f.fill("  River light "); await act(async () => { f.submit(); f.submit(); });
    assert.equal(f.created().length, 1);
    const genesisId = f.created()[0]!.genesisId!;
    assert.ok(genesisId);
    assert.deepEqual(f.created()[0], { kind: "create-world", name: "River light", genesisId });
    await act(async () => __applyEventForTest({ type: "genesis.status", at, genesisId, status: "failed", detail: "Drive unavailable" }));
    assert.match(f.element.textContent!, /Drive unavailable/);
    assert.equal(f.input.value, "  River light ");
    await act(async () => { f.submit(); });
    assert.deepEqual(f.created()[1], f.created()[0]);
    assert.equal(f.input.disabled, true);
  } finally { await f.unmount(); }
});

it("recovers a lost acknowledgement by draft and follows only that draft's confirmed world (#3968)", async () => {
  const f = await mount();
  try {
    await f.fill("River light"); await act(async () => { f.submit(); });
    const genesisId = f.created()[0]!.genesisId!;
    await act(async () => __setStateForTest(f.state, { connection: "closed" }));
    await act(async () => __setStateForTest({ ...f.state, worlds: FIXTURE_STATE.worlds, world: { ...FIXTURE_STATE.world!, sheets: [], bible: { ...FIXTURE_STATE.world!.bible, text: "", present: false }, productions: [] } }));
    assert.deepEqual(f.sent.at(-1), { kind: "genesis-load", genesisId });
    const confirmed = (id: string) => __applyEventForTest({ type: "genesis.loaded", at, genesisId: id,
      conversationId: newId("cv"), revision: 1, turns: [], attachments: [], status: "completed",
      blueprint: GenesisBlueprintSchema.parse({ characters: [], locations: [], factions: [], threads: [], dropped: [] }),
      formHandoff: "completed", worldId: FIXTURE_WORLD_ID });
    await act(async () => confirmed("gen-unrelated"));
    assert.ok(f.element.querySelector('[data-screen="world-picker"]'));
    assert.equal(f.element.querySelector(".fy-first-save"), null);
    await act(async () => confirmed(genesisId));
    const overview = f.element.querySelector('[data-screen="world-overview"]');
    assert.ok(overview);
    assert.match(overview.textContent!, /Where would you like to begin/);
    assert.equal(overview.querySelectorAll(".fy-first-save__step").length, 3);
    assert.equal(f.created().length, 1);
  } finally { await f.unmount(); }
});

it("carries a typed name into the full creator without creating or sending a story (#3968)", async () => {
  const f = await mount();
  try {
    await f.fill("River light");
    await act(async () => { [...f.element.querySelectorAll("button")].find(button => button.textContent === "Add story details")!.click(); });
    assert.equal(f.element.querySelector<HTMLInputElement>('[aria-label="What this world is called"]')?.value, "River light");
    assert.ok(!f.sent.some(c => c.kind === "create-world" || c.kind === "genesis-chat" || c.kind === "begin-founding-build"));
  } finally { await f.unmount(); }
});
