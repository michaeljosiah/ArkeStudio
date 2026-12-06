import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import {
  newId,
  TURN_RESULT_BOUNDS,
  ModelWorldChatActionSchema,
  WorldChatEntityRefSchema,
  type BibleEdit,
  type ModelEditorRequest,
  type ModelSceneEdit,
  type ModelWorldChatAction,
  type ProductionSetupUpdate,
  type CandidateChecks,
  type CandidateEvidence,
  type CandidateGroup,
  type CandidateGroupId,
  type CandidateId,
  type CandidateTombstone,
  type ConversationId,
  type MessageId,
  type ModelCandidateDraft,
  type ModelCandidateRef,
  type WorldChangeCandidate,
  type WorldChatCheckReceipt,
  type WorldChatTurnResult,
  type ProductionPlanRequest,
} from "@arke-studio/contracts";
import {
  normaliseEvidence,
  safeEvidenceMessage,
  verifyEvidence,
  type EvidenceSources,
} from "./evidence.js";
import { findByStructure, payloadDigest, structuralKey, suppressedByTombstone } from "./identity.js";
import { WorldChatModelTurnResultSchema, ProductionChatModelTurnResultSchema, modelActionInputRefusal } from "./model-action-input.js";
import { conversationCandidateFence } from "./target-reads.js";
import { JOIN_LOOK_PROBLEM, TAKE_LOOK_PROBLEM } from "./cut-look.js";

/**
 * Turning one model message into propositions, or into nothing at all (#70 §8.3, §8.4).
 *
 * The rule that shapes everything here is all-or-nothing. A turn either lands complete — reply
 * and every proposition it describes — or it does not land. There is no partial application.
 *
 * That is not tidiness. The reply is prose that refers to the propositions beside it: "I've noted
 * her aunt, and flagged the thing about the bells". If the reply persisted and two of the three
 * propositions did not, the conversation would contain a confident account of work that does not
 * exist, and the user would have no way to tell. They would find out at wrap-up, when the thing
 * they were told had been noted was not there.
 *
 * So validation runs in full, and any failure rejects the whole result.
 */

export interface TurnProblem {
  code: string;
  /** Safe to send to the model in the one corrective turn. Never carries world content. */
  safeMessage: string;
  /** Coordinator-built location, shown only in the correction, never in the person's reply. */
  path?: string;
}

export interface ValidateInput {
  productionThread?: boolean;
  draftOnly?: boolean;
  /** The ask was for a reply only (turn 128): nothing structured may come back with it. */
  replyOnly?: boolean;
  /**
   * The ask was the page's rewrite of a passage (SPEC-056 R-24, issue 1827). `required` on its
   * first answer: one without a passage revision spends the corrective turn on asking for it.
   * `only` on the corrective answer, which may stage nothing and say why the passage cannot be
   * revised as asked. Either way nothing but the revision is staged: an unrelated action would
   * leave the page waiting for a revision that is not coming (codex on PR 1830).
   */
  revise?: "required" | "only";
  /** The assistant's entire completed message. */
  raw: string;
  conversationId: ConversationId;
  /** The user message this turn is answering — evidence of intent must cite something real. */
  messages: readonly import("@arke-studio/contracts").WorldChatMessage[];
  existing: readonly WorldChangeCandidate[];
  groups: readonly CandidateGroup[];
  tombstones: readonly CandidateTombstone[];
  /** Only receipts this run produced may be cited (§8.4 step 6). */
  receiptsThisRun: readonly WorldChatCheckReceipt[];
  evidenceSources: EvidenceSources;
  /** The coordinator's own checks for a draft, from the check plan it ran (§8.3.1). */
  checksFor: (draft: ModelCandidateDraft) => CandidateChecks;
  now: () => string;
}

export interface AcceptedTurn {
  reply: string;
  /** Full new snapshots for every proposition this turn created or changed. */
  candidates: WorldChangeCandidate[];
  groups: CandidateGroup[];
  tombstones: CandidateTombstone[];
  /**
   * Bible edits this turn described, still unapplied (master §4.5).
   *
   * Validation stops at the shape. Whether a heading resolves is a fact about the file, and this
   * module deliberately touches no world state — the runner applies them, and a failure there
   * rejects the turn exactly as a failure here would.
   */
  bibleEdits: readonly BibleEdit[];
  /** Editor requests this turn described, still unstaged (SPEC-039 R-27); the runner validates them against the base. */
  editorRequests: readonly ModelEditorRequest[];
  /** Scene edits this turn described, still unapplied (SPEC-036 R-38); the runner lands them against the version it showed. */
  sceneEdits: readonly ModelSceneEdit[];
  /** Exact authored operations this turn described, still unprepared. */
  actions: readonly ModelWorldChatAction[];
  productionPlan?: ProductionPlanRequest;
  setupUpdate?: ProductionSetupUpdate;
}

export type ValidationOutcome =
  | { ok: true; turn: AcceptedTurn }
  | { ok: false; problems: TurnProblem[] };

/**
 * What a refused answer tells the person, where the corrective message tells the model.
 *
 * The two used to be the same string, so a failed turn showed the author the instruction meant for
 * the model — "Return the complete result again as one JSON object — no prose around it, no
 * markdown fences." — or a validator path such as `candidateOperations.1.candidate.target is
 * required` (issues 1384, 1403). The log keeps every word of those; the screen says what went
 * wrong in terms the person can act on.
 *
 * Two families still reached the screen in the model's words (issue 3112): its own bookkeeping —
 * "Read the proposition with get_candidate at its current registry revision through complete=true
 * before replacing it" — and its citations — "A quotation was not found in the entity it cites".
 * Both are instructions the model acts on and a person cannot, and a retry with the same words got
 * past both. They are said once each, in plain words; the corrective message keeps the detail.
 */
const BOOKKEEPING = new Set([
  "candidate-read-required", "candidate-read", "duplicate-temporary-id", "unknown-candidate", "stale-revision",
  "immutable-candidate", "unknown-temporary-reference", "no-evidence", "foreign-receipt", "unknown-group-member",
  "unknown-group", "stale-group-revision", "production-plan-read", "production-plan", "setup-authority",
  "setup-context", "revise", "revise-only", "reply-only",
]);
const CITATION = new Set([
  "message-missing", "message-not-the-users", "message-span-mismatch", "message-span-out-of-range",
  "world-entity-missing", "world-version-moved", "world-content-changed", "world-quote-not-found",
  "attachment-missing", "attachment-content-changed", "attachment-quote-not-found",
]);

