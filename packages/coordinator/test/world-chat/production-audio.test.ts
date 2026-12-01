import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, readFile, readdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { JobSchema, newId, orderedShots, ulid, storyTimelineFingerprint, performanceLineKey, type ConversationActionCard, type Job, type ModelWorldChatAction, type ProviderStatus, type WorldChatPreparedAction } from "@arke-studio/contracts";
import { createProduction } from "../../src/productions/ops.js";
import { SOUND_ARTIFACT_SCHEMA_VERSION } from "../../src/world/commit.js";
import { productionAudioGenerationSource, productionAudioOperationId } from "../../src/world-chat/production-audio-generation.js";
import { GenerationQuotes } from "../../src/world-chat/generation-quotes.js";
import { generationCardResults } from "../../src/world-chat/generation-card-results.js";
import { worldChatActionAdapters } from "../../src/world-chat/actions.js";
import { ConversationActionPreparationError } from "../../src/arke-actions/lifecycle.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { applyVoiceAssignment } from "../../src/sheets/authoring.js";
import { createAudioMediaTools } from "../../src/audio/media-tools.js";
import { audioHash } from "../../src/audio/qc.js";
import { pendingCharacterSampleReviews } from "../../src/audio/character-sample.js";
import { readPerformanceGenerationQuote, finalizeGeneratedPerformance } from "../../src/audio/performance-generation.js";
import { reviewPerformance } from "../../src/audio/performance-review.js";
import { freezeProductionPerformance, productionPerformanceBody, executeProductionPerformance } from "../../src/world-chat/production-performance.js";
import { applyTimelineCommand } from "../../src/productions/timeline.js";
import { freezeProductionAudioCue, executeProductionAudioCue } from "../../src/world-chat/production-audio-cue.js";
import { recordTakesFromJob } from "../../src/takes/arrival.js";
import type { EnqueueInput } from "../../src/queue/dispatcher.js";
import { SHIPPED_MANIFEST } from "../../../providers/src/manifest-data.js";
import { makeTempWorld } from "../world/helpers.js";
import { wav } from "../audio/helpers.js";
import { encodePng, solidImage } from "../../src/references/png.js";

// A date, not now: the store below runs on it, and a sealed performance quote's day of freshness
// is counted on the store's clock, so its quotes stay fresh however far the wall clock runs past.
const AT = "2026-10-04T12:00:00.000Z";
const providers: ProviderStatus[] = [{ id: "google", configured: true, validation: "valid", fault: null, probes: [{ capability: "voice-tts", available: true }] }];
const action = (productionId: string, request: Extract<ModelWorldChatAction, { kind: "production-audio-generation" }>["request"]): ModelWorldChatAction =>
  ({ kind: "production-audio-generation", productionId, request, checkReceiptIds: [newId("check")] });

async function setup(providerRows: ProviderStatus[] = providers) {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT });
  await applyVoiceAssignment(store, { path: "characters/maren-kest.md", voice: { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "Charon" } });
  const production = store.getBundle().productions.find(p => p.scenes.some(s => orderedShots(s).some(shot => shot.audio?.speaker === "maren-kest" && shot.audio.line)))!;
  const scene = production.scenes.find(s => orderedShots(s).some(shot => shot.audio?.speaker === "maren-kest" && shot.audio.line))!;
  const shot = orderedShots(scene).find(shot => shot.audio?.speaker === "maren-kest" && shot.audio.line)!;
  const inputs: EnqueueInput[] = [];
  const source = productionAudioGenerationSource(store, { manifest: structuredClone(SHIPPED_MANIFEST), settings: async () => null,
    providers: () => providerRows, jobs: () => [], reader: async () => {}, narrator: async () => null, freeze: input => input,
    tools: null, confirmUploads: async () => {} });
  const quotes = () => new GenerationQuotes(store, source, { enqueue: async input => { inputs.push(input); }, jobs: () => [] });
  return { store, production, scene, shot, source, inputs, quotes };
}

it("quotes the exact shot line and assigned voice without dispatch, refuses a changed voice and admits repeated approval once", async t => {
  const h = await setup(); t.after(() => h.store.close());
  const request = action(h.production.meta.id, { operation: "voice-line", shotId: h.shot.id, modelId: "gemini-3.8-flash-tts", delivery: "warm" });
  const id = newId("act");
  const body = await h.quotes().prepare(request, id, AT);
  assert.equal(body.medium, "audio"); assert.ok(body.estimatedMicroUsd! > 0);
  assert.match(body.prompt, /warm/i); assert.ok(body.options!.some(option => option.value.includes("Charon")));
  assert.equal(h.inputs.length, 0);
  assert.deepEqual(await h.quotes().prepare(request, id, AT), body, "a fresh service reads the sealed quote");
  await applyVoiceAssignment(h.store, { path: "characters/maren-kest.md", voice: { provider: "google", model: "gemini-3.8-flash-tts", voiceId: "Puck" } });
  await assert.rejects(h.quotes().dispatch(request, id), /changed/);
  assert.equal(h.inputs.length, 0);
  const fresh = newId("act"); await h.quotes().prepare(request, fresh, AT);
  await h.quotes().dispatch(request, fresh); await h.quotes().dispatch(request, fresh);
  assert.equal(h.inputs.length, 1); assert.equal(h.inputs[0]!.params.voiceId, "Puck");
  assert.equal(h.inputs[0]!.target.kind, "voice-line");
  assert.deepEqual(h.store.getBundle().productions.find(p => p.meta.id === h.production.meta.id)!.selections, h.production.selections);
});

