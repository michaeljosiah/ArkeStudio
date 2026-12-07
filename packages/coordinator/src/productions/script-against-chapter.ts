import { chapterParagraphs, quoteSpans } from "@arke-studio/contracts";
import { spokenWords } from "../takes/checks.js";

/*
 * A scene's script held to the chapter it was adapted from (issue 3509).
 *
 * A film's second chapter was scripted from its book, and the script dropped six of the book's
 * lines between one exchange and the next, and the question that opens the drive back; and the
 * talk the narration reports ("she asked whether", "he told her about") was never spoken. Nothing
 * held a script against its chapter: the film's words are held to its script after it is cut, and
 * the chapter review reads for a reader's confusion. Each drop was found by a script kept outside
 * the Studio, or by eye, after the scenes were made.
 *
 * So every line the chapter quotes is looked for in the script's blocks, in the chapter's order:
 * found word for word, changed (most of it there), or missing, with the block it is in, or the
 * blocks either side of where it went; and every sentence of narration that reports talk is listed,
 * since a screen has no narration to report it and the people have to say it.
 *
 * Loosely, as a line is heard: case, punctuation, curly quotes and dashes count for nothing
 * (`spokenWords`). Action blocks are searched as well as dialogue, since a script written as prose
 * keeps lines inside its action. A line of six words or more that is not there word for word is
 * changed when about 70% of its four-word runs are; a shorter one has too few runs to say that of.
 */

/** A line this many words long or more can be changed rather than missing. */
const CHANGED_FROM_WORDS = 6;
/** The share of a line's four-word runs the script must have for it to be changed. */
const CHANGED_SHARE = .7;
const RUN = 4;
/** The paragraph around a line, and a sentence of reported talk, are cut to these many characters. */
const CONTEXT_CHARS = 240;
const SENTENCE_CHARS = 300;

export type BookLineStatus = "found" | "changed" | "missing";

export interface BookLine {
  /** Its place among the chapter's quoted lines, from 1. */
  number: number;
  /** The chapter paragraph it stands in, from 1, as `chapterParagraphs` splits the chapter. */
  paragraph: number;
  /** The words between its marks, as the chapter writes them. */
  text: string;
  status: BookLineStatus;
  /** The block it is in: where it was found word for word, or the one holding most of it when changed. */
  blockId: string | null;
  /** How much of a changed line's four-word runs the script has, to two places. */
  share?: number;
  /**
   * Where a missing line goes back: the blocks the nearest book lines before and after it are in,
   * null at the script's start or end (or with no book line found on that side).
   */
  after?: string | null;
  before?: string | null;
  /** The paragraph it stands in, whitespace folded, cut to a window round the line. */
  context: string;
}

export interface ReportedTalk {
  paragraph: number;
  /** The sentence, whitespace folded and cut short when long. */
  sentence: string;
}

export interface ScriptAgainstChapter {
  lines: BookLine[];
  reported: ReportedTalk[];
}

type BlockLike = { id: string; text: string };

const fold = (text: string) => text.replace(/\s+/g, " ").trim();

