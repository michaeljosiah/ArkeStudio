import { z } from "zod";

/*
 * The checks after a dub (design turn 294, rule 9; SPEC-036 R-55). Once the dub is split into its
 * voices, effects and room (R-54), each cue is judged against the lane that should carry it, on this
 * machine and at no cost:
 * - each line is heard where it is timed, in its speaker's voice by pitch, and with its words when
 *   the Studio has a local transcriber;
 * - each effect sounds within three frames of its cue, or is said to be so many frames off;
 * - the room sounds;
 * - nothing is heard that no cue asked for: a voice where no line is, a sharp sound where no effect is.
 * A cue that was heard is ticked on the board, and an effect off its cue says by how much.
 *
 * The judging is here, apart from the measuring, so it is the same rule wherever it runs and is
 * tested on numbers rather than on sound.
 */

/** How far an effect may sound from its cue and still be on it (rule 9). */
export const DUB_CHECK_FRAMES = 3;
/** How far either side of its cue an effect's sound is looked for; past this it was not heard. */
export const DUB_CHECK_REACH_SEC = 1;

export const DubCheckLineSchema = z.object({
  /** The line's key on the board. */
  key: z.string().min(1).max(200),
  heard: z.boolean(),
  words: z.enum(["right", "wrong", "unchecked"]),
  voice: z.enum(["right", "wrong", "unchecked"]),
  /** What the transcriber heard there, when the words are wrong. */
  said: z.string().max(400).optional(),
}).strict();
export type DubCheckLine = z.infer<typeof DubCheckLineSchema>;

export const DubCheckEffectSchema = z.object({
  spotId: z.string().min(1).max(80),
  heard: z.boolean(),
  /** Frames from the cue to the sound: positive late, negative early. Null when nothing was heard near it. */
  offsetFrames: z.number().int().min(-240).max(240).nullable(),
  /** How far its piece was moved on the Cut to bring it there: negative earlier. Absent where it plays where the dub put it. */
  movedFrames: z.number().int().min(-1_000_000).max(1_000_000).optional(),
}).strict();
export type DubCheckEffect = z.infer<typeof DubCheckEffectSchema>;

export const DubCheckSchema = z.object({
  lines: z.array(DubCheckLineSchema).max(400),
  effects: z.array(DubCheckEffectSchema).max(400),
  /** The room's beds, heard or not, by spot. */
  room: z.array(z.object({ spotId: z.string().min(1).max(80), heard: z.boolean() }).strict()).max(40),
  /** What was heard that no cue asked for, in seconds on the scene's clock. */
  unasked: z.array(z.object({ lane: z.enum(["voices", "effects"]), atSec: z.number().min(0) }).strict()).max(40),
  /** Whether the words were checked at all: false where the Studio has no local transcriber. */
  wordsChecked: z.boolean(),
  /**
   * Each lane's sound as the board draws it under its cues (294d): a level every `stepSec` from the
   * scene's first frame, 0 for silence (−60 dBFS and under) to 1 for full scale. The voices lane is one
   * lane, drawn under each speaker where their lines are.
   */
  levels: z.object({ stepSec: z.number().positive(),
    voices: z.array(z.number().min(0).max(1)).max(20_000).optional(),
    effects: z.array(z.number().min(0).max(1)).max(20_000).optional(),
    room: z.array(z.number().min(0).max(1)).max(20_000).optional() }).strict().optional(),
}).strict();

/** How finely a lane's sound is drawn: a level every tenth of a second, as 294d draws it. */
export const DUB_LEVEL_STEP_SEC = 0.1;
/** A level as the board draws it: silence at −60 dBFS and under, full scale at 0. */
export const dubLevel = (dbfs: number) => Math.round(Math.min(1, Math.max(0, (dbfs + 60) / 60)) * 1000) / 1000;
export type DubCheck = z.infer<typeof DubCheckSchema>;

/** The cues checked and how many were heard as asked: a line in its voice with its words, an effect on its frame, the room. */
export function dubCheckCount(check: DubCheck): { heard: number; cues: number } {
  const lines = check.lines.filter(line => line.heard && line.voice !== "wrong" && line.words !== "wrong").length;
  const effects = check.effects.filter(effect => effect.heard && effect.offsetFrames !== null && Math.abs(effect.offsetFrames) <= DUB_CHECK_FRAMES).length;
  const room = check.room.filter(bed => bed.heard).length;
  return { heard: lines + effects + room, cues: check.lines.length + check.effects.length + check.room.length };
}

