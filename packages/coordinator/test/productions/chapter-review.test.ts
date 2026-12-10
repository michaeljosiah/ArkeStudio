import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TELL_LINE, type ReviewAnswer, type ChapterReview, type HarnessAdapter, type MessagePart } from "@arke-studio/contracts";
import { ChapterReviewService, captureReviewSource, readChapterReview, saveChapterReview, reviewPrompt, verificationPrompt, consolidationPrompt, tellsPrompt } from "../../src/productions/chapter-review.js";
import { emptyAudiobook, writeAudiobook, audiobookPath } from "../../src/productions/audiobook.js";
import { saveChapter } from "../../src/productions/ops.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { WorldStore } from "../../src/world/store.js";
import { makeTempRoot, makeTempWorld } from "../world/helpers.js";
import { closeOnCleanup, tempDir } from "../tmp.js";
import { makeReviewTaskRunner, type ReviewTaskRunner } from "../../src/harness/review-task.js";

const quote = "Maren has the 1820 volume open on the rail desk";
it("refuses unavailable review routes before a running report or inference and rechecks on Start", async () => {
  const f = await fixture(); let ready = true, checks = 0, calls = 0;
  const service = new ChapterReviewService({ withWorld: async (_id, work) => work(f.store),
    preflight: async (_store, _target, _source, selected) => { checks++; return { checks: [...selected], ready,
      pictures: 0, readablePictures: 0, narrationRecords: 0, models: [{ specialist: "script", model: "test/writer", source: "production",
        ...(!ready ? { reason: "Model is unavailable" } : {}) }] }; },
    runner: (_store, selected) => { assert.equal(selected?.models[0]?.model, "test/writer"); return async () => { calls++; return answer; }; },
    publish: (_target, review) => f.updates.push(review) });
  assert.equal((await service.preflight(f.target, ["script"])).ready, true);
  ready = false;
  await assert.rejects(service.start(f.target, "refused-start", ["script"]), /unavailable/);
  assert.equal(await readChapterReview(f.store, f.target), null); assert.equal(calls, 0);
  assert.equal(f.updates.filter(review => review?.status === "running").length, 0);
  ready = true; assert.equal((await service.start(f.target, "valid-start", ["script"])).status, "complete");
  assert.equal(calls, 1); assert.equal(checks, 3);
});
it("runs only selected prose checks despite unreadable media, preserves the selection on replay and checks text freshness", async () => {
  const f = await fixture(), source = await captureReviewSource(f.store, f.target);
  await writeAudiobook(f.store, f.target.productionId, source.chapter.file, emptyAudiobook(source.chapter.version, source.chapter.hash, new Date().toISOString()));
  await writeFile(join(f.dir, audiobookPath(f.target.productionId, source.chapter.file)), "broken record");
  let calls = 0;
  const service = f.service(async input => {
    calls++; assert.equal(input.specialist, "prose"); assert.deepEqual(input.images, []);
    return { facts: [], findings: [], tells: [] };
  }, { prose: true });
  const review = await service.start(f.target, "prose-only", ["prose"]);
  assert.equal(review.status, "complete"); assert.equal(review.stale, false);
  assert.deepEqual(review.selectedChecks, ["prose"]); assert.deepEqual(review.tasks.map(t => t.specialist), ["prose"]);
  assert.equal(review.tells?.line, TELL_LINE); assert.deepEqual(review.images, []);
  assert.ok(review.checks.includes("Narration records not checked."));
  const replay = await service.start(f.target, "prose-only", ["script"]);
  assert.deepEqual(replay.selectedChecks, ["prose"]); assert.equal(calls, 1);
  await writeFile(join(f.dir, audiobookPath(f.target.productionId, source.chapter.file)), "another broken record");
  assert.equal((await service.read(f.target))?.stale, false);
  await saveChapter(f.store, f.target.productionId, source.chapter.file, source.chapter.body + "\n\nShe left.", { baseHash: source.chapter.hash });
  assert.equal((await service.read(f.target))?.stale, true);
});
it("audits narration without models or image reads, and rejects an empty selection before work", async () => {
  const f = await fixture(), source = await captureReviewSource(f.store, f.target);
  const record = emptyAudiobook(source.chapter.version, source.chapter.hash, new Date().toISOString());
  record.pictures = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`p${i}.0`, { file: "missing.png", source: "generated" as const, textHash: "old", at: new Date().toISOString() }]));
  await writeAudiobook(f.store, f.target.productionId, source.chapter.file, record);
  const service = new ChapterReviewService({ withWorld: async (_id, work) => work(f.store),
    runner: () => { throw new Error("Writing harness unavailable"); }, publish: () => {} });
  await assert.rejects(service.start(f.target, "empty", []), /Choose at least one/);
  assert.equal(await readChapterReview(f.store, f.target), null);
  const review = await service.start(f.target, "records-only", ["narration"]);
  assert.equal(review.status, "complete"); assert.equal(review.stale, false);
  assert.deepEqual(review.tasks.map(t => t.specialist), ["narration"]); assert.deepEqual(review.images, []);
});
it("runs picture evidence checks without requesting the script or AI tells specialists", async () => {
  const f = await fixture(), source = await captureReviewSource(f.store, f.target);
  const block = source.blocks.find(b => b.key !== "title")!;
  const record = emptyAudiobook(source.chapter.version, source.chapter.hash, new Date().toISOString());
  record.pictures = { [block.key]: { file: "selective.png", source: "generated", textHash: "old", at: new Date().toISOString() } };
  await writeFile(join(f.dir, "selective.png"), "pixels");
  await writeAudiobook(f.store, f.target.productionId, source.chapter.file, record);
  let calls = 0;
  const review = await f.service(async input => {
    calls++; assert.equal(input.specialist, "visual"); assert.equal(input.images.length, 1);
    return { facts: [], findings: [] };
  }, { prose: true }).start(f.target, "pictures-only", ["visual"]);
  assert.equal(calls, 1); assert.equal(review.status, "complete");
  assert.deepEqual(review.tasks.map(t => t.specialist), ["visual", "verification", "consolidation"]);
  assert.equal(review.tells, undefined); assert.deepEqual(review.selectedChecks, ["visual"]);
});
const answer: ReviewAnswer = { facts: [{ quote, claim: "Maren holds an old ledger", kind: "explicit" }], findings: [{ category: "clarity", certainty: "possible-confusion", quote, imageBlocks: [], observation: "An unfamiliar date needs context.", impact: "A reader may mistake the era.", correction: "Establish the current year if relevant." }] };
async function fixture() {
  const dir = await makeTempWorld(), store = await WorldStore.open(dir);
  closeOnCleanup(() => store.close());
  const target = { worldId: store.worldId, productionId: "the-ledger-of-nights", chapterId: "neap" };
  const updates: Array<ChapterReview | null> = [];
  // Script and visual tests answer every call as their own; AI tells gets an empty tag list unless a test opts in.
  const service = (runner: ReviewTaskRunner, options: { prose?: boolean } = {}) => new ChapterReviewService({ withWorld: async (id, work) => { assert.equal(id, store.worldId); return work(store); },
    runner: () => options.prose ? runner : (input, signal, receipt) => input.specialist === "prose" ? Promise.resolve({ facts: [], findings: [], tells: [] }) : runner(input, signal, receipt),
    publish: (_target, review) => updates.push(review) });
  return { dir, store, target, service, updates };
}
it("checkpoints evidence and deduplicates request IDs across new services and later runs", async () => {
  const f = await fixture(); let calls = 0;
  const runner: ReviewTaskRunner = async (_input, _signal, receipt) => {
    calls++; await receipt({ model: "test-model", sessionId: "session" });
    const saved = await readChapterReview(f.store, f.target);
    assert.equal(saved?.tasks[0]?.state, "running");
    assert.equal(saved?.tasks[0]?.model, "test-model");
    return answer;
  };
  const first = await f.service(runner).start(f.target, "first-request");
  assert.equal(first.status, "complete"); assert.equal(first.audioListened, false);
  assert.equal(first.findings[0]?.offset, first.body.indexOf(quote));
  await f.service(runner).decide(f.target, first.id, first.findings[0]!.id, "intentional", "Period contrast is intentional");
  const second = await f.service(runner).start(f.target, "second-request");
  assert.equal(second.findings[0]?.decision, "intentional");
  f.updates.length = 0;
  const replay = await f.service(runner).start(f.target, "first-request");
  assert.equal(replay.id, first.id); assert.equal(calls, 2);
  assert.equal(f.updates.length, 0, "archived replay cannot replace the displayed current review");
  await f.service(runner).read(f.target, "first-request");
  assert.equal(f.updates.length, 0, "archived reads do not publish over the current review");
  assert.equal((await readChapterReview(f.store, f.target))?.id, second.id, "old replays cannot replace latest");
});
it("rejects stale decisions and preserves the reviewed text after edits", async () => {
  const f = await fixture(), service = f.service(async () => answer);
  const review = await service.start(f.target, "request");
  const source = await captureReviewSource(f.store, f.target);
  await saveChapter(f.store, f.target.productionId, source.chapter.file, source.chapter.body + "\n\nLater, she left.", { baseHash: source.chapter.hash });
  await assert.rejects(service.decide(f.target, review.id, review.findings[0]!.id, "dismissed"), /source changed/i);
  assert.equal(f.updates.at(-1)?.stale, true, "the refusal publishes stale evidence immediately");
  const refreshed = await service.read(f.target);
  assert.equal(refreshed?.stale, true); assert.equal(refreshed?.body, review.body);
});
it("cancels a retained run and does not resubmit its uncertain task after restart", async () => {
  const f = await fixture(); let entered!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; }); let calls = 0;
  const service = f.service(async (_input, signal) => { calls++; entered(); await new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true })); return answer; });
  const work = service.start(f.target, "cancel-request"); await ready;
  const duplicate = service.start(f.target, "cancel-request"); assert.equal(work, duplicate);
  await service.stop(); const result = await work;
  assert.equal(result.status, "cancelled");
  assert.equal((await f.service(async () => { calls++; return answer; }).start(f.target, "cancel-request")).id, result.id);
  assert.equal(calls, 1);
});
it("marks orphaned running records interrupted without invoking a model", async () => {
  const f = await fixture(); const review = await f.service(async () => answer).start(f.target, "orphan");
  review.status = "running"; review.tasks[0]!.state = "running";
  await saveChapterReview(f.store, review);
  const restored = await f.service(async () => { throw new Error("must never run"); }).read(f.target);
  assert.equal(restored?.status, "interrupted"); assert.equal(restored?.tasks[0]?.state, "cancelled");
});
it("supplies image pixels with exact block passages and records a failed visual task honestly", async () => {
  const f = await fixture(); const source = await captureReviewSource(f.store, f.target);
  const block = source.blocks.find(b => b.key !== "title")!;
  const record = emptyAudiobook(source.chapter.version, source.chapter.hash, new Date().toISOString());
  await writeFile(join(f.dir, "review-image.png"), "test-image-bytes");
  record.pictures = { [block.key]: { file: "review-image.png", source: "generated", textHash: "old-text", at: new Date().toISOString() } };
  await writeAudiobook(f.store, f.target.productionId, source.chapter.file, record);
  const fresh = await captureReviewSource(f.store, f.target);
  assert.ok(reviewPrompt(fresh, [], [block.key]).includes(JSON.stringify(block.text)));
  assert.match(reviewPrompt(fresh, [], [block.key]), /older text/);
  const review = await f.service(async input => { if (input.specialist === "script") return answer; assert.equal(input.images.length, 1); assert.equal(Buffer.from(input.images[0]!.bytes).toString(), "test-image-bytes"); throw new Error("Vision unavailable"); }).start(f.target, "visual");
  assert.equal(review.status, "partial"); assert.equal(review.tasks.find(t => t.specialist === "visual")?.state, "failed"); assert.equal(review.findings.length, 1);
});

