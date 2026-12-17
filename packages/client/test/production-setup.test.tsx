import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { ProductionSetupStateSchema, WorldChatWorkspaceSchema, newId, newScreenAdaptation, nollywoodTarget, presetTarget, type ClientMessage, type ClientState, type ProductionSetupState } from "@arke-studio/contracts";
import { ProductionSetupScreen, ProductionSetupView } from "../src/screens/production-setup.js";
import { GlobalConversationEntry, GlobalWorldChatEntry } from "../src/components/global-chat.js";
import { GlobalChatContext } from "../src/components/global-chat-context.js";
import { GlobalChatController, chatSurfaceForPage } from "../src/lib/global-chat.js";
import { NewProductionScreen } from "../src/screens/world-productions.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
Object.assign(dom.HTMLElement.prototype, { focus() {}, scrollIntoView() {} });
// linkedom's innerText has no setter, and the composer writes its box through it.
Object.defineProperty(dom.HTMLElement.prototype, "innerText", {
  configurable: true, get(this: HTMLElement) { return this.textContent ?? ""; }, set(this: HTMLElement, value: string) { this.textContent = value; },
});
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
});
const ID = "cv_01J8F3K2QW9VZX4N7M0RTYB6HC";
const AT = "2026-09-08T09:00:00.000Z";
const REVIEW_ID = "01J8F3K2QW9VZX4N7M0RTYB6HD";
function draft(): ProductionSetupState {
  return ProductionSetupStateSchema.parse({
    status: "draft", review: null,
    draft: { schemaVersion: 1, setupId: ID, worldId: FIXTURE_WORLD_ID, revision: 3,
      title: "The crossing", kind: "film", aspect: "16:9", frameRate: 24,
      narrative: { direction: "A return becomes a departure." }, arcs: [], references: [],
      openQuestions: ["What happens next?"], episodes: [], scenes: [{ key: "arrival", title: "Arrival", synopsis: "The boat returns." }],
    },
  });
}
function fixture(setup: ProductionSetupState): ClientState {
  const state = structuredClone(FIXTURE_STATE);
  state.world!.conversations = [{
    id: ID, title: "The crossing", status: "open", updatedAt: AT, pointCount: 0, openProposalCount: 0,
    notCarried: [], entryContext: { kind: "production-setup", setupId: ID }, setupStatus: setup.status,
  }];
  state.worldChat = WorldChatWorkspaceSchema.parse({
    conversationId: ID, status: "open", messages: [], points: [], productionSetup: setup,
  });
  return state;
}
let root: Root | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null; __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE);
  dom.document.body.innerHTML = "";
});
function CreatedPages() { const location = useLocation(); return <p data-created-pages>{location.pathname}{location.search}</p>; }
async function mount(state = fixture(draft()), door = false) {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send: (json: string) => { sent.push(JSON.parse(json)); } } satisfies ArkeBridge);
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    __setStateForTest(state, { connection: "open" });
    root!.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/productions/${door ? "new" : `setup/${ID}`}`]}>
      <Routes>
        <Route path="/w/:worldId/productions/new" element={<NewProductionScreen />} />
        <Route path="/w/:worldId/productions/setup/:setupId" element={<ProductionSetupScreen />} />
        <Route path="/w/:worldId/p/:prodId/story/pages" element={<CreatedPages />} />
        <Route path="/w/:worldId/p/:prodId" element={<p>Created production workspace</p>} />
        <Route path="/w/:worldId/productions" element={<p>Saved production setups</p>} />
      </Routes>
    </MemoryRouter>);
  });
  return { container, sent, commands: () => sent.filter((message): message is Extract<ClientMessage, { kind: "production-setup" }> => message.kind === "production-setup") };
}
async function click(container: HTMLElement, label: string) {
  const button = [...container.querySelectorAll("button")].find(button => button.textContent?.trim() === label);
  assert.ok(button, `Button ${label} is present`);
  await act(async () => button.dispatchEvent(new dom.Event("click", { bubbles: true })));
}
async function answer(command: Extract<ClientMessage, { kind: "production-setup" }>, setup: ProductionSetupState) {
  await act(async () => {
    __setStateForTest(fixture(setup), { connection: "open" });
    __applyEventForTest({ type: "production-setup.result", at: AT, worldId: FIXTURE_WORLD_ID,
      setupId: command.setupId, requestId: command.requestId, state: setup });
  });
}

describe("production setup interaction (issue #976)", () => {
  it("offers a single human decision and reopens an accepted checkpoint from the rail", async () => {
    const setup = draft();
    setup.draft.source = {productionId:"the-ledger-of-nights"};
    setup.draft.adaptation = {...newScreenAdaptation(), offered:"target", targetReason:"One cut for the festival."};
    const m = await mount(fixture(setup));
    await answer(m.commands()[0]!, setup);
    const card = m.container.querySelector('[aria-label="Target proposal"]')!;
    assert.match(card.textContent!, /One cut for the festival/);
    assert.equal(card.querySelectorAll("button").length, 2);
    await click(m.container, "Accept Target");
    assert.deepEqual(m.commands().at(-1)!.action, {operation:"adaptation-step",expectedRevision:3,step:"target",decision:"accept"});
    const accepted = structuredClone(setup);
    accepted.draft.revision = 4;
    accepted.draft.adaptation!.steps = {...accepted.draft.adaptation!.steps,target:"accepted",spine:"current"};
    delete accepted.draft.adaptation!.offered;
    await answer(m.commands().at(-1)!, accepted);
    assert.equal(m.container.querySelector('[aria-label="Target proposal"]'), null);
    await click(m.container, "View Target");
    await click(m.container, "Reopen Target");
    assert.deepEqual(m.commands().at(-1)!.action, {operation:"adaptation-step",expectedRevision:4,step:"target",decision:"reopen"});
  });
  it("shows the quoted author words in the offered Invent and in the reopened accepted card", async () => {
    const setup = draft(), words = "Give the ferryman a red umbrella.";
    setup.draft.source = {productionId:"source"};
    setup.draft.adaptation = {...newScreenAdaptation(),offered:"verdicts",steps:{target:"accepted",spine:"accepted",verdicts:"current",season:"todo",episodes:"todo"},
      verdicts:[{id:"umbrella",kind:"thread",name:"The umbrella",verdict:"invent",reason:"Give the ferryman a visible sign.",chapters:[],authorQuote:{messageId:newId("msg"),quote:words}}]};
    const m = await mount(fixture(setup)); await answer(m.commands()[0]!,setup);
    assert.equal(m.container.querySelector('[aria-label="Verdicts proposal"] q')?.textContent,words);
    await click(m.container,"Accept Verdicts");
    const accepted = structuredClone(setup);
    accepted.draft.adaptation!.steps.verdicts = "accepted"; delete accepted.draft.adaptation!.offered;
    await answer(m.commands().at(-1)!,accepted); await click(m.container,"View Verdicts");
    assert.equal(m.container.querySelector('[aria-label="Adaptation steps"] q')?.textContent,words);
  });

  it("a direct production chat selects its conversation instead of leaving another page parked", async () => {
    const state = fixture(draft()), owner = new GlobalChatController();
    const production = state.world!.productions[0]!;
    owner.select(chatSurfaceForPage(state, `/w/${FIXTURE_WORLD_ID}/chat`)!);
    const container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container); root = createRoot(container);
    await act(async () => { __setStateForTest(state, { connection: "open" }); root!.render(
      <GlobalChatContext.Provider value={owner}><MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/p/${production.meta.id}/chat`]}>
        <GlobalConversationEntry world={{ worldId: FIXTURE_WORLD_ID, name: state.world!.meta.name }} props={{ worldId: FIXTURE_WORLD_ID, productionId: production.meta.id, placeholder: "Ask Arke…", emptyLine: "Start this conversation." }} />
      </MemoryRouter></GlobalChatContext.Provider>); });
    assert.equal(owner.getSnapshot().selected?.entry.kind, "production");
    assert.equal(owner.getSnapshot().selected?.props?.productionId, production.meta.id);
  });
  it("opens a production's conversation on the World Chat page without an endless update (issue 2737)", async () => {
    const container = dom.document.createElement("div") as unknown as HTMLElement, owner = new GlobalChatController();
    dom.document.body.append(container); root = createRoot(container);
    const state = fixture(draft()), production = state.world!.productions[0]!, thread = newId("cv");
    state.world!.conversations = [{ id: thread, title: "A chapter", status: "open", updatedAt: AT, pointCount: 0, openProposalCount: 0, notCarried: [],
      entryContext: { kind: "production", productionId: production.meta.id } }];
    await act(async () => { __setStateForTest(state, { connection: "open" }); root!.render(
      <GlobalChatContext.Provider value={owner}><MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/chat/${thread}`]}>
        <GlobalWorldChatEntry worldId={FIXTURE_WORLD_ID} conversationId={thread} /></MemoryRouter></GlobalChatContext.Provider>); });
    assert.equal(owner.getSnapshot().selected?.kind, "production");
    assert.equal(owner.getSnapshot().selected?.conversationId, thread);
  });
  it("the global entry retains the canonical setup route rather than treating its ID as a missing chat", async () => {
    const container = dom.document.createElement("div") as unknown as HTMLElement, owner = new GlobalChatController();
    dom.document.body.append(container); root = createRoot(container);
    function Entry() { const location = useLocation(); return <><p data-test-route>{location.pathname}</p><GlobalWorldChatEntry worldId={FIXTURE_WORLD_ID} conversationId={ID} /></>; }
    await act(async () => { __setStateForTest(fixture(draft()), { connection: "open" }); root!.render(
      <GlobalChatContext.Provider value={owner}><MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/productions/setup/${ID}`]}><Entry /></MemoryRouter></GlobalChatContext.Provider>); });
    assert.equal(container.querySelector('[data-test-route]')?.textContent, `/w/${FIXTURE_WORLD_ID}/productions/setup/${ID}`);
    assert.equal(owner.getSnapshot().selected?.kind, "setup");
  });
  it("the setup route takes the page from a conversation chosen before it (issue 1888)", async () => {
    const container = dom.document.createElement("div") as unknown as HTMLElement, owner = new GlobalChatController();
    dom.document.body.append(container); root = createRoot(container);
    __setStateForTest(fixture(draft()), { connection: "open" });
    // A world conversation left selected, as a remembered session leaves it.
    const earlier = chatSurfaceForPage(fixture(draft()), `/w/${FIXTURE_WORLD_ID}/chat`)!;
    owner.select(earlier); assert.notEqual(owner.getSnapshot().selected?.kind, "setup");
    await act(async () => { root!.render(
      <GlobalChatContext.Provider value={owner}><MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/productions/setup/${ID}`]}>
        <GlobalWorldChatEntry worldId={FIXTURE_WORLD_ID} conversationId={ID} /></MemoryRouter></GlobalChatContext.Provider>); });
    assert.equal(owner.getSnapshot().selected?.kind, "setup");
    assert.match(owner.getSnapshot().selected?.path ?? "", new RegExp(ID));
  });
  for (const status of ["created", "discarded"] as const) it(`a direct embedded setup chat follows its ${status} result`, async () => {
    const sent: ClientMessage[] = [], container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container); root = createRoot(container);
    __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send: (json: string) => { sent.push(JSON.parse(json)); } } satisfies ArkeBridge);
    function Direct() { const location = useLocation(); return <><p data-test-route>{location.pathname}</p><ProductionSetupView embedded={{ worldId: FIXTURE_WORLD_ID, setupId: ID }} /></>; }
    await act(async () => { __setStateForTest(fixture(draft()), { connection: "open" }); root!.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/chat/${ID}`]}><Direct /></MemoryRouter>); });
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "production-setup" }> => message.kind === "production-setup"); assert.ok(request);
    await answer(request, { ...draft(), status, ...(status === "created" ? { productionId: "the-crossing-2" } : {}) });
    assert.equal(container.querySelector('[data-test-route]')?.textContent, status === "created" ? `/w/${FIXTURE_WORLD_ID}/p/the-crossing-2` : `/w/${FIXTURE_WORLD_ID}/productions`);
  });
  for (const status of ["created", "discarded"] as const) it(`a retained embedded setup cannot redirect the Bible after ${status}`, async () => {
    const sent: ClientMessage[] = [], container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container); root = createRoot(container);
    __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send: (json: string) => { sent.push(JSON.parse(json)); } } satisfies ArkeBridge);
    function Retained() {
      const navigate = useNavigate(), location = useLocation();
      return <><button onClick={() => navigate(`/w/${FIXTURE_WORLD_ID}/bible`)}>Go to Bible</button><p data-test-route>{location.pathname}</p>
        <ProductionSetupView embedded={{ worldId: FIXTURE_WORLD_ID, setupId: ID }} /></>;
    }
    await act(async () => { __setStateForTest(fixture(draft()), { connection: "open" }); root!.render(<MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/productions/setup/${ID}`]}><Retained /></MemoryRouter>); });
    await click(container, "Go to Bible");
    const request = sent.find((message): message is Extract<ClientMessage, { kind: "production-setup" }> => message.kind === "production-setup"); assert.ok(request);
    await answer(request, { ...draft(), status, ...(status === "created" ? { productionId: "the-crossing-2" } : {}) });
    assert.equal(container.querySelector('[data-test-route]')?.textContent, `/w/${FIXTURE_WORLD_ID}/bible`);
  });
  it("offers the running harness catalog and can reset a removed explicit model (#1123)", async () => {
    const state = fixture(draft());
    state.app.health.harness = { status: "healthy" };
    state.app.harnessInfo = { generation: "claude", source: "path", version: "2.0.0", beta: false };
    state.app.harnessModelStatus = { status: "ready" };
    state.app.harnessModels = [{ provider: "anthropic", id: "opus[1m]", displayName: "Opus" }];
    const m = await mount(state);
    assert.ok(m.sent.some(message => message.kind === "list-harness-models"));
    // The model is a chip in the composer's row, with no row, select or scope word of its own
    // (design turn 190e). A setup is not yet a production, so the chip has no press that
    // remembers a choice: it picks for this conversation and lets go of it. Its menu is drawn on
    // the body, out of the composer's clip.
    assert.equal(m.container.querySelector("select[aria-label='Writing model'], .fy-production-setup__model"), null);
    const chip = () => m.container.querySelector<HTMLButtonElement>(".fy-cx__bar button.fy-mchip__btn")!;
    const open = async () => { if (!dom.document.body.querySelector(".fy-mchip__menu")) await act(async () => chip().click()); };
    await open();
    const items = [...dom.document.body.querySelectorAll<HTMLButtonElement>(".fy-mchip__menu [data-model]")];
    assert.ok(items.some(item => item.getAttribute("data-model") === "anthropic/opus[1m]"));
    assert.deepEqual([...dom.document.body.querySelectorAll(".fy-mchip__menu .fy-mpick__foot button")].map(item => item.textContent), ["Manage models"], "nothing to remember the choice in");
    await act(async () => items.find(item => item.getAttribute("data-model") === "anthropic/opus[1m]")!.click());
    assert.ok(chip().className.includes("fy-mchip__btn--set"), "the choice is this conversation's");
    await act(async () => __setStateForTest({
      ...state, app: { ...state.app, harnessModels: [], harnessModelStatus: { status: "error", reason: "Discovery failed." } },
    }));
    assert.equal(chip().disabled, false);
    await open();
    assert.match(dom.document.body.querySelector(".fy-mchip__menu")!.textContent!, /anthropic\/opus\[1m\]\s*unavailable/);
    assert.match(m.container.textContent!, /Discovery failed/, "the catalogue's trouble is said while there is trouble");
    const reset = [...dom.document.body.querySelectorAll<HTMLElement>(".fy-mchip__menu [role=option]:not([data-model])")].find(item => /Use the default/.test(item.textContent!))!;
    await act(async () => reset.click());
    assert.equal(chip().className.includes("fy-mchip__btn--set"), false);
    await open();
    assert.doesNotMatch(dom.document.body.querySelector(".fy-mchip__menu")!.textContent!, /unavailable/);
  });

  it("says nothing of the model catalogue while it is simply fine", async () => {
    const state = fixture(draft());
    state.app.health.harness = { status: "healthy" };
    state.app.harnessInfo = { generation: "claude", source: "path", version: "2.0.0", beta: false };
    state.app.harnessModelStatus = { status: "ready" };
    state.app.harnessModels = [{ provider: "anthropic", id: "opus[1m]", displayName: "Opus" }];
    const m = await mount(state);
    assert.doesNotMatch(m.container.textContent!, /models? from /);
  });

  it("offers Stop for a live turn and Retry and Review after interruption (#1030)", async () => {
    const m = await mount();
    await answer(m.commands()[0]!, draft());
    const live = fixture(draft());
    live.worldChat!.runStatus = "running";
    live.worldChat!.runStartedAt = AT;
    await act(async () => __setStateForTest(live, { connection: "open" }));
    assert.ok([...m.container.querySelectorAll("button")].find(button => button.textContent === "Review production")!.disabled);
    await click(m.container, "Stop esc");
    assert.deepEqual(m.commands().at(-1)!.action, { operation: "cancel" });
    await answer(m.commands().at(-1)!, draft());

    const recovered = fixture(draft());
    const turnId = "turn_01J8F3K2QW9VZX4N7M0RTYB6HC";
    recovered.worldChat!.lastFailure = { turnId, status: "interrupted" };
    await act(async () => __setStateForTest(recovered, { connection: "open" }));
    assert.match(m.container.textContent!, /turn was interrupted/);
    assert.ok(![...m.container.querySelectorAll("button")].find(button => button.textContent === "Review production")!.disabled);
    await click(m.container, "Try that again");
    assert.deepEqual(m.commands().at(-1)!.action, { operation: "retry", turnId });
  });

  it("shows every inherited scene field in the outline the author reviews", async () => {
    const setup = draft();
    setup.draft.scenes[0]!.inherits = { location: "the-crossing", timeOfDay: "Before sunrise", tone: "Quiet unease" };
    const m = await mount(fixture(setup));
    await answer(m.commands()[0]!, setup);
    assert.match(m.container.textContent!, /Location: the-crossing/);
    assert.match(m.container.textContent!, /Time: Before sunrise/);
    assert.match(m.container.textContent!, /Tone: Quiet unease/);
  });

  it("shows a scene's place in the song beside its title, and nothing where it has none (issue 3100)", async () => {
    const setup = draft();
    setup.draft.kind = "music-video";
    setup.draft.scenes = [
      { key: "verse-1", title: "Verse 1: the phone", songWindow: { startSec: 16, endSec: 44 } },
      { key: "bridge", title: "Bridge" },
      // Off the second, and under a second: the times the draft holds, not their nearest seconds.
      { key: "chorus", title: "Chorus", songWindow: { startSec: 44.25, endSec: 72.5 } },
      { key: "sting", title: "Sting", songWindow: { startSec: 72.5, endSec: 72.9 } },
    ];
    const m = await mount(fixture(setup));
    await answer(m.commands()[0]!, setup);
    assert.deepEqual([...m.container.querySelectorAll("#setup-outline ol li")].map(row => row.textContent),
      ["Verse 1: the phone · 0:16–0:44", "Bridge", "Chorus · 0:44.25–1:12.5", "Sting · 1:12.5–1:12.9"]);
  });

  it("the film door opens a private conversation without sending create-production", async () => {
    const m = await mount(FIXTURE_STATE, true);
    const film = [...m.container.querySelectorAll("button")].find(button => button.textContent?.includes("Make a film"));
    assert.ok(film);
    // A feature is made here too, so the card does not say short (issue 3216).
    assert.match(film.textContent!, /Film, music video or micro-drama/);
    await act(async () => film.dispatchEvent(new dom.Event("click", { bubbles: true })));
    assert.equal(m.commands().at(-1)?.action.operation, "start");
    assert.equal(m.sent.some(message => message.kind === "create-production"), false);
    assert.match(m.container.textContent!, /Production so far/);
  });

  it("opens a created comic on the selected pilot's real chapter id", async () => {
    const created = draft();
    created.status = "created"; created.productionId = "drawn"; created.draft.kind = "graphic-novel";
    created.draft.graphicNovel = { reading: "ltr", aspect: "2:3", pilot: true, pilotFrom: 2,
      chapters: [{ from: 1, title: "Prologue", pages: 2 }, { from: 2, title: "The thief", pages: 8 }] };
    created.review = { id: REVIEW_ID, sourceDigest: `sha256:${"a".repeat(64)}`, plan: {
      production: { id: "drawn", title: "Drawn", format: "story", kind: "graphic-novel", status: "in-progress", created: AT, updated: AT, failureModes: [] },
      initialSeason: null, series: { operation: "none" },
      initialContent: { worldId: FIXTURE_WORLD_ID, setupId: ID, revision: 3, narrative: null, scenes: [], episodes: [],
        graphicNovel: { reading: "ltr", aspect: "2:3", chapters: [{ stem: "prologue", title: "Prologue" }, { stem: "the-thief", title: "The thief" }] } },
    } };
    const m = await mount(fixture(created));
    assert.equal(m.container.querySelector("[data-created-pages]")?.textContent, `/w/${FIXTURE_WORLD_ID}/p/drawn/story/pages?chapter=the-thief`);
  });

  it("reviews the shown revision, then creates exactly the frozen review and navigates by returned id", async () => {
    const m = await mount();
    await answer(m.commands()[0]!, draft());
    await click(m.container, "Review production");
    const review = m.commands().at(-1)!;
    assert.deepEqual(review.action, { operation: "review", expectedRevision: 3 });
    const reviewed: ProductionSetupState = {
      ...draft(), status: "reviewed", review: {
        id: REVIEW_ID, sourceDigest: `sha256:${"a".repeat(64)}`,
        plan: {
          production: { id: "the-crossing-2", title: "The crossing", format: "video", status: "in-progress",
            created: AT, updated: AT, aspect: "16:9", frameRate: 24, failureModes: [] },
          initialSeason: null, series: { operation: "none" },
          initialContent: { worldId: FIXTURE_WORLD_ID, setupId: ID, revision: 3, narrative: { version: 1, direction: "A return becomes a departure." }, scenes: [], episodes: [] },
        },
      },
    };
    await answer(review, reviewed);
    assert.match(m.container.textContent!, /Ready to create/);
    await click(m.container, "Create production");
    const create = m.commands().at(-1)!;
    assert.deepEqual(create.action, { operation: "create", expectedRevision: 3, reviewId: REVIEW_ID });
    await answer(create, { ...reviewed, status: "created", productionId: "the-crossing-2" });
    assert.match(m.container.textContent!, /Created production workspace/);
  });

  // Retitling a reviewed film dropped the review, and Create went back to Review with nothing said (issue 3217).
  it("says a draft changed since its review and reviews it again from where Create was", async () => {
    const reviewedAt = (setup: ProductionSetupState): ProductionSetupState => ({ ...setup, status: "reviewed", review: {
      id: REVIEW_ID, sourceDigest: `sha256:${"a".repeat(64)}`,
      plan: {
        production: { id: "the-crossing-2", title: setup.draft.title, format: "video", kind: "film", status: "in-progress",
          created: AT, updated: AT, aspect: "16:9", frameRate: 24, failureModes: [] },
        initialSeason: null, series: { operation: "none" },
        initialContent: { worldId: FIXTURE_WORLD_ID, setupId: ID, revision: setup.draft.revision, narrative: null, scenes: [], episodes: [] },
      },
    } });
    const buttons = (m: { container: HTMLElement }) => [...m.container.querySelectorAll("button")].map(button => button.textContent);
    const m = await mount();
    await answer(m.commands()[0]!, draft());
    assert.equal(m.container.querySelector('[aria-label="Review production"]'), null, "nothing to say before a review");
    await click(m.container, "Review production");
    await answer(m.commands().at(-1)!, reviewedAt(draft()));
    assert.match(m.container.querySelector('[aria-label="Review production"]')!.textContent!, /Ready to create · The crossing/);
    assert.ok(buttons(m).includes("Create production"));

    const title = [...m.container.querySelectorAll("label")].find(label => label.textContent?.startsWith("Working title"))!.querySelector("input")!;
    title.value = "The far crossing";
    await act(async () => title.dispatchEvent(new dom.Event("focusout", { bubbles: true })));
    const retitle = m.commands().at(-1)!;
    assert.deepEqual(retitle.action, { operation: "update", update: { expectedRevision: 3, fields: { title: "The far crossing" } } });
    const changed = draft();
    changed.draft.title = "The far crossing"; changed.draft.revision = 4;
    await answer(retitle, changed);
    assert.equal(m.container.querySelector('[aria-label="Review production"]')!.textContent, "Changed since review");
    assert.ok(!buttons(m).includes("Create production"));
    const again = [...m.container.querySelectorAll("button")].find(button => button.textContent === "Review production")!;
    assert.equal(again.disabled, false);
    await click(m.container, "Review production");
    assert.deepEqual(m.commands().at(-1)!.action, { operation: "review", expectedRevision: 4 }, "one press reviews the changed draft");
    await answer(m.commands().at(-1)!, reviewedAt(changed));
    assert.match(m.container.querySelector('[aria-label="Review production"]')!.textContent!, /Ready to create · The far crossing/);
    assert.doesNotMatch(m.container.textContent!, /Changed since review/);
    assert.ok(buttons(m).includes("Create production"));
  });

  it("attaches a file to setup and sends it with the line (issue 3089)", async () => {
    const SONG = "wca_01J8F3K2QW9VZX4N7M0RTYB6HE";
    const withSong = (setup: ProductionSetupState) => {
      const state = fixture(setup);
      state.worldChat = { ...state.worldChat!, attachments: [{ id: SONG as never, fileName: "Why You Do Me Like That.mp3", kind: "audio", readability: "not-readable", promoted: false }] };
      return state;
    };
    const m = await mount(withSong(draft()));
    await act(async () => {
      __setStateForTest(withSong(draft()), { connection: "open" });
      __applyEventForTest({ type: "production-setup.result", at: AT, worldId: FIXTURE_WORLD_ID, setupId: ID, requestId: m.commands()[0]!.requestId, state: draft() });
    });
    assert.ok(m.container.querySelector("button.fy-cx__attach"), "the composer offers attach");
    assert.match(m.container.textContent!, /Why You Do Me Like That\.mp3/, "the song is on a chip");
    const composer = m.container.querySelector<HTMLElement>(".fy-cx__editor")!;
    composer.textContent = "A music video for this song.";
    await act(async () => { composer.dispatchEvent(new dom.Event("input", { bubbles: true })); });
    const sendButton = [...m.container.querySelectorAll("button")].find(button => /send/i.test(button.getAttribute("aria-label") ?? button.textContent ?? ""))!;
    await act(async () => sendButton.click());
    const sent = m.commands().at(-1)!;
    assert.deepEqual(sent.action, { operation: "send", text: "A music video for this song.", attachmentIds: [SONG] });
  });

  it("names the format as Format does and leaves out what is zero (issue 3091)", async () => {
    const video = (): ProductionSetupState => {
      const setup = draft();
      return { ...setup, draft: { ...setup.draft, kind: "music-video", aspect: "9:16", openQuestions: [] } };
    };
    const m = await mount(fixture(video()));
    await answer(m.commands()[0]!, video());
    await click(m.container, "Review production");
    const reviewed: ProductionSetupState = {
      ...video(), status: "reviewed", review: {
        id: REVIEW_ID, sourceDigest: `sha256:${"a".repeat(64)}`,
        plan: {
          production: { id: "the-crossing", title: "The crossing", format: "video", kind: "music-video", status: "in-progress",
            created: AT, updated: AT, aspect: "9:16", frameRate: 24, failureModes: [] },
          initialSeason: null, series: { operation: "none" },
          initialContent: { worldId: FIXTURE_WORLD_ID, setupId: ID, revision: 3, narrative: null, scenes: [], episodes: [] },
        },
      },
    };
    await answer(m.commands().at(-1)!, reviewed);
    const card = m.container.querySelector('[aria-label="Review production"]')!.textContent!;
    assert.match(card, /Music video · 9:16 · 24 fps/);
    assert.doesNotMatch(card, /music-video|\b0 (episode|scene|script|open)/);
    assert.doesNotMatch(card, /open question/);
  });

  // A 55-minute feature had to be made under "Film · short", and nothing about the kind is short (issue 3216).
  it("names a film Film in Format and in its review", async () => {
    const m = await mount();
    await answer(m.commands()[0]!, draft());
    const format = [...m.container.querySelectorAll("label")].find(label => label.textContent?.startsWith("Format"))!.querySelector("select")!;
    assert.deepEqual([...format.querySelectorAll("option")].map(option => option.textContent),
      ["Micro drama", "Film", "Music video", "Story · audio drama", "Story · graphic novel", "Other"]);
    await click(m.container, "Review production");
    await answer(m.commands().at(-1)!, { ...draft(), status: "reviewed", review: {
      id: REVIEW_ID, sourceDigest: `sha256:${"a".repeat(64)}`,
      plan: {
        production: { id: "the-crossing-2", title: "The crossing", format: "video", kind: "film", status: "in-progress",
          created: AT, updated: AT, aspect: "16:9", frameRate: 24, failureModes: [] },
        initialSeason: null, series: { operation: "none" },
        initialContent: { worldId: FIXTURE_WORLD_ID, setupId: ID, revision: 3, narrative: null, scenes: [], episodes: [] },
      },
    } });
    const card = m.container.querySelector('[aria-label="Review production"]')!.textContent!;
    assert.match(card, /Film · 16:9 · 24 fps/);
    assert.doesNotMatch(card, /short/);
  });

  it("switches narrow-panel tabs without losing the composer or outline", async () => {
    const m = await mount();
    await answer(m.commands()[0]!, draft());
    const composer = m.container.querySelector('[role="textbox"]')!;
    assert.ok(composer);
    await click(m.container, "Production so far");
    assert.equal(m.container.querySelector('[data-active]')!.getAttribute("data-active"), "outline");
    assert.match(m.container.textContent!, /The boat returns/);
    await click(m.container, "Conversation");
    assert.equal(m.container.querySelector('[role="textbox"]'), composer);
  });

  it("a stale-review refusal leaves the outline and draft open for revision", async () => {
    const m = await mount();
    await answer(m.commands()[0]!, draft());
    await click(m.container, "Review production");
    const request = m.commands().at(-1)!;
    await act(async () => __applyEventForTest({ type: "production-setup.result", at: AT,
      worldId: FIXTURE_WORLD_ID, setupId: ID, requestId: request.requestId, detail: "The world changed after review." }));
    assert.match(m.container.textContent!, /world changed/);
    assert.match(m.container.textContent!, /The boat returns/);
    assert.ok([...m.container.querySelectorAll("button")].some(button => button.textContent === "Review production" && !button.disabled));
  });

  // Adapt from (design turn 205, SPEC-052 R-1): the world's stories with chapters, under the format,
  // for a film or a micro drama; choosing one or Nothing is the same draft update Arke could make.
  it("offers the world's stories under Adapt from and sends the choice as the draft's source", async () => {
    const withStory = (setup: ProductionSetupState) => {
      const state = fixture(setup);
      const video = state.world!.productions[0]!;
      const chapter = (id: string, order: number, words: number) => ({ id, file: id, order, title: id, status: "draft", version: 1, words });
      state.world!.productions.push({ ...structuredClone(video), meta: { ...video.meta, id: "na-love", title: "Na love or Juju", format: "story", medium: "story", kind: "book" },
        chapters: [chapter("gold-on-gold", 1, 4_100), chapter("suya-at-midnight", 2, 3_600)], scenes: [] });
      return state;
    };
    const m = await mount(withStory(draft()));
    await answer(m.commands()[0]!, draft());
    await act(async () => { __setStateForTest(withStory(draft()), { connection: "open" }); });
    const select = () => [...m.container.querySelectorAll("label")].find(label => label.textContent?.startsWith("Adapt from"))?.querySelector("select");
    assert.ok(select(), "Adapt from stands under the format for a film");
    assert.deepEqual([...select()!.querySelectorAll("option")].map(option => option.textContent),
      ["Nothing — start from an idea", "Na love or Juju · book · 2 chapters · 7,700 words"]);
    Object.defineProperty(select()!, "value", { value: "na-love", configurable: true });
    await act(async () => select()!.dispatchEvent(new dom.Event("change", { bubbles: true })));
    const chosen = m.commands().at(-1)!;
    assert.deepEqual(chosen.action, { operation: "update", update: { expectedRevision: 3, fields: { source: { productionId: "na-love" } } } });
    const sourced = draft();
    sourced.draft.source = { productionId: "na-love" };
    await answer(chosen, sourced);
    await act(async () => { __setStateForTest(withStory(sourced), { connection: "open" }); });
    Object.defineProperty(select()!, "value", { value: "", configurable: true });
    await act(async () => select()!.dispatchEvent(new dom.Event("change", { bubbles: true })));
    assert.deepEqual(m.commands().at(-1)!.action, { operation: "update", update: { expectedRevision: 3, fields: { source: null } } });
    const music = draft();
    music.draft.kind = "music-video";
    await act(async () => { __setStateForTest(withStory(music), { connection: "open" }); });
    assert.equal(select(), undefined, "a music video adapts nothing");
  });

  // The Target (design turn 205, SPEC-052 R-6..R-9): where it will be watched first, then the
  // numbers a preset filled, each with what it comes to; a preset sends its target and its defaults.
  it("shows a micro drama's Target with what each row comes to, and a preset sends its numbers", async () => {
    const micro = draft();
    const global = presetTarget("global-app");
    micro.draft.kind = "microdrama";
    micro.draft.target = global.target;
    micro.draft.defaults = { ...global.defaults, hookWindowSec: 3 };
    const m = await mount(fixture(micro));
    await answer(m.commands()[0]!, micro);
    const card = m.container.querySelector('[aria-label="Target"]');
    assert.ok(card, "the Target stands in the rail for a micro drama");
    const text = card!.textContent ?? "";
    for (const end of ["2 seasons", "120 min", "then paid", "one drop"]) assert.ok(text.includes(end), end);
    const audience = card!.querySelector("#target-audience") as HTMLSelectElement;
    assert.ok([...audience.querySelectorAll("option")].some(option => option.textContent === "Nigeria · free vertical · 40–60 × 60–90 s · free"));
    Object.defineProperty(audience, "value", { value: "nigeria-free-vertical", configurable: true });
    await act(async () => audience.dispatchEvent(new dom.Event("change", { bubbles: true })));
    const nigeria = presetTarget("nigeria-free-vertical");
    assert.deepEqual(m.commands().at(-1)!.action, { operation: "update", update: { expectedRevision: 3, fields: {
      target: nigeria.target, defaults: { ...micro.draft.defaults, ...nigeria.defaults },
    } } });
    const film = draft();
    await act(async () => { __setStateForTest(fixture(film), { connection: "open" }); });
    assert.equal(m.container.querySelector('[aria-label="Target"]'), null, "a film has no Target here");
  });
});

it("lets a micro drama set seven free episodes and narrow its duration range", async () => {
  const micro = draft(), global = presetTarget("global-app");
  Object.assign(micro.draft, { kind: "microdrama", target: global.target, defaults: global.defaults });
  const m = await mount(fixture(micro));
  await answer(m.commands()[0]!, micro);
  const free = m.container.querySelector<HTMLInputElement>("#target-free")!;
  free.value = "7";
  await act(async () => free.dispatchEvent(new dom.Event("focusout", { bubbles: true })));
  const command = m.commands().at(-1)!;
  assert.deepEqual(command.action, { operation: "update", update: { expectedRevision: 3, fields: { target: { ...global.target, free: 7 } } } });
  micro.draft.target = { ...global.target, free: 7 }; micro.draft.revision++;
  await answer(command, micro);
  const maximum = m.container.querySelector<HTMLInputElement>('[aria-label="Maximum seconds"]')!;
  Object.defineProperty(maximum, "valueAsNumber", { value: 80 });
  await act(async () => maximum.dispatchEvent(new dom.Event("focusout", { bubbles: true })));
  assert.deepEqual(m.commands().at(-1)!.action, { operation: "update", update: { expectedRevision: 4, fields: {
    target: { ...micro.draft.target, episodeSeconds: 80 }, defaults: { ...global.defaults, episodeSecondsMax: 80 },
  } } });
});

it("offers both Nollywood release shapes on an existing film setup with a source", async () => {
  const film = draft(); film.draft.source = { productionId: "the-book" };
  const m = await mount(fixture(film)); await answer(m.commands()[0]!, film);
  const audience = m.container.querySelector<HTMLSelectElement>("#target-audience")!;
  assert.ok(audience.textContent?.includes("one 90–120 min cut"));
  assert.ok(audience.textContent?.includes("3–8 parts of 15–40 min"));
  Object.defineProperty(audience, "value", { value: "parts", configurable: true });
  await act(async () => audience.dispatchEvent(new dom.Event("change", { bubbles: true })));
  const cmd = m.commands().at(-1)!;
  assert.deepEqual(cmd.action, { operation: "update", update: { expectedRevision: 3, fields: { filmTarget: nollywoodTarget("parts") } } });
  film.draft.filmTarget = nollywoodTarget("parts"); film.draft.revision++; await answer(cmd, film);
  assert.equal(m.container.querySelector<HTMLInputElement>("#target-parts")?.getAttribute("max"), "500");
  assert.ok(m.container.querySelector('[aria-label="Maximum minutes"]'));
  assert.equal(m.container.querySelector("#target-episodes"), null);
});
