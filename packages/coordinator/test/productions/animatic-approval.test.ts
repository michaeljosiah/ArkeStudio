import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { animaticDecision, animaticDigest, captureAnimaticRange, latestAnimatic, remakeDifference, retainedMediaPath,
  defaultEffectClip, seedStoryPictureTimeline, ulid, type ClientMessage } from "@arke-studio/contracts";
import { approveAnimatic } from "../../src/productions/animatic-approval.js";
import { reviewFinalScene } from "../../src/productions/final-scene.js";
import { drawingRehearsal, finalSceneForReview, parseFinalSceneReviews, suggestTakeGroups } from "@arke-studio/contracts";
import { reviewReturnFinding } from "../../src/productions/return-finding.js";
import { buildRenderPlan, findingWindow, parseFindingReviews, returnPictureChange, returnRestoration, storyTimelineFingerprint } from "@arke-studio/contracts";
import { applyReturnConform } from "../../src/productions/return-conform.js";
import { applyHumanTimelineCommand, applyTimelineCommand } from "../../src/productions/timeline.js";
import { acceptTake, setTrim } from "../../src/takes/review.js";
import { clearShotFrame } from "../../src/takes/boundary.js";
import { inspectTakeScore } from "../../src/productions/take-request.js";
import { happyWanBody, ReturnPictureSchema, TopviewApprovalSchema, topviewCutScan, topviewReturnReview, type Job, type LedgerEntry, type Take } from "@arke-studio/contracts";
import { TopviewTakes } from "../../src/productions/topview.js";
import { JobQueue, type DispatchClient, type EnqueueInput, type JobQueueOptions } from "../../src/queue/dispatcher.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { parseAgentMediaProbe } from "../../src/media/agent-media-tools.js";
import { decodePng } from "../../src/references/png.js";
import { until } from "../wait.js";
import { WorldStore } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { makeTempWorld } from "../world/helpers.js";
import { deliveryProbe } from "./dialogue-return.js";
import { checkTopviewRestart } from "./topview-restart.js";
import { newId, SceneSchema, stageSourceFingerprintInput, STAGE_CAMERA_EVALUATOR_VERSION } from "@arke-studio/contracts";
import { QueryLeaseRegistry } from "../../src/world-chat/lease.js";
import { WorldChatRetrieval } from "../../src/world-chat/retrieval.js";
import { WorldChatAttachmentStore } from "../../src/world-chat/attachments.js";
import { WorldChatCheckReceiptSchema } from "@arke-studio/contracts";
import { WorldChatTargetReads } from "../../src/world-chat/target-reads.js";
import { animaticFence, animaticRows, filmReviewLink } from "../../src/world-chat/animatic-read.js";
import { currentWorldObservation } from "../../src/world-chat/actions.js";
import { assembleScene } from "./assemble.js";
import { toneWav } from "./music-world.js";

const testKey = async () => "account:test-credential";

function offlineQueue(dir: string, service: TopviewTakes, ledger: LedgerEntry[],
  costCreditMicros: number, submit: DispatchClient["submit"]): JobQueueOptions {
  return { journalPath: join(dir, "jobs.jsonl"), getKey: testKey,
    clients: { topview: {
      declarations: { supportsIdempotencyKey: false, holdUncertainSubmit: true, supportsLookupByKey: false, supportsListRecent: false, reportsCost: true },
      submit,
      async poll() { return { state: "succeeded", costCreditMicros }; },
      async fetchArtifacts() {
        const data = Uint8Array.from(["ftyp", "moov", "mdat"].flatMap(name => [0, 0, 0, 8, ...Buffer.from(name)]));
        return [{ name: "take.mp4", contentType: "video/mp4", data }];
      },
      async cancel() { throw new Error("Unavailable"); },
    } },
    admit: async input => service.admits(input) ? { ok: true } : { ok: false, reason: "No approval" },
    prepareTopview: job => service.prepare(job), emit: () => {}, onProviderFault: () => {},
    ledger: { readJobIds: async () => new Set(), has: async () => false, append: async row => { ledger.push(row); } },
    landInWorld: async (_, action) => { await action(dir); return true; },
    pollIntervalMs: 5, baseIntervalMs: 1,
  };
}

function pictureStrip(flashAt?: number, changeAt?: number) {
  return {
    probe: async () => parseAgentMediaProbe(Buffer.from(JSON.stringify({ format: { duration: 4 },
      streams: [{ index: 0, codec_type: "video", width: 32, height: 18 }] }))),
    grayFrames: async () => ({ width: 32, height: 18, fps: 24,
      times: Array.from({ length: 96 }, (_, i) => i / 24),
      frames: Array.from({ length: 96 }, (_, i) => {
        const frame = new Uint8Array(32 * 18).fill(i === flashAt ? 255 : 20);
        if (changeAt !== undefined && i >= changeAt && i < changeAt + 3) frame.fill(140, 128, 192);
        return frame;
      }) }),
  };
}

