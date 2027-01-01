import { z } from "zod";
import { IsoDateTimeSchema, SlugSchema, TakeIdSchema, UlidSchema } from "./ids.js";
import type { ProductionBundle } from "./client-state.js";
import type { Take } from "./take.js";
import type { TakeRequest } from "./take-request.js";

export const RETURN_STRIP_FILE = "return-strip.png";
export const RETURN_STRIP_COLUMNS = 10;

const finding = z.enum(["flash", "flare", "change"]);
export type ReturnPictureFinding = z.infer<typeof finding>;
const reportedIssue = z.enum(["entrance", "exit", "wrong-speaker"]);

const exclusions = {
  flash: "Avoid sudden flashes or single bright frames.",
  flare: "Avoid brief patches of glare or lens flare.",
  change: "Keep people and objects continuous. Do not make anyone or anything appear or vanish abruptly.",
  entrance: "Show how each person enters. Do not make anyone appear without a possible entrance.",
  exit: "Show how each person leaves. Do not make anyone disappear without a possible exit.",
  "wrong-speaker": "Only the assigned speaker may mouth each line. Keep listeners silent when someone speaks off screen.",
};

export function pictureExclusions(samples: readonly { finding: ReturnPictureFinding | undefined; reported?: z.infer<typeof reportedIssue>;
  excepted?: boolean; peopleChanged?: boolean }[]) {
  const result = new Set<string>();
  for (const sample of samples) {
    if (!sample.finding || sample.excepted) continue;
    result.add(exclusions[sample.reported ?? sample.finding]);
    if (sample.peopleChanged && sample.finding !== "change") result.add(exclusions.change);
  }
  return [...result];
}

// SPEC-069 R-68. Review one second either side of the native finding, bounded
// by the source file. A seek to the flagged frame alone leaves it unresolved.
export function findingWindow(at: number, durationSec: number) {
  return { startSec: Math.max(0, at - 1), endSec: Math.min(durationSec, at + 1) };
}

const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);

const scanSchema = z.object({
  sourceHash: digest,
  durationSec: z.number().positive().finite(),
  cuts: z.array(z.number().positive().finite()),
});

/** Only evidence from the original media can describe a return. An empty
 * measurement means no transitions detected. No measurement means unknown. */
export function topviewCutScan(source: Pick<Take, "mediaHash" | "params">) {
  const parsed = scanSchema.safeParse(source.params.topviewCuts);
  if (!parsed.success || parsed.data.sourceHash !== source.mediaHash) return null;
  const { durationSec, cuts } = parsed.data;
  if (cuts.some((at, i) => at >= durationSec || (i > 0 && at <= cuts[i - 1]!))) return null;
  return { durationSec, cuts };
}

const review = {
  requestId: UlidSchema, productionId: SlugSchema, sourceId: TakeIdSchema, sourceHash: digest,
  approvalId: UlidSchema, approvalDigest: digest, previousId: UlidSchema.nullable(),
  at: z.number().finite().nonnegative(), finding,
  decision: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("flag"), issue: reportedIssue,
      startSec: z.number().finite().nonnegative(), endSec: z.number().finite().positive() }).strict(),
    z.object({ kind: z.literal("allow"), reason: z.string().trim().min(1).max(500),
      startSec: z.number().finite().nonnegative(), endSec: z.number().finite().positive() }).strict(),
    z.object({ kind: z.literal("reopen") }).strict(),
  ]),
};
export const ReviewFindingSchema = z.object({
  kind: z.literal("review-return-finding"), worldId: UlidSchema, ...review,
}).strict();
export const FindingReviewSchema = z.object({
  format: z.literal(1), ts: IsoDateTimeSchema, by: z.literal("user"), ...review,
}).strict();
export type FindingReview = z.infer<typeof FindingReviewSchema>;

/** Reject a damaged history as a unit so a lost reopen cannot silently
 * turn an older exception back on. */
export function parseFindingReviews(raw: string, productionId: string): FindingReview[] {
  if (raw && !raw.endsWith("\n")) throw new Error("Incomplete return review history.");
  const seen = new Set<string>();
  const latest = new Map<string, FindingReview>();
  return raw.split("\n").filter(line => line.trim()).map(line => {
    const record = FindingReviewSchema.parse(JSON.parse(line));
    const { sourceId, sourceHash, approvalId, approvalDigest, at, finding, requestId, decision } = record;
    const key = JSON.stringify([sourceId, sourceHash, approvalId, approvalDigest, at, finding]);
    const prior = latest.get(key);
    if (record.productionId !== productionId || seen.has(requestId) ||
      record.previousId !== (prior?.requestId ?? null) ||
      (decision.kind === "flag" && (prior || finding !== "change")) ||
      (decision.kind === "reopen") !== (prior?.decision.kind === "allow")) {
      throw new Error("Invalid return review history.");
    }
    if (decision.kind !== "reopen") {
      // Only the source can confirm a clipped end. Check the outer bounds here.
      const bounds = findingWindow(at, Infinity);
      if (decision.startSec !== bounds.startSec || decision.endSec <= at || decision.endSec > bounds.endSec) {
        throw new Error("Invalid return review interval.");
      }
    }
    seen.add(requestId);
    latest.set(key, record);
    return record;
  });
}

