import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export async function buildTrial() {
  const root = dirname(fileURLToPath(import.meta.url));
  const { outputFiles } = await build({
    entryPoints: [resolve(root, "app.mjs")], platform: "browser", bundle: true, minify: true, write: false,
    // An inline script in a file a reviewer can keep offline.
    supported: { "inline-script": false },
  });
  const js = outputFiles[0].text;
  const hash = createHash("sha256").update(js).digest("base64");
  const board = await readFile(resolve(root, "../../fixtures/worlds/the-undersong/productions/saltlight/board-v2.png"));
  const html = (await readFile(resolve(root, "index.html"), "utf8"))
    .replace("__HASH__", hash)
    .replace("__STYLE__", await readFile(resolve(root, "style.css"), "utf8"))
    .replace("__BOARD__", board.toString("base64"))
    .replace("__CODE__", () => js);
  const dest = resolve(root, "../../.dev/ace-scene-score/index.html");
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, html);
  return dest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await buildTrial());
