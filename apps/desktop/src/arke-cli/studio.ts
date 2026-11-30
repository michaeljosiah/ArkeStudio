import { readFile } from "node:fs/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import {
  AgentHelloSchema, AgentListenerDiscoverySchema, AgentPairReplySchema, AgentPairStateSchema,
  type AgentClientKind, type AgentHello, type AgentListenerDiscovery, type AgentPairReply, type AgentPairState,
} from "@arke-studio/contracts";
import { agentDiscoveryPath } from "../agent-home.js";

/**
 * The command's side of the agent listener (SPEC-067 R-45): find the running Studio, and speak to
 * its loopback port as a paired client does. Nothing here holds a credential; a caller passes the
 * proof for the one request it authorises.
 *
 * `node:http` and not `fetch`, for two reasons. The listener refuses any request that carries an
 * Origin header, and this is the one client that must never grow one. And a connection is opened
 * per request: the listener closes a client's sockets when it is revoked, and a pooled socket
 * that died that way would fail the next request, which may be a `prepare_action` that cannot
 * safely be sent twice.
 */

/** Whether a pid names a live process. EPERM is a live process this user may not signal. */
export function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/**
 * The running Studio, or null. A file left by a crash names a pid that is gone, and a port that
 * may since have been given to something else, so a file is believed only while its pid is alive.
 */
export async function discoverStudio(home: string, alive: (pid: number) => boolean = pidAlive): Promise<AgentListenerDiscovery | null> {
  let parsed: ReturnType<typeof AgentListenerDiscoverySchema.safeParse>;
  try { parsed = AgentListenerDiscoverySchema.safeParse(JSON.parse(await readFile(agentDiscoveryPath(home), "utf8"))); }
  catch { return null; }
  return parsed.success && alive(parsed.data.pid) ? parsed.data : null;
}

/** The Studio could not be reached at all: closed since the file was read, or silent past the limit. */
export class StudioUnreachableError extends Error {
  constructor(readonly timedOut: boolean) { super(timedOut ? "Arke Studio did not answer." : "Arke Studio is not running."); }
}

export interface StudioRequest { method?: "GET" | "POST" | "DELETE"; body?: unknown; proof?: string; sessionId?: string; timeoutMs?: number }
export interface StudioReply { status: number; headers: IncomingHttpHeaders; json: unknown }
export type StudioSend = (port: number, path: string, request?: StudioRequest) => Promise<StudioReply>;

// wait_for_action holds its answer for two minutes; the limit has to outlast it.
const REQUEST_TIMEOUT_MS = 150_000;
const REPLY_LIMIT = 16 * 1024 * 1024;
// The listener's own limit (coordinator's AGENT_BODY_LIMIT), repeated because the command must not
// bundle the coordinator to learn one number. The listener closes the connection on a larger body
// rather than read it, which from here looks like a Studio that went away; so it is not sent.
const BODY_LIMIT = 64 * 1024;

export const studioRequest: StudioSend = (port, path, { method = "GET", body, proof, sessionId, timeoutMs = REQUEST_TIMEOUT_MS } = {}) =>
  new Promise<StudioReply>((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), "utf8");
    if (payload && payload.length > BODY_LIMIT) { resolve({ status: 413, headers: {}, json: undefined }); return; }
    const req = httpRequest({
      host: "127.0.0.1", port, path, method, agent: false,
      headers: {
        Accept: "application/json",
        // The listener takes a POST only as JSON, body or not: it is what keeps a web page's form out.
        ...(method === "POST" ? { "Content-Type": "application/json", "Content-Length": payload?.length ?? 0 } : {}),
        ...(proof ? { Authorization: `Bearer ${proof}` } : {}),
        ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
      },
    }, res => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > REPLY_LIMIT) { req.destroy(); reject(new StudioUnreachableError(false)); return; }
        chunks.push(chunk);
      });
      res.on("end", () => {
        let json: unknown;
        try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* A refusal has no body. */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
      });
      res.on("error", () => reject(new StudioUnreachableError(false)));
    });
    req.setTimeout(timeoutMs, () => { req.destroy(new StudioUnreachableError(true)); });
    // Never the underlying error's text: it is for a terminal or a model, and says nothing they can act on.
    req.on("error", error => reject(error instanceof StudioUnreachableError ? error : new StudioUnreachableError(false)));
    req.end(payload);
  });

export interface RpcBody { result?: unknown; error?: { code: number; message: string } }
export interface AgentDecideBody {
  cardId: string; decision: "approve" | "deny"; surface: "client-form" | "client-panel" | "client-page"; shownAt: string; answeredAt: string;
  /** The person chose "Approve all like this" (R-25): approve this card, and later ones like it. */
  grant?: true;
}
/** Why a card this client might have decided will be decided in the Studio after all (R-26). */
export interface AgentAttentionBody { cardId: string; reason: "client-cannot-ask" | "not-shown" | "no-answer" }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** One running Studio's listener, by route. A status the caller did not expect is the caller's to word. */
export class Studio {
  constructor(readonly at: AgentListenerDiscovery, private readonly send: StudioSend = studioRequest) {}

