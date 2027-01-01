import { spawn } from "node:child_process";

/** Offline flags are not a credential boundary: the optional worker gets only runtime variables. */
export function localAnalysisEnvironment(host: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const names = ["SystemRoot", "WINDIR", "COMSPEC", "PATH", "PATHEXT", "TEMP", "TMP", "TMPDIR",
    "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "HOME", "CUDA_PATH", "CUDA_VISIBLE_DEVICES",
    "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH", "OMP_NUM_THREADS", "MKL_NUM_THREADS"] as const;
  const env: Record<string, string> = {};
  for (const name of names) { const value = host[name]; if (value) env[name] = value; }
  return { ...env, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_HUB_DISABLE_TELEMETRY: "1",
    PYTHONNOUSERSITE: "1", TOKENIZERS_PARALLELISM: "false" };
}

/** Wait for close even after cancellation. A world can close while the worker is still writing. */
export function runLocalAnalysis(python: string, args: string[], input: string | Uint8Array, timeoutMs: number,
  signal: AbortSignal, spawnProcess = spawn): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Local analysis stopped")); return; }
    const child = spawnProcess(python, ["-I", ...args], {
      windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"],
      env: localAnalysisEnvironment(),
    });
    let output = Buffer.alloc(0), stderrBytes = 0, failed = false;
    const stop = () => { failed = true; child.kill("SIGKILL"); };
    const timer = setTimeout(stop, timeoutMs);
    signal.addEventListener("abort", stop, { once: true });
    child.stdout.on("data", (chunk: Buffer) => {
      if (output.length + chunk.length > 65536) { stop(); return; }
      output = Buffer.concat([output, chunk]);
    });
    child.stderr.on("data", (chunk: Buffer) => { stderrBytes += chunk.length; if (stderrBytes > 65536) stop(); });
    child.on("error", () => { failed = true; });
    child.stdin.on("error", () => { failed = true; });
    child.on("close", code => {
      clearTimeout(timer); signal.removeEventListener("abort", stop);
      // Worker errors may include paths, library diagnostics or media text. Never forward them.
      if (failed || code !== 0 || signal.aborted) { reject(new Error("Local analysis failed, was stopped or exceeded its bounded profile")); return; }
      try { resolve(JSON.parse(output.toString("utf8"))); } catch { reject(new Error("Invalid local analysis response")); }
    });
    child.stdin.end(input);
    if (signal.aborted) stop();
  });
}
