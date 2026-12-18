import { lstat, open, realpath } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { z } from "zod";
import { countWords, productionShape, type ManuscriptRead } from "@arke-studio/contracts";
import { importManuscript } from "../productions/manuscript.js";
import { readStableBytes } from "../world/reference-files.js";
import { MarkdownFile, sha256 } from "../world/text-files.js";
import { toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { CHUNK_BYTES } from "./transfer.js";

async function readText(path: string, limit: number, signal: AbortSignal) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > limit) throw new Error("Choose a smaller regular file.");
  const file = await open(path, "r");
  try {
    const current = await file.stat();
    if (current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size)
      throw new Error("File changed.");
    const bytes = await readStableBytes(file, current, signal);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } finally { await file.close(); }
}

const outline = z.object({
  chapters: z.array(z.object({
    title: z.string().trim().min(1).max(120).regex(/^[^\p{Cc}\p{Cf}]+$/u),
    body: z.string().trim().min(1).max(16000).regex(/^(?:[^\p{Cc}]|[\n\t])*$/u),
  }).strict()).min(1).max(32),
}).strict();

function production(store: WorldStore, id: string) {
  const found = store.getBundle().productions.find(p => p.meta.id === id);
  if (!found || !productionShape(found.meta).hasChapters) throw new Error("Choose a production with chapters.");
  return found;
}

function importBase(store: WorldStore, id: string) {
  const story = production(store, id);
  return sha256(JSON.stringify([story.meta, story.chapters.map(c => [c.file, c.hash]),
    store.getBundle().proposals.flatMap(p => p.proposal.targets.map(t => t.path))]));
}

// Preview and commit the very same drafts. The store checks the reviewed base
// after a fresh scan inside its serialised commit, including staged claims.
export async function prepareOutline(store: WorldStore, id: string, path: string, source: string, signal: AbortSignal) {
  const base = importBase(store, id);
  const raw = await readText(path, 256 * 1024, signal);
  const input = outline.parse(JSON.parse(raw.replace(/^\uFEFF/, "")));
  const chapters = input.chapters.map(({ title, body }) => {
    if (/\p{Cs}/u.test(title) || /\p{Cs}/u.test(body)) throw new Error("Invalid Unicode.");
    return { title, body, words: countWords(body) };
  });
  const name = basename(path).replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 120);
  const read: Extract<ManuscriptRead, { ok: true }> = {
    ok: true, fileName: name + " · " + source + " · " + sha256(raw), chapters,
    words: chapters.reduce((sum, c) => sum + c.words, 0), headingLevel: null, leftOut: 0, levels: [], notes: 0, links: 0,
  };
  return {
    name, chapters: structuredClone(chapters),
    async commit(now: () => string, current: () => boolean) {
      if (await readText(path, 256 * 1024, signal) !== raw) throw new Error("Outline changed.");
      return importManuscript(store, id, read, now, () => {
        signal.throwIfAborted();
        return current() && importBase(store, id) === base ? null : "The import changed. Preview it again.";
      });
    },
  };
}

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export async function verifiedChapter(store: WorldStore, id: string, chapter: { file: string; hash?: string }, signal: AbortSignal) {
  const root = toExtendedLength(store.dir);
  const path = join(root, "productions", id, "chapters", chapter.file + ".md");
  if (relative(await realpath(root), await realpath(path)) !== relative(root, path)) throw new Error("Linked chapter.");
  const raw = await readText(path, 1024 * 1024, signal);
  if (sha256(raw) !== chapter.hash) throw new Error("The chapter changed.");
  return raw;
}

export function readingCopy(store: WorldStore, id: string, selected: { id: string; hash: string }[], signal: AbortSignal) {
  const story = production(store, id);
  const chapters = story.chapters.filter(c => !c.retired && selected.some(s => c.id === s.id && c.hash === s.hash));
  if (!chapters.length || chapters.length !== selected.length || new Set(chapters.map(c => c.id)).size !== selected.length)
    throw new Error("Select current chapters once.");
  async function* render() {
    yield Buffer.from(`<!doctype html><html lang="und"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'"><title>Reading copy</title><body>`);
    for (const chapter of chapters) {
      const doc = MarkdownFile.parse(await verifiedChapter(store, id, chapter, signal));
      if (doc.data["id"] !== chapter.id) throw new Error("Chapter identity changed.");
      const bytes = Buffer.from("<h1>" + escape(chapter.title) + "</h1><pre>\n" + escape(doc.body) + "</pre>\n");
      for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) yield bytes.subarray(offset, offset + CHUNK_BYTES);
    }
    yield Buffer.from("</body></html>\n");
  }
  return {
    titles: chapters.map(c => c.title), render,
    async current() {
      for (const chapter of chapters) await verifiedChapter(store, id, chapter, signal);
      return true;
    },
  };
}
