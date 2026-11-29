import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import type { WorldChatCheckReceipt } from "@arke-studio/contracts";
import { refsForCanon, refsForSheet, searchCanon } from "../index-db/queries.js";
import { LeaseDeniedError } from "../world-chat/lease.js";
import { productionRecord } from "../world-chat/production-record.js";
import type { WorldChatRetrieval } from "../world-chat/retrieval.js";
import type { WorldStore } from "../world/store.js";
import { TARGET_READ_TOOLS } from "../world-chat/target-tool-catalog.js";
import { AGENT_MEDIA_TOOL_CATALOG } from "../world-chat/media-tool-catalog.js";

/**
 * The read-only world-query tool, served over MCP streamable HTTP (SPEC-005 §2.5.1, D2, D3).
 *
 * The agent's working directory is its proposal; everything else it may READ, it asks for
 * here — ranked retrieval backed by the SPEC-003 index, the same search the canon Q&A path
 * uses. There is no write operation and no path parameter anywhere in the surface, so the
 * tool cannot be steered at the filesystem.
 *
 * Two surfaces are served from one port (#70 §9.1):
 *
 * - `/mcp` resolves against whichever world is open. That is right for the authoring agents,
 *   which run inside the world the user is looking at and have no life beyond it.
 * - `/mcp/<lease>` resolves against the world the lease was minted for, and refuses if that is
 *   no longer the open one. World Chat runs outlive a moment of UI state, so "whichever world
 *   is open" is not a safe question for them to be answered from.
 *
 * A path under `/mcp/` that is not a well-formed lease is rejected rather than falling back to
 * the ambient surface, because falling back is precisely the bypass the lease exists to prevent.
 *
 * The ambient surface carries a credential too (SPEC-067 R-59, amending SPEC-005 R-11). It was
 * served at a bare `/mcp`, so any local process that found the port could read whichever world
 * was open; loopback is an address, not authorization. It now lives at `/mcp/<capability>`, 32
 * random bytes minted each time the server starts, and the URL `start()` returns is the only
 * place that capability appears. A bare `/mcp` answers 401.
 */

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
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
function citation(receipt: WorldChatCheckReceipt): Record<string, unknown> {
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

const TOOLS = [
  {
    name: "search_canon",
    description:
      "Lexically search the world's canon entries. Returns ranked candidates with FULL statement text so answers can quote verifiable spans, plus how many entries were searched. Below-floor results mean canon does not answer the query.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search terms" },
        limit: { type: "number", description: "Maximum candidates (default 8)" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_entry",
    description: "Fetch one canon entry by id (e.g. CANON-002): title, status, lineage, full statement.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Canon id, CANON-nnn" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_sheet",
    description: "Fetch one sheet by slug (character, location or faction): frontmatter and prose sections at the current version.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Sheet slug, e.g. maren-kest" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_entities",
    description:
      "List world entities of a kind (character | location | faction | canon | production), with status and version. A sheet carrying a `production` field is that production's guest — do not cite it from other work.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", description: "Entity kind" },
        status: { type: "string", description: "Optional status filter" },
      },
      required: ["kind"],
      additionalProperties: false,
    },
  },
  {
    name: "related",
    description: "What cites and is cited by an entity id — citations with the versions they were made at.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Sheet slug or canon id" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_production",
    description:
      "Fetch one production's records whole: story, season (question, ending, direction, defaults, arcs), episodes with their promises and scene memberships, the scene index, the cast its shots cite with each one's costume looks (the ids a shot's looks name), and the places its scenes are set in with each one's views (the ids a shot's view names). Read this before deciding anything a season or episode thread should honour — the briefing carries the shape, this carries the decisions.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Production id, e.g. saltlight" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
] as const;

