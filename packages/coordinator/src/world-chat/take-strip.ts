import { createHash } from "node:crypto";
import { AGENT_SHEET_LIMITS, AGENT_TAKE_STRIP_LIMITS, currentTakeChecks, currentTakeLook, orderedShots, parseMentions, takeCheckSource, takeLookKey, takeLookShot, takeLookTrim,
  takeLookWords, TAKE_LOOK_ITEMS, type TakeCheck, type TakeLookRecord, type TakeStripArgs } from "@arke-studio/contracts";
import { parseStreamRate, type AgentMediaTools } from "../media/agent-media-tools.js";
import { composeSheetPage, tileLabel } from "../media/contact-sheet.js";
import { encodePngAsync } from "../references/png-runner.js";
import { withContainedProductionMedia } from "../world/reference-files.js";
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
 * Nothing is detected or cropped: the tiles are whole frames, and a face in a wide shot is small.
 * Arke looks closer with sample_video and a region.
 */

/** The longest the words the take was made from are given at: a board's prompt holds every shot of it. */
const PROMPT_CHARS = 4000;

/**
 * A strip's image, named by the look key a card files by: among the pictures a run looked at, the
 * one mark that says this take, as it stands, was shown (`takeLookProblem`).
 */
export const takeStripImageId = (productionId: string, key: string) => `strip:${productionId}:${key}`;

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
    whereabouts: { opens: string | null; ends: string | null }; opensOn: string | null };
  /** The page's frames in order, each on the take's own clock. */
  frames: Array<{ number: number; atSec: number }>;
  /** The take's measured checks, stillness among them, while they are of its media. */
  checks: TakeCheck[] | null;
  /** The look it has now, if one was filed for it as it stands. */
  look: Pick<TakeLookRecord, typeof TAKE_LOOK_ITEMS[number]> | null;
}

export const TAKE_STRIP_LIMITATIONS = [
  "Still frames only, from where the shot plays the take to its last frame, every half second or closer, thirty at most, the first and last always among them: what happens between two tiles, sound and sync were not seen.",
  "Nothing was detected or cropped: these are whole frames, and a face in a wide frame is small. Look closer with sample_video and a region.",
  "The performance note, description, camera words and whereabouts are the shot's now, and a look filed by this key stops counting if any of them changes; who the shot names is its description's @mentions. The prompt is the words the take was made from, which for a board's segment holds the board's other shots too.",
  "Places are held against the whereabouts, else against the frame opensOn names (take_strip that shot's take to see it), else cannot-tell. A look with no places answer was filed before places were asked.",
];

