import { parseMentions } from "./planning.js";
import type { ProductionBundle } from "./client-state.js";
import { productionShape } from "./production-shape.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import { shotCoverage, UNTITLED_SHOT, type ScriptBlock, type Shot, type ShotFraming } from "./scene.js";
import { sha256Hex } from "./sha256.js";
import type { ScoreBeat, ScorePatch, ScorePerson, ScoreStaves, ScoreTempo } from "./score-record.js";
import { comparedWords, sameSetUp } from "./set-up.js";

/*
 * Arke Score (design turns 291 and 292): a scene written the way a director runs a set, the words,
 * how each is played, where the camera is and what must not change, on one clock.
 *
 * This is the Score as read: the scene's script, shots and boards, and what the scene's `score`
 * record adds to them (`score-record.ts`). It is never a second copy of the scene: every line is a
 * script block (or, where the scene has no script, a shot's own line and description), every
 * set-up is the shots that share one camera, and every beat runs over lines the script holds. A
 * Score that kept its own copy of the words would drift from the script the shots cite, and the
 * shots are what is made.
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
  /** How the line is played, where the Score says. */
  staves?: ScoreStaves;
}

/** A beat of the Score and the lines and shots in it, in order. */
export interface ScoreViewBeat {
  /** The recorded beat's id; absent where the beat is read from the scene's boards. */
  id?: string;
  /** Counted from 1 in the scene's order. */
  number: number;
  /** A name to call it by: its own, else its first spoken words, else its first shot's title. */
  name: string;
  /** The beat's shots in cut order: its strip of pictures. */
  shotIds: string[];
  lines: ScoreLine[];
  turn?: string;
  feel?: string;
  tempo?: ScoreTempo;
  tell?: string;
  intent?: string;
  goingIn?: string;
  people?: Record<string, ScorePerson>;
  nots?: string[];
  sound?: string;
}

/** One camera set-up: the shots seen from it, lettered A, B, C… in order of first use. */
export interface ScoreViewSetUp {
  letter: string;
  shotIds: string[];
  /** Named in the Score; absent where the set-up is read from its shots' cameras alone. */
  name?: string;
  camera?: string;
}

export interface SceneScore {
  beats: ScoreViewBeat[];
  setUps: ScoreViewSetUp[];
  /** Each shot's set-up letter. */
  setUpOf: ReadonlyMap<string, string>;
  /** How many of the Score's lines are spoken. */
  spoken: number;
  /** Whether the scene holds a Score record of its own, beyond what is read from its script and shots. */
  recorded: boolean;
}

/** The letter for the nth set-up: A to Z, then AA, AB… as a clapperboard runs on. */
export function setUpLetter(index: number): string {
  let letter = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) letter = String.fromCharCode(65 + (n % 26)) + letter;
  return letter;
}

/**
 * The scene's set-ups. The Score's own come first, by their letters: a shot is on one when its
 * camera words are the set-up's, compared as `sameSetUp` compares them. Every other shot is read
 * from its camera: shots seen from one set-up share a letter, but only where the camera is named in
 * words, since shots that say nothing of their camera all resolve to the scene's, and lettered
 * together they would call a whole scene one set-up (the same reason `unbrokenTakes` keeps their
 * cuts). Each of those is a set-up of its own, lettered after the Score's.
 */
