import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type Server, type ServerResponse } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { AgentPairRequestSchema, type AgentClientInfo, type AgentHello } from "@arke-studio/contracts";
import type { AgentClients } from "./clients.js";

/**
 * The agent listener (SPEC-067 R-1 – R-6, R-45, R-60): plain HTTP on loopback, a bearer proof per
 * client, and nothing a browser could use. Every refusal below happens before a body is read, so
 * a request that should not be here costs this process its headers and nothing more.
 *
 * - An Origin header is refused outright. On this machine the only thing that sends one to a
 *   loopback port is a web page, and a page has no business here, however it found the port.
 * - A POST must say application/json. A form post or a `text/plain` fetch is a "simple" request
 *   a page can send without a preflight; demanding JSON makes every such request one that would
 *   need a preflight, which nothing here answers.
 * - Bodies stop at 64 KiB, and each client has at most eight requests in flight: one runaway
 *   agent cannot take the listener away from the others. Pairing needs no proof, so its bound
 *   is the registry's: five waiting requests at most.
 *
 * Revocation lands on open connections, not only on the next request (R-6). Each socket remembers
 * the clients that authenticated on it, and a revoked or expired client's sockets are destroyed —
 * at once when the registry says so, and by a one-second sweep for expiry, which nobody announces.
 */
export const AGENT_BODY_LIMIT = 64 * 1024;
export const AGENT_CONCURRENCY_LIMIT = 8;

/** `headers` are the request's own, for a route that keys on one (MCP's `Mcp-Session-Id`). */
export interface AgentRequest { method: string; path: string; headers: IncomingHttpHeaders; body: Buffer; client: AgentClientInfo }
/** A route a later slice serves to paired clients (the MCP endpoint), behind every check here. */
export type AgentRoute = (request: AgentRequest, res: ServerResponse) => void | Promise<void>;
export interface AgentListenerOptions { studioVersion: string; routes?: Readonly<Record<string, AgentRoute>> }

const BEARER = /^Bearer ([a-f0-9]{64})$/;
const loopback = (address: string | undefined) => !!address && (address === "::1" || /^(::ffff:)?127\./.test(address));
const json = (type: string | undefined) => (type ?? "").split(";")[0]!.trim().toLowerCase() === "application/json";
// Unauthenticated work has no client to count against; the pairing routes share one small bound.
const PAIRING_KEY = "\0pairing";

export class AgentListener {
  private server: Server | null = null;
  private sweep: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly sockets = new Map<Socket, Set<string>>();
  private readonly inflight = new Map<string, number>();
  constructor(private readonly clients: AgentClients, private readonly options: AgentListenerOptions) {}

