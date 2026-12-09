import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import type { ClientState } from "@arke-studio/contracts";
import { episodeThumbnailPath } from "../src/screens/production-episode-picker.js";
import { filterTakeEpisodes } from "../src/screens/production-episode-picker.js";
import { GenerateScreen } from "../src/screens/production-generate.js";
import { ProductionDashboardScreen } from "../src/screens/production-dashboard.js";
import { takeMediaView } from "../src/lib/take-presentation.js";
import { __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";

/**
 * Generate · review the takes (design turn 102c) — the takes are the front of the workspace,
 * watched side by side, and the marks on them tell no lies.
 *
 * Every case here is one the first cut got wrong, found by driving or by review 2026-08-22:
 * the address's shot ignored, a ✓ guessed onto a take nobody accepted, chips flattened across
 * scenes so two read "Shot 1", a second scene unreachable, and a foot with nothing to press.
 */

const GENERATE = `/w/${FIXTURE_WORLD_ID}/p/saltlight/generate`;
const ROUTE = "/w/:worldId/p/:prodId/generate";

function render(state: ClientState, path: string): string {
  __setStateForTest(state);
  try {
    return renderToString(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={ROUTE} element={<GenerateScreen />} />
        </Routes>
      </MemoryRouter>,
    ).replace(/<!-- -->/g, "");
  } finally {
    __setStateForTest(FIXTURE_STATE);
  }
}

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), {
  pause() {},
  play: () => Promise.resolve(),
});
Object.assign(dom.HTMLElement.prototype, { scrollIntoView() {} });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: (time: number) => void) => setTimeout(() => callback(0), 0),
  cancelAnimationFrame: clearTimeout,
});

interface Mounted {
  container: HTMLElement;
  root: Root;
}

const open: Mounted[] = [];

async function mount(state: ClientState, path = GENERATE): Promise<Mounted> {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    __setStateForTest(state);
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={ROUTE} element={<GenerateScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  });
  const mounted = { container, root };
  open.push(mounted);
  return mounted;
}

afterEach(async () => {
  for (const mounted of open.splice(0)) {
    await act(async () => mounted.root.unmount());
    mounted.container.remove();
  }
  dom.document.body.replaceChildren();
  __setStateForTest(FIXTURE_STATE);
});

type Production = NonNullable<ClientState["world"]>["productions"][number];

function withSaltlight(mutate: (p: Production) => Production): ClientState {
  const world = FIXTURE_STATE.world!;
  return {
    ...FIXTURE_STATE,
    world: {
      ...world,
      productions: world.productions.map((p) => (p.meta.id === "saltlight" ? mutate(p) : p)),
    },
  };
}

function withSecondScene(p: Production): Production {
  return {
    ...p,
    sceneFiles: { ...p.sceneFiles, sc_05: "05-the-lamps-hold" },
    scenes: [
      ...p.scenes,
      {
        id: "sc_05",
        number: 5,
        slug: "the-lamps-hold",
        title: "The lamps hold",
        status: "draft",
        version: 1,
        shots: [{ id: "sh_20", number: 20, title: "The lamps hold", description: "They hold." }],
      },
    ],
  };
}

function episodicState(count = 2): ClientState {
  return withSaltlight((production) => {
    const withScenes = withSecondScene(production);
    const episodes = Array.from({ length: count }, (_, index) => {
      const order = index + 1;
      return {
        id: `ep_${String(order).padStart(3, "0")}`,
        version: 1,
        order,
        title: order === 1 ? "First" : order === 2 ? "Second" : order === 80 ? "Finale Run" : `Chapter ${order}`,
        scenes: order === 1 ? ["sc_04"] : order === 2 ? ["sc_05"] : [],
      };
    });
    return {
      ...withScenes,
      meta: { ...withScenes.meta, kind: "series" },
      episodes,
      episodeFiles: Object.fromEntries(episodes.map((episode) => [episode.id, `${episode.order}-${episode.title}`])),
    };
  });
}