export function sceneSetUps(
  shots: readonly Shot[],
  defaults: ShotFraming | undefined,
  recorded: readonly { letter: string; camera: string; name?: string | undefined }[] = [],
): { setUps: ScoreViewSetUp[]; setUpOf: Map<string, string> } {
  const setUps: Array<ScoreViewSetUp & { first?: Shot; words?: string }> = recorded.map((setUp) => ({
    letter: setUp.letter,
    shotIds: [],
    camera: setUp.camera,
    ...(setUp.name === undefined ? {} : { name: setUp.name }),
    words: comparedWords(setUp.camera).join(" "),
  }));
  const taken = new Set(setUps.map((setUp) => setUp.letter));
  let next = 0;
  const fresh = () => { while (taken.has(setUpLetter(next))) next++; const letter = setUpLetter(next); taken.add(letter); return letter; };
  const setUpOf = new Map<string, string>();
  for (const shot of shots) {
    const words = comparedWords(shot.camera ?? "").join(" ");
    const named = words.length > 0;
    const same = !named ? undefined
      : setUps.find((setUp) => setUp.first === undefined ? setUp.words === words : comparedWords(setUp.first.camera ?? "").length > 0 && sameSetUp(setUp.first, shot, defaults));
    if (same !== undefined) {
      same.shotIds.push(shot.id);
      same.first ??= shot;
      setUpOf.set(shot.id, same.letter);
      continue;
    }
    const letter = fresh();
    setUps.push({ letter, shotIds: [shot.id], first: shot });
    setUpOf.set(shot.id, letter);
  }
  return { setUps: setUps.map(({ first: _first, words: _words, ...setUp }) => setUp), setUpOf };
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

function spokenLine(shot: Shot) {
  return SPOKEN_KINDS.has(shot.audio?.kind.trim().toLowerCase() ?? "") ? shot.audio?.line?.trim() : undefined;
}

/** The first screenplay link switches performance lookup away from the shot's own line. */
export function hasShotOnlyLine(shot: Shot) {
  return !shot.covers?.length && !!spokenLine(shot);
}

const WORDS_IN_A_NAME = 4;
/** A beat's name from its first words: up to four, closing on the line's own stop where it has one. */
function beatName(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= WORDS_IN_A_NAME) return words.join(" ");
  return `${words.slice(0, WORDS_IN_A_NAME).join(" ").replace(/[,;:]$/, "")}…`;
}

export interface ScoreCoverageLink {
  shot: Shot;
  status: "fresh" | "changed" | "ambiguous";
  /** Only the director can decide whether this shot still covers the new text. */
  confirm?: () => { covers: NonNullable<Shot["covers"]> };
}

function duplicateShotIds(shots: readonly Shot[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of shots) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return duplicates;
}

/** SPEC-023 R-13. Read and cite the original words, before replacing mentions. */
export function scriptCoverageDigests(scene: SceneRecord) {
  const digests = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const block of scene.script?.blocks ?? []) {
    if (digests.has(block.id)) ambiguous.add(block.id);
    digests.set(block.id, `sha256:${sha256Hex(block.text)}`);
  }
  return { digests, ambiguous };
}

export function scoreCoverage(scene: SceneRecord): Map<string, ScoreCoverageLink[]> {
  const { digests, ambiguous } = scriptCoverageDigests(scene);
  const links = new Map<string, ScoreCoverageLink[]>();
  for (const id of digests.keys()) links.set(id, []);
  const shots = orderedShots(scene);
  const duplicateIds = duplicateShotIds(shots);
  for (const shot of shots) {
    const covers = shot.covers ?? [];
    const byBlock = new Map<string, (typeof covers)[number] | null>();
    for (const cover of covers) {
      byBlock.set(cover.blockId, byBlock.has(cover.blockId) ? null : cover);
    }
    for (const [blockId, cover] of byBlock) {
      const line = links.get(blockId);
      if (!line) continue;
      if (ambiguous.has(blockId) || duplicateIds.has(shot.id) || !cover) {
        line.push({ shot, status: "ambiguous" });
      } else if (shotCoverage({ covers: [cover] }, digests) === "changed") {
        const textDigest = digests.get(blockId)!;
        line.push({ shot, status: "changed", confirm: () => ({
          covers: covers.map((item) => item === cover ? { ...item, textDigest } : item),
        }) });
      } else {
        line.push({ shot, status: "fresh" });
      }
    }
  }
  return links;
}

/** A new action link must never move a reading. A duplicate citation can be
 * replaced only when there is a single current action and a single shot. */
export function actionLinkChoices(scene: SceneRecord, blockId: string) {
  const blocks = scene.script?.blocks.filter(block => block.id === blockId);
  if (blocks?.length !== 1 || blocks[0]!.kind !== "action") return [];
  return linkChoices(orderedShots(scene), blocks[0]!);
}

/** Read assigns each line to its first view. Only add angles after it so
 * the new link cannot move the line or replace a shot's own speech. */
export function dialogueLinkChoices(production: ProductionBundle, scene: SceneRecord, blockId: string) {
  const block = scene.script?.blocks.find(item => item.id === blockId);
  if (block?.kind !== "dialogue") return [];
  const shots = screenplayEntryShots(production, scene);
  const linked = shots.filter(shot => shot.covers?.some(cover => cover.blockId === blockId));
  const readings = Object.values(production.performanceReview.selections).filter(({ target, performanceId }) =>
    performanceId && target.sceneId === scene.id && target.blockId === blockId);
  const choices = linkChoices(shots, block);
  const first = linked[0];
  if (!first) return choices.filter(({ shot }) => readings.every(({ target }) => target.shotId === shot.id));
  const repeated = choices.filter(item => item.duplicates > 1);
  if (repeated.length || !block.speaker) return repeated;
  const digest = new Map([[blockId, sha256Hex(block.text)]]);
  if (linked.some(shot => shotCoverage({ covers: shot.covers!.filter(link => link.blockId === blockId) }, digest) !== "fresh") ||
    readings.some(({ target }) => !linked.some(shot => shot.id === target.shotId))) return [];
  const later = new Set(shots.slice(shots.indexOf(first) + 1));
  return choices.filter(({ shot }) => later.has(shot));
}

