import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { sha256Hex, ulid, UlidSchema, Sha256Schema, type Job, type ListeningCommand,
  type ListeningProgress } from "@arke-studio/contracts";
import { openChapter } from "../productions/ops.js";
import { audiobookListening } from "../productions/audiobook-listening.js";
import { atomicWriteFile, serializeFileMutation } from "../world/atomic.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import type { WorldStore } from "../world/store.js";
import type { ExtensionRegistry } from "./registry.js";

// Local checkpoints deliberately contain neither voice approvals nor manuscript text.
const Checkpoint = z.object({
  run: UlidSchema, source: Sha256Schema, digest: z.string().regex(/^[0-9a-f]{64}$/), revision: z.string().uuid(),
  phase: z.enum(["reviewed", "waiting", "listenable", "exporting", "completed", "cancelled"]),
  audio: z.string().optional(),
  delivery: UlidSchema.optional(),
}).strict();
type Checkpoint = z.infer<typeof Checkpoint>;

export interface ListeningHost {
  root: string;
  ffmpeg?: import("../takes/export.js").FfmpegRunner;
  registry: ExtensionRegistry;
  current(): boolean;
  jobs(): readonly Pick<Job, "worldId" | "status" | "params">[];
  recording(): boolean;
  exporting(id: string): boolean;
  narrate(): Promise<void>;
  deliver(id: string): Promise<void>;
  cancelExport(id: string): void;
}

// Bridge the short interval before the native job/export registers are populated.
const starting = new Set<string>();
function start(file: string, operation: () => Promise<void>) {
  starting.add(file);
  void operation().catch(() => undefined).finally(() => starting.delete(file));
}

