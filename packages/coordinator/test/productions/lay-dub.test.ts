import assert from "node:assert/strict";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { basePictureTrack, estimateMicroUsd, newId, seedStoryPictureTimeline, stemFileName, storyTimelineFingerprint, type Job, type ProductionBundle } from "@arke-studio/contracts";
import { SHIPPED_MANIFEST } from "@arke-studio/providers";
import type { MediaProbe } from "../../src/media/probe.js";
import { LAY_DUB_TARGET, layDubOnCut, type LayDubDeps } from "../../src/productions/lay-dub.js";
import { checkSceneDub, decodeLane, drawLaneLevels, moveDubEffect, placedOnsets } from "../../src/productions/dub-check.js";
import { applySceneCommand } from "../../src/productions/scene-commands.js";
import { renderSceneWatch } from "../../src/productions/scene-watch.js";
import type { FfmpegRunner } from "../../src/takes/export.js";
import type { AgentMediaTools } from "../../src/media/agent-media-tools.js";
import type { WorldBundle } from "@arke-studio/contracts";
import { fileLandedDubs, SCENE_DUB_TARGET, sceneBoardFor } from "../../src/productions/scene-dub.js";
import { applyTimelineCommand } from "../../src/productions/timeline.js";
import type { EnqueueInput } from "../../src/queue/dispatcher.js";
import { DUB_STEMS_SCHEMA_VERSION } from "../../src/world/commit.js";
import { readWorldMeta } from "../../src/world/scan.js";
import { WorldStore } from "../../src/world/store.js";
import { closeOnCleanup } from "../tmp.js";
import { makeTempWorld } from "../world/helpers.js";

/*
 * Lay on Cut (design turn 294, step 5): a scene's filed dub split into its voices, effects and room,
 * each filed and laid on a track of its own with the takes' sound muted, as one edit. The queue, the
 * encoder and the probe are stand-ins: nothing is sent, and each split answers as fal's toast split
 * and night split did, a track for each thing heard.
 */

const PRODUCTION = "saltlight", SCENE = "sc_04";
const row = SHIPPED_MANIFEST.models.find(model => model.id === "seed-audio-1.5-separation")!;
const productionOf = (store: WorldStore): ProductionBundle => store.getBundle().productions.find(p => p.meta.id === PRODUCTION)!;
const timelineOf = (store: WorldStore) => {
  const timeline = productionOf(store).timeline;
  assert.ok(timeline?.status === "ready");
  return timeline.timeline;
};

