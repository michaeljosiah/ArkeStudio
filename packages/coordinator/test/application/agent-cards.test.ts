import assert from "node:assert/strict";
import { it } from "node:test";
import { AGENT_DECISION_SCHEMA_VERSION, newId, type ConversationActionCard, type ConversationId, type TurnId } from "@arke-studio/contracts";
import { AgentCards, AGENT_CARD_TOOLS, decidedOnlyInArke, type AgentThreadRef } from "../../src/application/agent-cards.js";
import { ConversationActionService } from "../../src/application/conversation-actions.js";
import type { ConversationActionAuthorityAdapter } from "../../src/arke-actions/lifecycle.js";
import { WorldStore } from "../../src/world/store.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const AT = "2026-11-30T12:00:00.000Z";
const CLIENT = { id: "11111111-1111-4111-8111-111111111111", name: "Claude Code" };

/**
 * A card behind a supplied authority, as production-actions.test.ts makes one: the lifecycle,
 * the decision path and the thread are the real ones. World Chat's own preparation is replaced by
 * the one step it ends in, `createIntent`, since what it checks is tested where it lives.
 */
async function fixture() {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  let executed = 0, preparations = 0, failAt = 0;
  let hold: Promise<void> | null = null;
  const adapter: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-world-metadata",
    prepare: async () => { if (++preparations === failAt) throw new Error("quote failed"); return {
      authority: { kind: "world-store", id: store.worldId }, authorityRevision: 1,
      shown: { title: "Rename", consequence: "Change the name", affectedTargets: [{ kind: "world", id: store.worldId }],
        ripples: [], permissionReason: "authored-change", body: { family: "authored-diff",
          fields: [{ label: "Name", before: "Old", after: "New" }], conflicts: [], openChoices: [] } },
    }; },
    validate: async () => ({ ok: true }),
    execute: async () => { executed++; if (hold) await hold; return { status: "completed", receipt: { kind: "world-version", id: store.worldId, summary: "Renamed" } }; },
  };
  const service = new ConversationActionService(store, { gate: null, actions: {}, supplied: [adapter], now: () => AT, isWorldOpen: () => true });
  const thread = await new WorldChatService(store.dir).create({ title: CLIENT.name, at: AT, agent: { clientId: CLIENT.id, name: CLIENT.name, kind: "claude-code" } });
  const changed: ConversationId[] = [];
  let clock = Date.parse(AT);
  const cards = new AgentCards({
    prepareActions: async (_store, turn) => turn.actions.map(() => {
      const payload = { kind: "world-chat-world-metadata", worldId: store.worldId, action: { kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] } };
      return { payload, intent: service.lifecycle.createIntent({ conversationId: turn.conversationId, turnId: turn.turnId as TurnId, worldId: store.worldId,
        actionKind: adapter.actionKind, targets: [{ kind: "world", id: store.worldId }], payload,
        baseObservations: [{ requirement: "world-metadata", target: store.worldId, revisionOrDigest: "v1", complete: true },
          { requirement: "art-direction", target: "art-direction", revisionOrDigest: "v1", complete: true }], createdAt: AT }) } as never;
    }),
    lifecycle: () => service.lifecycle,
    decide: (_store, decision) => service.decide(decision),
    cardChanged: async (_store, id) => { changed.push(id); },
    now: () => clock,
  });
  const ref: AgentThreadRef = { store, conversationId: thread.id, client: CLIENT, receipts: [] };
  const prepare = async () => {
    const answer = await cards.prepare(ref, { actions: [{ kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] }] }) as { cards: Array<{ cardId: string; state: string; decidedIn: string; question: { title: string } }> };
    return answer.cards[0]!;
  };
  return { store, service, thread, cards, ref, prepare, changed, executed: () => executed, tick: (ms: number) => { clock += ms; },
    holdExecution: (until: Promise<void>) => { hold = until; }, failPreparation: (nth: number) => { failAt = preparations + nth; } };
}
const decide = (h: Awaited<ReturnType<typeof fixture>>, cardId: string, decision: "approve" | "deny", ms = 1_500) =>
  h.cards.decide(h.ref, { cardId, decision, surface: "client-form", shownAt: AT, answeredAt: new Date(Date.parse(AT) + ms).toISOString() });

