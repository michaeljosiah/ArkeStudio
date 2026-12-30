import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import {
  DEFAULT_SHOT_SEC,
  ClientMessageSchema,
  FrameRunSchema,
  FrameRunStateSchema,
  foldFrameRun,
  orderedShots,
  type ClientMessage,
  type ClientState,
  type FrameRunJobFacts,
  type FrameRunQuote,
  type FrameRunState,
  type Job,
  type ManifestModel,
  type WorldChatWorkspace,
} from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { ConversationFrameRunCard } from "../src/components/conversation-frame-run-card.js";
import type { ConversationActionCard } from "@arke-studio/contracts";
import { ConversationTranscript } from "../src/components/conversation.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import {
  __applyEventForTest,
  __connectionStatusForTest,
  __handleFrameForTest,
  __setBridgeForTest,
  __setStateForTest,
  __stateForTest,
  frameRunCommand,
  subscribeFrameRunQuote,
} from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { quoteChange } from "../src/screens/scene-workspace/frame-run.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { generateQuote as quoteFor } from "./generate-layout-fixture.js";
import { openScenesOnStoryboard } from "./scene-opens-on-storyboard.js";

const dom = parseHTML("<!doctype html><html><body></body></html>");
openScenesOnStoryboard(dom.window);
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }) });
// An accepted start opens the editor (SPEC-039 R-44), whose playback engine pauses its <video>
// on mount. linkedom's media element has no pause or play, so the navigation would throw.
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), {
  pause() {},
  play: () => Promise.resolve(),
});
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLMediaElement: dom.HTMLMediaElement,
  Node: dom.Node,
  Event: dom.Event,
  KeyboardEvent: dom.KeyboardEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(0), 0),
});

const PATH = `/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes/sc_04`;
const RUN_ID = "fr_01J8E0000000000000000000R1";
const JOB_1 = "jb_01J8E0000000000000000000R1";
const JOB_2 = "jb_01J8E0000000000000000000R2";
const JOB_3 = "jb_01J8E0000000000000000000R3";
const QUOTE_ID = "01J8E0000000000000000000Q2";
const SIGNATURE = `sha256:${"a".repeat(64)}`;

const IMAGE_MODEL: ManifestModel = {
  id: "frame-image",
  provider: "fal",
  capability: "image",
  displayName: "Frame image",
  accepts: { referenceImages: 4, referenceRoles: false, startFrame: false, endFrame: false },
  limits: { aspects: ["16:9"] },
  pricing: { kind: "perImage", microUsdPerImage: 37_000 },
};

interface Mounted {
  container: HTMLElement;
  root: Root;
}

const mounted: Mounted[] = [];

function step(index: number, mode: "per-shot" | "board", shotIds: string[], jobId: string) {
  const panels = shotIds.map((shotId, panel) => ({ panel: panel + 1, shotId, role: "update" as const }));
  const layout = mode === "board" ? {
    columns: 2 as const,
    rows: 1,
    canvasWidth: 1536,
    canvasHeight: 432,
    regions: panels.map((panel, at) => ({ panel: panel.panel, x: at * 768, y: 0, width: 768, height: 432 })),
  } : undefined;
  const request = {
    prompt: `Frozen prompt ${index}`,
    panels,
    references: [],
    droppedReferences: [],
    provenance: { canonRevision: 42, artDirectionVersion: 3 },
    ...(layout === undefined ? {} : { layout }),
    aspect: "16:9",
    slotAtAuthorization: Object.fromEntries(shotIds.map((shotId) => [shotId, null])),
  };
  const output = mode === "board"
    ? { width: 1536, height: 432, aspect: "32:9" }
    : { width: 1536, height: 864, aspect: "16:9" };
  return {
    label: mode === "board" ? "Board A" : `Shot ${12 + index}`,
    requestShotIds: shotIds,
    updateShotIds: shotIds,
    request,
    dispatch: {
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      provider: "fal",
      model: IMAGE_MODEL.id,
      capability: "image" as const,
      target: mode === "board"
        ? { kind: "board-sheet" as const, coversShots: shotIds }
        : { kind: "shot" as const, id: shotIds[0]!, coversShots: shotIds },
      references: [],
      referenceCapacity: 4,
      output,
      routeOutput: { width: 1536, height: 864, aspect: "16:9" },
      cellOutput: { width: mode === "board" ? 768 : 1536, height: mode === "board" ? 432 : 864, aspect: "16:9" },
      estimatedMicroUsd: 37_000,
      cellEstimatedMicroUsd: 37_000,
      params: { prompt: request.prompt, references: [], output, request },
      landing: { dir: `incoming/${index}`, name: `frame-${index}.png` },
      idempotencyKey: `01J8E0000000000000000000K${index + 1}`,
    },
    sourceStepIndex: index,
    grain: "initial" as const,
    jobId,
    landingOutcomes: {},
  };
}

function frameState(options: {
  mode?: "per-shot" | "board";
  sceneVersion?: number;
  paused?: boolean;
  cancelled?: boolean;
  first?: Partial<FrameRunJobFacts>;
  second?: Partial<FrameRunJobFacts>;
  firstLanding?: "filed" | "superseded";
  secondLanding?: "filed" | "superseded";
} = {}): FrameRunState {
  const mode = options.mode ?? "per-shot";
  const steps = mode === "board"
    ? [step(0, mode, ["sh_12", "sh_13"], JOB_1)]
    : [step(0, mode, ["sh_12"], JOB_1), step(1, mode, ["sh_13"], JOB_2)];
  if (options.firstLanding !== undefined) steps[0]!.landingOutcomes = Object.fromEntries(steps[0]!.updateShotIds.map((id) => [id, options.firstLanding]));
  if (options.secondLanding !== undefined && steps[1] !== undefined) steps[1].landingOutcomes = { sh_13: options.secondLanding };
  const run = FrameRunSchema.parse({
    id: RUN_ID,
    sceneId: "sc_04",
    sceneVersion: options.sceneVersion ?? 2,
    mode,
    model: IMAGE_MODEL.id,
    steps,
    cursor: steps.length,
    paused: options.paused ?? false,
    cancelled: options.cancelled ?? false,
    createdAt: "2026-08-30T12:00:00Z",
  });
  const facts: FrameRunJobFacts[] = [
    { id: JOB_1, status: "running", etaSec: 9, ...options.first },
    ...(mode === "board" ? [] : [{ id: JOB_2, status: "queued" as const, etaSec: null, ...options.second }]),
  ];
  return FrameRunStateSchema.parse(foldFrameRun(run, facts));
}

function failedFinalizationJob(target: Job["target"]): Job {
  return {
    id: JOB_1,
    idempotencyKey: "01J8E0000000000000000000K1",
    worldId: FIXTURE_WORLD_ID,
    productionId: "saltlight",
    target,
    capability: "image",
    provider: "fal",
    model: IMAGE_MODEL.id,
    params: { landing: "frame-slot" },
    estimatedMicroUsd: 37_000,
    status: "succeeded",
    providerJobId: "fal-frame-1",
    attempt: 1,
    error: null,
    finalization: {
      status: "failed",
      error: "Generation completed, but its result could not be prepared. Retry finalization; this will not contact the provider or charge again.",
      updatedAt: "2026-08-30T12:01:00Z",
    },
    createdAt: "2026-08-30T12:00:00Z",
    updatedAt: "2026-08-30T12:01:00Z",
  };
}

function stateWith(options: { runs?: FrameRunState[]; allFramed?: boolean; noShots?: boolean; imageModels?: ManifestModel[] } = {}): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const video = state.app.manifest!.models.find((model) => model.capability === "video")!;
  video.limits.storyboardPanels = 6;
  state.app.manifest!.models.push(...(options.imageModels ?? [IMAGE_MODEL]));
  state.frameRuns = options.runs ?? [];
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
  if (options.noShots) (scene as unknown as { shots: unknown[] }).shots = [];
  if (options.allFramed) {
    const frameTake = production.takes.find((take) => take.kind === "frame")!;
    for (const shot of orderedShots(scene)) production.selections[shot.id] = { acceptedTakeId: frameTake.id, trimInSec: 0 };
  }
  return state;
}

/** The world with a look attached to this scene for Maren (SPEC-044 R-30): the row must name it. */
function stateWithSceneLook(): ClientState {
  const state = stateWith();
  state.world!.referenceKits.find((kit) => kit.sheetId === "maren-kest")!.looks = [{
    id: "council-coat", file: "looks/council-coat.png", kind: "costume", prompt: "Formal council coat, storm-grey wool with a high collar",
    acceptedAt: "2026-07-14T09:00:00Z", attachedTo: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
  }];
  return state;
}

function retriedFrameState(): FrameRunState {
  const failed = frameState({
    first: { status: "failed", failureClass: "transient", error: "provider timed out", etaSec: null },
    second: { status: "succeeded", finalization: "complete", etaSec: null },
    secondLanding: "filed",
  });
  const run = structuredClone(failed.run);
  run.steps.push({
    ...step(2, "per-shot", ["sh_12"], JOB_3),
    sourceStepIndex: 0,
    grain: "step-retry",
    retryOf: 0,
    landingOutcomes: { sh_12: "filed" },
  });
  run.cursor = run.steps.length;
  return FrameRunStateSchema.parse(foldFrameRun(run, [
    { id: JOB_1, status: "failed", failureClass: "transient", error: "provider timed out" },
    { id: JOB_2, status: "succeeded", finalization: "complete" },
    { id: JOB_3, status: "succeeded", finalization: "complete" },
  ]));
}

function reportWorkspace(runId = RUN_ID): WorldChatWorkspace {
  return {
    conversationId: "cv_01J8F3K2QW9VZX4N7M0RTYB6HC",
    status: "open",
    initiative: "collaborate",
    hasMore: false,
    runStatus: null,
    runStartedAt: null,
    retrievalUnavailable: false,
    attachments: [],
    seq: 1,
    actions: [],
    points: [],
    messages: [{
      id: "msg_01J8F3K2QW9VZX4N7M0RTYB6HC",
      role: "studio",
      text: "I finished the frame run.",
      receipts: [],
      refusals: [],
      frameRunOutcome: { runId, productionId: "saltlight", sceneId: "sc_04" },
      createdAt: "2026-08-30T12:02:00Z",
    }],
  };
}

