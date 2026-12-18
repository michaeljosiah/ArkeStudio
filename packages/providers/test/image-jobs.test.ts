import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { it } from "node:test";
import { FrozenImageProviderSchema, imageProviderModelId } from "@arke-studio/contracts";
import { ImageJobsClient, imageProviderId, type ImageJobsHost } from "../src/clients/image-jobs.js";

const docs = new URL("../../../docs/extensions/", import.meta.url);
const { mockImageService } = await import(new URL("mock-image-service.mjs", docs).href);
const pack = JSON.parse(await readFile(new URL("image-service/extension.json", docs), "utf8"));
const source = FrozenImageProviderSchema.parse({
  packageId: pack.id, version: pack.version, digest: "5".repeat(64), provider: pack.contributes.providers[0],
});
const request = { model: imageProviderModelId(source), capability: "image" as const, idempotencyKey: "request-1",
  params: { prompt: "Sunrise over the river", unrelated: "never transmitted" } };
const key = "synthetic-secret";
const id = "3".repeat(32);
const normalizePng = (bytes: Uint8Array) => {
  assert.equal(Buffer.from(bytes).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  return bytes;
};

it("isolates the provider by name, pack and origin and rejects transport or credential overrides", () => {
  const provider = source.provider;
  for (const origin of ["http://127.0.0.1", "http://images.invalid", "https://user@images.invalid",
    "https://images.invalid/", "https://images.invalid?token=x", "https://images.invalid:443", "file:///private", "https://[::1]"])
    assert(!FrozenImageProviderSchema.safeParse({ ...source, provider: { ...provider, origin } }).success);
  for (const field of ["token", "key", "headers", "path", "redirect", "provider"])
    assert(!FrozenImageProviderSchema.safeParse({ ...source, provider: { ...provider, [field]: "fal" } }).success);
  const scope = imageProviderId(source);
  assert.notEqual(scope, imageProviderId({ ...source, packageId: "other.sunrise" }));
  assert.notEqual(scope, imageProviderId({ ...source, provider: { ...provider, id: "second" } }));
  assert.notEqual(scope, imageProviderId({ ...source, provider: { ...provider, origin: "https://images.invalid" } }));
  assert.equal(scope, imageProviderId({ ...source, digest: "2".repeat(64) }));
});

async function exercise(dropFirstReply: boolean) {
  const mock: { server: Server; token: string; count(): { posts: number; jobs: number } } =
    mockImageService({ dropFirstReply, delayMs: dropFirstReply ? 0 : 10000 });
  mock.server.listen(0, "127.0.0.1");
  await once(mock.server, "listening");
  try {
    const address = mock.server.address();
    assert(address && typeof address === "object");
    const origin = "http://127.0.0.1:" + address.port;
    const client = new ImageJobsClient({ ...source, provider: { ...source.provider, origin } }, { fetch, normalizePng });
    const token = mock.token;
    await assert.rejects(client.probe(key));
    await client.probe(token);
    if (dropFirstReply) {
      await assert.rejects(client.submit(token, request));
      const { remoteId } = await client.lookupByKey(token, request.idempotencyKey);
      assert.deepEqual(await client.poll(token, remoteId), { state: "succeeded" });
      const [file] = await client.fetchArtifacts(token, remoteId);
      assert.equal(file?.name, "image.png");
      assert(file && file.data.length > 256);
    } else {
      const { remoteId } = await client.submit(token, request);
      assert.deepEqual(await client.poll(token, remoteId), { state: "running" });
      await client.cancel(token, remoteId);
      assert.deepEqual(await client.poll(token, remoteId), { state: "cancelled" });
    }
    await assert.rejects(client.lookupByKey(token, "missing"));
    assert.deepEqual(mock.count(), { posts: 1, jobs: 1 });
  } finally {
    mock.server.close();
    mock.server.closeAllConnections();
  }
}

it("adopts a job after an actual lost acknowledgement with a single POST", () => exercise(true));
it("probes and cancels a running demonstration job", () => exercise(false));

it("sends only a prompt and keeps tokens, headers and replies out of call history", async () => {
  const records: unknown[] = [];
  const capture: NonNullable<ImageJobsHost["capture"]> = {
    track() {}, async start(row) { records.push(row); return "call"; },
    async respond(_, row) { records.push(row); }, async finish(_, row) { records.push(row); },
    async fail(_, err) { records.push(String(err)); },
  };
  let calls = 0;
  const client = new ImageJobsClient(source, { capture, normalizePng, fetch: async (url, init) => {
    calls++;
    assert.equal(init?.redirect, "manual");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer " + key);
    assert.equal(url, source.provider.origin + "/v1/jobs");
    assert.deepEqual(JSON.parse(String(init?.body)), { prompt: request.params.prompt });
    return Response.json({ id, debug: key }, { headers: { "X-Request-Id": key } });
  } });
  assert.deepEqual(await client.submit(key, request), { remoteId: id });
  assert.equal(records.length, 3);
  assert(!JSON.stringify(records).includes(key));
  await assert.rejects(client.submit(key, { ...request, params: { prompt: "x".repeat(801) } }));
  await assert.rejects(client.poll(key, "../private"));
  assert.equal(calls, 1);
});

it("rejects redirects, invalid IDs, oversized replies, unreadable images and echoed faults", async () => {
  const replies = [
    Response.redirect("https://other.invalid", 302), Response.json({ id: key }), Response.json({ id, padding: "x".repeat(5000) }),
    new Response(key, { headers: { "Content-Type": "image/png" } }), new Error(key),
  ];
  const client = new ImageJobsClient(source, { normalizePng, fetch: async (url, init) => {
    assert.equal(init?.redirect, "manual");
    assert.equal(new URL(url).origin, source.provider.origin);
    const reply = replies.shift()!;
    if (reply instanceof Error) throw reply;
    return reply;
  } });
  const safe = (err: unknown) => err instanceof Error && !err.message.includes(key);
  for (let i = 0; i < 3; i++) await assert.rejects(client.submit(key, request), safe);
  await assert.rejects(client.fetchArtifacts(key, id), safe);
  await assert.rejects(client.probe(key), safe);
  assert.equal(replies.length, 0);
});
