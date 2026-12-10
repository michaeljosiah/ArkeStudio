import assert from "node:assert/strict";
import { it } from "node:test";
import { readTellStretch, resolveTellStretch, tellPassageRange } from "../src/chapter-tell-stretch.js";
import { readTells, type TellDraft } from "../src/chapter-tells.js";

const span = (body: string, words: string) => {
  const start = body.indexOf(words);
  assert.notEqual(start, -1);
  return { start, end: start + words.length };
};

it("tracks raw Markdown offsets through edits outside and inside the reviewed words", () => {
  const lead = "An opening.\r\n\r\nBefore the clock struck. ";
  const tail = " After the clock struck.\r\n\r\nAn ending.";
  const words = "**Three** lights and one shadow.";
  const original = lead + words + tail, saved = span(original, words);
  const unrelated = "🌙\r\n" + original.replace("An ending.", "Another ending.");
  assert.deepEqual(resolveTellStretch(original, unrelated, saved), { ...span(unrelated, words), text: words });
  const rewrite = "*One* light.\r\n\r\nThe shadow had gone.";
  const current = unrelated.replace(words, rewrite);
  assert.deepEqual(resolveTellStretch(original, current, saved), { ...span(current, rewrite), text: rewrite });
});

it("refuses deleted, unanchored, duplicated, out-of-bounds and oversized requests", () => {
  const before = "At the west entrance. ", after = " Under the east window.";
  const words = "Original words.";
  const body = before + words + after, range = span(body, words);
  const resolve = (current: string) => resolveTellStretch(body, current, range);
  assert.equal(resolve(before + after), null);
  assert.equal(resolve(before + " \n " + after), null);
  assert.equal(resolve("Changed entrance. Rewritten words." + after), null);
  assert.equal(resolve(body + "\n" + body), null);
  assert.equal(resolve(words + "\n" + before + "Different words." + after), null);
  assert.equal(resolveTellStretch(body, body, { start: -1, end: 5 }), null);
  assert.equal(resolveTellStretch(body, body, { start: 1.5, end: 5 }), null);
  assert.equal(resolve("x".repeat(60_001)), null);
});

it("uses unique words across an ambiguous edge when only the interior changed", () => {
  const lead = "The ";
  const inside = "only original boundary. " + "A sentence. ".repeat(35) + "The old volume. The final phrase.";
  const old = lead + inside + "\r\n", range = { start: lead.length, end: old.trimEnd().length };
  const edited = inside.replace("old volume", "newer volume"), current = lead + edited + "\r\n";
  assert.deepEqual(resolveTellStretch(old, current, range), { start: lead.length, end: current.trimEnd().length, text: edited });
  assert.equal(resolveTellStretch(old, current + current, range), null, "a duplicated crossing context cannot locate the edit");

  const suffix = " ends.";
  const book = inside + suffix + " Another passage ends.";
  const saved = edited + suffix + " An amended passage ends.";
  assert.deepEqual(resolveTellStretch(book, saved, { start: 0, end: inside.length }), { start: 0, end: edited.length, text: edited });
});

it("relocates a rewritten short chapter between its leading whitespace and saved final newline", () => {
  const before = "  Earlier marked prose.\r\n", after = " Edited marked prose.\r\n";
  assert.deepEqual(resolveTellStretch(before, after, { start: 2, end: before.trimEnd().length }),
    { start: 1, end: after.trimEnd().length, text: "Edited marked prose." });
});

it("rechecks every connected window, including a surviving cluster beyond the old densest one", () => {
  const words = Array.from({ length: 2_000 }, (_, n) => `word${n}x`);
  const body = words.join(" ");
  const starts = [90, 92, 94, 96, 98, 100, 520, 522, 524, 526, 528, 530, 1550, 1552, 1554, 1556, 1558];
  const tag = (n: number): TellDraft => ({ kind: "pivot", quote: words[n]! });
  const reading = readTells(body, starts.map(tag));
  assert.equal(reading.passages.length, 2);
  const passage = reading.passages[0]!, range = tellPassageRange(body, reading, passage);
  assert.ok(range.end > passage.densest.end && range.end > passage.end);
  assert.ok(range.end < reading.passages[1]!.start);
  const surviving = [522, 524, 526, 528, 530].map(tag);
  const result = readTellStretch(body, range, surviving, reading);
  assert.equal(result.densest.count, 5);
  assert.equal(result.reading.passages.length, 1, "the remote cluster alone reaches the kind line");
  assert.equal(result.reading.tells[0]!.start + range.start, body.indexOf(words[522]!));
  const cleared = readTellStretch(body, range, surviving.slice(1), reading);
  assert.equal(cleared.densest.count, 4);
  assert.equal(cleared.reading.passages.length, 0);
});

it("keeps original dialogue context, local quote identity, saved lines and no-tell word coverage", () => {
  const body = "Echo outside. She said, “Two voices crossed the yard!”\n\nEcho outside. A clock. A bell. A lamp. A drum.";
  const range = { start: body.indexOf("voices"), end: body.length };
  const quotes = ["voices crossed", "Echo outside.", "A clock.", "A bell.", "A lamp."];
  const drafts: TellDraft[] = quotes.map(quote => ({ kind: "metaphor", quote }));
  const lines = { line: 8, kindLine: 4, stretchWords: 450 };
  const result = readTellStretch(body, range, drafts, lines);
  assert.equal(result.dialogue, 1);
  assert.equal(result.reading.ambiguous, 0, "only one Echo occurs in the excerpt supplied to the model");
  assert.deepEqual(result.reading.tells.map(t => t.quote), quotes.slice(1));
  assert.equal(result.reading.passages.length, 1);
  assert.equal(readTellStretch(body, range, drafts, { ...lines, line: 10, kindLine: 5 }).reading.passages.length, 0);
  const empty = readTellStretch(body, range, [], { ...lines, stretchWords: 3 });
  assert.deepEqual([empty.densest.count, empty.densest.words, empty.reading.stretchWords], [0, 3, 3]);
  assert.throws(() => readTellStretch(body, { start: 0, end: body.length + 1 }, [], lines));
});
