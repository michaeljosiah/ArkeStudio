import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { WorldChatCheckReceipt } from "@arke-studio/contracts";
import { WorldQueryServer } from "../../src/harness/world-query.js";
import { LeaseDeniedError } from "../../src/world-chat/lease.js";
import type { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";

const CLOCK = () => "2026-08-01T12:00:00.000Z";

async function rpc(url: string, method: string, params?: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) }),
  });
  if (res.status === 202) return undefined;
  const json = (await res.json()) as { result?: unknown; error?: { message: string } };
  if (json.error) throw new Error(json.error.message);
  return json.result;
}

describe("the read-only world-query tool (R-11, D2, D3)", () => {
  let store: WorldStore;
  let server: WorldQueryServer;
  let url: string;

  before(async () => {
    store = await WorldStore.open(await makeTempWorld(), { clock: CLOCK });
    server = new WorldQueryServer(() => store);
    url = await server.start();
  });
  after(async () => {
    await server.stop();
    await store.close();
  });

  it("speaks MCP: initialize, tools/list", async () => {
    const init = (await rpc(url, "initialize", { protocolVersion: "2025-03-26" })) as {
      serverInfo: { name: string };
      capabilities: { tools: object };
    };
    assert.equal(init.serverInfo.name, "arke-world");
    const list = (await rpc(url, "tools/list")) as { tools: Array<{ name: string; inputSchema: unknown }> };
    assert.deepEqual(
      list.tools.map((t) => t.name).sort(),
      // get_production joined in round 3 (2026-08-22): a drafting agent could read the world and
      // not the production it was drafting into.
      ["get_entry", "get_production", "get_sheet", "list_entities", "related", "search_canon"],
    );
  });

  it("exposes no write operation and no path parameter anywhere (D2)", async () => {
    const list = (await rpc(url, "tools/list")) as {
      tools: Array<{ name: string; inputSchema: { properties: Record<string, unknown> } }>;
    };
    for (const tool of list.tools) {
      assert.ok(!/write|edit|delete|create|move/.test(tool.name), `${tool.name} is a read`);
      for (const param of Object.keys(tool.inputSchema.properties)) {
        assert.ok(
          !/path|file|dir|folder/i.test(param),
          `${tool.name}.${param} must not express a filesystem location`,
        );
      }
    }
  });

  it("serves ranked canon search with full statement text and the searched count (D3)", async () => {
    const result = (await rpc(url, "tools/call", {
      name: "search_canon",
      arguments: { query: "tide calling" },
    })) as { content: Array<{ text: string }> };
    const parsed = JSON.parse(result.content[0]!.text) as {
      searched: number;
      candidates: Array<{ entryId: string; statement: string }>;
    };
    assert.equal(parsed.searched, 28);
    assert.equal(parsed.candidates[0]!.entryId, "CANON-002");
    assert.ok(parsed.candidates[0]!.statement.includes("stood in"), "full statement text (R-23)");
  });

  it("serves sheets and citations through the index, never the filesystem", async () => {
    const sheet = (await rpc(url, "tools/call", { name: "get_sheet", arguments: { id: "maren-kest" } })) as {
      content: Array<{ text: string }>;
    };
    const parsed = JSON.parse(sheet.content[0]!.text) as { id: string; version: number };
    assert.equal(parsed.id, "maren-kest");
    assert.equal(parsed.version, 5);

    const related = (await rpc(url, "tools/call", { name: "related", arguments: { id: "maren-kest" } })) as {
      content: Array<{ text: string }>;
    };
    const refs = JSON.parse(related.content[0]!.text) as { tiles: number };
    assert.equal(refs.tiles, 3);
  });

  /**
   * SPEC-067 R-59: the ambient surface was a bare `/mcp`, and every other path fell through to it,
   * so any local process that found the port could read the open world. Loopback is an address,
   * not authorization.
   */
  it("refuses the ambient world without its credential", async () => {
    const origin = new URL(url).origin;
    assert.match(new URL(url).pathname, /^\/mcp\/[0-9a-f]{64}$/, "the URL handed to runs carries 32 random bytes");
    const post = (path: string) => fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_sheet", arguments: { id: "maren-kest" } } }),
    });

    const bare = await post("/mcp");
    assert.equal(bare.status, 401);
    assert.equal(await bare.text(), "", "a refusal says nothing about the world");
    for (const path of ["/", "/mcp/", `/mcp/${"0".repeat(64)}`, `/mcp/${new URL(url).pathname.slice(5).toUpperCase()}`, "/other"]) {
      const res = await post(path);
      assert.equal(res.status, 404, `${path} is not the ambient surface`);
      assert.equal(await res.text(), "");
    }
    const malformed = await fetch(`${origin}/mcp`, { method: "POST", body: "not json" });
    assert.equal(malformed.status, 401, "refused before the body is read");
  });

  it("mints a new credential for each start, and the old one stops working", async () => {
    const other = new WorldQueryServer(() => store);
    const first = await other.start();
    assert.notEqual(first, url, "two servers never share a credential");
    await other.stop();
    assert.equal(other.url(), null);
    const second = await other.start();
    try {
      assert.notEqual(new URL(second).pathname, new URL(first).pathname);
      const stale = await fetch(`${new URL(second).origin}${new URL(first).pathname}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      assert.equal(stale.status, 404, "a URL handed out before a restart does not reach the world after it");
      assert.ok(((await rpc(second, "tools/list")) as { tools: unknown[] }).tools.length > 0);
    } finally {
      await other.stop();
    }
  });

  /**
   * The leased answer, pinned block by block: the paired-agent route (SPEC-067) answers through the
   * same helper, so a change here would change what both kinds of caller read and cite.
   */
  it("answers a leased read as result, citation and pixels, and keeps a failed call's receipt", async () => {
    const receipt = { id: "check_01J8F3K2QW9VZX4N7M0RTYB6HC", runId: "run_01J8F3K2QW9VZX4N7M0RTYB6HC", tool: "get-sheet", status: "complete",
      consulted: [{ ref: { kind: "sheet", sheetId: "maren-kest" }, observedVersion: 5, contentHash: "sha256:ab" }], at: CLOCK() } as unknown as WorldChatCheckReceipt;
    const image = { type: "image" as const, mimeType: "image/png" as const, data: "AAAA" };
    const seen: WorldChatCheckReceipt[] = [];
    let fail: Error | null = null;
    const retrieval = { call: async () => { if (fail) throw fail; return { result: { id: "maren-kest" }, receipt, imageContent: [image] }; } } as unknown as WorldChatRetrieval;
    const leased = new WorldQueryServer(() => store);
    const token = "ab".repeat(32);
    leased.attachLease(token, { retrieval, onReceipt: r => seen.push(r) });
    await leased.start();
    try {
      const at = leased.leasedUrl(token)!;
      const ok = (await rpc(at, "tools/call", { name: "get_sheet", arguments: { id: "maren-kest" } })) as { content: unknown[] };
      assert.deepEqual(ok, { content: [
        { type: "text", text: JSON.stringify({ id: "maren-kest" }, null, 2) },
        { type: "text", text: JSON.stringify({ checkReceiptId: receipt.id,
          citable: [{ ref: { kind: "sheet", sheetId: "maren-kest" }, observedVersion: 5, contentHash: "sha256:ab" }] }, null, 2) },
        image,
      ] });
      fail = Object.assign(new Error("broken"), { receipt });
      const failed = (await rpc(at, "tools/call", { name: "get_sheet", arguments: {} })) as { isError?: boolean; content: Array<{ text: string }> };
      assert.deepEqual(failed, { content: [{ type: "text", text: "error: broken" }], isError: true });
      fail = new LeaseDeniedError("world-changed");
      await rpc(at, "tools/call", { name: "get_sheet", arguments: {} });
      assert.equal(seen.length, 2, "the answered and the failed read; a denied lease observed nothing");
    } finally {
      await leased.stop();
    }
  });

  it("returns tool errors as content, not crashes", async () => {
    const result = (await rpc(url, "tools/call", { name: "get_sheet", arguments: { id: "nobody" } })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    assert.equal(result.isError, true);
    assert.match(result.content[0]!.text, /no sheet/);
  });
});
