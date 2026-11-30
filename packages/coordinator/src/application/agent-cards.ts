import { z } from "zod";
import {
  AGENT_DECISION_SCHEMA_VERSION, AGENT_FAST_ANSWER_MS, AgentDecisionSurfaceSchema, ModelWorldChatActionSchema,
  isRemoteHostConversationAction, newId, ulid,
  type AgentDecision, type ConversationActionCard, type ConversationActionDecisionResult, type ConversationId,
  type DecideConversationAction, type TurnId, type WorldChatCheckReceipt, type WorldChatLoaded,
} from "@arke-studio/contracts";
import type { ConversationActionLifecycle } from "../arke-actions/lifecycle.js";
import type { PreparedWorldChatAction, WorldChatActionTurn } from "../world-chat/actions.js";
import { WorldChatService } from "../world-chat/service.js";
import { conversationDir, WorldChatStore } from "../world-chat/store.js";
import type { WorldStore } from "../world/store.js";

/**
 * A paired agent's cards (SPEC-067 R-14 – R-20, R-24, R-28).
 *
 * An agent prepares work as Arke does, by proposing World Chat actions: the same schema, the same
 * preparation (`prepareTurnActions`), the same checks, the same card. Its "turn" is the proposal
 * and the reads its session made, and nothing else: no candidates, no edits, no subject. The card
 * lands on the agent's own thread, where the owner can always see and decide it in Arke.
 *
 * The card stays the person's. Its actor is the local actor, as every card is, because the person
 * deciding in their own client on their own PC is the local person; what the agent thread adds is
 * whose proposal it was (the thread is that client's) and, for a decision made in the client, an
 * `agent.decision` saying where and how fast. No tool here decides a card (R-19): deciding is the
 * bridge's `/v1/decide`, which the model cannot call, and Arke.
 *
 * What that route cannot do is prove a person answered (R-28). A process running as the person can
 * start its own bridge and answer its own question, as it could drive Arke's window. So: an answer
 * faster than a person reads a card is flagged, never trusted quietly, and the cards where that
 * would matter most are decided only in Arke.
 */

export const AGENT_CARD_TOOLS = [
  {
    name: "prepare_action",
    description: "Prepare work in Arke Studio as a card for the person to approve. Pass the same actions Arke's own assistant proposes (read describe_action for a kind's fields first), with checkReceiptIds naming reads this session made. Nothing runs until the card is approved. The answer is the card's id, its state, the question the person is asked, and whether it can be decided in your client or only in Arke.",
    inputSchema: {
      type: "object",
      properties: { actions: { type: "array", minItems: 1, maxItems: 8, items: { type: "object" }, description: "World Chat actions, as describe_action shows them" } },
      required: ["actions"], additionalProperties: false,
    },
  },
  {
    name: "get_action",
    description: "Read a card you prepared: its state, and if it was decided, whether it was approved or denied, where and how fast. It changes nothing.",
    inputSchema: { type: "object", properties: { cardId: { type: "string" } }, required: ["cardId"], additionalProperties: false },
  },
  {
    name: "wait_for_action",
    description: "Wait up to two minutes for a card you prepared to be decided, then answer as get_action does. It changes nothing; a card still pending afterwards is not approved.",
    inputSchema: { type: "object", properties: { cardId: { type: "string" } }, required: ["cardId"], additionalProperties: false },
  },
] as const;
export const AGENT_CARD_TOOL_NAMES: ReadonlySet<string> = new Set(AGENT_CARD_TOOLS.map(tool => tool.name));
export const AGENT_WAIT_MS = 120_000;

export interface AgentCardsDeps {
  /** World Chat's own preparation of a turn's actions (`prepareTurnActions`). */
  prepareActions(store: WorldStore, turn: WorldChatActionTurn): Promise<readonly PreparedWorldChatAction[]>;
  /** The lifecycle Arke's own cards are bound and decided through. */
  lifecycle(store: WorldStore): ConversationActionLifecycle;
  /** Arke's decision path, the one a click in the Studio takes. */
  decide(store: WorldStore, decision: DecideConversationAction): Promise<ConversationActionDecisionResult>;
  /** A card on a thread changed: its row and, if open, its view. */
  cardChanged?(store: WorldStore, conversationId: ConversationId): Promise<void>;
  now?: () => number;
}

export interface AgentThreadRef {
  store: WorldStore;
  conversationId: ConversationId;
  client: { id: string; name: string };
  receipts: readonly WorldChatCheckReceipt[];
  signal?: AbortSignal;
}

/**
 * Where a card is decided. A card whose authority opens a chooser on the PC, or clones a voice, is
 * the person's in Arke only (R-24; voice cloning by the owner, 2026-11-29: a client can be driven
 * from a phone). And until the agent spend limits exist (R-29, which the owner will return to),
 * every card that costs money, or could, is Arke's: the limit is in effect zero.
 */
