import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  applyTimelineCommands,
  orderedShots,
  seedStoryPictureTimeline,
  storyTimelineFingerprint,
  type ClientMessage,
  type ClientState,
  type TimelineCommand,
} from "@arke-studio/contracts";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { ARTIFACT_DRAG_TYPE, LANE_DRAG_SOUND } from "../src/screens/editor-audio.js";
import { CutScreen } from "../src/screens/cut.js";
import { dialogRoot } from "./dialog-root.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * The target's editor behaviour (SPEC-039 §1.9, R-10, R-13, R-24, T-5, T-10, A-3): Generate's
 * hand-off assembles once as the editor opens; lanes refuse the wrong kind while a drag hovers
 * and take a drop that adds the lane; every drag has a click path to the same one command; the
 * export sheet is the delivery surface; a read line lands on Dialogue.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, {
  matchMedia: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
});
Object.assign(dom.HTMLElement.prototype, { focus() {}, scrollIntoView() {} });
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

interface Mounted {
  /** The body: where the sheets are drawn. The screen itself is in `host`. */
  container: HTMLElement;
  host: HTMLElement;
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
        </Routes>
      </MemoryRouter>,
    );
  });
  return { container: dialogRoot(container), host: container, root, sent };
}

async function close(screen: Mounted): Promise<void> {
  await act(async () => screen.root.unmount());
  screen.host.remove();
}

function commandsSent(screen: Mounted): TimelineCommand[][] {
  return screen.sent.filter((message): message is Extract<ClientMessage, { kind: "timeline-command" }> => message.kind === "timeline-command").map((message) => [...message.commands]);
}

function button(screen: Mounted, label: string): HTMLButtonElement {
  const found = [...screen.container.querySelectorAll<HTMLButtonElement>("button")].find(
    (candidate) => candidate.getAttribute("aria-label") === label || candidate.textContent?.trim() === label,
  );
  assert.ok(found, `a button labelled ${label}`);
  return found;
}

/** React's own handler for an element, so a drag the DOM cannot stage can still reach the lane. */
function reactProps(element: Element): Record<string, (event: unknown) => void> {
  const key = Object.keys(element).find((candidate) => candidate.startsWith("__reactProps$"));
  assert.ok(key, "the element is React's");
  return (element as unknown as Record<string, Record<string, (event: unknown) => void>>)[key]!;
}

function dragEvent(types: string[], artifactId: string, x = 50) {
  let dropEffect = "copy";
  const event = {
    preventDefault() {},
    clientX: x,
    dataTransfer: {
      types,
      getData: () => artifactId,
      get dropEffect() {
        return dropEffect;
      },
      set dropEffect(value: string) {
        dropEffect = value;
      },
    },
    currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 100 }) },
  };
  return event;
}

/** The story saved, the bells in the Library and once on a Music track, an empty Music 2 beside it. */
function savedState(): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  state.world!.artifacts.find(artifact => artifact.id === BELLS)!.mediaInfo = { durationSec: 2, hasAudio: true };
  const production = state.world!.productions[0]!;
  const shots = production.scenes.flatMap((scene) => orderedShots(scene).map((shot) => ({ kind: "shot" as const, shotId: shot.id })));
  production.timeline = {
    status: "ready",
    timeline: applyTimelineCommands(seedStoryPictureTimeline(production), [
      { kind: "add-to-library", items: [...shots, { kind: "artifact", artifactId: BELLS }] },
      { kind: "add-track", trackId: "tr_music", trackKind: "music", name: "Music" },
      { kind: "place", trackId: "tr_music", clip: { id: "cl_bells-1", startFrame: 0, durationFrames: 48, sourceInFrames: 0, source: { kind: "artifact", artifactId: BELLS, label: "harbour-bells.wav" }, gainDb: 0 } },
      { kind: "add-track", trackId: "tr_music-2", trackKind: "music", name: "Music 2" },
    ]),
  };
  return state;
}

