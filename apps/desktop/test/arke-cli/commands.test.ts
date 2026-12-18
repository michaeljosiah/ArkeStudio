import assert from "node:assert/strict";
import { it } from "node:test";
import { AgentClientKindSchema, type AgentClientKind, type AgentHello, type AgentListenerDiscovery, type AgentPairState } from "@arke-studio/contracts";
import { runCli, type CliDeps } from "../../src/arke-cli/commands.js";
import { StudioUnreachableError, type Studio } from "../../src/arke-cli/studio.js";
import { PROOF, card } from "./fake-listener.js";

/**
 * The command's wording and its order of work, with everything it touches handed in: a Studio
 * that answers as the listener does, a credential store in memory, a clock the sleeps advance,
 * and a recorder where a client's own command would run. The lines are design turn 289's (289d).
 */
const AT: AgentListenerDiscovery = { version: 1, port: 5000, pid: 1, studioVersion: "0.5.116" };
// Midday, so the day reads the same in whatever zone the test runs.
const START = Date.UTC(2026, 10, 30, 12), EXPIRES = Date.UTC(2027, 1, 27, 12);
const hello = (kind: AgentClientKind, expiresAt: number | null = EXPIRES): AgentHello =>
  ({ studioVersion: "0.5.116", client: { id: "6f1c1c60-6f2f-4a0e-9d0c-0d4f5c1f6a10", name: "x", kind, expiresAt } });

function cli(over: Partial<CliDeps> & { running?: boolean; stored?: AgentClientKind[]; states?: Array<AgentPairState["state"] | "gone">; world?: string | null } = {}) {
  const out: string[] = [], err: string[] = [];
  const ran: Array<{ path: string; args: readonly string[] }> = [];
  const launched: string[] = [], pairs: unknown[] = [], calls: string[] = [];
  const stored = new Map<AgentClientKind, string>((over.stored ?? []).map(kind => [kind, PROOF]));
  const states = [...(over.states ?? ["pending", "approved"])];
  let now = START, discovered = over.running !== false;
  const world = over.world === undefined ? "The Undersong" : over.world;
  const tool = (value: unknown, isError = false) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }], ...(isError ? { isError } : {}) });
  const studio = {
    at: AT,
    pair: async (request: unknown) => { pairs.push(request); return { proof: PROOF, code: "K7QP-2M4X", expiresAt: START + 300_000 }; },
    pairState: async () => { const state = states.shift() ?? "pending"; if (state === "gone") throw new StudioUnreachableError(false); return state; },
    // A proof is a pairing only once it is stored here, which the command does on approval.
    hello: async (proof: string) => proof === PROOF && [...stored.values()].includes(proof) ? hello("claude-code") : null,
    mcp: async (_proof: string, rpc: { id: number; method: string; params?: any }, sessionId?: string) => {
      calls.push(rpc.method === "tools/call" ? `call ${rpc.params.name}` : rpc.method);
      const result = (value: unknown) => ({ status: 200, body: { result: value }, ...(sessionId ? {} : { sessionId: "s1" }) });
      if (rpc.method === "initialize") return result({});
      if (rpc.method === "tools/list") return result({ tools: [
        { name: "search_canon", description: "Search the world's canon (e.g. a tide) by meaning. It changes nothing. More follows here." },
        { name: "prepare_action", description: "Prepare work as a card for the person to approve." }] });
      const name = rpc.params.name;
      if (name === "list_worlds") return result(tool({ worlds: [{ name: "Juju", open: false }, ...(world ? [{ name: world, open: true }] : [])] }));
      if (name === "prepare_action") return result(tool({ cards: [card("act_1")] }));
      return result(tool("error: Unknown tool", true));
    },
    endSession: async () => { calls.push("end"); },
    decide: async () => { calls.push("decide"); return { status: 200, body: {} }; },
    attention: async (_proof: string, body: { cardId: string; reason: string }) => { calls.push(`attention ${body.cardId} ${body.reason}`); },
  };
  const deps: CliDeps = {
    version: "0.5.116", command: "arke", platform: "win32",
    out: line => out.push(line), err: line => err.push(line),
    discover: async () => discovered ? AT : null,
    studio: () => studio as unknown as Studio,
    credentials: {
      read: async kind => stored.get(kind) ?? null,
      write: async (kind, proof) => { stored.set(kind, proof); },
      remove: async kind => stored.delete(kind),
      kinds: async () => AgentClientKindSchema.options.filter(kind => stored.has(kind)),
    },
    user: () => "maren", now: () => now, sleep: async ms => { now += ms; },
    studioExecutable: "C:\\Programs\\Arke Studio\\Arke Studio.exe",
    launch: executable => { launched.push(executable); },
    which: async name => `C:\\tools\\${name}.cmd`,
    run: async (path, args) => { ran.push({ path, args }); return { code: 0, output: "" }; },
    readInput: async () => "",
    bridge: async () => {},
    ...over,
  };
  return {
    out, err, ran, launched, pairs, calls, stored, deps,
    appear: () => { discovered = true; },
    async run(...argv: string[]) {
      const code = await runCli(argv, deps);
      assert.equal([...out, ...err].some(line => line.includes(PROOF)), false, "the proof is never printed");
      assert.equal(ran.some(one => one.args.some(arg => arg.includes(PROOF))), false, "nor passed to a client's command");
      return code;
    },
  };
}

