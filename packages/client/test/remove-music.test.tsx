import assert from "node:assert/strict";
import { it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes } from "react-router";
import { applyTimelineCommands, formatMicroUsd, mediaPlacementCommands, seedEmptyPictureTimeline, type ClientMessage, type ClientState } from "@arke-studio/contracts";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { CutScreen } from "../src/screens/cut.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/** Remove music on a Cut clip (issue 3564): priced on the first press, sent on the second, followed beside the Cut. */
const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { innerWidth: 1024, innerHeight: 768, matchMedia: (media: string) => ({ matches: false, media }) });
Object.assign(dom.HTMLElement.prototype, { focus() {} });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), { pause() {}, play: () => Promise.resolve() });
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement,
  HTMLMediaElement: dom.HTMLMediaElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });

const SEPARATION = {
  id: "seed_audio_1_5_separation", provider: "higgsfield", capability: "sound-separation", displayName: "Seed Audio 1.5 separation",
  accepts: { referenceImages: 0, referenceAudio: 1, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 2048, audioFormat: "wav", maxReferenceAudioFileSec: 120, maxReferenceAudioSec: 120 },
  pricing: { kind: "perSecond", microUsdPerSecond: 1325 },
};

function stateWithVideo(options: { upper?: boolean; muted?: boolean; offered?: boolean } = {}): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  if (options.offered !== false) state.app.manifest = { manifestVersion: 1, generated: "2026-12-09", dialogueGuidance: [], models: [SEPARATION] } as never;
  const p = state.world!.productions[0]!;
  p.scenes = []; p.spine = null; p.cut = { audio: [], overlays: [] };
  const video = { ...state.world!.artifacts[0]!, kind: "video" as const, file: "club.mp4", mediaInfo: { durationSec: 12, hasAudio: true } };
  state.world!.artifacts = [video];
  const empty = seedEmptyPictureTimeline(p);
  let timeline = applyTimelineCommands(empty, mediaPlacementCommands(empty, [video], "append", () => "cl_club"));
  if (options.upper) {
    const clip = timeline.tracks[0]!.clips[0]!;
    timeline = applyTimelineCommands(applyTimelineCommands(timeline, [{ kind: "delete", clipId: clip.id }]), [
      { kind: "add-track", trackId: "tr_upper", trackKind: "picture", name: "Upper" },
      { kind: "place", trackId: "tr_upper", clip },
    ]);
  }
  if (options.muted) timeline = applyTimelineCommands(timeline, [{ kind: "set-clip-audio", clipId: "cl_club", audio: "mute" }]);
  p.timeline = { status: "ready", timeline };
  return state;
}

async function mount(state: ClientState) {
  const sent: ClientMessage[] = [];
  const bridge = { appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json)); } };
  Object.assign(window, { arke: bridge });
  __setBridgeForTest(bridge);
  __setStateForTest(state);
  const container = document.createElement("div"); document.body.append(container); const root = createRoot(container);
  await act(async () => root.render(<MemoryRouter initialEntries={[`/w/${state.world!.meta.worldId}/p/${state.world!.productions[0]!.meta.id}/cut`]}>
    <Routes><Route path="/w/:worldId/p/:prodId/cut" element={<CutScreen />} /></Routes>
  </MemoryRouter>));
  const openMenu = async () => {
    const event = new Event("contextmenu", { bubbles: true, cancelable: true }); Object.assign(event, { clientX: 100, clientY: 100 });
    await act(async () => { container.querySelector('[data-clip="cl_club"]')!.dispatchEvent(event); });
  };
  const item = () => document.querySelector<HTMLButtonElement>('[role="menu"] [data-action="remove-music"]');
  const asked = () => sent.filter((message): message is Extract<ClientMessage, { kind: "remove-clip-music" }> => message.kind === "remove-clip-music");
  const answer = (requestId: string, rest: Record<string, unknown>) => act(async () => __applyEventForTest({ type: "clip.music", at: "2026-12-09T12:00:00Z",
    requestId, worldId: state.world!.meta.worldId, productionId: state.world!.productions[0]!.meta.id, clipId: "cl_club", ...rest } as never));
  return { container, sent, openMenu, item, asked, answer,
    async close() { await act(async () => root.unmount()); container.remove(); Reflect.deleteProperty(window, "arke"); __setBridgeForTest(null); } };
}

