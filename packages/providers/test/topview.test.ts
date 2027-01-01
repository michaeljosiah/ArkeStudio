import assert from "node:assert/strict";
import { it } from "node:test";
import { createHash } from "node:crypto";
import { happyWanBody, happyWanEstimate, happyWanReference, takeInputs, takeMediaInputs, takeRequestMaterial, TakeRequestSchema, TopviewDecisionSchema,
  topviewBudget, topviewRefusal, ulid, type TopviewSubmission } from "@arke-studio/contracts";
import { createProviderClients } from "../src/registry.js";
import type { SubmitRequest } from "../src/types.js";

const sha = (value: string) => "sha256:" + createHash("sha256").update(value).digest("hex");
const key = "account:private-token";
const binding = { subject: "cleared", shotId: "sh_12" };
const request = TakeRequestSchema.parse({
  productionId: "saltlight", sceneId: "sc_04", approvalId: ulid(), approvalDigest: sha("cut"),
  provider: "Topview", endpoint: "/v1/common_task/omni_reference/task/submit",
  model: "HappyWan", omniReferenceTaskType: "auto", generatingCount: 1, resolution: 720, aspectRatio: "16:9",
  frameRate: 24, durationFrames: 96, ...happyWanEstimate(96, 24, 720),
  pieces: [{ clipId: "one", shotId: "sh_12", startFrame: 0, endFrame: 96, takeStart: 0, takeEnd: 96, sceneStart: 0 }],
  sound: "mute-return-keep-master", prompt: "Private direction <<<Image1>>> <<<Audio1>>>",
  ...takeInputs([{ binding: { ...binding, role: "composition", path: "local/frame.png" }, digest: sha("frame") },
    { binding: { ...binding, role: "guide", path: "local/read.wav" }, digest: sha("read"), durationSec: 4 }]),
});
function setup(onRequest?: (path: string) => void, score = request) {
  const calls: string[] = [], captured: unknown[] = [], uploads: string[] = [], bodies: unknown[] = [];
  const api: string[] = [];
  const mock = { price: "2.0000", balance: "10.12" as string | null, timeout: false, funds: false, status: "success",
    billingMode: "estimated", benefit: false, storage: "bucket.s3.amazonaws.com", signed: true,
    filePath: "https://cdn.topview.ai/take.mp4?signature=secret", errorCode: undefined as unknown, httpStatus: 200,
    journalFault: "", downloadFault: "", pollStatus: 200 };
  const client = createProviderClients({
    capture: { track() {}, async start(row) { captured.push(row); return "id"; },
      async respond(_, row) { if (mock.journalFault === "respond") throw new Error("disk"); captured.push(row); },
      async finish(_, row) { if (mock.journalFault === "finish") throw new Error("disk"); captured.push(row); },
      async fail(_, error) { captured.push(error); } },
    fetch: async (url, init) => {
      const parsed = new URL(url), path = parsed.pathname;
      calls.push(path);
      onRequest?.(path);
      const reply = (result: unknown) => Response.json({ code: "200", result });
      if (parsed.host !== "api.topview.ai") {
        assert.equal(init?.headers, undefined);
        assert.equal(init?.redirect, "error");
        if (init?.method === "PUT") uploads.push(Buffer.from(init.body as Uint8Array).toString());
        const reset = Object.assign(new Error("private-token"), { code: "ECONNRESET" });
        if (mock.downloadFault === "connect") throw reset;
        if (mock.downloadFault === "stream") return new Response(new ReadableStream({ start(c) { c.error(reset); } }));
        if (mock.downloadFault === "limit") return new Response("video", { headers: { "content-length": "999999999999" } });
        return new Response("video");
      }
      api.push(init?.method + " " + path + parsed.search);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer private-token");
      assert.equal(headers.get("Topview-Uid"), "account");
      if (path.endsWith("/estimate")) {
        assert.deepEqual(JSON.parse(String(init?.body)), { model: "HappyWan", taskType: "omni_reference", resolution: score.resolution,
          duration: score.duration, aspectRatio: score.aspectRatio, count: 1, hasReferenceVideo: !!score.inputVideos?.length });
        return reply({ estimatedCredits: mock.price, estimatedPayableCredits: mock.benefit ? 0 : mock.price, billingMode: mock.billingMode });
      }
      if (path === "/user/credit/detail") return reply({ uid: "account", remainCredit: mock.balance, apiKeyMap: { secret: "other-token" } });
      if (path.endsWith("/credential")) return reply({ fileId: "file" + uploads.length,
        uploadUrl: "https://" + mock.storage + "/upload" + (mock.signed ? "?X-Amz-Signature=secret" : "") });
      if (path.endsWith("/check")) return reply(true);
      if (path === request.endpoint) {
        bodies.push(JSON.parse(String(init?.body)));
        if (mock.timeout) throw new Error("lost response");
        if (mock.funds) return new Response(null, { status: 402 });
        if (mock.errorCode !== undefined) return Response.json({ code: mock.errorCode,
          message: "Private direction, not enough data, private-token, https://example.com/?signature=secret" },
          { status: mock.httpStatus });
        return reply({ taskId: "task" });
      }
      if (path.endsWith("/query") && mock.pollStatus !== 200) return Response.json({ code: 4006 }, { status: mock.pollStatus });
      if (path.endsWith("/query")) return reply({ taskId: "task", status: mock.status, costCredit: "2.1",
        videos: [{ status: "success", filePath: mock.filePath }] });
      throw new Error("Unexpected request");
    },
  }).topview!;
  const digest = sha(takeRequestMaterial(score)), id = ulid(), payableMicros = 2000000;
  const topview: TopviewSubmission = {
    decision: TopviewDecisionSchema.parse({ request: score,
      quote: { id, digest, payableMicros, account: sha("account"), listMicros: payableMicros, balanceMicros: 10120000,
        expiresAt: new Date(Date.now() + 120000).toISOString() },
      approval: { kind: "approve-topview-take", requestId: ulid(), worldId: ulid(), productionId: "saltlight", quoteId: id, digest,
        payableMicros, budgetMicros: topviewBudget(score, { payableMicros }), microUsdPerCredit: 50000, guideBasis: "authorized", allowUploadAndSpend: true,
        reviewedRightsAndLikenesses: true, acceptsUnreservedPrice: true }, approvedAt: new Date().toISOString() }),
    bytes: new Map(["frame", "read", "stage"].map(item => [sha(item), Buffer.from(item)])), revalidate: async () => {},
  };
  const input: SubmitRequest = { model: "topview-happywan", capability: "video", params: {}, topview };
  return { mock, captured, calls, api, uploads, bodies, client, input, topview, submit: () => client.submit(key, input) };
}

