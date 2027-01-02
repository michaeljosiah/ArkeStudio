import { resolvePerformanceAudioReferences, readCharacterAudioInputs, preparePerformanceAudioRange, resolveCastVoices } from "../../src/audio/reference-inputs.js";
import { planCharacterAudio, characterAudioInstructions } from "@arke-studio/contracts";
import { FalClient } from "../../../providers/src/clients/fal.js";
import { ProposalManager } from "../../src/gate/proposals.js";
import { placeSelectedPerformance, validatePlacedPerformanceBytes, proposePerformanceDuration } from "../../src/audio/performance-placement.js";
import { applyTimelineCommand, assembleTimelineScene } from "../../src/productions/timeline.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { storyTimelineFingerprint, buildRenderPlan, assembleSceneWithReads, sceneAssemblyDigest } from "@arke-studio/contracts";
import { writePerformanceBible } from "../../src/audio/performance-bible.js";
import { saveRehearsalNote } from "../../src/audio/rehearsal-notes.js";
import { planTableRead } from "../../src/audio/table-read.js";
import { SHIPPED_MANIFEST } from "../../../providers/src/manifest-data.js";
import assert from "node:assert/strict";
import { it } from "node:test";
import { writeFile, readFile, rename, lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { orderedShots, resolvePerformanceLine, performanceLineKey, ulid } from "@arke-studio/contracts";
import { WorldStore } from "../../src/world/store.js";
import { reviewPerformance, clearPerformanceSelection, selectKeptPerformance, choosePerformance } from "../../src/audio/performance-review.js";
import { purgePerformance } from "../../src/audio/performance-purge.js";
import { keepPerformanceRecording, currentPerformanceTarget } from "../../src/audio/performances.js";
import { readAudioRights } from "../../src/audio/rights.js";
import { createAudioMediaTools } from "../../src/audio/media-tools.js";
import { makeTempWorld } from "../world/helpers.js";
import { wav } from "./helpers.js";

it("keeps the original audio file and a measured alternative for one line without transfer or selection (#3819)", { skip: !process.env.ARKE_FFMPEG }, async t => {
  const ffmpeg = process.env.ARKE_FFMPEG!;
  const runner = createNodeMediaProcessRunner({ ffmpeg, ffprobe: process.env.ARKE_FFPROBE ?? "ffprobe" });
  const tools = createAudioMediaTools(runner);
  const dir = await makeTempWorld();
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = store.getBundle().productions[0]!;
  const scene = production.scenes.find(s => orderedShots(s).some(shot => resolvePerformanceLine(s, shot.id).ok))!;
  const shot = orderedShots(scene).find(s => resolvePerformanceLine(scene, s.id).ok)!;
  const rights = await readAudioRights(store);
  for (const [extension, contentType] of [["wav", "audio/wav"], ["mp3", "audio/mpeg"], ["m4a", "audio/mp4"]] as const) {
    const absolutePath = join(dir, "actor." + extension);
    const encoded = await runner.run("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i",
      "sine=frequency=440:sample_rate=44100:duration=1.375", "-ac", "2", absolutePath],
      { signal: store.closingSignal, timeoutMs: 30000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
    assert.equal(encoded.code, 0, encoded.stderr);
    const original = await readFile(absolutePath);
    const spool = { async claim() { return { absolutePath, contentType, sizeBytes: original.length }; }, async discard() {} };
    const record = await keepPerformanceRecording(store, tools, spool, { kind: "keep-performance-recording", requestId: ulid(),
      worldId: store.worldId, productionId: production.meta.id, sceneId: scene.id, shotId: shot.id, expectedSceneVersion: scene.version,
      spoolId: "00000000-0000-4000-8000-000000000000", captureBasis: "authorized", select: false }, async () => "Other words.");
    const source = record.provenance.source;
    assert.ok(source.kind === "performance-recording");
    assert.equal(source.sourceFile, "source." + extension);
    assert.deepEqual(await readFile(join(dir, "productions", production.meta.id, "performances", record.id, source.sourceFile)), original);
    assert.equal(record.provenance.outputTechnical.sampleRateHz, 48000);
    assert.equal(record.provenance.outputTechnical.channels, 1);
    assert.ok(Math.abs(record.provenance.outputTechnical.durationSec! - 1.375) < .025);
    assert.equal(record.transcript?.status, "compared");
    assert.equal(record.cloudBasis, undefined);
    await store.close();
    store = await WorldStore.open(dir);
    const current = store.getBundle().productions.find(item => item.meta.id === production.meta.id)!;
    assert.deepEqual(current.performances.find(read => read.id === record.id), record);
    assert.deepEqual(current.performanceReview, production.performanceReview);
    assert.deepEqual(current.timeline, production.timeline);
    assert.deepEqual(await readAudioRights(store), rights);
  }
});

it("measures a streamed WebM reading without a duration header and keeps it for review (#3819)", { skip: !process.env.ARKE_FFMPEG }, async t => {
  const ffmpeg = process.env.ARKE_FFMPEG!;
  const runner = createNodeMediaProcessRunner({ ffmpeg,
    ffprobe: process.env.ARKE_FFPROBE ?? join(dirname(ffmpeg), process.platform === "win32" ? "ffprobe.exe" : "ffprobe") });
  const tools = createAudioMediaTools(runner);
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir); t.after(() => store.close());
  const production = store.getBundle().productions[0]!;
  const scene = production.scenes.find(s => orderedShots(s).some(shot => resolvePerformanceLine(s, shot.id).ok))!;
  const shot = orderedShots(scene).find(s => resolvePerformanceLine(scene, s.id).ok)!;
  const absolutePath = join(dir, "capture.webm");
  const encoded = await runner.run("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i",
    "sine=frequency=440:sample_rate=48000:duration=1.375", "-ac", "2", "-c:a", "libopus", "-live", "1", absolutePath],
    { signal: store.closingSignal, timeoutMs: 30000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
  assert.equal(encoded.code, 0, encoded.stderr);
  const probe = await tools.probe({ absolutePath, signal: store.closingSignal });
  assert.equal(probe.technical.durationSec, null);
  const spool = { async claim() { return { absolutePath, contentType: "audio/webm", sizeBytes: probe.technical.sizeBytes! }; }, async discard() {} };
  const record = await keepPerformanceRecording(store, tools, spool, { kind: "keep-performance-recording", requestId: ulid(),
    worldId: store.worldId, productionId: production.meta.id, sceneId: scene.id, shotId: shot.id, expectedSceneVersion: scene.version,
    spoolId: "00000000-0000-4000-8000-000000000000", captureBasis: "self", select: false });
  assert.equal(record.provenance.source.sourceMediaHash, probe.sourceHash);
  assert.equal(record.provenance.outputTechnical.durationSec, 1.375);
  assert.equal(record.provenance.outputTechnical.sampleRateHz, 48000);
  assert.equal(record.cloudBasis, undefined);
  await store.reload();
  const saved = store.getBundle().productions.find(item => item.meta.id === production.meta.id)!;
  assert.deepEqual(saved.performances, [record]);
  assert.deepEqual(saved.performanceReview, production.performanceReview);
});

it("keeps one immutable scratch through retries and reopen without selecting picture or voice", async t => {
  const dir = await makeTempWorld();
  let store = await WorldStore.open(dir); t.after(() => store.close());
  const bundle = store.getBundle(), production = bundle.productions[0]!;
  const scene = production.scenes.find(scene => orderedShots(scene).some(s => resolvePerformanceLine(scene, s.id).ok))!;
  const shot = orderedShots(scene).find(s => resolvePerformanceLine(scene, s.id).ok)!;
  const originalSelections = structuredClone(production.selections), originalKits = structuredClone(bundle.referenceKits);
  const bytes = wav(Array.from({ length: 48000 }, (_, i) => Math.round(Math.sin(i / 10) * 3000)));
  const source = join(dir, "capture.webm"); await writeFile(source, bytes);
  let claims = 0;
  const spool = { async claim() { claims++; return { absolutePath: source, contentType: "audio/webm", sizeBytes: bytes.length }; }, async discard() {} };
  const tools = createAudioMediaTools({ async run(tool, args) {
    let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "1", format_name: "wav" }, streams: [{ codec_type: "audio",
      codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else if (args.includes("-t")) {
      const start = Math.round(Number(args[args.indexOf("-ss") + 1]) * 48000);
      const length = Math.round(Number(args[args.indexOf("-t") + 1]) * 48000);
      await writeFile(args.at(-1)!, wav(Array.from({ length }, (_, i) => Buffer.from(bytes).readInt16LE(44 + (start + i) * 2))));
    } else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  const request = { kind: "keep-performance-recording" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    sceneId: scene.id, shotId: shot.id, expectedSceneVersion: scene.version, spoolId: "00000000-0000-4000-8000-000000000000", captureBasis: "self" as const };
  const record = await keepPerformanceRecording(store, tools, spool, request);
  assert.equal(record.kind, "scratch"); assert.equal(record.transcript?.status, "unavailable");
  assert.deepEqual(await keepPerformanceRecording(store, tools, spool, request), record);
  assert.equal(claims, 1);
  await store.close(); store = await WorldStore.open(dir);
  const current = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.deepEqual(current.performances, [record]);
  assert.deepEqual(current.selections, originalSelections);
  assert.deepEqual(store.getBundle().referenceKits, originalKits);
  assert.deepEqual(await readFile(join(dir, `productions/${production.meta.id}/performances/${record.id}/${record.file}`)), Buffer.from(bytes));
  await assert.rejects(keepPerformanceRecording(store, tools, spool, { ...request, requestId: ulid(), expectedSceneVersion: scene.version + 1 }), /scene changed/);
  assert.equal(claims, 1);
  await assert.rejects(purgePerformance(store, production.meta.id, record.id, [{ worldId: store.worldId, params: { sourcePerformanceId: record.id } }] as never), /referenced/);
  const performanceDir = join(dir, `productions/${production.meta.id}/performances/${record.id}`);
  await store.ownedWrite(() => rename(performanceDir, join(dir, `.staging/performance-purge/${record.id}`)));
  await store.close(); store = await WorldStore.open(dir);
  assert.equal(store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.performances.length, 1, "an unjournalled purge restores its manifest and bytes");
  await purgePerformance(store, production.meta.id, record.id, []);
  assert.equal(await lstat(performanceDir).catch(() => null), null);
  await store.close(); store = await WorldStore.open(dir);
  assert.equal(store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.performances.length, 0);
  await assert.rejects(keepPerformanceRecording(store, tools, spool, request), /purged/);
  assert.equal(claims, 1, "a tombstone prevents stale Keep from claiming again");
  const next = await keepPerformanceRecording(store, tools, spool, { ...request, requestId: ulid() });
  const review = { kind: "review-performance" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    performanceId: next.id, decision: "accept" as const, expectedReviewHash: null, expectedSelectionHash: null };
  await reviewPerformance(store, review);
  await reviewPerformance(store, review);
  const reviewed = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(reviewed.performanceReview.reviews.length, 1, "retry does not duplicate review");
  assert.equal(reviewed.performanceReview.selections[performanceLineKey(next.target)]?.performanceId, next.id);
  assert.deepEqual(reviewed.selections, originalSelections, "performance acceptance never changes picture selection");
  await assert.rejects(reviewPerformance(store, { ...review, requestId: ulid() }), /review changed/);
  const durationRequest = { kind:"propose-performance-duration" as const,requestId:ulid(),worldId:store.worldId,productionId:production.meta.id,
    performanceId:next.id,expectedSceneVersion:scene.version,leadInSec:0.25,timing:{postHandle:{kind:"reaction" as const,durationSec:0.5},overflow:{mode:"forbid" as const}} };
  const durationProposal=await proposePerformanceDuration(store,durationRequest);
  assert.equal(store.getBundle().productions.find(p=>p.meta.id===production.meta.id)!.scenes.find(s=>s.id===scene.id)!.version,scene.version,"timing stays proposed until accepted");
  assert.equal(durationProposal.kind,"scene-edit");
  await assert.rejects(proposePerformanceDuration(store,{...durationRequest,expectedSceneVersion:scene.version+1}),/line changed/);
  await new ProposalManager(store).discard(durationProposal.id);
  await applyTimelineCommand(store, production.meta.id, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(reviewed),
    commands: [{ kind: "add-track", trackId: "tr_score", trackKind: "music", name: "Score" },
      { kind: "place", trackId: "tr_picture", clip: { id: "cl_dialogue_picture", startFrame: 0, durationFrames: 300, sourceInFrames: 0,
      source: { kind: "shot", shotId: shot.id, sceneNumber: scene.number, shotNumber: shot.number, label: shot.title } } }] });
  const withTimeline = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(withTimeline.timeline?.status, "ready");
  if (withTimeline.timeline?.status !== "ready") throw new Error("timeline missing");
  const referenceRequest = { performanceId: next.id, hash: next.provenance.outputHash,
    acceptedReviewAt: withTimeline.performanceReview.reviews.filter(r => r.performanceId === next.id).at(-1)!.ts,
    intent: "performance-sync" as const, warningCodes: Object.values(next.provenance.qualityReport.checks).filter(c => c.outcome === "warning").map(c => c.code),
    singleSpeaker: true as const, noMusic: true as const, cloudBasis: "self" as const };
  await assert.rejects(resolvePerformanceAudioReferences(store, production.meta.id, scene.id,
    [{ ...referenceRequest, hash: `sha256:${"a".repeat(64)}` }], ulid()), /changed/);
  const performanceReferences = await resolvePerformanceAudioReferences(store, production.meta.id, scene.id, [referenceRequest], ulid());
  const videoModel = SHIPPED_MANIFEST.models.find(m => m.id === "seedance-2.0-fast")!;
  const audioPlan = planCharacterAudio({ scene, shots: [shot], sheets: store.getBundle().sheets, kits: [], model: videoModel,
    imageCount: 1, performanceReferences });
  assert.deepEqual(audioPlan.problems, []);
  const audioJob = { model: videoModel.id, provider: videoModel.provider, params: { audioReferences: audioPlan,
    references: ["character.png"], prompt: characterAudioInstructions(audioPlan), durationSec: 5 } };
  const prepared = await readCharacterAudioInputs(store, audioJob);
  let submitted: Record<string, unknown> | undefined;
  const fal = new FalClient(async (_url, init) => { submitted = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ request_id: "performance-mock" }), { status: 200 }); });
  await fal.submit("mock", { ...audioJob, capability: "video", audioReferences: prepared,
    imageReferences: [{ name: "character.png", contentType: "image/png", data: new Uint8Array([1]) }] });
  assert.equal(submitted!.generate_audio, false);
  assert.deepEqual(submitted!.audio_urls, [`data:audio/wav;base64,${Buffer.from(bytes).toString("base64")}`]);
  assert.equal(submitted!.audioReferences, undefined);
  assert.match(String(submitted!.prompt), /final soundtrack/);
  const mixed = { ...audioJob, params: { ...audioJob.params, audioReferences: { ...audioPlan,
    references: [audioPlan.references[0]!, { ...audioPlan.references[0]!, intent: "voice-reference", label: "@Audio2" }] } } };
  await assert.rejects(readCharacterAudioInputs(store, mixed), /Mixed audio intents/);
  const trimmed = await preparePerformanceAudioRange(store, tools, { kind: "prepare-performance-audio-reference", worldId: store.worldId,
    requestId: ulid(), productionId: production.meta.id, performanceId: next.id, expectedHash: next.provenance.outputHash,
    range: { inSec: 0.125, outSec: 0.875 } });
  assert.equal(trimmed.provenance.outputTechnical.durationSec, 0.75);
  const rangeRequest = { ...referenceRequest, prepared: { operationId: trimmed.operationId, hash: trimmed.provenance.outputHash },
    warningCodes: Object.values(trimmed.provenance.qualityReport.checks).filter(c => c.outcome === "warning").map(c => c.code) };
  const rangeRequestId = ulid();
  const rangeReferences = await resolvePerformanceAudioReferences(store, production.meta.id, scene.id, [rangeRequest], rangeRequestId);
  assert.deepEqual(await resolvePerformanceAudioReferences(store, production.meta.id, scene.id, [rangeRequest], rangeRequestId), rangeReferences, "lost response reuses the committed preparation receipt");
  const rangePlan = planCharacterAudio({ scene, shots: [shot], sheets: store.getBundle().sheets, kits: [], model: videoModel,
    imageCount: 1, performanceReferences: rangeReferences });
  const rangeBytes = await readCharacterAudioInputs(store, { ...audioJob, params: { ...audioJob.params, audioReferences: rangePlan } }, true);
  assert.equal(rangeBytes[0]!.data.length, 44 + 36000 * 2);
  assert.deepEqual(await readFile(join(dir, `productions/${production.meta.id}/performances/${next.id}/${next.file}`)), Buffer.from(bytes), "trimming never modifies the original performance");
  const placement = { kind: "place-selected-performance" as const, requestId: ulid(), worldId: store.worldId,
    productionId: production.meta.id, performanceId: next.id, expectedTimelineRevision: withTimeline.timeline.timeline.revision,
    expectedTimelineHash: withTimeline.timeline.hash!, expectedSelectionHash: withTimeline.performanceReview.selectionHash,
    leadInSec: 0.125, timing: { sourceRange: { inSec: 0.125, outSec: 0.875 }, postHandle: { kind: "reaction" as const, durationSec: 0.25 }, overflow: { mode: "forbid" as const } } };
  await placeSelectedPerformance(store, placement);
  await assert.rejects(placeSelectedPerformance(store, { ...placement, requestId: ulid(), leadInSec: 0.2 }), /cut changed/);
  const placed = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.deepEqual(placed.selections, originalSelections, "dialogue placement never selects picture");
  await validatePlacedPerformanceBytes(store, placed);
  const rendered = buildRenderPlan({ production: placed, timeline: placed.timeline, artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(rendered.ok, rendered.ok ? "" : rendered.reason);
  const dialogue = rendered.plan.audio.find(a => a.role === "dialogue")!;
  assert.equal(dialogue.startSec, 0.125); assert.equal(dialogue.endSec, 0.875); assert.equal(dialogue.sourceInSec, 0.125);
  // Ordinary imported sound can share a reviewed track. Repair must find room after a Picture edit.
  if (placed.timeline?.status !== "ready") throw new Error("timeline missing");
  const performanceTrack = placed.timeline.timeline.tracks.find(track => track.clips.some(clip => clip.source.kind === "performance"))!;
  assert.equal(placed.timeline.timeline.tracks.find(track => track.id === "tr_score")!.clips.length, 0);
  assert.ok(performanceTrack.kind === "audio" || performanceTrack.kind === "dialogue");
  const oldPlacement = performanceTrack.clips.find(clip => clip.source.kind === "performance")!;
  const ordinary = store.getBundle().artifacts.find(artifact => artifact.kind === "audio")!; assert.ok(ordinary);
  await applyTimelineCommand(store, production.meta.id, { kind: "commands", baseRevision: placed.timeline.timeline.revision, sourceFingerprint: "", commands: [
    { kind: "add-track", trackId: "tr_repair-free", trackKind: "audio", name: "Free sound track" },
    { kind: "place", trackId: performanceTrack.id, clip: { id: "cl_ordinary", startFrame: 60, durationFrames: 60, sourceInFrames: 0,
      source: { kind: "artifact", artifactId: ordinary.id, label: ordinary.file } } },
    { kind: "move-to-frame", clipId: "cl_dialogue_picture", startFrame: 60 },
  ] });
  const shifted = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (shifted.timeline?.status !== "ready") throw new Error("timeline missing");
  await placeSelectedPerformance(store, { ...placement, requestId: ulid(), expectedTimelineRevision: shifted.timeline.timeline.revision,
    expectedTimelineHash: shifted.timeline.hash! });
  const repaired = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (repaired.timeline?.status !== "ready") throw new Error("timeline missing");
  const repairedClip = repaired.timeline.timeline.tracks.find(track => track.id === "tr_repair-free")!.clips[0]!;
  assert.deepEqual(repairedClip.source, oldPlacement.source, "repair preserves reviewed source identity and timing intent");
  assert.notEqual(repairedClip.id, oldPlacement.id, "cross-track placement uses distinct history identities");
  assert.deepEqual(repaired.timeline.timeline.tracks.find(track => track.id === performanceTrack.id)!.clips.map(clip => clip.id), ["cl_ordinary"]);
  assert.ok(buildRenderPlan({ production: repaired, timeline: repaired.timeline, artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" }).ok);
  await applyTimelineCommand(store, production.meta.id, { kind: "undo", baseRevision: repaired.timeline.timeline.revision });
  const undone = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (undone.timeline?.status !== "ready") throw new Error("timeline missing");
  assert.deepEqual(undone.timeline.timeline.tracks.find(track => track.id === performanceTrack.id)!.clips.find(clip => clip.id === oldPlacement.id), oldPlacement);
  assert.equal(undone.timeline.timeline.tracks.find(track => track.id === "tr_repair-free")!.clips.length, 0);
  await applyTimelineCommand(store, production.meta.id, { kind: "undo", baseRevision: undone.timeline.timeline.revision });
  const planned = await planTableRead(store, production.meta.id, scene.id, SHIPPED_MANIFEST, [], []);
  assert.equal(planned.plan.items.find(i => i.lineId === performanceLineKey(next.target))?.route, "existing");
  assert.equal(planned.cloud.length, 0, "accepted playback never enqueues a synthesis");
  const noteRequest = { kind: "save-rehearsal-note" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    sceneId: scene.id, rehearsalId: `rh_${ulid()}`, expectedHash: null, lineId: performanceLineKey(next.target), body: "Leave a beat before answering." };
  await saveRehearsalNote(store, noteRequest);
  const noted = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(noted.rehearsals[0]!.notes[noteRequest.lineId]!.body, noteRequest.body);
  assert.equal(noted.scenes.find(s => s.id === scene.id)!.version, scene.version);
  await assert.rejects(saveRehearsalNote(store, { ...noteRequest, requestId: ulid(), body: "Different note" }), /notes changed/);
  const designation = { kind: "designate-performance-bible" as const, requestId: ulid(), worldId: store.worldId, sheetId: next.target.speakerSheetId,
    slotId: "measured-example", expectedHash: null, expectedRevision: 0, label: "Measured example", delivery: "measured" as const,
    role: "cadence" as const, productionId: production.meta.id, performanceId: next.id, expectedPerformanceHash: next.provenance.outputHash,
    acceptedReviewAt: reviewed.performanceReview.reviews[0]!.ts, cloudBasis: "self" as const, singleSpeaker: true, noMusic: true,
    warningCodes: Object.values(next.provenance.qualityReport.checks).filter(c => c.outcome === "warning").map(c => c.code) };
  await writePerformanceBible(store, designation);
  await writePerformanceBible(store, designation);
  const bible = store.getBundle().performanceBibles!.find(b => b.sheetId === next.target.speakerSheetId)!;
  assert.equal(bible.events.length, 1, "designation replay does not append duplicate history");
  await assert.rejects(writePerformanceBible(store, { ...designation, requestId: ulid(), slotId: "identity-example", role: "identity", expectedHash: bible.hash }), /cadence only/);
  await writePerformanceBible(store, { kind: "clear-performance-bible", requestId: ulid(), worldId: store.worldId, sheetId: next.target.speakerSheetId,
    slotId: "measured-example", expectedHash: bible.hash, expectedRevision: 1 });
  assert.equal(store.getBundle().performanceBibles!.find(b => b.sheetId === next.target.speakerSheetId)!.events.length, 2);

  await reviewPerformance(store, { ...review, requestId: ulid(), decision: "reject", expectedReviewHash: reviewed.performanceReview.reviewHash,
    expectedSelectionHash: reviewed.performanceReview.selectionHash });
  const rejected = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(rejected.performanceReview.reviews.length, 2);
  await assert.rejects(readCharacterAudioInputs(store, audioJob, true), /accepted performance changed/);
  assert.deepEqual(Buffer.from((await readCharacterAudioInputs(store, JSON.parse(JSON.stringify(audioJob))))[0]!.data), Buffer.from(bytes), "queued reference remains frozen after a later review");
  assert.equal(rejected.performanceReview.selections[performanceLineKey(next.target)]?.performanceId, next.id, "rejection leaves current selection unchanged");
  await assert.rejects(purgePerformance(store, production.meta.id, next.id, []), /referenced/);
  await store.close(); store = await WorldStore.open(dir);
  assert.deepEqual(store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.performanceReview, rejected.performanceReview);

  const partnerShot = orderedShots(scene).find(s => s.id !== shot.id && resolvePerformanceLine(scene, s.id).ok)!;
  assert.ok(partnerShot, "fixture has a second authored spoken line");
  const partnerRecord = await keepPerformanceRecording(store, tools, spool, { ...request, requestId: ulid(), shotId: partnerShot.id });
  for (const performanceId of [next.id, partnerRecord.id]) {
    const latest = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
    await reviewPerformance(store, { ...review, requestId: ulid(), performanceId, decision: "accept",
      expectedReviewHash: latest.performanceReview.reviewHash, expectedSelectionHash: latest.performanceReview.selectionHash });
  }
  const beforeSlots = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (beforeSlots.timeline?.status !== "ready") throw new Error("timeline missing");
  const rate = beforeSlots.timeline.timeline.frameRate;
  await applyTimelineCommand(store, production.meta.id, { kind: "commands", baseRevision: beforeSlots.timeline.timeline.revision, sourceFingerprint: "",
    commands: [{ kind: "trim", clipId: "cl_dialogue_picture", edge: "end", deltaFrames: rate-300 },
      { kind: "add-track", trackId: "tr_alternate", trackKind: "dialogue", name: "Alternate voice" },
      { kind: "place", trackId: "tr_alternate", clip: { id: "cl_alternate", startFrame: rate, durationFrames: rate, sourceInFrames: 0,
        role: "dialogue", source: { kind: "artifact", artifactId: ordinary.id, label: ordinary.file } } },
      { kind: "set-track", trackId: "tr_alternate", muted: true },
      { kind: "place", trackId: "tr_picture", clip: { id: "cl_dialogue_partner", startFrame: rate, durationFrames: rate, sourceInFrames: 0,
        source: { kind: "shot", shotId: partnerShot.id, sceneNumber: scene.number, shotNumber: partnerShot.number, label: partnerShot.title } } }] });
  const beforeCrossing = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (beforeCrossing.timeline?.status !== "ready") throw new Error("timeline missing");
  const crossing = { ...placement, requestId: ulid(), expectedTimelineRevision: beforeCrossing.timeline.timeline.revision,
    expectedTimelineHash: beforeCrossing.timeline.hash!, expectedSelectionHash: beforeCrossing.performanceReview.selectionHash,
    leadInSec: 0.25, timing: { postHandle: { kind: "tail" as const, durationSec: 0 }, overflow: { mode: "across-cuts" as const } } };
  await assert.rejects(placeSelectedPerformance(store, { ...crossing, timing: { ...crossing.timing, overflow: { mode: "forbid" } } }), /exceeds its slot/);
  assert.ok((await readWorldMeta(dir)).schemaVersion < 203);
  await placeSelectedPerformance(store, crossing);
  assert.equal((await readWorldMeta(dir)).schemaVersion, 203);
  await assert.rejects(readWorldMeta(dir, { supports: 202 }), /newer Arke Studio/);
  await store.close(); store = await WorldStore.open(dir);
  const reopened = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (reopened.timeline?.status !== "ready") throw new Error("timeline missing");
  const overCut = buildRenderPlan({ production: reopened, timeline: reopened.timeline, artifacts: store.getBundle().artifacts,
    scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(overCut.ok, overCut.ok ? "" : overCut.reason);
  assert.deepEqual(overCut.plan.audio.filter(a => a.role === "dialogue").map(a => [a.startSec, a.endSec]), [[0.25, 1.25]]);
  await applyTimelineCommand(store, production.meta.id, { kind: "undo", baseRevision: reopened.timeline.timeline.revision });
  const beforePair = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (beforePair.timeline?.status !== "ready") throw new Error("timeline missing");
  assert.deepEqual(beforePair.timeline.timeline.tracks, beforeCrossing.timeline.timeline.tracks);
  assert.equal((await readWorldMeta(dir)).schemaVersion, 203);
  const paired = { ...placement, requestId: ulid(), expectedTimelineRevision: beforePair.timeline.timeline.revision,
    expectedTimelineHash: beforePair.timeline.hash!, expectedSelectionHash: beforePair.performanceReview.selectionHash, leadInSec: 0.25,
    timing: { sourceRange: { inSec: 0, outSec: 1 }, postHandle: { kind: "tail" as const, durationSec: 0 }, overflow: { mode: "overlap" as const, withShotId: partnerShot.id } },
    partner: { performanceId: partnerRecord.id, leadInSec: 0, timing: { sourceRange: { inSec: 0, outSec: 0.5 },
      postHandle: { kind: "tail" as const, durationSec: 0 }, overflow: { mode: "overlap" as const, withShotId: shot.id } } } };
  await assert.rejects(placeSelectedPerformance(store, { ...paired, partner: { ...paired.partner, performanceId: next.id } }), /different shots/);
  assert.deepEqual(store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.timeline, beforePair.timeline, "invalid pair never places the first half");
  await placeSelectedPerformance(store, paired);
  const afterPair = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (afterPair.timeline?.status !== "ready") throw new Error("timeline missing");
  assert.equal(afterPair.timeline.timeline.revision, beforePair.timeline.timeline.revision + 1, "the pair is one atomic timeline revision");
  const pairRender = buildRenderPlan({ production: afterPair, timeline: afterPair.timeline, artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" });
  assert.ok(pairRender.ok, pairRender.ok ? "" : pairRender.reason);
  assert.deepEqual(pairRender.plan.audio.filter(a => a.role === "dialogue").map(a => [a.startSec, a.endSec]).sort((a,b) => a[0]!-b[0]!), [[0.25,1.25],[1,1.5]]);

  // The first half may already be correct while only its partner needs an adjustment.
  await placeSelectedPerformance(store, { ...paired, requestId: ulid(), expectedTimelineRevision: afterPair.timeline.timeline.revision,
    expectedTimelineHash: afterPair.timeline.hash!, partner: { ...paired.partner, timing: { ...paired.partner.timing, sourceRange: { inSec: 0, outSec: 0.4 } } } });
  const adjustedPair = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  if (adjustedPair.timeline?.status !== "ready") throw new Error("timeline missing");
  await applyTimelineCommand(store, production.meta.id, { kind: "undo", baseRevision: adjustedPair.timeline.timeline.revision });

  const beforeClear = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.timeline;
  const clear = { kind: "clear-performance-selection" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    lineKey: performanceLineKey(next.target), expectedSelectionHash: afterPair.performanceReview.selectionHash };
  await assert.rejects(clearPerformanceSelection(store, { ...clear, expectedSelectionHash: "stale" }), /selection changed/);
  const missingMedia = join(dir, `productions/${production.meta.id}/performances/${next.id}/${next.file}`);
  await rename(missingMedia, `${missingMedia}.missing`);
  try { await clearPerformanceSelection(store, clear); await clearPerformanceSelection(store, clear); }
  finally { await rename(`${missingMedia}.missing`, missingMedia); }
  const cleared = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(cleared.performanceReview.selections[clear.lineKey]!.performanceId, null);
  assert.deepEqual(cleared.performanceReview.reviews, afterPair.performanceReview.reviews);
  assert.deepEqual(cleared.timeline, beforeClear, "clearing selection leaves already placed audio alone");

  const scenePath = join(dir, `productions/${production.meta.id}/scenes/${production.sceneFiles[scene.id]}.json`);
  await store.close(); await rename(scenePath, `${scenePath}.missing`);
  try {
    store = await WorldStore.open(dir);
    await store.reconcileExternalEdit(`productions/${production.meta.id}/scenes/${production.sceneFiles[scene.id]}.json`);
    const orphaned = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
    assert.equal(orphaned.scenes.some(s => s.id === scene.id), false);
    await saveRehearsalNote(store, { ...noteRequest, requestId: ulid(), body: null,
      expectedHash: orphaned.rehearsalHashes![noteRequest.rehearsalId]! });
    assert.equal(store.getBundle().productions.find(p => p.meta.id === production.meta.id)!.rehearsals.some(r => r.id === noteRequest.rehearsalId), false,
      "removing the last deleted-scene note removes only its empty orphaned session");
  } finally { await rename(`${scenePath}.missing`, scenePath); }

});

it("keep selects: accepts, selects the line and makes the read the character's voice in one request (SPEC-044 R-15)", async t => {
  const dir = await makeTempWorld();
  let store = await WorldStore.open(dir); t.after(() => store.close());
  const bundle = store.getBundle(), production = bundle.productions[0]!;
  const scene = production.scenes.find(scene => orderedShots(scene).some(s => resolvePerformanceLine(scene, s.id).ok))!;
  const shot = orderedShots(scene).find(s => resolvePerformanceLine(scene, s.id).ok)!;
  const bytes = wav(Array.from({ length: 48000 }, (_, i) => Math.round(Math.sin(i / 10) * 3000)));
  const source = join(dir, "capture-select.webm"); await writeFile(source, bytes);
  const spool = { async claim() { return { absolutePath: source, contentType: "audio/webm", sizeBytes: bytes.length }; }, async discard() {} };
  const tools = createAudioMediaTools({ async run(tool, args) {
    let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "1", format_name: "wav" }, streams: [{ codec_type: "audio",
      codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  const request = { kind: "keep-performance-recording" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    sceneId: scene.id, shotId: shot.id, expectedSceneVersion: scene.version, spoolId: "00000000-0000-4000-8000-000000000001",
    captureBasis: "self" as const, select: true, attestations: ["single-speaker" as const, "no-music" as const], cloudBasis: "self" as const };
  const record = await keepPerformanceRecording(store, tools, spool, request);
  assert.deepEqual(record.attestations?.map(a => a.kind), ["single-speaker", "no-music"], "attestations are said once, at Keep");
  assert.equal(record.attestations?.[0]?.audioHash, record.provenance.outputHash);
  assert.equal(record.cloudBasis, "self");
  await selectKeptPerformance(store, record, request);
  // Redelivered: the same request finds its choice standing, moves nothing and refuses nothing.
  await selectKeptPerformance(store, record, request);
  await store.close(); store = await WorldStore.open(dir);
  const current = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(current.performanceReview.selections[performanceLineKey(record.target)]?.performanceId, record.id, "the line is selected");
  assert.equal(current.performanceReview.reviews.length, 1, "one accept, however many times Keep is delivered");
  assert.equal(current.performanceReview.reviews.at(-1)?.decision, "accept");
  const after = current.scenes.find(s => s.id === scene.id)!;
  assert.deepEqual(after.cast?.[record.target.speakerSheetId]?.voice, { kind: "performance", performanceId: record.id, hash: record.provenance.outputHash });
  assert.equal(after.version, scene.version + 1, "the cast write is one scene version");
  // The scene moved under a second Keep: the record is kept, the choice is refused, nothing is retried (T-6).
  const stale = await keepPerformanceRecording(store, tools, spool, { ...request, requestId: ulid(), spoolId: "00000000-0000-4000-8000-000000000002", expectedSceneVersion: after.version });
  await assert.rejects(selectKeptPerformance(store, stale, { ...request, requestId: ulid(), expectedSceneVersion: scene.version }), /version|moved/i);
  const held = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.deepEqual(held.performanceReview.reviews.filter(r => r.performanceId === stale.id), [], "a refused choice leaves the read kept but unaccepted (T-6)");
  assert.equal(held.performanceReview.selections[performanceLineKey(record.target)]?.performanceId, record.id, "and the line still names the chosen read");
  assert.deepEqual(held.scenes.find(s => s.id === scene.id)!.cast?.[record.target.speakerSheetId]?.voice, { kind: "performance", performanceId: record.id, hash: record.provenance.outputHash });
  await t.test("places the measured selection with Picture in one reviewed revision and one Undo (#3822)", async () => {
    const id = production.meta.id;
    await applyTimelineCommand(store, id, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(held),
      commands: [{ kind: "add-track", trackId: "tr_speech", trackKind: "dialogue", name: "Dialogue" }] });
    const current = () => store.getBundle().productions.find(item => item.meta.id === id)!;
    const saved = () => {
      const state = current().timeline;
      if (state?.status !== "ready") assert.fail("Expected a saved Cut.");
      return state.timeline;
    };
    const before = structuredClone(saved());
    const plan = assembleSceneWithReads({ production: current(), timeline: before, sceneId: scene.id, artifacts: store.getBundle().artifacts });
    if ("refused" in plan) assert.fail(plan.refused);
    const digest = sceneAssemblyDigest(current(), before, scene.id, plan);
    const apply = () => assembleTimelineScene(store, id, scene.id,
      { baseRevision: before.revision, sourceFingerprint: storyTimelineFingerprint(current()) }, false, digest);
    const path = join(dir, `productions/${id}/performances/${record.id}/${record.file}`);
    const original = await readFile(path);
    await writeFile(path, Buffer.concat([original, Buffer.from([1])]));
    await assert.rejects(apply(), /bytes changed/);
    assert.deepEqual(saved(), before);
    await writeFile(path, original);
    await apply();
    await store.close();
    store = await WorldStore.open(dir);
    assert.equal(saved().revision, before.revision + 1);
    const voices = saved().tracks.flatMap(track => track.clips).filter(clip => clip.source.kind === "performance");
    assert.equal(voices.length, 1);
    assert.equal(saved().tracks.find(track => track.id === "tr_speech")!.clips[0]!.id, voices[0]!.id);
    const picture = saved().tracks.flatMap(track => track.clips).find(clip => clip.source.kind === "shot" && clip.source.shotId === shot.id)!;
    assert.equal(voices[0]!.startFrame, picture.startFrame);
    assert.equal(picture.audio, "mute", "the selected recording never doubles the accepted take");
    assert.deepEqual(current().selections, held.selections);
    await validatePlacedPerformanceBytes(store, current());
    const rendered = buildRenderPlan({ production: current(), timeline: current().timeline,
      artifacts: store.getBundle().artifacts, scope: { kind: "production" }, preset: "review-cut" });
    if (!rendered.ok) assert.fail(rendered.reason);
    const at = picture.startFrame / saved().frameRate;
    const heard = rendered.plan.audio.filter(sound => sound.startSec < at + 1 && sound.endSec > at);
    assert.equal(heard.filter(item => item.path.includes(record.id)).length, 1);
    assert.ok(heard.every(item => !item.path.includes("/takes/")), "no embedded voice doubles the master");
    const placed = structuredClone(saved());
    await assert.rejects(apply(), /selected readings are already on the Cut/);
    assert.deepEqual(saved(), placed);
    await applyTimelineCommand(store, id, { kind: "undo", baseRevision: saved().revision });
    assert.deepEqual(saved().tracks, before.tracks);
    assert.equal(current().performanceReview.selections[performanceLineKey(record.target)]!.performanceId, record.id);
  });
});

it("an accept that asks to choose makes the read the character's voice, once, however often it is delivered (SPEC-044 R-15)", async t => {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir); t.after(() => store.close());
  const bundle = store.getBundle(), production = bundle.productions[0]!;
  const scene = production.scenes.find(scene => orderedShots(scene).some(s => resolvePerformanceLine(scene, s.id).ok))!;
  const shot = orderedShots(scene).find(s => resolvePerformanceLine(scene, s.id).ok)!;
  const bytes = wav(Array.from({ length: 48000 }, (_, i) => Math.round(Math.sin(i / 9) * 3000)));
  const source = join(dir, "capture-choose.webm"); await writeFile(source, bytes);
  const spool = { async claim() { return { absolutePath: source, contentType: "audio/webm", sizeBytes: bytes.length }; }, async discard() {} };
  const tools = createAudioMediaTools({ async run(tool, args) {
    let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "1", format_name: "wav" }, streams: [{ codec_type: "audio",
      codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  // Kept without choosing — the shape a generated line arrives in — then accepted from the dialog.
  const record = await keepPerformanceRecording(store, tools, spool, { kind: "keep-performance-recording", requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    sceneId: scene.id, shotId: shot.id, expectedSceneVersion: scene.version, spoolId: "00000000-0000-4000-8000-000000000004", captureBasis: "self" });
  const review = { kind: "review-performance" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id, performanceId: record.id,
    decision: "accept" as const, expectedReviewHash: null, expectedSelectionHash: null, select: true, expectedSceneVersion: scene.version };
  await reviewPerformance(store, review);
  await choosePerformance(store, review);
  await choosePerformance(store, review);
  const after = store.getBundle().productions.find(p => p.meta.id === production.meta.id)!;
  assert.equal(after.performanceReview.reviews.length, 1);
  assert.equal(after.performanceReview.selections[performanceLineKey(record.target)]?.performanceId, record.id);
  const current = after.scenes.find(s => s.id === scene.id)!;
  assert.deepEqual(current.cast?.[record.target.speakerSheetId]?.voice, { kind: "performance", performanceId: record.id, hash: record.provenance.outputHash });
  assert.equal(current.version, scene.version + 1, "one cast write, however often the accept is delivered");
});

it("the scene's cast resolves into voice references that ride wherever the character speaks (SPEC-044 R-26, R-27, R-28)", async t => {
  const dir = await makeTempWorld();
  const store = await WorldStore.open(dir); t.after(() => store.close());
  const bundle = store.getBundle(), production = bundle.productions[0]!;
  const scene = production.scenes.find(scene => orderedShots(scene).some(s => resolvePerformanceLine(scene, s.id).ok))!;
  const shot = orderedShots(scene).find(s => resolvePerformanceLine(scene, s.id).ok)!;
  const bytes = wav(Array.from({ length: 48000 }, (_, i) => Math.round(Math.sin(i / 7) * 3000)));
  const source = join(dir, "capture-cast.webm"); await writeFile(source, bytes);
  const spool = { async claim() { return { absolutePath: source, contentType: "audio/webm", sizeBytes: bytes.length }; }, async discard() {} };
  const tools = createAudioMediaTools({ async run(tool, args) {
    let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "1", format_name: "wav" }, streams: [{ codec_type: "audio",
      codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  const request = { kind: "keep-performance-recording" as const, requestId: ulid(), worldId: store.worldId, productionId: production.meta.id,
    sceneId: scene.id, shotId: shot.id, expectedSceneVersion: scene.version, spoolId: "00000000-0000-4000-8000-000000000003",
    captureBasis: "self" as const, select: true, attestations: ["single-speaker" as const, "no-music" as const], cloudBasis: "self" as const };
  const record = await keepPerformanceRecording(store, tools, spool, request);
  await selectKeptPerformance(store, record, request);
  const after = store.getBundle();
  const currentProduction = after.productions.find(p => p.meta.id === production.meta.id)!;
  const currentScene = currentProduction.scenes.find(s => s.id === scene.id)!;
  // The cast write bumped the scene version; the read is still the same line (R-16), while a
  // reworded line or another block is not.
  assert.ok(currentPerformanceTarget(store, record.target), "a version bump alone never silences a read");
  assert.equal(currentPerformanceTarget(store, { ...record.target, authoredTextHash: `sha256:${"e".repeat(64)}` }), false, "rewording does");
  const quoteRequest = ulid(), quoteAt = "2026-10-03T12:00:00.000Z";
  const beforeQuoteRights = await readAudioRights(store);
  const quoted = await resolveCastVoices(store, currentProduction, currentScene, quoteRequest, undefined, false, { acknowledge: false, at: quoteAt });
  assert.equal(quoted.references.length, 1);
  assert.deepEqual(quoted.refused, []);
  assert.deepEqual(await readAudioRights(store), beforeQuoteRights, "preparing cast references records no upload acknowledgement");
  assert.deepEqual(await resolveCastVoices(store, currentProduction, currentScene, quoteRequest, undefined, false, { acknowledge: false, at: quoteAt }), quoted);
  const approved = await resolveCastVoices(store, currentProduction, currentScene, quoteRequest, undefined, false, { at: quoteAt });
  assert.deepEqual(approved, quoted, "approval acknowledges the exact frozen cast reference");
  assert.equal((await readAudioRights(store)).length, beforeQuoteRights.length + 1);
  const resolved = await resolveCastVoices(store, currentProduction, currentScene, ulid());
  assert.deepEqual(resolved.notSent, []);
  assert.deepEqual(resolved.refused, []);
  assert.equal(resolved.references.length, 1);
  assert.equal(resolved.references[0]!.source, "scene-cast");
  assert.equal(resolved.references[0]!.performance.id, record.id);
  // A local route writes no cloud-upload right and needs none (SPEC-028; codex round 3).
  const rightsBefore = (await readAudioRights(store)).length;
  const local = await resolveCastVoices(store, currentProduction, currentScene, ulid(), undefined, true);
  assert.equal(local.references.length, 1);
  assert.equal(local.references[0]!.acknowledgementId, undefined, "no acknowledgement for bytes that never leave the machine");
  assert.equal((await readAudioRights(store)).length, rightsBefore, "and none written");
  // The read rides in a pass where the character speaks, even one that is not the shot it was recorded against.
  const model = SHIPPED_MANIFEST.models.find(m => m.id === "seedance-2.0")!;
  const speaker = record.target.speakerSheetId;
  const speaking = orderedShots(currentScene).filter(s => { const line = resolvePerformanceLine(currentScene, s.id); return line.ok && line.speakerSheetId === speaker; });
  const silent = orderedShots(currentScene).filter(s => !speaking.includes(s));
  const rides = planCharacterAudio({ scene: currentScene, shots: speaking, sheets: after.sheets, kits: after.referenceKits, model, imageCount: 1,
    performanceReferences: resolved.references });
  assert.ok(rides.references.some(r => "performance" in r && r.performance.id === record.id), "the chosen read rides where its character speaks");
  if (silent.length) {
    const quiet = planCharacterAudio({ scene: currentScene, shots: silent.slice(0, 1), sheets: after.sheets, kits: after.referenceKits, model, imageCount: 1,
      performanceReferences: resolved.references });
    assert.ok(!quiet.references.some(r => "performance" in r && r.performance.id === record.id), "and not where nobody speaks");
    assert.ok(!quiet.problems.some(p => p.includes("does not match")), "without calling that a problem");
    const elsewhere = await resolveCastVoices(store, currentProduction, currentScene, ulid(), silent.map(s => s.id));
    assert.deepEqual([elsewhere.references, elsewhere.notSent, elsewhere.refused], [[], [], []], "a Bench subject where nobody speaks resolves nothing (codex round 2)");
  }
  // A stale choice becomes a clause, never a refusal (R-10, R-28).
  const stale = { ...currentScene, cast: { [speaker]: { voice: { kind: "performance" as const, performanceId: record.id, hash: `sha256:${"f".repeat(64)}` } } } };
  const missing = await resolveCastVoices(store, currentProduction, stale, ulid());
  assert.deepEqual(missing.references, []);
  assert.deepEqual(missing.notSent.map(entry => [entry.sheetId, entry.reason]), [[speaker, "read missing"]]);
});
