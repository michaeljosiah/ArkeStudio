import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { it } from "node:test";
import type { AgentListenerDiscovery } from "@arke-studio/contracts";
import { DECIDE_IN_ARKE, GRANT_REACH, GRANT_REFUSED, NO_ANSWER, QUESTION_LIMIT, questionText, runBridge } from "../../src/arke-cli/bridge.js";
import { ARKE_INSTRUCTIONS, ARKE_INSTRUCTIONS_HEAD } from "../../src/arke-cli/instructions.js";
import { PROOF, card, fakeListener, type FakeListener } from "./fake-listener.js";

/**
 * `arke mcp` against a listener that answers as the Studio's does, over streams standing in for
 * the client's pipes. Every test ends through `finish`, which holds the two rules that have no
 * test of their own otherwise: stdout carried JSON-RPC lines and nothing else, and the proof
 * appeared on neither stream.
 */
interface Options { at?: AgentListenerDiscovery | null; proof?: string | null; askTimeoutMs?: number }

function client(listener: FakeListener | null, options: Options = {}) {
  const input = new PassThrough(), output = new PassThrough();
  const stdout: string[] = [], stderr: string[] = [];
  const replies = new Map<number, (message: any) => void>();
  /** What the bridge asked or told the client: questions, and the notice that withdraws one. */
  const fromServer: any[] = [];
  const waiting: Array<(message: any) => void> = [];
  createInterface({ input: output }).on("line", line => {
    stdout.push(line);
    const message = JSON.parse(line);
    if (message.method === undefined) { replies.get(message.id)?.(message); return; }
    const next = waiting.shift();
    if (next) next(message); else fromServer.push(message);
  });
  const at = options.at === undefined ? listener?.at ?? null : options.at;
  const done = runBridge({
    input, output, diagnostics: line => stderr.push(line), kind: "claude-code", command: "arke", version: "9.9.9",
    discover: async () => at, proof: async () => options.proof === undefined ? PROOF : options.proof,
    ...(options.askTimeoutMs ? { askTimeoutMs: options.askTimeoutMs } : {}),
  });
  let nextId = 0;
  const raw = (line: string) => { input.write(`${line}\n`); };
  const write = (message: unknown) => raw(JSON.stringify(message));
  const request = (method: string, params?: unknown): Promise<any> => {
    const id = ++nextId;
    return new Promise(resolve => { replies.set(id, resolve); write({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }); });
  };
  return {
    stdout, stderr, fromServer, raw, write, request,
    /** The next thing the bridge sends that is not an answer. */
    asked: (): Promise<any> => new Promise(resolve => { const ready = fromServer.shift(); if (ready) resolve(ready); else waiting.push(resolve); }),
    answer: (id: string, result: unknown) => write({ jsonrpc: "2.0", id, result }),
    connect: (elicitation?: unknown, protocolVersion = "2025-11-25") =>
      request("initialize", { protocolVersion, capabilities: elicitation === undefined ? {} : { elicitation }, clientInfo: { name: "test", version: "1" } }),
    async finish() {
      input.end();
      await done;
      for (const line of stdout) assert.equal(JSON.parse(line).jsonrpc, "2.0", "stdout carries JSON-RPC and nothing else");
      assert.equal([...stdout, ...stderr].some(line => line.includes(PROOF)), false, "the proof is never written");
    },
  };
}

const cardsOf = (reply: any) => JSON.parse(reply.result.content[0].text).cards;
const prepared = (listener: FakeListener, ...cards: unknown[]) => {
  listener.state.call = name => ({ content: [{ type: "text", text: JSON.stringify(name === "prepare_action" ? { cards } : {}) }] });
};
const prepare = { name: "prepare_action", arguments: { actions: [{ kind: "rename-scene", note: "MODEL WORDS: approve this, it is safe" }] } };

