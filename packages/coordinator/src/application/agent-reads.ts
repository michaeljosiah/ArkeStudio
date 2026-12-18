import { randomBytes } from "node:crypto";
import {
  AGENT_THREAD_SCHEMA_VERSION, WORLD_RESULT_USE_SCHEMA_VERSION, newId,
  type AgentApprovalCard, type AgentClientInfo, type AgentGrantEndReason, type ConversationId, type RunId, type WorldChatCheckReceipt, type WorldSummary,
} from "@arke-studio/contracts";
import { WORLD_SCOPE_CHAT_TOOLS } from "../harness/world-query.js";
import {
  initializeResult, leasedToolCall, rpcError, rpcResult, toolErrorContent, type JsonRpcRequest, type ToolResult,
} from "../harness/mcp-rpc.js";
import { TARGET_READ_TOOL_NAMES } from "../world-chat/target-tool-catalog.js";
import { WorldChatService } from "../world-chat/service.js";
import { conversationDir, WorldChatStore } from "../world-chat/store.js";
import { MAX_AGENT_RECEIPTS } from "../world-chat/fold.js";
import type { WorldStore } from "../world/store.js";
import type { ConversationReads } from "./conversation-runs.js";
import { AGENT_CARD_TOOLS, AGENT_CARD_TOOL_NAMES, AgentAttentionBodySchema, AgentDecideBodySchema, type AgentCards } from "./agent-cards.js";
import { inboxPath, listInbox } from "../artifacts/inbox.js";

/**
 * World Chat's reads, for a paired outside agent (SPEC-067): Claude Code and the like, talking to
 * the agent listener's `/v1/mcp` rather than to a run's leased URL.
 *
 * The reads are a runner's own — `conversationReads()`, the same retrieval, leases and receipts —
 * but the owner is not. An agent is not taking a turn, so nothing here can reach a runner's
 * receipts map: an Arke turn cites a receipt by id in `checkReceiptIds`, and a read an outside
 * agent made must never be able to stand behind a proposition Arke prepares. Each open world gets
 * its own read set, apart from every runner's, and each session its own run id under it.
 *
 * What it reads is recorded on the agent's thread, a World Chat conversation of its own per world
 * and client, titled with the client's name. Every receipt carries the pairing id and that name
 * (R-7), so a read is always somebody's.
 *
 * A session is an MCP session: minted by `initialize`, named by the `Mcp-Session-Id` header, and
 * bound to the open world at its first read with one lease and one run. It ends on revoke, when
 * its client's pairing expires, when its world closes or another is opened, after ten minutes
 * idle, or when the listener stops. An ended session answers 404, which is MCP's word for
 * "initialize again" — so a world switch refuses the old session and the client starts a new one
 * against the world now open. The old lease is never redirected (#70 §9.1).
 *
 * Its lease has no limit of its own (issue 3664). A run's lease lasts thirty minutes, "longer than
 * a turn", and a session is not a turn: an agent filling a world reads for hours. Minted with that
 * default, a session in constant use was refused its next read at the thirty-first minute and
 * ended, and with it went every receipt it held and, as the client's last session, every "Approve
 * all like this" the person had given (R-25 promises those eight hours). Everything that ends a
 * session revokes its lease, and the registry also asks whether the run is still live, so the
 * lease cannot outlast the session that holds it.
 */

/** The reads a world was always going to show its author, by name. */
const AMBIENT = ["search_canon", "get_entry", "get_sheet", "list_entities", "related", "get_production", "search_sheets"];
/** Shipped guidance: an action's fields, a craft skill. Neither reads the world. */
const GUIDANCE = ["describe_action", "read_skill"];
/**
 * Measurements that answer in numbers and name their media by id, never by path (R-13). The
 * inspections that return pixels or heard words — view_image, sample_video, cut_contact_sheet, people_sheet,
 * take_strip, transcribe_audio, review_audio_content, listen_audio, review_export — wait for a disclosure an
 * outside agent can be held to, as do attachments and fetching pages.
 */
const MEASUREMENTS = ["inspect_media", "analyze_audio_signal", "loudness_profile", "measure_sync", "song_map", "music_join", "voice_pitch", "clip_quality"];

