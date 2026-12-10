import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Editor } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { Decoration, DecorationSet } from "@tiptap/pm/view";
import { markdownExtensions } from "../src/components/editor/extensions.js";
import { caretBlockKey, caretBlockPlugin, currentMatch, findKey, findMatches, findPlugin } from "../src/components/editor/writing-aids.js";
import { marginsKey, marginsPlugin } from "../src/components/editor/margins.js";
import { tellMarksKey, tellMarksPlugin, type TellMarks } from "../src/components/editor/tell-marks.js";
import { commitMarkdown } from "../src/components/editor/commit.js";
import { documentMarkdown, serializeMarkdown } from "../src/components/editor/round-trip.js";

/** The writing room's aids over a plain state, as the linked names' tests do (Tiptap builds plugins only on a page). */
function open(source: string) {
  const editor = new Editor({ element: null, extensions: markdownExtensions(), content: source, contentType: "markdown" });
  const doc = editor.state.doc;
  editor.destroy();
  return EditorState.create({ doc, plugins: [caretBlockPlugin(), findPlugin(), marginsPlugin(), tellMarksPlugin()] });
}

describe("AI tell decorations (turn 232)", () => {
  it("lights the reviewed occurrence across bold; putting the marks away preserves the original Markdown bytes", () => {
    const body = "The bell rang.\r\n\r\nThe __bell__ rang.\r\n";
    const from = body.lastIndexOf("bell"), to = body.lastIndexOf(".");
    const passage = { id: "p1", number: 1, start: from, end: to, kept: false, tells: [{ start: from, end: to, kind: "pivot" as const }] };
    const marks: TellMarks = { body, passages: [passage], bars: [0], passage: "p1", kind: "pivot" };
    const editor = new Editor({ element: null, extensions: markdownExtensions(), content: body, contentType: "markdown" });
    try {
      editor.view.updateState(EditorState.create({ doc: editor.state.doc, plugins: [tellMarksPlugin()] }));
      const baselines = { originalSource: { current: body }, lastCommitted: { current: body }, baseCanonical: { current: documentMarkdown(editor) } };
      const paint = (data: TellMarks | null) => {
        editor.view.updateState(editor.state.apply(editor.state.tr.setMeta(tellMarksKey, data)));
        assert.deepEqual(commitMarkdown(editor, baselines, serializeMarkdown), { markdown: body, changed: false });
        return tellMarksKey.getState(editor.state)!.find();
      };
      const lit = paint(marks).find(d => (d as unknown as { type: { attrs?: { class?: string } } }).type.attrs?.class?.includes("fy-tell-mark--lit"));
      assert.ok(lit && lit.from > editor.state.doc.firstChild!.nodeSize);
      assert.equal(editor.state.doc.textBetween(lit.from, lit.to), "bell rang");
      const kept = paint({ ...marks, passages: [{ ...passage, kept: true }] });
      assert.equal(kept.filter(d => d.from !== d.to).length, 1, "only the kept gutter remains");
      assert.equal(paint(null).length, 0);
    } finally { editor.destroy(); }
  });

  it("never transfers a link destination to equal visible words, and immediately lifts the marks on edit", () => {
    const body = "[map](bell) and bell.";
    const from = body.indexOf("bell"), to = from + 4;
    let state = open(body);
    const marks: TellMarks = { body, bars: [], passage: "p1", kind: null, passages: [{ id: "p1", number: 1, start: from, end: to, kept: false, tells: [{ start: from, end: to, kind: "metaphor" }] }] };
    const paint = (data: TellMarks) => { state = state.apply(state.tr.setMeta(tellMarksKey, data)); return tellMarksKey.getState(state)!.find(); };
    assert.equal(paint(marks).length, 0);
    const at = body.indexOf("and");
    assert.ok(paint({ ...marks, passages: [{ ...marks.passages[0]!, start: at, end: at + 3, tells: [{ start: at, end: at + 3, kind: "pivot" }] }] }).length > 0);
    state = state.apply(state.tr.insertText("New ", 1));
    assert.equal(tellMarksKey.getState(state)!.find().length, 0);
  });
});

const classes = (state: EditorState, key: typeof caretBlockKey | typeof findKey) => {
  const plugin = key.get(state)!;
  const set = (plugin.props.decorations?.call(plugin, state) ?? null) as DecorationSet | null;
  return (set === null ? [] : set.find()).map((deco: Decoration) => ({
    text: state.doc.textBetween(deco.from, deco.to, " "),
    cls: (deco as unknown as { type: { attrs: Record<string, string> } }).type.attrs.class,
  }));
};

