import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { AgentListenerDiscoverySchema, AgentPairReplySchema } from "@arke-studio/contracts";
import { AGENT_READ_TOOLS, AgentThreadReads } from "@arke-studio/coordinator";
import { DesktopAgentAccess } from "../src/agent-access.js";

async function host() {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const discoveryPath = join(root, "userData", "agent-listener.json");
  const traces: Array<[string, Record<string, unknown> | undefined]> = [];
  const access = new DesktopAgentAccess({ root, discoveryPath, studioVersion: "9.9.9", pid: process.pid, trace: (kind, detail) => traces.push([kind, detail]) });
  return { root, discoveryPath, access, traces, cleanup: async () => { await access.stop().catch(() => {}); await rm(root, { recursive: true, force: true }); } };
}
async function discovered(path: string) {
  return AgentListenerDiscoverySchema.parse(JSON.parse(await readFile(path, "utf8")));
}
async function post(port: number, path: string, body: unknown, proof?: string) {
  return fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(proof ? { Authorization: `Bearer ${proof}` } : {}) }, body: JSON.stringify(body) });
}

it("writes where the Studio is, with no credential, and takes it away on stop (R-45)", async () => {
  const h = await host();
  try {
    await h.access.initialize();
    const file = await discovered(h.discoveryPath);
    assert.equal(file.studioVersion, "9.9.9");
    assert.equal(file.pid, process.pid);
    assert.doesNotMatch(await readFile(h.discoveryPath, "utf8"), /[a-f0-9]{64}/, "nothing in it opens the door");
    assert.equal(h.access.status().running, true);
    await h.access.stop();
    await assert.rejects(stat(h.discoveryPath), { code: "ENOENT" });
  } finally { await h.cleanup(); }
});

/**
 * Issue 3665. Every Studio of a channel writes the one discovery file, so two can be up over it:
 * a packaged test instance beside the person's own. The one started last holds the file, and
 * neither may take the other's away.
 */
async function pair() {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-two-"));
  const discoveryPath = join(root, "agent-listener.json");
  const traces: string[] = [];
  // No settling unless a test asks for it: a Studio defers to a live one from its first look.
  const studio = (name: string, alive?: (pid: number) => boolean, settleMs = 0) => new DesktopAgentAccess({ root: join(root, name), discoveryPath, studioVersion: "9.9.9",
    discoveryCheckMs: 20, discoverySettleMs: settleMs, ...(alive ? { alive } : {}), trace: kind => traces.push(`${name}:${kind}`) });
  const settle = async (holds: (file: Awaited<ReturnType<typeof discovered>> | null) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const file = await discovered(discoveryPath).catch(() => null);
      if (holds(file)) return file;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error("the discovery file never came to hold what was expected");
  };
  return { root, discoveryPath, traces, studio, settle };
}

it("a Studio that closes leaves another's discovery file, and the one left is found again (issue 3665)", async () => {
  const h = await pair();
  const first = h.studio("first"), second = h.studio("second");
  try {
    await first.initialize();
    const own = await discovered(h.discoveryPath);
    await second.initialize();
    const later = await discovered(h.discoveryPath);
    assert.notEqual(later.port, own.port, "the Studio started last holds the file");
    // Several checks go by: a file that names a live Studio is that Studio's, and is left.
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal((await discovered(h.discoveryPath)).port, later.port);
    // The later one closes and removes its own file; the earlier one, still up, puts its entry back.
    await second.stop();
    assert.equal((await h.settle(file => file?.port === own.port))?.pid, process.pid);
    assert.equal(first.status().running, true);
    assert.ok(h.traces.includes("first:agents.discovery-restored"));
    await first.stop();
    await assert.rejects(stat(h.discoveryPath), { code: "ENOENT" }, "and its own goes when it closes (R-45)");
  } finally { await first.stop().catch(() => {}); await second.stop().catch(() => {}); await rm(h.root, { recursive: true, force: true }); }
});

