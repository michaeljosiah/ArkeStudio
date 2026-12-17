import { z } from "zod";
import { ProposalIdSchema, UlidSchema } from "./ids.js";
import { ReviewTellsSchema, TellKindSchema, TellStretchSchema, TELL_ANSWER_MAX } from "./chapter-tells.js";

const RunReceipt = z.object({ model: z.string().optional(), sessionId: z.string().optional(), provider: z.string().optional() }).strict();
/** The proposal owns the revision's prose. Its review holds only the evidence and attribution. */
export const TellRewriteAttemptSchema = z.object({
  requestId: UlidSchema, baseHash: z.string(), start: z.number().int().nonnegative(), end: z.number().int().positive(),
  state: z.enum(["rewriting", "checking", "staging", "staged", "failed", "cancelled"]),
  before: TellStretchSchema, beforeIncludesDialogue: z.literal(true).optional(), tellKind: TellKindSchema.optional(),
  writer: RunReceipt.optional(), reader: RunReceipt.optional(),
  after: TellStretchSchema.optional(), stillCrowded: z.boolean().optional(),
  crowdedReading: ReviewTellsSchema.optional(),
  newTells: z.array(z.object({ kind: TellKindSchema, start: z.number().int().nonnegative(), end: z.number().int().positive() }).strict()).max(TELL_ANSWER_MAX).optional(),
  checkError: z.string().max(1000).optional(), detail: z.string().max(1000).optional(),
  proposalId: ProposalIdSchema.optional(), proposedBodyHash: z.string().optional(), proposedStretchHash: z.string().optional(),
  // Verified against the actual acceptance commit for this proposal, including partial keeps.
  kept: z.object({ version: z.number().int().positive(), all: z.boolean() }).strict().optional(),
}).strict();
export type TellRewriteAttempt = z.infer<typeof TellRewriteAttemptSchema>;
