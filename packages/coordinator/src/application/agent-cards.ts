import { z } from "zod";
import {
  AGENT_DECISION_SCHEMA_VERSION, AGENT_EVERY_CARD_SCHEMA_VERSION, AGENT_FAST_ANSWER_MS, AGENT_GRANT_MS, AGENT_GRANT_SCHEMA_VERSION, AGENT_SETUP_SCHEMA_VERSION, AGENT_STANDING_MS, AgentDecisionSurfaceSchema, AgentSetupActionSchema, MAX_AGENT_GRANTS,
  AgentFileInboxActionSchema, AgentStandingActionSchema, AgentUseFiledPictureActionSchema, ModelWorldChatActionSchema, agentGrantCovers, agentSettingGrantKind, agentStandingGrantKind, isRemoteHostConversationAction, newId, ulid, type AgentFileInboxAction, type AgentSetupAction, type AgentStandingAction, type AgentUseFiledPictureAction, type ModelWorldChatAction,
  type AgentDecision, type AgentGrantEndReason, type AgentGrantScope, type AgentStandingApprovalAction, type ConversationActionCard, type ConversationActionDecisionResult, type ConversationId,
  type DecideConversationAction, type TurnId, type WorldChatCheckReceipt, type WorldChatLoaded,
} from "@arke-studio/contracts";
import type { ConversationActionLifecycle } from "../arke-actions/lifecycle.js";
import type { PreparedWorldChatAction, WorldChatActionTurn } from "../world-chat/actions.js";
import { WorldChatService } from "../world-chat/service.js";
import { conversationDir, WorldChatStore } from "../world-chat/store.js";
import type { WorldStore } from "../world/store.js";
import { AGENT_SETUP_INSTALL_KIND } from "./agent-setup-card.js";
import { AGENT_STANDING_APPROVAL_KIND, type AgentStandingDeps } from "./agent-standing-card.js";
import { AGENT_FILE_INBOX_KIND, AGENT_FILE_KINDS, AGENT_USE_FILED_PICTURE_KIND, type AgentCardMemory } from "./agent-file-cards.js";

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
 *
 * "Approve all like this" (R-25) is the one thing here that approves a card nobody was just asked
 * about, and it is still the person's answer: given once, with an approval, for later cards of the
 * same client, world and action kind. Only the cards Arke's own group approval takes are eligible,
 * never an Arke-only one, and each card a grant approves says so on the thread. A grant is kept in
 * memory and nowhere else, on purpose. It ends when the client's sessions are gone, when the world
 * closes, after eight hours, or when the owner ends it; and a Studio that restarts holds none,
 * because a grant must never outlive the session of the person who gave it.
 *
 * A standing approval (R-25a; issue 3668; agent-standing-card.ts) is the person saying that
 * answer in advance, on one card decided only in Arke. It is nothing but grants: one for each
 * scope it names, given as its card is approved and written to the thread as any grant is. They
 * differ from "Approve all like this" in two ways, which are the whole of what a standing
 * approval adds: each takes every card of its scope and not one kind, and each lasts a day and
 * outlives the client's sessions, where an agent driven from a terminal has a new session every
 * ten quiet minutes. So a standing approval is on the thread, with its End, from the moment it
 * is approved until it is over (Codex on PR 3669: one that came back only as cards arrived had
 * no line to end between sessions). Memory only, under the same rule: a Studio that restarts
 * has none.
 *
 * The person's setting (R-25b; Settings › Your agents, "Approve <agent>'s cards without asking")
 * is that standing approval set in Settings and kept, where a standing approval is asked for on a
 * card and ends with the Studio: after every restart the agent asked again and the person had to
 * find its card, which is the friction the owner asked to turn off (2026-12-16). It is grants
 * too, `agent-setting:<scope>`, given on the agent's thread as the first card of a scope arrives,
 * each on the record with its line, so every card it lets through says so. They take what a
 * standing approval's take, stay when the client's sessions go, and have no day: what keeps one
 * alive is the setting itself, asked every time a grant is used (`approvesWithoutAsking`), so the
 * card after the person turns it off is asked whether or not its line has closed yet. A restart
 * loses the grants and not the setting, which desktop main keeps with the pairing and changes only
 * from the Studio's own window: nothing here can turn it on.
 */