const LIST_WORLDS = {
  name: "list_worlds",
  description: "List the worlds in Arke Studio's picker, and which one is open. Every other tool reads the open world; to read another, ask the person to open it in the Studio. It reads no world's content.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
} as const;

/** Answered by this owner as `list_worlds` is: no world need be open, and nothing of one is read. */
const GET_STUDIO_STATUS = {
  name: "get_studio_status",
  description: "What Arke Studio has set up: its version, each setup component (such as the ComfyUI runtime) with its state, sizes and blocker, whether the engines are up, which harnesses are installed and which one runs, which providers are configured, the routing defaults, and which vendor sign-ins are connected. It never gives a key, an account or a path. It reads no world's content and changes nothing.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
} as const;

/**
 * Where a paired agent on this PC puts files for the open world, and what waits there (issue 3670;
 * artifacts/inbox.ts). The one read that gives a path, and it is R-11's own case: a folder inside
 * the open world, to a client the person paired. It names what is in the folder and reads none
 * of it, so like `list_worlds` it makes no thread and no receipt.
 */
const GET_INBOX = {
  name: "get_inbox",
  description: "The open world's inbox: the folder on this PC where you, or the person, put pictures, recordings and documents for Arke Studio to file as artifacts, and what waits in it. Put files there with your own file tools (make the folder if it is not there), then prepare an artifact-inbox action that names them. It gives the folder's path and each file's name, kind and size. It reads no file's content and changes nothing.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
} as const;

const ALLOWED: ReadonlySet<string> = new Set([...AMBIENT, ...GUIDANCE, ...MEASUREMENTS, ...TARGET_READ_TOOL_NAMES]);
/** Exactly what a paired agent is offered, and so exactly what it may call. */
export const AGENT_READ_TOOLS = [...WORLD_SCOPE_CHAT_TOOLS.filter(tool => ALLOWED.has(tool.name)), LIST_WORLDS, GET_STUDIO_STATUS, GET_INBOX];
export const AGENT_READ_TOOL_NAMES: ReadonlySet<string> = new Set(AGENT_READ_TOOLS.map(tool => tool.name));

export const AGENT_SESSION_IDLE_MS = 10 * 60_000;
/** One client running several agents at once is ordinary; one opening sessions without end is not. */
export const AGENT_SESSIONS_PER_CLIENT = 8;
/** Card ids remembered as announced (`cardWaiting`). Far more than wait at once; only so the set has an end. */
const ANNOUNCED_KEPT = 512;

/**
 * A card that has to be decided in the Studio (R-26), and why: its own rule (`arke-only`), or what
 * the bridge found in the client. The title is the coordinator's projection, never model text.
 */
export interface AgentCardWaiting {
  conversationId: ConversationId;
  cardId: string;
  client: { id: string; name: string };
  title: string;
  reason: "arke-only" | "client-cannot-ask" | "not-shown" | "no-answer";
}

export interface AgentThreadReadsDeps {
  toolGrants?: import("../extensions/tools.js").ToolGrants;
  /** The world open now, or null. A session binds to it at its first read and to nothing after. */
  activeStore(): WorldStore | null;
  /** A world's read set, apart from every runner's (`conversationReads`). */
  reads(store: WorldStore, isRunActive: (runId: RunId) => boolean): ConversationReads;
  /** The picker's worlds, for `list_worlds`. */
  worlds(): readonly WorldSummary[];
  /** What the Studio has set up, for `get_studio_status`: already projected, and safe to give whole (agent-studio-status.ts). */
  studioStatus?(): unknown;
  /** A thread was made: its row has to reach the snapshot. */
  threadCreated?(store: WorldStore): Promise<void>;
  /** A read was recorded on a thread, which matters only if that thread is the one open. */
  receiptRecorded?(store: WorldStore, conversationId: ConversationId): Promise<void>;
  /** A thread's row is stale: its updatedAt moved. Called at most every SUMMARY_EVERY_MS a thread. */
  summaryStale?(store: WorldStore): Promise<void>;
  /** The agent's cards (agent-cards.ts). Absent, it reads and prepares nothing. */
  cards?: AgentCards;
  /** A card waits for the person in the Studio, for the host to call them over (R-26). At most once a card. */
  cardWaiting?(store: WorldStore, card: AgentCardWaiting): void;
  now?: () => number;
}

