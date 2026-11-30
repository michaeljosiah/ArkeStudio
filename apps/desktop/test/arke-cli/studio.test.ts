import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { createInterface } from "node:readline";
import { it } from "node:test";
import { AgentThreadReads } from "@arke-studio/coordinator";
import { DesktopAgentAccess } from "../../src/agent-access.js";
import { agentDiscoveryPath } from "../../src/agent-home.js";
import { runBridge } from "../../src/arke-cli/bridge.js";
import { Studio, StudioSession, StudioUnreachableError, discoverStudio, pidAlive, studioRequest } from "../../src/arke-cli/studio.js";

/**
 * The command against the Studio's own listener, not a stand-in: the routes, headers and statuses
 * the two sides must agree on are checked where a change to either would break them. No world is
 * open here; what a card does is agent-cards.test.ts, and what the bridge does with one is
 * bridge.test.ts.
 */
async function studioHost() {
  const root = await mkdtemp(join(tmpdir(), "arke-cli-studio-"));
  const home = join(root, "agents-home");
  const reads = new AgentThreadReads({ activeStore: () => null, reads: () => { throw new Error("no world"); }, worlds: () => [] });
  const access = new DesktopAgentAccess({ root, discoveryPath: agentDiscoveryPath(home), studioVersion: "9.9.9", reads: () => reads });
  await access.initialize();
  const approve = async () => { await access.command({ kind: "approve", id: (await access.command({ kind: "status" })).status.pending[0]!.id }); };
  return { home, access, approve, cleanup: async () => { await access.stop().catch(() => {}); await rm(root, { recursive: true, force: true }); } };
}

it("finds a running Studio, and none behind a file its process left (R-45)", async () => {
  const h = await studioHost();
  try {
    const at = await discoverStudio(h.home);
    assert.deepEqual([at?.studioVersion, at?.pid], ["9.9.9", process.pid]);
    assert.equal(await discoverStudio(h.home, () => false), null, "a crash's file names a pid that is gone");
    assert.equal(await discoverStudio(join(h.home, "elsewhere")), null);
    await writeFile(agentDiscoveryPath(h.home), "{\"version\":2}");
    assert.equal(await discoverStudio(h.home), null, "a file this command does not understand is not a Studio");
    assert.equal(pidAlive(process.pid), true);
    await h.access.stop();
    await mkdir(h.home, { recursive: true });
    assert.equal(await discoverStudio(h.home), null, "a Studio that stopped took its file with it");
  } finally { await h.cleanup(); }
});

it("pairs, greets and reads through the Studio's own listener", async () => {
  const h = await studioHost();
  try {
    const studio = new Studio((await discoverStudio(h.home))!);
    const asked = await studio.pair({ name: "Claude Code", kind: "claude-code", user: "maren" });
    assert.ok("proof" in asked);
    assert.match(asked.code, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    assert.equal(await studio.pairState(asked.proof), "pending");
    assert.equal(await studio.hello(asked.proof), null, "a request is not a pairing");
    await h.approve();
    assert.equal(await studio.pairState(asked.proof), "approved");
    const hello = await studio.hello(asked.proof);
    assert.deepEqual([hello?.studioVersion, hello?.client.name, hello?.client.kind], ["9.9.9", "Claude Code", "claude-code"]);
    assert.equal(await studio.pairState("0".repeat(64)), "expired", "a proof the Studio never issued is over, not pending");

    const session = new StudioSession(studio, asked.proof, "9.9.9");
    const listed = await session.rpc("tools/list");
    const names = (listed.body!.result as { tools: Array<{ name: string }> }).tools.map(tool => tool.name);
    assert.ok(names.includes("list_worlds") && names.includes("describe_action"));
    const worlds = await session.rpc("tools/call", { name: "list_worlds", arguments: {} });
    assert.deepEqual(JSON.parse((worlds.body!.result as { content: Array<{ text: string }> }).content[0]!.text), { worlds: [] });
    assert.equal(h.access.status().connected.length, 0, "no connection is held between requests");
    await session.end();

    // Revoked in the Studio: the same proof is refused from then on, and a session says so by status.
    await h.access.command({ kind: "revoke", id: hello!.client.id });
    assert.equal(await studio.hello(asked.proof), null);
    assert.equal((await new StudioSession(studio, asked.proof, "9.9.9").rpc("tools/list")).status, 401);
    assert.equal((await studio.decide(asked.proof, { cardId: "act_x", decision: "approve", surface: "client-form", shownAt: new Date().toISOString(), answeredAt: new Date().toISOString() })).status, 401);
  } finally { await h.cleanup(); }
});

it("does not send a body the listener would cut the connection on", async () => {
  const h = await studioHost();
  try {
    const { port } = (await discoverStudio(h.home))!;
    const reply = await studioRequest(port, "/v1/pair", { method: "POST", body: { name: "x".repeat(70_000), kind: "other", user: "" } });
    assert.equal(reply.status, 413);
    await h.access.stop();
    await assert.rejects(studioRequest(port, "/v1/hello"), (error: unknown) => error instanceof StudioUnreachableError && !error.timedOut);
  } finally { await h.cleanup(); }
});

it("serves a client end to end: `arke mcp` over the Studio's listener", async () => {
  const h = await studioHost();
  try {
    const at = (await discoverStudio(h.home))!;
    const asked = await new Studio(at).pair({ name: "Codex", kind: "codex", user: "" });
    assert.ok("proof" in asked);
    await h.approve();
    const input = new PassThrough(), output = new PassThrough();
    const lines: any[] = [];
    const waiting: Array<() => void> = [];
    createInterface({ input: output }).on("line", line => { lines.push(JSON.parse(line)); waiting.shift()?.(); });
    const done = runBridge({ input, output, diagnostics: () => {}, kind: "codex", command: "arke", version: "9.9.9", discover: () => discoverStudio(h.home), proof: async () => asked.proof });
    const ask = async (message: unknown) => { const next = new Promise<void>(resolve => waiting.push(resolve)); input.write(`${JSON.stringify(message)}\n`); await next; return lines.at(-1); };

    await ask({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: { elicitation: {} } } });
    const listed = await ask({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    assert.ok(listed.result.tools.some((tool: { name: string }) => tool.name === "search_canon"), "the Studio's own tools");
    // No world is open: the Studio's own words come back as a tool result, through the bridge untouched.
    const read = await ask({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_canon", arguments: { query: "tide" } } });
    assert.equal(read.result.isError, true);
    assert.match(read.result.content[0].text, /No world is open/);
    const unknown = await ask({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "decide_card", arguments: {} } });
    assert.equal(unknown.error.code, -32602, "the Studio's refusal of a tool it does not offer is passed on as it is");
    input.end();
    await done;
  } finally { await h.cleanup(); }
});