it("connects Claude Code in one run: pair, approve, add (289d)", async () => {
  const c = cli();
  assert.equal(await c.run("connect", "claude-code"), 0);
  assert.deepEqual(c.out, [
    "Arke Studio 0.5.116 · running",
    "Pairing code  K7QP-2M4X",
    "Approve it in Arke Studio › Settings › Your agents",
    "✓ Approved · Claude Code · until 27 Feb 2027",
    "✓ Added to Claude Code · claude mcp add --scope user arke -- cmd /c arke mcp --client claude-code",
    "Open Claude Code and ask: what can you do in Arke?",
  ]);
  assert.deepEqual(c.err, []);
  assert.deepEqual(c.pairs, [{ name: "Claude Code", kind: "claude-code", user: "maren" }]);
  assert.equal(c.stored.get("claude-code"), PROOF, "the proof is kept once the Studio says approved");
  assert.deepEqual(c.ran, [{ path: "C:\\tools\\claude.cmd", args: ["mcp", "add", "--scope", "user", "arke", "--", "cmd", "/c", "arke", "mcp", "--client", "claude-code"] }]);
});

it("does not pair again a client that is paired, and names the open world", async () => {
  const c = cli({ stored: ["claude-code"] });
  assert.equal(await c.run("connect", "claude-code"), 0);
  assert.deepEqual(c.out.slice(0, 2), ["Arke Studio 0.5.116 · running · The Undersong", "✓ Paired · Claude Code · until 27 Feb 2027"]);
  assert.deepEqual(c.pairs, []);
  assert.equal(c.ran.length, 1);
});

it("writes each client's own line, for the platform and the build", async () => {
  const linux = cli({ platform: "linux", stored: ["claude-code"] });
  await linux.run("connect", "claude-code");
  assert.equal(linux.out.at(-2), "✓ Added to Claude Code · claude mcp add --scope user arke -- arke mcp --client claude-code");

  const codex = cli({ stored: ["codex"] });
  assert.equal(await codex.run("connect", "codex"), 0);
  assert.deepEqual(codex.out.slice(2), [
    "✓ Added to Codex · codex mcp add arke -- cmd /c arke mcp --client codex",
    "Open Codex and ask: what can you do in Arke?",
    "Codex asks you Arke's questions only with approval_policy.granular.mcp_elicitations set in its config.",
    "Not changed. Without it, decide cards in Arke Studio.",
  ]);
  assert.deepEqual(codex.ran[0]!.args, ["mcp", "add", "arke", "--", "cmd", "/c", "arke", "mcp", "--client", "codex"], "nothing but the server is added to Codex");

  // The dev channel's command, so both builds can be connected on one machine.
  const dev = cli({ command: "arke-dev", stored: ["claude-code"] });
  await dev.run("connect", "claude-code");
  assert.equal(dev.out.at(-2), "✓ Added to Claude Code · claude mcp add --scope user arke-dev -- cmd /c arke-dev mcp --client claude-code");
});

it("prints the line to run when the client's command is not on PATH", async () => {
  const c = cli({ stored: ["claude-code"], which: async () => null });
  assert.equal(await c.run("connect", "claude-code"), 1);
  assert.deepEqual(c.out.slice(2), [
    "Claude Code's command (claude) is not on PATH. Once it is, run:",
    "claude mcp add --scope user arke -- cmd /c arke mcp --client claude-code",
  ]);
  assert.deepEqual(c.ran, []);
});

