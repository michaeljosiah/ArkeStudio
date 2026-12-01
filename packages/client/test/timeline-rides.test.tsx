import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  applyTimelineCommands,
  migrateLegacyCut,
  seedStoryPictureTimeline,
  trackEndFrame,
  type ClientMessage,
  type ClientState,
  type ProductionTimeline,
  type TimelineCommand,
} from "@arke-studio/contracts";
import { __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import { CutScreen } from "../src/screens/cut.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * A track's rides, a clip's tame, every clip of a track at one loudness, a picture's own sound
 * muted and a room laid, from the Inspector (SPEC-038 R-84, R-86, R-88..R-90). Each is one command
 * a person sends and the coordinator measures where it has to; what the coordinator sends back is
 * drawn on the lane and said in the Inspector.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { matchMedia: (query: string) => ({ matches: false, media: query }) });
Object.assign(dom.HTMLElement.prototype, { focus() {} });
Object.assign(Object.getPrototypeOf(dom.document.createElement("video")), { pause() {}, play: () => Promise.resolve() });
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, HTMLMediaElement: dom.HTMLMediaElement,
  Element: dom.Element, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true,
});

interface MountedCut { container: HTMLElement; root: Root; sent: ClientMessage[] }

const BELLS = "ar_01J8G0000000000000000000R1", BELLS_CLIP = "cl_ov-01J8G0000000000000000000A1";

async function mountCut(state: ClientState): Promise<MountedCut> {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect: () => {}, subscribe: () => {}, send: (json: string) => sent.push(JSON.parse(json) as ClientMessage) } as unknown as NonNullable<Window["arke"]>);
  __setStateForTest(state);
  const production = state.world!.productions[0]!;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[`/w/${state.world!.meta.worldId}/p/${production.meta.id}/cut`]}><Routes><Route path="/w/:worldId/p/:prodId/cut" element={<CutScreen />} /></Routes></MemoryRouter>);
  });
  return { container, root, sent };
}

async function close(screen: MountedCut): Promise<void> {
  await act(async () => screen.root.unmount());
  screen.container.remove();
}

const commandsSent = (screen: MountedCut) =>
  screen.sent.filter((message): message is Extract<ClientMessage, { kind: "timeline-command" }> => message.kind === "timeline-command");

function byLabel(within: ParentNode, label: string): HTMLButtonElement {
  const found = [...within.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.getAttribute("aria-label") === label || candidate.textContent?.trim() === label);
  assert.ok(found, `${label} is rendered`);
  return found;
}

/** Type into a labelled field and press Enter, as a person commits a figure. */
async function type(within: ParentNode, label: string, value: string): Promise<void> {
  const found = [...within.querySelectorAll("label")].find((row) => row.childNodes[0]?.textContent === label);
  assert.ok(found, `${label} is a field`);
  const input = document.getElementById(found.getAttribute("for")!) as HTMLInputElement;
  await act(async () => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { const event = new Event("keydown", { bubbles: true }); Object.assign(event, { key: "Enter" }); input.dispatchEvent(event); });
}

/** The fixture with its bells placed on a lane and migrated: one Ambience track, and the bells in the Library. */
function migratedState(): { state: ClientState; timeline: ProductionTimeline } {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const production = state.world!.productions[0]!;
  production.cut = { audio: [], overlays: [{ id: "ov_01J8G0000000000000000000A1", artifactId: BELLS, startSec: 1, endSec: 3, lane: 0, audio: "keep" }] } as typeof production.cut;
  const migrated = migrateLegacyCut(seedStoryPictureTimeline(production), production, state.world!.artifacts).timeline;
  // As the sound suite builds it: the bells in the Library, and a first edit, so the record is the saved one.
  const timeline = applyTimelineCommands(migrated, [{ kind: "add-to-library", items: [{ kind: "artifact", artifactId: BELLS }] }, { kind: "move-adjacent", clipId: "cl_sh-13", direction: "earlier" }]);
  production.timeline = { status: "ready", timeline };
  return { state, timeline };
}

/** The coordinator's answer to a command it took: a new revision. While a command is on its way the rows wait. */
async function advance(state: ClientState): Promise<void> {
  const saved = state.world!.productions[0]!.timeline;
  if (saved?.status === "ready") saved.timeline.revision += 1;
  await act(async () => __setStateForTest(structuredClone(state) as ClientState));
}

