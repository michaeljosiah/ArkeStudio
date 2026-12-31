import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import {
  animaticDecision, captureAnimaticRange, ClientMessageSchema, returnPictureChange, returnRestoration, storyTimelineFingerprint,
  SceneSchema, stageSourceFingerprintInput, STAGE_CAMERA_EVALUATOR_VERSION, topviewReturnReview, ulid, type Job, type Take, type TopviewDecision,
} from "@arke-studio/contracts";
import { createNodeMediaHost } from "../../src/media/node-media-host.js";
import { approveAnimatic } from "../../src/productions/animatic-approval.js";
import { applyReturnConform } from "../../src/productions/return-conform.js";
import { inspectTakeScore } from "../../src/productions/take-request.js";
import { applyHumanTimelineCommand, assembleTimelineScene } from "../../src/productions/timeline.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { measureBoardCuts } from "../../src/takes/board-cuts.js";
import { acceptTake } from "../../src/takes/review.js";
import { WorldStore } from "../../src/world/store.js";
import { sha256 } from "../../src/world/text-files.js";
import { wav } from "../audio/helpers.js";
import { tempDir } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";
import { dialogueReturn, hasMediaTools } from "./dialogue-return.js";

it("decodes fresh dialogue when two returns share a picture cut (#3828)", { skip: !hasMediaTools }, async t => {
  const dir = await tempDir("repeat-return-"), path = join(dir, "voice.wav");
  await writeFile(path, wav(Array.from({ length: 12000 }, (_, i) => Math.round(6000 * Math.sin(i / 12)))));
  const ffmpeg = process.env.ARKE_FFMPEG ?? "ffmpeg", ffprobe = process.env.ARKE_FFPROBE ?? "ffprobe";
  const { agentMediaTools: tools } = createNodeMediaHost({ ffmpeg, ffprobe, slateFont: "", workerPath: "" });
  async function heard(delay: number) {
    const movie = join(dir, "filed-" + delay + ".mp4");
    await writeFile(movie, await dialogueReturn(dir, [{ path }, { path }], 24, 3, [delay, 3000 + delay]));
    const audio = (await tools.probe(movie, t.signal)).streams.find(stream => stream.kind === "audio");
    assert.ok(audio);
    const samples = await tools.monoAudio!(movie, audio, 0, 6, 16000, t.signal);
    return [0, .5, 3, 3.5].map(at => samples.subarray((at + .05) * 16000, (at + .15) * 16000)
      .some(sample => Math.abs(sample) > .05));
  }
  assert.deepEqual(await heard(0), [true, false, true, false]);
  assert.deepEqual(await heard(500), [false, true, false, true]);
});

