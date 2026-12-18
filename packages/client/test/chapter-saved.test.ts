import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { nextChapterSave, type ChapterSaved } from "../src/lib/chapter-saved.js";

const subject = { worldId: "world", productionId: "story", chapterId: "river", file: "01-river", hash: "original" };
function saved(requestId: string) {
  return { type: "chapter.save-result" as const, at: new Date().toISOString(), requestId, worldId: "world",
    productionId: "story", chapterFile: "01-river", disposition: "saved" as const, hash: "revision-" + requestId };
}

it("ignores refused, unchanged, incomplete, unrelated and cancelled acknowledgements", async () => {
  const events: ChapterSaved[] = [];
  const watch = nextChapterSave(subject, event => events.push(event), 2);
  watch.accept({ ...saved("1"), disposition: "refused" }, "1");
  watch.accept({ ...saved("2"), hash: subject.hash }, "2");
  watch.accept({ ...saved("3"), hash: undefined }, "3");
  watch.accept({ ...saved("4"), worldId: "other" }, "4");
  watch.accept(saved("5"), "different");
  await wait(20);
  watch.accept(saved("6"), "6");
  watch.cancel();
  await wait(20);
  assert.deepEqual(events, []);
});

it("keeps the watch armed across a newer edit and waits for its saved revision", async () => {
  const events: ChapterSaved[] = [];
  const watch = nextChapterSave(subject, event => events.push(event), 2);
  watch.accept(saved("first"), "first");
  watch.ready(null);
  await wait(20);
  watch.accept(saved("next"), "next");
  watch.ready("revision-first");
  await wait(20);
  assert.equal(events.length, 0);
  watch.ready("revision-next");
  assert.deepEqual(events.map(event => event.eventId), ["next"]);
});

it("coalesces saves to one event, ignores duplicates and closes before the callback can recurse", async () => {
  const events: ChapterSaved[] = [];
  const watch = nextChapterSave(subject, event => {
    events.push(event);
    watch.accept(saved("recursive"), "recursive");
  }, 5);
  for (const id of ["1", "2", "2", "3", "1"]) watch.accept(saved(id), id);
  watch.ready("revision-3");
  await wait(30);
  assert.deepEqual(events, [{ type: "chapter.saved", eventId: "3", origin: "editor",
    chapterId: "river", revision: "revision-3" }]);
});