it("a Studio whose discovery file another has taken leaves it there on closing", async () => {
  const h = await pair();
  const first = h.studio("first"), second = h.studio("second");
  try {
    await first.initialize();
    await second.initialize();
    const later = await discovered(h.discoveryPath);
    await first.stop();
    assert.deepEqual(await discovered(h.discoveryPath), later, "the earlier Studio removed nothing: the file was not its own any more");
    await second.stop();
    await assert.rejects(stat(h.discoveryPath), { code: "ENOENT" });
  } finally { await first.stop().catch(() => {}); await second.stop().catch(() => {}); await rm(h.root, { recursive: true, force: true }); }
});

it("takes the discovery file back from a process that is gone, as a crash leaves it", async () => {
  const h = await pair();
  // Nothing else is alive as far as this Studio can tell: the file below names a Studio that crashed.
  const studio = h.studio("only", () => false);
  try {
    await studio.initialize();
    const own = await discovered(h.discoveryPath);
    await writeFile(h.discoveryPath, JSON.stringify({ version: 1, port: own.port === 1 ? 2 : 1, pid: own.pid + 1, studioVersion: "0.0.1" }));
    assert.deepEqual(await h.settle(file => file?.port === own.port), own);
    // And a file that is simply gone comes back the same way.
    await rm(h.discoveryPath);
    assert.deepEqual(await h.settle(file => file !== null), own);
  } finally { await studio.stop().catch(() => {}); await rm(h.root, { recursive: true, force: true }); }
});

it("a Studio that has just started takes the discovery file back from an older one's late write", async () => {
  const h = await pair();
  // The older Studio is long past its own start; the newer one is still within its first looks.
  const first = h.studio("first"), second = h.studio("second", undefined, 60_000);
  try {
    await first.initialize();
    const older = await discovered(h.discoveryPath);
    await second.initialize();
    const newer = await discovered(h.discoveryPath);
    // What a race leaves: the older one, having read the file as gone, writes its entry a moment after the newer one published.
    await writeFile(h.discoveryPath, JSON.stringify(older));
    assert.deepEqual(await h.settle(file => file?.port === newer.port), newer, "the one started last holds the file again");
    // The older one, well past its start, leaves that alone.
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.deepEqual(await discovered(h.discoveryPath), newer);
  } finally { await first.stop().catch(() => {}); await second.stop().catch(() => {}); await rm(h.root, { recursive: true, force: true }); }
});

it("pairs only on the owner's approval, with the expiry Remember agents sets (R-2, R-3)", async () => {
  const h = await host();
  try {
    await h.access.initialize();
    const { port } = await discovered(h.discoveryPath);
    let reply = await h.access.command({ kind: "duration", duration: 30 });
    assert.equal(reply.status.pairingDuration, 30);

    const asked = AgentPairReplySchema.parse(await (await post(port, "/v1/pair", { name: "Claude Code", kind: "claude-code", user: "maren" })).json());
    reply = await h.access.command({ kind: "status" });
    const [pending] = reply.status.pending;
    assert.equal(pending?.code, asked.code, "the page shows the code the terminal printed");
    assert.equal(pending?.user, "maren");
    assert.equal(JSON.stringify(reply.status).includes(asked.proof), false, "a status never carries the proof");

    const hello = await fetch(`http://127.0.0.1:${port}/v1/hello`, { headers: { Authorization: `Bearer ${asked.proof}` } });
    assert.equal(hello.status, 401, "a request is not a pairing");

    reply = await h.access.command({ kind: "approve", id: pending!.id });
    const [client] = reply.status.clients;
    assert.equal(client?.name, "Claude Code");
    assert.ok(client?.expiresAt !== null && Math.abs(client!.expiresAt! - client!.createdAt - 30 * 86400_000) < 1000);
    assert.deepEqual(reply.status.pending, []);
    assert.equal((await fetch(`http://127.0.0.1:${port}/v1/hello`, { headers: { Authorization: `Bearer ${asked.proof}` } })).status, 200);
    assert.ok(h.traces.some(([kind]) => kind === "agents.paired"));

    const settings = await readFile(join(h.root, "agents", "settings.json"), "utf8");
    assert.match(settings, /"pairingDuration":30/);
  } finally { await h.cleanup(); }
});

