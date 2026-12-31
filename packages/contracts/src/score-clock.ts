import { DEFAULT_SHOT_SEC, type Shot } from "./scene.js";
import type { ScoreLine } from "./arke-score.js";
import type { ScoreSound } from "./score-record.js";
import type { ProductionBundle } from "./client-state.js";
import type { ArtifactSidecar } from "./artifact.js";
import { scoreReadings } from "./score-readings.js";

/*
 * A beat, or a shot, on its clock (design turn 292b, 292g): where each line, each look and each
 * sound falls in seconds, read from the shots' lengths and the lines' staves. The Direct view draws
 * it, a shot's Direction draws its own, and the translator times WHAT HAPPENS by it, so the three
 * agree on when a glance comes.
 *
 * Seconds are estimated where nothing is measured: a spoken line from its words, an action from
 * its stave's `sec`, a pause from its cue. Within a shot the lines run one after another from its
 * start, each after its pause; lines that would run past the shot's end are pressed to fit it, so a
 * line never sits on the next shot's picture.
 */

/** Seconds a line takes to say, from its words: about two and a half words a second, and a breath. */
export function spokenSec(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(0.6, Math.round((words / 2.6 + 0.3) * 10) / 10);
}

/** Seconds a line or an action takes: its stave's own, else from its words (an action reads slower). */
export function lineSec(line: Pick<ScoreLine, "kind" | "text" | "staves">): number {
  if (line.staves?.sec !== undefined) return line.staves.sec;
  return line.kind === "action" ? Math.min(4, Math.max(1, spokenSec(line.text))) : spokenSec(line.text);
}

/** The pause before a line: its stave's, a second after a beat, none on the cue; an overlap starts under the line before. */
function pauseBefore(line: Pick<ScoreLine, "staves">): number {
  if (line.staves?.cue === "overlap") return -0.3;
  return line.staves?.pauseSec ?? (line.staves?.cue === "after" ? 1 : 0);
}

export interface ClockSpan { start: number; end: number }
export interface ClockCut extends ClockSpan { shotId: string; letter?: string }
export interface ClockLine extends ClockSpan { key: string; cutFrames?: ClockSpan }
export interface ClockLook extends ClockSpan { who: string; at: string; glance: boolean; lineKey: string }
export interface ClockCue { text: string; at: number; cutFrame?: number }
export interface Clock {
  lengthSec: number;
  cut: ClockCut[];
  lines: ClockLine[];
  looks: ClockLook[];
  cues: ClockCue[];
}

const round = (n: number) => Math.round(n * 100) / 100;

/** A beat can start with a pre-lap or finish on the next picture. Leave
 * those seconds on the ruler. Never compress a recording into its shot. */
function savedClock(production: ProductionBundle, sceneId: string, shots: readonly { id: string }[], lines: readonly ScoreLine[], artifacts?: readonly ArtifactSidecar[]) {
  const readings = scoreReadings(production, sceneId, lines, artifacts);
  if (!readings) return null;
  // A beat may start halfway through the previous beat's picture.
  const ids = new Set(shots.map(shot => shot.id));
  for (const line of lines) if (line.shotId && readings.byLine.has(line.key)) ids.add(line.shotId);
  const cuts = readings.slots.filter(slot => slot.sceneId === sceneId && ids.has(slot.shotId));
  // A new storyboard angle has no Cut time yet. Its lines can rehearse after
  // the placed pictures without replacing their measured dialogue or cues.
  if (!cuts.length || new Set(cuts.map(slot => slot.shotId)).size !== cuts.length ||
    cuts.some((slot, i) => i > 0 && slot.startSec !== cuts[i - 1]!.endSec)) return null;
  const origin = Math.min(cuts[0]!.startSec, ...Array.from(readings.byLine.values(), item => item.start));
  return { cuts, origin, byLine: readings.byLine, rate: readings.rate, linked: readings.linked };
}

/**
 * The clock of a run of shots and the lines they play. Each shot holds its span; the lines it
 * covers run inside it. A line no shot covers yet follows the last span, at its own length, so an
 * unmade line is still on the clock where the script has it.
 */
