import assert from "node:assert/strict";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { GenesisBlueprintSchema, NEW_ONBOARDING, newId, type DomainEvent } from "@arke-studio/contracts";
import { NewWorldScreen } from "../src/screens/new-world.js";
import { __applyEventForTest, __setStateForTest, __setBridgeForTest, __stateForTest, genesisChat, reviewGenesisReadiness, useGenesis } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_STATE } from "./fixture-state.js";

it("holds the founding composer immediately and keeps review failures separate from the turn", () => {
  const sent: string[] = [];
  __setStateForTest(FIXTURE_STATE);
  __setBridgeForTest({ send: (message: string) => sent.push(message) } as unknown as ArkeBridge);
  try {
    assert.equal(genesisChat("gen-race", "First", "ollama/chosen"), true);
    assert.equal(genesisChat("gen-race", "Again"), false);
    reviewGenesisReadiness("gen-race");
    assert.equal(sent.length, 1);
    assert.equal(JSON.parse(sent[0]!).modelId, "ollama/chosen");
    __applyEventForTest({ type: "genesis.status", at: "2026-10-03T10:00:00.000Z", genesisId: "gen-race", status: "running" });
    __applyEventForTest({ type: "genesis.review-error", at: "2026-10-03T10:00:01.000Z", genesisId: "gen-race", area: "voices", detail: "Wait for this turn." });
    assert.equal(__stateForTest().genesis["gen-race"]?.status, "running");
    assert.equal(__stateForTest().genesis["gen-race"]?.voiceError, "Wait for this turn.");
    __applyEventForTest({ type: "genesis.status", at: "2026-10-03T10:00:02.000Z", genesisId: "gen-race", status: "completed" });
    assert.equal(genesisChat("gen-race", "Next"), true);
  } finally { __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); }
});

for (const start of ["manual", "focused form", "resumed draft"] as const) {
  it(`keeps the author's choice as writing starts – ${start}`, async () => {
    const dom = parseHTML("<!doctype html><html><body></body></html>");
    Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
    const state = structuredClone(FIXTURE_STATE);
    if (start !== "focused form") {
      state.app.onboarding = {
        plan: { ...NEW_ONBOARDING, persona: "lightweight", step: "done" }, workspace: null, localModel: null,
      };
    }
    state.app.health.harness = { status: "unavailable", reason: "Starting" };
    __setStateForTest(state);
    const sent: string[] = [];
    __setBridgeForTest({ send: (raw: string) => sent.push(JSON.parse(raw).kind) } as unknown as ArkeBridge);
    const container = dom.document.createElement("div"), root = createRoot(container);
    try {
      const genesisId = "gen-manual";
      if (start === "resumed draft") {
        const at = "2026-12-28T10:00:00.000Z";
        __applyEventForTest({ type: "genesis.loaded", at, revision: 1, genesisId, conversationId: newId("cv"),
          blueprint: GenesisBlueprintSchema.parse({ name: "Home", characters: [], locations: [], factions: [], threads: [], dropped: [] }),
          turns: [{ id: newId("msg"), role: "user", text: "Bring Ade home.", at }], attachments: [], status: "completed" });
      }
      await act(async () => root.render(<MemoryRouter initialEntries={[start === "resumed draft" ? `/new?draft=${genesisId}` : "/new"]}><NewWorldScreen /></MemoryRouter>));
      if (start === "resumed draft") {
        assert.match(container.textContent!, /Bring Ade home/);
        return;
      }
      const name = () => container.querySelector<HTMLInputElement>('input[aria-label="What this world is called"]');
      const original = name();
      assert.ok(original);
      if (start === "focused form") {
        await act(async () => { original.dispatchEvent(new dom.Event("focusin", { bubbles: true })); });
      }
      const ready = structuredClone(state);
      ready.app.health.harness = { status: "healthy" };
      ready.app.harnessModelStatus = { status: "ready" };
      ready.app.harnessModels = start === "focused form" ? [{ id: "writer", provider: "ollama" }] : [];
      await act(async () => __setStateForTest(ready));
      assert.ok(name() === original, "keep the same input mounted across late readiness");
      const chat = [...container.querySelectorAll("button")].find(b => b.textContent === "Chat");
      assert.ok(chat);
      await act(async () => chat.click());
      assert.match(container.textContent!, /Start talking/);
      assert.ok(!sent.includes("genesis-chat"));
    } finally { await act(async () => root.unmount()); __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); }
  });
}

