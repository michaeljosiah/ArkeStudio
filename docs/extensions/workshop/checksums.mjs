import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const lines = [];
for (const name of ["fantasy", "river", "summer"]) {
  const path = name + ".arke-extension";
  const digest = createHash("sha256").update(await readFile(path)).digest("hex");
  lines.push(digest + "  " + path);
}
await writeFile("SHA256SUMS", lines.join("\n") + "\n", { flag: "wx" });
