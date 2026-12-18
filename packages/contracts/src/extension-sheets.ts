import { z } from "zod";
import { Sha256Schema } from "./ids.js";
import { contributionId, ExtensionIdSchema, label } from "./extension-names.js";

const heading = label(64).regex(/^[^<>\p{Cc}\p{Cf}]+$/u);
const field = z.object({ id: contributionId, label: heading, required: z.boolean().optional() });
const section = z.object({
  label: heading,
  fields: z.array(z.discriminatedUnion("kind", [
    field.extend({ kind: z.literal("text") }).strict(),
    field.extend({ kind: z.literal("number") }).strict(),
    field.extend({ kind: z.literal("reference"), target: z.enum(["character", "location", "faction"]) }).strict(),
  ])).min(1).max(6),
}).strict();

export const ExtensionSheetSchema = z.object({
  id: contributionId, label: heading, dataVersion: z.literal(1), sections: z.array(section).min(1).max(4),
}).strict().superRefine(({ sections }, ctx) => {
  const ids = sections.flatMap(section => section.fields.map(field => field.id));
  if (new Set(ids).size !== ids.length || new Set(sections.map(section => section.label)).size !== sections.length) {
    ctx.addIssue({ code: "custom", message: "Use each field ID and section heading once per sheet type." });
  }
});

export type ExtensionSheet = z.infer<typeof ExtensionSheetSchema>;
export const SheetValuesSchema = z.array(z.object({
  field: contributionId, value: z.union([z.string().min(1).max(2000), z.number().finite().min(-1e9).max(1e9)]),
}).strict()).max(24);

export const SheetEntrySchema = z.object({
  title: label(160).regex(/^[^\p{Cc}\p{Cf}]+$/u), values: SheetValuesSchema, retired: z.boolean(),
}).strict();
export type SheetEntry = z.infer<typeof SheetEntrySchema>;

export const SheetTypeIdSchema = z.string().max(165).refine(value => {
  const [pack, id, ...rest] = value.split("/");
  return !rest.length && ExtensionIdSchema.safeParse(pack).success && contributionId.safeParse(id).success;
});

export const SheetEditSchema = z.object({
  type: SheetTypeIdSchema, revision: z.string().uuid(), id: z.string().uuid().optional(),
  base: Sha256Schema.nullable(), entry: SheetEntrySchema,
}).strict();

export interface SheetLibrary {
  status: "sheet-library";
  base: string | null;
  types: { type: string; revision: string; schema: ExtensionSheet }[];
  records: {
    id: string; type: string; version: string; title: string; text: string;
    entry?: SheetEntry; history?: SheetEntry[];
  }[];
}
