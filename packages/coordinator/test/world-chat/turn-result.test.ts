import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import {
  newId,
  TURN_RESULT_BOUNDS,
  WORLD_CHAT_SHAPE_EXAMPLES,
  WorldChatPreparedActionSchema,
  type CandidateChecks,
  type CandidateGroup,
  type CandidateId,
  type CandidateTombstone,
  type ConversationId,
  type MessageId,
  type ModelCandidateDraft,
  type TurnId,
  type WorldBundle,
  type WorldChangeCandidate,
  type WorldChatCheckReceipt,
  type WorldChatMessage,
  type WorldChatTurnResult,
} from "@arke-studio/contracts";
import { payloadDigest, structuralKey, suppressedByTombstone } from "../../src/world-chat/identity.js";
import { contentHash, canonObservation } from "../../src/world-chat/observations.js";
import { conversationCandidateFence } from "../../src/world-chat/target-reads.js";
import {
  correctiveMessage,
  parseTurnResult,
  personLine,
  preparationProblem,
  validateTurnResult,
  type ValidateInput,
} from "../../src/world-chat/turn-result.js";
import { scanWorld } from "../../src/world/scan.js";
import { FIXTURE_WORLD } from "../world/helpers.js";

/**
 * One model message becoming propositions, or nothing (#70 §8.3, §8.4).
 *
 * The load-bearing tests here are all-or-nothing, evidence verification, and the tombstone. Those
 * three are what stop the panel describing work that does not exist, reasons that were never
 * given, and ideas the user already said to forget.
 */

const AT = "2026-08-06T10:00:00Z";
const NOW = () => AT;

const USER_TEXT = "Her aunt raised her, not her mother. And the bells only ring at slack water.";

function userMessage(): WorldChatMessage {
  return {
    id: newId("msg") as MessageId,
    turnId: newId("turn") as TurnId,
    role: "user",
    text: USER_TEXT,
    attachmentIds: [],
    createdAt: AT,
  };
}

function completeChecks(): CandidateChecks {
  return {
    state: "complete",
    basedOnCanonRevision: 42,
    required: ["canon-search"],
    completed: ["canon-search"],
    consulted: [],
    likelyDuplicates: [],
    possibleAmendments: [],
    contradictionCandidates: [],
    explanation: "Nothing in the world looks like this already.",
  };
}

/** Evidence quoting the real user message at real offsets. */
function intentEvidence(message: WorldChatMessage, quote: string) {
  const start = message.text.indexOf(quote);
  return [
    {
      kind: "message" as const,
      messageId: message.id,
      quote,
      start,
      end: start + quote.length,
      purpose: "intent" as const,
    },
  ];
}

function canonCreateDraft(message: WorldChatMessage, quote = "Her aunt raised her"): ModelCandidateDraft {
  return {
    classification: "canon.create",
    title: "Maren was raised by her aunt",
    rationale: "Stated directly.",
    settledness: "settled",
    evidence: intentEvidence(message, quote),
    checkReceiptIds: [],
    draft: {
      type: "lore",
      title: "Maren's upbringing",
      statement: "Maren Kest was raised by her aunt.",
      links: [],
    },
  };
}

function mediaDraft(
  message: WorldChatMessage,
  target: { kind: "shot"; productionId: string; sceneId: string; shotId: string },
): ModelCandidateDraft {
  return {
    classification: "media.image-opportunity",
    title: `Video for ${target.shotId}`,
    rationale: "The beat needs movement.",
    settledness: "tentative",
    evidence: intentEvidence(message, "the bells only ring at slack water"),
    checkReceiptIds: [],
    draft: {
      medium: "video",
      target,
      purpose: "shot-video",
      brief: `The bells rise under ${target.shotId}.`,
      reason: "The action is visual.",
      dependencies: [],
    },
  };
}

async function baseInput(overrides: Partial<ValidateInput> = {}): Promise<ValidateInput & { message: WorldChatMessage }> {
  const message = overrides.messages?.[0] ?? userMessage();
  const bundle: WorldBundle = (await scanWorld(FIXTURE_WORLD)).bundle;
  return {
    raw: "{}",
    conversationId: newId("cv") as ConversationId,
    messages: [message],
    existing: [],
    groups: [],
    tombstones: [],
    receiptsThisRun: [],
    evidenceSources: { messages: [message], bundle, attachments: [], attachmentText: new Map() },
    checksFor: () => completeChecks(),
    now: NOW,
    ...overrides,
    message,
  } as ValidateInput & { message: WorldChatMessage };
}

function turn(result: Partial<WorldChatTurnResult>): string {
  return JSON.stringify({ reply: "Noted.", candidateOperations: [], groupOperations: [], ...result });
}

function draftRead(candidate: WorldChangeCandidate, groups: CandidateGroup[] = []): WorldChatCheckReceipt {
  return { id: newId("check"), runId: newId("run"), tool: "target-read", status: "complete", consulted: [],
    target: { requirement: "conversation-candidate", id: `${candidate.conversationId}:${candidate.id}` },
    observedRevisionOrDigest: conversationCandidateFence(candidate, groups), complete: true, nextCursor: null, at: AT };
}

it("settles retained sheet drafts by identity without losing sections, metadata or original intent", async () => {
  for (const type of ["location", "character", "faction"] as const) {
    const input = await baseInput();
    const candidate: ModelCandidateDraft = { classification: "sheet.create", title: `Retained ${type}`, rationale: "Keep the authored draft.", settledness: "tentative",
      evidence: intentEvidence(input.message, "Her aunt raised her"), checkReceiptIds: [], draft: { type, name: `Retained ${type}`, role: "Keeper", billing: "Supporting", region: "Harbour", canonRules: [], links: [],
        sections: [{ heading: "Look", body: "A complete first paragraph.\n\nA complete second paragraph." }, { heading: "Sound", body: "The unaltered sound." }] } };
    const created = validateTurnResult({ ...input, raw: turn({ candidateOperations: [{ op: "create", temporaryId: "draft", candidate }] }) });
    assert.equal(created.ok, true); if (!created.ok) throw new Error("create refused");
    const retained = created.turn.candidates[0]!;
    const revision = validateTurnResult({ ...input, existing: [retained], receiptsThisRun: [draftRead(retained)], raw: turn({ candidateOperations: [{ op: "update", candidateId: retained.id, expectedRevision: retained.revision, candidate: { ...candidate, settledness: "settled" } }] }) });
    assert.equal(revision.ok, true); if (!revision.ok) throw new Error("update refused");
    assert.equal(revision.turn.candidates.length, 1);
    const updated = revision.turn.candidates[0]!;
    assert.equal(updated.id, retained.id); assert.equal(updated.revision, retained.revision + 1);
    assert.equal(updated.settledness, "settled"); assert.deepEqual(updated.draft, retained.draft);
    assert.deepEqual(updated.evidence, retained.evidence); assert.deepEqual(updated.sourceMessageIds, retained.sourceMessageIds);
  }
});