it("takes a client's refusal as it is said, and a second connect as ordinary", async () => {
  const twice = cli({ stored: ["claude-code"], run: async () => ({ code: 1, output: "MCP server arke already exists in user config\n" }) });
  assert.equal(await twice.run("connect", "claude-code"), 0);
  assert.deepEqual(twice.out.slice(2), ["✓ Already in Claude Code", "Open Claude Code and ask: what can you do in Arke?"]);

  const refused = cli({ stored: ["claude-code"], run: async () => ({ code: 2, output: "\nerror: unknown option '--scope'\nusage: ...\n" }) });
  assert.equal(await refused.run("connect", "claude-code"), 1);
  assert.deepEqual(refused.err, ["Claude Code did not add it: error: unknown option '--scope'", "Run it yourself:", "claude mcp add --scope user arke -- cmd /c arke mcp --client claude-code"]);
});

it("shows OpenCode's config and writes nothing", async () => {
  const c = cli({ stored: ["opencode"] });
  assert.equal(await c.run("connect", "opencode"), 0);
  assert.equal(c.out[2], "Add this to opencode.json (for every project: ~/.config/opencode/opencode.json):");
  assert.deepEqual(JSON.parse(c.out.slice(3, -1).join("\n")), { mcp: { arke: { type: "local", command: ["cmd", "/c", "arke", "mcp", "--client", "opencode"], enabled: true } } });
  assert.equal(c.out.at(-1), "Not written. OpenCode's config is yours to edit.");
  assert.deepEqual(c.ran, []);
});

it("pairs only on approval, and says plainly when it was rejected, expired or cut short", async () => {
  const approved = cli();
  assert.equal(await approved.run("pair", "--name", "My agent", "--client", "claude-desktop"), 0);
  assert.deepEqual(approved.out, ["Pairing code  K7QP-2M4X", "Approve it in Arke Studio › Settings › Your agents", "✓ Approved · Claude Desktop · until 27 Feb 2027"]);
  assert.deepEqual(approved.pairs, [{ name: "My agent", kind: "claude-desktop", user: "maren" }]);
  assert.equal(approved.stored.get("claude-desktop"), PROOF);

  // The listener says "expired" for any request that is gone; one gone inside its five minutes was rejected.
  const rejected = cli({ states: ["pending", "pending", "expired"] });
  assert.equal(await rejected.run("pair", "--client", "codex"), 1);
  assert.deepEqual(rejected.err, ["Rejected in Arke Studio. Nothing was paired."]);
  assert.equal(rejected.stored.size, 0);

  const expired = cli({ states: Array.from({ length: 400 }, () => "pending" as const) });
  assert.equal(await expired.run("pair", "--client", "codex"), 1);
  assert.deepEqual(expired.err, ["The code expired. Nothing was paired."]);
  assert.equal(expired.deps.now() - START, 300_000, "asked once a second for the code's five minutes");
  assert.equal(expired.stored.size, 0);

  const closed = cli({ states: ["pending", "gone"] });
  assert.equal(await closed.run("pair", "--client", "codex"), 1);
  assert.deepEqual(closed.err, ["Arke Studio closed before the request was approved. Nothing was paired."]);

  const full = cli();
  (full.deps.studio(AT) as any).pair = async () => ({ refused: 429 });
  assert.equal(await full.run("pair", "--client", "codex"), 1);
  assert.deepEqual(full.err, ["5 pairing requests are already waiting. Approve or reject one in Arke Studio › Settings › Your agents."]);
});

it("says when an approved pairing could not be kept on this PC", async () => {
  const c = cli();
  c.deps.credentials.write = async () => { throw new Error("Windows could not protect the credential."); };
  assert.equal(await c.run("pair", "--client", "codex"), 1);
  assert.deepEqual(c.err, ["Approved, but this PC could not keep the credential. Windows could not protect the credential.", "Revoke Codex in Arke Studio › Settings › Your agents, then pair again."]);
});

it("reports the Studio, the open world and what is paired", async () => {
  const closed = cli({ running: false });
  assert.equal(await closed.run("status"), 1);
  assert.deepEqual(closed.out, ["Arke Studio 0.5.116 · not running"]);

  const unpaired = cli();
  assert.equal(await unpaired.run("status"), 0);
  assert.deepEqual(unpaired.out, ["Arke Studio 0.5.116 · running"]);

  const paired = cli({ stored: ["claude-code"] });
  assert.equal(await paired.run("status"), 0);
  assert.deepEqual(paired.out, ["Arke Studio 0.5.116 · running · The Undersong", "Claude Code · paired · until 27 Feb 2027"]);
  assert.deepEqual(paired.calls, ["initialize", "call list_worlds", "end"], "the session it asked on is ended");

  const none = cli({ stored: ["claude-code"], world: null });
  await none.run("status");
  assert.equal(none.out[0], "Arke Studio 0.5.116 · running · no world open");

  const ended = cli({ stored: ["codex"] });
  (ended.deps.studio(AT) as any).hello = async () => null;
  await ended.run("status");
  assert.deepEqual(ended.out, ["Arke Studio 0.5.116 · running", "Codex · pairing ended"]);
});

