import { quotedNickname, quoteSpans } from "@arke-studio/contracts";
import { alike, heardBySound, NOT_A_NAME, spokenWords, type HeardWord } from "../takes/checks.js";

/*
 * A finished film's words against the lines it was cut to say (2026-11-26).
 *
 * Gold on Gold's scene was shown to the owner with three lines playing over other shots while
 * their own shots' mouths moved in silence, with words a take had invented between two lines,
 * and with twenty-four of the book's lines never filmed. Each take had passed alone: a line is
 * right in its take and wrong in the film when the mix puts it somewhere else. What finds that is
 * reading the whole film once and setting it beside the script in the script's order: every line
 * heard, where, and nothing heard that nobody wrote.
 *
 * It is the take's own comparison (`judgeWords`) stretched over a film: the longest run of the
 * script's words in what was heard (of the runs that long, the one that leaves the fewest lines
 * half said: `matchedInLines`), then the words the recogniser spelled its own way found by
 * sound, each for itself. A line is then as written, heard by sound, partly heard or not heard,
 * with the time its words were heard at; a line not heard where the script has it but alike to
 * words heard elsewhere is out of place; and sure words that are no line's are a voice nobody
 * wrote. Words heard where a line's own words are missing stand in for them, as they do in a
 * take: the line says it was only partly heard, and they are not counted twice.
 */

export interface FilmLine {
  /** What the finding calls the line: its number in the scene's script. */
  number: number;
  /** The shot the line belongs to, by its number in the cut, when the cut says. */
  shot: number | null;
  /**
   * Every shot of the cut that shows the line's own story shot, `shot` first, when there is more
   * than one. A clip split round an insert is two shots of the cut and one line: counted for each,
   * a line said once read as said and then not heard (codex on PR 3333).
   */
  shots?: number[];
  text: string;
  /**
   * Who says the line, by sheet, where the script or its shot names them; null where neither does.
   * A line a script quotes with no name (an answer: `Ade: "And you are?" "Ife."`) is still heard
   * like any other, and no finding is made on a guess at whose it is.
   */
  speaker?: string | null;
  /** The scene the line is of, where the film's lines are of more than one: a turn is two lines of one scene. */
  scene?: string;
}

export interface FilmLineHeard {
  number: number;
  shot: number | null;
  said: "as-written" | "by-sound" | "partly" | "not-heard";
  /**
   * When its first heard word starts and where its last one is, as written or by sound; null when
   * none was heard with a time. The last word is placed at its middle when the reader measured its
   * end: a word that begins a fifth of a second before its own shot is still said under it, and a
   * read's last word can be given an end later than its own (codex on PR 3333).
   */
  startSec: number | null;
  endSec: number | null;
  /**
   * What a wait between two lines is measured from (issue 3451): when the line's first word starts
   * and when its last word ends, each as the reader measured it, and null when that word was not
   * heard as written or carries no such time. `endSec` will not do for the end: it is the last
   * word's middle, and a wait measured from there is longer than the one that was left.
   */
  firstWordSec: number | null;
  lastWordEndSec: number | null;
  /** How many words the line has, and how many of them were heard, as written or by sound. */
  words: number;
  heardWords: number;
  /** The line's words that were not heard, in order. */
  missing: string[];
  /** Those of them that are cast names: nothing like the name was heard. */
  unclearNames: string[];
}

export interface FilmWords {
  lines: FilmLineHeard[];
  /** Sure words that are no line's, where they were heard. */
  unwritten: Array<{ atSec: number | null; text: string }>;
  /** Lines not heard where the script has them, but heard elsewhere. */
  misplaced: Array<{ number: number; atSec: number | null }>;
}

/** A word the recogniser is this sure of is a voice; one word alone has to be surer (as the take's check holds). */
const SURE = .5, SURE_ALONE = .8;
/** One word alone is words nobody wrote only at this many letters: a lone "I" or "a" between two lines is the recogniser, not a voice. */
const LONE_WORD_LETTERS = 3;
/** A line under this share of its words heard was not heard; at it or over, short of a line partly heard, it was barely heard and is worth a listen. */
const BARELY = .25;
/** This many lines in a row with nothing heard are said once: a film of part of a scene leaves the rest of its script unheard. */
const UNHEARD_RUN = 3;
/** Words this far apart are not one run of speech. */
const RUN_GAP_SEC = 1.5;
/** A line not heard in its place is the run heard elsewhere when their letters are this alike. */
const SAME_LINE = .6;
/** The script's words by what was heard is this many cells of comparison at most: a quarter hour of talk, not a feature. */
const MOST_CELLS = 24_000_000;

