import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { scorePromptFor, type SceneRecord } from "@arke-studio/contracts";
import { ScoreSent } from "../src/components/score-sent.js";
import { FIXTURE_STATE } from "./fixture-state.js";

/*
 * What a take was sent (design turn 292d, epic 3511 slice 5): on Generate's bench, under the shot's
 * press row, the Score a scored shot's clip is sent, and the exact prompt one press away.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1280, innerHeight: 800 });
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
});

interface Mounted { container: HTMLElement; root: Root }
const open: Mounted[] = [];

afterEach(async () => {
  for (const mounted of open.splice(0)) {
    await act(async () => mounted.root.unmount());
    mounted.container.remove();
  }
});

/** The fixture's first scene, scripted and scored as the creek's beat might be. */
function setUp(score: SceneRecord["score"] | undefined, override?: string) {
  const state = structuredClone(FIXTURE_STATE);
  const world = state.world!;
  const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  const scene = production.scenes[0] as Extract<SceneRecord, { shots: unknown }>;
  scene.script = { blocks: [
    { id: "blk_rail", kind: "action", text: "@maren-kest grips the rail." },
    { id: "blk_verse", kind: "dialogue", speaker: "maren-kest", text: "The verse, under the water." },
  ] };
  const digest = `sha256:${"a".repeat(64)}` as never;
  const shot = scene.shots[0]!;
  shot.covers = [{ blockId: "blk_rail", textDigest: digest }, { blockId: "blk_verse", textDigest: digest }];
  if (override !== undefined) shot.promptOverride = { text: override, capability: "video", sheetVersions: {} } as never;
  if (score !== undefined) scene.score = score;
  return { world, production, scene, shot };
}

async function render(input: ReturnType<typeof setUp>, opened: Array<number | null> = []): Promise<HTMLElement> {
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  open.push({ container, root });
  await act(async () => root.render(<ScoreSent {...input} take={null} family="wan" onOpenScore={(beat) => opened.push(beat)} />));
  return container;
}

const SCORE: SceneRecord["score"] = {
  beats: [{ id: "bt_rail", from: "blk_rail", name: "The verse", nots: ["a look to camera"] }],
  lines: { blk_verse: { playing: "to deny it", looks: [{ who: "maren-kest", at: "the water" }, { who: "maren-kest", at: "the lamps", atSec: 1, glance: true }] } },
  locks: [{ kind: "light", text: "The lamps the only light" }],
};

describe("what a take was sent", () => {
  it("shows a scored shot's Score as data, and its translated prompt one press away", async () => {
    const opened: Array<number | null> = [];
    const container = await render(setUp(SCORE), opened);
    const sent = container.querySelector('[data-testid="score-sent"]')!;
    assert.match(sent.textContent ?? "", /Score v\d+ · beat 1/);
    assert.match(sent.textContent ?? "", /2 looks · 1 glance/);
    assert.match(sent.textContent ?? "", /The lamps the only light/);
    assert.match(sent.textContent ?? "", /1 not/);
    assert.equal(container.querySelector('[data-testid="score-sent-prompt"]') === null, true, "the prompt waits for a press");
    await act(async () => (container.querySelector(".fy-scoresent__show") as HTMLElement).click());
    const prompt = container.querySelector('[data-testid="score-sent-prompt"]')?.textContent ?? "";
    assert.match(prompt, /One unbroken take/);
    assert.match(prompt, /DIALOGUE, spoken in exactly this order/);
    await act(async () => ([...container.querySelectorAll("button")].find((button) => button.textContent === "Open in Score") as HTMLElement).click());
    assert.deepEqual(opened, [1], "Open in Score names the beat");
  });

  it("says Sent only where the take carried today's Score, and Score now once it has changed (codex on PR 3522)", async () => {
    const setup = setUp(SCORE);
    const before = await render(setup);
    assert.equal(before.querySelector(".fy-gen__label")?.textContent, "To send", "no take yet");
    const translated = scorePromptFor({ sheets: setup.world.sheets, look: setup.production.meta.look, scene: setup.scene, shot: setup.shot, family: "wan", aspect: setup.production.meta.aspect ?? "16:9" })!;
    const clip = setup.production.takes.find((candidate) => candidate.kind === "clip")!;
    const take = { ...clip, prompt: `@Image1 Ade.\n\n${translated}`, provenance: { ...clip.provenance, sceneVersion: 1 } };
    const container = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.append(container);
    const root = createRoot(container);
    open.push({ container, root });
    await act(async () => root.render(<ScoreSent {...setup} take={take} family="wan" onOpenScore={() => {}} />));
    assert.equal(container.querySelector(".fy-gen__label")?.textContent, "Sent");
    assert.match(container.textContent ?? "", /Score v1 · beat 1/, "the version the take was sent, as it recorded it (issue 3525)");
    assert.equal(container.querySelector(".fy-scoresent__show")?.textContent, "Prompt sent");
    await act(async () => root.render(<ScoreSent {...setup} take={{ ...take, prompt: "An older Score's prompt." }} family="wan" onOpenScore={() => {}} />));
    assert.equal(container.querySelector(".fy-gen__label")?.textContent, "Score now", "the facts are today's, beside the prompt as it went");
  });

  it("reads Written by hand for a prompt written by hand, and shows that prompt", async () => {
    const container = await render(setUp(SCORE, "A wide of the deck at night."));
    assert.match(container.textContent ?? "", /Written by hand/);
    await act(async () => (container.querySelector(".fy-scoresent__show") as HTMLElement).click());
    assert.equal(container.querySelector('[data-testid="score-sent-prompt"]')?.textContent, "A wide of the deck at night.");
  });

  it("is not shown in a scene with no Score, a prompt written by hand or not", async () => {
    assert.equal((await render(setUp(undefined))).querySelector('[data-testid="score-sent"]') === null, true);
    assert.equal((await render(setUp(undefined, "A wide of the deck at night."))).querySelector('[data-testid="score-sent"]') === null, true);
  });
});