export function personLine(problems: readonly TurnProblem[]): string {
  const lines = problems.map((p) =>
    BOOKKEEPING.has(p.code)
      ? "it did not line up with the conversation as it stands"
      : CITATION.has(p.code)
        ? "it cited something it could not point to"
      : p.code === "not-json"
      ? "the reply came back in a form the studio could not read"
      : p.code === "reply-too-long"
        ? "the answer ran longer than one reply can be. Ask for it shorter, or a part at a time"
      : p.code === "action-preparation"
        // The reason is the person's too; the instruction after it is the model's.
        ? p.safeMessage.replace(/\. If a read is missing[\s\S]*$/, "")
      : p.code === "schema"
        ? "the reply was not in the shape the studio needs"
      : p.code === "cut-look"
        // The instruction (which tool, which take) is the model's; the person gets what happened.
        ? p.safeMessage === JOIN_LOOK_PROBLEM ? "it judged a join of the cut without first looking at it"
          : p.safeMessage === TAKE_LOOK_PROBLEM ? "it judged a take's acting without first looking at it" : "it changed a shot without first looking at the takes beside it"
        : p.safeMessage.replace(/[.!?\s]+$/, "") || p.code,
  );
  return [...new Set(lines)].join(" · ");
}

function problem(code: string, safeMessage: string, path?: string): TurnProblem {
  return { code, safeMessage, ...(path ? { path } : {}) };
}

const NO_EVIDENCE: readonly CandidateEvidence[] = [];

/**
 * What a corrective turn may cost (§8.4).
 *
 * The turn budget is the reason for each of these. A correction is meant to be smaller than the
 * thing it corrects; one that grows with the size of a malformed answer would let a bad result
 * spend the retry's context on its own faults, which is the failure the bounds exist to prevent.
 */
const MAX_KEYS_NAMED = 8;
const MAX_PROBLEMS = 8;
const MAX_PROBLEM_CHARS = 300;
// Preparation names several missing reads at once; cutting it at 300 hid the next prerequisite.
const MAX_PREPARATION_CHARS = 1_200;
const MAX_CORRECTIVE_CHARS = 4_000;

/** Whether these reasons include the one that cannot be substituted (§8.4, and wrap-up's gate). */
function hasIntentEvidence(evidence: readonly CandidateEvidence[]): boolean {
  return evidence.some((e) => e.kind === "message" && e.purpose === "intent");
}

/** The verified intent a revision inherits from the proposition it revises. */
function intentEvidenceOf(existing: WorldChangeCandidate | undefined): readonly CandidateEvidence[] {
  if (!existing) return NO_EVIDENCE;
  return existing.evidence.filter((e) => e.kind === "message" && e.purpose === "intent");
}

/**
 * One schema issue as a line the model can act on.
 *
 * The rule this follows: expected values are the schema's own and safe to state; received values
 * are the model's and are not, because what it sent may carry world content. So a wrong field is
 * named by its path and what belongs there — never by echoing what arrived. The exceptions are
 * type names ("string", "undefined"), which describe shape rather than content, and messages
 * zod carries for `invalid_string` and `custom` issues, which are authored in the schema itself.
 *
 * This replaced a bare list of failing paths, which was watched failing live: told to "check
 * candidateOperations.0.candidate.draft.type", the model guessed a value, and the guess was
 * wrong too. A path without what belongs at it spends the one corrective turn on a coin toss.
 */
function schemaIssueLine(issue: z.ZodIssue): string {
  const path = issue.path.join(".") || "(root)";
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      // For an enum field zod's `expected` is the joined options, so a missing `type` reads
      // "required: expected 'rule' | 'lore' | …" — the answer travels with the complaint.
      return issue.received === "undefined"
        ? `${path} is required: expected ${issue.expected}`
        : `${path} must be ${issue.expected}, not ${issue.received}`;
    case z.ZodIssueCode.invalid_literal:
      return `${path} must be exactly ${JSON.stringify(issue.expected)}`;
    case z.ZodIssueCode.unrecognized_keys: {
      // Zod puts every unknown key in one issue, so an object with a thousand of them would
      // otherwise become a corrective prompt the size of the answer it is rejecting — spending
      // the one retry's context on a list nobody needs to read past the first few of.
      const shown = issue.keys.slice(0, MAX_KEYS_NAMED).map((k) => k.slice(0, 60));
      const rest = issue.keys.length - shown.length;
      return `${path} has unknown field${issue.keys.length === 1 ? "" : "s"}: ${shown.join(", ")}${
        rest > 0 ? `, and ${rest} more` : ""
      }`;
    }
    case z.ZodIssueCode.invalid_union_discriminator:
    case z.ZodIssueCode.invalid_enum_value:
      return `${path} must be one of ${issue.options.map((o) => JSON.stringify(o)).join(" | ")}`;
    case z.ZodIssueCode.invalid_union:
      if (/^candidateOperations\.\d+\.(?:candidate|replacements\.\d+)\.draft\.links\.\d+$/.test(path)) {
        return `${path} must be a typed link: {kind:"sheet",sheetId}, {kind:"canon",entryId}, or {kind:"pending-entity",ref:{temporaryId}} for a create in this result. Copy existing ids from current reads; do not use a string, title or URL.`;
      }
      // A shot's position (issue 3084): told only that nothing matched, Arke tried {"kind":"end"}
      // and then {"index":1}, and the turn failed with three shots unplaced.
      if (/^actions\.\d+\.(?:command|commands\.\d+)\.(?:at|to)$/.test(path)) {
        return `${path} must be {"atStart":true}, {"after":shotId} or {"before":shotId}, where shotId may be "ref:<name>" for a shot an earlier action inserts. There is no end or index: a shot goes last after the scene's last shot.`;
      }
      return `${path} matches none of the allowed shapes for that field`;
    case z.ZodIssueCode.too_small: {
      const unit = issue.type === "string" ? " characters" : issue.type === "array" ? " items" : "";
      if (unit && (issue.minimum === 1 || issue.minimum === 1n)) return `${path} must not be empty`;
      return `${path} needs at least ${issue.minimum}${unit}`;
    }
    case z.ZodIssueCode.too_big: {
      const unit = issue.type === "string" ? " characters" : issue.type === "array" ? " items" : "";
      return `${path} allows at most ${issue.maximum}${unit}`;
    }
    case z.ZodIssueCode.invalid_string:
    case z.ZodIssueCode.custom:
      return `${path}: ${issue.message}`;
    default:
      return `${path} does not match the required shape`;
  }
}

