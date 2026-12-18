import { z } from "zod";
import { contributionId, label } from "./extension-names.js";

const plain = label(160).regex(/^[^<>\p{Cc}\p{Cf}]+$/u);
const control = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), value: plain }).strict(),
  z.object({ kind: z.literal("list"), items: z.array(plain).min(1).max(4) }).strict(),
  z.object({ kind: z.literal("field"), label: plain, name: z.literal("sensitivity") }).strict(),
  z.object({ kind: z.literal("diagnostics") }).strict(),
  z.object({ kind: z.literal("button"), label: plain, command: z.literal("check-repetition") }).strict(),
]);

// The one command belongs to the inspector. Its input, output and settings
// are host-owned. A pack cannot point a button at another package or a URL.
export const ExtensionPanelSchema = z.object({
  id: contributionId,
  version: z.literal(1),
  slot: z.literal("chapter.inspector"),
  title: plain.max(60),
  controls: z.array(control).min(2).max(5),
}).strict().superRefine((panel, ctx) => {
  const kinds = new Set(panel.controls.map(item => item.kind));
  if (kinds.size !== panel.controls.length || !kinds.has("button") || !kinds.has("diagnostics"))
    ctx.addIssue({ code: "custom", path: ["controls"], message: "Include one button and diagnostics. Use each control once." });
});
export type ExtensionPanel = z.infer<typeof ExtensionPanelSchema>;
