import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { newId, type ArkeTargetReadPage, type WorldBundle } from "@arke-studio/contracts";
import { currentWorldObservation } from "../../src/world-chat/actions.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { TARGET_READ_TOOLS } from "../../src/world-chat/target-tool-catalog.js";
import { TARGET_READ_PAGE_CHARS, WorldChatTargetReads } from "../../src/world-chat/target-reads.js";
import { WorldStore } from "../../src/world/store.js";
import { fixtureBundle } from "../index-db/helpers.js";
import { makeTempWorld, WORLD_ID } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";

/*
 * get_script_against_chapter (issue 3509): a film scene's script held to the chapter it was adapted
 * from, which the scene does not record and Arke names. Compact, as a chapter's beats are, paged
 * inside the read's size budget, and fenced on the script and the chapter both.
 */

const FILM = "saltlight", SCENE = "sc_04", BOOK = "the-ledger-of-nights";

const CHAPTER = [
  "The kettle was already on when she came down.",
  "“Good morning,” he said.",
  "“You’re up early — again.”",
  "“I could not sleep. The boat goes at six and the tide will not wait for anybody, least of all me.”",
  "They talked about the harbour until the light came, and she asked whether the old pier would stand.",
  "“Then go.”",
].join("\n\n");

const BLOCKS = [
  { id: "blk_morning", kind: "dialogue" as const, speaker: "maren-kest", text: "Good morning." },
  { id: "blk_sleep", kind: "dialogue" as const, speaker: "maren-kest", text: "I could not sleep. The boat goes at six and the tide will not wait for any man." },
  { id: "blk_added-1", kind: "dialogue" as const, text: "Go on, then." },
];

async function setUp(body: string | null = CHAPTER, options: { withBody?: boolean } = {}) {
  const bundle = await fixtureBundle();
  const scene = bundle.productions.find((production) => production.meta.id === FILM)!.scenes.find((entry) => entry.id === SCENE)!;
  scene.script = { blocks: BLOCKS.map((block) => ({ ...block })) };
  const chapter = bundle.productions.find((production) => production.meta.id === BOOK)!.chapters[0]!;
  const leases = new QueryLeaseRegistry(() => bundle.meta.worldId);
  const lease = leases.mint({ worldId: bundle.meta.worldId, conversationId: newId("cv"), runId: newId("run"), allowedAttachmentIds: [] });
  const asked: string[] = [];
  const retrieval = new WorldChatRetrieval({
    leases, getBundle: () => bundle, getIndex: () => null,
    attachments: new WorldChatAttachmentStore(await tempDir("script-against-chapter-")), findAttachment: async () => null,
    ...(options.withBody === false ? {} : { getChapterBody: async (productionId: string, file: string) => { asked.push(`${productionId}/${file}`); return body; } }),
  });
  const read = (args: Record<string, unknown>) => retrieval.call(lease.token, "get_script_against_chapter", { productionId: FILM, sceneId: SCENE, chapter: { productionId: BOOK, chapterId: chapter.id }, ...args });
  return { bundle, scene, chapter, read, asked };
}