it("lists the cast and room repairs in Production Chat before layout, without sharing the script or files (#3829)", async t => {
  const store = await WorldStore.open(await makeTempWorld());
  t.after(() => store.close());
  const bundle = structuredClone(store.getBundle());
  const scene = bundle.productions.find(p => p.meta.id === "saltlight")!.scenes.find(s => s.id === "sc_04")!;
  assert.ok("shots" in scene);
  const shot = scene.shots[0]!;
  shot.description = "Maren Kest waits with the unopened letter.";
  const lease = new QueryLeaseRegistry(() => store.worldId).mint({ worldId: store.worldId, conversationId: newId("cv"), runId: newId("run") });
  const read = async (page = {}) => (await new WorldChatTargetReads().call(lease, bundle, "get_scene_animatic",
    { productionId: "saltlight", sceneId: scene.id, ...page })).result;
  const before = await read();
  const advice = JSON.stringify(before.items);
  assert.match(advice, /"status":"unavailable"/);
  assert.match(advice, /Maren Kest is named but off screen/);
  assert.match(advice, /body reference, costume/);
  assert.match(advice, /room picture/);
  assert.doesNotMatch(advice, /unopened letter|head-front|\.png|references\//);
  const page = await read({ limit: 1 });
  assert.ok(page.nextCursor);
  bundle.referenceKits = [];
  await assert.rejects(read({ cursor: page.nextCursor, limit: 1 }), /changed|cursor/i);
  assert.match(JSON.stringify((await read()).items), /main photo, body reference, costume/);
  shot.description = "@maren-kest waits.";
  assert.doesNotMatch(JSON.stringify((await read()).items), /named but off screen/);
});

it("keeps the chosen Stage picture and both approvals across reopen, Undo and Redo (#3822, #3823)", async t => {
  const dir = await makeTempWorld();
  const root = join(dir, "productions", "saltlight");
  const sceneFile = join(root, "scenes", "04-the-verse-rises.json");
  const drawingId = "ar_01J8G0000000000000000000ZY", blockoutId = "ar_01J8G0000000000000000000ZX";
  const scene = SceneSchema.parse({ ...JSON.parse(await readFile(sceneFile, "utf8")),
    shots: [{ id: "sh_12", number: 12, title: "The gate", description: "Empty gate", durationSec: 4,
      staging: { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] } }] });
  delete scene.inherits;
  const shot = scene.shots[0]!;
  const railId = "ar_01J8G0000000000000000000ZV";
  const rail = { ...structuredClone(shot), id: "sh_11", number: 11, title: "The rail" };
  scene.shots.unshift(rail);
  shot.staging!.playblast = { artifactId: blockoutId, evaluatorVersion: STAGE_CAMERA_EVALUATOR_VERSION, version: 1,
    durationSec: 4, aspect: "16:9", sourceFingerprint: sha256(stageSourceFingerprintInput(scene, shot, "16:9")).slice(7) };
  rail.staging!.playblast = { ...shot.staging!.playblast, artifactId: railId,
    sourceFingerprint: sha256(stageSourceFingerprintInput(scene, rail, "16:9")).slice(7) };
  await writeFile(sceneFile, JSON.stringify(scene));
  const bytes = Buffer.from("Stage movie for retention");
  for (const [id, file, data, owner] of [[drawingId, "gate.png", Buffer.from("gate"), shot.id],
    [blockoutId, "gate.mp4", bytes, shot.id], [railId, "rail.mp4", Buffer.from("rail"), rail.id]] as const) {
    const path = join(dir, "artifacts", file);
    await writeFile(path, data);
    await writeFile(path + ".json", JSON.stringify({ id, file, hash: sha256(data), links: ["saltlight", scene.id, owner],
      production: "saltlight", created: "2026-08-01T00:00:00Z", ...(id === drawingId ? { kind: "image", origin: { by: "user" } }
        : { kind: "video", origin: { by: "system", producedBy: "stage:" + owner },
          mediaInfo: { durationSec: 4, frameRate: 30, width: 1280, height: 720, hasAudio: false } }) }));
  }
  await writeFile(join(root, "selections.json"), JSON.stringify({ sh_12: { trimInSec: 0, startFrameArtifactId: drawingId } }));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const { timeline } = await assembleScene(store, "saltlight", scene.id);
  const review = (sourceId: string) => {
    const capture = captureAnimaticRange(production(), store.getBundle().artifacts, scene.id);
    if (!capture.ok) throw new Error(capture.reason);
    assert.equal(capture.range.slots[1]?.sourceId, sourceId);
    const decision = animaticDecision(production(), capture.range);
    if (!decision.ok) throw new Error(decision.reason);
    return { kind: "approve-animatic", worldId: store.worldId, productionId: "saltlight", sceneId: scene.id,
      requestId: ulid(), previousId: latestAnimatic(production(), scene.id)?.requestId ?? null,
      expectedDigest: sha256(decision.snapshot) } satisfies ClientMessage;
  };
  const first = review(drawingId);
  const lease = new QueryLeaseRegistry(() => store.worldId).mint({ worldId: store.worldId, conversationId: newId("cv"), runId: newId("run") });
  const read = async (cursor?: string) => {
    const args = { productionId: "saltlight", sceneId: scene.id, limit: 1, ...(cursor ? { cursor } : {}) };
    const { result } = await new WorldChatTargetReads().call(lease, store.getBundle(), "get_scene_animatic", args);
    assert.equal(result.target.id, "saltlight:sc_04:animatic");
    assert.equal(currentWorldObservation(store, "scenes", result.target.id)?.fence, result.observedRevisionOrDigest);
    assert.doesNotMatch(JSON.stringify(result.items), /gate\.mp4|\.png|snapshot|artifacts\/|transcript|prompt/);
    return result;
  };
  const draft = await read();
  assert.match(JSON.stringify(draft.items), /"status":"unapproved"/);
  assert.doesNotMatch(JSON.stringify(draft.items), /finalReview/);
  await approveAnimatic(store, first);
  await assert.rejects(read(draft.nextCursor!), /cursor|changed/i);
  const approvedRead = await read();
  assert.match(JSON.stringify(approvedRead.items), /"status":"approved"/);
  assert.match(JSON.stringify(approvedRead.items), /"finalReview":"blocked"/);
  assert.match(JSON.stringify(approvedRead.items), /"footageIssue":\{"shotId":"sh_11","frame":0,"reason":"Replace the Stage blockout with footage\."/);
  assert.match(JSON.stringify((await read(approvedRead.nextCursor!)).items), /"picture":"drawing"/);
  await t.test("shows the Cut continuity reminder without sharing the notes or blocking approval (#3823, #3829)", async () => {
    const bundle = structuredClone(store.getBundle());
    const film = bundle.productions.find(item => item.meta.id === "saltlight")!;
    const page = film.scenes.find(item => item.id === scene.id)!;
    assert.ok("shots" in page);
    const [before, after] = page.shots;
    before!.whereabouts = { ends: "@case at the private gate" };
    after!.whereabouts = { opens: "@case inside the carriage" };
    const query = async (cursor?: string) => (await new WorldChatTargetReads().call(lease, bundle, "get_scene_animatic",
      { productionId: "saltlight", sceneId: scene.id, limit: 1, ...(cursor && { cursor }) })).result;
    const status = await query();
    assert.match(JSON.stringify(status.items), /"status":"approved"/);
    assert.notEqual(status.observedRevisionOrDigest, approvedRead.observedRevisionOrDigest);
    await assert.rejects(query(approvedRead.nextCursor!), /cursor|changed/i);
    const check = await query(status.nextCursor!);
    assert.deepEqual(check.items, [{ kind: "continuity", advisory: true, beforeShotId: "sh_11", shotId: "sh_12",
      startFrame: 95, endFrame: 97, changes: 1 }]);
    assert.match(JSON.stringify((await query(check.nextCursor!)).items), /"picture":"drawing"/);
    after!.whereabouts.jump = true;
    assert.equal((await query()).observedRevisionOrDigest, approvedRead.observedRevisionOrDigest);
    await assert.rejects(query(check.nextCursor!), /cursor|changed/i);
  });
  const clipId = timeline.tracks.find(track => track.kind === "picture")!.clips[1]!.id;
  const choice = (id: string) => ({ kind: "commands", sourceFingerprint: storyTimelineFingerprint(production()),
    baseRevision: timeline.revision, commands: [{ kind: "choose-animatic-picture", picture: "blockout", clipId, drawingId, blockoutId: id }] } as const);
  await assert.rejects(applyTimelineCommand(store, "saltlight", choice(blockoutId)), /Animatic inspector/);
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", choice(drawingId)), /rehearsal pictures changed/);
  const stage = choice(blockoutId);
  await applyHumanTimelineCommand(store, "saltlight", { ...stage, commands: [...stage.commands,
    { kind: "picture-fade", clipId, inFrames: 8, outFrames: 6 }] });
  const moved = await read();
  assert.match(JSON.stringify(moved.items), /"status":"changed"/);
  assert.match(JSON.stringify((await read(moved.nextCursor!)).items), /"picture":"blockout"/);
  const second = review(blockoutId);
  assert.notEqual(second.expectedDigest, first.expectedDigest);
  const path = join(dir, "artifacts", "gate.mp4");
  await rename(path, path + ".away");
  await assert.rejects(approveAnimatic(store, second));
  assert.equal(production().animaticApprovals?.length, 1);
  await rename(path + ".away", path);
  await approveAnimatic(store, second);
  await store.close();
  store = await WorldStore.open(dir);
  assert.equal(review(blockoutId).expectedDigest, second.expectedDigest);
  const saved = latestAnimatic(production(), scene.id)!;
  assert.match(JSON.stringify((await read()).items), /"status":"approved"/);
  assert.deepEqual(await readFile(join(dir, retainedMediaPath(saved, "artifacts/gate.mp4")!)), bytes);
  const completed: Job[] = [], ledger: LedgerEntry[] = [];
  await t.test("rechecks the chosen Stage movie and settles one camera request once (#3824, #3826)", async sub => {
    const inspection = { kind: "inspect-take-score", worldId: store.worldId, productionId: "saltlight", sceneId: scene.id,
      approvalId: saved.requestId, requestId: ulid(), resolution: 720, clipIds: [clipId] } satisfies ClientMessage;
    const camera = { ...inspection, cameraClipId: clipId };
    assert.ok(!(await inspectTakeScore(store, inspection, true)).ok, "choosing Stage to play grants no camera reference");
    assert.ok(!(await inspectTakeScore(store, camera)).ok, "image-only route");
    assert.ok(!(await inspectTakeScore(store, { ...camera, cameraClipId: "other" }, true)).ok);
    const spoken = await inspectTakeScore(store, { ...camera, sound: "checked-return-or-master" }, true);
    if (spoken.ok) assert.fail("A camera choice cannot supply dialogue for a silent shot");
    assert.match(spoken.reason, /complete, separate readings/);
    const result = await inspectTakeScore(store, camera, true);
    if (!result.ok) assert.fail(result.reason);
    const { request, digest } = result;
    const movie = request.inputVideos?.[0];
    assert.equal(request.sound, "mute-return-keep-master");
    assert.match(request.prompt, /do not add speech/i);
    const retained = retainedMediaPath(saved, "artifacts/gate.mp4")!;
    assert.equal(movie?.durationSec, 4);
    assert.equal(movie?.digest, sha256(bytes));
    assert.equal(movie?.bindings[0]?.path, retained);
    assert.equal(movie?.bindings[0]?.shotId, "sh_12");
    assert.equal(request.inputImages.some(item => item.bindings.some(b => b.role === "composition")), false);
    assert.match(request.prompt, /<<<Video1>>> camera for shot 12/);
    assert.match(request.prompt, /blocks must not appear/i);
    assert.equal(request.estimate.totalHundredths, 400);
    let enabled = false, prices = 0, submissions = 0;
    const service = new TopviewTakes({ store: () => store, key: testKey, supportsCamera: () => enabled,
      pricing: () => async (_, scored) => {
        prices++;
        assert.deepEqual(scored, request);
        return { account: sha256("account"), payableMicros: 3000000, listMicros: 3000000, balanceMicros: 6000000 };
      },
      enqueue: (input: EnqueueInput): Promise<Job> => queue.enqueue(input) });
    const options = offlineQueue(dir, service, ledger, 2400000, async (_, req) => {
      const permit = req.topview!;
      assert.deepEqual(permit.decision.request, request);
      assert.deepEqual(permit.bytes.get(sha256(bytes)), bytes);
      assert.ok(!permit.bytes.has(sha256(Buffer.from("gate"))));
      enabled = false;
      await assert.rejects(permit.revalidate(), /camera|clip/i);
      enabled = true;
      await permit.revalidate();
      await writeFile(join(dir, retained), Buffer.alloc(bytes.length, 66));
      await assert.rejects(permit.revalidate(), /media changed/i);
      await writeFile(join(dir, retained), bytes);
      await permit.revalidate();
      const body = happyWanBody(permit.decision.request, hash => "handle-" + hash);
      assert.deepEqual(body.inputVideos, [{ name: "Video1", fileId: "handle-" + sha256(bytes) }]);
      assert.equal(body.generatingCount, 1);
      submissions++;
      return { remoteId: "camera", acceptedAt: new Date().toISOString() };
    });
    const queue = new JobQueue({ ...options, onTerminal: async job => { completed.push(job); } });
    await queue.start();
    sub.after(() => queue.dispose());
    const check = { ...camera, kind: "quote-topview", digest, reviewedRightsAndLikenesses: true } as const;
    assert.equal((await service.run(check)).kind, "refused");
    assert.equal(prices, 0);
    enabled = true;
    const approved = await service.run(check);
    if (approved.kind !== "quote") assert.fail(JSON.stringify(approved));
    const approve = (quoteId: string) => service.run({ kind: "approve-topview-take", requestId: ulid(),
      worldId: store.worldId, productionId: "saltlight", digest, quoteId, payableMicros: 3000000, budgetMicros: 4000000,
      microUsdPerCredit: 50000, reviewedRightsAndLikenesses: true, allowUploadAndSpend: true, acceptsUnreservedPrice: true });
    await writeFile(path, Buffer.alloc(bytes.length, 65));
    assert.equal((await approve(approved.quote.id)).kind, "refused");
    assert.equal(prices, 1);
    assert.equal(queue.listJobs().length, 0);
    await writeFile(path, bytes);
    const fresh = await service.run(check);
    if (fresh.kind !== "quote") assert.fail(JSON.stringify(fresh));
    assert.equal((await approve(fresh.quote.id)).kind, "queued");
    assert.equal((await approve(fresh.quote.id)).kind, "refused");
    assert.equal(queue.listJobs().length, 1);
    await until(() => completed.length > 0, "Stage camera return");
    assert.equal(completed[0]!.status, "succeeded", completed[0]!.error ?? "Missing camera return");
    assert.equal(submissions, 1);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0]!.jobId, completed[0]!.id);
    assert.equal(ledger[0]!.actualMicroUsd, 120000);
  });
  await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: timeline.revision + 1 });
  assert.equal(review(drawingId).expectedDigest, first.expectedDigest);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: timeline.revision + 2 });
  assert.equal(review(blockoutId).expectedDigest, second.expectedDigest);
  assert.equal(production().animaticApprovals?.length, 2);
  assert.equal(production().selections.sh_12?.startFrameArtifactId, drawingId);

  // Re-export the move after clearing the drawing. Neither action chooses a substitute.
  assert.deepEqual(await clearShotFrame(store, "saltlight", shot.id), { ok: true, cleared: true });
  assert.equal(production().selections.sh_12?.startFrameArtifactId, null);
  assert.equal(review(blockoutId).expectedDigest, second.expectedDigest);
  await t.test("places a muted return over a chosen Stage movie, then restores that exact choice after reopen (#3827)", async () => {
    const [take] = await recordTakesFromJob(store, completed[0]!, ledger[0]!.actualMicroUsd, {
      mediaProbe: { durationSec: async () => 4, info: async () => ({ durationSec: 4, hasVideo: true, hasAudio: true }) },
      boardCuts: async () => ({ durationSec: 4, cuts: [] }),
      pictureTools: pictureStrip(),
    });
    assert.ok(take);
    assert.deepEqual(take.params.topviewScoreChanges, [], "rebuild with the ordered Stage camera even after clearing the unused drawing");
    const picture = () => {
      const cut = production().timeline;
      if (cut?.status !== "ready") throw new Error("Missing saved Cut");
      return cut.timeline.tracks.find(track => track.kind === "picture")!.clips[1]!;
    };
    const previous = picture();
    assert.deepEqual(previous.fade, { inFrames: 8, outFrames: 6 });
    const returned = topviewReturnReview(production(), take, shot.id, store.getBundle().artifacts)!;
    const change = returnPictureChange(production(), returned, clipId, 0);
    assert.ok(change);
    const apply = () => applyReturnConform(store, { kind: "apply-return-conform", worldId: store.worldId, productionId: "saltlight",
      requestId: ulid(), groupId: clipId, sourceId: take.id, sourceInFrame: 0, expectedDigest: change.expectedDigest });
    await writeFile(path, Buffer.alloc(bytes.length, 67));
    await assert.rejects(apply(), /approved media changed/);
    assert.equal(production().selections.sh_12?.acceptedTakeId, undefined);
    await writeFile(path, bytes);
    await apply();
    await store.close();
    store = await WorldStore.open(dir);
    assert.equal(production().selections.sh_12?.acceptedTakeId, take.id);
    assert.deepEqual(picture(), { ...previous, audio: "mute" });
    assert.ok(topviewReturnReview(production(), take, shot.id, store.getBundle().artifacts)?.remake);
    const returnedRead = await read();
    assert.match(JSON.stringify(returnedRead.items), /"status":"approved"/);
    const firstGroup = await read(returnedRead.nextCursor!);
    assert.match(JSON.stringify(firstGroup.items), /sh_11/);
    assert.doesNotMatch(JSON.stringify(firstGroup.items), /sh_12/, "a retake still needs the approved Stage movie");
    assert.ok(firstGroup.nextCursor);
    const group = await read(firstGroup.nextCursor);
    assert.match(JSON.stringify(group.items), /"picture":"footage","approvedReference":"blockout"/);
    assert.doesNotMatch(JSON.stringify(group.items), /"approvedReference":"drawing"/);
    const plan = returnRestoration(production(), take.id, shot.id);
    assert.ok(plan);
    await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: plan.baseRevision, requestId: ulid(),
      restoreReturn: { takeId: take.id, shotId: shot.id, timelineHash: plan.timelineHash } });
    assert.deepEqual(picture(), previous);
    assert.equal(production().selections.sh_12?.startFrameArtifactId, null);
    await assert.rejects(read(returnedRead.nextCursor!), /cursor|changed/i);
    const railGroup = await read((await read()).nextCursor!);
    const restored = await read(railGroup.nextCursor!);
    assert.match(JSON.stringify(restored.items), /"picture":"blockout"/);
    assert.doesNotMatch(JSON.stringify(restored.items), /approvedReference/);
    assert.equal(review(blockoutId).expectedDigest, second.expectedDigest);
    assert.equal(production().takes.find(item => item.id === take.id)?.cost.actualMicroUsd, 120000);
    assert.equal(ledger.length, 1);
  });
  const replacement = "ar_01J8G0000000000000000000ZW";
  shot.staging!.playblast!.artifactId = replacement;
  const info = JSON.parse(await readFile(path + ".json", "utf8"));
  const replacementBytes = Buffer.from("new Stage movie");
  await writeFile(join(dir, "artifacts", "gate-new.mp4"), replacementBytes);
  await store.commit({ kind: "stage-playblast", source: "test", files: [
    { path: "productions/saltlight/scenes/04-the-verse-rises.json", action: "replace",
      baseHash: sha256(await readFile(sceneFile)), content: JSON.stringify(scene) },
    { path: "artifacts/gate-new.mp4.json", action: "create", baseHash: null, content: JSON.stringify({
      ...info, id: replacement, file: "gate-new.mp4", hash: sha256(replacementBytes), supersedes: blockoutId }) },
  ] });
  const current = production().timeline;
  assert.ok(current?.status === "ready");
  const baseRevision = current.timeline.revision;
  const stale = { ...choice(replacement), baseRevision };
  const replace = { ...stale, commands: [{ ...stale.commands[0], drawingId: null }] } as const;
  const capture = () => captureAnimaticRange(production(), store.getBundle().artifacts, scene.id);
  const gap = capture();
  assert.ok(!gap.ok && gap.pictureGaps?.[0]?.repair.includes("Use new blockout"));
  assert.equal(gap.pictureGaps?.[0]?.replacementClipId, clipId);
  const missing = await read();
  assert.match(JSON.stringify(missing.items), /"status":"unavailable"/);
  assert.deepEqual((await read(missing.nextCursor!)).items, [{ kind: "picture-gap", ...gap.pictureGaps![0] }]);
  await assert.rejects(applyTimelineCommand(store, "saltlight", replace), /Animatic inspector/);
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", stale), /rehearsal pictures changed/);
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { ...replace,
    commands: [{ ...replace.commands[0], picture: "drawing" }] }), /replacement blockout/);
  await applyHumanTimelineCommand(store, "saltlight", replace);
  const third = review(replacement);
  assert.notEqual(third.expectedDigest, second.expectedDigest);
  await store.close();
  store = await WorldStore.open(dir);
  assert.equal(review(replacement).expectedDigest, third.expectedDigest);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: baseRevision + 1 });
  assert.equal(capture().ok, false);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: baseRevision + 2 });
  assert.equal(review(replacement).expectedDigest, third.expectedDigest);
  assert.equal(production().animaticApprovals?.length, 2);
  assert.deepEqual(await readFile(join(dir, retainedMediaPath(saved, "artifacts/gate.mp4")!)), bytes);
});