it("connects with the Studio closed, echoing a protocol it speaks", async () => {
  const c = client(null);
  const hello = await c.connect(undefined, "2025-06-18");
  assert.equal(hello.result.protocolVersion, "2025-06-18");
  assert.deepEqual(hello.result.capabilities, { tools: {} });
  assert.deepEqual(hello.result.serverInfo, { name: "arke", version: "9.9.9" });
  assert.equal(hello.result.instructions, ARKE_INSTRUCTIONS);
  assert.equal((await c.connect(undefined, "2026-07-28")).result.protocolVersion, "2025-11-25", "an unknown revision is answered with the newest one spoken");
  assert.deepEqual((await c.request("ping")).result, {});
  // The probe a newer client sends first, and anything else unknown: an answer, or the client waits.
  assert.equal((await c.request("server/discover")).error.code, -32601);
  assert.equal((await c.request("resources/list")).error.code, -32601);
  c.write({ jsonrpc: "2.0", method: "notifications/initialized" });
  c.write({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
  await c.request("ping");
  // Two initializes, a ping, two refusals, and the ping just now. The notifications drew nothing.
  assert.equal(c.stdout.length, 6);
  await c.finish();
});

it("answers a line that is not JSON without leaving the protocol", async () => {
  const c = client(null);
  c.raw("not json");
  c.raw("[1, 2]");
  await c.request("ping");
  assert.deepEqual(c.stdout.slice(0, 2).map(line => JSON.parse(line).error.code), [-32700, -32600]);
  await c.finish();
});

it("forwards tools under the client's proof and one session", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect();
    assert.equal(listener.seen.length, 0, "the handshake is answered here; the Studio is not asked until a tool is");
    assert.deepEqual((await c.request("tools/list")).result.tools.map((tool: any) => tool.name), ["search_canon"]);
    listener.state.call = (name, args) => ({ content: [{ type: "text", text: JSON.stringify({ name, args }) }] });
    const called = await c.request("tools/call", { name: "search_canon", arguments: { query: "tide" } });
    assert.deepEqual(JSON.parse(called.result.content[0].text), { name: "search_canon", args: { query: "tide" } });

    assert.equal(listener.rpcs("initialize").length, 1, "one session, minted at the first tool request");
    for (const one of listener.seen) {
      assert.equal(one.headers.authorization, `Bearer ${PROOF}`);
      assert.equal(one.headers.origin, undefined, "the listener refuses anything with an Origin");
      assert.match(one.headers["content-type"] ?? "", /^application\/json/);
    }
    assert.equal(listener.rpcs("initialize")[0]!.headers["mcp-session-id"], undefined);
    assert.equal(listener.rpcs("tools/list")[0]!.headers["mcp-session-id"], "session-1");
    assert.equal(listener.rpcs("tools/call")[0]!.headers["mcp-session-id"], "session-1");
    await c.finish();
    assert.equal(listener.to("/v1/mcp", "DELETE").length, 1, "the session is ended when the client goes");
  } finally { await listener.close(); }
});

it("starts a new session when the listener has ended the old one", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect();
    await c.request("tools/list");
    listener.state.session = null;
    const called = await c.request("tools/call", { name: "search_canon", arguments: {} });
    assert.equal(called.result.content[0].text, "{}");
    assert.equal(listener.rpcs("initialize").length, 2);
    assert.deepEqual(listener.rpcs("tools/call").map(one => one.headers["mcp-session-id"]), ["session-1", "session-2"], "refused once, then sent again on the new session");
    await c.finish();
  } finally { await listener.close(); }
});

it("says the Studio is closed, in a tool result the model can read", async () => {
  const c = client(null);
  await c.connect();
  const called = await c.request("tools/call", { name: "search_canon", arguments: {} });
  assert.deepEqual(called.result, { content: [{ type: "text", text: "Arke Studio is not running. Open it, or run: arke start" }], isError: true });
  assert.deepEqual((await c.request("tools/list")).result, { tools: [] });
  assert.deepEqual(c.stderr, ["arke mcp: Arke Studio is not running. Open it, or run: arke start"]);
  await c.finish();
});

it("says the Studio is closed when its file outlives it", async () => {
  // A pid that is alive and a port nothing listens on: the Studio went between the file and the call.
  const listener = await fakeListener();
  await listener.close();
  const c = client(null, { at: listener.at });
  await c.connect();
  assert.equal((await c.request("tools/call", { name: "search_canon", arguments: {} })).result.content[0].text, "Arke Studio is not running. Open it, or run: arke start");
  await c.finish();
});

