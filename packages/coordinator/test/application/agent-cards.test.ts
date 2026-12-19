import assert from "node:assert/strict";
import { it } from "node:test";
import {
  AGENT_DECISION_SCHEMA_VERSION, AGENT_EVERY_CARD_SCHEMA_VERSION, AGENT_GRANT_MS, AGENT_GRANT_SCHEMA_VERSION, AGENT_STANDING_MS, REMOTE_AGENT_ACTION_ACCESS, agentFreeGenerationEligible, agentGrantEligible,
  agentSettingGrantKind, agentStandingGrantKind, newId, ulid,
  type AgentGrantScope, type ConversationActionCard, type ConversationActionShownProjection, type ConversationId, type TurnId,
} from "@arke-studio/contracts";
import { AgentAttentionBodySchema, AgentCards, AgentDecideBodySchema, AGENT_CARD_TOOLS, decidedOnlyInArke, grantCovers, grantEligible, type AgentThreadRef } from "../../src/application/agent-cards.js";
import { AGENT_FILE_KINDS } from "../../src/application/agent-file-cards.js";
import { AGENT_SETUP_INSTALL_KIND } from "../../src/application/agent-setup-card.js";
import { AGENT_STANDING_APPROVAL_KIND, agentStandingAdapter, type AgentStandingDeps } from "../../src/application/agent-standing-card.js";
import { ConversationActionService } from "../../src/application/conversation-actions.js";
import type { ConversationActionAuthorityAdapter } from "../../src/arke-actions/lifecycle.js";
import { WorldStore } from "../../src/world/store.js";
import { projectWorkspace } from "../../src/world-chat/project.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { conversationDir, WorldChatStore } from "../../src/world-chat/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

const AT = "2026-11-30T12:00:00.000Z";
const CLIENT = { id: "11111111-1111-4111-8111-111111111111", name: "Claude Code" };

/**
 * A card behind a supplied authority, as production-actions.test.ts makes one: the lifecycle,
 * the decision path and the thread are the real ones. World Chat's own preparation is replaced by
 * the one step it ends in, `createIntent`, since what it checks is tested where it lives.
 */
/**
 * The kinds a test card can be. World metadata is the one the first tests were written on; a Bible
 * edit and a world rename are two more that a grant takes, which is what "Approve all like this"
 * needs two of. A sheet is one a grant takes though Arke's group rule does not (issue 3668), a
 * sheet retired is one no grant takes, because it removes, and a Bench take is generation, free
 * or paid by the fixture's price.
 */
type Shown = (price: number) => Pick<ConversationActionShownProjection, "permissionReason" | "body">;
const AUTHORED: Shown = () => ({ permissionReason: "authored-change", body: { family: "authored-diff", fields: [{ label: "Name", before: "Old", after: "New" }], conflicts: [], openChoices: [] } });
const KINDS: Record<string, { authority: string; reads: readonly string[]; payload: (worldId: string) => Record<string, unknown>; shown?: Shown }> = {
  "world-chat-world-metadata": { authority: "world-store", reads: ["world-metadata", "art-direction"],
    payload: (worldId: string) => ({ kind: "world-chat-world-metadata", worldId, action: { kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] } }) },
  "world-chat-bible-edit": { authority: "bible", reads: ["bible"],
    payload: (worldId: string) => ({ kind: "world-chat-bible-edit", worldId, baseVersion: 1, edits: [{ op: "set-section", heading: "Tone", text: "Dry." }] }) },
  "rename-world": { authority: "world-store", reads: ["world-metadata"], payload: (worldId: string) => ({ kind: "rename-world", worldId, name: "New" }) },
  "world-chat-sheet": { authority: "proposal-manager", reads: ["sheets", "canon"],
    payload: (worldId: string) => ({ kind: "world-chat-sheet", worldId, action: { kind: "sheet", checkReceiptIds: [newId("check")],
      change: { operation: "create", sheetType: "character", name: "Maren Kest", sections: [{ heading: "Essence", body: "Steady." }] } } }) },
  "world-chat-sheet-retire": { authority: "world-store", reads: ["sheets", "canon"],
    payload: (worldId: string) => ({ kind: "world-chat-sheet-retire", worldId, action: { kind: "sheet-retire", sheetType: "character", sheetId: "maren-kest", checkReceiptIds: [newId("check")] } }),
    shown: () => ({ permissionReason: "destructive-change", body: { family: "destructive", removed: ["Maren Kest"], retained: [], dependentChanges: [], blockers: [], undoAvailable: true } }) },
  "world-chat-bench-generation": { authority: "bench", reads: ["jobs", "generation-routes"],
    payload: (worldId: string) => ({ kind: "world-chat-bench-generation", worldId, action: { kind: "bench-generation", checkReceiptIds: [newId("check")],
      composer: { mode: "video", provider: "comfyui", model: "comfyui-h3-reference-video", params: { kind: "video", durationSec: 5 }, brief: "A cell crosses the vessel." } } }),
    shown: price => ({ permissionReason: "spend-and-compute", body: { family: "generation", medium: "video", purpose: "A Bench take", prompt: "A cell crosses the vessel.", references: [],
      provider: "comfyui", model: "comfyui-h3-reference-video", quantity: 1, output: "One clip", cost: price ? "$0.80" : "No provider charge", estimatedMicroUsd: price } }) },
  // A take import names a filed clip: host work, decided only in Arke, and refused to a client's answer.
  "world-chat-production-take-import": { authority: "host", reads: ["scenes", "takes"],
    payload: (worldId: string) => ({ kind: "world-chat-production-take-import", worldId, action: { kind: "production-take-import", productionId: "saltlight", sceneId: "sc_01",
      shotId: "sh_001", media: "clip", artifactId: "ar_01JA0000000000000000000001", checkReceiptIds: [newId("check")] } }),
    shown: () => ({ permissionReason: "host-file-access", body: { family: "host-action", action: "Import a take for shot 1", effect: "Files the clip as a take of shot 1." } }) },
};
type Kind = "world-chat-world-metadata" | "world-chat-bible-edit" | "rename-world" | "world-chat-sheet" | "world-chat-sheet-retire" | "world-chat-bench-generation" | "world-chat-production-take-import";
interface Prepared { cardId: string; state: string; decidedIn: string; grantable?: boolean; question: { title: string };
  decision?: { outcome: string; where: string; by: string; grantId?: string; answeredInMs?: number; fast?: boolean } }