/**
 * Why a turn's changes could not be prepared, as a problem the one corrective turn can act on.
 *
 * Every refusal from preparation was one sentence — "could not be prepared safely. Answer without
 * it." — and that sentence failed live on 2026-10-07: a 17,600-character chapter draft was refused,
 * the model was told to drop it, the author got a reply saying no draft could be made, and the
 * reason was recorded nowhere. The reasons preparation throws are the coordinator's own sentences
 * ("requires a complete current story read", "is no longer current") and a model can act on them:
 * read again and return the change. A schema refusal is worded the way the turn's own are, by
 * path and expectation, never by echoing a value.
 */
export function preparationProblem(error: unknown): TurnProblem {
  const reason = error instanceof z.ZodError
    ? [...new Set(error.issues.slice(0, 3).map(schemaIssueLine))].join("; ")
    : error instanceof Error ? error.message : "";
  const why = reason.trim() === "" ? "" : `: ${truncate(reason.trim().replace(/[.\s]+$/, ""), MAX_PREPARATION_CHARS)}`;
  return problem(
    "action-preparation",
    // "Say so" (issue 1888): told only to answer without it, the corrective reply described the
    // draft it had meant to make, beside a page that still had no script.
    `${REFUSED_CHANGE}${why}. If a read is missing or no longer current, read it again and return the complete result with the change; otherwise answer without it, and say plainly that nothing was written.`,
  );
}

const REFUSED_CHANGE = "The requested change could not be prepared";

/**
 * Why a turn's change was refused, read back from its corrective run's detail: the first sentence
 * of the reason `preparationProblem` gave, or undefined when the retry was for something else.
 */
export function refusedChangeReason(detail: string | undefined): string | undefined {
  const at = detail?.indexOf(REFUSED_CHANGE) ?? -1;
  if (!detail || at < 0) return undefined;
  const rest = detail.slice(at + REFUSED_CHANGE.length);
  const reason = rest.startsWith(": ") ? rest.slice(2).split(/\. (?:If a read|Cite only)/)[0]!.replace(/[.\s]+$/, "") : "";
  return reason === "" ? "the change was refused." : `${reason}.`;
}

/**
 * The one JSON object in a model's message, or undefined when there is none.
 *
 * Local models wrap the object they were told to return bare: in a ```json fence, or after a line
 * such as "Here is the result:" (issue 1403). The strict parse refused all of those as "not
 * valid JSON", and on the Local harness that was most answers — so World Chat failed turn after
 * turn with the corrective turn failing the same way. The object is taken whole and then held to
 * the schema exactly as before; only the wrapping around it is forgiven. A message with no object
 * in it is still not a result: prose that claims to have done something is exactly what the
 * contract exists to refuse.
 */
export function turnResultJson(raw: string): unknown {
  return locateTurnResultJson(raw)?.json;
}

/**
 * The object `turnResultJson` reads, and the prose the model wrote around it.
 *
 * The prose is kept for one use only: a reply the object left empty (issue 3082). Asked to
 * storyboard a scene, a model wrote the whole plan and a question for the author as paragraphs,
 * then a fenced object whose `reply` was "", and the person saw an empty bubble, the question
 * lost, beside four notes they had not been told about. The fence markers are not the model's
 * words, so they are left out of it.
 */
function locateTurnResultJson(raw: string): { json: unknown; prose: string } | undefined {
  const text = raw.replace(/^\uFEFF/, "").trim();
  try { return { json: JSON.parse(text), prose: "" }; } catch { /* look for the object inside it */ }
  const fenced = /^```[a-zA-Z]*[ \t]*\r?\n([\s\S]*?)\r?\n?```\s*$/.exec(text);
  if (fenced) {
    try { return { json: JSON.parse(fenced[1]!), prose: "" }; } catch { /* fall through to the object scan */ }
  }
  const start = text.indexOf("{");
  if (start < 0) return undefined;
  // The object's own extent, found by balancing braces outside strings, so a brace in the prose
  // after it — or inside one of its string values — cannot cut it short or run it on.
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      let found: unknown;
      try { found = JSON.parse(text.slice(start, i + 1)); } catch { return undefined; }
      // One object or none. Two — an example in the prose, then the answer — would leave the
      // parser choosing which one the model meant, and the first is not reliably the answer.
      if (turnResultJson(text.slice(i + 1)) !== undefined) return undefined;
      const before = text.slice(0, start).trimEnd().replace(/```[a-zA-Z]*$/, "").trim();
      const after = text.slice(i + 1).trimStart().replace(/^```/, "").trim();
      return { json: found, prose: [before, after].filter((part) => part !== "").join("\n\n") };
    }
  }
  return undefined;
}

/**
 * Where a reply stopped being JSON (issue 3223): the parser's own words and the text just before
 * the place. Told only "not valid JSON", a model sent back the same 7,355 characters twice, one
 * bracket wrong in the last line each time, and the turn failed; the place lets it mend that one.
 */
function jsonBreak(raw: string): string {
  const text = raw.replace(/^﻿/, "").trim();
  const start = text.indexOf("{");
  if (start < 0) return " It held no JSON object.";
  try {
    JSON.parse(text.slice(start));
    return "";
  } catch (error) {
    const said = (error instanceof Error ? error.message : "").replace(/\s*\(line \d+ column \d+\)$/, "");
    const at = /\s*in JSON at position (\d+)/.exec(said);
    if (!at) return said ? ` The parser said: ${said.slice(0, 160)}.` : "";
    // The parser counts from the object it was given; the model counts from its whole message.
    const position = start + Number(at[1]);
    return ` It broke at character ${position} of ${text.length} (${said.replace(at[0], "").slice(0, 120)}), just after: …${text.slice(Math.max(start, position - 80), position)}`;
  }
}

/**
 * A reply over the bound, said in terms a model can actually aim at.
 *
 * The bound alone ("reply allows at most 8000 characters") was the corrective line, and it failed
 * live on 2026-10-07: asked for notes on a 26-chapter outline, the model wrote past it, was told
 * the bound, and wrote past it again — two minutes of a considered answer thrown away twice. A
 * model cannot count characters; it can aim at a word count, and it can see how far over it was.
 * The length is the reply's own size, never its content, so it is safe to send back.
 */