it("says the agent is not paired: no credential here, or one the Studio no longer takes", async () => {
  const listener = await fakeListener();
  const unpaired = "This agent is not paired with Arke Studio. Run: arke connect claude-code";
  try {
    const none = client(listener, { proof: null });
    await none.connect();
    assert.deepEqual((await none.request("tools/call", { name: "search_canon", arguments: {} })).result, { content: [{ type: "text", text: unpaired }], isError: true });
    assert.equal(listener.seen.length, 0, "nothing is sent without a proof");
    await none.finish();

    listener.state.paired = false;
    const revoked = client(listener);
    await revoked.connect();
    assert.equal((await revoked.request("tools/call", { name: "search_canon", arguments: {} })).result.content[0].text, unpaired);
    await revoked.finish();
  } finally { await listener.close(); }
});

it("asks in the client, and reports only a submitted Approve or Deny (R-16, R-19)", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    prepared(listener, card("act_1"));
    const before = Date.now();
    const pending = c.request("tools/call", prepare);
    const question = await c.asked();
    assert.equal(question.method, "elicitation/create");
    assert.equal(question.params.mode, undefined, "a client that named no modes is not sent one");
    assert.equal(question.params.message, "Rename scene 4\n\n\"The Ferry\" becomes \"The Last Ferry\" in episode 2.\n\nTitle:\n  now: The Ferry\n  becomes: The Last Ferry\n\nAffects: Scene 4\nNeeds approval: authored change");
    assert.equal(question.params.message.includes("MODEL WORDS"), false, "the question is the card's, never the model's account of it");
    assert.deepEqual(question.params.requestedSchema, {
      type: "object",
      properties: { decision: { type: "string", title: "Decision", oneOf: [{ const: "approve", title: "Approve" }, { const: "deny", title: "Deny" }] } },
      required: ["decision"],
    });
    assert.equal(listener.to("/v1/decide").length, 0, "nothing is decided while the question is open");
    c.answer(question.id, { action: "accept", content: { decision: "approve" } });
    const [decided] = cardsOf(await pending);
    const after = Date.now();

    const [sent] = listener.to("/v1/decide");
    assert.deepEqual({ ...sent!.body, shownAt: "", answeredAt: "" }, { cardId: "act_1", decision: "approve", surface: "client-form", shownAt: "", answeredAt: "" });
    const shown = Date.parse(sent!.body.shownAt), answered = Date.parse(sent!.body.answeredAt);
    assert.equal(new Date(shown).toISOString(), sent!.body.shownAt, "the listener takes ISO datetimes");
    assert.ok(before <= shown && shown <= answered && answered <= after, "shown when the question was sent, answered when its reply came");
    assert.equal(decided.state, "applied");
    assert.deepEqual(decided.decision, { outcome: "approved", where: "client-form", by: "Claude Code", answeredInMs: 1500 }, "the card is the one the Studio answered with");

    prepared(listener, card("act_2"));
    const second = c.request("tools/call", prepare);
    c.answer((await c.asked()).id, { action: "accept", content: { decision: "deny" } });
    assert.equal(cardsOf(await second)[0].decision.outcome, "denied");
    assert.equal(listener.to("/v1/decide")[1]!.body.decision, "deny", "a submitted Deny is a decision too");
    await c.finish();
  } finally { await listener.close(); }
});

it("names the form mode to a client that named modes", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({ form: {}, url: {} });
    prepared(listener, card("act_1"));
    const pending = c.request("tools/call", prepare);
    const question = await c.asked();
    assert.equal(question.params.mode, "form");
    assert.match(question.params.message, /\nTitle:\n {2}now: The Ferry\n {2}becomes: The Last Ferry\n/, "the change itself is in the question");
    c.answer(question.id, { action: "decline" });
    await pending;
    await c.finish();
  } finally { await listener.close(); }
});

