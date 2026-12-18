import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { createStudioHost, FsWorldProvider } from "@arke-studio/coordinator";
import type { ReportCommand } from "@arke-studio/contracts";
import { createChapter, createProduction, saveChapter } from "../../../packages/coordinator/src/productions/ops.js";
import { writeZip } from "../../../packages/coordinator/src/productions/zip.js";
import { manageExtensions } from "../src/extensions.js";
import { runReport } from "../src/report-runner.js";
import { SelectionReports } from "../src/selection-reports.js";

it("runs just the approved selection and drops results after revocation or change", { timeout: 60000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "studio-reports-"));
  const provider = new FsWorldProvider(root);
  const { server, coordinator } = createStudioHost({ appRoot: root, provider, adapter: null, appVersion: "test",
    changeLogPath: join(root, "changes.jsonl"), storageHealth: null, systemResources: null,
    recoveryControl: null, recoveryHistory: null });
  t.after(async () => { await server.stop(); await provider.close(); await rm(root, { recursive: true, force: true }); });
  await server.start(0);
  const { worldId } = await provider.createWorld({ name: "Reports" });
  const second = await provider.createWorld({ name: "Other" });
  await coordinator.openWorld(worldId);
  const store = provider.openStore()!;
  await createProduction(store, { title: "Story", format: "story" });
  const chapter = await createChapter(store, "story", { title: "River", order: 1 });
  const passage = "Río Azul Río Azul";
  const prefix = "Private. ";
  const { hash } = await saveChapter(store, "story", chapter, prefix + passage + " hidden.");
  const registry = coordinator.extensions!;
  const manifest = JSON.parse(await readFile(new URL("../../../docs/extensions/repetition/extension.json", import.meta.url), "utf8"));
  const source = join(root, "report.arke-extension");
  const worker = fileURLToPath(new URL("../src/report-worker.cjs", import.meta.url));
  let approve = true;
  let calls = 0;
  let change = async () => {};
  let crash = false;
  const reports = new SelectionReports(async (program, text, signal) => {
    calls++;
    assert.equal(text, passage);
    await change();
    if (crash) return { ok: false, reason: "crash" };
    return runReport(worker, program, text, signal);
  });
  const host = {
    ready: () => true, pick: async () => source, capture: (input: ReportCommand) => coordinator.captureReport(input),
    confirm: async (action: string, _title: string, detail: string) => {
      if (action === "Run once") {
        assert(detail.includes(passage) && !detail.includes("Private") && !detail.includes("hidden"));
      } else assert.match(detail, /WebAssembly/);
      return approve;
    },
  };
  const invoke = (input: unknown) => manageExtensions(registry, input, {
    ...host, report: command => reports.handle(command, registry, host),
  });
  async function install(version: string) {
    const data = Buffer.from(JSON.stringify({ ...manifest, version }));
    await writeFile(source, await writeZip([{ name: "extension.json", data }]));
    assert.deepEqual(await invoke({ kind: "install" }), { status: "changed" });
    const row = registry.snapshot().packages[0]!;
    assert("revision" in row);
    assert(!JSON.stringify(coordinator.getState()).includes(manifest.contributes.reports[0].program));
    return row.revision;
  }
  const command: ReportCommand = { kind: "run-report", request: randomUUID(), worldId, productionId: "story",
    chapterId: "river", hash, start: prefix.length, end: prefix.length + passage.length,
    id: manifest.id, revision: await install("1.0.0"), report: "repeat" };
  assert.equal((await new SelectionReports(null).handle(command, registry, host)).status, "failed");
  approve = false;
  assert.equal((await invoke(command)).status, "cancelled");
  approve = true;
  for (const fields of [{ start: command.end }, { end: 99999 }, { slot: "production" }, { program: "forged" }, { hash: "sha256:" + "a".repeat(64) },
    { worldId: second.worldId }, { revision: randomUUID() }]) {
    assert.equal((await invoke({ ...command, ...fields })).status, "failed");
  }
  assert.equal(calls, 0);
  assert.deepEqual(await invoke(command), { status: "report", text: "Repeated phrase: Río Azul" });
  change = async () => { await invoke({ kind: "cancel-report", request: command.request }); };
  assert.equal((await invoke(command)).status, "cancelled");
  change = async () => { command.revision = await install("1.1.0"); };
  assert.equal((await invoke(command)).status, "cancelled");
  change = async () => { await coordinator.openWorld(second.worldId); };
  assert.equal((await invoke(command)).status, "failed");
  await coordinator.openWorld(worldId);
  change = async () => {};
  crash = true;
  const before = calls;
  for (let i = 0; i < 4; i++) {
    const result = await invoke(command);
    assert(result.status === "failed" && !result.reason.includes(passage));
  }
  assert.equal(calls, before + 3);
  crash = false;
  command.revision = await install("1.2.0");
  change = async () => { await saveChapter(provider.openStore()!, "story", chapter, "Revised"); };
  assert.equal((await invoke(command)).status, "failed");
  assert.equal(calls, before + 4);
});