it("keeps the previous scene's picture only when its crossfade reaches this approval (#3823)", async t => {
  const dir = await makeTempWorld();
  const root = join(dir, "productions", "saltlight");
  const file = join(root, "scenes", "04-the-verse-rises.json");
  const scene = JSON.parse(await readFile(file, "utf8"));
  scene.shots = [{ id: "sh_12", number: 12, title: "The gate", description: "Empty gate", durationSec: 4 }];
  await writeFile(file, JSON.stringify(scene));
  const selections: Record<string, unknown> = {};
  for (const shot of ["sh_06", "sh_07", "sh_12"]) {
    const id = "ar_" + ulid();
    const path = join(dir, "artifacts", shot + ".png");
    await writeFile(path, shot);
    await writeFile(path + ".json", JSON.stringify({ id, kind: "image", file: shot + ".png", hash: sha256(shot),
      origin: { by: "user" }, links: [], created: "2026-08-01T00:00:00Z" }));
    selections[shot] = { trimInSec: 0, startFrameArtifactId: id };
  }
  await writeFile(join(root, "selections.json"), JSON.stringify(selections));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const timeline = seedStoryPictureTimeline(production());
  const track = timeline.tracks.find(item => item.kind === "picture")!;
  const clip = (id: string) => track.clips.find(c => c.source.kind === "shot" && c.source.shotId === id)!;
  timeline.transitions = [{ type: "crossfade", trackId: track.id, leftClipId: clip("sh_07").id,
    rightClipId: clip("sh_12").id, durationFrames: 12, protectJoin: false, protectDuration: false }];
  await store.gateOp(() => store.commitUnserialised({ kind: "edit-timeline", source: "user", files: [{
    path: "productions/saltlight/timeline.json", content: JSON.stringify(timeline) + "\n", action: "create", baseHash: null,
  }] }));
  const cut = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
  if (!cut.ok) throw new Error(cut.reason);
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  assert.deepEqual(cut.range.plan.effectRender!.pictureLayers.map(p => p.path), ["artifacts/sh_07.png", "artifacts/sh_12.png"]);
  await t.test("reports an unplaced shot to Production Chat without inventing Cut frames (#3823)", () => {
    const world = structuredClone(store.getBundle());
    const film = world.productions.find(item => item.meta.id === "saltlight")!;
    const page = film.scenes.find(item => item.id === "sc_04")!;
    if (!("shots" in page)) throw new Error("Expected a shot fixture");
    page.shots.push({ ...page.shots[0]!, id: "sh_13", number: 13 });
    const rows = animaticRows(world, "saltlight", "sc_04");
    assert.deepEqual(rows.find(row => row.key === "unplaced:sh_13")?.value, {
      kind: "unplaced-shot", shotId: "sh_13", number: 13, repair: "Place the shot on Picture or review the scene layout.",
    });
    assert.ok(!rows.some(row => row.key.startsWith("empty:")));
  });
  await t.test("locates pending visual targets and audio reactions only where they reach the scene (#3823)", () => {
    const world = structuredClone(store.getBundle());
    const film = world.productions.find(item => item.meta.id === "saltlight")!;
    assert.ok(film.timeline?.status === "ready");
    const { startFrame, endFrame } = cut.range;
    const outside = defaultEffectClip({ id: "cl_outside", lineageId: "ef_before", preset: "snow", seed: 2,
      startFrame: startFrame - 5, durationFrames: 5, target: { kind: "picture-track", trackId: "tr_gone" } });
    const rain = defaultEffectClip({ id: "cl_rain", lineageId: "ef_rain", preset: "rain", seed: 4,
      startFrame: startFrame - 2, durationFrames: 6, target: { kind: "visual-clip", clipId: "cl_gone" } });
    const smoke = defaultEffectClip({ id: "cl_smoke", lineageId: "ef_smoke", preset: "smoke", seed: 6,
      startFrame: endFrame - 1, durationFrames: 1 });
    smoke.audioInput = { kind: "composition-mix" };
    smoke.reaction.enabled = true;
    film.timeline.timeline.tracks.push({ id: "tr_fx", name: "Weather", kind: "effect", order: 9,
      clips: [], muted: false, effects: [smoke, rain, outside] });
    const inspect = () => {
      const captured = captureAnimaticRange(film, world.artifacts, "sc_04");
      if (!captured.ok) throw new Error(captured.reason);
      return animaticDecision(film, captured.range);
    };
    const held = inspect();
    assert.ok(!held.ok);
    assert.deepEqual(held.issues.map(issue => [issue.startFrame, issue.endFrame]), [
      [startFrame, startFrame + 4], [endFrame - 1, endFrame],
    ]);
    assert.match(held.issues[0]!.reason, /Rain.*Visual target/);
    assert.match(held.issues[1]!.reason, /Smoke.*React to audio/);
    const chat = animaticRows(world, "saltlight", "sc_04").filter(row => row.key.startsWith("check:"));
    assert.deepEqual(chat.map(row => row.value), held.issues.map(issue => ({ kind: "check", shotId: undefined, ...issue })));
    rain.target = { kind: "composition" };
    smoke.reaction.enabled = false;
    assert.ok(inspect().ok, "the earlier missing target cannot block this scene");
  });
  const request = { kind: "approve-animatic", requestId: ulid(), worldId: store.worldId, productionId: "saltlight",
    sceneId: "sc_04", expectedDigest: await animaticDigest(decision.snapshot), previousId: null } satisfies ClientMessage;
  const neighbour = join(dir, "artifacts", "sh_07.png");
  const fade = `Picture · Cut frames ${cut.range.startFrame}–${cut.range.startFrame + 5}`;
  await rename(neighbour, neighbour + ".offline");
  await assert.rejects(approveAnimatic(store, request), (error: Error) => {
    assert.ok(error.message.includes(fade), error.message);
    assert.match(error.message, /Restore/);
    assert.doesNotMatch(error.message, /sh_07|artifacts|offline|[\\/]/);
    return true;
  });
  await rename(neighbour + ".offline", neighbour);
  await writeFile(neighbour, "replacement");
  await assert.rejects(approveAnimatic(store, request), new RegExp(fade + ".*changed on disk"));
  assert.equal(latestAnimatic(production(), "sc_04") ?? null, null);
  await writeFile(neighbour, "sh_07");
  await approveAnimatic(store, request);
  await store.close();
  store = await WorldStore.open(dir);
  const saved = latestAnimatic(production(), "sc_04")!;
  assert.equal(saved.media.length, 2);
  assert.equal(retainedMediaPath(saved, "artifacts/sh_06.png"), null);
  assert.equal(await readFile(join(dir, retainedMediaPath(saved, "artifacts/sh_07.png")!), "utf8"), "sh_07");
});

it("requires the exact separated effects and room heard in the scene, then retains those bytes (#3828)", async t => {
  const dir = await makeTempWorld();
  const root = join(dir, "productions", "saltlight");
  const file = join(root, "scenes", "04-the-verse-rises.json");
  const scene = JSON.parse(await readFile(file, "utf8"));
  scene.shots = [{ id: "sh_12", number: 12, title: "The gate", description: "Empty gate", durationSec: 4 }];
  await writeFile(file, JSON.stringify(scene));
  const origin = { by: "user" }, created = "2026-08-01T00:00:00Z", links: string[] = [];
  const id = "ar_" + ulid();
  const picture = join(dir, "artifacts", "gate.png");
  await writeFile(picture, "gate");
  await writeFile(picture + ".json", JSON.stringify({ id, kind: "image", file: "gate.png", hash: sha256("gate"), origin, links, created }));
  await writeFile(join(root, "selections.json"), JSON.stringify({ sh_12: { trimInSec: 0, startFrameArtifactId: id } }));
  const stems = await Promise.all(["effects", "room", "dialogue", "muted", "earlier"].map(async (name, i) => {
    const kept = i < 3 ? name : "effects";
    const artifactId = "ar_" + ulid(), bytes = toneWav(1 + i), hash = sha256(bytes);
    const sound = join(dir, "artifacts", name + ".wav");
    await writeFile(sound, bytes);
    await writeFile(sound + ".json", JSON.stringify({ id: artifactId, kind: "audio", file: name + ".wav",
      hash: hash.slice(0, 23), origin, links, created, mediaInfo: { durationSec: 1 + i, hasAudio: true, audioSampleRateHz: 48000 },
      generation: { source: "stem", name, kept, productionId: "saltlight", from: { kind: "artifact", artifactId: id },
        inSec: 0, durationSec: 1 + i, prompt: "Split", provider: "test", model: "test", estimatedMicroUsd: 0, costMicroUsd: 0 } }));
    return { name, artifactId, hash, bytes, sound };
  }));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const timeline = seedStoryPictureTimeline(production());
  const start = timeline.tracks.flatMap(track => track.clips).find(clip => clip.source.kind === "shot" && clip.source.shotId === "sh_12")!.startFrame;
  for (const [index, { name, artifactId }] of stems.entries()) {
    timeline.tracks.push({ id: `tr_${name}`, name, order: 20 + index, kind: "audio", muted: name === "muted", clips: [
      { id: `cl_${name}`, startFrame: start - (name === "earlier" ? 1 : 0), durationFrames: 1, sourceInFrames: 0,
        source: { kind: "artifact", artifactId, label: name } },
    ] });
  }
  await store.gateOp(() => store.commitUnserialised({ kind: "edit-timeline", source: "user", files: [{
    path: "productions/saltlight/timeline.json", content: JSON.stringify(timeline) + "\n", action: "create", baseHash: null,
  }] }));
  const cut = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
  if (!cut.ok) throw new Error(cut.reason);
  assert.deepEqual(cut.range.sources.flatMap(source => source.separated ?? []).sort(), ["effects", "room"]);
  const bundle = structuredClone(store.getBundle());
  const edited = bundle.productions.find(item => item.meta.id === "saltlight")!;
  assert.ok(edited.timeline?.status === "ready");
  const fence = () => animaticFence(bundle, "saltlight", "sc_04");
  const original = fence();
  const { tracks } = edited.timeline.timeline;
  const mark = (name: string) => { tracks.find(track => track.id === "tr_" + name)!.temporary = true; };
  mark("muted");
  mark("earlier");
  assert.equal(fence(), original);
  mark("room");
  const temporary = animaticRows(bundle, "saltlight", "sc_04").filter(row => row.key.startsWith("temporary:"));
  assert.deepEqual(temporary.map(row => row.value), [{ kind: "temporary-sound", clipId: "cl_room", startFrame: start, endFrame: start + 1 }]);
  const partial = structuredClone(bundle);
  const page = partial.productions.find(item => item.meta.id === "saltlight")!.scenes.find(item => item.id === "sc_04")!;
  if (!("shots" in page)) throw new Error("Expected shots");
  page.shots.push({ ...page.shots[0]!, id: "sh_42", number: 42 });
  const incomplete = animaticRows(partial, "saltlight", "sc_04");
  assert.ok(incomplete.some(row => row.key === "unplaced:sh_42"));
  assert.deepEqual(incomplete.filter(row => row.key.startsWith("temporary:")), temporary);
  assert.notEqual(fence(), original);
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const request = { kind: "approve-animatic", requestId: ulid(), worldId: store.worldId, productionId: "saltlight",
    sceneId: "sc_04", expectedDigest: await animaticDigest(decision.snapshot), previousId: null } satisfies ClientMessage;
  const speechFree = stems.slice(0, 2).map(({ artifactId, hash }) => ({ artifactId, hash }));
  await assert.rejects(approveAnimatic(store, request), /Listen to each/);
  await assert.rejects(approveAnimatic(store, { ...request, speechFree: [speechFree[0]!, speechFree[0]!] }), /Listen to each/);
  await assert.rejects(approveAnimatic(store, { ...request, speechFree: speechFree.map(item => ({ ...item, hash: sha256("other") })) }), /Listen again/);
  await writeFile(stems[1]!.sound, "other");
  await assert.rejects(approveAnimatic(store, { ...request, speechFree }),
    new RegExp("Room · Cut frame " + start + " · .*changed on disk.*Restore"));
  assert.equal(production().animaticApprovals?.length ?? 0, 0);
  await writeFile(stems[1]!.sound, stems[1]!.bytes);
  await approveAnimatic(store, { ...request, speechFree });
  await store.close();
  store = await WorldStore.open(dir);
  const saved = latestAnimatic(production(), "sc_04")!;
  for (const { name, bytes } of stems.slice(0, 2)) {
    assert.deepEqual(await readFile(join(dir, retainedMediaPath(saved, "artifacts/" + name + ".wav")!)), bytes);
  }
});

