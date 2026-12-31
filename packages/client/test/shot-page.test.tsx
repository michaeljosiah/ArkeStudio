import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, useLocation } from "react-router";
import { deleteShot, insertShot, orderedShots, type ClientMessage, type ClientState } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { __applyEventForTest, __connectionStatusForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { openScenesOnStoryboard } from "./scene-opens-on-storyboard.js";

/**
 * The shot as a page (design turn 145, 145b–145e): the route 97's Advanced sheet used, now the
 * shot's home — the filmstrip, Shot · Stage, the frame whole beside the eight sections, and the
 * dock about the shot. Same harness as scene-workspace.test.tsx.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
openScenesOnStoryboard(dom.window);
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), {
  pause() {},
  play: () => Promise.resolve(),
});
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
const SHOT_PATH = `${SCENE_PATH}/shots/sh_12`;

interface Mounted {
  container: HTMLElement;
  root: Root;
}

const open: Mounted[] = [];

/** Where the router is, for the tests that care what the address says. */
let where = "";
function Where() {
  const location = useLocation();
  where = `${location.pathname}${location.search}`;
  return null;
}

async function mountState(state: ClientState = FIXTURE_STATE, path = SHOT_PATH): Promise<Mounted> {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(state);
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <App />
      </MemoryRouter>,
    );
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
  __connectionStatusForTest("closed");
});

function capture(sent: ClientMessage[]): ArkeBridge {
  return {
    appVersion: "test",
    platform: "test",
    connect: () => {},
    subscribe: () => {},
    send: (json: string) => sent.push(JSON.parse(json) as ClientMessage),
  } as unknown as ArkeBridge;
}

const q = (m: Mounted, selector: string): HTMLElement | null =>
  m.container.querySelector(selector) as HTMLElement | null;
const all = (m: Mounted, selector: string): HTMLElement[] =>
  [...m.container.querySelectorAll(selector)] as unknown as HTMLElement[];
const click = async (element: HTMLElement): Promise<void> => {
  await act(async () => element.click());
};
const buttons = (scope: Element): HTMLButtonElement[] =>
  [...scope.querySelectorAll("button")] as unknown as HTMLButtonElement[];
const byText = (scope: Element, text: string): HTMLButtonElement =>
  buttons(scope).find((button) => button.textContent?.trim() === text)!;
const props = <T,>(element: Element): T => {
  const key = Object.keys(element).find((candidate) => candidate.startsWith("__reactProps$"))!;
  return (element as unknown as Record<string, T>)[key]!;
};
const chooseOption = async (element: HTMLElement, value: string): Promise<void> => {
  await act(async () => props<{ onChange: (event: { target: { value: string } }) => void }>(element).onChange({ target: { value } }));
};
/** A checkbox's change as React hands it on: linkedom's click does not flip checked first. */
const tick = async (input: HTMLInputElement, checked: boolean): Promise<void> => {
  await act(async () => props<{ onChange: (event: { target: { checked: boolean } }) => void }>(input).onChange({ target: { checked } }));
};
const blurInput = async (input: HTMLInputElement, value: string): Promise<void> => {
  await act(async () => {
    input.value = value;
    props<{ onBlur?: (event: { currentTarget: HTMLInputElement }) => void }>(input).onBlur?.({ currentTarget: input });
  });
};
const commands = (sent: ClientMessage[]) =>
  sent.filter((message): message is Extract<ClientMessage, { kind: "scene-command" }> => message.kind === "scene-command").map((message) => message.command);

type SceneShape = {
  version: number;
  defaults?: Record<string, string>;
  shots: Array<{ id: string; number: number; title: string; description: string; durationSec: number; framing?: Record<string, string>; promptOverride?: { text: string; capability?: "image" | "video"; sheetVersions: Record<string, never> }; notes?: string; staging?: unknown }>;
};

/** The fixture with one attended scene-edit proposal staged over sc_04, drafted by `mutate`. */
function withProposal(mutate: (accepted: Parameters<typeof insertShot>[0]) => ReturnType<typeof insertShot>): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  const accepted = production.scenes.find((candidate) => candidate.id === "sc_04")!;
  const path = "productions/saltlight/scenes/04-the-verse-rises.json";
  state.world!.proposals = [{
    proposal: {
      id: "pr_01J8H0000000000000000000Q2",
      kind: "scene-edit",
      summary: "A change to scene 4",
      targets: [{ path, baseVersion: accepted.version, baseHash: `sha256:${"a".repeat(64)}` }],
      baseCanonRevision: 42,
      reservedCanonIds: [],
      source: "chat:scene",
      decision: { mode: "attended", owner: { kind: "proposal-conversation", surface: "scene-workspace", targetPath: path } },
      created: "2026-08-30T12:00:00Z",
      draftRevision: 1,
    },
    ripple: null,
    scenes: { [path]: mutate(accepted) },
  }] as never;
  return state;
}

function sceneOf(state: ClientState): SceneShape {
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  return production.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as SceneShape;
}

