import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { MemoryRouter } from "react-router";
import type { ClientMessage, ClientState, SceneRecord, WorldBundle } from "@arke-studio/contracts";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { CharacterDialog } from "../src/screens/scene-workspace/character-dialog.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest, generatePerformance, subscribeQueueResults } from "../src/lib/store.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { SHIPPED_MANIFEST } from "../../providers/src/manifest-data.js";
import { mapCadence } from "@arke-studio/contracts";

/**
 * A character in the scene (SPEC-044 R-11..R-16; T-3..T-7). Every card press commits through a
 * command or a message, so the assertions are about what was sent, not about a save.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  window: dom.window,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (cb: (time: number) => void) => setTimeout(() => cb(0), 0),
});

const LINE = "the verse, under the water";
const hashOf = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;
const P1 = "pf_01J8E0000000000000000000P1", P2 = "pf_01J8E0000000000000000000P2", P3 = "pf_01J8E0000000000000000000P3";
const HASH1 = `sha256:${"1".repeat(64)}`, HASH2 = `sha256:${"2".repeat(64)}`, HASH3 = `sha256:${"3".repeat(64)}`;
const AT = "2026-09-09T10:00:00.000Z";
const target = (authoredTextHash: string) => ({ productionId: "saltlight", sceneId: "sc_04", sceneVersion: 2, shotId: "sh_12", speakerSheetId: "maren-kest", authoredTextHash });
const read = (id: string, hash: string, durationSec: number, authored = hashOf(LINE)) => ({
  id, kind: "scratch", target: target(authored), file: `sha256-${hash.slice(7)}.wav`, createdAt: AT, recordedAt: AT,
  captureAcknowledgement: { basis: "self", statementVersion: 1, at: AT },
  provenance: { schemaVersion: 1, outputHash: hash, outputTechnical: { durationSec }, qualityReport: { checks: {} } },
});

/** The fixture world with Maren's kit dressed for the dialog: two looks, a sample, two reads. */
function stateFor(options: { voice?: unknown; sceneLook?: boolean; authored?: string } = {}): ClientState {
  const state = structuredClone(FIXTURE_STATE) as ClientState;
  const world = state.world!;
  const kit = world.referenceKits.find((candidate) => candidate.sheetId === "maren-kest")!;
  kit.looks = [
    { id: "council-coat", file: "looks/council-coat.png", kind: "costume", prompt: "Formal council coat", acceptedAt: AT, attachedTo: { kind: "production", productionId: "saltlight" } },
    ...(options.sceneLook === false ? [] : [{ id: "wet-coat", file: "looks/wet-coat.png", kind: "costume" as const, prompt: "Wet coat", acceptedAt: AT, attachedTo: { kind: "scene" as const, productionId: "saltlight", sceneId: "sc_04" } }]),
  ];
  kit.designatedVoiceSample = { schemaVersion: 1, operationId: "00000000-0000-4000-8000-000000000009", file: `voice/sha256-${"9".repeat(64)}.wav`, designatedAt: AT, warningCodes: [], attestations: [],
    provenance: { schemaVersion: 1, outputHash: `sha256:${"9".repeat(64)}`, outputTechnical: { durationSec: 8 }, qualityReport: { checks: {} } } } as never;
  const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  // P3 was generated with an earlier voice assignment: accepted, current for its line, and another voice's (codex round 4).
  production.performances = [read(P1, HASH1, 3.1, options.authored), read(P2, HASH2, 2.4),
    { ...read(P3, HASH3, 2.0), kind: "generated-tts", voiceAssignment: { provider: "elevenlabs", voiceId: "v_old", assignedAtVersion: 1 } }] as never;
  production.performanceReview = {
    reviews: [{ requestId: "01J8E0000000000000000000R1", ts: AT, performanceId: P1, target: target(hashOf(LINE)), decision: "accept", by: "user" },
      { requestId: "01J8E0000000000000000000R3", ts: AT, performanceId: P3, target: target(hashOf(LINE)), decision: "accept", by: "user" }],
    selections: { "sc_04/sh_12/legacy": { performanceId: P1, target: target(hashOf(LINE)), selectedAt: AT, selectedBy: "user" } },
    reviewHash: "sha256:review", selectionHash: "sha256:selection",
  } as never;
  const scene = production.scenes.find((candidate) => candidate.id === "sc_04")!;
  if (options.voice !== undefined) scene.cast = { "maren-kest": { added: AT, voice: options.voice as never } };
  return state;
}

