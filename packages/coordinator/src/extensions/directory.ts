import { createHash, createPublicKey, verify } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import {
  contributionKinds, ExtensionDirectorySchema, supportsRelease,
  type DirectoryIndex, type DirectoryReply, type DirectoryRelease, type DownloadExtension, type ExtensionManifest,
} from "@arke-studio/contracts";
import { atomicWriteFile, serializeFileMutation } from "../world/atomic.js";
import { readPackFile } from "./archive.js";

// SPEC-068 R-38. Only an explicit refresh visits the fixed public endpoint.
// Trust anchors come from the host, never from a pack, a world or a listing.
const endpoint = "https://raw.githubusercontent.com/michaeljosiah/ArkeStudio/main/catalogue/index.json";
const limit = 512 * 1024;
const envelope = z.object({ payload: z.string(), signature: z.string().length(88).base64() }).strict();
export interface DirectoryKey { from: number; spki: string }

async function download(request: typeof fetch, url: string, max: number, asset = false): Promise<Buffer> {
  const options = { signal: AbortSignal.timeout(30_000), redirect: "manual", credentials: "omit" } as const;
  let response = await request(url, options);
  if (asset && [301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const target = new URL(response.headers.get("location") ?? "");
    if (target.origin !== "https://release-assets.githubusercontent.com" || target.username || target.password) {
      throw new Error("Unexpected release host.");
    }
    response = await request(target.href, options);
  }
  if (response.status !== 200 || !response.body || Number(response.headers.get("content-length")) > max) {
    await response.body?.cancel();
    throw new Error("Release unavailable.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(chunks, size);
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error("Oversized download.");
    }
    chunks.push(value);
  }
}

function fresh(index: DirectoryIndex) {
  const now = Date.now();
  return Date.parse(index.issued) <= now && now < Date.parse(index.expires);
}

export function checkSuccessor(previous: DirectoryIndex, next: DirectoryIndex) {
  if (previous.sequence >= next.sequence) throw new Error("Expected a newer directory.");
  for (const old of previous.releases) {
    const current = next.releases.find(r => r.id === old.id && r.version === old.version);
    if (!current || current.sha256 !== old.sha256 || current.bytes !== old.bytes ||
        current.publisherId !== old.publisherId || current.asset !== old.asset || current.sourceCommit !== old.sourceCommit ||
        (old.review === "withdrawn" && current.review !== "withdrawn")) {
      throw new Error("Preserve release identity and withdrawals.");
    }
  }
}

export function matchesRelease(release: DirectoryRelease, manifest: ExtensionManifest) {
  return release.id === manifest.id && release.version === manifest.version && release.name === manifest.name &&
    release.apiVersion === manifest.apiVersion && release.permissions.length === manifest.permissions.length &&
    [...release.categories].sort().join() === contributionKinds(manifest).join();
}

export class ExtensionDirectory {
  private readonly path: string;

  constructor(root: string, private readonly keys: readonly DirectoryKey[], private readonly request = fetch) {
    this.path = join(root, "extensions", "directory.json");
  }

  private verify(bytes: Buffer): DirectoryIndex {
    const { payload, signature } = envelope.parse(JSON.parse(bytes.toString("utf8")));
    const index = ExtensionDirectorySchema.parse(JSON.parse(payload));
    const key = this.keys.findLast(candidate => index.sequence >= candidate.from);
    if (!key || JSON.stringify(index) !== payload) throw new Error("Unknown directory format or signing period.");
    const publicKey = createPublicKey({ key: Buffer.from(key.spki, "base64"), format: "der", type: "spki" });
    if (publicKey.asymmetricKeyType !== "ed25519" ||
        !verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, "base64"))) {
      throw new Error("Check the directory signature.");
    }
    return index;
  }

  private async cached() {
    const bytes = await readPackFile(this.path, limit).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    return bytes && this.verify(bytes);
  }

  async browse(refresh: boolean): Promise<DirectoryReply> {
    const status = "directory";
    if (!this.keys.length) return { status, state: "unconfigured" };
    const bytes = refresh ? await download(this.request, endpoint, limit) : undefined;
    return serializeFileMutation(this.path, async () => {
      const previous = await this.cached();
      if (!bytes) {
        if (!previous) return { status, state: "empty" };
        return { status, index: previous, state: fresh(previous) ? "current" : "stale" };
      }
      const index = this.verify(bytes);
      if (!fresh(index)) throw new Error("Check expiry and clock.");
      if (previous && JSON.stringify(previous) !== JSON.stringify(index)) checkSuccessor(previous, index);
      await atomicWriteFile(this.path, bytes);
      return { status, index, state: "current" };
    });
  }

  private async resolve(command: DownloadExtension) {
    const index = await this.cached();
    const item = index?.releases.find(r => r.id === command.id && r.sha256 === command.sha256);
    if (!index || !fresh(index) || index.sequence !== command.sequence ||
        !item || item.review !== "approved" || !supportsRelease(item)) throw new Error("Refresh and review the release.");
    return item;
  }

  async stage(command: DownloadExtension) {
    const item = await this.resolve(command);
    const bytes = await download(this.request, item.asset, item.bytes, true);
    if (bytes.length !== item.bytes || createHash("sha256").update(bytes).digest("hex") !== item.sha256) {
      throw new Error("Release bytes changed.");
    }
    return { item, bytes };
  }

  // Recheck after the native dialog, serialized with publishing a refreshed cache.
  async whileCurrent(command: DownloadExtension, install: () => Promise<void>) {
    await serializeFileMutation(this.path, async () => {
      await this.resolve(command);
      await install();
    });
  }
}
