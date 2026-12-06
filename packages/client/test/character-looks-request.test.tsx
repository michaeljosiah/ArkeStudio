import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import type { ClientMessage, ClientState, ManifestModel, Take } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * What Explore actually asks for. A mutation sample found the request's shape untested: with the
 * tier's spread inverted, a chosen size was dropped from the frame and every test stayed green.
 * The explorer is opened, a size chosen on the dispatch bar, and the frame read off the wire.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
Object.assign(dom.HTMLElement.prototype, { showModal() { (this as unknown as { open: boolean }).open = true; }, close() { (this as unknown as { open: boolean }).open = false; } });
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0),
});

const open: Root[] = [];
afterEach(async () => {
  for (const root of open.splice(0)) await act(async () => root.unmount());
  dom.document.body.replaceChildren();
  __setBridgeForTest(null);
  __setStateForTest(FIXTURE_STATE);
});

// The fixture's manifest has no image model; an identity-carrying one with two sizes is added and
// routed as the default, so the explorer opens on it.
const GPT: ManifestModel = {
  id: "gpt-image-2",
  provider: "openai",
  capability: "image",
  displayName: "GPT Image 2",
  accepts: { referenceImages: 16, referenceRoles: false, startFrame: false, endFrame: false },
  limits: { tiers: { "1K": "1024x1024", "2K": "2048x2048" } },
  pricing: { kind: "perImage", microUsdPerImage: 40_000 },
};
const READY: ClientState = {
  ...FIXTURE_STATE,
  app: {
    ...FIXTURE_STATE.app,
    manifest: { ...FIXTURE_STATE.app.manifest!, models: [...FIXTURE_STATE.app.manifest!.models, GPT] },
    routing: { ...FIXTURE_STATE.app.routing, defaults: { ...FIXTURE_STATE.app.routing.defaults, image: GPT.id } },
    providers: [...FIXTURE_STATE.app.providers.filter((p) => p.id !== "openai"), { id: "openai", configured: true, validation: "valid", probes: [{ capability: "image", available: true }], fault: null }],
  },
};

it("names a selected look where it is used, with the rename command, and Escape keeps the name (issue 3178)", async () => {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge);
  const state = structuredClone(READY) as ClientState;
  state.world!.referenceKits.find((kit) => kit.sheetId === "maren-kest")!.looks = [
    { id: "look-agbada", file: "looks/agbada.png", kind: "costume", prompt: "Full-length, head to toe: a dark blue agbada with gold thread", acceptedAt: "2026-08-01T10:00:00Z" },
  ];
  __setStateForTest(state);
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  open.push(root);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/cast/maren-kest/looks`]}>
      <App />
    </MemoryRouter>,
  ));
  const tile = [...container.querySelectorAll<HTMLButtonElement>(".fy-looks-results__grid button")].find((b) => b.textContent?.includes("dark blue agbada"))!;
  await act(async () => tile.click());
  const field = container.querySelector<HTMLInputElement>(".fy-looks-name input")!;
  assert.ok(field, "a selected look can be named beside Use in");
  assert.equal(field.value, "", "an unnamed look has no name yet");
  assert.match(field.getAttribute("placeholder") ?? "", /^Full-length, head to toe/);
  const props = () => (field as unknown as Record<string, { onChange: (e: { target: { value: string } }) => void; onKeyDown: (e: { key: string; preventDefault: () => void }) => void; onBlur: () => void }>)[Object.keys(field).find((k) => k.startsWith("__reactProps$"))!]!;
  await act(async () => props().onChange({ target: { value: "Blue agbada" } }));
  await act(async () => props().onKeyDown({ key: "Escape", preventDefault() {} }));
  await act(async () => props().onBlur());
  assert.equal(sent.some((message) => message.kind === "rename-character-look"), false, "Escape put the name back; nothing to save");
  await act(async () => props().onChange({ target: { value: "  Blue agbada " } }));
  await act(async () => props().onKeyDown({ key: "Enter", preventDefault() {} }));
  const rename = sent.find((message): message is Extract<ClientMessage, { kind: "rename-character-look" }> => message.kind === "rename-character-look");
  assert.deepEqual({ ...rename, requestId: "r" }, { kind: "rename-character-look", worldId: FIXTURE_WORLD_ID, sheetId: "maren-kest", lookId: "look-agbada", name: "Blue agbada", expectedName: null, requestId: "r" });
});

it("Explore sends the size that was chosen, with the model and the words", async () => {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge);
  __setStateForTest(READY);
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  open.push(root);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/cast/maren-kest/looks`]}>
      <App />
    </MemoryRouter>,
  ));
  const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text);
  await act(async () => button("Explore")!.click());
  const dialog = container.querySelector<HTMLElement>("dialog.fy-gendialog")!;
  assert.ok(dialog, "the explorer opens");
  const prompt = dialog.querySelector<HTMLTextAreaElement>("textarea")!;
  const props = (prompt as unknown as Record<string, { onChange: (event: { target: { value: string } }) => void }>)[Object.keys(prompt).find((k) => k.startsWith("__reactProps$"))!]!;
  await act(async () => props.onChange({ target: { value: "a heavier coat, salt-stained" } }));
  const size = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "2K")!;
  assert.ok(size, "the model's sizes are offered");
  await act(async () => size.click());
  assert.equal(size.getAttribute("aria-pressed"), "true");
  const submit = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Explore")!;
  assert.equal(submit.disabled, false, "a main photo and an identity-carrying model: nothing refuses it");
  await act(async () => submit.click());
  const frame = sent.find((message): message is Extract<ClientMessage, { kind: "generate-character-looks" }> => message.kind === "generate-character-looks");
  assert.ok(frame, "one request");
  assert.equal(frame.tier, "2K", "the size that was chosen rides the request");
  assert.equal(frame.modelId, GPT.id);
  assert.equal(frame.prompt, "a heavier coat, salt-stained");
  assert.equal(frame.sheetId, "maren-kest");
});

