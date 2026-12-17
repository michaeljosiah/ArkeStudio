import {
  crowded, locateReviewedPassage, readTellsOutsideDialogue, tellStretches, tellsByKind,
  type ReviewTells, type TellDraft, type TellPassage, type TellStretch,
} from "./chapter-tells.js";

type Range = { start: number; end: number };
type TellLines = Pick<ReviewTells, "line" | "kindLine" | "stretchWords">;
const chapterLimit = 60_000;

function validRange(body: string, { start, end }: Range): boolean {
  return body.length <= chapterLimit && Number.isInteger(start) && Number.isInteger(end)
    && start >= 0 && start < end && end <= body.length;
}

/** The full connected run of crowded windows that made one mark. A passage's saved offsets
 * span only its tells; its densest window alone can miss a second, still-crowded cluster. */
export function tellPassageRanges(body: string, reading: TellLines & Pick<ReviewTells, "tells" | "passages">): Map<string, Range> {
  const windows = tellStretches(body, reading.tells, reading.stretchWords).filter(w => crowded(w, reading.line, reading.kindLine));
  const runs = new Map<number, Range>();
  let run: Range | undefined;
  for (const window of windows) {
    if (!run || window.start >= run.end) run = { start: window.start, end: window.end };
    else run.end = Math.max(run.end, window.end);
    runs.set(window.start, run);
  }
  const ranges = new Map<string, Range>();
  for (const passage of reading.passages) {
    run = runs.get(passage.densest.start);
    if (run) ranges.set(passage.id, { start: Math.min(passage.start, run.start), end: Math.max(passage.end, run.end) });
  }
  return ranges;
}

export function tellPassageRange(body: string, reading: TellLines & Pick<ReviewTells, "tells">, passage: TellPassage): Range {
  const range = tellPassageRanges(body, { ...reading, passages: [passage] }).get(passage.id);
  if (!range) throw new Error("The saved crowded stretch could not be located.");
  return range;
}

/** Locate the original boundary from words immediately outside it. Permit a shorter anchor
 * when an unrelated edit changed more distant prose. Both versions must identify it uniquely. */
function boundary(old: string, current: string, range: Range, left: boolean): number | null {
  const offset = left ? range.start : range.end;
  if (left && offset === 0) return 0;
  if (!left && offset === old.length) return current.length;
  // Stored Markdown can end in a newline after its last word. The end of the prose, like
  // its beginning after leading whitespace, remains a boundary when every word changes.
  if (left && !old.slice(0, offset).trim()) return current.length - current.trimStart().length;
  if (!left && !old.slice(offset).trim()) return current.trimEnd().length;
  const available = left ? offset : old.length - offset;
  // A short outside anchor such as "The " can name several places. When the adjacent
  // words inside the stretch survived, their joint context can still identify the boundary.
  for (const crossBoundary of [false, true]) {
    for (const size of crossBoundary ? [96, 48, 24, 12, 6] : [96, 48, 24, 12]) {
      const outside = Math.min(available, size);
      const inside = crossBoundary ? Math.min(range.end - range.start, size) : 0;
      const head = offset - (left ? outside : inside);
      const tail = offset + (left ? inside : outside);
      const anchor = old.slice(head, tail);
      if (!anchor.trim() || old.indexOf(anchor) !== old.lastIndexOf(anchor)) continue;
      const at = current.indexOf(anchor);
      if (at >= 0 && current.lastIndexOf(anchor) === at) return at + offset - head;
    }
  }
  return null;
}

/** Exact unchanged prose moves with edits elsewhere. For rewritten words, two surviving
 * boundaries must enclose exactly one nonempty range. Offsets refer to the raw saved Markdown. */
export function resolveTellStretch(reviewBody: string, currentBody: string, range: Range): (Range & { text: string }) | null {
  if (!validRange(reviewBody, range) || currentBody.length > chapterLimit) return null;
  const original = reviewBody.slice(range.start, range.end);
  const exact = locateReviewedPassage(reviewBody, currentBody, range);
  if (reviewBody === currentBody) return { ...range, text: original };
  const start = boundary(reviewBody, currentBody, range, true);
  const end = boundary(reviewBody, currentBody, range, false);
  // An otherwise unique verbatim copy elsewhere cannot establish that the original still
  // occupies its location when its surviving surroundings identify a different stretch.
  if (exact) {
    if ((start !== null && exact.end <= start) || (end !== null && exact.start >= end)) return null;
    return { ...exact, text: original };
  }
  if (start === null || end === null || start >= end) return null;
  const text = currentBody.slice(start, end);
  // A copied passage inside the surviving boundaries no longer names a single occurrence.
  if (!text.trim() || (text !== original && text.includes(original))) return null;
  return { start, end, text };
}

/** Recheck only quotes from the selected excerpt, using the saved thresholds. All output
 * coordinates are local to the excerpt. When several windows survive, a kind-only flag still
 * takes precedence over a higher total that didn't trip either line. */
export function readTellStretch(body: string, range: Range, drafts: readonly TellDraft[], lines: TellLines) {
  if (!validRange(body, range)) throw new Error("The requested chapter stretch is outside the saved prose.");
  const result = readTellsOutsideDialogue(body, drafts, lines.line, lines.kindLine, range, lines.stretchWords);
  const { reading } = result;
  const windows = reading.passages.length
    ? reading.passages.map(passage => passage.densest)
    : tellStretches(body.slice(range.start, range.end), reading.tells, lines.stretchWords);
  const first = reading.strip[0];
  let densest: TellStretch = { start: first?.start ?? 0, end: first?.end ?? 0, words: first?.words ?? 0, count: 0, byKind: tellsByKind([]) };
  for (const window of windows) if (window.count > densest.count) densest = window;
  return { ...result, densest };
}
