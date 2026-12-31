import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import { applyTimelineCommands, createEffectProposalFamily, defaultEffectClip, defaultExportPreset, effectProposalFamilyView, filmDeliveryOptions, productionExportFingerprint, type ClientMessage, type TimelineClip } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { __applyEventForTest, __connectionStatusForTest, __setBridgeForTest, __setStateForTest, __stateForTest, importEditorMedia } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { startClipGesture, type GestureUpdate } from "../src/screens/editor-gesture.js";
import { cutLayoutFixture } from "./cut-layout-fixture.js";
import { AddToLibraryDialog } from "../src/screens/editor-library.js";
import { useEffectProposalReview } from "../src/screens/editor-effect-review.js";
import { appendEffectProposalTestModel, effectProposalTestFence, grantEffectProposalTestReview, EFFECT_REVIEW_TEST_AT } from "./effect-proposal-fixture.js";

const dom = parseHTML("<!doctype html><html><head></head><body></body></html>");
let width = 390;
const listeners = new Set<() => void>();
Object.assign(dom.window, {
  innerWidth: 390, innerHeight: 797, location: { origin: "http://fixture.test" }, getComputedStyle: () => ({ direction: "ltr" }),
  matchMedia: (query: string) => ({
    matches: query.split(",").some(part => !part.includes("orientation: landscape") && (!part.includes("hover:") || part.includes("hover: none")) && (!part.includes("pointer:") || part.includes("pointer: coarse")) && [...part.matchAll(/\((min|max)-width: (\d+)px\)/g)].every(([, kind, value]) => kind === "min" ? width >= Number(value) : width <= Number(value))),
    addEventListener: (_: string, listener: () => void) => listeners.add(listener), removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }),
});
Object.assign(dom.HTMLElement.prototype, {
  getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 60, width: 1000, height: 60 }),
  showModal(this: HTMLElement) { this.setAttribute("open", ""); }, close(this: HTMLElement) { this.removeAttribute("open"); },
  scrollIntoView() {}, setPointerCapture() {}, releasePointerCapture() {}, select() {},
});
Object.defineProperty(dom.HTMLElement.prototype, "clientWidth", { get: () => 1000, configurable: true });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), { pause() {}, play: () => Promise.resolve() });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | null = null;
let sent: ClientMessage[] = [];
const fixture = cutLayoutFixture();
const base = "/w/" + fixture.world!.meta.worldId + "/p/saltlight";
let review: ReturnType<typeof useEffectProposalReview> | null = null;
function ReviewProbe() { review = useEffectProposalReview(fixture.world!.meta.worldId, "saltlight"); return null; }
async function mount(size = 390, remote = false, tail?: number, withEffect = false, withReview = false, withTransition = false, withReverse = false) {
  width = size; sent = [];
  const host = dom.document.createElement("div"); dom.document.body.append(host); root = createRoot(host);
  if (remote) { const marker = dom.document.createElement("meta"); marker.name = "arke-remote"; marker.content = "true"; dom.document.head.append(marker); }
  const bridge = { connect() {}, subscribe() { return () => {}; }, send(raw: string) { sent.push(JSON.parse(raw)); } } as unknown as ArkeBridge;
  Object.assign(dom.window, { arke: remote ? undefined : bridge });
  const state = cutLayoutFixture(), timeline = state.world!.productions[0]!.timeline;
  if (withTransition && timeline?.status === "ready") {
    Object.getPrototypeOf(document.createElement("canvas")).getContext = () => null;
    Object.assign(globalThis, { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
    const track = timeline.timeline.tracks.find(track => track.kind === "picture")!;
    const still = { ...state.world!.artifacts[0]!, id: "ar_01J8G0000000000000000000ZX", kind: "image" as const, file: "harbour.png" };
    state.world!.artifacts.push(still);
    for (const clip of track.clips.slice(0, 2)) clip.source = { kind: "artifact", artifactId: still.id, label: "Harbour" };
    timeline.timeline.transitions = [{ type: "crossfade", trackId: track.id, leftClipId: track.clips[0]!.id, rightClipId: track.clips[1]!.id, durationFrames: 24, protectJoin: false, protectDuration: true }];
    timeline.timeline.history = { undo: [], redo: [] };
  }
  if (withReverse && timeline?.status === "ready") {
    // A reversed clip is drawn by the compositor, whose canvas and worker this fixture leaves out.
    Object.getPrototypeOf(document.createElement("canvas")).getContext = () => null;
    Object.assign(globalThis, { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
    const clip = timeline.timeline.tracks.find(track => track.kind === "picture")!.clips.find(row => row.id === "cl_12")!;
    Object.assign(clip, { reverse: true, sourceInFrames: 24 });
    timeline.timeline.history = { undo: [], redo: [] };
  }
  if (tail !== undefined && timeline?.status === "ready") timeline.timeline.tracks[0]!.endFrame = tail;
  if (withEffect && timeline?.status === "ready") {
    // Canvas/worker pixels have separate browser parity coverage; this fixture exercises real Cut event ownership.
    Object.getPrototypeOf(document.createElement("canvas")).getContext = () => null;
    Object.assign(globalThis, { requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
    timeline.timeline = applyTimelineCommands(timeline.timeline, [
      { kind: "add-track", trackId: "tr_effects", trackKind: "effect", name: "Atmosphere" },
      { kind: "effect-create", trackId: "tr_effects", effect: defaultEffectClip({ id: "cl_dust", lineageId: "ef_dust", startFrame: 0, durationFrames: 240, seed: 9 }) },
    ], { effectAuthority: "human" });
  }
  await act(async () => { __setBridgeForTest(bridge); __setStateForTest(state); __connectionStatusForTest("open"); root!.render(<MemoryRouter initialEntries={[base + "/cut"]}><App />{withReview && <ReviewProbe />}</MemoryRouter>); });
  return state;
}
afterEach(async () => { await act(async () => { review?.close(); root?.unmount(); }); review = null; root = null; dom.document.body.replaceChildren(); dom.document.head.replaceChildren(); __setBridgeForTest(null); __connectionStatusForTest("closed"); });
const find = (selector: string) => dom.document.querySelector<HTMLElement>(selector)!;
const click = async (element: HTMLElement) => { assert.ok(element); await act(async () => element.click()); };
function props(element: HTMLElement): Record<string, (event: never) => void> { const key = Object.keys(element).find(name => name.startsWith('__reactProps$'))!; return (element as unknown as Record<string, Record<string, (event: never) => void>>)[key]!; }
function pointer(target: EventTarget, type: string, x: number, y = 20) { const event = new dom.Event(type, { bubbles: true }); Object.assign(event, { button: 0, pointerId: 1, pointerType: "touch", clientX: x, clientY: y }); target.dispatchEvent(event); }
const timelineCommands = () => sent.filter((m): m is Extract<ClientMessage, { kind: "timeline-command" }> => m.kind === "timeline-command").flatMap(m => m.commands);

it("separates a changed delivery preset from a matching source revision on a ready cut", async () => {
  const state = await mount(1360);
  const world = state.world!, production = world.productions[0]!;
  assert.ok(production.timeline?.status === "ready");
  const review = { timelineRevision: production.timeline.timeline.revision, options: filmDeliveryOptions(defaultExportPreset(production.meta)) };
  await act(async () => __applyEventForTest({ type: "export.progress", at: "2026-12-09T01:00:00Z", worldId: world.meta.worldId,
    productionId: production.meta.id, exportId: "ex_01J8F3K2QW9VZX4N7M0RTYB6HG", status: "done", percent: 100, output: "exports/cut.mp4",
    error: null, deliveryKind: "video", sourceFingerprint: productionExportFingerprint(world, production), filmDelivery: review }));
  await click([...document.querySelectorAll<HTMLElement>("button")].find(node => node.textContent?.trim() === "Export film")!);
  const source = find('[data-testid="film-delivery-source"]');
  assert.match(source.textContent ?? "", /Cut revision .*Matches the current production.*Delivery settings match/);
  await click(find('[aria-label="Resolution"] button[aria-pressed="false"]'));
  assert.match(source.textContent ?? "", /Matches the current production.*Delivery settings have changed/);
  await act(async () => __applyEventForTest({ type: "export.progress", at: "2026-12-09T01:01:00Z", worldId: world.meta.worldId,
    productionId: production.meta.id, exportId: "ex_01J8F3K2QW9VZX4N7M0RTYB6HH", status: "done", percent: 100, output: "exports/cut-draft-master.mp4",
    error: null, deliveryKind: "video", sourceFingerprint: productionExportFingerprint(world, production), filmDelivery: { ...review, draftSlateFrame: 0 } }));
  assert.match(find('[data-testid="film-delivery-source"]').textContent!, /Draft with a slate at Cut frame 0/);
});

it("shows a single empty-cut blocker and prepares a scene without writing until the author confirms", async () => {
  const state = await mount(1360);
  const production = state.world!.productions[0]!;
  assert.ok(production.timeline?.status === "ready");
  production.timeline.timeline = { ...production.timeline.timeline, tracks: production.timeline.timeline.tracks.map(track => ({ ...track, clips: [] })) };
  await act(async () => { __setStateForTest(structuredClone(state)); __connectionStatusForTest("open"); });
  const button = (name: string, scope: ParentNode = document) => [...scope.querySelectorAll<HTMLElement>("button")].find(node => node.textContent?.trim() === name)!;
  await click(button("Export film"));
  const sheet = find('[data-testid="export-sheet"]');
  assert.equal(sheet.closest('[role="dialog"], dialog')?.textContent?.match(/Nothing on the timeline yet\./g)?.length, 1);
  assert.ok(sheet.querySelector('[aria-label="Resolution"]'));
  await click(button("Prepare assembly", sheet));
  assert.equal(sent.some(message => message.kind === "timeline-assemble"), false);
  const confirm = button("Assemble scene");
  assert.match(confirm.closest('[role="dialog"], dialog')?.textContent ?? "", /shots have media/);
  await click(confirm);
  assert.equal(sent.filter(message => message.kind === "timeline-assemble").length, 1);
  await act(async () => __applyEventForTest({ type: "timeline.command-refused", at: "2026-12-09T02:00:00Z",
    worldId: state.world!.meta.worldId, productionId: production.meta.id, reason: "Revision changed" }));
  await click(button("Export film"));
  await click(button("Prepare assembly", find('[data-testid="export-sheet"]')));
  await click(button("Assemble scene"));
  assert.equal(sent.filter(message => message.kind === "timeline-assemble").length, 2);
});

it("phone transition controls stay inline below the picture and retain their draft across Fold resizing", async () => {
  await mount(390, false, undefined, false, false, true);
  await click(find(".xf-join-trigger.has"));
  assert.ok(find(".fy-cutcols[data-transition-panel] .xf-phone-navigation"));
  assert.equal(document.querySelector(".fy-cut-trim-sheet[open]"), null);
  const inspector = find(".xf-inspector");
  await click([...inspector.querySelectorAll<HTMLElement>("button")].find(button => button.textContent === "Protect settings…")!);
  await act(async () => { width = 984; listeners.forEach(listener => listener()); });
  assert.equal(find(".xf-inspector"), inspector);
  assert.match(inspector.textContent!, /Protect from Arke/);
  await act(async () => { width = 390; listeners.forEach(listener => listener()); });
  assert.equal(find(".xf-inspector"), inspector);
  await click([...document.querySelectorAll<HTMLElement>(".xf-phone-navigation button")].find(button => button.textContent === "Done")!);
  assert.equal(document.querySelector(".fy-cutcols[data-transition-panel]"), null);
  assert.deepEqual(timelineCommands(), []);
});

for (const viewport of [320, 390, 984, 1360]) it(`proposal and Inspector navigation returns to the same review at ${viewport}px`, async () => {
  const state = await mount(viewport, false, undefined, true, true);
  const production = state.world!.productions[0]!, timeline = production.timeline;
  assert.ok(timeline?.status === "ready");
  let family = createEffectProposalFamily({ id: "req_01J8G000000000000000000001", productionId: "saltlight", conversationId: "cv_01J8G0000000000000000000C1",
    scope: { kind: "effects-only", target: { kind: "composition" }, range: { startFrame: 0, endFrame: 240 }, audio: { kind: "off" },
      palette: [{ id: "dust", version: 1 }], direction: "Quiet dust" }, base: timeline.timeline,
    timelineHash: effectProposalTestFence(timeline.timeline).base.timelineHash, baseId: "base_first", at: EFFECT_REVIEW_TEST_AT });
  family = appendEffectProposalTestModel(family, timeline.timeline, { summary: "Quiet dust", identities: [], commands: [
    { kind: "effect-patch", clipId: "cl_dust", patch: { appearance: { amount: 0.15 } } },
  ] });
  const reviewed = grantEffectProposalTestReview(family), savedTimeline = JSON.stringify(timeline.timeline);
  production.effectFamilies = [effectProposalFamilyView(reviewed.family)];
  await act(async () => __setStateForTest(structuredClone(state)));
  await act(async () => { assert.equal(review!.review(reviewed.ref), true); });
  const command = sent.at(-1)!;
  assert.equal(command.kind, "editor-effect-proposal"); if (command.kind !== "editor-effect-proposal") return;
  await act(async () => __applyEventForTest({ type: "editor-effect.proposal-result", worldId: state.world!.meta.worldId, productionId: "saltlight",
    at: EFFECT_REVIEW_TEST_AT, requestId: command.requestId, outcome: "reviewed", ref: reviewed.ref, grant: reviewed.grant }));
  assert.deepEqual(review!.active!.ref, reviewed.ref);
  await act(async () => { const event = new dom.Event("keydown", { bubbles: true, cancelable: true }); Object.assign(event, { key: "ArrowRight" }); find('[aria-label="Seek"]').dispatchEvent(event); });
  await click(find('[aria-label="Loop whole video"]'));
  const clock = find('[aria-label="Seek"]').getAttribute("aria-valuetext"), serial = review!.active!.activationSerial, sentCount = sent.length;
  assert.equal(find('[aria-label="Seek"]').getAttribute("aria-valuenow"), "1", "hold a nonzero clock during navigation");
  const changes = [...document.querySelectorAll<HTMLElement>(".fy-effect-review-bar button")].find(button => /\d+ changes?$/.test(button.textContent!))!;
  await click(changes);
  for (let round = 0; round < 2; round++) {
    // Arke is the app's Builder Chat (issue 3096): Changes and Back open it, and the Cut's own
    // column stays the Inspector rather than an empty Arke tab beside the chat.
    assert.equal(document.body.dataset["globalChatOpen"], "true", "Changes/Back must show Arke");
    assert.equal(document.querySelector(".fy-cut-arke-sheet[open]"), null);
    if (viewport >= 1100) assert.equal(find("#cut-arke-panel").hidden, true, "the column is not left to an empty tab");
    // Exercise the exact controller operation used by the connected card's Inspect effect button.
    await act(async () => { assert.equal(review!.inspect(reviewed.ref, "cl_dust"), true); });
    assert.equal(!!find(".fy-cut-arke-sheet[open]"), false, "Inspect must leave Arke rather than cover an open sheet");
    // Below 1100px the chat lies over the Cut; beside a desktop Cut it can stay.
    assert.equal(document.body.dataset["globalChatOpen"], viewport < 1100 ? "false" : "true", "Inspect must not open the Inspector under the chat");
    assert.ok(find(".fx-inspector"));
    if (viewport < 600) assert.ok(find(".fy-cut-trim-sheet[open]"));
    const back = [...document.querySelectorAll<HTMLElement>("#cut-inspector-panel button")].find(button => button.textContent === "Back to proposal · Version 1")!;
    await click(back);
    assert.equal(!!find(".fy-cut-trim-sheet[open]"), false, "Back must close the newer Inspector sheet");
    assert.equal(document.body.dataset["globalChatOpen"], "true", "Back must return to the same proposal in Arke");
    assert.deepEqual(review!.state.cardFocus!.ref, reviewed.ref);
    assert.deepEqual(review!.active!.ref, reviewed.ref);
    assert.equal(review!.active!.comparison, "suggested");
    assert.equal(review!.active!.activationSerial, serial);
    assert.equal(find('[aria-label="Seek"]').getAttribute("aria-valuetext"), clock);
    assert.equal(find('[aria-label="Loop whole video"]').getAttribute("aria-pressed"), "true");
    assert.ok(find('[aria-label="Play"]'), "panel navigation must not start playback");
    assert.equal(sent.length, sentCount, "navigation must not write, reactivate Review or author an edit");
    const current = __stateForTest().state?.world?.productions[0]?.timeline;
    assert.ok(current?.status === "ready");
    assert.equal(JSON.stringify(current.timeline), savedTimeline);
  }
});

/*
 * The Arke tab opened a column holding one button, which opened Builder Chat beside it and left
 * the column empty (issue 3096). Every way to Arke now opens the chat, on the Cut's own
 * conversation, and the column stays the Inspector.
 */
for (const [viewport, way] of [[1360, "tab"], [984, "rail"], [390, "foot"]] as const) it(`Arke opens Builder Chat from the ${way} at ${viewport}px and leaves the column alone`, async () => {
  await mount(viewport);
  assert.equal(document.body.dataset["globalChatOpen"], "false");
  const press = way === "tab" ? find("#cut-arke-tab")
    : way === "rail" ? find(".fy-cut-arke-rail")
      : [...document.querySelectorAll<HTMLElement>(".fy-cut-tools button")].find(button => button.textContent === "Arke")!;
  await click(press);
  assert.equal(document.body.dataset["globalChatOpen"], "true", "the chat is open");
  assert.equal(find(".fy-global-chat-panel h2").textContent, "Builder Chat");
  assert.match(find(".fy-global-chat-panel header p").textContent ?? "", / \/ Cut$/, "on the Cut's conversation");
  assert.equal(document.querySelector(".fy-cut-arke-sheet[open]"), null, "no Arke sheet holding a button");
  assert.equal(find("#cut-inspector-tab").getAttribute("aria-selected"), "true", "the column stays the Inspector");
  if (viewport >= 1100) assert.equal(find("#cut-arke-panel").hidden, true);
  assert.deepEqual(timelineCommands(), []);
});

for (const viewport of [320, 390, 900, 1360]) it(`Loop is reachable at ${viewport}px without moving the playhead or authoring edits`, async () => {
  await mount(viewport);
  const controls = document.querySelectorAll<HTMLButtonElement>('[aria-label="Loop whole video"]');
  assert.equal(controls.length, 1);
  const control = controls[0]!, clock = find('[aria-label="Seek"]');
  assert.ok(control.closest(viewport < 1100 ? ".fy-cut-clock" : ".fy-timeline__toolbar"));
  const at = clock.getAttribute("aria-valuenow");
  assert.equal(control.getAttribute("aria-pressed"), "false");
  await click(control);
  assert.equal(control.getAttribute("aria-pressed"), "true");
  assert.equal(clock.getAttribute("aria-valuenow"), at);
  assert.ok(find('[aria-label="Play"]'), "enabling Loop does not start playback");
  assert.deepEqual(timelineCommands(), []);
});

it("an effect lane click keeps its selection, Inspector and explicit preview area control", async () => {
  await mount(1360, false, undefined, true);
  const effect = find('[data-effect="cl_dust"]'), seek = find('[aria-label="Seek"]');
  const heldTime = seek.getAttribute("aria-valuenow");
  assert.equal(effect.getAttribute("aria-pressed"), "false");
  assert.equal(find(".fx-target-area__toggle"), null);
  // Click the real descendant so both the effect row and enclosing timeline canvas receive the event.
  await click(find('[data-effect="cl_dust"] .fy-effect-clip__name'));
  assert.equal(effect.getAttribute("aria-pressed"), "true");
  assert.ok(find('.fx-inspector'), "the selected effect must keep its Inspector after canvas bubbling");
  const toggle = find(".fx-target-area__toggle");
  assert.equal(toggle.textContent, "Edit emitting area");
  await click(toggle);
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.ok(find(".fx-target-area"));
  assert.equal(effect.getAttribute("aria-pressed"), "true");
  assert.equal(seek.getAttribute("aria-valuenow"), heldTime);
  assert.equal(timelineCommands().length, 0, "selection and overlay inspection must not author an edit");
});

it("adding an effect selects it after the coordinator snapshot arrives", async () => {
  const state = await mount(1360, false, undefined, true);
  await click([...document.querySelectorAll<HTMLElement>('button')].find(button => button.textContent === "Effects")!);
  await click(find(".fy-effect-library__add"));
  await act(async () => { find(".fy-effect-add").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  const commands = timelineCommands(), creation = commands.find(command => command.kind === "effect-create");
  assert.ok(creation?.kind === "effect-create");
  assert.equal(find(`[data-effect="${creation.effect.id}"]`), null, "the saved timeline is still awaiting the reply");
  const next = structuredClone(state), timeline = next.world!.productions[0]!.timeline;
  assert.ok(timeline?.status === "ready");
  timeline.timeline = applyTimelineCommands(timeline.timeline, commands.filter(command => command.kind !== "switch-take"), { effectAuthority: "human" });
  await act(async () => { __setStateForTest(next); });
  assert.equal(find(`[data-effect="${creation.effect.id}"]`).getAttribute("aria-pressed"), "true");
  assert.ok(find(".fx-inspector"));
  assert.equal(find(".fx-target-area__toggle").textContent, "Edit emitting area");
  assert.equal(timelineCommands().length, commands.length, "accepting the snapshot must not issue another edit");
});

it("touch moves require a picked clip and at least eight pixels", () => {
  const target = document.createElement("button"); document.body.append(target);
  const clip: TimelineClip = { id: "cl_test", startFrame: 100, durationFrames: 100, sourceInFrames: 0, source: { kind: "artifact", artifactId: "ar_sound", label: "Sound" } };
  let result: GestureUpdate | null = null, captures = 0;
  target.setPointerCapture = () => { captures++; };
  const begin = (selected: boolean) => startClipGesture({ event: { button: 0, pointerId: 1, pointerType: "touch", clientX: 100, clientY: 20, currentTarget: target, preventDefault() {}, stopPropagation() {} }, selected, lane: target, canvas: null, clip, totalFrames: 1000, gesture: "move", snapFrames: null, onUpdate() {}, onEnd: value => { result = value; } });
  assert.equal(begin(false), false); assert.equal(captures, 0);
  begin(true); pointer(target, "pointermove", 107); pointer(target, "pointerup", 107); assert.equal(result, null);
  begin(true); pointer(target, "pointermove", 108); pointer(target, "pointerup", 108); assert.equal((result as GestureUpdate | null)?.deltaFrames, 8);
});

it("audio long press opens a menu without moving the clip, and Snap is available", async () => {
  await mount(); const audio = find('[data-clip="cl_maren"]'); assert.ok(audio);
  await act(async () => { pointer(audio, "pointerdown", 300); await new Promise(resolve => setTimeout(resolve, 470)); });
  assert.ok(find('dialog[open] [role="menu"]')); assert.equal(timelineCommands().length, 0);
  const snap = find('[role="menuitemcheckbox"]'); assert.equal(snap.getAttribute("aria-checked"), "true");
  await click(snap); assert.equal(snap.getAttribute("aria-checked"), "false");
});

it("a pan cancels an unpicked clip's pending long press", async () => {
  await mount(); const audio = find('[data-clip="cl_maren"]');
  await act(async () => { pointer(audio, "pointerdown", 300); pointer(window, "pointermove", 315); await new Promise(resolve => setTimeout(resolve, 470)); pointer(window, "pointerup", 315); });
  assert.equal(find('dialog[open] [role="menu"]'), null); assert.equal(timelineCommands().length, 0);
});

it("remote Library disables import and the store refuses it before sending", async () => {
  await mount(390, true); await click(find('.fy-cut-tools button:first-child'));
  assert.ok(find('.fy-cut-library-import').hasAttribute("disabled")); assert.match(find('.fy-cut-library-import').textContent!, /on the desktop app/);
  const result = importEditorMedia(fixture.world!.meta.worldId, { productionId: "saltlight", destination: "library", sourceFingerprint: "fixture", baseRevision: 0 });
  assert.equal(result.requestId, null); assert.match(result.reason!, /desktop app/); assert.equal(sent.filter(m => m.kind === "upload-artifacts").length, 0);
});

it("trim steps a single frame", async () => {
  await mount(); await click(find('[data-clip="cl_12"]')); await click(find('.fy-cut-tools button:nth-child(3)'));
  const input = find('.fy-cut-trim-sheet input[aria-label="In timecode"]') as HTMLInputElement;
  assert.equal(input.getAttribute('inputMode'), "decimal"); assert.equal(input.value, "0:00.00");
  await click(find('.fy-cut-trim-sheet [aria-label="In one frame later"]'));
  assert.deepEqual(timelineCommands()[0], { kind: "trim", clipId: "cl_12", edge: "start", deltaFrames: 1 });
});
it("trim parses compact source timecodes", async () => {
  await mount(); await click(find('[data-clip="cl_12"]')); await click(find('.fy-cut-tools button:nth-child(3)'));
  const input = find('.fy-cut-trim-sheet input[aria-label="In timecode"]') as HTMLInputElement;
  input.value = "0:00.12";
  await act(async () => props(input).onBlur!({ currentTarget: input } as never));
  assert.deepEqual(timelineCommands()[0], { kind: "trim", clipId: "cl_12", edge: "start", deltaFrames: 12 });
});

it("a reversed clip's phone trim reads and takes the timeline's own times", async () => {
  // Its head is its source's end, so a source time typed as an offset from the head named the
  // wrong frame: Out stayed where it was and each entry shortened the clip again.
  const state = await mount(390, false, undefined, false, false, false, true);
  const timeline = state.world!.productions[0]!.timeline, clip = timeline?.status === "ready" ? timeline.timeline.tracks.find(track => track.kind === "picture")!.clips.find(row => row.id === "cl_12")! : assert.fail("the fixture saves a timeline");
  const shown = (frames: number) => `${Math.floor(frames / 24 / 60)}:${String(Math.floor(frames / 24) % 60).padStart(2, "0")}.${String(frames % 24).padStart(2, "0")}`;
  await click(find('[data-clip="cl_12"]')); await click(find('.fy-cut-tools button:nth-child(3)'));
  const start = find('.fy-cut-trim-sheet input[aria-label="In timecode"]') as HTMLInputElement, end = find('.fy-cut-trim-sheet input[aria-label="Out timecode"]') as HTMLInputElement;
  assert.equal(start.value, shown(clip.startFrame)); assert.equal(end.value, shown(clip.startFrame + clip.durationFrames));
  end.value = shown(clip.startFrame + clip.durationFrames - 10);
  await act(async () => props(end).onBlur!({ currentTarget: end } as never));
  assert.deepEqual(timelineCommands()[0], { kind: "trim", clipId: "cl_12", edge: "end", deltaFrames: -10 });
});

it("the inspector retains its field and uncommitted draft across phone and desktop", async () => {
  await mount(); await click(find('[data-clip="cl_12"]')); await click(find('.fy-cut-tools button:nth-child(3)'));
  const input = find('.fy-cut-trim-sheet input[aria-label="In timecode"]') as HTMLInputElement;
  await act(async () => props(input).onFocus!({ currentTarget: input } as never)); input.value = "0:00.12";
  await act(async () => { width = 1360; for (const listener of listeners) listener(); });
  assert.equal(find('input[aria-label="In timecode"]'), input); assert.equal(input.value, "0:00.12");
  await act(async () => props(input).onBlur!({ currentTarget: input } as never));
  assert.deepEqual(timelineCommands()[0], { kind: "trim", clipId: "cl_12", edge: "start", deltaFrames: 12 });
});

it("the base Picture lane cannot be removed from its sheet", async () => {
  await mount(); await click(find('[aria-label="Picture lane"]'));
  assert.ok([...document.querySelectorAll('dialog[open] button')].find(button => button.textContent === "Remove lane")!.hasAttribute("disabled"));
});

it("phone Library places and appends shots through explicit actions", async () => {
  await mount(); await click(find('.fy-cut-tools button:first-child')); await click(find('.fy-artrow__pick'));
  const actions = [...document.querySelectorAll<HTMLElement>('.fy-artrow__actions button')];
  assert.ok(actions.find(button => button.textContent?.includes("Place at playhead")));
  await click(actions.find(button => button.textContent === "Append")!);
  assert.equal(timelineCommands()[0]?.kind, "place");
  const placement = timelineCommands()[0]; if (placement?.kind === 'place') assert.equal(placement.clip.startFrame, 67 * 24);
  assert.equal(find('.fy-artrow').getAttribute("draggable"), "false");
});

it("opens the current scene's take suggestions on a phone without entering scene trim mode (#3824)", async () => {
  const state = await mount(320);
  const before = structuredClone(state.world!.productions[0]!.timeline);
  const details = () => [...document.querySelectorAll<HTMLElement>(".fy-cut-tools button")].find(item => item.textContent === "Details");
  assert.equal(details(), undefined);
  sent = [];
  await click(find(".fy-cut-back [aria-pressed]"));
  await click(details()!);
  await click(find(".fy-taketiming button"));
  assert.match(find(".fy-cut-trim-sheet").textContent!, /Scene 3 · At the harbour/);
  assert.ok(!find('[aria-label="Suggested takes"]'));
  assert.match(find(".fy-taketiming").textContent!, /420 frames · 17.500 s.*timing only/i);
  assert.doesNotMatch(find(".fy-taketiming").textContent!, /HappyWan would request|Build Take Score/);

  const next = structuredClone(state);
  const world = next.world!, production = world.productions[0]!;
  const board = { ...world.artifacts[0]!, id: "ar_01J8G0000000000000000000ZX", kind: "image" as const, file: "harbour.png" };
  world.artifacts.push(board);
  for (const id of ["sh_06", "sh_07"]) production.selections[id] = { trimInSec: 0, startFrameArtifactId: board.id };
  await act(async () => { __setStateForTest(next); });
  assert.match(find('[aria-label="Suggested takes"]').textContent!, /Shots 6, 7 · 18 s/);
  assert.match(find(".fy-taketiming").textContent!, /Trim 12 frames from the end/);
  assert.equal(find(".fy-scenecap--out"), null);
  assert.deepEqual(sent, []);
  assert.deepEqual(production.timeline, before);
  assert.deepEqual(state.world!.productions[0]!.timeline, before);
});

it("phone Split cuts the picture at the held playhead before a clip is picked", async () => {
  await mount(); await click(find('[aria-label="Next frame"]'));
  assert.equal(find('[data-clip][aria-pressed="true"]'), null);
  // By its word: the foot's order is Library, Text, Split (turn 277, 277h).
  await click([...document.querySelectorAll<HTMLElement>(".fy-cut-tools > button")].find(button => button.textContent === "Split")!);
  const command = timelineCommands()[0]; assert.equal(command?.kind, "split");
  if (command?.kind === "split") { assert.equal(command.clipId, "cl_6"); assert.equal(command.atFrame, 1); }
});

it("Fold ruler presses seek without a drag", async () => {
  await mount(984); const ruler = find('[aria-label="Seek"]');
  await act(async () => { pointer(ruler, "pointerdown", 500); pointer(ruler, "pointerup", 500); });
  assert.ok(Number(ruler.getAttribute("aria-valuenow")) > 0);
});
it("ordinary phone wheel input scrolls and only a pinch modifier zooms", async () => {
  await mount(); const canvas = find('.fy-timeline__canvas');
  const wheel = (ctrlKey: boolean) => { const event = new dom.Event("wheel", {bubbles:true,cancelable:true}); Object.assign(event,{deltaY:-100,ctrlKey}); canvas.dispatchEvent(event); return event; };
  let ordinary: Event | undefined, pinch: Event | undefined;
  await act(async () => { ordinary = wheel(false); pinch = wheel(true); });
  assert.equal(ordinary!.defaultPrevented, false); assert.equal(pinch!.defaultPrevented, true);
});
for (const pointerType of ["mouse", "pen"]) it(`${pointerType} starts a direct drag on a coarse-pointer device`, () => {
  const target = document.createElement("button"); document.body.append(target);
  const clip: TimelineClip = {id:"cl_test",startFrame:100,durationFrames:100,sourceInFrames:0,source:{kind:"artifact",artifactId:"ar_sound",label:"Sound"}};
  const started = startClipGesture({event:{button:0,pointerId:1,pointerType,clientX:100,currentTarget:target,preventDefault(){},stopPropagation(){}},selected:false,lane:target,canvas:null,clip,totalFrames:1000,gesture:"move",snapFrames:null,onUpdate(){},onEnd(){}});
  assert.equal(started, true); pointer(target,"pointerup",100);
});
it("a film of several scenes draws them as a strip at every width, with no Scene labels toggle (turn 293a)", async () => {
  await mount(1360);
  assert.equal(dom.document.querySelector('[aria-label="Scene labels"]'), null);
  assert.deepEqual([...dom.document.querySelectorAll(".fy-scenestrip .fy-sceneband")].map(band => band.getAttribute("title")), ["3 · At the harbour", "4 · The verse rises"]);
  await act(async () => { width=984; for(const listener of listeners) listener(); });
  assert.equal(dom.document.querySelectorAll(".fy-scenestrip .fy-sceneband").length, 2);
  assert.equal(dom.document.querySelector('[aria-label="Scene labels"]'), null);
});
it("Append preserves the remembered empty tail", async () => {
  await mount(390,false,90*24); await click(find('.fy-cut-tools button:first-child')); await click(find('.fy-artrow__pick'));
  await click([...document.querySelectorAll<HTMLElement>('.fy-artrow__actions button')].find(button=>button.textContent==='Append')!);
  const command=timelineCommands()[0]; assert.equal(command?.kind,"place"); if(command?.kind==='place')assert.equal(command.clip.startFrame,90*24);
});
it("remote file drops show a refusal and never advertise a copy", async () => {
  await mount(390,true); const outer = find('[data-screen="cut"]'), transfer={types:["Files"],files:[new File(["test"],"test.mp4")],dropEffect:"copy"};
  await act(async()=>{props(outer).onDragOver!({defaultPrevented:false,dataTransfer:transfer,preventDefault(){}} as never);props(outer).onDrop!({defaultPrevented:false,dataTransfer:transfer,preventDefault(){}} as never);});
  assert.equal(transfer.dropEffect,"none"); assert.match(document.body.textContent!,/Import media on the desktop app/); assert.equal(sent.some(message=>message.kind==='upload-artifacts'),false);
});
it("confirming Add shots resets the phone picker to Scene", async () => {
  width=390; const host=document.createElement("div"); document.body.append(host); root=createRoot(host);
  const render=(open:boolean)=>root!.render(<AddToLibraryDialog open={open} production={fixture.world!.productions[0]!} library={[]} onClose={()=>render(false)} onAdd={()=>render(false)} />);
  await act(async()=>render(true));
  await act(async()=>props(find('.fy-libpick__row input')).onChange!({} as never));
  await click(find('.fy-libpick__confirm')); await click(find('.fy-libpick__confirm'));
  await act(async()=>render(true));
  assert.match(find('.fy-cut-pick-steps [aria-current="step"]').textContent!,/Scene/);
});
