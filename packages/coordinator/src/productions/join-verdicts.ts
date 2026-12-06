import { readFile } from "node:fs/promises";
import { cutJoins, JoinVerdictRecordSchema, type CutJoin, type JoinVerdictInput, type JoinVerdictRecord, type ProductionBundle } from "@arke-studio/contracts";
import { audioWorldPath } from "../audio/storage.js";
import { appendFlushed } from "../flushed-append.js";
import { WorldStateStaleError, type WorldStatePrecondition, type WorldStore } from "../world/store.js";

/*
 * The verdicts on a cut's joins (issue 3451), kept beside the cut in
 * `productions/<id>/join-verdicts.jsonl` as a take's checks are kept beside its takes. A film's
 * third chapter went to its owner with people or props jumping at nine of sixteen joins: Arke was
 * told to look at every cut and say whether it held, nothing required it to, and nothing kept the
 * answer, so the next cut of the chapter began from no record of which joins anyone had seen.
 */

/** Said when a verdict names a join the cut no longer has: the two frames it was a verdict on are not the ones playing. */
export const JOIN_CHANGED = "A join named here is not in the cut as it stands: either side of it was edited after its page was made. Ask cut_contact_sheet for the joins again and judge what it shows.";

/** The joins of a production's saved cut, in the order they play; none where no cut has been saved. */
export function savedCutJoins(production: ProductionBundle | undefined): CutJoin[] {
  return production?.timeline?.status === "ready" ? cutJoins(production, production.timeline.timeline) : [];
}

/** The join each verdict names, as the cut has it now, or null when any one of them is gone. */
export function joinsNamed(production: ProductionBundle | undefined, verdicts: readonly Pick<JoinVerdictInput, "key">[]): CutJoin[] | null {
  const byKey = new Map(savedCutJoins(production).map((join) => [join.key, join]));
  const named = verdicts.map((verdict) => byKey.get(verdict.key));
  return named.every((join): join is CutJoin => join !== undefined) ? named : null;
}

/**
 * File a card's verdicts: one line a join, appended and flushed together. Every verdict must
 * still be of a join the cut has, checked inside the write, so a card approved after an edit to
 * either side of a join is refused as stale and files nothing. A card run a second time, as
 * recovery may after a crash hid its first answer, finds its own lines and files nothing more.
 */
export async function fileJoinVerdicts(store: WorldStore, productionId: string, verdicts: readonly JoinVerdictInput[],
  options: { by: string; requestId: string; precondition?: WorldStatePrecondition }): Promise<{ filed: number }> {
  return store.ownedWrite(async () => {
    const stale = options.precondition?.();
    if (stale) throw new WorldStateStaleError(stale);
    const joins = joinsNamed(store.getBundle().productions.find((candidate) => candidate.meta.id === productionId), verdicts);
    if (joins === null) throw new WorldStateStaleError(JOIN_CHANGED);
    const path = await audioWorldPath(store.dir, `productions/${productionId}/join-verdicts.jsonl`, true);
    const raw = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });
    // A torn last line is left for repair rather than glued to the next record.
    if (raw && !raw.endsWith("\n")) throw new Error("The join verdicts need repair before more are filed.");
    const filedBefore = raw.split("\n").some((line) => {
      if (!line.includes(options.requestId)) return false;
      try { return (JSON.parse(line) as { requestId?: unknown }).requestId === options.requestId; } catch { return false; }
    });
    if (filedBefore) return { filed: 0 };
    const ts = store.now();
    const side = (value: CutJoin["before"]) => ({ clipId: value.clipId, takeId: value.takeId, frameSec: value.frameSec });
    const records: JoinVerdictRecord[] = verdicts.map((verdict, i) => JoinVerdictRecordSchema.parse({ schemaVersion: 1, ts, key: verdict.key,
      before: side(joins[i]!.before), after: side(joins[i]!.after), verdict: verdict.verdict, ...(verdict.note !== undefined ? { note: verdict.note } : {}),
      by: options.by, requestId: options.requestId }));
    await appendFlushed(path, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
    return { filed: records.length };
  });
}
