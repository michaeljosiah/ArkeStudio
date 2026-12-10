import { z } from "zod";
import { paragraphSpans, quoteSpans } from "./prose.js";

/*
 * AI tells in the chapter review (design turn 232, issue 1952). The six patterns are defined in
 * docs/research/ai-tells.md. Each is ordinary craft; what gives AI-written prose away is how
 * densely they occur, so nothing here judges an instance. The model only tags: a kind and an
 * exact quotation. Every number the writer sees (stretches, counts, the line, passages) is
 * worked out here, from the saved words, so the same tags always give the same reading and no
 * model gets to state a density or a verdict.
 */

/** In the order the What counts card teaches them. */
export const TELL_KINDS = ["three", "list", "metaphor", "notxy", "pivot", "shorthand"] as const;
export const TellKindSchema = z.enum(TELL_KINDS);
export type TellKind = z.infer<typeof TellKindSchema>;
export const TELL_LABELS: Record<TellKind, string> = {
  three: "Rule of three",
  list: "Stacked list",
  metaphor: "Metaphor",
  notxy: "Not X but Y",
  pivot: "Pivot sentence",
  shorthand: "Emotional shorthand",
};

/*
 * Provisional (issue 1952 S-6): the source counted two AI samples of about 450 words, 21 and
 * about 16 tells, and no human one. The first line, 8 and 4 of one kind, sat near half of
 * either. Driving a 17-chapter novel under it on 2026-10-23 showed it was too tight for prose
 * meant to have some craft in it: four images or four hard short lines on a page of horror is
 * ordinary writing, and clearing every flag stripped chapters to 1 to 8 tells per 1,000 words.
 * The owner asked for a more lenient check, so the lines are 10 and 5. Both of the source's
 * samples still cross both: 16 and 21 against 10, and the thriller's 8 metaphors and the
 * romance's 5 metaphors and 5 pivots against 5. They are still reset from the author's own
 * unaided chapters before the check is promoted.
 */
export const TELL_STRETCH_WORDS = 450;
export const TELL_LINE = 10;
export const TELL_KIND_LINE = 5;

/** What the prose specialist returns for one tell. Short spans keep a long chapter's answer bounded. */
export const TellDraftSchema = z.object({ kind: TellKindSchema, quote: z.string().min(1).max(600) }).strict();
export type TellDraft = z.infer<typeof TellDraftSchema>;
/** An AI-dense 60,000-character chapter holds about 450 at the source's rate; this leaves room. */
export const TELL_ANSWER_MAX = 800;

export const PlacedTellSchema = z.object({
  kind: TellKindSchema,
  /** The tagged words; their first 600 characters when two tags of one tell merged into a longer span. */
  quote: z.string().min(1).max(600),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  // Tells in spoken dialogue are dropped before a reading is made (see readTells), so this is
  // false in every reading made under skill v2. It stays in the schema because readings made
  // before still carry dialogue tells, and an older build must still parse a newer review.
  inDialogue: z.boolean(),
}).strict();
export type PlacedTell = z.infer<typeof PlacedTellSchema>;

const ByKindSchema = z.object(Object.fromEntries(TELL_KINDS.map((kind) => [kind, z.number().int().nonnegative()])) as Record<TellKind, z.ZodNumber>).strict();
export type TellsByKind = Record<TellKind, number>;

export const TellStretchSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  words: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  byKind: ByKindSchema,
}).strict();
export type TellStretch = z.infer<typeof TellStretchSchema>;

export const TellPassageSchema = z.object({
  /** Stable within one reading: the passage's position, `p1` onwards. */
  id: z.string().regex(/^p\d+$/),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  /** The densest 450 words inside it: the note's count and kinds. */
  densest: TellStretchSchema,
}).strict();
export type TellPassage = z.infer<typeof TellPassageSchema>;

export const TellStripBarSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  words: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  crowded: z.boolean(),
}).strict();

/** The reading pinned in a review, with the line it was read against. */
export const ReviewTellsSchema = z.object({
  version: z.literal(1),
  line: z.number().int().positive(),
  kindLine: z.number().int().positive(),
  stretchWords: z.number().int().positive(),
  words: z.number().int().nonnegative(),
  tells: z.array(PlacedTellSchema).max(TELL_ANSWER_MAX),
  passages: z.array(TellPassageSchema).max(200),
  strip: z.array(TellStripBarSchema).max(200),
  /** Tags whose quotation is not in the saved chapter. */
  unplaced: z.number().int().nonnegative(),
  /** Copies of a tag beyond the places its quotation occurs: the same tell listed twice. */
  repeated: z.number().int().nonnegative(),
  /** Tags whose words occur in more places than they were tagged at, so which one is meant is unknown. */
  ambiguous: z.number().int().nonnegative(),
  /** Same-kind tags beginning where another began: one tell tagged twice, counted once. */
  merged: z.number().int().nonnegative(),
}).strict();
export type ReviewTells = z.infer<typeof ReviewTellsSchema>;

