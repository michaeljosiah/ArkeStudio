import { it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  animaticPictureChanges, audioAtSec, buildAnimaticPreview, ClientMessageSchema, planPictureCut, retainedMediaPath, finalSceneForReview,
  episodeAnimaticProgress, filmReviewEvidence, approvedTakeRange, dialogueLinkChoices,
  checkedWorkingReturn, TAKE_CHECKS, takeLookKey, type ProductionBundle, type TakeLookInput, type ReturnPicture,
  mutedDialogueGuides, newAudioTrack, orderedShots, sceneScore, sceneSoundBoard, scoreClock, soundBoardRead,
  animaticDecision, captureAnimaticRange, castCompositionMatches, directTake, episodeTimelineRange, happyWanBody, latestAnimatic, storyTimelineFingerprint,
  assembleSceneWithReads, sceneAssemblyDigest, MEASURED_WORD_TIMING_ENGINE, PerformanceWordCheckSchema, returnDialogue, returnLineGaps, type DomainEvent,
  filmReturnWarning, performanceWords, placedReturnConform, returnDialogueAudition, returnPictureAndVoices, returnPictureChange, returnRestoration, returnSyncIntervals, returnVoiceChange,
  TopviewCheckSchema, TopviewDecisionSchema, topviewBudget, topviewReturnReview, ulid, type ClientMessage, type Job, type LedgerEntry, type Take,
} from "@arke-studio/contracts";
import { ProviderRequestRejectedError, SHIPPED_MANIFEST } from "@arke-studio/providers";
import { Coordinator } from "../../src/coordinator.js";
import { devCipher } from "../../src/credentials/dev-cipher.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { applySceneCommand } from "../../src/productions/scene-commands.js";
import { clearShotFrame } from "../../src/takes/boundary.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import { acceptStill, recordUploadedShotFrameTake } from "../../src/takes/drawn-frame.js";
import { keepPerformanceRecording } from "../../src/audio/performances.js";
import { createAudioMediaTools } from "../../src/audio/media-tools.js";
import { createNodeMediaProcessRunner } from "../../src/media/node-media-process.js";
import { checkPerformanceWords } from "../../src/audio/performance-words.js";
import { reviewPerformance } from "../../src/audio/performance-review.js";
import { rejectTake } from "../../src/takes/review.js";
import { placeSelectedPerformance } from "../../src/audio/performance-placement.js";
import { appendAudioRights, readAudioRights } from "../../src/audio/rights.js";
import { applyHumanTimelineCommand, applyTimelineCommand, assembleTimelineScene } from "../../src/productions/timeline.js";
import { approveAnimatic } from "../../src/productions/animatic-approval.js";
import { reviewFinalScene } from "../../src/productions/final-scene.js";
import { applyReturnConform } from "../../src/productions/return-conform.js";
import { reviewReturnSync } from "../../src/productions/return-sync.js";
import { inspectTakeScore, takeScoreChangesAtArrival } from "../../src/productions/take-request.js";
import { TopviewTakes } from "../../src/productions/topview.js";
import { fileTakeLooks } from "../../src/productions/take-looks.js";
import { recordTakeChecks } from "../../src/takes/checks.js";
import { JobQueue, type EnqueueInput } from "../../src/queue/dispatcher.js";
import { encodePng, solidImage } from "../../src/references/png.js";
import { WorldStore } from "../../src/world/store.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { carriesPreLap } from "../../src/productions/timeline-record.js";
import { sha256 } from "../../src/world/text-files.js";
import { animaticRows } from "../../src/world-chat/animatic-read.js";
import { testRecording } from "../audio/recording.js";
import { wav } from "../audio/helpers.js";
import { FakeProvider } from "../queue/fake-provider.js";
import { until } from "../wait.js";
import { makeTempRoot, makeTempWorld } from "../world/helpers.js";
import { checkDeliverySound, checkDialogue, checkMeasuredCut, checkSegmentWords, checkSyncReviews,
  checkThreeShotExport, dialogueReturn, fileDialogue, hasMediaTools, lateReply } from "./dialogue-return.js";

async function unfinishedSeries(root: string, sceneId: string) {
  const meta = join(root, "production.json");
  await writeFile(meta, JSON.stringify({ ...JSON.parse(await readFile(meta, "utf8")), kind: "series", frameRate: 24 }));
  await mkdir(join(root, "episodes"));
  for (let number = 20; number <= 28; number++) {
    const slug = "waiting-" + number;
    await writeFile(join(root, "scenes", number + "-" + slug + ".json"), JSON.stringify({
      id: "sc_" + number, number, slug, title: "Waiting", status: "accepted", version: 1,
      shots: [{ id: "sh_" + (number + 20), number: number + 20, title: "Empty room", description: "A room.", durationSec: 1 }],
    }));
  }
  const episodes = [["sc_02"], ["sc_20", "sc_21", "sc_22", "sc_23", sceneId], ["sc_06"],
    ["sc_24"], ["sc_25"], ["sc_26"], ["sc_27"], ["sc_28"]];
  for (const [i, scenes] of episodes.entries()) {
    const order = i + 1;
    await writeFile(join(root, "episodes", "episode-" + order + ".json"), JSON.stringify({
      id: "ep_" + order, version: 1, order, title: "Episode " + order, scenes,
    }));
  }
}

async function dialogue(t: TestContext, { unchecked = false, sameShot = false, series = false, pause = false,
  sharedAction = false, leadIn = .5, alternate = false, reverse = false, acrossCuts = false, insert = false, replySec = 3 } = {}, worldDir?: string) {
  const dir = worldDir ?? await makeTempWorld();
  const productionId = "saltlight", sceneId = "sc_04";
  const root = join(dir, "productions", productionId);
  const sceneFile = join(root, "scenes", "04-the-verse-rises.json");
  const scene = JSON.parse(await readFile(sceneFile, "utf8"));
  const blocks = [
    { id: "blk_ask", kind: "dialogue", speaker: "maren-kest", text: "Bray, can you see the light?" },
    { id: "blk_reply", kind: "dialogue", speaker: "bray-half-hitch", text: "Only in the water." },
  ];
  delete scene.inherits;
  if (sameShot) Object.assign(blocks[1]!, { speaker: blocks[0]!.speaker, text: blocks[0]!.text });
  scene.script = { blocks };
  scene.shots = blocks.map((block, i) => ({ id: "sh_" + (12 + i), number: 12 + i, title: block.id,
    description: i ? "A reflection on the water." : "@maren-kest at the window.", durationSec: i ? replySec : 3,
    ...(i ? {} : { looks: [{ sheetId: "maren-kest", lookId: "coat" }] }),
    covers: [{ blockId: block.id, textDigest: sha256(block.text) }] }));
  if (reverse) scene.shots[1].covers.push(scene.shots[0].covers[0]);
  if (insert) scene.shots.push({ id: "sh_14", number: 14, title: "Hands", description: "Hands on the rail.", durationSec: 3 });
  if (sharedAction) {
    const action = { id: "blk_flare", kind: "action", text: "A flare descends." };
    scene.script = { blocks: [action, ...blocks] };
    scene.score = { sound: { cues: [
      { blockId: "blk_ask", text: "Bell" }, { blockId: "blk_reply", text: "Latch" },
    ] }, spots: [
      { id: "sp_hush", lane: "room", dip: true, takeId: "tk_01J8E0000000000000000000T1", atSec: .25, endSec: .75, followWord: "blk_ask", by: "person" },
      { id: "sp_box", lane: "effect", what: "Box closes", takeId: "tk_01J8E0000000000000000000T1", atSec: .5, followWord: "blk_reply", by: "person" },
    ] };
    for (const shot of scene.shots) shot.covers.push({ blockId: action.id, textDigest: sha256(action.text) });
    const propId = "prop_" + ulid(), folder = join(dir, "references", propId);
    const states = ["Closed", "Open"].map(name => ({ id: "pst_" + ulid(), name,
      reference: { id: "ref-" + name, file: "lamp.png", acceptedAt: "2026-08-01T00:00:00Z" } }));
    await mkdir(folder);
    await writeFile(join(folder, "lamp.png"), encodePng(solidImage(64, 36, [220, 150, 50, 255])));
    await writeFile(join(folder, "prop.json"), JSON.stringify({ id: propId, name: "Lamp", states }));
    for (const [i, state] of states.entries()) scene.shots[i].propStates = [{ propId, stateId: state.id }];
    // Two choices of the same room photo. One shot inherits the plate, the other names a view.
    const location = "the-saltmarket", room = join(dir, "references", location);
    const file = "window.png", acceptedAt = "2026-08-01T00:00:00Z";
    scene.inherits = { location };
    scene.shots[1].view = { location, viewId: "window" };
    await writeFile(join(room, file), encodePng(solidImage(64, 36, [92, 150, 50, 255])));
    await writeFile(join(room, "kit.json"), JSON.stringify({ sheetId: location, tiles: [], establishingViewId: "window",
      looks: [{ id: "evening", kind: "view", file, acceptedAt, prompt: "Evening light",
        attachedTo: { kind: "scene", productionId, sceneId } }],
      locationViews: [{ id: "window", name: "Window", file, acceptedAt, sourceTakeId: "tk_" + ulid(),
        sheetVersion: 1, artDirectionVersion: 1, status: "active" }] }));
  }
  if (series) {
    scene.score = { lines: {
      blk_ask: { playing: "Let the doubt show.", listener: "Turn to the window." },
      blk_reply: { body: "Superseded direction." },
    } };
    scene.shots[0].visualFacts = { composition: "single", confirmedAt: "2026-08-01T00:00:00Z", onScreenCharacters: [
      { characterId: "maren-kest", presentation: "face-profile", depth: "foreground" },
    ] };
    scene.shots[1].promptOverride = { capability: "video", text: "Hold the reflection.\nLet the light fade.", sheetVersions: {} };
    scene.shots[1].continuity = { keepOut: "No fishing boats" };
    scene.shots[1].whereabouts = { opens: "Private opening", ends: "Private ending" };
  }
  if (sameShot) {
    scene.shots[0].durationSec = 6;
    scene.shots[0].covers.push(...scene.shots[1].covers);
    scene.shots[1].covers = [];
  }
  await writeFile(sceneFile, JSON.stringify(scene));
  const selections: Record<string, unknown> = {};
  for (const shot of scene.shots) {
    const id = "ar_" + ulid(), file = shot.id + ".png";
    const image = encodePng(solidImage(64, 36, [shot.number * 10, 50, 20, 255]));
    await writeFile(join(dir, "artifacts", file), image);
    await writeFile(join(dir, "artifacts", file + ".json"), JSON.stringify({ id, file, kind: "image", hash: sha256(image),
      origin: { by: "user" }, links: [], created: "2026-08-01T00:00:00Z" }));
    selections[shot.id] = { trimInSec: 0, startFrameArtifactId: id };
  }
  await writeFile(join(root, "selections.json"), JSON.stringify(selections));
  // The same generated pixels serve as a cast reference and the other shot's
  // board, so a blanket permission to send cannot resolve the creative conflict.
  const kit = join(dir, "references", "maren-kest");
  await writeFile(join(kit, "face.png"), await readFile(join(dir, "artifacts", "sh_13.png")));
  await writeFile(join(kit, "coat.png"), encodePng(solidImage(64, 36, [42, 50, 80, 255])));
  await writeFile(join(kit, "kit.json"), JSON.stringify({ sheetId: "maren-kest", tiles: [], anchor: "face.png",
    bodyReference: "coat", looks: [{ id: "coat", kind: "costume", file: "coat.png", prompt: "A coat", acceptedAt: "2026-08-01T00:00:00Z" }] }));
  if (series) await unfinishedSeries(root, sceneId);
  let store = await WorldStore.open(dir);
  t.after(() => store.close());
  const production = () => store.getBundle().productions.find(p => p.meta.id === productionId)!;
  const base = { worldId: store.worldId, productionId };
  for (const id of series ? production().scenes.map(scene => scene.id) : [sceneId]) {
    const saved = production().timeline;
    await assembleTimelineScene(store, productionId, id, { baseRevision: saved?.status === "ready" ? saved.timeline.revision : null,
      sourceFingerprint: storyTimelineFingerprint(production()) });
  }
  const recordings: { path: string; bytes: Uint8Array; id: string }[] = [];
  for (const [i, block] of blocks.entries()) {
    // Tones and a transcriber double exercise timing and identity, never voice quality.
    const absolutePath = join(dir, block.id + ".webm");
    const { bytes, spool, tools } = await testRecording(absolutePath, n =>
      pause && i === 1 && n >= 36000 ? 0 : Math.round(Math.sin(n / (sameShot ? 9 : 9 + i)) * 3000));
    const record = (check: boolean, shotId = scene.shots[sameShot ? 0 : i].id) => keepPerformanceRecording(store, tools, spool, { ...base, kind: "keep-performance-recording",
      requestId: ulid(), sceneId, shotId, blockId: block.id, expectedSceneVersion: scene.version,
      spoolId: "00000000-0000-4000-8000-000000000000", captureBasis: "self" }, check ? async () => block.text : undefined);
    const read = await record(!unchecked || i !== 0);
    if ((alternate || reverse) && i === 0) {
      await writeFile(absolutePath, bytes);
      await record(reverse, reverse ? scene.shots[1].id : undefined);
    }
    recordings.push({ path: join(root, "performances", read.id, read.file), bytes, id: read.id });
    const before = production().performanceReview;
    await reviewPerformance(store, { ...base, kind: "review-performance", requestId: ulid(), decision: "accept",
      performanceId: read.id, expectedSelectionHash: before.selectionHash, expectedReviewHash: before.reviewHash });
    const current = production();
    if (current.timeline?.status !== "ready") throw new Error("No saved Cut");
    await placeSelectedPerformance(store, { ...base, kind: "place-selected-performance", requestId: ulid(), performanceId: read.id,
      expectedTimelineRevision: current.timeline.timeline.revision, expectedTimelineHash: current.timeline.hash!,
      expectedSelectionHash: current.performanceReview.selectionHash, leadInSec: leadIn + (sameShot ? 3 * i : 0),
      timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: acrossCuts && !i ? "across-cuts" : "forbid" } } });
  }
  const cut = captureAnimaticRange(production(), store.getBundle().artifacts, sceneId);
  if (!cut.ok) throw new Error(cut.reason);
  return { get store() { return store; }, production, base, sceneId, cut, dir, recordings, blocks, productionId,
    async reopen() { await store.close(); store = await WorldStore.open(dir); } };
}

it("keeps only the chosen reply from a muted Episode 2 guide for local review (#3822)", { skip: !hasMediaTools }, async t => {
  const dir = await makeTempWorld();
  const runner = createNodeMediaProcessRunner({ ffmpeg: process.env.ARKE_FFMPEG ?? "ffmpeg", ffprobe: process.env.ARKE_FFPROBE ?? "ffprobe" });
  const tools = createAudioMediaTools(runner);
  const file = "conversation.flac", path = join(dir, "artifacts", file), artifactId = "ar_" + ulid();
  const master = wav(Array.from({ length: 7 * 48000 }, (_, i) => Math.round(5000 * Math.sin(i / (i < 192000 ? 14 : 8)))));
  await writeFile(join(dir, "conversation.wav"), master);
  const encoded = await runner.run("ffmpeg", ["-nostdin", "-v", "error", "-i", join(dir, "conversation.wav"), path],
    { signal: t.signal, timeoutMs: 30000, maxStdoutBytes: 65536, maxStderrBytes: 65536 });
  assert.equal(encoded.code, 0, encoded.stderr);
  const original = await readFile(path), hash = sha256(original).slice(0, 23);
  await writeFile(path + ".json", JSON.stringify({ id: artifactId, file, kind: "audio", hash, origin: { by: "user" },
    links: [], created: "2026-08-01T00:00:00Z", mediaInfo: { durationSec: 7, hasAudio: true, hasVideo: false } }));
  const fixture = await dialogue(t, { series: true }, dir);
  const { base, sceneId, productionId, production, blocks, cut } = fixture;
  const timeline = () => {
    const saved = production().timeline;
    assert.ok(saved?.status === "ready");
    return saved.timeline;
  };
  const added = newAudioTrack(timeline());
  const edit = (muted: boolean) => ({ kind: "set-track" as const, trackId: added.trackId, muted });
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "commands", baseRevision: timeline().revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [added, edit(true),
      { kind: "place", trackId: added.trackId, clip: { id: "cl_guide", startFrame: cut.range.startFrame,
        durationFrames: 144, sourceInFrames: 12, role: "dialogue", source: { kind: "artifact", artifactId, label: "Conversation" } } }] });
  const guides = () => mutedDialogueGuides(production(), fixture.store.getBundle().artifacts, sceneId);
  assert.deepEqual(guides().map(g => [g.inSec, g.outSec]), [[.5, 6.5]]);
  const before = structuredClone(production());
  const guide = { clipId: "cl_guide", revision: timeline().revision, artifactId, hash, range: { inSec: 4, outSec: 6 } };
  const message = ClientMessageSchema.parse({ ...base, kind: "keep-guide-reading", requestId: ulid(), sceneId,
    shotId: "sh_13", blockId: blocks[1]!.id, guide, expectedSceneVersion: production().scenes.find(s => s.id === sceneId)!.version,
    select: false, captureBasis: "authorized", attestations: ["single-speaker", "no-music"] });
  assert.ok(message.kind === "keep-guide-reading");
  for (const change of [{ select: true }, { cloudBasis: "self" }, { attestations: [] }, { spoolId: "another" }]) {
    assert.equal(ClientMessageSchema.safeParse({ ...message, ...change }).success, false);
  }
  const spool = { async claim() { assert.fail("No capture"); }, async discard() { assert.fail("No spool"); } };
  for (const change of [{ revision: guide.revision - 1 }, { hash: sha256("other") }, { range: { inSec: 0, outSec: 2 } },
    { range: { inSec: 5, outSec: 7 } }, { range: { inSec: .5, outSec: 6.5 } }]) {
    await assert.rejects(keepPerformanceRecording(fixture.store, tools, spool, { ...message, guide: { ...message.guide, ...change } }), /excerpt/);
  }
  const read = await keepPerformanceRecording(fixture.store, tools, spool, message, async () => blocks[1]!.text);
  assert.equal(read.target.blockId, blocks[1]!.id);
  assert.equal(read.provenance.outputTechnical.durationSec, 2);
  assert.equal(read.provenance.source.kind, "artifact");
  assert.deepEqual(read.provenance.source.range, guide.range);
  assert.equal(read.provenance.source.sourceMediaHash, sha256(original));
  assert.equal(read.cloudBasis, undefined);
  const copy = await readFile(join(dir, "productions", productionId, "performances", read.id, read.file));
  assert.equal(copy.subarray(-192000).equals(master.subarray(44 + 384000, 44 + 576000)), true);
  await fixture.reopen();
  assert.deepEqual(await keepPerformanceRecording(fixture.store, tools, spool, message), read);
  await assert.rejects(keepPerformanceRecording(fixture.store, tools, spool,
    { ...message, guide: { ...message.guide, range: { inSec: 1, outSec: 3 } } }), /another source/);
  await assert.rejects(keepPerformanceRecording(fixture.store, tools, spool,
    { ...message, kind: "keep-performance-recording", spoolId: "85f2c386-8cb7-4458-bb39-5248e677cae4", select: true }), /another source/);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(production().performanceReview, before.performanceReview);
  assert.deepEqual(production().scenes, before.scenes);
  assert.deepEqual(await readAudioRights(fixture.store), []);
  assert.ok(original.equals(await readFile(path)));
  await assert.rejects(keepPerformanceRecording(fixture.store, tools, spool, { ...message, requestId: ulid() }, async () => {
    await applyHumanTimelineCommand(fixture.store, productionId, { kind: "commands", baseRevision: timeline().revision,
      sourceFingerprint: storyTimelineFingerprint(production()), commands: [edit(false)] });
    return blocks[1]!.text;
  }), /excerpt/);
  assert.deepEqual(guides(), []);
  assert.equal(production().performances.length, before.performances.length + 1);
});

