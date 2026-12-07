import { goingInFor, namedMentions, personIn, sceneScore, type SceneScore, type ScoreLine, type ScoreViewBeat } from "./arke-score.js";
import { sceneUnderLook, type ProductionLook } from "./production-look.js";
import { characterLabels, type Sheet } from "./world.js";
import { parseMentions, shotPlaceId } from "./planning.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import { DEFAULT_SHOT_SEC, effectiveFraming, type Shot } from "./scene.js";
import { scoreClock, type Clock } from "./score-clock.js";
import type { ScoreLock } from "./score-record.js";
import type { ShotScoreAsk } from "./score-checks.js";

/*
 * The translator (design turn 291 rule 12, epic 3511 slice 5): a shot's Score made into the prompt
 * its take is sent, by code. Nothing in it is new: every sentence is a stave, a lock, the set-up or
 * the scene's sound, moved into the order the model reads best. Chapter 2 of a feature was made
 * with every prompt written by hand, one take at a time, and nothing went into a prompt the same
 * way twice; two takes put the creek on the wrong side of the car, and a camera sweep read as the
 * car driving off. The Score holds those once, and this says them every time.
 *
 * The order is the one that worked on Wan 3.0 (`arke-score-291.notes.md`): the length and one
 * unbroken take; going in; the place with what must not change; where everyone is; the camera;
 * what happens, and how it is played, on a clock; the performance with what it must not be; the
 * dialogue as one numbered list closed by who says nothing more; then the sound. The references
 * that open the prompt and each voice's guidance that closes it are bound at dispatch, as every
 * route's are, so they are not written here. Other routes read the same sections.
 */

/** The model families the translator writes for, and how. Wan is its first; the rest read the same order. */
export type ScorePromptFamily = string;

export interface ScorePromptInput {
  scene: SceneRecord;
  /** The take's shots: one shot, or a run of shots seen from one set-up. */
  shots: readonly Shot[];
  score: SceneScore;
  /** A sheet's name, by id. */
  nameOf: (sheetId: string) => string | undefined;
  /** Each character's sheet id, so people are counted as the shot cites them. */
  characters: ReadonlySet<string>;
  /** The scene's place and time, as the heading says them. */
  place?: string | undefined;
  aspect: string;
  family: ScorePromptFamily;
}

const sentence = (text: string): string => {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (trimmed === "") return "";
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?…"”)]$/.test(capital) ? capital : `${capital}.`;
};
const secs = (n: number) => `${Math.round(n * 10) / 10}`;
const span = (start: number, end: number) => (end - start >= 1 ? `${secs(start)} to ${secs(end)} s` : `${secs(start)} s`);

/** The lines a take plays: every block its shots cover, in the script's order; or their own words. */
export function takeLines(score: SceneScore, shots: readonly Shot[]): ScoreLine[] {
  const covered = new Map<string, string>();
  for (const shot of shots) for (const cover of shot.covers ?? []) if (!covered.has(cover.blockId)) covered.set(cover.blockId, shot.id);
  const own = new Set(shots.map((shot) => shot.id));
  return score.beats.flatMap((beat) => beat.lines)
    .filter((line) => (line.blockId !== undefined ? covered.has(line.blockId) : line.shotId !== undefined && own.has(line.shotId)))
    .map((line) => ({ ...line, shotId: line.blockId !== undefined ? covered.get(line.blockId)! : line.shotId! }));
}

/**
 * Whether a scene's Score says anything a take of these shots would be told. A take that plays no
 * line of the Score (a shot of a scripted scene that covers none of it) is left to the shot's own
 * words, which the translation would otherwise drop (codex on PR 3522).
 */
export function scoreDirects(scene: SceneRecord, score: SceneScore, shots: readonly Shot[]): boolean {
  const record = scene.score;
  if (record === undefined) return false;
  const lines = takeLines(score, shots);
  if (lines.length === 0) return false;
  if (lines.some((line) => line.staves !== undefined)) return true;
  return record.goingIn !== undefined || (record.locks?.length ?? 0) > 0 || record.sound !== undefined || (record.beats?.length ?? 0) > 0
    || Object.keys(record.people ?? {}).length > 0 || (record.setUps?.length ?? 0) > 0;
}

/** The beat a take's first shot is in. */
function beatOf(score: SceneScore, shots: readonly Shot[]): ScoreViewBeat | undefined {
  return score.beats.find((beat) => beat.shotIds.includes(shots[0]?.id ?? ""));
}

