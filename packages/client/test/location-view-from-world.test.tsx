import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes } from "react-router";
import type { ArtifactSidecar, ClientMessage, ClientState } from "@arke-studio/contracts";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest, __stateForTest, send } from "../src/lib/store.js";
import { LocationReferenceScreen } from "../src/screens/location-reference.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * A location's view from a picture already in the world (issue 3372). The page is drawn as a
 * paired phone draws it — no desktop bridge, the remote marker on the page — because that is who
 * this is for: Upload opens a dialog on the computer, and nobody is at the computer.
 */

const dom = parseHTML('<!doctype html><html><head><meta name="arke-remote" content="true"></head><body></body></html>');
Object.assign(dom.window, {
  matchMedia: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
  innerWidth: 390, innerHeight: 844, location: { origin: "https://studio.test" },
});
Object.assign(dom.HTMLElement.prototype, { showModal() {}, close() {}, focus() {}, scrollIntoView() {} });
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const WORLD = FIXTURE_STATE.world!.meta.worldId;
const HOUSE: ArtifactSidecar = {
  id: "ar_01J8G0000000000000000000H1", kind: "image", file: "house-front.png", hash: "sha256:0123456789abcdef",
  origin: { by: "user" }, links: [], created: "2026-11-29T10:00:00Z",
};
// Retired from the shelf: not a picture to choose, though its bytes are still on disk.
const RETIRED: ArtifactSidecar = { ...HOUSE, id: "ar_01J8G0000000000000000000H2", file: "house-old.png", hash: "sha256:fedcba9876543210", retiredAt: "2026-11-29T11:00:00Z" };

function withPictures(): ClientState {
  const world = FIXTURE_STATE.world!;
  return { ...FIXTURE_STATE, world: { ...world, artifacts: [...world.artifacts, HOUSE, RETIRED] } };
}

let root: Root | undefined;

async function mount(desktop = false): Promise<ClientMessage[]> {
  const sent: ClientMessage[] = [];
  const bridge = { appVersion: "test", platform: "test", connect() {}, subscribe() {}, send: (json: string) => sent.push(JSON.parse(json) as ClientMessage) };
  // The bridge is the store's send boundary either way; only the desktop puts it on `window`.
  if (desktop) Object.assign(window, { arke: bridge });
  __setBridgeForTest(bridge as unknown as NonNullable<Window["arke"]>);
  __setStateForTest(withPictures(), { connection: "open" });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(
    <MemoryRouter initialEntries={[`/w/${WORLD}/locations/the-vigil/reference`]}>
      <Routes>
        <Route path="/w/:worldId/locations/:sheetId/reference" element={<LocationReferenceScreen />} />
      </Routes>
    </MemoryRouter>,
  ));
  return sent;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  Reflect.deleteProperty(window, "arke");
  __setBridgeForTest(null);
  document.body.replaceChildren();
  __setStateForTest(FIXTURE_STATE);
});

/** A button's words, without the loader's mark that stands where its glyph was while it waits. */
function words(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  for (const loader of copy.querySelectorAll(".fy-loading")) loader.remove();
  return copy.textContent?.trim() ?? "";
}

/** Anywhere on the page: the picker is drawn on the body, outside the screen's own container. */
function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((node) => words(node) === label);
  assert.ok(found, `a button named ${label}`);
  return found;
}

const views = (sent: ClientMessage[]) => sent.filter((message) => message.kind === "import-location-view-from-artifact");

describe("a location view from the world (issue 3372)", () => {
  it("on a paired phone, sends a picture filed in the world while Upload stays on the computer", async () => {
    const sent = await mount();
    assert.equal(button("Upload").disabled, true, "the host's dialog is not the phone's");
    assert.equal(send({ kind: "import-location-view-candidate", worldId: WORLD, sheetId: "the-vigil" }), false,
      "a paired session: Upload's command would never leave the page");
    await act(async () => button("From the world").click());

    const picker = document.body.querySelector('[data-testid="reference-picker"]');
    assert.ok(picker, "the world's pictures, to choose from");
    assert.equal(picker.querySelector("h2")?.textContent, "Choose a picture");
    // Filed pictures alone: not the cast's kit files, the shelf's sound or a retired picture.
    assert.deepEqual([...picker.querySelectorAll(".fy-refpicker__name")].map((name) => name.textContent), ["house-front.png"]);
    assert.equal(picker.querySelector(".fy-refpicker__capacity"), null, "not a reference: no model's budget");

    await act(async () => picker.querySelector<HTMLButtonElement>('[data-testid="picker-tile"]')!.click());
    await act(async () => button("Add as a view").click());
    assert.deepEqual(views(sent), [{ kind: "import-location-view-from-artifact", worldId: WORLD, sheetId: "the-vigil", artifactId: HOUSE.id }]);
    assert.equal(document.body.querySelector('[data-testid="reference-picker"]'), null, "back to the page, where it lands");

    // In flight in Upload's own slot, said on the button that was pressed.
    assert.equal(button("Adding…").disabled, true);
    assert.equal(button("Upload").disabled, true);
    assert.equal(__stateForTest().locationViewUpload["the-vigil"]?.status, null);

    await act(async () => __applyEventForTest({ type: "location-view.upload", at: "2026-11-29T12:00:00Z", worldId: WORLD, sheetId: "the-vigil", status: "landed" }));
    assert.equal(button("From the world").disabled, false, "a landed picture lets go, and says itself as a candidate");
    assert.equal(__stateForTest().locationViewUpload["the-vigil"], undefined);
  });

  it("says a refusal under the buttons, as an upload's is said", async () => {
    await mount();
    await act(async () => button("From the world").click());
    await act(async () => document.body.querySelector<HTMLButtonElement>('[data-testid="picker-tile"]')!.click());
    await act(async () => button("Add as a view").click());
    await act(async () => __applyEventForTest({ type: "location-view.upload", at: "2026-11-29T12:00:00Z", worldId: WORLD, sheetId: "the-vigil",
      status: "failed", reason: "That picture has changed since it was filed." }));
    assert.equal(document.body.querySelector(".fy-locref__note--warn")?.textContent, "That picture has changed since it was filed.");
    assert.equal(button("From the world").disabled, false, "and the button is free to try another");
  });

  it("on the computer offers both, and an upload in flight is Upload's to say", async () => {
    const sent = await mount(true);
    assert.equal(button("Upload").disabled, false);
    assert.equal(button("From the world").disabled, false);
    await act(async () => button("Upload").click());
    assert.equal(button("Uploading…").disabled, true);
    assert.equal(button("From the world").disabled, true, "one at a time: both answer in one report");
    assert.deepEqual(sent.map((message) => message.kind).filter((kind) => kind.startsWith("import-location-view")), ["import-location-view-candidate"]);
  });
});
