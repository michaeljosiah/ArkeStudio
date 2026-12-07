import { z } from "zod";
import { AGENT_TAKE_STRIP_LIMITS, type AgentMediaRegion } from "./agent-measure.js";
import { canonicalJson } from "./canonical-json.js";
import type { ProductionBundle } from "./client-state.js";
import { IsoDateTimeSchema, Sha256Schema, ShotIdSchema, TakeIdSchema } from "./ids.js";
import { parseMentions, shotPlaceId } from "./planning.js";
import { mainPhotoFor, type ReferenceKit } from "./reference.js";
import type { Shot } from "./scene.js";
import { orderedShots, type SceneRecord } from "./scene-flow.js";
import { scoreLookAsk } from "./arke-score.js";
import { sha256Hex } from "./sha256.js";
import { takeCheckSource } from "./take-checks.js";
import type { Take } from "./take.js";
import type { Sheet } from "./world.js";

/**
 * What was seen of a take's acting once it was looked at (issue 3452). A film's third chapter had a
 * man stand motionless for seven seconds while the woman opposite spoke, and its hardest line
 * delivered smiling, and every take had passed its checks: they measured words, voices, cuts, the
 * camera, the light and lip sync, and none looked at a body or a face. Stillness can be measured,
 * and is, with the take's other checks. Whether a take plays what its shot asked cannot be, so it
 * is looked at, through a strip of the take's frames (`take_strip`), and what was seen is filed on
 * a card a person approves, as a cut's joins are (`join-verdicts.ts`).
 *
 * The same look answers three things a later take showed no number would catch: a person who
 * faded in after the take began, a light that came up with nothing in the shot to bring it up, and
 * a camera that pushed through a windscreen its words said to stay in front of. Each is an item of
 * the one answer, not a check of its own.
 *
 * Places came a take later (issue 3496): a man carried in from the shot before's last frame behind
 * a car's wheel sat in the new take in front of the dashboard, facing backwards, with every line
 * right and every face its sheet's. "Everyone in" asks whether each person is there, not whether
 * they are where the shot puts them, so the look holds each person against the shot's whereabouts.
 *
 * Likeness came after (issue 3498): three takes in a car were chained, each opening on the last
 * frame of the one before, and the first had drawn a woman with a face close to hers but not hers.
 * Every take after it carried that face, and nothing asked whether a face was the person's. The
 * look holds each face against the person's main photo, which the strip shows beside the frames.
 *
 * The set came next (issue 3500): a dozen takes inside a car parked by a creek, every prompt saying
 * it was parked, and about half of those that opened on the take before's last frame came back with
 * the kerb, the lamp posts and a row of houses sliding past the side windows while the two inside
 * ate and talked as if parked. Takes made fresh from references stayed still. The look asks whether
 * the world outside a window or behind the action stays where the shot puts it.
 */
export const TAKE_LOOK_ITEMS = ["performance", "presence", "places", "likeness", "set", "light", "camera"] as const;
export type TakeLookItemId = typeof TAKE_LOOK_ITEMS[number];

/** Each item's answers: what the shot asked, what it did not, and a strip that does not show it. */
export const TAKE_LOOK_ANSWERS = {
  performance: ["plays", "does-not-play", "cannot-tell"],
  presence: ["throughout", "not-throughout", "cannot-tell"],
  places: ["as-placed", "not-as-placed", "cannot-tell"],
  likeness: ["matches", "does-not-match", "cannot-tell"],
  set: ["holds", "moves", "cannot-tell"],
  light: ["holds", "changes", "cannot-tell"],
  camera: ["as-written", "not-as-written", "cannot-tell"],
} as const;

/** One item's answer. */
export type TakeLookAnswer<T extends TakeLookItemId> = typeof TAKE_LOOK_ANSWERS[T][number];

/** The items as the take's panel labels them. */
export const TAKE_LOOK_NAMES: Readonly<Record<TakeLookItemId, string>> = { performance: "Performance", presence: "Everyone in", places: "Places", likeness: "Likeness", set: "Set", light: "Light", camera: "Camera" };

