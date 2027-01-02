import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import type { ClientState, ConversationActionCard, SceneRecord } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * Arke writes Scores (design turn 292e, 292f, 292c; epic 3511 slice 8): a new scene's Score starts
 * from Adapt a chapter, Arke's Score waits on the page on a dashed ground until its card is decided,
 * and a beat's intent is scored by Arke from the beat's head.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1280, innerHeight: 800 });
// The composer writes a line handed to it through innerText, which linkedom only reads.
Object.defineProperty(dom.HTMLElement.prototype, "innerText", {
  get(this: HTMLElement) { return this.textContent ?? ""; },
  set(this: HTMLElement, value: string) { this.textContent = value; },
  configurable: true,
});
Object.assign(dom.HTMLElement.prototype, { focus() {}, scrollIntoView() {} });
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
});

const SCENE_PATH = `/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes/sc_04`;
interface Mounted { container: HTMLElement; root: Root }
const open: Mounted[] = [];

async function mount(state: ClientState): Promise<Mounted> {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(state);
    root.render(<MemoryRouter initialEntries={[SCENE_PATH]}><App /></MemoryRouter>);
  });
  open.push({ container, root });
  return { container, root };
}

afterEach(async () => {
  for (const mounted of open.splice(0)) {
    await act(async () => mounted.root.unmount());
    mounted.container.remove();
  }
  dom.document.body.replaceChildren();
  __setStateForTest(FIXTURE_STATE);
  __setBridgeForTest(null);
});

const q = (m: Mounted, selector: string) => m.container.querySelector(selector) as HTMLElement | null;
const all = (m: Mounted, selector: string) => [...m.container.querySelectorAll(selector)] as unknown as HTMLElement[];
const click = async (element: HTMLElement) => { await act(async () => element.click()); };
const film = (state: ClientState) => state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
const scene = (state: ClientState) => film(state).scenes[0] as Extract<SceneRecord, { shots: unknown }>;

/** The world with its book: a production of chapters the film is adapted from. */
function withBook(): ClientState {
  const state = structuredClone(FIXTURE_STATE);
  const book = structuredClone(film(state));
  book.meta = { ...book.meta, id: "the-tide-book", title: "The Tide · the book" } as typeof book.meta;
  book.scenes = [];
  book.chapters = [
    { id: "neap", file: "chapters/02-neap.md", order: 2, title: "Neap", status: "draft", version: 1 },
    { id: "salt", file: "chapters/01-salt.md", order: 1, title: "Salt", status: "draft", version: 1 },
  ];
  state.world!.productions.push(book);
  return state;
}