it("finishes in its retained world after the UI selects another world", async () => {
  const { root } = await makeTempRoot(), provider = new FsWorldProvider(root);
  const first = (await provider.listWorlds())[0]!, second = await provider.createWorld({ name: "Another world" });
  await provider.loadWorld(first.worldId);
  let release!: () => void, ready!: () => void;
  const barrier = new Promise<void>(resolve => { release = resolve; }), started = new Promise<void>(resolve => { ready = resolve; });
  const service = new ChapterReviewService({ withWorld: (id, work) => provider.withBackgroundWorldStore(id, work), runner: () => async input => { ready(); await barrier; return input.specialist === "prose" ? { facts: [], findings: [], tells: [] } : answer; }, publish: () => {} });
  try {
    const work = service.start({ worldId: first.worldId, productionId: "the-ledger-of-nights", chapterId: "neap" }, "world-switch");
    await started; await provider.loadWorld(second.worldId);
    assert.equal(provider.openStore()?.worldId, second.worldId);
    release(); const result = await work;
    assert.equal(result.status, "complete"); assert.equal(result.worldId, first.worldId);
    assert.equal(provider.openStore()?.worldId, second.worldId);
  } finally { release(); await service.stop(); await provider.close(); }
});

it("latest follows the authoritative paid checkpoint even if the pointer was not rewritten", async () => {
  const f = await fixture(); const review = await f.service(async () => answer).start(f.target, "checkpoint");
  const pointerPath = join(f.dir, "productions", f.target.productionId, ".reviews", "chapters", f.target.chapterId, "latest.json");
  const pointer = await readFile(pointerPath, "utf8");
  assert.equal(JSON.parse(pointer).body, undefined);
  review.findings[0]!.observation = "Newer durable response";
  await saveChapterReview(f.store, review, false);
  assert.equal(await readFile(pointerPath, "utf8"), pointer);
  assert.equal((await readChapterReview(f.store, f.target))?.findings[0]?.observation, "Newer durable response");
  // Upgrade a development-era full-copy index by following its ID, not its stale contents.
  await writeFile(pointerPath, JSON.stringify({ ...review, findings: [] }));
  assert.equal((await readChapterReview(f.store, f.target))?.findings.length, 1);
});
it("stopping during source preparation aborts before reading image bytes", async () => {
  const f = await fixture(); const stop = new AbortController();
  const original = f.store.assertOwnership.bind(f.store); let assertions = 0;
  f.store.assertOwnership = async () => { await original(); if (++assertions === 1) stop.abort(); };
  await assert.rejects(captureReviewSource(f.store, f.target, stop.signal), /abort/i);
});

