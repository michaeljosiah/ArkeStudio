import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import type { ClientMessage, ClientState, ConversationActionCard, SceneRecord } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * A shot's Direction (design turn 292g, epic 3511 slice 4): the tab between Shot and Stage, the shot
 * written in the Score's form beside the shot on its clock, its locks, its checks and Make take;
 * Arke's staves in grey until its card is kept.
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
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
});

const SHOT_PATH = `/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes/sc_04/shots/sh_12`;
interface Mounted { container: HTMLElement; root: Root }
const open: Mounted[] = [];

async function mount(state: ClientState, path = `${SHOT_PATH}?view=direction`): Promise<Mounted> {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(state);
    root.render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
  });
  const mounted = { container, root };
  open.push(mounted);
  return mounted;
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

const capture = (sent: ClientMessage[]): ArkeBridge => ({
  appVersion: "test", platform: "test", connect: () => {}, subscribe: () => {},
  send: (json: string) => sent.push(JSON.parse(json) as ClientMessage),
} as unknown as ArkeBridge);
const q = (m: Mounted, selector: string) => m.container.querySelector(selector) as HTMLElement | null;
const all = (m: Mounted, selector: string) => [...m.container.querySelectorAll(selector)] as unknown as HTMLElement[];
const click = async (element: HTMLElement) => { await act(async () => element.click()); };

const LINES: NonNullable<SceneRecord["score"]>["lines"] = {
  blk_rail: { body: "her grip on the rail tightens", eyes: "on the water" },
  blk_verse: { playing: "to deny it", eyes: "on the lamps" },
};