export function scoreClock(input: {
  shots: readonly Pick<Shot, "id" | "durationSec">[];
  lines: readonly ScoreLine[];
  setUpOf?: ReadonlyMap<string, string>;
  sound?: ScoreSound;
  saved?: { production: ProductionBundle; sceneId: string; artifacts?: readonly ArtifactSidecar[] };
}): Clock {
  const saved = input.saved && savedClock(input.saved.production, input.saved.sceneId, input.shots, input.lines, input.saved.artifacts);
  const cut: ClockCut[] = [];
  let at = 0;
  const shots: typeof input.shots = saved ? saved.cuts.map(slot => ({ id: slot.shotId })) : input.shots;
  for (const shot of shots) {
    const length = shot.durationSec ?? DEFAULT_SHOT_SEC;
    const letter = input.setUpOf?.get(shot.id);
    const slot = saved?.cuts[cut.length];
    const start = saved && slot ? slot.startSec - saved.origin : round(at);
    const end = saved && slot ? slot.endSec - saved.origin : round(at + length);
    cut.push({ shotId: shot.id, start, end, ...(letter === undefined ? {} : { letter }) });
    at = saved ? end : at + length;
  }
  const spanOf = new Map(cut.map((span) => [span.shotId, span]));
  const placed: ClockLine[] = [];
  const byShot = new Map<string, ScoreLine[]>();
  for (const line of input.lines) if (line.shotId !== undefined && spanOf.has(line.shotId)) byShot.set(line.shotId, [...(byShot.get(line.shotId) ?? []), line]);
  for (const span of cut) {
    const own = byShot.get(span.shotId) ?? [];
    if (own.length === 0) continue;
    // Laid out at their own lengths from the shot's start, an overlap starting under the line before
    // it (never before the shot), then pressed to fit the shot if they run past it.
    let t = 0;
    let total = 0;
    const natural = own.map((line) => {
      const start = Math.max(0, t + pauseBefore(line));
      const end = start + lineSec(line);
      t = end;
      total = Math.max(total, end);
      return { line, start, end };
    });
    const room = span.end - span.start;
    const scale = total > room ? room / total : 1;
    for (const entry of natural) placed.push({ key: entry.line.key, start: round(span.start + entry.start * scale), end: round(span.start + entry.end * scale) });
  }
  // Lines with no shot on this clock follow its end, in the script's order.
  let tail = at;
  let last = at;
  for (const line of input.lines) {
    if (line.shotId !== undefined && spanOf.has(line.shotId)) continue;
    const start = Math.max(at, tail + pauseBefore(line));
    const end = start + lineSec(line);
    placed.push({ key: line.key, start: round(start), end: round(end) });
    tail = end;
    last = Math.max(last, end);
  }
  const order = new Map(input.lines.map((line, index) => [line.key, index]));
  placed.sort((a, b) => order.get(a.key)! - order.get(b.key)!);
  if (saved) for (const span of placed) {
    const read = saved.byLine.get(span.key);
    if (!read) continue;
    span.start = read.start - saved.origin;
    span.end = read.end - saved.origin;
    span.cutFrames = read.frames;
    last = Math.max(last, span.end);
  }
  const lengthSec = saved ? last : round(last);

  // A look holds from its moment until the same person looks somewhere else, across lines, or to the
  // clock's end; a glance is given once and held a short while. The moments are taken in time order:
  // a line's looks need not be listed in it (codex on PR 3518).
  const lineOf = new Map(input.lines.map((line) => [line.key, line]));
  const moments = placed.flatMap((span) => (lineOf.get(span.key)!.staves?.looks ?? []).map((look) => ({
    look, lineKey: span.key, start: Math.min(span.end, span.start + (look.atSec ?? 0)),
  }))).sort((a, b) => a.start - b.start);
  const looks: ClockLook[] = moments.map((moment, index) => {
    const next = moments.slice(index + 1).find((later) => later.look.who === moment.look.who);
    const until = next?.start ?? lengthSec;
    const end = moment.look.glance === true ? Math.min(until, moment.start + 0.6) : until;
    return { who: moment.look.who, at: moment.look.at, glance: moment.look.glance === true, lineKey: moment.lineKey, start: round(moment.start), end: round(Math.max(end, moment.start + 0.2)) };
  });
  const startOf = new Map(placed.map((span) => [span.key, span.start]));
  const cues: ClockCue[] = (input.sound?.cues ?? []).flatMap((cue) => {
    const line = input.lines.find((candidate) => candidate.blockId === cue.blockId);
    const cutFrame = line && saved?.byLine.get(line.key)?.cueFrame;
    if (saved && cutFrame !== undefined) return [{ text: cue.text, at: Math.max(0, cutFrame / saved.rate - saved.origin), cutFrame }];
    const start = line === undefined ? undefined : startOf.get(line.key);
    return start === undefined ? [] : [{ text: cue.text, at: start }];
  });
  if (saved) for (const { text, cutFrame } of saved.linked.values()) {
    cues.push({ text, at: Math.max(0, cutFrame / saved.rate - saved.origin), cutFrame });
  }
  return { lengthSec, cut, lines: placed, looks, cues };
}