/** Locks said as the place's sentences: what holds still, who is on which side, the light, the props. */
function lockSentences(locks: readonly ScoreLock[]): string[] {
  const order: ScoreLock["kind"][] = ["still", "sides", "light", "props", "seats", "costume", "other"];
  return [...locks].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map((lock) => sentence(lock.text));
}

const COUNTS = ["no one", "exactly one person", "exactly two people", "exactly three people", "exactly four people", "exactly five people"];

/** The prompt a take of these shots is sent, made from the scene's Score. */
export function scoreShotPrompt(input: ScorePromptInput): { text: string; clock: Clock; lines: ScoreLine[] } {
  const { scene, shots, score } = input;
  const name = (id: string) => input.nameOf(id) ?? id.replace(/-/g, " ");
  const lines = takeLines(score, shots);
  const clock = scoreClock({ shots, lines, setUpOf: score.setUpOf, ...(scene.score?.sound === undefined ? {} : { sound: scene.score.sound }) });
  const beat = beatOf(score, shots);
  const length = shots.reduce((sum, shot) => sum + (shot.durationSec ?? DEFAULT_SHOT_SEC), 0);
  // Who is seen: the shot's confirmed on-screen cast where it has one, else whom its words cite. A
  // person cited but confirmed off screen is heard, not seen (codex on PR 3522).
  const cited = [...new Set(shots.flatMap((shot) => shot.visualFacts !== undefined
    ? shot.visualFacts.onScreenCharacters.map((character) => character.characterId)
    : parseMentions(shot.description)).filter((id) => input.characters.has(id)))];
  const seen = new Set(cited);
  const sections: string[] = [];

  sections.push(`A ${secs(length)}-second shot from a feature film, ${input.aspect}. One unbroken take from one camera position: no cuts, no dissolves.`);

  const goingIn = goingInFor(scene, beat);
  if (goingIn !== undefined) sections.push(`Going in: ${namedMentions(goingIn, input.nameOf).trim()}`);

  const place = [input.place === undefined ? "" : sentence(input.place), ...lockSentences(scene.score?.locks ?? [])].filter(Boolean).join(" ");
  if (place !== "") sections.push(place);

  // Who is where: exactly the people cited, each once, as the shot's opening places them.
  const opening = shots[0]?.whereabouts?.opens;
  const placed = opening === undefined ? [] : opening.split(/\n+/).map((row) => sentence(namedMentions(row, input.nameOf))).filter(Boolean);
  const offScreen = [...new Set(lines.flatMap((line) => (line.speaker !== undefined && !seen.has(line.speaker) ? [line.speaker] : [])))];
  if (cited.length > 0 || offScreen.length > 0) {
    const count = COUNTS[cited.length] ?? `exactly ${cited.length} people`;
    const who = placed.length > 0 ? placed : cited.map((id) => `${name(id)} is in the shot.`);
    sections.push([`WHERE EVERYONE IS: ${count}, each once.`, ...who, ...offScreen.map((id) => `${name(id)} is out of shot.`)].join(" "));
  }

  const setUpLetter = shots[0] === undefined ? undefined : score.setUpOf.get(shots[0].id);
  const setUp = score.setUps.find((candidate) => candidate.letter === setUpLetter);
  const recorded = scene.score?.setUps?.find((candidate) => candidate.letter === setUpLetter);
  // The camera as the shot is made: its own framing over its set-up's, over the scene's camera and
  // the production's look beneath it (`effectiveFraming`), so a Score never drops a lens the shot
  // inherits (codex on PR 3522).
  const setUpFraming = recorded === undefined ? {} : Object.fromEntries((["lens", "focus", "movement"] as const).flatMap((field) => (recorded[field] === undefined ? [] : [[field, recorded[field]]])));
  const framing = effectiveFraming(scene, { framing: { ...setUpFraming, ...shots[0]?.framing } });
  const camera = [
    shots[0]?.camera ?? recorded?.camera ?? setUp?.camera,
    framing.size,
    framing.angle,
    framing.lens,
    framing.focus === undefined || /focus/i.test(framing.focus) ? framing.focus : `${framing.focus} focus`,
    framing.movement,
    framing.pace,
    framing.lighting,
    framing.grade,
  ].filter((part): part is string => part !== undefined && part.trim() !== "").map((part) => sentence(namedMentions(part, input.nameOf)));
  if (camera.length > 0) sections.push(`CAMERA: ${camera.join(" ")}`);

  // What happens, on the take's own clock: each line or action with its time, its body, its eyes
  // and what the listener does meanwhile, and each glance at its moment.
  const happens: string[] = [];
  const spanOf = new Map(clock.lines.map((one) => [one.key, one]));
  for (const line of lines) {
    const at = spanOf.get(line.key);
    if (at === undefined) continue;
    const staves = line.staves ?? {};
    const parts: string[] = [];
    if (line.kind === "dialogue" && line.speaker !== undefined) {
      const how = staves.body === undefined ? "" : `, ${staves.body.trim().replace(/[.;]$/, "")}`;
      parts.push(`${name(line.speaker)}${seen.has(line.speaker) ? "" : ", off screen"}${how}: "${line.text.trim()}"`);
      if (staves.playing !== undefined) parts.push(sentence(`${name(line.speaker)} says it ${staves.playing.trim()}`));
    } else {
      parts.push(sentence(line.text));
      if (staves.body !== undefined) parts.push(sentence(namedMentions(staves.body, input.nameOf)));
    }
    if (staves.eyes !== undefined) parts.push(sentence(namedMentions(staves.eyes, input.nameOf)));
    // Each look at its moment on the clock, as Direct draws it: a glance always, a held look where
    // the line's eyes do not already say it (codex on PR 3522).
    for (const look of clock.looks.filter((one) => one.lineKey === line.key)) {
      const at2 = namedMentions(look.at, input.nameOf);
      if (look.glance) parts.push(sentence(`at ${secs(look.start)} s ${name(look.who)} glances to ${at2}, once, then away`));
      else if (staves.eyes === undefined) parts.push(sentence(`${name(look.who)} looks at ${at2}${look.start > at.start + 0.05 ? ` from ${secs(look.start)} s` : ""}`));
    }
    if (staves.listener !== undefined) parts.push(sentence(namedMentions(staves.listener, input.nameOf)));
    happens.push(`${span(at.start, at.end)}: ${parts.join(" ")}`);
  }
  for (const cue of clock.cues) happens.push(`${secs(cue.at)} s: ${sentence(cue.text)}`);
  if (happens.length > 0) sections.push(["WHAT HAPPENS, AND HOW IT IS PLAYED:", ...happens].join("\n"));

  // The performance: what each wants and hides, as behaviour a camera can see, and the beat's feel.
  const performance: string[] = [];
  for (const id of [...cited, ...offScreen]) {
    const person = personIn(scene, beat, id);
    if (person?.want !== undefined) performance.push(sentence(`${name(id)} wants ${person.want.trim()}${person.hide === undefined ? "" : ` and hides ${person.hide.trim()}`}`));
    else if (person?.hide !== undefined) performance.push(sentence(`${name(id)} hides ${person.hide.trim()}`));
  }
  // Only what the Score says: what the moment must not be is the beat's own nots, never a ban the
  // translator adds, which could forbid the very acting a Score asks for (codex on PR 3522).
  if (beat?.feel !== undefined) performance.push(sentence(`the moment is ${beat.feel.trim()}`));
  if (beat?.tell !== undefined) performance.push(sentence(`it turns on ${beat.tell.trim()}`));
  // A film's people do not look into the lens, unless the Score has someone play to it.
  const toCamera = lines.some((line) => /\bcamera\b|\blens\b/i.test([line.staves?.eyes, line.staves?.body, ...(line.staves?.looks ?? []).map((look) => look.at)].join(" ")));
  if (!toCamera) performance.push("Nobody looks at the camera.");
  const nots = beat?.nots ?? [];
  sections.push([`PERFORMANCE: ${performance.join(" ")}`, ...(nots.length === 0 ? [] : [`Not: ${nots.map((not) => not.trim().replace(/[.;]$/, "")).join("; ")}.`])].join("\n"));

  // The dialogue as one list, each line once, and nothing said after the last.
  const spoken = lines.filter((line) => line.kind === "dialogue" && line.speaker !== undefined);
  sections.push(spoken.length === 0
    ? "DIALOGUE: none. Nobody speaks."
    : ["DIALOGUE, spoken in exactly this order, each line once:",
       ...spoken.map((line, index) => `${index + 1}. ${name(line.speaker!)}${seen.has(line.speaker!) ? "" : ", off screen"}: "${line.text.trim()}"`),
       `After line ${spoken.length} nobody says anything more.`].join("\n"));

  const sound = scene.score?.sound;
  const ambience = [sound?.bed, beat?.sound].filter((part): part is string => part !== undefined && part.trim() !== "").map((part) => part.trim().replace(/[.;]$/, ""));
  const cueWords = clock.cues.map((cue) => cue.text.trim());
  const music = sound?.music?.trim();
  sections.push([
    ...(ambience.length + cueWords.length === 0 ? [] : [`Ambience: ${[...ambience, ...cueWords].join("; ")}.`]),
    music === undefined || /^(none|no music|no)$/i.test(music) ? "No background music." : sentence(`music: ${music}`),
  ].join("\n"));

  return { text: sections.join("\n\n"), clock, lines };
}

