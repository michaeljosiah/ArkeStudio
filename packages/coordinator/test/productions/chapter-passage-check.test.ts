import assert from "node:assert/strict";
import { it } from "node:test";
import { ulid, type TellDraft } from "@arke-studio/contracts";
import type { ReviewTaskRunner } from "../../src/harness/review-task.js";
import { ChapterReviewService, captureReviewSource } from "../../src/productions/chapter-review.js";
import { saveChapter } from "../../src/productions/ops.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup } from "../tmp.js";

async function fixture() {
  const store = await WorldStore.open(await makeTempWorld());
  closeOnCleanup(() => store.close());
  const target = { worldId: store.worldId, productionId: "the-ledger-of-nights", chapterId: "neap" };
  const { chapter } = await captureReviewSource(store, target, undefined, ["prose"]);
  const words = Array.from({ length: 1200 }, (_, i) => `word${String(i).padStart(4, "0")}`);
  const body = words.join(" ");
  const tags: TellDraft[] = [50, 52, 54, 56, 58, 920, 922, 924, 926, 928].map(i => ({ kind: "metaphor", quote: words[i]! }));
  const saved = await saveChapter(store, target.productionId, chapter.file, body, { baseHash: chapter.hash });
  const service = (runner: ReviewTaskRunner) => new ChapterReviewService({ withWorld: (_id, work) => work(store), runner: () => runner, publish() {} });
  const first = await service(async () => ({ facts: [], findings: [], tells: tags })).start(target, "initial-prose", ["prose"]);
  assert.equal(first.tells!.passages.length, 2);
  return { store, target, chapter, body, saved, first, service };
}

it("rechecks only the saved edited stretch and preserves other notes and the original evidence", async () => {
  const { store, target, chapter, body, saved, first, service } = await fixture();
  let calls = 0;
  const run = service(async (input, _signal, receipt) => {
    calls++;
    assert.equal(input.retryInvalidJson, false);
    assert.equal(input.images.length, 0);
    assert.match(input.prompt, /edited-word/);
    assert.doesNotMatch(input.prompt, /word0000|word1000/);
    await receipt({ sessionId: "target-session", model: "fixture" });
    await input.completedResponse?.('{"facts":[],"findings":[],"tells":[]}');
    return { facts: [], findings: [], tells: [] };
  });
  await run.decide(target, first.id, "p2", "intentional");
  const edited = await saveChapter(store, target.productionId, chapter.file, body.replace("word0052", "edited-word"), { baseHash: saved.hash });
  const request = ulid();
  await assert.rejects(run.recheck(target, request, first.id, "p1", saved.hash), /chapter changed/i);
  const checked = await run.recheck(target, request, first.id, "p1", edited.hash);
  const check = checked.passageChecks!.p1!;
  assert.equal(check.task.state, "complete", check.task.detail);
  assert.equal(check.before.count, 5); assert.equal(check.densest!.count, 0);
  assert.equal(check.reading!.passages.length, 0);
  assert.equal(check.task.sessionId, "target-session");
  assert.equal(checked.passageDecisions?.p2?.decision, "intentional");
  assert.deepEqual(checked.tells, first.tells); assert.equal(checked.body, first.body);
  const reopened = service(async () => { throw new Error("unexpected replay"); });
  assert.equal((await reopened.read(target))?.passageChecks?.p1?.text, check.text);
  assert.equal((await reopened.recheck(target, request, first.id, "p1", edited.hash)).passageChecks?.p1?.task.state, "complete");
  assert.equal(calls, 1);
});

it("drains a stopped passage check and keeps a failed or cancelled check distinct from zero tells", async () => {
  const { target, saved, first, service } = await fixture();
  let started!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; });
  const run = service(async (_input, signal) => {
    started();
    await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    signal.throwIfAborted();
    throw new Error("Unexpected exit");
  });
  const checking = run.recheck(target, ulid(), first.id, "p1", saved.hash);
  await entered;
  await assert.rejects(run.start(target, "another-review", ["prose"]), /already running/);
  await run.stop();
  const note = (await checking).passageChecks!.p1!;
  assert.equal(note.task.state, "cancelled"); assert.equal(note.reading, undefined);
  const failed = await service(async () => ({ facts: [], findings: [] })).recheck(target, ulid(), first.id, "p1", saved.hash);
  assert.equal(failed.passageChecks?.p1?.task.state, "failed"); assert.equal(failed.passageChecks?.p1?.densest, undefined);
});

it("decisions follow the newly checked words through a reread and leave an unrelated passage actionable", async () => {
  const { target, chapter, body, store, saved, first, service } = await fixture();
  const edited = await saveChapter(store, target.productionId, chapter.file, body.replace("word0052", "edited"), { baseHash: saved.hash });
  const tags: TellDraft[] = ["word0050", "edited", "word0054", "word0056", "word0058"].map(quote => ({ quote, kind: "metaphor" }));
  const run = service(async () => ({ facts: [], findings: [], tells: tags }));
  await run.decide(target, first.id, "p2", "intentional");
  await assert.rejects(run.decide(target, first.id, "p1", "dismissed"), /source changed/i);
  const checked = await run.recheck(target, ulid(), first.id, "p1", edited.hash);
  assert.equal(checked.passageChecks?.p1?.reading?.passages.length, 1);
  await run.decide(target, first.id, "p1", "intentional");
  assert.equal((await run.read(target))?.passageChecks?.p1?.decision?.decision, "intentional");
  const restored = await saveChapter(store, target.productionId, chapter.file, body, { baseHash: edited.hash });
  await run.decide(target, first.id, "p1", "dismissed");
  const original = await run.read(target);
  assert.equal(original?.passageDecisions?.p1?.decision, "dismissed");
  assert.equal(original?.passageChecks?.p1?.decision?.decision, "intentional", "the edited version keeps its own decision");
  await run.decide(target, first.id, "p1", "open");
  assert.equal((await run.read(target))?.passageDecisions?.p1, undefined);
  await saveChapter(store, target.productionId, chapter.file, body.replace("word0052", "edited"), { baseHash: restored.hash });
  const reread = await run.start(target, "next-prose", ["prose"]);
  assert.equal(reread.passageDecisions?.p1?.decision, "intentional");
});