it("keeps the readings through a three-second picture repair in Episode 2 scene 5 (#3823)", async t => {
  const fixture = await dialogue(t, { series: true, pause: true });
  const { base, productionId, sceneId, production, cut, dir } = fixture;
  const { startFrame, endFrame, slots } = cut.range;
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  const approve = { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) } satisfies ClientMessage;
  await approveAnimatic(fixture.store, approve);
  const first = latestAnimatic(production(), sceneId)!;
  const inspect = (id: string) => inspectTakeScore(fixture.store, { ...base, kind: "inspect-take-score",
    sceneId, approvalId: id, resolution: 720, clipIds: slots.map(slot => slot.clipId), requestId: ulid() });
  const original = await inspect(approvalId);
  if (!original.ok) throw new Error(original.reason);
  const capture = () => captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  const retained = join(dir, retainedMediaPath(first, slots[0]!.path)!);
  const bytes = await readFile(retained);
  await clearShotFrame(fixture.store, productionId, "sh_12");
  await fixture.reopen();
  const missing = capture();
  assert.ok(!missing.ok);
  assert.deepEqual(missing.pictureGaps?.map(gap => [gap.shotId, gap.startFrame, gap.endFrame]),
    [["sh_12", startFrame, startFrame + 72]]);
  const preview = buildAnimaticPreview({ production: production(), timeline: production().timeline!,
    artifacts: fixture.store.getBundle().artifacts, scope: { kind: "range", startFrame, endFrame }, preset: "review-cut" });
  if (!preview.ok) throw new Error(preview.reason);
  assert.deepEqual(preview.plan.audio, cut.range.plan.audio);
  assert.equal(audioAtSec(preview.plan, 1).length, 1);
  assert.equal(audioAtSec(preview.plan, 4).length, 1);
  await assert.rejects(approveAnimatic(fixture.store, { ...approve, previousId: approvalId, requestId: ulid() }), /Shot 12 needs a picture/);
  assert.equal((await inspect(approvalId)).ok, false);
  assert.deepEqual(latestAnimatic(production(), sceneId), first);

  const frame = await recordUploadedShotFrameTake(fixture.store, productionId, "sh_12", "new.png",
    encodePng(solidImage(64, 36, [10, 30, 60, 255])));
  await acceptStill(fixture.store, production(), { takeId: frame.id, shotId: "sh_12", by: "test" });
  const repaired = capture();
  if (!repaired.ok) throw new Error(repaired.reason);
  assert.deepEqual(repaired.range.plan.audio, cut.range.plan.audio);
  assert.deepEqual(animaticPictureChanges(first, repaired.range)?.map(change => [change.after?.number, change.reasons]), [[12, ["Picture"]]]);
  assert.equal((await inspect(approvalId)).ok, false);
  const revision = animaticDecision(production(), repaired.range);
  if (!revision.ok) throw new Error(revision.reason);
  const requestId = ulid();
  await approveAnimatic(fixture.store, { ...approve, requestId, previousId: approvalId, expectedDigest: sha256(revision.snapshot) });
  await fixture.reopen();
  assert.deepEqual(production().animaticApprovals?.[0], first);
  assert.deepEqual(await readFile(retained), bytes);
  assert.equal((await inspect(approvalId)).ok, false);
  const refreshed = await inspect(requestId);
  if (!refreshed.ok) throw new Error(refreshed.reason);
  assert.notEqual(refreshed.digest, original.digest);
  assert.deepEqual(refreshed.request.inputAudios, original.request.inputAudios);
});

it("validates the recordings used by the exported frames across eight episodes (#3828, #3834)", async t => {
  const { store, production, base, cut, dir, recordings } = await dialogue(t, { series: true, leadIn: .5 - 1 / 48000 });
  const saved = production().timeline;
  assert.ok(saved?.status === "ready");
  const events: Extract<DomainEvent, { type: "export.progress" }>[] = [];
  const renders: string[][] = [];
  const coordinator = new Coordinator({
    provider: { listWorlds: async () => [], loadWorld: async () => store.getBundle(), openStore: () => store },
    adapter: null, appVersion: "test", changeLogPath: join(dir, ".cache/test-events.jsonl"),
    observeEvent(event) { if (event.type === "export.progress") events.push(event); },
    ffmpeg: { slateFont: "/fonts/Geist-Regular.ttf", async run(args) {
      renders.push(args);
      await writeFile(args.at(-1)!, Buffer.alloc(2048));
    } },
  });
  const deliver = async (target: { episodeId?: string; range?: { startFrame: number; endFrame: number } }) => {
    events.length = 0;
    await coordinator.dispatch({ ...base, kind: "export-cut", preset: "review-cut", timelineRevision: saved.timeline.revision, ...target });
    await Promise.all(coordinator["backgroundWork"]);
    return events.at(-1)!;
  };
  const { startFrame, endFrame } = cut.range;
  const reply = recordings[1]!;
  // The clip is drawn at [84,132), but the reply starts one sample before
  // frame 84. Replace the bytes without changing the path or Cut revision.
  await writeFile(reply.path, recordings[0]!.bytes);
  try {
    for (const target of [{ episodeId: "ep_4" }, { range: { startFrame, endFrame: startFrame + 83 } },
      { range: { startFrame: startFrame + 132, endFrame } }]) {
      const result = await deliver(target);
      assert.equal(result.status, "done", result.error ?? JSON.stringify(target));
    }
    assert.equal(renders.length, 3);
    assert.ok(renders[1]!.some(arg => arg.includes(recordings[0]!.id)));
    assert.ok(renders.every(args => !args.some(arg => arg.includes(reply.id))));
    for (const target of [{ range: { startFrame, endFrame: startFrame + 84 } },
      { range: { startFrame: startFrame + 131, endFrame } }, { episodeId: "ep_2" }, {}]) {
      await assert.rejects(deliver(target), /immutable performance media changed/);
    }
    assert.equal(renders.length, 3, "no changed recording reached the encoder");
    await writeFile(reply.path, reply.bytes);
    assert.equal((await deliver({ range: { startFrame, endFrame } })).status, "done");
  } finally {
    await coordinator["changeLog"].drain();
  }
});

it("keeps Episode 2 scene 5 independent across eight episodes when the earlier edit moves (#3823, #3830)", async t => {
  const fixture = await dialogue(t, { series: true, pause: true, sharedAction: true });
  const { base, sceneId, cut, production, recordings } = fixture;
  const saved = production().timeline;
  assert.ok(saved?.status === "ready");
  assert.equal(production().episodes.length, 8);
  const episode = episodeTimelineRange(production(), saved.timeline, "ep_2");
  if (!episode.ok) throw new Error(episode.reason);
  assert.equal(cut.range.startFrame, episode.startFrame + 4 * 24);
  assert.equal(cut.range.endFrame, episode.endFrame);
  const neighbour = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, "sc_23");
  assert.ok(!neighbour.ok && neighbour.pictureGaps?.length === 1);
  const gap = neighbour.pictureGaps[0]!;
  assert.equal(gap.endFrame, cut.range.startFrame);
  const previous = saved.timeline.tracks.flatMap(track => track.clips)
    .find(clip => clip.source.kind === "shot" && clip.source.shotId === gap.shotId)!;
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  await assert.rejects(approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: ulid(),
    sceneId: "sc_23", previousId: null, expectedDigest: sha256(decision.snapshot) }), /needs a picture/);
  await fixture.reopen();
  assert.deepEqual(production().animaticApprovals?.map(item => item.sceneId), [sceneId]);
  const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, approvalId, resolution: 720,
    clipIds: cut.range.slots.map(slot => slot.clipId) } satisfies ClientMessage;
  const defaultScore = await inspectTakeScore(fixture.store, inspection);
  if (!defaultScore.ok) throw new Error(defaultScore.reason);
  assert.equal(defaultScore.request.sound, "mute-return-keep-master");
  assert.match(defaultScore.request.prompt, /Keep voices as guides only/);
  const spoken = { ...inspection, sound: "checked-return-or-master" as const };
  const plan = await inspectTakeScore(fixture.store, spoken);
  if (!plan.ok) throw new Error(plan.reason);
  assert.notEqual(plan.digest, defaultScore.digest);
  assert.equal(plan.request.sound, spoken.sound);
  assert.match(plan.request.prompt, /Speak each timed line exactly once/);
  assert.doesNotMatch(plan.request.prompt, /guides only/);
  assert.deepEqual(plan.request.inputAudios, defaultScore.request.inputAudios);
  assert.deepEqual(plan.request.promptOverrides, [{ clipId: inspection.clipIds[1], staleSheets: [] }]);
  assert.ok(plan.request.prompt.includes("Hold the reflection.\nLet the light fade."));
  assert.deepEqual(plan.request.dialogueCues?.map(cue => cue.direction), [
    { shots: [12], playing: "Let the doubt show.", listener: "Turn to the window." }, undefined,
  ]);
  assert.match(plan.request.prompt, /Let the doubt show\.\s+Turn to the window\./);
  assert.doesNotMatch(JSON.stringify(plan.request), /Superseded direction/);
  // One upload has two roles on opposite sides of the cut. Both refer to
  // the same picture intervals as the automatic and handwritten directions.
  assert.match(plan.request.prompt, /<<<Image2>>> composition for shot 13 \(\[3\.000–6\.000s\]\), face for .* \(shot 12 \[0\.000–3\.000s\]\)/);
  assert.match(plan.request.prompt, /wardrobe for .* \(shot 12 \[0\.000–3\.000s\]\)/);
  assert.match(plan.request.prompt, /<<<Audio2>>> guide for .* \(shot 13 \[3\.000–6\.000s\]\)/);
  assert.match(plan.request.prompt, /Maren Kest at the window\./);
  assert.doesNotMatch(plan.request.prompt, /sh_12|sh_13|@maren-kest/);
  assert.doesNotMatch(plan.request.prompt, /A reflection on the water/);
  assert.match(plan.request.prompt, /Only in the water.*\n.*speaks off screen/);
  // The second board doubles as the visible speaker's face. The room,
  // coat and lamp each have two uses, but only one file to send.
  const images = plan.request.inputImages;
  assert.deepEqual(images.map(image => image.bindings.map(b => [b.role, b.shotId])), [
    [["composition", "sh_12"]],
    [["composition", "sh_13"], ["face", "sh_12"]],
    [["room", "sh_12"], ["room", "sh_13"]],
    [["body", "sh_12"], ["wardrobe", "sh_12"]],
    [["prop", "sh_12"], ["prop", "sh_13"]],
  ]);
  assert.deepEqual(images[2]!.bindings.map(b => b.viewId ?? b.lookId), ["evening", "window"]);
  assert.deepEqual(images[3]!.bindings.map(b => b.lookId), ["coat", "coat"]);
  assert.deepEqual(images[4]!.bindings.map(b => b.propState?.referenceId), ["ref-Closed", "ref-Open"]);
  assert.deepEqual(castCompositionMatches(plan.request).map(match => match.name), ["Image2"]);
  const jobs: EnqueueInput[] = [];
  let prices = 0;
  const service = new TopviewTakes({ store: () => fixture.store, key: async () => "account:test",
    pricing: () => async () => {
      prices++;
      return { account: sha256("account"), payableMicros: 3000000, listMicros: 3000000, balanceMicros: 5000000 };
    }, enqueue: async input => { jobs.push(input); return { id: ulid() } as Job; } });
  const check = { ...spoken, kind: "quote-topview", digest: plan.digest, reviewedRightsAndLikenesses: true,
    guideBasis: "authorized", allowCastAsComposition: true, acceptsGuideSilence: true } satisfies ClientMessage;
  assert.deepEqual(plan.request.inputAudios.map(item => item.boundarySilence?.trailingSec), [undefined, 1.25]);
  const before = await readAudioRights(fixture.store);
  const other = await service.run({ ...check, requestId: ulid(), sceneId: "sc_23", clipIds: [previous.id] });
  assert.ok(other.kind === "refused" && /scene approval/.test(other.reason));
  const crossing = await service.run({ ...check, requestId: ulid(), clipIds: [previous.id, ...check.clipIds] });
  assert.ok(crossing.kind === "refused" && /clips from this scene/.test(crossing.reason));
  assert.equal(prices, 0);
  assert.equal(jobs.length, 0);
  assert.equal((await service.run({ ...check, digest: defaultScore.digest })).kind, "refused");
  assert.equal((await service.run({ ...check, sound: undefined })).kind, "refused");
  const missing = await service.run({ ...check, acceptsGuideSilence: undefined });
  assert.ok(missing.kind === "refused" && /silence/.test(missing.reason), JSON.stringify(missing));
  const compositionLikenesses = [plan.request.inputImages[0]!.digest];
  for (const marks of [compositionLikenesses.concat(compositionLikenesses), [plan.request.inputAudios[0]!.digest]]) {
    assert.equal((await service.run({ ...check, compositionLikenesses: marks })).kind, "refused");
  }
  assert.equal(prices, 0);
  const result = await service.run({ ...check, compositionLikenesses });
  if (result.kind !== "quote") throw new Error(JSON.stringify(result));
  assert.deepEqual(await readAudioRights(fixture.store), before);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "commands", baseRevision: saved.timeline.revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [{ kind: "ripple", atFrame: episode.startFrame, deltaFrames: 7 }] });
  await fixture.reopen();
  const moved = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!moved.ok) throw new Error(moved.reason);
  assert.equal(moved.range.startFrame, cut.range.startFrame + 7);
  assert.deepEqual(await inspectTakeScore(fixture.store, spoken), plan);
  assert.equal(jobs.length, 0);
  const approve = { ...base, kind: "approve-topview-take", requestId: ulid(), digest: plan.digest, quoteId: result.quote.id,
    guideBasis: check.guideBasis, budgetMicros: topviewBudget(plan.request, result.quote), payableMicros: result.quote.payableMicros,
    microUsdPerCredit: 50000, reviewedRightsAndLikenesses: true, allowCastAsComposition: true, acceptsGuideSilence: true,
    allowUploadAndSpend: true, acceptsUnreservedPrice: true } satisfies ClientMessage;
  const omitted = await service.run(approve);
  assert.ok(omitted.kind === "refused" && /Composition choice changed/.test(omitted.reason));
  assert.equal(jobs.length, 0);
  assert.equal(prices, 1);
  const fresh = await service.run({ ...check, requestId: ulid(), compositionLikenesses });
  if (fresh.kind !== "quote") throw new Error(JSON.stringify(fresh));
  assert.equal((await service.run({ ...approve, requestId: ulid(), quoteId: fresh.quote.id, compositionLikenesses })).kind, "queued");
  assert.equal(jobs.length, 1);
  assert.deepEqual(TopviewDecisionSchema.parse(jobs[0]!.params.topviewDecision).approval.compositionLikenesses, compositionLikenesses);
  assert.deepEqual(TopviewDecisionSchema.parse(jobs[0]!.params.topviewDecision).request, plan.request);
  const permit = await service.prepare({ ...jobs[0]!, id: ulid() } as Job);
  await permit.revalidate();
  assert.deepEqual(permit.bytes.get(sha256(recordings[1]!.bytes)), recordings[1]!.bytes);
  const media = [...images, ...plan.request.inputAudios];
  const ordered = [...permit.bytes.keys()];
  assert.deepEqual(ordered, media.map(item => item.digest));
  for (const [digest, bytes] of permit.bytes) assert.equal(sha256(bytes), digest);
  const body = happyWanBody(plan.request, hash => "file-" + ordered.indexOf(hash));
  assert.deepEqual([...body.inputImages!, ...body.inputAudios!], media.map(({ name }, i) => ({ name, fileId: "file-" + i })));
  assert.doesNotMatch(JSON.stringify(body), /ref-Closed|ref-Open|lookId|viewId|guidePortraits|references\//);
  assert.equal(body.prompt, plan.request.prompt);
  assert.match(body.prompt, /Hold the reflection\.\nLet the light fade\.\nNo fishing boats\./);
  assert.doesNotMatch(JSON.stringify(body), /Private opening|Private ending/);
  assert.ok(!("sound" in body));
  assert.match(body.prompt, /Shot 12[\s\S]*in the foreground, face in profile\.[\s\S]*Shot 13/);
  assert.equal(body.prompt.match(/face in profile/g)?.length, 1);
  assert.doesNotMatch(JSON.stringify(body), /boundarySilence|acceptsGuideSilence|promptOverrides|staleSheets|compositionLikenesses|allowCastAsComposition/);
  assert.equal(prices, 3, "approval rechecks the fresh price");
  await writeFile(recordings[0]!.path, recordings[1]!.bytes);
  assert.equal((await service.run({ ...check, requestId: ulid() })).kind, "refused");
  await writeFile(recordings[0]!.path, recordings[0]!.bytes);
  await permit.revalidate();
  const opening = { ...inspection, requestId: ulid(), clipIds: inspection.clipIds.slice(0, 1) };
  const untouched = await inspectTakeScore(fixture.store, opening);
  if (!untouched.ok) throw new Error(untouched.reason);
  const incoming = jobs[0]!.landing!.dir;
  const movie = incoming + "/take.mp4";
  const job = { ...jobs[0]!, id: "jb_" + ulid(), status: "succeeded", createdAt: fixture.store.now(), landedFiles: [movie] } as Job;
  const compare = () => takeScoreChangesAtArrival(fixture.store, job);
  assert.deepEqual(await compare(), [], "the earlier ripple does not affect this order");
  const coat = join(fixture.dir, "references", "maren-kest", "coat.png");
  const image = await readFile(coat);
  await writeFile(coat, encodePng(solidImage(64, 36, [60, 50, 80, 255])));
  assert.ok((await compare())?.some(change => /^Image\d+ media changed$/.test(change)));
  await rename(coat, coat + ".away");
  assert.equal(await compare(), null, "a missing reference is not a match");
  await writeFile(coat, image);
  assert.deepEqual(await compare(), []);
  const page = production().scenes.find(item => item.id === sceneId)!;
  await applySceneCommand(fixture.store, { productionId: base.productionId, sceneId, sceneFile: "04-the-verse-rises",
    baseVersion: page.version, command: { kind: "edit-shot", shotId: "sh_13", change: { continuity: { keepOut: "No rowboats" } } } });
  await assert.rejects(permit.revalidate(), /request or references changed/);
  const changed = await inspectTakeScore(fixture.store, spoken);
  if (!changed.ok) throw new Error(changed.reason);
  assert.notEqual(changed.digest, plan.digest);
  assert.match(changed.request.prompt, /Let the light fade\.\nNo rowboats\./);
  assert.doesNotMatch(changed.request.prompt, /fishing boats/);
  await applySceneCommand(fixture.store, { productionId: base.productionId, sceneId, sceneFile: "04-the-verse-rises",
    baseVersion: production().scenes.find(item => item.id === sceneId)!.version,
    command: { kind: "set-prompt-override", shotId: "sh_13", capability: "video", text: "Pan left." } });
  await assert.rejects(permit.revalidate(), /request or references changed/);
  await fixture.reopen();
  assert.deepEqual(await inspectTakeScore(fixture.store, opening), untouched, "the other shot keeps its exact request");
  const revised = await inspectTakeScore(fixture.store, spoken);
  if (!revised.ok) throw new Error(revised.reason);
  assert.equal(revised.request.approvalId, approvalId);
  assert.notEqual(revised.digest, plan.digest);
  assert.match(revised.request.prompt, /Pan left\./);
  assert.doesNotMatch(revised.request.prompt, /Hold the reflection/);
  assert.equal((await service.run({ ...check, requestId: ulid() })).kind, "refused");
  assert.equal(TopviewDecisionSchema.parse(jobs[0]!.params.topviewDecision).request.prompt, body.prompt);
  // The revision keeps the same animatic. It still overtook this order.
  const beforeArrival = structuredClone(production());
  await mkdir(join(fixture.store.dir, incoming), { recursive: true });
  await writeFile(join(fixture.store.dir, movie), "offline return");
  const filed = await recordTakesFromJob(fixture.store, job, 150000);
  assert.deepEqual(filed[0]!.params.topviewScoreChanges, ["Generation prompt changed"]);
  assert.equal(filed[1]!.params.topviewScoreChanges, undefined, "the source owns the comparison");
  await fixture.reopen();
  const segment = production().takes.find(item => item.id === filed[2]!.id)!;
  const review = topviewReturnReview(production(), segment, "sh_13", fixture.store.getBundle().artifacts)!;
  assert.ok(review.issues.some(issue => /when this take arrived.*Generation prompt changed/.test(issue)));
  assert.equal(review.changedScene, null);
  assert.equal(review.decision.request.prompt, body.prompt);
  assert.equal(review.cost.actualMicroUsd, 150000);
  assert.deepEqual(production().timeline, beforeArrival.timeline);
  assert.deepEqual(production().selections, beforeArrival.selections);
  assert.deepEqual(production().animaticApprovals, beforeArrival.animaticApprovals);
  await rename(coat, coat + ".missing");
  assert.deepEqual(await recordTakesFromJob(fixture.store, job, 150000), filed, "replay keeps the arrival evidence");
  assert.equal(prices, 3);
  assert.equal(jobs.length, 1);
});

async function placePair(fixture: Awaited<ReturnType<typeof dialogue>>, replyLead: number, questionLead = 1.5) {
  const { base, sceneId, production, recordings } = fixture;
  const saved = production().timeline;
  if (saved?.status !== "ready") throw new Error("No saved Cut");
  const overlap = (withShotId: string) => ({ postHandle: { kind: "tail" as const, durationSec: 0 },
    overflow: { mode: "overlap" as const, withShotId } });
  await placeSelectedPerformance(fixture.store, { ...base, kind: "place-selected-performance", requestId: ulid(),
    expectedTimelineRevision: saved.timeline.revision, expectedTimelineHash: saved.hash!,
    expectedSelectionHash: production().performanceReview.selectionHash,
    performanceId: recordings[0]!.id, leadInSec: questionLead, timing: overlap("sh_13"),
    partner: { performanceId: recordings[1]!.id, leadInSec: replyLead, timing: overlap("sh_12") } });
  const cut = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!cut.ok) throw new Error(cut.reason);
  return cut;
}

