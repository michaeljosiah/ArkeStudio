import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join, win32 } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { ensureArkeOnPath } from "../src/agent-path.js";

const BIN = "C:\\Users\\maren\\AppData\\Local\\Programs\\Arke Studio\\resources\\bin";
const base = { platform: "win32" as const, packaged: true, binDir: BIN, systemRoot: "C:\\Windows", exists: () => true };

it("adds the launcher's folder once, by PowerShell's full path, and only in an installed build", async () => {
  const runs: Array<{ file: string; args: readonly string[] }> = [];
  const run = async (file: string, args: readonly string[]) => { runs.push({ file, args }); return "added\r\n"; };
  assert.equal(await ensureArkeOnPath({ ...base, envPath: "C:\\Windows;C:\\Tools", run }), "added");
  assert.equal(runs[0]!.file, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.deepEqual(runs[0]!.args.slice(-4), ["-File", win32.join(BIN, "arke-path.ps1"), "add", BIN]);

  assert.equal(await ensureArkeOnPath({ ...base, envPath: `C:\\Tools;${BIN.toUpperCase()}\\`, run }), "present", "already there, whatever its case or trailing slash");
  assert.equal(await ensureArkeOnPath({ ...base, packaged: false, envPath: "", run }), "skipped", "a development run has no launcher");
  assert.equal(await ensureArkeOnPath({ ...base, platform: "darwin", envPath: "", run }), "skipped");
  assert.equal(await ensureArkeOnPath({ ...base, exists: () => false, envPath: "", run }), "skipped", "a build without the script does nothing");
  assert.equal(runs.length, 1);
});

it("a failure is a trace, never a failed startup", async () => {
  const traces: string[] = [];
  const result = await ensureArkeOnPath({ ...base, envPath: "", run: async () => { throw new Error("powershell is blocked"); }, trace: kind => traces.push(kind) });
  assert.equal(result, "failed");
  assert.deepEqual(traces, ["agents.path-failed"]);
});

/**
 * The script itself, against a scratch key under HKCU: it must change one entry and leave the rest
 * of the value as it was, names unexpanded. The person's real PATH is never the target here.
 */
it("arke-path.ps1 adds and removes one entry and leaves every other entry as written", { skip: process.platform !== "win32" }, async () => {
  const script = fileURLToPath(new URL("../src/arke-cli/arke-path.ps1", import.meta.url));
  const key = `Software\\ArkeStudioTest\\${randomBytes(6).toString("hex")}`;
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const ps = (command: string) => new Promise<string>((resolve, reject) =>
    execFile(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command], { windowsHide: true }, (error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve(String(stdout).trim())));
  const tool = (action: string, folder: string) => new Promise<string>((resolve, reject) =>
    execFile(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, action, folder, "-RegistryPath", key], { windowsHide: true }, (error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve(String(stdout).trim())));
  const read = () => ps(`$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}'); $k.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames); $k.GetValueKind('Path'); $k.Close()`);
  const original = "%USERPROFILE%\\bin;C:\\Tools;C:\\Tools";
  await ps(`$k=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${key}'); $k.SetValue('Path','${original}',[Microsoft.Win32.RegistryValueKind]::ExpandString); $k.Close()`);
  try {
    assert.equal(await tool("add", BIN), "added");
    assert.equal(await read(), `${original};${BIN}\r\nExpandString`.replace("\r\n", "\n").replace("\n", "\r\n"), "appended; %USERPROFILE% still a name; duplicates of other entries untouched");
    assert.equal(await tool("add", `${BIN}\\`), "present", "adding twice changes nothing");
    assert.equal(await tool("remove", BIN.toLowerCase()), "removed");
    assert.equal((await read()).split(/\r?\n/)[0], original, "back to exactly what it was");
    assert.equal(await tool("remove", BIN), "absent");
    await assert.rejects(tool("add", "C:\\a;C:\\b"), "a value that would smuggle a second entry is refused");
  } finally {
    // The scratch key, and its parent once no other run is using it.
    await ps(`[Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree('${key}', $false); $p=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\ArkeStudioTest'); if ($p -and $p.SubKeyCount -eq 0) { $p.Close(); [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKey('Software\\ArkeStudioTest', $false) }`);
  }
});
