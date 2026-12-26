import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareReturnWords, currentTakeChecks, takeCheckSource, takeChecksCount, takeChecksOwed, takeChecksUnchecked, takeIsCheckable, TakeChecksRecordSchema, type Take, type TakeChecksRecord } from "../src/index.js";

/** A take's checks (design turn 287): measured once, read only while they are of the take's media. */
const record: TakeChecksRecord = {
  schemaVersion: 1, kind: "after-take", ts: "2026-11-25T12:00:00.000Z", takeId: "tk_01M8CHECK00000000000000001", shotId: "sh_12",
  sourceHash: "sha256:0123456789abcdef",
  items: [{ id: "words", result: "pass", says: "as written" }, { id: "cuts-inside", result: "fix", says: "at 3.0 s", endAtSec: 2.9 },
    { id: "camera", result: "fix", says: "still · asked handheld" }, { id: "outside", result: "pass", says: "holds" }],
  skipped: [{ id: "lip-sync", reason: "no-voice-sent" }, { id: "stillness", reason: "no-person" }],
};
/** The record's items as a build from before the view outside (issue 3502) measured them. */
const beforeOutside = record.items.filter(item => item.id !== "outside");

describe("a take's checks", () => {
  it("keeps timed words relative to their checked interval and refuses reversed or out-of-range evidence (#3827)", () => {
    const word = { text: "Wait", probability: .9, startSec: .25, endSec: .5 };
    const valid = (words: typeof word[]) => TakeChecksRecordSchema.safeParse({
      ...record, returnSpeech: { startSec: 4, endSec: 5, words },
    }).success;
    assert.ok(valid([]));
    assert.ok(valid([word]));
    assert.ok(!valid([{ ...word, endSec: .1 }]));
    assert.ok(!valid([{ ...word, endSec: 1.2 }]));
    assert.ok(!valid([word, { ...word, startSec: .1 }]));
  });

  it("tracks each reading separately and flags extra direction, repeated speech and missing lines (#3827)", () => {
    const cues = [
      { performanceId: "first", speaker: "Ade", text: "Ife, wait.", startFrame: 12, endFrame: 36, wholeReading: true },
      { performanceId: "second", speaker: "Ife", text: "Don't go!", startFrame: 60, endFrame: 84, wholeReading: true },
    ];
    const heard = ["Ife", "wait", "Don’t", "go"].map((text, i) => ({ text, frame: i * 24, endFrame: i * 24 + 6, probability: .9 }));
    const exact = compareReturnWords(cues, heard);
    assert.deepEqual(exact.differences, []);
    assert.deepEqual(exact.cues.map(item => [item.firstWordFrame, item.lastWordEnd]), [[0, 30], [48, 78]]);
    const again = compareReturnWords(cues, [...heard, { ...heard[3]!, frame: 80, endFrame: 82 },
      { text: "whispers", frame: 84, endFrame: 90, probability: .9 }]);
    assert.deepEqual(again.differences.map(item => [item.text, item.frame]), [["go", 80], ["whispers", 84]]);
    assert.equal(again.cues[0]!.firstWordFrame, undefined);
    assert.deepEqual(compareReturnWords(cues, []).differences.map(item => item.frame), [12, 12, 60, 60]);
    assert.deepEqual(compareReturnWords([], heard).differences.map(item => item.kind), Array(4).fill("extra"));
  });

  it("holds an item measured or skipped, once", () => {
    assert.ok(TakeChecksRecordSchema.safeParse(record).success);
    assert.equal(TakeChecksRecordSchema.safeParse({ ...record, skipped: [{ id: "words", reason: "no-line" }] }).success, false);
  });

  const clip = { id: record.takeId, kind: "clip", media: "clip.mp4", mediaHash: record.sourceHash, coversShots: ["sh_12"] } as unknown as Take;
  const pass = { id: "tk_01M8PASS000000000000000001", kind: "clip", media: "pass.mp4", mediaHash: "sha256:aaaaaaaaaaaaaaaa", coversShots: ["sh_12", "sh_13"] } as unknown as Take;
  const segment = { id: "tk_01M8SEGMENT00000000000001", kind: "clip", coversShots: ["sh_13"], segment: { passTakeId: pass.id, inSec: 4, outSec: 7.5 } } as unknown as Take;

  it("is the take's only while it is of the media the take has", () => {
    assert.equal(currentTakeChecks({ takes: [clip], takeChecks: { [record.takeId]: record } }, clip), record);
    assert.equal(currentTakeChecks({ takes: [clip], takeChecks: { [record.takeId]: record } }, { ...clip, mediaHash: "sha256:fedcba9876543210" }), null);
    assert.equal(currentTakeChecks({ takes: [clip] }, clip), null);
  });

  it("counts what passed, and the hard items to fix: a cut inside is, the camera and the outside are advice", () => {
    assert.deepEqual(takeChecksCount(record), { passed: 2, of: 4, hardToFix: 1, unchecked: 0 });
    const rolled: TakeChecksRecord = { ...record, items: record.items.map(item => (item.id === "outside" ? { id: "outside", result: "fix", says: "slides 23 px/s left from 1.0 s · right" } : item)) };
    assert.deepEqual(takeChecksCount(TakeChecksRecordSchema.parse(rolled)), { passed: 1, of: 4, hardToFix: 1, unchecked: 0 });
  });

  it("counts an item the host could not measure as owed and not passed, never as nothing (2026-11-26)", () => {
    // A take whose words could not be read used to show "2 of 2" in green: the list left the words out.
    const unread: TakeChecksRecord = { ...record, items: [{ id: "cuts-inside", result: "pass", says: "none" }, { id: "camera", result: "pass", says: "handheld · 7 px" },
      { id: "outside", result: "pass", says: "holds" }],
      skipped: [{ id: "unwritten-voice", reason: "unavailable" }, { id: "words", reason: "unavailable" }, { id: "lip-sync", reason: "no-voice-sent" }, { id: "light", reason: "no-neighbour" },
        { id: "stillness", reason: "no-person" }] };
    assert.deepEqual(takeChecksCount(unread), { passed: 3, of: 5, hardToFix: 0, unchecked: 2 });
    assert.deepEqual(takeChecksUnchecked(unread), ["words", "unwritten-voice"], "in the list's order; what the take has nothing for is not owed");
    assert.deepEqual(takeChecksUnchecked(record), []);
  });

  it("reads a record from before stillness, which owes it and the outside: not checked until they are measured (issue 3452, review of PR 3495, issue 3502)", () => {
    // A line of take-checks.jsonl as 0.5.174 wrote it, every item of its day measured or skipped.
    const before = JSON.parse(JSON.stringify({ ...record, items: [...beforeOutside, { id: "unwritten-voice", result: "pass", says: "none" }, { id: "light", result: "pass", says: "as shot 11" }],
      skipped: [{ id: "lip-sync", reason: "no-voice-sent" }] }));
    const parsed = TakeChecksRecordSchema.parse(before);
    assert.deepEqual(parsed, before, "it parses as it was written");
    assert.equal(currentTakeChecks({ takes: [clip], takeChecks: { [record.takeId]: parsed } }, clip), parsed, "and is still the take's");
    // Read as it was, every check it had passed but one and it said nothing of stillness or the outside: it owes them.
    assert.deepEqual(takeChecksOwed(parsed), ["stillness", "outside"]);
    assert.deepEqual(takeChecksUnchecked(parsed), ["stillness", "outside"]);
    assert.deepEqual(takeChecksCount(parsed), { passed: 3, of: 7, hardToFix: 1, unchecked: 2 });
    // A record from the build with stillness and not the outside owes the outside alone.
    const stilled = TakeChecksRecordSchema.parse({ ...parsed, items: [...parsed.items, { id: "stillness", result: "fix", says: "held 5.0 s from 1.5 s · right" }] });
    assert.deepEqual(takeChecksOwed(stilled), ["outside"]);
    // Measured, or skipped where the shot names nobody, it owes nothing.
    const now: TakeChecksRecord = { ...stilled, items: [...stilled.items, { id: "outside", result: "fix", says: "slides 23 px/s left from 1.0 s · right" }] };
    assert.deepEqual([takeChecksOwed(now), takeChecksCount(TakeChecksRecordSchema.parse(now))], [[], { passed: 3, of: 7, hardToFix: 1, unchecked: 0 }], "stillness and the outside are advice, not hard items");
    const nobody = TakeChecksRecordSchema.parse({ ...parsed, items: [...parsed.items, { id: "outside", result: "pass", says: "holds" }], skipped: [...parsed.skipped, { id: "stillness", reason: "no-person" }] });
    assert.deepEqual([takeChecksOwed(nobody), takeChecksCount(nobody).of], [[], 6]);
    // An item a record never had to say (one of the first) is not owed: those it always measured or skipped.
    assert.deepEqual(takeChecksOwed({ items: [{ id: "outside", result: "pass", says: "holds" }], skipped: [{ id: "stillness", reason: "no-person" }] }), []);
  });

  it("measures a clip of one shot, its own or its range of a pass, and nothing else", () => {
    assert.equal(takeIsCheckable([clip], clip), true);
    assert.equal(takeIsCheckable([clip], { ...clip, kind: "frame" }), false);
    assert.equal(takeIsCheckable([pass], pass), false, "a pass covers several shots");
    assert.equal(takeIsCheckable([clip], { ...clip, mediaHash: undefined }), false);
    // Gold on Gold's chosen takes were all segments of passes (0.5.135).
    assert.deepEqual(takeCheckSource([pass, segment], segment), { mediaTakeId: pass.id, media: "pass.mp4", hash: "sha256:aaaaaaaaaaaaaaaa", startSec: 4, endSec: 7.5 });
    assert.equal(takeIsCheckable([segment], segment), false, "a segment whose pass is not there is not measured");
    const checks = { ...record, takeId: segment.id, sourceHash: "sha256:aaaaaaaaaaaaaaaa" };
    assert.equal(currentTakeChecks({ takes: [pass, segment], takeChecks: { [segment.id]: checks } }, segment), checks, "fenced on the pass's clip");
  });
});