it("opens the Studio and waits for it", async () => {
  const already = cli();
  assert.equal(await already.run("start"), 0);
  assert.deepEqual([already.out, already.launched], [["Arke Studio 0.5.116 · running"], []]);

  const opened = cli({ running: false });
  const sleep = opened.deps.sleep;
  let waits = 0;
  opened.deps.sleep = async ms => { await sleep(ms); if (++waits === 3) opened.appear(); };
  assert.equal(await opened.run("start"), 0);
  assert.deepEqual([opened.out, opened.launched], [["Arke Studio 0.5.116 · running"], ["C:\\Programs\\Arke Studio\\Arke Studio.exe"]]);

  const never = cli({ running: false });
  assert.equal(await never.run("start"), 1);
  assert.deepEqual(never.err, ["Arke Studio did not start within 60 seconds."]);
  assert.equal(never.deps.now() - START, 60_000);

  const loose = cli({ running: false, studioExecutable: null });
  assert.equal(await loose.run("start"), 1);
  assert.deepEqual([loose.err, loose.launched], [["This arke is not running from an installed Arke Studio. Open Arke Studio yourself."], []]);
});

it("forgets a credential here and says where revoking is done", async () => {
  const c = cli({ stored: ["claude-code"] });
  assert.equal(await c.run("unpair", "--client", "claude-code"), 0);
  assert.deepEqual(c.out, ["Forgot this PC's credential for Claude Code.", "Revoking is done in Arke Studio › Settings › Your agents."]);
  assert.equal(c.stored.size, 0);
  const none = cli();
  await none.run("unpair", "--client", "codex");
  assert.equal(none.out[0], "No credential for Codex on this PC.");
});

it("lists the tools and calls one, as the client paired here", async () => {
  const c = cli({ stored: ["codex"] });
  assert.equal(await c.run("tools"), 0);
  assert.deepEqual(c.out, ["search_canon    Search the world's canon (e.g. a tide) by meaning.", "prepare_action  Prepare work as a card for the person to approve."]);

  const failed = cli({ stored: ["codex"] });
  assert.equal(await failed.run("call", "no_such_tool", "{}"), 1);
  assert.deepEqual([failed.out, failed.err], [[], ["error: Unknown tool"]]);

  const nobody = cli();
  assert.equal(await nobody.run("tools"), 1);
  assert.deepEqual(nobody.err, ["No agent is paired on this PC. Run: arke connect <client>"]);
  const other = cli({ stored: ["codex"] });
  assert.equal(await other.run("tools", "--client", "claude-code"), 1);
  assert.deepEqual(other.err, ["This agent is not paired with Arke Studio. Run: arke connect claude-code"]);
  const closed = cli({ running: false, stored: ["codex"] });
  assert.equal(await closed.run("call", "search_canon"), 1);
  assert.deepEqual(closed.err, ["Arke Studio is not running. Open it, or run: arke start"]);
});

it("prepares a card from a terminal and never decides it (R-42)", async () => {
  const c = cli({ stored: ["claude-code"] });
  assert.equal(await c.run("call", "prepare_action", JSON.stringify({ actions: [{ kind: "rename-scene" }] })), 0);
  assert.deepEqual(JSON.parse(c.out.join("\n")), { cards: [card("act_1")] }, "the card as the Studio gave it: pending, with nothing asked");
  // A terminal asks nobody, so it says so: the Studio calls the person over for the card (R-26).
  assert.deepEqual(c.calls, ["initialize", "call prepare_action", "end", "attention act_1 client-cannot-ask"]);
  assert.equal(c.calls.includes("decide"), false);
});

