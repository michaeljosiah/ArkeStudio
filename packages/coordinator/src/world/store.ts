import { recoverPerformanceStorage } from "../audio/performance-purge.js";
import { recoverTransfers } from "../extensions/transfer.js";
import { discoverConversations, type DiscoveredConversations } from "../world-chat/discover.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  ART_DIRECTION_PATH,
  ArtDirectionRecordSchema,
  BIBLE_PATH,
  WorldAuthoredFieldChangesSchema,
  type Capability,
  type ExternalEdit,
  type WorldAuthoredFieldChanges,
  type WorldBundle,
} from "@arke-studio/contracts";
import { describeCoordinatorError } from "../errors/user-message.js";
import { completesFoundingLook } from "../references/master-look.js";
import { WorldIndex } from "../index-db/world-index.js";
import type { DatabaseCtor } from "../index-db/sqlite.js";
import { restoredSceneContent } from "../productions/scene-record.js";
import { atomicWriteFile, serializeFileMutation } from "./atomic.js";
import { readBible } from "./bible.js";
import { readChanges } from "./change-writer.js";
import {
  CommitPlanError,
  Committer,
  PROSE_STYLE_SCHEMA_VERSION,
  classify,
  type CommitHooks,
  type CommitInput,
  type CommitResult,
  type PendingCommit,
  WORLD_MODELS_SCHEMA_VERSION,
} from "./commit.js";
import { WorldLock, type WorldLockOptions } from "./lock.js";
import { fromPortable, toExtendedLength } from "./paths.js";
import { readWorldMeta, scanWorld, type ScanResult } from "./scan.js";
import { ScanCache } from "./scan-cache.js";
import { JsonFile, MarkdownFile, sha256 } from "./text-files.js";
import { WorldWatcher } from "./watcher.js";

/**
 * An open world (SPEC-002): lock held, incomplete commits recovered, entities scanned,
 * closed-world edits surfaced for explicit reconciliation, and a watcher marking the world
 * stale on out-of-band writes. Every mutation goes through the commit primitive.
 */

const SCAN_STATE_PATH = ".index/scan-state.json";

interface ScanState {
  /** portable path → content hash at last app-owned write/close. */
  manifest: Record<string, string>;
  /** Number of durable change lines reflected by the manifest. */
  changeCount?: number;
}

export interface WorldStoreEvents {
  /**
   * The store refreshed its own scan without anybody being at fault (R-BIBLE-6).
   *
   * The only thing the watcher does now. There used to be an `onStale` beside it — an accusation
   * that something outside the app had written to a gated file, raised as a banner with a Reload
   * button. It could not tell Arke's own writes from anybody else's often enough to be worth
   * keeping: the harness writing a drafted sheet, or a commit whose rescan landed a beat late,
   * both read as "another program wrote to the world folder", and the person was asked to
   * reload over their own work. Detection of edits made while the world was CLOSED is untouched
   * and is where that guarantee actually lives (R-28) — nothing is merged silently there either.
   */
  onAdopted?: () => void;
  onOwnershipLost?: (error: Error) => void;
  onHeartbeatError?: (error: unknown, consecutive: number) => void;
}

/**
 * How far `WorldStore.open` has got (issue 1844): the scan's count while it reads, against how
 * many files the world's last open recorded, then the history and index work after it.
 */
export type WorldStoreOpenProgress = { phase: "reading"; done: number; total?: number } | { phase: "checking" };

/** Checked after a fresh scan and inside the store's mutation queue. Null means still current. */
export type WorldStatePrecondition = () => string | null;

export class WorldStateStaleError extends Error {
  constructor(readonly detail: string) {
    super(detail);
    this.name = "WorldStateStaleError";
  }
}

export class WorldStore {
  private constructor(
    readonly dir: string,
    private readonly lock: WorldLock | null,
    private readonly committer: Committer,
    private scan: ScanResult,
    private externalEdits: ExternalEdit[],
    private scanState: ScanState,
    private readonly events: WorldStoreEvents,
    private readonly clockFn: () => string,
    private readonly scanCache: ScanCache,
  ) {
    this.lockHeld = lock !== null;
    if (lock) lock.onHeartbeatError = events.onHeartbeatError;
    if (lock) lock.onLost = (error) => {
      this.ownershipFailure = error;
      this.lockHeld = false;
      this.closingController.abort(error);
      this.watcher?.stop();
      this.events.onOwnershipLost?.(error);
    };
  }

  private watcher: WorldWatcher | null = null;
  private mutex: Promise<unknown> = Promise.resolve();
  private index: WorldIndex | null = null;
  private verifying = false;
  private verifyAgain = false;
  private closed = false;
  private readonly admittedGate = new AsyncLocalStorage<{ active: boolean; refreshed: boolean }>();
  private lockHeld: boolean;
  private ownershipFailure: Error | null = null;
  private closePromise: Promise<void> | null = null;
  private readonly closingController = new AbortController();
  private readonly activeExports = new Set<Promise<unknown>>();

