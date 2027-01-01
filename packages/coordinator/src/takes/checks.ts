import { readFile } from "node:fs/promises";
import {
  currentTakeChecks, orderedShots, referenceAudioMediaPath, sceneUnderLook, segmentPlanEdges, shotCast, takeCheckSource, takeChecksOwed, takeIsCheckable, TAKE_CHECKS, TakeChecksRecordSchema,
  matchedHeard, MEASURED_WORD_TIMING_ENGINE, ReturnSpeechSchema, returnSpeechWindow, spokenWords, TopviewDecisionSchema, type AcousticWord, type AgentMediaInventory, type CharacterAudioPlan, type ProductionBundle, type SceneRecord,
  type Shot, type Take, type TakeCheck, type TakeCheckId, type TakeCheckSkip, type TakeChecksRecord,
} from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { findCuts } from "../media/contact-sheet.js";
import { findDissolves, outsideDissolves, placeDissolve } from "../media/dissolves.js";
import { frameMotion, measureSoundtrackSync } from "../media/measure-sync.js";
import { recognizeAgentSpeech, type AgentSpeechReader } from "../media/agent-speech.js";
import { voicedStretches } from "../media/speech-stretches.js";
import { readSpeechWav } from "../audio/speech-wav.js";
import { repeatedSpeech } from "../audio/transcript-comparison.js";
import { audioWorldPath } from "../audio/storage.js";
import { appendFlushed } from "../flushed-append.js";
import { withContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { tryWorkingReturn } from "../productions/working-return.js";

/*
 * The checks after a take comes back (design turns 287 and 288c). Gold on Gold's first Wan pass
 * was watched shot by shot and still went out with a dissolve inside take 69, voices nobody wrote
 * near the ends of 69 and 72, and fifty takes that drifted and never breathed in a film meant to
 * be handheld. Each of those is a number. Here they are measured the same way every time a take
 * lands: once, from one decode of its picture and one of its sound, with nothing sent anywhere
 * (speech is the local Voxa seam Arke's transcribe_audio uses, and nothing else).
 */

type Stream = AgentMediaInventory["streams"][number];
const round1 = (value: number) => Math.round(value * 10) / 10;
const sec = (value: number) => `${round1(value).toFixed(1)} s`;

/** The picture is read ten times a second; a take longer than a minute is read for its first minute. */
const FPS = 10, EDGE = 256, MAX_SEC = 60;

// ---------- Words ----------

export { spokenWords, matchedHeard } from "@arke-studio/contracts";

/** A word the recogniser is this sure of is a voice; below it, a breath or the room can read as one. */
const SURE = .5;
/**
 * One word alone has to be surer than two together. Two was the rule, and it let a take's single
 * invented word through: a "Hmm?" after a line, the stub of a word begun before a cut. One unsure
 * word is still a breath.
 */
const SURE_ALONE = .8;
/**
 * A line's one unmatched word and the little heard in its place are one sound when their
 * spellings are this alike: "boot" and "boat", "Oya" and "Oh yeah".
 */
const ALIKE = .5;
/**
 * A word looked for inside a longer run of heard letters has to be more alike than that, or it is
 * found by chance: "Tunde" in "Tundi", "Adeyemi" in "the Yemi", never "Tunde" in "fortune".
 */
const ALIKE_IN_A_RUN = .65;
/** A word shorter than this has no sound of its own to find: an "a" is inside every "bag". */
const SHORTEST_BY_SOUND = 3;
/** A word this short is found in a run only one letter off and about its own length: two letters of four are everywhere. */
const SHORT_WORD = 4;
/** How many letters past the word before it a word is looked for: a few misheard or invented words' worth. */
const SOUND_REACH = 80;

/** The edits (a letter added, dropped or changed) that turn one run of letters into another. */
function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** How alike two runs of letters are, 0 to 1: one less their edits over the longer's length. */
export function alike(a: string, b: string): number {
  return a.length === 0 || b.length === 0 ? 0 : 1 - edits(a, b) / Math.max(a.length, b.length);
}

/**
 * The line's words the recogniser spelled another way. It knows English words, so a name or a word
 * of another language comes back as the English it sounds like, split where it likes: "Adeyemi
 * Akinola" as "the Yemi Aki Nola". Word for word nothing matches, and a line passed or failed on
 * its other words alone: a take that said the name wrong passed at thirteen words of sixteen.
 * So where the line's words went unmatched, the heard words in the same gap are read as one run
 * of letters. One unmatched word with little heard in its place is set against all of it. In a
 * longer gap each of the line's words is looked for in the run, in order: a stretch of letters
 * about the word's length and alike enough is the word, and the heard words those letters came
 * from are the line's. A word with no such stretch was not heard.
 *
 * Each word has to be found for itself. Setting a whole gap against a whole run let one long word
 * carry a name that was never said: "Tunde, congratulations!" heard as "congratulation" was alike
 * enough, and the name passed (codex on PR 3327). And each word is looked for only a little way
 * past the one before it, so a long take whose words match nothing costs a little, not the
 * fourteen seconds a hundred such words took when every run was tried against every run.
 */
export function heardBySound(line: readonly string[], heard: readonly string[], used: ReadonlyArray<{ line: number; heard: number }>): { line: Set<number>; heard: Set<number>; at: Map<number, number> } {
  // `at` is where each word found by sound begins: the first heard word it was found in, for a caller that needs its time.
  const found = { line: new Set<number>(), heard: new Set<number>(), at: new Map<number, number>() };
  const edges = [{ line: -1, heard: -1 }, ...used, { line: line.length, heard: heard.length }];
  for (let e = 1; e < edges.length; e++) {
    const from = edges[e - 1]!, to = edges[e]!;
    if (to.line - from.line < 2 || to.heard - from.heard < 2) continue;
    // The gap's heard words as letters, each remembering the word it came from.
    let text = ""; const owner: number[] = [];
    for (let j = from.heard + 1; j < to.heard; j++) { text += heard[j]!; for (let k = 0; k < heard[j]!.length; k++) owner.push(j); }
    const alone = to.line - from.line === 2 ? line[from.line + 1]! : null;
    if (alone !== null && text.length <= alone.length * 2 + 3) {
      /*
       * The run of whole heard words most like the word is the word, and only that run: the rest
       * of the gap is still what the take said beside it. Crediting the whole gap took a "thank
       * you" after "Congratulations!" for part of the line, and the voice nobody wrote went
       * unheard (codex on PR 3327).
       */
      let best: { start: number; end: number; score: number } | null = null;
      for (let start = from.heard + 1; start < to.heard && alone.length >= SHORTEST_BY_SOUND; start++) {
        let run = "";
        for (let end = start; end < to.heard; end++) {
          run += heard[end]!;
          const score = alike(alone, run);
          if (score >= ALIKE && (!best || score > best.score)) best = { start, end, score };
        }
      }
      if (best) { found.line.add(from.line + 1); found.at.set(from.line + 1, best.start); for (let j = best.start; j <= best.end; j++) found.heard.add(j); }
      continue;
    }
    let at = 0;
    for (let i = from.line + 1; i < to.line; i++) {
      const word = line[i]!;
      if (word.length < SHORTEST_BY_SOUND) continue;
      const short = word.length <= SHORT_WORD;
      /*
       * The first place the word will do, at its best length there, not its best fit anywhere in
       * reach: "John Johnson" heard as "Jon Johnsen" has a perfect "john" inside the surname, and
       * taking it left "Jon" a voice nobody wrote and the surname unheard (codex on PR 3327). A
       * word is where the line puts it, straight after the one before.
       */
      let best: { start: number; end: number; score: number } | null = null;
      for (let start = at; start < text.length && start <= at + SOUND_REACH && best === null; start++) {
        for (let length = Math.max(1, word.length - (short ? 1 : 2)); length <= word.length + (short ? 1 : 3) && start + length <= text.length; length++) {
          const piece = text.slice(start, start + length), score = alike(word, piece);
          if ((short ? edits(word, piece) <= 1 : score >= ALIKE_IN_A_RUN) && (!best || score > best.score)) best = { start, end: start + length, score };
        }
      }
      if (!best) continue;
      found.line.add(i); found.at.set(i, owner[best.start]!);
      for (let k = best.start; k < best.end; k++) found.heard.add(owner[k]!);
      at = best.end;
    }
  }
  return found;
}

/**
 * The words heard against the line, and any voice nobody wrote: words outside the line's run,
 * which is what 69 and 72 did after their lines ended. A voice after the line says where the take
 * could end. A shot with no line has no words to compare; any voice in it is one nobody wrote.
 * Words heard without times (the recogniser's text alone, when it could not place a word) still
 * judge the line; a voice nobody wrote then says where it is, not when.
 *
 * `names` are the words of the cast's names. A line can lose a few words to the recogniser and
 * pass; it cannot lose a name. Gold on Gold's "Adeyemi Akinola, abeg" came back with the name said
 * wrong, the check passed it on the rest of the line, and it was found by a friend of the owner's
 * after the scene was cut. The recogniser cannot say a name was said right, only that it heard
 * nothing like it, so the item says which name to listen for.
 */
/** `endSec` is where the word stops, for a reader that measures it: a film's review places a line by it. */
export type HeardWord = { text: string; startSec: number | null; endSec?: number | null; probability: number };
export function judgeWords(line: string | null, heard: readonly HeardWord[], names: ReadonlySet<string> = new Set()): { words: TakeCheck | null; voice: TakeCheck } {
  const spoken = heard.flatMap(word => spokenWords(word.text).map(text => ({ text, startSec: word.startSec, probability: word.probability })));
  const voiceAt = (words: typeof spoken, trimmable: boolean, where: string): TakeCheck => {
    const sure = words.filter(word => word.probability >= SURE);
    if (sure.length === 0 || sure.length === 1 && sure[0]!.probability < SURE_ALONE) return { id: "unwritten-voice", result: "pass", says: "none" };
    const at = sure[0]!.startSec;
    if (at === null) return { id: "unwritten-voice", result: "fix", says: where };
    return { id: "unwritten-voice", result: "fix", says: `at ${sec(at)}`, ...(trimmable && at - .15 >= .5 ? { endAtSec: round1(at - .15) } : {}) };
  };
  const lineWords = line === null ? [] : spokenWords(line);
  if (lineWords.length === 0) return { words: null, voice: voiceAt(spoken, true, "heard") };
  if (spoken.length === 0) return { words: { id: "words", result: "fix", says: "nothing heard" }, voice: { id: "unwritten-voice", result: "pass", says: "none" } };
  const texts = spoken.map(word => word.text);
  const used = matchedHeard(lineWords, texts), sound = heardBySound(lineWords, texts, used);
  const said = new Set([...used.map(pair => pair.line), ...sound.line]);
  const missing = lineWords.filter((_, i) => !said.has(i)), unclear = [...new Set(missing.filter(word => names.has(word)))];
  const share = said.size / lineWords.length;
  const short = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
  const words: TakeCheck = share < .6 ? { id: "words", result: "fix", says: `heard “${short(texts.join(" "), 48)}”` }
    : unclear.length > 0 ? { id: "words", result: "fix", says: short(`name unclear: ${unclear.join(" ")}`, 80) }
    : share < 1 ? { id: "words", result: "pass", says: short(`${said.size} of ${lineWords.length} words · not heard: ${missing.join(" ")}`, 80) }
    : { id: "words", result: "pass", says: sound.line.size === 0 ? "as written" : sound.line.size === lineWords.length ? "by sound" : `as written, ${sound.line.size} by sound` };
  if (said.size === 0) return { words, voice: voiceAt(spoken, false, "heard") };
  /*
   * Words outside the line's run are a voice nobody wrote only past the line's own words that
   * were not heard on that side: a recogniser spells "Ehn-ehn" as "Eh, eh", and on 0.5.138 the
   * two misheard words that open shot 4's line read as a voice before it. Words the line was
   * heard in by sound are the line's; of the rest, as many as the line still misses on that side
   * are left to it, nearest the line first.
   */
  const lineHeard = [...used.map(pair => pair.heard), ...sound.heard], firstHeard = Math.min(...lineHeard), lastHeard = Math.max(...lineHeard);
  const firstSaid = Math.min(...said), lastSaid = Math.max(...said);
  const before = spoken.slice(0, firstHeard), after = spoken.slice(lastHeard + 1);
  const trailing = voiceAt(after.slice(lineWords.length - 1 - lastSaid), true, "after the line");
  return { words, voice: trailing.result === "fix" ? trailing : voiceAt(before.slice(0, Math.max(0, before.length - firstSaid)), false, "before the line") };
}

// ---------- Cuts inside ----------

/**
 * A cut inside the take, or a dissolve (#3358, SPEC-041 R-127) with where it starts and ends; one change late in
 * the take says where it could end before it. A dissolve is given to the hundredth: it is placed
 * on the take's own frames, and a third of a second long, so tenths would say little of it.
 *
 * A board's segment whose edge sits on its plan's second, where no cut in its picture could be
 * matched to it (issue 3410), says so first and is to fix, whatever is found inside: the plan's
 * second is where the model was asked to cut, not where it did, and a segment cut there can hold
 * the neighbouring shot's frames with no step large enough, or late enough, to be found.
 */
export function judgeCuts(cuts: readonly number[], durationSec: number, dissolves: ReadonlyArray<{ startSec: number; endSec: number }> = [],
  planEdges: { start: boolean; end: boolean } = { start: false, end: false }): TakeCheck {
  const plan = planEdges.start && planEdges.end ? "both ends from the plan" : planEdges.start ? "start from the plan" : planEdges.end ? "end from the plan" : null;
  if (cuts.length === 0 && dissolves.length === 0) return plan === null ? { id: "cuts-inside", result: "pass", says: "none" } : { id: "cuts-inside", result: "fix", says: plan };
  const span = (dissolve: { startSec: number; endSec: number }) => `${dissolve.startSec.toFixed(2)} to ${dissolve.endSec.toFixed(2)} s`;
  const parts = [
    ...plan === null ? [] : [plan],
    ...dissolves.length === 1 ? [`dissolve ${span(dissolves[0]!)}`] : dissolves.length > 1 ? [`${dissolves.length} dissolves · first ${span(dissolves[0]!)}`] : [],
    ...cuts.length === 1 ? [dissolves.length ? `cut at ${sec(cuts[0]!)}` : `at ${sec(cuts[0]!)}`] : cuts.length > 1 ? [dissolves.length ? `${cuts.length} cuts, first at ${sec(cuts[0]!)}` : `${cuts.length} · first at ${sec(cuts[0]!)}`] : [],
  ];
  const says = parts.join(" · "), only = cuts.length + dissolves.length === 1 ? cuts[0] ?? dissolves[0]!.startSec : null;
  return { id: "cuts-inside", result: "fix", says: says.length > 80 ? `${says.slice(0, 79)}…` : says,
    ...(only !== null && only >= durationSec / 2 && only - .1 >= .5 ? { endAtSec: round1(only - .1) } : {}) };
}

// ---------- Camera ----------

/** Mean absolute difference of `b` shifted by (dx, dy) against `a`, over the frame less a margin. */
function shiftCost(a: Uint8Array, b: Uint8Array, width: number, height: number, dx: number, dy: number, margin: number, step: number): number {
  let sum = 0, count = 0;
  for (let y = margin; y < height - margin; y += step) {
    const row = y * width, shifted = (y + dy) * width + dx;
    for (let x = margin; x < width - margin; x += step) { sum += Math.abs(a[row + x]! - b[shifted + x]!); count++; }
  }
  return count ? sum / count : Infinity;
}

/** Below this spread of grey levels a frame is flat: there is nothing in it to lay one frame on the next by. */
const FLAT = 3;

/** How far a frame's grey levels spread about their mean, from every fourth pixel. */
function spread(frame: Uint8Array): number {
  let sum = 0, squares = 0, count = 0;
  for (let i = 0; i < frame.length; i += 4) { const value = frame[i]!; sum += value; squares += value * value; count++; }
  if (count === 0) return 0;
  const mean = sum / count;
  return Math.sqrt(Math.max(0, squares / count - mean * mean));
}

/** Half the picture each way, box-averaged, for the coarse search. */
function half(frame: Uint8Array, width: number, height: number): { frame: Uint8Array; width: number; height: number } {
  const w = width >> 1, h = height >> 1, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * width + 2 * x;
    out[y * w + x] = (frame[i]! + frame[i + 1]! + frame[i + width]! + frame[i + width + 1]!) >> 2;
  }
  return { frame: out, width: w, height: h };
}

