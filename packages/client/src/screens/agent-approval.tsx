// The approval window (SPEC-067 R-26; design turn 290, frames 290a to 290c): a paired agent's card
// that has to be decided in the Studio, in a small window above whatever the person is working in.
//
// The window is this client in a second Electron window, mounted in place of the app. The card in
// it is the thread's own `ConversationPermissionCard`, so every word is the coordinator's
// projection and its Approve and Deny send the command they send on the thread: a decision here
// is a decision in Arke. What is new is the frame round it: who is asking, how many wait, the way
// to the thread, and an X that decides nothing.
//
// Which cards wait is the host's to say, over the window's own channel. The window never opens
// the agent's conversation to find out: the open conversation is one slot shared with the
// Studio's window, and opening it here would turn that window's page.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MemoryRouter, useLocation } from "react-router";
import type { AgentApprovalCard } from "@arke-studio/contracts";
import { ConversationPermissionCard } from "../components/conversation.js";
import { Badge, IconButton } from "../components/ui.js";
import { ChevronLeft, ChevronRight, X } from "../components/icons.js";

/** The window's channel to its host. Mirrors `agentApproval` in apps/desktop/src/preload.ts. */
export interface AgentApprovalBridge {
  /** The cards that wait, oldest first, and how tall the window may be. Asks for them as it subscribes. */
  onCards(listener: (cards: AgentApprovalCard[], maxHeight: number) => void): () => void;
  /** How tall the window's content is now. The host sizes the window to it, and shows it the first time. */
  resize(height: number): void;
  later(): void;
  openInArke(cardId: string): void;
}

/**
 * Which card shows once the list has changed (turn 290, rule 5). The one showing stays while it
 * waits, wherever it now sits: a card that arrives joins the end and the window does not jump to
 * it. Once it is decided, the card that took its place shows, or the last one.
 */
export function cardShowing(cards: readonly AgentApprovalCard[], shown: { id: string | null; index: number }): number {
  const still = cards.findIndex(one => one.card.actionId === shown.id);
  return still >= 0 ? still : Math.max(0, Math.min(shown.index, cards.length - 1));
}

/** The frame's top and bottom edges (agent-approval.css): what the host's height holds besides the content. */
const EDGES = 2;

export function AgentApprovalWindow({ bridge }: { bridge: AgentApprovalBridge }) {
  const [waiting, setWaiting] = useState<{ cards: AgentApprovalCard[]; maxHeight: number }>({ cards: [], maxHeight: 0 });
  const [shown, setShown] = useState<{ id: string | null; index: number }>({ id: null, index: 0 });
  const fit = useRef<HTMLDivElement>(null);
  useEffect(() => bridge.onCards((cards, maxHeight) => setWaiting({ cards, maxHeight })), [bridge]);

  const { cards } = waiting;
  const index = cardShowing(cards, shown);
  const current = cards[index];
  const currentId = current?.card.actionId ?? null;
  useEffect(() => {
    if (currentId !== null && (currentId !== shown.id || index !== shown.index)) setShown({ id: currentId, index });
  }, [currentId, index, shown.id, shown.index]);

  // The window is as tall as its card (rule 2), so the page says how tall its content has come out:
  // the content's own height and the frame's two edges. The frame itself fills whatever window it
  // is given, because a window's height lands on whole device pixels and can come out a pixel over.
  useLayoutEffect(() => {
    const element = fit.current;
    if (!element) return;
    const report = () => bridge.resize(Math.ceil(element.getBoundingClientRect().height) + EDGES);
    report();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bridge, currentId]);

  if (!current) return null;
  const turn = (to: number) => { const next = cards[to]; if (next) setShown({ id: next.card.actionId, index: to }); };
  const client = current.client.name;
  return (
    <div className="fy-approval" role="dialog" aria-label={`${client} is waiting in Arke Studio`}>
      <div ref={fit} className="fy-approval__fit" style={waiting.maxHeight > 0 ? { maxHeight: waiting.maxHeight - EDGES } : undefined}>
      <div className="fy-approval__head">
        <strong className="fy-approval__client">{client}</strong>
        <Badge tone="outline">Your agent</Badge>
        {cards.length > 1 && <span className="fy-approval__turn">
          <IconButton label="Previous card" disabled={index === 0} onClick={() => turn(index - 1)}><ChevronLeft size={16} /></IconButton>
          <span className="fy-approval__count">{index + 1} of {cards.length}</span>
          <IconButton label="Next card" disabled={index === cards.length - 1} onClick={() => turn(index + 1)}><ChevronRight size={16} /></IconButton>
        </span>}
        <IconButton label="Decide later" className="fy-approval__later" onClick={() => bridge.later()}><X size={16} /></IconButton>
      </div>
      {/* Keyed by card: a card's own state (a press in flight, what it announced) is never the next card's. */}
      <div className="fy-approval__card">
        <MemoryRouter key={current.card.actionId}>
          <LeavesForArke leave={() => bridge.openInArke(current.card.actionId)} />
          <ConversationPermissionCard action={current.card} conversationSeq={current.conversationSeq} />
        </MemoryRouter>
      </div>
      <div className="fy-approval__foot">
        <button type="button" className="fy-fact__link" title={`Opens ${client}’s thread in Arke Studio`}
          onClick={() => bridge.openInArke(current.card.actionId)}>Open in Arke</button>
      </div>
      </div>
    </div>
  );
}

/**
 * A few cards send the person somewhere in the Studio (Review in Pages, Open Bench). This window
 * has no screens to go to, so a press that navigates is Open in Arke: the Studio comes forward on
 * the thread, where the same press works.
 */
function LeavesForArke({ leave }: { leave: () => void }) {
  const location = useLocation();
  const left = location.key !== "default";
  useEffect(() => { if (left) leave(); }, [left, leave]);
  return null;
}
