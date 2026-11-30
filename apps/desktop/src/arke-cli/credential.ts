import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { AgentClientKindSchema, type AgentClientKind } from "@arke-studio/contracts";
import { agentCredentialPath } from "../agent-home.js";

/**
 * A paired client's proof, kept for this user and nobody else (SPEC-067 R-4).
 *
 * The proof is the whole of a pairing: whoever holds it is that client to the Studio. So it is
 * never in a client's config, where `arke connect` writes only the line that starts the bridge;
 * never in an argument, which any process on the machine can list; and never in a log. It lives
 * in one file per client kind under the build's agent home. On Windows the file is a DPAPI blob
 * for the current user, so a copy of it taken to another account or another PC opens nothing.
 * Elsewhere it is a file only its owner can read.
 */
export interface Protector {
  protect(secret: Buffer): Promise<Buffer>;
  unprotect(blob: Buffer): Promise<Buffer>;
}

const PROOF = /^[a-f0-9]{64}$/;

/**
 * DPAPI through Windows PowerShell, because Node has no binding for it and this command adds no
 * dependency. The bytes cross on stdin and stdout as base64, never in the arguments. PowerShell is
 * named by its full path under the system root: a `powershell.exe` earlier on PATH would otherwise
 * be handed the proof.
 */
function dpapi(verb: "Protect" | "Unprotect", bytes: Buffer, env: NodeJS.ProcessEnv): Promise<Buffer> {
  const script = "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"
    + "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());"
    + `[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${verb}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))`;
  const shell = join(env["SystemRoot"] || env["windir"] || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return new Promise<Buffer>((resolve, reject) => {
    // Its stderr is dropped, not read: nothing it says is shown, so nothing it says can leak.
    const child = spawn(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    const chunks: Buffer[] = [];
    const failed = () => reject(new Error(verb === "Protect" ? "Windows could not protect the credential." : "Windows could not open the credential."));
    const timer = setTimeout(() => { child.kill(); }, 30_000);
    child.stdout.on("data", (chunk: Buffer) => { chunks.push(chunk); });
    child.once("error", () => { clearTimeout(timer); failed(); });
    child.once("close", code => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks).toString("ascii").trim();
      if (code !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(out)) return failed();
      resolve(Buffer.from(out, "base64"));
    });
    child.stdin.on("error", () => { /* A PowerShell that died early is reported by its exit code. */ });
    child.stdin.end(bytes.toString("base64"));
  });
}

export const windowsProtector = (env: NodeJS.ProcessEnv = process.env): Protector => ({
  protect: secret => dpapi("Protect", secret, env),
  unprotect: blob => dpapi("Unprotect", blob, env),
});

/** Where the OS has no per-user protection this command can reach without a dependency: the file's mode is the protection. */
export const plainProtector: Protector = { protect: async secret => secret, unprotect: async blob => blob };

export const defaultProtector = (platform: NodeJS.Platform = process.platform): Protector =>
  platform === "win32" ? windowsProtector() : plainProtector;

export class AgentCredentials {
  constructor(private readonly home: string, private readonly protector: Protector = defaultProtector()) {}

  /** The proof, or null: no file, a file this user cannot open, or one that is not a proof. All three mean "pair again". */
  async read(kind: AgentClientKind): Promise<string | null> {
    try {
      const proof = (await this.protector.unprotect(await readFile(this.path(kind)))).toString("utf8");
      return PROOF.test(proof) ? proof : null;
    } catch { return null; }
  }

  async write(kind: AgentClientKind, proof: string): Promise<void> {
    if (!PROOF.test(proof)) throw new Error("That is not a pairing proof.");
    const path = this.path(kind), temporary = `${path}.${randomUUID()}.tmp`;
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const blob = await this.protector.protect(Buffer.from(proof, "utf8"));
    try {
      // Whole or not at all: a bridge reading mid-write must find the old proof or the new one.
      await writeFile(temporary, blob, { mode: 0o600, flag: "wx" });
      await rename(temporary, path);
    } finally { await rm(temporary, { force: true }); }
  }

  /** Whether there was one to remove. This forgets the proof here; the pairing itself is the Studio's to revoke. */
  async remove(kind: AgentClientKind): Promise<boolean> {
    try { await rm(this.path(kind)); return true; }
    catch { return false; }
  }

  /** The kinds that hold a file, in the contract's order. Whether each still opens a door is the Studio's to say. */
  async kinds(): Promise<AgentClientKind[]> {
    let names: string[];
    try { names = await readdir(dirname(this.path("other"))); } catch { return []; }
    return AgentClientKindSchema.options.filter(kind => names.includes(`${kind}.bin`));
  }

  // The kind names a file, so it is checked against the contract here as well as at the prompt.
  private path(kind: AgentClientKind): string { return agentCredentialPath(this.home, AgentClientKindSchema.parse(kind)); }
}