/** The fixture's story on a saved Cut, and scene 4 dubbed against it as one part, filed as the dub card files it. */
async function dubbed(tracks: Array<{ type: string; description: string }>) {
  const store = await WorldStore.open(await makeTempWorld(), { clock: () => "2026-12-18T12:00:00.000Z" });
  closeOnCleanup(() => store.close());
  // The story's shots on a saved Cut, each take where the story puts it (a story's Cut starts empty).
  await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: null, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
    commands: basePictureTrack(seedStoryPictureTimeline(productionOf(store)))!.clips.map(clip => ({ kind: "place" as const, trackId: "tr_picture" as const, clip })) });
  const read = sceneBoardFor(store, PRODUCTION, SCENE);
  assert.ok(read.ok, "the scene is on the Cut");
  const { board } = read;
  await mkdir(join(store.dir, ".staging", "scene-dub", PRODUCTION), { recursive: true });
  await writeFile(join(store.dir, ".staging", "scene-dub", PRODUCTION, "a-0.wav"), Buffer.from("RIFF the dub"));
  const input = { worldId: store.worldId, productionId: PRODUCTION, target: { kind: SCENE_DUB_TARGET, id: SCENE }, capability: "scene-dub" as const,
    provider: "fal", model: "seed-audio-1.5-dub", estimatedMicroUsd: 200_000, idempotencyKey: "01J8F0000000000000000000K1",
    params: { prompt: "Re-perform the lines.", sceneId: SCENE, part: 1, parts: 1, fromSec: 0, toSec: board.sec, startFrame: board.startFrame, endFrame: board.endFrame,
      voices: [], videoReferences: [".staging/scene-dub/saltlight/gone.mp4"] } };
  const dubJob = { ...input, id: "jb_01J8F0000000000000000000J1", status: "succeeded", landedFiles: [".staging/scene-dub/saltlight/a-0.wav"], providerCostMicroUsd: 195_000 } as unknown as Job;
  await fileLandedDubs(store, PRODUCTION, "Harbour bells", [input], [dubJob], null);
  const dub = store.getBundle().artifacts.find(artifact => artifact.generation?.source === "dub")!;

  const sent: EnqueueInput[] = [], encoded: string[][] = [];
  const probe: MediaProbe = { durationSec: async () => board.sec, info: async () => ({ durationSec: board.sec + 0.02, hasAudio: true }) };
  const deps: LayDubDeps = {
    worldId: store.worldId, models: SHIPPED_MANIFEST.models, mediaProbe: probe,
    ffmpeg: { slateFont: "", run: async (args) => { encoded.push(args); await writeFile(args.at(-1)!, "the encoder's output"); } },
    enqueue: async (input) => {
      sent.push(input);
      await mkdir(join(store.dir, input.landing!.dir), { recursive: true });
      for (const [index, track] of tracks.entries()) await writeFile(join(store.dir, input.landing!.dir, stemFileName(index, track.type, track.description, "wav")), `RIFF ${track.type}`);
      return newId("jb");
    },
    waitForJob: async (jobId) => {
      const input = sent.at(-1)!;
      return { id: jobId, status: "succeeded", target: input.target, worldId: input.worldId, productionId: input.productionId, model: input.model,
        params: input.params, estimatedMicroUsd: input.estimatedMicroUsd, providerCostMicroUsd: 21_000,
        landedFiles: tracks.map((track, index) => `${input.landing!.dir}/${stemFileName(index, track.type, track.description, "wav")}`) } as unknown as Job;
    },
  };
  return { store, board, dub, sent, encoded, deps };
}

const NIGHT = [
  { type: "speaker", description: "Human voices: conversation and laughter of a man and a woman" },
  { type: "sfx", description: "A bronze bell under the water" },
  { type: "sfx", description: "Footsteps on the boards" },
  { type: "sfx", description: "Background ambience: the harbour at night, water and gulls" },
];

