import assert from "node:assert/strict";
import { it } from "node:test";
import { existsSync } from "node:fs";
import { parseHTML } from "linkedom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { App } from "../src/App.js";
import { __setStateForTest } from "../src/lib/store.js";
import { FirstWorldActions } from "../src/screens/first-world-actions.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

const pathname = `/w/${FIXTURE_WORLD_ID}`;
const state = { firstWorldId: FIXTURE_WORLD_ID };

it("shows the three packaged choices only in the overview matching a confirmed creation (#3969)", () => {
  __setStateForTest(FIXTURE_STATE);
  const overview = (receipt: unknown) => renderToString(<MemoryRouter initialEntries={[{ pathname, state: receipt }]}><App /></MemoryRouter>);
  assert.doesNotMatch(overview(null), /Where would you like to begin/);
  assert.doesNotMatch(overview({ firstWorldId: "another" }), /Where would you like to begin/);
  const html = overview(state);
  const section = html.match(/<section class="fy-first-save".*?<\/section>/s)?.[0];
  assert.ok(section);
  assert.equal((section.match(/class="fy-door fy-door--/g) ?? []).length, 3);
  const images = [...section.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(images, ["./doors/character.jpg", "./doors/write.webp", "./doors/watch.webp"]);
  for (const src of images) assert.ok(existsSync(new URL(`../public/${src}`, import.meta.url)));
});

function Destination() {
  const location = useLocation();
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>{location.pathname}</button>;
}

for (const [title, destination] of [
  ["Add a character", "cast/new"], ["Start writing", "bible"], ["Start a production", "productions/new"], ["Explore on my own", ""],
]) it(`${title} uses the current world once without replay on Back (#3969)`, async () => {
  const dom = parseHTML("<html><body></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
  const element = document.createElement("div");
  const root = createRoot(element);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[{ pathname, state }]}>
      <Routes><Route path={pathname} element={<><FirstWorldActions worldId={FIXTURE_WORLD_ID} folder="D:/Library" /><p>Overview</p></>} />
        <Route path="*" element={<Destination />} /></Routes>
    </MemoryRouter>));
    assert.ok(element.textContent!.includes("D:/Library/worlds"));
    const button = [...element.querySelectorAll("button")].find(node => node.textContent!.includes(title!));
    assert.ok(button);
    await act(async () => button.click());
    if (destination) {
      assert.equal(element.textContent, `${pathname}/${destination}`);
      await act(async () => element.querySelector("button")!.click());
    }
    assert.equal(element.textContent, "Overview");
  } finally { await act(async () => root.unmount()); }
});