  /** A pairing request: the proof to keep if it is approved, and the code to print. 429 while five already wait. */
  async pair(request: { name: string; kind: AgentClientKind; user: string }): Promise<AgentPairReply | { refused: number }> {
    const reply = await this.send(this.at.port, "/v1/pair", { method: "POST", body: request, timeoutMs: 15_000 });
    const parsed = reply.status === 201 ? AgentPairReplySchema.safeParse(reply.json) : null;
    return parsed?.success ? parsed.data : { refused: reply.status };
  }
  async pairState(proof: string): Promise<AgentPairState["state"]> {
    const reply = await this.send(this.at.port, "/v1/pair/status", { method: "POST", body: {}, proof, timeoutMs: 15_000 });
    const parsed = AgentPairStateSchema.safeParse(reply.json);
    // Anything but a clear answer is treated as over: a proof is never kept on a guess.
    return reply.status === 200 && parsed.success ? parsed.data.state : "expired";
  }
  /** Who this proof is to the Studio, or null when it is not a pairing (never was, revoked, or expired). */
  async hello(proof: string): Promise<AgentHello | null> {
    const reply = await this.send(this.at.port, "/v1/hello", { proof, timeoutMs: 15_000 });
    const parsed = reply.status === 200 ? AgentHelloSchema.safeParse(reply.json) : null;
    return parsed?.success ? parsed.data : null;
  }
  async mcp(proof: string, rpc: { id: number; method: string; params?: Record<string, unknown> }, sessionId?: string): Promise<{ status: number; body: RpcBody; sessionId?: string }> {
    const reply = await this.send(this.at.port, "/v1/mcp", { method: "POST", body: { jsonrpc: "2.0", ...rpc }, proof, ...(sessionId ? { sessionId } : {}) });
    const named = reply.headers["mcp-session-id"];
    return { status: reply.status, body: record(reply.json) ? reply.json as RpcBody : {}, ...(typeof named === "string" ? { sessionId: named } : {}) };
  }
  async endSession(proof: string, sessionId: string): Promise<void> {
    await this.send(this.at.port, "/v1/mcp", { method: "DELETE", proof, sessionId, timeoutMs: 3_000 });
  }
  /** R-16: the person's submitted answer. Only the bridge calls this, and only with one. */
  async decide(proof: string, body: AgentDecideBody): Promise<{ status: number; body: Record<string, unknown> }> {
    const reply = await this.send(this.at.port, "/v1/decide", { method: "POST", body, proof });
    return { status: reply.status, body: record(reply.json) ? reply.json : {} };
  }
  /**
   * R-26: a card waits for the person in the Studio, which can then call them over. It decides
   * nothing and its answer is not read: a Studio from before the route says 404, and the card is
   * pending there either way. A short limit, since a tool result is waiting behind it.
   */
  async attention(proof: string, body: AgentAttentionBody): Promise<void> {
    await this.send(this.at.port, "/v1/attention", { method: "POST", body, proof, timeoutMs: 3_000 });
  }
}

/** What a call through a session came to: the listener's JSON-RPC answer, or the status it refused with. */
export type SessionAnswer = { status: 200; body: RpcBody } | { status: number; body?: undefined };

/**
 * One MCP session on the listener, minted lazily and once. The listener ends a session when its
 * world closes, after ten minutes idle, or when the Studio restarts, and answers 404 from then on,
 * which is MCP's word for "initialize again": so a 404 mints a new session and the call is sent
 * once more. Once only, or a listener that never keeps a session would be asked forever.
 */
export class StudioSession {
  private minting: Promise<string | number> | null = null;
  private seq = 0;
  /** `resume`: a session an earlier `arke call` left open, tried first and replaced if the Studio has ended it. */
  constructor(private readonly studio: Studio, private readonly proof: string, private readonly version: string, resume?: string) {
    if (resume) this.minting = Promise.resolve(resume);
  }
  /** The session now in use, to hand to the next call; null when none was made. */
  async id(): Promise<string | null> {
    const session = await this.minting?.catch(() => null);
    return typeof session === "string" ? session : null;
  }

  async rpc(method: string, params?: Record<string, unknown>): Promise<SessionAnswer> {
    for (let attempt = 0; ; attempt++) {
      const minting = this.minting ??= this.mint();
      const session = await minting.catch(error => { if (this.minting === minting) this.minting = null; throw error; });
      if (typeof session === "number") { if (this.minting === minting) this.minting = null; return { status: session }; }
      const reply = await this.studio.mcp(this.proof, { id: ++this.seq, method, ...(params ? { params } : {}) }, session);
      if (reply.status === 404 && attempt === 0) { if (this.minting === minting) this.minting = null; continue; }
      return reply.status === 200 ? { status: 200, body: reply.body } : { status: reply.status };
    }
  }
  /** The session id, or the status the listener refused `initialize` with. */
  private async mint(): Promise<string | number> {
    const reply = await this.studio.mcp(this.proof, { id: ++this.seq, method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "arke", version: this.version } } });
    return reply.status === 200 && reply.sessionId ? reply.sessionId : reply.status === 200 ? 502 : reply.status;
  }
  /** Best effort: a session nobody ends lapses on its own in ten minutes. */
  async end(): Promise<void> {
    const minting = this.minting;
    this.minting = null;
    const session = await minting?.catch(() => null);
    if (typeof session === "string") await this.studio.endSession(this.proof, session).catch(() => {});
  }
}

export const NOT_RUNNING = (command: string): string => `Arke Studio is not running. Open it, or run: ${command} start`;
/** `connect` writes three clients' configs; the others pair by hand. */
export const NOT_PAIRED = (command: string, kind: AgentClientKind): string =>
  `This agent is not paired with Arke Studio. Run: ${command} ${kind === "claude-code" || kind === "codex" || kind === "opencode" ? `connect ${kind}` : `pair --client ${kind}`}`;

/** A refusal in words a person or a model can act on. The listener's refusals carry no body. */
export function studioRefusal(status: number, command: string, kind: AgentClientKind): string {
  if (status === 401) return NOT_PAIRED(command, kind);
  if (status === 503) return "Arke Studio is still starting. Try again in a moment.";
  if (status === 429) return "Arke Studio is busy with this agent's other requests. Try again in a moment.";
  if (status === 413) return "That request is larger than Arke Studio accepts.";
  return `Arke Studio refused the request (${status}).`;
}
