// Offline maintainer tool. Keep the private key outside the checkout.
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { approvedRelease, publisherRoster } from "./extension-review.mjs";
import { isDeepStrictEqual } from "node:util";
import { ExtensionDirectorySchema, type DirectoryIndex } from "@arke-studio/contracts";

export function signDirectory(draft: unknown, key: KeyObject) {
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Use the offline Ed25519 signing key.");
  const payload = JSON.stringify(ExtensionDirectorySchema.parse(draft));
  const signature = sign(null, Buffer.from(payload), key).toString("base64");
  const body = JSON.stringify({ payload, signature });
  if (Buffer.byteLength(body) > 512 * 1024) throw new Error("Reduce the index size.");
  return body;
}

// The operator supplies trusted decisions after checking the original review evidence.
export function checkApprovals(draft: DirectoryIndex, results: unknown, registry: unknown) {
  if (!Array.isArray(results)) throw new Error("Supply a list of approval results.");
  const roster = publisherRoster.parse(registry);
  const approvals = results.map(result => approvedRelease(result, roster));
  for (const release of draft.releases) {
    if (release.review !== "approved") continue;
    if (!approvals.some(item => isDeepStrictEqual(item, release))) throw new Error("Missing exact approval for " + release.id);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , draft, approvals, pem, output] = process.argv;
  if (!draft || !approvals || !pem || !output) throw new Error("Usage: node --import tsx scripts/extension-catalogue.mts draft.json approvals.json private.pem index.json");
  const index = ExtensionDirectorySchema.parse(JSON.parse(await readFile(draft, "utf8")));
  const roster = JSON.parse(await readFile(new URL("../catalogue/owners.json", import.meta.url), "utf8"));
  checkApprovals(index, JSON.parse(await readFile(approvals, "utf8")), roster);
  const body = signDirectory(index, createPrivateKey(await readFile(pem)));
  await writeFile(output, body, { flag: "wx" });
}
