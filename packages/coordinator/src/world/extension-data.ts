import { readFile, stat } from "node:fs/promises";
import { z } from "zod";
import { ExtensionIdSchema, type WorldDependency } from "@arke-studio/contracts";
import type { ExtensionRegistry } from "../extensions/registry.js";
import type { CommitFileInput } from "./commit.js";
import { containedWorldFilePath } from "./contained-file.js";
import { sha256 } from "./text-files.js";

// SPEC-068 R-10. Copied templates and completed skill reviews have no live dependency.
export const EXTENSION_DATA_SCHEMA_VERSION = 197;
export const EXTENSION_DATA_FILE = "extension-data.json";
const MAX_BYTES = 1024 * 1024;
const RecordSchema = z.object({
  id: z.string().uuid(),
  contribution: z.string().max(165).refine(value => {
    const [pack, name, ...rest] = value.split("/");
    return ExtensionIdSchema.safeParse(pack).success && !!name && name.length <= 64 &&
      /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) && !rest.length;
  }),
  packageVersion: z.string().min(1).max(80),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  dataVersion: z.number().int().positive(),
  fallback: z.object({ title: z.string().min(1).max(160), text: z.string().max(65536) }).passthrough(),
  payload: z.record(z.unknown()),
}).passthrough();
const Document = z.object({
  format: z.literal(1),
  records: z.array(RecordSchema).max(256).refine(rows => new Set(rows.map(row => row.id)).size === rows.length),
}).passthrough();

type ExtensionRecord = z.infer<typeof RecordSchema>;
interface Base {
  hash: string | null;
  document: z.infer<typeof Document>;
}

export async function readExtensionData(dir: string): Promise<Base> {
  try {
    const path = await containedWorldFilePath(dir, EXTENSION_DATA_FILE);
    if ((await stat(path)).size > MAX_BYTES) throw new Error("Extension data is too large.");
    const bytes = await readFile(path);
    if (bytes.length > MAX_BYTES) throw new Error("Extension data is too large.");
    const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { hash: sha256(bytes), document: Document.parse(JSON.parse(raw)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { hash: null, document: { format: 1, records: [] } };
    throw error;
  }
}

// Never project the opaque payload or unfamiliar fields onto a client.
export async function worldDependencies(dir: string, registry: ExtensionRegistry): Promise<WorldDependency[]> {
  const { document } = await readExtensionData(dir);
  return document.records.map(record => ({
    id: record.id, contribution: record.contribution, packageVersion: record.packageVersion,
    dataVersion: record.dataVersion, fallback: { title: record.fallback.title, text: record.fallback.text },
    status: registry.dependencyStatus(record),
  }));
}

// A contribution owner supplies validated fields after approval. It includes this file in
// its existing WorldStore commit alongside any native records. There is no raw write command.
export function planExtensionRecord(base: Base, record: ExtensionRecord, registry: ExtensionRegistry): CommitFileInput {
  const next = RecordSchema.parse(record);
  const previous = base.document.records.find(item => item.id === next.id);
  if (registry.dependencyStatus(next) !== "available" || previous && (previous.contribution !== next.contribution ||
    previous.dataVersion !== next.dataVersion || previous.digest !== next.digest || previous.packageVersion !== next.packageVersion)) {
    throw new Error("Restore the matching pack and reader before editing this record.");
  }
  const records = previous ? base.document.records.map(item => item === previous
    ? { ...item, ...next, fallback: { ...item.fallback, ...next.fallback }, payload: { ...item.payload, ...next.payload } }
    : item) : [...base.document.records, next];
  const content = JSON.stringify(Document.parse({ ...base.document, records }), null, 2) + "\n";
  if (Buffer.byteLength(content) > MAX_BYTES) throw new Error("Extension data is too large.");
  return { path: EXTENSION_DATA_FILE, content, action: base.hash === null ? "create" : "replace", baseHash: base.hash };
}