/** An answer as a card's line or the panel says it. */
export const TAKE_LOOK_ANSWER_NAMES: Readonly<Record<string, string>> = {
  plays: "Plays it", "does-not-play": "Does not play it", "cannot-tell": "Cannot tell",
  throughout: "Throughout", "not-throughout": "Not throughout",
  "as-placed": "As placed", "not-as-placed": "Not as placed",
  matches: "Matches", "does-not-match": "Does not match",
  holds: "Holds", moves: "Moves", changes: "Changes",
  "as-written": "As written", "not-as-written": "Not as written",
};

/** What the panel says of an item a look never answered: places, likeness or the set, on a look filed before it was asked. */
export const TAKE_LOOK_UNANSWERED = "Not answered";

/** A take's look key, as its strip gives it and a look names it. */
export const TakeLookKeySchema = z.string().regex(/^tl_[0-9a-f]{16}$/, "expected a take's key from take_strip: tl_ and 16 hex digits");
/** What it plays instead, who is missing and when, what moved or what the light or the camera does: a few words. */
export const TAKE_LOOK_NOTE_MAX = 200;
/** The main photo each person's face is held against, by sheet: the kit's file (`takeLookPhotos`). */
export const TakeLookPhotosSchema = z.record(z.string().min(1).max(200), z.string().min(1).max(400));
/** One card files the takes a run looked at: a strip is one of its 24 pictures. */
export const MAX_TAKE_LOOKS = 24;

/** The "no" answer of each item says what was seen instead: alone it sends the next person back to the frames. */
const NOTE_OWED: ReadonlyArray<{ item: TakeLookItemId; answer: string; message: string }> = [
  { item: "performance", answer: "does-not-play", message: "A take that does not play its note says what it plays instead." },
  { item: "presence", answer: "not-throughout", message: "Say who is not in the take throughout, and when." },
  { item: "places", answer: "not-as-placed", message: "Say who is not where the shot puts them, and where they are instead." },
  { item: "likeness", answer: "does-not-match", message: "Say whose face is not their main photo's, and what differs." },
  { item: "set", answer: "moves", message: "Say what moved outside or behind the action, and when." },
  { item: "light", answer: "changes", message: "Say when the light changes, and how." },
  { item: "camera", answer: "not-as-written", message: "Say what the camera does instead." },
];

type Answered = Partial<Record<TakeLookItemId, { answer: string; note?: string | undefined }>>;
const owesNotes = (value: Answered, ctx: z.RefinementCtx) => {
  for (const owed of NOTE_OWED) {
    const given = value[owed.item];
    if (given?.answer === owed.answer && given.note === undefined) ctx.addIssue({ code: "custom", path: [owed.item, "note"], message: owed.message });
  }
};

/** One item's answer, with the note as a card takes it (trimmed) or as the record keeps it. */
const lookItem = <T extends TakeLookItemId>(item: T, note: z.ZodString) =>
  z.object({ answer: z.enum(TAKE_LOOK_ANSWERS[item]), note: note.optional() }).strict();

/** The seven items, with the note as a card takes it or as the record keeps it. */
function lookItems(note: z.ZodString) {
  return { performance: lookItem("performance", note), presence: lookItem("presence", note), places: lookItem("places", note),
    likeness: lookItem("likeness", note), set: lookItem("set", note), light: lookItem("light", note), camera: lookItem("camera", note) };
}

/** A look as Arke files it: the take by the key its strip gave, and what was seen. Every item is answered. */
export const TakeLookInputSchema = z
  .object({ key: TakeLookKeySchema, ...lookItems(z.string().trim().min(1).max(TAKE_LOOK_NOTE_MAX)) })
  .strict()
  .superRefine(owesNotes);
export type TakeLookInput = z.infer<typeof TakeLookInputSchema>;

/**
 * One take's look, a line of `productions/<id>/take-looks.jsonl`. Beside the take, never in it, as
 * its checks are: a take is the record of what was asked and what came back, and a judgement made
 * afterwards is neither. The newest line for a key is that take's look, and it counts only while
 * the take still has that key. The take, its media and its trim say what it was of, for a person
 * reading the record; the key alone is what stands.
 */
