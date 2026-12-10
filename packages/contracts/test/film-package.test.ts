import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { FILM_FIXTURES_DIR, filmFixtureDrift } from "../scripts/film-fixtures.js";
import { filmAssetIds, readFilm, readWorldManifest, type WorldAsset } from "../src/world-package.js";

// SPEC-058 R-104, R-105: the film cases, which contracts writes (scripts/film-fixtures.ts) and Arke
// Player's arke_world copies and runs in Dart. One reader in two languages, held to the same files.
interface FilmCase {
  file: string; reader: "film" | "manifest"; expect: "ok" | "notAPackage" | "newerArke";
  durationMs?: number; starts?: number[]; episode?: number | null; titles?: unknown; captions?: string | null; reaches?: number | null; people?: string[];
  film?: string; picture?: string; tall?: string | null;
}
const read = (name: string) => readFileSync(join(FILM_FIXTURES_DIR, name), "utf8");
const assets = JSON.parse(read("assets.json")) as Record<string, WorldAsset>;

describe("the shared film cases (SPEC-058 R-104, R-105)", () => {
  it("are the generator's", () => {
    assert.deepEqual(filmFixtureDrift(), [], "run npx tsx packages/contracts/scripts/film-fixtures.ts");
  });
  for (const entry of (JSON.parse(read("cases.json")) as { cases: FilmCase[] }).cases) {
    it(entry.file, () => {
      const result = entry.reader === "film" ? readFilm(read(entry.file), assets) : readWorldManifest(read(entry.file));
      if (entry.expect !== "ok") {
        assert.equal(result.ok, false);
        if (!result.ok) assert.equal(result.refusal, entry.expect === "newerArke" ? "newer-arke" : "not-a-package", result.reason);
        return;
      }
      if (!result.ok) assert.fail(result.reason);
      if ("document" in result) {
        const film = result.document;
        assert.deepEqual(
          [film.durationMs, film.chapters.map((chapter) => chapter.startMs), film.series?.number ?? null, film.titles ?? null, film.captions?.file ?? null, film.reaches?.chapter ?? null, film.people ?? []],
          [entry.durationMs, entry.starts, entry.episode, entry.titles, entry.captions, entry.reaches, entry.people],
        );
      } else {
        const production = result.manifest.productions[0]!;
        assert.deepEqual([production.film, production.picture, production.tall ?? null], [entry.film, entry.picture, entry.tall]);
      }
    });
  }

  it("name every file they show", () => {
    const result = readFilm(read("episode.json"), assets);
    assert.ok(result.ok);
    assert.deepEqual([...filmAssetIds(result.document)].sort(), ["captions", "still-1", "still-2", "video"]);
  });
});
