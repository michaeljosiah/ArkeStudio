import { lstat, mkdtemp, open, realpath, rm } from "node:fs/promises";
import { extname, isAbsolute, join, relative, sep } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { imageFormatOf, mp4Problem } from "../queue/verify.js";
import { toExtendedLength } from "./paths.js";
import type { FileHandle } from "node:fs/promises";
import type { Stats } from "node:fs";

/** A growing file cannot turn a bounded image/video read into an unbounded allocation. */
export async function readStableBytes(handle: FileHandle, before: Stats, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const bytes = new Uint8Array(before.size);
  let offset = 0;
  while (offset < bytes.length) {
    signal?.throwIfAborted();
    const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
    if (!bytesRead) throw new WorldReferenceError("reference changed during preparation");
    offset += bytesRead;
  }
  const after = await handle.stat();
  signal?.throwIfAborted();
  if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) {
    throw new WorldReferenceError("reference changed during preparation");
  }
  return bytes;
}

const MAX_REFERENCES = 16;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024 - 1;
const MAX_TOTAL_BYTES = 512 * 1024 * 1024;
/**
 * Clips carried as motion references (issue 852). Three is what the one route that reads them
 * takes; the byte ceiling is the fal client's inline limit, applied here so a clip is refused
 * before the job leaves the queue rather than after the request has been journalled as sent.
 */
const MAX_VIDEO_REFERENCES = 3;
const MAX_VIDEO_BYTES = 48 * 1024 * 1024;
const VIDEO_TYPES: Record<string, WorldVideoReference["contentType"]> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};
/** EBML's four magic bytes, which every WebM opens with. */
const WEBM_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];

export interface WorldImageReference {
  name: string;
  contentType: "image/png" | "image/jpeg" | "image/webp";
  data: Uint8Array;
}

export interface WorldVideoReference {
  contentType: "video/mp4" | "video/quicktime" | "video/webm";
  data: Uint8Array;
}

export class WorldReferenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorldReferenceError";
  }
}

/** Inspection codecs accept more formats than generation references, but share containment,
 * stable handles and bounded allocation. The caller must first authorize the catalogue id. */
export async function readContainedMediaBytes(worldDir: string, portable: string, signal?: AbortSignal, maxBytes = MAX_IMAGE_BYTES): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_TOTAL_BYTES) throw new WorldReferenceError("invalid media byte limit");
  signal?.throwIfAborted();
  const root = await realpath(toExtendedLength(worldDir));
  const { resolved, validatedFile } = await walkContained(root, portable, "media reference");
  const handle = await open(toExtendedLength(resolved), "r");
  try {
    const before = await handle.stat();
    if (!before.isFile() || !validatedFile || before.dev !== validatedFile.dev || before.ino !== validatedFile.ino ||
      before.size <= 0 || before.size > maxBytes) throw new WorldReferenceError("media reference changed or exceeds its byte limit");
    return await readStableBytes(handle, before, signal);
  } finally { await handle.close(); }
}

const PRODUCTION_MEDIA_SCRATCH_BYTES = 4 * 1024 ** 3;
/** Stream a known take through a stable descriptor, with a separate video scratch/time budget.
 * Hashes come from arrival, never from the current file being retrospectively called original. */
async function verifyProductionMedia(worldDir: string, portable: string, expected: string, signal?: AbortSignal, output?: FileHandle) {
  signal?.throwIfAborted();
  const root = await realpath(toExtendedLength(worldDir));
  const { resolved, validatedFile } = await walkContained(root, portable, "production media");
  const handle = await open(toExtendedLength(resolved), "r"), deadline = Date.now() + 8_000;
  try {
    const before = await handle.stat();
    if (!before.isFile() || !validatedFile || before.dev !== validatedFile.dev || before.ino !== validatedFile.ino ||
      before.size <= 0 || before.size > PRODUCTION_MEDIA_SCRATCH_BYTES) throw new WorldReferenceError("production media exceeds its 4 GiB scratch budget or changed");
    const chunk = Buffer.alloc(256 * 1024), digest = createHash("sha256");
    let offset = 0;
    while (offset < before.size) {
      signal?.throwIfAborted();
      if (Date.now() > deadline) throw new WorldReferenceError("production media verification exceeded its time budget");
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, before.size - offset), offset);
      if (!bytesRead) throw new WorldReferenceError("production media changed during preparation");
      digest.update(chunk.subarray(0, bytesRead));
      if (output) {
        let written = 0;
        while (written < bytesRead) {
          signal?.throwIfAborted();
          const result = await output.write(chunk, written, bytesRead - written, offset + written);
          if (!result.bytesWritten) throw new WorldReferenceError("production media snapshot could not be written");
          written += result.bytesWritten;
        }
      }
      offset += bytesRead;
    }
    const after = await handle.stat();
    signal?.throwIfAborted();
    if (Date.now() > deadline) throw new WorldReferenceError("production media verification exceeded its time budget");
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) throw new WorldReferenceError("production media changed during preparation");
    const sourceHash = `sha256:${digest.digest("hex")}`;
    if (!sourceHash.startsWith(expected)) throw new WorldReferenceError("production media no longer matches its original landed hash");
    return { sourceHash, byteLength: before.size };
  } finally { await handle.close(); }
}