describe("Lay on Cut (design turn 294, step 5)", () => {
  it("prices the split by the dub's seconds and sends nothing until pressed with the token", async () => {
    const { store, board, sent, deps } = await dubbed(NIGHT);
    const quoted = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    assert.equal(quoted.quote.estimatedMicroUsd, estimateMicroUsd(row, { durationSec: Math.ceil(board.sec) }), "the dub's whole seconds at five cents a minute");
    assert.equal((await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: "not-the-token" }, deps)).disposition, "quoted", "another price is quoted again, never sent");
    assert.equal(sent.length, 0);
  });

  it("splits the dub, files its voices, effects and room, and lays them beside the scene's takes, muted and kept, as one edit", async () => {
    const { store, board, dub, sent, encoded, deps } = await dubbed(NIGHT);
    const quoted = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    const revision = timelineOf(store).revision;
    const made = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: quoted.quote.token }, deps);
    assert.deepEqual(made, { disposition: "made", music: false, placed: true });

    // One split, of the dub as MP3, named with the scene's cues, landing in a folder of its own.
    const [input] = sent;
    assert.deepEqual([sent.length, input!.capability, input!.provider, input!.model, input!.target], [1, "sound-separation", "fal", row.id, { kind: LAY_DUB_TARGET, id: SCENE }]);
    assert.equal(input!.params["dubArtifactId"], dub.id);
    assert.match(String(input!.params["prompt"]), /^Split this recording into separate tracks[^]*\nRoom tone: [^]*Keep any music as a track of its own\.$/, "the prompt made by code (its cues' words are the contract's test)");
    assert.equal(encoded[0]![encoded[0]!.indexOf("-i") + 1], join(store.dir, "artifacts", dub.file));
    assert.equal(encoded[0]![encoded[0]!.indexOf("-c:a") + 1], "libmp3lame");
    // The two effect tracks are mixed into one file; the voices and the room are filed as they came.
    const mix = encoded.find(args => args.includes("-filter_complex"))!;
    assert.equal(mix[mix.indexOf("-filter_complex") + 1], "amix=inputs=2:duration=longest:normalize=0");

    const order = ["dialogue", "effects", "room"];
    const stems = store.getBundle().artifacts.filter(artifact => artifact.generation?.source === "stem")
      .sort((a, b) => order.indexOf(a.generation?.source === "stem" ? a.generation.kept : "") - order.indexOf(b.generation?.source === "stem" ? b.generation.kept : ""));
    const title = productionOf(store).scenes.find(scene => scene.id === SCENE)!.title;
    assert.deepEqual(stems.map(stem => stem.generation?.source === "stem" ? [stem.generation.kept, stem.generation.from, stem.generation.name] : null), [
      ["dialogue", { kind: "artifact", artifactId: dub.id }, `${title} · dub voices`],
      ["effects", { kind: "artifact", artifactId: dub.id }, `${title} · dub effects`],
      ["room", { kind: "artifact", artifactId: dub.id }, `${title} · dub room`],
    ]);
    const costs = stems.map(stem => stem.generation?.source === "stem" ? stem.generation.costMicroUsd : null);
    assert.deepEqual(costs, [21_000, 0, 0], "the split is one purchase, counted once");
    assert.ok((await readWorldMeta(store.dir)).schemaVersion >= DUB_STEMS_SCHEMA_VERSION, "a build before dub stems no longer opens the world");
    await assert.rejects(access(join(store.dir, String((input!.params["referenceMedia"] as Array<{ file: string }>)[0]!.file))), "the MP3 sent is let go");
    await assert.rejects(access(join(store.dir, input!.landing!.dir)), "the landed tracks and the mix are let go");

    const timeline = timelineOf(store);
    assert.equal(timeline.revision, revision + 1, "one revision");
    const on = (kind: string, name?: string) => timeline.tracks.find(track => track.kind === kind && (name === undefined || track.name.startsWith(name)))!.clips;
    const ids = Object.fromEntries(stems.map(stem => [stem.generation?.source === "stem" ? stem.generation.kept : "", stem.id]));
    assert.deepEqual(on("dialogue").map(clip => [clip.startFrame, clip.durationFrames, clip.source.kind === "artifact" ? clip.source.artifactId : null]),
      [[board.startFrame, board.endFrame - board.startFrame, ids.dialogue]]);
    assert.deepEqual(on("audio", "Effects").map(clip => clip.source.kind === "artifact" ? clip.source.artifactId : null), [ids.effects]);
    assert.deepEqual(on("ambience").map(clip => clip.source.kind === "artifact" ? clip.source.artifactId : null), [ids.room]);
    const inScene = basePictureTrack(timeline)!.clips.filter(clip => clip.startFrame < board.endFrame && clip.startFrame + clip.durationFrames > board.startFrame);
    assert.ok(inScene.length > 0 && inScene.every(clip => clip.audio === "mute"), "the takes' own sound is muted, not deleted");
    assert.ok(basePictureTrack(timeline)!.clips.some(clip => clip.startFrame >= board.endFrame && clip.audio !== "mute"), "the next scene's takes keep theirs");

    // Laid once: a second press says so, and spends nothing.
    await assert.rejects(layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps), /dub is on the Cut already/);
    assert.equal(sent.length, 1);
    // One Undo takes it all back, and the lanes stay on the shelf; laying again splits nothing.
    await applyTimelineCommand(store, PRODUCTION, { kind: "undo", baseRevision: timelineOf(store).revision });
    assert.ok(!timelineOf(store).tracks.some(track => track.clips.some(clip => clip.source.kind === "artifact" && Object.values(ids).includes(clip.source.artifactId))));
    const relaid = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(relaid.disposition === "quoted");
    assert.equal(relaid.quote.estimatedMicroUsd, 0, "the split is on the shelf: laying it again costs nothing");
    assert.deepEqual(await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: relaid.quote.token }, deps), { disposition: "made", music: false, placed: true });
    assert.equal(sent.length, 1);
  });

  it("says music the dub was told not to play, and leaves it off the Cut", async () => {
    const { store, deps } = await dubbed([...NIGHT, { type: "bgm", description: "All background music" }]);
    const quoted = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    assert.deepEqual(await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: quoted.quote.token }, deps), { disposition: "made", music: true, placed: true });
    assert.equal(timelineOf(store).tracks.filter(track => track.kind === "music").flatMap(track => track.clips).length, 0);
  });

  it("refuses a scene with no dub, and one recut to another length since its dub", async () => {
    const { store, deps } = await dubbed(NIGHT);
    const other = productionOf(store).scenes.find(scene => scene.id !== SCENE)!.id;
    await assert.rejects(layDubOnCut(store, PRODUCTION, { sceneId: other, quoteOnly: true }, deps), /has no dub to lay\. Dub it first\./);
    // The scene's last shot made half a second shorter: everything after the change would play off its picture.
    const { board } = sceneBoardFor(store, PRODUCTION, SCENE) as { board: { startFrame: number; endFrame: number } };
    const last = basePictureTrack(timelineOf(store))!.clips.filter(clip => clip.startFrame >= board.startFrame && clip.startFrame < board.endFrame).at(-1)!;
    await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timelineOf(store).revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
      commands: [{ kind: "trim", clipId: last.id, edge: "end", deltaFrames: -12 }] });
    await assert.rejects(layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps), /when it was dubbed and is .+ now\. Dub it again\./);
  });
});

