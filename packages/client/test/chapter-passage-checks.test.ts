import assert from "node:assert/strict";
import { it } from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { readTells, readTellStretch, resolveTellStretch, tellPassageRanges, type ChapterReview, type ReviewTask, type TellDraft } from "@arke-studio/contracts";
import { manuscriptPassageViews, manuscriptTellStrip } from "../src/lib/chapter-passage-checks.js";
import { ChapterTellNote, type ChapterTellNoteProps } from "../src/screens/chapter-tell-notes.js";

const words = Array.from({ length: 1_400 }, (_, n) => `word${n}x`);
const body = words.join(" "), tag = (n: number): TellDraft => ({ kind: "pivot", quote: words[n]! });
const reading = readTells(body, [90, 92, 94, 96, 98, 1_050, 1_052, 1_054, 1_056, 1_058].map(tag));
const task: ReviewTask = { id: "prose", specialist: "prose", state: "complete", skill: "chapter-prose-review@v2", images: [] };
const review: ChapterReview = { schemaVersion: 1, worldId: "w", productionId: "p", chapterId: "c", requestId: "request", id: "id", title: "Chapter",
  createdAt: "", updatedAt: "", status: "complete", sourceHash: "", contextHash: "", body, tasks: [task], images: [], facts: [], findings: [],
  checks: [], stale: false, staleReasons: [], audioListened: false, rejectedFindings: 0, tells: reading };
const ranges = tellPassageRanges(body, reading);
const changed = body.replace(words[94]!, "New sentence.");
const target = resolveTellStretch(body, changed, ranges.get("p1")!)!;
const before = reading.passages[0]!.densest;
function recorded(drafts: TellDraft[]) {
  const { reading, densest } = readTellStretch(changed, target, drafts, review.tells!);
  return { text: target.text, before, task, reading, densest };
}

it("changes only the edited passage and maps each surviving mark to the live saved words", () => {
  const views = manuscriptPassageViews(review, changed, ranges);
  assert.equal(views.get("p1")?.state, "changed");
  assert.deepEqual(views.get("p1")?.marks.map(m => [m.changed, m.tells.length]), [[true, 0]]);
  assert.equal(views.get("p2")?.state, "original");
  const tell = views.get("p2")!.marks[0]!.tells[0]!;
  assert.equal(changed.slice(tell.start, tell.end), words[1_050]);
  assert.equal(manuscriptTellStrip(review, changed, ranges, views).historical, true);
});

it("clears only the checked words, updates the strip, and lifts the result after a further edit", () => {
  const r = { ...review, passageChecks: { p1: recorded([90, 92, 96, 98].map(tag)) } };
  const views = manuscriptPassageViews(r, changed, ranges), view = views.get("p1")!;
  assert.deepEqual([view.state, view.count.count, view.before?.count, view.marks.length], ["cleared", 4, 5, 0]);
  const strip = manuscriptTellStrip(r, changed, ranges, views);
  assert.equal(strip.historical, false);
  assert.deepEqual(strip.bars.map(bar => bar.count), [4, 0, 5, 0]);
  assert.equal(manuscriptPassageViews(r, changed.replace("New sentence.", "Edited again."), ranges).get("p1")?.state, "changed");
  assert.equal(manuscriptPassageViews(r, body, ranges).get("p1")?.state, "original");
  assert.equal(manuscriptPassageViews(r, "Another chapter.", ranges).get("p1")?.state, "unlocated");
});

