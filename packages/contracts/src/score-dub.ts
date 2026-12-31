import type { SoundBoard } from "./score-sound.js";
import { basePictureTrack, type ProductionTimeline } from "./timeline.js";

/*
 * The dub (design turn 294, step 4; SPEC-036 R-53): Seed Audio 1.5's video dubbing re-performs a
 * scene's lines in time with its cut picture, from the speakers' voice samples and a prompt. The
 * prompt is made from the Score's cues by code and never written by hand (turn 294 rule 7): each
 * line and each effect at its second, the room, and no music, which is made apart (rule 10).
 *
 * The model takes a picture of 4 to 360 s, so a longer scene is dubbed in parts cut at a shot, and a
 * part also ends where its prompt would run past what the model reads. Times in a part's prompt are
 * seconds from the part's first frame, which is the first frame of the video it is sent.
 *
 * The form is the one that worked on the film by hand (December 2026): the creek's names exchange
 * came back with every line, each speaker right by pitch, the starts within 0.2 s of the mouths.
 */

export const DUB_PICTURE_SEC = { min: 4, max: 360 } as const;
/**
 * The longest part the Studio sends. The model takes 360 s, but its picture goes inline, at most
 * 48 MB, and three minutes of the review picture (1280 x 720) stays well inside that.
 */
export const DUB_PART_SEC = 180;
/**
 * Voice clips a dub takes: the model reads six, each 2 to 30 s and 180 s in all, but a job's reviewed
 * media are six files at most and the picture is one of them, so a dub carries five.
 */
export const DUB_VOICES_MAX = 5;
export const DUB_SAMPLE_SEC = { min: 2, max: 30, total: 180 } as const;
/** What the model reads of a prompt (fal's schema, read 18 December 2026). */
export const DUB_PROMPT_CHARS = 10_000;

/** A person who speaks in the scene: their name, and how their voice is, in a few words, where it is known. */
export interface DubSpeaker { sheetId: string; name: string; note?: string }

/** A stretch of the scene's cut dubbed in one job, in the scene's seconds: whole shots. */
export interface DubPart { fromSec: number; toSec: number }

export interface DubPartPlan extends DubPart {
  /** The speakers it is sent the voices of, in reference order: reference 1 is the first. */
  speakers: DubSpeaker[];
  lines: number;
  /** Lines no cue times, sent where the board draws them. */
  untimed: number;
  effects: number;
  room: boolean;
  prompt: string;
}

export interface DubPlan {
  parts: DubPartPlan[];
  /** What stands in the way of the dub, in words; empty when it can be sent. */
  refusals: string[];
}

