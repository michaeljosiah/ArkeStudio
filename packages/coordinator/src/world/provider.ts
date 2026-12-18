import { mkdir, readdir, readFile, rm, stat, realpath } from "node:fs/promises";
import { basename, dirname, join, relative, isAbsolute, sep } from "node:path";
import {
  BIBLE_PATH,
  DEFAULT_AUDIO_POLICY,
  FoundingBuildRecordSchema,
  UlidSchema,
  ulid,
  unattendedProposalsOf,
  worldSheets,
  worldImageReferences,
  artifactReferenceFile,
  type WorldImageReference,
  type ArtDirectionRecord,
  type Capability,
  type WorldBundle,
  type WorldSummary,
} from "@arke-studio/contracts";
import { ProposalManager } from "../gate/proposals.js";
import { WORLD_MODELS_SCHEMA_VERSION } from "./commit.js";
import { AppIndex } from "../index-db/app-index.js";
import type { DatabaseCtor } from "../index-db/sqlite.js";
import type { WorldProvider } from "../world-provider.js";
import { atomicWriteFile, serializeFileMutation, renameWithRetry, type AtomicDeps } from "./atomic.js";
import { initialBible } from "./bible.js";
import { appendChanges } from "./change-writer.js";
import { checkPathBudget, fromPortable, toExtendedLength, type PathBudget } from "./paths.js";
import { installSampleWorld } from "./sample-world.js";
import { findKeyArt, hashMedia, readWorldMeta, scanWorld, WorldOpenError } from "./scan.js";
import { uniqueSlug } from "./slug.js";
import { WorldStore, type WorldStoreOpenProgress } from "./store.js";
import { WorldChatStore } from "../world-chat/store.js";

/**
 * The real filesystem WorldProvider (SPEC-002 T-14), replacing SPEC-001's mock. Owns the app
 * root, world discovery and creation, the app-level index (SPEC-003 R-5, R-6), and the
 * lifecycle of the selected WorldStore and stores retained by background work.
 */

export interface CreateWorldInput {
  /** Server-reserved identity for recoverable founding; never accepted from a client frame. */
  creationId?: string;
  name: string;
  logline?: string;
  tone?: string;
  genre?: string;
  /** The look chosen during genesis. Absent means none was chosen, not an empty one. */
  artDirection?: string;
  /** The through-line the founding conversation wrote. Absent means the world has no bible yet. */
  bible?: string;
  /** The models chosen on the genesis card (design turn 153). Absent entries follow Settings. */
  models?: Partial<Record<Capability, string>>;
}

/** Codes a held handle produces. The rename has already retried through them (issue 288). */
const HELD_OPEN = new Set(["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"]);

export interface FsWorldProviderOptions {
  clock?: () => string;
  /** Injected SQLite constructor (Electron-ABI in the desktop shell; Node's by default). */
  sqlite?: DatabaseCtor;
  /** Injectable for the archive-failure tests, exactly as `AtomicDeps` is for the retry ones. */
  rename?: AtomicDeps["rename"];
}

export class FsWorldProvider implements WorldProvider {
  private store: WorldStore | null = null;
  private extensions: import("../extensions/registry.js").ExtensionRegistry | null = null;

  setExtensionRegistry(registry: import("../extensions/registry.js").ExtensionRegistry | null) {
    this.extensions = registry;
  }
  private readonly archivingWorlds = new Set<string>();
  private readonly backgroundStores = new Map<string, { store: WorldStore; users: number }>();
  private closing = false;
  private closeEpoch = 0;
  private closeAttempt: Promise<void> | null = null;
  private worldAccessTail: Promise<void> = Promise.resolve();
  private onAdoptedCb: ((worldId: string) => void) | null = null;
  private onLockErrorCb: ((worldId: string, message: string, consecutive: number) => void) | null = null;
  private appIndex: AppIndex | null = null;
  private appIndexReady = false;
  readonly pathBudget: PathBudget;
  private readonly clock: () => string;
  private readonly sqlite: DatabaseCtor | undefined;
  private readonly renameDeps: AtomicDeps;

  constructor(
    readonly appRoot: string,
    opts: FsWorldProviderOptions = {},
  ) {
    this.pathBudget = checkPathBudget(appRoot);
    this.clock = opts.clock ?? (() => new Date().toISOString());
    this.sqlite = opts.sqlite;
    this.renameDeps = opts.rename ? { rename: opts.rename } : {};
  }

  private worldsDir(): string {
    return join(this.appRoot, "worlds");
  }