/**
 * How the picture moved from one frame to the next, in pixels of the frames given: the shift that
 * best lays the second on the first, found on a half-size picture, refined at full size and to a
 * fraction of a pixel. A person moving in the frame pulls on it; the room behind them, which is
 * most of a frame, holds it. Advice, not proof, which is why the camera is not a hard check.
 */
export function cameraPath(frames: readonly Uint8Array[], width: number, height: number): Array<{ dx: number; dy: number }> {
  const steps: Array<{ dx: number; dy: number }> = [];
  const COARSE = 6, coarseMargin = COARSE + 2, fineMargin = 2 * COARSE + 4;
  if (width < 4 * fineMargin || height < 4 * fineMargin) return frames.slice(1).map(() => ({ dx: 0, dy: 0 }));
  /*
   * A shift that costs no more than a smaller one is not taken: on a black hold or a fade every
   * shift costs the same, and keeping the first one tried read a still shot as a 8,464 px move
   * (codex on PR 3306). Nearer wins a tie, so a picture with nothing to match stays put.
   */
  const better = (cost: number, dx: number, dy: number, best: { dx: number; dy: number; cost: number }) =>
    cost < best.cost - 1e-9 || (Math.abs(cost - best.cost) <= 1e-9 && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy));
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!, b = frames[i]!;
    // A frame with no texture to match (black, a flat wall in shadow) says nothing of the camera.
    if (spread(a) < FLAT || spread(b) < FLAT) { steps.push({ dx: 0, dy: 0 }); continue; }
    const ha = half(a, width, height), hb = half(b, width, height);
    let best = { dx: 0, dy: 0, cost: shiftCost(ha.frame, hb.frame, ha.width, ha.height, 0, 0, coarseMargin, 1) };
    for (let dy = -COARSE; dy <= COARSE; dy++) for (let dx = -COARSE; dx <= COARSE; dx++) {
      const cost = shiftCost(ha.frame, hb.frame, ha.width, ha.height, dx, dy, coarseMargin, 1);
      if (better(cost, dx, dy, best)) best = { dx, dy, cost };
    }
    const costs = new Map<string, number>(), at = (dx: number, dy: number) => {
      const key = `${dx},${dy}`; let cost = costs.get(key);
      if (cost === undefined) { cost = shiftCost(a, b, width, height, dx, dy, fineMargin, 2); costs.set(key, cost); }
      return cost;
    };
    let fine = { dx: 2 * best.dx, dy: 2 * best.dy, cost: at(2 * best.dx, 2 * best.dy) };
    for (let dy = 2 * best.dy - 2; dy <= 2 * best.dy + 2; dy++) for (let dx = 2 * best.dx - 2; dx <= 2 * best.dx + 2; dx++) {
      const cost = at(dx, dy);
      if (better(cost, dx, dy, fine)) fine = { dx, dy, cost };
    }
    // A parabola through the best cost and its neighbours places the minimum between pixels.
    const vertex = (left: number, middle: number, right: number) => { const curve = left - 2 * middle + right; return curve > 1e-9 ? Math.max(-.5, Math.min(.5, (left - right) / (2 * curve))) : 0; };
    steps.push({ dx: fine.dx + vertex(at(fine.dx - 1, fine.dy), fine.cost, at(fine.dx + 1, fine.dy)),
      dy: fine.dy + vertex(at(fine.dx, fine.dy - 1), fine.cost, at(fine.dx, fine.dy + 1)) });
  }
  return steps;
}

/** What the shot asked of the camera, from its movement words: to hold still, to move as a hand holds it, or something a measure cannot judge (a push, a pan). */
export function askedCamera(movement: string | undefined): "still" | "handheld" | null {
  if (!movement) return null;
  if (/hand-?held|shak|breath|wobbl/i.test(movement)) return "handheld";
  if (/locked|static|tripod|does not move|no movement|holds still/i.test(movement)) return "still";
  return null;
}

/** Pixels are reported as a 1920-wide frame's, whatever size the take is, so 7 px means the same everywhere. */
const REPORT_WIDTH = 1920;
/** Below these the camera is still: drift across the take, and the breath left after a half-second average. */
const STILL_DRIFT = 6, BREATH = 1.5;

export function judgeCamera(steps: ReadonlyArray<{ dx: number; dy: number }>, frameWidth: number, asked: "still" | "handheld" | null): TakeCheck {
  const scale = REPORT_WIDTH / frameWidth, x = [0], y = [0];
  for (const step of steps) { x.push(x[x.length - 1]! + step.dx * scale); y.push(y[y.length - 1]! + step.dy * scale); }
  const smooth = (values: number[]) => values.map((_, i) => {
    const from = Math.max(0, i - 2), to = Math.min(values.length - 1, i + 2);
    let sum = 0; for (let j = from; j <= to; j++) sum += values[j]!; return sum / (to - from + 1);
  });
  const sx = smooth(x), sy = smooth(y);
  let drift = 0, breath = 0;
  for (let i = 0; i < x.length; i++) {
    drift = Math.max(drift, Math.hypot(sx[i]! - sx[0]!, sy[i]! - sy[0]!));
    breath += (x[i]! - sx[i]!) ** 2 + (y[i]! - sy[i]!) ** 2;
  }
  breath = Math.sqrt(breath / x.length);
  const px = Math.round(drift), breathes = breath >= BREATH, moves = breathes || drift >= STILL_DRIFT;
  const says = !moves ? "still" : breathes ? `handheld · ${px} px` : `drifts ${px} px`;
  if (asked === "handheld" && !breathes) return { id: "camera", result: "fix", says: moves ? `${says}, no breath` : "still · asked handheld" };
  if (asked === "still" && moves) return { id: "camera", result: "fix", says: `moves ${px} px · asked still` };
  return { id: "camera", result: "pass", says };
}

