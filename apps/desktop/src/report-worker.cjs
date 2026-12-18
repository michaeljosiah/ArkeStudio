// This trusted entry runs in a disposable Node process. No module bytes reach
// WebAssembly in Electron main. Keep the watchdog outside the guest's thread.
const { Worker, isMainThread, workerData, parentPort } = require("node:worker_threads");

function check(ok) {
  if (!ok) throw new Error("Unsupported report module");
}

// Version 1 accepts one (i32) -> i32 type and exactly one fixed page.
// Let V8 check section order, code, indices and lengths. Exclude imported
// resources, tables, GC types, globals, start functions and extra memories.
function checkSections(bytes) {
  const sections = new Set([0, 1, 3, 5, 7, 10, 11]);
  let offset = 8;
  while (offset < bytes.length) {
    const id = bytes[offset++];
    check(sections.has(id));
    let size = 0;
    for (let shift = 0; ; shift += 7) {
      check(shift <= 14 && offset < bytes.length);
      const byte = bytes[offset++];
      size += (byte & 127) << shift;
      if (byte < 128) break;
    }
    check(offset + size <= bytes.length);
    if (id === 1) check(bytes.subarray(offset, offset + size).equals(Buffer.from([1, 0x60, 1, 0x7f, 1, 0x7f])));
    if (id === 5) check(bytes.subarray(offset, offset + size).equals(Buffer.from([1, 1, 1, 1])));
    offset += size;
  }
}

function run({ program, text }) {
  const bytes = Buffer.from(program, "base64");
  const input = Buffer.from(text);
  check(bytes.length <= 16384 && input.length > 0 && input.length <= 32768);
  checkSections(bytes);
  const module = new WebAssembly.Module(bytes);
  check(WebAssembly.Module.imports(module).length === 0);
  const { memory, run } = new WebAssembly.Instance(module).exports;
  check(memory instanceof WebAssembly.Memory && typeof run === "function");
  const page = Buffer.from(memory.buffer);
  page.set(input);
  const length = run(input.length);
  check(Number.isInteger(length) && length > 0 && length <= 8192);
  return new TextDecoder("utf-8", { fatal: true }).decode(page.subarray(32768, 32768 + length));
}

async function supervise() {
  // Also bound a call if the parent exits without a chance to kill us.
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    check(size <= 224 * 1024);
    chunks.push(chunk);
  }
  const request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  check(request.version === 1 && /^[a-f0-9]{32}$/.test(request.session));
  const worker = new Worker(__filename, {
    workerData: request,
    resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 4, stackSizeMb: 2 },
  });
  const timer = setTimeout(() => process.exit(2), 2000);
  worker.once("error", () => process.exit(1));
  worker.once("message", report => {
    clearTimeout(timer);
    process.stdout.write(JSON.stringify({ version: 1, session: request.session, report }));
  });
}

if (isMainThread) {
  supervise().catch(() => process.exit(1));
} else {
  parentPort.postMessage(run(workerData), []);
}
