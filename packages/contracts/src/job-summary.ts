import { JobSchema, type Job } from "./job.js";
import { z } from "zod";
import { IsoDateTimeSchema } from "./ids.js";
import { StorageRootRoleSchema } from "./storage-health.js";
import { TakeRequestSchema } from "./take-request.js";
import { matchesSentTake, TopviewDecisionSchema } from "./topview.js";

/** Current queue observation, never persisted as dispatch/retry authority. */
export const JobStorageWaitSchema = z.object({
  phase: z.enum(["submission", "result"]),
  reason: z.enum(["space", "unavailable"]),
  observedAt: IsoDateTimeSchema,
  checking: z.boolean().optional(),
  /**
   * Submitted without a verified storage check: capacity or accounting could not be confirmed,
   * which is not a measured shortage, so the job went on with this warning instead of waiting
   * (owner, 2026-11-02; SPEC-062 R-5 amendment). Present while the job runs; never a hold.
   */
  advisory: z.boolean().optional(),
  detail: z.object({
    code: z.enum(["capacity-unavailable", "capacity-stale", "mapping-changed", "unbounded-output", "space", "audit-unavailable", "reconciliation-required", "reservation-limit", "stopped", "destination-unavailable", "different-volumes"]),
    roles: z.array(StorageRootRoleSchema).max(5),
    measuredAt: z.number().int().nonnegative().safe().optional(),
    availableBytes: z.number().int().nonnegative().safe().optional(),
    deficitBytes: z.number().int().nonnegative().safe().optional(),
  }).strict().optional(),
}).strict();
export type JobStorageWait = z.infer<typeof JobStorageWaitSchema>;

/** Wire-only projection. The queue journal retains the complete dispatch parameters. */
export const JobSummarySchema = JobSchema.extend({
  omittedParams: z.array(z.string()).optional(),
  /** Approved Cut destinations only. The sealed request stays in the journal. */
  topviewRanges: z.array(TakeRequestSchema.shape.pieces.element.pick({
    clipId: true, shotId: true, startFrame: true, endFrame: true,
  })).optional(),
  storageWait: JobStorageWaitSchema.optional(),
  /**
   * How long the engine itself says the run took (issue 2401), on the one update that reports its
   * success and never again. Outside the journal, so a replayed job can never be measured twice.
   */
  engineSec: z.number().positive().optional(),
});
export type JobSummary = z.infer<typeof JobSummarySchema>;

export function pendingTopviewTake(job: Job) {
  return job.provider === "topview" && job.model === "topview-happywan" && (job.cancellationUncertain ||
    ["queued", "submitting", "running", "needs-reconciliation"].includes(job.status) || job.finalization?.status === "pending");
}

// Screens use routing, recovery, reference and cost metadata, not these provider payloads.
// Keep voice-design text: its candidate chooser displays that audition transcript.
export function jobSummary(job: Job): JobSummary {
  const params = { ...job.params };
  const omittedParams: string[] = [];
  for (const key of ["prompt", "text", "turns", "instructions", "authoredText", "lookPrompt", "topviewDecision"]) {
    if (key === "text" && job.target.kind === "voice-design") continue;
    if (Object.hasOwn(params, key)) { delete params[key]; omittedParams.push(key); }
  }
  if (!omittedParams.length) return job;
  const summary: JobSummary = { ...job, params, omittedParams };
  if (pendingTopviewTake(job)) {
    const saved = TopviewDecisionSchema.safeParse(job.params.topviewDecision).data;
    const source = job.params.provenance as { sceneId?: unknown } | undefined;
    if (saved && saved.approval.worldId === job.worldId && saved.request.productionId === job.productionId &&
        saved.request.sceneId === source?.sceneId && matchesSentTake(saved)) {
      summary.topviewRanges = saved.request.pieces.map(({ clipId, shotId, startFrame, endFrame }) =>
        ({ clipId, shotId, startFrame, endFrame }));
    }
  }
  return summary;
}
