import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { EpisodeSchema, SceneRecordSchema, dramaSourceSnapshotPath, type ClientMessage } from "@arke-studio/contracts";
import type { CommitFileInput } from "../world/commit.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { JsonFile, sha256 } from "../world/text-files.js";
import { openChapter } from "./ops.js";

type KeepSource = Extract<ClientMessage, { kind: "keep-screen-source" }>;

/** Acknowledges only the revision the author saw. The chapter and the adapted words are untouched. */
export async function keepScreenSource(store: WorldStore, input: KeepSource): Promise<void> {
  await store.gateOp(async () => {
    const world = store.getBundle();
    const production = world.productions.find(p => p.meta.id === input.productionId);
    const story = world.productions.find(p => p.meta.id === input.storyId);
    if (world.meta.worldId !== input.worldId || production?.adaptation?.source.productionId !== input.storyId ||
        !story?.chapters.some(c => c.id === input.chapterId && !c.retired)) {
      throw new Error("The adaptation's source is no longer available.");
    }
    const target = input.target;
    const episode = "episodeId" in target;
    const id = episode ? target.episodeId : target.sceneId;
    const stem = episode ? production.episodeFiles[target.episodeId] : production.sceneFiles[target.sceneId];
    if (!stem) throw new Error("The adapted episode or scene no longer exists.");
    const path = `productions/${production.meta.id}/${episode ? "episodes" : "scenes"}/${stem}.json`;
    const read = (file: string) => readFile(toExtendedLength(join(store.dir, fromPortable(file))), "utf8");
    const raw = await read(path);
    const doc = JsonFile.parse(raw);
    const record = episode ? EpisodeSchema.parse(doc.value) : SceneRecordSchema.parse(doc.value);
    if (record.id !== id || record.version !== input.expectedVersion ||
        !record.source?.some(pin => pin.chapter === input.chapterId && pin.hash === input.previousHash)) {
      throw new Error("The adaptation changed. Open the comparison again.");
    }
    const chapter = await openChapter(store, input.storyId, input.chapterId, { canonicalId: true });
    if (chapter.bodyHash !== input.reviewedHash || chapter.bodyHash === input.previousHash) {
      throw new Error("The source changed. Open the comparison again.");
    }
    const snapshot = dramaSourceSnapshotPath(production.meta.id, chapter.bodyHash);
    const retained = await read(snapshot).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (retained !== null && retained !== chapter.body) throw new Error("The saved source snapshot does not match this chapter.");
    doc.set({ source: record.source.map(pin => pin.chapter === input.chapterId && pin.hash === input.previousHash
      ? { ...pin, hash: chapter.bodyHash, version: chapter.version } : pin) });
    const files: CommitFileInput[] = [{ path, action: "replace", baseHash: sha256(raw), content: doc.serialize() }];
    if (retained === null) files.push({ path: snapshot, action: "create", baseHash: null, content: chapter.body });
    await store.commitUnserialised({ kind: episode ? "episode-edit" : "scene-command", source: "keep-screen-source", requestId: input.requestId, files });
  });
}
