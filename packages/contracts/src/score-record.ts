import { z } from "zod";
import { SlugSchema } from "./ids.js";

/*
 * What a scene's Score holds that nothing else in the scene did (design turns 291 and 292, epic
 * 3511 slice 2; SPEC-012 R-8's scene, as amended): the moment before, what each person wants and
 * hides, the beats with their turn, feel, tempo, tell and the person's own intent, each line's
 * staves, the camera set-ups with the lines they cover, the locks, and the sound.
 *
 * It lives on the scene record (`score`), beside the script and the shots it directs, because the
 * scene's Score and each shot's Direction are one record: a stave written on a shot's page is the
 * beat's stave, read back on the scene's. A second file would be a second place a line's direction
 * exists, and a direction written twice drifts. Lines are keyed by their script block's id, which
 * survives edits and reorders (SPEC-023 R-13); beats run from a block to the next beat's.
 *
 * These schemas are the read path and are not bounded; `ScorePatchSchema` below, what the wire
 * carries, is. Every field is optional, so a Score written in part reads, and a scene from before
 * it parses unchanged.
 */

const words = z.string();

/** When a line comes in: on the cue, over the other's last words, or after a pause. */
export const SCORE_CUES = ["straight-in", "overlap", "after"] as const;
export type ScoreCue = (typeof SCORE_CUES)[number];

/** A beat's tempo, slowest last: the measure the Direct view draws as bars. */
export const SCORE_TEMPOS = ["quick", "easy", "slowing", "slow", "held"] as const;
export type ScoreTempo = (typeof SCORE_TEMPOS)[number];

/**
 * Where someone looks while a line plays, and when (turn 291 rule 7: eyes are named). `atSec` is
 * from the line's start; a look with none holds for the line. A glance is a look given once.
 */
export const ScoreLookSchema = z
  .object({
    who: SlugSchema.describe("The person looking, by sheet id."),
    at: words.min(1).describe("What they look at, in a few words: \"his mouth\", \"the creek\"."),
    atSec: z.number().min(0).max(120).optional().describe("Seconds from the line's start the look begins; leave it out for the whole line."),
    glance: z.boolean().optional().describe("A look given once and taken back: true. A held look leaves it out."),
  })
  .strict();
export type ScoreLook = z.infer<typeof ScoreLookSchema>;

/**
 * A line's staves (turn 291 rule 6): how it is played, as a director actions it. `playing` is a verb
 * done to the other person, never an adjective; `body` what the eyes, hands, breath and weight do
 * on which words; `eyes` where each looks, in words, with `looks` the same on the clock; `listener`
 * what the other does meanwhile; and the timing. An action line carries how long it takes in `sec`.
 */
export const ScoreStavesSchema = z
  .object({
    playing: words.optional(),
    body: words.optional(),
    eyes: words.optional(),
    looks: z.array(ScoreLookSchema).optional(),
    listener: words.optional(),
    cue: z.enum(SCORE_CUES).optional(),
    pauseSec: z.number().min(0).max(60).optional(),
    sec: z.number().positive().max(120).optional(),
  })
  .strict();
export type ScoreStaves = z.infer<typeof ScoreStavesSchema>;

/** What a person wants from the other and hides, for the scene or from a beat on. */
export const ScorePersonSchema = z
  .object({ want: words.optional(), hide: words.optional(), comesIn: words.optional() })
  .strict();
export type ScorePerson = z.infer<typeof ScorePersonSchema>;

/** A beat id: `bt_` and a slug, stable across edits as a block's is. */
export const ScoreBeatIdSchema = z.string().regex(/^bt_[a-z0-9-]+$/, "expected bt_<slug>");

/**
 * A beat (turn 291 rule 5): a stretch in which one thing changes between the people in it. It runs
 * from its first block to the next beat's. `intent` is the person's own words, kept as written;
 * `nots` are what would make the beat obvious (a held stare, a bitten lip), and travel with it.
 */
export const ScoreBeatSchema = z
  .object({
    id: ScoreBeatIdSchema,
    from: z.string().min(1).describe("The script block the beat begins on."),
    name: words.optional(),
    turn: words.optional(),
    feel: words.optional(),
    tempo: z.enum(SCORE_TEMPOS).optional(),
    tell: words.optional(),
    intent: words.optional(),
    goingIn: words.optional(),
    people: z.record(SlugSchema, ScorePersonSchema).optional(),
    nots: z.array(words.min(1)).optional(),
    /** What the sound does in this beat: what drops away, what is heard close. */
    sound: words.optional(),
  })
  .strict();