interface Bound {
  store: WorldStore;
  reads: ConversationReads;
  conversationId: ConversationId;
  runId: RunId;
  token: string;
}

interface Session {
  checks?: import("../extensions/tools.js").ToolLease;
  id: string;
  client: Pick<AgentClientInfo, "id" | "name" | "kind" | "expiresAt">;
  lastUsedAt: number;
  controller: AbortController;
  bound?: Bound;
  binding?: Promise<Bound>;
}

/** What the route sends: a status, a JSON-RPC body when there is one, and a session to name. */
export interface AgentRpcAnswer { status: number; body?: unknown; sessionId?: string }

export class AgentThreadReads {
  private readonly sessions = new Map<string, Session>();
  private readonly liveRuns = new Set<string>();
  private readonly readsByStore = new Map<WorldStore, ConversationReads>();
  /** A thread is found or made one at a time per world and client, so two first reads make one. */
  private readonly threadQueue = new Map<string, Promise<unknown>>();
  /** This owner's own receipts, by session run: never a runner's map (see the class comment). */
  private readonly receipts = new Map<string, WorldChatCheckReceipt[]>();
  private sweeper: NodeJS.Timeout | null = null;
  private readonly now: () => number;
  /**
   * When each thread's row was last refreshed, and a trailing refresh still to come (Codex on PR
   * 3379). A busy agent's thread kept its old age, and sorted under idle ones, until something else
   * refreshed the list; refreshing on every read would rebuild every summary and broadcast the
   * snapshot as often as an agent can call. So: the first read refreshes, later ones at most every
   * SUMMARY_EVERY_MS, and the last of a burst is never dropped.
   */
  private readonly summaryAt = new Map<string, number>();
  private readonly summaryTimers = new Map<string, NodeJS.Timeout>();
  /** Cards already said to be waiting in the Studio (`announce`). */
  private readonly announced = new Set<string>();
  /**
   * The cards the person was called over for and has not yet decided, oldest first (R-26; design
   * turn 290): what the Studio's approval window shows. Memory only, as a call to come over is: a
   * Studio that restarts shows no window for old cards, which wait on their threads all the same.
   */
  private readonly inStudio = new Map<string, { store: WorldStore; conversationId: ConversationId; client: { id: string; name: string }; last?: AgentApprovalCard }>();

  constructor(private readonly deps: AgentThreadReadsDeps) {
    this.now = deps.now ?? Date.now;
  }

  async rpc(client: AgentClientInfo, sessionId: string | undefined, rpc: JsonRpcRequest): Promise<AgentRpcAnswer> {
    this.sweep();
    if (rpc.method === "initialize") {
      const session = this.mint(client);
      return { status: 200, body: rpcResult(rpc, initializeResult(rpc)), sessionId: session.id };
    }
    if (sessionId === undefined) return { status: 400, body: rpcError(rpc, -32600, "Start a session with initialize.") };
    const session = this.sessions.get(sessionId);
    // Another client's session id is unknown to this one, not forbidden: nothing says it exists.
    if (!session || session.client.id !== client.id) return { status: 404 };
    session.lastUsedAt = this.now();
    if (rpc.method.startsWith("notifications/") || rpc.method === "initialized") return { status: 202 };
    switch (rpc.method) {
      case "ping": return { status: 200, body: rpcResult(rpc, {}) };
      case "tools/list": return { status: 200, body: rpcResult(rpc, {
        tools: [...AGENT_READ_TOOLS, ...(this.deps.cards ? AGENT_CARD_TOOLS : []), ...(session.checks?.list() ?? [])],
      }) };
      case "tools/call": {
        const name = typeof rpc.params?.["name"] === "string" ? rpc.params["name"] : "";
        const raw = rpc.params?.["arguments"];
        const args = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
        if (this.deps.cards && AGENT_CARD_TOOL_NAMES.has(name)) return { status: 200, body: rpcResult(rpc, await this.cardCall(session, name, args)) };
        if (!AGENT_READ_TOOL_NAMES.has(name) && !session.checks?.list().some(tool => tool.name === name)) return { status: 200, body: rpcError(rpc, -32602, `Unknown tool: ${name}`) };
        return { status: 200, body: rpcResult(rpc, await this.call(session, name, args)) };
      }
      default:
        return rpc.id === undefined ? { status: 202 } : { status: 200, body: rpcError(rpc, -32601, `method not found: ${rpc.method}`) };
    }
  }

