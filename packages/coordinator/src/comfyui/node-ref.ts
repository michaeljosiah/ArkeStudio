import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const IDENTITY = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
export const CUSTOM_NODE_IDENTITY_FILE = ".arke-content-id";

/**
 * A bundled Python package is pinned over its runtime files. Older recipe archives carry
 * the identity written by their installer. Both checks work without Git on the host.
 */
export async function readCustomNodeRef(nodeDir: string, files?: readonly string[]): Promise<string | null> {
  if (files) {
    const lines = [];
    for (const file of [...files].sort()) {
      const bytes = await readFile(join(nodeDir, file)).catch(() => null);
      if (!bytes) return null;
      lines.push(`${file}:${createHash("sha256").update(bytes).digest("hex")}`);
    }
    return createHash("sha256").update(lines.join("\n")).digest("hex");
  }
  const identity = await readFile(join(nodeDir, CUSTOM_NODE_IDENTITY_FILE), "utf8").catch(() => "");
  const value = identity.trim();
  return IDENTITY.test(value) ? value.toLowerCase() : null;
}
