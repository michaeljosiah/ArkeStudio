import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import { applyTimelineCommands, cutChecks, defaultEffectClip, redoTimelineHistory, undoTimelineHistory, type ClientMessage, type ClientState, type TimelineClipCommand } from "@arke-studio/contracts";
import { animaticDecision, animaticDigest, captureAnimaticRange, ClientMessageSchema, performanceLineKey, sha256Hex,
  STAGE_CAMERA_EVALUATOR_VERSION, stageSourceFingerprintInput, ulid } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { ConversationTranscript } from "../src/components/conversation.js";
import { newId, WorldChatWorkspaceSchema } from "@arke-studio/contracts";
import { emitEvent } from "../src/lib/store/events.js";
import { emitForTest, playbackSnapshot, setAudioFactoryForTest } from "../src/lib/audio.js";
import { happyWanEstimate, JobSchema, jobSummary, JobSummarySchema, takeRequestChanges, takeRequestMaterial, TakeRequestSchema, TimelineClipIdSchema } from "@arke-studio/contracts";
import { __connectionStatusForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { playFrom, viewerClock } from "../src/lib/viewer-range.js";
import { pictureDragCommand, timingEntryCommand } from "../src/lib/picture-edit.js";
import { rippleLine } from "../src/screens/cut.js";
import { cutEpisodes, cutScenes, episodeTitle, sceneFacts } from "../src/screens/cut-scenes.js";
import { cutLayoutFixture } from "./cut-layout-fixture.js";
import { showPassage } from "./scene-adaptation-fixture.js";
import { previewLoaded } from "./take-preview-fixture.js";
import { SHIPPED_MANIFEST } from "../../providers/src/manifest-data.js";

/*
 * The Cut by scene (design turn 293): the title is a scene picker, the scenes are a strip of
 * bands, and a scene opened by its address is its own stretch of the one film timeline.
 */

const dom = parseHTML("<!doctype html><html><head></head><body></body></html>");
let width = 1360;
Object.assign(dom.window, {
  innerWidth: width, innerHeight: 850, location: { origin: "http://fixture.test" }, getComputedStyle: () => ({ direction: "ltr" }),
  matchMedia: (query: string) => ({
    matches: query.split(",").some(part => !part.includes("orientation: landscape") && (!part.includes("hover:") || part.includes("hover: none")) && (!part.includes("pointer:") || part.includes("pointer: coarse")) && [...part.matchAll(/\((min|max)-width: (\d+)px\)/g)].every(([, kind, value]) => kind === "min" ? width >= Number(value) : width <= Number(value))),
    addEventListener() {}, removeEventListener() {},
  }),
});
Object.assign(dom.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 60, width: 1000, height: 60 }),
  showModal(this: HTMLElement) { this.setAttribute("open", ""); }, close(this: HTMLElement) { this.removeAttribute("open"); },
  scrollIntoView() {}, setPointerCapture() {}, releasePointerCapture() {}, select() {},
});
Object.defineProperty(dom.HTMLElement.prototype, "clientWidth", { get: () => 1000, configurable: true });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), { readyState: 0, pause() {}, play: () => Promise.resolve() });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | null = null;
let sent: ClientMessage[] = [];
const find = (selector: string) => dom.document.querySelector<HTMLElement>(selector)!;
const all = (selector: string) => [...dom.document.querySelectorAll<HTMLElement>(selector)];
const props = (element: HTMLElement) => (element as unknown as Record<string, { onClick?: (event: unknown) => void }>)[Object.keys(element).find(key => key.startsWith("__reactProps"))!]!;
const press = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, button: 0, detail: 1, stopPropagation() {}, preventDefault() {} };
const click = async (element: HTMLElement) => { await act(async () => { props(element).onClick!({ ...press, currentTarget: element, target: element }); }); };

/** The harbour and the verse on the timeline, and a third scene set up but not laid out. */
function fixture() {
  const state = cutLayoutFixture();
  const production = state.world!.productions[0]!;
  const verse = production.scenes.find(scene => scene.id === "sc_04")!;
  if (!("shots" in verse)) throw new Error("Expected shot fixture");
  production.scenes.push({ ...structuredClone(verse), id: "sc_05", number: 5, order: 5, slug: "the-ebb", title: "The ebb",
    shots: verse.shots.slice(0, 3).map((shot, index) => ({ ...shot, id: `sh_9${index}`, number: 90 + index, title: `Ebb ${index + 1}`, durationSec: 4 })) });
  return state;
}

let mounted: ClientState | null = null;
async function mount(address: string, prepare?: (state: ClientState) => void) {
  sent = [];
  const host = dom.document.createElement("div"); dom.document.body.append(host); root = createRoot(host);
  const bridge = { connect() {}, subscribe() { return () => {}; }, send(raw: string) { sent.push(JSON.parse(raw)); } } as unknown as ArkeBridge;
  Object.assign(dom.window, { arke: bridge });
  const state = fixture();
  prepare?.(state);
  mounted = state;
  const base = "/w/" + state.world!.meta.worldId + "/p/saltlight";
  // The fixture already has an open connection and a snapshot. A second hello would retry during slow renders.
  await act(async () => { __setBridgeForTest(bridge); __setStateForTest(state); root!.render(<MemoryRouter initialEntries={[base + address]}><App /></MemoryRouter>); });
}
afterEach(async () => { await act(async () => { root?.unmount(); }); root = null; dom.document.body.replaceChildren(); __setBridgeForTest(null); __connectionStatusForTest("closed"); });

it("seeks from a film repair without changing the phone's whole-film scope (#3833)", async t => {
  width = dom.window.innerWidth = 390;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04&atFrame=659");
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:27:11");
  assert.equal(find("[data-testid=scene-notice]"), null);
});

it("opens the unlinked reply from Performances even after Storyboard (#3833)", async () => {
  await mount("/scenes/sc_04?film=Storyboard", state => {
    const page = state.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    for (const shot of page.shots) { delete shot.audio; delete shot.covers; }
    page.script = { blocks: ["blk_one", "blk_two"].map(id => ({ id, kind: "dialogue", text: "Wait.", speaker: "maren-kest" })) };
  });
  await click(all(".fy-sw__tabs button").find(button => button.textContent === "Performances")!);
  await click(all('[aria-label="Animatic checks"] a').find(link => link.textContent === "Open dialogue 2 in Read")!);
  assert.ok(find('[data-score-block="blk_two"][tabindex="-1"]'));
  assert.equal(find('[data-score-block="blk_one"][tabindex="-1"]'), null);
});

it("shows the same off-screen, room and portrait repairs as Arke before ordering (#3829)", async () => {
  await mount("/scenes/sc_04?film=Animatic", state => {
    state.world!.referenceKits = [];
    const scene = state.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
    assert.ok("shots" in scene);
    // Maren is already staged in shot 12. Only the second shot needs a visibility decision.
    assert.ok(scene.shots[0]!.staging?.cast?.some(person => person.sheetId === "maren-kest"));
    scene.shots[0]!.description = "Maren Kest waits.";
    delete scene.shots[1]!.staging;
    scene.shots[1]!.description = "Maren Kest opens the letter.";
  });
  const needs = find(".fy-take-prep");
  assert.match(needs.textContent!, /Maren Kest is named but off screen/);
  assert.match(needs.textContent!, /main photo, body reference, costume/);
  assert.match(needs.textContent!, /Choose a room picture/);
  assert.equal(needs.querySelector('a[href*="/shots/sh_12"]'), null);
  assert.ok(needs.querySelector('a[href*="/shots/sh_13"]'));
  assert.ok(needs.querySelector('a[href*="/cast/maren-kest/kit?attach=scene:saltlight:sc_04"]'));
  assert.equal(needs.querySelectorAll('a[href*="/locations/the-vigil/reference"]').length, 1);
});

it("keeps the film rehearsal and returned takes on the scene, with no automatic order (#3833)", async () => {
  await mount("/scenes/sc_04?view=score");
  const button = (label: string) => all("button").find(item => item.textContent === label)!;
  await click(button("Film workflow"));
  assert.deepEqual(all(".fy-sw__tabs [role=radio]").map(el => el.textContent).filter(name => name !== "Blocking"),
    ["Screenplay", "Performances", "Storyboard", "Direction", "Animatic", "Takes"]);
  await click(button("Performances"));
  assert.ok(find('.fy-film-review[aria-label="Performances"]'));
  await click(button("Animatic"));
  assert.ok(button("Watch animatic"));
  const castLink = find('.fy-take-prep a[href*="/cast/maren-kest/"]');
  assert.ok(castLink?.getAttribute("href")?.endsWith("/looks?attach=scene:saltlight:sc_04&film=Animatic"));
  await click(button("Takes"));
  assert.ok(find('nav[aria-label="Returned takes"]'));
  assert.equal(find('.fy-film-review [aria-label="Animatic approval"]'), null);
  assert.ok(button("Open animatic"));
  assert.equal(sent.filter(msg => msg.kind === "inspect-take-score" || msg.kind === "approve-animatic").length, 0);
});

it("opens a shot in the saved animatic at its scene frame, without moving the Cut (#3822)", async t => {
  const oldRequest = globalThis.requestAnimationFrame, oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    globalThis.requestAnimationFrame = oldRequest;
    globalThis.cancelAnimationFrame = oldCancel;
  });
  await mount("/scenes/sc_04?film=Animatic", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    production.selections.sh_13 = { trimInSec: 0, startFrameArtifactId: rehearsalDrawing(state).id };
  });
  const strip = all('[aria-label="Watch from a shot"] button');
  assert.match(strip[1]!.textContent!, /Shot 13/);
  assert.ok(strip[1]!.querySelector("img"));
  sent = [];
  await click(strip[1]!);
  assert.equal(find('[aria-label="Frame in saved scene"]').getAttribute("aria-valuetext"), "Scene frame 96 · Cut frame 516");
  assert.match(find(".fy-saved-scene .fy-cutviewer").textContent!, /Shot 13/);
  const control = (name: string) => all(".fy-saved-scene button").find(item => item.textContent === name)!;
  await click(control("Restart"));
  await click(control("Play"));
  assert.equal(find('[aria-label="Frame in saved scene"]').getAttribute("aria-valuetext"), "Scene frame 0 · Cut frame 420");
  await click(control("Pause"));
  assert.deepEqual(sent, []);
});

it("titles the whole film as a picker, and keeps Import media to its icon (293a)", async () => {
  await mount("/cut");
  assert.equal(find(".fy-cutpick h1").textContent, "The cut");
  assert.match(find(".fy-cutpick-title .fy-cuthead__meta").textContent!, /^Whole film · \d+:\d\d · 3 scenes$/);
  const importPress = find(".fy-cut-import");
  assert.equal(importPress.getAttribute("aria-label"), "Import media");
  assert.equal(importPress.textContent, "", "the press is its icon alone");
  assert.equal(find(".fy-cuthead .ui-btn").textContent, "Watch from top");
  assert.deepEqual(all(".fy-scenestrip .fy-sceneband").map(band => band.getAttribute("aria-label")), ["Open 3 · At the harbour", "Open 4 · The verse rises"], "only scenes on the timeline are bands");
});

it("lists the whole film and every scene in story order, the scene not laid out too (293b)", async () => {
  await mount("/cut");
  await click(find(".fy-cutpick"));
  assert.equal(find(".fy-cutpick").getAttribute("aria-expanded"), "true");
  const rows = all(".fy-cutpick__menu [role=menuitem]");
  assert.deepEqual(rows.map(row => row.querySelector(".fy-cutpick__name")!.textContent), ["Whole film", "3At the harbour", "4The verse rises", "5The ebb"]);
  assert.match(rows[3]!.querySelector(".fy-cutpick__meta")!.textContent!, /^0:12 · 3 shots$/, "the scene not laid out has its planned length");
  await click(rows[2]!);
  assert.equal(dom.document.querySelector(".fy-cutpick__menu"), null, "choosing closes the list");
  assert.equal(find(".fy-cutpick h1").textContent, "4 · The verse rises");
});

it("watches the saved scene in Preview on the Cut clock and returns to the original strip (#3822)", async () => {
  await mount("/scenes/sc_04?view=preview", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    production.meta.aspect = "9:16";
    if (production.timeline?.status !== "ready") throw new Error("Expected timeline");
    const picture = production.timeline.timeline.tracks.find(track => track.kind === "picture")!;
    // A hand edit moves the reaction six frames earlier. Leave the script alone.
    const first = picture.clips.find(clip => clip.id === "cl_12")!;
    const next = picture.clips.find(clip => clip.id === "cl_13")!;
    first.durationFrames -= 6;
    next.startFrame -= 6;
    next.durationFrames += 6;
  });
  const strip = find('[aria-label="Scene shots"]');
  assert.ok(strip);
  const watch = all(".fy-swpreview button").find(item => item.textContent === "Watch saved Cut");
  assert.ok(watch);
  sent = [];
  await click(watch);
  await act(async () => { await import("../src/screens/scene-workspace/saved-scene-preview.js"); });
  assert.equal(find(".fy-saved-scene").style.getPropertyValue("--cut-aspect"), "9/16");
  const button = (label: string) => all('[role="dialog"] button').find(item => item.textContent === label)!;
  const position = () => find('[aria-label="Frame in saved scene"]');
  assert.equal(position().getAttribute("max"), "1187");
  assert.equal(position().getAttribute("aria-valuetext"), "Scene frame 0 · Cut frame 420");
  await click(button("Shot 13"));
  assert.equal(position().getAttribute("aria-valuetext"), "Scene frame 90 · Cut frame 510");
  await click(button("Loop scene"));
  assert.equal(button("Loop scene").getAttribute("aria-pressed"), "true");
  await click(button("Restart"));
  assert.equal(position().getAttribute("aria-valuetext"), "Scene frame 0 · Cut frame 420");
  await click(button("Close"));
  assert.equal(find('[aria-label="Frame in saved scene"]'), null);
  assert.equal(find('[aria-label="Scene shots"]'), strip);
  assert.deepEqual([...sent], [], "watching grants no approval and makes no edit");
});

it("opens a scene as its stretch of the film, between its neighbours, with The cut the way back (293c)", async () => {
  await mount("/cut?scene=sc_04");
  assert.equal(find(".fy-cutpick h1").textContent, "4 · The verse rises");
  const meta = find(".fy-cutpick-title .fy-cuthead__meta").textContent!;
  assert.match(meta, /^The cut · \d+:\d\d · 4 shots · from 0:18$/);
  assert.equal(all(".fy-cuthead .ui-btn").find(button => /Watch/.test(button.textContent!))!.textContent, "Watch scene");
  assert.equal(find(".fy-scenecap--in").getAttribute("aria-label"), "Open 3 · At the harbour");
  assert.equal(dom.document.querySelector(".fy-scenecap--out"), null, "nothing follows the last scene on the timeline");
  assert.equal(find(".fy-scenecaps__here").textContent, "4 · The verse rises");
  // The lanes stay the film's, widened so the scene fills the width; the ruler reads from its first frame.
  assert.match(find(".fy-timeline__zoomwrap").getAttribute("style")!, /width: ?calc\(88px \+ \(100% - 88px\) \* 1\.3/);
  assert.equal(find(".fy-timeline__tick .fy-mono").textContent, "0:00");
  assert.match(all(".fy-cutfoot .fy-mono")[1]!.textContent!, /^4 of 4 shots placed · \d+ gaps?$/, "the foot counts the scene's own shots");
  assert.equal(dom.document.querySelector(".fy-driftchip"), null, "how the cut differs from the story is the film's to say");
  await click(find(".fy-cutpick__up"));
  assert.equal(find(".fy-cutpick h1").textContent, "The cut");
});

it("opens a scene not laid out on its shots as ghosts, and lays it out with Arke's assembly (293e)", async () => {
  await mount("/cut?scene=sc_05");
  assert.equal(find(".fy-cutpick-title .fy-cuthead__meta").textContent, "The cut · 0:12 planned · not laid out");
  assert.deepEqual(all(".fy-sceneghost").map(ghost => ghost.getAttribute("title")), ["Ebb 1", "Ebb 2", "Ebb 3"]);
  assert.match(find("[data-testid=scene-notice]").textContent!, /The ebb is not on the timeline yet\./);
  assert.equal(all(".fy-cutfoot .fy-mono")[1]!.textContent, "0 of 3 shots placed");
  const layOut = all("[data-testid=scene-notice] button").find(button => button.textContent === "Lay out 3 shots")!;
  await click(layOut);
  const assemble = sent.find(message => message.kind === "timeline-assemble");
  assert.ok(assemble && assemble.kind === "timeline-assemble" && assemble.sceneId === "sc_05" && assemble.again === undefined);
});

const openExportSheet = () => click(all(".fy-cuthead button").find(button => button.textContent?.trim() === "Export film")!);

for (const action of ["Undo", "Redo"] as const) it("waits for " + action + " before offering the saved scene export (#3828)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const saved = state.world!.productions[0]!.timeline;
    assert.ok(saved?.status === "ready");
    const last = saved.timeline.tracks.find(track => track.kind === "picture")!.clips.at(-1)!;
    const trimmed = applyTimelineCommands(saved.timeline, [{ kind: "trim", clipId: last.id, edge: "end", deltaFrames: -12 }]);
    saved.timeline = action === "Undo" ? trimmed : undoTimelineHistory(trimmed);
  });
  sent = [];
  const history = find(`button[aria-label="${action}"]`);
  assert.equal(history.hasAttribute("disabled"), false);
  await click(history);
  await openExportSheet();
  const sheet = '[data-testid="export-sheet"]';
  const scene = '[aria-label="Export open scene"]';
  assert.match(find(sheet).textContent!, new RegExp("Waiting for " + action));
  assert.equal(find(scene), null);
  assert.equal(find(".fy-exsheet__foot [data-primary]"), null);
  assert.equal(sent.filter(item => item.kind === "timeline-history").length, 1);
  assert.equal(sent.some(item => item.kind === "export-cut"), false);
  const next = structuredClone(mounted!);
  const updated = next.world!.productions[0]!.timeline;
  assert.ok(updated?.status === "ready");
  updated.timeline = action === "Undo" ? undoTimelineHistory(updated.timeline) : redoTimelineHistory(updated.timeline);
  await act(async () => __setStateForTest(next));
  const endFrame = action === "Undo" ? 1608 : 1596;
  assert.ok(find(scene).textContent!.includes("Cut frames 420–" + (endFrame - 1)));
  assert.equal(sent.some(item => item.kind === "export-cut"), false);
  await click(find(scene + " button"));
  const request = sent.find(item => item.kind === "export-cut");
  assert.ok(request?.kind === "export-cut");
  assert.deepEqual(request.range, { startFrame: 420, endFrame });
  assert.equal(request.timelineRevision, updated.timeline.revision);
});

it("exports only the open scene at its saved Cut frames, with the selected size and resolution (#3828)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    state.world!.productions[0]!.meta.kind = "series";
  });
  sent = [];
  await openExportSheet();
  const scene = '[aria-label="Export open scene"]';
  assert.match(find(scene)?.textContent ?? "", /Scene 4 · The verse rises.*Cut frames 420–1607/);
  assert.ok(all(".fy-exsheet__episode button").some(item => item.textContent === "Export episode"));
  assert.ok(find(".fy-exsheet__foot [data-primary]"));
  await click(all('[aria-label="Resolution"] button').find(item => item.textContent?.includes("review"))!);
  await click(all('[aria-label="Size"] button').find(item => item.textContent === "Fits in")!);
  assert.equal(sent.length, 0);
  const action = find(scene + " button");
  assert.equal(action.textContent, "Export scene");
  assert.equal(action.hasAttribute("disabled"), false);
  await click(action);
  assert.equal(sent.length, 1);
  const message = ClientMessageSchema.parse(sent[0]);
  assert.ok(message.kind === "export-cut");
  assert.deepEqual(message.range, { startFrame: 420, endFrame: 1608 });
  assert.equal(message.episodeId, undefined);
  assert.equal(message.preset, "review-cut");
  assert.equal(message.fitsInMb, 30);
  const saved = mounted!.world!.productions[0]!.timeline;
  assert.ok(saved?.status === "ready");
  assert.equal(message.timelineRevision, saved.timeline.revision);
});

for (const own of [false, true]) {
  it("scene export checks temporary sound only inside its frames · " + (own ? "inside" : "outside"), async () => {
    await mount("/cut?scene=" + (own ? "sc_04" : "sc_03"), state => {
      const saved = state.world!.productions[0]!.timeline;
      assert.ok(saved?.status === "ready");
      saved.timeline.tracks.find(track => track.kind === "dialogue")!.temporary = true;
    });
    await openExportSheet();
    await click(all('[aria-label="Resolution"] button').find(item => item.textContent?.endsWith(" · master"))!);
    const scene = find('[aria-label="Export open scene"]');
    assert.ok(find(".fy-exsheet__foot [data-primary]").hasAttribute("disabled"));
    if (own) {
      assert.match(scene.textContent!, /Temporary track.*Dialogue.*Cut frame 480/);
      assert.equal(scene.querySelector("button"), null);
      await click(all('[aria-label="Resolution"] button').find(item => item.textContent?.includes("review"))!);
      assert.match(find('[aria-label="Export open scene"]').textContent!, /Cut frame 480.*Export scene/);
    } else {
      assert.doesNotMatch(scene.textContent!, /Temporary track/);
      await click(scene.querySelector("button")!);
      const message = sent.find(item => item.kind === "export-cut")!;
      assert.deepEqual(message.range, { startFrame: 0, endFrame: 420 });
    }
  });
}

