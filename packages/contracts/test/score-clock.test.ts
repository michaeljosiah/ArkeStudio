import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lineSec, scoreClock, spokenSec, type ScoreLine } from "../src/index.js";

/*
 * A beat on its clock (design turn 292b, 292g): the cut, the lines, where each looks and the sound
 * in seconds, the thumb beat of the creek as turn 291's notes time it.
 */

const line = (key: string, over: Partial<ScoreLine> = {}): ScoreLine => ({ key, kind: "dialogue", text: "Wait.", added: false, blockId: key, ...over });

describe("a beat on its clock", () => {
  it("lays each shot's span end to end, and its lines inside it in order, each after its pause", () => {
    const clock = scoreClock({
      shots: [{ id: "sh_c", durationSec: 2 }, { id: "sh_e", durationSec: 6 }],
      lines: [
        line("blk_reach", { kind: "action", text: "He reaches for his water.", shotId: "sh_c", staves: { sec: 0.8 } }),
        line("blk_wait", { shotId: "sh_c", speaker: "ife" }),
        line("blk_thumb", { kind: "action", text: "Her thumb across his lip.", shotId: "sh_e", staves: { sec: 1.8 } }),
        line("blk_lips", { text: "You have something on your lips.", shotId: "sh_e", speaker: "ife", staves: { pauseSec: 0.6 } }),
      ],
      setUpOf: new Map([["sh_c", "C"], ["sh_e", "E"]]),
    });
    assert.equal(clock.lengthSec, 8);
    assert.deepEqual(clock.cut, [{ shotId: "sh_c", start: 0, end: 2, letter: "C" }, { shotId: "sh_e", start: 2, end: 8, letter: "E" }]);
    assert.deepEqual(clock.lines.map((span) => [span.key, span.start, span.end]), [
      ["blk_reach", 0, 0.8], ["blk_wait", 0.8, 1.5], ["blk_thumb", 2, 3.8], ["blk_lips", 4.4, 7],
    ]);
  });

  it("presses a shot's lines to fit it, so none plays on the next shot's picture", () => {
    const clock = scoreClock({ shots: [{ id: "sh_1", durationSec: 2 }], lines: [
      line("a", { text: "one two three four five six seven eight nine ten", shotId: "sh_1" }),
      line("b", { text: "one two three four five six seven eight nine ten", shotId: "sh_1" }),
    ] });
    assert.ok(clock.lines.at(-1)!.end <= 2);
  });

  it("puts a line no shot plays after the clock's last span, at its own length", () => {
    const clock = scoreClock({ shots: [{ id: "sh_1", durationSec: 2 }], lines: [line("a", { shotId: "sh_1" }), line("b", { text: "More water?" })] });
    assert.deepEqual(clock.lines.map((span) => [span.key, span.start]), [["a", 0], ["b", 2]]);
    assert.equal(clock.lengthSec, round(2 + spokenSec("More water?")));
  });

  it("holds each look until the same person looks elsewhere, across lines, and marks a glance as given once", () => {
    const clock = scoreClock({ shots: [{ id: "sh_1", durationSec: 6 }], lines: [
      line("a", { kind: "action", text: "Her thumb across his lip.", shotId: "sh_1", staves: { sec: 2, looks: [
        { who: "ife", at: "his mouth" }, { who: "ife", at: "his eyes", atSec: 1.2, glance: true }, { who: "ade", at: "her hand" },
      ] } }),
      line("b", { text: "You have something on your lips.", shotId: "sh_1", staves: { looks: [{ who: "ife", at: "her thumb" }] } }),
    ] });
    const ife = clock.looks.filter((look) => look.who === "ife");
    assert.deepEqual(ife.map((look) => [look.at, look.start, look.end, look.glance]), [
      ["his mouth", 0, 1.2, false], ["his eyes", 1.2, 1.8, true], ["her thumb", 2, 6, false],
    ]);
    assert.deepEqual(clock.looks.filter((look) => look.who === "ade").map((look) => [look.at, look.start, look.end]), [["her hand", 0, 6]], "a look with no other after it holds to the end");
  });

  it("starts an overlap under the line before it, never before its shot (codex on PR 3518)", () => {
    const clock = scoreClock({ shots: [{ id: "sh_1", durationSec: 6 }, { id: "sh_2", durationSec: 4 }], lines: [
      line("a", { shotId: "sh_1" }),
      line("b", { shotId: "sh_1", staves: { cue: "overlap" } }),
      line("c", { shotId: "sh_2", staves: { cue: "overlap" } }),
    ] });
    assert.deepEqual(clock.lines.map((span) => [span.key, span.start]), [["a", 0], ["b", 0.4], ["c", 6]]);
  });

  it("ends a look at the same person's next one in time, whatever order the line lists them in (codex on PR 3518)", () => {
    const clock = scoreClock({ shots: [{ id: "sh_1", durationSec: 6 }], lines: [
      line("a", { kind: "action", text: "She looks up.", shotId: "sh_1", staves: { sec: 4, looks: [{ who: "ife", at: "the door", atSec: 2 }, { who: "ife", at: "her cup" }] } }),
    ] });
    assert.deepEqual(clock.looks.map((look) => [look.at, look.start, look.end]), [["her cup", 0, 2], ["the door", 2, 6]]);
  });

  it("places a sound at the line it is cued on", () => {
    const clock = scoreClock({
      shots: [{ id: "sh_1", durationSec: 4 }],
      lines: [line("blk_wait", { shotId: "sh_1" }), line("blk_crack", { kind: "action", text: "The bottle cracks.", shotId: "sh_1", staves: { sec: 1 } })],
      sound: { bed: "the engine ticking", cues: [{ blockId: "blk_crack", text: "crack" }, { blockId: "blk_gone", text: "never" }] },
    });
    assert.deepEqual(clock.cues, [{ text: "crack", at: 0.7 }]);
  });

  it("times a line from its words, and an action at least a second", () => {
    assert.equal(spokenSec("Wait."), 0.7);
    assert.equal(spokenSec("You have something on your lips."), 2.6);
    assert.equal(lineSec({ kind: "action", text: "Nods.", staves: undefined }), 1);
    assert.equal(lineSec({ kind: "dialogue", text: "No.", staves: { sec: 0.4 } }), 0.4);
  });
});

function round(n: number) { return Math.round(n * 100) / 100; }
