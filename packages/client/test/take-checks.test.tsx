import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { takeLookKey, type ClientMessage, type ProductionBundle, type Take, type TakeChecksRecord, type TakeLookRecord } from "@arke-studio/contracts";
import { TakeChecks } from "../src/components/take-checks.js";
import { __applyEventForTest, __setBridgeForTest, __setStateForTest } from "../src/lib/store.js";
import type { ArkeBridge } from "../src/arke-bridge.js";
import { FIXTURE_STATE } from "./fixture-state.js";
import { FIXTURE_WORLD_ID } from "../src/screens/registry.js";

/**
 * A take's checks on the Generate bench (design turn 288c): the count beside its verdicts, the list
 * it opens, and Check for a take that has none of its media now.
 */

const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(dom.window, { getComputedStyle: () => ({ direction: "ltr" }), innerWidth: 1024, innerHeight: 768 });
Object.assign(globalThis, {
  window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true,
});

let root: Root | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null; __setBridgeForTest(null); __setStateForTest(FIXTURE_STATE);
  dom.document.body.innerHTML = "";
});

const SALTLIGHT = FIXTURE_STATE.world!.productions.find((production) => production.meta.id === "saltlight")!;
const base = SALTLIGHT.takes.find((take) => take.kind === "clip")!;
const CLIP: Take = { ...base, coversShots: [base.coversShots[0]!], media: "clip.mp4", mediaHash: "sha256:0123456789abcdef" };
const RECORD: TakeChecksRecord = {
  schemaVersion: 1, kind: "after-take", ts: "2026-11-25T12:00:00.000Z", takeId: CLIP.id, shotId: CLIP.coversShots[0]!, sourceHash: CLIP.mediaHash!,
  items: [
    { id: "words", result: "pass", says: "as written" },
    { id: "unwritten-voice", result: "fix", says: "at 7.6 s", endAtSec: 7.5 },
    { id: "cuts-inside", result: "pass", says: "none" },
    { id: "camera", result: "pass", says: "handheld · 7 px" },
    { id: "outside", result: "pass", says: "holds" },
  ],
  skipped: [{ id: "lip-sync", reason: "no-voice-sent" }, { id: "stillness", reason: "no-person" }],
};

async function mount(production: ProductionBundle, take: Take) {
  const sent: ClientMessage[] = [];
  __setBridgeForTest({ appVersion: "test", platform: "test", connect() {}, subscribe() {}, send: (json: string) => { sent.push(JSON.parse(json)); } } satisfies ArkeBridge);
  const container = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    __setStateForTest(FIXTURE_STATE, { connection: "open" });
    root!.render(<TakeChecks worldId={FIXTURE_WORLD_ID} production={production} take={take} />);
  });
  return { container, sent };
}

const click = async (element: Element | null) => {
  assert.ok(element, "present");
  await act(async () => element.dispatchEvent(new dom.Event("click", { bubbles: true })));
};
/** The measured list's rows: the panel's first list. What was looked at is the second. */
const measured = (container: HTMLElement) => container.querySelectorAll(".fy-takechecks__list")[0]!.querySelectorAll(".fy-takechecks__row");
const looked = (container: HTMLElement) => [...container.querySelectorAll(".fy-takechecks__list")[1]!.querySelectorAll(".fy-takechecks__row")]
  .map((row) => [row.querySelector(".fy-takechecks__label")!.textContent, row.querySelector(".fy-takechecks__result")?.textContent ?? null, row.getAttribute("data-result")]);

