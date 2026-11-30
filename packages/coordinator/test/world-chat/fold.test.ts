import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { newId, type WorldChangeCandidate, type WorldChatStoredEvent, type WorldChatEventEnvelope } from "@arke-studio/contracts";
import { WorldChatStore } from "../../src/world-chat/store.js";
import { foldConversation, summarise } from "../../src/world-chat/fold.js";
import { preparationProblem } from "../../src/world-chat/turn-result.js";
import {
  checkpointPath,
  clearCheckpoint,
  readCheckpoint,
  writeCheckpoint,
} from "../../src/world-chat/checkpoint.js";
import { tempDir } from "../tmp.js";

/**
 * The fold turns a log into a workspace, and the checkpoint only ever makes that faster (#70
 * §7.2, §4.2). These lean on the invariants that would otherwise decay quietly: revisions moving
 * one at a time, a proposal resolving once, and an accelerator never being believed over the log.
 */

const AT = "2026-08-06T09:00:00Z";
const CV = newId("cv");

function turn(text: string, candidates: WorldChangeCandidate[] = []): WorldChatStoredEvent {
  const turnId = newId("turn");
  const runId = newId("run");
  const run = {
    id: runId,
    turnId,
    basedOnConversationSeq: 0,
    status: "completed" as const,
    adapter: "opencode",
    harnessCleanup: "not-required" as const,
    contextDigest: `sha256:${"a".repeat(64)}`,
    startedAt: AT,
    endedAt: AT,
  };
  return {
    type: "turn.completed",
    message: { id: newId("msg"), turnId, role: "studio", text, attachmentIds: [], createdAt: AT },
    run,
    receipts: [],
    candidates,
    groups: [],
    tombstones: [],
  };
}

function candidate(id: string, revision: number, title: string): WorldChangeCandidate {
  return {
    id,
    conversationId: CV,
    revision,
    status: "live",
    settledness: "settled",
    subject: { kind: "canon", entryId: "CANON-018" },
    title,
    rationale: "",
    sourceMessageIds: [],
    evidence: [],
    checks: {
      state: "complete",
      basedOnCanonRevision: 42,
      required: [],
      completed: [],
      consulted: [],
      likelyDuplicates: [],
      possibleAmendments: [],
      contradictionCandidates: [],
      explanation: "",
    },
    createdAt: AT,
    updatedAt: AT,
    classification: "canon.create",
    draft: { type: "rule", title, statement: "…", links: [] },
  } as WorldChangeCandidate;
}

async function store(): Promise<WorldChatStore> {
  const dir = await tempDir("arke-fold-");
  const s = new WorldChatStore(join(dir, CV));
  await s.create(CV, AT);
  return s;
}

