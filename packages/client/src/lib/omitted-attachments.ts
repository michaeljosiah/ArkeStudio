import { useSyncExternalStore } from "react";

/**
 * The attachments an author has stopped referring to, kept with their conversation on this device
 * (issue 3419).
 *
 * A conversation's composer offers the files the conversation holds as chips, and every chip goes
 * with the next line said. "Stop referring to …" takes a chip off. That choice was kept with the
 * window's other presentation state (lib/global-chat.ts), which lasts a session: a restart forgot
 * it. One World Chat conversation's fourteen old files, taken off one by one, were back after each
 * update and rode along with every message, so each turn spent Arke's image budget preparing
 * pictures nobody had asked about.
 *
 * Only the ids, keyed by world and conversation. The files stay in the conversation, and anything
 * already said about one stays checkable: this is the author's choice on this device, not a fact
 * about the world, so nothing is written into the world for it. A record is pruned to the files its
 * conversation still holds whenever it changes, and past a few hundred conversations the one left
 * longest goes first, so it cannot grow with use.
 */

const KEY = "arke.omitted-attachments.v1";
/** Conversations remembered, the one changed longest ago going first. */
const CONVERSATIONS = 300;
const NONE: ReadonlySet<string> = new Set();

type Kept = { ids: readonly string[]; at: number };
/** What the device holds, read once; a restart reads it again. Ordered oldest change first. */
let kept: Map<string, Kept> | null = null;
/** One set per conversation until it changes, so a composer redraws only when it has to. */
const sets = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();

function deviceStorage(): Storage | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function load(): Map<string, Kept> {
  if (kept !== null) return kept;
  kept = new Map();
  try {
    const raw = JSON.parse(deviceStorage()?.getItem(KEY) ?? "null") as { version?: unknown; conversations?: unknown } | null;
    if (raw?.version !== 1 || typeof raw.conversations !== "object" || raw.conversations === null) return kept;
    for (const [key, value] of Object.entries(raw.conversations as Record<string, unknown>)) {
      const row = value as { ids?: unknown; at?: unknown } | null;
      if (!Array.isArray(row?.ids) || typeof row.at !== "number") continue;
      const ids = row.ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 200);
      if (ids.length > 0) kept.set(key, { ids, at: row.at });
    }
  } catch {
    // Unreadable storage keeps nothing; a chip taken off still stays off for this session.
  }
  return kept;
}

function save(all: Map<string, Kept>): void {
  try {
    deviceStorage()?.setItem(KEY, JSON.stringify({ version: 1, conversations: Object.fromEntries(all) }));
  } catch {
    // Full or private storage: held in memory for the session, as it was before.
  }
}

const keyOf = (worldId: string, conversationId: string) => `${worldId}:${conversationId}`;

/** What this conversation's composer leaves out. The same set until it changes. */
export function omittedAttachments(worldId: string | undefined, conversationId: string | null | undefined): ReadonlySet<string> {
  if (!worldId || !conversationId) return NONE;
  const key = keyOf(worldId, conversationId);
  let set = sets.get(key);
  if (set === undefined) {
    set = new Set(load().get(key)?.ids ?? []);
    sets.set(key, set);
  }
  return set;
}

/**
 * Stop referring to one attachment in this conversation, for good on this device. `attached` is
 * every attachment the conversation holds now; one it no longer holds is let go of here.
 */
export function omitAttachment(worldId: string, conversationId: string, attachmentId: string, attached: readonly string[]): void {
  const key = keyOf(worldId, conversationId);
  const all = load();
  const holds = new Set(attached);
  const ids = [...new Set([...(all.get(key)?.ids ?? []), attachmentId])].filter((id) => holds.has(id));
  // Put back at the end, so the map's order stays the order of change.
  all.delete(key);
  if (ids.length > 0) all.set(key, { ids, at: Date.now() });
  for (const oldest of all.keys()) {
    if (all.size <= CONVERSATIONS) break;
    all.delete(oldest);
  }
  sets.delete(key);
  save(all);
  for (const listener of listeners) listener();
}

/** Another window of this app on this device changed the record: read it again. */
function onStorage(event: StorageEvent): void {
  if (event.key !== KEY && event.key !== null) return;
  kept = null;
  sets.clear();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) globalThis.window?.addEventListener?.("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) globalThis.window?.removeEventListener?.("storage", onStorage);
  };
}

/** The set a composer leaves out of its chips and its sends, redrawn when it changes. */
export function useOmittedAttachments(worldId: string | undefined, conversationId: string | null | undefined): ReadonlySet<string> {
  const read = () => omittedAttachments(worldId, conversationId);
  return useSyncExternalStore(subscribe, read, read);
}

/** Test hook: forget what was read, as a restart does. What was saved stays saved. */
export function __forgetOmittedAttachmentsForTest(): void {
  kept = null;
  sets.clear();
}
