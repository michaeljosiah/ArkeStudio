import assert from "node:assert/strict";
import { text as streamText } from "node:stream/consumers";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { readComic, readWorldManifest } from "@arke-studio/contracts";
import { exportArkePlayer } from "../../src/productions/arke-player-export.js";
import { checkWorldPackageZip } from "../../src/productions/world-package.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { join } from "node:path";
import { describe, it } from "node:test";
import { openPromise } from "yauzl";
import { comicPageHash, DEFAULT_COMIC_SETTINGS, deriveProductionReadiness, ulid, type ComicPage, type DomainEvent, type ManifestModel, type PageTextRegion } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { createChapter, createProduction } from "../../src/productions/ops.js";
import { exportComic } from "../../src/productions/comic-export.js";
import { changeComicPage, comicPageRecord, saveComicScript, setComicSettings } from "../../src/productions/graphic-novel.js";
import { IMAGE, WORLD_ID, withHarness, type Harness } from "./picture-harness.js";

/**
 * A graphic novel as a book (SPEC-064 slice 5): readiness counts its pages and their lettering, and
 * the export writes CBZ and PDF from the accepted takes only when every page is cleared.
 */
const LETTERER: ManifestModel = { ...IMAGE, id: "letterer", displayName: "Letterer", limits: { aspects: ["2:3"], maxPromptChars: 8000, lettering: true } };
let n = 0;
const rid = () => `01J0000000000000000005${String((n += 1)).padStart(4, "0")}`;
const last = <T extends DomainEvent["type"]>(events: DomainEvent[], type: T) => events.filter((event): event is Extract<DomainEvent, { type: T }> => event.type === type).at(-1);

function reading(regions: PageTextRegion[]): () => void {
  const proto = Coordinator.prototype;
  const original = proto["pageReader"];
  const reviewer = proto["pageReviewer"];
  proto["pageReader"] = () => ({ precise: true, read: async () => ({ regions, reader: { id: "test", version: "1" } }) });
  // A picture with nothing wrong in it: the export's own rules are what these tests prove.
  proto["pageReviewer"] = () => ({ review: async () => ({ findings: [], cleared: [], reviewer: { id: "test", version: "1" } }) });
  return () => { proto["pageReader"] = original; proto["pageReviewer"] = reviewer; };
}

async function book(h: Harness, pages = 2) {
  const store = h.store()!;
  const production = await createProduction(store, { title: "Low Water, drawn", medium: "story", productionKind: "graphic-novel" });
  const chapter = await createChapter(store, production, { title: "The tide", order: 1 });
  const script: ComicPage[] = Array.from({ length: pages }, () => ({ id: ulid(), layout: "two panels", status: "ready" as const,
    panels: [
      { id: ulid(), description: "Maren on the rail.", characters: [], lettering: [{ id: ulid(), kind: "caption" as const, text: "Where are you?" }] },
      { id: ulid(), description: "The boat disappears.", characters: [], lettering: [] },
    ] }));
  await saveComicScript(store, production, { chapter, pages: script, baseHash: null });
  const accept = async (page: ComicPage) => {
    await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
    const take = last(h.events, "comic.page-made")!.take!;
    await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take });
  };
  const readiness = () => {
    const world = store.getBundle();
    return deriveProductionReadiness(world, world.productions.find((p) => p.meta.id === production)!, []);
  };
  return { store, production, script, accept, readiness };
}

