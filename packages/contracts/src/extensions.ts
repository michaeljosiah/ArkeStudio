import { z } from "zod";
import { ExtensionIdSchema } from "./extension-manifest.js";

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
      skills: z.array(z.object({ id: z.string(), title: z.string() }).strict()).max(32),
    }).strict(),
    z.object({ id: ExtensionIdSchema, problem: z.literal("unreadable") }).strict(),
  ])),
}).strict();

export type ExtensionCatalogue = z.infer<typeof ExtensionCatalogueSchema>;

// Desktop IPC only. File selection and the review decision stay in the host.
export const ExtensionCommandSchema = z.union([
  z.object({ kind: z.literal("install") }).strict(),
  z.object({
    kind: z.enum(["enable", "disable", "rollback", "remove"]),
    id: ExtensionIdSchema,
    revision: z.string().uuid(),
  }).strict(),
]);
export type ExtensionCommand = z.infer<typeof ExtensionCommandSchema>;
export type ExtensionReply = { status: "changed" | "cancelled" } | { status: "failed"; reason: string };