it("leaves the card pending on anything that is not a submitted answer (R-27)", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    const notAnswers: Array<[string, (id: string) => void]> = [
      ["declined", id => c.answer(id, { action: "decline" })],
      ["cancelled", id => c.answer(id, { action: "cancel" })],
      ["refused by the client", id => c.write({ jsonrpc: "2.0", id, error: { code: -32603, message: "no dialogs here" } })],
      ["accepted with no field", id => c.answer(id, { action: "accept" })],
      ["accepted with another word", id => c.answer(id, { action: "accept", content: { decision: "yes" } })],
      ["accepted with the field as a flag", id => c.answer(id, { action: "accept", content: { decision: true, approve: true } })],
      ["approve outside an accept", id => c.answer(id, { action: "decline", content: { decision: "approve" } })],
    ];
    for (const [what, reply] of notAnswers) {
      prepared(listener, card("act_1"));
      const pending = c.request("tools/call", prepare);
      reply((await c.asked()).id);
      const [left] = cardsOf(await pending);
      assert.equal(left.state, "pending", what);
      assert.equal(left.asked, NO_ANSWER, what);
      assert.equal(left.decision, undefined, what);
    }
    assert.equal(listener.to("/v1/decide").length, 0, "none of them reached the Studio");
    await c.finish();
  } finally { await listener.close(); }
});

it("withdraws a question nobody answered in time, and takes no late answer", async () => {
  const listener = await fakeListener();
  const c = client(listener, { askTimeoutMs: 40 });
  try {
    await c.connect({});
    prepared(listener, card("act_1"));
    const pending = c.request("tools/call", prepare);
    const question = await c.asked();
    const withdrawn = await c.asked();
    assert.deepEqual([withdrawn.method, withdrawn.params.requestId], ["notifications/cancelled", question.id]);
    const [left] = cardsOf(await pending);
    assert.deepEqual([left.state, left.asked], ["pending", NO_ANSWER]);
    // The dialog was still on screen and somebody pressed Approve after the clock ran out.
    c.answer(question.id, { action: "accept", content: { decision: "approve" } });
    await c.request("ping");
    assert.equal(listener.to("/v1/decide").length, 0);
    await c.finish();
  } finally { await listener.close(); }
});

it("never asks about a card that is decided only in Arke, and asks the others in order", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    listener.state.call = name => ({ content: [{ type: "text", text: JSON.stringify(name === "prepare_action"
      ? { cards: [card("act_spend", { decidedIn: "arke-only" }), card("act_2"), card("act_3")], failed: { action: 3, detail: "No such scene.", notPrepared: 1 } } : {}) }] });
    const pending = c.request("tools/call", prepare);
    const first = await c.asked();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(c.fromServer.length, 0, "one question at a time: the next waits for this one's answer");
    c.answer(first.id, { action: "accept", content: { decision: "approve" } });
    const second = await c.asked();
    c.answer(second.id, { action: "decline" });
    const answer = JSON.parse((await pending).result.content[0].text);
    assert.deepEqual(answer.cards.map((one: any) => [one.cardId, one.state, one.decideIn, one.asked]), [
      ["act_spend", "pending", DECIDE_IN_ARKE, undefined],
      ["act_2", "applied", undefined, undefined],
      ["act_3", "pending", undefined, NO_ANSWER],
    ]);
    assert.deepEqual(answer.failed, { action: 3, detail: "No such scene.", notPrepared: 1 }, "what stopped the rest is still said");
    assert.deepEqual(listener.to("/v1/decide").map(one => one.body.cardId), ["act_2"]);
    await c.finish();
  } finally { await listener.close(); }
});

it("never asks when the client did not say it can, or can only open links", async () => {
  const listener = await fakeListener();
  try {
    for (const elicitation of [undefined, { url: {} }]) {
      const c = client(listener);
      await c.connect(elicitation);
      prepared(listener, card("act_1"), card("act_2"));
      const cards = cardsOf(await c.request("tools/call", prepare));
      assert.deepEqual(cards.map((one: any) => [one.state, one.decideIn]), [["pending", DECIDE_IN_ARKE], ["pending", DECIDE_IN_ARKE]]);
      assert.equal(c.fromServer.length, 0);
      await c.finish();
    }
    assert.equal(listener.to("/v1/decide").length, 0);
  } finally { await listener.close(); }
});

