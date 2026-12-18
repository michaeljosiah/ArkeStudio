import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dubCheckCount, DubCheckSchema, judgeEffect, onsetsOf, voiceMatches, wordsMatch, type DubCheck } from "../src/index.js";

/** The checks after a dub (design turn 294, rule 9): the judging, on numbers rather than on sound. */

describe("the checks after a dub", () => {
  it("finds each sharp sound in an onset curve once, with its strength, against the curve's own level", () => {
    const curve = Array.from({ length: 300 }, () => 0.1);
    curve[50] = 4; curve[51] = 3.5; curve[52] = 4.2;  // one sound, its peak at 0.52 s
    curve[200] = 2;                                    // another at 2.00 s
    curve[120] = 0.12;                                 // the room's ripple, not a sound
    assert.deepEqual(onsetsOf(curve, 0.01).map(onset => [Number(onset.sec.toFixed(2)), onset.strength]), [[0.52, 4.2], [2, 2]]);
    assert.deepEqual(onsetsOf([0, 0], 0.01), [], "too short to read");
  });

  it("puts an effect on its cue within three frames, says by how much it is off, and says when nothing sounded near it", () => {
    const onsets = [{ sec: 4.42, strength: 3 }, { sec: 4.5, strength: 9 }, { sec: 9.1, strength: 5 }];
    // The strongest sound within reach is the effect's: the crack at 4.5 s, not the footstep at 4.42 s.
    assert.deepEqual(judgeEffect(4.4, onsets, 24), { heard: true, offsetFrames: 2, sound: onsets[1] });
    assert.deepEqual(judgeEffect(8.6, onsets, 24), { heard: true, offsetFrames: 12, sound: onsets[2] }, "half a second late");
    assert.deepEqual(judgeEffect(6.5, onsets, 24), { heard: false, offsetFrames: null, sound: null });
  });

  it("hears a line's words as a bag, forgiving a word the transcriber drops, and not a line said as something else", () => {
    assert.equal(wordsMatch("Nobody has called me that since.", "nobody has called me that since"), true);
    assert.equal(wordsMatch("You have something on your lips.", "You have something on lips"), true, "one word in six dropped");
    assert.equal(wordsMatch("Adéyẹmí Olúwaṣeun Akínọlá", "adeyemi oluwaseun akinola"), true, "tone marks are not words");
    assert.equal(wordsMatch("Wait.", "More water?"), false);
    assert.equal(wordsMatch("You have something on your lips.", "you have"), false);
    // Every script's words count, and none is passed for being unreadable (codex on PR 3775).
    assert.equal(wordsMatch("Ты где?", "ты где"), true);
    assert.equal(wordsMatch("Ты где?", ""), false, "a Cyrillic line not said is not heard");
    assert.equal(wordsMatch("أين أنت؟", "أين أنت"), true);
    assert.equal(wordsMatch("你在哪里？", "你在哪里"), true, "Chinese is read a character at a time");
    assert.equal(wordsMatch("你在哪里？", "我很好"), false);
    assert.equal(wordsMatch("…", "anything"), null, "a line with no words cannot be checked, so is not passed");
  });

  it("tells a speaker's voice by register, a man's from a woman's, as the film's dubs measured them", () => {
    assert.equal(voiceMatches(92, 90), true, "Ade at 84–98 Hz");
    assert.equal(voiceMatches(180, 90), false, "Ife's voice on Ade's line");
    assert.equal(voiceMatches(170, 182), true);
  });

  it("counts the cues heard as asked: a line in its voice with its words, an effect on its frame, the room", () => {
    const check: DubCheck = DubCheckSchema.parse({
      lines: [
        { key: "l1", heard: true, words: "right", voice: "right" },
        { key: "l2", heard: true, words: "unchecked", voice: "unchecked" },
        { key: "l3", heard: true, words: "wrong", voice: "right", said: "more water" },
        { key: "l4", heard: false, words: "unchecked", voice: "unchecked" },
      ],
      effects: [{ spotId: "sp_a", heard: true, offsetFrames: -3 }, { spotId: "sp_b", heard: true, offsetFrames: 12 }, { spotId: "sp_c", heard: false, offsetFrames: null }],
      room: [{ spotId: "sp_room", heard: true }],
      unasked: [{ lane: "voices", atSec: 12.4 }],
      wordsChecked: true,
    });
    assert.deepEqual(dubCheckCount(check), { heard: 4, cues: 8 });
  });
});
