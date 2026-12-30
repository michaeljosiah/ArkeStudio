import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  ClientStateSchema,
  buildRenderPlan, filmDeliveryRefusal, happyWanEstimate, TopviewDecisionSchema, ulid, type ReturnSyncReview,
  legacySceneView,
  orderedShots,
  filmReturnSources,
  seedEmptyPictureTimeline,
  seedSpinePictureTimeline,
  seedStoryPictureTimeline,
  type ClientMessage,
  type ClientState,
} from "@arke-studio/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes } from "react-router";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { CutScreen } from "../src/screens/cut.js";
import { dialogRoot } from "./dialog-root.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * Delivery is the editor's export sheet (SPEC-039 T-5): `/exports` lands on `/cut?export=1`, and
 * the Exports screen these cases were first written against is gone. Every refusal it proved is
 * proved here against the sheet — a story with nothing saved, an invalid record, a song not yet
 * opened on the timeline whatever its master's state, a master that has left the world, a
 * placement with no picture — and so is the gap that exports as a slate (issue 405).
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, {
  matchMedia: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
});
Object.assign(dom.HTMLElement.prototype, { focus() {}, scrollIntoView() {} });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), { pause() {}, play: () => Promise.resolve() });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLMediaElement: dom.HTMLMediaElement,
  Node: dom.Node,
  Event: dom.Event,
  KeyboardEvent: dom.window.KeyboardEvent ?? dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const TRACK = "ar_01J8G0000000000000000000T1";
const BELLS = "ar_01J8G0000000000000000000R1";
const CLIP = "tk_01J8F0000000000000000000B2";
const AT = "2026-08-20T12:00:00Z";
const HASH = `sha256:${"a".repeat(64)}`;
/** The three resolutions, by the word each chip ends on. */
const RESOLUTIONS = ["master", "vertical", "review"] as const;

type TrackState = "missing" | "unmeasured" | "silent" | "audio";

function spineState(trackState: TrackState, withUnanchoredShot = false): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const world = state.world!;
  const production = world.productions[0]!;

  production.scenes[0]!.order = 1;
  if (withUnanchoredShot) {
    const scene = {
      id: "sc_05",
      number: 5,
      order: 2,
      slug: "after-the-song",
      title: "After the song",
      status: "accepted",
      version: 1,
      shots: [
        {
          id: "sh_14",
          number: 14,
          title: "The water settles",
          description: "The harbour falls still.",
          durationSec: 3,
        },
      ],
    } as (typeof production.scenes)[number];
    production.scenes.push(scene);
    production.sceneFiles[scene.id] = "after-the-song";
  }

  production.spine = {
    schemaVersion: 1,
    revision: 1,
    trackArtifactId: TRACK,
    markers: [],
    // Deliberately stored out of play order: time, not object or scene order, is authoritative.
    anchors: {
      sh_12: { startSec: 10, endSec: 18, clipAudio: { mode: "mute" } },
      sh_13: { startSec: 0, endSec: 6, clipAudio: { mode: "mute" } },
    },
    updatedAt: AT,
  };
  production.takeMediaInfo = {
    [CLIP]: { sourceHash: HASH, mediaInfo: { durationSec: 12, hasAudio: true }, probedAt: AT },
  };

  if (trackState !== "missing") {
    const mediaInfo =
      trackState === "unmeasured" ? {} : { mediaInfo: { durationSec: 20, hasAudio: trackState === "audio" } };
    world.artifacts.push({
      id: TRACK,
      kind: "audio",
      file: "master.wav",
      hash: "sha256:6a1e02b9c44d7f32",
      origin: { by: "user" },
      links: [],
      created: AT,
      ...mediaInfo,
    } as (typeof world.artifacts)[number]);
  }

  return ClientStateSchema.parse(state);
}

/** The song, opened on the timeline as its first assembly (SPEC-037 R-13). */
function withSongTimeline(state: ClientState): ClientState {
  const production = state.world!.productions[0]!;
  production.timeline = { status: "ready", timeline: seedSpinePictureTimeline(production, production.spine!, 20) };
  return ClientStateSchema.parse(state);
}

/** A production with no story: what is on its timeline is the film (issue 453). */
function storylessState(): { state: ClientState; production: NonNullable<ClientState["world"]>["productions"][number] } {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const production = state.world!.productions[0]!;
  production.scenes = [];
  production.sceneFiles = {};
  return { state, production };
}

interface Mounted {
  /** The body: where the sheets are drawn. The screen itself is in `host`. */
  container: HTMLElement;
  host: HTMLElement;
  root: Root;
  sent: ClientMessage[];
}

function bridge(sent: ClientMessage[]) {
  return {
    appVersion: "test",
    platform: "test",
    connect: () => {},
    subscribe: () => {},
    send: (json: string) => sent.push(JSON.parse(json) as ClientMessage),
  } as unknown as NonNullable<Window["arke"]>;
}

/** The editor with the sheet up, exactly as the Exports address lands (SPEC-039 R-1). */
async function mountSheet(state: ClientState): Promise<Mounted> {
  const sent: ClientMessage[] = [];
  __setBridgeForTest(bridge(sent));
  __setStateForTest(state);
  const world = state.world!;
  const production = world.productions[0]!;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[`/w/${world.meta.worldId}/p/${production.meta.id}/cut?export=1`]}>
        <Routes>
          <Route path="/w/:worldId/p/:prodId/cut" element={<CutScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  });
  return { container: dialogRoot(container), host: container, root, sent };
}

async function unmount(mounted: Mounted): Promise<void> {
  await act(async () => mounted.root.unmount());
  mounted.host.remove();
}

function sheet(mounted: Mounted): HTMLElement {
  const found = mounted.container.querySelector<HTMLElement>('[data-testid="export-sheet"]');
  assert.ok(found, "the export sheet is up");
  return found;
}

/** The dialog subtitle carries the runtime and coverage of a renderable film. */
function meta(mounted: Mounted): string {
  return mounted.container.querySelector(".fy-editordialog__sub")?.textContent ?? "";
}

function warnings(mounted: Mounted): string[] {
  return [...sheet(mounted).querySelectorAll(".fy-exsheet__warn")].map((node) => node.textContent ?? "");
}

function primary(mounted: Mounted): HTMLButtonElement {
  const button = [...mounted.container.querySelectorAll<HTMLButtonElement>(".fy-libpick__confirm")].find((node) =>
    node.textContent?.startsWith("Export"),
  );
  assert.ok(button, "the sheet's primary is rendered");
  return button;
}

