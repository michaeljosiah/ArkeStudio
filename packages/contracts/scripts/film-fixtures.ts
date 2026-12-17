// The shared film fixtures (SPEC-058 R-104, R-105), made here and read by both readers:
//
//   npx tsx packages/contracts/scripts/film-fixtures.ts           write them
//   npx tsx packages/contracts/scripts/film-fixtures.ts --check   fail if one has drifted
//
// As the comic fixtures are: the Studio writes the film document, so the cases are the Studio's, and
// arke_world copies packages/contracts/test/fixtures/world-package/film/ verbatim to
// packages/arke_world/test/fixtures/film/. A "film" case is a film document read against assets.json;
// an ok one names its length, where its chapters start, and its series, titles, captions and reach. A
// "manifest" case is a world.json; an ok one names the production's film, picture and Tall cover.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FILM_FORMAT, FILM_LIMITS, FILM_MEDIA_TYPE, FILM_VERSION, WORLD_PACKAGE_FORMAT, type WorldAsset } from "../src/world-package.js";

export const FILM_FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "test", "fixtures", "world-package", "film");

const ZERO = "0".repeat(64);
const asset = (path: string, mediaType: string): WorldAsset => ({ path, mediaType, byteLength: 1, sha256: ZERO });
const pretty = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const ASSETS: Record<string, WorldAsset> = {
  film: asset("saltlight-1/film.json", FILM_MEDIA_TYPE),
  video: asset("saltlight-1/film.mp4", "video/mp4"),
  cover: asset("saltlight-1/cover.jpg", "image/jpeg"),
  tall: asset("saltlight-1/tall.jpg", "image/jpeg"),
  "still-1": asset("saltlight-1/stills/1.jpg", "image/jpeg"),
  "still-2": asset("saltlight-1/stills/2.png", "image/png"),
  captions: asset("saltlight-1/captions.vtt", "text/vtt"),
  narration: asset("saltlight-1/narration.m4a", "audio/mp4"),
};

type Json = Record<string, unknown>;
const EPISODE: Json = {
  format: FILM_FORMAT,
  version: FILM_VERSION,
  video: "video",
  durationMs: 1_666_000,
  chapters: [
    { title: "The harbour", startMs: 0, still: "still-1" },
    { title: "Low water", startMs: 177_000, still: "still-2" },
    { title: "The light", startMs: 668_000 },
  ],
  titles: { startMs: 128_000, endMs: 177_000 },
  captions: { file: "captions", language: "en" },
  series: { id: "saltlight", title: "Saltlight", number: 1 },
  reaches: { production: "the-ledger-of-nights", chapter: 3 },
  people: ["maren-kest", "dena-mott"],
};

const WORLD: Json = {
  format: WORLD_PACKAGE_FORMAT,
  schemaVersion: 8,
  id: "the-undersong",
  edition: "2026-12-09",
  name: "The Undersong",
  logline: "A drowned god still sings beneath the harbour of Saltmouth.",
  alone: true,
  productions: [{ id: "saltlight-1", title: "Saltlight: Episode 1", picture: "cover", tall: "tall", film: "film" }],
  assets: { film: ASSETS["film"], video: ASSETS["video"], cover: ASSETS["cover"], tall: ASSETS["tall"] },
};

