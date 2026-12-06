import { createHash } from "node:crypto";
import { AGENT_PEOPLE_SHEET_LIMITS, AGENT_SHEET_LIMITS, mainPhotoFor, orderedShots, shotCast, takeCheckSource,
  type PeopleSheetArgs, type ProductionBundle, type Shot, type Take } from "@arke-studio/contracts";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import { composeSheetPage } from "../media/contact-sheet.js";
import { encodePngAsync } from "../references/png-runner.js";
import { kitFilePath, withContainedProductionMedia } from "../world/reference-files.js";
import type { WorldStore } from "../world/store.js";
import { inParallel } from "./media-measure.js";
import { RetrievalError } from "./retrieval.js";

/*
 * A people sheet (issue 3451). A film's chapter was seventeen clips made apart and laid back to
 * back, and it went to its owner with one man's hair black in one shot, greying in the next and
 * grey in a third. Every clip had been looked at, alone, and alone each was fine: a person's drift
 * shows only when the shots they are in are seen side by side, beside the sheet they were made
 * from. A contact sheet of the cut does not do it: its tiles are every shot, whoever is in them,
 * and a face there is a few pixels among thirty. This is one frame from the middle of every shot
 * of a scene that cites one character, at one size, in the story's order, after the character's
 * own sheet picture.
 *
 * Nothing is detected. A shot is on the sheet because its description or its lines name the
 * character; whether the person is in the frame, and is themselves in it, is for the reader to see.
 */

type Told = { shot: number; shotId: string; title: string };
export interface PeopleSheet {
  productionId: string;
  scene: { id: string; number: number; title: string };
  character: { sheetId: string; name: string };
  /** The sheet picture the page opens on, as view_image names it; null when the character has none that could be read. */
  picture: string | null;
  page: number; pages: number;
  /** The page's frames after the picture, in the scene's order. `atSec` is on the take's own clock, as sample_video is asked. */
  tiles: Array<Told & { takeId: string; accepted: boolean; atSec: number }>;
  /** Every shot of the scene that cites the character and is on no page, and why. */
  noTake: Array<Told & { why: string }>;
}

export const PEOPLE_SHEET_LIMITATIONS = [
  "Still frames only, one from the middle of each shot's clip: no motion, sound or sync was reviewed, and a person can change inside a clip.",
  "A shot is here because its description or its lines name the character. Nothing was detected: the person may be out of the frame, turned away or small in it.",
  "Each frame is its shot's accepted take, or its newest clip where none is accepted; the cut may play another take, or none. The first tile, with no number, is the character's sheet picture; each other is labelled with its shot's number.",
];

const madeAt = (take: Take) => Date.parse(take.completedAt ?? take.dispatchedAt);

/**
 * The clip a shot is shown by: its accepted take, else its newest. Only a clip of the one shot
 * whose picture can be found and fenced, as the take checks measure (`takeCheckSource`): a board
 * covering several shots says nothing of where this one is in it until it is cut into its shots.
 */
function shownTake(production: ProductionBundle, shot: Shot): { take: Take; accepted: boolean } | { why: string } {
  const takes = production.takes, of = takes.filter(take => take.coversShots.length === 1 && take.coversShots[0] === shot.id && takeCheckSource(takes, take) !== null);
  const accepted = of.find(take => take.id === production.selections[shot.id]?.acceptedTakeId);
  if (accepted) return { take: accepted, accepted: true };
  // Two made at one moment are a board's segments cut twice: the last filed stands.
  const newest = of.reduce<Take | null>((best, take) => (best === null || madeAt(take) >= madeAt(best) ? take : best), null);
  if (newest) return { take: newest, accepted: false };
  return { why: takes.some(take => take.kind === "clip" && take.coversShots.length > 1 && take.coversShots.includes(shot.id))
    ? "Only in a clip of several shots that is not cut into its shots" : "No clip made" };
}

const plainFile = (file: string) => !/[\\/:]/.test(file) && !file.includes("\0") && ![".", ".."].includes(file);

