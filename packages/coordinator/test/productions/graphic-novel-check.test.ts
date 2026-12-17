import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { REVIEW_UNAVAILABLE, takeBlocking, ulid, type ComicPage, type ComicPageTake, type DomainEvent, type ManifestModel, type PageReviewFinding, type PageTextRegion } from "@arke-studio/contracts";
import { Coordinator } from "../../src/coordinator.js";
import { createChapter, createProduction } from "../../src/productions/ops.js";
import { checkComicTake, comicPageRecord, saveComicScript, setComicSettings } from "../../src/productions/graphic-novel.js";
import { letteringReaderSupportsLanguage, letteringReaderSupportsText } from "../../src/productions/graphic-novel-reader.js";
import type { PageReviewInput } from "../../src/productions/graphic-novel-reviewer.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { IMAGE, WORLD_ID, withHarness, type Harness } from "./picture-harness.js";

/**
 * A page's lettering checked (SPEC-064 slice 3): read back after it lands, compared with the
 * script, and accepted only when it passes or the author overrides — a check that could not run is
 * not a pass. Try until it passes stops at the book's cap.
 */
const LETTERER: ManifestModel = { ...IMAGE, id: "letterer", displayName: "Letterer", limits: { aspects: ["2:3"], maxPromptChars: 8000, lettering: true } };
let n = 0;
const rid = () => `01J0000000000000000003${String((n += 1)).padStart(4, "0")}`;
const last = <T extends DomainEvent["type"]>(events: DomainEvent[], type: T) => events.filter((event): event is Extract<DomainEvent, { type: T }> => event.type === type).at(-1);

type Looked = { findings: PageReviewFinding[]; cleared?: Array<{ finding: string; reason: string }> };
const CLEAN: Looked = { findings: [] };

/**
 * Swap the page reader for one that answers these regions, attempt by attempt, and the page
 * reviewer for one that answers these reviews; each review's input is kept for the test to read.
 */
function readerAnswering(answers: PageTextRegion[][], reviews: Looked[] = [CLEAN], asked: PageReviewInput[] = []): () => void {
  const proto = Coordinator.prototype;
  const original = proto["pageReader"];
  const reviewer = proto["pageReviewer"];
  let call = 0;
  let looked = 0;
  proto["pageReader"] = () => ({ precise: true, read: async () => ({ regions: answers[Math.min(call++, answers.length - 1)]!, reader: { id: "test", version: "1" } }) });
  proto["pageReviewer"] = () => ({ review: async (input) => {
    asked.push(input);
    const answer = reviews[Math.min(looked++, reviews.length - 1)]!;
    return { findings: answer.findings, cleared: answer.cleared ?? [], reviewer: { id: "test", version: "1" } };
  } });
  return () => { proto["pageReader"] = original; proto["pageReviewer"] = reviewer; };
}

async function book(h: Harness) {
  const store = h.store()!;
  const production = await createProduction(store, { title: "Low Water, drawn", medium: "story", productionKind: "graphic-novel" });
  const chapter = await createChapter(store, production, { title: "The tide", order: 1 });
  const page: ComicPage = { id: ulid(), layout: "splash", status: "ready",
    panels: [{ id: ulid(), description: "Maren on the rail at dawn.", characters: [], lettering: [{ id: ulid(), kind: "caption", text: "Where are you?" }] }] };
  const saved = await saveComicScript(store, production, { chapter, pages: [page], baseHash: null });
  const record = () => comicPageRecord(store.getBundle().productions.find((p) => p.meta.id === production)!, page.id);
  return { store, production, chapter, page, saved, record };
}
const GOOD: PageTextRegion[] = [{ text: "WHERE ARE YOU?", box: { x: 0.2, y: 0.2, w: 0.3, h: 0.05 } }];
const TYPO: PageTextRegion[] = [{ text: "WHER ARE YOU?", box: { x: 0.2, y: 0.2, w: 0.3, h: 0.05 } }];

