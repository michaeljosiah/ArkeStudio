import { z } from "zod";
import { contributionId, ExtensionIdSchema, label } from "./extension-names.js";
import { Sha256Schema, SlugSchema, UlidSchema } from "./ids.js";

// API 1 is a typed chain. A dependency may only consume the previous output.
// No general expression language, branching, arbitrary commands or retry loops.
const step = z.object({ id: contributionId, after: z.tuple([contributionId]) });
export const ExtensionWorkflowSchema = z.object({
  id: contributionId, label: label(60), input: z.literal("saved-chapter"),
  steps: z.tuple([
    z.object({ id: contributionId, action: z.literal("chapter.review"), output: z.literal("reviewed-revision") }).strict(),
    step.extend({ action: z.literal("chapter.narrate"), output: z.literal("chapter-audio") }).strict(),
    step.extend({ action: z.literal("audio.export"), output: z.literal("chapter-files") }).strict(),
  ]),
}).strict().refine(({ steps: [review, read, save] }) =>
  new Set([review.id, read.id, save.id]).size === 3 && read.after[0] === review.id && save.after[0] === read.id,
"Use distinct step IDs and link each step to the previous one.");

export const ListeningCommandSchema = z.object({
  kind: z.literal("listening-copy"), id: ExtensionIdSchema, revision: z.string().uuid(), workflow: contributionId,
  worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, hash: Sha256Schema,
  action: z.enum(["inspect", "review", "narrate", "export", "cancel"]), run: UlidSchema.optional(),
}).strict();
export type ListeningCommand = z.infer<typeof ListeningCommandSchema>;

export interface ListeningProgress {
  status: "listening-copy";
  phase: "ready" | "reviewed" | "waiting" | "working" | "uncertain" | "listenable" | "exporting" |
    "completed" | "cancelled" | "stale";
  run?: string;
  detail: string;
  output?: string;
}