// ---------- Light ----------

export function meanLevel(frame: Uint8Array): number {
  let sum = 0; for (let i = 0; i < frame.length; i++) sum += frame[i]!; return frame.length ? sum / frame.length : 0;
}

/** A tenth of the grey scale between one shot's last frame and the next one's first is a jump a viewer sees. */
const LIGHT_STEP = 26;

/** The take's first frame against the shot before's last, and its last against the next shot's first, where those shots have takes in the film. */
export function judgeLight(own: { first: number; last: number }, before: { number: number; last: number } | null, after: { number: number; first: number } | null): TakeCheck | null {
  const sides = [before && { number: before.number, step: own.first - before.last }, after && { number: after.number, step: own.last - after.first }]
    .filter((side): side is { number: number; step: number } => side !== null);
  if (sides.length === 0) return null;
  const worst = sides.reduce((a, b) => (Math.abs(b.step) > Math.abs(a.step) ? b : a));
  if (Math.abs(worst.step) >= LIGHT_STEP) return { id: "light", result: "fix", says: `${worst.step < 0 ? "darker" : "brighter"} than shot ${worst.number}` };
  return { id: "light", result: "pass", says: sides.length === 2 ? `as shots ${sides[0]!.number} and ${sides[1]!.number}` : `as shot ${sides[0]!.number}` };
}

// ---------- Stillness ----------

/*
 * How long anyone on screen goes without moving (issue 3452). A film's third chapter had a man
 * stand motionless for seven seconds while the woman opposite spoke, and for fourteen in the
 * background of another take, and every take passed its checks: nothing measured a body.
 *
 * Nothing here finds a person: the Studio ships no detector of one. The picture is cut into parts,
 * the camera's own move is taken out, and each part is set against itself a fifth and a half of a
 * second later. A part where something moved, held, and moved again held still for that long;
 * where no part moved at all, nobody on screen did. What this cannot tell from the room is a person
 * who is still from the take's first frame or to its last, while something else moves: the look at
 * the take is where that is seen. A push, a zoom or a turn of the camera is not taken out, and
 * reads as movement everywhere, which can hide a hold but never makes one.
 *
 * The camera's move is the room's, not the whole picture's. Taken whole, as the camera check takes
 * it, two people swaying pulled it a few pixels after them, the room behind them then read as
 * moving whenever they did, and a wall held still exactly when one of them stopped. So each part
 * finds its own shift near the camera's path, and the middle one of them stands: most of a frame
 * is the room.
 */

/** The parts the picture is cut into: a person in a two-shot is a column or two of them. */
const STILL_COLUMNS = 6, STILL_ROWS = 4;
/**
 * Each part against itself this many frames later (half a second): slow movement adds up over that,
 * and a frame's noise does not. And at a fifth of a second too: a sway that comes back to where it
 * was half a second on is the same picture at both ends of the longer step.
 */
const STILL_LAG = 5, STILL_SHORT_LAG = 2;
/** How far, in pixels either way, a part's own shift is looked for from the camera's path. */
const ROOM_REACH = 3;
/** A pixel this many grey levels off once the camera's move is out has changed; below it, a decoder's noise or a light's flicker. */
const CHANGED_LEVEL = 12;
/**
 * And more again on an edge, in proportion to its contrast: the camera's move is found to a
 * fraction of a pixel, and a sharp edge laid a fraction off reads as a change on a camera a hand holds.
 */
const EDGE_SLACK = .6;
/** A part moved where this share of it changed. A blink or a breath is less. */
const MOVED_SHARE = .04;
/** A movement is at least this many half-second windows running: one window alone is a decoder's stray frame. */
const MOVED_RUN = 3;
/** A hold longer than this is flagged: a few seconds of nobody moving reads as a photograph. */
const STILL_SEC = 4;

export interface StillHold { startSec: number; endSec: number; where: "whole" | "left" | "centre" | "right" }

/** A part of the picture: columns and rows, a pixel in from every edge so each has neighbours to read an edge by. */
interface Part { x0: number; x1: number; y0: number; y1: number; column: number }
function stillParts(width: number, height: number): Part[] {
  return Array.from({ length: STILL_COLUMNS * STILL_ROWS }, (_, p) => {
    const column = p % STILL_COLUMNS, row = Math.floor(p / STILL_COLUMNS);
    return { column, x0: Math.max(1, Math.floor(column * width / STILL_COLUMNS)), x1: Math.min(width - 1, Math.floor((column + 1) * width / STILL_COLUMNS)),
      y0: Math.max(1, Math.floor(row * height / STILL_ROWS)), y1: Math.min(height - 1, Math.floor((row + 1) * height / STILL_ROWS)) };
  });
}

/**
 * What changed in each part from `a` to `b` once the room's move is out. Each part with texture in
 * it finds the whole-pixel shift that lays it best, within reach of the camera's path or of no
 * move at all; of those, the path and no move, the room's move is the one that leaves the most
 * parts unchanged, the path first on a tie. Two people swaying together can fill most parts of a
 * two-shot and pull the path several pixels after them, so neither the shift most parts find nor
 * the path is sure to be the room's: the room's is the one under which the walls stand still.
 */
function roomChanges(a: Uint8Array, b: Uint8Array, width: number, height: number, parts: readonly Part[], path: { dx: number; dy: number }): Array<number | null> {
  const gx = Math.round(path.dx), gy = Math.round(path.dy), tried: Array<{ dx: number; dy: number }> = [];
  const add = (into: Array<{ dx: number; dy: number }>, dx: number, dy: number) => { if (!into.some(shift => shift.dx === dx && shift.dy === dy)) into.push({ dx, dy }); };
  for (let sy = -ROOM_REACH; sy <= ROOM_REACH; sy++) for (let sx = -ROOM_REACH; sx <= ROOM_REACH; sx++) add(tried, gx + sx, gy + sy);
  for (let sy = -1; sy <= 1; sy++) for (let sx = -1; sx <= 1; sx++) add(tried, sx, sy);
  const found: Array<{ dx: number; dy: number }> = [{ dx: 0, dy: 0 }];
  // Found on every sixth pixel: a part's own shift is only put forward here, and the count of unchanged parts chooses.
  for (const part of parts) {
    let sum = 0, squares = 0, count = 0;
    for (let py = part.y0; py < part.y1; py += 6) for (let px = part.x0; px < part.x1; px += 6) { const value = a[py * width + px]!; sum += value; squares += value * value; count++; }
    // A part with nothing in it to lay one frame on the next by says nothing of the move.
    if (count === 0 || Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2)) < FLAT) continue;
    let best = { dx: 0, dy: 0, cost: Infinity };
    for (const { dx: sx, dy: sy } of tried) {
      let total = 0, n = 0;
      for (let py = part.y0; py < part.y1; py += 6) {
        const qy = py + sy;
        if (qy < 0 || qy >= height) continue;
        for (let px = part.x0; px < part.x1; px += 6) {
          const qx = px + sx;
          if (qx >= 0 && qx < width) { total += Math.abs(a[py * width + px]! - b[qy * width + qx]!); n++; }
        }
      }
      if (n * 4 < count) continue;
      const cost = total / n;
      if (cost < best.cost - 1e-9) best = { dx: sx, dy: sy, cost };
    }
    if (best.cost < Infinity) add(found, best.dx, best.dy);
  }
  // Chosen on every fourth pixel, measured on every second: the choice is among a few shifts, and the measure is what a part is judged by.
  let chosen = path, still = -1;
  for (const shift of [path, ...found]) {
    const unchanged = parts.filter(part => { const change = partChange(a, b, width, height, part, shift, 4); return change !== null && change < MOVED_SHARE; }).length;
    if (unchanged > still) { chosen = shift; still = unchanged; }
  }
  return parts.map(part => partChange(a, b, width, height, part, chosen, 2));
}

/** The share of a part that changed from `a` to `b` once the room's shift is out, or null where the shift has taken most of it out of the frame. */
function partChange(a: Uint8Array, b: Uint8Array, width: number, height: number, part: Part, shift: { dx: number; dy: number }, step: number): number | null {
  const ix = Math.floor(shift.dx), iy = Math.floor(shift.dy), tx = shift.dx - ix, ty = shift.dy - iy;
  let seen = 0, changed = 0, all = 0;
  for (let py = part.y0; py < part.y1; py += step) for (let px = part.x0; px < part.x1; px += step) {
    all++;
    const sx = px + ix, sy = py + iy;
    if (sx < 0 || sy < 0 || sx + 1 >= width || sy + 1 >= height) continue;
    const at = sy * width + sx;
    const later = (1 - ty) * ((1 - tx) * b[at]! + tx * b[at + 1]!) + ty * ((1 - tx) * b[at + width]! + tx * b[at + width + 1]!);
    const here = py * width + px;
    const edge = Math.max(Math.abs(a[here + 1]! - a[here - 1]!), Math.abs(a[here + width]! - a[here - width]!)) / 2;
    seen++;
    if (Math.abs(a[here]! - later) > CHANGED_LEVEL + EDGE_SLACK * edge) changed++;
  }
  return seen * 4 < all ? null : changed / seen;
}

/**
 * The holds in a take's picture: each stretch in which nothing in the frame moved, and each in
 * which one part that moved before and after held still. `frames` are grey at `FPS`, `steps` the
 * camera's shift between each frame and the next, and `breaks` the steps across a cut or a
 * dissolve, which end a hold without being a movement. Seconds are from the first frame.
 */