export const TakeLookRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    ts: IsoDateTimeSchema,
    key: TakeLookKeySchema,
    takeId: TakeIdSchema,
    shotId: ShotIdSchema,
    /** The clip looked at (a segment's is its pass's), in the take's own form. */
    sourceHash: Sha256Schema,
    /** Seconds into the take its shot played from when it was looked at. */
    trimInSec: z.number().finite().min(0),
    ...lookItems(z.string().min(1).max(TAKE_LOOK_NOTE_MAX)),
    /**
     * Absent on a look filed before places were asked (issue 3496), which reads as not having
     * answered it rather than as wrong; the record is the read path, so the older line still reads.
     */
    places: lookItem("places", z.string().min(1).max(TAKE_LOOK_NOTE_MAX)).optional(),
    /** Absent on a look filed before likeness was asked (issue 3498), read the same way as places. */
    likeness: lookItem("likeness", z.string().min(1).max(TAKE_LOOK_NOTE_MAX)).optional(),
    /** Absent on a look filed before the set was asked (issue 3500), read the same way. */
    set: lookItem("set", z.string().min(1).max(TAKE_LOOK_NOTE_MAX)).optional(),
    /**
     * The main photo each face was held against, by sheet, as the kits named them when the look was
     * filed (`takeLookPhotos`). A photo replaced since leaves the faces judged against another face,
     * so the likeness answer stops counting and the rest of the look stands (review of PR 3499).
     * Absent beside an answer filed without it, which stands as it was read.
     */
    likenessPhotos: TakeLookPhotosSchema.optional(),
    /** Who filed it: the conversation whose card a person approved. */
    by: z.string().min(1).max(200),
    /** The card that filed it, so a card run twice files once. */
    requestId: z.string().min(1).max(200).optional(),
  })
  .strict()
  .superRefine(owesNotes);
export type TakeLookRecord = z.infer<typeof TakeLookRecordSchema>;

type Production = Pick<ProductionBundle, "takes" | "scenes" | "selections">;

/** The shot a take is of and its scene: the first scene that holds the shot, as the take's checks find it. */
export function takeLookShot(production: Pick<ProductionBundle, "scenes">, take: Take): { scene: SceneRecord; shot: Shot } | null {
  const shotId = take.coversShots.length === 1 ? take.coversShots[0] : undefined;
  if (shotId === undefined) return null;
  for (const scene of production.scenes) {
    let shots: Shot[];
    try { shots = orderedShots(scene); } catch { continue; }
    const shot = shots.find((candidate) => candidate.id === shotId);
    if (shot) return { scene, shot };
  }
  return null;
}

/** Where the shot starts in the take: its trim while the take is the shot's choice, else the take's start. */
export function takeLookTrim(production: Pick<ProductionBundle, "selections">, take: Take): number {
  const selection = production.selections[take.coversShots[0] ?? ""];
  return selection?.acceptedTakeId === take.id ? selection.trimInSec ?? 0 : 0;
}

/**
 * The shot's words a look is judged against, as its strip gives them: the performance note, the
 * description (whose @mentions are who the shot names), the camera's words, and where everyone is
 * as it opens and ends (issue 3496). The take's own prompt is given beside them and does not change.
 *
 * Whereabouts are here only when the shot says them, so a shot without them keeps the key it had
 * before they were read, and a look filed at it then still stands (its places unanswered).
 */
export function takeLookWords(shot: Shot): { performance: string; description: string; camera: string; movement: string; opens?: string; ends?: string } {
  const opens = shot.whereabouts?.opens?.trim(), ends = shot.whereabouts?.ends?.trim();
  return { performance: shot.performance?.trim() ?? "", description: shot.description, camera: shot.camera?.trim() ?? "", movement: shot.framing?.movement?.trim() ?? "",
    ...(opens ? { opens } : {}), ...(ends ? { ends } : {}) };
}

/**
 * The two regions of the frame the strip's band lays side by side, about one picture a second, so a
 * world that slides past a window shows as pictures that do not repeat (issue 3500). Nothing finds
 * a window in the picture: they are fixed boxes, in fractions of the frame. Where the shot's place is
 * a vehicle (`takeLookBand`), its side windows: the outer quarter each side, above the middle, where
 * a car's side glass sits in a two-shot through the windscreen, from the back seat, or behind
 * someone in a single. Elsewhere, the frame's outer fifth each side, its whole height: the room
 * behind the action. A window anywhere else (the rear glass between two heads, a windscreen behind a
 * reverse) is not in them, and a head or a shoulder often is; the frames show the whole picture.
 */