const emptyByKind = (): TellsByKind => ({ three: 0, list: 0, metaphor: 0, notxy: 0, pivot: 0, shorthand: 0 });

/**
 * Place each tag at its exact quotation. A quotation the chapter does not contain is dropped,
 * as review citations are. Words the chapter holds more than once are placed only when the
 * reviewer tagged every occurrence: "He stopped." twice, tagged once, could be the sequential
 * action or the pivot, and a guess could move the tell into another stretch and make or hide a
 * crowded passage. The skill asks for a quotation that occurs once, lengthened forward so it
 * still begins where the device does (its start is what is counted), so an ambiguous tag is the
 * reviewer's miss, dropped and counted rather than anchored to words it may not mean (the review
 * notes' rule, turn 227r). Two tags of one kind that begin at the same place are one device: a
 * tell is where it begins. One that begins inside another is a separate device, since a quotation
 * lengthened to be unique can run on into the next figure (codex on PR 1956). Different kinds at
 * one place both count, as the source counted one sentence as Not X but Y and as Metaphor.
 */
export function verifiedTells(body: string, drafts: readonly TellDraft[], dialogue = dialogueOf(body)): { tells: PlacedTell[]; unplaced: number; repeated: number; ambiguous: number; merged: number } {
  const groups = new Map<string, TellDraft[]>();
  let unplaced = 0, repeated = 0, ambiguous = 0;
  for (const draft of drafts) {
    // Blank quotation marks would otherwise be "found" at the chapter's first space.
    if (draft.quote.trim() === "") { unplaced++; continue; }
    const key = `${draft.kind}\u0000${draft.quote}`;
    groups.set(key, [...(groups.get(key) ?? []), draft]);
  }
  const placed: PlacedTell[] = [];
  for (const tags of groups.values()) {
    const { kind, quote } = tags[0]!;
    const at: number[] = [];
    for (let i = body.indexOf(quote); i >= 0; i = body.indexOf(quote, i + 1)) at.push(i);
    if (at.length === 0) { unplaced += tags.length; continue; }
    if (tags.length < at.length) { ambiguous += tags.length; continue; }
    // Every occurrence tagged; tags beyond them repeat one already placed.
    repeated += tags.length - at.length;
    // Match the supplied quotation literally first. Its surrounding whitespace is not part of
    // the device: a leading separator at a 450-word boundary belongs to neither strip bar.
    const words = quote.trim();
    const leading = quote.length - quote.trimStart().length;
    for (const offset of at) {
      const start = offset + leading;
      placed.push({ kind, quote: words, start, end: start + words.length, inDialogue: dialogue(start) });
    }
  }
  placed.sort((a, b) => a.start - b.start || a.end - b.end);
  const tells: PlacedTell[] = [];
  let merged = 0;
  for (const tell of placed) {
    const same = tells.findLast((kept) => kept.kind === tell.kind);
    if (same !== undefined && tell.start === same.start) {
      merged++;
      if (tell.end > same.end) {
        same.end = tell.end;
        same.quote = body.slice(same.start, Math.min(same.end, same.start + 600));
      }
      continue;
    }
    tells.push({ ...tell });
  }
  return { tells, unplaced, repeated, ambiguous, merged };
}

/**
 * Whether an offset sits inside spoken words. The cast's quote rule finds every quoted span, but
 * quotation marks also wrap narration: a phrase held up for effect, such as the city was
 * "a wolf in a dinner jacket", all teeth. Since dialogue tells are dropped, counting such a span
 * as speech would quietly take a real figure out of the count (codex on PR 2161). A span is
 * speech only when it reads as said:
 * - it opens its paragraph
 * - a speech verb sits right before or after it
 * - or it is an utterance of three or more words that closes on its own punctuation, as in
 *   "You have a flight," Tunde said
 * A held-up phrase usually ends outside its marks, and when it doesn't, it is short.
 * Splits the chapter once.
 */
export function spokenPassages(body: string): Array<{ start: number; end: number }> {
  return paragraphSpans(body).flatMap((paragraph) => {
    const raw = body.slice(paragraph.start, paragraph.end);
    const at = paragraph.start + raw.length - raw.trimStart().length;
    return quoteSpans(paragraph.text).filter((span) => isSpoken(paragraph.text, span))
      .map((span) => ({ start: at + span.start, end: at + span.end }));
  });
}
function dialogueOf(body: string): (offset: number) => boolean {
  const spoken = spokenPassages(body);
  return (offset) => spoken.some((span) => offset >= span.start && offset < span.end);
}