function action(mounted: Mounted): { text: string; disabled: boolean } {
  const button = primary(mounted);
  return { text: button.textContent ?? "", disabled: button.disabled };
}

function resolutionChip(mounted: Mounted, label: string): HTMLButtonElement {
  const chip = [...sheet(mounted).querySelectorAll<HTMLButtonElement>('[aria-label="Resolution"] .fy-exsheet__chip')].find((node) =>
    node.textContent?.endsWith(label),
  );
  assert.ok(chip, `the ${label} resolution is offered`);
  return chip;
}

async function chooseResolution(mounted: Mounted, label: string): Promise<void> {
  await act(async () => resolutionChip(mounted, label).click());
  assert.equal(resolutionChip(mounted, label).getAttribute("aria-pressed"), "true", `${label} is selected`);
}

function sizeChip(mounted: Mounted, label: string): HTMLButtonElement {
  const chip = [...sheet(mounted).querySelectorAll<HTMLButtonElement>('[aria-label="Size"] .fy-exsheet__chip')].find((node) => node.textContent === label);
  assert.ok(chip, `${label} is offered`);
  return chip;
}

function sizeField(mounted: Mounted): HTMLInputElement {
  const field = sheet(mounted).querySelector<HTMLInputElement>('[aria-label="Size"] input');
  assert.ok(field, "the size is a field");
  return field;
}

/** Typed as a person types it: linkedom's input events never reach React, so its own handler is called. */
async function typeSize(mounted: Mounted, text: string): Promise<void> {
  const field = sizeField(mounted);
  const key = Object.keys(field).find((candidate) => candidate.startsWith("__reactProps$"))!;
  await act(async () => (field as unknown as Record<string, { onChange(event: unknown): void }>)[key]!.onChange({ target: { value: text } }));
}

function exportsSent(mounted: Mounted): Extract<ClientMessage, { kind: "export-cut" }>[] {
  return mounted.sent.filter((message): message is Extract<ClientMessage, { kind: "export-cut" }> => message.kind === "export-cut");
}

/** The song clock's one way onto the timeline (SPEC-037 R-13); the Cut offers it only for a master it can cut against. */
function openOnTimeline(mounted: Mounted): HTMLButtonElement | undefined {
  // One register in the toolbar (issue 1010): the control is a glyph, named by its label.
  return mounted.container.querySelector<HTMLButtonElement>('button[aria-label="Open on the timeline"]') ?? undefined;
}

