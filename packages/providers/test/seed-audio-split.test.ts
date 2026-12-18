import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { estimateMicroUsd, parseStemFileName, PROVIDERS } from "@arke-studio/contracts";
import { FalClient } from "../src/clients/fal.js";
import { SHIPPED_MANIFEST } from "../src/manifest-data.js";
import type { SubmitRequest } from "../src/types.js";

/*
 * Lay on Cut's split (design turn 294, step 5): Seed Audio 1.5's stem separation on FAL, sent one part
 * of a scene's dub and the prompt made from its cues, and answering with every track it made, each with
 * its type and what it holds. No request leaves this file: every answer is the stub's.
 */

const model = "seed-audio-1.5-separation";
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const recording = Uint8Array.of(73, 68, 51, 4, 0, 0, 0, 0);
const request: SubmitRequest = {
  model, capability: "sound-separation",
  params: { prompt: "Split this recording into separate tracks.", sceneId: "sc_04", dubArtifactId: "ar_x", part: 1, parts: 1,
    referenceMedia: [{ kind: "audio", file: ".staging/lay-dub/film/x.mp3", hash: `sha256:${sha(recording)}`, durationSec: 24.5 }] },
  mediaAudioReferences: [{ name: "x.mp3", contentType: "audio/mpeg", data: recording, durationSec: 24.5 }],
};

it("lists the split on FAL at $0.05 a minute, beside its dubbing", () => {
  const row = SHIPPED_MANIFEST.models.find(candidate => candidate.id === model)!;
  assert.equal(row.capability, "sound-separation");
  assert.ok(PROVIDERS.fal.capabilities.includes("sound-separation"));
  assert.equal(estimateMicroUsd(row, { durationSec: 60 }), 50_040, "a minute is five cents, the rate rounded up to whole millionths a second");
});

it("sends the one recording and the prompt, and nothing of ours", async () => {
  const bodies: Array<Record<string, unknown>> = [], calls: string[] = [];
  const client = new FalClient(async (url, init) => {
    calls.push(url);
    if (init?.method === "POST") { bodies.push(JSON.parse(String(init.body))); return Response.json({ request_id: "split" }); }
    return Response.json({});
  });
  const { remoteId } = await client.submit("key", request);
  assert.equal(remoteId, "bytedance/seed-audio-1.5/stem-separation::split");
  assert.deepEqual(calls, ["https://queue.fal.run/bytedance/seed-audio-1.5/stem-separation"]);
  assert.deepEqual(bodies[0], { audio_url: `data:audio/mpeg;base64,${Buffer.from(recording).toString("base64")}`, prompt: request.params.prompt, output_format: "wav" });
});

it("refuses a recording that is not the one priced, before anything is sent", async () => {
  let posts = 0;
  const client = new FalClient(async () => { posts++; return Response.json({ request_id: "split" }); });
  await assert.rejects(client.submit("key", { ...request, mediaAudioReferences: [{ name: "y.mp3", contentType: "audio/mpeg", data: Uint8Array.of(1, 2, 3), durationSec: 24.5 }] }), /not match the one priced/);
  await assert.rejects(client.submit("key", { ...request, videoReferences: [{ contentType: "video/mp4", data: recording, durationSec: 24.5 }] }), /one recording and nothing else/);
  assert.equal(posts, 0);
});

it("brings back every track, each named with its type and what the split said it holds", async () => {
  const wav = Uint8Array.of(82, 73, 70, 70);
  const client = new FalClient(async (url) => {
    if (url.includes("/requests/split")) return Response.json({ stems: [
      { audio: { url: "https://fal.media/a.wav", content_type: "audio/wav" }, type: "speaker", description: "Human voices: conversation and laughter" },
      { audio: { url: "https://fal.media/b.wav", content_type: "audio/wav" }, type: "sfx", description: "Foreground sound effects: a bottle, footsteps" },
      { audio: { url: "https://fal.media/c.wav", content_type: "audio/wav" }, type: "sfx", description: "Background ambience: night air, insects" },
    ] });
    return new Response(wav, { headers: { "content-type": "audio/wav" } });
  });
  const files = await client.fetchArtifacts("key", "bytedance/seed-audio-1.5/stem-separation::split");
  assert.deepEqual(files.map(file => file.name), [
    "stem-1-speaker-human-voices-conversation-and-laughter.wav",
    "stem-2-sfx-foreground-sound-effects-a-bottle-footsteps.wav",
    "stem-3-sfx-background-ambience-night-air-insects.wav",
  ]);
  assert.deepEqual(files.map(file => parseStemFileName(file.name)?.type), ["speaker", "sfx", "sfx"]);
});
