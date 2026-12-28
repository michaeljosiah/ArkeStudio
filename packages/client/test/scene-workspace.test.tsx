import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import { insertShot, orderedShots, stageSourceFingerprintInput, type ClientMessage, type ClientState, type Episode, type SceneRecord } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import {
  __applyEventForTest,
  __connectionStatusForTest,
  __setBridgeForTest,
  __setStateForTest,
  isOwnSceneCreate,
} from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { SceneFlow } from "../src/screens/scene-workspace/flow.js";
import { fitPreviewStage, scenePreviewSpans } from "../src/screens/scene-workspace/preview.js";
import { stagePathPoint } from "../src/screens/scene-workspace/stage-viewport.js";
import { vigilPlan } from "./scene-plan-fixture.js";
import { openScenesOnStoryboard } from "./scene-opens-on-storyboard.js";

/**
 * The scene workspace (SPEC-029 R-21..R-29; T-18, T-19, T-20).
 *
 * The one that matters most is T-18: the selection lives above the tabs, so switching views
 * keeps it. A per-view selection is unmounted with its view, and no amount of care inside
 * either view fixes that — which is why it is asserted rather than assumed.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
openScenesOnStoryboard(dom.window);
// linkedom has no layout and no frame loop; the app-wide toaster asks for both before it draws.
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

interface Mounted {
  container: HTMLElement;
  root: Root;
}

const open: Mounted[] = [];

async function mount(path = SCENE_PATH): Promise<Mounted> {
  return mountState(FIXTURE_STATE, path);
}

async function mountState(state: ClientState, path = SCENE_PATH): Promise<Mounted> {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(state);
    root.render(
      <MemoryRouter initialEntries={[path]}>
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
const menuButtons = (): HTMLButtonElement[] =>
  [...dom.document.querySelectorAll(".fy-swrow__menu button")] as unknown as HTMLButtonElement[];
/** The Stage inspector's list (turn 144): one line per thing on the stage, pressed to select it. */
const stageItem = (m: Mounted, name: string): HTMLElement =>
  all(m, ".fy-swstage__item").find((item) => item.querySelector("span:nth-child(2)")?.textContent === name)!;
const stageLink = (m: Mounted, text: string): HTMLElement =>
  all(m, ".fy-swstage__link").find((link) => link.textContent === text)!;
const chooseOption = async (element: HTMLElement, value: string): Promise<void> => {
  const key = Object.keys(element).find((candidate) => candidate.startsWith("__reactProps$"))!;
  const props = (element as unknown as Record<string, { onChange: (event: { target: { value: string } }) => void }>)[key]!;
  await act(async () => props.onChange({ target: { value } }));
};
const click = async (element: HTMLElement): Promise<void> => {
  await act(async () => element.click());
};
/**
 * The Stage is the shot page's second view (turn 145): the selected row's chevron, else the
 * first row's, opens the page, and the page's Stage tab opens the Stage.
 */
const openStage = async (m: Mounted): Promise<void> => {
  const chevron = q(m, '.fy-swrow__band[data-selected="true"] .fy-swrow__chevron') ?? q(m, ".fy-swrow__chevron");
  await click(chevron!);
  await click(all(m, ".fy-sw__tab").find((tab) => tab.textContent === "Stage")!);
};
const editTextarea = async (textarea: HTMLTextAreaElement, value: string): Promise<void> => {
  await act(async () => {
    textarea.value = value;
    // linkedom answers no to React's `oninput` support probe, so React listens for the polyfill
    // events and an `input` dispatch never reaches onChange; the prop is called as a keystroke
    // would have it called, with the value already on the node.
    const key = Object.keys(textarea).find((candidate) => candidate.startsWith("__reactProps$"));
    const props = key === undefined
      ? undefined
      : (textarea as unknown as Record<string, { onChange?: (event: { target: HTMLTextAreaElement }) => void }>)[key];
    props?.onChange?.({ target: textarea });
  });
};
const editInput = async (input: HTMLInputElement, value: string): Promise<void> => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    const key = Object.keys(input).find((candidate) => candidate.startsWith("__reactProps$"));
    const props = key === undefined
      ? undefined
      : (input as unknown as Record<string, { onBlur?: (event: { currentTarget: HTMLInputElement }) => void }>)[key];
    props?.onBlur?.({ currentTarget: input });
  });
};
const mouse = (type: string, x: number, y: number): Event => {
  const event = new dom.window.Event(type, { bubbles: true });
  Object.defineProperties(event, {
    button: { value: 0 },
    clientX: { value: x },
    clientY: { value: y },
  });
  return event;
};
const apply = async (event: Parameters<typeof __applyEventForTest>[0]): Promise<void> => {
  await act(async () => __applyEventForTest(event));
};

