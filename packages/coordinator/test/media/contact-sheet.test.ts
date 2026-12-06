import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_SHEET_LIMITS, AgentContactSheetSchema } from "@arke-studio/contracts";
import { setTimeout as delay } from "node:timers/promises";
import { bandCellWidth, clockLabel, composeSeamPage, composeSheetPage, findCuts, nameLabel, tileLabel } from "../../src/media/contact-sheet.js";
import { inParallel } from "../../src/world-chat/media-measure.js";

test("the decode pool stops at the first failure, tells the decodes in flight to stop, and answers only once they have", async () => {
  const started: number[] = [], finished: number[] = [];
  const work = async (item: number, signal: AbortSignal) => {
    started.push(item);
    if (item === 1) { await delay(5); throw new Error("refused"); }
    // A decoder that stops when told, but takes a moment to.
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    await delay(20); finished.push(item); return item;
  };
  await assert.rejects(inParallel([0, 1, 2, 3, 4, 5], new AbortController().signal, work), /refused/);
  assert.deepEqual(started, [0, 1, 2]); assert.deepEqual(finished.sort(), [0, 2]);
  // Results keep the items' order however the work finishes, and a cancelled caller starts nothing.
  assert.deepEqual(await inParallel([3, 1, 2, 5], new AbortController().signal, async item => { await delay(item); return item * 2; }), [6, 2, 4, 10]);
  const cancelled = new AbortController(); cancelled.abort();
  let ran = 0;
  await assert.rejects(inParallel([1, 2], cancelled.signal, async item => { ran++; return item; }));
  assert.equal(ran, 0);
});

test("cuts are the steps that jump far above the steps around them; a busy shot and a flash are not cut on", () => {
  // Ten frames a second: shots change at 3.2 s and 7.5 s; a fast pan in between steps 8 a frame.
  const steps = Array.from({ length: 119 }, (_, i) => i === 31 || i === 74 ? 60 : i > 40 && i < 60 ? 8 : 1.5);
  assert.deepEqual(findCuts(steps, 10), [3.2, 7.5]);
  // Two jumps 0.3 s apart (a flash) are one cut, and none comes before half a second of picture.
  const flash = Array.from({ length: 60 }, (_, i) => i === 2 || i === 20 || i === 23 ? 60 : 1);
  assert.deepEqual(findCuts(flash, 10), [2.1]);
});

test("a tile's label is its number and start, minutes and tenths", () => {
  assert.equal(tileLabel(1, 0), "1  0:00.0"); assert.equal(tileLabel(12, 176.63), "12  2:56.6"); assert.equal(tileLabel(40, 61.04), "40  1:01.0");
});

test("a scan's tile gives its time in hundredths, so four frames a second are four times (issue 3356)", () => {
  assert.equal(tileLabel(9, 273.25, 2), "9  4:33.25"); assert.equal(tileLabel(1, 59.995, 2), "1  1:00.00");
  assert.equal(clockLabel(4.3, 2), "0:04.30"); assert.equal(clockLabel(176.63), "2:56.6");
});

test("a page lays tiles five to a row with their labels drawn beneath", () => {
  const { tileWidth: w, tileHeight: h } = AGENT_SHEET_LIMITS, rgba = new Uint8Array(w * h * 4).fill(200);
  const page = composeSheetPage(Array.from({ length: 7 }, (_, i) => ({ rgba, label: tileLabel(i + 1, i * 3) })));
  assert.equal(page.width, 5 * w + 6 * 8); assert.equal(page.height, 2 * (h + 22) + 3 * 8);
  // The first tile's corner is the tile; the label strip under it holds light pixels of the digits.
  assert.equal(page.pixels[(8 * page.width + 8) * 4], 200);
  let lit = 0;
  for (let y = 8 + h + 4; y < 8 + h + 18; y++) for (let x = 10; x < 120; x++) if (page.pixels[(y * page.width + x) * 4]! > 200) lit++;
  assert.ok(lit > 40, String(lit));
});