export type ScoreBeat = z.infer<typeof ScoreBeatSchema>;

/**
 * A camera set-up (turn 291 rule 8), named once by its letter, with the lines it covers. A shot is
 * on a set-up when its camera words are the set-up's (`sameSetUp`'s comparison); a line can be
 * covered from several set-ups, and the edit chooses.
 */
export const ScoreSetUpSchema = z
  .object({
    letter: z.string().regex(/^[A-Z]{1,3}$/, "expected a capital letter, A to ZZZ"),
    name: words.optional(),
    camera: words.min(1).describe("The set-up in camera words: size, angle, side, height, as a shot's camera says it."),
    lens: words.optional(),
    focus: words.optional(),
    movement: words.optional(),
    lines: z.array(z.string().min(1)).optional(),
  })
  .strict();
export type ScoreSetUp = z.infer<typeof ScoreSetUpSchema>;

/** What a lock holds, which decides its mark on the page. */
export const SCORE_LOCK_KINDS = ["still", "sides", "light", "props", "costume", "seats", "other"] as const;
export type ScoreLockKind = (typeof SCORE_LOCK_KINDS)[number];

/**
 * What holds through the scene and every take must keep (turn 291 rule 9): the fixed world (parked,
 * engine off), who and what is on which side, the light's source, the props and their state,
 * costume, who sits where. Written once; it rides in every prompt it bears on and is checked after
 * every take.
 */
export const ScoreLockSchema = z
  .object({ kind: z.enum(SCORE_LOCK_KINDS), text: words.min(1) })
  .strict();
export type ScoreLock = z.infer<typeof ScoreLockSchema>;

/** A sound at a line: an off-screen event, a crack, a car passing. */
export const ScoreCueSchema = z.object({ blockId: z.string().min(1), text: words.min(1) }).strict();

/** The scene's sound (turn 291 rule 10): its bed, its music or none, and what happens in it. */
export const ScoreSoundSchema = z
  .object({ bed: words.optional(), music: words.optional(), cues: z.array(ScoreCueSchema).optional() })
  .strict();
export type ScoreSound = z.infer<typeof ScoreSoundSchema>;

/*
 * A spotted sound (design turn 294, step 2 of its build; SPEC-036 R-51): once the takes are cut, what
 * is heard and when, on the picture as it plays. Not the stave above, which says what is wanted before
 * the shoot: a spot is timed, in its take's own seconds, so a trim in the Cut does not move it (turn
 * 294 rule 6), and is drawn on the Sound view wherever the scene's cut plays that moment, or outside
 * it where a trim took the moment away. An explicit first-word link overrides only the board time.
 */
export const SCORE_SPOT_LANES = ["line", "effect", "room", "music"] as const;
export type ScoreSpotLane = (typeof SCORE_SPOT_LANES)[number];
export const SCORE_SPOT_LOUD = ["soft", "normal", "loud"] as const;
export const SCORE_SPOT_NEAR = ["close", "room", "far"] as const;
export const ScoreSpotIdSchema = z.string().regex(/^sp_[a-z0-9-]+$/, "expected sp_<slug>");
export const ScoreSpotSchema = z
  .object({
    id: ScoreSpotIdSchema,
    lane: z.enum(SCORE_SPOT_LANES),
    /** The take it is heard in, and when in that take's own seconds; `endSec` where it lasts (a line's last word, a dip, music's out). */
    takeId: z.string().min(1),
    atSec: z.number().min(0).max(36000),
    endSec: z.number().positive().max(36000).optional(),
    /** What it is, in the words Seed Audio is told. A line's words are the Score's own: its block says which. */
    what: words.optional(),
    blockId: z.string().min(1).optional(),
    /** SPEC-069 R-32. Keep take time for unlinking. Only this explicit choice follows speech. */
    followWord: z.string().min(1).optional(),
    loud: z.enum(SCORE_SPOT_LOUD).optional(),
    near: z.enum(SCORE_SPOT_NEAR).optional(),
    offScreen: z.literal(true).optional(),
    /** A room's falling away under the scene, where its bed goes quiet; music's None. */
    dip: z.literal(true).optional(),
    none: z.literal(true).optional(),
    /** Who placed it: Arke's spotting, or the person by hand. */
    by: z.enum(["arke", "person"]),
  })
  .strict().refine(spot => !spot.followWord || spot.lane === "effect" ||
    (spot.lane === "room" && spot.dip === true && spot.endSec !== undefined),
    "Only an effect or a timed room dip can follow a word.");