function replyTooLongProblem(json: unknown): TurnProblem {
  const reply = json !== null && typeof json === "object" ? (json as Record<string, unknown>)["reply"] : undefined;
  const length = typeof reply === "string" ? reply.length : undefined;
  // Six characters a word is English prose with its spaces; aim at three quarters of the bound so
  // a model that undershoots its own estimate by a little still lands inside it.
  const words = Math.floor((TURN_RESULT_BOUNDS.reply * 0.75) / 6 / 50) * 50;
  return problem(
    "reply-too-long",
    `reply allows at most ${TURN_RESULT_BOUNDS.reply} characters${length ? `; this one was ${length}` : ""}. Write it again in under ${words} words: keep every point, cut restatement and examples, and offer the rest for the next turn.`,
  );
}

function misplacedActionLine(issue: z.ZodIssue, json: unknown): string | null {
  if (issue.code !== z.ZodIssueCode.invalid_union_discriminator || issue.path[0] !== "candidateOperations" || issue.path.at(-1) !== "classification") return null;
  let value: unknown = json;
  for (const key of issue.path) {
    if (value === null || typeof value !== "object") return null;
    value = (value as Record<string, unknown>)[key];
  }
  // Only schema-owned vocabulary is reflected; unknown provider values keep the ordinary error.
  const kind = ModelWorldChatActionSchema.options.find(option => option.shape.kind.value === value)?.shape.kind.value;
  return kind && !modelActionInputRefusal({ kind }) ? `${kind} is an action kind, never a candidate classification. Put it in actions with kind, using describe_action for its fields and required reads. Keep the requested change when correcting the complete result; do not substitute advice.` : null;
}

/**
 * Parse the model's message as the strict turn-result schema.
 *
 * Separate from the rest so a malformed message fails before anything else is attempted — there
 * is nothing useful to say about the evidence in a result that is not a result.
 */
export function parseTurnResult(raw: string, productionThread = false, allowActionRecovery = true): { ok: true; value: WorldChatTurnResult } | { ok: false; problems: TurnProblem[] } {
  const located = locateTurnResultJson(raw);
  const json = located?.json;
  if (located === undefined) {
    return {
      ok: false,
      problems: [
        problem(
          "not-json",
          `The reply was not valid JSON.${jsonBreak(raw)} Return the complete result again as one JSON object — no prose around it, no markdown fences — with every { and [ closed exactly once.`,
        ),
      ],
    };
  }
  const parsed = (productionThread ? ProductionChatModelTurnResultSchema : WorldChatModelTurnResultSchema).safeParse(json);
  if (!parsed.success) {
    /**
     * Bounded where the issues are collected, not where they are printed.
     *
     * Zod reports every element of an invalid array separately, so a long one produces a problem
     * per entry. Only the first few are ever shown, but the whole list used to be built, mapped
     * and joined on the way to a 500-character run detail — work proportional to how wrong the
     * answer was, at the moment there is least time to spare.
     */
    const lines = new Set<string>();
    let replyTooLong: TurnProblem | undefined;
    for (const issue of parsed.error.issues) {
      if (issue.code === z.ZodIssueCode.too_big && issue.path.length === 1 && issue.path[0] === "reply") {
        replyTooLong = replyTooLongProblem(json);
        continue;
      }
      lines.add(truncate((allowActionRecovery ? misplacedActionLine(issue, json) : null) ?? schemaIssueLine(issue), MAX_PROBLEM_CHARS));
      if (lines.size >= MAX_PROBLEMS) break;
    }
    return { ok: false, problems: [...(replyTooLong ? [replyTooLong] : []), ...[...lines].map((line) => problem("schema", line))] };
  }
  // The object stays the result, held to the schema as it arrived; only an empty reply takes the
  // words written around it (issue 3082). It is swapped in after the schema has passed, and cut
  // at the bound rather than measured against it, so prose the object never claimed cannot turn
  // a result that validated into a refusal.
  if (parsed.data.reply.trim() === "" && located.prose !== "") {
    return { ok: true, value: { ...parsed.data, reply: truncate(located.prose, TURN_RESULT_BOUNDS.reply) } };
  }
  return { ok: true, value: parsed.data };
}

/**
 * The full §8.4 validation order, then the snapshots it produces.
 *
 * Problems accumulate rather than short-circuiting, because the model gets exactly one corrective
 * turn — naming one fault at a time would spend it on the first of several.
 */