it("places finalized PCM voice without a host probe, bounds its actual length and preserves dialogue", async t => {
  const h = await setup(); t.after(() => h.store.close());
  const id = newId("act"), request = action(h.production.meta.id, { operation: "voice-line", shotId: h.shot.id });
  await h.quotes().prepare(request, id, AT); await h.quotes().dispatch(request, id);
  const file = ".staging/voice-cue/speech.wav", bytes = wav(Array(48000).fill(1000));
  await mkdir(join(h.store.dir, ".staging/voice-cue"), { recursive: true }); await writeFile(join(h.store.dir, file), bytes);
  const { voiceReference: _voiceReference, ...input } = h.inputs[0]!;
  const job = JobSchema.parse({ ...input, id: newId("jb"), status: "succeeded", createdAt: AT, updatedAt: AT, landedFiles: [file] });
  const [take] = await recordTakesFromJob(h.store, job, null); await h.store.reload();
  assert.equal(take!.mediaHash, audioHash(bytes));
  await applyTimelineCommand(h.store, h.production.meta.id, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(h.store.getBundle().productions.find(p => p.meta.id === h.production.meta.id)!),
    commands: [{ kind: "add-track", trackId: "tr_dialogue", trackKind: "audio", name: "Dialogue", defaultRole: "dialogue" }] });
  const prepared = (role: "dialogue" | "music" = "dialogue", durationFrames = 12): Extract<WorldChatPreparedAction, { kind: "world-chat-production-audio-cue" }> => ({
    kind: "world-chat-production-audio-cue", worldId: h.store.worldId, ...freezeProductionAudioCue(h.store, h.production.meta.id),
    action: { kind: "production-audio-cue", productionId: h.production.meta.id, source: { kind: "take", takeId: take!.id }, trackId: "tr_dialogue", startFrame: 0,
      durationFrames, sourceInFrames: 0, gainDb: 0, role, checkReceiptIds: [] } });
  const card = () => ({ actionId: newId("act"), conversationId: newId("cv"), dependencies: [] }) as unknown as ConversationActionCard;
  await assert.rejects(executeProductionAudioCue(h.store, prepared("music"), card(), undefined, () => null), /dialogue role/);
  await assert.rejects(executeProductionAudioCue(h.store, prepared("dialogue", 240), card(), undefined, () => null), /shorter/);
  const cueCard = card();
  const outcome = await executeProductionAudioCue(h.store, prepared(), cueCard, undefined, () => null);
  assert.equal(outcome.status, "completed"); assert.equal(outcome.receipt?.kind, "editor-request");
  const retained = h.store.getBundle().productions.find(p => p.meta.id === h.production.meta.id)!.editorRequests.find(r => r.actionId === cueCard.actionId)!;
  assert.equal(retained.status, "pending"); assert.ok(retained.commands[0]?.kind === "place");
  assert.equal(retained.commands[0].clip.role, "dialogue");
});

it("uses the native single-line performance compiler and retains its stable quote only after approval", async t => {
  const h = await setup(); t.after(() => h.store.close());
  const id = newId("act"), request = action(h.production.meta.id, { operation: "performance", sceneId: h.scene.id, shotId: h.shot.id,
    direction: { speed: 1, cues: [], delivery: "warm", note: "quietly confident" } });
  const compiled = await h.source.compile(request, id, AT);
  assert.equal(compiled.inputs[0]!.target.id, `pf_${id.slice(4)}`);
  assert.match(String(compiled.inputs[0]!.params.instructions), /Quietly confident/i);
  await assert.rejects(readPerformanceGenerationQuote(h.store, productionAudioOperationId(id)));
  await h.quotes().prepare(request, id, AT); await h.quotes().dispatch(request, id);
  const retained = await readPerformanceGenerationQuote(h.store, productionAudioOperationId(id));
  assert.equal(retained.target.sceneVersion, h.scene.version); assert.equal(retained.createdAt, AT);
  assert.equal(h.inputs.length, 1); assert.equal(h.inputs[0]!.target.kind, "performance-generation");
  await assert.rejects(h.source.compile(action(h.production.meta.id, { operation: "performance", sceneId: h.scene.id, shotId: h.shot.id,
    direction: { speed: 0.8, cues: [] } }), newId("act"), AT), /speed/);
});