/** The paragraph round a line: whole when short, else a window that opens a little before the line. */
function contextOf(paragraph: string, line: string): string {
  const text = fold(paragraph);
  if (text.length <= CONTEXT_CHARS) return text;
  const at = Math.max(0, text.indexOf(fold(line)));
  const start = Math.max(0, Math.min(at - 60, text.length - CONTEXT_CHARS)), end = Math.min(text.length, start + CONTEXT_CHARS);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** The quoted lines of one paragraph, in order: the words between each pair of marks. */
function quotedLines(paragraph: string): string[] {
  return quoteSpans(paragraph).map((span) => {
    // A quote left open runs to the paragraph's end, with no closing mark to leave out.
    const shut = span.end - 1 > span.start && /["”»’]/u.test(paragraph[span.end - 1]!);
    return paragraph.slice(span.start + 1, shut ? span.end - 1 : span.end).trim();
  });
}

/*
 * Narration that reports talk. Each is a verb of talk with what makes it report something said:
 * asking whether or about, telling someone about or that, talking about, saying that. Said of
 * the narration alone, with the quoted lines taken out, so a line's own words never count. Case
 * matters: a capital is a name ("told Ade about"), and "asked himself whether" is a thought.
 */
const SOMEONE = String.raw`(?:him|her|them|me|us|you|everyone|everybody|the\s+\p{L}+|\p{Lu}\p{L}+)`;
const REPORTS_TALK: readonly RegExp[] = [
  new RegExp(String.raw`\b(?:ask|asks|asked|asking)(?:\s+${SOMEONE})?\s+(?:whether|if|about|what|why|how|when|where|who|which|for|to|a\s+question|another\s+question)\b`, "u"),
  new RegExp(String.raw`\b(?:tell|tells|told|telling)\s+${SOMEONE}\s+(?:about|that|how|what|why|where|when|who|of|everything|the\s+story)\b`, "u"),
  // "He told her." with what he told in the sentences after it.
  /\b(?:tells|told)\s+(?:him|her|them)\s*[.:;]/u,
  /\b(?:talk|talks|talked|talking|spoke|speak|speaks|speaking|chat|chats|chatted|chatting|argue|argues|argued|arguing|discuss|discusses|discussed|discussing|gossiped)\s+(?:about|of|over|until)\b/u,
  /\b(?:said|says|saying|admitted|mentioned|repl(?:ies|ied)|answered|promised|insisted|complain|complains|complained|confessed|agreed|announced|warned|swore|claimed|joked|added)\s+that\b/u,
  /\b(?:explain|explains|explained|explaining)\s+(?:why|how|what)\b/u,
  // "said she knew", "said this was": the "that" left out.
  /\b(?:says|said)\s+(?:he|she|they|it|this|I|we|you|there)\s+(?:was|were|is|are|had|has|would|could|should|might|must|will|did|knew|thought|wanted|needed|liked|loved|hated|felt|meant|believed|remembered)\b/u,
  /\b(?:says|said)\s+about\b/u,
  /\b(?:gave|give|gives|giving)\s+(?:him|her|them)\s+(?:the\s+)?(?:facts|news|details|directions|answer|address)\b/u,
];
/**
 * Words just before a verb of talk that say it is not said here: not, never, without; only wanted,
 * meant or tried to; or "had", talk from before the scene ("where she had said she would be").
 */
const UNSAID = /(?:(?:\b(?:not|never|nor|without)\b|n't|\b(?:wanted|wants|meant|longed|tried)\s+to)\s*(?:\S+\s+){0,2}|\bhad\s+)$/iu;

/** A sentence's end, but not an abbreviation's. */
const SENTENCE_END = /(?<!\b(?:Mr|Mrs|Ms|Dr|St))[.!?…]+(?=\s|$)/gu;

function reportedTalk(paragraph: string): string[] {
  // The quoted lines blanked out, so a stop inside a line does not end the narration's sentence.
  let masked = paragraph;
  for (const span of quoteSpans(paragraph)) masked = masked.slice(0, span.start) + "\uE000".repeat(span.end - span.start) + masked.slice(span.end);
  const found: string[] = [];
  let from = 0;
  const ends = [...masked.matchAll(SENTENCE_END)].map((stop) => stop.index + stop[0].length);
  for (const end of [...ends, masked.length]) {
    if (end <= from) continue;
    const narration = masked.slice(from, end).replace(/\uE000+/g, " … ");
    const sentence = fold(paragraph.slice(from, end));
    from = end;
    const said = REPORTS_TALK.some((pattern) => {
      const hit = pattern.exec(narration);
      return hit !== null && !UNSAID.test(narration.slice(0, hit.index));
    });
    if (said && sentence) found.push(sentence.length > SENTENCE_CHARS ? `${sentence.slice(0, SENTENCE_CHARS - 1).trimEnd()}…` : sentence);
  }
  return found;
}

/**
 * The chapter's quoted lines against the scene's script blocks, and the narration that reports
 * talk. `body` is the chapter's prose without its front matter.
 */
export function scriptAgainstChapter(body: string, blocks: readonly BlockLike[]): ScriptAgainstChapter {
  const script = blocks.flatMap((block, at) => spokenWords(block.text).map((word) => ({ word, at })));
  const words = script.map((entry) => entry.word);
  // Where each word and each four-word run of the script stands, so a line is looked for by its first word.
  const starts = new Map<string, number[]>(), runs = new Map<string, number[]>();
  const place = (map: Map<string, number[]>, key: string, at: number) => {
    const known = map.get(key);
    if (known) known.push(at);
    else map.set(key, [at]);
  };
  for (let i = 0; i < words.length; i++) {
    place(starts, words[i]!, i);
    if (i + RUN <= words.length) place(runs, words.slice(i, i + RUN).join(" "), i);
  }
  /*
   * The script's words a book line has already been placed on. A line is placed on words no other
   * line holds, so a short line the chapter says three times ("Good morning.") and the script once
   * is found once and missing twice; and it is looked for after the last line placed first, so each
   * time it is said it is placed where the chapter's order puts it. A line the script moved is still
   * found where it went.
   */
  const claimed = new Set<number>();
  const free = (at: number, length: number) => { for (let k = 0; k < length; k++) if (claimed.has(at + k)) return false; return true; };
  const claim = (at: number, length: number) => { for (let k = 0; k < length; k++) claimed.add(at + k); };
  const runAt = (line: readonly string[], at: number) => free(at, line.length) && line.every((word, k) => words[at + k] === word);
  const blockId = (at: number) => blocks[script[at]!.at]!.id;

  const lines: BookLine[] = [], reported: ReportedTalk[] = [];
  let cursor = 0;
  chapterParagraphs(body).forEach((paragraph, index) => {
    for (const sentence of reportedTalk(paragraph)) reported.push({ paragraph: index + 1, sentence });
    for (const text of quotedLines(paragraph)) {
      const line = spokenWords(text);
      if (line.length === 0) continue;
      const base = { number: lines.length + 1, paragraph: index + 1, text, context: contextOf(paragraph, text) };
      const candidates = starts.get(line[0]!) ?? [];
      const at = candidates.find((start) => start >= cursor && runAt(line, start)) ?? candidates.find((start) => runAt(line, start));
      if (at !== undefined) {
        claim(at, line.length);
        if (at >= cursor) cursor = at + line.length;
        lines.push({ ...base, status: "found", blockId: blockId(at) });
        continue;
      }
      if (line.length >= CHANGED_FROM_WORDS) {
        // Each of the line's runs the script has on words no line holds, after the cursor where it can be.
        const placed: number[] = [];
        for (let i = 0; i + RUN <= line.length; i++) {
          const where = (runs.get(line.slice(i, i + RUN).join(" ")) ?? []).filter((start) => free(start, RUN));
          if (where.length > 0) placed.push(where.find((start) => start >= cursor) ?? where[0]!);
        }
        const total = line.length - RUN + 1;
        if (placed.length >= CHANGED_SHARE * total) {
          // The block holding most of it; of two holding as much, the first.
          const counts = new Map<number, number>();
          for (const start of placed) counts.set(script[start]!.at, (counts.get(script[start]!.at) ?? 0) + 1);
          const block = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
          for (const start of placed) claim(start, RUN);
          const later = placed.filter((start) => start >= cursor);
          if (later.length > 0) cursor = Math.max(...later) + RUN;
          lines.push({ ...base, status: "changed", blockId: blocks[block]!.id, share: Math.round(placed.length / total * 100) / 100 });
          continue;
        }
      }
      lines.push({ ...base, status: "missing", blockId: null });
    }
  });
  // Where each missing line goes back: between the blocks of the book lines found either side of it.
  for (const [index, line] of lines.entries()) {
    if (line.status !== "missing") continue;
    line.after = lines.slice(0, index).findLast((other) => other.blockId !== null)?.blockId ?? null;
    line.before = lines.slice(index + 1).find((other) => other.blockId !== null)?.blockId ?? null;
  }
  return { lines, reported };
}