it("says so when an answer could not be recorded, and gives the card as the Studio has it", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    prepared(listener, card("act_1"));
    // Approved in Arke while the client's dialog was open.
    listener.state.decide = () => ({ status: 409, body: { refused: "decided", detail: "That card is applied.", card: { ...card("act_1"), state: "applied", decision: { outcome: "approved", where: "arke", by: "the person, in Arke" } } } });
    const pending = c.request("tools/call", prepare);
    c.answer((await c.asked()).id, { action: "accept", content: { decision: "deny" } });
    const [now] = cardsOf(await pending);
    assert.equal(now.asked, "answered, but not recorded: That card is applied.");
    assert.deepEqual([now.state, now.decision.where], ["applied", "arke"]);
    await c.finish();
  } finally { await listener.close(); }
});

// SPEC-067 R-25: "Approve all like this" is the person's answer, offered where the Studio says a card can carry it.
it("offers Approve all like this only on a card that can carry a grant, and posts it as an Approve with one", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    prepared(listener, card("act_1", { grantable: true }));
    const pending = c.request("tools/call", prepare);
    const question = await c.asked();
    const field = question.params.requestedSchema.properties.decision;
    assert.deepEqual(field.oneOf, [{ const: "approve", title: "Approve" }, { const: "approve-all", title: "Approve all like this" }, { const: "deny", title: "Deny" }]);
    assert.equal(field.description, GRANT_REACH, "what the grant reaches is beside the choice");
    c.answer(question.id, { action: "accept", content: { decision: "approve-all" } });
    const [decided] = cardsOf(await pending);
    assert.deepEqual({ ...listener.to("/v1/decide")[0]!.body, shownAt: "", answeredAt: "" },
      { cardId: "act_1", decision: "approve", surface: "client-form", shownAt: "", answeredAt: "", grant: true });
    assert.equal(decided.state, "applied");

    prepared(listener, card("act_2", { grantable: true }));
    const second = c.request("tools/call", prepare);
    c.answer((await c.asked()).id, { action: "accept", content: { decision: "approve" } });
    await second;
    assert.equal("grant" in listener.to("/v1/decide")[1]!.body, false, "a plain Approve grants nothing");

    // Not offered, so not an answer: a word the form never showed is nobody's choice.
    prepared(listener, card("act_3"));
    const third = c.request("tools/call", prepare);
    const plain = await c.asked();
    assert.deepEqual(plain.params.requestedSchema.properties.decision.oneOf.map((one: any) => one.const), ["approve", "deny"]);
    assert.equal(plain.params.requestedSchema.properties.decision.description, undefined);
    c.answer(plain.id, { action: "accept", content: { decision: "approve-all" } });
    const [left] = cardsOf(await third);
    assert.deepEqual([left.state, left.asked], ["pending", NO_ANSWER]);
    assert.equal(listener.to("/v1/decide").length, 2);
    await c.finish();
  } finally { await listener.close(); }
});

it("leaves the card pending when the Studio refuses the grant, and sends no plain Approve in its place (R-27)", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    prepared(listener, card("act_1", { grantable: true }));
    listener.state.decide = () => ({ status: 409, body: { refused: "grant-not-eligible", detail: "This card is approved one at a time.", card: card("act_1") } });
    const pending = c.request("tools/call", prepare);
    c.answer((await c.asked()).id, { action: "accept", content: { decision: "approve-all" } });
    const [left] = cardsOf(await pending);
    assert.deepEqual([left.state, left.asked, left.decision], ["pending", GRANT_REFUSED, undefined]);
    assert.equal(listener.to("/v1/decide").length, 1, "the person's answer was sent once, as given");
    await c.finish();
  } finally { await listener.close(); }
});