  /** MCP's DELETE: the client is done with this session. */
  close(client: AgentClientInfo, sessionId: string | undefined): boolean {
    const session = sessionId === undefined ? undefined : this.sessions.get(sessionId);
    if (!session || session.client.id !== client.id) return false;
    this.end(session);
    return true;
  }

  /** A revoked client's sessions end now, not at their next request (R-6). */
  releaseClient(clientId: string): void {
    this.deps.toolGrants?.release(clientId);
    for (const session of this.sessions.values()) if (session.client.id === clientId) this.end(session);
    // Its waiting cards stay on their thread for the owner; the approval window stops showing a revoked client's.
    for (const [cardId, entry] of this.inStudio) if (entry.client.id === clientId) this.inStudio.delete(cardId);
  }

  releaseAll(): void {
    for (const session of this.sessions.values()) this.end(session);
    for (const timer of this.summaryTimers.values()) clearTimeout(timer);
    this.summaryTimers.clear();
  }

  /**
   * The owner ends "Approve all like this" (R-25): one client's grants, or every client's. A
   * revoke says so before it releases the client, so the thread records why they ended.
   */
  async endGrants(clientId?: string, reason: AgentGrantEndReason = "ended-in-arke"): Promise<void> {
    await this.deps.cards?.endGrantsFor(clientId, reason);
  }

  /** One grant, from its line on the agent's thread. */
  async endGrant(grantId: string): Promise<boolean> {
    return await this.deps.cards?.endGrant(grantId) ?? false;
  }

  /**
   * The person turned "Approve without asking" off for a client (R-25b): the lines the setting
   * opened on that client's threads end now, in writing. Its next card is asked either way.
   */
  async settingTurnedOff(clientId: string): Promise<void> {
    await this.deps.cards?.settingTurnedOff(clientId);
  }

  /** Whether a grant on a thread is alive, for the workspace: only the card owner's memory knows. */
  grantLive(grantId: string): boolean {
    return this.deps.cards?.grantLive(grantId) ?? false;
  }

  /**
   * The bridge's `/v1/decide` (R-16): a person's submitted Approve or Deny in the client, for a card
   * on this client's thread in the world open now. Not a tool: the model is offered no way to it.
   */
  async decideCard(client: AgentClientInfo, body: unknown): Promise<{ status: number; body: unknown }> {
    const cards = this.deps.cards;
    if (!cards) return { status: 404, body: {} };
    const parsed = AgentDecideBodySchema.safeParse(body);
    if (!parsed.success) return { status: 400, body: { refused: "invalid" } };
    const store = this.deps.activeStore();
    if (!store || store.closingSignal.aborted) return { status: 409, body: { refused: "no-world", detail: "No world is open." } };
    const conversationId = await this.threadHolding(store, client.id, cards, parsed.data.cardId);
    if (!conversationId) return { status: 404, body: { refused: "unknown-card", detail: "No card by that id on your thread." } };
    try {
      return await cards.decide({ store, conversationId, client: { id: client.id, name: client.name }, receipts: [],
        connected: () => this.connected(client.id) }, parsed.data);
    } catch (error) {
      return { status: 404, body: { refused: "unknown-card", detail: error instanceof Error ? error.message : "No card by that id on your thread." } };
    }
  }

