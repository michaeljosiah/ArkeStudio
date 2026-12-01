import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import type { ClientMessage, ClientState, Frame } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { ProductionConversation, type DockAsk } from "../src/components/conversation.js";
import {
  __applyEventForTest, __clearWorldChatHoldsForTest, __connectionStatusForTest, __handleFrameForTest, __setBridgeForTest,
  __setStateForTest,
} from "../src/lib/store.js";
import { chatArtifactsFixture, CHAT_ID } from "./chat-artifacts-fixture.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * A line the coordinator refuses comes back to the box (issue 3442).
 *
 * World Chat cleared its box the moment a line went. Refused — a reply already running in another
 * window, the world closed, a request the transport could not read — the words were gone, with
 * nothing to send again and nothing saying why. Only a page's ask said "Not sent". The words now
 * stay until the coordinator takes them, and a refusal leaves them there with what refused them.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
// The tab's session storage, which a reload keeps and the global chat keeps its drafts in.
const session = new Map<string, string>();
const sessionStorage = { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => { session.set(key, value); },
  removeItem: (key: string) => { session.delete(key); } };
Object.assign(dom.window, {
  matchMedia: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ direction: "ltr" }),
  sessionStorage,
});
Object.assign(dom.HTMLElement.prototype, {
  focus() {}, scrollIntoView() {},
  showModal(this: HTMLElement) { this.setAttribute("open", ""); },
  close(this: HTMLElement) { this.removeAttribute("open"); },
});
// linkedom has no innerText; the composer reads and writes its editor through it.
Object.defineProperty(dom.HTMLElement.prototype, "innerText", {
  configurable: true, get() { return this.textContent; }, set(value: string) { this.textContent = value; },
});
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
});

const AT = "2026-12-01T09:00:00.000Z";
const WORLD = FIXTURE_STATE.world!.meta.worldId;
const CV = "cv_01J8F3K2QW9VZX4N7M0RTYB6HC";
const NOTE = { id: "wca_01M8KYNMSJQ5HW3QBQ3E041N01", fileName: "bells.md", kind: "document", readability: "text-readable", promoted: false };

let root: Root | undefined;
let sent: ClientMessage[] = [];

async function mount(state: ClientState, children: ReactNode, path: string) {
  __clearWorldChatHoldsForTest();
  __setStateForTest(state);
  sent = [];
  __setBridgeForTest({
    appVersion: "test", platform: "test", connect: () => {}, subscribe: () => {},
    send: (json) => { sent.push(JSON.parse(json) as ClientMessage); },
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>));
}

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  document.body.replaceChildren();
  __setBridgeForTest(null);
  __clearWorldChatHoldsForTest();
  __setStateForTest(FIXTURE_STATE);
  session.clear();
});

const props = (element: HTMLElement) => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))!;
  return (element as unknown as Record<string, Record<string, (event: never) => void>>)[key]!;
};
const editor = () => document.querySelector<HTMLElement>(".fy-cx__editor")!;
const sendButton = () => document.querySelector<HTMLButtonElement>(".fy-cx__send")!;
const reasons = () => [...document.querySelectorAll(".fy-cx__reason")].map((node) => node.textContent);
const chips = () => [...document.querySelectorAll(".fy-cx__chip .fy-cx__chipname")].map((node) => node.textContent);
const sends = () => sent.filter((message): message is Extract<ClientMessage, { kind: "world-chat-send" }> => message.kind === "world-chat-send");

async function type(text: string) {
  const box = editor();
  box.innerText = text;
  await act(async () => props(box).onInput!({ currentTarget: box } as never));
}
async function press() {
  await act(async () => sendButton().click());
}
async function answer(requestId: string, admitted: boolean, detail?: string) {
  await act(async () => __applyEventForTest({ at: AT, type: "world-chat.send-result", conversationId: CV, requestId, admitted,
    ...(admitted ? { turnId: "turn_01J8F3K2QW9VZX4N7M0RTYB6H9" } : {}), ...(detail !== undefined ? { detail } : {}) }));
}

