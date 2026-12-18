import type { Capability, WorldBundle, WorldSummary, WorldImageReference } from "@arke-studio/contracts";
import type { ProposalManager } from "./gate/proposals.js";
import type { WorldStore, WorldStoreOpenProgress } from "./world/store.js";

/**
 * Reads the world model (SPEC-001 §2.6). SPEC-002 replaced the SPEC-001 mock with the real
 * filesystem provider (`world/provider.ts`); this interface is what the coordinator holds.
 * Optional capabilities arrived with SPEC-002 — a provider without them simply cannot create
 * or reconcile, and the coordinator degrades accordingly.
 */
export interface WorldProvider {
  setExtensionRegistry?(registry: import("./extensions/registry.js").ExtensionRegistry | null): void;
  /** Reject harness scratch paths inside any managed or archived world, including directory aliases. */
  assertWritingScratch?(path: string): Promise<void>;
  listWorlds(): Promise<WorldSummary[]>;
  /** Read-only image catalogue; opens no second store and acquires no world lock. */
  listReferenceImages?(slug: string): Promise<WorldImageReference[]>;
  /** `onProgress` hears how far opening the store has got, when there is one to open (issue 1844). */
  loadWorld(worldId: string, opts?: { onProgress?: (progress: WorldStoreOpenProgress) => void }): Promise<WorldBundle>;
  createWorld?(input: {
    creationId?: string;
    name: string;
    logline?: string;
    tone?: string;
    genre?: string;
    artDirection?: string;
    bible?: string;
    /** The genesis card's models (design turn 153), written into world.json. */
    models?: Partial<Record<Capability, string>>;
  }): Promise<{ worldId: string; slug: string }>;
  /** Move a world out of the library into `archive/`, whole. Returns where it went. */
  archiveWorld?(worldId: string): Promise<{ folder: string }>;
  /**
   * Copy the sample world shipped with this build into the library under a fresh identity
   * (SPEC-016 R-6). Where the build keeps it is the shell's business, not the provider's.
   */
  installSampleWorld?(sourceDir: string, signal?: AbortSignal): Promise<{ worldId: string; slug: string; name: string }>;
  reconcileExternalEdit?(worldId: string, path: string): Promise<WorldBundle>;
  /**
   * The open world took newer Bible bytes for an ungated file and needs no decision (R-BIBLE-6).
   *
   * Nothing is wrong, nobody has to reconcile, and the only correct response is to redraw.
   */
  onWorldAdopted?(cb: (worldId: string) => void): void;
  onWorldLockError?(cb: (worldId: string, message: string, consecutive: number) => void): void;
  /** The accept gate over the open world (SPEC-004). Null until a world is open. */
  gate?(): ProposalManager | null;
  /** The open store itself (SPEC-005: the world-query tool reads through it). */
  openStore?(): WorldStore | null;
  /** Refresh the selected world's bundle and cached summary without opening or selecting a world. */
  refreshOpenWorld?(worldId: string): WorldBundle | null;
  /**
   * Run against a world's locked store without changing which world the renderer has open.
   * Used by durable background jobs whose owner may not be the selected world.
   * Selection changes wait for the callback. Use its supplied store; do not recursively
   * call provider selection/scoped-store methods from inside the callback.
   */
  withWorldStore?<T>(worldId: string, fn: (store: WorldStore) => Promise<T>): Promise<T>;
  /** Retain one owned store for a background operation without pinning renderer selection.
   * Navigation and scoped writes reuse this store; release closes it when no reader owns it.
   * Shutdown still closes retained stores. Archiving a retained world is refused. An aborted
   * `signal` stops the wait for the store; a turn reached after that retains nothing. */
  withBackgroundWorldStore?<T>(worldId: string, fn: (store: WorldStore) => Promise<T>, options?: { signal?: AbortSignal }): Promise<T>;
  /** True for selected or retained worlds, so reopening does not recover live work as abandoned. */
  isWorldLoaded?(worldId: string): boolean;
  /**
   * Resolve a world-relative media file for the renderer (design-fidelity pass): read-only,
   * traversal-guarded, media extensions only. Null when the file is not servable.
   */
  serveMedia?(slug: string, relPath: string): Promise<{ path: string; contentType: string } | null>;
  /** The same, from a genesis sandbox — the look preview exists before any world (SPEC-031 R-50). */
  serveGenesisMedia?(genesisId: string, relPath: string): Promise<{ path: string; contentType: string } | null>;
  /**
   * Where a world lives on disk, without opening it. The founding build's recovery reads
   * `build/build.json` from here at startup (SPEC-031 R-32) — a fold over files, never a
   * scan-priced store open per world.
   */
  worldDir?(worldId: string): Promise<string>;
  /** A sandbox directory for a genesis conversation — created on first use, world-less. */
  genesisDir?(genesisId: string): Promise<string>;
  listGenesisIds?(): Promise<string[]>;
  /** Remove a genesis sandbox — the conversation began a world or was abandoned. */
  discardGenesis?(genesisId: string): Promise<void>;
  close?(): Promise<void>;
}