describe("get_script_against_chapter", () => {
  it("gives counts, then the lines changed or missing with their paragraphs, then the narration that reports talk", async () => {
    const { chapter, scene, read, asked } = await setUp();
    // Named by its file stem, the chapter is still read, and receipted, by its id.
    const outcome = await read({ chapter: { productionId: BOOK, chapterId: chapter.file } });
    assert.deepEqual(asked, [`${BOOK}/${chapter.file}`]);
    assert.equal(outcome.receipt.tool, "target-read");
    assert.equal(outcome.receipt.status, "complete");
    assert.deepEqual(outcome.receipt.target, { requirement: "scenes", id: `${FILM}:${SCENE}:against:${BOOK}:${chapter.id}` });
    const page = outcome.result as ArkeTargetReadPage;
    assert.equal(page.complete, true);
    assert.deepEqual(page.items, [
      { kind: "counts", scene: { productionId: FILM, sceneId: SCENE, title: scene.title, blocks: 3, added: 1 },
        chapter: { productionId: BOOK, chapterId: chapter.id, title: chapter.title },
        bookLines: 4, found: 1, changed: 1, missing: 2, reportedTalk: 1 },
      // Found lines are counted, not listed: the script read shows where they are.
      { kind: "book-line", status: "missing", number: 2, text: "You’re up early — again.", paragraph: 3, context: "“You’re up early — again.”", after: "blk_morning", before: "blk_sleep" },
      { kind: "book-line", status: "changed", number: 3, text: "I could not sleep. The boat goes at six and the tide will not wait for anybody, least of all me.", paragraph: 4,
        context: "“I could not sleep. The boat goes at six and the tide will not wait for anybody, least of all me.”", blockId: "blk_sleep", share: .72 },
      { kind: "book-line", status: "missing", number: 4, text: "Then go.", paragraph: 6, context: "“Then go.”", after: "blk_sleep", before: null },
      { kind: "reported-talk", paragraph: 5, sentence: "They talked about the harbour until the light came, and she asked whether the old pier would stand." },
    ]);
    // The tool tells Arke what it is for and how loosely it matches.
    const tool = TARGET_READ_TOOLS.find((one) => one.name === "get_script_against_chapter")!;
    assert.deepEqual(tool.inputSchema.required, ["productionId", "sceneId", "chapter"]);
    assert.match(tool.description, /A scene does not record its chapter: name it in chapter, by the book's productionId and its chapterId/);
    assert.match(tool.description, /case, punctuation, curly quotes and dashes are ignored, and a line of six words or more is changed when about 70% of its four-word runs are in the script/);
    assert.match(tool.description, /screen-dialogue/);
  });

  it("pages a long measure inside the size budget, losing nothing, fenced on the script and the chapter between pages", async () => {
    // Every line missing: a chapter of three hundred long paragraphs, each quoting one long line.
    const long = Array.from({ length: 300 }, (_, n) => `${"The tide came in over the stones and went out again. ".repeat(6)}“Line ${n}: ${"keep the lamp lit until the boats are home, ".repeat(36)}”`).join("\n\n");
    const { read, scene, bundle } = await setUp(long);
    const pages: ArkeTargetReadPage[] = [];
    let cursor: string | null = null;
    do {
      const page = (await read({ limit: 20, ...(cursor ? { cursor } : {}) })).result as ArkeTargetReadPage;
      const size = JSON.stringify({ items: page.items }, null, 2).length;
      assert.ok(size <= TARGET_READ_PAGE_CHARS, `page ${pages.length + 1} was ${size} characters`);
      pages.push(page);
      cursor = page.nextCursor;
    } while (cursor);
    assert.ok(pages.some((page) => page.items.length < 20 && page.nextCursor !== null), "the budget, not the limit, ended a page");
    const items = pages.flatMap((page) => page.items) as Array<{ kind: string; number?: number }>;
    assert.equal(items.length, 301);
    assert.deepEqual(items.slice(1).map((item) => item.number), Array.from({ length: 300 }, (_, n) => n + 1), "every line once, in order");

    const first = (await read({ limit: 1 })).result as ArkeTargetReadPage;
    scene.script!.blocks[0]!.text = "Changed between pages.";
    await assert.rejects(read({ cursor: first.nextCursor }), /changed while it was being read/);
    const again = (await read({ limit: 1 })).result as ArkeTargetReadPage;
    bundle.productions.find((production) => production.meta.id === BOOK)!.chapters[0]!.hash = "sha256:changed";
    await assert.rejects(read({ cursor: again.nextCursor }), /changed while it was being read/);
  });

  it("refuses a chapter it cannot name or read, and finds nothing for a scene or a chapter that is not there", async () => {
    const { read } = await setUp();
    for (const chapter of [undefined, "neap", { productionId: BOOK }, { productionId: BOOK, chapterId: "" }, { productionId: BOOK, chapterId: "neap", section: "beats" }]) {
      await assert.rejects(read({ chapter }), /chapter must name the chapter, by the book's production and its own id/, JSON.stringify(chapter));
    }
    await assert.rejects(read({ section: "beats" }), /unexpected argument: section/);
    assert.equal((await read({ sceneId: "sc_99" })).receipt.status, "empty");
    assert.equal((await read({ chapter: { productionId: BOOK, chapterId: "no-such-chapter" } })).receipt.status, "empty");
    assert.equal((await read({ chapter: { productionId: FILM, chapterId: "neap" } })).receipt.status, "empty", "a chapter of another production is not this one");
    await assert.rejects((await setUp(null)).read({}), /The chapter's prose could not be read/);
    await assert.rejects((await setUp(CHAPTER, { withBody: false })).read({}), /The chapter's prose could not be read/);
  });

  it("is checked against the same fence when a card cites it, and goes stale when the script or the chapter changes", async () => {
    // A card citing a read whose fence nothing could check was refused as no longer current with
    // nothing changed (0.5.140, the boards read); so this one is re-observed from the bundle.
    const store = await WorldStore.open(await makeTempWorld(), { clock: () => "2026-12-07T12:00:00.000Z" });
    closeOnCleanup(() => store.close());
    const lease = new QueryLeaseRegistry(() => WORLD_ID).mint({ worldId: WORLD_ID, conversationId: newId("cv"), runId: newId("run") });
    const chapter = store.getBundle().productions.find((production) => production.meta.id === BOOK)!.chapters[0]!;
    const read = (await new WorldChatTargetReads({ getChapterBody: async () => CHAPTER })
      .call(lease, store.getBundle(), "get_script_against_chapter", { productionId: FILM, sceneId: SCENE, chapter: { productionId: BOOK, chapterId: chapter.id } })).result;
    const now = currentWorldObservation(store, read.target.requirement, read.target.id);
    assert.deepEqual(now, { target: read.target.id, fence: read.observedRevisionOrDigest });
    assert.notEqual(now!.fence, currentWorldObservation(store, "scenes", `${FILM}:${SCENE}:script`)!.fence, "it never stands for the script's own read");

    const changed = (edit: (bundle: WorldBundle) => void) => {
      const bundle = structuredClone(store.getBundle());
      edit(bundle);
      const projected = Object.create(store) as WorldStore;
      projected.getBundle = () => bundle;
      return currentWorldObservation(projected, read.target.requirement, read.target.id)!.fence;
    };
    assert.notEqual(changed((bundle) => {
      bundle.productions.find((production) => production.meta.id === FILM)!.scenes.find((scene) => scene.id === SCENE)!.script = { blocks: BLOCKS };
    }), read.observedRevisionOrDigest, "a changed script");
    assert.notEqual(changed((bundle) => { bundle.productions.find((production) => production.meta.id === BOOK)!.chapters[0]!.hash = "sha256:changed"; }),
      read.observedRevisionOrDigest, "a changed chapter");
  });
});