describe("the checks after a dub (design turn 294, rule 9)", () => {
  it("ticks each line heard with its words and each effect on its frame, says one off by how many frames, and a sound no cue asked for", async () => {
    const { store: real, deps } = await dubbed(NIGHT);
    const quoted = await layDubOnCut(real, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    await layDubOnCut(real, PRODUCTION, { sceneId: SCENE, quoteToken: quoted.quote.token }, deps);
    // Three cues on the scene's first take: a crack, a slam, and the room under it all.
    const first = (sceneBoardFor(real, PRODUCTION, SCENE) as { board: { shots: Array<{ atSec: number; clock?: { takeId: string; inSec: number; speed: number } }> } }).board.shots[0]!;
    const take = first.clock!.takeId, at = (sec: number) => first.clock!.inSec + sec * first.clock!.speed;
    const spots = [
      { id: "sp_crack", lane: "effect", takeId: take, atSec: at(1), what: "A bottle cracks", by: "arke" },
      { id: "sp_slam", lane: "effect", takeId: take, atSec: at(2.5), what: "A door slams", by: "arke" },
      { id: "sp_room", lane: "room", takeId: take, atSec: at(0), what: "The harbour at night", by: "arke" },
    ];
    const bundle = real.getBundle();
    const spotted = { ...bundle, productions: bundle.productions.map(production => production.meta.id !== PRODUCTION ? production : { ...production,
      scenes: production.scenes.map(scene => scene.id !== SCENE ? scene : { ...scene, score: { ...scene.score, spots } }) }) } as unknown as WorldBundle;
    const store = Object.assign(Object.create(real) as WorldStore, { getBundle: () => spotted });
    const { board } = sceneBoardFor(store, PRODUCTION, SCENE) as unknown as { board: { sec: number; lanes: Array<{ lines: Array<{ key: string; text: string; atSec: number; endSec: number }> }>; cues: Array<{ spot: { id: string }; atSec?: number }> } };
    const cueAt = (id: string) => board.cues.find(cue => cue.spot.id === id)!.atSec!;
    const lines = board.lanes.flatMap(lane => lane.lines);
    assert.ok(lines.length >= 2, "the fixture's scene has lines to hear");

    // The dub's lanes as the split filed them: a voice under every line, the crack a frame late, the
    // slam half a second late, a louder knock where nothing asked for one, and the room low throughout.
    const fill = (rate: number, spans: Array<[number, number]>, sample: (i: number) => number) => {
      const pcm = new Float32Array(Math.ceil(board.sec * rate));
      for (const [from, to] of spans) for (let i = Math.max(0, Math.floor(from * rate)); i < Math.min(pcm.length, Math.floor(to * rate)); i++) pcm[i] = sample(i);
      return pcm;
    };
    let seed = 7; const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 * 2 - 1; };
    const knock = board.sec - 0.6;
    // The second line is never said: it follows a line that is, and must not be heard in that line's voice (codex on PR 3775).
    const silent = lines[1]!;
    const whole = (path: string, rate: number) =>
        path.includes("dub-voices") ? fill(rate, lines.filter(line => line !== silent).map(line => [line.atSec, line.endSec]), i => 0.3 * Math.sin(2 * Math.PI * 150 * i / rate))
          : path.includes("dub-effects") ? (() => {
            const pcm = fill(rate, [[cueAt("sp_crack") + 1 / 24, cueAt("sp_crack") + 1 / 24 + 0.02], [cueAt("sp_slam") + 0.5, cueAt("sp_slam") + 0.52]], () => 0.5 * noise());
            for (let i = Math.floor(knock * rate); i < Math.floor((knock + 0.02) * rate); i++) pcm[i] = noise();
            return pcm;
          })()
          : fill(rate, [[0, board.sec]], () => 0.01 * noise());
    const tools = {
      probe: async () => ({ durationSec: board.sec, streams: [{ index: 0, kind: "audio", codec: "pcm_s16le", durationSec: board.sec, startTimeSec: 0 }] }),
      // As the Studio's own decoder: a window of at most a minute, from where it is asked.
      monoAudio: async (path: string, _stream: unknown, from: number, to: number, rate: number) => {
        assert.ok(to - from <= 60, "a decode reads at most a minute");
        return whole(path, rate).slice(Math.round(from * rate), Math.round(to * rate));
      },
      speechAudio: async (_path: string, _stream: unknown, from: number, to: number) => ({ bytes: new TextEncoder().encode(String((from + to) / 2)), durationSec: to - from }),
    } as unknown as AgentMediaTools;
    const heardAt = (bytes: Uint8Array) => Number(new TextDecoder().decode(bytes));
    const transcribe = async (bytes: Uint8Array) => {
      const line = lines.find(candidate => candidate.atSec <= heardAt(bytes) && heardAt(bytes) <= candidate.endSec)!;
      return line === lines[0] ? "something else entirely" : line.text;
    };
    const check = await checkSceneDub(store, PRODUCTION, SCENE, { tools, transcribe, mediaProbe: null, signal: new AbortController().signal });
    assert.ok(check !== null);
    assert.equal(check.wordsChecked, true);
    assert.deepEqual(check.lines.map(line => [line.key, line.heard, line.words]),
      lines.map((line, index) => [line.key, line !== silent, line === silent ? "unchecked" : index === 0 ? "wrong" : "right"]));
    assert.equal(check.lines[0]!.said, "something else entirely");
    assert.ok(check.lines.every(line => line.voice === "unchecked"), "no voice was given for the fixture's speakers, so no register to hold them to");
    const crack = check.effects.find(effect => effect.spotId === "sp_crack")!, slam = check.effects.find(effect => effect.spotId === "sp_slam")!;
    assert.deepEqual([crack.heard, crack.offsetFrames], [true, 1], "the crack a frame late: on its cue, within three");
    assert.deepEqual([slam.heard, slam.offsetFrames], [true, 12], "the slam half a second late");
    assert.deepEqual(check.room, [{ spotId: "sp_room", heard: true }]);
    // Each lane's sound on the scene's clock, as the board draws it under its cues (294d).
    const levels = check.levels!, step = (sec: number) => Math.floor(sec / levels.stepSec + 1e-9);
    assert.equal(levels.stepSec, 0.1);
    assert.equal(levels.voices!.length, Math.ceil(board.sec / 0.1 - 1e-9));
    assert.ok(levels.voices![step(lines[0]!.atSec + 0.05)]! > 0.7, "the voice under its line, a tone at −13.5 dBFS");
    assert.equal(levels.voices![step(silent.atSec + 0.05)], 0, "the silent line draws nothing");
    assert.ok(levels.effects![step(cueAt("sp_slam") + 0.5)]! > levels.effects![step(cueAt("sp_slam") + 2)]!, "the slam where it sounds");
    assert.ok(levels.room!.every(level => level > 0 && level < 0.5), "the room low throughout");
    assert.ok(check.unasked.some(sound => sound.lane === "effects" && Math.abs(sound.atSec - knock) < 0.1), "the knock no cue asked for");
    // No dub split, nothing to check.
    assert.equal(await checkSceneDub(store, PRODUCTION, productionOf(store).scenes.find(scene => scene.id !== SCENE)!.id, { tools, mediaProbe: null, signal: new AbortController().signal }).catch(() => null), null);
  });
});

