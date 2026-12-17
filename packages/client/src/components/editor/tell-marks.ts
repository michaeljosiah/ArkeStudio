import { TELL_LABELS, type TellKind } from "@arke-studio/contracts";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface TellMarkPassage {
  id: string; number: number; start: number; end: number; kept: boolean;
  changed?: boolean;
  tells: Array<{ start: number; end: number; kind: TellKind }>;
}
export interface TellMarks {
  body: string; passages: TellMarkPassage[]; bars: number[]; passage: string | null; kind: TellKind | null;
}
export const tellMarksKey = new PluginKey<DecorationSet>("chapterTellMarks");

/** Collapse whitespace, retaining the original UTF-16 offset of each visible character. */
function projection() {
  let text = "";
  const positions: number[] = [];
  return {
    add(char: string, position: number) {
      if (/\s/.test(char)) {
        if (text.endsWith(" ") || !text.length) return;
        char = " ";
      }
      text += char;
      positions.push(position);
    },
    get text() { return text; },
    positions,
  };
}

function occurrences(text: string, quote: string): number[] {
  const hits: number[] = [];
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) hits.push(at);
  return hits;
}

export function tellDecorations(doc: ProseNode, marks: TellMarks): DecorationSet {
  const source = projection(), visible = projection();
  for (let i = 0; i < marks.body.length; i++) {
    if (!"*_\x60".includes(marks.body[i]!)) source.add(marks.body[i]!, i);
  }
  const blocks: Array<{ from: number; to: number }> = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    visible.add(" ", pos);
    blocks.push({ from: pos, to: pos + node.nodeSize });
    node.forEach((child, offset) => {
      const text = child.text ?? (child.type.name === "hardBreak" ? " " : "\uFFFC");
      for (let i = 0; i < text.length; i++) visible.add(text[i]!, pos + 1 + offset + i);
    });
    return false;
  });
  const sourceAt = new Int32Array(marks.body.length).fill(-1);
  source.positions.forEach((position, i) => { sourceAt[position] = i; });
  const sameText = source.text.trimEnd() === visible.text.trimEnd();
  // Match the same occurrence in what is written and what is visible. A link destination,
  // image or markup that makes the counts disagree is never guessed onto another phrase.
  const locate = (start: number, end: number) => {
    while (start < end && sourceAt[start] === -1) start++;
    while (end > start && sourceAt[end - 1] === -1) end--;
    const a = sourceAt[start], b = sourceAt[end - 1];
    if (a === undefined || b === undefined || a < 0 || b < a) return null;
    const quote = source.text.slice(a, b + 1);
    if (!quote.trim()) return null;
    let index = a;
    if (!sameText) {
      const raw = occurrences(source.text, quote), shown = occurrences(visible.text, quote);
      const rank = raw.indexOf(a);
      if (rank < 0 || raw.length !== shown.length) return null;
      index = shown[rank]!;
    }
    if (index + quote.length > visible.positions.length) return null;
    return { from: visible.positions[index]!, to: visible.positions[index + quote.length - 1]! + 1 };
  };
  const out: Decoration[] = [];
  for (const start of marks.bars) {
    const excerpt = marks.body.slice(start, start + 200);
    // A heading or list marker at the beginning of a stretch is invisible in the editor.
    let hit = null;
    for (const token of excerpt.matchAll(/\S+/g)) {
      hit = locate(start + token.index, start + token.index + token[0].length);
      if (hit) break;
    }
    if (hit) out.push(Decoration.widget(hit.from, () => {
      const anchor = document.createElement("span");
      anchor.dataset.tellStretch = String(start);
      anchor.setAttribute("aria-hidden", "true");
      return anchor;
    }, { key: `stretch-${start}` }));
  }
  for (const passage of marks.passages) {
    const spans = passage.tells.flatMap(tell => {
      const hit = locate(tell.start, tell.end);
      return hit ? [{ ...hit, kind: tell.kind }] : [];
    });
    const changed = passage.changed && locate(passage.start, passage.end);
    if (!spans.length && !changed) continue;
    const first = changed ? changed.from : Math.min(...spans.map(span => span.from));
    const last = changed ? changed.to : Math.max(...spans.map(span => span.to));
    for (const block of blocks) if (block.to > first && block.from < last) {
      out.push(Decoration.node(block.from, block.to, { class: changed ? "fy-tell-gutter fy-tell-gutter--changed" : passage.kept ? "fy-tell-gutter fy-tell-gutter--kept" : "fy-tell-gutter" }));
    }
    out.push(Decoration.widget(first, () => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "fy-tell-number"; button.dataset.tellPassage = passage.id;
      button.setAttribute("aria-label", `AI tells, passage ${passage.number}`);
      button.textContent = String(passage.number);
      return button;
    }, { key: `tell-number-${passage.id}-${passage.number}-${first}`, side: -1 }));
    if (passage.kept || changed) continue;
    for (const span of spans) {
      const lit = marks.passage === passage.id && marks.kind === span.kind;
      out.push(Decoration.inline(span.from, span.to, {
        class: lit ? "fy-tell-mark fy-tell-mark--lit" : "fy-tell-mark",
        title: TELL_LABELS[span.kind], "data-tell-kind": span.kind, "data-tell-passage": passage.id,
      }));
    }
  }
  return DecorationSet.create(doc, out);
}

/** Only a new checked projection paints marks. A keystroke lifts them immediately. */
export function tellMarksPlugin() {
  return new Plugin<DecorationSet>({
    key: tellMarksKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, old) {
        const marks = tr.getMeta(tellMarksKey) as TellMarks | null | undefined;
        if (marks) return tellDecorations(tr.doc, marks);
        return tr.docChanged || marks === null ? DecorationSet.empty : old;
      },
    },
    props: { decorations: state => tellMarksKey.getState(state) },
  });
}