it("names the reaction in the prompt and checks guide permission on the original line (#3824, #3826)", async t => {
  const fixture = await dialogue(t);
  const { base, sceneId, production } = fixture;
  const cut = await placePair(fixture, .25);
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  await fixture.reopen();
  const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, approvalId, resolution: 720,
    clipIds: [cut.range.slots[1]!.clipId] } satisfies ClientMessage;
  const plan = await inspectTakeScore(fixture.store, inspection);
  if (!plan.ok) throw new Error(plan.reason);
  const { request, digest } = plan;
  const binding = request.inputAudios[0]!.bindings[0]!;
  assert.equal(binding.shotId, "sh_12");
  assert.deepEqual(binding.playsIn, ["sh_13"]);
  assert.match(request.prompt, /<<<Audio1>>> guide for .* \(shot 13 \[0\.000–3\.000s\]\)/);
  assert.doesNotMatch(request.prompt, /sh_12|sh_13|shot 12/i);
  assert.match(request.prompt, /<<<Audio1>>> from 1\.500s to 2\.000s \(start sample 72000\)/);
  assert.match(request.prompt, /In shot 13, .*speaks off screen/);
  assert.equal(request.inputImages.some(item => item.bindings.some(b => b.role === "face")), false);
  const speaker = request.dialogueCues![0]!.speaker;
  assert.deepEqual(request.inputImages[0]?.guidePortraits, [{ sheetId: "maren-kest", subject: speaker }]);
  assert.deepEqual(castCompositionMatches(request)[0]?.cast, [{ subject: speaker, role: "speaker’s main photo" }]);
  const local = await inspectTakeScore(fixture.store, { ...inspection, sound: "local-master" });
  assert.ok(local.ok);
  assert.equal(local.request.inputAudios.length, 0);
  assert.equal(local.request.dialogueCues?.[0]?.localMaster?.startSample, 72000);
  assert.match(happyWanBody(local.request, () => "file").prompt,
    /\[0\.000–0\.500s\] .*Off-screen excerpt 1\.500–2\.000s.*Full line for context only/);
  assert.match(local.request.prompt, /In shot 13, .*speaks off screen/);
  const first = await inspectTakeScore(fixture.store, { ...inspection, sound: "local-master", clipIds: [cut.range.slots[0]!.clipId] });
  assert.ok(!first.ok && /speaker is visible.*include the full reading/.test(first.reason));
  const together = await inspectTakeScore(fixture.store, { ...inspection, sound: "local-master", clipIds: cut.range.slots.map(slot => slot.clipId) });
  assert.ok(together.ok && together.request.dialogueCues?.every(cue => cue.wholeReading));
  assert.deepEqual(castCompositionMatches(local.request), castCompositionMatches(request));
  assert.throws(() => happyWanBody({ ...local.request, inputImages: [{ ...request.inputImages[0]!,
    digest: request.inputAudios[0]!.digest }] }, () => "file"), /out of the upload/);
  const body = happyWanBody(request, () => "handle");
  assert.deepEqual(body.inputImages, [{ name: "Image1", fileId: "handle" }]);
  assert.doesNotMatch(JSON.stringify(body), /guidePortraits|face\.png|main photo|face for /);
  let prices = 0;
  const service = new TopviewTakes({ store: () => fixture.store, key: async () => "account:test",
    pricing: () => async () => {
      prices++;
      return { account: sha256("account"), payableMicros: 1500000, listMicros: 1500000, balanceMicros: 5000000 };
    }, enqueue: async () => { throw new Error("No order expected"); } });
  const check = { ...inspection, kind: "quote-topview", digest, reviewedRightsAndLikenesses: true,
    guideBasis: "authorized" } satisfies ClientMessage;
  const missing = await service.run(check);
  assert.equal(missing.kind, "refused", "the reaction drawing is an exact copy of the off-screen speaker’s main photo");
  assert.match(missing.reason, /composition/);
  assert.equal(prices, 0);
  const outcome = await service.run({ ...check, allowCastAsComposition: true });
  assert.equal(outcome.kind, "quote", JSON.stringify(outcome));
  assert.equal(prices, 1);
  await writeFile(join(fixture.dir, "references", "maren-kest", "face.png"),
    encodePng(solidImage(64, 36, [45, 15, 30, 255])));
  const updated = await inspectTakeScore(fixture.store, inspection);
  if (!updated.ok) throw new Error(updated.reason);
  assert.deepEqual(castCompositionMatches(updated.request), []);
  const flagged = await service.run({ ...check, digest: updated.digest, compositionLikenesses: [updated.request.inputImages[0]!.digest] });
  assert.ok(flagged.kind === "refused" && /composition/.test(flagged.reason));
  assert.deepEqual(happyWanBody(updated.request, () => "handle"), body, "local comparison must not change the provider body");
  assert.notEqual(updated.digest, digest);
  assert.equal((await service.run({ ...check, allowCastAsComposition: true })).kind, "refused");
  assert.equal(prices, 1);

  // Only the other shot is ordered. Its composition is now an exact copy
  // of the absent speaker's body reference and selected coat.
  await writeFile(join(fixture.dir, "references", "maren-kest", "coat.png"),
    await readFile(join(fixture.dir, "artifacts", "sh_13.png")));
  const coat = await inspectTakeScore(fixture.store, inspection);
  if (!coat.ok) throw new Error(coat.reason);
  assert.deepEqual(castCompositionMatches(coat.request)[0]?.cast, [
    { subject: speaker, role: "speaker’s body" }, { subject: speaker, role: "speaker’s wardrobe" },
  ]);
  assert.deepEqual(happyWanBody(coat.request, () => "handle"), body);
  assert.notEqual(coat.digest, updated.digest);
  const review = { ...check, digest: coat.digest };
  assert.equal((await service.run({ ...check, digest: updated.digest })).kind, "refused");
  assert.equal((await service.run(review)).kind, "refused");
  assert.equal(prices, 1);
  assert.equal((await service.run({ ...review, allowCastAsComposition: true })).kind, "quote");
  assert.equal(prices, 2);

  // Neither current kit file matches. The chosen picture itself was
  // filed as a character reference, even after a different look won.
  await writeFile(join(fixture.dir, "references", "maren-kest", "coat.png"),
    encodePng(solidImage(64, 36, [42, 50, 80, 255])));
  const path = join(fixture.dir, "artifacts", "sh_13.png.json");
  const board = JSON.parse(await readFile(path, "utf8"));
  const generation = { source: "character-reference", jobId: "jb_" + ulid(), sheetId: "maren-kest",
    sourceFile: "references/maren-kest/earlier.png", prompt: "Earlier coat",
    references: [], provider: "local", model: "test", params: {}, estimatedMicroUsd: 0, costMicroUsd: 0,
    provenance: { canonRevision: 7, sheets: { "maren-kest": 2 }, artDirectionVersion: 1 } };
  const fileReference = async (workflow: string) => {
    await fixture.store.commit({ kind: "artifact-file", source: "test", files: [
      { path: "artifacts/sh_13.png.json", action: "replace", baseHash: sha256(await readFile(path)),
        content: JSON.stringify({ ...board, generation: { ...generation, workflow } }) },
    ] });
    await fixture.reopen();
  };
  await fileReference("character-look");
  const earlier = await inspectTakeScore(fixture.store, inspection);
  if (!earlier.ok) throw new Error(earlier.reason);
  assert.deepEqual(castCompositionMatches(earlier.request)[0]?.cast, [{ subject: "maren-kest", role: "character reference" }]);
  assert.notEqual(earlier.digest, updated.digest);
  assert.deepEqual(happyWanBody(earlier.request, () => "handle"), body);
  assert.equal((await service.run({ ...check, digest: earlier.digest })).kind, "refused");
  assert.equal(prices, 2);
  assert.equal((await service.run({ ...check, digest: earlier.digest, allowCastAsComposition: true })).kind, "quote");
  assert.equal(prices, 3);
  for (const workflow of ["character-sheet", "main-photo-candidate", "reference-tile"]) {
    await fileReference(workflow);
    const picture = await inspectTakeScore(fixture.store, inspection);
    if (!picture.ok) throw new Error(picture.reason);
    assert.deepEqual(castCompositionMatches(picture.request), castCompositionMatches(earlier.request), workflow);
  }
  await fileReference("location-view-candidate");
  const place = await inspectTakeScore(fixture.store, inspection);
  if (!place.ok) throw new Error(place.reason);
  assert.deepEqual(castCompositionMatches(place.request), []);
  assert.equal(place.digest, updated.digest);
  assert.equal((await service.run({ ...check, digest: earlier.digest, allowCastAsComposition: true })).kind, "refused");
  assert.equal(prices, 3);
  await writeFile(join(fixture.dir, binding.path), "changed recording");
  const changed = await inspectTakeScore(fixture.store, { ...inspection, sound: "local-master" });
  assert.ok(!changed.ok && /Approved media changed/.test(changed.reason));
});

it("places a reply in Episode 2 despite a missing Episode 8 reading outside the mix (#3822)", async t => {
  const fixture = await dialogue(t, { series: true });
  const { base, sceneId, productionId, production, recordings, cut } = fixture;
  function saved() {
    const state = production().timeline;
    assert.ok(state?.status === "ready");
    return state;
  }
  // Model a reopened edit whose later recording is no longer in the world.
  const later = saved().timeline.tracks.flatMap(track => track.clips)
    .find(clip => clip.source.kind === "shot" && clip.source.shotId === "sh_48")!;
  const missing = async (startFrame: number) => {
    const timeline = structuredClone(saved().timeline);
    const track = timeline.tracks.find(item => item.id === "tr_missing");
    const clips = [{ id: "cl_missing" as const, startFrame, durationFrames: 12, sourceInFrames: 0,
      source: { kind: "performance" as const, performanceId: "pf_01J8G0000000000000000000P1", shotId: "sh_48",
        sourceHash: sha256("missing"), label: "Missing", leadInSec: 0,
        timing: { postHandle: { kind: "tail" as const, durationSec: 0 }, overflow: { mode: "forbid" as const } } } }];
    if (track) track.clips = clips;
    else timeline.tracks.push({ id: "tr_missing", kind: "dialogue", name: "Later", order: timeline.tracks.length, muted: false, clips });
    timeline.revision++;
    await fixture.store.commit({ kind: "timeline-command", source: "test", files: [
      { path: `productions/${productionId}/timeline.json`, action: "replace", baseHash: saved().hash!, content: JSON.stringify(timeline) },
    ] });
    await fixture.reopen();
  };
  const move = () => placeSelectedPerformance(fixture.store, { ...base, kind: "place-selected-performance",
    requestId: ulid(), performanceId: recordings[1]!.id, expectedTimelineRevision: saved().timeline.revision,
    expectedTimelineHash: saved().hash!, expectedSelectionHash: production().performanceReview.selectionHash,
    leadInSec: .25, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } });
  await missing(later.startFrame);
  const before = structuredClone(saved().timeline.tracks);
  await move();
  await fixture.reopen();
  assert.equal(saved().timeline.tracks.flatMap(track => track.clips).find(clip =>
    clip.source.kind === "performance" && clip.source.performanceId === recordings[1]!.id)?.startFrame, cut.range.startFrame + 78);
  assert.equal(captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId).ok, true);
  assert.equal(captureAnimaticRange(production(), fixture.store.getBundle().artifacts, "sc_28").ok, false);
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "undo", baseRevision: saved().timeline.revision });
  assert.deepEqual(saved().timeline.tracks, before);
  await missing(cut.range.endFrame - 1);
  const blocked = structuredClone(saved());
  await assert.rejects(move(), /cl_missing/);
  assert.deepEqual(saved(), blocked);
});

it("starts the reply over the previous picture and keeps the exact source through Undo, reopen and Take Score review (#3820)", async t => {
  const fixture = await dialogue(t);
  const { base, sceneId, productionId, production, recordings, dir } = fixture;
  function saved() {
    const state = production().timeline;
    if (state?.status !== "ready") throw new Error("No saved Cut");
    return state;
  }
  const move = (leadInSec: number, index = 1) => {
    const request = ClientMessageSchema.parse({ ...base,
      kind: "place-selected-performance", requestId: ulid(), performanceId: recordings[index]!.id,
      expectedTimelineRevision: saved().timeline.revision, expectedTimelineHash: saved().hash!,
      expectedSelectionHash: production().performanceReview.selectionHash,
      leadInSec, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } });
    assert.ok(request.kind === "place-selected-performance");
    return placeSelectedPerformance(fixture.store, request);
  };
  const reply = () => saved().timeline.tracks.flatMap(track => track.clips)
    .find(item => item.source.kind === "performance" && item.source.performanceId === recordings[1]!.id)!;
  const original = saved().hash;
  await assert.rejects(move(-.25, 0), /previous shot/);
  await assert.rejects(move(-3 - 1 / 48000), /previous shot/);
  await assert.rejects(move(-.5 - 1 / 48000), /mutual approval/);
  assert.equal(saved().hash, original);
  assert.ok((await readWorldMeta(dir)).schemaVersion < 204);
  await move(-.25);
  assert.equal(reply().startFrame, 66);
  assert.equal(reply().durationFrames, 48);
  assert.equal((await readWorldMeta(dir)).schemaVersion, 204);
  await assert.rejects(readWorldMeta(dir, { supports: 203 }), /newer Arke Studio/);
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "undo", baseRevision: saved().timeline.revision });
  assert.equal(reply().startFrame, 84);
  assert.ok(carriesPreLap(JSON.stringify(saved().timeline.history.redo)));
  await fixture.reopen();
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "redo", baseRevision: saved().timeline.revision });
  assert.equal(reply().startFrame, 66);
  const cut = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!cut.ok) throw new Error(cut.reason);
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  await fixture.reopen();
  const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, approvalId, resolution: 720,
    clipIds: cut.range.slots.map(slot => slot.clipId) } satisfies ClientMessage;
  const both = await inspectTakeScore(fixture.store, inspection);
  if (!both.ok) throw new Error(both.reason);
  assert.deepEqual(both.request.dialogueCues?.map(item => [item.startFrame, item.endFrame]), [[12, 60], [66, 114]]);
  const film = production(), scene = film.scenes.find(item => item.id === sceneId)!;
  const shots = orderedShots(scene);
  const score = sceneScore({ scene, beats: [shots.map(shot => shot.id)], defaults: undefined, nameOf: id => id });
  const lines = score.beats.flatMap(beat => beat.lines);
  const direct = scoreClock({ shots, lines, saved: { production: film, sceneId } });
  const board = sceneSoundBoard({ production: film, timeline: saved().timeline, sceneId, score, shots })!;
  const cues = both.request.dialogueCues!.map(({ startFrame: start, endFrame: end }) => ({ start, end }));
  assert.deepEqual(direct.lines.map(line => line.cutFrames), cues);
  assert.deepEqual(board.lanes.flatMap(row => row.lines.map(line => line.cutFrames)), cues);
  assert.deepEqual(soundBoardRead(board).lines.map(line => line.cutFrames), cues);
  assert.deepEqual(soundBoardRead(board).lines.map(line => [line.atSec, line.endSec]), [[.5, 2.5], [2.75, 4.75]]);
  assert.deepEqual(cut.range.plan.audio.filter(item => item.role === "dialogue").map(item => [item.startSec, item.endSec]),
    [[.5, 2.5], [2.75, 4.75]]);
  const binding = both.request.inputAudios[1]!.bindings[0]!;
  assert.equal(binding.shotId, "sh_13");
  assert.deepEqual(binding.playsIn, ["sh_12", "sh_13"]);
  const last = await inspectTakeScore(fixture.store, { ...inspection, clipIds: [inspection.clipIds[1]!] });
  if (!last.ok) throw new Error(last.reason);
  assert.equal(last.request.dialogueCues?.[0]?.guide?.startSample, 12000);
});

it("permits sub-sample rounding on a picture roll but refuses a one-sample difference (#3820)", async t => {
  const { production, store, sceneId } = await dialogue(t, { leadIn: .1 });
  const film = structuredClone(production());
  if (film.timeline?.status !== "ready") throw new Error("No saved Cut");
  for (const track of film.timeline.timeline.tracks) {
    track.clips = track.clips.filter(clip => clip.source.kind !== "performance" || clip.source.shotId === "sh_13");
  }
  const artifacts = store.getBundle().artifacts;
  const cut = captureAnimaticRange(film, artifacts, sceneId);
  if (!cut.ok) throw new Error(cut.reason);
  const reply = cut.range.plan.audio.find(item => item.role === "dialogue")!;
  assert.equal(reply.startSec, 3.1);
  const move = () => planPictureCut(film, artifacts, cut.range, cut.range.slots[1]!.clipId, 25);
  const edit = move();
  if (!edit.ok) throw new Error(edit.reason);
  reply.startSec += 1 / 48000;
  assert.equal(move().ok, false);
});

it("rolls Picture across the reply without moving a sample or changing the selected recording (#3820)", async t => {
  const fixture = await dialogue(t, { leadIn: .5 + 1 / 48000 });
  const { production, productionId, sceneId, cut } = fixture;
  function timeline() {
    const state = production().timeline;
    if (state?.status !== "ready") throw new Error("No saved Cut");
    return state.timeline;
  }
  function check(frame: number) {
    const current = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
    if (!current.ok) throw new Error(current.reason);
    assert.equal(current.range.slots[1]!.startFrame, frame);
    assert.deepEqual(current.range.plan.audio, cut.range.plan.audio);
    return current.range;
  }
  const original = structuredClone(timeline().tracks);
  const selection = production().performanceReview.selectionHash;
  for (const [from, to] of [[72, 90], [90, 66]] as const) {
    const range = check(from);
    const edit = planPictureCut(production(), fixture.store.getBundle().artifacts, range, range.slots[1]!.clipId, to);
    if (!edit.ok) throw new Error(edit.reason);
    check(from);
    const write = { kind: "commands" as const, commands: edit.commands, baseRevision: timeline().revision,
      sourceFingerprint: storyTimelineFingerprint(production()) };
    await assert.rejects(applyTimelineCommand(fixture.store, productionId, write), /human/);
    check(from);
    await applyHumanTimelineCommand(fixture.store, productionId, write);
    check(to);
    if (to === 90) {
      // The reply starts on the previous shot now. A one-frame hole
      // prevents playback, but the director still needs the exact frame.
      const film = structuredClone(production());
      assert.ok(film.timeline?.status === "ready");
      const first = film.timeline.timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === range.slots[0]!.clipId)!;
      first.durationFrames--;
      const world = { ...fixture.store.getBundle(), productions: [film] };
      const broken = captureAnimaticRange(film, world.artifacts, sceneId);
      assert.ok(!broken.ok);
      assert.match(broken.reason, /Start the read within the previous shot/);
      assert.deepEqual(broken.layout?.gaps, [{ startFrame: 89, endFrame: 90 }]);
      assert.equal(broken.temporary, undefined, "a refused preview cannot establish what plays");
      const rows = animaticRows(world, productionId, sceneId);
      assert.deepEqual(rows.find(row => row.key === "empty:0")?.value, {
        kind: "empty-picture", startFrame: 89, endFrame: 90, repair: "Cover the empty frames on Picture or review the scene layout.",
      });
    }
    await fixture.reopen();
    check(to);
    await applyHumanTimelineCommand(fixture.store, productionId, { kind: "undo", baseRevision: timeline().revision });
    check(from);
    if (from === 72) assert.deepEqual(timeline().tracks, original);
    await applyHumanTimelineCommand(fixture.store, productionId, { kind: "redo", baseRevision: timeline().revision });
    check(to);
    assert.equal(production().performanceReview.selectionHash, selection);
  }
});

it("moves just one line on a shared shot and refuses an unapproved collision without a write (#3820)", async t => {
  const { store, production, recordings, base } = await dialogue(t, { sameShot: true });
  function timeline() {
    const state = production().timeline;
    if (state?.status !== "ready") throw new Error("No saved Cut");
    return state;
  }
  const move = (leadInSec: number) => placeSelectedPerformance(store, { ...base, kind: "place-selected-performance",
    requestId: ulid(), performanceId: recordings[0]!.id, expectedTimelineRevision: timeline().timeline.revision,
    expectedTimelineHash: timeline().hash!, expectedSelectionHash: production().performanceReview.selectionHash,
    leadInSec, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } });
  const clip = (index: number) => timeline().timeline.tracks.flatMap(track => track.clips)
    .find(item => item.source.kind === "performance" && item.source.performanceId === recordings[index]!.id);
  const second = structuredClone(clip(1)), hash = timeline().hash;
  assert.ok(second);
  await assert.rejects(move(3.5), /mutual approval/);
  assert.equal(timeline().hash, hash);
  await move(.25);
  assert.equal(clip(0)?.startFrame, timeline().timeline.frameRate * .25);
  assert.deepEqual(clip(1), second);
});

it("moves an approved overlap as a pair through reopen and one Undo (#3820)", async t => {
  const fixture = await dialogue(t, { series: true });
  const { production, productionId, sceneId, base } = fixture;
  const saved = () => {
    const state = production().timeline;
    assert.ok(state?.status === "ready");
    return state.timeline;
  };
  const range = () => {
    const cut = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
    if (!cut.ok) throw new Error(cut.reason);
    return cut.range;
  };
  const starts = () => range().plan.audio.filter(item => item.role === "dialogue")
    .map(item => Math.round(item.startSec * 48000)).sort((a, b) => a - b);
  const lead = .5 - 1 / 48000;
  await placePair(fixture, lead);
  const before = structuredClone(saved());
  assert.deepEqual(starts(), [72000, 167999]);
  await placePair(fixture, lead - .25, 1.25);
  await fixture.reopen();
  assert.equal(saved().revision, before.revision + 1);
  assert.deepEqual(starts(), [60000, 155999]);
  assert.deepEqual(saved().tracks.filter(track => track.kind === "picture"), before.tracks.filter(track => track.kind === "picture"));
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "undo", baseRevision: saved().revision });
  assert.deepEqual(saved().tracks, before.tracks);
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "redo", baseRevision: saved().revision });
  assert.deepEqual(starts(), [60000, 155999]);
  const moved = range();
  const decision = animaticDecision(production(), moved);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  const score = await inspectTakeScore(fixture.store, { ...base, kind: "inspect-take-score", requestId: ulid(),
    sceneId, approvalId, resolution: 720, clipIds: moved.slots.map(slot => slot.clipId) });
  if (!score.ok) throw new Error(score.reason);
  assert.deepEqual(score.request.dialogueCues?.map(item => [item.startFrame, item.endFrame]), [[30, 78], [78, 126]]);
  assert.equal(score.dialogueOverlap, true);
  assert.equal(score.request.sound, "mute-return-keep-master");
});

