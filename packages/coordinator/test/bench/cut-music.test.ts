import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  ClientMessageSchema, cutMusicComposer, fitSceneMusic, pcm16WavHeader, placeSceneMusic,
  productionFrameRate, seedStoryPictureTimeline, storyTimelineFingerprint, ulid, type DomainEvent,
} from "@arke-studio/contracts";
import { AceMusicClient, SHIPPED_MANIFEST } from "@arke-studio/providers";
import { BenchStore, sessionDir } from "../../src/bench/store.js";
import { Coordinator } from "../../src/coordinator.js";
import { devCipher } from "../../src/credentials/dev-cipher.js";
import { FsWorldProvider } from "../../src/world/provider.js";
import { makeTempRoot, WORLD_ID } from "../world/helpers.js";

it("generates local scene takes in the background, files only the chosen one and adds it in one Cut revision", async () => {
  const { root, worldDir } = await makeTempRoot();
  const provider = new FsWorldProvider(root, { clock: () => "2026-12-13T12:00:00.000Z" });
  await provider.loadWorld(WORLD_ID);
  const events: DomainEvent[] = [];
  const submitted: unknown[] = [];
  const audio = new Uint8Array(48000 * 4 * 10 + 44);
  audio.set(pcm16WavHeader(audio.length - 44, 48000, 2));
  const client = new AceMusicClient(async (url, init) => {
    assert.ok(url.startsWith("http://127.0.0.1:23765/api/"));
    if (url.endsWith("/identity")) return Response.json({ service: "acemusic" });
    if (url.endsWith("/info")) return Response.json({ readiness: "ready" });
    if (url.endsWith("/sessions")) {
      submitted.push(JSON.parse(String(init?.body)));
      return Response.json({ id: String(submitted.length).padStart(32, "0") });
    }
    if (url.endsWith("/wav")) return new Response(audio);
    return Response.json({ id: url.split("/").at(-1), status: "complete" });
  });
  const coordinator = new Coordinator({
    provider, adapter: null, appVersion: "test", appRoot: root, changeLogPath: join(root, "logs", "changes.jsonl"),
    cipher: devCipher(), credentialsFileName: "credentials.dev.dat", manifest: SHIPPED_MANIFEST,
    dispatchClients: { acemusic: client }, observeEvent: event => events.push(event),
    mediaProbe: { durationSec: async () => 10, info: async () => ({ durationSec: 10, hasAudio: true }) },
  });
  try {
    await coordinator.start(0);
    const send = (message: unknown) => coordinator.dispatch(ClientMessageSchema.parse(message));
    const bundle = () => provider.openStore!()!.getBundle();
    const production = () => bundle().productions.find(p => p.meta.id === "saltlight")!;
    const initial = production();
    const artifactCount = bundle().artifacts.length;
    const frameRate = productionFrameRate(initial.meta);
    const window = { frameRate, startFrame: frameRate, frames: 3 * frameRate, port: 23765, seed: 42, sceneId: initial.scenes[0]!.id };
    const requestId = ulid();
    const sessionId = `sess_${requestId}` as const;
    const store = new BenchStore(sessionDir(worldDir, sessionId));
    const composer = cutMusicComposer(window, "Subtle strings", 2);
    const message = { kind: "bench-dispatch", worldId: WORLD_ID, sessionId, requestId, composer, cutMusic: { productionId: initial.meta.id, window } };
    const report = () => JSON.stringify(events.filter(e => e.type === "queue.enqueue-result" || e.type === "command.failed")).slice(-1400);
    await send({ ...message, composer: { ...composer, provider: "fal" } });
    assert.ok(!(await store.fold()));
    await send(message);
    await send(message);
    for (let i = 0; i < 200; i++) {
      const batch = await store.fold();
      if (!batch || batch.takes.every(t => t.media || t.error)) break;
      await delay(100);
    }
    const batch = await store.fold();
    assert.equal(batch?.takes.length, 2, report());
    assert.ok(batch?.takes.every(t => t.media && t.status === "succeeded"), report() + JSON.stringify(batch?.takes.map(t => [t.status, t.error])));
    assert.deepEqual(submitted, [42, 43].map(seed => ({
      caption: "Subtle strings", seed, lyrics: "", duration: 10, max_duration: 10, batch: 1, concurrency: 1,
    })));
    assert.equal(bundle().artifacts.length, artifactCount);
    assert.deepEqual(production().timeline, initial.timeline);
    await send({ kind: "bench-keep", worldId: WORLD_ID, sessionId, requestId: ulid(), takeId: batch.takes[1]!.id });
    const kept = (await store.fold())!.takes[1]!.keptArtifactId;
    const artifact = bundle().artifacts.find(a => a.id === kept);
    assert.ok(artifact, report());
    assert.equal(bundle().artifacts.length, artifactCount + 1);
    const fit = fitSceneMusic(window.startFrame, window.frames, frameRate, 10 * frameRate, frameRate, -16);
    const commands = placeSceneMusic(seedStoryPictureTimeline(production()), artifact, fit, `cl_${ulid()}`, "Score");
    await send({ kind: "timeline-command", worldId: WORLD_ID, productionId: initial.meta.id, commands,
      baseRevision: null, sourceFingerprint: storyTimelineFingerprint(production()) });
    const saved = production().timeline;
    assert.ok(saved?.status === "ready", report());
    assert.equal(saved.timeline.revision, 1);
    const music = saved.timeline.tracks.find(track => track.kind === "music")!.clips[0]!;
    assert.equal(music.role, "music");
    assert.equal(music.gainDb, -16);
    assert.equal(music.sourceInFrames, frameRate);
    assert.deepEqual(music.soundFade, fit.soundFade);
  } finally {
    await coordinator.stop();
    await provider.close();
  }
});
