import {
  AgentStandingApprovalActionSchema,
  type AgentGrantScope, type AgentStandingApprovalAction, type ConversationActionCard, type ConversationActionShownProjection,
} from "@arke-studio/contracts";
import { ConversationActionPreparationError, type ConversationActionAuthorityAdapter } from "../arke-actions/lifecycle.js";

/**
 * The standing-approval card (SPEC-067 R-25a; issue 3668): a paired agent asks for its later cards
 * to be approved without a question, and the person decides, in Arke Studio and nowhere else.
 *
 * It exists because an agent filling a world met three walls at once. "Approve all like this" was
 * never offered on a sheet or a Canon entry; an agent driven from a terminal could be given no
 * grant at all, since a grant is an answer in a client's form and `arke call` asks nothing; and a
 * grant ends with the agent's sessions, which from a terminal is every ten quiet minutes. The
 * person answered thirty-seven cards by hand, left the PC, and the work stopped.
 *
 * Like an install, this is no World Chat model action: Arke's assistant cannot ask to have its own
 * cards approved. Only `prepare_action` from a paired client reaches it (agent-cards.ts).
 *
 * The card's words are all the coordinator's. The agent passes scopes and no sentence, so there is
 * nothing of a model's on it for an Approve to be talked into (R-18), and what it lists is what
 * `agentGrantCovers` takes and no more: the lists here are prose for a person, and the rule in
 * contracts is what decides each card.
 *
 * Its authority is the card owner's memory, as a grant's is. A card does not carry its payload,
 * so what was asked is kept there from the card's making to its deciding; a Studio that restarts
 * has forgotten it, and the card then goes stale rather than turn something on that nobody in
 * this run of the Studio was asked about. That is also why recovery, which may run `execute`
 * again after a crash, can never start one.
 *
 * Approved, it is a grant for each scope, on the thread from that moment with its End, and
 * nothing else: there is no standing approval apart from the lines a person can read and end.
 */

export const AGENT_STANDING_APPROVAL_KIND = "agent-standing-approval";

export interface AgentStandingDeps {
  /** A request just carded, kept until its card is decided. */
  asked(actionId: string, request: AgentStandingApprovalAction): void;
  /** The request behind a card, or null once the Studio has restarted or the card was settled. */
  request(actionId: string): AgentStandingApprovalAction | null;
  /**
   * The scopes this client has on, on this thread, now: a standing approval's, or every scope
   * while the person's setting approves its cards without asking (R-25b), when a card asking for
   * one would call them over to turn on what is on.
   */
  live(clientId: string, conversationId: string): readonly AgentGrantScope[];
  /** Turn it on, from its approved card: a grant for each scope, written to the card's thread. The scopes that were given. */
  start(card: ConversationActionCard, request: AgentStandingApprovalAction): Promise<readonly AgentGrantScope[]>;
  forget(actionId: string): void;
}

/** A refusal written for the agent: why no card was made. The lifecycle passes these words on (agent-setup-card.ts). */
export class StandingCardRefusal extends ConversationActionPreparationError {}

const RESTARTED = "Arke Studio has restarted since this was asked. Ask again.";

/** The card as the person reads it: what will be approved without a question, what never will, and until when. */
export function standingCardShown(request: AgentStandingApprovalAction, worldId: string): ConversationActionShownProjection {
  const commands = [
    ...(request.scopes.includes("changes") ? [{ label: "Changes to this world",
      detail: "Sheets, Canon entries, voices, files from this world's inbox, productions, scenes and shots, takes accepted, the cut assembled. Each keeps its history or can be decided again." }] : []),
    ...(request.scopes.includes("free-generation") ? [{ label: "Generation with no charge",
      detail: "Pictures, clips, speech and music a model makes at no cost, such as one on this PC. They use this PC for as long as they run." }] : []),
    { label: "Never", detail: "Anything that spends, removes, exports, installs, opens a file chooser or clones a voice. Those still ask." },
    { label: "Until", detail: "This world or Arke Studio closes, a day passes, or you press End on its line on this thread." },
  ];
  return {
    title: `Approve ${request.client.name}'s cards without asking`,
    consequence: `Later cards from ${request.client.name} of these kinds are approved as they are prepared, without a question.`,
    affectedTargets: [{ kind: "world", id: worldId }],
    ripples: [], permissionReason: "world-administration",
    body: { family: "command", commands, undoAvailable: false,
      expectedResult: "Each card approved this way says so on this thread, under a line that names what is being approved." },
  };
}

export function agentStandingAdapter(deps: AgentStandingDeps): ConversationActionAuthorityAdapter {
  /** Everything asked for is already on, on the thread that asks: the card would turn on nothing. */
  const alreadyOn = (request: AgentStandingApprovalAction, conversationId: string): boolean => {
    const live = deps.live(request.client.id, conversationId);
    return request.scopes.every(scope => live.includes(scope));
  };
  return {
    actionKind: AGENT_STANDING_APPROVAL_KIND,
    async prepare({ intent, payload }) {
      const request = AgentStandingApprovalActionSchema.parse(payload);
      if (alreadyOn(request, intent.conversationId)) throw new StandingCardRefusal("That is already on. Prepare your cards: the ones it covers come back approved.");
      deps.asked(intent.actionId, request);
      return { authority: { kind: "world-store", id: intent.worldId }, authorityRevision: 1, shown: standingCardShown(request, intent.worldId) };
    },
    async validate(card) {
      const request = deps.request(card.actionId);
      if (!request) return { ok: false, reason: "stale", detail: RESTARTED };
      return alreadyOn(request, card.conversationId) ? { ok: false, reason: "stale", detail: "That is already on." } : { ok: true };
    },
    async execute(card) {
      const request = deps.request(card.actionId);
      if (!request) return { status: "stale", detail: RESTARTED };
      const given = await deps.start(card, request);
      deps.forget(card.actionId);
      // A grant that could not be written to the thread approves nothing: say so rather than report one that is not on.
      if (given.length === 0) return { status: "failed", detail: "The approval could not be recorded on the thread, so nothing is on. Ask again." };
      return { status: "completed", receipt: { kind: AGENT_STANDING_APPROVAL_KIND, id: card.actionId,
        summary: `On for a day, or until this world or Arke Studio closes${given.length < request.scopes.length ? ", for part of what was asked" : ""}. The cards it covers come back approved by its grants; every other card still asks.` } };
    },
    async deny(card) { deps.forget(card.actionId); },
    async settleStale(card) { deps.forget(card.actionId); },
    refusal: error => error instanceof StandingCardRefusal ? error.message : null,
  };
}
