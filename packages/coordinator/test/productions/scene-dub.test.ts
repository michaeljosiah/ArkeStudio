import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ModelWorldChatActionSchema, seedStoryPictureTimeline, type Job, type ManifestModel, type WorldBundle } from "@arke-studio/contracts";
import { newId, ulid } from "@arke-studio/contracts";
import { clearDubVoice, dubVoices, fileLandedDubs, filedDub, sceneDubQuote, SCENE_DUB_TARGET } from "../../src/productions/scene-dub.js";
import { acceptCharacterSample, prepareCharacterSample, withdrawCharacterSample } from "../../src/audio/character-sample.js";
import { createAudioMediaTools } from "../../src/audio/media-tools.js";
import { audioHash } from "../../src/audio/qc.js";
import { readKit } from "../../src/references/kit.js";
import { wav } from "../audio/helpers.js";
import { SCENE_DUB_SCHEMA_VERSION } from "../../src/world/commit.js";
import { GenerationQuotes } from "../../src/world-chat/generation-quotes.js";
import type { MediaProbe } from "../../src/media/probe.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/*
 * A scene's dub (design turn 294, step 4), priced and filed. The encoder and the media probe are
 * stand-ins and no provider is called: the quote draws the picture through the encoder's door, and
 * the filing takes a landed file as the queue leaves one.
 */

const MODEL: ManifestModel = {
  id: "seed-audio-1.5-dub", provider: "fal", capability: "scene-dub", displayName: "Seed Audio 1.5 dubbing",
  accepts: { referenceImages: 0, referenceAudio: 5, referenceVideos: 1, startFrame: false, endFrame: false },
  limits: { maxPromptChars: 10000, audioFormat: "wav", minReferenceAudioFileSec: 2, maxReferenceAudioFileSec: 30, maxReferenceAudioSec: 180, minReferenceVideoSec: 4, maxReferenceVideoSec: 360 },
  pricing: { kind: "perSecond", microUsdPerSecond: 10000 },
} as ManifestModel;
const VOICE = (n: number) => `dv_01J8F000000000000000000VC${n}`;
const PICTURE = Uint8Array.of(0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109);

async function opened(): Promise<WorldStore> {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => "2026-12-18T12:00:00.000Z" });
  closeOnCleanup(() => store.close());
  return store;
}

/** The fixture's harbour scene on its story's cut, a cue on its first take, and a designed voice for each of its speakers. */
async function scened(store: WorldStore, voices: Record<string, number> = { "maren-kest": 0, "bray-half-hitch": 1 }, measured = true): Promise<WorldStore> {
  const bundle = store.getBundle();
  await mkdir(join(store.dir, "voices"), { recursive: true });
  for (const n of Object.values(voices)) await writeFile(join(store.dir, "voices", `${VOICE(n)}.wav`), Buffer.from(`RIFF voice ${n}`));
  const designedVoices = Object.values(voices).map(n => ({ kind: "designed", id: VOICE(n), revision: 1, name: `Voice ${n}`,
    description: `A weathered harbour voice, number ${n}. It carries over water.`, language: "en-GB", provider: "google", model: "gemini-3.8-flash-tts",
    remoteId: `voice_${n}`, expiresAt: "2027-12-18T12:00:00.000Z", created: "2026-12-18T12:00:00.000Z", origin: "generated", sample: `voices/${VOICE(n)}.wav` }));
  const changed = {
    ...bundle,
    designedVoices,
    sheets: bundle.sheets.map(sheet => voices[sheet.id] === undefined ? sheet : { ...sheet, voice: { provider: "google", voiceId: `designed:${VOICE(voices[sheet.id]!)}:1` } }),
    productions: bundle.productions.map(production => production.meta.id !== "saltlight" ? production : {
      ...production,
      timeline: { status: "ready", timeline: seedStoryPictureTimeline(production) },
      // The first shot's take, measured as the Studio measures a take when it lands.
      takeMediaInfo: measured ? { ...production.takeMediaInfo, tk_01J8F0000000000000000000B2: { sourceHash: `sha256:${"b".repeat(64)}`, probedAt: "2026-12-18T12:00:00.000Z",
        mediaInfo: { durationSec: 4, hasAudio: true, hasVideo: true, width: 1280, height: 720 } } } : production.takeMediaInfo,
      scenes: production.scenes.map(scene => scene.id !== "sc_04" ? scene : { ...scene, score: { ...scene.score,
        spots: [{ id: "sp_bell", lane: "effect", takeId: "tk_01J8F0000000000000000000B2", atSec: 2.5, what: "A bronze bell under the water", loud: "soft", by: "arke" }] } }),
    }),
  } as unknown as WorldBundle;
  return Object.assign(Object.create(store) as WorldStore, { getBundle: () => changed });
}

