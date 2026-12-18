import {
  AGENT_CLIENT_LABEL, AGENT_PAIRING_TTL_MS, AGENT_PENDING_LIMIT, AgentClientKindSchema,
  type AgentClientKind, type AgentConnectId, type AgentListenerDiscovery,
} from "@arke-studio/contracts";
import type { AgentCredentials } from "./credential.js";
import { NOT_PAIRED, NOT_RUNNING, StudioSession, StudioUnreachableError, studioRefusal, type Studio } from "./studio.js";

/**
 * The `arke` command (SPEC-067 R-37 – R-45, R-48): what a person types, and what `arke connect`
 * does for them in one line. Everything it touches is handed in, so the wording below is tested
 * without a Studio, a client or a credential store.
 *
 * Its lines are the terminal of design turn 289 (frame 289d): labels and data, a middle dot
 * between facts, no sentences where a fact will do.
 *
 * It never decides a card (R-42). A terminal can prepare one with `arke call prepare_action`,
 * and is handed it pending, as any client that cannot ask is: the person decides it in the Studio.
 * Nothing in this file calls the listener's decide route, and the test holds it to that.
 */
export interface CliDeps {
  version: string;
  /** `arke` or `arke-dev`: the name this build answers to, and the name it gives its MCP server. */
  command: string;
  platform: NodeJS.Platform;
  out(line: string): void;
  err(line: string): void;
  discover(): Promise<AgentListenerDiscovery | null>;
  studio(at: AgentListenerDiscovery): Studio;
  credentials: Pick<AgentCredentials, "read" | "write" | "remove" | "kinds">;
  /** The machine's user name, shown beside a pairing request in the Studio (R-2). */
  user(): string;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** The Studio's own executable, or null when this command is not running from an installed copy. */
  studioExecutable: string | null;
  launch(executable: string): void;
  /** A client's command on PATH, as a full path, or null. */
  which(command: string): Promise<string | null>;
  run(path: string, args: readonly string[]): Promise<{ code: number; output: string }>;
  /** All of stdin, for `arke call <tool> -`. */
  readInput(): Promise<string>;
  /** `arke mcp`: serve stdio until the client closes it. */
  bridge(kind: AgentClientKind): Promise<void>;
  /**
   * The session `arke call` left open for this kind on this Studio, and where the next is kept.
   * A session id opens nothing without the proof; it is kept so a read's receipt is still there
   * for the `prepare_action` typed after it.
   */
  keptSession?: { read(kind: AgentClientKind, at: AgentListenerDiscovery): Promise<string | null>; write(kind: AgentClientKind, at: AgentListenerDiscovery, sessionId: string | null): Promise<void> };
  /** The launcher beside this command in an installed Studio, as a full path, or null when run loose. */
  launcher?: string | null;
}

const CONNECT_IDS: readonly AgentConnectId[] = ["claude-code", "codex", "opencode"];
const YOUR_AGENTS = "Arke Studio › Settings › Your agents";
const START_WAIT_MS = 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const until = (expiresAt: number | null | undefined): string => {
  if (expiresAt === null || expiresAt === undefined) return "never expires";
  const day = new Date(expiresAt);
  return `until ${day.getDate()} ${MONTHS[day.getMonth()]} ${day.getFullYear()}`;
};
/** `world` undefined is "not known" (nothing paired to ask with); null is "none open". */
const running = (version: string, world?: string | null): string =>
  `Arke Studio ${version} · running${world === undefined ? "" : ` · ${world ?? "no world open"}`}`;

export function arkeHelp(command: string, version: string): string[] {
  const row = (usage: string, what: string) => `  ${`${command} ${usage}`.padEnd(52)}${what}`;
  return [
    `${command} ${version}`,
    "",
    row("status", "Whether Arke Studio is running, and what is paired"),
    row("start", "Open Arke Studio"),
    row("connect <client>", "Pair a client and add Arke to it"),
    row("pair --name <name> --client <kind>", "Pair without changing a client's config"),
    row("unpair --client <kind>", "Forget this PC's credential for a client"),
    row("tools [--client <kind>]", "List the tools a paired agent is offered"),
    row("call <tool> [json | -] [--client <kind>]", "Call one tool and print its answer (- reads the JSON from stdin)"),
    row("mcp --client <kind>", "The MCP server a client starts"),
    row("help", ""),
    "",
    `connect: ${CONNECT_IDS.join(", ")}`,
    `kinds:   ${AgentClientKindSchema.options.join(", ")}`,
  ].map(line => line.trimEnd());
}