it("checks spoken dialogue before rounding a one-sample overlap to picture frames (#3826)", async t => {
  const fixture = await dialogue(t);
  const { store, base, sceneId, production } = fixture;
  const cut = await placePair(fixture, .5 - 1 / 48000);
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, approvalId, resolution: 720,
    clipIds: cut.range.slots.map(slot => slot.clipId) } satisfies ClientMessage;
  const muted = await inspectTakeScore(store, inspection);
  if (!muted.ok) throw new Error(muted.reason);
  assert.deepEqual(muted.request.dialogueCues?.map(item => [item.startFrame, item.endFrame]), [[36, 84], [84, 132]]);
  assert.equal(muted.dialogueOverlap, true);
  assert.equal("dialogueOverlap" in muted.request, false, "this local check stays outside the sealed request");
  const spoken = await inspectTakeScore(store, { ...inspection, sound: "checked-return-or-master" });
  if (spoken.ok) assert.fail("The return checker cannot separate overlapping speakers");
  assert.match(spoken.reason, /overlap/i);

  const touching = structuredClone(cut.range);
  const [line, reply] = touching.plan.audio.filter(item => item.role === "dialogue").sort((a, b) => a.startSec - b.startSec);
  assert.equal(Math.round((line!.endSec - reply!.startSec) * 48000), 1);
  reply!.startSec = line!.endSec;
  reply!.endSec = line!.endSec + 2;
  const exact = directTake(store.getBundle(), production(), touching, inspection.clipIds, 720, "checked-return-or-master");
  assert.deepEqual(exact.dialogueCues?.map(item => [item.startFrame, item.endFrame]), [[36, 84], [84, 132]]);
});

it("carries two selected lines on one shot from a reviewed layout through reopen to the Take Score (#3822)", async t => {
  const fixture = await dialogue(t, { sameShot: true });
  const { production, productionId, sceneId, base, recordings } = fixture;
  const timeline = () => {
    const state = production().timeline;
    assert.ok(state?.status === "ready");
    return state.timeline;
  };
  // Undo the fixture's two manual placements and its picture layout. Both reads stay selected.
  for (let i = 0; i < 3; i++) await applyHumanTimelineCommand(fixture.store, productionId, { kind: "undo", baseRevision: timeline().revision });
  const before = timeline();
  const plan = assembleSceneWithReads({ production: production(), timeline: before, sceneId, artifacts: fixture.store.getBundle().artifacts });
  if ("refused" in plan) assert.fail(plan.refused);
  await assembleTimelineScene(fixture.store, productionId, sceneId, { baseRevision: before.revision,
    sourceFingerprint: storyTimelineFingerprint(production()) }, false, sceneAssemblyDigest(production(), before, sceneId, plan));
  await fixture.reopen();
  assert.equal(timeline().revision, before.revision + 1);
  const cut = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!cut.ok) assert.fail(cut.reason);
  const decision = animaticDecision(production(), cut.range);
  assert.ok(decision.ok, JSON.stringify(decision.ok ? [] : decision.issues));
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  const inspected = await inspectTakeScore(fixture.store, { ...base, kind: "inspect-take-score", requestId: ulid(),
    sceneId, approvalId, resolution: 720, clipIds: [cut.range.slots[0]!.clipId] });
  if (!inspected.ok) assert.fail(inspected.reason);
  const { request } = inspected;
  assert.deepEqual(request.dialogueCues?.map(cue => [cue.performanceId, cue.startFrame, cue.endFrame]),
    recordings.map(({ id }, i) => [id, 2 * i * request.frameRate, 2 * (i + 1) * request.frameRate]));
  assert.equal(request.inputAudios.length, 1, "identical bytes still have two distinct cues");
});

it("keeps two spoken blocks on one shot and checks both files even when one guide is sent (#3820, #3824)", async t => {
  const fixture = await dialogue(t, { sameShot: true });
  const { base, sceneId, cut, production, recordings } = fixture;
  const decision = animaticDecision(production(), cut.range);
  assert.ok(decision.ok, JSON.stringify(decision.ok ? [] : decision.issues));
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  await fixture.reopen();
  const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, approvalId, resolution: 720,
    clipIds: [cut.range.slots[0]!.clipId] } satisfies ClientMessage;
  const plan = await inspectTakeScore(fixture.store, inspection);
  if (!plan.ok) throw new Error(plan.reason);
  const { request, digest } = plan;
  assert.deepEqual(request.dialogueCues?.map(cue => [cue.performanceId, cue.startFrame, cue.endFrame]),
    recordings.map(({ id }, i) => [id, (.5 + 3 * i) * request.frameRate, (2.5 + 3 * i) * request.frameRate]));
  assert.equal(request.inputAudios.length, 1);
  assert.equal(request.inputAudios[0]!.bindings.length, 2);
  assert.deepEqual(request.dialogueCues?.map(cue => cue.guide?.name), ["Audio1", "Audio1"]);
  assert.match(request.prompt, /\[0\.500–2\.500s\].*<<<Audio1>>>/);
  assert.match(request.prompt, /\[3\.500–5\.500s\].*<<<Audio1>>>/);
  assert.equal(happyWanBody(request, () => "handle").inputAudios?.length, 1);
  let prices = 0;
  const service = new TopviewTakes({ store: () => fixture.store, key: async () => "account:test",
    pricing: () => async () => {
      prices++;
      return { account: sha256("account"), payableMicros: 3000000, listMicros: 3000000, balanceMicros: 5000000 };
    }, enqueue: async () => assert.fail("No job expected") });
  const quote = () => service.run({ ...inspection, requestId: ulid(), kind: "quote-topview", digest,
    reviewedRightsAndLikenesses: true, guideBasis: "authorized" });
  const original = await quote();
  assert.equal(original.kind, "quote", JSON.stringify(original));
  for (const { path, bytes } of recordings) {
    await writeFile(path, "changed");
    assert.equal((await quote()).kind, "refused");
    await writeFile(path, bytes);
  }
  assert.equal(prices, 1);
  assert.deepEqual(await readAudioRights(fixture.store), []);
});

it("keeps a repeated line as an alternate when the whole transcript missed the repeat (#3819)", async t => {
  const fixture = await dialogue(t);
  const { store, base, production, blocks, recordings, cut, sceneId, dir } = fixture;
  const before = structuredClone(production()), block = blocks[1]!;
  const capture = async (hear: (bytes: Uint8Array) => Promise<string>) => {
    const { tools, spool } = await testRecording(join(dir, "retake.webm"), n =>
      n >= 36000 && n < 60000 ? 0 : Math.round(Math.sin(n / 12) * 3000));
    return keepPerformanceRecording(store, tools, spool, { ...base, kind: "keep-performance-recording",
      requestId: ulid(), sceneId, shotId: "sh_13", blockId: block.id, select: false,
      expectedSceneVersion: production().scenes.find(s => s.id === sceneId)!.version,
      spoolId: "00000000-0000-4000-8000-000000000000", captureBasis: "self" }, hear);
  };
  const heard = ["Only in the water.", "only in the water", "ONLY IN THE WATER!"];
  const sizes: number[] = [];
  const transcribe = async (bytes: Uint8Array) => heard[sizes.push(bytes.length) - 1]!;
  const repeated = await capture(transcribe);
  assert.equal(performanceWords(repeated, block.text).status, "mismatch");
  assert.deepEqual(sizes, [192044, 96044, 96044]);
  assert.equal(repeated.transcript?.status === "compared" && repeated.transcript.observedText, heard.slice(1).join(" "));
  const retry = await capture(async bytes => {
    if (bytes.length < sizes[0]!) throw new Error("Local recognizer stopped");
    return block.text;
  });
  assert.equal(performanceWords(retry, block.text).status, "unchecked");
  const request = { ...base, kind: "check-performance-words", requestId: ulid(), performanceId: retry.id,
    expectedHash: retry.provenance.outputHash, expectedTextHash: retry.target.authoredTextHash,
    alternateFor: recordings[1]!.id } satisfies ClientMessage;
  sizes.length = 0;
  const local = { id: "test", version: "1", transcribe };
  await checkPerformanceWords(store, request, local);
  await checkPerformanceWords(store, request, local);
  assert.deepEqual(sizes, [192044, 96044, 96044]);
  await assert.rejects(reviewPerformance(store, { ...base, kind: "review-performance", requestId: ulid(),
    decision: "accept", performanceId: retry.id, checkedReading: { hash: request.expectedHash, textHash: request.expectedTextHash },
    expectedReviewHash: before.performanceReview.reviewHash, expectedSelectionHash: before.performanceReview.selectionHash }), /current words/);
  await fixture.reopen();
  const words = performanceWords(retry, block.text, production().performanceWordChecks);
  assert.ok(words.status === "mismatch");
  assert.deepEqual(words.extra, ["only", "in", "the", "water"]);
  assert.deepEqual(production().performanceReview, before.performanceReview);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(animaticDecision(production(), cut.range), animaticDecision(before, cut.range));
});

it("checks an alternate without changing the selection, Cut or approval on reopen (#3819)", async t => {
  const fixture = await dialogue(t, { alternate: true });
  const { store, base, production, blocks, recordings, cut } = fixture;
  const selected = recordings[0]!.id;
  const other = production().performances.find(item => item.target.blockId === blocks[0]!.id && item.id !== selected)!;
  const request = { ...base, kind: "check-performance-words", requestId: ulid(), performanceId: other.id,
    expectedHash: other.provenance.outputHash, expectedTextHash: other.target.authoredTextHash } satisfies ClientMessage;
  const before = structuredClone(production());
  const observed = "Whisper. " + blocks[0]!.text + " " + blocks[0]!.text;
  const local = { id: "test", version: "1", async transcribe() { return observed; } };
  await assert.rejects(checkPerformanceWords(store, request, local), /changed/);
  await assert.rejects(checkPerformanceWords(store, { ...request, alternateFor: null }, local), /changed/);
  const check = { ...request, alternateFor: selected };
  await checkPerformanceWords(store, check, local);
  const choice = { ...base, kind: "review-performance", requestId: ulid(), decision: "accept", performanceId: other.id,
    checkedReading: { hash: request.expectedHash, textHash: request.expectedTextHash },
    expectedReviewHash: before.performanceReview.reviewHash, expectedSelectionHash: before.performanceReview.selectionHash } satisfies ClientMessage;
  await assert.rejects(reviewPerformance(store, choice), /current words/);
  await assert.rejects(checkPerformanceWords(store, { ...check, requestId: ulid(),
    exception: { reason: "Name", expectedTranscriptHash: sha256(observed) } }), /Only check/);
  await fixture.reopen();
  assert.deepEqual(production().performanceReview, before.performanceReview);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(animaticDecision(production(), cut.range), animaticDecision(before, cut.range));
  assert.equal(production().performanceWordChecks?.[0]?.comparison.observedText, observed);
});

it("links a reaction over a measured question and keeps one cue per line after reopening (#3818)", async t => {
  const fixture = await dialogue(t);
  const { production, sceneId, base, recordings, blocks } = fixture;
  const cut = await placePair(fixture, .25);
  const approve = async (previousId: string | null) => {
    const current = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
    assert.ok(current.ok);
    assert.deepEqual(current.range.plan.audio, cut.range.plan.audio);
    const decision = animaticDecision(production(), current.range);
    assert.ok(decision.ok);
    const requestId = ulid();
    await approveAnimatic(fixture.store, { ...base, sceneId, kind: "approve-animatic", requestId, previousId,
      expectedDigest: sha256(decision.snapshot) });
    return requestId;
  };
  const first = await approve(null);
  const inspect = (approvalId: string) => inspectTakeScore(fixture.store, { ...base, sceneId, kind: "inspect-take-score",
    requestId: ulid(), approvalId, resolution: 720, clipIds: cut.range.slots.map(slot => slot.clipId) });
  assert.ok((await inspect(first)).ok);
  const before = structuredClone(production());
  const scene = before.scenes.find(item => item.id === sceneId)!;
  const [reaction] = dialogueLinkChoices(before, scene, blocks[0]!.id);
  assert.equal(reaction?.shot.id, "sh_13");
  await applySceneCommand(fixture.store, { productionId: base.productionId, sceneId, sceneFile: "04-the-verse-rises",
    baseVersion: scene.version, command: { kind: "edit-shot", shotId: reaction.shot.id, change: reaction.confirm() } });
  await fixture.reopen();
  for (const key of ["performanceReview", "performances", "timeline", "selections", "animaticApprovals"] as const) {
    assert.deepEqual(production()[key], before[key]);
  }
  for (const read of recordings) assert.deepEqual(await readFile(read.path), Buffer.from(read.bytes));
  assert.equal((await inspect(first)).ok, false, "review the new coverage before ordering");
  const score = await inspect(await approve(first));
  if (!score.ok) throw new Error(score.reason);
  assert.equal(score.request.inputAudios.length, 2);
  assert.deepEqual(score.request.dialogueCues?.map(cue => [cue.performanceId, cue.startFrame, cue.endFrame]),
    [[recordings[0]!.id, 36, 84], [recordings[1]!.id, 78, 126]]);
});

it("keeps one selected reading across two angles of the same spoken block (#3819)", async t => {
  const { store, base, production, blocks } = await dialogue(t, { reverse: true });
  const before = structuredClone(production().performanceReview);
  const reverse = production().performances.find(item => item.target.shotId === "sh_13" && item.target.blockId === blocks[0]!.id)!;
  await assert.rejects(reviewPerformance(store, { ...base, kind: "review-performance", requestId: ulid(),
    performanceId: reverse.id, decision: "accept", expectedReviewHash: before.reviewHash,
    expectedSelectionHash: before.selectionHash,
    checkedReading: { hash: reverse.provenance.outputHash, textHash: reverse.target.authoredTextHash },
  }), /Shot 12 already has a reading/);
  assert.deepEqual(production().performanceReview, before);
});

it("chooses a checked alternate and restores the first reading without recutting or recasting (#3819)", async t => {
  const fixture = await dialogue(t, { alternate: true });
  const { store, base, production, blocks, recordings, cut, sceneId, dir } = fixture;
  const first = recordings[0]!, textHash = sha256(blocks[0]!.text);
  const other = production().performances.find(item => item.target.blockId === blocks[0]!.id && item.id !== first.id)!;
  const check = { ...base, kind: "check-performance-words", performanceId: other.id, requestId: ulid(),
    alternateFor: first.id, expectedHash: other.provenance.outputHash, expectedTextHash: textHash } satisfies ClientMessage;
  const choose = (performanceId: string) => ({ ...base, kind: "review-performance", requestId: ulid(), performanceId,
    decision: "accept", expectedReviewHash: production().performanceReview.reviewHash,
    expectedSelectionHash: production().performanceReview.selectionHash,
    checkedReading: { hash: sha256(first.bytes), textHash } } satisfies ClientMessage);
  const approved = animaticDecision(production(), cut.range);
  assert.ok(approved.ok);
  await approveAnimatic(store, { ...base, sceneId, requestId: ulid(), kind: "approve-animatic",
    previousId: null, expectedDigest: sha256(approved.snapshot) });
  const before = structuredClone(production());
  const choice = choose(other.id);
  await assert.rejects(reviewPerformance(store, choice), /current words/);
  await checkPerformanceWords(store, check, { id: "test", version: "1", async transcribe() { return blocks[0]!.text; } });
  await assert.rejects(reviewPerformance(store, { ...choice, select: true }), /line only/);
  await assert.rejects(reviewPerformance(store, { ...choice, checkedReading: { hash: sha256("other"), textHash } }), /current words/);
  const path = join(dir, "productions", base.productionId, "performances", other.id, other.file);
  await writeFile(path, recordings[1]!.bytes);
  await assert.rejects(reviewPerformance(store, choice), /audio changed/);
  await writeFile(path, first.bytes);
  await reviewPerformance(store, choice);
  await reviewPerformance(store, choice);
  await fixture.reopen();
  assert.equal(production().performanceReview.reviews.at(-1)?.performanceId, other.id);
  assert.equal(animaticDecision(production(), cut.range).ok, false);
  await assert.rejects(reviewPerformance(fixture.store, { ...choice, requestId: ulid() }), /review changed/);
  await reviewPerformance(fixture.store, choose(first.id));
  await fixture.reopen();
  assert.deepEqual(animaticDecision(production(), cut.range), approved);
  for (const key of ["scenes", "timeline", "performances", "selections", "animaticApprovals"] as const) {
    assert.deepEqual(production()[key], before[key]);
  }
  assert.deepEqual(await readFile(recordings[1]!.path), Buffer.from(recordings[1]!.bytes));
});

it("keeps a priced repair separate until the director checks, selects and places it (#3819, #3828)", async t => {
  const { root, worldDir } = await makeTempRoot();
  const fixture = await dialogue(t, { series: true }, worldDir);
  const { base, recordings, blocks, sceneId, production, cut } = fixture;
  const [line] = blocks;
  const original = recordings[0]!, text = line!.text;
  const approved = animaticDecision(production(), cut.range);
  assert.ok(approved.ok);
  const approvalId = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: approvalId,
    sceneId, previousId: null, expectedDigest: sha256(approved.snapshot) });
  const before = structuredClone(production());
  await fixture.store.close();

  // The reader and recognizer are doubles. Exercise the actual command, queue and world writes.
  const provider = new FsWorldProvider(root);
  await provider.loadWorld(base.worldId);
  const model = "gemini-3.8-flash-tts", voiceId = "Charon";
  const bytes = wav(Array.from({ length: 48000 * 2.25 }, (_, i) => Math.round(Math.sin(i / 7) * 3000)));
  const google = new FakeProvider({ reportsCost: true });
  google.artifacts = [{ name: "speech.wav", contentType: "audio/wav", data: bytes }];
  google.costMicroUsd = 1200;
  const events: DomainEvent[] = [];
  const coordinator = new Coordinator({ provider, adapter: null, appRoot: root, cipher: devCipher(),
    credentialsFileName: "credentials.dev.dat", changeLogPath: join(root, "logs", "changes.jsonl"),
    dispatchClients: { google }, appVersion: "test", manifest: SHIPPED_MANIFEST, observeEvent: event => events.push(event),
    voice: { sidecar: null, localPresets: [], cloudSources: [{ provider: "google", list: async () =>
      [{ provider: "google", model, voiceId, label: voiceId, attributes: [], local: false, canClone: false }] }] } });
  const send = (message: ClientMessage) => coordinator.dispatch(message);
  const requestId = ulid(), performanceId = "pf_" + requestId;
  const textHash = sha256(text);
  await coordinator.start(0);
  try {
    await send({ kind: "set-credential", provider: "google", key: "fixture-key" });
    await send({ kind: "assign-voice", requestId: ulid(), worldId: base.worldId, path: "characters/maren-kest.md",
      voice: { provider: "google", model, voiceId } });
    await send({ ...base, kind: "prepare-performance-generation", requestId: ulid(), sceneId, shotId: "sh_12",
      blockId: line!.id, expectedSceneVersion: before.scenes.find(s => s.id === sceneId)!.version, expectedVoiceId: voiceId,
      modelId: model, cadencePlan: { schemaVersion: 1, sourceTextHash: textHash, delivery: "measured", speed: 1, cues: [] } });
    const result = events.filter(e => e.type === "performance.result").at(-1);
    const quote = result?.quote;
    assert.ok(quote && quote.estimatedMicroUsd > 0, result?.reason);
    assert.equal(quote.authoredText, text);
    assert.equal(quote.target.blockId, line!.id);
    const order = { kind: "generate-performance", requestId, worldId: base.worldId,
      operationId: quote.operationId, confirmedMicroUsd: quote.estimatedMicroUsd } satisfies ClientMessage;
    await send({ ...order, requestId: ulid(), confirmedMicroUsd: order.confirmedMicroUsd - 1 });
    assert.equal(events.filter(e => e.type === "queue.enqueue-result").at(-1)?.disposition, "rejected");
    assert.equal(google.submitCount, 0);
    await send(order);
    const queued = events.filter(e => e.type === "queue.enqueue-result").at(-1);
    assert.equal(queued?.disposition, "accepted", JSON.stringify(queued));
    await send(order);
    const job = () => events.filter(e => e.type === "job.updated").at(-1)?.job;
    await until(() => job()?.status === "failed" || ["complete", "failed"].includes(job()?.finalization?.status ?? ""),
      "filing the replacement reading", 30000);
    const last = job()!;
    assert.equal(last.status, "succeeded", last.error ?? "generation");
    assert.equal(last.finalization?.status, "complete", JSON.stringify(last.finalization));
    assert.equal(last.target.id, performanceId);
    assert.equal(google.submitCount, 1);
  } finally { await coordinator.stop(); await provider.close(); }
  await fixture.reopen();
  const other = production().performances.find(p => p.id === performanceId);
  assert.ok(other?.kind === "generated-tts");
  assert.equal(other.cost.actualMicroUsd, google.costMicroUsd);
  assert.equal(other.provenance.outputHash, sha256(bytes));
  assert.equal(other.provenance.outputTechnical.durationSec, 2.25);
  assert.deepEqual(production().performanceReview, before.performanceReview);
  assert.deepEqual(production().timeline, before.timeline);
  assert.deepEqual(production().animaticApprovals, before.animaticApprovals);

  const hash = sha256(bytes);
  const choose = { ...base, kind: "review-performance", requestId: ulid(), performanceId, decision: "accept",
    expectedReviewHash: before.performanceReview.reviewHash, expectedSelectionHash: before.performanceReview.selectionHash,
    checkedReading: { hash, textHash } } satisfies ClientMessage;
  await assert.rejects(reviewPerformance(fixture.store, choose), /current words/);
  await checkPerformanceWords(fixture.store, { ...base, kind: "check-performance-words", requestId: ulid(),
    performanceId, alternateFor: original.id, expectedHash: hash, expectedTextHash: textHash },
    { id: "test", version: "1", async transcribe(audio) { assert.equal(sha256(audio), hash); return text; } });
  assert.deepEqual(production().performanceReview, before.performanceReview);
  await reviewPerformance(fixture.store, choose);
  assert.equal(production().performanceReview.reviews.at(-1)?.performanceId, performanceId);
  assert.deepEqual(production().timeline, before.timeline);
  assert.equal(animaticDecision(production(), cut.range).ok, false);

  const saved = production().timeline;
  assert.ok(saved?.status === "ready");
  await placeSelectedPerformance(fixture.store, { ...base, kind: "place-selected-performance", requestId: ulid(),
    performanceId, expectedTimelineRevision: saved.timeline.revision, expectedTimelineHash: saved.hash!,
    expectedSelectionHash: production().performanceReview.selectionHash, leadInSec: .5,
    timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } });
  await fixture.reopen();
  const revised = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!revised.ok) throw new Error(revised.reason);
  assert.deepEqual(revised.range.slots, cut.range.slots);
  const decision = animaticDecision(production(), revised.range);
  if (!decision.ok) throw new Error(decision.reason);
  const inspect = (id: string) => inspectTakeScore(fixture.store, { ...base, kind: "inspect-take-score",
    sceneId, approvalId: id, resolution: 720, clipIds: cut.range.slots.map(slot => slot.clipId), requestId: ulid() });
  assert.equal((await inspect(approvalId)).ok, false);
  const renewed = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: renewed,
    sceneId, previousId: approvalId, expectedDigest: sha256(decision.snapshot) });
  const score = await inspect(renewed);
  if (!score.ok) throw new Error(score.reason);
  assert.deepEqual(score.request.dialogueCues?.map(cue => [cue.performanceId, cue.startFrame, cue.endFrame]),
    [[performanceId, 12, 66], [recordings[1]!.id, 84, 132]]);
  assert.deepEqual(score.request.inputAudios.map(item => item.digest), [hash, sha256(recordings[1]!.bytes)]);
  assert.deepEqual(await readFile(original.path), Buffer.from(original.bytes));
  assert.deepEqual(production().performances.find(p => p.id === performanceId), other);
});