describe("a page's lettering checked (SPEC-064 R-29 – R-33)", () => {
  it("uses the written script named by the language tag, including explicit Latin and unsupported tags", () => {
    for (const tag of ["en", "fr-CA", "sr-Latn", "zh-Latn", "und-Latn"]) assert.equal(letteringReaderSupportsLanguage(tag), true, tag);
    for (const tag of ["mk", "yue", "sr-Cyrl", "en-Cyrl", "ff-Adlm", "en_US", "", "und", "zxx"]) {
      assert.equal(letteringReaderSupportsLanguage(tag), false, tag);
    }
    assert.equal(letteringReaderSupportsText("“Café!” … L’Acade\u0301mie 123"), true);
    assert.equal(letteringReaderSupportsText("Exit 出口"), false);
  });

  it("requires Latin lettering in both the saved script and the actual OCR", () =>
    withHarness(async h => {
      const cyrillic = "Добро утро!";
      const latin = "Čujem te.";
      const restore = readerAnswering([[...GOOD, { text: "字" }], [{ text: latin }]]);
      try {
        const { store, production, page, record, chapter, saved } = await book(h);
        const address = { worldId: WORLD_ID, productionId: production, page: page.id };
        const make = () => h.send({ ...address, kind: "make-comic-page", requestId: rid(), confirmedMicroUsd: 1_000_000 });
        await make();
        const extra = record().takes[0]!;
        assert.equal(extra.verification?.status, "unavailable", "unsupported lettering on the image is never single-character noise");
        assert.equal(extra.verification?.status === "unavailable" && extra.verification.reason, "language");

        const changed = structuredClone(page);
        changed.panels[0]!.lettering[0]!.text = cyrillic;
        const unsupported = await saveComicScript(store, production, { chapter, pages: [changed], baseHash: saved.hash });
        await make();
        const scripted = record().takes[1]!;
        assert.equal(scripted.language, "en");
        assert.equal(scripted.verification?.status === "unavailable" && scripted.verification.reason, "language");
        await h.send({ ...address, kind: "accept-comic-take", requestId: rid(), take: scripted.id });
        assert.equal(last(h.events, "comic.take-result")?.disposition, "refused");

        await setComicSettings(store, production, { language: "sr-Latn" });
        changed.panels[0]!.lettering[0]!.text = latin;
        await saveComicScript(store, production, { chapter, pages: [changed], baseHash: unsupported.hash });
        await make();
        const supported = record().takes[2]!;
        assert.equal(supported.language, "sr-Latn");
        assert.equal(supported.verification?.status, "compared");
        await h.send({ ...address, kind: "accept-comic-take", requestId: rid(), take: supported.id });
        assert.equal(last(h.events, "comic.take-result")?.disposition, "accepted");
      } finally { restore(); }
    }, { model: LETTERER }));

  it("records a check that could not run, and accepts it only with an override", () =>
    withHarness(async (h) => {
      const { production, page, record } = await book(h);
      await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
      const take = record().takes[0]!;
      assert.deepEqual([take.verification?.status, take.verification?.status === "unavailable" && take.verification.reason], ["unavailable", "no-reader"]);
      assert.equal(last(h.events, "comic.page-made")?.passed, false, "silence is not clearance");
      await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id });
      assert.equal(last(h.events, "comic.take-result")?.disposition, "refused");
      assert.deepEqual(record().accepted, {});
      assert.deepEqual([take.review?.status, take.review?.status === "unavailable" && take.review.reason], ["unavailable", "no-reviewer"], "nor the picture");
      await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, override: { findings: [] } });
      assert.match(last(h.events, "comic.take-result")?.reason ?? "", /does not cover review:unavailable/, "an unreviewed picture is named, not waved through");
      await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, override: { findings: [REVIEW_UNAVAILABLE], reason: "Read it myself." } });
      assert.equal(last(h.events, "comic.take-result")?.disposition, "accepted");
      assert.equal(record().accepted.en, take.id);
      assert.equal(record().takes[0]!.override?.reason, "Read it myself.");
    }, { model: LETTERER }));

  it("says making, then checking with the landed take, then made (design turn 251)", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([GOOD]);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const states = h.events.filter((event): event is Extract<DomainEvent, { type: "comic.page-made" }> => event.type === "comic.page-made");
        assert.deepEqual(states.map((event) => event.state), ["making", "checking", "made"]);
        assert.equal(states[1]!.take, record().takes[0]!.id, "the take Pages shows while it is read");
        assert.deepEqual(record().making, []);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("accepts a passing take as it stands, and refuses one the script has moved past", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([GOOD]);
      try {
        const { store, production, chapter, page, saved, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const take = record().takes[0]!;
        assert.equal(take.verification?.status, "compared");
        assert.equal(last(h.events, "comic.page-made")?.passed, true);
        // The words change after the take was made: it is out of date and is not accepted.
        const edited = structuredClone(page); edited.panels[0]!.lettering[0]!.text = "Where are you now?";
        await saveComicScript(store, production, { chapter, pages: [edited], baseHash: saved.hash });
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id });
        assert.match(last(h.events, "comic.take-result")?.reason ?? "", /script changed/);
        assert.deepEqual(record().accepted, {});
      } finally { restore(); }
    }, { model: LETTERER }));

  it("refuses an override that does not cover every blocking finding", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([TYPO]);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const take = record().takes[0]!;
        const finding = take.verification?.status === "compared" ? take.verification.findings[0]! : undefined;
        assert.equal(finding?.kind, "altered");
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, override: { findings: [] } });
        assert.match(last(h.events, "comic.take-result")?.reason ?? "", /does not cover/);
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, override: { findings: [finding!.id] } });
        assert.equal(record().accepted.en, take.id);
        assert.deepEqual(record().takes[0]!.override?.findings, [finding!.id]);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("tries until a take passes, and stops at the book's cap of attempts", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([TYPO, GOOD]);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000, untilPasses: true });
        assert.equal(h.enqueued.length, 2, "the second attempt passed");
        assert.deepEqual(record().takes.map((take) => take.verification?.status === "compared" && take.verification.findings.length === 0), [false, true]);
      } finally { restore(); }
      const stuck = readerAnswering([TYPO]);
      try {
        const { production, page } = await book(h);
        const before = h.enqueued.length;
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000, untilPasses: true });
        assert.equal(h.enqueued.length - before, 3, "three attempts, the default cap, and no more");
        assert.equal(last(h.events, "comic.page-made")?.attempt, 3);
      } finally { stuck(); }
    }, { model: LETTERER }));

  it("stops before an attempt the confirmed price does not cover", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([TYPO]);
      try {
        const { production, page } = await book(h);
        // One page costs 40,000 micro-dollars on this model; 90,000 covers two attempts, not three.
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 90_000, untilPasses: true });
        assert.equal(h.enqueued.length, 2);
        assert.match(last(h.events, "comic.page-made")?.reason ?? "", /price moved/);
      } finally { restore(); }
    }, { model: LETTERER }));
});