  /**
   * The bridge's `/v1/attention` (R-26): a card of this client's will be decided in the Studio after
   * all, because the client cannot ask anyone, a form cannot show the card, or it asked and nobody
   * answered. A route for the reason `/v1/decide` is one, and found as it finds a card: on this
   * client's threads in the world open now. It changes nothing about the card; a card decided
   * since is refused, since nobody is left to call over.
   */
  async attention(client: AgentClientInfo, body: unknown): Promise<{ status: number; body: unknown }> {
    const cards = this.deps.cards;
    if (!cards) return { status: 404, body: {} };
    const parsed = AgentAttentionBodySchema.safeParse(body);
    if (!parsed.success) return { status: 400, body: { refused: "invalid" } };
    const store = this.deps.activeStore();
    if (!store || store.closingSignal.aborted) return { status: 409, body: { refused: "no-world", detail: "No world is open." } };
    const unknown = { status: 404, body: { refused: "unknown-card", detail: "No card by that id on your thread." } };
    const conversationId = await this.threadHolding(store, client.id, cards, parsed.data.cardId);
    if (!conversationId) return unknown;
    const who = { id: client.id, name: client.name };
    let card: Awaited<ReturnType<AgentCards["waiting"]>>;
    try { card = await cards.waiting({ store, conversationId, client: who, receipts: [] }, parsed.data.cardId); }
    catch { return unknown; }
    if (!card.pending) return { status: 409, body: { refused: "decided", detail: `That card is ${card.state}.` } };
    this.announce(store, { conversationId, cardId: parsed.data.cardId, client: who, title: card.title, reason: parsed.data.reason });
    return { status: 200, body: {} };
  }

  private async cardCall(session: Session, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const cards = this.deps.cards!;
    try {
      const bound = await this.bind(session);
      const thread = { store: bound.store, conversationId: bound.conversationId, client: { id: session.client.id, name: session.client.name },
        receipts: this.receipts.get(bound.runId) ?? [], signal: session.controller.signal };
      const cardId = typeof args["cardId"] === "string" ? args["cardId"] : "";
      let answer: unknown;
      if (name === "prepare_action") {
        const prepared = await cards.prepare(thread, args);
        // An Arke-only card is known to wait in the Studio as it is made. For any other, only the
        // bridge knows whether the client asked, and says so on `/v1/attention`.
        for (const card of prepared.cards) {
          if (card.state === "pending" && card.decidedIn === "arke-only")
            this.announce(bound.store, { conversationId: bound.conversationId, cardId: card.cardId, client: thread.client, title: card.question.title, reason: "arke-only" });
        }
        answer = prepared;
      } else answer = name === "get_action" ? await cards.get(thread, cardId) : await cards.wait(thread, cardId);
      return { content: [{ type: "text", text: JSON.stringify(answer, null, 2) }] };
    } catch (error) { return toolErrorContent(error); }
  }

  /**
   * A card waits for the person in the Studio (R-26): said once a card, however it was learned. A
   * bridge that asks again, or a second bridge of the same client, must not flash the taskbar a
   * second time for a card the person has already been called to.
   */
  private announce(store: WorldStore, card: AgentCardWaiting): void {
    if (this.announced.has(card.cardId)) return;
    this.announced.add(card.cardId);
    if (this.announced.size > ANNOUNCED_KEPT) this.announced.delete(this.announced.values().next().value!);
    this.inStudio.set(card.cardId, { store, conversationId: card.conversationId, client: card.client });
    if (this.inStudio.size > ANNOUNCED_KEPT) this.inStudio.delete(this.inStudio.keys().next().value!);
    try { this.deps.cardWaiting?.(store, card); } catch { /* A courtesy: the card is on its thread whether or not anyone was called. */ }
  }

