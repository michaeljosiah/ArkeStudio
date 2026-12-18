import { basename, extname } from "node:path";
import type { ExtensionReply, FormatCommand, FormatPreview } from "@arke-studio/contracts";
import type { ImportFileSpace } from "../storage/import-files.js";
import type { WorldStore } from "../world/store.js";
import { prepareOutline, readingCopy } from "./format-documents.js";
import { inspectPcm } from "./pcm.js";
import type { ExtensionRegistry } from "./registry.js";
import { writeTransfer } from "./transfer.js";

export interface FormatDialogs {
  ready(): boolean;
  pick(extension: "wav" | "json"): Promise<string | undefined>;
  confirm(action: string, message: string, detail: string): Promise<boolean>;
}

interface Host extends FormatDialogs {
  store: WorldStore;
  registry: ExtensionRegistry;
  space?: ImportFileSpace;
  saved(): Promise<void>;
  append(commit: () => Promise<{ created: string[] }>): Promise<number>;
}

interface Session {
  request: string;
  abort: AbortController;
  bytes: number;
  accept?: () => Promise<ExtensionReply>;
  expiry?: ReturnType<typeof setTimeout>;
}
const cancelled = { status: "cancelled" } as const;
const stale = { status: "failed", reason: "The source, world or pack changed. Preview it again." } as const;

// The preview lives only in this desktop session. Keep the path, store and
// revision together and consume the approval once, even on a double press.
export class FormatTransfers {
  private active?: Session;

  async handle(command: FormatCommand, host: Host): Promise<ExtensionReply> {
    if (command.kind !== "preview-format") {
      const task = this.active;
      if (!task || task.request !== command.request) return stale;
      if (command.kind === "format-progress") return { status: "format-progress", bytes: task.bytes };
      if (command.kind === "cancel-format") {
        task.abort.abort();
        return cancelled;
      }
      const accept = task.accept;
      if (!accept) return stale;
      delete task.accept;
      clearTimeout(task.expiry);
      try { return await accept(); }
      catch { return task.abort.signal.aborted ? cancelled : { status: "failed",
        reason: "Could not finish. Check for changes and free space, then preview again." }; }
      finally { task.abort.abort(); }
    }
    if (this.active) return { status: "failed", reason: "Finish or cancel the current file preview first." };
    const { request, id, revision, worldId, productionId, format, chapters } = command;
    const { registry, store } = host;
    if (!host.ready() || !store.canWrite() || store.worldId !== worldId) return stale;
    const task: Session = { request, abort: new AbortController(), bytes: 0 };
    this.active = task;
    const signal = AbortSignal.any([task.abort.signal, store.closingSignal]);
    const unsubscribe = registry.subscribe(() => task.abort.abort());
    signal.addEventListener("abort", () => {
      unsubscribe();
      clearTimeout(task.expiry);
      if (this.active === task) this.active = undefined;
    }, { once: true });
    const ready = () => !signal.aborted && host.ready() && store.canWrite();
    let reason = "Check the selected file or saved chapters and try again.";
    try {
      await host.saved();
      const item = await registry.readFormat(id, revision, format);
      if (!item || !ready() || !store.getBundle().productions.some(p => p.meta.id === productionId)) return stale;
      const current = async () => ready() &&
        (await registry.readFormat(id, revision, format))?.digest === item.digest && ready();
      const source = id + "/" + format + "@" + item.version;
      const options = { signal, productionId, space: host.space, progress: (bytes: number) => { task.bytes = bytes; } };
      const preview: FormatPreview = { status: "format-preview", action: "Save copy", summary: "" };
      let run: () => Promise<string>;
      if (item.target === "html-reading-v1") {
        const copy = readingCopy(store, productionId, chapters, signal);
        preview.summary = "Save as static HTML in exports/\n" + copy.titles.join("\n");
        run = async () => {
          const result = await writeTransfer(store, { ...options, format: "html", limit: 32 * 1024 * 1024,
            current: async () => await copy.current() && current() }, copy.render());
          return "Saved " + result.output;
        };
      } else {
        if (chapters.length) return stale;
        const ext = item.target === "outline-json-v1" ? "json" : "wav";
        const path = await host.pick(ext);
        if (!path || !ready()) return cancelled;
        if (extname(path).toLowerCase() !== "." + ext) return stale;
        if (item.target === "outline-json-v1") {
          reason = "Choose a UTF-8 JSON outline up to 256 KiB with 1–32 title and body pairs.";
          const plan = await prepareOutline(store, productionId, path, source, signal);
          preview.drafts = plan.chapters;
          preview.action = "Add drafts";
          preview.summary = "Append " + plan.chapters.length + " new drafts from " + plan.name;
          run = async () => {
            const count = await host.append(async () => {
              if (!await current()) throw new Error("Pack changed.");
              return plan.commit(() => store.now(), ready);
            });
            return "Added " + count + " drafts.";
          };
        } else {
          reason = "Choose a 16-bit mono or stereo PCM WAV with a 44-byte header, up to 512 MiB.";
          const pcm = await inspectPcm(path);
          const { frames, rate, channels } = pcm.facts;
          const length = 44 + Math.min(frames, 2 * rate) * channels * 2;
          const sample = Buffer.alloc(length);
          let offset = 0;
          for await (const block of pcm.transform(item.gain, signal)) {
            offset += block.copy(sample, offset);
            if (offset === length) break;
          }
          sample.writeUInt32LE(length - 8, 4);
          sample.writeUInt32LE(length - 44, 40);
          preview.audio = sample.toString("base64");
          preview.summary = "Save a WAV copy in exports/ · gain ×" + item.gain + "\n" +
            basename(path) + " · " + rate + " Hz · " + (frames / rate).toFixed(2) + " s";
          run = async () => {
            const result = await writeTransfer(store, { ...options, format: "wav", limit: pcm.size,
              current: async () => await pcm.current() && current() }, pcm.transform(item.gain, signal));
            return "Saved " + result.output;
          };
        }
      }
      if (!await current()) return stale;
      task.accept = async () => {
        if (!await current()) return stale;
        if (!await host.confirm(preview.action, "Continue in " + productionId + "?",
          source + "\n" + preview.summary)) return cancelled;
        if (!await current()) return stale;
        return { status: "format-done", message: await run() };
      };
      task.expiry = setTimeout(() => task.abort.abort(), 5 * 60_000);
      task.expiry.unref();
      return structuredClone(preview);
    } catch { return signal.aborted ? cancelled : { status: "failed", reason }; }
    finally { if (!task.accept) task.abort.abort(); }
  }
}