it("scene export checks the delivered slate even when Animatic plays a drawing (#3828)", async () => {
  await mount("/cut?scene=sc_04", state => {
    rehearsalPictures(state);
    const production = state.world!.productions[0]!;
    const saved = production.timeline;
    assert.ok(saved?.status === "ready");
    production.animaticApprovals = [{ format: 1, requestId: ulid(), productionId: production.meta.id, sceneId: "sc_04",
      revision: saved.timeline.revision, sceneVersion: 1, approvedAt: new Date().toISOString(),
      digest: sha256Hex("{}"), snapshot: "{}", media: [] }];
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await openExportSheet();
  assert.equal(find('[aria-label="Export open scene"] button').textContent, "Export draft · slate at frame 420");
  assert.equal(sent.some(item => item.kind === "export-cut"), false);
});

for (const address of ["/cut", "/cut?episode=ep_two", "/cut?scene=sc_05"]) {
  it("does not offer an open scene export at " + address, async () => {
    await mount(address, season);
    await openExportSheet();
    assert.ok(find(".fy-exsheet__foot [data-primary]"));
    assert.equal(all('[aria-label="Export open scene"]').length, 0);
    assert.equal(sent.some(item => item.kind === "export-cut"), false);
  });
}

it("opens the Inspector on the scene, over the film's own settings (293c)", async () => {
  await mount("/cut?scene=sc_04");
  const panel = find("[data-testid=scene-panel]");
  assert.equal(panel.querySelector("h2")!.textContent, "The verse rises");
  const rows = Object.fromEntries([...panel.querySelectorAll(".fy-cutinspect__row")].map(row => [row.querySelector("span")!.textContent, row.querySelector("strong")!.textContent]));
  assert.match(rows.Length!, /^\d+:\d\d · from 0:18$/);
  assert.equal(rows.Shots, "4 of 4 placed");
  assert.equal(rows.In, "cut from 3 · At the harbour");
  assert.equal(rows.Out, "the film's last frame");
  assert.equal(rows.Room, "Harbour bells");
  assert.ok(rows["Set-ups"]?.endsWith("twice in a row"));
  assert.equal(panel.querySelector(".fy-scenepanel__film")!.textContent, "THE FILM");
  assert.equal(dom.document.querySelector(".fy-cutinspect h2")!.textContent, "The verse rises", "the film's own heading gives way to the scene's");
  const again = all("[data-testid=scene-panel] button").find(button => button.textContent === "Lay out again")!;
  await click(again);
  const assemble = sent.find(message => message.kind === "timeline-assemble");
  assert.ok(assemble && assemble.kind === "timeline-assemble" && assemble.sceneId === "sc_04" && assemble.again === true);
  await click(all("[data-testid=scene-panel] button").find(button => button.textContent === "Open scene page")!);
  assert.ok(all(".fy-sw__actions button").some(button => button.textContent === "Open in Cut"), "the scene's own page");
});

it("shows both lines in screenplay order before applying a shared shot layout (#3822)", async () => {
  await mount("/cut?scene=sc_05", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const page = production.scenes.find(item => item.id === "sc_05")!;
    if (!("shots" in page)) assert.fail("Expected shot fixture");
    const shot = page.shots[0]!;
    page.script = { blocks: [
      { id: "blk_ask", kind: "dialogue", speaker: "maren-kest", text: "Is it here?" },
      { id: "blk_answer", kind: "dialogue", speaker: "bray-half-hitch", text: "Yes." },
    ] };
    shot.covers = page.script.blocks.map(block => ({ blockId: block.id, textDigest: "sha256:" + sha256Hex(block.text) }));
    production.performances = [];
    production.performanceReview = { selections: {}, reviews: [], reviewHash: null, selectionHash: null };
    for (const block of [...page.script.blocks].reverse()) {
      const id = "pf_" + ulid();
      const target = { productionId: production.meta.id, sceneId: page.id, sceneVersion: 1, shotId: shot.id, blockId: block.id,
        speakerSheetId: block.speaker!, authoredTextHash: "sha256:" + sha256Hex(block.text) };
      production.performances.push({ id, target, kind: "scratch", provenance: { outputHash: target.authoredTextHash,
        outputTechnical: { durationSec: 2.25 } } } as never);
      production.performanceReview.reviews.push({ performanceId: id, decision: "accept" } as never);
      production.performanceReview.selections[performanceLineKey(target)] =
        { performanceId: id, target, selectedBy: "user", selectedAt: "2026-12-21T00:00:00Z" };
    }
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(all("[data-testid=scene-notice] button").find(item => item.textContent === "Review layout with reads")!);
  const dialog = find('[role="dialog"]').textContent!;
  assert.match(dialog, /screenplay order/);
  assert.match(dialog, /Is it here\? · frames 1608–1661.*Yes\. · frames 1662–1715/);
  assert.match(dialog, /hold 12 extra frames for dialogue/);
  await click(all('[role="dialog"] button').find(item => item.textContent === "Cancel")!);
  assert.deepEqual(sent, []);
});

for (const size of [1360, 860, 390]) it(`offers a measured layout for a new scene at ${size}px (#3822)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_05", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const page = production.scenes.find(item => item.id === "sc_05")!;
    if (!("shots" in page)) assert.fail("Expected shot fixture");
    const shot = page.shots[0]!;
    delete shot.covers;
    shot.audio = { kind: "dialogue", speaker: "maren-kest", line: "Listen." };
    const id = "pf_01J8E0000000000000000000T1";
    const target = { productionId: production.meta.id, sceneId: page.id, sceneVersion: 1, shotId: shot.id,
      speakerSheetId: "maren-kest", authoredTextHash: "sha256:" + sha256Hex("Listen.") };
    production.performances = [{ id, target, kind: "scratch", provenance: { outputHash: "sha256:" + "e".repeat(64),
      outputTechnical: { durationSec: 4.5 } } }] as never;
    production.performanceReview = { reviews: [{ performanceId: id, decision: "accept" }],
      selections: { "sc_05/sh_90/legacy": { performanceId: id, target } } } as never;
  });
  const phone = size === 390;
  const offer = () => all(size < 1100 ? "#cut-inspector-panel button" : "[data-testid=scene-notice] button")
    .find(item => item.textContent?.includes("Review layout with reads"));
  assert.equal(offer(), undefined);
  sent = [];
  await click(all(phone ? ".fy-cut-back .ui-btn" : ".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  if (phone) {
    assert.equal(find("[data-testid=scene-notice]"), null, "no scene trim scope on phones");
    await click(all(".fy-cut-tools button").find(item => item.textContent === "Details")!);
  }
  if (size < 1100) assert.match(offer()?.textContent ?? "", /5 · The ebb/);
  await click(offer()!);
  assert.deepEqual([...sent], []);
  assert.match(find('[role="dialog"]').textContent!, /5 · The ebb/);
  assert.match(find('[role="dialog"]').textContent!, /Maren Kest · Listen\. · frames 1608–1715/);
  assert.match(find('[role="dialog"]').textContent!, /hold 12 extra frames for dialogue/);
  await click(all('[role="dialog"] button').find(item => item.textContent === "Apply layout")!);
  assert.equal(sent.length, 1);
  const message = sent[0]!;
  assert.ok(message.kind === "timeline-assemble" && !message.again && message.sceneId === "sc_05" && message.assemblyDigest);
});

it("keeps the last scene available for review after phone playback reaches the end (#3823)", async t => {
  width = dom.window.innerWidth = 390;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut", state => {
    const saved = state.world!.productions[0]!.timeline;
    assert.ok(saved?.status === "ready");
    const picture = saved.timeline.tracks.find(track => track.kind === "picture")!;
    saved.timeline.tracks = [picture];
    picture.clips = [picture.clips[0]!, picture.clips[2]!].map((clip, i) => ({ ...clip, startFrame: i * 2, durationFrames: 1 }));
  });
  sent = [];
  await click(all(".fy-cut-back .ui-btn").find(item => item.textContent === "Animatic")!);
  const details = () => all(".fy-cut-tools button").find(item => item.textContent === "Details");
  assert.ok(details());
  await click(find('[aria-label="Next frame"]'));
  assert.equal(details(), undefined, "an interior gap has no scene to review");
  await click(find('[aria-label="Next frame"]'));
  assert.ok(details());
  await click(find('[aria-label="Next frame"]'));
  assert.ok(details(), "the film has stopped but its final drawing can still be reviewed");
  await click(details()!);
  assert.match(find("dialog[open]").textContent!, /Scene 4 · The verse rises/);
  assert.ok(all("dialog[open] .fy-taketiming button").some(item => item.textContent === "Take Score timing"));
  assert.deepEqual(sent, []);
});

it("shows the exact scene replacement before losing hand edits in Animatic (#3822)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const saved = production.timeline;
    if (saved?.status !== "ready") assert.fail("Expected a saved Cut");
    saved.timeline = applyTimelineCommands(saved.timeline, [
      { kind: "set-clip-gain", clipId: "cl_maren", gainDb: -6 },
      { kind: "set-track", trackId: "tr_dialogue", temporary: true },
    ]);
  });
  const again = () => all("[data-testid=scene-panel] button").find(item => item.textContent === "Lay out again")!;
  const button = (label: string) => all('[role="dialog"] button').find(item => item.textContent === label)!;
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  const before = structuredClone(mounted!.world!.productions[0]!.timeline);
  sent = [];
  await click(again());
  assert.deepEqual([...sent], []);
  const review = find('[role="dialog"]');
  assert.match(review.textContent!, /Review scene layout/);
  assert.match(review.textContent!, /Dialogue · temporary.*Maren.*480–539/);
  assert.match(review.textContent!, /Maren.*-6 dB/);
  assert.match(review.textContent!, /Shot 12/);
  await click(button("Cancel"));
  assert.deepEqual([...sent], []);
  assert.deepEqual(mounted!.world!.productions[0]!.timeline, before);
  await click(again());
  const changed = structuredClone(mounted!);
  const scene = changed.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in scene)) throw new Error("Expected shot fixture");
  scene.shots[0]!.title = "A different shot title";
  await act(async () => { __setStateForTest(changed); });
  assert.match(find('[role="dialog"]').textContent!, /changed/i);
  assert.equal(button("Apply layout"), undefined);
  await click(button("Cancel"));
  await click(again());
  await click(button("Apply layout"));
  assert.equal(sent.length, 1);
  const message = sent[0]!;
  assert.ok(message.kind === "timeline-assemble" && message.sceneId === "sc_04" && message.again === true);
  assert.match(String(message.assemblyDigest), /^sha256:[a-f0-9]{64}$/);
});

it("says where a scene not laid out goes, and has nothing to lay out again (293e)", async () => {
  await mount("/cut?scene=sc_05");
  const panel = find("[data-testid=scene-panel]");
  const rows = Object.fromEntries([...panel.querySelectorAll(".fy-cutinspect__row")].map(row => [row.querySelector("span")!.textContent, row.querySelector("strong")!.textContent]));
  assert.equal(rows.Length, "0:12 planned");
  assert.equal(rows.Shots, "0 of 3 placed");
  assert.equal(rows.Goes, "after 4");
  assert.equal(rows.In, undefined);
  assert.equal(all("[data-testid=scene-panel] button").some(button => button.textContent === "Lay out again"), false);
});

/** A series of two: the harbour is episode one; the verse and the ebb, not laid out, are episode two. */
const season = (state: ClientState) => {
  const production = state.world!.productions[0]!;
  production.episodes = [{ id: "ep_one", version: 1, order: 1, title: "The harbour", scenes: ["sc_03"] },
    { id: "ep_two", version: 1, order: 2, title: "The verse", scenes: ["sc_04", "sc_05"] }] as typeof production.episodes;
};

it("previews the actual episode neighbours before Lay out ripples the film (#3837)", async () => {
  await mount("/cut?scene=sc_05", state => {
    season(state);
    state.world!.productions[0]!.episodes[1]!.scenes = ["sc_05", "sc_04"];
  });
  const panel = find("[data-testid=scene-panel]");
  const goes = [...panel.querySelectorAll(".fy-cutinspect__row")].find(row => row.querySelector("span")?.textContent === "Goes");
  assert.equal(goes?.querySelector("strong")?.textContent, "between 3 and 4");
});

it("lists each episode above its scenes in the picker (295)", async () => {
  await mount("/cut", season);
  await click(find(".fy-cutpick"));
  const rows = all(".fy-cutpick__menu [role=menuitem]");
  assert.deepEqual(rows.map(row => row.querySelector(".fy-cutpick__name")!.textContent),
    ["Whole film", "Episode 1The harbour", "3At the harbour", "Episode 2The verse", "4The verse rises", "5The ebb"]);
  assert.deepEqual(rows.map(row => row.classList.contains("fy-cutpick__row--within")), [false, false, true, false, true, true], "its scenes are set in under it");
  assert.match(rows[3]!.querySelector(".fy-cutpick__meta")!.textContent!, /^\d+:\d\d · 2 scenes$/);
  await click(rows[3]!);
  assert.equal(find(".fy-cutpick h1").textContent, "Episode 2");
});

async function sceneWithFootage() {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
    delete page.script;
    for (const shot of page.shots) delete shot.audio;
    for (const track of production.timeline.timeline.tracks) if (track.kind !== "picture") track.muted = true;
    for (const take of production.takes) {
      const record = production.takeMediaInfo[take.id];
      if (!record) continue;
      record.mediaInfo.hasVideo = true;
      record.sourceHash = "sha256:" + "c".repeat(64);
      take.mediaHash = record.sourceHash;
    }
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const panel = '[aria-label="Scene footage"]';
  assert.equal(find(panel), null);
  const next = structuredClone(mounted!);
  const production = next.world!.productions[0]!;
  const capture = captureAnimaticRange(production, next.world!.artifacts, "sc_04");
  if (!capture.ok) throw new Error(capture.reason);
  const decision = animaticDecision(production, capture.range);
  if (!decision.ok) throw new Error(decision.reason);
  const digest = await animaticDigest(decision.snapshot);
  production.animaticApprovals = [{ format: 1, requestId: ulid(), sceneId: "sc_04", productionId: production.meta.id,
    sceneVersion: capture.range.sceneVersion, revision: capture.range.plan.revision!, approvedAt: new Date().toISOString(),
    digest, snapshot: decision.snapshot, media: [] }];
  sent = [];
  await act(async () => { __setStateForTest(next); });
  return next;
}

it("seeks to the first held frame on the film clock without changing a saved approval (#3828)", async () => {
  const next = await sceneWithFootage();
  const panel = '[aria-label="Scene footage"]';
  assert.match(find(panel).textContent!, /420–1607.*Final review still needed/);
  const updated = structuredClone(next);
  updated.world!.productions[0]!.takeMediaInfo["cut-take-13"]!.mediaInfo.durationSec -= 1 / 24;
  await act(async () => { __setStateForTest(updated); });
  assert.match(find(panel).textContent!, /Shot 13.*runs short.*Go to Cut frame 659/);
  assert.match(find(panel + " a").getAttribute("href")!, /sc_04\/shots\/sh_13$/);
  await click(find(panel + " button"));
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:27:11");
  const missing = structuredClone(updated);
  delete missing.world!.productions[0]!.takeMediaInfo["cut-take-13"];
  await act(async () => { __setStateForTest(missing); });
  assert.match(find(panel).textContent!, /Measure media/);
  assert.deepEqual(sent, []);
});

it("requires playback of the working scene and a separate human confirmation before saving final review (#3828)", async t => {
  const next = await sceneWithFootage();
  const footage = () => all('[aria-label="Shots in this take"] label');
  assert.ok(footage().length > 0);
  for (const row of footage()) assert.match(row.textContent!, /Awaiting final review/);
  assert.ok(!find('[aria-label="Suggested takes"]'));
  assert.doesNotMatch(find(".fy-taketiming").textContent!, /Build Take Score|HappyWan would request|Every shot uses a final still/);
  const button = (label: string) => all('[role="dialog"] button, [aria-label="Scene footage"] button')
    .find(item => item.textContent === label)!;
  const callbacks = new Map<number, FrameRequestCallback>();
  let token = 0, now = Date.now();
  const oldRequest = globalThis.requestAnimationFrame, oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = callback => { callbacks.set(++token, callback); return token; };
  globalThis.cancelAnimationFrame = id => { callbacks.delete(id); };
  t.mock.method(Date, "now", () => now);
  t.after(() => {
    globalThis.requestAnimationFrame = oldRequest;
    globalThis.cancelAnimationFrame = oldCancel;
  });
  const play = async (decode: boolean) => {
    await click(button("Watch final scene"));
    const video = find('[role="dialog"] video') as HTMLVideoElement;
    assert.match(video.src, /cut-shot12.mp4/);
    assert.ok(button("Confirm final review").hasAttribute("disabled"));
    Object.defineProperty(video, "readyState", { value: decode ? 3 : 0 });
    Object.defineProperty(video, "paused", { value: false });
    await click(button("Play scene"));
    await act(async () => {
      for (let ms = 0; ms <= 49600; ms += 100) {
        const tick = [...callbacks.values()];
        callbacks.clear();
        now += 100;
        const start = ms < 4000 ? 0 : ms < 10000 ? 4000 : ms < 15000 ? 10000 : 15000;
        video.currentTime = (ms - start) / 1000;
        for (const frame of tick) frame(now);
      }
    });
  };
  await play(false);
  assert.match(find('[role="dialog"] [role="status"]').textContent!, /Shot 12.*Cut frames 420–515.*didn’t play through/);
  assert.ok(button("Confirm final review").hasAttribute("disabled"));
  await click(button("Go to Cut frame 420"));
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:17:12");

  // The pictures decode, but this test browser has no audio context.
  const withSound = structuredClone(next);
  const cut = withSound.world!.productions[0]!;
  if (cut.timeline?.status !== "ready") assert.fail("Expected a saved Cut");
  const track = cut.timeline.timeline.tracks.find(item => item.id === "tr_ambience")!;
  track.muted = false;
  const cue = track.clips[0]!;
  const artifactId = "ar_" + ulid();
  cue.source = { kind: "artifact", artifactId, label: "Latch" };
  cue.startFrame = 564;
  cue.durationFrames = 1;
  cut.timeline.timeline.revision++;
  withSound.world!.artifacts.push({ ...withSound.world!.artifacts[0]!, id: artifactId, file: "latch.wav", kind: "audio",
    hash: "sha256:" + sha256Hex("latch"), production: cut.meta.id, mediaInfo: { durationSec: 1, hasAudio: true, audioSampleRateHz: 48000 } });
  const capture = captureAnimaticRange(cut, withSound.world!.artifacts, "sc_04");
  if (!capture.ok) assert.fail(capture.reason);
  const decision = animaticDecision(cut, capture.range);
  if (!decision.ok) assert.fail(decision.reason);
  cut.animaticApprovals = [{ ...cut.animaticApprovals![0]!, requestId: ulid(),
    digest: await animaticDigest(decision.snapshot), snapshot: decision.snapshot }];
  await act(async () => { __setStateForTest(withSound); });
  assert.ok(button("Watch final scene"), find('[aria-label="Scene footage"]')?.textContent ?? "No footage panel");
  await play(true);
  assert.match(find('[role="dialog"] [role="status"]').textContent!, /Sound · Latch.*Cut frame 564.*didn’t play through/);
  assert.ok(button("Confirm final review").hasAttribute("disabled"));
  await click(button("Go to Cut frame 564"));
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:23:12");
  assert.deepEqual(sent, []);
  await act(async () => { __setStateForTest(next); });
  await play(true);
  assert.equal(button("Confirm final review").hasAttribute("disabled"), false);
  assert.deepEqual(sent, []);
  await click(button("Confirm final review"));
  assert.equal(sent.length, 1);
  const command = ClientMessageSchema.parse(sent[0]);
  assert.ok(command.kind === "review-final-scene" && command.sceneId === "sc_04" && command.previousId === null);
  const saved = structuredClone(next);
  const production = saved.world!.productions[0]!;
  production.finalSceneReviews = [{ format: 1, productionId: production.meta.id, sceneId: command.sceneId, by: "user",
    requestId: command.requestId, ts: new Date().toISOString(), digest: command.expectedDigest, startFrame: 420, endFrame: 1608,
    approvalId: production.animaticApprovals![0]!.requestId }];
  await act(async () => { __setStateForTest(saved); });
  assert.match(find('[aria-label="Scene footage"]').textContent!, /Final review saved/);
  assert.equal(button("Watch final scene"), undefined);
  assert.ok(footage().length > 0);
  for (const row of footage()) assert.doesNotMatch(row.textContent!, /Awaiting final review/);
  const changed = structuredClone(saved);
  changed.world!.productions[0]!.takeMediaInfo["cut-take-13"]!.mediaInfo.durationSec -= 1 / 24;
  await act(async () => { __setStateForTest(changed); });
  assert.match(footage()[0]!.textContent!, /Awaiting final review/, "the old viewing cannot qualify a changed scene");
  await act(async () => { __setStateForTest(saved); });
  assert.doesNotMatch(footage()[0]!.textContent!, /Awaiting final review/);
  await openExportSheet();
  assert.equal(find('[aria-label="Export open scene"] button').textContent, "Export scene");
  assert.equal(find(".fy-exsheet__foot [data-primary]").textContent, "Export film");
});

it("keeps a fully placed but unreviewed scene available as a draft in just its own scopes (#3828)", async () => {
  await sceneWithFootage();
  await openExportSheet();
  assert.equal(find('[aria-label="Export open scene"] button').textContent, "Export draft · review scene at frame 420");
  assert.match(find(".fy-exsheet").textContent!, /Draft only.*Cut frame 420 needs final review/);
  assert.equal(find(".fy-exsheet__foot [data-primary]").textContent, "Export draft");
  assert.deepEqual(sent, []);
});

it("offers a shared shot for a declared turn and leaves approval available (#3818)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    for (const shot of page.shots) delete shot.audio;
    page.script = { blocks: [
      { id: "blk_first", kind: "action", text: "A knock." },
      { id: "blk_next", kind: "action", text: "Her face falls." },
    ] };
    page.score = { beats: [{ id: "bt_next", from: "blk_next", turn: "She knows" }] };
    page.shots[1]!.covers = page.script.blocks.map(block => ({ blockId: block.id, textDigest: `sha256:${sha256Hex(block.text)}` }));
    for (const track of production.timeline.timeline.tracks) if (track.kind !== "picture") track.muted = true;
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const note = all(".fy-taketiming p").find(item => item.textContent?.includes("She knows"))!;
  assert.match(note.textContent!, /Beat 2.*shot of its own/);
  assert.match(note.querySelector("a")!.getAttribute("href")!, /sc_04\?view=score&beat=2$/);
  await click(note.querySelector("button")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:12");
  assert.equal(all(".fy-taketiming button").find(item => item.textContent === "Approve animatic")?.hasAttribute("disabled"), false);
  assert.deepEqual(sent, []);
});

it("shows a continuity change on the film clock with a seek and a link to the opening shot (#3823)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    delete page.script;
    for (const shot of page.shots) delete shot.audio;
    page.shots[0]!.whereabouts = { ends: "@letter in the box" };
    page.shots[1]!.whereabouts = { opens: "@letter in her hand" };
    for (const track of production.timeline.timeline.tracks) if (track.kind !== "picture") track.muted = true;
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const note = find('[aria-label="Continuity across cuts"] li');
  assert.match(note.textContent!, /515–516.*@letter · in the box → in her hand/);
  assert.match(note.querySelector("a")!.getAttribute("href")!, /sc_04\/shots\/sh_13$/);
  await click(note.querySelector("button")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:12");
  assert.equal(all(".fy-taketiming button").find(item => item.textContent === "Approve animatic")?.hasAttribute("disabled"), false);
  assert.deepEqual(sent, []);
});

async function mountQuietScene(prepare?: (state: ClientState) => void) {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    page.inherits = { timeOfDay: "Night" };
    for (const shot of page.shots) shot.framing = { size: "Close-up" };
    delete page.script;
    for (const shot of page.shots) delete shot.audio;
    for (const track of production.timeline.timeline.tracks) if (track.kind !== "picture") track.muted = true;
    prepare?.(state);
  });
  const world = mounted!.world!, production = world.productions[0]!;
  const capture = captureAnimaticRange(production, world.artifacts, "sc_04");
  if (!capture.ok) throw new Error(capture.reason);
  const decision = animaticDecision(production, capture.range);
  if (!decision.ok) throw new Error(decision.reason);
  const digest = await animaticDigest(decision.snapshot);
  return { production, capture, decision, digest };
}

it("approves only a watched scene revision and inspects an approved group without queuing generation (#3823, #3826)", async t => {
  const { production, capture, decision, digest } = await mountQuietScene(state => {
    const board = rehearsalDrawing(state);
    state.world!.productions[0]!.selections.sh_13 = { trimInSec: 0, startFrameArtifactId: board.id };
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const button = (text: string) => all(".fy-taketiming button").find(item => item.textContent === text)!;
  assert.equal(button("Build Take Score"), undefined);
  assert.match(find(".fy-taketiming__review").textContent!, /wider view to establish the time of day/);
  assert.ok(find(".fy-taketiming__review a").getAttribute("href")?.endsWith("shot=" + capture.range.slots[0]!.shotId));
  const beforeOpening = sent.length;
  await click(button("Go to opening"));
  assert.equal(sent.length, beforeOpening, "a suggestion only navigates");
  sent = [];
  assert.equal(button("Approve animatic").hasAttribute("disabled"), false);
  await act(async () => {
    await props(button("Approve animatic")).onClick!({});
  });
  assert.equal(sent.length, 1);
  const message = ClientMessageSchema.parse(sent[0]);
  assert.ok(message.kind === "approve-animatic" && message.expectedDigest === digest && message.previousId === null);
  const next = structuredClone(mounted!);
  const requestId = ulid();
  next.world!.productions[0]!.animaticApprovals = [{ format: 1, requestId, sceneId: "sc_04", productionId: production.meta.id,
    sceneVersion: capture.range.sceneVersion, revision: capture.range.plan.revision!, approvedAt: new Date().toISOString(),
    digest, snapshot: decision.snapshot, media: capture.range.slots.map(slot => ({
      path: slot.path, hash: digest, file: digest.slice(7) + (slot.still ? ".png" : ".mp4"),
    })) }];
  await act(async () => { __setStateForTest(next); });
  assert.match(find(".fy-taketiming").textContent!, /Approved animatic/);
  const suggestions = find('[aria-label="Suggested takes"]');
  assert.match(suggestions.textContent!, /Shots 12, 13 · 10 s/);
  assert.doesNotMatch(suggestions.textContent!, /14|15/);
  await act(async () => { all('[aria-label="Shots in this take"] input')[2]!.click(); });
  assert.match(suggestions.textContent!, /Custom selection/);
  assert.ok(!button("Build Take Score"));
  assert.match(find(".fy-taketiming").textContent!, /Shot 14.*timing only/i);
  await click(button("Shot 14"));
  await act(async () => {
    (props(suggestions) as { onChange(e: unknown): void }).onChange({ target: { value: "0" } });
  });
  assert.doesNotMatch(suggestions.textContent!, /Custom selection/);
  const compare = (value: string) => act(async () => {
    (props(find('[aria-label="Compare approved animatic"]')) as { onChange(event: unknown): void }).onChange({ target: { value } });
  });
  await compare(requestId);
  await click(button("Match Cut frame"));
  assert.equal(find(".fy-taketiming__baseline").nextElementSibling!.textContent, "Approved frame 240");
  const oldRequest = globalThis.requestAnimationFrame, oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    globalThis.requestAnimationFrame = oldRequest;
    globalThis.cancelAnimationFrame = oldCancel;
  });
  const cut = () => find('[aria-label="Playback"] button[aria-label="Play"], [aria-label="Playback"] button[aria-label="Pause"], .fy-cut-clock__play');
  await click(cut());
  assert.equal(cut().getAttribute("aria-label"), "Pause");
  await click(button("Play approval"));
  assert.equal(cut().getAttribute("aria-label"), "Play", "the current mix must stop before the approved mix starts");
  const baseline = find(".fy-taketiming__baseline video") as HTMLVideoElement;
  assert.match(baseline.src, /animatics/);
  assert.ok(baseline.muted);
  baseline.dispatchEvent(new dom.window.Event("error"));
  assert.match(find(".fy-taketiming__baseline [role=status]").textContent!, /Picture unavailable/);
  assert.match(baseline.src, /animatics/, "a failed approval cannot fall back to today's source");
  let plays = 0, pauses = 0;
  Object.defineProperty(baseline, "readyState", { value: 2 });
  baseline.play = async () => { plays++; };
  baseline.pause = () => { pauses++; };
  baseline.dispatchEvent(new dom.window.Event("loadeddata"));
  assert.equal(find(".fy-taketiming__baseline [role=status]"), null);
  assert.equal(plays, 1, "retained video plays natively while the approved mix runs");
  await click(cut());
  assert.ok(button("Play approval"), "playing today's Cut pauses the retained picture and sound");
  assert.ok(pauses > 0);
  await click(cut());
  assert.ok(button("Play approval"), "stopping the Cut does not restart the comparison");
  await click(button("Play approval"));
  await click(button("Pause approval"));
  await click(button("Match Cut frame"));
  assert.equal(cut().getAttribute("aria-label"), "Play");
  await compare("");
  await click(button("Build Take Score"));
  assert.deepEqual(sent.map(item => item.kind), ["approve-animatic", "inspect-take-score"]);
  const command = ClientMessageSchema.parse(sent[1]);
  assert.ok(command.kind === "inspect-take-score" && command.approvalId === requestId && command.clipIds.length === 2);
  const base = { at: new Date().toISOString(), worldId: command.worldId, productionId: command.productionId };
  const propState = { propId: "prop_" + ulid(), stateId: "pst_" + ulid(), referenceId: "lamp-open",
    resolutionSource: "shot", overrideSource: null };
  const request = TakeRequestSchema.parse({ productionId: command.productionId, sceneId: command.sceneId, approvalId: requestId,
    approvalDigest: digest, provider: "Topview", endpoint: "/v1/common_task/omni_reference/task/submit", model: "HappyWan",
    omniReferenceTaskType: "auto", generatingCount: 1, resolution: 720, aspectRatio: "16:9", frameRate: 24,
    durationFrames: 96, ...happyWanEstimate(96, 24, 720), pieces: command.clipIds.map((clipId, i) => ({
      clipId, shotId: "sh_12", startFrame: 0, endFrame: 48, takeStart: i * 48, takeEnd: (i + 1) * 48, sceneStart: i * 48 })),
    promptOverrides: [{ clipId: command.clipIds[0], staleSheets: [{ sheetId: "mira", from: 1, to: 2 }] }],
    prompt: "Approved", sound: "mute-return-keep-master", inputImages: [
      { name: "Image1", digest: "sha256:" + sha256Hex("drawing"), guidePortraits: [
        { sheetId: "reader", subject: "Reader" }, { sheetId: "reader", subject: "Reader", role: "wardrobe" },
      ], bindings: [
        { role: "composition", shotId: "sh_12", path: "drawing.png", subject: "shot 12" },
        { role: "face", shotId: "sh_13", path: "face.png", subject: "Mira" },
        { role: "body", shotId: "sh_12", path: "build.png", subject: "Mira", lookId: "standing" },
        { role: "wardrobe", shotId: "sh_12", path: "coat.png", subject: "Mira", lookId: "coat" },
        { role: "prop", shotId: "sh_12", path: "lamp.png", subject: "Lamp · Open", propState },
      ] },
    ], inputAudios: [
      { name: "Audio1", digest: "sha256:" + sha256Hex("recording"), bindings: [{ role: "guide", shotId: "sh_11", playsIn: ["sh_12"], path: "guide.wav", subject: "Reader" }], durationSec: 2,
        boundarySilence: { leadingSec: 0, trailingSec: 1.25 } },
    ] });
  t.mock.method(globalThis, "fetch", async (url: string) => new Response(url.endsWith("guide.wav") ? "recording" : "drawing"));
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: command.requestId, result: { ok: true, request, digest } }));
  const rightsBox = () => find('input[name="referenceRights"]').hasAttribute("disabled");
  await previewLoaded(dom.document, "img");
  assert.ok(rightsBox());
  await previewLoaded(dom.document, "audio");
  const picture = find('[aria-label="Take Score request"] img').closest("figure")!;
  assert.match(picture.textContent!, /body · Mira · Body reference · Shot 12.*wardrobe · Mira · Costume · Shot 12/);
  const prop = picture.querySelector("details")!;
  assert.match(prop.querySelector("summary")!.textContent!, /Lamp · Open.*Shot 12.*Prop IDs/);
  assert.ok(prop.textContent!.includes(propState.stateId) && prop.textContent!.includes("lamp-open"));
  assert.match(find('[aria-label="Take Score request"]').textContent!, /Manual video prompt.*mira changed from v1 to v2.*before pricing/);
  const legacy = structuredClone(request);
  delete legacy.promptOverrides;
  assert.deepEqual(takeRequestChanges(legacy, request), ["Manual prompts or their cited sheets changed"]);
  assert.equal(find('[aria-label="Take Score request"] a').getAttribute("href"),
    `/w/${command.worldId}/p/${production.meta.id}/scenes/sc_04/shots/sh_12`);
  await click(button("Go to shot 12"));
  assert.equal(sent.length, 2, "building a score never contacts Topview");
  const change = (selector: string, target: object) => act(async () => {
    (props(find('[aria-label="Topview approval"] ' + selector)) as { onChange(e: unknown): void }).onChange({ target });
  });
  const override = (checked: boolean) => change('input[name="castComposition"]', { checked });
  const confirm = () => change('input[name="referenceRights"]', { checked: true });
  assert.match(find('[aria-label="Take Score request"] audio').closest("figure")!.textContent!, /1.25 s of silence at the end/);
  assert.match(find('[aria-label="Take Score request"] audio').closest("figure")!.textContent!,
    /Recorded for (Shot 11|another shot) · Plays over Shot 12 · Take picture frames 0–47, 48–95/);
  assert.match(find('input[name="referenceRights"]').closest("label")!.textContent!, /keep the silence in Audio1/);
  assert.match(find('[aria-label="Topview approval"]').textContent!, /Image1 · shot 12.*Mira · face/);
  assert.match(find('[aria-label="Topview approval"]').textContent!, /Reader · speaker’s main photo/);
  assert.match(find('[aria-label="Topview approval"]').textContent!, /Reader · speaker’s wardrobe/);
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  await change("select", { value: "self" });
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  await override(true);
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  await confirm();
  assert.equal(sent.length, 2, "rights review alone has no external effects");
  assert.equal(button("Rebuild with spoken dialogue"), undefined, "no full timed readings");
  await click(button("Check live price and balance"));
  const lost = ClientMessageSchema.parse(sent.at(-1));
  assert.equal(lost.kind, "quote-topview");
  assert.ok(button("Refresh Take Score").hasAttribute("disabled"));
  await act(async () => __connectionStatusForTest("closed"));
  await act(async () => __connectionStatusForTest("open"));
  await act(async () => emitEvent({ ...base, type: "topview.result", requestId: lost.requestId,
    result: { kind: "quote", quote: { id: ulid(), account: digest, digest, listMicros: 1000000, payableMicros: 1000000,
      balanceMicros: 9000000, expiresAt: new Date(Date.now() + 120000).toISOString() } } }));
  assert.equal(button("Refresh price and balance"), undefined, "a late quote cannot restore a lost check");
  assert.ok(!button("Check live price and balance").hasAttribute("disabled"));
  assert.equal(sent.filter(item => item.kind === "quote-topview").length, 1, "no automatic price check");
  for (const balanceMicros of [2000000, 5000000]) {
    await click(button("Check live price and balance"));
    const check = ClientMessageSchema.parse(sent.at(-1));
    assert.ok(check.kind === "quote-topview" && check.digest === digest);
    assert.equal(check.guideBasis, balanceMicros === 2000000 ? "self" : "licensed");
    assert.equal(check.reviewedRightsAndLikenesses, true);
    assert.equal(check.acceptsGuideSilence, true);
    assert.equal(check.allowCastAsComposition, true);
    await act(async () => emitEvent({ ...base, type: "topview.result", requestId: check.requestId,
      result: { kind: "quote", quote: { id: ulid(), account: digest, digest, listMicros: 1600000, payableMicros: 1600000,
        balanceMicros, expiresAt: new Date(Date.now() + 120000).toISOString() } } }));
    if (balanceMicros === 2000000) {
      assert.match(find(".fy-taketiming").textContent!, /full balance/);
      await override(false);
      assert.equal(button("Refresh price and balance"), undefined);
      await override(true);
      assert.ok(button("Check live price and balance").hasAttribute("disabled"));
      await confirm();
      await change("select", { value: "licensed" });
      assert.ok(button("Check live price and balance").hasAttribute("disabled"));
      assert.equal(button("Refresh price and balance"), undefined);
      await confirm();
    }
  }
  assert.match(find(".fy-taketiming").textContent!, /Topview estimate · 1.60 credits · Published API rate · 2.00 credits/);
  assert.match(find(".fy-taketiming").textContent!, /The prices differ/);
  const generate = button("Approve and generate · 2.00 credits");
  assert.ok(generate.hasAttribute("disabled"));
  await change('input[type="text"]', { value: "0.05" });
  assert.ok(generate.hasAttribute("disabled"));
  await change('[aria-label="Accept a variable final charge"]', { checked: true });
  assert.ok(!generate.hasAttribute("disabled"));
  await change('[name="useCheckedReturn"]', { checked: true });
  assert.ok(generate.hasAttribute("disabled"), "a changed editing choice needs the final price consent again");
  await click(button("Refresh price and balance"));
  const refreshed = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(refreshed.kind === "quote-topview");
  assert.ok(generate.hasAttribute("disabled"));
  const account = "sha256:" + "b".repeat(64), quoteId = ulid();
  await act(async () => emitEvent({ ...base, type: "topview.result", requestId: refreshed.requestId,
    result: { kind: "quote", quote: { id: quoteId, account, digest, listMicros: 1700000, payableMicros: 1700000,
      balanceMicros: 4000000, expiresAt: new Date(Date.now() + 120000).toISOString() } } }));
  const review = find('[aria-label="Topview approval"]').textContent!;
  assert.match(review, /Topview account changed/);
  assert.ok(!review.includes(account));
  assert.match(review, /Topview estimate · 1.60 credits → 1.70 credits/);
  assert.match(review, /API balance · 5.00 credits → 4.00 credits/);
  assert.ok(generate.hasAttribute("disabled"), "an unchanged budget never carries the previous acceptance");
  assert.equal((find('[name="useCheckedReturn"]') as HTMLInputElement).checked, false);
  await change('[name="useCheckedReturn"]', { checked: true });
  assert.match(find('[aria-label="Topview approval"]').textContent!, /matching visual review/);
  await change('[aria-label="Accept a variable final charge"]', { checked: true });
  await click(generate);
  const approval = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(approval.kind === "approve-topview-take" && approval.quoteId === quoteId && approval.microUsdPerCredit === 50000 && approval.payableMicros === 1700000 && approval.budgetMicros === 2000000);
  assert.equal(approval.guideBasis, "licensed");
  assert.equal(approval.useCheckedReturn, true);
  assert.equal(approval.acceptsGuideSilence, true);
  assert.equal(approval.allowCastAsComposition, true);
  assert.equal(sent.filter(item => item.kind === "approve-topview-take").length, 1);
  assert.ok(generate.hasAttribute("disabled"));
  assert.ok(button("Refresh Take Score").hasAttribute("disabled"));
  await act(async () => __connectionStatusForTest("closed"));
  await act(async () => __connectionStatusForTest("open"));
  assert.match(find(".fy-taketiming").textContent!, /Could not confirm.*Activity/);
  assert.equal(button("Approve and generate · 2.00 credits"), undefined);
  assert.equal(button("Check live price and balance"), undefined);
  const job = { id: "jb_" + ulid(), provider: "topview", idempotencyKey: quoteId, worldId: command.worldId,
    productionId: production.meta.id, model: "topview-happywan", status: "queued" } as ClientState["app"]["jobs"][number];
  const refreshedState = structuredClone(next);
  refreshedState.app.jobs.push({ ...job, productionId: "other" }, { ...job, idempotencyKey: ulid() });
  await act(async () => __setStateForTest(refreshedState));
  assert.ok(!find(".fy-taketiming").textContent!.includes(job.id));
  await act(async () => __setStateForTest({ ...next, app: { ...next.app, jobs: [job] } }));
  assert.ok(find(".fy-taketiming").textContent!.includes(job.id));
  const wait = { phase: "submission", reason: "space", observedAt: new Date().toISOString(),
    detail: { code: "space", roles: ["generated-media"], deficitBytes: 1024 ** 3 } } satisfies NonNullable<typeof job.storageWait>;
  const report = (jobs: typeof job[]) => act(async () => __setStateForTest({ ...next, app: { ...next.app, jobs } }));
  const status = () => find(".fy-taketiming").textContent!;
  await report([{ ...job, id: "jb_" + ulid(), storageWait: wait }, job]);
  assert.doesNotMatch(status(), /Not submitted/);
  await report([{ ...job, storageWait: wait }]);
  assert.match(status(), /Not submitted.*Additional space needed: 1 GiB/);
  assert.ok(find('.fy-taketiming a[href="/settings/diagnostics"]'));
  await act(async () => __connectionStatusForTest("closed"));
  assert.match(status(), /Last reported storage hold/);
  await act(async () => __connectionStatusForTest("open"));
  await report([{ ...job, status: "running", storageWait: { ...wait, advisory: true, reason: "unavailable",
    detail: { code: "capacity-stale", roles: ["generated-media"] } } }]);
  assert.match(status(), /Submitted without a storage check/);
  assert.doesNotMatch(status(), /Not submitted/);
  await report([{ ...job, storageWait: { ...wait, phase: "result" } }]);
  assert.match(status(), /Result awaiting saving/);
  assert.doesNotMatch(status(), /has not reached the provider/);
  await report([job]);
  assert.doesNotMatch(status(), /Result awaiting saving|Not submitted|Open Diagnostics/);
  assert.ok(status().includes(job.id));
  assert.equal(sent.filter(item => item.kind === "approve-topview-take").length, 1);
  await click(button("Refresh Take Score"));
  const refreshedScore = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(refreshedScore.kind === "inspect-take-score" && refreshedScore.sound === "mute-return-keep-master");
  const full = { ...request, pieces: request.pieces.map((piece, i) => ({ ...piece, startFrame: 48 * i, endFrame: 48 * (i + 1) })),
    dialogueCues: [{ speaker: "Mira", text: "Listen.", startFrame: 12, endFrame: 60, performanceId: "read", wholeReading: true,
      guide: { name: "Audio1", sourceInSec: 0, sourceOutSec: 2, startSample: 0, endSample: 96000 } }] };
  const touchingFrames = { ...full, dialogueCues: [0, 48].map(startFrame => ({
    ...full.dialogueCues[0]!, startFrame, endFrame: startFrame + 48,
  })) };
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: refreshedScore.requestId,
    result: { ok: true, request: touchingFrames, digest, dialogueOverlap: true } }));
  assert.equal(button("Rebuild with spoken dialogue"), undefined, "the audio overlaps even though its frame counts meet");
  assert.match(find('[aria-label="Take Score request"]').textContent!, /voices overlap.*master sound/);
  await click(button("Refresh Take Score"));
  const separate = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(separate.kind === "inspect-take-score" && separate.sound === "mute-return-keep-master");
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: separate.requestId,
    result: { ok: true, request: full, digest } }));
  assert.doesNotMatch(find('[aria-label="Take Score request"]').textContent!, /voices overlap/);
  const loadNewReferences = async () => {
    const guideLocked = () => find('[aria-label="Topview approval"] select').hasAttribute("disabled");
    assert.ok(guideLocked(), "each new inspection must check its own files");
    await previewLoaded(dom.document, "img");
    assert.ok(guideLocked(), "the previous guide cannot stand in for this one");
    await previewLoaded(dom.document, "audio");
    assert.ok(!guideLocked());
    assert.ok(rightsBox(), "the director must choose permission for this request");
  };
  await loadNewReferences();
  await change("select", { value: "self" });
  await override(true);
  await confirm();
  await click(button("Rebuild with spoken dialogue"));
  const spoken = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(spoken.kind === "inspect-take-score" && spoken.sound === "checked-return-or-master");
  assert.equal(button("Check live price and balance"), undefined);
  // A portrait can be recognisable even when its bytes differ from the cast references.
  const drawing = { ...request.inputImages[0]!, bindings: [request.inputImages[0]!.bindings[0]!] };
  delete drawing.guidePortraits;
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: spoken.requestId,
    result: { ok: true, request: { ...full, inputImages: [drawing], sound: "checked-return-or-master", prompt: "Speak each line." }, digest: account } }));
  await loadNewReferences();
  assert.match(find(".fy-taketiming").textContent!, /Request spoken dialogue for review/);
  assert.match(find('[aria-label="Topview approval"]').textContent!, /generating spoken dialogue/);
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  await change("select", { value: "licensed" });
  const flag = (checked: boolean) => change('input[name="compositionLikeness"]', { checked });
  assert.equal(find('input[name="castComposition"]'), null);
  await confirm();
  await flag(true);
  assert.match(find('[aria-label="Topview approval"]').textContent!, /Image1 · shot 12/);
  assert.ok(rightsBox(), "marking a likeness clears rights and requires an explicit override");
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  await override(true);
  await confirm();
  await click(button("Check live price and balance"));
  const spokenQuote = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(spokenQuote.kind === "quote-topview" && spokenQuote.digest === account && spokenQuote.sound === spoken.sound);
  assert.deepEqual(spokenQuote.compositionLikenesses, [drawing.digest]);
  assert.equal(spokenQuote.allowCastAsComposition, true);
  assert.ok(button("Rebuild with master only").hasAttribute("disabled"));
  assert.ok(find('input[name="localMaster"]').hasAttribute("disabled"));
  await act(async () => emitEvent({ ...base, type: "topview.result", requestId: spokenQuote.requestId,
    result: { kind: "quote", quote: { id: ulid(), account, digest: account, listMicros: 1700000, payableMicros: 1700000,
      balanceMicros: 4000000, expiresAt: new Date(Date.now() + 120000).toISOString() } } }));
  assert.ok(button("Refresh price and balance"));
  await flag(false);
  assert.equal(button("Refresh price and balance"), undefined);
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  await flag(true);
  await click(button("Rebuild with master only"));
  const reverted = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(reverted.kind === "inspect-take-score" && reverted.sound === "mute-return-keep-master");
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: reverted.requestId,
    result: { ok: true, request: { ...full, inputImages: [drawing] }, digest } }));
  await loadNewReferences();
  assert.ok((find('input[name="compositionLikeness"]') as HTMLInputElement).checked);
  assert.ok(!(find('input[name="castComposition"]') as HTMLInputElement).checked);
  assert.equal(button("Refresh price and balance"), undefined);
  const local = find('input[name="localMaster"]');
  assert.match(find('[aria-label="Take Score request"]').textContent!, /complete recordings as guides/);
  await act(async () => (props(local) as { onChange(e: unknown): void }).onChange({ target: { checked: true } }));
  assert.equal(button("Check live price and balance"), undefined);
  const leaveAndReturn = async () => {
    for (let i = 0; i < 2; i++) await act(async () => { all('[aria-label="Shots in this take"] input')[1]!.click(); });
  };
  await leaveAndReturn();
  assert.ok((find('input[name="localMaster"]') as HTMLInputElement).checked, "keep the privacy choice even before rebuilding");
  await click(button("Build Take Score"));
  const silent = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(silent.kind === "inspect-take-score" && silent.sound === "local-master");
  const { guide, ...line } = full.dialogueCues[0]!;
  const localMaster = { digest: request.inputAudios[0]!.digest, sourceInSec: 0, sourceOutSec: 2,
    startSample: guide.startSample, endSample: guide.endSample };
  const localScore = { ...full, sound: "local-master" as const, inputAudios: [], inputImages: [drawing],
    dialogueCues: [{ ...line, localMaster }], prompt: "Time the visible mouth movements." };
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: silent.requestId,
    result: { ok: true, request: localScore, digest: account } }));
  assert.match(find('[aria-label="Take Score request"]').textContent!, /Local master · 0.000–2.000 s · Samples 0–95999/);
  assert.equal(button("Rebuild with spoken dialogue"), undefined);
  assert.equal(find('[aria-label="Topview approval"] select'), null);
  assert.equal(find('[aria-label="Take Score request"] audio'), null);
  await previewLoaded(dom.document, "img");
  await override(true);
  await confirm();
  await click(button("Check live price and balance"));
  const localQuote = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(localQuote.kind === "quote-topview" && localQuote.sound === "local-master");
  assert.equal(localQuote.guideBasis, undefined);
  await act(async () => emitEvent({ ...base, type: "topview.result", requestId: localQuote.requestId,
    result: { kind: "quote", quote: { id: ulid(), account, digest: account, listMicros: 1700000, payableMicros: 1700000,
      balanceMicros: 4000000, expiresAt: new Date(Date.now() + 120000).toISOString() } } }));
  assert.ok(button("Refresh price and balance"));
  await leaveAndReturn();
  assert.equal(button("Refresh price and balance"), undefined);
  assert.ok((find('input[name="localMaster"]') as HTMLInputElement).checked);
  await click(button("Build Take Score"));
  const back = ClientMessageSchema.parse(sent.at(-1));
  assert.ok(back.kind === "inspect-take-score" && back.sound === "local-master");
  await act(async () => emitEvent({ ...base, type: "take-score.result", requestId: back.requestId,
    result: { ok: true, request: localScore, digest: account } }));
  await previewLoaded(dom.document, "img");
  assert.ok((find('input[name="compositionLikeness"]') as HTMLInputElement).checked);
  assert.equal((find('input[name="castComposition"]') as HTMLInputElement).checked, false);
  assert.equal((find('input[name="referenceRights"]') as HTMLInputElement).checked, false);
  assert.ok(button("Check live price and balance").hasAttribute("disabled"));
  assert.equal(sent.filter(item => item.kind === "approve-topview-take").length, 1);
});

it("allows explicitly temporary music in the approved animatic and locates it on the Cut (#3823, #3828)", async () => {
  await mountQuietScene();
  const next = structuredClone(mounted!);
  const film = next.world!.productions[0]!;
  if (film.timeline?.status !== "ready") throw new Error("Expected a saved Cut.");
  const track = film.timeline.timeline.tracks.find(item => item.id === "tr_dialogue")!;
  track.name = "Guide music";
  track.muted = false;
  for (const clip of track.clips) clip.role = "music";
  track.temporary = true;
  const clip = track.clips.find(item => item.startFrame === 480)!;
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  assert.match(find(".fy-taketiming").textContent!, /Temporary sound.*Guide music.*Approve animatic/);
  await click(all(".fy-taketiming button").find(item => item.textContent?.startsWith("Guide music · Go to Cut frames 480–"))!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:20:00");
  assert.equal(sent.length, 0);
  await click(find(`[data-clip="${clip.id}"]`));
  const toggle = props(find('[aria-label="Temporary track"]')) as { checked: boolean; onChange(event: unknown): void };
  assert.equal(toggle.checked, true);
  await act(async () => toggle.onChange({ target: { checked: false } }));
  assert.deepEqual(sent.find(message => message.kind === "timeline-command")?.commands,
    [{ kind: "set-track", trackId: track.id, temporary: false }]);
});

it("locates imported dialogue without a script and a missing reading without changing the Cut (#3823)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    assert.ok(production.timeline?.status === "ready");
    const tracks = production.timeline.timeline.tracks;
    for (const clip of tracks.find(track => track.id === "tr_dialogue")!.clips) clip.role = "dialogue";
    for (const clip of tracks.find(track => track.id === "tr_ambience")!.clips) clip.role = "ambience";
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    delete page.script;
    for (const shot of page.shots) delete shot.audio;
  });
  const before = structuredClone(mounted!.world!.productions[0]!.timeline);
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const list = find('[aria-label="Animatic checks"]');
  assert.ok(list, find(".fy-taketiming").textContent!);
  assert.match(list.textContent!, /Go to scene frame 60.*Cut frames 480–539.*Maren.*no spoken lines/);
  assert.equal(list.querySelectorAll("li").length, 3, "room tone is allowed");
  const score = all(".fy-taketiming a").filter(link => link.textContent === "Open screenplay");
  assert.equal(score.length, 1);
  assert.match(score[0]!.getAttribute("href")!, /saltlight\/scenes\/sc_04\?view=score$/);
  assert.doesNotMatch(find(".fy-taketiming").textContent!, /Approve animatic|Build Take Score/);
  await click(list.querySelector("button")!);
  const next = structuredClone(mounted!);
  const page = next.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in page)) throw new Error("Expected a shot fixture");
  page.shots[0]!.audio = { kind: "vo", speaker: "maren-kest", line: "Listen." };
  await act(async () => { __setStateForTest(next); });
  const check = find('[aria-label="Animatic checks"] li');
  assert.match(check.textContent!, /420–515.*Choose one master reading/);
  assert.ok(!find(".fy-taketiming").textContent!.includes("Open screenplay"));
  assert.match(check.querySelector("a")!.getAttribute("href")!, /sc_04\?view=storyboard&shot=sh_12$/);
  assert.deepEqual(sent, []);
  assert.deepEqual(next.world!.productions[0]!.timeline, before);
});

for (const size of [1360, 390]) it(`sets aside one imported guide on a shared track at ${size}px (#3822)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    const world = state.world!, film = world.productions[0]!;
    const page = film.scenes.find(scene => scene.id === "sc_04")!;
    assert.ok("shots" in page && film.timeline?.status === "ready");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    delete page.script;
    for (const shot of page.shots) delete shot.audio;
    const track = film.timeline.timeline.tracks.find(item => item.id === "tr_dialogue")!;
    const guide = track.clips[0]!;
    assert.ok(guide.source.kind === "artifact");
    const id = guide.source.artifactId;
    world.artifacts.find(item => item.id === id)!.origin = { by: "user" };
    track.clips = [{ ...guide, id: "cl_before", startFrame: 0, role: "dialogue" },
      { ...guide, startFrame: 420, durationFrames: 1187, sourceInFrames: 12, role: "dialogue", gainDb: -3 }];
  });
  const saved = mounted!.world!.productions[0]!.timeline;
  assert.ok(saved?.status === "ready");
  const original = saved.timeline, voices = original.tracks.find(item => item.id === "tr_dialogue")!;
  await openVerseTiming(size);
  sent = [];
  const button = (name: string) => all(".fy-taketiming button").find(item => item.textContent === name)!;
  assert.ok(button("Set aside as guide"));
  await click(button("Set aside as guide"));
  assert.match(find('[aria-label="Set aside dialogue"]').textContent!, /Maren.*420–1606.*Dialogue/);
  await click(button("Cancel"));
  assert.deepEqual(sent, []);
  await click(button("Set aside as guide"));
  const next = structuredClone(mounted!);
  const edit = next.world!.productions[0]!.timeline;
  assert.ok(edit?.status === "ready");
  edit.timeline.revision++;
  await act(async () => __setStateForTest(next));
  assert.equal(button("Move to muted track"), undefined);
  await click(button("Set aside as guide"));
  await click(button("Move to muted track"));
  assert.equal(sent.length, 1);
  const message = ClientMessageSchema.parse(sent[0]);
  assert.ok(message.kind === "timeline-command");
  assert.ok(message.commands.every(command => command.kind !== "switch-take"));
  const result = applyTimelineCommands(edit.timeline, message.commands);
  const kept = result.tracks.find(item => item.id === voices.id)!;
  assert.equal(kept.muted, false);
  assert.deepEqual(kept.clips, [voices.clips[0]]);
  const guide = result.tracks.at(-1)!;
  assert.ok(guide.muted && guide.name.includes("Guide"));
  assert.deepEqual(guide.clips, [{ ...voices.clips[1], id: guide.clips[0]!.id }]);
  assert.deepEqual(undoTimelineHistory(result).tracks, original.tracks);
  const updated = structuredClone(next);
  updated.world!.productions[0]!.timeline = { status: "ready", timeline: result };
  await act(async () => __setStateForTest(updated));
  assert.equal(button("Set aside as guide"), undefined);
  assert.match(find(".fy-taketiming").textContent!, /Open screenplay/);
});

async function openVerseTiming(size: number) {
  const phone = size === 390;
  await click(all(phone ? ".fy-cut-back .ui-btn" : ".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  if (phone) {
    // Details follows the playhead. The film starts in the harbour, before the verse.
    const playhead = find('[aria-label="Playhead"]');
    await act(async () => {
      (props(playhead) as { onKeyDown(event: unknown): void }).onKeyDown({ ...press, currentTarget: playhead, key: "End" });
    });
    await click(all(".fy-cut-tools button").find(item => item.textContent === "Details")!);
  }
  await click(find(".fy-taketiming button"));
}

for (const size of [1360, 390]) it(`opens only the unlinked reply from timing before and after pictures arrive at ${size}px (#3819)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    const page = state.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    for (const shot of page.shots) { delete shot.audio; delete shot.covers; }
    page.script = { blocks: ["blk_one", "blk_two"].map(id => ({ id, kind: "dialogue", text: "Wait.", speaker: "maren-kest" })) };
    page.shots[0]!.covers = [{ blockId: "blk_one", textDigest: "sha256:" + sha256Hex("Wait.") }];
  });
  const drawn = structuredClone(mounted!);
  const empty = structuredClone(drawn);
  delete empty.world!.productions[0]!.selections.sh_12;
  await act(async () => __setStateForTest(empty));
  sent = [];
  await openVerseTiming(size);
  const check = () => {
    const links = all('[aria-label="Animatic checks"] a').filter(link => link.textContent === "Open dialogue 2 in Read");
    assert.equal(links.length, 1, find(".fy-taketiming").textContent!);
    assert.match(links[0]!.getAttribute("href")!, /saltlight\/scenes\/sc_04\?view=score&block=blk_two$/);
    const repair = links[0]!.closest("li")!;
    assert.match(repair.textContent!, /Link “Wait.” to a shot/);
    assert.doesNotMatch(repair.textContent!, /Record a line|Generate a line/);
    assert.equal(all('[aria-label="Animatic checks"] button').filter(el => el.textContent === "Record a line").length, 1);
    assert.doesNotMatch(find(".fy-taketiming").textContent!, /Approve animatic|Build Take Score/);
  };
  check();
  await act(async () => __setStateForTest(drawn));
  check();
  assert.deepEqual(sent, []);
});

for (const size of [1360, 390]) it(`starts with dialogue before either picture exists at ${size}px (#3819, #3823)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    const film = state.world!.productions[0]!;
    const page = film.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    delete page.script;
    for (const shot of page.shots) { delete shot.audio; delete shot.covers; }
  });
  const saved = structuredClone(mounted!);
  const empty = structuredClone(saved);
  const film = empty.world!.productions[0]!;
  delete film.selections.sh_12;
  delete film.selections.sh_13;
  await act(async () => __setStateForTest(empty));
  sent = [];
  await openVerseTiming(size);
  const timing = () => find(".fy-taketiming").textContent!;
  assert.match(timing(), /Open screenplay/);
  assert.doesNotMatch(timing(), /Approve animatic|Build Take Score|Record a line/);
  const scripted = structuredClone(empty);
  const scene = scripted.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in scene)) throw new Error("Expected a shot fixture");
  scene.script = { blocks: ["blk_one", "blk_two"].map(id => ({ id, kind: "dialogue", text: "Wait.", speaker: "maren-kest" })) };
  const links = scene.script.blocks.map(({ id }) => ({ blockId: id, textDigest: "sha256:" + sha256Hex("Wait.") }));
  scene.shots[0]!.covers = links;
  scene.shots[1]!.covers = links.slice(1);
  await act(async () => __setStateForTest(scripted));
  const buttons = () => all('[aria-label="Animatic checks"] button').filter(item => item.textContent === "Record a line");
  assert.equal(buttons().length, 2, "shared coverage once, repeated words twice");
  assert.equal(all('[aria-label="Missing pictures"] li').length, 2);
  assert.doesNotMatch(timing(), /Open screenplay|Approve animatic|Build Take Score/);
  await click(buttons()[1]!);
  const dialog = () => find(".fy-editordialog__panel");
  assert.match(dialog().textContent!, /Maren Kest.*Shot 12.*Line 2.*Wait\./);
  const drawn = structuredClone(scripted);
  drawn.world!.productions[0]!.selections = saved.world!.productions[0]!.selections;
  await act(async () => __setStateForTest(drawn));
  assert.equal(buttons().length, 2);
  assert.match(dialog().textContent!, /Line 2/, "the last picture arriving keeps this recording open");
  await click(dialog().querySelector('[aria-label="Close"]')!);
  assert.doesNotMatch(timing(), /Approve animatic|Build Take Score/);
  assert.deepEqual(sent, []);
});