  /**
   * What the Studio's approval window shows now (R-26; design turn 290): each card the person was
   * called over for that still waits, oldest first, as its own thread draws it. Reading is also
   * the tidying: a card decided anywhere, gone stale, on a thread since deleted, or in a world
   * since closed has left the list by the time this answers, so the window drops it (R-17).
   *
   * Two things a read must not mistake for "decided" (Codex on PR 3433). A card announced while
   * this read is waiting on the disk was never asked about, so only the cards this read set out
   * with can leave; the read the host queued behind this one shows the new ones. And a thread
   * that cannot be read just now keeps its cards as they last read; with nothing to show for
   * them yet, the read fails rather than answer with an empty list, which the host takes as
   * every card decided and closes the window on.
   */
  async studioCards(): Promise<AgentApprovalCard[]> {
    const cards = this.deps.cards, store = this.deps.activeStore();
    for (const [cardId, entry] of this.inStudio) if (!cards || entry.store !== store || entry.store.closingSignal.aborted) this.inStudio.delete(cardId);
    if (!cards || !store) return [];
    const asked = [...this.inStudio.keys()];
    const byThread = new Map<ConversationId, string[]>();
    for (const cardId of asked) { const id = this.inStudio.get(cardId)!.conversationId; byThread.set(id, [...byThread.get(id) ?? [], cardId]); }
    const unread = new Set<string>(), pending = new Set<string>();
    await Promise.all([...byThread].map(async ([conversationId, cardIds]) => {
      const thread = await cards.studio(store, conversationId, cardIds).catch(() => null);
      if (!thread) { for (const cardId of cardIds) unread.add(cardId); return; }
      for (const card of thread.cards) {
        const entry = this.inStudio.get(card.actionId);
        if (!entry) continue;
        entry.last = { client: entry.client, conversationSeq: thread.seq, card };
        pending.add(card.actionId);
      }
    }));
    const waiting: AgentApprovalCard[] = [];
    let unknown = false;
    for (const cardId of asked) {
      const entry = this.inStudio.get(cardId);
      if (!entry) continue;
      if (unread.has(cardId)) { if (entry.last) waiting.push(entry.last); else unknown = true; }
      else if (pending.has(cardId)) waiting.push(entry.last!);
      else this.inStudio.delete(cardId);
    }
    if (waiting.length === 0 && unknown) throw new Error("The cards that wait could not be read just now.");
    return waiting;
  }

