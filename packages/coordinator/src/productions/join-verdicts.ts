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
 * either side of a join is refused as stale and files nothing.
 *
 * A card run a second time, as recovery may after a crash hid its first answer, files the
 * verdicts whose own lines are not in the record, and says how many that was. It was first taken
 * as filed whole for having any one line there. An append cut short can end on a whole line, with
 * the card's first verdicts kept and none of the rest, and the card then answered that every join
 * was filed while Joins went on asking for the ones that were not (review of PR 3479). Lines
 * already there are never written again or over: once this returns, each verdict of the card is
 * in the record once.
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
    // This card's lines by the join each is of. Counted, not only seen: a card may look twice at one join.
    const kept = new Map<string, number>();
    for (const line of raw.split("\n")) {
      if (!line.includes(options.requestId)) continue;
      try {
        const record = JSON.parse(line) as { requestId?: unknown; key?: unknown };
        if (record.requestId === options.requestId && typeof record.key === "string") kept.set(record.key, (kept.get(record.key) ?? 0) + 1);
      } catch { /* A line that does not parse is the scan's to name; it is no verdict of this card. */ }
    }
    const ts = store.now();
    const side = (value: CutJoin["before"]) => ({ clipId: value.clipId, takeId: value.takeId, frameSec: value.frameSec });
    const records: JoinVerdictRecord[] = verdicts.flatMap((verdict, i) => {
      const here = kept.get(verdict.key) ?? 0;
      if (here > 0) { kept.set(verdict.key, here - 1); return []; }
      return [JoinVerdictRecordSchema.parse({ schemaVersion: 1, ts, key: verdict.key,
        before: side(joins[i]!.before), after: side(joins[i]!.after), verdict: verdict.verdict, ...(verdict.note !== undefined ? { note: verdict.note } : {}),
        by: options.by, requestId: options.requestId })];
    });
    if (records.length > 0) await appendFlushed(path, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
    return { filed: records.length };
  });
}