it("offers three card tools, none marked destructive, none that decides", () => {
  assert.deepEqual(AGENT_CARD_TOOLS.map(tool => tool.name), ["prepare_action", "get_action", "wait_for_action"]);
  for (const tool of AGENT_CARD_TOOLS) assert.equal("annotations" in tool, false, `${tool.name} carries no destructiveHint: Codex refuses those under never`);
});

it("prepares a pending card on the agent's thread, asked in the coordinator's own words", async () => {
  const h = await fixture();
  const card = await prepare();
  assert.equal(card.state, "pending");
  assert.equal(card.question.title, "Rename", "the projection, never model text (R-18)");
  assert.equal(card.decidedIn, "client-or-arke");
  assert.equal(h.executed(), 0, "preparing is not permission");
  const loaded = await new WorldChatService(h.store.dir).load(h.thread.id);
  assert.equal(loaded?.actions.length, 1);
  assert.deepEqual(h.changed, [h.thread.id]);
  async function prepare() { return h.prepare(); }
});

it("a submitted Approve in the client approves, and says where and how fast (R-16, R-20)", async () => {
  const h = await fixture();
  const card = await h.prepare();
  const answer = await decide(h, card.cardId, "approve");
  assert.equal(answer.status, 200);
  const body = answer.body as { state: string; decision: { outcome: string; where: string; by: string; answeredInMs: number; fast?: boolean } };
  assert.equal(body.decision.outcome, "approved");
  assert.equal(body.decision.where, "client-form");
  assert.equal(body.decision.by, "Claude Code");
  assert.equal(body.decision.answeredInMs, 1_500);
  assert.equal(body.decision.fast, undefined);
  assert.equal(h.executed(), 1);
  assert.ok(h.store.schemaVersion >= AGENT_DECISION_SCHEMA_VERSION);
  const again = await decide(h, card.cardId, "deny");
  assert.equal(again.status, 409, "first answer wins (R-17)");
  assert.equal((again.body as { refused: string }).refused, "decided");
});

it("an answer faster than a person reads a card is recorded, and flagged (R-28)", async () => {
  const h = await fixture();
  const card = await h.prepare();
  const body = (await decide(h, card.cardId, "approve", 120)).body as { decision: { fast?: boolean; answeredInMs: number } };
  assert.equal(body.decision.fast, true);
  assert.equal(body.decision.answeredInMs, 120);
  const loaded = await new WorldChatService(h.store.dir).load(h.thread.id);
  assert.equal(loaded?.agentDecisions?.[0]?.fast, true, "the thread keeps the flag where the owner sees it");
});

it("a Deny denies; a card decided in Arke reads as decided in Arke", async () => {
  const h = await fixture();
  const denied = await h.prepare();
  assert.equal(((await decide(h, denied.cardId, "deny")).body as { decision: { outcome: string } }).decision.outcome, "denied");
  const second = await h.prepare();
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  await h.service.decide({ kind: "conversation-action-decide", worldId: h.store.worldId, conversationId: h.thread.id, actionId: second.cardId as never,
    requestId: "01JZZZZZZZZZZZZZZZZZZZZZZZ" as never, decision: "approve", expectedConversationSeq: loaded.seq, expectedStatus: "pending" });
  const read = await h.cards.get(h.ref, second.cardId) as { decision: { where: string; by: string } };
  assert.deepEqual([read.decision.where, read.decision.by], ["arke", "the person, in Arke"]);
});

it("wait_for_action returns once Arke decides, and a pending card is never called approved", async () => {
  const h = await fixture();
  const card = await h.prepare();
  const pending = await h.cards.get(h.ref, card.cardId) as { state: string; decision?: unknown };
  assert.equal(pending.state, "pending");
  assert.equal(pending.decision, undefined);
  const waiting = h.cards.wait(h.ref, card.cardId) as Promise<{ decision?: { outcome: string } }>;
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  await h.service.decide({ kind: "conversation-action-decide", worldId: h.store.worldId, conversationId: h.thread.id, actionId: card.cardId as never,
    requestId: "01JZZZZZZZZZZZZZZZZZZZZZZY" as never, decision: "deny", expectedConversationSeq: loaded.seq, expectedStatus: "pending" });
  assert.equal((await waiting).decision?.outcome, "denied");
});

it("knows only its own thread's cards", async () => {
  const h = await fixture();
  await assert.rejects(h.cards.get(h.ref, "act_nothing"), /No card by that id on your thread/);
  const other = await new WorldChatService(h.store.dir).create({ title: "Codex", at: AT, agent: { clientId: "22222222-2222-4222-8222-222222222222", name: "Codex", kind: "codex" } });
  const card = await h.prepare();
  await assert.rejects(h.cards.get({ ...h.ref, conversationId: other.id }, card.cardId), /No card by that id/);
});