function unassignedState(withAssignedEmptyScene = false): ClientState {
  return withSaltlight((production) => {
    const withScenes = withSecondScene(production);
    return {
      ...withScenes,
      meta: { ...withScenes.meta, kind: "series" },
      scenes: withAssignedEmptyScene
        ? withScenes.scenes.map((scene) => scene.id === "sc_04" ? { ...scene, shots: [] } : scene)
        : withScenes.scenes,
      episodes: [{
        id: "ep_empty",
        version: 1,
        order: 1,
        title: "Episode 01",
        scenes: withAssignedEmptyScene ? ["sc_04"] : [],
      }],
      episodeFiles: { ep_empty: "01-episode-01" },
    };
  });
}

function withVideoChallenger(p: Production): Production {
  const source = p.takes.find((take) => take.id === "tk_01J8F0000000000000000000B2")!;
  return {
    ...p,
    takes: [
      ...p.takes,
      {
        ...source,
        id: "tk_01J8F0000000000000000000C4",
        jobId: "jb_01J8E0000000000000000000C4",
        media: "challenger.mp4",
      },
    ],
  };
}

function withPassSegment(p: Production): Production {
  const source = p.takes.find((take) => take.id === "tk_01J8F0000000000000000000B2")!;
  const pass = {
    ...source,
    id: "tk_01J8F0000000000000000000P1",
    jobId: "jb_01J8E0000000000000000000P1",
    coversShots: ["sh_12", "sh_13"],
    media: "whole-scene.mp4",
  };
  return {
    ...p,
    takes: [
      ...p.takes,
      pass,
      {
        ...source,
        id: "tk_01J8F0000000000000000000S1",
        jobId: "jb_01J8E0000000000000000000S1",
        coversShots: ["sh_13"],
        media: undefined,
        segment: { passTakeId: pass.id, inSec: 4, outSec: 9 },
      },
    ],
  };
}