  static async open(
    dir: string,
    opts: {
      readOnly?: boolean;
      events?: WorldStoreEvents;
      clock?: () => string;
      sqlite?: DatabaseCtor;
      lockOptions?: WorldLockOptions;
      onProgress?: (progress: WorldStoreOpenProgress) => void;
    } = {},
  ): Promise<WorldStore> {
    // Refuse a newer world before even claiming its lock (R-25). world.json is replaced
    // atomically, so an interrupted supported commit leaves readable old or new metadata.
    await readWorldMeta(dir);
    const committer = new Committer(dir, opts.clock, async () => {
      if (!lock) throw new Error("world is read-only");
      await lock.assertOwned();
    });

    /*
     * Ownership first, then recovery.
     *
     * After metadata admission, an interrupted commit must resolve before scanning (R-15), but
     * recovery is not a read: it rolls a `planning` journal back or a `committing` journal forward, renaming live
     * files. Running it before the lock meant a second instance resolved a journal that the
     * world's actual owner was in the middle of writing — the one thing the lock exists to
     * prevent, done by the code that runs before the lock is taken.
     *
     * A read-only open takes no lock, so it never recovers either. It has no claim on the world
     * and renaming live files is not something a read-only consumer may do; the unresolved
     * commit is reported instead, and resolved by whoever opens the world for writing.
     */
    let lock: WorldLock | null = null;
    if (!opts.readOnly) {
      lock = new WorldLock(dir, opts.lockOptions);
      await lock.acquire();
    }

    let store: WorldStore | null = null;
    let pending: PendingCommit[] = [];
    let recoveredPerformances: string[] = [];
    try {
      // Another writer could have advanced the schema while we were acquiring ownership.
      // Recheck before recovery, which can rename live files and remove pending journals.
      if (lock) await readWorldMeta(dir);
      if (opts.readOnly) pending = await committer.pendingRecovery();
      else {
        await committer.recover();
        await lock!.assertOwned();
        recoveredPerformances = await recoverPerformanceStorage(dir);
        await lock!.assertOwned();
        await recoverTransfers(dir);
      }
      // Read before the scan rather than after it, which changes nothing — recovery has already
      // run and the scan writes nothing — and gives the open's progress a total to read against:
      // how many files the world held when it was last opened.
      let scanState = await readScanState(dir);
      // Counted as the scan counts (issue 1888): it leaves out proposals, and a total that kept
      // them was never reached, so the count stood short of it ("4,331 of 4,380") for seconds.
      const lastRead = scanState === null ? 0 : Object.keys(scanState.manifest).filter((path) => !path.startsWith(".proposals/")).length;
      const onProgress = opts.onProgress;
      // One per open store, so its rescans read only what changed (issue 2793).
      const scanCache = new ScanCache();
      const scan = await scanWorld(dir, onProgress === undefined ? { cache: scanCache } : {
        cache: scanCache,
        onProgress: (done) => {
          onProgress({ phase: "reading", done, ...(lastRead > 0 ? { total: lastRead } : {}) });
          // Every record read: what is left (media, history, the change log) is checking, said
          // now rather than after it, when the count had sat at its last figure for seconds.
          if (lastRead > 0 && done === lastRead) onProgress({ phase: "checking" });
        },
      });
      onProgress?.({ phase: "checking" });
      if (pending.length > 0) {
        scan.bundle.problems = [
          ...scan.bundle.problems,
          ...pending.map((p) => ({
            path: `.commit/${p.commitId}.json`,
            message:
              p.phase === "prepared"
                ? "an interrupted commit is unresolved; nothing of it reached the world, and it will be rolled back when this world is opened for writing"
                : "an interrupted commit is unresolved; this world is part-way through it and is not a consistent snapshot until it is opened for writing and the commit completed",
          })),
        ];
      }
      const seedMissingHistory = scanState === null;
      if (!opts.readOnly && scanState === null) scanState = await reconstructScanState(dir, scan);
      else if (scanState !== null) scanState = await advanceCommittedScanState(dir, scanState);
      if (scanState) for (const path of recoveredPerformances) {
        const hash = scan.manifest[path];
        if (hash === undefined) delete scanState.manifest[path];
        else scanState.manifest[path] = hash;
      }
      const externalEdits = opts.readOnly || scanState === null ? [] : detectExternalEdits(scan, scanState);
      store = new WorldStore(
        dir,
        lock,
        committer,
        scan,
        externalEdits,
        scanState ?? { manifest: {} },
        opts.events ?? {},
        opts.clock ?? (() => new Date().toISOString()),
        scanCache,
      );
      if (!opts.readOnly) {
        await store.checkCurrentHistorySnapshots(true, seedMissingHistory);
        await store.adoptBibleIfMoved();
        await store.adoptProseStyleBoundary();
        await store.saveScanState();
        store.startWatcher();
        try {
          store.index = WorldIndex.open(dir, scan.bundle, opts.sqlite);
        } catch {
          store.index = null;
        }
      } else await store.checkCurrentHistorySnapshots();
      return store;
    } catch (err) {
      store?.watcher?.stop();
      try {
        store?.index?.close();
      } catch {
        /* a failed cache open has no cleanup guarantee */
      }
      await lock?.release().catch(() => {});
      throw err;
    }
  }

  /** The derived index, when it opened. Null in read-only mode or after an index failure. */
  getIndex(): WorldIndex | null {
    return this.index;
  }

  /**
   * Run a gate operation that writes inside the world (`.proposals/`): serialised with
   * commits, watcher-suppressed so our own writes never read as external, rescanned after so
   * the bundle stays honest (SPEC-004).
   */
  async gateOp<T>(fn: () => Promise<T>, precondition?: WorldStatePrecondition, options: { finalWrite?: "commit" } = {}): Promise<T> {
    this.assertWritable();
    return this.serialise(async () => {
      // Admission happened before enqueue so work already ahead of close may drain. This second
      // check proves the lock still exists when the callback actually reaches the filesystem.
      await this.verifyOwnership();
      this.watcher?.suppress();
      const admission = { active: true, refreshed: false };
      let succeeded = false;
      try {
        if (precondition) {
          await this.rescan();
          const detail = precondition();
          if (detail) throw new WorldStateStaleError(detail);
        }
        const result = await this.admittedGate.run(admission, fn);
        succeeded = true;
        return result;
      } finally {
        // Async-local context is inherited by timers and detached promises. Revoking the shared
        // token keeps those descendants from borrowing this invocation's close-drain permit.
        admission.active = false;
        // Opt in only when the callback performs no filesystem writes after its final commit.
        // That commit already refreshed the bundle, history checks, index and scan state.
        // Failure or a path that made no commit still needs the normal reconciliation scan.
        if (options.finalWrite !== "commit" || !succeeded || !admission.refreshed) await this.rescan().catch(() => {});
        this.watcher?.unsuppress();
      }
    });
  }

  /**
   * One app-owned filesystem write outside the commit/proposal machinery. Kept separate from
   * gateOp so callers do not imply proposal semantics, but uses the same serialization,
   * watcher ownership and post-write rescan (issue #87).
   */
  async ownedWrite<T>(fn: () => Promise<T>): Promise<T> {
    this.assertWritable();
    return this.serialise(async () => {
      await this.verifyOwnership();
      this.watcher?.suppress();
      try {
        return await fn();
      } finally {
        await this.rescan().catch(() => {});
        this.watcher?.unsuppress();
      }
    });
  }

  /**
   * Read-only capture uses the same ownership/serialization boundary as managed writes.
   * It never edits the world, so suppressing watcher events and rescanning afterward would
   * only lose outside edits and make a cancelled capture wait for another unabortable scan.
   * Watcher work queues normally behind this read; callers must not recursively enter the gate.
   */
  async ownedRead<T>(fn: () => Promise<T>): Promise<T> {
    this.assertWritable();
    return this.serialise(async () => {
      await this.verifyOwnership();
      return fn();
    });
  }

  /** Disposable caches use ownership and serialization, but never rescan authored state. */
  async derivedWrite<T>(fn: () => Promise<T>): Promise<T> {
    this.assertWritable();
    return this.serialise(async () => { await this.verifyOwnership(); return fn(); });
  }