describe("the caret's paragraph (SPEC-056 R-12)", () => {
  it("marks the top-level block the caret is in, and moves with it", () => {
    let state = open("The ledger.\n\nMaren reads it twice.\n\nThen the bells.\n");
    const second = state.doc.child(0).nodeSize + 2;
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, second)));
    assert.deepEqual(classes(state, caretBlockKey), [{ text: "Maren reads it twice.", cls: "fy-rme__here" }]);
    const third = second + state.doc.child(1).nodeSize;
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, third)));
    assert.deepEqual(classes(state, caretBlockKey).map((d) => d.text), ["Then the bells."]);
  });
});

describe("the caret's paragraph inside a list (codex on PR 1801)", () => {
  it("marks the item's own paragraph, not the whole list", () => {
    let state = open("- First item.\n- Second item.\n");
    let at = -1;
    state.doc.descendants((node, pos) => {
      if (at === -1 && node.isText && node.text === "Second item.") at = pos;
      return at === -1;
    });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at + 1)));
    assert.deepEqual(classes(state, caretBlockKey).map((d) => d.text), ["Second item."]);
  });
});

describe("Find (R-7)", () => {
  it("finds a phrase across bold, as the reader sees it", () => {
    const state = open("The **silver bell** rang twice.\n");
    const matches = findMatches(state.doc, "silver bell rang");
    assert.deepEqual(matches.map((m) => state.doc.textBetween(m.from, m.to)), ["silver bell rang"]);
  });

  it("finds every occurrence in any case, across paragraphs", () => {
    const state = open("The bell rang. Bells.\n\nNo bell tonight.\n");
    assert.deepEqual(findMatches(state.doc, "BELL").map((m) => state.doc.textBetween(m.from, m.to)), ["bell", "Bell", "bell"]);
    assert.deepEqual(findMatches(state.doc, "  "), [], "a blank query finds nothing");
  });

  it("draws the matches with the current one marked, and follows edits", () => {
    let state = open("The bell rang.\n\nNo bell tonight.\n");
    state = state.apply(state.tr.setMeta(findKey, { query: "bell", index: 1 }));
    assert.deepEqual(classes(state, findKey).map((d) => d.cls), ["fy-find", "fy-find fy-find--here"]);
    state = state.apply(state.tr.insertText("bell ", 1));
    assert.equal(findKey.getState(state)!.matches.length, 3, "a typed match is found");
    state = state.apply(state.tr.setMeta(findKey, null));
    assert.deepEqual(classes(state, findKey), [], "closed, nothing is drawn");
  });

  it("wraps the current match either way", () => {
    assert.equal(currentMatch({ query: "x", index: 3 }, 3), 0);
    assert.equal(currentMatch({ query: "x", index: -1 }, 3), 2);
    assert.equal(currentMatch({ query: "x", index: 0 }, 0), -1);
  });
});

describe("the margins (SPEC-056 R-14)", () => {
  it("places a face before a paragraph's words and a picture after them, skips a list, and writes nothing", () => {
    let state = open("Maren spoke.\n\n- a list\n\nThe tide turned.\n");
    const before = state.doc;
    state = state.apply(state.tr.setMeta(marginsKey, [
      { paragraph: 0, anchor: "Maren spoke.", kind: "face", src: null, label: "Maren", title: "Maren Kest" },
      { paragraph: 1, anchor: "- a list", kind: "face", src: null, title: "Rook" },
      { paragraph: 2, anchor: "The tide turned.", kind: "picture", src: "pic.png", title: "Passage picture" },
      { paragraph: 2, anchor: "The tide turned.", kind: "picture", src: "pic2.png", title: "Passage picture" },
      { paragraph: 9, anchor: "Not in this chapter.", kind: "picture", src: "gone.png", title: "Passage picture" },
    ]));
    const plugin = marginsKey.get(state)!;
    const set = plugin.props.decorations!.call(plugin, state) as DecorationSet;
    const widgets = set.find().map((deco) => deco.from);
    const first = 1;
    const third = state.doc.child(0).nodeSize + state.doc.child(1).nodeSize + state.doc.child(2).nodeSize - 1;
    assert.deepEqual(widgets, [first, third], "the face at the first paragraph's start, both pictures in one widget at the third's end; the list and the missing paragraph take none");
    assert.ok(state.doc.eq(before), "the document is untouched");
  });
});

describe("a margin finds its paragraph by its words (codex on PR 1803)", () => {
  it("a heading run straight into its prose is one paragraph to the cast and two blocks to the editor", () => {
    let state = open("# The Vigil\nMaren spoke first.\n\nRook answered.\n");
    state = state.apply(state.tr.setMeta(marginsKey, [
      { paragraph: 1, anchor: "Rook answered.", kind: "face", src: null, title: "Rook" },
    ]));
    const plugin = marginsKey.get(state)!;
    const set = plugin.props.decorations!.call(plugin, state) as DecorationSet;
    const [face] = set.find();
    assert.ok(face !== undefined);
    assert.equal(state.doc.resolve(face.from).parent.textContent, "Rook answered.", "beside Rook's words, not the second block");
  });
});