it("fences expressive performance quotes before approval and paid dispatch", async t => {
  const h = await setup(); t.after(() => h.store.close());
  await applyVoiceAssignment(h.store, { path: "characters/maren-kest.md", voice: { provider: "elevenlabs", model: "eleven_v4", voiceId: "calen" } });
  const id = newId("act"), request = action(h.production.meta.id, { operation: "performance", sceneId: h.scene.id, shotId: h.shot.id,
    direction: { speed: 1, cues: [{ kind: "sound", at: 0, sound: "snorts" }], note: "same male narrator imitating a British woman, slight pitch lift, retain male timbre" } });
  await h.quotes().prepare(request, id, AT);
  assert.equal((await readWorldMeta(h.store.dir)).schemaVersion, 78);
  await assert.rejects(readWorldMeta(h.store.dir, { supports: 77 }), /newer|schema|version/i);
  assert.equal(h.inputs.length, 0);
  await assert.rejects(readPerformanceGenerationQuote(h.store, productionAudioOperationId(id)));
  await h.quotes().dispatch(request, id);
  assert.equal(h.inputs.length, 1);
  assert.equal((await readPerformanceGenerationQuote(h.store, productionAudioOperationId(id))).cadencePlan.note, request.kind === "production-audio-generation" && request.request.operation === "performance" ? request.request.direction?.note : undefined);
});

it("quotes table-read work through the native planner, including explicit unavailable lines", async t => {
  const h = await setup(); t.after(() => h.store.close());
  const compiled = await h.source.compile(action(h.production.meta.id, { operation: "table-read", sceneId: h.scene.id }), newId("act"), AT);
  assert.ok(compiled.inputs.length > 0);
  assert.ok(compiled.inputs.every(input => input.target.kind === "table-read-cache" && input.productionId === h.production.meta.id));
  assert.equal(compiled.body.quantity, compiled.inputs.length);
  assert.equal(new Set(compiled.inputs.map(input => input.idempotencyKey)).size, compiled.inputs.length);
  assert.equal(h.inputs.length, 0);
});

it("quotes local table-read lines with no provider charge and enqueues them only after approval", async t => {
  const h = await setup([...providers, { id: "kokoro", configured: true, validation: "valid", fault: null, probes: [{ capability: "voice-tts", available: true }] }]); t.after(() => h.store.close());
  await applyVoiceAssignment(h.store, { path: "characters/maren-kest.md", voice: { provider: "kokoro", model: "kokoro-82m", voiceId: "af_bella" } });
  const id = newId("act"), request = action(h.production.meta.id, { operation: "table-read", sceneId: h.scene.id });
  const body = await h.quotes().prepare(request, id, AT);
  assert.equal(h.inputs.length, 0); assert.equal(body.estimatedMicroUsd, 0); assert.equal(body.cost, "No provider charge");
  await h.quotes().dispatch(request, id); await h.quotes().dispatch(request, id);
  assert.ok(h.inputs.length > 0); assert.ok(h.inputs.every(input => input.provider === "kokoro" && input.target.kind === "table-read-cache"));
});

it("quotes a speaking sample with its exact script and photo, refuses a changed photo and keeps assignment human", async t => {
  const h = await setup([...providers, { id: "fal", configured: true, validation: "valid", fault: null, probes: [{ capability: "video", available: true }] }]); t.after(() => h.store.close());
  const kit = h.store.getBundle().referenceKits.find(kit => kit.sheetId === "maren-kest")!;
  const photo = kit.mainPhoto?.file ?? kit.anchor!;
  await writeFile(join(h.store.dir, "references/maren-kest", photo), encodePng(solidImage(2, 2, [40, 60, 90, 255])));
  const request = action(h.production.meta.id, { operation: "voice-sample", sheetId: "maren-kest", modelId: "seedance-2.0", script: "The water remembers.", durationSec: 5 });
  const id = newId("act"), body = await h.quotes().prepare(request, id, AT);
  assert.equal(body.medium, "video"); assert.match(body.prompt, /Speak exactly.*script:\nThe water remembers/s);
  assert.ok(body.references.some(reference => reference.role.includes("photo"))); assert.equal(h.inputs.length, 0);
  await writeFile(join(h.store.dir, "references/maren-kest", photo), encodePng(solidImage(2, 2, [90, 60, 40, 255])));
  await assert.rejects(h.quotes().dispatch(request, id), /changed/); assert.equal(h.inputs.length, 0);
  const fresh = newId("act"); await h.quotes().prepare(request, fresh, AT); await h.quotes().dispatch(request, fresh);
  assert.equal(h.inputs.length, 1); assert.equal(h.inputs[0]!.params.referenceScript, "The water remembers.");
  assert.equal(h.inputs[0]!.target.kind, "character-voice-sample");
  assert.deepEqual(h.store.getBundle().referenceKits.find(kit => kit.sheetId === "maren-kest"), kit);
});