describe("scene detail owns the workspace", () => {
  it("curves the camera through three marks instead of joining straight chords", () => {
    const points = [[0, 0, 0], [1, 0, 0], [1, 0, 1]] as const;
    assert.deepEqual(stagePathPoint(points, 0, 0), [0, 0, 0]);
    assert.deepEqual(stagePathPoint(points, 1, 1), [1, 0, 1]);
    assert.notEqual(stagePathPoint(points, 0, 0.5)[2], 0);
  });

  it("mounts the workspace and compact production rail by default", async () => {
    const mounted = await mount();
    assert.ok(q(mounted, '[data-testid="scene-workspace"]'));
    assert.ok(q(mounted, ".fy-prodrail--folded"), "the production rail keeps its compact main-menu form");
    assert.equal(q(mounted, '[data-testid="workspace-index"]'), null, "the retired scene index is not mounted");
    assert.ok(q(mounted, '[data-testid="workspace-rows"]'), "the Storyboard, as this person last chose (R-21; the Score is turn 292's first tab)");
    assert.equal(q(mounted, '[data-testid="workspace-flow"]'), null, "and Flow is not mounted yet");
    assert.ok(q(mounted, ".fy-arke"), "the real production conversation is docked beside the work");
    assert.equal(q(mounted, ".fy-cx__placeholder")?.textContent, "Ask Arke about this scene…", "the dock names its current subject");
    assert.deepEqual(all(mounted, ".fy-sw__tab").map((tab) => tab.textContent), ["Score", "Storyboard", "Flow", "Plan", "Preview"], "the Score first (turn 292); the Stage is the shot page's (turn 145); the Plan is the scene's place's (turn 285)");
  });

  it("opens the Stage on the selected shot, offers to stage it, and keeps the selection shared", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await openStage(mounted);
    assert.match(q(mounted, ".fy-swstage__head > strong")?.textContent ?? "", /Shot 12/);
    assert.match(q(mounted, '[data-testid="workspace-stage"]')?.textContent ?? "", /Nothing staged yet\./);
    // Stepping to the next shot on the filmstrip is the same selection Arke shares.
    await click(q(mounted, '[aria-label="Next shot"]')!);
    assert.match(q(mounted, ".fy-swstage__head > strong")?.textContent ?? "", /Shot 13/);
    await click(q(mounted, '[data-global-chat-trigger]')!);
    assert.match(dom.document.querySelector('.fy-global-chat[open] .fy-arke__name')?.textContent ?? "", /Shot 13/);
    await click(dom.document.querySelector('.fy-global-chat [aria-label="Close Chat"]') as HTMLElement);
    await click(q(mounted, '[aria-label="Previous shot"]')!);
    const stage = q(mounted, '[data-testid="workspace-stage"]')!;

    // Quick layout is a draft that waits for Keep (231d): nothing is written until it is kept,
    // and Keep writes the scene block and this shot's camera atomically.
    const stageButton = [...stage.querySelectorAll("button")].find((button) => button.textContent === "Quick layout") as unknown as HTMLElement;
    await click(stageButton);
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "nothing lands until Keep");
    const bar = q(mounted, '[data-testid="stage-draft"]')!;
    assert.equal(bar.querySelector(".fy-swstage__who")?.textContent, "Quick layout");
    assert.equal(bar.querySelector(".fy-swstage__notesbtn"), null, "a preset has no notes");
    assert.match(bar.textContent ?? "", /\+camera · /);
    await click([...bar.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.kind, "scene-command");
    assert.equal(command.command.kind, "edit-stage");
    if (command.command.kind !== "edit-stage") return;
    assert.equal(command.command.shotId, "sh_12");
    const staging = command.command.staging!;
    assert.equal("version" in staging, false, "the coordinator assigns the first camera version");
    assert.equal(staging.cast, undefined, "an ordinary camera inherits rather than copying blocking");
    assert.deepEqual(command.command.blocking?.cast.map((figure) => figure.sheetId), ["maren-kest"]);
    assert.ok((command.command.blocking?.sets.length ?? 0) >= 1, "the scene's location becomes set massing");
    assert.equal(staging.keys.length, 2);
    assert.equal(staging.keys[0]!.anchor, undefined, "a push does not implicitly follow a performer");
    assert.ok(staging.keys[1]!.p[2] < staging.keys[0]!.p[2], "a push-in ends closer than it starts");
    assert.equal(staging.keys[1]!.t, 4, "the last key sits at the shot's length");
  });

  it("Quick layout on a kept stage is a draft: nothing on disk until Keep, and Discard returns the kept staging (231d, issue 1893)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    scene.blocking = { version: 2, cast: [{ sheetId: "maren-kest", x: 2, z: -1 }], sets: [{ name: "rail", x: 0, z: -2, w: 4, h: 1, d: 0.2 }] };
    const kept = { version: 3, keys: [{ t: 0, p: [5, 2.4, 6] as [number, number, number], l: [2, 1.1, -1] as [number, number, number] }, { t: 4, p: [4, 2.4, 5] as [number, number, number], l: [2, 1.1, -1] as [number, number, number] }] };
    orderedShots(scene).find((candidate) => candidate.id === "sh_12")!.staging = structuredClone(kept);
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    const line = q(mounted, ".fy-swstage__construction")!;
    await click([...line.querySelectorAll("button")].find((button) => button.textContent === "Quick layout") as unknown as HTMLElement);
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "Quick layout writes nothing until Keep");
    const bar = q(mounted, '[data-testid="stage-draft"]')!;
    assert.equal(bar.querySelector(".fy-swstage__who")?.textContent, "Quick layout");
    assert.match(bar.textContent ?? "", /~camera · /, "the camera it lays out, counted as a change");
    assert.equal(q(mounted, ".fy-swstage__construction"), null, "the bar stands where the line stood");
    await click(stageItem(mounted, "camera"));
    const height = () => (q(mounted, '[aria-label="Camera height"]') as HTMLInputElement | null)?.value;
    assert.notEqual(height(), "2.40", "the draft's camera is the layout's");
    await click(q(mounted, '[data-testid="stage-draft"] [aria-label="Discard"]')!);
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "Discard writes nothing either");
    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null);
    assert.ok(q(mounted, ".fy-swstage__construction"), "the line is back");
    assert.equal(height(), "2.40", "the kept camera stands again, exactly");
    assert.equal(all(mounted, '.fy-swstage__track[data-key-track="1"] .fy-swstage__key').length, kept.keys.length);
    assert.match(q(mounted, ".fy-swstage__version")?.textContent ?? "", /^v3 · 2 keys/);
  });

  it("Start from defaults to the most there is to keep and sends it as the build's preserve (231e, issue 1895)", async () => {
    const opened = async (configure: (scene: SceneRecord, state: ClientState) => void) => {
      const state = structuredClone(FIXTURE_STATE) as ClientState;
      configure(state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!, state);
      const sent: ClientMessage[] = [];
      __setBridgeForTest(capture(sent));
      const mounted = await mountState(state);
      await openStage(mounted);
      const from = q(mounted, 'select[aria-label="Start from"]') as HTMLSelectElement;
      const choices = [...from.querySelectorAll("option")].map((option) => [option.textContent, option.hasAttribute("disabled")]);
      await click(all(mounted, "button").find((button) => button.textContent === "Build with Arke")!);
      const request = sent.find((message): message is Extract<ClientMessage, { kind: "stage-construct" }> => message.kind === "stage-construct");
      await act(async () => mounted.root.unmount());
      mounted.container.remove();
      return { value: from.value, choices, preserve: request?.preserve };
    };
    const keys = [{ t: 0, p: [0, 1.5, 3] as [number, number, number], l: [0, 1.2, 0] as [number, number, number] }, { t: 4, p: [0, 1.5, 2] as [number, number, number], l: [0, 1.2, 0] as [number, number, number] }];
    const shared = await opened((scene) => {
      scene.blocking = { version: 2, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] };
      orderedShots(scene).find((candidate) => candidate.id === "sh_12")!.staging = { version: 1, keys };
    });
    assert.deepEqual(shared, { value: "blocking", choices: [["Nothing", false], ["This shot", false], ["The scene", false], ["The place · no set yet", true]], preserve: "blocking" }, "a scene with shared blocking starts from the scene");
    const own = await opened((scene) => {
      orderedShots(scene).find((candidate) => candidate.id === "sh_12")!.staging = { version: 1, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [], keys };
    });
    assert.deepEqual(own, { value: "camera", choices: [["Nothing", false], ["This shot", false], ["The scene · no blocking yet", true], ["The place · no set yet", true]], preserve: "camera" }, "only the shot's own marks: it starts from this shot");
    // Only what the build can keep is offered (codex on PR 1905).
    const lightsOnly = await opened((scene) => {
      scene.blocking = { version: 1, cast: [], sets: [], lights: [{ name: "lamp", kind: "point", colour: "#ffb867", strength: 4, x: 0, y: 2, z: 0 }] };
    });
    assert.deepEqual(lightsOnly, { value: "none", choices: [["Nothing", false], ["This shot · no marks yet", true], ["The scene · no blocking yet", true], ["The place · no set yet", true]], preserve: "none" }, "a block of only lights keeps no blocking");
    const override = await opened((scene) => {
      scene.blocking = { version: 2, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] };
      orderedShots(scene).find((candidate) => candidate.id === "sh_12")!.staging = { version: 1, cast: [{ sheetId: "maren-kest", x: 2, z: 0 }], sets: [], keys };
    });
    assert.deepEqual(override, { value: "camera", choices: [["Nothing", false], ["This shot", false], ["The scene · shot has own marks", true], ["The place · no set yet", true]], preserve: "camera" }, "a shot with its own marks cannot keep the scene's");
    const place = await opened((scene, state) => {
      const plan = vigilPlan();
      scene.inherits = { ...scene.inherits, location: plan.sheetId };
      state.world!.placePlans = [plan];
    });
    assert.equal(place.value, "place");
    assert.deepEqual(place.choices.at(-1), ["The place · set", false]);
    assert.equal(place.preserve, "place", "the room is available before the scene has marks or the shot a camera");
    const oneKey = await opened((scene) => {
      orderedShots(scene).find((candidate) => candidate.id === "sh_12")!.staging = { version: 1, cast: [], sets: [], keys: [keys[0]!] };
    });
    assert.deepEqual(oneKey.choices[1], ["This shot · no marks yet", true], "a camera of one key is not one the build can keep");
  });

  it("Quick layout over a shot's own marks keeps them, and writes no first shared block over them (codex on PR 1903)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    scene.blocking = undefined;
    const own = { cast: [{ sheetId: "maren-kest", x: 3.25, z: -1.5 }], sets: [{ name: "kept rail", x: 0, z: -2, w: 4, h: 1, d: 0.2 }] };
    orderedShots(scene).find((candidate) => candidate.id === "sh_12")!.staging = {
      version: 2, ...structuredClone(own), keys: [{ t: 0, p: [5, 2.4, 6], l: [2, 1.1, -1] }, { t: 4, p: [4, 2.4, 5], l: [2, 1.1, -1] }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click([...q(mounted, ".fy-swstage__construction")!.querySelectorAll("button")].find((button) => button.textContent === "Quick layout") as unknown as HTMLElement);
    assert.ok(stageItem(mounted, "kept rail"), "the shot's own set stands in the draft");
    await click(all(mounted, '[data-testid="stage-draft"] button').find((button) => button.textContent === "Keep")!);
    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.equal(command.blocking, undefined, "no generated block over the shot's marks");
    assert.deepEqual([command.staging?.cast, command.staging?.sets], [own.cast, own.sets], "the shot keeps its own marks");
  });

  it("holds an AI blockout as an editable private draft until Keep, including object motion and provenance",async()=>{
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));const mounted=await mount();
    await openStage(mounted);
    await click(all(mounted,"button").find(button=>button.textContent==="Build with Arke")!);
    const request=sent.find((message):message is Extract<ClientMessage,{kind:"stage-construct"}>=>message.kind==="stage-construct");
    assert.ok(request);
    const staging={keys:[{t:0,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]},{t:4,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]}],objectMotions:[{group:"vehicle",keys:[{t:0,p:[0,0,0] as [number,number,number]},{t:4,p:[0,0,5] as [number,number,number]}]}],authorship:{model:"test/vision",sourceVersion:request.baseVersion,assumptions:["Vehicle is stationary at opening."],assessment:"Framing inspected.",inspectedFrames:6}};
    await apply({type:"stage.construction",at:"2026-09-06T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"working",round:0,detail:"Inspecting next",draft:{staging,cast:[],sets:[],assumptions:[],assessment:"Draft",inspected:[]}});
    // Keep waits for construction to finish (issue 1127): while the build works there is no Keep
    // to press at all (design turn 229f), so an in-flight draft cannot be presented as saved.
    assert.equal(q(mounted,'[data-testid="stage-draft"]'), null, "no Keep while the build works");
    assert.equal(sent.some(message=>message.kind==="scene-command"), false, "an in-flight draft cannot be presented as saved");
    await apply({type:"stage.construction",at:"2026-09-06T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"ready",round:2,detail:"Ready",draft:{staging,cast:[{sheetId:"maren-kest",parent:"vehicle",x:0,z:0}],sets:[{name:"Vehicle",group:"vehicle",x:0,z:0,w:2,h:1,d:4,solid:true}],assumptions:[],assessment:"Inspected",inspected:[]}});
    assert.equal(sent.some(message=>message.kind==="scene-command"),false,"AI construction does not file changes");
    assert.match(q(mounted,'[data-testid="stage-draft"]')?.textContent??"",/^Arke’s blockout/,"the draft bar says who made the draft (231b)");
    await click(q(mounted,".fy-swstage__notesbtn")!);
    assert.match(q(mounted,'[data-testid="stage-notes"]')?.textContent??"",/round 2 · \d+ calls · \d+:\d\dInspected/,"the build's own account is Arke's notes, apart from the bar (231c)");
    await click(all(mounted,'[data-testid="stage-draft"] button').find(button=>button.textContent==="Keep")!);
    const write=sent.find((message):message is Extract<ClientMessage,{kind:"scene-command"}>=>message.kind==="scene-command");
    assert.equal(write?.command.kind,"edit-stage");if(write?.command.kind!=="edit-stage")return;
    assert.equal(write.command.blocking,undefined,"shared blocking is untouched");
    assert.deepEqual(write.command.staging?.objectMotions,staging.objectMotions);
    assert.deepEqual(write.command.staging?.authorship,staging.authorship);
    assert.equal(write.command.staging?.cast?.[0]?.parent,"vehicle");
  });

  it("shows a tool build as a working log, a line per step as it lands (issue 1823, turn 229f)",async()=>{
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));const mounted=await mount();
    await openStage(mounted);
    await click(all(mounted,"button").find(button=>button.textContent==="Build with Arke")!);
    const request=sent.find((message):message is Extract<ClientMessage,{kind:"stage-construct"}>=>message.kind==="stage-construct");
    assert.ok(request);
    const base={type:"stage.construction" as const,at:"2026-10-17T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"working" as const,round:0};
    const staging={keys:[{t:0,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]},{t:4,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]}]};
    await apply({...base,detail:"read plate",step:{label:"read plate",detail:"Deck"},calls:0});
    await apply({...base,detail:"deck · room 8 × 10 × 4",step:{label:"deck · room 8 × 10 × 4",detail:"kit"},calls:2,draft:{staging,cast:[],sets:[{name:"deck",x:0,z:0,w:8,h:4,d:10}],assumptions:[],assessment:"",inspected:[]}});
    await apply({...base,round:1,detail:"check",step:{label:"check",detail:"180° · standoff · speed · clear"},calls:7});
    const log=q(mounted,'[data-testid="stage-build-log"]');
    assert.ok(log,"the log stands over the viewport while the build works");
    assert.match(log?.textContent??"",/round 1 · 7 calls · 0:0\d/);
    const lines=all(mounted,".fy-swstage__logstep");
    assert.deepEqual(lines.map(line=>line.querySelector("span:nth-child(2)")?.textContent),["read plate","deck · room 8 × 10 × 4","check"]);
    assert.deepEqual(lines.map(line=>line.getAttribute("data-state")),["ok","ok","run"],"the latest step is the one running");
    assert.match(q(mounted,'[data-testid="workspace-stage"]')?.textContent??"",/building/);
    assert.equal(q(mounted,'[data-testid="stage-draft"]'),null,"the draft bar waits for the build to finish");
    await apply({...base,status:"ready",round:1,detail:"Ready",draft:{staging,cast:[],sets:[{name:"deck",x:0,z:0,w:8,h:4,d:10}],assumptions:[],assessment:"Deck built.",inspected:[]}});
    assert.equal(q(mounted,'[data-testid="stage-build-log"]'),null,"the log goes when the build is done");
  });

  it("keeps a build's lights and atmosphere on a scene that had no blocking, without its marks (issue 1825)",async()=>{
    const state=structuredClone(FIXTURE_STATE) as ClientState;
    const scene=state.world!.productions.find(p=>p.meta.id==="saltlight")!.scenes.find(s=>s.id==="sc_04")!;
    delete (scene as {blocking?:unknown}).blocking;
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));const mounted=await mountState(state);
    await openStage(mounted);
    await click(all(mounted,"button").find(button=>button.textContent==="Build with Arke")!);
    const request=sent.find((message):message is Extract<ClientMessage,{kind:"stage-construct"}>=>message.kind==="stage-construct");
    assert.ok(request);
    const staging={keys:[{t:0,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]},{t:4,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]}]};
    const lights=[{name:"lamp",kind:"point" as const,colour:"#ffb867",strength:7,x:0,y:1.5,z:0}];
    const atmosphere={time:"night" as const};
    await apply({type:"stage.construction",at:"2026-09-06T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"ready",round:1,detail:"Ready",draft:{staging,cast:[{sheetId:"maren-kest",x:0,z:0}],sets:[],lights,atmosphere,assumptions:[],assessment:"Inspected",inspected:[]} as never});
    await click(all(mounted,'[data-testid="stage-draft"] button').find(button=>button.textContent==="Keep")!);
    const write=sent.find((message):message is Extract<ClientMessage,{kind:"scene-command"}>=>message.kind==="scene-command");
    assert.equal(write?.command.kind,"edit-stage");if(write?.command.kind!=="edit-stage")return;
    assert.deepEqual(write.command.blocking?.lights,lights,"the build's lights are kept, not dropped");
    assert.deepEqual(write.command.blocking?.atmosphere,atmosphere);
    assert.deepEqual([write.command.blocking?.cast,write.command.blocking?.sets],[[],[]],"the marks stay this shot's own");
    assert.equal(write.command.staging?.cast?.[0]?.sheetId,"maren-kest");
  });

  it("reviews a build under its own lights, sends only what Start from shows, and Discard takes the note (issue 1865)",async()=>{
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));const mounted=await mount();
    await openStage(mounted);
    // Start from on an empty stage (231e): every choice is drawn, and only Nothing can be chosen.
    const from=q(mounted,'select[aria-label="Start from"]') as HTMLSelectElement;
    assert.deepEqual([...from.querySelectorAll("option")].map(option=>[option.textContent,option.hasAttribute("disabled")]),[["Nothing",false],["This shot · no marks yet",true],["The scene · no blocking yet",true],["The place · no set yet",true]]);
    assert.equal(from.value,"none");
    assert.equal(from.parentElement?.querySelector(".ui-select__mark")?.textContent,"start from");
    await click(all(mounted,"button").find(button=>button.textContent==="Build with Arke")!);
    const request=sent.find((message):message is Extract<ClientMessage,{kind:"stage-construct"}>=>message.kind==="stage-construct");
    assert.ok(request);
    assert.equal(request.preserve,"none","what Start from does not show is not sent: a hidden blocking preserve refused every set");
    const staging={keys:[{t:0,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]},{t:4,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]}]};
    const lights=[{name:"desk lamp",kind:"point" as const,colour:"#ffb867",kelvin:3000,strength:6,x:0,y:1.2,z:0}];
    await apply({type:"stage.construction",at:"2026-10-19T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"ready",round:1,detail:"Blockout ready to review. Keep applies this shot's override.",draft:{staging,cast:[{sheetId:"maren-kest",x:0,z:0}],sets:[],lights,atmosphere:{time:"night"},assumptions:[],assessment:"A warm desk lamp at night.",inspected:[]} as never});
    const lines=all(mounted,'[data-testid="stage-light-line"]').map(line=>line.querySelector("span:nth-child(2)")?.textContent);
    assert.ok(lines.includes("desk lamp"),"the build's lamp is on the Stage it is reviewed on, not only in what Keep writes");
    assert.match(q(mounted,'[data-testid="stage-draft"]')?.textContent??"",/\+light · desk lamp/,"the bar counts the build's lamp");
    assert.doesNotMatch(q(mounted,'[data-testid="stage-draft"]')?.textContent??"",/A warm desk lamp/,"and says nothing in the model's words");
    await click(all(mounted,"button").find(button=>button.textContent?.trim()==="Add light")!);
    assert.equal(q(mounted,".fy-swstage__who")?.textContent,"Arke’s blockout · edited","a light the person adds to Arke's draft is their edit (codex on PR 1904)");
    await click(q(mounted,".fy-swstage__notesbtn")!);
    assert.ok(q(mounted,'[data-testid="stage-notes"]'));
    await click(q(mounted,'[data-testid="stage-draft"] [aria-label="Discard"]')!);
    assert.equal(q(mounted,'[data-testid="stage-draft"]'),null,"nothing is waiting for review after Discard");
    assert.equal(q(mounted,'[data-testid="stage-notes"]'),null,"and the notes went with the draft");
    assert.equal(all(mounted,'[data-testid="stage-light-line"]').some(line=>line.textContent?.includes("desk lamp")),false,"and its lamp went with it");
  });

  it("says what a build changed in the draft bar, counted from its diff, and Keep or Discard clears it with its notes (231b, 231c, issue 1892)",async()=>{
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));
    const state=structuredClone(FIXTURE_STATE) as ClientState;
    const scene=state.world!.productions.find(candidate=>candidate.meta.id==="saltlight")!.scenes.find(candidate=>candidate.id==="sc_04")!;
    const keys=[{t:0,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]},{t:4,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]}];
    (orderedShots(scene).find(candidate=>candidate.id==="sh_12") as {staging?:unknown}).staging={version:1,cast:[],sets:[],keys};
    const mounted=await mountState(state);
    await openStage(mounted);
    await click(all(mounted,"button").find(button=>button.textContent==="Build with Arke")!);
    const request=sent.find((message):message is Extract<ClientMessage,{kind:"stage-construct"}>=>message.kind==="stage-construct")!;
    const kit=(name:string,kind:string,x:number)=>({name,kit:{kind},x,z:1,w:0.9,h:0.9,d:0.9,solid:true});
    const draft={
      staging:{keys:[{...keys[0]!,p:[1,1.6,5] as [number,number,number]},keys[1]!],performances:[
        {sheetId:"maren-kest",keys:[{t:0,x:1,z:1,pose:"sit" as const},{t:4,x:1,z:1,pose:"sit" as const}]},
        {sheetId:"bray-half-hitch",keys:[{t:0,x:-2,z:-3},{t:4,x:-1,z:0.5,pose:"lean-on" as const}]},
      ]},
      cast:[{sheetId:"maren-kest",x:1,z:1,pose:"sit" as const},{sheetId:"bray-half-hitch",x:-2,z:-3}],
      sets:[
        {name:"lobby",x:0,z:0,w:8,h:5,d:12,kit:{kind:"room",open:["front"],openings:[{wall:"right",kind:"door",at:-2,w:1.2,h:2.2},{wall:"right",kind:"door",at:2,w:1.2,h:2.2}]}},
        kit("armchair","armchair",1),kit("armchair 2","armchair",2),kit("planter","planter",3),kit("lamp","lamp",-1),
      ],
      lights:["niche wash","lamp","pendant","strip","strip 2"].map((name,index)=>({name,kind:"point",colour:"#ffb867",kelvin:3000,strength:4,x:index,y:2,z:0})),
      assumptions:["The lifts are on the right wall."],assessment:"Matched the plate at 18 mm.",inspected:["camera"],
    };
    await apply({type:"stage.construction",at:"2026-10-19T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"ready",round:1,calls:38,detail:"Blockout built; the model did not finish it. Review before keeping.",draft} as never);
    const bar=()=>q(mounted,'[data-testid="stage-draft"]');
    assert.equal(bar()?.querySelector(".fy-swstage__who")?.textContent,"Arke’s blockout");
    const chips=[...bar()!.querySelectorAll(".fy-swstage__chip")].map(chip=>chip.textContent);
    assert.deepEqual(chips.map(chip=>chip?.replace(/ .*/,"")),["+room","+4kit","+5lights","+Maren","+bray-half-hitch","~camera"],"231b's order: the set, the lights, the cast, the camera");
    assert.ok(chips.includes("+Maren Kest sits"),String(chips));
    assert.ok(chips.some(chip=>/^\+\S+ walks · leans$/.test(chip??"")),String(chips));
    assert.ok(chips.includes("+room · 2 doors")&&chips.includes("+4kit")&&chips.includes("+5lights"),String(chips));
    const counted=[...bar()!.querySelectorAll(".fy-swstage__chip > b")].reduce((sum,mark)=>sum+(Number(mark.textContent!.slice(1))||1),0);
    assert.equal(counted,13);
    assert.match(q(mounted,".fy-swstage__panel")?.textContent??"",/draft · 13 changes/,"the chips add up to the stage list's header");
    assert.equal(bar()?.querySelector('[data-changed="true"]')?.textContent,"~","changed in the warning colour, added in the success colour");
    assert.equal(stageItem(mounted,"camera").querySelector(".fy-swstage__glyph")?.textContent,"~");
    assert.equal(stageItem(mounted,"Maren Kest").querySelector(".fy-swstage__glyph")?.textContent,"+");
    assert.doesNotMatch(bar()?.textContent??"",/Matched the plate|lifts|did not finish/,"no sentence in the bar is the model's");
    // Export and Render wait for Keep.
    const way=(text:string)=>all(mounted,".fy-swstage__ways button").find(button=>button.textContent===text) as HTMLButtonElement;
    assert.equal(way("Export playblast").disabled,true);
    assert.equal(way("Render with this").disabled,true);
    assert.match(q(mounted,".fy-swstage__block--ways")?.textContent??"",/after Keep/);
    // Arke's notes: the model's words and the run, a warning in the warning colour.
    await click(q(mounted,".fy-swstage__notesbtn")!);
    const notes=q(mounted,'[data-testid="stage-notes"]')!;
    assert.match(notes.textContent??"",/round 1 · 38 calls · \d+:\d\d/);
    assert.match(notes.textContent??"",/Matched the plate at 18 mm\.The lifts are on the right wall\./);
    assert.equal(notes.querySelector('[data-warn="true"]')?.textContent,"Blockout built; the model did not finish it. Review before keeping.");
    await click(all(mounted,'[data-testid="stage-draft"] button').find(button=>button.textContent==="Keep")!);
    const write=sent.find((message):message is Extract<ClientMessage,{kind:"scene-command"}>=>message.kind==="scene-command");
    assert.equal(write?.command.kind,"edit-stage");if(write?.command.kind!=="edit-stage")return;
    assert.equal(write.command.blocking?.lights?.length,5,"Keep writes the build's lights with its blocking, in one command");
    assert.equal(write.command.staging?.sets?.length,5);
    // The kept version lands: the bar and the notes go with the draft.
    const landed=structuredClone(state);
    const landedScene=landed.world!.productions.find(candidate=>candidate.meta.id==="saltlight")!.scenes.find(candidate=>candidate.id==="sc_04")!;
    landedScene.version+=1;landedScene.blocking={version:1,...write.command.blocking!} as never;
    (orderedShots(landedScene).find(candidate=>candidate.id==="sh_12") as {staging?:unknown}).staging={version:2,...write.command.staging};
    await act(async()=>__setStateForTest(landed));
    assert.equal(bar(),null,"Keep clears the bar");
    assert.equal(q(mounted,'[data-testid="stage-notes"]'),null,"and the notes");
    assert.ok(q(mounted,".fy-swstage__construction"),"the line is back");
  });

  it("holds a build that changed only the lights for Keep or Discard (issue 1865)",async()=>{
    const state=structuredClone(FIXTURE_STATE) as ClientState;
    const scene=state.world!.productions.find(p=>p.meta.id==="saltlight")!.scenes.find(s=>s.id==="sc_04")!;
    const shot=orderedShots(scene).find(s=>s.id==="sh_12")!;
    const keys=[{t:0,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]},{t:4,p:[0,1.5,4] as [number,number,number],l:[0,1,0] as [number,number,number]}];
    shot.durationSec=4;
    shot.staging={version:3,cast:[{sheetId:"maren-kest",x:0,z:0}],sets:[],keys};
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));const mounted=await mountState(state);
    await openStage(mounted);
    await click(all(mounted,"button").find(button=>button.textContent==="Build with Arke")!);
    const request=sent.find((message):message is Extract<ClientMessage,{kind:"stage-construct"}>=>message.kind==="stage-construct");
    assert.ok(request);
    const lights=[{name:"desk lamp",kind:"point" as const,colour:"#ffb867",strength:6,x:0,y:1.2,z:0}];
    await apply({type:"stage.construction",at:"2026-10-19T12:00:00Z",worldId:request.worldId,requestId:request.requestId,sceneId:request.sceneId,shotId:request.shotId,baseVersion:request.baseVersion,status:"ready",round:1,detail:"Ready",draft:{staging:{keys},cast:[{sheetId:"maren-kest",x:0,z:0}],sets:[],lights,assumptions:[],assessment:"Lit.",inspected:[]} as never});
    assert.ok(q(mounted,'[data-testid="stage-draft"]'),"a lights-only build still has something to keep");
    await click(all(mounted,'[data-testid="stage-draft"] button').find(button=>button.textContent==="Keep")!);
    const write=sent.find((message):message is Extract<ClientMessage,{kind:"scene-command"}>=>message.kind==="scene-command");
    assert.equal(write?.command.kind,"edit-stage");if(write?.command.kind!=="edit-stage")return;
    assert.deepEqual(write.command.blocking?.lights,lights);
  });

  it("says a Stage model the harness stopped listing before Build, not after it (issue 1865)",async()=>{
    const state=structuredClone(FIXTURE_STATE) as ClientState;
    state.app.agents=[{name:"stage-designer",description:"Build a Stage",shippedBrief:"Brief",brief:"Brief",model:"anthropic/retired",edited:false}];
    state.app.harnessModelStatus={status:"ready"};
    state.app.harnessModels=[{id:"sonnet",provider:"anthropic",displayName:"Sonnet"}];
    const sent:ClientMessage[]=[];__setBridgeForTest(capture(sent));const mounted=await mountState(state);
    await openStage(mounted);
    const build=all(mounted,"button").find(button=>button.textContent==="Build with Arke") as HTMLButtonElement;
    assert.equal(build.disabled,true);
    assert.match(q(mounted,'[data-testid="stage-model-reason"]')?.textContent??"",/anthropic\/retired is no longer available/);
    assert.ok(q(mounted,'[data-testid="stage-model-reason"]')?.classList.contains("fy-swstage__barnote"),"on a line of its own, not squeezing the input");
  });

  for (const entryContext of [
    { kind: "world" },
    { kind: "production", productionId: "saltlight" },
    { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
  ] as const) {
  it(`opens the requested Stage shot after leaving the ${entryContext.kind} conversation`, async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const conversationId = "cv_01J8F3K2QW9VZX4N7M0RTYB6HC";
    const turnId = "turn_01J8F3K2QW9VZX4N7M0RTYB6HC";
    state.world!.conversations = [{
      id: conversationId as never,
      title: "Record shot 13",
      status: "open",
      updatedAt: "2026-09-04T12:00:00.000Z",
      pointCount: 0,
      openProposalCount: 0,
      entryContext,
      notCarried: [],
    }];
    state.worldChat = {
      conversationId,
      status: "open",
      initiative: "collaborate",
      hasMore: false,
      runStatus: null,
      runStartedAt: null,
      retrievalUnavailable: false,
      attachments: [],
      messages: [],
      points: [],
      seq: 3,
      actions: [{
        actionId: "act_01J8F3K2QW9VZX4N7M0RTYB6HC",
        conversationId,
        turnId,
        worldId: FIXTURE_WORLD_ID,
        productionId: "saltlight",
        actorId: "local-user",
        scope: "production",
        actionKind: "world-chat-production-stage-playblast",
        authorityKind: "scene-store",
        cardFamily: "host-action",
        targets: [{ kind: "shot", id: "sh_13", label: "sh_13" }],
        payloadDigest: `sha256:${"a".repeat(64)}`,
        baseObservations: [],
        dependencies: [],
        createdAt: "2026-09-04T12:00:00.000Z",
        authority: { kind: "scene-store", id: "act_01J8F3K2QW9VZX4N7M0RTYB6HC" },
        authorityRevision: 2,
        previewDigest: `sha256:${"b".repeat(64)}`,
        shown: {
          title: "Record a playblast for shot 13",
          consequence: "Records the current Stage.",
          affectedTargets: [{ kind: "shot", id: "sh_13", label: "sh_13" }],
          ripples: [],
          permissionReason: "host-file-access",
          body: { family: "host-action", action: "Record the current Stage", effect: "Files the result." },
        },
        status: "awaiting-host",
        preparedAt: "2026-09-04T12:00:00.000Z",
        availableDecisions: [],
      }],
    } as never;

    state.stagePlayblastRequests = [{
      worldId: FIXTURE_WORLD_ID, conversationId, actionId: "act_01J8F3K2QW9VZX4N7M0RTYB6HC",
      productionId: "saltlight", sceneId: "sc_04", shotId: "sh_13",
    }];
    state.worldChat = null; // Navigation closes the originating chat before the scene mounts.
    const mounted = await mountState(state);
    const stage = q(mounted, '[data-testid="workspace-stage"]');
    assert.ok(stage, "the awaiting host action opens the shot's Stage without another gesture");
    assert.match(q(mounted, ".fy-swstage__head > strong")?.textContent ?? "", /Shot 13/);
    assert.equal(
      all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Stage")?.getAttribute("aria-checked"),
      "true",
    );
    await click(q(mounted, '[data-global-chat-trigger]')!);
    assert.match(dom.document.querySelector('.fy-global-chat[open] .fy-arke__name')?.textContent ?? "", /Shot 13/);
  });
  }

  for (const mismatch of ["worldId", "productionId", "sceneId"] as const) {
    it(`does not record a Stage handoff for another ${mismatch}`, async () => {
      const state = structuredClone(FIXTURE_STATE) as ClientState;
      state.stagePlayblastRequests = [{
        worldId: FIXTURE_WORLD_ID, conversationId: "cv_other", actionId: "act_other",
        productionId: "saltlight", sceneId: "sc_04", shotId: "sh_13", [mismatch]: "other",
      }];
      const mounted = await mountState(state);
      assert.equal(q(mounted, '[data-testid="workspace-stage"]'), null);
    });
  }

  it("never anchors a new camera to a character outside the capped scene block", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const world = state.world!;
    const template = world.sheets.find((sheet) => sheet.id === "maren-kest")!;
    for (let number = 1; number <= 6; number += 1) {
      world.sheets.push({ ...template, id: `player-${number}`, name: `Player ${number}`, links: [] });
    }
    const scene = world.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const [first, second] = orderedShots(scene);
    first!.description = [1, 2, 3, 4, 5].map((number) => `@player-${number}`).join(" ");
    second!.description = "@player-6 enters alone.";
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(q(mounted, '[aria-label="Next shot"]')!);
    await click(all(mounted, '[data-testid="workspace-stage"] button').find((button) => button.textContent === "Quick layout")!);
    await click(all(mounted, '[data-testid="stage-draft"] button').find((button) => button.textContent === "Keep")!);
    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.command.kind, "edit-stage");
    if (command.command.kind !== "edit-stage") return;
    assert.equal(command.command.staging?.keys[0]?.anchor, undefined, "the camera cannot target a figure the block omitted");
    assert.deepEqual(
      command.command.blocking?.cast.map((figure) => figure.sheetId),
      ["player-1", "player-2", "player-3", "player-4", "player-5"],
    );
  });

  it("edits scene blocking by default and forks it only for This shot", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    scene.blocking = { version: 2, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] };
    shot.staging = { version: 1, keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0] }] };

    const shared: ClientMessage[] = [];
    __setBridgeForTest(capture(shared));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(stageItem(mounted, "Maren Kest"));
    await click(stageLink(mounted, "Set a walk"));
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const sharedCommand = (shared.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(sharedCommand.kind, "edit-stage");
    if (sharedCommand.kind !== "edit-stage") return;
    assert.equal(sharedCommand.staging, undefined, "moving shared cast does not rewrite the camera");
    assert.deepEqual(sharedCommand.blocking?.cast[0]?.to, [0.4, -3.4]);

    const local: ClientMessage[] = [];
    __setBridgeForTest(capture(local));
    const remounted = await mountState(structuredClone(state));
    await openStage(remounted);
    await click(all(remounted, ".fy-swstage__chips button").find((button) => button.textContent === "This shot")!);
    await click([...q(remounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const localCommand = (local.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(localCommand.kind, "edit-stage");
    if (localCommand.kind !== "edit-stage") return;
    assert.equal(localCommand.blocking, undefined);
    assert.deepEqual(localCommand.staging?.cast, scene.blocking.cast);
  });

  it("promotes private blocking when returning to a Scene with no shared block", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    delete scene.blocking;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    const privateBlocking = {
      cast: [{ sheetId: "maren-kest", x: 2, z: 2 }],
      sets: [{ name: "salt flats", x: 0, z: 0, w: 8, h: 0.2, d: 8 }],
    };
    const keys = [
      { t: 0, p: [0, 1.5, 3] as [number, number, number], l: [0, 1.2, 0] as [number, number, number] },
      { t: 4, p: [0, 1.5, 2] as [number, number, number], l: [0, 1.2, 0] as [number, number, number] },
    ];
    shot.staging = {
      version: 1,
      ...privateBlocking,
      keys,
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(all(mounted, ".fy-swstage__chips button").find((button) => button.textContent === "Scene")!);
    assert.ok(stageItem(mounted, "Maren Kest"), "the promoted cast remains visible");

    const updated = structuredClone(state);
    const updatedScene = updated.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    updatedScene.version += 1;
    const updatedShot = orderedShots(updatedScene).find((candidate) => candidate.id === "sh_12")!;
    const updatedBlocking = { ...privateBlocking, cast: [{ sheetId: "maren-kest", x: 7, z: 1 }] };
    updatedShot.staging = { ...updatedShot.staging!, version: 2, ...updatedBlocking };
    await act(async () => __setStateForTest(updated));
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);

    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.deepEqual(command.blocking, updatedBlocking, "promotion follows the latest authoritative private block");
    assert.deepEqual(command.staging?.keys, keys);
    assert.equal(command.staging?.cast, undefined, "the camera inherits the promoted scene block");
    assert.equal(command.staging?.sets, undefined, "the private override is removed");
  });

  it("adopts shared blocking created while a private block is awaiting promotion", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    delete scene.blocking;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.staging = {
      version: 1,
      cast: [{ sheetId: "maren-kest", x: 2, z: 2 }],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0] }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(stageItem(mounted, "Maren Kest"));
    await click(stageLink(mounted, "Set a walk"));
    // Pressing the selected line again clears the selection: the shot's form, with the scope, is back.
    await click(stageItem(mounted, "Maren Kest"));
    await click(all(mounted, ".fy-swstage__chips button").find((button) => button.textContent === "Scene")!);

    const updated = structuredClone(state);
    const updatedScene = updated.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    updatedScene.version += 1;
    updatedScene.blocking = { version: 1, cast: [{ sheetId: "maren-kest", x: 9, z: 1 }], sets: [] };
    await act(async () => __setStateForTest(updated));
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);

    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.equal(command.blocking, undefined, "the newer shared block is not overwritten by the pending promotion");
    assert.equal(command.staging?.cast, undefined, "the private override is still removed");
  });

  it("creates a shared block when the private block being promoted is empty", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    delete scene.blocking;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.staging = {
      version: 1,
      cast: [],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0] }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(all(mounted, ".fy-swstage__chips button").find((button) => button.textContent === "Scene")!);
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);

    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.deepEqual(command.blocking, { cast: [], sets: [] });
    assert.equal(command.staging?.cast, undefined);
    assert.equal(command.staging?.sets, undefined);
  });

  it("freezes blocking while a promotion command is landing", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    delete scene.blocking;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    const blocking = { cast: [{ sheetId: "maren-kest", x: 2, z: 2 }], sets: [] };
    const keys = [{ t: 0, p: [0, 1.5, 3] as [number, number, number], l: [0, 1.2, 0] as [number, number, number] }];
    shot.staging = { version: 1, ...blocking, keys };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(all(mounted, ".fy-swstage__chips button").find((button) => button.textContent === "Scene")!);
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    await click(stageItem(mounted, "Maren Kest"));
    const walk = stageLink(mounted, "Set a walk") as HTMLButtonElement;
    assert.equal(walk.disabled, true);
    await click(walk);

    const landed = structuredClone(state);
    const landedScene = landed.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    landedScene.version += 1;
    landedScene.blocking = { version: 1, ...blocking };
    const landedShot = orderedShots(landedScene).find((candidate) => candidate.id === "sh_12")!;
    landedShot.staging = { version: 2, keys };
    await act(async () => __setStateForTest(landed));

    assert.equal(sent.filter((message) => message.kind === "scene-command").length, 1);
    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null);
    // She still stands where she was: the walk pressed while frozen never landed (229a's words).
    assert.match(stageItem(mounted, "Maren Kest").textContent ?? "", /stands$/);
    assert.doesNotMatch(stageItem(mounted, "Maren Kest").textContent ?? "", /walks/);
  });

  it("rebases the untouched half of a Stage draft when a newer scene snapshot arrives", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    scene.blocking = { version: 2, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] };
    shot.staging = { version: 1, keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0] }] };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);

    await click(stageItem(mounted, "camera"));
    await click(q(mounted, '[aria-label="Raise"]')!);
    const blockingMoved = structuredClone(state);
    const newerScene = blockingMoved.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    newerScene.version += 1;
    newerScene.blocking = { version: 3, cast: [{ sheetId: "maren-kest", x: 5, z: 1 }], sets: [] };
    const newerShot = orderedShots(newerScene).find((candidate) => candidate.id === "sh_12")!;
    newerShot.staging = { ...newerShot.staging!, cast: [{ sheetId: "maren-kest", x: 7, z: 2 }], sets: [] };
    await act(async () => __setStateForTest(blockingMoved));
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const cameraCommand = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(cameraCommand.kind, "edit-stage");
    if (cameraCommand.kind !== "edit-stage") return;
    assert.ok(cameraCommand.staging, "the camera move remains a draft");
    assert.equal(cameraCommand.staging.cast?.[0]?.x, 7, "the newer private scope survives the camera draft");
    assert.equal(cameraCommand.blocking, undefined, "the newer shared block is not written back");

    const secondState = structuredClone(state);
    const secondSent: ClientMessage[] = [];
    __setBridgeForTest(capture(secondSent));
    const second = await mountState(secondState);
    await openStage(second);
    await click(all(second, ".fy-swstage__item").find((item) => item.querySelector("span:nth-child(2)")?.textContent === "Maren Kest")!);
    await click(all(second, ".fy-swstage__link").find((link) => link.textContent === "Set a walk")!);
    const cameraMoved = structuredClone(secondState);
    const cameraScene = cameraMoved.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    cameraScene.version += 1;
    const cameraShot = orderedShots(cameraScene).find((candidate) => candidate.id === "sh_12")!;
    cameraShot.staging = { version: 2, keys: [{ t: 0, p: [0, 2, 8], l: [0, 1.2, 0] }] };
    await act(async () => __setStateForTest(cameraMoved));
    await click([...q(second, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const blockingCommand = (secondSent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(blockingCommand.kind, "edit-stage");
    if (blockingCommand.kind !== "edit-stage") return;
    assert.ok(blockingCommand.blocking, "the blocking move remains a draft");
    assert.equal(blockingCommand.staging, undefined, "the newer camera is not written back");
  });

  it("rebases shared blocking while a private shot is returning to Scene scope", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    scene.blocking = { version: 2, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] };
    shot.staging = {
      version: 1,
      cast: [{ sheetId: "maren-kest", x: 2, z: 2 }],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1.2, 0] }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(all(mounted, ".fy-swstage__chips button").find((button) => button.textContent === "Scene")!);

    const moved = structuredClone(state);
    const movedScene = moved.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    movedScene.version += 1;
    movedScene.blocking = { version: 3, cast: [{ sheetId: "maren-kest", x: 9, z: 1 }], sets: [] };
    await act(async () => __setStateForTest(moved));
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.equal(command.blocking, undefined, "returning to inherited scope does not rewrite shared blocking");
    assert.equal(command.staging?.cast, undefined, "the private override is removed");
  });

  it("retires a camera draft when a newer snapshot removes that camera", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    orderedShots(scene)[0]!.staging = { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1, 0] }] };
    const mounted = await mountState(state);
    await openStage(mounted);
    await click(stageItem(mounted, "camera"));
    await click(q(mounted, '[aria-label="Raise"]')!);

    const cleared = structuredClone(state);
    const clearedScene = cleared.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    clearedScene.version += 1;
    delete orderedShots(clearedScene)[0]!.staging;
    await act(async () => __setStateForTest(cleared));

    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null);
    assert.match(q(mounted, '[data-testid="workspace-stage"]')?.textContent ?? "", /Nothing staged yet/);
  });

  it("reads a staged shot back: readouts, keys on the track, Keep after a nudge, and the playblast state", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    (shot as { staging?: unknown }).staging = {
      version: 2,
      cast: [{ sheetId: "maren-kest", x: 0, z: 0, to: [0.4, -3.4] }],
      sets: [{ name: "The Vigil", x: -3.4, z: -3.4, w: 4.4, h: 2.9, d: 1.1 }],
      keys: [
        { t: 0, p: [0, 1.55, 3], l: [0, 1.25, 0], anchor: "maren-kest", track: "maren-kest" },
        { t: 2, p: [-2.5, 1.5, 0.2], l: [0, 1.25, 0], anchor: "maren-kest", track: "maren-kest" },
        { t: 4, p: [0, 1.45, -2.9], l: [0, 1.25, 0], anchor: "maren-kest", track: "maren-kest" },
      ],
    };
    const mounted = await mountState(state);
    await openStage(mounted);
    const stage = q(mounted, '[data-testid="workspace-stage"]')!;
    // The staging's words sit on the Stage's head, the page's one line (turn 231a), beside the full-screen glyph.
    assert.match(q(mounted, ".fy-swstage__version")?.textContent ?? "", /v2 · 3 keys · orbit/);
    assert.match(stageItem(mounted, "Maren Kest").textContent ?? "", /walks/);
    assert.match(stage.textContent ?? "", /not filed/);
    // The camera's numbers are on the camera's form (turn 144): the value in its box, the unit beside it.
    await click(stageItem(mounted, "camera"));
    const height = () => (q(mounted, '[aria-label="Camera height"]') as HTMLInputElement).value;
    assert.equal(height(), "1.55", "the camera readout is in metres");
    assert.equal(q(mounted, '[aria-label="Camera height"]')!.nextElementSibling?.textContent, "m");
    assert.equal(all(mounted, ".fy-swstage__chips button").find((chip) => chip.textContent === "Maren Kest")?.getAttribute("data-on"), "true", "the key rides with Maren");
    assert.equal(all(mounted, ".fy-swstage__key").length, 3);
    assert.equal(all(mounted, ".fy-swstage__key[data-mid=\"true\"]").length, 1, "only interior keys retime");
    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null);

    // A move in hand cannot be rendered: the session is prepared from the KEPT staging.
    await click(q(mounted, '[aria-label="Raise"]')!);
    const held = [...stage.querySelectorAll("button")].find((button) => button.textContent === "Render with this") as unknown as HTMLButtonElement;
    assert.equal(held.disabled, true, "Render waits for Keep");
    assert.equal(held.getAttribute("title"), "Keep the move first");
    await click(q(mounted, '[data-testid="stage-draft"] [aria-label="Discard"]')!);
    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null);

    // A kept camera still needs a current exported reference before the Stage handoff.
    const render = [...stage.querySelectorAll("button")].find(button=>button.textContent==="Render with this") as unknown as HTMLButtonElement;
    assert.equal(render.disabled,true,"an unfiled blockout cannot claim motion-reference delivery");
    const beforeRender=sent.length;
    await click(render);
    assert.equal(sent.length,beforeRender);

    // A nudge is a draft: nothing is written until Keep, and Keep writes the next version.
    await click(q(mounted, '[aria-label="Raise"]')!);
    assert.equal(height(), "1.65");
    const moved = q(mounted, '[data-testid="stage-draft"]')!;
    assert.match(moved.textContent ?? "", /^Changes~camera · /, "the bar names the camera as what changed (231b)");
    const before = sent.length;
    await click([...moved.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    assert.equal(sent.length, before + 1);
    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.command.kind, "edit-stage");
    if (command.command.kind !== "edit-stage") return;
    const kept = command.command.staging;
    assert.ok(kept);
    assert.equal("version" in kept, false);
    assert.equal(kept.keys[0]?.p[1], 1.65);

    // Keep freezes edits until the authoritative scene lands; the draft remains in case it refuses.
    const pendingLower = q(mounted, '[aria-label="Lower"]') as HTMLButtonElement;
    assert.equal(pendingLower.disabled, true);
    await click(pendingLower);
    assert.equal(height(), "1.65", "a disabled control cannot move the pending draft");

    const landed = structuredClone(state);
    const landedScene = landed.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    landedScene.version += 1;
    const landedShot = orderedShots(landedScene).find((candidate) => candidate.id === "sh_12")!;
    landedShot.staging = { ...landedShot.staging!, ...kept, version: landedShot.staging!.version + 1 };
    await act(async () => __setStateForTest(landed));
    assert.ok(q(mounted, '[data-testid="stage-draft"]') === null, "the landed draft retires");
    assert.equal(height(), "1.65");

    // Returning to the newly kept height is not a move at all.
    await click(q(mounted, '[aria-label="Lower"]')!);
    assert.equal(height(), "1.55");
    assert.ok(q(mounted, '[data-testid="stage-draft"]'));
    await click(q(mounted, '[aria-label="Raise"]')!);
    assert.ok(q(mounted, '[data-testid="stage-draft"]') === null);

    // Discard returns a later draft to the camera that actually landed.
    await click(q(mounted, '[aria-label="Lower"]')!);
    await click(q(mounted, '[aria-label="Lower"]')!);
    assert.equal(height(), "1.45");
    await click(q(mounted, '[data-testid="stage-draft"] [aria-label="Discard"]')!);
    assert.ok(q(mounted, '[data-testid="stage-draft"]') === null);
    assert.equal(height(), "1.65");
  });

  it("marks a blocked walk whose implied speed is too fast", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.durationSec = 3;
    shot.staging = {
      version: 1,
      cast: [{ sheetId: "maren-kest", x: 0, z: 0, to: [20, 0] }],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1, 0] }, { t: 3, p: [0, 1.5, 3], l: [0, 1, 0] }],
    };
    const mounted = await mountState(state);
    await openStage(mounted);
    assert.match(stageItem(mounted, "Maren Kest").textContent ?? "", /Maren Kest.*walks.*too fast/);
  });

  it("shows and edits a figure's greybox pose", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.staging = {
      version: 1,
      cast: [{ sheetId: "maren-kest", x: 0, z: 0, pose: "sit" }],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1, 0] }, { t: 4, p: [0, 1.5, 3], l: [0, 1, 0] }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    assert.match(stageItem(mounted, "Maren Kest").textContent ?? "", /sits/);
    await click(stageItem(mounted, "Maren Kest"));
    await chooseOption(q(mounted, '[aria-label="Maren Kest pose"]')!, "lie");
    assert.match(stageItem(mounted, "Maren Kest").textContent ?? "", /lies/);
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.equal(command.staging?.cast?.[0]?.pose, "lie");
  });

  it("adds, names, moves and sizes set massing", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    scene.blocking = { version: 1, cast: [{ sheetId: "maren-kest", x: 0, z: 0 }], sets: [] };
    shot.staging = { version: 1, keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1, 0] }] };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);

    // Add set opens the kit (issue 1819, design turn 229e); a plain box is its first primitive.
    await click(all(mounted, "button").find((button) => button.textContent === "Add set")!);
    await click(all(mounted, '[data-testid="stage-kit-menu"] [role="menuitem"]').find((item) => item.textContent === "Box")!);
    await editInput(q(mounted, '[aria-label="Set 1 name"]') as HTMLInputElement, "counter");
    await editInput(q(mounted, '[aria-label="Set 1 x"]') as HTMLInputElement, "1.5");
    await editInput(q(mounted, '[aria-label="Set 1 width"]') as HTMLInputElement, "2");
    await editInput(q(mounted, '[aria-label="Set 1 height"]') as HTMLInputElement, "0.9");
    assert.match(q(mounted, '[data-testid="stage-draft"]')?.textContent ?? "", /^Changes\+counter/);
    await click(all(mounted, '[data-testid="stage-draft"] button').find((button) => button.textContent === "Keep")!);

    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.deepEqual(command.blocking?.sets, [{ name: "counter", x: 1.5, z: 1, w: 2, h: 0.9, d: 1 }]);
    assert.equal(command.staging, undefined, "set controls use the existing scene-blocking payload");
  });

  it("edits deterministic camera rig character with the staged camera", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    shot.staging = {
      version: 1,
      cast: [],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1, 0] }, { t: 4, p: [0, 1.5, 3], l: [0, 1, 0] }],
      rig: "handheld",
      seed: 42,
      rigIntensity: 1,
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await openStage(mounted);
    await chooseOption(q(mounted, '[aria-label="Camera rig"]')!, "crane");
    await click(q(mounted, '[aria-label="More rig motion"]')!);
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const command = (sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command;
    assert.equal(command.kind, "edit-stage");
    if (command.kind !== "edit-stage") return;
    assert.equal(command.staging?.rig, "crane");
    assert.equal(command.staging?.seed, 42);
    assert.equal(command.staging?.rigIntensity, 1.25);
  });

  it("plays a staging kept before the shot was retimed to its end pose, and repairs it on Keep", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    // Kept when the shot ran eight seconds; the shot is four now.
    (shot as { staging?: unknown }).staging = {
      version: 1,
      cast: [],
      sets: [],
      keys: [
        { t: 0, p: [0, 1.5, 4], l: [0, 1, 0] },
        { t: 2, p: [-2, 1.5, 2], l: [0, 1, 0] },
        { t: 8, p: [0, 1.5, -2], l: [0, 1, 0] },
      ],
    };
    const mounted = await mountState(state);
    await openStage(mounted);
    const stage = q(mounted, '[data-testid="workspace-stage"]')!;
    const keys = all(mounted, ".fy-swstage__key").map((key) => key.getAttribute("title") ?? "");
    assert.match(keys[2]!, /4.0s/, "the end key sits at the shot's length");
    assert.match(keys[1]!, /2.0s/, "an interior key that still fits is left where it was");
    assert.equal(q(mounted, '[data-testid="stage-draft"]'), null, "reading is not a move");

    await click(stageItem(mounted, "camera"));
    await click(q(mounted, '[aria-label="Raise"]')!);
    await click([...q(mounted, '[data-testid="stage-draft"]')!.querySelectorAll("button")].find((button) => button.textContent === "Keep") as unknown as HTMLElement);
    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.command.kind, "edit-stage");
    if (command.command.kind !== "edit-stage") return;
    assert.deepEqual(command.command.staging?.keys.map((key) => key.t), [0, 2, 4]);
    assert.ok(stage);
  });

  it("seeds start and end poses when a key is added to a staging with none", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_12")!;
    // The schema reads a staging with no keys; the Stage must not throw on it.
    (shot as { staging?: unknown }).staging = { version: 1, cast: [], sets: [], keys: [] };
    const mounted = await mountState(state);
    await openStage(mounted);
    assert.equal(all(mounted, ".fy-swstage__key").length, 0);
    await click(q(mounted, '[aria-label="Add a camera key at the playhead"]')!);
    const keys = all(mounted, ".fy-swstage__key").map((key) => key.getAttribute("title") ?? "");
    assert.equal(keys.length, 2, "a first key brings its end pose with it");
    assert.match(keys[0]!, /start · 0.0s/);
    assert.match(keys[1]!, /end · 4.0s/);
    assert.ok(q(mounted, '[data-testid="stage-draft"]'), "and it is a move to keep");
  });

  it("the shot card and the board card say which view of the place rides (issue 3367)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const view = (id: string, name: string, at: string, status: "active" | "superseded" = "active") => ({
      id, name, file: `takes/${id}/view.png`, sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 2, artDirectionVersion: 1, acceptedAt: at, status,
    });
    state.world!.referenceKits.push({
      sheetId: "the-vigil",
      tiles: [],
      // As accepting a view leaves a kit: the labelled sheet built from its views.
      compilations: [{ file: "location-sheet.png", format: "location-sheet", sheetVersion: 2, tiles: ["takes/lv_stair/view.png", "takes/lv_rail/view.png"], compiledAt: "2026-07-02T09:00:00Z", source: "local", accepted: true }],
      locationViews: [view("lv_stair", "From the stair", "2026-07-01T09:00:00Z"), view("lv_rail", "From the rail", "2026-07-02T09:00:00Z")],
      establishingViewId: "lv_stair",
    });
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!;
    // Shot 13 is the reverse: the same place, from the rail.
    (orderedShots(scene).find((candidate) => candidate.id === "sh_13") as { view?: unknown }).view = { location: "the-vigil", viewId: "lv_rail" };
    const mounted = await mountState(state);
    assert.equal(q(mounted, '[data-testid="workspace-row-sh_13"] .fy-swrow__view')?.textContent, "View: From the rail");
    assert.equal(q(mounted, '[data-testid="workspace-row-sh_12"] .fy-swrow__view'), null, "a shot with no view says nothing new");
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const board = q(mounted, "[data-testid=workspace-board-A]")!;
    // After the board's own notes (the fixture's shot 12 was rendered on its own).
    assert.deepEqual([...board.querySelectorAll(".fy-swboard__notes span")].map((line) => line.textContent).filter((text) => text?.startsWith("View")), [
      "View: From the stair · shot 12",
      "View: From the rail · shot 13",
    ], "both sides of the room ride with the board, each with its shot");
  });

  it("a shot whose view was replaced says so on its card and its board's (issue 3367)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    state.world!.referenceKits.push({
      sheetId: "the-vigil",
      tiles: [],
      compilations: [],
      locationViews: [
        { id: "lv_stair", name: "From the stair", file: "takes/lv_stair/view.png", sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 2, artDirectionVersion: 1, acceptedAt: "2026-07-01T09:00:00Z", status: "active" },
        { id: "lv_rail", name: "From the rail", file: "takes/lv_rail/view.png", sourceTakeId: "tk_01J8F3K2QW9VZX4N7M0RTYB6HC", sheetVersion: 2, artDirectionVersion: 1, acceptedAt: "2026-07-02T09:00:00Z", status: "superseded" },
      ],
      establishingViewId: "lv_stair",
    });
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!;
    (orderedShots(scene).find((candidate) => candidate.id === "sh_13") as { view?: unknown }).view = { location: "the-vigil", viewId: "lv_rail" };
    const mounted = await mountState(state);
    const chip = q(mounted, '[data-testid="workspace-row-sh_13"] .fy-swrow__view')!;
    assert.equal(chip.textContent, "View: From the rail · replaced");
    assert.equal(chip.getAttribute("data-tone"), "warning");
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const stale = [...q(mounted, "[data-testid=workspace-board-A]")!.querySelectorAll(".fy-swboard__notes span")].find((line) => line.textContent === "View: From the rail · replaced · shot 13");
    assert.equal(stale?.getAttribute("data-kind"), "warning");
  });

  it("reaches the Stage through the shot's page and draws a staged shot's blocking on the canvas", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene).find((candidate) => candidate.id === "sh_13")!;
    (shot as { staging?: unknown }).staging = {
      version: 1,
      cast: [],
      sets: [],
      keys: [{ t: 0, p: [0, 1.5, 4], l: [0, 1, 0] }, { t: 6, p: [0, 1.5, 4], l: [0, 1, 0] }],
      playblast: { artifactId: "ar_01J8G0000000000000000000A1", version: 1 },
    };
    const mounted = await mountState(state);
    const row = q(mounted, '[data-testid="workspace-row-sh_13"]')!;
    assert.match(row.querySelector(".fy-swrow__playblast")?.textContent ?? "", /staged/);
    await click(row.querySelector(".fy-swrow__chevron") as HTMLElement);
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Stage")!);
    const stage = q(mounted, '[data-testid="workspace-stage"]')!;
    assert.match(q(mounted, ".fy-swstage__head > strong")?.textContent ?? "", /Shot 13/);
    assert.match(q(mounted, ".fy-swstage__version")?.textContent ?? "", /v1 · 2 keys · locked off/);
    assert.match(stage.textContent ?? "", /filed/);

    // The Stage's workspace has no footer (231a): the way back to the scene is on the Shot view.
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Shot")!);
    await click(q(mounted, ".fy-sw__back")!);
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    const block = q(mounted, '[data-testid="flow-node-k:sh_13"]')!;
    assert.equal(block.getAttribute("data-kind"), "block");
    assert.match(block.textContent ?? "", /Staging · shot 13/);
    assert.match(block.textContent ?? "", /playblast filed/);
  });

  it("keeps the empty Arke dock conversation-first", async () => {
    const mounted = await mount();
    const dock = q(mounted, ".fy-arke")!;
    assert.doesNotMatch(dock.textContent ?? "", /What it understood|Wrap up|story author/);
    assert.ok(q(mounted, ".fy-arke__who .fy-mono"), "the head names the subject under the title");
    assert.ok(q(mounted, ".fy-arke__log .fy-bubble--gate"), "the conversation remains the primary surface");
  });

  /*
   * A refusal that names two points and asks which comes first has to put the points on the
   * screen (issue 909). They are put away by default for room, and the person who was told to
   * pick one could not find where.
   */
  it("opens What it understood when a wrap-up is refused", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const conversationId = "cv_01J8F3K2QW9VZX4N7M0RTYB6HC";
    state.world!.conversations = [{
      id: conversationId as never,
      title: "Five shots",
      status: "open",
      updatedAt: "2026-09-06T12:00:00.000Z",
      pointCount: 2,
      openProposalCount: 0,
      entryContext: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
      notCarried: [],
    }];
    state.worldChat = {
      conversationId,
      status: "open",
      initiative: "collaborate",
      hasMore: false,
      runStatus: null,
      runStartedAt: null,
      retrievalUnavailable: false,
      attachments: [],
      messages: [],
      points: ["Lights out", "The count"].map((text, index) => ({
        id: `cand_01J8F3K2QW9VZX4N7M0RTYB6H${index}` as never,
        kind: "point",
        subject: "Scene 4",
        subjectKind: "new shot",
        text,
        settled: true,
        revision: 1,
      })),
      seq: 3,
    } as never;
    const mounted = await mountState(state);
    const isOpen = (): boolean => {
      const details = q(mounted, ".fy-arke__points");
      assert.ok(details, "the points are on the dock");
      return details.hasAttribute("open") || (details as unknown as { open?: boolean }).open === true;
    };
    assert.equal(isOpen(), false, "put away by default (turn 92)");
    await click(all(mounted, "button").find((button) => button.textContent?.startsWith("Wrap up") === true)!);
    const attempt = sent.find(
      (message): message is Extract<ClientMessage, { kind: "world-chat-wrap-up" }> => message.kind === "world-chat-wrap-up",
    );
    assert.ok(attempt, "the press left");
    await apply({
      at: "2026-09-06T12:00:01.000Z",
      type: "world-chat.wrap-up-refused",
      conversationId,
      requestId: attempt.requestId,
      reason: "materialise",
      detail: "“Lights out” and “The count” change the same record and cannot be written together yet. Say which one you want first, and the other can follow.",
    } as never);
    assert.equal(isOpen(), true, "the refusal opens the points it names");
    assert.match(q(mounted, ".fy-panel__refused")?.textContent ?? "", /Lights out/, "and says which two");
  });

  it("keeps durable video plans and their Generation options with the scene owner", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(FIXTURE_STATE);
    await click(all(mounted, "button").find((button) => button.textContent?.trim() === "Show boards")!);
    await click(all(mounted, "button").find((button) => button.textContent?.trim() === "Plan video")!);
    const create = sent.find((message) => message.kind === "dispatch-scene-planned");
    assert.ok(create && create.kind === "dispatch-scene-planned");
    assert.equal(create.sceneFile, "04-the-verse-rises");
    assert.equal(create.mode, "whole-scene");
    assert.equal(create.policy, "review-gated");
    // Nothing chosen per dispatch (SPEC-044 R-34): no read, no master slice, no audio switch, and
    // no acknowledgement, since no guidance was drawn to acknowledge.
    assert.deepEqual(create.acknowledgedRecommendationIds, []);
    assert.equal("performanceAudio" in create, false);
    assert.equal("masterAudio" in create, false);
    assert.equal("audioReferencesDisabled" in create, false);
    await apply({
      at: "2026-08-31T12:00:00Z",
      type: "production.plan-state",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      states: [
        {
          planId: "dp_scene-plan",
          productionId: "saltlight",
          sceneId: "sc_04",
          mode: "whole-scene",
          policy: "review-gated",
          capMicroUsd: 120_000,
          status: "authorized",
          passes: [{
            passIndex: 0, state: "materialised", estimatedMicroUsd: 80_000, askedSec: 7,
            carries: {
              shots: [{ shotId: "sh_12", number: 12 }, { shotId: "sh_13", number: 13 }],
              frame: { shotId: "sh_12", number: 12 },
              place: { sheetId: "the-vigil", name: "The Vigil", rides: true },
              cast: [
                { sheetId: "maren-kest", name: "Maren Kest", voice: "rides", look: "rides" },
                { sheetId: "bray-half-hitch", name: "Bray Half-Hitch", voice: "not-sent", look: "none", voiceReason: "takes no audio" },
                { sheetId: "the-chorister", name: "The Chorister", voice: "rides", look: "kit", voiceReason: "read missing" },
              ],
              timing: [{ shotId: "sh_14", number: 14, kind: "unanchored", durationSec: 5 }],
              promptOverCap: { chars: 5120, limit: 4000 },
            },
          }, {
            // Issue 3185: a pass made from references names no frame and says so.
            passIndex: 1, state: "compiled", estimatedMicroUsd: 40_000, askedSec: 5,
            carries: {
              shots: [{ shotId: "sh_15", number: 15 }],
              fromReferences: true,
              // Issue 3186: the singer whose slice of the song rides with this pass.
              song: { name: "Maren Kest", rides: true },
              cast: [{ sheetId: "maren-kest", name: "Maren Kest", voice: "none", look: "rides" }],
            },
          }, {
            passIndex: 2, state: "compiled", estimatedMicroUsd: 40_000, askedSec: 5,
            carries: {
              shots: [{ shotId: "sh_16", number: 16 }],
              song: { name: "Maren Kest", rides: false, reason: "song not on the Cut" },
              cast: [],
            },
          }],
          spentEstimateMicroUsd: 80_000,
          next: { kind: "await-continue", passIndex: 0 },
        },
        {
          planId: "dp_other-scene",
          productionId: "saltlight",
          sceneId: "sc_elsewhere",
          mode: "whole-scene",
          policy: "review-gated",
          capMicroUsd: 10_000,
          status: "authorized",
          passes: [],
          spentEstimateMicroUsd: 0,
          next: { kind: "none" },
        },
      ],
    });

    // The card's line comes from the recorded summary alone (SPEC-044 R-24, R-25): what rides,
    // what will not and why, and timing as one clause on the pass — while the header, which
    // computes nothing for a dispatch any more (R-3, T-13), carries no shot id at all.
    const card = q(mounted, ".fy-boardcard__mono")?.textContent ?? "";
    assert.match(card, /pass 1 · shots 12–13 · 7\.0s · \$0\.08 · frame: shot 12 · The Vigil: plate · Maren Kest: voice, look · Bray Half-Hitch: voice not sent · takes no audio · The Chorister: voice, sheet · The Chorister: read not sent · read missing · the sample rides · prompt too long · 5120 of 4000 characters · materialised/);
    assert.match(card, /shot 14 · not on the Cut · left out/);
    assert.match(card, /pass 2 · shot 15 · 5\.0s · \$0\.04 · from references · Maren Kest: sings to the song · Maren Kest: look · compiled/);
    assert.match(card, /pass 3 · shot 16 · 5\.0s · \$0\.04 · Maren Kest: song not sent · song not on the Cut · compiled/);
    assert.doesNotMatch(q(mounted, "header")?.textContent ?? "", /sh_\d+|unanchored|Generation timing/);
    // A refusal is the same plain clause in the callout, and nowhere else (R-25).
    await apply({ at: "2026-08-31T12:01:00Z", type: "production.plan-result", requestId: create.requestId, worldId: FIXTURE_WORLD_ID, productionId: "saltlight",
      disposition: "failed", reason: "shots 12 and 13 · overlap on the Cut · fix the timing first" });
    const refused = all(mounted, ".ui-callout, [role=alert]").find((node) => node.textContent?.includes("Plan refused"));
    assert.match(refused?.textContent ?? "", /shots 12 and 13 · overlap on the Cut · fix the timing first/);
    assert.doesNotMatch(q(mounted, "header")?.textContent ?? "", /overlap on the Cut/);
    const optionButtons = all(mounted, "button").filter((button) => button.textContent?.trim() === "Generation options");
    assert.equal(optionButtons.length, 1, "another scene's plan is not actionable here");
    const options = optionButtons[0];
    assert.ok(options, "the retired dispatch contents remain reachable from the scene");
    await click(options);
    assert.match(q(mounted, '[data-testid="generation-options-dp_scene-plan"]')?.textContent ?? "", /Strategy.*pass 1.*\$0\.08/);
    assert.ok(all(mounted, "button").some((button) => button.textContent?.includes("Continue · pass 1")));
  });
});

