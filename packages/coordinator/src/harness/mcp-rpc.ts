import type { WorldChatCheckReceipt } from "@arke-studio/contracts";
import { LeaseDeniedError } from "../world-chat/lease.js";
import type { RetrievalOutcome, WorldChatRetrieval } from "../world-chat/retrieval.js";

/**
 * The MCP answers both read surfaces give (SPEC-005 §2.5.1, SPEC-067): a run's leased URL on the
 * world-query server, and a paired agent's `/v1/mcp` on the agent listener. One module, so a
 * read looks the same to whichever caller made it. The servers differ in everything around it —
 * who may ask, which tools are offered, where the receipt goes — and none of that lives here.
 */

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface ToolResult { content: Array<Record<string, unknown>>; isError?: boolean }

/** A body that is one JSON-RPC request, or null. A batch is not one: neither surface takes them. */
export function parseRpc(body: string): JsonRpcRequest | null {
  let value: unknown;
  try { value = JSON.parse(body); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const rpc = value as Partial<JsonRpcRequest>;
  return typeof rpc.method === "string" ? rpc as JsonRpcRequest : null;
}

export const rpcResult = (rpc: Pick<JsonRpcRequest, "id">, result: unknown) =>
  ({ jsonrpc: "2.0" as const, id: rpc.id ?? null, result });
export const rpcError = (rpc: Pick<JsonRpcRequest, "id">, code: number, message: string) =>
  ({ jsonrpc: "2.0" as const, id: rpc.id ?? null, error: { code, message } });

/** What `initialize` answers: the protocol the caller asked for, and tools as the one capability. */
export function initializeResult(rpc: JsonRpcRequest): Record<string, unknown> {
  return {
    protocolVersion: (rpc.params?.["protocolVersion"] as string) ?? "2025-03-26",
    capabilities: { tools: {} },
    serverInfo: { name: "arke-world", version: "1.0.0" },
  };
}

/**
 * What a leased read leaves behind that a proposition may cite (#70 §5.8, §8.3.1).
 *
 * Sent as a second content block beside the result, rather than merged into it: the result is
 * the entity as the model asked for it, and every caller — including the ambient surface and
 * its tests — reads it from the first block.
 *
 * It exists because world evidence requires an `observedVersion` and a `contentHash`, and
 * `checkReceiptIds` requires a `check_...` id, none of which appear in the entity itself. The
 * receipt has always carried all three, and used to go only to the coordinator: the model was
 * asked to cite values it was never shown, so every world citation was either omitted or
 * invented, and an invented one fails verification and takes the whole turn with it.
 */
export function citation(receipt: WorldChatCheckReceipt): Record<string, unknown> {
  return {
    checkReceiptId: receipt.id,
    // Exactly the fields world evidence is made of, for anything this call actually read.
    citable: receipt.consulted.map((c) => ({
      ref: c.ref,
      observedVersion: c.observedVersion,
      contentHash: c.contentHash,
    })),
    ...(receipt.target !== undefined
      ? {
          targetRead: {
            target: receipt.target,
            observedRevisionOrDigest: receipt.observedRevisionOrDigest,
            complete: receipt.complete,
            nextCursor: receipt.nextCursor,
          },
        }
      : {}),
  };
}

/** A leased read as MCP content: the result, its citation, then any pixels it carried. */
export function leasedToolContent({ result, receipt, imageContent }: RetrievalOutcome): ToolResult {
  return {
    content: [
      { type: "text", text: JSON.stringify(result, null, 2) },
      { type: "text", text: JSON.stringify(citation(receipt), null, 2) },
      ...(imageContent ?? []),
    ],
  };
}

/** A failed call is a tool result the model reads, not a protocol error that ends its session. */
export function toolErrorContent(err: unknown): ToolResult {
  return { content: [{ type: "text", text: `error: ${err instanceof Error ? err.message : String(err)}` }], isError: true };
}

/**
 * One leased `tools/call`, answered. Every receipt is handed on, including a failed call's (§9.3);
 * a denied lease is not, because it means this caller may not read the world at all, so nothing
 * was observed. The caller learns of the denial through `onDenied`, since what it means — a run
 * that is over, or a session that has to start again — is the caller's to decide.
 */
export async function leasedToolCall(retrieval: Pick<WorldChatRetrieval, "call">, token: string, name: string,
  args: Record<string, unknown>, onReceipt: (receipt: WorldChatCheckReceipt) => void,
  onDenied?: (error: LeaseDeniedError) => void): Promise<ToolResult> {
  try {
    const outcome = await retrieval.call(token, name, args);
    onReceipt(outcome.receipt);
    return leasedToolContent(outcome);
  } catch (err) {
    if (err instanceof LeaseDeniedError) onDenied?.(err);
    else {
      const receipt = (err as { receipt?: WorldChatCheckReceipt }).receipt;
      if (receipt) onReceipt(receipt);
    }
    return toolErrorContent(err);
  }
}
