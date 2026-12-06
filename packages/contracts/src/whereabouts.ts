import { comparedWords } from "./set-up.js";

/*
 * Where everyone and everything is at a cut (issue 3453).
 *
 * A film's chapter was planned as clips, and one clip left a woman leaning on a man's arm at the
 * hob while the next opened on her across the room, setting her clutch down at the far end of the
 * island. The jump was in the plan before any clip was made: nothing set where one shot leaves
 * everyone beside where the next shot finds them. Read out of the shots' own prose, where a person
 * is would be a guess at every sentence, so a shot says it plainly in its `whereabouts`, a line a
 * person or prop, and these read and compare those lines.
 */

/** One person or prop in a whereabouts note: its sheet, by the mention its line opens on, and what the line says of it. */
export interface Whereabout { sheet: string; says: string }

/** A mention as the cast reads one (`mentionSpans`), at the head of what is left of a line. */
const LEADING_MENTION = /^@([a-z0-9][a-z0-9-]*)(?![a-z0-9-])/;
/** What joins two mentions at a line's head: "@ade and @ife at the hob". */
const JOINED = /^\s*(?:,|&|\band\b)\s*(?=@)/i;

/**
 * A note's people and props. A line opens on the mention of who or what it is about, or on several
 * joined by "and" or a comma; a line that opens on none carries on the line before it, so "the
 * spoon in her hand" on a line of its own is still the cook's. Lines end at a line break or a
 * semicolon. Words ahead of the first mention name nobody the note can be held to, and are not read.
 */
export function whereaboutsIn(note: string | undefined): Whereabout[] {
  const found = new Map<string, Whereabout>();
  let current: Whereabout[] = [];
  const add = (entry: Whereabout, words: string) => { if (words) entry.says = entry.says ? `${entry.says}; ${words}` : words; };
  for (const piece of (note ?? "").split(/[\n;]+/)) {
    let rest = piece.trim();
    if (!rest) continue;
    const sheets: string[] = [];
    for (let head = LEADING_MENTION.exec(rest); head !== null; head = LEADING_MENTION.exec(rest)) {
      sheets.push(head[1]!);
      rest = rest.slice(head[0].length);
      const joined = JOINED.exec(rest);
      if (joined === null) break;
      rest = rest.slice(joined[0].length);
    }
    if (sheets.length > 0) {
      current = sheets.map((sheet) => {
        const entry = found.get(sheet) ?? { sheet, says: "" };
        found.set(sheet, entry);
        return entry;
      });
    }
    for (const entry of current) add(entry, rest.trim());
  }
  return [...found.values()];
}

/**
 * What changed across a cut: each person or prop named both where the shot before ends and where
 * this one opens, whose words differ, and how many were named in both. Compared as words (one case,
 * no punctuation), so a full stop or a capital is not a move. The words are what the notes are
 * written to carry across a cut, an opening in the ending's own words, so any other words are
 * named, and a person reading both sees at once whether someone moved or the words did.
 */
export function whereaboutsMoved(ends: readonly Whereabout[], opens: readonly Whereabout[]): {
  moved: Array<{ sheet: string; ends: string; opens: string }>;
  both: number;
} {
  const moved: Array<{ sheet: string; ends: string; opens: string }> = [];
  let both = 0;
  for (const opening of opens) {
    const ending = ends.find((candidate) => candidate.sheet === opening.sheet);
    if (ending === undefined) continue;
    both++;
    if (comparedWords(ending.says).join(" ") !== comparedWords(opening.says).join(" ")) moved.push({ sheet: opening.sheet, ends: ending.says, opens: opening.says });
  }
  return { moved, both };
}
