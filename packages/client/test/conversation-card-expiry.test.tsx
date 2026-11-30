import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import { newId, type ConversationActionCard } from "@arke-studio/contracts";
import { ConversationPermissionCard } from "../src/components/conversation.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * Fifteen production cards whose quotes expired at 04:37 still said "Needs your decision" at
 * 15:01, each with an Approve that could only fail (issue 3387). A pending generation card whose
 * quote has expired says so, and offers Deny alone.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { innerWidth: 1200, innerHeight: 900, getComputedStyle: () => ({ direction: "ltr" }) });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0), cancelAnimationFrame: clearTimeout });

const roots: Root[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); dom.document.body.innerHTML = ""; __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

const world = FIXTURE_STATE.world!, production = world.productions[0]!;
function card(quoteExpiresAt: string): ConversationActionCard {
  return { actionId: newId("act"), conversationId: newId("cv"), turnId: newId("turn"), worldId: world.meta.worldId,
    productionId: production.meta.id, actorId: "local-user", scope: "production", actionKind: "world-chat-production-take-generation",
    authorityKind: "job-queue", cardFamily: "generation", targets: [], payloadDigest: "a".repeat(64), baseObservations: [], dependencies: [],
    createdAt: "2026-11-30T04:27:21Z", authority: { kind: "job-queue", id: "quote" }, authorityRevision: 1, previewDigest: "b".repeat(64),
    shown: { title: "Generate production takes", consequence: "Candidates", affectedTargets: [], ripples: [], permissionReason: "spend-and-compute",
      body: { family: "generation", medium: "video", purpose: "Board", prompt: "The scene", references: [], provider: "higgsfield", model: "wan3_0",
        quantity: 1, output: "Candidates", cost: "$1.58", quoteDigest: `sha256:${"c".repeat(64)}`, quoteExpiresAt } },
    status: "pending", preparedAt: "2026-11-30T04:27:21Z", availableDecisions: ["approve", "deny"] };
}

async function render(action: ConversationActionCard) {
  __setBridgeForTest({ send() {}, connect() {} } as unknown as ArkeBridge);
  __setStateForTest(FIXTURE_STATE, { connection: "open" });
  const container = dom.document.createElement("div"); dom.document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<MemoryRouter><ConversationPermissionCard action={action} conversationSeq={4} /></MemoryRouter>));
  return container;
}
const buttons = (container: HTMLElement) => [...container.querySelectorAll("button")].map(b => b.textContent);
const status = (container: HTMLElement) => container.querySelector(".fy-actioncard__status")?.textContent;

it("says an expired card has expired and offers Deny alone", async () => {
  const container = await render(card(new Date(Date.now() - 60_000).toISOString()));
  assert.equal(status(container), "Expired");
  assert.ok(!buttons(container).includes("Approve"), "no Approve");
  assert.ok(buttons(container).includes("Deny"), "Deny clears it");
  assert.match(container.textContent ?? "", /Ask Arke for a fresh card\./);
  assert.match(container.querySelector(".fy-actioncard")?.getAttribute("aria-label") ?? "", /, Expired$/);
});

it("turns from a decision to Expired at the moment its quote expires", async () => {
  const container = await render(card(new Date(Date.now() + 150).toISOString()));
  assert.equal(status(container), "Needs your decision");
  assert.ok(buttons(container).includes("Approve"));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
  assert.equal(status(container), "Expired");
  assert.ok(!buttons(container).includes("Approve"));
});
