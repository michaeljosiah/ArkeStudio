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
