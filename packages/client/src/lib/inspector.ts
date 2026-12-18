import type { ExtensionCatalogue } from "@arke-studio/contracts";

export type InspectorPrefs = {
  version: 2;
  placement: "sheet" | "pinned" | "hidden";
  sensitivity: "high" | "normal" | "low";
};
export const defaults: InspectorPrefs = { version: 2, placement: "sheet", sensitivity: "normal" };

export function preferenceKey(id: string, world?: string) {
  return "arke.extensions/" + id + "/inspector/" + (world ?? "profile");
}

export function readPrefs(raw: string | null): InspectorPrefs | null {
  if (!raw) return null;
  try {
    const item = JSON.parse(raw);
    const { placement, sensitivity } = item;
    if (item.version === 1 && typeof item.pinned === "boolean")
      return { ...defaults, placement: item.pinned ? "pinned" : "sheet" };
    if (item.version !== 2 || !["pinned", "sheet", "hidden"].includes(placement) ||
        !["high", "normal", "low"].includes(sensitivity)) return null;
    return { version: 2, placement, sensitivity };
  } catch { return null; }
}

type StorageLike = Pick<Storage, "getItem" | "removeItem" | "setItem">;
export function preferences(storage: StorageLike, id: string, world?: string) {
  const fallback = readPrefs(storage.getItem(preferenceKey(id))) ?? defaults;
  return world ? readPrefs(storage.getItem(preferenceKey(id, world))) ?? fallback : fallback;
}

export function savePreferences(storage: StorageLike, id: string, world: string | undefined, value: InspectorPrefs | null) {
  const key = preferenceKey(id, world);
  if (!value) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify({ version: 2, placement: value.placement, sensitivity: value.sensitivity }));
}

export function devicePreferences(id: string, world?: string) {
  try { return preferences(localStorage, id, world); }
  catch { return defaults; }
}

// Settings may open over a mounted chapter. Notify it here and listen for
// other tabs, where the browser delivers a storage event instead.
export function subscribeInspectorPrefs(refresh: () => void) {
  const changed = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("arke.extensions/")) refresh();
  };
  window.addEventListener("storage", changed);
  window.addEventListener("arke-inspector-settings", refresh);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("arke-inspector-settings", refresh);
  };
}

export function updateDevicePreferences(id: string, world: string | undefined, value: InspectorPrefs | null) {
  savePreferences(localStorage, id, world, value);
  window.dispatchEvent(new Event("arke-inspector-settings"));
}

export function inspectors(catalogue?: ExtensionCatalogue) {
  if (catalogue?.status !== "ready") return [];
  return catalogue.packages.flatMap(pack => "enabled" in pack && pack.enabled
    ? (pack.panels ?? []).map(panel => ({ id: pack.id + "/" + panel.id, revision: pack.revision, panel }))
    : []);
}

// Report positions only. No text or identifiers leave this browser or enter preferences.
export function repetitions(body: string, sensitivity: InspectorPrefs["sensitivity"]) {
  if (body.length > 128_000) throw new Error("Chapter too long.");
  const n = { high: 2, normal: 3, low: 5 }[sensitivity];
  const words = body.normalize().toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const first = new Map<string, number>();
  const notes: string[] = [];
  for (let i = 0; i + n <= words.length; i++) {
    const key = words.slice(i, i + n).join(" ");
    const earlier = first.get(key);
    if (earlier === undefined) first.set(key, i);
    else if (i - earlier >= n) {
      notes.push("Words " + (i + 1) + "–" + (i + n) + " repeat words " + (earlier + 1) + "–" + (earlier + n) + ".");
      if (notes.length === 10) break;
      i += n - 1;
    }
  }
  return notes;
}