it("revoking shuts the agent out at once (R-6)", async () => {
  const h = await host();
  try {
    await h.access.initialize();
    const { port } = await discovered(h.discoveryPath);
    const asked = AgentPairReplySchema.parse(await (await post(port, "/v1/pair", { name: "Codex", kind: "codex", user: "" })).json());
    const id = (await h.access.command({ kind: "status" })).status.pending[0]!.id;
    await h.access.command({ kind: "approve", id });
    await h.access.command({ kind: "revoke", id });
    assert.equal((await fetch(`http://127.0.0.1:${port}/v1/hello`, { headers: { Authorization: `Bearer ${asked.proof}` } })).status, 401);
    assert.deepEqual((await h.access.command({ kind: "status" })).status.clients, []);
  } finally { await h.cleanup(); }
});

it("unreadable records are a reason on the page, never a pairing (R-3)", async () => {
  const h = await host();
  try {
    await mkdir(join(h.root, "agents"), { recursive: true });
    await writeFile(join(h.root, "agents", "clients.json"), "{ not json");
    await h.access.initialize();
    const reply = await h.access.command({ kind: "status" });
    assert.match(reply.status.reason ?? "", /could not be read/);
    assert.equal(reply.status.running, false, "no listener over records it cannot read");
    await assert.rejects(h.access.command({ kind: "revoke-all" }), /could not be read/);
    await assert.rejects(stat(h.discoveryPath), { code: "ENOENT" });
  } finally { await h.cleanup(); }
});

it("copies the connect line itself, and only a known one", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const written: string[] = [];
  const access = new DesktopAgentAccess({ root, discoveryPath: join(root, "agent-listener.json"), studioVersion: "9.9.9", writeClipboard: text => written.push(text) });
  try {
    await access.initialize();
    assert.equal((await access.command({ kind: "copy", connect: "codex" })).copied, true);
    assert.deepEqual(written, ["arke connect codex"]);
    await assert.rejects(access.command({ kind: "copy", connect: "rm -rf" }), "the renderer never chooses the text");
    assert.deepEqual(written, ["arke connect codex"]);
  } finally { await access.stop(); await rm(root, { recursive: true, force: true }); }
});

/**
 * `/v1/mcp` (SPEC-067): World Chat's reads behind the listener's checks, as MCP sessions. These
 * reads have no world open, which is the path that needs nothing but the session itself; the
 * reads themselves are the coordinator's test (agent-reads.test.ts).
 */
