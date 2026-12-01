import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import type { AgentClientKind, AgentListenerDiscovery } from "@arke-studio/contracts";
import { ARKE_INSTRUCTIONS } from "./instructions.js";
import { NOT_PAIRED, NOT_RUNNING, Studio, StudioSession, StudioUnreachableError, studioRefusal, type AgentAttentionBody } from "./studio.js";

/**
 * `arke mcp` (SPEC-067 R-37 – R-45): the stdio MCP server a person's own agent client starts. It
 * holds no world and no tools of its own. Tools are the running Studio's, forwarded to its agent
 * listener under this client's proof; what the bridge adds is the one thing the listener cannot
 * do from there, which is ask the person, in the client they are already looking at, to approve
 * or deny a card (R-16, R-19, R-21).
 *
 * Zero dependencies, as the world-query server is: one JSON object a line, in and out. It speaks
 * the `initialize` handshake only. A client that probes the newer `server/discover` first is told
 * the method is not found and falls back, which the approval test recorded real clients doing.
 *
 * Two rules everything below keeps:
 *
 * - stdout is the protocol. One JSON-RPC message a line and nothing else, ever; a stray line there
 *   ends the client's session. Diagnostics go to stderr, and no proof goes anywhere.
 * - Nothing here answers for the person (R-27). Only a submitted form whose field says approve or
 *   deny is an answer. A client that declines by policy, a dismissed dialog, an error and the clock
 *   all leave the card pending, where Arke Studio can still decide it. "Approve all like this"
 *   (R-25) is one more thing the person may submit, where the Studio offers it; the cards it then
 *   approves are approved by the Studio, arrive here already decided, and are never asked about.
 */

export const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
/** How long a question waits for the person. The client's own tool-call limit is usually near it. */
export const ASK_TIMEOUT_MS = 120_000;
export const NO_ANSWER = "no answer; decide it in Arke Studio or ask again";
export const DECIDE_IN_ARKE = "Arke Studio";

export interface BridgeOptions {
  input: Readable;
  output: Writable;
  /** stderr, a line at a time. Never a proof: every line passes through `redact` first. */
  diagnostics(line: string): void;
  kind: AgentClientKind;
  /** `arke` or `arke-dev`: the server's name, and the command its messages tell the person to run. */
  command: string;
  version: string;
  discover(): Promise<AgentListenerDiscovery | null>;
  /** This client kind's stored proof, or null when it is not paired. */
  proof(): Promise<string | null>;
  studio?(at: AgentListenerDiscovery): Studio;
  askTimeoutMs?: number;
  now?: () => number;
}

interface Rpc { jsonrpc?: string; id?: string | number | null; method?: unknown; params?: unknown; result?: unknown; error?: unknown }
interface ToolResult { content: Array<Record<string, unknown>>; isError?: boolean; [key: string]: unknown }
interface Link { at: AgentListenerDiscovery; proof: string; studio: Studio; session: StudioSession }
/** The Studio's answer, its JSON-RPC refusal, or why it could not be asked, in words for the person. */
type Forwarded = { kind: "result"; result: unknown; link: Link } | { kind: "error"; code: number; message: string } | { kind: "unavailable"; why: string };

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const toolError = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
/** Belt and braces: nothing here writes a proof, and nothing that looks like one leaves either. */
const redact = (line: string) => line.replace(/[a-f0-9]{64}/gi, "[proof]");

/**
 * The question, from the card's own projection and nothing else (R-16, R-21). The coordinator wrote
 * every word of `question`; the model's account of what it is doing is not on the card and so
 * cannot be put in front of the person as the thing they are approving.
 */
export function questionText(question: unknown): string | null {
  if (!record(question) || typeof question["title"] !== "string" || typeof question["consequence"] !== "string") return null;
  const shown = bodyLines(question["body"]);
  if (shown === null) return null;
  const targets = Array.isArray(question["affectedTargets"]) ? question["affectedTargets"] : [];
  const labels = targets.flatMap(target => record(target) && typeof target["label"] === "string" ? [target["label"]] : []);
  // The reason is a contract code (authored-change, spend-and-compute); it reads as words once the hyphens go.
  const reason = typeof question["permissionReason"] === "string" ? question["permissionReason"].replaceAll("-", " ") : null;
  const text = [
    question["title"], "", question["consequence"], "", ...shown, "",
    ...(labels.length > 0 ? [`Affects: ${labels.join(", ")}`] : []),
    ...(reason ? [`Needs approval: ${reason}`] : []),
  ].join("\n").trimEnd();
  return text.length <= QUESTION_LIMIT ? text : null;
}