/* A take's strip opens on each named person's photo, labelled with their name (issue 3498). */
test("a person's name labels their photo in capitals the font can draw, no wider than the tile", () => {
  assert.equal(nameLabel("Maren Kest"), "MAREN KEST");
  assert.equal(nameLabel("Ifẹ́ Adéyẹmí-O'Brien"), "IFE ADEYEMI-O'BRIEN", "accents off, a hyphen and an apostrophe kept");
  assert.equal(nameLabel("Adeyemi \"Ade\" Akinola"), "ADEYEMI ADE AKINOLA", "what it has no glyph for is a space");
  assert.equal(nameLabel("Bartholomew Fitzwilliam-Montgomery"), "BARTHOLOMEW FITZWILLIAM", "twenty-three letters fit under a tile");
  const { tileWidth: w, tileHeight: h } = AGENT_SHEET_LIMITS, page = composeSheetPage([{ rgba: new Uint8Array(w * h * 4), label: nameLabel("Maren Kest") }]);
  let lit = 0;
  for (let y = 8 + h + 4; y < 8 + h + 18; y++) for (let x = 10; x < 8 + w; x++) if (page.pixels[(y * page.width + x) * 4]! > 200) lit++;
  assert.ok(lit > 100, `the letters are drawn: ${lit}`);
});

/*
 * A take's strip ends on a band (issue 3500): two regions of the frame about a second apart, so a
 * street sliding past a parked car's windows shows as crops that do not repeat.
 */
test("a band lays each side's crops across its half of one more row, numbered beneath, its letter before them", () => {
  const { tileWidth: w, tileHeight: h } = AGENT_SHEET_LIMITS, cw = bandCellWidth(8);
  assert.deepEqual([cw, bandCellWidth(7), bandCellWidth(2)], [84, 96, w], "eight a side fit a half; two are never wider than a tile");
  const tile = { rgba: new Uint8Array(w * h * 4).fill(10), label: tileLabel(1, 0) }, crop = (level: number) => new Uint8Array(cw * h * 4).fill(level);
  const side = (letter: string, from: number) => ({ letter, crops: Array.from({ length: 8 }, (_, i) => ({ rgba: crop(from + i), label: String(2 * i + 1) })) });
  const plain = composeSheetPage([tile]), page = composeSheetPage([tile], { cellWidth: cw, sides: [side("L", 100), side("R", 150)] });
  assert.deepEqual([page.width, page.height - plain.height], [plain.width, h + 22 + 8], "one row more, and no wider");
  const at = (x: number, y: number) => page.pixels[(y * page.width + x) * 4]!, top = 8 + (h + 22 + 8), half = (page.width - 16 - 24) / 2;
  // Each side's crops in order across its own half, after the column its letter is drawn in.
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => at(8 + 16 + i * (cw + 4) + 1, top + 10)), [100, 101, 102, 103, 104, 105, 106, 107]);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => at(8 + half + 24 + 16 + i * (cw + 4) + 1, top + 10)), [150, 151, 152, 153, 154, 155, 156, 157]);
  const lit = (x0: number, x1: number, y0: number, y1: number) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (at(x, y) > 200) n++; return n; };
  assert.ok(lit(8, 8 + 16, top, top + h) > 10 && lit(8 + half + 24, 8 + half + 24 + 16, top, top + h) > 10, "L and R are drawn before their halves");
  assert.ok(lit(8 + 16, 8 + 16 + cw, top + h + 4, top + h + 18) > 10, "each crop numbered beneath");
  // A crop that would run past its half is left off, not drawn over the other side.
  const full = (level: number) => ({ rgba: new Uint8Array(w * h * 4).fill(level), label: "1" });
  const wide = composeSheetPage([tile], { cellWidth: w, sides: [{ letter: "L", crops: [full(60), full(61), full(62)] }] });
  const second = 8 + 16 + (w + 4) + 1, third = 8 + 16 + 2 * (w + 4) + 1;
  assert.deepEqual([wide.pixels[((top + 10) * wide.width + second) * 4], wide.pixels[((top + 10) * wide.width + third) * 4]], [61, 24]);
});