export function validateTurnResult(input: ValidateInput): ValidationOutcome {
  // Before the shape, for a reply-only ask (issue 1295): a question answered with an invented
  // action used to fail on the action's shape, and the one corrective turn listed those faults —
  // so a 12B model repaired the action it should never have sent, into another invalid one, and
  // the answer was lost twice over. What is wrong is that anything came back but the reply.
  if (input.replyOnly && structuredChannelsIn(input.raw)) {
    return { ok: false, problems: [problem("reply-only", REPLY_ONLY_PROBLEM)] };
  }
  // Setup cannot stage actions; passage rewrites have a narrower contract than an action kind.
  const parsed = parseTurnResult(input.raw, input.productionThread, !input.draftOnly && input.revise === undefined);
  if (!parsed.ok) return parsed;
  const result = parsed.value;
  if (input.draftOnly && (
    result.candidateOperations.length || result.groupOperations.length || result.actions.length ||
    result.bibleEdits.length || result.editorRequests.length || result.sceneEdits.length || result.productionPlan
  )) return { ok: false, problems: [problem("setup-authority", "Production setup only accepts conversation and setupUpdate. Keep new world entities as openQuestions; return empty action and candidate lists.")] };
  // Which model spends on this production is the person's choice on the setup card (design turn
  // 153), not the conversation's: a reply that could pick a model could pick a price.
  if (result.setupUpdate?.fields?.models !== undefined) {
    return { ok: false, problems: [problem("setup-authority", "Production setup does not choose models. Leave setupUpdate.fields.models out; the author picks them on the Models card.")] };
  }

  const problems: TurnProblem[] = [];
  if (input.revise === "required" && !result.actions.some(isPassageRevision)) problems.push(problem("revise", REVISE_PROBLEM));
  if (input.revise !== undefined && (
    result.actions.some((action) => !isPassageRevision(action)) || result.actions.length > 1 ||
    result.candidateOperations.length || result.groupOperations.length || result.bibleEdits.length ||
    result.editorRequests.length || result.sceneEdits.length || result.productionPlan
  )) problems.push(problem("revise-only", REVISE_ONLY_PROBLEM));
  if (result.productionPlan) {
    if (!input.productionThread) problems.push(problem("production-plan", "A production plan belongs only to a production thread."));
    const cited = result.productionPlan.checkReceiptIds.map(id => input.receiptsThisRun.find(r => r.id === id));
    if (cited.some(r => !r) || !cited.some(r => r?.tool === "target-read" && r.target?.requirement === "readiness" &&
      r.target.id === result.productionPlan!.productionId && r.complete === true && r.nextCursor === null && r.status === "complete")) {
      problems.push(problem("production-plan-read", "Read get_readiness through complete=true for this production and cite its receipts before proposing a plan."));
    }
  }
  const byId = new Map(input.existing.map((c) => [c.id, c]));
  const receiptIds = new Set(input.receiptsThisRun.map((r) => r.id));
  const at = input.now();
  const requireDraftRead = (candidate: WorldChangeCandidate, path: string) => {
    const digest = conversationCandidateFence(candidate, input.groups);
    if (candidate.conversationId !== input.conversationId || !input.receiptsThisRun.some(receipt =>
      receipt.tool === "target-read" && receipt.status === "complete" && receipt.complete === true && receipt.nextCursor === null &&
      receipt.target?.requirement === "conversation-candidate" && receipt.target.id === `${input.conversationId}:${candidate.id}` &&
      receipt.observedRevisionOrDigest === digest
    )) problems.push(problem("candidate-read-required", "Read the proposition with get_candidate at its current registry revision through complete=true before replacing it. Preserve unchanged authored fields, evidence and groups.", path));
  };

  // Step 3 and 4: identity, revisions and payloads.
  const temporaryIds = new Set<string>();
  for (const [index, op] of result.candidateOperations.entries()) {
    const path = `candidateOperations.${index}`;
    if (op.op === "create") {
      if (temporaryIds.has(op.temporaryId)) {
        problems.push(problem("duplicate-temporary-id", "Two operations used the same temporary id."));
      }
      temporaryIds.add(op.temporaryId);
      // Re-emitting a retained create becomes a replacement below; it must not bypass the read.
      const duplicate = findByStructure(op.candidate, input.existing);
      if (duplicate && !suppressedByTombstone(op.candidate, input.tombstones)) requireDraftRead(duplicate, path);
      continue;
    }
    const existing = byId.get(op.candidateId);
    if (!existing) {
      problems.push(problem("unknown-candidate", "An operation referred to a proposition that does not exist."));
      continue;
    }
    if (existing.revision !== op.expectedRevision) {
      problems.push(
        problem("stale-revision", "An operation was based on an out-of-date version of a proposition."),
      );
    }
    if (existing.status === "accepted" || existing.status === "proposed") {
      // Accepted propositions are immutable history; a later change is a new proposition
      // against accepted world state (§6.3).
      problems.push(
        problem("immutable-candidate", "A proposition that has already been carried into a proposal cannot be changed.", path),
      );
    }
    if (op.op === "update" || op.op === "split") requireDraftRead(existing, path);
  }

  for (const { draft } of draftsWithOperations(result)) {
    for (const ref of temporaryLinkRefs(draft)) {
      if (!temporaryIds.has(ref.temporaryId)) {
        problems.push(problem("unknown-temporary-reference", "A proposition referred to a same-turn entity that does not exist."));
      }
    }
  }

  /**
   * Step 5: evidence, and step 6: receipts.
   *
   * A draft that revises an existing proposition carries that proposition's verified intent with
   * it. Without this, correcting something said more than eight turns ago is impossible to
   * express: the original message has left the context window, the registry shows only titles and
   * ids, and the words in front of the model are a `correction` rather than the original ask — so
   * a required intent citation could not be written, and both the turn and its one retry would
   * fail on a proposition the user was actively trying to fix.
   */
  const drafts = result.candidateOperations.flatMap((op, index) => {
    const path = `candidateOperations.${index}`;
    if (op.op === "create") return [{ draft: op.candidate, retained: findByStructure(op.candidate, input.existing), path: `${path}.candidate` }];
    if (op.op === "update") return [{ draft: op.candidate, retained: byId.get(op.candidateId) ?? null, path: `${path}.candidate` }];
    if (op.op === "split") {
      return op.replacements.map((draft, replacement) => ({ draft, retained: byId.get(op.candidateId) ?? null, path: `${path}.replacements.${replacement}` }));
    }
    return [];
  });
  for (const { draft, retained, path } of drafts) {
    const inherited = intentEvidenceOf(retained ?? undefined);
    for (const [index, evidence] of draft.evidence.entries()) {
      // Exact stored source citations retain their historical provenance. New/changed citations
      // still verify against current sources; intent still verifies against the full local log.
      // This does not carry old checks: fresh() always uses this run's coordinator check plan.
      if (evidence.kind !== "message" && retained?.evidence.some(stored => isDeepStrictEqual(stored, evidence))) continue;
      for (const evidenceProblem of verifyEvidence(evidence, input.evidenceSources)) {
        problems.push(problem(evidenceProblem.kind, safeEvidenceMessage(evidenceProblem), `${path}.evidence.${index}`));
      }
    }
    if (draft.evidence.length === 0) {
      problems.push(problem("no-evidence", "Every proposition needs evidence of what it is based on."));
    } else if (!hasIntentEvidence(draft.evidence) && inherited.length === 0) {
      /**
       * Intent is the one piece that cannot be substituted, and it is checked here rather than
       * only at wrap-up (`hasIntentEvidence` in readiness.ts).
       *
       * Without this a candidate evidenced only by a document or by world state validates,
       * appears in the panel as understood, and is then silently dropped as "invalid" when the
       * user presses the button — the exact failure this feature's all-or-nothing rule exists to
       * prevent, only deferred to the worst moment. Refusing it now spends the corrective turn
       * on something the model can actually fix: quote the sentence they asked in.
       */
      problems.push(
        problem(
          "no-intent-evidence",
          'Every proposition needs a message quotation with "purpose": "intent" — the user\'s own words asking for it. Supporting evidence from the world or an attachment does not replace it.',
        ),
      );
    }
    for (const id of draft.checkReceiptIds) {
      if (!receiptIds.has(id)) {
        problems.push(problem("foreign-receipt", "A cited check was not produced by this turn."));
      }
    }
  }
  for (const action of result.actions) {
    for (const id of action.checkReceiptIds) {
      if (!receiptIds.has(id)) {
        problems.push(problem("foreign-receipt", "A cited action read was not produced by this turn."));
      }
    }
  }

  // Step 9: group membership and atomicity.
  for (const op of result.groupOperations) {
    const members = op.op === "withdraw" ? [] : op.members;
    for (const member of members) {
      if (!resolvableMember(member, temporaryIds, byId)) {
        problems.push(problem("unknown-group-member", "A group referred to a proposition that does not exist."));
      }
    }
    if (op.op !== "withdraw" && op.op !== "create") {
      const group = input.groups.find((g) => g.id === op.groupId);
      if (!group) {
        problems.push(problem("unknown-group", "An operation referred to a group that does not exist."));
      } else if (group.revision !== op.expectedRevision) {
        problems.push(problem("stale-group-revision", "A group operation was based on an out-of-date version."));
      }
    }
  }

  if (problems.length > 0) return { ok: false, problems: dedupeProblems(problems) };

  // Everything validated. Now build the snapshots.
  const candidates: WorldChangeCandidate[] = [];
  const tombstones: CandidateTombstone[] = [];
  const idByTemporary = new Map<string, CandidateId>();
  const revisionByTemporary = new Map<string, number>();

  // Plan every create before building any snapshot. A proposition may cite a later create in the
  // same result, so resolving while walking operations would make meaning depend on array order.
  for (const op of result.candidateOperations) {
    if (op.op !== "create") continue;
    const duplicate = findByStructure(op.candidate, input.existing);
    idByTemporary.set(op.temporaryId, duplicate?.id ?? (newId("cand") as CandidateId));
    revisionByTemporary.set(op.temporaryId, duplicate ? duplicate.revision + 1 : 1);
  }

  for (const op of result.candidateOperations) {
    switch (op.op) {
      case "create": {
        // Step 7: a retracted idea does not come back simply because it is still in context,
        // and a proposition the model has already made is an update rather than a second card.
        if (suppressedByTombstone(op.candidate, input.tombstones)) continue;
        const duplicate = findByStructure(op.candidate, input.existing);
        const draft = resolveTemporaryReferences(op.candidate, idByTemporary, revisionByTemporary);
        if (duplicate) {
          candidates.push(snapshot(duplicate, draft, input, at, duplicate.revision + 1));
          continue;
        }
        candidates.push(fresh(idByTemporary.get(op.temporaryId)!, draft, input, at));
        break;
      }
      case "update": {
        const existing = byId.get(op.candidateId)!;
        candidates.push(snapshot(existing, resolveTemporaryReferences(op.candidate, idByTemporary, revisionByTemporary), input, at, existing.revision + 1));
        break;
      }
      case "withdraw": {
        const existing = byId.get(op.candidateId)!;
        const retractedBy = lastUserMessageId(input.messages);
        candidates.push({ ...existing, status: "withdrawn", revision: existing.revision + 1, updatedAt: at });
        if (retractedBy) {
          tombstones.push({
            candidateId: existing.id,
            revision: existing.revision,
            structuralKey: structuralKey(existing),
            payloadDigest: payloadDigest(existing),
            retractedByMessageId: retractedBy,
            at,
          });
        }
        break;
      }
      case "split": {
        const existing = byId.get(op.candidateId)!;
        candidates.push({ ...existing, status: "superseded", revision: existing.revision + 1, updatedAt: at });
        const inherited = intentEvidenceOf(existing);
        for (const replacement of op.replacements) {
          const id = newId("cand") as CandidateId;
          candidates.push({
            ...fresh(id, resolveTemporaryReferences(replacement, idByTemporary, revisionByTemporary), input, at, inherited),
            splitFrom: existing.id,
          });
        }
        break;
      }
    }
  }

  const groups = buildGroups(result, input, idByTemporary, candidates);
  bindGroupMembers(result, input, candidates, groups);
  const candidatesById = new Map(input.existing.map((candidate) => [candidate.id, candidate]));
  for (const candidate of candidates) candidatesById.set(candidate.id, candidate);
  for (const candidate of candidates) {
    for (const ref of storedLinkRefs(candidate.draft)) {
      const target = candidatesById.get(ref.candidateId);
      if (
        !candidate.groupId ||
        !target?.groupId ||
        candidate.groupId !== target.groupId ||
        target.revision !== ref.revision
      ) {
        problems.push(problem(
          "unbound-pending-reference",
          "A same-turn entity reference must remain pinned inside one atomic group.",
        ));
      }
    }
  }
  if (problems.length > 0) return { ok: false, problems: dedupeProblems(problems) };
  // Carried through untouched: the schema has already bounded them, and whether they *apply* is
  // a question about the file on disk, which only the caller holding the store can answer.
  return {
    ok: true,
    turn: {
      reply: result.reply,
      candidates,
      groups,
      tombstones,
      bibleEdits: result.bibleEdits,
      editorRequests: result.editorRequests,
      sceneEdits: result.sceneEdits,
      actions: result.actions,
      ...(result.setupUpdate ? { setupUpdate: result.setupUpdate } : {}),
      ...(result.productionPlan ? { productionPlan: result.productionPlan } : {}),
    },
  };
}

