import type { OutgoingHttpHeaders } from "node:http";
import type { AgentThreadReads } from "../application/agent-reads.js";
import { parseRpc } from "../harness/mcp-rpc.js";
import type { AgentRequest, AgentRoute } from "./listener.js";

/**
 * `/v1/mcp` (SPEC-067): MCP's streamable HTTP, JSON answers only, behind every check the listener
 * makes. No stream is offered — every answer here is one reply to one request — so a GET is
 * refused, as MCP allows. A DELETE ends the session it names.
 *
 * `reads` is asked per request: the coordinator can be replaced under the listener (a runtime
 * restart), and a request answered by the old one would read a world it no longer owns.
 */
export function agentMcpRoute(reads: () => AgentThreadReads | null): AgentRoute {
  return async (request, res) => {
    const send = (status: number, body?: unknown, headers: OutgoingHttpHeaders = {}) => {
      res.writeHead(status, { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }) })
        .end(body === undefined ? undefined : JSON.stringify(body));
    };
    const owner = reads();
    if (!owner) return send(503);
    const header = request.headers["mcp-session-id"];
    const sessionId = typeof header === "string" && header.length > 0 ? header : undefined;
    if (request.method === "DELETE") return send(owner.close(request.client, sessionId) ? 204 : 404);
    if (request.method !== "POST") return send(405, undefined, { Allow: "POST, DELETE" });
    const rpc = parseRpc(request.body.toString("utf8"));
    if (!rpc) return send(400);
    const answer = await owner.rpc(request.client, sessionId, rpc);
    send(answer.status, answer.body, answer.sessionId ? { "Mcp-Session-Id": answer.sessionId } : {});
  };
}

/**
 * `/v1/decide` (SPEC-067 R-16, R-20): the bridge reports an Approve or Deny the person submitted in
 * the client. A route and not an MCP tool, so nothing the model is offered can reach it (R-19).
 * Only a submitted answer ever arrives: a declined or dismissed question is no call at all.
 */
export function agentDecideRoute(reads: () => AgentThreadReads | null): AgentRoute {
  return bridgeRoute(reads, (owner, client, body) => owner.decideCard(client, body));
}

/**
 * `/v1/attention` (SPEC-067 R-26): the bridge reports that a card will be decided in the Studio
 * after all, so the Studio can call the person over. A route for the reason `/v1/decide` is one:
 * a model that could reach it could flash the person's taskbar at will. It decides nothing.
 */
export function agentAttentionRoute(reads: () => AgentThreadReads | null): AgentRoute {
  return bridgeRoute(reads, (owner, client, body) => owner.attention(client, body));
}

/** A POST of JSON from the bridge, answered in JSON by whichever coordinator is running now. */
function bridgeRoute(reads: () => AgentThreadReads | null,
  answer: (owner: AgentThreadReads, client: AgentRequest["client"], body: unknown) => Promise<{ status: number; body: unknown }>): AgentRoute {
  return async (request, res) => {
    const send = (status: number, body: unknown): void => { res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body)); };
    const owner = reads();
    if (!owner) return send(503, {});
    if (request.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return; }
    let body: unknown;
    try { body = JSON.parse(request.body.toString("utf8")); } catch { return send(400, { refused: "invalid" }); }
    const reply = await answer(owner, request.client, body);
    send(reply.status, reply.body);
  };
}