function linkChoices(shots: readonly Shot[], { id: blockId, text }: ScriptBlock) {
  const textDigest = `sha256:${sha256Hex(text)}`;
  const duplicateIds = duplicateShotIds(shots);
  return shots.flatMap(shot => {
    if (duplicateIds.has(shot.id) || hasShotOnlyLine(shot)) return [];
    const covers = shot.covers ?? [];
    const matches = covers.filter(cover => cover.blockId === blockId);
    if (matches.length === 1) return [];
    const confirm = () => {
      const link = { blockId, textDigest };
      const next = covers.filter(cover => cover.blockId !== blockId);
      next.splice(matches.length ? covers.indexOf(matches[0]!) : next.length, 0, link);
      return { covers: next };
    };
    return [{ shot, duplicates: matches.length, confirm }];
  });
}

function filmScreenplay(production: ProductionBundle) {
  const shape = productionShape(production.meta);
  return !production.spine && shape.medium === "video" && (shape.kind === "film" || shape.isEpisodic);
}

/** Saved lines can be split or moved before the first shot. Never guess between repeated IDs. */
export function canEditScreenplay(production: ProductionBundle, scene: SceneRecord) {
  const blocks = scene.script?.blocks ?? [];
  return filmScreenplay(production) && blocks.length > 0 && new Set(blocks.map(block => block.id)).size === blocks.length;
}

/** A first script replaces the Score's shot-based reading. Never hide a
 * shot's own dialogue or reuse a link to a missing block by adding a line. */
export function screenplayEntry(production: ProductionBundle, scene: SceneRecord) {
  if (!filmScreenplay(production)) return undefined;
  const shots = orderedShots(scene);
  const blocks = scene.script?.blocks ?? [];
  const ids = new Set(blocks.map(block => block.id));
  if (ids.size !== blocks.length || duplicateShotIds(shots).size ||
    shots.some(shot => (!blocks.length && spokenLine(shot)) || shot.covers?.some(link => !ids.has(link.blockId)))) return undefined;
  return { shots: shots.filter(shot => !hasShotOnlyLine(shot)) };
}

export function screenplayEntryShots(production: ProductionBundle, scene: SceneRecord) {
  return screenplayEntry(production, scene)?.shots ?? [];
}

/** The scene's lines in order, each with the shot it plays in. */
function scoreLines(scene: SceneRecord, shots: readonly Shot[], nameOf: (sheetId: string) => string | undefined): ScoreLine[] {
  const blocks: readonly ScriptBlock[] = scene.script?.blocks ?? [];
  const staves = scene.score?.lines ?? {};
  if (blocks.length > 0) {
    const shotOf = new Map<string, string>();
    for (const shot of shots) for (const cover of shot.covers ?? []) if (!shotOf.has(cover.blockId)) shotOf.set(cover.blockId, shot.id);
    return blocks.map((block) => {
      const shotId = shotOf.get(block.id);
      const own = staves[block.id];
      return {
        key: block.id,
        kind: block.kind,
        ...(block.speaker === undefined ? {} : { speaker: block.speaker }),
        text: namedMentions(block.text, nameOf),
        blockId: block.id,
        ...(shotId === undefined ? {} : { shotId }),
        added: isAddedBlock(block.id),
        ...(own === undefined ? {} : { staves: own }),
      };
    });
  }
  // No script: each shot's own words are its lines, what it shows and then what is said in it.
  return shots.flatMap((shot): ScoreLine[] => {
    const lines: ScoreLine[] = [];
    const shows = namedMentions(shot.description, nameOf).trim();
    if (shows !== "") lines.push({ key: `${shot.id}:action`, kind: "action", text: shows, shotId: shot.id, added: false });
    // A line is spoken words; an effect or a bed in the same field is the shot's sound, not a line.
    const said = spokenLine(shot);
    if (said !== undefined && said !== "") {
      lines.push({ key: `${shot.id}:line`, kind: "dialogue", ...(shot.audio?.speaker === undefined ? {} : { speaker: shot.audio.speaker }), text: said, shotId: shot.id, added: false });
    }
    return lines;
  });
}