for (const early of [6, 0]) it(early
  ? "conforms a filed pass once and reopens with one Undo for both picture and timing (#3827)"
  : "places both shots on the approved cut and reopens with a single Undo (#3827)", { skip: !hasMediaTools }, async t => {
  const dir = await makeTempWorld();
  const productionId = "saltlight", sceneId = "sc_04";
  const root = join(dir, "productions", productionId);
  const file = join(root, "scenes", "04-the-verse-rises.json");
  const page = JSON.parse(await readFile(file, "utf8"));
  delete page.inherits;
  const coversShots = ["sh_12", "sh_13"];
  page.shots = coversShots.map((id, i) => ({ id, number: 12 + i, title: id, description: "Empty gate", durationSec: 3 }));
  page.shots.push({ id: "sh_14", number: 14, title: "Rail", description: "Empty rail", durationSec: 4,
    staging: { version: 1, cast: [], sets: [], keys: [{ t: 0, p: [0, 1, 4], l: [0, 1, 0] }] } });
  const scene = SceneSchema.parse(page), rail = scene.shots[2]!;
  const camera = "ar_" + ulid(), movie = Buffer.from("Stage movie for the next shot");
  rail.staging!.playblast = { artifactId: camera, evaluatorVersion: STAGE_CAMERA_EVALUATOR_VERSION, version: 1,
    durationSec: 4, aspect: "16:9", sourceFingerprint: sha256(stageSourceFingerprintInput(scene, rail, "16:9")).slice(7) };
  await writeFile(file, JSON.stringify(scene));
  const selections: Record<string, unknown> = {};
  const at = "2026-12-01T11:00:00Z";
  await writeFile(join(dir, "artifacts", "rail.mp4"), movie);
  await writeFile(join(dir, "artifacts", "rail.mp4.json"), JSON.stringify({ id: camera, file: "rail.mp4", kind: "video",
    hash: sha256(movie), links: [productionId, sceneId, rail.id], created: at, production: productionId,
    origin: { by: "system", producedBy: "stage:" + rail.id },
    mediaInfo: { durationSec: 4, frameRate: 30, width: 1280, height: 720, hasAudio: false } }));
  for (const shot of coversShots) {
    const id = "ar_" + ulid();
    const path = join(dir, "artifacts", shot + ".png");
    const image = encodePng(solidImage(64, 36, [shot === "sh_12" ? 100 : 220, 50, 70, 255]));
    await writeFile(path, image);
    await writeFile(path + ".json", JSON.stringify({ id, kind: "image", file: shot + ".png", hash: sha256(image),
      origin: { by: "user" }, links: [], created: at }));
    selections[shot] = { trimInSec: 0, startFrameArtifactId: id };
  }
  await writeFile(join(root, "selections.json"), JSON.stringify(selections));
  const roomId = "ar_" + ulid(), room = wav(Array.from({ length: 6 * 48000 }, (_, i) => Math.round(1900 * Math.sin(i / 28))));
  await writeFile(join(dir, "artifacts", "room.wav"), room);
  await writeFile(join(dir, "artifacts", "room.wav.json"), JSON.stringify({ id: roomId, file: "room.wav",
    kind: "audio", hash: sha256(room), origin: { by: "user" }, links: [], created: at,
    mediaInfo: { hasAudio: true, durationSec: 6, audioSampleRateHz: 48000 } }));
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const capture = () => {
    const result = captureAnimaticRange(production(), store.getBundle().artifacts, sceneId);
    if (!result.ok) throw new Error(result.reason);
    return result.range;
  };
  const base = { productionId, worldId: store.worldId };
  await assembleTimelineScene(store, productionId, sceneId, { baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production()) });
  const state = production().timeline;
  assert.ok(state?.status === "ready");
  await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: state.timeline.revision,
    sourceFingerprint: "", commands: [
      { kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room" },
      { kind: "place", trackId: "tr_room", clip: { id: "cl_room", startFrame: 0, sourceInFrames: 0,
        durationFrames: 6 * state.timeline.frameRate, source: { kind: "artifact", artifactId: roomId, label: "Room" } } },
    ] });
  const original = capture(), decision = animaticDecision(production(), original);
  assert.equal(original.plan.audio.length, 1);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  const inspection = await inspectTakeScore(store, { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId,
    approvalId, resolution: 720, clipIds: original.slots.slice(0, 2).map(shot => shot.clipId) });
  if (!inspection.ok) throw new Error(inspection.reason);
  const { request, digest } = inspection;
  const fps = request.frameRate, quoteId = ulid(), payableMicros = 3000000;
  const topviewDecision: TopviewDecision = { approvedAt: at, request,
    quote: { id: quoteId, digest, payableMicros, listMicros: payableMicros, balanceMicros: 5000000, expiresAt: at, account: digest },
    approval: { ...base, kind: "approve-topview-take", requestId: ulid(), quoteId, digest, payableMicros,
      budgetMicros: payableMicros, microUsdPerCredit: 50000, allowUploadAndSpend: true,
      reviewedRightsAndLikenesses: true, acceptsUnreservedPrice: true } };
  const ffmpeg = process.env.ARKE_FFMPEG ?? "ffmpeg", ffprobe = process.env.ARKE_FFPROBE ?? "ffprobe";
  const { mediaProbe, agentMediaTools: tools } = createNodeMediaHost({ ffmpeg, ffprobe, slateFont: "", workerPath: "" });
  const actualCut = 3 * fps - early;
  const landing = `productions/${productionId}/incoming/${quoteId}`;
  await mkdir(join(dir, landing), { recursive: true });
  const result = spawnSync(ffmpeg, ["-nostdin", "-v", "error",
    "-f", "lavfi", "-i", `testsrc2=size=320x180:rate=${fps}:duration=3`,
    "-f", "lavfi", "-i", `smptebars=size=320x180:rate=${fps}:duration=4`,
    "-f", "lavfi", "-i", "sine=frequency=920:duration=6",
    "-filter_complex", `[0:v]trim=end_frame=${actualCut}[a];[a][1:v]concat=n=2:v=1:a=0[v]`,
    "-map", "[v]", "-map", "2:a", "-t", "6", "-c:v", "mpeg4", "-c:a", "aac", join(dir, landing, "pass.mp4")],
  { windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 0, String(result.stderr));
  const job: Job = { ...base, id: "jb_" + ulid(), idempotencyKey: quoteId, status: "succeeded", providerJobId: "test",
    capability: "video", provider: "topview", model: "topview-happywan", target: { kind: "scene-pass", id: sceneId, coversShots },
    estimatedMicroUsd: 150000, attempt: 1, landing: { dir: landing }, landedFiles: [landing + "/pass.mp4"], error: null,
    createdAt: at, updatedAt: at, params: { topviewDecision, prompt: request.prompt, provenance: { canonRevision: 1, sheets: { "maren-kest": 5 } },
      shotPlan: request.pieces.map((p, i) => ({ shotId: p.shotId, number: 12 + i, startSec: p.takeStart / fps, endSec: p.takeEnd / fps })) } };
  const [source, ...segments] = await recordTakesFromJob(store, job, 150000,
    { mediaProbe, pictureTools: tools, boardCuts: (path, signal) => measureBoardCuts(tools, path, signal) });
  assert.ok(source?.media);
  assert.equal(segments.length, 2);
  await store.close();
  store = await WorldStore.open(dir);
  const current = production().takes.find(take => take.id === source.id)!;
  const review = topviewReturnReview(production(), current, "sh_12", store.getBundle().artifacts)!;
  assert.deepEqual(review.cuts, [actualCut]);
  const change = returnPictureChange(production(), review, original.slots[0]!.clipId);
  assert.ok(change, JSON.stringify([review.mapping, review.picture?.samples.filter(s => s.finding), review.issues]));
  assert.equal(change.switches.length, 2);
  if (!early) {
    assert.deepEqual(change.proposal.moves, []);
    assert.ok(change.edits.every(edit => edit.kind === "set-clip-audio"));
    const one = returnPictureChange(production(), review, change.groupId, 0);
    assert.ok(one && one.expectedDigest !== change.expectedDigest && one.switches.length === 1);
  }
  const message = ClientMessageSchema.parse({ ...base, kind: "apply-return-conform", sourceId: source.id, groupId: change.groupId,
    requestId: ulid(), expectedDigest: change.expectedDigest });
  assert.ok(message.kind === "apply-return-conform");
  const before = structuredClone(production());
  if (early) {
    const short = { shotId: "sh_12", takeId: segments[0]!.id };
    await assert.rejects(acceptTake(store, production(), { ...short, by: "user" }), /short by 6 frames/i);
    await assert.rejects(applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: change.baseRevision,
      sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "switch-take", ...short }] }), /short by 6 frames/i);
  } else {
    await assert.rejects(applyReturnConform(store, { ...message, sourceInFrame: 0 }), /changed/);
  }
  assert.deepEqual(production().selections, before.selections);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(production().reviews, before.reviews);
  await assert.rejects(applyReturnConform(store, { ...message, expectedDigest: sha256("stale") }), /changed/);
  const path = join(dir, change.sourcePath), bytes = await readFile(path);
  await writeFile(path, "changed");
  await assert.rejects(applyReturnConform(store, message), /changed/);
  await writeFile(path, bytes);
  await store.close();
  store = await WorldStore.open(dir);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(production().selections, before.selections);
  const copy = join(root, "animatics", change.record.media.find(item => item.path === "artifacts/room.wav")!.file);
  await writeFile(copy, "changed");
  await assert.rejects(applyReturnConform(store, message), /media changed/);
  await writeFile(copy, room);
  await applyReturnConform(store, message);
  await assert.rejects(applyReturnConform(store, message), /changed/);
  await store.close();
  store = await WorldStore.open(dir);
  assert.deepEqual(coversShots.map(id => production().selections[id]?.acceptedTakeId), segments.map(segment => segment.id));
  const placed = capture();
  assert.deepEqual(placed.plan.audio, original.plan.audio);
  assert.deepEqual(placed.slots.map(s => s.startFrame - placed.startFrame), [0, actualCut, 6 * fps]);
  assert.equal(placed.slots[2]?.sourceId, camera);
  assert.deepEqual(placed.slots[2], original.slots[2]);
  assert.equal(production().selections.sh_14, undefined, "placing a pass cannot seed the next shot from its last frame");
  assert.equal(placed.endFrame, original.endFrame);
  assert.ok(returnRestoration(production(), segments[1]!.id, "sh_13"), "restore the muted pair");
  const next = await inspectTakeScore(store, { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId,
    approvalId, resolution: 720, clipIds: original.slots.slice(0, 2).map(shot => shot.clipId) });
  if (!next.ok) throw new Error(next.reason);
  assert.deepEqual(next.request, request, "the measured cut must not rewrite the approved Take Score");
  assert.deepEqual(capture().slots, placed.slots, "comparison leaves the working cut alone");
  for (const edit of ["manual trim", "extra cut", "missing selection", "changed mix"]) {
    const copy = structuredClone(production());
    if (copy.timeline?.status !== "ready") throw new Error("Expected the placed return");
    const movie: Take = copy.takes.find(take => take.id === source.id)!;
    const clips = copy.timeline.timeline.tracks.flatMap(track => track.clips);
    if (edit === "manual trim") clips.find(item => item.id === placed.slots[1]!.clipId)!.sourceInFrames++;
    if (edit === "extra cut") (movie.params.topviewCuts as { cuts: number[] }).cuts.push(5);
    if (edit === "missing selection") delete copy.selections.sh_13!.acceptedTakeId;
    if (edit === "changed mix") clips.find(item => item.id === "cl_room")!.gainDb = -4;
    const remake = topviewReturnReview(copy, movie, "sh_12", store.getBundle().artifacts)?.remake;
    if (!early && edit === "missing selection") {
      assert.deepEqual(remake?.request, request, "an on-time shot can stand alone beside the approved drawing");
    } else assert.equal(remake, null, edit);
  }
  const timeline = () => {
    const state = production().timeline;
    assert.ok(state?.status === "ready");
    return state.timeline;
  };
  await t.test("rejects one segment and restores the pair across later mix edits through reopen and Redo (#3827)", async () => {
    const revision = timeline().revision;
    const switchEntry = timeline().history.undo.at(-1);
    const shotId = "sh_13", takeId = segments[1]!.id;
    const stale = returnRestoration(production(), takeId, shotId)!;
    for (const mix of [{ duckingDb: -12 }, { speechFirst: false }]) {
      await applyHumanTimelineCommand(store, productionId, { kind: "commands", baseRevision: timeline().revision,
        requestId: ulid(), sourceFingerprint: "", commands: [{ kind: "set-mix", mix }] });
    }
    const mixed = timeline().mix;
    const later = timeline().history.undo.slice(-2);
    await store.close();
    store = await WorldStore.open(dir);
    const plan = returnRestoration(production(), takeId, shotId);
    assert.ok(plan);
    assert.equal(plan.laterMixEdits, 2);
    const reviews = production().reviews;
    const citation = { sheet: "maren-kest", field: "appearance" as const, note: "The coat changed." };
    const restore = (timelineHash: string, feedback = citation) => applyHumanTimelineCommand(store, productionId, {
      kind: "undo", baseRevision: plan.baseRevision, requestId: ulid(), restoreReturn: { takeId, shotId, timelineHash, citation: feedback },
    });
    await assert.rejects(restore(stale.timelineHash), /changed/);
    await assert.rejects(restore(plan.timelineHash, { ...citation, sheet: "other" }), /sheet/);
    assert.deepEqual(production().reviews, reviews);
    assert.deepEqual(capture().slots, placed.slots);
    await restore(plan.timelineHash);
    await assert.rejects(restore(plan.timelineHash), /changed/);
    await store.close();
    store = await WorldStore.open(dir);
    const reviewed = production().reviews;
    assert.deepEqual(reviewed, [...reviews, { ts: reviewed.at(-1)?.ts, takeId, shotId, decision: "reject", by: "user", citation }]);
    assert.deepEqual(capture().slots, original.slots);
    assert.deepEqual(production().selections, before.selections);
    assert.deepEqual(timeline().mix, mixed);
    assert.deepEqual(timeline().history.undo.slice(-2), later);
    assert.deepEqual(timeline().history.redo.at(-1), switchEntry);
    await applyHumanTimelineCommand(store, productionId, { kind: "redo", baseRevision: timeline().revision });
    assert.deepEqual(capture().slots, placed.slots);
    assert.deepEqual(timeline().mix, mixed);
    assert.deepEqual(production().reviews, reviewed);
    assert.equal(timeline().revision, revision + 4);
  });
  // Ordinary Undo still targets the most recent edit. Remove the placement, then each mix change.
  for (let i = 0; i < 3; i++) {
    await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: timeline().revision, requestId: ulid() });
    if (i === 0) assert.deepEqual(capture().slots, original.slots);
  }
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(production().selections, before.selections);
  assert.deepEqual(production().animaticApprovals, before.animaticApprovals);
  assert.deepEqual(production().takes, before.takes);

  if (!early) return;
  // Leave the short shot alone. Use three of the reaction's six spare frames.
  const latest = topviewReturnReview(production(), current, "sh_12", store.getBundle().artifacts)!;
  const groupId = original.slots[1]!.clipId, sourceInFrame = actualCut + 3;
  assert.equal(returnPictureChange(production(), latest, original.slots[0]!.clipId, 0), null);
  assert.equal(returnPictureChange(production(), latest, groupId, actualCut + 7), null);
  const slip = returnPictureChange(production(), latest, groupId, sourceInFrame);
  assert.ok(slip);
  const place = { ...message, requestId: ulid(), groupId, sourceInFrame, expectedDigest: slip.expectedDigest };
  for (const invalid of [-1, 1.5, 2 ** 53]) {
    assert.equal(ClientMessageSchema.safeParse({ ...place, sourceInFrame: invalid }).success, false);
  }
  await assert.rejects(applyReturnConform(store, { ...place, sourceInFrame: sourceInFrame + 1 }), /changed/);
  await applyReturnConform(store, place);
  await assert.rejects(applyReturnConform(store, place), /changed/);
  await store.close();
  store = await WorldStore.open(dir);
  const single = capture();
  assert.deepEqual(single.plan.audio, original.plan.audio);
  assert.deepEqual(single.slots[0], original.slots[0]);
  assert.deepEqual(single.slots[2], original.slots[2]);
  assert.equal(production().selections.sh_14, undefined);
  assert.deepEqual(production().selections.sh_12, before.selections.sh_12);
  assert.equal(production().selections.sh_13?.acceptedTakeId, segments[1]!.id);
  assert.equal(single.slots[1]!.sourceInSec * fps, sourceInFrame);
  assert.equal(single.slots[1]!.startFrame, original.slots[1]!.startFrame);
  assert.equal(single.slots[1]!.endFrame, original.slots[1]!.endFrame);
  const restore = returnRestoration(production(), segments[1]!.id, "sh_13");
  assert.ok(restore, "restore the muted reaction");
  const other = structuredClone(production());
  assert.ok(other.timeline?.status === "ready");
  const prior = other.timeline.timeline.history.undo.at(-1);
  assert.ok(prior?.kind === "change" && prior.selections[0]?.before);
  prior.selections[0].before.acceptedTakeId = "tk_" + ulid();
  assert.equal(returnRestoration(other, segments[1]!.id, "sh_13"), null, "a previous take's mute is a sound edit");
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: slip.baseRevision + 1, requestId: ulid(),
    restoreReturn: { takeId: segments[1]!.id, shotId: "sh_13", timelineHash: restore.timelineHash } });
  assert.deepEqual(capture().slots, original.slots);
  assert.deepEqual(production().selections, before.selections);
  assert.deepEqual(production().animaticApprovals, before.animaticApprovals);
  assert.deepEqual(production().takes, before.takes);
});
