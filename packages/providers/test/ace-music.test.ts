import assert from "node:assert/strict";
import { it } from "node:test";
import { ACE_MUSIC_MODEL_ID, pcm16WavHeader } from "@arke-studio/contracts";
import { AceMusicClient, ProviderBusyError, ProviderRequestRejectedError, createProviderClients } from "../src/index.js";

const request = {
  capability: "music" as const, model: ACE_MUSIC_MODEL_ID,
  params: { port: 23765, seed: 0, prompt: "Strings", lyrics: "", durationSec: 10 },
};
const id = "a".repeat(32);
const remote = "23765:10:" + id;

it("does not poll a replacement listener after the managed child exits", async () => {
  let calls = 0;
  const client = new AceMusicClient(async () => { calls++; throw new Error(); }, port => port === 23765);
  assert.equal((await client.poll("", remote)).state, "failed");
  await assert.rejects(client.cancel("", remote), /worker exited/);
  assert.equal(calls, 0);
});

it("sends no brief to an unknown service, a warming model or an unapproved port", async () => {
  const calls: string[] = [];
  let service = "other";
  const client = new AceMusicClient(async (url, init) => {
    calls.push(url);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.body, undefined);
    return Response.json(url.endsWith("identity") ? { service } : { readiness: "warming" });
  });
  await assert.rejects(client.submit("", { ...request, params: { ...request.params, port: 80 } }), ProviderRequestRejectedError);
  assert.equal(calls.length, 0);
  await assert.rejects(client.submit("", request), ProviderRequestRejectedError);
  assert.deepEqual(calls, ["http://127.0.0.1:23765/api/identity"]);
  service = "acemusic";
  await assert.rejects(client.submit("", request), ProviderBusyError);
  assert.equal(calls.length, 3);
});

it("uses only a known loopback session on recovery and never lands a stopped or malformed WAV", async () => {
  let status = "stopped";
  const calls: string[] = [];
  let wav = Uint8Array.from([1, 2, 3]);
  const client = createProviderClients({ fetch: async (url, init) => {
    calls.push(url);
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    assert.ok(url.startsWith("http://127.0.0.1:23765/api/sessions/" + id));
    if (url.endsWith("/wav")) return new Response(wav);
    if (url.endsWith("/stop")) {
      assert.equal(init?.method, "POST");
      return Response.json({ ok: true });
    }
    return status === "missing" ? new Response(null, { status: 404 }) : Response.json({ status, id });
  } }).acemusic!;
  await assert.rejects(client.cancel!("", "23765:10:../shutdown"));
  assert.equal((await client.poll("", "localhost:10:" + id)).state, "failed");
  assert.equal(calls.length, 0);
  await assert.rejects(client.fetchArtifacts("", remote), /no complete recording/);
  assert.equal(calls.length, 1);
  status = "missing";
  assert.equal((await client.poll("", remote)).state, "failed");
  status = "complete";
  await assert.rejects(client.fetchArtifacts("", remote), /stereo WAV/);
  wav = new Uint8Array(44 + 48000 * 4);
  wav.set(pcm16WavHeader(wav.length - 44, 48000, 2));
  const artifacts = await client.fetchArtifacts("", remote);
  assert.equal(artifacts[0]?.contentType, "audio/wav");
  assert.equal(artifacts[0]?.data.length, wav.length);
  await client.cancel!("", remote);
  assert.ok(calls.at(-1)?.endsWith(id + "/stop"));
});

it("keeps a lost POST response distinct from a confirmed refusal before submission", async () => {
  const client = new AceMusicClient(async (url) => {
    if (url.endsWith("/sessions")) throw new Error("connection lost");
    return Response.json({ service: "acemusic", readiness: "ready" });
  });
  await assert.rejects(client.submit("", request), /connection lost/);
});
