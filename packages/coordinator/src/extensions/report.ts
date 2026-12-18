import type { ReportCommand } from "@arke-studio/contracts";
import { openChapter } from "../productions/ops.js";

// The desktop supplies offsets, never the source text or a path. Bind the read
// to this open store so closing and reopening the same world also revokes it.
export function capturePassage(store: Parameters<typeof openChapter>[0], command: ReportCommand, current: () => boolean) {
  const { worldId, productionId, chapterId, hash, start, end } = command;
  return async () => {
    if (!current() || worldId !== store.worldId || start < 0 || end <= start || end - start > 32768) return null;
    const chapter = await openChapter(store, productionId, chapterId, { canonicalId: true }).catch(() => null);
    if (!chapter || !current() || chapter.hash !== hash) return null;
    // Browser textareas expose LF and UTF-16 offsets on every platform.
    const body = chapter.body.replace(/\r\n?/g, "\n");
    if (command.slot === "production" && (start !== 0 || end !== body.length)) return null;
    const text = body.slice(start, end);
    if (end > body.length || !text.trim() || Buffer.byteLength(text) > 32768 || Buffer.from(text).toString() !== text) return null;
    return text;
  };
}