it("offers a writing model without empty review sections on the founding front door", async () => {
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
  __setStateForTest({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, health: { ...FIXTURE_STATE.app.health, harness: { status: "healthy" } },
    harnessModelStatus: { status: "ready" }, harnessModels: [{ id: "writing", provider: "ollama", displayName: "Writing" }, { id: "no-tools", provider: "ollama", tools: false }] } });
  const container = dom.document.createElement("div"), root = createRoot(container);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={["/new?draft=gen-empty"]}><NewWorldScreen /></MemoryRouter>));
    // The founding chat's model is a chip in the composer's row, not a select above it (design
    // turn 190e). Nothing exists yet to remember a choice in, so the chip has no press for that.
    assert.equal(container.querySelector('select[aria-label="Writing model"]'), null);
    const chip = container.querySelector<HTMLButtonElement>(".fy-cx__bar button.fy-mchip__btn");
    assert.ok(chip, "the model chip is in the composer's tool row");
    await act(async () => chip.click());
    // The menu is drawn on the body, out of the composer's clip.
    const body = dom.document.body;
    assert.equal(body.querySelector('.fy-mchip__menu [data-model="ollama/no-tools"]')?.getAttribute("aria-disabled"), "true");
    assert.match(body.querySelector('.fy-mchip__menu [data-model="ollama/no-tools"]')?.getAttribute("aria-label") ?? "", /cannot use tools/, "the reason is the card's first line and the option's name");
    assert.equal(body.querySelector('.fy-mchip__menu [data-model="ollama/writing"]')?.hasAttribute("aria-disabled"), false, "unknown tool support stays selectable");
    assert.deepEqual([...body.querySelectorAll(".fy-mchip__menu .fy-mpick__foot button")].map(item => item.textContent), ["Manage models"], "nothing to remember the choice in");
    assert.doesNotMatch(container.textContent ?? "", /models? from /, "the catalogue is not counted while it is fine");
    assert.match(container.textContent ?? "", /What is this world/);
    assert.doesNotMatch(container.textContent ?? "", /Review world content|Review the world|Available voices/);
  } finally { await act(async () => root.unmount()); __setStateForTest(FIXTURE_STATE); }
});