for (const size of [1360, 390]) it(`prepares the exact missing reading from the Cut at ${size}px (#3819, #3823)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    state.app.manifest = SHIPPED_MANIFEST;
    const production = state.world!.productions[0]!;
    production.meta.kind = size === 390 ? "series" : "film";
    const scene = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixture");
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
    const speaker = state.world!.sheets.find(sheet => sheet.id === "maren-kest")!;
    speaker.voice = { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "Charon", assignedAtVersion: 4 };
    const ids = ["blk_one", "blk_two", "blk_three"];
    scene.script = { blocks: ids.map(id => ({ id, kind: "dialogue", speaker: speaker.id, text: "Wait." })) };
    const covers = ids.map(blockId => ({ blockId, textDigest: "sha256:" + sha256Hex("Wait.") }));
    scene.shots[0]!.covers = covers;
    scene.shots[1]!.covers = covers.slice(1);
    const target = { productionId: production.meta.id, sceneId: scene.id, sceneVersion: scene.version, shotId: "sh_13",
      blockId: "blk_three", speakerSheetId: speaker.id, authoredTextHash: covers[2]!.textDigest };
    production.performances = [{ id: "pf_" + ulid(), target, kind: "scratch", file: "read.wav",
      provenance: { outputHash: "sha256:" + sha256Hex("recording"), outputTechnical: { durationSec: 1 } } } as typeof production.performances[number]];
  });
  const before = structuredClone(mounted!.world!.productions[0]!);
  sent = [];
  await openVerseTiming(size);
  const actions = (text: string) => all('[aria-label="Animatic checks"] button').filter(item => item.textContent === text);
  assert.equal(actions("Record a line").length, 2, "the other angle already has a recording to review");
  assert.equal(actions("Generate a line").length, 2);
  await act(async () => __setStateForTest(mounted!, { connection: "closed" }));
  assert.ok(actions("Record a line")[1]!.hasAttribute("disabled"));
  assert.ok(actions("Generate a line")[1]!.hasAttribute("disabled"));
  await act(async () => __setStateForTest(mounted!));
  await click(actions("Record a line")[1]!);
  const dialog = () => find(".fy-editordialog__panel");
  assert.match(dialog().textContent!, /Maren Kest.*Shot 12.*Line 2.*Wait\./);
  assert.equal(dialog().querySelector(".fy-linedoor__line"), null);
  await click(dialog().querySelector('[aria-label="Close"]')!);
  assert.equal(dialog(), null);
  await click(actions("Generate a line")[1]!);
  assert.match(dialog().textContent!, /Maren Kest.*Shot 12.*Line 2.*Wait\./);
  const quote = () => all(".fy-linedoor button").find(item => item.textContent === "Quote")!;
  for (let i = 0; i < 100 && quote().hasAttribute("disabled"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  assert.ok(!quote().hasAttribute("disabled"));
  assert.deepEqual(sent, [], "opening either option never requests a price or starts recording");
  await click(quote());
  const order = ClientMessageSchema.parse(sent[0]);
  assert.ok(order.kind === "prepare-performance-generation");
  assert.deepEqual([order.sceneId, order.shotId, order.blockId, order.expectedVoiceId], ["sc_04", "sh_12", "blk_two", "Charon"]);
  const next = structuredClone(mounted!);
  const page = next.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  page.script!.blocks[1]!.text = "Stop.";
  await act(async () => __setStateForTest(next));
  assert.equal(dialog(), null, "a changed line cannot inherit the request");
  assert.equal(actions("Generate a line").length, 1, "reconfirm coverage before requesting the new words");
  assert.equal(sent.length, 1);
  assert.deepEqual(mounted!.world!.productions[0], before);
});

for (const size of [1360, 390]) it(`retakes the recorded occurrence without changing a selection or its other angle at ${size}px (#3819)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    state.app.manifest = SHIPPED_MANIFEST;
    const production = state.world!.productions[0]!;
    production.meta.kind = size === 390 ? "series" : "film";
    const scene = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixture");
    const speaker = state.world!.sheets.find(sheet => sheet.id === "maren-kest")!;
    speaker.voice = { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "Charon", assignedAtVersion: 4 };
    const text = "Wait.", hash = "sha256:" + sha256Hex(text);
    const ids = ["blk_first", "blk_second", "blk_missing"];
    scene.script = { blocks: ids.map(id => ({ id, kind: "dialogue", speaker: speaker.id, text })) };
    for (const shot of scene.shots.slice(0, 2)) shot.covers = ids.map(blockId => ({ blockId, textDigest: hash }));
    const makeRead = (shotId: string, blockId: string) => ({
      id: "pf_" + ulid(), kind: "scratch", createdAt: new Date().toISOString(), file: "read.wav",
      target: { productionId: production.meta.id, sceneId: scene.id, sceneVersion: scene.version, shotId,
        blockId, speakerSheetId: speaker.id, authoredTextHash: hash },
      provenance: { outputHash: hash, outputTechnical: { durationSec: 1 } },
      transcript: { status: "compared", audioHash: hash, targetTextHash: hash, observedText: "Wait. Wait." },
    } as typeof production.performances[number]);
    const chosen = makeRead("sh_13", "blk_second");
    production.performances = [makeRead("sh_12", "blk_first"), makeRead("sh_12", "blk_second"), chosen];
    production.performanceReview.selections[performanceLineKey(chosen.target)] = {
      performanceId: chosen.id, target: chosen.target, selectedBy: "user", selectedAt: chosen.createdAt,
    };
  });
  const before = structuredClone(mounted!.world!.productions[0]!);
  sent = [];
  await openVerseTiming(size);
  const retakes = all(".fy-taketiming summary").find(item => item.textContent === "Retake a line");
  assert.ok(retakes, "offer another reading even when the first recording failed its word check");
  const panel = retakes.parentElement!;
  panel.setAttribute("open", "");
  const actions = (text: string) => [...panel.querySelectorAll("button")].filter(item => item.textContent === text);
  assert.equal(actions("Record again").length, 2, "exclude the unrecorded block and count shared coverage once");
  assert.equal(actions("Generate again").length, 2);
  await click(actions("Record again")[0]!);
  const dialog = () => find(".fy-editordialog__panel");
  assert.match(dialog().textContent!, /Maren Kest.*Shot 12.*Line 1.*Wait\./);
  await click(dialog().querySelector('[aria-label="Close"]')!);
  await click(actions("Generate again")[1]!);
  assert.match(dialog().textContent!, /Maren Kest.*Shot 13.*Line 2.*Wait\./);
  assert.deepEqual(sent, []);
  const quote = () => all(".fy-linedoor button").find(item => item.textContent === "Quote")!;
  for (let i = 0; i < 100 && quote().hasAttribute("disabled"); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  await click(quote());
  const request = ClientMessageSchema.parse(sent[0]);
  assert.ok(request.kind === "prepare-performance-generation");
  assert.deepEqual([request.shotId, request.blockId, request.expectedVoiceId], ["sh_13", "blk_second", "Charon"]);
  const next = structuredClone(mounted!);
  const page = next.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  page.script!.blocks[1]!.text = "Wait for me.";
  await act(async () => __setStateForTest(next));
  assert.equal(dialog(), null);
  assert.equal(actions("Record again").length, 1, "do not order a retake with stale coverage");
  assert.deepEqual(mounted!.world!.productions[0], before);
  assert.equal(sent.length, 1);
});