const milli = (seconds: number) => Math.round(seconds * 1000) / 1000;

/**
 * The script's words in what was heard, as pairs of indices (script, heard): of the readings that
 * hear the most of the script's words in order, the one that leaves the fewest lines half said.
 *
 * The take's `matchedHeard` gives each heard word to the first of its words that will have it.
 * That is right for a take, which is one line, and wrong for a scene, where an earlier line can
 * hold a later line's words. A cut of an arrival was held to its scene (2026-11-27): "Don't say
 * 'Good evening, madam'!" comes before two lines that are each "Good evening.", the film said
 * those two and not the first, and the first took one greeting, the second took the other's at
 * the other's time, and the third read "not heard". Each such reading hears the same four words;
 * the film is the one in which no line is left with two words of its five. Where readings are
 * still level, a heard word goes to the first word that will have it, as in a take.
 */
function matchedInLines(script: ReadonlyArray<{ text: string; at: number }>, heard: readonly string[]): Array<{ line: number; heard: number }> {
  const count = script.length, width = heard.length + 1;
  if (count === 0) return [];
  const first = Uint8Array.from(script, (word, i) => (i === 0 || script[i - 1]!.at !== word.at ? 1 : 0));
  const last = Uint8Array.from(script, (word, i) => (i === count - 1 || script[i + 1]!.at !== word.at ? 1 : 0));
  // One word heard outweighs every line there is to leave half said.
  const worth = script[count - 1]!.at + 2;
  /*
   * How a line stands at one of its words: 0 with every word before it heard (and at its first
   * word), 1 with none of them, 2 with some. For each standing, the most that can still be made
   * of the script from word i and of what was heard from word j is kept a row at a time, from the
   * end; the step that makes it is kept for every cell, two bits a standing: 2 the word is that
   * heard word, 1 the word goes unheard, 0 the heard word is not this line's.
   */
  const unheardTo = (i: number, standing: number) => (first[i] ? 1 : standing === 0 ? 2 : standing);
  const heardTo = (i: number, standing: number) => (first[i] ? 0 : standing === 1 ? 2 : standing);
  // Words as numbers: a scene by a quarter hour of talk is twenty-four million comparisons, three times over.
  const known = new Map<string, number>(), id = (text: string) => known.get(text) ?? (known.set(text, known.size), known.size - 1);
  const wanted = Int32Array.from(script, (word) => id(word.text)), given = Int32Array.from(heard, id);
  const steps = new Uint8Array(count * width);
  let after = new Float64Array(width * 3), here = new Float64Array(width * 3);
  for (let i = count - 1; i >= 0; i--) {
    const ends = last[i] === 1, word = wanted[i]!, row = i * width;
    for (let standing = 0; standing < (first[i] ? 1 : 3); standing++) {
      // A line that ends half said costs one; the next line starts over.
      const dropped = unheardTo(i, standing), kept = heardTo(i, standing), shift = standing * 2;
      const droppedAt = ends ? 0 : dropped, droppedCost = ends && dropped === 2 ? 1 : 0, keptAt = ends ? 0 : kept, keptWorth = worth - (ends && kept === 2 ? 1 : 0);
      for (let j = width - 1; j >= 0; j--) {
        let best = after[j * 3 + droppedAt]! - droppedCost, step = 1;
        if (j < heard.length) {
          const passed = here[(j + 1) * 3 + standing]!;
          if (passed > best) { best = passed; step = 0; }
          if (given[j] === word) {
            const taken = keptWorth + after[(j + 1) * 3 + keptAt]!;
            if (taken >= best) { best = taken; step = 2; }
          }
        }
        here[j * 3 + standing] = best; steps[row + j] = steps[row + j]! | step << shift;
      }
    }
    [after, here] = [here, after];
  }
  const used: Array<{ line: number; heard: number }> = [];
  for (let i = 0, j = 0, standing = 0; i < count && j < heard.length;) {
    const step = (steps[i * width + j]! >> (standing * 2)) & 3;
    if (step === 0) { j++; continue; }
    if (step === 2) used.push({ line: i, heard: j++ });
    standing = last[i] ? 0 : step === 2 ? heardTo(i, standing) : unheardTo(i, standing);
    i++;
  }
  return used;
}