export async function hashContainedProductionMedia(worldDir: string, portable: string, expected: string, signal?: AbortSignal) {
  return verifyProductionMedia(worldDir, portable, expected, signal);
}

/** The decoder sees only a verified private snapshot, never a world path that can be replaced. */
export async function withContainedProductionMedia<T>(worldDir: string, portable: string, expected: string, signal: AbortSignal | undefined,
  consume: (source: { path: string; sourceHash: string; byteLength: number }) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "arke-take-inspection-"));
  try {
    const path = join(dir, `source${extname(portable)}`), output = await open(path, "wx");
    let identity;
    try { identity = await verifyProductionMedia(worldDir, portable, expected, signal, output); }
    finally { await output.close(); }
    signal?.throwIfAborted();
    return await consume({ path, ...identity });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/** Standalone audio references use the same containment and stable-handle checks as images. */
export async function readContainedAudioReferences(worldDir: string, paths: readonly string[], maxFiles = 3) {
  if (paths.length > maxFiles) throw new WorldReferenceError(`at most ${maxFiles} audio references are supported`);
  const root = await realpath(toExtendedLength(worldDir));
  const results: Array<{ name: string; contentType: "audio/wav" | "audio/mpeg"; data: Uint8Array }> = [];
  for (const [index, portable] of paths.entries()) {
    const { resolved, validatedFile } = await walkContained(root, portable, "audio reference");
    const extension = portable.toLowerCase().endsWith(".wav") ? "wav" : portable.toLowerCase().endsWith(".mp3") ? "mp3" : null;
    if (!extension) throw new WorldReferenceError("audio references must be WAV or MP3");
    const handle = await open(toExtendedLength(resolved), "r");
    try {
      const before = await handle.stat();
      if (!before.isFile() || !validatedFile || before.dev !== validatedFile.dev || before.ino !== validatedFile.ino || before.size <= 0 || before.size > 15_000_000) throw new WorldReferenceError("audio reference changed or exceeds 15 MB");
      const data = Uint8Array.from(await handle.readFile());
      const after = await handle.stat();
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || data.length !== before.size) throw new WorldReferenceError("audio reference changed during preparation");
      results.push({ name: `audio-${index + 1}.${extension}`, contentType: extension === "wav" ? "audio/wav" : "audio/mpeg", data });
    } finally { await handle.close(); }
  }
  return results;
}

/**
 * A kit's own file as a world path, `references/<sheet>/<file>`, or null where its words could step
 * out of the kit. The file may sit in the kit's own folders: a main photo accepted from a take is
 * `takes/<take>/<file>`, and a check that allowed a bare name only left every such photo off the
 * page (review of PR 3499). Reading it still walks the path for links and containment.
 */
export function kitFilePath(sheetId: string, file: string): string | null {
  try {
    if (validatePortablePath(sheetId, "kit").length !== 1) return null;
    validatePortablePath(file, "kit file");
  } catch { return null; }
  return `references/${sheetId}/${file}`;
}

function validatePortablePath(path: string, what = "image reference"): string[] {
  if (
    path.length === 0 ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.includes(":") ||
    isAbsolute(path)
  ) {
    throw new WorldReferenceError(`${what} path is invalid`);
  }
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new WorldReferenceError(`${what} path is invalid`);
  }
  return segments;
}

