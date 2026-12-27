import { dependencyOrder, ownCardEligible, ownCardRequestId, takesAway, type ConversationActionCard, type ConversationId } from "@arke-studio/contracts";
import type { ConversationActionLifecycle } from "../arke-actions/lifecycle.js";
import { WorldChatService } from "../world-chat/service.js";
import type { WorldStore } from "../world/store.js";

/** A card as it was just made ready, with what it was made from. */
export interface BoundOwnCard { readonly card: ConversationActionCard; readonly payload: unknown }

/** An answer landing beside this one moves the thread on; the card is read again this many times. */
const TRIES = 5;
const SETTLED: readonly string[] = ["failed", "cancelled", "denied", "stale", "superseded"];

/**
 * Applies Arke's own cards that take nothing away and cost nothing (SPEC-041 R-17a), through the
 * decision every Approve makes: the same checks, the same record, the same authority. What it does
 * not take stays as it was, a card waiting for the person.
 *
 * It takes only cards it was handed as they were made. One already waiting on a thread is never
 * swept up: the person has seen that one and left it, and it may be the version they do not want.
 * So a card that waits for an earlier one is remembered here and nowhere else, and after a restart
 * it asks.
 */
export class OwnCards {
  private readonly waiting = new Map<ConversationId, Set<string>>();

  constructor(private readonly deps: {
    readonly store: WorldStore;
    readonly lifecycle: () => Pick<ConversationActionLifecycle, "decide">;
    /** A card this rule takes and the decision would not: it asks, and the reason is kept for whoever looks. */
    readonly refused?: (refusal: { conversationId: string; actionId: string; actionKind: string; reason: string; detail?: string }) => void;
  }) {}

  /** The cards one answer made, in the order they depend on each other. */
  async bound(cards: readonly BoundOwnCard[]): Promise<void> {
    const keep = cards.filter(one => !takesAway(one.payload)).map(one => one.card);
    for (const card of dependencyOrder(keep)) await this.apply(card.conversationId, card.actionId);
  }

  /** The thread has something new on it: a card that waited for another may be able to go now. */
  async settle(conversationId: ConversationId): Promise<void> {
    for (const actionId of [...this.waiting.get(conversationId) ?? []]) await this.apply(conversationId, actionId);
  }

  private async apply(conversationId: ConversationId, actionId: string): Promise<void> {
    let kind = "unknown";
    try {
      for (let tried = 0; tried < TRIES; tried++) {
        const loaded = await new WorldChatService(this.deps.store.dir).load(conversationId);
        const card = loaded?.actions.find(one => one.actionId === actionId);
        if (!loaded || !card || card.status !== "pending" || !ownCardEligible(card)) break;
        kind = card.actionKind;
        const before = card.dependencies.map(id => loaded.actions.find(one => one.actionId === id)?.status ?? "failed");
        if (before.some(status => SETTLED.includes(status))) break;
        if (before.some(status => status !== "completed")) {
          this.waiting.set(conversationId, (this.waiting.get(conversationId) ?? new Set()).add(actionId));
          return;
        }
        const answer = await this.deps.lifecycle().decide({
          kind: "conversation-action-decide", worldId: this.deps.store.worldId, conversationId, actionId: card.actionId,
          expectedConversationSeq: loaded.seq, expectedStatus: "pending", decision: "approve",
          requestId: ownCardRequestId(actionId), ownRule: true,
        });
        if (answer.disposition === "recorded") break;
        if (answer.reason === "sequence-mismatch" && tried < TRIES - 1) continue;
        this.deps.refused?.({ conversationId, actionId, actionKind: kind, reason: answer.reason ?? "refused", ...(answer.detail ? { detail: answer.detail } : {}) });
        break;
      }
    } catch (error) {
      // The answer is saved and its card is on the thread: a rule that could not be followed asks.
      this.deps.refused?.({ conversationId, actionId, actionKind: kind, reason: "threw", detail: error instanceof Error ? error.message : String(error) });
    }
    this.waiting.get(conversationId)?.delete(actionId);
  }
}
