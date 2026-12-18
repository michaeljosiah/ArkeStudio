import assert from "node:assert/strict";
import { join } from "node:path";
import { AgentClients, AgentListener, agentDecideRoute, agentMcpRoute } from "@arke-studio/coordinator";
import { Studio, StudioSession } from "../src/arke-cli/studio.ts";
import { runCli } from "../src/arke-cli/commands.ts";

// Pair two disposable clients against the actual loopback listener. Neither
// the user's client config nor the machine credential store participates.
export async function checkToolClients(dir, coordinator) {
  const clients = new AgentClients(join(dir, "fixture-clients.json"));
  await clients.load();
  const proofs = new Map();
  for (const kind of ["claude-code", "codex"]) {
    const { proof } = clients.request({ name: kind, kind, user: "fixture" });
    await clients.approve(clients.pending()[0].id);
    proofs.set(kind, proof);
  }
  const listener = new AgentListener(clients, { studioVersion: "0.5.184",
    routes: { "/v1/mcp": agentMcpRoute(() => coordinator.agentReads()),
      "/v1/decide": agentDecideRoute(() => coordinator.agentReads()) } });
  const port = await listener.start();
  const at = { version: 1, pid: process.pid, port, studioVersion: "0.5.184" };
  const id = clients.list().find(c => c.kind === "codex").id;
  const name = "ext_writer_rules_cost";
  async function cli(kind, ...argv) {
    const lines = [];
    const touches = [];
    const code = await runCli([...argv, "--client", kind], {
      version: at.studioVersion, command: "arke", platform: process.platform,
      discover: async () => at, studio: location => new Studio(location),
      credentials: { read: async key => proofs.get(key) },
      out: line => lines.push(line), err: line => lines.push(line),
      keptSession: { read: async () => { touches.push("read"); }, write: async () => { touches.push("write"); } },
    });
    assert.deepEqual(touches, []);
    return { code, text: lines.join("\n") };
  }
  const args = JSON.stringify({ productionId: "story", chapterId: "river" });
  try {
    const pack = coordinator.extensions.snapshot().packages.find(row => row.id === "writer.rules");
    const access = (allow, confirm) => coordinator.toolAccess({ kind: "tool-access", worldId: coordinator.getState().world.meta.worldId,
      id: pack.id, revision: pack.revision, tool: "cost", change: { client: id, allow } },
    { ready: () => true, clients: () => clients.list(), confirm: async () => confirm });
    assert.equal((await access(true, false)).status, "cancelled");
    assert(!(await cli("codex", "tools")).text.includes(name));
    assert.equal((await access(true, true)).status, "tool-access");
    assert((await cli("codex", "tools")).text.includes(name));
    assert(!(await cli("claude-code", "tools")).text.includes(name));
    assert.equal((await cli("claude-code", "call", name, args)).code, 1);
    const answer = await cli("codex", "call", name, args);
    assert.equal(answer.code, 0, answer.text);
    assert.match(answer.text, /not-triggered/);
    // Ask for a change through an ordinary native card. The check alone
    // must never provide the current metadata and art-direction receipts.
    const studio = new Studio(at);
    const proof = proofs.get("codex");
    const session = new StudioSession(studio, proof, at.studioVersion);
    const invoke = async (name, args) => {
      const answer = await session.rpc("tools/call", { name, arguments: args });
      assert.equal(answer.status, 200);
      return answer.body.result;
    };
    const read = async (tool, args = {}) => {
      const response = await invoke(tool, args);
      return JSON.parse(response.content[1].text).checkReceiptId;
    };
    const before = coordinator.getState().world.meta.logline;
    const suggest = ids => invoke("prepare_action", { actions: [{ kind: "world-metadata",
      changes: { logline: "Magic always exacts a toll." }, checkReceiptIds: ids }] });
    try {
      const advice = await read(name, JSON.parse(args));
      const refused = await suggest([advice]);
      assert(refused.isError || !JSON.parse(refused.content[0].text).cards?.length, "Advice authorized an edit.");
      const offered = await suggest([await read("get_world_metadata"), await read("get_art_direction")]);
      assert(!offered.isError, offered.content[0].text);
      const [card] = JSON.parse(offered.content[0].text).cards;
      assert.equal(card.state, "pending");
      const decision = await studio.decide(proof, { cardId: card.cardId, surface: "client-form", decision: "deny",
        shownAt: new Date(Date.now() - 1500).toISOString(), answeredAt: new Date().toISOString() });
      assert.equal(decision.status, 200);
      assert.equal(decision.body.decision.outcome, "denied");
      assert.equal(coordinator.getState().world.meta.logline, before);
    } finally { await session.end(); }
    assert.equal((await access(false, false)).status, "tool-access");
    assert(!(await cli("codex", "tools")).text.includes(name));
    assert.equal((await cli("codex", "call", name, args)).code, 1);
    console.log("Verified two CLI pairings, discovery, refusal, approval, scoped MCP check and revocation.");
  } finally {
    await listener.stop();
    coordinator.agentReads().releaseAll();
  }
}