describe("scene completion is shared with its episode (SPEC-036 R-31)", () => {
  it("always offers Back to episode and keeps completion derived from accepted clips", async () => {
    const episodeId = "ep_the-verse-rises";
    const episodePath = `/w/${FIXTURE_WORLD_ID}/p/saltlight/episodes/${episodeId}`;
    const withEpisode = (complete: boolean): ClientState => {
      const state = structuredClone(FIXTURE_STATE) as ClientState;
      const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
      production.episodes = [{ id: episodeId, version: 1, order: 1, title: "The verse rises", scenes: [scene.id] }];
      production.episodeFiles = { [episodeId]: "01-the-verse-rises" };
      if (!complete) return state;

      const source = production.takes.find((take) => take.kind === "clip")!;
      const takeIds = ["tk_01J8F0000000000000000000C1", "tk_01J8F0000000000000000000C2"];
      const jobIds = ["jb_01J8F0000000000000000000C1", "jb_01J8F0000000000000000000C2"];
      for (const [index, shot] of orderedShots(scene).entries()) {
        const take = {
          ...structuredClone(source),
          id: takeIds[index]!,
          jobId: jobIds[index]!,
          coversShots: [shot.id],
        };
        production.takes.push(take);
        production.selections[shot.id] = { ...production.selections[shot.id], acceptedTakeId: take.id, trimInSec: 0 };
      }
      return state;
    };

    const incomplete = await mountState(withEpisode(false), episodePath);
    const incompleteCard = all(incomplete, ".fy-draftcard").find((card) => card.textContent?.includes("The verse rises"))!;
    assert.match(incompleteCard.textContent ?? "", /Scene 4 · in progress/);
    await click(incompleteCard.querySelector("button") as HTMLElement);
    assert.ok(q(incomplete, '[data-testid="scene-workspace"]'));
    assert.ok(q(incomplete, ".fy-sw__back"), "an incomplete scene can return to its episode");

    const complete = await mountState(withEpisode(true));
    const done = q(complete, ".fy-sw__back")!;
    assert.equal(done.textContent?.trim(), "Back to episode →");
    await click(done);
    assert.ok(q(complete, '[data-screen="episode-detail"]'), "Done navigates back to the owning episode");
    const completeCard = all(complete, ".fy-draftcard").find((card) => card.textContent?.includes("The verse rises"))!;
    assert.match(completeCard.textContent ?? "", /Scene 4 · done/);
  });
});

