import { exportSignal, withExportOwnership } from "./package-writer.js";
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { FILM_FORMAT, FILM_LIMITS, FILM_MEDIA_TYPE, FILM_VERSION, SlugSchema as StudioSlugSchema, WORLD_PACKAGE_FORMAT, packageSlug, type FilmDocument, type WorldAsset } from "@arke-studio/contracts";
import { clipFit, readMp4Info, STORY_CLIP_SHORT_SIDE } from "../media/mp4-info.js";
import { fitReadingImage, pngHasAlpha, webpHasAlpha } from "../references/reading-image.js";
import { toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { readBackOf, type ArkePlayerExportOptions, type ArkePlayerExportResult, type ArkePlayerListed } from "./arke-player-export.js";
import { containedWorldFile } from "./interactive.js";
import { packagedAsset } from "./story-export.js";
import { checkWorldPackageZip, writeWorldPackageZip } from "./world-package.js";

/**
 * A film for Arke Player, or one episode of a series (SPEC-058 R-104 – R-108; Player P30): a
 * production package of its own, world package schema 8 and alone, holding the finished film as one
 * MP4 and a film document — its chapters and their stills, where its titles run, its captions, the
 * series it is an episode of, how far into one of the world's books it goes, and who is in it.
 *
 * A finished film is a file the Cut's own Export made, so it is named rather than made again, and
 * what the Cut does not say — where a chapter starts, where the titles end — the author says beside
 * it. The script (`scripts/export-arke-player.mts --film`) is the one way in until a turn draws the
 * Export sheet's for a film.
 */

/** What a package may call something. The Studio's own ids run longer, so one naming its production is read as the Studio reads it. */
const SlugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const TextSchema = z.string().max(200).refine((value) => value.trim() !== "");
/** A file of the world, from its root: forward slashes, never out of it. */
const WorldFileSchema = z.string().min(1).refine((path) => !/^[\\/]|^[a-z]:|\\/i.test(path) && path.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "a file of the world, from its root");
const MsSchema = z.number().int().min(0).max(FILM_LIMITS.durationMs);

export const FilmPlayerSpecSchema = z.object({
  /** The Studio's production the film was cut in. */
  production: StudioSlugSchema,
  /** What the Player knows this film by: one id an episode, never used again for another. */
  id: SlugSchema,
  title: TextSchema,
  author: TextSchema.optional(),
  /** The finished film, as the Cut exported it. */
  video: WorldFileSchema,
  /** Its Wide picture, its row's still; and its Tall cover. */
  picture: WorldFileSchema,
  tall: WorldFileSchema.optional(),
  chapters: z.array(z.object({
    title: TextSchema,
    startMs: MsSchema,
    /** A picture for it, or a moment of the film to take one from; with neither it has none. */
    still: WorldFileSchema.optional(),
    stillMs: MsSchema.optional(),
  }).strict()).max(FILM_LIMITS.chapters).default([]),
  titles: z.object({ startMs: MsSchema, endMs: MsSchema }).strict().optional(),
  /** WebVTT. */
  captions: z.object({ file: WorldFileSchema, language: z.string().min(2).max(35) }).strict().optional(),
  series: z.object({ id: SlugSchema, title: TextSchema, number: z.number().int().min(1).max(FILM_LIMITS.episode) }).strict().optional(),
  reaches: z.object({ production: SlugSchema, chapter: z.number().int().min(1).max(9999) }).strict().optional(),
  people: z.array(SlugSchema).max(FILM_LIMITS.people).optional(),
}).strict();
export type FilmPlayerSpec = z.infer<typeof FilmPlayerSpecSchema>;

const pad = (value: number) => String(value).padStart(3, "0");
const keepsAlpha = (bytes: Uint8Array) => pngHasAlpha(bytes) || webpHasAlpha(bytes);
/** A chapter's still is a small tile, so it need not be the film's size. */
const STILL_EDGE = 640;

export const exportFilmPlayer = withExportOwnership(async (store: WorldStore, spec: FilmPlayerSpec, options: Omit<ArkePlayerExportOptions, "include">): Promise<ArkePlayerExportResult> => {
  const ffmpeg = options.ffmpeg;
  if (ffmpeg === undefined) return { ok: false, blockers: ["Needs ffmpeg"] };
  const signal = exportSignal(store, options.signal);
  const cancelled = (): ArkePlayerExportResult => ({ ok: false, blockers: ["the export was cancelled"] });
  const step = options.onStep ?? (() => {});
  const bundle = store.getBundle();
  const production = bundle.productions.find((entry) => entry.meta.id === spec.production);
  if (production === undefined) return { ok: false, blockers: [`${spec.production} is not a production of this world`] };
  // Everything that is not there is said at once, before an hour of film is copied.
  // Each is resolved to the world's own file, links followed, and read and copied from there: a name
  // inside the world can be a link out of it, and the package would carry what it points to.
  const exists = (path: string) => stat(toExtendedLength(path)).then((found) => found.isFile(), () => false);
  const named = [spec.video, spec.picture, spec.tall, spec.captions?.file, ...spec.chapters.map((chapter) => chapter.still)].filter((path) => path !== undefined);
  const found = new Map<string, string>();
  for (const path of new Set(named)) {
    const file = await containedWorldFile(store.dir, path);
    if (file !== null) found.set(path, file);
  }
  const real = (path: string) => found.get(path)!;
  const missing = [...new Set(named)].filter((path) => !found.has(path)).map((path) => `${path} is not in this world`);
  const blockers = [
    ...missing,
    ...(spec.captions !== undefined && !spec.captions.file.toLowerCase().endsWith(".vtt") ? ["captions go as WebVTT, a .vtt file"] : []),
    ...(spec.reaches !== undefined && !bundle.productions.some((entry) => packageSlug(entry.meta.id) === spec.reaches!.production) ? [`${spec.reaches.production} is not a book of this world`] : []),
    ...(spec.people ?? []).filter((id) => !bundle.sheets.some((sheet) => sheet.id === id)).map((id) => `${id} is not someone in this world`),
  ];
  if (blockers.length > 0) return { ok: false, blockers };

  const staging = join(store.dir, ".staging", "arke-player-export", options.exportId);
  const at = (path: string) => join(staging, "files", ...path.split("/"));
  try {
    await mkdir(toExtendedLength(at("stills")), { recursive: true });
    const assets: Record<string, WorldAsset> = {};
    const sources = new Map<string, string>();
    const add = async (assetId: string, path: string, mediaType: string) => {
      assets[assetId] = await packagedAsset(at(path), path, mediaType, signal);
      sources.set(path, at(path));
    };
    const picture = async (file: string, assetId: string, path: string, edge?: number) => {
      const alpha = keepsAlpha(await readFile(toExtendedLength(real(file))));
      const out = `${path}.${alpha ? "png" : "jpg"}`;
      await fitReadingImage(real(file), at(out), alpha, ffmpeg, signal, edge);
      await add(assetId, out, alpha ? "image/png" : "image/jpeg");
    };

    step("Fitting the film", 5);
    const info = await readMp4Info(real(spec.video));
    const fit = clipFit(info);
    const scale = `scale='if(gt(iw,ih),-2,trunc(min(${STORY_CLIP_SHORT_SIDE},iw)/2)*2)':'if(gt(iw,ih),trunc(min(${STORY_CLIP_SHORT_SIDE},ih)/2)*2,-2)'`;
    try {
      if (fit === "as-made") await copyFile(toExtendedLength(real(spec.video)), toExtendedLength(at("film.mp4")));
      else if (fit === "remux") await ffmpeg.run(["-y", "-i", real(spec.video), "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", ...(info!.audio.every((track) => track.aac) ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "192k"]), "-movflags", "+faststart", at("film.mp4")], () => {}, signal);
      else await ffmpeg.run(["-y", "-i", real(spec.video), "-map", "0:v:0", "-map", "0:a:0?", "-vf", scale, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", at("film.mp4")], () => {}, signal);
    } catch {
      if (signal.aborted) return cancelled();
      return { ok: false, blockers: ["the film could not be made for a phone"] };
    }
    const durationMs = fit === "as-made" ? info?.durationMs : (await readMp4Info(at("film.mp4")))?.durationMs;
    if (durationMs === null || durationMs === undefined) return { ok: false, blockers: ["the film's length could not be read"] };
    await add("video", "film.mp4", "video/mp4");
    if (signal.aborted) return cancelled();

    step("Fitting pictures", 60);
    const chapters: FilmDocument["chapters"] = [];
    try {
      await picture(spec.picture, "picture", "picture");
      if (spec.tall !== undefined) await picture(spec.tall, "tall", "tall");
      for (const [index, chapter] of spec.chapters.entries()) {
        if (signal.aborted) return cancelled();
        const assetId = `still-${pad(index + 1)}`;
        if (chapter.still !== undefined) await picture(chapter.still, assetId, `stills/${pad(index + 1)}`, STILL_EDGE);
        else if (chapter.stillMs !== undefined) {
          const out = `stills/${pad(index + 1)}.jpg`;
          await ffmpeg.run(["-y", "-ss", (chapter.stillMs / 1000).toFixed(3), "-i", real(spec.video), "-frames:v", "1", "-update", "1", "-vf", `scale=${STILL_EDGE}:-2`, "-q:v", "4", at(out)], () => {}, signal);
          await add(assetId, out, "image/jpeg");
        }
        chapters.push({ title: chapter.title, startMs: chapter.startMs, ...(chapter.still !== undefined || chapter.stillMs !== undefined ? { still: assetId } : {}) });
      }
    } catch {
      if (signal.aborted) return cancelled();
      return { ok: false, blockers: ["a picture could not be fitted for a phone"] };
    }
    if (spec.captions !== undefined) {
      await copyFile(toExtendedLength(real(spec.captions.file)), toExtendedLength(at("captions.vtt")));
      await add("captions", "captions.vtt", "text/vtt");
    }
    const document: FilmDocument = {
      format: FILM_FORMAT,
      version: FILM_VERSION,
      video: "video",
      durationMs,
      chapters,
      ...(spec.titles !== undefined ? { titles: spec.titles } : {}),
      ...(spec.captions !== undefined ? { captions: { file: "captions", language: spec.captions.language } } : {}),
      ...(spec.series !== undefined ? { series: spec.series } : {}),
      ...(spec.reaches !== undefined ? { reaches: spec.reaches } : {}),
      ...(spec.people !== undefined && spec.people.length > 0 ? { people: spec.people } : {}),
    };
    await writeFile(toExtendedLength(at("film.json")), `${JSON.stringify(document, null, 2)}\n`, "utf8");
    await add("film", "film.json", FILM_MEDIA_TYPE);

    const stamp = options.clock();
    const day = stamp.slice(0, 10);
    await mkdir(toExtendedLength(join(store.dir, "exports")), { recursive: true });
    const taken = new Set(await readdir(toExtendedLength(join(store.dir, "exports"))).catch(() => [] as string[]));
    let edition = day;
    for (let counter = 2; taken.has(`${spec.id}-film-${edition}.zip`) || taken.has(`${spec.id}-film-${edition}.zip.json`); counter++) edition = `${day}-${counter}`;
    const name = `${spec.id}-film-${edition}.zip`;
    const author = spec.author ?? options.publish?.author?.trim();
    const manifest = {
      format: WORLD_PACKAGE_FORMAT,
      // A film's package is schema 8, and the only thing schema 8 is (R-104).
      schemaVersion: 8,
      alone: true,
      id: packageSlug(bundle.meta.slug),
      edition,
      name: bundle.meta.name.slice(0, 200),
      ...(bundle.meta.logline !== undefined && bundle.meta.logline.trim() !== "" ? { logline: bundle.meta.logline.slice(0, 400) } : {}),
      productions: [{ id: spec.id, title: spec.title, ...(author !== undefined && author !== "" ? { author: author.slice(0, 200) } : {}), picture: "picture", ...(spec.tall !== undefined ? { tall: "tall" } : {}), film: "film" }],
      assets,
      provenance: { studio: options.studioVersion, exportId: options.exportId, exportedAt: stamp, production: spec.production },
    };

    step("Checking the package", 80);
    const zip = join(staging, name);
    await writeWorldPackageZip(`${JSON.stringify(manifest, null, 2)}\n`, sources, zip, signal);
    // Read back as the Player reads it, so chapters out of order or titles past the end refuse here.
    const checked = await checkWorldPackageZip(zip, signal);
    if (!checked.ok) return { ok: false, blockers: checked.problems };
    if (signal.aborted) return cancelled();

    return await store.gateOp(async () => {
      const destination = join(store.dir, "exports", name);
      if ((await exists(destination)) || (await exists(`${destination}.json`))) return { ok: false as const, blockers: [`exports/${name} already exists · make it again`] };
      const minutes = Math.max(1, Math.round(durationMs / 60_000));
      const listed: ArkePlayerListed = {
        kind: "arke-player", exportId: options.exportId, exportedAt: stamp, productionId: spec.production,
        title: `${bundle.meta.name} · ${spec.title}`.slice(0, 400), bytes: checked.bytes, sha256: checked.sha256, holds: `Film · ${minutes} min`,
        chapters: chapters.length, pictures: chapters.filter((chapter) => chapter.still !== undefined).length, book: false, guide: false,
        // Never a release of the production it was cut in: that may be the book itself, whose next part
        // follows the book's last edition, not its film.
        film: true, durationMs,
      };
      await writeFile(toExtendedLength(`${destination}.json`), `${JSON.stringify(listed, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      try {
        await rename(toExtendedLength(zip), toExtendedLength(destination));
      } catch (error) {
        await rm(toExtendedLength(`${destination}.json`), { force: true }).catch(() => {});
        throw error;
      }
      step("Done", 100);
      return { ok: true as const, file: `exports/${name}`, bytes: checked.bytes, sha256: checked.sha256, edition, chapters: chapters.length, pictures: listed.pictures, book: false, guide: false, ...readBackOf(checked.manifest) };
    });
  } finally {
    await rm(toExtendedLength(staging), { recursive: true, force: true }).catch(() => {});
  }
});
