import assert from "node:assert/strict";
import { it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { readTells, sha256Hex, type TellRewriteAttempt } from "@arke-studio/contracts";
import { applyKeptRewrites, markedInsertion, matchesRewriteBody, RewriteResult, rewriteEvidenceLabel, rewriteVerdict } from "../src/screens/chapter-tell-rewrite.js";
import type { PassageView } from "../src/lib/chapter-passage-checks.js";
import { CompareVersions } from "../src/screens/chapter-compare.js";
import { PageHeldBar } from "../src/screens/chapter-room.js";

const text = "The gate rang. The rust ran.";
const reading = readTells(text, [{kind: "pivot", quote: "The gate rang."}], 1, 1);
const before = reading.passages[0]!.densest;
const after = { ...before, count: 0, byKind: { ...before.byKind, pivot: 0 } };
const attempt: TellRewriteAttempt = { requestId: "req", baseHash: "base", start: 0, end: 12, state: "staged", before, after,
  stillCrowded: false, newTells: [], proposedBodyHash: "sha256:" + sha256Hex(text) };

it("names the active phase, failed score and changed candidate without claiming a measured result", () => {
  const html = (a: TellRewriteAttempt, matches: boolean, partial = false) => renderToStaticMarkup(<RewriteResult attempt={a} matches={matches} partial={partial} onStop={() => {}} />);
  assert.equal(matchesRewriteBody(attempt, text), true);
  assert.equal(matchesRewriteBody(attempt, text + " Later."), false);
  assert.match(html({ ...attempt, state: "rewriting" }, true), /Rewriting….*Stop/s);
  assert.match(html({ ...attempt, state: "checking" }, true), /Checking the rewrite….*Stop/s);
  assert.match(html({ ...attempt, state: "cancelled", detail: "Writer stopped." }, false), /Rewrite stopped.*Writer stopped/s);
  assert.match(html({ ...attempt, checkError: "Model was offline" }, true), /Not checked.*offline/s);
  assert.match(html(attempt, true), /Under the line.*1 → 0/s);
  assert.match(html(attempt, true, true), /Changed.*Check the saved passage again/s);
  assert.equal(rewriteVerdict({...attempt, stillCrowded: true}, true), "Still crowded");
  assert.equal(rewriteVerdict(attempt, false), "Not checked");
});

it("draws overlapping new devices only inside the actual inserted letters at their absolute offsets", () => {
  const html = renderToStaticMarkup(<ins>{markedInsertion("silver bell", 40, [
    { kind: "metaphor", start: 38, end: 46 }, { kind: "pivot", start: 43, end: 55 },
    { kind: "list", start: 55, end: 65 },
  ])}</ins>);
  const { document } = parseHTML(html);
  assert.equal(document.querySelector("ins")!.textContent, "silver bell");
  assert.deepEqual([...document.querySelectorAll(".fy-tell-mark--new")].map(mark => [mark.textContent, mark.getAttribute("title")]),
    [["sil", "Metaphor"], ["ver", "Metaphor, Pivot sentence"], [" bell", "Pivot sentence"]]);
  assert.equal(markedInsertion("unaltered", 0, []), "unaltered");
});

it("does not compare an older dialogue-inclusive reading with the new narration count", () => {
  const legacy = { ...attempt, beforeIncludesDialogue: true as const };
  const note = renderToStaticMarkup(<RewriteResult attempt={legacy} matches />);
  assert.match(note, /Original reading included dialogue/);
  assert.match(note, /0<\/b> narration tells/);
  assert.doesNotMatch(note, /→/);
  assert.equal(rewriteEvidenceLabel(legacy, true), "AI tells 0 in narration · under the line");
  assert.equal(rewriteEvidenceLabel(attempt, true), "AI tells 1 → 0 · under the line");
});

it("uses the accepted version and exact words after reopening, with separate outcomes for partial keeps, unchecked and still-crowded rewrites", () => {
  function open(a: TellRewriteAttempt, body = text, checked = false) {
    const view: PassageView = { state: "original", count: before, range: { start: 0, end: body.length, text: body },
      comparable: true, busy: false, marks: [], ...(checked ? { checkedReading: reading } : {}) };
    const receipts = applyKeptRewrites({ passageRewrites: { p1: [a] } }, new Map([["p1", view]]), 6, body);
    return { view, receipt: receipts.has("p1") };
  }
  const kept = { ...attempt, kept: { version: 6, all: true } };
  assert.equal(open(kept).view.state, "cleared");
  assert.equal(open({...kept, stillCrowded: true}).view.state, "crowded");
  const failed = open({...kept, checkError: "Offline"});
  assert.ok(failed.receipt);
  assert.equal(failed.view.state, "changed", "a failed check never clears the note");
  assert.equal(open({...kept, kept: {version: 6, all: false}}).view.marks[0]?.changed, true);
  assert.equal(open(kept, text+" An edit.").receipt, false);
  assert.equal(open(kept, text+" An edit.").view.state, "changed");
  assert.equal(open(kept, text, true).receipt, false, "a fresh stretch check owns today's result");
  assert.equal(open({...kept, kept: {version: 7, all: true}}).view.state, "original");
});

it("retains accepted stretch evidence and every current crowded quotation when edits elsewhere move the passage", () => {
  const lead = "A new introduction. ", body = lead + text;
  const kept = { ...attempt, kept: { version: 6, all: true }, proposedStretchHash: "sha256:" + sha256Hex(text) };
  function show(a: TellRewriteAttempt, words = text) {
    const view: PassageView = { state: "changed", count: before, range: { start: lead.length, end: lead.length + words.length, text: words },
      comparable: true, busy: false, marks: [] };
    const result = applyKeptRewrites({ passageRewrites: { p1: [a] } }, new Map([["p1", view]]), 7, words === text ? body : lead + words);
    return { view, result };
  }
  assert.equal(show(kept).view.state, "cleared");
  const crowded = show({...kept, after: before, crowdedReading: reading, stillCrowded: true});
  assert.equal(crowded.view.state, "crowded");
  assert.equal(crowded.view.marks[0]?.tells[0]?.start, lead.length);
  assert.equal(crowded.view.marks[0]?.tells[0]?.kind, "pivot");
  assert.equal(show({...kept, checkError: "Check failed"}).result.has("p1"), true);
  assert.equal(show(kept, "The gate changed.").view.state, "changed");
  assert.equal(show({...kept, kept: {version: 6, all: false}}).result.has("p1"), false);
});

it("labels only actual rewrite versions and gives a still-crowded candidate three equally weighted decisions", () => {
  const nothing = () => {};
  const versions = renderToStaticMarkup(<CompareVersions kept={[2, 3, 4]} rewriteVersions={[3, 5]} now={{ version: 5, body: text }}
    read={async () => text} locked={false} onRestore={nothing} onClose={nothing} />);
  assert.match(versions, /v3 · Arke rewrite/);
  assert.match(versions, /Now · v5 · Arke rewrite/);
  assert.doesNotMatch(versions, /v[24] · Arke rewrite/);
  const held = renderToStaticMarkup(<PageHeldBar name="Rewrite" detail="3 edits" evidence="11 → 7 · still crowded" quietKeep
    refuse={{ label:"Refuse all", onPress:nothing }} keep={{ label:"Accept 3 of 3", onPress:nothing }} retry={{ disabled:false, onPress:nothing }} />);
  const buttons = [...parseHTML(held).document.querySelectorAll("button")];
  assert.deepEqual(buttons.map(b => b.textContent), ["Refuse all", "Try again", "Accept 3 of 3"]);
  assert.ok(buttons.every(b => b.classList.contains("ui-btn--ghost")));
});
