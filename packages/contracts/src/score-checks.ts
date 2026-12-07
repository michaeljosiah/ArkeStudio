import type { ScoreLine } from "./arke-score.js";
import type { ScoreLock, ScoreTempo } from "./score-record.js";

/*
 * The checks before a shot that read its Score (design turn 291 rule 14, epic 3511 slice 7): every
 * line the shot plays has a playing and a body, its beat has a turn, an intimate or tense beat names
 * every look in it, and none of the shot's words contradicts a lock. A failure is named by the stave
 * it broke. Only a scene with a Score is asked them: a scene before it has nothing to be held to.
 *
 * Every one of these was a fault on the night of a feature's second chapter, caught by watching
 * after the credits were spent: lines played as sound bites with nothing said of how; a beat of
 * seduction played as a stare; a camera sweep at the head of a take read as the parked car driving
 * off; a light that changed under people who had not moved.
 */

/** What of a scene's Score a shot is held to before it is made. */
export interface ShotScoreAsk {
  /** The lines the shot plays, with their staves (`takeLines`). */
  lines: readonly ScoreLine[];
  /** The beat the shot is in, where the Score records it. */
  beat?: { turn?: string | undefined; feel?: string | undefined; tempo?: ScoreTempo | undefined } | undefined;
  locks: readonly ScoreLock[];
  /** The camera's move as the shot is made, where its framing, set-up or scene names one. */
  movement?: string | undefined;
}

export type ScoreCheckId = "staves" | "turn" | "looks" | "lock";

export interface ScoreCheck {
  id: ScoreCheckId;
  result: "pass" | "fix";
  says: string;
  soft?: true;
}

/** A feel that asks for every look to be named: a held look reads as a stare, a look given once as intent. */
const INTIMATE = /\b(intima\w*|tens(e|ion)|seduc\w*|desire|held breath|breath|longing|close(ness)?|danger|threat|dread|fear|flirt\w*|kiss\w*|touch\w*|charged)\b/i;

/**
 * Words that move what a still lock holds: the car that drives off, the road that slides past. A drive
 * is only one that moves: this holds the paid press, and "the drive home" said in a parked car is not.
 */
const MOVES = /\b(drives? (off|away|on|past|through)|driving (off|away|along|down|through|past)|drove (off|away|on)|pulls? (away|out|off)|pulling (away|out|off)|speeds? (off|away)|accelerat\w*|swerv\w*|on the move|passing (cars?|traffic|headlights)|traffic (passes|passing|goes by)|(road|street|trees|houses|lamps?) (slides?|sliding|rushes|rushing|stream\w*|go(es)?) (past|by)|moving (car|vehicle))\b/i;
/** A move of the camera that reads as the world moving where it should hold. */
const SWEEPS = /\b(sweep\w*|whip[- ]?pan\w*|swoop\w*|crane\w*|fly[- ]?through|tracking past|orbit\w*)\b/i;
/** Words that change what a light lock holds. */
const LIGHT_CHANGES = /\b(flicker\w*|strob\w*|(light|lights|lamp|lamps) (change|changes|changing|dims?|dimming|go(es)? (out|off|on)|cuts? out|fades?)|goes dark|plunged into darkness)\b/i;

const quote = (match: RegExpExecArray | null) => (match === null ? "" : `"${match[0].toLowerCase()}"`);

/** Words that turn what follows them around: "the light never flickers", "he does not pull away". */
const NEGATED = /\b(not|never|no|nothing|without|won't|doesn't|don't|isn't|didn't|nor)\b[^.;:!?]*$/i;

/**
 * The first match in `text` that is enacted, not denied: a match whose own clause says not, never or
 * without before it is the lock kept, not broken (codex on PR 3529).
 */
function enacted(pattern: RegExp, text: string): RegExpExecArray | null {
  const global = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  for (const match of text.matchAll(global)) {
    const before = text.slice(Math.max(0, match.index - 60), match.index);
    if (!NEGATED.test(before)) return match as unknown as RegExpExecArray;
  }
  return null;
}

/** The Score's items before a shot is made, from its lines, its beat, its locks and its own words. */
export function scoreBeforeChecks(ask: ShotScoreAsk, shotWords: { description: string; camera?: string | undefined; performance?: string | undefined }): ScoreCheck[] {
  const items: ScoreCheck[] = [];
  if (ask.lines.length > 0) {
    // Each spoken line actioned and blocked; each action blocked. Said, not held: a Score is
    // written a beat at a time, and the shot can still be made from what it says.
    const missing = ask.lines.flatMap((line, index) => {
      const lacking = [
        ...(line.kind === "dialogue" && line.staves?.playing === undefined ? ["playing"] : []),
        ...(line.staves?.body === undefined ? ["body"] : []),
      ];
      return lacking.length === 0 ? [] : [`line ${index + 1} has no ${lacking.join(" or ")}`];
    });
    items.push(missing.length === 0 ? { id: "staves", result: "pass", says: "every line played" } : { id: "staves", result: "fix", says: missing.slice(0, 2).join("; "), soft: true });
  }
  if (ask.beat !== undefined) {
    items.push(ask.beat.turn === undefined || ask.beat.turn.trim() === ""
      ? { id: "turn", result: "fix", says: "the beat has no turn", soft: true }
      : { id: "turn", result: "pass", says: ask.beat.turn.trim() });
    const intimate = INTIMATE.test(ask.beat.feel ?? "") || ask.beat.tempo === "held";
    if (intimate && ask.lines.length > 0) {
      const unnamed = ask.lines.flatMap((line, index) => (line.staves?.eyes === undefined && (line.staves?.looks?.length ?? 0) === 0 ? [index + 1] : []));
      items.push(unnamed.length === 0
        ? { id: "looks", result: "pass", says: "every look named" }
        : { id: "looks", result: "fix", says: `${unnamed.length === 1 ? "line" : "lines"} ${unnamed.join(", ")} name${unnamed.length === 1 ? "s" : ""} no look`, soft: true });
    }
  }
  // A lock the shot's own words break holds the press: a model plays the words over the lock.
  const still = ask.locks.filter((lock) => lock.kind === "still"), light = ask.locks.filter((lock) => lock.kind === "light");
  if (still.length > 0 || light.length > 0) {
    // What the shot enacts: its words, its actions and how each line is played; never the words a
    // person says, which can tell of a drive or a flicker that does not happen here (codex on PR 3529).
    const text = [shotWords.description, shotWords.performance ?? "", ...ask.lines.flatMap((line) => [line.kind === "dialogue" ? "" : line.text, line.staves?.body ?? ""])].join("\n");
    const moves = still.length > 0 ? enacted(MOVES, text) : null;
    // The camera as the shot is made: its words and its move, wherever the move is written.
    const sweeps = still.length > 0 ? enacted(SWEEPS, [shotWords.camera ?? "", ask.movement ?? ""].join("\n")) : null;
    const changes = light.length > 0 ? enacted(LIGHT_CHANGES, text) : null;
    const broken = moves !== null ? `${quote(moves)} against "${still[0]!.text}"`
      : sweeps !== null ? `camera ${quote(sweeps)} against "${still[0]!.text}"`
      : changes !== null ? `${quote(changes)} against "${light[0]!.text}"` : null;
    items.push(broken === null ? { id: "lock", result: "pass", says: "every lock holds" } : { id: "lock", result: "fix", says: broken.length > 120 ? `${broken.slice(0, 117)}…` : broken });
  }
  return items;
}