const open: Array<{ container: HTMLElement; root: Root }> = [];
afterEach(async () => {
  for (const mounted of open.splice(0)) {
    await act(async () => mounted.root.unmount());
    mounted.container.remove();
  }
  __setBridgeForTest(null);
});

function capture(sent: ClientMessage[]): ArkeBridge {
  return { appVersion: "test", platform: "test", connect: () => {}, subscribe: () => {}, send: (json: string) => { sent.push(JSON.parse(json) as ClientMessage); } } as unknown as ArkeBridge;
}

async function mount(state: ClientState, sent: ClientMessage[] = []) {
  await act(async () => {
    __setBridgeForTest(capture(sent));
    __setStateForTest(state);
  });
  const world = state.world as WorldBundle;
  const production = world.productions.find((candidate) => candidate.meta.id === "saltlight")!;
  const scene = production.scenes.find((candidate) => candidate.id === "sc_04") as SceneRecord;
  const writes: unknown[] = [], closes = { count: 0 };
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  const root = createRoot(container);
  const render = () => act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/"]}>
        <CharacterDialog world={world} production={production} scene={scene} sheetId="maren-kest" onClose={() => { closes.count += 1; }} onWrite={(command) => { writes.push(command); return true; }} />
      </MemoryRouter>,
    );
  });
  await render();
  open.push({ container, root });
  return { container, writes, closes, sent, render };
}
const cards = (container: HTMLElement, row: string) =>
  [...container.querySelector(`[aria-label="${row}"]`)!.querySelectorAll(".fy-chardialog__card")].map((card) => [card.getAttribute("aria-label"), card.getAttribute("aria-pressed")]);
const card = (container: HTMLElement, label: string) => container.querySelector(`.fy-chardialog__card[aria-label="${label}"]`) as HTMLButtonElement;
const click = async (element: Element | null) => act(async () => (element as HTMLElement).click());