describe("the shell collapses rather than demanding the width (R-28)", () => {
  it("Arke can be put away and brought back, and the work keeps the room", async () => {
    const mounted = await mount();
    assert.ok(q(mounted, ".fy-arke"), "the dock starts open");
    // The put-away lives on the dock itself (a pin in its head), and a slim rail brings it back.
    await click(q(mounted, '.fy-arke__head [aria-label="Unpin the assistant"]')!);
    assert.ok(q(mounted, ".fy-arke")?.closest("[hidden]"), "put away while preserving the unsent composer");
    assert.equal(q(mounted, '[data-testid="scene-workspace"]')?.getAttribute("data-dock"), "false");
    assert.ok(q(mounted, '[data-testid="workspace-rows"]'), "and the rows are still there");
    const rail = q(mounted, ".fy-sw__rail")!;
    assert.match(rail.textContent ?? "", /Ask Arke/);

    await click(rail);
    assert.ok(dom.document.querySelector('.fy-global-chat[open] .fy-arke'), "and back in the shared panel");
    assert.equal(dom.document.querySelectorAll('.fy-arke').length, 1, "one conversation owner");
    assert.ok(q(mounted, '[data-testid="workspace-rows"]'), "opening Chat preserves the work");
  });
});

describe("selection survives a view switch (T-18)", () => {
  it("a shot chosen in Storyboard is the node current in Flow, and back again", async () => {
    const mounted = await mount();
    const rows = all(mounted, '[data-testid^="workspace-row-"]');
    assert.ok(rows.length >= 2, "the fixture scene has rows to choose between");

    const second = rows[1]!;
    const shotId = second.getAttribute("data-testid")!.replace("workspace-row-", "");
    await click(second.querySelector(".fy-swrow__band") as unknown as HTMLElement);
    assert.equal(second.querySelector(".fy-swrow__band")?.getAttribute("data-selected"), "true");

    const tabs = all(mounted, ".fy-sw__tab");
    await click(tabs.find((tab) => tab.textContent === "Flow")!);
    const flow = q(mounted, '[data-testid="workspace-flow"]');
    assert.ok(flow, "Flow is showing");
    const currentNode = q(mounted, '.fy-swnode[data-selected="true"]');
    assert.ok(currentNode, "the same shot is the current node, not a fresh scene selection");
    assert.match(currentNode.textContent ?? "", /Shot /);

    // And back: the row is still the selected one, so nothing was lost in either direction.
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Storyboard")!);
    const back = q(mounted, `[data-testid="workspace-row-${shotId}"]`);
    assert.equal(back?.querySelector(".fy-swrow__band")?.getAttribute("data-selected"), "true");
  });

  it("Arke retains its subject until the author uses the newly selected subject", async () => {
    const mounted = await mount();
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Scene /);
    const row = all(mounted, '[data-testid^="workspace-row-"]')[0]!;
    await click(row.querySelector(".fy-swrow__band") as unknown as HTMLElement);
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Scene /);
    await click(([...(dom.document.querySelectorAll('button') as unknown as NodeListOf<HTMLButtonElement>)].find(button => button.textContent === 'Use this page') ?? dom.document.querySelector('[data-global-chat-trigger]')) as unknown as HTMLElement);
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Shot /);

    await click(q(mounted, ".fy-sw__boards-toggle")!);
    await click(q(mounted, ".fy-swboard")!);
    await click(([...(dom.document.querySelectorAll('button') as unknown as NodeListOf<HTMLButtonElement>)].find(button => button.textContent === 'Use this page') ?? dom.document.querySelector('[data-global-chat-trigger]')) as unknown as HTMLElement);
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Board /);
  });

  it("a node chosen in Flow is the row Storyboard shows as current", async () => {
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    const nodes = all(mounted, '.fy-swnode[data-kind="shot"]');
    assert.ok(nodes.length >= 2);
    await click(nodes[1]!);
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Storyboard")!);
    const selected = all(mounted, '[data-testid^="workspace-row-"] .fy-swrow__band[data-selected="true"]');
    assert.equal(selected.length, 1, "exactly one row is current, and it is the one Flow chose");
  });

  it("moves roving focus to the surviving neighbour when the selected shot disappears", async () => {
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    try {
      const mounted = await mount();
      const rows = all(mounted, '[data-testid^="workspace-row-"] .fy-swrow__band');
      await click(rows[1]!);
      await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
      const selected = all(mounted, '.fy-swnode[data-kind="shot"]')[1]!;
      assert.equal(selected.getAttribute("tabindex"), "0");
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      assert.equal(focused, selected, "opening Flow focuses the shot selected in Storyboard");
      selected.focus();
      await act(async () => selected.dispatchEvent(new dom.window.Event("focusin", { bubbles: true })));

      const next = structuredClone(FIXTURE_STATE) as ClientState;
      const production = next.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const scene = production.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as { version: number; shots: Array<{ id: string }> };
      scene.version += 1;
      scene.shots = scene.shots.filter((shot) => shot.id !== "sh_13");
      await act(async () => __setStateForTest(next));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      const sequence = all(mounted, '.fy-swnode[data-kind="entry"], .fy-swnode[data-kind="shot"], .fy-swnode[data-kind="exit"]');
      const neighbour = q(mounted, '.fy-swnode[data-shot-id="sh_12"]')!;
      assert.equal(sequence.filter((node) => node.getAttribute("tabindex") === "0").length, 1);
      assert.equal(neighbour.getAttribute("tabindex"), "0");
      assert.equal(focused, neighbour, "focus follows the next surviving shot rather than falling to the document");
      assert.equal(neighbour.getAttribute("data-selected"), "true", "the shared subject follows the focus fallback");
    } finally {
      proto.focus = originalFocus;
    }
  });

  it("keeps a selected staged shot out of the roving tab stop", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(all(mounted, '[data-testid^="workspace-row-"] .fy-swrow__band')[1]!);

    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const accepted = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const proposed = structuredClone(accepted) as unknown as { shots: Array<{ id: string; title: string }> };
    proposed.shots = proposed.shots.map((shot) => shot.id === "sh_13" ? { ...shot, title: `${shot.title} revised` } : shot);
    const path = "productions/saltlight/scenes/04-the-verse-rises.json";
    state.world!.proposals = [{
      proposal: {
        id: "pr_01J8H0000000000000000000Q3",
        kind: "scene-edit",
        summary: "Revise the selected shot",
        targets: [{ path, baseVersion: accepted.version, baseHash: `sha256:${"b".repeat(64)}` }],
        baseCanonRevision: 42,
        reservedCanonIds: [],
        source: "chat:scene",
        created: "2026-08-30T12:01:00Z",
        draftRevision: 1,
      },
      ripple: null,
      scenes: { [path]: proposed as unknown as SceneRecord },
    }];
    await act(async () => __setStateForTest(state));
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);

    assert.equal(q(mounted, '.fy-swnode[data-shot-id="sh_13"]')?.getAttribute("tabindex"), "-1");
    const staged = q(mounted, '.fy-swnode[data-shot-id="sh_13"]')!;
    const enter = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(enter, "key", { value: "Enter" });
    await act(async () => staged.dispatchEvent(enter));
    assert.equal(sent.some((message) => message.kind === "bench-open-subject"), false, "an inert staged shot cannot open");
    const neighbour = q(mounted, '.fy-swnode[data-shot-id="sh_12"]')!;
    assert.equal(neighbour.getAttribute("tabindex"), "0");
    const down = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(down, "key", { value: "ArrowDown" });
    await act(async () => neighbour.dispatchEvent(down));
    assert.equal(q(mounted, '.fy-swnode[data-kind="exit"]')?.getAttribute("tabindex"), "0", "arrows skip inert staged shots");
  });
});

describe("the title is typed where it reads (R-2, amended 2026-09-02)", () => {
  const press = async (element: HTMLElement, key: string): Promise<void> => {
    const event = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "key", { value: key });
    await act(async () => element.dispatchEvent(event));
  };

  it("renames through one edit-scene write, and a blank leaves the name alone", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    assert.match(q(mounted, ".fy-sw__title")?.textContent ?? "", /^Scene 4 · /);

    await click(q(mounted, ".fy-sw__title-text")!);
    const blank = q(mounted, ".fy-sw__title-input") as HTMLInputElement | null;
    assert.ok(blank, "a click opens the name for typing");
    blank!.value = "   ";
    await press(blank!, "Enter");
    assert.equal(q(mounted, ".fy-sw__title-input"), null, "Enter closes the box");
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "a blank is not a name");

    await click(q(mounted, ".fy-sw__title-text")!);
    const input = q(mounted, ".fy-sw__title-input") as HTMLInputElement;
    input.value = "  The verse answers  ";
    await press(input, "Enter");
    const command = sent.findLast((message) => message.kind === "scene-command");
    assert.ok(command && command.kind === "scene-command");
    assert.equal(command.sceneId, "sc_04");
    assert.deepEqual(command.command, { kind: "edit-scene", title: "The verse answers" });
  });

  it("a rename that lands while the box is open wins, and the box writes nothing (codex round 3)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(q(mounted, ".fy-sw__title-text")!);
    const input = q(mounted, ".fy-sw__title-input") as HTMLInputElement;
    input.value = "What this window typed";

    // Another window — or Arke — renames the scene and its version moves.
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    scene.title = "Renamed elsewhere";
    scene.version += 1;
    await act(async () => __setStateForTest(state));

    assert.equal(q(mounted, ".fy-sw__title-input"), null, "the box closes on the newer name");
    assert.match(q(mounted, ".fy-sw__title")?.textContent ?? "", /Renamed elsewhere/);
    await press(q(mounted, ".fy-sw__title-text")!, "Enter");
    const reopened = q(mounted, ".fy-sw__title-input") as HTMLInputElement;
    assert.equal(reopened.value, "Renamed elsewhere", "reopening starts from the name that won");
    await press(reopened, "Escape");
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "nothing the stale box held was written");
  });

  it("Escape puts the old name back without writing", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    const before = q(mounted, ".fy-sw__title")?.textContent;
    await click(q(mounted, ".fy-sw__title-text")!);
    const input = q(mounted, ".fy-sw__title-input") as HTMLInputElement;
    input.value = "Something else";
    await press(input, "Escape");
    assert.equal(q(mounted, ".fy-sw__title-input"), null);
    assert.equal(q(mounted, ".fy-sw__title")?.textContent, before);
    assert.equal(sent.some((message) => message.kind === "scene-command"), false);
  });
});

describe("the dock offers a name while the scene is Untitled (SPEC-036 R-38)", () => {
  const chips = (mounted: Mounted): string[] => all(mounted, ".fy-arke__prompts button").map((chip) => chip.textContent ?? "");

  it("offers Name this scene on an Untitled scene, and not on a named one", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    scene.title = "Untitled";
    const untitled = await mountState(state);
    assert.ok(chips(untitled).includes("Name this scene"), `offered: ${chips(untitled).join(" | ")}`);
    assert.doesNotMatch(untitled.container.textContent ?? "", /talking can name the scene/, "no caption under the composer (turn 137)");
    assert.doesNotMatch(untitled.container.textContent ?? "", /talking changes nothing/, "and no longer promises it changes nothing");

    const named = await mount();
    assert.ok(!chips(named).includes("Name this scene"), "a named scene is not nagged");
    assert.doesNotMatch(named.container.textContent ?? "", /talking can name the scene/, "nor on a named one");
  });
});

describe("New scene makes the scene and opens it (SPEC-036 R-37)", () => {
  const newSceneButton = (mounted: Mounted): HTMLElement =>
    all(mounted, "button").find((candidate) => candidate.textContent === "New scene")!;
  const episodicState = (episodes: Episode[]): ClientState => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta = { ...production.meta, kind: "microdrama" };
    production.episodes = episodes;
    production.episodeFiles = Object.fromEntries(episodes.map((episode) => [episode.id, episode.id]));
    return state;
  };

  it("the episodic rail creates an unassigned scene when no episode exists (#727)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(episodicState([]), `/w/${FIXTURE_WORLD_ID}/p/saltlight`);

    const button = q(mounted, ".fy-prodrail__item--press")!;
    assert.equal(button.getAttribute("aria-label"), "New unassigned scene");
    await click(button);

    const create = sent.findLast((message) => message.kind === "create-scene");
    assert.ok(create && create.kind === "create-scene");
    assert.equal(create.productionId, "saltlight");
    assert.equal(create.episodeId, undefined, "there is no episode to infer or invent");
    assert.equal(q(mounted, ".fy-prodrail__item--press")!.hasAttribute("disabled"), true);
  });

  it("labels duplicate episode orders by position without changing the scene's destination", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const episodes: Episode[] = [
      { id: "ep_first", version: 1, order: 1, title: "First", scenes: [] },
      { id: "ep_second", version: 1, order: 1, title: "Second", scenes: ["sc_04"] },
    ];
    const state = episodicState(episodes);
    const mounted = await mountState(state, `/w/${FIXTURE_WORLD_ID}/p/saltlight/episodes/ep_second`);
    assert.deepEqual(all(mounted, ".fy-prodrail__episode-name").map((node) => node.textContent), ["Episode 1 · First", "Episode 2 · Second"]);
    assert.equal(all(mounted, '[title="Duplicate number"]').length, 2);
    const create = q(mounted, '.fy-prodrail__new-scene[aria-label="New scene in Episode 2: Second"]')!;
    await click(create);
    const message = sent.findLast((candidate) => candidate.kind === "create-scene");
    assert.ok(message?.kind === "create-scene");
    assert.equal(message.episodeId, "ep_second");
    assert.deepEqual(episodes.map((episode) => episode.order), [1, 1]);
  });

  it("the episodic production-level press uses the episode in view", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const episode: Episode = {
      id: "ep_the-vigil",
      version: 1,
      order: 1,
      title: "The vigil",
      scenes: ["sc_04"],
    };
    const later: Episode = {
      id: "ep_the-bell",
      version: 1,
      order: 2,
      title: "The bell",
      scenes: [],
    };
    const mounted = await mountState(
      episodicState([episode, later]),
      `/w/${FIXTURE_WORLD_ID}/p/saltlight/episodes/ep_the-vigil`,
    );

    const button = q(mounted, ".fy-prodrail__item--press")!;
    assert.equal(button.getAttribute("aria-label"), "New scene in Episode 1: The vigil");
    await click(button);

    const create = sent.findLast((message) => message.kind === "create-scene");
    assert.ok(create && create.kind === "create-scene");
    assert.equal(create.episodeId, "ep_the-vigil");
  });

  it("sends one correlated create and lands in the workspace the answer names", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount(`/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes`);
    const button = newSceneButton(mounted);
    assert.ok(button, "the Scenes screen offers New scene");
    await click(button);

    const create = sent.findLast((message) => message.kind === "create-scene");
    assert.ok(create && create.kind === "create-scene", "one press, one create — no brief form in between");
    assert.equal(create.productionId, "saltlight");
    assert.equal(create.episodeId, undefined, "a film's scenes belong to no episode");
    assert.equal(button.hasAttribute("disabled"), true, "pending until the answer arrives");

    await apply({
      at: "2026-09-02T10:00:00.000Z",
      type: "scene.create-result",
      requestId: create.requestId,
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      disposition: "created",
      sceneId: "sc_04",
    });
    assert.ok(q(mounted, '[data-testid="scene-workspace"]'), "the answer opens the scene it names");
    assert.match(q(mounted, ".fy-sw__title")?.textContent ?? "", /^Scene 4 · /);
  });

  it("comes back, still on the list, when the answer is a refusal", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount(`/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes`);
    const button = newSceneButton(mounted);
    await click(button);
    const create = sent.findLast((message) => message.kind === "create-scene");
    assert.ok(create && create.kind === "create-scene");
    await apply({
      at: "2026-09-02T10:00:00.000Z",
      type: "scene.create-result",
      requestId: create.requestId,
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      disposition: "failed",
      reason: "episode ep_nowhere is not in saltlight",
    });
    assert.ok(q(mounted, '[data-screen="scenes"]'), "nothing to open, so nowhere to go");
    assert.equal(newSceneButton(mounted).hasAttribute("disabled"), false, "and the press is offered again");
  });

  it("opens the scene under the production the answer names, not the route it was pressed from (codex round 2)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount(`/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes`);
    await click(newSceneButton(mounted));
    const create = sent.findLast((message) => message.kind === "create-scene");
    assert.ok(create && create.kind === "create-scene");
    await apply({
      at: "2026-09-02T10:00:00.000Z",
      type: "scene.create-result",
      requestId: create.requestId,
      worldId: FIXTURE_WORLD_ID,
      productionId: "the-ledger-of-nights",
      disposition: "created",
      sceneId: "sc_untitled",
    });
    assert.ok(q(mounted, '[data-screen="scene-detail"]'), "the scene route was opened");
    assert.notEqual(q(mounted, ".fy-prodrail__switchname")?.textContent, "Saltlight", "under the production the answer named");
  });

  it("a press lost to a dropped connection is offered again on reconnect (codex round 2)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount(`/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes`);
    await click(newSceneButton(mounted));
    assert.equal(newSceneButton(mounted).hasAttribute("disabled"), true);
    await act(async () => __connectionStatusForTest("closed"));
    assert.equal(newSceneButton(mounted).hasAttribute("disabled"), false, "the answer is not coming; the press comes back");
    await act(async () => __connectionStatusForTest("open"));
    assert.ok(q(mounted, '[data-screen="scenes"]'), "and nothing was opened on its behalf");
  });

  it("the promised open survives leaving the screen that pressed it (codex round 3)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount(`/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes`);
    // The screen's own button, not the rail's: the press whose screen is about to unmount.
    const screenButton = all(mounted, '[data-screen="scenes"] button').find((candidate) => candidate.textContent === "New scene")!;
    await click(screenButton);
    const create = sent.findLast((message) => message.kind === "create-scene");
    assert.ok(create && create.kind === "create-scene");
    assert.ok(isOwnSceneCreate(create.requestId), "this window remembers the press as its own");
    assert.equal(
      all(mounted, "button").filter((candidate) => candidate.textContent === "New scene" && candidate.hasAttribute("disabled")).length,
      2,
      "the rail's press and the screen's are one pending state",
    );

    await click(q(mounted, `.fy-prodrail__item[href="/w/${FIXTURE_WORLD_ID}/p/saltlight/generate"]`)!);
    assert.equal(q(mounted, '[data-screen="scenes"]'), null, "the pressing screen is gone");

    await apply({
      at: "2026-09-02T10:00:00.000Z",
      type: "scene.create-result",
      requestId: create.requestId,
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      disposition: "created",
      sceneId: "sc_04",
    });
    assert.ok(q(mounted, '[data-testid="scene-workspace"]'), "the layout kept the promise");
    assert.equal(isOwnSceneCreate(create.requestId), false, "and the answered press is forgotten");
  });

  it("a bookmark to the retired brief form lands on the list, and writes nothing", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount(`/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes/new`);
    assert.ok(q(mounted, '[data-screen="scenes"]'));
    assert.equal(sent.some((message) => message.kind === "create-scene"), false);
  });
});