it("reopens a changed recommendation even when its quote and observation are unchanged", async () => {
  const f = await fixture();
  const first = await f.service(async () => answer).start(f.target, "assessed");
  await f.service(async () => answer).decide(f.target, first.id, first.findings[0]!.id, "dismissed", "This suggestion is unsuitable");
  const changed = structuredClone(answer); changed.findings[0]!.correction = "Establish the century through a different character.";
  const second = await f.service(async () => changed).start(f.target, "changed-advice");
  assert.equal(second.findings[0]?.decision, "open"); assert.equal(second.findings[0]?.decisionNote, undefined);
});
it("refuses an oversized image set before any model task or review checkpoint", async () => {
  const f = await fixture(), source = await captureReviewSource(f.store, f.target);
  const record = emptyAudiobook(source.chapter.version, source.chapter.hash, new Date().toISOString());
  // Each source is below the media reader's per-file limit; together they cross the review limit.
  await writeFile(join(f.dir, "large-review.png"), Buffer.alloc(40_000_001));
  record.pictures = Object.fromEntries(["p0.0", "p1.0", "p2.0"].map(block => [block, { file: "large-review.png", source: "generated" as const, textHash: "test-source", at: new Date().toISOString() }]));
  await writeAudiobook(f.store, f.target.productionId, source.chapter.file, record);
  let calls = 0;
  await assert.rejects(f.service(async () => { calls++; return answer; }).start(f.target, "oversized"), /120 MB review source budget/);
  assert.equal(calls, 0); assert.equal(await readChapterReview(f.store, f.target), null);
});

it("a delayed old read cannot publish over a newly completed review", async () => {
  const f = await fixture(), service = f.service(async () => answer);
  const first = await service.start(f.target, "old-run"); f.updates.length = 0;
  let entered!: () => void, release!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; }), barrier = new Promise<void>(resolve => { release = resolve; });
  const original = f.store.assertOwnership.bind(f.store); let pauseNext = true;
  f.store.assertOwnership = async () => { if (pauseNext) { pauseNext = false; entered(); await barrier; } await original(); };
  const reading = service.read(f.target);
  try {
    await ready;
    const next = await service.start(f.target, "new-run");
    release(); const old = await reading;
    assert.equal(old?.id, first.id);
    assert.equal(f.updates.at(-1)?.id, next.id);
    assert.ok(f.updates.every(update => update?.id === next.id));
  } finally { release(); await reading; }
});

