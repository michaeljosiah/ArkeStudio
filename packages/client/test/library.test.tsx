import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { applyTimelineCommands, seedStoryPictureTimeline, DialogueTimingIntentSchema, orderedShots, type ClientMessage, type ClientState } from "@arke-studio/contracts";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { CutScreen } from "../src/screens/cut.js";
import { ArtifactPanel } from "../src/screens/editor-library.js";
import { dialogueLabels } from "../src/screens/editor-audio.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * The Library (SPEC-039 R-8, R-10..R-12; T-3): one searchable, filterable list of what can be
 * placed; a non-drag path that sends the same one command a drop would; and Locate, which
 * selects a use and moves the playhead without writing anything (A-5).
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { matchMedia: (query: string) => ({ matches: false, media: query }) });
Object.assign(dom.HTMLElement.prototype, { focus() {} });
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

const BELLS = "ar_01J8G0000000000000000000R1";
const BOARD = "ar_01J8G0000000000000000000R3";
const PAPER = "ar_01J8G0000000000000000000R4";

interface Mounted {
  container: HTMLElement;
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

function SceneDestination() { const location = useLocation(); return <div data-scene-destination>{location.pathname}{location.search}</div>; }

async function mount(state: ClientState, search = ""): Promise<Mounted> {
  const sent: ClientMessage[] = [];
  __setBridgeForTest(bridge(sent));
  __setStateForTest(state);
  const production = state.world!.productions[0]!;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[`/w/${state.world!.meta.worldId}/p/${production.meta.id}/cut${search}`]}>
        <Routes>
          <Route path="/w/:worldId/p/:prodId/cut" element={<CutScreen />} />
          <Route path="/w/:worldId/p/:prodId/scenes/:sceneId" element={<SceneDestination />} />
        </Routes>
      </MemoryRouter>,
    );
  });
  return { container, root, sent };
}

async function close(screen: Mounted): Promise<void> {
  await act(async () => screen.root.unmount());
  screen.container.remove();
}

function rows(screen: Mounted): string[] {
  return [...screen.container.querySelectorAll<HTMLElement>("[data-library-item]")].map((row) => row.dataset["libraryItem"]!);
}

function rowButton(screen: Mounted, key: string): HTMLButtonElement {
  const row = screen.container.querySelector<HTMLElement>(`[data-library-item="${key}"]`);
  assert.ok(row, `${key} is listed`);
  return row.querySelector<HTMLButtonElement>(".fy-artrow__pick")!;
}

function action(screen: Mounted, label: string): HTMLButtonElement | null {
  return [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artrow__actions button")].find((button) => button.textContent?.trim().startsWith(label)) ?? null;
}

/**
 * Type into a controlled input under linkedom. A dispatched `input` event never reaches React's
 * change plugin here (verified against the live app, where the same event narrows the list), so
 * the value is set through the prototype's setter and React's own handler is invoked as the
 * browser would invoke it. Test harness only; the screen is unchanged.
 */
async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    const key = Object.keys(input).find((candidate) => candidate.startsWith("__reactProps$"));
    const props = key === undefined ? undefined : (input as unknown as Record<string, { onChange?: (event: { target: HTMLInputElement; currentTarget: HTMLInputElement }) => void }>)[key];
    props?.onChange?.({ target: input, currentTarget: input });
  });
}

function commandsSent(screen: Mounted): Extract<ClientMessage, { kind: "timeline-command" }>[] {
  return screen.sent.filter((message): message is Extract<ClientMessage, { kind: "timeline-command" }> => message.kind === "timeline-command");
}

/**
 * The saved timeline with the bells placed twice on a Music track: two uses to locate between.
 * The Library lists only what the record's `library` holds (R-8, amended 2026-09-02), so the
 * shots and every filed artifact are added to it the way a person or Arke would — the document
 * included, because an unsupported file still belongs in the list (R-12) even though the picker
 * would not offer it.
 */
function stateWithBells(): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const production = state.world!.productions[0]!;
  // A board to place and a document that cannot be: the fixture files only the bells.
  state.world!.artifacts.push(
    { id: BOARD, kind: "board", file: "board-v2.png", hash: "sha256:b7d24c90a13e58f6", origin: { by: "system" }, links: ["saltlight"], created: "2026-07-29T11:02:00Z" } as never,
    { id: PAPER, kind: "document", file: "undersong-treatment.pdf", hash: "sha256:c1d24c90a13e58f7", origin: { by: "user" }, links: ["saltlight"], created: "2026-07-29T11:02:00Z" } as never,
  );
  const seeded = seedStoryPictureTimeline(production);
  production.timeline = {
    status: "ready",
    timeline: applyTimelineCommands(seeded, [
      {
        kind: "add-to-library",
        items: [
          { kind: "shot", shotId: "sh_12" },
          { kind: "shot", shotId: "sh_13" },
          { kind: "artifact", artifactId: BELLS },
          { kind: "artifact", artifactId: BOARD },
          { kind: "artifact", artifactId: PAPER },
        ],
      },
      { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
      { kind: "place", trackId: "tr_music", clip: { id: "cl_bells-1", startFrame: 0, durationFrames: 48, sourceInFrames: 0, source: { kind: "artifact", artifactId: BELLS, label: "harbour-bells.wav" } } },
      { kind: "place", trackId: "tr_music", clip: { id: "cl_bells-2", startFrame: 120, durationFrames: 48, sourceInFrames: 0, source: { kind: "artifact", artifactId: BELLS, label: "harbour-bells.wav" } } },
    ]),
  };
  return state;
}

afterEach(() => {
  __setBridgeForTest(null);
  document.body.replaceChildren();
});

