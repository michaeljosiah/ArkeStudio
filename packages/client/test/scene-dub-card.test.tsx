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
 * Arke's Dub scene card (design turn 294c): what goes, line by line, and what it costs, with the
 * prompt made from the cues one press away.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { innerWidth: 1200, innerHeight: 900, getComputedStyle: () => ({ direction: "ltr" }) });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0), cancelAnimationFrame: clearTimeout });

const roots: Root[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await act(async () => root.unmount()); dom.document.body.innerHTML = ""; __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE); });

const world = FIXTURE_STATE.world!, production = world.productions[0]!;
const PROMPT = "Re-perform the lines in time with the picture.\n0.6 Ade: \"Nobody has called me that since.\"\nNothing else: no music.";
function card(): ConversationActionCard {
  return { actionId: newId("act"), conversationId: newId("cv"), turnId: newId("turn"), worldId: world.meta.worldId,
    productionId: production.meta.id, actorId: "local-user", scope: "production", actionKind: "world-chat-production-audio-generation",
    authorityKind: "job-queue", cardFamily: "generation", targets: [], payloadDigest: "a".repeat(64), baseObservations: [], dependencies: [],
    createdAt: "2026-12-18T04:27:21Z", authority: { kind: "job-queue", id: "quote" }, authorityRevision: 1, previewDigest: "b".repeat(64),
    shown: { title: "Dub scene 4", consequence: "The scene's sound", affectedTargets: [], ripples: [], permissionReason: "spend-and-compute",
      body: { family: "generation", medium: "audio", purpose: "Dub scene 4", prompt: PROMPT, references: [], provider: "fal", model: "seed-audio-1.5-dub",
        quantity: 1, output: "The scene's sound", cost: "$0.25 estimated", estimatedMicroUsd: 250_000,
        options: [{ label: "Production", value: production.meta.id }, { label: "Picture", value: "The cut · 24.5 s" }, { label: "Voices", value: "Ade · Ife" },
          { label: "Cues", value: "5 lines · 3 effects · room" }, { label: "Music", value: "None" }],
        quoteDigest: `sha256:${"c".repeat(64)}`, quoteExpiresAt: new Date(Date.now() + 600_000).toISOString() } },
    status: "pending", preparedAt: "2026-12-18T04:27:21Z", availableDecisions: ["approve", "deny"] } as unknown as ConversationActionCard;
}

it("says what goes and what it costs, line by line, with the prompt one press away", async () => {
  __setBridgeForTest({ send() {}, connect() {} } as unknown as ArkeBridge);
  __setStateForTest(FIXTURE_STATE, { connection: "open" });
  const container = dom.document.createElement("div"); dom.document.body.append(container);
  const root = createRoot(container); roots.push(root);
  await act(async () => root.render(<MemoryRouter><ConversationPermissionCard action={card()} conversationSeq={4} /></MemoryRouter>));
  const lines = [...container.querySelectorAll(".fy-actioncard__body > .fy-actioncard__line")].map(line => [line.querySelector("strong")?.textContent, line.querySelector("span")?.textContent]);
  assert.deepEqual(lines, [["Picture", "The cut · 24.5 s"], ["Voices", "Ade · Ife"], ["Cues", "5 lines · 3 effects · room"], ["Music", "None"], ["Cost", "$0.25"]]);
  const prompt = [...container.querySelectorAll("details")].find(details => details.querySelector("summary")?.textContent === "Prompt");
  assert.ok(prompt, "the prompt is one press away");
  assert.equal(prompt!.hasAttribute("open"), false);
  assert.equal(prompt!.querySelector(".fy-generation-card__prompt")?.textContent, PROMPT);
});
