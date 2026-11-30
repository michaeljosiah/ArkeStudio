import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { delimiter, join } from "node:path";
import { agentHome, appDataDir } from "../agent-home.js";
import { runBridge } from "./bridge.js";
import { runCli, type CliDeps } from "./commands.js";
import { AgentCredentials } from "./credential.js";
import { Studio, discoverStudio } from "./studio.js";

declare const __APP_VERSION__: string;
declare const __BUILD_CHANNEL__: string;

/**
 * The `arke` command's entry (SPEC-067 R-37 – R-45): built to `dist/bin/arke.cjs` and started by the
 * launcher beside it, which runs the Studio's own executable as plain Node. So the command needs
 * no Node on the person's machine, is always the version of the Studio it sits in, and
 * `process.execPath` is the Studio to open for `arke start`.
 *
 * This file is the only place that touches the process: everything it wires in is tested through
 * commands.ts and bridge.ts with these replaced.
 */
const command = __BUILD_CHANNEL__ === "development" ? "arke-dev" : "arke";
const home = agentHome(__BUILD_CHANNEL__, appDataDir(process.platform, process.env, homedir()));
const credentials = new AgentCredentials(home);
const line = (stream: NodeJS.WriteStream) => (text: string) => { stream.write(`${text}\n`); };

async function which(name: string): Promise<string | null> {
  const extensions = process.platform === "win32" ? (process.env["PATHEXT"] ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  for (const dir of (process.env["PATH"] ?? "").split(delimiter).filter(Boolean)) for (const extension of extensions) {
    const candidate = join(dir, name + extension);
    try { if ((await stat(candidate)).isFile()) return candidate; } catch { /* Not in this folder. */ }
  }
  return null;
}

function run(path: string, args: readonly string[]): Promise<{ code: number; output: string }> {
  return new Promise(resolve => {
    // npm installs a client as a .cmd shim, which Windows starts only through a shell. Every
    // argument here is a fixed word of ours, never something a person or a page supplied.
    const batch = process.platform === "win32" && /\.(cmd|bat)$/i.test(path);
    const child = batch ? spawn(`"${path}"`, [...args], { shell: true, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
      : spawn(path, [...args], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.once("error", error => resolve({ code: 1, output: error.message }));
    child.once("close", code => resolve({ code: code ?? 1, output }));
  });
}

const deps: CliDeps = {
  version: __APP_VERSION__, command, platform: process.platform,
  out: line(process.stdout), err: line(process.stderr),
  discover: () => discoverStudio(home),
  studio: at => new Studio(at),
  credentials,
  user: () => { try { return userInfo().username; } catch { return ""; } },
  now: Date.now,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  // Under plain `node` (a developer running the bundle by hand) execPath is Node, not a Studio.
  studioExecutable: process.versions["electron"] ? process.execPath : null,
  launch: executable => {
    // The launcher set this so the executable would run this script; the Studio must start without it.
    const env = { ...process.env };
    delete env["ELECTRON_RUN_AS_NODE"];
    const child = spawn(executable, [], { detached: true, stdio: "ignore", env });
    child.once("error", () => { /* `arke start` reports a Studio that never appears. */ });
    child.unref();
  },
  which, run,
  readInput: async () => { const chunks: Buffer[] = []; for await (const chunk of process.stdin) chunks.push(chunk as Buffer); return Buffer.concat(chunks).toString("utf8"); },
  bridge: kind => runBridge({
    input: process.stdin, output: process.stdout, diagnostics: line(process.stderr), kind, command, version: __APP_VERSION__,
    discover: () => discoverStudio(home), proof: () => credentials.read(kind),
  }),
};

runCli(process.argv.slice(2), deps).then(
  code => { process.exitCode = code; },
  error => { process.stderr.write(`${command}: ${error instanceof Error ? error.message : "failed"}\n`); process.exitCode = 1; },
);