export const TAKE_STRIP_BANDS: Readonly<Record<"windows" | "edges", { left: AgentMediaRegion; right: AgentMediaRegion }>> = {
  windows: { left: { x: 0, y: 0, width: .25, height: .6 }, right: { x: .75, y: 0, width: .25, height: .6 } },
  edges: { left: { x: 0, y: 0, width: .2, height: 1 }, right: { x: .8, y: 0, width: .2, height: 1 } },
};

/** A vehicle, by a place's name or id: a car, a van, a taxi, a bus, a train, a boat. */
const VEHICLE = /\b(?:cars?|vans?|taxis?|cabs?|bus|buses|minibus(?:es)?|trucks?|lorry|lorries|jeeps?|suvs?|limos?|limousines?|trams?|trains?|carriages?|boats?|ferry|ferries)\b/i;
/** A shot's words that put it inside one. "A car passes" does not: the street outside one is not. */
const VEHICLE_INSIDE = /\b(?:driver['\u2019]?s seat|passenger(?:['\u2019]?s)? seat|back seats?|rear seats?|front seats?|steering wheel|dashboard|windscreen|windshield)\b/i;

/**
 * Which regions a take's strip lays in its band (issue 3500): a vehicle's windows where the shot's
 * place (`shotPlaceId`: the first place its description cites, else the scene's) has a name or id
 * that says it is one, or the shot's own words put it in a seat, behind a wheel or a windscreen;
 * the frame's edges otherwise. Read from words, so a car called by a name of its own alone ("the
 * Mercedes") reads as edges, which still shows the frame's sides. `place` is that place's name.
 */
export function takeLookBand(scene: Pick<SceneRecord, "inherits">, shot: Shot, sheets: readonly Sheet[]): { of: "windows" | "edges"; place: string | null } {
  const placeId = shotPlaceId(scene, shot, sheets), place = sheets.find((sheet) => sheet.id === placeId && sheet.type === "location");
  const vehicle = (place !== undefined && VEHICLE.test(`${place.name} ${place.id.replace(/-/g, " ")}`)) || VEHICLE_INSIDE.test(Object.values(takeLookWords(shot)).join("\n"));
  return { of: vehicle ? "windows" : "edges", place: place?.name ?? null };
}

/**
 * The frame places are held against where the shot says no whereabouts: the last frame of the shot
 * before, when its clip opens on it, as that shot's chosen take plays it. Null where the shot says
 * its whereabouts, does not open on the shot before, or has none before it.
 */
export function takeLookOpensOn(production: Pick<ProductionBundle, "selections">, scene: SceneRecord, shot: Shot): { shot: Shot; takeId: string | null } | null {
  if (shot.whereabouts?.opens?.trim() || shot.whereabouts?.ends?.trim() || shot.continuity?.openOnPrevious !== true) return null;
  let shots: Shot[];
  try { shots = orderedShots(scene); } catch { return null; }
  const before = shots[shots.findIndex((candidate) => candidate.id === shot.id) - 1];
  return before === undefined ? null : { shot: before, takeId: production.selections[before.id]?.acceptedTakeId ?? null };
}

/**
 * A take's look key: sixteen hex digits of what a look at it judged. The picture is the take's
 * media, its range of a pass, and the trim it plays from, so a trim that leaves out the first two
 * seconds makes it another look: a person missing from those seconds is no longer missing. The
 * words are every one of the shot's its strip gives as what the take is held against
 * (`takeLookWords`). Keyed on the note alone, a look that the camera did as written, or that
 * everyone named was in, stood after the shot's camera words or its cast were changed, for words
 * nobody had held the take against (review of PR 3495). Null for a take whose picture the checks
 * cannot find (a still, a pass of several shots).
 *
 * Where places are held against the shot before's last frame (`takeLookOpensOn`), that shot and its
 * chosen take are in the key too: reordered or retaken, the frame is another, and a look that found
 * everyone as placed against the old one no longer says so (review of PR 3497).
 */