const tenth = (sec: number) => (Math.round(sec * 10) / 10).toFixed(1);
const LOUD: Record<string, string> = { soft: "soft", loud: "loud" };
const NEAR: Record<string, string> = { close: "close", far: "far off", room: "across the room" };
const sentence = (text: string) => { const said = text.trim(); return /[.!?…]$/.test(said) ? said : `${said}.`; };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One part's prompt and what it carries. */
function partPlan(board: SoundBoard, part: DubPart, speakers: ReadonlyMap<string, DubSpeaker>, acting: (blockId: string) => string | undefined): DubPartPlan {
  const inside = (at: number) => at >= part.fromSec - 1e-6 && at < part.toSec - 1e-6;
  const at = (sec: number) => tenth(sec - part.fromSec);
  const lines = board.lanes.flatMap(lane => lane.lines).filter(line => inside(line.atSec)).sort((a, b) => a.atSec - b.atSec);
  const order: string[] = [];
  for (const line of lines) if (!order.includes(line.speaker)) order.push(line.speaker);
  const named = order.map(id => speakers.get(id) ?? { sheetId: id, name: id });
  // An effect that began in the part before and still sounds is said again from this part's start (codex on PR 3731).
  const effects = board.cues.filter(cue => cue.spot.lane === "effect" && !cue.outside && cue.atSec !== undefined &&
    (inside(cue.atSec) || (cue.endSec !== undefined && cue.atSec < part.fromSec && cue.endSec > part.fromSec + 1e-6)));
  // A bed placed with no end is the scene's; one with an end is said only where it sounds (codex on PR 3731).
  const beds = board.cues.filter(cue => cue.spot.lane === "room" && cue.spot.dip !== true && !cue.outside && cue.spot.what !== undefined &&
    cue.atSec !== undefined && cue.atSec < part.toSec - 1e-6 && (cue.endSec ?? board.sec) > part.fromSec + 1e-6);
  const dips = board.cues.filter(cue => cue.spot.lane === "room" && cue.spot.dip === true && !cue.outside && cue.atSec !== undefined && cue.atSec < part.toSec && (cue.endSec ?? board.sec) > part.fromSec);

  const head = ["Re-perform the lines in time with the picture, in the same places as the voices in this video, and play each sound at its time, in seconds from the start of the video. No music."];
  named.forEach((speaker, index) => head.push(`${speaker.name} (reference ${index + 1})${speaker.note === undefined || speaker.note.trim() === "" ? "." : `: ${sentence(speaker.note)}`}`));
  const falls = dips.map(dip => `It falls away from ${at(Math.max(part.fromSec, dip.atSec!))} to ${at(Math.min(part.toSec, dip.endSec ?? board.sec))}.`);
  beds.forEach((bed, index) => {
    const whole = bed.spot.endSec === undefined || (bed.atSec! <= part.fromSec + 1e-6 && (bed.endSec ?? board.sec) >= part.toSec - 1e-6);
    const where = whole ? `the whole ${tenth(part.toSec - part.fromSec)} s` : `from ${at(Math.max(part.fromSec, bed.atSec!))} to ${at(Math.min(part.toSec, bed.endSec ?? board.sec))}`;
    head.push([`Room, ${where}: ${sentence(bed.spot.what!)}`, ...(index === 0 ? falls : [])].join(" "));
  });
  const timed = [
    ...lines.map(line => {
      const who = speakers.get(line.speaker)?.name ?? line.speaker;
      const playing = line.blockId === undefined ? undefined : acting(line.blockId);
      return { sec: line.atSec, text: `${at(line.atSec)} ${who}${playing === undefined ? "" : `, ${playing.trim()}`}: "${line.text.trim()}"` };
    }),
    ...effects.map(cue => {
      const how = [LOUD[cue.spot.loud ?? ""], NEAR[cue.spot.near ?? ""], cue.spot.offScreen === true ? "off screen" : undefined].filter((word): word is string => word !== undefined);
      const from = Math.max(part.fromSec, cue.atSec!);
      const when = cue.endSec === undefined ? at(from) : `${at(from)} to ${at(Math.min(part.toSec, cue.endSec))}`;
      return { sec: from, text: `${when} ${capital((cue.spot.what ?? "").trim().replace(/[.]$/, ""))}${how.length === 0 ? "" : `, ${how.join(", ")}`}.` };
    }),
  ].sort((a, b) => a.sec - b.sec).map(entry => entry.text);
  const prompt = [...head, ...timed, "Nothing else: no music."].join("\n");
  return { ...part, speakers: named, lines: lines.length, untimed: lines.filter(line => !line.timed).length, effects: effects.length, room: beds.length > 0, prompt };
}

/**
 * The scene's dub, planned: its parts (whole shots, each 4 to 360 s and a prompt the model reads
 * whole), each with its prompt and the voices it is sent. `acting` gives a line's playing, from the
 * Score's staves, which the prompt says beside the speaker as the film's dubs did.
 */