export function filmFixtures(): Map<string, string> {
  const files = new Map<string, string>();
  const cases: Json[] = [];
  files.set("assets.json", pretty(ASSETS));
  const film = (file: string, expect: "ok" | "notAPackage" | "newerArke", change: (value: Json) => void) => {
    const value = structuredClone(EPISODE);
    change(value);
    files.set(file, pretty(value));
    const chapters = value["chapters"] as Json[];
    const read = expect !== "ok" ? {} : {
      durationMs: value["durationMs"], starts: chapters.map((chapter) => chapter["startMs"]),
      episode: (value["series"] as Json | undefined)?.["number"] ?? null, titles: value["titles"] ?? null,
      captions: (value["captions"] as Json | undefined)?.["file"] ?? null, reaches: (value["reaches"] as Json | undefined)?.["chapter"] ?? null,
      people: value["people"] ?? [],
    };
    cases.push({ file, reader: "film", expect, ...read });
  };
  const chaptersOf = (value: Json) => value["chapters"] as Json[];
  film("episode.json", "ok", () => {});
  film("film.json", "ok", (value) => { delete value["series"]; delete value["reaches"]; delete value["titles"]; delete value["people"]; });
  film("bare.json", "ok", (value) => { for (const key of ["series", "reaches", "titles", "captions", "people"]) delete value[key]; value["chapters"] = []; });
  film("metadata.json", "ok", (value) => { value["metadata"] = { note: "ignored" }; chaptersOf(value)[0]!["metadata"] = 1; });
  film("newer-version.json", "newerArke", (value) => void (value["version"] = FILM_VERSION + 1));
  film("requires.json", "newerArke", (value) => void (value["requires"] = ["angles"]));
  film("unknown-key.json", "newerArke", (value) => void (value["angles"] = []));
  film("chapter-unknown-key.json", "newerArke", (value) => void (chaptersOf(value)[0]!["cast"] = []));
  film("not-a-film.json", "notAPackage", (value) => void (value["format"] = "arke-comic"));
  film("video-missing.json", "notAPackage", (value) => void (value["video"] = "reel-2"));
  film("video-not-a-video.json", "notAPackage", (value) => void (value["video"] = "narration"));
  film("no-length.json", "notAPackage", (value) => void (value["durationMs"] = 0));
  film("too-long.json", "notAPackage", (value) => void (value["durationMs"] = FILM_LIMITS.durationMs + 1));
  film("first-chapter-late.json", "notAPackage", (value) => void (chaptersOf(value)[0]!["startMs"] = 1000));
  film("chapters-out-of-order.json", "notAPackage", (value) => void (chaptersOf(value)[2]!["startMs"] = 100_000));
  film("chapter-past-the-end.json", "notAPackage", (value) => void (chaptersOf(value)[2]!["startMs"] = 1_666_000));
  film("chapter-title-blank.json", "notAPackage", (value) => void (chaptersOf(value)[1]!["title"] = "  "));
  film("still-not-a-picture.json", "notAPackage", (value) => void (chaptersOf(value)[0]!["still"] = "video"));
  film("titles-backwards.json", "notAPackage", (value) => void (value["titles"] = { startMs: 177_000, endMs: 128_000 }));
  film("titles-past-the-end.json", "notAPackage", (value) => void (value["titles"] = { startMs: 128_000, endMs: 1_666_001 }));
  film("captions-not-captions.json", "notAPackage", (value) => void (value["captions"] = { file: "narration", language: "en" }));
  film("episode-zero.json", "notAPackage", (value) => void ((value["series"] as Json)["number"] = 0));
  film("people-not-ids.json", "notAPackage", (value) => void (value["people"] = ["Maren Kest"]));
  film("reaches-nothing.json", "notAPackage", (value) => void ((value["reaches"] as Json)["chapter"] = 0));

  const manifest = (file: string, expect: "ok" | "notAPackage" | "newerArke", change: (value: Json & { productions: Json[]; assets: Record<string, unknown> }) => void) => {
    const value = structuredClone(WORLD) as Json & { productions: Json[]; assets: Record<string, unknown> };
    change(value);
    files.set(file, pretty(value));
    cases.push({ file, reader: "manifest", expect, ...(expect === "ok" ? { film: "film", picture: "cover", tall: value.productions[0]!["tall"] ?? null } : {}) });
  };
  manifest("world-film.json", "ok", () => {});
  manifest("world-film-no-tall.json", "ok", (value) => { delete value.productions[0]!["tall"]; delete value.assets["tall"]; });
  manifest("world-film-not-alone.json", "notAPackage", (value) => void delete value["alone"]);
  manifest("world-film-two-productions.json", "notAPackage", (value) => void value.productions.push({ id: "saltlight-2", title: "Saltlight: Episode 2", film: "film" }));
  manifest("world-film-beside-comic.json", "notAPackage", (value) => {
    value.productions[0]!["comic"] = "comic";
    value.assets["comic"] = asset("saltlight-1/comic.json", "application/vnd.arke.comic+json");
  });
  manifest("world-film-wrong-media.json", "notAPackage", (value) => void (value.productions[0]!["film"] = "video"));
  manifest("world-film-with-key-art.json", "notAPackage", (value) => void (value["keyArt"] = "cover"));
  manifest("world-schema-8-without-film.json", "notAPackage", (value) => {
    value.productions[0] = { id: "low-water-drawn", title: "Low Water, drawn", picture: "cover", comic: "comic" };
    value.assets = { comic: asset("low-water-drawn/comic.json", "application/vnd.arke.comic+json"), cover: ASSETS["cover"] };
  });
  // A Player that reads 7 meets `film` as a key it does not know: newer, never a production.
  manifest("world-film-in-schema-7.json", "newerArke", (value) => void (value["schemaVersion"] = 7));
  manifest("world-schema-9.json", "newerArke", (value) => void (value["schemaVersion"] = 9));

  files.set("cases.json", pretty({
    note: "SPEC-058 R-104, R-105: the film cases both readers run, ArkeStudio contracts (TypeScript), which writes this folder with packages/contracts/scripts/film-fixtures.ts, and Arke Player arke_world (Dart), which copies it. A \"film\" case is a film document read against assets.json: the rest of its row is what an ok one reads. A \"manifest\" case is a world.json: \"film\", \"picture\" and \"tall\" are what an ok one names. A key a reader does not know is newerArke, wherever it is; metadata is ignored.",
    limits: { ...FILM_LIMITS, title: 200 },
    cases,
  }));
  return files;
}

export function filmFixtureDrift(dir = FILM_FIXTURES_DIR): string[] {
  const expected = filmFixtures();
  let present: string[] = [];
  try {
    present = readdirSync(dir).filter((name) => name.endsWith(".json"));
  } catch {
    // An absent folder drifts by every file.
  }
  const drift = present.filter((name) => !expected.has(name)).map((name) => `${name} is not the generator's`);
  for (const [name, text] of expected) {
    let written: string | null = null;
    try {
      written = readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n");
    } catch {
      // Reported below.
    }
    if (written === null) drift.push(`${name} is missing`);
    else if (written !== text) drift.push(`${name} has drifted`);
  }
  return drift;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const drift = filmFixtureDrift();
    for (const line of drift) console.error(line);
    process.exit(drift.length > 0 ? 1 : 0);
  }
  mkdirSync(FILM_FIXTURES_DIR, { recursive: true });
  for (const [name, text] of filmFixtures()) writeFileSync(join(FILM_FIXTURES_DIR, name), text);
  console.log(`wrote ${filmFixtures().size} files to ${FILM_FIXTURES_DIR}`);
}
