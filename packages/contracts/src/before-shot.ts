import { lookFraming, sceneUnderLook, type ProductionLook } from "./production-look.js";
import { parseMentions } from "./planning.js";
import type { ScriptBlock, Shot, ShotFraming } from "./scene.js";
import { comparedWords as words, sameSetUp } from "./set-up.js";
import { whereaboutsIn, whereaboutsMoved } from "./whereabouts.js";
import { scoreBeforeChecks, type ShotScoreAsk } from "./score-checks.js";

/**
 * What is read of a shot before it is made (design turns 287 and 288b): the checks a director runs
 * down before money moves, the same way every time. Gold on Gold's shots went to the model with
 * "the camera is locked off" in about fifty of seventy-seven prompts in a film meant to be
 * handheld, lines that ran the whole shot with no beat either side, and shots made one by one that
 * their neighbours' faces and light did not hold across. Each is in the shot's own words, so each
 * is read here before the press.
 *
 * Performance and stillness came a film later (issue 3449). Midnight Kitchen's seventy-five shots
 * said "hands at his sides" twenty-one times and "neither moves" twenty-four, and nothing of what
 * anyone wanted or felt. The takes did as they were told: a man stood square to the camera with
 * his arms hanging for fifty seconds of six and a half minutes, and a hurt line was played
 * smiling. Both faults were in the shots' words, and nothing read them.
 *
 * Only the read items are here. The looked ones of turn 287's list (it opens as the shot before
 * ends, the production's own lines) are Arke's, with the frames; the request's measured items
 * (references within the route's limits, the price) are its card's.
 *
 * Where everyone is at the cut came a film later again (issue 3453), read from what each shot says
 * of it in its `whereabouts`: one clip left a woman at the hob and the next found her across the
 * room, and that was in the plan's words before either was made.
 *
 * Where the camera stands came with it (issue 3496): a car's take was written with the camera in
 * the driver's own seat, over his shoulder, and the model moved the driver to make room for it.
 *
 * The faces a carried frame brings came next (issue 3498): a chain of takes each opening on the
 * last frame of the one before copied the first take's face, which was not quite the woman's,
 * into every take after it. It is read from the look at that take, not from words.
 */
export const BEFORE_SHOT_CHECKS = ["line", "named", "performance", "stillness", "camera", "place", "light", "beats", "frame", "angle", "faces", "continuity", "board", "staves", "turn", "looks", "lock"] as const;
export type BeforeShotCheckId = typeof BEFORE_SHOT_CHECKS[number];

export const BEFORE_SHOT_NAMES: Readonly<Record<BeforeShotCheckId, string>> = {
  line: "Line", named: "Named", performance: "Performance", stillness: "Stillness", camera: "Camera", place: "Camera place", light: "Light",
  beats: "Beat around the line", frame: "First frame", angle: "New angle", faces: "Faces", continuity: "Continuity", board: "Board",
  // The Score's own (epic 3511 slice 7, `score-checks.ts`), asked only of a scene that has one.
  staves: "Staves", turn: "Turn", looks: "Looks", lock: "Locks",
};

/**
 * The items that hold a paid press until fixed or passed over (turn 287's hard items, and the
 * acting's two). `angle` joined them with issue 3450: a clip that opens on the last frame of the
 * shot before, from that shot's own set-up, shows its join in every take, so another take is
 * never the fix. `continuity` is the same (issue 3453): a person the words move across a cut is
 * moved in every take. An item marked `soft` says and does not hold, whatever its id.
 */
export const HARD_BEFORE_SHOT: ReadonlySet<BeforeShotCheckId> = new Set(["line", "named", "performance", "stillness", "camera", "frame", "angle", "continuity", "lock"]);

export interface BeforeShotCheck {
  id: BeforeShotCheckId;
  result: "pass" | "fix";
  says: string;
  /**
   * Said, never held, where its id holds (issue 3453): a cut neither shot says anything about is a
   * plan written before the field, and the press waits on what a plan says, not on a note it never had.
   */
  soft?: true;
}

