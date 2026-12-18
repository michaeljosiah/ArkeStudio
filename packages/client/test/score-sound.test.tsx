import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { seedStoryPictureTimeline, type ProductionBundle, type SceneRecord, type SceneScore, type WorldBundle } from "@arke-studio/contracts";
import { SceneScoreSound } from "../src/screens/scene-workspace/score-sound.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/**
 * The Score's Sound view (design turn 294a, step 1): the scene as cut on its clock, a lane for each
 * person who speaks with their lines in the shots that play them, outlined until cues time them, then
 * Effects, Room and Music. A scene the cut has no stretch of draws nothing.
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
  { key: "l1", kind: "dialogue", speaker, text: "Wait.", added: false, shotId: "sh_1" },
  { key: "l2", kind: "dialogue", speaker, text: "You have something on your lips.", added: true, shotId: "sh_2" },
] }], setUps: [], setUpOf: new Map([["sh_1", "A"], ["sh_2", "B"]]), spoken: 2, recorded: true } as unknown as SceneScore;

let root: Root | null = null, container: HTMLElement | null = null;
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); root = null; container = null; });
async function render(node: React.ReactNode): Promise<HTMLElement> {
  container = document.createElement("div"); document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(node));
  return container;
}

describe("the Score's Sound view", () => {
  it("draws the scene's cut on its clock, each shot's set-up, and a speaker's lines outlined in their shots", async () => {
    const view = await render(<SceneScoreSound world={world} production={production} scene={creek} score={score} artifacts={[]} timeline={timeline} />);
    assert.match(view.querySelector(".fy-sound__sum")?.textContent ?? "", /^6 s · 2 shots$/);
    assert.deepEqual([...view.querySelectorAll(".fy-sound__shot b")].map(b => b.textContent), ["A", "B"]);
    const lines = [...view.querySelectorAll(".fy-sound__line")];
    assert.deepEqual(lines.map(line => line.getAttribute("title")), ["Wait.", "You have something on your lips."]);
    assert.deepEqual(lines.map(line => (line as HTMLElement).style.left), ["0%", `${(2 / 6) * 100}%`]);
    assert.equal(view.querySelector(".fy-sound__board")?.getAttribute("data-timed"), "false", "untimed until cues come");
    assert.equal(lines[1]!.querySelector(".fy-score__added")?.textContent, "+");
    assert.deepEqual([...view.querySelectorAll(".fy-sound__row[data-lane]")].map(row => row.getAttribute("data-lane")), [speaker, "Effects", "Room", "Music"]);
  });

  it("draws nothing for a scene the cut has no stretch of", async () => {
    const view = await render(<SceneScoreSound world={world} production={production} scene={{ ...creek, id: "sc_other" } as SceneRecord} score={score} artifacts={[]} timeline={timeline} />);
    assert.equal(view.innerHTML, "");
  });
});