describe("the takes, watched (turn 102c)", () => {
  for (const width of [1440, 390]) {
    it(`reviews the dashboard's exact candidate and supports Back at ${width}px`, async () => {
      const previous = dom.window.matchMedia;
      Object.assign(dom.window, { matchMedia: (query: string) => ({ matches: width === 390 && query.startsWith("(max-width:") }) });
      const state = withSaltlight((p) => {
        const [accepted, challenger] = p.takes;
        return { ...p,
          takes: [accepted!, { ...accepted!, id: "older", coversShots: ["sh_13"] }, { ...challenger!, coversShots: ["sh_13"], completedAt: "2026-12-01T00:00:00Z" }],
          reviews: [...p.reviews, { ...p.reviews[0]!, takeId: "older" }],
          selections: { ...p.selections, sh_13: { acceptedTakeId: "older", trimInSec: 0 } },
        };
      });
      const container = dom.document.createElement("div");
      dom.document.body.append(container);
      const root = createRoot(container);
      const Back = () => { const navigate = useNavigate(); return <button id="back" onClick={() => navigate(-1)}>Back</button>; };
      try {
        __setStateForTest(state);
        await act(async () => root.render(<MemoryRouter initialEntries={[GENERATE.replace(/\/generate$/, "")]}>
          <Back /><Routes>
            <Route path="/w/:worldId/p/:prodId" element={<ProductionDashboardScreen />} />
            <Route path={ROUTE} element={<GenerateScreen />} />
          </Routes>
        </MemoryRouter>));
        await act(async () => container.querySelector<HTMLElement>('[aria-label="Review shot 13"]')!.click());
        assert.equal(container.querySelector(".fy-take__pick[aria-pressed=true]")?.getAttribute("aria-label"), "Choose Take 2 for review");
        await act(async () => container.querySelector<HTMLElement>("#back")!.click());
        await act(async () => container.querySelector<HTMLElement>('[aria-label="Review shot 12"]')!.click());
        assert.equal(container.querySelector(".fy-take__pick[aria-pressed=true]")?.getAttribute("aria-label"), "Choose Take 1 for review");
      } finally {
        await act(async () => root.unmount());
        container.remove();
        dom.window.matchMedia = previous;
      }
    });
  }

  it("leaves decisions disabled when the linked take disappears and checks its scene", async () => {
    assert.match(render(FIXTURE_STATE, `${GENERATE}?scene=other&shot=sh_12&take=removed`), /Browse takes/);
    const { container } = await mount(FIXTURE_STATE, `${GENERATE}?scene=sc_04&shot=sh_12&take=removed`);
    assert.match(container.textContent!, /requested take is no longer available/);
    assert.equal(container.querySelector(".fy-take__pick[aria-pressed=true]"), null);
    assert.ok([...container.querySelectorAll(".fy-takes__verdict button")].every((button) => button.hasAttribute("disabled")));
    await act(async () => container.querySelector<HTMLButtonElement>(".fy-take__pick")!.click());
    assert.ok(container.querySelector(".fy-take__pick[aria-pressed=true]"));
  });
  it("opens on the takes with the accepted one marked, and the foot can act", () => {
    const html = render(FIXTURE_STATE, GENERATE);
    assert.ok(html.includes('data-screen="generate-workspace"'));
    assert.ok(html.includes("Take 1") && html.includes("Take 2"), "takes side by side");
    assert.ok(html.includes("✓ SELECTED"), "the accepted take is marked");
    assert.ok(html.includes("Open in generator"), "the workspace reaches the generation owner");
    assert.ok(html.includes("Accept take"), "and accept");
    assert.ok(html.includes("Reject"), "and teach");
    assert.ok(html.includes("Contact sheet"));
    assert.ok(!html.includes(">Advanced<"), "the generator has one entry");
    assert.ok(html.includes("<video"), "a clip is playable where it is reviewed");
    assert.ok(html.includes('aria-label="Play Take 1"'), "video has an accessible play control");
  });

  it("shows each take's duration and falls back to the shot's planned duration (#782)", () => {
    const state = withSaltlight((production) => ({
      ...production,
      takes: production.takes.map((take, index) => ({
        ...take,
        params: index === 0 ? { ...take.params, durationSec: 2.4583333333333335 } : take.params,
      })),
      selections: {},
    }));
    const page = parseHTML(render(state, GENERATE)).document;
    const labels = [...page.querySelectorAll(".fy-take__foot")].map((foot) => foot.textContent?.replace(/\s/g, ""));

    assert.deepEqual(labels, ["Take12.5s", "Take24s"]);
  });

  it("names contact-sheet frames by their shot and distinguishes the working frame from accepted history", () => {
    const state = withSaltlight((production) => ({
      ...production,
      takes: production.takes.map((take) => ({ ...take, kind: "frame", media: "fr_generated-step-0.png" })),
    }));
    const page = parseHTML(render(state, `${GENERATE}?view=stills`)).document;
    const cards = [...page.querySelectorAll(".fy-shotcard")];
    assert.ok(cards.length > 0);
    assert.ok(cards.every((card) => !card.querySelector(".fy-shotcard__title")!.textContent!.includes(".png")));
    const accepted = cards.find((card) => card.querySelector(".fy-contact-history li")?.textContent?.startsWith("Accepted"))!;
    assert.ok(accepted);
    const accept = accepted.querySelector(".fy-shotcard__actions button")!;
    assert.equal(accept.textContent, "Use frame");
    assert.equal(accept.hasAttribute("disabled"), false);
    const current = cards.find((card) => card !== accepted && card.textContent?.includes("Current frame"));
    assert.ok(current?.querySelector(".fy-shotcard__actions button")?.hasAttribute("disabled"));
    assert.equal(accepted.querySelector(".fy-shotcard__title")!.getAttribute("title"), "fr_generated-step-0.png");
  });

  it("plays video media with real controls while still frames remain pictures (#729)", async () => {
    const mounted = await mount(FIXTURE_STATE);
    const video = mounted.container.querySelector<HTMLVideoElement>(".fy-take video")!;
    assert.ok(video.getAttribute("src")?.endsWith("/productions/saltlight/takes/tk_01J8F0000000000000000000B2/clip.mp4"));
    assert.ok(video.getAttribute("poster")?.endsWith("/productions/saltlight/takes/tk_01J8F0000000000000000000B2/frame.png"));
    assert.equal(video.hasAttribute("controls"), false, "review cards use the designed transport");
    assert.equal(video.getAttribute("preload"), "metadata");
    assert.ok(video.getAttributeNames().some((name) => name.toLowerCase() === "playsinline"));
    assert.equal(video.hasAttribute("autoplay"), false, "opening Takes never starts sound");
    assert.equal(video.closest("button"), null, "media is separate from the selection control");

    const transport = mounted.container.querySelector<HTMLButtonElement>(".fy-take__play")!;
    let playing = false;
    Object.defineProperty(video, "paused", { get: () => !playing });
    video.play = async () => {
      playing = true;
      video.dispatchEvent(new dom.window.Event("play"));
    };
    video.pause = () => {
      playing = false;
      video.dispatchEvent(new dom.window.Event("pause"));
    };
    await act(async () => transport.click());
    assert.equal(playing, true);
    assert.equal(transport.getAttribute("aria-label"), "Pause Take 1");
    await act(async () => transport.click());
    assert.equal(playing, false);
    assert.equal(transport.getAttribute("aria-label"), "Play Take 1");
    await act(async () => transport.click());
    await act(async () => video.dispatchEvent(new dom.window.Event("ended")));
    assert.equal(transport.getAttribute("aria-label"), "Play Take 1", "completion restores replay");

    const cards = mounted.container.querySelectorAll<HTMLElement>(".fy-take");
    assert.equal(cards.length, 2);
    assert.ok(cards[1]!.querySelector("img"), "a frame take stays an image");
    assert.equal(cards[1]!.querySelector("video"), null);
    assert.equal(cards[1]!.querySelector(".fy-take__play"), null, "stills have no inert transport");
    const choices = mounted.container.querySelectorAll<HTMLButtonElement>(".fy-take__pick");
    assert.equal(choices.length, 2);
    assert.equal(choices[0]!.getAttribute("aria-pressed"), "true", "the accepted take is initially picked");
    await act(async () => choices[1]!.click());
    assert.equal(choices[1]!.getAttribute("aria-pressed"), "true", "stills remain keyboard-selectable");
  });

  it("selects the take being watched, pauses the previous tile, and keeps failure reviewable", async () => {
    const mounted = await mount(withSaltlight(withVideoChallenger));
    const videos = mounted.container.querySelectorAll<HTMLVideoElement>(".fy-take video");
    assert.equal(videos.length, 2);
    let pauses = 0;
    videos[0]!.pause = () => { pauses += 1; };
    await act(async () => videos[0]!.dispatchEvent(new dom.window.Event("play", { bubbles: true })));
    await act(async () => videos[1]!.dispatchEvent(new dom.window.Event("play", { bubbles: true })));

    assert.equal(pauses, 1, "only one take can sound at once");
    assert.ok(videos[1]!.closest(".fy-take")?.classList.contains("fy-take--on"));
    assert.ok([...mounted.container.querySelectorAll("button")].some((button) => button.textContent === "Accept take 3"));
    assert.ok(mounted.container.textContent?.includes("✓ SELECTED"), "watching does not rewrite durable acceptance");

    await act(async () => videos[1]!.dispatchEvent(new dom.window.Event("error")));
    const challenger = mounted.container.querySelectorAll<HTMLElement>(".fy-take")[2]!;
    assert.ok(challenger.textContent?.includes("Could not play video"));
    assert.ok(challenger.querySelector("img"), "the poster remains when playback fails");
    assert.ok(challenger.querySelector(".fy-take__pick"), "failure does not strand selection or acceptance");
  });

  it("keeps interrupted playback retryable and a failed play request reviewable", async () => {
    const mounted = await mount(FIXTURE_STATE);
    const video = mounted.container.querySelector<HTMLVideoElement>(".fy-take video")!;
    const transport = mounted.container.querySelector<HTMLButtonElement>(".fy-take__play")!;
    Object.defineProperty(video, "paused", { value: true });
    video.play = async () => { throw new DOMException("Interrupted", "AbortError"); };
    await act(async () => transport.click());
    assert.ok(mounted.container.contains(video), "an interrupted request can be retried");
    video.play = async () => { throw new DOMException("Unsupported media", "NotSupportedError"); };
    await act(async () => transport.click());
    const card = mounted.container.querySelector(".fy-take")!;
    assert.ok(card.textContent?.includes("Could not play video"));
    assert.ok(card.querySelector("img"));
    assert.ok(card.querySelector(".fy-take__pick"));
    assert.equal(card.querySelector(".fy-take__play"), null);
  });

  it("plays a selectable pass segment from its backing media and inside its authored range", async () => {
    const state = withSaltlight(withPassSegment);
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const segment = production.takes.find((take) => take.id === "tk_01J8F0000000000000000000S1")!;
    assert.deepEqual(takeMediaView(production, segment), {
      sourcePath: "productions/saltlight/takes/tk_01J8F0000000000000000000P1/whole-scene.mp4",
      posterPath: "productions/saltlight/takes/tk_01J8F0000000000000000000P1/frame.png",
      isVideo: true,
    });

    const mounted = await mount(state, `${GENERATE}?shot=sh_13`);
    const video = mounted.container.querySelector<HTMLVideoElement>(".fy-take video")!;
    video.currentTime = 0;
    await act(async () => video.dispatchEvent(new dom.window.Event("loadedmetadata")));
    assert.equal(video.currentTime, 4);
    video.currentTime = 9;
    await act(async () => video.dispatchEvent(new dom.window.Event("play", { bubbles: true })));
    assert.equal(video.currentTime, 4, "replay returns to the segment start");
    let pauses = 0;
    video.pause = () => { pauses += 1; };
    video.currentTime = 9.1;
    await act(async () => video.dispatchEvent(new dom.window.Event("timeupdate", { bubbles: true })));
    assert.equal(pauses, 1);
    assert.equal(video.currentTime, 9, "playback stops at the segment boundary");
  });

  it("honours the shot the address carries (?shot=), which is how the storyboard sends one", () => {
    const html = render(FIXTURE_STATE, `${GENERATE}?shot=sh_13`);
    assert.ok(html.includes("Shot 13"), "the press's shot, not the first one");
    assert.ok(html.includes("No takes yet"), "said plainly when nothing has come back");
  });

  it("falls back to the first shot when the address names one that is not there", () => {
    const html = render(FIXTURE_STATE, `${GENERATE}?shot=sh_999`);
    assert.ok(html.includes("Shot 12"), "a stale link degrades, never crashes");
  });

  it("chips are the scene's shots; a second scene is a chip of its own, not a duplicate number", () => {
    const two = withSaltlight(withSecondScene);
    const html = render(two, GENERATE);
    assert.ok(html.includes('aria-label="Scene"'), "more than one scene, so the scene chips appear");
    assert.ok(html.includes("4 · The verse rises") && html.includes("5 · The lamps hold"), "scene names say what each filter contains");
    assert.ok(html.includes('title="4 · The verse rises"'), "the full clipped label is recoverable on hover");
    assert.ok(html.includes('class="fy-takechip__scene-label"'), "ellipsis belongs to the label inside the flex chip");
    assert.ok(!html.includes("Shot 20"), "the shot chips stay scene-local — no flattened duplicates");

    const one = render(FIXTURE_STATE, GENERATE);
    assert.ok(!one.includes('aria-label="Scene"'), "one scene needs no scene chips");
  });

  it("puts narrowing filters before the current shot and adds episodes only to a series (#734)", () => {
    const episodic = episodicState();
    const html = render(episodic, GENERATE);
    const filters = html.indexOf('aria-label="Take filters"');
    const heading = html.indexOf('<h1 class="fy-h1">');
    const grid = html.indexOf('class="fy-takegrid"');
    assert.ok(filters >= 0 && filters < heading && heading < grid, "filters, then current shot, then takes");
    assert.ok(html.includes('role="combobox"') && html.includes('aria-label="Episode"'));
    assert.ok(html.includes('value="01 · First"'), "one episode is always selected");
    assert.ok(!html.includes(">All</button>"), "there is no season-wide episode state");
    assert.ok(!html.includes("The lamps hold"), "scenes outside the selected episode are not rendered");
    assert.ok(!render(FIXTURE_STATE, GENERATE).includes('fy-takes__filter--episode'), "a film has no empty episode row");
  });

  it("searches a hundred-episode season by number or title without rendering a hundred chips", () => {
    const state = episodicState(100);
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    assert.deepEqual(filterTakeEpisodes(production.episodes, "80 finale").map((episode) => episode.id), ["ep_080"]);
    assert.deepEqual(filterTakeEpisodes(production.episodes, "chapter 37").map((episode) => episode.id), ["ep_037"]);

    const html = render(state, GENERATE);
    assert.ok(html.includes('value="01 · First"'));
    assert.equal((html.match(/fy-takes__episode-option/g) ?? []).length, 0, "the closed picker keeps the large list out of the page");
  });

  it("derives a deep-linked shot's episode and an episode image from accepted take media", () => {
    const state = episodicState();
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    assert.equal(
      episodeThumbnailPath(production, production.episodes[0]!),
      "productions/saltlight/takes/tk_01J8F0000000000000000000B2/frame.png",
    );

    const html = render(state, `${GENERATE}?shot=sh_20`);
    assert.ok(html.includes('value="02 · Second"'), "the address selects the shot's parent episode");
    assert.ok(html.includes("Shot 20"));
    assert.ok(!html.includes("Shot 12"), "shots remain inside the selected episode");
  });

  it("resets scene and shot scope when another episode is selected", async () => {
    const mounted = await mount(episodicState(3));
    let input = mounted.container.querySelector<HTMLInputElement>('input[aria-label="Episode"]')!;
    await act(async () => input.click());
    const second = [...mounted.container.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent?.includes("02 · Second"))!;
    await act(async () => second.click());

    assert.equal(input.value, "02 · Second");
    assert.ok(mounted.container.textContent?.includes("Shot 20"), "the first shot in the new episode is selected");
    assert.ok(!mounted.container.textContent?.includes("Shot 12"), "the old episode's shots leave the scope");

    await act(async () => input.click());
    const empty = [...mounted.container.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent?.includes("03 · Chapter 3"))!;
    await act(async () => empty.click());
    input = mounted.container.querySelector<HTMLInputElement>('input[aria-label="Episode"]')!;
    assert.equal(input.value, "03 · Chapter 3", "an unfinished episode keeps the navigator available");
    assert.ok(mounted.container.textContent?.includes("Nothing to review yet"));
  });

  it("keeps scenes outside every episode reachable as Unassigned (#773)", async () => {
    const state = unassignedState();
    const opened = render(state, GENERATE);
    assert.ok(opened.includes('value="Unassigned"'), "it opens where the takes are, and says so (issue 2667)");
    assert.ok(opened.includes("Shot 12"));

    const linked = render(state, `${GENERATE}?shot=sh_20`);
    assert.ok(linked.includes('value="Unassigned"'), "a loose shot deep link resolves to its real scope");
    assert.ok(linked.includes("Shot 20"));

    const mounted = await mount(state);
    const input = mounted.container.querySelector<HTMLInputElement>('input[aria-label="Episode"]')!;
    await act(async () => input.click());
    const option = [...mounted.container.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((candidate) => candidate.textContent?.includes("Unassigned"))!;
    assert.ok(option.textContent?.includes("2 scenes"));
    assert.equal(option.querySelector("img")?.getAttribute("loading"), "lazy", "accepted media labels the loose work");
    await act(async () => option.click());

    assert.equal(input.value, "Unassigned");
    assert.ok(mounted.container.textContent?.includes("Shot 12"), "the first loose shot becomes current");
    assert.ok(mounted.container.textContent?.includes("5 · The lamps hold"), "all loose scenes remain navigable");
  });

  it("opens on unassigned scenes when the first episode's scenes have no shots (#790)", () => {
    const html = render(unassignedState(true), GENERATE);

    assert.ok(html.includes('value="Unassigned"'));
    assert.ok(!html.includes("Choose another episode or generate its first shot."));
  });

  it("never guesses the mark (review 2026-08-22): an acceptance on a hidden record marks nothing", () => {
    // A per-shot charge-split record carries the acceptance and no media of its own; the grid
    // filters it out. The first cut re-pointed ✓ at the newest visible take — marking takes
    // nobody accepted. Now nothing is marked, and the foot says exactly what is going on.
    const split = withSaltlight((p) => ({
      ...p,
      takes: [
        ...p.takes,
        {
          id: "tk_01J8H0000000000000000000C3",
          jobId: "jb_01J8E0000000000000000000J3",
          coversShots: ["sh_12"],
          kind: "clip" as const,
          provider: "fal",
          model: "seedance-2.0",
          provenance: { canonRevision: 42, sheets: {} },
          references: [],
          params: {},
          cost: { estimatedMicroUsd: 0, actualMicroUsd: 0, actualSource: "provider-reported" as const },
          dispatchedAt: "2026-07-30T14:05:00Z",
          completedAt: "2026-07-30T14:06:00Z",
        },
      ],
      selections: { sh_12: { acceptedTakeId: "tk_01J8H0000000000000000000C3", trimInSec: 0 } },
    }));
    const html = render(split, GENERATE);
    assert.ok(!html.includes("✓ SELECTED"), "no visible take wears a mark it did not earn");
    assert.ok(
      html.includes("accepted take holds no preview"),
      "and the foot explains instead of guessing",
    );
  });
});

describe("Advanced, on the bench's wall (design 142a)", () => {
  const ADVANCED = `${GENERATE}?view=bench`;

  it("shows an old take's saved and then measured facts while dispatch keeps current settings (#1234)", async () => {
    const state = withSaltlight((p) => ({
      ...p,
      meta: { ...p.meta, aspect: "1:1" },
      scenes: p.scenes.map((scene) => "shots" in scene
        ? { ...scene, shots: scene.shots.map((shot) => ({ ...shot, durationSec: 15 })) } : scene),
      takes: p.takes.map((take) => ({ ...take, params: {
        durationSec: 4, aspect: "9:16", ...(take.kind === "frame" ? { output: { width: 2048, height: 1536 } } : {}),
      } })),
    }));
    const { container } = await mount(state, ADVANCED);
    const heading = () => container.querySelector(".fy-gen__takeline")!.textContent!;
    const chip = () => container.querySelector(".fy-bench__overlaychips")!.textContent!;
    assert.match(heading(), /4s/);
    assert.match(chip(), /9:16 · 4s/);
    assert.doesNotMatch(heading() + chip(), /15s|1:1/);
    assert.match(container.textContent!, /15s/, "dispatch still uses the current shot duration");
    const video = container.querySelector("video")!;
    Object.assign(video, { duration: 4.086, videoWidth: 720, videoHeight: 1280 });
    await act(async () => video.dispatchEvent(new dom.window.Event("loadedmetadata")));
    assert.match(heading(), /4\.1s/);
    assert.match(chip(), /720×1280 · 4\.1s/);

    const stillButton = [...container.querySelectorAll<HTMLButtonElement>(".fy-bench__take")]
      .find((button) => button.getAttribute("aria-label")?.startsWith("Take 2"))!;
    await act(async () => stillButton.click());
    assert.doesNotMatch(heading() + chip(), /4\.1s|720×1280|4s/, "a still cannot inherit the previous clip's facts");
    assert.match(chip(), /2048×1536/, "frame-run dimensions are available before the image loads");
    const still = container.querySelector(".fy-bench__media img.fy-portrait")!;
    Object.assign(still, { naturalWidth: 1024, naturalHeight: 1024 });
    await act(async () => still.dispatchEvent(new dom.window.Event("load")));
    assert.match(chip(), /1024×1024/);
    await act(async () => video.dispatchEvent(new dom.window.Event("loadedmetadata")));
    assert.match(chip(), /1024×1024/, "late events from an old player cannot relabel the selected take");
    await act(async () => still.dispatchEvent(new dom.window.Event("error")));
    assert.match(chip(), /2048×1536/, "unavailable media still has its saved output dimensions");
  });

  it("omits unknown duration and shape instead of borrowing dispatch settings (#1234)", () => {
    const state = withSaltlight((p) => ({ ...p, takes: p.takes.map((take) => ({ ...take, params: {} })) }));
    const page = parseHTML(render(state, ADVANCED)).document;
    assert.equal(page.querySelectorAll(".fy-bench__overlaychip").length, 1, "only the take number is known");
    assert.doesNotMatch(page.querySelector(".fy-gen__takeline")!.textContent!, /\d+s/);
  });

  it("keeps a pass segment's duration when the whole source file loads (#1234)", async () => {
    const { container } = await mount(withSaltlight(withPassSegment), `${ADVANCED}&shot=sh_13`);
    const video = container.querySelector("video")!;
    Object.assign(video, { duration: 20, videoWidth: 1920, videoHeight: 1080 });
    await act(async () => video.dispatchEvent(new dom.window.Event("loadedmetadata")));
    assert.match(container.querySelector(".fy-gen__takeline")!.textContent!, /5s/);
    assert.match(container.querySelector(".fy-bench__overlaychips")!.textContent!, /1920×1080 · 5s/);
  });

  it("keeps an interrupted play quiet and says so when the clip cannot play", async () => {
    const mounted = await mount(FIXTURE_STATE, ADVANCED);
    const wall = mounted.container.querySelector(".fy-bench__media")!;
    const video = wall.querySelector<HTMLVideoElement>("video")!;
    const disc = wall.querySelector<HTMLButtonElement>(".fy-bench__playdisc")!;
    Object.defineProperty(video, "paused", { value: true });
    video.play = async () => { throw new DOMException("Interrupted", "AbortError"); };
    await act(async () => disc.click());
    assert.equal(wall.querySelector(".fy-bench__playfail"), null, "switching takes is not a failure");
    video.play = async () => { throw new DOMException("Unsupported media", "NotSupportedError"); };
    await act(async () => wall.querySelector<HTMLButtonElement>(".fy-bench__playdisc")!.click());
    assert.ok(wall.textContent?.includes("Could not play video"));
    assert.equal(wall.querySelector('[data-testid="bench-transport"]'), null, "no transport for a clip that cannot play");
  });

  it("shows a still that did not arrive as a labelled frame, never a broken image", async () => {
    const state = withSaltlight((p) => ({ ...p, takes: p.takes.map((take) => ({ ...take, media: "take.png" })) }));
    const mounted = await mount(state, ADVANCED);
    const wall = mounted.container.querySelector(".fy-bench__media")!;
    const still = wall.querySelector("img.fy-portrait")!;
    await act(async () => still.dispatchEvent(new dom.window.Event("error")));
    assert.ok(wall.querySelector(".fy-portrait--fallback"));
    assert.equal(wall.querySelector("img"), null);
  });

  it("lets the frozen prop provenance wrap rather than clip it", () => {
    const state = withSaltlight((p) => ({
      ...p,
      takes: p.takes.map((take) => ({
        ...take,
        provenance: {
          ...take.provenance,
          propStates: [
            { propId: "tide-clock", stateId: null, referenceId: null, resolutionSource: "unresolved", overrideSource: null },
          ],
        },
      })),
    }));
    const html = render(state, ADVANCED);
    assert.match(html, /class="fy-gen__provenance fy-mono" data-testid="take-prop-provenance"/);
    assert.doesNotMatch(html, /fy-bench__briefline[^"]*" data-testid="take-prop-provenance"/);
  });
});

describe("the bench's checks before a shot made alone (issue 3453)", () => {
  /** Scene 4's two shots on one set-up, the second opening with her where the first does not leave her. */
  const onOneSetUp = (opens: string) => withSaltlight((p) => ({
    ...p,
    scenes: p.scenes.map((scene) => scene.id !== "sc_04" ? scene : {
      ...scene,
      shots: (scene as unknown as { shots: Array<Record<string, unknown>> }).shots.map((shot, index) => ({ ...shot,
        camera: "two-shot across the chart table, handheld",
        whereabouts: index === 0 ? { ends: "@maren-kest at the rail" } : { opens } })),
    } as typeof scene),
  }));
  const toFix = (html: string) => Number(/Open generation session · (\d+) to fix/.exec(html)?.[1] ?? 0);

  it("holds the press for someone moved across the cut, though the shot's board would play the two as one take", () => {
    // Its press makes this shot alone, a clip of its own with a cut before it, whatever its board would do.
    const path = `${GENERATE}?view=bench&shot=sh_13`;
    const moved = render(onOneSetUp("@maren-kest at the chart table"), path), stayed = render(onOneSetUp("@maren-kest at the rail"), path);
    assert.equal(toFix(moved), toFix(stayed) + 1, `${toFix(moved)} against ${toFix(stayed)}`);
  });
});
