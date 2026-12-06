import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { parseHTML } from "linkedom";
import { legacySceneView, type ClientMessage, type ClientState, type Episode, type ProductionBundle, type StagedProposal } from "@arke-studio/contracts";
import { App } from "../src/App.js";
import { ProductionChatScreen } from "../src/screens/production-shell.js";
import { StoryScreen } from "../src/screens/production-story.js";
import { takeMediaPath } from "../src/lib/take-presentation.js";
import { EpisodeChatScreen, EpisodeDetailScreen, StoryStructureScreen } from "../src/screens/development.js";
import { acceptedTakeId, isDayOne, mediaTakeFor, takesForShot } from "../src/lib/selectors.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { dialogRoot } from "./dialog-root.js";

/**
 * The season page and the episode pair (design turn 91; supersedes turn 48's four-view strip).
 *
 * A production is exactly one season, so the Season view whose job was to say which season you
 * were in is the page's own header, and what is left as tabs are the two plural things. One level
 * down the same shape repeats: a chat that ends in an accept, and a page whose child is its list.
 */

function episode(id: string, order: number, over: Partial<Episode> = {}): Episode {
  return { id, version: 1, order, title: id.replace(/^ep_/, ""), scenes: [], ...over };
}

function withMicrodrama(episodes: Episode[]): ClientState {
  const world = FIXTURE_STATE.world!;
  const salt = world.productions.find((p) => p.meta.id === "saltlight")!;
  return {
    ...FIXTURE_STATE,
    world: {
      ...world,
      series: [
        {
          id: "bell-watch",
          version: 1,
          title: "Bell Watch",
          engine: "Every episode answers one bell.",
          seasons: ["bell-watch-season-1"],
          created: "2026-08-19T09:00:00Z",
          updated: "2026-08-19T09:00:00Z",
        },
      ],
      productions: [
        ...world.productions,
        {
          ...salt,
          meta: {
            ...salt.meta,
            id: "bell-watch-season-1",
            medium: "video" as const,
            kind: "microdrama",
            title: "Bell Watch — Season 1",
          },
          season: {
            version: 1,
            question: "Who is ringing the drowned bell?",
            defaults: { episodeCount: 7, episodeSecondsMin: 45, episodeSecondsMax: 75 },
          },
          scenes: [],
          sceneFiles: {},
          episodes,
          episodeFiles: Object.fromEntries(episodes.map((e) => [e.id, e.id.replace(/^ep_/, "")])),
        },
      ],
    },
  };
}

function withMicrodramaScenes(
  episodes: Episode[],
  scenes: ReadonlyArray<ProductionBundle["scenes"][number]>,
): ClientState {
  const state = withMicrodrama(episodes);
  const production = state.world!.productions.find(
    (candidate) => candidate.meta.id === "bell-watch-season-1",
  )!;
  production.scenes = [...structuredClone(scenes)];
  production.sceneFiles = Object.fromEntries(scenes.map((scene) => [scene.id, scene.slug]));
  return state;
}

function render(state: ClientState, path: string, element: React.ReactElement, routePath: string): string {
  __setStateForTest(state);
  try {
    return renderToString(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={routePath} element={element} />
        </Routes>
      </MemoryRouter>,
    ).replace(/<!-- -->/g, "");
  } finally {
    __setStateForTest(FIXTURE_STATE);
  }
}

/** The whole app at a path — the rail included, which is what the rail assertions read. */
function renderApp(state: ClientState, path: string): string {
  __setStateForTest(state);
  try {
    return renderToString(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    ).replace(/<!-- -->/g, "");
  } finally {
    __setStateForTest(FIXTURE_STATE);
  }
}

const SEASON = (prodId: string) => `/w/${FIXTURE_WORLD_ID}/p/${prodId}/season`;
const ONE = episode("ep_the-missing-night", 1, { promise: { opens: "The page is gone." } });

it("uses a scene number instead of its file id on the episode card (#1005)", () => {
  const state = withMicrodramaScenes([structuredClone(ONE)], [FIXTURE_STATE.world!.productions[0]!.scenes[0]!]);
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "bell-watch-season-1")!;
  const scene = production.scenes[0]!;
  production.episodes[0]!.scenes = [scene.id];
  const html = render(state, `/w/${FIXTURE_WORLD_ID}/p/${production.meta.id}/episodes/${ONE.id}`, <EpisodeDetailScreen />, "/w/:worldId/p/:prodId/episodes/:episodeId");
  assert.ok(html.includes(`Scene ${scene.number} ·`));
  assert.ok(!html.includes(`${scene.id} ·`));
});

