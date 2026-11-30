import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { agentCredentialPath, agentDiscoveryPath, agentHome, appDataDir } from "../../src/agent-home.js";
import { AgentCredentials, plainProtector, windowsProtector, type Protector } from "../../src/arke-cli/credential.js";

const PROOF = "c4".repeat(32);
// Stands in for the OS: reversible, and nothing like the proof on disk.
const reversing: Protector = {
  protect: async secret => Buffer.from([...secret].reverse().map(byte => byte ^ 0x5a)),
  unprotect: async blob => Buffer.from([...blob].map(byte => byte ^ 0x5a).reverse()),
};
async function home() {
  const dir = await mkdtemp(join(tmpdir(), "arke-credential-"));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

it("names one agent home per channel, the same from main and from the command (R-44)", () => {
  assert.equal(agentHome("production", "app-data"), join("app-data", "ArkeStudio", "agents"));
  assert.equal(agentHome("development", "app-data"), join("app-data", "ArkeStudioDev", "agents"));
  assert.throws(() => agentHome("typo", "app-data"), /Unknown/);
  assert.equal(agentDiscoveryPath("home"), join("home", "agent-listener.json"));
  assert.equal(agentCredentialPath("home", "claude-code"), join("home", "credentials", "claude-code.bin"));
  // Electron's appData, for a process that cannot ask Electron.
  assert.equal(appDataDir("win32", { APPDATA: "C:\\Users\\maren\\AppData\\Roaming" }, "C:\\Users\\maren"), "C:\\Users\\maren\\AppData\\Roaming");
  assert.equal(appDataDir("darwin", {}, "/Users/maren"), join("/Users/maren", "Library", "Application Support"));
  assert.equal(appDataDir("linux", { XDG_CONFIG_HOME: "/x" }, "/home/maren"), "/x");
  assert.equal(appDataDir("linux", {}, "/home/maren"), join("/home/maren", ".config"));
});

it("keeps a proof per client kind, protected, and gives it back (R-4)", async () => {
  const h = await home();
  try {
    const credentials = new AgentCredentials(h.dir, reversing);
    assert.equal(await credentials.read("claude-code"), null);
    assert.deepEqual(await credentials.kinds(), []);
    await credentials.write("claude-code", PROOF);
    await credentials.write("codex", "d5".repeat(32));
    assert.equal(await credentials.read("claude-code"), PROOF);
    assert.equal(await credentials.read("codex"), "d5".repeat(32));
    assert.equal(await credentials.read("opencode"), null);
    assert.deepEqual(await credentials.kinds(), ["claude-code", "codex"]);

    const onDisk = await readFile(agentCredentialPath(h.dir, "claude-code"));
    assert.equal(onDisk.includes(PROOF), false, "the file holds what the protector made, never the proof");
    assert.deepEqual((await readdir(join(h.dir, "credentials"))).sort(), ["claude-code.bin", "codex.bin"], "no temporary file is left behind");

    // Pairing again replaces it whole.
    await credentials.write("claude-code", "e6".repeat(32));
    assert.equal(await credentials.read("claude-code"), "e6".repeat(32));

    assert.equal(await credentials.remove("claude-code"), true);
    assert.equal(await credentials.remove("claude-code"), false);
    assert.equal(await credentials.read("claude-code"), null);
  } finally { await h.cleanup(); }
});

it("reads anything that is not this user's proof as not paired", async () => {
  const h = await home();
  try {
    const credentials = new AgentCredentials(h.dir, reversing);
    await credentials.write("codex", PROOF);
    // Another account's blob, or a damaged file: the protector cannot open it.
    const refusing = new AgentCredentials(h.dir, { protect: reversing.protect, unprotect: async () => { throw new Error("not yours"); } });
    assert.equal(await refusing.read("codex"), null);
    await writeFile(agentCredentialPath(h.dir, "codex"), await reversing.protect(Buffer.from("not a proof")));
    assert.equal(await credentials.read("codex"), null);
    await assert.rejects(credentials.write("codex", "short"), /not a pairing proof/);
    await assert.rejects(credentials.write("../escape" as never, PROOF), "a kind is the contract's, never a path");
  } finally { await h.cleanup(); }
});

it("keeps the file to its owner where the OS has no per-user protection", { skip: process.platform === "win32" }, async () => {
  const h = await home();
  try {
    const credentials = new AgentCredentials(h.dir, plainProtector);
    await credentials.write("codex", PROOF);
    assert.equal((await stat(agentCredentialPath(h.dir, "codex"))).mode & 0o777, 0o600);
    assert.equal((await stat(join(h.dir, "credentials"))).mode & 0o777, 0o700);
    assert.equal(await credentials.read("codex"), PROOF);
  } finally { await h.cleanup(); }
});

it("round-trips through Windows DPAPI for the current user", { skip: process.platform !== "win32" }, async () => {
  const h = await home();
  try {
    const credentials = new AgentCredentials(h.dir, windowsProtector());
    await credentials.write("claude-code", PROOF);
    const onDisk = await readFile(agentCredentialPath(h.dir, "claude-code"));
    assert.equal(onDisk.includes(PROOF), false);
    assert.ok(onDisk.length > 64, "a DPAPI blob, larger than what it protects");
    assert.equal(await credentials.read("claude-code"), PROOF);
    // A blob that DPAPI did not make for this user opens nothing.
    await writeFile(agentCredentialPath(h.dir, "claude-code"), Buffer.from(PROOF, "utf8"));
    assert.equal(await credentials.read("claude-code"), null);
  } finally { await h.cleanup(); }
});
