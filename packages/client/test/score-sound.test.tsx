import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { seedStoryPictureTimeline, type ProductionBundle, type SceneRecord, type SceneScore, type ScorePatch, type ScoreSpot, type WorldBundle } from "@arke-studio/contracts";
import { SceneScoreSound } from "../src/screens/scene-workspace/score-sound.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * The Score's Sound view (design turn 294a, step 1): the scene as cut on its clock, a lane for each
 * person who speaks with their lines in the shots that play them, outlined until cues time them, then
 * Effects, Room and Music. A scene the cut has no stretch of draws nothing.
 *
 * Step 2 (294b): cues, placed by hand. Each is drawn where the cut plays its take's moment, a press
 * on a lane opens an empty one, and an open cue is nudged, made loud or soft, and deleted, each change
 * written a moment after the last.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });

const AT = "2026-12-17T12:00:00Z";
const world = structuredClone(FIXTURE_STATE.world!) as WorldBundle;
const creek = { id: "sc_creek", number: 1, order: 1, slug: "creek", title: "The creek", status: "accepted", version: 1,
  shots: [{ id: "sh_1", number: 1, title: "Wait", description: "Wait.", durationSec: 2 }, { id: "sh_2", number: 2, title: "Lips", description: "Lips.", durationSec: 4 }] } as unknown as SceneRecord;
const production = { ...structuredClone(world.productions[0]!), scenes: [creek], takes: [], meta: { ...world.productions[0]!.meta, frameRate: 24, created: AT, updated: AT } } as ProductionBundle;
const timeline = seedStoryPictureTimeline(production);
const speaker = world.sheets.find(sheet => sheet.type === "character")!.id;
const score = { beats: [{ number: 1, name: "One", shotIds: ["sh_1", "sh_2"], lines: [
  { key: "l1", kind: "dialogue", speaker, text: "Wait.", added: false, shotId: "sh_1", blockId: "blk_wait" },
  { key: "l2", kind: "dialogue", speaker, text: "You have something on your lips.", added: true, shotId: "sh_2" },
] }], setUps: [], setUpOf: new Map([["sh_1", "A"], ["sh_2", "B"]]), spoken: 2, recorded: true } as unknown as SceneScore;

let root: Root | null = null, container: HTMLElement | null = null;
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); root = null; container = null; });
const view0 = (props: Partial<Parameters<typeof SceneScoreSound>[0]> = {}) => <SceneScoreSound world={world} production={production} scene={creek} score={score} artifacts={[]} timeline={timeline}
  locked={false} refusalVersion={0} onScore={() => true} {...props} />;
/** A handler as React holds it: linkedom raises no pointer or input event React listens for. */
async function fire(el: Element, handler: "onClick" | "onChange" | "onKeyDown", event: Record<string, unknown> = {}): Promise<void> {
  const key = Object.keys(el).find(candidate => candidate.startsWith("__reactProps$"))!;
  await act(async () => (el as unknown as Record<string, Record<string, (event: unknown) => void>>)[key]![handler]!({ target: el, currentTarget: el, shiftKey: false, preventDefault() {}, stopPropagation() {}, ...event }));
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 450)); });
async function render(node: React.ReactNode): Promise<HTMLElement> {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(node));
  return container;
}

