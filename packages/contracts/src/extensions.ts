import { z } from "zod";
import { DirectoryCommandSchema, type DirectoryReply } from "./extension-directory.js";
import { WritingRuntimeSchema, WritingCommandSchema, type WritingProgress } from "./extension-writing.js";
import { ExtensionWorkflowSchema, ListeningCommandSchema, type ListeningProgress } from "./extension-workflows.js";
import { ExtensionSheetSchema, SheetEditSchema, type SheetLibrary } from "./extension-sheets.js";
import { ExtensionPanelSchema } from "./extension-panels.js";
import { ExtensionFormatSchema, ExtensionEffectSchema, ExtensionIdSchema, type ExtensionStarter } from "./extension-manifest.js";
import { SlugSchema, UlidSchema } from "./ids.js";

// Only presentation data crosses the authenticated wire. A revision identifies a
// particular install, including when the same package was removed and reinstalled.
export const ExtensionCatalogueSchema = z.object({
  revision: z.string().uuid(),
  status: z.enum(["ready", "safe-mode", "unavailable"]),
  packages: z.array(z.union([
    z.object({
      id: ExtensionIdSchema,
      revision: z.string().uuid(),
      name: z.string().max(100),
      version: z.string().max(80),
      previousVersion: z.string().max(80).optional(),
      enabled: z.boolean(),
      writing: WritingRuntimeSchema.optional(),
      workflows: z.array(ExtensionWorkflowSchema).max(1).optional(),
      sheets: z.array(ExtensionSheetSchema).max(4).optional(),
      panels: z.array(ExtensionPanelSchema).max(4).optional(),
      tools: z.array(z.object({ id: SlugSchema }).strict()).max(4).optional(),
      formats: z.array(ExtensionFormatSchema).max(8).optional(),
      reports: z.array(z.object({ id: z.string().max(64), title: z.string().max(80),
        chapter: z.enum(["manual", "ask-after-save"]).optional() }).strict()).max(4).optional(),
      hasStarter: z.literal(true).optional(),
      effects: z.array(ExtensionEffectSchema).max(8).optional(),
      models: z.array(z.string().max(130)).max(12).optional(),
      services: z.array(z.object({
        model: z.string().max(240), name: z.string().max(100), origin: z.string().max(255),
        ready: z.boolean(), configured: z.boolean(),
      }).strict()).max(4).optional(),
      skills: z.array(z.object({ id: z.string(), title: z.string() }).strict()).max(32),
    }).strict(),
    z.object({ id: ExtensionIdSchema, problem: z.literal("unreadable") }).strict(),
  ])),
}).strict();

export type ExtensionCatalogue = z.infer<typeof ExtensionCatalogueSchema>;

const selection = z.object({ id: z.string().min(1).max(165), revision: z.string().uuid() });
export const ReviewedSkillSchema = selection.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export type ReviewedSkill = z.infer<typeof ReviewedSkillSchema>;

// Desktop IPC only. File selection and the review decision stay in the host.
function desktopCommands() {
  const starter = z.object({ id: ExtensionIdSchema, worldId: UlidSchema, revision: z.string().uuid() });
  return z.union([
    DirectoryCommandSchema,
    WritingCommandSchema,
    ListeningCommandSchema,
    z.object({ kind: z.literal("sheet-library"), worldId: UlidSchema }).strict(),
    z.object({ kind: z.literal("stage-sheet"), worldId: UlidSchema, edit: SheetEditSchema }).strict(),
    starter.extend({ kind: z.literal("tool-access"), tool: SlugSchema,
      change: z.object({ client: z.union([z.literal("arke"), z.string().uuid()]), allow: z.boolean() }).strict().optional(),
    }).strict(),
    starter.extend({ kind: z.literal("preview-format"), request: z.string().uuid(),
      format: SlugSchema, productionId: SlugSchema,
      chapters: z.array(z.object({ id: SlugSchema, hash: z.string().regex(/^sha256:[a-f0-9]{64}$/) }).strict()).max(32),
    }).strict(),
    z.object({ kind: z.literal("accept-format"), request: z.string().uuid() }).strict(),
    z.object({ kind: z.literal("cancel-format"), request: z.string().uuid() }).strict(),
    z.object({ kind: z.literal("format-progress"), request: z.string().uuid() }).strict(),
    starter.extend({ kind: z.literal("run-report"), request: z.string().uuid(),
      slot: z.enum(["chapter.selection", "production"]).optional(),
      report: SlugSchema, productionId: SlugSchema, chapterId: SlugSchema, hash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      start: z.number().int().nonnegative().safe(), end: z.number().int().positive().safe(),
    }).strict(),
    z.object({ kind: z.literal("cancel-report"), request: z.string().uuid() }).strict(),
    starter.extend({ kind: z.literal("preview-starter") }).strict(),
    starter.extend({ kind: z.literal("stage-starter"), sheets: z.array(SlugSchema).max(16),
      productionId: SlugSchema.optional(), base: z.string().max(80) }).strict(),
    z.object({ kind: z.literal("world-dependencies"), worldId: UlidSchema }).strict(),
    selection.extend({ kind: z.literal("preview-skill") }).strict(),
    z.object({ kind: z.literal("install") }).strict(),
    z.object({ kind: z.literal("image-service"), action: z.enum(["connect", "check", "forget"]),
      model: z.string().max(240), revision: z.string().uuid() }).strict(),
    z.object({
      kind: z.enum(["enable", "disable", "rollback", "remove"]),
      id: ExtensionIdSchema,
      revision: z.string().uuid(),
    }).strict(),
  ]);
}
export const ExtensionCommandSchema = /* @__PURE__ */ desktopCommands();
export type ExtensionCommand = z.infer<typeof ExtensionCommandSchema>;
export type ToolAccessCommand = Extract<ExtensionCommand, { kind: "tool-access" }>;
export interface ToolAccess {
  status: "tool-access";
  name: string;
  rule: string;
  clients: { id: string; label: string; allowed: boolean }[];
}
export type FormatCommand = Extract<ExtensionCommand, { kind: "preview-format" | "accept-format" | "cancel-format" | "format-progress" }>;
export interface FormatPreview {
  status: "format-preview";
  summary: string;
  action: string;
  drafts?: { title: string; body: string; words: number }[];
  audio?: string;
}
export type ReportCommand = Extract<ExtensionCommand, { kind: "run-report" }>;
export type ExtensionSheetCommand = Extract<ExtensionCommand, { kind: "sheet-library" | "stage-sheet" }>;
export type StarterCommand = Extract<ExtensionCommand, { kind: "stage-starter" | "preview-starter" }>;
export interface StarterPreview {
  status: "starter";
  starter: ExtensionStarter;
  base: string;
  conflicts: Array<{ id: string; current: string }>;
  stories: Array<{ id: string; title: string; occupied: boolean }>;
}
export interface WorldDependency {
  id: string;
  contribution: string;
  packageVersion: string;
  dataVersion: number;
  fallback: { title: string; text: string };
  status: "available" | "missing" | "disabled" | "mismatched" | "unsupported";
}
export type ExtensionReply = { status: "changed" | "cancelled" } | { status: "failed"; reason: string }
  | DirectoryReply | ToolAccess | FormatPreview | { status: "format-progress"; bytes: number }
  | { status: "format-done"; message: string }
  | { status: "report"; text: string }
  | WritingProgress | ListeningProgress | SheetLibrary | StarterPreview | { status: "staged"; proposalId: string }
  | { status: "dependencies"; records: WorldDependency[] }
  | { status: "preview"; selection: ReviewedSkill; when: string; version: number; body: string };
