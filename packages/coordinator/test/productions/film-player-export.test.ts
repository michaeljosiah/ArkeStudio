import assert from "node:assert/strict";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { arkePlayerReleaseState, readFilm, type FilmRead } from "@arke-studio/contracts";
import { openPromise } from "yauzl";
import { listArkePlayerPackages } from "../../src/productions/arke-player-export.js";
import { exportFilmPlayer, FilmPlayerSpecSchema, type FilmPlayerSpec } from "../../src/productions/film-player-export.js";
import { checkWorldPackageZip } from "../../src/productions/world-package.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import { WorldStore } from "../../src/world/store.js";
import { tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";
import { mp4 } from "./story-fixture.js";

/**
 * A film for Arke Player (SPEC-058 R-104 – R-108; Player P30): one finished MP4 the Cut exported,
 * with what the author says of it, as a package of its own the Player's own reader accepts.
 */
const CLOCK = () => "2026-12-09T22:00:00.000Z";
const EXPORT_ID = "ap_01J0000000000000000000000A";
const LENGTH = 1_666_000;
const FILM = () => mp4({ durationMs: LENGTH, video: { codec: "avc1", width: 1920, height: 1080 }, audio: { objectType: 0x40 } });

/** An encoder that makes every output and remembers what it was asked. */
function encoder(calls: string[][]): FfmpegRunner {
  return {
    slateFont: "",
    run: async (args) => {
      calls.push(args);
      const out = args.at(-1)!;
      await writeFile(out, out.endsWith(".mp4") ? FILM() : `made by ${out.split(/[\\/]/).pop()}`);
    },
  } as FfmpegRunner;
}

const SPEC: FilmPlayerSpec = FilmPlayerSpecSchema.parse({
  production: "the-ledger-of-nights",
  id: "saltlight-1",
  title: "Saltlight: Episode 1",
  video: "exports/saltlight/film.mp4",
  picture: "exports/saltlight/wide.jpg",
  tall: "exports/saltlight/tall.jpg",
  chapters: [
    { title: "The harbour", startMs: 0, stillMs: 60_000 },
    { title: "Low water", startMs: 177_000, still: "exports/saltlight/low-water.jpg" },
    { title: "The light", startMs: 668_000 },
  ],
  titles: { startMs: 128_000, endMs: 177_000 },
  captions: { file: "exports/saltlight/captions.vtt", language: "en" },
  series: { id: "saltlight", title: "Saltlight", number: 1 },
  reaches: { production: "the-ledger-of-nights", chapter: 3 },
});

async function withWorld(run: (h: { store: WorldStore; dir: string; calls: string[][]; make: (spec?: Partial<FilmPlayerSpec>) => ReturnType<typeof exportFilmPlayer> }) => Promise<void>): Promise<void> {
  const dir = await makeTempWorld();
  const files = join(dir, "exports", "saltlight");
  await mkdir(files, { recursive: true });
  await writeFile(join(files, "film.mp4"), FILM());
  for (const name of ["wide.jpg", "tall.jpg", "low-water.jpg"]) await writeFile(join(files, name), `picture ${name}`);
  await writeFile(join(files, "captions.vtt"), "WEBVTT\n\n00:01.000 --> 00:02.000\nThe tide is lower than it has ever been.\n");
  const store = await WorldStore.open(dir, { clock: CLOCK });
  const calls: string[][] = [];
  try {
    await run({ store, dir, calls, make: (spec = {}) => exportFilmPlayer(store, { ...SPEC, ...spec }, { clock: CLOCK, ffmpeg: encoder(calls), exportId: EXPORT_ID, studioVersion: "test" }) });
  } finally {
    await store.close();
  }
}

/** The film document inside a package, read as the Player reads it. */
async function documentIn(file: string): Promise<FilmRead> {
  const checked = await checkWorldPackageZip(file);
  assert.ok(checked.ok, checked.ok ? "" : checked.problems.join("; "));
  const zip = await openPromise(file, { autoClose: false });
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== "film.json") continue;
      const chunks: Buffer[] = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk as Buffer);
      return readFilm(Buffer.concat(chunks).toString("utf8"), checked.manifest.assets);
    }
    throw new Error("no film.json");
  } finally {
    zip.close();
  }
}