/** The World Chat surface (#70 §9.2): ambient reads plus leased complete-target tools. */
const WORLD_CHAT_TOOLS = [
  ...TOOLS,
  ...TARGET_READ_TOOLS,
  {
    name: "search_sheets",
    description:
      "Lexically search accepted character, location and faction sheets by name, role or region, and authored prose. Use this to find out whether an entity already exists before proposing a new one. Inside a production it also searches that production's own sheets; another production's are left out, as are retired sheets. A slug you already know is read with get_sheet.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search terms" },
        kind: { type: "string", description: "Optional: character | location | faction" },
        limit: { type: "number", description: "Maximum candidates (default 8, maximum 20)" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "fetch_url",
    description:
      "Read a web page the person has named, and keep it as an attachment on this conversation so anything quoted from it stays checkable. Only http and https, only pages, and only when research is switched on — it answers refused otherwise. Use get_attachment_text on the id it returns to read further.",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", description: "The address to read" } },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "view_image",
    description: "Inspect actual pixels of a selected attachment, artifact, reference/candidate file, immutable Bench take, or production take. For a reference, list_references with a sheetId returns a copyable viewImage for each of that kit's pictures. For production-take, use productionId, takeId and frame (poster or start-frame); list_takes returns copyable imageSources. A segment poster comes from its own in-point; start-frame is the take's frozen seed, never today's selection. Returns a metadata-free PNG at most 1568 pixels, with byte digests. Video returns a poster only, never motion or audio. Refuses unsupported adapters/models or cloud privacy settings; never guess when refused.",
    inputSchema: { type: "object", properties: {
      kind: { type: "string", enum: ["attachment", "artifact", "reference", "bench-take", "production-take"] },
      id: { type: "string" }, file: { type: "string" }, sessionId: { type: "string" }, takeId: { type: "string" },
      productionId: { type: "string" }, frame: { type: "string", enum: ["poster", "start-frame"] },
    }, required: ["kind"], additionalProperties: false },
  },
  ...AGENT_MEDIA_TOOL_CATALOG,
  {
    name: "describe_action",
    description:
      "The fields and one valid example of an action you may prepare, by its kind. Use it when this turn's list of actions names a kind without its fields. It reads nothing in the world.",
    inputSchema: {
      type: "object",
      properties: { kind: { type: "string", description: "The action kind, exactly as listed" } },
      required: ["kind"],
      additionalProperties: false,
    },
  },
  {
    name: "read_skill",
    description:
      "Read one of your craft skills by id: how a director does one task, such as keeping a scene continuous across its cuts. This thread's brief lists the ids and when to read each. It reads nothing in the world.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "The skill's id, exactly as listed" } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_attachment_text",
    description:
      "Read a bounded range of text from a document attached to this conversation. Only attachments explicitly linked to this turn are readable, and only if they are text. Images, audio and video cannot be read.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Conversation attachment id" },
        offset: { type: "number", description: "Character offset to start from (default 0)" },
        limit: { type: "number", description: "Maximum characters to return" },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
] as const;

/**
 * A leased tool set (issue 1823): a run that edits something the coordinator owns — the Stage's
 * draft — rather than reading the world. Its token lists its own tools and answers its own calls;
 * nothing else is reachable through it.
 */
export interface LeasedTools {
  tools: ReadonlyArray<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
  call(name: string, args: Record<string, unknown>): Promise<{ content: Array<Record<string, unknown>>; isError?: boolean }>;
}

export interface LeasedSurface {
  retrieval: WorldChatRetrieval;
  /** Every call's receipt, including the ones that failed or could not run (§9.3). */
  onReceipt: (receipt: WorldChatCheckReceipt) => void;
  /** The catalogue actually served, never tool arguments or the lease capability. */
  onToolsListed?: (names: readonly string[]) => void;
}

/** A minted lease token: 32 random bytes as hex. */
const LEASE_PATH = /^\/mcp\/([0-9a-f]{64})$/;