export async function peopleSheetInWorld(store: WorldStore, tools: AgentMediaTools, signal: AbortSignal, args: PeopleSheetArgs):
  Promise<{ sheet: PeopleSheet; bytes: Uint8Array; sourceHash: string }> {
  const tile = tools.tile;
  if (!tile) throw new RetrievalError("unavailable", "Local contact sheets are unavailable on this host.");
  const bundle = store.getBundle(), production = bundle.productions.find(row => row.meta.id === args.productionId);
  const scene = production?.scenes.find(row => row.id === args.sceneId), character = bundle.sheets.find(row => row.id === args.sheetId);
  if (!production || !scene) throw new RetrievalError("not-found", "people_sheet: that scene is not in that production.");
  if (!character || character.type !== "character") throw new RetrievalError("not-found", "people_sheet: that sheet is not a character of this world.");
  const told = (shot: Shot): Told => ({ shot: shot.number, shotId: shot.id, title: shot.title.slice(0, 160) });
  const cited = orderedShots(scene).filter(shot => shotCast(scene, shot, bundle.sheets).includes(character.id));
  if (cited.length === 0) throw new RetrievalError("bad-argument", `people_sheet: no shot of this scene names ${character.name} in its description or its lines.`);

  const noTake: PeopleSheet["noTake"] = [], shown: Array<{ shot: Shot; take: Take; accepted: boolean }> = [];
  for (const shot of cited) {
    const found = shownTake(production, shot);
    if ("why" in found) noTake.push({ ...told(shot), why: found.why });
    else shown.push({ shot, ...found });
  }
  if (shown.length === 0) throw new RetrievalError("bad-argument", cited.length === 1
    ? `people_sheet: the one shot of this scene that names ${character.name} has no clip of its own to show yet.`
    : `people_sheet: none of the ${cited.length} shots of this scene that name ${character.name} has a clip of its own to show yet.`);
  const { shotsPerPage } = AGENT_PEOPLE_SHEET_LIMITS, pages = Math.ceil(shown.length / shotsPerPage), page = args.page ?? 1;
  if (page > pages) throw new RetrievalError("bad-argument", `people_sheet: this sheet has ${pages} ${pages === 1 ? "page" : "pages"}.`);
  const onPage = shown.slice((page - 1) * shotsPerPage, page * shotsPerPage);

  const size = { width: AGENT_SHEET_LIMITS.tileWidth, height: AGENT_SHEET_LIMITS.tileHeight };
  const picture = (streams: Awaited<ReturnType<AgentMediaTools["probe"]>>["streams"]) => {
    const pictures = streams.filter(stream => stream.kind === "video");
    return pictures.length === 1 ? pictures[0]! : null;
  };
  // One failure is one shot named as unread, not the sheet refused: the rest still show the person.
  const unread = async <T>(work: () => Promise<T>): Promise<T | null> => work().catch(error => { if (signal.aborted) throw error; return null; });

  /*
   * The sheet picture first. A kit's files carry no landed hash to hold them to, so the file is
   * hashed as it is snapshotted and the decoder sees the snapshot alone, as with a take.
   */
  const kit = bundle.referenceKits.find(row => row.sheetId === character.id), photo = kit ? mainPhotoFor(kit) : null;
  // A main photo accepted from a take sits in the kit's own folder (`takes/<take>/<file>`), as a strip's does (review of PR 3499).
  const picturePath = photo ? kitFilePath(character.id, photo.file) : null;
  const first = picturePath === null ? null : await unread(() => withContainedProductionMedia(store.dir, picturePath, "sha256:", signal, async snapshot => {
    const stream = picture((await tools.probe(snapshot.path, signal)).streams);
    if (!stream) throw new Error("The sheet picture is not one picture");
    return { rgba: await tile(snapshot.path, stream, 0, size, signal), hash: snapshot.sourceHash };
  }));

  // A board's segments share its file: each file is snapshotted once, and one at a time, since a pass can be gigabytes of scratch.
  const byFile = new Map<string, { hash: string; entries: Array<(typeof onPage)[number] & { startSec: number; endSec: number | null }> }>();
  const frames = new Map<string, { rgba: Uint8Array; atSec: number; hash: string }>();
  for (const entry of onPage) {
    const source = takeCheckSource(production.takes, entry.take)!;
    if (!plainFile(source.media)) continue;
    const path = `productions/${production.meta.id}/takes/${source.mediaTakeId}/${source.media}`, group = byFile.get(path) ?? { hash: source.hash, entries: [] };
    // An accepted take plays from its trim: the middle is of what the shot uses.
    const trim = entry.accepted ? production.selections[entry.shot.id]?.trimInSec ?? 0 : 0;
    group.entries.push({ ...entry, startSec: source.startSec + trim, endSec: source.endSec });
    byFile.set(path, group);
  }
  for (const [path, group] of byFile) {
    await unread(() => withContainedProductionMedia(store.dir, path, group.hash, signal, async snapshot => {
      const inventory = await tools.probe(snapshot.path, signal), stream = picture(inventory.streams);
      if (!stream) return;
      const read = await inParallel(group.entries, signal, (entry, each) => unread(async () => {
        const end = entry.endSec ?? inventory.durationSec, takeStart = takeCheckSource(production.takes, entry.take)!.startSec;
        if (end === null || end <= takeStart) throw new Error("The clip has no length");
        const from = entry.startSec < end ? entry.startSec : takeStart, middle = Math.round((from + end) / 2 * 1000) / 1000;
        return { rgba: await tile(snapshot.path, stream, middle, size, each), atSec: Math.round((middle - takeStart) * 1000) / 1000, hash: snapshot.sourceHash };
      }));
      for (const [i, frame] of read.entries()) if (frame) frames.set(group.entries[i]!.take.id, frame);
    }));
  }
  const tiles: PeopleSheet["tiles"] = [], drawn: Array<{ rgba: Uint8Array; label: string }> = first ? [{ rgba: first.rgba, label: "" }] : [];
  const sources: unknown[] = [first?.hash ?? null];
  for (const entry of onPage) {
    const frame = frames.get(entry.take.id);
    if (!frame) { noTake.push({ ...told(entry.shot), why: "Its clip could not be read" }); continue; }
    tiles.push({ ...told(entry.shot), takeId: entry.take.id, accepted: entry.accepted, atSec: frame.atSec });
    drawn.push({ rgba: frame.rgba, label: String(entry.shot.number) });
    sources.push([entry.take.id, frame.hash, frame.atSec]);
  }
  if (tiles.length === 0) throw new RetrievalError("unavailable", "people_sheet: none of these shots' clips could be read.");
  noTake.sort((a, b) => cited.findIndex(shot => shot.id === a.shotId) - cited.findIndex(shot => shot.id === b.shotId));
  return {
    sheet: { productionId: production.meta.id, scene: { id: scene.id, number: scene.number, title: scene.title }, character: { sheetId: character.id, name: character.name },
      picture: first ? picturePath : null, page, pages, tiles, noTake },
    bytes: await encodePngAsync(composeSheetPage(drawn), {}, signal),
    // What the page was made of: the picture and each frame's file and time. Another take accepted, or the picture replaced, is another image.
    sourceHash: `sha256:${createHash("sha256").update(JSON.stringify(sources)).digest("hex")}`,
  };
}
