import { z } from "zod";
import { AcousticWordSchema } from "./audiobook-word-timing.js";
import { IsoDateTimeSchema, Sha256Schema, ShotIdSchema, TakeIdSchema } from "./ids.js";
import type { Take } from "./take.js";

/**
 * What is measured of a take when it comes back (design turns 287 and 288c): the checks a person
 * would otherwise make by watching it, run the same way every time. Gold on Gold's first Wan pass
 * was watched shot by shot and still went out with a cut inside a take, two voices nobody wrote
 * near the ends of takes, camera that drifted and never breathed, and lines laid off the take's
 * voice; each of those is a number, and a number is a check (turn 286 rule 2).
 *
 * Only measured items are here. The looked ones of turn 287's list (the face against the sheet,
 * hands, the joins, the production's own lines) are Arke's, with the continuity skill and the
 * frames, until a later slice makes them checks too. How a take is acted is half of each (issue
 * 3452): stillness is measured here, and the look at the acting is filed beside it
 * (`take-looks.ts`). So is the world outside a window (issue 3502): a parked car that rolls slides
 * its street past a cabin that holds, which the outside measures and the look's set answer sees.
 */
export const TAKE_CHECKS = ["lip-sync", "words", "unwritten-voice", "cuts-inside", "camera", "light", "stillness", "outside"] as const;
export const TakeCheckIdSchema = z.enum(TAKE_CHECKS);
export type TakeCheckId = z.infer<typeof TakeCheckIdSchema>;

/** The list's labels, as the take's panel shows them. */
export const TAKE_CHECK_NAMES: Readonly<Record<TakeCheckId, string>> = {
  "lip-sync": "Lip sync",
  words: "Words",
  "unwritten-voice": "Voice nobody wrote",
  "cuts-inside": "Cuts inside",
  camera: "Camera",
  light: "Light",
  stillness: "Stillness",
  outside: "Outside",
};

/**
 * The items added after take checks were first recorded. A record from before one says nothing of
 * it, so it owes it: listed and counted as not checked until it is measured, and measured alone,
 * laid into the record it completes. Read as the record it was, a take checked before stillness
 * showed all its checks passed with no stillness at all, and the bench checks on sight only a take
 * with no record (review of PR 3495). The outside (issue 3502) is owed the same way.
 */
export const LATER_TAKE_CHECKS: ReadonlySet<TakeCheckId> = new Set(["stillness", "outside"]);

/**
 * The items a take is not used with (turn 287's hard items); camera, light, stillness and the
 * outside are advice. The outside is a fix only where the shot's words say the place stands still,
 * and even then it is measured over parts of the picture, not a window found in it: a camera that
 * moves through a parked car moves the cabin against the view, and the look at the take is where
 * a fix is confirmed before the take is put aside.
 */
export const HARD_TAKE_CHECKS: ReadonlySet<TakeCheckId> = new Set(["lip-sync", "words", "unwritten-voice", "cuts-inside"]);

export const TakeCheckSchema = z
  .object({
    id: TakeCheckIdSchema,
    result: z.enum(["pass", "fix"]),
    /** The figure or the few words the list shows beside the label: "0 ms", "at 7.6 s", "handheld · 7 px". */
    says: z.string().min(1).max(80),
    /** Where the take could end to leave out what failed: a voice nobody wrote after the line. */
    endAtSec: z.number().finite().positive().optional(),
  })
  .strict();
export type TakeCheck = z.infer<typeof TakeCheckSchema>;

/**
 * Why an item was not measured: the take has nothing for it to measure, or the host cannot. A
 * shot whose sound is the song is `sung`: its words are lyrics nobody wrote into the shot, and a
 * voice in it is the point, not a fault (codex on PR 3306). A shot that names nobody has nobody
 * to hold still (`no-person`, issue 3452): a view of a street that does not move is a view.
 */
export const TakeCheckSkipSchema = z
  .object({
    id: TakeCheckIdSchema,
    reason: z.enum(["no-sound", "no-line", "sung", "no-voice-sent", "no-neighbour", "unavailable", "no-person"]),
  })
  .strict();
export type TakeCheckSkip = z.infer<typeof TakeCheckSkipSchema>;

export const ReturnSpeechSchema = z.object({
  startSec: z.number().finite().nonnegative(), endSec: z.number().finite().positive(),
  words: z.array(AcousticWordSchema).max(512),
}).strict().refine(value => value.endSec > value.startSec && value.words.every((word, i) =>
  word.endSec > word.startSec && word.endSec <= value.endSec - value.startSec + .025 &&
  (!i || word.startSec >= value.words[i - 1]!.startSec)));

