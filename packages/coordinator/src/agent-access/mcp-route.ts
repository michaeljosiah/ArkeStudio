import type { OutgoingHttpHeaders } from "node:http";
import type { AgentThreadReads } from "../application/agent-reads.js";
import { parseRpc } from "../harness/mcp-rpc.js";
import type { AgentRoute } from "./listener.js";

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
