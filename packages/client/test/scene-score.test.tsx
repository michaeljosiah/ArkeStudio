import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import { sceneCommandCandidate, SceneCommandSchema, sceneScore, scoreCoverage, sha256Hex, type ClientMessage, type ClientState, type SceneRecord } from "@arke-studio/contracts";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { SceneScoreRead } from "../src/screens/scene-workspace/score.js";
import { App } from "../src/App.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { showPassage } from "./scene-adaptation-fixture.js";

/*
 * The Score tab (design turns 291 and 292, issue 3511): a film's scene opens on its Score, a
 * screenplay with pictures read from what the scene holds, unless the person last chose the
 * Storyboard; a visual novel has no Score.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.defineProperty(dom.HTMLElement.prototype, "innerText", {
  get(this: HTMLElement) { return this.textContent ?? ""; },
  set(this: HTMLElement, value: string) { this.textContent = value; },
  configurable: true,
});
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
const store = new Map<string, string>();
Object.defineProperty(dom.window, "localStorage", {
  configurable: true,
  value: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } },
});

interface Mounted { container: HTMLElement; root: Root }
const open: Mounted[] = [];

async function mount(state: ClientState = FIXTURE_STATE, path = SCENE_PATH): Promise<Mounted> {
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
  store.clear();
  __setStateForTest(FIXTURE_STATE);
  __setBridgeForTest(null);
});

const q = (m: Mounted, selector: string) => m.container.querySelector(selector) as HTMLElement | null;
const all = (m: Mounted, selector: string) => [...m.container.querySelectorAll(selector)] as unknown as HTMLElement[];
const tab = (m: Mounted, name: string) => all(m, ".fy-sw__tab").find((candidate) => candidate.textContent === name)!;
const click = async (element: HTMLElement) => { await act(async () => element.click()); };

function captureCommands() {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({
    appVersion: "test", platform: "test", connect: () => {}, subscribe: () => {},
    send: (json: string) => sent.push(JSON.parse(json) as ClientMessage),
  } as unknown as ArkeBridge);
  return () => sent.filter((message) => message.kind === "scene-command");
}

/** The fixture's scene with the creek's lines: a script, and its shots covering it. */
function withScript(): ClientState {
  const state = structuredClone(FIXTURE_STATE);
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
  scene.script = { blocks: [
    { id: "blk_rail", kind: "action", text: "@maren-kest grips the rail." },
    { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
    { id: "blk_added-hear", kind: "dialogue", speaker: "maren-kest", text: "Do you hear it?" },
    { id: "blk_lamps", kind: "action", text: "The lamps flare and settle." },
  ] };
  const digest = `sha256:${"a".repeat(64)}` as never;
  scene.shots[0]!.covers = [{ blockId: "blk_rail", textDigest: digest }, { blockId: "blk_verse", textDigest: digest }];
  scene.shots[1]!.covers = [{ blockId: "blk_lamps", textDigest: digest }];
  return state;
}

async function openLineEntry(state: ClientState, start = "Shot coverage") {
  const m = await mount(state, SCENE_PATH + "?view=score");
  const button = (label: string) => all(m, ".fy-score button").find(el => el.textContent === label)! as HTMLButtonElement;
  const enter = all(m, "button").find(el => el.textContent === start);
  assert.ok(enter, start);
  await act(async () => { enter.click(); await import("../src/screens/scene-workspace/score-words.js"); });
  const select = async (label: string, value: string) => act(async () => {
    const field = q(m, `.fy-score__words-editor select[aria-label="${label}"]`)!;
    Object.defineProperty(field, "value", { configurable: true, value });
    field.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  const field = () => {
    const node = q(m, ".fy-score__words-editor textarea") as unknown as Record<string, { value: string; onChange(event: { currentTarget: { value: string } }): void }>;
    return node[Object.keys(node).find(key => key.startsWith("__reactProps$"))!]!;
  };
  return { m, button, select, field };
}

describe("the Score tab", () => {
  it("opens coverage on the exact repeated line from the Cut without making a choice (#3819)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    const lines = scene.script!.blocks;
    lines[2]!.text = lines[1]!.text;
    const commands = captureCommands();
    const m = await mount(state, SCENE_PATH + "?view=score&block=" + lines[2]!.id);
    await act(async () => { await import("../src/screens/scene-workspace/coverage-repairs.js"); });
    const target = q(m, `[data-score-block="${lines[2]!.id}"]`)!;
    assert.equal(target.getAttribute("tabindex"), "-1");
    assert.equal(q(m, `[data-score-block="${lines[1]!.id}"]`)!.getAttribute("tabindex"), null);
    assert.match(target.textContent!, /No linked shot/);
    assert.ok(target.querySelector('select[aria-label="Choose a shot for this line"]'));
    await click(all(m, ".fy-score button").find(el => el.textContent === "Shot coverage")!);
    assert.equal(q(m, ".fy-score__coverage"), null);
    assert.deepEqual(commands(), []);
  });

  it("ignores a missing screenplay target instead of opening another line (#3819)", async () => {
    const m = await mount(withScript(), SCENE_PATH + "?view=score&block=blk_absent");
    assert.equal(q(m, ".fy-score__coverage"), null);
    assert.equal(q(m, "[data-score-block][tabindex]"), null);
  });

  it("writes an action and dialogue before the first shot, then keeps both in Read (#3818)", async () => {
    let state = structuredClone(FIXTURE_STATE);
    const film = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    film.meta.kind = "film";
    const scene = film.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    scene.shots = [];
    delete scene.script;
    const commands = captureCommands();
    const { m, button, select, field } = await openLineEntry(state, "Write screenplay");
    for (const [index, text] of ["The boat stops.", "Wait here."].entries()) {
      await click(button(index ? "Add dialogue" : "Add action"));
      assert.equal(q(m, 'select[aria-label="Shot for this line"]'), null);
      await act(async () => field().onChange({ currentTarget: { value: text } }));
      if (index) {
        assert.ok(button("Save words").disabled);
        await select("Who speaks", "maren-kest");
      }
      await click(button("Save words"));
      assert.ok(button("Save words").disabled);
      const command = SceneCommandSchema.parse(commands()[index]!.command);
      assert.deepEqual(command, { kind: "append-script-block", text, ...(index ? { speaker: "maren-kest" } : {}) });
      assert.equal(command.kind, "append-script-block");
      const current = state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
      assert.equal(commands()[index]!.baseVersion, current.version);
      const saved = sceneCommandCandidate(state.world!, "saltlight", current, command);
      state = structuredClone(state);
      state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0] = { ...saved, version: current.version + 1 };
      await act(async () => __setStateForTest(state));
      assert.equal(q(m, ".fy-score__words-editor"), null);
      assert.equal(all(m, '.fy-score__line[data-unmade="true"]').length, index + 1);
      assert.ok(button("Add action"));
    }
    assert.equal(commands().length, 2);
    assert.ok(button("Suggest dialogue shots"));
  });

  it("lets a writer explicitly defer the shot and keeps a draft after an unrelated addition (#3818)", async () => {
    const state = withScript();
    const commands = captureCommands();
    const { m, button, select, field } = await openLineEntry(state);
    await click(button("Add action"));
    const text = "The lamps flare and settle.";
    await act(async () => field().onChange({ currentTarget: { value: text } }));
    assert.ok(button("Save words").disabled);
    const later = all(m, 'select[aria-label="Shot for this line"] option').find(el => el.textContent === "Link a shot later");
    await select("Shot for this line", later!.getAttribute("value")!);
    await click(button("Save words"));
    assert.deepEqual(commands()[0]!.command, { kind: "append-script-block", text });
    const other = structuredClone(state);
    const scene = other.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    scene.script!.blocks.push({ id: "blk_other", kind: "action", text });
    scene.version++;
    await act(async () => __setStateForTest(other));
    assert.equal(field().value, text);
    assert.ok(button("Save words").disabled);
    await click(button("Discard draft"));
  });

  for (const kind of ["film", "series"] as const) it(`starts a screenplay on a saved ${kind} shot and keeps the Cut intact (#3818)`, async () => {
    const state = structuredClone(FIXTURE_STATE);
    const production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    production.meta.kind = kind;
    const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    delete scene.script;
    for (const shot of scene.shots) { delete shot.audio; delete shot.covers; }
    const shot = scene.shots[1]!;
    const before = structuredClone(production);
    const commands = captureCommands();
    const { m, button, select, field } = await openLineEntry(state);
    assert.equal(button("Suggest dialogue shots"), undefined);
    const dialogue = kind === "series";
    await click(button(dialogue ? "Add dialogue" : "Add action"));
    const text = dialogue ? "Can you see the light?" : "A light moves across the water.";
    await act(async () => field().onChange({ currentTarget: { value: text } }));
    assert.ok(button("Save words").disabled);
    await select("Shot for this line", shot.id);
    if (dialogue) {
      assert.ok(button("Save words").disabled);
      await select("Who speaks", "maren-kest");
    }
    await click(button("Shot coverage"));
    await click(button("Shot coverage"));
    assert.equal(field().value, text);
    assert.deepEqual(commands(), []);
    await click(button("Save words"));
    assert.ok(button("Save words").disabled);
    const command = SceneCommandSchema.parse(commands()[0]!.command);
    assert.deepEqual(command, { kind: "set-beat-line", shotId: shot.id, text, ...(dialogue && { speaker: "maren-kest" }) });
    assert.equal(commands()[0]!.baseVersion, scene.version);
    assert.equal(command.kind, "set-beat-line");
    const next = sceneCommandCandidate(state.world!, "saltlight", scene, { ...command, textDigest: `sha256:${sha256Hex(text)}` });
    const block = next.script!.blocks[0]!;
    assert.equal(block.kind, dialogue ? "dialogue" : "action");
    const links = scoreCoverage(next).get(block.id)!;
    assert.deepEqual(links.map(link => [link.shot.id, link.status]), [[shot.id, "fresh"]]);
    assert.deepEqual(production, before);
    const saved = structuredClone(state);
    saved.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0] = { ...next, version: scene.version + 1 };
    await act(async () => __setStateForTest(saved));
    assert.equal(q(m, ".fy-score__words-editor"), null);
    assert.ok(q(m, ".fy-score")!.textContent?.includes(text));
    assert.ok(button("Add dialogue"));
    assert.equal(commands().length, 1);
  });

  it("leaves a shot's own voice out of action links and new screenplay lines (#3818)", async () => {
    const state = withScript();
    const film = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    const scene = film.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const [voice, room] = scene.shots;
    assert.ok(voice && room);
    delete voice.covers;
    voice.audio = { kind: "vo", line: "The bell.", speaker: "maren-kest" };
    const commands = captureCommands();
    const { m, button } = await openLineEntry(state);
    const check = (selector: string) => {
      const options = q(m, selector)!;
      assert.ok(options.querySelector(`option[value="${room.id}"]`));
      assert.equal(options.querySelector(`option[value="${voice.id}"]`), null);
    };
    check('select[aria-label="Choose a shot for this action"]');
    await click(button("Add action"));
    check('select[aria-label="Shot for this line"]');
    assert.equal(commands().length, 0);
  });

  it("keeps a repeated line after a refusal or unrelated scene change (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const line = scene.script!.blocks[1]!;
    const commands = captureCommands();
    const { m, button, select, field } = await openLineEntry(state);
    await click(button("Add dialogue"));
    await select("Shot for this line", scene.shots[0]!.id);
    await select("Who speaks", line.speaker!);
    await act(async () => field().onChange({ currentTarget: { value: line.text } }));
    await click(button("Save words"));
    assert.deepEqual(commands()[0]!.command, { kind: "set-beat-line", shotId: scene.shots[0]!.id, text: line.text, speaker: line.speaker });
    await act(async () => __applyEventForTest({ type: "scene.write-refused", at: "2026-11-04T12:00:00Z",
      worldId: FIXTURE_WORLD_ID, productionId: "saltlight", sceneFile: "04-the-verse-rises", reason: "Try again." }));
    assert.equal(button("Save words").disabled, false);
    assert.match(q(m, ".fy-score__words-editor")!.textContent!, /not saved/);
    await click(button("Save words"));
    const moved = structuredClone(state);
    moved.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!.version++;
    await act(async () => __setStateForTest(moved));
    assert.equal(field().value, line.text);
    assert.ok(button("Save words").disabled, "the existing citation does not confirm a second line");
    await click(button("Discard draft"));
    assert.equal(q(m, ".fy-score__words-editor"), null);
    assert.equal(commands().length, 2);
  });

  it("drafts only the selected exchange in scene chat and preserves unsent words (#3851)", async () => {
    const state = withScript();
    const person = state.world!.sheets.find(sheet => sheet.id === "maren-kest")!;
    state.world!.sheets.push({ ...person, id: "tomas", name: "Tomas" });
    const scene = state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const blocks = scene.script!.blocks;
    blocks[2]!.speaker = "tomas";
    blocks[2]!.text = blocks[1]!.text;
    scene.shots[0]!.covers![1]!.textDigest = `sha256:${sha256Hex(blocks[1]!.text)}`;
    const before = structuredClone(scene);
    const sent: ClientMessage[] = [];
    __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {},
      send: (json: string) => sent.push(JSON.parse(json) as ClientMessage) } as unknown as ArkeBridge);
    const m = await mount(state, SCENE_PATH + "?view=score&shot=" + scene.shots[0]!.id);
    const button = (name: string) => all(m, ".fy-score button").find(el => el.textContent === name) as HTMLButtonElement;
    assert.equal(button("Suggest dialogue shots"), undefined);
    await click(button("Shot coverage"));
    await act(async () => {
      button("Suggest dialogue shots").click();
      await import("../src/screens/scene-workspace/dialogue-shots.js");
    });
    const notice = () => q(m, ".fy-score__exchange [role=status]")!.textContent!;
    const select = async (label: string, value: string) => act(async () => {
      const field = q(m, `.fy-score__exchange select[aria-label="${label}"]`)!;
      Object.defineProperty(field, "value", { configurable: true, value });
      field.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.match(notice(), /first and last blocks/);
    assert.ok(button("Draft in scene chat").disabled);
    await select("First block", "blk_verse");
    await select("Last block", "blk_rail");
    assert.match(notice(), /ending after/);
    await select("Last block", "blk_verse");
    assert.match(notice(), /two speakers/);
    await select("Last block", "blk_added-hear");
    assert.match(notice(), /1 of 2 blocks/);
    const missing = structuredClone(state);
    const record = missing.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    delete record.script!.blocks[2]!.speaker;
    await act(async () => __setStateForTest(missing));
    assert.match(notice(), /current character/);
    assert.ok(button("Draft in scene chat").disabled);
    await act(async () => __setStateForTest(state));
    await click(button("Draft in scene chat"));
    assert.match(notice(), /edit the draft/);
    const editor = document.querySelector<HTMLElement>(".fy-global-chat .fy-cx__editor")!;
    assert.match(editor.textContent!, /sc_04.*version 2.*blk_verse through blk_added-hear/);
    assert.match(editor.textContent!, /existing shots are enough/);
    assert.doesNotMatch(editor.textContent!, /blk_rail|blk_lamps|About shot/);
    await act(async () => {
      editor.textContent = "Hold this two-shot until Tomas looks away.";
      editor.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await click(document.querySelector<HTMLElement>('[aria-label="Close Chat"]')!);
    await click(button("Draft in scene chat"));
    assert.match(notice(), /already has a draft/);
    assert.equal(editor.textContent, "Hold this two-shot until Tomas looks away.");
    assert.deepEqual(scene, before);
    assert.deepEqual(sent.filter(m => ["scene-command", "world-chat-send", "world-chat-create", "conversation-action-decide"].includes(m.kind)), []);
  });

  it("is a film's first tab, and its scene opens on it", async () => {
    const m = await mount(withScript());
    assert.deepEqual(all(m, ".fy-sw__tab").map((candidate) => candidate.textContent), ["Score", "Storyboard", "Flow", "Plan", "Preview"]);
    assert.equal(tab(m, "Score").getAttribute("aria-checked"), "true");
    assert.ok(q(m, '[data-testid="scene-score"]'), "the Score is shown");
    assert.equal(q(m, '[data-testid="workspace-rows"]') === null, true, "and the storyboard is not");
    // Its data line stands where the storyboard's controls do: the version, the beats and the set-ups.
    assert.equal(q(m, '[data-testid="score-data-line"]')?.textContent, "v2 · 1 beat · 2 set-ups");
    // Booleans, not elements: a failing assertion on a linkedom node prints the whole document.
    assert.equal(q(m, ".fy-sw__boards-toggle") === null, true, "the boards toggle is the storyboard's");
    assert.equal(q(m, '.fy-sw__layouts[aria-label="Storyboard layout"]') === null, true, "so is Grid and List");
    assert.deepEqual(all(m, '.fy-sw__layouts[aria-label="Score view"] button').map((button) => button.textContent), ["Read", "Direct", "Sheet"], "Sound waits for a Cut");
  });

  it("reads as a screenplay with pictures: the heading, each line in order with its speaker, the book's lines apart from the joins", async () => {
    const m = await mount(withScript());
    assert.equal(q(m, ".fy-score__slug")?.textContent, "The Vigil · night");
    const lines = all(m, ".fy-score__line");
    assert.deepEqual(lines.map((line) => line.dataset.kind), ["action", "dialogue", "dialogue", "action"]);
    assert.equal(lines[0]!.querySelector(".fy-score__act")?.textContent, "Maren grips the rail.", "a mention reads as the name the cast goes by");
    assert.equal(lines[0]!.querySelector(".fy-score__still b")?.textContent, "A", "beside the picture of the set-up it plays on");
    assert.equal(lines[1]!.querySelector(".fy-score__who")?.textContent, "Maren");
    assert.equal(lines[1]!.querySelector(".fy-score__words")?.textContent, "The verse, under the water.");
    assert.equal(lines[2]!.dataset.added, "true", "an adaptation's join is marked");
    assert.equal(lines[2]!.dataset.unmade, "true", "a line no shot covers yet is in the Score, made or not");
    assert.equal(lines[2]!.querySelector(".fy-score__still")?.tagName, "SPAN", "with no picture to open");
    assert.ok(lines[1]!.querySelector(".fy-score__say")?.getAttribute("style")?.includes("--who"), "the speaker in the Plan's colour");
    assert.equal(all(m, ".fy-score__beat").length, 1);
    assert.equal(all(m, ".fy-score__strip .fy-score__still").length, 2, "the beat's cut, one picture a shot");
  });

  it("reads the Score's own beats where it records them, each with its turn and feel (slice 2)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes[0]!;
    scene.score = { beats: [
      { id: "bt_rail", from: "blk_rail", turn: "dread → doubt", feel: "held breath", tempo: "slow" },
      { id: "bt_lamps", from: "blk_lamps", name: "The lamps answer" },
    ] };
    const m = await mount(state);
    const beats = all(m, ".fy-score__beat");
    assert.deepEqual(beats.map((beat) => beat.querySelector(".fy-score__beatname")?.textContent), ["The verse, under the…", "The lamps answer"]);
    assert.equal(beats[0]!.querySelector(".fy-score__turn")?.textContent, "dread → doubt");
    assert.equal(beats[0]!.querySelector(".fy-score__feel")?.textContent, "held breath");
    assert.equal(beats[1]!.querySelector(".fy-score__turn") === null, true, "a beat says only what it records");
    assert.equal(q(m, '[data-testid="score-data-line"]')?.textContent, "v2 · 2 beats · 2 set-ups");
    assert.doesNotMatch(beats[0]!.textContent!, /shot of its own/);
    await click(all(m, ".fy-score button").find(item => item.textContent === "Shot coverage")!);
    assert.match(beats[0]!.textContent!, /Beat 1.*dread → doubt.*shot of its own/);
    assert.doesNotMatch(beats[1]!.textContent!, /shot of its own/);
  });

  it("asks about an adapted detail on the line that names it without changing coverage (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    const scene = production.scenes[0]!;
    scene.source = [{ chapter: "ebb", hash: "sha256:" + "c".repeat(64) }];
    production.adaptation = showPassage("The verse");
    const m = await mount(state);
    const sent = captureCommands();
    assert.doesNotMatch(q(m, ".fy-score")!.textContent!, /earlier shot/);
    await click(all(m, ".fy-score button").find(item => item.textContent === "Shot coverage")!);
    const rows = all(m, ".fy-score__line").filter(row => row.textContent?.includes("earlier shot"));
    assert.equal(rows.length, 1);
    assert.match(rows[0]!.textContent!, /The verse, under the water.*“The verse”.*earlier shot/);
    assert.deepEqual(sent(), []);
  });

  it("offers the opening shot only while reviewing coverage (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    const scene = production.scenes[0]!;
    assert.ok("shots" in scene);
    scene.shots[0]!.framing = { size: "Close-up" };
    const m = await mount(state);
    const button = (label: string) => all(m, ".fy-score button").find(item => item.textContent === label);
    assert.equal(button("Open first shot") === undefined, true);
    await click(button("Shot coverage")!);
    assert.match(q(m, ".fy-score")!.textContent!, /Try a wider view to establish the place and time/);
    await click(button("Open first shot")!);
    assert.ok(q(m, ".fy-shot__state") ?? q(m, '[data-screen="shot"]') ?? q(m, ".fy-shot__crumb"));
  });

  it("opens a shot's page from the picture beside its line", async () => {
    const m = await mount(withScript());
    await click(all(m, ".fy-score__line")[3]!.querySelector("button.fy-score__still") as HTMLElement);
    assert.ok(q(m, ".fy-shot__state") ?? q(m, '[data-screen="shot"]') ?? q(m, ".fy-shot__crumb"), "the shot's page is open");
  });

  it("previews a join by ID, explains protected lines, and requires confirmation on the current revision (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    const scene = production.scenes[0]!;
    const [action, first, reply] = scene.script!.blocks;
    reply!.id = "blk_more";
    reply!.text = "Do you hear it?";
    const commands = captureCommands();
    const { m, button } = await openLineEntry(state);
    const panel = () => q(m, 'section[aria-label="Join lines"]');
    const pick = async (value: string) => act(async () => {
      const field = panel()!.querySelector("select")!;
      Object.defineProperty(field, "value", { configurable: true, value });
      field.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await click(button("Join lines"));
    await pick(action!.id);
    assert.match(panel()!.textContent!, /same speaker/);
    assert.ok(button("Save join").disabled);
    await pick(first!.id);
    assert.match(panel()!.textContent!, /The verse, under the water\. Do you hear it\?/);
    await click(panel()!.querySelectorAll("button")[1]!);
    assert.equal(panel(), null);
    await click(button("Join lines"));
    await pick(first!.id);
    const updated = structuredClone(state);
    const current = updated.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!;
    current.version++;
    await act(async () => __setStateForTest(updated));
    assert.equal(panel(), null);
    assert.deepEqual(commands(), []);
    await click(button("Join lines"));
    await pick(first!.id);
    await click(button("Save join"));
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, current.version);
    assert.deepEqual(commands()[0]!.command, { kind: "join-script-blocks", blockId: first!.id, nextBlockId: reply!.id });
  });

  it("previews both parts of a saved line and sends only a confirmed split on the current revision (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    production.meta.kind = "series";
    const [action, first, reply] = production.scenes[0]!.script!.blocks;
    action!.text = "Silence.";
    first!.text = reply!.text = "Wait.  Wait. Listen.";
    const commands = captureCommands();
    const { m, button } = await openLineEntry(state);
    const panel = () => q(m, 'section[aria-label="Split line"]');
    const pick = async (label: string, value: string) => act(async () => {
      const field = panel()!.querySelector(`select[aria-label="${label}"]`)!;
      Object.defineProperty(field, "value", { configurable: true, value });
      field.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await click(button("Split line"));
    await pick("Line to split", action!.id);
    assert.match(panel()!.textContent!, /at least two words/);
    assert.ok(button("Save split").disabled);
    await pick("Line to split", first!.id);
    await pick("Start the second line at", "7");
    assert.match(panel()!.textContent!, /1 · Wait\.2 · Wait\. Listen\./);
    await pick("Line to split", reply!.id);
    assert.ok(button("Save split").disabled);
    await click(panel()!.querySelectorAll("button")[1]!);
    assert.equal(panel(), null);
    await click(button("Split line"));
    await pick("Line to split", first!.id);
    await pick("Start the second line at", "7");
    const updated = structuredClone(state);
    const current = updated.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!;
    current.version++;
    await act(async () => __setStateForTest(updated));
    assert.equal(panel(), null);
    await click(button("Split line"));
    await pick("Line to split", reply!.id);
    await pick("Start the second line at", "13");
    assert.match(panel()!.textContent!, /1 · Wait\.  Wait\.2 · Listen\./);
    assert.deepEqual(commands(), []);
    await click(button("Save split"));
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, current.version);
    assert.deepEqual(commands()[0]!.command, { kind: "split-script-block", blockId: reply!.id, firstLine: "Wait.  Wait." });
  });

  it("previews script order, cancels, and moves only the selected line on the current revision (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    production.meta.kind = "film";
    const scene = production.scenes[0]!;
    const [action, first, reply] = scene.script!.blocks;
    reply!.text = first!.text;
    const commands = captureCommands();
    const { m, button } = await openLineEntry(state);
    const panel = () => q(m, 'section[aria-label="Reorder screenplay"]');
    const pick = async (label: string, value: string) => act(async () => {
      const field = panel()!.querySelector(`select[aria-label="${label}"]`)!;
      Object.defineProperty(field, "value", { configurable: true, value });
      field.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    await click(button("Reorder screenplay"));
    await pick("Line to move", action!.id);
    await pick("Place before", "end");
    assert.match(panel()!.textContent!, /Line 1 will become line 4/);
    await click(panel()!.querySelectorAll("button")[1]!);
    assert.equal(panel(), null);
    await click(button("Reorder screenplay"));
    await pick("Line to move", reply!.id);
    await pick("Place before", first!.id);
    assert.match(panel()!.textContent!, /Line 3 will become line 2/);
    const updated = structuredClone(state);
    const current = updated.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!;
    current.version++;
    await act(async () => __setStateForTest(updated));
    assert.equal(panel(), null);
    await click(button("Reorder screenplay"));
    assert.ok(button("Move line").disabled);
    await pick("Line to move", reply!.id);
    await pick("Place before", first!.id);
    assert.deepEqual(commands(), []);
    await click(button("Move line"));
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, current.version);
    assert.deepEqual(commands()[0]!.command, { kind: "move-script-block", blockId: reply!.id, before: first!.id });
  });

  it("links an existing reaction to one spoken line only on confirmation (#3818)", async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    production.meta.kind = "series";
    const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const [first, reverse] = scene.shots;
    const block = scene.script!.blocks[1]!;
    block.text = "Wait for @maren-kest.";
    const link = { blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` as const };
    first!.covers![1] = link;
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const row = () => all(m, ".fy-score__coverage")[1]!;
    const button = (label: string) => [...row().querySelectorAll("button")].find(item => item.textContent === label)!;
    const choose = async () => {
      await click(button("Link another shot"));
      const select = row().querySelector("select")!;
      assert.equal(select.querySelector(`option[value="${first!.id}"]`), null);
      assert.ok(select.querySelector(`option[value="${reverse!.id}"]`));
      await act(async () => {
        Object.defineProperty(select, "value", { configurable: true, value: reverse!.id });
        select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      });
    };
    await choose();
    await click(button("Cancel"));
    assert.equal(row().querySelector("select"), null);
    await choose();
    assert.equal(commands().length, 0);
    await click(button("Link shot"));
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, scene.version);
    const command = SceneCommandSchema.parse(commands()[0]!.command);
    assert.deepEqual(command, { kind: "edit-shot", shotId: reverse!.id, change: { covers: [...reverse!.covers!, link] } });
    assert.equal(command.kind, "edit-shot");
    const next = sceneCommandCandidate(state.world!, "saltlight", scene, command);
    assert.deepEqual(next.script, scene.script);
    assert.deepEqual(scoreCoverage(next).get(block.id)?.map(item => item.status), ["fresh", "fresh"]);
  });

  it("shows the speaker's planned visibility for each current angle of one line (#3818)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const [first, reverse] = scene.shots;
    const block = scene.script!.blocks[1]!;
    const link = { blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` as const };
    first!.covers![1] = link;
    first!.description = "The rail.";
    first!.staging = { version: 1, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] };
    reverse!.covers!.push(link);
    reverse!.description = "The lamps as @maren-kest speaks.";
    reverse!.visualFacts = { composition: "other", onScreenCharacters: [], confirmedAt: "2026-01-01T00:00:00.000Z" };
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const lines = all(m, ".fy-score__coverage");
    assert.deepEqual([...lines[1]!.querySelectorAll("div > span")].map(el => el.textContent),
      ["Speaker on screen", "Speaker off screen"]);
    assert.doesNotMatch(lines[0]!.textContent!, /Speaker/);
    assert.equal(all(m, ".fy-score__words").filter(el => el.textContent === block.text).length, 1);
    assert.equal(commands().length, 0);
  });

  it("offers an explicit in-frame choice without changing plain names until asked (#3818)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const shot = scene.shots[0]!, block = scene.script!.blocks[1]!;
    shot.description = "Maren Kest looks at the water.";
    shot.covers![1] = { blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` };
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    assert.equal(commands().length, 0);
    await click(all(m, ".fy-score button").find(button => button.textContent?.startsWith("Show Maren"))!);
    assert.match(JSON.stringify(commands()), /Maren Kest looks at the water\. @maren-kest/);
  });

  it("asks for the speaker when a current line names a missing character (#3818)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const block = scene.script!.blocks[1]!;
    block.speaker = "missing-character";
    scene.shots[0]!.covers![1]!.textDigest = `sha256:${sha256Hex(block.text)}`;
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const coverage = all(m, ".fy-score__coverage")[1]!.textContent!;
    assert.match(coverage, /Check speaker/);
    assert.doesNotMatch(coverage, /Speaker (on|off) screen/);
  });

  it("repairs a missing speaker once across two angles without rewriting mentions or accepting coverage (#3818)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const block = scene.script!.blocks[1]!;
    delete block.speaker;
    block.text = "Call @maren-kest.";
    scene.shots[1]!.covers!.push({ blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` });
    const person = state.world!.sheets.find(sheet => sheet.id === "maren-kest")!;
    state.world!.sheets.push({ ...person, id: "retired-maren", retired: true }, { ...person, id: "guest-maren", production: "elsewhere" });
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const line = all(m, ".fy-score__coverage")[1]!;
    const button = (label: string) => [...line.querySelectorAll("button")].find(el => el.textContent === label)!;
    assert.ok(button("Choose speaker"));
    await click(button("Choose speaker"));
    const select = line.querySelector("select")!;
    assert.equal(line.querySelectorAll("select").length, 1);
    assert.ok(select.querySelector('option[value="maren-kest"]'));
    assert.equal(select.querySelector('option[value="guest-maren"], option[value="retired-maren"]'), null);
    await act(async () => {
      Object.defineProperty(select, "value", { configurable: true, value: "maren-kest" });
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(commands().length, 0, "choosing alone sends nothing");
    await click(button("Save speaker"));
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, scene.version);
    const command = SceneCommandSchema.parse(commands()[0]!.command);
    assert.deepEqual(command, { kind: "set-beat-line", shotId: scene.shots[0]!.id, blockId: block.id, text: block.text, speaker: "maren-kest" });
    assert.equal(command.kind, "set-beat-line");
    const next = sceneCommandCandidate(state.world!, "saltlight", scene, { ...command, textDigest: `sha256:${sha256Hex(block.text)}` });
    assert.deepEqual(next.script!.blocks[1], { ...block, speaker: "maren-kest" });
    assert.deepEqual(scoreCoverage(next).get(block.id)!.map(link => link.status), ["changed", "fresh"]);
    assert.ok(button("Save speaker").disabled);
    await act(async () => __applyEventForTest({ type: "scene.write-refused", at: "2026-11-04T12:00:00Z",
      worldId: FIXTURE_WORLD_ID, productionId: "saltlight", sceneFile: "04-the-verse-rises", reason: "The scene changed." }));
    assert.equal(button("Save speaker").disabled, false);
    await click(button("Cancel"));
    assert.equal(line.querySelector("select"), null);
    assert.equal(commands().length, 1);
  });

  it("distinguishes characters with one name and clears the proposed change when the scene moves (#3818)", async () => {
    const state = withScript();
    const person = state.world!.sheets.find(sheet => sheet.id === "maren-kest")!;
    state.world!.sheets.push({ ...person, id: "other-maren" });
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    await click(all(m, ".fy-score__coverage button").find(button => button.textContent === "Change speaker")!);
    const select = all(m, ".fy-score__coverage")[1]!.querySelector("select")!;
    assert.ok(select.querySelector('option[value="maren-kest"]')!.hasAttribute("disabled"));
    assert.match(select.querySelector('option[value="other-maren"]')!.textContent!, /@other-maren/);
    await act(async () => {
      Object.defineProperty(select, "value", { configurable: true, value: "other-maren" });
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(all(m, ".fy-score__coverage button").find(button => button.textContent === "Save speaker")!.hasAttribute("disabled"), false);
    const next = structuredClone(state);
    next.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!.version++;
    await act(async () => __setStateForTest(next));
    assert.equal(all(m, ".fy-score__coverage")[1]!.querySelector("select"), null);
    assert.equal(commands().length, 0);
  });

  for (const duplicates of [0, 2]) it(`repairs a dialogue line with ${duplicates} citations before choosing a speaker (#3818)`, async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    production.meta.kind = duplicates ? "series" : "film";
    const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const block = scene.script!.blocks[2]!, shot = scene.shots[1]!;
    delete block.speaker;
    block.text = scene.script!.blocks[1]!.text = "Call @maren-kest.";
    const old = shot.covers![0]!;
    const link = { blockId: block.id, textDigest: "sha256:" + sha256Hex(block.text) };
    if (duplicates) shot.covers = [{ ...old, blockId: block.id }, old, { ...link }];
    const before = structuredClone(production);
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const line = () => all(m, ".fy-score__coverage")[2]!;
    assert.equal(line().textContent!.includes("Choose speaker"), !duplicates);
    const select = line().querySelector("select");
    assert.ok(select, "offer a repair on the affected line");
    assert.equal(select.querySelectorAll("option").length, duplicates ? 2 : 3);
    await act(async () => {
      Object.defineProperty(select, "value", { configurable: true, value: shot.id });
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(commands().length, 0);
    const label = duplicates ? "Keep one link to this line" : "Link shot";
    await click([...line().querySelectorAll("button")].find(button => button.textContent === label)!);
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, scene.version);
    const command = SceneCommandSchema.parse(commands()[0]!.command);
    assert.deepEqual(command, { kind: "edit-shot", shotId: shot.id, change: { covers: duplicates ? [link, old] : [old, link] } });
    assert.equal(command.kind, "edit-shot");
    const next = sceneCommandCandidate(state.world!, "saltlight", scene, command);
    assert.deepEqual(next.script, scene.script);
    assert.equal(scoreCoverage(next).get("blk_verse")![0]!.status, "changed");
    assert.deepEqual(production, before);
    const saved = structuredClone(state);
    saved.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0] = { ...next, version: scene.version + 1 };
    await act(async () => __setStateForTest(saved));
    assert.match(line().textContent!, /Choose speaker/);
    assert.equal(line().querySelector("select"), null);
    assert.equal(commands().length, 1);
  });

  it("does not reassign ambiguous, unlinked or whitespace-sensitive dialogue (#3818)", async () => {
    const state = withScript();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const [first, other] = scene.shots;
    first!.covers!.push({ ...first!.covers![1]! });
    const block = { ...scene.script!.blocks[1]!, id: "blk_end", speaker: "unknown", text: "  Hold." };
    scene.script!.blocks.push(block);
    other!.covers!.push({ blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` });
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const lines = all(m, ".fy-score__coverage");
    assert.match(lines[1]!.textContent!, /Ambiguous link/);
    assert.match(lines[2]!.textContent!, /No linked shot/);
    for (const line of lines.slice(1, 3)) assert.doesNotMatch(line.textContent!, /(Choose|Change) speaker/);
    await click(all(m, ".fy-score__coverage button").find(button => button.textContent === "Choose speaker")!);
    assert.match(lines[4]!.textContent!, /surrounding spaces/);
    assert.equal(lines[4]!.querySelector("select"), null);
    assert.equal(commands().length, 0);
  });

  for (const linked of [true, false]) for (const kind of ["action", "dialogue"] as const) it(
    `edits the exact ${kind} ${linked ? "across two angles" : "before choosing a shot"} and recovers a refused draft (#3818)`, async () => {
    const state = withScript();
    const production = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    production.meta.kind = "film";
    const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const index = kind === "action" ? 0 : 1;
    const block = scene.script!.blocks[index]!;
    const link = { blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` as const };
    if (linked) {
      scene.shots[0]!.covers![index] = link;
      scene.shots[1]!.covers!.push(link);
    } else scene.shots[0]!.covers!.splice(index, 1);
    const commands = captureCommands();
    const m = await mount(state);
    const toggle = () => click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const button = (text: string) => [...all(m, ".fy-score__coverage")[index]!.querySelectorAll("button")].find(el => el.textContent === text)!;
    await toggle();
    assert.ok(button(`Edit ${kind}`));
    await click(button(`Edit ${kind}`));
    const source = () => q(m, ".fy-score__coverage textarea") as HTMLTextAreaElement;
    const props = () => {
      const element = source() as unknown as Record<string, { value: string; onChange(event: { currentTarget: { value: string } }): void }>;
      return element[Object.keys(element).find(key => key.startsWith("__reactProps$"))!]!;
    };
    assert.equal(props().value, block.text);
    const change = (value: string) => act(async () => props().onChange({ currentTarget: { value } }));
    await change("  ");
    assert.ok(button("Save words").disabled);
    const text = kind === "action" ? "@maren-kest lets go." : "Under the water.";
    await change(text);
    await toggle();
    await toggle();
    assert.equal(props().value, text);
    assert.equal(commands().length, 0);
    await click(button("Save words"));
    assert.ok(button("Save words").disabled);
    const command = SceneCommandSchema.parse(commands()[0]!.command);
    assert.deepEqual(commands()[0]!.command, { ...(linked ? { kind: "set-beat-line", shotId: scene.shots[0]!.id } : { kind: "edit-unlinked-block" }),
      blockId: block.id, text, ...(block.speaker ? { speaker: block.speaker } : {}) });
    assert.ok(command.kind === "set-beat-line" || command.kind === "edit-unlinked-block");
    const next = sceneCommandCandidate(state.world!, "saltlight", scene, command.kind === "set-beat-line"
      ? { ...command, textDigest: `sha256:${sha256Hex(text)}` } : command);
    assert.deepEqual(next.script!.blocks[index], { ...block, text });
    assert.deepEqual(scoreCoverage(next).get(block.id)!.map(item => item.status), linked ? ["changed", "changed"] : []);
    await act(async () => __applyEventForTest({ type: "scene.write-refused", at: "2026-11-04T12:00:00Z",
      worldId: FIXTURE_WORLD_ID, productionId: "saltlight", sceneFile: "04-the-verse-rises", reason: "The scene changed." }));
    assert.equal(props().value, text);
    assert.equal(button("Save words").disabled, false);
    const moved = structuredClone(state);
    moved.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!.version++;
    await act(async () => __setStateForTest(moved));
    assert.equal(props().value, text);
    assert.ok(button("Save words").disabled, "a changed base needs another look");
    await click(button("Discard draft"));
    await toggle();
    await toggle();
    assert.equal(source(), null);
    assert.equal(commands().length, 1);
  });

  it("reviews all linked shots on demand and sends one versioned confirmation for the chosen view", async () => {
    const state = withScript();
    const scene = state.world!.productions.find((item) => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const second = scene.shots[1]!;
    second.covers!.push({ ...scene.shots[0]!.covers![0]! });
    const commands = captureCommands();
    const m = await mount(state);
    assert.equal(all(m, ".fy-score__coverage").length, 0);
    await click(all(m, ".fy-score button").find((button) => button.textContent === "Shot coverage")!);
    const lines = all(m, ".fy-score__coverage");
    assert.equal(lines.length, 4, "one entry per block even with two views");
    assert.match(lines[2]!.textContent!, /^No linked shot/);
    assert.doesNotMatch(lines[1]!.textContent!, /Speaker (on|off) screen/, "the citation needs confirmation first");
    assert.deepEqual([...lines[0]!.querySelectorAll("div > button:first-child")].map((el) => el.textContent),
      scene.shots.map((shot) => `Shot ${shot.number}`));
    assert.equal(commands().length, 0);
    const confirm = lines[0]!.querySelector(`[aria-label="Confirm shot ${second.number} still covers this line"]`) as HTMLElement;
    await click(confirm);
    assert.equal(commands().length, 1);
    assert.equal(commands()[0]!.baseVersion, scene.version);
    assert.deepEqual(commands()[0]!.command, { kind: "edit-shot", shotId: second.id, change: { covers: [
      second.covers![0], { blockId: "blk_rail", textDigest: `sha256:${sha256Hex("@maren-kest grips the rail.")}` },
    ] } });
    assert.ok(confirm.hasAttribute("disabled"), "another edit must wait for the scene");
    const command = SceneCommandSchema.parse(commands()[0]!.command);
    assert.equal(command.kind, "edit-shot");
    const next = sceneCommandCandidate(state.world!, "saltlight", scene, command);
    assert.deepEqual(next.script, scene.script);
    assert.deepEqual(scoreCoverage(next).get("blk_rail")!.map((link) => link.status), ["changed", "fresh"]);
    await click(lines[0]!.querySelectorAll("div > button:first-child")[1] as HTMLElement);
    assert.ok(q(m, ".fy-shot__state") ?? q(m, '[data-screen="shot"]') ?? q(m, ".fy-shot__crumb"));
  });

  for (const duplicates of [0, 2]) it(`confirms one action link on the selected shot with ${duplicates} previous citations`, async () => {
    const state = withScript();
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    const first = scene.shots[0]!;
    const [action, dialogue] = first.covers!;
    first.covers = [dialogue!, ...Array.from({ length: duplicates }, () => ({ ...action! }))];
    const commands = captureCommands();
    const m = await mount(state);
    await click(all(m, ".fy-score button").find(button => button.textContent === "Shot coverage")!);
    const lines = all(m, ".fy-score__coverage");
    assert.equal(lines[1]!.querySelector("select") === null, true);
    assert.doesNotMatch(lines[2]!.textContent!, /Choose a shot for this action/);
    const select = lines[0]!.querySelector("select")!;
    assert.ok(select.querySelector(`option[value="${first.id}"]`));
    await act(async () => {
      Object.defineProperty(select, "value", { configurable: true, value: first.id });
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    assert.equal(commands().length, 0, "selecting a shot is not a write");
    const label = duplicates ? "Keep one link to this action" : "Link shot";
    await click(all(m, ".fy-score__coverage button").find(button => button.textContent === label)!);
    assert.equal(commands().length, 1);
    assert.deepEqual(commands()[0]!.command, { kind: "edit-shot", shotId: first.id, change: { covers: [
      dialogue, { blockId: "blk_rail", textDigest: "sha256:" + sha256Hex("@maren-kest grips the rail.") },
    ] } });
  });

  it("draws a shot a proposal adds as staged, with no page to open yet (codex on PR 3512)", async () => {
    const state = withScript();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes[0]!;
    const container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container);
    const root = createRoot(container);
    const opened: string[] = [];
    const score = sceneScore({ scene, beats: [], defaults: undefined, nameOf: () => undefined });
    await act(async () => root.render(<SceneScoreRead world={state.world!} production={production} scene={scene} score={score}
      artifacts={state.world!.artifacts} newShotIds={new Set(["sh_13"])} onOpenShot={(shotId) => opened.push(shotId)} />));
    const staged = [...container.querySelectorAll(".fy-score__still[data-staged]")];
    assert.equal(container.textContent?.includes("Shot coverage"), false, "no confirmation against a preview");
    assert.ok(staged.length > 0, "the proposed shot's picture is staged");
    assert.ok(staged.every((still) => still.tagName === "SPAN"), "and is not a button");
    await act(async () => root.unmount());
    container.remove();
  });

  it("reads a scene with no script from its shots", async () => {
    const m = await mount();
    assert.equal(all(m, ".fy-score button").some(button => button.textContent === "Shot coverage"), false,
      "do not hide existing shot dialogue by starting a partial script");
    const lines = all(m, ".fy-score__line");
    assert.deepEqual(lines.map((line) => [line.dataset.kind, line.querySelector(".fy-score__words, .fy-score__act")?.textContent]), [
      ["action", "Maren grips the rail of The Vigil."],
      ["dialogue", "the verse, under the water"],
      ["action", "The lamps flare and settle."],
    ]);
  });

  it("remembers the Storyboard once chosen, and the Score once chosen back", async () => {
    const first = await mount(withScript());
    await click(tab(first, "Storyboard"));
    assert.equal(store.get("arke.scene.view"), "storyboard");
    assert.ok(q(first, '[data-testid="workspace-rows"]'));
    await act(async () => first.root.unmount());
    first.container.remove();
    open.splice(open.indexOf(first), 1);
    const second = await mount(withScript());
    assert.equal(tab(second, "Storyboard").getAttribute("aria-checked"), "true", "the choice outlives the scene");
    await click(tab(second, "Score"));
    assert.equal(store.get("arke.scene.view"), "score");
  });

  it("opens an empty scene on Build this scene", async () => {
    const state = structuredClone(FIXTURE_STATE);
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
    scene.shots = [];
    const m = await mount(state);
    assert.equal(q(m, '[data-testid="score-data-line"]')?.textContent, "No Score yet");
    assert.equal(q(m, '[data-testid="workspace-empty"] h2')?.textContent, "Build this scene");
  });
});