/**
 * The onsets in an onset curve: each local peak that stands above the curve's own level by a margin,
 * one per stretch of `gapSec`, with its strength. The level is the curve's median and its spread the
 * median distance from it, so a busy stem and a sparse one are each judged against themselves. A
 * peak must also rise a tenth as far as the strongest does, or a quiet stem's ripple would count as
 * a sound wherever its spread is near nothing.
 */
export function onsetsOf(curve: ArrayLike<number>, hopSec: number, gapSec = 0.08): Array<{ sec: number; strength: number }> {
  const values = Array.from(curve);
  if (values.length < 3) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const spread = values.map(value => Math.abs(value - median)).sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const threshold = median + Math.max(spread * 6, (sorted.at(-1)! - median) * 0.1, 1e-6);
  const onsets: Array<{ sec: number; strength: number }> = [];
  for (let i = 1; i < values.length - 1; i++) {
    const value = values[i]!;
    if (value < threshold || value < values[i - 1]! || value < values[i + 1]!) continue;
    const sec = i * hopSec, last = onsets.at(-1);
    if (last !== undefined && sec - last.sec < gapSec) {
      if (value > last.strength) onsets[onsets.length - 1] = { sec, strength: value };
      continue;
    }
    onsets.push({ sec, strength: value });
  }
  return onsets;
}

/**
 * An effect against the onsets of the effects heard: the strongest within reach of its cue is taken
 * as its sound, so a footstep near a slammed door is not mistaken for the door. Heard on its cue when
 * within three frames; off it by so many frames otherwise; not heard when nothing sounds within reach.
 */
export function judgeEffect(cueSec: number, onsets: ReadonlyArray<{ sec: number; strength: number }>, frameRate: number,
  reachSec = DUB_CHECK_REACH_SEC): { heard: boolean; offsetFrames: number | null; sound: { sec: number; strength: number } | null } {
  const near = onsets.filter(onset => Math.abs(onset.sec - cueSec) <= reachSec);
  if (near.length === 0) return { heard: false, offsetFrames: null, sound: null };
  const sound = near.reduce((best, onset) => onset.strength > best.strength ? onset : best);
  return { heard: true, offsetFrames: Math.round((sound.sec - cueSec) * frameRate), sound };
}

/**
 * A text's words, in any script: letters and numbers of every alphabet are kept and marks dropped, so a
 * Yoruba name's tone marks are not words. A script written without spaces (Chinese, Japanese) is read
 * a character at a time, since it has no other word to compare (codex on PR 3775).
 */
const wordsOf = (text: string) => text.toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "")
  .replace(/[^\p{L}\p{N}' ]+/gu, " ").split(/\s+/).map(word => word.replace(/^'+|'+$/g, "")).filter(word => word !== "")
  .flatMap(word => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word) ? [...word] : [word]);

/**
 * The line's words against what was heard, as a bag: at least four in five of the line's words are
 * heard. A transcriber drops and mishears a word in an otherwise right line (the film's checks of
 * 14 December 2026), so one word missing is not a wrong line; a line the dub never said, or said as
 * something else, is. A line with no word to compare (only a pause or a mark) cannot be checked: null,
 * never passed.
 */
export function wordsMatch(line: string, heard: string): boolean | null {
  const asked = wordsOf(line), said = wordsOf(heard);
  if (asked.length === 0) return null;
  const pool = new Map<string, number>();
  for (const word of said) pool.set(word, (pool.get(word) ?? 0) + 1);
  let found = 0;
  for (const word of asked) {
    const left = pool.get(word) ?? 0;
    if (left > 0) { found++; pool.set(word, left - 1); }
  }
  return found / asked.length >= 0.8;
}

/**
 * A line's voice against its speaker's sample, by median pitch: within a fifth either way it is theirs.
 * The film's dubs put Ade at 84–98 Hz and Ife at 159–205 Hz, so the band tells a man from a woman, and
 * one speaker's voice given to another, without claiming to tell two voices of one register apart.
 */
export function voiceMatches(medianHz: number, referenceHz: number): boolean {
  return medianHz >= referenceHz * 0.8 && medianHz <= referenceHz * 1.25;
}
