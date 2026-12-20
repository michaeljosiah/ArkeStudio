// Read-only checks for the public catalogue. Only authenticated listings can trigger downloads.
import { pathToFileURL } from "node:url";
import { appendFile } from "node:fs/promises";
import { supportsRelease, type DirectoryIndex, type DirectoryRelease } from "@arke-studio/contracts";
import { inspectExtension, readPackFile } from "../packages/coordinator/src/extensions/archive.js";
import {
  checkSuccessor, directoryLimit, download, fetchDirectory, fetchRelease, matchesRelease, verifyDirectory,
  type DirectoryKey,
} from "../packages/coordinator/src/extensions/directory.js";
import { publisherRoster } from "./extension-review.mjs";
import { writeGallery } from "./extension-gallery.mjs";
import pins from "../catalogue/keys.json" with { type: "json" };
import owners from "../catalogue/owners.json" with { type: "json" };

export function renewalState(expires: string, now: number) {
  const left = Date.parse(expires) - now;
  if (!Number.isFinite(left) || left <= 0) return "expired";
  if (left <= 2 * 86400000) return "escalate";
  return left <= 7 * 86400000 ? "renew" : "current";
}

// Cache only the fields we compare. A release can contain many assets.
function metadataReader(request: typeof fetch, token?: string) {
  const cache = new Map<string, { ownerId?: number; issues?: boolean; tag?: string; immutable?: boolean; draft?: boolean; sha?: string }>();
  const api: typeof fetch = (url, options) => {
    if (!String(url).startsWith("https://api.github.com/repos/")) throw new Error("Unexpected metadata host.");
    return request(url, token ? { ...options, headers: { Authorization: "Bearer " + token } } : options);
  };
  return async (url: string) => {
    const cached = cache.get(url);
    if (cached) return cached;
    const data = JSON.parse((await download(api, url, 2 * 1024 * 1024)).toString("utf8"));
    const row = { ownerId: data.owner?.id, issues: data.has_issues, tag: data.tag_name,
      immutable: data.immutable, draft: data.draft, sha: data.sha };
    cache.set(url, row);
    return row;
  };
}

async function checkAsset(item: DirectoryRelease, request: typeof fetch, metadata: ReturnType<typeof metadataReader>) {
  const repo = "https://api.github.com/repos/" + item.publisher + "/" + item.repository;
  const name = item.asset.split("/").at(-2)!;
  const tag = encodeURIComponent(name);
  const repository = await metadata(repo);
  if (repository.ownerId !== item.publisherId || repository.issues !== true) {
    throw new Error("Check GitHub ownership and enable publisher support.");
  }
  const release = await metadata(repo + "/releases/tags/" + tag);
  if (release.tag !== name || release.immutable !== true || release.draft !== false) {
    throw new Error("Publish an immutable GitHub release.");
  }
  const ref = await metadata(repo + "/commits/refs/tags/" + tag);
  if (ref.sha !== item.sourceCommit) throw new Error("Check the release tag against the reviewed source.");
  const pack = await inspectExtension(await fetchRelease(item, request));
  if (!matchesRelease(item, pack.manifest)) throw new Error("Check the manifest and contribution types.");
}

export async function checkCatalogue(bytes: Buffer, keys: readonly DirectoryKey[], registry: unknown,
  previous?: DirectoryIndex, request = fetch, now = Date.now(), token?: string) {
  const index = verifyDirectory(bytes, keys);
  const state = renewalState(index.expires, now);
  if (Date.parse(index.issued) > now || state === "expired") throw new Error("Check the clock or renew the expired catalogue.");
  if (previous && JSON.stringify(previous) !== JSON.stringify(index)) checkSuccessor(previous, index);
  const roster = publisherRoster.parse(registry);
  const metadata = metadataReader(request, token);
  for (const item of index.releases) {
    if (item.review !== "approved") continue;
    try {
      const owner = roster.find(row => row.namespace === item.id.split(".")[0]);
      if (!owner || owner.publisher !== item.publisher || owner.publisherId !== item.publisherId) {
        throw new Error("Check the verified publisher and namespace.");
      }
      if (!supportsRelease(item)) throw new Error("Check the approved platform and API.");
      await checkAsset(item, request, metadata);
    } catch (error) {
      const message = error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError")
        ? "Network request failed. Check GitHub availability and retry."
        : error instanceof Error ? error.message : "Check the approved release.";
      throw new Error(item.id + "@" + item.version + ": " + message);
    }
  }
  return { index, state };
}

async function published() {
  try {
    return await readPackFile("catalogue/index.json", directoryLimit);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return undefined;
  }
}

async function main() {
  const [, , mode, ...args] = process.argv;
  const file = mode === "--live" ? undefined : args.shift();
  const gallery = args[0] === "--gallery" ? args[1] : undefined;
  if (args.length && (!gallery || args.length !== 2 || mode === "--owners")) {
    throw new Error("Use --gallery <new folder> after --live or --candidate <file>.");
  }
  if (mode === "--owners" && file) {
    const roster = publisherRoster.parse(JSON.parse((await readPackFile(file, 65536)).toString("utf8")));
    for (const row of publisherRoster.parse(owners)) {
      if (roster.find(item => item.namespace === row.namespace)?.publisherId !== row.publisherId) {
        throw new Error("Preserve publisher identity for " + row.namespace);
      }
    }
    console.log("Validated publisher namespaces:", roster.length);
    return;
  }
  if (mode !== "--live" && !(mode === "--candidate" && file)) {
    throw new Error("Use --candidate <index.json>, --owners <owners.json> or --live from the repository root.");
  }
  const saved = await published();
  if (mode === "--live" && !saved) {
    console.log("No published catalogue yet. Skipping network checks.");
    return;
  }
  const previous = saved && verifyDirectory(saved, pins);
  const bytes = mode === "--live" ? await fetchDirectory() : await readPackFile(file!, directoryLimit);
  const { index, state } = await checkCatalogue(bytes, pins, owners, previous, fetch, Date.now(), process.env.CATALOGUE_METADATA_TOKEN);
  if (mode === "--live" && !saved?.equals(bytes)) throw new Error("Public bytes differ from main. Check publication and refresh.");
  const summary = "Verified catalogue " + index.sequence + " at " + new Date().toISOString() +
    ". Expires " + index.expires + ". Renewal status: " + state;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  if (mode === "--live" && state !== "current") throw new Error("Renew the catalogue before it expires.");
  if (gallery) await writeGallery(index, gallery);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(async error => {
    console.error("Catalogue check failed:", error.message);
    process.exitCode = 1;
    if (process.env.GITHUB_STEP_SUMMARY) {
      // Only copy validated pack identifiers to Markdown, never publisher text.
      const id = /^[a-z0-9.-]+@[0-9.]+(?=:)/.exec(error.message)?.[0];
      await appendFile(process.env.GITHUB_STEP_SUMMARY, "Check failed" + (id ? " for " + id : "") +
        ". See the failing step and the most recent successful run.\n");
    }
  });
}