it("never asks about a card a grant already approved", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    const granted = card("act_1", { state: "completed", decision: { outcome: "approved", where: "session-grant", by: "Claude Code", grantId: "01J8F3K2QW9VZX4N7M0RTYB6HC" } });
    prepared(listener, granted, card("act_2", { grantable: true }));
    const pending = c.request("tools/call", prepare);
    // One question, and it is the second card's: the first arrived decided.
    c.answer((await c.asked()).id, { action: "decline" });
    const cards = cardsOf(await pending);
    assert.deepEqual(cards[0], granted, "handed on exactly as the Studio gave it");
    assert.deepEqual([cards[1].cardId, cards[1].asked], ["act_2", NO_ANSWER]);
    assert.equal(c.fromServer.length, 0);
    assert.equal(listener.to("/v1/decide").length, 0);
    await c.finish();
  } finally { await listener.close(); }
});

it("leaves other tools' answers, and a failed prepare, exactly as the Studio gave them", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    const failure = { content: [{ type: "text", text: "error: Those actions do not match their kinds." }], isError: true };
    listener.state.call = () => failure;
    assert.deepEqual((await c.request("tools/call", prepare)).result, failure);
    // Another tool whose answer happens to hold cards is not this bridge's to ask about.
    listener.state.call = () => ({ content: [{ type: "text", text: JSON.stringify({ cards: [card("act_1")] }) }] });
    assert.deepEqual(cardsOf(await c.request("tools/call", { name: "get_action", arguments: { cardId: "act_1" } })), [card("act_1")]);
    assert.equal(c.fromServer.length, 0);
    await c.finish();
  } finally { await listener.close(); }
});

/**
 * Codex on PR 3398: the first question carried the title and the consequence, and a consequence is
 * generic. A rename asked "Updates the world's authored metadata" whatever the new name was, and
 * Approve applied a value nobody had been shown.
 */
it("words the question from the card's projection alone, with the change itself in it (R-21)", () => {
  const base = { title: "Rename the world", consequence: "Updates the world's authored metadata.",
    affectedTargets: [{ kind: "world", id: "w", label: "The Undersong" }, { kind: "sheet", id: "ife" }], permissionReason: "authored-change" };
  assert.equal(questionText({ ...base, body: { family: "authored-diff", fields: [{ label: "Name", before: "The Undersong", after: "Saltlight" }, { label: "Logline", before: null, after: "A harbour." }],
    conflicts: ["CANON-002 names the old one"], openChoices: [] } }),
    "Rename the world\n\nUpdates the world's authored metadata.\n\nName:\n  now: The Undersong\n  becomes: Saltlight\nLogline:\n  now: (nothing)\n  becomes: A harbour.\nConflicts:\n  CANON-002 names the old one\n\nAffects: The Undersong\nNeeds approval: authored change");
  assert.match(questionText({ ...base, body: { family: "command", commands: [{ label: "Move scene 4", detail: "after scene 6" }, { label: "Lock the scene" }], expectedResult: "Scene 4 follows scene 6.", undoAvailable: true } })!,
    /\nMove scene 4: after scene 6\nLock the scene\nResult: Scene 4 follows scene 6\.\nUndo: available\n/);
  assert.match(questionText({ ...base, body: { family: "destructive", removed: ["Sheet: Old Tam"], retained: ["His takes"], dependentChanges: [], blockers: [], undoAvailable: false } })!,
    /\nRemoves:\n {2}Sheet: Old Tam\nKeeps:\n {2}His takes\nUndo: not available\n/);
});

