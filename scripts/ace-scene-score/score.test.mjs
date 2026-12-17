import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { migrateLegacyScene } from "../../packages/contracts/src/scene-flow.ts";
import { readScene, fitCue, inspectWav, gainAt, rate } from "./score.mjs";
import { generate, sessionOptions } from "./ace.mjs";
import { example } from "./demo.mjs";

const scene = JSON.parse(await readFile(new URL("../../fixtures/worlds/the-undersong/productions/saltlight/scenes/04-the-verse-rises.json", import.meta.url), "utf8"));
const options = { port: 23765, caption: "Sparse piano, no voices", seconds: 19.5, seed: 42 };
const id = "1234567890abcdef".repeat(2);
const run = (send, request = options) => generate(request, new AbortController().signal, send);

test("legacy and graph scenes use the Score clock and exclude lines and picture prompts", () => {
  const plan = readScene(scene);
  assert.deepEqual(readScene(migrateLegacyScene(scene)), plan);
  assert.equal(plan.seconds, 19.5);
  assert.equal(plan.speech.length, 2);
  assert.match(plan.caption, /quiet dread/);
  for (const shot of scene.shots) {
    assert.ok(!plan.caption.includes(shot.description));
    if (shot.audio.line) assert.ok(!plan.caption.includes(shot.audio.line));
  }
  assert.equal(gainAt(plan, 0, false, 3.5), 1);
  assert.equal(gainAt(plan, 0, true, 3.5), 10 ** (-9 / 20));
  assert.equal(gainAt(plan, 0, true, 6), 1);
  assert.throws(() => readScene({}), /scene JSON/);
});

test("explicit no-music direction is respected, other music direction wins over defaults", () => {
  const directed = music => readScene({ ...scene, score: { sound: { music } } });
  assert.equal(directed("No music.").caption, "");
  assert.throws(() => sessionOptions({ ...options, caption: directed("None").caption }), /brief/);
  assert.match(directed("A lone oboe").caption, /A lone oboe/);
  assert.doesNotMatch(directed("A lone oboe").caption, /felt piano/);
});

test("48 kHz stereo stays separate, fades at both ends, and never stretches a short result", () => {
  const left = new Float32Array(rate * 2).fill(0.5), right = new Float32Array(rate * 2).fill(-0.25);
  for (const seconds of [1, 3]) {
    const cue = fitCue(left, right, seconds);
    const view = new DataView(cue.bytes.buffer);
    assert.equal(inspectWav(cue.bytes), Math.min(seconds, 2));
    assert.equal(view.getInt32(44, true), 0);
    assert.equal(view.getInt32(cue.bytes.length - 4, true), 0);
    assert.equal(view.getInt16(44 + 2 * rate, true), 16384);
    assert.equal(view.getInt16(46 + 2 * rate, true), -8192);
    assert.throws(() => inspectWav(cue.bytes.subarray(0, 80)), /truncated/);
    view.setUint32(24, 44100, true);
    assert.throws(() => inspectWav(cue.bytes), /48 kHz/);
  }
  assert.throws(() => fitCue(new Float32Array(4), new Float32Array(4), 1), /silent/);
  left[50] = NaN;
  assert.throws(() => fitCue(left, right, 1), /non-finite/i);
});

test("a later phrase gets fresh fades, keeps scene length and backs up for a longer cut", () => {
  const left = new Float32Array(4 * rate);
  left.fill(0.5, 2 * rate);
  const right = new Float32Array(left.length);
  right.fill(-0.25, 2 * rate);
  const cue = fitCue(left, right, 1.5, 2.25);
  assert.equal(cue.sourceStartSec, 2.25);
  assert.equal(inspectWav(cue.bytes), 1.5);
  const pcm = new DataView(cue.bytes.buffer);
  assert.equal(pcm.getInt32(44, true), 0);
  assert.equal(pcm.getInt16(44 + 2 * rate, true), 16384);
  assert.equal(pcm.getInt16(46 + 2 * rate, true), -8192);
  assert.equal(pcm.getInt32(cue.bytes.length - 4, true), 0);
  assert.equal(fitCue(left, right, 3, 2.25).sourceStartSec, 1);
  const short = fitCue(left, right, 5, 2.25);
  assert.equal(short.sourceStartSec, 0);
  assert.equal(short.seconds, 4);
  for (const value of [-1, Infinity, NaN]) assert.throws(() => fitCue(left, right, 1, value), /start/);
});

test("instrumental request has headroom and includes no scene, video or speech data", () => {
  const request = sessionOptions({ ...options, scene, video: "private.mp4" });
  assert.deepEqual(request, { caption: options.caption, lyrics: "", duration: 24, max_duration: 24, seed: 42, batch: 1, concurrency: 1 });
  for (const seconds of [0, -1, Infinity, 121, NaN]) assert.throws(() => sessionOptions({ ...options, seconds }));
  assert.throws(() => sessionOptions({ ...options, seed: -1 }));
});

function service(actions) {
  const calls = [];
  async function send(url, init) {
    const path = new URL(url).pathname.substring(5);
    assert.equal(new URL(url).origin, "http://127.0.0.1:23765");
    assert.equal(init.redirect, "error");
    calls.push(path);
    if (path === "identity") return Response.json({ service: "acemusic", version: "0.1.2" });
    if (path === "info") return Response.json({ readiness: "ready", busy: false });
    return actions(path, init);
  }
  return { calls, send };
}

