import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The built main bundle has to be able to start.
 *
 * Everything upstream of the bundle runs the same TypeScript through tsx as ESM — tests,
 * typecheck, dev — so an ESM→CJS flattening failure passes every one of them and only appears
 * once someone launches the packaged app. Cheap enough (esbuild is well under a second) that
 * there is no reason for the twenty-minute package run to be the first thing that finds out.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const run = (script) => execFileSync(process.execPath, [join(root, "scripts", script)], { cwd: root, encoding: "utf8" });

describe("the built main bundle", () => {
  it("loads, with every bundled dependency's module scope run", () => {
    run("build.mjs");
    assert.match(run("smoke-main-bundle.mjs"), /dist\/main\.cjs loads/);
  });

  it("leaves no import.meta.url reading undefined", () => {
    // The specific failure above, asserted at the source so a regression names itself rather than
    // arriving as ERR_INVALID_ARG_VALUE from inside minified vendor code. esbuild warns about this
    // for our own files and stays SILENT for anything under node_modules, which is where the
    // module-scope one that took the app down lived.
    const bundle = readFileSync(join(root, "dist", "main.cjs"), "utf8");
    const unshimmed = bundle.match(/import_meta\d*\.\w+/g) ?? [];
    assert.deepEqual(unshimmed, [], "esbuild's empty import.meta shim survived into the bundle");
  });
});

/**
 * The `arke` command is a second bundle with its own entry, which nothing else runs: its tests
 * drive commands.ts and bridge.ts through tsx with the process handed in. So the built file is
 * started here as a client starts it, over real pipes, with an empty profile standing in for the
 * person's so the test neither finds nor touches a real Studio.
 */
describe("the built arke command", () => {
  const bin = join(root, "dist", "bin");
  const profile = mkdtempSync(join(tmpdir(), "arke-bundle-"));
  const arke = (args, input) => execFileSync(process.execPath, [join(bin, "arke.cjs"), ...args], {
    encoding: "utf8", input, env: { ...process.env, APPDATA: profile, XDG_CONFIG_HOME: profile, HOME: profile, USERPROFILE: profile },
  });
  after(() => rmSync(profile, { recursive: true, force: true }));

  it("runs from the one file, at the Studio's version", () => {
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.equal(arke(["help"]).split("\n")[0], `arke ${version}`);
  });

  it("speaks MCP on stdout and nothing else, with no Studio to reach", () => {
    const lines = arke(["mcp", "--client", "other"], [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {} } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_canon", arguments: {} } },
    ].map(message => `${JSON.stringify(message)}\n`).join("")).trimEnd().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(lines.map(line => line.id), [1, 2]);
    assert.equal(lines[0].result.serverInfo.name, "arke");
    assert.deepEqual(lines[1].result, { content: [{ type: "text", text: "Arke Studio is not running. Open it, or run: arke start" }], isError: true });
  });

  it("is started by a launcher that names the packaged executable and leaves the shell as it found it", () => {
    const launcher = readFileSync(join(bin, "arke.cmd"), "utf8");
    const builder = readFileSync(join(root, "electron-builder.yml"), "utf8");
    const product = /^productName: (.+)$/m.exec(builder)?.[1];
    assert.equal(launcher, `@echo off\r\nsetlocal\r\nset ELECTRON_RUN_AS_NODE=1\r\n"%~dp0..\\..\\${product}.exe" "%~dp0arke.cjs" %*\r\n`);
    // Two folders up from resources/bin is the executable: the launcher and the packaging move together.
    assert.match(builder, /^ {2}- "!dist\/bin\/\*\*"$/m, "the command is not also packed into app.asar");
    assert.match(builder, /^ {2}- from: dist\/bin\r?\n {4}to: bin$/m);
  });
});
