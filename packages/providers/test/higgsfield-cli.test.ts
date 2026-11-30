import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { batchShimRefusal, discoverHiggsfield, npmPackageBinary } from "../src/higgsfield-cli.js";

/**
 * npm's Windows shim runs the CLI through cmd.exe, which cut every board prompt at its first
 * newline: the CLI got one line of prompt and none of the flags after it, and refused Midnight
 * Kitchen's two boards for a missing duration (issue 3384). Discovery drives the binary the
 * package carries instead, and a shim with nothing behind it refuses what it would mangle.
 */
describe("the Higgsfield CLI is driven without cmd.exe (issue 3384)", () => {
  const npmPrefix = () => {
    const dir = mkdtempSync(join(tmpdir(), "arke-hf-npm-"));
    writeFileSync(join(dir, "higgsfield.cmd"), "@ECHO off\r\n");
    return dir;
  };
  const withBinary = (dir: string) => {
    const vendor = join(dir, "node_modules", "@higgsfield", "cli", "vendor");
    mkdirSync(vendor, { recursive: true });
    writeFileSync(join(vendor, "hf.exe"), "");
    return join(vendor, "hf.exe");
  };
  // `where` (or `which`) finds the shim; `version` answers from whatever was chosen.
  const fakeRun = (shim: string) => async (command: string, args: readonly string[]) =>
    command === "where" || command === "which"
      ? args[0] === "higgsfield" ? { code: 0, stdout: `${shim}\r\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" }
      : args[0] === "version" ? { code: 0, stdout: "higgsfield 1.1.13 (11bfed27) built 2026-07-11\n", stderr: "" } : { code: 1, stdout: "", stderr: "" };

  it("drives the binary npm's package carries, not its shim", async () => {
    const dir = npmPrefix();
    try {
      const binary = withBinary(dir);
      const shim = join(dir, "higgsfield.cmd");
      assert.equal(npmPackageBinary(shim, "win32"), binary);
      const found = await discoverHiggsfield({ runCommand: fakeRun(shim), platform: "win32" });
      assert.deepEqual(found, { command: binary, source: "path", version: "1.1.13" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps the shim where its package carries no binary, and leaves other platforms alone", async () => {
    const dir = npmPrefix();
    try {
      const shim = join(dir, "higgsfield.cmd");
      assert.equal(npmPackageBinary(shim, "win32"), null);
      assert.equal((await discoverHiggsfield({ runCommand: fakeRun(shim), platform: "win32" }))?.command, shim);
      withBinary(dir);
      // Elsewhere npm links the script itself, which runs with no shell between it and its arguments.
      assert.equal(npmPackageBinary(shim, "linux"), null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lets a probe through a shim, and refuses a prompt cmd.exe would change", () => {
    assert.equal(batchShimRefusal(["version"]), null);
    assert.equal(batchShimRefusal(["account", "status", "--json", "--no-color"]), null);
    for (const prompt of ["A 19-second scene.\n\nShot 1, 0.0 to 5.0 seconds:", 'Musa, dialogue: "Oga, sorry."', "Ade & Ife", "100% sure", "a | b", "a > b", "a < b", "a ^ b"]) {
      assert.match(batchShimRefusal(["generate", "cost", "wan3_0", "--prompt", prompt]) ?? "", /batch shim/, JSON.stringify(prompt));
    }
  });
});
