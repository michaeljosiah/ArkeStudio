import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { runReport } from "../src/report-runner.js";

const worker = fileURLToPath(new URL("../src/report-worker.cjs", import.meta.url));
const section = (id: number, ...data: number[]) => [id, data.length, ...data];
const name = (s: string) => [s.length, ...Buffer.from(s)];

// Tiny valid modules with one function. Use V8's validator to ensure a denial
// tests the host profile, rather than a broken bytecode fixture.
function fixture(instructions: number[], memory = [1, 1, 1, 1], extra: number[] = []) {
  const body = [0, ...instructions, 0x0b];
  const bytes = Buffer.from([
    0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, 1, 0x60, 1, 0x7f, 1, 0x7f),
    ...extra, ...section(3, 1, 0), ...section(5, ...memory),
    ...section(7, 2, ...name("memory"), 2, 0, ...name("run"), 0, extra.length ? 1 : 0),
    ...section(10, 1, body.length, ...body),
  ]);
  assert((globalThis as any).WebAssembly.validate(bytes));
  return bytes.toString("base64");
}

// Copy exactly the supplied UTF-8 selection into the output region.
const copy = fixture([0x41, 0x80, 0x80, 2, 0x41, 0, 0x20, 0, 0xfc, 10, 0, 0, 0x20, 0]);
const hang = fixture([3, 0x40, 0x0c, 0, 0x0b, 0x41, 1]);
it("uses the shipped Electron runtime in Node mode on Windows", { skip: process.platform !== "win32" }, async () => {
  const executable = createRequire(import.meta.url)("electron");
  const signal = new AbortController().signal;
  assert.deepEqual(await runReport(worker, copy, "Río", signal, executable), { ok: true, report: "Río" });
  assert.deepEqual(await runReport(worker, hang, "test", signal, executable), { ok: false, reason: "timeout" });
});

const run = (program: string, text = "Río", signal = new AbortController().signal) =>
  runReport(worker, program, text, signal);

it("copies only the selection and enforces UTF-8 input and output limits", async () => {
  assert.deepEqual(await run(copy), { ok: true, report: "Río" });
  assert.deepEqual(await run(copy, "é".repeat(4096)), { ok: true, report: "é".repeat(4096) });
  for (const text of ["", "\0", "é".repeat(16385), "x".repeat(8193)])
    assert.deepEqual(await run(copy, text), { ok: false, reason: "invalid" });
});

it("denies all imports including file, environment, process, device, native and socket APIs", async () => {
  for (const field of ["path_open", "environ_get", "spawn", "device", "dlopen", "sock_open"]) {
    const imports = section(2, 1, ...name("wasi_snapshot_preview1"), ...name(field), 0, 0);
    assert.deepEqual(await run(fixture([0x20, 0, 0x10, 0], undefined, imports)), { ok: false, reason: "invalid" });
  }
});

it("refuses extra memory, malformed code, a trap and a hang, then accepts the next call", async () => {
  for (const module of ["not base64", "AAAA", fixture([0x41, 1], [1, 1, 1, 2]), fixture([0])])
    assert.deepEqual(await run(module), { ok: false, reason: "invalid" });
  assert.deepEqual(await run(hang), { ok: false, reason: "timeout" });
  assert.equal((await run(copy)).ok, true);
});

it("cancels a running child and refuses a pre-cancelled call", async () => {
  const controller = new AbortController();
  const result = run(hang, "test", controller.signal);
  setTimeout(() => controller.abort(), 100);
  assert.deepEqual(await result, { ok: false, reason: "cancelled" });
  assert.deepEqual(await run(copy, "test", controller.signal), { ok: false, reason: "cancelled" });
});

it("discards forged replies, bounds the pipe and handles abrupt worker exit", async t => {
  const dir = await mkdtemp(join(tmpdir(), "report-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const entry = join(dir, "fixture.cjs");
  for (const [code, reason] of [
    ["console.log('not JSON')", "invalid"],
    ["console.log(JSON.stringify({version:1,session:'other',report:'forged'}))", "invalid"],
    ["console.log('x'.repeat(65536))", "invalid"],
    ["process.exit(7)", "crash"],
  ]) {
    await writeFile(entry, "process.stdin.resume(); process.stdin.on('end', () => { " + code + " });");
    assert.deepEqual(await runReport(entry, copy, "test", new AbortController().signal), { ok: false, reason });
  }
  assert.equal((await run(copy)).ok, true);
});