it("keeps generated dialogue unselected, requires human review, proposes duration and fences native placement and clearing", async t => {
  const h = await setup(); t.after(() => h.store.close());
  const id = newId("act"), request = action(h.production.meta.id, { operation: "performance", sceneId: h.scene.id, shotId: h.shot.id });
  await h.quotes().prepare(request, id, AT); await h.quotes().dispatch(request, id);
  const quote = await readPerformanceGenerationQuote(h.store, productionAudioOperationId(id));
  const bytes = wav(Array.from({ length: 48000 }, (_, i) => Math.round(Math.sin(i / 10) * 3000)));
  const jobId = newId("jb");
  const record = await finalizeGeneratedPerformance(h.store, undefined, quote, `pf_${id.slice(4)}`, bytes, "wav", { estimatedMicroUsd: quote.estimatedMicroUsd, actualMicroUsd: null }, jobId);
  assert.ok(record.kind === "generated-tts");
  assert.deepEqual(await finalizeGeneratedPerformance(h.store, undefined, quote, record.id, bytes, "wav", record.cost, jobId), record);
  const { voiceReference: _reference, ...input } = h.inputs[0]!;
  const job = JobSchema.parse({ ...input, id: jobId, status: "succeeded", createdAt: AT, updatedAt: AT, finalization: { status: "complete", error: null, updatedAt: AT } });
  assert.equal(generationCardResults(h.store, [job])[0]?.id, record.id);
  assert.deepEqual(generationCardResults(h.store, [{ ...job, id: newId("jb") }]), []);
  assert.deepEqual(generationCardResults(h.store, [{ ...job, finalization: { status: "pending", error: null, updatedAt: AT } }]), []);
  const current = () => h.store.getBundle().productions.find(p => p.meta.id === h.production.meta.id)!;
  assert.deepEqual(current().performanceReview.reviews, []); assert.deepEqual(current().performanceReview.selections, {});
  const timing = { postHandle: { kind: "reaction" as const, durationSec: 0.5 }, overflow: { mode: "forbid" as const } };
  const prepare = (command: Extract<ModelWorldChatAction, { kind: "production-performance-command" }>["command"]): Extract<WorldChatPreparedAction, { kind: "world-chat-production-performance-command" }> => {
    const action = { kind: "production-performance-command" as const, productionId: h.production.meta.id, command, checkReceiptIds: [newId("check")] };
    return { kind: "world-chat-production-performance-command", worldId: h.store.worldId, action, frozen: freezeProductionPerformance(h.store, action) };
  };
  await assert.rejects(productionPerformanceBody(h.store, prepare({ operation: "propose-duration", performanceId: record.id, leadInSec: 0.25, timing })), /Audition and accept/);
  await reviewPerformance(h.store, { kind: "review-performance", worldId: h.store.worldId, requestId: ulid(), productionId: h.production.meta.id, performanceId: record.id,
    decision: "accept", select: true, expectedSceneVersion: h.scene.version, expectedReviewHash: null, expectedSelectionHash: null });
  const card = () => ({ actionId: newId("act"), conversationId: newId("cv"), worldId: h.store.worldId, productionId: h.production.meta.id,
    actionKind: "world-chat-production-performance-command", status: "approved", authority: { kind: "timeline", id: newId("act") } }) as ConversationActionCard;
  const adapter = worldChatActionAdapters(h.store, null, () => AT).find(adapter => adapter.actionKind === "world-chat-production-performance-command")!;
  const duration = await executeProductionPerformance(h.store, prepare({ operation: "propose-duration", performanceId: record.id, leadInSec: 0.25, timing }), card());
  assert.equal(duration.receipt?.kind, "proposal"); assert.equal(current().scenes.find(s => s.id === h.scene.id)!.version, h.scene.version);
  await applyTimelineCommand(h.store, h.production.meta.id, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(current()),
    commands: [{ kind: "place", trackId: "tr_picture", clip: { id: "cl_dialogue_picture", startFrame: 0, durationFrames: 300, sourceInFrames: 0,
      source: { kind: "shot", shotId: h.shot.id, sceneNumber: h.scene.number, shotNumber: h.shot.number, label: h.shot.title } } }] });
  const prepared = prepare({ operation: "place-selected", performanceId: record.id, leadInSec: 0.25, timing });
  const placedCard = card();
  await executeProductionPerformance(h.store, prepared, placedCard);
  assert.equal((await adapter.reconcile!(placedCard))?.status, "completed", "the durable timeline history rejoins a committed placement after its preparation is gone");
  await assert.rejects(productionPerformanceBody(h.store, prepared), /changed/);
  assert.ok(current().timeline?.status === "ready");
  const before = structuredClone(current().timeline);
  const clearedCard = card();
  await executeProductionPerformance(h.store, prepare({ operation: "clear-selection", lineKey: performanceLineKey(record.target) }), clearedCard);
  assert.equal((await adapter.reconcile!(clearedCard))?.status, "completed", "the native selection commit rejoins after its preparation is gone");
  assert.equal(current().performanceReview.selections[performanceLineKey(record.target)]?.performanceId, null); assert.deepEqual(current().timeline, before, "clearing selection preserves already placed dialogue");
  assert.deepEqual(current().selections, h.production.selections);
});

