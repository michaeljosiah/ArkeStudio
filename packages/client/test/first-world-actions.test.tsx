import assert from "node:assert/strict";
import { it } from "node:test";
import { existsSync } from "node:fs";
import { parseHTML } from "linkedom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate, useOutletContext } from "react-router";
import { App } from "../src/App.js";
import { __setStateForTest } from "../src/lib/store.js";
import { FirstWorldActions, useFirstWorldGuidance, type FirstWorldGuidance } from "../src/screens/first-world-actions.js";
import { WorldLayout, WorldOverviewScreen } from "../src/screens/world.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";

const pathname = `/w/${FIXTURE_WORLD_ID}`;
const state = { firstWorldId: FIXTURE_WORLD_ID };

it("shows the three packaged choices only in the overview matching a confirmed creation (#3969)", () => {
  const fixture = structuredClone(FIXTURE_STATE);
  fixture.world!.sheets = []; fixture.world!.productions = []; fixture.world!.bible.text = "";
  __setStateForTest(fixture);
  const overview = (receipt: unknown) => renderToString(<MemoryRouter initialEntries={[{ pathname, state: receipt }]}><App /></MemoryRouter>);
  assert.doesNotMatch(overview(null), /Where would you like to begin/);
  assert.doesNotMatch(overview({ firstWorldId: "another" }), /Where would you like to begin/);
  const html = overview(state);
  const section = html.match(/<section class="fy-first-save".*?<\/section>/s)?.[0];
  assert.ok(section);
  assert.equal((section.match(/class="fy-first-save__step"/g) ?? []).length, 3);
  const images = [...section.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(images, ["./doors/character.jpg", "./doors/write.webp", "./doors/watch.webp"]);
  for (const src of images) assert.ok(existsSync(new URL(`../public/${src}`, import.meta.url)));
});

// Derived from authoritative saved world content; navigating to a step is not completing it.
it("shows actual saved progress, then removes guidance when all work is saved (#4173)", () => {
  const fixture = structuredClone(FIXTURE_STATE);
  fixture.world!.productions = [];
  fixture.world!.bible.text = "";
  __setStateForTest(fixture);
  const render = () => renderToString(<MemoryRouter initialEntries={[{ pathname, state }]}><App /></MemoryRouter>);
  const html = render();
  assert.equal((html.match(/Completed<\/span>/g) ?? []).length, 1);
  __setStateForTest(FIXTURE_STATE);
  assert.doesNotMatch(render(), /Where would you like to begin/);
});

function GuideLayout() {
  const guidance = useFirstWorldGuidance(FIXTURE_WORLD_ID);
  return <Outlet context={guidance} />;
}

function GuideOverview({ completed = [false, false, false] }: { completed?: boolean[] }) {
  return <><FirstWorldActions worldId={FIXTURE_WORLD_ID} folder="D:/Library" guidance={useOutletContext<FirstWorldGuidance>()} completed={completed} /><p>Overview</p></>;
}

function Destination() {
  const location = useLocation();
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>{location.pathname}</button>;
}

for (const [title, destination] of [
  ["Add a character", "cast/new"], ["Start writing", "bible"], ["Start a production", "productions/new"], ["Explore on my own", ""],
]) it(`${title} uses real destinations, retaining unfinished guidance within this visit (#3969)`, async () => {
  const dom = parseHTML("<html><body></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
  const element = document.createElement("div");
  const root = createRoot(element);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[{ pathname, state }]}>
      <Routes><Route path={pathname} element={<GuideLayout />}><Route index element={<GuideOverview />} />
        <Route path="*" element={<Destination />} /></Route></Routes>
    </MemoryRouter>));
    assert.ok(element.textContent!.includes("D:/Library/worlds"));
    const button = [...element.querySelectorAll("button")].find(node => node.getAttribute("aria-label")?.includes(title!) || node.textContent!.includes(title!));
    assert.ok(button);
    await act(async () => button.click());
    if (destination) {
      assert.equal(element.textContent, `${pathname}/${destination}`);
      await act(async () => element.querySelector("button")!.click());
    }
    if (destination) assert.ok(element.querySelector(".fy-first-save"));
    else assert.equal(element.textContent, "Overview");
  } finally { await act(async () => root.unmount()); }
});

it("keeps the receipt through a delayed world snapshot, then shows guidance (#4173)", async () => {
  const dom = parseHTML("<html><body></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true });
  const fixture = structuredClone(FIXTURE_STATE);
  fixture.world!.sheets = []; fixture.world!.productions = []; fixture.world!.bible.text = "";
  __setStateForTest({ ...fixture, world: null });
  const element = document.createElement("div");
  const root = createRoot(element);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[{ pathname, state }]}>
      <Routes><Route path="/w/:worldId" element={<WorldLayout />}><Route index element={<WorldOverviewScreen />} /></Route></Routes>
    </MemoryRouter>));
    assert.equal(element.querySelector(".fy-first-save"), null);
    await act(async () => __setStateForTest(fixture));
    assert.equal(element.querySelectorAll(".fy-first-save__step").length, 3);
  } finally { await act(async () => root.unmount()); }
});
