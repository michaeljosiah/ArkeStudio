import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import type { AgentListenerDiscovery } from "@arke-studio/contracts";

/**
 * The agent listener as the command sees it: the routes, the bearer, the session header and the
 * statuses, with the answers a test chooses. It keeps every request it was sent, so a test can say
 * what did not happen (no `/v1/decide`) as plainly as what did.
 */
export const PROOF = "ab".repeat(32);

export interface Seen { method: string; path: string; headers: IncomingHttpHeaders; body: any }

export const card = (cardId: string, over: Record<string, unknown> = {}) => ({
  cardId, state: "pending", actionKind: "rename-scene",
  question: {
    title: "Rename scene 4", consequence: "\"The Ferry\" becomes \"The Last Ferry\" in episode 2.",
    affectedTargets: [{ kind: "scene", id: "scene-4", label: "Scene 4" }, { kind: "production", id: "saltlight" }],
    permissionReason: "authored-change",
    body: { family: "authored-diff", fields: [{ label: "Title", before: "The Ferry", after: "The Last Ferry" }], conflicts: [], openChoices: [] },
  },
  decidedIn: "client-or-arke", ...over,
});

export async function fakeListener() {
  const seen: Seen[] = [];
  const state = {
    /** The session the listener still knows. Clearing it is a world closing, or ten idle minutes. */
    session: null as string | null,
    minted: 0,
    paired: true,
    tools: [{ name: "search_canon", description: "Search the canon. It changes nothing.", inputSchema: { type: "object" } }] as unknown[],
    /** `tools/call` answers by tool name: a tool result, as the Studio gives one. */
    call: (_name: string, _args: unknown): unknown => ({ content: [{ type: "text", text: "{}" }] }),
    /** `/v1/decide` answers: the card as it then stands, or a refusal. */
    decide: (body: any): { status: number; body: unknown } =>
      ({ status: 200, body: { ...card(body.cardId), state: "applied", decision: { outcome: body.decision === "approve" ? "approved" : "denied", where: body.surface, by: "Claude Code", answeredInMs: 1500 } } }),
    /** `/v1/attention` answers with this status; "drop" closes the connection unanswered, as a Studio that went away does. */
    attention: 200 as number | "drop",
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? JSON.parse(text) : undefined;
      const path = req.url ?? "";
      seen.push({ method: req.method ?? "", path, headers: req.headers, body });
      const send = (status: number, value?: unknown, headers: Record<string, string> = {}) =>
        res.writeHead(status, { ...headers, ...(value === undefined ? {} : { "Content-Type": "application/json" }) }).end(value === undefined ? undefined : JSON.stringify(value));
      if (req.headers.authorization !== `Bearer ${PROOF}` || !state.paired) return send(401);
      if (path === "/v1/hello") return send(200, { studioVersion: "9.9.9", client: { id: "6f1c1c60-6f2f-4a0e-9d0c-0d4f5c1f6a10", name: "Claude Code", kind: "claude-code", expiresAt: null } });
      if (path === "/v1/decide") { const answer = state.decide(body); return send(answer.status, answer.body); }
      if (path === "/v1/attention") { if (state.attention === "drop") { res.destroy(); return; } return send(state.attention, {}); }
      if (path !== "/v1/mcp") return send(404);
      if (req.method === "DELETE") { const known = req.headers["mcp-session-id"] === state.session; state.session = null; return send(known ? 204 : 404); }
      const result = (value: unknown) => send(200, { jsonrpc: "2.0", id: body.id, result: value });
      if (body.method === "initialize") {
        state.session = `session-${++state.minted}`;
        return send(200, { jsonrpc: "2.0", id: body.id, result: { protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "arke-world", version: "1.0.0" } } }, { "Mcp-Session-Id": state.session });
      }
      if (!state.session || req.headers["mcp-session-id"] !== state.session) return send(404);
      if (body.method === "tools/list") return result({ tools: state.tools });
      if (body.method === "tools/call") return result(state.call(body.params.name, body.params.arguments));
      send(200, { jsonrpc: "2.0", id: body.id, error: { code: -32601, message: `method not found: ${body.method}` } });
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const at: AgentListenerDiscovery = { version: 1, port: (server.address() as AddressInfo).port, pid: process.pid, studioVersion: "9.9.9" };
  return {
    at, seen, state,
    to: (path: string, method = "POST") => seen.filter(one => one.path === path && one.method === method),
    rpcs: (method: string) => seen.filter(one => one.path === "/v1/mcp" && one.body?.method === method),
    close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
export type FakeListener = Awaited<ReturnType<typeof fakeListener>>;
