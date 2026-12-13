import { createHash } from "node:crypto";
import { mkdir, readFile, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { AceMusicService, atomicWriteFile, ChildSupervisor, registerExitBackstop, type ChildLedger, type SupervisedSpec } from "@arke-studio/coordinator";

// The offline Windows x64 package qualified with V1 Flash. The trusted folder is
// chosen by the desktop owner and never comes from a world, job or renderer path.
const CLI_SHA256 = "256c754252ecb450cf945d6e4635414d93caeffc27d1e89270d20d90de7f24f1";
const RUNTIME = "201c4b6368cf7c20155e410e1cccea3738450e9d3ee9a494abac977c0d99e5ea";
const python = (root: string) => join(root, "runtime", RUNTIME, "venv", "Scripts", "python.exe");
const cli = (root: string) => join(root, "cli", "acemusic.exe");

export async function verifyAceMusic(root: string) {
  if (process.platform !== "win32" || process.arch !== "x64" || !isAbsolute(root) ||
    root.startsWith("\\\\") || root.startsWith("//") || root.includes("{port}")) throw new Error("Choose a local Windows x64 installation.");
  const binary = await stat(cli(root));
  if (!binary.isFile() || binary.size > 128 * 1024 * 1024 ||
      createHash("sha256").update(await readFile(cli(root))).digest("hex") !== CLI_SHA256) throw new Error("ACE Music v0.1.2 is required.");
  for (const path of [python(root), "models/lm-int8/model.safetensors", "models/lm-int8/tokenizer.json",
    "models/dit/weights.safetensors", "models/decoder/weights.safetensors"]) {
    const file = await stat(isAbsolute(path) ? path : join(root, path));
    if (!file.isFile() || file.size < 1) throw new Error("Incomplete ACE Music runtime.");
  }
  await mkdir(join(root, "temp"), { recursive: true });
}

export function aceMusicSpec(appRoot: string, root: string, port: number): SupervisedSpec {
  const system = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[1] !== undefined && ["SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "PATH", "PATHEXT", "COMSPEC", "USERPROFILE",
      "LOCALAPPDATA", "APPDATA", "PROGRAMDATA", "PROGRAMFILES", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
      "CUDA_PATH", "CUDA_VISIBLE_DEVICES"].includes(entry[0].toUpperCase())));
  return {
    id: "ace-music", port, command: cli(root), inheritEnv: false,
    args: ["serve", "--models", join(root, "models"), "--out", join(root, "songs"), "--staged", "--precision", "int8", "--port", "{port}"],
    env: {
      ...system, ACEMUSIC_HOST: "http://127.0.0.1:{port}", ACEMUSIC_RUNTIME_DIR: join(root, "runtime"),
      ACEMUSIC_PYTHON: python(root), XDG_CONFIG_HOME: join(root, "config"),
      TEMP: join(root, "temp"), TMP: join(root, "temp"), PYTHONUTF8: "1",
      TORCH_HOME: join(root, "torch"), TRITON_CACHE_DIR: join(root, "triton"),
      VLLM_CACHE_ROOT: join(root, "vllm"), TORCHINDUCTOR_CACHE_DIR: join(root, "inductor"),
      HF_HOME: join(root, "hf"), HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1",
      HF_HUB_DISABLE_IMPLICIT_TOKEN: "1", VLLM_NO_USAGE_STATS: "1", DO_NOT_TRACK: "1",
    },
    logFile: join(appRoot, "logs", "engines", "ace-music.log"),
    healthPath: "/api/info", readyTimeoutMs: 15 * 60_000, probeIntervalMs: 2000,
    healthIntervalMs: 0, maxRestarts: 0,
    validateHealth: async response => {
      const info = await response.json() as { readiness?: string };
      if (info.readiness === "warming" || info.readiness === "loading") return false;
      return info.readiness === "ready" || { ok: false, reason: "ACE Music could not load the local model." };
    },
  };
}

export function desktopAceMusic(appRoot: string, ledger: ChildLedger, select: () => Promise<string | null>) {
  const file = join(appRoot, "ace-music.json");
  return new AceMusicService({
    load: async () => {
      try {
        const setting: unknown = JSON.parse(await readFile(file, "utf8"));
        if (typeof setting !== "string" && setting !== null) throw new Error("Invalid ACE Music installation.");
        return setting;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        return process.env.ARKE_ACE_MUSIC_HOME || null;
      }
    },
    select, save: root => atomicWriteFile(file, JSON.stringify(root) + "\n"),
    verify: verifyAceMusic,
    create: (root, port) => {
      const worker = new ChildSupervisor(aceMusicSpec(appRoot, root, port), { ledger });
      return { worker, unregister: registerExitBackstop(worker) };
    },
  });
}