for (const size of [1360, 390]) it(`auditions a trimmed guide and saves only the chosen line at ${size}px (#3822)`, async t => {
  width = dom.window.innerWidth = size;
  const audio = { src: "", currentTime: 0, duration: 67, pause() { emitForTest("pause"); }, async play() {}, load() {},
    removeAttribute() {}, addEventListener() {}, removeEventListener() {} };
  setAudioFactoryForTest(() => audio);
  t.after(() => { width = dom.window.innerWidth = 1360; setAudioFactoryForTest(null); });
  await mount("/cut?scene=sc_04", state => {
    const world = state.world!, film = world.productions[0]!;
    const scene = film.scenes.find(item => item.id === "sc_04")!;
    assert.ok("shots" in scene && film.timeline?.status === "ready");
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
    scene.script = { blocks: ["blk_one", "blk_two"].map(id => ({ id, kind: "dialogue", speaker: "maren-kest", text: "Wait." })) };
    scene.shots[0]!.covers = scene.script.blocks.map(block => ({ blockId: block.id, textDigest: "sha256:" + sha256Hex(block.text) }));
    delete scene.shots[1]!.covers;
    const track = film.timeline.timeline.tracks.find(item => item.id === "tr_dialogue")!;
    const clip = track.clips[0]!;
    assert.ok(clip.source.kind === "artifact");
    const id = clip.source.artifactId;
    world.artifacts.find(item => item.id === id)!.origin = { by: "user" };
    track.muted = true;
    track.clips = [{ ...clip, startFrame: 420, durationFrames: 144, sourceInFrames: 12, role: "dialogue" }];
  });
  Object.assign(dom.window.arke!, { stagePerformanceAudio: async () => assert.fail("No spool") });
  await openVerseTiming(size);
  await click(all('[aria-label="Animatic checks"] button').filter(el => el.textContent === "Record a line")[1]!);
  const button = (label: string) => all(".fy-linedoor button").find(el => el.textContent === label)!;
  sent = [];
  await act(async () => { await import("../src/screens/scene-workspace/guide-excerpt.js"); });
  await click(button("From guide"));
  assert.ok(button("Use excerpt").hasAttribute("disabled"));
  await click(button("Play guide"));
  assert.deepEqual(playbackSnapshot().clip?.range, { inSec: .5, outSec: 6.5 });
  await act(async () => { emitForTest("loadedmetadata"); audio.currentTime = 4; emitForTest("timeupdate"); });
  await click(button("Pause guide"));
  assert.equal(playbackSnapshot().status, "paused");
  await click(button("Start here"));
  const change = (field: HTMLElement, value: string) => act(async () => {
    (props(field) as { onChange(event: unknown): void }).onChange({ target: { value } });
  });
  const end = all('.fy-linedoor input[type="number"]')[1]!;
  await change(end, "7");
  assert.ok(button("Play excerpt").hasAttribute("disabled"));
  await change(end, "5.5");
  await click(button("Play excerpt"));
  assert.deepEqual(playbackSnapshot().clip?.range, { inSec: 4, outSec: 6 });
  await click(button("Use excerpt"));
  assert.equal(playbackSnapshot().clip, null);
  assert.doesNotMatch(find(".fy-linedoor").textContent!, /may be sent/);
  await change(find(".fy-linedoor select"), "authorized");
  assert.ok(button("Save for review").hasAttribute("disabled"));
  for (const check of all('.fy-linedoor input[type="checkbox"]')) {
    await act(async () => { (props(check) as { onChange(event: unknown): void }).onChange({ target: { checked: true } }); });
  }
  assert.deepEqual(sent, []);
  assert.ok(!button("Save for review").hasAttribute("disabled"));
  if (size === 390) {
    const next = structuredClone(mounted!);
    const saved = next.world!.productions[0]!.timeline;
    assert.ok(saved?.status === "ready");
    saved.timeline.revision++;
    await act(async () => __setStateForTest(next));
    assert.equal(button("Save for review"), undefined);
    assert.deepEqual(sent, []);
    return;
  }
  await click(button("Save for review"));
  assert.equal(sent.length, 1);
  const command = ClientMessageSchema.parse(sent[0]);
  assert.ok(command.kind === "keep-guide-reading" && !command.select);
  assert.deepEqual([command.shotId, command.blockId, command.guide.range], ["sh_12", "blk_two", { inSec: 4, outSec: 6 }]);
});

it("imports a local file for the second occurrence, keeping consent and selection separate (#3819)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const scene = state.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixture");
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
    scene.script = { blocks: ["blk_one", "blk_two"].map(id => ({ id, kind: "dialogue", speaker: "maren-kest", text: "Wait." })) };
    scene.shots[0]!.covers = scene.script.blocks.map(block => ({ blockId: block.id, textDigest: "sha256:" + sha256Hex(block.text) }));
    delete scene.shots[1]!.covers;
  });
  const before = structuredClone(mounted!.world!.productions[0]!);
  const spoolId = "4c341fce-2087-42df-82c0-7d2349cee117";
  const staged: unknown[] = [];
  Object.assign(dom.window.arke!, { stagePerformanceAudio: async (input: unknown) => { staged.push(input); return { ok: true, spoolId }; } });
  sent = [];
  await openVerseTiming(1360);
  await click(all('[aria-label="Animatic checks"] button').filter(el => el.textContent === "Record a line")[1]!);
  const button = (label: string) => all(".fy-linedoor button").find(el => el.textContent === label)!;
  assert.ok(button("Choose recording"));
  const pick = (file?: File) => act(async () => {
    const field = find('.fy-linedoor input[type="file"]');
    await (props(field) as { onChange(event: unknown): Promise<void> }).onChange({ currentTarget: { files: file ? [file] : [] } });
  });
  await pick();
  await pick(new File([], "empty.wav"));
  assert.match(find(".fy-linedoor").textContent!, /empty/i);
  await pick({ name: "long.wav", size: 128 * 1024 * 1024 + 1 } as File);
  assert.match(find(".fy-linedoor").textContent!, /128 MiB/);
  await pick(new File(["test"], "wrong.txt"));
  assert.match(find(".fy-linedoor").textContent!, /WAV/);
  assert.equal(button("Save for review"), undefined);
  const basis = (value: string) => act(async () => {
    (props(find(".fy-linedoor select")) as { onChange(event: unknown): void }).onChange({ target: { value } });
  });
  await pick(new File(["before"], "first.mp3"));
  await basis("self");
  for (const check of all('.fy-linedoor input[type="checkbox"]')) {
    await act(async () => { (props(check) as { onChange(event: unknown): void }).onChange({ target: { checked: true } }); });
  }
  await click(button("Discard"));
  await pick(new File(["local"], "second.WAV", { type: "audio/x-wav" }));
  assert.match(find(".fy-linedoor").textContent!, /second\.WAV/);
  assert.ok(button("Start").hasAttribute("disabled"));
  assert.ok(button("Save for review").hasAttribute("disabled"));
  await basis("licensed");
  assert.deepEqual(staged, []);
  assert.deepEqual(sent, []);
  await click(button("Save for review"));
  assert.deepEqual(staged, [{ name: "performance", contentType: "audio/wav", bytes: new TextEncoder().encode("local") }]);
  const command = ClientMessageSchema.parse(sent[0]);
  assert.ok(command.kind === "keep-performance-recording");
  assert.deepEqual([command.shotId, command.blockId, command.captureBasis, command.select, command.cloudBasis, command.attestations, command.spoolId],
    ["sh_12", "blk_two", "licensed", false, undefined, undefined, spoolId]);
  assert.equal(sent.length, 1);
  assert.deepEqual(mounted!.world!.productions[0], before);
});

it("saves a missing recording for review without selecting it, recasting or editing (#3819)", async t => {
  for (const key of ["navigator", "MediaRecorder"]) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  let captures = 0;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: {
    async getUserMedia() { captures++; return { getTracks: () => [] }; },
  } } });
  Object.assign(globalThis, { MediaRecorder: class {
    static isTypeSupported() { return true; }
    mimeType = "audio/webm";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    addEventListener() {}
    start() { this.ondataavailable?.({ data: new Blob(["test"]) }); }
    stop() { this.onstop?.(); }
  } });
  await mount("/cut?scene=sc_04", state => {
    const scene = state.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixture");
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
    delete scene.script;
    delete scene.shots[0]!.covers;
    scene.shots[0]!.audio = { kind: "vo", speaker: "maren-kest", line: "Listen." };
  });
  const spoolId = "4c341fce-2087-42df-82c0-7d2349cee117";
  Object.assign(dom.window.arke!, { stagePerformanceAudio: async () => ({ ok: true, spoolId }) });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  await click(all('[aria-label="Animatic checks"] button').find(item => item.textContent === "Record a line")!);
  assert.equal(captures, 0);
  const button = (text: string) => all(".fy-linedoor button").find(item => item.textContent === text)!;
  await click(button("Start"));
  await click(button("Stop"));
  assert.equal(captures, 1);
  assert.ok(button("Save for review").hasAttribute("disabled"));
  const basis = find(".fy-linedoor select");
  await act(async () => { (props(basis) as { onChange(e: unknown): void }).onChange({ target: { value: "self" } }); });
  assert.equal(button("Save for review").hasAttribute("disabled"), false);
  await click(button("Save for review"));
  const command = ClientMessageSchema.parse(sent[0]);
  assert.ok(command.kind === "keep-performance-recording");
  assert.deepEqual([command.shotId, command.captureBasis, command.select, command.cloudBasis, command.spoolId],
    ["sh_12", "self", false, undefined, spoolId]);
  assert.equal(sent.length, 1);
});

