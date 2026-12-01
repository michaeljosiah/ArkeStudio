import assert from "node:assert/strict";
import { it } from "node:test";
import type { ClientMessage } from "@arke-studio/contracts";
import { jobCommands } from "../../src/commands/jobs.js";
import { CommandRouter } from "../../src/commands/router.js";
import type { JobQueue, RecoverFailedOutcome } from "../../src/queue/dispatcher.js";

it("says why a failed job asked about again stays failed, and nothing when it comes back (issue 3397)", async () => {
  const failures: unknown[] = [];
  const asked: string[] = [];
  let outcome: RecoverFailedOutcome = { status: "unchanged", reason: 'Still failed at Higgsfield · higgsfield: status "nsfw"' };
  const queue = { recoverFailed: async (jobId: string) => { asked.push(jobId); return outcome; } } as unknown as JobQueue;
  const router = new CommandRouter(
    { openStore: () => undefined, fail: (command, _requestId, error) => { failures.push({ command, error: error instanceof Error ? error.message : error }); } },
    [jobCommands({ jobQueue: () => queue })],
  );
  const jobId = "jb_01J8E0000000000000000000J1";
  const press: ClientMessage = { kind: "recover-failed-job", jobId };

  // The row does not change for an answer that leaves the job failed, so the toaster says why.
  await router.dispatch(press);
  assert.deepEqual(failures, [{ command: "recover-failed-job", error: 'Still failed at Higgsfield · higgsfield: status "nsfw"' }]);

  // A job that comes back says so by moving to Running; one there is nothing to ask about says nothing.
  outcome = { status: "watching", state: "succeeded" };
  await router.dispatch(press);
  outcome = { status: "ignored" };
  await router.dispatch(press);
  assert.equal(failures.length, 1);
  assert.deepEqual(asked, [jobId, jobId, jobId]);
});