/** More than this and the question is no longer something a person reads before pressing Approve. */
export const QUESTION_LIMIT = 6_000;

/**
 * What the card would do, in full, or null when a form cannot show it (Codex on PR 3398). The
 * first question carried only the title and the consequence, and a consequence is generic: a
 * rename asked "Updates the world's authored metadata" whatever the new name was, and Approve
 * applied a value nobody had been shown. So the body is shown whole or the card is not asked here
 * at all. Media, generation and settings cards, and anything too long to read, are Arke's.
 */
function bodyLines(body: unknown): string[] | null {
  if (!record(body)) return null;
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
  const list = (heading: string, values: string[]) => values.length > 0 ? [`${heading}:`, ...values.map(value => `  ${value}`)] : [];
  const was = (value: unknown) => value === null || value === "" ? "(nothing)" : String(value);
  switch (body["family"]) {
    case "authored-diff": {
      const fields = Array.isArray(body["fields"]) ? body["fields"].filter(record) : [];
      if (fields.length === 0) return null;
      return [
        ...fields.flatMap(field => [`${String(field["label"])}:`, `  now: ${was(field["before"])}`, `  becomes: ${was(field["after"])}`]),
        ...list("Conflicts", strings(body["conflicts"])), ...list("Still to choose", strings(body["openChoices"])),
      ];
    }
    case "command": {
      const commands = Array.isArray(body["commands"]) ? body["commands"].filter(record) : [];
      // A picture strip is the card's content too, and a form cannot draw it.
      if (commands.length === 0 || body["pictureStrip"] !== undefined) return null;
      return [
        ...commands.map(command => typeof command["detail"] === "string" && command["detail"] ? `${String(command["label"])}: ${command["detail"]}` : String(command["label"])),
        ...(typeof body["expectedResult"] === "string" ? [`Result: ${body["expectedResult"]}`] : []),
        `Undo: ${body["undoAvailable"] === true ? "available" : "not available"}`,
      ];
    }
    case "destructive": {
      const removed = strings(body["removed"]);
      if (removed.length === 0) return null;
      return [
        ...list("Removes", removed), ...list("Keeps", strings(body["retained"])),
        ...list("Also changes", strings(body["dependentChanges"])), ...list("Blocked by", strings(body["blockers"])),
        `Undo: ${body["undoAvailable"] === true ? "available" : "not available"}`,
      ];
    }
    case "setup": {
      // The card's rows, in the card's order (design turn 290, rule 8). A card that cannot run is
      // not asked here: its Approve is off in Arke, and a form has no way to turn one off.
      const adds = Array.isArray(body["adds"]) ? body["adds"].filter(record) : [];
      if (adds.length === 0 || body["blocked"] !== undefined || typeof body["downloadMb"] !== "number" || typeof body["diskMb"] !== "number") return null;
      const free = Array.isArray(body["free"]) ? body["free"].filter(record) : [];
      return [
        ...list("Adds", adds.map(part => [part["name"], part["version"], typeof part["downloadMb"] === "number" ? sizeMb(part["downloadMb"]) : null].filter(value => typeof value === "string").join(" · "))),
        `Download: ${sizeMb(body["downloadMb"])}`, `On disk: ${sizeMb(body["diskMb"])}`,
        ...free.map(volume => `Free: ${typeof volume["freeMb"] === "number" ? sizeMb(volume["freeMb"]) : "?"} on ${String(volume["volume"])}`),
        ...(typeof body["needs"] === "string" ? [`Needs: ${body["needs"]}`] : []),
        ...(typeof body["machine"] === "string" ? [`This PC: ${body["machine"]}`] : []),
        ...list("Licence", adds.map(part => `${String(part["licence"])} · ${String(part["source"])}`)),
      ];
    }
    default:
      return null;
  }
}

/** A size as the Studio prints it everywhere (client lib/format.ts `sizeMb`), so the form and the card agree. */
const sizeMb = (mbytes: number): string => mbytes >= 1024 ? `${(mbytes / 1024).toFixed(1)} GB` : `${mbytes} MB`;

/**
 * The form: one field. "Approve all like this" (R-25) is offered only when the Studio said this
 * card can carry a grant, and it is the person's choice in the same field as Approve and Deny, so
 * choosing it is as deliberate as either.
 */