it("restores only this device's refused founding message and keeps readiness for an approved predecessor", async () => {
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  Object.defineProperty(dom.HTMLElement.prototype, "innerText", { configurable: true, get() { return this.textContent; }, set(value) { this.textContent = value; } });
  Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
  const sent: string[] = [], genesisId = "gen-two-devices", at = "2026-10-03T10:00:00.000Z";
  __setStateForTest({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, health: { ...FIXTURE_STATE.app.health, harness: { status: "healthy" } } } });
  __setBridgeForTest({ send: (message: string) => sent.push(message) } as unknown as ArkeBridge);
  const container = dom.document.createElement("div"), root = createRoot(container);
  try {
    assert.equal(genesisChat(genesisId, "Keep my words."), true);
    const requestId = JSON.parse(sent[0]!).requestId as string;
    __applyEventForTest({ type: "genesis.status", at, genesisId, status: "running" });
    __applyEventForTest({ type: "genesis.chat-result", at, genesisId, requestId: "other-device", accepted: false, detail: "Busy" });
    assert.equal(__stateForTest().genesis[genesisId]?.rejectedChat, undefined);
    __applyEventForTest({ type: "genesis.chat-result", at, genesisId, requestId, accepted: false, detail: "Another turn is running." });
    await act(async () => root.render(<MemoryRouter initialEntries={[`/new?draft=${genesisId}`]}><NewWorldScreen /></MemoryRouter>));
    assert.equal(container.querySelector('[role="textbox"]')?.textContent, "Keep my words.");
    assert.equal(__stateForTest().genesis[genesisId]?.status, "running");
    assert.equal(__stateForTest().genesis[genesisId]?.rejectedChat, undefined, "the restoration is consumed once");
    const selected = GenesisBlueprintSchema.parse({ name: "Approved world", characters: [], locations: [], factions: [], threads: [], dropped: [] });
    const previous = { kind: "world" as const, value: { name: "Approved world" } };
    for (const status of ["pending", "rejected"] as const) {
      await act(async () => __applyEventForTest({ type: "genesis.review", at, genesisId,
        requestId: __stateForTest().genesis[genesisId]?.reviewRequestId,
        review: { selected, problems: [], cards: [{ key: "world", digest: "revision", title: "World", status, previous, content: { kind: "world", value: { name: "Proposed revision" } } }] } }));
      assert.ok(container.querySelector('[aria-label="World readiness review"]'), `${status} revisions retain the approved version's readiness`);
    }
  } finally { await act(async () => root.unmount()); __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); }
});

it("shows resumable drafts and does not duplicate messages replayed after a load", () => {
  __setStateForTest({ ...FIXTURE_STATE, app: { ...FIXTURE_STATE.app, health: { ...FIXTURE_STATE.app.health,
    harness: { ...FIXTURE_STATE.app.health.harness, status: "healthy" } } } });
  const at = "2026-09-25T10:00:00.000Z";
  const messageId = newId("msg");
  const snapshot: Extract<DomainEvent, { type: "genesis.loaded" }> = {
    type: "genesis.loaded", at, revision: 1, genesisId: "gen-one", conversationId: newId("cv"),
    blueprint: GenesisBlueprintSchema.parse({ name: "Harbour", characters: [], locations: [], factions: [], threads: [], dropped: [] }),
    turns: [{ id: messageId, role: "user", text: "Remember the closed gate.", at }],
    attachments: [], status: "completed",
  };
  __applyEventForTest(snapshot);
  __applyEventForTest({ ...snapshot, genesisId: "gen-two", conversationId: newId("cv"),
    turns: [], blueprint: { ...snapshot.blueprint, name: "The Mountain" } });
  __applyEventForTest({ type: "genesis.turn", at, genesisId: "gen-one", role: "user", text: "Remember the closed gate.", messageId });
  const html = renderToString(<MemoryRouter initialEntries={["/new?draft=gen-one"]}><NewWorldScreen /></MemoryRouter>);
  assert.ok(html.includes("Continue a draft"));
  assert.ok(html.includes("The Mountain"));
  function Transcript() { return <div>{useGenesis()["gen-one"]!.turns.map(turn => <p key={turn.id}>{turn.text}</p>)}</div>; }
  assert.equal(renderToString(<Transcript />).match(/Remember the closed gate/g)?.length, 1);
  __applyEventForTest({ type: "genesis.turn", at: "2026-09-25T10:01:00.000Z", genesisId: "gen-one", role: "gate", text: "A newer reply.", messageId: newId("msg") });
  __applyEventForTest(snapshot);
  assert.ok(renderToString(<Transcript />).includes("A newer reply."));
  __applyEventForTest({ type: "genesis.blueprint", at, genesisId: "gen-one", blueprint: { ...snapshot.blueprint, name: "Current world" }, revision: 3 });
  __applyEventForTest(snapshot);
  assert.equal(__stateForTest().genesis["gen-one"]?.blueprint?.name, "Current world");
  __applyEventForTest({ type: "genesis.discarded", at, genesisId: "gen-one" });
  __applyEventForTest({ ...snapshot, revision: 4 });
  assert.equal(__stateForTest().genesis["gen-one"], undefined);
});