class UsageError extends Error {}

function parse(argv: readonly string[], allowed: readonly string[]): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [], flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) { positional.push(arg); continue; }
    const name = arg.slice(2), value = argv[i + 1];
    if (!allowed.includes(name) || value === undefined) throw new UsageError(allowed.includes(name) ? `--${name} needs a value.` : `Unknown option ${arg}.`);
    flags.set(name, value); i++;
  }
  return { positional, flags };
}

function kindOf(value: string | undefined, fallback?: AgentClientKind): AgentClientKind {
  if (value === undefined && fallback) return fallback;
  const parsed = AgentClientKindSchema.safeParse(value);
  if (!parsed.success) throw new UsageError(`--client is one of: ${AgentClientKindSchema.options.join(", ")}.`);
  return parsed.data;
}

export async function runCli(argv: readonly string[], deps: CliDeps): Promise<number> {
  const [verb = "help", ...rest] = argv;
  try {
    switch (verb) {
      case "help": case "--help": case "-h": arkeHelp(deps.command, deps.version).forEach(deps.out); return 0;
      case "version": case "--version": deps.out(deps.version); return 0;
      case "status": parse(rest, []); return await status(deps);
      case "start": parse(rest, []); return await start(deps);
      case "pair": {
        const { flags } = parse(rest, ["name", "client"]);
        const kind = kindOf(flags.get("client"), "other");
        return await withStudio(deps, async studio => await pair(deps, studio, kind, flags.get("name") ?? AGENT_CLIENT_LABEL[kind]) ? 0 : 1);
      }
      case "unpair": {
        const { flags } = parse(rest, ["client"]);
        return await unpair(deps, kindOf(flags.get("client")));
      }
      case "connect": {
        const { positional } = parse(rest, []);
        const id = CONNECT_IDS.find(one => one === positional[0]);
        if (!id || positional.length !== 1) throw new UsageError(`${deps.command} connect takes one of: ${CONNECT_IDS.join(", ")}.`);
        return await connect(deps, id);
      }
      case "tools": {
        const { flags } = parse(rest, ["client"]);
        return await tools(deps, flags.get("client"));
      }
      case "call": {
        const { positional, flags } = parse(rest, ["client"]);
        const [tool, json, ...extra] = positional;
        if (!tool || extra.length > 0) throw new UsageError(`${deps.command} call <tool> [json | -]`);
        return await call(deps, tool, json, flags.get("client"));
      }
      case "mcp": {
        const { flags } = parse(rest, ["client"]);
        await deps.bridge(kindOf(flags.get("client"), "other"));
        return 0;
      }
      default: throw new UsageError(`Unknown command ${verb}.`);
    }
  } catch (error) {
    if (error instanceof UsageError) { deps.err(error.message); deps.err(`Run: ${deps.command} help`); return 2; }
    // The Studio closed between finding it and asking it.
    if (error instanceof StudioUnreachableError) { deps.err(error.timedOut ? error.message : NOT_RUNNING(deps.command)); return 1; }
    throw error;
  }
}

async function withStudio(deps: CliDeps, work: (studio: Studio, at: AgentListenerDiscovery) => Promise<number>): Promise<number> {
  const at = await deps.discover();
  if (!at) { deps.err(NOT_RUNNING(deps.command)); return 1; }
  return work(deps.studio(at), at);
}

/** One tool call on a session of its own, ended afterwards so it does not sit on the client's eight. */
async function once(deps: CliDeps, studio: Studio, proof: string, method: string, params?: Record<string, unknown>) {
  const session = new StudioSession(studio, proof, deps.version);
  try { return await session.rpc(method, params); }
  finally { await session.end(); }
}

/** The open world's name; null when none is open; undefined when it could not be asked. */
async function openWorld(deps: CliDeps, studio: Studio, proof: string): Promise<string | null | undefined> {
  try {
    const answer = await once(deps, studio, proof, "tools/call", { name: "list_worlds", arguments: {} });
    const result = answer.body?.result as { content?: Array<{ text?: unknown }> } | undefined;
    const text = result?.content?.[0]?.text;
    if (typeof text !== "string") return undefined;
    const worlds = (JSON.parse(text) as { worlds?: Array<{ name?: unknown; open?: unknown }> }).worlds;
    if (!Array.isArray(worlds)) return undefined;
    const open = worlds.find(world => world.open === true);
    return typeof open?.name === "string" ? open.name : null;
  } catch { return undefined; }
}