function renderCut(state: ClientState): HTMLElement {
  __setStateForTest(state);
  const world = state.world!;
  const production = world.productions[0]!;
  const path = `/w/${world.meta.worldId}/p/${production.meta.id}/cut`;
  const html = renderToString(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/w/:worldId/p/:prodId/cut" element={<CutScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  return parseHTML(`<main>${html}</main>`).document.querySelector("main")!;
}

function spineLane(container: HTMLElement): string[] {
  const lane = [...container.querySelectorAll<HTMLElement>(".fy-track__lane")].find((node) =>
    node.querySelector(".fy-cutseg--black"),
  );
  assert.ok(lane, "the spine picture lane is rendered");
  return [...lane.children].map((child) => `${child.className}:${child.textContent ?? ""}`);
}

afterEach(() => {
  __setBridgeForTest(null);
  document.body.replaceChildren();
});

describe("export audio status (#908)", () => {
  it("warns on a review copy and holds both masters when a returned voice plays over its guide (#3828)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const p = state.world!.productions[0]!, take = p.takes.find(item => item.id === CLIP)!;
    const productionId = p.meta.id, quoteId = ulid(), performanceId = "pf_" + ulid();
    const approvalId = ulid();
    const shotId = "sh_12", sceneId = "sc_04", speakerSheetId = "maren-kest";
    p.meta.kind = "series";
    p.cut = { audio: [], overlays: [] };
    const scene = p.scenes[0]!;
    assert.ok("shots" in scene);
    scene.order = 1;
    p.scenes.push({ ...scene, id: "sc_05", number: 5, order: 2, slug: "next", title: "Next", shots: [scene.shots.pop()!] });
    p.episodes = [{ id: "ep_one", version: 1, order: 1, title: "One", scenes: [sceneId] },
      { id: "ep_two", version: 1, order: 2, title: "Two", scenes: ["sc_05"] }];
    p.takeMediaInfo = { [CLIP]: { sourceHash: HASH, probedAt: AT, mediaInfo: { durationSec: 4, hasAudio: true } } };
    take.provider = "topview";
    take.params.topviewDecision = TopviewDecisionSchema.parse({
      approvedAt: AT,
      quote: { id: quoteId, digest: HASH, payableMicros: 2000000, listMicros: 2000000, balanceMicros: 7000000, expiresAt: AT, account: HASH },
      approval: { kind: "approve-topview-take", requestId: ulid(), worldId: ulid(), productionId, quoteId, digest: HASH,
        payableMicros: 2000000, microUsdPerCredit: 50000, allowUploadAndSpend: true, reviewedRightsAndLikenesses: true, acceptsUnreservedPrice: true },
      request: { productionId, sceneId, approvalId, approvalDigest: HASH, provider: "Topview",
        endpoint: "/v1/common_task/omni_reference/task/submit", model: "HappyWan", omniReferenceTaskType: "auto",
        generatingCount: 1, aspectRatio: "16:9", resolution: 720, frameRate: 24, durationFrames: 96, ...happyWanEstimate(96, 24, 720),
        pieces: [{ clipId: "one", shotId, startFrame: 0, endFrame: 96, takeStart: 0, takeEnd: 96, sceneStart: 0 }],
        inputImages: [], inputAudios: [{ name: "Audio1", digest: HASH, durationSec: 2,
          bindings: [{ role: "guide", subject: speakerSheetId, shotId, path: "guide.wav" }] }],
        dialogueCues: [{ performanceId, speaker: "Maren", text: "Listen.", startFrame: 12, endFrame: 60, wholeReading: true,
          guide: { name: "Audio1", sourceInSec: 0, sourceOutSec: 2, startSample: 0, endSample: 96000 } }],
        sound: "mute-return-keep-master", prompt: "Listen." },
    });
    p.performances.push({ id: performanceId, kind: "scratch", file: "read.wav",
      target: { productionId, sceneId, shotId, speakerSheetId, sceneVersion: 2, authoredTextHash: HASH },
      provenance: { outputHash: HASH, outputTechnical: { durationSec: 2 } } } as typeof p.performances[number]);
    const timeline = seedStoryPictureTimeline(p);
    timeline.tracks[0]!.clips[0]!.audio = "keep";
    timeline.tracks.push({ kind: "dialogue", id: "tr_read", order: 1, muted: false, name: "Dialogue",
      clips: [{ id: "cl_read", startFrame: 12, durationFrames: 48,
      sourceInFrames: 0, source: { kind: "performance", performanceId, shotId, sourceHash: HASH, label: "Maren", leadInSec: .5,
        timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } } }] });
    p.timeline = { status: "ready", timeline };
    const pin = (startSec: number) => {
      const path = `productions/${productionId}/performances/${performanceId}/read.wav`;
      p.animaticApprovals = [{ format: 1, requestId: approvalId, productionId, sceneId, sceneVersion: 2,
        revision: timeline.revision, approvedAt: AT, digest: HASH, media: [],
        snapshot: JSON.stringify({ startFrame: 0, slots: [{ clipId: timeline.tracks[0]!.clips[0]!.id, startFrame: 0 }],
          plan: { audio: [{ clipId: "cl_read", path, role: "dialogue", startSec,
          endSec: startSec + 2, sourceInSec: 0 }] }, cues: { cl_read: { sourceId: performanceId } } }) }];
    };
    pin(.5);
    const before = structuredClone(timeline);
    const mounted = await mountSheet(state);
    try {
      await chooseResolution(mounted, "review");
      assert.match(warnings(mounted).join(" "), /recording overlap at Cut frame 12/);
      assert.equal(primary(mounted).disabled, false);
      for (const preset of ["master", "vertical master", "vertical"]) {
        await chooseResolution(mounted, preset);
        assert.match(warnings(mounted).join(" "), /Mute the take/);
        assert.equal(primary(mounted).disabled, true);
        assert.match(sheet(mounted).querySelector(".fy-exsheet__episode")!.textContent!, /Mute the take/);
        assert.match(sheet(mounted).querySelectorAll(".fy-exsheet__episode")[1]!.textContent!, /Export episode/);
      }
      assert.deepEqual(timeline, before);
      assert.ok(!mounted.sent.some(item => item.kind === "export-cut"));
    } finally { await unmount(mounted); }
    timeline.tracks[0]!.clips[0]!.audio = "mute";
    const voice = timeline.tracks.find(track => track.id === "tr_read")!;
    voice.temporary = true;
    const rehearsal = await mountSheet(state);
    try {
      await chooseResolution(rehearsal, "review");
      assert.match(warnings(rehearsal).join(" "), /Temporary track.*Dialogue.*Cut frame 12/);
      assert.equal(primary(rehearsal).disabled, false);
      await chooseResolution(rehearsal, "master");
      assert.equal(primary(rehearsal).disabled, true);
      assert.match(sheet(rehearsal).querySelectorAll(".fy-exsheet__episode")[1]!.textContent!, /Export episode/);
      assert.ok(!rehearsal.sent.some(item => item.kind === "export-cut"));
    } finally { await unmount(rehearsal); }
    delete voice.temporary;
    const muted = await mountSheet(state);
    try {
      await chooseResolution(muted, "master");
      assert.equal(primary(muted).disabled, false);
      assert.doesNotMatch(sheet(muted).textContent!, /Mute the take/);
    } finally { await unmount(muted); }
    const flagged = structuredClone(state);
    const series = flagged.world!.productions[0]!;
    const source = series.takes.find(item => item.id === CLIP)!;
    source.mediaHash = HASH;
    series.takeMediaInfo[CLIP]!.mediaInfo.hasVideo = true;
    source.params.topviewPicture = { format: 1, sourceHash: HASH, durationSec: 4, width: 96, height: 54,
      samples: [{ at: 0 }, { at: .25, finding: "flash" },
        ...Array.from({ length: 14 }, (_, i) => ({ at: (i + 2) / 4 })), { at: 95 / 24 }] };
    const picture = await mountSheet(flagged);
    try {
      await chooseResolution(picture, "review");
      assert.match(warnings(picture).join(" "), /Cut frame 6.*Take diagnostics.*source frame 6/);
      assert.equal(primary(picture).disabled, false);
      await chooseResolution(picture, "master");
      assert.equal(primary(picture).disabled, true);
      const episodes = sheet(picture).querySelectorAll(".fy-exsheet__episode");
      assert.match(episodes[0]!.textContent!, /Cut frame 6/);
      assert.match(episodes[1]!.textContent!, /Export episode/);
    } finally { await unmount(picture); }
    const rendered = buildRenderPlan({ production: p, artifacts: state.world!.artifacts, timeline: p.timeline,
      scope: { kind: "production" }, preset: "master" });
    assert.ok(rendered.ok);
    const { plan } = rendered;
    const read = plan.audio.find(item => item.clipId === "cl_read")!;
    const savedScore = TopviewDecisionSchema.parse(take.params.topviewDecision);
    take.params.topviewDecision = { ...savedScore, request: { ...savedScore.request, sound: "checked-return-or-master" } };
    const raw = { ...read, path: `productions/${productionId}/takes/${take.id}/${take.media}` };
    assert.match(filmDeliveryRefusal(p, { ...plan, audio: [raw] })!, /Restore Maren/);
    assert.match(filmDeliveryRefusal(p, { ...plan, audio: [read, raw] })!, /recording overlap/);
    take.params.topviewDecision = savedScore;
    const check = (audio: typeof plan.audio) => filmDeliveryRefusal(p, { ...plan, audio });
    assert.equal(check([read]), null);
    const interval = { approvalId, approvalDigest: HASH, sourceId: take.id, sourceHash: HASH, takeId: take.id,
      clipId: "one", performanceId, masterHash: HASH, sceneStart: 12, sourceIn: 12, sourceEnd: 60 };
    take.mediaHash = HASH;
    p.animaticApprovals![0]!.media.push({ path: read.path, hash: HASH, file: HASH.slice(7) + ".wav" });
    assert.match(check([read])!, /Maren.*needs review.*Cut frame 12/);
    const unchecked = await mountSheet(state);
    try {
      await chooseResolution(unchecked, "review");
      assert.equal(primary(unchecked).disabled, false);
      assert.match(warnings(unchecked).join(" "), /needs review.*Cut frame 12/);
      await chooseResolution(unchecked, "master");
      assert.equal(primary(unchecked).disabled, true);
      assert.match(sheet(unchecked).querySelectorAll(".fy-exsheet__episode")[1]!.textContent!, /Export episode/);
    } finally { await unmount(unchecked); }
    const mark = (decision: ReturnSyncReview["decision"]) => {
      const rows = p.returnSyncReviews ??= [];
      rows.push({ format: 1, ts: AT, by: "user", productionId, requestId: ulid(),
        previousId: rows.at(-1)?.requestId ?? null, interval, decision });
    };
    mark({ kind: "repair" });
    assert.match(check([read])!, /Maren.*needs repair.*Cut frame 12/);
    const slipped = structuredClone(p);
    if (slipped.timeline?.status !== "ready") throw new Error("Expected the saved Cut.");
    delete slipped.selections[shotId];
    const patch = { id: "cl_patch" as const, startFrame: 12, durationFrames: 3, sourceInFrames: 84, audio: "mute" as const,
      source: { kind: "take" as const, takeId: take.id, label: "Another part of the pass" } };
    slipped.timeline.timeline.tracks.push({ id: "tr_patch", kind: "picture", name: "Cutaway", order: 4, muted: false, clips: [patch] });
    const excerpt = (endFrame: number, startFrame = 12) => {
      const result = buildRenderPlan({ production: slipped, artifacts: state.world!.artifacts, timeline: slipped.timeline,
        scope: { kind: "range", startFrame, endFrame }, preset: "master" });
      assert.ok(result.ok);
      return filmDeliveryRefusal(slipped, result.plan);
    };
    assert.equal(excerpt(13), null, "frame 84 is outside the unresolved passage");
    patch.sourceInFrames = 10;
    assert.equal(excerpt(14), null, "ending exactly at the repair is safe");
    assert.match(excerpt(15)!, /needs repair at Cut frame 14/);
    Object.assign(patch, { sourceInFrames: 59, reverse: true, visual: { opacity: .5 } });
    assert.equal(excerpt(14), null, "reversed frames 61 and 60 are clear");
    assert.match(excerpt(15)!, /needs repair at Cut frame 14/, "frame 59 still needs review");
    const warned = await mountSheet(state);
    try {
      await chooseResolution(warned, "review");
      assert.equal(primary(warned).disabled, false);
      assert.match(warnings(warned).join(" "), /needs repair.*Cut frame 12/);
      await chooseResolution(warned, "master");
      assert.equal(primary(warned).disabled, true);
      assert.match(sheet(warned).querySelectorAll(".fy-exsheet__episode")[1]!.textContent!, /Export episode/);
    } finally { await unmount(warned); }
    mark({ kind: "reopen" });
    assert.match(check([read])!, /review reopened.*Cut frame 12/);
    mark({ kind: "exception", reason: "The listener hides her mouth." });
    assert.equal(check([read]), null);
    slipped.returnSyncReviews = p.returnSyncReviews!;
    assert.equal(excerpt(14), null, "the cutaway uses other frames of the same movie");
    assert.match(excerpt(15)!, /Maren.*timing changed at Cut frame 14.*source frame 14/,
      "the exception covered frame 59 against a different part of the line");
    mark({ kind: "reopen" });
    mark({ kind: "matched" });
    assert.equal(check([read]), null);
    Object.assign(patch, { reverse: undefined, visual: undefined, sourceInFrames: 12 });
    assert.equal(excerpt(15, 14), null, "one frame trimmed from the middle still matches");
    patch.sourceInFrames++;
    assert.match(excerpt(15, 14)!, /timing changed at Cut frame 14.*source frame 14/);
    assert.equal(excerpt(16, 15), null, "the insert is outside the export");
    const moved = await mountSheet({ ...state, world: { ...state.world!, productions: [slipped] } });
    try {
      await chooseResolution(moved, "review");
      assert.match(warnings(moved).join(" "), /timing changed at Cut frame 12/);
      assert.equal(primary(moved).disabled, false);
      await chooseResolution(moved, "master");
      assert.equal(primary(moved).disabled, true);
      assert.equal(moved.sent.length, 0);
    } finally { await unmount(moved); }
    mark({ kind: "reopen" });
    mark({ kind: "offscreen" });
    assert.equal(check([read]), null);
    assert.match(excerpt(13)!, /timing changed at Cut frame 12/);
    Object.assign(patch, { sourceInFrames: 6, speed: 2 }); // source frames 12, 14, 16
    assert.equal(excerpt(13), null, "the first sample is still aligned");
    assert.match(excerpt(15)!, /timing changed at Cut frame 13/);
    Object.assign(patch, { visual: { opacity: 0 } });
    assert.equal(excerpt(15), null, "an invisible layer does not move the speaker");
    // A cutaway hides the mouth. It cannot stand in for the approved words.
    const covered = structuredClone(timeline);
    covered.tracks.push({ id: "tr_hands", kind: "picture", name: "Hands", order: 4, muted: false, clips: [
      { id: "cl_hands", startFrame: 12, durationFrames: 48, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: TRACK, label: "Hands" } },
    ] });
    const behindStill = (muted: boolean) => {
      covered.tracks.find(track => track.id === "tr_read")!.muted = muted;
      const timeline = { status: "ready" as const, timeline: covered };
      const production = { ...p, timeline };
      const result = buildRenderPlan({ production, timeline, preset: "master", scope: { kind: "range", startFrame: 12, endFrame: 60 },
        artifacts: [{ id: TRACK, kind: "image", file: "hands.jpg", production: productionId,
          mediaInfo: { width: 1920, height: 1080, hasAudio: false } }] });
      assert.ok(result.ok);
      assert.ok(result.plan.overlays.some(item => item.still && item.startSec === 0 && item.endSec === 2));
      return filmDeliveryRefusal(production, result.plan);
    };
    assert.equal(behindStill(false), null);
    assert.match(behindStill(true)!, /Restore Maren.*Cut frame 12/);
    mark({ kind: "reopen" });
    for (const change of [{ approvalId: ulid() }, { sourceId: "tk_other" }, { sourceHash: "sha256:" + "3".repeat(64) },
      { masterHash: "sha256:" + "4".repeat(64) }, { clipId: "another-shot" }, { performanceId: "another-line" },
      { sceneStart: 13 }, { sourceIn: 13 }, { sourceEnd: 59 }]) {
      const copy = structuredClone(p);
      for (const row of copy.returnSyncReviews!) Object.assign(row.interval, change);
      assert.match(filmDeliveryRefusal(copy, plan)!, /needs review/, "another passage cannot decide this one");
    }
    delete p.returnSyncReviews;
    pin(.5); // Older snapshots without a retained master still get the mix check.
    assert.match(check([{ ...read, startSec: read.startSec + 1 / 24 }])!, /Cut frame 12/);
    assert.match(check([{ ...read, sourceInSec: 1 / 48000 }])!, /Cut frame 12/);
    const head = { ...read, endSec: 1.5 };
    const tail = { ...read, startSec: 1.5, sourceInSec: 1 };
    assert.equal(check([tail, head]), null, "two contiguous pieces play the same master");
    assert.match(check([head, { ...tail, startSec: 1.5 + 1 / 48000, sourceInSec: 1 + 1 / 48000 }])!, /Cut frame 36/);
    const hash = p.performances.at(-1)!.provenance.outputHash;
    p.performances.at(-1)!.provenance.outputHash = "sha256:" + "9".repeat(64);
    assert.match(check([read])!, /Cut frame 12/, "same file name with different bytes");
    p.performances.at(-1)!.provenance.outputHash = hash;
    const line = timeline.tracks.find(track => track.id === "tr_read")!.clips[0]!.source;
    assert.ok(line.kind === "performance");
    line.leadInSec = .51;
    pin(.51);
    const precise = buildRenderPlan({ production: p, artifacts: state.world!.artifacts, timeline: p.timeline,
      scope: { kind: "production" }, preset: "master" });
    assert.ok(precise.ok);
    assert.equal(precise.plan.audio.find(item => item.clipId === "cl_read")!.startSec, .51);
    assert.equal(filmDeliveryRefusal(p, precise.plan), null, "do not quantize an approved .51-second lead to frame 12");
    assert.match(check([read])!, /Cut frame 12/, "the rounded lead would change the reading");
    line.leadInSec = .5;
    pin(.5);
    const insert = structuredClone(p);
    if (insert.timeline?.status !== "ready") throw new Error("Expected the saved Cut.");
    delete insert.selections[shotId];
    insert.timeline.timeline.tracks.find(track => track.id === "tr_read")!.muted = true;
    insert.timeline.timeline.tracks.push({ id: "tr_insert", kind: "picture", name: "Insert", order: 4, muted: false, clips: [
      { id: "cl_insert", startFrame: 24, durationFrames: 12, sourceInFrames: 24, audio: "mute",
        source: { kind: "take", takeId: CLIP, label: "Return" } },
    ] });
    const upper = buildRenderPlan({ production: insert, artifacts: state.world!.artifacts, timeline: insert.timeline,
      scope: { kind: "production" }, preset: "master" });
    assert.ok(upper.ok);
    const pass = { path: `productions/${productionId}/takes/${take.id}/${take.media}`, id: take.id, hash: HASH };
    assert.deepEqual(filmReturnSources(insert, upper.plan), [pass], "an upper insert needs its original return");
    assert.deepEqual(filmReturnSources(insert, { ...upper.plan, audio: [{ ...read, path: pass.path }] }), [pass],
      "picture and detached audio refer to one file");
    assert.ok(upper.plan.overlays.some(item => item.path.includes(CLIP)));
    assert.ok(!upper.plan.items.some(item => item.type === "clip" && item.path.includes(CLIP)));
    assert.match(filmDeliveryRefusal(insert, upper.plan)!, /Cut frame 24/);
    assert.equal(filmDeliveryRefusal(insert, { ...upper.plan, audio: [read] }), null);
    const layer = insert.timeline.timeline.tracks.find(track => track.id === "tr_insert")!.clips[0]!;
    for (const opacity of [0, .5]) {
      layer.visual = { opacity };
      const window = buildRenderPlan({ production: insert, artifacts: state.world!.artifacts, timeline: insert.timeline,
        scope: { kind: "range", startFrame: 27, endFrame: 30 }, preset: "master" });
      assert.ok(window.ok && window.plan.effectRender);
      assert.deepEqual(filmReturnSources(insert, window.plan), opacity === 0 ? [] : [pass]);
      if (opacity === 0) assert.equal(filmDeliveryRefusal(insert, window.plan), null, "an invisible insert needs no voice");
      else assert.match(filmDeliveryRefusal(insert, window.plan)!, /Cut frame 27/);
    }
    // Deleting the entire scene on the base track still leaves this visible insert.
    const base = insert.timeline.timeline.tracks[0]!;
    base.clips = base.clips.filter(clip => clip.source.kind === "shot" && clip.source.sceneNumber === 5);
    const withoutBase = buildRenderPlan({ production: insert, artifacts: state.world!.artifacts, timeline: insert.timeline,
      scope: { kind: "production" }, preset: "master" });
    assert.ok(withoutBase.ok);
    assert.match(filmDeliveryRefusal(insert, withoutBase.plan)!, /Cut frame 24/);
    assert.equal(filmDeliveryRefusal(insert, { ...withoutBase.plan, audio: [read] }), null);
    // Removing an opening shot without ripple leaves the next shot and its recording in place.
    const cut = structuredClone(p);
    if (cut.timeline?.status !== "ready") throw new Error("Expected a saved Cut.");
    for (const track of cut.timeline.timeline.tracks) for (const clip of track.clips) clip.startFrame += 72;
    const record = cut.animaticApprovals![0]!;
    const previous = JSON.parse(record.snapshot);
    previous.slots = [{ clipId: "cl_opening", startFrame: 0 }, { ...previous.slots[0], startFrame: 72 }];
    previous.plan.audio[0].startSec += 3;
    previous.plan.audio[0].endSec += 3;
    record.snapshot = JSON.stringify(previous);
    const saved = TopviewDecisionSchema.parse(cut.takes.find(item => item.id === CLIP)!.params.topviewDecision);
    Object.assign(saved.request.pieces[0]!, { clipId: previous.slots[1].clipId, startFrame: 72, endFrame: 168, sceneStart: 72 });
    cut.takes.find(item => item.id === CLIP)!.params.topviewDecision = saved;
    const afterRemoval = buildRenderPlan({ production: cut, artifacts: state.world!.artifacts, timeline: cut.timeline,
      scope: { kind: "range", startFrame: 72, endFrame: 168 }, preset: "master" });
    assert.ok(afterRemoval.ok);
    assert.equal(filmDeliveryRefusal(cut, afterRemoval.plan), null);
    assert.match(filmDeliveryRefusal(cut, { ...afterRemoval.plan, audio: [] })!, /Cut frame 84/);
    const dialogue = timeline.tracks.find(track => track.id === "tr_read")!;
    dialogue.muted = true;
    const silent = await mountSheet(state);
    try {
      await chooseResolution(silent, "review");
      assert.match(warnings(silent).join(" "), /Restore.*recording.*Cut frame 12/);
      assert.equal(primary(silent).disabled, false);
      await chooseResolution(silent, "master");
      assert.equal(primary(silent).disabled, true);
      assert.match(sheet(silent).querySelector(".fy-exsheet__episode")!.textContent!, /Restore.*recording/);
      assert.match(sheet(silent).querySelectorAll(".fy-exsheet__episode")[1]!.textContent!, /Export episode/);
      assert.equal(dialogue.muted, true);
      assert.ok(!silent.sent.some(item => item.kind === "export-cut"));
    } finally { await unmount(silent); }
  });

  it("names unmeasured legacy audio-only content instead of claiming nothing was placed", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState, p = state.world!.productions[0]!;
    p.scenes = [];
    const artifact = { ...state.world!.artifacts[0]!, kind: "video" as const, file: "Original.mp4", mediaInfo: undefined };
    state.world!.artifacts = [artifact];
    p.cut = { audio: [], overlays: [{ id: "ov_01J8G0000000000000000000B1", artifactId: artifact.id, startSec: 0, endSec: 5, lane: 0, audio: "only" }] };
    const timeline = seedEmptyPictureTimeline(p); delete timeline.migratedCut;
    p.timeline = { status: "ready", timeline };
    const mounted = await mountSheet(state);
    try {
      assert.deepEqual(warnings(mounted), ["Video audio has not been measured. Import the source video to measure it before exporting."]);
      assert.ok(sheet(mounted).textContent?.includes("Original.mp4"));
      assert.equal(primary(mounted).disabled, true);
    } finally { await unmount(mounted); }
  });
  for (const sound of ["audio", "silent", "unmeasured"] as const) {
    it(`reports ${sound} video sound for the film and episode before export`, async () => {
      const state = structuredClone(FIXTURE_STATE) as ClientState;
      const p = state.world!.productions[0]!;
      p.meta.kind = "series";
      p.cut = { audio: [], overlays: [] };
      const scene = p.scenes[0]!;
      assert.ok("shots" in scene);
      scene.shots = [scene.shots[0]!];
      p.episodes = [{ id: "ep_one", version: 1, order: 1, title: "One", scenes: [p.scenes[0]!.id] }];
      p.takeMediaInfo = sound === "unmeasured" ? {} : {
        [CLIP]: { sourceHash: HASH, probedAt: AT, mediaInfo: { durationSec: 4, hasAudio: sound === "audio" } },
      };
      p.timeline = { status: "ready", timeline: seedStoryPictureTimeline(p) };
      const mounted = await mountSheet(state);
      try {
        const message = sound === "audio" ? null : sound === "silent"
          ? "No sound — no audible audio in this cut" : "No sound — video audio not measured";
        assert.deepEqual(warnings(mounted), message ? [message] : []);
        const chips = [...sheet(mounted).querySelectorAll<HTMLButtonElement>('[aria-label="Audio"] button')];
        assert.equal(chips.length, 2);
        assert.ok(chips.every(chip => chip.disabled === (sound !== "audio")));
        const episode = sheet(mounted).querySelector(".fy-exsheet__episode")!;
        assert.ok(episode);
        const status = episode.querySelector('[role="status"]');
        if (message) assert.ok(status?.textContent?.includes(message)); else assert.equal(status, null);
        if (sound === "unmeasured") assert.ok(status?.textContent?.includes(p.timeline.timeline.tracks[0]!.clips[0]!.source.label));
        assert.equal(primary(mounted).disabled, false, "silence remains exportable");
      } finally { await unmount(mounted); }
    });
  }
});