describe("Preview plays the accepted scene on its authored clock (R-28)", () => {
  function stagedScene() {
    const state = structuredClone(FIXTURE_STATE);
    const world = state.world!;
    const production = world.productions[0]!;
    const scene = production.scenes[0]!;
    const artifacts = world.artifacts;
    for (const shot of orderedShots(scene)) {
      shot.staging = { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1.5, 3], l: [0, 1, 0] }] };
      const sourceFingerprint = createHash("sha256").update(stageSourceFingerprintInput(scene, shot, "16:9")).digest("hex");
      shot.staging.playblast = { artifactId: `blast-${shot.id}`, openingFrameArtifactId: `opening-${shot.id}`, evaluatorVersion: 2, version: 1, sourceFingerprint, durationSec: shot.durationSec, aspect: "16:9" };
      for (const kind of ["video", "image"] as const) artifacts.push({ ...artifacts[0]!, kind,
        id: kind === "video" ? `blast-${shot.id}` : `opening-${shot.id}`,
        file: kind === "video" ? `${shot.id}.mp4` : `${shot.id}.png`, production: production.meta.id });
    }
    const fingerprints = new Map(orderedShots(scene).map(shot => [stageSourceFingerprintInput(scene, shot, "16:9"), shot.staging!.playblast!.sourceFingerprint!]));
    return { state, world, production, scene, artifacts, fingerprints };
  }

  it("fills unrendered spans with verified blockouts, retaining accepted-take priority and excluding stale pins (#1050)", () => {
    const { production, scene, artifacts, fingerprints } = stagedScene();
    const spans = () => scenePreviewSpans(production, scene, artifacts, [], fingerprints);
    const shot = orderedShots(scene)[1]!;
    assert.deepEqual(spans().map(span => [span.startSec, span.endSec, span.blockout]), [[0, 4, false], [4, 10, true]]);
    assert.match(spans()[0]!.clipPath!, /takes\/.*clip.mp4/);
    assert.equal(spans()[1]!.clipPath, "artifacts/sh_13.mp4");
    assert.equal(spans()[1]!.clipInSec, 0);
    assert.equal(spans()[1]!.framePath, "artifacts/sh_13.png");
    assert.equal(scenePreviewSpans(production, scene, artifacts, [])[1]!.clipPath, null, "awaiting verification never exposes the movie");
    shot.staging!.keys[0]!.p[0] = 4;
    assert.equal(spans()[1]!.blockout, false, "a hand edit with the same version invalidates the fingerprint");
    shot.staging!.keys[0]!.p[0] = 0;
    shot.staging!.version++;
    assert.equal(spans()[1]!.blockout, false, "the regular freshness check still applies");
    shot.staging!.version--;
    delete shot.staging!.playblast!.sourceFingerprint;
    assert.equal(spans()[1]!.blockout, true, "legacy pins use Bench's existing metadata check");
    artifacts.push({ ...artifacts[0]!, id: "authored", kind: "image", file: "authored.png" });
    production.selections[shot.id] = { ...production.selections["sh_12"]!, acceptedTakeId: null, startFrameArtifactId: "authored" };
    const openingId = shot.staging!.playblast!.openingFrameArtifactId;
    delete shot.staging!.playblast!.openingFrameArtifactId;
    assert.equal(spans()[1]!.framePath, "artifacts/authored.png", "legacy pins retain the authored poster fallback");
    shot.staging!.playblast!.openingFrameArtifactId = openingId;
    artifacts.find(artifact => artifact.id === openingId)!.retiredAt = "2026-09-01T00:00:00Z";
    assert.equal(spans()[1]!.framePath, "artifacts/authored.png", "retiring the opening frame does not erase the shot's own picture");
    artifacts.find(artifact => artifact.id === "blast-sh_13")!.retiredAt = "2026-09-01T00:00:00Z";
    assert.equal(spans()[1]!.clipPath, null, "retired artifacts are not resurrected by a pin");
  });

  it("plays a staged scene in order, labels blockouts and withdraws changed footage from a mounted Preview (#1050)", async () => {
    const { state, scene, production } = stagedScene();
    production.selections = {};
    production.reviews = [];
    const mounted = await mountState(state);
    await click(all(mounted, ".fy-sw__tab").find(tab => tab.textContent === "Preview")!);
    // The browser hashes the same source bytes as filing before it offers the clip.
    await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
    const video = q(mounted, ".fy-swpreview__stage video")! as HTMLVideoElement;
    assert.match(video.src, /artifacts\/sh_12.mp4/);
    assert.match(video.getAttribute("poster")!, /artifacts\/sh_12.png/);
    assert.match(q(mounted, ".fy-swpreview__kind")!.textContent!, /motion · blockout/);
    await click(q(mounted, '[aria-label="Seek to shot 13"]')!);
    assert.match(video.src, /artifacts\/sh_13.mp4/);
    assert.match(q(mounted, ".fy-swpreview__transport")!.textContent!, /4.0s \/ 10.0s/);
    const changed = structuredClone(state);
    orderedShots(changed.world!.productions[0]!.scenes[0]!)[1]!.staging!.keys[0]!.p[0] = 8;
    await act(async () => __setStateForTest(changed));
    assert.equal(video.style.opacity, "0", "an old verification cannot admit a changed source");
    await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
    assert.equal(video.style.opacity, "0", "the new hash disagrees with the filed pin");
    assert.doesNotMatch(q(mounted, ".fy-swpreview__kind")!.textContent!, /blockout/);
    assert.equal(orderedShots(scene)[1]!.staging!.keys[0]!.p[0], 0);
  });

  it("fits landscape and portrait stages inside both available dimensions", () => {
    assert.deepEqual(fitPreviewStage(900, 300, "9:16"), { width: 168.75, height: 300 });
    assert.deepEqual(fitPreviewStage(300, 900, "16:9"), { width: 300, height: 168.75 });
  });

  it("derives proportional spans, accepted media, own-frame state, and board seams", () => {
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const spans = scenePreviewSpans(production, scene, FIXTURE_STATE.world!.artifacts, [
      { memberShotIds: ["sh_12"] },
      { memberShotIds: ["sh_13"] },
    ] as never);

    assert.deepEqual(spans.map((span) => [span.startSec, span.endSec]), [[0, 4], [4, 10]]);
    assert.match(spans[0]!.clipPath ?? "", /tk_01J8F0000000000000000000B2.*clip\.mp4/);
    assert.equal(spans[0]!.framed, false, "a continuity steering take is not this shot's own filed frame");
    assert.equal(spans[1]!.framed, false);
    assert.equal(spans[1]!.boardStart, true);
  });

  it("shows every shot, seeks through the filmstrip, and shares that selection with Arke", async () => {
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Preview")!);

    assert.ok(q(mounted, '[data-testid="workspace-preview"]'));
    const shots = all(mounted, ".fy-swpreview__filmstrip button");
    assert.equal(shots.length, 2);
    assert.match(shots[0]!.getAttribute("style") ?? "", /flex-grow:\s*4/);
    assert.match(shots[1]!.getAttribute("style") ?? "", /flex-grow:\s*6/);
    assert.equal(shots[1]!.getAttribute("data-frameless"), "true");
    assert.match(q(mounted, ".fy-swpreview__stage")?.textContent ?? "", /shot 12/);

    await click(shots[1]!);
    assert.match(q(mounted, ".fy-swpreview__stage")?.textContent ?? "", /shot 13/);
    await click(([...(dom.document.querySelectorAll('button') as unknown as NodeListOf<HTMLButtonElement>)].find(button => button.textContent === 'Use this page') ?? dom.document.querySelector('[data-global-chat-trigger]')) as unknown as HTMLElement);
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Shot 13/);
    assert.match(q(mounted, ".fy-swpreview__transport")?.textContent ?? "", /4\.0s \/ 10\.0s/);
  });

  it("falls back through a failed clip and frame, and lets recovered media return", async () => {
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Preview")!);
    const video = q(mounted, ".fy-swpreview__stage video")!;
    let reloads = 0;
    (video as HTMLVideoElement).load = () => { reloads += 1; };
    const attempted = (video as HTMLVideoElement).src;
    assert.ok(attempted, "the selected clip was attempted");
    assert.match(q(mounted, ".fy-swpreview__kind")?.textContent ?? "", /motion · rendered/);

    Object.defineProperty(video, "currentSrc", { configurable: true, value: attempted });
    await act(async () => video.dispatchEvent(new dom.window.Event("error")));

    assert.match(q(mounted, ".fy-swpreview__kind")?.textContent ?? "", /still · animatic/);
    const still = q(mounted, ".fy-swpreview__stage img")! as HTMLImageElement;
    assert.ok(still.getAttribute("src"), "the shot's frame replaces the failed clip");
    const frameSource = still.getAttribute("src");
    assert.equal(still.style.opacity, "1");

    await act(async () => still.dispatchEvent(new dom.window.Event("error")));
    assert.match(q(mounted, ".fy-swpreview__kind")?.textContent ?? "", /still · animatic/, "the badge only ever says still or motion (R-28)");
    assert.match(q(mounted, ".fy-swpreview__empty")?.textContent ?? "", /no frame for this shot yet/);

    await click(q(mounted, ".fy-swpreview__retry")!);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
    assert.equal(reloads, 1, "retry explicitly reloads a terminal video failure");
    assert.equal(still.getAttribute("src"), frameSource, "retry reassigns the failed frame source");

    await act(async () => video.dispatchEvent(new dom.window.Event("canplay")));
    assert.match(q(mounted, ".fy-swpreview__kind")?.textContent ?? "", /motion · rendered/);
    assert.equal(q(mounted, ".fy-swpreview__retry"), null, "a recovered clip hides a failure belonging to its fallback still");
    await act(async () => still.dispatchEvent(new dom.window.Event("load")));
    assert.equal(video.style.opacity, "1");
  });
});