/** The take a shot is made in by itself: the shot alone, on its own clock. */
export function shotScorePrompt(input: Omit<ScorePromptInput, "shots"> & { shotId: string }): ReturnType<typeof scoreShotPrompt> | null {
  const shot = orderedShots(input.scene).find((candidate) => candidate.id === input.shotId);
  return shot === undefined ? null : scoreShotPrompt({ ...input, shots: [shot] });
}

/**
 * The prompt a shot's clip is sent where its scene's Score directs it, or null where it does not
 * and the shot's own fields are assembled as before. A prompt written by hand for the clip owns its
 * words (SPEC-012 R-15) and is never replaced; the Score's checks still read the shot.
 */
export function scorePromptFor(input: {
  sheets: readonly Sheet[];
  look: ProductionLook | undefined;
  scene: SceneRecord;
  shot: Shot;
  family: ScorePromptFamily;
  aspect: string;
}): string | null {
  const override = input.shot.promptOverride;
  if (override !== undefined && override.capability !== "image") return null;
  const names = new Map(input.sheets.map((sheet) => [sheet.id, sheet.name]));
  for (const [id, { label }] of characterLabels(input.sheets)) names.set(id, label);
  const nameOf = (id: string) => names.get(id);
  // The scene with the production's look beneath its camera, as the shot is made (`effectiveFraming`).
  const scene = sceneUnderLook(input.scene, input.look);
  const score = sceneScore({ scene, beats: [], defaults: scene.defaults, nameOf });
  if (!scoreDirects(scene, score, [input.shot])) return null;
  // The shot's own place where it cites one, as the planner resolves it (codex on PR 3522).
  const placeId = shotPlaceId(scene, input.shot, input.sheets);
  const location = placeId === undefined ? undefined : input.sheets.find((sheet) => sheet.id === placeId)?.name;
  const place = [location, input.scene.inherits?.timeOfDay].filter((part): part is string => part !== undefined && part.trim() !== "").join(", ");
  return scoreShotPrompt({
    scene,
    shots: [input.shot],
    score,
    nameOf,
    characters: new Set(input.sheets.filter((sheet) => sheet.type === "character").map((sheet) => sheet.id)),
    ...(place === "" ? {} : { place }),
    aspect: input.aspect,
    family: input.family,
  }).text;
}

/**
 * What of its scene's Score a shot is held to before it is made (`scoreBeforeChecks`): the lines it
 * plays with their staves, its beat as the Score records it, and the scene's locks. Undefined for a
 * scene with no Score, which is asked nothing of one.
 */
export function shotScoreAsk(scene: SceneRecord, shot: Shot): ShotScoreAsk | undefined {
  if (scene.score === undefined) return undefined;
  const score = sceneScore({ scene, beats: [], defaults: undefined, nameOf: () => undefined });
  const beat = score.beats.find((candidate) => candidate.shotIds.includes(shot.id));
  // The camera's move as the shot is made: its own over its set-up's over the scene's, as the
  // translator says it, so a sweep written there is held too (codex on PR 3529).
  const letter = score.setUpOf.get(shot.id);
  const recorded = scene.score.setUps?.find((candidate) => candidate.letter === letter);
  const movement = shot.framing?.movement ?? recorded?.movement ?? scene.defaults?.movement;
  return {
    lines: takeLines(score, [shot]),
    ...(beat?.id === undefined ? {} : { beat: { turn: beat.turn, feel: beat.feel, tempo: beat.tempo } }),
    locks: scene.score.locks ?? [],
    ...(movement === undefined ? {} : { movement }),
  };
}