describe("world chat fold", () => {
  it("deduplicates prepared byte receipts and bounds the checkpoint/snapshot window", () => {
    const events: WorldChatEventEnvelope[] = [];
    const append = (id: string) => {
      const seq = events.length + 1;
      events.push({ schemaVersion: 1, seq, eventId: newId("wce"), at: AT, event: { type: "image.receipt", receipt: {
        id: newId("check"), runId: newId("run"), tool: "view-image", status: "complete", consulted: [], at: AT,
        image: { id, label: id, sourceHash: `sha256:${"a".repeat(64)}`, renditionHash: `sha256:${"b".repeat(64)}`,
          width: 2, height: 2, posterOnly: false },
      } } });
    };
    for (let i = 0; i < 300; i++) append("same-image");
    assert.equal(foldConversation(CV, AT, events).view.imageReceipts!.length, 1);
    assert.equal(foldConversation(CV, AT, events).view.imageReceipts![0]!.id, (events.at(-1)!.event as Extract<WorldChatStoredEvent, { type: "image.receipt" }>).receipt.id);
    for (let i = 0; i < 300; i++) append(`image-${i}`);
    const receipts = foldConversation(CV, AT, events).view.imageReceipts!;
    assert.equal(receipts.length, 256); assert.equal(receipts[0]!.image!.id, "image-44");
    assert.equal(receipts.at(-1)!.image!.id, "image-299");
  });
  it("carries a paired agent's thread onto its row, and keeps only its latest reads in view (SPEC-067)", async () => {
    const s = await store();
    const agent = { clientId: "6f1f7c39-0b7e-4b6a-9a59-6a1c0c7e3a51", name: "Claude Code", kind: "claude-code" as const };
    await s.append({ type: "conversation.created", title: "Claude Code", entryContext: { kind: "world" }, agent }, { at: AT });
    const runId = newId("run");
    for (let i = 0; i < 300; i++) {
      await s.append({ type: "agent.receipt", client: { id: agent.clientId, name: agent.name }, runId,
        receipt: { id: newId("check"), runId, tool: "get-entry", status: "complete", consulted: [], at: AT, querySummary: `CANON-${i}` } }, { at: AT });
    }
    const { events } = await s.read();
    const { view, problems } = foldConversation(CV, AT, events);
    assert.deepEqual(problems, []);
    assert.deepEqual(view.agent, agent);
    assert.deepEqual(view.entryContext, { kind: "world" });
    assert.equal(view.agentReceipts!.length, 256);
    assert.equal(view.agentReceipts![0]!.receipt.querySummary, "CANON-44");
    assert.deepEqual(view.agentReceipts!.at(-1)!.client, { id: agent.clientId, name: "Claude Code" });
    assert.deepEqual(summarise(view).agent, agent);
    // Nothing an agent read is a reply's receipt, or a reason the thread cannot be deleted.
    assert.deepEqual(view.messages, []);
    assert.equal(view.deletionBlock, null);
    // A thread that is not an agent's says nothing about agents.
    const plain = await store();
    await plain.append({ type: "conversation.created", title: "The bells", entryContext: { kind: "world" } }, { at: AT });
    const folded = foldConversation(CV, AT, (await plain.read()).events).view;
    assert.equal("agent" in folded, false);
    assert.equal("agent" in summarise(folded), false);
  });

  // SPEC-067 R-25. The fold cannot say a grant is alive (that is memory's); it says which were
  // never closed in writing, and a checkpoint of that view reads back whole.
  it("keeps the grants with no ending on record, one a kind, and drops the ones that ended", async () => {
    const s = await store();
    const client = { id: "6f1f7c39-0b7e-4b6a-9a59-6a1c0c7e3a51", name: "Claude Code" };
    await s.append({ type: "conversation.created", title: client.name, entryContext: { kind: "world" }, agent: { clientId: client.id, name: client.name, kind: "claude-code" } }, { at: AT });
    const ids = ["01JZZZZZZZZZZZZZZZZZZZZZZA", "01JZZZZZZZZZZZZZZZZZZZZZZB", "01JZZZZZZZZZZZZZZZZZZZZZZC"];
    const grant = (grantId: string, actionKind: string) => s.append({ type: "agent.grant", client, grantId, actionKind, fromActionId: newId("act"), grantedAt: AT }, { at: AT });
    await grant(ids[0]!, "world-chat-bible-edit");
    await grant(ids[1]!, "world-chat-scene-edit");
    // After a restart the first was never closed in writing; a new one for its kind stands in its place.
    await grant(ids[2]!, "world-chat-bible-edit");
    const open = foldConversation(CV, AT, (await s.read()).events);
    assert.deepEqual(open.problems, []);
    assert.deepEqual(open.view.agentGrants!.map(one => [one.grantId, one.actionKind]), [[ids[1], "world-chat-scene-edit"], [ids[2], "world-chat-bible-edit"]]);
    await writeCheckpoint(s.dir, open.view);
    assert.deepEqual((await readCheckpoint(s.dir, open.view.seq)).checkpoint?.view.agentGrants, open.view.agentGrants);
    await s.append({ type: "agent.grant-ended", grantId: ids[1]!, endedAt: AT, reason: "ended-in-arke" }, { at: AT });
    await s.append({ type: "agent.grant-ended", grantId: ids[0]!, endedAt: AT, reason: "expired" }, { at: AT });
    assert.deepEqual(foldConversation(CV, AT, (await s.read()).events).view.agentGrants!.map(one => one.grantId), [ids[2]]);
    await s.append({ type: "agent.grant-ended", grantId: ids[2]!, endedAt: AT, reason: "client-disconnected" }, { at: AT });
    assert.equal(foldConversation(CV, AT, (await s.read()).events).view.agentGrants, undefined);
  });

  it("keeps a durable media handoff without removing the candidate", async () => {
    const s = await store();
    const candidateId = newId("cand");
    const sessionId = newId("sess");
    await s.append({ type: "conversation.created", title: "The bells", entryContext: { kind: "world" } }, { at: AT });
    await s.append(
      { type: "media.handoff-created", candidateId, candidateRevision: 2, sessionId, medium: "video" },
      { at: AT },
    );
    const { events } = await s.read();
    const { view } = foldConversation(CV, AT, events);
    assert.deepEqual(view.mediaHandoffs[candidateId], { candidateRevision: 2, sessionId, medium: "video" });
  });

  it("shows the current value of a proposition, not the history of it", async () => {
    const s = await store();
    const id = newId("cand");
    await s.append(
      { type: "conversation.created", title: "The bells", entryContext: { kind: "world" } },
      { at: AT },
    );
    await s.append(turn("first", [candidate(id, 1, "her mother taught her")]), { at: AT });
    await s.append(turn("corrected", [candidate(id, 2, "her aunt taught her")]), { at: AT });

    const { events } = await s.read();
    const { view, problems } = foldConversation(CV, AT, events);
    assert.equal(view.candidates.length, 1, "one proposition, not two contradicting each other");
    assert.equal(view.candidates[0]!.title, "her aunt taught her");
    assert.equal(view.candidates[0]!.revision, 2);
    assert.equal(problems.length, 0);
  });

  it("names a revision that skipped, and still shows the newer value", async () => {
    const s = await store();
    const id = newId("cand");
    await s.append(turn("first", [candidate(id, 1, "one")]), { at: AT });
    await s.append(turn("skipped", [candidate(id, 4, "four")]), { at: AT });

    const { events } = await s.read();
    const { view, problems } = foldConversation(CV, AT, events);
    assert.equal(problems.length, 1);
    assert.match(problems[0]!.detail, /jumped from revision 1 to 4/);
    assert.equal(view.candidates[0]!.title, "four", "the newer snapshot is still the better guess");
  });

  it("folds a run left running into interrupted, and asks to be repaired once", async () => {
    const s = await store();
    const turnId = newId("turn");
    await s.append(
      {
        type: "turn.started",
        message: {
          id: newId("msg"),
          turnId,
          role: "user",
          text: "mid-turn",
          attachmentIds: [],
          createdAt: AT,
        },
        run: {
          id: newId("run"),
          turnId,
          basedOnConversationSeq: 0,
          status: "running",
          adapter: "opencode",
          harnessCleanup: "pending",
          contextDigest: `sha256:${"a".repeat(64)}`,
          startedAt: AT,
        },
      },
      { at: AT },
    );

    const { events } = await s.read();
    const folded = foldConversation(CV, AT, events);
    assert.equal(
      folded.view.activeRun?.status,
      "interrupted",
      "nothing renders a spinner that will never stop",
    );
    assert.equal(folded.needsInterruptedRunRepair, true, "and the caller is told to make that durable");

    await s.append({ type: "run.finished", run: { ...folded.view.activeRun!, endedAt: AT } }, { at: AT });
    const finished = foldConversation(CV, AT, (await s.read()).events);
    assert.equal(finished.needsInterruptedRunRepair, false);
    assert.equal(finished.view.activeRun, null, "pending harness cleanup is not a live turn (#1030)");
    assert.equal(finished.view.lastFailedRun?.turnId, turnId);

    const later = turn("A later reply");
    if (later.type !== "turn.completed") throw new Error("Expected a completed turn");
    await s.append({ type: "turn.started", message: { ...later.message, role: "user" },
      run: { ...later.run, status: "running", endedAt: undefined } }, { at: AT });
    const live = foldConversation(CV, AT, (await s.read()).events);
    assert.equal(live.view.activeRun?.id, later.run.id, "an old interruption cannot conceal a newer live run");
    assert.equal(live.view.lastFailedRun, null);
    await s.append(later, { at: AT });
    const completed = foldConversation(CV, AT, (await s.read()).events);
    assert.equal(completed.view.activeRun, null);
    assert.equal(completed.view.lastFailedRun, null);
  });

  it("resolves a proposal once, however many times reconciliation runs", async () => {
    const s = await store();
    const id = newId("cand");
    const proposalId = newId("pr");
    await s.append(turn("drafted", [candidate(id, 1, "a rule")]), { at: AT });
    await s.append(
      { type: "proposal.resolved", proposalId, outcome: "accepted", candidateIds: [id] },
      { at: AT },
    );
    // Startup recovery re-reconciling the same proposal must not undo anything.
    await s.append(
      { type: "proposal.resolved", proposalId, outcome: "discarded", candidateIds: [id] },
      { at: AT },
    );

    const { events } = await s.read();
    const { view } = foldConversation(CV, AT, events);
    assert.equal(view.candidates[0]!.status, "accepted", "the first resolution stands");
  });

  it("keeps a wrap-up that never completed from looking closed", async () => {
    const s = await store();
    await s.append(
      { type: "wrapup.intent-recorded", requestId: "r1", expectedConversationSeq: 0, plannedProposalIds: [] },
      { at: AT },
    );
    const { events } = await s.read();
    assert.equal(foldConversation(CV, AT, events).view.status, "open", "an intent is not an outcome");
  });

  it("reopens on a send-back and puts the proposition back in play", async () => {
    const s = await store();
    const id = newId("cand");
    const proposalId = newId("pr");
    await s.append(turn("drafted", [candidate(id, 1, "a rule")]), { at: AT });
    await s.append(
      {
        type: "wrapup.completed",
        requestId: "r1",
        proposalIds: [proposalId],
        notCarried: [],
        mediaIdeaIds: [],
      },
      { at: AT },
    );
    await s.append({ type: "conversation.reopened", proposalId, restoredCandidateIds: [id] }, { at: AT });

    const { events } = await s.read();
    const folded = foldConversation(CV, AT, events);
    assert.equal(folded.view.status, "open");
    assert.equal(folded.view.candidates[0]!.status, "live");
    assert.equal(folded.view.reopened, true);
    assert.equal(summarise(folded.view).reopened, true);
  });

  /*
   * Accept all closes the conversation, and closed used to be the end of it: the composer went
   * dead offering "send one back to carry on", which cannot be done when the wrap-up wrote
   * everything and left no proposal to send. Saying the next thing is what reopens it.
   */
  it("reopens when the author carries on talking after Accept all", async () => {
    const s = await store();
    await s.append(turn("drafted"), { at: AT });
    await s.append(
      { type: "wrapup.completed", requestId: "r1", proposalIds: [], notCarried: [], mediaIdeaIds: [] },
      { at: AT },
    );
    const closedNow = foldConversation(CV, AT, (await s.read()).events).view;
    assert.equal(closedNow.status, "closed", "Accept all still finishes the batch");

    const turnId = newId("turn");
    await s.append(
      {
        type: "turn.started",
        message: { id: newId("msg"), turnId, role: "user", text: "one more thing", attachmentIds: [], createdAt: AT },
        run: {
          id: newId("run"),
          turnId,
          basedOnConversationSeq: 0,
          status: "running",
          adapter: "opencode",
          harnessCleanup: "not-required",
          contextDigest: `sha256:${"a".repeat(64)}`,
          startedAt: AT,
        },
      } as never,
      { at: AT },
    );

    const after = foldConversation(CV, AT, (await s.read()).events).view;
    assert.equal(after.status, "open", "the thread carries on rather than being abandoned");
  });

  /* Archiving is a filing decision, undone by restoring and not by talking over it. */
  it("does not un-archive a conversation just because something was said", async () => {
    const s = await store();
    await s.append(turn("drafted"), { at: AT });
    await s.append({ type: "conversation.archived" } as never, { at: AT });

    const turnId = newId("turn");
    await s.append(
      {
        type: "turn.started",
        message: { id: newId("msg"), turnId, role: "user", text: "hello", attachmentIds: [], createdAt: AT },
        run: {
          id: newId("run"),
          turnId,
          basedOnConversationSeq: 0,
          status: "running",
          adapter: "opencode",
          harnessCleanup: "not-required",
          contextDigest: `sha256:${"a".repeat(64)}`,
          startedAt: AT,
        },
      } as never,
      { at: AT },
    );

    assert.equal(foldConversation(CV, AT, (await s.read()).events).view.status, "archived");
  });

  it("counts only live propositions on the summary row", async () => {
    const s = await store();
    const live = newId("cand");
    const gone = newId("cand");
    await s.append(
      { type: "conversation.created", title: "The bells", entryContext: { kind: "world" } },
      { at: AT },
    );
    await s.append(turn("two", [candidate(live, 1, "kept"), candidate(gone, 1, "dropped")]), { at: AT });
    await s.append(
      { type: "candidate.status-changed", candidateId: gone, revision: 1, status: "withdrawn" },
      { at: AT },
    );

    const { events } = await s.read();
    const folded = foldConversation(CV, AT, events);
    assert.equal(summarise(folded.view).pointCount, 1);
  });
});

