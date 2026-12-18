import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, open, readdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { SlugSchema } from "@arke-studio/contracts";
import type { ImportFileLease, ImportFileSpace } from "../storage/import-files.js";
import type { WorldStore } from "../world/store.js";
import { toExtendedLength } from "../world/paths.js";

export const CHUNK_BYTES = 64 * 1024;
export const MAX_TRANSFER = 512 * 1024 * 1024;
const partial = /^extension-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.part$/;

async function directory(root: string, name: string, create: boolean) {
  const path = join(root, name);
  if (create) await mkdir(path).catch(error => { if (error.code !== "EEXIST") throw error; });
  const stat = await lstat(path);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("Use a local export folder without links.");
  return path;
}

async function stageRoot(dir: string, create: boolean) {
  return directory(await directory(toExtendedLength(dir), ".cache", create), "exports", create);
}

/** Only on writable open with the world lock. Never follow links or remove unrelated files. */
export async function recoverTransfers(dir: string) {
  const root = await stageRoot(dir, false).catch(() => null);
  if (!root) return;
  for (const file of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (file.isFile() && partial.test(file.name)) await unlink(join(root, file.name)).catch(() => {});
  }
}

interface Transfer {
  productionId: string;
  format: "html" | "wav";
  limit: number;
  signal: AbortSignal;
  space?: ImportFileSpace;
  progress?: (written: number) => void;
  current: () => Promise<boolean>;
}

// Only host adapters can supply bytes. An extension never receives the file handle,
// progress callback or destination. Pull one chunk only when its predecessor is on disk.
export async function writeTransfer(store: WorldStore, options: Transfer, chunks: AsyncIterable<Uint8Array>) {
  const production = SlugSchema.parse(options.productionId);
  const { format, limit } = options;
  if ((format !== "html" && format !== "wav") || !Number.isSafeInteger(limit) || limit <= 0 || limit > MAX_TRANSFER)
    throw new Error("Invalid export format or limit.");
  const signal = AbortSignal.any([options.signal, store.closingSignal]);
  signal.throwIfAborted();
  return store.withExportStaging(async () => {
    const root = await stageRoot(store.dir, true);
    const exports = await directory(toExtendedLength(store.dir), "exports", true);
    const id = randomUUID();
    const name = production + "-" + id + "." + format;
    const stage = join(root, "extension-" + id + ".part");
    const leases: ImportFileLease[] = [];
    let staged = false;
    let written = 0;
    const hash = createHash("sha256");
    try {
      if (options.space) {
        leases.push(await options.space.reserve(root, limit, signal, "working-files"));
        leases.push(await options.space.reserve(exports, 0, signal, "exports"));
      }
      signal.throwIfAborted();
      const file = await open(stage, "wx", 0o600);
      staged = true;
      try {
        for await (const chunk of chunks) {
          signal.throwIfAborted();
          if (!chunk.length || chunk.length > CHUNK_BYTES || written + chunk.length > limit)
            throw new Error("Extension output exceeded its limit.");
          await file.writeFile(chunk, { signal });
          written += chunk.length;
          hash.update(chunk);
          options.progress?.(written);
        }
        if (!written) throw new Error("The output is empty.");
        await file.sync();
      } finally { await file.close(); }
      const original = await lstat(stage, { bigint: true });
      if (!original.isFile() || original.size !== BigInt(written)) throw new Error("The staged file changed.");
      const expected = hash.digest("hex");
      const actual = createHash("sha256");
      for await (const block of createReadStream(stage, { signal, end: written - 1, highWaterMark: CHUNK_BYTES }))
        actual.update(block);
      if (actual.digest("hex") !== expected) throw new Error("The staged file changed.");
      await leases[0]?.consumed(written);
      return await store.ownedWrite(async () => {
        signal.throwIfAborted();
        if (!await options.current()) throw new Error("The source or pack changed. Review it again.");
        await stageRoot(store.dir, false);
        await directory(toExtendedLength(store.dir), "exports", false);
        const check = await lstat(stage, { bigint: true });
        if (!check.isFile() || check.size !== BigInt(written) || check.ino !== original.ino ||
            check.dev !== original.dev || check.mtimeNs !== original.mtimeNs || check.ctimeNs !== original.ctimeNs)
          throw new Error("The staged file changed.");
        await store.assertOwnership();
        signal.throwIfAborted();
        await rename(stage, join(exports, name));
        staged = false;
        return { output: "exports/" + name, bytes: written, sha256: expected };
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOSPC") for (const lease of leases) lease.writeFailed();
      throw error;
    } finally {
      if (staged) await stageRoot(store.dir, false).then(() => unlink(stage)).catch(() => {});
      await Promise.allSettled(leases.map(lease => lease.settle()));
    }
  });
}
