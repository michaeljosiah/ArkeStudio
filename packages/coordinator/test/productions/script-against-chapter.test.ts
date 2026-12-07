import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scriptAgainstChapter } from "../../src/productions/script-against-chapter.js";

/*
 * A scene's script held to its chapter (issue 3509). A film's second chapter dropped six of the
 * book's lines from one exchange and the question that opened a drive, and never spoke the talk
 * its narration reported; each was found by a script outside the Studio or by eye.
 */

const CHAPTER = [
  "The kettle was already on when she came down.",
  "“Good morning,” he said.",
  "“Good morning.” She took the cup. “You’re up early — again.”",
  "“I could not sleep. The boat goes at six and the tide will not wait for anybody, least of all me.”",
  "“Then go.”",
  "They talked about the harbour until the light came. He told her about the new pier, and she asked whether the old one would stand another winter.",
  "“Good morning,” said the ferryman.",
].join("\n\n");

const block = (id: string, text: string, kind: "action" | "dialogue" = "dialogue") => ({ id, kind, text });

describe("a scene's script against its chapter", () => {
  it("finds a book line word for word, loosely: case, punctuation, curly quotes and dashes count for nothing", () => {
    const measure = scriptAgainstChapter(CHAPTER, [
      block("blk_one", "GOOD MORNING!"),
      block("blk_two", "Good morning. You're up early... again?"),
      block("blk_three", "I could not sleep. The boat goes at six, and the tide will not wait for anybody - least of all me."),
      block("blk_four", "She pushes him to the door: \"Then go.\"", "action"),
      block("blk_five", "Good morning."),
    ]);
    assert.deepEqual(measure.lines.map((line) => [line.number, line.paragraph, line.text, line.status, line.blockId]), [
      [1, 2, "Good morning,", "found", "blk_one"],
      [2, 3, "Good morning.", "found", "blk_two"],
      [3, 3, "You’re up early — again.", "found", "blk_two"],
      [4, 4, "I could not sleep. The boat goes at six and the tide will not wait for anybody, least of all me.", "found", "blk_three"],
      // An action block holds a line as well as a dialogue block does.
      [5, 5, "Then go.", "found", "blk_four"],
      // Said three times in the chapter, each placed where the chapter's order puts it.
      [6, 7, "Good morning,", "found", "blk_five"],
    ]);
  });

  it("calls a long line changed when most of its four-word runs are there, and a short one missing", () => {
    const measure = scriptAgainstChapter(CHAPTER, [
      block("blk_greeting", "Morning."),
      block("blk_sleep", "I could not sleep. The boat goes at six and the tide will not wait for any man."),
      block("blk_go", "Then you go."),
    ]);
    const sleep = measure.lines.find((line) => line.number === 4)!;
    assert.equal(sleep.status, "changed");
    assert.equal(sleep.blockId, "blk_sleep");
    // Its end changed: thirteen of its eighteen runs are still there.
    assert.equal(sleep.share, .72);
    // A short line has too few runs to say it is mostly there.
    assert.equal(measure.lines.find((line) => line.number === 5)!.status, "missing");
    const loose = scriptAgainstChapter(CHAPTER, [block("blk_sleep", "I could not sleep. The ferry leaves at dawn and nothing will wait for me.")]);
    assert.equal(loose.lines.find((line) => line.number === 4)!.status, "missing", "under 70% of its runs is missing, not changed");
  });

  it("says where a missing line goes back: between the blocks of the book lines found either side of it", () => {
    const measure = scriptAgainstChapter(CHAPTER, [
      block("blk_first", "Good morning, he says."),
      block("blk_late", "Then go."),
    ]);
    const missing = measure.lines.filter((line) => line.status === "missing");
    // The script's one greeting is the first line's: the chapter's other two are missing, not found again.
    assert.deepEqual(missing.map((line) => [line.number, line.after, line.before]), [
      [2, "blk_first", "blk_late"], [3, "blk_first", "blk_late"], [4, "blk_first", "blk_late"],
      // The ferryman's greeting comes after the last line found: it goes back at the script's end.
      [6, "blk_late", null],
    ]);
    // A line the script moved is found where it went.
    const moved = scriptAgainstChapter(CHAPTER, [block("blk_go", "Then go."), block("blk_sleep", "I could not sleep. The boat goes at six and the tide will not wait for anybody, least of all me.")]);
    assert.deepEqual(moved.lines.filter((line) => line.status === "found").map((line) => [line.number, line.blockId]), [[4, "blk_sleep"], [5, "blk_go"]]);
    // A script with nothing in it has every line missing, with nowhere either side.
    assert.deepEqual(scriptAgainstChapter(CHAPTER, []).lines.map((line) => [line.status, line.after, line.before]).at(0), ["missing", null, null]);
  });

  it("gives a line the script holds whole its words, though a shorter line said first is inside it (codex on PR 3510)", () => {
    // Placed in the chapter's order, the shorter line took the longer one's words and the longer read as missing.
    const measure = scriptAgainstChapter("“I am going home now,” he said.\n\n“I am going home now and you cannot stop me.”", [
      block("blk_door", "He stops at the door.", "action"),
      block("blk_home", "I am going home now and you cannot stop me."),
    ]);
    assert.deepEqual(measure.lines.map((line) => [line.number, line.status, line.blockId, line.after ?? null, line.before ?? null]), [
      [1, "missing", null, null, "blk_home"],
      [2, "found", "blk_home", null, null],
    ]);
    // A line found word for word keeps its words from a changed line that would hold them too.
    const kept = scriptAgainstChapter("“I am going home now and nobody in this house can stop me.”\n\n“Nobody in this house can stop me.”", [
      block("blk_home", "I am going home now and nobody can stop me."),
      block("blk_house", "Nobody in this house can stop me."),
    ]);
    assert.deepEqual(kept.lines.map((line) => [line.status, line.blockId]), [["missing", null], ["found", "blk_house"]]);
  });

  it("puts a missing line after the last block of a line that runs over two (codex on PR 3510)", () => {
    const measure = scriptAgainstChapter("“I will come back tomorrow.”\n\n“Wait for me.”\n\n“Goodbye, then.”", [
      block("blk_a", "I will come"),
      block("blk_b", "back tomorrow."),
      block("blk_c", "Goodbye, then."),
    ]);
    assert.deepEqual(measure.lines.map((line) => [line.status, line.blockId, line.after ?? null, line.before ?? null]), [
      // Found where it begins.
      ["found", "blk_a", null, null],
      // And what came after it goes back after where it ends.
      ["missing", null, "blk_b", "blk_c"],
      ["found", "blk_c", null, null],
    ]);
  });

  it("lists the narration that reports talk, and not talk the book says was not said", () => {
    const measure = scriptAgainstChapter([
      CHAPTER,
      "He told her. Two coats, the blue and the grey.",
      "He did not tell her about the letter. He wanted to tell her about the market, and instead he poured the tea.",
      "She was waiting where she had said she would be.",
      "“You talked about the pier all night,” she said.",
      "She said she knew three people who would have sold it.",
      "A radio on the sill was talking about the weather.",
      // A verb of talk said not to happen, then one that did (codex on PR 3510).
      "He did not tell her about the fire, but told her about the storm.",
    ].join("\n\n"), []);
    assert.deepEqual(measure.reported, [
      { paragraph: 6, sentence: "They talked about the harbour until the light came." },
      { paragraph: 6, sentence: "He told her about the new pier, and she asked whether the old one would stand another winter." },
      { paragraph: 8, sentence: "He told her." },
      { paragraph: 12, sentence: "She said she knew three people who would have sold it." },
      // Talk is talk, a radio's too: what the scene speaks is the adapter's to decide.
      { paragraph: 13, sentence: "A radio on the sill was talking about the weather." },
      { paragraph: 14, sentence: "He did not tell her about the fire, but told her about the storm." },
    ]);
  });

  it("gives a line the paragraph around it, cut to a window when the paragraph is long", () => {
    const long = `${"The rain kept on. ".repeat(30)}“Leave the door,” she said. ${"The wind came in. ".repeat(30)}`;
    const [line] = scriptAgainstChapter(long, []).lines;
    assert.equal(line!.text, "Leave the door,");
    assert.ok(line!.context.length <= 242, String(line!.context.length));
    assert.match(line!.context, /^….*“Leave the door,” she said\..*…$/);
    assert.equal(scriptAgainstChapter("“Short,” he said.", []).lines[0]!.context, "“Short,” he said.");
  });
});