it("adopting a drafted scene amends this episode — the frame names it — and the result is shown here", async () => {
  // The episodeId is what selects the coordinator's amendment branch: without it the same press
  // would stage the creation of a new episode. Pressed for real, and read off the wire.
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
  // A DOM for this case alone: the rest of the file renders to strings, and a `window` left behind
  // changes what those renders do.
  const globals = { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0) };
  const before = Object.fromEntries(Object.keys(globals).map((key) => [key, (globalThis as Record<string, unknown>)[key]]));
  Object.assign(globalThis, globals);
  const state = withMicrodramaScenes([structuredClone(ONE)], [FIXTURE_STATE.world!.productions[0]!.scenes[0]!]);
  const production = state.world!.productions.find((candidate) => candidate.meta.id === "bell-watch-season-1")!;
  const scene = production.scenes[0]!;
  production.episodes[0]!.scenes = [];
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge);
  __setStateForTest(state);
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[`/w/${FIXTURE_WORLD_ID}/p/${production.meta.id}/episodes/${ONE.id}`]}>
        <Routes><Route path="/w/:worldId/p/:prodId/episodes/:episodeId" element={<EpisodeDetailScreen />} /></Routes>
      </MemoryRouter>,
    ));
    const adopt = [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "add to this episode");
    assert.ok(adopt, "the drafted scene offers itself to this episode");
    await act(async () => adopt.click());
    const frame = sent.find((message): message is Extract<ClientMessage, { kind: "propose-episode" }> => message.kind === "propose-episode");
    assert.ok(frame, "one propose-episode frame");
    assert.equal(frame.episodeId, ONE.id, "naming this episode, so the coordinator amends rather than creates");
    assert.deepEqual(frame.scenes, [scene.id]);
    await act(async () => __applyEventForTest({
      type: "single-act.result", at: "2026-09-12T08:00:00.000Z", requestId: frame.requestId, worldId: FIXTURE_WORLD_ID, operation: "episode-edit",
      path: `productions/${production.meta.id}/episodes/${ONE.id}.json`, disposition: "refused", reason: "The episode changed underneath you.",
    }));
    assert.match(host.querySelector('[role="alert"]')?.textContent ?? "", /The episode changed underneath you\./, "and the single-act result lands beside the control that asked");
  } finally {
    await act(async () => root.unmount());
    __setBridgeForTest(null);
    __setStateForTest(FIXTURE_STATE);
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
      else (globalThis as Record<string, unknown>)[key] = value;
    }
  }
});

it("distinguishes an episode wait from missing episode and production ids (issue 1000)", () => {
  const state = withMicrodrama([ONE]);
  const base = `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1`;
  const path = `${base}/episodes/the-missing-night`;
  const opening = render({ ...state, world: null }, path, <EpisodeDetailScreen />, "/w/:worldId/p/:prodId/episodes/:episodeId");
  assert.match(opening, /Opening episode/);
  assert.doesNotMatch(opening, /not found/);
  const missing = renderApp(state, path);
  assert.match(missing, /Episode not found/);
  assert.match(missing, new RegExp(`href="${base}/season"`));
  assert.doesNotMatch(missing, /Opening episode/);
  const missingProduction = renderApp(state, `/w/${FIXTURE_WORLD_ID}/p/missing/episodes/${ONE.id}`);
  assert.match(missingProduction, /Production not found/);
  assert.match(missingProduction, new RegExp(`href="/w/${FIXTURE_WORLD_ID}/productions"`));
});

describe("shot take selection", () => {
  it("excludes a reviewed board-sheet parent that covers the whole board", () => {
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const frame = production.takes.find((take) => take.kind === "frame")!;
    const parent = {
      ...frame,
      id: "tk_01J8E0000000000000000000BP" as typeof frame.id,
      coversShots: ["sh_12", "sh_13"] as typeof frame.coversShots,
      boardSheetParent: true as const,
    };
    const visible = takesForShot({ ...production, takes: [...production.takes, parent] }, "sh_12");
    assert.ok(visible.every((take) => take.id !== parent.id));
    assert.ok(visible.some((take) => take.id === frame.id), "ordinary shot frames remain selectable");
  });

  it("excludes an unsegmented backing pass that covers several shots", () => {
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const clip = production.takes.find((take) => take.kind === "clip")!;
    const parent = {
      ...clip,
      id: "tk_01J8E0000000000000000000BQ" as typeof clip.id,
      coversShots: ["sh_12", "sh_13"] as typeof clip.coversShots,
      segment: undefined,
    };
    const withLegacySelection = {
      ...production,
      takes: [...production.takes, parent],
      selections: {
        ...production.selections,
        sh_12: { acceptedTakeId: parent.id, trimInSec: 0 },
      },
    };
    const visible = takesForShot(withLegacySelection, "sh_12");
    assert.ok(visible.every((take) => take.id !== parent.id));
    assert.equal(acceptedTakeId(withLegacySelection, "sh_12"), null);
  });

  it("resolves a filed segment's poster through its hidden backing pass", () => {
    const production = FIXTURE_STATE.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const clip = production.takes.find((take) => take.kind === "clip")!;
    const parent = {
      ...clip,
      id: "tk_01J8E0000000000000000000BQ" as typeof clip.id,
      coversShots: ["sh_12", "sh_13"] as typeof clip.coversShots,
      segment: undefined,
    };
    const child = {
      ...clip,
      id: "tk_01J8E0000000000000000000BR" as typeof clip.id,
      coversShots: ["sh_12"] as typeof clip.coversShots,
      media: undefined,
      segment: { passTakeId: parent.id, inSec: 0, outSec: 4 },
    };
    const withBoard = { ...production, takes: [...production.takes, parent, child] };
    const visible = takesForShot(withBoard, "sh_12");

    assert.ok(visible.some((take) => take.id === child.id));
    assert.ok(visible.every((take) => take.id !== parent.id));
    assert.equal(mediaTakeFor(withBoard, child)?.id, parent.id);
    assert.match(takeMediaPath(withBoard, child)!, new RegExp(`/takes/${parent.id}/`));
  });
});