function tools(): { runner: FfmpegRunner & { runs: number }; probe: MediaProbe } {
  const runner = { slateFont: "font.ttf", runs: 0, async run(args: string[]) { runner.runs++; await writeFile(args.at(-1)!, PICTURE); } };
  const probe = { async info(path: string) { return path.endsWith(".mp4") ? { durationSec: 19.5, hasVideo: true, hasAudio: true } : { durationSec: 12, hasAudio: true }; } } as unknown as MediaProbe;
  return { runner, probe };
}

describe("a scene's dub, priced", () => {
  it("draws the scene's picture once, sends it with each speaker's voice and the cues' prompt, and prices it by its seconds", async () => {
    const store = await scened(await opened());
    const { runner, probe } = tools();
    const quote = (stem: string) => sceneDubQuote(store, { productionId: "saltlight", sceneId: "sc_04", model: MODEL, landingStem: stem, runner, probe, signal: new AbortController().signal });
    const quoted = await quote("01J8F0000000000000000000A1");
    if ("refusals" in quoted) assert.fail(quoted.refusals.join(" "));
    assert.equal(quoted.inputs.length, 1, "a 19.5 s scene is one part");
    const [job] = quoted.inputs;
    assert.equal(job!.capability, "scene-dub");
    assert.deepEqual(job!.target, { kind: SCENE_DUB_TARGET, id: "sc_04" });
    assert.equal(job!.estimatedMicroUsd, 200_000, "20 whole seconds at $0.60 a minute");
    const media = job!.params.referenceMedia as Array<{ kind: string; file: string; durationSec: number }>;
    assert.deepEqual(media.map(ref => ref.kind), ["video", "audio", "audio"], "the picture, then a voice for each who speaks");
    assert.match(String(job!.params.prompt), /\(reference 1\): A weathered harbour voice, number 0\./);
    assert.match(String(job!.params.prompt), /\n2\.5 A bronze bell under the water, soft\.\n/);
    assert.deepEqual(await readFile(join(store.dir, media[0]!.file)), Buffer.from(PICTURE));
    // Priced again at Approve, the same cut is the same picture: found, not drawn twice.
    const again = await quote("01J8F0000000000000000000A1");
    assert.ok(!("refusals" in again));
    assert.equal(runner.runs, 1);
    assert.deepEqual((again as { inputs: typeof quoted.inputs }).inputs, quoted.inputs);
    // Another card for the same stretch keeps a picture of its own (codex on PR 3731): filing one card's
    // dub takes its picture away, and the other may still be waiting to send.
    const other = await quote("01J8F0000000000000000000A2");
    assert.ok(!("refusals" in other));
    const files = [quoted, other].map(q => ((q as { inputs: typeof quoted.inputs }).inputs[0]!.params.videoReferences as string[])[0]);
    assert.notEqual(files[0], files[1]);
    assert.equal(runner.runs, 2);
  });

  it("refuses a picture that would be silent where a take's sound was never measured, and a voice clip longer than a dub takes (codex on PR 3731)", async () => {
    const { runner, probe } = tools();
    const unmeasured = await sceneDubQuote(await scened(await opened(), undefined, false), { productionId: "saltlight", sceneId: "sc_04", model: MODEL, landingStem: "u", runner, probe, signal: new AbortController().signal });
    assert.ok("refusals" in unmeasured);
    assert.match(unmeasured.refusals.join(" "), /is not measured yet, so the dub would be timed to silence there/);
    // A designed voice's audition of 100 s is past the 30 s a dub takes of one clip.
    const long = { async info(path: string) { return path.endsWith(".mp4") ? { durationSec: 19.5, hasVideo: true, hasAudio: true } : { durationSec: 100, hasAudio: true }; } } as unknown as MediaProbe;
    const store = await scened(await opened());
    const quoted = await sceneDubQuote(store, { productionId: "saltlight", sceneId: "sc_04", model: MODEL, landingStem: "v", runner, probe: long, signal: new AbortController().signal });
    assert.ok("refusals" in quoted);
    assert.match(quoted.refusals.join(" "), /voice clip is 100\.0 s; a dub takes clips of 2 to 30 s/);
  });

  it("says what stands in the way: a speaker with no voice to dub with", async () => {
    const store = await scened(await opened(), { "maren-kest": 0 });
    const { runner, probe } = tools();
    const quoted = await sceneDubQuote(store, { productionId: "saltlight", sceneId: "sc_04", model: MODEL, landingStem: "x", runner, probe, signal: new AbortController().signal });
    assert.ok("refusals" in quoted);
    assert.match(quoted.refusals.join(" "), /has no voice sample or designed voice to dub with/);
    assert.equal(runner.runs, 0, "nothing is drawn for a dub that cannot be sent");
  });
});

