import { z } from "zod";
import { contributionId, ExtensionIdSchema, label } from "./extension-names.js";
import { Sha256Schema, SlugSchema, UlidSchema } from "./ids.js";

export const WritingRuntimeSchema = z.object({
  id: contributionId, label: label(60).regex(/^[^<>\p{Cc}\p{Cf}]+$/u), protocol: z.literal("arke-writing"),
  version: z.literal(1), role: z.literal("chapter-review"), model: contributionId,
}).strict();

export const WritingCommandSchema = z.object({
  kind: z.literal("writing-bridge"), id: ExtensionIdSchema, revision: z.string().uuid(), runtime: contributionId,
  action: z.enum(["pair", "status", "disconnect", "review", "poll", "cancel"]),
  request: z.string().uuid().optional(),
  source: z.object({ worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, hash: Sha256Schema }).strict().optional(),
}).strict();

export type WritingCommand = z.infer<typeof WritingCommandSchema>;
export type WritingRuntime = z.infer<typeof WritingRuntimeSchema>;
export interface WritingProgress {
  status: "writing-bridge";
  phase: "disconnected" | "paired" | "reviewing" | "complete";
  text?: string;
  usage?: { input: number; output: number };
}
