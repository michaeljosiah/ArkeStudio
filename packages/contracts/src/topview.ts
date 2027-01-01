import { z } from "zod";
import { SlugSchema, UlidSchema } from "./ids.js";
import { happyWanPublishedMicros, InspectTakeSchema, TakeRequestSchema, takeRequestMaterial, type TakeRequest } from "./take-request.js";
import { sha256Hex } from "./sha256.js";

const amount = z.number().int().nonnegative().safe();
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const base = { requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema };
const rights = {
  reviewedRightsAndLikenesses: z.literal(true),
  allowCastAsComposition: z.literal(true).optional(),
  // Local review only, in the same order as the request's deduplicated images.
  compositionLikenesses: z.array(hash).min(1).max(50).optional(),
  acceptsGuideSilence: z.literal(true).optional(),
  guideBasis: z.enum(["self", "authorized", "licensed"]).optional(),
};
export const TopviewCheckSchema = InspectTakeSchema.extend({
  kind: z.literal("quote-topview"), digest: hash, ...rights,
}).strict();
export const TopviewApprovalSchema = z.object({ ...base, kind: z.literal("approve-topview-take"),
  quoteId: UlidSchema, digest: hash, payableMicros: amount, budgetMicros: amount,
  microUsdPerCredit: z.number().int().positive().max(1_000_000_000),
  ...rights, allowUploadAndSpend: z.literal(true),
  acceptsUnreservedPrice: z.literal(true),
  // Local edit choice for this order only. Never part of the provider payload.
  useCheckedReturn: z.literal(true).optional(),
}).strict();

export const TopviewQuoteSchema = z.object({
  id: UlidSchema, digest: hash, payableMicros: amount, listMicros: amount,
  balanceMicros: amount.nullable(), expiresAt: z.string().datetime(), account: hash,
}).strict();
export type TopviewQuote = z.infer<typeof TopviewQuoteSchema>;
export const TopviewDecisionSchema = z.object({
  quote: TopviewQuoteSchema, request: TakeRequestSchema, approvedAt: z.string().datetime(),
  // Historical jobs can still settle. A new approval must name the reviewed budget.
  approval: TopviewApprovalSchema.partial({ budgetMicros: true }),
}).strict();
export type TopviewDecision = z.infer<typeof TopviewDecisionSchema>;

/** Historical comparison only. A matching record grants no new permission. */
export function matchesSentTake({ request, quote, approval }: TopviewDecision) {
  return quote.id === approval.quoteId && quote.digest === approval.digest &&
    request.productionId === approval.productionId && quote.payableMicros === approval.payableMicros &&
    quote.digest === "sha256:" + sha256Hex(takeRequestMaterial(request));
}

export const TopviewResultSchema = z.object({ ...base, type: z.literal("topview.result"), at: z.string(),
  result: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("quote"), quote: TopviewQuoteSchema }).strict(),
    z.object({ kind: z.literal("queued"), jobId: z.string() }).strict(),
    z.object({ kind: z.literal("refused"), reason: z.string() }).strict(),
  ]),
}).strict();

export type TopviewTerms = Pick<TopviewQuote, "account" | "payableMicros" | "listMicros" | "balanceMicros">;
export type TopviewPricing = (key: string, request: TakeRequest, signal?: AbortSignal) => Promise<TopviewTerms>;
/** Host-only one-shot capability. Neither a serialized job nor a renderer can supply it. */
export interface TopviewSubmission {
  decision: TopviewDecision;
  bytes: ReadonlyMap<string, Uint8Array>;
  revalidate: () => Promise<void>;
}

export function creditText(micros: number): string {
  return (micros / 1_000_000).toFixed(6).replace(/0{1,4}$/, "");
}

// Topview's JSON code is separate from its HTTP status. A provider message
// can echo private prompts, credentials or signed URLs. Only show local text.
// https://docs.topview.ai/reference/error-response
const topviewProblems = new Map<string, string>([
  ["4000", "Check the task parameters."], ["4001", "Check the request format."],
  ["4002", "The request signature was refused."], ["4003", "A required parameter is missing."],
  ["4004", "A requested resource was not found."], ["4005", "A name was used twice."],
  ["4006", "The request was refused."], ["4007", "A previous task is unfinished."],
  ["4100", "Insufficient Topview credit. Review the balance."],
  ["5000", "Internal provider error."], ["5001", "An upstream call failed."],
  ["5003", "The service is busy."], ["5004", "Provider I/O error."],
  ["5005", "Unknown provider error."], ["6001", "Topview reported a security problem."],
]);

export function topviewProblem(code: unknown) {
  if ((typeof code !== "string" && typeof code !== "number") || !/^\d{3,4}$/.test(String(code))) return undefined;
  return `Topview code ${code}. ${topviewProblems.get(String(code)) ?? "Unexpected response."}`;
}

/** API credits are not a constant USD value. Apply the person's own plan rate only for the ledger. */
export function topviewLedgerCost(micros: number, microUsdPerCredit: number): number {
  const result = Number((BigInt(micros) * BigInt(microUsdPerCredit) + 999999n) / 1000000n);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error("Check the Topview ledger rate.");
  return result;
}

// 720p returned 0.40 credits/s even immediately before billing 0.50. Keep
// the raw estimate for change detection even when the published rate is higher.
export function topviewBudget(request: Pick<TakeRequest, "resolution" | "duration" | "inputVideos">, terms: Pick<TopviewTerms, "payableMicros">) {
  return Math.max(happyWanPublishedMicros(request), terms.payableMicros);
}

/** Compare at receipt, including changes below the published rate. Never expose the account fingerprint. */
export function topviewQuoteChanges(before: TopviewQuote, after: TopviewQuote, now: number): string[] {
  const changes: string[] = [];
  if (Date.parse(before.expiresAt) <= now) changes.push("Previous quote expired");
  if (before.account !== after.account) changes.push("Topview account changed");
  const credits = (value: number | null) => value === null ? "unavailable" : creditText(value) + " credits";
  const compare = (label: string, a: number | null, b: number | null) => {
    if (a !== b) changes.push(`${label} · ${credits(a)} → ${credits(b)}`);
  };
  compare("Topview estimate", before.payableMicros, after.payableMicros);
  if (before.payableMicros !== before.listMicros || after.payableMicros !== after.listMicros) {
    compare("List price", before.listMicros, after.listMicros);
  }
  compare("API balance", before.balanceMicros, after.balanceMicros);
  return changes;
}

export function topviewRefusal(request: TakeRequest, terms: TopviewTerms, quote: TopviewQuote, now = Date.now()): string | null {
  if (quote && (quote.account !== terms.account || quote.payableMicros !== terms.payableMicros || quote.listMicros !== terms.listMicros)) {
    return "The Topview account or price changed. Review a new quote.";
  }
  if (quote && Date.parse(quote.expiresAt) <= now) return "The Arke quote expired. Refresh it before approval.";
  if (terms.listMicros !== terms.payableMicros) return "Topview applied a benefit. Arke cannot confirm that discounted price for this route.";
  if (terms.balanceMicros === null) return "Topview balance unavailable. Check the connection before generating.";
  const budget = topviewBudget(request, terms);
  if (terms.balanceMicros <= budget) {
    const gap = budget - terms.balanceMicros;
    return gap ? `Short by ${creditText(gap)} credits. A positive balance must remain.` : "This would use the full balance. A positive balance must remain.";
  }
  return null;
}