describe("the Score's Sound view", () => {
  it("draws the scene's cut on its clock, each shot's set-up, and a speaker's lines outlined in their shots", async () => {
    const view = await render(view0());
    assert.match(view.querySelector(".fy-sound__sum")?.textContent ?? "", /^6 s · 2 shots$/);
    assert.deepEqual([...view.querySelectorAll(".fy-sound__shot b")].map(b => b.textContent), ["A", "B"]);
    const lines = [...view.querySelectorAll(".fy-sound__line")];
    assert.deepEqual(lines.map(line => line.getAttribute("title")), ["Wait.", "You have something on your lips."]);
    assert.deepEqual(lines.map(line => (line as HTMLElement).style.left), ["0%", `${(2 / 6) * 100}%`]);
    assert.deepEqual(lines.map(line => line.getAttribute("data-timed")), ["false", "false"], "untimed until cues come");
    assert.equal(lines[1]!.querySelector(".fy-score__added")?.textContent, "+");
    assert.deepEqual([...view.querySelectorAll(".fy-sound__row[data-lane]")].map(row => row.getAttribute("data-lane")), [speaker, "effect", "room", "music"]);
  });

  it("draws nothing for a scene the cut has no stretch of", async () => {
    const view = await render(view0({ scene: { ...creek, id: "sc_other" } as SceneRecord }));
    assert.equal(view.innerHTML, "");
  });

  describe("cues placed by hand (294b)", () => {
    const T1 = "tk_01J8E0000000000000000000T1", T2 = "tk_01J8E0000000000000000000T2";
    const take = (id: string, shotId: string) => ({ id, jobId: "jb_01J8E0000000000000000000J1", coversShots: [shotId], kind: "clip", provider: "fal", model: "m",
      provenance: { canonRevision: 1, sheets: {} }, prompt: "p", references: [], params: {}, cost: { estimatedMicroUsd: 1, actualMicroUsd: null }, dispatchedAt: AT, media: "clip.mp4" });
    const shot = { ...production, takes: [take(T1, "sh_1"), take(T2, "sh_2")], selections: { sh_1: { acceptedTakeId: T1, trimInSec: 0 }, sh_2: { acceptedTakeId: T2, trimInSec: 0 } } } as unknown as ProductionBundle;
    const spot = (id: string, lane: ScoreSpot["lane"], takeId: string, atSec: number, extra: Partial<ScoreSpot> = {}): ScoreSpot => ({ id, lane, takeId, atSec, by: "person", ...extra });
    const spotted = (spots: ScoreSpot[]) => ({ ...creek, score: { spots } }) as SceneRecord;
    const all = [
      spot("sp_wait", "line", T1, 0.5, { blockId: "blk_wait", endSec: 1 }),
      spot("sp_crack", "effect", T2, 1, { what: "Plastic bottle cracks in his fist", loud: "loud", by: "arke" }),
      spot("sp_room", "room", T1, 0, { what: "Creek at night" }),
      spot("sp_dip", "room", T2, 0.5, { endSec: 2, dip: true }),
      spot("sp_none", "music", T1, 0, { none: true }),
    ];

    it("draws every cue where the cut plays its take's moment, and times a line by its spot", async () => {
      const page = await render(view0({ production: shot, scene: spotted(all) }));
      assert.match(page.querySelector(".fy-sound__sum")?.textContent ?? "", /^6 s · 2 shots · 5 cues$/);
      assert.deepEqual([...page.querySelectorAll(".fy-sound__line")].map(line => [line.getAttribute("data-timed"), (line as HTMLElement).style.left]), [["true", `${(0.5 / 6) * 100}%`], ["false", `${(2 / 6) * 100}%`]]);
      const crack = page.querySelector(".fy-sound__fx") as HTMLElement;
      assert.equal(crack.textContent, "Plastic bottle cracks in his fist");
      assert.equal(crack.style.left, "50%", "the second take's 1 s plays at 3 s, a second into its shot");
      assert.equal(page.querySelector(".fy-sound__room")?.textContent, "Creek at night");
      assert.equal(page.querySelector(".fy-sound__dip")?.textContent, "Falls away");
      assert.equal(page.querySelector(".fy-sound__none")?.textContent, "None");
    });

    it("opens a cue on its frame with who placed it, and writes a nudge a moment after the last press", async () => {
      const written: ScorePatch[] = [];
      const page = await render(view0({ production: shot, scene: spotted(all), onScore: patch => { written.push(patch); return true; } }));
      await fire(page.querySelector(".fy-sound__fx")!, "onClick");
      const panel = page.querySelector("[data-testid=sound-cue]")!;
      assert.equal((panel.querySelector(".fy-sound__what") as HTMLInputElement).value, "Plastic bottle cracks in his fist");
      assert.equal(panel.querySelector(".fy-sound__from")?.textContent, "Arke");
      assert.equal(panel.querySelector(".fy-sound__cuerow b")?.textContent, "3.00 s · shot 2");
      assert.equal(panel.querySelector("[aria-label=Loud] [aria-pressed=true]")?.textContent, "Loud");
      assert.ok(page.querySelector(".fy-sound__play"), "a line down the board through its moment");
      const later = panel.querySelector("[aria-label='A frame later']")!;
      await fire(later, "onClick");
      await fire(page.querySelector("[aria-label='A frame later']")!, "onClick");
      assert.equal(page.querySelector(".fy-sound__cuerow b")?.textContent, "3.08 s · shot 2", "two frames at 24 a second");
      assert.equal(written.length, 0, "nothing is written while the presses come");
      await settle();
      assert.deepEqual(written, [{ spots: { sp_crack: { lane: "effect", takeId: T2, atSec: 1.083, endSec: null, what: "Plastic bottle cracks in his fist", blockId: null,
        loud: "loud", near: null, offScreen: false, dip: false, none: false, by: "arke" } } }], "one write for the run, still Arke's cue");
    });

    it("opens an empty cue from a press on a lane, keeps it once it says what it is, and deletes a kept one", async () => {
      const written: ScorePatch[] = [];
      const page = await render(view0({ production: shot, scene: spotted([all[2]!]), onScore: patch => { written.push(patch); return true; } }));
      const track = page.querySelector(".fy-sound__row[data-lane=effect] .fy-sound__track")!;
      Object.assign(track, { getBoundingClientRect: () => ({ left: 100, width: 600, top: 0, height: 30, right: 700, bottom: 30 }) });
      await fire(track, "onClick", { clientX: 100 + 300 });
      const input = page.querySelector(".fy-sound__what") as HTMLInputElement;
      assert.equal(input.value, "");
      assert.equal(page.querySelector(".fy-sound__from"), null, "nobody has placed it until it is kept");
      assert.equal(page.querySelector(".fy-sound__cuerow b")?.textContent, "3.00 s · shot 2");
      await settle();
      assert.equal(written.length, 0, "an effect that says nothing is not kept");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, "Leather seat creaks");
      await fire(input, "onChange");
      await settle();
      const [patch] = written;
      const [id, made] = Object.entries(patch!.spots!)[0]!;
      assert.match(id, /^sp_[a-z0-9]+$/);
      assert.deepEqual([made!.lane, made!.takeId, made!.atSec, made!.what, made!.by], ["effect", T2, 1, "Leather seat creaks", "person"]);

      // A kept cue, opened, is deleted.
      await fire(page.querySelector(".fy-sound__room")!, "onClick");
      await fire(page.querySelector("[aria-label=Delete]")!, "onClick");
      assert.deepEqual(written.at(-1), { spots: { sp_room: null } });
      assert.equal(page.querySelector("[data-testid=sound-cue]"), null);
    });

    it("places nothing while the scene cannot be written", async () => {
      const page = await render(view0({ production: shot, scene: spotted([]), locked: true }));
      const track = page.querySelector(".fy-sound__row[data-lane=effect] .fy-sound__track")!;
      assert.equal(track.getAttribute("data-pressable"), null);
      Object.assign(track, { getBoundingClientRect: () => ({ left: 0, width: 600, top: 0, height: 30, right: 600, bottom: 30 }) });
      await fire(track, "onClick", { clientX: 300 });
      assert.equal(page.querySelector("[data-testid=sound-cue]"), null);
    });

    it("lets go of an unkept cue deleted before its write was due, and writes nothing (codex on PR 3700)", async () => {
      const written: ScorePatch[] = [];
      const page = await render(view0({ production: shot, scene: spotted([]), onScore: patch => { written.push(patch); return true; } }));
      const track = page.querySelector(".fy-sound__row[data-lane=effect] .fy-sound__track")!;
      Object.assign(track, { getBoundingClientRect: () => ({ left: 0, width: 600, top: 0, height: 30, right: 600, bottom: 30 }) });
      await fire(track, "onClick", { clientX: 300 });
      const input = page.querySelector(".fy-sound__what") as HTMLInputElement;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set?.call(input, "A knock");
      await fire(input, "onChange");
      // Delete pressed on a nudge before the write is due.
      await fire(page.querySelector(".fy-sound")!, "onKeyDown", { key: "Delete", target: page.querySelector("[aria-label='A frame later']") });
      assert.equal(page.querySelector("[data-testid=sound-cue]"), null);
      await settle();
      assert.deepEqual(written, []);
    });

    it("stops writing a cue once its write lands, follows what others write to it, and closes when they delete it (codex on PR 3700)", async () => {
      const written: ScorePatch[] = [];
      const onScore = (patch: ScorePatch) => { written.push(patch); return true; };
      const crack = all[1]!;
      const page = await render(view0({ production: shot, scene: spotted([crack]), onScore }));
      await fire(page.querySelector(".fy-sound__fx")!, "onClick");
      await fire(page.querySelector("[aria-label='A frame later']")!, "onClick");
      await settle();
      assert.equal(written.length, 1);
      const landed = { ...crack, atSec: written[0]!.spots!.sp_crack!.atSec! };
      await act(async () => root!.render(view0({ production: shot, scene: spotted([landed]), onScore })));
      // Another window moves it a second on: the open cue follows, and writes nothing back.
      await act(async () => root!.render(view0({ production: shot, scene: spotted([{ ...crack, atSec: 2 }]), onScore })));
      await settle();
      assert.equal(written.length, 1, "nothing is written back over another's change");
      assert.equal(page.querySelector(".fy-sound__cuerow b")?.textContent, "4.00 s · shot 2");
      await act(async () => root!.render(view0({ production: shot, scene: spotted([]), onScore })));
      await settle();
      assert.equal(page.querySelector("[data-testid=sound-cue]"), null, "deleted elsewhere, it closes");
      assert.equal(written.length, 1, "and is not brought back");
    });

    it("outlines the cues Arke's waiting card would place, and only those (294a)", async () => {
      const page = await render(view0({ production: shot, scene: spotted(all), locked: true, proposed: new Set(["sp_wait", "sp_crack", "sp_dip"]) }));
      const outlined = [...page.querySelectorAll("[data-proposed]")].map(mark => mark.className);
      assert.deepEqual(outlined, ["fy-sound__line", "fy-sound__fx", "fy-sound__dip"], "its line, its effect and its dip; the room and none it leaves as they are");
      const quiet = await render(view0({ production: shot, scene: spotted(all) }));
      assert.equal(quiet.querySelectorAll("[data-proposed]").length, 0, "with no card waiting, nothing is outlined");
    });

    it("asks Arke for the dub from its head, priced as the card will quote it, once there is something to hear (294b)", async () => {
      const dubModel = { id: "seed-audio-1.5-dub", provider: "fal", capability: "scene-dub", displayName: "Seed Audio 1.5 dubbing",
        accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perSecond", microUsdPerSecond: 10000 } } as never;
      const asked: string[] = [];
      const page = await render(view0({ production: shot, scene: spotted(all), dubModel, onAskArke: (text) => { asked.push(text); } }));
      const press = page.querySelector(".fy-sound__dub") as HTMLButtonElement;
      assert.equal(press.textContent, "Dub scene · $0.06", "6 s at $0.60 a minute");
      await fire(press, "onClick");
      assert.equal(asked.length, 1);
      assert.match(asked[0]!, /^Dub scene 1, "The creek": read get_scene_sound and propose one production-audio-generation card, operation dub/);
      const waiting = await render(view0({ production: shot, scene: spotted(all), dubModel, onAskArke: () => {}, locked: true }));
      assert.equal((waiting.querySelector(".fy-sound__dub") as HTMLButtonElement).disabled, true, "not while a card waits");
      const silent = await render(view0({ production: shot, scene: spotted([]), dubModel, onAskArke: () => {} }));
      assert.equal((silent.querySelector(".fy-sound__dub") as HTMLButtonElement).disabled, true, "nothing spotted, nothing to dub");
      const off = await render(view0({ production: shot, scene: spotted(all), onAskArke: () => {} }));
      assert.equal(off.querySelector(".fy-sound__dub"), null, "no route, no press");
    });
  });
});