function editedRuntimeState(): ClientState {
  const state = savedState();
  const production = state.world!.productions[0]!;
  const saved = production.timeline;
  assert.ok(saved && saved.status === "ready");
  production.timeline = {
    status: "ready",
    timeline: applyTimelineCommands(saved.timeline, [
      { kind: "trim", clipId: "cl_sh-13", edge: "end", deltaFrames: -1 },
      { kind: "duplicate", clipId: "cl_sh-12", newClipId: "cl_again" },
    ]),
  };
  return state;
}

afterEach(() => {
  __setBridgeForTest(null);
  document.body.replaceChildren();
});

describe("Generate hands off to the editor (R-44)", () => {
  it("previews a selected take and pins it only on approval from shot review", async () => {
    const state = structuredClone(FIXTURE_STATE);
    const takeId = state.world!.productions[0]!.selections.sh_12!.acceptedTakeId!;
    const search = `?placeTake=${takeId}&scene=sc_04&shot=sh_12`;
    const screen = await mount(state, search);
    try {
      assert.match(screen.container.textContent!, /Append the selected take for Scene 4 · Shot 12/);
      assert.equal(screen.sent.filter(m => m.kind === "timeline-command").length, 0);
      await act(async () => button(screen, "Approve placement").click());
      const batch = screen.sent.find(m => m.kind === "timeline-command");
      assert.ok(batch?.kind === "timeline-command");
      const placement = batch.commands[0];
      assert.ok(placement?.kind === "place" && placement.clip.source.kind === "take");
      assert.equal(placement.clip.source.takeId, takeId);
    } finally { await close(screen); }
    const stale = await mount(state, search.replace("sh_12", "sh_13"));
    try {
      assert.match(stale.container.textContent!, /selected take or its destination has changed/);
      assert.equal(stale.sent.filter(m => m.kind === "timeline-command").length, 0);
    } finally { await close(stale); }
  });
  it("sends one assembly for the scene as the editor opens, fenced by the story, and spends the query", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions[0]!;
    const sceneId = production.scenes[0]!.id;
    const screen = await mount(state, `?assemble=${sceneId}`);
    try {
      const assemblies = screen.sent.filter((message) => message.kind === "timeline-assemble");
      assert.equal(assemblies.length, 1, "one assembly, however many renders");
      const [sent] = assemblies;
      assert.ok(sent && sent.kind === "timeline-assemble");
      assert.equal(sent.sceneId, sceneId);
      assert.equal(sent.baseRevision, null, "nothing is saved yet");
      assert.equal(sent.sourceFingerprint, storyTimelineFingerprint(production));
    } finally {
      await close(screen);
    }
  });

  it("asks nothing for a production cut to a song: its shots are placed at the song's times (issue 3151)", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    state.world!.artifacts.find(artifact => artifact.id === BELLS)!.mediaInfo = { durationSec: 2, hasAudio: true };
    const production = state.world!.productions[0]!;
    production.meta.kind = "music-video";
    production.spine = { schemaVersion: 1, revision: 1, trackArtifactId: BELLS, markers: [], anchors: {}, updatedAt: "2026-11-15T10:00:00Z" };
    const screen = await mount(state, `?assemble=${production.scenes[0]!.id}`);
    try {
      assert.equal(screen.sent.some((message) => message.kind === "timeline-assemble" || message.kind === "timeline-command"), false);
      assert.doesNotMatch(screen.host.textContent ?? "", /Edit refused/);
    } finally {
      await close(screen);
    }
  });
});