async function waitForAudition(selector: string) {
  for (let i = 0; i < 100 && !find(selector); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  assert.ok(find(selector), selector);
  return find(selector);
}

async function hearRecording(label: string) {
  const audio = await waitForAudition(`audio[aria-label="${label}"]`);
  assert.match(audio.getAttribute("src")!, /^blob:/);
  const events = props(audio) as Record<string, (e: unknown) => void>;
  const state = { currentTime: 0, played: { length: 1, start: () => 0, end: () => 1 }, duration: 1,
    ended: true, muted: false, volume: 1, playbackRate: 1 };
  return (event: string, muted = false) => act(async () => {
    events[event]!({ currentTarget: { ...state, muted, currentTime: event === "onPlay" ? 0 : 1 } });
  });
}

it("compares another recording with the script before choosing it (#3819)", async t => {
  const id = "pf_" + ulid(), selected = "pf_" + ulid(), hash = await animaticDigest("recording");
  const text = "Listen, Bray.", textHash = await animaticDigest(text);
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    delete page.script;
    page.shots[0]!.audio = { kind: "vo", speaker: "maren-kest", line: text };
    const target = { sceneId: page.id, productionId: production.meta.id, sceneVersion: 1, shotId: "sh_12",
      speakerSheetId: "maren-kest", authoredTextHash: textHash };
    const createdAt = new Date().toISOString();
    const recording = { id, target, createdAt, kind: "scratch", file: "read.wav",
      provenance: { outputHash: hash, outputTechnical: { durationSec: 2, sampleRateHz: 48000 } } } as typeof production.performances[number];
    const speaker = state.world!.sheets.find(item => item.id === target.speakerSheetId)!;
    speaker.voice = { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "Charon", assignedAtVersion: 4 };
    const current = structuredClone(recording);
    current.id = selected;
    current.provenance.outputTechnical.durationSec = 100000 / 48000;
    production.performances.push(recording, current,
      { ...recording, id: "pf_" + ulid(), kind: "generated-tts",
        voiceAssignment: { ...speaker.voice, assignedAtVersion: 3 } } as typeof recording,
      { ...recording, id: "pf_" + ulid(), target: { ...target, authoredTextHash: hash } });
    production.performanceReview.selections["sc_04/sh_12/legacy"] = { target, performanceId: selected, selectedBy: "user", selectedAt: createdAt };
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const others = all(".fy-taketiming summary").find(item => item.textContent === "Other readings (1)")!;
  const list = others.parentElement!;
  list.setAttribute("open", "");
  assert.match(list.textContent!, /Listen, Bray.*Check words locally/);
  assert.match(list.textContent!, /Whole recording · 2\.000 s · 48 frames/);
  assert.match(list.textContent!, /Selected recording · 2\.083 s · 50 frames/);
  assert.deepEqual(sent, []);
  const unknown = structuredClone(mounted!);
  unknown.world!.productions[0]!.performances.find(read => read.id === selected)!.provenance.outputTechnical.durationSec = null;
  await act(async () => __setStateForTest(unknown));
  assert.match(list.textContent!, /Selected recording · Length unknown/);
  assert.doesNotMatch(list.textContent!, /50 frames|NaN|0\.000 s/);
  await click(list.querySelector("button")!);
  const check = ClientMessageSchema.parse(sent[0]);
  assert.ok(check.kind === "check-performance-words" && check.performanceId === id && check.alternateFor === selected);
  const next = structuredClone(mounted!);
  next.world!.productions[0]!.performanceWordChecks = [{ requestId: check.requestId, ts: new Date().toISOString(),
    performanceId: id, comparison: { status: "compared", audioHash: hash, targetTextHash: textHash, observedText: "Listen. Listen.",
      transcriber: { id: "test", version: "1", normalizationVersion: 1 }, result: "mismatch",
      differences: [], boundaryAlignment: "unavailable" } }];
  await act(async () => { __setStateForTest(next); });
  assert.match(list.textContent!, /Missing “bray”. Extra “listen”/);
  t.mock.method(globalThis, "fetch", async () => new Response("recording"));
  const button = (label: string) => all(".fy-taketiming button").find(item => item.textContent === label)!;
  await click(button("Hear reading"));
  const mismatch = await hearRecording("Alternate reading");
  await mismatch("onPlay");
  await mismatch("onEnded");
  assert.equal(button("Choose for this line"), undefined);
  await click(button("Close audition"));
  const matched = structuredClone(next);
  const comparison = matched.world!.productions[0]!.performanceWordChecks![0]!.comparison;
  if (comparison.status !== "compared") throw new Error("Expected a comparison");
  comparison.observedText = text;
  comparison.result = "exact";
  const angles = structuredClone(matched);
  const film = angles.world!.productions[0]!, page = film.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in page)) throw new Error("Expected a shot fixture");
  const blockId = "blk_line";
  page.script = { blocks: [{ id: blockId, kind: "dialogue", speaker: "maren-kest", text }] };
  for (const shot of page.shots.slice(0, 2)) shot.covers = [{ blockId, textDigest: textHash }];
  const candidate = film.performances.find(item => item.id === id)!;
  candidate.target = { ...candidate.target, blockId, shotId: "sh_13" };
  const selections = film.performanceReview.selections;
  const first = selections["sc_04/sh_12/legacy"]!;
  selections["sc_04/sh_12/blk_line"] = { ...first, target: { ...first.target, blockId } };
  delete selections["sc_04/sh_12/legacy"];
  await act(async () => __setStateForTest(angles));
  assert.match(list.textContent!, /Shot 12 already has a reading/);
  assert.doesNotMatch(list.textContent!, /Selected recording ·/);
  await click(button("Hear reading"));
  const reverse = await hearRecording("Alternate reading");
  await reverse("onPlay");
  await reverse("onEnded");
  assert.equal(button("Choose for this line"), undefined);
  await click(button("Close audition"));
  await act(async () => __setStateForTest(matched));
  assert.match(list.textContent!, /Transcript matches the script\. Listen for missed or repeated words\./);
  await click(button("Hear reading"));
  const play = await hearRecording("Alternate reading");
  const choose = () => button("Choose for this line");
  assert.ok(choose().hasAttribute("disabled"));
  await play("onPlay", true);
  await play("onEnded");
  assert.ok(choose().hasAttribute("disabled"));
  await play("onPlay");
  await play("onSeeking");
  await play("onEnded");
  assert.ok(choose().hasAttribute("disabled"));
  await play("onPlay");
  await play("onEnded");
  assert.ok(!choose().hasAttribute("disabled"));
  assert.equal(sent.length, 1);
  await click(choose());
  const review = ClientMessageSchema.parse(sent[1]);
  assert.ok(review.kind === "review-performance" && review.decision === "accept" && !review.select && review.performanceId === id);
  assert.deepEqual(review.checkedReading, { hash, textHash });
  assert.equal(sent.length, 2);
  assert.equal(find('audio[aria-label="Alternate reading"]'), null);
});

it("checks a reading and shows where the Cut trims its measured speech (#3819, #3823)", async t => {
  const oldRequest = globalThis.requestAnimationFrame, oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(async () => {
    await act(async () => { root?.unmount(); });
    root = null;
    globalThis.requestAnimationFrame = oldRequest;
    globalThis.cancelAnimationFrame = oldCancel;
  });
  const id = "pf_" + ulid(), hash = await animaticDigest("recording"), text = "Listen, Bray.";
  const textHash = await animaticDigest(text), observedText = "Listen, Ray.";
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    assert.ok(production.timeline?.status === "ready");
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    delete page.script;
    for (const shot of page.shots) delete shot.audio;
    page.shots[0]!.audio = { kind: "vo", speaker: "maren-kest", line: text };
    const target = { sceneId: page.id, productionId: production.meta.id, sceneVersion: 1, shotId: "sh_12",
      speakerSheetId: "maren-kest", authoredTextHash: textHash };
    production.performances.push({ id, target, kind: "scratch", file: "read.wav",
      provenance: { outputHash: hash, outputTechnical: { durationSec: 2, sampleRateHz: 48000 } } } as typeof production.performances[number]);
    production.performanceReview.selections["sc_04/sh_12/legacy"] = { target, performanceId: id, selectedBy: "user", selectedAt: new Date().toISOString() };
    const tracks = production.timeline.timeline.tracks;
    const track = tracks.find(item => item.id === "tr_dialogue")!;
    track.clips = [{ ...track.clips[0]!, role: "dialogue", startFrame: 432, durationFrames: 48,
      source: { kind: "performance", performanceId: id, shotId: "sh_12", label: text, sourceHash: hash,
        leadInSec: .5, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } } }];
    tracks.find(item => item.id === "tr_ambience")!.muted = true;
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const button = (text: string) => all(".fy-taketiming button").find(item => item.textContent === text)!;
  assert.match(find(".fy-taketiming").textContent!, /432–479.*Check words locally/);
  const unplaced = structuredClone(mounted!);
  const timeline = unplaced.world!.productions[0]!.timeline;
  assert.ok(timeline?.status === "ready");
  timeline.timeline.tracks.find(track => track.id === "tr_dialogue")!.clips = [];
  timeline.timeline.revision++;
  await act(async () => __setStateForTest(unplaced));
  assert.match(find(".fy-taketiming").textContent!, /before placement.*Check words locally/);
  await click(button("Check words locally"));
  const check = ClientMessageSchema.parse(sent[0]);
  assert.ok(check.kind === "check-performance-words" && !check.exception && check.performanceId === id);
  const next = structuredClone(mounted!);
  const saved = { requestId: check.requestId, ts: new Date().toISOString(), performanceId: id, comparison: {
    status: "compared" as const, audioHash: hash, targetTextHash: textHash, observedText,
    transcriber: { id: "test", version: "1", normalizationVersion: 1 }, result: "mismatch" as const,
    differences: [], boundaryAlignment: "unavailable" as const } };
  next.world!.productions[0]!.performanceWordChecks = [saved];
  unplaced.world!.productions[0]!.performanceWordChecks = [saved];
  await act(async () => __setStateForTest(structuredClone(unplaced)));
  assert.match(find(".fy-taketiming").textContent!, /Choose another reading/);
  assert.equal(button("Keep with exception"), undefined);
  await act(async () => { __setStateForTest(next); });
  assert.match(find(".fy-taketiming").textContent!, /Missing “bray”. Extra “ray”/);
  assert.equal(button("Approve animatic"), undefined);
  const keep = button("Keep with exception");
  const explain = (value: string) => act(async () => {
    (props(find('[aria-label="Animatic checks"] input')) as { onChange(e: unknown): void }).onChange({ currentTarget: { value } });
  });
  await explain(" ");
  assert.ok(keep.hasAttribute("disabled"));
  const reason = "I hear Bray on the Cut.";
  await explain(reason);
  await act(async () => { await props(keep).onClick!({}); });
  const review = ClientMessageSchema.parse(sent[1]);
  assert.ok(review.kind === "check-performance-words");
  assert.deepEqual(review.exception, { reason, expectedTranscriptHash: await animaticDigest(observedText) });
  const approved = structuredClone(next);
  approved.world!.productions[0]!.performanceWordChecks!.push({ ...saved, requestId: review.requestId, reason });
  await act(async () => { __setStateForTest(approved); });
  assert.ok(button("Approve animatic"));
  assert.ok(find(".fy-taketiming").textContent!.includes(reason));
  assert.equal(sent.length, 2);
  assert.equal(button("Measure speech locally"), undefined);
  const matched = structuredClone(next);
  const comparison = matched.world!.productions[0]!.performanceWordChecks![0]!.comparison;
  assert.ok(comparison.status === "compared");
  comparison.observedText = text;
  await act(async () => { __setStateForTest(matched); });
  assert.ok(button("Approve animatic"));
  await click(button("Measure speech locally"));
  const measure = ClientMessageSchema.parse(sent[2]);
  assert.ok(measure.kind === "check-performance-words" && measure.measureTiming && !measure.exception);
  assert.equal(measure.expectedHash, hash);
  assert.equal(measure.expectedTextHash, textHash);
  const timed = structuredClone(matched);
  timed.world!.productions[0]!.performanceWordChecks!.push({ ...saved, comparison, requestId: measure.requestId,
    speech: { startSec: .25, endSec: 1.5, engine: { id: "whisper.cpp/dtw-word-boundaries-v1", version: "1", model: "test" } } });
  await act(async () => { __setStateForTest(timed); });
  const speech = button("Cut frames 438–467");
  assert.ok(speech);
  assert.equal(find('[aria-label="Trimmed speech"]'), null);
  await click(speech);
  assert.equal(sent.length, 3, "jumping to a measured word changes no edit or approval");
  assert.ok(button("Approve animatic"));
  assert.equal(button("Measure speech locally"), undefined);
  const trimmed = structuredClone(timed);
  const cut = trimmed.world!.productions[0]!.timeline;
  assert.ok(cut?.status === "ready");
  const clip = cut.timeline.tracks.find(track => track.id === "tr_dialogue")!.clips[0]!;
  assert.ok(clip.source.kind === "performance");
  clip.durationFrames = 35;
  clip.source.timing.sourceRange = { inSec: 0, outSec: 35 / cut.timeline.frameRate };
  await act(async () => { __setStateForTest(trimmed); });
  const warning = find('[aria-label="Trimmed speech"]');
  assert.equal(warning.closest("details"), null);
  assert.match(warning.textContent!, /Listen, Bray.*Speech ends after this cue.*Extend the cue/);
  assert.ok(button("Approve animatic"));
  await click(button("Go to Cut frame 466"));
  const playhead = () => find('[aria-label="Playhead"]').getAttribute("aria-valuetext");
  assert.equal(playhead(), "00:00:19:10");
  await click(button("Review cue at frame 432"));
  assert.equal(playhead(), "00:00:18:00");
  await act(async () => { __setStateForTest(timed); });
  assert.equal(find('[aria-label="Trimmed speech"]'), null);
  assert.equal(sent.length, 3);
});

it("shows the pending effect at the affected Cut frames and seeks without changing the edit (#3823)", async t => {
  const oldRequest = globalThis.requestAnimationFrame, oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  t.after(async () => {
    await act(async () => { root?.unmount(); });
    root = null;
    globalThis.requestAnimationFrame = oldRequest;
    globalThis.cancelAnimationFrame = oldCancel;
  });
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected a saved scene");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    const rain = defaultEffectClip({ id: "cl_rain", lineageId: "ef_rain", preset: "rain", seed: 4,
      startFrame: 432, durationFrames: 6, target: { kind: "visual-clip", clipId: "cl_gone" } });
    const snow = defaultEffectClip({ id: "cl_snow", lineageId: "ef_snow", preset: "snow", seed: 5,
      startFrame: 452, durationFrames: 1, target: { kind: "picture-track", trackId: "tr_gone" } });
    production.timeline.timeline.tracks.push({ id: "tr_weather", kind: "effect", name: "Weather",
      muted: false, order: 9, clips: [], effects: [rain, snow] });
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const review = find(".fy-taketiming__review");
  assert.match(review.textContent!, /Cut frames 432–437 · Rain.*Visual target/);
  assert.match(review.textContent!, /Cut frame 452 · Snow.*Visual target/);
  assert.doesNotMatch(review.textContent!, /Approve animatic|Build Take Score/);
  sent = [];
  await click(all(".fy-taketiming button").find(item => item.textContent === "Go to scene frame 12")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:18:00");
  assert.deepEqual(sent, []);
});

for (const size of [1360, 390]) it(`reviews unplaced shots and empty Picture frames together at ${size}px (#3823)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page) || production.timeline?.status !== "ready") throw new Error("Expected shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    page.shots.push({ ...page.shots[1]!, number: 42, id: "sh_42", title: "Missing angle" });
    const guide = production.timeline.timeline.tracks.find(track => track.id === "tr_dialogue")!;
    guide.temporary = true;
    guide.muted = false;
    const picture = production.timeline.timeline.tracks.find(track => track.kind === "picture")!;
    picture.clips.find(clip => clip.id === "cl_12")!.durationFrames--;
    delete production.selections.sh_13;
  });
  const before = structuredClone(mounted!.world!.productions[0]!.timeline);
  sent = [];
  const phone = size === 390;
  await click(all(phone ? ".fy-cut-back .ui-btn" : ".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  if (phone) {
    const playhead = find('[aria-label="Playhead"]');
    await act(async () => {
      (props(playhead) as { onKeyDown(event: unknown): void }).onKeyDown({ ...press, currentTarget: playhead, key: "End" });
    });
    await click(all(".fy-cut-tools button").find(item => item.textContent === "Details")!);
  }
  await click(find(".fy-taketiming button"));
  const timing = find(".fy-taketiming");
  assert.match(timing.textContent!, /Shot 42.*not on Picture/);
  assert.match(timing.textContent!, /Temporary sound.*Go to Cut frames 480–539/);
  assert.match(find('[aria-label="Shot placement"] a').getAttribute("href")!, /\/scenes\/sc_04\/shots\/sh_42$/);
  assert.match(timing.textContent!, /Cut frames 516–659/);
  assert.doesNotMatch(timing.textContent!, /Approve animatic|Build Take Score/);
  await click(all(".fy-taketiming button").find(btn => btn.textContent === "Go to Cut frame 515")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:11");
  await click(all(".fy-taketiming button").find(btn => btn.textContent === "Review scene layout")!);
  const dialog = all('[role="dialog"]').find(item => item.textContent!.includes("Apply layout"))!;
  assert.match(dialog.textContent!, /Shot 42/);
  const buttons = [...dialog.querySelectorAll("button")];
  assert.equal(buttons.find(item => item.textContent === "Apply layout")!.disabled, false);
  await click(buttons.find(item => item.textContent === "Cancel")!);
  assert.deepEqual(sent, []);
  assert.deepEqual(mounted!.world!.productions[0]!.timeline, before);
});

it("watches and exports only the saved scene when an earlier recording is missing (#3823, #3828)", async () => {
  await mountQuietScene(state => {
    const saved = state.world!.productions[0]!.timeline;
    assert.ok(saved?.status === "ready");
    const earlier = saved.timeline.tracks.find(track => track.kind === "picture")!.clips[0]!;
    assert.ok(earlier.source.kind === "shot" && earlier.startFrame < 420);
    const guide = saved.timeline.tracks.find(track => track.id === "tr_dialogue")!;
    guide.muted = false;
    guide.clips = [{ id: "cl_missing", startFrame: earlier.startFrame, durationFrames: 12, sourceInFrames: 0,
      source: { kind: "performance", performanceId: "pf_" + ulid(), shotId: earlier.source.shotId, label: "Earlier",
        sourceHash: "sha256:" + "4".repeat(64), leadInSec: 0,
        timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } } }];
  });
  sent = [];
  assert.match(find(".fy-cuttimeline-error").textContent!, /recording is missing/);
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const watch = all(".fy-taketiming button").find(item => item.textContent === "Watch saved Cut");
  assert.ok(watch);
  await click(watch);
  await act(async () => { await import("../src/screens/scene-workspace/saved-scene-preview.js"); });
  const position = find('[aria-label="Frame in saved scene"]');
  assert.equal(position.getAttribute("aria-valuetext"), "Scene frame 0 · Cut frame 420");
  await click(all('[role="dialog"] button').find(item => item.textContent === "Shot 13")!);
  assert.equal(position.getAttribute("aria-valuetext"), "Scene frame 96 · Cut frame 516");
  await click(all('[role="dialog"] button').find(item => item.textContent === "Close")!);
  assert.match(find(".fy-taketiming").textContent!, /Approve animatic/);
  const open = all(".fy-cuthead .ui-btn").find(item => item.textContent === "Export scene");
  assert.ok(open && !open.hasAttribute("disabled"));
  assert.match(find(".fy-cuttimeline-error").textContent!, /Whole film.*recording is missing/);
  await click(open);
  assert.match(find(".fy-exsheet__blocker").textContent!, /Whole film.*recording is missing/);
  assert.ok(find(".fy-exsheet__foot [data-primary]").hasAttribute("disabled"));
  const action = find('[aria-label="Export open scene"] button');
  assert.ok(action && !action.hasAttribute("disabled"));
  assert.deepEqual(sent, []);
  await click(action);
  assert.equal(sent.length, 1);
  const request = ClientMessageSchema.parse(sent[0]);
  assert.ok(request.kind === "export-cut");
  assert.deepEqual(request.range, { startFrame: 420, endFrame: 1608 });
  assert.equal(request.episodeId, undefined);

  // A new snapshot can put the missing reading inside the scene while the sheet is open.
  const next = structuredClone(mounted!);
  const saved = next.world!.productions[0]!.timeline;
  assert.ok(saved?.status === "ready");
  const missing = saved.timeline.tracks.find(track => track.id === "tr_dialogue")!.clips[0]!;
  assert.ok(missing.source.kind === "performance");
  missing.source.shotId = "sh_12";
  missing.startFrame = 420;
  saved.timeline.revision++;
  await act(async () => __setStateForTest(next));
  assert.match(find('[aria-label="Export open scene"]').textContent!, /recording is missing/);
  assert.equal(find('[aria-label="Export open scene"] button'), null);
  assert.ok(find(".fy-exsheet__foot [data-primary]").hasAttribute("disabled"));
  assert.equal(sent.length, 1);
});

it("keeps a hole in Picture reachable when a crossing read blocks preview and export (#3823)", async () => {
  await mountQuietScene();
  const next = structuredClone(mounted!);
  const film = next.world!.productions[0]!;
  if (film.timeline?.status !== "ready") throw new Error("Expected a saved Cut.");
  const tracks = film.timeline.timeline.tracks;
  const picture = tracks.find(track => track.kind === "picture")!;
  const guide = tracks.find(track => track.id === "tr_dialogue")!;
  picture.clips.find(clip => clip.id === "cl_12")!.durationFrames--;
  const id = "pf_" + ulid(), hash = await animaticDigest("crossing read");
  film.performances.push({ id, file: "read.wav", kind: "scratch",
    target: { sceneId: "sc_04", sceneVersion: 1, productionId: film.meta.id, authoredTextHash: hash, shotId: "sh_12", speakerSheetId: "maren-kest" },
    provenance: { outputHash: hash, outputTechnical: { durationSec: 4, sampleRateHz: 48000 } } } as typeof film.performances[number]);
  guide.muted = false;
  guide.temporary = true;
  guide.clips = [{ ...guide.clips[0]!, role: "dialogue", startFrame: 420, durationFrames: 96, sourceInFrames: 0,
    source: { kind: "performance", performanceId: id, shotId: "sh_12", label: "Listen.", sourceHash: hash,
      leadInSec: 0, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "across-cuts" } } } }];
  await act(async () => __setStateForTest(next));
  sent = [];
  assert.match(find(".fy-cuttimeline-error").textContent!, /Preview and export unavailable.*Cut frame 515 · .*continuous Picture/);
  const header = all(".fy-cuthead .ui-btn");
  assert.ok(header.find(item => item.textContent === "Export film")?.hasAttribute("disabled"));
  const toggle = header.find(item => item.textContent === "Animatic");
  assert.ok(toggle);
  await click(toggle);
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  await click(find(".fy-taketiming button"));
  assert.match(find('[aria-label="Shot placement"]').textContent!, /continuous Picture.*Go to Cut frame 515.*Review scene layout/);
  assert.doesNotMatch(find(".fy-taketiming").textContent!, /Approve animatic|Build Take Score|Temporary sound/);
  await click(all(".fy-taketiming button").find(item => item.textContent === "Go to Cut frame 515")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:11");
  assert.deepEqual(sent, []);
});

for (const size of [1360, 390]) it(`draws only the requested missing shot from the Cut at ${size}px (#3821, #3823)`, async t => {
  width = dom.window.innerWidth = size;
  t.after(() => { width = dom.window.innerWidth = 1360; });
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    page.shots.find(shot => shot.number === 13)!.description = "Two people waiting at the ferry kiosk.";
    delete production.selections.sh_12;
    delete production.selections.sh_13;
  });
  const before = structuredClone(mounted!.world!.productions[0]!);
  sent = [];
  const phone = size === 390;
  await click(all(phone ? ".fy-cut-back .ui-btn" : ".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  if (phone) {
    const playhead = find('[aria-label="Playhead"]');
    await act(async () => {
      (props(playhead) as { onKeyDown(event: unknown): void }).onKeyDown({ ...press, currentTarget: playhead, key: "End" });
    });
    await click(all(".fy-cut-tools button").find(item => item.textContent === "Details")!);
  }
  await click(find(".fy-taketiming button"));
  const list = find('[aria-label="Missing pictures"]');
  assert.match(list.textContent!, /Cut frames 420–515/);
  assert.match(list.textContent!, /Cut frames 516–659/);
  assert.match(list.querySelectorAll("a")[1]!.getAttribute("href")!, /\/scenes\/sc_04\/shots\/sh_13$/);
  assert.doesNotMatch(find(".fy-taketiming").textContent!, /Approve animatic|Build Take Score/);
  await click(list.querySelector("button")!);
  assert.deepEqual(sent, []);
  const draw = all('[aria-label="Missing pictures"] button').find(item => item.textContent === "Draw shot 13");
  assert.ok(draw);
  await click(draw);
  const button = (label: string) => all(".fy-swgen button").find(item => item.textContent === label)!;
  assert.match(find(".fy-swgen h2").textContent!, /Draw shot 13/);
  assert.equal((props(find('[aria-label="Shot blocking"]')) as { value: string }).value, "Two people waiting at the ferry kiosk.");
  assert.ok(!button("Review prompt and price").hasAttribute("disabled"));
  assert.deepEqual(sent, [], "opening the draft does not request a quote");
  await click(button("Cancel"));
  assert.equal(find(".fy-swgen"), null);
  await click(draw);
  const blocking = find('[aria-label="Shot blocking"]') as HTMLTextAreaElement;
  await act(async () => {
    blocking.value = "Two people at a table.";
    blocking.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  assert.deepEqual(sent, [], "no automatic photo or drawing quote");
  await click(button("Review prompt and price"));
  assert.equal(sent.length, 1);
  const quote = ClientMessageSchema.parse(sent[0]);
  assert.ok(quote.kind === "frame-run-quote" && quote.sceneId === "sc_04" && quote.shotId === "sh_13");
  assert.equal(quote.pencilLayout, blocking.value);
  await click(button("Cancel"));
  assert.equal(sent.length, 1, "no generation or Cut command");
  assert.equal(list.querySelectorAll("li").length, 2);
  const choose = all('[aria-label="Missing pictures"] button').find(item => item.textContent === "Import picture for shot 13");
  assert.ok(choose);
  await click(choose);
  assert.equal(sent.length, 2);
  const upload = ClientMessageSchema.parse(sent[1]);
  assert.ok(upload.kind === "import-shot-frame");
  assert.deepEqual(upload, { kind: "import-shot-frame", requestId: upload.requestId, productionId: before.meta.id,
    worldId: mounted!.world!.meta.worldId, shotId: "sh_13",
    emptySlot: { sceneId: "sc_04", sceneVersion: before.scenes.find(scene => scene.id === "sc_04")!.version } });
  assert.deepEqual(mounted!.world!.productions[0], before);
});

async function mountApprovedScene(prepare?: (state: ClientState) => void) {
  const { capture, decision, digest } = await mountQuietScene(prepare);
  const next = structuredClone(mounted!);
  const production = next.world!.productions[0]!;
  production.animaticApprovals = [{ format: 1, requestId: ulid(), sceneId: "sc_04", productionId: production.meta.id,
    sceneVersion: capture.range.sceneVersion, revision: capture.range.plan.revision!, approvedAt: new Date().toISOString(),
    digest, snapshot: decision.snapshot, media: capture.range.slots.map(slot => {
      const id = sha256Hex(slot.path);
      return { path: slot.path, hash: "sha256:" + id, file: id + (slot.still ? ".png" : ".mp4") };
    }) }];
  return { next, capture, production };
}

it("matches a missing picture to the same approved frame after an earlier scene moves (#3823)", async () => {
  const { next, production, capture } = await mountApprovedScene();
  assert.equal(capture.range.startFrame, 420);
  const saved = production.animaticApprovals![0]!;
  const missingPath = capture.range.slots.find(slot => slot.shotId === "sh_13")!.path;
  const copy = saved.media.find(item => item.path === missingPath)!;
  copy.hash = await animaticDigest(missingPath);
  copy.file = copy.hash.slice(7) + ".mp4";
  if (production.timeline?.status !== "ready") assert.fail("Expected saved Cut");
  production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, [
    { kind: "ripple", atFrame: 420, deltaFrames: 37 },
  ]);
  delete production.selections.sh_13;
  const before = structuredClone(production.timeline);
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const missing = find('[aria-label="Missing pictures"]');
  assert.match(missing.textContent!, /Cut frames 553–696/);
  await click(missing.querySelector("button")!);
  const compare = props(find('[aria-label="Compare approved animatic"]')) as { onChange(event: unknown): void };
  await act(async () => compare.onChange({ target: { value: saved.requestId } }));
  const match = all(".fy-taketiming button").find(item => item.textContent === "Match Cut frame")!;
  assert.equal(match.hasAttribute("disabled"), false);
  await click(match);
  assert.ok(all(".fy-taketiming__review span").some(item => item.textContent === "Approved frame 96"));
  const picture = find(".fy-taketiming__baseline video") as HTMLVideoElement;
  assert.ok(picture.src.endsWith("animatics/" + copy.file));
  assert.doesNotMatch(find(".fy-taketiming").textContent!, /Approve animatic|Build Take Score/);
  assert.deepEqual(production.timeline, before);
  assert.deepEqual(sent, []);
});