/** What a recorded beat says of itself, as the view carries it. */
function recordedBeat(beat: ScoreBeat): Omit<ScoreViewBeat, "number" | "name" | "shotIds" | "lines"> {
  const { from: _from, name: _name, ...rest } = beat;
  return rest;
}

/**
 * The scene as a Score: its lines in order, each with the shot it plays in, gathered into beats.
 *
 * Where the Score records its beats, each runs from its first line to the next beat's, and a line
 * before the first is a beat of its own. Until it does, `beats` are the runs of shots the scene is
 * planned in: a board holds whole beats (`board-seams`), so a scene's boards are its beats; a shot
 * in no run is a beat of its own. Either way a line nothing covers yet stays in the Score where the
 * script has it, with the beat it falls in: a Score lists every line of the scene, made or not.
 */
export function sceneScore(input: {
  scene: SceneRecord;
  /** The runs of shot ids to read as beats where the Score records none, in order. */
  beats: readonly (readonly string[])[];
  /** The scene's camera under the production's look (`sceneUnderLook`). */
  defaults: ShotFraming | undefined;
  /** A sheet's name, by id: a speaker's and a mention's. */
  nameOf: (sheetId: string) => string | undefined;
}): SceneScore {
  const shots = orderedShots(input.scene);
  const record = input.scene.score;
  const { setUps, setUpOf } = sceneSetUps(shots, input.defaults, record?.setUps ?? []);
  const lines = scoreLines(input.scene, shots, input.nameOf);
  const shotIndex = new Map(shots.map((shot, index) => [shot.id, index]));
  const named = (beat: { lines: ScoreLine[]; shotIds: string[] }, index: number, own?: string) => {
    if (own !== undefined && own.trim() !== "") return own;
    const spoken = beat.lines.find((line) => line.kind === "dialogue");
    const titled = beat.shotIds.map((shotId) => shots[shotIndex.get(shotId)!]!).find((shot) => shot.title.trim() !== "" && shot.title !== UNTITLED_SHOT);
    return spoken !== undefined ? beatName(spoken.text) : titled?.title ?? (beat.lines[0] === undefined ? `Beat ${index + 1}` : beatName(beat.lines[0].text));
  };

  let groups: Array<{ lines: ScoreLine[]; shotIds: string[]; record?: ScoreBeat }>;
  const recordedBeats = (record?.beats ?? []).filter((beat) => lines.some((line) => line.blockId === beat.from));
  if (recordedBeats.length > 0) {
    // The Score's own beats, over the script: each from its first line to the next one's.
    const starts = new Map(recordedBeats.map((beat) => [beat.from, beat]));
    groups = [];
    for (const line of lines) {
      const begins = line.blockId === undefined ? undefined : starts.get(line.blockId);
      if (begins !== undefined || groups.length === 0) groups.push({ lines: [], shotIds: [], ...(begins === undefined ? {} : { record: begins }) });
      groups.at(-1)!.lines.push(line);
    }
    // Each shot in the beat its first line falls in; a shot that covers nothing stays with the one before it.
    const beatOfLine = new Map<string, number>();
    groups.forEach((group, index) => group.lines.forEach((line) => { if (line.blockId !== undefined) beatOfLine.set(line.blockId, index); }));
    let current = 0;
    for (const shot of shots) {
      // The beat of its earliest line in the script, whatever order its citations are in.
      const beats = (shot.covers ?? []).flatMap((cover) => { const index = beatOfLine.get(cover.blockId); return index === undefined ? [] : [index]; });
      if (beats.length > 0) current = Math.min(...beats);
      groups[current]?.shotIds.push(shot.id);
    }
  } else {
    // Every shot in exactly one run, in the scene's order: runs as given, then any shot left over alone.
    const runs: string[][] = [];
    const placed = new Set<string>();
    for (const run of input.beats) {
      const own = run.filter((shotId) => shotIndex.has(shotId) && !placed.has(shotId));
      own.forEach((shotId) => placed.add(shotId));
      if (own.length > 0) runs.push(own);
    }
    for (const shot of shots) if (!placed.has(shot.id)) runs.push([shot.id]);
    runs.sort((a, b) => shotIndex.get(a[0]!)! - shotIndex.get(b[0]!)!);
    const runOf = new Map<string, number>();
    runs.forEach((run, index) => run.forEach((shotId) => runOf.set(shotId, index)));
    groups = runs.map((shotIds) => ({ lines: [], shotIds }));
    // A scene with lines and no shots yet still reads as one run of lines.
    if (groups.length === 0 && lines.length > 0) groups.push({ lines: [], shotIds: [] });
    let current = 0;
    for (const line of lines) {
      // The screenplay keeps the script's order: a line whose shot sits in an earlier run (a shot
      // moved, or one covering lines either side of another's) stays where the script has it,
      // beside its own picture, rather than reading back into a beat already passed.
      if (line.shotId !== undefined) current = Math.max(current, runOf.get(line.shotId) ?? current);
      groups[current]!.lines.push(line);
    }
  }

  const beats: ScoreViewBeat[] = groups.map((group, index) => ({
    ...(group.record === undefined ? {} : { ...recordedBeat(group.record) }),
    number: index + 1,
    name: named(group, index, group.record?.name),
    shotIds: group.shotIds,
    lines: group.lines,
  }));
  return {
    beats,
    setUps,
    setUpOf,
    spoken: lines.filter((line) => line.kind === "dialogue").length,
    recorded: record !== undefined,
  };
}