it("requires an exact complete current-run read for every retained replacement route", async () => {
  const input = await baseInput(), candidate = canonCreateDraft(input.message);
  const created = validateTurnResult({ ...input, raw: turn({ candidateOperations: [{ op: "create", temporaryId: "draft", candidate }] }) });
  assert.ok(created.ok);
  const retained = created.turn.candidates[0]!;
  const group: CandidateGroup = { id: newId("grp"), conversationId: input.conversationId, revision: 1, title: "Related drafts", rationale: "Together", members: [{ candidateId: retained.id, revision: retained.revision }], atomic: true, status: "live" };
  const groups = [group], receipt = draftRead(retained, groups);
  const operations: WorldChatTurnResult["candidateOperations"] = [
    { op: "update", candidateId: retained.id, expectedRevision: retained.revision, candidate },
    { op: "create", temporaryId: "again", candidate },
    { op: "split", candidateId: retained.id, expectedRevision: retained.revision, replacements: [candidate, candidate] },
  ];
  for (const op of operations) {
    const current = { ...input, groups, existing: [retained], raw: turn({ candidateOperations: [op] }), receiptsThisRun: [receipt] };
    assert.ok(validateTurnResult(current).ok, op.op);
    for (const receipts of [[], [{ ...receipt, complete: false, nextCursor: "more" }], [{ ...receipt, status: "empty" as const }],
      [{ ...receipt, target: { requirement: "conversation-candidate" as const, id: `${input.conversationId}:${newId("cand")}` } }],
      [{ ...receipt, target: { requirement: "conversation-candidate" as const, id: `${newId("cv")}:${retained.id}` } }],
      [draftRead({ ...retained, revision: retained.revision + 1 }, groups)], [draftRead(retained, [{ ...group, revision: 2 }])],
      [draftRead({ ...retained, rationale: "Changed since reading" }, groups)]]) {
      const refused = validateTurnResult({ ...current, receiptsThisRun: receipts });
      assert.ok(!refused.ok && refused.problems.some(p => p.code === "candidate-read-required"), op.op);
    }
    const foreign = validateTurnResult({ ...current, conversationId: newId("cv") });
    assert.ok(!foreign.ok && foreign.problems.some(p => p.code === "candidate-read-required"));
  }
});

it("preserves exact historical world evidence without treating it as a fresh check", async () => {
  const input = await baseInput(), candidate = canonCreateDraft(input.message), entry = input.evidenceSources.bundle.canon[0]!;
  const evidence = { kind: "world" as const, ...canonObservation(entry, input.evidenceSources.bundle.meta.canonRevision), field: "title", quote: entry.title, purpose: "supports" as const };
  candidate.evidence.push(evidence);
  const created = validateTurnResult({ ...input, raw: turn({ candidateOperations: [{ op: "create", temporaryId: "draft", candidate }] }) });
  assert.ok(created.ok);
  const retained = created.turn.candidates[0]!, changed = structuredClone(input.evidenceSources.bundle);
  changed.meta.canonRevision++;
  changed.canon[0]!.title = "A later accepted title";
  const current = { ...input, existing: [retained], receiptsThisRun: [draftRead(retained)], evidenceSources: { ...input.evidenceSources, bundle: changed },
    checksFor: () => ({ ...completeChecks(), basedOnCanonRevision: changed.meta.canonRevision }) };
  const raw = (draft: ModelCandidateDraft) => turn({ candidateOperations: [{ op: "update", candidateId: retained.id, expectedRevision: retained.revision, candidate: draft }] });
  const updated = validateTurnResult({ ...current, raw: raw(candidate) });
  assert.ok(updated.ok);
  assert.deepEqual(updated.turn.candidates[0]!.evidence, retained.evidence);
  assert.equal(updated.turn.candidates[0]!.checks.basedOnCanonRevision, changed.meta.canonRevision);
  assert.deepEqual(updated.turn.candidates[0]!.checks.targetReads, []);
  const edited = structuredClone(candidate);
  edited.evidence[1] = { ...evidence, quote: "An invented historical quotation" };
  const refused = validateTurnResult({ ...current, raw: raw(edited) });
  assert.ok(!refused.ok && refused.problems.some(p => p.code === "world-version-moved"));
  const fresh = validateTurnResult({ ...current, existing: [], raw: turn({ candidateOperations: [{ op: "create", temporaryId: "new", candidate }] }) });
  assert.ok(!fresh.ok && fresh.problems.some(p => p.code === "world-version-moved"));
});