function draftsWithOperations(result: WorldChatTurnResult): Array<{ draft: ModelCandidateDraft }> {
  return result.candidateOperations.flatMap((op) =>
    op.op === "create" || op.op === "update"
      ? [{ draft: op.candidate }]
      : op.op === "split"
        ? op.replacements.map((draft) => ({ draft }))
        : [],
  );
}

function temporaryLinkRefs(draft: ModelCandidateDraft): Array<{ temporaryId: string }> {
  const found: Array<{ temporaryId: string }> = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (record["kind"] === "pending-entity") {
      const ref = record["ref"] as Record<string, unknown> | undefined;
      if (typeof ref?.["temporaryId"] === "string") found.push({ temporaryId: ref["temporaryId"] });
    }
    for (const child of Object.values(record)) visit(child);
  };
  visit(draft);
  return found;
}

function storedLinkRefs(draft: WorldChangeCandidate["draft"]): Array<{ candidateId: string; revision: number }> {
  const found: Array<{ candidateId: string; revision: number }> = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value === null || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (record["kind"] === "pending-entity") {
      const ref = record["ref"] as { candidateId?: string; revision?: number } | undefined;
      if (typeof ref?.candidateId === "string" && typeof ref.revision === "number") {
        found.push({ candidateId: ref.candidateId, revision: ref.revision });
      }
    }
    for (const child of Object.values(record)) visit(child);
  };
  visit(draft);
  return found;
}

