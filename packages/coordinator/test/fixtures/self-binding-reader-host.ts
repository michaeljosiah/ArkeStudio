import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { windowsStorageReaderCommand } from "../../src/job-leash.js";

const shell = join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const args = (encoded: string) => ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded];

// The first reader exits. Only this owner can keep its named job alive for a later reader.
const first = windowsStorageReaderCommand("exit 0");
const completed = spawnSync(shell, args(first.encodedCommand), { env: { ...process.env, ...first.env }, windowsHide: true, encoding: "utf8" });
assert.equal(completed.status, 0, completed.error?.message ?? completed.stderr);
assert.match(completed.stderr, /^storage-reader-bound\r?$/m);

const second = windowsStorageReaderCommand(`
[Console]::Error.WriteLine('waiting-for-input')
try { [void][Console]::In.ReadToEnd() }
finally { [Threading.Thread]::Sleep([Threading.Timeout]::Infinite) }
`);
const reader = spawn(shell, args(second.encodedCommand), { env: { ...process.env, ...second.env }, stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
const closed = once(reader, "close");
let reused = false;
for await (const line of createInterface({ input: reader.stderr })) {
  if (line === "storage-reader-bound-reused") reused = true;
  else if (line === "waiting-for-input") {
    if (!reused) { reader.kill("SIGKILL"); throw new Error("The next reader did not reuse its owner's job."); }
    // Stdin stays open until our force-kill. Even EOF cannot terminate this program.
    console.log(`leashed ${reader.pid}`);
  } else process.stderr.write(line + "\n");
}
const [code] = await closed;
throw new Error(`The reader exited before its owner was killed (code ${code}).`);