  /**
   * App-owned writes confined to operational paths that the watcher ignores: conversation logs
   * and their repair (`.conversations`), conversation-action tombstones (`.history`). They keep
   * `ownedWrite`'s ownership gate and serialisation, which is why these callers used it, but not
   * its watcher suppression and full rescan. On a large world each rescan cost seconds, and
   * opening one ran four of them for conversation discovery and recovery alone (issue 1840).
   * The one part of the bundle such a write can move, the conversation rows, is read again
   * alone afterwards, so a later snapshot never restores rows from before the repair (codex on
   * PR 1853). Authored files use `ownedWrite`.
   *
   * A callback that discovers the conversations itself passes `rowsFrom`, and its rows are kept
   * rather than discovered a second time under the same gate (issue 2780).
   */
  async operationalWrite<T>(fn: () => Promise<T>, rowsFrom?: (result: T) => WorldBundle["conversations"]): Promise<T> {
    this.assertWritable();
    return this.serialise(async () => {
      await this.verifyOwnership();
      let rows: WorldBundle["conversations"] | undefined;
      try {
        const result = await fn();
        rows = rowsFrom?.(result);
        return result;
      } finally {
        if (rows !== undefined) this.scan = { ...this.scan, bundle: { ...this.scan.bundle, conversations: rows } };
        else await this.refreshConversationRows().catch(() => {});
      }
    });
  }

  /**
   * The conversations' rows and live work, read through this store's scan cache (issue 3441).
   *
   * Uncached, every discovery read, parsed and checked every conversation's log and checkpoint
   * again: about a second and a half on a world whose logs hold forty megabytes, and opening that
   * world asked twice for each of its 250 finished frame runs. A conversation whose header, log
   * and checkpoint keep their identity is not read again, as the scans already do (issue 2793);
   * one that changed in any way is.
   */
  discoverConversations(): Promise<DiscoveredConversations> {
    return discoverConversations(this.dir, this.scanCache);
  }

  /** The bundle's conversation rows, read again on their own: summaries, never transcripts. */
  private async refreshConversationRows(): Promise<void> {
    const conversations = (await this.discoverConversations()).summaries;
    this.scan = { ...this.scan, bundle: { ...this.scan.bundle, conversations } };
  }

  /** UI capability only; every actual write still verifies the lock on disk. */
  canWrite(): boolean {
    try { this.assertWritable(); return true; } catch { return false; }
  }

  /** The committer's clock — gate records share the world's notion of now. */
  now(): string {
    return this.clockFn();
  }

  getBundle(): WorldBundle {
    return {
      ...this.scan.bundle,
      externalEdits: this.externalEdits,
    };
  }

  /** A completed world scan owns its production, sheet and artifact records.
   * getBundle wraps them with live diagnostics, so the wrapper is not a scan identity. */
  get timelineReadGeneration(): object { return this.scan.bundle; }

  /** Bench journals are watcher-ignored; their owner refreshes these rows after changing them. */
  setBenchSessions(benchSessions: WorldBundle["benchSessions"]): void {
    this.scan.bundle = { ...this.scan.bundle, benchSessions };
  }

  get worldId(): string {
    return this.scan.meta.worldId;
  }

  /** The schema the world was last read at, which `ensureSchemaVersion` compares against too. */
  get schemaVersion(): number {
    return this.scan.meta.schemaVersion;
  }

  /** True as soon as close starts, before the serialization queue releases the world lock. */
  isClosed(): boolean {
    return this.closed;
  }

  /**
   * Aborts the instant close starts — before the lock is released, and before anything that
   * moves the folder can run (issue 288).
   *
   * Refusing writes is not enough for background work that holds an *operating system handle* on
   * the world: a media probe is a child process reading a file, and on Windows a directory with
   * an open handle inside it cannot be renamed. Archiving closes the store and then renames, so
   * the close is the only moment that is both after "this world is going away" and before the
   * move — which makes it the honest place to hang cancellation, rather than asking every caller
   * to remember which pass belongs to which world.
   */
  get closingSignal(): AbortSignal {
    return this.closingController.signal;
  }

  /** Recheck disk ownership before acknowledging a long operation already under the gate. */
  async assertOwnership(): Promise<void> {
    this.assertWritable();
    await this.verifyOwnership();
  }

  /** Stage exports outside the write gate, but keep the world lock through their cleanup. */
  async withExportStaging<T>(work: () => Promise<T>): Promise<T> {
    if (this.closed) throw new Error("world is closed");
    const task = this.verifyOwnership().then(() => {
      if (this.closed) throw new Error("world is closed");
      return work();
    });
    this.activeExports.add(task);
    try {
      return await task;
    } finally {
      this.activeExports.delete(task);
    }
  }

  /**
   * Raise world.json.schemaVersion to `version` if the world is still below it (SPEC-023
   * R-23, issue #403). A no-op when the world already crossed the boundary, so every feature
   * that needs it can call it unconditionally before its first write.
   */
  async ensureSchemaVersion(version: number, source: string): Promise<void> {
    const current = this.scan.meta.schemaVersion;
    if (current >= version) return;
    await this.commit({ kind: "world-schema-upgrade", source, files: [], raiseSchemaVersion: version });
  }

  /** The same, for a caller already inside `gateOp`, where `commit` would wait on itself. */
  async ensureSchemaVersionInGate(version: number, source: string): Promise<void> {
    if (this.scan.meta.schemaVersion >= version) return;
    await this.commitUnserialised({ kind: "world-schema-upgrade", source, files: [], raiseSchemaVersion: version });
  }

  /** Serialised commit through the one primitive (D1). Rescans so the bundle stays honest. */
  async commit(
    input: CommitInput,
    hooks?: CommitHooks,
    precondition?: WorldStatePrecondition,
  ): Promise<CommitResult> {
    this.assertWritable();
    return this.serialise(async () => {
      await this.verifyOwnership();
      this.watcher?.suppress();
      try {
        if (precondition) {
          await this.rescan();
          const detail = precondition();
          if (detail) throw new WorldStateStaleError(detail);
        }
        return await this.commitUnserialised(input, hooks);
      } finally {
        this.watcher?.unsuppress();
      }
    });
  }