export type ScoreSpot = z.infer<typeof ScoreSpotSchema>;

export function linkedSoundCues(spots: readonly ScoreSpot[] = []) {
  return spots.flatMap(spot => spot.followWord ? [{ spot, blockId: spot.followWord,
    text: spot.lane === "room" ? "Room dip" : spot.what?.trim() || "Effect" }] : []);
}

export const SceneScoreRecordSchema = z
  .object({
    goingIn: words.optional(),
    people: z.record(SlugSchema, ScorePersonSchema).optional(),
    beats: z.array(ScoreBeatSchema).optional(),
    lines: z.record(z.string().min(1), ScoreStavesSchema).optional(),
    setUps: z.array(ScoreSetUpSchema).optional(),
    locks: z.array(ScoreLockSchema).optional(),
    sound: ScoreSoundSchema.optional(),
    spots: z.array(ScoreSpotSchema).optional(),
  })
  .strict();
export type SceneScoreRecord = z.infer<typeof SceneScoreRecordSchema>;

// ---------------------------------------------------------------------------------------------
// The wire: one bounded patch. A value sets, null clears, absent leaves.
// ---------------------------------------------------------------------------------------------

const PATCH_TEXT = 2000;
const said = z.string().trim().min(1).max(PATCH_TEXT);
const settable = said.nullable().optional();

/*
 * The patch's types are named, not inferred (issue 3527). It rides inside the scene command and the
 * chat action unions, and written out in full there it took their inferred types past the length the
 * engine's declaration build will serialize (TS7056), as a timeline did in PR 2980 and the action
 * registry in PR 3305. Named, each union refers to it once.
 */

/** A line's staves as a patch. */
export interface ScoreStavesPatch {
  playing?: string | null | undefined;
  body?: string | null | undefined;
  eyes?: string | null | undefined;
  looks?: ScoreLook[] | null | undefined;
  listener?: string | null | undefined;
  cue?: ScoreCue | null | undefined;
  pauseSec?: number | null | undefined;
  sec?: number | null | undefined;
}

/** What a person wants and hides, as a patch. */
export interface ScorePersonPatch {
  want?: string | null | undefined;
  hide?: string | null | undefined;
  comesIn?: string | null | undefined;
}

/** A beat as a patch; `from` names its first block, and only a new beat needs it. */
export interface ScoreBeatPatch {
  from?: string | undefined;
  name?: string | null | undefined;
  turn?: string | null | undefined;
  feel?: string | null | undefined;
  tempo?: ScoreTempo | null | undefined;
  tell?: string | null | undefined;
  intent?: string | null | undefined;
  goingIn?: string | null | undefined;
  people?: Record<string, ScorePersonPatch | null> | undefined;
  nots?: string[] | null | undefined;
  sound?: string | null | undefined;
}

/** A camera set-up as a patch, by its letter. */
export interface ScoreSetUpPatch {
  name?: string | null | undefined;
  camera?: string | undefined;
  lens?: string | null | undefined;
  focus?: string | null | undefined;
  movement?: string | null | undefined;
  lines?: string[] | null | undefined;
}

/** The Score as one bounded patch: a value sets, null clears, absent leaves. */
export interface ScorePatch {
  goingIn?: string | null | undefined;
  people?: Record<string, ScorePersonPatch | null> | undefined;
  beats?: Record<string, ScoreBeatPatch | null> | undefined;
  lines?: Record<string, ScoreStavesPatch | null> | undefined;
  setUps?: Record<string, ScoreSetUpPatch | null> | undefined;
  locks?: ScoreLock[] | null | undefined;
  sound?: { bed?: string | null | undefined; music?: string | null | undefined; cues?: Array<{ blockId: string; text: string }> | null | undefined } | null | undefined;
  spots?: Record<string, ScoreSpotPatch | null> | undefined;
}

/** A spot as a patch, by its id: a new spot names its lane, take and time; null takes it away. */
export interface ScoreSpotPatch {
  followWord?: string | null | undefined;
  lane?: ScoreSpotLane | undefined;
  takeId?: string | undefined;
  atSec?: number | undefined;
  endSec?: number | null | undefined;
  what?: string | null | undefined;
  blockId?: string | null | undefined;
  loud?: (typeof SCORE_SPOT_LOUD)[number] | null | undefined;
  near?: (typeof SCORE_SPOT_NEAR)[number] | null | undefined;
  offScreen?: boolean | undefined;
  dip?: boolean | undefined;
  none?: boolean | undefined;
  by?: "arke" | "person" | undefined;
}

