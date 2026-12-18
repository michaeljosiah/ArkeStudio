import { z } from "zod";
import { contributionId, ExtensionIdSchema } from "./extension-names.js";
import { SlugSchema } from "./ids.js";

// Host templates supply the tool description. Never concatenate pack prose into
// instructions sent to a model. The two search strings stay inside Studio.
const phrase = z.string().min(1).max(48).regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '-]*$/u);
export const ExtensionToolSchema = z.object({
  id: contributionId,
  access: z.literal("read"),
  target: z.literal("continuity-pair-v1"),
  when: phrase,
  expect: phrase,
}).strict().refine(t => t.when.trim() === t.when && t.expect.trim() === t.expect &&
  t.when.toLowerCase() !== t.expect.toLowerCase(), "Use two distinct phrases without surrounding spaces.");
export type ExtensionTool = z.infer<typeof ExtensionToolSchema>;

// Neither a slug nor a publisher may contain an underscore. Keep wire names
// reversible and refuse overflow instead of truncating two IDs to one name.
export function wireToolName(pack: string, tool: string) {
  const name = "ext_" + ExtensionIdSchema.parse(pack).replace(".", "_") + "_" + contributionId.parse(tool);
  if (name.length > 64) throw new Error("Choose a shorter pack or tool ID.");
  return name;
}

export function qualifiedToolId(name: string) {
  const parts = name.split("_");
  if (parts.length !== 4 || parts[0] !== "ext") return null;
  const pack = parts[1] + "." + parts[2];
  const tool = parts[3]!;
  if (name.length > 64 || !ExtensionIdSchema.safeParse(pack).success || !contributionId.safeParse(tool).success) return null;
  return pack + "/" + tool;
}

export const ExtensionCheckArgs = z.object({ productionId: SlugSchema, chapterId: SlugSchema }).strict();
export function describeExtensionTool(name: string) {
  const id = { type: "string", minLength: 1, maxLength: 80, pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$" };
  return { name,
    description: "Check a saved chapter for a possible missing companion phrase. Advisory only. Read the source before suggesting changes.",
    inputSchema: { type: "object", properties: { productionId: id, chapterId: id },
      required: ["productionId", "chapterId"], additionalProperties: false },
  };
}