  /**
   * The commit body without the serialise/suppress envelope — for callers already inside
   * `gateOp` (SPEC-004), where re-entering the chain would deadlock. Never call directly
   * outside that envelope.
   */
  async commitUnserialised(input: CommitInput, hooks?: CommitHooks, options: { refresh?: "with-gate" } = {}): Promise<CommitResult> {
    // gateOp admits before enqueue, so a close may start while its callback is still running.
    // Only that async call chain may drain under the lock; unrelated calls still see the close.
    if (this.admittedGate.getStore()?.active === true) this.assertLockHeld();
    else this.assertWritable();
    const admission = this.admittedGate.getStore();
    if (admission) admission.refreshed = false;
    const result = await this.committer.commit(input, hooks);
    // A gate operation that writes more after this commit rescans once as it ends; refreshing
    // here too scanned the world twice for one operation (issue 2794). The bundle is stale until
    // then, so only a caller that reads files, not the bundle, may ask for this.
    if (options.refresh === "with-gate" && admission) return result;
    await this.rescan([...input.files.map((f) => f.path), "world.json"]);
    if (admission) admission.refreshed = true;
    return result;
  }

  /**
   * Rename the world — the label only, never the folder.
   *
   * A world's name was written once at creation and read everywhere after, so a world named in
   * the first thirty seconds of an idea was named for good. It is a label, and labels change.
   *
   * The directory is deliberately untouched. It is this world's address: media URLs, artifact
   * paths, the lock and every stored reference resolve through it, and moving it would break
   * all of them to change a word on a screen — the same rule scenes and episodes follow, where
   * the stem is identity and the title is what a person is allowed to rewrite.
   */
  async renameWorld(name: string, source = "form"): Promise<CommitResult> {
    const trimmed = name.trim();
    if (trimmed === "") throw new CommitPlanError("a world needs a name");
    return this.commit({ kind: "world-rename", source, files: [], worldFields: { name: trimmed } });
  }

  /** Update only registered authored world fields; null clears an optional field. */
  async updateWorldMetadata(
    changes: WorldAuthoredFieldChanges,
    source: string,
    requestId?: string,
    precondition?: WorldStatePrecondition,
  ): Promise<CommitResult> {
    const fields = WorldAuthoredFieldChangesSchema.parse(changes);
    return this.commit(
      {
        kind: "world-metadata-edit",
        source,
        files: [],
        worldFields: fields,
        ...(requestId ? { requestId } : {}),
      },
      undefined,
      precondition,
    );
  }

  /**
   * Which model this world's own work reaches for, per capability (design turn 153). `null`
   * clears it, and clearing the last one removes the key: an empty map reads as a choice made
   * and then emptied, which is not the same as never having chosen.
   */
  async setWorldModel(capability: Capability, modelId: string | null, source = "form"): Promise<CommitResult> {
    // Read and commit as one step. The map is built from the live bundle, so two rows changed in
    // one breath would each copy the same map and the second commit would erase the first
    // capability — the same race the production's choice closes on production.json.
    return serializeFileMutation(join(this.dir, "world.json"), async () => {
      const current: Partial<Record<Capability, string>> = { ...this.getBundle().meta.models };
      delete current[capability];
      if (modelId !== null) current[capability] = modelId;
      return this.commit({
        kind: "world-metadata-edit",
        source,
        files: [],
        worldFields: { models: Object.keys(current).length > 0 ? current : null },
        // Raised with the bytes that need it, never ahead of them: a world that only ever
        // clears stays openable by the builds before the field.
        ...(modelId !== null ? { raiseSchemaVersion: WORLD_MODELS_SCHEMA_VERSION } : {}),
      });
    });
  }

  /** Retire, never delete (R-26): the entity stays on disk, marked, still resolving. */
  async retire(
    portablePath: string,
    source: string,
    requestId?: string,
    precondition?: WorldStatePrecondition,
  ): Promise<CommitResult> {
    const live = await this.readEntity(portablePath);
    if (live === null) throw new CommitPlanError(`${portablePath} does not exist`);
    const doc = MarkdownFile.parse(live);
    doc.setData({ retired: true });
    return this.commit(
      {
        kind: "retire",
        source,
        files: [{ path: portablePath, action: "replace", content: doc.serialize(), baseHash: sha256(live) }],
        ...(requestId ? { requestId } : {}),
      },
      undefined,
      precondition,
    );
  }

  /** Undo the first authored look by returning the world to its metadata-derived direction. */
  async restoreDerivedArtDirection(source: string): Promise<CommitResult> {
    const live = await this.readEntity(ART_DIRECTION_PATH);
    if (live === null) throw new CommitPlanError("the world look is already derived");
    return this.commit({
      kind: "art-direction-restore-derived",
      source,
      files: [{ path: ART_DIRECTION_PATH, action: "delete", baseHash: sha256(live) }],
    });
  }

  /**
   * Restore a historical version as a new version (R-20): the content of v<n> becomes the
   * next version; v(n+1)…current stay in history untouched.
   */
  async restoreVersion(
    portablePath: string,
    version: number,
    source: string,
    requestId?: string,
    precondition?: WorldStatePrecondition,
  ): Promise<CommitResult> {
    const kind = classify(portablePath);
    // Chapters joined the list with turn 126: an accepted draft cuts a version and a snapshot
    // (commit.ts keeps one per version on the chapter track), so "Earlier versions" can put one
    // back exactly as the bible does. A direct save preserves the version and refreshes the
    // current snapshot, which is why only accepted drafts appear in that list.
    const restorable = new Set(["sheet", "canon", "bible", "scene", "story", "prose-style", "season", "episode", "episode-script", "comic-script", "art-direction", "chapter"]);
    const historyPath = restorable.has(kind.track) ? historyPathForVersion(portablePath, version) : null;
    if (historyPath === null) {
      throw new CommitPlanError(
        `restore is not defined for ${kind.track}`,
      );
    }

    const live = await this.readEntity(portablePath);
    let snapshot = await this.readEntity(historyPath);
    // The first derived look and imported legacy histories live inside the accepted record rather
    // than as standalone snapshots. Materialise that embedded version for the same commit path.
    if (snapshot === null && kind.track === "art-direction" && live !== null) {
      const record = ArtDirectionRecordSchema.parse(JSON.parse(live));
      const historical = record.history.find((entry) => entry.version === version);
      if (historical) {
        snapshot = `${JSON.stringify({
          version: record.version,
          description: historical.description,
          ...(historical.masterLook ? { masterLook: historical.masterLook } : {}),
          ...(historical.keyArtIntent !== undefined ? { keyArtIntent: historical.keyArtIntent } : {}),
          acceptedAt: record.acceptedAt,
          audio: historical.audio,
          failureModes: historical.failureModes,
          history: record.history,
        }, null, 2)}\n`;
      }
    }
    if (snapshot === null) throw new CommitPlanError(`no history snapshot at ${historyPath}`);
    /*
     * A restored scene comes back graph-backed (SPEC-029 R-15) — see `restoredSceneContent`,
     * which decides what those bytes are and refuses a snapshot it cannot stand behind. Undo is
     * the one operation that has to be trusted absolutely, so a snapshot that cannot be read, or
     * whose graph is not one path, is named rather than written back on the strength of not
     * having been understood. The boundary is raised inside the commit, from the bytes, and
     * never lowered.
     */
    let content = snapshot;
    if (kind.track === "scene") {
      try {
        content = restoredSceneContent(snapshot);
      } catch (err) {
        throw new CommitPlanError(
          `${historyPath} cannot be restored: ${err instanceof Error ? err.message.slice(0, 300) : "unreadable"}`,
        );
      }
    }
    return this.commit(
      {
        kind: "restore",
        source,
        files: [
          {
            path: portablePath,
            action: live === null ? "create" : "replace",
            content,
            baseHash: live === null ? null : sha256(live),
          },
        ],
        ...(requestId ? { requestId } : {}),
      },
      undefined,
      precondition,
    );
  }

