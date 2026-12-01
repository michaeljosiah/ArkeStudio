import { AGENT_APPROVAL_WIDTH, type AgentApprovalCard } from "@arke-studio/contracts";

/**
 * The approval window (SPEC-067 R-26; design turn 290). A paired agent's card has to be decided in
 * the Studio, and the person is looking at their agent: a small window of the Studio's own comes
 * up above other windows, bottom right, holding the card whole with its own Approve and Deny.
 *
 * This is the part that decides when there is a window and where; `agent-approval-window.ts` makes
 * the Electron window, and the page in it is the client's (`screens/agent-approval.tsx`). The page
 * draws the card with the client's own card component and decides through the coordinator command
 * a press on the thread sends, so a decision here is a decision in Arke and nothing new decides.
 * What crosses to the page from here is only which cards wait.
 *
 * The rules, from the turn:
 * - No window while the Studio's own window is in front: the thread already shows the card. And
 *   the Studio coming to the front closes one that is up.
 * - One window for every paired client, oldest card first. The page keeps its place as cards come
 *   and go; this side only sends the list.
 * - X is Decide later: it closes the window and decides nothing. The window does not come back for
 *   those cards by itself; a new card opens it again with the ones still waiting counted. So
 *   nothing is remembered here about what was dismissed: the coordinator's list is the cards that
 *   wait, and a window is opened only when a card arrives.
 * - A card decided anywhere leaves the window at once (R-17), and the last one closes it. Nothing
 *   tells this side a card was decided on its thread or in the client, so while the window is up
 *   the list is read again every second. Reading it is cheap beside an agent's own wait, which
 *   reads its thread twice as often.
 */

/** Rule 2: 16 px in from the right and bottom of the work area, and never taller than it less 32. */
export const APPROVAL_INSET = 16;
export const APPROVAL_READ_EVERY_MS = 1_000;
/** A page that never reports a height (it failed to load) is not left as a hidden window for ever. */
export const APPROVAL_READY_WITHIN_MS = 20_000;

export interface Rect { x: number; y: number; width: number; height: number }

/** The Electron window, as this side needs it. */
export interface ApprovalSurface {
  /** Move to these bounds, and show without taking the keyboard if it is not showing yet. */
  place(bounds: Rect): void;
  /** The cards that wait, and how tall the page may make itself. */
  send(cards: readonly AgentApprovalCard[], maxHeight: number): void;
  close(): void;
}

export interface AgentApprovalDeps {
  /** The cards that wait in the Studio now, oldest first (the coordinator's `studioCards`). */
  cards(): Promise<AgentApprovalCard[]>;
  studioFocused(): boolean;
  /** Make the window, hidden. `closed` runs once it is gone, however it went. */
  open(closed: () => void): ApprovalSurface;
  /** The primary display's work area: the screen less the taskbar. */
  workArea(): Rect;
  /** Bring the Studio forward on a thread. */
  openThread(thread: { worldId: string; conversationId: string }): void;
  every?: (ms: number, run: () => void) => () => void;
  after?: (ms: number, run: () => void) => () => void;
}

/** Where the window sits for a page this tall. */
export function approvalBounds(workArea: Rect, height: number): Rect {
  const tall = Math.max(1, Math.min(Math.ceil(height), approvalMaxHeight(workArea)));
  return { width: AGENT_APPROVAL_WIDTH, height: tall,
    x: workArea.x + workArea.width - AGENT_APPROVAL_WIDTH - APPROVAL_INSET, y: workArea.y + workArea.height - tall - APPROVAL_INSET };
}
export const approvalMaxHeight = (workArea: Rect): number => Math.max(1, workArea.height - 2 * APPROVAL_INSET);

export class AgentApproval {
  private surface: ApprovalSurface | null = null;
  private pageReady = false;
  private shown: AgentApprovalCard[] = [];
  private stops: Array<() => void> = [];
  private reading = false;
  private readAgain = false;
  private readonly every: NonNullable<AgentApprovalDeps["every"]>;
  private readonly after: NonNullable<AgentApprovalDeps["after"]>;

  constructor(private readonly deps: AgentApprovalDeps) {
    this.every = deps.every ?? ((ms, run) => { const timer = setInterval(run, ms); return () => clearInterval(timer); });
    this.after = deps.after ?? ((ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); });
  }

  /** A card waits in the Studio. Opens the window unless the Studio is what the person is looking at. */
  cardWaiting(): void {
    if (this.deps.studioFocused()) return;
    if (!this.surface) {
      const surface = this.deps.open(() => { if (this.surface === surface) this.gone(); });
      this.surface = surface;
      this.pageReady = false;
      this.stops = [
        this.every(APPROVAL_READ_EVERY_MS, () => void this.read()),
        this.after(APPROVAL_READY_WITHIN_MS, () => { if (this.surface === surface && !this.pageReady) this.close(); }),
      ];
    }
    void this.read();
  }

  /** The page is up and listening: it is sent what waits. */
  ready(): void {
    if (!this.surface) return;
    this.pageReady = true;
    if (this.shown.length > 0) this.surface.send(this.shown, approvalMaxHeight(this.deps.workArea()));
    else void this.read();
  }

  /** The page measured itself with its card drawn: the window takes that height and, the first time, shows. */
  resized(height: number): void {
    if (!this.surface || !this.pageReady || !Number.isFinite(height) || height < 1 || this.shown.length === 0) return;
    this.surface.place(approvalBounds(this.deps.workArea(), height));
  }

  /** X, Decide later: the window goes and every card stays pending on its thread. */
  later(): void { this.close(); }

  /** Open in Arke: the Studio comes forward on the card's thread, and the window goes. */
  openInArke(cardId: string): void {
    const card = this.shown.find(one => one.card.actionId === cardId)?.card;
    if (!card) return;
    this.deps.openThread({ worldId: card.worldId, conversationId: card.conversationId });
    this.close();
  }

  /** The Studio's own window came to the front: its thread shows the cards. */
  studioFocused(): void { this.close(); }

  /** The Studio is going, or its session ended: no window is left behind. */
  dispose(): void { this.close(); }

  private close(): void {
    const surface = this.surface;
    if (!surface) return;
    this.gone();
    surface.close();
  }

  private gone(): void {
    this.surface = null;
    this.pageReady = false;
    this.shown = [];
    for (const stop of this.stops.splice(0)) stop();
  }

  /** One read at a time; a read asked for meanwhile runs after it, so the newest card is never missed. */
  private async read(): Promise<void> {
    if (this.reading) { this.readAgain = true; return; }
    this.reading = true;
    try {
      do {
        this.readAgain = false;
        const surface = this.surface;
        if (!surface) return;
        let cards: AgentApprovalCard[];
        // A list that could not be read leaves the window as it is; the next read is a second away.
        try { cards = await this.deps.cards(); } catch { continue; }
        if (this.surface !== surface) return;
        if (cards.length === 0) {
          // A card announced while this read was out is not in its answer (Codex on PR 3433): the
          // read queued behind it is run before an empty list is taken for the last card decided.
          if (this.readAgain) continue;
          this.close();
          return;
        }
        this.shown = cards;
        if (this.pageReady) surface.send(cards, approvalMaxHeight(this.deps.workArea()));
      } while (this.readAgain);
    } finally { this.reading = false; }
  }
}