describe("the checks after a dub, at their edges (codex on PR 3775)", () => {
  async function laid() {
    const { store, deps } = await dubbed(NIGHT);
    const quoted = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: quoted.quote.token }, deps);
    const { board } = sceneBoardFor(store, PRODUCTION, SCENE) as unknown as { board: { sec: number; startFrame: number; endFrame: number; lanes: Array<{ lines: unknown[] }> } };
    return { store, board };
  }
  const steady = (sec: number) => ({
    probe: async () => ({ durationSec: sec, streams: [{ index: 0, kind: "audio", codec: "pcm_s16le", durationSec: sec, startTimeSec: 0 }] }),
    // Voice from end to end, with no quiet to hang a level from; the other lanes silent.
    monoAudio: async (path: string, _stream: unknown, from: number, to: number, rate: number) => Float32Array.from({ length: Math.round((to - from) * rate) },
      (_, i) => path.includes("dub-voices") ? 0.3 * Math.sin(2 * Math.PI * 150 * (from + i / rate)) : 0),
  }) as unknown as AgentMediaTools;

  it("hears the lines of a lane that is voice from end to end", async () => {
    const { store, board } = await laid();
    const check = await checkSceneDub(store, PRODUCTION, SCENE, { tools: steady(board.sec), mediaProbe: null, signal: new AbortController().signal });
    assert.ok(check !== null && check.lines.length > 0);
    assert.ok(check.lines.every(line => line.heard), "every line heard, though the lane has no quiet");
    assert.equal(check.wordsChecked, false, "no transcriber, so the words are not checked");
  });

  it("refuses to check a dub against a scene recut to another length since", async () => {
    const { store, board } = await laid();
    const last = basePictureTrack(timelineOf(store))!.clips.filter(clip => clip.startFrame >= board.startFrame && clip.startFrame < board.endFrame).at(-1)!;
    await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timelineOf(store).revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
      commands: [{ kind: "trim", clipId: last.id, edge: "end", deltaFrames: -12 }] });
    await assert.rejects(checkSceneDub(store, PRODUCTION, SCENE, { tools: steady(board.sec), mediaProbe: null, signal: new AbortController().signal }),
      /when it was dubbed and is .+ now\. Dub it again\./);
  });
});