function contained(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Walk a world-relative path segment by segment, refusing a link anywhere along it, and prove
 * the real file sits inside the world. One walk for pictures and clips alike (issue 852): the
 * containment argument is subtle enough that a second copy would be a second place to lose it.
 */
async function walkContained(
  root: string,
  portable: string,
  what: string,
): Promise<{ resolved: string; validatedFile: Awaited<ReturnType<typeof lstat>> | null }> {
  const segments = validatePortablePath(portable, what);
  let cursor = root;
  let validatedFile: Awaited<ReturnType<typeof lstat>> | null = null;
  for (const segment of segments) {
    cursor = join(cursor, segment);
    const info = await lstat(toExtendedLength(cursor)).catch(() => null);
    if (!info) throw new WorldReferenceError(`${what.startsWith("image") ? "an" : "a"} ${what} is missing`);
    if (info.isSymbolicLink()) throw new WorldReferenceError(`linked ${what}s are not allowed`);
    validatedFile = info;
  }
  const resolved = await realpath(toExtendedLength(cursor));
  if (!contained(root, resolved)) throw new WorldReferenceError(`${what} escapes the world`);
  return { resolved, validatedFile };
}

export async function readContainedImageReferences(
  worldDir: string,
  paths: readonly string[],
): Promise<WorldImageReference[]> {
  if (paths.length > MAX_REFERENCES) throw new WorldReferenceError("at most 16 image references are supported");
  const root = await realpath(toExtendedLength(worldDir));
  const results: WorldImageReference[] = [];
  let totalBytes = 0;
  for (const [index, portable] of paths.entries()) {
    const { resolved, validatedFile } = await walkContained(root, portable, "image reference");
    const handle = await open(toExtendedLength(resolved), "r");
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new WorldReferenceError("image reference is not a file");
      if (!validatedFile || info.dev !== validatedFile.dev || info.ino !== validatedFile.ino) {
        throw new WorldReferenceError("image reference changed during preparation");
      }
      if (info.size > MAX_IMAGE_BYTES) throw new WorldReferenceError("image reference exceeds OpenAI's 50 MB limit");
      totalBytes += info.size;
      if (totalBytes > MAX_TOTAL_BYTES) throw new WorldReferenceError("image references exceed OpenAI's 512 MB request limit");
      const data = await readStableBytes(handle, info);
      const format = imageFormatOf(data);
      if (!format) throw new WorldReferenceError("image reference must be a valid PNG, JPEG, or WebP file");
      results.push({
        name: `reference-${String(index + 1).padStart(2, "0")}${format.extension}`,
        contentType: format.contentType,
        data,
      });
    } finally {
      await handle.close();
    }
  }
  return results;
}

/**
 * The bench's clips, read under the same containment as its pictures (issue 852). Typed from
 * the extension and then checked against the bytes — a data URI IS its declared type as far as
 * the route is concerned, so a mislabelled file would not fail as "wrong format" but as a corrupt
 * clip, which reads as the model's fault.
 */
export async function readContainedVideoReferences(
  worldDir: string,
  paths: readonly string[],
): Promise<WorldVideoReference[]> {
  if (paths.length > MAX_VIDEO_REFERENCES) {
    throw new WorldReferenceError(`at most ${MAX_VIDEO_REFERENCES} video references are supported`);
  }
  const root = await realpath(toExtendedLength(worldDir));
  const results: WorldVideoReference[] = [];
  let totalBytes = 0;
  for (const portable of paths) {
    const { resolved, validatedFile } = await walkContained(root, portable, "video reference");
    const dot = portable.lastIndexOf(".");
    const contentType = VIDEO_TYPES[dot === -1 ? "" : portable.slice(dot).toLowerCase()];
    if (contentType === undefined) throw new WorldReferenceError("video reference must be an MP4, MOV or WebM file");
    const handle = await open(toExtendedLength(resolved), "r");
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new WorldReferenceError("video reference is not a file");
      if (!validatedFile || info.dev !== validatedFile.dev || info.ino !== validatedFile.ino) {
        throw new WorldReferenceError("video reference changed during preparation");
      }
      totalBytes += info.size;
      if (totalBytes > MAX_VIDEO_BYTES) {
        throw new WorldReferenceError(`video references exceed the ${MAX_VIDEO_BYTES / 1024 / 1024} MB inline limit`);
      }
      const data = await readStableBytes(handle, info);
      const problem =
        contentType === "video/webm"
          ? WEBM_MAGIC.every((byte, index) => data[index] === byte)
            ? null
            : "not a WebM file"
          : mp4Problem(data);
      if (problem !== null) throw new WorldReferenceError(`video reference is not a valid clip: ${problem}`);
      results.push({ contentType, data });
    } finally {
      await handle.close();
    }
  }
  return results;
}