describe("the season page (design turn 91)", () => {
  const seasonPage = (episodes: Episode[]) =>
    render(withMicrodrama(episodes), SEASON("bell-watch-season-1"), <StoryScreen />, "/w/:worldId/p/:prodId/season");

  it("lets the assistant be put away, and says so with the pin (turn 122)", () => {
    // `dock.onPutAway` is optional and this page omitted it, so Arke could not be dismissed at
    // all — a third of the frame the person had no way to reclaim. The panel head draws its pin
    // only when there is somewhere to go, so the pin's presence is the contract.
    assert.match(seasonPage([ONE]), /fy-arke__pin/, "the season's Arke panel can be put away");
  });

  it("has no tabs at all: a season is its episodes (turn 99)", () => {
    const html = seasonPage([ONE]);
    // Arcs was a peer tab, which taught a second vocabulary to somebody who did not yet have a
    // first episode. The grid is unchanged and lives behind Story structure.
    assert.doesNotMatch(html, /Arcs · 0/, "the Arcs tab is retired");
    assert.doesNotMatch(html, /fy-seg__item/, "and with it the strip that held it");
    assert.match(html, /The question it answers/, "what the season is sits in the header");
    assert.match(html, /Who is ringing the drowned bell\?/);
    assert.match(html, /How it ends/);
    assert.match(html, /Series engine/, "inheritance is shown, not hidden");
    assert.match(html, /Every episode answers one bell/);
  });

  it("shows only existing episodes even when an old season has a target", () => {
    const html = seasonPage([ONE]);
    assert.match(html, /1 episode/);
    assert.match(html, /Add episode/);
    assert.doesNotMatch(html, /of 7|promised by|not written yet/);
    assert.equal((html.match(/class="fy-seasontile"/g) ?? []).length, 1);
  });

  it("offers the first episode on an empty season", () => {
    const html = seasonPage([]);
    assert.match(html, /0 episodes/);
    assert.match(html, /Create the first episode/);
    assert.doesNotMatch(html, /class="fy-seasontile"/);
  });

  it("says where the season was decided", () => {
    // Turn 95 cut the caption beside this link. It claimed opening an episode opens its chat,
    // which turn 92 had already made false, and then repeated the pills.
    const html = seasonPage([ONE]);
    // Turn 99 renamed it and turn 99's panel then removed the trip entirely: the thread is on
    // this page, so there is no link back into it and nothing called Production Chat anywhere.
    assert.match(html, /data-dock="conversation"/, "the way back into the thread is that it never left");
    assert.doesNotMatch(html, /Production Chat/, "the old name is gone from this screen");
    assert.doesNotMatch(html, /opening an episode opens its own chat/, "the stale caption is gone");
  });

  it("a non-episodic production keeps the single overview and no season controls", () => {
    const html = render(
      withMicrodrama([]),
      SEASON("saltlight"),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    assert.match(html, /OVERVIEW ·/, "the details screen renders, not the conversation");
    assert.ok(!html.includes("Season findings"), "no fake season intelligence for a film");
    assert.ok(!html.includes("SERIES ENGINE"), "no fake series card for a film");
  });
});

describe("an episode is a chat and a page, not one screen doing both (design turn 91)", () => {
  const state = withMicrodrama([
    episode("ep_the-missing-night", 1, {
      promise: { opens: "The page is gone.", closes: "The bell rings once." },
      scenes: [],
    }),
  ]);
  const CHAT = `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1/story/episodes/ep_the-missing-night`;
  const PAGE = `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1/episodes/ep_the-missing-night`;

  it("the chat is a conversation about this episode, and nothing else", () => {
    const html = render(state, CHAT, <EpisodeChatScreen />, "/w/:worldId/p/:prodId/story/episodes/:episodeId");
    assert.match(html, /role="textbox"/, "a composer, not a form");
    assert.match(html, /EPISODE CHAT · 01/, "the subject is named");
    assert.match(html, /What happens in this one\?/);
    assert.match(html, /Develop the-missing-night here/);
    assert.doesNotMatch(html, /Nothing written/, "an empty thread is not an unwritten episode");
    assert.doesNotMatch(html, /Edit the promise|Propose the promise/, "the promise editor is retired");
  });

  it("the chat's rail says what it understood while nothing is staged", () => {
    const html = render(state, CHAT, <EpisodeChatScreen />, "/w/:worldId/p/:prodId/story/episodes/:episodeId");
    assert.match(html, /What it understood/);
    // The two states are one rail at two moments, so the accept is absent until there is one.
    assert.doesNotMatch(html, /Apply changes/, "nothing is staged, so there is nothing to apply");
  });

  it("the page reads the promise and holds no editor", () => {
    const html = render(state, PAGE, <EpisodeDetailScreen />, "/w/:worldId/p/:prodId/episodes/:episodeId");
    assert.match(html, /OPENS/, "the promise's three lines are labelled");
    assert.match(html, /The page is gone\./);
    assert.match(html, /No scenes yet\./, "an empty membership is said, not hidden");
    assert.match(html, /data-dock="conversation"/, "the chat is docked here now (turn 100)");
    assert.match(html, /Develop the-missing-night here/);
    assert.doesNotMatch(html, /Nothing written/, "the dock acknowledges the existing promise");
    assert.doesNotMatch(html, /Edit the promise/, "authoring happens in the conversation");
  });

  it("the rail says Episodes on both of an episode's screens", () => {
    // Both live outside the `season` path, so neither lights a rail item on its own. The episode
    // tree is their visible parent and stays current on both the conversation and detail routes.
    for (const path of [CHAT, PAGE]) {
      __setStateForTest(state);
      try {
        const html = renderToString(
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>,
        ).replace(/<!-- -->/g, "");
        const active = html.match(/fy-prodrail__item[^"]*--active[^>]*>[\s\S]*?<span class="fy-prodrail__label">([^<]*)/);
        assert.equal(active?.[1], "Episodes", `${path} lights Episodes`);
      } finally {
        __setStateForTest(FIXTURE_STATE);
      }
    }
  });

  it("the page can always be talked to again — without being sent anywhere (turn 100)", () => {
    // An accept is not the end of a subject. Turn 91 met that with `Talk it through`, which sent
    // you to a screen; turn 100 meets it by never taking the thread off the page in the first
    // place, so the control that named the trip is gone with the trip.
    const html = render(state, PAGE, <EpisodeDetailScreen />, "/w/:worldId/p/:prodId/episodes/:episodeId");
    assert.match(html, /Ask about the episode/, "the composer is here");
    assert.doesNotMatch(html, /Talk it through/, "there is nowhere left to be sent");
    assert.match(html, /← Season/, "the level above is still named");
    assert.doesNotMatch(html, /opening a scene opens its own chat/, "turn 95 cut the stale caption");
  });
});

/** A proposal staged against one path, with the gate's own reading of what it would change. */
function stagedAgainst(path: string, fields: Array<[string, string]>, summary: string): StagedProposal {
  return {
    proposal: {
      id: "pr_01J8H0000000000000000000T9",
      kind: "episode-edit",
      summary,
      targets: [{ path, baseVersion: null, baseHash: null }],
      baseCanonRevision: 42,
      reservedCanonIds: [],
      source: "form",
      decision: {
        mode: "attended",
        owner: { kind: "proposal-conversation", surface: "development", targetPath: path },
      },
      created: "2026-08-20T18:00:00Z",
      draftRevision: 1,
    },
    ripple: null,
    review: {
      targets: [
        {
          path,
          label: summary,
          kind: "episode · v1",
          action: "create",
          fields: fields.map(([field, proposed]) => ({ field, before: null, proposed })),
        },
      ],
    },
  };
}

function withProposal(state: ClientState, staged: StagedProposal): ClientState {
  return { ...state, world: { ...state.world!, proposals: [staged] } };
}

it("reviews a staged episode in place and accepts only the selected proposal (#2791)", async () => {
  const dom = parseHTML("<!doctype html><html><body></body></html>");
  Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
  const globals = { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(0), 0) };
  const before = Object.fromEntries(Object.keys(globals).map(key => [key, (globalThis as Record<string, unknown>)[key]]));
  Object.assign(globalThis, globals);
  const staged = stagedAgainst("productions/bell-watch-season-1/episodes/episode-04.json", [["Title", "The crossing"], ["Order", "4"]], "Create The crossing");
  const other = stagedAgainst("productions/bell-watch-season-1/episodes/episode-05.json", [["Title", "The return"], ["Order", "5"]], "Create The return");
  other.proposal.id = "pr_01J8H0000000000000000000T8";
  const state = withProposal(withMicrodrama([ONE]), staged);
  state.world!.proposals.push(other);
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ send(json: string) { sent.push(JSON.parse(json)); } } as unknown as ArkeBridge);
  __setStateForTest(state);
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={[SEASON("bell-watch-season-1")]}><Routes>
      <Route path="/w/:worldId/p/:prodId/season" element={<StoryScreen />} />
    </Routes></MemoryRouter>));
    const review = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Review episode 04");
    assert.ok(review);
    await act(async () => review.click());
    let sheet = dialogRoot(host).querySelector('dialog.fy-episode-review')!;
    assert.match(sheet.textContent!, /Review episode 04/);
    assert.match(sheet.textContent!, /The crossing/);
    assert.doesNotMatch(sheet.textContent!, /The return/);
    assert.equal(sent.some(message => message.kind === "proposal-accept"), false, "opening review never accepts");
    await act(async () => (sheet.querySelector('[aria-label="Close"]') as HTMLButtonElement).click());
    assert.equal(dialogRoot(host).querySelector('dialog.fy-episode-review'), null);
    await act(async () => review.click());
    sheet = dialogRoot(host).querySelector('dialog.fy-episode-review')!;
    const accept = [...sheet.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Accept")!;
    assert.ok(accept); assert.equal(accept.disabled, false);
    await act(async () => accept.click());
    const commands = sent.filter(message => message.kind === "proposal-accept");
    assert.equal(commands.length, 1);
    assert.equal(commands[0]!.proposalId, staged.proposal.id);
    await act(async () => __setStateForTest({ ...state, world: { ...state.world!, proposals: [other] } }));
    assert.equal(dialogRoot(host).querySelector('dialog.fy-episode-review'), null);
    assert.match(host.textContent!, /Review episode 05/);
  } finally {
    await act(async () => root.unmount()); host.remove(); __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE);
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete (globalThis as Record<string, unknown>)[key];
      else (globalThis as Record<string, unknown>)[key] = value;
    }
  }
});

