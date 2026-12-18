import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { newId, AGENT_THREAD_SCHEMA_VERSION, type AgentClientInfo, type ConversationId, type RunId } from "@arke-studio/contracts";
import { AgentThreadReads, AGENT_READ_TOOLS, AGENT_SESSION_IDLE_MS, SUMMARY_EVERY_MS, type AgentCardWaiting, type AgentRpcAnswer } from "../../src/application/agent-reads.js";
import { studioStatus } from "../../src/application/agent-studio-status.js";
import { conversationReads, conversationRunDependencies, type ConversationRunDependencies } from "../../src/application/conversation-runs.js";
import { ConversationActionLifecycle } from "../../src/arke-actions/lifecycle.js";
import { discoverConversations } from "../../src/world-chat/discover.js";
import { WorldChatService } from "../../src/world-chat/service.js";
import { TARGET_READ_TOOL_NAMES } from "../../src/world-chat/target-tool-catalog.js";
import { ToolGrants } from "../../src/extensions/tools.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { emptyClientState } from "../client-state.js";

const client = (name = "Claude Code"): AgentClientInfo => ({ id: randomUUID(), name, kind: "claude-code", user: "",
  createdAt: Date.now(), expiresAt: null, lastUsedAt: null, approveWithoutAsking: false });

async function openWorld(worldId?: string) {
  const dir = await makeTempWorld();
  if (worldId) {
    const meta = JSON.parse(await readFile(join(dir, "world.json"), "utf8")) as Record<string, unknown>;
    await writeFile(join(dir, "world.json"), JSON.stringify({ ...meta, worldId }, null, 2));
  }
  const store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  return store;
}

async function fixture(toolGrants?: ToolGrants) {
  const store = await openWorld();
  const scratchRoot = await tempDir("arke-agent-reads-");
  let active: WorldStore | null = store;
  const created: WorldStore[] = [], recorded: ConversationId[] = [];
  const runDeps = (world: WorldStore): ConversationRunDependencies => ({
    adapter: null, sessionInput: input => input ?? {}, scratchRoot,
    summaryDir: join(scratchRoot, "summary"), activeStore: () => active,
    query: { start: async () => "http://127.0.0.1:1/mcp", attachLease: () => {}, detachLease: () => {}, leasedUrl: () => null },
    actions: new ConversationActionLifecycle({ worldId: world.worldId, worldPath: world.dir }),
    jobs: () => [], exports: async () => [], actionExports: () => [],
    researchAllowed: () => false, resolveLanguageModel: async () => ({}),
    onTurnFailed: () => {}, onProgress: () => {},
  });
  const clock = { at: Date.now() };
  // The card owner, stubbed: which thread holds a card, and what a decision was asked of.
  const decided: Array<{ conversationId: ConversationId; cardId: string }> = [];
  // And what it was told about grants (agent-cards.test.ts holds what a grant is): whose ended and why, in order.
  const grantsEnded: string[] = [];
  const cardStub = { held: new Map<string, ConversationId>(), connected: [] as boolean[],
    holds: async (_world: WorldStore, id: ConversationId, cardId: string) => cardStub.held.get(cardId) === id,
    decide: async (thread: { conversationId: ConversationId; connected?: () => boolean }, input: { cardId: string }) => {
      decided.push({ conversationId: thread.conversationId, cardId: input.cardId }); cardStub.connected.push(thread.connected?.() ?? false); return { status: 200, body: {} }; },
    endGrantsFor: async (clientId: string | undefined, reason: string) => { grantsEnded.push(`${clientId ?? "all"}:${reason}`); },
    endGrant: async (grantId: string) => { grantsEnded.push(`grant ${grantId}`); return true; },
    worldClosed: async (world: WorldStore) => { grantsEnded.push(`world ${world.worldId}`); },
    grantLive: (grantId: string) => grantId === "live",
    // What prepare_action hands back next, and how a held card stands when attention asks (R-26).
    prepared: [] as Array<{ cardId: string; state: string; decidedIn: string; question: { title: string } }>, settled: new Set<string>(),
    prepare: async () => ({ cards: cardStub.prepared }),
    waiting: async (thread: { conversationId: ConversationId }, cardId: string) => {
      if (cardStub.held.get(cardId) !== thread.conversationId) throw new Error("No card by that id on your thread.");
      return { pending: !cardStub.settled.has(cardId), state: cardStub.settled.has(cardId) ? "completed" : "pending", title: `Title of ${cardId}` };
    },
    // The approval window's read of a thread (design turn 290): its cards still pending, or a thread that cannot be read just now.
    unreadable: new Set<ConversationId>(),
    /** Runs once the read is under way, as something that happens while it waits on the disk. */
    duringStudio: null as (() => Promise<void>) | null,
    studio: async (_world: WorldStore, id: ConversationId, cardIds: readonly string[]) => {
      await cardStub.duringStudio?.();
      if (cardStub.unreadable.has(id)) throw new Error("The thread could not be read.");
      return { seq: 7, cards: cardIds.filter(cardId => cardStub.held.get(cardId) === id && !cardStub.settled.has(cardId)).map(cardId => ({ actionId: cardId })) };
    } };
  const stale: WorldStore[] = [];
  const calledOver: Array<AgentCardWaiting & { worldId: string }> = [];
  const reads = new AgentThreadReads({
    toolGrants,
    activeStore: () => active,
    // The leases keep this fixture's clock too, so a test can pass a run lease's thirty minutes.
    reads: (world, isRunActive) => conversationReads(world, runDeps(world), { isRunActive, now: () => clock.at }),
    worlds: () => [],
    studioStatus: () => studioStatus(emptyClientState({ version: "9.9.9" }).app),
    threadCreated: async world => { created.push(world); },
    receiptRecorded: async (_world, id) => { recorded.push(id); },
    summaryStale: async world => { stale.push(world); },
    cards: cardStub as never,
    cardWaiting: (world, card) => { calledOver.push({ ...card, worldId: world.worldId }); },
    now: () => clock.at,
  });
  return { store, reads, runDeps, created, recorded, stale, clock, cardStub, decided, grantsEnded, calledOver, select: (world: WorldStore | null) => { active = world; } };
}