describe("the export sheet's refusals (SPEC-039 T-5; issue 405)", () => {
  it("labels an episode with an unplaced scene as a draft and still offers its saved interval (#3834)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const p = state.world!.productions[0]!;
    p.meta.kind = "series";
    const scene = p.scenes[0]!;
    assert.ok("shots" in scene);
    scene.shots = [scene.shots[0]!];
    p.episodes = [{ id: "ep_one", version: 1, order: 1, title: "One", scenes: [scene.id, "sc_waiting"] }];
    const timeline = seedStoryPictureTimeline(p);
    p.timeline = { status: "ready", timeline };
    p.animaticApprovals = [{ format: 1, requestId: ulid(), productionId: p.meta.id, sceneId: scene.id,
      revision: timeline.revision, sceneVersion: 1, approvedAt: AT, digest: HASH, snapshot: "{}", media: [] }];
    const mounted = await mountSheet(state);
    try {
      for (const label of ["master", "vertical master", "vertical", "review"]) {
        await chooseResolution(mounted, label);
        const offer = sheet(mounted).querySelector<HTMLButtonElement>(".fy-exsheet__episode button")!;
        assert.equal(offer.textContent, "Export draft · scene 2 missing from Picture");
        assert.equal(offer.disabled, false);
      }
      assert.deepEqual(exportsSent(mounted), []);
    } finally { await unmount(mounted); }
  });

  it("offers a labelled draft at each resolution while an approved scene has a slate (#3828)", async () => {
    const state = structuredClone(FIXTURE_STATE);
    const p = state.world!.productions[0]!;
    const timeline = seedStoryPictureTimeline(p);
    p.timeline = { status: "ready", timeline };
    p.animaticApprovals = [{ format: 1, requestId: ulid(), productionId: p.meta.id, sceneId: p.scenes[0]!.id,
      revision: timeline.revision, sceneVersion: 1, approvedAt: AT, digest: HASH, snapshot: "{}", media: [] }];
    const mounted = await mountSheet(state);
    try {
      for (const label of ["master", "vertical master", "vertical", "review"]) {
        await chooseResolution(mounted, label);
        assert.match(warnings(mounted).join(" "), /Draft only.*slate.*Cut frame.*still on Picture/);
        assert.deepEqual(action(mounted), { text: "Export draft", disabled: false });
      }
      assert.deepEqual(exportsSent(mounted), []);
    } finally { await unmount(mounted); }
  });

  it("refuses a story with nothing saved, then exports its timeline with the gap as a slate at every resolution", async () => {
    const empty = await mountSheet(structuredClone(FIXTURE_STATE) as ClientState);
    try {
      assert.deepEqual(warnings(empty), ["Nothing on the timeline yet."]);
      assert.equal(sheet(empty).querySelector(".fy-exsheet__blocker button")?.textContent, "Prepare assembly");
      assert.deepEqual(action(empty), { text: "Export film", disabled: true });
      assert.ok(!meta(empty).includes("10s"), "no runtime is claimed for a film that is not on the timeline");
    } finally {
      await unmount(empty);
    }

    const saved = structuredClone(FIXTURE_STATE) as ClientState;
    const production = saved.world!.productions[0]!;
    const timeline = seedStoryPictureTimeline(production);
    production.timeline = { status: "ready", timeline };
    const mounted = await mountSheet(ClientStateSchema.parse(saved));
    try {
      assert.equal(meta(mounted), "10s · 1 of 2 shots · 1 gap");
      assert.deepEqual(warnings(mounted), ["No sound — video audio not measured", "1 shot has no accepted take. Exporting now writes a black slate where it sits."]);
      for (const label of RESOLUTIONS) {
        await chooseResolution(mounted, label);
        assert.deepEqual(action(mounted), { text: "Export with gaps", disabled: false }, `${label} exports the unfinished film`);
      }
      const text = sheet(mounted).textContent ?? "";
      // Labels state only what the encode does (SPEC-038 R-31, issue 682).
      assert.ok(!text.includes("timecode"), "no timecode is burned");
      assert.ok(!text.includes("captions"), "no captions are burned unless asked for");
      assert.ok(text.includes("1080 × 1920 · vertical"), "the 9:16 preset is named by its frame");
      await chooseResolution(mounted, "master");
      await act(async () => primary(mounted).click());
      const [request, ...rest] = exportsSent(mounted);
      assert.ok(request, "the export was sent");
      assert.deepEqual(rest, [], "once");
      assert.equal(request.preset, "master", "the chosen resolution is the preset the request carries");
      assert.equal(request.timelineRevision, timeline.revision);
      assert.equal(request.subtitles, undefined);
      assert.equal(request.episodeId, undefined);
      assert.equal(mounted.container.querySelector('[data-testid="export-sheet"]'), null, "the sheet closes");
    } finally {
      await unmount(mounted);
    }
  });

  it("refuses an invalid record in its own words", async () => {
    const invalid = structuredClone(FIXTURE_STATE) as ClientState;
    invalid.world!.productions[0]!.timeline = { status: "invalid", message: "timeline.json is malformed" };
    const mounted = await mountSheet(invalid);
    try {
      assert.deepEqual(warnings(mounted), ["Timeline unavailable · timeline.json is malformed"]);
      assert.equal(meta(mounted), "", "the invalid timeline has one explanation in its status");
      assert.deepEqual(action(mounted), { text: "Export film", disabled: true });
    } finally {
      await unmount(mounted);
    }
  });

  it("refuses a production with no story when what is placed has no picture", async () => {
    const { state, production } = storylessState();
    const timeline = seedEmptyPictureTimeline(production);
    timeline.tracks[0]!.clips.push({
      id: "cl_bells",
      startFrame: 0,
      durationFrames: 48,
      sourceInFrames: 0,
      source: { kind: "artifact", artifactId: BELLS, label: "harbour-bells.wav" },
    });
    production.timeline = { status: "ready", timeline };
    const mounted = await mountSheet(ClientStateSchema.parse(state));
    try {
      assert.deepEqual(warnings(mounted), ["harbour-bells.wav is audio and has no picture"]);
      assert.equal(action(mounted).disabled, true);
    } finally {
      await unmount(mounted);
    }
  });

  it("refuses a production with no story and nothing on its timeline rather than offering a zero-length film", async () => {
    const { state, production } = storylessState();
    production.timeline = { status: "ready", timeline: seedEmptyPictureTimeline(production) };
    const mounted = await mountSheet(ClientStateSchema.parse(state));
    try {
      // An empty plan is `concat=n=0`, which is not a filter graph; the coordinator would fail it only after reporting it running.
      assert.deepEqual(warnings(mounted), ["Nothing on the timeline yet."]);
      assert.equal(sheet(mounted).querySelector(".fy-exsheet__blocker button")?.textContent, "Open Cut");
      assert.deepEqual(action(mounted), { text: "Export film", disabled: true });
      assert.equal(meta(mounted), "", "an empty film has one blocker and no runtime");
    } finally {
      await unmount(mounted);
    }
  });
});

