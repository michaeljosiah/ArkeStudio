import { randomUUID } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ExtensionIdSchema } from "@arke-studio/contracts";
import { atomicWriteFile, serializeFileMutation } from "../world/atomic.js";
import { inspectExtension, MAX_EXTENSION_BYTES, readPackFile, type ExtensionPack } from "./archive.js";

// SPEC-068 R-5. Keeping two small archives together lets one atomic rename publish
// the new active version and its rollback copy, including on the first install.
const Slot = z.object({
  version: z.string().max(80),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  archive: z.string().max(4 * MAX_EXTENSION_BYTES / 3),
}).strict();
const RecordSchema = z.object({
  format: z.literal(1),
  revision: z.string().uuid(),
  enabled: z.boolean(),
  active: Slot,
  previous: Slot.optional(),
  releases: z.record(z.string().max(80), Slot.shape.digest),
}).strict();
type PackRecord = z.infer<typeof RecordSchema>;

export interface InstalledExtension {
  id: string;
  revision: string;
  enabled: boolean;
  previousVersion?: string;
  pack: ExtensionPack;
}

export interface ExtensionPreview {
  pack: ExtensionPack;
  currentVersion?: string;
  revision: string | null;
}

async function verifySlot(id: string, slot: PackRecord["active"]): Promise<ExtensionPack> {
  const pack = await inspectExtension(Buffer.from(slot.archive, "base64"));
  if (pack.manifest.id !== id || pack.manifest.version !== slot.version || pack.digest !== slot.digest) {
    throw new Error("The saved extension has changed. Reinstall it from a trusted copy.");
  }
  return pack;
}

async function loadRecord(path: string): Promise<PackRecord | null> {
  try {
    const bytes = await readPackFile(path, 9 * 1024 * 1024);
    return RecordSchema.parse(JSON.parse(bytes.toString("utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export class ExtensionStore {
  private readonly root: string;

  constructor(appRoot: string, private readonly write = atomicWriteFile) {
    this.root = join(appRoot, "extensions");
  }

  private path(id: string): string {
    return join(this.root, "pack-" + ExtensionIdSchema.parse(id) + ".json");
  }

  async ids(): Promise<string[]> {
    let files: string[];
    try {
      files = await readdir(this.root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    return files.filter(name => name.startsWith("pack-") && name.endsWith(".json"))
      .map(name => name.slice(5, -5)).filter(id => ExtensionIdSchema.safeParse(id).success).sort();
  }

  async get(id: string): Promise<InstalledExtension | null> {
    const record = await loadRecord(this.path(id));
    if (!record) return null;
    return { id, revision: record.revision, enabled: record.enabled, previousVersion: record.previous?.version,
      pack: await verifySlot(id, record.active) };
  }

  async preview(source: string | Buffer): Promise<ExtensionPreview> {
    const pack = await inspectExtension(typeof source === "string" ? await readPackFile(source) : source);
    const current = await loadRecord(this.path(pack.manifest.id));
    return { pack, currentVersion: current?.active.version, revision: current?.revision ?? null };
  }

  // The trusted host retains the original selection, reviewed digest and revision.
  // Only the confirmation crosses the UI boundary. Reopen and verify before writing.
  async install(source: string | Buffer, approvedDigest: string, revision: string | null): Promise<void> {
    const bytes = typeof source === "string" ? await readPackFile(source) : Buffer.from(source);
    const pack = await inspectExtension(bytes);
    if (pack.digest !== approvedDigest) throw new Error("The archive changed. Review the new file first.");
    const path = this.path(pack.manifest.id);
    await serializeFileMutation(path, async () => {
      const current = await loadRecord(path);
      if ((current?.revision ?? null) !== revision) throw new Error("The installation changed. Review it again.");
      const version = pack.manifest.version;
      const releases = current?.releases ?? {};
      if (releases[version] && releases[version] !== pack.digest) throw new Error("Different bytes require a new package version.");
      releases[version] = pack.digest;
      const active = { version, digest: pack.digest, archive: bytes.toString("base64") };
      const previous = current?.active.digest === pack.digest ? current.previous : current?.active;
      const next: PackRecord = { format: 1, revision: randomUUID(), enabled: current?.enabled ?? true, active, previous, releases };
      const json = JSON.stringify(next);
      if (Buffer.byteLength(json) > 9 * 1024 * 1024) throw new Error("Extension history is full. Remove and reinstall the pack.");
      await this.write(path, json);
    });
  }

  async change(id: string, revision: string, action: "enable" | "disable" | "rollback" | "remove"): Promise<void> {
    const path = this.path(id);
    await serializeFileMutation(path, async () => {
      const current = await loadRecord(path);
      if (!current || current.revision !== revision) throw new Error("The installation changed. Review it again.");
      if (action === "remove") return rm(path);
      if (action === "rollback") {
        if (!current.previous) throw new Error("There is no previous version.");
        await verifySlot(id, current.previous);
        [current.active, current.previous] = [current.previous, current.active];
      } else {
        if (action === "enable") await verifySlot(id, current.active);
        current.enabled = action === "enable";
      }
      current.revision = randomUUID();
      await this.write(path, JSON.stringify(current));
    });
  }
}