test("the session must finish before the WAV is retrieved", async () => {
  const demo = example(1, 2);
  const wav = fitCue(demo.left, demo.right, 2).bytes;
  const { calls, send } = service((path, init) => {
    if (path === "sessions") {
      assert.deepEqual(JSON.parse(init.body), sessionOptions(options));
      return Response.json({ id, status: "running" });
    }
    if (path === "sessions/" + id) return Response.json({ id, status: "complete" });
    return new Response(wav);
  });
  const result = await run(send);
  assert.equal(inspectWav(result.data), 2);
  assert.equal(result.id, id);
  assert.deepEqual(calls, ["identity", "info", "sessions", "sessions/" + id, "sessions/" + id + "/wav"]);
});

test("warmup reports elapsed seconds and never submits the brief", async () => {
  const send = async (url, init) => {
    assert.equal(init.body, undefined);
    return Response.json({ service: "acemusic", readiness: "warming", warmup_seconds: 463.1 });
  };
  await assert.rejects(run(send), /warming up \(463 s\).*No brief was sent/);
});

test("staged generation keeps applied settings without machine paths and tolerates missing diagnostics", async () => {
  let offline = false;
  const send = async url => {
    switch (new URL(url).pathname) {
      case "/api/identity": return Response.json({ service: "acemusic" });
      case "/api/info": return Response.json({ readiness: "ready", lm_backend: null, flash_precision: null, audio_device: "cuda" });
      case "/api/sessions": return Response.json({ id, status: "complete" });
      case "/api/sessions/" + id + "/wav": return new Response("wav");
      case "/api/launch": return Response.json({ recommended: { staged: false },
        applied: { staged: true, precision: "int8", target: "private-path" } }, { status: offline ? 404 : 200 });
      case "/api/startup": return Response.json({ models: [
        { name: "Language model (including optional drafter)", status: "loaded", backend: "vllm", path: "private-path" },
      ] }, { status: offline ? 404 : 200 });
      default: throw new Error("Unexpected route");
    }
  };
  const result = await run(send);
  assert.equal(result.backend, "vllm");
  assert.equal(result.precision, "int8");
  assert.equal(result.staged, true);
  assert.equal(result.audioDevice, "cuda");
  assert.ok(!JSON.stringify(result).includes("private-path"));
  offline = true;
  assert.equal((await run(send)).data.toString(), "wav");
});

test("an unrecognised service, busy service or invalid port never gets the brief", async () => {
  const send = async (url, init) => {
    assert.equal(init.body, undefined);
    return Response.json({ service: "acemusic", readiness: "ready", busy: true });
  };
  await assert.rejects(run(send), /busy/);
  await assert.rejects(run(send, { ...options, port: "23765@example.com" }), /port/);
  await assert.rejects(run(async () => Response.json({ service: "other" })), /identify/);
});

test("no retries or partial downloads on failed, paused or uncertain outcomes", async () => {
  for (const status of ["failed", "stopped", "paused", "unknown"]) {
    const { calls, send } = service(() => Response.json({ id, status }));
    await assert.rejects(run(send), /session/);
    assert.deepEqual(calls, ["identity", "info", "sessions"]);
  }
  const { calls, send } = service(() => { throw new Error("transport lost"); });
  await assert.rejects(run(send), /unconfirmed/);
  assert.equal(calls.length, 3);
});

test("cancel stops just the submitted ACE session", async () => {
  const ctrl = new AbortController();
  const { calls, send } = service(path => {
    if (path === "sessions") ctrl.abort();
    return Response.json({ id, status: "running" });
  });
  await assert.rejects(generate(options, ctrl.signal, send), /cancelled/);
  assert.deepEqual(calls, ["identity", "info", "sessions", "sessions/" + id + "/stop"]);
});

test("real HTTP POST and WAV streaming stay on loopback and refuse redirects", async t => {
  const demo = example(2, 2);
  const wav = fitCue(demo.left, demo.right, 2).bytes;
  const requests = [];
  let redirect = false;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push([req.method, req.url, Buffer.concat(chunks).toString()]);
    if (redirect) { res.writeHead(302, { Location: "/do-not-follow" }); res.end(); }
    else if (req.url === "/api/identity") res.end(JSON.stringify({ service: "acemusic", version: "test" }));
    else if (req.url === "/api/info") res.end(JSON.stringify({ readiness: "ready" }));
    else if (req.url === "/api/sessions") res.end(JSON.stringify({ id, status: "complete" }));
    else if (req.url === "/api/sessions/" + id + "/wav") {
      res.writeHead(200, { "Content-Type": "audio/wav" });
      res.write(wav.subarray(0, 44));
      res.end(wav.subarray(44));
    } else { res.writeHead(404); res.end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  // Use a private OS-assigned test port. Never probe a user's actual service.
  const send = (url, init) => {
    const target = new URL(url);
    assert.equal(target.hostname, "127.0.0.1");
    target.port = String(server.address().port);
    return fetch(target, init);
  };
  const result = await run(send);
  assert.deepEqual(result.data, Buffer.from(wav));
  assert.deepEqual(requests[2], ["POST", "/api/sessions", JSON.stringify(sessionOptions(options))]);
  redirect = true;
  await assert.rejects(run(send), /No ACE/);
  assert.equal(requests.length, 5);
});