// ---- the body reference and Compare (issues 3473, 3474) ---------------------------------------

const LOOKS = [
  { id: "look-agbada", file: "looks/agbada.png", kind: "costume" as const, name: "Blue agbada", prompt: "A dark blue agbada", acceptedAt: "2026-08-01T10:00:00Z" },
  { id: "look-dress", file: "looks/dress.png", kind: "costume" as const, name: "Green dress", prompt: "A green dress", acceptedAt: "2026-08-01T09:00:00Z" },
];
const CANDIDATE: Take = {
  id: "tk_01J8F000000000000000000042", coversShots: [], kind: "look", reference: { sheetId: "maren-kest" }, provider: "openai", model: GPT.id,
  provenance: { canonRevision: 42, sheets: { "maren-kest": 4 } }, prompt: "A red wrapper", references: ["references/maren-kest/head-front.png"],
  params: { lookPrompt: "A red wrapper", lookKind: "costume" }, cost: { estimatedMicroUsd: 40000, actualMicroUsd: null },
  dispatchedAt: "2026-08-01T11:00:00Z", completedAt: "2026-08-01T11:01:00Z", media: "look.png",
};

/** The More looks page on a state, with what it sent and the two things every test here does. */
async function looksPage(state: ClientState) {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge);
  __setStateForTest(state);
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  open.push(root);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/cast/maren-kest/looks`]}>
      <App />
    </MemoryRouter>,
  ));
  const tile = (text: string) => [...container.querySelectorAll<HTMLButtonElement>(".fy-looks-results__grid button")].find((b) => b.textContent?.includes(text))!;
  const select = (text: string) => act(async () => tile(text).click());
  const compared = () => [...container.querySelectorAll(".fy-lookcompare figure")].map((figure) => [figure.querySelector("figcaption")?.textContent, figure.querySelector("img")?.getAttribute("src")?.replace(/^.*\/references\//, "")]);
  return { sent, container, tile, select, compared };
}

function withKit(change: (kit: NonNullable<ClientState["world"]>["referenceKits"][number]) => void, base: ClientState = READY): ClientState {
  const state = structuredClone(base) as ClientState;
  change(state.world!.referenceKits.find((kit) => kit.sheetId === "maren-kest")!);
  return state;
}

it("names one look the body reference from More looks, shows it on the tile, and clears it (issue 3473)", async () => {
  const page = await looksPage(withKit((kit) => { kit.looks = LOOKS; }));
  await page.select("Blue agbada");
  const box = () => page.container.querySelector<HTMLInputElement>(".fy-looks-body input")!;
  const tick = (checked: boolean) => act(async () => (box() as unknown as Record<string, { onChange: (e: { target: { checked: boolean } }) => void }>)[Object.keys(box()).find((k) => k.startsWith("__reactProps$"))!]!.onChange({ target: { checked } }));
  assert.equal(page.container.querySelector(".fy-looks-body")?.textContent, "Body reference");
  assert.equal(box().checked, false, "a kit from before the field names none");
  assert.equal(page.container.querySelector(".fy-looks-results__inuse"), null);
  await tick(true);
  assert.deepEqual(page.sent.at(-1), { kind: "set-character-body-reference", worldId: FIXTURE_WORLD_ID, sheetId: "maren-kest", lookId: "look-agbada" });

  // The kit answers, and the page reads the state off it: this look is the one, on its tile too.
  await act(async () => __setStateForTest(withKit((kit) => { kit.looks = LOOKS; kit.bodyReference = "look-agbada"; })));
  assert.equal(box().checked, true);
  assert.equal(page.tile("Blue agbada").querySelector(".fy-looks-results__inuse")?.textContent, "Body reference");
  assert.equal(page.tile("Green dress").querySelector(".fy-looks-results__inuse"), null);
  // Another look is not it, and ticking that one asks for the move rather than a second.
  await page.select("Green dress");
  assert.equal(box().checked, false);
  await tick(true);
  assert.deepEqual(page.sent.at(-1), { kind: "set-character-body-reference", worldId: FIXTURE_WORLD_ID, sheetId: "maren-kest", lookId: "look-dress" });
  await page.select("Blue agbada");
  await tick(false);
  assert.deepEqual(page.sent.at(-1), { kind: "set-character-body-reference", worldId: FIXTURE_WORLD_ID, sheetId: "maren-kest", lookId: null });
});

it("shows what a new look is drawn from before Explore, and says when the body reference stays behind (issue 3473)", async () => {
  const rides = async (state: ClientState) => {
    const page = await looksPage(state);
    await act(async () => [...page.container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "Explore more looks")!.click());
    const dialog = page.container.querySelector<HTMLElement>("dialog.fy-gendialog")!;
    return {
      drawn: [...dialog.querySelectorAll(".fy-lookrides figure")].map((figure) => [figure.querySelector("figcaption")?.textContent, figure.querySelector("img")?.getAttribute("src")?.replace(/^.*\/references\//, ""), figure.hasAttribute("data-left-behind")]),
      said: [...dialog.querySelectorAll(".fy-gendialog__dropped")].map((line) => line.textContent),
      text: dialog.textContent ?? "",
    };
  };
  const named = (kit: Parameters<Parameters<typeof withKit>[0]>[0]) => { kit.looks = LOOKS; kit.bodyReference = "look-agbada"; };

  const before = await rides(withKit((kit) => { kit.looks = LOOKS; }));
  assert.deepEqual(before.drawn, [["Main photo", "maren-kest/head-front.png", false]], "a kit with no body reference is drawn from what it was");
  assert.deepEqual(before.said, []);

  const both = await rides(withKit(named));
  assert.deepEqual(both.drawn, [["Main photo", "maren-kest/head-front.png", false], ["Body reference", "maren-kest/looks/agbada.png", false]], "in the order they are sent");
  assert.deepEqual(both.said, []);
  assert.match(both.text, /Drawn from/);
  assert.match(both.text, /Add a reference image/, "the optional slot stays as it is");

  // A model with room for one picture: the face keeps it, and the dialog says what is left behind.
  const one = structuredClone(READY) as ClientState;
  one.app.manifest!.models = one.app.manifest!.models.map((model) => (model.id === GPT.id ? { ...model, displayName: "One Picture", accepts: { ...model.accepts, referenceImages: 1 } } : model));
  const single = await rides(withKit(named, one));
  assert.deepEqual(single.drawn, [["Main photo", "maren-kest/head-front.png", false], ["Body reference", "maren-kest/looks/agbada.png", true]]);
  assert.deepEqual(single.said, ["One Picture carries 1 image. The body reference is not sent."]);
});

it("sets a selected candidate or look beside the main photo, and the body reference third (issue 3474)", async () => {
  const pending = (kit: Parameters<Parameters<typeof withKit>[0]>[0]) => { kit.looks = LOOKS; };
  const state = (change: Parameters<typeof withKit>[0]) => { const next = withKit(change); next.world!.referenceTakes = [CANDIDATE]; next.world!.referenceReviews = []; return next; };
  const candidate = `maren-kest/takes/${CANDIDATE.id}/look.png`;

  const without = await looksPage(state(pending));
  assert.equal(without.container.querySelector(".fy-lookcompare"), null, "nothing chosen, nothing to compare");
  await without.select("A red wrapper");
  assert.deepEqual(without.compared(), [["Main photo", "maren-kest/head-front.png"], ["Candidate", candidate]]);
  assert.equal(without.container.querySelector(".fy-lookcompare")?.getAttribute("aria-label"), "Compare");
  assert.ok(without.container.querySelector(".fy-looks-footer__actions .fy-lookcompare"), "with the controls that decide, which is the sheet on a phone");
  assert.ok([...without.container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Accept look"));
  await without.select("Green dress");
  assert.deepEqual(without.compared(), [["Main photo", "maren-kest/head-front.png"], ["Look", "maren-kest/looks/dress.png"]]);

  const withBody = await looksPage(state((kit) => { pending(kit); kit.bodyReference = "look-agbada"; }));
  await withBody.select("A red wrapper");
  assert.deepEqual(withBody.compared(), [["Main photo", "maren-kest/head-front.png"], ["Candidate", candidate], ["Body reference", "maren-kest/looks/agbada.png"]]);
  await withBody.select("Blue agbada");
  assert.deepEqual(withBody.compared(), [["Main photo", "maren-kest/head-front.png"], ["Look", "maren-kest/looks/agbada.png"]], "the body reference is not set beside itself");

  // A pointer whose look is gone reads as none, as a kit from before the field does.
  const gone = await looksPage(state((kit) => { pending(kit); kit.bodyReference = "look-deleted"; }));
  await gone.select("A red wrapper");
  assert.equal(gone.compared().length, 2);

  // No main photo yet: the row is absent, not an empty frame, and the candidate can still be accepted.
  const bare = await looksPage(state((kit) => { pending(kit); delete kit.mainPhoto; delete kit.anchor; }));
  await bare.select("A red wrapper");
  assert.equal(bare.container.querySelector(".fy-lookcompare"), null);
  assert.ok([...bare.container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Accept look"));
});