describe("a copy that fits a size (issue 3354)", () => {
  it("is off until chosen, names the copy's frame and rate, and sends its size with the export", async () => {
    const saved = structuredClone(FIXTURE_STATE) as ClientState;
    const production = saved.world!.productions[0]!;
    production.timeline = { status: "ready", timeline: seedStoryPictureTimeline(production) };
    const mounted = await mountSheet(ClientStateSchema.parse(saved));
    try {
      assert.equal(sizeChip(mounted, "Any").getAttribute("aria-pressed"), "true");
      assert.equal(sizeField(mounted).disabled, true, "the size waits until a copy is asked for");
      assert.equal(sizeField(mounted).value, "30");
      await chooseResolution(mounted, "master");
      await act(async () => sizeChip(mounted, "Fits in").click());
      assert.equal(sizeChip(mounted, "Fits in").getAttribute("aria-pressed"), "true");
      assert.equal(sizeField(mounted).disabled, false);
      // Ten seconds in 30 MB is held at the ceiling, and a 1080p master's copy is 720p.
      const size = sheet(mounted).querySelector('[aria-label="Size"]')?.textContent ?? "";
      assert.ok(size.includes("1280 × 720 · 5000 kbit/s"), size);
      await act(async () => primary(mounted).click());
      const [request] = exportsSent(mounted);
      assert.ok(request, "the export was sent");
      assert.equal(request.preset, "master");
      assert.equal(request.fitsInMb, 30);
    } finally {
      await unmount(mounted);
    }
  });

  it("refuses a size it cannot take and a film too long to fit, with the size it needs", async () => {
    const long = structuredClone(FIXTURE_STATE) as ClientState;
    const production = long.world!.productions[0]!;
    const scene = production.scenes[0]!;
    assert.ok("shots" in scene);
    for (const shot of scene.shots) shot.durationSec = 900;
    production.timeline = { status: "ready", timeline: seedStoryPictureTimeline(production) };
    const mounted = await mountSheet(ClientStateSchema.parse(long));
    try {
      assert.equal(primary(mounted).disabled, false, "the film exports at its preset's quality");
      await act(async () => sizeChip(mounted, "Fits in").click());
      // Half an hour with no sound in 30 MB would leave the picture 126 kbit/s.
      assert.ok(warnings(mounted).includes("Too long for 30 MB · needs 36 MB"), warnings(mounted).join(" | "));
      assert.equal(primary(mounted).disabled, true);
      await typeSize(mounted, "36");
      assert.equal(warnings(mounted).some((warning) => warning.startsWith("Too long")), false);
      assert.equal(primary(mounted).disabled, false);
      await typeSize(mounted, "0");
      assert.ok(warnings(mounted).includes("Fits in takes 1 to 2000 MB"));
      assert.equal(primary(mounted).disabled, true);
      await act(async () => sizeChip(mounted, "Any").click());
      assert.equal(primary(mounted).disabled, false, "Any exports the film as it always was");
    } finally {
      await unmount(mounted);
    }
  });
});