describe("world chat checkpoint", () => {
  it("rebuilds the same view after the checkpoint is deleted", async () => {
    const s = await store();
    await s.append(
      { type: "conversation.created", title: "The bells", entryContext: { kind: "world" } },
      { at: AT },
    );
    await s.append(turn("said", [candidate(newId("cand"), 1, "a rule")]), { at: AT });

    const { events } = await s.read();
    const { view } = foldConversation(CV, AT, events);
    await writeCheckpoint(s.dir, view);

    const saved = await readCheckpoint(s.dir, view.seq);
    assert.deepEqual(saved.checkpoint?.view, view);

    await clearCheckpoint(s.dir);
    const gone = await readCheckpoint(s.dir, view.seq);
    assert.equal(gone.checkpoint, null, "absent is ordinary");
    assert.equal(gone.problems.length, 0, "and not worth reporting as a problem");

    const rebuilt = foldConversation(CV, AT, (await s.read()).events).view;
    assert.deepEqual(rebuilt, view, "deleting it costs a fold, never data");
  });

  it("distrusts a checkpoint that runs past the end of the log", async () => {
    const s = await store();
    await s.append(turn("one"), { at: AT });
    const { view } = foldConversation(CV, AT, (await s.read()).events);
    await writeCheckpoint(s.dir, { ...view, seq: 99 });

    // A checkpoint describing events the log no longer has is exactly what a torn write leaves.
    const read = await readCheckpoint(s.dir, view.seq);
    assert.equal(read.checkpoint, null);
    assert.equal(read.problems[0]?.kind, "checkpoint-invalid");
    assert.match(read.problems[0]!.detail, /rebuilt from the log/);
  });

  it("falls back to the log when the checkpoint will not parse", async () => {
    const s = await store();
    await s.append(turn("one"), { at: AT });
    await writeFile(checkpointPath(s.dir), "{ this is not json", "utf8");

    const read = await readCheckpoint(s.dir, 1);
    assert.equal(read.checkpoint, null);
    assert.equal(read.problems[0]?.kind, "checkpoint-invalid");
  });

  it("leaves the previous checkpoint whole rather than half-written", async () => {
    const s = await store();
    await s.append(turn("one"), { at: AT });
    const first = foldConversation(CV, AT, (await s.read()).events).view;
    await writeCheckpoint(s.dir, first);

    await s.append(turn("two"), { at: AT });
    const second = foldConversation(CV, AT, (await s.read()).events).view;
    await writeCheckpoint(s.dir, second);

    const raw = await readFile(checkpointPath(s.dir), "utf8");
    assert.doesNotThrow(() => JSON.parse(raw), "an atomic rename never leaves a partial file");
    assert.equal((await readCheckpoint(s.dir, second.seq)).checkpoint?.throughSeq, second.seq);
  });
});