/**
 * One take's checks, a line of `productions/<id>/take-checks.jsonl`. Beside the take, never in it:
 * a take is the immutable record of what was asked and what came back, and a measurement made
 * afterwards is neither (as `media-info.json` is, #253). The newest line for a take is its checks,
 * and only while `sourceHash` is the take's media.
 */
export const TakeChecksRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.literal("after-take"),
    ts: IsoDateTimeSchema,
    takeId: TakeIdSchema,
    shotId: ShotIdSchema,
    /** The hash of the clip measured when it was checked (a segment's is its pass's), in the take's own form. */
    sourceHash: Sha256Schema,
    items: z.array(TakeCheckSchema).max(TAKE_CHECKS.length),
    skipped: z.array(TakeCheckSkipSchema).max(TAKE_CHECKS.length),
    /** SPEC-069 R-31, R-65. The source interval and its locally measured, interval-relative words. */
    returnSpeech: ReturnSpeechSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = [...value.items.map(item => item.id), ...value.skipped.map(item => item.id)];
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "A check is measured or skipped once." });
  });
export type TakeChecksRecord = z.infer<typeof TakeChecksRecordSchema>;

/**
 * Where a take's picture is, for its checks: its own clip, or its range of the pass it is a
 * segment of. A board or scene pass lands as one clip and a segment take a shot, and on Gold on
 * Gold every chosen take was such a segment; checking only clips of their own checked none of
 * them (0.5.135). Null for a take the checks do not measure: a still, a voice, a pass covering
 * several shots, a crop of a sheet, or a clip with no recorded hash.
 */
export function takeCheckSource(takes: readonly Take[], take: Take): { mediaTakeId: string; media: string; hash: string; startSec: number; endSec: number | null } | null {
  if (take.kind !== "clip" || take.coversShots.length !== 1 || take.panel !== undefined) return null;
  if (take.segment !== undefined) {
    const segment = take.segment, pass = takes.find(candidate => candidate.id === segment.passTakeId);
    if (!pass || pass.kind !== "clip" || typeof pass.media !== "string" || pass.mediaHash === undefined || segment.outSec <= segment.inSec) return null;
    return { mediaTakeId: pass.id, media: pass.media, hash: pass.mediaHash, startSec: segment.inSec, endSec: segment.outSec };
  }
  if (typeof take.media !== "string" || take.mediaHash === undefined) return null;
  return { mediaTakeId: take.id, media: take.media, hash: take.mediaHash, startSec: 0, endSec: null };
}

/** Whether the checks measure a take: a clip of one shot whose picture can be found and fenced. */
export function takeIsCheckable(takes: readonly Take[], take: Take): boolean {
  return takeCheckSource(takes, take) !== null;
}

/** A take's checks, when they were made of the media it has now. */
export function currentTakeChecks(production: { takeChecks?: Readonly<Record<string, TakeChecksRecord>>; takes: readonly Take[] }, take: Take): TakeChecksRecord | null {
  const record = production.takeChecks?.[take.id], source = takeCheckSource(production.takes, take);
  return record !== undefined && source !== null && record.sourceHash === source.hash ? record : null;
}

/**
 * The count beside the take: how many items passed, of how many the take has to be measured on.
 * An item the host could not measure counts, and as not passed. It used to be left out, so a take
 * whose words could not be read showed "3 of 3" in green with the one check that mattered missing
 * from the list. So does an item the record is from before, until it is measured. An item the take
 * has nothing for (no line, no sound, a sung shot, no read sent, no neighbour, nobody named) is not
 * owed and is not counted.
 */
export function takeChecksCount(record: TakeChecksRecord): { passed: number; of: number; hardToFix: number; unchecked: number } {
  const passed = record.items.filter(item => item.result === "pass").length;
  const hardToFix = record.items.filter(item => item.result === "fix" && HARD_TAKE_CHECKS.has(item.id)).length;
  const unchecked = takeChecksUnchecked(record).length;
  return { passed, of: record.items.length + unchecked, hardToFix, unchecked };
}

/** The items a take should have been measured on and was not, in the list's order: the host could not, or the record is from before them. */
export function takeChecksUnchecked(record: TakeChecksRecord): TakeCheckId[] {
  const unavailable = new Set(record.skipped.filter(item => item.reason === "unavailable").map(item => item.id)), owed = new Set(takeChecksOwed(record));
  return TAKE_CHECKS.filter(id => unavailable.has(id) || owed.has(id));
}

/** The later items a record says nothing of, measured nor skipped: it was made before them (`LATER_TAKE_CHECKS`). */
export function takeChecksOwed(record: Pick<TakeChecksRecord, "items" | "skipped">): TakeCheckId[] {
  return TAKE_CHECKS.filter(id => LATER_TAKE_CHECKS.has(id) && !record.items.some(item => item.id === id) && !record.skipped.some(item => item.id === id));
}