/** Compared in constant time, so a caller cannot learn the capability a byte at a time. */
function sameCapability(candidate: string, capability: string): boolean {
  const a = Buffer.from(candidate, "utf8"), b = Buffer.from(capability, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export class WorldQueryServer {
  private server: Server | null = null;
  private port = 0;
  /** The ambient surface's credential for this start; empty while stopped (R-59). */
  private ambientCapability = "";

  /**
   * Which run's reads each live lease belongs to (#70 §8.2).
   *
   * The surface was a constructor argument and nothing ever passed one, so `this.leased` was
   * always undefined and every `/mcp/<token>` request answered 404 — World Chat's retrieval was
   * built, configured, pointed at from every session, and unreachable. It is registered per token
   * instead of once for the server because a lease belongs to one run of one conversation, and
   * each conversation's runner holds its own registry: a single surface would answer with the
   * wrong conversation's leases the moment two were open.
   */
  private readonly leasedByToken = new Map<string, LeasedSurface>();
  private readonly toolsByToken = new Map<string, LeasedTools>();

  constructor(
    private readonly getStore: () => WorldStore | null,
    private readonly leased?: LeasedSurface,
  ) {}

  /** Serve this run's leased reads until it releases (§8.2). */
  attachLease(token: string, surface: LeasedSurface): void {
    this.leasedByToken.set(token, surface);
  }

  /** The run is over; its token stops resolving here as well as in the registry that minted it. */
  detachLease(token: string): void {
    this.leasedByToken.delete(token);
  }

  /** Serve a run's own tool set under its token until it detaches (issue 1823). */
  attachTools(token: string, tools: LeasedTools): void {
    this.toolsByToken.set(token, tools);
  }

  detachTools(token: string): void {
    this.toolsByToken.delete(token);
  }

  /** The ambient surface, credential included. Hand it only to a run that may read the open world. */
  url(): string | null {
    return this.server ? `http://127.0.0.1:${this.port}/mcp/${this.ambientCapability}` : null;
  }

  /** The URL a leased run's session configuration points at (§8.2). */
  leasedUrl(token: string): string | null {
    return this.server ? `http://127.0.0.1:${this.port}/mcp/${token}` : null;
  }

  async start(): Promise<string> {
    if (this.server) return this.url()!;
    this.ambientCapability = randomBytes(32).toString("hex");
    const server = createServer((req, res) => {
      if (req.method !== "POST") {
        res.writeHead(405).end();
        return;
      }
      // Refused before the body is read. Every path that is not `/mcp/<capability>` used to fall
      // through to the ambient surface, `/` included.
      const path = (req.url ?? "/mcp").split("?")[0] ?? "/mcp";
      if (path === "/mcp") {
        res.writeHead(401).end();
        return;
      }
      if (!path.startsWith("/mcp/")) {
        res.writeHead(404).end();
        return;
      }
      let body = "";
      req.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
        if (body.length > 1_000_000) req.destroy();
      });
      req.on("end", () => {
        let rpc: JsonRpcRequest;
        try {
          rpc = JSON.parse(body) as JsonRpcRequest;
        } catch {
          res.writeHead(400).end();
          return;
        }

        let token: string | null = null;
        let surface: LeasedSurface | undefined;
        let tools: LeasedTools | undefined;
        const match = LEASE_PATH.exec(path);
        if (match && sameCapability(match[1]!, this.ambientCapability)) {
          // The ambient surface: whichever world is open, with the original tool set.
        } else {
          tools = match ? this.toolsByToken.get(match[1]!) : undefined;
          // The run's own surface first; the constructor's is the fallback tests are built on.
          surface = match && tools === undefined ? (this.leasedByToken.get(match[1]!) ?? this.leased) : undefined;
          if (!match || (!surface && !tools)) {
            res.writeHead(404).end();
            return;
          }
          token = match[1]!;
        }
        const reply = (result: unknown) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id ?? null, result }));
        };
        const replyError = (code: number, message: string) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id ?? null, error: { code, message } }));
        };

        switch (rpc.method) {
          case "initialize":
            reply({
              protocolVersion: (rpc.params?.["protocolVersion"] as string) ?? "2025-03-26",
              capabilities: { tools: {} },
              serverInfo: { name: "arke-world", version: "1.0.0" },
            });
            return;
          case "notifications/initialized":
          case "initialized":
            res.writeHead(202).end();
            return;
          case "ping":
            reply({});
            return;
          case "tools/list": {
            const offered = tools?.tools ?? (token === null ? TOOLS : WORLD_CHAT_TOOLS);
            reply({ tools: offered });
            try { surface?.onToolsListed?.(offered.map(tool => tool.name)); } catch { /* Diagnostics cannot break retrieval. */ }
            return;
          }
          case "tools/call": {
            const name = rpc.params?.["name"] as string;
            const args = (rpc.params?.["arguments"] as Record<string, unknown>) ?? {};
            const asError = (err: unknown) =>
              reply({
                content: [{ type: "text", text: `error: ${err instanceof Error ? err.message : String(err)}` }],
                isError: true,
              });

            if (tools !== undefined) {
              void tools.call(name, args).then(reply, asError);
              return;
            }

            if (token !== null) {
              const leased = surface!;
              void leased.retrieval
                .call(token, name, args)
                .then(({ result, receipt, imageContent }) => {
                  leased.onReceipt(receipt);
                  reply({
                    content: [
                      { type: "text", text: JSON.stringify(result, null, 2) },
                      { type: "text", text: JSON.stringify(citation(receipt), null, 2) },
                      ...(imageContent ?? []),
                    ],
                  });
                })
                .catch((err: unknown) => {
                  // A denied lease is not a tool failure to be recorded against the run; it means
                  // this caller may not read the world at all, so nothing was observed.
                  if (!(err instanceof LeaseDeniedError)) {
                    const receipt = (err as { receipt?: WorldChatCheckReceipt }).receipt;
                    if (receipt) leased.onReceipt(receipt);
                  }
                  asError(err);
                });
              return;
            }

            try {
              const result = this.call(name, args);
              reply({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
            } catch (err) {
              asError(err);
            }
            return;
          }
          default:
            replyError(-32601, `method not found: ${rpc.method}`);
        }
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no bound address");
    this.server = server;
    this.port = address.port;
    server.unref();
    return this.url()!;
  }

  /** Every operation is a read; nothing here can express a filesystem location (D2). */
  private call(name: string, args: Record<string, unknown>): unknown {
    const store = this.getStore();
    if (!store) throw new Error("no world is open");
    const bundle = store.getBundle();
    const index = store.getIndex();

    switch (name) {
      case "search_canon": {
        if (!index) throw new Error("the index is unavailable");
        const query = String(args["query"] ?? "");
        const limit = typeof args["limit"] === "number" ? args["limit"] : 8;
        return searchCanon(index.db, query, { limit });
      }
      case "get_entry": {
        const id = String(args["id"] ?? "");
        const entry = bundle.canon.find((c) => c.id === id);
        if (!entry) throw new Error(`no canon entry ${id}`);
        return entry;
      }
      case "get_sheet": {
        const id = String(args["id"] ?? "");
        const sheet = bundle.sheets.find((s) => s.id === id);
        if (!sheet) throw new Error(`no sheet ${id}`);
        return sheet;
      }
      case "list_entities": {
        const kind = String(args["kind"] ?? "");
        const status = args["status"] !== undefined ? String(args["status"]) : undefined;
        if (kind === "canon") {
          return bundle.canon
            .filter((c) => status === undefined || c.status === status)
            .map((c) => ({ id: c.id, title: c.title, type: c.type, status: c.status }));
        }
        if (kind === "production") {
          return bundle.productions.map((p) => ({ id: p.meta.id, title: p.meta.title, format: p.meta.format }));
        }
        // Ownership travels with the row (SPEC-020 R-7). This server is world-wide and has no
        // per-run production, so it cannot filter to the caller's production; what it can do is
        // stop presenting another production's one-off as though the world held it. `production`
        // present means a guest, and the drafting guidance treats it as out of reach unless the
        // run belongs to it. Filtering properly needs a per-run scope the harness does not yet
        // carry, and dispatch names a cross-production citation either way (R-6).
        return bundle.sheets
          .filter((s) => s.type === kind)
          .filter((s) => status === undefined || s.status === status)
          .map((s) => ({
            id: s.id,
            name: s.name,
            status: s.status,
            version: s.version,
            ...(s.production !== undefined ? { production: s.production } : {}),
          }));
      }
      case "related": {
        if (!index) throw new Error("the index is unavailable");
        const id = String(args["id"] ?? "");
        return id.startsWith("CANON-") ? refsForCanon(index.db, id) : refsForSheet(index.db, id);
      }
      case "get_production": {
        const id = String(args["id"] ?? "");
        const record = productionRecord(bundle, id);
        if (!record) throw new Error(`no production ${id}`);
        return record;
      }
      default:
        throw new Error(`unknown tool: ${name}`);
    }
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    // A URL handed out before the stop must not work against a later start.
    this.ambientCapability = "";
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
