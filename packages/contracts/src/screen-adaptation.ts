import { z } from "zod";
import { Sha256Schema, SlugSchema } from "./ids.js";
import { FilmReleaseTargetSchema, ProductionTargetSchema } from "./production-target.js";
import { ScreenAdaptationDraftSchema, ScreenSourceReferenceSchema } from "./screen-adaptation-draft.js";

/** An approved screen adaptation and its chapter citations are strict portable records. */
export const SCREEN_ADAPTATION_RECORD_SCHEMA_VERSION = 189;

export const ScreenSourceCitationSchema = ScreenSourceReferenceSchema.extend({
  hash: Sha256Schema, version: z.number().int().positive().optional(),
}).strict();
export type ScreenSourceCitation = z.infer<typeof ScreenSourceCitationSchema>;

export const ScreenAdaptationSourceSchema = z.object({ productionId: SlugSchema, digestHash: Sha256Schema }).strict();
export const ScreenAdaptationRecordSchema = z.object({
  version: z.number().int().positive(),
  source: ScreenAdaptationSourceSchema,
  target: z.union([ProductionTargetSchema, FilmReleaseTargetSchema]),
  plan: ScreenAdaptationDraftSchema,
}).strict().superRefine((record, ctx) => {
  if (new TextEncoder().encode(JSON.stringify(record)).length > 512 * 1024) {
    ctx.addIssue({ code: "custom", message: "The saved screen adaptation exceeds its 512 KiB limit." });
  }
});
export type ScreenAdaptationRecord = z.infer<typeof ScreenAdaptationRecordSchema>;

/** Keep an existing pin at its approved revision. Only a newly named chapter/unit reads the current prose. */
export function stampScreenSources(
  refs: readonly { chapter: string; unit?: string }[],
  chapters: ReadonlyMap<string, { bodyHash?: string; version: number }>,
  units: ReadonlyMap<string, string>,
  previous: readonly ScreenSourceCitation[] = [],
): ScreenSourceCitation[] {
  const seen = new Set<string>();
  return refs.map(ref => {
    const key = `${ref.chapter}:${ref.unit ?? ""}`;
    if (seen.has(key)) throw new Error("Each source chapter and unit may be cited once.");
    seen.add(key);
    const kept = previous.find(pin => pin.chapter === ref.chapter && pin.unit === ref.unit);
    if (kept) return kept;
    const chapter = chapters.get(ref.chapter);
    if (!chapter?.bodyHash) throw new Error(`Source chapter "${ref.chapter}" has no current saved prose to cite.`);
    if (ref.unit !== undefined && units.get(ref.unit) !== ref.chapter) throw new Error(`Source unit "${ref.unit}" does not belong to chapter "${ref.chapter}".`);
    return { ...ref, hash: chapter.bodyHash, version: chapter.version };
  });
}