type Reads = AgentThreadReads;
async function initialize(reads: Reads, who: AgentClientInfo): Promise<string> {
  const answer = await reads.rpc(who, undefined, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.equal(answer.status, 200);
  assert.ok(answer.sessionId);
  return answer.sessionId;
}
const call = (reads: Reads, who: AgentClientInfo, session: string, name: string, args: Record<string, unknown> = {}) =>
  reads.rpc(who, session, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
const result = (answer: AgentRpcAnswer) => (answer.body as { result: { content: Array<{ text: string }>; isError?: boolean } }).result;
const agentThreads = async (store: WorldStore, who: AgentClientInfo) =>
  (await discoverConversations(store.dir)).summaries.filter(row => row.agent?.clientId === who.id);

it("offers a continuity check only to its paired client and records advice without an action target", async () => {
  const grants = new ToolGrants();
  const h = await fixture(grants);
  const first = client();
  const other = client();
  const name = "ext_writer_rules_cost";
  grants.allow(h.store, `agent:${first.id}`, {
    packageId: "writer.rules", version: "1.0.0", current: async () => true,
    tool: { id: "cost", target: "continuity-pair-v1", access: "read", when: "river", expect: "toll" },
  });
  const one = await initialize(h.reads, first);
  const two = await initialize(h.reads, other);
  const listed = async (who: AgentClientInfo, session: string) => {
    const reply = await h.reads.rpc(who, session, { jsonrpc: "2.0", id: 3, method: "tools/list" });
    return (reply.body as { result: { tools: { name: string }[] } }).result.tools.some(t => t.name === name);
  };
  const args = { productionId: "the-ledger-of-nights", chapterId: "neap" };
  assert.equal(await listed(first, one), true);
  assert.equal(await listed(other, two), false);
  assert.match(JSON.stringify((await call(h.reads, other, two, name, args)).body), /Unknown tool/);
  assert.deepEqual(await agentThreads(h.store, other), []);
  const answer = result(await call(h.reads, first, one, name, args));
  assert.equal(JSON.parse(answer.content[0]!.text).identity, "writer.rules/cost@1.0.0");
  const [thread] = await agentThreads(h.store, first);
  const loaded = await new WorldChatService(h.store.dir).load(thread!.id);
  const receipt = loaded!.agentReceipts![0]!.receipt;
  assert.equal(receipt.tool, "extension-check");
  assert.match(receipt.querySummary!, /writer.rules\/cost@1.0.0/);
  assert.equal(receipt.target, undefined);
  assert.deepEqual(receipt.consulted, []);
  assert.equal(result(await call(h.reads, first, one, name, { ...args, extra: 1 })).isError, true);
  grants.revoke(h.store, `agent:${first.id}`, name);
  assert.equal(await listed(first, one), false);
  assert.match(JSON.stringify((await call(h.reads, first, one, name, args)).body), /Unknown tool/);
  h.clock.at += AGENT_SESSION_IDLE_MS + 1;
  assert.equal((await call(h.reads, first, one, name, args)).status, 404);
});

it("offers exactly the agent allow-list, and refuses anything off it", async () => {
  const h = await fixture();
  const who = client();
  const session = await initialize(h.reads, who);
  const listed = await h.reads.rpc(who, session, { jsonrpc: "2.0", id: 3, method: "tools/list" });
  const offered = (listed.body as { result: { tools: Array<{ name: string }> } }).result.tools.map(tool => tool.name).sort();
  // With a card owner the three card tools are offered too (agent-cards.test.ts); the reads are these.
  const cardTools = ["get_action", "prepare_action", "wait_for_action"];
  assert.deepEqual(offered.filter(name => cardTools.includes(name)), cardTools);
  const names = offered.filter(name => !cardTools.includes(name));
  assert.deepEqual(names, [
    "search_canon", "get_entry", "get_sheet", "list_entities", "related", "get_production", "search_sheets",
    "describe_action", "read_skill", "inspect_media", "analyze_audio_signal", "loudness_profile", "measure_sync", "song_map", "music_join", "voice_pitch", "clip_quality",
    "list_worlds", "get_studio_status", "get_inbox", ...TARGET_READ_TOOL_NAMES.filter(name => name !== "get_place_plan"),
  ].sort());
  assert.deepEqual(names, AGENT_READ_TOOLS.map(tool => tool.name).sort());
  for (const name of ["view_image", "sample_video", "transcribe_audio", "listen_audio", "review_export", "cut_contact_sheet", "caption_sheet",
    "review_audio_content", "get_attachment_text", "fetch_url", "get_place_plan", "no_such_tool"]) {
    const refused = await call(h.reads, who, session, name, { kind: "attachment", id: "x" });
    assert.equal((refused.body as { error?: { code: number } }).error?.code, -32602, name);
  }
  assert.deepEqual(await agentThreads(h.store, who), [], "a refused call makes no thread");
});

it("two racing first reads make one thread, titled with the client and raised past its boundary", async () => {
  const h = await fixture();
  const who = client("Claude Code on maren");
  const [a, b] = [await initialize(h.reads, who), await initialize(h.reads, who)];
  const answers = await Promise.all([call(h.reads, who, a, "list_entities", { kind: "character" }), call(h.reads, who, b, "list_entities", { kind: "canon" })]);
  for (const answer of answers) assert.equal(result(answer).isError, undefined, result(answer).content[0]?.text);
  const threads = await agentThreads(h.store, who);
  assert.equal(threads.length, 1);
  assert.equal(threads[0]!.title, "Claude Code on maren");
  assert.deepEqual(threads[0]!.agent, { clientId: who.id, name: "Claude Code on maren", kind: "claude-code" });
  assert.deepEqual(threads[0]!.entryContext, { kind: "world" });
  assert.ok(h.store.schemaVersion >= AGENT_THREAD_SCHEMA_VERSION);
  assert.equal(h.created.length, 1, "the new row is announced once");
  // A later session of the same client keeps writing there.
  const c = await initialize(h.reads, who);
  await call(h.reads, who, c, "get_entry", { id: "CANON-001" });
  assert.equal((await agentThreads(h.store, who)).length, 1);
});

it("records every read with the client's pairing id and name, and the citation the result carries", async () => {
  const h = await fixture();
  const who = client("Codex");
  const session = await initialize(h.reads, who);
  const answer = result(await call(h.reads, who, session, "list_entities", { kind: "character" }));
  const cited = JSON.parse(answer.content[1]!.text) as { checkReceiptId: string };
  const [thread] = await agentThreads(h.store, who);
  const loaded = await new WorldChatService(h.store.dir).load(thread!.id);
  assert.equal(loaded?.problems.length, 0);
  assert.equal(loaded?.agentReceipts?.length, 1);
  const kept = loaded!.agentReceipts![0]!;
  assert.deepEqual(kept.client, { id: who.id, name: "Codex" });
  assert.equal(kept.receipt.id, cited.checkReceiptId);
  assert.equal(kept.receipt.runId, kept.runId);
  assert.deepEqual(h.reads.receiptsFor(kept.runId).map(receipt => receipt.id), [cited.checkReceiptId]);
  assert.deepEqual(h.recorded, [thread!.id]);
});

/**
 * Codex on PR 3379: a busy agent's thread kept its old age in the list, and sorted under idle ones,
 * until something else refreshed it. Every read refreshing would rebuild every summary and
 * broadcast as often as an agent calls, so the row is refreshed at most every SUMMARY_EVERY_MS.
 */
it("moves a busy thread's row up the list without refreshing on every read", async () => {
  const h = await fixture();
  const who = client("Codex");
  const session = await initialize(h.reads, who);
  try {
    await call(h.reads, who, session, "list_entities", { kind: "character" });
    assert.equal(h.stale.length, 1, "the first read refreshes the row at once");
    h.clock.at += 1_000;
    await call(h.reads, who, session, "list_entities", { kind: "canon" });
    assert.equal(h.stale.length, 1, "a read inside the window waits for the trailing refresh");
    h.clock.at += SUMMARY_EVERY_MS;
    await call(h.reads, who, session, "get_entry", { id: "CANON-001" });
    assert.equal(h.stale.length, 2, "past the window it refreshes again, and takes the pending one with it");
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(h.stale.length, 2);
  } finally { h.reads.releaseAll(); }
});

it("never puts an agent's receipts where a World Chat run can cite them", async () => {
  const h = await fixture();
  const who = client();
  const session = await initialize(h.reads, who);
  await call(h.reads, who, session, "list_entities", { kind: "character" });
  const [thread] = await agentThreads(h.store, who);
  const kept = (await new WorldChatService(h.store.dir).load(thread!.id))!.agentReceipts![0]!;
  // A runner on the same world, and a turn on the agent's own thread under the agent's run id.
  const runner = conversationRunDependencies(h.store, h.runDeps(h.store));
  assert.deepEqual(runner.receiptsFor(kept.runId), []);
  const prepared = await runner.prepare({ conversationId: thread!.id, runId: newId("run") as RunId, attachmentIds: [] });
  assert.notEqual(prepared.leaseToken.length, 0);
  assert.deepEqual(runner.receiptsFor(kept.runId), [], "the runner's map never learns the agent's run");
  await runner.release({ conversationId: thread!.id, runId: kept.runId });
  // Releasing that id in the runner leaves the agent's session reading: they are different registries.
  assert.equal(result(await call(h.reads, who, session, "get_entry", { id: "CANON-001" })).isError, undefined);
});

it("refuses an old session when its world closes, and the next session reads the world now open", async () => {
  const h = await fixture();
  const who = client();
  const old = await initialize(h.reads, who);
  assert.equal(result(await call(h.reads, who, old, "list_entities", { kind: "character" })).isError, undefined);
  const next = await openWorld("01J8F3K2QW9VZX4N7M0RTYB6HD");
  h.select(next);
  // Not yet closed: the lease is for the other world, so the read is refused, not answered from this one.
  const refused = result(await call(h.reads, who, old, "list_entities", { kind: "character" }));
  assert.equal(refused.isError, true);
  assert.match(refused.content[0]!.text, /no longer the open world/);
  assert.equal((await call(h.reads, who, old, "list_entities", { kind: "character" })).status, 404, "an ended session asks for initialize");
  const fresh = await initialize(h.reads, who);
  assert.equal(result(await call(h.reads, who, fresh, "list_entities", { kind: "character" })).isError, undefined);
  assert.equal((await agentThreads(next, who)).length, 1, "a thread of its own in the world now open");
  // Closing a world ends its sessions at once.
  await next.close();
  assert.equal((await call(h.reads, who, fresh, "get_entry", { id: "CANON-001" })).status, 404);
});

it("releases a revoked client's sessions, and only that client's", async () => {
  const h = await fixture();
  const [gone, kept] = [client("Revoked"), client("Kept")];
  const [a, b] = [await initialize(h.reads, gone), await initialize(h.reads, kept)];
  await call(h.reads, gone, a, "list_entities", { kind: "character" });
  h.reads.releaseClient(gone.id);
  assert.equal((await call(h.reads, gone, a, "list_entities", { kind: "character" })).status, 404);
  assert.equal(result(await call(h.reads, kept, b, "list_entities", { kind: "character" })).isError, undefined);
  // Another client's session id is not this client's to use.
  assert.equal((await call(h.reads, gone, b, "list_entities", { kind: "character" })).status, 404);
  h.reads.releaseAll();
  assert.equal((await call(h.reads, kept, b, "list_entities", { kind: "character" })).status, 404);
});

it("needs a session for everything but initialize, and lists worlds with none open", async () => {
  const h = await fixture();
  const who = client();
  assert.equal((await h.reads.rpc(who, undefined, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 400);
  const session = await initialize(h.reads, who);
  assert.equal((await h.reads.rpc(who, session, { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  h.select(null);
  const listed = result(await call(h.reads, who, session, "list_worlds"));
  assert.deepEqual(JSON.parse(listed.content[0]!.text), { worlds: [] });
  const closed = result(await call(h.reads, who, session, "list_entities", { kind: "character" }));
  assert.equal(closed.isError, true);
  assert.match(closed.content[0]!.text, /No world is open/);
  h.select(h.store);
  assert.equal(result(await call(h.reads, who, session, "list_entities", { kind: "character" })).isError, undefined, "the session binds once one is");
});

it("says what the Studio has set up with no world open, taking no arguments and writing no thread (R-12)", async () => {
  const h = await fixture();
  const who = client();
  const session = await initialize(h.reads, who);
  const listed = await h.reads.rpc(who, session, { jsonrpc: "2.0", id: 3, method: "tools/list" });
  const tool = (listed.body as { result: { tools: Array<{ name: string; inputSchema: unknown }> } }).result.tools.find(t => t.name === "get_studio_status");
  assert.deepEqual(tool?.inputSchema, { type: "object", properties: {}, additionalProperties: false });
  // With a world open it still binds nothing: the Studio's setup is not a world read, so it is nobody's receipt.
  const open = result(await call(h.reads, who, session, "get_studio_status"));
  assert.equal(open.isError, undefined);
  assert.equal(open.content.length, 1, "no citation rides with it");
  h.select(null);
  const closed = result(await call(h.reads, who, session, "get_studio_status"));
  assert.deepEqual(JSON.parse(closed.content[0]!.text), studioStatus(emptyClientState({ version: "9.9.9" }).app));
  assert.equal((JSON.parse(closed.content[0]!.text) as { version: string }).version, "9.9.9");
  assert.deepEqual(await agentThreads(h.store, who), []);
  assert.deepEqual([h.created.length, h.recorded.length, h.stale.length], [0, 0, 0]);
  // A host that wires no status says so rather than answering an empty Studio.
  const bare = new AgentThreadReads({ activeStore: () => null, reads: () => { throw new Error("no world is read"); }, worlds: () => [] });
  try {
    const refused = result(await call(bare, who, await initialize(bare, who), "get_studio_status"));
    assert.equal(refused.isError, true);
    assert.match(refused.content[0]!.text, /does not report/);
  } finally { bare.releaseAll(); }
});

/**
 * Codex on PR 3395: a session stays bound to the thread it began on, so after the person archives
 * that thread it goes on preparing cards there, and a decision that looked only at the newest live
 * thread answered unknown-card for them.
 */
it("decides a card on whichever of the client's threads holds it, archived or not, and on nobody else's", async () => {
  const h = await fixture();
  const who = client("Codex"), other = client("Claude Code");
  try {
    await call(h.reads, who, await initialize(h.reads, who), "list_entities", { kind: "character" });
    const [first] = await agentThreads(h.store, who);
    await h.store.operationalWrite(() => new WorldChatService(h.store.dir).archive(first!.id));
    await call(h.reads, who, await initialize(h.reads, who), "list_entities", { kind: "canon" });
    const threads = await agentThreads(h.store, who);
    assert.equal(threads.length, 2, "an archived thread is not reused, so the client now has two");
    h.cardStub.held.set("act_old", first!.id);
    const body = { cardId: "act_old", decision: "approve", surface: "client-form", shownAt: "2026-11-30T12:00:00.000Z", answeredAt: "2026-11-30T12:00:02.000Z" };
    assert.equal((await h.reads.decideCard(who, body)).status, 200);
    assert.deepEqual(h.decided, [{ conversationId: first!.id, cardId: "act_old" }]);
    assert.equal((await h.reads.decideCard(other, body)).status, 404, "another client's card is unknown, not forbidden");
    assert.equal((await h.reads.decideCard(who, { ...body, cardId: "act_none" })).status, 404);
    assert.equal(h.decided.length, 1);
  } finally { h.reads.releaseAll(); }
});

// SPEC-067 R-25: "Approve all like this" lasts until the client disconnects, and a client is
// connected for as long as it holds a session here.
it("ends a client's grants with its last session, and passes the owner's endings on", async () => {
  const h = await fixture();
  const who = client("Codex"), other = client("Claude Code");
  const [a, b] = [await initialize(h.reads, who), await initialize(h.reads, who)];
  const theirs = await initialize(h.reads, other);
  await call(h.reads, who, a, "list_entities", { kind: "character" });
  const [thread] = await agentThreads(h.store, who);
  h.cardStub.held.set("act_g", thread!.id);
  const body = { cardId: "act_g", decision: "approve", surface: "client-form", shownAt: "2026-11-30T12:00:00.000Z", answeredAt: "2026-11-30T12:00:02.000Z", grant: true };
  assert.equal((await h.reads.decideCard(who, body)).status, 200);
  assert.equal((await h.reads.decideCard(who, { ...body, decision: "deny" })).status, 400, "a grant rides only on an Approve");
  assert.equal((await h.reads.decideCard(who, { ...body, surface: "session-grant" })).status, 400, "and no client names itself a grant");

  assert.equal(h.reads.close(who, a), true);
  assert.deepEqual(h.grantsEnded, [], "one session left: still connected");
  assert.equal(h.reads.close(who, b), true);
  assert.deepEqual(h.grantsEnded, [`${who.id}:client-disconnected`]);
  await h.reads.decideCard(who, body);
  assert.deepEqual(h.cardStub.connected, [true, false], "the card owner is told whether a grant has a session to last as long as");

  // Ten idle minutes is a disconnection too.
  h.clock.at += AGENT_SESSION_IDLE_MS;
  assert.equal((await h.reads.rpc(other, theirs, { jsonrpc: "2.0", id: 9, method: "ping" })).status, 404);
  assert.deepEqual(h.grantsEnded.slice(1), [`${other.id}:client-disconnected`]);

  await h.reads.endGrants(who.id, "revoked");
  await h.reads.endGrants();
  assert.equal(await h.reads.endGrant("01JZZZZZZZZZZZZZZZZZZZZZZZ"), true);
  assert.deepEqual(h.grantsEnded.slice(2), [`${who.id}:revoked`, "all:ended-in-arke", "grant 01JZZZZZZZZZZZZZZZZZZZZZZZ"]);
  assert.deepEqual([h.reads.grantLive("live"), h.reads.grantLive("gone")], [true, false]);
});

it("keeps a session for as long as it is used: a run lease's thirty minutes are not its limit (issue 3664)", async () => {
  const h = await fixture();
  const who = client();
  const session = await initialize(h.reads, who);
  const read = async () => result(await call(h.reads, who, session, "list_entities", { kind: "character" }));
  assert.notEqual((await read()).isError, true);
  // Read every nine minutes for over an hour: never idle for ten, and long past a run's thirty.
  for (let minute = 9; minute <= 63; minute += 9) {
    h.clock.at += 9 * 60_000;
    const answer = await read();
    assert.notEqual(answer.isError, true, `still reading at ${minute} minutes: ${answer.content[0]?.text}`);
  }
  assert.deepEqual(h.grantsEnded, [], "so its grants were never ended as a disconnection (R-25)");
  // Idleness still ends it, and the lease with it.
  h.clock.at += AGENT_SESSION_IDLE_MS;
  assert.equal((await call(h.reads, who, session, "list_entities", { kind: "character" })).status, 404);
  assert.deepEqual(h.grantsEnded, [`${who.id}:client-disconnected`]);
});

it("says where the open world's inbox is and what waits in it, reading no file and writing no thread (issue 3670)", async () => {
  const h = await fixture();
  const who = client();
  const session = await initialize(h.reads, who);
  const inbox = join(h.store.dir, "incoming", "inbox");
  assert.deepEqual(JSON.parse(result(await call(h.reads, who, session, "get_inbox")).content[0]!.text), { path: inbox, files: [] }, "a folder not yet made holds nothing");
  await mkdir(join(inbox, "a folder"), { recursive: true });
  await writeFile(join(inbox, "front.png"), "not read, only measured");
  await writeFile(join(inbox, "tool.exe"), "MZ");
  await writeFile(join(inbox, ".hidden.png"), "x");
  assert.deepEqual(JSON.parse(result(await call(h.reads, who, session, "get_inbox")).content[0]!.text),
    { path: inbox, files: [{ name: "front.png", bytes: 23, kind: "image" }] }, "only what could be filed: no folder, no hidden file, no kind the shelf does not hold");
  assert.deepEqual(await agentThreads(h.store, who), [], "like list_worlds, it makes no thread");
  // A path inside the open world, and only while one is open (R-11).
  h.select(null);
  assert.equal(result(await call(h.reads, who, session, "get_inbox")).isError, true);
});

/**
 * SPEC-067 R-26: a card that has to be decided in the Studio is said to be waiting there, once, so
 * the host can call the person over. The coordinator knows an Arke-only card as it makes it; the
 * bridge reports the rest on `/v1/attention`. What a card is, is agent-cards.test.ts.
 */
const arkeOnly = (cardId: string, state = "pending") => ({ cardId, state, decidedIn: "arke-only", question: { title: `Title of ${cardId}` } });

it("says an Arke-only card is waiting as it is prepared, once, and each later one once", async () => {
  const h = await fixture();
  const who = client("Codex");
  const session = await initialize(h.reads, who);
  try {
    h.cardStub.prepared = [arkeOnly("act_spend"), { ...arkeOnly("act_form"), decidedIn: "client-or-arke" }, arkeOnly("act_done", "completed")];
    const answer = result(await call(h.reads, who, session, "prepare_action", { actions: [] }));
    assert.deepEqual((JSON.parse(answer.content[0]!.text) as { cards: unknown[] }).cards, h.cardStub.prepared, "the agent is handed its cards as before");
    const [thread] = await agentThreads(h.store, who);
    assert.deepEqual(h.calledOver, [{ worldId: h.store.worldId, conversationId: thread!.id, cardId: "act_spend", client: { id: who.id, name: "Codex" },
      title: "Title of act_spend", reason: "arke-only" }], "not the card its client may decide, and not one already decided");

    // A second prepare, by another session of the same client: the new cards, and never the old one again.
    h.cardStub.prepared = [arkeOnly("act_spend"), arkeOnly("act_clone"), arkeOnly("act_import")];
    await call(h.reads, who, await initialize(h.reads, who), "prepare_action", { actions: [] });
    assert.deepEqual(h.calledOver.map(one => one.cardId), ["act_spend", "act_clone", "act_import"]);
  } finally { h.reads.releaseAll(); }
});

it("takes the bridge's word that a card waits in the Studio: this client's, still pending, once", async () => {
  const h = await fixture();
  const who = client("Codex"), other = client("Claude Code");
  try {
    await call(h.reads, who, await initialize(h.reads, who), "list_entities", { kind: "character" });
    const [thread] = await agentThreads(h.store, who);
    for (const id of ["act_form", "act_decided", "act_spend"]) h.cardStub.held.set(id, thread!.id);
    h.cardStub.settled.add("act_decided");

    assert.deepEqual(await h.reads.attention(who, { cardId: "act_form", reason: "no-answer" }), { status: 200, body: {} });
    assert.deepEqual(h.calledOver, [{ worldId: h.store.worldId, conversationId: thread!.id, cardId: "act_form", client: { id: who.id, name: "Codex" },
      title: "Title of act_form", reason: "no-answer" }]);
    assert.equal((await h.reads.attention(who, { cardId: "act_form", reason: "client-cannot-ask" })).status, 200, "said again, it is not an error");
    assert.equal(h.calledOver.length, 1, "and the person is not called twice for one card");

    assert.equal((await h.reads.attention(other, { cardId: "act_form", reason: "no-answer" })).status, 404, "another client's card is unknown, not forbidden");
    const decided = await h.reads.attention(who, { cardId: "act_decided", reason: "not-shown" });
    assert.deepEqual([decided.status, (decided.body as { refused: string }).refused], [409, "decided"]);
    assert.equal((await h.reads.attention(who, { cardId: "act_none", reason: "no-answer" })).status, 404);
    for (const body of [{ cardId: "act_spend", reason: "arke-only" }, { cardId: "act_spend" }, { cardId: "act_spend", reason: "no-answer", decision: "approve" }, "act_spend"])
      assert.equal((await h.reads.attention(who, body)).status, 400, JSON.stringify(body));
    assert.equal(h.calledOver.length, 1, "none of those called anyone");

    // One set for both ways of learning it: a card the coordinator announced is not announced for the bridge.
    h.cardStub.prepared = [arkeOnly("act_spend")];
    await call(h.reads, who, await initialize(h.reads, who), "prepare_action", { actions: [] });
    await h.reads.attention(who, { cardId: "act_spend", reason: "client-cannot-ask" });
    assert.deepEqual(h.calledOver.map(one => [one.cardId, one.reason]), [["act_form", "no-answer"], ["act_spend", "arke-only"]]);

    h.select(null);
    assert.equal((await h.reads.attention(who, { cardId: "act_form", reason: "no-answer" })).status, 409, "no world, no card to wait in it");
  } finally { h.reads.releaseAll(); }
});

// R-26 and design turn 290: the approval window shows the cards the person was called over for.
it("lists the cards waiting in the Studio for the approval window: oldest first, and gone once decided", async () => {
  const h = await fixture();
  const who = client("Codex"), other = client("Claude Code");
  try {
    await call(h.reads, who, await initialize(h.reads, who), "list_entities", { kind: "character" });
    await call(h.reads, other, await initialize(h.reads, other), "list_entities", { kind: "character" });
    const [mine] = await agentThreads(h.store, who), [theirs] = await agentThreads(h.store, other);
    for (const [cardId, thread] of [["act_one", mine], ["act_two", theirs], ["act_three", mine], ["act_quiet", mine]] as const) h.cardStub.held.set(cardId, thread!.id);
    assert.deepEqual(await h.reads.studioCards(), [], "a card nobody was called over for is its thread's alone");
    for (const [asker, cardId] of [[who, "act_one"], [other, "act_two"], [who, "act_three"]] as const) await h.reads.attention(asker, { cardId, reason: "no-answer" });
    const shown = async () => (await h.reads.studioCards()).map(one => one.card.actionId);
    assert.deepEqual((await h.reads.studioCards()).map(one => [one.card.actionId, one.client.name, one.conversationSeq]),
      [["act_one", "Codex", 7], ["act_two", "Claude Code", 7], ["act_three", "Codex", 7]], "in the order they were called over, each with its client and its thread's position");

    // A thread that cannot be read just now: its card stays as it last read, and is not taken for decided.
    h.cardStub.unreadable.add(theirs!.id);
    h.cardStub.settled.add("act_two");
    assert.deepEqual(await shown(), ["act_one", "act_two", "act_three"]);
    h.cardStub.settled.delete("act_two");
    h.cardStub.unreadable.clear();
    assert.deepEqual(await shown(), ["act_one", "act_two", "act_three"], "and it keeps its place for the next look");

    h.cardStub.settled.add("act_one");
    assert.deepEqual(await shown(), ["act_two", "act_three"], "decided anywhere, it leaves (R-17)");
    h.cardStub.settled.delete("act_one");
    assert.deepEqual(await shown(), ["act_two", "act_three"], "and a card that left does not come back");

    h.reads.releaseClient(other.id);
    assert.deepEqual(await shown(), ["act_three"], "a revoked client calls nobody over");

    h.select(null);
    assert.deepEqual(await shown(), [], "no world, no cards");
    h.select(h.store);
    assert.deepEqual(await shown(), [], "and a world opened again starts with none");
  } finally { h.reads.releaseAll(); }
});

// Codex on PR 3433: two things a read of the list must not take for "every card was decided".
it("keeps a card announced while the list is being read, and fails rather than call an unread list empty", async () => {
  const h = await fixture();
  const who = client("Codex");
  try {
    await call(h.reads, who, await initialize(h.reads, who), "list_entities", { kind: "character" });
    const [thread] = await agentThreads(h.store, who);
    for (const cardId of ["act_one", "act_two"]) h.cardStub.held.set(cardId, thread!.id);

    // One prepare_action can announce several cards; the host reads at the first, and the second lands while that read waits on the disk.
    await h.reads.attention(who, { cardId: "act_one", reason: "no-answer" });
    h.cardStub.duringStudio = async () => { h.cardStub.duringStudio = null; await h.reads.attention(who, { cardId: "act_two", reason: "no-answer" }); };
    const shown = async () => (await h.reads.studioCards()).map(one => one.card.actionId);
    assert.deepEqual(await shown(), ["act_one"], "the read answers for the cards it set out with");
    assert.deepEqual(await shown(), ["act_one", "act_two"], "and the card announced meanwhile is still there for the next");

    // A card whose thread has never been read successfully has nothing to show; that is not an empty list.
    const other = client("Claude Code");
    await call(h.reads, other, await initialize(h.reads, other), "list_entities", { kind: "character" });
    const [theirs] = await agentThreads(h.store, other);
    h.cardStub.settled.add("act_one"); h.cardStub.settled.add("act_two");
    h.cardStub.held.set("act_new", theirs!.id);
    await h.reads.attention(other, { cardId: "act_new", reason: "no-answer" });
    h.cardStub.unreadable.add(theirs!.id);
    await assert.rejects(h.reads.studioCards(), /could not be read/, "the host leaves its window as it is and reads again");
    h.cardStub.unreadable.clear();
    assert.deepEqual(await shown(), ["act_new"]);
  } finally { h.reads.releaseAll(); }
});

it("a closing world ends its grants before its sessions, so their record says why", async () => {
  const h = await fixture();
  const who = client();
  await call(h.reads, who, await initialize(h.reads, who), "list_entities", { kind: "character" });
  await h.store.close();
  assert.deepEqual(h.grantsEnded, [`world ${h.store.worldId}`, `${who.id}:client-disconnected`]);
});