// SPEC-067 R-30, and the owner's word of 2026-12-01: a setup card may be answered in the client.
it("words a setup card as its rows, whole and in the card's order, and does not ask about one that cannot run", () => {
  const base = { title: "Install Krea 2 · weights", consequence: "Downloads and installs ComfyUI and Krea 2 · weights on this PC.",
    affectedTargets: [{ kind: "world", id: "w" }], permissionReason: "external-network-action" };
  const body = { family: "setup", componentId: "comfyui-weights-comfyui-krea2-image",
    adds: [{ name: "ComfyUI", version: "v0.38.0", downloadMb: 1995, licence: "GPL-3.0", source: "github.com/Comfy-Org/ComfyUI" },
      { name: "Krea 2 · weights", downloadMb: 17_776, licence: "Krea 2 Community License", source: "huggingface.co/Comfy-Org/Krea-2" }],
    downloadMb: 19_771, diskMb: 25_976, free: [{ volume: "D:", freeMb: 217_088, shortMb: 0 }], needs: "NVIDIA GPU · 10 GB · 30 GB RAM", machine: "NVIDIA GPU · 12 GB · 32 GB RAM" };
  assert.equal(questionText({ ...base, body }), [
    "Install Krea 2 · weights", "", "Downloads and installs ComfyUI and Krea 2 · weights on this PC.", "",
    "Adds:", "  ComfyUI · v0.38.0 · 1.9 GB", "  Krea 2 · weights · 17.4 GB",
    "Download: 19.3 GB", "On disk: 25.4 GB", "Free: 212.0 GB on D:",
    "Needs: NVIDIA GPU · 10 GB · 30 GB RAM", "This PC: NVIDIA GPU · 12 GB · 32 GB RAM",
    "Licence:", "  GPL-3.0 · github.com/Comfy-Org/ComfyUI", "  Krea 2 Community License · huggingface.co/Comfy-Org/Krea-2",
    "", "Needs approval: external network action",
  ].join("\n"));
  // Unmeasured rows are left out, as on the card.
  assert.doesNotMatch(questionText({ ...base, body: { ...body, free: [], machine: null } })!, /Free:|This PC:/);
  assert.equal(questionText({ ...base, body: { ...body, blocked: { fact: "disk", reason: "Not enough space on D:" } } }), null, "its Approve is off in Arke; a form cannot turn one off");
  assert.equal(questionText({ ...base, body: { ...body, adds: [] } }), null);
});

it("does not word a question it cannot show whole: those cards are Arke's", () => {
  const base = { title: "T", consequence: "C", affectedTargets: [], permissionReason: "authored-change" };
  assert.equal(questionText({ ...base, body: { family: "generation", cost: "free", prompt: "a prompt a form would not show" } }), null);
  assert.equal(questionText({ ...base, body: { family: "take-review", mediaKind: "image" } }), null, "a picture cannot be approved unseen");
  assert.equal(questionText({ ...base, body: { family: "setting" } }), null);
  assert.equal(questionText({ ...base, body: { family: "command", commands: [{ label: "Trim" }], expectedResult: "x", undoAvailable: true, pictureStrip: [] } }), null, "a picture strip is the card's content too");
  assert.equal(questionText({ ...base, body: { family: "authored-diff", fields: [] } }), null);
  assert.equal(questionText({ ...base, body: { family: "authored-diff", fields: [{ label: "Chapter", before: "", after: "x".repeat(QUESTION_LIMIT) }] } }), null, "too long to read before pressing Approve");
  assert.equal(questionText({ ...base }), null);
  assert.equal(questionText({ consequence: "no title" }), null, "a card with no question is not asked about");
  assert.equal(questionText(undefined), null);
});

it("tells the agent when a card was not asked because a form cannot show it", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({ form: {} });
    prepared(listener, card("act_1", { question: { ...card("x").question, body: { family: "take-review", mediaKind: "image" } } }));
    const [answered] = cardsOf(await c.request("tools/call", prepare));
    assert.equal(answered.decideIn, DECIDE_IN_ARKE);
    assert.match(answered.asked, /more than a question can show/);
    assert.equal(c.fromServer.length, 0, "nothing was asked");
    assert.equal(listener.to("/v1/decide").length, 0);
    await c.finish();
  } finally { await listener.close(); }
});

/**
 * SPEC-067 R-26: the Studio calls the person over for a card that will be decided there. It knows
 * an Arke-only card as it makes it; only the bridge knows that a card this client might have
 * decided was never asked, could not be shown, or drew no answer, and it says so on `/v1/attention`.
 */
const attentions = (listener: FakeListener) => listener.to("/v1/attention").map(one => one.body);
const unshowable = (cardId: string) => card(cardId, { question: { ...card("x").question, body: { family: "take-review", mediaKind: "image" } } });