describe("Storyboard rows expose their authoring controls (SPEC-036 R-6)", () => {
  it("keeps frame actions, the mention-aware script, and the chevron to the page on the row", async () => {
    const mounted = await mount();
    const row = q(mounted, ".fy-swrow")!;
    const labels = [...row.querySelectorAll("button")].map((button) => button.textContent?.trim());
    assert.ok(!labels.includes("Frame prompt"), "the prompt is the page's (turn 145)");
    assert.equal(row.querySelectorAll('.fy-swrow__frameactions > button').length, 4);
    assert.ok(row.querySelector('[aria-label="Expand image for shot 12"] svg'));
    assert.ok(row.querySelector('[aria-label="Frame variants for shot 12"] svg'));
    assert.ok(row.querySelector('[aria-label="More image actions for shot 12"] svg'));
    assert.ok(row.querySelector('[aria-label="Edit title for shot 12"]'));
    assert.ok(row.querySelector('.fy-swrow__chevron[aria-label="Open shot 12"]'), "the chevron beside the overflow opens the page");
    assert.equal(row.querySelector(".fy-swrow__refs"), null, "the references sit on the page's prompt");
    assert.equal(row.querySelector(".fy-swchip"), null, "a rendered shot has no missing-frame exception");
    const script = row.querySelector(".fy-swrow__script textarea") as HTMLTextAreaElement | null;
    assert.equal(script?.getAttribute("role"), "combobox", "the shared @ picker remains live in-place");
    assert.ok(script);
    // linkedom's textarea has no defaultValue, so an editor mounted after the first render reads
    // empty until React next updates it; the value is seeded the way typing would leave it.
    await editTextarea(script, "@maren-kest grips the rail of @the-vigil.");
    Object.defineProperties(script, {
      selectionStart: { configurable: true, value: "@maren-kest".length },
      selectionEnd: { configurable: true, value: "@maren-kest".length },
      scrollTop: { configurable: true, value: 0, writable: true },
    });
    const offsets = new Map<string, PropertyDescriptor | undefined>(
      ["offsetHeight", "offsetLeft", "offsetTop"].map(
        (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
      ),
    );
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 16 });
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", { configurable: true, get: () => 0 });
    Object.defineProperty(HTMLElement.prototype, "offsetTop", { configurable: true, get: () => 0 });
    script.getBoundingClientRect = () => ({
      left: 20, top: 10, right: 320, bottom: 110, width: 300, height: 100, x: 20, y: 10, toJSON: () => ({}),
    }) as DOMRect;
    try {
      await click(script);
      const mentions = dom.document.querySelector('[data-testid="bench-mentions"]') as unknown as HTMLElement | null;
      assert.ok(mentions, "the in-place script opens its attached-reference picker");
      assert.equal(mentions.parentElement, dom.document.body, "the picker uses viewport coordinates outside the query container");
      assert.ok(mentions.querySelector(".fy-bench__mentionthumb img"), "mention rows show their sheet portraits (#720)");
      await click(mentions.querySelector('[role="option"]') as unknown as HTMLElement);
      assert.equal(dom.document.querySelector('[data-testid="bench-mentions"]'), null, "choosing a mention closes the portal");
      assert.equal(script.value, "@maren-kest grips the rail of @the-vigil.", "a portaled suggestion still completes the in-place script");
    } finally {
      for (const [name, descriptor] of offsets) {
        if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name];
      }
    }

  });

  it("opens its action menu out of layout without losing the row's interaction scope", async () => {
    const mounted = await mount();
    const row = q(mounted, ".fy-swrow")!;
    const trigger = row.querySelector(".fy-swedit") as unknown as HTMLElement;
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    const portalFocus: Array<{ label: string; hidden: boolean }> = [];
    proto.focus = function focus() {
      focused = this as unknown as HTMLElement;
      const panel = focused.closest(".fy-swrow__menu, .fy-swrow__confirm") as HTMLElement | null;
      if (panel !== null) portalFocus.push({ label: focused.textContent ?? "", hidden: panel.style.visibility === "hidden" });
    };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      await click(trigger);
      let menu = dom.document.querySelector(".fy-swrow__menu") as unknown as HTMLElement | null;
      assert.ok(menu);
      assert.equal(menu.getAttribute("role"), "menu");
      assert.equal(menu.parentElement, dom.document.body, "viewport coordinates live outside the query container");
      assert.doesNotMatch(menu.getAttribute("style") ?? "", /NaN/);
      assert.doesNotMatch(menu.getAttribute("style") ?? "", /visibility:\s*hidden/, "the menu is visible before focus enters it");
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Open in generator", "opening moves focus into the menu");
      assert.deepEqual(portalFocus.filter((entry) => entry.label === "Open in generator"), [{ label: "Open in generator", hidden: false }]);

      const down = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(down, "key", { value: "ArrowDown" });
      await act(async () => menu?.dispatchEvent(down));
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Duplicate", "arrow keys traverse enabled commands");

      await act(async () => dom.window.dispatchEvent(new dom.window.Event("scroll")));
      assert.equal(
        (focused as unknown as HTMLElement | null)?.textContent,
        "Duplicate",
        "viewport repositioning does not reset menu focus",
      );
      assert.equal(portalFocus.filter((entry) => entry.label === "Open in generator").length, 1);

      const tab = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(tab, "key", { value: "Tab" });
      await act(async () => menu?.dispatchEvent(tab));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      assert.equal(dom.document.querySelector(".fy-swrow__menu"), null);
      assert.equal(focused, trigger, "leaving the portal restores the row action trigger");

      await click(trigger);
      menu = dom.document.querySelector(".fy-swrow__menu") as unknown as HTMLElement;
      await click([...menu.querySelectorAll("button")].find((button) => button.textContent === "Delete") as HTMLElement);
      const confirmation = dom.document.querySelector('.fy-swrow__confirm[role="alertdialog"]') as unknown as HTMLElement | null;
      assert.ok(confirmation);
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Delete", "the confirmation receives focus");
      assert.deepEqual(portalFocus.filter((entry) => entry.label === "Delete"), [{ label: "Delete", hidden: false }]);

      const blocker = dom.document.querySelector('[data-testid="row-confirmation-blocker"]') as unknown as HTMLElement;
      assert.match(blocker.getAttribute("style") ?? "", /position:\s*fixed/);
      assert.match(blocker.getAttribute("style") ?? "", /inset:\s*0/);
      const pointer = new dom.window.Event("pointerdown", { bubbles: true, cancelable: true });
      await act(async () => blocker.dispatchEvent(pointer));
      assert.equal(pointer.defaultPrevented, true);
      const outsideClick = new dom.window.Event("click", { bubbles: true, cancelable: true });
      await act(async () => blocker.dispatchEvent(outsideClick));
      assert.equal(outsideClick.defaultPrevented, true);
      assert.ok(q(mounted, '[data-testid="workspace-rows"]'), "an outside click cannot switch the workspace view");
      assert.ok(dom.document.querySelector(".fy-swrow__confirm"));

      const confirmTab = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(confirmTab, "key", { value: "Tab" });
      await act(async () => confirmation.dispatchEvent(confirmTab));
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Cancel", "Tab stays inside the destructive confirmation");
      await act(async () => dom.document.body.dispatchEvent(new dom.window.Event("focusin", { bubbles: true })));
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Delete", "focus cannot leave an open confirmation");
      const escape = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(escape, "key", { value: "Escape" });
      await act(async () => confirmation.dispatchEvent(escape));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      assert.equal(focused, trigger);
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });



  it("closes an unchanged board prompt immediately without writing", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    scene.boards = {
      splits: [shots[1]!.id],
      merges: [],
      prompts: [{ members: [shots[0]!.id], text: "Stored board prompt" }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const board = q(mounted, "[data-testid=workspace-board-A]")!;
    await click(board.querySelector('button[title="Consolidated prompt"]') as HTMLElement);
    await editTextarea(board.querySelector(".fy-swboard__prompt textarea") as HTMLTextAreaElement, "Stored board prompt");
    const cleanBoardCommands = sent.filter((message) => message.kind === "scene-command").length;
    await click([...board.querySelectorAll(".fy-swboard__prompt button")].find((button) => button.textContent === "Hide") as HTMLElement);
    assert.equal(board.querySelector(".fy-swboard__prompt"), null, "an unchanged board prompt closes immediately");
    assert.equal(sent.filter((message) => message.kind === "scene-command").length, cleanBoardCommands);
  });

  it("waits for the durable board prompt before Hide closes", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    shots[0]!.promptOverride = { text: "Stored shot prompt", sheetVersions: {} };
    scene.boards = {
      splits: [shots[1]!.id],
      merges: [],
      prompts: [{ members: [shots[0]!.id], text: "Stored board prompt" }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    const advanced = structuredClone(state) as ClientState;
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const board = q(mounted, "[data-testid=workspace-board-A]")!;
    await click(board.querySelector('button[title="Consolidated prompt"]') as HTMLElement);
    const boardEditor = board.querySelector(".fy-swboard__prompt") as HTMLElement;
    const boardPrompt = boardEditor.querySelector("textarea") as HTMLTextAreaElement;
    await editTextarea(boardPrompt, "Committed board draft");
    await click([...boardEditor.querySelectorAll("button")].find((button) => button.textContent === "Hide") as HTMLElement);
    assert.deepEqual((sent.findLast((message) => message.kind === "scene-command") as Extract<ClientMessage, { kind: "scene-command" }>).command, {
      kind: "set-board-prompt",
      members: [shots[0]!.id],
      text: "Committed board draft",
    });
    assert.ok(board.querySelector(".fy-swboard__prompt"), "command admission alone does not close the board editor");

    const durableBoard = structuredClone(advanced) as ClientState;
    const durableBoardScene = durableBoard.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
      .scenes.find((candidate) => candidate.id === "sc_04")!;
    durableBoardScene.version += 1;
    durableBoardScene.boards!.prompts = [{ members: [shots[0]!.id], text: "Committed board draft" }];
    await act(async () => __setStateForTest(durableBoard));
    assert.equal(board.querySelector(".fy-swboard__prompt"), null, "the matching durable board override acknowledges Hide");
  });

  it("keeps an admitted board Hide draft open for retry after asynchronous refusal", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    shots[0]!.promptOverride = { text: "Stored shot prompt", sheetVersions: {} };
    scene.boards = {
      splits: [shots[1]!.id],
      merges: [],
      prompts: [{ members: [shots[0]!.id], text: "Stored board prompt" }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const board = q(mounted, "[data-testid=workspace-board-A]")!;
    await click(board.querySelector('button[title="Consolidated prompt"]') as HTMLElement);
    const boardEditor = board.querySelector(".fy-swboard__prompt") as HTMLElement;
    await editTextarea(boardEditor.querySelector("textarea") as HTMLTextAreaElement, "Retry this exact board draft  ");
    await click([...boardEditor.querySelectorAll("button")].find((button) => button.textContent === "Hide") as HTMLElement);
    assert.ok(board.querySelector(".fy-swboard__prompt"));
    await apply({
      at: "2026-09-01T10:03:00.000Z",
      type: "scene.write-refused",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      sceneFile: "04-the-verse-rises",
      reason: "The board prompt version moved.",
    });
    const refusedBoard = board.querySelector(".fy-swboard__prompt") as HTMLElement;
    assert.ok(refusedBoard, "the asynchronously refused board Hide remains open");
    assert.equal((refusedBoard.querySelector("textarea") as HTMLTextAreaElement).value, "Retry this exact board draft  ");
    assert.equal((refusedBoard.querySelector("button:last-child") as HTMLButtonElement).disabled, false, "the board draft can be retried");
    assert.match(dom.document.body.textContent ?? "", /The board prompt version moved/, "the workspace still shows the refusal");
  });








  it("clears a dirty consolidated prompt without a blur write and restores stored copy on refusal", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    scene.boards = {
      splits: [shots[1]!.id],
      merges: [],
      prompts: [{ members: [shots[0]!.id], text: "Stored board prompt" }],
    };
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const board = q(mounted, "[data-testid=workspace-board-A]")!;
    await click(board.querySelector('button[title="Consolidated prompt"]') as HTMLElement);
    const editor = board.querySelector(".fy-swboard__prompt") as HTMLElement;
    const textarea = editor.querySelector("textarea") as HTMLTextAreaElement;
    const rebuild = [...editor.querySelectorAll("button")].find((button) => button.textContent === "Rebuild") as HTMLElement;
    await editTextarea(textarea, "Dirty board draft");
    const movingInside = new dom.window.Event("focusout", { bubbles: true });
    Object.defineProperty(movingInside, "relatedTarget", { value: rebuild });
    await act(async () => editor.dispatchEvent(movingInside));
    await click(rebuild);

    const sceneCommands = sent.filter((message): message is Extract<ClientMessage, { kind: "scene-command" }> => message.kind === "scene-command");
    assert.equal(sceneCommands.length, 1, "Rebuild sends only the clear command");
    assert.deepEqual(sceneCommands[0]!.command, {
      kind: "clear-board-prompt",
      members: [shots[0]!.id],
    });
    assert.notEqual(textarea.value, "Dirty board draft");
    assert.notEqual(textarea.value, "Stored board prompt", "the assembled prompt replaces the override while clear is pending");

    await apply({
      at: "2026-09-01T10:00:00.000Z",
      type: "scene.write-refused",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      sceneFile: "04-the-verse-rises",
      reason: "The scene version moved.",
    });
    assert.equal(textarea.value, "Stored board prompt", "a refused clear restores the still-stored override");
  });

  it("focuses and selects the next surviving row after confirmed deletion", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await mount();
      const first = q(mounted, "[data-testid=workspace-row-sh_12]")!;
      await click(first.querySelector(".fy-swedit") as HTMLElement);
      await click(menuButtons().find((button) => button.textContent === "Delete") as unknown as HTMLElement);
      const confirmation = dom.document.querySelector(".fy-swrow__confirm") as unknown as HTMLElement;
      await click([...confirmation.querySelectorAll("button")].find((button) => button.textContent === "Delete") as HTMLElement);
      assert.deepEqual((sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>).command, {
        kind: "delete-shot",
        shotId: "sh_12",
      });

      const next = structuredClone(FIXTURE_STATE) as ClientState;
      const scene = next.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
        .scenes.find((candidate) => candidate.id === "sc_04")! as unknown as {
          version: number;
          shots: Array<{ id: string }>;
        };
      scene.version += 1;
      scene.shots = scene.shots.filter((shot) => shot.id !== "sh_12");
      await act(async () => __setStateForTest(next));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      const survivor = q(mounted, '[data-testid="workspace-row-sh_13"] .fy-swrow__band')!;
      assert.equal(focused, survivor);
      assert.equal(survivor.getAttribute("data-selected"), "true");
      await click(([...(dom.document.querySelectorAll('button') as unknown as NodeListOf<HTMLButtonElement>)].find(button => button.textContent === 'Use this page') ?? dom.document.querySelector('[data-global-chat-trigger]')) as unknown as HTMLElement);
      assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Shot 13/);
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("closes a stale confirmation and falls back through staged rendering", async () => {
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await mount();
      const second = q(mounted, "[data-testid=workspace-row-sh_13]")!;
      await click(second.querySelector(".fy-swedit") as HTMLElement);
      await click(menuButtons().find((button) => button.textContent === "Delete") as unknown as HTMLElement);
      assert.ok(dom.document.querySelector(".fy-swrow__confirm"));

      const state = structuredClone(FIXTURE_STATE) as ClientState;
      const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const accepted = production.scenes.find((candidate) => candidate.id === "sc_04")!;
      const proposed = structuredClone(accepted) as unknown as { shots: Array<{ id: string }> };
      proposed.shots = proposed.shots.filter((shot) => shot.id !== "sh_13");
      const path = "productions/saltlight/scenes/04-the-verse-rises.json";
      state.world!.proposals = [{
        proposal: {
          id: "pr_01J8H0000000000000000000Q4",
          kind: "scene-edit",
          summary: "Remove the stale target",
          targets: [{ path, baseVersion: accepted.version, baseHash: `sha256:${"c".repeat(64)}` }],
          baseCanonRevision: 42,
          reservedCanonIds: [],
          source: "chat:scene",
          created: "2026-09-01T10:01:00Z",
          draftRevision: 1,
        },
        ripple: null,
        scenes: { [path]: proposed as unknown as SceneRecord },
      }];
      await act(async () => __setStateForTest(state));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      assert.equal(dom.document.querySelector(".fy-swrow__confirm"), null, "a vanished target cannot leave stale dialog actions");
      const survivor = q(mounted, '[data-testid="workspace-row-sh_12"] .fy-swrow__band')!;
      assert.equal(focused, survivor, "the previous surviving row receives focus");
      assert.equal(survivor.getAttribute("data-selected"), "true");
      await click(([...(dom.document.querySelectorAll('button') as unknown as NodeListOf<HTMLButtonElement>)].find(button => button.textContent === 'Use this page') ?? dom.document.querySelector('[data-global-chat-trigger]')) as unknown as HTMLElement);
      assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Shot 12/);
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("closes a mounted confirmation without restoring focus when its row becomes staged", async () => {
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await mount();
      const second = q(mounted, "[data-testid=workspace-row-sh_13]")!;
      await click(second.querySelector(".fy-swedit") as HTMLElement);
      await click(menuButtons().find((button) => button.textContent === "Delete") as unknown as HTMLElement);
      assert.ok(dom.document.querySelector(".fy-swrow__confirm"));

      const state = structuredClone(FIXTURE_STATE) as ClientState;
      const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const accepted = production.scenes.find((candidate) => candidate.id === "sc_04")!;
      const proposed = structuredClone(accepted) as unknown as {
        shots: Array<{ id: string; title: string }>;
      };
      proposed.shots = proposed.shots.map((shot) =>
        shot.id === "sh_13" ? { ...shot, title: `${shot.title} staged` } : shot,
      );
      const path = "productions/saltlight/scenes/04-the-verse-rises.json";
      state.world!.proposals = [{
        proposal: {
          id: "pr_01J8H0000000000000000000Q5",
          kind: "scene-edit",
          summary: "Stage the confirmation target",
          targets: [{ path, baseVersion: accepted.version, baseHash: `sha256:${"d".repeat(64)}` }],
          baseCanonRevision: 42,
          reservedCanonIds: [],
          source: "chat:scene",
          created: "2026-09-01T10:04:00Z",
          draftRevision: 1,
        },
        ripple: null,
        scenes: { [path]: proposed as unknown as SceneRecord },
      }];
      await act(async () => __setStateForTest(state));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      assert.equal(dom.document.querySelector(".fy-swrow__confirm"), null);
      assert.equal(q(mounted, '[data-testid="workspace-row-sh_13"] .fy-swrow__band')?.getAttribute("data-staged"), "true");
      const survivor = q(mounted, '[data-testid="workspace-row-sh_12"] .fy-swrow__band')!;
      assert.equal(focused, survivor, "parent fallback focus wins over the now-inert row trigger");
      assert.equal(survivor.getAttribute("data-selected"), "true");
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("focuses the scene root when deletion leaves no shot row", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as { shots: unknown[] };
    scene.shots = [scene.shots[0]!];
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    try {
      const mounted = await mountState(state);
      const row = q(mounted, "[data-testid=workspace-row-sh_12]")!;
      await click(row.querySelector(".fy-swedit") as HTMLElement);
      await click(menuButtons().find((button) => button.textContent === "Delete") as unknown as HTMLElement);
      const confirmation = dom.document.querySelector(".fy-swrow__confirm") as unknown as HTMLElement;
      await click([...confirmation.querySelectorAll("button")].find((button) => button.textContent === "Delete") as HTMLElement);

      const empty = structuredClone(state) as ClientState;
      const updated = empty.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
        .scenes.find((candidate) => candidate.id === "sc_04")! as unknown as { version: number; shots: unknown[] };
      updated.version += 1;
      updated.shots = [];
      await act(async () => __setStateForTest(empty));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      const root = q(mounted, "[data-testid=workspace-empty]")!;
      assert.equal(focused, root);
      assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Scene 4/);
    } finally {
      proto.focus = originalFocus;
    }
  });
});

describe("the workspace writes only named, versioned scene commands (#606)", () => {
  it("edits, reorders and inserts with stable shot ids rather than replacing scene JSON", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);

    // The shot label is the reorder handle (R-6); dropping it on another row moves the shot before it.
    const second = q(mounted, `[data-testid="workspace-row-${shots[1]!.id}"]`)!;
    const firstBand = q(mounted, `[data-testid="workspace-row-${shots[0]!.id}"] .fy-swrow__band`)!;
    await act(async () => second.querySelector(".fy-swrow__grip")!.dispatchEvent(new dom.window.Event("dragstart", { bubbles: true })));
    await act(async () => firstBand.dispatchEvent(new dom.window.Event("drop", { bubbles: true, cancelable: true })));
    assert.deepEqual(sent.at(-1), {
      kind: "scene-command",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      sceneFile: "04-the-verse-rises",
      sceneId: "sc_04",
      baseVersion: scene.version,
      command: { kind: "move-shot", shotId: shots[1]!.id, to: { before: shots[0]!.id } },
    });

    const advance = async (version: number) => {
      const next = structuredClone(FIXTURE_STATE) as ClientState;
      next.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!
        .scenes.find((candidate) => candidate.id === "sc_04")!.version = version;
      await act(async () => __setStateForTest(next));
    };
    await advance(scene.version + 1);

    const divider = all(mounted, ".fy-swdivider")[0]!;
    await click(divider.querySelector("button") as HTMLElement);
    const insert = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.deepEqual(insert.command, {
      kind: "insert-shot",
      at: { before: shots[1]!.id },
      shot: { title: "Untitled shot", description: "" },
    });
    await advance(scene.version + 2);

    const scriptEditor = q(mounted, `[data-testid="workspace-row-${shots[0]!.id}"] .fy-swrow__script`)!;
    const script = scriptEditor.querySelector("textarea")! as HTMLTextAreaElement;
    script.value = "The rewritten beat.";
    await act(async () => scriptEditor.dispatchEvent(new dom.window.Event("focusout", { bubbles: true })));
    const edit = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.deepEqual(edit.command, {
      kind: "edit-shot",
      shotId: shots[0]!.id,
      change: { description: "The rewritten beat." },
    });
    const before = sent.length;
    const key = new dom.window.Event("keydown", { bubbles: true }) as unknown as KeyboardEvent;
    Object.defineProperty(key, "key", { value: " " });
    await act(async () => scriptEditor.dispatchEvent(key));
    assert.equal(sent.length, before, "typing in the script is not a row action");
  });

  it("shows prototype board bands and maps split/merge to the board override commands", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    assert.ok(all(mounted, '[data-testid^="workspace-board-"]').length > 0);
    const split = all(mounted, ".fy-swdivider button").find((button) => button.textContent === "Split board here");
    assert.ok(split, "a non-boundary divider offers the named split control");
    await click(split!);
    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.command.kind, "set-board-override");
    if (command.command.kind === "set-board-override") assert.equal(command.command.override, "split");
  });

  it("reads a legacy still in the clip slot as framed, never rendered", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const still = production.takes.find((take) => take.kind === "frame")!;
    production.selections[still.coversShots[0]!] = { acceptedTakeId: still.id, trimInSec: 0 };
    const mounted = await mountState(state);
    const row = q(mounted, `[data-testid="workspace-row-${still.coversShots[0]}"] .fy-swrow__band`)!;
    assert.notEqual(row.getAttribute("data-state"), "story");
    assert.notEqual(row.getAttribute("data-state"), "rendered");
  });

  it("reconnects Flow through one move command and keeps an edge as Arke's subject", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    const shots = all(mounted, '.fy-swnode[data-kind="shot"]');
    const ports = all(mounted, ".fy-swnode__port");
    await click(ports[0]!);
    await click(shots[1]!);
    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.equal(command.command.kind, "move-shot");

    await click(all(mounted, '[data-testid="workspace-flow-alt"] button')[0]!);
    await click(([...(dom.document.querySelectorAll('button') as unknown as NodeListOf<HTMLButtonElement>)].find(button => button.textContent === 'Use this page') ?? dom.document.querySelector('[data-global-chat-trigger]')) as unknown as HTMLElement);
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", /Edge /);
  });

  it("reconnects a shot to Entry as the start of the canonical path", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    await click(all(mounted, ".fy-swnode__port")[1]!);
    await click(q(mounted, '.fy-swnode[data-kind="entry"]')!);

    const command = sent.at(-1) as Extract<ClientMessage, { kind: "scene-command" }>;
    assert.deepEqual(command.command, { kind: "move-shot", shotId: "sh_13", to: { atStart: true } });
  });
});

describe("the generation-session handoff (SPEC-036 R-23)", () => {
  it("selects a report-linked shot from the scene route", async () => {
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene)[1]!;
    await mount(`${SCENE_PATH}?shot=${shot.id}`);
    assert.match(dom.document.querySelector(".fy-arke__name")?.textContent ?? "", new RegExp(`Shot ${shot.number}`));
  });

  it("opens the chosen shot and navigates only for its matching answer", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene)[0]!;
    const row = q(mounted, `[data-testid="workspace-row-${shot.id}"]`)!;
    const actions = row.querySelector(".fy-swedit") as HTMLElement;
    assert.equal(actions.getAttribute("aria-label"), `Actions for shot ${shot.number}`);
    await click(actions);
    assert.equal(actions.getAttribute("aria-expanded"), "true");
    await click(menuButtons().find((button) => button.textContent === "Open in generator") as unknown as HTMLElement);
    const command = sent.findLast((message) => message.kind === "bench-open-subject");
    assert.ok(command && command.kind === "bench-open-subject");
    assert.deepEqual(command.subject, { kind: "shot", shotId: shot.id });
    assert.equal(command.productionId, "saltlight");
    assert.equal(command.sceneId, "sc_04");
    assert.ok(menuButtons().some((button) => button.textContent === "Opening…" && button.disabled));

    await apply({
      at: "2026-08-31T10:00:00.000Z",
      type: "bench.subject-opened",
      worldId: "01J8F3K2QW9VZX4N7M0RTYB6HD",
      requestId: command.requestId,
      sessionId: "sess_01J8F3K2QW9VZX4N7M0RTYB6HE",
    });
    assert.ok(q(mounted, '[data-testid="scene-workspace"]'), "another world's answer is ignored");

    await apply({
      at: "2026-08-31T10:00:01.000Z",
      type: "bench.subject-opened",
      worldId: FIXTURE_WORLD_ID,
      requestId: command.requestId,
      sessionId: "sess_01J8F3K2QW9VZX4N7M0RTYB6HE",
    });
    assert.ok(q(mounted, '[data-screen="bench"]'), "the matching answer enters its durable session route");
  });

  it("passes an ordered board identity and leaves a matching refusal on the workspace", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(q(mounted, ".fy-sw__boards-toggle")!);
    const render = all(mounted, ".fy-swboard button").find((button) => button.textContent === "Render board");
    assert.ok(render);
    await click(render);
    const command = sent.findLast((message) => message.kind === "bench-open-subject");
    assert.ok(command && command.kind === "bench-open-subject" && command.subject.kind === "board");
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const order = orderedShots(scene).map((shot) => shot.id);
    assert.deepEqual(command.subject.memberShotIds, order.slice(0, command.subject.memberShotIds.length));

    await apply({
      at: "2026-08-31T10:01:00.000Z",
      type: "bench.subject-opened",
      worldId: FIXTURE_WORLD_ID,
      requestId: command.requestId,
      sessionId: null,
      reason: "That board no longer matches the current scene.",
    });
    assert.ok(q(mounted, '[data-testid="scene-workspace"]'));
    assert.match(mounted.container.textContent ?? "", /That board no longer matches the current scene/);
  });

  it("releases the handoff actions when their answer is lost with the connection", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    const row = q(mounted, ".fy-swrow")!;
    await click(row.querySelector(".fy-swedit") as HTMLElement);
    await click(menuButtons().find((button) => button.textContent === "Open in generator") as unknown as HTMLElement);
    assert.ok(menuButtons().some((button) => button.textContent === "Opening…" && button.disabled));

    await act(async () => __connectionStatusForTest("closed"));
    assert.match(mounted.container.textContent ?? "", /Connection lost - try again/);
    assert.ok(menuButtons().some((button) => button.textContent === "Open in generator" && !button.disabled));
    await act(async () => __connectionStatusForTest("open"));
  });

  it("links Flow shot and board nodes to the same subject handoff", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    const links = all(mounted, ".fy-swnode__run");
    assert.ok(links.some((button) => /^(Generate|Regenerate)$/.test(button.textContent ?? "")));
    assert.ok(links.some((button) => button.textContent === "Render"));
    const shotLink = q(mounted, '.fy-swnode[data-kind="shot"] .fy-swnode__run')!;
    await click(shotLink);
    const command = sent.findLast((message) => message.kind === "bench-open-subject");
    assert.ok(command && command.kind === "bench-open-subject" && command.subject.kind === "shot");
    assert.ok(all(mounted, ".fy-swnode__run").every((button) => button.hasAttribute("disabled")));
  });

  it("uses Enter for a Flow shot's generator action and Space only for selection", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    const shot = all(mounted, '.fy-swnode[data-kind="shot"]')[0]!;

    const space = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(space, "key", { value: " " });
    await act(async () => shot.dispatchEvent(space));
    assert.equal(sent.some((message) => message.kind === "bench-open-subject"), false);
    assert.equal(shot.getAttribute("data-selected"), "true");

    const enter = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(enter, "key", { value: "Enter" });
    await act(async () => shot.dispatchEvent(enter));
    const command = sent.findLast((message) => message.kind === "bench-open-subject");
    assert.ok(command && command.kind === "bench-open-subject");
    assert.deepEqual(command.subject, { kind: "shot", shotId: shot.getAttribute("data-shot-id") });

    const beforeDisabledEnter = sent.length;
    const disabledEnter = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(disabledEnter, "key", { value: "Enter" });
    await act(async () => shot.dispatchEvent(disabledEnter));
    assert.equal(sent.length, beforeDisabledEnter, "the pending generator state disables repeated Enter actions");
  });

  it("does not let the previous scene's delayed answer navigate back from the current scene", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const firstScene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    production.scenes.push({
      ...structuredClone(firstScene),
      id: "sc_05",
      slug: "the-next-scene",
      number: 5,
      title: "The next scene",
    });
    production.sceneFiles["sc_05"] = "05-the-next-scene";
    const mounted = await mountState(state);
    const firstRow = q(mounted, ".fy-swrow")!;
    await click(firstRow.querySelector(".fy-swedit") as HTMLElement);
    await click(menuButtons().find((button) => button.textContent === "Open in generator") as unknown as HTMLElement);
    const command = sent.findLast((message) => message.kind === "bench-open-subject");
    assert.ok(command && command.kind === "bench-open-subject");

    await click(q(mounted, `.fy-prodrail__item[href="/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes"]`)!);
    const nextScene = all(mounted, ".fy-row").find((button) => (button.textContent ?? "").includes("The next scene"));
    assert.ok(nextScene);
    await click(nextScene!);
    const currentTitle = q(mounted, ".fy-sw__title")?.textContent;
    assert.ok(currentTitle && !currentTitle.includes("Scene 4"));

    await apply({
      at: "2026-08-31T10:03:00.000Z",
      type: "bench.subject-opened",
      worldId: FIXTURE_WORLD_ID,
      requestId: command.requestId,
      sessionId: "sess_01J8F3K2QW9VZX4N7M0RTYB6HE",
    });
    assert.ok(q(mounted, '[data-testid="scene-workspace"]'));
    assert.equal(q(mounted, ".fy-sw__title")?.textContent, currentTitle);
  });
});

describe("staged scene changes stay in place but inert until applied (T-12)", () => {
  it("draws a proposed shot in both views, excludes it from metrics, and accepts it from the attended card", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const accepted = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const proposed = insertShot(accepted, {
      at: { after: orderedShots(accepted).at(-1)!.id },
      shot: { id: "sh_999", title: "Maren hears it land", description: "She does not move." },
    });
    const path = "productions/saltlight/scenes/04-the-verse-rises.json";
    state.world!.proposals = [{
      proposal: {
        id: "pr_01J8H0000000000000000000Q2",
        kind: "scene-edit",
        summary: "Add Maren's reaction",
        targets: [{ path, baseVersion: accepted.version, baseHash: `sha256:${"a".repeat(64)}` }],
        baseCanonRevision: 42,
        reservedCanonIds: [],
        source: "chat:scene",
        decision: {
          mode: "attended",
          owner: { kind: "proposal-conversation", surface: "scene-workspace", targetPath: path },
        },
        created: "2026-08-30T12:00:00Z",
        draftRevision: 1,
      },
      ripple: null,
      scenes: { [path]: proposed },
    }];
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(state);

    const stagedRow = q(mounted, '[data-testid="workspace-row-sh_999"] .fy-swrow__band')!;
    assert.equal(stagedRow.getAttribute("data-staged"), "true");
    assert.equal(stagedRow.getAttribute("aria-disabled"), "true");
    assert.match(q(mounted, ".fy-sw__metrics")?.textContent ?? "", new RegExp(`${orderedShots(accepted).length} shots`));
    assert.ok(all(mounted, "button").some((button) => button.textContent === "Accept"));
    assert.match(q(mounted, '[aria-label="Changes to scene 4"]')?.textContent ?? "", /Maren hears it land/);

    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    assert.equal(q(mounted, '.fy-swnode[data-shot-id="sh_999"]')?.getAttribute("data-staged"), "true");

    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Storyboard")!);
    await click(all(mounted, "button").find((button) => button.textContent === "Accept")!);
    assert.equal(sent.at(-1)?.kind, "proposal-accept");
  });

  it("never draws a proposal built on an older version over the scene (issue 3104)", async () => {
    // Staged on the scene as it was; another change has landed since, moving it a version on.
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const accepted = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    production.scenes = production.scenes.map((candidate) =>
      candidate.id === accepted.id ? { ...accepted, version: accepted.version + 1 } : candidate);
    const firstShot = orderedShots(accepted)[0]!;
    const snapshot = insertShot(accepted, {
      at: { after: orderedShots(accepted).at(-1)!.id },
      shot: { id: "sh_999", title: "The hold", description: "Nothing moves." },
    });
    const path = "productions/saltlight/scenes/04-the-verse-rises.json";
    state.world!.proposals = [{
      proposal: {
        id: "pr_01J8H0000000000000000000Q3",
        kind: "scene-edit",
        summary: "Add the hold",
        targets: [{ path, baseVersion: accepted.version, baseHash: `sha256:${"e".repeat(64)}` }],
        baseCanonRevision: 42,
        reservedCanonIds: [],
        source: "world-chat:cv_01J8H0000000000000000000C1",
        created: "2026-11-14T12:00:00Z",
        draftRevision: 1,
      },
      ripple: null,
      scenes: { [path]: snapshot },
    }];
    const mounted = await mountState(state);

    assert.equal(q(mounted, '[data-testid="workspace-row-sh_999"]'), null, "the stale snapshot is not drawn");
    assert.ok(q(mounted, `[data-testid="workspace-row-${firstShot.id}"]`), "the scene's own shots are");
    assert.equal(all(mounted, '.fy-swrow__band[data-staged="true"]').length, 0);
    assert.doesNotMatch(q(mounted, ".fy-sw__save")?.textContent ?? "", /Changes awaiting review/);
  });
});