it("paints only crowded rechecked quotes and keeps unassessed words or legacy dialogue out of comparisons", () => {
  const r = { ...review, passageChecks: { p1: recorded([100, 102, 104, 106, 108, 535].map(tag)) } };
  const shifted = "Intro. " + changed;
  const views = manuscriptPassageViews(r, shifted, ranges), view = views.get("p1")!;
  assert.equal(view.state, "crowded");
  const span = view.marks[0]!.tells[0]!;
  assert.equal(shifted.slice(span.start, span.end), words[100]);
  assert.equal(manuscriptTellStrip(r, shifted, ranges, views).historical, true);
  const legacy = manuscriptPassageViews({ ...r, tasks: [{ ...task, skill: "chapter-prose-review@v1" }] }, changed, ranges);
  assert.equal(legacy.get("p1")?.comparable, false);
  assert.equal(legacy.get("p1")?.state, "crowded");
});

it("keeps running, failed and stopped targeted checks separate from a completed verdict", () => {
  for (const [state, label] of [["running", "checking"], ["failed", "failed"], ["cancelled", "stopped"]] as const) {
    const r = { ...review, passageChecks: { p1: { text: target.text, before, task: { ...task, state, detail: "Passage check interrupted." } } } };
    const view = manuscriptPassageViews(r, changed, ranges).get("p1")!;
    assert.deepEqual([view.state, view.busy, view.checkedReading], [label, state === "running", undefined]);
    if (state === "running") {
      const edited = manuscriptPassageViews(r, changed.replace("New sentence.", "Another."), ranges).get("p1")!;
      assert.equal(edited.state, "changed"); assert.equal(edited.busy, true);
    }
  }
});

it("attaches original and rechecked editorial decisions only to the words each reviewed", () => {
  const r: ChapterReview = { ...review, passageDecisions: { p1: { decision: "dismissed" } },
    passageChecks: { p1: { ...recorded([100, 102, 104, 106, 108].map(tag)), decision: { decision: "intentional" } } } };
  assert.equal(manuscriptPassageViews(r, body, ranges).get("p1")?.decision, "dismissed");
  assert.equal(manuscriptPassageViews(r, changed, ranges).get("p1")?.decision, "intentional");
  const again = changed.replace("New sentence.", "A different sentence.");
  assert.equal(manuscriptPassageViews(r, again, ranges).get("p1")?.decision, undefined);
});

it("exposes a manual recheck on saved words, Stop on a running check and a truthful completed result", async () => {
  const dom = parseHTML("<html><body><main></main></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true });
  const host = dom.document.querySelector("main")!, root = createRoot(host);
  const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent === label);
  let checks = 0, stops = 0;
  const props: ChapterTellNoteProps = { reading, current: "p1", kind: null, changed: true, disabled: false, canCheck: false, needsSave: true,
    onPick() {}, onKind() {}, onDecide() {}, onCheck() { checks++; } };
  const render = async (r: ChapterReview, extra: Partial<ChapterTellNoteProps> = {}) => {
    const view = manuscriptPassageViews(r, changed, ranges).get("p1")!;
    await act(async () => root.render(createElement(ChapterTellNote, { ...props, view, ...extra })));
  };
  try {
    await render(review);
    assert.ok(button("Check again")?.disabled); assert.match(host.textContent!, /Save the passage/);
    await render(review, { canCheck: true, needsSave: false });
    assert.equal(checks, 0); await act(async () => button("Check again")!.click()); assert.equal(checks, 1);
    const running = { ...review, passageChecks: { p1: { text: target.text, before, task: { ...task, state: "running" as const } } } };
    await render(running, { onStop() { stops++; } });
    assert.equal(button("Check again"), undefined); await act(async () => button("Stop check")!.click()); assert.equal(stops, 1);
    const done = { ...review, passageChecks: { p1: recorded([90, 92, 96, 98].map(tag)) } };
    await render(done, { needsSave: false });
    assert.match(host.textContent!, /Cleared/); assert.match(host.textContent!, /was 5/);
    await render({ ...done, tasks: [{ ...task, skill: "chapter-prose-review@v1" }] }, { needsSave: false });
    assert.doesNotMatch(host.textContent!, /was 5/); assert.match(host.textContent!, /included dialogue/);
  } finally { await act(async () => root.unmount()); }
});