export const GRANT_REACH = "Approve all like this also approves this agent's later cards of this kind in this world, until it disconnects, eight hours pass, or you end it in Arke Studio.";
export const GRANT_REFUSED = "the grant was refused; answer again";
type Answer = "approve" | "approve-all" | "deny";
const decisionSchema = (grantable: boolean) => ({
  type: "object",
  properties: { decision: { type: "string", title: "Decision",
    // What the third choice reaches, beside it: a grant given without knowing its reach is not the person's answer.
    ...(grantable ? { description: GRANT_REACH } : {}),
    oneOf: [{ const: "approve", title: "Approve" }, ...(grantable ? [{ const: "approve-all", title: "Approve all like this" }] : []), { const: "deny", title: "Deny" }] } },
  required: ["decision"],
});

export class Bridge {
  private readonly now: () => number;
  private readonly askTimeoutMs: number;
  private readonly awaiting = new Map<string, (reply: Rpc | null) => void>();
  private readonly inflight = new Set<Promise<void>>();
  /** Whether the client said it shows a form, and whether it named modes at all when it said so. */
  private elicits = { form: false, modes: false };
  private asks: Promise<unknown> = Promise.resolve();
  private asked = 0;
  private link: Link | null = null;
  private proof: Promise<string | null> | null = null;
  private closed = false;

  constructor(private readonly options: BridgeOptions) {
    this.now = options.now ?? Date.now;
    this.askTimeoutMs = options.askTimeoutMs ?? ASK_TIMEOUT_MS;
  }

  /** Serve until the client closes stdin, then let what is in flight finish and end the listener session. */
  run(): Promise<void> {
    const lines = createInterface({ input: this.options.input, crlfDelay: Infinity });
    lines.on("line", line => {
      if (!line.trim()) return;
      let message: unknown;
      try { message = JSON.parse(line); }
      catch { this.send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return; }
      // Not awaited: a tool call waiting on the person must not stop the next line being read, or
      // the answer it is waiting for never arrives.
      const work = this.handle(message).catch(error => {
        this.options.diagnostics(redact(`arke mcp: ${error instanceof Error ? error.message : "a request failed"}`));
      }).finally(() => { this.inflight.delete(work); });
      this.inflight.add(work);
    });
    return new Promise<void>(resolve => {
      lines.once("close", () => {
        this.closed = true;
        // Nobody is left to answer: open questions end unanswered, which leaves their cards pending.
        for (const settle of this.awaiting.values()) settle(null);
        void Promise.allSettled(this.inflight).then(() => this.link?.session.end()).then(() => resolve(), () => resolve());
      });
    });
  }

  private send(message: Record<string, unknown>): void {
    // Once the client has gone there is nobody to ask or to tell; an answer it is owed is still written.
    if (this.closed && "method" in message) return;
    this.options.output.write(`${JSON.stringify(message)}\n`);
  }

