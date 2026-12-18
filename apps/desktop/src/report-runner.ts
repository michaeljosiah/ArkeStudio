import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

export type ReportResult =
  | { ok: true; report: string }
  | { ok: false; reason: "invalid" | "cancelled" | "timeout" | "unavailable" | "crash" };

function decode(bytes: Buffer, session: string): ReportResult {
  try {
    const reply = JSON.parse(bytes.toString("utf8"));
    if (reply.version === 1 && reply.session === session && typeof reply.report === "string" &&
        reply.report.trim() && Buffer.byteLength(reply.report) <= 8192 &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(reply.report.replace(/[\t\n]/g, ""))) {
      return { ok: true, report: reply.report };
    }
  } catch { /* No guest content in errors. */ }
  return { ok: false, reason: "invalid" };
}

/** Both paths come from the application. No package controls argv, cwd or environment. */
export function runReport(worker: string, program: string, text: string, signal: AbortSignal,
  executable = process.execPath): Promise<ReportResult> {
  if (signal.aborted) return Promise.resolve({ ok: false, reason: "cancelled" });
  if (!text || Buffer.byteLength(text) > 32768 || !program || program.length > 21848 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(program) || Buffer.from(program, "base64").toString("base64") !== program)
    return Promise.resolve({ ok: false, reason: "invalid" });

  const session = randomBytes(16).toString("hex");
  return new Promise<ReportResult>(resolve => {
    const child = spawn(executable, [worker], {
      cwd: dirname(worker), windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
      env: { ELECTRON_RUN_AS_NODE: "1" },
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let failure: ReportResult | undefined;
    function stop(result: ReportResult) {
      failure ??= result;
      child.kill("SIGKILL");
    }
    const cancel = () => stop({ ok: false, reason: "cancelled" });
    const timer = setTimeout(() => stop({ ok: false, reason: "timeout" }), 8000);
    signal.addEventListener("abort", cancel, { once: true });
    child.once("error", () => { failure ??= { ok: false, reason: "unavailable" }; });
    child.stdin.once("error", () => stop({ ok: false, reason: "crash" }));
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 50 * 1024) stop({ ok: false, reason: "invalid" });
      else chunks.push(chunk);
    });
    child.stdout.once("error", () => stop({ ok: false, reason: "crash" }));
    child.once("close", code => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      if (failure) resolve(failure);
      else if (code === 0) resolve(decode(Buffer.concat(chunks), session));
      else resolve({ ok: false, reason: code === 2 ? "timeout" : code === 1 ? "invalid" : "crash" });
    });
    child.stdin.end(JSON.stringify({ version: 1, session, program, text }));
  }).catch(() => ({ ok: false, reason: "unavailable" }));
}