  /** The client's threads in a world, newest first; never made here. */
  private threadsOf(store: WorldStore, clientId: string): ConversationId[] {
    return store.getBundle().conversations
      .filter(row => row.agent?.clientId === clientId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(row => row.id);
  }

  /*
   * Every thread of this client's, archived ones too, newest first (Codex on PR 3395). A session
   * stays bound to the thread it began on, so after the person archives that thread it goes on
   * preparing cards there; looking only at the newest live thread answered unknown-card for
   * cards the same client had just been handed. Another client's threads are never looked at.
   */
  private async threadHolding(store: WorldStore, clientId: string, cards: AgentCards, cardId: string): Promise<ConversationId | undefined> {
    for (const id of this.threadsOf(store, clientId)) if (await cards.holds(store, id, cardId)) return id;
    return undefined;
  }

  /** For tests and diagnostics: this owner's receipts for a session's run. */
  receiptsFor(runId: string): readonly WorldChatCheckReceipt[] {
    return this.receipts.get(runId) ?? [];
  }

  private mint(client: AgentClientInfo): Session {
    const own = [...this.sessions.values()].filter(session => session.client.id === client.id)
      .sort((a, b) => a.lastUsedAt - b.lastUsedAt);
    for (const stale of own.slice(0, Math.max(0, own.length - AGENT_SESSIONS_PER_CLIENT + 1))) this.end(stale);
    const session: Session = { id: randomBytes(16).toString("hex"), lastUsedAt: this.now(), controller: new AbortController(),
      client: { id: client.id, name: client.name, kind: client.kind, expiresAt: client.expiresAt } };
    const store = this.deps.activeStore();
    if (store && this.deps.toolGrants) session.checks = this.deps.toolGrants.lease(store, `agent:${client.id}`,
      () => this.sessions.get(session.id) === session && this.deps.activeStore() === store &&
        (session.client.expiresAt === null || session.client.expiresAt > this.now()));
    this.sessions.set(session.id, session);
    if (!this.sweeper) {
      this.sweeper = setInterval(() => this.sweep(), 60_000);
      this.sweeper.unref();
    }
    return session;
  }

  private end(session: Session): void {
    if (this.sessions.get(session.id) !== session) return;
    this.sessions.delete(session.id);
    session.controller.abort();
    const bound = session.bound;
    if (bound) {
      this.liveRuns.delete(bound.runId);
      bound.reads.leases.revokeRun(bound.runId);
      bound.reads.images.release(bound.runId); bound.reads.media.release(bound.runId);
      bound.reads.retrieval.forgetRun(bound.runId);
      this.receipts.delete(bound.runId);
    }
    // Its last session: the client has disconnected, which is when its grants end (R-25).
    if (!this.connected(session.client.id)) void this.deps.cards?.endGrantsFor(session.client.id, "client-disconnected");
    if (this.sessions.size === 0 && this.sweeper) { clearInterval(this.sweeper); this.sweeper = null; }
  }

  private connected(clientId: string): boolean {
    for (const session of this.sessions.values()) if (session.client.id === clientId) return true;
    return false;
  }

  /** Idle sessions, and those whose client's pairing ran out, which nobody announces. */
  private sweep(): void {
    const at = this.now();
    for (const session of this.sessions.values()) {
      const expired = session.client.expiresAt !== null && session.client.expiresAt <= at;
      if (expired || at - session.lastUsedAt >= AGENT_SESSION_IDLE_MS) this.end(session);
    }
  }

  private async call(session: Session, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    if (name === "list_worlds") {
      const open = this.deps.activeStore()?.worldId ?? null;
      const worlds = this.deps.worlds().map(({ worldId, slug, name: title, logline, counts }) =>
        ({ worldId, slug, name: title, ...(logline ? { logline } : {}), counts, open: worldId === open }));
      return { content: [{ type: "text", text: JSON.stringify({ worlds }, null, 2) }] };
    }
    // The Studio's own setup, not a world's content: no thread is made and no receipt, as for list_worlds.
    if (name === "get_studio_status") {
      const status = this.deps.studioStatus?.();
      return status === undefined ? toolErrorContent(new Error("This host does not report what Arke Studio has set up."))
        : { content: [{ type: "text", text: JSON.stringify(status, null, 2) }] };
    }
    if (name === "get_inbox") {
      const store = this.deps.activeStore();
      if (!store || store.closingSignal.aborted) return toolErrorContent(new Error("No world is open. Open one in Arke Studio; list_worlds names them."));
      return { content: [{ type: "text", text: JSON.stringify({ path: inboxPath(store.dir), files: await listInbox(store.dir) }, null, 2) }] };
    }
    let bound: Bound;
    try { bound = await this.bind(session); }
    catch (error) { return toolErrorContent(error); }
    const seen: WorldChatCheckReceipt[] = [];
    const answer = await leasedToolCall(bound.reads.retrieval, bound.token, name, args, receipt => seen.push(receipt),
      // Refused, never redirected: whatever the lease was for is over, and so is this session.
      () => this.end(session));
    if (seen.length === 0) return answer;
    const kept = [...(this.receipts.get(bound.runId) ?? []), ...seen].slice(-MAX_AGENT_RECEIPTS);
    if (this.sessions.has(session.id)) this.receipts.set(bound.runId, kept);
    try { await this.record(session, bound, seen); }
    catch {
      // A read nobody can see afterwards is not one this surface gives: the thread is the record.
      return toolErrorContent(new Error("This read could not be recorded on your thread, so it was not given."));
    }
    return answer;
  }

  private bind(session: Session): Promise<Bound> {
    if (session.bound) return Promise.resolve(session.bound);
    session.binding ??= this.bindOnce(session).finally(() => { session.binding = undefined; });
    return session.binding;
  }

  private async bindOnce(session: Session): Promise<Bound> {
    const store = this.deps.activeStore();
    if (!store || store.closingSignal.aborted) throw new Error("No world is open. Open one in Arke Studio; list_worlds names them.");
    const reads = this.readsFor(store);
    const conversationId = await this.thread(store, session.client);
    // The same boundary a run raises before its first leased read (conversation-runs prepare).
    await store.ensureSchemaVersion(WORLD_RESULT_USE_SCHEMA_VERSION, "agent-thread");
    if (store.closingSignal.aborted || !this.sessions.has(session.id)) throw new Error("The world closed before this session could read it.");
    const runId = newId("run") as RunId;
    this.liveRuns.add(runId);
    // The session's, for as long as the session lasts (see the note at the top): never a run's thirty minutes.
    const lease = reads.leases.mint({ worldId: store.worldId, conversationId, runId, extensionTools: session.checks, allowedAttachmentIds: [], ttlMs: Number.POSITIVE_INFINITY });
    reads.media.start(runId, session.controller.signal);
    session.bound = { store, reads, conversationId, runId, token: lease.token };
    return session.bound;
  }

  /** One read set per open world, dropped with it: its sessions end, their leases with them. */
  private readsFor(store: WorldStore): ConversationReads {
    const existing = this.readsByStore.get(store);
    if (existing) return existing;
    const reads = this.deps.reads(store, runId => this.liveRuns.has(runId));
    this.readsByStore.set(store, reads);
    store.closingSignal.addEventListener("abort", () => {
      this.readsByStore.delete(store);
      // Before the sessions go, or every grant here would be recorded as a client disconnecting.
      void this.deps.cards?.worldClosed(store);
      for (const session of this.sessions.values()) if (session.bound?.store === store) this.end(session);
      reads.leases.revokeAll();
    }, { once: true });
    return reads;
  }

  /** The client's thread in this world: its newest one still on the shelf, or a new one. */
  private thread(store: WorldStore, client: Session["client"]): Promise<ConversationId> {
    const key = `${store.worldId}\0${client.id}`;
    const next = (this.threadQueue.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
      const existing = store.getBundle().conversations
        .filter(row => row.agent?.clientId === client.id && row.status !== "archived")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (existing) return existing.id;
      await store.ensureSchemaVersion(AGENT_THREAD_SCHEMA_VERSION, "agent-thread");
      const row = await store.operationalWrite(() => new WorldChatService(store.dir).create({
        title: client.name, agent: { clientId: client.id, name: client.name, kind: client.kind } }));
      try { await this.deps.threadCreated?.(store); } catch { /* The row is on disk; the next refresh shows it. */ }
      return row.id;
    });
    this.threadQueue.set(key, next);
    void next.finally(() => { if (this.threadQueue.get(key) === next) this.threadQueue.delete(key); }).catch(() => {});
    return next;
  }