describe("every read-side operation is reachable by keyboard (T-19)", () => {
  it("rows, nodes, edges and tabs are all real controls, and each announces itself", async () => {
    const mounted = await mount();
    // A row's whole hit area is one button, so a shot is one focus stop rather than a stack.
    for (const row of all(mounted, ".fy-swrow__band")) {
      assert.equal(row.getAttribute("role"), "group");
      assert.equal(row.getAttribute("tabindex"), "0");
      assert.match(row.getAttribute("aria-label") ?? "", /^Shot \d+, /, "number, title and state");
    }
    for (const tab of all(mounted, ".fy-sw__tab")) {
      assert.equal(tab.getAttribute("role"), "radio");
      assert.ok(tab.getAttribute("aria-checked"));
    }
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    // A canvas node carries a drag, so it is a div — but it is a control besides: focusable,
    // named, and activated by Enter or Space. The whole map is one tab stop; arrows traverse the
    // deterministic graph order while Home and End retain their canonical terminal meaning.
    const flowNodes = all(mounted, '.fy-swnode[data-kind="shot"]');
    const mapNodes = all(mounted, ".fy-swnode");
    assert.equal(mapNodes.filter((node) => node.getAttribute("tabindex") === "0").length, 1);
    assert.equal(mapNodes.find((node) => node.getAttribute("tabindex") === "0")?.getAttribute("data-kind"), "entry");
    for (const node of flowNodes) {
      assert.equal(node.getAttribute("role"), "button");
      // R-63: kind, what it is, and the in/out counts a canvas would otherwise show by drawing.
      assert.match(node.getAttribute("aria-label") ?? "", /Shot \d+, shot, .*, \d+ in, \d+ out/);
    }
    // Edges are drawn as SVG paths, which no keyboard can reach — so the same graph is offered
    // in words, each edge naming its source and destination (R-63).
    const edges = all(mounted, '[data-testid="workspace-flow-alt"] button');
    assert.ok(edges.length > 0, "the graph is reachable in words as well as in the drawing");
    for (const edge of edges) {
      assert.equal(edge.tagName, "BUTTON");
      assert.match(edge.textContent ?? "", /goes to|is cited by/, "source and destination, said");
    }

    const entry = q(mounted, '.fy-swnode[data-kind="entry"]')!;
    const previous = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(previous, "key", { value: "ArrowUp" });
    await act(async () => entry.dispatchEvent(previous));
    const reference = mapNodes.find((node) => node.getAttribute("tabindex") === "0");
    assert.equal(reference?.getAttribute("data-kind"), "ref", "a derived reference enters the roving stop");

    const end = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(end, "key", { value: "End" });
    await act(async () => reference?.dispatchEvent(end));
    const exit = q(mounted, '.fy-swnode[data-kind="exit"]')!;
    assert.equal(exit.getAttribute("tabindex"), "0");

    const next = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(next, "key", { value: "ArrowDown" });
    await act(async () => exit.dispatchEvent(next));
    const board = mapNodes.find((node) => node.getAttribute("tabindex") === "0");
    assert.equal(board?.getAttribute("data-kind"), "board", "a derived board enters the same roving stop");

    const afterBoard = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(afterBoard, "key", { value: "ArrowDown" });
    await act(async () => board?.dispatchEvent(afterBoard));
    assert.equal(mapNodes.find((node) => node.getAttribute("tabindex") === "0")?.getAttribute("data-kind"), "clip");
    assert.equal(mapNodes.filter((node) => node.getAttribute("tabindex") === "0").length, 1);
  });

  it("the lists are semantic, so a screen reader gets the structure for free", async () => {
    const mounted = await mount();
    const rows = q(mounted, '[data-testid="workspace-rows"]');
    assert.equal(rows?.tagName, "OL", "shots are an ordered list because their order is meaning");
    assert.ok(rows?.getAttribute("aria-label"));
    assert.equal(q(mounted, ".fy-arke")?.tagName, "ASIDE", "the conversation is complementary to the work");
    assert.equal(q(mounted, ".fy-arke__log")?.getAttribute("aria-live"), "polite");
  });
});

describe("a scene the workspace cannot read is named, never guessed (R-29, R-60)", () => {
  it("an invalid flow shows the findings and invents no order", async () => {
    /*
     * Driven against the view directly rather than through the app. The scan keeps an invalid
     * scene OUT of the bundle — it becomes that file's problem entry, which is what leaves the
     * rest of the world open — so no route can put one in front of this component. The branch
     * is defence in depth for exactly that reason, and a test that faked a bundle carrying one
     * would be asserting about a state the app cannot reach while telling itself otherwise.
     */
    const broken = {
      id: "sc_09",
      slug: "the-unreadable",
      number: 9,
      title: "The unreadable",
      status: "draft",
      version: 1,
      flow: {
        schemaVersion: 1,
        entryNodeId: "sfn_sc-09-entry",
        exitNodeId: "sfn_sc-09-exit",
        // Entry and Exit with nothing joining them: parseable, unwalkable.
        nodes: [
          { id: "sfn_sc-09-entry", kind: "entry" },
          { id: "sfn_sc-09-exit", kind: "exit" },
        ],
        edges: [],
        storyboardGroups: [],
      },
    } as unknown as SceneRecord;

    const container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container);
    const root = createRoot(container);
    const production = FIXTURE_STATE.world!.productions.find((p) => p.meta.id === "saltlight")!;
    await act(async () =>
      root.render(
        <SceneFlow
          scene={broken}
          production={production}
          sheets={FIXTURE_STATE.world!.sheets}
          artifacts={FIXTURE_STATE.world!.artifacts}
          slug={FIXTURE_STATE.world!.meta.slug}
          boardPack={{ ok: true, boards: [] }}
          stagedShotIds={new Set()}
          newShotIds={new Set()}
          stagedBoards={false}
          locked={false}
          generatorPending={false}
          onCommand={() => true}
          onOpenShotInGenerator={() => {}}
          onOpenStage={() => {}}
          onRenderBoard={() => {}}
          onTalkToArke={() => {}}
        />,
      ),
    );
    open.push({ container, root });

    const invalid = container.querySelector('[data-testid="workspace-flow-invalid"]');
    assert.ok(invalid, "the view says the order cannot be trusted rather than drawing a guess");
    assert.ok((invalid.textContent ?? "").length > 0, "and names why, finding by finding");
    assert.equal(container.querySelector('.fy-swnode[data-kind="shot"]'), null, "no shot node is invented");
  });
});

describe("an empty scene keeps its canonical path (SPEC-029 R-29)", () => {
  it("draws Entry to Exit and offers both ways to begin", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const at = production.scenes.findIndex((scene) => scene.id === "sc_04");
    const empty = { ...production.scenes[at], shots: [] } as unknown as SceneRecord;
    delete (empty as { flow?: unknown }).flow;
    production.scenes[at] = empty;
    const mounted = await mountState(state);
    await click(q(mounted, '.fy-arke__head [aria-label="Unpin the assistant"]')!);
    assert.equal(q(mounted, '[data-testid="scene-workspace"]')?.getAttribute("data-dock"), "false");
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);

    assert.ok(q(mounted, '.fy-swnode[data-kind="entry"]'));
    assert.ok(q(mounted, '.fy-swnode[data-kind="exit"]'));
    assert.ok(all(mounted, '[data-testid="workspace-flow-alt"] button').some((edge) => edge.textContent === "Entry goes to Exit"));
    assert.ok(all(mounted, ".fy-swflow__empty button").some((button) => button.textContent === "Add first shot"));
    const talk = all(mounted, ".fy-swflow__empty button").find((button) => button.textContent === "Talk to Arke");
    assert.ok(talk);
    await click(talk);
    // The scene's conversation is Builder Chat's, so Talk to Arke opens that, as the rail does,
    // rather than a dock with nothing in it (issue 3085).
    assert.equal(dom.document.body.dataset.globalChatOpen, "true");
  });

  it("opens Builder Chat from the storyboard's Talk to Arke (issue 3085)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const at = production.scenes.findIndex((scene) => scene.id === "sc_04");
    const empty = { ...production.scenes[at], shots: [] } as unknown as SceneRecord;
    delete (empty as { flow?: unknown }).flow;
    production.scenes[at] = empty;
    const mounted = await mountState(state);
    assert.notEqual(dom.document.body.dataset.globalChatOpen, "true", "the chat starts closed");
    const talk = all(mounted, '[data-testid="workspace-empty"] button').find((button) => button.textContent === "Talk to Arke");
    assert.ok(talk);
    await click(talk);
    assert.equal(dom.document.body.dataset.globalChatOpen, "true");
  });
});

describe("a 200-shot scene renders in both views (T-20, R-69)", () => {
  it("stays inside the warm interaction budget, and neither view drops a shot", async () => {
    /*
     * R-69's budget, measured rather than assumed. What this is really guarding is a quadratic
     * derivation sneaking into a row: every shot asks for its coverage, its frame and its chip,
     * and a per-row scan of the production turns 200 shots into 40,000 lookups.
     *
     * The number is deliberately loose — this runs on CI machines of unknown speed, and a tight
     * bound would fail for reasons that are not about the code. An accidental quadratic misses
     * it by an order of magnitude, which is the failure worth catching.
     */
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((p) => p.meta.id === "saltlight")!;
    const at = production.scenes.findIndex((scene) => scene.id === "sc_04");
    const base = production.scenes[at] as unknown as { shots?: unknown };
    const shots = Array.from({ length: 200 }, (_, index) => ({
      id: `sh_9${String(index).padStart(3, "0")}`,
      number: index + 1,
      title: `Shot ${index + 1}`,
      description: `Beat ${index + 1}.`,
      durationSec: 4,
    }));
    production.scenes[at] = {
      ...(base as object),
      shots,
      boards: { splits: shots.slice(1).map((shot) => shot.id), merges: [] },
    } as never;
    delete (production.scenes[at] as { flow?: unknown }).flow;
    __setStateForTest(state);
    const container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container);
    const root = createRoot(container);
    const started = Date.now();
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[SCENE_PATH]}>
          <App />
        </MemoryRouter>,
      );
    });
    const elapsed = Date.now() - started;
    open.push({ container, root });

    assert.equal(
      container.querySelectorAll('[data-testid^="workspace-row-"]').length,
      200,
      "every shot has a row — nothing is silently truncated",
    );
    assert.ok(elapsed < 8000, `storyboard rendered 200 shots in ${elapsed}ms`);

    const flowTab = [...container.querySelectorAll(".fy-sw__tab")].find(
      (tab) => tab.textContent === "Flow",
    ) as unknown as HTMLElement;
    const switched = Date.now();
    await act(async () => flowTab.click());
    const flowElapsed = Date.now() - switched;
    assert.equal(container.querySelectorAll('.fy-swnode[data-kind="shot"]').length, 200, "and every node");
    assert.ok(flowElapsed < 8000, `flow rendered 200 nodes in ${flowElapsed}ms`);

    const canvas = container.querySelector('[data-testid="workspace-flow"]') as unknown as HTMLElement;
    Object.defineProperty(canvas, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 560, width: 900, height: 560, toJSON: () => ({}) }),
    });
    await act(async () => dom.window.dispatchEvent(new dom.window.Event("resize")));
    const layer = container.querySelector('[data-testid="workspace-flow-layer"]') as unknown as HTMLElement;
    const transform = /translate\(([-\d.]+)px,([-\d.]+)px\) scale\(([\d.]+)\)/.exec(layer.getAttribute("style") ?? "");
    assert.ok(transform);
    const panX = Number(transform[1]);
    const panY = Number(transform[2]);
    const scale = Number(transform[3]);
    assert.ok(scale < 0.5, "automatic Fit may pass the manual zoom floor to keep every node visible");
    for (const node of [...container.querySelectorAll(".fy-swnode")] as unknown as HTMLElement[]) {
      const left = Number.parseFloat(node.style.left);
      const top = Number.parseFloat(node.style.top);
      const width = Number.parseFloat(node.style.width);
      const height = Number.parseFloat(node.style.height);
      assert.ok(panX + left * scale >= -1, `${node.dataset.testid} stays inside the left edge`);
      assert.ok(panX + (left + width) * scale <= 901, `${node.dataset.testid} stays inside the right edge`);
      assert.ok(panY + (top - 30) * scale >= -1, `${node.dataset.testid} leaves room for its toolbar`);
      assert.ok(panY + (top + height) * scale <= 561, `${node.dataset.testid} stays inside the bottom edge`);
    }

    Object.defineProperty(canvas, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 560, width: 500, height: 560, toJSON: () => ({}) }),
    });
    await act(async () => dom.window.dispatchEvent(new dom.window.Event("resize")));
    assert.equal(canvas.getAttribute("data-layout"), "compact");
    const compactTransform = /translate\(([-\d.]+)px,([-\d.]+)px\) scale\(([\d.eE+-]+)\)/.exec(layer.getAttribute("style") ?? "");
    assert.ok(compactTransform);
    const compactPanX = Number(compactTransform[1]);
    const compactPanY = Number(compactTransform[2]);
    const compactScale = Number(compactTransform[3]);
    assert.ok(compactScale < 0.02, "compact Fit has no arbitrary scale clamp");
    for (const node of [...container.querySelectorAll(".fy-swnode")] as unknown as HTMLElement[]) {
      const left = Number.parseFloat(node.style.left);
      const top = Number.parseFloat(node.style.top);
      const width = Number.parseFloat(node.style.width);
      const height = Number.parseFloat(node.style.height);
      assert.ok(compactPanX + left * compactScale >= -1);
      assert.ok(compactPanX + (left + width) * compactScale <= 501);
      assert.ok(compactPanY + (top - 30) * compactScale >= -1);
      assert.ok(compactPanY + (top + height) * compactScale <= 561);
    }
    const zoomOut = container.querySelector('button[aria-label="Zoom out"]') as unknown as HTMLButtonElement;
    const fittedLabel = container.querySelector(".fy-swzoom__label")?.textContent;
    assert.equal(zoomOut.disabled, true, "zoom out cannot increase a below-floor automatic fit");
    await act(async () => zoomOut.click());
    assert.equal(container.querySelector(".fy-swzoom__label")?.textContent, fittedLabel);
    await act(async () => (container.querySelector('button[aria-label="Zoom in"]') as unknown as HTMLElement).click());
    assert.equal(container.querySelector(".fy-swzoom__label")?.textContent, "50%", "manual zoom returns to its normative floor");
  });
});

describe("Flow is a canvas at every width, and never the only way in (R-24, R-28 as amended)", () => {
  it("keeps the canvas narrow as well as wide, with the graph still in words", async () => {
    /*
     * The amendment: below 900px Flow is not replaced by a list. What must hold is that nothing
     * REQUIRES the canvas — every node is a control and every edge is offered in words, which
     * is the half the old narrow-width substitution never addressed at any width.
     */
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    assert.ok(q(mounted, '[data-testid="workspace-flow-layer"]'), "still a transformed canvas");
    const words = all(mounted, '[data-testid="workspace-flow-alt"] button');
    assert.ok(words.length > 0, "and the same graph, said");
    for (const edge of words) {
      assert.match(edge.textContent ?? "", /goes to|is cited by/, "each edge names its endpoints");
    }
  });
});