const StavesPatchSchema: z.ZodType<ScoreStavesPatch, z.ZodTypeDef, ScoreStavesPatch> = z
  .object({
    playing: settable.describe("A verb the speaker does to the other person: to test, to tease, to disarm. Never an adjective."),
    body: settable.describe("What the eyes, hands, breath and weight do, on which words."),
    eyes: settable.describe("Where each person looks and when, by target: \"her eyes on his mouth; one glance up to his eyes on the last half of the stroke\"."),
    looks: z.array(ScoreLookSchema.extend({ at: said })).max(12).nullable().optional(),
    listener: settable.describe("What the other person does while the line is said."),
    cue: z.enum(SCORE_CUES).nullable().optional(),
    pauseSec: z.number().min(0).max(60).nullable().optional(),
    sec: z.number().positive().max(120).nullable().optional(),
  })
  .strict();

const PersonPatchSchema: z.ZodType<ScorePersonPatch, z.ZodTypeDef, ScorePersonPatch> = z.object({ want: settable, hide: settable, comesIn: settable }).strict();

const BeatPatchSchema: z.ZodType<ScoreBeatPatch, z.ZodTypeDef, ScoreBeatPatch> = z
  .object({
    from: z.string().min(1).optional(),
    name: settable,
    turn: settable.describe("What changes between the people, in a sentence."),
    feel: settable.describe("What the audience should feel: held breath, she is winning."),
    tempo: z.enum(SCORE_TEMPOS).nullable().optional(),
    tell: settable.describe("The one visible thing the beat turns on."),
    intent: settable.describe("The person's own words for the beat, kept exactly as they wrote them."),
    goingIn: settable,
    people: z.record(SlugSchema, PersonPatchSchema.nullable()).optional(),
    nots: z.array(said).max(12).nullable().optional(),
    sound: settable,
  })
  .strict();

const SetUpPatchSchema: z.ZodType<ScoreSetUpPatch, z.ZodTypeDef, ScoreSetUpPatch> = z
  .object({
    name: settable,
    camera: said.optional(),
    lens: settable,
    focus: settable,
    movement: settable,
    lines: z.array(z.string().min(1)).max(200).nullable().optional(),
  })
  .strict();

const spotPatchFields = {
  lane: z.enum(SCORE_SPOT_LANES).optional(),
  takeId: z.string().min(1).optional(),
  atSec: z.number().min(0).max(36000).optional(),
  endSec: z.number().positive().max(36000).nullable().optional(),
  what: settable,
  blockId: z.string().min(1).nullable().optional(),
  loud: z.enum(SCORE_SPOT_LOUD).nullable().optional(),
  near: z.enum(SCORE_SPOT_NEAR).nullable().optional(),
  offScreen: z.boolean().optional(),
  dip: z.boolean().optional(),
  none: z.boolean().optional(),
};
const SpotPatchSchema: z.ZodType<ScoreSpotPatch, z.ZodTypeDef, ScoreSpotPatch> = z
  .object({ ...spotPatchFields, followWord: z.string().min(1).nullable().optional(), by: z.enum(["arke", "person"]).optional() })
  .strict();

const scorePatchFields = {
  goingIn: settable.describe("What has just happened and what each person knows, in a sentence or two."),
  people: z.record(SlugSchema, PersonPatchSchema.nullable()).optional(),
  beats: z.record(ScoreBeatIdSchema, BeatPatchSchema.nullable()).optional(),
  lines: z.record(z.string().min(1), StavesPatchSchema.nullable()).optional(),
  setUps: z.record(ScoreSetUpSchema.shape.letter, SetUpPatchSchema.nullable()).optional(),
  locks: z.array(ScoreLockSchema.extend({ text: said })).max(24).nullable().optional(),
  sound: z
    .object({ bed: settable, music: settable, cues: z.array(ScoreCueSchema.extend({ text: said })).max(48).nullable().optional() })
    .strict()
    .nullable()
    .optional(),
};
export const ScorePatchSchema: z.ZodType<ScorePatch, z.ZodTypeDef, ScorePatch> = z
  .object({ ...scorePatchFields, spots: z.record(ScoreSpotIdSchema, SpotPatchSchema.nullable()).optional() })
  .strict();