test("a page of cuts lays the frame before and the frame after each cut side by side, two cuts to a row", () => {
  const { tileWidth: w, tileHeight: h } = AGENT_SHEET_LIMITS;
  const tile = (level: number) => new Uint8Array(w * h * 4).fill(level);
  const page = composeSeamPage(Array.from({ length: 3 }, (_, i) => ({ before: tile(90), after: tile(210), label: tileLabel(i + 2, 4 + i * 3) })));
  assert.equal(page.width, 8 * 2 + 2 * (2 * w + 2) + 24); assert.equal(page.height, 2 * (h + 22) + 3 * 8);
  const at = (x: number, y: number) => page.pixels[(y * page.width + x) * 4];
  // The first cut: its outgoing frame, the join, its incoming frame; then the gap to the second cut.
  assert.deepEqual([at(8, 8), at(8 + w - 1, 8), at(8 + w, 8), at(8 + w + 2, 8), at(8 + 2 * w + 1, 8), at(8 + 2 * w + 2, 8)], [90, 90, 24, 210, 210, 24]);
  assert.equal(at(8 + 2 * w + 2 + 24, 8), 90, "the second cut's outgoing frame");
  assert.equal(at(8, 8 + h + 22 + 8), 90, "the third cut starts the next row");
  let lit = 0;
  for (let y = 8 + h + 4; y < 8 + h + 18; y++) for (let x = 10; x < 120; x++) if (at(x, y)! > 220) lit++;
  assert.ok(lit > 40, "its number and time are drawn beneath");
});

test("the sheet schema numbers shots in order and lays every shot on one page", () => {
  const image = { id: "x", label: "Contact sheet", sourceHash: `sha256:${"a".repeat(64)}`, renditionHash: `sha256:${"b".repeat(64)}`, width: 1488, height: 1160, posterOnly: true };
  const shots = [{ number: 1, startSec: 0, endSec: 4, frameSec: 2, label: "Still", clipId: "cl_still" }, { number: 2, startSec: 4, endSec: 6, frameSec: 5, label: "Film", clipId: "cl_film" }];
  const sheet = { streamIndex: 0, startSec: 0, endSec: 6, shotsFrom: "timeline", productionId: "saltlight", shots, pages: [{ image, firstShot: 1, lastShot: 2 }] };
  assert.equal(AgentContactSheetSchema.safeParse(sheet).success, true);
  assert.equal(AgentContactSheetSchema.safeParse({ ...sheet, shots: [shots[1], shots[0]] }).success, false);
  assert.equal(AgentContactSheetSchema.safeParse({ ...sheet, pages: [{ image, firstShot: 1, lastShot: 1 }] }).success, false);
  assert.equal(AgentContactSheetSchema.safeParse({ ...sheet, shotsFrom: "picture" }).success, false);
  assert.equal(AgentContactSheetSchema.safeParse({ ...sheet, shots: [{ ...shots[0]!, frameSec: 4 }, shots[1]] }).success, false);
  // A page of cuts: one cut for each shot after the first, a frame from either side of it, its pages from shot 2.
  const cuts = { ...sheet, seams: [{ shot: 2, atSec: 4, beforeSec: 3.96, afterSec: 4.01 }], pages: [{ image, firstShot: 2, lastShot: 2 }] };
  assert.equal(AgentContactSheetSchema.safeParse(cuts).success, true);
  assert.equal(AgentContactSheetSchema.safeParse({ ...cuts, pages: sheet.pages }).success, false, "its pages do not start at shot 1");
  assert.equal(AgentContactSheetSchema.safeParse({ ...cuts, seams: [{ shot: 2, atSec: 4, beforeSec: 4, afterSec: 4.01 }] }).success, false, "the frame before is before the cut");
  assert.equal(AgentContactSheetSchema.safeParse({ ...cuts, seams: [{ shot: 2, atSec: 3, beforeSec: 2.9, afterSec: 3.01 }] }).success, false, "the cut is where the shot starts");
});
