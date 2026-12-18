import type { ExtensionReply, WritingCommand, WritingProgress } from "@arke-studio/contracts";
import { pairingCode, type pairWriter } from "../harness/writing-wire.js";
import { openChapter } from "../productions/ops.js";
import type { WorldStore } from "../world/store.js";
import type { ExtensionRegistry } from "./registry.js";

export interface WritingDialogs {
  ready(): boolean;
  readToken(): string;
  confirm(action: string, message: string, detail: string): Promise<boolean>;
}
interface Session {
  key: string;
  wire: Awaited<ReturnType<typeof pairWriter>>;
  progress: WritingProgress;
  request?: string;
  valid(): boolean;
  release(): void;
  timer: NodeJS.Timeout;
}

const unavailable = "Start the local runtime and pair it again. Check its protocol, model and features.";
const failed = (reason: string): ExtensionReply => ({ status: "failed", reason });
const disconnected: WritingProgress = { status: "writing-bridge", phase: "disconnected" };

// One local connection per desktop. Revocation closes the socket even if the
// renderer is gone or the runtime stops replying. Never log peer-supplied text.
export class WritingBridge {
  private session?: Session;
  private pairing = false;

  constructor(private readonly connect: typeof pairWriter, private readonly deadline = 60_000) {}

  close() {
    const session = this.session;
    this.session = undefined;
    if (!session) return;
    clearTimeout(session.timer);
    session.release();
    session.wire.close(session.request);
  }

  async handle(command: WritingCommand, registry: ExtensionRegistry, store: WorldStore | undefined,
      current: () => boolean, dialogs: WritingDialogs): Promise<ExtensionReply> {
    const { id, revision, runtime, request, source, action } = command;
    const key = id + "/" + runtime + "/" + revision;
    const session = this.session?.key === key ? this.session : undefined;
    if (action === "disconnect" || action === "cancel") {
      if (session && (action === "disconnect" || request && session.request === request)) this.close();
      return disconnected;
    }
    if (action === "status" || action === "poll") {
      if (!session || !session.valid()) return action === "status" ? disconnected : failed(unavailable);
      if (action === "status") return session.wire.open && !session.request ? session.progress : disconnected;
      if (!request || session.request !== request) return failed(unavailable);
      const result = { ...session.progress };
      if (result.phase === "complete") this.close();
      return result;
    }

    const pack = await registry.enabledPack(id, revision);
    const descriptor = pack?.manifest.contributes.writing;
    if (!descriptor || descriptor.id !== runtime || !dialogs.ready()) return failed(unavailable);
    const epoch = registry.snapshot().revision;
    const active = () => dialogs.ready() && registry.snapshot().revision === epoch;
    if (action === "pair") {
      if (this.pairing) return failed("Pairing already in progress.");
      this.pairing = true;
      try {
        if (!await dialogs.confirm("Pair", "Pair a local writing runtime?",
          id + "/" + runtime + " · " + descriptor.model +
          "\nUse the pairing code on your clipboard to contact the local app. This replaces any previous connection. Only pair software you trust.")) {
          return { status: "cancelled" };
        }
        if (!active()) return failed(unavailable);
        const code = pairingCode(dialogs.readToken());
        if (!code) return failed("Copy the new arke-writing-v1 pairing code, then pair again.");
        this.close();
        const wire = await this.connect(descriptor, code);
        if (!active()) { wire.close(); return failed(unavailable); }
        this.session = { key, wire, progress: { status: "writing-bridge", phase: "paired" }, valid: dialogs.ready,
          release: registry.subscribe(() => this.close()), timer: setTimeout(() => this.close(), 300_000) };
        return this.session.progress;
      } catch { return failed(unavailable); }
      finally { this.pairing = false; }
    }

    if (!session || session !== this.session || session.request || !session.wire.open ||
        !request || !source || !store || store.worldId !== source.worldId) return failed(unavailable);
    const valid = () => current() && !store.closingSignal.aborted && dialogs.ready() &&
      store.getBundle().productions.find(row => row.meta.id === source.productionId)?.chapters
        .some(row => row.id === source.chapterId && row.hash === source.hash) === true;
    const capture = async () => {
      const chapter = await openChapter(store, source.productionId, source.chapterId, { canonicalId: true });
      if (!valid() || chapter.hash !== source.hash || !chapter.body.trim() || Buffer.byteLength(chapter.body) > 32768) {
        throw new Error("Chapter unavailable.");
      }
      return chapter;
    };
    // Closing the editor during a native confirmation must invalidate the pending request too.
    session.request = request;
    try {
      const chapter = await capture().catch(() => null);
      if (!chapter) return failed("Save a chapter up to 32 KiB before requesting a review.");
      if (session !== this.session) return failed(unavailable);
      if (!await dialogs.confirm("Send chapter", "Send “" + chapter.title + "” for review?",
        id + "/" + runtime + " · " + descriptor.model + "\nOne read of this saved chapter. The runtime is an independent app and may retain what it receives. No Studio tools for edits or spending.")) {
        return { status: "cancelled" };
      }
      if (!valid() || session !== this.session || !session.wire.open) return failed(unavailable);
      session.progress = { status: "writing-bridge", phase: "reviewing", text: "" };
    } finally {
      if (session.progress.phase === "paired") delete session.request;
    }
    session.valid = valid;
    clearTimeout(session.timer);
    const detach = session.release;
    const monitor = setInterval(() => { if (!valid() && this.session === session) this.close(); }, 250);
    session.release = () => { clearInterval(monitor); detach(); };
    session.timer = setTimeout(() => this.close(), this.deadline);
    void session.wire.review(request, async () => (await capture()).body,
      () => this.session === session && valid(), session.progress).catch(() => {
        if (this.session === session) this.close();
      });
    return { ...session.progress };
  }
}