describe("lanes as the target draws them (R-13, R-10)", () => {
  it("refuses sound over a picture lane while the drag hovers, and takes it on a sound lane", async () => {
    const screen = await mount(savedState());
    try {
      const picture = screen.container.querySelector<HTMLElement>('[data-track="picture"] .fy-track__lane')!;
      const refused = dragEvent([ARTIFACT_DRAG_TYPE, LANE_DRAG_SOUND], BELLS);
      await act(async () => reactProps(picture)["onDragOver"]!(refused));
      assert.equal(refused.dataTransfer.dropEffect, "none", "sound cannot land on picture");
      assert.match(screen.container.querySelector('[data-track="picture"] .fy-track__lane')?.textContent ?? "", /picture lanes take picture/);

      const music = screen.container.querySelector<HTMLElement>('[data-track-id="tr_music-2"] .fy-track__lane')!;
      const accepted = dragEvent([ARTIFACT_DRAG_TYPE, LANE_DRAG_SOUND], BELLS);
      await act(async () => reactProps(music)["onDragOver"]!(accepted));
      assert.equal(accepted.dataTransfer.dropEffect, "copy");
      await act(async () => reactProps(music)["onDrop"]!(accepted));
      const [batch] = commandsSent(screen);
      assert.ok(batch, "one batch was sent");
      assert.ok(batch, "the drop placed");
      assert.deepEqual(batch.map((command) => command.kind), ["place"]);
      assert.equal(batch[0]!.kind === "place" && batch[0]!.trackId, "tr_music-2");
    } finally {
      await close(screen);
    }
  });

  it("creates generic audio tracks on demand instead of fixed empty role lanes", async () => {
    const screen = await mount(savedState());
    try {
      assert.equal(screen.container.querySelector('[data-track="dialogue"]'), null);
      assert.equal(screen.container.querySelector('[data-track="ambience"]'), null);
      const strip = screen.container.querySelector<HTMLElement>('[data-track="new"] .fy-track__lane')!;
      await act(async () => reactProps(strip)["onDrop"]!(dragEvent([ARTIFACT_DRAG_TYPE, LANE_DRAG_SOUND], BELLS)));
      const [batch] = commandsSent(screen); assert.ok(batch);
      assert.deepEqual(batch.map(command => command.kind), ["add-track", "place"]);
      assert.equal(batch[0]!.kind === "add-track" && batch[0]!.trackKind, "audio");
      assert.equal(batch[0]!.kind === "add-track" && batch[0]!.name, "Audio 1");
    } finally { await close(screen); }
  });

  it("an empty extra lane can be removed; the base Picture track cannot", async () => {
    const screen = await mount(savedState());
    try {
      assert.equal([...screen.container.querySelectorAll('[aria-label="Remove Picture"]')].length, 0);
      assert.equal([...screen.container.querySelectorAll('[aria-label="Remove Music"]')].length, 0, "a lane holding a clip stays");
      await act(async () => button(screen, "Remove Music 2").click());
      const [batch] = commandsSent(screen);
      assert.ok(batch, "one batch was sent");
      assert.deepEqual(batch, [{ kind: "remove-track", trackId: "tr_music-2" }]);
    } finally {
      await close(screen);
    }
  });

  it("changes a clip role without moving or replacing its source", async () => {
    const screen = await mount(savedState());
    try {
      await act(async () => screen.container.querySelector<HTMLButtonElement>('[data-clip="cl_bells-1"]')!.click());
      const select = screen.container.querySelector<HTMLSelectElement>('[aria-label="Clip role"]')!;
      assert.ok(select);
      await act(async () => reactProps(select)["onChange"]!({ target: { value: "ambience" } }));
      const [batch] = commandsSent(screen);
      assert.deepEqual(batch, [{ kind: "set-clip-role", clipId: "cl_bells-1", role: "ambience" }]);
    } finally { await close(screen); }
  });
});

describe("keys the toolbar promises (R-17)", () => {
  it("V, B and H switch the tool; nothing edits behind an open sheet", async () => {
    const screen = await mount(savedState());
    try {
      // linkedom's Event carries no key of its own; the property is defined the way the other suites do it.
      const press = (key: string) =>
        act(async () => {
          const event = new Event("keydown");
          Object.defineProperty(event, "key", { value: key });
          window.dispatchEvent(event);
          await Promise.resolve();
        });
      await press("b");
      assert.equal(button(screen, "Blade").getAttribute("aria-pressed"), "true");
      await press("v");
      assert.equal(button(screen, "Select").getAttribute("aria-pressed"), "true");
      await act(async () => screen.container.querySelector<HTMLButtonElement>('[data-clip="cl_bells-1"]')!.click());
      await press("?");
      assert.ok(screen.container.querySelector(".fy-editordialog"), "the keys sheet is up");
      await press("Delete");
      assert.equal(commandsSent(screen).length, 0, "Delete behind the sheet deletes nothing");
      await press("Escape");
      assert.equal(screen.container.querySelector(".fy-editordialog"), null);
    } finally {
      await close(screen);
    }
  });
});

