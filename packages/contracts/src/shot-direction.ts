import type { ScoreBeatChange, ScoreLine } from "./arke-score.js";
import type { ClockLine } from "./score-clock.js";
import { cutFrames } from "./dialogue-timing.js";
import type { ScoreLock, ScorePatch, ScoreStaves } from "./score-record.js";

/*
 * A shot's Direction (design turn 292g, epic 3511 slice 4): the story editor writing the shot in the
 * Score's form. It is a document over the Score, never a second record: each line the shot plays is
 * a heading and its words, and under it a bullet a stave (`- **Body** …`). What is typed back is read
 * against the same lines in the same order and becomes one `set-score` patch, so a stave written on
 * a shot's page is the beat's stave on the scene's.
 *
 * The words of a line are the script's and are not changed here: a line's heading and words are
 * shown so the staves have something to sit under, and a document whose lines no longer match the
 * shot's is not read back at all, rather than read onto the wrong line.
 */

/** The staves a Direction writes, in the order its `/` menu offers them. */
export const DIRECTION_STAVES = ["Playing", "Body", "Eyes", "Listener", "Pause", "Lock", "Not"] as const;
export type DirectionStave = (typeof DIRECTION_STAVES)[number];

const STAVE_FIELD = { Playing: "playing", Body: "body", Eyes: "eyes", Listener: "listener" } as const;

const seconds = (sec: number) => `${Math.round(sec * 10) / 10} s`;

/** Show a recording on the Cut, even when it starts before this shot. */
export function directionHeading(line: ScoreLine, span: ClockLine | undefined, nameOf: (id: string) => string, onScreen: (id: string) => boolean): string {
  const when = span === undefined ? "" : span.cutFrames ? ` · ${cutFrames(span.cutFrames)}`
    : line.kind === "dialogue" ? ` · Rehearsal · ${seconds(span.start)}`
    : span.end - span.start >= 1 ? ` · ${Math.round(span.start * 10) / 10}–${seconds(span.end)}` : ` · ${seconds(span.start)}`;
  if (line.kind === "action" || line.speaker === undefined) return `Action${when}`;
  return `${nameOf(line.speaker).toUpperCase()}${onScreen(line.speaker) ? "" : " · off screen"}${when}`;
}

/** A stave's words on one line: a document's bullet cannot hold a line break. */
const oneLine = (text: string) => text.replace(/\s*\n+\s*/g, " ").trim();

/** The shot's Direction as markdown: its lines in order, each with its staves. */
export function directionMarkdown(input: {
  lines: readonly ScoreLine[];
  spans: readonly ClockLine[];
  nameOf: (sheetId: string) => string;
  onScreen: (sheetId: string) => boolean;
}): string {
  const spanOf = new Map(input.spans.map((span) => [span.key, span]));
  return input.lines.map((line) => {
    const staves = line.staves ?? {};
    const bullets = [
      ...(line.kind === "dialogue" && staves.playing !== undefined ? [`- **Playing** ${oneLine(staves.playing)}`] : []),
      ...(staves.body === undefined ? [] : [`- **Body** ${oneLine(staves.body)}`]),
      ...(staves.eyes === undefined ? [] : [`- **Eyes** ${oneLine(staves.eyes)}`]),
      ...(staves.listener === undefined ? [] : [`- **Listener** ${oneLine(staves.listener)}`]),
      ...(staves.pauseSec === undefined || staves.pauseSec === 0 ? [] : [`- **Pause** ${seconds(staves.pauseSec)}`]),
    ];
    const words = oneLine(line.text);
    return [`### ${directionHeading(line, spanOf.get(line.key), input.nameOf, input.onScreen)}`, line.kind === "dialogue" ? `**${words}**` : `*${words}*`, ...(bullets.length === 0 ? [] : ["", ...bullets])].join("\n");
  }).join("\n\n");
}

/** What a Direction document says, line by line, as it was typed. */
export interface ReadDirection {
  staves: Array<Partial<Record<"playing" | "body" | "eyes" | "listener", string>> & { pauseSec?: number }>;
  locks: string[];
  nots: string[];
}

/**
 * A stave's bullet: its label set in bold (`- **Body** …`), as the `/` menu writes it, or followed by a
 * mark (`- Body: …`). A bare word is the person's own note: `- Bodyguard at the door` is no Body, and
 * `- Nothing passes` no Not (codex on PR 3520).
 */
const LABELS = "Playing|Body|Eyes|Listener|Pause|Lock|Not";
const BULLET = new RegExp(`^\\s*[-*+]\\s+(?:(?:\\*\\*|__)\\s*(${LABELS})\\s*[:·—-]?\\s*(?:\\*\\*|__)\\s*[:·—-]?|(${LABELS})\\s*[:·—-])\\s*(.*)$`, "i");
const canonical = (label: string): DirectionStave => DIRECTION_STAVES.find((stave) => stave.toLowerCase() === label.toLowerCase())!;