describe("the song clock on the export sheet", () => {
  it("refuses a master owned by another production before materializing the song (#895)", async () => {
    const state = spineState("audio");
    state.world!.artifacts.find(artifact => artifact.id === TRACK)!.production = "another-production";
    const cut = renderCut(state);
    assert.match(cut.textContent!, /Preview and export unavailable.*belongs to another production/);
    assert.equal(cut.querySelector("audio"), null, "the foreign master is not offered for playback");
    const mounted = await mountSheet(state);
    try {
      assert.match(warnings(mounted).join(" "), /Master track cites .*belongs to another production.*Import the file/);
      assert.equal(action(mounted).disabled, true);
      assert.equal(openOnTimeline(mounted), undefined);
    } finally { await unmount(mounted); }
  });
  it("refuses a song that is not on the timeline yet, and offers the way there only for a master it can cut against", async () => {
    for (const trackState of ["missing", "unmeasured", "silent", "audio"] as const) {
      const mounted = await mountSheet(spineState(trackState));
      try {
        assert.deepEqual(warnings(mounted), ["Open the song on the timeline first."], trackState);
        assert.deepEqual(action(mounted), { text: "Export film", disabled: true }, trackState);
        assert.ok(!meta(mounted).includes("20s"), `${trackState}: no runtime is claimed before the song is on the timeline`);
        assert.ok(!meta(mounted).includes("10s"), `${trackState}: the scene-order runtime is never borrowed`);
        /*
         * A master the world does not have, one nobody measured, and one with no audio stream all
         * end the same way here (SPEC-037 R-13): the song cannot be opened on the timeline, so the
         * Cut does not offer to. Only the measured, audible master gets the button.
         */
        const open = openOnTimeline(mounted);
        if (trackState === "audio") {
          assert.ok(open, "a measured master that carries sound opens on the timeline");
          assert.equal(open.disabled, false);
        } else {
          assert.equal(open, undefined, `${trackState}: nothing to open on the timeline`);
        }
      } finally {
        await unmount(mounted);
      }
    }
  });

  it("exports a saved song at the song's length, slating the anchored shot with no take", async () => {
    const mounted = await mountSheet(withSongTimeline(spineState("audio", true)));
    try {
      assert.match(meta(mounted), /^20s · /, "the song is the runtime");
      assert.match(meta(mounted), / · 1 gap$/);
      assert.deepEqual(warnings(mounted), ["1 shot has no accepted take. Exporting now writes a black slate where it sits."]);
      for (const label of RESOLUTIONS) {
        await chooseResolution(mounted, label);
        assert.deepEqual(action(mounted), { text: "Export with gaps", disabled: false }, `${label} exports the unfinished song`);
      }
      await act(async () => primary(mounted).click());
      const [request] = exportsSent(mounted);
      assert.ok(request, "the export was sent");
      assert.equal(request.preset, "review-cut");
      assert.equal(request.timelineRevision, 0);
    } finally {
      await unmount(mounted);
    }
  });

  it("refuses a saved song whose master has left the world, naming the clip and no id", async () => {
    const mounted = await mountSheet(withSongTimeline(spineState("missing")));
    try {
      assert.deepEqual(warnings(mounted), ["Master track cites a file which this world does not have"]);
      assert.equal(action(mounted).disabled, true);
      assert.ok(!meta(mounted).includes("10s"), "the scene-order runtime is never borrowed");
    } finally {
      await unmount(mounted);
    }
  });
});