describe("the export sheet (R-24, T-5)", () => {
  it("shows a rounded runtime and shot coverage for an edited timeline (#707)", async () => {
    const screen = await mount(editedRuntimeState());
    try {
      await act(async () => button(screen, "Export film").click());
      const dialog = screen.container.querySelector<HTMLElement>(".fy-editordialog");
      assert.ok(dialog);
      assert.match(dialog.textContent ?? "", /14s · 1 of 2 shots/);
      assert.doesNotMatch(dialog.textContent ?? "", /13\.958333333333/);
    } finally {
      await close(screen);
    }
  });

  it("opens from the header, carries the chips, and sends the export it describes", async () => {
    const screen = await mount(savedState());
    try {
      await act(async () => button(screen, "Export film").click());
      const sheet = screen.container.querySelector<HTMLElement>('[data-testid="export-sheet"]');
      assert.ok(sheet, "the sheet is up");
      const chips = [...sheet.querySelectorAll<HTMLButtonElement>(".fy-exsheet__chip")].map((chip) => chip.textContent?.trim());
      assert.ok(chips.some((chip) => /review/.test(chip ?? "")), "resolution chips");
      assert.ok(chips.includes("Stereo · ducked") && chips.includes("Stereo · flat"), "the mix chips");
      await act(async () => [...sheet.querySelectorAll<HTMLButtonElement>(".fy-exsheet__chip")].find((chip) => /master/.test(chip.textContent ?? ""))!.click());
      await act(async () => [...sheet.querySelectorAll<HTMLButtonElement>(".fy-exsheet__chip")].find((chip) => chip.textContent === "Stereo · flat")!.click());
      const [mix] = commandsSent(screen);
      assert.deepEqual(mix, [{ kind: "set-mix", mix: { speechFirst: false } }], "the audio chip is a timeline command");
      // The mix command is in flight; the export waits for the snapshot that answers it (round three).
      const ctaPending = [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-libpick__confirm")].find((candidate) => /Export/.test(candidate.textContent ?? ""))!;
      assert.equal(ctaPending.disabled, true, "no export while a command is pending");
      const answered = savedState();
      const saved = answered.world!.productions[0]!.timeline;
      assert.ok(saved && saved.status === "ready");
      answered.world!.productions[0]!.timeline = { status: "ready", timeline: { ...saved.timeline, revision: saved.timeline.revision + 1 } };
      await act(async () => __setStateForTest(answered));
      const cta = [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-libpick__confirm")].find((candidate) => /Export/.test(candidate.textContent ?? ""))!;
      await act(async () => cta.click());
      const exported = screen.sent.find((message) => message.kind === "export-cut");
      assert.ok(exported && exported.kind === "export-cut", "the export was sent");
      assert.equal(exported.preset, "master");
      assert.equal(screen.container.querySelector('[data-testid="export-sheet"]'), null, "the sheet closes");
    } finally {
      await close(screen);
    }
  });

  it("says why nothing can be exported from an empty first state, and opens from the Exports address", async () => {
    const screen = await mount(structuredClone(FIXTURE_STATE) as ClientState, "?export=1");
    try {
      const sheet = screen.container.querySelector<HTMLElement>('[data-testid="export-sheet"]');
      assert.ok(sheet, "the sheet opens from the query");
      assert.match(sheet.textContent ?? "", /Nothing on the timeline yet/);
      const cta = [...sheet.parentElement!.querySelectorAll<HTMLButtonElement>(".fy-libpick__confirm")].find((candidate) => /Export/.test(candidate.textContent ?? ""))!;
      assert.equal(cta.disabled, true);
    } finally {
      await close(screen);
    }
  });
});

describe("spoken lines in the Library (R-1, R-8)", () => {
  it("names the accepted take by its review number in the Library (#1005)", async () => {
    const state = savedState();
    const production = state.world!.productions[0]!;
    const [shotId, selection] = Object.entries(production.selections).find(([, selected]) => selected.acceptedTakeId)!;
    const first = production.takes.find((take) => take.id === selection.acceptedTakeId)!;
    const second = { ...first, id: "tk_01J8G0000000000000000000V2" as typeof first.id };
    production.takes = [first, second];
    production.selections[shotId] = { ...selection, acceptedTakeId: second.id };
    const screen = await mount(state, "?library=all");
    try {
      const row = screen.container.querySelector(`[data-library-item="shot:${shotId}"]`)!;
      assert.match(row.textContent!, /Take 2/);
      assert.doesNotMatch(row.textContent!, /tk_/);
    } finally { await close(screen); }
  });
  it("lists read lines with the Voice role and reuses the generic track for later placements", async () => {
    const state = savedState();
    const production = state.world!.productions[0]!;
    assert.ok(production.timeline?.status === "ready");
    production.timeline.timeline.tracks = production.timeline.timeline.tracks.filter(track => track.kind === "picture");
    const spoken = production.scenes.flatMap((scene) => orderedShots(scene)).find((shot) => (shot.audio?.kind === "vo" || shot.audio?.kind === "dialogue") && shot.audio.line);
    assert.ok(spoken, "the fixture has a spoken line");
    production.takes.push({
      ...production.takes[0]!,
      id: "tk_01J8G0000000000000000000V1" as never,
      coversShots: [spoken.id],
      kind: "voice",
      provider: "kokoro",
      model: "kokoro-82m",
      media: "speech.wav",
      completedAt: "2026-09-01T12:00:00Z",
    } as never);
    const screen = await mount(state, "?library=audio");
    try {
      const row = screen.container.querySelector<HTMLElement>(`[data-library-item="line:${spoken.id}"]`);
      assert.ok(row, "the line is a row");
      assert.equal(row.querySelector(".fy-artrow__status")?.textContent, "read");
      assert.equal(row.querySelector(".fy-artrow__voice")?.textContent, "Again");
      await act(async () => row.querySelector<HTMLButtonElement>(".fy-artrow__pick")!.click());
      const add = [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artrow__actions button")].find((candidate) => candidate.textContent?.includes("Add to timeline"));
      assert.ok(add, "a read line can be placed");
      await act(async () => add.click());
      const [batch] = commandsSent(screen);
      assert.ok(batch, "one batch was sent");
      assert.deepEqual(batch.map((command) => command.kind), ["add-track", "place"]);
      assert.equal(batch[0]!.kind === "add-track" && batch[0]!.trackKind, "audio");
      assert.equal(batch[1]!.kind === "place" && batch[1]!.clip.role, "dialogue");
      assert.equal(batch[1]!.kind === "place" && batch[1]!.clip.source.kind === "take" && batch[1]!.clip.source.takeId, "tk_01J8G0000000000000000000V1");
      assert.ok(batch[0]?.kind === "add-track" && batch[1]?.kind === "place");
      production.timeline.timeline = applyTimelineCommands(production.timeline.timeline, [batch[0], batch[1]]);
      await act(async () => __setStateForTest(structuredClone(state)));
      await act(async () => button(screen, "Add to timeline").click());
      const next = commandsSent(screen).at(-1)!;
      assert.equal(next.length, 1, "the next line reuses the existing track");
      assert.ok(next[0]?.kind === "place" && batch[1]?.kind === "place");
      assert.equal(next[0].trackId, batch[1].trackId);
      assert.equal(next[0].clip.startFrame, batch[1].clip.startFrame + batch[1].clip.durationFrames, "the next line starts in the next free span");
    } finally {
      await close(screen);
    }
  });
});

describe("the picker and the keys sheet, round two", () => {
  it("unchecking an item in the Library removes it, and Cancel forgets a draft", async () => {
    const screen = await mount(savedState());
    try {
      await act(async () => button(screen, "Add shots").click());
      const box = (): HTMLInputElement => {
        const row = [...screen.container.querySelectorAll<HTMLLabelElement>(".fy-libpick__row")].find((candidate) => candidate.textContent?.includes("SH 12"));
        const input = row?.querySelector<HTMLInputElement>("input");
        assert.ok(input, "the SH 12 row is in the picker");
        return input;
      };
      assert.equal(box().checked, true, "a shot already in the Library shows checked");
      await act(async () => box().click());
      await act(async () => button(screen, "Cancel").click());
      await act(async () => button(screen, "Add shots").click());
      assert.equal(box().checked, true, "Cancel forgot the unchecking");
      await act(async () => box().click());
      await act(async () => button(screen, "Update the library").click());
      const [batch] = commandsSent(screen);
      assert.deepEqual(batch, [{ kind: "remove-from-library", items: [{ kind: "shot", shotId: "sh_12" }] }]);
    } finally {
      await close(screen);
    }
  });

  it("? closes the keys sheet it opened", async () => {
    const screen = await mount(savedState());
    try {
      const press = (key: string) =>
        act(async () => {
          const event = new Event("keydown");
          Object.defineProperty(event, "key", { value: key });
          window.dispatchEvent(event);
          await Promise.resolve();
        });
      await press("?");
      assert.ok(screen.container.querySelector(".fy-editordialog"));
      await press("?");
      assert.equal(screen.container.querySelector(".fy-editordialog"), null);
    } finally {
      await close(screen);
    }
  });

  it("a shot added from the Library lands after the clip under the playhead", async () => {
    const state = structuredClone(FIXTURE_STATE) as ClientState;
    const production = state.world!.productions[0]!;
    const seeded = seedStoryPictureTimeline(production);
    const first = seeded.tracks[0]!.clips[0]!;
    production.timeline = {
      status: "ready",
      timeline: applyTimelineCommands(
        { ...seeded, tracks: [{ ...seeded.tracks[0]!, id: "tr_saved-picture", clips: [first] }] },
        [{ kind: "add-to-library", items: [{ kind: "shot", shotId: "sh_12" }, { kind: "shot", shotId: "sh_13" }] }],
      ),
    };
    const screen = await mount(state);
    try {
      await act(async () => screen.container.querySelector<HTMLButtonElement>('[data-library-item="shot:sh_13"] .fy-artrow__pick')!.click());
      const add = [...screen.container.querySelectorAll<HTMLButtonElement>(".fy-artrow__actions button")].find((candidate) => candidate.textContent?.includes("Add to timeline"));
      assert.ok(add, "the unplaced shot can be added");
      await act(async () => add.click());
      const [batch] = commandsSent(screen);
      assert.ok(batch && batch[0]!.kind === "place");
      assert.equal(batch[0].trackId, "tr_saved-picture");
      assert.equal(batch[0]!.kind === "place" && batch[0]!.clip.startFrame, first.startFrame + first.durationFrames, "it slides past the clip at the playhead");
    } finally {
      await close(screen);
    }
  });
});

describe("the Library sees what the production sees", () => {
  it("leaves another production's scoped file out of the rows", async () => {
    const state = savedState();
    state.world!.artifacts.push({
      id: "ar_01J8G0000000000000000000R8",
      kind: "audio",
      file: "other-scratch.wav",
      hash: "sha256:d1d24c90a13e58f8",
      origin: { by: "user" },
      links: [],
      production: "someone-else",
      created: "2026-07-29T11:02:00Z",
    } as never);
    const screen = await mount(state);
    try {
      // Every file the production can see is a row without a picker (issue 1033); a file scoped
      // to another production is not one of them (SPEC-020 R-13).
      const rows = [...screen.container.querySelectorAll<HTMLElement>("[data-library-item]")].map((row) => row.dataset["libraryItem"]);
      assert.ok(rows.includes(`artifact:${BELLS}`), "the world's own file is offered");
      assert.ok(!rows.includes("artifact:ar_01J8G0000000000000000000R8"), "another production's scratch is not");
      // The shot picker lists shots and nothing else: artifacts no longer need picking.
      await act(async () => button(screen, "Add shots").click());
      const picked = [...screen.container.querySelectorAll<HTMLElement>(".fy-libpick__row")].map((row) => row.textContent ?? "");
      assert.ok(picked.length > 0 && picked.every((row) => /^SH \d+/.test(row)), "only shots are picked");
    } finally {
      await close(screen);
    }
  });
});