it("reports an absent approved sound instead of playing the comparison silently (#3823)", async () => {
  const { next, production } = await mountApprovedScene();
  const saved = production.animaticApprovals![0]!;
  const snapshot = JSON.parse(saved.snapshot);
  snapshot.plan.audio.push({ clipId: "cl_room", path: "artifacts/room.wav", startSec: 0, endSec: 1,
    gainDb: 0, role: "ambience", sourceInSec: 0 });
  saved.snapshot = JSON.stringify(snapshot);
  saved.digest = await animaticDigest(saved.snapshot);
  await act(async () => { __setStateForTest(next); });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const compare = props(find('[aria-label="Compare approved animatic"]')) as { onChange(event: unknown): void };
  await act(async () => compare.onChange({ target: { value: saved.requestId } }));
  const button = (text: string) => all(".fy-taketiming button").find(item => item.textContent === text)!;
  assert.match(find(".fy-taketiming__review").textContent!, /Approved sound unavailable/);
  assert.equal(button("Play approval").hasAttribute("disabled"), true);
  assert.equal(button("Match Cut frame").hasAttribute("disabled"), false);
});

it("locates an adaptation suggestion on the linked shot without adding an approval issue (#3818)", async () => {
  const { next, production } = await mountApprovedScene();
  const page = production.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in page)) throw new Error("Expected a saved scene.");
  const text = "What about the invitation?";
  page.source = [{ chapter: "ebb", hash: await animaticDigest("Ebb") }];
  page.script = { blocks: [{ id: "blk_ask", kind: "dialogue", speaker: "maren", text }] };
  page.shots[1]!.covers = [{ blockId: "blk_ask", textDigest: await animaticDigest(text) }];
  production.adaptation = showPassage("The invitation");
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const note = all(".fy-taketiming__review p").find(p => p.textContent?.includes("earlier shot"))!;
  assert.match(note.textContent!, /The invitation.*What about the invitation/);
  assert.doesNotMatch(find('[aria-label="Animatic checks"]').textContent!, /earlier shot/);
  assert.match(note.querySelector("a")!.getAttribute("href")!, /scenes\/sc_04\?view=score/);
  await click(note.querySelector("button")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:12");
  assert.deepEqual(sent, []);
});

it("compares a saved action with the new line even before the new speaker has a reading (#3818, #3823)", async () => {
  const { next, capture, production } = await mountApprovedScene();
  const page = production.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in page)) throw new Error("Expected a saved scene.");
  const id = "blk_box";
  page.script = { blocks: [{ id, kind: "action", text: "The box stays shut." }] };
  page.shots[1]!.covers = [{ blockId: id, textDigest: await animaticDigest("The box stays shut.") }];
  const saved = animaticDecision(production, capture.range);
  if (!saved.ok) throw new Error(saved.reason);
  const record = production.animaticApprovals![0]!;
  record.snapshot = saved.snapshot;
  record.digest = await animaticDigest(record.snapshot);
  page.script.blocks[0] = { id, kind: "dialogue", speaker: "maren", text: "Open the box." };
  page.version = capture.range.sceneVersion + 1;
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const changes = all('[aria-label="Screenplay changes"] li');
  assert.equal(changes.length, 1);
  assert.match(changes[0]!.textContent!, /Approved · 1 · Action.*The box stays shut.*Now · 1 · Maren.*Open the box.*Shot 13.*516/i);
  assert.match(find('[aria-label="Screenplay changes"]').closest("details")!.querySelector("a")!.getAttribute("href")!, /scenes\/sc_04\?view=score/);
  await click(changes[0]!.querySelector("button")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:12");
  assert.equal(record.snapshot, saved.snapshot);
  assert.deepEqual(sent, []);
});

it("compares moved picture cuts on scene time and seeks on film time before reapproval (#3823)", async () => {
  const { next, capture, production } = await mountApprovedScene();
  if (production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
  const track = production.timeline.timeline.tracks.find(item => item.kind === "picture")!;
  const [first, second] = capture.range.slots.map(slot => track.clips.find(clip => clip.id === slot.clipId)!);
  first!.durationFrames -= 6;
  second!.startFrame -= 6;
  second!.durationFrames += 6;
  production.timeline.timeline.revision++;
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const changes = all('[aria-label="Picture changes"] li');
  assert.equal(changes.length, 2);
  assert.match(changes[0]!.textContent!, /Approved · Shot 12.*Scene frames 0–95.*Now · Shot 12.*Scene frames 0–89/);
  assert.match(changes[1]!.textContent!, /Scene frames 96–239.*Scene frames 90–239.*Go to Cut frame 510/);
  await click(changes[1]!.querySelector("button")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:06");
  assert.deepEqual(sent, []);
});

it("checks one separated recording once and rejects speech, silent playback, skips and changed bytes (#3828)", async t => {
  const { next, capture, production } = await mountApprovedScene();
  if (production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
  const timeline = production.timeline.timeline;
  const id = "ar_" + ulid();
  const hash = "sha256:" + sha256Hex("effect");
  const stem = { ...next.world!.artifacts[0]!, id, kind: "audio" as const, file: "effect.wav", hash: hash.slice(0, 23),
    production: production.meta.id, mediaInfo: { durationSec: 1, hasAudio: true, audioSampleRateHz: 48000 },
    generation: { source: "stem" as const, name: "Latch", kept: "effects" as const, productionId: production.meta.id,
      from: { kind: "artifact" as const, artifactId: next.world!.artifacts[0]!.id }, inSec: 0, durationSec: 1,
      prompt: "Split", provider: "test", model: "test", estimatedMicroUsd: 0, costMicroUsd: 0 } };
  next.world!.artifacts.push(stem);
  timeline.tracks.push({ id: "tr_latch", name: "Latch", order: 20, kind: "audio", muted: false, temporary: true,
    clips: [66, 90].map(at => ({ id: `cl_latch${at}` as const, startFrame: capture.range.startFrame + at, durationFrames: 12,
      sourceInFrames: 0, source: { kind: "artifact" as const, artifactId: id, label: "Latch" }, gainDb: -6 })) });
  timeline.revision++;
  let bytes = "changed";
  t.mock.method(globalThis, "fetch", async () => new Response(bytes));
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const button = (name: string) => all(".fy-taketiming button").find(item => item.textContent === name)!;
  assert.match(find(".fy-taketiming").textContent!, /Temporary sound · 2 clips.*Latch/);
  for (const at of [66, 90]) {
    const first = capture.range.startFrame + at;
    assert.ok(button(`Latch · Go to Cut frames ${first}–${first + 11}`));
  }
  assert.equal(all(".fy-taketiming button").filter(item => item.textContent === "Listen alone").length, 1);
  assert.ok(button("Approve animatic").hasAttribute("disabled"));
  await click(button("Listen alone"));
  assert.match((await waitForAudition(".fy-taketiming fieldset [role=alert]")).textContent!, /Cannot verify/);
  await click(button("Close audition"));
  bytes = "effect";
  const play = async (label: string) => {
    await click(button(label));
    return hearRecording("Separated sound");
  };
  await play("Listen alone");
  const compare = (value: string) => act(async () => {
    (props(find('[aria-label="Compare approved animatic"]')) as { onChange(event: unknown): void }).onChange({ target: { value } });
  });
  await compare(production.animaticApprovals![0]!.requestId);
  assert.equal(find('audio[aria-label="Separated sound"]'), null);
  assert.match(find(".fy-taketiming fieldset").textContent!, /Close the approval comparison/);
  await compare("");
  await click(button("Close audition"));
  const first = await play("Listen alone");
  await first("onPlay", true);
  await first("onEnded");
  assert.ok(button("No speech heard").hasAttribute("disabled"));
  await first("onPlay");
  await first("onSeeking");
  await first("onEnded");
  assert.ok(button("No speech heard").hasAttribute("disabled"));
  await click(button("I hear speech"));
  assert.match(find(".fy-taketiming fieldset").textContent!, /Mute the track or remove/);
  assert.ok(button("Approve animatic").hasAttribute("disabled"));
  const again = await play("Listen again");
  await again("onPlay");
  await again("onEnded");
  assert.ok(!button("No speech heard").hasAttribute("disabled"));
  await click(button("No speech heard"));
  assert.deepEqual(sent, []);
  assert.ok(!button("Approve animatic").hasAttribute("disabled"));
  await act(async () => { await props(button("Approve animatic")).onClick!({}); });
  const message = ClientMessageSchema.parse(sent[0]);
  assert.ok(message.kind === "approve-animatic");
  assert.deepEqual(message.speechFree, [{ artifactId: id, hash }]);
});

it("jumps to new sound on the film clock and shows only the changed mix settings (#3823)", async () => {
  const { next, capture, production } = await mountApprovedScene();
  if (production.timeline?.status !== "ready") throw new Error("Expected a saved scene.");
  const timeline = production.timeline.timeline;
  const id = "ar_" + ulid();
  next.world!.artifacts.push({ ...next.world!.artifacts[0]!, id, kind: "audio", file: "latch.wav",
    production: production.meta.id, mediaInfo: { durationSec: 1, hasAudio: true, audioSampleRateHz: 48000 } });
  timeline.tracks.push({ id: "tr_latch", name: "Latch", order: 20, kind: "audio", muted: false, clips: [
    { id: "cl_latch", startFrame: capture.range.startFrame + 66, durationFrames: 12, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: id, label: "Latch" }, gainDb: -6 },
  ] });
  timeline.mix.speechFirst = !timeline.mix.speechFirst;
  timeline.revision++;
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  assert.equal(all('[aria-label="Picture changes"]').length, 0);
  const list = find('[aria-label="Sound changes"]');
  assert.match(list.textContent!, /Added.*Latch.*Scene frames 66–77.*-6 dB.*Go to Cut frame 486/);
  assert.match(list.textContent!, /Speech first.*(On → Off|Off → On)/);
  assert.doesNotMatch(list.textContent!, /Limiter|Release/);
  await click(list.querySelector("button")!);
  assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:20:06");
  assert.deepEqual(sent, []);
});

it("opens Arke’s exact group in Takes and refuses a changed request before pricing (#3829)", async () => {
  const { next, production, capture } = await mountApprovedScene(state => {
    const drawing = rehearsalDrawing(state);
    state.world!.productions[0]!.selections.sh_13 = { trimInSec: 0, startFrameArtifactId: drawing.id };
  });
  const { worldId } = next.world!.meta;
  const { requestId: approvalId } = production.animaticApprovals![0]!;
  const { clipId, shotId, startFrame, endFrame } = capture.range.slots[1]!;
  const durationFrames = endFrame - startFrame;
  const proposal = { kind: "score", productionId: production.meta.id, sceneId: "sc_04", approvalId,
    resolution: 480, sound: "local-master", clipIds: [clipId] } as const;
  const request = TakeRequestSchema.parse({ approvalId, approvalDigest: production.animaticApprovals![0]!.digest,
    productionId: production.meta.id, sceneId: proposal.sceneId, provider: "Topview", model: "HappyWan",
    endpoint: "/v1/common_task/omni_reference/task/submit", omniReferenceTaskType: "auto", generatingCount: 1,
    resolution: 480, aspectRatio: "16:9", frameRate: 24, durationFrames, ...happyWanEstimate(durationFrames, 24, 480),
    prompt: "Only the reply.", sound: proposal.sound, inputImages: [], inputAudios: [],
    pieces: [{ clipId, shotId, startFrame, endFrame, takeStart: 0, takeEnd: durationFrames, sceneStart: startFrame - capture.range.startFrame }] });
  const digest = "sha256:" + sha256Hex(takeRequestMaterial(request));
  for (const expected of [digest, "sha256:" + "a".repeat(64)]) {
    const workspace = WorldChatWorkspaceSchema.parse({ conversationId: newId("cv"), status: "open", points: [], messages: [
      { id: newId("msg"), role: "studio", createdAt: new Date().toISOString(), text: "The reply is ready for review.",
        receipts: [], filmReview: { ...proposal, digest: expected } },
    ] });
    await act(async () => {
      __setStateForTest(next);
      root!.render(<MemoryRouter key={expected} initialEntries={["/w/" + worldId + "/p/saltlight/scenes/sc_04"]}>
        <ConversationTranscript workspace={workspace} running={false} progress={null} failure={null} canRetry />
        <App />
      </MemoryRouter>);
    });
    sent = [];
    await click(all("button").find(b => b.textContent === "Review Take Score · 480p")!);
    const checks = sent.filter(m => m.kind === "inspect-take-score");
    assert.equal(checks.length, 1);
    const cmd = checks[0]!;
    assert.deepEqual(cmd.clipIds, [clipId]);
    assert.equal(cmd.resolution, 480);
    assert.equal(cmd.sound, proposal.sound);
    assert.equal(cmd.approvalId, approvalId);
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId,
      productionId: production.meta.id, requestId: cmd.requestId, result: { ok: true, request, digest } }));
    const panel = find('[aria-label="Take Score request"]');
    if (expected === digest) {
      assert.match(panel.textContent!, /Only the reply/);
      // Reopening the same reply after changing groups must restore its selection and recheck.
      await act(async () => { all('[aria-label="Shots in this take"] input')[0]!.click(); });
      await click(all("button").find(b => b.textContent === "Review Take Score · 480p")!);
      const repeated = sent.filter(m => m.kind === "inspect-take-score");
      assert.equal(repeated.length, 2);
      assert.deepEqual(repeated[1]!.clipIds, [clipId]);
      assert.notEqual(repeated[1]!.requestId, cmd.requestId);
    } else {
      assert.match(panel.textContent!, /changed since Arke/);
      assert.doesNotMatch(panel.textContent!, /Only the reply|Check live price/);
    }
    assert.ok(sent.every(m => !/topview|approve|generate|quote/.test(m.kind)));
  }
});

it("compares two drafts separately after scene reapproval without carrying over consent (#3824)", async () => {
  const { next, production, capture } = await mountApprovedScene(state => {
    const board = rehearsalDrawing(state);
    state.world!.productions[0]!.selections.sh_13 = { trimInSec: 0, startFrameArtifactId: board.id };
  });
  const prior = production.animaticApprovals![0]!;
  await act(async () => __setStateForTest(next));
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const toggle = (i: number) => act(async () => { all('[aria-label="Shots in this take"] input')[i]!.click(); });
  const build = async (i: number, prompt: string, approval = prior) => {
    await click(all(".fy-taketiming button").find(item => item.textContent === "Build Take Score")!);
    const cmd = ClientMessageSchema.parse(sent.at(-1));
    const slot = capture.range.slots[i]!;
    assert.ok(cmd.kind === "inspect-take-score");
    assert.deepEqual(cmd.clipIds, [slot.clipId]);
    assert.equal(cmd.approvalId, approval.requestId);
    const { worldId, productionId, sceneId, requestId, resolution, sound } = cmd;
    const { clipId, shotId, startFrame, endFrame } = slot;
    const durationFrames = endFrame - startFrame;
    const request = TakeRequestSchema.parse({ productionId, sceneId, approvalId: approval.requestId, approvalDigest: approval.digest,
      provider: "Topview", endpoint: "/v1/common_task/omni_reference/task/submit", model: "HappyWan",
      omniReferenceTaskType: "auto", generatingCount: 1, resolution, aspectRatio: "16:9", frameRate: 24,
      durationFrames, ...happyWanEstimate(durationFrames, 24, resolution), prompt, sound,
      inputImages: [], inputAudios: [], pieces: [{ clipId, shotId, startFrame, endFrame,
        takeStart: 0, takeEnd: durationFrames, sceneStart: startFrame - capture.range.startFrame }] });
    const digest = "sha256:" + sha256Hex(takeRequestMaterial(request));
    await act(async () => emitEvent({ type: "take-score.result", at: new Date().toISOString(), worldId, productionId,
      requestId, result: { ok: true, request, digest } }));
    return request;
  };
  sent = [];
  await toggle(1);
  await build(0, "First question.");
  await toggle(1);
  await toggle(0);
  const size = find('[aria-label="Take Score request"] select');
  await act(async () => (props(size) as { onChange(e: unknown): void }).onChange({ target: { value: "480" } }));
  const reply = await build(1, "A reply.");
  const changed = structuredClone(next);
  const revised = changed.world!.productions[0]!;
  const page = revised.scenes.find(item => item.id === prior.sceneId)!;
  if (!("shots" in page)) throw new Error("Expected a shot fixture.");
  page.shots[0]!.description = "A different question.";
  await act(async () => __setStateForTest(changed));
  assert.equal(find('[aria-label="Take Score request"]'), null);
  const range = captureAnimaticRange(revised, changed.world!.artifacts, prior.sceneId);
  assert.ok(range.ok);
  const decision = animaticDecision(revised, range.range);
  assert.ok(decision.ok);
  const latest = { ...prior, requestId: ulid(), snapshot: decision.snapshot, digest: await animaticDigest(decision.snapshot) };
  const updated = structuredClone(changed);
  updated.world!.productions[0]!.animaticApprovals!.push(latest);
  await act(async () => __setStateForTest(updated));
  assert.equal(find('[aria-label="Topview approval"]'), null);
  const same = await build(1, "A reply.", latest);
  assert.equal(same.resolution, reply.resolution);
  const text = () => find('[aria-label="Take Score request"]').textContent!;
  assert.match(text(), /Scene approved again. Take inputs unchanged/);
  assert.doesNotMatch(text(), /First question/);
  await toggle(0);
  await toggle(1);
  await build(0, "Second question.", latest);
  assert.match(text(), /Generation prompt changed.*First question/);
  assert.doesNotMatch(text(), /Take inputs unchanged|A reply/);
  assert.deepEqual(sent.map(msg => msg.kind), Array(4).fill("inspect-take-score"));
});

it("shows outstanding orders and their current Cut frames before reapproval without sending another request (#3823)", async () => {
  const { next, production } = await mountApprovedScene();
  const world = next.world!;
  const now = new Date().toISOString();
  const job = jobSummary(JobSchema.parse({
    id: "jb_" + ulid(), idempotencyKey: ulid(), worldId: world.meta.worldId, productionId: production.meta.id,
    provider: "topview", model: "topview-happywan", capability: "video", estimatedMicroUsd: 100,
    status: "running", createdAt: now, updatedAt: now, target: { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13"] },
    params: { provenance: { sceneId: "sc_04" }, prompt: "private text", topviewDecision: { request: {} } },
  }));
  assert.equal(job.params.topviewDecision, undefined);
  const uncertain = { ...job, id: "jb_" + ulid(), status: "cancelled" as const, cancellationUncertain: true };
  next.app.jobs = [job, uncertain, { ...job, id: "jb_" + ulid(), worldId: ulid() },
    { ...job, id: "jb_" + ulid(), productionId: "other" },
    { ...job, id: "jb_" + ulid(), params: { provenance: { sceneId: "sc_05" } } },
    { ...job, id: "jb_" + ulid(), status: "succeeded" }];
  await act(async () => __setStateForTest(next));
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const list = '[aria-label="Pending scene takes"]';
  assert.equal(find(list), null, "the current approval is intact");
  sent = [];
  const changed = structuredClone(next);
  const page = changed.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in page)) throw new Error("Expected a shot fixture.");
  page.shots[0]!.description = "The box is closed.";
  await act(async () => __setStateForTest(changed));
  assert.deepEqual(all(list + " code").map(item => item.textContent), [job.id, uncertain.id]);
  assert.match(find(list).textContent!, /running.*Shot 12 · Current Cut frames 420–515.*Shot 13 · Current Cut frames 516–659.*Check outcome and charge/);
  assert.doesNotMatch(find(list).textContent!, /private text/);
  await act(async () => __setStateForTest({ ...changed, app: { ...changed.app, jobs: [{ ...job, status: "cancelled" }] } }));
  assert.equal(find(list), null);
  assert.deepEqual(sent, []);
});

