import type { BackgroundNotificationPreference } from "@arke-studio/contracts";

/**
 * "A card is waiting for you in Arke" (SPEC-067 R-26). A paired agent prepared a card that has to
 * be decided in the Studio: the card is Arke-only, the client cannot ask anyone, a form cannot show
 * it, or it asked and nobody answered. The person is looking at their agent, not at the Studio, so
 * the Studio calls them over.
 *
 * R-26 asks for more than this does: a small approval window above other windows, naming the
 * client, that does not take keyboard focus. That window is new on-screen UI and waits for a
 * design turn. What is here needs no new screen: the taskbar button flashes, and a Windows
 * notification names the client and opens its thread, where the card already is. Deciding there
 * settles the card in the client too, since the agent reads it with get_action or wait_for_action.
 *
 * With the window in front, nothing: the thread list has already moved the thread up and shows
 * the card, and a flash or a toast over the thing being looked at is noise.
 */

/** One notification a client in this long. An agent that prepares ten cards at once has said one thing. */
export const AGENT_NOTICE_EVERY_MS = 30_000;

export interface WaitingAgentCard {
  worldId: string;
  conversationId: string;
  client: { id: string; name: string };
  /** The card's title as the coordinator projected it; never the model's account of the card. */
  title: string;
}

export interface AgentAttentionDeps {
  isFocused(): boolean;
  /** The taskbar button: start flashing, or stop. */
  flash(on: boolean): void;
  preference(): BackgroundNotificationPreference;
  /** One Windows notification. `open` runs on its click, after the window has been brought back. */
  notify(copy: { title: string; body: string }, open: () => void): void;
  /** Show a conversation in the window. */
  openThread(thread: { worldId: string; conversationId: string }): void;
  now?: () => number;
}

export const AGENT_NOTICE_BODY = "A card needs your decision.";

export class AgentAttention {
  private readonly now: () => number;
  private readonly noticedAt = new Map<string, number>();
  private flashing = false;

  constructor(private readonly deps: AgentAttentionDeps) {
    this.now = deps.now ?? Date.now;
  }

  cardWaiting(card: WaitingAgentCard): void {
    if (this.deps.isFocused()) return;
    // Every card flashes, whatever the notification setting says: that setting is about toasts,
    // and a taskbar button is the quietest way a window has of saying it wants something.
    this.flashing = true;
    this.deps.flash(true);
    if (this.deps.preference() === "off") return;
    const at = this.now();
    const last = this.noticedAt.get(card.client.id);
    if (last !== undefined && at - last < AGENT_NOTICE_EVERY_MS) return;
    this.noticedAt.set(card.client.id, at);
    const { worldId, conversationId } = card;
    this.deps.notify(
      // Generic on purpose, as the Studio's other notices are: a toast can show on a lock screen, and a
      // card's title can carry story words (a scene's name). The thread it opens shows the card.
      { title: `${card.client.name} is waiting in Arke Studio`, body: AGENT_NOTICE_BODY },
      () => this.deps.openThread({ worldId, conversationId }),
    );
  }

  /** The window came to the front: Windows goes on flashing until it is told to stop. */
  focused(): void {
    if (!this.flashing) return;
    this.flashing = false;
    this.deps.flash(false);
  }
}