/** Replace model-only temporary references before the candidate crosses the durable schema. */
function resolveTemporaryReferences(
  draft: ModelCandidateDraft,
  ids: ReadonlyMap<string, CandidateId>,
  revisions: ReadonlyMap<string, number>,
): ModelCandidateDraft {
  const replace = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(replace);
    if (value === null || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    if (record["kind"] === "pending-entity") {
      const ref = record["ref"] as { temporaryId?: string } | undefined;
      if (typeof ref?.temporaryId === "string") {
        return {
          kind: "pending-entity",
          ref: { candidateId: ids.get(ref.temporaryId)!, revision: revisions.get(ref.temporaryId)! },
        };
      }
    }
    return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, replace(child)]));
  };
  return replace(draft) as ModelCandidateDraft;
}

/** Candidate snapshots carry group membership because save/materialise operate from the candidate. */
function bindGroupMembers(
  result: WorldChatTurnResult,
  input: ValidateInput,
  candidates: WorldChangeCandidate[],
  groups: readonly CandidateGroup[],
): void {
  const touched = new Set(
    result.groupOperations.flatMap((op) => op.op === "create" ? [] : [op.groupId]),
  );
  const membership = new Map<string, CandidateGroupId>();
  for (const group of groups) {
    if (group.status !== "live") continue;
    for (const member of group.members) membership.set(member.candidateId, group.id);
  }
  const affected = new Set<string>(membership.keys());
  for (const candidate of input.existing) {
    if (candidate.groupId && touched.has(candidate.groupId)) affected.add(candidate.id);
  }
  for (const candidateId of affected) {
    const index = candidates.findLastIndex((candidate) => candidate.id === candidateId);
    const current = index >= 0 ? candidates[index]! : input.existing.find((candidate) => candidate.id === candidateId);
    if (!current) continue;
    const groupId = membership.get(candidateId);
    const next = { ...current };
    if (index < 0) next.revision = current.revision + 1;
    if (groupId) next.groupId = groupId;
    else delete next.groupId;
    if (groupId) {
      const group = groups.find((candidate) => candidate.id === groupId);
      if (group) {
        group.members = group.members.map((member) =>
          member.candidateId === candidateId ? { ...member, revision: next.revision } : member);
      }
    }
    if (index >= 0) candidates[index] = next;
    else candidates.push(next);
  }
}

function resolvableMember(
  member: ModelCandidateRef,
  temporaryIds: ReadonlySet<string>,
  byId: ReadonlyMap<string, WorldChangeCandidate>,
): boolean {
  return "temporaryId" in member ? temporaryIds.has(member.temporaryId) : byId.has(member.candidateId);
}

function lastUserMessageId(
  messages: readonly import("@arke-studio/contracts").WorldChatMessage[],
): MessageId | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") return messages[i]!.id;
  }
  return null;
}

/**
 * The subject a proposition displays under (§5.5).
 *
 * Coordinator-computed, because grouping the panel by subject is what makes it readable, and a
 * model choosing its own headings would produce a different set every turn.
 */
/**
 * What a proposition is about, for grouping in the panel: its own target where it has one.
 *
 * The casts here are what let a target the subject union does not admit reach the store and fail
 * there instead of in the compiler (2026-08-21: every `development.*` proposition, for as long as
 * they have existed). They cannot be removed outright — the payloads are a discriminated union
 * and `target` has a different shape in each arm — so the value is parsed instead. A target that
 * is not a valid subject now falls back to a label rather than writing a candidate nothing can
 * read, and the parse is the check the cast was pretending to be.
 */
function subjectOf(draft: ModelCandidateDraft): WorldChangeCandidate["subject"] {
  const record = draft as unknown as Record<string, unknown>;
  const payload = (record["draft"] ?? {}) as Record<string, unknown>;
  const target =
    draft.classification === "media.image-opportunity" ? payload["target"] : record["target"];
  if (target !== undefined) {
    const ref = WorldChatEntityRefSchema.safeParse(target);
    if (ref.success) return ref.data;
  }
  const label = payload["name"] ?? payload["title"] ?? draft.title;
  return { kind: "new", label: String(label).slice(0, 120) };
}

function fresh(
  id: CandidateId,
  draft: ModelCandidateDraft,
  input: ValidateInput,
  at: string,
  inheritedIntent: readonly CandidateEvidence[] = NO_EVIDENCE,
): WorldChangeCandidate {
  // `checkReceiptIds` is model-facing only. It is what the model says it read, and it is dropped
  // here because the stored candidate carries `checks` instead — the coordinator's own findings.
  // Keeping both would put the model's account of its searching next to the real one, where the
  // difference between them is exactly what must not be blurred (§8.3.1).
  const { title, rationale, settledness, evidence, checkReceiptIds, ...payload } = draft;
  // Intent travels with the proposition, not with the turn that last touched it: the original ask
  // is still why this exists, and wrap-up refuses anything that cannot show one. A revision that
  // states its own intent keeps it; only a revision that does not inherits.
  const cited = hasIntentEvidence(evidence) ? [...evidence] : [...inheritedIntent, ...evidence];
  // Stored with the offsets pointing where the words actually are, not where they were said to be.
  const reasons = normaliseEvidence(cited, input.messages);
  return {
    ...(payload as object),
    id,
    conversationId: input.conversationId,
    revision: 1,
    status: "live",
    settledness,
    subject: subjectOf(draft),
    title,
    rationale,
    sourceMessageIds: [...new Set(reasons.filter((e) => e.kind === "message").map((e) => e.messageId))],
    evidence: reasons,
    checks: {
      ...input.checksFor(draft),
      targetReads: checkReceiptIds.flatMap((id) => {
        const receipt = input.receiptsThisRun.find((entry) => entry.id === id);
        return receipt?.tool === "target-read" &&
          (receipt.status === "complete" || receipt.status === "empty") &&
          receipt.complete === true &&
          receipt.nextCursor === null &&
          receipt.target !== undefined &&
          receipt.observedRevisionOrDigest !== undefined
          ? [{ checkId: receipt.id, target: receipt.target, observedRevisionOrDigest: receipt.observedRevisionOrDigest }]
          : [];
      }),
    },
    createdAt: at,
    updatedAt: at,
  } as WorldChangeCandidate;
}

/**
 * A correction is a full new snapshot under the same id (§6.3).
 *
 * Not a patch: the whole proposition is replaced, so there is no way for a half-applied change to
 * leave a proposition describing partly one thing and partly another.
 */
