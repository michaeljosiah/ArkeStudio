import { z } from "zod";
import { ExtensionIdSchema, label } from "./extension-names.js";
import { EXTENSION_API_VERSION, ExtensionVersionSchema, type ExtensionManifest } from "./extension-manifest.js";

// SPEC-068 R-38. The signed directory is distinct from the local installation catalogue.
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const sequence = z.number().int().positive().safe();
const line = (max: number) => label(max).regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const DirectoryReleaseSchema = z.object({
  id: ExtensionIdSchema,
  name: line(100),
  version: ExtensionVersionSchema,
  apiVersion: sequence,
  host: z.enum(["windows-x64", "other"]),
  publisher: z.string().max(39).regex(/^[a-zA-Z0-9][a-zA-Z0-9-]*$/),
  publisherId: sequence,
  repository: z.string().max(100).regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/),
  asset: z.string().max(512).regex(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/releases\/download\/[\w-][\w.+-]*\/[\w-][\w.+-]*\.arke-extension$/),
  bytes: sequence.max(3 * 1024 * 1024),
  sha256: digest,
  review: z.enum(["approved", "withdrawn", "superseded", "delisted"]),
  categories: z.array(z.enum(["skills", "starter", "effects", "models", "recipes", "providers", "writing",
    "workflows", "sheets", "panels", "tools", "formats", "reports"])).min(1).max(13),
  permissions: z.array(z.string()).max(0),
  license: line(80),
  changes: line(500),
  sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
  testedStudio: ExtensionVersionSchema,
  access: line(400),
}).strict().refine(item => item.asset.startsWith("https://github.com/" + item.publisher + "/" + item.repository + "/releases/download/"),
  "Use the verified publisher's GitHub release.");
export type DirectoryRelease = z.infer<typeof DirectoryReleaseSchema>;

export const ExtensionDirectorySchema = z.object({
  format: z.literal(1),
  sequence,
  issued: z.string().datetime(),
  expires: z.string().datetime(),
  releases: z.array(DirectoryReleaseSchema).max(256),
}).strict().superRefine(({ issued, expires, releases }, ctx) => {
  const duration = Date.parse(expires) - Date.parse(issued);
  if (!(duration > 0 && duration <= 30 * 86400000)) {
    ctx.addIssue({ code: "custom", message: "Limit index lifetime to 30 days." });
  }
  const builds = new Set<string>();
  const current = new Set<string>();
  const owners = new Map<string, number>();
  for (const item of releases) {
    const key = item.id + "@" + item.version;
    const namespace = item.id.split(".")[0]!;
    if (builds.has(key) || (item.review === "approved" && current.has(item.id)) ||
        (owners.has(namespace) && owners.get(namespace) !== item.publisherId)) {
      ctx.addIssue({ code: "custom", message: "Require one owner per namespace, one current release and unique versions." });
    }
    builds.add(key);
    owners.set(namespace, item.publisherId);
    if (item.review === "approved") current.add(item.id);
  }
});
export type DirectoryIndex = z.infer<typeof ExtensionDirectorySchema>;
export function supportsRelease(item: DirectoryRelease) {
  return item.host === "windows-x64" && item.apiVersion === EXTENSION_API_VERSION;
}

export function contributionKinds(manifest: ExtensionManifest) {
  return Object.entries(manifest.contributes)
    .filter(([, value]) => Array.isArray(value) ? value.length : !!value)
    .map(([key]) => key).sort();
}

export const DirectoryCommandSchema = z.union([
  z.object({ kind: z.literal("directory"), refresh: z.boolean() }).strict(),
  z.object({ kind: z.literal("download-extension"), sequence, id: ExtensionIdSchema, sha256: digest }).strict(),
]);
export type DownloadExtension = Extract<z.infer<typeof DirectoryCommandSchema>, { kind: "download-extension" }>;
export interface DirectoryReply {
  status: "directory";
  index?: DirectoryIndex;
  state: "unconfigured" | "empty" | "stale" | "current";
}
