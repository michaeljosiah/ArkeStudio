// Windows x64 only.
//
// ARM64 was built until 0.2.9 and should not have been. better-sqlite3 is a per-ABI native
// addon with no ARM64 prebuild published for Electron, so it has to be cross-compiled — and
// the MSVC ARM64 tools are a separate Visual Studio component that no build machine here has
// had. `rebuild-native --allow-missing` swallowed that, so every ARM64 installer we ever
// produced shipped with the derived index silently switched off. A build that quietly drops a
// feature is worse than no build. Windows on ARM runs the x64 binary under emulation, which is
// the honest fallback until the toolchain is in place on the machines that package.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const publish = process.argv.includes("--publish") ? process.argv[process.argv.indexOf("--publish") + 1] : "never";
if (!new Set(["never", "always"]).has(publish)) throw new Error("--publish must be never or always");
const channel = process.env.ARKE_BUILD_CHANNEL ?? "production";
const development = channel === "development";
const store = channel === "store";
if (process.env.ARKE_BUILD_CHANNEL && !["production", "development", "store"].includes(channel)) throw new Error("Unknown Studio distribution channel");
if ((development || store) && publish !== "never") throw new Error("Non-production installers cannot publish to the production updater");

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status}`);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const builder = join(repoRoot, "node_modules", ".bin", process.platform === "win32" ? "electron-builder.cmd" : "electron-builder");
const built = JSON.parse(readFileSync("dist/build-channel.json", "utf8"));
if (built.channel !== channel) throw new Error("Rebuild Studio for the selected distribution before packaging");

// No --allow-missing: with one architecture there is no reason to tolerate a native build
// failure, and tolerating it is exactly how the ARM64 gap went unnoticed.
const storeConfig = store ? await (await import("./store-package.mjs")).resolveStoreConfiguration(process.cwd(), process.env) : null;
run("node", ["scripts/rebuild-native.mjs", "--arch", "x64"]);
if (storeConfig) {
  const { build, Platform, Arch } = await import("electron-builder");
  const temporary = mkdtempSync(join(tmpdir(), "arke-appx-"));
  try {
    const config = join(temporary, "electron-builder.json");
    writeFileSync(config, JSON.stringify(storeConfig), "utf8");
    await build({ targets: Platform.WINDOWS.createTarget(["appx"], Arch.x64), config, publish: "never" });
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
} else {
  run(builder, ["--win", "nsis", "--x64", "--publish", publish, ...(development ? ["--config", "electron-builder.dev.yml"] : [])]);
}
// electron-builder writes release/latest.yml for the single arch it built; that IS the feed.
