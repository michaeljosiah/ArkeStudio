import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { directionMarkdown, directionPatch, readDirection, type ScoreLine } from "../src/index.js";

/*
 * A shot's Direction as a document (design turn 292g, epic 3511 slice 4): set-up E of the creek,
 * the thumb, the line and the crack, written as the story editor shows them and read back onto the
 * same lines of the Score.
 */

const LINES: ScoreLine[] = [
  { key: "blk_thumb", blockId: "blk_thumb", kind: "action", text: "Her thumb touches the corner of his mouth and moves slowly across his lower lip.", added: false,
    staves: { body: "Ade completely still; lips part a fraction; breath held", eyes: "Ade down to her hand; up to her face at 1.8 s" } },
  { key: "blk_lips", blockId: "blk_lips", kind: "dialogue", speaker: "ife", text: "You have something on your lips.", added: false,
    staves: { playing: "To make it ordinary", eyes: "Ade on her thumb", pauseSec: 0.6 } },
  { key: "blk_crack", blockId: "blk_crack", kind: "action", text: "His hand tightens on the bottle until the plastic cracks.", added: false },
];
const SPANS = [{ key: "blk_thumb", start: 0, end: 1.8 }, { key: "blk_lips", start: 2.4, end: 3.6 }, { key: "blk_crack", start: 5.2, end: 5.8 }];
const names: Record<string, string> = { ife: "Ife", ade: "Ade" };
const doc = () => directionMarkdown({ lines: LINES, spans: SPANS, nameOf: (id) => names[id] ?? id, onScreen: (id) => id === "ade" });

describe("a shot's Direction document", () => {
  it("writes each line as a heading, its words and a bullet a stave", () => {
    assert.equal(doc(), [
      "### Action · 0–1.8 s",
      "*Her thumb touches the corner of his mouth and moves slowly across his lower lip.*",
      "",
      "- **Body** Ade completely still; lips part a fraction; breath held",
      "- **Eyes** Ade down to her hand; up to her face at 1.8 s",
      "",
      "### IFE · off screen · Rehearsal · 2.4 s",
      "**You have something on your lips.**",
      "",
      "- **Playing** To make it ordinary",
      "- **Eyes** Ade on her thumb",
      "- **Pause** 0.6 s",
      "",
      "### Action · 5.2 s",
      "*His hand tightens on the bottle until the plastic cracks.*",
    ].join("\n"));
  });

  it("shows the whole off-screen reading across the cut without editing the script (#3820)", () => {
    const spans = SPANS.map(span => span.key === "blk_lips" ? { ...span, cutFrames: { start: 66, end: 114 } } : span);
    const saved = directionMarkdown({ lines: LINES, spans, nameOf: id => names[id] ?? id, onScreen: () => false });
    assert.match(saved, /### IFE · off screen · Cut frames 66–113/);
    assert.deepEqual(readDirection(saved, LINES.length), readDirection(doc(), LINES.length));
  });

  it("reads back to no change when nothing was typed", () => {
    const read = readDirection(doc(), LINES.length)!;
    assert.equal(directionPatch({ read, lines: LINES, locks: [], beat: undefined }), null);
  });

  it("sets a stave typed, clears one whose bullet went, and takes the editor's own list marks and escapes", () => {
    const typed = doc()
      .replace("- **Eyes** Ade down to her hand; up to her face at 1.8 s", "* **Eyes** Ade down to her hand; up to her face at 1.2 s, as she glances on the stroke")
      .replace("- **Playing** To make it ordinary\n", "")
      .replace("*His hand tightens on the bottle until the plastic cracks.*", "*His hand tightens on the bottle until the plastic cracks.*\n\n- **Body** The only thing in him that moves\n- **Listener**: Ife looks out at the creek\n- a note of my own");
    const patch = directionPatch({ read: readDirection(typed, LINES.length)!, lines: LINES, locks: [], beat: undefined });
    assert.deepEqual(patch, { lines: {
      blk_thumb: { eyes: "Ade down to her hand; up to her face at 1.2 s, as she glances on the stroke" },
      blk_lips: { playing: null },
      blk_crack: { body: "The only thing in him that moves", listener: "Ife looks out at the creek" },
    } });
  });

  it("adds a lock to the scene's and a not to the beat's, written as the beat writes (a beat read from the boards recorded with the rest)", () => {
    const typed = `${doc()}\n\n- **Lock** Nothing passes the windows\n- **Not** A grin`;
    const asked: unknown[] = [];
    const patch = directionPatch({ read: readDirection(typed, LINES.length)!, lines: LINES, locks: [{ kind: "still", text: "Parked, engine off" }],
      beat: { nots: ["Slow motion"], write: (change) => { asked.push(change); return { beats: { bt_wait: { from: "blk_reach", ...change }, bt_lips: { from: "blk_lips" } } }; } } });
    assert.deepEqual(asked, [{ nots: ["Slow motion", "A grin"] }]);
    assert.deepEqual(patch, {
      locks: [{ kind: "still", text: "Parked, engine off" }, { kind: "other", text: "Nothing passes the windows" }],
      beats: { bt_wait: { from: "blk_reach", nots: ["Slow motion", "A grin"] }, bt_lips: { from: "blk_lips" } },
    });
  });

  it("reads nothing back where the lines no longer match the shot's, so no stave lands on the wrong line", () => {
    assert.equal(readDirection(doc().replace("### IFE · off screen · Rehearsal · 2.4 s\n", ""), LINES.length), null);
    assert.equal(readDirection(`${doc()}\n\n### A line of my own`, LINES.length), null);
  });

  it("reads each line by its words, so two lines swapped by hand are refused rather than given each other's staves (codex on PR 3520)", () => {
    const words = LINES.map((line) => line.text);
    assert.ok(readDirection(doc(), words), "the document as written reads back");
    const [thumb, lips, crack] = doc().split("\n\n### ");
    assert.equal(readDirection([thumb, crack, lips].join("\n\n### "), words), null);
  });

  it("leaves a note alone whose first word only begins like a stave (codex on PR 3520)", () => {
    const typed = doc().replace("*His hand tightens on the bottle until the plastic cracks.*", "*His hand tightens on the bottle until the plastic cracks.*\n\n- Bodyguard at the door\n- Nothing passes the windows\n- Locksmith's van outside\n- Body: still");
    const read = readDirection(typed, LINES.length)!;
    assert.deepEqual(read.staves[2], { body: "still" }, "a label in bold or followed by a mark is a stave");
    assert.deepEqual([read.locks, read.nots], [[], []]);
  });
});
