import { createHash, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { z } from "zod";

// SPEC-068 R-41. Studio selects the last active pin. Never sort a bad list for the operator.
const pins = z.array(z.object({
  from: z.number().int().positive().safe(),
  spki: z.string().base64(),
}).strict());

export function checkPins(input) {
  const seen = new Set();
  let previous = 0;
  return pins.parse(input).map(({ from, spki }) => {
    if (from <= previous) throw new Error("Catalogue activation sequences must increase.");
    previous = from;
    const der = Buffer.from(spki, "base64");
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ed25519" || key.export({ format: "der", type: "spki" }).toString("base64") !== spki) {
      throw new Error("Expected a canonical Ed25519 public key.");
    }
    if (seen.has(spki)) throw new Error("Repeated catalogue public key.");
    seen.add(spki);
    return { from, sha256: createHash("sha256").update(der).digest("hex") };
  });
}

export function checkBundledPins(file = new URL("../../../catalogue/keys.json", import.meta.url)) {
  const fingerprints = checkPins(JSON.parse(readFileSync(file, "utf8")));
  console.log("[catalogue]", fingerprints.length ? fingerprints : "Disabled (no public keys)");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) checkBundledPins(process.argv[2]);