function worldChat(): ClientState {
  const state = chatArtifactsFixture();
  // The fixture's points carry short ids the frame schema refuses; a rejoin's snapshot is a frame.
  state.worldChat!.points = [];
  state.worldChat!.attachments = [NOTE] as never;
  return state;
}

describe("World Chat", () => {
  const path = `/w/${WORLD}/chat/${CHAT_ID}`;

  it("keeps a line in the box until it is taken, and gives a refused one back with what refused it", async () => {
    await mount(worldChat(), <App />, path);
    await type("Which bell failed on Charter Night?");
    await press();
    const first = sends()[0]!;
    assert.equal(first.text, "Which bell failed on Charter Night?");
    assert.deepEqual(first.attachmentIds, [NOTE.id]);
    assert.equal(editor().textContent, "Which bell failed on Charter Night?", "the box keeps the words while the line is out");
    assert.equal(editor().getAttribute("contentEditable"), "false", "and holds them still");

    await answer(first.requestId, false, "a reply is running");
    assert.equal(editor().textContent, "Which bell failed on Charter Night?", "refused, the words are where they were");
    assert.equal(editor().getAttribute("contentEditable"), "true");
    assert.ok(reasons().includes("Not sent · a reply is running"), "and what refused them is said beneath");
    assert.deepEqual(chips(), ["bells.md"], "with the attachments as they were");

    await press();
    const second = sends()[1]!;
    assert.notEqual(second.requestId, first.requestId, "sending again is a new request");
    assert.deepEqual(second.attachmentIds, [NOTE.id]);
    assert.equal(reasons().some((line) => line?.startsWith("Not sent")), false, "a line going again is no longer not sent");
    await answer(second.requestId, true);
    assert.equal(editor().textContent, "", "taken, the box clears");
  });

  it("gives back a line the transport could not read", async () => {
    await mount(worldChat(), <App />, path);
    await type("Is the lock older than the bells?");
    await press();
    const line = sends()[0]!;
    await act(async () => __handleFrameForTest({ kind: "command-refused", refused: "invalid", command: "world-chat-send", requestId: line.requestId } as unknown as Frame));
    assert.equal(editor().textContent, "Is the lock older than the bells?");
    assert.ok(reasons().includes("Not sent · unreadable"));
    assert.equal(sendButton().disabled, false, "free to send again");
  });

  it("asks where a line stands after a rejoin lost its answer, and gives it back when it was never taken", async () => {
    const state = worldChat();
    await mount(state, <App />, path);
    await type("Who rang the third bell?");
    await press();
    const line = sends()[0]!;
    await act(async () => {
      __connectionStatusForTest("closed");
      __connectionStatusForTest("open");
      __handleFrameForTest({ kind: "snapshot", seq: 1, state } as Frame);
    });
    const asked = sent.filter((message) => message.kind === "world-chat-send-status");
    assert.ok(asked.some((message) => message.kind === "world-chat-send-status" && message.requestId === line.requestId), "the rejoined window asks where its line stands");
    assert.equal(editor().textContent, "Who rang the third bell?", "and keeps it meanwhile");
    await answer(line.requestId, false, "not received");
    assert.equal(editor().textContent, "Who rang the third bell?");
    assert.ok(reasons().includes("Not sent · not received"));
  });

  it("brings a line still out back as out after a reload, and asks after it rather than offer it again (codex on PR 3443)", async () => {
    await mount(worldChat(), <App />, path);
    await type("Who rang the third bell?");
    await press();
    const line = sends()[0]!;
    // The window reloads: its page and memory go, its session storage stays.
    await act(async () => root!.unmount());
    root = undefined;
    document.body.replaceChildren();
    await mount(worldChat(), <App />, path);
    assert.equal(editor().textContent, "Who rang the third bell?", "the words come back with the window");
    assert.equal(editor().getAttribute("contentEditable"), "false", "held as a line still out, not offered as a draft");
    assert.equal(sendButton().disabled, true);
    assert.ok(sent.some((message) => message.kind === "world-chat-send-status" && message.requestId === line.requestId), "the window asks where it stands");
    assert.equal(sends().length, 0, "and does not send it a second time");
    await answer(line.requestId, true);
    assert.equal(editor().textContent, "", "taken before the reload, it clears once the answer comes");
  });
});

