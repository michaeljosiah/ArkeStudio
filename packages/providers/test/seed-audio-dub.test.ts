import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { estimateMicroUsd, modelCapabilityCopy, modelPriceCopy, PROVIDERS } from "@arke-studio/contracts";
import { FalClient } from "../src/clients/fal.js";
import { SHIPPED_MANIFEST } from "../src/manifest-data.js";
import type { SubmitRequest } from "../src/types.js";

/*
 * A scene's dub (design turn 294, step 4): Seed Audio 1.5's video dubbing on FAL, sent the scene's
 * picture, its people's voice clips and the prompt made from its cues. No request leaves this file:
 * every answer is the stub's.
 */

const model = "seed-audio-1.5-dub";
const route = "https://queue.fal.run/bytedance/seed-audio-1.5";
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
// An MP4's first box, enough for the adapter's checks, which read the bytes' type and hash.
const picture = Uint8Array.of(0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109);
const voice = Uint8Array.of(82, 73, 70, 70, 1, 2);
const bindings = [
  { kind: "video" as const, file: ".staging/scene-dub/film/abc.mp4", hash: `sha256:${sha(picture)}`, durationSec: 24.5 },
  { kind: "audio" as const, file: "voices/dv_ADE.wav", hash: `sha256:${sha(voice)}`, durationSec: 12 },
  { kind: "audio" as const, file: "references/ife/voice/sha256-x.wav", hash: `sha256:${sha(voice)}`, durationSec: 9 },
];
const request: SubmitRequest = {
  model, capability: "scene-dub",
  params: { prompt: "Re-perform the lines.\n0.6 Ade: \"Nobody.\"", videoReferences: [bindings[0]!.file], referenceMedia: bindings,
    sceneId: "sc_04", part: 1, parts: 1 },
  videoReferences: [{ contentType: "video/mp4", data: picture, durationSec: 24.5 }],
  mediaAudioReferences: [
    { name: "ade.wav", contentType: "audio/wav", data: voice, durationSec: 12 },
    { name: "ife.wav", contentType: "audio/wav", data: voice, durationSec: 9 },
  ],
};

it("lists the dub on FAL and prices it by its picture's seconds, $0.60 a minute", () => {
  const row = SHIPPED_MANIFEST.models.find(candidate => candidate.id === model)!;
  assert.equal(row.capability, "scene-dub");
  assert.ok(PROVIDERS.fal.capabilities.includes("scene-dub"));
  assert.match(modelPriceCopy(row), /\$0\.60\s*\/ minute/);
  assert.match(modelCapabilityCopy(row), /cut picture · up to 5 voice clips · up to 360s/);
  assert.equal(estimateMicroUsd(row, { durationSec: 25 }), 250_000, "25 s is a quarter of a dollar");
});

it("sends the picture, the voices and the prompt to the dubbing route, and nothing else", async () => {
  const calls: string[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const client = new FalClient(async (url, init) => {
    calls.push(url);
    if (init?.method === "POST") { bodies.push(JSON.parse(String(init.body))); return Response.json({ request_id: "dub" }); }
    return Response.json({});
  });
  const { remoteId } = await client.submit("key", request);
  assert.equal(remoteId, "bytedance/seed-audio-1.5/video-dubbing::dub");
  assert.deepEqual(calls, [`${route}/video-dubbing`]);
  assert.deepEqual(bodies[0], {
    video_url: `data:video/mp4;base64,${Buffer.from(picture).toString("base64")}`,
    prompt: request.params.prompt,
    output_format: "wav",
    audio_urls: Array(2).fill(`data:audio/wav;base64,${Buffer.from(voice).toString("base64")}`),
  }, "the scene's own fields (sceneId, part) stay ours");
});

it("refuses a picture or a voice that is not the one approved, before anything is sent", async () => {
  let posts = 0;
  const client = new FalClient(async () => { posts++; return Response.json({ request_id: "dub" }); });
  const other = Uint8Array.of(0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50);
  await assert.rejects(client.submit("key", { ...request, videoReferences: [{ contentType: "video/mp4", data: other, durationSec: 24.5 }] }), /picture does not match/);
  await assert.rejects(client.submit("key", { ...request, mediaAudioReferences: [request.mediaAudioReferences![0]!] }), /incomplete voice clips/);
  await assert.rejects(client.submit("key", { ...request, params: { ...request.params, prompt: " " } }), /prompt of 1 to 10000/);
  await assert.rejects(client.submit("key", { ...request, params: { ...request.params, videoReferences: [] } }), /one video/);
  await assert.rejects(client.submit("key", { ...request, params: { ...request.params, referenceMedia: [{ ...bindings[0]!, durationSec: 3 }, ...bindings.slice(1)] } }), /runs 4 to 360 seconds/);
  await assert.rejects(client.submit("key", { ...request, audioReferences: [] as never, voiceReference: true as never }), /picture and its people's voice clips only/);
  assert.equal(posts, 0);
});