it("checks live terms without media, then uploads in order and submits only file IDs, polls and retrieves once", async () => {
  const { client, submit, mock, calls, uploads, captured, bodies, topview } = setup();
  assert.deepEqual(await client.topviewPricing!(key, request), { payableMicros: 2000000, listMicros: 2000000, balanceMicros: 10120000, account: sha("account") });
  assert.equal(calls.length, 2);
  assert.deepEqual(uploads, []);
  assert.equal((await submit()).remoteId, "task");
  assert.deepEqual(uploads, ["frame", "read"]);
  assert.equal(calls.filter(call => call.endsWith("/detail")).length, 3);
  assert.equal(calls.at(-2), "/v1/agent/topview/generation/credit/estimate");
  assert.deepEqual(bodies, [{ model: "HappyWan", prompt: topview.decision.request.prompt, omniReferenceTaskType: "auto",
    generatingCount: 1, duration: 4, resolution: 720, aspectRatio: "16:9",
    inputImages: [{ name: "Image1", fileId: "file0" }], inputAudios: [{ name: "Audio1", fileId: "file1" }] }]);
  assert.deepEqual(await client.poll(key, "task"), { state: "succeeded", costCreditMicros: 2100000 });
  assert.equal((await client.fetchArtifacts(key, "task"))[0]!.name, "take.mp4");
  mock.status = "fail";
  assert.equal((await client.poll(key, "task")).state, "failed");
  await assert.rejects(client.cancel(key, "task"), /may still be billed/);
  assert.ok(captured.length > 0);
  assert.doesNotMatch(JSON.stringify(captured), /signature|token|secret|Private direction|fileId|apiKeyMap/);
});