async function status(deps: CliDeps): Promise<number> {
  const at = await deps.discover();
  // The command ships inside the Studio, so the version it was built at is the installed one.
  if (!at) { deps.out(`Arke Studio ${deps.version} · not running`); return 1; }
  const studio = deps.studio(at);
  const lines: string[] = [];
  let world: string | null | undefined;
  for (const kind of await deps.credentials.kinds()) {
    const proof = await deps.credentials.read(kind);
    const hello = proof ? await studio.hello(proof) : null;
    // A credential the Studio no longer takes: revoked there, or past its expiry.
    lines.push(`${AGENT_CLIENT_LABEL[kind]} · ${hello ? `paired · ${until(hello.client.expiresAt)}` : "pairing ended"}`);
    if (hello && proof && world === undefined) world = await openWorld(deps, studio, proof);
  }
  deps.out(running(at.studioVersion, world));
  lines.forEach(deps.out);
  return 0;
}

async function start(deps: CliDeps): Promise<number> {
  let at = await deps.discover();
  if (at) { deps.out(running(at.studioVersion)); return 0; }
  if (!deps.studioExecutable) { deps.err(`This ${deps.command} is not running from an installed Arke Studio. Open Arke Studio yourself.`); return 1; }
  deps.launch(deps.studioExecutable);
  const deadline = deps.now() + START_WAIT_MS;
  while (deps.now() < deadline) {
    await deps.sleep(500);
    at = await deps.discover();
    if (at) { deps.out(running(at.studioVersion)); return 0; }
  }
  deps.err("Arke Studio did not start within 60 seconds.");
  return 1;
}

/**
 * Ask, print the code, and wait for the person. The proof is kept only once the Studio says
 * approved: until then it is a request, and a request written to disk would be a credential the
 * person never agreed to.
 */
async function pair(deps: CliDeps, studio: Studio, kind: AgentClientKind, name: string): Promise<boolean> {
  const asked = await studio.pair({ name, kind, user: deps.user() });
  if ("refused" in asked) {
    deps.err(asked.refused === 429 ? `${AGENT_PENDING_LIMIT} pairing requests are already waiting. Approve or reject one in ${YOUR_AGENTS}.`
      : asked.refused === 400 ? "Arke Studio did not accept that name. Use 60 characters or fewer." : studioRefusal(asked.refused, deps.command, kind));
    return false;
  }
  deps.out(`Pairing code  ${asked.code}`);
  deps.out(`Approve it in ${YOUR_AGENTS}`);
  const deadline = Math.min(asked.expiresAt, deps.now() + AGENT_PAIRING_TTL_MS);
  for (;;) {
    await deps.sleep(1000);
    let state: Awaited<ReturnType<Studio["pairState"]>>;
    try { state = await studio.pairState(asked.proof); }
    catch (error) {
      if (!(error instanceof StudioUnreachableError)) throw error;
      deps.err("Arke Studio closed before the request was approved. Nothing was paired.");
      return false;
    }
    if (state === "approved") break;
    const late = deps.now() >= deadline;
    // The listener has one word for a request that is gone. Gone before its five minutes means somebody rejected it.
    if (state === "expired" && !late) { deps.err("Rejected in Arke Studio. Nothing was paired."); return false; }
    if (late) { deps.err("The code expired. Nothing was paired."); return false; }
  }
  try { await deps.credentials.write(kind, asked.proof); }
  catch (error) {
    deps.err(`Approved, but this PC could not keep the credential. ${error instanceof Error ? error.message : ""}`.trimEnd());
    deps.err(`Revoke ${name} in ${YOUR_AGENTS}, then pair again.`);
    return false;
  }
  const hello = await studio.hello(asked.proof).catch(() => null);
  deps.out(`✓ Approved · ${AGENT_CLIENT_LABEL[kind]}${hello ? ` · ${until(hello.client.expiresAt)}` : ""}`);
  return true;
}