export function decidedOnlyInArke(card: ConversationActionCard): string | null {
  if (isRemoteHostConversationAction(card.actionKind)) return "This card opens a chooser or clones a voice on the PC. Decide it in Arke Studio.";
  const body = card.shown.body as Record<string, unknown>;
  const quoted = [body["estimatedMicroUsd"], body["enforceableCapMicroUsd"]].filter((n): n is number => typeof n === "number");
  const paid = quoted.length > 0 ? Math.max(...quoted) > 0 : typeof body["cost"] === "string";
  return paid ? "This card spends money. Decide it in Arke Studio." : null;
}

export class AgentCards {
  private readonly now: () => number;
  constructor(private readonly deps: AgentCardsDeps) { this.now = deps.now ?? Date.now; }

  async prepare(thread: AgentThreadRef, args: Record<string, unknown>): Promise<unknown> {
    const parsed = z.object({ actions: z.array(ModelWorldChatActionSchema).min(1).max(8) }).strict().safeParse(args);
    if (!parsed.success) throw new Error(`Those actions do not match their kinds. Read describe_action for the fields. ${parsed.error.issues[0]?.message ?? ""}`.trim());
    const at = new Date(this.now()).toISOString();
    const turn: WorldChatActionTurn = {
      conversationId: thread.conversationId, turnId: newId("turn") as TurnId, entryContext: { kind: "world" },
      existingCandidates: [], existingGroups: [], candidates: [], groups: [], bibleEdits: [], bibleBaseVersion: 0,
      sceneEdits: [], sceneBaseVersion: null, editorRequests: [], actions: parsed.data.actions,
      receipts: thread.receipts, at,
    };
    const prepared = await this.deps.prepareActions(thread.store, turn);
    const lifecycle = this.deps.lifecycle(thread.store);
    const cards: ConversationActionCard[] = [];
    let failed: { index: number; detail: string } | undefined;
    // In order: a later action may name an earlier one as its dependency, and its intent is only
    // valid once that one is durable.
    for (const [index, item] of prepared.entries()) {
      try { cards.push(await lifecycle.prepareIntent(item.intent, item.payload)); }
      catch (error) {
        // The earlier cards are bound and waiting (Codex on PR 3395). Answering with the error alone
        // hid them from the agent, whose retry then made a second set under new ids. They are
        // returned, with which action stopped the rest and why.
        failed = { index, detail: error instanceof Error ? error.message : "That action could not be prepared." };
        break;
      }
    }
    if (cards.length > 0) { try { await this.deps.cardChanged?.(thread.store, thread.conversationId); } catch { /* The cards are on disk. */ } }
    if (failed && cards.length === 0) throw new Error(failed.detail);
    return { cards: cards.map(card => this.describe(card, undefined)),
      ...(failed ? { failed: { action: failed.index, detail: failed.detail, notPrepared: prepared.length - cards.length } } : {}) };
  }

  async get(thread: AgentThreadRef, cardId: string): Promise<unknown> {
    const { card, decision } = await this.find(thread, cardId);
    return this.describe(card, decision);
  }