async function silentScene(twoShots = false) {
  const dir = await makeTempWorld();
  const root = join(dir, "productions", "saltlight");
  const sceneFile = join(root, "scenes", "04-the-verse-rises.json");
  const scene = JSON.parse(await readFile(sceneFile, "utf8"));
  scene.shots = [{ id: "sh_12", number: 12, title: "The gate", description: "Empty gate", durationSec: 4 }];
  if (twoShots) scene.shots.push({ ...scene.shots[0], id: "sh_13", number: 13, title: "Another arrival" });
  delete scene.inherits;
  await writeFile(sceneFile, JSON.stringify(scene));
  const file = join(dir, "artifacts", "scene.png");
  const id = "ar_01J8G0000000000000000000ZX";
  const drawing = Buffer.from("approved scene picture");
  await writeFile(file, drawing);
  await writeFile(file + ".json", JSON.stringify({ id, kind: "image", file: "scene.png", hash: sha256(drawing),
    origin: { by: "user" }, links: [], created: "2026-08-01T00:00:00Z" }));
  const frame = { trimInSec: 0, startFrameArtifactId: id };
  await writeFile(join(root, "selections.json"), JSON.stringify({ sh_12: frame, ...(twoShots ? { sh_13: frame } : {}) }));
  return { dir, root, file, id, drawing };
}

it("reviews two muted shots as one drawing edit or keeps both takes (#3822)", async t => {
  const { dir, root, id } = await silentScene(true);
  const first = "tk_01J8C0000000000000000000C3", second = "tk_" + ulid();
  const record = JSON.parse(await readFile(join(root, "takes", first, "take.json"), "utf8"));
  const before = {
    sh_12: { acceptedTakeId: first, startFrameArtifactId: id, trimInSec: 0.25 },
    sh_13: { acceptedTakeId: second, startFrameArtifactId: id, trimInSec: 0.5 },
  };
  for (const [shotId, { acceptedTakeId }] of Object.entries(before)) {
    const folder = join(root, "takes", acceptedTakeId);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "clip.mp4"), shotId);
    await writeFile(join(folder, "take.json"), JSON.stringify({ ...record, id: acceptedTakeId,
      jobId: "jb_" + ulid(), coversShots: [shotId], mediaHash: sha256(shotId) }));
  }
  await writeFile(join(root, "selections.json"), JSON.stringify(before));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const { timeline } = await assembleScene(store, "saltlight", "sc_04");
  const clips = timeline.tracks.find(track => track.kind === "picture")!.clips;
  const mute = clips.map(clip => ({ kind: "set-clip-audio", clipId: clip.id, audio: "mute" } as const));
  const request = (baseRevision: number) => ({ kind: "commands", baseRevision, sourceFingerprint: storyTimelineFingerprint(production()) } as const);
  await applyHumanTimelineCommand(store, "saltlight", { ...request(timeline.revision), commands: mute });
  const state = production().timeline;
  if (state?.status !== "ready") assert.fail("Expected saved Cut");
  const revision = state.timeline.revision;
  const capture = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
  if (!capture.ok) assert.fail(capture.reason);
  const edits = clips.map(clip => drawingRehearsal(production(), store.getBundle().artifacts, capture.range, clip.id)!.command!);
  assert.equal(edits.length, 2);
  const write = { ...request(revision), commands: edits };
  const apply = (commands = write.commands) => applyHumanTimelineCommand(store, "saltlight", { ...write, commands });
  await assert.rejects(applyTimelineCommand(store, "saltlight", write), /Animatic inspector/);
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { ...write, commands: [...edits, mute[0]!] }), /review/i);
  const changed = [edits[0]!, { ...edits[1]!, setAside: { ...edits[1]!.setAside, digest: "sha256:" + "e".repeat(64) } }];
  await assert.rejects(apply(changed), /changed/);
  const movie = join(root, "takes", second, "clip.mp4");
  await writeFile(movie, "replacement");
  await assert.rejects(apply(), /Restore/);
  assert.deepEqual(production().selections, before);
  assert.deepEqual(production().timeline, state);
  await writeFile(movie, "sh_13");
  const reviews = production().reviews;
  await apply();
  await store.close();
  store = await WorldStore.open(dir);
  const saved = production().timeline;
  if (saved?.status !== "ready") assert.fail("Expected saved Cut");
  assert.equal(saved.timeline.revision, revision + 1);
  assert.equal(saved.timeline.history.undo.at(-1)?.kind, "change");
  assert.deepEqual(saved.timeline.tracks, state.timeline.tracks);
  const drawings = production().selections;
  for (const shot of Object.keys(before)) assert.equal(drawings[shot]?.acceptedTakeId, null);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: revision + 1 });
  assert.deepEqual(production().selections, before);
  const redo = () => applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: revision + 2 });
  await writeFile(movie, "replaced after Undo");
  await assert.rejects(redo(), /Restore/);
  assert.deepEqual(production().selections, before);
  await writeFile(movie, "sh_13");
  await redo();
  assert.deepEqual(production().selections, drawings);
  assert.deepEqual(production().reviews, reviews);
});

it("rehearses a drawing on the saved Cut without rejecting the muted take or losing its trim (#3822)", async t => {
  const { dir, root, file, drawing, id } = await silentScene();
  const takeId = "tk_01J8C0000000000000000000C3";
  const folder = join(root, "takes", takeId);
  const record = join(folder, "take.json");
  const movie = join(folder, "clip.mp4");
  const bytes = Buffer.from("original footage");
  await writeFile(movie, bytes);
  await writeFile(record, JSON.stringify({ ...JSON.parse(await readFile(record, "utf8")), mediaHash: sha256(bytes) }));
  const before = { acceptedTakeId: takeId, startFrameArtifactId: id, trimInSec: 0.25 };
  await writeFile(join(root, "selections.json"), JSON.stringify({ sh_12: before }));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const { timeline } = await assembleScene(store, "saltlight", "sc_04");
  const clipId = timeline.tracks.find(track => track.kind === "picture")!.clips[0]!.id;
  const capture = () => {
    const result = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
    if (!result.ok) assert.fail(result.reason);
    return result.range;
  };
  const revision = () => {
    const state = production().timeline;
    if (state?.status !== "ready") assert.fail("Expected saved timeline");
    return state.timeline.revision;
  };
  const request = () => ({ kind: "commands", baseRevision: revision(), sourceFingerprint: storyTimelineFingerprint(production()) } as const);
  const preview = () => drawingRehearsal(production(), store.getBundle().artifacts, capture(), clipId);
  assert.match(preview()?.reason ?? "", /mute/);
  await applyHumanTimelineCommand(store, "saltlight", { ...request(), commands: [{ kind: "set-clip-audio", clipId, audio: "mute" }] });
  const plan = preview();
  assert.ok(plan?.command);
  const write = { ...request(), commands: [plan.command] };
  const old = capture();
  assert.equal(old.slots[0]!.sourceId, takeId);
  const history = structuredClone(production().reviews);
  await assert.rejects(applyTimelineCommand(store, "saltlight", write), /Animatic inspector/);
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { ...write, commands: [...write.commands, ...write.commands] }), /each shot once/);
  await writeFile(file, "another drawing");
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", write), /Restore/);
  await writeFile(file, drawing);
  await rename(movie, movie + ".away");
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", write), /Restore/);
  await rename(movie + ".away", movie);
  await setTrim(store, production(), { shotId: "sh_12", trimInSec: 0.5 });
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", write), /changed/);
  await setTrim(store, production(), { shotId: "sh_12", trimInSec: before.trimInSec });
  assert.equal(revision(), write.baseRevision);
  await applyHumanTimelineCommand(store, "saltlight", write);
  await store.close();
  store = await WorldStore.open(dir);
  const saved = capture();
  assert.equal(saved.slots[0]!.sourceId, id);
  assert.equal(saved.endFrame, old.endFrame);
  assert.deepEqual(saved.plan.audio, old.plan.audio);
  assert.deepEqual(suggestTakeGroups(saved)[0]?.slots, saved.slots);
  assert.equal(production().selections.sh_12?.trimInSec, 0);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: revision() });
  assert.deepEqual(production().selections.sh_12, before);
  assert.deepEqual(capture().slots, old.slots);
  await writeFile(file, "different drawing after Undo");
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: revision() }), /Restore/);
  assert.deepEqual(production().selections.sh_12, before);
  await writeFile(file, drawing);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: revision() });
  assert.deepEqual(capture().slots, saved.slots);
  assert.deepEqual(production().reviews, history);
});

it("reviews a deliberate still through reopen and Undo with no video request (#3828)", async t => {
  const { dir, file, drawing, id } = await silentScene();
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const { timeline } = await assembleScene(store, "saltlight", "sc_04");
  const clipId = timeline.tracks.find(track => track.kind === "picture")!.clips[0]!.id;
  const choice = (drawingId: string) => ({ kind: "commands", baseRevision: timeline.revision,
    sourceFingerprint: storyTimelineFingerprint(production()),
    commands: [{ kind: "choose-animatic-picture", picture: "still", clipId, drawingId, blockoutId: null }] } as const);
  await assert.rejects(applyTimelineCommand(store, "saltlight", choice(id)), /Animatic inspector/);
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", choice("ar_01J8G0000000000000000000ZY")), /pictures changed/);
  await applyHumanTimelineCommand(store, "saltlight", choice(id));
  const capture = () => {
    const result = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
    assert.ok(result.ok);
    return result.range;
  };
  const decision = animaticDecision(production(), capture());
  assert.ok(decision.ok);
  const scene = { worldId: store.worldId, productionId: "saltlight", sceneId: "sc_04", previousId: null };
  await approveAnimatic(store, { kind: "approve-animatic", ...scene, requestId: ulid(), expectedDigest: await animaticDigest(decision.snapshot) });
  const rows = () => animaticRows(store.getBundle(), "saltlight", "sc_04");
  assert.deepEqual(rows().map(row => row.key), ["scene", "still:" + clipId]);
  assert.match(JSON.stringify(rows()[0]?.value), /"finalReview":"needed"/);
  const review = () => finalSceneForReview(production(), store.getBundle().artifacts, capture());
  const first = review();
  assert.ok(first.ok && !first.reviewed);
  const confirm = { kind: "review-final-scene", ...scene, requestId: ulid(), expectedDigest: first.digest } as const;
  await writeFile(file, "different image");
  await assert.rejects(reviewFinalScene(store, confirm), /no longer matches/);
  await writeFile(file, drawing);
  await reviewFinalScene(store, confirm);
  await store.close();
  store = await WorldStore.open(dir);
  const saved = review();
  assert.ok(saved.ok && saved.reviewed);
  assert.match(JSON.stringify(rows()[0]?.value), /"finalReview":"reviewed"/);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: timeline.revision + 1 });
  assert.equal(review().ok, false);
  assert.deepEqual(rows().map(row => row.key), ["scene", "group:0"]);
  await applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: timeline.revision + 2 });
  const restored = review();
  assert.ok(restored.ok && restored.reviewed);
});