  async start(port = 0): Promise<number> {
    if (this.server) return (this.server.address() as AddressInfo).port;
    const server = createServer((req, res) => this.handle(req, res));
    server.on("connection", socket => {
      this.sockets.set(socket, new Set());
      socket.once("close", () => { this.sockets.delete(socket); });
    });
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("The agent listener did not start.");
    this.server = server;
    server.unref();
    this.unsubscribe = this.clients.onChange(({ revoked }) => { for (const id of revoked) this.revoked(id); });
    this.sweep = setInterval(() => this.recheck(), 1000);
    this.sweep.unref();
    return address.port;
  }
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (this.sweep) clearInterval(this.sweep);
    this.sweep = null;
    this.unsubscribe?.(); this.unsubscribe = null;
    if (!server) return;
    const closed = new Promise<void>(resolve => server.close(() => resolve()));
    for (const socket of this.sockets.keys()) socket.destroy();
    await closed;
  }
  /** Drop every open connection a revoked client authenticated on. */
  revoked(id: string): void {
    for (const [socket, ids] of this.sockets) if (ids.has(id)) socket.destroy();
  }
  /** Drop connections whose client is no longer paired: revoked elsewhere, or past its expiry. */
  recheck(): void {
    for (const [socket, ids] of this.sockets) if ([...ids].some(id => !this.clients.paired(id))) socket.destroy();
  }
  /** Clients holding an open connection now: connected rather than only paired (turn 289). */
  connected(): string[] {
    const ids = new Set<string>();
    for (const [socket, owners] of this.sockets) if (!socket.destroyed) for (const id of owners) if (this.clients.paired(id)) ids.add(id);
    return [...ids];
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!loopback(req.socket.remoteAddress) || req.headers.origin !== undefined) return this.refuse(res, 403);
    const method = req.method ?? "GET";
    const path = (req.url ?? "/").split("?")[0]!;
    const routes = this.options.routes ?? {};
    const fixed = path === "/v1/pair" || path === "/v1/pair/status" ? "POST" : path === "/v1/hello" ? "GET" : null;
    const route = fixed === null && Object.hasOwn(routes, path) ? routes[path]! : null;
    if (fixed === null && !route) return this.refuse(res, 404);
    if (fixed !== null && method !== fixed) return this.refuse(res, 405, { Allow: fixed });
    if (method === "POST" && !json(req.headers["content-type"])) return this.refuse(res, 415);
    if (Number(req.headers["content-length"] ?? 0) > AGENT_BODY_LIMIT) return this.refuse(res, 413);
    const proof = BEARER.exec(req.headers.authorization ?? "")?.[1];
    if (path === "/v1/pair") return this.bounded(PAIRING_KEY, req, res, body => this.pair(body, res));
    if (path === "/v1/pair/status") {
      if (!proof) return this.refuse(res, 401);
      return this.bounded(PAIRING_KEY, req, res, () => this.reply(res, 200, { state: this.clients.poll(proof) }));
    }
    const client = this.clients.authenticate(proof);
    if (!client) return this.refuse(res, 401);
    this.sockets.get(req.socket)?.add(client.id);
    if (!route) {
      const hello: AgentHello = { studioVersion: this.options.studioVersion,
        client: { id: client.id, name: client.name, kind: client.kind, expiresAt: client.expiresAt } };
      return this.bounded(client.id, req, res, () => this.reply(res, 200, hello));
    }
    this.bounded(client.id, req, res, body => route({ method, path, headers: req.headers, body, client }, res));
  }
  /** At most eight in flight per key, counted until the response closes; the body is read under the same count. */
  private bounded(key: string, req: IncomingMessage, res: ServerResponse, work: (body: Buffer) => void | Promise<void>): void {
    const count = this.inflight.get(key) ?? 0;
    if (count >= AGENT_CONCURRENCY_LIMIT) return this.refuse(res, 429);
    this.inflight.set(key, count + 1);
    res.once("close", () => {
      const left = (this.inflight.get(key) ?? 1) - 1;
      if (left > 0) this.inflight.set(key, left); else this.inflight.delete(key);
    });
    const chunks: Buffer[] = [];
    let size = 0, over = false;
    req.on("data", (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      // A chunked body declares no length, so the limit is also kept while it arrives.
      if (size > AGENT_BODY_LIMIT) { over = true; chunks.length = 0; this.refuse(res, 413); return; }
      chunks.push(chunk);
    });
    req.once("end", () => {
      if (over) return;
      Promise.resolve().then(() => work(Buffer.concat(chunks))).catch(() => {
        if (!res.headersSent) this.refuse(res, 500); else res.destroy();
      });
    });
  }
  private pair(body: Buffer, res: ServerResponse): void {
    let parsed: ReturnType<typeof AgentPairRequestSchema.safeParse>;
    try { parsed = AgentPairRequestSchema.safeParse(JSON.parse(body.toString("utf8"))); }
    catch { return this.refuse(res, 400); }
    if (!parsed.success) return this.refuse(res, 400);
    const reply = this.clients.request(parsed.data);
    if (!reply) return this.refuse(res, 429);
    this.reply(res, 201, reply);
  }
  private reply(res: ServerResponse, status: number, value: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  }
  /** Refusals carry no body, and close the connection rather than drain a body nobody asked for. */
  private refuse(res: ServerResponse, status: number, headers: OutgoingHttpHeaders = {}): void {
    if (res.headersSent) { res.destroy(); return; }
    res.writeHead(status, { ...headers, Connection: "close" }).end();
  }
}