/** A line's words as compared: letters and numbers alone, so the editor's escapes and marks do not count. */
const compared = (text: string) => text.replace(/\\(.)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Read a Direction back: its `###` sections in order, one a line, each section's stave bullets.
 * Null where the sections no longer match the shot's lines one for one, so nothing is read onto
 * the wrong line: given the lines' words, each section's own words must be its line's, so two lines
 * cut and pasted into each other's places are refused rather than given each other's staves (codex
 * on PR 3520). A bullet that names no stave is the person's own note and is left alone.
 */
export function readDirection(markdown: string, lines: number | readonly string[]): ReadDirection | null {
  const sections = markdown.replace(/\r\n/g, "\n").split(/^###\s+/m).slice(1);
  if (sections.length !== (typeof lines === "number" ? lines : lines.length)) return null;
  if (typeof lines !== "number") {
    const matches = sections.every((section, index) => {
      // The section's words: the first line under its heading that is not a stave or a note.
      const words = section.split("\n").slice(1).find((row) => row.trim() !== "" && !/^\s*[-*+]\s/.test(row));
      return words !== undefined && compared(words) === compared(lines[index]!);
    });
    if (!matches) return null;
  }
  const read: ReadDirection = { staves: [], locks: [], nots: [] };
  for (const section of sections) {
    const staves: ReadDirection["staves"][number] = {};
    for (const raw of section.split("\n")) {
      const match = BULLET.exec(raw);
      if (match === null) continue;
      const stave = canonical((match[1] ?? match[2])!);
      const text = match[3]!.replace(/\\([*_[\]()#`>~-])/g, "$1").trim();
      if (text === "") continue;
      if (stave === "Pause") {
        const sec = Number.parseFloat(text.replace(",", "."));
        if (Number.isFinite(sec) && sec >= 0 && sec <= 60) staves.pauseSec = sec;
      } else if (stave === "Lock") read.locks.push(text);
      else if (stave === "Not") read.nots.push(text);
      else {
        const field = STAVE_FIELD[stave];
        staves[field] = staves[field] === undefined ? text : `${staves[field]}; ${text}`;
      }
    }
    read.staves.push(staves);
  }
  return read;
}

/**
 * The patch a Direction typed back makes to the Score: each line's staves set where they changed
 * and cleared where their bullet went, a lock written under a line added to the scene's locks, and
 * a not to the beat's. Null when nothing changed.
 */
export function directionPatch(input: {
  read: ReadDirection;
  lines: readonly ScoreLine[];
  locks: readonly ScoreLock[];
  /** The shot's beat: its nots, and the patch that writes a change on it (`scoreBeatPatch`). */
  beat: { nots: readonly string[]; write: (change: ScoreBeatChange) => ScorePatch | null } | undefined;
}): ScorePatch | null {
  const lines: NonNullable<ScorePatch["lines"]> = {};
  input.lines.forEach((line, index) => {
    if (line.blockId === undefined) return;
    const typed = input.read.staves[index] ?? {};
    const was: ScoreStaves = line.staves ?? {};
    const change: Record<string, string | number | null> = {};
    for (const field of ["playing", "body", "eyes", "listener"] as const) {
      if (field === "playing" && line.kind !== "dialogue") continue;
      const now = typed[field];
      if (now === undefined && was[field] !== undefined) change[field] = null;
      else if (now !== undefined && now !== oneLine(was[field] ?? "")) change[field] = now;
    }
    const pause = typed.pauseSec;
    if (pause === undefined && was.pauseSec !== undefined && was.pauseSec !== 0) change.pauseSec = null;
    else if (pause !== undefined && pause !== was.pauseSec) change.pauseSec = pause;
    if (Object.keys(change).length > 0) lines[line.blockId] = change;
  });
  const patch: ScorePatch = {};
  if (Object.keys(lines).length > 0) patch.lines = lines as ScorePatch["lines"];
  const newLocks = input.read.locks.filter((text) => !input.locks.some((lock) => lock.text === text));
  if (newLocks.length > 0) patch.locks = [...input.locks, ...newLocks.map((text) => ({ kind: "other" as const, text }))];
  const newNots = input.read.nots.filter((text) => !(input.beat?.nots ?? []).includes(text));
  if (newNots.length > 0 && input.beat !== undefined) {
    const beats = input.beat.write({ nots: [...input.beat.nots, ...newNots] })?.beats;
    if (beats !== undefined) patch.beats = beats;
  }
  return Object.keys(patch).length === 0 ? null : patch;
}