describe("parsing a turn result", () => {
  it("accepts a suggestion only in a production thread with this run's complete readiness read", async () => {
    const receipt: WorldChatCheckReceipt = { id:newId("check"),runId:newId("run"),tool:"target-read",status:"complete",consulted:[],
      target:{requirement:"readiness",id:"saltlight"},observedRevisionOrDigest:"current",complete:true,nextCursor:null,at:AT };
    const plan = {productionId:"saltlight",checkReceiptIds:[receipt.id],nextSteps:["Select the missing takes."]};
    const input = await baseInput({productionThread:true,receiptsThisRun:[receipt],raw:turn({productionPlan:plan})});
    const accepted = validateTurnResult(input); assert.ok(accepted.ok);
    assert.deepEqual(accepted.turn.productionPlan,plan); assert.deepEqual(accepted.turn.actions,[]);
    for (const changed of [{productionThread:false},{receiptsThisRun:[]},{replyOnly:true},
      {receiptsThisRun:[{...receipt,complete:false,nextCursor:"more"}]},
      {receiptsThisRun:[{...receipt,target:{requirement:"readiness" as const,id:"other"}}]}]) {
      assert.equal(validateTurnResult({...input,...changed}).ok,false);
    }
  });
  it("uses the production bounds while preserving the ordinary transport ceiling", () => {
    const raw = turn({ actions: Array.from({ length: 24 }, () => WORLD_CHAT_SHAPE_EXAMPLES.worldActions["production-scene-command"]),
      editorRequests: Array.from({ length: 2 }, () => ({ summary: "Move the close-up", commands: [{ kind: "move-to-order", clipId: "cl_sh-3", index: 0 }] })) });
    assert.equal(parseTurnResult(raw, true).ok, true);
    assert.equal(parseTurnResult(raw).ok, false);
  });

  it("names the shot positions when an insert's at is a guess (issue 3084)", () => {
    const example = WORLD_CHAT_SHAPE_EXAMPLES.worldActions["production-scene-command"];
    assert.equal(parseTurnResult(turn({ actions: [example] }), true).ok, true, "the example is an insert that parses");
    const { command: _command, ...action } = example;
    for (const at of [{ kind: "end" }, { index: 1 }]) {
      const guessed = [{ ...action, commands: [{ kind: "insert-shot", at, shot: { title: "The bell", description: "The bell swings." } }] }];
      const parsed = parseTurnResult(turn({ actions: guessed as unknown as WorldChatTurnResult["actions"] }), true);
      assert.equal(parsed.ok, false);
      // "matches none of the allowed shapes" was the whole line, and Arke's next guess failed too.
      if (!parsed.ok) assert.match(correctiveMessage(parsed.problems),
        /actions\.0\.commands\.0\.at must be \{"atStart":true\}, \{"after":shotId\} or \{"before":shotId\}.*There is no end or index/);
    }
  });

  it("repairs a script replacement paired with a conflicting scene card before presenting either (#3829)", () => {
    const script = WORLD_CHAT_SHAPE_EXAMPLES.worldActions["production-scene"];
    const base = WORLD_CHAT_SHAPE_EXAMPLES.worldActions["production-scene-command"];
    const cast = { ...base, command: { kind: "edit-scene" as const, cast: { "bray-half-hitch": {} } } };
    for (const actions of [[script, cast], [cast, script], [script, base]]) {
      const result = parseTurnResult(turn({ actions }), true);
      assert.equal(result.ok, false);
      if (!result.ok) assert.match(correctiveMessage(result.problems), /replace-script.*production-scene-command.*set-beat-line/);
    }
    for (const other of [{ ...cast, sceneId: "sc_05" }, { ...cast, productionId: "other" }]) {
      assert.equal(parseTurnResult(turn({ actions: [script, other] }), true).ok, true);
    }
  });

  it("rejects an oversized merged scene batch before turn completion", () => {
    const { command: _command, ...action } = WORLD_CHAT_SHAPE_EXAMPLES.worldActions["production-scene-command"];
    const raw = turn({ actions: [{ ...action, commands: Array.from({ length: 24 }, () => ({ kind: "edit-scene" as const, title: "The bell" })) },
      { ...action, command: { kind: "edit-scene", title: "The tide" } }] });
    const result = parseTurnResult(raw, true);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.problems.some(problem => /at most 24 commands/.test(problem.safeMessage)));
  });

  it("tells a spine sent at revision 0 that the first spine is created with null (issue 3081)", () => {
    const action = WORLD_CHAT_SHAPE_EXAMPLES.worldActions["audio-spine-command"];
    assert.equal(action.baseRevision, null, "the example is the create nothing else teaches");
    assert.equal(parseTurnResult(turn({ actions: [action] }), true).ok, true);
    const parsed = parseTurnResult(turn({ actions: [{ ...action, baseRevision: 0 }] }), true);
    assert.equal(parsed.ok, false);
    // "needs at least 1" was the line before, and Arke sent 1, which the authority refuses.
    if (!parsed.ok) assert.match(correctiveMessage(parsed.problems), /actions\.0\.baseRevision: use null to create the first spine/);
  });

  it("rejects execution-blocked generation before it can become a dead card", () => {
    for (const kind of ["voice-audition"] as const) {
      const action = WORLD_CHAT_SHAPE_EXAMPLES.worldActions[kind];
      const parsed = parseTurnResult(turn({ actions: [action] }));
      assert.equal(parsed.ok, false, kind);
      if (!parsed.ok) assert.ok(parsed.problems.some((problem) => /coordinator-owned.*quote/i.test(problem.safeMessage)), "the corrective response names the missing quote");
      assert.ok(WorldChatPreparedActionSchema.safeParse({ kind: `world-chat-${kind}`, worldId: "01J8F3K2QW9VZX4N7M0RTYB6HC", action }).success, "persisted blocked cards remain readable");
    }
  });

  it("refuses a message that is not JSON", () => {
    const parsed = parseTurnResult("I've noted that for you!");
    assert.equal(parsed.ok, false);
    assert.equal(parsed.ok === false && parsed.problems[0]!.code, "not-json");
    assert.match(parsed.ok === false ? parsed.problems[0]!.safeMessage : "", /It held no JSON object/);
  });

  // Told only "not valid JSON", a model sent back the same answer twice, one bracket wrong in its
  // last line each time (issue 3223). The retry now says where, in the model's own counting.
  it("says where a nearly whole result broke, so the retry can mend that one place", () => {
    // One brace too many inside the last action, as the two failed answers had it.
    const text = `Here it is:\n{"reply":"The car park is red earth under one floodlight.","actions":[{"kind":"sheet","change":{"sections":[{"heading":"Look"}]}}},"checkReceiptIds":[]}]}`;
    const parsed = parseTurnResult(text);
    const message = parsed.ok ? "" : parsed.problems[0]!.safeMessage;
    const position = text.indexOf(`},"checkReceiptIds"`);
    assert.match(message, new RegExp(`It broke at character ${position} of ${text.length} \\(Expected ',' or '\\]' after array element\\)`), message);
    assert.ok(message.includes(`just after: …${text.slice(position - 80, position)}`), message);
    assert.match(message, /every \{ and \[ closed exactly once/);
  });

  it("reads a result wrapped in a markdown fence or a line of prose (issue 1403)", () => {
    const result = turn({ reply: "Maren is a tide-caller." });
    for (const wrapped of [
      "```json\n" + result + "\n```",
      "```\n" + result + "\n```",
      "Here is the result:\n" + result,
      result + "\n\nLet me know if you want more.",
      "﻿" + result,
    ]) {
      const parsed = parseTurnResult(wrapped);
      assert.equal(parsed.ok, true, wrapped.slice(0, 20));
      assert.equal(parsed.ok && parsed.value.reply, "Maren is a tide-caller.");
    }
  });

  it("finds the object's own end past braces inside its strings", () => {
    const parsed = parseTurnResult(`Sure. ${turn({ reply: "She said {not a brace} and \"}\" too." })} Done {`);
    assert.equal(parsed.ok && parsed.value.reply, "She said {not a brace} and \"}\" too.");
  });

  it("still refuses prose with no object in it, fenced or not", () => {
    for (const prose of ["```\nI've noted that for you!\n```", "Noted — see {the ledger}."]) {
      const parsed = parseTurnResult(prose);
      assert.equal(parsed.ok === false && parsed.problems[0]!.code, "not-json", prose);
    }
  });

  it("shows the plan written before a fenced result whose reply is empty (issue 3082)", async () => {
    // The answer as it came back from a scene's Builder Chat: the storyboard and a question for
    // the author as prose, then the notes in a fenced object with an empty reply. The bubble was
    // blank and the question was lost.
    const input = await baseInput();
    const prose = [
      "Four shots, cut on the bars of the song.",
      "1. Wide on the lagoon as the intro opens (0:00–0:04). The Lady stays wide here so the place reads before she does.\n2. Closer as the first line lands (0:04–0:08).",
      "3. and 4. Her turn to the water, then the reflection (0:08–0:16).",
      "Shall shots 3 and 4 be one take, or two?",
    ].join("\n\n");
    const result = {
      reply: "",
      candidateOperations: [{ op: "create", temporaryId: "t1", candidate: { ...canonCreateDraft(input.message), settledness: "tentative" } }],
      groupOperations: [],
    };
    const outcome = validateTurnResult({ ...input, raw: `${prose}\n\n\`\`\`json\n${JSON.stringify(result, null, 2)}\n\`\`\`` });
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.turn.reply, prose, "the prose, trimmed, without the fence");
    assert.equal(outcome.turn.candidates.length, 1, "the notes land beside it as before");
  });

  it("takes prose from either side of the object only when its own reply is empty", () => {
    const after = parseTurnResult(`Here is the plan.\n${turn({ reply: "  " })}\n\nShall I go on?`);
    assert.equal(after.ok && after.value.reply, "Here is the plan.\n\nShall I go on?");
    const own = parseTurnResult(`Here is the plan.\n${turn({ reply: "Four shots." })}\n\nShall I go on?`);
    assert.equal(own.ok && own.value.reply, "Four shots.", "a reply of its own is never replaced");
    for (const bare of [turn({ reply: "" }), "```json\n" + turn({ reply: "" }) + "\n```"]) {
      const parsed = parseTurnResult(bare);
      assert.equal(parsed.ok && parsed.value.reply, "", "no prose, nothing to show");
    }
  });

  it("cuts prose longer than a reply at the bound rather than refusing the result", () => {
    const parsed = parseTurnResult(`${"word ".repeat(TURN_RESULT_BOUNDS.reply)}\n${turn({ reply: "" })}`);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.ok && parsed.value.reply.length, TURN_RESULT_BOUNDS.reply);
  });

  it("refuses unrecognised fields rather than ignoring them", () => {
    const parsed = parseTurnResult(
      JSON.stringify({ reply: "hi", candidateOperations: [], groupOperations: [], extra: true }),
    );
    assert.equal(parsed.ok, false);
  });

  it("directs misplaced executable kinds to actions without rewriting the result (#1924)", () => {
    const draft = { classification: "production-chapter", title: "Chapter plan", rationale: "Requested plan", settledness: "settled", evidence: [], checkReceiptIds: [] };
    for (const operation of [
      { op: "create", temporaryId: "t1", candidate: draft },
      { op: "split", candidateId: newId("cand"), expectedRevision: 1, replacements: [draft, draft] },
    ]) {
      const parsed = parseTurnResult(JSON.stringify({ reply: "Plan prepared", candidateOperations: [operation], groupOperations: [] }), true);
      assert.equal(parsed.ok, false, "wrong placement is still rejected");
      if (!parsed.ok) {
        const correction = correctiveMessage(parsed.problems);
        assert.match(correction, /production-chapter is an action kind/);
        assert.match(correction, /actions with kind/);
        assert.match(correction, /describe_action/);
        assert.match(correction, /Keep the requested change/);
        assert.ok(parsed.problems.every(p => p.safeMessage.length <= 300));
      }
    }
    const corrected = parseTurnResult(turn({ actions: [WORLD_CHAT_SHAPE_EXAMPLES.worldActions["production-chapter"]] }), true);
    assert.ok(corrected.ok, "the same operation uses its existing typed action schema");
    const unknown = parseTurnResult(JSON.stringify({ reply: "Plan prepared", candidateOperations: [{ op: "create", temporaryId: "t1", candidate: { ...draft, classification: "untrusted source text" } }], groupOperations: [] }), true);
    assert.equal(unknown.ok, false);
    if (!unknown.ok) {
      assert.match(correctiveMessage(unknown.problems), /must be one of/);
      assert.ok(!correctiveMessage(unknown.problems).includes("untrusted source text"));
    }
  });

  it("does not redirect misplaced kinds to actions in restricted turns (#1924 review)", async () => {
    const raw = JSON.stringify({ reply: "Plan prepared", candidateOperations: [{
      op: "create", temporaryId: "t1", candidate: { classification: "production-chapter" },
    }], groupOperations: [] });
    const input = await baseInput({ raw });
    for (const scope of [{ draftOnly: true }, { revise: "required" as const }, { revise: "only" as const }]) {
      const result = validateTurnResult({ ...input, ...scope });
      assert.equal(result.ok, false);
      if (!result.ok) assert.doesNotMatch(correctiveMessage(result.problems), /Put it in actions/);
    }
  });

  it("does not redirect execution-blocked kinds to actions (#1924 review)", () => {
    const parsed = parseTurnResult(JSON.stringify({ reply: "Prepared", candidateOperations: [{
      op: "create", temporaryId: "t1", candidate: { classification: "voice-audition" },
    }], groupOperations: [] }));
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.doesNotMatch(correctiveMessage(parsed.problems), /Put it in actions/);
  });

  it("refuses more operations than one turn may carry", () => {
    const op = {
      op: "create",
      temporaryId: "t",
      candidate: { classification: "undecided", title: "t", rationale: "", settledness: "tentative", evidence: [], checkReceiptIds: [], draft: { question: "?", plausibleActions: [], possibleTargets: [] } },
    };
    const parsed = parseTurnResult(
      JSON.stringify({ reply: "hi", candidateOperations: Array.from({ length: 13 }, () => op), groupOperations: [] }),
    );
    assert.equal(parsed.ok, false);
  });

  it("retains a full chapter reply beyond the display part without requesting a shorter rewrite (#1927)", () => {
    const reply = "She lays her hand on his arm. ".repeat(1_000);
    const action = { kind: "production-chapter", productionId: "the-ledger-of-nights", change: { operation: "edit", chapterId: "warning-slip", changes: { body: reply } }, checkReceiptIds: [newId("check")] };
    const parsed = parseTurnResult(JSON.stringify({ reply, candidateOperations: [], groupOperations: [], actions: [action] }));
    assert.ok(parsed.ok);
    assert.equal(parsed.value.reply, reply);
    assert.deepEqual(parsed.value.actions, [action], "the complete chapter proposal survives with the reply");
    const invalid = parseTurnResult(JSON.stringify({ reply, candidateOperations: [{ op: "invalid" }], groupOperations: [] }));
    assert.equal(invalid.ok, false, "long prose never licenses partial salvage of an invalid result");
  });

  it("keeps a hard retention bound beyond normal chapter lengths", () => {
    const reply = "She lays her hand on his arm. ".repeat(8_000);
    const parsed = parseTurnResult(JSON.stringify({ reply, candidateOperations: [], groupOperations: [] }));
    assert.equal(parsed.ok, false);
    const tooLong = parsed.ok === false ? parsed.problems.find((p) => p.code === "reply-too-long") : undefined;
    assert.ok(tooLong, "the length gets its own code, not the generic schema one");
    assert.match(tooLong.safeMessage, new RegExp(`this one was ${reply.length}`));
    assert.match(tooLong.safeMessage, /under 25000 words/);
    assert.ok(!tooLong.safeMessage.includes("hand on his arm"), "the reply's words are not echoed back");
    assert.match(correctiveMessage(parsed.ok === false ? parsed.problems : []), /under 25000 words/);
    assert.match(personLine(parsed.ok === false ? parsed.problems : []), /ran longer than one reply can be/);
  });

  it("passes preparation's own reason to the retry and the person (2026-10-07)", () => {
    const stale = preparationProblem(new Error("The complete chapters read is no longer current."));
    assert.equal(stale.code, "action-preparation");
    assert.match(stale.safeMessage, /could not be prepared: The complete chapters read is no longer current\. If a read is missing/);
    assert.match(correctiveMessage([stale]), /read it again and return the complete result with the change/);
    assert.equal(personLine([stale]), "The requested change could not be prepared: The complete chapters read is no longer current");
    const shape = z.object({ title: z.string().max(3) }).safeParse({ title: "The seventh bell" });
    assert.ok(!shape.success);
    const refused = preparationProblem(shape.error);
    assert.match(refused.safeMessage, /title allows at most 3 characters/);
    assert.ok(!refused.safeMessage.includes("seventh bell"), "a refused value is not echoed");
    assert.match(preparationProblem("thrown string").safeMessage, /^The requested change could not be prepared\. If a read/);
  });

  it("tells the person a bookkeeping or citation refusal in plain words, the model the detail (issue 3112)", () => {
    // The two refusals a scene thread showed its author on 2026-11-15, word for word.
    const read = { code: "candidate-read-required", safeMessage: "Read the proposition with get_candidate at its current registry revision through complete=true before replacing it. Preserve unchanged authored fields, evidence and groups." };
    const quote = { code: "world-quote-not-found", safeMessage: "A quotation was not found in the entity it cites." };
    assert.equal(personLine([read]), "it did not line up with the conversation as it stands");
    assert.equal(personLine([quote]), "it cited something it could not point to");
    assert.equal(personLine([read, quote, read]), "it did not line up with the conversation as it stands · it cited something it could not point to");
    assert.match(correctiveMessage([read]), /get_candidate/, "the model still gets what to do");
    assert.doesNotMatch(personLine([read, quote]), /get_candidate|complete=true|proposition|entity/);
  });

  it("keeps the complete missing-read list in the bounded corrective prompt (#1911)", () => {
    const reason = ["chapters", "story", "sheets", "canon"].map(read =>
      `A production-chapter action requires the complete current ${read} read for the-ledger-of-nights.`).join(" ");
    assert.ok(reason.length > 300);
    const correction = correctiveMessage([preparationProblem(new Error(reason))]);
    for (const read of ["chapters", "story", "sheets", "canon"]) assert.ok(correction.includes(`${read} read`));
    assert.match(correction, /read it again and return the complete result/);
    assert.ok(correctiveMessage(Array.from({ length: 20 }, () => preparationProblem(new Error("x".repeat(20_000))))).length <= 4_000);
  });

  it("names the fields at fault without echoing their values", () => {
    const parsed = parseTurnResult(JSON.stringify({ reply: 42, candidateOperations: [], groupOperations: [] }));
    assert.equal(parsed.ok, false);
    const message = parsed.ok === false ? parsed.problems[0]!.safeMessage : "";
    assert.match(message, /reply/);
    assert.ok(!message.includes("42"), "the offending value is not echoed back");
  });
});

