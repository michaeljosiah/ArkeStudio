import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { newId, type AgentApprovalCard, type ConversationActionCard } from "@arke-studio/contracts";
import { AgentApprovalWindow, cardShowing, type AgentApprovalBridge } from "../src/screens/agent-approval.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * The approval window (SPEC-067 R-26; design turn 290, frames 290a to 290c): the page a second
 * Electron window mounts in place of the app. The host says which cards wait; the card drawn is
 * the thread's own, and its Approve sends the command a press on the thread sends.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { innerWidth: 420, innerHeight: 600, getComputedStyle: () => ({ direction: "ltr" }) });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0), cancelAnimationFrame: clearTimeout });

const roots: Root[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); dom.document.body.innerHTML = ""; __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

const world = FIXTURE_STATE.world!, production = world.productions[0]!;
const CONVERSATION = newId("cv");
function waiting(title: string, client = "Claude Code", conversationSeq = 12): AgentApprovalCard {
  const card: ConversationActionCard = { actionId: newId("act"), conversationId: CONVERSATION, turnId: newId("turn"), worldId: world.meta.worldId, productionId: production.meta.id,
    actorId: "local-user", scope: "production", actionKind: "world-chat-scene-edit", authorityKind: "scene-store", cardFamily: "command",
    targets: [], payloadDigest: "a".repeat(64), baseObservations: [], dependencies: [], createdAt: "2026-12-01T12:00:00Z",
    authority: { kind: "scene-store", id: "sc_01" }, authorityRevision: 1, previewDigest: "b".repeat(64),
    shown: { title, consequence: "Changes the scene title and versions the scene.", affectedTargets: [], ripples: [], permissionReason: "authored-change",
      body: { family: "command", commands: [{ label: title }], expectedResult: "Renamed", undoAvailable: true } },
    status: "pending", preparedAt: "2026-12-01T12:00:00Z", availableDecisions: ["approve", "deny"] };
  return { client: { id: `id-${client}`, name: client }, conversationSeq, card };
}

async function setup() {
  const sent: Array<Record<string, unknown>> = [];
  __setBridgeForTest({ send: (json: string) => sent.push(JSON.parse(json)), connect() {} } as unknown as ArkeBridge);
  __setStateForTest(FIXTURE_STATE, { connection: "open" });
  const host = { listener: null as ((cards: AgentApprovalCard[], maxHeight: number) => void) | null, heights: [] as number[], later: 0, opened: [] as string[], unsubscribed: 0 };
  const bridge: AgentApprovalBridge = {
    onCards: listener => { host.listener = listener; return () => { host.unsubscribed += 1; }; },
    resize: height => host.heights.push(height), later: () => { host.later += 1; }, openInArke: cardId => host.opened.push(cardId),
  };
  const container = dom.document.createElement("div"); dom.document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<AgentApprovalWindow bridge={bridge} />));
  const send = (cards: AgentApprovalCard[], maxHeight = 1000) => act(async () => host.listener!(cards, maxHeight));
  const press = async (name: string) => {
    const button = [...container.querySelectorAll("button")].find(b => b.textContent === name || b.getAttribute("aria-label") === name);
    assert.ok(button, name);
    await act(async () => button.dispatchEvent(new dom.window.Event("click", { bubbles: true })));
  };
  const text = (selector: string) => container.querySelector(selector)?.textContent ?? null;
  return { sent, host, container, send, press, text };
}

it("keeps the card showing while it waits, and shows the one that took its place once it is decided", () => {
  const [a, b, c] = [waiting("A"), waiting("B"), waiting("C")];
  assert.equal(cardShowing([a!, b!, c!], { id: null, index: 0 }), 0, "oldest first");
  assert.equal(cardShowing([a!, b!, c!], { id: b!.card.actionId, index: 1 }), 1);
  assert.equal(cardShowing([b!, c!], { id: b!.card.actionId, index: 1 }), 0, "a card ahead of it was decided elsewhere: it is still the one showing");
  assert.equal(cardShowing([a!, c!], { id: b!.card.actionId, index: 1 }), 1, "decided: the next card takes its place");
  assert.equal(cardShowing([a!], { id: b!.card.actionId, index: 1 }), 0, "or the last one, when there is no next");
  assert.equal(cardShowing([], { id: b!.card.actionId, index: 1 }), 0);
});