function cameraScore() {
  return TakeRequestSchema.parse({ ...request, ...happyWanEstimate(96, 24, 720, true),
    prompt: "<<<Video1>>> for framing only. The blocks stay out of the film. <<<Image1>>> is the room. <<<Audio1>>> is the line.",
    ...takeInputs([
      { binding: { ...binding, role: "camera", path: "local/stage.mp4" }, digest: sha("stage"), durationSec: 4 },
      { binding: { ...binding, role: "room", path: "local/frame.png" }, digest: sha("frame") },
      { binding: { ...binding, role: "guide", path: "local/read.wav" }, digest: sha("read"), durationSec: 4 },
    ]),
  });
}

it("prices one camera reference before upload and submits it in auto mode with the same reviewed roles (#3825)", async () => {
  const score = cameraScore();
  const { client, topview, submit, uploads, bodies, mock, calls } = setup(undefined, score);
  assert.equal(score.estimate.totalHundredths, 400);
  assert.ok(!Object.hasOwn(request, "inputVideos"));
  const terms = await client.topviewPricing!(key, score);
  assert.equal(terms.payableMicros, 2_000_000);
  assert.equal(topviewBudget(score, terms), 4_000_000);
  assert.equal(topviewBudget(score, { payableMicros: 5_000_000 }), 5_000_000);
  assert.deepEqual(uploads, []);
  mock.balance = "4";
  await assert.rejects(submit(), /whole balance|balance/i);
  assert.deepEqual(uploads, []);
  mock.balance = "10.12";
  assert.equal((await submit()).remoteId, "task");
  assert.deepEqual(uploads, ["frame", "stage", "read"]);
  assert.equal(calls.filter(path => path.endsWith("/estimate")).length, 4);
  assert.deepEqual(bodies, [{ model: "HappyWan", prompt: topview.decision.request.prompt, omniReferenceTaskType: "auto",
    generatingCount: 1, duration: 4, resolution: 720, aspectRatio: "16:9", inputImages: [{ name: "Image1", fileId: "file0" }],
    inputVideos: [{ name: "Video1", fileId: "file1" }], inputAudios: [{ name: "Audio1", fileId: "file2" }] }]);
});

it("keeps the published HappyWan rates separate for pictures and a camera reference (#3825)", () => {
  for (const [resolution, still, camera] of [[480, 30, 60], [720, 50, 100], [1080, 100, 200]] as const) {
    for (const video of [false, true]) {
      const rate = video ? camera : still;
      const score = { ...(video ? cameraScore() : request), resolution, ...happyWanEstimate(96, 24, resolution, video) };
      assert.equal(score.estimate.totalHundredths, 4 * rate);
      assert.equal(topviewBudget(score, { payableMicros: 0 }), 4 * rate * 10_000);
    }
  }
});