export const AGENT_CARD_TOOLS = [
  {
    name: "prepare_action",
    description: "Prepare work in Arke Studio as a card for the person to approve. Pass the same actions Arke's own assistant proposes (read describe_action for a kind's fields first), with checkReceiptIds naming reads this session made. Nothing runs until the card is approved. To install a component that get_studio_status lists under setup, pass {\"kind\":\"setup-install\",\"componentId\":\"<its id>\"} instead: that card states the download, the space and the licence. To file what you put in the world's inbox folder (get_inbox says where), pass {\"kind\":\"file-inbox\",\"files\":[\"<a file's name>\"],\"links\":[\"<a sheet or Canon id>\"]}; to make a filed picture a sheet's reference, {\"kind\":\"use-filed-picture\",\"artifactId\":\"<its id>\",\"change\":{\"operation\":\"main-photo\",\"sheetId\":\"<a character>\"}} (also main-photo-candidate, character-sheet, and location-view-candidate for a location). Neither needs a read or opens a file dialog. To ask that your later cards be approved without a question, for long work while the person is away, pass {\"kind\":\"standing-approval\",\"scopes\":[\"changes\"]} (add \"free-generation\" for generation that costs nothing): that card is decided only in Arke Studio, and it never covers a card that spends, removes, exports, installs or opens a chooser. The answer is the card's id, its state, the question the person is asked, and whether it can be decided in your client or only in Arke.",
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
  /** A thread's cards as its own screen is given them (the lifecycle's `project`). Absent, as they fold. */
  project?(store: WorldStore, cards: readonly ConversationActionCard[]): Promise<ConversationActionCard[]>;
  /** How many open grants a thread shows (the fold's `MAX_AGENT_GRANTS`); a test passes fewer. */
  openGrants?: number;
  /**
   * Whether the person has this client's cards approved without asking (R-25b), as desktop main
   * keeps it with the pairing. Asked each time a card is prepared and each time its grant is used,
   * never held. Absent, no client's are.
   */
  approvesWithoutAsking?(clientId: string): boolean;
  now?: () => number;
}

export interface AgentThreadRef {
  store: WorldStore;
  conversationId: ConversationId;
  client: { id: string; name: string };
  receipts: readonly WorldChatCheckReceipt[];
  signal?: AbortSignal;
  /** Whether the client still holds a session. A grant lasts until it disconnects, so one that already has is given none. */
  connected?: () => boolean;
}

/**
 * Where a card is decided. A card whose authority opens a chooser on the PC, or clones a voice, is
 * the person's in Arke only (R-24; voice cloning by the owner, 2026-11-29: a client can be driven
 * from a phone). And until the agent spend limits exist (R-29, which the owner will return to),
 * every card that costs money, or could, is Arke's: the limit is in effect zero.
 *
 * A setup card is the exception among the kinds a paired phone may not decide (the owner,
 * 2026-12-01): it may be answered in the client, where the person asked for the install. A phone
 * on remote access still cannot approve one; that restriction is the gateway's and is unchanged.
 *
 * What a phone on remote access may decide is another question, and the gateway's table answers
 * it kind by kind (REMOTE_AGENT_ACTION_ACCESS, issue 3673): a standing approval and the inbox's
 * two cards there, an install never. A standing approval is still Arke's alone to decide, on the
 * PC or on that phone: what it must not be is answered by the client it is for.
 */
export function decidedOnlyInArke(card: ConversationActionCard): string | null {
  // The client may answer these, whatever the gateway's table says of a phone: the inbox's cards open
  // nothing on the PC (agent-file-cards.ts), and an install was the owner's to allow where it was asked for.
  if (card.actionKind === AGENT_SETUP_INSTALL_KIND || AGENT_FILE_KINDS.has(card.actionKind)) return null;
  // Asked by the agent for the agent: a client that could answer it would be approving its own later cards (R-28).
  if (card.actionKind === AGENT_STANDING_APPROVAL_KIND) return "This card lets an agent's later cards be approved without a question. Decide it in Arke Studio.";
  if (isRemoteHostConversationAction(card.actionKind)) return "This card opens a chooser or clones a voice on the PC. Decide it in Arke Studio.";
  const body = card.shown.body as Record<string, unknown>;
  const quoted = [body["estimatedMicroUsd"], body["enforceableCapMicroUsd"]].filter((n): n is number => typeof n === "number");
  const paid = quoted.length > 0 ? Math.max(...quoted) > 0 : typeof body["cost"] === "string";
  return paid ? "This card spends money. Decide it in Arke Studio." : null;
}

/**
 * Whether a card may be approved by "Approve all like this", or carry it (R-25): an authored
 * change with no spend, removal, export, chooser or private material (contracts'
 * `agentGrantEligible`, which is Arke's group rule and the cards a world is filled with), and
 * then this surface's own: nothing that is decided only in Arke.
 */
export function grantEligible(card: ConversationActionCard): boolean {
  return grantCovers(card, "changes");
}

/**
 * Whether a grant of this scope takes this card. Generation that costs nothing is a standing
 * approval's alone (R-25a), and the person's setting's, which takes what a standing approval
 * takes by this same rule (R-25b).
 */
export function grantCovers(card: ConversationActionCard, scope: AgentGrantScope): boolean {
  // The person's setting, approving every card: what is decided only in Arke, what spends, removes
  // or exports, was theirs to leave asking, and they chose not to (the owner, 2026-12-19).
  if (scope === "everything") return true;
  return agentGrantCovers(card, scope) && decidedOnlyInArke(card) === null;
}

/**
 * What the sessions' owner reads off a card just handed to an agent (R-26): enough to tell the
 * person one waits in the Studio, in the coordinator's words. The agent is sent the whole card.
 */
export interface AgentCardView { cardId: string; state: string; decidedIn: "arke-only" | "client-or-arke"; question: { title: string } }
export interface AgentPrepared { cards: AgentCardView[]; failed?: { action: number; detail: string; notPrepared: number } }

interface Grant {
  key: string;
  grantId: string;
  client: { id: string; name: string };
  store: WorldStore;
  /** The thread the grant was given on, where its ending is written. */
  conversationId: ConversationId;
  actionKind: string;
  /** What it was given for: a card it approves is held to this, not only to its kind. */
  scope: AgentGrantScope;
  /**
   * What gave it: "Approve all like this" (`answer`), a standing approval's card (`standing`), or
   * the person's setting (`setting`). The last two take their scope's cards of any kind and stay
   * when the client's sessions go; how long each lasts is `GRANT_LASTS`.
   */
  from: GrantFrom;
  grantedAt: number;
  /** Closes the record and the owner's line on time. The setting's has no time to keep, and no timer. */
  timer?: NodeJS.Timeout;
}
type GrantFrom = "answer" | "standing" | "setting";
/** Eight hours, a day, and for as long as the setting is on, which `grantFor` asks each time. */
const GRANT_LASTS: Readonly<Record<GrantFrom, number>> = { answer: AGENT_GRANT_MS, standing: AGENT_STANDING_MS, setting: Number.POSITIVE_INFINITY };
const grantKey = (clientId: string, worldId: string, actionKind: string) => `${clientId}\0${worldId}\0${actionKind}`;

/** Requests remembered between a standing card's making and its deciding. Far more than wait at once. */
const ASKED_KEPT = 64;
const STANDING_SCOPES: readonly AgentGrantScope[] = ["changes", "free-generation"];
/** The setting's scopes: a standing approval's two, and every card, which only the setting gives (R-25b). */
const SETTING_SCOPES: readonly AgentGrantScope[] = [...STANDING_SCOPES, "everything"];

export class AgentCards {
  private readonly now: () => number;
  /** Live grants, by client, world and action kind. Memory only: see the note at the top. */
  private readonly grants = new Map<string, Grant>();
  /** Standing approvals asked for, whose card still waits: a card does not carry its payload. */
  private readonly asked = new Map<string, AgentStandingApprovalAction>();
  /** The same, for the cards that file from the inbox and use a filed picture (agent-file-cards.ts). */
  private readonly kept = new Map<string, unknown>();
  private readonly watched = new WeakSet<WorldStore>();
  constructor(private readonly deps: AgentCardsDeps) { this.now = deps.now ?? Date.now; }

  async prepare(thread: AgentThreadRef, args: Record<string, unknown>): Promise<AgentPrepared> {
    // World Chat's actions, and beside them the two that are an agent's alone: installing a managed
    // component (R-30), asking that its later cards be approved without a question (R-25a), and the
    // two that bring a file in with no file dialog (R-11, R-35; issue 3670).
    const parsed = z.object({ actions: z.array(z.union([AgentSetupActionSchema, AgentStandingActionSchema, AgentFileInboxActionSchema, AgentUseFiledPictureActionSchema,
      ModelWorldChatActionSchema])).min(1).max(8) }).strict().safeParse(args);
    if (!parsed.success) throw new Error(`Those actions do not match their kinds. Read describe_action for the fields. ${whereItFailed(args, parsed.error)}`.trim());
    const at = new Date(this.now()).toISOString();
    const turn: WorldChatActionTurn = {
      conversationId: thread.conversationId, turnId: newId("turn") as TurnId, entryContext: { kind: "world" },
      existingCandidates: [], existingGroups: [], candidates: [], groups: [], bibleEdits: [], bibleBaseVersion: 0,
      sceneEdits: [], sceneBaseVersion: null, editorRequests: [], actions: parsed.data.actions.filter((action): action is ModelWorldChatAction => !agentsOwn(action)),
      receipts: thread.receipts, at,
    };
    const lifecycle = this.deps.lifecycle(thread.store);
    const world = turn.actions.length > 0 ? await this.deps.prepareActions(thread.store, turn) : [];
    /*
     * A setup card is bound to the open world's thread like any other, and is no World Chat action:
     * its intent is made here, under its own kind, with nothing read behind it because it reads no
     * world. Its family is new to a world's history, so the world is raised before the first one.
     */
    const own = parsed.data.actions.filter(agentsOwn);
    if (own.some(action => action.kind === "setup-install")) await thread.store.ensureSchemaVersion(AGENT_SETUP_SCHEMA_VERSION, "agent-setup");
    type Bound = { intent: PreparedWorldChatAction["intent"]; payload: unknown };
    /*
     * A standing approval's card is a command card under an authority every build already has, so
     * it raises nothing: a build from before it reads the thread, and has only no way to act on
     * the card. It is bound to the client whose thread this is, by the pairing's own id and name.
     */
    const bind = (action: AgentOwnAction): Bound => {
      const worldId = thread.store.worldId;
      const [actionKind, payload]: readonly [string, Record<string, unknown>] =
        action.kind === "setup-install" ? [AGENT_SETUP_INSTALL_KIND, { worldId, componentId: action.componentId }]
        : action.kind === "standing-approval" ? [AGENT_STANDING_APPROVAL_KIND, { worldId, client: thread.client, scopes: action.scopes }]
        : action.kind === "file-inbox" ? [AGENT_FILE_INBOX_KIND, { worldId, files: action.files, links: action.links, ...(action.productionId !== undefined ? { productionId: action.productionId } : {}) }]
        : [AGENT_USE_FILED_PICTURE_KIND, { worldId, artifactId: action.artifactId, change: action.change }];
      const bound = { kind: actionKind, ...payload };
      // What the card is about, as its thread lists it: the sheet a picture is for, and otherwise the world.
      const targets = action.kind === "use-filed-picture" ? [{ kind: "sheet", id: action.change.sheetId }] : [{ kind: "world", id: worldId }];
      return { payload: bound, intent: lifecycle.createIntent({ conversationId: thread.conversationId, turnId: turn.turnId, worldId,
        actionKind, targets, payload: bound, baseObservations: [], createdAt: at }) };
    };
    // In the order the agent gave them, when World Chat's preparation answered one for one.
    let next = 0;
    const prepared: Array<Bound | (() => Bound)> = world.length === turn.actions.length
      ? parsed.data.actions.map(action => agentsOwn(action) ? () => bind(action) : world[next++]!)
      : [...world, ...own.map(action => () => bind(action))];
    const cards: ConversationActionCard[] = [];
    let failed: { index: number; detail: string } | undefined;
    // In order: a later action may name an earlier one as its dependency, and its intent is only
    // valid once that one is durable.
    for (const [index, made] of prepared.entries()) {
      // An agent's own intent is made in its turn, inside the try: an unknown kind of refusal there is that action's, not the call's.
      try { const item = typeof made === "function" ? made() : made; cards.push(await lifecycle.prepareIntent(item.intent, item.payload)); }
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
    // In order again: a card a grant approves runs before the next is looked at, so one that
    // depends on it finds it completed.
    const described: AgentCardView[] = [];
    for (const card of cards) described.push(await this.approveByGrant(thread, card) ?? this.describe(card, undefined));
    return { cards: described,
      ...(failed ? { failed: { action: failed.index, detail: failed.detail, notPrepared: prepared.length - cards.length } } : {}) };
  }

  /**
   * A card just bound, approved at once if a live grant of this client's covers it: "Approve all
   * like this" for its kind (R-25), a standing approval's for its scope (R-25a), or, with the
   * person's setting on, the setting's for its scope, given here if this is the first such card
   * on the thread (R-25b). It goes through the decision path a person's answer takes, provenance
   * first, and says it was the grant. Null when no grant covers it; and a grant whose approval is
   * refused (the card went stale, the thread moved, a dependency has not completed) leaves the
   * card pending, as asked.
   */
  private async approveByGrant(thread: AgentThreadRef, bound: ConversationActionCard): Promise<AgentCardView | null> {
    try {
      if (!this.coveringGrant(thread, bound) && !(await this.settingGrant(thread, bound))) return null;
      // An agent reads while it prepares, and each read moves the thread: a person would be told
      // to answer again, and nobody is here to. So a moved thread is read again, a few times.
      for (let attempt = 0; ; attempt++) {
        const { card, loaded, decision } = await this.find(thread, bound.actionId);
        const grant = card.status === "pending" ? this.coveringGrant(thread, card) : null;
        if (!grant) return attempt === 0 ? null : this.describe(card, decision);
        const at = this.now();
        const answer = await this.record(thread, card, loaded, { decision: "approve", surface: "session-grant", shownAt: at, answeredAt: at, grantId: grant.grantId, scope: grant.scope });
        // A recorded decision answers with the card as it then stands (`record`).
        if (answer.status === 200) return answer.body as AgentCardView;
        if (attempt < 2 && (answer.body as { refused?: string }).refused === "sequence-mismatch") continue;
        const now = await this.find(thread, bound.actionId);
        return this.describe(now.card, now.decision);
      }
    } catch { return null; }
  }

  /** The live grant that takes this card: its kind's own, or a standing approval's or the setting's for a scope that covers it. */
  private coveringGrant(thread: Pick<AgentThreadRef, "client" | "store" | "conversationId">, card: ConversationActionCard): Grant | null {
    const kinds = [card.actionKind, ...STANDING_SCOPES.map(agentStandingGrantKind), ...SETTING_SCOPES.map(agentSettingGrantKind)];
    for (const kind of kinds) {
      const grant = this.grantFor(thread.client.id, thread.store, thread.conversationId, kind);
      if (grant && grantCovers(card, grant.scope)) return grant;
    }
    return null;
  }

  /**
   * The setting's grant for this card's scope (R-25b), given on this thread now: the person has
   * this client's cards approved without asking, a scope takes the card, and no line of the
   * setting's for that scope is open here yet. One a scope, as a standing approval's, so the
   * thread shows at most two lines however many kinds arrive. Null when the setting is off, when
   * no scope takes the card, or when the grant could not be written: a card the record cannot say
   * was approved is asked.
   */
  private async settingGrant(thread: AgentThreadRef, card: ConversationActionCard): Promise<Grant | null> {
    if (!this.settingOn(thread.client.id)) return null;
    // The narrowest scope that takes the card, so the thread's line says what kind of card it was;
    // anything neither takes (a take import, a paid generation, a removal) is every card's.
    const scope = STANDING_SCOPES.find(one => grantCovers(card, one)) ?? "everything";
    return this.give(thread, { actionKind: agentSettingGrantKind(scope), actionId: card.actionId }, scope, "setting");
  }

  private settingOn(clientId: string): boolean {
    return this.deps.approvesWithoutAsking?.(clientId) === true;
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
   * A card as attention needs it (R-26): whether it still waits for an answer, and its title in the
   * coordinator's words. It changes nothing; a card decided since has nobody left to call over.
   */
  async waiting(thread: AgentThreadRef, cardId: string): Promise<{ pending: boolean; state: string; title: string }> {
    const { card } = await this.find(thread, cardId);
    return { pending: card.status === "pending", state: card.status, title: card.shown.title };
  }

  /**
   * A thread's cards for the Studio's approval window (R-26; design turn 290): those of `cardIds`
   * still pending, as the thread's own screen draws them, with the position a decision there must
   * name. The window decides through Arke's own command, as the thread does, so nothing here does.
   */
  async studio(store: WorldStore, conversationId: ConversationId, cardIds: readonly string[]): Promise<{ seq: number; cards: ConversationActionCard[] }> {
    // A thread deleted since loads as nothing, and so holds no card; one that cannot be read throws, and its cards are kept.
    const loaded = await new WorldChatService(store.dir).load(conversationId);
    const pending = loaded?.actions.filter(card => card.status === "pending" && cardIds.includes(card.actionId)) ?? [];
    if (!loaded || pending.length === 0) return { seq: loaded?.seq ?? 0, cards: [] };
    return { seq: loaded.seq, cards: this.deps.project ? await this.deps.project(store, pending) : pending };
  }

  /**
   * The bridge's answer for the person (R-16): an Approve or Deny they submitted in the client.
   * Anything else never reaches here, so a declined or dismissed question leaves the card pending.
   *
   * With `grant`, the Approve was "Approve all like this" (R-25). A card that cannot carry one is
   * not approved without it: the person is told the grant was refused and answers again, because
   * an answer is never turned into a different one.
   */
  async decide(thread: AgentThreadRef, input: { cardId: string; decision: "approve" | "deny"; surface: Exclude<AgentDecision["surface"], "session-grant">; shownAt: string; answeredAt: string; grant?: boolean }): Promise<{ status: number; body: unknown }> {
    const { card, loaded } = await this.find(thread, input.cardId);
    const arkeOnly = decidedOnlyInArke(card);
    if (arkeOnly) return { status: 409, body: { refused: "arke-only", detail: arkeOnly, card: this.describe(card, undefined) } };
    if (card.status !== "pending" && !(card.status === "stale" && input.decision === "deny")) {
      return { status: 409, body: { refused: "decided", detail: `That card is ${card.status}.`, card: this.describe(card, this.decisionOf(loaded, card)) } };
    }
    if (input.grant) {
      const why = input.decision !== "approve" || !grantEligible(card) ? "This card is approved one at a time. Answer again without approving all."
        : thread.connected?.() === false ? "Your agent has no open session with Arke Studio. Answer again without approving all." : null;
      if (why) return { status: 409, body: { refused: "grant-not-eligible", detail: why, card: this.describe(card, undefined) } };
    }
    const answer = await this.record(thread, card, loaded, { decision: input.decision, surface: input.surface,
      shownAt: Date.parse(input.shownAt), answeredAt: Date.parse(input.answeredAt), asGroup: input.grant === true });
    if (answer.status !== 200 || !input.grant) return answer;
    const grant = await this.give(thread, card, "changes", "answer");
    return { status: 200, body: { ...(answer.body as object), ...(grant
      ? { grant: { grantId: grant.grantId, actionKind: grant.actionKind, until: new Date(grant.grantedAt + AGENT_GRANT_MS).toISOString() } }
      : { grantNotGiven: "The card was approved, but the grant could not be recorded. Later cards will be asked." }) } };
  }

  /** One decision, a person's or a grant's, through Arke's own path: where it was made first, then the decision. */
  private async record(thread: AgentThreadRef, card: ConversationActionCard, loaded: WorldChatLoaded, input: {
    decision: "approve" | "deny"; surface: AgentDecision["surface"]; shownAt: number; answeredAt: number;
    /** The grant approving this card. Its approval is nobody's quick answer, so it is never flagged fast. */
    grantId?: string;
    /** What that grant was given for. Absent, an authored change. */
    scope?: AgentGrantScope;
    /** The approval carries a grant, so the lifecycle holds the card to a grant's rule as it decides. */
    asGroup?: boolean;
  }): Promise<{ status: number; body: unknown }> {
    const answeredInMs = Math.max(0, Math.round(input.answeredAt - input.shownAt));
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
      shownAt: new Date(input.shownAt).toISOString(), answeredAt: new Date(input.answeredAt).toISOString(), answeredInMs,
      fast: input.grantId === undefined && answeredInMs < AGENT_FAST_ANSWER_MS, ...(input.grantId ? { grantId: input.grantId } : {}) };
    let seq: number;
    try {
      await thread.store.ensureSchemaVersion(input.grantId ? AGENT_GRANT_SCHEMA_VERSION : AGENT_DECISION_SCHEMA_VERSION, "agent-decision");
      // Ended while this card was being read: the grant approves nothing more.
      if (input.grantId && !this.grantLive(input.grantId)) throw new Error("The grant ended.");
      const chat = new WorldChatStore(conversationDir(thread.store.dir, thread.conversationId));
      const appended = await thread.store.operationalWrite(
        () => chat.append({ type: "agent.decision", ...record }, { at: new Date(this.now()).toISOString(), expectedSeq: loaded.seq }),
        () => thread.store.getBundle().conversations);
      seq = appended.envelope.seq;
    } catch {
      // No record of where, no decision here: the card stays pending, for this client again or for Arke.
      return { status: 409, body: { refused: "sequence-mismatch", detail: "The thread changed. Read the card and answer again.", card: this.describe(card, undefined) } };
    }
    // Checked again at the decision, not only before the write above (Codex on PR 3408): the owner
    // can press End, or the client's last session can go, while that write is awaited. The
    // provenance just written then names nothing, as any answer whose decision did not stand.
    if (input.grantId && !this.grantLive(input.grantId)) {
      return { status: 409, body: { refused: "grant-ended", detail: "The grant ended. This card waits for an answer.", card: this.describe(card, undefined) } };
    }
    const result = await this.deps.decide(thread.store, {
      kind: "conversation-action-decide", worldId: thread.store.worldId, conversationId: thread.conversationId,
      actionId: card.actionId, expectedConversationSeq: seq, expectedStatus: card.status === "stale" ? "stale" : "pending",
      decision: input.decision, requestId,
      // A grant's reach is its scope's rule, so the lifecycle checks it too, against the card it folds itself.
      ...(input.grantId || input.asGroup ? { agentGrant: input.scope ?? "changes" as const } : {}),
      // A client stands where a paired phone stands for host work: belt and braces beside the Arke-only
      // rule. A setup card is the one host kind a client may answer (`decidedOnlyInArke`). The person's
      // setting approving every card is the person's answer, given in advance (R-25b, 2026-12-19), so
      // a take import or a file import it approves runs as it would from the Studio (Codex on PR 3805).
      ...(card.actionKind === AGENT_SETUP_INSTALL_KIND || AGENT_FILE_KINDS.has(card.actionKind) || (input.grantId !== undefined && input.scope === "everything")
        ? {} : { hostActions: "refuse" as const }),
    });
    if (result.disposition !== "recorded") {
      const now = await this.find(thread, card.actionId).catch(() => null);
      // The lifecycle's own word for a card its group rule will not take: for an answer that asked for a grant, that is the grant refused.
      const refused = input.asGroup && result.reason === "validation-refused" ? "grant-not-eligible" : result.reason ?? "refused";
      return { status: 409, body: { refused, detail: result.detail ?? "That card could not be decided.", ...(now ? { card: this.describe(now.card, this.decisionOf(now.loaded, now.card)) } : {}) } };
    }
    try { await this.deps.cardChanged?.(thread.store, thread.conversationId); } catch { /* The decision is on disk. */ }
    const after = await this.find(thread, card.actionId);
    return { status: 200, body: this.describe(after.card, this.decisionOf(after.loaded, after.card)) };
  }

  /**
   * The grant an approval carried, written to the thread and then held (R-25). Written first: a
   * grant with no record would approve cards that name a grant nobody can find. Null when it could
   * not be written, or when the world or the client went while it was.
   */
  private async give(thread: AgentThreadRef, card: Pick<ConversationActionCard, "actionKind" | "actionId">, scope: AgentGrantScope, from: GrantFrom): Promise<Grant | null> {
    const lasts = GRANT_LASTS[from];
    const existing = this.grantFor(thread.client.id, thread.store, thread.conversationId, card.actionKind);
    if (existing) return existing;
    // One grant a client, world and kind: a grant given on another thread ends as this one begins.
    const elsewhere = this.grants.get(grantKey(thread.client.id, thread.store.worldId, card.actionKind));
    if (elsewhere) await this.end(elsewhere, "ended-in-arke");
    /*
     * A thread shows so many open grants and no more: past that, the fold drops the oldest line,
     * and its End with it (Codex on PR 3669). Now that a grant may be given for more kinds than
     * there are lines, a grant nobody can see or end must not go on approving. So the oldest
     * makes room in writing, as one whose time is up, before this one takes its place; its kind
     * is asked again. A standing approval's two, and the setting's, are never the ones to go.
     */
    const shown = this.deps.openGrants ?? MAX_AGENT_GRANTS;
    const open = [...this.grants.values()].filter(one => one.store === thread.store && one.conversationId === thread.conversationId);
    const making = open.filter(one => one.from === "answer").sort((a, b) => a.grantedAt - b.grantedAt);
    for (const oldest of making.slice(0, Math.max(0, open.length - shown + 1))) await this.end(oldest, "expired");
    const at = this.now(), grantId = ulid();
    try {
      await thread.store.ensureSchemaVersion(scope === "everything" ? AGENT_EVERY_CARD_SCHEMA_VERSION : AGENT_GRANT_SCHEMA_VERSION, "agent-grant");
      const chat = new WorldChatStore(conversationDir(thread.store.dir, thread.conversationId));
      await thread.store.operationalWrite(
        () => chat.append({ type: "agent.grant", client: thread.client, grantId, actionKind: card.actionKind, fromActionId: card.actionId,
          grantedAt: new Date(at).toISOString() }, { at: new Date(at).toISOString() }),
        () => thread.store.getBundle().conversations);
    } catch { return null; }
    const key = grantKey(thread.client.id, thread.store.worldId, card.actionKind);
    // The clock is checked each time a grant is used; the timer only closes the record and the owner's line on time.
    // The setting's has no time to keep (and setTimeout would read an infinite delay as one millisecond).
    const timer = Number.isFinite(lasts) ? setTimeout(() => { void this.endGrant(grantId, "expired"); }, lasts) : undefined;
    timer?.unref?.();
    const grant: Grant = { key, grantId, client: thread.client, store: thread.store, conversationId: thread.conversationId, actionKind: card.actionKind, scope, from, grantedAt: at, ...(timer ? { timer } : {}) };
    this.grants.set(key, grant);
    this.watch(thread.store);
    if (thread.store.closingSignal.aborted) { await this.end(grant, "world-closed"); return null; }
    if (thread.connected?.() === false) { await this.end(grant, "client-disconnected"); return null; }
    try { await this.deps.cardChanged?.(thread.store, thread.conversationId); } catch { /* The grant is on disk. */ }
    return grant;
  }

  /** The live grant covering a client's cards of one kind in one open world, or null. */
  private grantFor(clientId: string, store: WorldStore, conversationId: ConversationId, actionKind: string): Grant | null {
    const grant = this.grants.get(grantKey(clientId, store.worldId, actionKind));
    // A world closed and opened again is another store: nothing given before the close reaches it.
    // And a grant reaches only the thread it was given on (Codex on PR 3408): its record and its
    // End live there, so on another thread, or after that thread is deleted, it would approve
    // cards with nothing on screen to say why and nothing to stop it.
    if (!grant || grant.store !== store || grant.conversationId !== conversationId) return null;
    if (this.now() - grant.grantedAt >= GRANT_LASTS[grant.from]) { void this.end(grant, "expired"); return null; }
    // The setting's lasts while the setting is on (R-25b). Turned off, or gone with its pairing,
    // the next card is asked, whether or not the line has been closed yet.
    if (grant.from === "setting" && !this.settingOn(grant.client.id)) { void this.end(grant, "ended-in-arke"); return null; }
    return grant;
  }

  /** Whether a grant is alive now. The thread's record cannot say: see the note at the top. */
  grantLive(grantId: string): boolean {
    const grant = [...this.grants.values()].find(one => one.grantId === grantId);
    return grant !== undefined && this.grantFor(grant.client.id, grant.store, grant.conversationId, grant.actionKind) === grant;
  }

  /** The owner ends one grant in Arke. True when it was alive. */
  async endGrant(grantId: string, reason: AgentGrantEndReason = "ended-in-arke"): Promise<boolean> {
    const grant = [...this.grants.values()].find(one => one.grantId === grantId);
    if (!grant) return false;
    await this.end(grant, reason);
    return true;
  }

  /**
   * Every grant of one client's, or of all: its sessions are gone, it was revoked, or the owner
   * ended them. A standing approval's grants, and the setting's, stay when the sessions go, which
   * is what each is for; a revoke and the owner's word end them like any other.
   */
  async endGrantsFor(clientId: string | undefined, reason: AgentGrantEndReason): Promise<void> {
    await Promise.all([...this.grants.values()]
      .filter(grant => (clientId === undefined || grant.client.id === clientId) && !(grant.from !== "answer" && reason === "client-disconnected"))
      .map(grant => this.end(grant, reason)));
  }

  /**
   * The person turned "Approve without asking" off for a client (R-25b), in Settings: the lines
   * it opened end now, on every thread, in writing, rather than as that client's next card finds
   * the setting off. Nothing else of the client's ends: a grant they gave on a card is theirs.
   */
  async settingTurnedOff(clientId: string): Promise<void> {
    await Promise.all([...this.grants.values()]
      .filter(grant => grant.from === "setting" && grant.client.id === clientId)
      .map(grant => this.end(grant, "ended-in-arke")));
  }

  /** A world is closing: its grants end with it, and before its sessions do, so the record says why. */
  async worldClosed(store: WorldStore): Promise<void> {
    await Promise.all([...this.grants.values()].filter(grant => grant.store === store).map(grant => this.end(grant, "world-closed")));
  }

  /**
   * What an agent's file cards keep between their making and their deciding (agent-file-cards.ts):
   * this run's memory only, as for a standing approval, so a card from before a restart goes stale.
   */
  memory(): AgentCardMemory {
    return {
      keep: (actionId, payload) => {
        this.kept.set(actionId, payload);
        if (this.kept.size > ASKED_KEPT) this.kept.delete(this.kept.keys().next().value!);
      },
      recall: actionId => this.kept.get(actionId),
      forget: actionId => { this.kept.delete(actionId); },
    };
  }

  /**
   * What a standing-approval card's authority asks of this owner (agent-standing-card.ts), for one
   * open world. What an agent asked is kept from the card's making to its deciding, because a card
   * does not carry its payload; and it is this run's memory only, so a card from before a restart
   * finds nothing here and goes stale.
   */
  standingDeps(store: WorldStore): AgentStandingDeps {
    return {
      asked: (actionId, request) => {
        this.asked.set(actionId, request);
        if (this.asked.size > ASKED_KEPT) this.asked.delete(this.asked.keys().next().value!);
      },
      request: actionId => this.asked.get(actionId) ?? null,
      forget: actionId => { this.asked.delete(actionId); },
      // On the thread that asks, and no other (Codex on PR 3669): a grant reaches only the thread
      // it was given on, so one left on a thread since archived must not refuse its replacement.
      // The person's setting is every scope on every thread (R-25b): a standing approval asked for
      // under it would call them over to turn on what is already on, so it is refused as on.
      live: (clientId, conversationId) => this.settingOn(clientId) ? STANDING_SCOPES
        : STANDING_SCOPES.filter(scope => this.grantFor(clientId, store, conversationId, agentStandingGrantKind(scope)) !== null),
      start: async (card, request) => {
        const thread: AgentThreadRef = { store, conversationId: card.conversationId as ConversationId, client: request.client, receipts: [] };
        const given: AgentGrantScope[] = [];
        // One grant a scope, in the order asked, each on the record before the next: what is on is what the thread says.
        for (const scope of request.scopes) if (await this.give(thread, { actionKind: agentStandingGrantKind(scope), actionId: card.actionId }, scope, "standing")) given.push(scope);
        return given;
      },
    };
  }

  private watch(store: WorldStore): void {
    if (this.watched.has(store)) return;
    this.watched.add(store);
    store.closingSignal.addEventListener("abort", () => { void this.worldClosed(store); }, { once: true });
  }

  /**
   * Gone from memory at once, so it approves nothing from this line on; then written to its
   * thread, best effort. A world that is closing may refuse the write, and a grant with no ending
   * on record is ended all the same: the record is not what keeps one alive.
   */
  private end(grant: Grant, reason: AgentGrantEndReason): Promise<void> {
    if (this.grants.get(grant.key) !== grant) return Promise.resolve();
    this.grants.delete(grant.key);
    clearTimeout(grant.timer);
    const at = new Date(this.now()).toISOString();
    return (async () => {
      try {
        const chat = new WorldChatStore(conversationDir(grant.store.dir, grant.conversationId));
        await grant.store.operationalWrite(async () => {
          // A thread deleted since is not written back into being.
          if (await chat.readMeta()) await chat.append({ type: "agent.grant-ended", grantId: grant.grantId, endedAt: at, reason }, { at });
        }, () => grant.store.getBundle().conversations);
      } catch { /* Ended all the same. */ }
      try { await this.deps.cardChanged?.(grant.store, grant.conversationId); } catch { /* The line goes at the next refresh. */ }
    })();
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
      decidedIn: decidedOnlyInArke(card) ? "arke-only" as const : "client-or-arke" as const,
      // The client may offer "Approve all like this" with this card's question (R-25).
      ...(card.status === "pending" && grantEligible(card) ? { grantable: true } : {}),
      ...(decided ? { decision: {
        outcome: card.decision!.decision === "approve" ? "approved" : "denied",
        where: decision ? decision.surface : "arke",
        // A grant's approval was nobody's answer just now, so it has no speed to report (R-20).
        ...(decision?.surface === "session-grant" ? { by: decision.client.name, grantId: decision.grantId }
          : decision ? { by: decision.client.name, answeredInMs: decision.answeredInMs, ...(decision.fast ? { fast: true } : {}) } : { by: "the person, in Arke" }),
      } } : {}),
      ...(card.statusDetail ? { detail: card.statusDetail } : {}),
      // What the approved work left, in the authority's words. For an install, `completed` is the
      // card's and the download is not: this is where the agent reads that it has only started.
      ...(card.receipt ? { result: card.receipt.summary } : {}),
    };
  }
}

/**
 * The first thing wrong with what an agent passed, and where: `actions[3].role: String must contain
 * at most 28 character(s)` (issue 3666). The message alone left an agent with eight actions to
 * bisect.
 *
 * Each action is read again against the schema its own `kind` selects, because the union the whole
 * call is parsed with cannot say which branch was meant: a sheet with one field too long fails the
 * setup branch as well, at `kind`, and that is not the news. Inside an action a wrong shape may
 * still come back as one "Invalid input" holding each alternative's own issues; the deepest of
 * those is the one about the field.
 */
function whereItFailed(args: Record<string, unknown>, error: z.ZodError): string {
  const deepest = (issues: readonly z.ZodIssue[]): z.ZodIssue | undefined => {
    let best: z.ZodIssue | undefined;
    for (const issue of issues) {
      const inner = issue.code === "invalid_union" ? deepest(issue.unionErrors.flatMap(one => one.issues)) : undefined;
      const one = inner && inner.path.length > issue.path.length ? inner : issue;
      if (!best || one.path.length > best.path.length) best = one;
    }
    return best;
  };
  const named = (prefix: ReadonlyArray<string | number>, issue: z.ZodIssue | undefined): string => {
    if (!issue) return "";
    const at = [...prefix, ...issue.path].reduce<string>((text, part) => typeof part === "number" ? `${text}[${part}]` : text ? `${text}.${part}` : part, "");
    return at ? `${at}: ${issue.message}` : issue.message;
  };
  const actions = Array.isArray(args["actions"]) ? args["actions"] as unknown[] : [];
  for (const [index, action] of actions.entries()) {
    const kind = action !== null && typeof action === "object" ? (action as { kind?: unknown }).kind : undefined;
    const own = (typeof kind === "string" && OWN_ACTIONS[kind] || ModelWorldChatActionSchema).safeParse(action);
    if (!own.success) return named(["actions", index], deepest(own.error.issues));
  }
  // Every action is its kind's shape, so it is the call's own: no actions, more than eight, or a field beside them.
  return named([], deepest(error.issues));
}

/** The actions that are an agent's alone, never World Chat's, by the kind an agent passes. */
type AgentOwnAction = AgentSetupAction | AgentStandingAction | AgentFileInboxAction | AgentUseFiledPictureAction;
const OWN_ACTIONS: Readonly<Record<string, z.ZodTypeAny>> = {
  "setup-install": AgentSetupActionSchema, "standing-approval": AgentStandingActionSchema,
  "file-inbox": AgentFileInboxActionSchema, "use-filed-picture": AgentUseFiledPictureActionSchema,
};
function agentsOwn(action: { kind: string }): action is AgentOwnAction {
  return Object.hasOwn(OWN_ACTIONS, action.kind);
}

export const AgentDecideBodySchema = z.object({
  cardId: z.string().min(1).max(200),
  decision: z.enum(["approve", "deny"]),
  // Where a person answered. `session-grant` is the Studio's own word for a grant's approval, and
  // a client that could send it would be writing its own provenance.
  surface: AgentDecisionSurfaceSchema.exclude(["session-grant"]),
  shownAt: z.string().datetime(),
  answeredAt: z.string().datetime(),
  /** "Approve all like this" (R-25): only ever with an Approve. */
  grant: z.literal(true).optional(),
}).strict().refine(body => !body.grant || body.decision === "approve");

/**
 * `/v1/attention` (R-26): the bridge found that a card will be decided in the Studio after all, and
 * why. The client cannot ask anyone, a form cannot show this card, or it asked and got no answer.
 * `arke-only` is not among them: the coordinator knows that of a card as it makes it.
 */
export const AgentAttentionBodySchema = z.object({
  cardId: z.string().min(1).max(200),
  reason: z.enum(["client-cannot-ask", "not-shown", "no-answer"]),
}).strict();