// Not "called": in narration it names more often than it shouts (what the colonists called "the hush").
const SPEECH_VERB = "(?:said|says|say|asked|asks|ask|replied|replies|answered|answers|whispered|whispers|shouted|shouts|told|tells|added|adds|murmured|murmurs|cried|cries|yelled|yells|muttered|mutters|snapped|snaps|sang|sings)";
const verbAfter = new RegExp(`^[^“”"«»]{0,40}?\\b${SPEECH_VERB}\\b`, "i");
const verbBefore = new RegExp(`\\b${SPEECH_VERB}\\b[^“”"«»]{0,20}$`, "i");

function isSpoken(paragraph: string, span: { start: number; end: number }): boolean {
  if (paragraph.slice(0, span.start).trim() === "") return true;
  if (verbAfter.test(paragraph.slice(span.end)) || verbBefore.test(paragraph.slice(Math.max(0, span.start - 60), span.start))) return true;
  const inside = paragraph.slice(span.start + 1, span.end - 1).trim();
  return /[.,!?…—–-]$/.test(inside) && inside.split(/\s+/).length >= 3;
}

const wordsOf = (body: string) => [...body.matchAll(/\S+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length }));

function stretchOf(words: ReadonlyArray<{ start: number; end: number }>, from: number, size: number, tells: readonly PlacedTell[]): TellStretch {
  const last = Math.min(words.length, from + size) - 1;
  const start = words[from]!.start, end = words[last]!.end;
  const byKind = emptyByKind();
  let count = 0;
  // A tell belongs to the stretch it begins in.
  for (const tell of tells) if (tell.start >= start && tell.start < end) { byKind[tell.kind]++; count++; }
  return { start, end, words: last - from + 1, count, byKind };
}

/**
 * The 450 words that begin at each tell. Any 450 words holding a crowded run also hold its first
 * tell, and the stretch that begins there holds everything they did, so this finds every crowded
 * 450 words in the chapter: the promise the screens make ("8 in any 450 words"). Windows sampled
 * at paragraphs, or every so many words, miss a run that falls between two of them (codex on PR
 * 1956: one tell at word 140 and seven at 500 to 580 fit in 450 words that neither window holds).
 */
export function tellStretches(body: string, tells: readonly PlacedTell[], size = TELL_STRETCH_WORDS): TellStretch[] {
  const words = wordsOf(body);
  if (words.length === 0 || tells.length === 0) return [];
  const starts = new Set<number>();
  let w = 0;
  for (const tell of [...tells].sort((a, b) => a.start - b.start)) {
    // The word the tell begins in, so a quotation opening on a quotation mark counts from its word.
    while (w + 1 < words.length && words[w + 1]!.start <= tell.start) w++;
    starts.add(w);
  }
  return [...starts].map((from) => stretchOf(words, from, size, tells));
}

export function crowded(stretch: Pick<TellStretch, "count" | "byKind">, line = TELL_LINE, kindLine = TELL_KIND_LINE): boolean {
  return stretch.count >= line || TELL_KINDS.some((kind) => stretch.byKind[kind] >= kindLine);
}

/**
 * Overlapping crowded stretches are one passage; its note reports the densest of them. The
 * passage spans its tells, not the stretches: every 450 words that contain a tight run of ten
 * reach 450 words either side of it, and a bar drawn over all that would mark two screens of
 * prose for one crowded paragraph.
 */
export function crowdedPassages(stretches: readonly TellStretch[], tells: readonly PlacedTell[], line = TELL_LINE, kindLine = TELL_KIND_LINE): TellPassage[] {
  const runs: Array<{ start: number; end: number; densest: TellStretch }> = [];
  for (const stretch of stretches) {
    if (!crowded(stretch, line, kindLine)) continue;
    const open = runs.at(-1);
    if (open !== undefined && stretch.start < open.end) {
      open.end = Math.max(open.end, stretch.end);
      if (stretch.count > open.densest.count) open.densest = stretch;
      continue;
    }
    runs.push({ start: stretch.start, end: stretch.end, densest: stretch });
  }
  return runs.map((run, i) => {
    const inside = tells.filter((tell) => tell.start >= run.start && tell.start < run.end);
    return { id: `p${i + 1}`, start: inside[0]!.start, end: Math.max(...inside.map((tell) => tell.end)), densest: run.densest };
  });
}