describe("the shot page (design turn 145)", () => {
  it("holds the shot: the breadcrumb to the scene, the title, the filmstrip, Shot · Direction · Stage, the sections in order, and the dock about the shot", async () => {
    const mounted = await mountState();
    const page = q(mounted, '[data-testid="shot-page"]')!;
    assert.ok(page, "the route lands on the page, not the old sheet");
    assert.equal(page.querySelector(".fy-shot__crumb")?.textContent, "Scene 4 · The verse rises", "the breadcrumb ends on the scene");
    assert.equal(page.querySelector(".fy-sw__breadcrumb")?.textContent, "Saltlight \u00a0/\u00a0 Scene 4 · The verse rises", "levels part on slashes; the dot is the scene's own (turn 139)");
    assert.match(page.querySelector("h1")?.textContent ?? "", /^Shot 12 · Maren at the rail, listening/);
    const thumbs = all(mounted, ".fy-shot__thumb");
    assert.deepEqual(thumbs.map((thumb) => thumb.getAttribute("aria-label")), ["Shot 12 · Maren at the rail, listening", "Shot 13 · The lamps answer"]);
    assert.equal(thumbs[0]!.getAttribute("aria-current"), "true", "the open shot is ringed");
    assert.equal(q(mounted, ".fy-shot__count")?.textContent, "Shot 1 of 2");
    // A film's shot is directed in the Score's form between its fields and its Stage (turn 292g).
    assert.deepEqual(all(mounted, ".fy-sw__tab").map((tab) => tab.textContent), ["Shot", "Direction", "Stage"]);
    assert.equal(q(mounted, '.fy-sw__tab[data-on="true"]')?.textContent, "Shot");
    // Turn 145's eight, and Performance above Notes (issue 3449): how the shot is acted, beside its script.
    assert.deepEqual(
      all(mounted, ".fy-shot__fields > section").map((section) => section.querySelector(".fy-shot__sectionname")?.textContent),
      ["Script", "Frame prompt", "Performance", "Notes", "Camera", "Timing", "Continuity", "Sound", "Props"],
    );
    assert.equal(q(mounted, ".fy-shot__state")?.textContent, "Clip accepted", "shot 12 is rendered: an accepted clip, so no frame is asked for");
    assert.equal(q(mounted, ".fy-sw__actions .ui-btn")?.textContent, "Generate frame", "and the primary still offers a frame of its own");
    assert.match(q(mounted, ".fy-arke")?.textContent ?? "", /Arke · Shot 12/);
    assert.equal(q(mounted, ".fy-sw__back")?.textContent?.trim(), "Back to scene →");
    assert.equal(q(mounted, ".fy-swstage__head"), null, "no stepper line: the filmstrip steps");
  });

  it("a shot with no frame says so, offers Generate frame, and reads the scene's camera until set", async () => {
    const mounted = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_13`);
    assert.equal(q(mounted, ".fy-shot__state")?.textContent, "Needs frame");
    assert.equal(q(mounted, ".fy-sw__actions .ui-btn")?.textContent, "Generate frame");
    assert.equal(q(mounted, '.fy-shot__frame[data-empty="true"]') !== null, true, "the dashed slot at the frame's size");
    const size = q(mounted, 'select[aria-label="Shot size"]') as HTMLSelectElement | null;
    assert.equal(size?.value, "", "nothing set on the shot");
    assert.equal(size?.querySelector("option")?.textContent, "from scene");
    assert.equal(q(mounted, '.fy-shot__field[data-own]'), null, "no field carries the override dot");
  });

  it("the Stage's head and the filmstrip both step between shots and keep the view", async () => {
    const mounted = await mountState(FIXTURE_STATE, `${SHOT_PATH}?view=stage`);
    assert.equal(q(mounted, '.fy-sw__tab[data-on="true"]')?.textContent, "Stage");
    assert.ok(q(mounted, '[data-testid="workspace-stage"]'), "the Stage is the page's second view");
    await click(q(mounted, '.fy-swstage__step[aria-label="Next shot"]')!);
    assert.equal(q(mounted, ".fy-swstage__head > strong")?.textContent, "Shot 13");
    assert.equal(q(mounted, '.fy-sw__tab[data-on="true"]')?.textContent, "Stage", "stepping keeps the view");
    assert.match(where, /view=stage/);
    await click(byText(q(mounted, ".fy-sw__tabs")!, "Shot"));
    assert.equal((q(mounted, '.fy-shot__step[aria-label="Next shot"]') as HTMLButtonElement).disabled, true, "the last shot has no next");
    const strip = q(mounted, ".fy-shot__strip")!;
    const left = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(left, "key", { value: "ArrowLeft" });
    await act(async () => strip.dispatchEvent(left));
    assert.match(q(mounted, "h1")?.textContent ?? "", /^Shot 12/);
    await click(q(mounted, ".fy-shot__thumbs li:last-child .fy-shot__thumb")!);
    assert.match(q(mounted, "h1")?.textContent ?? "", /^Shot 13/);
  });

  it("camera fields say where their value comes from: a scene default reads as from scene, a shot's own carries the dot", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    sceneOf(state).defaults = { size: "Wide" };
    sceneOf(state).shots[0]!.framing = { lens: "50mm" };
    const mounted = await mountState(state);
    const size = q(mounted, 'select[aria-label="Shot size"]') as HTMLSelectElement;
    assert.equal(size.querySelector("option")?.textContent, "Wide · from scene");
    assert.equal(size.value, "");
    const lens = q(mounted, 'select[aria-label="Shot lens"]') as HTMLSelectElement;
    assert.equal(lens.value, "50mm");
    assert.equal(lens.closest(".fy-shot__field")?.getAttribute("data-own"), "true");
    assert.equal(lens.closest(".fy-shot__field")?.querySelector(".fy-shot__dot")?.getAttribute("title"), "overrides the scene");
  });

  it("the first shot's continuity switches are inert; the second's name the shot before", async () => {
    const first = await mountState();
    const switches = all(first, ".fy-shot__check");
    // And, since issue 3453, that the cut into it jumps in time or place.
    assert.deepEqual(switches.map((label) => label.textContent), ["Opens on the previous shot’s last frame", "Continues the previous shot", "Jumps in time or place"]);
    assert.ok(switches.every((label) => (label.querySelector("input") as HTMLInputElement).disabled));
    await act(async () => first.root.unmount());
    first.container.remove();
    open.splice(open.indexOf(first), 1);
    const second = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_13`);
    const later = all(second, ".fy-shot__check");
    assert.deepEqual(later.map((label) => label.textContent), ["Opens on shot 12’s last frame", "Continues shot 12", "Jumps from shot 12 in time or place"]);
    assert.ok(later.every((label) => !(label.querySelector("input") as HTMLInputElement).disabled));
  });

  it("Rebuild is offered only once there is something behind it, and an authored prompt says so", async () => {
    const plain = await mountState();
    const rebuild = byText(plain.container, "Rebuild");
    assert.equal(rebuild.getAttribute("title"), "Rebuild from the script, references and camera");
    assert.equal(rebuild.disabled, true, "nothing to rebuild while the prompt is the assembled one");
    assert.equal(q(plain, ".fy-shot__tag"), null);
    await act(async () => plain.root.unmount());
    plain.container.remove();
    open.splice(open.indexOf(plain), 1);
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    sceneOf(state).shots[0]!.promptOverride = { text: "A hand-written prompt", capability: "image", sheetVersions: {} };
    const authored = await mountState(state);
    assert.equal(byText(authored.container, "Rebuild").disabled, false, "a stored override is something to rebuild from");
    assert.equal(q(authored, ".fy-shot__tag")?.textContent, "Authored");
    assert.equal((q(authored, 'textarea[aria-label="Frame prompt for shot 12"]') as HTMLTextAreaElement).value, "A hand-written prompt");
    assert.equal(byText(authored.container, "View full prompt").getAttribute("aria-pressed"), "false");
    await click(byText(authored.container, "View full prompt"));
    assert.equal(q(authored, ".fy-shot__prompt")?.getAttribute("data-whole"), "true");
  });

  for (const capability of ["video", undefined] as const) it(`the frame editor preserves a ${capability ?? "legacy"} video-compatible override`, async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const override = { text: "Authored camera motion", ...(capability ? { capability } : {}), sheetVersions: {} };
    sceneOf(state).shots[0]!.promptOverride = override;
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    const card = q(mounted, '.fy-shot__section[aria-label="Frame prompt"]')!;
    const textarea = card.querySelector("textarea") as HTMLTextAreaElement;
    assert.equal(textarea.disabled, true);
    if (capability) assert.notEqual(textarea.value, override.text);
    assert.equal(byText(card, "Rebuild").disabled, true);
    await click(byText(card, "Rebuild"));
    await act(async () => card.dispatchEvent(new dom.window.Event("focusout", { bubbles: true })));
    assert.deepEqual(commands(sent), []);
    assert.deepEqual(sceneOf(state).shots[0]!.promptOverride, override);
  });

  it("opens the desktop frame picker from the shot page without a renderer path (#3821)", async t => {
    const sent: ClientMessage[] = [];
    const bridge = capture(sent);
    Object.assign(dom.window, { arke: bridge });
    t.after(() => { Reflect.deleteProperty(dom.window, "arke"); });
    __setBridgeForTest(bridge);
    __connectionStatusForTest("open");
    const mounted = await mountState();
    await click(all(mounted, ".fy-swrow__frameactions > button").at(-1)!);
    const upload = [...dom.document.querySelectorAll<HTMLButtonElement>("button")]
      .find(button => /^(Upload|Replace) frame$/.test(button.textContent!));
    assert.ok(upload && !upload.disabled);
    await click(upload);
    const picks = sent.filter(item => item.kind === "import-shot-frame");
    assert.deepEqual(picks, [{ kind: "import-shot-frame", worldId: FIXTURE_WORLD_ID, productionId: "saltlight",
      shotId: "sh_12", requestId: picks[0]?.requestId }]);
  });

  it("rebuilds a dirty prompt without saving the draft first, and a blur out of the card writes it", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    sceneOf(state).shots[0]!.promptOverride = { text: "A hand-written prompt", capability: "image", sheetVersions: {} };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    const card = q(mounted, '.fy-shot__section[aria-label="Frame prompt"]')!;
    const textarea = card.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      textarea.value = "A dirty draft that must not land";
      props<{ onChange: (event: { target: HTMLTextAreaElement }) => void }>(textarea).onChange({ target: textarea });
    });
    const rebuild = byText(card, "Rebuild");
    const movingInside = new dom.window.Event("focusout", { bubbles: true });
    Object.defineProperty(movingInside, "relatedTarget", { value: rebuild });
    await act(async () => card.dispatchEvent(movingInside));
    assert.equal(commands(sent).length, 0, "moving from the prompt to Rebuild does not commit the draft");
    await click(rebuild);
    assert.deepEqual(commands(sent), [{ kind: "set-prompt-override", shotId: "sh_12", text: null, capability: "image" }]);
    assert.notEqual(textarea.value, "A dirty draft that must not land");
    assert.notEqual(textarea.value, "A hand-written prompt", "the assembled prompt is visible while the clear is pending");
  });

  it("a blur out of the prompt's card writes the draft as the override, and the same words as the assembled prompt write none", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState();
    const card = q(mounted, '.fy-shot__section[aria-label="Frame prompt"]')!;
    const textarea = card.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      textarea.value = "Maren at the rail, the lamp behind her.";
      props<{ onChange: (event: { target: HTMLTextAreaElement }) => void }>(textarea).onChange({ target: textarea });
    });
    await act(async () => card.dispatchEvent(new dom.window.Event("focusout", { bubbles: true })));
    assert.deepEqual(commands(sent), [{ kind: "set-prompt-override", shotId: "sh_12", text: "Maren at the rail, the lamp behind her.", capability: "image" }]);
    assert.equal(textarea.value, "Maren at the rail, the lamp behind her.", "the draft stays on screen while the write is in flight");
  });

  it("the reference chips say what a character brings: voice · look where she speaks, look where only cited, nothing for the place; the door opens the dialog (SPEC-044 R-22)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    state.world!.sheets.push({ id: "bray-half-hitch", type: "character", name: "Bray Half-Hitch", version: 2, status: "draft", canonRules: [], links: [], created: "2026-05-02", updated: "2026-05-02", sections: [] } as never);
    sceneOf(state).shots[1]!.description += " @bray-half-hitch on the stair";
    const words = (m: Mounted) => all(m, ".fy-shot__ref").map((chip) => chip.querySelector(".fy-shot__refwords")?.textContent ?? null);
    const later = await mountState(state, `${SCENE_PATH}/shots/sh_13`);
    assert.deepEqual(words(later), ["look"], "cited in shot 13, silent there");
    await act(async () => later.root.unmount());
    later.container.remove();
    open.splice(open.indexOf(later), 1);
    const first = await mountState(state);
    assert.match(q(first, ".fy-shot__refs")?.textContent ?? "", /Maren Kest.*The Vigil/);
    assert.deepEqual(words(first), ["voice · look", null], "she speaks in shot 12 and is cited; the place brings no words");
    assert.equal(q(first, ".fy-shot__ref--door")?.getAttribute("aria-haspopup"), "dialog");
    await click(q(first, ".fy-shot__ref--door")!);
    assert.equal(q(first, ".fy-chardialog")?.getAttribute("aria-label"), "Maren Kest in scene 4");
  });

  it("a cited person's chip picks what they wear in this shot, from their costume looks (issue 3178)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const kit = state.world!.referenceKits.find((candidate) => candidate.sheetId === "maren-kest")!;
    kit.looks = [
      { id: "council-coat", file: "looks/council-coat.png", kind: "costume", name: "Council coat", prompt: "Formal council coat", acceptedAt: "2026-07-14T09:00:00Z", attachedTo: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" } },
      { id: "storm-oilskin", file: "looks/storm-oilskin.png", kind: "costume", name: "Storm oilskin", prompt: "Oilskin", acceptedAt: "2026-07-15T09:00:00Z" },
      { id: "after-the-verse", file: "looks/after.png", kind: "condition-age", prompt: "After the verse", acceptedAt: "2026-07-16T09:00:00Z" },
    ];
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    const picker = q(mounted, 'select[aria-label="Maren Kest\'s look"]')!;
    assert.ok(picker, "the chip carries a picker beside it");
    assert.deepEqual([...picker.querySelectorAll("option")].map((option) => option.textContent), ["Council coat · scene", "Storm oilskin", "Council coat"],
      "what she wears without a choice comes first, named by where it is from; then her costumes, newest first");
    assert.equal(q(mounted, 'select[aria-label="The Vigil\'s look"]'), null, "a place has no wardrobe");
    await chooseOption(picker, "storm-oilskin");
    assert.deepEqual(commands(sent).at(-1), { kind: "edit-shot", shotId: "sh_12", change: { looks: [{ sheetId: "maren-kest", lookId: "storm-oilskin" }] } });

    await act(async () => mounted.root.unmount());
    mounted.container.remove();
    open.splice(open.indexOf(mounted), 1);
    // A choice already made, and one whose look has since left the kit.
    const chosen = structuredClone(state);
    (sceneOf(chosen).shots[0] as { looks?: unknown }).looks = [{ sheetId: "maren-kest", lookId: "gone" }];
    const again = await mountState(chosen);
    const held = q(again, 'select[aria-label="Maren Kest\'s look"]') as HTMLSelectElement;
    assert.equal(held.querySelector('option[value="gone"]')?.textContent, "Look missing");
    await chooseOption(held, "");
    assert.deepEqual(commands(sent).at(-1), { kind: "edit-shot", shotId: "sh_12", change: {}, clear: ["looks"] }, "back to the scene's look clears the field");
  });

  it("a place's chip picks which of its views the shot is seen from (issue 3367)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const view = (id: string, name: string, at: string, status: "active" | "superseded" = "active") => ({
      id, name, file: `takes/${id}/view.png`, sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 2, artDirectionVersion: 1, acceptedAt: at, status,
    });
    state.world!.referenceKits.push({
      sheetId: "the-vigil",
      tiles: [],
      compilations: [],
      locationViews: [
        view("lv_stair", "From the stair", "2026-07-01T09:00:00Z"),
        view("lv_rail", "From the rail", "2026-07-02T09:00:00Z"),
        view("lv_old", "Old rail", "2026-06-01T09:00:00Z", "superseded"),
      ],
      establishingViewId: "lv_stair",
    });
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    const picker = q(mounted, 'select[aria-label="The Vigil\'s view"]')!;
    assert.ok(picker, "the cited place's chip carries a picker beside it");
    assert.deepEqual([...picker.querySelectorAll("option")].map((option) => option.textContent), ["From the stair · establishing", "From the stair", "From the rail"],
      "what the shot is sent with without a choice comes first; then the place's views in panel order");
    await chooseOption(picker, "lv_rail");
    assert.deepEqual(commands(sent).at(-1), { kind: "edit-shot", shotId: "sh_12", change: { view: { location: "the-vigil", viewId: "lv_rail" } } });

    await act(async () => mounted.root.unmount());
    mounted.container.remove();
    open.splice(open.indexOf(mounted), 1);
    // Shot 13 cites no place, so it is set in the scene's; its choice has since been replaced.
    const chosen = structuredClone(state);
    (sceneOf(chosen).shots[1] as { view?: unknown }).view = { location: "the-vigil", viewId: "lv_old" };
    const again = await mountState(chosen, `${SCENE_PATH}/shots/sh_13`);
    const held = q(again, 'select[aria-label="The Vigil\'s view"]') as HTMLSelectElement;
    assert.ok(held, "the scene's place, for a shot that cites none, has its own chip and picker");
    assert.equal(held.querySelector('option[value="lv_old"]')?.textContent, "View: Old rail · replaced");
    await chooseOption(held, "");
    assert.deepEqual(commands(sent).at(-1), { kind: "edit-shot", shotId: "sh_13", change: {}, clear: ["view"] }, "back to the place's own view clears the field");
  });

  it("every editor writes one named scene command where it stands", async () => {
    const cases: Array<[string, (m: Mounted) => Promise<void>, unknown]> = [
      ["the script on blur", async (m) => {
        const editor = q(m, 'textarea[aria-label="Script for shot 12"]') as HTMLTextAreaElement;
        await act(async () => {
          editor.value = "@maren-kest lets go of the rail.";
          props<{ onChange: (event: { target: HTMLTextAreaElement }) => void }>(editor).onChange({ target: editor });
        });
        await act(async () => q(m, ".fy-shot__script")!.dispatchEvent(new dom.window.Event("focusout", { bubbles: true })));
      }, { kind: "edit-shot", shotId: "sh_12", change: { description: "@maren-kest lets go of the rail." } }],
      ["a camera select", async (m) => { await chooseOption(q(m, 'select[aria-label="Shot angle"]')!, "Low angle"); },
        { kind: "edit-shot", shotId: "sh_12", change: { framing: { angle: "Low angle" } } }],
      ["the duration stepper", async (m) => { await click(q(m, 'button[aria-label="Longer"]')!); },
        { kind: "edit-shot", shotId: "sh_12", change: { durationSec: 4.5 } }],
      ["a note on blur", async (m) => { await blurInput(q(m, 'textarea[aria-label="Notes for shot 12"]') as unknown as HTMLInputElement, "Hold on her hands."); },
        { kind: "edit-shot", shotId: "sh_12", change: { notes: "Hold on her hands." } }],
      // Issue 3449: how the shot is acted, written where the script is.
      ["its performance on blur", async (m) => { await blurInput(q(m, 'textarea[aria-label="Performance for shot 12"]') as unknown as HTMLInputElement, " She wants to be wrong: her grip eases on \"first\". "); },
        { kind: "edit-shot", shotId: "sh_12", change: { performance: "She wants to be wrong: her grip eases on \"first\"." } }],
      ["keep out of frame", async (m) => { await blurInput(q(m, 'input[aria-label="Keep out of frame"]') as HTMLInputElement, "Modern boats"); },
        { kind: "edit-shot", shotId: "sh_12", change: { continuity: { keepOut: "Modern boats" } } }],
      // Issue 3185: the shot's clip from references, where the production makes them from frames.
      ["the clip select", async (m) => { await chooseOption(q(m, 'select[aria-label="Clip from"]')!, "references"); },
        { kind: "edit-shot", shotId: "sh_12", change: { continuity: { clipsFrom: "references" } } }],
      ["a sound field, keeping the kind", async (m) => { await blurInput(q(m, 'input[aria-label="Sound · ambience"]') as HTMLInputElement, "Water under the boards"); },
        { kind: "edit-shot", shotId: "sh_12", change: { audio: { kind: "vo", speaker: "maren-kest", line: "the verse, under the water", ambience: "Water under the boards" } } }],
      ["the title behind its pencil", async (m) => {
        await click(q(m, 'button[aria-label="Edit title for shot 12"]')!);
        await blurInput(q(m, 'input[aria-label="Title for shot 12"]') as HTMLInputElement, "Maren lets go");
      }, { kind: "edit-shot", shotId: "sh_12", change: { title: "Maren lets go" } }],
    ];
    for (const [name, drive, expected] of cases) {
      const sent: ClientMessage[] = [];
      __setBridgeForTest(capture(sent));
      const mounted = await mountState();
      await drive(mounted);
      assert.deepEqual(commands(sent), [expected], name);
      await act(async () => mounted.root.unmount());
      mounted.container.remove();
      open.splice(open.indexOf(mounted), 1);
    }
  });

  it("shows how the shot is played, writes nothing for the same words, and clears the note when it is emptied (issue 3449)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const note = "She wants to be wrong: her grip eases on \"first\".";
    (sceneOf(state).shots[0] as { performance?: string }).performance = note;
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    const box = q(mounted, 'textarea[aria-label="Performance for shot 12"]') as unknown as HTMLInputElement;
    assert.equal(props<{ value: string }>(box).value, note, "the note the shot holds");
    assert.equal(box.closest("section")?.querySelector(".fy-shot__sectionname")?.textContent, "Performance", "a label, as Notes is");
    await blurInput(box, `  ${note} `);
    assert.deepEqual(commands(sent), [], "the same words write nothing");
    await blurInput(box, "   ");
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_12", change: {}, clear: ["performance"] }]);
    // Shot 13 has none: one empty line, nothing to clear.
    const none = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_13`);
    const empty = q(none, 'textarea[aria-label="Performance for shot 13"]') as unknown as HTMLInputElement;
    assert.equal(props<{ value: string; placeholder: string }>(empty).value, "");
    assert.equal(props<{ placeholder: string }>(empty).placeholder, "How it is played…");
    sent.length = 0;
    await blurInput(empty, "");
    assert.deepEqual(commands(sent), []);
  });

  it("says in Continuity where everyone is as the shot opens and ends, and that the cut into it jumps (issue 3453)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_13`);
    const opens = q(mounted, 'textarea[aria-label="Where everyone is as shot 13 opens"]') as unknown as HTMLInputElement;
    assert.equal(opens.closest("section")?.querySelector(".fy-shot__sectionname")?.textContent, "Continuity", "a row of Continuity, not a card of its own");
    assert.equal(props<{ placeholder: string }>(opens).placeholder, "@name where, holding what");
    await blurInput(opens, " @maren-kest at the rail, the lamp in her hand ");
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_13", change: { whereabouts: { opens: "@maren-kest at the rail, the lamp in her hand" } } }]);
    const jump = (m: Mounted) => all(m, "label").find((label) => label.textContent === "Jumps from shot 12 in time or place")!.querySelector("input") as HTMLInputElement;
    // One command in flight a page: a fresh one for the next.
    const fresh = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_13`);
    sent.length = 0;
    await tick(jump(fresh), true);
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_13", change: { whereabouts: { jump: true } } }]);

    // Each side leaves the other as it is, and the last one taken away clears the field.
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    (sceneOf(state).shots[1] as { whereabouts?: unknown }).whereabouts = { ends: "@maren-kest at the chart table", jump: true };
    const held = await mountState(state, `${SCENE_PATH}/shots/sh_13`);
    assert.equal(props<{ value: string }>(q(held, 'textarea[aria-label="Where everyone is as shot 13 ends"]') as unknown as HTMLInputElement).value, "@maren-kest at the chart table");
    sent.length = 0;
    await tick(jump(held), false);
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_13", change: { whereabouts: { ends: "@maren-kest at the chart table" } } }]);
    const alone = structuredClone(state);
    (sceneOf(alone).shots[1] as { whereabouts?: unknown }).whereabouts = { ends: "@maren-kest at the chart table" };
    const last = await mountState(alone, `${SCENE_PATH}/shots/sh_13`);
    sent.length = 0;
    await blurInput(q(last, 'textarea[aria-label="Where everyone is as shot 13 ends"]') as unknown as HTMLInputElement, "  ");
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_13", change: {}, clear: ["whereabouts"] }]);
    // The scene's first shot has no cut into it to jump.
    assert.equal(all(await mountState(), "label").find((label) => label.textContent === "Jumps in time or place")!.querySelector("input")!.hasAttribute("disabled"), true);
  });

  it("in a production cut to a song, Sings to the song makes the shot's sound the song, and unticking keeps it and opts out (issue 3186)", async () => {
    assert.equal(all(await mountState(), "label").some((label) => label.textContent?.includes("Sings to the song")), false, "no song, no box");
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    state.world!.productions.find((p) => p.meta.id === "saltlight")!.spine = { schemaVersion: 1, revision: 1,
      trackArtifactId: "ar_01J8E0000000000000000000S1", markers: [], anchors: {}, updatedAt: "2026-11-15T10:00:00.000Z" };
    const box = (m: Mounted) => all(m, "label").find((label) => label.textContent?.includes("Sings to the song"))!.querySelector("input") as HTMLInputElement;
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    assert.equal(box(mounted).checked, false, "a voice-over is not sung");
    await tick(box(mounted), true);
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_12",
      change: { audio: { kind: "music", speaker: "maren-kest", line: "the verse, under the water" } } }]);
    const sung = structuredClone(state);
    const shot = sung.world!.productions.find((p) => p.meta.id === "saltlight")!.scenes.flatMap((scene) => orderedShots(scene)).find((s) => s.id === "sh_12")!;
    shot.audio = { kind: "music", speaker: "maren-kest" };
    const singing = await mountState(sung);
    assert.equal(box(singing).checked, true);
    sent.length = 0;
    await tick(box(singing), false);
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_12", change: { audio: { kind: "music", speaker: "maren-kest", lipSync: false } } }]);
  });

  it("the Stage is its own workspace in the page, and leaving it brings the head, filmstrip, footer and dock back (231a)", async () => {
    const mounted = await mountState();
    assert.ok(q(mounted, ".fy-shot__strip") && q(mounted, ".fy-sw__footer"), "the shot view has its filmstrip and footer");
    assert.equal(q(mounted, ".fy-scene-dock-inline")?.hasAttribute("hidden"), false, "and its dock open");
    await click(byText(q(mounted, ".fy-sw__tabs")!, "Stage"));
    assert.equal(q(mounted, '[data-testid="shot-page"]')?.dataset.workspace, "stage");
    for (const away of [".fy-sw__head", ".fy-shot__strip", ".fy-sw__toolbar", ".fy-sw__footer", ".fy-sw__rail"]) assert.equal(q(mounted, away), null, `${away} steps away`);
    assert.equal(q(mounted, ".fy-scene-dock-inline")?.hasAttribute("hidden"), true, "the dock steps away, its conversation still mounted");
    const head = q(mounted, ".fy-swstage__head")!;
    assert.deepEqual([...head.children].map((child) => child.className || child.tagName), [
      "fy-swstage__step", "STRONG", "fy-swstage__step", "fy-swstage__meta", "fy-sw__tabs", "fy-swstage__scope", "fy-swstage__gap", "fy-swstage__version", "fy-swstage__exit",
    ].filter((name) => name !== "fy-swstage__scope" || head.querySelector(".fy-swstage__scope")), "one line: the shot and its arrows, title and length, Shot · Stage, the scope, the version, Full screen");
    assert.ok(head.querySelector('[aria-label="Full screen"]'));
    await click(byText(head, "Shot"));
    assert.equal(q(mounted, '[data-testid="shot-page"]')?.getAttribute("data-workspace"), null);
    assert.ok(q(mounted, ".fy-sw__head") && q(mounted, ".fy-shot__strip") && q(mounted, ".fy-sw__footer"), "leaving the Stage draws them again");
    assert.equal(q(mounted, ".fy-scene-dock-inline")?.hasAttribute("hidden"), false, "with the dock as it was");
  });

  it("the Stage view carries the staging's words on its head, and Back to scene lands on the scene with the shot selected", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    sceneOf(state).shots[0]!.staging = { version: 3, cast: [], sets: [], keys: [{ t: 0, p: [0, 1.5, 4], l: [0, 1, 0] }, { t: 4, p: [0, 1.5, 2], l: [0, 1, 0] }] };
    const mounted = await mountState(state);
    await click(byText(q(mounted, ".fy-sw__tabs")!, "Stage"));
    assert.match(q(mounted, ".fy-swstage__version")?.textContent ?? "", /^v3 · 2 keys · /);
    assert.ok(q(mounted, '.fy-swstage__head [aria-label="Full screen"]'), "full screen from the glyph at the head's end");
    // An arrow on the head's view switch is the page's: it never scrubs the Stage (codex on PR 1899).
    const arrow = async (target: HTMLElement) => {
      const event = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "key", { value: "ArrowRight" });
      await act(async () => target.dispatchEvent(event));
    };
    const playhead = () => q(mounted, '[aria-label="Stage playhead"]')?.getAttribute("aria-valuenow");
    await arrow(byText(q(mounted, ".fy-swstage__head .fy-sw__tabs")!, "Stage"));
    assert.equal(playhead(), "0");
    await arrow(q(mounted, '[aria-label="Stage playhead"]')!);
    assert.notEqual(playhead(), "0", "while the Stage's own controls still step a frame");
    // 231a's line is the plate, the field, the choice and the builds: 144a's disclosure is gone, and
    // a build's account is Arke's notes on the draft bar while it waits (231c).
    assert.equal(q(mounted, ".fy-swstage__inspection"), null);
    await click(byText(q(mounted, ".fy-sw__tabs")!, "Shot"));
    await click(q(mounted, ".fy-sw__back")!);
    const band = q(mounted, '.fy-swrow__band[data-shot-id="sh_12"]');
    assert.ok(q(mounted, '[data-testid="workspace-rows"]'), "back on the scene");
    assert.equal(band?.dataset.selected, "true", "with the shot selected");
  });

  it("a kept build's account is not drawn on the line: Arke's notes go with the draft (231c)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    sceneOf(state).shots[0]!.staging = {
      version: 3, cast: [], sets: [], keys: [{ t: 0, p: [0, 1.5, 4], l: [0, 1, 0] }, { t: 4, p: [0, 1.5, 2], l: [0, 1, 0] }],
      authorship: { model: "claude-opus-5", sourceVersion: 2, assumptions: ["The rail is waist height."], assessment: "Two keys, a slow push toward the rail.", inspectedFrames: 3 },
    };
    const mounted = await mountState(state, `${SHOT_PATH}?view=stage`);
    assert.ok(q(mounted, ".fy-swstage__construction"), "nothing waits, so the line stands");
    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null);
    assert.equal(q(mounted, ".fy-swstage__notesbtn"), null);
    assert.doesNotMatch(q(mounted, '[data-testid="workspace-stage"]')?.textContent ?? "", /a slow push toward the rail|waist height/);
  });

  it("Camera is the nine 145b draws: eight selects and the grade line, no intent field (issue 1114)", async () => {
    const mounted = await mountState();
    const camera = all(mounted, ".fy-shot__fields > section").find((section) => section.querySelector(".fy-shot__sectionname")?.textContent === "Camera")!;
    assert.deepEqual(
      all(mounted, ".fy-shot__camera > .fy-shot__field > span:first-child").map((label) => label.textContent),
      ["size", "angle", "lens", "focus", "movement", "pace", "lighting", "time", "grade"],
    );
    assert.equal(camera.querySelectorAll("select").length, 8);
    assert.equal(camera.querySelector('input[placeholder="How it should feel"]'), null, "14d's intent line is not carried by the turn");
  });

  it("the page's script reads a mention as its name until written in (issues 1103, 1114)", async () => {
    const mounted = await mountState();
    const under = q(mounted, ".fy-shot__script .fy-bench__briefunder")!;
    assert.equal(under.textContent?.replace("\u200b", ""), "Maren Kest grips the rail of The Vigil.");
    await act(async () => q(mounted, ".fy-shot__script")!.dispatchEvent(new dom.window.Event("focusin", { bubbles: true })));
    assert.equal(under.textContent?.replace("\u200b", ""), "@maren-kest grips the rail of @the-vigil.");
    assert.equal(under.querySelectorAll(".fy-bench__briefchip").length, 2);
  });

  it("Play from here opens the scene's Preview on the shot it names (codex round 1)", async () => {
    const mounted = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_13`);
    await act(async () => { q(mounted, ".fy-shot__menu")!.setAttribute("open", ""); });
    await click(byText(q(mounted, ".fy-shot__menupanel")!, "Play from here"));
    assert.equal(q(mounted, '.fy-sw__tab[data-on="true"]')?.textContent, "Preview");
    assert.equal(q(mounted, '.fy-swpreview__filmstrip [data-current="true"]')?.getAttribute("aria-label"), "Seek to shot 13", "the clock opens at the named shot, not at the scene's start");
  });

  it("Escape restores the title without writing, and Enter writes it once (codex round 1)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState();
    await click(q(mounted, 'button[aria-label="Edit title for shot 12"]')!);
    const input = q(mounted, 'input[aria-label="Title for shot 12"]') as HTMLInputElement;
    await act(async () => {
      input.value = "A title nobody wanted";
      props<{ onChange: (event: { target: HTMLInputElement }) => void }>(input).onChange({ target: input });
    });
    // The unmount blurs the input with its edited value still on the node; the handler is taken
    // before the key, as the browser holds it, since React drops the props on unmount.
    const blur = props<{ onBlur: (event: { currentTarget: HTMLInputElement }) => void }>(input).onBlur;
    const escape = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(escape, "key", { value: "Escape" });
    await act(async () => input.dispatchEvent(escape));
    await act(async () => blur({ currentTarget: input }));
    assert.deepEqual(commands(sent), [], "Escape commits nothing, not even through the blur that follows it");
    assert.equal(q(mounted, 'input[aria-label="Title for shot 12"]'), null);
    await click(q(mounted, 'button[aria-label="Edit title for shot 12"]')!);
    const again = q(mounted, 'input[aria-label="Title for shot 12"]') as HTMLInputElement;
    await act(async () => {
      again.value = "Maren lets go";
      props<{ onChange: (event: { target: HTMLInputElement }) => void }>(again).onChange({ target: again });
    });
    const blurAgain = props<{ onBlur: (event: { currentTarget: HTMLInputElement }) => void }>(again).onBlur;
    const enter = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(enter, "key", { value: "Enter" });
    await act(async () => again.dispatchEvent(enter));
    await act(async () => blurAgain({ currentTarget: again }));
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_12", change: { title: "Maren lets go" } }], "Enter writes once; the blur after it writes nothing");
  });

  it("a generator handoff answered after stepping the filmstrip still opens the session (codex round 1)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    __connectionStatusForTest("open");
    const mounted = await mountState();
    await act(async () => { q(mounted, ".fy-shot__menu")!.setAttribute("open", ""); });
    await click(byText(q(mounted, ".fy-shot__menupanel")!, "Open in generator"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "bench-open-subject" }> => message.kind === "bench-open-subject");
    assert.ok(request, "the request went out");
    await click(q(mounted, '.fy-shot__step[aria-label="Next shot"]')!);
    assert.match(q(mounted, "h1")?.textContent ?? "", /^Shot 13/);
    await act(async () => __applyEventForTest({ type: "bench.subject-opened", at: "2026-09-12T10:00:00.000Z", worldId: FIXTURE_WORLD_ID, requestId: request.requestId, sessionId: "sess_01J8F3K2QW9VZX4N7M0RTYB6HE" }));
    assert.ok(q(mounted, '[data-screen="bench"]'), "the answer opened the session it made");
  });

  it("Play from here is read once and taken out of the address (codex round 2)", async () => {
    const mounted = await mountState(FIXTURE_STATE, `${SCENE_PATH}?shot=sh_13&view=preview`);
    assert.equal(q(mounted, '.fy-sw__tab[data-on="true"]')?.textContent, "Preview");
    assert.doesNotMatch(where, /view=preview/, "the one-shot door is not a bookmark");
    assert.match(where, /shot=sh_13/, "the selection stays in the address");
  });

  it("the lightbox stays open while its arrows walk the scene (codex round 2)", async () => {
    // The fixture's shot 12 has a clip accepted, not a frame; Expand wants a frame, so the frame
    // take stands in as the accepted one here.
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.selections["sh_12"] = { acceptedTakeId: "tk_01J8A0000000000000000000A1" } as never;
    const mounted = await mountState(state);
    await click(q(mounted, 'button[aria-label="Expand image for shot 12"]')!);
    assert.ok(q(mounted, ".fy-swlightbox"), "the lightbox opened on shot 12");
    await click(q(mounted, '.fy-swlightbox [aria-label="Next shot"]')!);
    assert.match(q(mounted, "h1")?.textContent ?? "", /^Shot 13/, "the arrow opened the neighbour's page");
    assert.ok(q(mounted, ".fy-swlightbox"), "and the lightbox is still open on it");
  });

  it("a blur after an Escape-cancelled edit still writes the next rename (codex round 2)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState();
    await click(q(mounted, 'button[aria-label="Edit title for shot 12"]')!);
    const first = q(mounted, 'input[aria-label="Title for shot 12"]') as HTMLInputElement;
    const escape = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(escape, "key", { value: "Escape" });
    // A browser that fires no blur for an input removed in its own key handler leaves the guard
    // set; the next session must start clear.
    await act(async () => first.dispatchEvent(escape));
    await click(q(mounted, 'button[aria-label="Edit title for shot 12"]')!);
    await blurInput(q(mounted, 'input[aria-label="Title for shot 12"]') as HTMLInputElement, "Maren, listening");
    assert.deepEqual(commands(sent), [{ kind: "edit-shot", shotId: "sh_12", change: { title: "Maren, listening" } }]);
  });

  it("a staged proposal reaches the page's dock as the decision it is, and a proposal that removes the routed shot leaves the page on the accepted record (codex round 2)", async () => {
    const added = await mountState(withProposal((accepted) => insertShot(accepted, { at: { after: orderedShots(accepted).at(-1)!.id }, shot: { id: "sh_999", title: "Maren hears it land", description: "She does not move." } })));
    assert.ok(all(added, "button").some((button) => button.textContent === "Accept"), "Accept stands in the dock, as on the scene page");
    assert.match(q(added, '[aria-label="Changes to scene 4"]')?.textContent ?? "", /Maren hears it land/);
    assert.equal(all(added, ".fy-shot__thumb").length, 3, "the filmstrip shows the staged scene");
    assert.equal(q(added, ".fy-sw__save")?.textContent, "Changes awaiting review");
    await act(async () => added.root.unmount());
    added.container.remove();
    open.splice(open.indexOf(added), 1);

    const removed = await mountState(withProposal((accepted) => deleteShot(accepted, { shotId: "sh_12" })));
    assert.match(q(removed, "h1")?.textContent ?? "", /^Shot 12 · Maren at the rail, listening/, "the page reads the accepted record while the proposal removes its shot");
    assert.match(q(removed, ".fy-arke")?.textContent ?? "", /Arke · Shot 12/, "and the dock is about the same shot");
    assert.match(q(removed, '[aria-label="Changes to scene 4"]')?.textContent ?? "", /Maren at the rail, listening/);
    await click(byText(q(removed, ".fy-sw__tabs")!, "Stage"));
    assert.ok(q(removed, '[data-testid="workspace-stage"]'), "the Stage opens");
    assert.equal(q(removed, ".fy-swstage__head > strong")?.textContent, "Shot 12", "on the same shot (codex round 3)");
    assert.equal(q(removed, ".fy-swstage__version")?.textContent, "not staged", "reading shot 12's staging, not the first remaining shot's");
  });

  it("a write sent before a step of the filmstrip is still the one in flight on the next shot (codex round 3)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState();
    await chooseOption(q(mounted, 'select[aria-label="Shot angle"]')!, "Low angle");
    assert.equal(commands(sent).length, 1, "the first edit went out");
    assert.equal(q(mounted, ".fy-sw__save")?.textContent, "Saving…");
    await click(q(mounted, '.fy-shot__step[aria-label="Next shot"]')!);
    assert.match(q(mounted, "h1")?.textContent ?? "", /^Shot 13/);
    assert.equal(q(mounted, ".fy-sw__save")?.textContent, "Saving…", "the step does not forget the write in flight");
    await chooseOption(q(mounted, 'select[aria-label="Shot angle"]')!, "High angle");
    assert.equal(commands(sent).length, 1, "a second command against the same base is refused until the first lands");
    const landed = structuredClone(FIXTURE_STATE) as ClientState;
    sceneOf(landed).version += 1;
    await act(async () => __setStateForTest(landed));
    assert.equal(q(mounted, ".fy-sw__save")?.textContent, "", "the version moving releases the next write");
    await chooseOption(q(mounted, 'select[aria-label="Shot angle"]')!, "High angle");
    assert.equal(commands(sent).length, 2);
  });

  it("a shot that is not in the scene lands on the scene", async () => {
    const mounted = await mountState(FIXTURE_STATE, `${SCENE_PATH}/shots/sh_99`);
    assert.ok(q(mounted, '[data-testid="workspace-rows"]'));
    assert.equal(q(mounted, '[data-testid="shot-page"]'), null);
  });
});