describe("accepting a turn", () => {
  it("creates a proposition the coordinator owns the identity of", async () => {
    const input = await baseInput();
    const outcome = validateTurnResult({
      ...input,
      raw: turn({
        reply: "Noted her aunt.",
        candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }],
      }),
    });

    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    const candidate = outcome.turn.candidates[0]!;
    assert.match(candidate.id, /^cand_/, "the coordinator issued the id, not the model");
    assert.equal(candidate.revision, 1);
    assert.equal(candidate.status, "live");
    assert.deepEqual(candidate.sourceMessageIds, [input.message.id]);
    assert.equal(candidate.checks.state, "complete", "checks come from the coordinator's plan");
  });

  it("applies a correction as a new snapshot of the same proposition", async () => {
    const first = await baseInput();
    const created = validateTurnResult({
      ...first,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(first.message) }] }),
    });
    assert.ok(created.ok);
    const existing = created.turn.candidates[0]!;

    const corrected = canonCreateDraft(first.message);
    corrected.draft = { ...corrected.draft, statement: "Maren Kest was raised by her great-aunt." } as never;

    const outcome = validateTurnResult({
      ...(await baseInput({ conversationId: existing.conversationId, messages: [first.message], existing: [existing], receiptsThisRun: [draftRead(existing)] })),
      raw: turn({
        candidateOperations: [
          { op: "update", candidateId: existing.id, expectedRevision: 1, candidate: corrected },
        ],
      }),
    });

    assert.ok(outcome.ok);
    const updated = outcome.turn.candidates[0]!;
    assert.equal(updated.id, existing.id, "the same proposition, corrected");
    assert.equal(updated.revision, 2);
    assert.equal(updated.createdAt, existing.createdAt, "and it keeps when it first appeared");
  });

  it("treats a re-proposed idea as the same proposition, not a second card", async () => {
    const input = await baseInput();
    const created = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }] }),
    });
    assert.ok(created.ok);
    const existing = created.turn.candidates[0]!;

    const outcome = validateTurnResult({
      ...(await baseInput({ conversationId: existing.conversationId, messages: [input.message], existing: [existing], receiptsThisRun: [draftRead(existing)] })),
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t2", candidate: canonCreateDraft(input.message) }] }),
    });

    assert.ok(outcome.ok);
    assert.equal(outcome.turn.candidates.length, 1);
    assert.equal(outcome.turn.candidates[0]!.id, existing.id);
    assert.equal(outcome.turn.candidates[0]!.revision, 2, "it updated rather than duplicated");
  });

  it("keeps media for different shots as different propositions", async () => {
    const input = await baseInput();
    const first = mediaDraft(input.message, {
      kind: "shot",
      productionId: "saltlight",
      sceneId: "sc_04",
      shotId: "sh_12",
    });
    const created = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: first }] }),
    });
    assert.ok(created.ok);
    const second = mediaDraft(input.message, {
      kind: "shot",
      productionId: "saltlight",
      sceneId: "sc_04",
      shotId: "sh_13",
    });
    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], existing: created.turn.candidates })),
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t2", candidate: second }] }),
    });
    assert.ok(outcome.ok);
    const existing = created.turn.candidates[0]!;
    const added = outcome.turn.candidates[0]!;
    assert.notEqual(added.id, existing.id, "the second shot receives its own proposition");
    assert.notEqual(structuralKey(added), structuralKey(existing));
  });
});

