import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import {
  applyScorePatch, applyTimelineCommands, DialogueTimingIntentSchema, MEASURED_WORD_TIMING_ENGINE, performanceLineKey, seedStoryPictureTimeline, sha256Hex, STAGE_CAMERA_EVALUATOR_VERSION, stageSourceFingerprintInput,
  type ClientMessage, type ClientState, type PerformanceRecord, type SceneRecord,
} from "@arke-studio/contracts";
import { App } from "../src/App.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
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
  it("keeps an audible reading over the reaction in Direct and Sound and labels rehearsal after a rewrite (#3820)", async () => {
    const state = scored(SCORE);
    const film = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    film.meta.kind = "film";
    const scene = film.scenes[0]!;
    const words = "The verse, @maren-kest.";
    scene.script!.blocks[1]!.text = words;
    const effect = { id: "sp_box", lane: "effect" as const, takeId: "tk_01J8E0000000000000000000T1",
      atSec: .25, what: "Box closes", followWord: "blk_verse", by: "person" as const };
    scene.score = { ...scene.score, sound: { cues: [{ blockId: "blk_verse", text: "Latch" }] }, spots: [effect] };
    const target = { productionId: film.meta.id, sceneId: scene.id, sceneVersion: scene.version, shotId: "sh_12",
      blockId: "blk_verse", speakerSheetId: "maren-kest", authoredTextHash: "sha256:" + sha256Hex(words) };
    const id = "pf_01J8G0000000000000000000P1", selectedAt = "2026-08-01T14:01:12Z", hash = "sha256:" + "1".repeat(64);
    film.performances.push({ id, target, file: "read.wav", provenance: { outputHash: hash, outputTechnical: { durationSec: 2.5 } } } as PerformanceRecord);
    film.performanceReview.reviews.push({ target, performanceId: id, decision: "accept", by: "user", requestId: id.slice(3), ts: selectedAt });
    film.performanceReview.selections[performanceLineKey(target)] = { target, performanceId: id, selectedAt, selectedBy: "user" };
    film.performanceWordChecks = [{ requestId: id.slice(3), ts: selectedAt, performanceId: id,
      comparison: { status: "compared", audioHash: hash, targetTextHash: target.authoredTextHash, observedText: words,
        transcriber: { id: "test", version: "1", normalizationVersion: 1 }, result: "exact", differences: [], boundaryAlignment: "unavailable" },
      speech: { startSec: .25, endSec: 2, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "base-en" } } }];
    const timing = DialogueTimingIntentSchema.parse({ overflow: { mode: "across-cuts" } });
    film.timeline = { status: "ready", timeline: applyTimelineCommands(seedStoryPictureTimeline(film), [
      { kind: "add-track", trackId: "tr_voice", trackKind: "dialogue", name: "Voice" },
      { kind: "place", trackId: "tr_voice", clip: { id: "cl_verse", startFrame: 48, durationFrames: 60, sourceInFrames: 0,
        source: { kind: "performance", performanceId: id, shotId: target.shotId, label: "Verse", sourceHash: hash, leadInSec: 2, timing } } },
    ]) };
    const m = await mount(structuredClone(state));
    const choose = (view: string) => click(byText(m, '[aria-label="Score view"] button', view));
    await choose("Direct");
    assert.match(q(m, ".fy-score__detailwho")!.textContent!, /Cut frames 48–107/);
    const verse = q(m, '.fy-score__block[data-kind="dialogue"]')!;
    assert.doesNotMatch(verse.title, /@maren-kest/);
    assert.equal(parseFloat(verse.style.left), 20);
    assert.equal(parseFloat(verse.style.width), 25);
    const cue = q(m, ".fy-score__cue")!;
    assert.match(cue.textContent!, /Latch · Cut frame 54/);
    assert.match(cue.title, /Box closes · Cut frame 54/);
    assert.equal(parseFloat(cue.style.left), 22.5);
    await choose("Sound");
    const voice = q(m, ".fy-sound__line")!;
    assert.equal(parseFloat(voice.style.left), 20);
    assert.equal(parseFloat(voice.style.maxWidth), 25);
    assert.match(voice.title, /Cut frames 48–107/);
    assert.match(voice.title, /Sound cue at Cut frame 54/);
    const fx = q(m, ".fy-sound__fx")!;
    assert.equal(parseFloat(fx.style.left), 22.5);
    await click(fx);
    assert.match(q(m, '[aria-label="Follow first word"]')!.textContent!, /Keep take time.*The verse/);
    assert.match(q(m, ".fy-sound__cue")!.textContent!, /Cut frame 54/);
    assert.equal(q(m, ".fy-sound__nudge"), null);
    const spotted = structuredClone(state);
    const withSpot = spotted.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    withSpot.score!.spots!.push({ id: "sp_verse", lane: "line", takeId: effect.takeId, atSec: .25, blockId: "blk_verse", by: "person" });
    await act(async () => __setStateForTest(spotted));
    assert.equal(q(m, ".fy-sound__line")!.getAttribute("data-cue"), "sp_verse");
    assert.match(q(m, '[aria-label="Follow first word"]')!.textContent!, /The verse/);
    assert.match(q(m, ".fy-sound__cue")!.textContent!, /Cut frame 54/);
    await act(async () => __setStateForTest(structuredClone(state)));
    await choose("Sheet");
    assert.match(q(m, 'article[aria-label="Direction sheet"]')!.textContent!, /Box closes · First word at Cut frame 54/);
    assert.match(q(m, 'article[aria-label="Direction sheet"]')!.textContent!, /Recording · 2\.5 s · Cut frames 48–107/);
    assert.match(q(m, 'article[aria-label="Direction sheet"]')!.textContent!, /Latch · Cut frame 54/);
    // A new angle in the same beat has no picture on the saved Cut yet.
    const draft = structuredClone(state);
    const changed = draft.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    if (!("shots" in changed)) throw new Error("Expected a linear scene");
    changed.shots.push({ id: "sh_new", number: 14, title: "A new angle", description: "The rail.", durationSec: 3 });
    await act(async () => __setStateForTest(draft));
    await choose("Direct");
    assert.match(q(m, ".fy-score__cue")!.textContent!, /Latch · Cut frame 54/);
    assert.equal(parseFloat(q(m, ".fy-score__cue")!.style.left), 22.5);
    assert.match(q(m, ".fy-score__detailwho")!.textContent!, /Cut frames 48–107/);
    scene.score = { spots: [effect], beats: [
      { id: "bt_rail", from: "blk_rail", name: "The rail" },
      { id: "bt_verse", from: "blk_verse", name: "The verse" },
      { id: "bt_lamps", from: "blk_lamps", name: "The lamps" },
    ] };
    await act(async () => __setStateForTest(structuredClone(state)));
    await choose("Read");
    await click(q(m, '[aria-label="Direct beat 2"]')!);
    assert.match(q(m, ".fy-score__detailwho")!.textContent!, /Cut frames 48–107/);
    await choose("Sound");
    scene.script!.blocks[1]!.text = "Listen.";
    await act(async () => __setStateForTest(structuredClone(state)));
    assert.equal(q(m, ".fy-sound__line")!.getAttribute("data-timed"), "false");
    assert.equal(q(m, ".fy-sound__fx"), null);
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    await click(byText(m, "button", "Review Box closes"));
    const select = q(m, '[aria-label="Follow first word"]')!;
    assert.match(select.textContent!, /Line unavailable/);
    const key = Object.keys(select).find(candidate => candidate.startsWith("__reactProps$"))!;
    const props = (select as unknown as Record<string, { onChange(event: { target: { value: string } }): void }>)[key]!;
    await act(async () => props.onChange({ target: { value: "" } }));
    await choose("Direct");
    const message = sent.findLast(item => item.kind === "scene-command");
    assert.ok(message?.kind === "scene-command" && message.command.kind === "set-score");
    assert.equal(message.command.score.spots?.sp_box?.followWord, null);
    assert.equal(message.command.score.spots?.sp_box?.atSec, .25);
    assert.match(q(m, ".fy-score__detailwho")!.textContent!, /Rehearsal/);
  });

  it("prints each change of intent once, including beats inside one shot and without a shot (#3833)", async () => {
    const state = scored({ ...SCORE, beats: [
      ...SCORE!.beats!,
      { id: "bt_verse", from: "blk_verse", intent: "Let him hear.", sound: "One breath." },
      { id: "bt_lamps", from: "blk_lamps", intent: "No reply." },
    ] });
    const scene = state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    if (!("shots" in scene)) throw new Error("Expected the linear scene");
    scene.shots = [scene.shots[0]!];
    const m = await mount(state);
    await click(byText(m, '[aria-label="Score view"] button', "Sheet"));
    const report = q(m, 'article[aria-label="Direction sheet"]')!.textContent!;
    assert.match(report, /grips the rail.*Let him hear\..*One breath\..*The verse, under the water/s);
    assert.match(report, /Without a shot.*No reply\..*The lamps flare/s);
    assert.equal(report.split("She hears it and will not say so.").length, 2);
    assert.equal(report.split("Let him hear.").length, 2);
  });

  it("updates the printed duration with the chosen read and flags a rewrite until undo (#3833)", async () => {
    const state = scored(SCORE);
    const production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    const scene = production.scenes[0]!;
    const target = { productionId: production.meta.id, sceneId: scene.id, sceneVersion: scene.version, shotId: "sh_12",
      blockId: "blk_verse", speakerSheetId: "maren-kest", authoredTextHash: "sha256:" + sha256Hex("The verse, under the water.") };
    const selectedAt = "2026-08-01T14:01:12Z";
    const key = performanceLineKey(target);
    const select = (performanceId: string, durationSec: number) => {
      production.performances.push({ id: performanceId, target, provenance: { outputTechnical: { durationSec } } } as PerformanceRecord);
      production.performanceReview.reviews.push({ target, performanceId, decision: "accept", by: "user",
        requestId: performanceId.slice(3), ts: selectedAt });
      production.performanceReview.selections[key] = { target, performanceId, selectedAt, selectedBy: "user" };
    };
    select("pf_01J8G0000000000000000000P1", 1.25);
    const m = await mount(structuredClone(state));
    await click(byText(m, '[aria-label="Score view"] button', "Sheet"));
    const report = () => q(m, 'article[aria-label="Direction sheet"]')!.textContent!;
    assert.match(report(), /Recording · 1\.25 s/);
    select("pf_01J8G0000000000000000000P2", 1.5);
    await act(async () => __setStateForTest(structuredClone(state)));
    assert.match(report(), /Recording · 1\.5 s/);
    const rewrite = structuredClone(state);
    rewrite.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!.script!.blocks[1]!.text = "Listen.";
    await act(async () => __setStateForTest(rewrite));
    assert.match(report(), /Listen\..*Reading needs review/s);
    assert.doesNotMatch(report(), /Recording ·/);
    await act(async () => __setStateForTest(state));
    assert.match(report(), /Recording · 1\.5 s/);
  });

  it("prints both uses of a shot on the Cut clock with their own takes and no provider details (#3833)", async () => {
    const state = scored(SCORE);
    const production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    const [first] = production.takes;
    const other = { ...first!, id: "tk_01J8F0000000000000000000B4", params: { internal: "Private field" },
      prompt: "Private prompt", dispatchedAt: "2026-08-01T14:01:12Z", completedAt: "2026-08-01T14:02:04Z" };
    production.takes.push(other);
    production.scenes[0]!.score = { ...SCORE, spots: [
      { id: "sp_room", lane: "room", by: "person", takeId: other.id, atSec: 0, what: "Wind in the rigging" },
      { id: "sp_dip", lane: "room", by: "person", takeId: other.id, atSec: 0.5, endSec: 1.5, dip: true },
    ] };
    const timeline = seedStoryPictureTimeline(production);
    const [clip, next] = timeline.tracks[0]!.clips;
    assert.ok(clip && next);
    const fps = timeline.frameRate;
    clip.startFrame = 5 * fps;
    clip.durationFrames = fps;
    next.startFrame = 8 * fps;
    next.durationFrames = fps;
    timeline.tracks[0]!.clips.splice(1, 0, { ...clip, id: "cl_repeat", startFrame: 6 * fps, durationFrames: 2 * fps,
      source: { kind: "take", takeId: other.id, label: "Private file name" } });
    production.timeline = { status: "ready", timeline };
    const m = await mount(state);
    await click(byText(m, '[aria-label="Score view"] button', "Sheet"));
    const report = q(m, 'article[aria-label="Direction sheet"]')!;
    assert.match(report.textContent!, /Cut · 4 s/);
    // The storyboard frame is take 2 in the Library.
    assert.match(report.textContent!, /Take 1 · 0 s–1 s.*Take 3 · 1 s–3 s/s);
    assert.match(report.textContent!, /Shot 13.*3 s–4 s/s);
    assert.match(report.textContent!, /Wind in the rigging.*1.5 s–2.5 s · Falls away/s);
    assert.doesNotMatch(report.textContent!, /Private|seedance|clip\.mp4|references\//);
  });

  it("checks the Stage camera separately from the prompt lens, even at the same version (#3833)", async () => {
    const state = scored();
    const production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    production.meta.look = { lens: { length: "long" } };
    production.meta.aspect = "16:9";
    const scene = production.scenes[0]!;
    if (!("shots" in scene)) throw new Error("Expected the linear scene");
    const shot = scene.shots[0]!;
    delete shot.framing;
    delete scene.defaults;
    shot.durationSec = 4;
    shot.staging = { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] };
    const movie = "ar_01J8G0000000000000000000B9", opening = "ar_01J8G0000000000000000000C1";
    shot.staging.playblast = { artifactId: movie, openingFrameArtifactId: opening, version: 1, durationSec: 4, aspect: "16:9",
      lens: "", evaluatorVersion: STAGE_CAMERA_EVALUATOR_VERSION, sourceFingerprint: sha256Hex(stageSourceFingerprintInput(scene, shot, "16:9")) };
    const base = { ...state.world!.artifacts[0]!, production: production.meta.id,
      origin: { by: "system" as const, producedBy: "stage:" + shot.id } };
    const drawing = "ar_01J8G0000000000000000000C2";
    state.world!.artifacts.push(
      { ...base, id: movie, file: "blockout.mp4", kind: "video", mediaInfo: { durationSec: 4, hasAudio: false, frameRate: 30, width: 1280, height: 720 } },
      { ...base, id: opening, file: "opening.png", kind: "image" },
      { ...base, id: drawing, file: "drawing.png", kind: "image" },
    );
    production.selections[shot.id] = { trimInSec: 0, startFrameArtifactId: drawing };
    const timeline = seedStoryPictureTimeline(production);
    const clip = timeline.tracks[0]!.clips[0]!;
    assert.ok(clip.source.kind === "shot" && clip.source.shotId === shot.id);
    clip.source.animaticBlockoutId = movie;
    production.timeline = { status: "ready", timeline };
    const m = await mount(structuredClone(state));
    await click(byText(m, '[aria-label="Score view"] button', "Sheet"));
    const report = () => q(m, 'article[aria-label="Direction sheet"]')!.textContent!;
    assert.match(report(), /long lens/);
    assert.doesNotMatch(report(), /Blockout needs review/);
    const picture = () => q(m, '[aria-label="Direction sheet"] [aria-label="Shot 12"] img')?.getAttribute("src");
    assert.match(picture()!, /opening\.png/);
    assert.match(report(), /Stage blockout/);
    shot.staging.keys[0]!.p[0]++;
    await act(async () => __setStateForTest(state));
    assert.match(report(), /Blockout needs review/);
    assert.match(picture()!, /drawing\.png/);
  });

  it("follows changed direction and flags a changed blockout in a silent scene (#3833)", async () => {
    const state = scored();
    const production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
    const scene = production.scenes[0]!;
    if (!("shots" in scene)) throw new Error("Expected the linear scene");
    scene.script = { blocks: [scene.script!.blocks[0]!] };
    scene.shots = [scene.shots[0]!];
    const shot = scene.shots[0]!;
    shot.audio = { kind: "silence" };
    shot.staging = { version: 2, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }],
      playblast: { artifactId: "ar_01J8G0000000000000000000B9", version: 1, durationSec: 4, aspect: "16:9" } };
    shot.performance = "Wait at the rail.";
    const m = await mount(state);
    await click(byText(m, '[aria-label="Score view"] button', "Sheet"));
    const report = () => q(m, 'article[aria-label="Direction sheet"]')!.textContent!;
    assert.match(report(), /Blockout needs review.*Silent beat.*Wait at the rail\./s);
    assert.doesNotMatch(report(), /No selected reading/);
    const changed = structuredClone(state);
    const revision = changed.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
    if (!("shots" in revision)) throw new Error("Expected the linear scene");
    revision.version++;
    revision.shots[0]!.performance = "Step back.";
    await act(async () => __setStateForTest(changed));
    assert.match(report(), /Scene 4 · v3.*Step back\./s);
    assert.doesNotMatch(report(), /Wait at the rail/);
    await act(async () => __setStateForTest(state));
    assert.match(report(), /Scene 4 · v2.*Wait at the rail\./s);
  });

  it("opens a printable Direction sheet without writing or discarding the playing draft (#3833)", async () => {
    const state = scored(SCORE);
    const scene = state.world!.productions.find(item => item.meta.id === "saltlight")!.scenes[0]!;
    scene.script!.blocks[1]!.text = "Wait <script>quietly</script> & listen.";
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    const m = await mount(state);
    const choose = (label: string) => click(byText(m, '[aria-label="Score view"] button', label));
    await choose("Direct");
    await click(all(m, ".fy-score__stavetext")[0]!);
    const editor = q(m, ".fy-score__staveedit") as HTMLTextAreaElement;
    editor.value = "Keep this draft.";
    const before = sent.length;
    // Linkedom does not track the textarea's autofocus.
    Object.defineProperty(document, "activeElement", { value: editor, configurable: true });
    try { await choose("Sheet"); }
    finally { Reflect.deleteProperty(document, "activeElement"); }
    const sheet = q(m, 'article[aria-label="Direction sheet"]')!;
    assert.match(sheet.textContent!, /She hears it and will not say so\./);
    assert.match(sheet.textContent!, /Wait <script>quietly<\/script> & listen\./);
    assert.equal(sheet.querySelector("script, input, textarea, [contenteditable]"), null);
    assert.match(sheet.textContent!, /to deny it.*the grip tightens.*on the water.*the lamps answer/s);
    assert.match(sheet.textContent!, /water against the hull/);
    assert.match(sheet.textContent!, /bells/);
    assert.match(sheet.textContent!, /Check coverage/);
    assert.doesNotMatch(sheet.textContent!, /Keep this draft/);
    assert.ok(byText(m, "article button", "Print report"));
    const otherViews = all(m, '[aria-label="View"] [role="radio"][aria-checked="false"]') as HTMLButtonElement[];
    assert.ok(otherViews.some(tab => tab.textContent === "Storyboard"));
    assert.ok(otherViews.some(tab => tab.textContent === "Preview"));
    for (const tab of otherViews) {
      assert.ok(tab.disabled, tab.textContent!);
      await click(tab);
    }
    await choose("Direct");
    assert.ok(otherViews.every(tab => !tab.disabled));
    assert.equal(q(m, ".fy-score__staveedit"), editor);
    assert.equal(editor.value, "Keep this draft.");
    assert.deepEqual(sent.slice(before), []);
  });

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

  for (const edit of ["playing", "clear", "intent", "first intent"] as const) {
    it("undoes a saved direction edit after reading Sheet · " + edit + " (#3833)", async () => {
      const state = scored(edit === "first intent" ? undefined : SCORE);
      const sent: ClientMessage[] = [];
      __setBridgeForTest(capture(sent));
      const m = await mount(structuredClone(state));
      const scene = state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
      const before = structuredClone(scene.score);
      const switchTo = (label: string) => click(byText(m, '[aria-label="Score view"] button', label));
      const undo = () => byText(m, "button", "Undo direction edit");
      const writes = () => sent.filter(row => row.kind === "scene-command");
      const publish = async () => {
        const save = writes().at(-1)!;
        assert.equal(save.baseVersion, scene.version);
        assert.ok(save.command.kind === "set-score");
        scene.score = applyScorePatch(scene.score, save.command.score, scene.script!.blocks.map(block => block.id));
        scene.version++;
        await act(async () => __setStateForTest(structuredClone(state)));
      };
      await switchTo("Direct");
      const field = edit.includes("intent") ? "intent" : "stave";
      const selector = ".fy-score__" + field;
      const prior = q(m, selector + "text")!.textContent;
      await click(q(m, selector + "text")!);
      await blurWith(q(m, selector + "edit")!, edit === "clear" ? "" : "Hold back the answer.");
      assert.ok(!undo(), "there is no saved change yet");
      await publish();
      assert.ok(undo());
      await switchTo("Sheet");
      const report = () => q(m, 'article[aria-label="Direction sheet"]')!;
      assert.equal(report().textContent!.includes("Hold back the answer."), edit !== "clear");
      assert.equal(report().textContent!.includes("to deny it"), field === "intent" && !!before);
      assert.equal(report().querySelectorAll("button").length, 1, "only Print report");
      await switchTo("Direct");
      assert.equal(writes().length, 1);
      await click(undo());
      assert.equal(writes().length, 2);
      await publish();
      assert.deepEqual(scene.score, before);
      assert.ok(!undo());
      assert.equal(q(m, selector + "text")!.textContent, prior);
      await switchTo("Sheet");
      assert.doesNotMatch(report().textContent!, /Hold back the answer/);
      assert.equal(report().textContent!.includes("to deny it"), !!before);
      assert.equal(writes().length, 2);
    });
  }

  for (const mismatch of ["refused", "different note", "newer version"]) {
    it("withholds direction Undo on a " + mismatch + " response (#3833)", async () => {
      const state = scored(structuredClone(SCORE));
      const sent: ClientMessage[] = [];
      __setBridgeForTest(capture(sent));
      const m = await mount(structuredClone(state));
      await click(byText(m, '[aria-label="Score view"] button', "Direct"));
      await click(q(m, ".fy-score__stavetext")!);
      await blurWith(q(m, ".fy-score__staveedit")!, "Stay still.");
      const scene = state.world!.productions.find(p => p.meta.id === "saltlight")!.scenes[0]!;
      if (mismatch === "refused") await act(async () => __applyEventForTest({ type: "scene.write-refused", at: "2026-11-04T12:00:00Z",
        worldId: FIXTURE_WORLD_ID, productionId: "saltlight", sceneFile: "04-the-verse-rises", reason: "Scene moved." }));
      scene.score!.lines!.blk_verse!.playing = mismatch === "different note" ? "Turn." : "Stay still.";
      scene.version += mismatch === "newer version" ? 2 : 1;
      await act(async () => __setStateForTest(state));
      assert.ok(!byText(m, "button", "Undo direction edit"));
      assert.equal(sent.filter(row => row.kind === "scene-command").length, 1);
    });
  }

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