it("choosers, voice cloning and anything that costs are decided only in Arke (R-24, R-29 at zero)", () => {
  const card = (actionKind: string, body: Record<string, unknown>) => ({ actionKind, shown: { body } }) as unknown as ConversationActionCard;
  assert.match(decidedOnlyInArke(card("world-chat-voice-clone", { family: "authored-diff" })) ?? "", /Arke Studio/);
  assert.match(decidedOnlyInArke(card("world-chat-artifact-import", { family: "authored-diff" })) ?? "", /Arke Studio/);
  assert.match(decidedOnlyInArke(card("world-chat-bench-generation", { cost: "$0.80", estimatedMicroUsd: 800_000 })) ?? "", /spends money/);
  assert.match(decidedOnlyInArke(card("world-chat-bench-generation", { cost: "about $1" })) ?? "", /spends money/, "no estimate is not free");
  assert.match(decidedOnlyInArke(card("world-chat-bench-generation", { cost: "$0.10", estimatedMicroUsd: 100_000, enforceableCapMicroUsd: 2_000_000 })) ?? "", /spends money/);
  assert.equal(decidedOnlyInArke(card("world-chat-bench-generation", { cost: "free", estimatedMicroUsd: 0 })), null, "a local or included-plan card is the client's to decide");
  assert.equal(decidedOnlyInArke(card("world-chat-world-metadata", { family: "authored-diff" })), null);
});

// Codex on PR 3395: Arke's decide runs the approved work before it returns, and where the card was
// decided used to be written only after that.
it("says the card was decided in the client while its approved work is still running", async () => {
  const h = await fixture();
  const card = await h.prepare();
  let finish!: () => void;
  h.holdExecution(new Promise<void>(resolve => { finish = resolve; }));
  const deciding = decide(h, card.cardId, "approve");
  let seen: { state: string; decision?: { where: string } } | undefined;
  for (let i = 0; i < 100 && seen?.decision === undefined; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    seen = await h.cards.get(h.ref, card.cardId) as typeof seen;
  }
  try { assert.equal(seen?.decision?.where, "client-form", "never read as decided in Arke in the meantime"); }
  finally { finish(); }
  assert.equal((await deciding).status, 200);
});

it("an answer whose decision did not stand names nothing", async () => {
  const h = await fixture();
  const card = await h.prepare();
  const { WorldChatStore, conversationDir } = await import("../../src/world-chat/store.js");
  await new WorldChatStore(conversationDir(h.store.dir, h.thread.id)).append({ type: "agent.decision", client: CLIENT, actionId: card.cardId as never,
    requestId: "01JZZZZZZZZZZZZZZZZZZZZZZX", decision: "approve", surface: "client-form", shownAt: AT, answeredAt: AT, answeredInMs: 0, fast: true });
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  assert.equal(loaded.agentDecisions, undefined, "a report with no decision behind it is not provenance");
  await h.service.decide({ kind: "conversation-action-decide", worldId: h.store.worldId, conversationId: h.thread.id, actionId: card.cardId as never,
    requestId: "01JZZZZZZZZZZZZZZZZZZZZZZW" as never, decision: "approve", expectedConversationSeq: loaded.seq, expectedStatus: "pending" });
  assert.equal(((await h.cards.get(h.ref, card.cardId)) as { decision: { where: string } }).decision.where, "arke");
});

it("hands back the cards already prepared when a later one fails", async () => {
  const h = await fixture();
  h.failPreparation(2);
  const two = { kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] };
  const answer = await h.cards.prepare(h.ref, { actions: [two, two, two] }) as { cards: Array<{ cardId: string; state: string }>; failed?: { action: number; notPrepared: number } };
  assert.equal(answer.cards.length, 1);
  assert.equal(answer.cards[0]!.state, "pending");
  assert.deepEqual([answer.failed?.action, answer.failed?.notPrepared], [1, 2]);
  assert.deepEqual(h.changed, [h.thread.id], "the thread is refreshed for the card that landed");
  h.failPreparation(1);
  await assert.rejects(h.cards.prepare(h.ref, { actions: [two] }), "nothing prepared is an error, not an empty success");
});