async function fixture(options: { openGrants?: number } = {}) {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  let executed = 0, preparations = 0, failAt = 0, refusals = 0, refusal = "stale";
  let hold: Promise<void> | null = null;
  let kind: Kind = "world-chat-world-metadata";
  /** What the next generation card is quoted at, in micro-dollars: nothing, as a model on this PC is. */
  let price = 0;
  const adapters = (Object.keys(KINDS) as Kind[]).map((actionKind): ConversationActionAuthorityAdapter => ({
    actionKind,
    prepare: async () => { if (++preparations === failAt) throw new Error("quote failed"); return {
      authority: { kind: KINDS[actionKind]!.authority, id: store.worldId }, authorityRevision: 1,
      shown: { title: "Rename", consequence: "Change the name", affectedTargets: [{ kind: "world", id: store.worldId }],
        ripples: [], ...(KINDS[actionKind]!.shown ?? AUTHORED)(price) },
    } as never; },
    validate: async () => ({ ok: true }),
    execute: async () => { executed++; if (hold) await hold; return { status: "completed", receipt: { kind: "world-version", id: store.worldId, summary: "Renamed" } }; },
  }));
  // A standing approval's card has the card owner for its authority, which is made below: asked of it late.
  const owner = { cards: null as AgentCards | null };
  const late = <K extends keyof AgentStandingDeps>(name: K) => ((...args: Parameters<AgentStandingDeps[K]>) =>
    (owner.cards!.standingDeps(store)[name] as (...all: unknown[]) => unknown)(...args)) as AgentStandingDeps[K];
  const standing = agentStandingAdapter({ asked: late("asked"), request: late("request"), live: late("live"), start: late("start"), forget: late("forget") });
  const service = new ConversationActionService(store, { gate: null, actions: {}, supplied: [...adapters, standing], now: () => AT, isWorldOpen: () => true });
  const thread = await new WorldChatService(store.dir).create({ title: CLIENT.name, at: AT, agent: { clientId: CLIENT.id, name: CLIENT.name, kind: "claude-code" } });
  const changed: ConversationId[] = [];
  let clock = Date.parse(AT);
  /** The person's "Approve without asking" for CLIENT (R-25b), as desktop main keeps it with the pairing. */
  let approving = false;
  const make = () => new AgentCards({
    prepareActions: async (_store, turn) => turn.actions.map(() => {
      const payload = KINDS[kind]!.payload(store.worldId);
      return { payload, intent: service.lifecycle.createIntent({ conversationId: turn.conversationId, turnId: turn.turnId as TurnId, worldId: store.worldId,
        ...(kind === "world-chat-production-take-import" ? { productionId: "saltlight" } : {}),
        actionKind: kind, targets: [{ kind: "world", id: store.worldId }], payload,
        baseObservations: KINDS[kind]!.reads.map(requirement => ({ requirement, target: requirement === "world-metadata" ? store.worldId : requirement, revisionOrDigest: "v1", complete: true })) as never,
        createdAt: AT }) } as never;
    }),
    lifecycle: () => service.lifecycle,
    decide: async (_store, decision) => refusals-- > 0
      ? { disposition: "refused", reason: refusal, detail: "That card could not be decided.", conversationId: decision.conversationId, actionId: decision.actionId, requestId: decision.requestId, deduplicated: false } as never
      : service.decide(decision),
    cardChanged: async (_store, id) => { changed.push(id); },
    ...(options.openGrants !== undefined ? { openGrants: options.openGrants } : {}),
    approvesWithoutAsking: clientId => approving && clientId === CLIENT.id,
    now: () => clock,
  });
  let cards = make();
  owner.cards = cards;
  const ref: AgentThreadRef = { store, conversationId: thread.id, client: CLIENT, receipts: [] };
  const action = { kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] };
  const prepare = async (as: AgentThreadRef = ref) => ((await cards.prepare(as, { actions: [action] })) as { cards: Prepared[] }).cards[0]!;
  const events = async (id: ConversationId = thread.id) => (await new WorldChatStore(conversationDir(store.dir, id)).read()).events;
  return { store, service, thread, get cards() { return cards; }, ref, prepare, changed, events, executed: () => executed, tick: (ms: number) => { clock += ms; },
    /** The person turns "Approve without asking" on or off in Settings › Your agents (R-25b). */
    setting: (on: boolean) => { approving = on; },
    /** The Studio restarts: the card owner's memory is gone, and what desktop main keeps with the pairing is not. */
    restart: () => { cards = make(); owner.cards = cards; },
    /** The kind the next prepared cards are. */
    use: (next: Kind) => { kind = next; },
    /** What the next generation card is quoted at. */
    quote: (microUsd: number) => { price = microUsd; },
    /** The person's Approve or Deny in Arke: its own decision path, with no client in it. */
    inArke: async (cardId: string, decision: "approve" | "deny" = "approve") => service.decide({ kind: "conversation-action-decide", worldId: store.worldId,
      conversationId: thread.id, actionId: cardId as never, requestId: ulid() as never, decision,
      expectedConversationSeq: (await new WorldChatService(store.dir).load(thread.id))!.seq, expectedStatus: "pending" }),
    /** Arke's decide refuses the next decision, after its provenance was written. */
    refuseNextDecision: (reason: "stale" | "sequence-mismatch" = "stale") => { refusals = 1; refusal = reason; },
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

// SPEC-067 R-26: what the Studio needs to call the person over for a card. Who is told, and how
// often, is agent-reads.test.ts.
it("says whether a card still waits, with the title the coordinator wrote, and changes nothing", async () => {
  const h = await fixture();
  const card = await h.prepare();
  const before = (await h.events()).length;
  assert.deepEqual(await h.cards.waiting(h.ref, card.cardId), { pending: true, state: "pending", title: "Rename" });
  assert.equal((await h.events()).length, before, "asking writes nothing to the thread");
  await decide(h, card.cardId, "deny");
  const after = await h.cards.waiting(h.ref, card.cardId);
  assert.deepEqual([after.pending, after.title], [false, "Rename"], "a card decided since has nobody left to call over");
  const other = await new WorldChatService(h.store.dir).create({ title: "Codex", at: AT, agent: { clientId: "22222222-2222-4222-8222-222222222222", name: "Codex", kind: "codex" } });
  await assert.rejects(h.cards.waiting({ ...h.ref, conversationId: other.id }, card.cardId), /No card by that id/);
  // The route's body: a card and one of the bridge's three reasons. Arke-only is the coordinator's own to know.
  for (const reason of ["client-cannot-ask", "not-shown", "no-answer"]) assert.equal(AgentAttentionBodySchema.safeParse({ cardId: card.cardId, reason }).success, true, reason);
  assert.equal(AgentAttentionBodySchema.safeParse({ cardId: card.cardId, reason: "arke-only" }).success, false);
  assert.equal(AgentAttentionBodySchema.safeParse({ cardId: card.cardId, reason: "no-answer", decision: "approve" }).success, false, "it carries no decision");
});

// R-26 and design turn 290: what the approval window draws. Which cards it is asked for is agent-reads.test.ts.
it("hands the approval window a thread's waiting cards with the position a decision there names", async () => {
  const h = await fixture();
  const first = await h.prepare(), second = await h.prepare();
  const before = (await h.events()).length;
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  const view = await h.cards.studio(h.store, h.thread.id, [second.cardId, first.cardId, "act_nothing"]);
  assert.deepEqual([view.seq, view.cards.map(card => card.actionId)], [loaded.seq, [first.cardId, second.cardId]], "in the thread's order, and only the cards asked for");
  assert.deepEqual(view.cards[0], loaded.actions[0], "the card as the thread holds it");
  assert.equal((await h.events()).length, before, "reading writes nothing");

  // The window decides as the thread does, with the seq it was handed; then that card is no longer its to show.
  await h.service.decide({ kind: "conversation-action-decide", worldId: h.store.worldId, conversationId: h.thread.id, actionId: first.cardId as never,
    requestId: "01JZZZZZZZZZZZZZZZZZZZZZZX" as never, decision: "approve", expectedConversationSeq: view.seq, expectedStatus: "pending" });
  assert.deepEqual((await h.cards.studio(h.store, h.thread.id, [first.cardId, second.cardId])).cards.map(card => card.actionId), [second.cardId]);
  assert.deepEqual(((await h.cards.get(h.ref, first.cardId)) as { decision: { where: string } }).decision.where, "arke", "a decision in the window is a decision in Arke");
  assert.deepEqual((await h.cards.studio(h.store, "conv_none" as ConversationId, [second.cardId])).cards, [], "a thread deleted since holds nothing");
});

it("draws a waiting card for the window as its own thread would", async () => {
  const h = await fixture();
  const card = await h.prepare();
  const projecting = new AgentCards({ prepareActions: async () => [], lifecycle: () => h.service.lifecycle, decide: async () => { throw new Error("unused"); },
    project: async (_store, cards) => cards.map(one => ({ ...one, statusDetail: "as the thread draws it" })) });
  assert.deepEqual((await projecting.studio(h.store, h.thread.id, [card.cardId])).cards.map(one => one.statusDetail), ["as the thread draws it"]);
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

it("refuses a malformed action by its place and its field, never by the message alone (issue 3666)", async () => {
  const h = await fixture();
  const good = { kind: "world-metadata", changes: { name: "New" }, checkReceiptIds: [newId("check")] };
  const sheet = (role: unknown) => ({ kind: "sheet", change: { operation: "create", sheetType: "character", name: "Maren Kest", role,
    sections: [{ heading: "Essence", body: "Steady." }] }, checkReceiptIds: [newId("check")] });
  // The fourth of four, and the field that ran over: what the agent had to bisect to find.
  await assert.rejects(h.cards.prepare(h.ref, { actions: [good, good, good, sheet("x".repeat(29))] }),
    /match their kinds\. Read describe_action for the fields\. actions\[3\]\.change\.role: String must contain at most 28 character/);
  // A wrong type is named the same way, and never as the setup branch's complaint about `kind`.
  await assert.rejects(h.cards.prepare(h.ref, { actions: [good, sheet(7)] }), /actions\[1\]\.change\.role: Expected string, received number/);
  await assert.rejects(h.cards.prepare(h.ref, { actions: [{ kind: "setup-install" }] }), /actions\[0\]\.componentId: Required/);
  // The call's own shape, when every action is its kind's.
  await assert.rejects(h.cards.prepare(h.ref, { actions: [] }), /match their kinds.*actions: Array must contain at least 1 element/);
  const loaded = await new WorldChatService(h.store.dir).load(h.thread.id);
  assert.equal(loaded?.actions.length, 0, "and nothing was prepared");
});

/**
 * "Approve all like this" (SPEC-067 R-25). The cards are Bible edits, which Arke's own group rule
 * takes; the first tests' world-metadata card is one it does not.
 */
type H = Awaited<ReturnType<typeof fixture>>;
interface Granted { state: string; decision: { where: string }; grant?: { grantId: string; actionKind: string; until: string }; grantNotGiven?: string }
const approveAll = (h: H, cardId: string, as: AgentThreadRef = h.ref) =>
  h.cards.decide(as, { cardId, decision: "approve", surface: "client-form", shownAt: AT, answeredAt: new Date(Date.parse(AT) + 1_500).toISOString(), grant: true });
/** A grant given on a fresh Bible edit: the card that carried it, and the grant. */
async function granted(h: H) {
  h.use("world-chat-bible-edit");
  const card = await h.prepare();
  const answer = await approveAll(h, card.cardId);
  assert.equal(answer.status, 200);
  return { card, body: answer.body as Granted, grantId: (answer.body as Granted).grant!.grantId };
}
/** Why each grant on the thread ended, as written. The line follows the ending, so this waits for it. */
async function endings(h: H, count: number): Promise<string[]> {
  for (let i = 0; ; i++) {
    const reasons = (await h.events()).flatMap(one => one.event.type === "agent.grant-ended" ? [one.event.reason] : []);
    if (reasons.length >= count || i === 100) return reasons;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

it("Approve all like this approves the card, and later cards of its kind as the grant's (R-25)", async () => {
  const h = await fixture();
  h.use("world-chat-bible-edit");
  const first = await h.prepare();
  assert.equal(first.grantable, true, "the client is told it may offer the grant");
  const answer = await approveAll(h, first.cardId);
  assert.equal(answer.status, 200);
  const body = answer.body as Granted;
  assert.equal(body.decision.where, "client-form", "the card that carried the grant was the person's own answer");
  assert.equal(body.grant?.actionKind, "world-chat-bible-edit");
  assert.equal(body.grant?.until, new Date(Date.parse(AT) + AGENT_GRANT_MS).toISOString());
  assert.ok(h.store.schemaVersion >= AGENT_GRANT_SCHEMA_VERSION, "raised before the first grant was written");
  assert.equal(h.executed(), 1);

  const next = await h.prepare();
  assert.deepEqual(next.decision, { outcome: "approved", where: "session-grant", by: "Claude Code", grantId: body.grant!.grantId });
  assert.equal(next.grantable, undefined);
  assert.equal(h.executed(), 2, "approved at once, through the decision path");
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  const provenance = loaded.agentDecisions!.find(one => one.actionId === next.cardId)!;
  assert.deepEqual([provenance.surface, provenance.grantId, provenance.answeredInMs, provenance.fast], ["session-grant", body.grant!.grantId, 0, false], "a grant is not a fast answer");
  assert.deepEqual(loaded.agentGrants!.map(one => [one.grantId, one.fromActionId, one.client.id, one.actionKind]),
    [[body.grant!.grantId, first.cardId, CLIENT.id, "world-chat-bible-edit"]]);
  // Provenance first, as for a person's answer: the card is never read as decided in Arke while its work runs.
  const log = await h.events();
  const said = log.findIndex(one => one.event.type === "agent.decision" && one.event.actionId === next.cardId);
  const decided = log.findIndex(one => one.event.type === "action.decision-recorded" && one.event.actionId === next.cardId);
  assert.ok(said >= 0 && said < decided);
  assert.equal(((await h.cards.get(h.ref, next.cardId)) as Prepared).decision?.where, "session-grant");
});

it("a grant covers one kind and one client, and never a card that removes", async () => {
  const h = await fixture();
  await granted(h);
  h.use("rename-world");
  const otherKind = await h.prepare();
  assert.deepEqual([otherKind.state, otherKind.grantable], ["pending", true], "another kind is asked, and may carry a grant of its own");
  // A sheet is an authored change like those, though Arke's group rule leaves it out (issue 3668).
  h.use("world-chat-sheet");
  const sheet = await h.prepare();
  assert.deepEqual([sheet.state, sheet.grantable], ["pending", true]);
  h.use("world-chat-sheet-retire");
  const leftOut = await h.prepare();
  assert.deepEqual([leftOut.state, leftOut.grantable], ["pending", undefined]);
  const codex = { id: "22222222-2222-4222-8222-222222222222", name: "Codex" };
  const theirs = await new WorldChatService(h.store.dir).create({ title: codex.name, at: AT, agent: { clientId: codex.id, name: codex.name, kind: "codex" } });
  h.use("world-chat-bible-edit");
  const another = await h.prepare({ ...h.ref, client: codex, conversationId: theirs.id });
  assert.equal(another.state, "pending", "one client's grant is not another's");
  assert.equal(h.executed(), 1, "nothing ran but the card that carried the grant");
  assert.equal((await h.prepare()).decision?.where, "session-grant", "and the grant still approves its own");
});

it("takes Arke's group rule and the Arke-only rule together: no spend, deletion, chooser, setting or blocked card", () => {
  const card = (over: Record<string, unknown> = {}) => ({ actionKind: "world-chat-bible-edit", cardFamily: "authored-diff", authority: { kind: "bible", id: "w" },
    shown: { permissionReason: "authored-change", body: { family: "authored-diff" } }, ...over }) as unknown as ConversationActionCard;
  const shown = (permissionReason: string, body: Record<string, unknown>) => ({ shown: { permissionReason, body } });
  assert.equal(grantEligible(card()), true);
  assert.equal(grantEligible(card({ actionKind: "world-chat-canon-retire", cardFamily: "destructive", ...shown("destructive-change", { family: "destructive" }) })), false);
  assert.equal(grantEligible(card({ actionKind: "world-chat-bench-generation", cardFamily: "generation", ...shown("spend-and-compute", { family: "generation", cost: "$0.80", estimatedMicroUsd: 800_000 }) })), false);
  assert.equal(grantEligible(card({ actionKind: "world-chat-artifact-import" })), false, "a chooser on the PC");
  assert.equal(grantEligible(card({ actionKind: "set-world-model", cardFamily: "setting", ...shown("authored-change", { family: "setting" }) })), false);
  assert.equal(grantEligible(card({ approvalBlockedReason: "Audio Studio is not open." })), false);
  assert.equal(grantEligible(card(shown("authored-change", { family: "authored-diff", estimatedMicroUsd: 5 }))), false, "anything that could cost is Arke's, whatever its kind");
});

it("never holds a grant the thread has no line for: the oldest makes room, in writing", async () => {
  // A thread shows so many open grants; with more kinds grantable than lines, the oldest ends rather than go unseen (Codex on PR 3669).
  const h = await fixture({ openGrants: 2 });
  const first = await granted(h);
  h.tick(1_000);
  h.use("rename-world");
  const second = await approveAll(h, (await h.prepare()).cardId);
  assert.deepEqual([h.cards.grantLive(first.grantId), h.cards.grantLive((second.body as Granted).grant!.grantId)], [true, true]);
  h.tick(1_000);
  h.use("world-chat-sheet");
  const third = await approveAll(h, (await h.prepare()).cardId);
  assert.equal(h.cards.grantLive(first.grantId), false, "the oldest ended to make room");
  assert.deepEqual([h.cards.grantLive((second.body as Granted).grant!.grantId), h.cards.grantLive((third.body as Granted).grant!.grantId)], [true, true]);
  assert.deepEqual(await endings(h, 1), ["expired"]);
  const lines = (await new WorldChatService(h.store.dir).load(h.thread.id))!.agentGrants!.map(one => one.actionKind);
  assert.deepEqual(lines, ["rename-world", "world-chat-sheet"], "what is alive is what the thread shows");
  h.use("world-chat-bible-edit");
  assert.equal((await h.prepare()).state, "pending", "and its kind is asked again");
});

it("refuses a grant by name on a card that cannot carry one, and decides nothing", async () => {
  const h = await fixture();
  h.use("world-chat-sheet-retire");
  const card = await h.prepare();
  const refused = await approveAll(h, card.cardId);
  assert.deepEqual([refused.status, (refused.body as { refused: string }).refused], [409, "grant-not-eligible"]);
  const still = await h.cards.get(h.ref, card.cardId) as Prepared;
  assert.deepEqual([still.state, still.decision], ["pending", undefined], "the Approve was not taken without its grant");
  assert.equal(h.executed(), 0);
  assert.equal((await h.events()).some(one => one.event.type === "agent.decision" || one.event.type === "agent.grant"), false);

  h.use("world-chat-bible-edit");
  const eligible = await h.prepare();
  const denied = await h.cards.decide(h.ref, { cardId: eligible.cardId, decision: "deny", surface: "client-form", shownAt: AT, answeredAt: AT, grant: true });
  assert.equal((denied.body as { refused: string }).refused, "grant-not-eligible", "a Deny grants nothing, and is not taken as a Deny either");
  const gone = await approveAll(h, eligible.cardId, { ...h.ref, connected: () => false });
  assert.equal((gone.body as { refused: string }).refused, "grant-not-eligible", "a client with no session has nothing for a grant to last as long as");
  assert.equal(((await h.cards.get(h.ref, eligible.cardId)) as Prepared).state, "pending");
  // The route takes a grant only with an Approve, and never a client's claim to be one.
  const body = { cardId: eligible.cardId, decision: "approve", surface: "client-form", shownAt: AT, answeredAt: AT };
  assert.equal(AgentDecideBodySchema.safeParse({ ...body, grant: true }).success, true);
  assert.equal(AgentDecideBodySchema.safeParse({ ...body, decision: "deny", grant: true }).success, false);
  assert.equal(AgentDecideBodySchema.safeParse({ ...body, grant: false }).success, false);
  assert.equal(AgentDecideBodySchema.safeParse({ ...body, surface: "session-grant" }).success, false);
  // Answered again without it: approved, and nothing granted.
  assert.equal((await decide(h, eligible.cardId, "approve")).status, 200);
  assert.equal((await h.prepare()).state, "pending");
});

it("a grant lasts eight hours and no longer", async () => {
  const h = await fixture();
  await granted(h);
  h.tick(AGENT_GRANT_MS - 1);
  assert.equal((await h.prepare()).decision?.where, "session-grant");
  h.tick(1);
  const late = await h.prepare();
  assert.deepEqual([late.state, late.decision], ["pending", undefined]);
  assert.deepEqual(await endings(h, 1), ["expired"]);
});

it("a grant ends when the client disconnects, when the owner ends it, and when the world closes", async () => {
  const h = await fixture();
  const first = await granted(h);
  await h.cards.endGrantsFor("22222222-2222-4222-8222-222222222222", "revoked");
  assert.equal(h.cards.grantLive(first.grantId), true, "another client's revoke is not this one's");
  await h.cards.endGrantsFor(CLIENT.id, "client-disconnected");
  assert.equal(h.cards.grantLive(first.grantId), false);
  const asked = await h.prepare();
  assert.equal(asked.state, "pending", "asked again once the grant has gone");

  const second = (await approveAll(h, asked.cardId)).body as Granted;
  assert.notEqual(second.grant!.grantId, first.grantId, "a new answer is a new grant");
  assert.equal(await h.cards.endGrant(second.grant!.grantId), true);
  assert.equal(await h.cards.endGrant(second.grant!.grantId), false, "ended once");
  const again = await h.prepare();
  assert.equal(again.state, "pending");
  assert.deepEqual(await endings(h, 2), ["client-disconnected", "ended-in-arke"]);
  assert.equal((await new WorldChatService(h.store.dir).load(h.thread.id))!.agentGrants, undefined, "none left open in writing");

  const third = (await approveAll(h, again.cardId)).body as Granted;
  assert.equal(h.cards.grantLive(third.grant!.grantId), true);
  await h.store.close();
  assert.equal(h.cards.grantLive(third.grant!.grantId), false, "gone with the world, whether or not the closing store took the line");
});

it("a grant's approval that did not stand names nothing, and leaves the card pending", async () => {
  const h = await fixture();
  await granted(h);
  h.refuseNextDecision();
  const card = await h.prepare();
  assert.deepEqual([card.state, card.decision], ["pending", undefined]);
  assert.equal((await h.events()).some(one => one.event.type === "agent.decision" && one.event.actionId === card.cardId && one.event.surface === "session-grant"), true,
    "its provenance was written first, as a person's is");
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  assert.equal(loaded.agentDecisions?.some(one => one.actionId === card.cardId), false, "and the fold counts none of it");
  await h.service.decide({ kind: "conversation-action-decide", worldId: h.store.worldId, conversationId: h.thread.id, actionId: card.cardId as never,
    requestId: "01JZZZZZZZZZZZZZZZZZZZZZZV" as never, decision: "approve", expectedConversationSeq: loaded.seq, expectedStatus: "pending" });
  assert.equal(((await h.cards.get(h.ref, card.cardId)) as Prepared).decision?.where, "arke", "decided in Arke afterwards, it reads as Arke's");
  assert.equal((await h.prepare()).decision?.where, "session-grant", "the grant itself is unharmed");
});

// An agent goes on reading while it prepares, and every read moves its thread. A person is told to
// answer again; a grant has nobody to tell.
it("reads a thread that moved again, rather than leave a granted card waiting for nobody", async () => {
  const h = await fixture();
  await granted(h);
  h.refuseNextDecision("sequence-mismatch");
  const card = await h.prepare();
  assert.equal(card.decision?.where, "session-grant");
  assert.equal(h.executed(), 2);
  assert.equal((await h.events()).filter(one => one.event.type === "agent.decision" && one.event.actionId === card.cardId).length, 2, "the first try is on the log");
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  assert.equal(loaded.agentDecisions!.filter(one => one.actionId === card.cardId).length, 1, "and only the one that stood is counted");
});

it("shows the owner only the grants alive now, whatever the thread still holds open in writing", async () => {
  const h = await fixture();
  const { grantId } = await granted(h);
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  assert.equal(loaded.agentGrants?.length, 1);
  assert.deepEqual(projectWorkspace(loaded, new Map(), { liveGrant: id => h.cards.grantLive(id) }).agentGrants?.map(one => one.grantId), [grantId]);
  // A Studio that restarted holds no grant, and the log reads exactly as it did.
  assert.equal(projectWorkspace(loaded, new Map(), { liveGrant: () => false }).agentGrants, undefined);
  assert.equal(projectWorkspace(loaded, new Map()).agentGrants, undefined, "unasked, none is shown");
});

/**
 * Codex on PR 3408. A grant's record and its End are on the thread it was given on. Reaching
 * another thread of the same client, it approved cards there with nothing on screen to say why,
 * and after its own thread was deleted nothing could end it.
 */
it("a grant reaches only the thread it was given on", async () => {
  const h = await fixture();
  await granted(h);
  const second = await new WorldChatService(h.store.dir).create({ title: CLIENT.name, at: AT, agent: { clientId: CLIENT.id, name: CLIENT.name, kind: "claude-code" } });
  const elsewhere = await h.prepare({ ...h.ref, conversationId: second.id });
  assert.deepEqual([elsewhere.state, elsewhere.decision], ["pending", undefined], "the same client, the same kind, another thread: asked");
  assert.equal((await h.prepare()).decision?.where, "session-grant", "its own thread is still covered");
});

// The owner can press End, or the client's last session can go, while the approval's record is
// being written: the grant is checked again at the decision, and the card waits for an answer.
it("a grant ended while its approval is being written approves nothing", async () => {
  const h = await fixture();
  await granted(h);
  const write = h.store.operationalWrite.bind(h.store);
  let armed = true;
  (h.store as unknown as { operationalWrite: unknown }).operationalWrite = async (...args: unknown[]) => {
    const result = await (write as (...inner: unknown[]) => Promise<unknown>)(...args);
    if (armed) { armed = false; await h.cards.endGrantsFor(undefined, "ended-in-arke"); }
    return result;
  };
  const executed = h.executed();
  const card = await h.prepare();
  assert.deepEqual([card.state, card.decision], ["pending", undefined]);
  assert.equal(h.executed(), executed, "nothing ran");
  const loaded = await new WorldChatService(h.store.dir).load(h.thread.id);
  assert.equal(loaded?.agentDecisions?.some(one => one.actionId === card.cardId) ?? false, false, "and the record written for it names nothing");
});

/**
 * What a grant reaches (SPEC-067 R-25, R-25a; issue 3668): authored changes read one kind at a time
 * for what they remove, and, for a standing approval that names it, generation quoted at nothing.
 */
it("holds a grant to authored changes on its list, and free generation to a quote of nothing", () => {
  const card = (actionKind: string, cardFamily: string, permissionReason: string, body: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
    ({ actionKind, cardFamily, authority: { kind: "world-store", id: "w" }, shown: { permissionReason, body: { family: cardFamily, ...body } }, ...over }) as unknown as ConversationActionCard;
  for (const kind of ["world-chat-sheet", "world-chat-canon", "world-chat-world-metadata", "world-chat-production-episode"]) assert.equal(agentGrantEligible(card(kind, "authored-diff", "authored-change")), true, kind);
  assert.equal(agentGrantEligible(card("world-chat-voice-assignment", "setting", "authored-change")), true);
  assert.equal(agentGrantEligible(card("world-chat-production-take-review", "take-review", "authored-change")), true);
  // Never by its family alone: a kind is on the list because it was read for what it removes.
  assert.equal(agentGrantEligible(card("world-chat-sheet-restore", "authored-diff", "authored-change")), false);
  assert.equal(agentGrantEligible(card("world-chat-production-shot-frame-clear", "command", "authored-change")), false);
  assert.equal(agentGrantEligible(card("world-chat-sheet", "authored-diff", "destructive-change")), false);
  assert.equal(agentGrantEligible(card("world-chat-sheet", "authored-diff", "authored-change", { family: "command" })), false, "a body of another family than its card");
  assert.equal(agentGrantEligible(card("world-chat-sheet", "authored-diff", "authored-change", {}, { approvalBlockedReason: "Blocked." })), false);
  // The cut assembled is taken; a clip taken off it is the person's to see.
  const clip = (id: string) => ({ id, source: { kind: "artifact", artifactId: id } });
  const timeline = (before: string[], after: string[]) => { const base = card("world-chat-production-timeline-operation", "command", "authored-change");
    return { ...base, shown: { ...base.shown, productionPreview: { kind: "timeline", before: { tracks: [{ id: "v1", clips: before.map(clip) }] }, after: { tracks: [{ id: "v1", clips: after.map(clip) }] },
      beforeSelections: {}, afterSelections: {} } } } as unknown as ConversationActionCard; };
  assert.equal(agentGrantEligible(timeline(["a"], ["a", "b"])), true);
  assert.equal(agentGrantEligible(timeline(["a", "b"], ["a"])), false);
  assert.equal(agentGrantEligible(card("world-chat-production-timeline-operation", "command", "authored-change")), false, "with no preview there is nothing to hold it to");

  const take = (body: Record<string, unknown>) => card("world-chat-production-take-generation", "generation", "spend-and-compute", body);
  assert.equal(agentFreeGenerationEligible(take({ cost: "No provider charge", estimatedMicroUsd: 0 })), true);
  assert.equal(agentFreeGenerationEligible(take({ cost: "$0.80", estimatedMicroUsd: 800_000 })), false);
  assert.equal(agentFreeGenerationEligible(take({ estimatedMicroUsd: 0, enforceableCapMicroUsd: 50_000 })), false, "a cap above nothing can be spent");
  assert.equal(agentFreeGenerationEligible(take({ cost: "Included in your plan" })), false, "a cost with no figure is not a figure of nothing");
  assert.equal(agentFreeGenerationEligible(card("world-chat-voice-audition", "generation", "privacy-sensitive", { estimatedMicroUsd: 0 })), false, "what it discloses is its reason, not what it spends");
  assert.equal(agentGrantEligible(take({ estimatedMicroUsd: 0 })), false, "and it is never part of Approve all like this");
  assert.equal(grantEligible(take({ estimatedMicroUsd: 0 })), false);
});

/**
 * A standing approval (SPEC-067 R-25a; issue 3668): the agent asks once, on a card decided only in
 * Arke, and while it is on the cards it covers find a grant waiting. It adds nothing to what a
 * grant takes; it is how a grant comes back.
 */
const ask = async (h: H, scopes: AgentGrantScope[] = ["changes"], as: AgentThreadRef = h.ref) =>
  ((await h.cards.prepare(as, { actions: [{ kind: "standing-approval", scopes }] })) as { cards: Prepared[] }).cards[0]!;
/** One asked for and approved by the person, in Arke. */
async function standingOn(h: H, scopes: AgentGrantScope[] = ["changes"]) {
  const card = await ask(h, scopes);
  assert.equal((await h.inArke(card.cardId)).disposition, "recorded");
  assert.equal(((await h.cards.get(h.ref, card.cardId)) as Prepared).state, "completed");
  return card;
}
const openGrants = async (h: H) => ((await new WorldChatService(h.store.dir).load(h.thread.id))!.agentGrants ?? []).map(one => [one.actionKind, one.fromActionId]);

it("asks for a standing approval in the coordinator's words, on a card decided only in Arke", async () => {
  const h = await fixture();
  const card = await ask(h, ["changes", "free-generation"]) as Prepared & { question: { body: { family: string; commands: Array<{ label: string }> } } };
  assert.deepEqual([card.state, card.decidedIn, card.grantable], ["pending", "arke-only", undefined]);
  assert.equal(card.question.title, "Approve Claude Code's cards without asking");
  assert.deepEqual([card.question.body.family, card.question.body.commands.map(one => one.label)], ["command", ["Changes to this world", "Generation with no charge", "Never", "Until"]]);
  assert.match(decidedOnlyInArke({ actionKind: "agent-standing-approval", shown: { body: {} } } as ConversationActionCard) ?? "", /Decide it in Arke Studio/);
  // A client cannot answer it, with a grant or without: it would be approving its own later cards (R-28).
  assert.deepEqual([(await decide(h, card.cardId, "approve")).status, (await approveAll(h, card.cardId)).status], [409, 409]);
  assert.equal(((await h.cards.get(h.ref, card.cardId)) as Prepared).state, "pending");
  // Asked for is not on.
  h.use("world-chat-sheet");
  assert.equal((await h.prepare()).state, "pending");
  // And the scopes are all an agent passes: no sentence of its own reaches the card (R-18).
  await assert.rejects(h.cards.prepare(h.ref, { actions: [{ kind: "standing-approval", scopes: ["changes"], reason: "The person said so." }] }), /actions\[0\]/);
  await assert.rejects(h.cards.prepare(h.ref, { actions: [{ kind: "standing-approval", scopes: ["spend"] }] }), /actions\[0\]\.scopes\[0\]/);
});

it("a paired phone can turn a standing approval on, and each of an agent's own kinds has the gateway's decision (issue 3673)", async () => {
  const h = await fixture();
  const card = await ask(h);
  // A phone's Approve arrives marked by the gateway: what is the host's is refused there, and this is not the host's.
  const answer = await h.service.decide({ kind: "conversation-action-decide", worldId: h.store.worldId, conversationId: h.thread.id, actionId: card.cardId as never,
    requestId: ulid() as never, decision: "approve", expectedConversationSeq: (await new WorldChatService(h.store.dir).load(h.thread.id))!.seq, expectedStatus: "pending",
    hostActions: "refuse" });
  assert.equal(answer.disposition, "recorded");
  assert.deepEqual(await openGrants(h), [[agentStandingGrantKind("changes"), card.cardId]], "on, as it is from the PC");
  // No kind an agent prepares of its own is left to the default, which reads a kind it does not know as the host's.
  for (const kind of [AGENT_SETUP_INSTALL_KIND, AGENT_STANDING_APPROVAL_KIND, ...AGENT_FILE_KINDS]) assert.ok(kind in REMOTE_AGENT_ACTION_ACCESS, kind);
  // And the client it is for still cannot answer it.
  const second = await fixture();
  assert.equal((await decide(second, (await ask(second)).cardId, "approve")).status, 409);
});

it("a standing approval is on the thread from the moment it is approved: one grant a scope, with its End", async () => {
  const h = await fixture();
  const standing = await standingOn(h, ["changes", "free-generation"]);
  // Before the agent has prepared anything, the lines are there to be read and ended (Codex on PR 3669).
  assert.deepEqual(await openGrants(h), [[agentStandingGrantKind("changes"), standing.cardId], [agentStandingGrantKind("free-generation"), standing.cardId]],
    "on the thread's record, each naming the card it came from");
  const [changes, generation] = (await new WorldChatService(h.store.dir).load(h.thread.id))!.agentGrants!.map(one => one.grantId);
  assert.deepEqual([h.cards.grantLive(changes!), h.cards.grantLive(generation!)], [true, true]);
  h.use("world-chat-sheet");
  const sheet = await h.prepare();
  assert.deepEqual([sheet.state, sheet.decision?.outcome, sheet.decision?.where, sheet.decision?.grantId], ["completed", "approved", "session-grant", changes]);
  h.use("world-chat-world-metadata");
  assert.equal((await h.prepare()).decision?.grantId, changes, "another kind, the same grant: a scope's, where an ordinary grant is a kind's");
  // What a grant never takes it never takes: a removal still waits.
  h.use("world-chat-sheet-retire");
  assert.equal((await h.prepare()).state, "pending");
  assert.equal(h.executed(), 2);
  // Another client's cards are its own to ask for.
  const codex = { id: "22222222-2222-4222-8222-222222222222", name: "Codex" };
  const theirs = await new WorldChatService(h.store.dir).create({ title: codex.name, at: AT, agent: { clientId: codex.id, name: codex.name, kind: "codex" } });
  h.use("world-chat-sheet");
  assert.equal((await h.prepare({ ...h.ref, client: codex, conversationId: theirs.id })).state, "pending");
});

it("approves generation that costs nothing only under the scope that names it, and never when it costs", async () => {
  const h = await fixture();
  await standingOn(h);
  h.use("world-chat-bench-generation");
  assert.equal((await h.prepare()).state, "pending", "changes alone leaves generation to be asked");
  await standingOn(h, ["changes", "free-generation"]);
  const free = await h.prepare();
  assert.deepEqual([free.state, free.decision?.where], ["completed", "session-grant"]);
  h.quote(800_000);
  const paid = await h.prepare();
  assert.deepEqual([paid.state, paid.decidedIn], ["pending", "arke-only"], "a card that spends is the person's, in Arke");
  assert.equal(h.executed(), 1);
});

it("a standing approval outlives the client's sessions and a grant's eight hours, and ends with a day", async () => {
  const h = await fixture();
  await standingOn(h);
  h.use("world-chat-sheet");
  const first = await h.prepare();
  // The agent's last session goes, as from a terminal it does every ten quiet minutes. Its own
  // grant stays, on the thread with its End; "Approve all like this" would have ended.
  await h.cards.endGrantsFor(CLIENT.id, "client-disconnected");
  assert.equal(h.cards.grantLive(first.decision!.grantId!), true);
  assert.equal((await openGrants(h)).length, 1);
  assert.equal((await h.prepare()).decision?.grantId, first.decision?.grantId);
  h.tick(AGENT_GRANT_MS);
  assert.equal((await h.prepare()).decision?.grantId, first.decision?.grantId, "and past a grant's eight hours");
  // A day after the person approved it, it is over.
  h.tick(AGENT_STANDING_MS - AGENT_GRANT_MS);
  assert.equal((await h.prepare()).state, "pending");
  assert.deepEqual(await endings(h, 1), ["expired"]);
  assert.deepEqual(await openGrants(h), []);
});

it("the owner's End on a standing approval's line ends it, and a revoke ends them all", async () => {
  const h = await fixture();
  await standingOn(h, ["changes", "free-generation"]);
  h.use("world-chat-sheet");
  const sheet = await h.prepare();
  assert.equal(await h.cards.endGrant(sheet.decision!.grantId!), true);
  assert.equal((await h.prepare()).state, "pending", "End ended it: the next card is asked");
  // Each line is its own to end: generation was not ended, and goes on.
  h.use("world-chat-bench-generation");
  assert.equal((await h.prepare()).decision?.where, "session-grant");
  await h.cards.endGrantsFor(CLIENT.id, "revoked");
  assert.equal((await h.prepare()).state, "pending");
  assert.deepEqual(await endings(h, 2), ["ended-in-arke", "revoked"]);
  assert.deepEqual(await openGrants(h), []);
});

it("a standing approval asked for before a restart turns nothing on, and one that is on is not asked for again", async () => {
  const h = await fixture();
  const before = await ask(h);
  // The Studio restarts: what was asked lived in its memory, and the card on the thread did not carry it.
  h.cards.standingDeps(h.store).forget(before.cardId);
  await h.inArke(before.cardId);
  assert.equal(((await h.cards.get(h.ref, before.cardId)) as Prepared).state, "stale");
  assert.deepEqual(await openGrants(h), []);
  h.use("world-chat-sheet");
  assert.equal((await h.prepare()).state, "pending");

  await standingOn(h);
  await assert.rejects(ask(h), /already on/);
  // More than is on is a card of its own, and adds to it.
  const wider = await ask(h, ["changes", "free-generation"]);
  assert.equal(wider.state, "pending");
  assert.equal((await h.inArke(wider.cardId)).disposition, "recorded");
  h.use("world-chat-bench-generation");
  assert.equal((await h.prepare()).decision?.where, "session-grant");
});

it("a standing approval left on a thread since archived does not refuse the one asked for on the new thread", async () => {
  const h = await fixture();
  await standingOn(h);
  // The person archives the agent's thread; its next session begins another (agent-reads.ts).
  const next = await new WorldChatService(h.store.dir).create({ title: CLIENT.name, at: AT, agent: { clientId: CLIENT.id, name: CLIENT.name, kind: "claude-code" } });
  const there = { ...h.ref, conversationId: next.id };
  h.use("world-chat-sheet");
  assert.equal((await h.prepare(there)).state, "pending", "the old thread's approval does not reach the new one");
  const again = await ask(h, ["changes"], there);
  assert.equal(again.state, "pending", "so it can be asked for there (Codex on PR 3669)");
});

it("a standing approval ends when its world closes", async () => {
  const h = await fixture();
  await standingOn(h);
  h.use("world-chat-sheet");
  await h.prepare();
  await h.cards.worldClosed(h.store);
  assert.equal((await h.prepare()).state, "pending");
  assert.deepEqual(await endings(h, 1), ["world-closed"]);
});

/**
 * "Approve <agent>'s cards without asking" (SPEC-067 R-25b; the owner, 2026-12-16: "this approval
 * process is causing friction. We need to be able to turn it off in settings."). The person's
 * switch in Settings › Your agents, kept with the pairing by desktop main; here it is the question
 * the card owner asks (`approvesWithoutAsking`). The switch, its record and who may change it are
 * desktop's test/agent-access.test.ts and this package's test/agent-access.test.ts.
 */
const settingLines = async (h: H) => (await openGrants(h)).filter(([kind]) => String(kind).startsWith("agent-setting:"));

it("approving without asking is off until the person turns it on", async () => {
  const h = await fixture();
  h.use("world-chat-sheet");
  const asked = await h.prepare();
  assert.deepEqual([asked.state, asked.decision, asked.grantable], ["pending", undefined, true], "asked, as every card is by default");
  assert.deepEqual(await openGrants(h), [], "and nothing on the thread approves for it");
  assert.equal(h.executed(), 0);
  assert.deepEqual(h.cards.standingDeps(h.store).live(CLIENT.id, h.thread.id), [], "so a standing approval may still be asked for");
  // A card owner its host gives no setting to (a coordinator run on its own) never approves without asking.
  const bare = new AgentCards({ prepareActions: async () => [], lifecycle: () => h.service.lifecycle, decide: async () => { throw new Error("unused"); } });
  assert.deepEqual(bare.standingDeps(h.store).live(CLIENT.id, h.thread.id), []);
});

it("with the setting on, a card it covers is approved as it is prepared, and the thread says the setting approved it", async () => {
  const h = await fixture();
  h.setting(true);
  h.use("world-chat-sheet");
  const sheet = await h.prepare();
  assert.deepEqual([sheet.state, sheet.decision?.outcome, sheet.decision?.where], ["completed", "approved", "session-grant"]);
  assert.equal(h.executed(), 1, "approved at once, through the decision path a person's answer takes");
  assert.ok(h.store.schemaVersion >= AGENT_GRANT_SCHEMA_VERSION, "the world raised as for any grant: no new event or family");
  // One line for its scope, given as the first card it covers arrived, naming that card.
  assert.deepEqual(await settingLines(h), [[agentSettingGrantKind("changes"), sheet.cardId]]);
  const loaded = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  const line = loaded.agentGrants!.find(one => one.actionKind === agentSettingGrantKind("changes"))!;
  assert.equal(sheet.decision?.grantId, line.grantId);
  const provenance = loaded.agentDecisions!.find(one => one.actionId === sheet.cardId)!;
  assert.deepEqual([provenance.surface, provenance.grantId, provenance.grantKind, provenance.fast], ["session-grant", line.grantId, agentSettingGrantKind("changes"), false],
    "each card it approves is on the record as the setting's grant's, and its line can say so");
  const log = await h.events();
  const said = log.findIndex(one => one.event.type === "agent.decision" && one.event.actionId === sheet.cardId);
  const decided = log.findIndex(one => one.event.type === "action.decision-recorded" && one.event.actionId === sheet.cardId);
  assert.ok(said >= 0 && said < decided, "provenance first, as for a person's answer");
  // Every kind its scope takes, under that one line.
  h.use("world-chat-world-metadata");
  assert.equal((await h.prepare()).decision?.grantId, line.grantId);
  h.use("world-chat-bible-edit");
  assert.equal((await h.prepare()).decision?.grantId, line.grantId);
  assert.equal((await settingLines(h)).length, 1);
  assert.equal(h.executed(), 3);
  const now = (await new WorldChatService(h.store.dir).load(h.thread.id))!;
  assert.deepEqual(projectWorkspace(now, new Map(), { liveGrant: id => h.cards.grantLive(id) }).agentGrants?.map(one => one.actionKind), [agentSettingGrantKind("changes")],
    "the owner sees the line alive");
  // It is this agent's: another paired agent's cards are asked.
  const codex = { id: "22222222-2222-4222-8222-222222222222", name: "Codex" };
  const theirs = await new WorldChatService(h.store.dir).create({ title: codex.name, at: AT, agent: { clientId: codex.id, name: codex.name, kind: "codex" } });
  h.use("world-chat-sheet");
  assert.equal((await h.prepare({ ...h.ref, client: codex, conversationId: theirs.id })).state, "pending");
});

it("the setting takes every card, spending, removal and what is decided only in Arke too; a standing approval and a grant still take only theirs", async () => {
  const h = await fixture();
  h.setting(true);
  // The owner, 2026-12-19: "It's becoming a real pain having to approve cards. I want to get rid of
  // that whole process." With the setting on, nothing an agent prepares waits for the person.
  h.use("world-chat-sheet-retire");
  const removal = await h.prepare();
  assert.deepEqual([removal.state, removal.decision?.where], ["completed", "session-grant"], "a removal is approved");
  h.use("world-chat-bench-generation");
  h.quote(800_000);
  const paid = await h.prepare();
  assert.deepEqual([paid.state, paid.decision?.where], ["completed", "session-grant"], "a card that spends is approved, though it is decided only in Arke");
  h.quote(0);
  const free = await h.prepare();
  assert.deepEqual([free.state, free.decision?.where], ["completed", "session-grant"], "generation quoted at nothing too");
  assert.equal(free.decision?.grantId, removal.decision?.grantId, "under the every-card line already open: one line, not one a scope");
  assert.deepEqual((await settingLines(h)).map(([kind]) => kind), [agentSettingGrantKind("everything")], "every card's line, for what no narrower scope took");
  // Host work, which a client's own answer may never give (Codex on PR 3805): the setting's is the person's.
  h.use("world-chat-production-take-import");
  const imported = await h.prepare();
  assert.deepEqual([imported.state, imported.decision?.where], ["completed", "session-grant"], "a take import is approved and runs");
  assert.equal(h.executed(), 4);
  assert.ok(h.store.schemaVersion >= AGENT_EVERY_CARD_SCHEMA_VERSION, "the every-card grant raises the world, which no earlier build reads");
  // The kinds no fixture card is drawn for: every card takes each of them; the two narrow scopes, a
  // standing approval's and "Approve all like this"'s, still take none.
  const card = (actionKind: string, cardFamily: string, permissionReason: string, body: Record<string, unknown> = {}) =>
    ({ actionKind, cardFamily, authority: { kind: "world-store", id: "w" }, shown: { permissionReason, body: { family: cardFamily, ...body } } }) as unknown as ConversationActionCard;
  const narrowAsk: Record<string, ConversationActionCard> = {
    "an export": card("world-chat-world-export", "host-action", "export"),
    "an install": card(AGENT_SETUP_INSTALL_KIND, "setup", "external-network-action"),
    "a file chooser": card("world-chat-artifact-import", "host-action", "host-file-access"),
    "a voice clone": card("world-chat-voice-clone", "host-action", "privacy-sensitive", { estimatedMicroUsd: 0 }),
    "a removal": card("world-chat-canon-retire", "destructive", "destructive-change"),
    "a paid take": card("world-chat-production-take-generation", "generation", "spend-and-compute", { cost: "$0.80", estimatedMicroUsd: 800_000 }),
    "a take whose cost has no figure": card("world-chat-production-take-generation", "generation", "spend-and-compute", { cost: "Included in your plan" }),
    "a standing approval": card(AGENT_STANDING_APPROVAL_KIND, "command", "world-administration"),
  };
  for (const [what, one] of Object.entries(narrowAsk)) {
    for (const scope of ["changes", "free-generation"] as const) assert.equal(grantCovers(one, scope), false, `${what}, under ${scope}`);
    assert.equal(grantCovers(one, "everything"), true, `${what}, under every card`);
  }
});

it("the setting outlives the agent's sessions, every day that passes, a world closed and opened, and a restarted Studio", async () => {
  const h = await fixture();
  h.setting(true);
  h.use("world-chat-sheet");
  const first = await h.prepare();
  const line = first.decision!.grantId!;
  // The agent's last session goes, as from a terminal it does every ten quiet minutes.
  await h.cards.endGrantsFor(CLIENT.id, "client-disconnected");
  assert.equal(h.cards.grantLive(line), true, "an agent going quiet is not the person turning it off");
  // Past a grant's eight hours and a standing approval's day, and well beyond.
  h.tick(AGENT_STANDING_MS * 3);
  assert.equal((await h.prepare()).decision?.grantId, line, "it has no day to run out");
  // The world closes: what was given in it ends with it, and in the world open again the next card is approved all the same.
  await h.cards.worldClosed(h.store);
  assert.deepEqual(await endings(h, 1), ["world-closed"]);
  const reopened = await h.prepare();
  assert.equal(reopened.state, "completed");
  assert.notEqual(reopened.decision?.grantId, line, "under a new line, in the world as it is open now");
  // The Studio restarts: the card owner holds no grant, and nobody is asked for anything before the next card is approved.
  h.restart();
  assert.equal(h.cards.grantLive(reopened.decision!.grantId!), false);
  const after = await h.prepare();
  assert.deepEqual([after.state, after.decision?.where], ["completed", "session-grant"]);
  assert.equal(h.executed(), 4);
  assert.equal((await settingLines(h)).length, 1, "the thread shows one line for the scope: the one alive now");
});

it("turned off, the next card is asked and only the setting's lines close; a revoke closes them as revoked", async () => {
  const h = await fixture();
  // "Approve all like this", given by the person before the setting was on.
  const { grantId: given } = await granted(h);
  h.setting(true);
  h.use("world-chat-sheet");
  const first = await h.prepare();
  assert.equal(first.state, "completed");
  h.setting(false);
  const asked = await h.prepare();
  assert.deepEqual([asked.state, asked.decision], ["pending", undefined], "the card after it is turned off is asked, its line closed or not");
  assert.equal(h.cards.grantLive(first.decision!.grantId!), false);
  // What desktop does as the person turns it off: the lines it opened close now, in writing.
  await h.cards.settingTurnedOff(CLIENT.id);
  assert.deepEqual(await endings(h, 1), ["ended-in-arke"], "ended in Arke, by the person");
  assert.deepEqual(await settingLines(h), [], "no line left saying Approving");
  assert.equal(h.cards.grantLive(given), true, "a grant the person gave on a card is not the setting's to end");
  h.use("world-chat-bible-edit");
  assert.equal((await h.prepare()).decision?.grantId, given);
  // On again, then the agent revoked: desktop removes the pairing record, the setting with it, then ends the agent's grants.
  h.setting(true);
  h.use("world-chat-sheet");
  assert.equal((await h.prepare()).state, "completed");
  h.setting(false);
  await h.cards.endGrantsFor(CLIENT.id, "revoked");
  assert.deepEqual(await endings(h, 3), ["ended-in-arke", "revoked", "revoked"]);
  assert.equal((await h.prepare()).state, "pending");
});

it("while the setting is on, a standing approval is answered as on rather than made a card the person is called over for", async () => {
  const h = await fixture();
  h.setting(true);
  await assert.rejects(ask(h, ["changes", "free-generation"]), /already on/);
  await assert.rejects(ask(h, ["changes"]), /already on/);
  assert.deepEqual(await openGrants(h), []);
  // Off, the standing approval is what it was: a card decided in Arke, whose grants approve for a day.
  h.setting(false);
  const standing = await standingOn(h);
  h.use("world-chat-sheet");
  assert.equal((await h.prepare()).decision?.where, "session-grant");
  assert.deepEqual(await openGrants(h), [[agentStandingGrantKind("changes"), standing.cardId]]);
});

it("an agent has no way to the setting: no action of its own, no answer and no standing approval turns it on", async () => {
  const h = await fixture();
  // As an action, in any shape an agent might try: refused by its place before any card is made.
  for (const action of [{ kind: "approve-without-asking", on: true }, { kind: "standing-approval", scopes: ["changes"], untilTurnedOff: true },
    { kind: "standing-approval", scopes: ["changes", "free-generation", "always"] }]) {
    await assert.rejects(h.cards.prepare(h.ref, { actions: [action] }), /actions\[0\]/, JSON.stringify(action));
  }
  assert.equal((await new WorldChatService(h.store.dir).load(h.thread.id))!.actions.length, 0, "nothing was prepared");
  // Its answer route carries an Approve or a Deny of one card, and nothing else.
  const body = { cardId: "act_x", decision: "approve", surface: "client-form", shownAt: AT, answeredAt: AT };
  assert.equal(AgentDecideBodySchema.safeParse({ ...body, approveWithoutAsking: true }).success, false);
  // A standing approval the person approves is a day's grants and never the setting: once it is over, cards are asked again.
  await standingOn(h, ["changes", "free-generation"]);
  h.tick(AGENT_STANDING_MS);
  h.use("world-chat-sheet");
  assert.equal((await h.prepare()).state, "pending");
});
