import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { applyTimelineCommands, estimateMicroUsd, formatMicroUsd, seedStoryPictureTimeline, type ArtifactSidecar, type ClientMessage, type ClientState, type ProductionBundle, type SceneRecord, type SceneScore, type ScorePatch, type ScoreSpot, type WorldBundle } from "@arke-studio/contracts";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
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
    assert.match(view.textContent!, /Outlined lines use rehearsal timing/);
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

    it("lays the dub on the Cut once it is back, sent only at the split's price it shows (294d)", async () => {
      const dubModel = { id: "seed-audio-1.5-dub", provider: "fal", capability: "scene-dub", displayName: "Seed Audio 1.5 dubbing",
        accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perSecond", microUsdPerSecond: 10000 } } as never;
      const splitModel = { id: "seed-audio-1.5-separation", provider: "fal", capability: "sound-separation", displayName: "Seed Audio 1.5 separation",
        accepts: { referenceImages: 0, referenceAudio: 1, startFrame: false, endFrame: false }, limits: {}, pricing: { kind: "perSecond", microUsdPerSecond: 834 } } as never;
      const dub = { id: "ar_01J8E0000000000000000000D1", kind: "audio", file: "dub.wav", hash: "sha256:0", origin: "generated", links: [], production: production.meta.id,
        created: AT, mediaInfo: { durationSec: 6, hasAudio: true },
        generation: { source: "dub", productionId: production.meta.id, sceneId: "sc_creek", name: "Dub · The creek", part: 1, parts: 1, fromSec: 0, toSec: 6, startFrame: 0, endFrame: 144,
          voices: [], prompt: "p", provider: "fal", model: "seed-audio-1.5-dub", estimatedMicroUsd: 60_000, costMicroUsd: null } } as unknown as ArtifactSidecar;
      const sent: ClientMessage[] = [];
      const bridge = { appVersion: "test", platform: "test", connect() {}, subscribe() {}, send(json: string) { sent.push(JSON.parse(json)); } };
      __setBridgeForTest(bridge);
      __setStateForTest(structuredClone(FIXTURE_STATE) as ClientState);
      try {
        const page = await render(view0({ production: shot, scene: spotted(all), artifacts: [dub], dubModel, splitModel, onAskArke: () => {} }));
        const press = () => page.querySelector<HTMLButtonElement>('[data-action="lay-on-cut"]');
        const price = formatMicroUsd(estimateMicroUsd(splitModel, { durationSec: 6 }));
        assert.equal(press()?.textContent, `Lay on Cut · ${price}`, "the dub back, the head lays it, priced for its split");
        assert.equal(page.querySelectorAll(".fy-sound__dub").length, 1, "in place of Dub scene");
        const answer = (requestId: string, rest: Record<string, unknown>) => act(async () => __applyEventForTest({ type: "dub.laid", at: AT, requestId,
          worldId: world.meta.worldId, productionId: production.meta.id, sceneId: "sc_creek", ...rest } as never));
        const asked = () => sent.filter((message): message is Extract<ClientMessage, { kind: "lay-dub-on-cut" }> => message.kind === "lay-dub-on-cut");

        // A price other than the one shown is shown, and nothing is sent until another press.
        await fire(press()!, "onClick");
        assert.deepEqual([asked()[0]!.sceneId, asked()[0]!.quoteOnly, asked()[0]!.quoteToken], ["sc_creek", true, undefined]);
        await answer(asked()[0]!.requestId, { disposition: "quoted", quote: { token: "t1", estimatedMicroUsd: 9_000, durationSec: 6 } });
        assert.equal(asked().length, 1);
        assert.equal(press()!.textContent, `Lay on Cut · ${formatMicroUsd(9_000)}`);
        // At the price shown, it is sent with the token.
        await fire(press()!, "onClick");
        await answer(asked()[1]!.requestId, { disposition: "quoted", quote: { token: "t2", estimatedMicroUsd: 9_000, durationSec: 6 } });
        assert.deepEqual([asked()[2]!.quoteToken, asked()[2]!.quoteOnly], ["t2", undefined]);
        assert.equal(press()!.disabled, true, "held while it runs");
        await answer(asked()[2]!.requestId, { disposition: "made", placed: false, music: true, reason: "The scene changed. The dub's voices, effects and room are on the production's shelf." });
        assert.equal(page.querySelector(".fy-sound__note")?.textContent, "The scene changed. The dub's voices, effects and room are on the production's shelf. · Music in the dub left off");
        assert.equal(press()!.disabled, false);

        // Laid: the head offers the dub again.
        const voices = { ...dub, id: "ar_01J8E0000000000000000000V1", generation: { source: "stem", productionId: production.meta.id, name: "voices", kept: "dialogue",
          from: { kind: "artifact", artifactId: dub.id }, inSec: 0, durationSec: 6, prompt: "p", provider: "fal", model: "seed-audio-1.5-separation", estimatedMicroUsd: 0, costMicroUsd: 0 } } as unknown as ArtifactSidecar;
        const cut = applyTimelineCommands(timeline, [{ kind: "add-track", trackId: "tr_dialogue-1", trackKind: "dialogue", name: "Dialogue 1" },
          { kind: "place", trackId: "tr_dialogue-1", clip: { id: "cl_voices", startFrame: 0, durationFrames: 144, sourceInFrames: 0, source: { kind: "artifact", artifactId: voices.id, label: "voices" } } }]);
        const laid = await render(view0({ production: shot, scene: spotted(all), artifacts: [dub, voices], timeline: cut, dubModel, splitModel, onAskArke: () => {} }));
        assert.equal(laid.querySelector('[data-action="lay-on-cut"]'), null);
        assert.match(laid.querySelector(".fy-sound__dub")!.textContent!, /^Dub scene/);

        // Split, the dub is checked (rule 9): asked a moment after the board settles, and each cue marked as it was heard.
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); });
        const checks = sent.filter((message): message is Extract<ClientMessage, { kind: "check-dub" }> => message.kind === "check-dub");
        assert.deepEqual(checks.map(message => message.sceneId), ["sc_creek"], "asked once, for this scene");
        assert.equal(laid.querySelectorAll(".fy-sound__ok").length, 0, "nothing ticked before the answer");
        await act(async () => __applyEventForTest({ type: "dub.checked", at: AT, requestId: checks[0]!.requestId, worldId: world.meta.worldId, productionId: production.meta.id,
          sceneId: "sc_creek", check: {
            lines: [{ key: "l1", heard: true, words: "right", voice: "right" }, { key: "l2", heard: false, words: "unchecked", voice: "unchecked" }],
            effects: [{ spotId: "sp_crack", heard: true, offsetFrames: 12 }],
            room: [{ spotId: "sp_room", heard: true }],
            unasked: [{ lane: "voices", atSec: 5.2 }],
            wordsChecked: true,
          } } as never));
        assert.equal(laid.querySelectorAll(".fy-sound__ok").length, 2, "the line heard as asked, and the room");
        assert.equal(laid.querySelector('.fy-sound__line[data-heard="yes"] .fy-sound__ok') !== null, true);
        assert.match(laid.querySelector('.fy-sound__line[data-heard="no"]')!.getAttribute("title")!, / · Not heard$/);
        assert.equal(laid.querySelector('.fy-sound__fx[data-heard="off"] .fy-sound__off')?.textContent, "+12 fr", "the crack half a second late, said by how much");
        assert.match(laid.querySelector(".fy-sound__sum")!.textContent!, / · 2 of 4 cues heard · 1 not asked for$/);

        // A lane come back, or one taken off the shelf, is a dub to check again (codex on PR 3775).
        const effects = { ...voices, id: "ar_01J8E0000000000000000000E1", hash: "sha256:1",
          generation: { ...(voices.generation as object), name: "effects", kept: "effects" } } as unknown as ArtifactSidecar;
        await act(async () => root!.render(view0({ production: shot, scene: spotted(all), artifacts: [dub, voices, effects], timeline: cut, dubModel, splitModel, onAskArke: () => {} })));
        assert.equal(laid.querySelectorAll(".fy-sound__ok").length, 0, "the old verdict is not shown against new lanes");
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); });
        assert.equal(sent.filter(message => message.kind === "check-dub").length, 2, "asked again for the new lanes");
        // A line given to another speaker is held to another voice: checked again (codex on PR 3775).
        const other = world.sheets.filter(sheet => sheet.type === "character").find(sheet => sheet.id !== speaker)?.id ?? "someone-else";
        const regiven = { ...score, beats: score.beats.map(beat => ({ ...beat, lines: beat.lines.map(line => line.key === "l1" ? { ...line, speaker: other } : line) })) } as SceneScore;
        const showSheet = (suspended: boolean) => act(async () => root!.render(view0({ production: shot, scene: spotted(all), score: regiven,
          artifacts: [dub, voices, effects], timeline: cut, dubModel, splitModel, onAskArke: () => {}, suspended })));
        await showSheet(false);
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 700)); });
        assert.equal(sent.filter(message => message.kind === "check-dub").length, 3, "asked again for the line's new speaker");

        // An effect off its frame is moved onto it from its cue's Heard row (rule 9), and the board says it was moved.
        const third = sent.filter((message): message is Extract<ClientMessage, { kind: "check-dub" }> => message.kind === "check-dub")[2]!;
        const checked = (check: Record<string, unknown>) => act(async () => __applyEventForTest({ type: "dub.checked", at: AT, requestId: third.requestId,
          worldId: world.meta.worldId, productionId: production.meta.id, sceneId: "sc_creek", check: { lines: [], room: [], unasked: [], wordsChecked: false, ...check } } as never));
        await checked({ effects: [{ spotId: "sp_crack", heard: true, offsetFrames: 12 }] });
        await fire(laid.querySelector('.fy-sound__fx[data-heard="off"]')!, "onClick");
        const row = () => laid.querySelector('[data-testid="sound-cue"] [data-row="heard"]');
        assert.equal(row()?.querySelector("b")?.textContent, "12 frames late");
        await fire([...row()!.querySelectorAll("button")].find(button => button.textContent === "Move")!, "onClick");
        const moves = sent.filter((message): message is Extract<ClientMessage, { kind: "move-dub-effect" }> => message.kind === "move-dub-effect");
        assert.deepEqual(moves.map(message => [message.sceneId, message.spotId, message.back]), [["sc_creek", "sp_crack", undefined]]);
        await act(async () => __applyEventForTest({ type: "dub.moved", at: AT, requestId: moves[0]!.requestId, worldId: world.meta.worldId,
          productionId: production.meta.id, sceneId: "sc_creek", spotId: "sp_crack", reason: "There is no room on the Cut to move it that far." } as never));
        assert.equal(row()?.querySelector(".fy-sound__note")?.textContent, "There is no room on the Cut to move it that far.");
        await checked({ effects: [{ spotId: "sp_crack", heard: true, offsetFrames: 0, movedFrames: -12 }] });
        assert.equal(laid.querySelector('.fy-sound__fx[data-moved="true"] .fy-sound__moved')?.textContent, "+12 fr", "moved onto its cue: the frames it was off");
        assert.deepEqual([...row()!.querySelectorAll("button")].map(button => button.textContent), ["Undo"]);
        assert.match(row()!.querySelector("b")!.textContent!, /^12 frames late · moved to \d+\.\d s$/, "in 294d's words");

        // Listening (294d): each lane's sound under its cues, and the scene watched with its dub or its takes' own sound.
        await checked({ effects: [{ spotId: "sp_crack", heard: true, offsetFrames: 0 }],
          levels: { stepSec: 0.1, voices: Array.from({ length: 60 }, (_, i) => i < 30 ? 0.8 : 0), effects: Array.from({ length: 60 }, (_, i) => i === 52 ? 0.9 : 0) } });
        assert.ok(laid.querySelector('[data-lane="effect"] .fy-sound__wave path'), "the effects lane's sound under its cues");
        assert.ok(laid.querySelectorAll(".fy-sound__wave").length >= 2, "and the voices under the speaker's lines");
        const listen = [...laid.querySelectorAll('[aria-label="Listen to"] button')];
        assert.deepEqual(listen.map(button => [button.textContent, button.getAttribute("aria-pressed")]), [["Dub", "true"], ["Original", "false"]]);
        await fire(laid.querySelector(".fy-sound__watchpress")!, "onClick");
        const watches = () => sent.filter((message): message is Extract<ClientMessage, { kind: "watch-scene-sound" }> => message.kind === "watch-scene-sound");
        assert.deepEqual(watches().map(message => [message.sceneId, message.mode]), [["sc_creek", "dub"]]);
        await act(async () => __applyEventForTest({ type: "scene.watch", at: AT, requestId: watches()[0]!.requestId, worldId: world.meta.worldId,
          productionId: production.meta.id, sceneId: "sc_creek", mode: "dub", file: ".staging/scene-watch/film/sc_creek-dub-0123456789abcdef.mp4" } as never));
        const player = laid.querySelector("video.fy-sound__watch") as HTMLVideoElement;
        assert.match(player.getAttribute("src")!, /\/media\/[^/]+\/\.staging\/scene-watch\/film\/sc_creek-dub-0123456789abcdef\.mp4/);
        let pauses = 0;
        player.pause = () => { pauses++; };
        await showSheet(true);
        assert.equal(pauses, 1, "Sheet pauses Watch before hiding its controls");
        await showSheet(false);
        assert.ok(laid.querySelector("video.fy-sound__watch") === player, "the position is kept on return");
        await fire(listen[1]!, "onClick");
        assert.deepEqual(watches().map(message => message.mode), ["dub", "original"], "Original asked for while watching");
        await act(async () => __applyEventForTest({ type: "scene.watch", at: AT, requestId: watches()[1]!.requestId, worldId: world.meta.worldId,
          productionId: production.meta.id, sceneId: "sc_creek", mode: "original", reason: "The sound of Shot 1 is not measured yet, so it would play silent." } as never));
        assert.equal(laid.querySelector("video.fy-sound__watch"), null);
        assert.match(laid.querySelector("p.fy-sound__note")!.textContent!, /not measured yet/);
        await fire(laid.querySelector(".fy-sound__watchpress")!, "onClick");
        assert.equal(laid.querySelector("p.fy-sound__note"), null, "Watch pressed again closes it");
        await fire(laid.querySelector(".fy-sound__watchpress")!, "onClick");
        await showSheet(true);
        await act(async () => __applyEventForTest({ type: "scene.watch", at: AT, requestId: watches()[2]!.requestId, worldId: world.meta.worldId,
          productionId: production.meta.id, sceneId: "sc_creek", mode: "original", file: ".staging/scene-watch/film/sc_creek-original-0123456789abcdef.mp4" } as never));
        assert.equal(laid.querySelector("video.fy-sound__watch")!.hasAttribute("autoplay"), false, "a late Watch response cannot start behind Sheet");
        assert.equal(watches().length, 3);
      } finally {
        __setBridgeForTest(null);
      }
    });
  });
});
