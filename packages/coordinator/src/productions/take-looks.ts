import { readFile } from "node:fs/promises";
import { canonicalJson, takeCheckSource, takeLookKey, takeLookPhotos, takeLookShot, takeLookTrim, TakeLookRecordSchema,
  type ProductionBundle, type Take, type TakeLookInput, type TakeLookKits, type TakeLookRecord } from "@arke-studio/contracts";
import { audioWorldPath } from "../audio/storage.js";
import { appendFlushed } from "../flushed-append.js";
import { tryWorkingReturn } from "./working-return.js";
import { WorldStateStaleError, type WorldStatePrecondition, type WorldStore } from "../world/store.js";

/*
 * The looks at a take's acting (issue 3452), kept beside the takes in
 * `productions/<id>/take-looks.jsonl` as their checks are. A film's chapter went to its owner with a
 * man standing motionless for seven seconds and a hurt line played smiling, after every take had
 * passed checks that measured everything but a body and a face; and when someone did look, nothing
 * kept what they saw beside the take.
 */

/** Said when a look names a take as it no longer stands: what its strip showed is not what plays. */
export const TAKE_LOOK_CHANGED = "A take named here is not as its strip showed it: the take, its trim, or the shot's words it was judged against (its performance note, description, camera words or whereabouts) changed after the strip was made. Ask take_strip for it again and judge what it shows.";

/** Said when a person's main photo was replaced between the strip and filing (issue 3498): the faces were held against another face. */
export const TAKE_LOOK_PHOTO_CHANGED = "A person's main photo changed after the take's strip was made, so its faces were held against another photo. Ask take_strip for it again and judge its likeness against the photo it shows now.";

/** The take each look names, as the production has it now, or null when any one of them is gone. */
export function takesLooked(production: ProductionBundle | undefined, looks: readonly Pick<TakeLookInput, "key">[]): Take[] | null {
  if (!production) return null;
  const byKey = new Map(production.takes.flatMap((take) => {
    const key = takeLookKey(production, take);
    return key === null ? [] : [[key, take] as const];
  }));
  const named = looks.map((look) => byKey.get(look.key));
  return named.every((take): take is Take => take !== undefined) ? named : null;
}

/**
 * The photos each look's take is held against now, by its key (issue 3498): what its strip opens on
 * (`takeLookPhotos`). Null when a look names no take as it stands. A card freezes these when it is
 * made, and its strip is named by them, so the photos filed are the ones the strip showed.
 */
export function takeLookPhotosByKey(kits: TakeLookKits, production: ProductionBundle | undefined, looks: readonly Pick<TakeLookInput, "key">[]): Record<string, Record<string, string>> | null {
  const takes = takesLooked(production, looks);
  if (production === undefined || takes === null) return null;
  return Object.fromEntries(looks.map((look, i) => {
    const place = takeLookShot(production, takes[i]!);
    return [look.key, place === null ? {} : takeLookPhotos(kits, place.shot)];
  }));
}

/**
 * File a card's looks: one line a take, appended and flushed together. Every look must still be of
 * a take as its strip showed it, checked inside the write, so a card approved after a trim, or an
 * edit to the shot's words it was judged against, is refused as stale and files nothing. A card run a second time files only the
 * looks whose own lines are not in the record, as a join's verdicts are (`fileJoinVerdicts`): an
 * append cut short can end on a whole line, so one line of a card is not the whole card.
 *
 * `photos` are the photos the card was made against, by key (review of PR 3499). A main photo
 * replaced since makes the card stale, rather than filing the new photo as if the faces had been
 * held against it. Without them the photos now are recorded.
 */
export async function fileTakeLooks(store: WorldStore, productionId: string, looks: readonly TakeLookInput[],
  options: { by: string; requestId: string; precondition?: WorldStatePrecondition; photos?: Readonly<Record<string, Record<string, string>>> | undefined }): Promise<{ filed: number }> {
  const filed = await store.ownedWrite(async () => {
    const stale = options.precondition?.();
    if (stale) throw new WorldStateStaleError(stale);
    const bundle = store.getBundle(), production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
    const now = takeLookPhotosByKey(bundle, production, looks), takes = takesLooked(production, looks);
    if (production === undefined || takes === null || now === null) throw new WorldStateStaleError(TAKE_LOOK_CHANGED);
    if (looks.some((look) => { const frozen = options.photos?.[look.key]; return frozen !== undefined && canonicalJson(frozen) !== canonicalJson(now[look.key] ?? {}); })) {
      throw new WorldStateStaleError(TAKE_LOOK_PHOTO_CHANGED);
    }
    const path = await audioWorldPath(store.dir, `productions/${productionId}/take-looks.jsonl`, true);
    const raw = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });
    // A torn last line is left for repair rather than glued to the next record.
    if (raw && !raw.endsWith("\n")) throw new Error("The take looks need repair before more are filed.");
    const kept = new Set<string>();
    for (const line of raw.split("\n")) {
      if (!line.includes(options.requestId)) continue;
      try {
        const record = JSON.parse(line) as { requestId?: unknown; key?: unknown };
        if (record.requestId === options.requestId && typeof record.key === "string") kept.add(record.key);
      } catch { /* A line that does not parse is the scan's to name; it is no look of this card. */ }
    }
    const ts = store.now();
    const records: TakeLookRecord[] = looks.flatMap((look, i) => {
      if (kept.has(look.key)) return [];
      const take = takes[i]!, { key, ...answers } = look;
      return [TakeLookRecordSchema.parse({ schemaVersion: 1, ts, key, takeId: take.id, shotId: take.coversShots[0],
        sourceHash: takeCheckSource(production.takes, take)!.hash, trimInSec: takeLookTrim(production, take),
        // The photos the faces were held against (issue 3498), so a photo replaced later stales the likeness alone.
        ...answers, likenessPhotos: now[key] ?? {}, by: options.by, requestId: options.requestId })];
    });
    if (records.length > 0) await appendFlushed(path, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
    return records;
  });
  for (const record of filed) await tryWorkingReturn(store, productionId, record.takeId);
  return { filed: filed.length };
}