describe("rejecting a turn", () => {
  it("identifies each bad quotation without returning source text, and preserves the independent work (#1912)", async () => {
    const input = await baseInput();
    const good = canonCreateDraft(input.message);
    const bad = canonCreateDraft(input.message);
    bad.evidence = [{ kind: "message", messageId: input.message.id, quote: "private invented quotation", start: 0, end: 26, purpose: "intent" }];
    const operations = [good, bad, bad].map((candidate, i) => ({ op: "create" as const, temporaryId: `t${i}`, candidate }));
    const refused = validateTurnResult({ ...input, raw: turn({ candidateOperations: operations }) });
    assert.equal(refused.ok, false);
    if (refused.ok) return;
    assert.deepEqual(refused.problems.map(p => p.path), ["candidateOperations.1.candidate.evidence.0", "candidateOperations.2.candidate.evidence.0"]);
    const correction = correctiveMessage(refused.problems);
    for (const path of refused.problems.map(p => p.path!)) assert.ok(correction.includes(path));
    assert.match(correction, /Keep valid independent records/);
    assert.match(correction, /Never split an atomic group/);
    assert.match(correction, /copy an exact quotation/);
    assert.doesNotMatch(correction, /private invented quotation|Her aunt/);
    assert.doesNotMatch(personLine(refused.problems), /candidateOperations/);
    const repaired = validateTurnResult({ ...input, raw: turn({ candidateOperations: operations.map(op => ({ ...op, candidate: good })) }) });
    assert.ok(repaired.ok);
    assert.equal(repaired.turn.candidates.length, 3);
  });

  it("gives the link shape instead of a union error, and still refuses malformed links (#1912)", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message);
    const raw = (links: unknown[]) => JSON.stringify({ reply: "Noted.", candidateOperations: [{ op: "create", temporaryId: "t1", candidate: { ...draft, draft: { ...draft.draft, links } } }], groupOperations: [] });
    const refused = parseTurnResult(raw(["private location name"]));
    assert.equal(refused.ok, false);
    if (refused.ok) return;
    const correction = correctiveMessage(refused.problems);
    assert.match(correction, /candidateOperations.0.candidate.draft.links.0 must be a typed link/);
    assert.match(correction, /kind:"sheet",sheetId/);
    assert.doesNotMatch(correction, /private location name/);
    assert.ok(parseTurnResult(raw([{ kind: "sheet", sheetId: "maren-kest" }])).ok);
  });

  it("rejects everything when one piece of evidence does not verify", async () => {
    const input = await baseInput();
    const good = canonCreateDraft(input.message);
    const bad = canonCreateDraft(input.message);
    bad.evidence = [
      { kind: "message", messageId: input.message.id, quote: "she never mentioned an aunt", start: 0, end: 26, purpose: "intent" },
    ];

    const outcome = validateTurnResult({
      ...input,
      raw: turn({
        reply: "I noted both.",
        candidateOperations: [
          { op: "create", temporaryId: "t1", candidate: good },
          { op: "create", temporaryId: "t2", candidate: bad },
        ],
      }),
    });

    assert.equal(outcome.ok, false, "a reply that refers to propositions which did not persist is the thing to avoid");
    if (outcome.ok) return;
    assert.ok(outcome.problems.some((p) => p.code === "message-span-mismatch"));
  });

  it("rejects evidence citing a message that is not in the conversation", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message);
    draft.evidence = [
      { kind: "message", messageId: newId("msg") as MessageId, quote: "anything", start: 0, end: 8, purpose: "intent" },
    ];
    const outcome = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((p) => p.code === "message-missing"));
  });

  it("requires a proposition to say what it is based on", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message);
    draft.evidence = [];
    const outcome = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((p) => p.code === "no-evidence"));
  });

  it("refuses a check the model did not actually make this turn", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message);
    draft.checkReceiptIds = [newId("check") as WorldChatCheckReceipt["id"]];
    const outcome = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((p) => p.code === "foreign-receipt"));
  });

  it("stores only cited final-page target receipts as whole-target evidence", async () => {
    const input = await baseInput();
    const complete: WorldChatCheckReceipt = {
      id: newId("check"),
      runId: newId("run"),
      tool: "target-read",
      status: "complete",
      consulted: [],
      target: { requirement: "scenes", id: "saltlight:sc_04:script" },
      observedRevisionOrDigest: `v1:sha256:${"a".repeat(64)}`,
      complete: true,
      nextCursor: null,
      at: AT,
    };
    const partial: WorldChatCheckReceipt = {
      ...complete,
      id: newId("check"),
      complete: false,
      nextCursor: "more-pages",
    };
    const draft = canonCreateDraft(input.message);
    draft.checkReceiptIds = [partial.id, complete.id];
    const outcome = validateTurnResult({
      ...input,
      receiptsThisRun: [partial, complete],
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });

    assert.ok(outcome.ok);
    assert.deepEqual(outcome.turn.candidates[0]!.checks.targetReads, [{
      checkId: complete.id,
      target: complete.target,
      observedRevisionOrDigest: complete.observedRevisionOrDigest,
    }]);
  });

  it("refuses an operation based on an out-of-date proposition", async () => {
    const input = await baseInput();
    const created = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }] }),
    });
    assert.ok(created.ok);
    const existing = { ...created.turn.candidates[0]!, revision: 3 };

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], existing: [existing] })),
      raw: turn({
        candidateOperations: [
          { op: "update", candidateId: existing.id, expectedRevision: 1, candidate: canonCreateDraft(input.message) },
        ],
      }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((p) => p.code === "stale-revision"));
  });

  it("refuses to change a proposition already carried into a proposal", async () => {
    const input = await baseInput();
    const created = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }] }),
    });
    assert.ok(created.ok);
    const accepted: WorldChangeCandidate = { ...created.turn.candidates[0]!, status: "accepted" };

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], existing: [accepted] })),
      raw: turn({
        candidateOperations: [
          { op: "update", candidateId: accepted.id, expectedRevision: 1, candidate: canonCreateDraft(input.message) },
        ],
      }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) {
      assert.ok(outcome.problems.some((p) => p.code === "immutable-candidate" && p.path === "candidateOperations.0"));
      assert.match(correctiveMessage(outcome.problems), /fresh create operation/);
      assert.match(correctiveMessage(outcome.problems), /use sheet.edit if the sheet already exists/);
    }
    const fresh = validateTurnResult({ ...input, existing: [accepted], raw: turn({ candidateOperations: [
      { op: "create", temporaryId: "fresh", candidate: canonCreateDraft(input.message) },
    ] }) });
    assert.ok(fresh.ok);
    assert.notEqual(fresh.turn.candidates[0]!.id, accepted.id);
    assert.equal(accepted.revision, 1);
  });

  it("names every fault at once, because there is only one corrective turn", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message);
    draft.evidence = [];
    draft.checkReceiptIds = [newId("check") as WorldChatCheckReceipt["id"]];

    const outcome = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.ok(outcome.problems.length >= 2);
    const message = correctiveMessage(outcome.problems);
    assert.match(message, /Return the complete result again/);
    assert.ok(!message.includes(USER_TEXT), "the corrective turn carries no conversation content");
  });
});