it("orders 50 images, one camera and 45 seconds of guides through the reviewed endpoints (#3825)", async () => {
  // Distinct stand-ins for approved bytes. Only the HTTP double sees these handles.
  const images = Array.from({ length: 50 }, (_, i) => `room-${i}.${["png", "jpg", "jpeg", "webp"][i % 4]}`);
  const guides = Array.from({ length: 10 }, (_, i) => `line-${i}.${i % 2 ? "wav" : "mp3"}`);
  const files = [...images, "stage.mp4", ...guides];
  const refs = takeInputs([
    ...images.map(path => ({ binding: { ...binding, role: "room" as const, path }, digest: sha(path) })),
    { binding: { ...binding, role: "camera", path: "stage.mp4" }, digest: sha("stage.mp4"), durationSec: 45 },
    ...guides.map((path, i) => ({ binding: { ...binding, role: "guide" as const, path }, digest: sha(path), durationSec: i ? 2 : 27 })),
  ]);
  const score = TakeRequestSchema.parse({ ...request, ...refs, durationFrames: 1080, ...happyWanEstimate(1080, 24, 720, true),
    pieces: [{ ...request.pieces[0], endFrame: 1080, takeEnd: 1080 }],
    prompt: takeMediaInputs(refs).map(happyWanReference).join(" ").padEnd(20_000, "a") });
  assert.equal(TakeRequestSchema.safeParse({ ...score, prompt: score.prompt + "a" }).success, false);
  const { client, mock, topview, submit, api, uploads, bodies } = setup(undefined, score);
  topview.bytes = new Map(files.map(path => [sha(path), Buffer.from(path)]));
  mock.balance = "50";
  topview.decision.quote.balanceMicros = 50_000_000;
  assert.equal(topview.decision.approval.budgetMicros, 45_000_000);
  const { remoteId } = await submit();
  await client.poll(key, remoteId);
  const terms = ["GET /user/credit/detail", "POST /v1/agent/topview/generation/credit/estimate"];
  const transfers = files.flatMap((path, i) =>
    ["GET /v1/upload/credential?format=" + path.split(".").at(-1), "GET /v1/upload/check?fileId=file" + i]);
  assert.deepEqual(api, [...terms, ...transfers, ...terms,
    "POST /v1/common_task/omni_reference/task/submit", "GET /v1/common_task/omni_reference/task/query?taskId=task"]);
  assert.deepEqual(uploads, files);
  const handles = (name: string, count: number, start: number) => Array.from({ length: count }, (_, i) =>
    ({ name: name + (i + 1), fileId: "file" + (start + i) }));
  assert.deepEqual(bodies, [{ model: "HappyWan", prompt: score.prompt, omniReferenceTaskType: "auto",
    generatingCount: 1, duration: 45, resolution: 720, aspectRatio: "16:9",
    inputImages: handles("Image", 50, 0), inputVideos: handles("Video", 1, 50), inputAudios: handles("Audio", 10, 51) }]);
  for (const limit of ["images", "guides", "seconds"]) {
    const invalid = structuredClone(score);
    if (limit === "images") invalid.inputImages.push({ ...invalid.inputImages[0]!, name: "Image51", digest: sha("extra") });
    if (limit === "guides") {
      invalid.inputAudios[0]!.durationSec = 2;
      invalid.inputAudios.push({ ...invalid.inputAudios[0]!, name: "Audio11", digest: sha("extra") });
    }
    if (limit === "seconds") invalid.inputAudios[0]!.durationSec = 27.001;
    const before = api.length;
    await assert.rejects(client.topviewPricing!(key, invalid), /50 pictures|10 guides/);
    assert.equal(api.length, before, limit);
  }
});