const count = z.number().int().nonnegative().max(512);
export const ReturnPictureSchema = z.object({
  format: z.literal(1),
  sourceHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  durationSec: z.number().positive().max(60),
  width: z.number().int().positive().max(128),
  height: z.number().int().positive().max(128),
  people: z.object({
    method: z.literal("opencv-hog-haar-v1"),
    counts: z.array(z.object({ faces: count, bodies: count }).strict()).min(2).max(512),
  }).strict().optional(),
  samples: z.array(z.object({
    at: z.number().finite().nonnegative(), finding: finding.optional(),
    // First native frame after the change. Earlier strips retained only the onset.
    endSec: z.number().finite().positive().optional(),
  }).strict()).min(2).max(512),
}).strict().refine(({ durationSec, samples, people }) =>
  (!people || people.counts.length === samples.length) &&
  samples.length >= 2 && samples[0]!.at <= .05 && durationSec - samples.at(-1)!.at <= .125 &&
  samples.every(({ at, endSec, finding }, i) => at < durationSec &&
    (endSec === undefined || (endSec > at && endSec <= durationSec &&
      (endSec <= (samples[i + 1]?.at ?? durationSec) || (finding && endSec - at <= .200001)))) && (!i ||
    (at > samples[i - 1]!.at && at - samples[i - 1]!.at <= .375))));
export type ReturnPicture = z.infer<typeof ReturnPictureSchema>;

/** Selection and delivery must consult the same file, measurement and exception history. */
export function measuredReturnPicture(production: ProductionBundle, source: Take, request: TakeRequest) {
  const measurement = production.takeMediaInfo[source.id];
  return measurement?.sourceHash === source.mediaHash && measurement?.mediaInfo.hasVideo
    ? returnPicture(source, production.meta.id, request.frameRate, measurement.mediaInfo.durationSec, production.findingReviews, request)
    : null;
}

/** SPEC-069 R-68. The strip belongs to the measured source, never a segment
 * or a newer attempt. Keep picture changes separate from person identification. */
export function returnPicture(source: Pick<Take, "id" | "mediaHash" | "params">, productionId: string, fps: number, durationSec: number,
  reviews: readonly FindingReview[] = [], approval?: Pick<TakeRequest, "approvalId" | "approvalDigest"> & Partial<Pick<TakeRequest, "pieces">>) {
  const parsed = ReturnPictureSchema.safeParse(source.params.topviewPicture);
  if (!parsed.success || source.mediaHash !== parsed.data.sourceHash ||
    Math.abs(durationSec - parsed.data.durationSec) > .025) return null;
  const { samples, width, height, people } = parsed.data;
  // A new camera angle can show different people. Restart the comparison
  // only when the original file confirms the ordered cuts at the sent frames.
  const scan = people && topviewCutScan(source);
  const pieces = approval?.pieces;
  const cuts = scan && pieces && Math.abs(scan.durationSec - durationSec) <= .025 &&
    scan.cuts.length === pieces.length - 1 && scan.cuts.every((at, i) => Math.round(at * fps) === pieces[i + 1]!.takeStart)
    ? scan.cuts : [];
  const history = reviews.filter(item => item.productionId === productionId && item.sourceId === source.id &&
    item.sourceHash === source.mediaHash && item.approvalId === approval?.approvalId && item.approvalDigest === approval.approvalDigest);
  return { width, height, sourceHash: parsed.data.sourceHash, durationSec,
    path: `productions/${productionId}/takes/${source.id}/${RETURN_STRIP_FILE}`,
    samples: samples.map(({ at, finding: native, endSec }, index) => {
      const counts = people?.counts[index], prior = people?.counts[index - 1];
      const peopleChanged = !!(counts && prior && (counts.faces !== prior.faces || counts.bodies !== prior.bodies) &&
        !cuts.some(cut => cut > samples[index - 1]!.at && cut <= at));
      const measured = native ?? (peopleChanged ? "change" : undefined);
      // A reviewer can name the fault behind a local change or flag a
      // quiet sample. The scan still owns the exact affected interval.
      const rows = history.filter(item => item.at === at && item.finding === (measured ?? "change"));
      const first = rows[0]?.decision;
      const reported = first?.kind === "flag" ? first.issue : undefined;
      const finding = measured ?? (reported && "change");
      const records = finding ? rows : [];
      const last = records.at(-1)?.decision;
      const window = findingWindow(at, durationSec);
      const excepted = last?.kind === "allow" && last.startSec === window.startSec && last.endSec === window.endSec;
      const canFlag = (!finding || finding === "change") && !records.length;
      return { at, endSec, index, frame: Math.floor(at * fps + 1e-6), counts, peopleChanged, finding, reported, records, excepted, canFlag };
    }) };
}
