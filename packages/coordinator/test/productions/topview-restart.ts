import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Job } from "@arke-studio/contracts";
import { JobQueue, type DispatchClient } from "../../src/queue/dispatcher.js";
import { LedgerFile } from "../../src/spend/ledger.js";
import { tempDir } from "../tmp.js";
import { until } from "../wait.js";

/** SPEC-009 §2.4, SPEC-069 R-27. Stop a copy of the actual Take Score journal
 * on either side of the provider acknowledgement. No live quote survives. */
export async function checkTopviewRestart(original: string, delivered: Job, provider: DispatchClient) {
  const rows = (await readFile(original, "utf8")).trimEnd().split("\n");
  const jobs: Job[] = rows.map(row => JSON.parse(row));
  for (const status of ["submitting", "running"] as const) {
    const at = jobs.findIndex(job => job.id === delivered.id && job.status === status);
    assert.ok(at >= 0);
    const accepted = status === "running";
    assert.equal(jobs[at]!.providerJobId, accepted ? "task" : null);
    const dir = await tempDir("arke-topview-restart-");
    const journalPath = join(dir, "jobs.jsonl"), ledgerPath = join(dir, "ledger.jsonl");
    await writeFile(journalPath, rows.slice(0, at + 1).join("\n") + "\n");
    const calls: string[] = [];
    let settled = false;
    const open = () => new JobQueue({
      journalPath, ledger: new LedgerFile(ledgerPath), getKey: async () => "test-credential",
      emit: () => {}, onTerminal: () => { settled = true; },
      landInWorld: async (_, save) => { await save(dir); return true; },
      prepareTopview: async () => { calls.push("prepare"); throw new Error("No fresh approval"); },
      clients: { topview: {
        declarations: provider.declarations,
        async submit() { calls.push("submit"); throw new Error("Duplicate submission"); },
        poll(...args) { calls.push("poll " + args[1]); return provider.poll(...args); },
        fetchArtifacts(...args) { calls.push("fetch " + args[1]); return provider.fetchArtifacts(...args); },
        async cancel() { calls.push("cancel"); },
      } },
    });
    const id = delivered.id;
    const first = open();
    try {
      const report = await first.start();
      assert.equal(report.find(item => item.jobId === id)?.action, accepted ? "resumed-polling" : "held-for-user");
      if (accepted) {
        await until(() => settled, "recovered Topview result and charge");
        assert.equal(first.get(id)?.status, "succeeded");
      } else {
        assert.match(first.get(id)!.error!, /Topview may have accepted and charged/);
        assert.deepEqual(await new LedgerFile(ledgerPath).readAll(), []);
      }
    } finally { await first.dispose(); }

    const reopened = open();
    try {
      await reopened.start();
      if (!accepted) {
        await reopened.resolveHeld(id, "resubmit");
        assert.equal(reopened.get(id)?.status, "needs-reconciliation");
        await reopened.resolveHeld(id, "discard");
      }
      assert.equal(reopened.get(id)?.status, accepted ? "succeeded" : "cancelled");
    } finally { await reopened.dispose(); }
    assert.deepEqual(calls, accepted ? ["poll task", "fetch task"] : []);
    const entries = await new LedgerFile(ledgerPath).readAll();
    assert.deepEqual(entries.map(row => [row.jobId, row.actualMicroUsd]), [[id, accepted ? 102500 : null]]);
  }
}
