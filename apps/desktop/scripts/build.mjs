// One build, one version. The __APP_VERSION__ define used to be a literal in the npm script,
// which meant a release bump had to be remembered in two places — and the About box would
// happily claim the old number if it wasn't. It now comes from this package's package.json,
// the same file electron-builder reads, so they cannot disagree.
import { build } from "esbuild";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBundledPins } from "./catalogue-pins.mjs";

checkBundledPins();
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const channel = process.env.ARKE_BUILD_CHANNEL ?? "production";
if (!["production", "development", "store"].includes(channel)) throw new Error("Unknown Studio distribution channel");

const shared = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  // The coordinator and its dependencies publish ESM; prefer it, fall back to main.
  mainFields: ["module", "main"],
  // Electron supplies these at runtime — bundling them would break the native bindings.
  external: ["electron", "electron-updater", "pdfjs-dist/*"],
  outdir: join(root, "dist"),
  outExtension: { ".js": ".cjs" },
};

/*
 * `import.meta.url` has to survive the ESM→CJS flattening, or the app does not start.
 *
 * There is no `import.meta` in CJS, so esbuild emits `var import_meta = {}` and every
 * `import.meta.url` in a bundled ESM dependency silently becomes `undefined`. Dependencies that
 * only read it lazily get away with it for years — this bundle already contained one, inside a
 * function nothing calls on the happy path. The Anthropic SDK does it at MODULE SCOPE:
 * `createRequire(import.meta.url)` runs the moment main.cjs is required, and `createRequire(undefined)`
 * throws ERR_INVALID_ARG_VALUE. The whole main process dies before the first window, with a stack
 * pointing into minified vendor code and nothing naming the real cause.
 *
 * Nothing catches this short of loading the built bundle: tsx runs the TypeScript as ESM where
 * `import.meta.url` is real, so tests, typecheck and dev are all green while the packaged app is
 * dead on arrival.
 *
 * Applied to main only. preload has no `import.meta` in it, and a sandboxed preload gets a
 * restricted `require` that does not necessarily serve `node:url` — so the shim goes where it is
 * needed and nowhere else.
 */
await build({
  ...shared,
  entryPoints: [join(root, "src/main.ts")],
  banner: { js: 'var import_meta_url = require("node:url").pathToFileURL(__filename).href;' },
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_CHANNEL__: JSON.stringify(channel), "import.meta.url": "import_meta_url" },
});

await build({
  ...shared,
  entryPoints: [join(root, "src/preload.ts")],
  define: { __APP_VERSION__: JSON.stringify(version) },
});

/*
 * The `arke` command (SPEC-067 R-37 – R-45): one file a person's terminal and their agent client start,
 * and the launcher that starts it. It is shipped beside the app rather than inside app.asar
 * (electron-builder.yml copies dist/bin to resources/bin), because the launcher hands its path
 * to the Studio's executable running as plain Node, which reads no asar.
 *
 * The launcher is the Studio's own executable with ELECTRON_RUN_AS_NODE set, so the command needs
 * no Node on the machine. `setlocal` is load-bearing: without it the variable stays set in the
 * person's shell after `arke` returns, and the next "Arke Studio.exe" started from that shell
 * runs as Node and opens nothing. The dev channel's launcher has its own name, so both builds
 * can sit on one PATH (R-44).
 */
const { outdir: _outdir, outExtension: _outExtension, ...single } = shared;
await build({
  ...single,
  entryPoints: [join(root, "src/arke-cli/main.ts")],
  outfile: join(root, "dist/bin/arke.cjs"),
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_CHANNEL__: JSON.stringify(channel) },
});
// The executable is named for the product, and main.ts takes that name from the same function.
// It is TypeScript and this script is not, so it is bundled in memory rather than copied here.
const distribution = await build({ entryPoints: [join(root, "src/distribution.ts")], bundle: true, platform: "node", format: "esm", write: false });
const { desktopDistribution } = await import(`data:text/javascript;base64,${Buffer.from(distribution.outputFiles[0].text).toString("base64")}`);
const launcher = channel === "development" ? "arke-dev.cmd" : "arke.cmd";
// A dist that was last built for the other channel still holds that channel's launcher.
rmSync(join(root, "dist/bin", channel === "development" ? "arke.cmd" : "arke-dev.cmd"), { force: true });
writeFileSync(join(root, "dist/bin", launcher), [
  "@echo off",
  "setlocal",
  "set ELECTRON_RUN_AS_NODE=1",
  `"%~dp0..\\..\\${desktopDistribution(channel, "", "").name}.exe" "%~dp0arke.cjs" %*`,
  "",
].join("\r\n"));
// What puts that folder on the person's PATH (agent-path.ts), beside the launcher it is for.
cpSync(join(root, "src/arke-cli/arke-path.ps1"), join(root, "dist/bin/arke-path.ps1"));
// The isolated report runner also uses the Studio executable in Node mode.
cpSync(join(root, "src/report-worker.cjs"), join(root, "dist/bin/report-worker.cjs"));

// import.meta.url resolves beside main.cjs in the bundle, so session preparation reads here.
await build({ ...shared, entryPoints: [join(root, "../../packages/coordinator/src/media/effect-raster-worker.ts")] });
await build({ ...shared, format: "esm", outExtension: { ".js": ".mjs" },
  entryPoints: [join(root, "../../packages/coordinator/src/references/png-worker.ts")] });
// PDF.js is ESM with top-level await. Keep the terminable PDF compiler in its own ESM entry,
// instead of accidentally flattening its lazy import into the CommonJS coordinator bundle.
await build({ ...shared, format: "esm", outExtension: { ".js": ".mjs" },
  entryPoints: [join(root, "../../packages/coordinator/src/publications/story-pdf-worker.ts")],
  external: ["@napi-rs/canvas"],
  banner: { js: 'import { createRequire as arkeCreateRequire } from "node:module"; const require = arkeCreateRequire(import.meta.url);' },
});
cpSync(join(root, "../../packages/coordinator/src/publications/fonts"), join(root, "dist/fonts"), { recursive: true });
cpSync(join(root, "../../licenses/story-pdf"), join(root, "dist/story-pdf-licenses"), { recursive: true });
cpSync(join(root, "../../packages/coordinator/src/harness/skills"), join(root, "dist/skills"), { recursive: true });
cpSync(join(root, "../../packages/coordinator/src/media/local-audio-listener.py"), join(root, "dist/local-audio-listener.py"));
cpSync(join(root, "../../packages/coordinator/src/local-ai/ming-worker.py"), join(root, "dist/ming-worker.py"));
cpSync(join(root, "../../licenses/ming-audition-MIT.txt"), join(root, "dist/ming-MIT.txt"));
writeFileSync(join(root, "dist/build-channel.json"), JSON.stringify({ channel, version }) + "\n");
console.log(`[build] main.cjs + preload.cjs, bin/${launcher}, story PDF worker/fonts and authoring skills at ${version} (${channel})`);
