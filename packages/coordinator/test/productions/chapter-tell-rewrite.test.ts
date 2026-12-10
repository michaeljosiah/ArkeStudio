import assert from "node:assert/strict";
import { it } from "node:test";
import { changedSpan, passageDiff, type ReviewAnswer } from "@arke-studio/contracts";
import { ChapterReviewService, type ChapterReviewDependencies, readChapterReview } from "../../src/productions/chapter-review.js";
import { newlyInsertedTells } from "../../src/productions/chapter-tell-rewrite.js";
import { ProseAuthoringService } from "../../src/application/prose-authoring.js";
import { LOCAL_ENGINE_CONTEXT, createLocalEnginePolicy } from "../../src/application/local-policy.js";
import { ProposalManager } from "../../src/gate/proposals.js";
import { openChapter, saveChapter } from "../../src/productions/ops.js";
import { WorldStore } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

const base = 'amber at the edge. copper on the sill.\n\n“Stay here,” she said. indigo and silver against walnut';
const originalTags = ["amber", "copper", "indigo", "silver", "walnut"];
const target = { productionId: "the-ledger-of-nights", chapterId: "neap" };
const request = (index: number) => "01K0000000000000000000000" + index;
const tagged = (quotes: string[]): ReviewAnswer => ({ facts: [], findings: [], tells: quotes.map(quote => ({ kind: "metaphor", quote })) });

async function fixture() {
  const dir = await makeTempWorld();
  let store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  const chapter = await openChapter(store, target.productionId, target.chapterId);
  await saveChapter(store, target.productionId, chapter.file, base, { baseHash: chapter.hash });
  const where = { ...target, worldId: store.worldId };
  const path = "productions/" + target.productionId + "/chapters/" + chapter.file + ".md";
  const service = (runner: ChapterReviewDependencies["runner"], writer?: ChapterReviewDependencies["rewriteWriter"]) =>
    new ChapterReviewService({ withWorld: async (id, work) => { assert.equal(id, store.worldId); return work(store); },
      runner, rewriteWriter: writer, publish: () => {} });
  const review = await service(() => async () => tagged(originalTags)).start(where, "first", ["prose"]);
  assert.equal(review.tells?.passages.length, 1);
  return { dir, where, path, chapter, review, service, store: () => store, reopen: async () => { await store.close(); store = await WorldStore.open(dir); } };
}

for (const partial of [false, true]) it("retains " + (partial ? "partial" : "full, still crowded") + " author acceptance and the rewrite version across reopen", async () => {
  const f = await fixture(), calls: string[] = [];
  const revision = base.replace("amber", "ochre").replace("silver", "tin");
  let currentProposalCount = 0;
  const service = f.service(() => async (input, signal) => {
    signal.throwIfAborted(); calls.push("reader");
    assert.equal((await new ProposalManager(f.store()).listOpen()).filter(p => p.source === "Arke rewrite").length, currentProposalCount, "the candidate is held until the checker finishes");
    assert.equal(input.retryInvalidJson, false);
    assert.ok(input.prompt.includes("ochre"));
    return tagged(["ochre", "copper", "indigo", "tin", "walnut"]);
  }, () => async (input, signal) => {
    signal.throwIfAborted(); calls.push("writer");
    assert.equal(input.retryInvalidJson, false); assert.equal(input.agent, "story-writer");
    assert.ok(input.prompt.includes("selectedKind")); assert.ok(input.prompt.includes("proseStyle"));
    return { replacement: revision };
  });
  const run = (id: number) => service.rewrite(f.where, request(id), f.review.id, "p1", f.review.sourceHash, "metaphor");
  const first = await run(1);
  const attempt = first.passageRewrites?.p1?.[0];
  assert.ok(attempt);
  assert.equal(attempt.state, "staged"); assert.equal(attempt.before.count, 5); assert.equal(attempt.after?.count, 5, attempt.checkError);
  assert.equal(attempt.stillCrowded, true);
  assert.deepEqual(attempt.newTells?.map(t => revision.slice(t.start, t.end)), ["ochre", "tin"]);
  const live = await openChapter(f.store(), target.productionId, target.chapterId);
  assert.equal(live.hash, f.review.sourceHash);
  assert.equal((await run(1)).passageRewrites?.p1?.length, 1, "replaying the same request does not call a model");
  assert.deepEqual(calls, ["writer", "reader"]);
  const gate = new ProposalManager(f.store());
  const proposal = await gate.readManifest(attempt.proposalId!);
  const prose = (await gate.project(proposal.id)).review.targets[0]!.fields.find(f => f.field === "Prose")!;
  assert.equal(prose.before, live.body, "the page receives the exact base, including the file's trailing newline");
  assert.equal(sha256(prose.proposed!), attempt.proposedBodyHash, "the held bar checks the exact proposed words from the gate");
  assert.equal(proposal.origin?.gesture, "passage-revision");
  assert.equal(proposal.decision?.mode, "attended");
  await assert.rejects(createLocalEnginePolicy().authorise({ ...LOCAL_ENGINE_CONTEXT, actorId: "story-writer" }, "accept", { worldId: f.where.worldId, proposalId: proposal.id }), /trusted Studio actor/);
  if (partial) {
    currentProposalCount = 1;
    await run(2); currentProposalCount = 2; await run(3);
    await assert.rejects(run(4), /three rewrite attempts/);
    assert.deepEqual(calls, ["writer", "reader", "writer", "reader", "writer", "reader"]);
    // The same canonical span and kept indices the page sends, even for a whole short chapter.
    const span = changedSpan(prose.before!, prose.proposed!)!;
    assert.equal(passageDiff(span.before, span.after).filter(s => s.kind === "edit").length, 2);
    const result = await gate.updatePassage({ proposalId: proposal.id, path: f.path, before: span.before, after: span.after,
      kept: [0], expectedDraftRevision: 1, requestId: request(8) });
    assert.equal(result.status, "updated");
  }
  const accepted = await gate.accept(proposal.id);
  assert.equal(accepted.status, "accepted");
  await f.reopen();
  const refreshed = await service.read(f.where);
  const opened = await new ProseAuthoringService(f.store()).open(target.productionId, target.chapterId);
  assert.deepEqual(refreshed?.passageRewrites?.p1?.[0]?.kept, { version: opened.version, all: !partial });
  if (!partial) {
    assert.equal(refreshed?.passageChecks?.p1?.reading?.passages.length, 1);
    assert.equal(refreshed?.passageChecks?.p1?.densest?.count, 5);
    await service.decide(f.where, f.review.id, "p1", "intentional");
    assert.equal((await service.read(f.where))?.passageChecks?.p1?.decision?.decision, "intentional");
    assert.deepEqual(calls, ["writer", "reader"], "keeping and deciding reuse the actual checked words");
  }
  assert.deepEqual(opened.rewriteVersions, [opened.version]);
  assert.equal(opened.body.trimEnd(), partial ? base.replace("amber", "ochre") : revision);
});