function stateWithBoardSheet(dismissed = false, fixedSecond = false): ClientState {
  let complete = frameState({
    mode: "board",
    first: { status: "succeeded", finalization: "complete", etaSec: null },
    firstLanding: "filed",
  });
  if (fixedSecond) {
    const run = structuredClone(complete.run);
    const step = run.steps[0]!;
    step.updateShotIds = ["sh_12"];
    step.landingOutcomes = { sh_12: "filed" };
    step.request.panels[1] = {
      panel: 2,
      shotId: "sh_13",
      role: "fixed",
      fixedImage: { source: "artifact", id: "ar_01J8E0000000000000000000A2", path: "artifacts/shot-13-existing.png" },
    };
    step.request.slotAtAuthorization = { sh_12: null };
    step.dispatch.references = ["artifacts/shot-13-existing.png"];
    step.dispatch.params = { ...step.dispatch.params, references: step.dispatch.references, request: step.request };
    complete = FrameRunStateSchema.parse(foldFrameRun(run, [
      { id: JOB_1, status: "succeeded", finalization: "complete" },
    ]));
  }
  if (dismissed) complete.run.dismissed = true;
  const state = stateWith({ runs: [complete] });
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  const source = production.takes.find((take) => take.kind === "frame")!;
  production.takes.push({
    ...source,
    id: "tk_01J8E0000000000000000000P1",
    jobId: JOB_1,
    coversShots: ["sh_12", "sh_13"],
    boardSheetParent: true,
    dispatchedAt: "2026-08-30T12:00:00Z",
    completedAt: "2026-08-30T12:01:00Z",
    media: "board.png",
  });
  const firstArtifact = {
    id: "ar_01J8E0000000000000000000A1",
    kind: "image" as const,
    file: "shot-12-board.png",
    hash: "sha256:0123456789abcdef" as const,
    origin: { by: "system" as const, producedBy: `frame-run:${JOB_1}` },
    links: ["saltlight", "sh_12", "tk_01J8E0000000000000000000P1"],
    production: "saltlight",
    created: "2026-08-30T12:01:00Z",
  };
  state.world!.artifacts.push(firstArtifact);
  production.selections.sh_12 = { ...production.selections.sh_12, trimInSec: 0, startFrameArtifactId: firstArtifact.id };
  if (fixedSecond) {
    state.world!.artifacts.push({
      id: "ar_01J8E0000000000000000000A2",
      kind: "image",
      file: "shot-13-existing.png",
      hash: "sha256:fedcba9876543210",
      origin: { by: "user" },
      links: ["saltlight", "sh_13"],
      production: "saltlight",
      created: "2026-08-30T11:00:00Z",
    });
    production.selections.sh_13 = { trimInSec: 0, startFrameArtifactId: "ar_01J8E0000000000000000000A2" };
  }
  return state;
}

function emitQuote(quote: FrameRunQuote): void {
  __applyEventForTest({ at: quote.quotedAt, type: "production.frame-run-quote", quote });
}

function emitStartResult(input: {
  requestId: string;
  quoteId: string;
  disposition: "accepted" | "refused";
  reason?: string;
}): void {
  __applyEventForTest({
    at: "2026-08-30T12:00:02Z",
    type: "production.frame-run-start-result",
    requestId: input.requestId,
    quoteId: input.quoteId,
    worldId: FIXTURE_WORLD_ID,
    productionId: "saltlight",
    disposition: input.disposition,
    ...(input.disposition === "accepted" ? { runId: RUN_ID } : {}),
    ...(input.reason === undefined ? {} : { reason: input.reason }),
  });
}

function capture(sent: ClientMessage[], autoQuote = true, blockedReason: string | null = null): ArkeBridge {
  return {
    appVersion: "test",
    platform: "test",
    connect: () => {},
    subscribe: () => {},
    send: (json: string) => {
      const message = JSON.parse(json) as ClientMessage;
      sent.push(message);
      if (autoQuote && message.kind === "frame-run-quote") emitQuote(quoteFor(message, blockedReason));
    },
  } as unknown as ArkeBridge;
}

async function mount(state: ClientState, sent: ClientMessage[] = [], autoQuote = true, blockedReason: string | null = null): Promise<Mounted> {
  __setBridgeForTest(capture(sent, autoQuote, blockedReason));
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(state);
    root.render(<MemoryRouter initialEntries={[PATH]}><App /></MemoryRouter>);
  });
  const result = { container, root };
  mounted.push(result);
  return result;
}

async function mountReport(
  runs: FrameRunState[],
  sent: ClientMessage[] = [],
  selected: string[] = [],
  outcomeRunId = RUN_ID,
): Promise<Mounted> {
  __setBridgeForTest(capture(sent, false));
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(stateWith({ runs }));
    root.render(
      <MemoryRouter initialEntries={[PATH]}>
        <ConversationTranscript
          workspace={reportWorkspace(outcomeRunId)}
          running={false}
          progress={null}
          failure={null}
          canRetry
          frameRuns={runs}
          onSelectShot={(shotId) => selected.push(shotId)}
        />
      </MemoryRouter>,
    );
  });
  const result = { container, root };
  mounted.push(result);
  return result;
}

afterEach(async () => {
  for (const item of mounted.splice(0)) {
    await act(async () => item.root.unmount());
    item.container.remove();
  }
  dom.document.body.replaceChildren();
  __setBridgeForTest(null);
  __setStateForTest(FIXTURE_STATE);
});

const all = (item: Mounted, selector: string): HTMLElement[] => [...item.container.querySelectorAll(selector)] as unknown as HTMLElement[];
const one = (item: Mounted, selector: string): HTMLElement | null => item.container.querySelector(selector) as HTMLElement | null;
const named = (item: Mounted, text: string): HTMLElement => {
  const found = all(item, "button").find((button) => button.textContent?.trim() === text);
  assert.ok(found, `button ${text} exists`);
  return found;
};
const click = async (element: HTMLElement) => act(async () => element.click());