it("keeps a split drawing playable but only prices a shot with one return destination (#3824, #3826)", async t => {
  const { dir } = await silentScene(true);
  const store = await WorldStore.open(dir);
  t.after(() => store.close());
  const base = { worldId: store.worldId, productionId: "saltlight", sceneId: "sc_04" };
  const production = () => store.getBundle().productions.find(item => item.meta.id === base.productionId)!;
  const timeline = seedStoryPictureTimeline(production());
  const clips = timeline.tracks.find(track => track.id === "tr_picture")!.clips;
  const first = clips.find(clip => clip.source.kind === "shot" && clip.source.shotId === "sh_12")!;
  first.durationFrames /= 2;
  clips.splice(clips.indexOf(first) + 1, 0, { ...first, id: "cl_second", startFrame: first.startFrame + first.durationFrames });
  await store.commit({ kind: "edit-timeline", source: "user", files: [{ path: "productions/saltlight/timeline.json",
    content: JSON.stringify(timeline), action: "create", baseHash: null }] });
  const cut = captureAnimaticRange(production(), store.getBundle().artifacts, base.sceneId);
  if (!cut.ok) throw new Error(cut.reason);
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(store, { ...base, kind: "approve-animatic", requestId: approvalId,
    previousId: null, expectedDigest: await animaticDigest(decision.snapshot) });
  const saved = structuredClone(production().timeline);
  let prices = 0;
  const service = new TopviewTakes({ store: () => store, key: async () => "test",
    pricing: () => async () => {
      prices++;
      return { account: sha256("account"), payableMicros: 1000000, listMicros: 1000000, balanceMicros: 5000000 };
    }, enqueue: async () => assert.fail("Inspection cannot submit a job") });
  const ids = cut.range.slots.map(slot => slot.clipId);
  const inspect = (clipIds: string[]) => inspectTakeScore(store, { ...base, kind: "inspect-take-score",
    clipIds, approvalId, resolution: 720, requestId: ulid() });
  const quote = (clipIds: string[], digest: string) => service.run({ ...base, kind: "quote-topview", requestId: ulid(),
    clipIds, approvalId, resolution: 720, digest, reviewedRightsAndLikenesses: true });
  const valid = await inspect(ids.slice(2));
  if (!valid.ok) throw new Error(valid.reason);
  assert.equal((await quote(ids.slice(2), valid.digest)).kind, "quote");
  for (const pieces of [ids.slice(0, 2), ids.slice(0, 1), ids.slice(1, 2)]) {
    const result = await inspect(pieces);
    const price = await quote(pieces, result.ok ? result.digest : valid.digest);
    assert.equal(price.kind, "refused");
    assert.match(result.ok ? "" : result.reason, /Shot 12.*more than once/);
  }
  assert.equal(prices, 1);
  assert.deepEqual(production().timeline, saved);
  assert.equal(latestAnimatic(production(), base.sceneId)?.requestId, approvalId);
});

