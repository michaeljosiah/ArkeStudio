import type { ChapterSaveResult } from "./store/events.js";

export type ChapterSaved = {
  type: "chapter.saved";
  eventId: string;
  origin: "editor";
  chapterId: string;
  revision: string;
};

// This is local to the editor that issued the save. No listener receives the
// draft, paths, a grant, or a general event bus. A burst has one trailing edge.
export function nextChapterSave(subject: { worldId: string; productionId: string; chapterId: string;
  file: string; hash: string }, deliver: (event: ChapterSaved) => void, delay = 400) {
  let closed = false;
  let latest: ChapterSaved | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let readyHash: string | null = subject.hash;
  function flush() {
    if (closed || timer || !latest || latest.revision !== readyHash) return;
    cancel();
    deliver(latest);
  }
  function ready(hash: string | null) {
    readyHash = hash;
    flush();
  }
  const seen = new Set<string>();
  function cancel() {
    closed = true;
    clearTimeout(timer);
    seen.clear();
  }
  function accept(result: ChapterSaveResult, pendingRequest: string | null) {
    if (closed || result.disposition !== "saved" || !result.hash || result.requestId !== pendingRequest ||
        result.worldId !== subject.worldId || result.productionId !== subject.productionId ||
        result.chapterFile !== subject.file || seen.has(result.requestId)) return;
    if (seen.size === 32) seen.delete(seen.values().next().value!);
    seen.add(result.requestId);
    clearTimeout(timer);
    latest = undefined;
    if (result.hash === subject.hash) return;
    latest = { type: "chapter.saved", origin: "editor", eventId: result.requestId,
      chapterId: subject.chapterId, revision: result.hash };
    timer = setTimeout(() => {
      timer = undefined;
      flush();
    }, delay);
  }
  return { accept, ready, cancel };
}