export function takeLookKey(production: Production, take: Take): string | null {
  const source = takeCheckSource(production.takes, take), place = source === null ? null : takeLookShot(production, take);
  if (source === null || place === null) return null;
  const opensOn = takeLookOpensOn(production, place.scene, place.shot);
  const asked = scoreLookAsk(place.scene, place.shot.id);
  return `tl_${sha256Hex(canonicalJson({ takeId: take.id, hash: source.hash, startSec: source.startSec, endSec: source.endSec,
    trimInSec: takeLookTrim(production, take), words: takeLookWords(place.shot),
    ...(opensOn === null ? {} : { opensOn: { shotId: opensOn.shot.id, takeId: opensOn.takeId } }),
    // A look judged against the Score's intent and locks is stale once they change (epic 3511); a
    // scene with neither keys its looks as it always has.
    ...(asked === null || (asked.intent === null && asked.locks.length === 0) ? {} : { score: asked }) })).slice(0, 16)}`;
}

/** The world's people and their kits, which a likeness answer is held to. */
export interface TakeLookKits {
  sheets: ReadonlyArray<{ id: string; type: string }>;
  referenceKits: readonly ReferenceKit[];
}

/**
 * The main photo of each person a shot names, by sheet (issue 3498): the photos its strip opens on
 * and a likeness answer is judged against. The characters its description @mentions, in the
 * world's order, a page's row of them at most, each with the file its kit names, legacy anchors
 * included. Someone with no main photo is not here: their face was judged against nothing.
 */
export function takeLookPhotos(kits: TakeLookKits, shot: Pick<Shot, "description">): Record<string, string> {
  const named = new Set(parseMentions(shot.description)), photos: Record<string, string> = {};
  for (const sheet of kits.sheets.filter((candidate) => candidate.type === "character" && named.has(candidate.id)).slice(0, AGENT_TAKE_STRIP_LIMITS.photos)) {
    const kit = kits.referenceKits.find((candidate) => candidate.sheetId === sheet.id), photo = kit ? mainPhotoFor(kit) : null;
    if (photo) photos[sheet.id] = photo.file;
  }
  return photos;
}

/**
 * A take's look, when one was filed for the take as it stands. Given the world's kits, a likeness
 * answer counts only while each person's main photo is the one it was judged against (review of
 * PR 3499): a photo replaced, or one added for someone who had none, leaves the look standing
 * without it, as a look filed before likeness was asked reads.
 */
export function currentTakeLook(production: Production & Pick<ProductionBundle, "takeLooks">, take: Take, kits?: TakeLookKits): TakeLookRecord | null {
  if (production.takeLooks === undefined) return null;
  const key = takeLookKey(production, take);
  const record = key === null ? null : production.takeLooks[key] ?? null;
  if (record === null || kits === undefined || record.likeness === undefined || record.likenessPhotos === undefined) return record;
  const place = takeLookShot(production, take), now = place === null ? {} : takeLookPhotos(kits, place.shot);
  if (canonicalJson(now) === canonicalJson(record.likenessPhotos)) return record;
  const { likeness: _stale, ...rest } = record;
  return rest;
}

/**
 * What the look of the take a shot opens on says of its faces (issue 3498): the likeness answer of
 * the shot before's chosen take, where the shot opens on that take's last frame. Its faces are in
 * that frame, and go on down a chain of carried clips, so a face that is not the person's has to be
 * found before it is carried. Null where that take has no look as it stands, one filed before
 * likeness was asked, or one judged against a main photo since replaced. Undefined where nothing is
 * carried: the shot does not open on the shot before, has none before it, or that shot has no
 * chosen take yet.
 */
export function carriedLikeness(production: Production & Pick<ProductionBundle, "takeLooks">, scene: SceneRecord, shot: Shot, kits: TakeLookKits): TakeLookAnswer<"likeness"> | null | undefined {
  if (shot.continuity?.openOnPrevious !== true) return undefined;
  let shots: Shot[];
  try { shots = orderedShots(scene); } catch { return undefined; }
  const before = shots[shots.findIndex((candidate) => candidate.id === shot.id) - 1];
  const takeId = before === undefined ? undefined : production.selections[before.id]?.acceptedTakeId ?? undefined;
  const take = takeId === undefined ? undefined : production.takes.find((candidate) => candidate.id === takeId);
  if (take === undefined) return undefined;
  return currentTakeLook(production, take, kits)?.likeness?.answer ?? null;
}

/** How many of a look's items answered what the shot asked. An item it never answered is not among them. */
export function takeLookPassed(record: Pick<TakeLookRecord, TakeLookItemId>): number {
  return TAKE_LOOK_ITEMS.filter((item) => record[item]?.answer === TAKE_LOOK_ANSWERS[item][0]).length;
}