it("drops an alternate transcript when the director switches readings during recognition (#3819)", async t => {
  const { store, base, production, blocks, recordings } = await dialogue(t, { alternate: true });
  const selected = recordings[0]!.id;
  const other = production().performances.find(item => item.target.blockId === blocks[0]!.id && item.id !== selected)!;
  await assert.rejects(checkPerformanceWords(store, { ...base, kind: "check-performance-words", requestId: ulid(),
    performanceId: other.id, alternateFor: selected, expectedHash: other.provenance.outputHash,
    expectedTextHash: other.target.authoredTextHash }, { id: "test", version: "1", async transcribe() {
      const review = production().performanceReview;
      await reviewPerformance(store, { ...base, kind: "review-performance", requestId: ulid(), decision: "accept",
        performanceId: other.id, expectedSelectionHash: review.selectionHash, expectedReviewHash: review.reviewHash });
      return blocks[0]!.text;
    } }), /changed/);
  assert.equal(production().performanceWordChecks, undefined);
  assert.equal(production().performanceReview.reviews.at(-1)?.performanceId, other.id);
});

it("checks a missing transcript locally and keeps a misheard name only by reviewed exception after reopen (#3819)", async t => {
  const fixture = await dialogue(t, { unchecked: true });
  const { store, production, base, cut, recordings, blocks, sceneId } = fixture;
  const before = structuredClone(production());
  const decide = () => animaticDecision(production(), cut.range);
  const request = { ...base, kind: "check-performance-words", requestId: ulid(),
    performanceId: recordings[0]!.id, expectedHash: sha256(recordings[0]!.bytes),
    expectedTextHash: sha256(blocks[0]!.text) } satisfies ClientMessage;
  assert.equal(decide().ok, false);
  await assert.rejects(checkPerformanceWords(store, request), /Start local/);
  const observed = "Ray, can you see the light?";
  let calls = 0;
  const local = { id: "test", version: "1", async transcribe(bytes: Uint8Array) {
    calls++;
    assert.equal(sha256(bytes), request.expectedHash);
    return observed;
  } };
  await assert.rejects(checkPerformanceWords(store, { ...request, expectedTextHash: sha256("New") }, local), /changed/);
  await assert.rejects(checkPerformanceWords(store, request, { ...local, async transcribe() {
    await writeFile(recordings[0]!.path, recordings[1]!.bytes);
    return observed;
  } }), /changed on disk/);
  await writeFile(recordings[0]!.path, recordings[0]!.bytes);
  assert.equal(production().performanceWordChecks, undefined);
  await checkPerformanceWords(store, request, local);
  await checkPerformanceWords(store, request, local);
  assert.equal(calls, 1);
  const mismatch = decide();
  assert.ok(!mismatch.ok && mismatch.issues[0]?.words?.transcript === observed);
  assert.match(mismatch.reason, /Missing “bray”. Extra “ray”/);
  const approval = { ...base, kind: "approve-animatic", requestId: ulid(), sceneId,
    previousId: null, expectedDigest: sha256("unchecked") } satisfies ClientMessage;
  await assert.rejects(approveAnimatic(store, approval), /Missing “bray”/);
  const exception = { expectedTranscriptHash: sha256(observed), reason: "I hear Bray clearly on the Cut." };
  const review = { ...request, requestId: ulid(), exception };
  await assert.rejects(checkPerformanceWords(store, { ...review, exception: { ...exception, expectedTranscriptHash: sha256("Old") } }), /differences/);
  await assert.rejects(checkPerformanceWords(store, { ...review, exception: { ...exception, reason: " " } }));
  await checkPerformanceWords(store, review);
  await checkPerformanceWords(store, review);
  await fixture.reopen();
  assert.deepEqual(production().performanceWordChecks?.map(item => item.reason), [undefined, exception.reason]);
  for (const key of ["performances", "performanceReview", "timeline", "scenes", "selections"] as const) {
    assert.deepEqual(production()[key], before[key]);
  }
  const accepted = decide();
  assert.ok(accepted.ok);
  assert.deepEqual(accepted.wordExceptions, [review.requestId]);
  await approveAnimatic(fixture.store, { ...approval, expectedDigest: sha256(accepted.snapshot) });
  await fixture.reopen();
  const plan = await inspectTakeScore(fixture.store, { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, resolution: 720,
    approvalId: approval.requestId, clipIds: cut.range.slots.map(slot => slot.clipId) });
  assert.ok(plan.ok);
  assert.equal(plan.request.dialogueCues?.[0]?.text, blocks[0]!.text);
  assert.doesNotMatch(JSON.stringify(plan.request), /I hear Bray|Ray, can you/);
  const checkedReading = { hash: request.expectedHash, textHash: request.expectedTextHash };
  const choose = { ...base, kind: "review-performance", requestId: ulid(), performanceId: request.performanceId,
    decision: "accept", expectedReviewHash: production().performanceReview.reviewHash,
    expectedSelectionHash: production().performanceReview.selectionHash, checkedReading } satisfies ClientMessage;
  await assert.rejects(reviewPerformance(fixture.store, choose), /current words/);
  await assert.rejects(reviewPerformance(fixture.store, { ...choose, checkedReading: { ...checkedReading, exceptionId: ulid() } }), /current words/);
  await reviewPerformance(fixture.store, { ...choose, checkedReading: { ...checkedReading, exceptionId: review.requestId } });
  assert.deepEqual(production().timeline, before.timeline);
});

async function quotedDialogue(fixture: Awaited<ReturnType<typeof dialogue>>) {
  const { store, production, base, sceneId, cut } = fixture;
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  const approvalId = ulid();
  await approveAnimatic(store, { ...base, kind: "approve-animatic", requestId: approvalId, sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  const jobs: EnqueueInput[] = [];
  let prices = 0;
  const service = new TopviewTakes({ store: () => store, key: async () => "account:test",
    pricing: () => async () => {
      prices++;
      return { account: sha256("account"), payableMicros: 4000000, listMicros: 4000000, balanceMicros: 9000000 };
    }, enqueue: async input => { jobs.push(input); return { id: ulid() } as Job; } });
  const quote = async (clipIds: string[], sound: "checked-return-or-master" | "local-master" = "checked-return-or-master") => {
    const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, resolution: 720,
      approvalId, clipIds, sound } satisfies ClientMessage;
    const plan = await inspectTakeScore(store, inspection);
    if (!plan.ok) throw new Error(plan.reason);
    const rights = { ...(sound !== "local-master" && { guideBasis: "authorized" as const }), reviewedRightsAndLikenesses: true as const,
      ...(castCompositionMatches(plan.request).length > 0 && { allowCastAsComposition: true as const }) };
    const priced = await service.run({ ...inspection, ...rights, kind: "quote-topview", digest: plan.digest });
    if (priced.kind !== "quote") throw new Error(JSON.stringify(priced));
    const approval = { ...base, ...rights, requestId: ulid(), kind: "approve-topview-take", digest: plan.digest,
      quoteId: priced.quote.id, payableMicros: priced.quote.payableMicros, budgetMicros: topviewBudget(plan.request, priced.quote),
      microUsdPerCredit: 50000, allowUploadAndSpend: true, acceptsUnreservedPrice: true } satisfies ClientMessage;
    return { approval, request: plan.request };
  };
  return { service, quote, jobs, approvalId, get prices() { return prices; } };
}

it("compares independent Episode 2 orders after a new scene approval without reviving either grant (#3824)", async t => {
  const fixture = await dialogue(t, { series: true });
  const { store, production, base, sceneId, cut, recordings } = fixture;
  const orders = await quotedDialogue(fixture);
  const { service, quote, jobs, approvalId } = orders;
  const group = (i: number) => quote([cut.range.slots[i]!.clipId], "local-master");
  for (const i of [0, 1]) assert.equal((await service.run((await group(i)).approval)).kind, "queued");
  const original = structuredClone(jobs.map(job => job.params.topviewDecision));
  const permit = await service.prepare({ ...jobs[1]!, id: "jb_" + ulid() } as Job);
  await permit.revalidate();
  const pending = await group(1);
  const prices = orders.prices;
  const compare = (i: number) => takeScoreChangesAtArrival(fixture.store, jobs[i]!);
  assert.deepEqual(await compare(1), []);
  const state = production().timeline;
  assert.ok(state?.status === "ready");
  await placeSelectedPerformance(store, { ...base, kind: "place-selected-performance",
    requestId: ulid(), performanceId: recordings[0]!.id, expectedTimelineRevision: state.timeline.revision,
    expectedTimelineHash: state.hash!, expectedSelectionHash: production().performanceReview.selectionHash,
    leadInSec: .625, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } });
  assert.equal(await compare(1), null, "wait for a current approval");
  const revised = captureAnimaticRange(production(), store.getBundle().artifacts, sceneId);
  assert.ok(revised.ok);
  const decision = animaticDecision(production(), revised.range);
  assert.ok(decision.ok);
  await approveAnimatic(store, { ...base, kind: "approve-animatic", sceneId, previousId: approvalId,
    expectedDigest: sha256(decision.snapshot), requestId: ulid() });
  await assert.rejects(permit.revalidate(), /latest scene approval/);
  assert.equal((await service.run(pending.approval)).kind, "refused");
  await fixture.reopen();
  assert.deepEqual(await compare(0), ["Generation prompt changed", "Dialogue cues changed"]);
  assert.deepEqual(await compare(1), ["Scene approved again. Take inputs unchanged."]);
  assert.equal(orders.prices, prices);
  assert.deepEqual(jobs.map(job => job.params.topviewDecision), original);
  const before = structuredClone(production());
  for (const [i, input] of jobs.entries()) {
    const path = input.landing!.dir;
    await mkdir(join(fixture.dir, path), { recursive: true });
    await writeFile(join(fixture.dir, path, "take.mp4"), "offline return " + i);
    const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: fixture.store.now(),
      landedFiles: [path + "/take.mp4"] } as Job;
    const [filed] = await recordTakesFromJob(fixture.store, job, 150000);
    await fixture.reopen();
    const take = production().takes.find(item => item.id === filed!.id)!;
    assert.deepEqual(take.params.topviewDecision, original[i]);
    assert.deepEqual(take.params.topviewScoreChanges, await compare(i));
    const review = topviewReturnReview(production(), take, take.coversShots[0]!, fixture.store.getBundle().artifacts)!;
    assert.equal(review.mapping, null);
    assert.equal(review.remake, null);
    assert.ok(review.issues.some(issue => issue.includes(i ? "Take inputs unchanged" : "Dialogue cues changed")));
  }
  assert.deepEqual(production().selections, before.selections);
  assert.deepEqual(production().timeline, before.timeline);
  assert.equal(orders.prices, prices);
});

for (const delay of [0, 6]) it(delay ? "places late pictures with local masters and reviews the new source frames (#3828)"
  : "keeps both recordings local through dispatch and checks the muted return in Episode 2 scene 5 (#3824, #3828)", { skip: !hasMediaTools }, async t => {
  const fixture = await dialogue(t, { series: true, replySec: 3 - delay / 24 });
  const { store, production, base, sceneId, cut, recordings, dir } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const ids = cut.range.slots.map(item => item.clipId);
  const guided = await quote(ids);
  const before = await readAudioRights(store);
  const { approval, request } = await quote(ids, "local-master");
  assert.equal(request.inputAudios.length, 0);
  assert.match(request.prompt, /\[0\.500–2\.500s\].*“/);
  assert.doesNotMatch(request.prompt, /<<<Audio/);
  assert.deepEqual(request.dialogueCues?.map(cue => cue.localMaster?.digest), recordings.map(item => sha256(item.bytes)));
  assert.deepEqual(request.dialogueCues?.map(cue => cue.text), fixture.blocks.map(block => block.text));
  assert.throws(() => happyWanBody({ ...request, inputAudios: guided.request.inputAudios }, () => "file"), /out of the upload/);
  assert.equal((await service.run({ ...approval, quoteId: guided.approval.quoteId, requestId: ulid() })).kind, "refused");
  assert.equal((await service.run(approval)).kind, "queued");
  const input = jobs[0]!, incoming = input.landing!.dir;
  const movie = incoming + "/take.mp4";
  const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
  const permit = await service.prepare(job);
  await permit.revalidate();
  assert.deepEqual([...permit.bytes.keys()], request.inputImages.map(item => item.digest));
  assert.equal(happyWanBody(permit.decision.request, () => "file").inputAudios, undefined);
  assert.deepEqual(await readAudioRights(store), before);
  // Even a movie with perfectly matching audio must use the original masters.
  await mkdir(join(dir, incoming), { recursive: true });
  await writeFile(join(dir, movie), await dialogueReturn(dir, recordings, 24, 3 + delay / 24));
  const [pass] = await fileDialogue(store, job, { actualMicroUsd: 200000, actualSource: "provider-reported" });
  assert.ok(pass);
  const review = topviewReturnReview(production(), pass, "sh_12", store.getBundle().artifacts)!;
  assert.equal(review.retake?.sound, "local-master");
  assert.equal(returnPictureAndVoices(production(), store.getBundle().artifacts, pass.id), null);
  const change = returnPictureChange(production(), review, ids[0]!);
  assert.ok(change, JSON.stringify(review.findings));
  assert.equal(change.proposal.sourceIn, delay);
  const original = returnSyncIntervals(review)[0]!.interval;
  await applyReturnConform(store, { ...base, kind: "apply-return-conform", sourceId: pass.id, requestId: ulid(),
    groupId: change.groupId, expectedDigest: change.expectedDigest });
  const placed = captureAnimaticRange(production(), store.getBundle().artifacts, sceneId);
  assert.ok(placed.ok);
  const { plan } = placed.range;
  assert.deepEqual(plan.audio, cut.range.plan.audio);
  assert.deepEqual(placed.range.slots.map(slot => slot.sourceInSec * 24), [delay, 72 + delay]);
  const current = topviewReturnReview(production(), pass, "sh_12", store.getBundle().artifacts)!;
  const intervals = returnSyncIntervals(current);
  assert.deepEqual(intervals.map(({ interval: i }) => [i.sceneStart, i.sourceIn, i.sourceEnd]),
    [[12, 12 + delay, 60 + delay], [84, 84 + delay, 132 + delay]]);
  if (delay) {
    await assert.rejects(reviewReturnSync(store, { ...base, kind: "review-return-sync", requestId: ulid(), previousId: null,
      interval: original, decision: { kind: "offscreen" } }), /changed/);
  }
  for (const { interval } of intervals) {
    assert.match(filmReturnWarning(production(), plan)!, /Sync needs review/);
    await reviewReturnSync(store, { ...base, kind: "review-return-sync", requestId: ulid(), previousId: null,
      interval, decision: { kind: "offscreen" } });
  }
  await fixture.reopen();
  assert.equal(filmReturnWarning(production(), plan), null);
  assert.match(filmReturnWarning(production(), { ...plan, audio: plan.audio.slice(1) })!, /approved recording/);
  const doubled = [...plan.audio, { ...plan.audio[0]!, path: review.sourcePath! }];
  assert.match(filmReturnWarning(production(), { ...plan, audio: doubled })!, /overlap/);

  // A revised animatic now contains the movie itself. The original order
  // still names the drawing and cannot vouch for the new mix.
  const state = production().timeline;
  assert.ok(state?.status === "ready");
  await placeSelectedPerformance(fixture.store, { ...base, kind: "place-selected-performance",
    requestId: ulid(), performanceId: recordings[0]!.id, expectedTimelineRevision: state.timeline.revision,
    expectedTimelineHash: state.hash!, expectedSelectionHash: production().performanceReview.selectionHash,
    leadInSec: .625, timing: { postHandle: { kind: "tail", durationSec: 0 }, overflow: { mode: "forbid" } } });
  const revised = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  assert.ok(revised.ok);
  const decision = animaticDecision(production(), revised.range);
  assert.ok(decision.ok);
  const next = ulid();
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", sceneId,
    previousId: request.approvalId, expectedDigest: sha256(decision.snapshot), requestId: next });
  await fixture.reopen();
  const warning = () => filmReturnWarning(production(), revised.range.plan);
  assert.match(warning() ?? "", new RegExp("Sync needs review at Cut frame " + (revised.range.startFrame + 15)));
  const inspect = () => topviewReturnReview(production(), pass, "sh_12", fixture.store.getBundle().artifacts)!;
  const revisedReview = inspect();
  assert.equal(revisedReview.remake, null);
  assert.equal(revisedReview.retake, null);
  assert.equal(revisedReview.mapping, null);
  assert.deepEqual(revisedReview.decision.request, request);
  const passages = () => returnSyncIntervals(inspect(), production().returnSyncReviews);
  assert.deepEqual(passages().map(({ interval: i, latest }) => [i.approvalId, i.sceneStart, i.sourceIn, i.sourceEnd, latest]),
    [[next, 15, 15 + delay, 63 + delay, undefined], [next, 84, 84 + delay, 132 + delay, undefined]]);
  const decide = (interval: typeof original) => reviewReturnSync(fixture.store, { ...base, kind: "review-return-sync",
    requestId: ulid(), previousId: null, interval, decision: { kind: "matched" } });
  await assert.rejects(decide(intervals[0]!.interval), /changed/);
  await decide(passages()[0]!.interval);
  assert.match(warning() ?? "", new RegExp("Sync needs review at Cut frame " + (revised.range.startFrame + 84)));
  await decide(passages()[1]!.interval);
  await fixture.reopen();
  assert.equal(warning(), null);
  assert.deepEqual(production().returnSyncReviews?.map(row => row.decision.kind), ["offscreen", "offscreen", "matched", "matched"]);
  assert.match(filmReturnWarning(production(), plan) ?? "", /approved recording/);
  // Slowing the first shot leaves room for just half its source. Playing
  // it backwards shows the end first. Neither can use the raw movie player.
  const clipId = state.timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === ids[0])!.id;
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "commands", baseRevision: revised.range.plan.revision,
    sourceFingerprint: storyTimelineFingerprint(production()), commands: [delay
      ? { kind: "set-clip-reverse", clipId, reverse: true }
      : { kind: "set-clip-speed", clipId, speed: .5 }] });
  const retimed = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  assert.ok(retimed.ok);
  const changed = animaticDecision(production(), retimed.range);
  assert.ok(changed.ok);
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", sceneId,
    previousId: next, expectedDigest: sha256(changed.snapshot), requestId: ulid() });
  await fixture.reopen();
  const first = inspect().revisedSync?.windows[0];
  assert.deepEqual([first?.takeStart, first?.takeEnd, first?.plannedIn], delay ? [6, 78, 77] : [0, 36, 0]);
  assert.deepEqual(passages().map(item => item.interval.clipId), [ids[1]]);
  await decide(passages()[0]!.interval);
  assert.match(filmReturnWarning(production(), retimed.range.plan) ?? "", /forward at normal speed/);
  assert.equal(jobs.length, 1);
});