describe("retraction and resurfacing", () => {
  it("still suppresses an image tombstone written before medium existed", async () => {
    const input = await baseInput();
    const draft: ModelCandidateDraft = {
      classification: "media.image-opportunity",
      title: "Maren at the bells",
      rationale: "The moment wants a still.",
      settledness: "tentative",
      evidence: intentEvidence(input.message, "the bells only ring at slack water"),
      checkReceiptIds: [],
      draft: {
        medium: "image",
        target: { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
        purpose: "character-look",
        brief: "maren at the bells",
        reason: "the moment wants a still",
        dependencies: [],
      },
    };
    const legacyDigest = contentHash({
      key: "media.image-opportunity|sheet:maren-kest|character-look",
      draft: {
        brief: "maren at the bells",
        dependencies: [],
        purpose: "character-look",
        reason: "the moment wants a still",
        target: { kind: "sheet", sheetId: "maren-kest", sheetKind: "character" },
      },
      settledness: "tentative",
    });
    const tombstone: CandidateTombstone = {
      candidateId: newId("cand") as CandidateId,
      revision: 1,
      structuralKey: "media.image-opportunity|sheet:maren-kest|character-look",
      payloadDigest: legacyDigest,
      retractedByMessageId: input.message.id,
      at: AT,
    };
    assert.equal(payloadDigest(draft), legacyDigest, "the new parser preserves the old image digest");
    assert.equal(suppressedByTombstone(draft, [tombstone]), tombstone);
  });

  it("withdraws a proposition and remembers the claim", async () => {
    const input = await baseInput();
    const created = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }] }),
    });
    assert.ok(created.ok);
    const existing = created.turn.candidates[0]!;

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], existing: [existing] })),
      raw: turn({
        candidateOperations: [
          { op: "withdraw", candidateId: existing.id, expectedRevision: 1, reason: "the user said to forget it" },
        ],
      }),
    });

    assert.ok(outcome.ok);
    assert.equal(outcome.turn.candidates[0]!.status, "withdrawn");
    const tombstone = outcome.turn.tombstones[0]!;
    assert.equal(tombstone.candidateId, existing.id);
    assert.equal(tombstone.retractedByMessageId, input.message.id);
    assert.equal(tombstone.structuralKey, structuralKey(existing));
  });

  it("does not let the same idea come back next turn just because it is still in context", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message);
    const tombstone: CandidateTombstone = {
      candidateId: newId("cand") as CandidateId,
      revision: 1,
      structuralKey: structuralKey(draft),
      payloadDigest: payloadDigest(draft),
      retractedByMessageId: input.message.id,
      at: AT,
    };

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], tombstones: [tombstone] })),
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });

    assert.ok(outcome.ok);
    assert.deepEqual(outcome.turn.candidates, [], "'forget that' does not mean 'until the next message'");
  });

  it("lets it back when the user materially changes it", async () => {
    const input = await baseInput();
    const original = canonCreateDraft(input.message);
    const tombstone: CandidateTombstone = {
      candidateId: newId("cand") as CandidateId,
      revision: 1,
      structuralKey: structuralKey(original),
      payloadDigest: payloadDigest(original),
      retractedByMessageId: input.message.id,
      at: AT,
    };

    const changed = canonCreateDraft(input.message);
    changed.draft = { ...changed.draft, statement: "Maren Kest was raised by the Ebb Council." } as never;

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], tombstones: [tombstone] })),
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: changed }] }),
    });

    assert.ok(outcome.ok);
    assert.equal(outcome.turn.candidates.length, 1, "a different claim is not the retracted one");
  });

  it("ignores capitalisation and spacing when deciding whether it is the same claim", async () => {
    const input = await baseInput();
    const original = canonCreateDraft(input.message);
    const tombstone: CandidateTombstone = {
      candidateId: newId("cand") as CandidateId,
      revision: 1,
      structuralKey: structuralKey(original),
      payloadDigest: payloadDigest(original),
      retractedByMessageId: input.message.id,
      at: AT,
    };

    const reworded = canonCreateDraft(input.message);
    reworded.draft = { ...reworded.draft, statement: "  MAREN KEST   was raised by her aunt.  " } as never;

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], tombstones: [tombstone] })),
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: reworded }] }),
    });

    assert.ok(outcome.ok);
    assert.deepEqual(outcome.turn.candidates, [], "a re-render is not a change of mind");
  });
});