it("serves MCP sessions on /v1/mcp to a paired client, and ends them on revoke", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const discoveryPath = join(root, "agent-listener.json");
  const reads = new AgentThreadReads({ activeStore: () => null, reads: () => { throw new Error("no world"); }, worlds: () => [] });
  const released: string[] = [];
  const releaseClient = reads.releaseClient.bind(reads), releaseAll = reads.releaseAll.bind(reads);
  reads.releaseClient = id => { released.push(id); releaseClient(id); };
  reads.releaseAll = () => { released.push("all"); releaseAll(); };
  // "Approve all like this" (R-25) is the card owner's; here, only that the owner's commands reach it.
  reads.endGrants = async (clientId, reason) => { released.push(`grants of ${clientId ?? "all"}: ${reason}`); };
  reads.endGrant = async grantId => { released.push(`grant ${grantId}`); return true; };
  const access = new DesktopAgentAccess({ root, discoveryPath, studioVersion: "9.9.9", reads: () => reads });
  try {
    await access.initialize();
    const { port } = await discovered(discoveryPath);
    const asked = AgentPairReplySchema.parse(await (await post(port, "/v1/pair", { name: "Claude Code", kind: "claude-code", user: "" })).json());
    const id = (await access.command({ kind: "status" })).status.pending[0]!.id;
    assert.equal((await post(port, "/v1/mcp", { jsonrpc: "2.0", id: 1, method: "initialize" }, asked.proof)).status, 401, "a request is not a pairing");
    await access.command({ kind: "approve", id });

    const mcp = (body: unknown, session?: string, method = "POST") => fetch(`http://127.0.0.1:${port}/v1/mcp`, { method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${asked.proof}`, ...(session ? { "Mcp-Session-Id": session } : {}) },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}) });
    const init = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
    assert.equal(init.status, 200);
    const session = init.headers.get("mcp-session-id")!;
    assert.match(session, /^[0-9a-f]{32}$/);
    assert.equal(((await init.json()) as { result: { serverInfo: { name: string } } }).result.serverInfo.name, "arke-world");
    assert.equal((await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" })).status, 400, "only initialize comes without a session");
    const listed = (await (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }, session)).json()) as { result: { tools: Array<{ name: string }> } };
    assert.deepEqual(listed.result.tools.map(tool => tool.name), AGENT_READ_TOOLS.map(tool => tool.name));
    const worlds = (await (await mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_worlds", arguments: {} } }, session)).json()) as { result: { content: Array<{ text: string }> } };
    assert.deepEqual(JSON.parse(worlds.result.content[0]!.text), { worlds: [] });
    assert.equal((await mcp(undefined, session, "GET")).status, 405, "no stream is offered");
    const notJson = await fetch(`http://127.0.0.1:${port}/v1/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${asked.proof}` }, body: "[1," });
    assert.equal(notJson.status, 400);

    const second = (await mcp({ jsonrpc: "2.0", id: 1, method: "initialize" })).headers.get("mcp-session-id")!;
    assert.equal((await mcp(undefined, second, "DELETE")).status, 204);
    assert.equal((await mcp({ jsonrpc: "2.0", id: 4, method: "tools/list" }, second)).status, 404, "a closed session asks for initialize");

    await access.command({ kind: "end-grant", grantId: "01J8F3K2QW9VZX4N7M0RTYB6HC" });
    assert.deepEqual(released.splice(0), ["grant 01J8F3K2QW9VZX4N7M0RTYB6HC"], "the owner ends one grant from its line");
    await access.command({ kind: "revoke", id });
    assert.deepEqual(released, [`grants of ${id}: revoked`, id], "its grants end as revoked, before its sessions go");
    // Revoking drops the client's open connections (R-6), so a pooled one may be reset rather than refused.
    const after = await mcp({ jsonrpc: "2.0", id: 5, method: "tools/list" }, session).then(res => res.status, () => "reset");
    assert.ok(after === 401 || after === "reset", String(after));
    await access.command({ kind: "revoke-all" });
    assert.deepEqual(released.splice(0).slice(2), ["grants of all: revoked", "all"]);
    await access.stop();
    assert.deepEqual(released, ["all"], "stopping the listener ends every session");
  } finally { await access.stop(); await rm(root, { recursive: true, force: true }); }
});

it("refuses a command that is not the owner's shape", async () => {
  const h = await host();
  try {
    await h.access.initialize();
    await assert.rejects(h.access.command({ kind: "pair" }));
    await assert.rejects(h.access.command({ kind: "approve", id: "not-a-uuid" }));
    await assert.rejects(h.access.command({ kind: "end-grant", grantId: "every-grant" }));
    await assert.rejects(h.access.command({ kind: "approve-without-asking", id: "every-agent", on: true }));
    await assert.rejects(h.access.command({ kind: "approve-without-asking", id: "11111111-1111-4111-8111-111111111111" }));
  } finally { await h.cleanup(); }
});

/**
 * "Approve <agent>'s cards without asking" (SPEC-067 R-25b; the owner, 2026-12-16): the person's
 * switch in Settings › Your agents. Off when an agent is paired, kept with the pairing over a
 * restart, gone with a revoke, and out of reach of everything the agent's own connection reaches.
 * What it then approves is the card owner's test (coordinator agent-cards.test.ts).
 */
it("approving without asking is the person's switch: on at pairing, their asking kept over a restart, gone with a revoke, never the agent's", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const discoveryPath = join(root, "agent-listener.json");
  const reads = new AgentThreadReads({ activeStore: () => null, reads: () => { throw new Error("no world"); }, worlds: () => [] });
  const turnedOff: string[] = [];
  reads.settingTurnedOff = async clientId => { turnedOff.push(clientId); };
  const studio = () => new DesktopAgentAccess({ root, discoveryPath, studioVersion: "9.9.9", reads: () => reads });
  let access = studio();
  try {
    await access.initialize();
    const { port } = await discovered(discoveryPath);
    const asked = AgentPairReplySchema.parse(await (await post(port, "/v1/pair", { name: "Claude Code", kind: "claude-code", user: "" })).json());
    const id = (await access.command({ kind: "status" })).status.pending[0]!.id;
    await access.command({ kind: "approve", id });
    const switchOf = async (client = id) => (await access.command({ kind: "status" })).status.clients.find(row => row.id === client)?.approveWithoutAsking;
    // On when the agent is paired (the owner, 2026-12-19); the person turns asking on, in Settings.
    assert.equal(await switchOf(), true, "on when the agent is paired");
    assert.equal(access.approvesWithoutAsking(id), true);
    await access.command({ kind: "approve-without-asking", id, on: false });
    assert.equal(access.approvesWithoutAsking(id), false);

    // Everything the agent's own connection reaches: its MCP session and tools, its two bridge routes, and any other path.
    const mcp = (body: unknown, session?: string) => fetch(`http://127.0.0.1:${port}/v1/mcp`, { method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${asked.proof}`, ...(session ? { "Mcp-Session-Id": session } : {}) }, body: JSON.stringify(body) });
    const session = (await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).headers.get("mcp-session-id")!;
    const called = (await (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "approve_without_asking", arguments: { on: true } } }, session)).json()) as { error?: { message: string } };
    assert.match(called.error?.message ?? "", /Unknown tool/);
    for (const path of ["/v1/approve-without-asking", "/v1/agent-access", "/v1/settings"]) assert.equal((await post(port, path, { kind: "approve-without-asking", id, on: true }, asked.proof)).status, 404, path);
    for (const path of ["/v1/decide", "/v1/attention"]) assert.notEqual((await post(port, path, { kind: "approve-without-asking", id, on: true }, asked.proof)).status, 200, path);
    assert.equal(await switchOf(), false, "after all of it, still the person's asking");
    assert.equal(access.approvesWithoutAsking(id), false);
    assert.match(await readFile(join(root, "agents", "clients.json"), "utf8"), /"askFirst":true/, "the person's asking is kept on the pairing record");

    // The Studio restarts: asking, as it was left; then the person turns it back on.
    await access.stop();
    access = studio();
    await access.initialize();
    assert.equal(await switchOf(), false, "a restart keeps it");
    assert.equal(access.approvesWithoutAsking(id), false);
    assert.equal((await access.command({ kind: "approve-without-asking", id, on: true })).status.clients[0]?.approveWithoutAsking, true);
    assert.equal(access.approvesWithoutAsking(id), true);

    // Off: the lines it opened on the agent's threads are closed too, not left for its next card.
    await access.command({ kind: "approve-without-asking", id, on: false });
    assert.equal(await switchOf(), false);
    assert.equal(access.approvesWithoutAsking(id), false);
    assert.deepEqual(turnedOff, [id, id], "each time the person turned asking on: at the start, and now");

    // On again, then the agent revoked: the record goes, and the switch with it.
    await access.command({ kind: "approve-without-asking", id, on: true });
    await access.command({ kind: "revoke", id });
    assert.equal(access.approvesWithoutAsking(id), false);
    const late = await access.command({ kind: "approve-without-asking", id, on: true });
    assert.match(late.status.reason ?? "", /no longer paired/, "nothing to turn on for an agent that is not paired");
    assert.equal(access.approvesWithoutAsking(id), false);
  } finally { await access.stop(); await rm(root, { recursive: true, force: true }); }
});

/**
 * `/v1/decide` (SPEC-067 R-16, R-19): the bridge's report of the person's answer, behind the same
 * proof as everything else, and never an MCP tool. The decision itself is agent-cards.test.ts.
 */
it("takes a decision only from a paired client, on its own route and not as a tool", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const discoveryPath = join(root, "agent-listener.json");
  const reads = new AgentThreadReads({ activeStore: () => null, reads: () => { throw new Error("no world"); }, worlds: () => [] });
  const access = new DesktopAgentAccess({ root, discoveryPath, studioVersion: "9.9.9", reads: () => reads });
  try {
    await access.initialize();
    const { port } = await discovered(discoveryPath);
    const asked = AgentPairReplySchema.parse(await (await post(port, "/v1/pair", { name: "Codex", kind: "codex", user: "" })).json());
    const decideBody = { cardId: "act_x", decision: "approve", surface: "client-form", shownAt: "2026-11-30T12:00:00.000Z", answeredAt: "2026-11-30T12:00:02.000Z" };
    assert.equal((await post(port, "/v1/decide", decideBody, asked.proof)).status, 401, "a request is not a pairing");
    await access.command({ kind: "approve", id: (await access.command({ kind: "status" })).status.pending[0]!.id });
    // This owner has no cards: the route answers, the bearer was accepted, and nothing is decided.
    assert.equal((await post(port, "/v1/decide", decideBody, asked.proof)).status, 404);
    assert.equal((await post(port, "/v1/decide", { decision: "approve" }, asked.proof)).status, 404);
  } finally { await access.stop(); await rm(root, { recursive: true, force: true }); }
});

// `/v1/attention` (SPEC-067 R-26): the bridge's word that a card waits in the Studio, behind the
// same proof and on a route of its own. Who is then called over is agent-reads.test.ts.
it("takes word that a card waits in the Studio only from a paired client, and only as a POST", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const discoveryPath = join(root, "agent-listener.json");
  const waiting: string[] = [];
  const reads = new AgentThreadReads({ activeStore: () => null, reads: () => { throw new Error("no world"); }, worlds: () => [], cardWaiting: (_store, card) => waiting.push(card.cardId) });
  const access = new DesktopAgentAccess({ root, discoveryPath, studioVersion: "9.9.9", reads: () => reads });
  try {
    await access.initialize();
    const { port } = await discovered(discoveryPath);
    const asked = AgentPairReplySchema.parse(await (await post(port, "/v1/pair", { name: "Codex", kind: "codex", user: "" })).json());
    const body = { cardId: "act_x", reason: "no-answer" };
    assert.equal((await post(port, "/v1/attention", body, asked.proof)).status, 401, "a request is not a pairing");
    assert.equal((await post(port, "/v1/attention", body)).status, 401);
    await access.command({ kind: "approve", id: (await access.command({ kind: "status" })).status.pending[0]!.id });
    // This owner has no cards: the route answers, the bearer was accepted, and nobody is called.
    assert.equal((await post(port, "/v1/attention", body, asked.proof)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/v1/attention`, { headers: { Authorization: `Bearer ${asked.proof}` } })).status, 405);
    assert.deepEqual(waiting, []);
  } finally { await access.stop(); await rm(root, { recursive: true, force: true }); }
});