/** The Score's going in for a beat: the beat's own, else the scene's. */
export function goingInFor(scene: SceneRecord, beat: Pick<ScoreViewBeat, "goingIn"> | undefined): string | undefined {
  return beat?.goingIn ?? scene.score?.goingIn;
}

/**
 * What a take's look is held to of its scene's Score (design turn 291 rule 14): the intent of the
 * beat the shot is in, in the person's own words, and the scene's locks. Null for a scene with no
 * Score, which asks nothing of a take.
 */
export function scoreLookAsk(scene: SceneRecord, shotId: string): { intent: string | null; locks: string[] } | null {
  if (scene.score === undefined) return null;
  const beat = sceneScore({ scene, beats: [], defaults: undefined, nameOf: () => undefined }).beats.find((candidate) => candidate.shotIds.includes(shotId));
  return { intent: beat?.intent ?? null, locks: (scene.score.locks ?? []).map((lock) => lock.text) };
}

/** What a write says of one beat. */
export type ScoreBeatChange = Exclude<NonNullable<ScorePatch["beats"]>[string], null>;

/** The id a beat read from the boards is recorded under: from its name, made unique among `taken`. */
function newBeatId(beat: Pick<ScoreViewBeat, "name" | "number">, taken: readonly string[]): string {
  const stem = beat.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || `beat-${beat.number}`;
  let id = `bt_${stem}`;
  for (let n = 2; taken.includes(id); n++) id = `bt_${stem}-${n}`;
  return id;
}

/**
 * The patch writing `change` on the Score's beat at `index`. A beat read from the boards is recorded
 * the first time anything is written on it, from its first line of the script, and every other beat
 * read from them is recorded with it, each from its own first line: once any beat is recorded the
 * Score reads its beats from the record alone, so recording only the one written on folded every
 * beat after it into it (codex on PR 3518). Null where the beat has no line of the script to begin
 * from.
 */
export function scoreBeatPatch(scene: SceneRecord, score: Pick<SceneScore, "beats">, index: number, change: ScoreBeatChange): ScorePatch | null {
  const beat = score.beats[index];
  if (beat === undefined) return null;
  if (beat.id !== undefined) return { beats: { [beat.id]: change } };
  const taken = (scene.score?.beats ?? []).map((one) => one.id);
  const beats: Record<string, ScoreBeatChange> = {};
  let own = false;
  score.beats.forEach((candidate, at) => {
    if (candidate.id !== undefined) return;
    const from = candidate.lines.find((line) => line.blockId !== undefined)?.blockId;
    if (from === undefined) return;
    const id = newBeatId(candidate, taken);
    taken.push(id);
    beats[id] = at === index ? { from, ...change } : { from };
    if (at === index) own = true;
  });
  return own ? { beats } : null;
}

/** What a person wants and hides in a beat: the beat's word for them over the scene's, field by field. */
export function personIn(scene: SceneRecord, beat: Pick<ScoreViewBeat, "people"> | undefined, who: string): ScorePerson | undefined {
  const merged = { ...scene.score?.people?.[who], ...beat?.people?.[who] };
  return Object.keys(merged).length === 0 ? undefined : merged;
}