/**
 * The Score patch an adaptation may carry: everything but spots, which need takes on the cut, and an
 * adapted scene has none yet.
 */
export type ChatScorePatch = Omit<ScorePatch, "spots">;
export const ChatScorePatchSchema: z.ZodType<ChatScorePatch, z.ZodTypeDef, ChatScorePatch> = z.object(scorePatchFields).strict();

/*
 * Arke's set-score (design turn 294, step 3; SPEC-036 R-52): the Score with its spots, but never who
 * placed them. A spot Arke sends is Arke's: the conversation's commands are read through
 * `arkeSpotted`, so the card, its preview and its write all say so, and the Sound view can tell
 * Arke's spotting from the person's hand.
 */
export type ChatScoreSpotPatch = Omit<ScoreSpotPatch, "by" | "followWord">;
export interface ChatSetScorePatch extends ChatScorePatch {
  spots?: Record<string, ChatScoreSpotPatch | null> | undefined;
}
const ChatSpotPatchSchema: z.ZodType<ChatScoreSpotPatch, z.ZodTypeDef, ChatScoreSpotPatch> = z.object(spotPatchFields).strict();
export const ChatSetScorePatchSchema: z.ZodType<ChatSetScorePatch, z.ZodTypeDef, ChatSetScorePatch> = z
  .object({ ...scorePatchFields, spots: z.record(ScoreSpotIdSchema, ChatSpotPatchSchema.nullable()).optional() })
  .strict();

/** A conversation's Score patch with each spot it places stamped as Arke's; one without spots is returned as it is. */
export function arkeSpotted(patch: ChatSetScorePatch): ScorePatch {
  if (patch.spots === undefined) return patch;
  return { ...patch, spots: Object.fromEntries(Object.entries(patch.spots).map(([id, spot]) => [id, spot === null ? null : { ...spot, by: "arke" as const }])) };
}

/** Whether a patch places or removes spots and touches nothing else of the Score: a spotting card. */
export function onlySpots(patch: ScorePatch): boolean {
  return patch.spots !== undefined && Object.entries(patch).every(([key, value]) => key === "spots" || value === undefined);
}

/**
 * The spotting card's lines (turn 294a): each lane's cues the card leaves, as they will stand. Room
 * counts its bed and its dips; Music says None where all it holds is none.
 */
export function spottingLines(spots: readonly ScoreSpot[], removed = 0): Array<{ label: string; detail: string }> {
  const of = (lane: ScoreSpotLane) => spots.filter((spot) => spot.lane === lane);
  const lines: Array<{ label: string; detail: string }> = [];
  const lineCount = of("line").length, effects = of("effect").length;
  if (lineCount > 0) lines.push({ label: "Lines", detail: `${lineCount}` });
  if (effects > 0) lines.push({ label: "Effects", detail: `${effects}` });
  const beds = of("room").filter((spot) => spot.dip !== true).length, dips = of("room").filter((spot) => spot.dip === true).length;
  const dipped = `${dips} dip${dips === 1 ? "" : "s"}`;
  if (beds + dips > 0) lines.push({ label: "Room", detail: beds === 0 ? dipped : dips === 0 ? `${beds}` : `${beds} · ${dipped}` });
  const music = of("music"), playing = music.filter((spot) => spot.none !== true).length;
  if (music.length > 0) lines.push({ label: "Music", detail: playing === 0 ? "None" : `${playing}` });
  if (removed > 0) lines.push({ label: "Removed", detail: `${removed}` });
  return lines;
}

/** Why a patch cannot be applied, said the way the scene writer says a refusal. */
export class ScorePatchRefused extends Error {
  constructor(readonly reasons: string[]) {
    super(reasons.join("; "));
  }
}

/** Fields of an object patch merged: a value sets, null clears, absent leaves; an emptied object is absent. */
function mergeFields<T extends Record<string, unknown>>(current: T | undefined, patch: object): T | undefined {
  const next: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value === undefined) continue;
    // An emptied list is cleared as null is: the Score never holds an empty `nots` or `looks`.
    if (value === null || (Array.isArray(value) && value.length === 0)) delete next[key];
    else next[key] = value;
  }
  return Object.keys(next).length === 0 ? undefined : (next as T);
}