/** The chapter at a glance: consecutive 450-word blocks, start to end, each marked if a passage reaches it. */
export function tellStrip(body: string, tells: readonly PlacedTell[], passages: readonly TellPassage[], size = TELL_STRETCH_WORDS): ReviewTells["strip"] {
  const words = wordsOf(body);
  const strip: ReviewTells["strip"] = [];
  for (let from = 0; from < words.length; from += size) {
    const { start, end, words: n, count } = stretchOf(words, from, size, tells);
    strip.push({ start, end, words: n, count, crowded: passages.some((p) => p.start < end && start < p.end) });
  }
  return strip;
}

/** The whole reading for one chapter, pinned in its review with the line it used. */
export function readTells(body: string, drafts: readonly TellDraft[], line = TELL_LINE, kindLine = TELL_KIND_LINE): ReviewTells {
  return readTellsOutsideDialogue(body, drafts, line, kindLine).reading;
}

/**
 * The reading, and how many tells were left out of it for sitting in dialogue. The skill already
 * says short dialogue isn't a pivot and a figure a character says isn't a metaphor, and a
 * character who talks in triads is characterisation; yet the tagger tagged spoken lines anyway,
 * and on 2026-10-23 a cluster of short replies crowded a passage on their own. They are dropped
 * whole rather than kept and skipped, so a reading's tells, strip and passages always agree,
 * and readings made before, which counted dialogue, still read as they were made. Placement
 * runs first, so a quotation inside dialogue still settles whether a narration tag is ambiguous.
 */
export function readTellsOutsideDialogue(chapter: string, drafts: readonly TellDraft[], line = TELL_LINE, kindLine = TELL_KIND_LINE, range = { start: 0, end: chapter.length }, stretchWords = TELL_STRETCH_WORDS): { reading: ReviewTells; dialogue: number } {
  if (!Number.isInteger(stretchWords) || stretchWords < 1) throw new Error("A tell stretch requires a positive word count.");
  const body = chapter.slice(range.start, range.end);
  // A small recheck verifies quotes only in its excerpt, but a line of dialogue may have
  // opened before it. Classify its words with the same full paragraph as the first reading.
  const dialogue = dialogueOf(chapter);
  const verified = verifiedTells(body, drafts, offset => dialogue(range.start + offset));
  const tells = verified.tells.filter((tell) => !tell.inDialogue);
  const passages = crowdedPassages(tellStretches(body, tells, stretchWords), tells, line, kindLine);
  const { unplaced, repeated, ambiguous, merged } = verified;
  return {
    reading: {
      version: 1, line, kindLine, stretchWords, words: wordsOf(body).length,
      tells, passages, strip: tellStrip(body, tells, passages, stretchWords), unplaced, repeated, ambiguous, merged,
    },
    dialogue: verified.tells.length - tells.length,
  };
}

/**
 * Whether a reading left dialogue out. The reading kept its shape when dialogue stopped counting,
 * so an older build can still parse it, and that means the reading itself can't say. The prose
 * task's pinned skill can: v1 readings counted dialogue, and v2 onwards drop it (codex on PR
 * 2161: a saved v1 reading must not be labelled as narration only).
 */
export function readingLeavesOutDialogue(skill: string | undefined): boolean {
  const version = /^chapter-prose-review@v(\d+)$/.exec(skill ?? "");
  return version !== null && Number(version[1]) >= 2;
}

/** Tells per 1,000 words, for the report. A figure, never a pass or fail. */
export function tellsPerThousand(reading: Pick<ReviewTells, "tells" | "words">): number {
  return reading.words === 0 ? 0 : Math.round((reading.tells.length * 1000) / reading.words);
}

export function tellsByKind(tells: readonly Pick<PlacedTell, "kind">[]): TellsByKind {
  const byKind = emptyByKind();
  for (const tell of tells) byKind[tell.kind]++;
  return byKind;
}

/** Reading-local IDs can move. Follow the saved words only while their location is unambiguous. */
export function locateReviewedPassage(reviewedBody: string, currentBody: string, passage: { start: number; end: number }): { start: number; end: number } | null {
  const { start, end } = passage;
  if (start < 0 || end > reviewedBody.length || start >= end) return null;
  if (reviewedBody === currentBody) return { start, end };
  const words = reviewedBody.slice(start, end);
  if (reviewedBody.indexOf(words) !== start || reviewedBody.lastIndexOf(words) !== start) return null;
  const moved = currentBody.indexOf(words);
  return moved >= 0 && moved === currentBody.lastIndexOf(words) ? { start: moved, end: moved + words.length } : null;
}