  async wait(thread: AgentThreadRef, cardId: string): Promise<unknown> {
    const until = this.now() + AGENT_WAIT_MS;
    for (;;) {
      const { card, decision } = await this.find(thread, cardId);
      if (!["pending", "stale"].includes(card.status) || this.now() >= until || thread.signal?.aborted) return this.describe(card, decision);
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  /**
   * The bridge's answer for the person (R-16): an Approve or Deny they submitted in the client.
   * Anything else never reaches here, so a declined or dismissed question leaves the card pending.
   */
  async decide(thread: AgentThreadRef, input: { cardId: string; decision: "approve" | "deny"; surface: AgentDecision["surface"]; shownAt: string; answeredAt: string }): Promise<{ status: number; body: unknown }> {
    const { card, loaded } = await this.find(thread, input.cardId);
    const arkeOnly = decidedOnlyInArke(card);
    if (arkeOnly) return { status: 409, body: { refused: "arke-only", detail: arkeOnly, card: this.describe(card, undefined) } };
    if (card.status !== "pending" && !(card.status === "stale" && input.decision === "deny")) {
      return { status: 409, body: { refused: "decided", detail: `That card is ${card.status}.`, card: this.describe(card, this.decisionOf(loaded, card)) } };
    }
    const shown = Date.parse(input.shownAt), answered = Date.parse(input.answeredAt);
    const answeredInMs = Math.max(0, Math.round(answered - shown));
    const requestId = ulid();
    /*
     * Where it was decided is written before the decision, not after (Codex on PR 3395). Arke's
     * decide records the decision and then runs the approved work before it returns, so a
     * provenance written afterwards left a window, as long as the work, in which get_action and
     * wait_for_action read the card as decided in Arke; a crash in it made that permanent and lost
     * the fast-answer flag. The fold counts this event only if its request becomes the card's
     * decision, so one whose decision is then refused names nothing.
     */
    const record: AgentDecision = { client: thread.client, actionId: card.actionId, requestId, decision: input.decision, surface: input.surface,
      shownAt: new Date(shown).toISOString(), answeredAt: new Date(answered).toISOString(), answeredInMs, fast: answeredInMs < AGENT_FAST_ANSWER_MS };
    let seq: number;
    try {
      await thread.store.ensureSchemaVersion(AGENT_DECISION_SCHEMA_VERSION, "agent-decision");
      const chat = new WorldChatStore(conversationDir(thread.store.dir, thread.conversationId));
      const appended = await thread.store.operationalWrite(
        () => chat.append({ type: "agent.decision", ...record }, { at: new Date(this.now()).toISOString(), expectedSeq: loaded.seq }),
        () => thread.store.getBundle().conversations);
      seq = appended.envelope.seq;
    } catch {
      // No record of where, no decision here: the card stays pending, for this client again or for Arke.
      return { status: 409, body: { refused: "sequence-mismatch", detail: "The thread changed. Read the card and answer again.", card: this.describe(card, undefined) } };
    }
    const result = await this.deps.decide(thread.store, {
      kind: "conversation-action-decide", worldId: thread.store.worldId, conversationId: thread.conversationId,
      actionId: card.actionId, expectedConversationSeq: seq, expectedStatus: card.status === "stale" ? "stale" : "pending",
      decision: input.decision, requestId,
      // A client stands where a paired phone stands for host work: belt and braces beside the Arke-only rule.
      hostActions: "refuse",
    });
    if (result.disposition !== "recorded") {
      const now = await this.find(thread, input.cardId).catch(() => null);
      return { status: 409, body: { refused: result.reason ?? "refused", detail: result.detail ?? "That card could not be decided.", ...(now ? { card: this.describe(now.card, this.decisionOf(now.loaded, now.card)) } : {}) } };
    }
    try { await this.deps.cardChanged?.(thread.store, thread.conversationId); } catch { /* The decision is on disk. */ }
    const after = await this.find(thread, input.cardId);
    return { status: 200, body: this.describe(after.card, this.decisionOf(after.loaded, after.card)) };
  }

  /** Whether a thread holds this card: the decision route looks through all of a client's threads. */
  async holds(store: WorldStore, conversationId: ConversationId, cardId: string): Promise<boolean> {
    const loaded = await new WorldChatService(store.dir).load(conversationId).catch(() => null);
    return loaded?.actions.some(one => one.actionId === cardId) === true;
  }

  private async find(thread: AgentThreadRef, cardId: string): Promise<{ card: ConversationActionCard; loaded: WorldChatLoaded; decision: AgentDecision | undefined }> {
    const loaded = await new WorldChatService(thread.store.dir).load(thread.conversationId);
    // Only this client's thread is searched: another client's card is unknown here, not forbidden.
    const card = loaded?.actions.find(one => one.actionId === cardId);
    if (!loaded || !card) throw new Error("No card by that id on your thread.");
    return { card, loaded, decision: this.decisionOf(loaded, card) };
  }

  private decisionOf(loaded: WorldChatLoaded, card: ConversationActionCard): AgentDecision | undefined {
    return loaded.agentDecisions?.find(one => one.actionId === card.actionId);
  }

  /** What an agent is told (R-18, R-20): the coordinator's own projection, and who decided where. */
  private describe(card: ConversationActionCard, decision: AgentDecision | undefined) {
    const decided = card.decision !== undefined;
    return {
      cardId: card.actionId, state: card.status, actionKind: card.actionKind,
      question: { title: card.shown.title, consequence: card.shown.consequence, affectedTargets: card.shown.affectedTargets,
        permissionReason: card.shown.permissionReason, body: card.shown.body },
      decidedIn: decidedOnlyInArke(card) ? "arke-only" : "client-or-arke",
      ...(decided ? { decision: {
        outcome: card.decision!.decision === "approve" ? "approved" : "denied",
        where: decision ? decision.surface : "arke",
        ...(decision ? { by: decision.client.name, answeredInMs: decision.answeredInMs, ...(decision.fast ? { fast: true } : {}) } : { by: "the person, in Arke" }),
      } } : {}),
      ...(card.statusDetail ? { detail: card.statusDetail } : {}),
    };
  }
}

export const AgentDecideBodySchema = z.object({
  cardId: z.string().min(1).max(200),
  decision: z.enum(["approve", "deny"]),
  surface: AgentDecisionSurfaceSchema,
  shownAt: z.string().datetime(),
  answeredAt: z.string().datetime(),
}).strict();