it("takes a call's arguments from stdin, and shows what arrived when it is not JSON", async () => {
  // PowerShell hands a .cmd its arguments with the quotes gone.
  const eaten = cli({ stored: ["codex"] });
  assert.equal(await eaten.run("call", "list_worlds", "{query:tide}"), 2);
  assert.deepEqual(eaten.err, ["The arguments are not JSON: {query:tide}", "Run: arke help"]);
  const piped = cli({ stored: ["codex"], readInput: async () => "{\"query\":\"tide\"}\r\n" });
  assert.equal(await piped.run("call", "list_worlds", "-"), 0);
  assert.deepEqual(piped.calls, ["initialize", "call list_worlds", "end"]);
});

it("refuses what it does not understand with the way to help", async () => {
  for (const argv of [["frobnicate"], ["connect"], ["connect", "claude-desktop"], ["pair", "--client", "vim"], ["unpair"], ["call"], ["call", "search_canon", "{not json"], ["call", "search_canon", "[1]"], ["status", "--loud", "1"], ["pair", "--name"]]) {
    const c = cli();
    assert.equal(await c.run(...argv), 2, argv.join(" "));
    assert.equal(c.err.at(-1), "Run: arke help", argv.join(" "));
    assert.deepEqual([c.out, c.pairs, c.ran], [[], [], []], argv.join(" "));
  }
  const help = cli();
  assert.equal(await help.run(), 0);
  assert.equal(help.out[0], "arke 0.5.116");
  for (const verb of ["status", "start", "connect", "pair", "unpair", "tools", "call", "mcp", "help"]) assert.ok(help.out.some(line => line.startsWith(`  arke ${verb}`)), verb);
});

it("hands `arke mcp` the client kind it was started for", async () => {
  const kinds: AgentClientKind[] = [];
  const c = cli({ bridge: async kind => { kinds.push(kind); } });
  assert.equal(await c.run("mcp", "--client", "codex"), 0);
  assert.equal(await c.run("mcp"), 0);
  assert.deepEqual(kinds, ["codex", "other"]);
  assert.deepEqual(c.out, [], "the bridge owns stdout: the command adds nothing to it");
});

/**
 * Codex on PR 3398: a read's receipt lives in its session, and prepare_action takes only receipts
 * from its own. With a session for each `arke call`, a read and then a prepare could never work.
 */
it("keeps one session across calls, so a read's receipt is there for the prepare typed after it", async () => {
  const kept = new Map<string, string>();
  const sessions: Array<string | undefined> = [];
  const c = cli({ stored: ["claude-code"], keptSession: {
    read: async kind => kept.get(kind) ?? null,
    write: async (kind, _at, id) => { if (id === null) kept.delete(kind); else kept.set(kind, id); },
  } });
  const mcp = (c.deps.studio(AT) as unknown as { mcp: (...args: unknown[]) => Promise<unknown> }).mcp;
  (c.deps.studio(AT) as unknown as { mcp: unknown }).mcp = async (proof: string, rpc: { method: string }, sessionId?: string) => {
    if (rpc.method !== "initialize") sessions.push(sessionId);
    return mcp(proof, rpc, sessionId);
  };
  assert.equal(await c.run("call", "list_worlds"), 0);
  assert.equal(await c.run("call", "prepare_action", "{}"), 0);
  assert.deepEqual(sessions, ["s1", "s1"], "the second call rides the first one's session");
  assert.deepEqual(c.calls.filter(call => call === "initialize" || call === "end"), ["initialize"], "made once, and not ended between calls");
  assert.equal(kept.get("claude-code"), "s1");
});

it("checks advisory tools in a new session without touching native receipts", async () => {
  const touches: string[] = [];
  const c = cli({ stored: ["claude-code"], keptSession: {
    read: async () => { touches.push("read"); return "native"; },
    write: async () => { touches.push("write"); },
  } });
  assert.equal(await c.run("call", "ext_writer_rules_cost"), 1);
  assert.deepEqual(c.calls, ["initialize", "call ext_writer_rules_cost", "end"]);
  assert.deepEqual(touches, []);
});

it("registers the launcher by its full path when it runs from an installed Studio", async () => {
  const launcher = "C:\\Users\\maren\\AppData\\Local\\Programs\\Arke Studio\\resources\\bin\\arke.cmd";
  const c = cli({ stored: ["claude-code"], launcher });
  assert.equal(await c.run("connect", "claude-code"), 0);
  assert.deepEqual(c.ran[0]!.args, ["mcp", "add", "--scope", "user", "arke", "--", "cmd", "/c", launcher, "mcp", "--client", "claude-code"]);
  assert.ok(c.out.some(line => line.includes(`cmd /c "${launcher}" mcp --client claude-code`)), "the line it prints is one a person could paste");
});
