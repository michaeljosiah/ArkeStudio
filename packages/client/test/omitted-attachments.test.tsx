import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import { WORLD_CHAT_INPUT_BOUNDS, type ClientMessage, type ClientState } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { ProductionConversation } from "../src/components/conversation.js";
import { __clearWorldChatHoldsForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { __forgetOmittedAttachmentsForTest, omitAttachment, omittedAttachments } from "../src/lib/omitted-attachments.js";
import { chatArtifactsFixture, CHAT_ID } from "./chat-artifacts-fixture.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * Stopping referring to an attachment lasts (issue 3419).
 *
 * A World Chat conversation's composer held fourteen old files. Each was taken off with its chip's
 * "Stop referring to …", and each restart put all fourteen back, to ride along with the next line
 * and spend Arke's image budget on pictures nobody had asked about.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
const device = new Map<string, string>();
Object.assign(dom.window, {
  matchMedia: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ direction: "ltr" }),
});
Object.assign(dom.HTMLElement.prototype, {
  focus() {}, scrollIntoView() {},
  showModal(this: HTMLElement) { this.setAttribute("open", ""); },
  close(this: HTMLElement) { this.removeAttribute("open"); },
});
Object.defineProperty(dom.HTMLElement.prototype, "innerText", {
  configurable: true, get() { return this.textContent; }, set(value: string) { this.textContent = value; },
});
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
  // The device's storage, which a restart keeps. Session storage is left absent: it does not.
  localStorage: {
    getItem: (key: string) => device.get(key) ?? null,
    setItem: (key: string, value: string) => { device.set(key, value); },
    removeItem: (key: string) => { device.delete(key); },
  },
});

const WORLD = FIXTURE_STATE.world!.meta.worldId;
const AT = "2026-11-30T23:00:00.000Z";
const attachment = (n: number, kind: "image" | "video" | "document" = "image") => ({
  id: `wca_01M8KYNMSJQ5HW3QBQ3E041N${String(n).padStart(2, "0")}`,
  fileName: `gog-rest-p${n}.${kind === "image" ? "png" : kind === "video" ? "mp4" : "md"}`,
  // Readable and not yet filed, so a chip says its name and nothing more.
  kind, readability: "text-readable", promoted: false,
});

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
async function unmount() {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  document.body.replaceChildren();
}
/** A restart: the window and everything it held in memory go, and the device's storage stays. */
async function restart(state: ClientState, children: ReactNode, path: string) {
  await unmount();
  __forgetOmittedAttachmentsForTest();
  await mount(state, children, path);
}

beforeEach(() => { device.clear(); __forgetOmittedAttachmentsForTest(); });
afterEach(async () => { await unmount(); __setBridgeForTest(null); __clearWorldChatHoldsForTest(); __setStateForTest(FIXTURE_STATE); });

const props = (element: HTMLElement) => {
  const key = Object.keys(element).find((name) => name.startsWith("__reactProps$"))!;
  return (element as unknown as Record<string, Record<string, (event: never) => void>>)[key]!;
};
const chips = () => [...document.querySelectorAll(".fy-cx__chip .fy-cx__chipname")].map((node) => node.textContent);
async function stopReferringTo(name: string) {
  const button = document.querySelector<HTMLButtonElement>(`[aria-label="Stop referring to ${name}"]`);
  assert.ok(button, `a chip for ${name}`);
  await act(async () => button.click());
}
async function say(text: string) {
  const editor = document.querySelector<HTMLElement>(".fy-cx__editor")!;
  editor.innerText = text;
  await act(async () => props(editor).onInput!({ currentTarget: editor } as never));
  await act(async () => document.querySelector<HTMLButtonElement>(".fy-cx__send")!.click());
}
const lastSend = () => sent.filter((message) => message.kind === "world-chat-send").at(-1) as Extract<ClientMessage, { kind: "world-chat-send" }> | undefined;

function worldChat(attachments: ReturnType<typeof attachment>[]): ClientState {
  const state = chatArtifactsFixture();
  state.worldChat!.attachments = attachments as never;
  return state;
}