export interface BeforeShotInput {
  /** The scene's camera and its script, which every shot of it inherits and quotes. */
  scene: { defaults?: ShotFraming | undefined; script?: { blocks: readonly ScriptBlock[] } | undefined };
  shot: Shot;
  look: ProductionLook | undefined;
  /** What the shot's clip is made from, the shot's own choice over the production's. */
  clipsFrom: "frames" | "references";
  /** Whether the shot has a start frame to open on. */
  hasFrame: boolean;
  /** The world's characters, to find one named in the shot's words but not cited. */
  characters: ReadonlyArray<{ id: string; name: string; aliases?: readonly string[] }>;
  /** The shot's board when it shares one with other shots, by their numbers in the scene, and its seconds. */
  board: { numbers: readonly number[]; seconds: number } | null;
  /** How long the shot's line runs as recorded (`recordedLineSec`), when it has been; else it is estimated from its words. */
  lineSec?: number | undefined;
  /** The shot before it in its scene, when there is one: what its angle and where everyone is are read against. */
  previous?: Shot | undefined;
  /**
   * The shot plays on from the shot before in one take of the clip both are made in
   * (`playsOnFromPrevious`): no cut between them, so nothing for continuity to look across.
   */
  playsOn?: boolean | undefined;
  /** The name of the view of its place the shot names, where that place's kit still holds it. */
  viewName?: string | undefined;
  /**
   * What the look at the take the shot opens on says of its faces (`carriedLikeness`, issue 3498):
   * null where that take has no look with likeness answered. Undefined where nothing is carried.
   */
  carriedLikeness?: "matches" | "does-not-match" | "cannot-tell" | null | undefined;
  /**
   * What of the scene's Score the shot is held to (`shotScoreAsk`, epic 3511): its lines with their
   * staves, its beat and the scene's locks. Absent for a scene with no Score, which is asked nothing
   * of one.
   */
  score?: ShotScoreAsk | undefined;
}

/** Just what `recordedLineSec` reads of a production, so the client's and the coordinator's both fit. */
interface RecordedLines {
  takes: ReadonlyArray<{ id: string; kind: string; coversShots: readonly string[]; prompt?: string | undefined; media?: unknown; completedAt?: string | undefined }>;
  takeMediaInfo: Readonly<Record<string, { mediaInfo: { durationSec?: number | undefined } } | undefined>>;
}

/**
 * How long the shot's line runs as recorded: the newest finished voice take of the shot whose words are still its
 * line's. Gold on Gold on 0.5.141 is why it is read rather than estimated: at 2.6 words a second shot 17's line fitted
 * its 6 s with 0.2 s to spare and shot 16's 3 s was short of a beat, but recorded, 17's runs 7.6 s and 16's 1.8 s.
 */
export function recordedLineSec(production: RecordedLines, shot: Shot): number | undefined {
  const line = shot.audio?.line?.trim();
  if (!line) return undefined;
  const said = words(line).join(" ");
  const take = production.takes.filter((candidate) => candidate.kind === "voice" && candidate.media !== undefined && candidate.completedAt !== undefined
    && candidate.coversShots.includes(shot.id) && words(candidate.prompt ?? "").join(" ") === said)
    .sort((a, b) => (a.completedAt! < b.completedAt! ? -1 : a.completedAt! > b.completedAt! ? 1 : 0)).at(-1);
  const seconds = take ? production.takeMediaInfo[take.id]?.mediaInfo.durationSec : undefined;
  return seconds !== undefined && seconds > 0 ? seconds : undefined;
}

const clip = (text: string, length = 36) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text);
const SPOKEN = new Set(["dialogue", "vo", "voice", "voice-over", "voiceover", "line", "speech"]);

/**
 * Words about a body's build. Owner's rule from the Juju film: a character is their sheet, and a
 * build word in a shot line is amplified by the model into a different body.
 */
const BODY_WORDS = ["slim", "slender", "skinny", "thin-waisted", "curvy", "curvaceous", "voluptuous", "busty", "buxom", "petite",
  "plump", "chubby", "stocky", "muscular", "muscled", "brawny", "burly", "toned", "athletic build", "hourglass", "full-figured", "thick thighs", "wide hips"];

/** The words that tell a model to hold the camera still. */
const STILL_CAMERA = /\blocked[ -]?off\b|\btripod\b|\bstatic camera\b|\bcamera (?:is|stays|holds) still\b|\bno camera (?:movement|motion)\b/i;
/**
 * "Does not move" holds the camera still only where the camera is what does not move. Read
 * anywhere, as it was until issue 3449, it held a handheld film's press over "the other flute does
 * not move", which pins a prop as a shot should, and called "she does not move" the camera's fault
 * when it is the person's.
 */