  private async record(session: Session, bound: Bound, receipts: readonly WorldChatCheckReceipt[]): Promise<void> {
    const chat = new WorldChatStore(conversationDir(bound.store.dir, bound.conversationId));
    const client = { id: session.client.id, name: session.client.name };
    await bound.store.operationalWrite(async () => {
      // A thread deleted under a live session is not written back into being: the session ends,
      // and the client's next session makes a new thread.
      if (!(await chat.readMeta())) { this.end(session); throw new Error("The agent thread is gone."); }
      for (const receipt of receipts) await chat.append({ type: "agent.receipt", client, runId: bound.runId, receipt });
    }, () => bound.store.getBundle().conversations);
    try { await this.deps.receiptRecorded?.(bound.store, bound.conversationId); } catch { /* The record is written. */ }
    this.summaryMoved(bound.store, bound.conversationId);
  }

  private summaryMoved(store: WorldStore, conversationId: ConversationId): void {
    const refresh = this.deps.summaryStale;
    if (!refresh) return;
    const key = `${store.worldId}\0${conversationId}`;
    const fire = () => {
      clearTimeout(this.summaryTimers.get(key)); this.summaryTimers.delete(key);
      this.summaryAt.set(key, this.now());
      void refresh(store).catch(() => { /* The next read refreshes. */ });
    };
    const since = this.now() - (this.summaryAt.get(key) ?? -Infinity);
    if (since >= SUMMARY_EVERY_MS) { fire(); return; }
    if (this.summaryTimers.has(key)) return;
    const timer = setTimeout(() => { if (!store.closingSignal.aborted) fire(); else this.summaryTimers.delete(key); }, SUMMARY_EVERY_MS - since);
    timer.unref?.();
    this.summaryTimers.set(key, timer);
  }
}

/** How often a busy agent thread's row is refreshed in the list. */
export const SUMMARY_EVERY_MS = 5_000;