describe("splitting a proposition", () => {
  it("supersedes the original and records where the pieces came from", async () => {
    const input = await baseInput();
    const created = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }] }),
    });
    assert.ok(created.ok);
    const existing = created.turn.candidates[0]!;

    const bells = canonCreateDraft(input.message, "the bells only ring at slack water");
    const outcome = validateTurnResult({
      ...(await baseInput({ conversationId: existing.conversationId, messages: [input.message], existing: [existing], receiptsThisRun: [draftRead(existing)] })),
      raw: turn({
        candidateOperations: [
          {
            op: "split",
            candidateId: existing.id,
            expectedRevision: 1,
            replacements: [canonCreateDraft(input.message), bells],
          },
        ],
      }),
    });

    assert.ok(outcome.ok);
    const superseded = outcome.turn.candidates.find((c) => c.id === existing.id)!;
    assert.equal(superseded.status, "superseded");
    const pieces = outcome.turn.candidates.filter((c) => c.id !== existing.id);
    assert.equal(pieces.length, 2);
    for (const piece of pieces) assert.equal(piece.splitFrom, existing.id);
  });
});

describe("groups", () => {
  it("builds a group the coordinator has validated every member of", async () => {
    const input = await baseInput();
    const bells = canonCreateDraft(input.message, "the bells only ring at slack water");
    bells.draft = { ...bells.draft, title: "The bells at slack water" } as never;

    const outcome = validateTurnResult({
      ...input,
      raw: turn({
        candidateOperations: [
          { op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) },
          { op: "create", temporaryId: "t2", candidate: bells },
        ],
        groupOperations: [
          {
            op: "create",
            temporaryId: "g1",
            title: "Maren's household",
            rationale: "These only make sense together.",
            members: [{ temporaryId: "t1" }, { temporaryId: "t2" }],
          },
        ],
      }),
    });

    assert.ok(outcome.ok);
    const group = outcome.turn.groups[0]!;
    assert.match(group.id, /^grp_/);
    assert.equal(group.atomic, true);
    assert.equal(group.members.length, 2);
    for (const member of group.members) {
      const bound: WorldChangeCandidate | undefined = outcome.turn.candidates.find((c) => c.id === member.candidateId);
      assert.ok(bound);
      assert.equal(bound.groupId, group.id, "the candidate snapshot binds the atomic membership");
    }
  });

  it("versions an existing proposition when new atomic membership is bound", async () => {
    const input = await baseInput();
    const first = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "old", candidate: canonCreateDraft(input.message) }] }),
    });
    assert.ok(first.ok);
    const existing = first.turn.candidates[0]!;
    const bells = canonCreateDraft(input.message, "the bells only ring at slack water");
    bells.draft = { ...bells.draft, title: "The bells at slack water" } as never;

    const outcome = validateTurnResult({
      ...(await baseInput({ messages: [input.message], existing: [existing] })),
      raw: turn({
        candidateOperations: [{ op: "create", temporaryId: "new", candidate: bells }],
        groupOperations: [{
          op: "create",
          temporaryId: "group",
          title: "Maren's household",
          rationale: "These only make sense together.",
          members: [{ candidateId: existing.id, revision: existing.revision }, { temporaryId: "new" }],
        }],
      }),
    });

    assert.ok(outcome.ok);
    const group = outcome.turn.groups[0]!;
    const rebound = outcome.turn.candidates.find((candidate) => candidate.id === existing.id)!;
    assert.equal(rebound.revision, existing.revision + 1);
    assert.equal(rebound.groupId, group.id);
    assert.equal(group.members.find((member) => member.candidateId === existing.id)!.revision, rebound.revision);
  });

  it("refuses a group naming a proposition that does not exist", async () => {
    const input = await baseInput();
    const outcome = validateTurnResult({
      ...input,
      raw: turn({
        candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }],
        groupOperations: [
          {
            op: "create",
            temporaryId: "g1",
            title: "Group",
            rationale: "",
            members: [{ temporaryId: "t1" }, { temporaryId: "nope" }],
          },
        ],
      }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((p) => p.code === "unknown-group-member"));
  });
});

