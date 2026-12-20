import assert from "node:assert/strict";
import { it } from "node:test";
import { characterAudioRoute, estimateMicroUsd, referenceInputProblem } from "@arke-studio/contracts";
import { MartLlmClient } from "../src/clients/martllm.js";
import { SHIPPED_MANIFEST } from "../src/manifest-data.js";
import { ProviderRequestRejectedError, type SubmitRequest } from "../src/types.js";

const row = SHIPPED_MANIFEST.models.find(model => model.provider === "martllm")!;
const request: SubmitRequest = {
  model: "happy-wan-martllm", capability: "video", idempotencyKey: "key-1",
  params: { duration: "14", prompt: "The river rises.", references: ["river.png"] },
  imageReferences: [{ name: "river.png", contentType: "image/png", data: Uint8Array.of(1) }],
};

it("keeps Happy Wan independent of Higgsfield, with per-resolution spending ceilings", () => {
  assert.equal(row.id, request.model);
  assert.equal(characterAudioRoute(row)?.field, "audio_url");
  assert.equal(characterAudioRoute(row)?.maxFiles, 10);
  assert.equal(referenceInputProblem(row, request.params), null);
  assert.match(referenceInputProblem(row, {})!, /reference pictures/);
  assert.deepEqual(["480p", "720p", "1080p"].map(resolution => estimateMicroUsd(row, { resolution, durationSec: 14 })),
    [560_000, 1_120_000, 2_240_000]);
});

it("checks the balance without generating", async () => {
  for (const status of [200, 401, 503]) {
    const client = new MartLlmClient(async url => {
      assert.equal(url, "https://api.martllm.com/v1/balance");
      return Response.json({ available_usd: 1 }, { status });
    });
    const [probe] = await client.validateKey("secret");
    assert.equal(probe?.capability, "video");
    assert.equal(probe?.available, status === 200);
  }
});

it("refuses unsupported inputs before validation and refuses changed or costly offers before spending", async () => {
  let calls = 0;
  const client = new MartLlmClient(async () => { calls++; return Response.json({}); });
  for (const params of [{ references: [] }, { references: ["a", "b"] }, { duration: "46" }, { resolution: "4k" },
    { aspect: "4:5" }, { taskMode: "continue" }, { videoReferences: ["clip"] }]) {
    await assert.rejects(client.submit("k", { ...request, params: { ...request.params, ...params } }), ProviderRequestRejectedError);
  }
  assert.equal(calls, 0);
  for (const quote of [{ valid: false }, { cost_usd: 1.13 }, { within_max_cost: false }, { corrected: [{ field: "audio" }] },
    { model: "another" }, { cost_usd: null }]) {
    const checked = new MartLlmClient(async (_url, init) => {
      calls++;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.validate, true);
      assert.equal(body.duration_seconds, 14);
      assert.equal(body.max_cost, 1.12);
      return Response.json({ valid: true, cost_usd: 1.06, ...quote });
    });
    await assert.rejects(checked.submit("k", request), ProviderRequestRejectedError);
  }
  assert.equal(calls, 6);
});

it("never sends a paid or duplicate request when validation is busy or cancelled", async () => {
  const abort = new AbortController();
  let count = 0;
  const client = new MartLlmClient(async () => {
    if (++count === 1) return new Response("", { status: 429 });
    abort.abort();
    return Response.json({ valid: true, cost_usd: 1 });
  });
  await assert.rejects(client.submit("k", request), { name: "ProviderBusyError" });
  await assert.rejects(client.submit("k", { ...request, signal: abort.signal }), { name: "AbortError" });
  assert.equal(count, 2);
});

it("leaves a lost paid response uncertain and distinguishes a witnessed refusal", async () => {
  for (const status of [400, 429, 409, 503]) {
    const client = new MartLlmClient(async (_url, init) => JSON.parse(String(init?.body)).validate
      ? Response.json({ valid: true, cost_usd: 1 }) : new Response("", { status }));
    await assert.rejects(client.submit("k", request), (err: { submissionRejected?: boolean }) =>
      !!err.submissionRejected === (status === 400 || status === 429));
  }
});

it("polls through settlement and retains the charge for a changed result", async () => {
  const poll = (status: string, fields = {}) => new MartLlmClient(async url => {
    assert.equal(url, "https://api.martllm.com/v1/video/generations/job");
    return Response.json({ id: "job", status, ...fields });
  }).poll("k", "job");
  assert.deepEqual(await poll("queued"), { state: "queued" });
  assert.deepEqual(await poll("running", { progress: 0.3 }), { state: "running", progress: 0.3 });
  assert.equal((await poll("succeeded", { usage: { cost_pending: true, cost_usd: null } })).state, "running");
  const usage = { cost_usd: 1.057532 };
  assert.deepEqual(await poll("succeeded", { usage }), { state: "succeeded", costMicroUsd: 1_057_532 });
  const changed = await poll("succeeded", { usage, corrected: [{ field: "resolution" }] });
  assert.equal(changed.state, "failed");
  assert.equal(changed.costMicroUsd, 1_057_532);
  assert.equal((await poll("expired")).costMicroUsd, 0);
  assert.equal((await poll("failed")).state, "failed");
  assert.equal((await poll("canceled")).state, "cancelled");
  await assert.rejects(poll("succeeded", { id: "other", usage }));
});

it("downloads by durable ID and cancels on the authenticated job URL", async () => {
  const client = new MartLlmClient(async (url, init) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer k");
    if (init?.method === "DELETE") {
      assert.equal(url, "https://api.martllm.com/v1/video/generations/job");
      return new Response(null, { status: 204 });
    }
    assert.equal(url, "https://api.martllm.com/v1/media/artifacts/job/0");
    return new Response("video", { headers: { "Content-Type": "video/mp4" } });
  });
  const [file] = await client.fetchArtifacts("k", "job");
  assert.equal(file?.contentType, "video/mp4");
  await client.cancel("k", "job");
  await assert.rejects(client.fetchArtifacts("k", "../job"), /invalid job ID/);
  await assert.rejects(new MartLlmClient(async () => new Response("expired", { status: 410 })).fetchArtifacts("k", "job"), /410/);
});