function production(): ClientState {
  return {
    ...FIXTURE_STATE,
    app: {
      ...FIXTURE_STATE.app,
      health: { ...FIXTURE_STATE.app.health, harness: { status: "healthy" } },
      harnessModelStatus: { status: "ready" },
      harnessInfo: { generation: "claude", source: "path", version: "2.0.0", beta: false },
      harnessModels: [{ id: "sonnet", provider: "anthropic", displayName: "Sonnet", aliases: ["claude-sonnet-5"] }],
      agents: [{ name: "world-builder", description: "Chat", brief: "Shipped brief", shippedBrief: "Shipped brief", edited: false }],
    },
    world: {
      ...FIXTURE_STATE.world!,
      productions: FIXTURE_STATE.world!.productions.map((p) => p.meta.id === "saltlight"
        ? { ...p, meta: { ...p.meta, models: { llm: "anthropic/sonnet" } } } : p),
      conversations: [{ id: CV, title: "Production conversation", status: "open", updatedAt: AT,
        pointCount: 0, openProposalCount: 0, notCarried: [], entryContext: { kind: "production", productionId: "saltlight" } }],
    },
    worldChat: {
      conversationId: CV as never, status: "open", initiative: "collaborate", hasMore: false, runStatus: null,
      runStartedAt: null, retrievalUnavailable: false, attachments: [NOTE] as never, seq: 1, actions: [], messages: [], points: [],
    },
  };
}

describe("Builder Chat", () => {
  const dock = <ProductionConversation worldId={WORLD} productionId="saltlight" placeholder="Say something" emptyLine="Nothing said yet"
    dock={{ title: "Arke", subject: "Production" }} />;
  const page = <ProductionConversation worldId={WORLD} productionId="saltlight" placeholder="Say something" emptyLine="Nothing said yet"
    contextSummary="3 scenes" heading="What happens in this one?" />;

  for (const [where, view] of [["a dock", dock], ["a page", page]] as const) {
    it(`gives a refused line back to ${where}'s box, and clears only a taken one`, async () => {
      await mount(production(), view, "/");
      await type("Tighten the opening");
      await press();
      const first = sends()[0]!;
      assert.deepEqual(first.attachmentIds, [NOTE.id]);
      assert.equal(editor().textContent, "Tighten the opening", "the words stay while the line is out");
      await answer(first.requestId, false, "world closed");
      assert.equal(editor().textContent, "Tighten the opening");
      assert.ok(reasons().includes("Not sent · world closed"));
      assert.deepEqual(chips(), ["bells.md"]);
      await press();
      const second = sends()[1]!;
      await answer(second.requestId, true);
      assert.equal(editor().textContent, "");
      assert.equal(reasons().some((line) => line?.startsWith("Not sent")), false);
    });
  }

  it("says what refused a page's ask, beside the ask", async () => {
    function AskingDock() {
      const [ask, setAsk] = useState<DockAsk | null>({ line: "Tighten the opening", text: "Tighten the opening", press: "press-1" });
      return <ProductionConversation worldId={WORLD} productionId="saltlight" placeholder="Say something" emptyLine="Nothing said yet"
        dock={{ title: "Arke", subject: "Production", ...(ask ? { ask } : {}), onAsk: setAsk }} />;
    }
    await mount(production(), <AskingDock />, "/");
    const ask = sends()[0]!;
    await answer(ask.requestId, false, "a reply is running");
    const row = document.querySelector(".fy-arke__declined span")!;
    assert.equal(row.textContent, "Not sent · a reply is running · Tighten the opening");
  });
});
