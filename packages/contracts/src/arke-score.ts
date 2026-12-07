import { parseMentions } from "./planning.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import { UNTITLED_SHOT, type ScriptBlock, type Shot, type ShotFraming } from "./scene.js";
import { comparedWords, sameSetUp } from "./set-up.js";

/*
 * Arke Score (design turns 291 and 292): a scene written the way a director runs a set, the words,
 * how each is played, where the camera is and what must not change, on one clock.
 *
 * This is the Score as a view over what a scene holds now. It is never a second copy of the scene:
 * every line is a script block (or, where the scene has no script, a shot's own line and
 * description), every set-up is the shots that share one camera (`sameSetUp`), and every beat is
 * a run of the scene's shots. A Score that kept its own copy of the words would drift from the
 * script the shots cite, and the shots are what is made.
 */

/** A block an adaptation added to the book's words (`screen-dialogue`: `blk_added-`). */
export function isAddedBlock(blockId: string | undefined): boolean {
  return blockId?.startsWith("blk_added-") === true;
}

/** One line of the Score: a spoken line or an action, in the scene's order. */
export interface ScoreLine {
  /** Stable within the scene: the block's id, else the shot's id and what of it this is. */
  key: string;
  kind: "dialogue" | "action";
  /** The speaker's sheet id, for dialogue. */
  speaker?: string;
  /** The words, with each `@mention` read as the person's or place's name. */
  text: string;
  /** The script block this line is, when the scene has a script. */
  blockId?: string;
  /** The shot this line plays in: the first shot that covers its block. Absent, nothing is made of it yet. */
  shotId?: string;
  /** An adaptation's join, not the book's words (`screen-dialogue` v1). */
  added: boolean;
}

/** A run of the scene's shots and the lines they play, in order. */
export interface ScoreBeat {
  /** Counted from 1 in the scene's order. */
  number: number;
  /** A name to call it by: its first spoken words, else its first shot's title. */
  name: string;
  /** The beat's shots in cut order: its strip of pictures. */
  shotIds: string[];
  lines: ScoreLine[];
}

/** One camera set-up: the shots seen from it, lettered A, B, C… in order of first use. */
export interface ScoreSetUp {
  letter: string;
  shotIds: string[];
}

export interface SceneScore {
  beats: ScoreBeat[];
  setUps: ScoreSetUp[];
  /** Each shot's set-up letter. */
  setUpOf: ReadonlyMap<string, string>;
  /** How many of the Score's lines are spoken. */
  spoken: number;
}

/** The letter for the nth set-up: A to Z, then AA, AB… as a clapperboard runs on. */
export function setUpLetter(index: number): string {
  let letter = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) letter = String.fromCharCode(65 + (n % 26)) + letter;
  return letter;
}

/**
 * The scene's set-ups. Shots seen from one set-up share a letter, as `sameSetUp` says, but only
 * where the camera is named in words: shots that say nothing of their camera all resolve to the
 * scene's, and lettered together they would call a whole scene one set-up (the same reason
 * `unbrokenTakes` keeps their cuts). Each of those is a set-up of its own.
 */
export function sceneSetUps(shots: readonly Shot[], defaults: ShotFraming | undefined): { setUps: ScoreSetUp[]; setUpOf: Map<string, string> } {
  const setUps: Array<ScoreSetUp & { first: Shot }> = [];
  const setUpOf = new Map<string, string>();
  for (const shot of shots) {
    const named = comparedWords(shot.camera ?? "").length > 0;
    const same = named ? setUps.find((setUp) => comparedWords(setUp.first.camera ?? "").length > 0 && sameSetUp(setUp.first, shot, defaults)) : undefined;
    if (same !== undefined) {
      same.shotIds.push(shot.id);
      setUpOf.set(shot.id, same.letter);
      continue;
    }
    const letter = setUpLetter(setUps.length);
    setUps.push({ letter, shotIds: [shot.id], first: shot });
    setUpOf.set(shot.id, letter);
  }
  return { setUps: setUps.map(({ letter, shotIds }) => ({ letter, shotIds })), setUpOf };
}

/** Each `@mention` as the name it stands for; one the world has no sheet for keeps its slug's words. */
export function namedMentions(text: string, nameOf: (slug: string) => string | undefined): string {
  const slugs = new Set(parseMentions(text));
  let out = text;
  for (const slug of [...slugs].sort((a, b) => b.length - a.length)) {
    const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`@${escaped}(?![a-z0-9-])`, "g"), nameOf(slug) ?? slug.replace(/-/g, " "));
  }
  return out;
}

/** The sound kinds that are someone speaking (SPEC-012's display words). */
const SPOKEN_KINDS = new Set(["dialogue", "vo"]);

const WORDS_IN_A_NAME = 4;
/** A beat's name from its first words: up to four, closing on the line's own stop where it has one. */
function beatName(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= WORDS_IN_A_NAME) return words.join(" ");
  return `${words.slice(0, WORDS_IN_A_NAME).join(" ").replace(/[,;:]$/, "")}…`;
}