export function scoreDubPlan(input: {
  board: SoundBoard;
  speakers: readonly DubSpeaker[];
  acting?: (blockId: string) => string | undefined;
  maxSec?: number;
  maxChars?: number;
}): DubPlan {
  const { board } = input;
  const maxSec = input.maxSec ?? DUB_PART_SEC, maxChars = input.maxChars ?? DUB_PROMPT_CHARS;
  const speakers = new Map(input.speakers.map(speaker => [speaker.sheetId, speaker]));
  const acting = input.acting ?? (() => undefined);
  const refusals: string[] = [];
  if (board.cues.some(cue => cue.spot.followWord && cue.outside)) {
    return { parts: [], refusals: ["Check the first word and make sure each linked sound fits in the scene before dubbing."] };
  }
  if (board.sec < DUB_PICTURE_SEC.min) return { parts: [], refusals: [`The scene is ${tenth(board.sec)} s on the cut; a dub needs at least ${DUB_PICTURE_SEC.min} s of picture.`] };
  // Each part takes whole shots while its picture and its prompt fit; a shot that alone is longer than
  // the model takes is cut where the model stops. No part ends inside a timed line: the line would be
  // asked for whole in one request and be missing, with its voice, from the next, and the model cannot
  // carry one delivery across two (codex on PR 3731). A line no cue times is only drawn, so it moves no cut.
  const timedLines = board.lanes.flatMap(lane => lane.lines).filter(line => line.timed);
  const across = (sec: number) => timedLines.find(line => line.atSec < sec - 1e-6 && line.endSec > sec + 1e-6);
  const ends = board.shots.map(shot => shot.atSec + shot.sec).filter(sec => sec >= board.sec - 1e-6 || across(sec) === undefined);
  const parts: DubPartPlan[] = [];
  let from = 0;
  while (from < board.sec - 1e-6) {
    let best: DubPartPlan | null = null;
    for (const end of ends.filter(sec => sec > from + 1e-6)) {
      if (end - from > maxSec + 1e-6) break;
      const plan = partPlan(board, { fromSec: from, toSec: end }, speakers, acting);
      if (plan.prompt.length > maxChars && best !== null) break;
      best = plan;
      if (plan.prompt.length > maxChars) break;
    }
    if (best === null) {
      // No shot end fits: the cut goes where the model stops, or back to the start of a line running across it.
      let cut = Math.min(board.sec, from + maxSec);
      for (let line = across(cut); line !== undefined && line.atSec > from + 1e-6; line = across(cut)) cut = line.atSec;
      best = partPlan(board, { fromSec: from, toSec: cut }, speakers, acting);
    }
    parts.push(best);
    from = best.toSec;
  }
  // A last part too short for the model joins the one before it where the two fit.
  const last = parts.at(-1), before = parts.at(-2);
  if (last !== undefined && before !== undefined && last.toSec - last.fromSec < DUB_PICTURE_SEC.min) {
    const joined = partPlan(board, { fromSec: before.fromSec, toSec: last.toSec }, speakers, acting);
    if (joined.toSec - joined.fromSec <= maxSec + 1e-6 && joined.prompt.length <= maxChars) parts.splice(-2, 2, joined);
  }
  parts.forEach((part, index) => {
    const name = parts.length === 1 ? "The dub" : `Part ${index + 1}`;
    if (part.toSec - part.fromSec < DUB_PICTURE_SEC.min) refusals.push(`${name} is ${tenth(part.toSec - part.fromSec)} s; a dub needs at least ${DUB_PICTURE_SEC.min} s of picture.`);
    if (part.speakers.length > DUB_VOICES_MAX) refusals.push(`${part.speakers.length} people speak in ${name.toLowerCase()}; a dub takes at most ${DUB_VOICES_MAX} voices.`);
    if (part.prompt.length > maxChars) refusals.push(`${name}'s prompt is ${part.prompt.length} characters; the model reads ${maxChars}.`);
    const split = index === 0 ? undefined : across(part.fromSec);
    if (split !== undefined) refusals.push(`The line at ${tenth(split.atSec)} s runs across the end of part ${index}; a part can't end inside a line.`);
  });
  if (parts.every(part => part.lines === 0 && part.effects === 0)) refusals.push("Nothing in the scene is spotted to be heard.");
  return { parts, refusals };
}

/**
 * The cut a dub's picture is drawn from: the scene's shots as their takes play them, each with its
 * own sound, which is what the model times the new voices to, and nothing laid over them. No other
 * track, effect, grade or bars, so neither a song under the scene nor a title is sent. What only
 * changes how a shot looks (its framing, a fade, a crossfade into the next) is left out too: the
 * model needs mouths and moments, and the compositor those need would refuse a scene for an edit
 * anywhere in the film (codex on PR 3731). A clip's speed stays, since it is its timing. Given a
 * range, only the clips that play in it are kept. Null where the cut has no picture track.
 */
export function dubPictureTimeline(timeline: ProductionTimeline, range?: { startFrame: number; endFrame: number }): ProductionTimeline | null {
  const base = basePictureTrack(timeline);
  if (base === null) return null;
  const { effects: _effects, ...track } = base;
  const { pictureLook: _look, letterbox: _bars, effectProtection: _protection, transitions: _fades, ...rest } = timeline;
  const plays = (clip: (typeof base.clips)[number]) => range === undefined || (clip.startFrame < range.endFrame && clip.startFrame + clip.durationFrames > range.startFrame);
  return {
    ...rest,
    tracks: [{ ...track, muted: false, clips: base.clips.filter(plays).map(clip => {
      const { audio: _audio, gainDb: _gain, visual: _visual, visualOriginId: _origin, motion: _motion, fade: _fade, reframe: _reframe, mirror: _mirror, ...own } = clip;
      return own;
    }) }],
  };
}