it("refuses a camera clip used twice, out of scope, unsupported or changed after review (#3825)", async () => {
  const original = cameraScore();
  for (const edit of ["also drawing", "not ordered", "same bytes", "too short", "too long", "wrong format", "missing marker", "second clip", "edit", "extend"]) {
    const score = structuredClone(original);
    const camera = score.inputVideos![0]!;
    const shot = camera.bindings[0]!;
    if (edit === "also drawing") score.inputImages[0]!.bindings[0]!.role = "composition";
    if (edit === "not ordered") shot.shotId = "sh_8";
    if (edit === "same bytes") camera.digest = score.inputImages[0]!.digest;
    if (edit === "too short") camera.durationSec = 1.99;
    if (edit === "too long") camera.durationSec = 45.01;
    if (edit === "wrong format") shot.path = "frame.jpg";
    if (edit === "missing marker") score.prompt = "<<<Image1>>>";
    if (edit === "second clip") score.inputVideos!.push(camera);
    if (edit === "edit" || edit === "extend") Object.assign(score, { omniReferenceTaskType: edit });
    const { client, calls } = setup();
    await assert.rejects(client.topviewPricing!(key, score), /camera|reference|upload/i, edit);
    assert.deepEqual(calls, []);
  }
  const { topview, submit, calls } = setup(undefined, original);
  topview.decision.request.inputVideos![0]!.durationSec = 3;
  await assert.rejects(submit(), /review/i);
  assert.deepEqual(calls, []);
});

it("checks the camera bytes and media grant again before transferring the clip (#3826)", async () => {
  for (const fault of ["changed", "revoked"]) {
    const { topview, submit, uploads, bodies } = setup(undefined, cameraScore());
    topview.revalidate = async () => {
      if (uploads.length !== 1) return;
      if (fault === "revoked") throw new Error("No permission");
      topview.bytes.get(sha("stage"))![0] = 0;
    };
    await assert.rejects(submit(), (error: { submissionRejected?: boolean }) => !!error.submissionRejected);
    assert.deepEqual(uploads, ["frame"]);
    assert.deepEqual(bodies, []);
  }
});

it("refuses expired approvals, full, short or unavailable funds, altered inputs and post-upload price changes", async () => {
  for (const balance of ["2", "1.99", null]) {
    const { mock, submit, uploads } = setup();
    mock.balance = balance;
    await assert.rejects(submit(), /full balance|Short by 0.01|balance unavailable/);
    assert.equal(uploads.length, 0);
  }
  for (const field of ["prompt", "expiry", "media", "grant", "postpaid", "benefit", "extra video"]) {
    const { topview, submit, input, calls, mock } = setup();
    if (field === "postpaid") mock.billingMode = field;
    if (field === "benefit") mock.benefit = true;
    if (field === "extra video") Object.assign(topview.decision.request, { inputVideos: [{ name: "blockout" }] });
    if (field === "prompt") topview.decision.request.prompt += " rewrite";
    if (field === "expiry") topview.decision.quote.expiresAt = new Date(0).toISOString();
    if (field === "media") topview.bytes = new Map();
    if (field === "grant") delete input.topview;
    await assert.rejects(submit());
    assert.ok(!calls.some(path => path.endsWith("/credential") || path.endsWith("/submit")));
  }
  const { mock, topview, submit, uploads, bodies } = setup();
  mock.storage = "bucket.s3.amazonaws.com.invalid";
  await assert.rejects(submit(), /preflight/);
  mock.storage = "bucket.s3.amazonaws.com";
  topview.revalidate = async () => { if (uploads.length === 2) mock.price = "3"; };
  await assert.rejects(submit(), /price changed/);
  assert.deepEqual(uploads, ["frame", "read"]);
  assert.equal(bodies.length, 0);
});

for (const transferred of [0, 2]) {
  it(`checks permission before refreshing the price after ${transferred} uploads (#3826)`, async () => {
    const { topview, submit, calls, uploads, bodies } = setup();
    topview.revalidate = async () => {
      if (uploads.length === transferred) throw new Error("Permission withdrawn");
    };
    await assert.rejects(submit(), (error: { submissionRejected?: boolean }) => error.submissionRejected === true);
    assert.deepEqual(uploads, ["frame", "read"].slice(0, transferred));
    assert.equal(calls.filter(path => path.endsWith("/detail")).length, transferred ? 1 : 0);
    assert.equal(calls.filter(path => path.endsWith("/estimate")).length, transferred ? 1 : 0);
    assert.deepEqual(bodies, []);
  });
}

