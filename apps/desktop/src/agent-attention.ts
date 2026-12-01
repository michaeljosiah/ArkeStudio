/**
 * "A card is waiting for you in Arke" (SPEC-067 R-26). A paired agent prepared a card that has to
 * be decided in the Studio: the card is Arke-only, the client cannot ask anyone, a form cannot show
 * it, or it asked and nobody answered. The person is looking at their agent, not at the Studio, so
 * the Studio calls them over: the taskbar button flashes, and the approval window comes up above
 * other windows with the card in it (`agent-approval.ts`; design turn 290).
 *
 * The window stands where a Windows notification stood until it was built. Neither follows the
 * background-notification setting: that setting is about toasts for finished work, and a card an
 * agent is stopped on is a question, shown in the Studio's own window.
 *
 * With the Studio's window in front, nothing: the thread list has already moved the thread up and
 * shows the card, and a flash or a second window over the thing being looked at is noise.
 */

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
  /** Bring up the approval window, which reads what waits for itself. */
  callOver(): void;
}

export class AgentAttention {
  private flashing = false;

  constructor(private readonly deps: AgentAttentionDeps) {}

  cardWaiting(_card: WaitingAgentCard): void {
    if (this.deps.isFocused()) return;
    // A taskbar button is the quietest way a window has of saying it wants something.
    this.flashing = true;
    this.deps.flash(true);
    this.deps.callOver();
  }

  /** The window came to the front: Windows goes on flashing until it is told to stop. */
  focused(): void {
    if (!this.flashing) return;
    this.flashing = false;
    this.deps.flash(false);
  }
}
