import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { win32 } from "node:path";

/**
 * The arke command on the person's PATH (SPEC-067 R-44).
 *
 * The installed Studio adds its own `resources\bin` to the user's PATH the first time it starts,
 * so `arke connect claude-code`, the line Your agents shows, runs in any terminal opened
 * afterwards. Done here rather than in the installer script: this can be tested, runs after an
 * update as well as an install, and a failure is a line in the desktop log rather than a broken
 * setup. Only an installed build does it; a development run has no launcher to point at.
 *
 * The edit itself is `arke-path.ps1`, beside the launcher, which changes that one entry and
 * leaves the rest of the value exactly as it was.
 */
export interface ArkePathOptions {
  platform: NodeJS.Platform;
  packaged: boolean;
  /** `<install>\resources\bin`. */
  binDir: string;
  /** This process's PATH, which is the user's as it was when the Studio started. */
  envPath: string | undefined;
  systemRoot: string | undefined;
  run?: (file: string, args: readonly string[]) => Promise<string>;
  exists?: (path: string) => boolean;
  trace?: (kind: string, detail?: Record<string, unknown>) => void;
}

const same = (a: string, b: string) => a.replace(/\\+$/, "").toLowerCase() === b.replace(/\\+$/, "").toLowerCase();

export async function ensureArkeOnPath(options: ArkePathOptions): Promise<"skipped" | "present" | "added" | "failed"> {
  if (options.platform !== "win32" || !options.packaged) return "skipped";
  if ((options.envPath ?? "").split(";").some(entry => entry !== "" && same(entry, options.binDir))) return "present";
  // Windows paths whatever runs this: the tests run on Linux too, where `join` would write `/`.
  const script = win32.join(options.binDir, "arke-path.ps1");
  if (!(options.exists ?? existsSync)(script)) return "skipped";
  // PowerShell by its full path: whatever `powershell` is first on PATH is not asked to edit PATH.
  const powershell = win32.join(options.systemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const run = options.run ?? ((file, args) => new Promise<string>((resolve, reject) =>
    execFile(file, [...args], { windowsHide: true, timeout: 30_000 }, (error, stdout) => error ? reject(error) : resolve(String(stdout)))));
  try {
    const said = (await run(powershell, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, "add", options.binDir])).trim();
    options.trace?.("agents.path", { result: said });
    return said === "added" ? "added" : "present";
  } catch (error) {
    options.trace?.("agents.path-failed", { reason: error instanceof Error ? error.message.slice(0, 300) : "unknown" });
    return "failed";
  }
}