it("follows only the ordered use of a repeated shot when it moves or disappears (#3823)", async () => {
  const { next, production, capture } = await mountApprovedScene();
  const worldId = next.world!.meta.worldId, productionId = production.meta.id, sceneId = "sc_04";
  const now = new Date().toISOString(), quoteId = ulid();
  const saved = production.animaticApprovals![0]!;
  const request = TakeRequestSchema.parse({ productionId, sceneId, approvalId: saved.requestId, approvalDigest: saved.digest,
    provider: "Topview", endpoint: "/v1/common_task/omni_reference/task/submit", model: "HappyWan",
    omniReferenceTaskType: "auto", generatingCount: 1, resolution: 720, aspectRatio: "16:9", frameRate: 24,
    durationFrames: 48, ...happyWanEstimate(48, 24, 720), prompt: "Private direction", sound: "mute-return-keep-master",
    inputImages: [], inputAudios: [], pieces: [{ clipId: "cl_second", shotId: "sh_12",
      startFrame: 468, endFrame: 516, takeStart: 0, takeEnd: 48, sceneStart: 48 }] });
  const digest = "sha256:" + sha256Hex(takeRequestMaterial(request));
  const order = JobSchema.parse({ id: "jb_" + ulid(), idempotencyKey: ulid(), worldId, productionId,
    provider: "topview", model: "topview-happywan", capability: "video", status: "running", createdAt: now, updatedAt: now,
    estimatedMicroUsd: 100000, target: { kind: "shot", id: "sh_12", coversShots: ["sh_12"] },
    params: { provenance: { sceneId }, prompt: request.prompt, topviewDecision: { request, approvedAt: now,
      quote: { id: quoteId, digest, payableMicros: 2000000, listMicros: 2000000, balanceMicros: 6000000, expiresAt: now, account: digest },
      approval: { kind: "approve-topview-take", requestId: ulid(), worldId, productionId, quoteId, digest, payableMicros: 2000000,
        budgetMicros: 2000000, microUsdPerCredit: 50000, allowUploadAndSpend: true, reviewedRightsAndLikenesses: true, acceptsUnreservedPrice: true } } } });
  const summary = JobSummarySchema.parse(jobSummary(order));
  assert.doesNotMatch(JSON.stringify(summary), /Private direction|inputImages|payableMicros/);
  assert.ok(order.params.topviewDecision);
  if (production.timeline?.status !== "ready") assert.fail("Expected a saved Cut");
  const original = structuredClone(production.timeline.timeline);
  production.timeline.timeline = applyTimelineCommands(original, [
    { kind: "split", clipId: TimelineClipIdSchema.parse(capture.range.slots[0]!.clipId), atFrame: 468, newClipId: "cl_second" },
    { kind: "ripple", atFrame: 420, deltaFrames: 37 },
  ]);
  next.app.jobs = [summary];
  await act(async () => __setStateForTest(next));
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const rows = () => all('[aria-label="Pending scene takes"] li p').map(item => item.textContent);
  assert.deepEqual(rows(), ["Shot 12 · Approved frames 468–515 · Current Cut frames 505–552"]);
  sent = [];
  const legacy = jobSummary({ ...order, params: { provenance: { sceneId } } });
  await act(async () => __setStateForTest({ ...next, app: { ...next.app, jobs: [legacy] } }));
  assert.deepEqual(rows(), ["sh_12 · Current range unavailable"], "the shot alone cannot identify a repeated use");
  const changed = structuredClone(next);
  const film = changed.world!.productions[0]!;
  film.timeline = { status: "ready", timeline: original };
  const scene = film.scenes.find(item => item.id === sceneId)!;
  if (!("shots" in scene)) assert.fail("Expected shots");
  scene.shots[0]!.description = "The gate is shut.";
  await act(async () => __setStateForTest(changed));
  assert.deepEqual(rows(), ["sh_12 · Approved frames 468–515 · Current range unavailable"]);
  assert.deepEqual(sent, []);
});

it("explains why a short excerpt needs a different guide before building the score (#3824)", async () => {
  const id = "pf_" + ulid(), hash = await animaticDigest("long recording");
  await mount("/cut?scene=sc_04", state => {
    season(state);
    rehearsalDrawing(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    assert.ok(production.timeline?.status === "ready");
    const track = production.timeline.timeline.tracks.find(item => item.id === "tr_dialogue")!;
    production.performances.push({ id, file: "read.wav", kind: "scratch",
      target: { sceneId: page.id, sceneVersion: 1, productionId: production.meta.id, authoredTextHash: hash, shotId: "sh_12", speakerSheetId: "maren-kest" },
      provenance: { outputHash: hash, outputTechnical: { durationSec: 46, sampleRateHz: 48000 } } } as typeof production.performances[number]);
    // A one-sample excerpt still needs the full recording as its guide.
    track.clips = [{ ...track.clips[0]!, role: "dialogue", startFrame: 432, durationFrames: 1, sourceInFrames: 48,
      source: { kind: "performance", performanceId: id, shotId: "sh_12", label: "Listen.", sourceHash: hash,
        leadInSec: .5, timing: { sourceRange: { inSec: 2, outSec: 2 + 1 / 48000 },
          postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } } }];
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  assert.match(find(".fy-taketiming").textContent!, /Each guide must be 2–45 seconds.*Each complete recording counts once/);
  assert.match(find(".fy-taketiming").textContent!, /dialogue · 0\.500000–0\.500021 s.*from 2\.000000 s · sample 96000/);
  assert.deepEqual(sent, []);
});

it("warns before rolling the cut past the selected reply and sends one edit without new audio (#3820)", async () => {
  const id = "pf_" + ulid(), hash = await animaticDigest("reply");
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    assert.ok(production.timeline?.status === "ready");
    const tracks = production.timeline.timeline.tracks;
    const incoming = tracks.flatMap(track => track.clips).find(clip => clip.id === "cl_13")!;
    const track = tracks.find(item => item.id === "tr_dialogue")!;
    production.takeMediaInfo["cut-take-12"]!.mediaInfo.durationSec = 4.25;
    production.performances.push({ id, file: "reply.wav", kind: "scratch",
      target: { sceneId: page.id, sceneVersion: 1, productionId: production.meta.id, authoredTextHash: hash, shotId: "sh_13", speakerSheetId: "maren-kest" },
      provenance: { outputHash: hash, outputTechnical: { durationSec: 2, sampleRateHz: 48000 } } } as typeof production.performances[number]);
    track.clips = [{ ...track.clips[0]!, role: "dialogue", startFrame: incoming.startFrame, durationFrames: 48, sourceInFrames: 0,
      source: { kind: "performance", performanceId: id, shotId: "sh_13", label: "Listen.", sourceHash: hash,
        leadInSec: 0, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } } }];
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  sent = [];
  const menu = find('[aria-label="Move a picture cut"]');
  const input = menu.querySelector("input")!;
  await act(async () => (props(input) as { onChange(e: unknown): void }).onChange({ target: { value: "102" } }));
  assert.match(menu.textContent!, /6 frames later.*previous shot.*after Undo/);
  assert.deepEqual(sent, []);
  await click(menu.querySelector("button")!);
  assert.equal(sent.length, 1);
  const message = ClientMessageSchema.parse(sent[0]);
  assert.ok(message.kind === "timeline-command");
  assert.deepEqual(message.commands, [
    { kind: "trim", clipId: "cl_13", edge: "start", deltaFrames: 6 },
    { kind: "trim", clipId: "cl_12", edge: "end", deltaFrames: 6 },
    { kind: "keep-dialogue-start", clipId: "cl_13" },
  ]);
});

it("previews a reaction six frames earlier and sends a single non-rippling edit (#3820)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const production = state.world!.productions[0]!;
    const page = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected shot fixture");
    page.shots = page.shots.filter(shot => shot.number >= 12);
    assert.ok(production.timeline?.status === "ready");
    const clips = production.timeline.timeline.tracks.flatMap(track => track.clips);
    clips.find(clip => clip.id === "cl_13")!.sourceInFrames = 6;
    production.takeMediaInfo["cut-take-13"]!.mediaInfo.durationSec = 6.25;
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  sent = [];
  const menu = find('[aria-label="Move a picture cut"]');
  assert.ok(menu);
  const input = menu.querySelector("input")!;
  const setFrame = async (value: string) => act(async () => {
    (props(input) as { onChange(e: unknown): void }).onChange({ target: { value } });
  });
  const apply = () => menu.querySelector("button")!;
  assert.equal(input.value, "96");
  await setFrame("89");
  assert.ok(apply().disabled);
  assert.match(menu.textContent!, /6 spare frames/);
  await setFrame("90");
  assert.match(menu.textContent!, /Shot 13.*96 → 90.*6 frames earlier.*Sound stays in place/);
  assert.deepEqual(sent, []);
  await click(apply());
  assert.equal(sent.length, 1);
  const message = ClientMessageSchema.parse(sent[0]);
  assert.ok(message.kind === "timeline-command");
  assert.deepEqual(message.commands, [
    { kind: "trim", clipId: "cl_12", edge: "end", deltaFrames: -6 },
    { kind: "trim", clipId: "cl_13", edge: "start", deltaFrames: -6 },
  ]);
});

it("previews a take and seeks in film time without rewriting the saved scene (#3824)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    const scene = production.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixture");
    // The layout fixture includes two shots of the preceding scene on this page.
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
    const pass = production.takes.find(take => take.id === "cut-take-13")!;
    pass.provider = "topview";
    pass.coversShots = ["sh_12", "sh_13"];
    production.takes.push({ ...pass, id: "selected-segment", coversShots: ["sh_13"], media: undefined,
      segment: { passTakeId: pass.id, inSec: 0, outSec: 6 } });
    production.selections.sh_13!.acceptedTakeId = "selected-segment";
  });
  const before = structuredClone(mounted!.world!.productions[0]!.timeline);
  sent = [];
  assert.equal(find(".fy-taketiming"), null);
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const panel = find(".fy-taketiming");
  assert.match(panel.textContent!, /240 frames · 10.000 s/);
  assert.match(panel.textContent!, /Take 96–239/);
  assert.match(panel.textContent!, /Maren · “Listen.” from 0.000 s/);
  const links = all('[aria-label="Shots in this take"] a');
  assert.match(links[0]!.getAttribute("href")!, /generate\?scene=sc_04&shot=sh_12&take=cut-take-12$/);
  assert.match(links[1]!.getAttribute("href")!, /generate\?scene=sc_04&shot=sh_13&take=selected-segment$/);
  assert.match(panel.textContent!, /Topview return/);
  assert.ok(!find('[aria-label="Suggested takes"]'));
  assert.match(panel.textContent!, /Timing only/);
  assert.doesNotMatch(panel.textContent!, /HappyWan would request/);
  await act(async () => { find('[aria-label="Shots in this take"] input[type="checkbox"]').click(); });
  assert.match(panel.textContent!, /144 frames · 6.000 s/);
  assert.match(panel.textContent!, /Take 0–143Scene 96–239/);
  await act(async () => { find('[aria-label="Shots in this take"] input[type="checkbox"]').click(); });
  assert.match(panel.textContent!, /240 frames · 10.000 s/);
  await click(find(".fy-taketiming__piece button"));
  assert.deepEqual(mounted!.world!.productions[0]!.timeline, before);
  assert.deepEqual(sent, []);
});

function rehearsalDrawing(state: ClientState) {
  const world = state.world!, production = world.productions[0]!;
  const board = { ...world.artifacts[0]!, id: "ar_01J8G0000000000000000000ZY", kind: "image" as const,
    file: "verse-board.png", production: production.meta.id };
  world.artifacts.push(board);
  production.selections.sh_12 = { trimInSec: 0, startFrameArtifactId: board.id };
  return board;
}

it("reviews one muted take against its drawing and cancels without changing the Cut (#3822)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    const previous = production.selections.sh_12!;
    const take = production.takes.find(item => item.id === previous.acceptedTakeId)!;
    take.mediaHash = "sha256:" + "a".repeat(64);
    rehearsalDrawing(state);
    production.selections.sh_12!.acceptedTakeId = take.id;
    if (production.timeline?.status !== "ready") assert.fail("Expected a saved Cut");
    production.timeline.timeline.tracks.find(track => track.kind === "picture")!.clips.find(clip => clip.id === "cl_12")!.audio = "mute";
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  await act(async () => { await import("../src/screens/editor-drawing-rehearsal.js"); });
  sent = [];
  const button = (label: string) => all(".fy-taketiming button").find(item => item.textContent === label)!;
  await click(button("Review drawing for shot 12"));
  assert.match(find('[aria-label="Review drawing"]').textContent!, /Undo restores the take and its trim/);
  await click(button("Cancel"));
  assert.equal(find('[aria-label="Review drawing"]'), null);
  await click(button("Review drawing for shot 12"));
  const next = structuredClone(mounted!);
  next.world!.productions[0]!.takes.find(item => item.id === "cut-take-12")!.mediaHash = "sha256:" + "b".repeat(64);
  await act(async () => { __setStateForTest(next); });
  assert.equal(find('[aria-label="Review drawing"]'), null);
  assert.equal(sent.length, 0);
  await click(button("Review drawing for shot 12"));
  await click(button("Rehearse with drawing"));
  const message = sent.find(item => item.kind === "timeline-command")!;
  assert.ok(ClientMessageSchema.safeParse(message).success);
  const edit = message.commands[0];
  assert.ok(edit?.kind === "choose-animatic-picture" && edit.picture === "drawing" && edit.clipId === "cl_12");
  assert.equal(edit.setAside?.sceneId, "sc_04");
});

it("reviews each selected drawing and sends one edit only for the current group (#3822)", async () => {
  await mount("/cut?scene=sc_04", state => {
    season(state);
    const production = state.world!.productions[0]!;
    if (production.timeline?.status !== "ready") assert.fail("Expected saved Cut");
    const picture = production.timeline.timeline.tracks.find(track => track.kind === "picture")!;
    const first = production.selections.sh_12!.acceptedTakeId;
    const board = rehearsalDrawing(state);
    production.selections.sh_12!.acceptedTakeId = first;
    const second = { ...board, id: "ar_01J8G0000000000000000000ZX", file: "reply.png" };
    state.world!.artifacts.push(second);
    production.selections.sh_13!.startFrameArtifactId = second.id;
    for (const number of [12, 13]) {
      production.takes.find(item => item.id === "cut-take-" + number)!.mediaHash = "sha256:" + "a".repeat(64);
      picture.clips.find(clip => clip.id === "cl_" + number)!.audio = "mute";
    }
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  await act(async () => { await import("../src/screens/editor-drawing-rehearsal.js"); });
  sent = [];
  const button = (label: string) => all(".fy-taketiming button").find(item => item.textContent === label)!;
  await click(button("Review drawings for 2 shots"));
  const review = () => find('[aria-label="Review drawings"]');
  assert.match(review().textContent!, /Shot 12 · Cut frames \d+–\d+/);
  assert.match(review().textContent!, /Shot 13 · Cut frames \d+–\d+/);
  await click(button("Cancel"));
  assert.equal(review(), null);
  await click(button("Review drawings for 2 shots"));
  const toggle = () => act(async () => { all('[aria-label="Shots in this take"] input')[1]!.click(); });
  await toggle();
  assert.equal(review(), null);
  assert.ok(button("Review drawing for shot 12"));
  await toggle();
  assert.equal(review(), null);
  assert.equal(sent.length, 0);
  await click(button("Review drawings for 2 shots"));
  await click(button("Rehearse with 2 drawings"));
  const edits = sent.filter(item => item.kind === "timeline-command");
  assert.equal(edits.length, 1);
  assert.ok(ClientMessageSchema.safeParse(edits[0]).success);
  assert.deepEqual(edits[0]!.commands.map(item => item.kind === "choose-animatic-picture" && item.clipId), ["cl_12", "cl_13"]);
  const missing = structuredClone(mounted!);
  missing.world!.productions[0]!.selections.sh_13!.startFrameArtifactId = null;
  await act(async () => { __setStateForTest(missing); });
  assert.equal(review(), null);
  assert.match(find(".fy-taketiming").textContent!, /Shot 13 · Choose a drawing/);
  assert.ok(button("Review drawing for shot 12"));
});

function rehearsalPictures(state: ClientState) {
  season(state);
  const world = state.world!, production = world.productions[0]!;
  production.meta.kind = "series";
  const board = rehearsalDrawing(state);
  const scene = production.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in scene)) throw new Error("Expected shot fixture");
  const stage = (number: number, id: string, file: string, durationSec: number) => {
    const shot = scene.shots.find(item => item.number === number)!;
    const movie = { ...board, id, file, kind: "video" as const,
      origin: { by: "system" as const, producedBy: "stage:" + shot.id },
      mediaInfo: { durationSec, frameRate: 30, hasAudio: false, width: 1280, height: 720 } };
    world.artifacts.push(movie);
    shot.staging = { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] };
    shot.staging.playblast = { artifactId: movie.id, version: 1, durationSec, aspect: "16:9",
      evaluatorVersion: STAGE_CAMERA_EVALUATOR_VERSION, sourceFingerprint: sha256Hex(stageSourceFingerprintInput(scene, shot, "16:9")) };
    production.selections[shot.id] = { trimInSec: 0 };
  };
  stage(13, "ar_01J8G0000000000000000000ZX", "rail.mp4", 6);
  return { board, stage, scene };
}

it("names the working pictures in Take Score timing and opens the matching Stage (#3822)", async () => {
  await mount("/cut?scene=sc_04", state => {
    rehearsalPictures(state);
    const scene = state.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixture");
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const group = '[aria-label="Shots in this take"]';
  const labels = all(group + " label");
  assert.match(labels[0]!.textContent!, /Drawing · Provisional/);
  assert.match(labels[1]!.textContent!, /Stage blockout · Provisional/);
  assert.deepEqual(labels.map(label => label.textContent!.includes("Awaiting final review")), [false, false, true, true]);
  assert.deepEqual(all(group + " a").map(link => link.getAttribute("aria-label")),
    ["Edit Stage for shot 13", "Watch in Takes for shot 14", "Watch in Takes for shot 15"]);
  assert.match(find(group + " a").getAttribute("href")!, /scenes\/sc_04\/shots\/sh_13\?view=stage$/);
  assert.deepEqual(sent, []);
});

for (const approved of ["drawing", "blockout"] as const) it(`matches the approved ${approved} one second into a changed Stage shot (#3822, #3823)`, async () => {
  const current = approved === "drawing" ? "blockout" : "drawing";
  const choice = (picture: "drawing" | "blockout"): TimelineClipCommand => ({ kind: "choose-animatic-picture",
    clipId: "cl_13", picture, drawingId: "ar_01J8G0000000000000000000ZY", blockoutId: "ar_01J8G0000000000000000000ZX" });
  const { next, production } = await mountApprovedScene(state => {
    const { board } = rehearsalPictures(state);
    const film = state.world!.productions[0]!;
    film.selections.sh_13!.startFrameArtifactId = board.id;
    if (film.timeline?.status !== "ready") assert.fail("Expected a saved Cut");
    if (approved === "blockout") film.timeline.timeline = applyTimelineCommands(film.timeline.timeline, [choice(approved)]);
  });
  const record = production.animaticApprovals![0]!;
  const before = structuredClone(record);
  if (production.timeline?.status !== "ready") assert.fail("Expected a saved Cut");
  production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, [choice(current)]);
  await act(async () => __setStateForTest(next));
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const changes = all('[aria-label="Picture changes"] li');
  assert.equal(changes.length, 1);
  assert.match(changes[0]!.textContent!, new RegExp(`Approved · Shot 13 · ${approved}.*Now · Shot 13 · ${current}`, "i"));
  assert.equal(find('[data-clip="cl_13"]').getAttribute("data-source"), current);
  assert.equal(all(".fy-taketiming button").some(item => item.textContent === "Build Take Score"), false);
  await click(changes[0]!.querySelector("button")!);
  const playhead = () => find('[aria-label="Playhead"]');
  await act(async () => {
    (props(playhead()) as { onKeyDown(event: unknown): void }).onKeyDown({ ...press, currentTarget: playhead(), key: "ArrowRight" });
  });
  assert.equal(playhead().getAttribute("aria-valuetext"), "00:00:22:12");
  await act(async () => {
    (props(find('[aria-label="Compare approved animatic"]')) as { onChange(event: unknown): void }).onChange({ target: { value: record.requestId } });
  });
  await click(all(".fy-taketiming button").find(item => item.textContent === "Match Cut frame")!);
  assert.equal(find(".fy-taketiming__baseline").nextElementSibling!.textContent, "Approved frame 120");
  const saved = record.media.find(item => item.path.endsWith(approved === "drawing" ? "verse-board.png" : "rail.mp4"))!;
  const media = find(".fy-taketiming__baseline " + (approved === "drawing" ? "img" : "video")) as HTMLImageElement | HTMLVideoElement;
  assert.ok(media.src.endsWith("animatics/" + saved.file));
  if (approved === "blockout") {
    Object.defineProperty(media, "readyState", { value: 2 });
    media.dispatchEvent(new dom.window.Event("loadeddata"));
    assert.equal(Math.floor((media as HTMLVideoElement).currentTime * 24), 24, "a full second into the saved movie");
  }
  assert.equal(playhead().getAttribute("aria-valuetext"), "00:00:22:12");
  assert.deepEqual(record, before);
  assert.deepEqual(sent, []);
});

it("separates Stage shots in Suggested takes and leaves manual grouping available (#3824)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const { stage, scene } = rehearsalPictures(state);
    scene.shots = scene.shots.filter(shot => [12, 13].includes(shot.number));
    stage(12, "ar_01J8G0000000000000000000ZW", "pan.mp4", 4);
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find(".fy-taketiming button"));
  const choices = () => all('[aria-label="Suggested takes"] option').map(item => item.textContent);
  assert.deepEqual(choices(), ["1 · Shot 12 · 4 s", "2 · Shot 13 · 6 s"]);
  await act(async () => { all('[aria-label="Shots in this take"] input')[1]!.click(); });
  assert.equal(choices()[0], "Custom selection");
  assert.deepEqual(sent, []);
});

it("holds one drawing as a final still and omits it from suggested takes (#3828)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const { scene } = rehearsalPictures(state);
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find('[data-clip="cl_12"]'));
  const group = '[aria-label="Animatic picture"]';
  const button = () => find(group + " button");
  assert.equal(button().textContent, "Keep as final still");
  sent = [];
  await click(button());
  const command = sent.find(message => message.kind === "timeline-command")!;
  assert.deepEqual(command.commands, [{ kind: "choose-animatic-picture", clipId: "cl_12", picture: "still",
    drawingId: "ar_01J8G0000000000000000000ZY", blockoutId: null }]);
  assert.ok(ClientMessageSchema.safeParse(command).success);
  const next = structuredClone(mounted!);
  const saved = next.world!.productions[0]!.timeline;
  if (saved?.status !== "ready") assert.fail("Expected a saved Cut");
  saved.timeline = applyTimelineCommands(saved.timeline, command.commands as TimelineClipCommand[]);
  await act(async () => { __setStateForTest(next); });
  assert.equal(button().textContent, "Use as drawing");
  assert.match(find('[data-clip="cl_12"]').getAttribute("aria-label")!, /Final still/);
  assert.doesNotMatch(find('[data-clip="cl_12"]').getAttribute("aria-label")!, /gap/);
  await act(async () => { dom.window.dispatchEvent(Object.assign(new dom.window.Event("keydown"), { key: "Escape" })); });
  await click(all(".fy-taketiming button").find(item => item.textContent === "Take Score timing")!);
  assert.match(find('[aria-label="Shots in this take"] label').textContent!, /Final still/);
  assert.ok(find('[aria-label="Shots in this take"] input').hasAttribute("disabled"));
  assert.doesNotMatch(find('[aria-label="Suggested takes"]').textContent!, /Shots? 12/);
  assert.equal(sent.length, 1);
});

it("changes one rehearsal picture in the inspector and opens the correct Stage (#3822)", async () => {
  await mount("/cut?scene=sc_04", state => {
    const { board } = rehearsalPictures(state);
    state.world!.productions[0]!.selections.sh_13!.startFrameArtifactId = board.id;
  });
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  await click(find('[data-clip="cl_13"]'));
  const group = '[aria-label="Animatic picture"]';
  const option = (name: string) => all(group + " button").find(item => item.textContent === name)!;
  assert.equal(option("Drawing").getAttribute("aria-pressed"), "true");
  assert.match(find(group + " a").getAttribute("href")!, /scenes\/sc_04\/shots\/sh_13\?view=stage$/);
  sent = [];
  await click(option("Blockout"));
  const command = sent.find(message => message.kind === "timeline-command")!;
  assert.deepEqual(command.commands, [{ kind: "choose-animatic-picture", clipId: "cl_13", picture: "blockout",
    drawingId: "ar_01J8G0000000000000000000ZY", blockoutId: "ar_01J8G0000000000000000000ZX" }]);
  const next = structuredClone(mounted!);
  const production = next.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("Expected a saved Cut");
  production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, command.commands as TimelineClipCommand[]);
  await act(async () => { __setStateForTest(next); });
  assert.equal(option("Blockout").getAttribute("aria-pressed"), "true");
  assert.equal(find('[data-clip="cl_13"]').getAttribute("data-source"), "blockout");
  assert.equal(find('[data-clip="cl_12"]').getAttribute("data-source"), "drawing");
  assert.equal(sent.length, 1);
});