describe("a dub lane decoded for the checks", () => {
  it("reads a lane of two and a half minutes a minute at a time, each piece on the lane's own clock (codex on PR 3775)", async () => {
    const asked: Array<[number, number]> = [];
    const rate = 100;
    const tools = { monoAudio: async (_path: string, _stream: unknown, from: number, to: number) => {
      asked.push([from, to]);
      assert.ok(to - from <= 60);
      return Float32Array.from({ length: Math.round((to - from) * rate) }, (_, i) => from + i / rate);
    } } as unknown as AgentMediaTools;
    const pcm = await decodeLane(tools, { path: "lane.wav", stream: { index: 0 } as never, durationSec: 150 }, rate, new AbortController().signal);
    assert.deepEqual(asked, [[0, 60], [60, 120], [120, 150]]);
    assert.equal(pcm.length, 15_000);
    for (const sec of [0, 59.99, 60, 119.5, 149.99]) assert.ok(Math.abs(pcm[Math.round(sec * rate)]! - sec) < 1e-3, `the sample at ${sec} s is the lane's own`);
  });
});

describe("a dub's sound moved onto its cue on the Cut (design turn 294, rule 9)", () => {
  it("moves a crack half a second late onto its frame, is judged there and says it was moved, and moves it back", async () => {
    const { store, deps } = await dubbed(NIGHT);
    const quoted = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: quoted.quote.token }, deps);
    // The crack cued a second into the scene's first take, written to the scene as the Sound view writes it.
    const read = sceneBoardFor(store, PRODUCTION, SCENE) as unknown as { board: { sec: number; startFrame: number; shots: Array<{ clock?: { takeId: string; inSec: number; speed: number } }> } };
    const clock = read.board.shots[0]!.clock!;
    const scene = productionOf(store).scenes.find(candidate => candidate.id === SCENE)!;
    await applySceneCommand(store, { productionId: PRODUCTION, sceneFile: productionOf(store).sceneFiles[SCENE]!, sceneId: SCENE, baseVersion: scene.version,
      command: { kind: "set-score", score: { spots: { sp_crack: { lane: "effect", takeId: clock.takeId, atSec: clock.inSec + 1 * clock.speed, what: "A bottle cracks" } } } } });
    const { board } = sceneBoardFor(store, PRODUCTION, SCENE) as unknown as { board: { sec: number; startFrame: number; cues: Array<{ spot: { id: string }; atSec?: number }> } };
    const crack = board.cues.find(cue => cue.spot.id === "sp_crack")!.atSec!;
    // The dub's effects lane: the crack half a second (12 frames) after its cue, and silence round it.
    let seed = 3; const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 * 2 - 1; };
    const lane = (rate: number) => {
      const pcm = new Float32Array(Math.ceil(board.sec * rate));
      for (let i = Math.floor((crack + 0.5) * rate); i < Math.floor((crack + 0.52) * rate); i++) pcm[i] = 0.5 * noise();
      return pcm;
    };
    const tools = {
      probe: async () => ({ durationSec: board.sec, streams: [{ index: 0, kind: "audio", codec: "pcm_s16le", durationSec: board.sec, startTimeSec: 0 }] }),
      monoAudio: async (path: string, _stream: unknown, from: number, to: number, rate: number) =>
        (path.includes("dub-effects") ? lane(rate) : new Float32Array(Math.ceil(board.sec * rate))).slice(Math.round(from * rate), Math.round(to * rate)),
    } as unknown as AgentMediaTools;
    const signal = new AbortController().signal;
    const effect = async () => (await checkSceneDub(store, PRODUCTION, SCENE, { tools, mediaProbe: null, signal }))!.effects.find(candidate => candidate.spotId === "sp_crack")!;
    // Where the board draws the crack's sound: the loudest tenth of the effects lane (codex on PR 3780).
    const drawnAt = async () => {
      const levels = (await checkSceneDub(store, PRODUCTION, SCENE, { tools, mediaProbe: null, signal }))!.levels!.effects!;
      return levels.indexOf(Math.max(...levels)) / 10;
    };

    assert.deepEqual(await effect(), { spotId: "sp_crack", heard: true, offsetFrames: 12 }, "half a second late, where the dub put it");
    assert.ok(Math.abs(await drawnAt() - (crack + 0.5)) < 0.15, "drawn half a second after its cue");
    const revision = timelineOf(store).revision;
    assert.deepEqual(await moveDubEffect(store, PRODUCTION, SCENE, "sp_crack", false, { tools, signal }), { frames: -12 });
    assert.equal(timelineOf(store).revision, revision + 1, "one edit");
    assert.deepEqual(await effect(), { spotId: "sp_crack", heard: true, offsetFrames: 0, movedFrames: -12 }, "on its frame now, and said to be moved");
    assert.ok(Math.abs(await drawnAt() - crack) < 0.15, "and drawn on it, where the Cut now plays it");
    await assert.rejects(moveDubEffect(store, PRODUCTION, SCENE, "sp_crack", false, { tools, signal }), /It is on its frame/);

    assert.deepEqual(await moveDubEffect(store, PRODUCTION, SCENE, "sp_crack", true, { tools, signal }), { frames: 12 });
    assert.deepEqual(await effect(), { spotId: "sp_crack", heard: true, offsetFrames: 12 }, "back where the dub put it");
    await assert.rejects(moveDubEffect(store, PRODUCTION, SCENE, "sp_crack", true, { tools, signal }), /plays where the dub put it/);
  });
});