describe("the Cut's spine lane", () => {
  it("keeps the rendered client preview anchor-ordered when scenes are reordered", () => {
    const before = spineState("audio", true);
    const beforeProduction = before.world!.productions[0]!;
    const sceneA = legacySceneView(beforeProduction.scenes[0]!);
    sceneA.shots = sceneA.shots.filter((shot) => shot.id !== "sh_13");
    beforeProduction.scenes[0] = sceneA;
    const sceneB = legacySceneView(beforeProduction.scenes[1]!);
    sceneB.shots[0] = {
      id: "sh_13",
      number: 13,
      title: "The lamps answer",
      description: "The lamps flare and settle.",
      durationSec: 6,
    };
    beforeProduction.scenes[1] = sceneB;
    assert.deepEqual(
      beforeProduction.scenes.map((scene) => scene.id),
      ["sc_04", "sc_05"],
    );
    assert.deepEqual(
      beforeProduction.scenes.map((scene) => orderedShots(scene).map((shot) => shot.id)),
      [["sh_12"], ["sh_13"]],
    );
    const validatedBefore = ClientStateSchema.parse(before);
    const beforeCut = renderCut(validatedBefore);
    const beforeLane = spineLane(beforeCut);
    assert.deepEqual(beforeLane, [
      "fy-cutseg fy-cutseg--gap fy-cutseg--gap-warn:SHOT 13 · The lamps answer · 6.0s",
      "fy-cutseg fy-cutseg--black:4s",
      "fy-cutseg fy-cutseg--pick:SC 4",
      "fy-cutseg fy-cutseg--black:2s",
    ]);
    assert.match(beforeCut.textContent ?? "", /20s · 14s of 20s covered · cut to the track/);

    const after = structuredClone(validatedBefore) as ClientState;
    const production = after.world!.productions[0]!;
    production.scenes[0]!.order = 2;
    production.scenes[1]!.order = 1;
    production.scenes = [production.scenes[1]!, production.scenes[0]!];
    assert.deepEqual(
      production.scenes.map((scene) => scene.id),
      ["sc_05", "sc_04"],
    );

    const afterCut = renderCut(ClientStateSchema.parse(after));
    assert.deepEqual(
      spineLane(afterCut),
      beforeLane,
      "the rendered lane follows anchor time, never scene order",
    );
    assert.match(afterCut.textContent ?? "", /20s · 14s of 20s covered · cut to the track/);
  });
});
