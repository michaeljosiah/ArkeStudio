import { join } from "node:path";

/**
 * Where a build keeps what its Studio and its `arke` command share (SPEC-067 R-44, R-45): the
 * discovery file the Studio writes, and the credential each paired client's bridge keeps.
 *
 * One pure function, because the two sides cannot ask the same host. Main has Electron's `app`;
 * the command runs the same executable as plain Node (ELECTRON_RUN_AS_NODE), where there is no
 * `app` and `userData` cannot be asked for. Both can name the per-user application data folder,
 * so the place is derived from that and the channel alone, and `arke` and `arke-dev` each find
 * their own Studio.
 */
export function agentHome(channel: string, appData: string): string {
  if (channel !== "production" && channel !== "development" && channel !== "store") throw new Error("Unknown Studio distribution channel");
  return join(appData, channel === "development" ? "ArkeStudioDev" : channel === "store" ? "ArkeStudioStore" : "ArkeStudio", "agents");
}

/** R-45: where a running Studio's listener is. It holds no credential. */
export const agentDiscoveryPath = (home: string): string => join(home, "agent-listener.json");

/**
 * Whether a pid names a live process. EPERM is a live process this user may not signal. Here
 * because both sides ask it of the discovery file: `arke` before it believes one, and a running
 * Studio before it takes one back (agent-access.ts).
 */
export function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/** R-4: one client kind's proof, protected for this user. The kind is a contract enum, never free text. */
export const agentCredentialPath = (home: string, kind: string): string => join(home, "credentials", `${kind}.bin`);

/**
 * Electron's `app.getPath("appData")`, for a process that has no `app`: %APPDATA% on Windows,
 * Application Support on macOS, and XDG's config home elsewhere. Kept beside agentHome so the
 * two halves cannot drift into naming different folders.
 */
export function appDataDir(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string {
  if (platform === "win32") return env["APPDATA"] || join(home, "AppData", "Roaming");
  if (platform === "darwin") return join(home, "Library", "Application Support");
  return env["XDG_CONFIG_HOME"] || join(home, ".config");
}