describe("a dub's voice rights (codex on PR 3731)", () => {
  it("sends a person's recording only while its right stands, asked again with the bytes that go", async () => {
    const dir = await makeTempWorld(), artifactId = newId("ar");
    const bytes = wav(Array.from({ length: 48000 * 3 }, (_, i) => Math.round(Math.sin(i / 10) * 3000)));
    await mkdir(join(dir, "artifacts"), { recursive: true });
    await writeFile(join(dir, "artifacts/sample.wav"), bytes);
    await writeFile(join(dir, "artifacts/sample.wav.json"), JSON.stringify({ id: artifactId, kind: "audio", file: "sample.wav",
      hash: audioHash(bytes), origin: { by: "user" }, links: [], created: "2026-12-18T12:00:00Z" }));
    const store = await WorldStore.open(dir);
    closeOnCleanup(() => store.close());
    const media = createAudioMediaTools({ async run(tool, args) {
      let stdout = "";
      if (tool === "ffprobe") stdout = JSON.stringify({ format: { duration: "3", format_name: "wav" }, streams: [{
        codec_type: "audio", codec_name: "pcm_s16le", sample_fmt: "s16", sample_rate: "48000", channels: 1, bits_per_sample: 16 }] });
      else if (args[0] === "-version") stdout = "ffmpeg version test\n";
      else await writeFile(args.at(-1)!, bytes);
      return { code: 0, stdout: Buffer.from(stdout), stderr: "", timedOut: false, cancelled: false, outputLimitExceeded: false };
    } });
    const review = await prepareCharacterSample(store, media, { kind: "prepare-character-voice-sample", worldId: store.worldId,
      sheetId: "maren-kest", requestId: ulid(), source: { kind: "artifact", artifactId } });
    const warnings = Object.values(review.provenance.qualityReport.checks).filter(c => c.outcome === "warning").map(c => c.code);
    await acceptCharacterSample(store, { kind: "accept-character-voice-sample", worldId: store.worldId, sheetId: "maren-kest", requestId: ulid(),
      operationId: review.operationId, warningCodes: warnings, singleSpeaker: true, noMusic: true, rightsBasis: "self" });
    const sample = (await readKit(store, "maren-kest"))!.kit.designatedVoiceSample!;
    assert.ok("schemaVersion" in sample);
    const file = `references/maren-kest/${sample.file}`;
    await clearDubVoice(store, file);
    assert.deepEqual((await dubVoices(store, ["maren-kest"], null)).problems, []);
    // Withdrawn, the acknowledgement stays on the sample, and the right is gone all the same.
    await withdrawCharacterSample(store, "maren-kest", sample.provenance.outputHash);
    await assert.rejects(clearDubVoice(store, file, bytes), /audio-rights-required/, "refused at sending, with the bytes that would go");
    assert.match((await dubVoices(store, ["maren-kest"], null)).problems.join(" "), /no right to be sent to a provider/, "and refused when priced");
    await assert.rejects(clearDubVoice(store, "references/maren-kest/voice/sha256-0000.wav"), /changed since this dub was priced/);
    await clearDubVoice(store, "voices/dv_01J8F000000000000000000VC0.wav");
  });
});