describe("frame-run quote authorization", () => {
  it("names the look riding for a character beside the sheet, as the kit names it", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWithSceneLook(), sent, false);
    await click(named(item, "Generate frames"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    // Read off what the step carries (issue 3178), so the quote carries the look's own file.
    const quote = quoteFor(request);
    await act(async () => emitQuote({ ...quote, steps: quote.steps.map((step) => ({ ...step, references: [{ sheetId: "maren-kest", version: 4, path: "references/maren-kest/looks/council-coat.png" }] })) }));
    const maren = all(item, ".fy-swgen__references article").find((reference) => reference.textContent?.includes("Maren Kest"));
    assert.match(maren?.textContent ?? "", /rides · look · Formal council coat, storm-grey wool with a hig…/, "cut where the kit's tile cuts it");
  });

  it("names each look that rides for one person across shots, and a shot's look that has left the kit (issue 3178)", async () => {
    const sent: ClientMessage[] = [];
    const state = stateWithSceneLook();
    const kit = state.world!.referenceKits.find((candidate) => candidate.sheetId === "maren-kest")!;
    kit.looks = [
      ...(kit.looks ?? []),
      { id: "storm-oilskin", file: "looks/storm-oilskin.png", kind: "costume", name: "Storm oilskin", prompt: "Oilskin", acceptedAt: "2026-07-15T09:00:00Z" },
    ];
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!;
    const [first, second] = orderedShots(scene);
    (second as { description: string }).description += " @maren-kest";
    (second as { looks?: unknown }).looks = [{ sheetId: "maren-kest", lookId: "gone-look" }];
    const item = await mount(state, sent, false);
    await click(named(item, "Generate frames"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    const quote = quoteFor(request);
    const step = quote.steps[0]!;
    await act(async () => emitQuote({ ...quote, steps: [
      { ...step, label: `Shot ${first!.number}`, requestShotIds: [first!.id], updateShotIds: [first!.id], references: [{ sheetId: "maren-kest", version: 4, path: "references/maren-kest/looks/storm-oilskin.png" }] },
      { ...step, label: `Shot ${second!.number}`, requestShotIds: [second!.id], updateShotIds: [second!.id], references: [{ sheetId: "maren-kest", version: 4, path: "references/maren-kest/looks/council-coat.png" }] },
    ] }));
    const maren = all(item, ".fy-swgen__references article").find((reference) => reference.textContent?.includes("Maren Kest"));
    assert.match(maren?.textContent ?? "", /rides · look · Storm oilskin, Formal council coat/);
    assert.match(maren?.textContent ?? "", new RegExp(`look missing · shot ${second!.number}`), "the fallback is said, never passed off as the choice");
  });

  it("leaves the scene's place out of the context and the references when every shot names its own (issue 3152)", async () => {
    const state = stateWith();
    state.world!.sheets.push({ id: "the-weigh-house", type: "location", name: "The Weigh-House", version: 1, status: "draft", canonRules: [], links: [], created: "2026-05-02", updated: "2026-05-02", sections: [] } as never);
    const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!;
    for (const shot of orderedShots(scene)) (shot as { description: string }).description = `${shot.description.replaceAll("@the-vigil", "the rail")} @the-weigh-house`;
    const item = await mount(state, []);
    await click(named(item, "Generate frames"));
    const context = one(item, '[aria-label="Inherited scene context"]')?.textContent ?? "";
    assert.match(context, /applies the scene context/);
    assert.doesNotMatch(context, /The Vigil/, "no shot in scope is set at the scene's place");
    const references = all(item, ".fy-swgen__references article").map((reference) => reference.textContent ?? "");
    assert.ok(references.some((text) => /The Weigh-House/.test(text)), "the shots' own place is cited");
    assert.ok(!references.some((text) => /The Vigil/.test(text)), "and the scene's is not");
  });

  it("says what the scene's clips are made from (issue 3185)", async () => {
    const frames = await mount(stateWith(), []);
    await click(named(frames, "Generate frames"));
    assert.equal(one(frames, '[data-testid="clips-from"]')?.textContent, "clips from frames");
    const state = stateWith();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta.clipsFrom = "references";
    const shots = orderedShots(production.scenes.find((candidate) => candidate.id === "sc_04")!);
    // One shot keeps opening on its frame: the label counts the clips made from references.
    shots[0]!.continuity = { clipsFrom: "frames" };
    const references = await mount(state, []);
    await click(named(references, "Generate frames"));
    assert.equal(one(references, '[data-testid="clips-from"]')?.textContent, `${shots.length - 1} of ${shots.length} clips from references`);
  });

  /**
   * A shot that names somebody in plain words sends no picture of them (issue 3155): the frames of
   * six music-video sections went out with every face invented while this dialog had no
   * References at all. Shot 13 names Maren Kest without citing her.
   */
  describe("a person named without a citation (issue 3155)", () => {
    const naming = (): ClientState => {
      const state = stateWith();
      const scene = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.scenes.find((candidate) => candidate.id === "sc_04")!;
      orderedShots(scene).find((shot) => shot.id === "sh_13")!.description = "Maren Kest watches the lamps flare from The Vigil.";
      return state;
    };

    it("says who goes with no picture, and nothing for the scene's own place", async () => {
      const item = await mount(naming(), []);
      const row = one(item, '[data-testid="workspace-row-sh_13"]')!;
      await click([...row.querySelectorAll("button")].find((button) => button.textContent === "Generate frame") as HTMLElement);
      const section = all(item, ".fy-swgen__section").find((candidate) => candidate.querySelector("h3")?.textContent === "References");
      assert.ok(section, "a References section, though no picture rides for this shot's people");
      assert.deepEqual(all(item, '[data-testid="unseen-name"]').map((line) => line.textContent), ["Names Maren Kest · no picture"]);
    });

    it("says nothing for someone another shot on the same board brings", async () => {
      const item = await mount(naming(), []);
      await click(named(item, "Generate frames"));
      const maren = all(item, ".fy-swgen__references article").find((reference) => reference.textContent?.includes("Maren Kest"));
      assert.match(maren?.textContent ?? "", /rides/, "shot 12 cites her, so her picture rides for the board");
      assert.equal(all(item, '[data-testid="unseen-name"]').length, 0);
    });
  });

  it("quotes current options, displays the backend amount, and echoes the authorization on start", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent);
    assert.deepEqual(
      sent.find((message) => message.kind === "frame-run-list"),
      { kind: "frame-run-list", worldId: FIXTURE_WORLD_ID, productionId: "saltlight" },
    );
    await click(named(item, "Generate frames"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    assert.deepEqual({ ...request, requestId: "request" }, {
      kind: "frame-run-quote",
      requestId: "request",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      sceneId: "sc_04",
      mode: "board",
      modelId: IMAGE_MODEL.id,
      scope: "missing",
    });
    const dialog = one(item, ".fy-swgen")!;
    assert.match(dialog.textContent ?? "", /2 frames · \$0.08/);
    assert.doesNotMatch(dialog.textContent ?? "", /~\$/);
    assert.match(dialog.textContent ?? "", /Packing.*2 shots → 1 board.*15s clip limit/);
    assert.match(dialog.textContent ?? "", /1536×864 · 4 refs/);
    const references = all(item, ".fy-swgen__references article");
    const maren = references.find((reference) => reference.textContent?.includes("Maren Kest"));
    const vigil = references.find((reference) => reference.textContent?.includes("The Vigil"));
    assert.match(maren?.textContent ?? "", /rides/);
    assert.equal(maren?.dataset.riding, "true");
    assert.match(vigil?.textContent ?? "", /citation only · plate/, "the location row names its plate (SPEC-044 R-30)");
    assert.equal(vigil?.dataset.riding, "false");
    assert.doesNotMatch(maren?.textContent ?? "", /look ·/, "a character on the kit's own portrait says nothing about a look");
    assert.equal(vigil?.querySelector("img")?.getAttribute("alt"), "", "the adjacent name leaves the thumbnail decorative");
    await click([...dialog.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    assert.deepEqual(sent.at(-1), {
      kind: "frame-run-start",
      requestId: request.requestId,
      quoteId: QUOTE_ID,
      quoteSignature: SIGNATURE,
      quotedMicroUsd: 81_234,
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      sceneId: "sc_04",
      mode: "board",
      modelId: IMAGE_MODEL.id,
      scope: "missing",
    });
    assert.ok(one(item, ".fy-swgen"), "sending alone keeps the dialog open");
    assert.match(one(item, ".fy-swgen")?.textContent ?? "", /Starting frame run/);
    assert.equal([...one(item, ".fy-swgen")!.querySelectorAll("button")].filter((button) => button.textContent?.trim() === "Starting...").length, 1);
    await act(async () => emitStartResult({ requestId: request.requestId, quoteId: QUOTE_ID, disposition: "accepted" }));
    assert.equal(one(item, ".fy-swgen"), null, "the matching acceptance closes it");
    assert.equal(__stateForTest().frameRunStartResults[`${request.requestId}:${QUOTE_ID}`], undefined, "accepted result is consumed");
  });

  it("a visual novel's scene-wide run stays on the beats: there is no cut to assemble (codex round 6)", async () => {
    const sent: ClientMessage[] = [];
    const state = stateWith();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta = { ...production.meta, medium: "video", kind: "visual-novel" };
    const item = await mount(state, sent);
    await click(named(item, "Generate pictures"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    await click([...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    assert.ok(sent.some((message) => message.kind === "frame-run-start"));
    await act(async () => emitStartResult({ requestId: request.requestId, quoteId: QUOTE_ID, disposition: "accepted" }));
    assert.equal(one(item, ".fy-swgen"), null, "the acceptance closes the dialog");
    assert.deepEqual(all(item, ".fy-sw__tab").map((tab) => tab.textContent), ["Beats", "Preview"], "still on the scene's beats");
    assert.equal(sent.some((message) => message.kind === "timeline-assemble"), false, "no film cut is assembled");
  });

  it("a film's scene-wide run opens the Cut, which asks once for the scene to be assembled (SPEC-039 R-44)", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent);
    await click(named(item, "Generate frames"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    await click([...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    await act(async () => emitStartResult({ requestId: request.requestId, quoteId: QUOTE_ID, disposition: "accepted" }));
    assert.equal(one(item, '[data-testid="workspace-row-sh_12"]'), null, "the scene gave way to the Cut");
    const assemblies = sent.filter((message) => message.kind === "timeline-assemble");
    assert.equal(assemblies.length, 1);
    assert.equal(assemblies[0]!.kind === "timeline-assemble" && assemblies[0]!.sceneId, "sc_04");
  });

  it("a production cut to a song stays on the scene and sends no timeline command (issue 3151)", async () => {
    const sent: ClientMessage[] = [];
    const state = stateWith();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta = { ...production.meta, kind: "music-video" };
    production.spine = {
      schemaVersion: 1,
      revision: 1,
      trackArtifactId: state.world!.artifacts[0]!.id,
      markers: [],
      anchors: {},
      updatedAt: "2026-11-15T10:00:00Z",
    };
    const item = await mount(state, sent);
    await click(named(item, "Generate frames"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    await click([...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    assert.ok(sent.some((message) => message.kind === "frame-run-start"));
    await act(async () => emitStartResult({ requestId: request.requestId, quoteId: QUOTE_ID, disposition: "accepted" }));
    assert.equal(one(item, ".fy-swgen"), null, "the acceptance closes the dialog");
    assert.ok(one(item, '[data-testid="workspace-row-sh_12"]'), "still on the scene's shots");
    assert.equal(
      sent.some((message) => message.kind === "timeline-assemble" || message.kind === "timeline-command"),
      false,
      "placing the shots at the song's times is the person's",
    );
  });

  it("a visual novel's run packs the shots it quotes, never a kept picture (codex round 12)", async () => {
    const sent: ClientMessage[] = [];
    const state = stateWith();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta = { ...production.meta, medium: "video", kind: "visual-novel" };
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")! as unknown as { shots: Array<{ beat?: unknown; durationSec?: number }> };
    scene.shots[1]!.beat = { samePicture: true };
    // Two shots this long are two boards under the 15s clip limit; the one the run makes is one.
    for (const shot of scene.shots) shot.durationSec = 10;
    const item = await mount(state, sent);
    await click(named(item, "Generate pictures"));
    const dialog = one(item, ".fy-swgen")!;
    assert.match(dialog.textContent ?? "", /Packing.*1 shot → 1 board/, "sh_13 keeps sh_12's picture and is no board member");
    assert.doesNotMatch(dialog.textContent ?? "", /shot undefined/);
  });

  it("quotes and starts only the row whose Generate frame control was clicked", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent);
    const targetShotId = "sh_13";
    const row = one(item, `[data-testid="workspace-row-${targetShotId}"]`)!;
    await click([...row.querySelectorAll("button")].find((button) => button.textContent === "Generate frame") as HTMLElement);

    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    assert.deepEqual(
      { shotId: request.shotId, mode: request.mode, scope: request.scope },
      { shotId: targetShotId, mode: "per-shot", scope: "all" },
    );
    const quote = __stateForTest().frameRunQuotes[request.requestId]!;
    assert.equal(quote.shotId, targetShotId);
    assert.equal(quote.includedCount, 1);
    assert.deepEqual(quote.steps, [{
      label: "Shot 13",
      requestShotIds: [targetShotId],
      updateShotIds: [targetShotId],
      references: [],
      estimatedMicroUsd: 37_000,
    }]);

    await click([...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    const start = sent.at(-1);
    assert.ok(start && start.kind === "frame-run-start");
    assert.deepEqual(
      { shotId: start.shotId, mode: start.mode, scope: start.scope },
      { shotId: targetShotId, mode: "per-shot", scope: "all" },
    );
    assert.deepEqual(quote.steps.flatMap((step) => step.requestShotIds), [targetShotId], "the quote contains no second shot");
  });

  it("reviews a pencil layout separately and discards its price on every edit (#3821)", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent);
    const row = one(item, '[data-testid="workspace-row-sh_13"]')!;
    await click([...row.querySelectorAll("button")].find(button => button.textContent === "Generate frame")!);
    const button = (label: string) => [...one(item, ".fy-swgen")!.querySelectorAll("button")].find(b => b.textContent?.trim() === label)!;
    const box = one(item, "input[name=pencilComposition]") as HTMLInputElement;
    const normal = sent.at(-1)!;
    assert.ok(normal.kind === "frame-run-quote" && !normal.pencilLayout);
    box.checked = true;
    await click(box);
    assert.ok(button("Generate frames").disabled);
    assert.ok(button("Review prompt and price").disabled);
    const text = one(item, 'textarea[aria-label="Shot blocking"]') as HTMLTextAreaElement;
    const type = async (value: string) => act(async () => {
      text.value = value;
      text.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await type("Two at the table.");
    assert.equal(sent.at(-1), normal);
    assert.equal(button("Review prompt and price").disabled, false);
    await click(button("Review prompt and price"));
    const first = ClientMessageSchema.parse(sent.at(-1));
    assert.ok(first.kind === "frame-run-quote" && first.pencilLayout === "Two at the table.");
    assert.equal(one(item, '[aria-label="Inherited scene context"]'), null);
    assert.match(one(item, '[aria-label="Pencil composition prompt"]')!.textContent!, /Two at the table.*featureless pencil figures/s);
    assert.equal(button("Generate frames").disabled, false);
    await type("One at the door.");
    assert.ok(button("Generate frames").disabled);
    await click(button("Review prompt and price"));
    await click(button("Generate frames"));
    const start = ClientMessageSchema.parse(sent.at(-1));
    assert.ok(start.kind === "frame-run-start" && start.shotId === "sh_13");
    assert.equal(start.pencilLayout, "One at the door.");
    assert.equal(start.quotedMicroUsd, 37_000);
  });

  it("defaults an unpinned production to a model that can deliver its aspect", async () => {
    const square = { ...IMAGE_MODEL, id: "square-image", displayName: "Square image", limits: { aspects: ["1:1"] } };
    const wide = { ...IMAGE_MODEL, id: "wide-image", displayName: "Wide image" };
    const state = stateWith({ imageModels: [square, wide] });
    state.app.routing.defaults.image = square.id;
    const sent: ClientMessage[] = [];
    const item = await mount(state, sent);
    await click(named(item, "Generate frames"));

    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    assert.equal(request.modelId, wide.id);
    assert.match(one(item, '[aria-label="Image model"] [aria-checked="true"]')?.textContent ?? "", /Wide image/);
  });

  it("offers Codex Image for the production's shape at the size its prompt returns (issue 3106)", async () => {
    const square = { ...IMAGE_MODEL, id: "square-image", displayName: "Square image", limits: { aspects: ["1:1"] } };
    const codex: ManifestModel = {
      id: "codex-image",
      provider: "codex",
      capability: "image",
      displayName: "Codex Image",
      accepts: { referenceImages: 4, referenceRoles: false, startFrame: false, endFrame: false },
      limits: { providerSelectedSize: true, promptedSizes: { "9:16": { width: 941, height: 1672 }, "16:9": { width: 1672, height: 941 } } },
      pricing: { kind: "included-plan" },
    };
    const state = stateWith({ imageModels: [square, codex] });
    state.app.providers.push({
      id: "codex",
      configured: true,
      validation: "valid",
      probes: [{ capability: "image", available: true }],
      lastValidated: "2026-08-30T12:00:00Z",
      fault: null,
    });
    state.app.routing.defaults.image = square.id;
    const sent: ClientMessage[] = [];
    const item = await mount(state, sent);
    await click(named(item, "Generate frames"));

    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    assert.equal(request.modelId, codex.id, "the 16:9 production opens on the route that can make it");
    assert.match(one(item, '[aria-label="Image model"] [aria-checked="true"]')?.textContent ?? "", /Codex Image.*1672×941 · 4 refs/);
    assert.equal(one(item, ".fy-swgen__guard"), null);
  });

  it("preserves an explicit incompatible model and names a compatible alternative", async () => {
    const square = { ...IMAGE_MODEL, id: "square-image", displayName: "Square image", limits: { aspects: ["1:1"] } };
    const wide = { ...IMAGE_MODEL, id: "wide-image", displayName: "Wide image" };
    const state = stateWith({ imageModels: [square, wide] });
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta.models = { ...production.meta.models, image: square.id };
    const sent: ClientMessage[] = [];
    const item = await mount(state, sent, true, "Square image cannot deliver 16:9 - it offers 1:1");
    await click(named(item, "Generate frames"));

    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    assert.equal(request.modelId, square.id, "an explicit production choice is never silently replaced");
    assert.match(one(item, ".fy-swgen__guard")?.textContent ?? "", /Choose FAL · Wide image, which supports 16:9/);
    assert.match(one(item, '[aria-label="Image model"] [aria-checked="true"]')?.textContent ?? "", /^FAL · Square imageno 16:9 · 4 refs$/);
  });

  // A frame's prompt never has the look pasted in (SPEC-012 R-14): a production style set to make
  // a music video's frames look filmed reached none of them, and nothing said so (issue 3188).
  it("names the look a frame run does not add on its primary", async () => {
    const primary = (item: Mounted) =>
      [...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLButtonElement;
    const inherited = await mount(stateWith());
    await click(named(inherited, "Generate frames"));
    assert.equal(primary(inherited).title, "World look not added · Arke writes it into shot prompts");
    assert.ok(primary(inherited).classList.contains("fy-tip--end"), "the tip hangs inside the footer");

    const styled = stateWith();
    const production = styled.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta = { ...production.meta, styleOverride: "Photographed on 35 mm colour negative film." };
    const item = await mount(styled);
    await click(named(item, "Generate frames"));
    assert.equal(primary(item).title, "Production style not added · Arke writes it into shot prompts");
    assert.equal(primary(item).dataset.tip, primary(item).title, "said on focus as well as under the pointer");
  });

  describe("the production's image model (issue 3107)", () => {
    const nano = { ...IMAGE_MODEL, id: "nano-like", displayName: "Nano image" };
    const openai: ManifestModel = {
      ...IMAGE_MODEL,
      id: "gpt-image-2",
      provider: "openai",
      displayName: "GPT Image 2",
      accepts: { ...IMAGE_MODEL.accepts, referenceImages: 16 },
      limits: { aspects: ["1:1", "3:2", "2:3"] },
    };
    const fal: ManifestModel = { ...openai, id: "gpt-image-2-fal", provider: "fal", limits: { aspects: ["16:9", "9:16"] } };
    const withRoutes = () => {
      // Nano first, so a list-order fallback would land on it.
      const state = stateWith({ imageModels: [nano, openai, fal] });
      state.app.providers.push({
        id: "openai",
        configured: true,
        validation: "valid",
        probes: [{ capability: "image", available: true }],
        lastValidated: "2026-08-30T12:00:00Z",
        fault: null,
      });
      return state;
    };
    const quoted = (sent: ClientMessage[]) =>
      sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    const selected = (item: Mounted) => one(item, '[aria-label="Image model"] [aria-checked="true"]')?.textContent ?? "";

    it("opens on the production's own model when it can make the frames", async () => {
      const state = withRoutes();
      state.app.routing.defaults.image = nano.id;
      state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!.meta.models = { image: fal.id };
      const sent: ClientMessage[] = [];
      const item = await mount(state, sent);
      await click(named(item, "Generate frames"));
      assert.equal(quoted(sent).modelId, fal.id);
      assert.match(selected(item), /^FAL · GPT Image 2/);
    });

    it("opens on the same model through another provider when the inherited route cannot make the shape", async () => {
      const state = withRoutes();
      state.app.routing.defaults.image = openai.id;
      const sent: ClientMessage[] = [];
      const item = await mount(state, sent);
      await click(named(item, "Generate frames"));
      assert.equal(quoted(sent).modelId, fal.id, "GPT Image 2 still, not the first model listed");
      assert.match(selected(item), /^FAL · GPT Image 2/);
      assert.equal(one(item, ".fy-swgen__guard"), null);
    });

    it("names every route by its provider, as the Models card does", async () => {
      const state = withRoutes();
      state.app.routing.defaults.image = openai.id;
      const item = await mount(state, []);
      await click(named(item, "Generate frames"));
      const chips = all(item, '[aria-label="Image model"] [role="radio"]').map((chip) => {
        const detail = chip.querySelector("span")?.textContent ?? "";
        return { name: (chip.textContent ?? "").slice(0, -detail.length), detail };
      });
      assert.deepEqual(chips.map((chip) => chip.name), ["FAL · Nano image", "OpenAI · GPT Image 2", "FAL · GPT Image 2"]);
      assert.equal(chips[1]!.detail, "no 16:9 · 16 refs", "the route that cannot make the shape says so");
      assert.equal(chips[2]!.detail, "1536×864 · 16 refs");
    });
  });

  it("ignores an unrelated start result", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent);
    await click(named(item, "Generate frames"));
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    await click([...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    await act(async () => emitStartResult({ requestId: "01J8E0000000000000000000Q9", quoteId: QUOTE_ID, disposition: "accepted" }));
    await act(async () => emitStartResult({ requestId: request.requestId, quoteId: "01J8E0000000000000000000Q8", disposition: "accepted" }));
    assert.ok(one(item, ".fy-swgen"));
    assert.match(one(item, ".fy-swgen")?.textContent ?? "", /Starting frame run/);
    await act(async () => emitStartResult({ requestId: request.requestId, quoteId: QUOTE_ID, disposition: "accepted" }));
    assert.equal(one(item, ".fy-swgen"), null, "unrelated results do not consume the matching listener");
  });

  it("keeps a refusal open, says the exact reason, consumes the quote, and requotes", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent);
    await click(named(item, "Generate frames"));
    const first = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    const dialog = one(item, ".fy-swgen")!;
    const primary = [...dialog.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement;
    await click(primary);
    await click(primary);
    assert.equal(sent.filter((message) => message.kind === "frame-run-start").length, 1, "pending prevents a second press");
    await act(async () => emitStartResult({ requestId: first.requestId, quoteId: QUOTE_ID, disposition: "refused", reason: "the frame-run quote is stale; request a new quote" }));
    assert.ok(one(item, ".fy-swgen"));
    assert.match(dialog.textContent ?? "", /the frame-run quote is stale; request a new quote/);
    assert.equal(__stateForTest().frameRunQuotes[first.requestId], undefined);
    assert.equal(__stateForTest().frameRunStartResults[`${first.requestId}:${QUOTE_ID}`], undefined, "refused result is consumed");
    const quotes = sent.filter((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote");
    assert.equal(quotes.length, 2);
    assert.notEqual(quotes[1]!.requestId, first.requestId);
    assert.equal(quotes[1]!.mode, first.mode);
    assert.equal(quotes[1]!.modelId, first.modelId);
    assert.equal(quotes[1]!.scope, first.scope);
    assert.equal(([...dialog.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLButtonElement).disabled, false);
  });

  describe("a press across a refresh (issue 3159)", () => {
    const quoteRequests = (sent: ClientMessage[]) =>
      sent.filter((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote");
    const starts = (sent: ClientMessage[]) =>
      sent.filter((message): message is Extract<ClientMessage, { kind: "frame-run-start" }> => message.kind === "frame-run-start");
    const primary = (item: Mounted) =>
      [...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLButtonElement;
    /** Another scene's frame landed: the studio refreshes, and nothing this run sends moved. */
    const landedElsewhere = (): ClientState => {
      const state = stateWith();
      state.world!.artifacts.push({
        id: "ar_01J8E0000000000000000000A9",
        kind: "image",
        file: "elsewhere.png",
        hash: "sha256:0123456789abcdef",
        origin: { by: "system", producedBy: `frame-run:${JOB_3}` },
        links: ["sh_20"],
        created: "2026-08-30T12:00:30Z",
      });
      return state;
    };
    let seq = 100;
    const refresh = async (state: ClientState) => act(async () => __handleFrameForTest({ kind: "snapshot", seq: ++seq, state }));

    it("starts on the quote it was priced on when the studio refreshes before and during the press", async () => {
      const sent: ClientMessage[] = [];
      const item = await mount(stateWith(), sent);
      await click(named(item, "Generate frames"));
      const request = quoteRequests(sent)[0]!;

      await refresh(landedElsewhere());
      assert.equal(one(item, ".fy-swgen__guard"), null, "a refresh is not a refusal");
      assert.match(one(item, ".fy-swgen")?.textContent ?? "", /2 frames · \$0.08/, "the price still stands");
      assert.equal(primary(item).disabled, false);
      assert.equal(quoteRequests(sent).length, 1, "nothing to price again");

      await click(primary(item));
      assert.deepEqual(starts(sent).map((start) => ({ requestId: start.requestId, quoteId: start.quoteId, quoteSignature: start.quoteSignature })), [
        { requestId: request.requestId, quoteId: QUOTE_ID, quoteSignature: SIGNATURE },
      ]);
      await refresh(landedElsewhere());
      assert.match(one(item, ".fy-swgen")?.textContent ?? "", /Starting frame run/, "the press is still waiting on its answer");
      assert.equal(one(item, ".fy-swgen__guard"), null);

      await act(async () => emitStartResult({ requestId: request.requestId, quoteId: QUOTE_ID, disposition: "accepted" }));
      assert.equal(one(item, ".fy-swgen"), null, "the acceptance closes it");
    });

    it("keeps a quote asked for before a refresh that answers after it", async () => {
      const sent: ClientMessage[] = [];
      const item = await mount(stateWith(), sent, false);
      await click(named(item, "Generate frames"));
      const request = quoteRequests(sent)[0]!;
      await refresh(landedElsewhere());
      await act(async () => emitQuote(quoteFor(request)));
      assert.equal(quoteRequests(sent).length, 1);
      assert.equal(primary(item).disabled, false, "the answer still arms the press");
    });

    it("names what moved when the run is no longer the one priced, and starts nothing until pressed again", async () => {
      const sent: ClientMessage[] = [];
      const item = await mount(stateWith(), sent, false);
      await click(named(item, "Generate frames"));
      const first = quoteRequests(sent)[0]!;
      await act(async () => emitQuote(quoteFor(first)));
      await click(primary(item));
      await act(async () => emitStartResult({ requestId: first.requestId, quoteId: QUOTE_ID, disposition: "refused", reason: "the frame-run quote is stale; request a new quote" }));

      const second = quoteRequests(sent).at(-1)!;
      assert.notEqual(second.requestId, first.requestId, "the refusal asks again");
      const repriced = quoteFor(second);
      const quoteId = "01J8E0000000000000000000Q3";
      await act(async () => emitQuote({
        ...repriced,
        quoteId,
        signature: `sha256:${"b".repeat(64)}`,
        estimatedMicroUsd: 118_234,
        steps: repriced.steps.map((step) => ({ ...step, estimatedMicroUsd: 118_234 })),
      }));
      assert.equal(one(item, ".fy-swgen__guard")?.textContent, "Price changed");
      assert.match(one(item, ".fy-swgen")?.textContent ?? "", /2 frames · \$0.12/, "the new price is offered");
      assert.equal(starts(sent).length, 1, "nothing starts on its own");
      assert.equal(primary(item).disabled, false);

      await click(primary(item));
      assert.deepEqual(
        { quoteId: starts(sent).at(-1)!.quoteId, quotedMicroUsd: starts(sent).at(-1)!.quotedMicroUsd },
        { quoteId, quotedMicroUsd: 118_234 },
      );
      assert.equal(one(item, ".fy-swgen__guard"), null, "a new press clears the label");
    });

    it("says a reconnect lost the answer only when a start was in flight", async () => {
      const sent: ClientMessage[] = [];
      const item = await mount(stateWith(), sent);
      await click(named(item, "Generate frames"));
      const reconnect = async () => act(async () => {
        __connectionStatusForTest("open");
        __handleFrameForTest({ kind: "snapshot", seq: ++seq, state: stateWith() });
      });

      await reconnect();
      assert.equal(one(item, ".fy-swgen__guard"), null, "nothing was pressed");
      assert.equal(quoteRequests(sent).length, 2, "the quote is asked for again");
      assert.equal(primary(item).disabled, false);

      await click(primary(item));
      await reconnect();
      assert.equal(one(item, ".fy-swgen__guard")?.textContent, "The studio reconnected before the frame run was confirmed.");
    });

    it("labels each thing priced that moved", () => {
      const before = quoteFor({
        kind: "frame-run-quote",
        requestId: "01J8E0000000000000000000Q1",
        worldId: FIXTURE_WORLD_ID,
        productionId: "saltlight",
        sceneId: "sc_04",
        mode: "board",
        modelId: IMAGE_MODEL.id,
        scope: "missing",
      });
      const signature = `sha256:${"c".repeat(64)}`;
      const step = before.steps[0]!;
      assert.equal(quoteChange(before, { ...before, requestId: "01J8E0000000000000000000Q4", quoteId: "01J8E0000000000000000000Q5" }), null, "the run that was priced");
      assert.equal(quoteChange(before, { ...before, signature, steps: [{ ...step, references: [] }] }), "References changed");
      assert.equal(
        quoteChange(before, { ...before, signature, includedCount: 1, estimatedMicroUsd: 37_000, steps: [{ ...step, requestShotIds: ["sh_12"], updateShotIds: ["sh_12"], estimatedMicroUsd: 37_000 }] }),
        "Price and shots changed",
      );
      assert.equal(
        quoteChange(before, { ...before, signature, estimatedMicroUsd: 1, steps: [{ ...step, requestShotIds: ["sh_12"], updateShotIds: ["sh_12"], references: [], estimatedMicroUsd: 1 }] }),
        "Price, shots and references changed",
      );
      assert.equal(quoteChange(before, { ...before, signature, sceneVersion: 3 }), "Scene changed", "the script or a sheet moved under the same price");
      assert.equal(quoteChange(before, { ...before, signature, pencilLayout: "Two at the door." }), null, "a new layout is a new choice");
      assert.equal(quoteChange(before, { ...before, signature, modelId: "other-image" }), null, "another choice is a new quote, not a change");
    });
  });

  it("ignores stale quote replies after options change and supports roving radio keys", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith(), sent, false);
    await click(named(item, "Generate frames"));
    const first = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    const boardRadio = one(item, '[aria-label="Frame generation method"] [aria-checked="true"]')!;
    const key = new dom.window.Event("keydown", { bubbles: true }) as unknown as KeyboardEvent;
    Object.defineProperty(key, "key", { value: "ArrowLeft" });
    await act(async () => boardRadio.dispatchEvent(key));
    const requests = sent.filter((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote");
    const current = requests.at(-1)!;
    assert.notEqual(current.requestId, first.requestId);
    assert.equal(current.mode, "per-shot");

    await act(async () => emitQuote(quoteFor(first)));
    const dialogPrimary = () => [...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLButtonElement;
    assert.equal(dialogPrimary().disabled, true, "stale authorization stays disabled");
    await act(async () => emitQuote(quoteFor(current)));
    assert.equal(dialogPrimary().disabled, false);
  });

  it("shows backend blockedReason and preserves a stranded production image model", async () => {
    const state = stateWith({ imageModels: [IMAGE_MODEL, { ...IMAGE_MODEL, id: "other", displayName: "Other image" }] });
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta.models = { ...production.meta.models, image: IMAGE_MODEL.id };
    state.app.models.disabled.push(IMAGE_MODEL.id);
    const sent: ClientMessage[] = [];
    const item = await mount(state, sent, true, "Frame image is not currently eligible to run");
    await click(named(item, "Generate frames"));
    const dialog = one(item, ".fy-swgen")!;
    assert.match(dialog.textContent ?? "", /Frame image · unavailable/);
    assert.match(dialog.textContent ?? "", /has not been replaced by another model/);
    assert.match(dialog.textContent ?? "", /Frame image is not currently eligible to run/);
    assert.equal(dialog.querySelector("h2")?.textContent, "Generate 2 frames");
    assert.equal(dialog.querySelector(".fy-swgen__estimate")?.textContent?.trim(), "2 frames");
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "frame-run-quote" }> => message.kind === "frame-run-quote")!;
    assert.equal(__stateForTest().frameRunQuotes[request.requestId]?.sceneVersion, null, "a blocked quote with no readable scene still matches its option identity");
    assert.equal(request.modelId, IMAGE_MODEL.id, "the stored unavailable choice is quoted, not a fallback");
    assert.equal([...dialog.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Generate frames"), false);

    const rowItem = await mount(stateWith(), [], true, "Frame image is not currently eligible to run");
    const row = one(rowItem, '[data-testid="workspace-row-sh_13"]')!;
    await click([...row.querySelectorAll("button")].find((button) => button.textContent === "Generate frame") as HTMLElement);
    const rowDialog = one(rowItem, ".fy-swgen")!;
    assert.equal(rowDialog.querySelector("h2")?.textContent, "Generate 1 frame");
    assert.equal(rowDialog.querySelector(".fy-swgen__estimate")?.textContent?.trim(), "1 frame");
  });

  it("keeps all three zero guards behind backend quotes", async () => {
    const allFramed = await mount(stateWith({ allFramed: true }));
    await click(named(allFramed, "Generate frames"));
    const selectedScope = one(allFramed, '[aria-label="Frames to include"] [aria-checked="true"]')!;
    assert.match(selectedScope.textContent ?? "", /Every shot/);

    const noShots = await mount(stateWith({ noShots: true }), [], true, "nothing to generate - this scope contains zero shots");
    await click(named(noShots, "Generate frames"));
    assert.match(one(noShots, ".fy-swgen")?.textContent ?? "", /nothing to generate - this scope contains zero shots/);
    assert.equal(all(noShots, "button").filter((button) => button.textContent?.trim() === "Generate frames").length, 1, "only the header primary remains");
  });

  it("keeps the dialog open when start cannot be sent", async () => {
    const item = await mount(stateWith());
    await click(named(item, "Generate frames"));
    __setBridgeForTest(null);
    await click([...one(item, ".fy-swgen")!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Generate frames") as HTMLElement);
    assert.ok(one(item, ".fy-swgen"));
    assert.match(one(item, ".fy-swgen")?.textContent ?? "", /could not be sent/);
  });
});

describe("durable run projections", () => {
  it("joins recovery by world, production, and scene, then sends pause/resume/cancel", async () => {
    const wrongWorld = { ...frameState(), worldId: "01J8F3K2QW9VZX4N7M0RTYB6HD" };
    const active = frameState();
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith({ runs: [wrongWorld, active] }), sent);
    assert.match(one(item, '[data-testid="frame-run-bar"]')?.textContent ?? "", /Shot 12.*0 of 2 frames.*~9s left/);
    const editsBefore = sent.filter((message) => message.kind === "scene-command").length;
    const script = one(item, ".fy-swrow__script")!;
    const textarea = script.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      textarea.value = "Edited while frames run.";
      textarea.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    await act(async () => script.dispatchEvent(new dom.window.Event("focusout", { bubbles: true })));
    assert.equal(
      sent.filter((message) => message.kind === "scene-command").length,
      editsBefore + 1,
      "the script edit is sent among recovery polling",
    );
    await click(named(item, "Pause"));
    await click(named(item, "Cancel"));
    assert.equal(sent.at(-2)?.kind, "frame-run-pause");
    assert.equal(sent.at(-1)?.kind, "frame-run-cancel");

    await act(async () => __setStateForTest(stateWith({ runs: [frameState({ paused: true })] })));
    assert.match(one(item, '[data-testid="frame-run-bar"]')?.textContent ?? "", /paused · finishing 2/);
    await click(named(item, "Resume"));
    assert.equal(sent.at(-1)?.kind, "frame-run-resume");
  });

  it("uses authoritative shot counts without aggregate board overcount", async () => {
    const complete = frameState({
      mode: "board",
      first: { status: "succeeded", finalization: "complete", etaSec: null },
      firstLanding: "filed",
    });
    const item = await mount(stateWith({ runs: [complete] }));
    assert.equal(complete.filedShots, 2);
    assert.match(one(item, '[data-testid="frame-run-bar"]')?.textContent ?? "", /^2 frames added/);
  });

  it("completes and names a board whose local finalization failed", async () => {
    const failed = frameState({
      mode: "board",
      first: {
        status: "succeeded",
        finalization: "failed",
        finalizationError: "board panels could not be prepared",
        etaSec: null,
      },
    });
    const item = await mount(stateWith({ runs: [failed] }));
    assert.match(one(item, '[data-testid="frame-run-bar"]')?.textContent ?? "", /^0 frames added · 2 failed/);
    assert.match(one(item, ".fy-swrunboards")?.textContent ?? "", /Board A.*board panels could not be prepared/);
    assert.equal(all(item, "button").some((button) => ["Pause", "Cancel"].includes(button.textContent?.trim() ?? "")), false);
  });

  it("offers the free finalization retry promised by a failed shot row", async () => {
    const sent: ClientMessage[] = [];
    const failed = frameState({
      first: {
        status: "succeeded",
        finalization: "failed",
        finalizationError: "Generation completed, but its result could not be prepared. Retry finalization; this will not contact the provider or charge again.",
        etaSec: null,
      },
    });
    const state = stateWith({ runs: [failed] });
    state.app.jobs = [failedFinalizationJob({ kind: "shot", id: "sh_12", coversShots: ["sh_12"] })];
    const item = await mount(state, sent);
    const row = one(item, '[data-testid="workspace-row-sh_12"]')!;
    const retry = [...row.querySelectorAll("button")].find((button) => button.textContent === "Retry finalization") as HTMLElement;
    assert.ok(retry, "the control sits beside the sentence that promises it");

    await click(retry);
    assert.deepEqual(sent.at(-1), { kind: "retry-job-finalization", jobId: JOB_1 });
  });

  it("offers one finalization retry on a failed board rather than one per shot", async () => {
    const sent: ClientMessage[] = [];
    const failed = frameState({
      mode: "board",
      first: {
        status: "succeeded",
        finalization: "failed",
        finalizationError: "board panels could not be prepared",
        etaSec: null,
      },
    });
    const state = stateWith({ runs: [failed] });
    state.app.jobs = [failedFinalizationJob({ kind: "board-sheet", coversShots: ["sh_12", "sh_13"] })];
    const item = await mount(state, sent);
    const retries = all(item, "button").filter((button) => button.textContent === "Retry finalization");
    assert.equal(retries.length, 1);
    assert.ok(one(item, ".fy-swrunboards")?.contains(retries[0]!));

    await click(retries[0]!);
    assert.deepEqual(sent.at(-1), { kind: "retry-job-finalization", jobId: JOB_1 });
  });

  it("says why a board could not be split and offers a new board, not finalization (issue 3154)", async () => {
    const sent: ClientMessage[] = [];
    const reason = "The picture came back 1024×1024 instead of 1536×432";
    const run = structuredClone(frameState({ mode: "board" }).run);
    run.steps[0]!.landingRefusal = reason;
    const refused = FrameRunStateSchema.parse(foldFrameRun(run, [{ id: JOB_1, status: "succeeded", finalization: "complete" }]));
    const state = stateWith({ runs: [refused] });
    // The sheet itself finalized: nothing is owed locally, so nothing offers to replay it.
    state.app.jobs = [{ ...failedFinalizationJob({ kind: "board-sheet", coversShots: ["sh_12", "sh_13"] }), finalization: { status: "complete", error: null, updatedAt: "2026-08-30T12:01:00Z" } }];
    const item = await mount(state, sent);
    const line = one(item, ".fy-swrunboards")!;
    assert.match(line.textContent ?? "", new RegExp(`Board A.*${reason}`));
    assert.equal(all(item, "button").some((button) => button.textContent === "Retry finalization"), false);
    assert.match(one(item, '[data-testid="workspace-row-sh_12"]')!.textContent ?? "", new RegExp(reason), "each shot's row names it too");
    await click([...line.querySelectorAll("button")].find((button) => button.textContent === "Retry board") as HTMLElement);
    assert.deepEqual(sent.at(-1), { kind: "frame-run-retry-step", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", runId: RUN_ID, stepIndex: 0 });
  });

  it("offers failed board retry only, then a cell retry only from backend per-shot facts", async () => {
    const sent: ClientMessage[] = [];
    const failed = frameState({ mode: "board", first: { status: "failed", failureClass: "transient", error: "provider timed out", etaSec: null } });
    const state = stateWith({ runs: [failed] });
    // Repack the live scene away from the frozen two-shot Board A.
    const scene = state.world!.productions[0]!.scenes[0]!;
    orderedShots(scene)[0]!.durationSec = 15;
    const item = await mount(state, sent);
    const row = one(item, '[data-testid="workspace-row-sh_12"]')!;
    assert.equal([...row.querySelectorAll("button")].some((button) => button.textContent === "Retry"), false);
    const durableFailure = one(item, ".fy-swrunboards")!;
    assert.match(durableFailure.textContent ?? "", /Board A.*provider timed out/);
    await click([...durableFailure.querySelectorAll("button")].find((button) => button.textContent === "Retry board") as HTMLElement);
    assert.deepEqual(sent.at(-1), { kind: "frame-run-retry-step", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", runId: RUN_ID, stepIndex: 0 });

    const successful = frameState({ mode: "board", first: { status: "succeeded", finalization: "complete", etaSec: null }, firstLanding: "filed" });
    await act(async () => __setStateForTest(stateWith({ runs: [successful] })));
    const retry = [...row.querySelectorAll("button")].find((button) => button.textContent === "Retry") as HTMLElement;
    assert.ok(retry);
    await click(retry);
    assert.deepEqual(sent.at(-1), { kind: "frame-run-retry-cell", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", runId: RUN_ID, stepIndex: 0, shotId: "sh_12" });
  });

  it("keeps view tabs available so a failed run can move from Flow to Storyboard", async () => {
    const sent: ClientMessage[] = [];
    const failed = frameState({ mode: "board", first: { status: "failed", failureClass: "transient", error: "provider timed out", etaSec: null } });
    const item = await mount(stateWith(), sent);
    await click(all(item, ".fy-sw__tab").find((tab) => tab.textContent === "Flow")!);
    await act(async () => __setStateForTest(stateWith({ runs: [failed] })));
    assert.ok(one(item, '[data-testid="workspace-flow"]'));
    assert.ok(one(item, '[data-testid="frame-run-bar"]'));
    assert.ok(one(item, ".fy-swrunboards"), "durable board retry remains visible in Flow");
    await click(all(item, ".fy-sw__tab").find((tab) => tab.textContent === "Storyboard")!);
    assert.ok(one(item, '[data-testid="workspace-rows"]'));
    const retry = [...one(item, ".fy-swrunboards")!.querySelectorAll("button")].find((button) => button.textContent === "Retry board") as HTMLElement;
    await click(retry);
    assert.equal(sent.at(-1)?.kind, "frame-run-retry-step");
  });

  it("names held lanes, hides terminal retry, and marks edits newer than the frozen run", async () => {
    const held = frameState({ sceneVersion: 1, first: { status: "running", failureClass: "provider-fault", error: "quota probe failed", providerHeld: true } });
    const item = await mount(stateWith({ runs: [held] }));
    const firstRow = one(item, '[data-testid="workspace-row-sh_12"]')!;
    assert.match(firstRow.textContent ?? "", /quota probe failed · lane held/);
    assert.match(firstRow.textContent ?? "", /script changed/);

    const terminal = frameState({ first: { status: "failed", failureClass: "terminal", error: "content policy", etaSec: null } });
    await act(async () => __setStateForTest(stateWith({ runs: [terminal] })));
    assert.match(firstRow.textContent ?? "", /content policy/);
    assert.equal([...firstRow.querySelectorAll("button")].some((button) => button.textContent === "Retry"), false);
  });

  it("drops the lane-held suffix once an offline job has given up", async () => {
    // A queued offline job is genuinely held: the dispatcher paused the lane and resumes it with
    // connectivity. The exhausted job is terminal and nothing is paused, so its row must not
    // promise a resume (issue 697).
    const queued = frameState({ first: { status: "queued", failureClass: "offline", error: "fetch failed", etaSec: null } });
    const item = await mount(stateWith({ runs: [queued] }));
    const firstRow = one(item, '[data-testid="workspace-row-sh_12"]')!;
    assert.match(firstRow.textContent ?? "", /fetch failed · lane held/);

    const exhausted = { status: "failed" as const, failureClass: "offline" as const, error: "gave up after 4 attempts: fetch failed", etaSec: null };
    await act(async () => __setStateForTest(stateWith({ runs: [frameState({ first: exhausted })] })));
    assert.match(firstRow.textContent ?? "", /gave up after 4 attempts: fetch failed/);
    assert.doesNotMatch(firstRow.textContent ?? "", /lane held/);

    await act(async () => __setStateForTest(stateWith({ runs: [frameState({ mode: "board", first: exhausted })] })));
    const durableFailure = one(item, ".fy-swrunboards")!;
    assert.match(durableFailure.textContent ?? "", /Board A.*gave up after 4 attempts: fetch failed/);
    assert.doesNotMatch(durableFailure.textContent ?? "", /lane held/);
  });

  it("reviews this run's filed artifact with the shot in its accessible name and dismisses", async () => {
    const sent: ClientMessage[] = [];
    const complete = frameState({ first: { status: "succeeded", finalization: "complete", etaSec: null }, firstLanding: "filed", second: { status: "failed", failureClass: "terminal", error: "invalid parameters", etaSec: null } });
    const state = stateWith({ runs: [complete] });
    state.world!.artifacts.push({
      id: "ar_01J8E0000000000000000000R1",
      kind: "image",
      file: "run-frame.png",
      hash: "sha256:0123456789abcdef",
      origin: { by: "system", producedBy: `frame-run:${JOB_1}` },
      links: ["saltlight", "sh_12"],
      production: "saltlight",
      created: "2026-08-30T12:01:00Z",
    });
    const item = await mount(state, sent);
    assert.match(one(item, '[data-testid="frame-run-bar"]')?.textContent ?? "", /1 frame added · 1 failed/);
    // Review opens the first frame the run put down in the one lightbox, to arrow through (R-19).
    await click(named(item, "Review"));
    assert.equal(one(item, ".fy-swlightbox img")?.getAttribute("alt"), "Maren at the rail, listening");
    assert.match(one(item, ".fy-swlightbox")?.textContent ?? "", /shot 12/);
    await click(one(item, '.fy-swlightbox [aria-label="Close"]')!);
    await click(one(item, '[aria-label="Dismiss frame run"]')!);
    assert.equal(sent.at(-1)?.kind, "frame-run-dismiss");
  });
});

describe("durable frame-run reports in Arke", () => {
  for (const partial of [false, true]) it(`keeps a ${partial ? "partially generated" : "zero-output"} cancelled run terminal`, async () => {
    const run = frameState({
      cancelled: true,
      first: { status: partial ? "succeeded" : "cancelled", finalization: "complete", etaSec: null },
      second: { status: "cancelled", etaSec: null },
      ...(partial ? { firstLanding: "filed" as const } : {}),
    });
    const item = await mountReport([run]);
    const report = one(item, ".fy-chat__runsummary")!;
    assert.equal(report.getAttribute("data-state"), "cancelled");
    assert.equal(report.hasAttribute("open"), false);
    assert.equal(report.querySelector("summary")?.textContent, partial ? "Cancelled · 1 frame generated" : "Cancelled");
    assert.equal(report.querySelector(".fy-chat__runreport-retry"), null);
  });

  it("keeps entirely overtaken runs complete and names the newer frames preserved", async () => {
    const run = frameState({
      first: { status: "succeeded", finalization: "complete", etaSec: null },
      second: { status: "succeeded", finalization: "complete", etaSec: null },
      firstLanding: "superseded",
      secondLanding: "superseded",
    });
    const item = await mountReport([run]);
    const report = one(item, ".fy-chat__runsummary")!;
    assert.equal(report.getAttribute("data-state"), "complete");
    assert.equal(report.hasAttribute("open"), false);
    assert.equal(report.querySelector("summary")?.textContent, "2 newer frames kept");
    assert.equal(report.querySelector(".fy-chat__runreport-retry"), null);
  });

  it("counts filed and overtaken shots separately in a mixed run summary", async () => {
    const run = frameState({
      first: { status: "succeeded", finalization: "complete", etaSec: null },
      second: { status: "succeeded", finalization: "complete", etaSec: null },
      firstLanding: "filed",
      secondLanding: "superseded",
    });
    const item = await mountReport([run]);
    const report = one(item, ".fy-chat__runsummary")!;
    assert.equal(report.getAttribute("data-state"), "complete");
    assert.equal(report.hasAttribute("open"), false);
    assert.equal(report.querySelector("summary")?.textContent, "1 frame generated · 1 newer frame kept");
  });

  it("joins only the exact causal run and exposes its steps, failure, selection, and retry", async () => {
    const failed = frameState({
      first: { status: "failed", failureClass: "transient", error: "provider timed out", etaSec: null },
      second: { status: "succeeded", finalization: "complete", etaSec: null },
      secondLanding: "filed",
    });
    const mismatched = { ...failed, productionId: "another-production" };
    const loading = await mountReport([mismatched]);
    assert.match(one(loading, ".fy-chat__runreport")?.textContent ?? "", /Loading run report/);

    const sent: ClientMessage[] = [];
    const selected: string[] = [];
    const item = await mountReport([failed], sent, selected);
    assert.equal(one(item, ".fy-chat__runsummary")?.hasAttribute("open"), true, "unresolved failures stay expanded");
    assert.equal(one(item, ".fy-chat__runsummary > summary")?.textContent, "1 frame generated · needs attention");
    assert.equal(all(item, '.fy-chat__runreport-row[data-kind="step"]').length, 2);
    const failure = one(item, '.fy-chat__runreport-row[data-kind="failure"]')!;
    assert.match(failure.textContent ?? "", /provider timed out/);
    await click(failure.querySelector("button") as HTMLElement);
    assert.deepEqual(selected, ["sh_12"]);
    await click(failure.querySelector(".fy-chat__runreport-retry") as HTMLElement);
    assert.deepEqual(sent.at(-1), {
      kind: "frame-run-retry-step",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      runId: RUN_ID,
      stepIndex: 0,
    });
  });

  it("keeps the original failure words after a successful retry without offering it again", async () => {
    const item = await mountReport([retriedFrameState()]);
    assert.equal(one(item, ".fy-chat__runsummary")?.hasAttribute("open"), false, "resolved reports collapse while retaining their history");
    assert.equal(one(item, ".fy-chat__runsummary > summary")?.textContent, "2 frames generated", "retries count each shot once");
    const failure = one(item, '.fy-chat__runreport-row[data-kind="failure"]')!;
    assert.equal(failure.getAttribute("data-state"), "complete");
    assert.match(failure.textContent ?? "", /provider timed out · retried/);
    assert.equal(failure.querySelector(".fy-chat__runreport-retry"), null);
  });

  it("does not offer retry for a terminal refusal", async () => {
    const terminal = frameState({
      first: { status: "failed", failureClass: "terminal", error: "content policy", etaSec: null },
      second: { status: "succeeded", finalization: "complete", etaSec: null },
      secondLanding: "filed",
    });
    const item = await mountReport([terminal]);
    const failure = one(item, '.fy-chat__runreport-row[data-kind="failure"]')!;
    assert.match(failure.textContent ?? "", /content policy/);
    assert.equal(failure.querySelector(".fy-chat__runreport-retry"), null);
  });

  it("names an exhausted offline failure without claiming the lane is held", async () => {
    const offline = frameState({
      first: { status: "failed", failureClass: "offline", error: "gave up after 4 attempts: fetch failed", etaSec: null },
      second: { status: "succeeded", finalization: "complete", etaSec: null },
      secondLanding: "filed",
    });
    const item = await mountReport([offline]);
    const failure = one(item, '.fy-chat__runreport-row[data-kind="failure"]')!;
    assert.match(failure.textContent ?? "", /gave up after 4 attempts: fetch failed/);
    assert.doesNotMatch(failure.textContent ?? "", /lane held/);
  });
});

describe("board sheet review", () => {
  it("matches the prototype grid and sends board and cell retry through the durable run", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWithBoardSheet(), sent);
    const open = one(item, '[aria-label="View board sheet A"]')!;
    await click(open);

    const sheet = one(item, ".fy-swboard-sheet")!;
    assert.equal(sheet.parentElement?.classList.contains("fy-sw"), true, "the overlay mounts on the whole app frame");
    assert.match(sheet.textContent ?? "", /Board A.*shots 12–13 · 2 cells · one pass.*10\.0s \/ 15s/);
    assert.match(sheet.textContent ?? "", /One image, one pass .* cast, light and grade are shared/);
    assert.equal(one(item, ".fy-swboard-sheet__grid")?.getAttribute("data-columns"), "2");
    assert.equal(one(item, '[data-testid="board-sheet-cell-sh_12"]')?.getAttribute("style"), "aspect-ratio:16 / 9");
    assert.match(one(item, '[data-testid="board-sheet-cell-sh_12"] img')?.getAttribute("src") ?? "", /artifacts\/shot-12-board\.png$/);
    assert.match(one(item, '[data-testid="board-sheet-cell-sh_13"]')?.textContent ?? "", /no frame yet/);
    assert.match(one(item, '[data-testid="board-sheet-cell-sh_12"]')?.textContent ?? "", /shot 12.*4\.0s/);

    await click(one(item, '[aria-label="Retry shot 12 against board A"]')!);
    assert.deepEqual(sent.at(-1), {
      kind: "frame-run-retry-cell",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      runId: RUN_ID,
      stepIndex: 0,
      shotId: "sh_12",
    });
    await click([...sheet.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Retry board") as HTMLElement);
    assert.deepEqual(sent.at(-1), {
      kind: "frame-run-retry-step",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      runId: RUN_ID,
      stepIndex: 0,
    });
    await click(sheet);
    assert.equal(one(item, ".fy-swboard-sheet"), null);
  });

  it("keeps dismissed run lineage available without putting its bar back", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWithBoardSheet(true), sent);
    assert.equal(one(item, '[data-testid="frame-run-bar"]'), null);
    await click(named(item, "Show boards"));
    await click(one(item, '[aria-label="View board sheet A"]')!);
    assert.equal((one(item, '[aria-label="Retry shot 12 against board A"]') as HTMLButtonElement).disabled, false);
    await click(one(item, '[aria-label="Retry shot 12 against board A"]')!);
    assert.equal(sent.at(-1)?.kind, "frame-run-retry-cell");
  });

  it("retries a failed first board pass before any parent sheet exists", async () => {
    const failed = frameState({
      mode: "board",
      first: { status: "failed", failureClass: "transient", error: "provider timed out", etaSec: null },
    });
    const sent: ClientMessage[] = [];
    const item = await mount(stateWith({ runs: [failed] }), sent);
    await click(one(item, '[aria-label="View board sheet A"]')!);
    const retry = [...one(item, ".fy-swboard-sheet")!.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Retry board") as HTMLButtonElement;
    assert.equal(retry.disabled, false);
    await click(retry);
    assert.deepEqual(sent.at(-1), {
      kind: "frame-run-retry-step",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      runId: RUN_ID,
      stepIndex: 0,
    });
  });

  it("offers Retry for a fixed reference cell once the board parent exists", async () => {
    const sent: ClientMessage[] = [];
    const item = await mount(stateWithBoardSheet(false, true), sent);
    await click(one(item, '[aria-label="View board sheet A"]')!);
    const fixedRetry = one(item, '[aria-label="Retry shot 13 against board A"]') as HTMLButtonElement;
    assert.equal(fixedRetry.disabled, false);
    await click(fixedRetry);
    assert.deepEqual(sent.at(-1), {
      kind: "frame-run-retry-cell",
      worldId: FIXTURE_WORLD_ID,
      productionId: "saltlight",
      runId: RUN_ID,
      stepIndex: 0,
      shotId: "sh_13",
    });
  });

  it("uses three columns beyond four members and keeps portrait production cells", async () => {
    const state = stateWith();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    production.meta.aspect = "9:16";
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shots = orderedShots(scene);
    shots[0]!.description = "@maren-kest watches.";
    shots[1]!.description = "@maren-kest waits.";
    for (let number = 14; number <= 16; number += 1) {
      shots.push({ id: `sh_${number}`, number, title: `Beat ${number}`, description: "@maren-kest waits.", durationSec: 1 });
    }
    (scene as unknown as { shots: typeof shots }).shots = shots;
    const item = await mount(state);
    await click(named(item, "Show boards"));
    await click(one(item, '[aria-label="View board sheet A"]')!);
    assert.equal(one(item, ".fy-swboard-sheet__grid")?.getAttribute("data-columns"), "3");
    assert.equal(all(item, ".fy-swboard-sheet__cell").length, 5);
    assert.equal(one(item, ".fy-swboard-sheet__cell")?.getAttribute("style"), "aspect-ratio:9 / 16");
  });

  it("keeps the normative two-column board geometry for one member", async () => {
    const state = stateWith();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    (scene as unknown as { shots: unknown[] }).shots = [orderedShots(scene)[0]!];
    const item = await mount(state);
    await click(named(item, "Show boards"));
    await click(one(item, '[aria-label="View board sheet A"]')!);
    assert.equal(one(item, ".fy-swboard-sheet__grid")?.getAttribute("data-columns"), "2");
  });

  it("disables retained board retries while another run owns the scene", async () => {
    const state = stateWithBoardSheet(true);
    const active = frameState({ mode: "board" });
    active.run.id = "fr_01J8E0000000000000000000R2";
    active.run.createdAt = "2026-08-30T12:02:00Z";
    state.frameRuns.push(active);
    const item = await mount(state);
    await click(one(item, '[aria-label="View board sheet A"]')!);
    assert.equal((one(item, '[aria-label="Retry shot 12 against board A"]') as HTMLButtonElement).disabled, true);
    const retryBoard = [...one(item, ".fy-swboard-sheet")!.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Retry board") as HTMLButtonElement;
    assert.equal(retryBoard.disabled, true);
  });

  it("does not present an inherited boundary as a board frame and uses the effective duration", async () => {
    const state = stateWithBoardSheet();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
    const shot = orderedShots(scene)[0]!;
    delete shot.durationSec;
    delete production.selections.sh_12!.acceptedTakeId;
    const artifact = state.world!.artifacts.find((candidate) => candidate.id === production.selections.sh_12!.startFrameArtifactId)!;
    artifact.boundaryExtraction = {
      sourceTakeId: "tk_01J8E0000000000000000000T1",
      mediaTakeId: "tk_01J8E0000000000000000000T1",
      atSec: null,
      method: "ffmpeg-frame/1",
    };
    const item = await mount(state);
    await click(one(item, '[aria-label="View board sheet A"]')!);
    const cell = one(item, '[data-testid="board-sheet-cell-sh_12"]')!;
    assert.match(cell.textContent ?? "", /no frame yet/);
    assert.match(cell.textContent ?? "", new RegExp(`${DEFAULT_SHOT_SEC.toFixed(1)}s`));
  });
});

describe("frame-run store event flow", () => {
  it("folds run events and correlates quote events by requestId once", () => {
    const active = frameState();
    __setStateForTest(stateWith());
    __applyEventForTest({ at: "2026-08-30T12:00:00Z", type: "production.frame-run", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", runId: RUN_ID, state: active });
    assert.deepEqual(__stateForTest().state?.frameRuns, [active]);
    const seen: string[] = [];
    const requestId = "01J8E0000000000000000000Q1";
    subscribeFrameRunQuote(requestId, (event) => seen.push(event.quote.quoteId));
    const command = { kind: "frame-run-quote", requestId, worldId: FIXTURE_WORLD_ID, productionId: "saltlight", sceneId: "sc_04", mode: "board", modelId: IMAGE_MODEL.id, scope: "missing" } as const;
    const quote = quoteFor(command);
    emitQuote(quote);
    assert.deepEqual(__stateForTest().frameRunQuotes[requestId], quote);
    const abandoned = { ...quote, requestId: "01J8E0000000000000000000Q9" };
    emitQuote(abandoned);
    assert.deepEqual(seen, [QUOTE_ID]);
    assert.equal(__stateForTest().frameRunQuotes[abandoned.requestId], undefined, "an abandoned response is not cached");
    assert.equal(frameRunCommand(command), false, "the send boundary still owns disconnected delivery");
  });
});

it("shows live run steps from the sealed job keys and only their immutable frames", async () => {
  const run = frameState({ first: { status: "succeeded", finalization: "complete", etaSec: null }, firstLanding: "filed" });
  const state = stateWith({ runs: [run] }), production = state.world!.productions.find(p => p.meta.id === "saltlight")!;
  const base = production.takes[0]!;
  production.takes.push({ ...base, id: "tk_01J8E0000000000000000000T1", kind: "frame", jobId: JOB_1, coversShots: ["sh_12"], media: "exact-run.png" });
  const action = { worldId: FIXTURE_WORLD_ID, productionId: "saltlight", actionId: "act_01J8E0000000000000000000A1", actionKind: "world-chat-production-frame-run-retry-step", status: "running", generationWork: { jobKeys: [run.run.steps[0]!.dispatch.idempotencyKey], media: [] } } as unknown as ConversationActionCard;
  __setStateForTest(state);
  const container = dom.document.createElement("div") as unknown as HTMLElement, root = createRoot(container);
  mounted.push({ container, root });
  await act(async () => root.render(<MemoryRouter><ConversationFrameRunCard action={action} /></MemoryRouter>));
  assert.equal(container.querySelectorAll('.fy-chat__runreport-row[data-kind="step"]').length, 2);
  const imgs = [...container.querySelectorAll("img")];
  assert.equal(imgs.length, 1); assert.match(imgs[0]!.getAttribute("src")!, /exact-run.png/);
  await act(async () => root.render(<MemoryRouter><ConversationFrameRunCard action={{ ...action, generationWork: { jobKeys: ["01J8E0000000000000000000XX"], media: [] } }} /></MemoryRouter>));
  assert.equal(container.querySelector(".fy-chat__runsummary"), null, "a different purchase cannot borrow the run");
});
