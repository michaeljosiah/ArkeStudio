import type { JobQueue } from "../queue/dispatcher.js";
import type { CommandModule } from "./router.js";

/** The job queue: cancelling, retrying a finalization, deleting, deciding a held job, resuming. No world. */
export function jobCommands(deps: { jobQueue: () => JobQueue | null }) {
  return {
    "cancel-job": { scope: "none", async handle(msg) { await deps.jobQueue()?.cancel(msg.jobId); } },
    "retry-job-finalization": { scope: "none", async handle(msg) { await deps.jobQueue()?.retryFinalization(msg.jobId); } },
    "delete-job": { scope: "none", async handle(msg) { await deps.jobQueue()?.delete(msg.jobId); } },
    "resolve-held-job": { scope: "none", async handle(msg) { await deps.jobQueue()?.resolveHeld(msg.jobId, msg.decision); } },
    // A job that comes back says so by moving to Running; one that stays failed says why on the
    // toaster, since the row itself does not change (issue 3397).
    "recover-failed-job": { scope: "none", async handle(msg) {
      const outcome = await deps.jobQueue()?.recoverFailed(msg.jobId);
      if (outcome?.status === "unchanged") throw new Error(outcome.reason);
    } },
    // The message IS the explicit confirmation resuming a paused provider (SPEC-009 D7).
    "queue-resume": { scope: "none", handle(msg) { deps.jobQueue()?.resume(msg.provider); } },
  } satisfies CommandModule;
}
