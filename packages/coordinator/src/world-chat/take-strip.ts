import { createHash } from "node:crypto";
import { AGENT_SHEET_LIMITS, AGENT_TAKE_STRIP_LIMITS, canonicalJson, currentTakeChecks, currentTakeLook, parseMentions, scoreLookAsk, sha256Hex, takeCheckSource, takeLookBand, takeLookKey, takeLookOpensOn,
  takeLookPhotos, takeLookShot, takeLookTrim, takeLookWords, TAKE_LOOK_ITEMS, TAKE_STRIP_BANDS, type AgentMediaRegion, type TakeCheck, type TakeLookRecord, type TakeStripArgs } from "@arke-studio/contracts";
import { parseStreamRate, type AgentMediaTools } from "../media/agent-media-tools.js";
import { bandCellWidth, composeSheetPage, nameLabel, tileLabel } from "../media/contact-sheet.js";
import { encodePngAsync } from "../references/png-runner.js";
import { kitFilePath, withContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { inParallel } from "./media-measure.js";
import { RetrievalError } from "./retrieval.js";

/*
 * A take's strip (issue 3452). A man stood motionless for seven seconds of a take while the woman
 * opposite spoke, and the scene's hardest line was played smiling; every take had passed checks of
 * words, cuts, the camera, the light and sync, and nobody had set what the take did beside what its
 * shot asked. This is the take from where its shot plays it to its last frame, at one size on one
 * page, with the words it is held against: the shot's performance note, the words the take was made
 * from, and who the shot names. Arke looks and answers on a card (`production-take-looks`), by the
 * key this gives, which is of the take as it stands.
 *
 * Nothing is detected: the tiles are whole frames, and a face in a wide shot is small. Arke looks
 * closer with sample_video and a region.
 *
 * The page opens on the main photo of each person the shot names (issue 3498). Three takes chained
 * from one another's last frames each carried the first take's face, which was close to the
 * woman's and not hers, and a look with no picture of her beside it had nothing to hold it to.
 *
 * It ends on a band of two regions of the frame about a second apart (issue 3500): a car parked by a
 * creek drove off past its side windows in half the takes that opened on the take before's last
 * frame, while the two inside ate and talked as if parked. Nothing measures the band. A drift of the
 * view against the room was weighed and left out: the boxes are guesses that often hold a head, a
 * handheld camera moves the whole frame, traffic passing a parked car drifts one way too, and a dark
 * interior gives compression noise more than picture. Nothing here has shown it reliable on a dark
 * interior, so the set is looked at, as the rest of the look is.
 */

/** The longest the words the take was made from are given at: a board's prompt holds every shot of it. */
const PROMPT_CHARS = 4000;

/**
 * A strip's image, named by the look key a card files by: among the pictures a run looked at, the
 * one mark that says this take, as it stands, was shown (`takeLookProblem`). Where the page opens
 * on main photos it names them too (issue 3498; review of PR 3499): a strip shown before a photo
 * was replaced is no look at the faces against the photo there now. A strip with none is named as
 * it was.
 */
export const takeStripImageId = (productionId: string, key: string, photos: Readonly<Record<string, string>> = {}) =>
  Object.keys(photos).length === 0 ? `strip:${productionId}:${key}` : `strip:${productionId}:${key}:${sha256Hex(canonicalJson(photos)).slice(0, 16)}`;

export interface TakeStrip {
  productionId: string;
  takeId: string;
  /** The key a look at this take is filed by, of the take as it stands now. */
  key: string;
  shot: { id: string; number: number; title: string; sceneId: string };
  /** Whether the take is its shot's choice, and where in it the shot plays from. */
  accepted: boolean;
  trimInSec: number;
  /**
   * What the take is held against: the shot's words its look key holds, and the take's own prompt.
   * `whereabouts` is where the shot says everyone is as it opens and ends (issue 3496); where it
   * says neither, `opensOn` names the shot whose last frame a carried clip opens on, to hold places against.
   */
  asked: { performance: string | null; description: string; prompt: string | null; camera: string | null; named: string[];
    whereabouts: { opens: string | null; ends: string | null }; opensOn: string | null;
    /**
     * What the scene's Score asks of the take (design turn 291 rule 14, epic 3511): the beat's
     * intent in the person's own words, its performance looked at against it; and the scene's locks,
     * its set, light and places looked at against them. Null and empty for a scene with no Score.
     */
    intent: string | null; locks: string[] };
  /**
   * Each person the shot names, in `named`'s order, and the main photo the page opens on for them,
   * labelled with their name; null where none is on it (no main photo, one that could not be read,
   * or past the page's one row of them).
   */
  photos: Array<{ sheetId: string; name: string; picture: string | null }>;
  /** The page's frames in order, after the photos, each on the take's own clock. */
  frames: Array<{ number: number; atSec: number }>;
  /**
   * The band under the frames (issue 3500), for the set: the same two boxes of each frame numbered in
   * `frames`, about a second apart, `L` and `R` across the band. `of` is `windows` where the shot's
   * place is a vehicle (`takeLookBand`), else `edges`; `place` is its place's name; the boxes are
   * fractions of the frame.
   */
  band: { of: "windows" | "edges"; place: string | null; left: AgentMediaRegion; right: AgentMediaRegion; frames: number[] };
  /** The take's measured checks, stillness among them, while they are of its media. */
  checks: TakeCheck[] | null;
  /** The look it has now, if one was filed for it as it stands. */
  look: Pick<TakeLookRecord, typeof TAKE_LOOK_ITEMS[number]> | null;
}

export const TAKE_STRIP_LIMITATIONS = [
  "Still frames only, from where the shot plays the take to its last frame, every half second or closer, thirty tiles at most with the photos and the band's row, the first and last always among them: what happens between two tiles, sound and sync were not seen.",
  "Nothing was detected: the tiles are whole frames, and a face in a wide frame is small. Look closer with sample_video and a region.",
  "The performance note, description, camera words and whereabouts are the shot's now, and a look filed by this key stops counting if any of them changes; who the shot names is its description's @mentions. The prompt is the words the take was made from, which for a board's segment holds the board's other shots too.",
  "Places are held against the whereabouts, else against the frame opensOn names (take_strip that shot's take to see it), else cannot-tell.",
  "The tiles named in capitals open the page: the main photo of each person in photos. Likeness is each face in the frames against its person's photo; a person with no photo is cannot-tell for them. A look with no places, likeness or set answer was filed before it was asked.",
  "The band under the frames crops the same two fixed boxes (band.left, band.right) from the frames band.frames numbers, about a second apart: a vehicle's side windows where band.of is windows, else the frame's outer edges. No window is found in the picture: glass elsewhere in the frame is not in a box, and a head can be. Set is whether the world outside a window or behind the action stays put: a parked car's kerb and houses sliding past its windows moves; traffic passing it is not the set moving.",
];

const plainFile = (file: string) => !/[\\/:]/.test(file) && !file.includes("\0") && ![".", ".."].includes(file);

export async function takeStripInWorld(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal, args: TakeStripArgs):
  Promise<{ strip: TakeStrip; imageId: string; bytes: Uint8Array; sourceHash: string }> {
  const tile = tools.tile;
  if (!tile) throw new RetrievalError("unavailable", "Local contact sheets are unavailable on this host.");
  const bundle = store.getBundle(), production = bundle.productions.find(row => row.meta.id === args.productionId);
  const take = production?.takes.find(row => row.id === args.takeId);
  if (!production || !take) throw new RetrievalError("not-found", "take_strip: that take is not in that production.");
  const source = takeCheckSource(production.takes, take), place = takeLookShot(production, take), key = takeLookKey(production, take);
  if (source === null) throw new RetrievalError("bad-argument", "take_strip: that take is not a clip of one shot whose picture can be read: a still, a voice or a clip of several shots has no strip. A board is cut into its shots' own takes first.");
  if (place === null || key === null) throw new RetrievalError("bad-argument", "take_strip: the shot that take was made for is not in the production's scenes.");
  if (!plainFile(source.media)) throw new RetrievalError("unavailable", "take_strip: that take's media is unavailable.");
  const trimInSec = takeLookTrim(production, take);
  const path = `productions/${production.meta.id}/takes/${source.mediaTakeId}/${source.media}`;
  const size = { width: AGENT_SHEET_LIMITS.tileWidth, height: AGENT_SHEET_LIMITS.tileHeight };
  /*
   * Only the words the key holds (`takeLookWords`), so a look stops counting when any of them
   * changes. Who the shot names is its description's @mentions of a character, which the
   * before-the-shot list asks of everyone seen; the scene's lines are not among them.
   */
  const words = takeLookWords(place.shot), mentioned = new Set(parseMentions(words.description));
  const people = bundle.sheets.filter(sheet => sheet.type === "character" && mentioned.has(sheet.id));
  /*
   * Each person's main photo first (issue 3498), one row at most, each in the tile a frame would
   * have had: the photos a likeness answer is filed against (`takeLookPhotos`). A kit's files carry
   * no landed hash to hold them to, so the file is hashed as it is snapshotted, as people_sheet's
   * picture is; one that cannot be read leaves that person without a photo on the page rather than
   * refusing the strip.
   */
  const photos: Array<{ sheetId: string; rgba: Uint8Array; hash: string; picture: string; name: string }> = [], comparedWith = takeLookPhotos(bundle, place.shot);
  for (const [sheetId, file] of Object.entries(comparedWith)) {
    const picture = kitFilePath(sheetId, file), person = people.find(sheet => sheet.id === sheetId);
    if (picture === null || person === undefined) continue;
    const read = await withContainedProductionMedia(store.dir, picture, "sha256:", signal, async snapshot => {
      const pictures = (await tools.probe(snapshot.path, signal)).streams.filter(stream => stream.kind === "video");
      if (pictures.length !== 1) throw new Error("The main photo is not one picture");
      return { rgba: await tile(snapshot.path, pictures[0]!, 0, size, signal), hash: snapshot.sourceHash };
    }).catch((error: unknown) => { if (signal.aborted) throw error; return null; });
    if (read) photos.push({ sheetId: person.id, ...read, picture, name: person.name });
  }
  // The regions the band shows (issue 3500): a vehicle's side windows, else the frame's edges.
  const band = takeLookBand(place.scene, place.shot, bundle.sheets), boxes = TAKE_STRIP_BANDS[band.of];
  const read = await withContainedProductionMedia(store.dir, path, source.hash, signal, async snapshot => {
    const inventory = await tools.probe(snapshot.path, signal), pictures = inventory.streams.filter(stream => stream.kind === "video");
    if (pictures.length !== 1) throw new RetrievalError("unavailable", "take_strip: that take's clip is not one picture.");
    const stream = pictures[0]!, end = source.endSec ?? inventory.durationSec;
    // From where the shot plays it: a trim past the take's end leaves its last frame.
    const frame = 1 / (parseStreamRate(stream.frameRate) ?? 24), first = source.startSec + trimInSec;
    if (end === null || end - source.startSec <= frame) throw new RetrievalError("unavailable", "take_strip: that take's clip has no length to show.");
    const last = Math.max(source.startSec, end - frame), from = Math.min(first, last);
    // The photos and the band's row take frames' tiles, so the page is no bigger for them.
    const { frames: tiles, stepSec, band: bandTiles, bandCrops, bandStepSec } = AGENT_TAKE_STRIP_LIMITS, most = tiles - photos.length - bandTiles;
    const count = Math.max(2, Math.min(most, Math.floor((last - from) / stepSec) + 1));
    // Asked for a hair before a frame's time, the decoder's next frame is that frame, whatever rounding did to the time.
    const wanted = Array.from({ length: count }, (_, i) => from + (last - from) * i / (count - 1));
    const times = wanted.map(atSec => Math.max(source.startSec, atSec - .001));
    const rgba = await inParallel(times, signal, (atSec, each) => tile(snapshot.path, stream, atSec, size, each));
    /*
     * The band: about one crop a second, each at one of the frames' own times, so a crop is that
     * frame's box, the first and last frames among them. Cut from the clip at its own resolution,
     * not from the tile: a window is a quarter of a frame already small.
     */
    const crops = Math.min(bandCrops, count, Math.max(2, Math.round((last - from) / bandStepSec) + 1));
    const at = [...new Set(Array.from({ length: crops }, (_, i) => Math.round(i * (count - 1) / (crops - 1))))];
    const cell = { width: bandCellWidth(at.length), height: size.height };
    const sides = await inParallel((["left", "right"] as const).flatMap(side => at.map(i => ({ side, i }))), signal,
      (crop, each) => tile(snapshot.path, stream, times[crop.i]!, cell, each, boxes[crop.side]));
    return { rgba, times, wanted, at, cell, sides, hash: snapshot.sourceHash };
  }).catch((error: unknown) => {
    if (signal.aborted || error instanceof RetrievalError) throw error;
    throw new RetrievalError("unavailable", "take_strip: that take's clip could not be read.");
  });
  const round = (value: number) => Math.round(value * 1000) / 1000;
  // Labelled with the time asked for: a take's first frame, asked for at its start, read 0.001.
  const frames = read.wanted.map((atSec, i) => ({ number: i + 1, atSec: round(Math.max(0, atSec - source.startSec)) }));
  const selection = production.selections[place.shot.id], checks = currentTakeChecks(production, take), look = currentTakeLook(production, take, bundle);
  const named = people.map(sheet => sheet.name);
  const pass = take.segment === undefined ? undefined : production.takes.find(row => row.id === take.segment!.passTakeId);
  const prompt = take.prompt ?? pass?.prompt;
  const camera = [words.camera, words.movement].filter(Boolean).join(" · ");
  // A clip that opens on the shot before's last frame carries everyone in that frame's places, which
  // is what places are held against where the shot's own whereabouts say nothing.
  // The key holds the same shot and its chosen take (`takeLookOpensOn`), so a reorder or a retake stales the look.
  const before = takeLookOpensOn(production, place.scene, place.shot);
  const opensOn = before === null ? null : `shot ${before.shot.number}'s last frame${before.takeId === null ? "" : `, take ${before.takeId}`}`;
  // The Score's intent for the beat the shot is in, and the scene's locks, for the look to hold the take to.
  const scored = scoreLookAsk(place.scene, place.shot.id);
  const strip: TakeStrip = {
    productionId: production.meta.id, takeId: take.id, key,
    shot: { id: place.shot.id, number: place.shot.number, title: place.shot.title.slice(0, 160), sceneId: place.scene.id },
    accepted: selection?.acceptedTakeId === take.id, trimInSec,
    asked: { performance: words.performance || null, description: words.description.slice(0, PROMPT_CHARS), prompt: prompt ? prompt.slice(0, PROMPT_CHARS) : null, camera: camera || null, named,
      whereabouts: { opens: words.opens?.slice(0, PROMPT_CHARS) ?? null, ends: words.ends?.slice(0, PROMPT_CHARS) ?? null }, opensOn,
      intent: scored?.intent?.slice(0, PROMPT_CHARS) ?? null, locks: (scored?.locks ?? []).map((lock) => lock.slice(0, 200)) },
    photos: people.map(person => ({ sheetId: person.id, name: person.name, picture: photos.find(photo => photo.sheetId === person.id)?.picture ?? null })),
    frames,
    band: { of: band.of, place: band.place?.slice(0, 160) ?? null, left: boxes.left, right: boxes.right, frames: read.at.map(i => i + 1) },
    checks: checks?.items ?? null,
    look: look === null ? null : Object.fromEntries(TAKE_LOOK_ITEMS.flatMap(item => (look[item] === undefined ? [] : [[item, look[item]]]))) as TakeStrip["look"],
  };
  const page = [...photos.map(photo => ({ rgba: photo.rgba, label: nameLabel(photo.name) })),
    ...read.rgba.map((rgba, i) => ({ rgba, label: tileLabel(i + 1, frames[i]!.atSec) }))];
  // Each side's crops in time order, numbered with the frame each was cut from.
  const sides = (["L", "R"] as const).map((letter, s) => ({ letter, crops: read.at.map((i, k) => ({ rgba: read.sides[s * read.at.length + k]!, label: String(i + 1) })) }));
  return {
    strip,
    // The page's name: its key, and the photos its faces are held against (`takeStripImageId`).
    imageId: takeStripImageId(production.meta.id, key, comparedWith),
    bytes: await encodePngAsync(composeSheetPage(page, { cellWidth: read.cell.width, sides }), {}, signal),
    // What the page was made of: the take's media, its key and each frame's time, each photo's file and the band's boxes. A trim, another take, a new photo or other boxes is another image.
    sourceHash: `sha256:${createHash("sha256").update(JSON.stringify([key, read.hash, read.times, photos.map(photo => [photo.sheetId, photo.hash]), band.of, read.at])).digest("hex")}`,
  };
}