async function measureMasters({ store, base, recordings, blocks }: Awaited<ReturnType<typeof dialogue>>) {
  const lines = blocks.map(block => block.text);
  for (const [i, recording] of recordings.entries()) {
    const text = lines[i]!;
    await checkPerformanceWords(store, { ...base, kind: "check-performance-words", requestId: ulid(), measureTiming: true,
      performanceId: recording.id, expectedHash: sha256(recording.bytes), expectedTextHash: sha256(text) },
    { id: "test", version: "1", async transcribe() { throw new Error("Already checked"); },
      async transcribeWords() { return { text, seconds: 2, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "test" },
        words: text.split(" ").map((token, n) => ({ text: token, startSec: .25 + n * .25, endSec: .5 + n * .25, probability: .95 })) }; } });
  }
  return lines;
}

async function independentReturns(t: TestContext) {
  const fixture = await dialogue(t, { series: true });
  const { store, production, sceneId, cut, recordings, dir, base } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const lines = await measureMasters(fixture);
  const capture = () => {
    const result = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
    assert.ok(result.ok);
    return result.range;
  };
  for (const slot of cut.range.slots) {
    const { approval } = await quote([slot.clipId]);
    assert.equal((await service.run(approval)).kind, "queued");
  }
  for (const [i, input] of jobs.entries()) {
    const incoming = input.landing!.dir, movie = incoming + "/take.mp4";
    await mkdir(join(dir, incoming), { recursive: true });
    await writeFile(join(dir, movie), await lateReply(dir, recordings[i]!));
    const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
    const [take] = await fileCheckedMovie(store, job, 72);
    assert.ok(take);
    await checkSegmentWords(store, [take], [lines[i]!], 18, 0);
    const pair = returnPictureAndVoices(production(), store.getBundle().artifacts, take.id);
    assert.ok(pair);
    await applyReturnConform(store, { ...base, kind: "apply-return-conform", requestId: ulid(), sourceId: take.id,
      sound: "picture-and-take", groupId: pair.groupId, expectedDigest: pair.expectedDigest });
  }
  await fixture.reopen();
  return { fixture, capture, jobs };
}

it("reviews a changed final mix without losing checked dialogue or reopening an order (#3828)", { skip: !hasMediaTools }, async t => {
  const { fixture, capture, jobs } = await independentReturns(t);
  const { production, productionId, sceneId, base } = fixture;
  const artifacts = fixture.store.getBundle().artifacts;
  const original = production();
  const approval = latestAnimatic(original, sceneId)!;
  const final = () => {
    const result = finalSceneForReview(production(), artifacts, capture());
    assert.ok(result.ok, result.ok ? undefined : result.reason);
    return result;
  };
  const watch = (review: ReturnType<typeof final>) => reviewFinalScene(fixture.store, { ...base, kind: "review-final-scene",
    sceneId, requestId: ulid(), previousId: review.previousId, expectedDigest: review.digest });
  const evidence = () => filmReviewEvidence(production(), artifacts, final().plan);
  const step = () => episodeAnimaticProgress(production(), artifacts, "ep_2").rows.find(row => row.sceneId === sceneId)?.step;
  const first = final();
  await watch(first);
  assert.equal(final().reviewed, true);
  const state = production().timeline;
  assert.ok(state?.status === "ready");
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "commands", baseRevision: state.timeline.revision,
    sourceFingerprint: "", commands: [{ kind: "set-mix", mix: { duckingDb: -12, limiterCeilingDb: -2 } }] });
  await fixture.reopen();
  const next = final();
  assert.equal(next.reviewed, false);
  assert.notEqual(next.digest, first.digest);
  assert.deepEqual(next.plan.audio, first.plan.audio);
  assert.equal(next.plan.mix.duckingDb, -12);
  assert.equal(next.plan.mix.limiterCeilingDb, -2);
  assert.equal(evidence().draftReviewFrame, capture().startFrame);
  assert.equal(step(), "review");
  const checkChat = (status: string) => {
    const rows = animaticRows(fixture.store.getBundle(), productionId, sceneId);
    const scene = JSON.stringify(rows[0]!.value);
    assert.match(scene, /"status":"changed"/);
    assert.match(scene, /"changedMix":true/);
    assert.ok(scene.includes(`"finalReview":"${status}"`));
    assert.doesNotMatch(JSON.stringify(rows), /Check the take dialogue|editDigest/);
  };
  checkChat("needed");
  await assert.rejects(watch(first), /changed/);
  await watch(next);
  await fixture.reopen();
  assert.equal(final().reviewed, true);
  assert.equal(step(), "reviewed");
  assert.equal(evidence().finalReviewIds?.length, 1);
  checkChat("reviewed");
  assert.equal(approvedTakeRange(production(), artifacts, capture(), approval), null);
  assert.deepEqual(production().animaticApprovals, original.animaticApprovals);
  assert.deepEqual(production().takes, original.takes);
  assert.equal(jobs.length, 2);
  for (const fault of ["trim", "voice", "reading level", "approval"]) {
    const altered = structuredClone(production());
    assert.ok(altered.timeline?.status === "ready");
    const voice = altered.timeline.timeline.tracks.flatMap(track => track.clips)
      .find(clip => clip.source.kind === "performance" && clip.source.takeSound)!;
    assert.ok(voice.source.kind === "performance" && voice.source.takeSound);
    if (fault === "trim") altered.selections.sh_13!.trimInSec = 1;
    if (fault === "voice") voice.source.takeSound.offsetSec += 1 / 24;
    if (fault === "reading level") voice.gainDb = -6;
    if (fault === "approval") altered.animaticApprovals!.at(-1)!.requestId = ulid();
    const result = captureAnimaticRange(altered, artifacts, sceneId);
    assert.ok(!result.ok || !finalSceneForReview(altered, artifacts, result.range).ok, fault);
  }
});

it("rejects an earlier independent return without undoing the other picture or voice (#3827, #3828)", { skip: !hasMediaTools }, async t => {
  const { fixture, capture, jobs } = await independentReturns(t);
  const { production, productionId, cut } = fixture;
  const original = production(), placed = capture();
  const shotId = "sh_12", takeId = original.selections[shotId]!.acceptedTakeId!;
  const plan = returnRestoration(original, takeId, shotId);
  assert.ok(plan?.combined, "review the question without undoing the reply");
  assert.equal(plan.laterPlacements, 1);
  assert.equal(plan.laterMixEdits, 0);
  assert.deepEqual(plan.selections.map(item => item.shotId), [shotId]);
  assert.equal(plan.dialogue.length, 1);
  const replyId = original.selections.sh_13!.acceptedTakeId!;
  for (const fault of ["wrong clip", "changed trim", "missing order", "unrelated edit"]) {
    const film = structuredClone(original);
    assert.ok(film.timeline?.status === "ready");
    const reply = film.takes.find(item => item.id === replyId)!;
    const entry = film.timeline.timeline.history.undo.at(-1)!;
    assert.ok(entry.kind === "change");
    if (fault === "wrong clip") {
      const decision = TopviewDecisionSchema.parse(reply.params.topviewDecision);
      decision.request.pieces[0]!.clipId = cut.range.slots[0]!.clipId;
      reply.params.topviewDecision = decision;
    }
    if (fault === "changed trim") film.selections.sh_13!.trimInSec = 1;
    if (fault === "missing order") delete reply.params.topviewDecision;
    if (fault === "unrelated edit") entry.letterbox = { before: null, after: null };
    assert.equal(returnRestoration(film, replyId, "sh_13"), null, fault);
    assert.equal(returnRestoration(film, takeId, shotId), null, fault);
  }
  const citation = { sheet: "maren-kest", field: "appearance" as const, note: "The coat changed." };
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "undo", baseRevision: plan.baseRevision,
    restoreReturn: { takeId, shotId, timelineHash: plan.timelineHash, citation } });
  await fixture.reopen();
  const restored = capture();
  assert.deepEqual(restored.slots, [cut.range.slots[0], placed.slots[1]]);
  assert.deepEqual(restored.plan.audio, [cut.range.plan.audio[0], placed.plan.audio[1]]);
  assert.deepEqual(production().takes, original.takes);
  assert.equal(production().reviews.at(-1)?.decision, "reject");
  assert.ok(returnRestoration(production(), replyId, "sh_13")?.combined);
  await applyHumanTimelineCommand(fixture.store, productionId, { kind: "redo", baseRevision: plan.baseRevision + 1 });
  await fixture.reopen();
  assert.deepEqual(capture().slots, placed.slots);
  assert.deepEqual(capture().plan.audio, placed.plan.audio);
  assert.equal(production().reviews.length, original.reviews.length + 1);
  assert.equal(jobs.length, 2);
});

function fileCheckedMovie(store: WorldStore, job: Job, sampledFrames: number) {
  return fileDialogue(store, job, { actualMicroUsd: 200000, actualSource: "provider-reported" }, {
    analyzer: { analyze: async () => ({ ok: true, qc: { method: "adjacent-framemd5-v1", scope: "source-media",
      nominalFps: 24, effectiveFps: 24, status: "clean", duplicateFrames: 0, duplicateRatio: 0, sampledFrames, thresholdRatio: .8 } }) },
    countPeople: async (_w, _h, frames) => frames.map(() => ({ faces: 1, bodies: 1 })),
  });
}

function matchingLook(film: ProductionBundle, take: Take): TakeLookInput {
  return { key: takeLookKey(film, take)!, performance: { answer: "plays" }, presence: { answer: "throughout" },
    places: { answer: "as-placed" }, likeness: { answer: "matches" }, set: { answer: "holds" },
    light: { answer: "holds" }, camera: { answer: "as-written" } };
}

for (const order of ["picture first", "words first", "ordered tail", "unused tail",
  "local masters", "superseded", "reopened", "opted out", "failed look"] as const) {
  it("places only a fully checked live return once · " + order + " (#3827)", { skip: !hasMediaTools }, async t => {
    const delay = order === "ordered tail" ? 6 : 0;
    const tail = order === "unused tail" ? 6 : delay;
    const fixture = await dialogue(t, { series: true, replySec: 3 - tail / 24 });
    const { production, base, cut, recordings, dir, productionId } = fixture;
    const { service, jobs, quote } = await quotedDialogue(fixture);
    const ids = cut.range.slots.map(item => item.clipId);
    const { approval } = await quote(ids, order === "local masters" ? "local-master" : "checked-return-or-master");
    const initial = production();
    assert.equal((await service.run({ ...approval, ...(order !== "opted out" && { useCheckedReturn: true }) })).kind, "queued");
    const input = jobs[0]!, incoming = input.landing!.dir;
    const movie = incoming + "/take.mp4";
    const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: fixture.store.now(), landedFiles: [movie] } as Job;
    const permit = await service.prepare(job);
    await permit.revalidate();
    if (order === "superseded") assert.equal((await service.run((await quote(ids)).approval)).kind, "queued");
    await mkdir(join(dir, incoming), { recursive: true });
    await writeFile(join(dir, movie), await dialogueReturn(dir, recordings, 24, 3 + delay / 24, delay ? [750, 3750] : undefined));
    const [pass, ...segments] = await fileCheckedMovie(fixture.store, job, 144);
    assert.ok(pass && segments.length === 2);
    const lines = await measureMasters(fixture);
    if (order === "reopened") await fixture.reopen();
    const { store } = fixture;
    const looks = segments.map(take => matchingLook(production(), take));
    const assess = () => fileTakeLooks(store, productionId, looks, { by: "test", requestId: ulid() });
    const check = async () => {
      if (order === "words first" || tail) {
        await checkSegmentWords(store, segments, lines, 18 + delay, 90 + delay);
        for (const shot of segments) {
          const items = production().takeChecks![shot.id]!.items;
          assert.equal(items.find(item => item.id === "words")?.result, "pass");
          assert.equal(items.find(item => item.id === "unwritten-voice")?.result, "pass");
        }
        return;
      }
      for (const [i, take] of segments.entries()) {
        await recordTakeChecks(store, productionId, { schemaVersion: 1, kind: "after-take", ts: store.now(), takeId: take.id,
          shotId: take.coversShots[0]!, sourceHash: pass.mediaHash!, items: TAKE_CHECKS.map(id => ({ id, result: "pass", says: "fixture" })),
          skipped: [], returnSpeech: { startSec: i * 3, endSec: i * 3 + 3,
            words: lines[i]!.split(" ").map((text, n) => ({ text, startSec: .75 + n * .25, endSec: 1 + n * .25, probability: .95 })) } });
      }
    };
    await (order === "picture first" ? assess() : check());
    assert.deepEqual(production().selections, initial.selections);
    assert.equal(checkedWorkingReturn(production(), pass, store.getBundle()), "waiting");
    if (order === "failed look") looks[1]!.presence = { answer: "cannot-tell" };
    await (order === "picture first" ? check() : assess());
    assert.deepEqual(production().reviews, initial.reviews, "working footage has no human acceptance");
    assert.equal(production().finalSceneReviews?.length ?? 0, 0);
    if (order === "opted out") {
      // All the evidence without a live editing choice still grants nothing.
      const ready = checkedWorkingReturn(production(), pass, store.getBundle());
      assert.ok(ready && ready !== "waiting");
      for (const fault of ["missing counts", "entrance", "wrong word", "late cue", "weak check", "rejected", "trim", "changed order"]) {
        const copy = structuredClone(production()), shot = segments[1]!;
        const source: Take = copy.takes.find(item => item.id === pass.id)!;
        const strip = source.params.topviewPicture as ReturnPicture;
        const checks = copy.takeChecks![shot.id]!;
        if (fault === "missing counts") delete strip.people;
        if (fault === "entrance") strip.people!.counts.at(-1)!.faces++;
        if (fault === "wrong word") checks.returnSpeech!.words[0]!.text = "Other";
        if (fault === "late cue") checks.returnSpeech!.words[0]!.startSec += 1 / 24;
        if (fault === "weak check") checks.items[0]!.result = "fix";
        if (fault === "rejected") copy.reviews.push({ ts: store.now(), takeId: shot.id, decision: "reject", by: "user" });
        if (fault === "trim") copy.selections[shot.coversShots[0]!]!.trimInSec = .25;
        if (fault === "changed order") source.params.topviewScoreChanges = ["Generation prompt changed"];
        assert.equal(checkedWorkingReturn(copy, source, store.getBundle()), null, fault);
      }
    }
    if (order === "failed look") {
      looks[1]!.presence = { answer: "throughout" };
      await assess();
    }
    if (order !== "picture first" && order !== "words first" && order !== "local masters" && !tail) {
      assert.deepEqual(production().selections, initial.selections);
      assert.deepEqual(production().timeline, initial.timeline);
      return;
    }
    assert.deepEqual(segments.map(take => production().selections[take.coversShots[0]!]!.acceptedTakeId), segments.map(take => take.id));
    const placed = captureAnimaticRange(production(), store.getBundle().artifacts, fixture.sceneId);
    assert.ok(placed.ok);
    if (tail) {
      assert.deepEqual(placed.range.slots.map(s => s.sourceInSec * 24), [delay, 72 + delay]);
      assert.deepEqual(placed.range.plan.audio.filter(a => a.role === "dialogue").map(a => a.sourceInSec * 24), [12 + delay, 84 + delay]);
      assert.deepEqual(placed.range.slots.map(s => [s.startFrame, s.endFrame]), cut.range.slots.map(s => [s.startFrame, s.endFrame]));
      assert.equal(filmReturnWarning(production(), placed.range.plan, store.getBundle().artifacts), null);
    }
    if (order === "local masters") {
      assert.deepEqual(placed.range.plan.audio, cut.range.plan.audio);
      assert.match(filmReturnWarning(production(), placed.range.plan, store.getBundle().artifacts)!, /needs review/);
    } else {
      assert.equal(placed.range.plan.audio.filter(item => item.role === "dialogue" && item.path.endsWith("/take.mp4")).length, 2);
      const final = finalSceneForReview(production(), store.getBundle().artifacts, placed.range);
      assert.ok(final.ok && !final.reviewed, "working footage still needs final review");
    }
    const restore = returnRestoration(production(), segments[0]!.id, segments[0]!.coversShots[0]!)!;
    assert.ok(restore);
    await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: restore.baseRevision });
    await assess();
    assert.deepEqual(production().selections, initial.selections, "checking a second time cannot undo a rejection");
    if (tail) {
      const world = store.getBundle();
      const ready = checkedWorkingReturn(production(), pass, world);
      assert.ok(ready && ready !== "waiting", "the measured edit fits but the order has been consumed");
      for (const fault of ["uncertain", "different delay", "changed ending", "short segment"]) {
        const copy = structuredClone(production());
        const reply = segments[1]!;
        const speech = copy.takeChecks![reply.id]!.returnSpeech!;
        if (fault === "uncertain") speech.words[0]!.probability = .49;
        if (fault === "different delay") {
          for (const word of speech.words) { word.startSec -= 1 / 24; word.endSec -= 1 / 24; }
        }
        if (fault === "changed ending") speech.words.at(-1)!.endSec -= 1 / 24;
        if (fault === "short segment") copy.takes.find(item => item.id === reply.id)!.segment!.outSec -= 1 / 24;
        assert.equal(checkedWorkingReturn(copy, pass, world), null, fault);
      }
    }
    await fixture.reopen();
    assert.deepEqual(production().selections, initial.selections);
    assert.equal(jobs.length, 1);
    assert.equal(base.worldId, fixture.store.worldId);
  });
}

for (const tail of [0, 6]) it(tail ? "uses the ordered tail for a checked reply without changing the preceding drawing (#3827)"
  : "keeps spare frames outside the ordered tail for manual review (#3827)", { skip: !hasMediaTools }, async t => {
  const fixture = await dialogue(t, { series: true, replySec: 3 - tail / 24 });
  const { store, production, productionId, sceneId, cut, recordings, dir } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const slot = cut.range.slots[1]!;
  const { approval, request } = await quote([slot.clipId]);
  assert.equal(request.tailFrames, tail);
  assert.equal((await service.run({ ...approval, useCheckedReturn: true })).kind, "queued");
  const input = jobs[0]!, incoming = input.landing!.dir, movie = incoming + "/take.mp4";
  const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
  await (await service.prepare(job)).revalidate();
  await mkdir(join(dir, incoming), { recursive: true });
  const frames = request.durationFrames + 6;
  await writeFile(join(dir, movie), await lateReply(dir, recordings[1]!, frames / 24));
  const [take] = await fileCheckedMovie(store, job, frames);
  assert.ok(take);
  const lines = await measureMasters(fixture);
  const initial = production();
  await fileTakeLooks(store, productionId, [matchingLook(initial, take)], { by: "test", requestId: ulid() });
  await checkSegmentWords(store, [take], [lines[1]!], 24, 0);
  if (!tail) {
    assert.deepEqual(production().selections, initial.selections);
    assert.deepEqual(production().timeline, initial.timeline);
    assert.equal(returnPictureAndVoices(production(), store.getBundle().artifacts, take.id)?.shift, 6);
    assert.equal(checkedWorkingReturn(production(), take, store.getBundle()), null);
    return;
  }
  const placed = captureAnimaticRange(production(), store.getBundle().artifacts, sceneId);
  assert.ok(placed.ok);
  assert.deepEqual(placed.range.slots[0], cut.range.slots[0]);
  assert.equal(placed.range.slots[1]!.sourceInSec * 24, 6);
  assert.equal(placed.range.slots[1]!.startFrame, slot.startFrame);
  assert.equal(placed.range.slots[1]!.endFrame, slot.endFrame);
  assert.deepEqual(production().reviews, initial.reviews);
  assert.equal(filmReturnWarning(production(), placed.range.plan, store.getBundle().artifacts), null);
  assert.ok(placed.range.plan.revision !== null);
  await applyHumanTimelineCommand(store, productionId, { kind: "undo", baseRevision: placed.range.plan.revision });
  assert.deepEqual(production().selections, initial.selections);
  assert.equal(jobs.length, 1);
});

