import { createServer, type Server, type ServerResponse } from "node:http";
import { once } from "node:events";
import { resolve } from "node:path";
import { readFile } from "node:fs/promises";
import type { WireModel } from "../../src/model-metadata.js";

/**
 * A scripted OpenCode v2 stand-in serving the measured 2.2.5 surface: Basic-auth
 * challenge on every route, `{ data, location }` envelopes, deep-object location queries,
 * inbox-shaped prompts with durable msg_ ids, session-scoped pending permissions, and an SSE
 * stream with `: heartbeat` comments. Hermetic — the suite runs without a real harness or a
 * model key, and the auth path is exercised rather than assumed (issue 327 §11).
 */

export interface CapturedV2Request {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  authorized: boolean;
}

export const STUB_V2_PASSWORD = "stub-secret";

export class StubOpenCodeV2 {
  private server: Server | null = null;
  port = 0;
  readonly requests: CapturedV2Request[] = [];
  /** Hold the agent pin open, never answering: a stop between the two creation requests (issue 1247). */
  holdAgentPin = false;
  private sseClients = new Set<ServerResponse>();
  private sessionCounter = 0;
  private turnCounter = 0;
  /** Every wire message id ever accepted — ids are durable and globally unique (measured). */
  readonly promptIds = new Map<string, unknown>();
  /** Pending permission asks by session — served by the session-scoped route only. */
  readonly pendingPermissions = new Map<string, Array<{ id: string; action: string; resources: string[]; save?: string[] }>>();
  /** What GET /api/session/:id/message replays, newest first, per session. */
  readonly messagesBySession = new Map<string, unknown[]>();
  /** Synchronous transient generation has no message-history/SSE completion. */
  readonly generations = new Map<string, ServerResponse>();
  /** Extra latency on the first health answer — the server-global warm-up switch. */
  coldHealthMs = 0;
  version = "2.2.5";
  /** Answer the next GET .../message with a 503 — the completion-fetch blip switch. */
  failNextMessageFetch = false;
  /** Error bodies can echo private request text; privacy tests must exercise this path. */
  failNextPrompt: string | null = null;
  /** Read the next prompt and drop the connection unanswered: a service dying before it replies. */
  dropNextPrompt = false;
  nextSessionId: string | null = null;
  failSessionDelete = false;
  retainDeletedMessages = false;
  readonly sessionStates = new Map<string, { id: string; agent?: string; model?: { providerID: string; id: string; variant?: string }; location?: { directory?: string } }>();
  private healthAnswered = false;
  /** The location echoed on session create; null echoes the requested one honestly. */
  echoLocation: string | null = null;
  models: WireModel[] = [];
  /** Per-location catalogue settlement, separate from the global discovery rows (#1696). */
  modelResponse?: (directory: string | undefined) => {
    models?: WireModel[]; status?: number; directory?: string | null; hold?: boolean;
  };
  pluginResponse?: (directory: string | undefined) => { plugins?: unknown[]; directory?: string | null };
  mcpResponse?: (directory: string | undefined) => { rows?: unknown; directory?: string; status?: number; hold?: boolean };
  defaultModel: (WireModel & { id: string; providerID: string }) | null = null;
  /** The integration catalog GET /api/integration serves — raw wire rows, scripted per test. */
  integrations: unknown[] = [];
  /** Live OAuth attempts by id; each status is what the poll route answers next. */
  readonly oauthAttempts = new Map<string, { integrationId: string; status: unknown }>();
  /** What the next connect/oauth answers; tests script it before beginning. */
  nextAttempt: { attemptID: string; url: string; instructions: string; mode: string; time: { created: number; expires: number } } | null = null;
  /** A message makes the next connect/oauth answer 400 with it — the stated-refusal path. */
  failNextOAuthBegin: string | null = null;
  /** Keys stored via connect/key, by integration id. */
  readonly storedKeys = new Map<string, unknown>();
  /** Codes handed back through the complete route, by attempt id. */
  readonly completedCodes = new Map<string, unknown>();
  readonly removedCredentials: string[] = [];

