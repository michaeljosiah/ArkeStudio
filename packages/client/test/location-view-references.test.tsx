import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { parseHTML } from "linkedom";
import { ClientMessageSchema, type ClientMessage, type ClientState, type LocationView, type ManifestModel, type ReferenceKit } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * What a new view of a place is drawn from, on the Add a view dialog (issue 3456). The dialog
 * said "anchored to the establishing view" and offered one optional picture with no words for
 * what it was there for. The dialog is opened, a second place's picture chosen, and the frame
 * read off the wire: nothing named sends the request it always sent.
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

// The fixture's manifest has no image model; one is added and routed as the default, with the
// room for reference pictures each test asks for.
const image = (referenceImages: number): ManifestModel => ({
  id: "gpt-image-2", provider: "openai", capability: "image", displayName: referenceImages === 1 ? "One Picture" : "GPT Image 2",
  accepts: { referenceImages, referenceRoles: false, startFrame: false, endFrame: false },
  limits: {}, pricing: { kind: "perImage", microUsdPerImage: 40_000 },
});
const view = (n: number, name: string): LocationView => ({
  id: `lv_0${n}`, name, file: `takes/tk_01J8F000000000000000000${n}/view.png`, sourceTakeId: `tk_01J8F000000000000000000${n}` as LocationView["sourceTakeId"],
  sheetVersion: 2, artDirectionVersion: 3, acceptedAt: `2026-08-0${n}T10:00:00Z`, status: "active",
});
const kit = (sheetId: string, only: LocationView): ReferenceKit => ({ sheetId, tiles: [], compilations: [], locationViews: [only], establishingViewId: only.id });
const OWN = "references/the-vigil/takes/tk_01J8F0000000000000000001/view.png";
const CREEK = "references/the-creek/takes/tk_01J8F0000000000000000002/view.png";

/** The Vigil with its establishing view accepted, and a second place, the creek, with one of its own. */
function world(room: number): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const model = image(room);
  state.app.manifest!.models.push(model);
  state.app.routing.defaults.image = model.id;
  state.app.providers = [...state.app.providers.filter((p) => p.id !== "openai"), { id: "openai", configured: true, validation: "valid", probes: [{ capability: "image", available: true }], fault: null }];
  const vigil = state.world!.sheets.find((sheet) => sheet.id === "the-vigil")!;
  state.world!.sheets.push({ ...structuredClone(vigil), id: "the-creek", name: "The Creek" });
  state.world!.referenceKits = [...state.world!.referenceKits.filter((entry) => entry.sheetId !== "the-vigil"), kit("the-vigil", view(1, "Establishing view")), kit("the-creek", view(2, "From the bank"))];
  return state;
}

type Field = { onChange: (event: { target: { value: string } }) => void };
const type = (field: Element, value: string) => act(async () => (field as unknown as Record<string, Field>)[Object.keys(field).find((key) => key.startsWith("__reactProps$"))!]!.onChange({ target: { value } }));