it("fits one late reply under its master and requires a new review on the trimmed frames (#3828)", { skip: !hasMediaTools }, async t => {
  const fixture = await dialogue(t, { series: true, replySec: 2.75 });
  const { store, production, base, sceneId, cut, recordings, dir } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const slot = cut.range.slots[1]!;
  const { approval, request } = await quote([slot.clipId]);
  assert.deepEqual([request.durationFrames, request.tailFrames], [66, 6]);
  assert.equal((await service.run(approval)).kind, "queued");
  const input = jobs[0]!, incoming = input.landing!.dir;
  await mkdir(join(dir, incoming), { recursive: true });
  const movie = incoming + "/take.mp4";
  await writeFile(join(dir, movie), await lateReply(dir, recordings[1]!));
  const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
  const [take, ...segments] = await fileDialogue(store, job, { actualMicroUsd: 200000, actualSource: "provider-reported" });
  assert.ok(take && !segments.length);
  const { artifacts } = store.getBundle();
  const review = (film = production()) => topviewReturnReview(film, take, slot.shotId, artifacts)!;
  const lines = await measureMasters(fixture);
  await checkSegmentWords(store, [take], [lines[1]!], 24, 0, true);
  assert.equal(production().takeChecks![take.id]!.items.find(item => item.id === "words")?.result, "pass");
  assert.deepEqual(review().cuts, []);
  const alternative = returnPictureAndVoices(production(), artifacts, take.id);
  assert.equal(alternative?.groupId, "dialogue-pause", "the actor finished two frames early");
  assert.equal(alternative.shift, 6);
  assert.deepEqual(alternative.checked.pauses[0]?.changes, [
    { side: "before", master: 36, words: 36 },
    { side: "after", sceneEdge: true, master: 24, words: 26 },
  ]);
  await assert.rejects(applyReturnConform(store, { ...base, kind: "apply-return-conform", requestId: ulid(),
    sourceId: take.id, groupId: "dialogue", sound: "picture-and-take", expectedDigest: alternative.expectedDigest }), /Compare/);
  const original = returnSyncIntervals(review())[0]!.interval;
  const change = returnPictureChange(production(), review(), slot.clipId, 6);
  assert.ok(change?.shiftedMaster, "the first word still identifies the picture start");
  assert.equal(returnPictureChange(production(), review(), slot.clipId, 5), null);
  for (const fault of ["uncertain", "short", "trim"]) {
    const copy = structuredClone(production());
    const first = copy.takeChecks![take.id]!.returnSpeech!.words[0]!;
    if (fault === "uncertain") first.probability = .49;
    if (fault === "short") first.startSec += 1 / 24;
    if (fault === "trim") copy.selections[slot.shotId]!.trimInSec = 1 / 24;
    assert.equal(returnPictureChange(copy, review(copy), slot.clipId, fault === "short" ? 7 : 6), null, fault);
  }
  await applyReturnConform(store, { ...base, kind: "apply-return-conform", requestId: ulid(), sourceId: take.id,
    groupId: slot.clipId, sourceInFrame: 6, expectedDigest: change.expectedDigest });
  await fixture.reopen();
  const placed = captureAnimaticRange(production(), artifacts, sceneId);
  assert.ok(placed.ok);
  assert.deepEqual(placed.range.slots.map(s => s.sourceInSec * 24), [0, 6]);
  assert.deepEqual(placed.range.plan.audio, cut.range.plan.audio);
  assert.equal(review().conform?.sourceIn, 6);
  const { interval } = returnSyncIntervals(review())[0]!;
  assert.deepEqual([interval.sceneStart, interval.sourceIn, interval.sourceEnd], [84, 18, 66]);
  const decide = (passage: typeof interval) => reviewReturnSync(fixture.store, { ...base, kind: "review-return-sync",
    requestId: ulid(), previousId: null, interval: passage, decision: { kind: "offscreen" } });
  await assert.rejects(decide(original), /changed/);
  assert.match(filmReturnWarning(production(), placed.range.plan, artifacts)!, /Sync needs review/);
  await decide(interval);
  assert.equal(filmReturnWarning(production(), placed.range.plan, artifacts), null);
  const undo = returnRestoration(production(), take.id, slot.shotId);
  assert.ok(undo);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "undo", baseRevision: undo.baseRevision,
    restoreReturn: { takeId: take.id, shotId: slot.shotId, timelineHash: undo.timelineHash } });
  const restored = captureAnimaticRange(production(), artifacts, sceneId);
  assert.ok(restored.ok);
  assert.deepEqual(restored.range.plan, { ...cut.range.plan, revision: change.baseRevision + 2 });
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "redo", baseRevision: restored.range.plan.revision });
  await fixture.reopen();
  const redone = captureAnimaticRange(production(), artifacts, sceneId);
  assert.ok(redone.ok);
  assert.deepEqual(redone.range.slots, placed.range.slots);
  assert.equal(filmReturnWarning(production(), redone.range.plan, artifacts), null);
  assert.equal(production().takes.find(item => item.id === take.id)?.cost.actualMicroUsd, 200000);
});

for (const replyTiming of ["aligned", "short", "early"]) it(replyTiming === "early"
  ? "reviews an early reply after aligning a late picture cut and question (#3827)"
  : replyTiming === "short" ? "reviews a shorter reply after aligning two late readings and their cut (#3827)"
    : "aligns two late readings and their cut inside the measured tail (#3827)", { skip: !hasMediaTools }, async t => {
  const early = replyTiming === "early";
  const fixture = await dialogue(t, { series: true, replySec: 2.75 });
  const { store, production, base, sceneId, cut, recordings, dir } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const { approval, request } = await quote(cut.range.slots.map(item => item.clipId));
  assert.deepEqual([request.durationFrames, request.tailFrames], [138, 6]);
  assert.equal((await service.run(approval)).kind, "queued");
  const input = jobs[0]!, incoming = input.landing!.dir;
  await mkdir(join(dir, incoming), { recursive: true });
  const movie = incoming + "/take.mp4";
  await writeFile(join(dir, movie), await dialogueReturn(dir, recordings, 24, 3.25, [750, early ? 3625 : 3750]));
  const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
  const [pass, ...segments] = await fileDialogue(store, job, { actualMicroUsd: 200000, actualSource: "provider-reported" });
  const reply = segments[1];
  assert.ok(pass && reply);
  const review = () => topviewReturnReview(production(), pass, "sh_13", fixture.store.getBundle().artifacts)!;
  assert.deepEqual(review().cuts, [78]);
  const lines = await measureMasters(fixture);
  await checkSegmentWords(store, segments, lines, 24, early ? 93 : 96, replyTiming === "short");
  assert.equal(returnDialogueAudition(review())?.sourceIn, 6);
  const muted = (film: ReturnType<typeof production>) => returnPictureChange(film,
    topviewReturnReview(film, pass, "sh_13", store.getBundle().artifacts)!, request.pieces[0]!.clipId);
  assert.equal(muted(production())?.proposal.sourceIn, 6);
  const old = structuredClone(production());
  old.takes.find(take => take.id === reply.id)!.segment!.outSec = 138 / 24;
  assert.equal(returnPictureAndVoices(old, store.getBundle().artifacts, pass.id), null, "respect earlier filed ends");
  assert.equal(muted(old), null, "do not extend earlier filings for the fallback");
  for (const change of ["uncertain", "outside the recording"] as const) {
    const changed = structuredClone(production());
    const words = changed.takeChecks![reply.id]!.returnSpeech!.words;
    if (change === "uncertain") words.at(-1)!.probability = .49;
    else words[0]!.startSec -= 7 / 24;
    assert.equal(returnPictureAndVoices(changed, store.getBundle().artifacts, pass.id), null, change);
    assert.equal(muted(changed)?.proposal.sourceIn, 6, "the muted picture can still use the masters");
  }
  const pair = returnPictureAndVoices(production(), store.getBundle().artifacts, pass.id);
  assert.ok(pair);
  assert.deepEqual(pair.proposal.slots.map(s => [s.sceneStart, s.takeStart, s.takeEnd]), [[0, 6, 78], [72, 78, 144]]);
  if (replyTiming !== "aligned") {
    assert.equal(pair.groupId, "dialogue-pause");
    assert.equal(pair.checked.pauses.length, 1);
    const pause = pair.checked.pauses[0]!;
    assert.equal(pause.clipId, request.pieces[1]!.clipId);
    assert.equal(pause.approvedFrame, cut.range.startFrame + 90);
    assert.equal(pause.workingFrame, cut.range.startFrame + (early ? 87 : 90));
    assert.equal(pause.shift, early ? -3 : 0);
    assert.deepEqual(pause.lastWord, early ? undefined : { approved: cut.range.startFrame + 113, working: cut.range.startFrame + 111 });
    assert.deepEqual(pause.changes, early ? [
      { side: "before", master: 36, words: 33 },
      { side: "after", sceneEdge: true, master: 24, words: 27 },
    ] : [{ side: "after", sceneEdge: true, master: 24, words: 26 }]);
    const revised = structuredClone(production());
    revised.takeChecks![reply.id]!.returnSpeech!.words.at(-1)!.endSec += 1 / 24;
    const next = returnPictureAndVoices(revised, store.getBundle().artifacts, pass.id);
    assert.equal(next?.groupId, "dialogue-pause");
    assert.notEqual(next.expectedDigest, pair.expectedDigest, "another ending needs its own decision");
    await assert.rejects(applyReturnConform(store, { ...base, kind: "apply-return-conform", sourceId: pass.id,
      requestId: ulid(), groupId: "dialogue", sound: "picture-and-take", expectedDigest: pair.expectedDigest }), /Compare/);
  } else assert.deepEqual(pair.checked.pauses, []);
  await applyReturnConform(store, { ...base, kind: "apply-return-conform", sourceId: pass.id, requestId: ulid(),
    groupId: pair.groupId, sound: "picture-and-take", expectedDigest: pair.expectedDigest });
  await fixture.reopen();
  const placed = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!placed.ok) throw new Error(placed.reason);
  assert.deepEqual(placed.range.slots.map(s => s.sourceInSec * 24), [6, 78]);
  assert.deepEqual(placed.range.plan.audio.filter(a => a.role === "dialogue").map(a => a.sourceInSec * 24), [18, 90]);
  const { artifacts } = fixture.store.getBundle();
  assert.equal(filmReturnWarning(production(), placed.range.plan, artifacts), null);
  assert.equal(review().conform?.sourceIn, 6);
  const undo = returnRestoration(production(), reply.id, "sh_13");
  assert.ok(undo?.combined);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "undo", baseRevision: undo.baseRevision,
    restoreReturn: { takeId: reply.id, shotId: "sh_13", timelineHash: undo.timelineHash } });
  const restored = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  assert.ok(restored.ok);
  assert.deepEqual(restored.range.plan, { ...cut.range.plan, revision: pair.baseRevision + 2 });
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "redo", baseRevision: restored.range.plan.revision });
  for (const sound of ["master", "take"] as const) {
    const choice = returnVoiceChange(production(), artifacts, pass.id);
    assert.ok(choice && choice.sound === sound);
    await applyReturnConform(fixture.store, { ...base, kind: "apply-return-conform", requestId: ulid(), sourceId: pass.id,
      groupId: choice.groupId, sound, expectedDigest: choice.expectedDigest });
    const switched = captureAnimaticRange(production(), artifacts, sceneId);
    assert.ok(switched.ok);
    assert.deepEqual(switched.range.slots, placed.range.slots);
    assert.deepEqual(switched.range.plan.audio, sound === "master" ? cut.range.plan.audio : placed.range.plan.audio);
    assert.ok(returnRestoration(production(), reply.id, "sh_13")?.combined);
  }
});

for (const [firstCut, finalCut, delay] of [
  [75, 144, 6], [69, 144, 6], [69, 144, 3], [69, 144, 0], [72, 138, 0], [72, 138, 3], [69, 141, 6],
  [69, 138, 3], [72, 135, 3], [72, 135, 0],
] as const) it(
  `keeps both readings on cue across cuts at ${firstCut} and ${finalCut} with voices ${delay} frames late in Episode 2 scene 5 (#3827)`,
  { skip: !hasMediaTools }, async t => {
  const fixture = await dialogue(t, { series: true, insert: true, replySec: 2.75 });
  const { store, production, base, sceneId, cut, recordings, dir } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const { approval, request } = await quote(cut.range.slots.map(item => item.clipId));
  assert.deepEqual([request.durationFrames, request.tailFrames], [210, 6]);
  assert.equal((await service.run(approval)).kind, "queued");
  const input = jobs[0]!, incoming = input.landing!.dir;
  await mkdir(join(dir, incoming), { recursive: true });
  const movie = incoming + "/take.mp4";
  const ms = delay * 1000 / 24;
  await writeFile(join(dir, movie), await dialogueReturn(dir, recordings, 24, firstCut / 24, [500 + ms, 3500 + ms], finalCut / 24));
  const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
  const [pass, ...segments] = await fileDialogue(store, job, { actualMicroUsd: 200000, actualSource: "provider-reported" });
  assert.ok(pass && segments.length === 3);
  const review = () => topviewReturnReview(production(), pass, "sh_13", fixture.store.getBundle().artifacts)!;
  assert.deepEqual(review().cuts, [firstCut, finalCut]);
  await checkSegmentWords(store, segments, await measureMasters(fixture), 18 + delay, 90 + delay);
  assert.equal(segments[2]!.segment!.outSec * 24, 216);
  const before = structuredClone(production());
  const { artifacts } = store.getBundle();
  assert.equal(returnDialogueAudition(review())?.sourceIn, delay);
  const pair = returnPictureAndVoices(production(), artifacts, pass.id);
  assert.ok(pair);
  assert.deepEqual(pair.checked.pauses, []);
  const workingCut = firstCut - delay, lastCut = finalCut - delay;
  assert.deepEqual(pair.proposal.moves.map(move => [move.approvedStart, move.sceneStart]),
    [[72, workingCut], [138, lastCut]].filter(([from, to]) => from !== to));
  if (pair.proposal.moves.length) assert.equal(checkedWorkingReturn(production(), pass, store.getBundle()), null);
  assert.deepEqual(returnPictureChange(production(), review(), pair.proposal.id)?.proposal, pair.proposal);
  const shorter = structuredClone(before);
  shorter.takeChecks![segments[1]!.id]!.returnSpeech!.words.at(-1)!.endSec -= 2 / 24;
  const changed = returnPictureAndVoices(shorter, artifacts, pass.id);
  assert.equal(changed?.groupId, "dialogue-pause");
  assert.deepEqual(changed.checked.pauses[0]?.changes, [{ side: "after", sceneEdge: true, master: 96, words: 98 }]);
  assert.notEqual(changed.expectedDigest, pair.expectedDigest);
  const prior = structuredClone(before);
  prior.takes.find(take => take.id === segments[2]!.id)!.segment!.outSec = 210 / 24;
  if (delay) assert.equal(returnPictureAndVoices(prior, artifacts, pass.id), null, "never borrow unfiled tail frames");
  await applyReturnConform(store, { ...base, kind: "apply-return-conform", sourceId: pass.id, requestId: ulid(),
    groupId: pair.groupId, sound: "picture-and-take", expectedDigest: pair.expectedDigest });
  await fixture.reopen();
  const placed = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!placed.ok) throw new Error(placed.reason);
  const start = cut.range.startFrame;
  assert.deepEqual(placed.range.slots.map(s => [s.startFrame - start, s.endFrame - start, s.sourceInSec * 24]),
    [[0, workingCut, delay], [workingCut, lastCut, firstCut], [lastCut, 210, finalCut]]);
  assert.deepEqual(placed.range.plan.audio.filter(a => a.role === "dialogue").map(a => a.sourceInSec * 24), [12 + delay, 84 + delay]);
  assert.equal(returnDialogueAudition(review())?.sourceIn, delay);
  if (delay === 6 && finalCut === 144) {
    // Rechecking the words cannot rewrite an older camera-aligned edit.
    const older = structuredClone(production());
    for (const segment of segments) for (const word of older.takeChecks![segment.id]!.returnSpeech!.words) {
      word.startSec -= 3 / 24;
      word.endSec -= 3 / 24;
    }
    assert.equal(placedReturnConform(older, pass, request, start)?.sourceIn, 6);
  }
  assert.equal(filmReturnWarning(production(), placed.range.plan, artifacts), null);
  assert.deepEqual(production().animaticApprovals, before.animaticApprovals);
  const reply = segments[1]!;
  const undo = returnRestoration(production(), reply.id, "sh_13");
  assert.ok(undo?.combined);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "undo", baseRevision: undo.baseRevision,
    restoreReturn: { takeId: reply.id, shotId: "sh_13", timelineHash: undo.timelineHash } });
  const restored = captureAnimaticRange(production(), artifacts, sceneId);
  assert.ok(restored.ok);
  assert.deepEqual(restored.range.plan, { ...cut.range.plan, revision: pair.baseRevision + 2 });
  assert.deepEqual(production().selections, before.selections);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "redo", baseRevision: restored.range.plan.revision });
  assert.equal(production().takes.find(item => item.id === pass.id)?.cost.actualMicroUsd, 200000);
  assert.equal(jobs.length, 1);
  await checkThreeShotExport(fixture.store, review(), start, placed.range.plan, delay, 210);
});

it("keeps dialogue between two moved cuts in Episode 2 scene 5 (#3827)", { skip: !hasMediaTools }, async t => {
  const fixture = await dialogue(t, { series: true, insert: true });
  const { store, production, base, sceneId, cut, recordings, dir } = fixture;
  const { jobs, service, quote } = await quotedDialogue(fixture);
  const { approval } = await quote(cut.range.slots.map(item => item.clipId));
  assert.equal((await service.run(approval)).kind, "queued");
  const input = jobs[0]!, incoming = input.landing!.dir;
  await mkdir(join(dir, incoming), { recursive: true });
  const movie = incoming + "/take.mp4";
  await writeFile(join(dir, movie), await dialogueReturn(dir, recordings, 24, 2.75, undefined, 6.25));
  const job = { ...input, id: "jb_" + ulid(), status: "succeeded", createdAt: store.now(), landedFiles: [movie] } as Job;
  const [pass, ...segments] = await fileDialogue(store, job, { actualMicroUsd: 200000, actualSource: "provider-reported" });
  const reply = segments[1];
  assert.ok(pass && reply);
  const review = () => topviewReturnReview(production(), pass, "sh_13", fixture.store.getBundle().artifacts)!;
  assert.deepEqual(review().cuts, [66, 150]);
  const lines = await measureMasters(fixture);
  await checkSegmentWords(store, segments, lines, 18, 90);
  const together = returnPictureAndVoices(production(), store.getBundle().artifacts, pass.id);
  assert.ok(together, JSON.stringify(review().dialogue));
  assert.deepEqual(together.checked.pauses, []);
  await applyReturnConform(store, { ...base, kind: "apply-return-conform", sourceId: pass.id, requestId: ulid(),
    groupId: together.groupId, sound: "picture-and-take", expectedDigest: together.expectedDigest });
  const combined = returnRestoration(production(), reply.id, "sh_13");
  assert.ok(combined?.combined && combined.dialogue.length === 2);
  await applyHumanTimelineCommand(store, base.productionId, { kind: "undo", baseRevision: together.baseRevision + 1,
    restoreReturn: { takeId: reply.id, shotId: "sh_13", timelineHash: combined.timelineHash } });
  const change = returnPictureChange(production(), review(), cut.range.slots[0]!.clipId);
  assert.ok(change, JSON.stringify(review().findings));
  assert.deepEqual(change.proposal.moves.map(move => [move.approvedStart, move.sceneStart]), [[72, 66], [144, 150]]);
  const before = structuredClone(production());
  const start = cut.range.startFrame;
  const command = { ...base, kind: "apply-return-conform", sourceId: pass.id, requestId: ulid(),
    groupId: change.groupId, expectedDigest: change.expectedDigest } satisfies ClientMessage;
  await applyReturnConform(store, command);
  await fixture.reopen();
  const placed = captureAnimaticRange(production(), fixture.store.getBundle().artifacts, sceneId);
  if (!placed.ok) throw new Error(placed.reason);
  assert.deepEqual(placed.range.slots.map(s => [s.startFrame - start, s.endFrame - start]), [[0, 66], [66, 150], [150, 216]]);
  assert.deepEqual(placed.range.plan.audio, cut.range.plan.audio);
  assert.deepEqual(returnSyncIntervals(review()).map(({ interval }) => [interval.sourceIn, interval.sourceEnd]), [[12, 60], [84, 132]]);
  assert.deepEqual(production().animaticApprovals, before.animaticApprovals);
  await assert.rejects(applyReturnConform(fixture.store, { ...command, requestId: ulid() }), /changed/);
  const undo = returnRestoration(production(), reply.id, "sh_13");
  assert.ok(undo);
  const state = production().timeline;
  assert.ok(state?.status === "ready" && before.timeline?.status === "ready");
  assert.equal(state.timeline.revision, before.timeline.timeline.revision + 1);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "undo", baseRevision: state.timeline.revision,
    restoreReturn: { takeId: reply.id, shotId: "sh_13", timelineHash: undo.timelineHash } });
  await fixture.reopen();
  const restored = production().timeline;
  assert.ok(restored?.status === "ready");
  assert.deepEqual(restored.timeline.tracks, before.timeline.timeline.tracks);
  assert.deepEqual(production().selections, before.selections);
  await applyHumanTimelineCommand(fixture.store, base.productionId, { kind: "redo", baseRevision: restored.timeline.revision });
  await fixture.reopen();
  const redone = production().timeline;
  assert.ok(redone?.status === "ready");
  assert.deepEqual(redone.timeline.tracks, state.timeline.tracks);
  assert.equal(production().takes.find(item => item.id === pass.id)?.cost.actualMicroUsd, 200000);
  assert.equal(jobs.length, 1);
  await checkThreeShotExport(fixture.store, review(), start, placed.range.plan);
});