const NOT_MOVING = /\b(?:does not|doesn't) move\b/gi;
const MOVING_CAMERA = /\bhand-?held\b|\bshaky\b|\bshoulder-?mounted\b/i;

/**
 * The words that tell a person to be still, as Midnight Kitchen's shots wrote them (issue 3449).
 * Each is a phrase said of a body. What keeps its place is not here, so a prop may be pinned:
 * "the pot stays on the hob" and "the glasses stay folded" match nothing.
 */
const HANDS_AT_SIDES = /\b(?:hands?|arms?)\b[^.;:!?\n,]{0,24}?\b(?:at|by)\s+(?:his|her|their|your|my)\s+(?:own\s+)?sides?\b/giu;
/**
 * Not "moves" with an object, nor "moves" somewhere: "she does not move the pot" leaves a prop
 * where it is, and "she does not move away" is what she does about him. Their own hands are no
 * object, and neither is "a muscle". Each is a whole word: read as the head of one, "a" was found
 * in "at" and "and", and "she does not move at all" passed as nobody held still.
 */
const NOTHING_MOVED = String.raw`(?!\s+(?:(?:the|this|that|these|those|it|its|them|him|any|away|aside|back|closer|nearer|towards?|to)\b|an?\s+(?!muscle\b|inch\b|finger\b|limb\b)|(?:his|her|their|your|my)\b(?!\s+(?:hands?|arms?|head|body|eyes|feet|fingers|shoulders)\b)))`;
/** Said of the noun after them when one follows: "a motionless figure", "the motionless pot". */
const STILL_ADJECTIVES: readonly RegExp[] = [
  /\b(?:perfectly|completely|utterly|absolutely|stock|dead)[\s-]+still\b/giu,
  /\b(?:motionless|unmoving|immobile)\b/giu,
];
const STILL_PERSON: readonly RegExp[] = [
  HANDS_AT_SIDES,
  new RegExp(String.raw`\b(?:neither|nobody|no[ -]one)(?:\s+of\s+(?:them|the\s+two))?\s+moves?\b${NOTHING_MOVED}`, "giu"),
  new RegExp(String.raw`\b(?:(?:does|do|did)\s+not|doesn't|don't|didn't|never)\s+moves?\b${NOTHING_MOVED}`, "giu"),
  new RegExp(String.raw`\bwithout\s+moving\b${NOTHING_MOVED}`, "giu"),
  /\b(?:stands?|standing|stays?|staying|sits?|sitting|remains?|remaining|keeps?|keeping|holds?|holding)\s+(?:(?:very|perfectly|completely|utterly|absolutely|quite|stock|dead|so)[\s-]+)?still\b/giu,
  /\bhold(?:s|ing)?\s+(?:(?:his|her|their|the|that|this|a|each\s+other's)\s+)?(?:look|gaze|stare)\b/giu,
  ...STILL_ADJECTIVES,
];

/** Where a sentence ends, and where a clause inside it does: a stop, or a word that brings in a new subject. */
const SENTENCE_END = /[.!?\n]/u;
const CLAUSE_END = /[;:,—–]|\b(?:and|but|while|as|then|when|until)\b/iu;
/** A clause that is the camera's: it opens on the camera, or says how it is held. */
const CAMERA_CLAUSE = /^\s*(?:(?:the|this)\s+)?(?:camera|frame|lens|shot)\b|\blocked[ -]?off\b|\btripod\b|\bstatic (?:camera|shot|wide|frame)\b/iu;
/** Words that name a person without a sheet, or a part of one. */
const PEOPLE = /\b(?:he|she|who|nobody|everyone|everybody|no[ -]one|(?:two|three|both|all|each)\s+of\s+them|man|woman|men|women|girl|boy|child|children|person|people|figures?|friends?|couple|crowd|guests?|strangers?|mother|father|sister|brother|wife|husband|hands?|arms?|body|head|face|eyes|shoulders|fingers)\b/iu;
/** A clause that opens on a noun: "it", or an article or a possessive and the words after it. */
const OPENS_ON_A_NOUN = /^\s*(?:(it|which)\b|(?:the|a|an|this|that|these|those|its|each|every|another|one|two|three|both|all|his|her|their|[\p{L}-]+'s)\s+((?:[\p{L}'-]+\s+){0,2}[\p{L}'-]+))/iu;

/** Words in a name that name nobody on their own: a title, an age, a kin word. */
const NOT_A_NAME = new Set(["Mr", "Mrs", "Ms", "Miss", "Dr", "Sir", "Madam", "Chief", "Young", "Old", "Little", "Big", "Aunty", "Auntie", "Uncle", "Mama", "Papa", "Baba", "Iya"]);

/**
 * A character's names as a shot's words would say them. A name of their own (Tunde, Adeyemi "Ade"
 * Akinola) by each part of three letters or more and any nickname in quotes, as written; a name that
 * describes them (The Dancer, The Lady in White) only as the whole phrase, in any case. On 0.5.139
 * "The Dancer" and "The Lady in White" were found in every shot that said "The".
 */
function namesOf(character: BeforeShotInput["characters"][number]): { parts: string[]; phrases: string[] } {
  const parts = new Set<string>(), phrases = new Set<string>();
  for (const name of [character.name, ...(character.aliases ?? [])]) {
    for (const quoted of name.matchAll(/["“]([^"”]+)["”]/g)) parts.add(quoted[1]!.trim());
    if (/^(the|a|an)\s/i.test(name.trim())) { phrases.add(name.trim()); continue; }
    for (const part of name.replace(/["“”]/g, " ").split(/\s+/).map((word) => word.replace(/\.$/, ""))) {
      if (/^\p{Lu}[\p{L}'-]{2,}$/u.test(part) && !NOT_A_NAME.has(part)) parts.add(part);
    }
  }
  return { parts: [...parts], phrases: [...phrases] };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether the words name the character, by a part as written or a describing name in any case. */
function names(text: string, character: BeforeShotInput["characters"][number]): boolean {
  const { parts, phrases } = namesOf(character);
  return parts.some((part) => new RegExp(`(^|[^\\p{L}])${escaped(part)}(?![\\p{L}])`, "u").test(text))
    || phrases.some((phrase) => new RegExp(`(^|[^\\p{L}])${escaped(phrase).replace(/\s+/g, "\\s+")}(?![\\p{L}])`, "iu").test(text));
}

/** What the list calls a character: their nickname, else the name they are known by, else their first name. */
function calledBy(character: BeforeShotInput["characters"][number]): string {
  const quoted = /["“]([^"”]+)["”]/.exec(character.name)?.[1]?.trim();
  if (quoted) return quoted;
  const { parts, phrases } = namesOf(character);
  return phrases[0] ?? parts[0] ?? character.name;
}

/**
 * A move across a cut as the list says it: who, where the shot before leaves them, and where this
 * one finds them ("Ife at the hob → across the room"), each mention by its name. A prop with no
 * character's name is called by its id's words.
 */
function movedSays(move: { sheet: string; ends: string; opens: string }, characters: BeforeShotInput["characters"]): string {
  const nameOf = (sheet: string) => {
    const character = characters.find((candidate) => candidate.id === sheet);
    return character ? calledBy(character) : sheet.replace(/-/g, " ");
  };
  const plain = (said: string) => said.replace(/@([a-z0-9][a-z0-9-]*)/g, (_, slug: string) => nameOf(slug)).replace(/[\s.]+$/u, "");
  // "@ife's hand on the rail" reads as hers, not as "Ife 's hand".
  const own = (who: string, said: string) => (/^['’]s\b/u.test(said) ? `${who}${said}` : said);
  const who = nameOf(move.sheet), ends = plain(move.ends), opens = plain(move.opens);
  const from = /^['’]s\b/u.test(ends) ? own(who, ends) : `${who} ${ends}`.trim();
  return `${clip(from, 60)} → ${clip(own(who, opens) || "nothing said", 60)}`;
}

/** A place a person sits or stands in that a camera cannot share with them. */
const HELD_PLACES = new Set(["seat", "chair", "stool", "armchair", "sofa", "couch", "bench", "saddle", "bunk", "spot", "place"]);
/** Words a place phrase opens on: the possessive ones are part of the place ("her seat"), the articles are not. */
const OWNING = new Set(["his", "her", "their", "my", "your", "its"]);
const ARTICLES = new Set(["the", "a", "an"]);
/** Words that put the camera somewhere, which end a place phrase on its left. */
const AT = new Set(["in", "into", "inside", "from", "at", "on", "behind", "through", "over", "beside", "by", "to", "of", "between", "under", "above", "past", "near"]);
/** The ones of them that put the camera in the place itself, rather than next to it. */
const OCCUPYING = new Set(["in", "into", "inside", "from", "at", "on"]);
/** Sentences of a shot's other words that are the camera's own. */
const CAMERA_SENTENCE = /\b(?:camera|lens|pov|point of view)\b/iu;

/**
 * The seats and spots the camera's words put it in, each with the word before it: "from the
 * driver's seat" is `driver's seat`, "from her seat" is `her seat`. A bare "the seat" or "in
 * place" names no one's place, so it is not read. Plain words, as whereabouts are compared.
 */
function cameraPlaces(text: string): Array<{ phrase: string[]; before: string | undefined; at: string | undefined }> {
  const found: Array<{ phrase: string[]; before: string | undefined; at: string | undefined }> = [];
  const said = words(text);
  said.forEach((word, index) => {
    if (!HELD_PLACES.has(word)) return;
    let start = index;
    while (start > 0 && index - start < 2 && !AT.has(said[start - 1]!) && !ARTICLES.has(said[start - 1]!) && !OWNING.has(said[start - 1]!)) start--;
    const head = said[start - 1];
    const phrase = head !== undefined && OWNING.has(head) ? said.slice(start - 1, index + 1) : said.slice(start, index + 1);
    if (phrase.length < 2) return;
    // The word ahead of "in the driver's seat", past its article and its "in": whose place it is said to be, when it is a person's.
    let at = start - (head !== undefined && OWNING.has(head) ? 1 : 0) - 1, preposition: string | undefined;
    if (at >= 0 && ARTICLES.has(said[at]!)) at--;
    if (at >= 0 && AT.has(said[at]!)) preposition = said[at--];
    found.push({ phrase, before: at >= 0 ? said[at] : undefined, at: preposition });
  });
  return found;
}

/**
 * A place the camera's words put it in that a named person's whereabouts hold (issue 3496): the
 * person, by their name, and the place. "On Ade in the driver's seat" says where Ade is, not the
 * camera, so a place that person's name stands just before is theirs and not read; "on Ade from
 * the driver's seat" is still where the camera is. A seat called by its person's name ("from Ade's
 * seat") is theirs wherever their whereabouts put them in one.
 */
function cameraInAPlace(shot: Shot, characters: BeforeShotInput["characters"]): string | null {
  const held = [...whereaboutsIn(shot.whereabouts?.opens), ...whereaboutsIn(shot.whereabouts?.ends)]
    .flatMap((entry) => { const character = characters.find((candidate) => candidate.id === entry.sheet); return character ? [{ character, says: ` ${words(entry.says).join(" ")} ` }] : []; });
  if (held.length === 0) return null;
  const own = (text: string) => text.split(/(?<=[.!?\n])/u).filter((sentence) => CAMERA_SENTENCE.test(sentence)).join("\n");
  const clipWords = shot.promptOverride && shot.promptOverride.capability !== "image" ? shot.promptOverride.text : "";
  const text = [shot.camera ?? "", shot.framing?.movement ?? "", own(shot.description), own(clipWords)].join("\n");
  const theirs = (character: BeforeShotInput["characters"][number]) => new Set([...character.id.split("-"), ...namesOf(character).parts.map((part) => part.toLowerCase())]);
  for (const { phrase, before, at } of cameraPlaces(text)) {
    // Behind, beside or over a seat is where a camera can stand, and what the craft says to do (review of PR 3497).
    if (at !== undefined && !OCCUPYING.has(at)) continue;
    const noun = phrase.at(-1)!, owner = phrase.length === 2 && phrase[0]!.endsWith("'s") ? phrase[0]!.slice(0, -2) : undefined;
    for (const { character, says } of held) {
      const who = calledBy(character);
      if (owner !== undefined && theirs(character).has(owner) && says.includes(` ${noun} `)) return `${who}'s own ${noun}`;
      if (!says.includes(` ${phrase.join(" ")} `)) continue;
      if (at !== "from" && before !== undefined && theirs(character).has(before.replace(/'s$/u, ""))) continue;
      return `${who} holds ${OWNING.has(phrase[0]!) ? "" : "the "}${phrase.join(" ")}`;
    }
  }
  return null;
}

/**
 * Whose stillness a phrase is, from the words before it: the nearest clause of its sentence that
 * names anyone or anything. A clause that opens on a noun is about that noun ("the other flute
 * does not move", "his hands stay still"); otherwise a person anywhere in it is who it is about
 * ("she sets the pot down and does not move"). Words that name nobody are said of whoever is in
 * the shot, as a timed row's are ("Stands still"), unless they follow the camera's own sentence
 * ("Locked off. Does not move.").
 */
function subjectOf(before: string, named: (words: string) => boolean): "person" | "camera" | "thing" {
  const sentences = before.split(SENTENCE_END);
  const clauses = (sentences.at(-1) ?? "").split(CLAUSE_END);
  for (let index = clauses.length - 1; index >= 0; index--) {
    const clause = clauses[index]!;
    if (CAMERA_CLAUSE.test(clause)) return "camera";
    // The noun it opens on, not whose it is: "Ade's glass" is a glass.
    const opening = OPENS_ON_A_NOUN.exec(clause);
    if (opening) return opening[1] === undefined && (PEOPLE.test(opening[0]) || named(opening[2]!)) ? "person" : "thing";
    if (PEOPLE.test(clause) || named(clause)) return "person";
    // A clause that opens on a mention of no person is about a prop or a place.
    if (/^\s*@[a-z0-9]/.test(clause)) return "thing";
  }
  return sentences.length > 1 && CAMERA_CLAUSE.test(sentences.at(-2)!) ? "camera" : "person";
}

/** The first words in a shot's text that tell a person to be still, or null. Quoted speech is nobody's direction. */
function stillWords(texts: readonly string[], named: (words: string) => boolean): string | null {
  for (const raw of texts) {
    const text = raw.replace(/[’‘]/g, "'").replace(/"[^"\n]*"|“[^”\n]*”/g, " ");
    const found = STILL_PERSON.flatMap((pattern) => [...text.matchAll(pattern)].filter((match) => {
      if (pattern === HANDS_AT_SIDES) return true;
      const before = text.slice(0, match.index);
      if (STILL_ADJECTIVES.includes(pattern) && /\b(?:the|a|an|this|that|his|her|their)\s+$/iu.test(before)) {
        const noun = /^\s+((?:[\p{L}'-]+\s+)?[\p{L}'-]+)/u.exec(text.slice(match.index + match[0].length))?.[1] ?? "";
        return PEOPLE.test(noun) || named(noun);
      }
      return subjectOf(before, named) === "person";
    })).sort((a, b) => a.index - b.index)[0];
    if (found !== undefined) return found[0].replace(/\s+/g, " ");
  }
  return null;
}

export function beforeShotChecks(input: BeforeShotInput): BeforeShotCheck[] {
  const { shot } = input;
  const items: BeforeShotCheck[] = [];
  const audio = shot.audio, spoken = audio?.line?.trim() && SPOKEN.has(audio.kind.trim().toLowerCase()) ? audio.line.trim() : null;

  // The line, word for word as the script has it, said by its speaker: one speaker a shot.
  const dialogue = (input.scene.script?.blocks ?? []).filter((block) => block.kind === "dialogue");
  if (spoken !== null && dialogue.length > 0) {
    const said = words(spoken).join(" ");
    const block = dialogue.find((candidate) => words(candidate.text).join(" ") === said);
    items.push(block === undefined ? { id: "line", result: "fix", says: "not in the script" }
      : audio?.speaker !== undefined && block.speaker !== undefined && block.speaker !== audio.speaker ? { id: "line", result: "fix", says: "another's line" }
      : { id: "line", result: "pass", says: "word for word" });
  }

  // Everyone seen is cited by @mention, and no words about their build.
  const text = [shot.description, shot.camera ?? "", shot.intent ?? "", shot.performance ?? "", ...(shot.beats ?? []).map((beat) => beat.text)].join("\n");
  const cited = new Set(parseMentions(shot.description));
  const bare = text.replace(/@[a-z0-9][a-z0-9-]*/g, " ");
  const uncited = input.characters.filter((character) => !cited.has(character.id) && names(bare, character));
  const body = BODY_WORDS.filter((word) => new RegExp(`\\b${word}\\b`, "i").test(text));
  const listed = (characters: BeforeShotInput["characters"]) => [...new Set(characters.map(calledBy))].join(", ");
  const seen = input.characters.filter((character) => cited.has(character.id));
  if (uncited.length > 0) items.push({ id: "named", result: "fix", says: clip(`${listed(uncited)} not cited`) });
  else if (body.length > 0) items.push({ id: "named", result: "fix", says: clip(`body words: ${body.join(", ")}`) });
  else items.push({ id: "named", result: "pass", says: seen.length > 0 ? clip(listed(seen)) : "no one" });

  // How it is played: a shot with someone in it says what each wants, what they feel and what the body does.
  const performance = shot.performance?.trim() ?? "";
  if (performance.length > 0) items.push({ id: "performance", result: "pass", says: clip(performance) });
  else if (seen.length > 0) items.push({ id: "performance", result: "fix", says: "none" });

  // Nobody told to be still, in any of the words a clip is made from. A prop may be; the camera is the next item's.
  const named = (said: string) => {
    const mentioned = new Set(parseMentions(said)), plain = said.replace(/@[a-z0-9][a-z0-9-]*/g, " ");
    return input.characters.some((character) => mentioned.has(character.id) || names(plain, character));
  };
  const clipWords = shot.promptOverride && shot.promptOverride.capability !== "image" ? shot.promptOverride.text : "";
  const still = stillWords([shot.description, ...(shot.beats ?? []).map((beat) => beat.text), shot.performance ?? "", shot.intent ?? "", clipWords], named);
  if (still !== null) items.push({ id: "stillness", result: "fix", says: clip(still) });
  else if (seen.length > 0) items.push({ id: "stillness", result: "pass", says: "no one held still" });

  // The camera's words against the film's look: never told to hold still in a handheld film.
  const scene = sceneUnderLook({ defaults: input.scene.defaults }, input.look);
  const movement = shot.framing?.movement ?? scene.defaults?.movement;
  const cameraText = [shot.description, shot.camera ?? "", shot.framing?.movement ?? "", shot.promptOverride?.text ?? ""].join("\n");
  // "Does not move" is the camera's in its own fields; in the shot's other words, only where the camera is its subject.
  const notMoving = (said: string, own: boolean) => [...said.matchAll(NOT_MOVING)].some((match) => own || subjectOf(said.slice(0, match.index), named) === "camera");
  const heldStill = STILL_CAMERA.test(cameraText) || notMoving(`${shot.camera ?? ""}\n${shot.framing?.movement ?? ""}`, true)
    || notMoving(shot.description, false) || notMoving(shot.promptOverride?.text ?? "", false);
  const kind = input.look?.camera?.kind;
  if (kind === "handheld" || kind === "shaky") {
    items.push(heldStill ? { id: "camera", result: "fix", says: "says locked off" } : { id: "camera", result: "pass", says: kind });
  } else if (kind === "locked" || kind === "steady") {
    items.push(MOVING_CAMERA.test(cameraText) ? { id: "camera", result: "fix", says: "says handheld" } : { id: "camera", result: "pass", says: kind });
  } else if (movement) {
    items.push({ id: "camera", result: "pass", says: clip(movement) });
  }

  /*
   * The camera put in a seat or spot someone's whereabouts hold (issue 3496): a model makes room
   * for a camera by moving the person. Said only when it is found, and never held: plain words
   * are a guess at where a camera stands, and a shot with no whereabouts has nobody's place to read.
   */
  const taken = cameraInAPlace(shot, input.characters);
  if (taken !== null) items.push({ id: "place", result: "fix", says: clip(taken), soft: true });

  // Its light named: every frame says where its light comes from (owner's rule, the Juju film).
  const lighting = shot.framing?.lighting ?? input.scene.defaults?.lighting ?? lookFraming(input.look).lighting;
  items.push(lighting?.trim() ? { id: "light", result: "pass", says: clip(lighting.trim()) } : { id: "light", result: "fix", says: "none named" });

  // A beat before and after the line, so a cut can come on either side of it: about a second in all. The
  // recording's own length once there is one; until then the words at 2.6 a second.
  if (spoken !== null && shot.durationSec !== undefined) {
    const recorded = input.lineSec !== undefined;
    const spare = shot.durationSec - (input.lineSec ?? words(spoken).length / 2.6);
    const says = spare <= 0 ? (recorded ? `recorded line runs ${input.lineSec!.toFixed(1)} s` : "the line overruns")
      : `${spare.toFixed(1)} s spare${recorded ? ", recorded" : ""}`;
    items.push({ id: "beats", result: spare >= 1 ? "pass" : "fix", says });
  }

  // A clip made from frames needs its first frame.
  if (input.clipsFrom === "frames") {
    items.push(input.hasFrame ? { id: "frame", result: "pass", says: "set" } : { id: "frame", result: "fix", says: "none" });
  }

  /*
   * A clip made from references that opens on the last frame of the shot before is seen from
   * somewhere else (issue 3450). The owner saw the join on 2026-11-27, where a clip carried on the
   * same set-up from a last frame: the new clip never matches that frame to the pixel, and from
   * the same place the eye catches the change. From another angle it reads as a cut.
   *
   * What the same set-up is, is `sameSetUp`'s to say. A board's prompt reads it there too (issue
   * 3455), where shots that share one play as a single take, so the set-up this tells a shot to
   * leave and the one a board plays on from cannot come to mean two things.
   */
  if (input.clipsFrom === "references" && shot.continuity?.openOnPrevious === true && input.previous !== undefined) {
    const own = input.viewName?.trim() || shot.camera?.trim() || (shot.framing?.size ?? scene.defaults?.size)?.trim() || "its own";
    items.push(sameSetUp(shot, input.previous, scene.defaults)
      ? { id: "angle", result: "fix", says: "same angle as the shot before" }
      : { id: "angle", result: "pass", says: clip(own) });
  }

  /*
   * The faces in the frame a shot opens on (issue 3498): the shot before's chosen take, carried in
   * whatever its route, and down every clip chained after it. Said where nobody has looked at that
   * take's faces against each person's main photo, or the look found one that is not theirs; never
   * held, since a look is a judgement the press cannot make, and silent once the look has answered.
   */
  const likeness = input.carriedLikeness;
  if (shot.continuity?.openOnPrevious === true && input.previous !== undefined && input.playsOn !== true && (likeness === null || likeness === "does-not-match")) {
    items.push({ id: "faces", result: "fix", says: likeness === null ? "carries a take whose faces are not checked" : "carries a take whose faces do not match", soft: true });
  }

  /*
   * Where everyone is across the cut from the shot before (issue 3453): that shot's whereabouts as
   * it ends beside this one's as it opens, each person or prop named in both, by their words. A cut
   * that says it jumps in time or place is left alone, as the continuity skill leaves a deliberate
   * cut. A shot that opens on the last frame of the shot before carries everyone across in its
   * picture, unless its own words put someone elsewhere. Shots that play as one take have no cut.
   * Where neither shot says, the item says so and holds nothing: until issue 3453 no plan could.
   */
  if (input.previous !== undefined && input.playsOn !== true) {
    const before = input.previous;
    const ends = whereaboutsIn(before.whereabouts?.ends), opens = whereaboutsIn(shot.whereabouts?.opens);
    const { moved, both } = whereaboutsMoved(ends, opens);
    const carried = shot.continuity?.openOnPrevious === true || shot.continuity?.continuesPrevious === true;
    const lastFrame = `opens on shot ${before.number}'s last frame`;
    const cites = (of: Shot) => { const mentioned = new Set(parseMentions(of.description)); return input.characters.some((character) => mentioned.has(character.id)); };
    if (shot.whereabouts?.jump === true) items.push({ id: "continuity", result: "pass", says: "jumps on purpose" });
    else if (moved.length > 0) items.push({ id: "continuity", result: "fix", says: moved.map((move) => movedSays(move, input.characters)).join("; ") });
    else if (ends.length > 0 && opens.length > 0) items.push({ id: "continuity", result: "pass", says: carried ? lastFrame : both > 0 ? `as shot ${before.number} ends` : "no one in both" });
    else if (carried) items.push({ id: "continuity", result: "pass", says: lastFrame });
    else if (seen.length > 0 || cites(before) || ends.length > 0 || opens.length > 0) items.push({ id: "continuity", result: "fix", says: "not stated", soft: true });
  }

  // A shot whose board holds others keeps their faces and light best made with them, as one clip.
  if (input.board !== null && input.board.numbers.length > 1) {
    const numbers = input.board.numbers, span = `${numbers[0]}–${numbers[numbers.length - 1]}`;
    items.push({ id: "board", result: "fix", says: `with ${span} · ${input.board.seconds.toFixed(1)} s` });
  }
  // What the Score asks of the shot (turn 291 rule 14): its staves, its beat's turn and looks, its locks.
  if (input.score !== undefined) items.push(...scoreBeforeChecks(input.score, shot));
  return items;
}

/** The count beside the press: how many passed, of how many, and the hard ones still to fix. */
export function beforeShotCount(items: readonly BeforeShotCheck[]): { passed: number; of: number; hardToFix: number } {
  return { passed: items.filter((item) => item.result === "pass").length, of: items.length,
    hardToFix: items.filter((item) => item.result === "fix" && HARD_BEFORE_SHOT.has(item.id) && item.soft !== true).length };
}