describe("the Library (SPEC-039 T-3)", () => {
  it("lists takes, shots and artifacts with where they land, and searches and filters them", async () => {
    const screen = await mount(stateWithBells());
    try {
      const listed = rows(screen);
      assert.ok(listed.some((key) => key.startsWith("shot:")), "shots are listed");
      assert.ok(listed.includes(`artifact:${BELLS}`), "the bells are listed");
      const bells = screen.container.querySelector<HTMLElement>(`[data-library-item="artifact:${BELLS}"]`)!;
      assert.equal(bells.querySelector(".fy-artrow__lane")?.textContent, "Audio", "an audio file lands on Audio");
      assert.ok(bells.querySelector(".fy-artrow__dot"), "a used file carries the in-the-cut dot");
      // A member the cut no longer uses can leave the record from its row; one in use cannot.
      await act(async () => rowButton(screen, `artifact:${BOARD}`).click());
      assert.ok(action(screen, "Remove from library"), "the unused board's membership comes off from its row");
      await act(async () => rowButton(screen, `artifact:${BELLS}`).click());
      assert.equal(action(screen, "Remove from library"), null, "the bells are in the cut; their membership stays");
      await act(async () => rowButton(screen, `artifact:${BELLS}`).click());
      const document_ = screen.container.querySelector<HTMLElement>('[data-library-item^="artifact:"] .fy-artrow__meta--destructive, [data-library-item] .fy-artrow__meta');
      assert.ok(document_, "rows carry a status line");
      // Named by its link (issue 1005) — the production's title, here — so the row is found by its key.
      const pdf = screen.container.querySelector<HTMLElement>(`[data-library-item="artifact:${PAPER}"]`);
      assert.ok(pdf, "an unsupported document stays in the list (R-12)");
      assert.match(pdf.textContent ?? "", /no picture or sound/);
      const search = screen.container.querySelector<HTMLInputElement>('input[type="search"]')!;
      await typeInto(search, "treatment");
      assert.deepEqual(rows(screen), [`artifact:${PAPER}`], "the file name still finds it");
      await typeInto(search, "");

      await typeInto(search, "harbour-bells");
      assert.deepEqual(rows(screen), [`artifact:${BELLS}`], "search narrows to the bells");
      await typeInto(search, "");
      const audio = [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artpanel__filters button")].find((button) => button.textContent === "Audio")!;
      await act(async () => audio.click());
      // The audio filter is the Audio address's view (R-1): every spoken line, read or not, beside the sound files.
      assert.deepEqual(rows(screen), ["line:sh_12", `artifact:${BELLS}`], "the Audio filter keeps sound and lines");
      assert.equal(screen.container.querySelector('[data-library-item="line:sh_12"] .fy-artrow__meta')?.textContent, "SH 12 · Maren Kest", "a line names its speaker, not the sheet's slug");
    } finally {
      await close(screen);
    }
  });

  it("finds a shot by who is in it and where its scene is set", async () => {
    const screen = await mount(stateWithBells());
    try {
      const search = screen.container.querySelector<HTMLInputElement>('input[type="search"]')!;
      const shotRows = () => rows(screen).filter((key) => key.startsWith("shot:"));
      await typeInto(search, "Maren Kest");
      assert.deepEqual(rows(screen), ["shot:sh_12"], "only the shot she is in, and no file");
      await typeInto(search, "the vigil");
      assert.deepEqual(shotRows(), ["shot:sh_12", "shot:sh_13"], "every shot of a scene set there");
      await typeInto(search, "Ebb Council");
      assert.deepEqual(shotRows(), [], "a sheet no shot shows finds none");
    } finally {
      await close(screen);
    }
  });

  it("Locate selects the first use at or after the playhead, advances on repeat, wraps, and writes nothing (R-11, A-5)", async () => {
    const screen = await mount(stateWithBells());
    try {
      await act(async () => rowButton(screen, `artifact:${BELLS}`).click());
      const locate = action(screen, "Locate in timeline");
      assert.ok(locate, "a used file offers Locate");
      const selectedClip = () => screen.container.querySelector<HTMLElement>('[data-clip][aria-pressed="true"]')?.dataset["clip"] ?? null;
      await act(async () => locate.click());
      assert.equal(selectedClip(), "cl_bells-1", "the first use at the playhead");
      await act(async () => action(screen, "Locate in timeline")!.click());
      assert.equal(selectedClip(), "cl_bells-2", "the next use");
      await act(async () => action(screen, "Locate in timeline")!.click());
      assert.equal(selectedClip(), "cl_bells-1", "the last use wraps to the first");
      assert.equal(commandsSent(screen).length, 0, "Locate never writes");
      // A file already in the cut can still be placed again, as a drop could (R-10). DOM nodes
      // never go through assert.equal: node's diff inspects the whole document and runs out of memory.
      assert.ok(action(screen, "Append to timeline") !== null, "a used file is still offered Add to timeline");
    } finally {
      await close(screen);
    }
  });

  it("Add to timeline sends the one place command a drop would (R-10)", async () => {
    const state = stateWithBells();
    const screen = await mount(state);
    try {
      assert.ok(rows(screen).includes(`artifact:${BOARD}`), "the board is listed");
      await act(async () => rowButton(screen, `artifact:${BOARD}`).click());
      const add = action(screen, "Append to timeline");
      assert.ok(add, "an unplaced picture offers Add");
      await act(async () => add.click());
      const [sent] = commandsSent(screen);
      assert.ok(sent, "one batch was sent");
      const place = sent.commands.find((command) => command.kind === "place");
      assert.ok(place && place.kind === "place", "it places the artifact");
      assert.equal(place.clip.source.kind, "artifact");
    } finally {
      await close(screen);
    }
  });

  it("keeps a retired file the record still names, with its refusal and a way off the Library", async () => {
    const state = stateWithBells();
    const board = state.world!.artifacts.find((artifact) => artifact.id === BOARD)!;
    (board as { retiredAt?: string }).retiredAt = "2026-09-08T12:00:00Z";
    const screen = await mount(state);
    try {
      const row = screen.container.querySelector<HTMLElement>(`[data-library-item="artifact:${BOARD}"]`);
      assert.ok(row, "a retired file the Library names stays a row");
      assert.match(row.textContent ?? "", /retired from the shelf/);
      assert.equal(row.getAttribute("draggable"), "false");
      await act(async () => rowButton(screen, `artifact:${BOARD}`).click());
      assert.ok(action(screen, "Remove from library"), "its membership can come off from the row");
      assert.equal(action(screen, "Append to timeline"), null, "and nothing offers to place it");
    } finally {
      await close(screen);
    }
  });

  it("browses another world's shelf read-only and copies a file in with its provenance (issue 1033, #972)", async () => {
    const state = stateWithBells();
    // A second scene, so the Scene control is on the panel to begin with.
    const scenes = state.world!.productions[0]!.scenes;
    scenes.push({ ...scenes[0]!, id: "sc_05", number: 5, title: "The morning after", shots: [] });
    state.worlds.push({ worldId: "01J8F3K2QW9VZX4N7M0RTYB6ZZ", slug: "the-other-one", name: "The Other One", counts: { characters: 0, locations: 0, factions: 0, canonEntries: 0, productions: 0 }, updated: "2026-09-01T12:00:00Z" } as (typeof state.worlds)[number]);
    const screen = await mount(state);
    try {
      const browse = screen.container.querySelector<HTMLSelectElement>('select[aria-label="Browse world"]');
      assert.ok(browse, "another world can be browsed");
      // linkedom's `selected` setter deselects only within the option's own parent, and the
      // worlds sit in a group (issue 2953), so the attribute is moved by hand across the select.
      const choose = async (value: string) => act(async () => {
        const select = screen.container.querySelector<HTMLSelectElement>('select[aria-label="Browse world"]')!;
        for (const option of select.querySelectorAll("option[selected]")) option.removeAttribute("selected");
        [...select.querySelectorAll("option")].find((option) => option.value === value)!.setAttribute("selected", "");
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      // A scene chosen at home is this production's frame; the other world's shelf has none.
      const sceneSelect = () => screen.container.querySelector<HTMLSelectElement>('select[aria-label="Scene"]');
      const firstScene = sceneSelect()!.querySelectorAll("option")[1]!;
      await act(async () => {
        firstScene.selected = true;
        sceneSelect()!.dispatchEvent(new Event("change", { bubbles: true }));
      });
      assert.equal(sceneSelect()!.querySelector<HTMLOptionElement>("option[selected]")?.value, firstScene.value, "a scene is chosen");
      await choose("the-other-one");
      assert.equal(sceneSelect() === null, true, "no scene control over another world's shelf");
      const asked = screen.sent.find((message) => message.kind === "browse-world-artifacts");
      assert.ok(asked && asked.kind === "browse-world-artifacts" && asked.slug === "the-other-one", "the coordinator is asked for that world's shelf");
      await act(async () => __applyEventForTest({
        type: "world.artifacts", at: "2026-09-09T12:00:00Z", requestId: asked.requestId, slug: "the-other-one",
        artifacts: [{ id: "ar_01J8G0000000000000000000B9", kind: "video", file: "clip.mp4", name: "Halima Sadiq", durationSec: 6, picture: ".index/posters/ar_01J8G0000000000000000000B9.png" }],
      }));
      const row = screen.container.querySelector<HTMLElement>('[data-library-item="borrow:ar_01J8G0000000000000000000B9"]');
      assert.ok(row, "the other world's file is a row");
      assert.match(row.querySelector(".fy-artrow__name")?.textContent ?? "", /Halima Sadiq/, "named as its own shelf names it");
      assert.match(row.querySelector(".fy-artrow__meta")?.textContent ?? "", /video · 6s · from The Other One/);
      assert.match(row.querySelector(".fy-artrow__swatch img")?.getAttribute("src") ?? "", /\/media\/the-other-one\/\.index\/posters\//, "its picture is served under its own world");
      assert.equal(row.getAttribute("draggable"), null, "read-only: nothing here drags onto a lane");
      // The pressed filter still means what it says on these rows: Audio keeps only sound.
      const chip = (label: string) => [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artpanel__filters button")].find((button) => button.textContent === label)!;
      await act(async () => chip("Audio").click());
      assert.equal(screen.container.querySelector('[data-library-item="borrow:ar_01J8G0000000000000000000B9"]'), null, "a video is not sound");
      await act(async () => chip("All").click());
      const shownAgain = screen.container.querySelector<HTMLElement>('[data-library-item="borrow:ar_01J8G0000000000000000000B9"]')!;
      assert.ok(shownAgain, "back with the filter");
      await act(async () => shownAgain.querySelector<HTMLButtonElement>(".fy-artrow__pick")!.click());
      await act(async () => action(screen, "Copy into this world")!.click());
      const borrow = screen.sent.find((message) => message.kind === "borrow-artifacts");
      assert.ok(borrow && borrow.kind === "borrow-artifacts");
      assert.deepEqual([borrow.slug, borrow.files, borrow.editor.destination], ["the-other-one", ["clip.mp4"], "library"]);
      const pending = screen.container.querySelector("[data-testid='pending-import']")?.textContent ?? "";
      assert.match(pending, /clip\.mp4/, "listed here while it copies");
      assert.match(pending, /importing…/);
      assert.doesNotMatch(pending, /KB|MB/, "a borrow has no size to state");
      // Back home: the bells are this world's, and a borrowed file would say where it came from.
      // Browsing stays available while the copy runs; only copying waits.
      assert.equal(action(screen, "Copy into this world")?.disabled, true);
      await choose("here");
      assert.ok(rows(screen).includes(`artifact:${BELLS}`));
      assert.equal(sceneSelect()!.querySelector<HTMLOptionElement>("option[selected]")?.value ?? "all", "all", "home again with every scene, not the stale one");
    } finally {
      await close(screen);
    }
  });

  it("lists another production's shots that have an accepted take and adds one to this Library (issue 2953, turn 275)", async () => {
    const state = stateWithBells();
    // Two more productions of the same world: one a copy of this one's shots under its own name,
    // one with nothing accepted. The fixture accepts a take for shot 12 and none for shot 13.
    const own = state.world!.productions[0]!;
    state.world!.productions.push(
      { ...structuredClone(own), meta: { ...own.meta, id: "undertow", title: "Undertow" } },
      { ...structuredClone(own), meta: { ...own.meta, id: "low-water", title: "Low Water" }, selections: {} },
    );
    const screen = await mount(state);
    try {
      const select = () => screen.container.querySelector<HTMLSelectElement>('select[aria-label="Browse world"]')!;
      assert.ok(select(), "one world is enough once it holds another production");
      assert.equal(select().querySelector("option")?.textContent, "This production");
      const group = select().querySelector<HTMLElement>("optgroup");
      assert.equal(group?.getAttribute("label"), "This world’s productions");
      assert.deepEqual([...group!.querySelectorAll("option")].map((option) => option.textContent), ["Undertow", "Low Water"], "the others by title, never this one");
      assert.equal(select().querySelectorAll("optgroup").length, 1, "no other world, no group for them");
      const choose = async (value: string) => act(async () => {
        for (const option of select().querySelectorAll("option[selected]")) option.removeAttribute("selected");
        [...select().querySelectorAll("option")].find((option) => option.value === value)!.setAttribute("selected", "");
        select().dispatchEvent(new Event("change", { bubbles: true }));
      });
      await choose("production:undertow");
      assert.deepEqual(rows(screen), ["borrow-take:tk_01J8F0000000000000000000B2"], "the shot with an accepted take, and not the one without");
      const row = screen.container.querySelector<HTMLElement>('[data-library-item="borrow-take:tk_01J8F0000000000000000000B2"]')!;
      assert.equal(row.querySelector(".fy-artrow__name")?.textContent, "Shot 12 · Maren at the rail, listening");
      assert.equal(row.querySelector(".fy-artrow__meta")?.textContent, "SC 4 · 4s");
      assert.match(row.querySelector(".fy-artrow__swatch img")?.getAttribute("src") ?? "", /productions\/undertow\/takes\/tk_01J8F0000000000000000000B2\//, "the other production's own picture");
      assert.equal(screen.container.querySelector('select[aria-label="Scene"]') === null, true, "no scene of this production frames another's shots");
      await typeInto(screen.container.querySelector<HTMLInputElement>('input[aria-label="Search Library"]')!, "lamps");
      assert.deepEqual(rows(screen), [], "search reads the shot's title");
      assert.match(screen.container.querySelector(".fy-artpanel__empty")?.textContent ?? "", /Nothing here matches/);
      await typeInto(screen.container.querySelector<HTMLInputElement>('input[aria-label="Search Library"]')!, "");
      await act(async () => rowButton(screen, "borrow-take:tk_01J8F0000000000000000000B2").click());
      await act(async () => action(screen, "Add to Library")!.click());
      const sent = screen.sent.find((message) => message.kind === "borrow-takes");
      assert.ok(sent && sent.kind === "borrow-takes");
      assert.deepEqual([sent.productionId, sent.takeIds, sent.editor.productionId, sent.editor.destination], ["undertow", ["tk_01J8F0000000000000000000B2"], own.meta.id, "library"]);
      assert.equal(select().querySelector<HTMLOptionElement>("option[selected]")?.value ?? "here", "here", "back on this production, where the copy arrives");
      assert.match(screen.container.querySelector("[data-testid='pending-import']")?.textContent ?? "", /Undertow · SC 4 · Shot 12.*importing…/);
      assert.ok(rows(screen).includes(`artifact:${BELLS}`));
      await choose("production:low-water");
      assert.deepEqual(rows(screen), []);
      assert.equal(screen.container.querySelector(".fy-artpanel__empty")?.textContent, "No accepted takes");
    } finally {
      await close(screen);
    }
  });

  it("says which production a copied shot came from (issue 2953)", async () => {
    const state = stateWithBells();
    const own = state.world!.productions[0]!;
    state.world!.productions.push({ ...structuredClone(own), meta: { ...own.meta, id: "undertow", title: "Undertow" }, timeline: undefined } as never);
    const COPY = "ar_01J8G0000000000000000000T7";
    state.world!.artifacts.push({ id: COPY, kind: "video", file: "undertow-sc-4-shot-12.mp4", hash: "sha256:d1d24c90a13e58f8", origin: { by: "user", importedFrom: "production:undertow" }, links: [], created: "2026-11-11T11:02:00Z", mediaInfo: { durationSec: 4, hasAudio: false, hasVideo: true } } as never);
    const timeline = own.timeline;
    assert.ok(timeline?.status === "ready");
    timeline.timeline.library.push({ kind: "artifact", artifactId: COPY });
    const screen = await mount(state);
    try {
      const row = screen.container.querySelector<HTMLElement>(`[data-library-item="artifact:${COPY}"]`);
      assert.ok(row, "a file of this Library like any other");
      assert.equal(row.querySelector(".fy-artrow__meta")?.textContent, "video · 4s · from Undertow");
    } finally {
      await close(screen);
    }
  });

  it("requests the same thumbnail path in a different borrowed world after a failure (#1062)", async () => {
    const state = stateWithBells();
    for (const slug of ["original", "clone"]) state.worlds.push({
      ...state.worlds[0]!, worldId: slug === "original" ? "01J8F3K2QW9VZX4N7M0RTYB6ZY" : "01J8F3K2QW9VZX4N7M0RTYB6ZZ", slug, name: slug,
    });
    const screen = await mount(state);
    try {
      // An immediate reply keeps the keyed row mounted across the shelf switch.
      __setBridgeForTest({ ...bridge(screen.sent), send(json: string) {
        const message = JSON.parse(json) as ClientMessage;
        screen.sent.push(message);
        if (message.kind === "browse-world-artifacts") __applyEventForTest({
          type: "world.artifacts", at: "2026-09-09T12:00:00Z", requestId: message.requestId, slug: message.slug,
          artifacts: [{ id: "ar_01J8G0000000000000000000B9", kind: "image", file: "plate.png", name: "Plate", picture: "artifacts/plate.png" }],
        });
      } });
      const choose = async (slug: string) => act(async () => {
        const select = screen.container.querySelector<HTMLSelectElement>('select[aria-label="Browse world"]')!;
        for (const option of select.querySelectorAll("option[selected]")) option.removeAttribute("selected");
        [...select.querySelectorAll("option")].find((option) => option.value === slug)!.setAttribute("selected", "");
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await choose("original");
      const row = screen.container.querySelector('[data-library-item="borrow:ar_01J8G0000000000000000000B9"]')!;
      const picture = row.querySelector("img")!;
      assert.match(picture.getAttribute("src")!, /\/media\/original\/artifacts\/plate.png/);
      await act(async () => picture.dispatchEvent(new Event("error")));
      assert.equal(row.querySelector("img"), null, "the original world uses its fallback");
      await choose("clone");
      assert.equal(screen.container.querySelector('[data-library-item="borrow:ar_01J8G0000000000000000000B9"]'), row);
      assert.match(row.querySelector("img")?.getAttribute("src") ?? "", /\/media\/clone\/artifacts\/plate.png/);
    } finally {
      await close(screen);
    }
  });

  it("drops a shot-only filter when the production shown has no shots", async () => {
    const state = stateWithBells();
    const screen = await mount(state);
    try {
      const chip = (label: string) => [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artpanel__filters button")].find((button) => button.textContent === label)!;
      await act(async () => chip("Needs a take").click());
      assert.ok(rows(screen).every((key) => key.startsWith("shot:")), "shots only");
      // The same panel, a production with no shots under it: the filter has no control left and no meaning.
      const without = structuredClone(state) as ClientState;
      without.world!.productions[0]!.scenes = [];
      await act(async () => __setStateForTest(without));
      assert.equal(chip("All").getAttribute("aria-pressed"), "true", "back to everything");
      assert.ok(rows(screen).includes(`artifact:${BELLS}`), "and the files are listed again");
    } finally {
      await close(screen);
    }
  });

  it("opens on the audio filter when the Audio route lands here (R-1)", async () => {
    const screen = await mount(stateWithBells(), "?library=audio");
    try {
      const audio = [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artpanel__filters button")].find((button) => button.textContent === "Audio")!;
      assert.equal(audio.getAttribute("aria-pressed"), "true");
      assert.deepEqual(rows(screen), ["line:sh_12", `artifact:${BELLS}`]);
    } finally {
      await close(screen);
    }
  });
});

/**
 * "This production" is what this production uses or owns (issue 3095). A world upload names no
 * production, and a brand-new production's Library listed another film's clips and songs as its
 * own. The world's files stay one choice away under Browse world, placeable as before.
 */
describe("This production and the world's files (issue 3095)", () => {
  const TRAILER = "ar_01J8G0000000000000000000W1";
  const ELSEWHERE = "ar_01J8G0000000000000000000W2";
  const OWN = "ar_01J8G0000000000000000000W3";
  const FOR_SCENE = "ar_01J8G0000000000000000000W4";
  const SONG = "ar_01J8G0000000000000000000W5";
  const PLACED = "ar_01J8G0000000000000000000W6";

  function worldState(): ClientState {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions[0]!;
    const file = (id: string, kind: "video" | "audio", extra: { production?: string; links?: string[] } = {}) => ({
      id, kind, file: `${id.slice(-2).toLowerCase()}.${kind === "audio" ? "wav" : "mp4"}`, hash: `sha256:${id.slice(-2).toLowerCase()}d24c90a13e58f6`,
      origin: { by: "user" }, links: extra.links ?? [], created: "2026-11-01T10:00:00Z",
      mediaInfo: { durationSec: 5, hasAudio: true }, ...(extra.production !== undefined ? { production: extra.production } : {}),
    });
    state.world!.artifacts.push(
      // Another film's clip, filed by its Cut as a world upload; and one scoped to another production.
      file(TRAILER, "video") as never, file(ELSEWHERE, "video", { production: "undertow" }) as never,
      // This production's own file, one made for one of its scenes, its song, and one it placed.
      file(OWN, "video", { production: production.meta.id }) as never, file(FOR_SCENE, "video", { links: ["sc_04"] }) as never,
      file(SONG, "audio") as never, file(PLACED, "audio") as never,
    );
    production.spine = { schemaVersion: 1, revision: 1, trackArtifactId: SONG, markers: [], anchors: {}, updatedAt: "2026-11-01T10:00:00Z" } as typeof production.spine;
    production.timeline = {
      status: "ready",
      timeline: applyTimelineCommands(seedStoryPictureTimeline(production), [
        { kind: "add-to-library", items: [{ kind: "shot", shotId: "sh_12" }] },
        { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
        { kind: "place", trackId: "tr_music", clip: { id: "cl_placed", startFrame: 0, durationFrames: 48, sourceInFrames: 0, source: { kind: "artifact", artifactId: PLACED, label: "placed.wav" } } },
      ]),
    };
    return state;
  }

  async function choose(screen: Mounted, value: string): Promise<void> {
    const select = screen.container.querySelector<HTMLSelectElement>('select[aria-label="Browse world"]');
    assert.ok(select, "Browse world is offered");
    await act(async () => {
      for (const option of select.querySelectorAll("option[selected]")) option.removeAttribute("selected");
      [...select.querySelectorAll("option")].find((option) => option.value === value)!.setAttribute("selected", "");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  const files = (screen: Mounted) => rows(screen).filter((key) => key.startsWith("artifact:")).sort();
  const keys = (...ids: string[]) => ids.map((id) => `artifact:${id}`).sort();

  it("lists what this production owns, holds, places, plays and was made for, and nothing else", async () => {
    const screen = await mount(worldState());
    try {
      // One world and one production: the world's own files are still something to browse.
      const select = screen.container.querySelector<HTMLSelectElement>('select[aria-label="Browse world"]')!;
      assert.deepEqual([...select.querySelectorAll("option")].map((option) => option.textContent), ["This production", "This world’s files"]);
      assert.deepEqual(files(screen), keys(OWN, FOR_SCENE, SONG, PLACED), "not another film's clip, nor the world's bells");
      assert.ok(rows(screen).includes("shot:sh_12"), "its shots as before");
    } finally {
      await close(screen);
    }
  });

  it("keeps the world's uploads under Browse world, placeable from there", async () => {
    const screen = await mount(worldState());
    try {
      await choose(screen, "world:files");
      assert.deepEqual(files(screen), keys(BELLS, TRAILER, OWN, FOR_SCENE, SONG, PLACED), "every file this production can see; never another production's own");
      assert.equal(rows(screen).some((key) => !key.startsWith("artifact:")), false, "files only: the shots and lines are this production's");
      assert.equal(screen.container.querySelector('select[aria-label="Scene"]'), null, "no scene of this production frames the world's files");
      await act(async () => rowButton(screen, `artifact:${TRAILER}`).click());
      await act(async () => action(screen, "Append to timeline")!.click());
      const [sent] = commandsSent(screen);
      assert.ok(sent, "placing it is the same one batch");
      assert.deepEqual(sent.commands.find((command) => command.kind === "add-to-library"), { kind: "add-to-library", items: [{ kind: "artifact", artifactId: TRAILER }] }, "which takes it into this production");
      await choose(screen, "here");
      assert.deepEqual(files(screen), keys(OWN, FOR_SCENE, SONG, PLACED));
    } finally {
      await close(screen);
    }
  });
});

const PERFORMANCE = "pf_01J8E0000000000000000000P1", PERFORMANCE_HASH = `sha256:${"1".repeat(64)}`;
function stateWithPerformance() {
  const state = stateWithBells(), production = state.world!.productions[0]!;
  const scene = production.scenes.find(value => value.id === "sc_04")!, shot = orderedShots(scene).find(value => value.id === "sh_12")!;
  const target = { productionId: production.meta.id, sceneId: scene.id, sceneVersion: scene.version - 1, shotId: shot.id,
    speakerSheetId: shot.audio!.speaker!, authoredTextHash: `sha256:${createHash("sha256").update(shot.audio!.line!).digest("hex")}` };
  production.performances = [{ id: PERFORMANCE, kind: "generated-tts", target, authoredText: shot.audio!.line,
    file: `sha256-${"1".repeat(64)}.wav`, createdAt: "2026-09-09T10:00:00.000Z",
    provenance: { outputHash: PERFORMANCE_HASH, outputTechnical: { durationSec: 2 } } }] as never;
  production.performanceReview = { reviews: [{ performanceId: PERFORMANCE, decision: "accept" }],
    selections: { "sc_04/sh_12/legacy": { performanceId: PERFORMANCE, target } }, reviewHash: null, selectionHash: null } as never;
  if (production.timeline?.status !== "ready") throw new Error("fixture timeline");
  production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, [
    { kind: "add-track", trackId: "tr_performance", trackKind: "dialogue", name: "Dialogue" },
    { kind: "place", trackId: "tr_performance", clip: { id: "cl_performance", startFrame: 48, durationFrames: 48, sourceInFrames: 0,
      source: { kind: "performance", performanceId: PERFORMANCE, shotId: shot.id, sourceHash: PERFORMANCE_HASH, leadInSec: 0, label: "Selected dialogue", timing: DialogueTimingIntentSchema.parse({}) } } },
  ]);
  return state;
}
async function settleWording() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); }); }
const lineRow = (screen: Mounted) => screen.container.querySelector<HTMLElement>('[data-library-item="line:sh_12"]')!;

describe("Library saved performances (#2100)", () => {
  it("opens the reviewed reading on Audio and never follows a replacement (#3828)", async () => {
    const state = stateWithPerformance(), world = state.world!, production = world.productions[0]!;
    const saved = production.timeline;
    assert.ok(saved?.status === "ready");
    production.meta.kind = "film";
    saved.hash = "saved-cut";
    const timeline = saved.timeline;
    const clip = timeline.tracks.find(track => track.id === "tr_performance")!.clips[0]!;
    assert.ok(clip.source.kind === "performance");
    clip.source.label = "Performance " + PERFORMANCE;
    clip.source.leadInSec = .15;
    clip.startFrame = 4;
    const request = { filter: "audio" as const, serial: 1, reading: structuredClone(clip) };
    const sent: ClientMessage[] = [];
    __setStateForTest(state);
    __setBridgeForTest(bridge(sent));
    const container = document.createElement("div"), root = createRoot(container);
    const focus = dom.HTMLElement.prototype.focus;
    const focused: HTMLElement[] = [];
    dom.HTMLElement.prototype.focus = function () { focused.push(this); };
    const render = () => act(async () => root.render(<MemoryRouter>
      <ArtifactPanel worldId={world.meta.worldId} slug={world.meta.slug} production={production} timeline={timeline}
        artifacts={[]} sheets={world.sheets} playheadFrame={3} usedArtifactIds={new Set()} usedShotIds={new Set()}
        library={timeline.library} linkName={link => link} fileKinds={null} pendingImports={[]} onDismissImport={() => {}}
        onOpenPicker={null} onAddLine={() => {}} onAddArtifact={null} onPlaceAtPlayhead={null} onOverlayArtifact={null}
        onRemoveFromLibrary={null} onImport={null} onAddShot={null} onLocate={() => {}} filterRequest={request}
        open onClose={() => {}} panelRef={{ current: null }} />
    </MemoryRouter>));
    try {
      await render();
      await settleWording();
      const screen = { container, root, sent };
      assert.equal(rowButton(screen, "line:sh_12").getAttribute("aria-pressed"), "true");
      assert.ok(action(screen, "Review timing"));
      assert.equal(focused.at(-1), action(screen, "Review timing"));
      await act(async () => action(screen, "Review timing")!.click());
      assert.match(lineRow(screen).textContent!, /Cut frames 3–51/);
      assert.ok(action(screen, "Move reading on Cut")!.disabled);
      await typeInto(lineRow(screen).querySelector<HTMLInputElement>('input[type="number"]')!, "0.25");
      assert.match(lineRow(screen).textContent!, /Cut frames 3–51 to 6–53/);
      await act(async () => action(screen, "Cancel")!.click());
      clip.source.sourceHash = "sha256:" + "2".repeat(64);
      await render();
      assert.equal(container.querySelector(".fy-artrow--picked"), null);
      assert.equal(action(screen, "Review timing"), null);
      assert.deepEqual(sent, []);
    } finally {
      dom.HTMLElement.prototype.focus = focus;
      await act(async () => root.unmount());
    }
  });

  it("names the placed recording in Dialogue and the Inspector after the script changes (#3820)", async () => {
    const state = stateWithPerformance(), world = state.world!, production = world.productions[0]!;
    const read = production.performances[0]!;
    if (read.kind !== "generated-tts" || production.timeline?.status !== "ready") throw new Error("fixture recording");
    const timeline = production.timeline.timeline;
    const clip = timeline.tracks.find(track => track.id === "tr_performance")!.clips[0]!;
    const source = clip.source;
    if (source.kind !== "performance") throw new Error("fixture clip");
    const labels = () => dialogueLabels(timeline, production, world.sheets);
    assert.equal(labels().has(clip.id), false, "keep a custom name");
    source.label = "Performance " + read.id;
    const original = read.provenance.outputHash;
    source.sourceHash = "sha256:" + "2".repeat(64);
    assert.equal(labels().has(clip.id), false, "never name a different recording");
    source.sourceHash = original;
    const speaker = world.sheets.find(sheet => sheet.id === read.target.speakerSheetId)?.name ?? read.target.speakerSheetId;
    const expected = speaker + " · " + read.authoredText;
    const shot = orderedShots(production.scenes.find(value => value.id === "sc_04")!).find(value => value.id === read.target.shotId)!;
    shot.audio!.line = "A rewrite for tomorrow.";
    const saved = structuredClone(timeline);
    const screen = await mount(state, "?library=audio");
    try {
      await settleWording();
      const button = screen.container.querySelector<HTMLButtonElement>('[data-clip="cl_performance"]')!;
      assert.equal(button.querySelector(".fy-typedclip__name")?.textContent, expected);
      assert.ok(button.getAttribute("aria-label")?.startsWith(expected + ", "));
      await act(async () => button.click());
      assert.equal(screen.container.querySelector(".fy-cutinspect h2")?.textContent, expected);
      assert.ok(screen.container.querySelector(".fy-cutinspect")?.textContent?.includes(read.id));
      assert.deepEqual(timeline, saved);
      assert.equal(commandsSent(screen).length, 0);
    } finally { await close(screen); }
  });

  it("locates and places separate screenplay lines with the same words and speaker on one shot (#3820)", async () => {
    const state = stateWithPerformance(), production = state.world!.productions[0]!;
    const scene = production.scenes.find(value => value.id === "sc_04")!;
    const shot = orderedShots(scene).find(value => value.id === "sh_12")!;
    const first = production.performances[0]!;
    const second = structuredClone(first);
    second.id = "pf_01J8E0000000000000000000P2";
    first.target.blockId = "blk_first";
    second.target.blockId = "blk_again";
    production.performances.push(second);
    const review = production.performanceReview;
    review.reviews.push({ ...review.reviews[0]!, performanceId: second.id, target: second.target });
    const original = review.selections["sc_04/sh_12/legacy"]!;
    review.selections = Object.fromEntries([first, second].map(read => [
      "sc_04/sh_12/" + read.target.blockId, { ...original, performanceId: read.id, target: read.target },
    ]));
    scene.script = { blocks: [first, second].map(read => ({ id: read.target.blockId!, kind: "dialogue",
      speaker: read.target.speakerSheetId, text: shot.audio!.line! })) };
    shot.covers = scene.script.blocks.map(block => ({ blockId: block.id, textDigest: first.target.authoredTextHash }));
    delete shot.audio;
    if (production.timeline?.status !== "ready") throw new Error("fixture timeline");
    production.timeline.timeline.tracks.find(track => track.id === "tr_performance")!.clips[0]!.startFrame = 0;
    production.timeline.hash = "saved-cut";
    review.selectionHash = "selected-source";
    const screen = await mount(state, "?library=audio");
    try {
      await settleWording();
      assert.deepEqual(rows(screen).filter(key => key.startsWith("line:")), ["line:sh_12:blk_first", "line:sh_12:blk_again"]);
      await act(async () => rowButton(screen, "line:sh_12:blk_first").click());
      assert.ok(action(screen, "Locate in timeline"));
      await act(async () => rowButton(screen, "line:sh_12:blk_again").click());
      const row = screen.container.querySelector<HTMLElement>('[data-library-item="line:sh_12:blk_again"]')!;
      assert.match(row.textContent!, /Line 2/);
      await act(async () => action(screen, "Review placement")!.click());
      assert.match(row.textContent!, /Cut frames 0–47 · Dialogue already plays here/);
      assert.ok(action(screen, "Place selected read")!.disabled);
      await typeInto(row.querySelector<HTMLInputElement>('input[type="number"]')!, "2");
      await act(async () => action(screen, "Place selected read")!.click());
      const messages = screen.sent.filter(message => message.kind === "place-selected-performance");
      assert.deepEqual(messages.map(message => [message.performanceId, message.leadInSec]), [[second.id, 2]]);
    } finally { await close(screen); }
  });

  it("reviews a cue move without losing Locate, changing the recording or replacing an edited clip (#3820)", async () => {
    for (const edited of [false, true]) {
      const state = stateWithPerformance(), production = state.world!.productions[0]!;
      const saved = production.timeline;
      if (saved?.status !== "ready") throw new Error("fixture timeline");
      production.meta.kind = "film";
      saved.hash = "saved-cut";
      const lane = saved.timeline.tracks.find(track => track.id === "tr_performance")!;
      const clip = lane.clips[0]!;
      assert.ok(clip.source.kind === "performance");
      clip.source.label = "Performance " + PERFORMANCE;
      clip.source.leadInSec = .25;
      clip.startFrame = 6;
      if (edited) clip.gainDb = -3;
      lane.clips.push({ id: "cl_bell", startFrame: 60, durationFrames: 6, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: BELLS, label: "Bell" }, role: "ambience" });
      const before = structuredClone(saved.timeline);
      const screen = await mount(state, "?library=audio");
      try {
        await settleWording();
        await act(async () => rowButton(screen, "line:sh_12").click());
        assert.ok(action(screen, "Locate in timeline"));
        const open = () => act(async () => action(screen, "Review timing")!.click());
        const sent = () => screen.sent.filter(message => message.kind === "place-selected-performance");
        await open();
        assert.ok(action(screen, "Move reading on Cut")!.disabled);
        const lead = () => lineRow(screen).querySelector<HTMLInputElement>('input[type="number"]')!;
        if (edited) {
          assert.match(lineRow(screen).textContent!, /Review the existing edit/);
          assert.deepEqual(sent(), []);
          continue;
        }
        assert.equal(lead().value, "0.25");
        await typeInto(lead(), String(.5 + 1 / 48000));
        assert.match(lineRow(screen).textContent!, /another clip on this lane/);
        assert.ok(action(screen, "Move reading on Cut")!.disabled);
        await typeInto(lead(), "0.5");
        assert.match(lineRow(screen).textContent!, /Cut frames 6–53.*12–59/);
        await act(async () => action(screen, "Cancel")!.click());
        assert.deepEqual(sent(), []);
        await open();
        assert.equal(lead().value, "0.25");
        await typeInto(lead(), "0.5");
        const move = action(screen, "Move reading on Cut")!;
        await act(async () => { move.click(); move.click(); });
        assert.deepEqual(sent().map(m => [m.performanceId, m.leadInSec, m.expectedTimelineHash]), [[PERFORMANCE, .5, "saved-cut"]]);
        assert.deepEqual(saved.timeline, before);
      } finally { await close(screen); }
    }
  });

  it("reviews both sides of an approved overlap and sends one placement only for the intact pair (#3820)", async () => {
    for (const edit of ["none", "reply", "mix", "wording", "link", "collision"]) {
      const state = stateWithPerformance(), production = state.world!.productions[0]!;
      const saved = production.timeline, first = production.performances[0]!;
      if (saved?.status !== "ready" || first.kind !== "generated-tts") throw new Error("fixture");
      production.meta.kind = "film";
      saved.hash = "paired-cut";
      const shot = orderedShots(production.scenes.find(scene => scene.id === "sc_04")!).find(item => item.id === "sh_13")!;
      const text = "I hear it too.";
      shot.audio = { kind: "dialogue", speaker: "maren-kest", line: edit === "wording" ? "New words" : text };
      const target = { ...first.target, shotId: shot.id, authoredTextHash: "sha256:" + createHash("sha256").update(text).digest("hex") };
      const id = "pf_01J8E0000000000000000000P2";
      production.performances.push({ ...first, id, target, authoredText: text });
      const review = production.performanceReview;
      review.reviews.push({ ...review.reviews[0]!, performanceId: id });
      review.selections["sc_04/sh_13/legacy"] = { ...review.selections["sc_04/sh_12/legacy"]!, performanceId: id, target };
      const clip = saved.timeline.tracks.find(track => track.id === "tr_performance")!.clips[0]!;
      assert.ok(clip.source.kind === "performance");
      clip.source.label = "Performance " + PERFORMANCE;
      clip.source.timing.overflow = { mode: "overlap", withShotId: "sh_13" };
      clip.source.leadInSec = 2.5;
      clip.startFrame = 60;
      const timing = DialogueTimingIntentSchema.parse({});
      if (edit !== "link") timing.overflow = { mode: "overlap", withShotId: "sh_12" };
      saved.timeline = applyTimelineCommands(saved.timeline, [
        { kind: "add-track", trackId: "tr_reply", trackKind: "dialogue", name: "Reply" },
        { kind: "place", trackId: "tr_reply", clip: { id: "cl_reply", startFrame: 102, durationFrames: 48, sourceInFrames: 0,
          source: { ...clip.source, performanceId: id, shotId: shot.id, label: "Performance " + id, leadInSec: .25, timing } } },
      ]);
      const reply = saved.timeline.tracks.find(track => track.id === "tr_reply")!;
      if (edit === "mix") reply.clips[0]!.gainDb = -3;
      if (edit === "collision") reply.clips.push({ id: "cl_bell", startFrame: 154, durationFrames: 6, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: BELLS, label: "Bell" }, role: "ambience" });
      const before = structuredClone(saved.timeline);
      const screen = await mount(state, "?library=audio");
      try {
        await settleWording();
        const row = edit === "reply" ? "line:sh_13" : "line:sh_12";
        await act(async () => rowButton(screen, row).click());
        const open = () => act(async () => action(screen, "Review timing")!.click());
        const lead = () => screen.container.querySelector<HTMLInputElement>(`[data-library-item="${row}"] input[type="number"]`)!;
        const sent = () => screen.sent.filter(item => item.kind === "place-selected-performance");
        await open();
        await typeInto(lead(), edit === "reply" ? "-0.25" : "2.75");
        assert.equal(!!action(screen, "Move reading on Cut"), false);
        const move = () => action(screen, "Move both readings on Cut")!;
        if (edit === "reply") {
          assert.match(screen.container.textContent!, /102–149.*90–137.*60–107.*48–95/);
          await act(async () => move().click());
          assert.deepEqual(sent().map(m => [m.performanceId, m.leadInSec, m.partner?.performanceId, m.partner?.leadInSec]),
            [[id, -.25, PERFORMANCE, 2]]);
          continue;
        }
        if (edit !== "none") {
          assert.ok(move().disabled, edit);
          assert.deepEqual(sent(), []);
          continue;
        }
        assert.match(lineRow(screen).textContent!, /60–107.*66–113.*I hear it too.*102–149.*108–155/);
        await act(async () => action(screen, "Cancel")!.click());
        assert.deepEqual(sent(), []);
        await open();
        assert.ok(move().disabled);
        await typeInto(lead(), "2.75");
        await act(async () => { move().click(); move().click(); });
        assert.deepEqual(sent().map(m => [m.performanceId, m.leadInSec, m.timing.overflow, m.partner]), [
          [PERFORMANCE, 2.75, clip.source.timing.overflow, { performanceId: id, leadInSec: .5, timing }],
        ]);
        assert.deepEqual(saved.timeline, before);
      } finally { await close(screen); }
    }
  });

  it("reviews replacing one whole reading at its original start and leaves edited clips alone (#3820)", async () => {
    for (const edit of ["trim", "gain", "overlap", "collision", "unchecked", "checked take", "none", "exact"]) {
      const state = stateWithPerformance(), production = state.world!.productions[0]!;
      const saved = production.timeline, original = production.performances[0]!;
      if (saved?.status !== "ready" || original.kind !== "generated-tts") throw new Error("fixture timeline");
      const lane = saved.timeline.tracks.find(track => track.id === "tr_performance")!;
      const clip = lane.clips[0]!;
      if (clip.source.kind !== "performance") throw new Error("fixture dialogue");
      clip.source.label = "Performance " + original.id;
      clip.source.leadInSec = .25;
      clip.startFrame = 6;
      if (edit === "trim") clip.durationFrames--;
      if (edit === "gain") clip.gainDb = -3;
      if (edit === "checked take") clip.source.takeSound = { takeId: "tk_01J8F0000000000000000000B2", sourceHash: original.provenance.outputHash, offsetSec: 0 };
      if (edit === "overlap") clip.source.timing.overflow = { mode: "overlap", withShotId: "sh_13" };
      const atBell = edit === "collision" || edit === "exact";
      if (atBell) lane.clips.push({ id: "cl_bell", startFrame: 56, durationFrames: 6, sourceInFrames: 0,
        source: { kind: "artifact", artifactId: state.world!.artifacts[0]!.id, label: "Bell" }, role: "ambience" });
      const hash = "sha256:" + "2".repeat(64);
      const next = { ...original, id: "pf_01J8E0000000000000000000P2",
        provenance: { ...original.provenance, outputHash: hash,
          outputTechnical: { ...original.provenance.outputTechnical, durationSec: atBell ? (edit === "exact" ? 100000 : 100001) / 48000 : 1.5 } },
        transcript: edit === "unchecked" ? undefined : { status: "compared" as const, audioHash: hash, targetTextHash: original.target.authoredTextHash,
          observedText: original.authoredText, result: "exact" as const, differences: [], boundaryAlignment: "unavailable" as const,
          transcriber: { id: "test", version: "1", normalizationVersion: 1 } } };
      production.performances.push(next);
      const review = production.performanceReview;
      review.reviews.push({ ...review.reviews[0]!, performanceId: next.id });
      review.selections["sc_04/sh_12/legacy"]!.performanceId = next.id;
      review.selectionHash = "new-selection";
      saved.hash = "saved-cut";
      const screen = await mount(state, "?library=audio");
      try {
        await settleWording();
        await act(async () => rowButton(screen, "line:sh_12").click());
        await act(async () => action(screen, "Review placement")!.click());
        const sent = () => screen.sent.filter(message => message.kind === "place-selected-performance");
        assert.deepEqual(sent(), []);
        if (edit !== "none" && edit !== "exact") {
          assert.match(lineRow(screen).textContent!, edit === "collision" ? /another clip on this lane/ :
            edit === "unchecked" ? /Check the selected reading/ : /Review the existing edit/);
          assert.ok(action(screen, "Replace reading on Cut")!.disabled);
          assert.equal(lineRow(screen).querySelector('input[type="number"]'), null);
          continue;
        }
        assert.match(lineRow(screen).textContent!, edit === "exact" ? /Cut frames 6–53.*6–55/ : /Cut frames 6–53.*6–41/);
        await act(async () => action(screen, "Cancel")!.click());
        assert.deepEqual(sent(), []);
        await act(async () => action(screen, "Review placement")!.click());
        await act(async () => action(screen, "Replace reading on Cut")!.click());
        assert.deepEqual(sent().map(m => [m.performanceId, m.leadInSec, m.expectedTimelineHash, m.expectedSelectionHash]),
          [[next.id, .25, "saved-cut", "new-selection"]]);
      } finally { await close(screen); }
    }
  });

  it("previews a reply on the previous picture without moving either picture (#3820)", async () => {
    const state = stateWithPerformance(), production = state.world!.productions[0]!;
    const saved = production.timeline;
    if (saved?.status !== "ready") throw new Error("fixture timeline");
    saved.timeline = applyTimelineCommands(saved.timeline, [{ kind: "delete", clipId: "cl_performance" }]);
    const shots = saved.timeline.tracks.flatMap(track => track.clips).filter(clip => clip.source.kind === "shot");
    const first = shots.find(clip => clip.source.kind === "shot" && clip.source.shotId === "sh_12")!;
    const other = shots.find(clip => clip.source.kind === "shot" && clip.source.shotId === "sh_13")!;
    [first.source, other.source] = [other.source, first.source];
    const before = structuredClone(saved.timeline);
    saved.hash = "saved-cut";
    const screen = await mount(state, "?library=audio");
    try {
      await settleWording();
      await act(async () => rowButton(screen, "line:sh_12").click());
      await act(async () => action(screen, "Review placement")!.click());
      const row = lineRow(screen);
      assert.match(row.textContent!, /negative lead-in/);
      const lead = row.querySelector<HTMLInputElement>('input[type="number"]')!;
      await typeInto(lead, "-300");
      assert.ok(action(screen, "Place selected read")!.disabled);
      await typeInto(lead, "-0.25");
      assert.match(row.textContent!, /0.25s before the shot.*after Undo/);
      assert.ok(row.textContent!.includes("Cut frame " + (other.startFrame - saved.timeline.frameRate / 4)));
      await act(async () => action(screen, "Place selected read")!.click());
      const sent = screen.sent.filter(message => message.kind === "place-selected-performance");
      assert.deepEqual(sent.map(message => [message.performanceId, message.leadInSec]), [[PERFORMANCE, -.25]]);
      assert.deepEqual(saved.timeline, before);
    } finally { await close(screen); }
  });

  it("reviews a measured read at its Picture slot and sends the selected source once (#3822)", async () => {
    const state = stateWithPerformance(), production = state.world!.productions[0]!;
    const saved = production.timeline;
    if (saved?.status !== "ready") throw new Error("fixture timeline");
    saved.timeline = applyTimelineCommands(saved.timeline, [{ kind: "delete", clipId: "cl_performance" }]);
    saved.hash = "saved-cut";
    production.performanceReview.selectionHash = "selected-source";
    const screen = await mount(state, "?library=audio");
    try {
      await settleWording();
      await act(async () => rowButton(screen, "line:sh_12").click());
      await act(async () => action(screen, "Review placement")!.click());
      assert.match(lineRow(screen).textContent!, /Cut frame \d+ · 2\.000s/);
      const lead = lineRow(screen).querySelector<HTMLInputElement>('input[type="number"]')!;
      await typeInto(lead, "300");
      assert.ok(action(screen, "Place selected read")!.disabled);
      const from = saved.timeline.frameRate * 300;
      assert.ok(lineRow(screen).textContent!.includes(`Cut frames ${from}–${from + saved.timeline.frameRate * 2 - 1}`));
      assert.match(lineRow(screen).textContent!, /extend Picture/);
      await act(async () => action(screen, "Cancel")!.click());
      assert.equal(screen.sent.some(message => message.kind === "place-selected-performance"), false);
      await act(async () => action(screen, "Review placement")!.click());
      await typeInto(lineRow(screen).querySelector<HTMLInputElement>('input[type="number"]')!, "0.125");
      const confirm = action(screen, "Place selected read")!;
      await act(async () => { confirm.click(); confirm.click(); });
      const messages = screen.sent.filter(message => message.kind === "place-selected-performance");
      assert.equal(messages.length, 1);
      assert.deepEqual(messages[0], { kind: "place-selected-performance", requestId: messages[0]!.requestId,
        worldId: state.world!.meta.worldId, productionId: production.meta.id, performanceId: PERFORMANCE,
        expectedTimelineRevision: saved.timeline.revision, expectedTimelineHash: saved.hash, expectedSelectionHash: "selected-source",
        timing: DialogueTimingIntentSchema.parse({}), leadInSec: 0.125 });
      assert.equal(commandsSent(screen).length, 0);
    } finally { await close(screen); }
  });

  it("reviews an unbroken read over the reaction cut and refuses a collision (#3820, #3822)", async () => {
    const state = stateWithPerformance(), production = state.world!.productions[0]!;
    const saved = production.timeline;
    if (saved?.status !== "ready") throw new Error("fixture timeline");
    production.meta.kind = "film";
    saved.hash = "saved-cut";
    const timeline = saved.timeline;
    const first = timeline.tracks.find(track => track.kind === "picture")!.clips.find(clip =>
      clip.source.kind === "shot" && clip.source.shotId === "sh_12")!;
    const length = first.durationFrames / timeline.frameRate;
    production.performances[0]!.provenance.outputTechnical.durationSec = length + 0.5;
    const other = timeline.tracks.find(track => track.id === "tr_performance")!.clips[0]!;
    other.source = { kind: "artifact", artifactId: BELLS, label: "Reply" };
    other.role = "dialogue";
    other.startFrame = first.startFrame + first.durationFrames + timeline.frameRate;
    timeline.tracks.push({ id: "tr_alternate", name: "Alternate", kind: "dialogue", muted: true, order: 8,
      clips: [{ ...other, id: "cl_alternate", startFrame: first.startFrame + first.durationFrames }] });
    const screen = await mount(state, "?library=audio");
    try {
      await settleWording();
      await act(async () => rowButton(screen, "line:sh_12").click());
      await act(async () => action(screen, "Review placement")!.click());
      assert.match(lineRow(screen).textContent!, /Continues across Picture/);
      const lead = lineRow(screen).querySelector<HTMLInputElement>('input[type="number"]')!;
      await typeInto(lead, "0.75");
      assert.match(lineRow(screen).textContent!, /Dialogue already plays/);
      assert.ok(action(screen, "Place selected read")!.disabled);
      await typeInto(lead, "0");
      await act(async () => action(screen, "Place selected read")!.click());
      const placement = screen.sent.find(message => message.kind === "place-selected-performance");
      assert.deepEqual(placement?.timing.overflow, { mode: "across-cuts" });
    } finally { await close(screen); }
  });

  it("keeps a different performance on the shot and refuses to replace it from the Library (#3822)", async () => {
    const state = stateWithPerformance(), saved = state.world!.productions[0]!.timeline;
    if (saved?.status !== "ready") throw new Error("fixture timeline");
    saved.hash = "saved-cut";
    const source = saved.timeline.tracks.find(track => track.id === "tr_performance")!.clips[0]!.source;
    if (source.kind !== "performance") throw new Error("fixture performance");
    source.performanceId = "pf_01J8E0000000000000000000P2";
    const screen = await mount(state, "?library=audio");
    try {
      await settleWording();
      await act(async () => rowButton(screen, "line:sh_12").click());
      await act(async () => action(screen, "Review placement")!.click());
      assert.match(lineRow(screen).textContent!, /already has a performance/);
      assert.ok(action(screen, "Place selected read")!.disabled);
      assert.equal(screen.sent.some(message => message.kind === "place-selected-performance"), false);
    } finally { await close(screen); }
  });

  it("shows the selected read across unrelated scene versions and locates its exact timeline source without writing", async () => {
    const state = stateWithPerformance(), screen = await mount(state, "?library=audio");
    try {
      await settleWording(); const row = lineRow(screen);
      assert.equal(row.querySelector(".fy-artrow__status")?.textContent, "selected read");
      assert.ok(row.querySelector('[aria-label="In the cut"]'));
      assert.equal(row.querySelector(".fy-artrow__voice")?.textContent, "Open scene");
      await act(async () => rowButton(screen, "line:sh_12").click());
      assert.equal(action(screen, "Add to timeline"), null, "a selected performance must not place a legacy take");
      assert.equal(action(screen, "Review placement"), null, "a placed read remains a Locate action");
      await act(async () => action(screen, "Locate in timeline")!.click());
      assert.equal(screen.container.querySelector('[data-clip][aria-pressed="true"]')?.getAttribute("data-clip"), "cl_performance");
      assert.equal(commandsSent(screen).length, 0, "Locate is read-only");
      await act(async () => (row.querySelector(".fy-artrow__voice") as HTMLButtonElement).click());
      assert.match(screen.container.querySelector("[data-scene-destination]")!.textContent!, /scenes\/sc_04\?shot=sh_12$/);
      assert.equal(screen.sent.some(message => message.kind === "voice-line" || message.kind === "generate-performance"), false);
    } finally { await close(screen); }
  });
  it("keeps a saved read visible after selection is cleared and distinguishes review and wording states", async () => {
    for (const [change, expected] of [
      [(s: ClientState) => { s.world!.productions[0]!.performanceReview.selections = {}; }, "saved read"],
      [(s: ClientState) => { s.world!.productions[0]!.performanceReview.reviews = []; }, "needs review"],
      [(s: ClientState) => { s.world!.productions[0]!.performanceReview.reviews[0]!.decision = "reject"; }, "rejected read"],
      [(s: ClientState) => { orderedShots(s.world!.productions[0]!.scenes.find(v => v.id === "sc_04")!).find(v => v.id === "sh_12")!.audio!.line = "Changed authored line"; }, "earlier read"],
      [(s: ClientState) => { s.world!.productions[0]!.performances = []; }, "read unavailable"],
    ] as const) {
      const state = stateWithPerformance(); change(state); const screen = await mount(state, "?library=audio");
      try { await settleWording(); assert.equal(lineRow(screen).querySelector(".fy-artrow__status")?.textContent, expected); assert.equal(lineRow(screen).querySelector(".fy-artrow__voice")?.textContent, "Open scene"); }
      finally { await close(screen); }
    }
  });
  it("does not mark another hash or shot's placement as this selected read's use", async () => {
    for (const field of ["sourceHash", "shotId"] as const) {
      const state = stateWithPerformance(), timeline = state.world!.productions[0]!.timeline;
      if (timeline?.status !== "ready") throw new Error("fixture timeline");
      const source = timeline.timeline.tracks.find(t => t.id === "tr_performance")!.clips[0]!.source;
      if (source.kind !== "performance") throw new Error("fixture performance");
      source[field] = field === "sourceHash" ? `sha256:${"2".repeat(64)}` : "sh_13";
      const screen = await mount(state, "?library=audio");
      try { await settleWording(); assert.equal(lineRow(screen).querySelector('[aria-label="In the cut"]'), null); await act(async () => rowButton(screen, "line:sh_12").click()); assert.equal(action(screen, "Locate in timeline"), null); }
      finally { await close(screen); }
    }
  });
  it("preserves the legacy voice-take path when no modern read belongs to the line", async () => {
    const state = stateWithBells(), production = state.world!.productions[0]!;
    production.takes.push({ id: "tk_legacy", kind: "voice", coversShots: ["sh_12"], media: "voice.wav", completedAt: "2026-09-09T10:00:00.000Z" } as never);
    const screen = await mount(state, "?library=audio");
    try { assert.equal(lineRow(screen).querySelector(".fy-artrow__status")?.textContent, "read"); assert.equal(lineRow(screen).querySelector(".fy-artrow__voice")?.textContent, "Again"); await act(async () => rowButton(screen, "line:sh_12").click()); assert.ok(action(screen, "Add to timeline")); }
    finally { await close(screen); }
  });
});