/** The Add a view dialog, open, with what the page sent and the few things each test does to it. */
async function addAView(room: number) {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge);
  __setStateForTest(world(room));
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  open.push(root);
  await act(async () => root.render(
    <MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/locations/the-vigil/reference`]}>
      <App />
    </MemoryRouter>,
  ));
  const press = (scope: Element, text: string) => act(async () => [...scope.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === text)!.click());
  await press(container, "Add a view");
  const dialog = container.querySelector<HTMLElement>("dialog.fy-gendialog")!;
  const rows = () => [...dialog.querySelectorAll(".fy-viewrefs__row")].map((row) => ({
    name: row.querySelector(".fy-viewrefs__what span")!.textContent,
    field: row.querySelector<HTMLInputElement>(".fy-viewrefs__what input")!,
    left: row.hasAttribute("data-left-behind"),
    row,
  }));
  const generate = () => [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Generate")!;
  const choose = async (name: string) => {
    await press(dialog, "Add a picture");
    const picker = dialog.querySelector('[data-testid="reference-picker"]')!;
    const offered = [...picker.querySelectorAll(".fy-refpicker__name")].map((entry) => entry.textContent);
    await act(async () => [...picker.querySelectorAll<HTMLButtonElement>('[data-testid="picker-tile"]')].find((tile) => tile.textContent?.includes(name))!.click());
    return offered;
  };
  const frames = () => sent.filter((message): message is Extract<ClientMessage, { kind: "generate-location-view" }> => message.kind === "generate-location-view");
  await type(dialog.querySelector(".fy-locref__namefield input")!, "From the stair");
  return { dialog, rows, generate, choose, frames, press };
}

it("shows the place's own view as what a new view is drawn from, and sends the request it always sent when nothing is named", async () => {
  const page = await addAView(16);
  assert.equal(page.dialog.querySelector(".fy-viewrefs")?.previousElementSibling?.textContent, "Drawn from");
  assert.deepEqual(page.rows().map((row) => [row.name, row.field.getAttribute("placeholder"), row.field.value, row.left]), [["The Vigil · Establishing view", "The whole place", "", false]]);
  assert.equal(page.rows()[0]!.row.querySelector("button"), null, "the place's own view is not one to remove");
  assert.equal(page.dialog.querySelector(".fy-gendialog__dropped"), null);
  assert.equal(page.generate().disabled, false);
  await act(async () => page.generate().click());
  const [frame] = page.frames();
  assert.deepEqual({ ...frame, requestId: "r" }, { kind: "generate-location-view", worldId: FIXTURE_WORLD_ID, sheetId: "the-vigil", name: "From the stair", count: 2, requestId: "r" });
});

it("stages another place's picture with what it gives, and sends both in the order shown", async () => {
  const page = await addAView(16);
  const offered = await page.choose("The Creek · From the bank");
  assert.ok(offered.includes("Maren Kest · Main photo"), "a person's picture can be named too");
  assert.equal(offered.includes("The Vigil · Establishing view"), false, "the place's own view is already there");
  assert.equal(page.dialog.querySelector('[data-testid="reference-picker"]'), null, "back to the dialog, with the picture staged");

  assert.deepEqual(page.rows().map((row) => [row.name, row.field.getAttribute("placeholder"), row.field.getAttribute("aria-label")]), [
    ["The Vigil · Establishing view", "The whole place", "What The Vigil · Establishing view gives"],
    ["The Creek · From the bank", "What it gives", "What The Creek · From the bank gives"],
  ]);
  assert.equal(page.rows()[1]!.row.querySelector("button")?.getAttribute("aria-label"), "Remove The Creek · From the bank");
  // A picture with no words for what it gives is not sent: the request's words would have none for it.
  assert.equal(page.generate().disabled, true);
  await type(page.rows()[1]!.field, "the setting and the light");
  assert.equal(page.generate().disabled, false);
  await type(page.rows()[0]!.field, "the rail alone");

  // The picker offers what is left, and a second picture takes the next place.
  const again = await page.choose("Maren Kest · Main photo");
  assert.equal(again.includes("The Creek · From the bank"), false, "a picture is named once");
  await type(page.rows()[2]!.field, " who stands at the rail ");
  await act(async () => page.generate().click());
  const [frame] = page.frames();
  assert.deepEqual(frame!.references, [
    { file: OWN, gives: "the rail alone" },
    { file: CREEK, gives: "the setting and the light" },
    { file: "references/maren-kest/head-front.png", gives: "who stands at the rail" },
  ]);
  assert.ok(ClientMessageSchema.safeParse(frame).success, "the frame the coordinator reads");
  assert.equal(frame!.name, "From the stair");
});

it("says which picture a model with room for one leaves behind, and lets it be taken off", async () => {
  const page = await addAView(1);
  await page.choose("The Creek · From the bank");
  await type(page.rows()[1]!.field, "the setting and the light");
  assert.deepEqual(page.rows().map((row) => [row.name, row.left]), [["The Vigil · Establishing view", false], ["The Creek · From the bank", true]], "the place's own view keeps the one place");
  assert.deepEqual([...page.dialog.querySelectorAll(".fy-gendialog__dropped")].map((line) => line.textContent), ["One Picture carries 1 image. The Creek · From the bank is not sent."]);
  await act(async () => page.rows()[1]!.row.querySelector<HTMLButtonElement>("button")!.click());
  assert.equal(page.rows().length, 1);
  assert.equal(page.dialog.querySelector(".fy-gendialog__dropped"), null);
  await act(async () => page.generate().click());
  assert.equal("references" in page.frames()[0]!, false);
});