export function stillHolds(frames: readonly Uint8Array[], width: number, height: number, steps: ReadonlyArray<{ dx: number; dy: number }>,
  breaks: ReadonlySet<number> = new Set()): StillHold[] {
  const windows = frames.length - STILL_LAG;
  if (windows < 1 || width < 16 || height < 16) return [];
  const x = [0], y = [0];
  for (let i = 0; i < frames.length - 1; i++) { x.push(x[i]! + (steps[i]?.dx ?? 0)); y.push(y[i]! + (steps[i]?.dy ?? 0)); }
  const flat = frames.map(frame => spread(frame) < FLAT), parts = stillParts(width, height);
  // Per window and part: 1 moved, 0 held, -1 not known (a cut, a flat frame, a part the camera has moved off).
  const state = parts.map(() => new Int8Array(windows));
  for (let w = 0; w < windows; w++) {
    let broken = false;
    for (let k = w; k < w + STILL_LAG && !broken; k++) broken = breaks.has(k) || flat[k]! || flat[k + 1]!;
    if (broken) { for (const row of state) row[w] = -1; continue; }
    const lags = [STILL_SHORT_LAG, STILL_LAG].map(lag => roomChanges(frames[w]!, frames[w + lag]!, width, height, parts, { dx: x[w + lag]! - x[w]!, dy: y[w + lag]! - y[w]! }));
    for (let p = 0; p < parts.length; p++) {
      const changes = lags.map(lag => lag[p]);
      state[p]![w] = changes.some(change => change === null || change === undefined) ? -1 : changes.some(change => change! >= MOVED_SHARE) ? 1 : 0;
    }
  }
  // A movement too short to be one is held: a stray frame touches a window as it enters and as it leaves it.
  for (const row of state) {
    for (let w = 0; w < windows;) {
      if (row[w] !== 1) { w++; continue; }
      let end = w; while (end < windows && row[end] === 1) end++;
      if (end - w < MOVED_RUN) row.fill(0, w, end);
      w = end;
    }
  }
  // A run of held windows [first, last] holds every frame from the earlier of its first window to the later of its last, each a tenth of a second.
  const span = (first: number, last: number) => ({ startSec: round1(first / FPS), endSec: round1((last + STILL_LAG + 1) / FPS) });
  const holds: StillHold[] = [];
  const runs = (held: (w: number) => boolean, each: (first: number, last: number) => void) => {
    for (let w = 0; w < windows;) {
      if (!held(w)) { w++; continue; }
      let last = w; while (last + 1 < windows && held(last + 1)) last++;
      each(w, last); w = last + 1;
    }
  };
  runs(w => state.every(row => row[w] === 0), (first, last) => holds.push({ ...span(first, last), where: "whole" }));
  for (const [p, part] of parts.entries()) {
    const row = state[p]!, where = part.column < STILL_COLUMNS / 3 ? "left" : part.column >= STILL_COLUMNS * 2 / 3 ? "right" : "centre";
    runs(w => row[w] === 0, (first, last) => {
      // Held between two movements of its own: a part that never moved is the room, and one that stops moving at a cut, or at the take's ends, may be someone leaving.
      if (row[first - 1] !== 1 || row[last + 1] !== 1) return;
      // And of one place: a part the camera has carried half its size across shows other things at either end, and one leaving with another arriving is no hold.
      const end = last + STILL_LAG;
      if (Math.abs(x[end]! - x[first]!) * 2 > part.x1 - part.x0 || Math.abs(y[end]! - y[first]!) * 2 > part.y1 - part.y0) return;
      const hold = span(first, last);
      if (!holds.some(other => other.where === "whole" && other.startSec <= hold.startSec && hold.endSec <= other.endSec)) holds.push({ ...hold, where });
    });
  }
  return holds.sort((a, b) => b.endSec - b.startSec - (a.endSec - a.startSec) || a.startSec - b.startSec);
}

/**
 * The longest hold, and how many stand apart in time: one person held still in several parts of
 * the picture at once is one hold. Advice, not proof, as the camera's is: a hold can be what the
 * shot asked, and the look at the take says whether it is.
 */
export function judgeStillness(holds: readonly StillHold[]): TakeCheck {
  const length = (hold: StillHold) => hold.endSec - hold.startSec;
  const long = holds.filter(hold => length(hold) >= STILL_SEC - 1e-9);
  if (long.length === 0) return { id: "stillness", result: "pass", says: holds.length === 0 ? "no hold" : `longest ${sec(Math.max(...holds.map(length)))}` };
  const longest = long[0]!, apart: StillHold[] = [];
  for (const hold of [...long].sort((a, b) => a.startSec - b.startSec)) {
    const last = apart[apart.length - 1];
    if (last && hold.startSec < last.endSec) last.endSec = Math.max(last.endSec, hold.endSec);
    else apart.push({ ...hold });
  }
  const figure = `${sec(length(longest))} from ${sec(longest.startSec)}`;
  if (apart.length > 1) return { id: "stillness", result: "fix", says: `${apart.length} holds · longest ${figure} · ${longest.where === "whole" ? "whole frame" : longest.where}` };
  return { id: "stillness", result: "fix", says: longest.where === "whole" ? `nothing moves ${figure}` : `held ${figure} · ${longest.where}` };
}

// ---------- The view outside ----------

/*
 * Whether the world seen through a window slides past a cabin that holds (issue 3502). In a film's
 * second chapter the car moved in shots where it is parked and two people eat in it, and every
 * check passed: they measure the camera, the light, cuts, words, voices, sync and stillness, and
 * none the view through the glass. Pictures a second apart did not show it either. A slit-scan did
 * (one line of pixels a frame, stacked): a parked car leaves straight streaks, a rolling one leaves
 * diagonals in the window's parts alone.
 *
 * Nothing finds a window. The picture is cut into small parts, each part is found again half a
 * second on, and the room's move is fitted to them all: a shift, a push or zoom (the edges moving
 * apart in proportion to how far they are from the middle) and a turn, the one most parts follow,
 * since the cabin is most of a frame. Taking out the shift alone left every push-in and every hand
 * on the camera as movement at the edges, and a prototype that did so flagged nearly every second.
 * What is left in a part is its own move. A slide is a region, two parts side by side at least,
 * whose own move keeps one way, sideways, at one speed, for over two seconds while the room holds:
 * the view through a window moves as one. People move parts too, but they turn back, speed up and
 * slow down, and move one part of a head unlike the next; a pan moves cabin and view alike.
 *
 * What it cannot tell: the room has to hold. A camera that moves through a parked car moves the
 * cabin against the far view (parallax: near things cross the frame faster than far ones), and so
 * does a push in, at the roof and the dashboard. So a slide is looked for only where the room's own
 * shift over those seconds is small beside the slide and the room neither pushes nor turns; a car
 * that rolls under a moving camera is not seen. A slow dissolve the cuts are not found by changes
 * every part at once, and those seconds are not read. A roll of under two seconds, a creep in a
 * take's last second, is not flagged. Advice, as the camera's is, unless the shot says it is parked.
 */

/** The size of a part, in pixels of the check's frames: a window holds several, and each has enough in it to be found by. */
const OUTSIDE_PART = 16;
/** Each part is found again this many frames on (half a second): a slow slide adds up over it, and a decoder's noise does not. */
const OUTSIDE_LAG = 5;
/**
 * How far a part is looked for either way from the camera's path, in pixels of the half-size picture:
 * up to eight at full size in a half second, about 120 px/s of a 1920-wide frame. A view going by faster
 * than that (a lamp past a moving car) is out of reach and not read; a roll, which starts slow, is in it.
 */
const OUTSIDE_REACH = 4;
/** A part whose grey levels spread less than this has nothing in it to find it by: a black sky, a flat roof lining. */
const OUTSIDE_TEXTURE = 4;
/** A part within this many pixels of the room's move is the room's: a decoder and a fraction of a pixel. */
const ROOM_FIT = .75;
/** A half second's push or turn larger than these is not a camera's: two parts that happen to fit it are not the room. */
const ROOM_MOST_PUSH = .15, ROOM_MOST_TURN = .08;
/**
 * A slide is at least this fast, in pixels a second of a 1920-wide frame. The parked car that rolled
 * slid its skyline at 17 to 23; a head turned slowly over three seconds in a kept take moved 12.
 */
const SLIDE_SPEED = 15;
/** Over two seconds (issue 3502): five half seconds running, four of which agree; one may be a lamp or a head crossing the glass. */
const SLIDE_WINDOWS = 5, SLIDE_AGREE = 4;
/** One speed: each half second within a fifth of the slide's speed of it, and a decoder's third of a pixel. */
const SLIDE_STEADY = .2, SLIDE_NOISE = .3;
/**
 * The room holds while the view slides: its shift over those seconds is under this many pixels of a
 * 1920-wide frame and under half the slide's own, and it pushes or turns by under a hundredth. A
 * camera sweeping a parked car, or pushing in, moved its roof and dashboard steadily against the
 * rest at 10 to 60 px/s, with the room's shift 35 to 110 pixels or its push 2 to 13%.
 */
const ROOM_HOLDS = 22, ROOM_HOLDS_SHARE = .5, ROOM_STILL_PUSH = .01;
/**
 * A half second whose parts match this many times worse than the take's usual is the picture
 * changing, not moving: a slow dissolve slid every part a little, and none of it was a world.
 */
const PICTURE_CHANGING = 2, USUAL_MATCH_FLOOR = .1;

export interface OutsideSlide { startSec: number; endSec: number; speed: number; toward: "left" | "right"; where: "left" | "centre" | "right" }

/** Where a part is, from the middle of the frame, and its box. */
interface OutsidePart { x0: number; x1: number; y0: number; y1: number; cx: number; cy: number; column: number; row: number }
/** The room's move over half a second: a shift, a push (a share of the distance from the middle) and a turn. */
interface RoomMove { dx: number; dy: number; push: number; turn: number }
const roomAt = (room: RoomMove, part: OutsidePart) => ({ u: room.dx + room.push * part.cx - room.turn * part.cy, v: room.dy + room.turn * part.cx + room.push * part.cy });

/** Mean absolute difference of a box of `a` against `b` shifted by (sx, sy); infinite where the shift takes most of it out of the frame. */
function boxCost(a: Uint8Array, b: Uint8Array, width: number, height: number, x0: number, x1: number, y0: number, y1: number, sx: number, sy: number): number {
  let sum = 0, count = 0;
  for (let y = y0; y < y1; y++) {
    const qy = y + sy;
    if (qy < 0 || qy >= height) continue;
    const row = y * width, shifted = qy * width + sx;
    for (let x = Math.max(x0, -sx); x < Math.min(x1, width - sx); x++) { sum += Math.abs(a[row + x]! - b[shifted + x]!); count++; }
  }
  return count * 2 < (x1 - x0) * (y1 - y0) ? Infinity : sum / count;
}

/** How far a box's grey levels spread about their mean. */
function boxSpread(frame: Uint8Array, width: number, part: OutsidePart): number {
  let sum = 0, squares = 0, count = 0;
  for (let y = part.y0; y < part.y1; y++) for (let x = part.x0; x < part.x1; x++) { const value = frame[y * width + x]!; sum += value; squares += value * value; count++; }
  return count === 0 ? 0 : Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2));
}

/**
 * Where a part of `a` is in `b`: looked for on the half-size pictures within reach of the camera's
 * path, then at full size, then between pixels. Null where the part has nothing to find it by, or
 * its best place is at the edge of the reach, which says only that it is further.
 */