async function read(path: string) {
  try { return Checkpoint.parse(JSON.parse(await readFile(path, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

async function delivered(store: WorldStore, command: ListeningCommand, id: string) {
  const dir = "exports/audiobook-" + command.productionId + "-chapters-" + id;
  try {
    const path = await containedWorldFilePath(store.dir, dir + "/manifest.json");
    const report = JSON.parse(await readFile(path, "utf8"));
    if (report.kind !== "audiobook-chapters" || report.provenance?.exportId !== id ||
        report.productionId !== command.productionId || report.scope?.kind !== "chapter" ||
        report.scope.chapterId !== command.chapterId || report.chapterIds?.length !== 1 ||
        report.chapterIds[0] !== command.chapterId || !report.files?.length) throw new Error("Invalid delivery.");
    return dir;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

export async function listeningCopy(store: WorldStore, command: ListeningCommand, host: ListeningHost): Promise<ListeningProgress> {
  const { worldId, productionId, chapterId, id, workflow, revision, action } = command;
  if (worldId !== store.worldId) throw new Error("Reopen the original world.");
  const key = sha256Hex(JSON.stringify([worldId, productionId, chapterId, id, workflow]));
  const file = join(host.root, "extension-runs", key + ".json");
  return serializeFileMutation(file, async (): Promise<ListeningProgress> => {
    await store.assertOwnership();
    const pack = await host.registry.enabledPack(id, revision);
    if (!pack?.manifest.contributes.workflows?.some(item => item.id === workflow)) throw new Error("Enable the workflow pack.");
    const epoch = host.registry.snapshot().revision;
    const chapter = await openChapter(store, productionId, chapterId, { canonicalId: true });
    const current = () => host.current() && !store.closingSignal.aborted &&
      host.registry.snapshot().revision === epoch && store.getBundle().productions
        .find(item => item.meta.id === productionId)?.chapters.some(item => item.id === chapterId && item.hash === chapter.hash);
    if (!current() || !chapter.body.trim() || command.hash !== chapter.hash) throw new Error("Save the chapter and refresh.");
    const saved = await read(file);
    const progress = (phase: ListeningProgress["phase"], detail: string): ListeningProgress =>
      ({ status: "listening-copy", phase, detail, ...(saved ? { run: saved.run } : {}) });
    const write = async (state: Checkpoint) => {
      if (!current()) throw new Error("The world or pack changed.");
      await atomicWriteFile(file, JSON.stringify(Checkpoint.parse(state)));
    };
    if (action !== "inspect" && saved?.run !== command.run) throw new Error("Refresh this run.");
    const summary = chapter.title + " · v" + chapter.version + " · " + chapter.body.trim().split(/\s+/u).length + " words";
    const stale = saved && (saved.source !== chapter.hash || saved.digest !== pack.digest || saved.revision !== revision);
    const exportId = "ab_" + (saved?.delivery ?? saved?.run);
    if (saved && host.exporting(exportId)) {
      if (action === "cancel") {
        host.cancelExport(exportId);
        await write({ ...saved, phase: "cancelled" });
        return progress("cancelled", "Cancellation requested. Check Activity for any completed delivery.");
      }
      return progress("exporting", "Follow Chapter files in Activity.");
    }
    if (starting.has(file) && saved?.phase === "exporting") return progress("exporting", "Check Activity, then resume.");
    if (action === "review" && (!saved || stale || saved.phase === "cancelled" || saved.phase === "completed")) {
      const run = ulid();
      await write({ run, digest: pack.digest, revision, source: chapter.hash, phase: "reviewed" });
      return { ...progress("reviewed", summary), run };
    }
    if (!saved) return progress("ready", summary);
    if (stale) return progress("stale", "The saved chapter or pack changed. Review again. " + summary);
    if (saved.phase === "cancelled") return progress("cancelled", "Kept existing takes and costs. " + summary);
    if (saved.phase === "exporting" || saved.phase === "completed") {
      // A crash after atomic publication but before the checkpoint must never repeat the export.
      const output = await delivered(store, command, exportId);
      if (output) {
        if (saved.phase !== "completed") await write({ ...saved, phase: "completed" });
        return { ...progress("completed", "Chapter files ready."), output };
      }
      if (saved.phase === "completed") return progress("stale", "Delivery moved. Review before creating a new copy.");
    }
    if (action === "cancel") {
      await write({ ...saved, phase: "cancelled" });
      return progress("cancelled", "Stopped this workflow. Manage any submitted narration in Activity.");
    }

    const jobs = host.jobs().filter(job => job.worldId === worldId && job.params["purpose"] === "audiobook" &&
      job.params["productionId"] === productionId && job.params["chapterId"] === chapterId && job.params["hear"] !== true);
    if (jobs.some(job => job.status === "needs-reconciliation" || job.status === "submitting")) {
      return progress("uncertain", "Check the submission in Activity before continuing. Nothing was retried.");
    }
    if (starting.has(file) || host.recording() || jobs.some(job => job.status === "running" || job.status === "queued")) {
      return progress("working", "Narration in progress. Check Activity, then resume.");
    }
    const scope = { kind: "chapter" as const, chapterId };
    const listening = await audiobookListening(store, productionId, { scope, ffmpeg: host.ffmpeg });
    if (!current()) throw new Error("The chapter or pack changed during the audio check.");
    const audio = listening.chapters.find(item => item.chapterId === chapterId && item.state === "read");
    if (!audio) {
      if (action === "narrate" && saved.phase === "reviewed") {
        // Only this explicit press invokes Studio's ordinary read command. Its price, clone
        // permission and durable part recovery remain entirely with the audiobook service.
        await write({ ...saved, phase: "waiting", audio: undefined });
        if (!current() || host.recording()) throw new Error("Check Activity.");
        start(file, () => host.narrate());
        return progress("waiting", "Answer the narration prompt in the chapter. Resume to check saved takes.");
      }
      if (saved.phase === "reviewed") return progress("reviewed", summary);
      if (action !== "inspect") return progress("waiting", "Check Activity and resume before retrying.");
      await write({ ...saved, audio: undefined, phase: "reviewed" });
      return progress("reviewed", "No complete audio yet. Check the voice, price and Activity before requesting narration.");
    }
    const fingerprint = sha256Hex(JSON.stringify(audio));
    if (saved.phase === "exporting") {
      // The prior attempt is no longer running and has no published manifest. Its exclusive
      // staging directory may still exist. Leave it intact and reserve a fresh attempt ID.
      await write({ ...saved, delivery: ulid(), audio: fingerprint, phase: "listenable" });
      return progress("listenable", "No delivery yet. Check Activity and the audio tools before retrying.");
    }
    if (saved.audio !== fingerprint) {
      await write({ ...saved, audio: fingerprint, phase: "listenable" });
      return progress("listenable", "Listen to the current takes before exporting.");
    }
    if (action === "export" && saved.phase === "listenable") {
      await write({ ...saved, phase: "exporting" });
      if (!current()) throw new Error("The source changed.");
      start(file, () => host.deliver(exportId));
      return progress("exporting", "Preparing MP3 chapter files. Check Activity for progress.");
    }
    return progress("listenable", "Ready to export the current takes.");
  });
}