  private authorized(header: string | undefined): boolean {
    const expected = "Basic " + Buffer.from(`opencode:${STUB_V2_PASSWORD}`).toString("base64");
    return header === expected;
  }

  async start(): Promise<void> {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${this.port}`);
      const query: Record<string, string> = {};
      for (const [k, v] of url.searchParams) query[k] = v;
      const authorized = this.authorized(req.headers.authorization);

      let body = "";
      req.on("data", (c: Buffer) => (body += c.toString("utf8")));
      req.on("end", async () => {
        const parsed = body ? (JSON.parse(body) as unknown) : undefined;
        this.requests.push({ method: req.method ?? "", path: url.pathname, query, body: parsed, authorized });

        // The measured posture: no credentials, no route — the event stream included.
        if (!authorized) {
          res.writeHead(401, { "Content-Type": "text/plain" }).end("Unauthorized");
          return;
        }

        const locationDir = query["location[directory]"];
        const envelope = (data: unknown, directory?: string) =>
          JSON.stringify({ data, ...(directory !== undefined ? { location: { directory } } : {}) });

        if (url.pathname === "/api/mcp" && req.method === "GET") {
          const response = this.mcpResponse?.(locationDir) ?? { rows: [] };
          if (!response.hold) res.writeHead(response.status ?? 200, { "Content-Type": "application/json" }).end(envelope(response.rows, response.directory ?? locationDir));
          return;
        }

        if (url.pathname === "/api/info") {
          const respond = () =>
            res
              .writeHead(200, { "Content-Type": "application/json" })
              .end(JSON.stringify({ version: this.version, pid: 4242 }));
          if (!this.healthAnswered && this.coldHealthMs > 0) {
            this.healthAnswered = true;
            setTimeout(respond, this.coldHealthMs);
            return;
          }
          this.healthAnswered = true;
          respond();
          return;
        }

        if (url.pathname === "/api/event") {
          res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
          res.write(`data: ${JSON.stringify({ id: "evt_stub_hello", type: "server.connected", data: {} })}\n\n`);
          res.write(": heartbeat\n\n");
          this.sseClients.add(res);
          res.on("close", () => this.sseClients.delete(res));
          return;
        }

        if (url.pathname === "/api/session" && req.method === "POST") {
          const requested = (parsed as { location?: { directory?: string } } | undefined)?.location?.directory;
          const id = this.nextSessionId ?? `ses_stub_${++this.sessionCounter}`; this.nextSessionId = null;
          const directory = this.echoLocation ?? requested;
          if (!this.sessionStates.has(id)) this.sessionStates.set(id, { id,
            ...(directory ? { location: { directory } } : {}),
            ...((parsed as { model?: object })?.model ? { model: { variant: "default", ...(parsed as { model: { providerID: string; id: string } }).model } } : {}) });
          res.writeHead(200, { "Content-Type": "application/json" }).end(
            envelope({
              id,
              tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
              cost: 0,
              ...(directory !== undefined ? { location: { directory } } : {}),
            }),
          );
          return;
        }

        let m = /^\/api\/session\/([^/]+)\/agent$/.exec(url.pathname);
        if (m && req.method === "POST") {
          if (this.holdAgentPin) return;
          const state = this.sessionStates.get(m[1]!); if (state) state.agent = (parsed as { agent: string }).agent;
          res.writeHead(204).end();
          return;
        }
        m = /^\/api\/session\/([^/]+)$/.exec(url.pathname);
        if (m && req.method === "GET") {
          const state = this.sessionStates.get(m[1]!);
          res.writeHead(state ? 200 : 404, { "Content-Type": "application/json" }).end(envelope(state)); return;
        }
        if (m && req.method === "DELETE") {
          if (this.failSessionDelete) { res.writeHead(503).end(JSON.stringify({ message: "synthetic retirement failure" })); return; }
          this.sessionStates.delete(m[1]!);
          if (!this.retainDeletedMessages) this.messagesBySession.delete(m[1]!);
          res.writeHead(204).end();
          return;
        }
        m = /^\/api\/session\/([^/]+)\/model$/.exec(url.pathname);
        if (m && req.method === "POST") {
          const model = (parsed as { model?: unknown } | undefined)?.model;
          if (typeof model === "string") {
            // Measured: the API wants a ModelRef object; the string form is config grammar.
            res
              .writeHead(400, { "Content-Type": "application/json" })
              .end(JSON.stringify({ _tag: "InvalidRequestError", message: `Expected Model.Ref, got ${JSON.stringify(model)}` }));
            return;
          }
          res.writeHead(204).end();
          return;
        }

        m = /^\/api\/session\/([^/]+)\/prompt$/.exec(url.pathname);
        if (m && req.method === "POST") {
          if (this.failNextPrompt !== null) {
            const message = this.failNextPrompt; this.failNextPrompt = null;
            res.writeHead(503, { "Content-Type": "application/json" }).end(JSON.stringify({ message })); return;
          }
          if (this.dropNextPrompt) {
            this.dropNextPrompt = false;
            res.socket?.destroy(); return;
          }
          const sessionId = m[1]!;
          const prompt = parsed as { id?: string; text?: string } | undefined;
          const id = prompt?.id;
          if (typeof id === "string" && !id.startsWith("msg_")) {
            res
              .writeHead(400, { "Content-Type": "application/json" })
              .end(JSON.stringify({ _tag: "InvalidRequestError", message: `Expected a string starting with "msg_", got ${JSON.stringify(id)}`, kind: "Payload" }));
            return;
          }
          if (typeof id === "string" && this.promptIds.has(id)) {
            res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(this.promptIds.get(id)));
            return;
          }
          const entry = {
            id: id ?? `msg_stub_${Date.now().toString(36)}`,
            sessionID: sessionId,
            type: "user",
            payload: { text: prompt?.text ?? "" },
            delivery: "steer",
          };
          if (typeof id === "string") this.promptIds.set(id, entry);
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(entry));
          return;
        }

        m = /^\/api\/session\/([^/]+)\/generate$/.exec(url.pathname);
        if (req.method === "POST" && m) {
          const id = m[1]!;
          if (!this.sessionStates.has(id)) { res.writeHead(404).end(); return; }
          if (this.generations.has(id)) { res.writeHead(409).end(); return; }
          this.generations.set(id, res);
          res.on("close", () => { if (this.generations.get(id) === res) this.generations.delete(id); });
          return;
        }
        m = /^\/api\/session\/([^/]+)\/interrupt$/.exec(url.pathname);
        if (m && req.method === "POST") {
          res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ interrupted: false }));
          return;
        }

        m = /^\/api\/session\/([^/]+)\/message$/.exec(url.pathname);
        if (m && req.method === "GET") {
          if (!this.sessionStates.has(m[1]!) && !this.retainDeletedMessages) { res.writeHead(404).end(JSON.stringify({ message: "session not found" })); return; }
          if (this.failNextMessageFetch) {
            this.failNextMessageFetch = false;
            res.writeHead(503).end();
            return;
          }
          const rows = this.messagesBySession.get(m[1]!) ?? [];
          res
            .writeHead(200, { "Content-Type": "application/json" })
            .end(JSON.stringify({ data: rows, cursor: { previous: "p", next: "n" } }));
          return;
        }

        m = /^\/api\/session\/([^/]+)\/permission$/.exec(url.pathname);
        if (m && req.method === "GET") {
          const pending = this.pendingPermissions.get(m[1]!) ?? [];
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(pending));
          return;
        }

        m = /^\/api\/session\/([^/]+)\/permission\/([^/]+)\/reply$/.exec(url.pathname);
        if (m && req.method === "POST") {
          const [, sessionId, requestId] = m;
          const reply = (parsed as { decision?: string } | undefined)?.decision ?? "once";
          const remaining = (this.pendingPermissions.get(sessionId!) ?? []).filter((p) => p.id !== requestId);
          this.pendingPermissions.set(sessionId!, remaining);
          res.writeHead(204).end();
          // Confirmation arrives only on the stream, exactly like the real server.
          this.emit({
            id: `evt_stub_${Date.now().toString(36)}`,
            type: "permission.replied",
            data: { sessionID: sessionId, requestID: requestId, reply },
          });
          return;
        }

        // The GLOBAL pending listing answers empty even when a session-scoped ask is pending —
        // the measured beta behavior the resync leg must not trust (issue 327 §6).
        if (url.pathname === "/api/permission/request" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope([], locationDir));
          return;
        }

        if (url.pathname === "/api/plugin" && req.method === "GET") {
          const reply = this.pluginResponse?.(locationDir);
          const path = resolve(locationDir ?? ".", ".arke-private-control/index.js");
          let id = "arke.studio.private-control.v1";
          try { id = /id: "([^"]+)"/.exec(await readFile(path, "utf8"))?.[1] ?? id; } catch { /* Logical-location fixtures use the fixed legacy control. */ }
          const plugins = reply?.plugins ?? [{ id, source: { type: "local", path: resolve(locationDir ?? ".", ".arke-private-control") },
            features: { server: true }, state: { status: "active" } }];
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(plugins, reply?.directory === null ? undefined : reply?.directory ?? locationDir));
          return;
        }
        if (url.pathname === "/api/model" && req.method === "GET") {
          const reply = this.modelResponse?.(locationDir);
          if (reply?.hold) return;
          const directory = reply?.directory === null ? undefined : reply?.directory ?? locationDir;
          res.writeHead(reply?.status ?? 200, { "Content-Type": "application/json" }).end(envelope(reply?.models ?? this.models, directory));
          return;
        }
        if (url.pathname === "/api/model/default" && req.method === "GET") {
          if (this.defaultModel === null) {
            res.writeHead(503).end();
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(this.defaultModel, locationDir));
          return;
        }

        // ---- vendor sign-in (SPEC-030), shapes as measured on the pinned build ----
        if (url.pathname === "/api/integration" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(this.integrations, locationDir));
          return;
        }
        m = /^\/api\/integration\/([^/]+)\/connect\/oauth$/.exec(url.pathname);
        if (m && req.method === "POST") {
          if (this.failNextOAuthBegin !== null) {
            const message = this.failNextOAuthBegin;
            this.failNextOAuthBegin = null;
            res
              .writeHead(400, { "Content-Type": "application/json" })
              .end(JSON.stringify({ _tag: "InvalidRequestError", message }));
            return;
          }
          const attempt = this.nextAttempt ?? {
            attemptID: `con_stub_${++this.turnCounter}`,
            url: "https://vendor.example/authorize",
            instructions: "Complete authorization in your browser.",
            mode: "auto",
            time: { created: Date.now(), expires: Date.now() + 600_000 },
          };
          this.oauthAttempts.set(attempt.attemptID, { integrationId: m[1]!, status: { status: "pending", time: attempt.time } });
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(attempt, locationDir));
          return;
        }
        m = /^\/api\/integration\/([^/]+)\/connect\/oauth\/([^/]+)$/.exec(url.pathname);
        if (m && req.method === "GET") {
          const attempt = this.oauthAttempts.get(m[2]!);
          // Measured: polling a cancelled attempt answers 500, not 404.
          if (!attempt) {
            res.writeHead(500).end();
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" }).end(envelope(attempt.status, locationDir));
          return;
        }
        if (m && req.method === "DELETE") {
          this.oauthAttempts.delete(m[2]!);
          res.writeHead(204).end();
          return;
        }
        m = /^\/api\/integration\/([^/]+)\/connect\/oauth\/([^/]+)\/complete$/.exec(url.pathname);
        if (m && req.method === "POST") {
          this.completedCodes.set(m[2]!, (parsed as { code?: unknown } | undefined)?.code);
          res.writeHead(204).end();
          return;
        }
        m = /^\/api\/integration\/([^/]+)\/connect\/key$/.exec(url.pathname);
        if (m && req.method === "POST") {
          this.storedKeys.set(m[1]!, (parsed as { key?: unknown } | undefined)?.key);
          res.writeHead(204).end();
          return;
        }
        m = /^\/api\/credential\/([^/]+)$/.exec(url.pathname);
        if (m && req.method === "DELETE") {
          this.removedCredentials.push(m[1]!);
          res.writeHead(204).end();
          return;
        }

        res.writeHead(404).end();
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no address");
    this.port = address.port;
    this.server = server;
  }

  baseUrl(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Push one v2 SSE frame to every connected stream consumer. */
  emit(event: unknown): void {
    const line = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of this.sseClients) client.write(line);
  }

  /** An SSE comment heartbeat, exactly as the real server sends every 15s. */
  emitHeartbeat(): void {
    for (const client of this.sseClients) client.write(": heartbeat\n\n");
  }

  get streamCount(): number {
    return this.sseClients.size;
  }

  private eventId(): string {
    return `evt_stub_${++this.turnCounter}_${Date.now().toString(36)}`;
  }

  /**
   * Script a successful turn as measured: step start, text deltas, execution.succeeded — and
   * park the finished assistant message where the completion fetch will find it.
   */
  emitTurn(sessionId: string, text: string): void {
    const messageId = `msg_stub_turn_${++this.turnCounter}`;
    this.messagesBySession.set(sessionId, [
      {
        id: messageId,
        type: "assistant",
        finish: "stop",
        time: { created: 1, completed: 2 },
        content: [{ type: "text", text }],
      },
      { id: "msg_stub_switch", type: "agent-switched", agent: "scene-writer" },
    ]);
    this.emit({ id: this.eventId(), type: "session.execution.started", data: { sessionID: sessionId } });
    const half = Math.ceil(text.length / 2);
    for (const delta of [text.slice(0, half), text.slice(half)].filter((s) => s.length > 0)) {
      this.emit({
        id: this.eventId(),
        type: "session.text.delta",
        data: { sessionID: sessionId, assistantMessageID: messageId, delta },
      });
    }
    this.emit({ id: this.eventId(), type: "session.execution.succeeded", data: { sessionID: sessionId } });
  }

  /** Finish the transient API without creating a transcript row or an SSE notification. */
  finishGeneration(sessionId: string, data: unknown, status = 200): void {
    const response = this.generations.get(sessionId);
    if (!response) throw new Error("No pending synthetic native generation");
    this.generations.delete(sessionId);
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ data }));
  }

  /** Script a held tool call: input streams, the call is recorded unexecuted, the ask fires. */
  emitHeldToolCall(sessionId: string, permissionId: string, command: string): void {
    const callId = `call_stub_${++this.turnCounter}`;
    this.emit({
      id: this.eventId(),
      type: "session.tool.input.started",
      data: { sessionID: sessionId, id: callId, name: "shell" },
    });
    this.emit({
      id: this.eventId(),
      type: "session.tool.called",
      data: { sessionID: sessionId, id: callId, input: { command }, executed: false },
    });
    this.pendingPermissions.set(sessionId, [
      ...(this.pendingPermissions.get(sessionId) ?? []),
      { id: permissionId, action: "shell", resources: [command], save: ["echo *"] },
    ]);
    this.emit({
      id: this.eventId(),
      type: "permission.asked",
      data: { id: permissionId, sessionID: sessionId, action: "shell", resources: [command], save: ["echo *"] },
    });
  }

  lastRequest(pathPattern: RegExp): CapturedV2Request | undefined {
    return [...this.requests].reverse().find((r) => pathPattern.test(r.path));
  }

  disconnectEvents(): void {
    for (const client of this.sseClients) client.end();
    this.sseClients.clear();
  }

  async stop(): Promise<void> {
    this.disconnectEvents();
    for (const response of this.generations.values()) response.destroy();
    this.generations.clear();
    const server = this.server;
    this.server = null;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