async function unpair(deps: CliDeps, kind: AgentClientKind): Promise<number> {
  const label = AGENT_CLIENT_LABEL[kind];
  deps.out(await deps.credentials.remove(kind) ? `Forgot this PC's credential for ${label}.` : `No credential for ${label} on this PC.`);
  // Forgetting is local. The Studio still holds the pairing until the person revokes it there.
  deps.out(`Revoking is done in ${YOUR_AGENTS}.`);
  return 0;
}

async function connect(deps: CliDeps, id: AgentConnectId): Promise<number> {
  return withStudio(deps, async (studio, at) => {
    const label = AGENT_CLIENT_LABEL[id];
    const proof = await deps.credentials.read(id);
    const hello = proof ? await studio.hello(proof) : null;
    deps.out(running(at.studioVersion, hello && proof ? await openWorld(deps, studio, proof) : undefined));
    if (hello) deps.out(`✓ Paired · ${label} · ${until(hello.client.expiresAt)}`);
    else if (!await pair(deps, studio, id, label)) return 1;

    // A client starts its MCP servers without a shell, and on Windows `arke` is a .cmd, which only a shell can start.
    // The launcher by its full path when there is one (Codex on PR 3398): a client started before
    // the Studio put `arke` on PATH, or one that keeps its own PATH, would not find the bare name.
    const serve = [...(deps.platform === "win32" ? ["cmd", "/c"] : []), deps.launcher ?? deps.command, "mcp", "--client", id];
    if (id === "opencode") {
      deps.out("Add this to opencode.json (for every project: ~/.config/opencode/opencode.json):");
      JSON.stringify({ mcp: { [deps.command]: { type: "local", command: serve, enabled: true } } }, null, 2).split("\n").forEach(deps.out);
      deps.out("Not written. OpenCode's config is yours to edit.");
      return 0;
    }
    const binary = id === "claude-code" ? "claude" : "codex";
    const args = id === "claude-code" ? ["mcp", "add", "--scope", "user", deps.command, "--", ...serve] : ["mcp", "add", deps.command, "--", ...serve];
    const added = await addTo(deps, label, binary, args);
    if (id === "codex") {
      deps.out("Codex asks you Arke's questions only with approval_policy.granular.mcp_elicitations set in its config.");
      deps.out("Not changed. Without it, decide cards in Arke Studio.");
    }
    return added;
  });
}

/** Run the client's own command to add the server, or print the exact line when it cannot be run. */
async function addTo(deps: CliDeps, label: string, binary: string, args: readonly string[]): Promise<number> {
  // As a person would type it: an argument with a space (the launcher's path) in quotes.
  const line = [binary, ...args.map(arg => /\s/.test(arg) ? `"${arg}"` : arg)].join(" ");
  const path = await deps.which(binary);
  if (!path) {
    deps.out(`${label}'s command (${binary}) is not on PATH. Once it is, run:`);
    deps.out(line);
    return 1;
  }
  const ran = await deps.run(path, args);
  // Connecting twice is ordinary (a pairing expires; the config does not), and the client says so in its own words.
  if (ran.code !== 0 && /already exists/i.test(ran.output)) deps.out(`✓ Already in ${label}`);
  else if (ran.code !== 0) {
    const said = ran.output.split(/\r?\n/).map(text => text.trim()).find(Boolean);
    deps.err(`${label} did not add it${said ? `: ${said}` : "."}`);
    deps.err("Run it yourself:");
    deps.err(line);
    return 1;
  } else deps.out(`✓ Added to ${label} · ${line}`);
  deps.out(`Open ${label} and ask: what can you do in Arke?`);
  return 0;
}

/** A terminal is no client kind of its own: it speaks as the one named, or as the first paired here. */
async function paired(deps: CliDeps, client: string | undefined, work: (studio: Studio, proof: string, kind: AgentClientKind) => Promise<number>): Promise<number> {
  return withStudio(deps, async studio => {
    const kind = client === undefined ? (await deps.credentials.kinds())[0] : kindOf(client);
    if (!kind) { deps.err(`No agent is paired on this PC. Run: ${deps.command} connect <client>`); return 1; }
    const proof = await deps.credentials.read(kind);
    if (!proof) { deps.err(NOT_PAIRED(deps.command, kind)); return 1; }
    return work(studio, proof, kind);
  });
}