async function visualFixture() {
  const f = await fixture(), source = await captureReviewSource(f.store, f.target);
  const block = source.blocks.find(b => b.key !== "title")!;
  const record = emptyAudiobook(source.chapter.version, source.chapter.hash, new Date().toISOString());
  await writeFile(join(f.dir, "review-image.png"), "pinned-pixels");
  record.pictures = { [block.key]: { file: "review-image.png", source: "generated", textHash: "old", at: new Date().toISOString(),
    shot: { frame: "Doctor seen through glass from patient's room", inFrame: ["doctor"], notInFrame: ["patient", "teammate"], expressions: {}, details: [], checks: [] } } };
  await writeAudiobook(f.store, f.target.productionId, source.chapter.file, record);
  const visual = { ...answer.findings[0]!, category: "image" as const, imageBlocks: [block.key] };
  return { ...f, block, visual };
}
it("pins shot intent and documents negative framing cases without elevating intent over source", async () => {
  const f = await visualFixture(), source = await captureReviewSource(f.store, f.target);
  const prompt = verificationPrompt(source, [], [f.block.key]);
  assert.match(prompt, /"notInFrame":\["patient","teammate"\]/);
  assert.match(prompt, /patient's room/); assert.match(prompt, /cropped poses/);
  assert.match(prompt, /REQUIRED ASSESSMENT IDS \(0 total\): \[\]/);
  assert.match(prompt, /never invent a placeholder/);
  assert.match(prompt, /not necessarily the same vehicle/); assert.match(prompt, /cannot excuse an actual contradiction/);
  assert.match(consolidationPrompt([]), /symbol shape and a pointed spike tip are separate/);
});
it("independently checks pictured subjects, preserves rejected originals and consolidates paraphrases", async () => {
  const f = await visualFixture();
  const service = f.service(async (input, _signal, receipt) => {
    await receipt({ sessionId: input.phase ?? input.specialist, model: "fake" });
    if (input.phase === "verification") {
      assert.equal(Buffer.from(input.images[0]!.bytes).toString(), "pinned-pixels");
      const saved = (await readChapterReview(f.store, f.target))!;
      const candidates = saved.candidates!.filter(c => c.taskId === "visual-1");
      return { facts: [], findings: [], assessments: candidates.map((c, i) => ({ findingId: c.id,
        verdict: i === 0 ? "rejected" as const : i === 3 ? "uncertain" as const : "supported" as const,
        visibility: "visible" as const, basis: "observed-contradiction" as const, subject: i === 0 ? "Patient rather than doctor" : "Injured hand", rationale: i === 0 ? "Quote refers to the patient in a different scene." : "Visible support checked." })) };
    }
    if (input.phase === "consolidation") {
      const saved = (await readChapterReview(f.store, f.target))!;
      const duplicates = saved.findings.filter(c => c.taskId === "visual-1" && c.certainty !== "cannot-assess");
      return { facts: [], findings: [], conflicts: [], groups: [{ representativeId: duplicates[0]!.id, memberIds: duplicates.map(c => c.id), rationale: "Same missing splint." }] };
    }
    if (input.specialist === "script") return answer;
    return { facts: [], findings: [0, 1, 2, 3].map(i => ({ ...f.visual, observation: `Concern ${i}` })) };
  });
  const review = await service.start(f.target, "adjudicated");
  assert.equal(review.status, "complete"); assert.equal(review.candidates?.length, 5);
  assert.equal(review.assessments?.length, 4); assert.equal(review.rejectedFindings, 1);
  assert.equal(review.groups?.[0]?.memberIds.length, 2); assert.equal(review.findings.length, 3);
  assert.equal(review.findings.some(f => f.observation === "Concern 0"), false);
  assert.equal(review.candidates?.some(f => f.observation === "Concern 0"), true);
  assert.equal(review.findings.find(f => f.observation === "Concern 3")?.certainty, "cannot-assess");
  assert.deepEqual((await readChapterReview(f.store, f.target))?.candidates, review.candidates);
});
it("delivers whole-claim verification and retains a partially supported bundle as uncertain", async () => {
  const f = await visualFixture(), calls: string[] = [];
  const single = { ...f.visual, certainty: "contradiction" as const, observation: "The reader's pose contradicts the passage.", correction: "Correct the pose." };
  const bundled = { ...single, observation: "The pose is wrong and the hidden sleeve seam is missing.", correction: "Correct the pose and add the sleeve seam." };
  const review = await f.service(async input => {
    calls.push(input.phase ?? input.specialist);
    if (input.phase === "consolidation") return { facts: [], findings: [], conflicts: [], groups: [] };
    if (input.phase !== "verification") return { facts: [], findings: [single, bundled] };
    assert.match(input.prompt, /support for one part does not support the whole/);
    assert.match(input.prompt, /return uncertain and identify the unsupported parts/);
    assert.match(input.prompt, /Do not silently narrow the candidate to a supported subset/);
    const candidates = (await readChapterReview(f.store, f.target))!.candidates!;
    assert.equal(candidates.length, 2);
    assert.ok(input.prompt.includes(JSON.stringify(candidates)));
    return { facts: [], findings: [], assessments: candidates.map((candidate, index) => ({
      findingId: candidate.id, verdict: index === 0 ? "supported" as const : "uncertain" as const,
      visibility: index === 0 ? "visible" as const : "occluded" as const,
      basis: index === 0 ? "observed-contradiction" as const : "unobservable" as const,
      subject: "Reader", rationale: index === 0 ? "The pose is visible." : "The pose is visible, but the sleeve seam is hidden; that correction lacks evidence.",
    })) };
  }).start(f.target, "compound-claim", ["visual"]);
  assert.deepEqual(calls, ["visual", "verification", "consolidation"]);
  assert.equal(review.status, "complete");
  assert.deepEqual(review.findings.map(finding => finding.certainty), ["contradiction", "cannot-assess"]);
  assert.equal(review.findings[1]?.correction, bundled.correction);
  assert.equal(review.candidates?.[1]?.observation, bundled.observation);
  assert.equal(review.assessments?.[1]?.findingId, review.candidates?.[1]?.id);
  assert.ok(review.tasks.filter(task => ["visual", "verification"].includes(task.specialist)).every(task => task.skill === "chapter-visual-review@v4"));
  assert.deepEqual((await readChapterReview(f.store, f.target))?.assessments, review.assessments);
});
it("failed evidence checking keeps source-linked candidates and reports partial coverage without retry", async () => {
  const f = await visualFixture(); let audits = 0;
  const service = f.service(async input => {
    if (input.phase === "verification") { audits++; throw new Error("uncertain audit outcome"); }
    if (input.phase === "consolidation") return { facts: [], findings: [], conflicts: [], groups: [] };
    return input.specialist === "script" ? answer : { facts: [], findings: [f.visual] };
  });
  const review = await service.start(f.target, "failed-audit");
  assert.equal(review.status, "partial"); assert.equal(review.findings.length, 2);
  assert.equal(review.tasks.find(t => t.specialist === "verification")?.state, "failed");
  assert.equal(review.tasks.find(t => t.specialist === "consolidation")?.state, "unavailable");
  await service.start(f.target, "failed-audit"); assert.equal(audits, 1);
});
it("malformed consolidation cannot hide findings or lose original task provenance", async () => {
  const f = await visualFixture();
  const review = await f.service(async input => {
    if (input.phase === "verification") {
      const saved = (await readChapterReview(f.store, f.target))!;
      return { facts: [], findings: [], assessments: saved.candidates!.filter(c => c.taskId === "visual-1").map(c => ({ findingId: c.id, verdict: "supported" as const, visibility: "visible" as const, basis: "observed-contradiction" as const, subject: "hand", rationale: "Supported" })) };
    }
    if (input.phase === "consolidation") return { facts: [], findings: [], conflicts: [], groups: [{ representativeId: "invented", memberIds: ["invented", "other"], rationale: "No" }] };
    return input.specialist === "script" ? answer : { facts: [], findings: [f.visual] };
  }).start(f.target, "bad-groups");
  assert.equal(review.status, "partial"); assert.equal(review.findings.length, 2); assert.equal(review.candidates?.length, 2);
});

it("retains exact text-only duplicate provenance without an extra model call", async () => {
  const f = await fixture(); let calls = 0;
  const review = await f.service(async () => { calls++; return { ...answer, findings: [answer.findings[0]!, answer.findings[0]!] }; }).start(f.target, "text-duplicates");
  assert.equal(calls, 1); assert.equal(review.findings.length, 1); assert.equal(review.candidates?.length, 2);
  assert.equal(review.groups?.[0]?.memberIds.length, 2);
  assert.equal(review.tasks[0]?.skill, "chapter-script-review@v3");
});

it("consolidation receives verified subjects but never private human decision notes", () => {
  const finding = { ...answer.findings[0]!, id: "00000000-0000-4000-a000-000000000001", taskId: "visual-1", offset: 0, decision: "dismissed" as const, decisionNote: "Private annotation must stay local" };
  const prompt = consolidationPrompt([finding], [{ findingId: finding.id, taskId: "verify-1", verdict: "supported", subject: "Patient in the blue fleece", rationale: "Quote describes the patient, not the doctor." }]);
  assert.match(prompt, /Patient in the blue fleece/); assert.match(prompt, /not the doctor/);
  assert.doesNotMatch(prompt, /Private annotation|decisionNote|dismissed/);
});

it("supplies consolidation eligibility without mixing image and clarity labels", () => {
  const first = { ...answer.findings[0]!, category: "image" as const, imageBlocks: ["p1.0"], id: "00000000-0000-4000-a000-000000000001", taskId: "visual-1", offset: 0, decision: "open" as const };
  const duplicate = { ...first, id: "00000000-0000-4000-a000-000000000002" };
  const clarity = { ...first, id: "00000000-0000-4000-a000-000000000003", category: "clarity" as const };
  const otherImage = { ...first, id: "00000000-0000-4000-a000-000000000004", imageBlocks: ["p2.0"] };
  const prompt = consolidationPrompt([first, duplicate, clarity, otherImage]);
  const input = JSON.parse(prompt.split("FINDINGS AND SUBJECT ASSESSMENTS: ")[1]!);
  assert.deepEqual(input.duplicateEligibility, [{ category: "image", imageBlocks: ["p1.0"], memberIds: [first.id, duplicate.id] }]);
  assert.match(prompt, /Categories are immutable/);
  assert.match(prompt, /matching post-conflict certainty/);
});

it("keeps exact script duplicates folded when image verification fails", async () => {
  const f = await visualFixture();
  const review = await f.service(async input => {
    if (input.phase === "verification") throw new Error("Audit unavailable");
    return input.specialist === "script" ? { ...answer, findings: [answer.findings[0]!, answer.findings[0]!] } : { facts: [], findings: [f.visual] };
  }).start(f.target, "partial-script-duplicates");
  assert.equal(review.status, "partial"); assert.equal(review.findings.length, 2);
  assert.equal(review.candidates?.length, 3); assert.equal(review.groups?.[0]?.memberIds.length, 2);
});
it("preserves exact script duplicate provenance after semantic consolidation", async () => {
  const f = await visualFixture();
  const review = await f.service(async input => {
    if (input.phase === "consolidation") {
      const saved = (await readChapterReview(f.store, f.target))!;
      return { facts: [], findings: [], conflicts: [], groups: [{ representativeId: saved.findings[0]!.id, memberIds: saved.findings.map(f => f.id), rationale: "Same concern expressed differently" }] };
    }
    if (input.specialist === "visual") return { facts: [], findings: [] };
    return { ...answer, findings: [answer.findings[0]!, answer.findings[0]!, { ...answer.findings[0]!, observation: "Paraphrased concern" }] };
  }).start(f.target, "combined-script-duplicates");
  assert.equal(review.status, "complete"); assert.equal(review.findings.length, 1);
  assert.equal(review.candidates?.length, 3); assert.equal(review.groups?.length, 1);
  assert.equal(review.groups?.[0]?.memberIds.length, 3);
});
it("carries a decision only when the final uncertainty-normalized finding is unchanged", async () => {
  const f = await visualFixture(); let changed = false;
  const service = f.service(async input => {
    if (input.phase === "verification") {
      const saved = (await readChapterReview(f.store, f.target))!;
      return { facts: [], findings: [], assessments: saved.candidates!.map(c => ({ findingId: c.id, verdict: "uncertain" as const, visibility: "out-of-frame" as const, basis: "unobservable" as const, subject: "Hand", rationale: "Cropped from view" })) };
    }
    if (input.specialist === "script") return { facts: [], findings: [] };
    return { facts: [], findings: [{ ...f.visual, ...(changed ? { correction: "A different correction" } : {}) }] };
  });
  const first = await service.start(f.target, "uncertain-first");
  await service.decide(f.target, first.id, first.findings[0]!.id, "intentional", "Framing is intentional");
  const next = await service.start(f.target, "uncertain-again");
  assert.equal(next.findings[0]?.certainty, "cannot-assess");
  assert.equal(next.findings[0]?.decision, "intentional"); assert.equal(next.findings[0]?.decisionNote, "Framing is intentional");
  changed = true;
  const last = await service.start(f.target, "uncertain-changed");
  assert.equal(last.findings[0]?.decision, "open"); assert.equal(last.findings[0]?.decisionNote, undefined);
});

it("retains original verdicts but refuses support for packaging hidden inside a closed case", async () => {
  const f = await visualFixture();
  const review = await f.service(async input => {
    if (input.phase === "verification") {
      const saved = (await readChapterReview(f.store, f.target))!;
      return { facts: [], findings: [], assessments: saved.candidates!.map(c => ({ findingId: c.id, verdict: "supported" as const, visibility: "occluded" as const, basis: "unobservable" as const, subject: "Internal bags", rationale: "The bags could be inside the opaque case." })) };
    }
    if (input.specialist === "script") return { facts: [], findings: [] };
    return { facts: [], findings: [f.visual] };
  }).start(f.target, "hidden-packaging");
  assert.equal(review.status, "complete"); assert.equal(review.findings[0]!.certainty, "cannot-assess");
  assert.equal(review.assessments![0]!.verdict, "supported"); assert.equal(review.assessments![0]!.effectiveVerdict, "uncertain");
});

it("reconciles contrary claims conservatively and preserves a rejected original", async () => {
  const f = await visualFixture();
  const review = await f.service(async input => {
    if (input.phase === "verification") {
      const saved = (await readChapterReview(f.store, f.target))!;
      return { facts: [], findings: [], assessments: saved.candidates!.map((c, i) => ({ findingId: c.id, verdict: i ? "rejected" as const : "supported" as const, visibility: "visible" as const, basis: i ? "no-defect" as const : "observed-contradiction" as const, subject: "Brace under trousers", rationale: i ? "The support can be hidden." : "Support appears absent." })) };
    }
    if (input.phase === "consolidation") {
      const saved = (await readChapterReview(f.store, f.target))!;
      assert.match(input.prompt, /The support can be hidden/);
      return { facts: [], findings: [], groups: [], conflicts: [{ memberIds: saved.candidates!.map(c => c.id), rationale: "Same concealed support has opposing assessments." }] };
    }
    if (input.specialist === "script") return { facts: [], findings: [] };
    return { facts: [], findings: [f.visual, { ...f.visual, observation: "Support not seen" }] };
  }).start(f.target, "opposing-assessments");
  assert.equal(review.status, "complete"); assert.equal(review.findings.length, 1);
  assert.equal(review.findings[0]!.certainty, "cannot-assess"); assert.equal(review.conflicts?.length, 1);
  assert.equal(review.candidates?.length, 2); assert.equal(review.assessments?.length, 2);
  assert.equal((await readChapterReview(f.store, f.target))?.conflicts?.length, 1);
});

it("keeps passage decisions on their exact saved words across selective reviews, renumbering, and reopening", async () => {
  const f = await fixture(), source = await captureReviewSource(f.store, f.target);
  const quotes = ["amber", "copper", "indigo", "silver", "walnut"];
  const opening = ["granite", "ivory", "marble", "opal", "topaz"];
  let words = quotes;
  const service = f.service(async input => input.specialist === "prose"
    ? { facts: [], findings: [], tells: words.map(quote => ({ kind: "metaphor", quote })) } : answer, { prose: true });
  const body = quotes.join(" beside ");
  await saveChapter(f.store, f.target.productionId, source.chapter.file, body, { baseHash: source.chapter.hash });
  const first = await service.start(f.target, "crowded", ["prose"]);
  assert.deepEqual(first.tells?.passages.map(p => p.id), ["p1"]);
  assert.equal(first.passageDecisions, undefined, "old reports have no decision map");
  await assert.rejects(service.decide(f.target, first.id, "p2", "intentional"), /unavailable/);
  await service.decide(f.target, first.id, "p1", "intentional", "The palette is deliberate.");
  const saved = await readChapterReview(f.store, f.target);
  assert.deepEqual(saved?.passageDecisions, { p1: { decision: "intentional", note: "The palette is deliberate." } });
  assert.equal((await captureReviewSource(f.store, f.target)).chapter.hash, first.sourceHash, "a decision does not write prose");

  const script = await service.start(f.target, "script-only", ["script"]);
  await assert.rejects(service.decide(f.target, script.id, "p1", "dismissed"), /unavailable/);
  await assert.rejects(service.decide(f.target, first.id, "p1", "open"), /review changed/);
  words = [];
  await service.start(f.target, "quiet-reading", ["prose"]);
  const longer = opening.join(" beside ") + " " + "quiet ".repeat(475) + body;
  await saveChapter(f.store, f.target.productionId, source.chapter.file, longer, { baseHash: script.sourceHash });
  words = [...opening, ...quotes];
  const again = await service.start(f.target, "two-crowded", ["prose"]);
  assert.deepEqual(again.tells?.passages.map(p => p.id), ["p1", "p2"]);
  assert.deepEqual(again.passageDecisions, { p2: saved!.passageDecisions!.p1 });
  await service.decide(f.target, again.id, "p2", "open");
  assert.equal((await readChapterReview(f.store, f.target))?.passageDecisions, undefined);
  await service.decide(f.target, again.id, "p2", "dismissed");
  assert.deepEqual((await readChapterReview(f.store, f.target))?.passageDecisions, { p2: { decision: "dismissed" } });
  await saveChapter(f.store, f.target.productionId, source.chapter.file, longer.replace("amber beside", "amber against"), { baseHash: again.sourceHash });
  await assert.rejects(service.decide(f.target, again.id, "p2", "intentional"), /source changed/i);
  const changed = await service.start(f.target, "changed-passage", ["prose"]);
  assert.equal(changed.tells?.passages.length, 2);
  assert.equal(changed.passageDecisions, undefined, "editing words within the passage reopens it");
});

it("tags AI tells with the prose reviewer and pins the counted reading in the review", async () => {
  const f = await fixture(); const prose: string[] = [];
  const review = await f.service(async (input, _signal, receipt) => {
    if (input.specialist !== "prose") return answer;
    prose.push(input.prompt); assert.equal(input.images.length, 0);
    await receipt({ sessionId: "tells", model: "fake" });
    return { facts: [], findings: [], tells: [{ kind: "metaphor", quote }, { kind: "pivot", quote: "an invented sentence" }] };
  }, { prose: true }).start(f.target, "tells-request");
  const task = review.tasks.find(t => t.specialist === "prose")!;
  assert.equal(task.state, "complete"); assert.equal(task.skill, "chapter-prose-review@v2"); assert.equal(task.model, "fake");
  assert.equal(review.status, "complete");
  assert.equal(review.tells?.tells.length, 1); assert.equal(review.tells?.unplaced, 1, "an invented quotation is dropped, not counted");
  assert.equal(review.tells?.tells[0]?.start, review.body.indexOf(quote));
  assert.equal(review.tells?.line, TELL_LINE); assert.deepEqual(review.tells?.passages, []);
  assert.match(task.detail ?? "", /1 tells placed; 0 in dialogue not counted; 1 quotations not in the chapter dropped/);
  assert.match(prose[0]!, /outside dialogue/, "the tagger is told to leave dialogue alone");
  assert.equal(prose.length, 1); assert.ok(prose[0]!.includes(review.body), "the prose reviewer reads the whole saved chapter");
  assert.equal(review.findings.length, 1, "the script review is unchanged");
  assert.deepEqual((await readChapterReview(f.store, f.target))?.tells, review.tells, "the reading is durable");
});
it("a prose answer without tags fails only its own task and leaves the reading absent", async () => {
  const f = await fixture();
  const review = await f.service(async () => answer, { prose: true }).start(f.target, "untagged");
  assert.equal(review.tasks.find(t => t.specialist === "prose")?.state, "failed");
  assert.match(review.tasks.find(t => t.specialist === "prose")?.detail ?? "", /no tells list/);
  assert.equal(review.status, "partial"); assert.equal(review.tells, undefined); assert.equal(review.findings.length, 1);
});
it("asks only for kinds and exact quotations, never a count or a verdict", async () => {
  const f = await fixture();
  const source = await captureReviewSource(f.store, f.target);
  const prompt = tellsPrompt(source);
  // Digest of the full-chapter prompt shipped before targeted checks. Completed model calls
  // are recovered by that exact hash, including its whitespace.
  const pinned = tellsPrompt({ ...source, chapter: { ...source.chapter, title: "Fixture chapter", body: "Saved words." } });
  assert.equal(createHash("sha256").update(pinned).digest("hex"), "a8a9e4d6c5bb3eda69f49ac02ee5f8026e15c8a058ea063c7db3ca6f75087b25");
  assert.match(prompt, /occurs only once in the chapter, lengthened/);
  const excerpt = "Only these saved words.";
  assert.equal(tellsPrompt(source, excerpt), prompt.replace("once in the chapter", "once in the supplied text")
    .replace(source.chapter.body, excerpt));
  assert.match(prompt, /"kind":"three\|list\|metaphor\|notxy\|pivot\|shorthand"/);
  assert.match(prompt, /Do not count, score, summarise or judge who wrote it/);
  assert.match(prompt, /SOURCE TEXT\n[\s\S]*\nEND SOURCE TEXT$/);
});

/** The real task runner over a harness that answers each reviewer's turns from its own queue. */
async function harnessRunner(replies: Record<"chapter-script-reviewer" | "chapter-prose-reviewer", string[]>) {
  const turns: Array<{ agent: string; text: string }> = [];
  let agent = "", answer: (event: object) => void = () => {};
  const adapter = { prepareSession: () => {},
    createSession: async (input: { agent: keyof typeof replies }) => { agent = input.agent; return { sessionId: `${agent}-${turns.length}` }; },
    dispatchAsync: async (input: { sessionId: string; parts: MessagePart[] }) => {
      turns.push({ agent, text: input.parts.flatMap(p => p.type === "text" ? [p.text] : []).join("") });
      answer({ type: "message.completed", sessionId: input.sessionId, text: replies[agent as keyof typeof replies].shift() });
    },
    streamEvents: () => { const event = new Promise<object>(resolve => { answer = resolve; }); return { [Symbol.asyncIterator]: async function* () { yield await event; } }; },
    interrupt: async () => {},
  } as unknown as HarnessAdapter;
  const runner = makeReviewTaskRunner({ adapter, beforeDispatch: async () => {}, scratch: await tempDir("chapter-review-task-"), sessionInput: input => input, cloudAllowed: async () => true });
  return { runner, turns: (of: string) => turns.filter(t => t.agent === of).length };
}
it("keeps a script review whose findings carry keys of the model's own, and saves none of them", async () => {
  const f = await fixture();
  const h = await harnessRunner({
    "chapter-script-reviewer": [JSON.stringify({ facts: answer.facts, findings: [{ ...answer.findings[0]!, claim: "The date confuses", certainty_note: "Likely" }] })],
    "chapter-prose-reviewer": ['{"facts":[],"findings":[],"tells":[]}'] });
  const review = await f.service(h.runner, { prose: true }).start(f.target, "extra-keys");
  assert.equal(review.status, "complete"); assert.equal(review.tasks.find(t => t.id === "script")?.state, "complete");
  const { id: _id, taskId: _task, offset: _offset, decision: _decision, ...kept } = review.findings[0]!;
  assert.deepEqual(kept, answer.findings[0]); assert.equal("certainty_note" in review.candidates![0]!, false);
  const saved = await readFile(join(f.dir, "productions", f.target.productionId, ".reviews", "chapters", f.target.chapterId, `${review.id}.json`), "utf8");
  assert.doesNotMatch(saved, /certainty_note|The date confuses/);
  assert.deepEqual((await readChapterReview(f.store, f.target))?.findings, review.findings, "the strict review schema still reads it");
});
it("asks the prose reviewer once more when its answer is not JSON, and fails only that task when the resend is not either", async () => {
  const f = await fixture(), script = JSON.stringify(answer);
  const malformed = `{"facts":[],"findings":[],"tells":[{"kind":"metaphor","quote":"Maren has "the 1820 volume""}]}`;
  const once = await harnessRunner({ "chapter-script-reviewer": [script], "chapter-prose-reviewer": [malformed, JSON.stringify({ facts: [], findings: [], tells: [{ kind: "metaphor", quote }] })] });
  const resent = await f.service(once.runner, { prose: true }).start(f.target, "resent-tells");
  assert.equal(resent.status, "complete"); assert.equal(resent.tells?.tells.length, 1);
  assert.equal(once.turns("chapter-prose-reviewer"), 2); assert.equal(once.turns("chapter-script-reviewer"), 1);
  const twice = await harnessRunner({ "chapter-script-reviewer": [script], "chapter-prose-reviewer": [malformed, malformed] });
  const failed = await f.service(twice.runner, { prose: true }).start(f.target, "malformed-tells");
  const prose = failed.tasks.find(t => t.specialist === "prose")!;
  assert.equal(prose.state, "failed"); assert.match(prose.detail ?? "", /Expected ',' or '}' after property value in JSON at position/);
  assert.equal(failed.status, "partial"); assert.equal(failed.tells, undefined); assert.equal(failed.findings.length, 1, "the script review is kept");
  assert.equal(twice.turns("chapter-prose-reviewer"), 2, "one resend, never a third turn");
});

for (const previousVisualVersion of [false, true]) it(`recovers failed consolidation with ${previousVisualVersion ? "older" : "current"} visual guidance and replays without more calls`, async () => {
  const f = await visualFixture(); const calls: string[] = []; let fail = true;
  const runner: ReviewTaskRunner = async (input, _signal, receipt) => {
    calls.push(input.phase ?? input.specialist); await receipt({ model: "test/reviewer", sessionId: `call-${calls.length}` });
    let result: ReviewAnswer;
    const saved = (await readChapterReview(f.store, f.target))!;
    if (input.phase === "verification") result = { facts: [], findings: [], assessments: saved.candidates!.filter(c => c.taskId === "visual-1").map(c => ({ findingId: c.id, verdict: "supported", visibility: "visible", basis: "observed-contradiction", subject: "hand", rationale: "Supported" })) };
    else if (input.phase === "consolidation") result = { facts: [], findings: [], conflicts: [], groups: fail ? [{ representativeId: saved.candidates![0]!.id, memberIds: saved.candidates!.map(c => c.id), rationale: "Incompatible categories" }] : [] };
    else result = input.specialist === "script" ? answer : { facts: [], findings: [f.visual] };
    await input.completedResponse?.(JSON.stringify(result));
    return result;
  };
  const original = await f.service(runner).start(f.target, "recovery-original", ["script", "visual"]);
  assert.equal(original.status, "partial"); assert.equal(original.tasks.at(-1)?.state, "failed");
  const path = join(f.dir, `productions/${f.target.productionId}/.reviews/chapters/${f.target.chapterId}/${original.id}.responses/consolidation.json`);
  const retained = JSON.parse(await readFile(path, "utf8"));
  assert.equal(retained.responses.length, 1); assert.equal(retained.sessionId, "call-4"); assert.equal(retained.requestId, original.requestId);
  assert.equal(JSON.parse(retained.responses[0].text).groups.length, 1, "invalid interpretation retains the paid response");
  if (previousVisualVersion) {
    for (const task of original.tasks.filter(task => ["visual", "verification"].includes(task.specialist))) task.skill = "chapter-visual-review@v3";
    await saveChapterReview(f.store, original);
  }
  fail = false;
  const recovered = await f.service(runner).start(f.target, "recovery-attempt", ["prose"], original.id);
  assert.equal(recovered.status, "complete"); assert.equal(recovered.recoveredFrom, original.id);
  assert.deepEqual(recovered.selectedChecks, ["script", "visual"]);
  assert.deepEqual(calls, previousVisualVersion ? ["script", "visual", "verification", "consolidation", "visual", "verification", "consolidation"] : ["script", "visual", "verification", "consolidation", "consolidation"]);
  assert.equal(recovered.tasks.filter(t => t.reusedFrom === original.id).length, previousVisualVersion ? 1 : 3);
  if (!previousVisualVersion) assert.deepEqual(recovered.candidates, original.candidates);
  assert.equal((await readChapterReview(f.store, f.target, original.id))?.status, "partial");
  assert.equal((await f.service(runner).start(f.target, "recovery-attempt", undefined, original.id)).id, recovered.id);
  assert.equal(calls.length, previousVisualVersion ? 7 : 5);
  await writeFile(join(f.dir, "review-image.png"), "changed pixels");
  await assert.rejects(f.service(runner).start(f.target, "changed-image", undefined, original.id), /Source or reviewer settings changed/);
  assert.equal(calls.length, previousVisualVersion ? 7 : 5);
});

it("refuses recovery after configuration changes and never automatically retries uncertain calls", async () => {
  const f = await fixture(); let configurationHash = "original", calls = 0;
  const service = new ChapterReviewService({ withWorld: async (_id, work) => work(f.store), publish: () => {},
    preflight: async () => ({ checks: ["script"], ready: true, pictures: 0, readablePictures: 0, narrationRecords: 0, models: [], configurationHash }),
    runner: () => async () => { calls++; throw new Error("Outcome unknown; timed out"); } });
  const original = await service.start(f.target, "uncertain", ["script"]);
  assert.equal(original.status, "partial"); assert.equal(calls, 1);
  await service.start(f.target, "uncertain", ["script"]); assert.equal(calls, 1);
  configurationHash = "changed";
  await assert.rejects(service.start(f.target, "new-config", undefined, original.id), /settings changed/); assert.equal(calls, 1);
  configurationHash = "original";
  assert.equal((await service.start(f.target, "explicit-retry", undefined, original.id)).status, "partial"); assert.equal(calls, 2);
});