describe("a lane's sounds where the Cut plays them", () => {
  it("places a sound in every clip that plays it, moved by each clip's shift, and drops one no clip plays (codex on PR 3779)", () => {
    const piece = (clipId: string, startFrame: number, durationFrames: number, sourceInFrames: number) =>
      ({ clipId: clipId as `cl_${string}`, startFrame, durationFrames, sourceInFrames, shiftFrames: startFrame - sourceInFrames });
    // The lane laid at frame 0, then its first second duplicated to frame 240.
    const pieces = [piece("cl_a", 0, 120, 0), piece("cl_b", 240, 24, 0)];
    const placed = placedOnsets([{ sec: 0.5, strength: 3 }, { sec: 6, strength: 2 }], pieces, 24);
    assert.deepEqual(placed.map(onset => [onset.sec, onset.piece?.clipId]), [[0.5, "cl_a"], [10.5, "cl_b"]], "the sound at 0.5 s plays twice; the one at 6 s in no clip");
    assert.deepEqual(placedOnsets([{ sec: 6, strength: 2 }], null, 24).map(onset => onset.sec), [6], "a lane not on the Cut is judged where the dub put it");
  });
});

describe("watching a scene with its dub, and with its takes' own sound (design turn 294d)", () => {
  it("draws the scene as the Cut plays it, kept until the Cut changes, and refuses Original while the takes' sound is unmeasured", async () => {
    const { store, deps } = await dubbed(NIGHT);
    const quoted = await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteOnly: true }, deps);
    assert.ok(quoted.disposition === "quoted");
    await layDubOnCut(store, PRODUCTION, { sceneId: SCENE, quoteToken: quoted.quote.token }, deps);
    const runs: string[][] = [];
    const runner = { slateFont: "", async run(args: string[]) { runs.push(args); await writeFile(args.at(-1)!, "a drawing of the scene"); } } as unknown as FfmpegRunner;
    const signal = new AbortController().signal;
    const voices = store.getBundle().artifacts.find(artifact => artifact.generation?.source === "stem" && artifact.generation.kept === "dialogue")!;

    const dub = await renderSceneWatch(store, PRODUCTION, SCENE, "dub", runner, signal);
    assert.match(dub.file, /^\.staging\/scene-watch\/saltlight\/sc_04-dub-[0-9a-f]{16}\.mp4$/);
    await access(join(store.dir, dub.file));
    assert.ok(runs[0]!.some(arg => arg.includes(voices.file)), "the dub's voices play in it, as the Cut plays them");
    assert.deepEqual(await renderSceneWatch(store, PRODUCTION, SCENE, "dub", runner, signal), dub, "the same Cut is the same drawing");
    assert.equal(runs.length, 1, "drawn once");

    // Original takes the dub off and lets the takes play their own sound, which this fixture never measured.
    await assert.rejects(renderSceneWatch(store, PRODUCTION, SCENE, "original", runner, signal), /is not measured yet, so it would play silent/);
    assert.ok(timelineOf(store).tracks.some(track => track.clips.some(clip => clip.source.kind === "artifact" && clip.source.artifactId === voices.id)), "the Cut itself keeps its dub");

    // A Cut changed is drawn again, and the older drawing of the same stretch let go.
    await applyTimelineCommand(store, PRODUCTION, { kind: "commands", baseRevision: timelineOf(store).revision, sourceFingerprint: storyTimelineFingerprint(productionOf(store)),
      commands: [{ kind: "set-clip-gain", clipId: timelineOf(store).tracks.find(track => track.kind === "dialogue")!.clips[0]!.id, gainDb: -3 }] });
    const louder = await renderSceneWatch(store, PRODUCTION, SCENE, "dub", runner, signal);
    assert.notEqual(louder.file, dub.file);
    await assert.rejects(access(join(store.dir, dub.file)), "the older drawing is gone");
  });
});

describe("a lane drawn on the board's steps", () => {
  it("draws a clip shorter than a step, and the last sliver of a longer one (codex on PR 3783)", () => {
    const rate = 1000, loud = Float32Array.from({ length: 2 * rate }, (_, i) => 0.5 * Math.sin(i));
    // A two-frame clip at 24 fps (0.083 s) from half a second into the file, where the dub put it.
    const short = Array.from({ length: 20 }, () => 0);
    drawLaneLevels(short, loud, rate, [{ sourceInFrames: 12, durationFrames: 2, shiftFrames: 0 }], 0, 24);
    assert.deepEqual(short.flatMap((level, index) => level > 0 ? [index] : []), [5], "drawn in the one step it plays in");
    // A clip of 1.25 s: its last step holds only 0.05 s of it, and is still drawn.
    const long = Array.from({ length: 20 }, () => 0);
    drawLaneLevels(long, loud, rate, [{ sourceInFrames: 0, durationFrames: 30, shiftFrames: 0 }], 0, 24);
    assert.deepEqual(long.flatMap((level, index) => level > 0 ? [index] : []), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