function mergePeople(current: Record<string, ScorePerson> | undefined, patch: Record<string, z.infer<typeof PersonPatchSchema> | null> | undefined): Record<string, ScorePerson> | undefined {
  if (patch === undefined) return current;
  const next: Record<string, ScorePerson> = { ...current };
  for (const [who, change] of Object.entries(patch)) {
    if (change === null) { delete next[who]; continue; }
    const merged = mergeFields<ScorePerson>(next[who], change);
    if (merged === undefined) delete next[who];
    else next[who] = merged;
  }
  return Object.keys(next).length === 0 ? undefined : next;
}

/**
 * The Score after a patch, against the scene's script: every line and every beat's first block must
 * be a block of the script, and every cue's. Beats are kept in the script's order. A Score emptied
 * by the patch is absent, so a scene that never had one and one that lost it read the same.
 */
export function applyScorePatch(current: SceneScoreRecord | undefined, patch: ScorePatch, blockIds: readonly string[]): SceneScoreRecord | undefined {
  const known = new Set(blockIds);
  const refused: string[] = [];
  const block = (id: string, what: string) => { if (!known.has(id)) refused.push(`${what}: ${id} is not a line of this scene's script`); };
  let next: Record<string, unknown> = { ...current };

  if (patch.goingIn !== undefined) next = mergeFields({ ...next }, { goingIn: patch.goingIn }) ?? {};
  if (patch.people !== undefined) {
    const people = mergePeople(current?.people, patch.people);
    if (people === undefined) delete next.people; else next.people = people;
  }

  if (patch.lines !== undefined) {
    const lines: Record<string, ScoreStaves> = { ...current?.lines };
    for (const [blockId, change] of Object.entries(patch.lines)) {
      // A line's staves can always be let go of, its block gone or not: only a stave set must have one.
      if (change === null) { delete lines[blockId]; continue; }
      block(blockId, "a line's staves");
      const merged = mergeFields<ScoreStaves>(lines[blockId], change);
      if (merged === undefined) delete lines[blockId]; else lines[blockId] = merged;
    }
    if (Object.keys(lines).length === 0) delete next.lines; else next.lines = lines;
  }

  if (patch.beats !== undefined) {
    const beats = new Map((current?.beats ?? []).map((beat) => [beat.id, beat]));
    for (const [id, change] of Object.entries(patch.beats)) {
      if (change === null) { beats.delete(id); continue; }
      const before = beats.get(id);
      const from = change.from ?? before?.from;
      if (from === undefined) { refused.push(`beat ${id} names no line it begins on`); continue; }
      block(from, `beat ${id}`);
      const { people: peoplePatch, ...rest } = change;
      const base: Record<string, unknown> = { ...before };
      delete base.id;
      delete base.people;
      const merged = mergeFields<Record<string, unknown>>(base, { ...rest, from }) ?? { from };
      const people = mergePeople(before?.people, peoplePatch);
      beats.set(id, { id, ...merged, ...(people === undefined ? {} : { people }) } as ScoreBeat);
    }
    const order = new Map(blockIds.map((id, index) => [id, index]));
    const list = [...beats.values()].sort((a, b) => (order.get(a.from) ?? 0) - (order.get(b.from) ?? 0));
    const starts = new Set<string>();
    for (const beat of list) {
      if (starts.has(beat.from)) refused.push(`two beats begin on ${beat.from}`);
      starts.add(beat.from);
    }
    if (list.length === 0) delete next.beats; else next.beats = list;
  }

  if (patch.setUps !== undefined) {
    const setUps = new Map((current?.setUps ?? []).map((setUp) => [setUp.letter, setUp]));
    for (const [letter, change] of Object.entries(patch.setUps)) {
      if (change === null) { setUps.delete(letter); continue; }
      const before = setUps.get(letter);
      const camera = change.camera ?? before?.camera;
      if (camera === undefined) { refused.push(`set-up ${letter} has no camera`); continue; }
      for (const id of change.lines ?? []) block(id, `set-up ${letter}`);
      const base: Record<string, unknown> = { ...before };
      delete base.letter;
      const merged = mergeFields<Record<string, unknown>>(base, { ...change, camera }) ?? { camera };
      setUps.set(letter, { letter, ...merged } as ScoreSetUp);
    }
    const list = [...setUps.values()].sort((a, b) => a.letter.length - b.letter.length || a.letter.localeCompare(b.letter));
    if (list.length === 0) delete next.setUps; else next.setUps = list;
  }

  if (patch.locks !== undefined) {
    if (patch.locks === null || patch.locks.length === 0) delete next.locks; else next.locks = patch.locks;
  }

  if (patch.sound !== undefined) {
    if (patch.sound === null) delete next.sound;
    else {
      for (const cue of patch.sound.cues ?? []) block(cue.blockId, "a sound");
      const sound = mergeFields<ScoreSound>(current?.sound, patch.sound);
      if (sound === undefined) delete next.sound;
      else next.sound = sound;
    }
  }

  if (patch.spots !== undefined) {
    const spots = new Map((current?.spots ?? []).map((spot) => [spot.id, spot]));
    for (const [id, change] of Object.entries(patch.spots)) {
      if (change === null) { spots.delete(id); continue; }
      const before = spots.get(id);
      const base: Record<string, unknown> = { ...before };
      delete base.id;
      // A flag is written only where it is true, as the record keeps it.
      const flags = Object.fromEntries((["offScreen", "dip", "none"] as const).flatMap((key) => change[key] === undefined ? [] : [[key, change[key] ? true : null]]));
      const merged = mergeFields<Record<string, unknown>>(base, { ...change, ...flags }) ?? {};
      const spot = ScoreSpotSchema.safeParse({ id, by: "person", ...merged });
      if (!spot.success) { refused.push(`spot ${id} needs its lane, its take and when`); continue; }
      if (spot.data.lane === "line" && spot.data.blockId === undefined) { refused.push(`spot ${id} is a line and names no line`); continue; }
      if (spot.data.blockId !== undefined) block(spot.data.blockId, `spot ${id}`);
      if (change.followWord) block(change.followWord, `first word for ${id}`);
      if (spot.data.endSec !== undefined && spot.data.endSec <= spot.data.atSec) { refused.push(`spot ${id} ends before it starts`); continue; }
      spots.set(id, spot.data);
    }
    // In the order they are heard within each take, so the record reads the way the board does.
    const list = [...spots.values()].sort((a, b) => a.takeId.localeCompare(b.takeId) || a.atSec - b.atSec || a.id.localeCompare(b.id));
    if (list.length === 0) delete next.spots; else next.spots = list;
  }

  if (refused.length > 0) throw new ScorePatchRefused(refused);
  const score = SceneScoreRecordSchema.parse(next);
  return Object.keys(score).length === 0 ? undefined : score;
}