function snapshot(
  existing: WorldChangeCandidate,
  draft: ModelCandidateDraft,
  input: ValidateInput,
  at: string,
  revision: number,
): WorldChangeCandidate {
  return {
    ...fresh(existing.id, draft, input, at, intentEvidenceOf(existing)),
    revision,
    createdAt: existing.createdAt,
    ...(existing.groupId !== undefined ? { groupId: existing.groupId } : {}),
    ...(existing.splitFrom !== undefined ? { splitFrom: existing.splitFrom } : {}),
  };
}

function buildGroups(
  result: WorldChatTurnResult,
  input: ValidateInput,
  idByTemporary: ReadonlyMap<string, CandidateId>,
  candidates: readonly WorldChangeCandidate[],
): CandidateGroup[] {
  const revisionOf = (id: CandidateId): number =>
    candidates.find((c) => c.id === id)?.revision ?? input.existing.find((c) => c.id === id)?.revision ?? 1;

  const groups: CandidateGroup[] = [];
  for (const op of result.groupOperations) {
    if (op.op === "withdraw") {
      const existing = input.groups.find((g) => g.id === op.groupId);
      if (existing) groups.push({ ...existing, status: "withdrawn", revision: existing.revision + 1 });
      continue;
    }
    const members = op.members
      .map((m) => ("temporaryId" in m ? idByTemporary.get(m.temporaryId) : m.candidateId))
      .filter((id): id is CandidateId => id !== undefined)
      .map((id) => ({ candidateId: id, revision: revisionOf(id) }));

    // A media opportunity never lands atomically with authored change (§5.9): it is an idea, not
    // a file, so binding it to a group would make the group's promise untrue.
    const withoutMedia = members.filter((m) => {
      const candidate = candidates.find((c) => c.id === m.candidateId) ?? input.existing.find((c) => c.id === m.candidateId);
      return candidate?.classification !== "media.image-opportunity";
    });
    if (withoutMedia.length < 2) continue;

    const existing = op.op === "update" ? input.groups.find((g) => g.id === op.groupId) : undefined;
    groups.push({
      id: existing?.id ?? (newId("grp") as CandidateGroupId),
      conversationId: input.conversationId,
      revision: existing ? existing.revision + 1 : 1,
      title: op.title,
      rationale: op.rationale,
      members: withoutMedia,
      atomic: true,
      status: "live",
    });
  }
  return groups;
}

function dedupeProblems(problems: readonly TurnProblem[]): TurnProblem[] {
  const seen = new Set<string>();
  return problems.filter((p) => {
    const key = `${p.code}|${p.path ?? ""}|${p.safeMessage}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The one corrective turn (§8.4).
 *
 * Names only the structural faults and asks for the complete result again. It never carries world
 * content, and it never asks for a partial fix — a model given "just fix the third one" would
 * return the third one.
 */
export function correctiveMessage(problems: readonly TurnProblem[]): string {
  const lines = problems.slice(0, MAX_PROBLEMS).map((p) => `- ${truncate(`${p.path ? `${p.path}: ` : ""}${p.safeMessage}`, p.code === "action-preparation" ? MAX_PREPARATION_CHARS : MAX_PROBLEM_CHARS)}`);
  const message = [
    "The previous result was not accepted:",
    "Return the complete result again, as a single JSON object matching the required shape.",
    'The exact shape, with examples, is under "The result shape, exactly" in your instructions.',
    // The failed location batch (#1912) became an offer to try next turn. Preserve the ask in
    // the one correction; validation still accepts one complete result, never a salvaged subset.
    "If the ask requests changes, repair and retain that work; do not replace it with advice or an offer to do it later. Keep valid independent records. If a record cannot be repaired, omit it together with its dependents and atomic group, explain what is missing and why in reply, and return the remaining requested work. Never split an atomic group or claim omitted work is ready.",
    ...(problems.some(p => p.code === "immutable-candidate") ? [
      'For an already-carried proposition, leave its history unchanged. Read current world state and use a fresh create operation with a new temporaryId for a still-needed change; use sheet.edit if the sheet already exists. Do not create a duplicate sheet.',
    ] : []),
    ...(problems.some(p => /^(message-|world-|attachment-)/.test(p.code)) ? [
      "Repair evidence at the named path: read the cited source again and copy an exact quotation and its citation metadata. Do not paraphrase a quote or cite Bible prose as a sheet or canon entry. Preserve the user's intent quotation and required current-read receipts; never invent evidence.",
    ] : []),
    // Said every time (issue 1295): listing an invalid action's faults reads as "fix it", and a
    // question that needed no change is answered best by dropping it.
    "If the ask needs no change to the world, leave every action and candidate list empty: the reply alone is a complete answer.",
    "",
    ...lines,
  ].join("\n");
  return truncate(message, MAX_CORRECTIVE_CHARS);
}

const REPLY_ONLY_PROBLEM = "This ask was for a reply only. Return the reply with every list empty — no actions, candidates, groups, bible edits, scene edits or editor requests. Say in the reply anything you would change.";
const REVISE_PROBLEM = "This ask was a rewrite of the selected passage, shown in the page, not in the reply. Return the whole result again with one production-chapter edit action whose changes are { \"passage\": { \"find\": the selected words exactly as quoted, \"with\": your revision, \"paragraph\": the paragraph the ask named } }, citing the final receipts of complete list_chapters (section plan), get_chapter (that chapter, no section) and get_story reads, and a reply of one line saying what changed. If the passage cannot be revised as asked, return no action and say why in one sentence.";

const REVISE_ONLY_PROBLEM = "This ask was a rewrite of the selected passage. Return only the one production-chapter passage edit, or no action at all with a one-sentence reason; leave every other list empty.";

/** A revision of a selected passage: what a page's rewrite is answered by. */
function isPassageRevision(action: { kind: string; change?: unknown }): boolean {
  const change = action.change as { operation?: unknown; changes?: { passage?: unknown } } | undefined;
  return action.kind === "production-chapter" && change?.operation === "edit" && change.changes?.passage !== undefined;
}

/** Whether a result names anything but its reply, read before its shape is checked. */
function structuredChannelsIn(raw: string): boolean {
  const json = turnResultJson(raw);
  if (json === null || typeof json !== "object") return false;
  const record = json as Record<string, unknown>;
  return record["productionPlan"] !== undefined || ["candidateOperations", "groupOperations", "actions", "bibleEdits", "editorRequests", "sceneEdits"]
    .some((key) => Array.isArray(record[key]) && (record[key] as unknown[]).length > 0);
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
