import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import type { ClientMessage, ClientState, SceneRecord } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * The Score's Direct view (design turn 292b, epic 3511 slice 3): one beat on its clock, every lane
 * on one ruler, a chosen line's staves under it, the locks and nots as chips; written back to the
 * scene's Score.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1280, innerHeight: 800 });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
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
const byText = (m: Mounted, selector: string, text: string) => all(m, selector).find((element) => element.textContent === text)!;
const click = async (element: HTMLElement) => { await act(async () => element.click()); };
/** A blur as React hears it: linkedom does not dispatch focus events to React's root. */
const blurWith = async (element: HTMLElement, value: string) => {
  const key = Object.keys(element).find((candidate) => candidate.startsWith("__reactProps$"))!;
  const props = (element as unknown as Record<string, { onBlur: (event: { currentTarget: { value: string } }) => void }>)[key]!;
  await act(async () => props.onBlur({ currentTarget: { value } }));
};

/** The fixture's scene as the creek's beat might score it: a script, its shots, and a Score. */
function scored(score?: SceneRecord["score"]): ClientState {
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
  if (score !== undefined) scene.score = score;
  return state;
}

const SCORE: SceneRecord["score"] = {
  people: { "maren-kest": { want: "to be wrong", hide: "that she heard it first" } },
  beats: [{ id: "bt_rail", from: "blk_rail", name: "The verse", turn: "doubt → dread", feel: "held breath", tempo: "slow", tell: "her grip on the rail",
    intent: "She hears it and will not say so.", nots: ["a look to camera"] }],
  lines: {
    blk_verse: { playing: "to deny it", body: "the grip tightens on the last word", eyes: "on the water", listener: "the lamps answer",
      looks: [{ who: "maren-kest", at: "the water" }, { who: "maren-kest", at: "the lamps", atSec: 1, glance: true }] },
  },
  locks: [{ kind: "light", text: "The lamps the only light" }, { kind: "sides", text: "The sea on her left" }],
  sound: { bed: "water against the hull", cues: [{ blockId: "blk_lamps", text: "bells" }] },
};

describe("the Score's Direct view", () => {
  it("opens from Read · Direct, and draws one beat: its head, its people, its intent and every lane on one ruler", async () => {
    const m = await mount(scored(SCORE));
    await click(byText(m, '[aria-label="Score view"] button', "Direct"));
    assert.equal(q(m, '[data-testid="scene-score"]')?.dataset.view, "direct");
    assert.equal(q(m, ".fy-score__dname")?.textContent, "The verse");
    assert.equal(q(m, ".fy-score__turn")?.textContent, "doubt → dread");
    assert.equal(q(m, ".fy-score__tempo")?.textContent, "Slow");
    assert.equal(all(m, ".fy-score__tempo i[data-on]").length, 1, "slow is one bar of four");
    assert.equal(q(m, ".fy-score__len")?.textContent, "10 s", "the beat's shots, end to end");
    assert.match(q(m, ".fy-score__person")?.textContent ?? "", /wants to be wrong.*hides that she heard it first/);
    assert.match(q(m, ".fy-score__tell")?.textContent ?? "", /her grip on the rail/);
    assert.equal(q(m, ".fy-score__intenttext")?.textContent, "She hears it and will not say so.");
    assert.deepEqual(all(m, ".fy-score__clip b").map((letter) => letter.textContent), ["A", "B"], "the cut, set-up by set-up");
    assert.equal(all(m, ".fy-score__block").length, 3, "each line a block on the clock");
    assert.equal(q(m, ".fy-score__glance")?.textContent, "↑ the lamps", "a glance marked above its person's lane");
    assert.equal(q(m, ".fy-score__cue")?.textContent, "bells");
    assert.deepEqual(all(m, ".fy-score__lock").map((lock) => lock.textContent), ["The lamps the only light", "The sea on her left"]);
    assert.deepEqual(all(m, ".fy-score__not").map((not) => not.textContent), ["a look to camera"]);
  });

  it("opens a chosen line's staves, the first spoken line until one is chosen", async () => {
    const m = await mount(scored(SCORE));
    await click(byText(m, '[aria-label="Score view"] button', "Direct"));
    assert.equal(q(m, ".fy-score__detailwords")?.textContent, "The verse, under the water.");
    assert.deepEqual(all(m, ".fy-score__stave").map((stave) => [stave.querySelector("dt")?.textContent, stave.querySelector("dd")?.textContent]), [
      ["Playing", "to deny it"], ["Body", "the grip tightens on the last word"], ["Eyes", "on the water"], ["Listener", "the lamps answer"],
    ]);
    await click(byText(m, ".fy-score__block", "The lamps flare and settle."));
    assert.equal(q(m, ".fy-score__detailact")?.textContent, "The lamps flare and settle.");
    assert.equal(all(m, ".fy-score__stave dt").map((dt) => dt.textContent).includes("Playing"), false, "an action is not played to anyone");
  });

  it("writes a stave to the scene's Score, null to clear", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const m = await mount(scored(SCORE));
    await click(byText(m, '[aria-label="Score view"] button', "Direct"));
    await click(all(m, ".fy-score__stavetext")[0]!);
    await blurWith(q(m, ".fy-score__staveedit")!, "to deny it to herself");
    const command = sent.findLast((message) => message.kind === "scene-command") as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.deepEqual(command.command, { kind: "set-score", score: { lines: { blk_verse: { playing: "to deny it to herself" } } } });
  });

  it("records a beat read from the boards the first time its intent is written, from its first line", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const m = await mount(scored());
    await click(byText(m, '[aria-label="Score view"] button', "Direct"));
    assert.equal(q(m, ".fy-score__intenttext")?.textContent, "What should this moment feel like?");
    await click(q(m, ".fy-score__intenttext")!);
    await blurWith(q(m, ".fy-score__intentedit")!, "Dread, held under.");
    const command = sent.findLast((message) => message.kind === "scene-command") as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.command.kind, "set-score");
    const beats = (command.command as { score: { beats: Record<string, unknown> } }).score.beats;
    const [id, change] = Object.entries(beats)[0]!;
    assert.match(id, /^bt_/);
    assert.deepEqual(change, { from: "blk_rail", intent: "Dread, held under." });
  });

  it("shows each person the beat names, though no shot casts them yet (codex on PR 3518)", async () => {
    const state = scored({ people: { "maren-kest": { want: "to be wrong" } } });
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    scene.shots = [];
    delete (scene as { cast?: unknown }).cast;
    const m = await mount(state);
    await click(byText(m, '[aria-label="Score view"] button', "Direct"));
    assert.match(q(m, ".fy-score__person")?.textContent ?? "", /wants to be wrong/);
  });

  it("steps between beats, and a beat chosen in Read opens on its clock", async () => {
    const m = await mount(scored({ beats: [{ id: "bt_rail", from: "blk_rail", name: "The verse" }, { id: "bt_lamps", from: "blk_lamps", name: "The lamps answer" }] }));
    await click(q(m, '[aria-label="Direct beat 2"]')!);
    assert.equal(q(m, ".fy-score__dname")?.textContent, "The lamps answer");
    await click(q(m, '[aria-label="Beat before"]')!);
    assert.equal(q(m, ".fy-score__dname")?.textContent, "The verse");
    assert.equal((q(m, '[aria-label="Beat before"]') as HTMLButtonElement).disabled, true);
  });
});