function findPart(a: Uint8Array, b: Uint8Array, ha: Uint8Array, hb: Uint8Array, width: number, height: number, part: OutsidePart, path: { dx: number; dy: number }):
  { u: number; v: number; cost: number; spread: number } | null {
  const spreadOf = boxSpread(a, width, part);
  if (spreadOf < OUTSIDE_TEXTURE) return null;
  const hw = width >> 1, hh = height >> 1, gx = Math.round(path.dx / 2), gy = Math.round(path.dy / 2);
  let coarse = { sx: gx, sy: gy, cost: Infinity };
  for (let sy = gy - OUTSIDE_REACH; sy <= gy + OUTSIDE_REACH; sy++) for (let sx = gx - OUTSIDE_REACH; sx <= gx + OUTSIDE_REACH; sx++) {
    const cost = boxCost(ha, hb, hw, hh, part.x0 >> 1, part.x1 >> 1, part.y0 >> 1, part.y1 >> 1, sx, sy);
    if (cost < coarse.cost - 1e-9) coarse = { sx, sy, cost };
  }
  if (coarse.cost === Infinity || Math.abs(coarse.sx - gx) === OUTSIDE_REACH || Math.abs(coarse.sy - gy) === OUTSIDE_REACH) return null;
  const costs = new Map<number, number>(), at = (sx: number, sy: number) => {
    const key = (sy + 512) * 1024 + sx + 512; let cost = costs.get(key);
    if (cost === undefined) { cost = boxCost(a, b, width, height, part.x0, part.x1, part.y0, part.y1, sx, sy); costs.set(key, cost); }
    return cost;
  };
  let fine = { sx: 2 * coarse.sx, sy: 2 * coarse.sy, cost: at(2 * coarse.sx, 2 * coarse.sy) };
  for (let sy = 2 * coarse.sy - 2; sy <= 2 * coarse.sy + 2; sy++) for (let sx = 2 * coarse.sx - 2; sx <= 2 * coarse.sx + 2; sx++) {
    const cost = at(sx, sy);
    if (cost < fine.cost - 1e-9) fine = { sx, sy, cost };
  }
  if (fine.cost === Infinity) return null;
  const vertex = (left: number, middle: number, right: number) => { const curve = left - 2 * middle + right; return Number.isFinite(curve) && curve > 1e-9 ? Math.max(-.5, Math.min(.5, (left - right) / (2 * curve))) : 0; };
  return { u: fine.sx + vertex(at(fine.sx - 1, fine.sy), fine.cost, at(fine.sx + 1, fine.sy)), v: fine.sy + vertex(at(fine.sx, fine.sy - 1), fine.cost, at(fine.sx, fine.sy + 1)),
    cost: fine.cost, spread: spreadOf };
}

/** Every this many of a part's later neighbours in the list is paired with it to propose a move: the list's whole spread, a ninth of the pairs. */
const ROOM_PAIR_STRIDE = 9;

/**
 * The room's move: of the moves two parts agree on (and every part's own shift alone), the one
 * the most parts follow, then fitted to those parts. Null where too few parts follow any one move
 * for it to be the room's. Pairs are taken a stride apart: every pair of a hundred and forty parts,
 * each tried against all of them, was two seconds of a half-minute take, and the room is most parts,
 * so one pair in nine still holds it many times over.
 */
function fitRoom(found: ReadonlyArray<{ part: OutsidePart; u: number; v: number }>): RoomMove | null {
  if (found.length < 3) return null;
  const total = found.length, xs = new Float64Array(total), ys = new Float64Array(total), us = new Float64Array(total), vs = new Float64Array(total);
  found.forEach(({ part, u, v }, i) => { xs[i] = part.cx; ys[i] = part.cy; us[i] = u; vs[i] = v; });
  const limit = ROOM_FIT * ROOM_FIT;
  const count = (room: RoomMove) => {
    let fits = 0;
    for (let i = 0; i < total; i++) {
      const du = us[i]! - (room.dx + room.push * xs[i]! - room.turn * ys[i]!), dv = vs[i]! - (room.dy + room.turn * xs[i]! + room.push * ys[i]!);
      if (du * du + dv * dv <= limit) fits++;
    }
    return fits;
  };
  const follows = (room: RoomMove) => found.filter(({ part, u, v }) => { const at = roomAt(room, part); return Math.hypot(u - at.u, v - at.v) <= ROOM_FIT; });
  let best: { room: RoomMove; count: number; size: number } | null = null;
  const consider = (room: RoomMove) => {
    if (Math.abs(room.push) > ROOM_MOST_PUSH || Math.abs(room.turn) > ROOM_MOST_TURN) return;
    const fits = count(room), size = Math.abs(room.push) + Math.abs(room.turn);
    // The plainest move wins a tie: a shift before a push, so a still picture is not read as zooming.
    if (!best || fits > best.count || (fits === best.count && size < best.size)) best = { room, count: fits, size };
  };
  for (let i = 0; i < found.length; i++) {
    const a = found[i]!;
    consider({ dx: a.u, dy: a.v, push: 0, turn: 0 });
    for (let j = i + 1; j < found.length; j += ROOM_PAIR_STRIDE) {
      const b = found[j]!, dX = b.part.cx - a.part.cx, dY = b.part.cy - a.part.cy, du = b.u - a.u, dv = b.v - a.v, across = dX * dX + dY * dY;
      if (across < 1) continue;
      const push = (du * dX + dv * dY) / across, turn = (dv * dX - du * dY) / across;
      consider({ push, turn, dx: a.u - push * a.part.cx + turn * a.part.cy, dy: a.v - turn * a.part.cx - push * a.part.cy });
    }
  }
  const chosen = best as { room: RoomMove; count: number } | null;
  if (!chosen || chosen.count < Math.max(3, found.length * .4)) return null;
  // Least squares over the parts that follow it.
  const room = follows(chosen.room), n = room.length;
  const mx = room.reduce((t, f) => t + f.part.cx, 0) / n, my = room.reduce((t, f) => t + f.part.cy, 0) / n;
  const mu = room.reduce((t, f) => t + f.u, 0) / n, mv = room.reduce((t, f) => t + f.v, 0) / n;
  let across = 0, pushed = 0, turned = 0;
  for (const { part, u, v } of room) { const X = part.cx - mx, Y = part.cy - my, U = u - mu, V = v - mv; across += X * X + Y * Y; pushed += U * X + V * Y; turned += V * X - U * Y; }
  const push = across > 0 ? pushed / across : 0, turn = across > 0 ? turned / across : 0;
  return { push, turn, dx: mu - push * mx + turn * my, dy: mv - turn * mx - push * my };
}

const middleOf = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b), n = sorted.length;
  return n === 0 ? NaN : n % 2 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
};

/**
 * The parts of a take's picture that slid one way while the room held, longest first. `frames`
 * are grey at `FPS`, `steps` the camera's shift between each frame and the next, and `breaks` the
 * steps across a cut or a dissolve, across which nothing is compared. Seconds are from the first
 * frame; speeds are a 1920-wide frame's pixels a second.
 */
export function outsideSlides(frames: readonly Uint8Array[], width: number, height: number, steps: ReadonlyArray<{ dx: number; dy: number }>,
  breaks: ReadonlySet<number> = new Set()): OutsideSlide[] {
  const windows = Math.floor((frames.length - 1) / OUTSIDE_LAG), columns = Math.round(width / OUTSIDE_PART), rows = Math.round(height / OUTSIDE_PART);
  if (windows < SLIDE_WINDOWS || columns < 3 || rows < 3) return [];
  const scale = REPORT_WIDTH / width, perSecond = FPS / OUTSIDE_LAG;
  const x = [0], y = [0];
  for (let i = 0; i < frames.length - 1; i++) { x.push(x[i]! + (steps[i]?.dx ?? 0)); y.push(y[i]! + (steps[i]?.dy ?? 0)); }
  const parts: OutsidePart[] = [];
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const x0 = Math.floor(column * width / columns), x1 = Math.floor((column + 1) * width / columns), y0 = Math.floor(row * height / rows), y1 = Math.floor((row + 1) * height / rows);
    parts.push({ x0, x1, y0, y1, cx: (x0 + x1) / 2 - width / 2, cy: (y0 + y1) / 2 - height / 2, column, row });
  }
  const halves = new Map<number, Uint8Array>(), halfOf = (i: number) => { let found = halves.get(i); if (!found) { found = half(frames[i]!, width, height).frame; halves.set(i, found); } return found; };
  const flat = frames.map(frame => spread(frame) < FLAT);
  // Per window: the room's move (null where it is not known), and each part's own move and how well it matched.
  const rooms: Array<RoomMove | null> = [], own: Array<Array<{ u: number; v: number } | null>> = parts.map(() => []), match: number[] = [];
  for (let w = 0; w < windows; w++) {
    const i = w * OUTSIDE_LAG, j = i + OUTSIDE_LAG;
    let broken = flat[i]! || flat[j]!;
    for (let k = i; k < j && !broken; k++) broken = breaks.has(k);
    const path = { dx: x[j]! - x[i]!, dy: y[j]! - y[i]! };
    const found = broken ? [] : parts.map(part => ({ part, at: findPart(frames[i]!, frames[j]!, halfOf(i), halfOf(j), width, height, part, path) }));
    const room = broken ? null : fitRoom(found.flatMap(({ part, at }) => (at ? [{ part, u: at.u, v: at.v }] : [])));
    rooms.push(room);
    match.push(room ? middleOf(found.flatMap(({ at }) => (at ? [at.cost / Math.max(at.spread, 1)] : []))) : NaN);
    parts.forEach((part, p) => {
      const at = found[p]?.at;
      if (!room || !at) { own[p]!.push(null); return; }
      const expected = roomAt(room, part);
      own[p]!.push({ u: at.u - expected.u, v: at.v - expected.v });
    });
  }
  const usual = Math.max(USUAL_MATCH_FLOOR, middleOf(match.filter(Number.isFinite)));
  const changing = match.map(value => Number.isFinite(value) && value > PICTURE_CHANGING * usual);
  // Per part and span of SLIDE_WINDOWS starting at each window: the slide it holds, or null.
  const least = SLIDE_SPEED / scale / perSecond, holds = ROOM_HOLDS / scale;
  const spans = parts.map((_, p) => Array.from({ length: windows - SLIDE_WINDOWS + 1 }, (_, w) => {
    const known = own[p]!.slice(w, w + SLIDE_WINDOWS).filter((move): move is { u: number; v: number } => move !== null);
    if (known.length < SLIDE_AGREE || changing.slice(w, w + SLIDE_WINDOWS).some(Boolean) || rooms.slice(w, w + SLIDE_WINDOWS).some(room => room === null)) return null;
    const u = middleOf(known.map(move => move.u)), v = middleOf(known.map(move => move.v)), speed = Math.hypot(u, v);
    // Sideways: a car on the level carries its street past the glass, not up or down it.
    if (speed < least || Math.abs(u) < Math.abs(v)) return null;
    const tolerance = SLIDE_STEADY * speed + SLIDE_NOISE;
    const agree = known.filter(move => Math.abs((move.u * u + move.v * v) / speed - speed) <= tolerance && Math.abs(move.u * v - move.v * u) / speed <= tolerance).length;
    if (agree < SLIDE_AGREE) return null;
    let dx = 0, dy = 0, push = 0, turn = 0;
    for (const room of rooms.slice(w, w + SLIDE_WINDOWS)) { dx += room!.dx; dy += room!.dy; push += room!.push; turn += room!.turn; }
    if (Math.hypot(dx, dy) > Math.min(holds, ROOM_HOLDS_SHARE * speed * SLIDE_WINDOWS) || Math.hypot(push, turn) > ROOM_STILL_PUSH) return null;
    return { u, v, speed };
  }));
  const alike = (a: { u: number; v: number; speed: number }, b: { u: number; v: number; speed: number }) => Math.hypot(a.u - b.u, a.v - b.v) <= SLIDE_STEADY * Math.max(a.speed, b.speed) + SLIDE_NOISE;
  const slides: OutsideSlide[] = [];
  parts.forEach((part, p) => {
    let run: { from: number; to: number; u: number; speeds: number[] } | null = null;
    const close = () => {
      if (!run) return;
      const where = part.cx + width / 2 < width / 3 ? "left" : part.cx + width / 2 > width * 2 / 3 ? "right" : "centre";
      slides.push({ startSec: round1(run.from * OUTSIDE_LAG / FPS), endSec: round1(run.to * OUTSIDE_LAG / FPS), speed: Math.round(middleOf(run.speeds) * perSecond * scale),
        toward: run.u < 0 ? "left" : "right", where });
      run = null;
    };
    for (let w = 0; w < spans[p]!.length; w++) {
      const here = spans[p]![w] ?? null;
      // A region, not a part: a neighbour sliding with it, as the parts of one window do and the parts of a turning head do not.
      const region = here !== null && parts.some((other, q) => q !== p && Math.abs(other.column - part.column) <= 1 && Math.abs(other.row - part.row) <= 1 &&
        spans[q]![w] != null && alike(here, spans[q]![w]!));
      if (region && run && run.to >= w && Math.sign(run.u) === Math.sign(here.u)) { run.to = w + SLIDE_WINDOWS; run.speeds.push(here.speed); continue; }
      if (run && (region || run.to <= w)) close();
      if (region) run = { from: w, to: w + SLIDE_WINDOWS, u: here.u, speeds: [here.speed] };
    }
    close();
  });
  return slides.sort((a, b) => b.endSec - b.startSec - (a.endSec - a.startSec) || b.speed - a.speed || a.startSec - b.startSec);
}

