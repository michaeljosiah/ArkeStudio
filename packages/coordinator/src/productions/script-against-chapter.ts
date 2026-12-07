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
  new RegExp(String.raw`\b(?:ask|asks|asked|asking)(?:\s+${SOMEONE})?\s+(?:whether|if|about|what|why|how|when|where|who|which|for|to|a\s+question|another\s+question)\b`, "gu"),
  new RegExp(String.raw`\b(?:tell|tells|told|telling)\s+${SOMEONE}\s+(?:about|that|how|what|why|where|when|who|of|everything|the\s+story)\b`, "gu"),
  // "He told her." with what he told in the sentences after it.
  /\b(?:tells|told)\s+(?:him|her|them)\s*[.:;]/gu,
  /\b(?:talk|talks|talked|talking|spoke|speak|speaks|speaking|chat|chats|chatted|chatting|argue|argues|argued|arguing|discuss|discusses|discussed|discussing|gossiped)\s+(?:about|of|over|until)\b/gu,
  /\b(?:said|says|saying|admitted|mentioned|repl(?:ies|ied)|answered|promised|insisted|complain|complains|complained|confessed|agreed|announced|warned|swore|claimed|joked|added)\s+that\b/gu,
  /\b(?:explain|explains|explained|explaining)\s+(?:why|how|what)\b/gu,
  // "said she knew", "said this was": the "that" left out.
  /\b(?:says|said)\s+(?:he|she|they|it|this|I|we|you|there)\s+(?:was|were|is|are|had|has|would|could|should|might|must|will|did|knew|thought|wanted|needed|liked|loved|hated|felt|meant|believed|remembered)\b/gu,
  /\b(?:says|said)\s+about\b/gu,
  /\b(?:gave|give|gives|giving)\s+(?:him|her|them)\s+(?:the\s+)?(?:facts|news|details|directions|answer|address)\b/gu,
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
    // Every match of each, not only the first: "He did not tell her about the fire, but told her about
    // the storm" reports talk in its second (codex on PR 3510).
    const said = REPORTS_TALK.some((pattern) => [...narration.matchAll(pattern)].some((hit) => !UNSAID.test(narration.slice(0, hit.index))));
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
   * Each book line is placed on script words no other line holds, so a short line the chapter says
   * three times ("Good morning.") and the script once is found once and missing twice.
   *
   * The longest lines are placed first. Placed in the chapter's order, a line the script holds only
   * inside a longer one took that one's words, and the longer line read as missing though the script
   * has it whole (codex on PR 3510). Each line is placed between the lines placed either side of it in
   * the chapter where it can be, so a line said twice lands where the chapter's order puts it; a line
   * the script moved is still found where it went. Lines placed word for word go before lines placed
   * in part, so a changed line never takes the words of one the script has exactly.
   */
  const claimed = new Set<number>();
  const free = (at: number, length: number) => { for (let k = 0; k < length; k++) if (claimed.has(at + k)) return false; return true; };
  const claim = (at: number, length: number) => { for (let k = 0; k < length; k++) claimed.add(at + k); };
  const runAt = (line: readonly string[], at: number) => free(at, line.length) && line.every((word, k) => words[at + k] === word);
  const blockAt = (at: number) => blocks[script[at]!.at]!.id;

  const quotes: Array<Omit<BookLine, "status" | "blockId"> & { words: string[] }> = [], reported: ReportedTalk[] = [];
  chapterParagraphs(body).forEach((paragraph, index) => {
    for (const sentence of reportedTalk(paragraph)) reported.push({ paragraph: index + 1, sentence });
    for (const text of quotedLines(paragraph)) {
      const line = spokenWords(text);
      if (line.length > 0) quotes.push({ number: quotes.length + 1, paragraph: index + 1, text, context: contextOf(paragraph, text), words: line });
    }
  });
  // The script words each line holds, from its first to past its last; null where it is not placed.
  const placed: Array<{ start: number; end: number } | null> = quotes.map(() => null);
  const nearestBefore = (index: number) => { for (let j = index - 1; j >= 0; j--) if (placed[j]) return placed[j]!; return null; };
  const nearestAfter = (index: number) => { for (let j = index + 1; j < quotes.length; j++) if (placed[j]) return placed[j]!; return null; };

  const longestFirst = quotes.map((_, index) => index).sort((a, b) => quotes[b]!.words.length - quotes[a]!.words.length || a - b);
  for (const index of longestFirst) {
    const line = quotes[index]!.words, from = nearestBefore(index)?.end ?? 0, to = nearestAfter(index)?.start ?? words.length;
    const candidates = (starts.get(line[0]!) ?? []).filter((start) => runAt(line, start));
    const at = candidates.find((start) => start >= from && start + line.length <= to) ?? candidates[0];
    if (at === undefined) continue;
    claim(at, line.length);
    placed[index] = { start: at, end: at + line.length };
  }

  const changed = new Map<number, { block: number; share: number }>();
  for (const [index, quote] of quotes.entries()) {
    if (placed[index] || quote.words.length < CHANGED_FROM_WORDS) continue;
    // Each of the line's runs the script has on words no line holds, after the line before it where it can be.
    const from = nearestBefore(index)?.end ?? 0, held: number[] = [];
    for (let i = 0; i + RUN <= quote.words.length; i++) {
      const where = (runs.get(quote.words.slice(i, i + RUN).join(" ")) ?? []).filter((start) => free(start, RUN));
      if (where.length > 0) held.push(where.find((start) => start >= from) ?? where[0]!);
    }
    const total = quote.words.length - RUN + 1;
    if (held.length < CHANGED_SHARE * total) continue;
    // The block holding most of it; of two holding as much, the first.
    const counts = new Map<number, number>();
    for (const start of held) counts.set(script[start]!.at, (counts.get(script[start]!.at) ?? 0) + 1);
    const block = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
    for (const start of held) claim(start, RUN);
    placed[index] = { start: Math.min(...held), end: Math.max(...held) + RUN };
    changed.set(index, { block, share: Math.round(held.length / total * 100) / 100 });
  }

  const lines: BookLine[] = quotes.map(({ words: _words, ...quote }, index) => {
    const at = placed[index], change = changed.get(index);
    if (!at) return { ...quote, status: "missing", blockId: null };
    return change ? { ...quote, status: "changed", blockId: blocks[change.block]!.id, share: change.share } : { ...quote, status: "found", blockId: blockAt(at.start) };
  });
  /*
   * Where each missing line goes back: after the last block of the nearest line placed before it,
   * and before the first block of the nearest after it. A line can run over two blocks, and the line
   * after it goes after the second (codex on PR 3510).
   */
  for (const [index, line] of lines.entries()) {
    if (line.status !== "missing") continue;
    const previous = nearestBefore(index), next = nearestAfter(index);
    line.after = previous ? blockAt(previous.end - 1) : null;
    line.before = next ? blockAt(next.start) : null;
  }
  return { lines, reported };
}