it("requires a fresh quote and approval for each half of an equally priced shot group (#3824, #3826)", async t => {
  const fixture = await dialogue(t);
  const { store, production, sceneId, cut, recordings } = fixture;
  const orders = await quotedDialogue(fixture);
  const { service, quote, jobs, approvalId } = orders;
  const saved = structuredClone(production().selections);
  const group = await quote(cut.range.slots.map(slot => slot.clipId));
  const before = await readAudioRights(store);
  const halves = [];
  for (const [i, slot] of cut.range.slots.entries()) {
    const half = await quote([slot.clipId]);
    assert.equal(half.approval.budgetMicros, group.approval.budgetMicros);
    assert.notEqual(half.approval.digest, group.approval.digest);
    assert.deepEqual(half.request.inputAudios.map(a => a.digest), [sha256(recordings[i]!.bytes)]);
    assert.deepEqual(half.request.pieces.map(p => [p.startFrame, p.takeStart]), [[slot.startFrame, 0]]);
    const refused = await service.run({ ...half.approval, requestId: ulid(), quoteId: group.approval.quoteId });
    assert.ok(refused.kind === "refused" && /fresh Topview price/.test(refused.reason));
    halves.push(half);
  }
  assert.equal(orders.prices, 3);
  assert.equal(jobs.length, 0);
  assert.deepEqual(await readAudioRights(store), before);
  for (const half of halves) assert.equal((await service.run(half.approval)).kind, "queued");
  assert.equal(orders.prices, 5);
  assert.deepEqual(jobs.map(job => TopviewDecisionSchema.parse(job.params.topviewDecision).request), halves.map(h => h.request));
  assert.deepEqual(production().selections, saved);
  assert.equal(latestAnimatic(production(), sceneId)?.requestId, approvalId);
});

it("checks both voice guides before pricing and binds the reviewed rights through dispatch (#3826)", async t => {
  const fixture = await dialogue(t, { sharedAction: true, acrossCuts: true });
  const { production, base, sceneId, cut, dir, recordings, blocks } = fixture;
  const decision = animaticDecision(production(), cut.range);
  if (!decision.ok) throw new Error(decision.reason);
  await approveAnimatic(fixture.store, { ...base, kind: "approve-animatic", requestId: ulid(), sceneId,
    previousId: null, expectedDigest: sha256(decision.snapshot) });
  await fixture.reopen();
  const { store } = fixture;
  const inspection = { ...base, kind: "inspect-take-score", requestId: ulid(), sceneId, resolution: 720,
    sound: "checked-return-or-master", approvalId: latestAnimatic(production(), sceneId)!.requestId,
    clipIds: cut.range.slots.map(slot => slot.clipId) } satisfies ClientMessage;
  const plan = await inspectTakeScore(store, inspection);
  if (!plan.ok) throw new Error(plan.reason);
  const { request, digest } = plan;
  assert.match(request.prompt, /Shot 12[\s\S]*Action 1\. A flare descends\.[\s\S]*Shot 13[\s\S]*Continue action 1 from shot 12/);
  assert.deepEqual(request.dialogueCues?.map(cue => [cue.text, cue.performanceId, cue.startFrame, cue.endFrame, cue.wholeReading]),
    blocks.map((block, i) => [block.text, recordings[i]!.id, (i * 3 + .5) * request.frameRate, (i * 3 + 2.5) * request.frameRate, true]));
  assert.deepEqual(request.inputAudios.map(item => item.digest), recordings.map(item => sha256(item.bytes)));
  assert.deepEqual(request.dialogueCues?.map(cue => cue.guide?.name), ["Audio1", "Audio2"]);
  assert.match(request.prompt, /\[0\.500–2\.500s\].*<<<Audio1>>>/);
  assert.match(request.prompt, /\[3\.500–5\.500s\].*<<<Audio2>>>/);
  assert.deepEqual(request.inputImages[1]!.bindings.map(binding => [binding.role, binding.shotId]),
    [["composition", "sh_13"], ["face", "sh_12"]]);
  const lamp = store.getBundle().props.find(item => item.name === "Lamp")!;
  const propStates = lamp.states.map(state => ({ propId: lamp.id, stateId: state.id, referenceId: state.reference!.id,
    resolutionSource: "shot", overrideSource: null }));
  const images = request.inputImages.filter(image => image.bindings.some(binding => binding.role === "prop"));
  assert.equal(images.length, 1);
  assert.deepEqual(images[0]!.bindings.map(b => [b.shotId, b.propState]), [["sh_12", propStates[0]], ["sh_13", propStates[1]]]);
  assert.match(request.prompt, /speaks off screen/);

  await t.test("measures only the matching masters without changing the approved Score (#3827)", async () => {
    for (const [i, recording] of recordings.entries()) {
      const text = blocks[i]!.text;
      const measure = { ...base, kind: "check-performance-words", requestId: ulid(), measureTiming: true,
        performanceId: recording.id, expectedHash: sha256(recording.bytes), expectedTextHash: sha256(text) } satisfies ClientMessage;
      let calls = 0;
      const local = { id: "test", version: "1", async transcribe() { throw new Error("No new transcript"); },
        async transcribeWords(bytes: Uint8Array) {
          assert.equal(sha256(bytes), measure.expectedHash);
          calls++;
          return { text, seconds: 2, engine: { id: MEASURED_WORD_TIMING_ENGINE, version: "1", model: "test" },
            words: text.split(" ").map((token, n) => ({ text: token, startSec: .25 + n * .25,
              endSec: .5 + n * .25, probability: calls === 1 ? .3 : .95 })) };
        } };
      await assert.rejects(checkPerformanceWords(store, measure, local), /confidently/);
      assert.equal(production().performanceWordChecks?.length ?? 0, i);
      await checkPerformanceWords(store, measure, local);
      await checkPerformanceWords(store, measure, local);
      assert.equal(calls, 2);
      const saved = production().performanceWordChecks![i]!;
      assert.deepEqual(saved.speech?.wordStartsSec, text.split(" ").map((_, n) => .25 + n * .25));
      const old = structuredClone(saved);
      delete old.speech!.wordStartsSec;
      assert.deepEqual(PerformanceWordCheckSchema.parse(old), old);
      for (const starts of [[0, .5], [.25, .25], [.25, .75, .5], [.25, 2]]) {
        assert.ok(!PerformanceWordCheckSchema.safeParse({ ...saved, speech: { ...saved.speech, wordStartsSec: starts } }).success);
      }
      await assert.rejects(checkPerformanceWords(store, { ...measure, requestId: ulid() }, local), /unmeasured/);
    }
    const measured = animaticDecision(production(), cut.range);
    assert.ok(measured.ok && measured.readings.length === 2 && measured.readings.every(item => item.measured));
    const [ask, reply] = measured.readings.map(item => item.measured);
    const fps = request.frameRate, start = cut.range.startFrame;
    assert.equal(ask?.startFrame, start + Math.floor(.75 * fps));
    assert.equal(ask?.endFrame, start + Math.ceil(2.25 * fps));
    assert.equal(reply?.pauseFrames, Math.floor(3.75 * fps) - Math.ceil(2.25 * fps));
    const earlier = { ...cut.range, plan: { ...cut.range.plan,
      audio: cut.range.plan.audio.map(cue => cue.startSec === 3.5 ? { ...cue, startSec: 1, endSec: 3 } : cue) } };
    const overlap = animaticDecision(production(), earlier);
    assert.ok(overlap.ok);
    assert.equal(overlap.readings[1]?.measured?.pauseFrames, undefined, "overlapping voices have no pause");
    assert.equal(overlap.readings[1]?.measured?.startFrame, start + Math.floor(1.25 * fps));
    const chat = (film: ReturnType<typeof production>) => animaticRows({ ...store.getBundle(), productions: [film] },
      film.meta.id, sceneId).filter(row => row.key.startsWith("speech-trim:")).map(row => row.value);
    assert.deepEqual(chat(production()), []);
    const shorter = structuredClone(production());
    assert.ok(shorter.timeline?.status === "ready");
    const line = shorter.timeline.timeline.tracks.flatMap(track => track.clips).find(clip =>
      clip.source.kind === "performance" && clip.source.performanceId === recordings[0]!.id);
    assert.ok(line?.source.kind === "performance");
    line.sourceInFrames = fps / 2;
    line.durationFrames = fps;
    line.source.timing.sourceRange = { inSec: .5, outSec: 1.5 };
    const [trim] = chat(shorter);
    assert.deepEqual(trim, { kind: "speech-trim", performanceId: recordings[0]!.id,
      cutFrames: [start + fps / 2, start + 1.5 * fps - 1],
      reason: `“${blocks[0]!.text}” · Speech extends past both ends of this cue. Extend the cue or choose another reading before final review.` });
    assert.deepEqual(chat(production()), []);
    assert.equal(measured.snapshot, decision.snapshot);
    assert.deepEqual(await inspectTakeScore(store, inspection), plan);
  });

  let prices = 0, submissions = 0;
  let withdraw = false;
  const terminals: Job[] = [];
  const returned = hasMediaTools ? await dialogueReturn(dir, recordings, request.frameRate)
    : Uint8Array.from(["ftyp", "moov", "mdat"].flatMap(name => [0, 0, 0, 8, ...Buffer.from(name)]));
  const ledger: LedgerEntry[] = [];
  const previous = structuredClone(production());
  let filed: Take[] = [];
  let filingError: unknown;
  const key = async () => "account:test";
  const service = new TopviewTakes({ store: () => store, key,
    pricing: () => async () => {
      prices++;
      return { account: sha256("account"), payableMicros: 3000000, listMicros: 3000000, balanceMicros: 5000000 };
    },
    enqueue: (input: EnqueueInput): Promise<Job> => queue.enqueue(input) });
  const queue = new JobQueue({ journalPath: join(dir, "jobs.jsonl"), getKey: key,
    clients: { topview: {
      declarations: { supportsIdempotencyKey: false, holdUncertainSubmit: true, supportsLookupByKey: false, supportsListRecent: false, reportsCost: true },
      async submit(_, req) {
        const permit = req.topview!;
        assert.deepEqual(permit.decision.request, request);
        assert.equal(permit.decision.approval.allowCastAsComposition, true);
        for (const recording of recordings) assert.deepEqual(permit.bytes.get(sha256(recording.bytes)), recording.bytes);
        const body = happyWanBody(request, hash => "handle-" + hash);
        assert.ok(!("allowCastAsComposition" in body));
        assert.ok(!JSON.stringify(body).includes(lamp.id), "prop identities stay local");
        assert.doesNotMatch(JSON.stringify(body), /lookId|viewId|evening/, "look and view identities stay local");
        assert.deepEqual(body.inputAudios, recordings.map((item, i) => ({ name: "Audio" + (i + 1), fileId: "handle-" + sha256(item.bytes) })));
        if (withdraw) {
          const id = "performance-reference/" + permit.decision.quote.id + "/1";
          await appendAudioRights(store, { schemaVersion: 1, action: "withdraw", acknowledgementId: id,
            audioHash: request.inputAudios[1]!.digest, at: store.now() });
        }
        try { await permit.revalidate(); }
        catch (error) { throw new ProviderRequestRejectedError((error as Error).message); }
        submissions++;
        return { remoteId: "task", acceptedAt: new Date().toISOString() };
      },
      async poll() { return { state: "succeeded", costCreditMicros: 3000000 }; },
      async fetchArtifacts() { return [{ name: "take.mp4", contentType: "video/mp4", data: returned }]; },
      async cancel() { throw new Error("Unavailable"); },
    } },
    admit: async input => service.admits(input) ? { ok: true } : { ok: false, reason: "No approval" },
    prepareTopview: job => service.prepare(job), emit: () => {}, onProviderFault: () => {},
    ledger: { readJobIds: async () => new Set(), has: async () => false, append: async row => { ledger.push(row); } },
    landInWorld: async (_, action) => { await action(dir); return true; },
    onTerminal: async job => {
      try {
        if (hasMediaTools && job.status === "succeeded") filed = await fileDialogue(store, job, ledger.find(row => row.jobId === job.id)!);
      } catch (error) { filingError = error; }
      terminals.push(job);
    }, pollIntervalMs: 5, baseIntervalMs: 1,
  });
  await queue.start();
  t.after(() => queue.dispose());
  const check = { ...inspection, kind: "quote-topview", digest,
    reviewedRightsAndLikenesses: true, guideBasis: "authorized", allowCastAsComposition: true } satisfies ClientMessage;
  const before = await readAudioRights(store);
  const face = join(dir, "references", "maren-kest", "face.png");
  await rename(face, face + ".away");
  const lost = await service.run({ ...check, requestId: ulid() });
  assert.ok(lost.kind === "refused");
  assert.match(lost.reason, /Shot 12.*face.*Maren.*Restore/i);
  assert.doesNotMatch(lost.reason, /face\.png|references[/\\]|ENOENT|path-invalid/i);
  assert.equal(prices, 0);
  await rename(face + ".away", face);
  assert.deepEqual(await inspectTakeScore(store, inspection), plan);
  const missing = await service.run({ ...check, allowCastAsComposition: undefined });
  assert.equal((await service.run({ ...check, acceptsGuideSilence: true })).kind, "refused");
  assert.ok(missing.kind === "refused" && /composition/.test(missing.reason));
  assert.equal(prices, 0);
  assert.equal(TopviewCheckSchema.safeParse({ ...check, reviewedRightsAndLikenesses: false }).success, false);
  assert.equal((await service.run({ ...check, guideBasis: undefined })).kind, "refused");
  await writeFile(recordings[1]!.path, recordings[0]!.bytes);
  assert.equal((await service.run(check)).kind, "refused");
  await writeFile(recordings[1]!.path, recordings[1]!.bytes);
  assert.equal(prices, 0, "both guides must pass before any pricing call");
  const approve = async () => {
    const result = await service.run({ ...check, requestId: ulid() });
    if (result.kind !== "quote") throw new Error(JSON.stringify(result));
    return { ...base, kind: "approve-topview-take", requestId: ulid(), digest, quoteId: result.quote.id, guideBasis: check.guideBasis,
      budgetMicros: topviewBudget(request, result.quote), payableMicros: result.quote.payableMicros, microUsdPerCredit: 50000,
      reviewedRightsAndLikenesses: true, allowCastAsComposition: true, allowUploadAndSpend: true, acceptsUnreservedPrice: true } satisfies ClientMessage;
  };
  assert.equal((await service.run({ ...await approve(), allowCastAsComposition: undefined })).kind, "refused");
  assert.equal((await service.run({ ...await approve(), guideBasis: "self" })).kind, "refused");
  assert.equal((await service.run({ ...await approve(), acceptsGuideSilence: true })).kind, "refused");
  async function checkReferenceChange(path: string, edit: (raw: string) => string) {
    const old = await approve(), quoted = prices;
    const raw = await readFile(join(dir, path), "utf8");
    const changed = edit(raw);
    const replace = (prior: string, content: string) => store.commit({ kind: "kit-edit", source: "form",
      files: [{ path, action: "replace", baseHash: sha256(prior), content }] });
    await replace(raw, changed);
    const stale = await service.run(old);
    assert.ok(stale.kind === "refused" && /references changed/.test(stale.reason));
    assert.equal(prices, quoted);
    assert.equal(submissions, 0);
    assert.deepEqual(await readAudioRights(store), before);
    await replace(changed, raw);
    assert.equal((await service.run(old)).kind, "refused", "a stale approval cannot be replayed");
  }
  await t.test("a new prop reference with the same image and label needs a new decision (#3824, #3826)", async () => {
    const next = structuredClone(lamp);
    next.states[0]!.reference!.id = "new-choice";
    await checkReferenceChange("references/" + lamp.id + "/prop.json", () => JSON.stringify(next));
  });
  await t.test("a new room plate using the same photo needs a new decision (#3824, #3826)", async () => {
    await checkReferenceChange("references/the-saltmarket/kit.json", raw => {
      const kit = JSON.parse(raw);
      kit.looks[0].id = "second-evening";
      return JSON.stringify(kit);
    });
    const room = request.inputImages.filter(input => input.bindings.some(b => b.role === "room"));
    assert.equal(room.length, 1);
    assert.deepEqual(room[0]!.bindings.map(b => [b.shotId, b.lookId, b.viewId]),
      [["sh_12", "evening", undefined], ["sh_13", undefined, "window"]]);
  });
  await t.test("a different body reference using the wardrobe file needs a new decision (#3824, #3826)", async () => {
    const shared = request.inputImages.filter(input => input.bindings.some(b => b.role === "body"));
    assert.equal(shared.length, 1);
    assert.deepEqual(shared[0]!.bindings.map(b => [b.role, b.lookId]), [["body", "coat"], ["wardrobe", "coat"]]);
    await checkReferenceChange("references/maren-kest/kit.json", raw => {
      const kit = JSON.parse(raw);
      kit.looks.push({ ...kit.looks[0], id: "second-coat" });
      kit.bodyReference = "second-coat";
      return JSON.stringify(kit);
    });
  });
  const approval = await approve();
  assert.deepEqual(await readAudioRights(store), before, "pricing grants no upload rights");
  assert.equal(submissions, 0);
  const outcomes = await Promise.all([service.run(approval), service.run(approval)]);
  assert.deepEqual(outcomes.map(result => result.kind), ["queued", "refused"], JSON.stringify(outcomes));
  await until(() => terminals.length > 0, "dialogue take", 60000);
  if (filingError) throw filingError;
  assert.equal(terminals[0]!.status, "succeeded", terminals[0]!.error ?? "Expected a filed dialogue take");
  const cited = { "maren-kest": store.getBundle().sheets.find(sheet => sheet.id === "maren-kest")!.version,
    "the-saltmarket": store.getBundle().sheets.find(sheet => sheet.id === "the-saltmarket")!.version };
  assert.deepEqual((terminals[0]!.params.provenance as Take["provenance"]).sheets, cited,
    "the shared image still carries the face reference, but the off-screen voice is not an appearance reference");
  assert.deepEqual((terminals[0]!.params.provenance as Take["provenance"]).propStates, propStates);
  assert.equal(submissions, 1);
  const grants = (await readAudioRights(store)).slice(before.length);
  assert.deepEqual(grants.map(row => row.audioHash), request.inputAudios.map(input => input.digest));
  withdraw = true;
  assert.equal((await service.run(await approve())).kind, "queued");
  await until(() => terminals.length === 2, "withdrawn guide");
  assert.equal(terminals[1]!.status, "failed");
  assert.match(terminals[1]!.error!, /audio-rights-required|withdrawn/);
  assert.equal(submissions, 1, "withdrawal of the second guide before the task POST stops the whole job");
  await t.test("native: reopen a two-shot pass, check sound and review sync on each side (#3827, #3828)", { skip: !hasMediaTools }, async () => {
    assert.deepEqual(filed[0]!.params.topviewScoreChanges, [], "the sent order still matches at arrival");
    assert.deepEqual(ledger.filter(row => row.outcome === "succeeded").map(row => row.actualMicroUsd), [150000]);
    await store.close();
    const reopened = await WorldStore.open(dir);
    try {
      const { useVoices, ...actual } = await checkDialogue(reopened, filed, blocks.map(block => block.text));
      assert.deepEqual(actual.remake?.request, request);
      assert.equal(actual.cost.actualMicroUsd, 150000);
      const current = reopened.getBundle().productions.find(p => p.meta.id === base.productionId)!;
      assert.deepEqual(returnLineGaps(actual.slots, actual.dialogue), [
        { cue: 1, guideFrames: actual.fps, wordFrames: actual.fps * 1.5, masterFrames: actual.fps * 1.5 },
      ]);
      const changed = structuredClone(request);
      changed.inputAudios[0]!.digest = changed.inputAudios[1]!.digest;
      const different = returnDialogue(current, filed[0]!, changed, actual.slots);
      assert.equal(different.cues[0]?.master, undefined);
      assert.ok(different.cues[1]?.master);
      assert.equal(returnLineGaps(actual.slots, different)[0]?.masterFrames, undefined);
      assert.deepEqual(current.timeline, previous.timeline);
      assert.deepEqual(current.selections, previous.selections);
      const saved = current.takes.filter(item => filed.some(take => take.id === item.id));
      assert.deepEqual(saved.map(item => item.provenance.sheets), [cited, cited, cited]);
      for (const take of saved) assert.deepEqual(take.provenance.propStates, propStates);
      const citation = { sheet: "maren-kest", field: "appearance", note: "Coat changed at the window" };
      await rejectTake(reopened, current, { takeId: filed[1]!.id, shotId: "sh_12", by: "user", citation });
      const reviewed = reopened.getBundle().productions.find(p => p.meta.id === base.productionId)!;
      assert.deepEqual(reviewed.reviews.at(-1)?.citation, citation);
      assert.deepEqual(reviewed.selections, previous.selections);
      assert.deepEqual(reviewed.takes, current.takes);
      await useVoices();
      await checkDeliverySound(reopened, actual);
      await checkSyncReviews(reopened, actual);
    } finally { await reopened.close(); }
  });
  await t.test("native: review a measured reaction without moving the reply (#3827, #3828)", { skip: !hasMediaTools }, async () => {
    const reopened = await WorldStore.open(dir);
    try { await checkMeasuredCut(reopened, terminals[0]!, recordings, blocks.map(block => block.text)); }
    finally { await reopened.close(); }
  });
});