it("draws nothing until it is sent a card, then the client, the card whole and the way to its thread", async () => {
  const h = await setup();
  assert.equal(h.container.innerHTML, "", "no card, no window to draw");
  const one = waiting("Rename the scene");
  await h.send([one]);
  const frame = h.container.querySelector(".fy-approval")!;
  assert.deepEqual([frame.getAttribute("role"), frame.getAttribute("aria-label")], ["dialog", "Claude Code is waiting in Arke Studio"]);
  assert.deepEqual([h.text(".fy-approval__client"), h.text(".ui-badge")], ["Claude Code", "Your agent"]);
  assert.equal(h.text(".fy-actioncard h3"), "Rename the scene");
  assert.equal(h.text(".fy-actioncard__consequence"), "Changes the scene title and versions the scene.");
  assert.deepEqual([...h.container.querySelectorAll(".fy-actioncard__actions button")].map(b => b.textContent), ["Approve", "Deny"]);
  assert.equal(h.container.querySelector(".fy-approval__turn"), null, "one card has no count");
  const open = h.container.querySelector(".fy-approval__foot button")!;
  assert.deepEqual([open.textContent, open.getAttribute("title")], ["Open in Arke", "Opens Claude Code’s thread in Arke Studio"]);
  assert.ok(h.host.heights.length >= 1, "it says how tall it came out, so the host can show it");
});

it("Approve sends the thread's own decision, at the position the host gave", async () => {
  const h = await setup();
  const one = waiting("Rename the scene", "Claude Code", 31);
  await h.send([one]);
  await h.press("Approve");
  const decided = h.sent.filter(message => message["kind"] === "conversation-action-decide");
  assert.equal(decided.length, 1);
  assert.deepEqual([decided[0]!["worldId"], decided[0]!["conversationId"], decided[0]!["actionId"], decided[0]!["decision"], decided[0]!["expectedConversationSeq"], decided[0]!["expectedStatus"]],
    [world.meta.worldId, CONVERSATION, one.card.actionId, "approve", 31, "pending"]);
  assert.equal(h.sent.some(message => message["kind"] === "world-chat-open"), false, "it never opens the conversation: that slot is the Studio window's");
});

it("counts several, turns between them, and does not jump to a card that arrives", async () => {
  const h = await setup();
  const [a, b, c] = [waiting("First"), waiting("Second", "Codex"), waiting("Third")];
  await h.send([a!, b!]);
  assert.deepEqual([h.text(".fy-approval__count"), h.text(".fy-actioncard h3")], ["1 of 2", "First"]);
  const turn = () => [...h.container.querySelectorAll(".fy-approval__turn button")].map(button => [button.getAttribute("aria-label"), button.hasAttribute("disabled")]);
  assert.deepEqual(turn(), [["Previous card", true], ["Next card", false]]);
  await h.press("Next card");
  assert.deepEqual([h.text(".fy-approval__count"), h.text(".fy-actioncard h3"), h.text(".fy-approval__client")], ["2 of 2", "Second", "Codex"], "the head names the client of the card showing");
  assert.deepEqual(turn(), [["Previous card", false], ["Next card", true]]);
  await h.send([a!, b!, c!]);
  assert.deepEqual([h.text(".fy-approval__count"), h.text(".fy-actioncard h3")], ["2 of 3", "Second"], "the count grows and the card stays");
  // The first is decided on its thread: the card showing is still the one showing.
  await h.send([b!, c!]);
  assert.deepEqual([h.text(".fy-approval__count"), h.text(".fy-actioncard h3")], ["1 of 2", "Second"]);
  // Then it is decided: the next takes its place, and with one left there is no count.
  await h.send([c!]);
  assert.deepEqual([h.text(".fy-approval__count"), h.text(".fy-actioncard h3")], [null, "Third"]);
  await h.send([]);
  assert.equal(h.container.innerHTML, "");
});

it("X is Decide later and Open in Arke names the card showing; neither decides", async () => {
  const h = await setup();
  const [a, b] = [waiting("First"), waiting("Second")];
  await h.send([a!, b!]);
  await h.press("Next card");
  await h.press("Open in Arke");
  assert.deepEqual(h.host.opened, [b!.card.actionId]);
  await h.press("Decide later");
  assert.equal(h.host.later, 1);
  assert.equal(h.sent.filter(message => message["kind"] === "conversation-action-decide").length, 0);
});

it("is held to the height the host allows", async () => {
  const h = await setup();
  await h.send([waiting("First")], 640);
  assert.match(h.container.querySelector(".fy-approval__fit")!.getAttribute("style") ?? "", /max-height:\s*638px/, "the host's height, less the frame's two edges");
});