/**
 * The scene as a Score: its lines in order, each with the shot it plays in, gathered into beats.
 *
 * `beats` are the runs of shots the scene is planned in, in order: a board holds whole beats
 * (`board-seams`), so a scene's boards are its beats until the Score records its own. A shot in no
 * run is a beat of its own. A line nothing covers yet stays in the Score where the script has it,
 * with the beat before it: a Score lists every line of the scene, made or not.
 */
export function sceneScore(input: {
  scene: SceneRecord;
  /** The runs of shot ids to read as beats, in order. */
  beats: readonly (readonly string[])[];
  /** The scene's camera under the production's look (`sceneUnderLook`). */
  defaults: ShotFraming | undefined;
  /** A sheet's name, by id: a speaker's and a mention's. */
  nameOf: (sheetId: string) => string | undefined;
}): SceneScore {
  const shots = orderedShots(input.scene);
  const { setUps, setUpOf } = sceneSetUps(shots, input.defaults);
  const shotIndex = new Map(shots.map((shot, index) => [shot.id, index]));
  // Every shot in exactly one beat, in the scene's order: runs as given, then any shot left over alone.
  const runs: string[][] = [];
  const placed = new Set<string>();
  for (const run of input.beats) {
    const own = run.filter((shotId) => shotIndex.has(shotId) && !placed.has(shotId));
    own.forEach((shotId) => placed.add(shotId));
    if (own.length > 0) runs.push(own);
  }
  for (const shot of shots) if (!placed.has(shot.id)) runs.push([shot.id]);
  runs.sort((a, b) => shotIndex.get(a[0]!)! - shotIndex.get(b[0]!)!);
  const beatOf = new Map<string, number>();
  runs.forEach((run, index) => run.forEach((shotId) => beatOf.set(shotId, index)));
  const lines: ScoreLine[][] = runs.map(() => []);

  const blocks: readonly ScriptBlock[] = input.scene.script?.blocks ?? [];
  if (blocks.length > 0) {
    const shotOf = new Map<string, string>();
    for (const shot of shots) for (const cover of shot.covers ?? []) if (!shotOf.has(cover.blockId)) shotOf.set(cover.blockId, shot.id);
    let current = 0;
    for (const block of blocks) {
      const shotId = shotOf.get(block.id);
      // The screenplay keeps the script's order: a line whose shot sits in an earlier run (a shot
      // moved, or one covering lines either side of another's) stays where the script has it,
      // beside its own picture, rather than reading back into a beat already passed.
      if (shotId !== undefined) current = Math.max(current, beatOf.get(shotId) ?? current);
      const line: ScoreLine = {
        key: block.id,
        kind: block.kind,
        ...(block.speaker === undefined ? {} : { speaker: block.speaker }),
        text: namedMentions(block.text, input.nameOf),
        blockId: block.id,
        ...(shotId === undefined ? {} : { shotId }),
        added: isAddedBlock(block.id),
      };
      // A scene with a script and no shots yet still reads as one run of lines.
      if (lines.length === 0) lines.push([]);
      lines[current]!.push(line);
    }
  } else {
    // No script: each shot's own words are its lines, what it shows and then what is said in it.
    for (const shot of shots) {
      const beat = lines[beatOf.get(shot.id)!]!;
      const shows = namedMentions(shot.description, input.nameOf).trim();
      if (shows !== "") beat.push({ key: `${shot.id}:action`, kind: "action", text: shows, shotId: shot.id, added: false });
      // A line is spoken words; an effect or a bed in the same field is the shot's sound, not a line.
      const said = SPOKEN_KINDS.has(shot.audio?.kind.trim().toLowerCase() ?? "") ? shot.audio?.line?.trim() : undefined;
      if (said !== undefined && said !== "") {
        beat.push({
          key: `${shot.id}:line`,
          kind: "dialogue",
          ...(shot.audio?.speaker === undefined ? {} : { speaker: shot.audio.speaker }),
          text: said,
          shotId: shot.id,
          added: false,
        });
      }
    }
  }

  const beats: ScoreBeat[] = (runs.length > 0 ? runs : lines.length > 0 ? [[]] : []).map((shotIds, index) => {
    const own = lines[index] ?? [];
    const spoken = own.find((line) => line.kind === "dialogue");
    const titled = shotIds.map((shotId) => shots[shotIndex.get(shotId)!]!).find((shot) => shot.title.trim() !== "" && shot.title !== UNTITLED_SHOT);
    return {
      number: index + 1,
      name: spoken !== undefined ? beatName(spoken.text) : titled?.title ?? (own[0] === undefined ? `Beat ${index + 1}` : beatName(own[0].text)),
      shotIds: [...shotIds],
      lines: own,
    };
  });
  return { beats, setUps, setUpOf, spoken: beats.reduce((sum, beat) => sum + beat.lines.filter((line) => line.kind === "dialogue").length, 0) };
}