it("stops at the next transfer when permission changes during a credential or final price check (#3826)", async () => {
  for (const after of [0, 1, 2]) {
    let withdrawn = false;
    const { topview, submit, uploads, bodies } = setup(path => {
      if (uploads.length === after && path.endsWith(after === 2 ? "/estimate" : "/credential")) withdrawn = true;
    });
    topview.revalidate = async () => {
      if (withdrawn) throw new Error("Permission withdrawn");
    };
    await assert.rejects(submit(), (error: { submissionRejected?: boolean }) => error.submissionRejected === true);
    assert.deepEqual(uploads, ["frame", "read"].slice(0, after));
    assert.deepEqual(bodies, []);
  }
});

it("refuses expiry or a changed reference while waiting for an upload URL (#3826)", async () => {
  for (const change of ["expiry", "bytes"]) {
    const { topview, submit, uploads, bodies } = setup(path => {
      if (!path.endsWith("/credential")) return;
      if (change === "expiry") topview.decision.quote.expiresAt = new Date(0).toISOString();
      else topview.bytes.get(sha("frame"))!.fill(0);
    });
    await assert.rejects(submit(), /expired|reference changed/i);
    assert.deepEqual(uploads, []);
    assert.deepEqual(bodies, []);
  }
});

it("keeps a late edit or expiry out of the task POST after the files have left (#3826)", async () => {
  for (const change of ["expiry", "prompt"]) {
    const { topview, submit, uploads, bodies } = setup(path => {
      if (uploads.length !== 2 || !path.endsWith("/estimate")) return;
      if (change === "expiry") topview.decision.quote.expiresAt = new Date(0).toISOString();
      else topview.decision.request.prompt += " new direction";
    });
    await assert.rejects(submit(), /expired|request changed/);
    assert.deepEqual(uploads, ["frame", "read"]);
    assert.deepEqual(bodies, []);
  }
});

it("distinguishes a witnessed refusal from a lost response after submission without retry", async () => {
  for (const timeout of [true, false]) {
    const { mock, submit, bodies } = setup();
    mock.timeout = timeout;
    mock.funds = !timeout;
    await assert.rejects(submit(), (e: { submissionRejected?: boolean }) => !!e.submissionRejected !== timeout);
    assert.equal(bodies.length, 1);
  }
});

it("matches the six-second visual-only Omni Reference example without rewriting an approved prompt", () => {
  const prompt = "Use <<<Image1>>> as the opening composition.";
  const take = { ...request, duration: 6, inputAudios: [], prompt };
  assert.equal(happyWanReference(request.inputImages[0]!), "<<<Image1>>>");
  assert.equal(happyWanReference(request.inputAudios[0]!), "<<<Audio1>>>");
  assert.deepEqual(happyWanBody(take, () => "file"), { model: "HappyWan", prompt, omniReferenceTaskType: "auto",
    generatingCount: 1, duration: 6, resolution: 720, aspectRatio: "16:9", inputImages: [{ name: "Image1", fileId: "file" }] });
  for (const token of ["<IMAGE1>", "<<<IMAGE1>>>", "<<<Image2>>>", "<<<Audio1>>>", "<<<Video1>>>"]) {
    assert.throws(() => happyWanBody({ ...take, prompt: token }, () => "file"), /does not match/);
  }
});

it("stops stale markers before any upload even if the old approval digest matches", async () => {
  const { submit, topview, calls } = setup();
  const { request, quote, approval } = topview.decision;
  request.prompt = "<IMAGE1> <AUDIO1>";
  quote.digest = approval.digest = sha(takeRequestMaterial(request));
  await assert.rejects(submit());
  assert.deepEqual(calls, []);
});

