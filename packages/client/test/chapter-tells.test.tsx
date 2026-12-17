import assert from "node:assert/strict";
import { it, afterEach } from "node:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { readTells, type ChapterReview, type ReviewTask, type TellDraft } from "@arke-studio/contracts";
import { ChapterTellsReport } from "../src/components/chapter-tells.js";
import { ChapterTellNote, manuscriptTellMarks } from "../src/screens/chapter-tell-notes.js";
const dom = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window: dom.window, document: dom.document, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); dom.document.body.innerHTML = ""; });

// Twenty paragraphs of fifty numbered words, each closed so none is inside another: a quote names one place.
const body = Array.from({ length: 20 }, (_, p) => Array.from({ length: 50 }, (_, w) => `w${p * 50 + w}x`).join(" ")).join("\n\n");
const prose: ReviewTask = { id: "prose", specialist: "prose", state: "complete", images: [], skill: "chapter-prose-review@v2" };
const review = (tasks: ReviewTask[], drafts?: TellDraft[]): ChapterReview => ({ worldId: "world", productionId: "book", chapterId: "one", schemaVersion: 1, id: "11111111-1111-4111-a111-111111111111",
  requestId: "request", title: "One", createdAt: "now", updatedAt: "now", status: "complete", sourceHash: "hash", contextHash: "context", body, images: [], tasks, facts: [], findings: [],
  checks: [], rejectedFindings: 0, stale: false, staleReasons: [], audioListened: false, ...(drafts ? { tells: readTells(body, drafts) } : {}) });
async function render(value: ChapterReview) {
  const container = dom.document.createElement("div"); dom.document.body.append(container); root = createRoot(container as unknown as HTMLElement);
  await act(async () => root!.render(<ChapterTellsReport review={value} />));
  return container;
}

it("shows the chapter's tells, the strip against the line and each crowded passage", async () => {
  const kinds = ["metaphor", "metaphor", "metaphor", "metaphor", "metaphor", "pivot", "pivot", "pivot", "notxy", "three"] as const;
  const crowded: TellDraft[] = kinds.map((kind, i) => ({ kind, quote: `w${300 + i * 10}x` }));
  const container = await render(review([prose], [...crowded, { kind: "list", quote: "w900x" }, { kind: "list", quote: "w900x" }, { kind: "pivot", quote: "not in the chapter" }]));
  const text = container.textContent ?? "";
  assert.match(text, /11 tells/); assert.match(text, /1,000 words/); assert.match(text, /11 per 1,000 words/);
  assert.match(container.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "", /start to end: 10, 0, 1\. The line is 10\./);
  assert.equal(container.querySelectorAll(".fy-tells__bar--crowded").length, 1);
  assert.match(text, /10 in 450 words · Metaphor 5 · Pivot sentence 3 · Rule of three 1 · Not X but Y 1/);
  assert.match(container.querySelector(".fy-tells__passage q")?.textContent ?? "", /^w300x w301x/);
  assert.match(text, /Not an AI detector/); assert.match(text, /The line is provisional/); assert.match(text, /Dialogue is not counted/);
  assert.match(text, /Not counted: 1 not in the chapter, 1 repeated\./);
});

it("says none crowded when the tells are spread out", async () => {
  const container = await render(review([prose], [{ kind: "metaphor", quote: "w10x" }, { kind: "pivot", quote: "w600x" }]));
  assert.match(container.textContent ?? "", /None crowded\. 2 in 1,000 words, spread out\./);
  assert.equal(container.querySelectorAll(".fy-tells__bar--crowded").length, 0);
});

it("reports zero, one and several tells in the sparse manuscript note", async () => {
  const container = dom.document.createElement("div"); dom.document.body.append(container); root = createRoot(container as unknown as HTMLElement);
  const samples = [
    [readTells("", []), "None crowded. 0 tells in 0 words."],
    [readTells("Stopped.", [{ kind: "pivot", quote: "Stopped." }]), "None crowded. 1 tell in 1 word."],
    [readTells(body, [{ kind: "metaphor", quote: "w10x" }, { kind: "pivot", quote: "w600x" }]), "None crowded. 2 tells in 1,000 words, spread out."],
  ] as const;
  for (const [reading, expected] of samples) {
    await act(async () => root!.render(<ChapterTellNote reading={reading} current={null} kind={null} changed={false} disabled={false}
      onPick={() => {}} onKind={() => {}} onDecide={() => {}} />));
    assert.equal(container.querySelector(".fy-tell-note > p")?.textContent, expected);
  }
});

it("marks only a crowded passage and keeps its own line, kind and saved decision in the manuscript", async () => {
  const value = review([prose], []);
  const reading = readTells(body, [
    ...[300, 301, 302, 303].map(n => ({ kind: "metaphor" as const, quote: `w${n}x` })),
    { kind: "pivot", quote: "w950x" },
  ], 8, 4);
  value.tells = reading;
  const marks = manuscriptTellMarks(value, body, "p1", "metaphor");
  assert.equal(marks.passages.length, 1);
  assert.equal(marks.passages[0]!.tells.length, 4, "the distant pivot has no mark");
  value.passageDecisions = { p1: { decision: "intentional" } };
  assert.equal(manuscriptTellMarks(value, "Preface.\n\n" + body, "p1", null).passages[0]?.kept, true);
  const container = dom.document.createElement("div"); dom.document.body.append(container); root = createRoot(container as unknown as HTMLElement);
  const events: string[] = [];
  await act(async () => root!.render(<ChapterTellNote reading={reading} current="p1" kind={null} changed={false} disabled={false}
    onPick={id => events.push(id)} onKind={kind => events.push(String(kind))} onJump={start => events.push(String(start))} onDecide={decision => events.push(decision)} />));
  assert.match(container.textContent ?? "", /4 in 450 words · Line 8/);
  assert.equal(container.querySelectorAll("details dt").length, 6);
  assert.equal(container.querySelector(".fy-tell-kinds i")?.getAttribute("data-crowded"), "true");
  await act(async () => { container.querySelector<HTMLButtonElement>("button.fy-tells__bar")!.click(); container.querySelector<HTMLButtonElement>(".fy-tell-kinds button")!.click(); });
  assert.deepEqual(events, ["0", "metaphor"]);
});

it("says an older saved reading counts dialogue, not that it leaves it out", async () => {
  // Codex on PR 2161: a v1 reading still holds its dialogue tells, so it must not be labelled narration only.
  const container = await render(review([{ ...prose, skill: "chapter-prose-review@v1" }], [{ kind: "metaphor", quote: "w10x" }]));
  const text = container.textContent ?? "";
  assert.match(text, /This older reading counts dialogue\./);
  assert.doesNotMatch(text, /Dialogue is not counted/);
});

it("says when the check did not run, and stays silent for reviews from before it existed", async () => {
  const failed = await render(review([{ ...prose, state: "failed", detail: "The prose reviewer returned no tells list." }]));
  assert.match(failed.textContent ?? "", /Not checked\. The prose reviewer returned no tells list\./);
  await act(async () => root!.unmount()); root = undefined;
  const legacy = await render(review([{ id: "script", specialist: "script", state: "complete", images: [], skill: "chapter-script-review@v3" }]));
  assert.equal(legacy.textContent, "");
});
