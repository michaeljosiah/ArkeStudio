import type { Job } from "@arke-studio/contracts";

/**
 * Jobs a caller awaits to their end — an audiobook run's parts, a heard block's (SPEC-047 R-16,
 * R-45). The queue reports a job's end once, to whoever is listening then, and the caller only
 * starts waiting after enqueue returns: a job that ends in between is held until someone waits,
 * so that race can never lose an answer.
 *
 * Hearing a block once never answered (2026-10-03): its jobs ended unheard because only a run's
 * part was settled here, and the press sat on `reading…` with the file landed and paid for. So a
 * registered waiter is answered whatever the job was asked for; `hold` decides only which jobs
 * are kept for a waiter still to come, since a job nobody will wait for must not be kept forever.
 *
 * Every waiter on a job is answered (codex on PR 3565): one resolver per job let a second wait
 * on a running job replace the first, and the press that sent it never finished. A waiter that
 * stops listening, the Studio closing, is let go, and does not keep the job from being held.
 */
export class JobWaiters {
  private readonly waiting = new Map<string, Array<(job: Job) => void>>();
  private readonly ended = new Map<string, Job>();

  wait(jobId: string, signal?: AbortSignal): Promise<Job> {
    const done = this.ended.get(jobId);
    if (done !== undefined) {
      this.ended.delete(jobId);
      return Promise.resolve(done);
    }
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const answer = (job: Job) => { signal?.removeEventListener("abort", abandon); resolve(job); };
      const abandon = () => {
        const left = (this.waiting.get(jobId) ?? []).filter((waiter) => waiter !== answer);
        if (left.length > 0) this.waiting.set(jobId, left);
        else this.waiting.delete(jobId);
        reject(signal!.reason);
      };
      signal?.addEventListener("abort", abandon, { once: true });
      this.waiting.set(jobId, [...(this.waiting.get(jobId) ?? []), answer]);
    });
  }

  /** A job reached its end: its waiters are answered, or the job held for one when `hold`. */
  settle(job: Job, hold: boolean): void {
    const waiters = this.waiting.get(job.id);
    if (waiters !== undefined) {
      this.waiting.delete(job.id);
      for (const waiter of waiters) waiter(job);
    } else if (hold) {
      this.ended.set(job.id, job);
    }
  }
}