  /** Reserve canon ids under the lock — logged like any other allocation (R-11, R-21). */
  async allocateCanonIds(
    count: number,
    source: string,
    precondition?: WorldStatePrecondition,
  ): Promise<string[]> {
    const result = await this.commit(
      {
        kind: "canon-id-allocation",
        source,
        files: [],
        allocateCanonIds: count,
      },
      undefined,
      precondition,
    );
    return result.allocatedCanonIds;
  }

  /**
   * Adopt one closed-world edit (R-28): the manifest-era version is already in `.history/`,
   * so adoption bumps the entity version, stamps, and logs `source: "external-edit"`.
   */
  async reconcileExternalEdit(portablePath: string): Promise<void> {
    if (this.closed) throw new Error("world is closed");
    this.assertLockHeld();
    await this.serialise(async () => {
      await this.verifyOwnership();
      const edit = this.externalEdits.find((e) => e.path === portablePath);
      if (!edit) return;
      this.watcher?.suppress();
      try {
        const live = await this.readEntity(portablePath);
        const committedHash = this.scanState.manifest[portablePath];

        // Reclassify under the serialization lock. An editor may have recreated a deletion,
        // deleted a modification, or restored the committed bytes while the prompt was waiting.
        if (live !== null && committedHash === sha256(live)) {
          this.externalEdits = this.externalEdits.filter((candidate) => candidate.path !== portablePath);
          await this.rescan();
          await this.afterExternalEditsCleared();
          return;
        }
        if (live === null && committedHash === undefined) {
          this.externalEdits = this.externalEdits.filter((candidate) => candidate.path !== portablePath);
          await this.rescan();
          await this.afterExternalEditsCleared();
          return;
        }

        const versioned = historyDirectory(portablePath) !== null;
        const committedBase = versioned
          ? committedHash === undefined
            ? null
            : await this.readLastCommittedEntity(portablePath)
          : undefined;
        await this.committer.commit({
          kind: "external-edit",
          source: "external-edit",
          files: [
            {
              path: portablePath,
              action: live === null ? "delete" : "replace",
              ...(live !== null ? { content: live } : {}),
              baseHash: live === null ? null : sha256(live),
              ...(committedBase !== undefined ? { committedBase } : {}),
              committedBaseHash: committedHash ?? null,
            },
          ],
        });
        this.externalEdits = this.externalEdits.filter((e) => e.path !== portablePath);
        await this.rescan();
        await this.afterExternalEditsCleared();
      } catch (err) {
        // Bounded to ExternalEditSchema's 300-char `refusal` field (D2): most caught errors are
        // already a short plain sentence, but an unclassified one — a ZodError enumerating many
        // issues, say — can run well past that, and an oversized refusal fails the snapshot's
        // own schema on broadcast rather than reaching the screen.
        const refusal = describeCoordinatorError(err).slice(0, 300);
        this.externalEdits = this.externalEdits.map((candidate) =>
          candidate.path === portablePath
            ? { path: candidate.path, kind: candidate.kind, refusal }
            : candidate,
        );
      } finally {
        this.watcher?.unsuppress();
      }
    });
  }

  /** Rescan from disk and re-save the scan state. */
  async reload(): Promise<WorldBundle> {
    this.assertWritable();
    await this.serialise(async () => {
      await this.verifyOwnership();
      this.scan = await scanWorld(this.dir, { cache: this.scanCache });
      this.externalEdits = detectExternalEdits(this.scan, this.scanState);
      await this.checkCurrentHistorySnapshots();
      await this.saveScanState();
      await this.afterExternalEditsCleared();
    });
    return this.getBundle();
  }

  /**
   * What waited on the last external edit clearing (codex on PR 903, rounds two and three): the
   * Bible adopted if it moved, and the style's boundary. A world that opened with edits waiting
   * skipped both, and every path that empties the set comes through here — an edit committed,
   * an edit found put back or already gone, a reload — because the moment they clear is the
   * moment adoption can happen, whichever way they cleared.
   */
  private async afterExternalEditsCleared(): Promise<void> {
    if (this.externalEdits.length > 0) return;
    await this.adoptBibleIfMoved();
    try {
      await this.adoptProseStyleBoundary();
    } catch (err) {
      // Adoption that fails — the style's base moved under it, say — must not leave the world
      // writable below the style's boundary (codex on PR 903, round six): a downgrade could open
      // it and ignore the style. The style goes back among the edits awaiting reconciliation,
      // with the refusal, so writes stay gated until a reconcile lands it through the funnel
      // that raises the boundary; a world with no style to adopt has nothing to gate.
      const styled = this.scan.bundle.productions.find((production) => production.proseStyle);
      if (styled === undefined) throw err;
      this.externalEdits = [
        {
          path: `productions/${styled.meta.id}/prose-style.json`,
          kind: "modified",
          // Bounded to ExternalEditSchema's 300-char field — see the sibling catch above.
          refusal: describeCoordinatorError(err).slice(0, 300),
        },
      ];
    }
  }