async function tools(deps: CliDeps, client: string | undefined): Promise<number> {
  return paired(deps, client, async (studio, proof, kind) => {
    const answer = await once(deps, studio, proof, "tools/list");
    if (!answer.body) { deps.err(studioRefusal(answer.status, deps.command, kind)); return 1; }
    const listed = (answer.body.result as { tools?: Array<{ name?: unknown; description?: unknown }> } | undefined)?.tools ?? [];
    const rows = listed.flatMap(tool => typeof tool.name === "string" ? [{ name: tool.name, what: typeof tool.description === "string" ? tool.description : "" }] : []);
    const width = Math.max(0, ...rows.map(row => row.name.length));
    // The first sentence, kept to a line: a description is written for a model and runs to a paragraph.
    for (const row of rows) {
      const sentence = /^.*?(?<!\b(?:e\.g|i\.e))[.!?](?=\s|$)/.exec(row.what)?.[0] ?? row.what;
      deps.out(`${row.name.padEnd(width)}  ${sentence.length > 100 ? `${sentence.slice(0, 99).trimEnd()}…` : sentence}`.trimEnd());
    }
    return 0;
  });
}

/** The pending cards in a `prepare_action` answer that a client could have asked about, and this one did not. */
function preparedToAsk(text: unknown): string[] {
  if (typeof text !== "string") return [];
  try {
    const cards = (JSON.parse(text) as { cards?: unknown }).cards;
    return Array.isArray(cards) ? cards.flatMap((card: { cardId?: unknown; state?: unknown; decidedIn?: unknown }) =>
      typeof card?.cardId === "string" && card.state === "pending" && card.decidedIn !== "arke-only" ? [card.cardId] : []) : [];
  } catch { return []; }
}

async function call(deps: CliDeps, tool: string, json: string | undefined, client: string | undefined): Promise<number> {
  let args: unknown = {};
  // `-` takes them from stdin: PowerShell strips the quotes from JSON handed to a .cmd, which `arke` is.
  const text = json === "-" ? await deps.readInput() : json;
  // What arrived is shown, because what was typed is often not what arrived.
  if (text !== undefined) { try { args = JSON.parse(text); } catch { throw new UsageError(`The arguments are not JSON: ${text.trim().slice(0, 200)}`); } }
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new UsageError("The arguments are a JSON object.");
  return paired(deps, client, async (studio, proof, kind) => {
    /*
     * One session across calls, not one each (Codex on PR 3398). A read's receipt lives in its
     * session, and `prepare_action` accepts only receipts from its own: with a session per call,
     * `arke call get_world_metadata` then `arke call prepare_action` could never work. The session
     * is left open and named for the next call; the Studio ends it after ten idle minutes.
     */
    // Advisory checks earn no action evidence. Use a fresh session to see new
    // grants without replacing the session that owns native action receipts.
    const kept = tool.startsWith("ext_") ? undefined : deps.keptSession;
    const session = new StudioSession(studio, proof, deps.version, await kept?.read(kind, studio.at).catch(() => null) ?? undefined);
    const answer = await session.rpc("tools/call", { name: tool, arguments: args as Record<string, unknown> });
    if (kept) await kept.write(kind, studio.at, await session.id()).catch(() => {});
    else await session.end();
    if (!answer.body) { deps.err(studioRefusal(answer.status, deps.command, kind)); return 1; }
    if (answer.body.error) { deps.err(String(answer.body.error.message)); return 1; }
    const result = answer.body.result as { content?: Array<{ type?: unknown; text?: unknown }>; isError?: unknown } | undefined;
    // The answer as the Studio gave it, and nothing after it: a card comes back pending, to be decided in the Studio.
    for (const block of result?.content ?? []) (result?.isError === true ? deps.err : deps.out)(typeof block.text === "string" ? block.text : `[${String(block.type)}]`);
    /*
     * A terminal asks nobody, so a card it prepares is the Studio's to decide (R-26). The Studio
     * knows that of an Arke-only card as it makes it; for any other, only the client knows it did
     * not ask, and says so here as the bridge does. Without this the card waited on its thread
     * with nothing calling the person over.
     */
    if (tool === "prepare_action" && result?.isError !== true) {
      for (const cardId of preparedToAsk(result?.content?.[0]?.text)) {
        try { await studio.attention(proof, { cardId, reason: "client-cannot-ask" }); } catch { /* The card is on its thread all the same. */ }
      }
    }
    return result?.isError === true ? 1 : 0;
  });
}