/**
 * A Score kept to the blocks a script still holds: a line's staves, a beat that begins on a block,
 * a set-up's line and a sound's cue on a block the script let go of are let go of with it, so a
 * re-adapted scene never keeps direction for words it no longer says.
 */
export function scoreWithin(score: SceneScoreRecord | undefined, blockIds: ReadonlySet<string>): SceneScoreRecord | undefined {
  if (score === undefined) return undefined;
  const next: Record<string, unknown> = { ...score };
  if (score.lines !== undefined) {
    const lines = Object.fromEntries(Object.entries(score.lines).filter(([blockId]) => blockIds.has(blockId)));
    if (Object.keys(lines).length === 0) delete next.lines; else next.lines = lines;
  }
  if (score.beats !== undefined) {
    const beats = score.beats.filter((beat) => blockIds.has(beat.from));
    if (beats.length === 0) delete next.beats; else next.beats = beats;
  }
  if (score.setUps !== undefined) {
    next.setUps = score.setUps.map((setUp) => {
      if (setUp.lines === undefined) return setUp;
      const lines = setUp.lines.filter((blockId) => blockIds.has(blockId));
      const { lines: _lines, ...rest } = setUp;
      return lines.length === 0 ? rest : { ...rest, lines };
    });
  }
  if (score.sound?.cues !== undefined) {
    const cues = score.sound.cues.filter((cue) => blockIds.has(cue.blockId));
    const { cues: _cues, ...rest } = score.sound;
    const sound = cues.length === 0 ? rest : { ...rest, cues };
    if (Object.keys(sound).length === 0) delete next.sound; else next.sound = sound;
  }
  if (score.spots !== undefined) {
    // A spot of a line the script let go of goes with it; every other spot is the picture's, and stays.
    const spots = score.spots.filter((spot) => spot.blockId === undefined || blockIds.has(spot.blockId));
    if (spots.length === 0) delete next.spots; else next.spots = spots;
  }
  return Object.keys(next).length === 0 ? undefined : (next as SceneScoreRecord);
}