describe("a film for Arke Player (SPEC-058 R-104 – R-108)", () => {
  it("is a package of its own, schema 8, read back as the Player reads it", () => withWorld(async ({ store, dir, calls, make }) => {
    const made = await make();
    assert.ok(made.ok, made.ok ? "" : made.blockers.join("; "));
    assert.deepEqual([made.file, made.schema, made.chapters, made.pictures], ["exports/saltlight-1-film-2026-12-09.zip", 8, 3, 2]);
    const file = join(dir, "exports", "saltlight-1-film-2026-12-09.zip");
    const checked = await checkWorldPackageZip(file);
    assert.ok(checked.ok);
    assert.deepEqual(checked.manifest.productions, [{ id: "saltlight-1", title: "Saltlight: Episode 1", picture: "picture", tall: "tall", film: "film" }]);
    assert.equal(checked.manifest.alone, true);
    assert.deepEqual(Object.keys(checked.manifest.assets).sort(), ["captions", "film", "picture", "still-001", "still-002", "tall", "video"]);
    const read = await documentIn(file);
    assert.ok(read.ok);
    assert.deepEqual(read.document.chapters, [
      { title: "The harbour", startMs: 0, still: "still-001" },
      { title: "Low water", startMs: 177_000, still: "still-002" },
      { title: "The light", startMs: 668_000 },
    ]);
    assert.deepEqual([read.document.durationMs, read.document.titles, read.document.series, read.document.reaches], [LENGTH, SPEC.titles, SPEC.series, SPEC.reaches]);
    // The film ships as it was made: a phone plays it as it is, so it is copied, never encoded again.
    assert.ok(calls.every((args) => !args.at(-1)!.endsWith(".mp4")), "no encode");
    assert.ok(calls.some((args) => args.includes("60.000")), "a still taken where the author said");
    // And Publications lists it.
    const listed = await listArkePlayerPackages(store);
    assert.deepEqual(listed.map((entry) => [entry.title, entry.holds, entry.durationMs]), [["The Undersong · Saltlight: Episode 1", "Film · 28 min", LENGTH]]);
  }));

  it("is no release of the production it was cut in, so a book's next part still follows the book", () => withWorld(async ({ store, make }) => {
    assert.ok((await make()).ok);
    const listed = await listArkePlayerPackages(store);
    assert.equal(listed[0]!.release, undefined);
    const edition = { productionId: SPEC.production, exportedAt: "2026-12-01T00:00:00.000Z", release: { edition: "2026-12-01", fingerprint: "e".repeat(64), chapters: [{ id: "neap", order: 1, title: "Neap" }] } };
    const state = arkePlayerReleaseState([...listed, edition], SPEC.production);
    assert.deepEqual([state?.edition.fingerprint, state?.lastOrder], ["e".repeat(64), 1]);
  }));

  it("made twice in a day keeps the first", () => withWorld(async ({ make }) => {
    await make();
    const again = await make();
    assert.ok(again.ok);
    assert.deepEqual([again.file, again.edition], ["exports/saltlight-1-film-2026-12-09-2.zip", "2026-12-09-2"]);
  }));

  it("a film no phone plays is made one it does", () => withWorld(async ({ dir, calls, make }) => {
    await writeFile(join(dir, "exports", "saltlight", "film.mp4"), mp4({ durationMs: LENGTH, video: { codec: "hvc1", width: 3840, height: 2160 } }));
    const made = await make();
    assert.ok(made.ok);
    assert.ok(calls.find((args) => args.at(-1)!.endsWith("film.mp4"))!.includes("libx264"));
  }));

  it("says everything missing at once, and makes nothing", () => withWorld(async ({ dir, calls, make }) => {
    const made = await make({ video: "exports/saltlight/reel-2.mp4", tall: "exports/saltlight/none.jpg", reaches: { production: "no-such-book", chapter: 3 }, people: ["nobody"], captions: { file: "exports/saltlight/wide.jpg", language: "en" } });
    assert.ok(!made.ok);
    assert.deepEqual(made.blockers, [
      "exports/saltlight/reel-2.mp4 is not in this world",
      "exports/saltlight/none.jpg is not in this world",
      "captions go as WebVTT, a .vtt file",
      "no-such-book is not a book of this world",
      "nobody is not someone in this world",
    ]);
    assert.equal(calls.length, 0);
    await assert.rejects(readFile(join(dir, "exports", "saltlight-1-film-2026-12-09.zip")));
  }));

  it("what the Player would refuse is refused here", () => withWorld(async ({ make }) => {
    const late = await make({ chapters: [{ title: "The harbour", startMs: 0 }, { title: "After the end", startMs: LENGTH }] });
    assert.ok(!late.ok);
    assert.match(late.blockers.join(), /chapter 2 start/);
    const titles = await make({ titles: { startMs: 5, endMs: LENGTH + 1 } });
    assert.ok(!titles.ok);
    assert.match(titles.blockers.join(), /titles/);
  }));

  it("carries nothing a link leads to outside the world", () => withWorld(async ({ dir, calls, make }) => {
    const outside = await tempDir("arke-film-outside-");
    await writeFile(join(outside, "captions.vtt"), "WEBVTT\n\n00:01.000 --> 00:02.000\nNot this world's.\n");
    // A folder, so Windows takes it as a junction with no privilege asked.
    await symlink(outside, join(dir, "exports", "elsewhere"), "junction");
    const made = await make({ captions: { file: "exports/elsewhere/captions.vtt", language: "en" } });
    assert.ok(!made.ok);
    assert.deepEqual(made.blockers, ["exports/elsewhere/captions.vtt is not in this world"]);
    assert.equal(calls.length, 0);
  }));

  it("names a production by the Studio's id, and itself by the package's shorter one", () => {
    const long = `a${"-long".repeat(14)}`;
    assert.equal(long.length, 71);
    assert.equal(FilmPlayerSpecSchema.safeParse({ ...SPEC, production: long }).success, true);
    assert.equal(FilmPlayerSpecSchema.safeParse({ ...SPEC, id: long }).success, false);
  });

  it("takes only files of the world", () => {
    for (const video of ["../film.mp4", "C:/film.mp4", "/film.mp4", "exports\\film.mp4", "exports//film.mp4"]) assert.equal(FilmPlayerSpecSchema.safeParse({ ...SPEC, video }).success, false, video);
  });
});
