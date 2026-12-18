import { build } from "esbuild";
import { generateDtsBundle } from "dts-bundle-generator";
import { copyFile, cp, writeFile } from "node:fs/promises";

await build({
  entryPoints: ["src/index.ts", "src/cli.ts"], outdir: "dist",
  bundle: true, platform: "node", format: "esm", target: "node22",
  external: ["zod", "yauzl", "yazl"],
});
const [types] = generateDtsBundle([{ filePath: "src/index.ts", output: { noBanner: true, exportReferencedTypes: false } }],
  { preferredConfigPath: "tsconfig.json" });
await writeFile("dist/index.d.ts", types);
await copyFile("../../docs/extensions/extension.schema.json", "dist/extension.schema.json");
await cp("../../docs/extensions/example", "dist/example", { recursive: true });
await cp("../../docs/extensions/starter", "dist/starter", { recursive: true });
await cp("../../docs/extensions/fireflies", "dist/fireflies", { recursive: true });
await cp("../../docs/extensions/ink", "dist/ink", { recursive: true });
await cp("../../docs/extensions/sketchbook", "dist/sketchbook", { recursive: true });
await cp("../../docs/extensions/image-service", "dist/image-service", { recursive: true });
await cp("../../docs/extensions/writing", "dist/writing", { recursive: true });
await cp("../../docs/extensions/listening", "dist/listening", { recursive: true });
await cp("../../docs/extensions/mythology", "dist/mythology", { recursive: true });
await cp("../../docs/extensions/inspector", "dist/inspector", { recursive: true });
await cp("../../docs/extensions/continuity", "dist/continuity", { recursive: true });
await cp("../../docs/extensions/formats", "dist/formats", { recursive: true });
await cp("../../docs/extensions/repetition", "dist/repetition", { recursive: true });