it("persists silent scene approval with media, fences edits and keeps the previous version on reopen (#3823)", async t => {
  const { dir, root, file, id, drawing } = await silentScene();
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(item => item.meta.id === "saltlight")!;
  const timeline = seedStoryPictureTimeline(production());
  const save = async () => {
    const base = production().timeline;
    await store.gateOp(() => store.commitUnserialised({ kind: "edit-timeline", source: "user", files: [{
      path: "productions/saltlight/timeline.json", content: JSON.stringify(timeline) + "\n",
      action: base?.status === "ready" ? "replace" : "create", baseHash: base?.status === "ready" ? base.hash! : null,
    }] }));
  };
  await save();
  const request = async () => {
    const cut = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
    if (!cut.ok) throw new Error(cut.reason);
    const decision = animaticDecision(production(), cut.range);
    if (!decision.ok) throw new Error(decision.reason);
    return { kind: "approve-animatic", requestId: ulid(), worldId: store.worldId, productionId: "saltlight",
      sceneId: "sc_04", expectedDigest: await animaticDigest(decision.snapshot),
      previousId: latestAnimatic(production(), "sc_04")?.requestId ?? null } satisfies ClientMessage;
  };
  const first = await request();
  await assert.rejects(approveAnimatic(store, { ...first, expectedDigest: sha256("changed") }), /changed/);
  await approveAnimatic(store, first);
  await approveAnimatic(store, first);
  assert.equal(production().animaticApprovals?.length, 1);
  await store.close();
  store = await WorldStore.open(dir);
  const saved = latestAnimatic(production(), "sc_04")!;
  assert.equal(saved.digest, first.expectedDigest);
  const copy = retainedMediaPath(saved, "artifacts/scene.png")!;
  const cut = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
  if (!cut.ok) throw new Error(cut.reason);
  const inspection = { kind: "inspect-take-score", worldId: store.worldId, productionId: "saltlight",
    sceneId: "sc_04", approvalId: saved.requestId, requestId: ulid(), resolution: 720,
    clipIds: cut.range.slots.map(slot => slot.clipId) } satisfies ClientMessage;
  const plan = await inspectTakeScore(store, inspection);
  if (!plan.ok) throw new Error(plan.reason);
  assert.equal(plan.request.estimate.totalHundredths, 200);
  const leases = new QueryLeaseRegistry(() => store.worldId);
  const filmLease = leases.mint({ worldId: store.worldId, conversationId: newId("cv"), runId: newId("run"), productionId: "saltlight" });
  const chatReads = new WorldChatRetrieval({ leases, getBundle: () => store.getBundle(), getIndex: () => null,
    attachments: new WorldChatAttachmentStore(store.dir), findAttachment: async () => null,
    inspectTake: message => inspectTakeScore(store, message) });
  const args = { productionId: "saltlight", sceneId: "sc_04", approvalId: saved.requestId, resolution: 720, clipIds: inspection.clipIds };
  const prepared = await chatReads.call(filmLease.token, "prepare_take_score", args);
  const receipt = WorldChatCheckReceiptSchema.parse(prepared.receipt);
  assert.equal(receipt.observedRevisionOrDigest, plan.digest);
  assert.deepEqual(filmReviewLink(receipt), { kind: "score", ...args, sound: plan.request.sound, digest: plan.digest });
  assert.doesNotMatch(JSON.stringify(receipt), /gate\.png|scene\.png|prompt|artifacts\//);
  assert.equal(filmReviewLink({ ...receipt, observedRevisionOrDigest: "changed" }), undefined);
  assert.deepEqual(filmReviewLink({ ...receipt, target: { requirement: "scenes", id: "saltlight:sc_04:take-score" } }),
    { kind: "takes", productionId: "saltlight", sceneId: "sc_04" });
  assert.match(JSON.stringify(prepared.result), /"estimatedCredits":2,"liveQuote":false,"sent":false/);
  assert.doesNotMatch(JSON.stringify(prepared.result), /gate\.png|scene\.png|prompt|artifacts\//);
  await assert.rejects(chatReads.call(filmLease.token, "prepare_take_score", { ...args, approve: true }));
  assert.equal(plan.request.estimate.balance, null);
  assert.equal(plan.request.inputImages[0]?.digest, sha256(drawing));
  assert.equal(plan.request.inputImages[0]?.bindings[0]?.path, copy);
  assert.match(plan.request.prompt, /<<<Image1>>> composition for shot 12/);
  const body = happyWanBody(plan.request, digest => digest === sha256(drawing) ? "upload-id" : "");
  assert.deepEqual(body.inputImages, [{ name: "Image1", fileId: "upload-id" }]);
  assert.ok(!("inputAudios" in body));
  assert.equal(body.prompt, plan.request.prompt);
  assert.ok(!JSON.stringify(body).includes(copy));
  assert.throws(() => happyWanBody(plan.request, () => ""), /Missing file/);
  const hd = await inspectTakeScore(store, { ...inspection, resolution: 1080 });
  assert.ok(hd.ok && hd.request.estimate.totalHundredths === 400 && hd.digest !== plan.digest);
  const draft = await inspectTakeScore(store, { ...inspection, resolution: 480 });
  assert.ok(draft.ok && draft.request.estimate.totalHundredths === 120 && draft.digest !== hd.digest);
  assert.equal(remakeDifference(draft.request, hd.request), null);
  assert.match(remakeDifference(hd.request, draft.request)!, /higher/);
  assert.match(remakeDifference(draft.request, { ...hd.request, inputImages: [] })!, /references/);
  assert.match(remakeDifference(draft.request, { ...hd.request, durationFrames: 95 })!, /settings/);
  let cleanTakeId = "";
  await t.test("only one current human decision journals, sends, settles and files a Topview candidate", async sub => {
    let price = 1600000, balance = 5000000, calls = 0, prices = 0, now = Date.now();
    let issue: Error | undefined;
    const ledger: LedgerEntry[] = [], arrived: Take[] = [], terminals: Job[] = [];
    const journalPath = join(dir, "jobs.jsonl");
    const host = { store: () => store, key: testKey,
      pricing: () => async () => {
        prices++;
        return { account: sha256("account"), payableMicros: price, listMicros: price, balanceMicros: balance };
      },
      enqueue: (input: EnqueueInput): Promise<Job> => queue.enqueue(input) };
    const service = new TopviewTakes(host, () => now);
    const pictureTools = pictureStrip(7, 11);
    const options = offlineQueue(dir, service, ledger, 2050000, async (_, req) => {
      assert.ok((await readFile(journalPath, "utf8")).includes('"submitting"'));
      assert.deepEqual(req.topview?.bytes.get(sha256(drawing)), drawing);
      await req.topview!.revalidate();
      calls++;
      if (issue) throw issue;
      return { remoteId: "task", acceptedAt: new Date().toISOString() };
    });
    const queue = new JobQueue({ ...options,
      onTerminal: async job => {
        terminals.push(job);
        arrived.push(...await recordTakesFromJob(store, job, 102500, {
          pictureTools, mediaProbe: { durationSec: async () => 4, info: async () => ({ durationSec: 4, hasVideo: true, hasAudio: true }) },
          boardCuts: async () => ({ durationSec: 4, cuts: [1] }),
        }));
      },
    });
    await queue.start();
    sub.after(() => queue.dispose());
    const check = { ...inspection, kind: "quote-topview" as const, digest: plan.digest, reviewedRightsAndLikenesses: true as const };
    const approve = async () => {
      const result = await service.run({ ...check, requestId: ulid() });
      if (result.kind !== "quote") throw new Error(JSON.stringify(result));
      return TopviewApprovalSchema.parse({ kind: "approve-topview-take", requestId: ulid(), worldId: store.worldId,
        productionId: "saltlight", quoteId: result.quote.id, digest: plan.digest, payableMicros: result.quote.payableMicros, budgetMicros: 2000000,
        microUsdPerCredit: 50000, allowUploadAndSpend: true, reviewedRightsAndLikenesses: true, acceptsUnreservedPrice: true });
    };
    const stale = await approve();
    assert.equal(TopviewApprovalSchema.safeParse({ ...stale, allowUploadAndSpend: false }).success, false);
    now += 120001;
    assert.equal((await service.run(stale)).kind, "refused");
    assert.equal((await service.run({ ...await approve(), budgetMicros: price })).kind, "refused");
    const priceChange = await approve();
    price++;
    assert.equal((await service.run(priceChange)).kind, "refused");
    price--;
    const full = await approve();
    balance = 2000000;
    assert.equal((await service.run(full)).kind, "refused");
    balance = 5000000;
    const edited = await approve();
    await writeFile(join(dir, copy), "new bytes");
    assert.equal((await service.run(edited)).kind, "refused");
    await writeFile(join(dir, copy), drawing);
    // Two panels can inspect the same score. A refresh replaces the earlier
    // quote even when its price, balance and expiry are identical.
    const earlier = await approve();
    const authorized = await approve();
    assert.notEqual(earlier.quoteId, authorized.quoteId);
    assert.equal((await service.run(earlier)).kind, "refused");
    assert.equal((await new TopviewTakes(host).run(authorized)).kind, "refused");
    assert.equal(calls, 0);
    const replayApproval = () => service.run({ ...authorized, requestId: ulid() });
    const outcomes = await Promise.all([service.run(authorized), service.run(authorized), replayApproval()]);
    assert.deepEqual(outcomes.map(item => item.kind), ["queued", "refused", "refused"], JSON.stringify(outcomes));
    await until(() => terminals.length > 0, "Topview terminal state");
    assert.equal(terminals[0]!.status, "succeeded", terminals[0]!.error ?? "Unexpected terminal state");
    await until(() => arrived.length === 1, "Topview filing");
    const settledPrices = prices;
    assert.equal((await replayApproval()).kind, "refused");
    assert.equal(prices, settledPrices);
    assert.deepEqual(queue.listJobs().map(job => job.idempotencyKey), [authorized.quoteId]);
    assert.deepEqual(ledger.map(row => row.jobId), [terminals[0]!.id]);
    assert.equal(calls, 1);
    assert.equal(arrived[0]!.prompt, plan.request.prompt);
    assert.equal(arrived[0]!.references[0], copy);
    const returned = topviewReturnReview(production(), arrived[0]!, "sh_12", store.getBundle().artifacts)!;
    const returnedArgs = { productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12", takeId: arrived[0]!.id };
    const reviewRead = await chatReads.call(filmLease.token, "get_returned_take_review", returnedArgs);
    assert.deepEqual(filmReviewLink(reviewRead.receipt), { kind: "return", ...returnedArgs });
    assert.match(JSON.stringify(reviewRead.result), /"requestedFrames":/);
    assert.doesNotMatch(JSON.stringify(reviewRead.result), /sourcePath|prompt|artifacts\//);
    await assert.rejects(chatReads.call(filmLease.token, "get_returned_take_review", { ...returnedArgs, accept: true }));
    assert.deepEqual(returned.remake?.request, plan.request);
    assert.equal((await service.run({ ...check, resolution: 1080 })).kind, "refused", "the draft digest cannot quote another size");
    assert.equal((await service.run({ ...check, resolution: 1080, digest: hd.digest })).kind, "quote");
    assert.equal(calls, 1, "inspecting a remake and checking its price leave the first take alone");
    assert.deepEqual(returned.findings, [{ frame: plan.request.frameRate, message: "Unmatched cut" }]);
    assert.equal(returned.slots[0]!.picture, copy);
    assert.equal(returned.mapping?.windows[0]?.suggestedIn, null);
    assert.equal(returned.mapping?.windows[0]?.missing, 72, "the unexpected cut at one second limits uninterrupted picture");
    assert.equal(returned.mapping?.windows[0]?.duration, 96);
    assert.ok(returned.picture);
    assert.equal(returned.picture.samples.find(sample => sample.finding === "flash")?.frame, 7);
    assert.equal(decodePng(await readFile(join(dir, returned.picture.path))).width, 320);
    const retakeFor = arrived[0]!.id;
    await sub.test("reports a measured three-frame exit without clearing the hold or losing the flash (#3827)", async () => {
      const sample = returned.picture!.samples.find(item => item.finding === "change")!;
      assert.equal(sample.frame, 11);
      const interval = findingWindow(sample.at, 4);
      const flag = { kind: "review-return-finding", requestId: ulid(), worldId: store.worldId, productionId: "saltlight",
        sourceId: retakeFor, sourceHash: returned.picture!.sourceHash, approvalId: saved.requestId,
        approvalDigest: saved.digest, previousId: null, finding: "change", at: sample.at,
        decision: { kind: "flag", issue: "exit", ...interval } } satisfies ClientMessage;
      const before = structuredClone(production());
      const generic = await inspectTakeScore(store, { ...inspection, retakeFor });
      assert.ok(generic.ok && generic.request.prompt.includes("Keep people and objects continuous"));
      await assert.rejects(reviewReturnFinding(store, { ...flag, at: 7 / 24 }), /measured strip/);
      await reviewReturnFinding(store, flag);
      const current = () => topviewReturnReview(production(), arrived[0]!, "sh_12", store.getBundle().artifacts)!
        .picture!.samples.find(item => item.at === sample.at)!;
      assert.equal(current().reported, "exit");
      assert.equal(current().endSec, 14 / 24);
      assert.equal(current().excepted, false);
      const specific = await inspectTakeScore(store, { ...inspection, retakeFor });
      assert.ok(specific.ok && specific.digest !== generic.digest);
      assert.match(specific.request.prompt, /without a possible exit/);
      assert.match(specific.request.prompt, /Avoid sudden flashes/);
      await reviewReturnFinding(store, { ...flag, requestId: ulid(), previousId: flag.requestId,
        decision: { kind: "allow", reason: "The reflection drops out as planned.", ...interval } });
      assert.ok(current().excepted);
      await assert.rejects(reviewReturnFinding(store, { ...flag, requestId: ulid(),
        previousId: current().records.at(-1)!.requestId }), /measured strip/);
      assert.deepEqual(production().takes, before.takes);
      assert.deepEqual(production().selections, before.selections);
      assert.deepEqual(production().timeline, before.timeline);
      assert.equal(calls, 1);
    });
    const retake = await inspectTakeScore(store, { ...inspection, retakeFor });
    if (!retake.ok) throw new Error(retake.reason);
    assert.match(retake.request.prompt, /Avoid sudden flashes/);
    assert.equal(retake.request.retakeFor, retakeFor);
    assert.notEqual(retake.digest, plan.digest);
    assert.doesNotMatch(plan.request.prompt, /Avoid sudden flashes/);
    assert.equal((await service.run({ ...check, retakeFor })).kind, "refused", "no reuse of the old digest");
    const retakePrice = await service.run({ ...check, retakeFor, digest: retake.digest });
    assert.ok(retakePrice.kind === "quote");
    assert.equal(calls, 1, "a retake draft and fake quote cannot submit anything");
    assert.equal((await inspectTakeScore(store, { ...inspection, retakeFor: "tk_" + ulid() })).ok, false);
    assert.ok(!returned.issues.some(item => item.includes("current scene")));
    await sub.test("a watched exception only changes the matching retake exclusion and can be reopened", async () => {
      const at = returned.picture!.samples.find(sample => sample.finding === "flash")!.at;
      const allow = { kind: "review-return-finding", requestId: ulid(), worldId: store.worldId, productionId: "saltlight",
        sourceId: retakeFor, sourceHash: returned.picture!.sourceHash, approvalId: saved.requestId,
        approvalDigest: saved.digest, previousId: null, finding: "flash", at,
        decision: { kind: "allow", reason: "Lightning in the approved direction.", ...findingWindow(at, 4) },
      } satisfies ClientMessage;
      const before = structuredClone(production());
      await assert.rejects(reviewReturnFinding(store, { ...allow, decision: { ...allow.decision, reason: "  " } }));
      await assert.rejects(reviewReturnFinding(store, { ...allow, at: 0 }), /measured strip/);
      await assert.rejects(reviewReturnFinding(store, { ...allow, finding: "flare" }), /measured strip/);
      await assert.rejects(reviewReturnFinding(store, { ...allow, sourceHash: sha256("changed") }), /changed/);
      await assert.rejects(reviewReturnFinding(store, { ...allow, approvalId: ulid() }), /changed/);
      await assert.rejects(reviewReturnFinding(store, { ...allow, decision: { ...allow.decision, endSec: at } }), /Watch/);
      const file = join(dir, returned.sourcePath!);
      const original = await readFile(file);
      const changed = Buffer.from(original);
      changed[changed.length - 1] = changed.at(-1)! ^ 1;
      const quoted = prices;
      try {
        await writeFile(file, changed);
        const staleScore = await inspectTakeScore(store, { ...inspection, retakeFor });
        assert.ok(!staleScore.ok && /return file/i.test(staleScore.reason), "no new exclusions from replaced footage");
        const staleApproval = await service.run({ ...authorized, requestId: ulid(), quoteId: retakePrice.quote.id, digest: retake.digest });
        assert.ok(staleApproval.kind === "refused" && /return file/i.test(staleApproval.reason));
        const stalePrice = await service.run({ ...check, retakeFor, digest: retake.digest });
        assert.equal(stalePrice.kind, "refused");
        assert.equal(prices, quoted, "stop before the pricing call");
      } finally { await writeFile(file, original); }
      await rename(file, file + ".offline");
      try {
        assert.equal((await service.run({ ...check, retakeFor, digest: retake.digest })).kind, "refused");
        await assert.rejects(reviewReturnFinding(store, allow), /source or approved scene changed/i);
        assert.deepEqual(production().findingReviews, before.findingReviews);
        assert.equal(prices, quoted);
        assert.equal(ledger.length, 1);
      } finally { await rename(file + ".offline", file); }
      assert.equal(calls, 1);
      await reviewReturnFinding(store, allow);
      await reviewReturnFinding(store, allow);
      const current = () => topviewReturnReview(production(), arrived[0]!, "sh_12", store.getBundle().artifacts)!
        .picture!.samples.find(sample => sample.at === at)!;
      assert.equal(current().excepted, true);
      assert.equal(current().records.length, 1);
      assert.deepEqual(current().records[0]!.decision, allow.decision);
      await assert.rejects(reviewReturnFinding(store, { ...allow, decision: { kind: "reopen" } }), /already used/);
      const stale = { ...allow, requestId: ulid(), decision: { kind: "reopen" } } as const;
      await assert.rejects(reviewReturnFinding(store, stale), /Another decision/);
      const extraCut = await inspectTakeScore(store, { ...inspection, retakeFor });
      assert.ok(extraCut.ok && extraCut.digest !== retake.digest);
      assert.equal(extraCut.request.prompt, plan.request.prompt + "\nCut only at the planned shot boundaries. Do not add cuts.");
      assert.equal((await service.run({ ...check, retakeFor, digest: retake.digest })).kind, "refused");
      // A person can appear beside a closed car without tripping the light scan.
      const quiet = returned.picture!.samples.find(sample => !sample.finding && sample.at > 1)!;
      const interval = findingWindow(quiet.at, 4);
      const flag = { ...allow, requestId: ulid(), at: quiet.at, finding: "change",
        decision: { kind: "flag", issue: "entrance", ...interval } } as const;
      await assert.rejects(reviewReturnFinding(store, { ...flag, at }), /measured strip/);
      await assert.rejects(reviewReturnFinding(store, { ...flag, decision: { ...flag.decision, endSec: quiet.at } }), /Watch/);
      await reviewReturnFinding(store, flag);
      await reviewReturnFinding(store, flag);
      await assert.rejects(reviewReturnFinding(store, { ...flag, requestId: ulid() }), /measured strip/);
      await assert.rejects(acceptTake(store, production(), { shotId: "sh_12", takeId: retakeFor, by: "user" }),
        new RegExp("picture at frame " + quiet.frame));
      const entrance = await inspectTakeScore(store, { ...inspection, retakeFor });
      assert.ok(entrance.ok && entrance.digest !== retake.digest);
      assert.match(entrance.request.prompt, /without a possible entrance/);
      assert.doesNotMatch(entrance.request.prompt, /Lightning|Avoid sudden flashes/);
      await reviewReturnFinding(store, { ...flag, requestId: ulid(), previousId: flag.requestId,
        decision: { kind: "allow", reason: "A reflection on the window.", ...interval } });
      assert.deepEqual(await inspectTakeScore(store, { ...inspection, retakeFor }), extraCut);
      await reviewReturnFinding(store, { ...stale, previousId: allow.requestId });
      await reviewReturnFinding(store, allow);
      assert.equal(current().excepted, false);
      assert.equal(current().records.length, 2);
      const restored = await inspectTakeScore(store, { ...inspection, retakeFor });
      assert.ok(restored.ok && restored.digest === retake.digest);
      const history = await readFile(join(root, "return-reviews.jsonl"), "utf8");
      assert.throws(() => parseFindingReviews(history.trimEnd(), "saltlight"), /Incomplete/);
      assert.throws(() => parseFindingReviews(history + history, "saltlight"), /Invalid/);
      assert.throws(() => parseFindingReviews(history.split("\n").slice(1).join("\n"), "saltlight"), /Invalid/);
      assert.deepEqual(production().timeline, before.timeline);
      assert.deepEqual(production().selections, before.selections);
      assert.deepEqual(production().takes, before.takes);
      assert.equal(calls, 1);
    });
    const changedCut = structuredClone(production());
    if (changedCut.timeline?.status !== "ready") throw new Error("Missing saved timeline");
    changedCut.timeline.timeline.mix.speechFirst = !changedCut.timeline.timeline.mix.speechFirst;
    assert.equal(topviewReturnReview(changedCut, arrived[0]!, "sh_12", store.getBundle().artifacts)!.retake, null);
    assert.equal(topviewReturnReview(changedCut, arrived[0]!, "sh_12", store.getBundle().artifacts)!.mapping, null);
    assert.match(topviewReturnReview(changedCut, arrived[0]!, "sh_12", store.getBundle().artifacts)!.issues.join(" "), /current scene/);
    assert.equal(ledger.length, 1);
    assert.equal(terminals[0]!.estimatedMicroUsd, 100000, "budget uses the published rate, settlement uses the actual charge");
    assert.equal(ledger[0]!.actualMicroUsd, 102500);
    assert.equal(terminals[0]!.providerCostCreditMicros, 2050000);
    await sub.test("holds an interrupted Topview submission and resumes only a recorded task after restart (#3825)",
      () => checkTopviewRestart(journalPath, terminals[0]!, options.clients.topview!));
    const pass = structuredClone(terminals[0]!);
    pass.id = "jb_" + ulid();
    delete pass.providerCostCreditMicros;
    pass.target = { kind: "scene-pass", id: "sc_04", coversShots: ["sh_12", "sh_13"] };
    pass.params.shotPlan = [{ shotId: "sh_12", number: 12, startSec: 0, endSec: 2 },
      { shotId: "sh_13", number: 13, startSec: 2, endSec: 4 }];
    const folder = "productions/saltlight/incoming/unconfirmed";
    await mkdir(join(dir, folder), { recursive: true });
    pass.landedFiles = [folder + "/take.mp4"];
    await writeFile(join(dir, pass.landedFiles[0]!), "test pass");
    let scans = 0;
    const parts = await recordTakesFromJob(store, pass, null, {
      pictureTools,
      boardCuts: async () => { scans++; return { durationSec: 4, cuts: [0.4, 2] }; },
    });
    assert.equal(parts.length, 3);
    assert.equal(scans, 1);
    assert.deepEqual(topviewCutScan(parts[0]!), { durationSec: 4, cuts: [0.4, 2] });
    assert.equal(parts[1]!.params.topviewCuts, undefined);
    const strip = ReturnPictureSchema.parse(parts[0]!.params.topviewPicture);
    assert.deepEqual(strip.samples.filter(s => s.at > 1.75 && s.at <= 2).map(s => s.at), [47 / 24, 2]);
    assert.ok(parts.slice(1).every(item => !item.params.topviewPicture));
    const replay = await recordTakesFromJob(store, pass, null, {
      boardCuts: async () => { scans++; return null; },
    });
    assert.equal(scans, 1);
    assert.deepEqual(replay.map(item => item.id), parts.map(item => item.id));
    assert.deepEqual(topviewCutScan(replay[0]!), topviewCutScan(parts[0]!));
    assert.deepEqual(replay[0]!.params.topviewPicture, JSON.parse(JSON.stringify(parts[0]!.params.topviewPicture)));
    assert.ok(parts.every(take => take.cost.actualMicroUsd === null && take.cost.actualSource === undefined));
    assert.equal(parts.filter(take => take.segment).reduce((sum, take) => sum + take.cost.estimatedMicroUsd, 0), pass.estimatedMicroUsd);
    assert.doesNotMatch(await readFile(journalPath, "utf8"), /test-credential/);
    await assert.rejects(service.prepare(terminals[0]!), /fresh/);
    await assert.rejects(new TopviewTakes(host).prepare(terminals[0]!), /fresh/);
    issue = new Error("Lost response");
    const retry = await service.run(await approve());
    if (retry.kind !== "queued") throw new Error(JSON.stringify(retry));
    await until(() => queue.get(retry.jobId)?.status === "needs-reconciliation", "uncertain charge held");
    await queue.resolveHeld(retry.jobId, "resubmit");
    assert.equal(queue.get(retry.jobId)?.status, "needs-reconciliation");
    assert.equal(calls, 2, "a held request cannot be sent again from Activity");
    await queue.resolveHeld(retry.jobId, "discard");
    assert.equal(ledger[1]!.actualMicroUsd, null, "abandoning an unknown charge is not free");
    issue = Object.assign(new Error("private provider detail"), { topviewCode: "5001" });
    const uncertain = await service.run(await approve());
    if (uncertain.kind !== "queued") throw new Error(JSON.stringify(uncertain));
    await until(() => queue.get(uncertain.jobId)?.status === "needs-reconciliation", "provider error held");
    assert.match(queue.get(uncertain.jobId)!.error!, /Topview code 5001.*No automatic retry/);
    assert.doesNotMatch(await readFile(journalPath, "utf8"), /private provider detail/);
    assert.equal(calls, 3);
    await queue.resolveHeld(uncertain.jobId, "discard");

    await sub.test("files a paid return but keeps it out of the Cut if frame decoding failed (#3827)", async () => {
      const folder = "productions/saltlight/incoming/unreadable";
      await mkdir(join(dir, folder), { recursive: true });
      const job = { ...terminals[0]!, id: "jb_" + ulid(), landedFiles: [folder + "/take.mp4"] };
      await writeFile(join(dir, job.landedFiles[0]!), "unreadable picture");
      const [filed] = await recordTakesFromJob(store, job, 102500, {
        mediaProbe: { durationSec: async () => 4, info: async () => ({ durationSec: 4, hasVideo: true, hasAudio: false }) },
        boardCuts: async () => ({ durationSec: 4, cuts: [] }),
        pictureTools: { ...pictureStrip(), grayFrames: async () => { throw new Error("Decode failed"); } },
      });
      assert.ok(filed);
      await store.close();
      store = await WorldStore.open(dir);
      const before = production();
      const take = before.takes.find(item => item.id === filed.id)!;
      assert.equal(take.cost.actualMicroUsd, 102500);
      assert.ok(take.mediaHash);
      if (before.timeline?.status !== "ready") throw new Error("Missing saved Cut");
      const target = { shotId: "sh_12", takeId: take.id };
      await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: before.timeline.timeline.revision,
        sourceFingerprint: storyTimelineFingerprint(before), commands: [{ kind: "switch-take", ...target }] }), /picture check.*unavailable/i);
      await assert.rejects(acceptTake(store, before, { ...target, by: "user" }), /picture check.*unavailable/i);
      assert.deepEqual(production().selections, before.selections);
      assert.deepEqual(production().timeline, before.timeline);
    });

    await sub.test("keeps the approved drawing for the next request after an exact return replaces it (#3823)", async () => {
      const job = structuredClone(terminals[0]!);
      job.id = "jb_" + ulid();
      const folder = "productions/saltlight/incoming/clean";
      await mkdir(join(dir, folder), { recursive: true });
      job.landedFiles = [folder + "/take.mp4"];
      await writeFile(join(dir, job.landedFiles[0]!), "clean silent return");
      const [clean] = await recordTakesFromJob(store, job, null, {
        mediaProbe: { durationSec: async () => 4, info: async () => ({ durationSec: 4, hasVideo: true, hasAudio: false }) },
        boardCuts: async () => ({ durationSec: 4, cuts: [] }),
        pictureTools: pictureStrip(),
      });
      assert.ok(clean);
      cleanTakeId = clean.id;
      assert.equal((await inspectTakeScore(store, { ...inspection, retakeFor: clean.id })).ok, false, "no findings to retake");
      const shotId = "sh_12";
      const revision = () => {
        const state = production().timeline;
        if (state?.status !== "ready") throw new Error("Missing saved Cut");
        return state.timeline.revision;
      };
      const use = (takeId: string) => applyHumanTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: revision(),
        sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "switch-take", shotId, takeId }] });
      const undo = () => applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: revision() });
      const held = arrived[0]!.id;
      const before = production();
      await assert.rejects(use(held), /picture at frame 7/);
      await assert.rejects(acceptTake(store, before, { shotId, takeId: held, by: "user" }), /picture at frame 7/);
      assert.deepEqual(production().timeline, before.timeline);
      assert.deepEqual(production().selections, before.selections);
      assert.deepEqual(production().reviews, before.reviews);
      const [allowed, reopened] = before.findingReviews!.filter(row => row.finding === "flash");
      const { format: _format, by: _by, ts: _ts, ...fields } = allowed!;
      const allow = { ...fields, kind: "review-return-finding", worldId: store.worldId,
        requestId: ulid(), previousId: reopened!.requestId } as const;
      await reviewReturnFinding(store, allow);
      await use(held);
      assert.equal((await inspectTakeScore(store, inspection)).ok, false, "the extra cut still needs review");
      const probe = deliveryProbe(store);
      const placed = revision();
      const flash = plan.request.pieces[0]!.startFrame + 7;
      assert.ok(flash > 7, "the shot starts after the opening scene");
      assert.equal((await probe.deliver(flash, flash + 1))?.status, "done", "a watched exception covers this frame");
      await reviewReturnFinding(store, { ...allow, requestId: ulid(), previousId: allow.requestId, decision: { kind: "reopen" } });
      const blocked = await probe.deliver(flash, flash + 1);
      assert.equal(blocked?.status, "failed");
      assert.match(blocked?.error ?? "", new RegExp("Cut frame " + flash + ".*Take diagnostics.*source frame 7"));
      assert.equal(probe.calls(), 1, "reopening the finding holds this frame before encoding");
      assert.equal((await probe.deliver(flash + 1, flash + 2))?.status, "done", "the next frame remains available");
      const change = before.findingReviews!.find(row => row.at === 11 / 24 && row.decision.kind === "allow")!;
      const start = plan.request.pieces[0]!.startFrame + 11;
      assert.equal((await probe.deliver(start, start + 3))?.status, "done", "the exception covers all three frames");
      await reviewReturnFinding(store, { ...allow, requestId: ulid(), finding: "change", at: change.at,
        previousId: change.requestId, decision: { kind: "reopen" } });
      for (let i = start; i < start + 3; i++) {
        const result = await probe.deliver(i, i + 1);
        assert.equal(result?.status, "failed");
        assert.match(result?.error ?? "", new RegExp("Cut frame " + i + ".*source frame 11"));
      }
      assert.equal(probe.calls(), 3, "none of the three frames reached the encoder");
      assert.equal((await probe.deliver(start + 3, start + 4))?.status, "done", "the restored picture is usable");
      assert.equal(revision(), placed);
      await probe.coordinator["changeLog"].drain();
      await undo();
      await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: revision() }), /picture at frame 7/);
      assert.deepEqual(production().selections, before.selections);
      const review = topviewReturnReview(production(), clean, shotId, store.getBundle().artifacts)!;
      const single = returnPictureChange(production(), review, review.piece.clipId, 0);
      assert.ok(single);
      assert.equal(returnPictureChange(production(), review, review.piece.clipId, 1), null);
      await applyReturnConform(store, { kind: "apply-return-conform", worldId: store.worldId, productionId: "saltlight",
        requestId: ulid(), groupId: single.groupId, sourceId: clean.id, sourceInFrame: 0, expectedDigest: single.expectedDigest });
      await store.close();
      store = await WorldStore.open(dir);
      const played = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
      assert.ok(played.ok && played.range.slots[0]?.sourceId === clean.id);
      const chat = animaticRows(store.getBundle(), "saltlight", "sc_04");
      assert.match(JSON.stringify(chat[0]?.value), /"status":"approved"/);
      assert.match(JSON.stringify(chat[0]?.value), /"finalReview":"needed"/);
      assert.doesNotMatch(JSON.stringify(chat), /footageIssue|\.mp4|\.png|artifacts\/|snapshot|prompt/);
      const chatFence = () => animaticFence(store.getBundle(), "saltlight", "sc_04");
      const chatScene = () => JSON.stringify(animaticRows(store.getBundle(), "saltlight", "sc_04")[0]?.value);
      assert.match(JSON.stringify(chat), /"picture":"footage","approvedReference":"drawing"/);
      const bundle = store.getBundle();
      const ordinary = animaticRows({ ...bundle, productions: [{ ...production(), animaticApprovals: [] }] }, "saltlight", "sc_04");
      assert.equal(ordinary.some(row => row.key.startsWith("group:")), false);
      assert.match(JSON.stringify(ordinary), /"kind":"timing-only".*"picture":"footage"/);
      assert.doesNotMatch(JSON.stringify(ordinary), /happyWanSeconds|approvedReference|\.mp4/);
      const again = await inspectTakeScore(store, inspection);
      assert.deepEqual(again, plan, "only the pinned drawing can go in the next request");
      assert.deepEqual(topviewReturnReview(production(), clean, shotId, store.getBundle().artifacts)?.remake?.request, plan.request);
      await approveAnimatic(store, await request());
      assert.deepEqual(production().animaticApprovals, [saved]);
      assert.equal(production().selections[shotId]?.acceptedTakeId, clean.id);
      const modified = structuredClone(production());
      if (modified.timeline?.status !== "ready") throw new Error("Missing saved Cut");
      const matching = () => topviewReturnReview(modified, clean, shotId, store.getBundle().artifacts)?.remake;
      const mix = modified.timeline.timeline.mix;
      mix.speechFirst = !mix.speechFirst;
      assert.equal(matching(), null, "a changed mix still needs approval");
      mix.speechFirst = !mix.speechFirst;
      assert.ok(matching());
      delete modified.selections[shotId]!.startFrameArtifactId;
      assert.equal(matching(), null, "a removed drawing cannot be inferred from the old snapshot");
      const path = join(dir, played.range.slots[0]!.path);
      const final = () => {
        const capture = captureAnimaticRange(production(), store.getBundle().artifacts, "sc_04");
        if (!capture.ok) throw new Error(capture.reason);
        return finalSceneForReview(production(), store.getBundle().artifacts, capture.range);
      };
      // A report about the placed return holds it without changing the
      // approved edit. The director must be able to resolve it in place.
      const flag = { kind: "review-return-finding", worldId: store.worldId, productionId: "saltlight",
        requestId: ulid(), previousId: null, approvalId: saved.requestId, approvalDigest: saved.digest,
        sourceId: clean.id, sourceHash: review.picture!.sourceHash, finding: "change", at: 0,
        decision: { kind: "flag", issue: "exit", ...findingWindow(0, 4) } } satisfies ClientMessage;
      const placedRevision = revision();
      await reviewReturnFinding(store, flag);
      assert.equal(final().ok, false);
      assert.equal((await inspectTakeScore(store, inspection)).ok, false);
      const flagged = topviewReturnReview(production(), clean, shotId, store.getBundle().artifacts)!;
      assert.equal(flagged.retake?.sourceId, clean.id);
      assert.equal(flagged.changedScene, null);
      assert.equal(flagged.remake, null);
      assert.equal(flagged.mapping, null);
      const retry = await inspectTakeScore(store, { ...inspection, retakeFor: clean.id });
      assert.ok(retry.ok && retry.request.prompt.includes("without a possible exit"));
      const altered = structuredClone(production());
      if (altered.timeline?.status !== "ready") throw new Error("Missing saved Cut");
      altered.timeline.timeline.mix.speechFirst = !altered.timeline.timeline.mix.speechFirst;
      assert.equal(topviewReturnReview(altered, clean, shotId, store.getBundle().artifacts)?.retake, null);
      await reviewReturnFinding(store, { ...flag, requestId: ulid(), previousId: flag.requestId,
        decision: { kind: "allow", reason: "She left through the open door.", ...findingWindow(0, 4) } });
      assert.equal(revision(), placedRevision);
      assert.equal(production().selections[shotId]?.acceptedTakeId, clean.id);
      const initialReview = final();
      if (!initialReview.ok) throw new Error(initialReview.reason);
      assert.equal(initialReview.reviewed, false, "placement and approval cannot stand in for final review");
      assert.equal(initialReview.plan.items[0]?.type, "clip");
      assert.equal(initialReview.media.get(played.range.slots[0]!.path), sha256("clean silent return"));
      const confirm = { kind: "review-final-scene", worldId: store.worldId, productionId: "saltlight",
        requestId: ulid(), sceneId: "sc_04", expectedDigest: initialReview.digest, previousId: null } satisfies ClientMessage;
      await assert.rejects(reviewFinalScene(store, { ...confirm, previousId: ulid() }), /changed/);
      await assert.rejects(reviewFinalScene(store, { ...confirm, expectedDigest: saved.digest }), /changed/);
      await writeFile(path, "other silent return");
      const changed = await inspectTakeScore(store, inspection);
      assert.ok(!changed.ok && /return changed/.test(changed.reason));
      await assert.rejects(reviewFinalScene(store, confirm), /no longer matches|Measure the source video/);
      assert.equal(production().finalSceneReviews, undefined);
      await writeFile(path, "clean silent return");
      const beforeReview = revision();
      const pendingFence = chatFence();
      await reviewFinalScene(store, confirm);
      await reviewFinalScene(store, confirm);
      await assert.rejects(reviewFinalScene(store, { ...confirm, expectedDigest: saved.digest }), /already used/);
      await store.close();
      store = await WorldStore.open(dir);
      assert.equal(revision(), beforeReview);
      assert.deepEqual(production().animaticApprovals, [saved]);
      const history = await readFile(join(root, "final-scene-reviews.jsonl"), "utf8");
      assert.deepEqual(parseFinalSceneReviews(history, "saltlight"), production().finalSceneReviews);
      assert.equal(production().finalSceneReviews!.length, 1);
      assert.throws(() => parseFinalSceneReviews(history, "other"), /Invalid/);
      assert.throws(() => parseFinalSceneReviews(history + history, "saltlight"), /Invalid/);
      assert.throws(() => parseFinalSceneReviews(history.trim(), "saltlight"), /Incomplete/);
      const watched = final();
      assert.ok(watched.ok && watched.reviewed && watched.digest === initialReview.digest);
      assert.notEqual(chatFence(), pendingFence, "final review invalidates earlier Chat reads without a timeline edit");
      assert.match(chatScene(), /"finalReview":"reviewed"/);
      const delivery = deliveryProbe(store);
      const at = played.range.endFrame - 1;
      const finished = await delivery.deliver(at, at + 1);
      assert.equal(finished?.status, "done");
      assert.doesNotMatch(finished.output!, /-draft-/);
      assert.deepEqual(finished.filmDelivery?.finalReviewIds, [confirm.requestId]);
      assert.equal(finished.filmDelivery?.draftReviewFrame, undefined);
      await delivery.coordinator["changeLog"].drain();
      await setTrim(store, production(), { shotId, trimInSec: .125 });
      assert.equal(final().ok, false);
      assert.match(chatScene(), /"finalReview":"blocked"/);
      assert.equal((await inspectTakeScore(store, inspection)).ok, false);
      await setTrim(store, production(), { shotId, trimInSec: 0 });
      const restoredReview = final();
      assert.ok(restoredReview.ok && restoredReview.reviewed, "restoring the same range restores the review");
      assert.match(chatScene(), /"finalReview":"reviewed"/);
      await undo();
      assert.deepEqual(await inspectTakeScore(store, inspection), plan);
      assert.equal(calls, 3);
    });
  });
  await store.close();
  store = await WorldStore.open(dir);
  assert.deepEqual(production().findingReviews?.map(row => row.decision.kind),
    ["flag", "allow", "allow", "flag", "allow", "reopen", "allow", "reopen", "reopen", "flag", "allow"]);
  await writeFile(join(dir, copy), "changed copy");
  assert.equal((await inspectTakeScore(store, inspection)).ok, false);
  await rename(join(dir, copy), join(dir, copy + ".away"));
  const absent = await inspectTakeScore(store, inspection);
  assert.ok(!absent.ok && /Restore the approved composition for shot 12/.test(absent.reason));
  await rename(join(dir, copy + ".away"), join(dir, copy));
  await writeFile(join(dir, copy), drawing);
  assert.deepEqual(await inspectTakeScore(store, inspection), plan);
  await t.test("restores the exact previous picture through Cut history and preserves charges and review evidence", async () => {
    const takeId = cleanTakeId;
    const shotId = "sh_12";
    const previous = structuredClone(production().selections);
    const take = () => production().takes.find(item => item.id === takeId)!;
    const original = structuredClone(take());
    const savedCut = () => {
      const state = production().timeline;
      if (state?.status !== "ready") throw new Error("Missing Cut");
      return state.timeline;
    };
    const picture = () => savedCut().tracks.flatMap(track => track.clips)
      .find(clip => clip.source.kind === "shot" && clip.source.shotId === shotId)!;
    const commands = [{ kind: "switch-take", shotId, takeId },
      { kind: "set-clip-audio", clipId: picture().id, audio: "mute" }] as const;
    const ownSound = () => picture().audio;
    const beforeSound = ownSound();
    await applyHumanTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: savedCut().revision,
      sourceFingerprint: storyTimelineFingerprint(production()), commands });
    assert.equal(ownSound(), "mute");
    const cut = buildRenderPlan({ production: production(), artifacts: store.getBundle().artifacts,
      timeline: production().timeline, scope: { kind: "production" }, preset: "review-cut" });
    assert.ok(cut.ok);
    assert.ok(!cut.plan.audio.some(item => item.role === "picture" && item.path.includes(takeId)));
    const reviews = await readFile(join(root, "reviews.jsonl"), "utf8");
    const plan = returnRestoration(production(), takeId, shotId);
    assert.ok(plan);
    assert.equal(plan.changes[0]!.restoreSound, true);
    assert.equal(plan.selections[0]?.previous?.startFrameArtifactId, id);
    const restore = { kind: "undo", baseRevision: plan.baseRevision, requestId: ulid(),
      restoreReturn: { takeId, shotId, timelineHash: plan.timelineHash } } as const;
    const undo = () => applyHumanTimelineCommand(store, "saltlight", restore);
    await assert.rejects(applyTimelineCommand(store, "saltlight", restore), /changed/);
    await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { ...restore,
      restoreReturn: { ...restore.restoreReturn, timelineHash: sha256("different") } }), /changed/);
    await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { ...restore,
      restoreReturn: { ...restore.restoreReturn, takeId: "tk_" + ulid() } }), /changed/);
    await setTrim(store, production(), { shotId, trimInSec: .125 });
    assert.equal(returnRestoration(production(), takeId, shotId), null);
    await assert.rejects(undo(), /changed/);
    assert.equal(savedCut().revision, restore.baseRevision);
    assert.equal(production().selections[shotId]!.trimInSec, .125);
    await setTrim(store, production(), { shotId, trimInSec: 0 });
    await undo();
    assert.deepEqual(production().selections, previous);
    assert.equal(ownSound(), beforeSound);
    assert.equal(savedCut().revision, restore.baseRevision + 1);
    assert.equal(savedCut().history.redo.length, 1);
    await assert.rejects(undo(), /changed/);
    await store.close();
    store = await WorldStore.open(dir);
    assert.deepEqual(production().selections, previous);
    assert.deepEqual(take(), original);
    assert.equal(await readFile(join(root, "reviews.jsonl"), "utf8"), reviews);
    await applyHumanTimelineCommand(store, "saltlight", { kind: "redo", baseRevision: savedCut().revision });
    assert.equal(production().selections[shotId]?.acceptedTakeId, takeId);
    assert.equal(ownSound(), "mute");
    await assert.rejects(undo(), /changed/);
    assert.deepEqual(take().cost, original.cost);
    await applyHumanTimelineCommand(store, "saltlight", { kind: "undo", baseRevision: savedCut().revision });
    assert.deepEqual(production().selections, previous);
  });

  timeline.revision++;
  timeline.mix.speechFirst = !timeline.mix.speechFirst;
  await save();
  const [allowed, reopened] = production().findingReviews!.filter(row => row.finding === "flash").slice(-2);
  const { format: _format, by: _by, ts: _ts, ...decision } = allowed!;
  await assert.rejects(reviewReturnFinding(store, { ...decision, kind: "review-return-finding", worldId: store.worldId,
    requestId: ulid(), previousId: reopened!.requestId }), /changed/);
  const second = await request();
  assert.equal((await inspectTakeScore(store, inspection)).ok, false);
  await writeFile(file, "different bytes");
  assert.deepEqual(await readFile(join(dir, copy)), drawing);
  await assert.rejects(approveAnimatic(store, second), /Shot 12 · Cut frames \d+–\d+ · .*changed on disk/);
  assert.deepEqual(production().animaticApprovals?.map(entry => entry.digest), [first.expectedDigest]);
  await writeFile(file, drawing);
  await approveAnimatic(store, second);
  assert.equal((await inspectTakeScore(store, inspection)).ok, false);
  assert.deepEqual(production().animaticApprovals?.map(entry => entry.digest), [first.expectedDigest, second.expectedDigest]);
  await assert.rejects(approveAnimatic(store, { ...second, requestId: ulid() }), /Another approval/);

  const before = production();
  await assert.rejects(acceptTake(store, before, { shotId: "sh_12", takeId: cleanTakeId, by: "user" }), /latest animatic/);
  const state = before.timeline;
  assert.ok(state?.status === "ready");
  await assert.rejects(applyHumanTimelineCommand(store, "saltlight", { kind: "commands", baseRevision: state.timeline.revision,
    sourceFingerprint: storyTimelineFingerprint(before), commands: [{ kind: "switch-take", shotId: "sh_12", takeId: cleanTakeId }] }),
    /latest animatic/);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(production().selections, before.selections);
  assert.deepEqual(production().reviews, before.reviews);
  assert.deepEqual(production().takes, before.takes);
});