/** What the coordinator would send back after these commands. */
async function landed(state: ClientState, timeline: ProductionTimeline, commands: TimelineCommand[], options: { label?: string; notes?: string[] } = {}): Promise<ProductionTimeline> {
  const next = applyTimelineCommands(timeline, commands as never, options);
  state.world!.productions[0]!.timeline = { status: "ready", timeline: next };
  await act(async () => __setStateForTest(structuredClone(state) as ClientState));
  return next;
}

afterEach(() => {
  __setBridgeForTest(null);
  document.body.replaceChildren();
});

describe("a track's rides, a tame, a track's loudness, a picture's own sound and a laid room, from the Inspector", () => {
  it("adds a ride at the playhead, edits it as one whole ride, draws it on its lane, and takes it away (SPEC-038 R-84)", async () => {
    const { state, timeline } = migratedState(), rate = timeline.frameRate;
    const trackId = timeline.tracks.find((track) => track.clips.some((clip) => clip.id === BELLS_CLIP))!.id;
    const screen = await mountCut(state);
    try {
      await act(async () => screen.container.querySelector<HTMLButtonElement>(`[data-clip='${BELLS_CLIP}']`)!.click());
      const rides = screen.container.querySelector('[aria-label="Rides"]');
      assert.ok(rides, "a sound clip's track shows its rides");
      const inspector = screen.container.querySelector(".fy-cutinspect")!.innerHTML;
      assert.ok(inspector.indexOf("Track 1 dB quieter") < inspector.indexOf('aria-label="Rides"'), "with the track's level");
      await act(async () => byLabel(rides, "Add ride").click());
      const added = commandsSent(screen).at(-1)!;
      const command = added.commands[0]!;
      assert.equal(added.label, "Add ride");
      assert.ok(command.kind === "sound-ride" && /^rd_[0-9A-Z]{26}$/.test(command.rideId), JSON.stringify(command));
      assert.deepEqual(command.kind === "sound-ride" ? [command.trackId, command.ride] : null,
        [trackId, { startFrame: 0, durationFrames: 2 * rate, db: 3, inFrames: Math.round(rate / 2), outFrames: Math.round(rate / 2) }], "two seconds at the playhead, 3 dB up, half a second each way");

      // What the coordinator sends back: the lane draws it and the Inspector lists it.
      const ridden = await landed(state, timeline, [{ kind: "sound-ride", trackId, rideId: "rd_up", ride: { startFrame: rate, durationFrames: 4 * rate, db: 6, inFrames: rate, outFrames: rate } }]);
      const mark = screen.container.querySelector(`[data-track-id='${trackId}'] [data-ride='rd_up']`);
      assert.ok(mark, "the ride is drawn on its lane");
      assert.equal(mark.textContent, "+6 dB");
      assert.match(mark.getAttribute("style") ?? "", /--ride-in:\s*25%/);
      assert.match(screen.container.querySelector(`[data-track-id='${trackId}'] .fy-track__name`)!.getAttribute("title") ?? "", / · 1 ride$/);
      const one = screen.container.querySelector('[aria-label="Ride 1"]')!;
      assert.deepEqual([...one.querySelectorAll("label")].map((row) => row.childNodes[0]?.textContent), ["Level", "From", "To", "Ramp in", "Ramp out"]);
      // Each edit sends the whole ride, as the command takes it.
      await type(one, "Level", "-4");
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "sound-ride", trackId, rideId: "rd_up", ride: { startFrame: rate, durationFrames: 4 * rate, db: -4, inFrames: rate, outFrames: rate } }]);
      assert.equal(commandsSent(screen).at(-1)!.label, "Set ride level");
      await advance(state);
      await type(screen.container.querySelector('[aria-label="Ride 1"]')!, "To", "6");
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "sound-ride", trackId, rideId: "rd_up", ride: { startFrame: rate, durationFrames: 5 * rate, db: 6, inFrames: rate, outFrames: rate } }]);
      await advance(state);
      const sent = commandsSent(screen).length;
      await type(screen.container.querySelector('[aria-label="Ride 1"]')!, "Ramp in", "4");
      assert.equal(commandsSent(screen).length, sent, "a ramp that does not fit inside the ride refuses before it sends");
      await act(async () => byLabel(screen.container, "Remove ride 1").click());
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "sound-ride", trackId, rideId: "rd_up", ride: null }]);
      // A dip hangs down.
      await landed(state, ridden, [{ kind: "sound-ride", trackId, rideId: "rd_up", ride: { startFrame: rate, durationFrames: 4 * rate, db: -5, inFrames: 6, outFrames: 6 } }]);
      assert.equal(screen.container.querySelector("[data-ride='rd_up']")!.classList.contains("fy-ride--dip"), true);
    } finally {
      await close(screen);
    }
  });

  it("tames a sound clip, and sets every clip on its track to one loudness in one press (SPEC-038 R-86, R-89)", async () => {
    const { state, timeline } = migratedState();
    const track = timeline.tracks.find((value) => value.clips.some((clip) => clip.id === BELLS_CLIP))!;
    const screen = await mountCut(state);
    try {
      await act(async () => screen.container.querySelector<HTMLButtonElement>(`[data-clip='${BELLS_CLIP}']`)!.click());
      const inspector = screen.container.querySelector(".fy-cutinspect")!.innerHTML;
      assert.ok(inspector.indexOf('aria-label="Gate sound"') < inspector.indexOf('aria-label="Tame sound"'), "beside the gate");
      await act(async () => byLabel(screen.container, "Tame sound").click());
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "sound-tame", clipId: BELLS_CLIP, on: true }], "asked for, not made here: the coordinator measures it");
      assert.equal(commandsSent(screen).at(-1)!.label, "Tame sound");
      let current = await landed(state, timeline, [{ kind: "sound-tame", clipId: BELLS_CLIP, on: true, tame: { thresholdDb: -36, dips: [[0.5, 1.25, -9]] } }]);
      const tamed = screen.container.querySelector<HTMLButtonElement>(`[data-clip='${BELLS_CLIP}']`)!;
      assert.match(tamed.getAttribute("aria-label") ?? "", /, tamed$/);
      assert.equal([...tamed.querySelectorAll(".fy-typedclip__gain")].some((chip) => chip.textContent === "TAME"), true);
      assert.deepEqual([byLabel(screen.container, "Remove tame").getAttribute("aria-pressed"), byLabel(screen.container, "Remove tame").textContent], ["true", "On"]);

      // Every clip on the track: the target is the row's, and the press is one command for the whole track.
      await act(async () => byLabel(screen.container, "Every clip 1 LUFS quieter").click());
      await act(async () => byLabel(screen.container, "Every clip 1 LUFS quieter").click());
      const label = `Set every clip on ${track.name} to -22 LUFS`;
      await act(async () => byLabel(screen.container, label).click());
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "match-loudness", trackId: track.id, lufs: -22 }]);
      assert.equal(commandsSent(screen).at(-1)!.label, label);
      // What came back: the gains, and the entry that says what was left as it was, which the row counts.
      current = await landed(state, current, [{ kind: "set-clip-gain", clipId: BELLS_CLIP, gainDb: 4.2 }], { label, notes: ["Left as it was: Bells plays too little sound to measure a loudness from (cl_x)"] });
      assert.match(screen.container.querySelector(".fy-cutinspect")!.textContent ?? "", /1 left as it was/);
      void current;
    } finally {
      await close(screen);
    }
  });

  it("mutes a picture clip's own sound from the Inspector without detaching it, and turns it on again (SPEC-038 R-90)", async () => {
    const { state, timeline } = migratedState();
    // The shot with an accepted clip take: its picture plays from a video, with its own sound.
    const shot = timeline.tracks.find((track) => track.id === "tr_picture")!.clips.find((clip) => clip.id === "cl_sh-12")!;
    const screen = await mountCut(state);
    try {
      await act(async () => screen.container.querySelector<HTMLButtonElement>(`[data-clip='${shot.id}']`)!.click());
      const mute = byLabel(screen.container, "Mute own sound");
      assert.deepEqual([mute.getAttribute("aria-pressed"), mute.textContent], ["false", "On"]);
      await act(async () => mute.click());
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "set-clip-audio", clipId: shot.id, audio: "mute" }]);
      assert.equal(commandsSent(screen).at(-1)!.label, "Mute picture sound");
      assert.equal(screen.sent.some((message) => message.kind === "timeline-command" && message.commands.some((command) => command.kind === "detach-audio")), false, "nothing is detached");
      await landed(state, timeline, [{ kind: "set-clip-audio", clipId: shot.id, audio: "mute" }]);
      // The lane says so, to the eye and aloud.
      const chip = screen.container.querySelector<HTMLButtonElement>(`[data-clip='${shot.id}']`)!;
      assert.equal(chip.querySelector(".fy-cutseg__mute")?.textContent, "MUTE");
      assert.match(chip.getAttribute("aria-label") ?? "", /, own sound muted$/);
      const on = byLabel(screen.container, "Turn own sound on");
      assert.deepEqual([on.getAttribute("aria-pressed"), on.textContent], ["true", "Muted"]);
      await act(async () => on.click());
      assert.deepEqual(commandsSent(screen).at(-1)!.commands, [{ kind: "set-clip-audio", clipId: shot.id, audio: "keep" }]);
      assert.equal(commandsSent(screen).at(-1)!.label, "Keep picture sound");
    } finally {
      await close(screen);
    }
  });

  it("lays a room from the Inspector with nothing selected: beds from the Library, the film's length, two layers, tamed, and says what comes round (SPEC-038 R-88, R-92)", async () => {
    const { state, timeline } = migratedState();
    const screen = await mountCut(state);
    try {
      await act(async () => screen.container.querySelector<HTMLElement>(".fy-timeline__canvas")!.click());
      const room = screen.container.querySelector('[aria-label="Room"]')!;
      assert.ok(room, "a room is laid from the Cut's own panel");
      const inspector = screen.container.querySelector(".fy-cutinspect")!.innerHTML;
      assert.ok(inspector.indexOf('aria-label="Look"') < inspector.indexOf('aria-label="Room"'), "after the look");
      assert.equal(byLabel(room, "Lay room").disabled, true, "with no bed chosen there is nothing to lay");
      const use = [...room.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.getAttribute("aria-label")?.startsWith("Use "))!;
      const name = use.getAttribute("aria-label")!.slice("Use ".length);
      await act(async () => use.click());
      await act(async () => byLabel(room, "Two layers").click());
      assert.equal(byLabel(room, "Room tames its events").getAttribute("aria-pressed"), "true", "a room tames its events unless told not to");
      await act(async () => byLabel(room, "Room 1 LUFS louder").click());
      await act(async () => byLabel(room, "Lay room").click());
      const sent = commandsSent(screen).at(-1)!, command = sent.commands[0]!;
      if (command.kind !== "lay-room") assert.fail(JSON.stringify(command));
      assert.equal(sent.label, "Lay a tamed room");
      assert.equal(command.trackIds.length, 4, "two layers on four tracks");
      assert.ok(command.trackIds.every((id) => !timeline.tracks.some((track) => track.id === id)), "no Ambience track holds under speech here, so the room makes its own");
      const end = Math.max(...timeline.tracks.map((track) => trackEndFrame(track)));
      assert.deepEqual({ ...command, clipId: null, trackIds: null }, { kind: "lay-room", clipId: null, trackIds: null, sources: [{ artifactId: BELLS, label: name }], startFrame: 0, durationFrames: end, lufs: -32, tame: true });
      // Off lays the room as it always was. The coordinator answers first: while a command is on its way the rows wait.
      const saved = state.world!.productions[0]!.timeline;
      if (saved?.status === "ready") saved.timeline.revision += 1;
      await act(async () => __setStateForTest(structuredClone(state) as ClientState));
      await act(async () => byLabel(room, "Room tames its events").click());
      await act(async () => byLabel(room, "Lay room").click());
      assert.equal("tame" in commandsSent(screen).at(-1)!.commands[0]!, false);
      assert.equal(commandsSent(screen).at(-1)!.label, "Lay a room");
      // A room track already there, holding under speech and free over the stretch, is used before a new one is made.
      const held = await landed(state, timeline, [{ kind: "add-track", trackId: "tr_held", trackKind: "ambience", name: "Room A" }, { kind: "set-track", trackId: "tr_held", ducks: false }]);
      await act(async () => byLabel(room, "One layer").click());
      await act(async () => byLabel(room, "Lay room").click());
      const reused = commandsSent(screen).at(-1)!.commands[0]!;
      assert.ok(reused.kind === "lay-room" && reused.trackIds[0] === "tr_held" && reused.trackIds.length === 2 && reused.trackIds[1] !== "tr_held", JSON.stringify(reused));
      // What came back says what still comes round, and the panel says it under Lay room until the next edit (SPEC-038 R-92).
      const said = "Room at 0:00 repeats: needs 12 s of bed, has 3 s unheard";
      const notes = () => [...screen.container.querySelectorAll('[aria-label="Room"] .fy-cutinspect__note')].map((note) => note.textContent);
      const laid = await landed(state, held, [{ kind: "add-track", trackId: "tr_more", trackKind: "ambience", name: "Room B" }], { label: "Lay a room", notes: [said] });
      assert.deepEqual(notes(), [said]);
      await landed(state, laid, [{ kind: "set-track", trackId: "tr_more", name: "Room C" }], { label: "Rename track", notes: ["Renamed"] });
      assert.deepEqual(notes(), [], "another edit's lines are its own");
    } finally {
      await close(screen);
    }
  });
});