describe("a press that stages something says so where it was pressed (design turn 92)", () => {
  const PROD = "bell-watch-season-1";

  it("an episode staged and not yet written is a tile on the board, not a gap", () => {
    // The press staged the episode correctly and the board did not change by one character; the
    // only mark was an unlabelled dot in the far corner of the chrome.
    const staged = stagedAgainst(
      `productions/${PROD}/episodes/episode-04.json`,
      [["Title", "Episode 04"], ["Order", "4"]],
      "New episode · Episode 04",
    );
    const html = render(
      withProposal(withMicrodrama([ONE]), staged),
      SEASON(PROD),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    assert.match(html, /Review episode 04/, "the decision is available on the tile");
    assert.match(html, /AWAITING DECISION/, "the mark is on the frame that was pressed");
    assert.match(html, /1 awaiting decision/, "and the board counts it");
    assert.doesNotMatch(html, /accept them in Proposals/);
    // Seven promised, one written, one started — five untouched, not six.
    assert.doesNotMatch(html, /promised by the season/);
  });

  it("the gate's own labels are what the board reads, whatever their case", () => {
    // The review labels fields for reading — "Title", "Order" — not by the record's key names,
    // and a lowercase lookup silently produced an unnumbered tile carrying a summary for a title.
    const staged = stagedAgainst(
      `productions/${PROD}/episodes/episode-04.json`,
      [["Title", "The answering hour"], ["Order", "4"]],
      "New episode · Episode 04",
    );
    const html = render(
      withProposal(withMicrodrama([ONE]), staged),
      SEASON(PROD),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    assert.match(html, /The answering hour/, "the staged title, not the proposal's summary");
    assert.doesNotMatch(html, />··</, "and its number, not a placeholder");
  });
});

describe("one control, one destination (design turn 92)", () => {
  it("every episode tile opens the episode's page, written or not", () => {
    // This branched on whether anything was written, so the same click landed in two places
    // according to state a person cannot see before clicking.
    const html = render(
      withMicrodrama([
        episode("ep_written", 1, { promise: { opens: "The page is gone." } }),
        episode("ep_blank", 2),
      ]),
      SEASON("bell-watch-season-1"),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    // Both tiles are links, so where each leads is in the markup and readable. This assertion is
    // the reason they are links: with onClick the destination never reached the HTML at all, and
    // the test passed just as happily with the branch still in place.
    for (const id of ["ep_written", "ep_blank"]) {
      assert.match(html, new RegExp(`href="[^"]*/p/bell-watch-season-1/episodes/${id}"`), `${id} opens its page`);
    }
    assert.doesNotMatch(html, /href="[^"]*\/story\/episodes\//, "and neither opens a chat");
  });
});

describe("the season level has a wrap-up and an accept (design turn 92)", () => {
  const CHAT = `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1/story`;
  const chat = (state: ClientState) =>
    render(state, CHAT, <ProductionChatScreen />, "/w/:worldId/p/:prodId/story");

  it("offers the wrap-up 89a draws, and says why it cannot be pressed yet", () => {
    // Production Chat had a link to Season and nothing else: no way to stage what had been said,
    // no way to accept it. The first hop anybody walks was the one place the pattern was missing.
    const html = chat(withMicrodrama([ONE]));
    assert.match(html, /Wrap up · write what is settled/);
    // Turn 95: no caption under it. The panel above already shows what is settled and what is
    // still a maybe, and the button's disabled state is that same fact.
    assert.doesNotMatch(html, /save a point above to make it ready/);
    assert.doesNotMatch(html, /still soft · saying more changes them/);
  });

  it("becomes the staged season under one Accept once wrap-up has run", () => {
    const staged = stagedAgainst(
      "productions/bell-watch-season-1/season.json",
      [["Question", "Who is ringing the drowned bell?"], ["Ending", "She rings to be found."]],
      "The season, as it stands",
    );
    const html = chat(withProposal(withMicrodrama([ONE]), staged));
    // The attended surface owns the same complete gate card as every other proposal destination.
    assert.doesNotMatch(html, /Ready to accept|Accept Proposal/);
    assert.match(html, />Accept</);
    assert.match(html, />Discard</);
    assert.match(html, /The season, as it stands/, "the thing the gate would make");
    assert.match(html, /Who is ringing the drowned bell\?/);
    assert.doesNotMatch(html, /season\.json/, "a file name says nothing to the author (issue 2747)");
    assert.doesNotMatch(html, /the gate writes/, "no caption under the gate (turn 137)");
    // The rail has two states and never both at once (turns 89, 91). Development now opens in the
    // Studio (SPEC-051 §2.5, PR 1589), where both are canvas views and "What it understood" is a
    // tab: the decision is the view showing, and the points are put away behind theirs.
    const view = (name: string) => html.match(new RegExp(`<div data-studio-view="${name}"( hidden="")?>`));
    assert.ok(view("proposal") && view("understanding"), "both are views of the one canvas");
    assert.equal(view("proposal")![1], undefined, "the staged season is up");
    assert.equal(view("understanding")![1], ' hidden=""', "the points are not up beside a decision");
  });

  it("a production with no season stages its overview instead", () => {
    const staged = stagedAgainst(
      "productions/saltlight/story.json",
      [["Logline", "One night on the Vigil."]],
      "The story, as it stands",
    );
    const html = render(
      withProposal(withMicrodrama([]), staged),
      `/w/${FIXTURE_WORLD_ID}/p/saltlight/story`,
      <ProductionChatScreen />,
      "/w/:worldId/p/:prodId/story",
    );
    assert.doesNotMatch(html, /story\.json/);
    assert.match(html, /the overview/, "named as what it is, not as a season");
  });

  it("the style the book is written in is settled here too, in its own file (turn 128)", () => {
    const staged = stagedAgainst(
      "productions/saltlight/prose-style.json",
      [["Point of view", "close third"], ["Voice", "Short declaratives."]],
      "Prose style: Saltlight",
    );
    const html = render(
      withProposal(withMicrodrama([]), staged),
      `/w/${FIXTURE_WORLD_ID}/p/saltlight/story`,
      <ProductionChatScreen />,
      "/w/:worldId/p/:prodId/story",
    );
    assert.doesNotMatch(html, /prose-style\.json/);
    assert.match(html, /the style/, "named as what it is");
    assert.match(html, /close third/);
  });
});

describe("an episodic production's front page is its season (design turn 93)", () => {
  const PROD = "bell-watch-season-1";
  const home = (prodId: string) =>
    renderApp(withMicrodrama([ONE]), `/w/${FIXTURE_WORLD_ID}/p/${prodId}`);


  it("the production's own address shows the season, not a second screen", () => {
    const html = home(PROD);
    assert.match(html, /data-screen="development"/, "the season page is the front page");
    assert.match(html, /1 episode/);
    assert.doesNotMatch(html, /Nothing written yet/, "and never contradicts it with a day one");
  });

  it("the rail follows the production hierarchy and keeps the production actions", () => {
    const html = home(PROD);
    const labels = [...html.matchAll(/<span class="fy-prodrail__label">([^<]*)</g)].map((m) => m[1]);
    // Story structure and Cast joined this rail with turn 281 (SPEC-001 R-7): the phone strip
    // listed both and the desktop had no way to reach either.
    assert.deepEqual(
      labels.slice(0, 10),
      ["Overview", "Episodes", "New scene", "Story structure", "Cast", "Takes", "Artifacts", "Generate", "Cut", "Publish"],
    );
    assert.ok(!labels.includes("Dashboard"), "a series has an overview and episodes instead");
    assert.match(html, /series · 1 episode · 0 scenes/);
  });

  it("keeps only the current production destination selected and omits retired destinations (#995)", () => {
    const activeLabels = (html: string) =>
      [...html.matchAll(/<a[^>]*class="fy-prodrail__item[^"]*--active[^>]*>[\s\S]*?<span class="fy-prodrail__label">([^<]*)/g)]
        .map((match) => match[1]);
    for (const [suffix, expected] of [
      ["", ["Overview"]],
      ["/generate", ["Takes"]],
      ["/generate?view=stills", ["Takes"]],
      ["/generate?view=bench", ["Generate"]],
      // On the rail since turn 281, so each is its own current page and nobody else's.
      ["/story-structure", ["Story structure"]],
      ["/cast", ["Cast"]],
    ] as const) {
      const html = home(`${PROD}${suffix}`);
      assert.deepEqual(activeLabels(html), expected, suffix || "Overview");
      assert.doesNotMatch(html, /fy-prodrail__label">(?:Audio|Exports)</);
      assert.doesNotMatch(html, /<a[^>]*aria-current="page"[^>]*class="fy-prodrail__foot/, "the parent world is not the current page");
    }
    const base = `/w/${FIXTURE_WORLD_ID}/p/saltlight`;
    const video = renderApp(FIXTURE_STATE, `${base}/narrative`);
    assert.deepEqual(activeLabels(video), ["Overview"]);
    assert.doesNotMatch(video, /fy-prodrail__label">(?:Audio|Exports)</);
    const storyState = structuredClone(FIXTURE_STATE);
    const story = storyState.world!.productions.find((production) => production.meta.id === "saltlight")!;
    story.meta.medium = "story";
    story.meta.kind = "novel";
    const manuscript = renderApp(storyState, `${base}/story/chapters`);
    assert.deepEqual(activeLabels(manuscript), ["Chapters"]);
    assert.doesNotMatch(manuscript, /fy-prodrail__label">(?:Audio|Exports)</);
    assert.match(manuscript, /data-testid="import-manuscript"/, "an empty book can still take a manuscript");
    assert.doesNotMatch(manuscript, /data-testid="export-manuscript"/, "and has nothing to publish yet");
  });

  it("opens the current episode in the rail and shows its scene in place", () => {
    const source = FIXTURE_STATE.world!.productions.find((production) => production.meta.id === "saltlight")!;
    const baseScene = legacySceneView(source.scenes[0]!)!;
    const earlier = { ...structuredClone(baseScene), id: "sc_02", number: 2, title: "Before the watch", shots: [] };
    const state = withMicrodramaScenes(
      [episode("ep_the-vigil", 2, { title: "The vigil", scenes: ["sc_04", "sc_02"] })],
      [baseScene, earlier],
    );

    const html = renderApp(
      state,
      `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1/scenes/sc_04`,
    );
    assert.match(html, /aria-label="Collapse Episode 1: The vigil"/);
    assert.match(html, /fy-prodrail__scene fy-prodrail__scene--active/);
    assert.match(html, /4 · The verse rises/);
    assert.ok(html.indexOf("4 · The verse rises") < html.indexOf("2 · Before the watch"), "episode order wins");
    // A press, not a link (SPEC-036 R-37): the episode's New scene makes the scene and opens it.
    assert.match(html, /class="fy-prodrail__new-scene" aria-label="New scene in Episode 1: The vigil"/);
    assert.doesNotMatch(html, /scenes\/new/, "the brief form is retired");
    assert.match(html, /New episode/);
    assert.match(html, /fy-prodrail--folded/);
    assert.match(html, /aria-label="Switch production\. Current production: Bell Watch — Season 1"/);
    // It wore ChevronsUpDown — the glyph that means a menu opens here — and navigated to the
    // Productions screen instead, so the one control that looked like a picker was the one that
    // left the workspace. It is a menu button now, and the promise is the contract.
    assert.match(html, /aria-haspopup="menu"/, "the switcher opens a menu");
    assert.match(html, /aria-expanded="false"/, "closed until it is pressed");
  });

  it("keeps loose scenes reachable under Unassigned after episodes exist", () => {
    const source = FIXTURE_STATE.world!.productions.find((production) => production.meta.id === "saltlight")!;
    const baseScene = legacySceneView(source.scenes[0]!)!;
    const loose = { ...structuredClone(baseScene), id: "sc_05", number: 5, title: "The bell answers", shots: [] };
    const state = withMicrodramaScenes(
      [episode("ep_the-vigil", 2, { title: "The vigil", scenes: ["sc_04"] })],
      [baseScene, loose],
    );

    const html = renderApp(
      state,
      `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1/scenes/sc_05`,
    );

    assert.match(html, /aria-label="Expand Episode 1: The vigil"/);
    assert.match(html, /aria-label="Collapse Unassigned scenes"/);
    assert.match(html, /href="\/w\/[^/]+\/p\/bell-watch-season-1\/scenes\/sc_05"/);
    assert.match(html, /fy-prodrail__scene fy-prodrail__scene--active/);
    assert.match(html, /5 · The bell answers/);
  });

  it("shows ordered loose scenes and New scene before an episodic production has episodes", () => {
    const source = FIXTURE_STATE.world!.productions.find((production) => production.meta.id === "saltlight")!;
    const baseScene = legacySceneView(source.scenes[0]!)!;
    const earlier = { ...structuredClone(baseScene), id: "sc_02", number: 2, title: "Before the watch", shots: [] };
    const state = withMicrodramaScenes([], [baseScene, earlier]);

    const html = renderApp(state, `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1`);

    assert.match(html, /aria-label="Collapse Unassigned scenes"/);
    assert.ok(html.indexOf("2 · Before the watch") < html.indexOf("4 · The verse rises"));
    assert.match(html, /href="\/w\/[^/]+\/p\/bell-watch-season-1\/scenes\/sc_02"/);
    assert.match(html, /href="\/w\/[^/]+\/p\/bell-watch-season-1\/scenes\/sc_04"/);
    assert.match(html, /class="fy-prodrail__item fy-prodrail__item--under fy-prodrail__item--press"/);
    assert.doesNotMatch(html, /class="fy-prodrail__new-scene"/, "there is no episode to own a nested press");
    assert.match(html, /New episode/);
  });

  it("distinguishes reviewing Takes from opening Generate", () => {
    const state = withMicrodrama([ONE]);
    const currentItemLabels = (html: string) =>
      [...html.matchAll(/<a[^>]*aria-current="page"[^>]*class="fy-prodrail__item[^"]*"[^>]*>[\s\S]*?<span class="fy-prodrail__label">([^<]*)/g)]
        .map((match) => match[1]);

    const takes = renderApp(state, `/w/${FIXTURE_WORLD_ID}/p/${PROD}/generate`);
    assert.deepEqual(currentItemLabels(takes), ["Takes"]);

    const generate = renderApp(state, `/w/${FIXTURE_WORLD_ID}/p/${PROD}/generate?view=bench`);
    assert.deepEqual(currentItemLabels(generate), ["Generate"]);
  });

  it("every other medium keeps its dashboard, having no season to be", () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions.find((candidate) => candidate.meta.id === "saltlight")!;
    const baseScene = legacySceneView(production.scenes[0]!)!;
    const earlier = { ...structuredClone(baseScene), id: "sc_02", number: 2, title: "Before the watch", shots: [] };
    production.scenes = [baseScene, earlier];
    const html = renderApp(state, `/w/${FIXTURE_WORLD_ID}/p/saltlight`);
    const labels = [...html.matchAll(/<span class="fy-prodrail__label">([^<]*)</g)].map((m) => m[1]);
    assert.equal(labels[0], "Dashboard");
    assert.ok(labels.includes("Overview"), "and its overview beside it");
    assert.match(html, new RegExp(`href="/w/${FIXTURE_WORLD_ID}/p/saltlight/scenes/sc_04"`));
    assert.match(html, /fy-prodrail__scenes fy-prodrail__scenes--production/);
    assert.match(html, /4 · The verse rises/);
    assert.ok(html.indexOf("2 · Before the watch") < html.indexOf("4 · The verse rises"), "film scenes use canonical order");
  });

  it("an empty season opens the conversation beside it (turn 99)", () => {
    // A board of dashed tiles says what is missing and not what to do about it. Turn 93 answered
    // that with a card naming Production Chat; turn 99 answers it with the panel itself, which
    // is the same answer without the trip.
    const world = FIXTURE_STATE.world!;
    const bare = withMicrodrama([]);
    const stripped: ClientState = {
      ...bare,
      world: {
        ...bare.world!,
        productions: bare.world!.productions.map((prod) =>
          prod.meta.id === PROD ? { ...prod, season: { version: 1, defaults: { episodeCount: 7 } } } : prod,
        ),
      },
    };
    void world;
    const html = renderApp(stripped, `/w/${FIXTURE_WORLD_ID}/p/${PROD}`);
    assert.match(html, /Let’s shape the season\. What is it about\?/, "Arke opens rather than a card explaining");
    assert.doesNotMatch(html, /is where the season gets shaped/, "the card that pointed at a page is gone");
    assert.match(html, /Create the first episode/);
  });
});

describe("what counts as day one (design turn 93)", () => {
  const production = FIXTURE_STATE.world!.productions[0]!;
  const empty = { ...production, scenes: [], takes: [], chapters: [], episodes: [], season: null };

  it("an untouched production is on day one", () => {
    assert.equal(isDayOne(empty), true);
  });

  it("a season with a question is not, though it has no scene, take or chapter", () => {
    // This is the whole defect: the check counted three things a microdrama can be a long way
    // into a season without having, so a written season still opened on "Nothing written yet".
    assert.equal(isDayOne({ ...empty, season: { version: 1, question: "Who rings the bell?" } }), false);
    assert.equal(isDayOne({ ...empty, season: { version: 1, ending: "She rings it herself." } }), false);
  });

  it("so is a season with episodes and nothing else", () => {
    assert.equal(isDayOne({ ...empty, episodes: [episode("ep_one", 1)] }), false);
  });

  it("and a season record carrying only its defaults still is", () => {
    // Defaults come from the create form, not from anybody deciding anything (SPEC-023 R-16).
    assert.equal(isDayOne({ ...empty, season: { version: 1, defaults: { episodeCount: 7 } } }), true);
  });
});

describe("story structure has a screen of its own (design turns 99, 281)", () => {
  const STRUCTURE = (prodId: string) => `/w/${FIXTURE_WORLD_ID}/p/${prodId}/story-structure`;

  it("the arcs grid is intact, on a screen of its own", () => {
    const html = render(
      withMicrodrama([ONE]),
      STRUCTURE("bell-watch-season-1"),
      <StoryStructureScreen />,
      "/w/:worldId/p/:prodId/story-structure",
    );
    assert.match(html, /data-screen="story-structure"/);
    assert.match(html, /Story structure/, "it says what it is");
    // Nothing about the grid changed — only where it is reached from.
    assert.match(html, /No arcs yet/, "the empty state the season used to hold behind a tab");
    assert.match(html, />Plan with Arke</, "and offers Arke, as a series' rail has no Develop");
    assert.doesNotMatch(html, /Develop is where they get decided/);
  });

  it("an episodic rail reaches it, and a production with no season has none (turn 281)", () => {
    // Turn 99 took the arcs off the season page and left the desktop rail no way to them. Turn 281
    // put the screen on the episodic rail, where the phone strip already had it (SPEC-001 R-7).
    const episodic = renderApp(withMicrodrama([ONE]), `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1`);
    assert.match(episodic, /fy-prodrail__label">Story structure</);
    assert.match(episodic, new RegExp(`href="/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1/story-structure"`));
    const plain = renderApp(withMicrodrama([]), `/w/${FIXTURE_WORLD_ID}/p/saltlight`);
    assert.doesNotMatch(plain, /Story structure/, "a production with no season has no lanes to hold");
  });

  it("the rail carries no chat item where the panel lands (turns 99, 100)", () => {
    const html = renderApp(withMicrodrama([ONE]), `/w/${FIXTURE_WORLD_ID}/p/bell-watch-season-1`);
    const labels = [...html.matchAll(/<span class="fy-prodrail__label">([^<]*)</g)].map((m) => m[1]);
    assert.ok(!labels.includes("Production Chat"), "not the name of an implementation");
    assert.ok(!labels.includes("Develop"), "and not a second door into a thread that is on the page");
    // A production with no season still reaches the thread the old way, under the new name.
    const plain = renderApp(withMicrodrama([]), `/w/${FIXTURE_WORLD_ID}/p/saltlight`);
    const plainLabels = [...plain.matchAll(/<span class="fy-prodrail__label">([^<]*)</g)].map((m) => m[1]);
    assert.ok(plainLabels.includes("Develop"), "a thing a person does");
    assert.ok(!plainLabels.includes("Production Chat"));
  });
});

describe("Arke is docked on the thing it is about (design turns 99, 100)", () => {
  const PROD = "bell-watch-season-1";

  it("the season carries the panel, with the season as its subject", () => {
    const html = render(withMicrodrama([ONE]), SEASON(PROD), <StoryScreen />, "/w/:worldId/p/:prodId/season");
    assert.match(html, /data-dock="conversation"/);
    assert.match(html, /Arke · Bell Watch — Season 1/, "the panel names what it is about");
    assert.match(html, /season · v1/, "and which version of it");
    assert.match(html, /Ask about the season/);
  });

  it("the episode carries the same panel, one level down", () => {
    const html = render(
      withMicrodrama([ONE]),
      `/w/${FIXTURE_WORLD_ID}/p/${PROD}/episodes/${ONE.id}`,
      <EpisodeDetailScreen />,
      "/w/:worldId/p/:prodId/episodes/:episodeId",
    );
    assert.match(html, /data-dock="conversation"/);
    assert.match(html, /Arke · Episode 01/, "the subject is the episode, not the season");
    assert.match(html, /Ask about the episode/);
  });

  it("a staged change is decided in the panel, on the page it changes", () => {
    // Before this it was decided on another screen entirely, which meant reading a list of
    // fields to find out what had happened to the thing you were looking at.
    const staged = stagedAgainst(
      `productions/${PROD}/season.json`,
      [["Question", "Who is ringing the drowned bell?"]],
      "Season · the question",
    );
    const html = render(
      withProposal(withMicrodrama([ONE]), staged),
      SEASON(PROD),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    assert.match(html, />Accept</, "the yes is in the panel");
    assert.match(html, />Discard</, "the ordinary gate actions stay together");
    assert.doesNotMatch(html, /nothing else changes/, "no caption under the gate's buttons (turn 137)");
    assert.match(html, /Who is ringing the drowned bell\?/);
    // The two rail states are still never up together (turn 91): a point is not a proposal.
    assert.doesNotMatch(html, /What it understood/, "the understanding gives way to the decision");
  });

  it("the panel keeps the wrap-up, and puts the understanding away rather than dropping it", () => {
    const html = render(withMicrodrama([ONE]), SEASON(PROD), <StoryScreen />, "/w/:worldId/p/:prodId/season");
    assert.match(html, /Wrap up/, "without it a conversation cannot become anything (turn 92)");
    assert.match(html, /What it understood/, "still reachable, behind a disclosure");
    assert.doesNotMatch(html, /talking changes nothing/, "and no longer says so beside the composer (issue 1008)");
  });
});

describe("the diff is the exception, not the default (design turn 101)", () => {
  const PROD = "bell-watch-season-1";

  /** A proposal that replaces words already on the record, which is what makes it destructive. */
  function amending(): StagedProposal {
    const staged = stagedAgainst(
      `productions/${PROD}/season.json`,
      [["Ending", "She rings to be found."]],
      "The season, as it stands",
    );
    return {
      ...staged,
      review: {
        targets: [
          {
            ...staged.review!.targets[0]!,
            action: "amend",
            fields: [{ field: "Ending", before: "She rings to be answered.", proposed: "She rings to be found." }],
          },
        ],
      },
    };
  }

  it("an additive change is a list of things, and no before-and-after anywhere", () => {
    const html = render(
      withProposal(withMicrodrama([ONE]), stagedAgainst(`productions/${PROD}/season.json`, [["Question", "Who?"]], "The season, as it stands")),
      SEASON(PROD),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    assert.match(html, /The season, as it stands/);
    assert.doesNotMatch(html, /replaces/, "nothing is being taken away, so nothing says so");
    assert.doesNotMatch(html, /Now: /, "and there is no before to show");
  });

  it("a change that overwrites what somebody wrote shows both values", () => {
    const html = render(
      withProposal(withMicrodrama([ONE]), amending()),
      SEASON(PROD),
      <StoryScreen />,
      "/w/:worldId/p/:prodId/season",
    );
    assert.match(html, /She rings to be found\./, "the words it would put there");
    assert.match(html, /She rings to be answered\./, "and the words it would take away");
    assert.match(html, /dom-review__was/, "the old value is identified on the field itself");
    assert.match(html, /dom-review__now/, "the proposed value is identified on the field itself");
  });
});
