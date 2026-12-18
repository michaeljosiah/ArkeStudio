import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import { buffer } from "node:stream/consumers";
import { crc32 } from "node:zlib";
import { fromBufferPromise } from "yauzl";
import { EXTENSION_MANIFEST_BYTES, readExtensionManifest, type ExtensionManifest } from "@arke-studio/contracts";

// SPEC-068 R-3. A skill pack is small enough to keep the reviewed bytes in memory.
// A ZIP member name is only a lookup key. It never becomes a filesystem path.
export const MAX_EXTENSION_BYTES = 3 * 1024 * 1024;

export interface ExtensionPack {
  manifest: ExtensionManifest;
  digest: string;
  bodies: ReadonlyMap<string, string>;
}

export async function readPackFile(path: string, limit = MAX_EXTENSION_BYTES): Promise<Buffer> {
  const file = await lstat(path);
  if (!file.isFile() || file.size > limit) throw new Error("Choose a regular file within the size limit.");
  const handle = await open(path, "r");
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== file.dev || opened.ino !== file.ino) throw new Error("The file changed. Choose it again.");
    const bytes = await buffer(handle.createReadStream({ autoClose: false, start: 0, end: limit }));
    if (bytes.length !== file.size) throw new Error("The file changed. Choose it again.");
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function inspectExtension(bytes: Uint8Array): Promise<ExtensionPack> {
  if (bytes.length > MAX_EXTENSION_BYTES) throw new Error("Keep the extension archive within 3 MiB.");
  const archive = Buffer.from(bytes);
  const zip = await fromBufferPromise(archive, { strictFileNames: true, validateEntrySizes: true });
  const files = new Map<string, Buffer>();
  try {
    if (zip.entryCount > 33) throw new Error("A skill pack can contain at most 33 files.");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      const kind = (entry.externalFileAttributes >>> 16) & 0o170000;
      if ((kind && kind !== 0o100000) || (entry.externalFileAttributes & 0x10) || entry.isEncrypted() ||
          ![0, 8].includes(entry.compressionMethod) || entry.uncompressedSize > EXTENSION_MANIFEST_BYTES ||
          name.length > 100 || files.has(name) || name.endsWith("/")) {
        throw new Error("Use distinct regular files up to 64 KiB each in the extension archive.");
      }
      const header = await zip.readLocalFileHeaderPromise(entry);
      if (!header.fileName.equals(Buffer.from(name)) || !header.fileName.equals(entry.fileNameRaw) ||
          header.compressionMethod !== entry.compressionMethod || header.generalPurposeBitFlag !== entry.generalPurposeBitFlag) {
        throw new Error("The extension archive has conflicting ZIP headers.");
      }
      const data = await buffer(await zip.openReadStreamPromise(entry));
      if (data.length !== entry.uncompressedSize || crc32(data) !== entry.crc32) throw new Error("Damaged extension file.");
      files.set(name, data);
    }
  } finally {
    zip.close();
  }

  const root = files.get("extension.json");
  if (!root) throw new Error("Put extension.json at the root of the archive.");
  const manifest = readExtensionManifest(root);
  const bodies = new Map<string, string>();
  for (const skill of manifest.contributes.skills) {
    const content = files.get(skill.bodyPath);
    if (!content) throw new Error("Missing skill file " + skill.bodyPath);
    const body = new TextDecoder("utf-8", { fatal: true }).decode(content);
    if (!body.trim() || body.includes("\0")) throw new Error("Supply Markdown text in " + skill.bodyPath);
    bodies.set(skill.id, body);
  }
  if (files.size !== bodies.size + 1) throw new Error("Remove files outside the declared skill inventory.");
  return { manifest, digest: createHash("sha256").update(archive).digest("hex"), bodies };
}