/** The fixture's scene with a script its first shot plays, and a Score for it. */
function scored(score: SceneRecord["score"] = { lines: LINES, beats: [{ id: "bt_verse", from: "blk_rail", name: "The verse", goingIn: "The bells have stopped." }],
  locks: [{ kind: "light", text: "The lamps the only light" }] }): ClientState {
  const state = structuredClone(FIXTURE_STATE);
  const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
  scene.script = { blocks: [
    { id: "blk_rail", kind: "action", text: "@maren-kest grips the rail." },
    { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
    { id: "blk_lamps", kind: "action", text: "The lamps flare and settle." },
  ] };
  const digest = `sha256:${"a".repeat(64)}` as never;
  scene.shots[0]!.covers = [{ blockId: "blk_rail", textDigest: digest }, { blockId: "blk_verse", textDigest: digest }];
  scene.shots[1]!.covers = [{ blockId: "blk_lamps", textDigest: digest }];
  scene.score = score;
  return state;
}

/** Arke's card proposing new staves for the shot's line. */
function proposing(state: ClientState): { state: ClientState; actionId: string } {
  const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes[0]!;
  const after = { ...scene, version: scene.version + 1, score: { ...scene.score, lines: { ...LINES, blk_verse: { playing: "to deny it to herself", eyes: "on the lamps" } } } };
  const actionId = "act_01J8F0000000000000000000A1";
  const card = {
    actionId, conversationId: "cv_01J8F0000000000000000000C1", turnId: "turn_01J8F0000000000000000000T1", worldId: state.world!.meta.worldId,
    productionId: "saltlight", actorId: "local-user", scope: "world", actionKind: "world-chat-production-scene-command",
    authorityKind: "scene-store", cardFamily: "command", targets: [{ kind: "scene", id: scene.id }], payloadDigest: "a".repeat(64),
    baseObservations: [], dependencies: [], createdAt: "2026-12-07T12:00:00Z", authority: { kind: "scene-store", id: "scene" }, authorityRevision: scene.version,
    previewDigest: "b".repeat(64), shown: { title: "Score shot 12", consequence: "Edit scene", affectedTargets: [{ kind: "scene", id: scene.id }],
      ripples: [], permissionReason: "authored-change", body: { family: "command", commands: [{ label: "set score" }], expectedResult: "Scene updated", undoAvailable: true },
      productionPreview: { kind: "scene", before: scene, after } }, status: "pending", preparedAt: "2026-12-07T12:00:00Z", availableDecisions: ["approve", "deny"],
  } as unknown as ConversationActionCard;
  return {
    actionId,
    state: { ...state, worldChat: { conversationId: card.conversationId, status: "open", initiative: "collaborate", hasMore: false, runStatus: null, runStartedAt: null,
      retrievalUnavailable: false, attachments: [], seq: 7, actions: [card], messages: [], points: [] } } as unknown as ClientState,
  };
}

const props = (element: HTMLElement) => (element as unknown as Record<string, Record<string, unknown>>)[Object.keys(element).find((key) => key.startsWith("__reactProps$"))!]!;

describe("a shot's Direction", () => {
  it("keeps a mentioned speaker off screen when the confirmed shot shows only the lamps (#3818)", async () => {
    const state = scored();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    scene.shots[0]!.description = "The lamps as @maren-kest speaks.";
    scene.shots[0]!.visualFacts = { composition: "other", onScreenCharacters: [], confirmedAt: "2026-01-01T00:00:00.000Z" };
    const m = await mount(state);
    const source = q(m, ".fy-direction__source") as HTMLTextAreaElement;
    assert.match(props(source).value as string, /### MAREN · off screen/);
  });

  it("is a film's shot's tab between Shot and Stage", async () => {
    const m = await mount(scored(), SHOT_PATH);
    assert.deepEqual(all(m, ".fy-sw__tab").map((tab) => tab.textContent), ["Shot", "Direction", "Stage"]);
    await click(all(m, ".fy-sw__tab").find((tab) => tab.textContent === "Direction")!);
    assert.ok(q(m, '[data-testid="shot-direction"]'));
  });

  it("heads the document with its set-up and its beat, then the beat's going in", async () => {
    const m = await mount(scored());
    assert.equal(q(m, ".fy-direction__thumb b")?.textContent, "A");
    assert.equal(q(m, ".fy-direction__setup b + span")?.textContent ?? q(m, ".fy-direction__setupwords")?.textContent, "4 s");
    assert.match(q(m, ".fy-direction__beat")?.textContent ?? "", /^1The verse$/);
    assert.equal(q(m, ".fy-direction__going .fy-score__stavetext")?.textContent, "The bells have stopped.");
  });

  it("holds the shot on its clock, its locks, and Make take on its route", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const m = await mount(scored());
    assert.equal(q(m, '[aria-label="This shot"] .fy-direction__boxhead')?.textContent, "This shot4 s");
    assert.equal(all(m, '[aria-label="This shot"] .fy-score__block').length, 2, "its two lines on its clock");
    assert.deepEqual(all(m, '[aria-label="This shot"] .fy-score__lock').map((lock) => lock.textContent), ["The lamps the only light"]);
    const make = all(m, ".fy-direction__makerow button").find((button) => button.textContent?.startsWith("Make take"))!;
    assert.ok(make, "Make take");
    await click(make);
    const opened = sent.find((message) => message.kind === "bench-open-subject") as Extract<ClientMessage, { kind: "bench-open-subject" }> | undefined;
    if (!make.hasAttribute("disabled")) {
      assert.deepEqual(opened?.subject, { kind: "shot", shotId: "sh_12" });
      assert.equal(opened?.mode, "video");
    }
  });

  it("writes what is typed back to the Score when the document is left, as one write", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const m = await mount(scored());
    const source = q(m, ".fy-direction__source") as HTMLTextAreaElement;
    const value = props(source).value as string;
    assert.match(value, /### MAREN · /, "the line's heading names its speaker");
    assert.match(value, /- \*\*Playing\*\* to deny it/);
    const typed = value.replace("- **Playing** to deny it", "- **Playing** to deny it to herself").replace("- **Eyes** on the water\n", "");
    await act(async () => (props(source).onChange as (event: unknown) => void)({ currentTarget: { value: typed } }));
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "nothing is written while typing");
    const doc = q(m, ".fy-direction__doc")!;
    await act(async () => (props(doc).onBlur as (event: unknown) => void)({ currentTarget: { contains: () => false }, relatedTarget: null }));
    const command = sent.findLast((message) => message.kind === "scene-command") as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.deepEqual(command.command, { kind: "set-score", score: { lines: { blk_rail: { eyes: null }, blk_verse: { playing: "to deny it to herself" } } } });
  });

  it("shows Arke's staves in grey, the old struck, until its card is kept", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const { state, actionId } = proposing(scored());
    const m = await mount(state);
    assert.ok(q(m, '[data-testid="direction-proposal"]'), "the proposal stands where the editor was");
    assert.equal(q(m, '[data-stave="old"] s')?.textContent, "to deny it");
    assert.equal(q(m, '[data-stave="ghost"]')?.textContent, "Playingto deny it to herself");
    assert.match(q(m, '[data-testid="page-held-bar"]')?.textContent ?? "", /1 stave changed/);
    await click(all(m, '[data-testid="page-held-bar"] button').find((button) => button.textContent === "Keep")!);
    const decided = sent.findLast((message) => message.kind === "conversation-action-decide") as Extract<ClientMessage, { kind: "conversation-action-decide" }>;
    assert.equal(decided.actionId, actionId);
    assert.equal(decided.decision, "approve");
  });

  it("shows no card of another production's scene of the same id (codex on PR 3520)", async () => {
    const { state } = proposing(scored());
    const card = (state.worldChat as unknown as { actions: Array<{ productionId: string }> }).actions[0]!;
    card.productionId = "another-production";
    const m = await mount(state);
    assert.equal(q(m, '[data-testid="direction-proposal"]') === null, true);
    assert.ok(q(m, ".fy-direction__editor"), "the shot's own document stands");
  });

  it("reads a scene with no script, and writes nothing under lines it cannot keep (codex on PR 3520)", async () => {
    const state = scored();
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    delete (scene as { script?: unknown }).script;
    for (const shot of scene.shots) delete (shot as { covers?: unknown }).covers;
    const m = await mount(state);
    assert.equal(q(m, ".fy-direction__unscripted")?.textContent, "No script yet");
    const source = q(m, ".fy-direction__source")! as unknown as Record<string, { readOnly?: boolean }>;
    assert.equal(source[Object.keys(source).find((key) => key.startsWith("__reactProps$"))!]!.readOnly, true, "its document is read, not written");
  });

  it("brings the shot's newest take back to its rail, its own picture, to accept or retake (turn 292h)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const state = scored();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const first = production.takes.find((take) => take.kind === "clip")!;
    const { media: _media, ...unmade } = first;
    production.takes.push(
      { ...first, id: "tk_01J8F0000000000000000000B3" as never, jobId: "jb_01J8E0000000000000000000J3" as never, dispatchedAt: "2026-07-30T15:00:00Z" },
      // A take still being made has nothing to play or accept: it is not the take come back.
      { ...unmade, id: "tk_01J8F0000000000000000000B4" as never, jobId: "jb_01J8E0000000000000000000J4" as never, dispatchedAt: "2026-07-30T16:00:00Z" },
    );
    const m = await mount(state);
    const take = q(m, '[data-testid="direction-take"]')!;
    assert.match(take.textContent ?? "", /Take 2/);
    assert.match(take.querySelector("img")?.getAttribute("src") ?? "", /tk_01J8F0000000000000000000B3/, "the take's own picture");
    const accept = [...take.querySelectorAll("button")].find((button) => button.textContent === "Accept take") as HTMLElement;
    await click(accept);
    const accepted = sent.findLast((message) => message.kind === "accept-take") as Extract<ClientMessage, { kind: "accept-take" }>;
    assert.equal(accepted.takeId, "tk_01J8F0000000000000000000B3");
    assert.ok([...take.querySelectorAll("button")].some((button) => button.textContent?.startsWith("Retake")), "and Retake beside it");
  });

  it("brings back a board's take, the segment of the board's clip, with the board's picture (codex on PR 3524)", async () => {
    const state = scored();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const first = production.takes.find((take) => take.kind === "clip")!;
    const { media: _media, ...unmade } = first;
    production.takes.push(
      { ...first, id: "tk_01J8F0000000000000000000P1" as never, jobId: "jb_01J8E0000000000000000000P1" as never, coversShots: ["sh_99" as never], media: "board.mp4", dispatchedAt: "2026-07-30T17:00:00Z" },
      { ...unmade, id: "tk_01J8F0000000000000000000S1" as never, jobId: "jb_01J8E0000000000000000000P1" as never, dispatchedAt: "2026-07-30T17:00:01Z",
        segment: { passTakeId: "tk_01J8F0000000000000000000P1", inSec: 0, outSec: 4 } } as never,
    );
    const m = await mount(state);
    const take = q(m, '[data-testid="direction-take"]')!;
    assert.match(take.textContent ?? "", /Take 2/, "the segment is the shot's newest take");
    assert.match(take.querySelector("img")?.getAttribute("src") ?? "", /tk_01J8F0000000000000000000P1/, "its picture is the board clip's");
  });

  it("starts a retake from a note, which stands at the top while Arke's card waits", async () => {
    const m = await mount(scored());
    const form = q(m, ".fy-direction__retake")!;
    const input = form.querySelector("input") as unknown as HTMLInputElement;
    input.value = "the glance comes too late";
    Object.assign(globalThis, { FormData: class { constructor(private readonly target: HTMLElement) {} get(name: string) { return (this.target.querySelector(`[name="${name}"]`) as HTMLInputElement | null)?.value ?? null; } } });
    await act(async () => (props(form).onSubmit as (event: unknown) => void)({ preventDefault: () => {}, currentTarget: form }));
    assert.equal(q(m, '[data-testid="retake-note"] .fy-direction__notetext')?.textContent, "Retake: the glance comes too late");
    assert.equal(q(m, ".fy-direction__retake") === null, true, "the line has become the note");
    // An ask never sent, or answered with no card, is let go of, and the line asks again (codex on PR 3524).
    await click(q(m, ".fy-direction__noteclear")!);
    assert.equal(q(m, '[data-testid="retake-note"]') === null, true);
    assert.ok(q(m, ".fy-direction__retake"), "the line asks for a note again");
  });

  it("opens its beat on the scene's clock from the beat chip", async () => {
    const m = await mount(scored());
    await click(q(m, ".fy-direction__beat")!);
    assert.equal(q(m, '[data-testid="scene-score"]')?.dataset.view, "direct");
    assert.equal(q(m, ".fy-score__dname")?.textContent, "The verse");
  });
});