describe("a scene's dub, filed", () => {
  it("files each part as it lands, once, on the production's shelf, and raises the world past builds before dubs", async () => {
    const store = await opened();
    await mkdir(join(store.dir, ".staging", "scene-dub", "saltlight"), { recursive: true });
    await writeFile(join(store.dir, ".staging", "scene-dub", "saltlight", "a-0.wav"), Buffer.from("RIFF dub"));
    const input = { worldId: store.worldId, productionId: "saltlight", target: { kind: SCENE_DUB_TARGET, id: "sc_04" }, capability: "scene-dub" as const,
      provider: "fal", model: MODEL.id, estimatedMicroUsd: 200_000, idempotencyKey: "01J8F0000000000000000000K1",
      params: { prompt: "Re-perform the lines.", sceneId: "sc_04", part: 1, parts: 1, fromSec: 0, toSec: 19.5, startFrame: 0, endFrame: 468, voices: ["maren-kest"],
        videoReferences: [".staging/scene-dub/saltlight/gone.mp4"] } };
    const job = { ...input, id: "jb_01J8F0000000000000000000J1", status: "succeeded", landedFiles: [".staging/scene-dub/saltlight/a-0.wav"], providerCostMicroUsd: 195_000 } as unknown as Job;
    await fileLandedDubs(store, "saltlight", "Harbour bells", [input], [job], null);
    const dub = filedDub(store.getBundle(), job.id);
    assert.equal(dub?.generation?.source, "dub");
    if (dub?.generation?.source !== "dub") return;
    assert.deepEqual([dub.generation.name, dub.generation.sceneId, dub.generation.toSec, dub.generation.costMicroUsd], ["Dub · Harbour bells", "sc_04", 19.5, 195_000]);
    assert.ok(store.getBundle().meta.schemaVersion >= SCENE_DUB_SCHEMA_VERSION);
    await fileLandedDubs(store, "saltlight", "Harbour bells", [input], [job], null);
    assert.equal(store.getBundle().artifacts.filter(artifact => artifact.generation?.source === "dub").length, 1, "filed once");
  });

  it("raises the world past builds before dubs when its card is priced, before anything lands (codex on PR 3731)", async () => {
    const store = await opened();
    const before = store.getBundle().meta.schemaVersion;
    assert.ok(before < SCENE_DUB_SCHEMA_VERSION, "the fixture opens below the dub's version");
    const action = ModelWorldChatActionSchema.parse({ kind: "production-audio-generation", productionId: "saltlight", request: { operation: "dub", sceneId: "sc_04" },
      checkReceiptIds: [newId("check")] });
    const quotes = new GenerationQuotes(store, { compile: async () => ({ inputs: [],
      body: { family: "generation", medium: "audio", purpose: "Dub scene 4", prompt: "Re-perform the lines.", references: [], provider: "fal", model: MODEL.id,
        quantity: 1, output: "The scene's sound", cost: "Pending quote" } }) }, { enqueue: async () => undefined, jobs: () => [] });
    await quotes.prepare(action, newId("act"), "2026-12-18T12:00:00.000Z");
    assert.ok(store.getBundle().meta.schemaVersion >= SCENE_DUB_SCHEMA_VERSION, "an older build no longer opens a world holding a dub card it cannot read");
  });

  it("holds a long scene's name to what its record keeps, so a paid dub is never lost from the shelf (codex on PR 3731)", async () => {
    const store = await opened();
    await mkdir(join(store.dir, ".staging", "scene-dub", "saltlight"), { recursive: true });
    await writeFile(join(store.dir, ".staging", "scene-dub", "saltlight", "b-0.wav"), Buffer.from("RIFF dub"));
    const input = { worldId: store.worldId, productionId: "saltlight", target: { kind: SCENE_DUB_TARGET, id: "sc_04" }, capability: "scene-dub" as const,
      provider: "fal", model: MODEL.id, estimatedMicroUsd: 200_000, idempotencyKey: "01J8F0000000000000000000K2",
      params: { prompt: "Re-perform the lines.", sceneId: "sc_04", part: 2, parts: 3, fromSec: 180, toSec: 300, startFrame: 4320, endFrame: 7200, voices: [] } };
    const job = { ...input, id: "jb_01J8F0000000000000000000J2", status: "succeeded", landedFiles: [".staging/scene-dub/saltlight/b-0.wav"] } as unknown as Job;
    await fileLandedDubs(store, "saltlight", "The long night ".repeat(14), [input], [job], null);
    const dub = filedDub(store.getBundle(), job.id);
    assert.ok(dub?.generation?.source === "dub");
    if (dub?.generation?.source !== "dub") return;
    assert.ok(dub.generation.name.length <= 120);
    assert.match(dub.generation.name, /^Dub · The long night .*… · part 2 of 3$/);
  });
});