/** Null when the film and the script are together too long to set side by side in one read; name a shorter window. */
export function filmWordsAgainstScript(lines: readonly FilmLine[], heard: readonly HeardWord[], names: ReadonlySet<string> = new Set()): FilmWords | null {
  const script = lines.flatMap((line, at) => spokenWords(line.text).map((text) => ({ text, at })));
  const spoken = heard.flatMap((word) => spokenWords(word.text).map((text) => ({ text, startSec: word.startSec, endSec: word.endSec ?? null, probability: word.probability })));
  if ((script.length + 1) * (spoken.length + 1) > MOST_CELLS) return null;
  const scriptTexts = script.map((word) => word.text), heardTexts = spoken.map((word) => word.text);
  const used = matchedInLines(script, heardTexts), sound = heardBySound(scriptTexts, heardTexts, used);
  const exact = new Map(used.map((pair) => [pair.line, pair.heard])), said = new Set([...exact.keys(), ...sound.line]);

  const result: FilmLineHeard[] = lines.map((line, at) => {
    const own = script.flatMap((word, i) => (word.at === at ? [i] : []));
    /*
     * A word found by sound has a time too: where the heard words it was found in begin. Left out,
     * a name heard in the recogniser's spelling under the line's own shot dropped from the line's
     * span, and a split cut read as a line wholly under the next shot (codex on PR 3333).
     */
    const heardAt = own.flatMap((i) => (exact.has(i) ? [spoken[exact.get(i)!]!] : sound.at.has(i) ? [spoken[sound.at.get(i)!]!] : []))
      .flatMap((word) => (word.startSec === null ? [] : [{ startSec: word.startSec, endSec: word.endSec }]));
    const last = heardAt.reduce<{ startSec: number; endSec: number | null } | null>((latest, word) => (latest === null || word.startSec > latest.startSec ? word : latest), null);
    const missing = own.filter((i) => !said.has(i)).map((i) => script[i]!.text);
    const share = own.length === 0 ? 1 : (own.length - missing.length) / own.length;
    const opens = own.length > 0 && exact.has(own[0]!) ? spoken[exact.get(own[0]!)!]! : null, closes = own.length > 0 && exact.has(own[own.length - 1]!) ? spoken[exact.get(own[own.length - 1]!)!]! : null;
    return { number: line.number, shot: line.shot,
      said: share === 1 ? (own.some((i) => sound.line.has(i)) ? "by-sound" : "as-written") : share >= .6 ? "partly" : "not-heard",
      startSec: last ? milli(Math.min(...heardAt.map((word) => word.startSec))) : null,
      endSec: last ? milli(last.endSec === null || last.endSec < last.startSec ? last.startSec : (last.startSec + last.endSec) / 2) : null,
      firstWordSec: opens === null || opens.startSec === null ? null : milli(opens.startSec),
      lastWordEndSec: closes === null || closes.startSec === null || closes.endSec === null || closes.endSec < closes.startSec ? null : milli(closes.endSec),
      words: own.length, heardWords: own.length - missing.length, missing, unclearNames: [...new Set(missing.filter((word) => names.has(word)))] };
  });

  // What was heard and is no line's, gap by gap between the words heard as written.
  const consumed = new Set([...exact.values(), ...sound.heard]);
  const runs: Array<{ atSec: number | null; text: string }> = [];
  const edges = [{ line: -1, heard: -1 }, ...used, { line: script.length, heard: spoken.length }];
  for (let e = 1; e < edges.length; e++) {
    const from = edges[e - 1]!, to = edges[e]!;
    let missing = 0;
    for (let i = from.line + 1; i < to.line; i++) if (!said.has(i)) missing++;
    const spare = [];
    for (let j = from.heard + 1; j < to.heard; j++) if (!consumed.has(j) && spoken[j]!.probability >= SURE) spare.push(spoken[j]!);
    // Where the line's own words are missing, what was heard there stands in for them, unless far more was said than was missing.
    if (spare.length === 0 || missing > 0 && spare.length <= missing * 2) continue;
    let run: typeof spare = [];
    const close = () => {
      if (run.length >= 2 || run.length === 1 && run[0]!.probability >= SURE_ALONE && run[0]!.text.length >= LONE_WORD_LETTERS) runs.push({ atSec: run[0]!.startSec, text: run.map((word) => word.text).join(" ") });
      run = [];
    };
    for (const word of spare) {
      const last = run[run.length - 1];
      if (last && word.startSec !== null && last.startSec !== null && word.startSec - last.startSec > RUN_GAP_SEC) close();
      run.push(word);
    }
    close();
  }

  // A line not heard where the script has it, and a run heard elsewhere that is its words: the line, out of place.
  const misplaced: FilmWords["misplaced"] = [];
  for (const [at, line] of result.entries()) {
    if (line.said !== "not-heard") continue;
    const letters = spokenWords(lines[at]!.text).join("");
    if (letters.length < 6) continue;
    const found = runs.findIndex((run) => alike(letters, spokenWords(run.text).join("")) >= SAME_LINE);
    if (found < 0) continue;
    misplaced.push({ number: line.number, atSec: runs[found]!.atSec });
    runs.splice(found, 1);
  }
  return { lines: result, unwritten: runs, misplaced };
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60 < 10 ? "0" : "")}${(seconds % 60).toFixed(1)}`;
/** Where something was heard, when its words had times: a stretch read as text alone has none, and the sentence goes without. */
const at = (seconds: number | null) => (seconds === null ? "" : ` at ${clock(seconds)}`);
const quoted = (text: string, most = 48) => `"${text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text}"`;
/** The first few of a line's words that were not heard, and how many more: a long line half heard would list fifty. */
const some = (words: readonly string[], most = 8) => (words.length > most ? `${words.slice(0, most).join(" ")} and ${words.length - most} more` : words.join(" "));
/** A receipt holds a finding of at most this many characters, and one over it refuses the whole review (codex on PR 3333). */
const FINDING_MOST = 300;

/**
 * The film's words as findings, plain sentences each naming its line or its time, in the script's
 * order. `shotAt` says which shot of the cut is on screen at a time, when the cut is known: a line
 * heard wholly under another shot than its own has lost its place in the mix.
 *
 * Tried on a real two-minute cut of the first half of a 46-line scene, the first version said
 * "is not heard" twenty-nine times: once for each of the twenty-five lines the film never
 * reached, and once for a line that was said, of which the recogniser caught eight words in
 * nineteen. So a run of lines with nothing heard is one finding, and a line heard in a quarter
 * of its words or more is barely heard, which is a thing to listen to, not a missing line.
 */
export function filmWordFindings(lines: readonly FilmLine[], words: FilmWords, shotAt?: (seconds: number) => number | null): string[] {
  const findings: string[] = [], text = new Map(lines.map((line) => [line.number, line.text])), moved = new Set(words.misplaced.map((line) => line.number));
  const shots = new Map(lines.map((line) => [line.number, line.shots ?? (line.shot === null ? [] : [line.shot])]));
  const unheard = (line: FilmLineHeard | undefined) => line !== undefined && line.said === "not-heard" && !moved.has(line.number) && line.heardWords < line.words * BARELY;
  for (const line of words.misplaced) findings.push(`Line ${line.number} ${quoted(text.get(line.number) ?? "")} is not heard in its place; words like it are heard${at(line.atSec)}.`);
  for (let i = 0; i < words.lines.length; i++) {
    const line = words.lines[i]!;
    if (unheard(line)) {
      let last = i;
      while (unheard(words.lines[last + 1])) last++;
      if (last - i + 1 >= UNHEARD_RUN) { findings.push(`Lines ${line.number} to ${words.lines[last]!.number} are not heard (${last - i + 1} lines).`); i = last; }
      else findings.push(`Line ${line.number} ${quoted(text.get(line.number) ?? "")} is not heard.`);
      continue;
    }
    if (line.said === "not-heard" && !moved.has(line.number)) findings.push(`Line ${line.number} ${quoted(text.get(line.number) ?? "")} is barely heard${at(line.startSec)}: ${line.heardWords} of its ${line.words} words; listen to it.`);
    else if (line.unclearNames.length > 0) findings.push(`Line ${line.number}: nothing like the name ${some(line.unclearNames)} is heard${line.startSec === null ? "" : ` (the line is at ${clock(line.startSec)})`}; listen to it.`);
    else if (line.said === "partly") findings.push(`Line ${line.number} is partly heard${at(line.startSec)}: not heard, ${some(line.missing)}.`);
    const own = shots.get(line.number) ?? [];
    if (shotAt && own.length > 0 && line.startSec !== null && line.endSec !== null && line.said !== "not-heard") {
      const first = shotAt(line.startSec), last = shotAt(line.endSec);
      // Starting or ending under any of its own shots, or lying between two of them over an insert, is its place.
      if (first !== null && last !== null && !own.includes(first) && !own.includes(last) && (first > Math.max(...own) || last < Math.min(...own))) {
        findings.push(`Line ${line.number} is heard at ${clock(line.startSec)} under shot ${first}, not its own shot ${own[0]}.`);
      }
    }
  }
  for (const run of words.unwritten) findings.push(`Words nobody wrote${at(run.atSec)}: ${quoted(run.text)}.`);
  return findings.map((finding) => (finding.length > FINDING_MOST ? `${finding.slice(0, FINDING_MOST - 1)}…` : finding));
}

/** A reply that starts this long after the line before it ended is a turn to listen to. */
export const TURN_WAIT_SEC = 1.2;

/**
 * Turns (issue 3451): the replies that start more than 1.2 s after the line before them ended, as
 * one finding with their count and the longest wait; null when there is none.
 *
 * A film's chapter of clips made apart and laid back to back played each line inside its own
 * clip, with the clip's lead-in before it and its tail after: two people talking left a second
 * and more of air between every question and its answer, and nothing measured it. A take's check
 * hears one line; the wait is between two.
 *
 * A reply is the next line of the script, by another speaker, in the same scene. Both lines'
 * speakers have to be known, as the script or the shot names them: the same voice going on after
 * a breath is no reply, and whose an unnamed line is is not guessed. The wait runs from the earlier
 * line's last word, where the reader measured its end, to the later line's first: a line whose last
 * word was not heard would be measured from a word before its end, and read as a longer wait than
 * was left. A pause the scene means counts like one it does not, which is why this says listen.
 */
export function filmTurnsFinding(lines: readonly FilmLine[], heard: readonly FilmLineHeard[]): string | null {
  const told = new Map(lines.map((line) => [line.number, line]));
  let count = 0, longest: { waitSec: number; number: number; atSec: number } | null = null;
  for (let i = 1; i < heard.length; i++) {
    const before = heard[i - 1]!, reply = heard[i]!, first = told.get(before.number), second = told.get(reply.number);
    if (!first || !second || reply.number !== before.number + 1 || !first.speaker || !second.speaker || first.speaker === second.speaker || first.scene !== second.scene) continue;
    if (before.lastWordEndSec === null || reply.firstWordSec === null) continue;
    const waitSec = reply.firstWordSec - before.lastWordEndSec;
    if (waitSec <= TURN_WAIT_SEC + 1e-6) continue;
    count++;
    if (longest === null || waitSec > longest.waitSec) longest = { waitSec, number: reply.number, atSec: reply.firstWordSec };
  }
  if (longest === null) return null;
  return `Turns: ${count} ${count === 1 ? "reply starts" : "replies start"} more than ${TURN_WAIT_SEC} s after the line before ${count === 1 ? "it" : "them"} ended; ` +
    `the longest wait is ${longest.waitSec.toFixed(1)} s, before line ${longest.number} at ${clock(longest.atSec)}. Listen to ${count === 1 ? "it" : "them"}.`;
}

/*
 * The lines of a scene's script (issue 3355, SPEC-041). A film script written as prose keeps lines
 * inside its action blocks: `Ife: "Good evening." Her eyes go over him once.` Gold on Gold's holds
 * twenty-four of them beside its forty-six dialogue blocks. Held to its dialogue alone, as a script
 * check outside the Studio held the film's third chapter, every one of them read as words nobody
 * wrote, and Ade's "Good evening." took the greeting inside Tunde's "Don't say 'Good evening,
 * madam'!", which was no line of the script's. So a script's lines are its dialogue blocks and the
 * lines its action blocks quote, in the script's order.
 *
 * A quote is a line when it reads as said: straight after a speech verb (`says "Tunde"`), carried
 * on from a line (`"Oya! Go, go, go," and then, louder, "Don't…"`), or a sentence of its own, one
 * that opens where a sentence does (the block's start, a stop, a colon, a dash, or straight after
 * a line) and closes on its own mark. A quote inside a sentence is a name or a title (`they dance
 * to "Juju"`), and one whose sentence names writing (a text, a message, something typed, a sign,
 * a screen) is read, not heard: neither is a line.
 *
 * Who says a line is the name that introduces it, as a script writes one: `Ife:`, `Ife, a fair
 * imitation:`, `Ade repeats it:`, `Behind him Tunde:`; else the speaker of the line it carries on
 * from. Otherwise the script names nobody, and nobody is guessed: of the four lines Gold on Gold
 * quotes without a name when her friends stand, its shots give two to Ade and two to Ife.
 */

/** A line of a scene's script, and who says it by sheet, where the script names them. */
export interface ScriptLine { text: string; speaker: string | null }
type ScriptBlockLike = { kind: string; text: string; speaker?: string | undefined };
type CastSheet = { id: string; type: string; name: string; shortName?: string | undefined; aliases?: readonly string[] | undefined };
type CastName = { name: string; sheet: string };

/** A sentence's end: its stop, but not an abbreviation's (`Mrs. Adebanjo, kind:`). */
const SENTENCE_END = /(?<!\b(?:Mr|Mrs|Ms|Dr|St))[.!?…]+(?=\s|$)/gu;
/** What a sentence opens after, as a quote does that follows a stop, a colon or a dash. */
const OPENS_AFTER = /[.!?…:—–-]$/u;
/** What a quote that is a sentence of its own closes on: a stop, or a line that runs on or breaks off. */
const CLOSES_ON = /[.,!?…—–-]$/u;
/**
 * Writing named in a quote's sentence: what it quotes is read on a phone, a page or a wall, and not
 * heard. What is `on his phone` is a text; someone `on the phone` is a call, and speaks.
 */
const WRITING = /\b(?:texts?|texted|messages?|typ(?:es|ed|ing)|writ(?:es|ing|ten)|wrote|comment|captions?|signs?|screens?|on\s+(?:his|her|their|my|your)\s+phone)\b/iu;
/** A verb a line comes straight after. Not "calls", which names more often than it speaks, nor "sings": a song's words are no line. */
const SAYS = /\b(?:say|says|said|ask|asks|asked|repl(?:y|ies|ied)|answer(?:s|ed)?|whisper(?:s|ed)?|shout(?:s|ed)?|yell(?:s|ed)?|cr(?:y|ies|ied)|mutter(?:s|ed)?|murmur(?:s|ed)?)[\s,]*$/iu;
/** What carries one line on into the next quote, with no stop between: `, and then, louder,`. */
const CARRIES = /^(?:,\s*)?(?:and(?:\s+then)?|then)\b[^.!?…]*$/iu;
/** A name after one of these is spoken to or of, not speaking: `Then, quietly, to Ife:`. */
const NOT_THE_SPEAKER = new Set(["about", "after", "against", "along", "among", "around", "as", "at", "before", "behind", "beside", "between", "by",
  "for", "from", "into", "like", "near", "of", "on", "onto", "over", "past", "round", "than", "through", "to", "toward", "towards", "under", "with"]);

/**
 * The names a script calls the cast by, longest first, each with its capitals: a character's name,
 * short name, the nickname its name quotes (`Ade` of `Adeyemi "Ade" Akinola`), its aliases, and the
 * first word of its name where that word is a name (`Bray` of `Bray Half-Hitch`, never `The` or
 * `Mrs.`), since that is how a script writes a speaker. A name two characters share names neither.
 */
function castNamesBySheet(sheets: readonly CastSheet[]): CastName[] {
  const owners = new Map<string, Set<string>>();
  for (const sheet of sheets) {
    if (sheet.type !== "character") continue;
    const first = sheet.name.trim().split(/\s+/)[0] ?? "";
    for (const form of [sheet.name, sheet.shortName ?? "", quotedNickname(sheet.name) ?? "", ...(sheet.aliases ?? []), spokenWords(first).some((word) => NOT_A_NAME.has(word)) ? "" : first]) {
      const name = form.trim().replace(/\s+/g, " ");
      if (/^\p{Lu}/u.test(name)) owners.set(name, (owners.get(name) ?? new Set<string>()).add(sheet.id));
    }
  }
  return [...owners].flatMap(([name, ids]) => (ids.size === 1 ? [{ name, sheet: [...ids][0]! }] : [])).sort((a, b) => b.name.length - a.name.length);
}

/**
 * The character an introduction names as speaking: the name it opens with (`Ife, a fair
 * imitation`, `Ade repeats it`), or before a colon the name it ends on (`Behind him Tunde`), unless
 * a word like "to" puts that name at the other end of the line.
 */
function speakerIn(introduction: string, cast: readonly CastName[], endsOnName: boolean): string | null {
  for (const { name, sheet } of cast) {
    // `Ade's phone` is not Ade speaking, and `Adeyemi` is not `Ade`.
    if (introduction.startsWith(name) && !/^(?:[\p{L}\p{N}]|['’]s\b)/u.test(introduction.slice(name.length))) return sheet;
  }
  if (!endsOnName) return null;
  for (const { name, sheet } of cast) {
    const before = introduction.slice(0, introduction.length - name.length);
    if (!introduction.endsWith(name) || /[\p{L}\p{N}'’-]$/u.test(before)) continue;
    const word = /(\p{L}+)\P{L}*$/u.exec(before)?.[1]?.toLowerCase();
    if (word === undefined || !NOT_THE_SPEAKER.has(word)) return sheet;
  }
  return null;
}

/** The lines an action block quotes, in its order. */
function actionLines(text: string, cast: readonly CastName[]): ScriptLine[] {
  const lines: ScriptLine[] = [];
  // Where the quote before ended, whether there was one, and whether it was a line.
  let after = 0, quoted = false, followsLine = false;
  for (const span of quoteSpans(text)) {
    const gap = text.slice(after, span.start).trimEnd(), between = gap.trim();
    // A quote left open runs to the block's end, with no closing mark to leave out.
    const shut = span.end - 1 > span.start && /["”»’]/u.test(text[span.end - 1]!);
    const words = text.slice(span.start + 1, shut ? span.end - 1 : span.end).trim();
    // The quote's own sentence up to it, where its speaker is named or writing is.
    let from = 0;
    for (const stop of gap.matchAll(SENTENCE_END)) from = stop.index + stop[0].length;
    const introduction = gap.slice(from).trim(), colon = introduction.endsWith(":"), says = SAYS.test(gap);
    const previous = followsLine ? lines[lines.length - 1] ?? null : null;
    // The line this quote carries on from, with nothing but a joining "and then" between them.
    const carried = previous !== null && CARRIES.test(between) ? previous : null;
    const opens = between === "" ? !quoted || previous !== null : OPENS_AFTER.test(gap);
    const closes = CLOSES_ON.test(words.replace(/[\s'’‘"“”«»]+$/u, ""));
    after = span.end; quoted = true; followsLine = false;
    if (spokenWords(words).length === 0 || WRITING.test(introduction) || !(says || carried !== null || opens && closes)) continue;
    const named = colon || says ? speakerIn(introduction.replace(/[\s:,]+$/u, ""), cast, colon) : null;
    lines.push({ text: words, speaker: named ?? carried?.speaker ?? null });
    followsLine = true;
  }
  return lines;
}

/** A scene's lines in its script's order: its dialogue blocks, and the lines its action blocks quote. */
export function scriptLines(blocks: readonly ScriptBlockLike[], sheets: readonly CastSheet[]): ScriptLine[] {
  const cast = castNamesBySheet(sheets);
  return blocks.flatMap((block) => (!block.text.trim() ? [] : block.kind === "dialogue" ? [{ text: block.text, speaker: block.speaker ?? null }]
    : block.kind === "action" ? actionLines(block.text, cast) : []));
}
