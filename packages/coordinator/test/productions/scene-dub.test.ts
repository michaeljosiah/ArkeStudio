import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { seedStoryPictureTimeline, type Job, type ManifestModel, type WorldBundle } from "@arke-studio/contracts";
import { fileLandedDubs, filedDub, sceneDubQuote, SCENE_DUB_TARGET } from "../../src/productions/scene-dub.js";
import { SCENE_DUB_SCHEMA_VERSION } from "../../src/world/commit.js";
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
async function scened(store: WorldStore, voices: Record<string, number> = { "maren-kest": 0, "bray-half-hitch": 1 }): Promise<WorldStore> {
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
});
