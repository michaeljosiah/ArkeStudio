import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { estimateMicroUsd, modelCapabilityCopy, modelPriceCopy, PROVIDERS } from "@arke-studio/contracts";
import { FalClient } from "../src/clients/fal.js";
import { SHIPPED_MANIFEST } from "../src/manifest-data.js";
import type { SubmitRequest } from "../src/types.js";

const model = "seed-audio-1.5";
const route = "https://queue.fal.run/bytedance/seed-audio-1.5";
const request: SubmitRequest = { model, capability: "scene-audio", params: { prompt: "A quiet harbour at night." } };

it("lists a scripted scene mix and prices the full possible duration of one request", () => {
  const row = SHIPPED_MANIFEST.models.find(candidate => candidate.id === model)!;
  assert.ok(PROVIDERS.fal.capabilities.includes(row.capability));
  assert.equal(row.capability, "scene-audio");
  assert.equal(row.pricing.kind, "perSecond");
  assert.match(modelPriceCopy(row), /\$0\.15\s*\/ minute/);
  assert.match(modelCapabilityCopy(row), /1 image or up to 6 audio refs/);
  assert.equal(row.limits.maxDurationSec, 360);
  assert.equal(estimateMicroUsd(row, {}), 900_000);
  assert.equal(estimateMicroUsd(row, { durationSec: 30 }), 900_000);
});

it("sends only the reviewed script and WAV format and retrieves the mixed result", async () => {
  const calls: string[] = [];
  const wav = Uint8Array.of(82, 73, 70, 70);
  const client = new FalClient(async (url, init) => {
    calls.push(url);
    if (init?.method === "POST") {
      assert.deepEqual(JSON.parse(String(init.body)), { prompt: request.params.prompt, output_format: "wav" });
      return Response.json({ request_id: "scene" });
    }
    if (url.endsWith("/status")) return Response.json({ status: "COMPLETED" });
    if (url === "https://media.test/scene.wav") return new Response(wav);
    return Response.json({ audio: { url: "https://media.test/scene.wav", content_type: "audio/wav" } });
  });
  const { remoteId } = await client.submit("key", { ...request, params: {
    ...request.params, durationSec: 30, image_url: "unreviewed", audio_urls: ["unreviewed"], planId: "internal",
  } });
  assert.equal((await client.poll("key", remoteId)).state, "succeeded");
  const [file] = await client.fetchArtifacts("key", remoteId);
  assert.equal(file?.contentType, "audio/wav");
  assert.deepEqual(file?.data, wav);
  assert.deepEqual(calls, [`${route}/text-to-audio`, `${route}/requests/scene/status`,
    `${route}/requests/scene`, `${route}/requests/scene`, "https://media.test/scene.wav"]);
});

it("accepts one scalar image or up to six reviewed voice clips on the scene route", async () => {
  const data = Uint8Array.of(1, 2, 3);
  const hash = createHash("sha256").update(data).digest("hex");
  const bindings = Array.from({ length: 6 }, (_, index) => ({ kind: "audio", file: `voice-${index}.wav`, durationSec: 30, hash }));
  const voices = bindings.map(ref => ({ name: ref.file, contentType: "audio/wav" as const, durationSec: 30, data }));
  const bodies: Array<Record<string, unknown>> = [];
  const client = new FalClient(async (url, init) => {
    assert.equal(url, `${route}/text-to-audio`);
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ request_id: "scene" });
  });
  const withVoices = { ...request, params: { ...request.params, referenceMedia: bindings }, mediaAudioReferences: voices };
  await client.submit("key", withVoices);
  assert.deepEqual(bodies[0]?.audio_urls, Array(6).fill("data:audio/wav;base64,AQID"));
  await client.submit("key", { ...request, params: { ...request.params, references: ["portrait.png"] },
    imageReferences: [{ name: "portrait.png", contentType: "image/png", data }] });
  assert.equal(bodies[1]?.image_url, "data:image/png;base64,AQID");
  await assert.rejects(client.submit("key", { ...withVoices, params: { ...withVoices.params, references: ["portrait.png"] } }), /one reference image or voice clips/);
  await assert.rejects(client.submit("key", { ...withVoices, mediaAudioReferences: [] }), /incomplete/);
  await assert.rejects(client.submit("key", { ...withVoices, params: { ...request.params, referenceMedia: [{ ...bindings[0], durationSec: 31 }] } }), /per-clip/);
  await assert.rejects(client.submit("key", { ...withVoices, params: { ...request.params, referenceMedia: [{ ...bindings[0], durationSec: 1 }] } }), /per-clip/);
  await assert.rejects(client.submit("key", { ...withVoices, params: { ...withVoices.params, route:"another/app" } }), /text-to-audio route/);
  assert.equal(bodies.length, 2);
});

it("refuses an empty or oversized script locally and counts Unicode code points", async () => {
  let posts = 0;
  const client = new FalClient(async () => { posts++; return Response.json({ request_id: "scene" }); });
  const submit = (prompt: string) => client.submit("key", { ...request, params: { prompt } });
  await assert.rejects(submit("  "), /script/);
  await assert.rejects(submit("🎵".repeat(2049)), /2048/);
  await submit("🎵".repeat(2048));
  assert.equal(posts, 1);
});