describe("Flow is a canvas (the prototype's §11)", () => {
  const openFlow = async (): Promise<Mounted> => {
    const mounted = await mount();
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    return mounted;
  };

  it("draws nodes at coordinates on a transformed layer, not as a list", async () => {
    const mounted = await openFlow();
    const layer = q(mounted, '[data-testid="workspace-flow-layer"]')!;
    assert.match(layer.getAttribute("style") ?? "", /translate\(.*px.*px\) scale\(/, "pan and zoom");
    const node = all(mounted, '.fy-swnode[data-kind="shot"]')[0]!;
    const style = node.getAttribute("style") ?? "";
    assert.match(style, /left:/, "a node has a position");
    assert.match(style.replace(/\s+/g, ""), /width:232px/, "and the prototype's box for its kind");
  });

  it("joins the nodes with bezier edges out of one box and into the next", async () => {
    const mounted = await openFlow();
    const paths = all(mounted, ".fy-swedges path");
    assert.ok(paths.length > 0, "the graph is drawn, not merely listed");
    for (const path of paths) {
      // M x,y C … — the prototype's cubic, leaving a right edge and arriving at a left one.
      assert.match(path.getAttribute("d") ?? "", /^M[\d.-]+,[\d.-]+ C/);
    }
    assert.ok(
      all(mounted, '[data-testid="workspace-flow-alt"] button').some((edge) => /Shot \d+ goes to shot \d+/.test(edge.textContent ?? "")),
      "the canonical sequence itself is drawn and said",
    );
    const labels = all(mounted, '[data-testid="workspace-flow-alt"] button').map((edge) => edge.textContent ?? "");
    assert.ok(labels.some((label) => /^Entry goes to shot \d+$/.test(label)));
    assert.ok(labels.some((label) => /^Shot \d+ goes to Exit$/.test(label)));
  });

  it("renders canonical terminals and ports, with Home and End reaching them", async () => {
    const mounted = await openFlow();
    const entry = q(mounted, '.fy-swnode[data-kind="entry"]')!;
    const exit = q(mounted, '.fy-swnode[data-kind="exit"]')!;
    const shots = all(mounted, '.fy-swnode[data-kind="shot"]');
    assert.match(entry.getAttribute("aria-label") ?? "", /Entry, entry, .*, 0 in, 1 out/);
    assert.match(exit.getAttribute("aria-label") ?? "", /Exit, exit, .*, 1 in, 0 out/);
    assert.equal(all(mounted, '.fy-swnode__socket[data-port="in"]').length, shots.length + 1);
    assert.equal(all(mounted, '.fy-swnode__socket[data-port="out"]').length, 1);
    assert.equal(all(mounted, ".fy-swnode__port").length, shots.length, "each shot exposes its reconnect output");

    const end = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(end, "key", { value: "End" });
    await act(async () => entry.dispatchEvent(end));
    assert.equal(exit.getAttribute("tabindex"), "0");

    const home = new dom.window.Event("keydown", { bubbles: true });
    Object.defineProperty(home, "key", { value: "Home" });
    await act(async () => exit.dispatchEvent(home));
    assert.equal(entry.getAttribute("tabindex"), "0");
  });

  it("contains and restores focus around Flow deletion", async () => {
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await openFlow();
      const shot = all(mounted, '.fy-swnode[data-kind="shot"]')[0]!;
      shot.focus();
      const remove = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(remove, "key", { value: "Delete" });
      await act(async () => shot.dispatchEvent(remove));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      const dialog = q(mounted, '.fy-swlinkhint[role="alertdialog"]')!;
      assert.equal(dialog.getAttribute("aria-modal"), "true");
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Delete");

      const tab = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(tab, "key", { value: "Tab" });
      await act(async () => dialog.dispatchEvent(tab));
      assert.equal((focused as unknown as HTMLElement | null)?.textContent, "Cancel");
      const escape = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(escape, "key", { value: "Escape" });
      await act(async () => dialog.dispatchEvent(escape));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      assert.equal(q(mounted, '.fy-swlinkhint[role="alertdialog"]'), null);
      assert.equal(focused, shot);
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("blocks background controls and catches Escape after an outside focus attempt", async () => {
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await openFlow();
      const shot = all(mounted, '.fy-swnode[data-kind="shot"]')[0]!;
      shot.focus();
      const remove = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(remove, "key", { value: "Delete" });
      await act(async () => shot.dispatchEvent(remove));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      const dialog = q(mounted, '.fy-swlinkhint[role="alertdialog"]')!;
      const deleteButton = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Delete")!;
      const backgroundNode = all(mounted, '.fy-swnode[data-kind="shot"]')[1]!;
      const zoomIn = q(mounted, 'button[aria-label="Zoom in"]') as HTMLButtonElement;
      const zoomBefore = q(mounted, ".fy-swzoom__label")?.textContent;
      assert.equal(focused, deleteButton);

      backgroundNode.focus();
      await act(async () => backgroundNode.dispatchEvent(new dom.window.Event("focusin", { bubbles: true, cancelable: true })));
      assert.equal(focused, deleteButton, "an outside focus attempt returns to the first modal action");
      assert.equal(zoomIn.disabled, true, "background controls expose their modal-disabled state");
      await click(zoomIn);
      assert.equal(q(mounted, ".fy-swzoom__label")?.textContent, zoomBefore, "the background zoom action is blocked");
      assert.equal(focused, deleteButton, "the blocked click leaves focus inside the dialog");

      const escape = new dom.window.Event("keydown", { bubbles: true, cancelable: true });
      Object.defineProperty(escape, "key", { value: "Escape" });
      await act(async () => backgroundNode.dispatchEvent(escape));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      assert.equal(q(mounted, '.fy-swlinkhint[role="alertdialog"]'), null, "Escape cancels from an outside target");
      assert.equal(focused, shot, "cancellation restores the invoking node");
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("keeps edge focus through Delete instead of handing the key to the selected shot", async () => {
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await openFlow();
      const shot = all(mounted, '.fy-swnode[data-kind="shot"]')[0]!;
      await click(shot);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      shot.focus();
      await act(async () => shot.dispatchEvent(new dom.window.Event("focusin", { bubbles: true })));

      const edge = all(mounted, '[data-testid="workspace-flow-alt"] button')[0]!;
      edge.focus();
      await act(async () => edge.dispatchEvent(new dom.window.Event("focusin", { bubbles: true })));
      await click(edge);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      assert.equal(focused, edge, "selecting an edge does not refocus the active node");

      const remove = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(remove, "key", { value: "Delete" });
      await act(async () => focused?.dispatchEvent(remove));
      assert.equal(q(mounted, '.fy-swlinkhint[role="alertdialog"]'), null, "Delete is not misdirected to a shot");
      assert.equal(focused, edge);
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("closes a stale shot dialog without sending and focuses the surviving neighbour", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const proto = dom.HTMLElement.prototype as unknown as { focus: () => void };
    const originalFocus = proto.focus;
    const active = Object.getOwnPropertyDescriptor(dom.document, "activeElement");
    let focused: HTMLElement | null = null;
    proto.focus = function focus() { focused = this as unknown as HTMLElement; };
    Object.defineProperty(dom.document, "activeElement", { configurable: true, get: () => focused });
    try {
      const mounted = await openFlow();
      const removed = q(mounted, '.fy-swnode[data-shot-id="sh_13"]')!;
      await click(removed);
      removed.focus();
      await act(async () => removed.dispatchEvent(new dom.window.Event("focusin", { bubbles: true })));
      const remove = new dom.window.Event("keydown", { bubbles: true });
      Object.defineProperty(remove, "key", { value: "Delete" });
      await act(async () => removed.dispatchEvent(remove));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));
      const dialog = q(mounted, '.fy-swlinkhint[role="alertdialog"]')!;
      const staleConfirm = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Delete")!;

      const next = structuredClone(FIXTURE_STATE) as ClientState;
      const production = next.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
      const scene = production.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as {
        version: number;
        shots: Array<{ id: string }>;
      };
      scene.version += 1;
      scene.shots = scene.shots.filter((shot) => shot.id !== "sh_13");
      await act(async () => __setStateForTest(next));
      await act(async () => new Promise((resolve) => setTimeout(resolve, 1)));

      assert.equal(q(mounted, '.fy-swlinkhint[role="alertdialog"]'), null);
      assert.doesNotMatch(mounted.container.textContent ?? "", /Delete shot undefined/);
      const neighbour = q(mounted, '.fy-swnode[data-shot-id="sh_12"]')!;
      assert.equal(neighbour.getAttribute("tabindex"), "0");
      assert.equal(focused, neighbour);

      await click(staleConfirm as unknown as HTMLElement);
      assert.equal(
        sent.some((message) => message.kind === "scene-command" && message.command.kind === "delete-shot"),
        false,
        "a detached stale confirmation cannot send",
      );
    } finally {
      proto.focus = originalFocus;
      if (active === undefined) Reflect.deleteProperty(dom.document, "activeElement");
      else Object.defineProperty(dom.document, "activeElement", active);
    }
  });

  it("zooms between the prototype's stops and says where it is", async () => {
    const mounted = await openFlow();
    const label = () => q(mounted, ".fy-swzoom__label")?.textContent ?? "";
    const zoomIn = all(mounted, ".fy-swzoom button").find((b) => b.getAttribute("aria-label") === "Zoom in")!;
    const zoomOut = all(mounted, ".fy-swzoom button").find((b) => b.getAttribute("aria-label") === "Zoom out")!;

    const before = label();
    await click(zoomIn);
    assert.notEqual(label(), before, "zooming in changes the reading");
    // The ceiling holds: many presses cannot take it past 140%.
    for (let i = 0; i < 12; i += 1) await click(zoomIn);
    assert.equal(label(), "140%");
    for (let i = 0; i < 20; i += 1) await click(zoomOut);
    assert.equal(label(), "50%", "and the floor holds too");
  });

  it("fits the graph to the canvas, and returns to it after a drag", async () => {
    const mounted = await openFlow();
    const canvas = q(mounted, '[data-testid="workspace-flow"]')!;
    Object.defineProperty(canvas, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 560, width: 900, height: 560, toJSON: () => ({}) }),
    });
    await act(async () => dom.window.dispatchEvent(new dom.window.Event("resize")));
    const node = all(mounted, '.fy-swnode[data-kind="shot"]')[0]!;
    const before = node.getAttribute("style") ?? "";

    // A drag moves the node itself, not the canvas under it.
    await act(async () => {
      node.dispatchEvent(mouse("mousedown", 100, 100));
      dom.window.dispatchEvent(mouse("mousemove", 180, 145));
      dom.window.dispatchEvent(mouse("mouseup", 180, 145));
    });
    const dragged = node.getAttribute("style");
    assert.notEqual(dragged, before);
    const board = all(mounted, '.fy-swnode[data-kind="board"]')[0]!;
    const boardBefore = board.getAttribute("style");
    await act(async () => {
      board.dispatchEvent(mouse("mousedown", 700, 150));
      dom.window.dispatchEvent(mouse("mousemove", 760, 190));
      dom.window.dispatchEvent(mouse("mouseup", 760, 190));
    });
    const boardDragged = board.getAttribute("style");
    assert.notEqual(boardDragged, boardBefore);

    const changed = structuredClone(FIXTURE_STATE) as ClientState;
    const changedProduction = changed.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const changedScene = changedProduction.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as {
      version: number;
      shots: Array<{ id: string; number: number; title: string; description: string; durationSec: number }>;
    };
    changedScene.version += 1;
    changedScene.shots[0]!.title = `${changedScene.shots[0]!.title} revised`;
    await act(async () => __setStateForTest(changed));
    assert.equal(node.getAttribute("style"), dragged, "a graph change preserves stable manually placed nodes");
    assert.equal(board.getAttribute("style"), boardDragged, "a board keeps its manual position while its content identity survives");

    const fit = all(mounted, ".fy-swzoom button").find((b) => b.textContent === "Arrange")!;
    await click(fit);
    const layer = q(mounted, '[data-testid="workspace-flow-layer"]')!;
    assert.match(layer.getAttribute("style") ?? "", /scale\(/, "fit leaves a transform behind it");
    assert.equal(node.getAttribute("style"), before, "Arrange clears the dragged session position");
    assert.notEqual(board.getAttribute("style"), boardDragged, "Arrange clears the derived node's manual position too");
  });

  it("keeps dragged board and clip positions with their members when an earlier board is inserted", async () => {
    const mounted = await openFlow();
    const originalBoard = all(mounted, '.fy-swnode[data-kind="board"]')[0]!;
    const originalClip = all(mounted, '.fy-swnode[data-kind="clip"]')[0]!;
    const boardId = originalBoard.getAttribute("data-testid");
    const clipId = originalClip.getAttribute("data-testid");
    assert.match(boardId ?? "", /b:sh_12:sh_13$/);
    assert.match(clipId ?? "", /c:sh_12:sh_13$/);

    await act(async () => {
      originalBoard.dispatchEvent(mouse("mousedown", 700, 150));
      dom.window.dispatchEvent(mouse("mousemove", 775, 195));
      dom.window.dispatchEvent(mouse("mouseup", 775, 195));
      originalClip.dispatchEvent(mouse("mousedown", 960, 150));
      dom.window.dispatchEvent(mouse("mousemove", 1045, 205));
      dom.window.dispatchEvent(mouse("mouseup", 1045, 205));
    });
    const boardDragged = originalBoard.getAttribute("style");
    const clipDragged = originalClip.getAttribute("style");

    const changed = structuredClone(FIXTURE_STATE) as ClientState;
    const production = changed.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as {
      version: number;
      boards?: { splits: string[]; merges: string[] };
      shots: Array<{ id: string; number: number; title: string; description: string; durationSec: number }>;
    };
    scene.version += 1;
    scene.shots = [
      { id: "sh_11", number: 11, title: "A beat before", description: "", durationSec: 2 },
      ...scene.shots,
    ];
    scene.boards = { splits: ["sh_12"], merges: [] };
    await act(async () => __setStateForTest(changed));

    const boards = all(mounted, '.fy-swnode[data-kind="board"]');
    const clips = all(mounted, '.fy-swnode[data-kind="clip"]');
    const shiftedBoard = boards.find((node) => node.textContent?.includes("Board B"))!;
    const shiftedClip = clips.find((node) => node.textContent?.includes("Clip B"))!;
    const insertedBoard = boards.find((node) => node.textContent?.includes("Board A"))!;
    assert.equal(shiftedBoard.getAttribute("data-testid"), boardId, "the same members retain the board key");
    assert.equal(shiftedClip.getAttribute("data-testid"), clipId, "the same members retain the clip key");
    assert.equal(shiftedBoard.getAttribute("style"), boardDragged);
    assert.equal(shiftedClip.getAttribute("style"), clipDragged);
    assert.notEqual(insertedBoard.getAttribute("style"), boardDragged, "the new ordinal A does not inherit B's drag");
    assert.match(shiftedBoard.getAttribute("aria-label") ?? "", /2 in, 1 out/);
    assert.match(shiftedClip.getAttribute("aria-label") ?? "", /1 in, 0 out/);
  });

  it("keeps compact board tools clear of the preceding clip", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const seed = orderedShots(scene)[0]!;
    (scene as unknown as { shots: unknown[] }).shots = Array.from({ length: 4 }, (_, index) => ({
      ...seed,
      id: `sh_8${index}`,
      number: index + 1,
      title: `Long shot ${index + 1}`,
      description: "",
      durationSec: 6,
    }));
    const mounted = await mountState(state);
    await click(all(mounted, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    const canvas = q(mounted, '[data-testid="workspace-flow"]')!;
    Object.defineProperty(canvas, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 560, width: 500, height: 560, toJSON: () => ({}) }),
    });
    await act(async () => dom.window.dispatchEvent(new dom.window.Event("resize")));

    const boards = all(mounted, '.fy-swnode[data-kind="board"]');
    const clips = all(mounted, '.fy-swnode[data-kind="clip"]');
    assert.ok(boards.length >= 2, "the long scene produces adjacent compact boards");
    assert.equal(clips.length, boards.length);
    for (let index = 0; index < clips.length - 1; index += 1) {
      const clipBottom = Number.parseFloat(clips[index]!.style.top) + Number.parseFloat(clips[index]!.style.height);
      const nextToolbar = Number.parseFloat(boards[index + 1]!.style.top) - 27;
      assert.ok(clipBottom < nextToolbar, `clip ${index + 1} clears the next board toolbar`);
    }
  });

  it("uses a compact lane before Fit would have to shrink below the readable floor", async () => {
    let notify: (() => void) | undefined;
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        notify = () => callback([], this as unknown as ResizeObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.assign(globalThis, { ResizeObserver: TestResizeObserver });
    try {
      const mounted = await openFlow();
      const canvas = q(mounted, '[data-testid="workspace-flow"]')!;
      Object.defineProperty(canvas, "getBoundingClientRect", {
        configurable: true,
        value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 500, bottom: 560, width: 500, height: 560, toJSON: () => ({}) }),
      });
      assert.ok(notify);
      await act(async () => notify?.());

      assert.equal(canvas.getAttribute("data-layout"), "compact");
      assert.match(all(mounted, '.fy-swnode[data-kind="shot"]')[0]!.getAttribute("style") ?? "", /left:\s*20px/);
      const board = all(mounted, '.fy-swnode[data-kind="board"]')[0]!;
      assert.match(board.getAttribute("style") ?? "", /left:\s*280px/);
      assert.match(board.getAttribute("data-testid") ?? "", /b:sh_12:sh_13$/, "board identity names its stable members");
      await click(all(mounted, ".fy-swzoom button").find((button) => button.textContent === "Arrange")!);
      assert.ok(Number.parseInt(q(mounted, ".fy-swzoom__label")?.textContent ?? "0", 10) >= 50);
    } finally {
      Reflect.deleteProperty(globalThis, "ResizeObserver");
    }
  });
});


describe("shot authoring and the season length (#931)", () => {
  it("sends title and duration edits through the scene command and rejects empty or nonpositive values", async () => {
    const sent: ClientMessage[] = [];
    // The workspace also requests plans and frame runs. Check every
    // scene write in order, regardless of when those reads arrive.
    const changes = () => sent.filter(message => message.kind === "scene-command").map(message => message.command);
    __setBridgeForTest(capture(sent));
    const mounted = await mount();
    const row = q(mounted, '[data-testid="workspace-row-sh_13"]')!;
    assert.equal(row.querySelector('input'), null, "fields are revealed only while editing");
    const edit = async (field: "title" | "duration", value: string) => {
      await click(row.querySelector(`[aria-label="Edit ${field} for shot 13"]`) as HTMLElement);
      const input = row.querySelector(field === "title" ? 'input[aria-label^="Title"]' : 'input[type="number"]') as HTMLInputElement;
      input.value = value;
      await act(async () => input.dispatchEvent(new dom.window.Event("focusout", { bubbles: true })));
    };
    await edit("title", " ");
    await edit("duration", "0");
    await edit("duration", "-1");
    assert.deepEqual(changes(), []);
    await edit("title", "The end of the room");
    const title = { kind: "edit-shot", shotId: "sh_13", change: { title: "The end of the room" } };
    assert.deepEqual(changes(), [title]);
    const next = structuredClone(FIXTURE_STATE) as ClientState;
    const scene = next.world!.productions.find((p) => p.meta.id === "saltlight")!.scenes.find((s) => s.id === "sc_04")!;
    scene.version++;
    orderedShots(scene).find((s) => s.id === "sh_13")!.title = "The end of the room";
    await act(async () => __setStateForTest(next));
    await edit("duration", "9");
    assert.deepEqual(changes(), [title, { kind: "edit-shot", shotId: "sh_13", change: { durationSec: 9 } }]);
  });

  it("shows one episode length note at authoring time and clears it when the shots fit", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((p) => p.meta.id === "saltlight")!;
    production.episodes = [{ id: "ep_length", version: 1, order: 1, title: "The vigil", scenes: ["sc_04"] }];
    const scene = production.scenes.find((s) => s.id === "sc_04")!;
    const total = orderedShots(scene).reduce((sum, s) => sum + (s.durationSec ?? 4), 0);
    production.season = { version: 1, defaults: { episodeSecondsMin: total + 10, episodeSecondsMax: total + 20 } };
    const mounted = await mountState(state);
    assert.equal(all(mounted, '[data-testid="episode-length-note"]').length, 1);
    assert.match(q(mounted, '[data-testid="episode-length-note"]')!.textContent ?? "", /The vigil plans/);
    const next = structuredClone(state) as ClientState;
    next.world!.productions.find((p) => p.meta.id === "saltlight")!.season!.defaults!.episodeSecondsMin = total;
    await act(async () => __setStateForTest(next));
    assert.equal(all(mounted, '[data-testid="episode-length-note"]').length, 0);
  });
});


it("opens a private season attachment picker before the first message (#930)", async () => {
  const { WorldChatWorkspaceSchema } = await import("@arke-studio/contracts");
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  state.world!.productions.find((p) => p.meta.id === "saltlight")!.meta.kind = "microdrama";
  const sent: ClientMessage[] = [];
  __setBridgeForTest(capture(sent));
  const mounted = await mountState(state, `/w/${FIXTURE_WORLD_ID}/p/saltlight/season`);
  await click(q(mounted, '.fy-cx__attach')!);
  const create = sent.find((message) => message.kind === "world-chat-create");
  assert.ok(create?.kind === "world-chat-create");
  assert.deepEqual(create.entryContext, { kind: "production", productionId: "saltlight" });
  assert.equal(sent.some((message) => message.kind === "world-chat-attach-files"), false, "the picker waits for its conversation");
  const id = "cv_01J8F3K2QW9VZX4N7M0RTYB6HC";
  const next = structuredClone(state) as ClientState;
  next.world!.conversations = [{ id, title: "Production references", status: "open", updatedAt: "2026-09-07T00:00:00Z", pointCount: 0, openProposalCount: 0, notCarried: [], entryContext: { kind: "production", productionId: "saltlight" } }];
  next.worldChat = WorldChatWorkspaceSchema.parse({ conversationId: id, status: "open", messages: [], points: [] });
  await act(async () => __setStateForTest(next));
  assert.deepEqual(sent.find((message) => message.kind === "world-chat-attach-files"), { kind: "world-chat-attach-files", worldId: FIXTURE_WORLD_ID, conversationId: id });
  assert.equal(sent.some((message) => message.kind === "world-chat-send"), false, "attaching starts no assistant turn");
});

it("reports the empty Cut's runtime in the production rail (#930)", async () => {
  const mounted = await mount();
  const link = all(mounted, '.fy-prodrail__item').find((item) => item.querySelector('.fy-prodrail__label')?.textContent === "Cut");
  assert.ok(link);
  assert.match(link.textContent ?? "", /Cut0s/);
});

describe("the header's cast row and place chip (SPEC-044 R-1, R-2, R-4; T-1, T-2, T-13)", () => {
  const sheetLike = (id: string, name: string, extra: Record<string, unknown> = {}) =>
    ({ id, type: "character", name, version: 2, status: "draft", canonRules: [], links: [], created: "2026-05-02", updated: "2026-05-02", sections: [], ...extra });
  const withSheets = (extra: Array<Record<string, unknown>>, edit?: (scene: SceneRecord) => void): ClientState => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    state.world!.sheets.push(...(extra as never[]));
    const scene = state.world!.productions.find((production) => production.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!;
    edit?.(scene);
    return state;
  };
  const BRAY = sheetLike("bray-half-hitch", "Bray Half-Hitch");
  const ODILE = sheetLike("odile", "Odile");

  it("draws the cited characters as tiles by first appearance, then the members added by hand, and writes nothing by looking (T-1, T-2)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(withSheets([BRAY, ODILE], (scene) => {
      orderedShots(scene)[1]!.description += " @bray-half-hitch on the stair";
      scene.cast = { odile: { added: "2026-09-09T10:00:00.000Z" } };
    }));
    const row = q(mounted, '[aria-label="Cast"]')!;
    assert.deepEqual(
      [...row.querySelectorAll("button")].map((tile) => tile.getAttribute("aria-label")),
      ["Maren Kest", "Bray Half-Hitch", "Odile", "Add a character"],
    );
    assert.equal(sent.some((message) => message.kind === "scene-command"), false);
  });

  it("keeps the header to the breadcrumb, title, Open in Cut, primary action, synopsis, chips, count and cast (T-13, turn 293f)", async () => {
    const mounted = await mountState(FIXTURE_STATE);
    const header = q(mounted, "header.fy-sw__head")!;
    assert.ok(header.querySelector(".fy-sw__breadcrumb") && header.querySelector("h1") && header.querySelector(".fy-sbsynopsis, textarea"));
    // Open in Cut sits before the one primary action (design turn 293f); Review scene is a scene tool.
    assert.equal(header.querySelector(".fy-sw__actions button")?.textContent, "Open in Cut");
    assert.equal(header.querySelectorAll(".fy-sw__actions button").length, 2);
    assert.match(q(mounted, ".fy-sw__options")?.textContent ?? "", /Review scene/);
    assert.ok(header.querySelector(".fy-sw__context") && header.querySelector(".fy-sw__metrics") && header.querySelector('[aria-label="Cast"]'));
    assert.equal(header.querySelector("input[type=checkbox]"), null, "no checkbox computed for a dispatch");
    assert.doesNotMatch(header.textContent ?? "", /sh_\d+|Generation|Dialogue guidance|Master playback|Table read/);
    assert.doesNotMatch(q(mounted, ".fy-sw__centre")?.textContent ?? "", /Table read · |Recorded performance/, "the panels under the header are gone (R-3)");
    const place = header.querySelector(".fy-sw__place")!;
    assert.equal(place.getAttribute("title"), "The Vigil");
    assert.match(place.textContent ?? "", /The Vigil$/);
    assert.equal(place.querySelector(".fy-sw__plate img"), null, "a kitless place uses initials without requesting a missing plate (#1154)");
    assert.ok(place.querySelector(".fy-sw__plate")?.textContent?.trim());
    assert.equal(place.getAttribute("aria-haspopup"), "dialog");
  });

  it("opens the place from its chip, and Change location hands over to the picker (R-18, R-19)", async () => {
    const mounted = await mountState(FIXTURE_STATE);
    await click(q(mounted, ".fy-sw__place")!);
    assert.equal(q(mounted, ".fy-chardialog")?.getAttribute("aria-label"), "The Vigil in scene 4");
    await click([...q(mounted, ".fy-chardialog")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Change location") as HTMLElement);
    assert.equal(q(mounted, ".fy-chardialog"), null, "the dialog steps aside for the picker");
    assert.equal(q(mounted, ".fy-castpicker")?.getAttribute("aria-label"), "Change location");
    assert.deepEqual([...q(mounted, ".fy-castpicker")!.querySelectorAll(".fy-castpicker__card")].map((card) => card.getAttribute("aria-label")), ["No location", "The Vigil · in the scene"]);
  });

  it("clears the place from Change location through one edit-scene null (issue 3153)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(FIXTURE_STATE);
    await click(q(mounted, ".fy-sw__place")!);
    await click([...q(mounted, ".fy-chardialog")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Change location") as HTMLElement);
    await click(q(mounted, '.fy-castpicker [aria-label="No location"]')!);
    const command = sent.find((message) => message.kind === "scene-command");
    assert.ok(command && command.kind === "scene-command");
    assert.deepEqual(command.command, { kind: "edit-scene", inherits: { location: null } });
    assert.equal(q(mounted, ".fy-castpicker"), null, "a press clears and closes");
  });

  it("names a place the world has no sheet for in words, not by its slug (issue 3001)", async () => {
    const mounted = await mountState(withSheets([], (scene) => { scene.inherits = { ...scene.inherits, location: "railway-hotel-lobby" }; }));
    assert.match(q(mounted, ".fy-sw__place")?.textContent ?? "", /Railway hotel lobby$/);
  });

  it("offers a dashed door when the scene has no location, and that door's picker lists locations only (R-2, R-20)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(withSheets([BRAY], (scene) => { scene.inherits = { timeOfDay: "night" }; }));
    assert.equal(q(mounted, ".fy-sw__place"), null);
    const door = q(mounted, ".fy-sw__door")!;
    assert.equal(door.textContent?.trim(), "Add a location");
    await click(door);
    const picker = q(mounted, ".fy-castpicker")!;
    assert.equal(picker.getAttribute("aria-label"), "Add a location");
    assert.deepEqual([...picker.querySelectorAll(".fy-castpicker__card")].map((card) => card.getAttribute("aria-label")), ["The Vigil"]);
    await click(picker.querySelector(".fy-castpicker__card") as HTMLElement);
    const command = sent.find((message) => message.kind === "scene-command");
    assert.ok(command && command.kind === "scene-command");
    assert.deepEqual(command.command, { kind: "edit-scene", inherits: { location: "the-vigil" } });
    assert.equal(q(mounted, ".fy-castpicker"), null, "a press adds and closes");
  });

  it("adds a character from the dashed box through one edit-scene, and a member already here is inert (R-4)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const mounted = await mountState(withSheets([ODILE]));
    await click(q(mounted, '[aria-label="Add a character"]')!);
    const picker = q(mounted, ".fy-castpicker")!;
    assert.equal(picker.getAttribute("aria-label"), "Add a character · scene 4");
    assert.deepEqual([...picker.querySelectorAll(".fy-castpicker__label")].map((label) => label.textContent), ["In Saltlight", "From the world"]);
    const maren = picker.querySelector('[aria-label="Maren Kest · in the scene"]') as HTMLButtonElement;
    assert.equal(maren.disabled, true);
    await click(maren);
    assert.equal(sent.some((message) => message.kind === "scene-command"), false, "in the scene, and inert");
    await click(picker.querySelector('[aria-label="Odile"]') as HTMLElement);
    const command = sent.find((message) => message.kind === "scene-command");
    assert.ok(command && command.kind === "scene-command" && command.command.kind === "edit-scene");
    const added = (command.command as { cast?: Record<string, { added?: string }> }).cast?.["odile"]?.added ?? "";
    assert.match(added, /^\d{4}-\d{2}-\d{2}T/, "the member carries the time it was added (R-6)");
    assert.equal(q(mounted, ".fy-castpicker"), null);
  });
});

it("completed plans collapse to a line and can be reopened", async () => {
  const mounted = await mountState(FIXTURE_STATE);
  await apply({ at: "2026-09-15T12:00:00Z", type: "production.plan-state",
    worldId: FIXTURE_WORLD_ID, productionId: "saltlight", states: [{
      planId: "dp_finished", productionId: "saltlight", sceneId: "sc_04",
      mode: "whole-scene", policy: "pre-authorized", capMicroUsd: 120000,
      status: "completed", passes: [], spentEstimateMicroUsd: 100000, next: { kind: "none" },
    }] });
  const summary = q(mounted, ".fy-swplans > button")!;
  assert.equal(summary.getAttribute("aria-expanded"), "false");
  assert.ok(!q(mounted, ".fy-swplans .fy-boardcard"));
  await click(summary);
  assert.equal(summary.getAttribute("aria-expanded"), "true");
  assert.ok(q(mounted, ".fy-swplans .fy-boardcard"));
});

it("completed plans keep failed passes visible", async () => {
  const mounted = await mountState(FIXTURE_STATE);
  await apply({ at: "2026-09-15T12:00:00Z", type: "production.plan-state",
    worldId: FIXTURE_WORLD_ID, productionId: "saltlight", states: [{
      planId: "dp_failed", productionId: "saltlight", sceneId: "sc_04",
      mode: "whole-scene", policy: "pre-authorized", capMicroUsd: 120000,
      status: "completed", passes: [{ passIndex: 0, state: "failed", estimatedMicroUsd: 0, reason: "Provider rejected the clip" }],
      spentEstimateMicroUsd: 0, next: { kind: "none" },
    }] });
  assert.equal(q(mounted, ".fy-swplans > button")!.getAttribute("aria-expanded"), "true");
  assert.match(q(mounted, ".fy-swplans")!.textContent ?? "", /Provider rejected the clip/);
});