it("refuses unsupported saved inputs before balance, pricing or the first upload (#3825)", async () => {
  for (const change of [
    (score: typeof request) => { score.aspectRatio = "5:4"; },
    (score: typeof request) => { score.pieces.push({ ...score.pieces[0]!, clipId: "second" }); },
    (score: typeof request) => { score.inputAudios[0]!.durationSec = 1.99; },
    (score: typeof request) => { score.inputAudios[0]!.bindings[0]!.path = "local/blockout.mp4"; },
    (score: typeof request) => { score.inputImages[0]!.bindings[0]!.role = "guide"; },
    (score: typeof request) => { score.inputImages[0]!.bindings[0]!.playsIn = ["sh_12"]; },
    (score: typeof request) => { score.inputAudios[0]!.bindings[0]!.playsIn = ["sh_13"]; },
    (score: typeof request) => { score.inputAudios[0]!.name = "Video1"; },
    (score: typeof request) => { score.inputAudios[0]!.digest = score.inputImages[0]!.digest; },
  ]) {
    const { client, submit, topview, calls } = setup();
    const { request: score, quote, approval } = topview.decision;
    change(score);
    quote.digest = approval.digest = sha(takeRequestMaterial(score));
    await assert.rejects(client.topviewPricing!(key, score));
    await assert.rejects(submit(), (error: { submissionRejected?: boolean }) => !!error.submissionRejected);
    assert.deepEqual(calls, []);
  }
});

it("allows the signed Topview R2 bucket alone and sends no API headers to storage", async () => {
  const host = "aigc.5b6c981ebeb77b3e3566ffc9ba8be751.r2.cloudflarestorage.com";
  const good = setup();
  good.mock.storage = host;
  assert.equal((await good.submit()).remoteId, "task");
  assert.deepEqual(good.uploads, ["frame", "read"]);
  for (const storage of [host, host.replace("5b6c", "0000"), host + ".example.com", host + ":8000", "user@" + host]) {
    const { submit, mock, uploads, bodies } = setup();
    mock.storage = storage;
    mock.signed = storage !== host;
    await assert.rejects(submit(), /preflight/);
    assert.deepEqual(uploads, []);
    assert.deepEqual(bodies, []);
  }
});

it("budgets six seconds against the larger of the published API rate and the live estimate", () => {
  const take = { ...request, durationFrames: 133, ...happyWanEstimate(133, 24, 720) };
  const quote = { ...setup().topview.decision.quote, listMicros: 2400000, payableMicros: 2400000 };
  assert.equal(topviewBudget(take, quote), 3000000);
  assert.equal(topviewBudget(take, { payableMicros: 3300000 }), 3300000);
  assert.equal(topviewBudget({ ...take, resolution: 480 }, { payableMicros: 1800000 }), 1800000);
  assert.equal(topviewBudget({ ...take, resolution: 1080 }, { payableMicros: 6000000 }), 6000000);
  assert.match(topviewRefusal(take, { ...quote, balanceMicros: 2900000 }, quote)!, /Short by 0.10/);
  assert.match(topviewRefusal(take, { ...quote, balanceMicros: 3000000 }, quote)!, /full balance/);
  assert.equal(topviewRefusal(take, { ...quote, balanceMicros: 3000001 }, quote), null);
});

it("requires the reviewed budget and rechecks both raw price and funds after upload", async () => {
  for (const scenario of ["legacy", "low approval", "low wallet", "price changed", "wallet changed", "valid"]) {
    const { topview, mock, submit, uploads, bodies } = setup();
    const { approval, quote } = topview.decision;
    approval.payableMicros = quote.payableMicros = quote.listMicros = 1600000;
    mock.price = "1.60";
    if (scenario === "legacy") {
      delete approval.budgetMicros;
      assert.ok(TopviewDecisionSchema.safeParse(topview.decision).success, "old jobs can still settle");
    }
    if (scenario === "low approval") approval.budgetMicros = 1600000;
    if (scenario === "low wallet") mock.balance = "1.90";
    topview.revalidate = async () => {
      if (uploads.length !== 2) return;
      if (scenario === "price changed") mock.price = "1.70";
      if (scenario === "wallet changed") mock.balance = "2.00";
    };
    if (scenario === "valid") assert.equal((await submit()).remoteId, "task");
    else await assert.rejects(submit());
    assert.equal(bodies.length, scenario === "valid" ? 1 : 0, scenario);
    assert.equal(uploads.length, ["legacy", "low approval", "low wallet"].includes(scenario) ? 0 : 2, scenario);
  }
});