  private async handle(message: unknown): Promise<void> {
    if (!record(message)) { this.send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } }); return; }
    const rpc = message as Rpc;
    if (typeof rpc.method !== "string") {
      // A reply to a question this bridge asked. One that arrives after its clock ran out finds nothing waiting.
      const settle = this.awaiting.get(String(rpc.id));
      settle?.(rpc);
      return;
    }
    const { id, method } = rpc;
    const params = record(rpc.params) ? rpc.params : {};
    // No id is a notification: it gets no answer, whatever it is.
    if (id === undefined) return;
    const reply = (result: unknown) => this.send({ jsonrpc: "2.0", id, result });
    const refuse = (code: number, text: string) => this.send({ jsonrpc: "2.0", id, error: { code, message: text } });
    switch (method) {
      case "initialize": {
        const declared = record(params["capabilities"]) ? params["capabilities"]["elicitation"] : undefined;
        // An empty object is how clients from before link questions say "form".
        const modes = record(declared) && ("form" in declared || "url" in declared);
        this.elicits = { form: record(declared) && (!modes || "form" in declared), modes };
        const offered = params["protocolVersion"];
        reply({
          // Answered here, not by the Studio: a client must be able to connect while the Studio is closed.
          protocolVersion: (SUPPORTED_PROTOCOLS as readonly unknown[]).includes(offered) ? offered : SUPPORTED_PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: this.options.command, version: this.options.version },
          instructions: ARKE_INSTRUCTIONS,
        });
        return;
      }
      case "ping": reply({}); return;
      case "tools/list": {
        const answer = await this.forward("tools/list", params);
        if (answer.kind === "unavailable") {
          // A list cannot carry a sentence, and an error here marks the server failed in every
          // conversation the Studio happens to be closed for. So: no tools, and the instructions
          // tell the model what an empty list means.
          this.options.diagnostics(redact(`arke mcp: ${answer.why}`));
          reply({ tools: [] });
        } else if (answer.kind === "error") refuse(answer.code, answer.message);
        else reply(answer.result);
        return;
      }
      case "tools/call": {
        const answer = await this.forward("tools/call", params);
        // A tool result, not a protocol error: the model reads it and can tell the person what to run.
        if (answer.kind === "unavailable") { reply(toolError(answer.why)); return; }
        if (answer.kind === "error") { refuse(answer.code, answer.message); return; }
        reply(params["name"] === "prepare_action" && isToolResult(answer.result) ? await this.decideInClient(answer.result, answer.link) : answer.result);
        return;
      }
      default:
        refuse(-32601, `Method not found: ${method}`);
    }
  }

  /** The Studio now running, this client's proof and its session there; or why not, in words for the person. */
  private async reach(): Promise<Link | string> {
    const at = await this.options.discover();
    if (!at) return NOT_RUNNING(this.options.command);
    // Read once, and once for calls that arrive together: on Windows each read starts PowerShell.
    // A 401 or a missing credential forgets it, so a client paired while this bridge stayed open
    // finds its proof on the next call.
    const reading = this.proof ??= this.options.proof();
    const proof = await reading.catch(() => null);
    if (!proof) { if (this.proof === reading) this.proof = null; return NOT_PAIRED(this.options.command, this.options.kind); }
    // A Studio that restarted is another listener: the old session is gone with it.
    if (!this.link || this.link.at.port !== at.port || this.link.at.pid !== at.pid || this.link.proof !== proof) {
      const studio = this.options.studio?.(at) ?? new Studio(at);
      this.link = { at, proof, studio, session: new StudioSession(studio, proof, this.options.version) };
    }
    return this.link;
  }

  private async forward(method: string, params: Record<string, unknown>): Promise<Forwarded> {
    try {
      const link = await this.reach();
      if (typeof link === "string") return { kind: "unavailable", why: link };
      const answer = await link.session.rpc(method, params);
      if (answer.status !== 200 || !answer.body) {
        if (answer.status === 401) this.proof = null;
        return { kind: "unavailable", why: studioRefusal(answer.status, this.options.command, this.options.kind) };
      }
      const refused = answer.body.error;
      if (refused) return { kind: "error", code: Number(refused.code) || -32603, message: String(refused.message ?? "Arke Studio refused the request.") };
      return { kind: "result", result: answer.body.result, link };
    } catch (error) {
      if (error instanceof StudioUnreachableError) return { kind: "unavailable", why: error.timedOut ? "Arke Studio did not answer. Try again." : NOT_RUNNING(this.options.command) };
      throw error;
    }
  }

  /**
   * After `prepare_action`: put each card this client may decide in front of the person, one at a
   * time and in order, and hand the agent each card as it then stands. A card the bridge does not
   * ask about says where it is decided instead.
   */
  private async decideInClient(result: ToolResult, link: Link): Promise<ToolResult> {
    const [first, ...rest] = result.content;
    if (result.isError || !first || typeof first["text"] !== "string") return result;
    let answer: unknown;
    try { answer = JSON.parse(first["text"]); } catch { return result; }
    if (!record(answer) || !Array.isArray(answer["cards"])) return result;
    const cards: unknown[] = [];
    for (const card of answer["cards"]) cards.push(await this.settle(card, link));
    return { ...result, content: [{ ...first, text: JSON.stringify({ ...answer, cards }, null, 2) }, ...rest] };
  }

  private async settle(card: unknown, link: Link): Promise<unknown> {
    if (!record(card)) return card;
    const cardId = card["cardId"];
    const message = questionText(card["question"]);
    const mine = this.elicits.form && card["state"] === "pending" && card["decidedIn"] === "client-or-arke" && typeof cardId === "string" && message !== null;
    // Arke-only cards, every card for a client that cannot ask, and anything this bridge cannot word.
    if (!mine) {
      if ("decision" in card) return card;
      // A card this client could have decided, had the bridge been able to put it to the person.
      const waiting = card["state"] === "pending" && card["decidedIn"] === "client-or-arke";
      // Told apart, so the model can say why: the client could ask, but a form cannot show this card whole.
      const unshown = this.elicits.form && waiting && message === null;
      // For an Arke-only card the Studio called the person over as it made it. Of these it cannot know.
      if (waiting && typeof cardId === "string") await this.attention(link, cardId, unshown ? "not-shown" : "client-cannot-ask");
      return { ...card, decideIn: DECIDE_IN_ARKE, ...(unshown ? { asked: "not asked here: this card has more than a question can show" } : {}) };
    }
    const asked = await this.ask(message, card["grantable"] === true);
    if (!asked.decision) {
      await this.attention(link, cardId, "no-answer");
      return { ...card, asked: NO_ANSWER };
    }
    try {
      const reply = await link.studio.decide(link.proof, { cardId, surface: "client-form",
        shownAt: new Date(asked.shownAt).toISOString(), answeredAt: new Date(asked.answeredAt).toISOString(),
        ...(asked.decision === "approve-all" ? { decision: "approve", grant: true } : { decision: asked.decision }) });
      if (reply.status === 200 && typeof reply.body["cardId"] === "string") return reply.body;
      // Refused: decided in Arke meanwhile, or the thread moved. The Studio says how the card stands now.
      const now = record(reply.body["card"]) ? reply.body["card"] : card;
      // Never sent again as a plain Approve: the person chose something else, and nothing here turns
      // their answer into a different one (R-27). The card is pending, to be asked about again.
      if (reply.body["refused"] === "grant-not-eligible") return { ...now, asked: GRANT_REFUSED };
      const detail = typeof reply.body["detail"] === "string" ? reply.body["detail"] : studioRefusal(reply.status, this.options.command, this.options.kind);
      return { ...now, asked: `answered, but not recorded: ${detail}` };
    } catch {
      return { ...card, asked: "answered, but Arke Studio could not be reached; decide it in Arke Studio" };
    }
  }

  /**
   * Tell the Studio a card will be decided there after all, so it can call the person over (R-26).
   * Best effort and silent. The card is pending in Arke whether or not anyone was told, and the
   * model needs nothing new from this, so the tool result never waits long on it or changes with it.
   */
  private async attention(link: Link, cardId: string, reason: AgentAttentionBody["reason"]): Promise<void> {
    // The client has gone, and its agent with it: nobody is waiting on this card to call the person for.
    if (this.closed) return;
    try { await link.studio.attention(link.proof, { cardId, reason }); } catch { /* Arke holds the card all the same. */ }
  }

  /** One question at a time, across every call: two dialogs open at once is two cards to mix up. */
  private ask(message: string, grantable: boolean): Promise<{ decision?: Answer; shownAt: number; answeredAt: number }> {
    const run = async () => {
      const id = `arke-${++this.asked}`;
      // When it was sent is the nearest this side gets to when it was shown; the Studio flags an
      // answer that came back faster than a person reads (R-28).
      const shownAt = this.now();
      const reply = this.closed ? null : await new Promise<Rpc | null>(resolve => {
        const timer = setTimeout(() => {
          // Withdrawn, so the client takes the dialog down: an Approve pressed on a question nobody
          // is waiting for would look like an approval and be none.
          this.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id, reason: "No answer in time." } });
          settle(null);
        }, this.askTimeoutMs);
        const settle = (answer: Rpc | null) => { clearTimeout(timer); this.awaiting.delete(id); resolve(answer); };
        this.awaiting.set(id, settle);
        this.send({ jsonrpc: "2.0", id, method: "elicitation/create",
          params: { ...(this.elicits.modes ? { mode: "form" } : {}), message, requestedSchema: decisionSchema(grantable) } });
      });
      const answeredAt = this.now();
      const result = reply?.result;
      const content = record(result) && result["action"] === "accept" ? result["content"] : undefined;
      const decision = record(content) ? content["decision"] : undefined;
      // Only this is an answer. A decline is not a Deny: a client that will not ask anyone declines
      // for the person, and reading that as "denied" would let a setting close a card nobody saw.
      // And "approve-all" is an answer only where it was offered: sent back for a form that had no
      // such choice, it is a word the person was never shown.
      const answer: Answer | undefined = decision === "approve" || decision === "deny" || (decision === "approve-all" && grantable) ? decision : undefined;
      return { ...(answer ? { decision: answer } : {}), shownAt, answeredAt };
    };
    const next = this.asks.then(run, run);
    this.asks = next.catch(() => {});
    return next;
  }
}

function isToolResult(value: unknown): value is ToolResult {
  return record(value) && Array.isArray(value["content"]) && value["content"].every(record);
}

export const runBridge = (options: BridgeOptions): Promise<void> => new Bridge(options).run();