/** The fixture's scene with a script its shots cover. */
function scripted(state: ClientState, score?: SceneRecord["score"]): ClientState {
  const record = scene(state);
  record.script = { blocks: [
    { id: "blk_rail", kind: "action", text: "@maren-kest grips the rail." },
    { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
  ] };
  const digest = `sha256:${"a".repeat(64)}` as never;
  record.shots[0]!.covers = [{ blockId: "blk_rail", textDigest: digest }, { blockId: "blk_verse", textDigest: digest }];
  if (score !== undefined) record.score = score;
  return state;
}

/** Arke's card for the scene, waiting, whose scene would carry this Score. */
function pending(state: ClientState, score: SceneRecord["score"]): ClientState {
  const before = scene(state);
  const card = {
    actionId: "act_01J8F0000000000000000000A2", conversationId: "cv_01J8F0000000000000000000C2", turnId: "turn_01J8F0000000000000000000T2",
    worldId: state.world!.meta.worldId, productionId: "saltlight", actorId: "local-user", scope: "world", actionKind: "world-chat-production-scene-command",
    authorityKind: "scene-store", cardFamily: "command", targets: [{ kind: "scene", id: before.id }], payloadDigest: "a".repeat(64), baseObservations: [],
    dependencies: [], createdAt: "2026-12-07T12:00:00Z", authority: { kind: "scene-store", id: "scene" }, authorityRevision: before.version, previewDigest: "b".repeat(64),
    shown: { title: "Score beat 1", consequence: "Edit scene", affectedTargets: [{ kind: "scene", id: before.id }], ripples: [], permissionReason: "authored-change",
      body: { family: "command", commands: [{ label: "set score" }], expectedResult: "Scene updated", undoAvailable: true },
      productionPreview: { kind: "scene", before, after: { ...before, version: before.version + 1, score } } },
    status: "pending", preparedAt: "2026-12-07T12:00:00Z", availableDecisions: ["approve", "deny"],
  } as unknown as ConversationActionCard;
  return { ...state, worldChat: { conversationId: card.conversationId, status: "open", initiative: "collaborate", hasMore: false, runStatus: null,
    runStartedAt: null, retrievalUnavailable: false, attachments: [], seq: 3, actions: [card], messages: [], points: [] } } as unknown as ClientState;
}

describe("Arke writes Scores", () => {
  it("starts a new scene's Score with Adapt a chapter, the world's books and their chapters numbered", async () => {
    const state = withBook();
    scene(state).shots = [];
    const m = await mount(state);
    assert.deepEqual(all(m, ".fy-score__start .ui-btn").map((button) => button.textContent), ["Adapt a chapter", "Talk to Arke", "Write screenplay", "Add first shot"]);
    await click(all(m, ".fy-score__start .ui-btn")[0]!);
    assert.equal(q(m, ".fy-score__menuhead")?.textContent, "The Tide · the book");
    assert.deepEqual(all(m, ".fy-score__menurow").map((row) => row.textContent), ["1Salt", "2Neap"]);
    await click(all(m, ".fy-score__menurow")[1]!);
    assert.equal(q(m, ".fy-score__menu"), null, "the menu closes on a choice, and the ask goes to Arke");
    assert.equal(q(m, '[data-testid="scene-workspace"]')?.dataset.dock, "true", "where the dock is open to answer it");
  });

  it("offers no chapters where the world has no book, and Talk to Arke leads", async () => {
    const state = structuredClone(FIXTURE_STATE);
    scene(state).shots = [];
    const m = await mount(state);
    assert.deepEqual(all(m, ".fy-score__start .ui-btn").map((button) => button.textContent), ["Talk to Arke", "Write screenplay", "Add first shot"]);
  });

  it("draws Arke's Score where it would stand, dashed, until its card is decided", async () => {
    const score = { beats: [{ id: "bt_rail", from: "blk_rail", name: "The verse", turn: "doubt → dread", feel: "held breath" }] };
    const m = await mount(pending(scripted(structuredClone(FIXTURE_STATE)), score));
    const read = q(m, '[data-testid="scene-score"]')!;
    assert.equal(read.dataset.proposed, "true");
    assert.equal(q(m, ".fy-score__turn")?.textContent, "doubt → dread", "the proposal's beats, read as the Score");
    await click(all(m, '[aria-label="Score view"] button').find((button) => button.textContent === "Direct")!);
    assert.match(q(m, ".fy-score__proposed")?.textContent ?? "", /Proposed · Arke/);
    assert.equal(q(m, ".fy-score__lanes")?.dataset.proposed, "true");
    assert.equal((q(m, ".fy-score__intenttext") as HTMLButtonElement).disabled, true, "nothing is written over a proposal");
  });

  it("follows a card that would clear the Score as it comes and goes (codex on PR 3530)", async () => {
    const kept = scripted(structuredClone(FIXTURE_STATE), { beats: [{ id: "bt_rail", from: "blk_rail", name: "The verse", turn: "doubt → dread" }] });
    const m = await mount(pending(kept, undefined));
    assert.equal(q(m, ".fy-score__turn") === null, true, "the card would leave no turn");
    await act(async () => __setStateForTest(kept));
    assert.equal(q(m, ".fy-score__turn")?.textContent, "doubt → dread", "denied, the Score as it stands is back");
  });

  it("asks Arke to score a beat from its intent, from the beat's head", async () => {
    const m = await mount(scripted(structuredClone(FIXTURE_STATE), { beats: [{ id: "bt_rail", from: "blk_rail", intent: "She hears it and will not say so." }] }));
    await click(all(m, '[aria-label="Score view"] button').find((button) => button.textContent === "Direct")!);
    await click(q(m, '[aria-label="Score it with Arke"]')!);
    assert.equal(q(m, '[data-testid="scene-workspace"]')?.dataset.dock, "true");
  });
});