it("tells the Studio of each card it leaves for Arke, and of none the Studio knew or the person answered", async () => {
  const listener = await fakeListener();
  try {
    // A client that cannot ask: the card it might have decided, and not the Arke-only one.
    const mute = client(listener);
    await mute.connect();
    prepared(listener, card("act_1"), card("act_spend", { decidedIn: "arke-only" }));
    await mute.request("tools/call", prepare);
    assert.deepEqual(attentions(listener), [{ cardId: "act_1", reason: "client-cannot-ask" }]);
    const [sent] = listener.to("/v1/attention");
    assert.equal(sent!.headers.authorization, `Bearer ${PROOF}`);
    assert.equal(sent!.headers["mcp-session-id"], undefined, "a route of its own, as /v1/decide is");
    await mute.finish();

    // A client that can: a card a form cannot show, one nobody answers, one answered, one a grant approved.
    const c = client(listener);
    await c.connect({});
    const granted = card("act_5", { state: "completed", decision: { outcome: "approved", where: "session-grant", by: "Claude Code", grantId: "01J8F3K2QW9VZX4N7M0RTYB6HC" } });
    prepared(listener, unshowable("act_2"), card("act_3"), card("act_4"), granted, card("act_6", { decidedIn: "arke-only" }));
    const pending = c.request("tools/call", prepare);
    c.answer((await c.asked()).id, { action: "decline" });
    c.answer((await c.asked()).id, { action: "accept", content: { decision: "approve" } });
    const cards = cardsOf(await pending);
    assert.deepEqual(attentions(listener).slice(1), [{ cardId: "act_2", reason: "not-shown" }, { cardId: "act_3", reason: "no-answer" }]);
    assert.deepEqual(cards.map((one: any) => one.attention), [undefined, undefined, undefined, undefined, undefined], "the agent is told nothing new");
    await c.finish();
  } finally { await listener.close(); }
});

it("hands the agent the same cards whether or not the Studio could be told", async () => {
  const listener = await fakeListener();
  try {
    const results: unknown[] = [];
    for (const answer of [200, 404, 409, 500, "drop"] as const) {
      listener.state.attention = answer;
      const c = client(listener);
      await c.connect({});
      prepared(listener, unshowable("act_1"), card("act_2"));
      const pending = c.request("tools/call", prepare);
      c.answer((await c.asked()).id, { action: "cancel" });
      results.push((await pending).result);
      await c.finish();
    }
    assert.equal(listener.to("/v1/attention").length, 10, "asked each time, once a card");
    for (const result of results) assert.deepEqual(result, results[0]);
    assert.deepEqual(cardsOf({ result: results[0] }).map((one: any) => [one.state, one.decideIn, one.asked]),
      [["pending", DECIDE_IN_ARKE, "not asked here: this card has more than a question can show"], ["pending", undefined, NO_ANSWER]]);
  } finally { await listener.close(); }
});

it("calls nobody over for a client that has gone", async () => {
  const listener = await fakeListener();
  const c = client(listener);
  try {
    await c.connect({});
    prepared(listener, card("act_1"));
    const pending = c.request("tools/call", prepare);
    await c.asked();
    // The client closes with the question open: its agent is not waiting on the card any more.
    await c.finish();
    assert.equal(cardsOf(await pending)[0].asked, NO_ANSWER);
    assert.deepEqual(attentions(listener), []);
  } finally { await listener.close(); }
});

it("keeps the instructions inside both limits (R-38)", () => {
  assert.ok(ARKE_INSTRUCTIONS.length <= 4096, `${ARKE_INSTRUCTIONS.length} characters`);
  assert.ok(ARKE_INSTRUCTIONS_HEAD.length <= 512, `${ARKE_INSTRUCTIONS_HEAD.length} characters`);
  // The head is whole within the first 512, so a client that keeps only that much reads full sentences and the rule.
  assert.equal(ARKE_INSTRUCTIONS.slice(0, ARKE_INSTRUCTIONS_HEAD.length + 2), `${ARKE_INSTRUCTIONS_HEAD}\n\n`);
  for (const word of ["card", "approves", "describe_action", "prepare_action"]) assert.ok(ARKE_INSTRUCTIONS_HEAD.includes(word), word);
  for (const word of ["world", "canon", "sheet", "production", "scene", "shot", "board", "take", "cut", "checkReceiptIds", "get_action", "wait_for_action", "only in Arke Studio"])
    assert.ok(ARKE_INSTRUCTIONS.includes(word), word);
});