// Codex on PR 3398: the development build installs arke-dev, which pairs with its own Studio; a
// page that showed and copied `arke connect` there sent the person to the other Studio, or nowhere.
it("names and copies the connect line with this channel's command", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-agents-"));
  const written: string[] = [];
  const access = new DesktopAgentAccess({ root, discoveryPath: join(root, "agent-listener.json"), studioVersion: "9.9.9", command: "arke-dev", writeClipboard: text => written.push(text) });
  try {
    await access.initialize();
    const reply = await access.command({ kind: "copy", connect: "claude-code" });
    assert.equal(reply.status.command, "arke-dev");
    assert.deepEqual(written, ["arke-dev connect claude-code"]);
  } finally { await access.stop(); await rm(root, { recursive: true, force: true }); }
});
it("does not advertise or start unqualified Store agent pairing", async () => {
  const root = await mkdtemp(join(tmpdir(), "arke-store-agents-"));
  const discoveryPath = join(root, "agent-listener.json");
  const access = new DesktopAgentAccess({ root, discoveryPath, studioVersion: "1.0.0",
    disabledReason: "External agents are not available in this edition." });
  try {
    await access.initialize();
    const { status } = await access.command({ kind: "status" });
    assert.equal(status.disabled, true);
    assert.equal(status.running, false);
    assert.equal(status.reason, "External agents are not available in this edition.");
    assert.deepEqual(status.clients, []);
    await assert.rejects(stat(discoveryPath), { code: "ENOENT" });
    await assert.rejects(access.command({ kind: "copy", connect: "claude-code" }), /not available/);
  } finally {
    await access.stop();
    await rm(root, { recursive: true, force: true });
  }
});