// The dialog and the quote sheet check the wording independently. Wait for
// the result we need, including after changing the reader or the line.
async function waitForReading(ready: () => boolean) {
  for (let i = 0; i < 200 && !ready(); i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
}

async function requestQuote(container: HTMLElement) {
  const quote = () => [...container.querySelectorAll("button")].find(button => button.textContent === "Quote");
  await waitForReading(() => quote()?.disabled === false);
  const button = quote();
  assert.ok(button && !button.disabled, "the selected reading must be ready to quote");
  await click(button);
}

describe("the character dialog (SPEC-044 R-11..R-16)", () => {
  it("labels Gemini generation prices as estimates before quoting and confirming (SPEC-049 R-6)", async () => {
    const state = stateFor();
    state.app.manifest = SHIPPED_MANIFEST;
    const film = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    film.meta.kind = "film";
    const scene = film.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixtures");
    scene.shots[1]!.audio = { kind: "vo", speaker: "maren-kest", line: LINE };
    state.world!.sheets.find(sheet => sheet.id === "maren-kest")!.voice = { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "Charon", assignedAtVersion: 4 };
    const { container, sent } = await mount(state);
    const door = cards(container, "Voice").at(-1)![0]!;
    assert.match(door, /^Generate a line · ~\$/);
    await click(card(container, door));
    await requestQuote(container);
    const request = sent.find(message => message.kind === "prepare-performance-generation")!;
    assert.ok(request && request.kind === "prepare-performance-generation");
    const model = SHIPPED_MANIFEST.models.find(model => model.id === request.modelId)!;
    const price = (order: typeof request, operationId: string, estimatedMicroUsd: number) => act(async () => {
      __applyEventForTest({ type: "performance.result", at: AT, requestId: order.requestId, worldId: FIXTURE_WORLD_ID,
        productionId: "saltlight", status: "prepared",
        quote: { operationId, target: { ...target(hashOf(LINE)), shotId: order.shotId }, authoredText: LINE,
          voiceAssignment: state.world!.sheets.find(sheet => sheet.id === "maren-kest")!.voice!, cadencePlan: order.cadencePlan,
          cadencePlanHash: HASH1, modelHash: HASH2, local: false, createdAt: AT, audioFormat: "wav", estimatedMicroUsd,
          mapping: { ...mapCadence(LINE, hashOf(LINE), order.cadencePlan, model), providerTextHash: hashOf(LINE) } } });
    });
    await price(request, "00000000-0000-4000-8000-000000000009", 100000);
    assert.match(container.textContent!, /Generate · ~\$0\.10/);
    // Sent as (design turn 181): the style beside the words, exactly as the reader gets them.
    const sentAs = container.querySelector('[data-testid="sent-as"]')!.textContent!;
    // Gemini's ordinary reading sends no style of its own (2026-10-08): the words go alone.
    assert.doesNotMatch(sentAs, /style /);
    assert.ok(sentAs.includes(`text ${LINE}`), "the words as sent");
    assert.equal(request.cadencePlan.delivery, "measured", "Gemini reads measured, so the door asks for it");
    const next = [...container.querySelectorAll("button")].find(item => item.textContent === "Next unrecorded line");
    assert.ok(next);
    await click([...container.querySelectorAll("button")].find(item => item.textContent?.startsWith("Generate ·"))!);
    const attempt = sent.at(-1);
    assert.ok(attempt?.kind === "generate-performance");
    assert.ok(next.disabled);
    await act(async () => { __applyEventForTest({ type: "voice.upload-confirmation-required", at: AT, worldId: FIXTURE_WORLD_ID,
      requestId: attempt.requestId, command: "generate-performance", confirmationToken: "vendor:test", destinationLabel: "Test reader" }); });
    const permission = () => dom.document.querySelector('[data-testid="remote-voice-upload-confirmation"]');
    assert.ok(permission()?.closest("dialog.fy-chardialog"), "the browser makes content outside a native modal inert");
    assert.equal(permission()?.closest(".fy-chardialog__panel"), null, "keep the fixed overlay outside the animated panel");
    await click(next);
    assert.equal(container.querySelector('[data-testid="sent-as"]'), null, "identical words on another shot need a fresh quote");
    assert.equal(sent.length, 2, "moving to a line never orders or prices a generation");
    await requestQuote(container);
    const second = sent.at(-1)!;
    assert.ok(second.kind === "prepare-performance-generation" && second.shotId === "sh_13");
    await price(second, "00000000-0000-4000-8000-000000000010", 200000);
    assert.equal(permission(), null, "a different operation cannot inherit the pending voice transfer prompt");
    assert.match(container.textContent!, /Generate · ~\$0\.20/);
    const generate = [...container.querySelectorAll("button")].find(item => item.textContent?.startsWith("Generate ·"))!;
    await click(generate);
    const retry = sent.at(-1);
    assert.ok(retry?.kind === "generate-performance");
    await act(async () => { __applyEventForTest({ type: "voice.upload-confirmation-required", at: AT, worldId: FIXTURE_WORLD_ID,
      requestId: retry.requestId, command: "generate-performance", confirmationToken: "vendor:second", destinationLabel: "Test reader" }); });
    const decline = permission()!.querySelector("button")!;
    assert.equal(decline.textContent, "Not now");
    let returned = false;
    generate.focus = () => { returned = true; };
    await click(decline);
    assert.equal(permission(), null);
    assert.equal(sent.at(-1), retry, "declining never retries generation");
    assert.ok(returned, "declining returns focus to the priced Generate button");
  });

  it("drops late prices and voice permissions when a reading changes, keeping an outstanding order cancellable (#3819)", async () => {
    const state = stateFor();
    state.app.manifest = SHIPPED_MANIFEST;
    const film = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    film.meta.kind = "film";
    const scene = film.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixtures");
    const sheet = state.world!.sheets.find(item => item.id === "maren-kest")!;
    const voice = { provider: "google" as const, model: "gemini-3.8-flash-tts", voiceId: "Charon", assignedAtVersion: 4 };
    sheet.voice = voice;
    const { container, sent, render } = await mount(state);
    await click(card(container, cards(container, "Voice").at(-1)![0]!));
    const button = (label: string) => [...container.querySelectorAll("button")].find(item => item.textContent?.startsWith(label));
    const permission = () => dom.document.querySelector('[data-testid="remote-voice-upload-confirmation"]');
    const ask = async () => {
      await requestQuote(container);
      const order = sent.at(-1)!;
      assert.ok(order.kind === "prepare-performance-generation");
      const model = SHIPPED_MANIFEST.models.find(model => model.id === order.modelId)!;
      const voiceAssignment = sheet.voice!;
      const operationId = "00000000-0000-4000-8000-00000000000" + sent.length;
      return () => act(async () => {
        __applyEventForTest({ type: "performance.result", at: AT, requestId: order.requestId, worldId: FIXTURE_WORLD_ID,
          productionId: "saltlight", status: "prepared", quote: { operationId, target: target(hashOf(LINE)), authoredText: LINE,
            voiceAssignment, cadencePlan: order.cadencePlan, cadencePlanHash: HASH1, modelHash: HASH2, local: false, createdAt: AT,
            audioFormat: "wav", estimatedMicroUsd: 100000,
            mapping: { ...mapCadence(LINE, hashOf(LINE), order.cadencePlan, model), providerTextHash: hashOf(LINE) } } });
      });
    };
    const first = await ask();
    sheet.voice = { provider: "mistral", model: "voxtral-mini-tts", voiceId: "harbour", assignedAtVersion: 5 };
    state.world!.clonedVoices = [{ id: "harbour", name: "Harbour", clip: "voices/first.wav",
      created: AT, description: "", attributes: [], consent: true, language: "en" }];
    await render();
    await first();
    assert.equal(!!button("Generate ·"), false, "the old price must not appear beside the new reader");
    assert.equal(sent.length, 1);
    const second = await ask();
    await second();
    scene.version++;
    const recording = state.world!.clonedVoices[0]!;
    recording.remote = { mistral: { confirmedAt: AT } };
    await render();
    assert.ok(button("Generate ·"), "an unrelated scene save or a permission receipt keeps the quote");
    const order = async () => {
      await click(button("Generate ·")!);
      const attempt = sent.at(-1)!;
      assert.ok(attempt.kind === "generate-performance");
      return attempt;
    };
    const prompt = (requestId: string) => act(async () => {
      __applyEventForTest({ type: "voice.upload-confirmation-required", at: AT, worldId: FIXTURE_WORLD_ID, requestId,
        command: "generate-performance", confirmationToken: "vendor:test", destinationLabel: "Test reader" });
    });
    await prompt((await order()).requestId);
    assert.ok(permission());
    recording.clip = "voices/second.wav";
    await render();
    assert.equal(!!permission(), false);
    assert.equal(!!button("Generate ·"), false);
    const third = await ask();
    await third();
    const previous = await order();
    scene.shots[0]!.audio = { kind: "vo", speaker: "maren-kest", line: LINE.replace("under", "  under") };
    await render();
    assert.equal(!!button("Generate ·"), false, "authored text changed even though its normalized speech is identical");
    assert.ok(button("Quote")?.disabled);
    await click(button("Cancel")!);
    assert.deepEqual(sent.at(-1), { kind: "cancel-performance-generation", worldId: FIXTURE_WORLD_ID, operationId: previous.operationId });
    await prompt(previous.requestId);
    assert.equal(!!permission(), false, "a late confirmation cannot be used on the edited line");
    assert.equal(sent.length, 6, "editing makes no requests");
    scene.shots[0]!.audio.line = LINE;
    await render();
    const last = await ask();
    await last();
    const approved = await order();
    sheet.voice = voice;
    await render();
    await act(async () => {
      __applyEventForTest({ at: AT, type: "queue.enqueue-result", requestId: approved.requestId, command: "generate-performance",
        disposition: "accepted", requestedCount: 1, acceptedJobIds: [], failures: [] } as never);
    });
    assert.match(container.textContent!, /previous reading was queued/);
    assert.equal(sent.length, 8, "a late acceptance never retries the order");
  });

  it("skips a reading saved on another angle and stops at the next occurrence of the same words (#3819)", async () => {
    const state = stateFor(), film = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    film.meta.kind = "series";
    const scene = film.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixtures");
    const ids = ["blk_a", "blk_b", "blk_c"];
    scene.script = { blocks: ids.map(id => ({ id, kind: "dialogue" as const, speaker: "maren-kest", text: LINE })) };
    const covers = ids.map(blockId => ({ blockId, textDigest: hashOf(LINE) }));
    scene.shots[0]!.covers = covers.slice(0, 2);
    scene.shots[1]!.covers = covers.slice(1);
    const prior = film.performances[0]!;
    prior.target = { ...prior.target, blockId: "blk_b", shotId: "sh_13" };
    film.performances = [prior];
    film.performanceReview.selections = {};
    const { container, sent } = await mount(state);
    await click(card(container, "Record a line · your microphone"));
    const move = () => [...container.querySelectorAll("button")].find(item => item.textContent === "Next unrecorded line")!;
    assert.ok(move());
    await click(move());
    const picker = container.querySelector(".fy-linedoor__line select")!;
    assert.equal(picker.querySelector("option[selected]")?.getAttribute("value"), "sc_04/sh_13/blk_c");
    assert.equal(picker.querySelectorAll("option").length, 3);
    assert.deepEqual(sent, []);
  });

  it("leaves the music video line picker unchanged (#3830)", async () => {
    const state = stateFor(), film = state.world!.productions.find(item => item.meta.id === "saltlight")!;
    film.meta.kind = "music-video";
    const scene = film.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in scene)) throw new Error("Expected shot fixtures");
    scene.shots[1]!.audio = { kind: "vo", speaker: "maren-kest", line: "Another line." };
    const { container } = await mount(state);
    await click(card(container, "Record a line · your microphone"));
    assert.equal(container.querySelectorAll(".fy-linedoor__line option").length, 2);
    assert.doesNotMatch(container.textContent!, /unrecorded/);
  });
  it("shows the facts, the picture in use and the three rows from the record alone (T-3, T-10)", async () => {
    const { container } = await mount(stateFor({ voice: { kind: "performance", performanceId: P1, hash: HASH1 } }));
    assert.equal(container.querySelector(".fy-chardialog")?.getAttribute("aria-label"), "Maren Kest in scene 4");
    assert.equal(container.querySelector(".fy-chardialog__facts")?.textContent, "lead · sheet v4 · speaks in shot 12 · seen in shot 12");
    assert.match(container.querySelector(".fy-chardialog__picture img")?.getAttribute("src") ?? "", /looks\/wet-coat\.png/, "the scene's look is the picture");
    assert.deepEqual(cards(container, "Look"), [["Kit · portrait", "false"], ["Formal council coat · this production", "false"], ["Wet coat · this scene", "true"], ["Add a look · Looks page", null]]);
    assert.deepEqual(cards(container, "Voice"), [["Sample · Voice page · 8.0s", "false"], ["Line 12 · read · 3.1s", "true"], ["Line 12 · new", "false"], ["Record a line · your microphone", null], ["Generate a line · Voice page", null]]);
    const line = container.querySelector(".fy-chardialog__line")!;
    assert.match(line.textContent ?? "", /shot 12.*the verse, under the water.*read · 3\.1s/);
    assert.ok(line.querySelector('[aria-label="Play shot 12"]'), "the selected read plays from its line");
    assert.doesNotMatch(container.textContent ?? "", /sha256|sh_\d+|pf_/, "no hash, route id or shot id on the dialog");
  });

  it("rings the production's look only when no scene look exists, and Kit then belongs to the production", async () => {
    const { container, sent } = await mount(stateFor({ sceneLook: false }));
    assert.deepEqual(cards(container, "Look").slice(0, 2), [["Kit · held by the production", "false"], ["Formal council coat · this production", "true"]]);
    assert.match(container.querySelector(".fy-chardialog__picture img")?.getAttribute("src") ?? "", /council-coat/);
    assert.equal(card(container, "Kit · held by the production").disabled, true, "the Looks page owns the production's attachment");
    await click(card(container, "Formal council coat · this production"));
    assert.deepEqual(sent.filter((message) => message.kind === "attach-character-look"), [], "already in use: nothing to send");
  });

  it("a generated line's confirm is a queue request, so its result reaches the sheet that asked (T-7)", async () => {
    const sent: ClientMessage[] = [];
    __setBridgeForTest(capture(sent));
    __setStateForTest(stateFor());
    const results: string[] = [];
    const off = subscribeQueueResults((result) => { results.push(result.requestId); });
    const requestId = generatePerformance({ worldId: FIXTURE_WORLD_ID, operationId: "00000000-0000-4000-8000-000000000001", confirmedMicroUsd: 20 });
    assert.ok(requestId, "sent");
    assert.equal(sent.at(-1)?.kind, "generate-performance");
    await act(async () => {
      __applyEventForTest({ at: AT, type: "queue.enqueue-result", requestId, command: "generate-performance", disposition: "accepted", requestedCount: 1, acceptedJobIds: [], failures: [] } as never);
    });
    off();
    assert.deepEqual(results, [requestId]);
  });

  it("presses commit: a look attaches to this scene, Kit detaches, a voice card writes the cast, new accepts and chooses, Remove clears (T-4, T-5, T-7)", async () => {
    const { container, writes, closes, sent } = await mount(stateFor({ voice: { kind: "sample" } }));
    // A production look is let through by detaching this scene's own, never moved here (R-12).
    await click(card(container, "Formal council coat · this production"));
    assert.deepEqual(sent.at(-1), { kind: "attach-character-look", worldId: FIXTURE_WORLD_ID, sheetId: "maren-kest", lookId: "wet-coat", scope: null });
    sent.length = 0;
    await click(card(container, "Kit · portrait"));
    assert.deepEqual(sent.at(-1), { kind: "attach-character-look", worldId: FIXTURE_WORLD_ID, sheetId: "maren-kest", lookId: "wet-coat", scope: null });
    await click(card(container, "Line 12 · read · 3.1s"));
    assert.deepEqual(writes.at(-1), { kind: "edit-scene", cast: { "maren-kest": { added: AT, voice: { kind: "performance", performanceId: P1, hash: HASH1 } } } });
    await click(card(container, "Sample · Voice page · 8.0s"));
    assert.deepEqual(writes.at(-1), { kind: "edit-scene", cast: { "maren-kest": { added: AT, voice: { kind: "sample" } } } });
    await click(card(container, "Line 12 · new"));
    const review = sent.at(-1);
    assert.ok(review && review.kind === "review-performance");
    assert.deepEqual({ ...review, requestId: "r" }, { kind: "review-performance", requestId: "r", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", performanceId: P2, decision: "accept",
      expectedReviewHash: "sha256:review", expectedSelectionHash: "sha256:selection", select: true, expectedSceneVersion: 2 });
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Remove from scene") ?? null);
    assert.deepEqual(writes.at(-1), { kind: "edit-scene", cast: { "maren-kest": null } });
    assert.equal(closes.count, 1);
  });

  it("says a stale choice as read missing with the sample riding, and a moved line as earlier wording (T-6, R-10, R-16)", async () => {
    const { container } = await mount(stateFor({ voice: { kind: "performance", performanceId: P1, hash: `sha256:${"f".repeat(64)}` }, authored: `sha256:${"0".repeat(64)}` }));
    assert.deepEqual(cards(container, "Voice")[1], ["read missing · the sample rides", "true"]);
    assert.equal(card(container, "read missing · the sample rides").disabled, true, "the next press on another card replaces it");
    const line = () => container.querySelector(".fy-chardialog__line")?.textContent ?? "";
    await waitForReading(() => line().includes("earlier wording"));
    assert.match(line(), /read · earlier wording/);
    assert.ok(!cards(container, "Voice").some(([label]) => label === "Line 12 · read · 3.1s"), "a read of earlier wording is not offered as the voice");
  });

  it("closes on Done and on Escape, with nothing to save; a member with nothing chosen here cannot be removed (R-9, R-11)", async () => {
    const { container, closes, writes } = await mount(stateFor({ sceneLook: false }));
    const remove = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Remove from scene") as HTMLButtonElement;
    assert.equal(remove.disabled, true, "cited by a shot, no entry and no scene look: nothing to remove");
    await click([...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Done") ?? null);
    assert.equal(closes.count, 1);
    await act(async () => { container.querySelector(".fy-chardialog")!.dispatchEvent(new dom.window.Event("cancel", { bubbles: false, cancelable: true })); });
    assert.equal(closes.count, 2);
    assert.deepEqual(writes, []);
  });

  it("opens the priced Generate door only on a reader the performance path can generate with (codex on PR 1156)", async () => {
    // A hosted reader's row declares a cadence like ElevenLabs' does, and since issue 1149 the
    // performance path carries the vendor's confirmation and the clip marker, so the door opens
    // priced for Voxtral too; a reader outside the list still points at the Voice page rather
    // than onto a refusal. One list, read by the door and by the gate.
    const row = (id: string, provider: string) => ({
      id, provider, capability: "voice-tts", displayName: id, accepts: { referenceImages: 0, startFrame: false, endFrame: false }, limits: { audioFormat: "wav" },
      pricing: { kind: "perCharacter", microUsdPerCharacter: 100 },
      cadence: { deliveries: ["measured"], speed: null, pause: "unsupported", emphasis: "unsupported", breath: "unsupported", outputTimestamps: "none", deliveryMappings: { measured: { settings: {} } } },
    });
    const withVoice = (provider: string, model: string) => {
      const state = stateFor({ voice: { kind: "sample" } });
      state.app.manifest!.models.push(row("eleven_multilingual_v2", "elevenlabs") as never, row("voxtral-mini-tts", "mistral") as never);
      state.world!.sheets.find((sheet) => sheet.id === "maren-kest")!.voice = { provider, model, voiceId: "harbour", label: "Harbour", assignedAtVersion: 4 } as never;
      return state;
    };
    const eleven = await mount(withVoice("elevenlabs", "eleven_multilingual_v2"));
    assert.match(card(eleven.container, cards(eleven.container, "Voice").at(-1)![0]!).getAttribute("aria-label") ?? "", /^Generate a line · \$/, "priced: the path can generate with it");
    const voxtral = await mount(withVoice("mistral", "voxtral-mini-tts"));
    assert.match(card(voxtral.container, cards(voxtral.container, "Voice").at(-1)![0]!).getAttribute("aria-label") ?? "", /^Generate a line · \$/, "a hosted reader generates through the same door");
    const disabled = withVoice("google", "gemini-3.8-flash-tts");
    disabled.app.manifest!.models.push(row("gemini-3.8-flash-tts", "google") as never);
    disabled.app.models.disabled.push("gemini-3.8-flash-tts");
    const gemini = await mount(disabled);
    assert.equal(cards(gemini.container, "Voice").at(-1)?.[0], "Generate a line · Voice page", "a disabled reader cannot open the paid generation door");
    const withOther = withVoice("comfyui", "comfyui-cloned-voice");
    withOther.app.manifest!.models.push(row("comfyui-cloned-voice", "comfyui") as never);
    const recipe = await mount(withOther);
    assert.equal(cards(recipe.container, "Voice").at(-1)?.[0], "Generate a line · Voice page", "the recipe is not on the list: the door points at the Voice page");
  });
});