it("offers an unchecked revision after checker failure and never publishes a cancelled or dialogue-changing replacement", async () => {
  const f = await fixture();
  const edit = base.replace("amber", "ochre");
  let replacement = edit;
  let service: ChapterReviewService;
  let cancel = false, reads = 0;
  service = f.service(() => async () => {
    reads++;
    if (cancel) service.cancel(f.where);
    throw new Error("Checker unavailable.");
  }, () => async () => ({ replacement }));
  const run = (id: number) => service.rewrite(f.where, request(id), f.review.id, "p1", f.review.sourceHash);
  let attempt = (await run(1)).passageRewrites!.p1![0]!;
  assert.equal(attempt.state, "staged"); assert.match(attempt.checkError!, /Checker unavailable/);
  assert.equal(attempt.after, undefined); assert.equal(attempt.stillCrowded, undefined);
  cancel = true;
  attempt = (await run(2)).passageRewrites!.p1![1]!;
  assert.equal(attempt.state, "cancelled"); assert.equal(attempt.proposalId, undefined);
  replacement = edit.replace("Stay here", "Leave now");
  attempt = (await run(3)).passageRewrites!.p1![2]!;
  assert.equal(attempt.state, "failed"); assert.match(attempt.detail!, /dialogue/i); assert.equal(reads, 2);
  assert.equal((await new ProposalManager(f.store()).listOpen()).filter(p => p.source === "Arke rewrite").length, 1);
  assert.equal((await readChapterReview(f.store(), f.where))?.passageRewrites?.p1?.length, 3);
});

it("refuses staging when the chapter is edited during checking", async () => {
  const f = await fixture();
  const saved = base + "\n\nThe writer added a last line.";
  const service = f.service(() => async () => {
    await saveChapter(f.store(), target.productionId, f.chapter.file, saved, { baseHash: f.review.sourceHash });
    return tagged([]);
  }, () => async () => ({ replacement: base.replace("amber", "ochre") }));
  const result = await service.rewrite(f.where, request(1), f.review.id, "p1", f.review.sourceHash);
  const attempt = result.passageRewrites!.p1![0]!;
  assert.equal(attempt.state, "failed"); assert.match(attempt.detail!, /source changed/);
  assert.equal((await new ProposalManager(f.store()).listOpen()).some(p => p.source === "Arke rewrite"), false);
  assert.equal((await openChapter(f.store(), target.productionId, target.chapterId)).body.trimEnd(), saved);
});

it("labels newly inserted device starts, including when the checker reads neighboring original words", () => {
  const tells = [
    { kind: "metaphor" as const, start: 0, end: 10, quote: "still blue", inDialogue: false },
    { kind: "pivot" as const, start: 6, end: 10, quote: "blue", inDialogue: false },
  ];
  assert.deepEqual(newlyInsertedTells("still red", "still blue", 13, 13, tells), [{ kind: "pivot", start: 19, end: 23 }]);
});