describe("same-turn entity references", () => {
  it("resolves a grouped temporary reference even when it points at a later create", async () => {
    const input = await baseInput();
    const first = canonCreateDraft(input.message) as Extract<ModelCandidateDraft, { classification: "canon.create" }>;
    first.draft.links = [{ kind: "pending-entity", ref: { temporaryId: "t2" } }] as never;
    const second = canonCreateDraft(input.message, "the bells only ring at slack water") as Extract<ModelCandidateDraft, { classification: "canon.create" }>;
    second.title = "The bells ring at slack water";
    second.draft = { ...second.draft, title: "Slack-water bells", statement: "The bells ring only at slack water." };

    const outcome = validateTurnResult({
      ...input,
      raw: turn({
        candidateOperations: [
          { op: "create", temporaryId: "t1", candidate: first },
          { op: "create", temporaryId: "t2", candidate: second },
        ],
        groupOperations: [{
          op: "create",
          temporaryId: "g1",
          title: "The answering bells",
          rationale: "The first cites the second.",
          members: [{ temporaryId: "t1" }, { temporaryId: "t2" }],
        }],
      }),
    });

    assert.ok(outcome.ok);
    const linked = outcome.turn.candidates.find((candidate) => candidate.title === first.title)!;
    const target = outcome.turn.candidates.find((candidate) => candidate.title === second.title)!;
    assert.deepEqual((linked.draft as { links: unknown[] }).links, [
      { kind: "pending-entity", ref: { candidateId: target.id, revision: target.revision } },
    ]);
  });

  it("refuses a temporary reference that is not in one atomic group", async () => {
    const input = await baseInput();
    const first = canonCreateDraft(input.message) as Extract<ModelCandidateDraft, { classification: "canon.create" }>;
    first.draft.links = [{ kind: "pending-entity", ref: { temporaryId: "t2" } }] as never;
    const second = canonCreateDraft(input.message, "the bells only ring at slack water");
    second.title = "The bells ring at slack water";

    const outcome = validateTurnResult({
      ...input,
      raw: turn({
        candidateOperations: [
          { op: "create", temporaryId: "t1", candidate: first },
          { op: "create", temporaryId: "t2", candidate: second },
        ],
      }),
    });

    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((entry) => entry.code === "unbound-pending-reference"));
  });

  it("refuses a temporary reference with no create", async () => {
    const input = await baseInput();
    const draft = canonCreateDraft(input.message) as Extract<ModelCandidateDraft, { classification: "canon.create" }>;
    draft.draft.links = [{ kind: "pending-entity", ref: { temporaryId: "missing" } }] as never;
    const outcome = validateTurnResult({
      ...input,
      raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: draft }] }),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.ok(outcome.problems.some((entry) => entry.code === "unknown-temporary-reference"));
  });
});

describe("a question asked for its answer (issue 1295)", () => {
  it("names the one fault — something came back but the reply — before any action's shape", async () => {
    const input = await baseInput({ replyOnly: true });
    // What Gemma 4 12B returned to "What does this chapter draw on?": an action in no known shape.
    const outcome = validateTurnResult({ ...input, raw: JSON.stringify({ reply: "It draws on the ledger.", actions: [{ op: "edit", chapterId: "untitled", changes: [] }] }) });
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.deepEqual(outcome.problems.map((p) => p.code), ["reply-only"], "not the action's shape: the model was told to fix what it should drop");
    assert.match(outcome.problems[0]!.safeMessage, /reply only.*every list empty/);
  });

  it("sees the invented action through a fence too (issue 1403)", async () => {
    const input = await baseInput({ replyOnly: true });
    const fenced = "```json\n" + JSON.stringify({ reply: "It draws on the ledger.", actions: [{ op: "edit" }] }) + "\n```";
    const outcome = validateTurnResult({ ...input, raw: fenced });
    assert.equal(outcome.ok === false && outcome.problems[0]!.code, "reply-only");
  });

  it("accepts the reply alone, and holds an open ask to the shape as before", async () => {
    const input = await baseInput({ replyOnly: true });
    assert.equal(validateTurnResult({ ...input, raw: turn({ reply: "It draws on the ledger and the stairwell." }) }).ok, true);
    const open = validateTurnResult({ ...(await baseInput()), raw: JSON.stringify({ reply: "x", actions: [{ op: "edit" }] }) });
    assert.equal(open.ok, false);
    if (!open.ok) assert.ok(open.problems.every((p) => p.code === "schema"));
  });

  it("holds the page's rewrite to a revision on its first answer, and not after (issue 1827)", async () => {
    // What GPT-5.4 returned to the selection menu's Tighten: the new wording in the reply, nothing staged.
    const prose = turn({ reply: "Best clean option: “The first time it happened, Ade was driving on the Ibadan expressway.”" });
    const first = validateTurnResult({ ...(await baseInput({ productionThread: true, revise: "required" })), raw: prose });
    assert.equal(first.ok, false);
    if (!first.ok) {
      assert.deepEqual(first.problems.map((p) => p.code), ["revise"]);
      assert.match(first.problems[0]!.safeMessage, /"find": the selected words exactly as quoted, "with": your revision, "paragraph": the paragraph the ask named/);
    }
    const revision = JSON.stringify({
      reply: "Cut the loose “it”.",
      candidateOperations: [],
      groupOperations: [],
      actions: [{ kind: "production-chapter", productionId: "saltlight", change: { operation: "edit", chapterId: "neap", changes: { passage: { find: "a", with: "b", paragraph: 2 } } }, checkReceiptIds: ["check_01J8F3K2QW9VZX4N7M0RTYB6H5"] }],
    });
    const revised = validateTurnResult({ ...(await baseInput({ productionThread: true, revise: "required" })), raw: revision });
    assert.ok(revised.ok || !revised.problems.some((p) => p.code === "revise"), "a revision answers it, whatever else is checked");
    // One revision, not two alternatives: the page tags only the first to arrive (codex on PR 1830).
    const twice = JSON.parse(revision) as { actions: unknown[] };
    twice.actions.push(twice.actions[0]);
    const two = validateTurnResult({ ...(await baseInput({ productionThread: true, revise: "required" })), raw: JSON.stringify(twice) });
    assert.equal(two.ok, false);
    if (!two.ok) assert.ok(two.problems.some((p) => p.code === "revise-only"), JSON.stringify(two.problems));
    // The corrective answer is free to say why it could not be revised…
    assert.equal(validateTurnResult({ ...(await baseInput({ productionThread: true, revise: "only" })), raw: prose }).ok, true);
    // …but stages nothing else, or the page would wait on a revision that is not coming (codex on PR 1830).
    const input = await baseInput({ productionThread: true, revise: "only" });
    const other = validateTurnResult({ ...input, raw: turn({ candidateOperations: [{ op: "create", temporaryId: "t1", candidate: canonCreateDraft(input.message) }] }) });
    assert.equal(other.ok, false);
    if (!other.ok) assert.ok(other.problems.some((p) => p.code === "revise-only"));
  });

  it("tells every corrective turn that a question needs no action at all", () => {
    assert.match(correctiveMessage([{ code: "schema", safeMessage: "actions.0.change is required: expected object" }]), /If the ask needs no change to the world, leave every action and candidate list empty/);
  });
});
