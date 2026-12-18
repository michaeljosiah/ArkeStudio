// Offline maintainer tool. Keep the private key outside the checkout.
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ExtensionDirectorySchema } from "@arke-studio/contracts";

export function signDirectory(draft: unknown, key: KeyObject) {
  if (key.asymmetricKeyType !== "ed25519") throw new Error("Use the offline Ed25519 signing key.");
  const payload = JSON.stringify(ExtensionDirectorySchema.parse(draft));
  const signature = sign(null, Buffer.from(payload), key).toString("base64");
  const body = JSON.stringify({ payload, signature });
  if (Buffer.byteLength(body) > 512 * 1024) throw new Error("Reduce the index size.");
  return body;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , draft, pem, output] = process.argv;
  if (!draft || !pem || !output) throw new Error("Usage: node --import tsx scripts/extension-catalogue.mts draft.json private.pem index.json");
  const body = signDirectory(JSON.parse(await readFile(draft, "utf8")), createPrivateKey(await readFile(pem)));
  await writeFile(output, body, { flag: "wx" });
}