it("downloads the signed path-style result only from the verified account and bucket", async () => {
  const account = "5b6c981ebeb77b3e3566ffc9ba8be751.r2.cloudflarestorage.com";
  const path = "/aigc/returns/take.mp4";
  const url = "https://" + account + path + "?X-Amz-Signature=secret";
  const { client, mock, calls, captured, submit, uploads } = setup();
  mock.filePath = url;
  assert.equal((await client.fetchArtifacts(key, "task")).length, 1);
  assert.equal(calls.at(-1), path);
  assert.doesNotMatch(JSON.stringify(captured), /returns|Signature|secret|cloudflarestorage/);
  for (const invalid of [url.split("?")[0]!, url.replace("aigc/", "aigc-other/"), url.replace("aigc/", "aigc/../"),
    url.replace("5b6c", "0000"), url.replace(account, account + ".invalid"), url.replace("https:", "http:"),
    url.replace(account, "user@" + account), url.replace(account, account + ":8080")]) {
    mock.filePath = invalid;
    const start = calls.length;
    await assert.rejects(client.fetchArtifacts(key, "task"), /storage host/);
    assert.equal(calls.length, start + 1, "only the task query may leave the client");
  }
  mock.storage = account + "/aigc";
  await assert.rejects(submit(), /preflight/);
  assert.equal(uploads.length, 0);
});

it("keeps an acknowledged ID if recording diagnostic headers or completion fails", async () => {
  for (const fault of ["respond", "finish"]) {
    const { mock, submit, bodies } = setup();
    mock.journalFault = fault;
    assert.equal((await submit()).remoteId, "task");
    assert.equal(bodies.length, 1);
  }
});

it("exposes polling credential faults and preserves download recovery without another submit", async () => {
  const { mock, client, bodies, captured } = setup();
  for (const status of [401, 403]) {
    mock.pollStatus = status;
    await assert.rejects(client.poll(key, "task"), new RegExp("HTTP " + status));
  }
  mock.pollStatus = 200;
  for (const fault of ["connect", "stream", "limit"]) {
    mock.downloadFault = fault;
    await assert.rejects(client.fetchArtifacts(key, "task"), (e: Error & { failureClass?: string; artifactRetrievalHeld?: boolean }) => {
      if (fault === "limit") assert.equal(e.artifactRetrievalHeld, true);
      else assert.equal(e.failureClass, "transient");
      assert.doesNotMatch(e.message + JSON.stringify(captured), /signature|token|secret/);
      return true;
    });
  }
  assert.equal(bodies.length, 0);
});

it("preserves safe business codes, holds uncertain outcomes and never retries", async () => {
  for (const [code, httpStatus, rejected] of [
    [4000, 200, true], ["4001", 400, true], ["4003", 200, true], [4007, 200, true], ["4100", 200, true],
    [5000, 200, false], ["5001", 503, false], [4000, 500, false], [6001, 200, false], [7777, 200, false],
    ["private-token", 200, false], [["200"], 200, false],
  ] as const) {
    const { submit, mock, bodies, captured } = setup();
    mock.errorCode = code;
    mock.httpStatus = httpStatus;
    await assert.rejects(submit(), (e: Error & { submissionRejected?: boolean }) => {
      assert.equal(!!e.submissionRejected, rejected, String(code));
      if (/^\d{4}$/.test(String(code))) assert.match(e.message, new RegExp("Topview code " + code));
      assert.doesNotMatch(e.message + JSON.stringify(captured), /signature|token|secret|Private direction|not enough data/);
      return true;
    });
    assert.equal(bodies.length, 1);
  }
});