for (const upper of [false, true]) {
  it(`prices Remove music on the first press and sends it on the second, from a ${upper ? "video overlay" : "main picture"} clip`, async () => {
    const screen = await mount(stateWithVideo({ upper }));
    try {
      await screen.openMenu();
      assert.equal(screen.item()?.textContent?.trim(), "Remove music");
      assert.equal(screen.item()!.getAttribute("aria-disabled"), "false");
      await act(async () => screen.item()!.click());
      const quote = screen.asked()[0]!;
      assert.deepEqual([quote.clipId, quote.quoteOnly, quote.quoteToken], ["cl_club", true, undefined], "the first press only asks the price");
      assert.ok(screen.item(), "the menu stays open for the price");
      await screen.answer(quote.requestId, { disposition: "quoted", quote: { token: "tok", estimatedMicroUsd: 17_225, durationSec: 12 } });
      assert.equal(screen.item()!.textContent!.trim(), `Remove music · ${formatMicroUsd(17_225)}`);
      await act(async () => screen.item()!.click());
      const run = screen.asked()[1]!;
      assert.deepEqual([run.clipId, run.quoteOnly, run.quoteToken], ["cl_club", undefined, "tok"], "the second press sends against the quote");
      assert.equal(screen.item(), null, "the menu closes once it is sent");
      assert.match(screen.container.querySelector('[role="status"].fy-timeline__refusal')!.textContent!, /Removing music · .*…/);
      await screen.openMenu();
      assert.equal(screen.item()!.getAttribute("aria-disabled"), "true", "one separation of a clip at a time");
      assert.match(document.querySelector('[role="menu"]')!.textContent!, /Removing music…/);
      await screen.answer(run.requestId, { disposition: "running" });
      await screen.answer(run.requestId, { disposition: "made", artifactId: "ar_01J8G0000000000000000000ZZ", placed: true });
      assert.equal(screen.container.querySelector('[role="status"].fy-timeline__refusal'), null, "a placed dialogue is the Cut's own news");
    } finally { await screen.close(); }
  });
}

it("says why a muted clip, or a build without the route, cannot remove music, and sends nothing", async () => {
  for (const [options, reason] of [[{ muted: true }, /muted/], [{ offered: false }, /not available/]] as const) {
    const screen = await mount(stateWithVideo(options));
    try {
      await screen.openMenu();
      const item = screen.item()!;
      assert.equal(item.getAttribute("aria-disabled"), "true");
      assert.match(document.getElementById(item.getAttribute("aria-describedby")!)!.textContent!, reason);
      await act(async () => item.click());
      assert.equal(screen.asked().length, 0);
    } finally { await screen.close(); }
  }
});

it("says a refused separation beside the Cut until it is dismissed", async () => {
  const screen = await mount(stateWithVideo());
  try {
    await screen.openMenu();
    await act(async () => screen.item()!.click());
    await screen.answer(screen.asked()[0]!.requestId, { disposition: "quoted", quote: { token: "tok", estimatedMicroUsd: 17_225, durationSec: 12 } });
    await act(async () => screen.item()!.click());
    await screen.answer(screen.asked()[1]!.requestId, { disposition: "refused", reason: "Higgsfield is not ready. Check it in Settings" });
    const line = screen.container.querySelector<HTMLElement>('[role="status"].fy-timeline__refusal')!;
    assert.match(line.textContent!, /Music not removed · .* · Higgsfield is not ready/);
    await act(async () => [...line.querySelectorAll("button")].find(button => button.textContent === "Dismiss")!.click());
    assert.equal(screen.container.querySelector('[role="status"].fy-timeline__refusal'), null);
  } finally { await screen.close(); }
});