describe("a change dropped by the corrective turn is said under the reply (issue 1888)", () => {
  it("names why nothing was written when the retry answered without the refused change", async () => {
    const s = await store();
    await s.append({ type: "conversation.created", title: "Low Water", entryContext: { kind: "world" } }, { at: AT });
    const reply = turn("I kept this first pass tight and forensic.");
    if (reply.type !== "turn.completed") throw new Error("Expected a completed turn");
    const refused = preparationProblem(new Error("A world action requires the final receipt from a complete target read: check_1 is a search or draw, not a read of a target. Cite only those receipts."));
    await s.append({ type: "run.retry-started", run: { ...reply.run, status: "running", safeDetail: refused.safeMessage } }, { at: AT });
    await s.append(reply, { at: AT });
    const { view } = foldConversation(CV, AT, (await s.read()).events);
    assert.deepEqual(view.notPrepared[reply.message.id], [
      "Nothing was written: A world action requires the final receipt from a complete target read: check_1 is a search or draw, not a read of a target.",
    ]);
  });
  it("says nothing when the retry was for something other than a refused change", async () => {
    const s = await store();
    await s.append({ type: "conversation.created", title: "Low Water", entryContext: { kind: "world" } }, { at: AT });
    const reply = turn("A shorter answer.");
    if (reply.type !== "turn.completed") throw new Error("Expected a completed turn");
    await s.append({ type: "run.retry-started", run: { ...reply.run, status: "running", safeDetail: "reply allows at most 8000 characters; this one was 9932." } }, { at: AT });
    await s.append(reply, { at: AT });
    const { view } = foldConversation(CV, AT, (await s.read()).events);
    assert.equal(view.notPrepared[reply.message.id], undefined);
  });
});