describe("a graphic novel as a book (SPEC-064 R-41, R-47, R-49)", () => {
  it("is held while a page has no accepted take, and says which", () =>
    withHarness(async (h) => {
      const restore = reading([{ text: "WHERE ARE YOU?" }]);
      try {
        const { production, script, accept, readiness } = await book(h);
        await accept(script[0]!);
        const pages = readiness().checks.find((check) => check.key === "pages")!;
        assert.deepEqual([pages.status, pages.completed, pages.total], ["missing", 1, 2]);
        await h.send({ kind: "export-comic", requestId: rid(), worldId: WORLD_ID, productionId: production, formats: ["cbz"] });
        const answer = last(h.events, "comic.exported")!.result;
        assert.ok(!answer.ok);
        assert.deepEqual(answer.blockers, ["page 2 · no accepted take"]);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("keeps both books when two same-day exports finish staging together", () =>
    withHarness(async (h) => {
      const restore = reading([{ text: "WHERE ARE YOU?" }]);
      try {
        const { store, production, script, accept } = await book(h, 1);
        await accept(script[0]!);
        const publish = store.ownedWrite.bind(store);
        let staged = 0;
        let release!: () => void;
        const both = new Promise<void>((resolve) => { release = resolve; });
        store.ownedWrite = async (work) => {
          if (++staged === 2) release();
          await both;
          return publish(work);
        };
        const run = () => h.send({ kind: "export-comic", requestId: rid(), worldId: WORLD_ID, productionId: production, formats: ["cbz"] });
        await Promise.all([run(), run()]);
        const files = h.events.flatMap((event) => event.type === "comic.exported" && event.result.ok
          ? event.result.files.map(({ file }) => file) : []);
        assert.equal(new Set(files).size, 2);
        for (const file of files) assert.ok((await readFile(join(store.dir, file))).length);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("writes a CBZ in reading order with ComicInfo, and a PDF read right to left", () =>
    withHarness(async (h) => {
      const restore = reading([{ text: "WHERE ARE YOU?" }]);
      try {
        const { store, production, script, accept, readiness } = await book(h);
        // Reading direction is part of a page's picture: set before the pages are made, or they are out of date.
        await setComicSettings(store, production, { reading: "rtl" });
        for (const page of script) await accept(page);
        assert.deepEqual(readiness().checks.filter((check) => check.key === "pages" || check.key === "lettering").map((check) => check.status), ["ready", "ready"]);
        // The harness lands a stub PNG; a PDF embeds real pictures, so each page gets one.
        for (const entry of store.getBundle().productions.find((p) => p.meta.id === production)!.comicPages ?? []) {
          for (const take of entry.record.takes) {
            const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === take.artifact)!;
            await writeFile(join(h.worldDir, "artifacts", artifact.file), encodePng(solidImage(40, 60, [200, 190, 170, 255])));
          }
        }
        await h.send({ kind: "export-comic", requestId: rid(), worldId: WORLD_ID, productionId: production, formats: ["cbz", "pdf", "epub"] });
        const answer = last(h.events, "comic.exported")!.result;
        assert.ok(answer.ok, !answer.ok ? answer.reason : "");
        // A second export the same day keeps the first file (issue 2425).
        await h.send({ kind: "export-comic", requestId: rid(), worldId: WORLD_ID, productionId: production, formats: ["cbz"] });
        const again = last(h.events, "comic.exported")!.result;
        assert.ok(again.ok && answer.ok && again.files[0]!.file !== answer.files.find((made) => made.format === "cbz")!.file);
        assert.match(again.ok ? again.files[0]!.file : "", /-2\.cbz$/);
        // Listed with the world's packages once made, each file once (design turn 276 rule 7).
        await h.send({ kind: "list-web-packages", requestId: rid(), worldId: WORLD_ID });
        const listed = last(h.events, "web-packages.listed")!.packages.filter((entry) => entry.kind === "comic");
        const made = [...(answer.ok ? answer.files : []), ...(again.ok ? again.files : [])];
        assert.deepEqual(listed.map((entry) => [entry.productionId, entry.holds, entry.file]).sort(), made.map((file) => [production, file.format.toUpperCase(), file.file]).sort());
        assert.ok(listed.every((entry) => (entry.bytes ?? 0) > 0 && entry.dir === entry.file));
        // A fixed-layout EPUB: mimetype first, pre-paginated, read right to left, each page's alt text.
        const epub = await openPromise(join(h.worldDir, answer.files.find((file) => file.format === "epub")!.file), { lazyEntries: true });
        const read: Record<string, string> = {};
        const order: string[] = [];
        epub.readEntry();
        await new Promise<void>((resolve, reject) => {
          epub.on("entry", (entry) => {
            order.push(entry.fileName);
            epub.openReadStream(entry, (err, stream) => {
              if (err) return reject(err);
              const chunks: Buffer[] = [];
              stream.on("data", (chunk: Buffer) => chunks.push(chunk));
              stream.on("end", () => { read[entry.fileName] = Buffer.concat(chunks).toString("utf8"); epub.readEntry(); });
            });
          });
          epub.on("end", resolve);
        });
        epub.close();
        assert.equal(order[0], "mimetype");
        assert.equal(read["mimetype"], "application/epub+zip");
        assert.match(read["OEBPS/content.opf"]!, /rendition:layout">pre-paginated/);
        assert.match(read["OEBPS/content.opf"]!, /page-progression-direction="rtl"/);
        assert.match(read["OEBPS/pages/0001.xhtml"]!, /alt="Maren on the rail\. Where are you\? The boat disappears\."/);
        assert.match(read["OEBPS/pages/0001.xhtml"]!, /width=40, height=60/);
        const cbz = answer.files.find((file) => file.format === "cbz")!.file;
        const zip = await openPromise(join(h.worldDir, cbz), { lazyEntries: true });
        const names: string[] = [];
        zip.readEntry();
        await new Promise<void>((resolve) => { zip.on("entry", (entry) => { names.push(entry.fileName); zip.readEntry(); }); zip.on("end", resolve); });
        zip.close();
        assert.deepEqual(names, ["0001.png", "0002.png", "ComicInfo.xml"]);
        const pdf = await readFile(join(h.worldDir, answer.files.find((file) => file.format === "pdf")!.file));
        assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
        assert.match(pdf.toString("latin1"), /\/Direction \/R2L/);
        assert.match(pdf.toString("latin1"), /\/Alt \(Maren on the rail\. Where are you\? The boat disappears\.\)/);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("discloses how the selected accepted pages were lettered in CBZ, PDF and EPUB (R-42)", () =>
    withHarness(async (h) => {
      const restore = reading([{ text: "WHERE ARE YOU?" }]);
      try {
        const { store, production, script, accept } = await book(h, 1);
        const baked = script[0]!;
        await accept(baked);
        const bundle = store.getBundle();
        const comic = bundle.productions.find((p) => p.meta.id === production)!;
        const source = comicPageRecord(comic, baked.id).takes[0]!;
        const artifact = bundle.artifacts.find((item) => item.id === source.artifact)!;
        await writeFile(join(h.worldDir, "artifacts", artifact.file), encodePng(solidImage(40, 60, [200, 190, 170, 255])));
        // A single fixture picture suffices for the other accepted takes: their manner of making is on each take.
        const addChapter = async (title: string, order: number, spoken: boolean) => {
          const chapter = await createChapter(store, production, { title, order });
          const page: ComicPage = { ...baked, id: ulid(), panels: [{ id: ulid(), description: "A still sea.", characters: [],
            lettering: spoken ? [{ id: ulid(), kind: "caption", text: "Where are you?" }] : [] }] };
          await saveComicScript(store, production, { chapter, pages: [page], baseHash: null });
          const take = { ...source, id: ulid(), mode: "overlay" as const, hash: comicPageHash(page, comic.comic ?? DEFAULT_COMIC_SETTINGS, "overlay") };
          await changeComicPage(store, production, page.id, (record) => ({ ...record, takes: [take], accepted: { en: take.id } }));
          return chapter;
        };
        const overlay = await addChapter("Panel by panel", 2, true);
        const silent = await addChapter("Silent", 3, false);
        const art = "The artwork was generated with AI models in Arke Studio.";
        const at = new Date("2026-10-29T10:00:00Z");
        const readEntry = async (file: string, name: string) => {
          const zip = await openPromise(join(h.worldDir, file));
          try {
            for await (const entry of zip.eachEntry()) if (entry.fileName === name) return await streamText(await zip.openReadStreamPromise(entry));
            throw new Error(`Missing ${name}`);
          } finally { zip.close(); }
        };
        const make = (formats: Array<"cbz" | "pdf" | "epub">, chapter?: string) =>
          exportComic(store, production, formats, at, new AbortController().signal, rid(), chapter);
        const expected = `${art} The image model drew the lettering on some pages. On others, Arke Studio typeset the lettering from the script.`;
        const mixed = await make(["cbz", "pdf", "epub"]);
        const file = (kind: string) => mixed.find((item) => item.format === kind)!.file;
        assert.ok((await readEntry(file("cbz"), "ComicInfo.xml")).includes(`<Notes>${expected}</Notes>`));
        assert.ok((await readEntry(file("epub"), "OEBPS/content.opf")).includes(`<dc:description>${expected}</dc:description>`));
        const pdf = await readFile(join(h.worldDir, file("pdf")), "latin1");
        const subject = pdf.match(/\/Subject (\d+) 0 R/)![1];
        assert.ok(pdf.includes(`${subject} 0 obj\n(${expected})`));
        for (const [chapter, description] of [
          [comic.chapters[0]!.id, `${art} The image model drew the lettering from the script.`],
          [overlay, `${art} Arke Studio typeset the lettering from the script.`],
          [silent, art],
        ] as const) {
          const [edition] = await make(["cbz"], chapter);
          assert.ok((await readEntry(edition!.file, "ComicInfo.xml")).includes(`<Notes>${description}</Notes>`));
        }
      } finally { restore(); }
    }, { model: LETTERER }));

  it("makes an Arke Player package of its own: schema 7, a comic document, read back (SPEC-064 R-50)", () =>
    withHarness(async (h) => {
      const restore = reading([{ text: "WHERE ARE YOU?" }]);
      try {
        const { store, production, script, accept } = await book(h);
        await setComicSettings(store, production, { reading: "rtl" });
        for (const page of script) await accept(page);
        for (const entry of store.getBundle().productions.find((p) => p.meta.id === production)!.comicPages ?? []) {
          for (const take of entry.record.takes) {
            const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === take.artifact)!;
            await writeFile(join(h.worldDir, "artifacts", artifact.file), encodePng(solidImage(40, 60, [200, 190, 170, 255])));
          }
        }
        // Fitting is ffmpeg's; here it copies the picture, as a picture already small enough is.
        const ffmpeg = { run: async (args: string[]) => { await copyFile(args[args.indexOf("-i") + 1]!, args.at(-1)!); } } as unknown as FfmpegRunner;
        const result = await exportArkePlayer(store, production, { clock: () => "2026-10-29T10:00:00.000Z", ffmpeg, exportId: "ap_01J00000000000000000000001", include: { book: false, motion: false }, studioVersion: "test" });
        assert.ok(result.ok, result.ok ? "" : result.blockers.join("; "));
        assert.equal(result.file, "exports/low-water-drawn-comic-2026-10-29.zip");
        const checked = await checkWorldPackageZip(join(h.worldDir, result.file));
        assert.ok(checked.ok, checked.ok ? "" : checked.problems.join("; "));
        assert.equal(checked.manifest.schemaVersion, 7);
        assert.equal(checked.manifest.productions[0]!.comic, "comic");
        const json = await openPromise(join(h.worldDir, result.file), { lazyEntries: true });
        const texts: Record<string, string> = {};
        json.readEntry();
        await new Promise<void>((resolve, reject) => {
          json.on("entry", (entry) => {
            if (!entry.fileName.endsWith(".json")) { json.readEntry(); return; }
            json.openReadStream(entry, (err, stream) => {
              if (err) return reject(err);
              const chunks: Buffer[] = [];
              stream.on("data", (chunk: Buffer) => chunks.push(chunk));
              stream.on("end", () => { texts[entry.fileName] = Buffer.concat(chunks).toString("utf8"); json.readEntry(); });
            });
          });
          json.on("end", resolve);
        });
        json.close();
        const manifest = readWorldManifest(texts["world.json"]!);
        assert.ok(manifest.ok);
        const comic = readComic(texts["comic.json"]!, manifest.manifest.assets);
        assert.ok(comic.ok, comic.ok ? "" : comic.reason);
        assert.equal(comic.document.reading, "rtl");
        assert.deepEqual(comic.document.chapters.map((chapter) => [chapter.title, chapter.pages.length]), [["The tide", 2]]);
        assert.equal(comic.document.chapters[0]!.pages[0]!.alt, "Maren on the rail. Where are you? The boat disappears.");
      } finally { restore(); }
    }, { model: LETTERER }));
});