export async function takeStripInWorld(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal, args: TakeStripArgs):
  Promise<{ strip: TakeStrip; bytes: Uint8Array; sourceHash: string }> {
  const tile = tools.tile;
  if (!tile) throw new RetrievalError("unavailable", "Local contact sheets are unavailable on this host.");
  const bundle = store.getBundle(), production = bundle.productions.find(row => row.meta.id === args.productionId);
  const take = production?.takes.find(row => row.id === args.takeId);
  if (!production || !take) throw new RetrievalError("not-found", "take_strip: that take is not in that production.");
  const source = takeCheckSource(production.takes, take), place = takeLookShot(production, take), key = takeLookKey(production, take);
  if (source === null) throw new RetrievalError("bad-argument", "take_strip: that take is not a clip of one shot whose picture can be read: a still, a voice or a clip of several shots has no strip. A board is cut into its shots' own takes first.");
  if (place === null || key === null) throw new RetrievalError("bad-argument", "take_strip: the shot that take was made for is not in the production's scenes.");
  if (/[\\/:]/.test(source.media) || source.media.includes("\0") || [".", ".."].includes(source.media)) throw new RetrievalError("unavailable", "take_strip: that take's media is unavailable.");
  const trimInSec = takeLookTrim(production, take);
  const path = `productions/${production.meta.id}/takes/${source.mediaTakeId}/${source.media}`;
  const size = { width: AGENT_SHEET_LIMITS.tileWidth, height: AGENT_SHEET_LIMITS.tileHeight };
  const read = await withContainedProductionMedia(store.dir, path, source.hash, signal, async snapshot => {
    const inventory = await tools.probe(snapshot.path, signal), pictures = inventory.streams.filter(stream => stream.kind === "video");
    if (pictures.length !== 1) throw new RetrievalError("unavailable", "take_strip: that take's clip is not one picture.");
    const stream = pictures[0]!, end = source.endSec ?? inventory.durationSec;
    // From where the shot plays it: a trim past the take's end leaves its last frame.
    const frame = 1 / (parseStreamRate(stream.frameRate) ?? 24), first = source.startSec + trimInSec;
    if (end === null || end - source.startSec <= frame) throw new RetrievalError("unavailable", "take_strip: that take's clip has no length to show.");
    const last = Math.max(source.startSec, end - frame), from = Math.min(first, last);
    const { frames: most, stepSec } = AGENT_TAKE_STRIP_LIMITS, count = Math.max(2, Math.min(most, Math.floor((last - from) / stepSec) + 1));
    // Asked for a hair before a frame's time, the decoder's next frame is that frame, whatever rounding did to the time.
    const times = Array.from({ length: count }, (_, i) => Math.max(source.startSec, from + (last - from) * i / (count - 1) - .001));
    const rgba = await inParallel(times, signal, (atSec, each) => tile(snapshot.path, stream, atSec, size, each));
    return { rgba, times, hash: snapshot.sourceHash };
  }).catch((error: unknown) => {
    if (signal.aborted || error instanceof RetrievalError) throw error;
    throw new RetrievalError("unavailable", "take_strip: that take's clip could not be read.");
  });
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const frames = read.times.map((atSec, i) => ({ number: i + 1, atSec: round(Math.max(0, atSec + .001 - source.startSec)) }));
  const selection = production.selections[place.shot.id], checks = currentTakeChecks(production, take), look = currentTakeLook(production, take);
  /*
   * Only the words the key holds (`takeLookWords`), so a look stops counting when any of them
   * changes. Who the shot names is its description's @mentions of a character, which the
   * before-the-shot list asks of everyone seen; the scene's lines are not among them.
   */
  const words = takeLookWords(place.shot), mentioned = new Set(parseMentions(words.description));
  const named = bundle.sheets.filter(sheet => sheet.type === "character" && mentioned.has(sheet.id)).map(sheet => sheet.name);
  const pass = take.segment === undefined ? undefined : production.takes.find(row => row.id === take.segment!.passTakeId);
  const prompt = take.prompt ?? pass?.prompt;
  const camera = [words.camera, words.movement].filter(Boolean).join(" · ");
  // A clip that opens on the shot before's last frame carries everyone in that frame's places, which
  // is what places are held against where the shot's own whereabouts say nothing.
  let opensOn: string | null = null;
  if (words.opens === undefined && words.ends === undefined && place.shot.continuity?.openOnPrevious === true) {
    let shots: ReturnType<typeof orderedShots> = [];
    try { shots = orderedShots(place.scene); } catch { /* A scene whose order cannot be read has no shot before to name. */ }
    const before = shots[shots.findIndex(row => row.id === place.shot.id) - 1];
    if (before !== undefined) opensOn = `shot ${before.number}'s last frame`;
  }
  const strip: TakeStrip = {
    productionId: production.meta.id, takeId: take.id, key,
    shot: { id: place.shot.id, number: place.shot.number, title: place.shot.title.slice(0, 160), sceneId: place.scene.id },
    accepted: selection?.acceptedTakeId === take.id, trimInSec,
    asked: { performance: words.performance || null, description: words.description.slice(0, PROMPT_CHARS), prompt: prompt ? prompt.slice(0, PROMPT_CHARS) : null, camera: camera || null, named,
      whereabouts: { opens: words.opens?.slice(0, PROMPT_CHARS) ?? null, ends: words.ends?.slice(0, PROMPT_CHARS) ?? null }, opensOn },
    frames,
    checks: checks?.items ?? null,
    look: look === null ? null : Object.fromEntries(TAKE_LOOK_ITEMS.flatMap(item => (look[item] === undefined ? [] : [[item, look[item]]]))) as TakeStrip["look"],
  };
  return {
    strip,
    bytes: await encodePngAsync(composeSheetPage(read.rgba.map((rgba, i) => ({ rgba, label: tileLabel(i + 1, frames[i]!.atSec) }))), {}, signal),
    // What the page was made of: the take's media, its key and each frame's time. A trim or another take is another image.
    sourceHash: `sha256:${createHash("sha256").update(JSON.stringify([key, read.hash, read.times])).digest("hex")}`,
  };
}