const CAPTION: PageReviewFinding = { id: "review:caption:0", kind: "caption", panel: 1, note: "a pen, but the rail" };
const LIKENESS: PageReviewFinding = { id: "review:likeness:1", kind: "likeness", panel: 1, note: "Maren's hair" };

describe("a page looked at as a picture (SPEC-064 R-67 – R-73, turn 253)", () => {
  it("is reviewed after its words are read, from its script and never the prose, and the world is raised to 117", () =>
    withHarness(async (h) => {
      const asked: PageReviewInput[] = [];
      const restore = readerAnswering([GOOD], [CLEAN], asked);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const take = record().takes[0]!;
        assert.equal(take.review?.status, "compared");
        assert.equal(last(h.events, "comic.page-made")?.passed, true);
        assert.match(asked[0]!.script, /Panel 1: Maren on the rail at dawn\./);
        assert.match(asked[0]!.script, /caption: "Where are you\?"/);
        assert.ok((await readWorldMeta(h.store()!.dir)).schemaVersion >= 117, "a build of 116 would drop the reviewed take");
      } finally { restore(); }
    }, { model: LETTERER }));

  it("holds a take whose picture contradicts its caption, and an override must name the fault", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([GOOD], [{ findings: [CAPTION] }]);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const take = record().takes[0]!;
        assert.equal(last(h.events, "comic.page-made")?.passed, false, "the words pass; the picture does not");
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id });
        assert.equal(last(h.events, "comic.take-result")?.disposition, "refused");
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, override: { findings: [] } });
        assert.match(last(h.events, "comic.take-result")?.reason ?? "", /does not cover review:caption:0/);
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, override: { findings: [CAPTION.id] } });
        assert.equal(record().accepted.en, take.id);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("tries again until the picture passes too", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([GOOD], [{ findings: [CAPTION] }, CLEAN]);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000, untilPasses: true });
        assert.equal(h.enqueued.length, 2, "the second picture passed");
        assert.deepEqual(record().takes.map((take) => take.review?.status === "compared" && take.review.findings.length), [1, 0]);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("clears words the panel calls for as writing in the scene, and nothing it was not asked about", () =>
    withHarness(async (h) => {
      const asked: PageReviewInput[] = [];
      const NEAP: PageTextRegion[] = [...GOOD, { text: "neap", box: { x: 0.6, y: 0.6, w: 0.1, h: 0.04 } }];
      const restore = readerAnswering([NEAP], [{ findings: [], cleared: [{ finding: "extra:1", reason: "the ledger, in the scene" }] }], asked);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        assert.deepEqual(asked[0]!.extras, [{ id: "extra:1", text: "neap" }], "the reviewer is asked about the words the read found");
        const take = record().takes[0]!;
        assert.equal(take.verification?.status === "compared" && take.verification.findings[0]?.kind, "extra", "the read keeps what it found");
        assert.equal(last(h.events, "comic.page-made")?.passed, true, "and the take passes, with the reason on it");
        await h.send({ kind: "accept-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id });
        assert.equal(record().accepted.en, take.id);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("refuses to recheck an old take against edited words, including after undo", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([TYPO]);
      try {
        const { production, page, record, store, chapter, saved } = await book(h);
        const address = { worldId: WORLD_ID, productionId: production, page: page.id };
        await h.send({ ...address, kind: "make-comic-page", requestId: rid(), confirmedMicroUsd: 1_000_000 });
        const original = record().takes[0]!;
        const edited = structuredClone(page);
        edited.panels[0]!.lettering[0]!.text = TYPO[0]!.text;
        const newer = await saveComicScript(store, production, { chapter, pages: [edited], baseHash: saved.hash });
        await h.send({ ...address, kind: "check-comic-take", requestId: rid(), take: original.id });
        assert.equal(last(h.events, "comic.take-result")?.disposition, "refused");
        assert.deepEqual(record().takes[0], original);
        await saveComicScript(store, production, { chapter, pages: [page], baseHash: newer.hash });
        await h.send({ ...address, kind: "accept-comic-take", requestId: rid(), take: original.id });
        assert.equal(last(h.events, "comic.take-result")?.disposition, "refused");
      } finally { restore(); }
    }, { model: LETTERER }));

  it("publishes both reads together, never clearing new words with a previous review", () =>
    withHarness(async h => {
      const restore = readerAnswering([[{ text: "NEAP" }, ...GOOD]],
        [{ findings: [], cleared: [{ finding: "extra:0", reason: "a ledger the script describes" }] }]);
      try {
        const { production, page, record, store, chapter, saved } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const original = record().takes[0]!;
        assert.deepEqual(takeBlocking(original), []);
        const reader = { precise: true, read: async () => ({ regions: [{ text: "ADVERTISEMENT" }, ...GOOD], reader: { id: "test", version: "2" } }) };
        let during: ComicPageTake | undefined;
        let asked: PageReviewInput["extras"] | undefined;
        const check = (control: AbortController, whileLooking: () => void | Promise<void>) =>
          checkComicTake(store, production, page.id, original.id, reader, { review: async input => {
            during = record().takes[0];
            asked = input.extras;
            await whileLooking();
            return { reviewer: { id: "test", version: "2" }, findings: [], cleared: [] };
          } }, control.signal, () => new Date().toISOString());

        const cancelled = new AbortController();
        await assert.rejects(check(cancelled, () => cancelled.abort(new Error("stopped"))), /stopped/);
        assert.deepEqual(asked, [{ id: "extra:0", text: "ADVERTISEMENT" }]);
        assert.deepEqual(during, original, "the old clearance is never published beside the new OCR");
        assert.deepEqual(record().takes[0], original, "a cancelled pair leaves the old evidence intact");

        const edited = structuredClone(page);
        edited.panels[0]!.description = "Maren leaves the pier.";
        let changedHash: string | null = null;
        await assert.rejects(check(new AbortController(), async () => {
          changedHash = (await saveComicScript(store, production, { chapter, pages: [edited], baseHash: saved.hash })).hash;
        }), /script changed/);
        assert.deepEqual(record().takes[0], original, "a script edit while the reviewer runs prevents publication");

        await saveComicScript(store, production, { chapter, pages: [page], baseHash: changedHash });
        await check(new AbortController(), () => {});
        assert.deepEqual(takeBlocking(record().takes[0]!), ["extra:0"]);
      } finally { restore(); }
    }, { model: LETTERER }));

  it("passes a take with a warning, keeps Seen on the page record, and forgets it when the take is read again", () =>
    withHarness(async (h) => {
      const restore = readerAnswering([GOOD], [{ findings: [LIKENESS] }]);
      try {
        const { production, page, record } = await book(h);
        await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        const take = record().takes[0]!;
        assert.equal(last(h.events, "comic.page-made")?.passed, true, "a warning is looked at, not fixed");
        await h.send({ kind: "see-comic-warning", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id, warning: "likeness" });
        assert.equal(last(h.events, "comic.take-result")?.disposition, "seen");
        assert.deepEqual(record().acknowledged[take.id], ["likeness"]);
        await h.send({ kind: "check-comic-take", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, take: take.id });
        assert.equal(record().acknowledged[take.id], undefined, "a new review is a new verdict");
      } finally { restore(); }
    }, { model: LETTERER }));

  it("checks one take at a time, however many pages land together", () =>
    withHarness(async (h) => {
      const proto = Coordinator.prototype;
      const original = { reader: proto["pageReader"], reviewer: proto["pageReviewer"] };
      let open = 0;
      let widest = 0;
      // Each read and review holds the harness a moment, as a real one does.
      const busy = async <T>(answer: T): Promise<T> => {
        open += 1; widest = Math.max(widest, open);
        await new Promise((resolve) => setTimeout(resolve, 25));
        open -= 1;
        return answer;
      };
      type Reads = { readComicTake(store: unknown, production: string, page: string, take: string): Promise<unknown> };
      // The coordinator the harness made, met as the reader is asked for.
      const coordinators = new Set<Reads>();
      proto["pageReader"] = function (this: Reads) {
        coordinators.add(this);
        return { precise: true, read: () => busy({ regions: GOOD, reader: { id: "test", version: "1" } }) };
      };
      proto["pageReviewer"] = () => ({ review: () => busy({ findings: [], cleared: [], reviewer: { id: "test", version: "1" } }) });
      try {
        const books = [await book(h), await book(h), await book(h)];
        for (const { production, page } of books)
          await h.send({ kind: "make-comic-page", requestId: rid(), worldId: WORLD_ID, productionId: production, page: page.id, confirmedMicroUsd: 1_000_000 });
        // Then all three read again at once, as sixteen late pages filed together were.
        widest = 0;
        const [coordinator] = [...coordinators];
        await Promise.all(books.map(({ store, production, page, record }) => coordinator!.readComicTake(store, production, page.id, record().takes[0]!.id)));
        assert.equal(widest, 1, "one take checked at a time");
        for (const { record } of books) assert.equal(record().takes[0]!.review?.status, "compared");
      } finally { proto["pageReader"] = original.reader; proto["pageReviewer"] = original.reviewer; }
    }, { model: LETTERER }));
});