  /**
   * Fence the world at a boundary a feature needs with no file of its own to carry it (codex on
   * PR 903): a World Chat turn held to a passage or to a reply is recorded as an event a build
   * older than the constraints reads as corruption, so the world is raised first and that build
   * refuses it by name instead. Only ever raises; a world already there is left alone, and a
   * world with external edits waiting is refused like any other write.
   */
  async raiseSchemaBoundary(version: number, kind: string): Promise<void> {
    const current = (this.scan.bundle.meta as { schemaVersion?: number }).schemaVersion ?? 1;
    if (current >= version) return;
    await this.commit({ kind, source: "app", files: [], raiseSchemaVersion: version });
  }

  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    // Admission is now closed. Let exports unwind outside the write queue, including any
    // publication already queued, before we take the queue to release the lock.
    this.closePromise = Promise.allSettled(this.activeExports).then(() => this.serialise(async () => {
      try {
        this.index?.close();
      } catch {
        /* a cache that cannot close is a cache that gets rebuilt */
      }
      this.index = null;
      if (this.lock) {
        /*
         * The release happens whatever the scan state does. `.index/` is derived and deletable
         * by design, so a scan state that cannot be written — a full disk, a permissions change
         * — must not be what keeps a world locked: the heartbeat would go on refreshing a lock
         * nothing intends to hold, and this process could not reopen its own world until it
         * exited. The failure is not swallowed for that, only deferred until the lock is off.
         */
        let scanStateFailure: unknown;
        try {
          await this.saveScanState();
        } catch (err) {
          scanStateFailure = err;
        }
        // No serialised mutation can still be active here: close itself owns the queue now.
        // Mark ownership gone before release so even a failing/deposed release cannot leave this
        // store advertising a write permit it no longer has.
        this.lockHeld = false;
        await this.lock.release();
        if (scanStateFailure !== undefined) throw scanStateFailure;
      }
    }));
    this.closingController.abort();
    this.watcher?.stop();
    this.watcher = null;
    return this.closePromise;
  }

  // ---- internals -----------------------------------------------------------

  private serialise<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.mutex.then(fn, fn);
    this.mutex = run.catch(() => {});
    return run;
  }

  /**
   * Admit writes synchronously, before they enter the queue.
   *
   * A write invoked before close is enqueued before close and is allowed to finish while the lock
   * is held. `close()` flips `closed` synchronously before enqueueing itself, so a later write is
   * refused here rather than running behind close after lock release.
   */
  private assertWritable(): void {
    if (this.closed) throw new Error("world is closed");
    this.assertLockHeld();
    if (this.externalEdits.length > 0) {
      throw new CommitPlanError("world has external edits awaiting reconciliation");
    }
  }

  private async verifyOwnership(): Promise<void> {
    this.assertLockHeld();
    await this.lock!.assertOwned();
  }

  private assertLockHeld(): void {
    if (this.ownershipFailure) throw this.ownershipFailure;
    if (!this.lockHeld) throw new Error(this.closed ? "world is closed" : "world is read-only");
  }

  /**
   * Rescan after a mutation. With the changed-path set (a commit), the index applies an
   * incremental delta (SPEC-003 R-20); without one (reload, reconcile), it syncs by
   * fingerprint and rebuilds only if the world actually differs.
   */
  private async rescan(changedPaths?: string[]): Promise<void> {
    const scan = await scanWorld(this.dir, { benchSessions: this.scan.bundle.benchSessions, cache: this.scanCache });
    // A Bench job can finish while authored files are being read; keep its newest row.
    this.scan = { ...scan, bundle: { ...scan.bundle, benchSessions: this.scan.bundle.benchSessions } };
    await this.checkCurrentHistorySnapshots();
    await this.saveScanState();
    try {
      if (this.index && changedPaths) this.index.applyCommit(changedPaths, this.scan.bundle);
      else this.index?.sync(this.scan.bundle);
    } catch {
      // A cache failure never surfaces: drop the index; the next open rebuilds it (R-4).
      try {
        this.index?.close();
      } catch {
        /* already broken */
      }
      this.index = null;
    }
  }

  private async readEntity(portablePath: string): Promise<string | null> {
    try {
      return await readFile(toExtendedLength(join(this.dir, fromPortable(portablePath))), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  private async saveScanState(): Promise<void> {
    await this.verifyOwnership();
    const unresolved = new Set(this.externalEdits.map((edit) => edit.path));
    if (this.scan.bundle.problems.some((problem) => problem.path.startsWith(".history/bible/"))) unresolved.add(BIBLE_PATH);
    const manifest = { ...this.scanState.manifest };

    for (const [path, hash] of Object.entries(this.scan.manifest)) {
      if (unresolved.has(path)) continue;
      manifest[path] = hash;
    }
    for (const path of Object.keys(manifest)) {
      if (!(path in this.scan.manifest) && !unresolved.has(path)) {
        delete manifest[path];
      }
    }

    this.scanState = { manifest, changeCount: this.scan.changeCount };
    await atomicWriteFile(
      join(this.dir, fromPortable(SCAN_STATE_PATH)),
      JSON.stringify(this.scanState, null, 2),
    );
  }

  /** History damage costs a snapshot, not access to the world's committed work (issue 979). */
  private async checkCurrentHistorySnapshots(repair = false, seedMissing = false): Promise<void> {
    const hasBaseline = Object.keys(this.scanState.manifest).length > 0;
    const paths = new Set([...Object.keys(this.scan.manifest), ...Object.keys(this.scanState.manifest)]);
    const seeds = [...paths]
      .filter((path) => historyDirectory(path) !== null)
      .map(async (portablePath) => {
        const directory = historyDirectory(portablePath)!;
        this.scan.bundle.problems = this.scan.bundle.problems.filter((problem) => !problem.path.startsWith(`${directory}/`));
        const receipt = this.scan.historyCommits[portablePath];
        const baseline = this.scanState.manifest[portablePath];
        const expected = receipt && (baseline === undefined || receipt.changeCount > (this.scanState.changeCount ?? 0))
          ? receipt.hash : baseline ?? (hasBaseline ? undefined : this.scan.manifest[portablePath]);
        // An outside create has no committed version yet; a committed deletion has no current one.
        if (expected === undefined || expected === null) return;
        const content = await this.readEntity(portablePath);
        const liveMatches = content !== null && sha256(content) === expected;
        let snapshot = receipt?.hash === expected && receipt.version !== undefined
          ? { version: receipt.version, path: historyPathForVersion(portablePath, receipt.version)! }
          : null;
        if (snapshot === null) {
          // Pending edits may change or remove even the live version stamp. Find the committed
          // bytes by their saved hash instead of treating those edits as damaged history.
          const committed = liveMatches ? content : await this.readLastCommittedEntity(portablePath, expected).catch(() => null);
          if (committed !== null) snapshot = historySnapshot(portablePath, committed) ??
            (portablePath === BIBLE_PATH ? { version: 1, path: ".history/bible/v1.md" } : null);
        }
        // The scanner already reports malformed records that have no history version to check.
        if (snapshot === null && liveMatches) return;
        // Names what is true of the snapshot, and only that: "unavailable" sent people to a backup
        // for a snapshot that sat on disk with older text under the live record's version number.
        const report = (message: "missing" | "differs from current" | "could not be read") => this.scan.bundle.problems.push({
          kind: "history", path: snapshot?.path ?? `${directory}/`, message,
          label: `${this.historyName(portablePath)}${snapshot ? ` · version ${snapshot.version}` : ""}` });
        if (snapshot === null) { report("missing"); return; }
        let existing: string | null;
        try { existing = await this.readEntity(snapshot.path); }
        catch { report("could not be read"); return; }
        // Old founding builds added only the approved image after the initial snapshot.
        // Require the committed baseline to match and every existing field to be unchanged.
        const canRepair = existing !== null && content !== null && portablePath === ART_DIRECTION_PATH && completesFoundingLook(existing, content);
        const canSeed = existing === null && seedMissing && receipt === undefined;
        if (repair && liveMatches && content !== null && (canSeed || canRepair)) {
          await this.verifyOwnership();
          try { await atomicWriteFile(join(this.dir, fromPortable(snapshot.path)), content); }
          catch { await this.verifyOwnership(); report(existing === null ? "missing" : "differs from current"); }
        }
        else if (existing === null) report("missing");
        else if (sha256(existing) !== expected) report("differs from current");
      });
    // A failed open must not release the world lock while another seed is still writing.
    const results = await Promise.allSettled(seeds);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failure) {
      throw failure.reason;
    }
  }

  private historyName(portablePath: string): string {
    if (portablePath === ART_DIRECTION_PATH) return "Art direction";
    if (portablePath === BIBLE_PATH) return "Bible";
    const kind = classify(portablePath);
    return kind.track === "sheet" ? this.scan.bundle.sheets.find((sheet) => sheet.id === kind.id)?.name ?? portablePath : portablePath;
  }

  private async readLastCommittedEntity(portablePath: string, expected = this.scanState.manifest[portablePath]): Promise<string> {
    if (expected === undefined) {
      throw new CommitPlanError(`${portablePath}: last committed version is unavailable`);
    }
    // The manifest supplies the identity; history supplies the canonical bytes.
    const historyDir = historyDirectory(portablePath);
    if (historyDir !== null) {
      const entries = await readdir(join(this.dir, fromPortable(historyDir))).catch(() => []);
      for (const entry of entries) {
        if (!/^v\d+\.(md|json)$/.test(entry)) continue;
        const content = await this.readEntity(`${historyDir}/${entry}`);
        if (content !== null && sha256(content) === expected) return content;
      }
    }
    throw new CommitPlanError(`${portablePath}: last committed version is unavailable`);
  }

  /**
   * The watcher's only remaining job: notice the Bible moved and take the new bytes (R-BIBLE-6).
   *
   * `bible.md` is the one authored file the product invites the user to open in a text editor, so
   * a hand-edit to it is the feature working. Everything else the watcher used to do — compare
   * byte manifests, wait, compare again, and declare the world stale — is gone with the banner it
   * fed.
   */
  private startWatcher(): void {
    this.watcher = new WorldWatcher(this.dir, () => {
      if (this.closed) return;
      void this.serialise(() => this.adoptBibleIfMoved()).catch(() => {
        /* a bible that could not be re-read is re-read on the next event, or at open */
      });
    });
    this.watcher.start();
  }

  /**
   * Hot-reload the Bible instead of accusing anybody of editing it (R-BIBLE-6).
   *
   * `bible.md` is the one authored file the product invites the user to open in a text editor, so
   * a hand-edit to it is the feature working, not an anomaly. It is excluded from reconciliation
   * for that reason — R-23's staleness and R-28's reconciliation both exist to protect *gated* files,
   * and applying either here would answer an edit the app asked for with "this world changed
   * outside Arke Studio", or with a reconciliation prompt for prose nobody needs to approve.
   *
   * A hand edit is committed as the next Bible version before the refreshed scan is published.
   */
  private async adoptBibleIfMoved(): Promise<void> {
    if (this.closed || this.externalEdits.length > 0) return;
    await this.checkCurrentHistorySnapshots();
    if (this.scan.bundle.problems.some((problem) => problem.path.startsWith(".history/bible/"))) return;
    const live = await this.readEntity(BIBLE_PATH);
    if (live === null) return;
    const committed = await latestHistoryContent(this.dir, BIBLE_PATH);
    if (committed === null) {
      const snapshot = historySnapshot(BIBLE_PATH, live);
      if (snapshot !== null) await atomicWriteFile(join(this.dir, fromPortable(snapshot.path)), live);
      return;
    }
    if (committed === live) {
      const current = await readBible(this.dir);
      const held = this.scan.bundle.bible;
      if (current.text === held.text && current.present === held.present) return;
      await this.rescan();
      this.events.onAdopted?.();
      return;
    }

    let content = live;
    try {
      MarkdownFile.parse(content);
    } catch {
      content = MarkdownFile.create({ version: 1 }, live.replace(/^﻿/, "").replace(/\r\n/g, "\n")).serialize();
    }
    this.watcher?.suppress();
    try {
      await this.committer.commit({
        kind: "external-bible-edit",
        source: "external-edit",
        files: [
          {
            path: BIBLE_PATH,
            action: "replace",
            content,
            baseHash: sha256(live),
            committedBase: committed,
            committedBaseHash: sha256(committed),
          },
        ],
      });
      await this.rescan();
      this.events.onAdopted?.();
    } finally {
      this.watcher?.unsuppress();
    }
  }

  /**
   * A prose style written by hand into a world below its boundary (turn 128, codex on PR 897):
   * the record is adopted through the committer — the one funnel that raises the schema when
   * style bytes land — so a build older than the style refuses the world rather than drafting
   * without a style the author plainly meant. Nothing in the record changes; adoption bumps its
   * version and stamps it, as every external edit's does. Skipped while other external edits
   * wait, since those gate every write until they are reconciled.
   */
  private async adoptProseStyleBoundary(): Promise<void> {
    if (this.closed || this.externalEdits.length > 0) return;
    const schemaVersion = (this.scan.bundle.meta as { schemaVersion?: number }).schemaVersion ?? 1;
    if (schemaVersion >= PROSE_STYLE_SCHEMA_VERSION) return;
    const styled = this.scan.bundle.productions.find((production) => production.proseStyle);
    if (styled === undefined) return;
    const path = `productions/${styled.meta.id}/prose-style.json`;
    const live = await this.readEntity(path);
    if (live === null) return;
    const committed = await latestHistoryContent(this.dir, path);
    this.watcher?.suppress();
    try {
      await this.committer.commit({
        kind: "prose-style-adopted",
        source: "external-edit",
        files: [
          {
            path,
            action: "replace",
            content: live,
            baseHash: sha256(live),
            ...(committed !== null ? { committedBase: committed, committedBaseHash: sha256(committed) } : { committedBaseHash: null }),
          },
        ],
      });
      await this.rescan();
      this.events.onAdopted?.();
    } finally {
      this.watcher?.unsuppress();
    }
  }
}

/**
 * Closed-world edit detection (R-28): compare the on-disk manifest against `.index/`'s
 * scan-state. If that derived file is absent, canonical history reconstructs versioned baselines;
 * entities with no history are adopted as-is, so deleting `.index/` never deletes authored state.
 */
async function readScanState(dir: string): Promise<ScanState | null> {
  try {
    const previous = JSON.parse(
      await readFile(toExtendedLength(join(dir, fromPortable(SCAN_STATE_PATH))), "utf8"),
    ) as ScanState;
    return previous && typeof previous.manifest === "object" ? previous : null;
  } catch {
    return null;
  }
}

function historySnapshot(portablePath: string, content: string): { path: string; version: number } | null {
  try {
    const kind = classify(portablePath);
    let version: number | undefined;
    if (kind.track === "sheet" || kind.track === "chapter" || kind.track === "canon" || kind.track === "bible") {
      const doc = MarkdownFile.parse(content);
      if (kind.track !== "canon") version = doc.data["version"] as number | undefined;
      else {
        const stamps = [doc.data["introducedAt"], doc.data["settledAt"], doc.data["amendedAt"]].filter(
          (value): value is number => typeof value === "number",
        );
        version = stamps.length > 0 ? Math.max(...stamps) : 0;
      }
    } else if (historyDirectory(portablePath) !== null) {
      version = JsonFile.parse(content).value["version"] as number | undefined;
    }
    if (typeof version !== "number") return null;
    const path = historyPathForVersion(portablePath, version);
    return path === null ? null : { path, version };
  } catch {
    // Malformed entities remain visible as scan problems; history seeding must not block open.
  }
  return null;
}

async function reconstructScanState(dir: string, scan: ScanResult): Promise<ScanState> {
  const manifest = { ...scan.manifest };
  for (const portablePath of Object.keys(manifest)) {
    if (portablePath === BIBLE_PATH || historyDirectory(portablePath) === null) continue;
    const committed = await latestHistoryContent(dir, portablePath);
    if (committed !== null) manifest[portablePath] = sha256(committed);
  }
  const bibleHash = scan.historyCommits[BIBLE_PATH]?.hash;
  if (typeof bibleHash === "string") manifest[BIBLE_PATH] = bibleHash;
  return { manifest, changeCount: scan.changeCount };
}

async function latestHistoryContent(dir: string, portablePath: string): Promise<string | null> {
  const historyDir = historyDirectory(portablePath);
  if (historyDir === null) return null;
  const entries = await readdir(join(dir, fromPortable(historyDir))).catch(() => []);
  const latest = entries
    .map((entry) => ({ entry, match: /^v(\d+)\.(md|json)$/.exec(entry) }))
    .filter((candidate): candidate is { entry: string; match: RegExpExecArray } => candidate.match !== null)
    .sort((a, b) => Number(b.match[1]) - Number(a.match[1]))[0];
  if (!latest) return null;
  return readFile(toExtendedLength(join(dir, fromPortable(`${historyDir}/${latest.entry}`))), "utf8").catch(
    () => null,
  );
}

/**
 * Repair derived state after a commit landed but the process died before its post-commit rescan.
 * Only change lines written after the state's durable watermark may advance its hashes.
 */
async function advanceCommittedScanState(dir: string, previous: ScanState): Promise<ScanState> {
  if (previous.changeCount === undefined) return previous;
  const changes = await readChanges(join(dir, "changes.jsonl"));
  if (previous.changeCount > changes.length) return previous;
  const manifest = { ...previous.manifest };
  for (const change of changes.slice(previous.changeCount)) {
    const path = change["path"];
    const before = change["contentHashBefore"];
    const after = change["contentHashAfter"];
    if (typeof path !== "string" || (before !== null && typeof before !== "string")) continue;
    if (after !== null && typeof after !== "string") continue;
    const held = manifest[path];
    if ((before === null && held !== undefined) || (typeof before === "string" && held !== before)) continue;
    if (after === null) delete manifest[path];
    else manifest[path] = after;
  }
  return { manifest, changeCount: changes.length };
}

function historyPathForVersion(portablePath: string, version: number): string | null {
  const directory = historyDirectory(portablePath);
  if (directory === null) return null;
  return `${directory}/v${version}.${portablePath.endsWith(".md") ? "md" : "json"}`;
}

function historyDirectory(portablePath: string): string | null {
  const kind = classify(portablePath);
  if (kind.track === "sheet") return `.history/${kind.collection}/${kind.id}`;
  if (kind.track === "canon") return `.history/canon/${kind.id}`;
  if (kind.track === "chapter") return `.history/productions/${kind.production}/chapters/${kind.file}`;
  if (kind.track === "scene") return `.history/productions/${kind.production}/scenes/${kind.file}`;
  if (kind.track === "story" || kind.track === "prose-style" || kind.track === "routing" || kind.track === "season" || kind.track === "narrative") {
    return `.history/productions/${kind.production}/${kind.track}`;
  }
  if (kind.track === "episode") return `.history/productions/${kind.production}/episodes/${kind.file}`;
  if (kind.track === "episode-script") return `.history/productions/${kind.production}/scripts/${kind.file}`;
  if (kind.track === "comic-script") return `.history/productions/${kind.production}/comic/${kind.file}`;
  if (kind.track === "series") return `.history/series/${kind.id}`;
  if (kind.track === "art-direction") return ".history/art-direction";
  if (kind.track === "bible") return ".history/bible";
  if (kind.track === "guide") return ".history/guide";
  return null;
}

function detectExternalEdits(scan: ScanResult, previous: ScanState): ExternalEdit[] {
  const edits: ExternalEdit[] = [];
  for (const [path, hash] of Object.entries(scan.manifest)) {
    const prior = previous.manifest[path];
    if (prior === undefined) edits.push({ path, kind: "created" });
    else if (prior !== hash) edits.push({ path, kind: "modified" });
  }
  for (const path of Object.keys(previous.manifest)) {
    if (!(path in scan.manifest)) edits.push({ path, kind: "deleted" });
  }
  // world.json changing outside the app is real, but reporting it as an entity edit would be
  // noise — schema migration and clone detection own that file's lifecycle.
  return edits.filter((e) => e.path !== "world.json" && e.path !== BIBLE_PATH);
}

/** Remove the derived scan-state (used by tests proving `.index/` is safe to delete). */
export async function deleteScanState(dir: string): Promise<void> {
  await rm(toExtendedLength(join(dir, fromPortable(SCAN_STATE_PATH))), { force: true });
}