describe("a take's checks on the bench (design turn 288c)", () => {
  it("counts what passed beside the take and opens the list, labels and figures only", async () => {
    const { container } = await mount({ ...SALTLIGHT, takeChecks: { [CLIP.id]: RECORD } }, CLIP);
    const count = container.querySelector(".fy-takechecks__count")!;
    assert.equal(count.textContent, "Checks · 4 of 5");
    assert.ok(count.querySelector(".fy-dot--warn"), "one to fix");
    assert.equal(container.querySelector(".fy-takechecks__panel"), null);
    await click(count);
    const rows = [...measured(container)].map((row) => [row.querySelector(".fy-takechecks__label")!.textContent, row.querySelector(".fy-takechecks__result")!.textContent, row.getAttribute("data-result")]);
    assert.deepEqual(rows, [["Words", "as written", "pass"], ["Voice nobody wrote", "at 7.6 s", "fix"], ["Cuts inside", "none", "pass"], ["Camera", "handheld · 7 px", "pass"],
      ["Outside", "holds", "pass"]]);
    assert.equal(container.querySelector(".fy-takechecks__panel small, .fy-takechecks__panel p"), null, "no caption");
  });

  it("counts and lists a check that could not be made, so a take is never all green with one missing (2026-11-26)", async () => {
    const unread: TakeChecksRecord = { ...RECORD, items: [{ id: "cuts-inside", result: "pass", says: "none" }, { id: "camera", result: "pass", says: "handheld · 7 px" },
      { id: "outside", result: "pass", says: "holds" }],
      skipped: [{ id: "words", reason: "unavailable" }, { id: "unwritten-voice", reason: "unavailable" }, { id: "lip-sync", reason: "no-voice-sent" }, { id: "stillness", reason: "no-person" }] };
    const { container } = await mount({ ...SALTLIGHT, takeChecks: { [CLIP.id]: unread } }, CLIP);
    const count = container.querySelector(".fy-takechecks__count")!;
    assert.equal(count.textContent, "Checks · 3 of 5", "it read 2 of 2");
    assert.ok(count.querySelector(".fy-dot--warn"));
    await click(count);
    const rows = [...measured(container)].map((row) => [row.querySelector(".fy-takechecks__label")!.textContent, row.querySelector(".fy-takechecks__result")!.textContent]);
    assert.deepEqual(rows, [["Cuts inside", "none"], ["Camera", "handheld · 7 px"], ["Outside", "holds"], ["Words", "not checked"], ["Voice nobody wrote", "not checked"]],
      "what the take has nothing for (no read sent) is not listed");
  });

  it("checks a take without checks of its media the first time it is shown, and offers Check if that is refused", async () => {
    const stale = { ...RECORD, sourceHash: "sha256:ffffffffffffffff" };
    const production = { ...SALTLIGHT, takeChecks: { [CLIP.id]: stale } };
    const { container, sent } = await mount(production, CLIP);
    assert.equal(container.querySelector(".fy-takechecks__count"), null, "checks of other media are not this take's");
    const asked = (messages: ClientMessage[]) => messages.filter((message) => message.kind === "check-take");
    assert.deepEqual(asked(sent), [{ kind: "check-take", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", takeId: CLIP.id }], "checked on sight, once");
    assert.equal(container.querySelector("button")!.textContent, "Checking…");
    await act(async () => __applyEventForTest({ at: "2026-11-25T12:00:00.000Z", type: "command.failed", command: "check-take", requestId: null, reason: "No tools." }));
    assert.equal(container.querySelector("button")!.textContent, "Check");
    await click(container.querySelector("button"));
    assert.equal(asked(sent).length, 2, "the press asks again");
    // Shown again later in the same window, a take already asked about is not asked again on its own.
    await act(async () => root!.unmount()); root = null;
    const again = await mount(production, CLIP);
    assert.equal(asked(again.sent).length, 0);
  });

  it("counts checks from before stillness as owing it and the outside, lists them as not checked, and asks for them alone, once (review of PR 3495, issue 3502)", async () => {
    const before: TakeChecksRecord = { ...RECORD, items: RECORD.items.filter((item) => item.id !== "outside"), skipped: [{ id: "lip-sync", reason: "no-voice-sent" }] };
    const production = { ...SALTLIGHT, takeChecks: { [CLIP.id]: before } };
    const { container, sent } = await mount(production, CLIP);
    const count = container.querySelector(".fy-takechecks__count")!;
    assert.equal(count.textContent, "Checks · 3 of 6", "it read 3 of 4, all it had passed but one, and no stillness at all");
    const asked = (messages: ClientMessage[]) => messages.filter((message) => message.kind === "check-take");
    assert.deepEqual(asked(sent), [{ kind: "check-take", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", takeId: CLIP.id, owed: true }], "only what it owes, on sight");
    await click(count);
    assert.deepEqual([...measured(container)].map((row) => [row.querySelector(".fy-takechecks__label")!.textContent, row.querySelector(".fy-takechecks__result")!.textContent]).slice(-2),
      [["Stillness", "not checked"], ["Outside", "not checked"]]);
    await act(async () => root!.unmount()); root = null;
    assert.equal(asked((await mount(production, CLIP)).sent).length, 0, "asked once a window");
  });

  it("lists stillness with the take's other checks, and says it is of parts of the picture (issue 3452)", async () => {
    const record: TakeChecksRecord = { ...RECORD, items: [...RECORD.items, { id: "stillness", result: "fix", says: "held 5.0 s from 1.5 s · right" }], skipped: [{ id: "lip-sync", reason: "no-voice-sent" }] };
    const { container } = await mount({ ...SALTLIGHT, takeChecks: { [CLIP.id]: record } }, CLIP);
    await click(container.querySelector(".fy-takechecks__count"));
    const still = [...measured(container)].find((row) => row.querySelector(".fy-takechecks__label")!.textContent === "Stillness")!;
    assert.deepEqual([still.querySelector(".fy-takechecks__result")!.textContent, still.getAttribute("data-result"), still.getAttribute("title")],
      ["held 5.0 s from 1.5 s · right", "fix", "Parts of the picture, not people"]);
  });

  it("lists the view outside with its figure, and says it is of parts of the picture (issue 3502)", async () => {
    const rolled: TakeChecksRecord = { ...RECORD, items: RECORD.items.map((item) => (item.id === "outside" ? { id: "outside", result: "fix", says: "slides 23 px/s left from 1.0 s · right" } : item)) };
    const { container } = await mount({ ...SALTLIGHT, takeChecks: { [CLIP.id]: rolled } }, CLIP);
    assert.equal(container.querySelector(".fy-takechecks__count")!.textContent, "Checks · 3 of 5");
    await click(container.querySelector(".fy-takechecks__count"));
    const view = [...measured(container)].find((row) => row.querySelector(".fy-takechecks__label")!.textContent === "Outside")!;
    assert.deepEqual([view.querySelector(".fy-takechecks__result")!.textContent, view.getAttribute("data-result"), view.getAttribute("title")],
      ["slides 23 px/s left from 1.0 s · right", "fix", "Parts of the picture that slide while the room holds"]);
  });

  it("shows what was seen of the acting under the checks, and nothing once the take is trimmed (issue 3452)", async () => {
    const production: ProductionBundle = { ...SALTLIGHT, takeChecks: { [CLIP.id]: RECORD } };
    const key = takeLookKey({ ...production, takes: [...production.takes.filter((take) => take.id !== CLIP.id), CLIP] }, CLIP)!;
    assert.match(key, /^tl_[0-9a-f]{16}$/);
    const look: TakeLookRecord = { schemaVersion: 1, ts: "2026-12-06T12:00:00.000Z", key, takeId: CLIP.id, shotId: CLIP.coversShots[0]!, sourceHash: CLIP.mediaHash!, trimInSec: 0,
      performance: { answer: "does-not-play", note: "smiles through the hurt line" }, presence: { answer: "throughout" }, light: { answer: "holds" }, camera: { answer: "cannot-tell" }, by: "world-chat:test" };
    const withLook = { ...production, takes: [...production.takes.filter((take) => take.id !== CLIP.id), CLIP], takeLooks: { [key]: look } };
    const { container } = await mount(withLook, CLIP);
    await click(container.querySelector(".fy-takechecks__count"));
    // Filed before places (issue 3496), likeness (issue 3498) and the set (issue 3500) were asked, it never answered them: said so, and not as a "no".
    assert.deepEqual(looked(container), [["Performance", "Does not play it · smiles through the hurt line", "fix"], ["Everyone in", "Throughout", "pass"],
      ["Places", "Not answered", "none"], ["Likeness", "Not answered", "none"], ["Set", "Not answered", "none"], ["Light", "Holds", "pass"], ["Camera", "Cannot tell", "fix"]]);
    assert.equal(container.querySelectorAll(".fy-takechecks__list")[1]!.querySelector(".fy-takechecks__row")!.getAttribute("title"), "smiles through the hurt line");
    // A look that found someone out of their place, a face not theirs, or a world that moves, says who and what, beside the others.
    await act(async () => root!.unmount()); root = null;
    const misplaced = { ...look, places: { answer: "not-as-placed" as const, note: "Maren at the wheelhouse door" },
      likeness: { answer: "does-not-match" as const, note: "Maren's face rounder than her photo" }, set: { answer: "moves" as const, note: "the quay slides past the window from 2 s" } };
    const placed = await mount({ ...withLook, takeLooks: { [key]: misplaced } }, CLIP);
    await click(placed.container.querySelector(".fy-takechecks__count"));
    assert.deepEqual(looked(placed.container).slice(2, 5), [["Places", "Not as placed · Maren at the wheelhouse door", "fix"],
      ["Likeness", "Does not match · Maren's face rounder than her photo", "fix"], ["Set", "Moves · the quay slides past the window from 2 s", "fix"]]);
    // A world that holds is what the shot asked.
    await act(async () => root!.unmount()); root = null;
    const held = await mount({ ...withLook, takeLooks: { [key]: { ...look, set: { answer: "holds" as const } } } }, CLIP);
    await click(held.container.querySelector(".fy-takechecks__count"));
    assert.deepEqual(looked(held.container)[4], ["Set", "Holds", "pass"]);
    // Chosen and played from two seconds in, it is another take to look at.
    await act(async () => root!.unmount()); root = null;
    const trimmed = await mount({ ...withLook, selections: { ...withLook.selections, [CLIP.coversShots[0]!]: { acceptedTakeId: CLIP.id, trimInSec: 2 } } }, CLIP);
    await click(trimmed.container.querySelector(".fy-takechecks__count"));
    assert.deepEqual(looked(trimmed.container), [["Not looked at", null, "none"]]);
  });

  it("is not on a still or a take of several shots", async () => {
    const still = await mount(SALTLIGHT, { ...CLIP, kind: "frame" });
    assert.equal(still.container.innerHTML, "");
  });

  it("offers a board's segment its board cut again, and waits on the press only until new segments or a refusal come back (issue 3410)", async () => {
    const pass: Take = { ...CLIP, id: "tk_01M8RECVT0000000000000000P", coversShots: ["sh_12", "sh_13"] };
    const { media: _media, mediaHash: _hash, ...made } = CLIP;
    const segment: Take = { ...made, id: "tk_01M8RECVT0000000000000000S", coversShots: ["sh_12"], segment: { passTakeId: pass.id, inSec: 0, outSec: 4 } };
    const record = { ...RECORD, takeId: segment.id, sourceHash: pass.mediaHash!, items: [{ id: "cuts-inside" as const, result: "fix" as const, says: "end from the plan · at 1.1 s" }] };
    const production = { ...SALTLIGHT, takes: [...SALTLIGHT.takes, pass, segment], takeChecks: { [segment.id]: record } };
    const { container, sent } = await mount(production, segment);
    await click(container.querySelector(".fy-takechecks__count"));
    const press = () => [...container.querySelectorAll(".fy-takechecks__foot button")].find((button) => /Re-cut/.test(button.textContent ?? ""));
    assert.equal(press()?.textContent, "Re-cut board");
    await click(press()!);
    assert.deepEqual(sent.filter((message) => message.kind === "recut-board"), [{ kind: "recut-board", worldId: FIXTURE_WORLD_ID, productionId: "saltlight", takeId: segment.id }]);
    assert.equal(press()?.textContent, "Re-cutting…");
    await act(async () => __applyEventForTest({ at: "2026-12-01T12:00:00.000Z", type: "command.failed", command: "recut-board", requestId: null, reason: "Already cut where its picture cuts." }));
    assert.equal(press()?.textContent, "Re-cut board");
    // A clip of its own shot has no board to cut.
    await act(async () => root!.unmount()); root = null;
    const own = await mount({ ...SALTLIGHT, takeChecks: { [CLIP.id]: RECORD } }, CLIP);
    await click(own.container.querySelector(".fy-takechecks__count"));
    assert.equal([...own.container.querySelectorAll(".fy-takechecks__foot button")].some((button) => /Re-cut/.test(button.textContent ?? "")), false);
  });
});