for (const scope of ["scene=sc_04", "episode=ep_two"]) it(`waits for an explicit blockout replacement in ${scope} (#3822, #3823)`, async () => {
  const group = '[aria-label="Animatic picture"]';
  await mount("/cut?" + scope, state => {
    const { scene } = rehearsalPictures(state);
    scene.shots = scene.shots.filter(shot => shot.number >= 12);
    state.world!.productions[0]!.selections.sh_13 = { trimInSec: 0, startFrameArtifactId: null, startFrameTakeId: null };
    const saved = state.world!.productions[0]!.timeline;
    if (saved?.status !== "ready") assert.fail("Expected a saved Cut");
    const clip = saved.timeline.tracks.flatMap(track => track.clips).find(item => item.id === "cl_13")!;
    if (clip.source.kind !== "shot") assert.fail("Expected a shot");
    clip.source.animaticBlockoutId = "ar_01J8G0000000000000000000ZW";
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  if (scope === "episode=ep_two") await click(find('[data-clip="cl_13"]'));
  else {
    await click(find(".fy-taketiming button"));
    const gap = '[aria-label="Missing pictures"]';
    assert.match(find(gap).textContent!, /516–659.*The blockout changed.*Use new blockout/);
    await click(all(gap + " button").find(button => button.textContent === "Select Picture clip")!);
    assert.equal(find('[aria-label="Playhead"]').getAttribute("aria-valuetext"), "00:00:21:12");
  }
  assert.notEqual(find('[data-clip="cl_13"]').getAttribute("data-source"), "blockout");
  assert.match(find(group + " a").getAttribute("href")!, /scenes\/sc_04\/shots\/sh_13\?view=stage$/);
  assert.deepEqual(all(group + " button").map(item => item.textContent), ["Use new blockout"]);
  assert.equal(sent.length, 0);
  await click(find(group + " button"));
  const command = sent.find(message => message.kind === "timeline-command")!;
  assert.deepEqual(command.commands, [{ kind: "choose-animatic-picture", clipId: "cl_13", picture: "blockout",
    drawingId: null, blockoutId: "ar_01J8G0000000000000000000ZX" }]);
  assert.ok(ClientMessageSchema.safeParse(command).success);
  const next = structuredClone(mounted!);
  const saved = next.world!.productions[0]!.timeline;
  if (saved?.status !== "ready") assert.fail("Expected a saved Cut");
  saved.timeline = applyTimelineCommands(saved.timeline, command.commands as TimelineClipCommand[]);
  await act(async () => { __setStateForTest(next); });
  assert.equal(find('[data-clip="cl_13"]').getAttribute("data-source"), "blockout");
  assert.equal(all(group + " button").length, 0);
  assert.equal(find(group + " a").textContent, "Edit Stage");
  const changed = structuredClone(next);
  const scene = changed.world!.productions[0]!.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in scene)) throw new Error("Expected shot fixture");
  scene.shots.find(item => item.id === "sh_13")!.staging!.version++;
  await act(async () => { __setStateForTest(changed); });
  assert.notEqual(find('[data-clip="cl_13"]').getAttribute("data-source"), "blockout");
  assert.match(find(group).textContent!, /Check the shot length/);
  assert.equal(all(group + " button").length, 0);
  assert.equal(find(group + " a").textContent, "Edit Stage");
  assert.equal(sent.length, 1);
});

for (const [address, label] of [["scene=sc_04", "Watch scene"], ["episode=ep_two", "Watch episode"]] as const) {
  it(`toggles Animatic alongside ${label} without writing the edit (#3822)`, async () => {
    await mount("/cut?" + address, rehearsalPictures);
    const button = (name: string) => all(".fy-cuthead .ui-btn").find(item => item.textContent === name)!;
    const before = structuredClone(mounted!.world!.productions[0]!.timeline);
    sent = [];
    assert.equal(button("Animatic").getAttribute("aria-pressed"), "false");
    await click(button("Animatic"));
    assert.equal(button("Animatic").getAttribute("aria-pressed"), "true");
    assert.ok(button(label));
    if (address === "episode=ep_two") {
      assert.match(find(".fy-episode-seek button").textContent!, /Episode frame 0 · Cut frame 420/);
    }
    assert.match(find(".fy-cutviewer img")?.getAttribute("src") ?? "", /verse-board\.png/);
    const drawing = find('.fy-pictclip[data-source="drawing"]');
    assert.match(drawing.querySelector("img")?.getAttribute("src") ?? "", /verse-board\.png/);
    assert.match(drawing.getAttribute("aria-label")!, /Drawing .*gap/);
    assert.doesNotMatch(drawing.textContent!, /no accepted take/);
    assert.ok(drawing.classList.contains("fy-cutseg--gap-warn"), "the drawing still needs footage");
    assert.equal(all('.fy-pictclip[data-source="drawing"]').length, 1);
    const blockout = find('.fy-pictclip[data-source="blockout"]');
    assert.match(blockout.getAttribute("aria-label")!, /Blockout .*gap/);
    assert.equal(blockout.getAttribute("data-in-sec"), "0");
    assert.ok(blockout.classList.contains("fy-cutseg--gap-warn"));
    await click(button("Animatic"));
    assert.equal(find('.fy-pictclip[data-source="blockout"]'), null);
    assert.equal(find(".fy-cutviewer img"), null);
    assert.equal(find('.fy-pictclip[data-source="drawing"]'), null);
    assert.ok(all(".fy-pictclip__gap").some(item => item.textContent?.includes("no accepted take")));
    assert.equal(button("Animatic").getAttribute("aria-pressed"), "false");
    assert.deepEqual(mounted!.world!.productions[0]!.timeline, before);
    assert.deepEqual(sent, []);
  });
}

it("seeks to the fifth scene on the episode clock without changing scope or editing Picture (#3822)", async () => {
  await mount("/cut?episode=ep_two", state => {
    season(state);
    const world = state.world!, production = world.productions[0]!;
    production.meta.kind = "series";
    production.episodes[0]!.scenes = [];
    production.episodes[1]!.scenes = ["sc_03", "sc_missing", "sc_05", "sc_other", "sc_04"];
    const board = { ...world.artifacts[0]!, id: "ar_01J8G0000000000000000000ZY", kind: "image" as const,
      file: "verse-board.png", production: production.meta.id };
    world.artifacts.push(board);
    production.selections.sh_12 = { trimInSec: 0, startFrameArtifactId: board.id };
  });
  const before = structuredClone(mounted!.world!.productions[0]!.timeline);
  sent = [];
  const toggle = all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!;
  assert.equal(find(".fy-episode-seek"), null);
  await click(toggle);
  const rows = all(".fy-episode-seek__position");
  assert.equal(rows.length, 3);
  assert.match(rows[1]!.textContent!, /Scene 3 · The ebbNot laid out/);
  assert.ok(rows[1]!.hasAttribute("disabled"));
  assert.match(rows[2]!.textContent!, /Scene 5 · The verse risesEpisode frame 420 · Cut frame 420/);
  assert.match(find(".fy-episode-seek").textContent!, /Scene 2 · Missing scene/);
  assert.match(find(".fy-episode-seek").textContent!, /Scene 4 · Missing scene/);
  assert.match(find(".fy-cutpick-title .fy-cuthead__meta").textContent!, /5 scenes/);
  assert.match(all(".fy-cutfoot .fy-mono")[1]!.textContent!, /2 of 5 scenes/);
  await click(rows[2]!);
  assert.match(find(".fy-cutviewer img")?.getAttribute("src") ?? "", /verse-board\.png/);
  assert.equal(find(".fy-cutpick h1").textContent, "Episode 2");
  await click(rows[0]!);
  assert.equal(find(".fy-cutviewer img"), null);
  await click(toggle);
  assert.equal(find(".fy-episode-seek"), null);
  assert.deepEqual(mounted!.world!.productions[0]!.timeline, before);
  assert.deepEqual(sent, []);
});

it("opens the next unplaced scene in episode order without seeking, assembling or approving it (#3834)", async () => {
  await mount("/cut?episode=ep_two", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    production.episodes[1]!.scenes = ["sc_05", "sc_04"];
  });
  const before = structuredClone(mounted!.world!.productions[0]!.timeline);
  assert.equal(find(".fy-episode-next"), null);
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  assert.match(find(".fy-episode-next").textContent!, /Next · Scene 1 · The ebb/);
  assert.match(find(".fy-episode-next").textContent!, /Lay out/);
  assert.equal(all(".fy-episode-seek__open").length, 2);
  assert.equal(find(".fy-episode-seek__position").hasAttribute("disabled"), true);
  await click(find(".fy-episode-next"));
  assert.match(find(".fy-cutpick h1").textContent!, /The ebb/);
  assert.match(find("[data-testid=scene-notice]").textContent!, /Lay out 3 shots/);
  assert.deepEqual(mounted!.world!.productions[0]!.timeline, before);
  assert.deepEqual(sent, []);
});

it("can open a scene directly when the episode has no seekable range yet (#3834)", async () => {
  await mount("/cut?episode=ep_two", state => {
    season(state);
    const production = state.world!.productions[0]!;
    production.meta.kind = "series";
    production.episodes[1]!.scenes = ["sc_missing", "sc_05"];
  });
  sent = [];
  await click(all(".fy-cuthead .ui-btn").find(item => item.textContent === "Animatic")!);
  assert.match(find(".fy-episode-next").textContent!, /Next · Scene 2/);
  assert.equal(find(".fy-episode-seek__position").hasAttribute("disabled"), true);
  await click(find(".fy-episode-seek__open"));
  assert.match(find(".fy-cutpick h1").textContent!, /The ebb/);
  assert.deepEqual(sent, []);
});

it("opens an episode as its stretch of the film, with its panel, its scenes and Watch episode (295)", async () => {
  await mount("/cut?episode=ep_two", season);
  assert.equal(find(".fy-cutpick h1").textContent, "Episode 2");
  assert.match(find(".fy-cutpick-title .fy-cuthead__meta").textContent!, /^The cut · The verse · \d+:\d\d · 2 scenes · from 0:18$/);
  assert.equal(all(".fy-cuthead .ui-btn").find(button => /Watch/.test(button.textContent!))!.textContent, "Watch episode");
  // The lanes are the film's, widened so the episode's stretch fills the width, as a scene's are.
  assert.match(find(".fy-timeline__zoomwrap").getAttribute("style")!, /width: ?calc\(88px \+ \(100% - 88px\) \* 1\.3/);
  assert.ok(dom.document.querySelector(".fy-scenestrip"), "its scenes stay bands to open");
  const panel = find("[data-testid=episode-panel]");
  const rows = Object.fromEntries([...panel.querySelectorAll(".fy-cutinspect__row")].map(row => [row.querySelector("span")!.textContent, row.querySelector("strong")!.textContent]));
  assert.equal(rows.Scenes, "1 of 2 laid out");
  assert.equal(rows.Shots, "4 of 7 placed");
  assert.equal(rows.Range, "one stretch of the film");
  assert.match(all(".fy-cutfoot .fy-mono")[1]!.textContent!, /^4 of 7 shots placed · 1 of 2 scenes$/);
  await click(find(".fy-cutpick__up"));
  assert.equal(find(".fy-cutpick h1").textContent, "The cut");
});

it("gives a scene of an episode its episode as a way back (295)", async () => {
  await mount("/cut?scene=sc_04", season);
  const ups = all(".fy-cutpick-title .fy-cutpick__up");
  assert.deepEqual(ups.map(up => up.textContent), ["The cut", "Episode 2"]);
  await click(ups[1]!);
  assert.equal(find(".fy-cutpick h1").textContent, "Episode 2");
});

it("reads an episode's stretch from its scenes', and a scene listed in two episodes as refused (295)", () => {
  const state = fixture();
  season(state);
  const production = state.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const timeline = production.timeline.timeline;
  const scenes = cutScenes(production, timeline, [], 24);
  const [one, two] = cutEpisodes(production, timeline, scenes);
  const harbour = scenes.find(scene => scene.sceneId === "sc_03")!.stretch!, verse = scenes.find(scene => scene.sceneId === "sc_04")!.stretch!;
  assert.deepEqual(one!.stretch, { startFrame: harbour.startFrame, endFrame: harbour.endFrame });
  assert.deepEqual(two!.stretch, { startFrame: verse.startFrame, endFrame: verse.endFrame }, "the ebb is not laid out, so the verse is all of it");
  assert.equal(two!.refusal, null);
  // The harbour in episode two's list as well: a scene belongs to one episode, and both refuse.
  production.episodes[1]!.scenes = ["sc_03", "sc_04"];
  const shared = cutEpisodes(production, timeline, scenes);
  assert.match(shared[1]!.refusal ?? "", /a scene belongs to one episode/);
});

it("draws an episode's stretch from its own clips, a take across two of its scenes included (codex on PR 3688)", () => {
  const state = fixture();
  season(state);
  const production = state.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const timeline = production.timeline.timeline, base = timeline.tracks[0]!;
  const verse = base.clips.filter(clip => clip.source.kind === "shot" && clip.source.sceneNumber === 4);
  const ebb = production.scenes.find(scene => scene.id === "sc_05")!, rises = production.scenes.find(scene => scene.id === "sc_04")!;
  if (!("shots" in ebb) || !("shots" in rises)) throw new Error("Expected shot fixture");
  // The verse's clips give way to one take over a shot of the verse and a shot of the ebb: episode two's, neither scene's.
  const take = { ...structuredClone(production.takes[0]!), id: "tk_01J8F0000000000000000000ZY" as typeof production.takes[0]["id"], coversShots: [rises.shots[0]!.id, ebb.shots[0]!.id] };
  production.takes.push(take);
  const at = verse[0]!.startFrame, frames = verse.reduce((sum, clip) => sum + clip.durationFrames, 0);
  base.clips = [...base.clips.filter(clip => !verse.includes(clip)), { id: "cl_across", startFrame: at, durationFrames: frames, sourceInFrames: 0, source: { kind: "take" as const, takeId: take.id, label: "across" } }];
  const scenes = cutScenes(production, timeline, [], 24);
  assert.equal(scenes.find(scene => scene.sceneId === "sc_04")!.stretch, null, "the take is neither scene's");
  const two = cutEpisodes(production, timeline, scenes)[1]!;
  assert.deepEqual(two.stretch, { startFrame: at, endFrame: at + frames }, "but it is the episode's");
  assert.equal(two.refusal, null);
});

it("opens the Cut on a scene from that scene's page (293f)", async () => {
  await mount("/scenes/sc_04");
  await click(all(".fy-sw__actions button").find(button => button.textContent === "Open in Cut")!);
  assert.equal(find(".fy-cutpick h1").textContent, "4 · The verse rises");
});

it("trims inside a scene as the film's edit: the scenes after it move with it, and the foot says so (293d)", async () => {
  await mount("/cut?scene=sc_03");
  await click(find('[data-clip="cl_7"]'));
  await click(find('[aria-label="Out one frame earlier"]'));
  const command = sent.find((message): message is Extract<ClientMessage, { kind: "timeline-command" }> => message.kind === "timeline-command")!;
  const clip = (mounted!.world!.productions[0]!.timeline as { timeline: { tracks: Array<{ clips: Array<{ id: string; startFrame: number; durationFrames: number }> }> } }).timeline.tracks[0]!.clips.find(row => row.id === "cl_7")!;
  const end = clip.startFrame + clip.durationFrames;
  assert.deepEqual(command.commands, [{ kind: "trim", clipId: "cl_7", edge: "end", deltaFrames: -1 }, { kind: "ripple", atFrame: end, deltaFrames: -1 }]);
  // The coordinator's answer: the same batch, one revision on.
  const next = structuredClone(mounted!);
  const production = next.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, command.commands as TimelineClipCommand[], { effectAuthority: "human" });
  await act(async () => { __setStateForTest(next); });
  assert.match(find(".fy-cutfoot__ripple").textContent!, /^Scene 4 moves up 1 frame · film \d+:\d\d$/);
});

it("lengthens a clip inside a scene from the Inspector, past the neighbour that moves for it (293d)", async () => {
  await mount("/cut?scene=sc_03", (state) => {
    // The harbour's last take runs longer than its clip, so its tail has room to give.
    const production = state.world!.productions[0]!;
    const take = production.selections["sh_07"]!.acceptedTakeId!;
    production.takeMediaInfo[take] = { ...production.takeMediaInfo[take]!, mediaInfo: { ...production.takeMediaInfo[take]!.mediaInfo, durationSec: 20 } };
  });
  await click(find('[data-clip="cl_7"]'));
  await click(find('[aria-label="Out one frame later"]'));
  const command = sent.find((message): message is Extract<ClientMessage, { kind: "timeline-command" }> => message.kind === "timeline-command")!;
  assert.deepEqual(command.commands.map(one => one.kind), ["ripple", "trim"], "the room is made first, then the clip grows into it");
});

it("lets a trim inside a scene reach past its neighbour, which moves, and says it in plain words", () => {
  const clips = [
    { id: "cl_a" as const, startFrame: 0, durationFrames: 50, sourceInFrames: 0, source: { kind: "artifact" as const, artifactId: "ar_01J8G0000000000000000000R1", label: "a" } },
    { id: "cl_b" as const, startFrame: 50, durationFrames: 50, sourceInFrames: 0, source: { kind: "artifact" as const, artifactId: "ar_01J8G0000000000000000000R1", label: "b" } },
  ];
  assert.equal(pictureDragCommand(clips, "cl_a", "trim-end", 20), null, "in the whole film the next clip stops it");
  assert.deepEqual(pictureDragCommand(clips, "cl_a", "trim-end", 20, undefined, true), { kind: "trim", clipId: "cl_a", edge: "end", deltaFrames: 20 });
  assert.equal(timingEntryCommand(clips, "cl_a", "out", "00:00:02:20", 24), null, "a typed Out stops at the neighbour in the whole film");
  assert.deepEqual(timingEntryCommand(clips, "cl_a", "out", "00:00:02:20", 24, undefined, true), { kind: "trim", clipId: "cl_a", edge: "end", deltaFrames: 18 });
  assert.equal(rippleLine({ deltaFrames: -34, scenes: [5, 6, 7] }, 24, 267), "Scenes 5–7 move up 1.4 s · film 4:27");
  assert.equal(rippleLine({ deltaFrames: 48, scenes: [5, 7] }, 24, 270), "Scenes 5, 7 move back 2.0 s · film 4:30");
  assert.equal(rippleLine({ deltaFrames: -2, scenes: [] }, 24, 100), "film 1:40");
});

it("counts a shot placed only for the scene its clip is of, when two scenes hold one shot id", () => {
  const state = fixture();
  const production = state.world!.productions[0]!;
  const ebb = production.scenes.find(scene => scene.id === "sc_05")!;
  if (!("shots" in ebb)) throw new Error("Expected shot fixture");
  ebb.shots[0] = { ...ebb.shots[0]!, id: "sh_06" };
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const scenes = cutScenes(production, production.timeline.timeline, [], 24);
  assert.equal(scenes.find(scene => scene.sceneId === "sc_03")!.placed, 2);
  assert.equal(scenes.find(scene => scene.sceneId === "sc_05")!.placed, 0, "the harbour's sh_06 is not the ebb's");
});

it("judges a take placed whole by the Checks' own rule, and reads a kept hole after the last scene as black (293c)", () => {
  const state = fixture();
  const production = state.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const timeline = production.timeline.timeline, base = timeline.tracks[0]!;
  // Scene four's first two clips as one take over both shots, each shot on one camera; the third shot on another.
  const [first, second, third] = base.clips.filter(clip => clip.source.kind === "shot" && clip.source.sceneNumber === 4);
  const verse = production.scenes.find(scene => scene.id === "sc_04")!;
  if (!("shots" in verse) || first?.source.kind !== "shot" || second?.source.kind !== "shot" || third?.source.kind !== "shot") throw new Error("Expected shot fixture");
  const covered = [first.source.shotId, second.source.shotId], next = third.source.shotId;
  const camera = (on: Record<string, string>) => {
    verse.shots = verse.shots.map(shot => on[shot.id] ? { ...shot, camera: on[shot.id], framing: undefined, view: undefined } : shot);
  };
  camera({ [covered[0]!]: "two shot over the rail", [covered[1]!]: "two shot over the rail", [next]: "close on her from the stove" });
  const take = { ...structuredClone(production.takes[0]!), id: "tk_01J8F0000000000000000000ZZ" as typeof production.takes[0]["id"], coversShots: covered };
  production.takes.push(take);
  base.clips = base.clips.filter(clip => clip.id !== second.id).map(clip => clip.id === first.id ? { ...clip, sourceInFrames: 0, durationFrames: clip.durationFrames + second.durationFrames, source: { kind: "take" as const, takeId: take.id, label: "both" } } : clip);
  base.endFrame = base.clips.reduce((end, clip) => Math.max(end, clip.startFrame + clip.durationFrames), 0) + 48;
  // The take as made, measured: which shot it goes out on is known only where it plays to its own end.
  production.takeMediaInfo = { ...production.takeMediaInfo, [take.id]: { sourceHash: `sha256:${"c".repeat(64)}`, mediaInfo: { durationSec: (first.durationFrames + second.durationFrames) / 24, hasAudio: true }, probedAt: "2026-12-17T10:00:00Z" } };
  const facts = () => {
    const scenes = cutScenes(production, timeline, [], 24);
    return sceneFacts({ production, timeline, scene: scenes.find(scene => scene.sceneId === "sc_04")!, scenes, frameRate: 24 });
  };
  // One take played straight has no cut between its two shots to jump, as the Checks read it (SPEC-036).
  assert.equal(facts().setUps?.ok, true, "the take's own two shots are not twice in a row");
  assert.equal(facts().out, "to black");
  // Its last shot cut to a shot on the same camera is a jump, and the panel and the Checks say so of the same join.
  camera({ [next]: "two shot over the rail" });
  assert.equal(facts().setUps?.ok, false);
  const checked = cutChecks({ production, timeline }).find(item => item.id === "set-ups");
  assert.equal(checked?.result, "fix");
  assert.ok(checked?.clipIds?.includes(third.id), "the Checks, which read the whole film, name the same join");
});

it("names the picture across a join, and where Lay out will put a scene, as the timeline holds them (codex on PR 3534)", () => {
  const state = fixture();
  const production = state.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const timeline = production.timeline.timeline, base = timeline.tracks[0]!;
  const of = (n: number) => base.clips.filter(clip => clip.source.kind === "shot" && clip.source.sceneNumber === n);
  // The harbour's last picture becomes a title: what scene four cuts from is the title, not the harbour.
  const harbourLast = of(3).at(-1)!;
  base.clips = base.clips.map(clip => clip.id === harbourLast.id ? { ...clip, source: { kind: "artifact" as const, artifactId: "ar_01J8G0000000000000000000T1", label: "Title card" } } : clip);
  let scenes = cutScenes(production, timeline, [], 24);
  assert.equal(sceneFacts({ production, timeline, scene: scenes.find(scene => scene.sceneId === "sc_04")!, scenes, frameRate: 24 }).in, "cut from Title card");
  // The verse played before the harbour: the ebb, not laid out, goes where Lay out puts it, straight after the verse.
  const restored = fixture().world!.productions[0]!;
  if (restored.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const swapped = restored.timeline.timeline, track = swapped.tracks[0]!;
  const by = (n: number) => track.clips.filter(clip => clip.source.kind === "shot" && clip.source.sceneNumber === n);
  let at = 0;
  for (const clip of [...by(4), ...by(3)]) { clip.startFrame = at; at += clip.durationFrames; }
  scenes = cutScenes(restored, swapped, [], 24);
  assert.equal(sceneFacts({ production: restored, timeline: swapped, scene: scenes.find(scene => scene.sceneId === "sc_05")!, scenes, frameRate: 24 }).goes, "between 4 and 3");
});

it("plays a scene from its top to its own last frame, and reads its time from its first", () => {
  const range = { startSec: 18, endSec: 67 };
  assert.equal(playFrom(40, 100, range), null, "inside the scene, play goes on");
  assert.equal(playFrom(67, 100, range), 18, "at its end, it starts again from its top");
  assert.equal(playFrom(5, 100, range), 18, "before it, from its top");
  assert.equal(playFrom(100, 100, null), 0, "the whole film from its own top");
  assert.deepEqual(viewerClock(30, 100, range), { at: 12, of: 49 });
  assert.deepEqual(viewerClock(30, 100, null), { at: 30, of: 100 });
});

it("counts a shot clip with no accepted take as a gap, not a placed shot", () => {
  const state = fixture();
  const production = state.world!.productions[0]!;
  if (production.timeline?.status !== "ready") assert.fail("the fixture saves a timeline");
  const before = cutScenes(production, production.timeline.timeline, [], 24).find(scene => scene.sceneId === "sc_03")!.placed;
  const harbour = production.scenes.find(scene => scene.id === "sc_03")!;
  if (!("shots" in harbour)) throw new Error("Expected shot fixture");
  delete production.selections[harbour.shots[0]!.id];
  const after = cutScenes(production, production.timeline.timeline, [], 24).find(scene => scene.sceneId === "sc_03")!.placed;
  assert.equal(after, before - 1, "the clip is still on the timeline, but it shows no picture");
});

it("does not name an episode again when its title is only its number", () => {
  assert.equal(episodeTitle({ order: 1, title: "Episode 01" }), null, "the default title for a new episode");
  assert.equal(episodeTitle({ order: 12, title: "episode 12" }), null);
  assert.equal(episodeTitle({ order: 2, title: "Episode 01" }), "Episode 01", "a title naming another number is the author's");
  assert.equal(episodeTitle({ order: 2, title: "The creek" }), "The creek");
});