  async assertWritingScratch(path: string): Promise<void> {
    const scratch = await realpath(path);
    const exclude = (root: string) => {
      const contained = (rel: string) => !rel || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
      if (contained(relative(root, scratch)) || contained(relative(scratch, root))) {
        throw new Error("The writing scratch directory must be outside all managed worlds.");
      }
    };
    const rejectNestedAliases = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error("Writing requires managed world trees without nested filesystem aliases.");
        if (entry.isFile() && (await stat(join(dir, entry.name))).nlink > 1) {
          throw new Error("Writing requires managed world files without hard links.");
        }
        if (entry.isDirectory()) await rejectNestedAliases(join(dir, entry.name));
      }
    };
    for (const root of [this.worldsDir(), join(this.appRoot, "archive")]) {
      let canonical: string;
      try { canonical = await realpath(root); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
      exclude(canonical);
      // A world may be reached through a directory junction outside the library's physical root.
      for (const entry of await readdir(root)) {
        const target = await realpath(join(root, entry));
        exclude(target);
        if ((await stat(target)).isDirectory()) await rejectNestedAliases(target);
      }
    }
  }

  /** Create the app root and its skeleton on first run, without prompting (R-1). */
  async ensureAppRoot(): Promise<void> {
    await mkdir(toExtendedLength(this.worldsDir()), { recursive: true });
    await mkdir(toExtendedLength(join(this.appRoot, "queue")), { recursive: true });
    await mkdir(toExtendedLength(join(this.appRoot, "logs")), { recursive: true });
    const configPath = join(this.appRoot, "config.json");
    try {
      await stat(toExtendedLength(configPath));
    } catch {
      await atomicWriteFile(configPath, JSON.stringify({ schemaVersion: 1 }, null, 2) + "\n");
    }
    if (!this.appIndexReady) {
      this.appIndexReady = true;
      // The app index is a cache over the logs and the worlds present; failure degrades to
      // direct scans, never to an error (SPEC-003 R-4).
      try {
        this.appIndex = AppIndex.open(this.appRoot, this.sqlite);
        this.appIndex.mirrorLogs(join(this.appRoot, "queue", "jobs.jsonl"), join(this.appRoot, "ledger.jsonl"));
      } catch {
        this.appIndex = null;
      }
    }
  }

  /** The app-level index (registry, jobs, ledger) when it opened. */
  getAppIndex(): AppIndex | null {
    return this.appIndex;
  }

  /** The open world's derived index, when available. */
  getWorldIndex() {
    return this.store?.getIndex() ?? null;
  }

  /** The accept gate over the open world (SPEC-004). */
  gate(): ProposalManager | null {
    return this.store ? new ProposalManager(this.store, this.extensions) : null;
  }

  /** The open world quietly refreshed itself — no accusation, just newer Bible bytes (R-BIBLE-6). */
  onWorldAdopted(cb: (worldId: string) => void): void {
    this.onAdoptedCb = cb;
  }

  onWorldLockError(cb: (worldId: string, message: string, consecutive: number) => void): void {
    this.onLockErrorCb = cb;
  }

  private worldAdopted(worldId: string): void {
    if (this.store?.worldId === worldId) this.onAdoptedCb?.(worldId);
    else {
      const store = this.backgroundStores.get(worldId)?.store;
      if (store) this.refreshRegistry(store.getBundle());
    }
  }

  private lockEvents(worldId: string) {
    return {
      onHeartbeatError: (error: unknown, consecutive: number) =>
        this.onLockErrorCb?.(worldId, error instanceof Error ? error.message : String(error), consecutive),
    };
  }

  /**
   * List worlds. Once seeded, cached summaries serve known worlds while a folder pass discovers
   * additions; only newly discovered worlds have their summary scanned (SPEC-003 R-6, D3).
   */
  async listWorlds(): Promise<WorldSummary[]> {
    await this.ensureAppRoot();
    if (this.appIndex?.seeded) {
      const cached = this.appIndex.listWorlds(this.worldsDir());
      const cachedByFolder = new Map(cached.map((world) => [world.slug.toLowerCase(), world]));
      const entries = await readdir(toExtendedLength(this.worldsDir())).catch(() => [] as string[]);
      const additions: WorldSummary[] = [];
      const scanFolder = async (folder: string): Promise<void> => {
        additions.push(...(await this.scanAllSummaries(new Set(entries.filter((entry) => entry !== folder)))));
      };
      for (const folder of entries) {
        const known = cachedByFolder.get(folder.toLowerCase());
        if (!known) {
          await scanFolder(folder);
          continue;
        }
        try {
          const meta = await readWorldMeta(join(this.worldsDir(), folder));
          if (meta.worldId !== known.worldId || meta.slug !== known.slug) {
            this.appIndex.removeWorld(known.worldId);
            await scanFolder(folder);
          }
        } catch {
          /* AppIndex.listWorlds already drops missing known rows; unreadable replacements stay absent. */
        }
      }
      for (const summary of additions) this.appIndex.upsertWorld(summary);
      const replaced = new Set(additions.map((world) => world.slug.toLowerCase()));
      return [...cached.filter((world) => !replaced.has(world.slug.toLowerCase())), ...additions].sort((a, b) => b.updated.localeCompare(a.updated));
    }
    const summaries = await this.scanAllSummaries();
    if (this.appIndex) {
      for (const s of summaries) this.appIndex.upsertWorld(s);
      this.appIndex.markSeeded();
    }
    return summaries;
  }

  private async scanAllSummaries(skipSlugs: ReadonlySet<string> = new Set()): Promise<WorldSummary[]> {
    const out: WorldSummary[] = [];
    let entries: string[];
    try {
      entries = await readdir(toExtendedLength(this.worldsDir()));
    } catch {
      return out;
    }
    for (const slug of entries) {
      if (skipSlugs.has(slug)) continue;
      const dir = join(this.worldsDir(), slug);
      try {
        if (!(await stat(toExtendedLength(dir))).isDirectory()) continue;
      } catch {
        continue;
      }
      let meta;
      try {
        meta = await readWorldMeta(dir);
      } catch (err) {
        // Not-a-world children are ignored, not reported as corrupt (R-1). A newer-schema
        // world is skipped here; opening it directly yields the refusal message (R-25).
        if (err instanceof WorldOpenError && err.reason === "not-a-world") continue;
        continue;
      }
      const countMd = async (sub: string) => {
        try {
          return (await readdir(toExtendedLength(join(dir, sub)))).filter((f) => f.endsWith(".md")).length;
        } catch {
          return 0;
        }
      };
      const productions = await (async () => {
        try {
          const dirs = await readdir(toExtendedLength(join(dir, "productions")));
          let n = 0;
          for (const p of dirs) {
            try {
              await stat(toExtendedLength(join(dir, "productions", p, "production.json")));
              n++;
            } catch {
              /* not a production */
            }
          }
          return n;
        } catch {
          return 0;
        }
      })();
      out.push({
        worldId: meta.worldId,
        slug: meta.slug,
        name: meta.name,
        ...(meta.logline !== undefined ? { logline: meta.logline } : {}),
        // Read here, not assumed: the picker card used to name `world-art.png` itself, which
        // showed a placeholder over every world whose key art was any other format.
        keyArt: await findKeyArt(dir),
        counts: {
          characters: await countMd("characters"),
          locations: await countMd("locations"),
          factions: await countMd("factions"),
          canonEntries: await countMd("canon"),
          productions,
        },
        updated: meta.updated,
      });
    }
    return out.sort((a, b) => b.updated.localeCompare(a.updated));
  }

  /** Create a world folder: slug, world.json, first change line (SPEC-002 §2.2). */
  async createWorld(input: CreateWorldInput): Promise<{ worldId: string; slug: string }> {
    return serializeFileMutation(join(this.appRoot, ".world-creations", "writer"), () => this.createWorldWork(input));
  }

  private async createWorldWork(input: CreateWorldInput): Promise<{ worldId: string; slug: string }> {
    await this.ensureAppRoot();
    if (input.creationId) {
      if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(input.creationId)) throw new Error("invalid creation identity");
      // Recovery must prove absence. An unreadable published world may hold the reserved
      // identity; treating it as absent would publish a second copy with the same identity.
      for (const entry of await readdir(toExtendedLength(this.worldsDir()), { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const existing = join(this.worldsDir(), entry.name);
        const meta = await readWorldMeta(existing).catch(() => {
          throw new Error(`Cannot recover founding while world "${entry.name}" is unreadable. Repair its world.json before retrying.`);
        });
        if (meta.worldId === input.creationId) return { worldId: input.creationId, slug: entry.name };
      }
    }
    const taken = await readdir(toExtendedLength(this.worldsDir())).catch(() => [] as string[]);
    const worldId = input.creationId ?? ulid();
    const slug = uniqueSlug(input.name, "world", taken);
    const at = this.clock();
    const destination = join(this.worldsDir(), slug);
    const dir = input.creationId ? join(this.appRoot, ".world-creations", worldId) : destination;
    // A reserved but unpublished directory may contain an interrupted earlier input. Rebuild
    // that private staging directory so omitted optional documents cannot survive a retry.
    if (input.creationId) await rm(toExtendedLength(dir), { recursive: true, force: true });
    await mkdir(toExtendedLength(dir), { recursive: true });
    const meta = {
      worldId,
      slug,
      // Worlds are born at the oldest schema they satisfy, not the newest this build knows
      // (SPEC-023 R-23): a fresh world has no conversations and no new-model entities, so
      // older builds may open it; the first write that needs the boundary raises it.
      // A world founded with its own models is born past their boundary (design turn 153).
      schemaVersion: input.models && Object.keys(input.models).length > 0 ? WORLD_MODELS_SCHEMA_VERSION : 1,
      name: input.name,
      ...(input.logline ? { logline: input.logline } : {}),
      ...(input.tone ? { tone: input.tone } : {}),
      ...(input.genre ? { genre: input.genre } : {}),
      ...(input.models && Object.keys(input.models).length > 0 ? { models: input.models } : {}),
      canonRevision: 0,
      nextCanonId: 1,
      created: at,
      updated: at,
    };
    await atomicWriteFile(join(dir, "world.json"), JSON.stringify(meta, null, 2) + "\n");
    // A look chosen at genesis is v1, accepted, with nothing behind it — the same record any
    // later change produces, so nothing downstream needs to know a world was born with one.
    // Chosen is not derived: a world with no record still resolves a look from tone and genre,
    // and says on the art-direction screen that this is where it came from.
    if (input.artDirection) {
      const record: ArtDirectionRecord = {
        version: 1,
        description: input.artDirection,
        acceptedAt: at,
        audio: DEFAULT_AUDIO_POLICY,
        failureModes: [],
        history: [],
      };
      await mkdir(toExtendedLength(join(dir, "art-direction")), { recursive: true });
      await atomicWriteFile(
        join(dir, "art-direction", "art-direction.json"),
        JSON.stringify(record, null, 2) + "\n",
      );
    }
    // The one document that is the author's rather than the model's, written at v1 with no
    // history behind it — the same state any other first version has. It is deliberately not
    // a proposal: the Bible is ungated everywhere else (master §4.5), and a world cannot be
    // asked to approve the thinking that produced it.
    if (input.bible) {
      await atomicWriteFile(join(dir, fromPortable(BIBLE_PATH)), initialBible(input.bible, at));
    }
    const initialChanges = [
      { ts: at, entity: "world", created: true, source: "form", canonRevisionAfter: 0 },
      // The shape a commit would have written for the same file (`commit.ts:401`), so the
      // history screen reads a born bible and an edited one the same way.
      ...(input.bible
        ? [{ ts: at, entity: "bible", fromVersion: null, toVersion: 1, source: "genesis", canonRevisionAfter: 0 }]
        : []),
    ];
    if (input.creationId) {
      await atomicWriteFile(join(dir, "changes.jsonl"), initialChanges.map(change => JSON.stringify(change)).join("\n") + "\n");
      await renameWithRetry(dir, destination);
    } else {
      await appendChanges(join(dir, "changes.jsonl"), initialChanges);
    }
    this.appIndex?.upsertWorld({
      worldId,
      slug,
      name: input.name,
      ...(input.logline ? { logline: input.logline } : {}),
      // A world is born without key art. It arrives the first time one is accepted.
      keyArt: null,
      counts: { characters: 0, locations: 0, factions: 0, canonEntries: 0, productions: 0 },
      updated: at,
    });
    return { worldId, slug };
  }

  /**
   * Install the sample world (SPEC-016 R-6). The copy and the identity rewrite live in
   * `sample-world.ts`; what belongs here is the app index, which learns about the new world
   * the same way it learns about a folder someone dropped in by hand — the next `listWorlds`
   * finds it and scans it, so its counts come from the world rather than from an assumption.
   */
  async installSampleWorld(sourceDir: string, signal?: AbortSignal): Promise<{ worldId: string; slug: string; name: string }> {
    await this.ensureAppRoot();
    return serializeFileMutation(join(this.appRoot, ".world-creations", "writer"), () =>
      installSampleWorld({ sourceDir, appRoot: this.appRoot, ...(signal ? { signal } : {}) }));
  }

  async worldDir(worldId: string): Promise<string> {
    return this.findWorldDir(worldId);
  }

  private async findWorldDir(worldId: string): Promise<string> {
    for (const slug of await readdir(toExtendedLength(this.worldsDir())).catch(() => [] as string[])) {
      const dir = join(this.worldsDir(), slug);
      try {
        const meta = await readWorldMeta(dir);
        if (meta.worldId === worldId) return dir;
      } catch {
        /* not a world */
      }
    }
    throw new Error(`no world with id ${worldId}`);
  }

  /** Local store lifetimes and selection changes share one queue; callbacks retain their owner. */
  private accessWorld<T>(action: () => Promise<T>): Promise<T> {
    const operation = this.worldAccessTail.then(action);
    this.worldAccessTail = operation.then(() => {}, () => {});
    return operation;
  }

  /** Open for read-write: recovery, lock, scan, index, watcher. Releases the previous selection; background work may retain its store. */
  async loadWorld(worldId: string, opts: { onProgress?: (progress: WorldStoreOpenProgress) => void } = {}): Promise<WorldBundle> {
    if (this.closing) throw new Error("the world provider is closing");
    return this.accessWorld(() => {
      if (this.closing) throw new Error("the world provider is closing");
      if (this.archivingWorlds.has(worldId)) throw new Error("This world is being archived.");
      return this.loadWorldOnce(worldId, opts.onProgress);
    });
  }

  private async loadWorldOnce(worldId: string, onProgress?: (progress: WorldStoreOpenProgress) => void): Promise<WorldBundle> {
    if (this.store?.worldId === worldId) {
      // The registry row follows the open world, not just its opening. Every snapshot refresh
      // arrives here, and skipping the refresh meant the picker described the world as it was
      // when it was opened — so accepting key art changed the hub and left the card that
      // sent you there showing the previous image until the world was closed.
      // Answered before any folder lookup: each refresh read every world.json ahead of this
      // one to find a folder the open store already holds (issue 2779).
      const open = this.store.getBundle();
      this.refreshRegistry(open);
      return open;
    }
    const dir = await this.findWorldDir(worldId);
    if (this.store) await this.closeStore();
    this.store = this.backgroundStores.get(worldId)?.store ?? await WorldStore.open(dir, {
      clock: this.clock,
      ...(this.sqlite ? { sqlite: this.sqlite } : {}),
      ...(onProgress ? { onProgress } : {}),
      events: {
        ...this.lockEvents(worldId),
        onAdopted: () => this.worldAdopted(worldId),
      },
    });
    const bundle = this.store.getBundle();
    this.refreshRegistry(bundle);
    return bundle;
  }

  /** Registry rows follow the world's real counts whenever a bundle passes through. */
  private refreshRegistry(bundle: WorldBundle): void {
    // Closed-world attention counts (SPEC-014 R-7, T-5/T-6): computed here, at the moment the
    // bundle passes through, and labelled as-of now. A crash leaving them stale is honest by
    // construction — the label always says when they were true.
    let unreviewedTakes = 0;
    const decidedReferences = new Set(bundle.referenceReviews.map((review) => review.takeId));
    unreviewedTakes += bundle.referenceTakes.filter((take) => !decidedReferences.has(take.id)).length;
    for (const production of bundle.productions) {
      const decided = new Set(production.reviews.map((r) => r.takeId));
      unreviewedTakes += production.takes.filter((t) => !decided.has(t.id)).length;
    }
    const openProposals = unattendedProposalsOf(bundle.proposals, bundle.conversations).length;
    this.appIndex?.upsertWorld({
      worldId: bundle.meta.worldId,
      slug: bundle.meta.slug,
      name: bundle.meta.name,
      ...(bundle.meta.logline !== undefined ? { logline: bundle.meta.logline } : {}),
      // Straight off the bundle the open world just produced, so accepting key art updates the
      // card as soon as the world passes through — not on the next cold scan of the library.
      keyArt: bundle.keyArt,
      counts: {
        // The world's own cast, matching the hub, the ledgers and their counts (SPEC-020 R-8).
        // The picker summarises the world, and a total that counted a production's guests would
        // be a number no surface in the world can show and no click can reach.
        characters: worldSheets(bundle.sheets).filter((s) => s.type === "character").length,
        locations: worldSheets(bundle.sheets).filter((s) => s.type === "location").length,
        factions: worldSheets(bundle.sheets).filter((s) => s.type === "faction").length,
        canonEntries: bundle.canon.length,
        productions: bundle.productions.length,
      },
      attention: {
        unreviewedTakes,
        openProposals,
        asOf: new Date().toISOString(),
      },
      updated: bundle.meta.updated,
    });
  }

  private async closeStore(): Promise<void> {
    const store = this.store;
    if (!store) return;
    // Detached before the close drains, so no later write can be admitted through the provider.
    // The registry is refreshed afterwards: writes admitted before close are allowed to finish,
    // and reading their bundle early can cache a paid take as unreviewed after its accept lands.
    this.store = null;
    if (this.backgroundStores.get(store.worldId)?.store === store) return;
    try {
      await store.close();
    } finally {
      this.refreshRegistry(store.getBundle());
    }
  }

  /** The open store, for mutations. Null until a world is loaded. */
  openStore(): WorldStore | null {
    return this.store;
  }

  /** Snapshot refresh is not navigation; keep the picker current without an awaited open. */
  refreshOpenWorld(worldId: string): WorldBundle | null {
    if (this.store?.worldId !== worldId) return null;
    const bundle = this.store.getBundle();
    this.refreshRegistry(bundle);
    return bundle;
  }

  async withWorldStore<T>(worldId: string, fn: (store: WorldStore) => Promise<T>): Promise<T> {
    if (this.closing) throw new Error("the world provider is closing");
    return this.accessWorld(async () => {
      if (this.closing) throw new Error("the world provider is closing");
      if (this.store?.worldId === worldId) return fn(this.store);
      if (this.archivingWorlds.has(worldId)) throw new Error("This world is being archived.");
      const retained = this.backgroundStores.get(worldId);
      if (retained) return fn(retained.store);
      const dir = await this.findWorldDir(worldId);
      const scoped = await WorldStore.open(dir, {
        events: this.lockEvents(worldId),
        clock: this.clock,
        ...(this.sqlite ? { sqlite: this.sqlite } : {}),
      });
      try {
        return await fn(scoped);
      } finally {
        this.refreshRegistry(scoped.getBundle());
        await scoped.close();
      }
    });
  }

  isWorldLoaded(worldId: string): boolean {
    return this.store?.worldId === worldId || this.backgroundStores.has(worldId);
  }

  /**
   * `signal` lets a caller stop waiting for its turn (2026-10-24): acquisition queues behind
   * every opening, closing and store-scoped write, and a read that waits there without limit
   * answers nothing at all. A turn reached after the caller left retains nothing.
   */
  async withBackgroundWorldStore<T>(worldId: string, fn: (store: WorldStore) => Promise<T>, options: { signal?: AbortSignal } = {}): Promise<T> {
    if (this.closing) throw new Error("the world provider is closing");
    const { signal } = options;
    signal?.throwIfAborted();
    const acquiring = this.accessWorld(async () => {
      if (signal?.aborted) return null;
      if (this.closing) throw new Error("the world provider is closing");
      if (this.archivingWorlds.has(worldId)) throw new Error("This world is being archived.");
      let held = this.backgroundStores.get(worldId);
      if (!held) {
        const store = this.store?.worldId === worldId ? this.store : await WorldStore.open(await this.findWorldDir(worldId), {
          clock: this.clock, ...(this.sqlite ? { sqlite: this.sqlite } : {}),
          events: { ...this.lockEvents(worldId), onAdopted: () => this.worldAdopted(worldId) },
        });
        held = { store, users: 0 };
        this.backgroundStores.set(worldId, held);
      }
      held.users++;
      return held;
    });
    let retained: { store: WorldStore; users: number } | null;
    try {
      retained = signal === undefined ? await acquiring : await untilAborted(acquiring, signal);
    } catch (error) {
      // Given up on while the turn was being taken: whatever it took is let go again.
      void acquiring.then((held) => (held === null ? undefined : this.releaseBackgroundStore(worldId, held)), () => {});
      throw error;
    }
    if (retained === null) throw signal?.reason ?? new Error("the wait for this world was abandoned");
    // The operation runs outside the selection queue. Only acquisition and release serialize
    // with navigation; holding that queue during synthesis would merely turn cancellation into a frozen UI.
    try {
      await retained.store.assertOwnership();
      return await fn(retained.store);
    } finally {
      await this.releaseBackgroundStore(worldId, retained);
    }
  }

  private releaseBackgroundStore(worldId: string, retained: { store: WorldStore; users: number }): Promise<void> {
    return this.accessWorld(async () => {
      if (this.backgroundStores.get(worldId) !== retained) return;
      if (--retained.users > 0) return;
      this.backgroundStores.delete(worldId);
      this.refreshRegistry(retained.store.getBundle());
      if (this.store !== retained.store) await retained.store.close();
    });
  }

  /**
   * Archive a world: it leaves the library without leaving the disk.
   *
   * The folder moves to `archive/<slug>`, whole and unchanged — commit journal, artifacts,
   * lock file and all — so recovery is a move back rather than a restore from anything. That
   * is the point of a world being plain files (SPEC-002): the safe version of delete is a
   * rename, and it costs nothing on the same volume.
   *
   * The store is closed first. Windows will not move a directory holding an open SQLite index,
   * and the failure it gives for that reads as a permissions problem, which it is not.
   *
   * Closing is not on its own enough, because the app is not the only thing that can be holding
   * the folder (issue 288). A media probe is a child process reading an artifact, and Defender
   * and the search indexer take transient handles on anything in a user profile. So the move
   * goes through the same backoff every other exclusive-access operation here uses, and a world
   * that still will not move is *reopened* before the failure is reported: it was closed in order
   * to be archived, it was not archived, and leaving it closed but still in the library would
   * strand the screen on a world nothing has open.
   */
  async archiveWorld(worldId: string): Promise<{ folder: string }> {
    const epoch = this.closeEpoch;
    const dir = await this.findWorldDir(worldId);
    const wasOpen = this.store?.worldId === worldId;
    await this.accessWorld(async () => {
      if (this.closing) throw new Error("the world provider is closing");
      if (this.archivingWorlds.has(worldId)) throw new Error("This world is being archived.");
      if (this.backgroundStores.has(worldId)) throw new Error("Stop background work in this world before archiving it.");
      if (this.store?.worldId === worldId) await this.closeStore();
      this.archivingWorlds.add(worldId);
    });
    try {
      const target = await this.moveToArchive(dir);
      this.appIndex?.removeWorld(worldId);
      return { folder: target };
    } catch (err) {
      // Reopened before the throw, so the refusal the user reads describes a library that is
      // still exactly as it was. Every step after the close is inside this — making `archive/`
      // and reading it can fail too, and a world left closed by one of those is stranded just
      // as thoroughly as one left closed by the rename.
      //
      // Never during shutdown: there is no screen left to strand, and reopening behind a close
      // that has already released the lock would leave the process holding a world it has no
      // remaining opportunity to put down.
      //
      // And never over a world somebody has since opened. Message handlers overlap, so an
      // open-world for a different world can land during the move's backoff — putting this one
      // back on top of it would close the world the screen has just been told about and leave
      // the provider serving one nobody selected, which is a worse version of the strand this
      // reopen exists to prevent.
      if (wasOpen) await this.accessWorld(async () => {
        // Check inside the selection queue, including a close that already finished.
        if (epoch === this.closeEpoch && !this.closing && this.store === null) await this.loadWorldOnce(worldId);
      }).catch(() => {});
      throw err;
    } finally {
      this.archivingWorlds.delete(worldId);
    }
  }

  /** `archive/<slug>`, or a stamped name when something is already there. Returns where it went. */
  private async moveToArchive(dir: string): Promise<string> {
    const archiveRoot = join(this.appRoot, "archive");
    await mkdir(toExtendedLength(archiveRoot), { recursive: true });

    // Archiving the same slug twice must not overwrite the first one — the second gets a
    // stamped name rather than silently replacing what is already in there.
    const slug = basename(dir);
    let target = join(archiveRoot, slug);
    try {
      await stat(toExtendedLength(target));
      target = join(archiveRoot, `${slug}-${this.clock().replace(/[:.]/g, "-")}`);
    } catch {
      /* nothing there under that name — the plain one will do */
    }
    // The same backoff as every other exclusive-access operation on a world (D7): Defender, the
    // search indexer and a media probe all take handles nobody asked them to hold, and each is
    // gone a moment later.
    try {
      await renameWithRetry(dir, target, this.renameDeps);
    } catch (err) {
      /*
       * Only the move is read as "in use", and only here.
       *
       * A folder held open fails with a permissions code, and reporting that verbatim describes a
       * problem nobody has — the world is not read-only, something is reading it. But the same
       * code from `mkdir archive/` above means the opposite: the destination is genuinely out of
       * reach, retrying will not help, and the permissions diagnosis is the useful one. So the
       * translation sits against the rename rather than over everything archiving does.
       */
      if (!HELD_OPEN.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
      throw new Error("something is still using that world's files — nothing moved, so try again in a moment");
    }
    return target;
  }

  /** Media file types the renderer may fetch — nothing else is servable. */
  private static readonly MEDIA_TYPES: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    // A music production's render and an imported track (SPEC-060 R-6, R-8): AAC in MP4.
    ".m4a": "audio/mp4",
    ".pdf": "application/pdf",
  };

  /**
   * Text the renderer may read, and only out of the artifact shelf (issue 477).
   *
   * A markdown or text artifact has no `<img>` to point at it: the viewer has to fetch the bytes
   * and render them itself. That is the whole reason these are here — and the reason they are
   * kept apart from the media map rather than added to it. A world folder is full of markdown
   * that is not an artifact (the bible, every sheet, every canon entry), and this route is
   * loopback HTTP with an open CORS header on it, so "any .md under the world" would be a wider
   * door than the feature asked for. Confined to `artifacts/`, the door is exactly the shelf.
   */
  private static readonly TEXT_TYPES: Record<string, string> = {
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
  };

  /**
   * The content type a world-relative path may be served as, or undefined for "not servable".
   *
   * Sidecars are `<file>.json` and `.json` is in neither map, so an artifact's record stays
   * unreadable over HTTP while its bytes are readable — which is the split the shelf wants.
   */
  private static contentTypeFor(portable: string): string | undefined {
    const ext = portable.slice(portable.lastIndexOf(".")).toLowerCase();
    const media = FsWorldProvider.MEDIA_TYPES[ext];
    if (media !== undefined) return media;
    if (portable.startsWith("exports/")) {
      if (ext === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      if (ext === ".epub") return "application/epub+zip";
      if (ext === ".cbz") return "application/vnd.comicbook+zip";
      // An Arke Player package, so a paired phone can download it and hand it to the Player (233f):
      // the world's edition, a story's package (SPEC-058 R-89; codex on PR 2205), or a graphic novel's.
      if (ext === ".zip" && /^exports\/[^/]+-(?:player|story|comic)-\d{4}-\d{2}-\d{2}(?:-ap_[0-9A-HJKMNP-TV-Z]{26})?(?:-\d+)?\.zip$/.test(portable)) return "application/zip";
    }
    const text = FsWorldProvider.TEXT_TYPES[ext];
    if (text === undefined) return undefined;
    return portable.startsWith("artifacts/") ? text : undefined;
  }

  /**
   * Read-only media for the renderer (design-fidelity pass): any registered world's media
   * files, resolved under the worlds directory with the traversal cases refused outright.
   */
  /** Genesis sandboxes live beside worlds, never inside one — world-less by construction. */
  async genesisDir(genesisId: string): Promise<string> {
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(genesisId)) throw new Error("invalid genesis id");
    const root = join(this.appRoot, ".genesis-v2", genesisId);
    const legacy = join(this.appRoot, ".genesis", genesisId);
    return serializeFileMutation(join(root, "layout"), async () => {
      const dir = join(root, "workspace");
      const currentMarker = await stat(toExtendedLength(join(root, "begun.json"))).catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return null; throw err;
      });
      if (!currentMarker) {
        const legacyMarker = await readFile(toExtendedLength(join(legacy, "begun.json")), "utf8").catch((err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") return null; throw err;
        });
        if (legacyMarker !== null) {
          // The old sandbox was writable by the harness. Only the world's durable
          // authorization can turn its marker into an application-owned receipt.
          try {
            const marker = JSON.parse(legacyMarker) as { worldId?: unknown; requestId?: unknown };
            const worldId = UlidSchema.parse(marker.worldId);
            const worldDir = await this.findWorldDir(worldId);
            const record = FoundingBuildRecordSchema.parse(JSON.parse(await readFile(toExtendedLength(join(worldDir, "build", "build.json")), "utf8")));
            if (record.worldId !== worldId || record.genesisId !== genesisId ||
              (marker.requestId !== undefined && marker.requestId !== record.requestId)) throw new Error("mismatched founding record");
            await atomicWriteFile(join(root, "creation.json"), JSON.stringify({ worldId }) + "\n");
            await atomicWriteFile(join(root, "begun.json"), JSON.stringify({ worldId, requestId: record.requestId }) + "\n");
          } catch {
            throw new Error("The legacy founding handoff needs repair. Open its existing world; this draft cannot begin another world.");
          }
        }
      }
      await mkdir(toExtendedLength(dir), { recursive: true });
      // Old drafts had no control directory. Move only their known content; never promote
      // agent-authored files into application receipts or approval records.
      for (const name of ["draft.json", "draft", "attachments", "previews"]) {
        const source = join(legacy, name);
        const exists = await stat(toExtendedLength(source)).catch((err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") return null; throw err;
        });
        if (exists) {
          const target = join(dir, name);
          const occupied = await stat(toExtendedLength(target)).catch((err: NodeJS.ErrnoException) => {
            if (err.code === "ENOENT") return null; throw err;
          });
          if (occupied) throw new Error("Both old and new founding draft files exist; neither was overwritten.");
          await renameWithRetry(source, target);
        }
      }
      return dir;
    });
  }

  async listGenesisIds(): Promise<string[]> {
    const entries = (await Promise.all([".genesis", ".genesis-v2"].map(folder =>
      readdir(toExtendedLength(join(this.appRoot, folder)), { withFileTypes: true })
        .catch((err: NodeJS.ErrnoException) => { if (err.code === "ENOENT") return []; throw err; })))).flat();
    return [...new Set(entries.filter(entry => entry.isDirectory() && /^[a-z0-9][a-z0-9-]{2,40}$/.test(entry.name)).map(entry => entry.name))];
  }

  async discardGenesis(genesisId: string): Promise<void> {
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(genesisId)) return;
    await WorldChatStore.discard(join(this.appRoot, ".genesis-v2", genesisId, ".conversation"));
    await rm(toExtendedLength(join(this.appRoot, ".genesis", genesisId)), { recursive: true, force: true });
    await rm(toExtendedLength(join(this.appRoot, ".genesis-v2", genesisId)), { recursive: true, force: true });
  }

  async listReferenceImages(slug: string): Promise<WorldImageReference[]> {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return [];
    const bundle = this.store?.getBundle().meta.slug === slug
      ? this.store.getBundle() : (await scanWorld(join(this.worldsDir(), slug))).bundle;
    const images: WorldImageReference[] = [];
    const available = new Map<string, string>();
    for (const image of worldImageReferences(bundle)) {
      const media = await this.serveMedia(slug, image.file);
      if (media) { images.push(image); available.set(image.file, media.path); }
    }
    const aliases = new Set<string>();
    for (const artifact of bundle.artifacts) {
      const sourceFile = artifactReferenceFile(artifact, bundle.referenceTakes);
      if (!sourceFile) continue;
      const file = `artifacts/${artifact.file}`;
      const source = available.get(sourceFile), copy = available.get(file);
      if (!source || !copy) continue;
      // A source path can be regenerated, removed or externally edited. Suppress its filed
      // copy only when both current files still match the artifact's recorded identity.
      const [sourceHash, copyHash] = await Promise.all([hashMedia(source), hashMedia(copy)]);
      if (sourceHash && sourceHash === copyHash && sourceHash.startsWith(artifact.hash)) aliases.add(file);
    }
    return images.filter(image => !aliases.has(image.file));
  }

  async serveMedia(slug: string, relPath: string): Promise<{ path: string; contentType: string } | null> {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return null;
    const portable = relPath.replace(/\\/g, "/");
    if (portable.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) return null;
    const contentType = FsWorldProvider.contentTypeFor(portable);
    if (contentType === undefined) return null;
    const abs = join(this.worldsDir(), slug, fromPortable(portable));
    try {
      const root = await realpath(toExtendedLength(join(this.worldsDir(), slug)));
      const target = await realpath(toExtendedLength(abs));
      const rel = relative(root, target);
      if (rel.startsWith("..") || isAbsolute(rel)) return null;
      const info = await stat(toExtendedLength(abs));
      if (!info.isFile()) return null;
    } catch {
      return null;
    }
    return { path: toExtendedLength(abs), contentType };
  }

  /**
   * Read-only media from a genesis sandbox — the look preview, before any world exists
   * (SPEC-031 R-50). Same guarding as `serveMedia`, different root: sandboxes live under
   * `.genesis-v2/`, deliberately outside the worlds directory.
   *
   * Media only — a sandbox holds a look preview and nothing a text viewer would open, so the
   * artifact-shelf text types (issue 477) deliberately do not reach here.
   */
  async serveGenesisMedia(genesisId: string, relPath: string): Promise<{ path: string; contentType: string } | null> {
    if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(genesisId)) return null;
    const portable = relPath.replace(/\\/g, "/");
    if (portable.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) return null;
    const ext = portable.slice(portable.lastIndexOf(".")).toLowerCase();
    const contentType = FsWorldProvider.MEDIA_TYPES[ext];
    if (contentType === undefined) return null;
    const workspace = join(this.appRoot, ".genesis-v2", genesisId, "workspace");
    const privateMedia = /^media\/[a-f0-9]{64}\.(png|jpg|webp|wav|mp3|flac)$/.test(portable);
    const root = privateMedia ? join(dirname(workspace), "media") : workspace;
    const abs = privateMedia ? join(root, basename(portable)) : join(root, fromPortable(portable));
    try {
      const rel = relative(await realpath(root), await realpath(abs));
      if (rel.startsWith("..") || isAbsolute(rel)) return null;
      const info = await stat(toExtendedLength(abs));
      if (!info.isFile()) return null;
    } catch {
      return null;
    }
    return { path: toExtendedLength(abs), contentType };
  }

  async reconcileExternalEdit(worldId: string, path: string): Promise<WorldBundle> {
    if (!this.store || this.store.worldId !== worldId) await this.loadWorld(worldId);
    await this.store!.reconcileExternalEdit(path);
    return this.store!.getBundle();
  }

  close(): Promise<void> {
    if (this.closeAttempt) return this.closeAttempt;
    this.closing = true;
    this.closeEpoch++;
    this.closeAttempt = (async () => {
      await this.worldAccessTail;
      const retained = [...this.backgroundStores.values()].map(held => held.store).filter(store => store !== this.store);
      this.backgroundStores.clear();
      const closed = await Promise.allSettled([this.closeStore(), ...retained.map(store => store.close())]);
      try {
        this.appIndex?.close();
      } catch {
        /* cache */
      }
      this.appIndex = null;
      this.appIndexReady = false;
      const failed = closed.filter((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failed.length === 1) throw failed[0]!.reason;
      if (failed.length > 1) throw new AggregateError(failed.map(result => result.reason), `World stores could not all close cleanly: ${failed.map(result => String(result.reason)).join("; ")}`);
    })().finally(() => {
      // A later explicit load may reuse the provider, but overlapping closes share this drain.
      this.closing = false;
      this.closeAttempt = null;
    });
    return this.closeAttempt;
  }

  /** Read-only scan of an arbitrary world directory — the corpus/tests entry point. */
  static scanDirectory(dir: string) {
    return scanWorld(dir);
  }
}

/** `work`'s outcome, or the signal's reason as soon as it aborts; `work` itself carries on. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    work.then(
      (value) => { signal.removeEventListener("abort", abort); resolve(value); },
      (error: unknown) => { signal.removeEventListener("abort", abort); reject(error); },
    );
  });
}
