import { z } from "zod";
import { SlugSchema, UlidSchema } from "./ids.js";
import { InspectTakeSchema, TakeRequestSchema, type TakeRequest } from "./take-request.js";

const amount = z.number().int().nonnegative().safe();
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const base = { requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema };
export const TopviewCheckSchema = InspectTakeSchema.extend({
  kind: z.literal("quote-topview"), digest: hash,
}).strict();
export const TopviewApprovalSchema = z.object({ ...base, kind: z.literal("approve-topview-take"),
  quoteId: UlidSchema, digest: hash, payableMicros: amount,
  microUsdPerCredit: z.number().int().positive().max(1_000_000_000),
  guideBasis: z.enum(["self", "authorized", "licensed"]).optional(),
  allowUploadAndSpend: z.literal(true), reviewedRightsAndLikenesses: z.literal(true),
  acceptsUnreservedPrice: z.literal(true),
}).strict();

export const TopviewQuoteSchema = z.object({
  id: UlidSchema, digest: hash, payableMicros: amount, listMicros: amount,
  balanceMicros: amount.nullable(), expiresAt: z.string().datetime(), account: hash,
}).strict();
export type TopviewQuote = z.infer<typeof TopviewQuoteSchema>;
export const TopviewDecisionSchema = z.object({
  quote: TopviewQuoteSchema, request: TakeRequestSchema, approval: TopviewApprovalSchema, approvedAt: z.string().datetime(),
}).strict();
export type TopviewDecision = z.infer<typeof TopviewDecisionSchema>;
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

export function topviewRefusal(terms: TopviewTerms, quote?: TopviewQuote, now = Date.now()): string | null {
  if (quote && (quote.account !== terms.account || quote.payableMicros !== terms.payableMicros || quote.listMicros !== terms.listMicros)) {
    return "The Topview account or price changed. Review a new quote.";
  }
  if (quote && Date.parse(quote.expiresAt) <= now) return "The Arke quote expired. Refresh it before approval.";
  if (terms.listMicros !== terms.payableMicros) return "Topview applied a benefit. Arke cannot confirm that discounted price for this route.";
  if (terms.balanceMicros === null) return "Topview balance unavailable. Check the connection before generating.";
  if (terms.balanceMicros <= terms.payableMicros) {
    const gap = terms.payableMicros - terms.balanceMicros;
    return gap ? `Short by ${creditText(gap)} credits. A positive balance must remain.` : "This would use the full balance. A positive balance must remain.";
  }
  return null;
}