/** What a shot's words can say stands still: a vehicle. "It" is left out: it has stopped raining, and it is the camera as often as the car. */
const VEHICLE = String.raw`(?:car|van|taxi|cab|bus|truck|lorry|jeep|suv|vehicle|boat|train)`;
/** Words nothing but a vehicle is said to be: parked, its engine off. */
const ONLY_A_VEHICLE = /\b(?:parked|engine(?:['’]s|\s+is|\s+turned|\s+switched|\s+cut)?\s+off)\b/i;
/**
 * Words a camera or a person is said to be as well, which count only of a vehicle (codex on PR
 * 3507): "the camera is stationary inside the cabin" is a fixed camera in a car that may drive, and
 * "Ade has stopped talking" stops nothing. A stationary or stopped car, a car stationary, stopped or
 * at the kerb, one come to a stop, and one that does not move or stands still.
 */
const VEHICLE_STILL = new RegExp([
  String.raw`\b(?:stationary|stopped|halted)\s+(?:\w+\s+)?${VEHICLE}\b`,
  String.raw`\b${VEHICLE}(?:['’]s)?\s+(?:(?:is|are|was|has|have|had|been|now|sits|stands|stays|remains|waits|just|already|fully|(?:comes|came|come)\s+to\s+a)\s+){0,3}(?:stationary|stopped|halted|stop|at\s+the\s+(?:kerb|curb))\b`,
  String.raw`\b${VEHICLE}\s+(?:(?:does not|doesn['’]t|never|will not|won['’]t)\s+move|(?:stands|stays|sits|is|holds|remains)\s+still)\b`,
].join("|"), "i");

/** Whether the shot's words say the place stands still, from its description and its camera's words, as `askedCamera` reads movement. */
export function askedPlaceStill(words: ReadonlyArray<string | undefined>): boolean {
  return words.some(text => text !== undefined && (ONLY_A_VEHICLE.test(text) || VEHICLE_STILL.test(text)));
}

/**
 * The longest slide, with its speed, its way, from when and where in the frame. A fix only where
 * the shot's words say the place stands still; elsewhere the figure is advice, so a car that
 * drives shows its street going by and one that does not shows that too.
 */
export function judgeOutside(slides: readonly OutsideSlide[], placeStill: boolean): TakeCheck {
  const longest = slides[0];
  if (!longest) return { id: "outside", result: "pass", says: "holds" };
  return { id: "outside", result: placeStill ? "fix" : "pass", says: `slides ${longest.speed} px/s ${longest.toward} from ${sec(longest.startSec)} · ${longest.where}` };
}

// ---------- Lip sync ----------

/** Within this, the take's voice follows the read it was sent; the laid lines of Gold on Gold that read as off sat 60 to 120 ms away. */
const SYNC_MS = 60;

export function judgeSync(result: { lagSec: number | null; follows: boolean }): TakeCheck {
  if (result.lagSec === null || !result.follows) return { id: "lip-sync", result: "fix", says: "does not follow the read" };
  const ms = Math.round(result.lagSec * 100) * 10;
  if (Math.abs(ms) <= SYNC_MS) return { id: "lip-sync", result: "pass", says: `${Math.abs(ms)} ms` };
  return { id: "lip-sync", result: "fix", says: `${ms > 0 ? "late" : "early"} ${Math.abs(ms)} ms` };
}

/**
 * The read a take was sent to follow in time: a performance or a slice of the song, not a voice to
 * sound like. A segment of a pass carries the whole pass's reads, and only the one sent for its
 * own shot is its: held against the pass's first read, every segment but that read's own was
 * measured against another shot's line, from that line's start, and read as not following it.
 */
function syncReference(take: Take): CharacterAudioPlan["references"][number] | null {
  const plan = take.params["audioReferences"] as CharacterAudioPlan | undefined;
  if (!plan || plan.disabled || !Array.isArray(plan.references)) return null;
  const reads = plan.references.filter(ref => ref.intent === "performance-sync");
  const shotOf = (ref: (typeof reads)[number]) => ("master" in ref ? ref.master.shotId : "performance" in ref ? ref.performance.target.shotId : undefined);
  return reads.find(ref => shotOf(ref) === take.coversShots[0]) ?? (take.segment === undefined ? reads[0] ?? null : null);
}

/** The hash a sent read is fenced on: its prepared file's name says it; an unprepared performance carries it. */
function syncReferenceHash(ref: CharacterAudioPlan["references"][number]): string | null {
  const prepared = "prepared" in ref ? ref.prepared?.file.match(/sha256-([a-f0-9]{64})\.wav$/)?.[1] : undefined;
  if (prepared) return `sha256:${prepared}`;
  return "performance" in ref ? ref.performance.provenance.outputHash : null;
}

// ---------- The take, measured ----------

export interface TakeCheckPorts {
  tools: AgentMediaTools;
  speech?: AgentSpeechReader;
  speechReady?: (signal: AbortSignal) => Promise<boolean>;
  /** The same local recogniser's text alone, for a take whose words it cannot place in time. */
  transcribe?: (wav: Uint8Array, signal: AbortSignal) => Promise<string>;
  now: () => string;
}

interface Neighbours { before: { number: number; take: Take } | null; after: { number: number; take: Take } | null }

/** The shot, its scene and the shots either side that have a chosen take, in the scene's order. */
function placeOf(production: ProductionBundle, shotId: string): { scene: SceneRecord; shot: Shot; neighbours: Neighbours } | null {
  for (const scene of production.scenes) {
    let shots: Shot[];
    try { shots = orderedShots(scene); } catch { continue; }
    const index = shots.findIndex(shot => shot.id === shotId);
    if (index < 0) continue;
    const chosen = (at: number) => {
      const shot = shots[at], id = shot ? production.selections[shot.id]?.acceptedTakeId : undefined;
      const take = id ? production.takes.find(candidate => candidate.id === id && takeIsCheckable(production.takes, candidate)) : undefined;
      return take ? { number: at + 1, take } : null;
    };
    return { scene, shot: shots[index]!, neighbours: { before: chosen(index - 1), after: chosen(index + 1) } };
  }
  return null;
}

/** Words a sheet's name can hold that are not the name: "The Driver", "Old Tunde", "Mrs Akinola". */
export const NOT_A_NAME = new Set(["the", "a", "an", "of", "and", "mr", "mrs", "ms", "miss", "dr", "sir", "old", "young", "big", "little"]);

/** The cast's names and aliases as the words a line would say them in. */
export function castNames(sheets: ReadonlyArray<{ type: string; name: string; aliases?: readonly string[] }>): Set<string> {
  return new Set(sheets.filter(sheet => sheet.type === "character").flatMap(sheet => [sheet.name, ...(sheet.aliases ?? [])])
    .flatMap(spokenWords).filter(word => !NOT_A_NAME.has(word)));
}

const SPOKEN_KINDS = new Set(["dialogue", "vo", "voice", "voice-over", "voiceover", "line", "speech"]);

/** The line the shot is meant to carry, when its sound is a spoken one. */
export function lineOf(shot: Shot): string | null {
  const audio = shot.audio;
  if (!audio?.line?.trim() || !SPOKEN_KINDS.has(audio.kind.trim().toLowerCase())) return null;
  return audio.line;
}

/**
 * Whether the shot's sound is the song: its words are lyrics, not a line, and a voice in it is
 * the point (codex on PR 3306). The song kinds `shotSingsToSong` reads, whether or not anyone in
 * the shot sings it, since the song's own voice can be in the take either way.
 */
function singsTheSong(shot: Shot): boolean {
  return shot.audio !== undefined && /^(music|song|sung|singing|sings|lip-?sync)$/i.test(shot.audio.kind.trim());
}

/** A take's picture as the checks read it: the clip's world path and hash, and the window of it that is this take. */
interface Source { path: string; hash: string; startSec: number; endSec: number | null }
function sourceOf(production: ProductionBundle, take: Take): Source | null {
  const found = takeCheckSource(production.takes, take);
  return found && { path: `productions/${production.meta.id}/takes/${found.mediaTakeId}/${found.media}`, hash: found.hash, startSec: found.startSec, endSec: found.endSec };
}

async function streamsOf(tools: AgentMediaTools, path: string, signal: AbortSignal): Promise<{ video: Stream | null; audio: Stream | null; durationSec: number | null }> {
  const inventory = await tools.probe(path, signal);
  return { video: inventory.streams.find(stream => stream.kind === "video") ?? null,
    audio: inventory.streams.find(stream => stream.kind === "audio") ?? null, durationSec: inventory.durationSec };
}

/**
 * A clip's frame at the start or end of its range, as one grey level: how a neighbour's light is
 * read, by the bench and by `scripts/check-clip.mts` (issue 3503).
 */
export async function clipEdgeLevel(tools: AgentMediaTools, path: string, range: { startSec: number; endSec: number | null }, edge: "first" | "last", signal: AbortSignal): Promise<number | null> {
  const { video, durationSec } = await streamsOf(tools, path, signal);
  if (!video || durationSec === null || !tools.grayFrames) return null;
  const start = range.startSec, end = Math.min(durationSec, range.endSec ?? durationSec);
  if (end - start <= .1) return null;
  const from = edge === "first" ? start : Math.max(start, end - .3), read = await tools.grayFrames(path, video, from, Math.min(end, from + .3), { fps: FPS, edge: 64 }, signal);
  const frame = edge === "first" ? read.frames[0] : read.frames[read.frames.length - 1];
  return frame ? meanLevel(frame) : null;
}

/** A neighbour's frame at its start or end, as one grey level. */
async function edgeLevel(store: WorldStore, tools: AgentMediaTools, source: Source, edge: "first" | "last", signal: AbortSignal): Promise<number | null> {
  return withContainedProductionMedia(store.dir, source.path, source.hash, signal, snapshot => clipEdgeLevel(tools, snapshot.path, source, edge, signal)).catch(() => null);
}

/** Across a cut or a dissolve there is no move to find, only another picture: the steps of the camera's path that cross one. */
function acrossOf(cuts: readonly number[], dissolves: ReadonlyArray<{ startSec: number; endSec: number }>): Set<number> {
  const across = new Set(cuts.map(at => Math.round(at * FPS) - 1));
  for (const dissolve of dissolves) for (let k = Math.floor(dissolve.startSec * FPS) - 1; k <= Math.ceil(dissolve.endSec * FPS); k++) across.add(k);
  return across;
}

/** The camera's path over a take's frames, with the steps across a cut or a dissolve left out. */
function pathAcross(picture: { frames: Uint8Array[]; width: number; height: number }, across: ReadonlySet<number>): Array<{ dx: number; dy: number }> {
  return cameraPath(picture.frames, picture.width, picture.height).map((step, i) => (across.has(i) ? { dx: 0, dy: 0 } : step));
}

/** The window of a clip its checks read: from where its range starts, to its end or its range's, a minute at most. */
export function checkedWindow(range: { startSec: number; endSec: number | null }, durationSec: number): { start: number; stop: number } {
  const start = Math.min(range.startSec, durationSec);
  return { start, stop: Math.min(durationSec, range.endSec ?? durationSec, start + MAX_SEC) };
}

/** What the shot asks that a take's picture is judged by. */
export interface PictureAsk {
  /** The camera's movement words, as `askedCamera` reads them. */
  movement: string | undefined;
  /** Whether the shot names anyone: stillness is of people (issue 3452), and a view may hold still. */
  named: boolean;
  /** Whether its words say the place stands still (`askedPlaceStill`): the outside is then a fix (issue 3502). */
  placeStill: boolean;
  /** Which edges of a board's segment are where its plan put them rather than where its picture cuts (issue 3410). */
  planEdges?: { start: boolean; end: boolean };
}

/** The items the picture answers alone, when only some are wanted: a record completed measures what it owes. */
const PICTURE_ONLY: ReadonlySet<TakeCheckId> = new Set(["stillness", "outside"]);

/**
 * The checks a take's picture answers alone: cuts and dissolves inside, the camera, stillness where
 * the shot names someone and the view outside, with the grey level of its first and last frames,
 * which the light is judged by. One read of the picture, ten frames a second; a dissolve found in it
 * is then placed on the clip's own frames (#3358), and a read of those that fails leaves it where
 * the tenths found it. With `only` (stillness, the outside or both) those alone are judged and
 * nothing more is read: the cuts and dissolves they leave out are the ones the tenths find, a frame
 * or two from where the full measure places a dissolve.
 *
 * A take landing, a record completed and `scripts/check-clip.mts` (issue 3503), which checks a clip
 * the Studio did not make, all measure the picture here, so they measure it alike. Times are from
 * `startSec`.
 */
export async function measurePicture(tools: AgentMediaTools, path: string, video: Stream, startSec: number, stopSec: number, ask: PictureAsk, signal: AbortSignal,
  only?: ReadonlySet<TakeCheckId>): Promise<{ items: TakeCheck[]; level: { first: number; last: number } | null }> {
  if (!tools.grayFrames) throw new Error("The host cannot read the picture.");
  const wanted = (id: TakeCheckId) => only === undefined || only.has(id), end = stopSec - startSec;
  const picture = await tools.grayFrames(path, video, startSec, stopSec, { fps: FPS, edge: EDGE }, signal);
  const coarse = findDissolves(picture.frames, picture.width, picture.height, FPS);
  const cuts = outsideDissolves(findCuts([...frameMotion(picture.frames)], FPS), coarse);
  const dissolves: Array<{ startSec: number; endSec: number }> = [];
  for (const found of coarse) {
    if (only !== undefined) { dissolves.push(found); continue; }
    /*
     * A dissolve the model made between two of its shots (#3358), placed on the take's own frames:
     * every frame from a fifth of a second before it to a fifth after. A step of a dissolve between
     * two still, sharp pictures can be as large as a cut's: a cut inside one is the dissolve.
     */
    const from = Math.max(0, found.startSec - .2), to = Math.min(end, found.endSec + .2);
    const own = await tools.grayFrames(path, video, startSec + from, startSec + to, { fps: null, edge: EDGE, times: true }, signal)
      .catch((error: unknown) => { if (signal.aborted) throw error; return null; });
    const placed = own?.times ? placeDissolve(own.frames, own.times, own.width, own.height) : null;
    dissolves.push(placed ? { startSec: from + placed.startSec, endSec: from + placed.endSec } : found);
  }
  const items: TakeCheck[] = [];
  if (wanted("cuts-inside")) items.push(judgeCuts(cuts, end, dissolves, ask.planEdges));
  const across = acrossOf(cuts, dissolves), steps = pathAcross(picture, across);
  if (wanted("camera")) items.push(judgeCamera(steps, picture.width, askedCamera(ask.movement)));
  if (wanted("stillness") && ask.named) items.push(judgeStillness(stillHolds(picture.frames, picture.width, picture.height, steps, across)));
  if (wanted("outside")) items.push(judgeOutside(outsideSlides(picture.frames, picture.width, picture.height, steps, across), ask.placeStill));
  const first = picture.frames[0], last = picture.frames[picture.frames.length - 1];
  return { items, level: first && last ? { first: meanLevel(first), last: meanLevel(last) } : null };
}

/** What the shot asks of the picture, from its words, its scene's look and its cast. */
function pictureAsk(store: WorldStore, production: ProductionBundle, take: Take, scene: SceneRecord, shot: Shot): PictureAsk {
  const movement = shot.framing?.movement ?? sceneUnderLook(scene, production.meta.look).defaults?.movement;
  return { movement, named: shotCast(scene, shot, store.getBundle().sheets).length > 0, placeStill: askedPlaceStill([shot.description, shot.camera, movement]),
    planEdges: segmentPlanEdges(production.takes, take) };
}

/**
 * What a take's checks owe and nothing else (issue 3452): the items added since they were made,
 * measured and laid into the record they complete. Stillness and the outside (issue 3502), the
 * ones there are, need the picture alone: no speech is recognised, no sync read and no neighbour
 * opened again, so a world's checked takes complete as the bench shows them for one decode each,
 * and none for stillness alone on a shot that names nobody. Null when the take has no current
 * checks to complete, or owes something only the full measure makes; the record itself when it
 * owes nothing.
 */
export async function completeTakeChecks(store: WorldStore, productionId: string, takeId: string, ports: TakeCheckPorts, signal: AbortSignal): Promise<TakeChecksRecord | null> {
  const { tools } = ports;
  const production = store.getBundle().productions.find(p => p.meta.id === productionId);
  const take = production?.takes.find(candidate => candidate.id === takeId);
  const record = production && take ? currentTakeChecks(production, take) : null;
  const source = production && take ? sourceOf(production, take) : null;
  if (!production || !take || !record || !source || !tools.grayFrames) return null;
  const owed = takeChecksOwed(record);
  if (owed.length === 0) return record;
  if (owed.some(id => !PICTURE_ONLY.has(id))) return null;
  const place = placeOf(production, take.coversShots[0]!);
  if (!place) return null;
  const ask = pictureAsk(store, production, take, place.scene, place.shot);
  // Stillness owed on a shot that names nobody is its skip, which needs no picture.
  const measure = new Set(owed.filter(id => id !== "stillness" || ask.named));
  const measured = measure.size === 0 ? [] : await withContainedProductionMedia(store.dir, source.path, source.hash, signal, async snapshot => {
    const { video, durationSec } = await streamsOf(tools, snapshot.path, signal);
    if (!video || durationSec === null || durationSec <= 0) throw new Error("The take has no picture to measure.");
    const { start, stop } = checkedWindow(source, durationSec);
    if (stop - start <= .2) throw new Error("The take's range of its clip is too short to measure.");
    return (await measurePicture(tools, snapshot.path, video, start, stop, ask, signal, measure)).items;
  });
  const items = [...record.items, ...measured].sort((a, b) => TAKE_CHECKS.indexOf(a.id) - TAKE_CHECKS.indexOf(b.id));
  const skipped: TakeCheckSkip[] = owed.includes("stillness") && !ask.named ? [...record.skipped, { id: "stillness", reason: "no-person" }] : record.skipped;
  return TakeChecksRecordSchema.parse({ ...record, ts: ports.now(), items, skipped });
}

/**
 * Measure one take. Null when it is not one the checks measure (a still, a voice, a pass covering
 * several shots) or the host has no picture tools; otherwise every item measured or skipped with a
 * reason. A segment of a pass is measured over its own range of the pass's clip, and every time
 * it reports is from the segment's start.
 */
export async function measureTake(store: WorldStore, productionId: string, takeId: string, ports: TakeCheckPorts, signal: AbortSignal): Promise<TakeChecksRecord | null> {
  const { tools } = ports;
  const production = store.getBundle().productions.find(p => p.meta.id === productionId);
  const take = production?.takes.find(candidate => candidate.id === takeId);
  const source = production && take ? sourceOf(production, take) : null;
  if (!production || !take || !source || !tools.grayFrames) return null;
  const place = placeOf(production, take.coversShots[0]!);
  if (!place) return null;
  const items: TakeCheck[] = [], skipped: TakeCheckSkip[] = [];
  const names = castNames(store.getBundle().sheets);
  const ask = pictureAsk(store, production, take, place.scene, place.shot);
  // Stillness is of people (issue 3452): a shot that names nobody is a view, and a view may hold still.
  if (!ask.named) skipped.push({ id: "stillness", reason: "no-person" });
  const sync = syncReference(take);
  // Set inside the read below; cast so the checker does not keep them at their first null.
  let level = null as { first: number; last: number } | null;
  let takeSound = null as Float32Array | null;
  let returnSpeech: TakeChecksRecord["returnSpeech"];
  await withContainedProductionMedia(store.dir, source.path, source.hash, signal, async snapshot => {
    const { video, audio, durationSec } = await streamsOf(tools, snapshot.path, signal);
    if (!video || durationSec === null || durationSec <= 0) throw new Error("The take has no picture to measure.");
    const { start, stop } = checkedWindow(source, durationSec);
    if (stop - start <= .2) throw new Error("The take's range of its clip is too short to measure.");
    const quietly = <T,>(read: Promise<T>) => read.catch((error: unknown) => { if (signal.aborted) throw error; return null; });
    const picture = await measurePicture(tools, snapshot.path, video, start, stop, ask, signal);
    items.push(...picture.items);
    level = picture.level;
    // The sound is read only as far as it runs: a clip with six seconds of picture and four of
    // sound had its reads refused, and the refusal took the picture's checks with it (codex on
    // PR 3306). A read of the sound that fails leaves those checks as they are, the sound's skipped.
    const soundStop = audio ? Math.min(stop, audio.durationSec ?? stop) : start, soundEnd = soundStop - start;
    const segment = take.segment;
    const pass = take.provider !== "topview" ? undefined : !segment ? take
      : production.takes.find(item => item.id === segment.passTakeId && item.jobId === take.jobId);
    const request = pass && TopviewDecisionSchema.safeParse(pass.params.topviewDecision).data?.request;
    const span = request && returnSpeechWindow(production.takes, take, request);
    const from = span?.startSec ?? start;
    let to = span ? Math.min(span.endSec, durationSec, audio?.durationSec ?? durationSec) : soundStop;
    // A screenplay line can run across shots with no dialogue in their
    // notes. Judge the same interval we listened to against the sent Score.
    const cues = request?.dialogueCues?.length
      ? request.dialogueCues.filter(cue => cue.endFrame > from * request.frameRate + 1e-6 &&
        cue.startFrame < (span?.endSec ?? stop) * request.frameRate - 1e-6) : undefined;
    const line = cues ? cues.map(cue => cue.text).join(" ") || null : lineOf(place.shot);
    if (singsTheSong(place.shot)) {
      skipped.push({ id: "words", reason: "sung" }, { id: "unwritten-voice", reason: "sung" });
    } else if (!audio || soundEnd <= 0 || to - from < .5) {
      skipped.push({ id: "unwritten-voice", reason: "no-sound" });
      if (line !== null) skipped.push({ id: "words", reason: "no-sound" });
    } else if (!ports.speech || !tools.speechAudio || (ports.speechReady && !await ports.speechReady(signal))) {
      skipped.push({ id: "unwritten-voice", reason: "unavailable" });
      if (line !== null) skipped.push({ id: "words", reason: "unavailable" });
    } else {
      /*
       * A take nobody speaks in comes back from the recogniser with no words, which the speech
       * profile (a transcript of at least one word) refuses. On 0.5.136 that read three silent
       * Gold on Gold takes as "unavailable" when the answer was "nothing heard": a pass for a
       * voice nobody wrote, a fix for a line that was never said. The empty answer is kept as such.
       */
      const speech = ports.speech;
      const measure = async (bytes: Uint8Array, at: number, durationSec: number): Promise<AcousticWord[]> => {
        let silent = false;
        const read: AgentSpeechReader = async (wav, readSignal) => {
          const answer = await speech(wav, readSignal);
          if (Array.isArray(answer?.words) && answer.words.length === 0) silent = true;
          return answer;
        };
        const part = await recognizeAgentSpeech({ bytes, durationSec, streamIndex: audio.index,
          sourceStartSec: at, viewStartSec: at, read, signal }).catch(error => {
            if (signal.aborted || !silent) throw error;
            return null;
          });
        // Whisper can emit a single marker for a quiet insert. Keep actual
        // words, and withhold timing if the audio suggests a voice instead.
        if (take.provider === "topview" && part?.engine?.id === MEASURED_WORD_TIMING_ENGINE &&
          part.text.trim() === "[BLANK_AUDIO]" && part.words.length === 1 && part.words[0]!.text.trim() === "[BLANK_AUDIO]") {
          const { samples, rate } = readSpeechWav(bytes);
          if (voicedStretches(samples, rate).stretches.length) throw new Error("Check the sound for unrecognized speech.");
          return [];
        }
        return part?.words.map(w => ({ text: w.text, probability: w.probability, startSec: w.sourceStartSec, endSec: w.sourceEndSec })) ?? [];
      };
      const derivative = await quietly(tools.speechAudio(snapshot.path, audio, from, to, signal));
      let heard: HeardWord[] | null = derivative === null ? null : await quietly(measure(derivative.bytes, 0, derivative.durationSec));
      // The local aligner can refuse a silent insert because it has no
      // word to time. A quiet mono mix could hide opposing channels.
      // Require a complete decode with zero peak on every original channel.
      // The container can report a sample short. Check through the
      // picture boundary and use it only when all those samples decode.
      if (take.provider === "topview" && line === null && heard === null && derivative && !span) {
        const original = await quietly(tools.audio(snapshot.path, audio, start, stop, signal));
        if (original && original.streamIndex === audio.index && original.sampleRate === audio.sampleRate &&
          original.channels.length === audio.channels && Math.abs(original.sampleFrames - (stop - start) * original.sampleRate) < 1e-6 &&
          original.channels.every(channel => channel.samplePeakDbfs === null)) {
          heard = [];
          to = stop;
        }
      }
      // R-65. Keep word times relative to the measured interval. A picture
      // cut inside a line must not split the recognizer's audio halfway through a word.
      if (take.provider === "topview" && derivative && heard?.length) {
        const endSec = heard.at(-1)?.endSec;
        const exchange = endSec && cues?.every(cue => cue.wholeReading) ? { lines: cues.map(cue => cue.text), endSec } : undefined;
        const repeated = await quietly(repeatedSpeech(derivative.bytes, heard, words => words.map(w => w.text).join(" "), measure, exchange));
        if (repeated === null) heard = null;
        else if (repeated) heard = repeated.flat();
      }
      // Text fallback has no acoustic timestamps and cannot locate an event on the source clock.
      if (take.provider === "topview" && heard !== null && heard.length <= 512) {
        const evidence = ReturnSpeechSchema.safeParse({ startSec: from, endSec: to,
          words: heard.map(({ text, startSec, endSec, probability }) => ({ text, startSec, endSec, probability })) });
        if (evidence.success) returnSpeech = evidence.data;
      }
      // Count a shared line in full, but never suggest a trim in the
      // neighbouring shot. The stored evidence keeps its source times.
      if (span && heard) heard = heard.map(word => {
        if (word.startSec === null) return word;
        const at = from + word.startSec - start;
        return { ...word, startSec: at >= 0 && at < soundEnd ? at : null };
      });
      /*
       * The recogniser refuses a take when it cannot place a word in time ("a word has no usable
       * timing or an unresolved pause"): on 0.5.137 that was shot 4 of Gold on Gold, a Pidgin line
       * with a beat in it, and its words read "unavailable". Its text alone still says whether the
       * line was spoken, so the words are judged from it; a voice nobody wrote then says where.
       */
      if (heard === null && derivative !== null && ports.transcribe) {
        const text = await quietly(ports.transcribe(derivative.bytes, signal));
        if (text !== null) heard = spokenWords(text).map(word => ({ text: word, startSec: null, probability: 1 }));
      }
      if (heard === null) {
        skipped.push({ id: "unwritten-voice", reason: "unavailable" });
        if (line !== null) skipped.push({ id: "words", reason: "unavailable" });
      } else {
        const judged = judgeWords(line, heard, names);
        if (judged.words) items.push(judged.words);
        items.push(judged.voice);
      }
    }
    if (line === null && !items.some(item => item.id === "words") && !skipped.some(item => item.id === "words")) skipped.push({ id: "words", reason: "no-line" });
    if (sync && audio && soundEnd >= .5 && tools.monoAudio) takeSound = await quietly(tools.monoAudio(snapshot.path, audio, start, soundStop, 16_000, signal));
  });
  if (!sync) skipped.push({ id: "lip-sync", reason: "no-voice-sent" });
  else {
    const expected = syncReferenceHash(sync);
    const reference = expected && takeSound && tools.monoAudio ? await withContainedProductionMedia(store.dir, referenceAudioMediaPath(sync), expected, signal, async snapshot => {
      const { audio, durationSec } = await streamsOf(tools, snapshot.path, signal);
      return audio && durationSec ? tools.monoAudio!(snapshot.path, audio, 0, Math.min(durationSec, MAX_SEC), 16_000, signal) : null;
    }).catch(() => null) : null;
    if (!reference || !takeSound) skipped.push({ id: "lip-sync", reason: "unavailable" });
    else items.push(judgeSync(measureSoundtrackSync(takeSound, reference, 16_000, .6)));
  }
  const beforeSource = place.neighbours.before ? sourceOf(production, place.neighbours.before.take) : null;
  const afterSource = place.neighbours.after ? sourceOf(production, place.neighbours.after.take) : null;
  const [before, after] = await Promise.all([
    beforeSource ? edgeLevel(store, tools, beforeSource, "last", signal) : null,
    afterSource ? edgeLevel(store, tools, afterSource, "first", signal) : null,
  ]);
  const light = level === null ? null : judgeLight(level, before === null ? null : { number: place.neighbours.before!.number, last: before },
    after === null ? null : { number: place.neighbours.after!.number, first: after });
  if (light) items.push(light);
  else skipped.push({ id: "light", reason: "no-neighbour" });
  items.sort((a, b) => TAKE_CHECKS.indexOf(a.id) - TAKE_CHECKS.indexOf(b.id));
  return TakeChecksRecordSchema.parse({ schemaVersion: 1, kind: "after-take", ts: ports.now(), takeId: take.id, shotId: take.coversShots[0],
    sourceHash: source.hash, items, skipped, ...(returnSpeech ? { returnSpeech } : {}) });
}

const queues = new WeakMap<WorldStore, Promise<unknown>>();

/**
 * Measure a take and record what was found, one take at a time in a world: each is a decode of a
 * clip's picture and sound, and a scene's takes landing together must not decode at once. With
 * `owed`, only what its checks are from before is measured and laid into them, and a take with no
 * checks to complete is measured whole; nothing is written for checks that owe nothing.
 */
export function checkTake(store: WorldStore, productionId: string, takeId: string, ports: TakeCheckPorts, signal: AbortSignal,
  options: { owed?: boolean } = {}): Promise<"checked" | "not-checkable" | "changed"> {
  const run = (queues.get(store) ?? Promise.resolve()).then(async () => {
    signal.throwIfAborted();
    if (options.owed) {
      const production = store.getBundle().productions.find(p => p.meta.id === productionId), take = production?.takes.find(candidate => candidate.id === takeId);
      const current = production && take ? currentTakeChecks(production, take) : null;
      if (current !== null && takeChecksOwed(current).length === 0) return "checked" as const;
    }
    const record = (options.owed ? await completeTakeChecks(store, productionId, takeId, ports, signal) : null) ?? await measureTake(store, productionId, takeId, ports, signal);
    if (record === null) return "not-checkable" as const;
    signal.throwIfAborted();
    return await recordTakeChecks(store, productionId, record) ? "checked" as const : "changed" as const;
  });
  queues.set(store, run.catch(() => {}));
  return run;
}

/**
 * Add a take's checks to the production's record of them, if the take is still what was measured.
 * Appended, as dialogue feedback is: the newest line for a take is its checks.
 */
export async function recordTakeChecks(store: WorldStore, productionId: string, record: TakeChecksRecord): Promise<boolean> {
  const filed = await store.ownedWrite(async () => {
    const production = store.getBundle().productions.find(p => p.meta.id === productionId);
    const take = production?.takes.find(candidate => candidate.id === record.takeId);
    if (!production || !take || takeCheckSource(production.takes, take)?.hash !== record.sourceHash) return false;
    const path = await audioWorldPath(store.dir, `productions/${productionId}/take-checks.jsonl`, true);
    const raw = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });
    // A torn last line is left for repair rather than glued to the next record.
    if (raw && !raw.endsWith("\n")) throw new Error("The take checks need repair before more are added.");
    await appendFlushed(path, `${JSON.stringify(TakeChecksRecordSchema.parse(record))}\n`);
    return true;
  });
  if (filed) await tryWorkingReturn(store, productionId, record.takeId);
  return filed;
}