describe("a World Chat conversation's composer", () => {
  const path = `/w/${WORLD}/chat/${CHAT_ID}`;

  it("keeps an attachment it stopped referring to off after a restart, and does not send it", async () => {
    const files = [attachment(5), attachment(6), attachment(7, "video"), attachment(8, "document")];
    await mount(worldChat(files), <App />, path);
    assert.deepEqual(chips(), ["gog-rest-p5.png", "gog-rest-p6.png", "gog-rest-p7.mp4", "gog-rest-p8.md"]);
    await stopReferringTo("gog-rest-p5.png");
    await stopReferringTo("gog-rest-p7.mp4");
    assert.deepEqual(chips(), ["gog-rest-p6.png", "gog-rest-p8.md"]);

    await restart(worldChat(files), <App />, path);
    assert.deepEqual(chips(), ["gog-rest-p6.png", "gog-rest-p8.md"], "taken off for good, not for the session");
    await say("What does chapter two need?");
    assert.deepEqual(lastSend()?.attachmentIds, [files[1]!.id, files[3]!.id], "and it is not sent with the next line");
  });

  it("never sends more attachments than a line may carry", async () => {
    // A send over the bound is refused as unreadable by the coordinator, after the box has cleared.
    const files = Array.from({ length: WORLD_CHAT_INPUT_BOUNDS.attachments + 4 }, (_, n) => attachment(n + 1));
    await mount(worldChat(files), <App />, path);
    assert.equal(chips().length, WORLD_CHAT_INPUT_BOUNDS.attachments);
    await say("And the bells?");
    assert.deepEqual(lastSend()?.attachmentIds, files.slice(-WORLD_CHAT_INPUT_BOUNDS.attachments).map((file) => file.id), "the newest, as the other composers carry");
  });
});

describe("the device's record of what was taken off", () => {
  it("is kept per conversation and pruned to what the conversation still holds", () => {
    const held = ["wca_a", "wca_b", "wca_c"];
    omitAttachment(WORLD, "cv_one", "wca_a", held);
    omitAttachment(WORLD, "cv_two", "wca_b", held);
    __forgetOmittedAttachmentsForTest();
    assert.deepEqual([...omittedAttachments(WORLD, "cv_one")], ["wca_a"]);
    assert.deepEqual([...omittedAttachments(WORLD, "cv_two")], ["wca_b"], "one conversation's choice is not another's");
    assert.deepEqual([...omittedAttachments("01J8F3K2QW9VZX4N7M0RTYB6ZZ", "cv_one")], [], "nor another world's");
    // wca_a has since left the conversation: it is let go the next time the record changes.
    omitAttachment(WORLD, "cv_one", "wca_c", ["wca_b", "wca_c"]);
    assert.deepEqual([...omittedAttachments(WORLD, "cv_one")], ["wca_c"]);
    assert.equal(omittedAttachments(WORLD, "cv_one"), omittedAttachments(WORLD, "cv_one"), "the same set until it changes");
  });

  it("forgets the oldest conversations first, so it cannot grow with use", () => {
    for (let n = 0; n < 305; n++) omitAttachment(WORLD, `cv_${n}`, "wca_a", ["wca_a"]);
    __forgetOmittedAttachmentsForTest();
    assert.equal(omittedAttachments(WORLD, "cv_0").size, 0);
    assert.equal(omittedAttachments(WORLD, "cv_304").size, 1);
  });

  it("reads storage it cannot parse as nothing kept, and still holds a choice for the session", () => {
    device.set("arke.omitted-attachments.v1", "{not json");
    assert.equal(omittedAttachments(WORLD, "cv_one").size, 0);
    const failing = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => { throw new Error("quota"); };
    try {
      omitAttachment(WORLD, "cv_one", "wca_a", ["wca_a"]);
      assert.deepEqual([...omittedAttachments(WORLD, "cv_one")], ["wca_a"]);
    } finally {
      globalThis.localStorage.setItem = failing;
    }
  });
});

function production(attachments: ReturnType<typeof attachment>[]): ClientState {
  const cv = "cv_01J8F3K2QW9VZX4N7M0RTYB6HC";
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
      conversations: [{ id: cv, title: "Production conversation", status: "open", updatedAt: AT,
        pointCount: 0, openProposalCount: 0, notCarried: [], entryContext: { kind: "production", productionId: "saltlight" } }],
    },
    worldChat: {
      conversationId: cv as never, status: "open", initiative: "collaborate", hasMore: false, runStatus: null,
      runStartedAt: null, retrievalUnavailable: false, attachments: attachments as never, seq: 1, actions: [], messages: [], points: [],
    },
  };
}

it("a production conversation's dock keeps an attachment off after a restart too", async () => {
  const files = [attachment(1), attachment(2)];
  const dock = <ProductionConversation worldId={WORLD} productionId="saltlight" placeholder="Say something" emptyLine="Nothing said yet"
    dock={{ title: "Arke", subject: "Production" }} />;
  await mount(production(files), dock, "/");
  await stopReferringTo("gog-rest-p1.png");
  await restart(production(files), dock, "/");
  assert.deepEqual(chips(), ["gog-rest-p2.png"]);
  await say("Tighten the opening.");
  assert.deepEqual(lastSend()?.attachmentIds, [files[1]!.id]);
});