it("prepares a sample only after approval, recovers its exact candidate without rerunning tools, and keeps rights human", async t => {
  const dir = await makeTempWorld(), artifactId = newId("ar");
  const bytes = wav(Array.from({ length: 48000 }, (_, i) => Math.round(Math.sin(i / 10) * 3000)));
  await mkdir(join(dir, "artifacts"), { recursive: true });
  await writeFile(join(dir, "artifacts/sample.wav"), bytes);
  await writeFile(join(dir, "artifacts/sample.wav.json"), JSON.stringify({ id: artifactId, kind: "audio", file: "sample.wav", hash: audioHash(bytes), origin: { by: "user" }, links: [], created: AT }));
  const store = await WorldStore.open(dir, { clock: () => AT }); t.after(() => store.close());
  let calls = 0;
  const tools = createAudioMediaTools({ async run(tool, args) {
    calls++; let stdout = "";
    if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "1", format_name: "wav" }, streams: [{ codec_type: "audio", codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
    else if (args[0] === "-version") stdout = "ffmpeg version test\n";
    else await writeFile(args.at(-1)!, bytes);
    return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
  } });
  const source = productionAudioGenerationSource(store, { manifest: SHIPPED_MANIFEST, settings: async () => null, providers: () => [], jobs: () => [],
    reader: async () => {}, narrator: async () => null, freeze: input => input, tools, confirmUploads: async () => {} });
  const quotes = () => new GenerationQuotes(store, source, { enqueue: async () => assert.fail("Local preparation must not enqueue a paid job"), jobs: () => [] });
  const id = newId("act"), request = action("saltlight", { operation: "prepare-voice-sample", sheetId: "maren-kest", source: { kind: "artifact", artifactId } });
  const before = structuredClone(store.getBundle().referenceKits.find(kit => kit.sheetId === "maren-kest"));
  await quotes().prepare(request, id, AT); assert.equal(calls, 0);
  const interrupted = join(dir, ".staging/audio", productionAudioOperationId(id));
  await mkdir(interrupted, { recursive: true });
  await writeFile(join(interrupted, "source.media"), bytes);
  await quotes().dispatch(request, id);
  const quarantined = (await readdir(join(dir, ".staging/audio-interrupted"))).find(name => name.startsWith(productionAudioOperationId(id)))!;
  assert.deepEqual(await readFile(join(dir, ".staging/audio-interrupted", quarantined, "source.media")), Buffer.from(bytes), "an incomplete local preparation is preserved before restarting");
  const count = calls;
  assert.ok(count > 0);
  const pending = await pendingCharacterSampleReviews(store);
  assert.equal(pending.reviews[0]!.operationId, productionAudioOperationId(id));
  await rm(join(dir, ".history/world/prepared", `${id}.audio-delivery.json`));
  const outcome = await quotes().reconcile({ actionId: id } as ConversationActionCard);
  assert.equal(outcome?.status, "completed"); assert.equal(outcome?.receipt?.id, pending.reviews[0]!.operationId);
  await quotes().dispatch(request, id); assert.equal(calls, count);
  assert.deepEqual(store.getBundle().referenceKits.find(kit => kit.sheetId === "maren-kest"), before);
  assert.deepEqual(await readFile(join(dir, "artifacts/sample.wav")), Buffer.from(bytes));
});

/**
 * A film's own sounds from Arke's card (issue 3409). Chapter 1's rooms and effects were made by a
 * script outside the Studio: the drama's quote and filing would not make a sound for a film, and
 * Arke was told to refuse one. Quoted on the card, made only against the sealed quote, and filed on
 * the production's shelf, where a cue and the Cut's room place them by artifact id.
 */
describe("a film's sound from Arke's card (issue 3409)", () => {
  const ELEVENLABS: ProviderStatus = { id: "elevenlabs", configured: true, validation: "valid", fault: null, probes: [{ capability: "sound-effect", available: true }] };
  const pan = { operation: "sound" as const, cue: "sound" as const, name: "Pan on the hob", heard: "A pan set down on the hob.",
    prompt: "A heavy pan set down on a gas hob. Close and dry, no music.", durationSec: 4 };
  const kitchen = { operation: "sound" as const, cue: "ambience" as const, name: "Kitchen at night", heard: "The kitchen after service: fridges and a fan.",
    prompt: "A small restaurant kitchen at night, fridge hum and an extractor fan, no voices. Close and dry, no music." };
  // A filed sound's seconds, read off its name as a host probe would read them off the file.
  const seconds = (path: string) => Number(/-(\d+)-s-[0-9a-z]{6}\.mp3$/.exec(path)?.[1] ?? 4);

  /** `view` is the queue as the sound source reads it, where that read falls behind the card's own. */
  async function sounds(rows: ProviderStatus[] = [ELEVENLABS], view?: (jobs: Job[]) => Job[]) {
    const store = await WorldStore.open(await makeTempWorld(), { clock: () => AT });
    const jobs: Job[] = [], enqueued: EnqueueInput[] = [];
    const source = productionAudioGenerationSource(store, { manifest: structuredClone(SHIPPED_MANIFEST), settings: async () => null,
      providers: () => rows, jobs: () => view ? view(jobs) : jobs, reader: async () => {}, narrator: async () => null, freeze: input => input,
      tools: null, confirmUploads: async () => {},
      mediaProbe: { durationSec: async path => seconds(path), info: async path => ({ durationSec: seconds(path), hasAudio: true, hasVideo: false }) } });
    const quotes = () => new GenerationQuotes(store, source, { enqueue: async input => { enqueued.push(input); }, jobs: () => jobs });
    /** The queue's row for an admitted request, its file landed where the request asked once it succeeded. */
    const settle = async (input: EnqueueInput, status: Job["status"]) => {
      const file = `${input.landing!.dir}/${input.landing!.name!}`;
      if (status === "succeeded") {
        await mkdir(join(store.dir, input.landing!.dir), { recursive: true });
        await writeFile(join(store.dir, file), Buffer.from(`mp3:${input.idempotencyKey}`));
      }
      const at = jobs.findIndex(job => job.idempotencyKey === input.idempotencyKey);
      const job = JobSchema.parse({ ...input, id: jobs[at]?.id ?? newId("jb"), status, createdAt: AT, updatedAt: AT,
        ...(status === "succeeded" ? { landedFiles: [file] } : {}), ...(status === "failed" ? { error: "ElevenLabs refused the request." } : {}) });
      if (at < 0) jobs.push(job); else jobs[at] = job;
    };
    const reconcile = (actionId: string) => quotes().reconcile({ actionId } as ConversationActionCard);
    return { store, source, quotes, jobs, enqueued, settle, reconcile };
  }

  it("quotes a sound on the card before anything is sent: the engine, the prompt, its seconds and the price", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    const body = await h.quotes().prepare(action("saltlight", pan), newId("act"), AT);
    assert.equal(body.purpose, "Sound: Pan on the hob");
    assert.deepEqual([body.medium, body.provider, body.model, body.prompt, body.durationSec, body.quantity],
      ["audio", "elevenlabs", "eleven_text_to_sound_v2", pan.prompt, 4, 1], "what is sent, by which engine, for how long");
    assert.equal(body.estimatedMicroUsd, 8_000, "4 s at $0.12 a minute");
    assert.deepEqual(body.options, [{ label: "Production", value: "saltlight" }, { label: "Heard", value: pan.heard }, { label: "Length", value: "4 s · $0.008" }]);
    // Left to the model, a sound is priced and sent at 10 s, as a drama's is (codex on PR 1872).
    const automatic = await h.quotes().prepare(action("saltlight", { ...pan, durationSec: null, loop: true }), newId("act"), AT);
    assert.deepEqual([automatic.purpose, automatic.durationSec, automatic.estimatedMicroUsd], ["Sound: Pan on the hob · seamless loop", 10, 20_000]);
    assert.equal(automatic.options?.at(-1)?.value, "10 s (automatic) · seamless loop · $0.02");
    assert.equal(h.enqueued.length, 0, "nothing is sent before approval");
  });

  it("quotes an ambience as its two seamless loops, 30 s and 23 s, and refuses a length asked of one", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    const body = await h.quotes().prepare(action("saltlight", kitchen), newId("act"), AT);
    assert.equal(body.purpose, "Ambience: Kitchen at night · two seamless loops, 30 s and 23 s");
    assert.deepEqual([body.quantity, body.durationSec, body.estimatedMicroUsd], [2, undefined, 106_000], "53 s at $0.12 a minute");
    assert.deepEqual(body.options?.slice(2), [{ label: "Loop 1", value: "30 s · $0.06" }, { label: "Loop 2", value: "23 s · $0.05" }]);
    const compiled = await h.source.compile(action("saltlight", kitchen), newId("act"), AT);
    assert.deepEqual(compiled.inputs.map(input => [input.target.kind, input.capability, input.params.text, input.params.durationSec, input.params.loop]),
      [["production-sound", "sound-effect", kitchen.prompt, 30, true], ["production-sound", "sound-effect", kitchen.prompt, 23, true]]);
    await assert.rejects(h.source.compile(action("saltlight", { ...kitchen, durationSec: 20 }), newId("act"), AT), /two seamless loops of 30 s and 23 s; leave out durationSec and loop/);
    assert.equal(h.enqueued.length, 0);
  });

  it("makes the quoted loops only on approval and files them on the film's shelf, the second naming the first, their ids the card's results", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    const id = newId("act"), request = action("saltlight", kitchen);
    await h.quotes().prepare(request, id, AT);
    assert.equal(h.enqueued.length, 0);
    await h.quotes().dispatch(request, id); await h.quotes().dispatch(request, id);
    assert.deepEqual(h.enqueued.map(input => [input.provider, input.model, input.params.durationSec, input.estimatedMicroUsd]),
      [["elevenlabs", "eleven_text_to_sound_v2", 30, 60_000], ["elevenlabs", "eleven_text_to_sound_v2", 23, 46_000]], "the quote, admitted once");
    // The shorter loop lands first and waits for the first, so that it can name it.
    await h.settle(h.enqueued[0]!, "running"); await h.settle(h.enqueued[1]!, "succeeded");
    assert.equal((await h.reconcile(id))?.status, "running");
    assert.equal(h.store.getBundle().artifacts.filter(artifact => artifact.generation?.source === "sound").length, 0);
    await h.settle(h.enqueued[0]!, "succeeded");
    const outcome = await h.reconcile(id);
    assert.equal(outcome?.status, "completed");
    const results = outcome!.receipt!.generation!.results;
    const filed = results.map(result => h.store.getBundle().artifacts.find(artifact => artifact.id === result.id)!);
    assert.deepEqual(results.map(result => [result.medium, result.status, result.mediaPath]), filed.map(artifact => ["audio", "completed", `artifacts/${artifact.file}`]),
      "the receipt names each sound's artifact");
    assert.deepEqual(filed.map(artifact => [artifact.production, artifact.kind, artifact.mediaInfo?.durationSec]), [["saltlight", "audio", 30], ["saltlight", "audio", 23]],
      "production artifacts, measured as they are filed so a cue can place them at once");
    const [first, second] = filed.map(artifact => artifact.generation?.source === "sound" ? artifact.generation : assert.fail("a sound's record"));
    assert.deepEqual([first!.name, first!.cue, first!.heard, first!.prompt, first!.durationSec, first!.loop, first!.pair],
      ["Kitchen at night 30 s", "ambience", kitchen.heard, kitchen.prompt, 30, true, undefined]);
    assert.deepEqual([second!.name, second!.durationSec, second!.pair], ["Kitchen at night 23 s", 23, filed[0]!.id]);
    assert.ok((await readWorldMeta(h.store.dir)).schemaVersion >= SOUND_ARTIFACT_SCHEMA_VERSION, "the world is fenced for sounds");
    // The landed files are let go, and a second look files nothing twice.
    assert.deepEqual(await readdir(join(h.store.dir, ".staging/production-sound/saltlight")), []);
    assert.deepEqual((await h.reconcile(id))?.receipt?.generation?.results.map(result => result.id), results.map(result => result.id));
    assert.equal(h.store.getBundle().artifacts.filter(artifact => artifact.generation?.source === "sound").length, 2);
    assert.deepEqual(generationCardResults(h.store, h.jobs).map(result => result.id), results.map(result => result.id), "the running card shows them too");
  });

  it("keeps the loop that was made when the other failed, unpaired, and says which failed", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    const id = newId("act"), request = action("saltlight", kitchen);
    await h.quotes().prepare(request, id, AT); await h.quotes().dispatch(request, id);
    await h.settle(h.enqueued[0]!, "failed"); await h.settle(h.enqueued[1]!, "succeeded");
    const outcome = await h.reconcile(id);
    assert.equal(outcome?.status, "completed");
    const generation = outcome!.receipt!.generation!;
    assert.deepEqual([generation.completed, generation.failed, generation.results.map(result => result.status)], [1, 1, ["failed", "completed"]]);
    const kept = h.store.getBundle().artifacts.find(artifact => artifact.id === generation.results[1]!.id)!;
    assert.ok(kept.generation?.source === "sound" && kept.generation.durationSec === 23 && kept.generation.pair === undefined);
  });

  it("files a loop that ends while the one before it is filed, and never reports it lost (issue 3425)", async t => {
    // The sound source reads the queue, files what has landed, and the card's fold reads it again:
    // a kitchen's second loop ended between the two reads, was reported failed, and was never filed.
    let behind = 0, key = "";
    const ended = (jobs: Job[]) => behind-- > 0 ? jobs.map(job => job.idempotencyKey === key ? { ...job, status: "running" as const, landedFiles: undefined } : job) : jobs;
    const once = await sounds([ELEVENLABS], ended); t.after(() => once.store.close());
    const id = newId("act"), request = action("saltlight", kitchen);
    await once.quotes().prepare(request, id, AT); await once.quotes().dispatch(request, id);
    key = once.enqueued[1]!.idempotencyKey!;
    await once.settle(once.enqueued[0]!, "succeeded"); await once.settle(once.enqueued[1]!, "succeeded");
    behind = 1;
    const outcome = await once.reconcile(id);
    assert.equal(outcome?.status, "completed", "the source read the queue again and filed the loop that had ended");
    assert.deepEqual(outcome!.receipt!.generation!.results.map(result => result.status), ["completed", "completed"]);

    // Behind for as long as it is asked, the card waits for the filing instead of ending on a loss.
    const slow = await sounds([ELEVENLABS], ended); t.after(() => slow.store.close());
    const slowId = newId("act");
    await slow.quotes().prepare(request, slowId, AT); await slow.quotes().dispatch(request, slowId);
    key = slow.enqueued[1]!.idempotencyKey!;
    await slow.settle(slow.enqueued[0]!, "succeeded"); await slow.settle(slow.enqueued[1]!, "succeeded");
    behind = Infinity;
    assert.deepEqual(await slow.reconcile(slowId), { status: "running", detail: "A made sound is being filed." });
    assert.equal(slow.store.getBundle().artifacts.filter(artifact => artifact.generation?.source === "sound").length, 1, "the first loop is filed, the second waits");
    behind = 0;
    const settled = await slow.reconcile(slowId);
    assert.equal(settled?.status, "completed");
    const filed = settled!.receipt!.generation!.results.map(result => slow.store.getBundle().artifacts.find(artifact => artifact.id === result.id)!);
    assert.deepEqual(filed.map(artifact => artifact.generation?.source === "sound" ? [artifact.generation.durationSec, artifact.generation.pair] : null), [[30, undefined], [23, filed[0]!.id]],
      "filed late, the second loop still names the first");
  });

  it("places a made sound from the shelf by its artifact id", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    const id = newId("act"), request = action("saltlight", pan);
    await h.quotes().prepare(request, id, AT); await h.quotes().dispatch(request, id);
    await h.settle(h.enqueued[0]!, "succeeded");
    const artifactId = (await h.reconcile(id))!.receipt!.generation!.results[0]!.id;
    const production = () => h.store.getBundle().productions.find(p => p.meta.id === "saltlight")!;
    await applyTimelineCommand(h.store, "saltlight", { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production()),
      commands: [{ kind: "add-track", trackId: "tr_room", trackKind: "ambience", name: "Room", defaultRole: "ambience" }] });
    const cue: Extract<WorldChatPreparedAction, { kind: "world-chat-production-audio-cue" }> = { kind: "world-chat-production-audio-cue", worldId: h.store.worldId,
      ...freezeProductionAudioCue(h.store, "saltlight"), action: { kind: "production-audio-cue", productionId: "saltlight", source: { kind: "artifact", artifactId },
        trackId: "tr_room", startFrame: 0, durationFrames: 48, sourceInFrames: 0, gainDb: -6, role: "ambience", checkReceiptIds: [] } };
    const card = { actionId: newId("act"), conversationId: newId("cv"), dependencies: [] } as unknown as ConversationActionCard;
    assert.equal((await executeProductionAudioCue(h.store, cue, card, undefined, () => null)).status, "completed");
    const placed = production().editorRequests.find(staged => staged.actionId === card.actionId)!.commands[0];
    assert.ok(placed?.kind === "place" && placed.clip.source.kind === "artifact" && placed.clip.source.artifactId === artifactId);
  });

  // Only a preparation error's words reach the card and Arke; any other refusal reads "could not
  // prepare this action", which is all three room-tone cards said for an untested ElevenLabs (issue 3420).
  const saysWhy = (words: RegExp) => (error: unknown) => error instanceof ConversationActionPreparationError && words.test(error.message);

  it("refuses a prompt past the model's own limit when it is quoted, before anything is priced or sent", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    await assert.rejects(h.quotes().prepare(action("saltlight", { ...pan, prompt: "x".repeat(451) }), newId("act"), AT),
      saysWhy(/What's sent is 451 characters; ElevenLabs Sound Effects v2 takes 450/));
    assert.equal(h.enqueued.length, 0);
  });

  it("makes a film's sound only: a drama's are made on its cues, a book has no Cut, and ElevenLabs must be ready", async t => {
    const h = await sounds(); t.after(() => h.store.close());
    const drama = await createProduction(h.store, { title: "Low Water", medium: "story", productionKind: "audio-drama" });
    await assert.rejects(h.source.compile(action(drama, pan), newId("act"), AT), saysWhy(/An audio drama's sounds are made on its cues/));
    await assert.rejects(h.source.compile(action("the-ledger-of-nights", pan), newId("act"), AT), saysWhy(/has no Cut to lay a sound in/));
    const offline = await sounds([]); t.after(() => offline.store.close());
    await assert.rejects(offline.source.compile(action("saltlight", pan), newId("act"), AT), saysWhy(/Validate ElevenLabs in Settings/));
    const untested = await sounds([{ ...ELEVENLABS, validation: "untested" }]); t.after(() => untested.store.close());
    await assert.rejects(untested.source.compile(action("saltlight", kitchen), newId("act"), AT), saysWhy(/Validate ElevenLabs in Settings/));
  });
});
