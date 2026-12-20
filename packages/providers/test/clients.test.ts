import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { CharacterAudioPlanSchema, estimateMicroUsd, frameDispatchFor, HIGGSFIELD_MICRO_USD_PER_CREDIT, providerFaultCategory, PROVIDERS, referenceInputProblem, separationPricedSeconds, type ProviderId } from "@arke-studio/contracts";
import { AnthropicClient } from "../src/clients/anthropic.js";
import { ElevenLabsClient } from "../src/clients/elevenlabs.js";
import { SHIPPED_MANIFEST } from "../src/manifest-data.js";
import { FalClient } from "../src/clients/fal.js";
import { HiggsfieldClient, type HiggsfieldVoiceEncoder } from "../src/clients/higgsfield.js";
import { OllamaClient } from "../src/clients/ollama.js";
import { OpenAiClient } from "../src/clients/openai.js";
import { higgsfieldSelectWorkspace, higgsfieldWorkspaces, lazyHiggsfieldRunner } from "../src/higgsfield-cli.js";
import { ProviderAuthError, ProviderBusyError, ProviderPaymentRequiredError, type CommandRunner, type FetchLike, type ProviderTransportScope } from "../src/types.js";
import { KokoroClient } from "../src/clients/kokoro.js";
import { WhisperCppClient } from "../src/clients/whispercpp.js";
import { createProviderClients, PROVIDER_DECLARATIONS } from "../src/registry.js";
import { jsonRequest } from "../src/clients/http.js";

/** A fetch fake: route → {status, body}. Anything unrouted throws (network unreachable). */
function fakeFetch(routes: Array<{ match: RegExp; status: number; body?: unknown }>): FetchLike {
  return async (url) => {
    const hit = routes.find((r) => r.match.test(url));
    if (!hit) throw new Error(`ECONNREFUSED ${url}`);
    return new Response(hit.body !== undefined ? JSON.stringify(hit.body) : "", { status: hit.status });
  };
}

it("Ollama unload queries actual loaded models and awaits keep_alive=0 for each", async () => {
  const requests: Array<Record<string, unknown>> = [];
  const client = new OllamaClient(async (url, init) => {
    assert.ok(init?.signal, "handover requests are bounded");
    if (url.endsWith("/api/ps")) return Response.json({ models: [{ name: "writing-a" }, { name: "writing-b" }] });
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({ done: true });
  });
  await client.unload();
  assert.deepEqual(requests, [
    { model: "writing-a", keep_alive: 0, stream: false },
    { model: "writing-b", keep_alive: 0, stream: false },
  ]);
  await assert.rejects(new OllamaClient(async () => Response.json({})).unload(), /loaded models/);
});

it("Ollama cleanup probes an explicitly selected unavailable endpoint and distinguishes refusal from timeout", async () => {
  const urls: string[] = [];
  const client = new OllamaClient(async url => {
    urls.push(url);
    throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
  }, () => null, undefined, () => "http://127.0.0.1:24567");
  await client.unload();
  assert.deepEqual(urls, ["http://127.0.0.1:24567/api/ps"]);
  const hung = new OllamaClient(async () => { throw new Error("timed out"); }, () => null, undefined, () => "http://127.0.0.1:24567");
  await assert.rejects(hung.unload(), /could not release/);
});

it("Ollama remembers what it dispatched, and an unload given `only` leaves every other loaded model alone (issue 1289)", async () => {
  const unloaded: string[] = [];
  const client = new OllamaClient(async (url, init) => {
    if (url.endsWith("/api/ps")) return Response.json({ models: [{ name: "gemma4:12b" }, { name: "another-app:7b" }] });
    const body = JSON.parse(String(init?.body)) as { model: string; keep_alive?: number };
    if (body.keep_alive === 0) unloaded.push(body.model);
    return Response.json({ response: "ok", done: true });
  });
  await client.submit("", { model: "gemma4:12b", capability: "llm", params: {} } as never);
  assert.deepEqual([...client.usedModels()], ["gemma4:12b"]);
  await client.unload(undefined, client.usedModels());
  assert.deepEqual(unloaded, ["gemma4:12b"], "another application's model stays loaded");
});

it("Ollama residency retries late reports and distinguishes processor fallback from missing data", async () => {
  for (const [first, second, expected] of [
    [0, 100, "gpu"], [0, 0, "cpu"], [undefined, undefined, "unknown"],
  ] as const) {
    let reads = 0;
    let pauses = 0;
    const client = new OllamaClient(async () => Response.json({ models: [
      { name: "gemma4:12b", size: 100, size_vram: reads++ === 0 ? first : second },
    ] }), "http://127.0.0.1:11434", async () => { pauses += 1; });
    assert.equal((await client.residency())[0]?.state, expected);
    assert.equal(reads, 2);
    assert.equal(pauses, 1);
  }
  const client = new OllamaClient(async () => Response.json({ models: [{ name: "gemma4:12b", size: 100, size_vram: 40 }] }));
  assert.equal((await client.residency())[0]?.state, "mixed");
});

describe("provider HTTP failures preserve the provider's reason", () => {
  it("reads a 403 JSON detail before raising the provider fault", async () => {
    const detail = "User is locked. Reason: Exhausted balance. Top up at fal.ai/dashboard/billing.";
    await assert.rejects(
      jsonRequest(
        fakeFetch([{ match: /queue\.fal\.run/, status: 403, body: { detail } }]),
        "fal",
        "https://queue.fal.run/test",
        {},
      ),
      (error: unknown) => {
        assert.ok(error instanceof ProviderAuthError);
        assert.equal(error.message, `fal: ${detail} (HTTP 403)`);
        assert.equal(providerFaultCategory(error.message), "billing");
        return true;
      },
    );
  });
});

describe("key validation probes what the key unlocks (R-3, D5, §3.2)", () => {
  it("fal: one key probe answers every gateway capability (R-1)", async () => {
    const ok = new FalClient(fakeFetch([{ match: /queue\.fal\.run/, status: 404, body: { detail: "not found" } }]));
    assert.deepEqual(await ok.validateKey("good"), [
      { capability: "image", available: true },
      { capability: "video", available: true },
      { capability: "music", available: true },
      { capability: "scene-audio", available: true },
      { capability: "scene-dub", available: true },
      { capability: "sound-separation", available: true },
    ]);

    // The probe set has to be the provider table's own list, not a subset of it. A capability fal
    // serves but never probes reads as *locked* with a valid key in the box, because
    // deriveCapabilityAvailability treats an absent probe as unavailable — a silent failure, and
    // the reason this asserts the relationship rather than only the literal list above.
    assert.deepEqual(
      (await ok.validateKey("good")).map((p) => p.capability),
      [...PROVIDERS.fal.capabilities],
    );

    const bad = new FalClient(fakeFetch([{ match: /queue\.fal\.run/, status: 401 }]));
    const probes = await bad.validateKey("bad");
    assert.equal(probes.length, PROVIDERS.fal.capabilities.length);
    assert.ok(probes.every((p) => !p.available && /rejected/.test(p.reason ?? "")));
  });

  it("openai: authenticates but lacks image access → image unavailable, llm available", async () => {
    const client = new OpenAiClient(
      fakeFetch([{ match: /\/v1\/models/, status: 200, body: { data: [{ id: "gpt-5.2" }, { id: "o4-mini" }] } }]),
    );
    const probes = await client.validateKey("sk-x");
    assert.deepEqual(probes[0], { capability: "llm", available: true });
    assert.equal(probes[1]?.capability, "image");
    assert.equal(probes[1]?.available, false);
    assert.match(probes[1]!.reason!, /no image model/);
  });

  it("openai: out of credit is distinguished from an invalid key", async () => {
    const broke = new OpenAiClient(fakeFetch([{ match: /\/v1\/models/, status: 429, body: {} }]));
    const brokeProbes = await broke.validateKey("sk-poor");
    assert.match(brokeProbes[0]!.reason!, /out of credit/);

    const invalid = new OpenAiClient(fakeFetch([{ match: /\/v1\/models/, status: 401 }]));
    const invalidProbes = await invalid.validateKey("sk-bad");
    assert.match(invalidProbes[0]!.reason!, /rejected/);
  });

  it("elevenlabs: quota exhaustion and plan limits are named per capability", async () => {
    const overQuota = new ElevenLabsClient(
      fakeFetch([
        {
          match: /\/v1\/user\/subscription/,
          status: 200,
          body: { character_count: 10000, character_limit: 10000, can_use_instant_voice_cloning: false },
        },
      ]),
    );
    const probes = await overQuota.validateKey("xi-x");
    assert.equal(probes[0]?.available, false);
    assert.match(probes[0]!.reason!, /quota is exhausted \(10,000\/10,000 used\)/);
    assert.equal(probes[1]?.available, false);
    assert.match(probes[1]!.reason!, /plan does not include voice cloning/);

    const fine = new ElevenLabsClient(
      fakeFetch([
        {
          match: /\/v1\/user\/subscription/,
          status: 200,
          body: { character_count: 10, character_limit: 10000, can_use_instant_voice_cloning: true },
        },
        { match: /\/v1\/models$/, status: 200, body: [{ model_id: "eleven_multilingual_sts_v2", can_do_voice_conversion: true }] },
      ]),
    );
    assert.ok((await fine.validateKey("xi-y")).every((p) => p.available));
  });

  it("elevenlabs: a refused key says ElevenLabs' own reason, and a key scoped without user_read still speaks", async () => {
    // ElevenLabs nests its words in `detail.message`; the probe used to drop them and say only
    // "rejected", which sent the owner to replace a key that might have read perfectly well.
    const unknown = new ElevenLabsClient(fakeFetch([{ match: /\/v1\/user\/subscription/, status: 401, body: { detail: { status: "invalid_api_key", message: "Invalid API key" } } }]));
    const refused = await unknown.validateKey("xi-bad");
    assert.equal(refused[0]?.available, false);
    assert.equal(refused[0]?.reason, "ElevenLabs rejected this key: Invalid API key");

    const scoped = new ElevenLabsClient(fakeFetch([{ match: /\/v1\/user\/subscription/, status: 401,
      body: { detail: { status: "missing_permissions", message: "The API key you used is missing the permission user_read to execute this operation." } } }]));
    const probes = await scoped.validateKey("xi-scoped");
    assert.equal(probes.find((p) => p.capability === "voice-tts")?.available, true);
    assert.match(probes.find((p) => p.capability === "voice-clone")!.reason!, /User: Read/);
  });

  it("ollama: a missed probe is transient, while a witnessed empty runtime is definitive", async () => {
    const down = new OllamaClient(fakeFetch([]));
    const probes = await down.validateKey();
    assert.equal(probes[0]?.available, false);
    assert.match(probes[0]!.reason!, /not answering/);
    assert.equal(probes[0]!.transientFailure, true);

    const empty = new OllamaClient(fakeFetch([{ match: /\/api\/tags/, status: 200, body: { models: [] } }]));
    assert.match((await empty.validateKey())[0]!.reason!, /no models pulled/);
  });
});

describe("declarations are honest per provider (T-9)", () => {
  it("elevenlabs can list recent work; fal and higgsfield cannot; nobody reports cost", async () => {
    const eleven = new ElevenLabsClient(fakeFetch([]));
    assert.equal(eleven.declarations.supportsListRecent, true);
    assert.equal(eleven.declarations.reportsCost, false);
    const fal = new FalClient(fakeFetch([]));
    assert.deepEqual(fal.declarations, {
      supportsIdempotencyKey: false,
      supportsLookupByKey: false,
      supportsListRecent: false,
      reportsCost: false,
    });
  });
});

describe("synchronous speech returns artifacts to the durable queue path", () => {
  it("sends a continuous v4 request with the selected voice defaults and wraps PCM for alignment", async () => {
    let url = "", body: unknown;
    const pcm = new Uint8Array([1, 0, 2, 0]);
    const client = new ElevenLabsClient(async (input, init) => { url = String(input); body = JSON.parse(String(init?.body)); return new Response(pcm); });
    const text = "[curious] Who?\n\n[same narrator, natural narration] Nobody replied.";
    const result = await client.submit("key", { model: "eleven_v4", capability: "voice-tts", params: { voiceId: "calen", text, audioFormat: "wav", voiceSettings: {} } });
    assert.equal(url, "https://api.elevenlabs.io/v1/text-to-speech/calen?output_format=pcm_24000");
    assert.deepEqual(body, { model_id: "eleven_v4", text });
    await client.submit("key", { model: "eleven_v4", capability: "voice-tts", params: { voiceId: "calen", text, voiceSettings: { stability: 0.5 } } });
    assert.deepEqual(body, { model_id: "eleven_v4", text, voice_settings: { stability: 0.5 } });
    const wav = Buffer.from(result.artifacts![0]!.data!);
    assert.equal(wav.toString("ascii", 0, 4), "RIFF");
    assert.equal(wav.readUInt32LE(24), 24000);
    assert.deepEqual(new Uint8Array(wav.subarray(44)), pcm);
    await assert.rejects(client.submit("key", { model: "eleven_v4", capability: "voice-tts", params: { voiceId: "calen", text: "x".repeat(10001) } }), /request limit/);
  });
  it("ElevenLabs returns paid MP3 bytes inline and keeps no poll-cache dependency", async () => {
    const mp3 = Uint8Array.from([0xff, 0xfb, 0x90, 0, ...Array.from({ length: 413 }, () => 0)]);
    const client = new ElevenLabsClient(async () => new Response(mp3, { status: 200 }));
    const submitted = await client.submit("xi-key", {
      model: "eleven_multilingual_v2",
      capability: "voice-tts",
      params: { voiceId: "v1", text: "The harbour remembers." },
    });
    assert.deepEqual(submitted.artifacts, [{ name: "speech.mp3", contentType: "audio/mpeg", data: mp3 }]);
    assert.match((await client.poll("xi-key", submitted.remoteId)).error ?? "", /returned by submit/);
  });

  it("passes queue cancellation into an in-flight ElevenLabs request", async () => {
    let signal: AbortSignal | undefined;
    const client = new ElevenLabsClient(async (_url, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    });
    const controller = new AbortController();
    const submitting = client.submit("xi-key", {
      model: "eleven_multilingual_v2",
      capability: "voice-tts",
      signal: controller.signal,
      params: { voiceId: "v1", text: "The harbour remembers." },
    });
    await Promise.resolve();
    assert.equal(signal, controller.signal);
    controller.abort();
    await assert.rejects(submitting, /aborted/);
  });
});

describe("queue cancellation reaches the synchronous paid submits (issue 95)", () => {
  /**
   * `SubmitRequest.signal` was declared and threaded all the way from the dispatcher, and only
   * ElevenLabs ever handed it to `fetch` — so cancelling an in-flight OpenAI image submit left the
   * local wait running to whatever deadline the runtime happened to inherit. The dispatcher-side
   * test cannot see which client drops it: the abort is fired against a client that never asked to
   * hear about it, and the queue looks correct while nothing happens. Assert it per path instead.
   *
   * These are the *synchronous* paid paths, where submit itself is the long wait and the provider
   * has no remote job to call off afterwards — their `cancel()` is a documented no-op, so there is
   * nothing an abort can lose. The queue-backed providers are a different case entirely; see the
   * fal test below. The local runtimes carry their own deadlines (their `AbortSignal.timeout`).
   */
  const paths: Array<{ name: string; submit: (fetchImpl: FetchLike, signal: AbortSignal) => Promise<unknown> }> = [
    {
      name: "openai llm",
      submit: (fetchImpl, signal) =>
        new OpenAiClient(fetchImpl).submit("k", {
          model: "gpt-5.2",
          capability: "llm",
          signal,
          params: { messages: [{ role: "user", content: "x" }] },
        }),
    },
    {
      name: "openai image, no references",
      submit: (fetchImpl, signal) =>
        new OpenAiClient(fetchImpl).submit("k", {
          model: "gpt-image-2",
          capability: "image",
          signal,
          params: { prompt: "a drowned harbour" },
        }),
    },
    {
      // A separate fetch call site: references go out as multipart to /v1/images/edits, bypassing
      // jsonRequest entirely, so forwarding on the JSON path proves nothing about this one.
      name: "openai image, with references",
      submit: (fetchImpl, signal) =>
        new OpenAiClient(fetchImpl).submit("k", {
          model: "gpt-image-2",
          capability: "image",
          signal,
          params: { prompt: "a drowned harbour", references: ["references/maren-kest/main.png"] },
          imageReferences: [{ name: "main.png", contentType: "image/png", data: new Uint8Array([1, 2, 3]) }],
        }),
    },
    {
      name: "anthropic",
      submit: (fetchImpl, signal) =>
        new AnthropicClient(fetchImpl).submit("k", {
          model: "claude-opus-5",
          capability: "llm",
          signal,
          params: { messages: [{ role: "user", content: "x" }] },
        }),
    },
  ];

  for (const path of paths) {
    it(`${path.name}: the abort ends the local wait`, async () => {
      let seen: AbortSignal | undefined;
      // Settles only when the signal fires. A client that drops the signal hangs this test rather
      // than passing it quietly — the failure mode being tested for is silence.
      const fetchImpl: FetchLike = async (_url, init) => {
        seen = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          seen?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      };
      const controller = new AbortController();
      const submitting = path.submit(fetchImpl, controller.signal);
      await Promise.resolve();
      assert.equal(seen, controller.signal, "the client never handed the caller's signal to fetch");
      controller.abort();
      await assert.rejects(submitting, /aborted/);
    });
  }

  it("fal's queue submission is deliberately left un-abortable", async () => {
    // The opposite of the rule above, and the reason it is not "forward it everywhere". fal's
    // submit is an *enqueue*: the POST returns the `request_id` that cancel() needs to call the
    // work off. Aborting it discards that id while the remote job carries on — the request was
    // accepted, we simply threw away the handle, and a cancelled paid generation would run to
    // completion and charge. There is no long local wait here to save; the wait worth aborting is
    // a synchronous generation, not a sub-second enqueue. The queue cancels this one properly by
    // letting the id come back (dispatcher.ts:701).
    let init: RequestInit | undefined;
    const fetchImpl: FetchLike = async (_url, seen) => {
      init = seen;
      return new Response(JSON.stringify({ request_id: "req-2" }), { status: 200 });
    };
    const controller = new AbortController();
    const submitted = await new FalClient(fetchImpl).submit("k", {
      model: "nano-banana-2",
      capability: "image",
      signal: controller.signal,
      params: { prompt: "x", output: { width: 1024, height: 1024 } },
    });
    assert.ok(init !== undefined);
    assert.ok(!("signal" in init), "aborting the enqueue would discard the id needed to cancel it");
    // The id the remote cancel is reached through still comes back.
    assert.equal(submitted.remoteId, "fal-ai/nano-banana-2::req-2");
  });

  it("omits the field entirely when the caller passed no signal", async () => {
    // `exactOptionalPropertyTypes` is on and the clients spread-guard the field. An explicit
    // `signal: undefined` is not the same as an absent one to every fetch implementation.
    let init: RequestInit | undefined;
    const fetchImpl: FetchLike = async (_url, seen) => {
      init = seen;
      return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
    };
    await new FalClient(fetchImpl).submit("k", { model: "nano-banana-2", capability: "image", params: { prompt: "x" } });
    assert.ok(init !== undefined);
    assert.ok(!("signal" in init));
  });
});

describe("witnessed paid submission responses stay distinct from transport failures (issue 95)", () => {
  const rejected = async (submit: (fetchImpl: FetchLike) => Promise<unknown>, status: number, marked: boolean) => {
    await assert.rejects(
      submit(async () => new Response(JSON.stringify({ error: "rejected" }), { status })),
      (error: Error & { submissionRejected?: boolean }) => {
        assert.equal(error.submissionRejected === true, marked);
        return true;
      },
    );
  };

  const submissions = [
    (fetchImpl: FetchLike) =>
      new OpenAiClient(fetchImpl).submit("k", {
        model: "gpt-5.2",
        capability: "llm",
        params: { messages: [{ role: "user", content: "x" }] },
      }),
    (fetchImpl: FetchLike) =>
      new AnthropicClient(fetchImpl).submit("k", {
        model: "claude-opus-5",
        capability: "llm",
        params: { messages: [{ role: "user", content: "x" }] },
      }),
    (fetchImpl: FetchLike) =>
      new ElevenLabsClient(fetchImpl).submit("k", {
        model: "eleven_multilingual_v2",
        capability: "voice-tts",
        params: { voiceId: "v1", text: "x" },
      }),
    (fetchImpl: FetchLike) =>
      new FalClient(fetchImpl).submit("k", {
        model: "nano-banana-2",
        capability: "image",
        params: { prompt: "x", output: { width: 1024, height: 1024 } },
      }),
  ];

  it("marks 4xx responses as rejections and leaves 5xx outcomes ambiguous", async () => {
    for (const submit of submissions) {
      await rejected(submit, 400, true);
      await rejected(submit, 503, false);
    }
  });
});

describe("elevenlabs refusals", () => {
  const speak = (status: number, detail?: { status?: string; code?: string; message?: string }) =>
    new ElevenLabsClient(async () => new Response(JSON.stringify(detail ? { detail } : {}), { status })).submit("k", {
      model: "eleven_v4", capability: "voice-tts", params: { voiceId: "v1", text: "[whispers] x" } });

  it("names a spent quota as payment, not a rejected key", async () => {
    // ElevenLabs sends quota_exceeded as a 401: read as a key fault, it sent the person to
    // replace a key that works.
    for (const detail of [{ status: "quota_exceeded" }, { code: "quota_exceeded", message: "API key character limit exceeded" }, { status: "unauthorized", code: "quota_exceeded" }]) {
      await assert.rejects(speak(401, detail), (error) => error instanceof ProviderPaymentRequiredError && /API key's character cap and the account allowance/.test(error.message));
    }
    await assert.rejects(speak(401, { status: "invalid_api_key" }), ProviderAuthError);
  });

  it("retries a full house: a 429 was witnessed and not taken", async () => {
    await assert.rejects(speak(429, { status: "too_many_concurrent_requests" }),
      (error) => error instanceof ProviderBusyError && (error as ProviderBusyError).submissionRejected === true && /too_many_concurrent_requests/.test(error.message));
  });

  it("sends v4 under its own wire id", async () => {
    let sent: { model_id?: string } = {};
    await new ElevenLabsClient(async (_url, init) => { sent = JSON.parse(String(init?.body)); return new Response(new Uint8Array([1, 2, 3])); })
      .submit("k", { model: "eleven_v4", capability: "voice-tts", params: { voiceId: "v1", text: "x" } });
    assert.equal(sent.model_id, "eleven_v4");
  });
});

describe("openai image submission", () => {
  it("sends only fields the endpoint takes, so a neutral param cannot 400 the job", async () => {
    // Read from a real failure: params carried `references: []` — a FAL concept — and OpenAI
    // answered 400. To the user that read as "the image failed", not "we sent a word it does
    // not know", and nothing in the app said either.
    let sent: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (_url, init) => {
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from("png").toString("base64") }] }), { status: 200 });
    };
    const client = new OpenAiClient(fetchImpl);
    await client.submit("k", {
      model: "gpt-image-2",
      capability: "image",
      params: {
        prompt: "a drowned harbour",
        references: [],
        output: { width: 1024, height: 1536, aspect: "2:3", resolution: "1024" },
      },
    });
    assert.equal(sent["prompt"], "a drowned harbour");
    assert.equal(sent["size"], "1024x1536");
    assert.equal(sent["model"], "gpt-image-2");
    assert.ok(!("references" in sent), "the field OpenAI has never heard of does not go");
  });

  it("uses the edits endpoint with ordered binary references and no internal paths", async () => {
    let url = "";
    let form = null as FormData | null;
    const client = new OpenAiClient(async (requestUrl, init) => {
      url = requestUrl;
      form = init?.body as FormData;
      return new Response(
        JSON.stringify({
          output_format: "webp",
          data: [{ b64_json: Buffer.from("webp-result").toString("base64") }],
        }),
        { status: 200 },
      );
    });
    const result = await client.submit("k", {
      model: "gpt-image-2",
      capability: "image",
      params: {
        prompt: "preserve this identity",
        references: ["references/a.png", "references/b.jpg"],
        provenance: { canonRevision: 4 },
        output: { width: 1024, height: 1536 },
      },
      imageReferences: [
        { name: "reference-01.png", contentType: "image/png", data: Uint8Array.from([1, 2, 3]) },
        { name: "reference-02.jpg", contentType: "image/jpeg", data: Uint8Array.from([4, 5]) },
      ],
    });
    assert.match(url, /\/v1\/images\/edits$/);
    assert.ok(form);
    assert.equal(form.get("model"), "gpt-image-2");
    assert.equal(form.get("quality"), "medium");
    assert.equal(form.get("size"), "1024x1536");
    assert.equal(form.get("input_fidelity"), null);
    const images = form.getAll("image[]") as File[];
    assert.deepEqual(images.map((image) => [image.name, image.type]), [
      ["reference-01.png", "image/png"],
      ["reference-02.jpg", "image/jpeg"],
    ]);
    assert.deepEqual([...new Uint8Array(await images[0]!.arrayBuffer())], [1, 2, 3]);
    const formText = [...form.entries()].filter(([, value]) => typeof value === "string").map(([, value]) => value).join(" ");
    assert.ok(!formText.includes("references/"));
    assert.ok(!formText.includes("canonRevision"));
    assert.equal(result.artifacts?.[0]?.name, "image-1.webp");
    assert.equal(result.artifacts?.[0]?.contentType, "image/webp");
  });

  it("accepts sixteen references and rejects seventeen before fetch", async () => {
    let fetches = 0;
    const client = new OpenAiClient(async () => {
      fetches += 1;
      return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from("png").toString("base64") }] }), {
        status: 200,
      });
    });
    const reference = { name: "reference.png", contentType: "image/png" as const, data: Uint8Array.from([1]) };
    await client.submit("k", {
      model: "gpt-image-2",
      capability: "image",
      params: { prompt: "x" },
      imageReferences: Array.from({ length: 16 }, (_, index) => ({ ...reference, name: `reference-${index}.png` })),
    });
    assert.equal(fetches, 1);
    await assert.rejects(
      client.submit("k", {
        model: "gpt-image-2",
        capability: "image",
        params: { prompt: "x" },
        imageReferences: Array.from({ length: 17 }, () => reference),
      }),
      /at most 16/,
    );
    assert.equal(fetches, 1);
  });
});

/**
 * Higgsfield is driven as a subprocess, so its seam is a command runner rather than a fetch
 * (issue #137). Same idea as `fakeFetch`: route on the argument list, and anything unrouted is
 * a command that does not exist.
 */
function fakeExec(routes: Array<{ match: RegExp; code?: number; stdout?: string; stderr?: string }>) {
  const calls: string[][] = [];
  const run: CommandRunner = async (args) => {
    calls.push([...args]);
    const line = args.join(" ");
    const hit = routes.find((r) => r.match.test(line));
    if (!hit) return { code: 127, stdout: "", stderr: `higgsfield: unroutable "${line}"` };
    return { code: hit.code ?? 0, stdout: hit.stdout ?? "", stderr: hit.stderr ?? "" };
  };
  return { run, calls };
}

const unreachableFetch: FetchLike = async () => {
  throw new Error("no HTTP call expected");
};

/** The argument that follows `flag`, or undefined when it was never passed. */
function flagValue(argv: string[], flag: string): string | undefined {
  const at = argv.indexOf(flag);
  return at === -1 ? undefined : argv[at + 1];
}

/** `upload create` as the CLI answers it, an id for each file (issue 3388). */
const UPLOADS = [
  { match: /^upload create .*reference-1\.png /, stdout: JSON.stringify({ id: "up-1", type: "image" }) },
  { match: /^upload create .*reference-2\.png /, stdout: JSON.stringify({ id: "up-2", type: "image" }) },
  { match: /^upload create .*reference-3\.png /, stdout: JSON.stringify({ id: "up-3", type: "image" }) },
  { match: /^upload create .*voice-1\.mp3 /, stdout: JSON.stringify({ id: "up-v1", type: "audio" }) },
];

/** The host's MP3 encoder, as a copy that records what it was asked (issue 3394). */
const encodedVoices: string[][] = [];
const toMp3: HiggsfieldVoiceEncoder = async (input, output) => {
  encodedVoices.push([input, output]);
  await writeFile(output, await readFile(input));
};

/** The `generate create` call, never an `upload create`. */
const creates = (calls: string[][]) => calls.filter((argv) => argv[0] === "generate" && argv[1] === "create");

describe("higgsfield drives the CLI (issue #137)", () => {
  it("dispatches to the job_type and translates neutral output intent", async () => {
    const { run, calls } = fakeExec([
      { match: /generate cost/, stdout: JSON.stringify({ credits: 0.12 }) },
      { match: /generate create/, stdout: JSON.stringify({ id: "job-1" }) },
    ]);
    const accepted = await new HiggsfieldClient(run, unreachableFetch).submit("", {
      model: "text2image_soul_v2",
      capability: "image",
      params: {
        prompt: "x",
        references: [],
        provenance: { canonRevision: 1 },
        continuedFrom: "tk_01J8F0000000000000000000B2",
        output: { width: 1024, height: 1024, aspect: "1:1", resolution: "2k" },
      },
    });
    assert.equal(accepted.remoteId, "job-1");
    assert.deepEqual(calls[0]!.slice(0, 3), ["generate", "cost", "text2image_soul_v2"], "the price is asked first");
    const argv = calls[1]!;
    assert.deepEqual(argv.slice(0, 3), ["generate", "create", "text2image_soul_v2"]);
    assert.equal(flagValue(argv, "--prompt"), "x");
    assert.equal(flagValue(argv, "--aspect_ratio"), "1:1");
    // Soul calls the size tier `quality`; sending `--resolution` would be a flag it rejects.
    assert.equal(flagValue(argv, "--quality"), "2k");
    assert.equal(flagValue(argv, "--resolution"), undefined);
    // Coordinator bookkeeping is not Higgsfield's, and the CLI errors on an undeclared flag.
    assert.ok(!argv.includes("--output"));
    assert.ok(!argv.includes("--references"));
    assert.ok(!argv.includes("--provenance"));
    assert.ok(!argv.includes("--continuedFrom"));
    // Machine-readable and unstyled, or the parse eats ANSI escapes.
    assert.ok(argv.includes("--json") && argv.includes("--no-color"));
  });

  it("uploads each reference on its own and sends its media id, then removes the file (issue 3388)", async () => {
    // Given a path, the CLI uploads it inside `generate create`; on Windows S3 refused that upload
    // (SignatureDoesNotMatch), and from inside the create the refusal read as an uncertain submit.
    const { run, calls } = fakeExec([
      { match: /generate cost/, stdout: JSON.stringify({ credits: 0.12 }) },
      ...UPLOADS,
      { match: /generate create/, stdout: JSON.stringify({ id: "job-2" }) },
    ]);
    await new HiggsfieldClient(run, unreachableFetch).submit("", {
      model: "text2image_soul_v2",
      capability: "image",
      params: { prompt: "x", references: ["references/maren-kest/main.png"] },
      imageReferences: [{ name: "main.png", contentType: "image/png", data: new Uint8Array([1, 2, 3]) }],
    });
    assert.ok(!calls[0]!.includes("--image-references"), "the price is asked without the pictures");
    const [, upload, create] = calls;
    assert.deepEqual(upload!.slice(0, 2), ["upload", "create"]);
    const file = upload![2]!;
    assert.match(file, /reference-1\.png$/);
    assert.equal(flagValue(create!, "--image-references"), "up-1", "the create carries the media id, not the path");
    // Ephemeral verified bytes: the temp copy does not outlive the submission.
    assert.equal(existsSync(file), false);
  });

  it("makes nothing when an upload fails, and says nothing was submitted (issue 3388)", async () => {
    const { run, calls } = fakeExec([
      { match: /generate cost/, stdout: JSON.stringify({ credits: 0.12 }) },
      { match: /^upload create /, code: 3, stderr: "Error: <Error><Code>SignatureDoesNotMatch</Code></Error>" },
      { match: /generate create/, stdout: JSON.stringify({ id: "job-x" }) },
    ]);
    const refused = await new HiggsfieldClient(run, unreachableFetch).submit("", {
      model: "text2image_soul_v2",
      capability: "image",
      params: { prompt: "x", references: ["references/maren-kest/main.png"] },
      imageReferences: [{ name: "main.png", contentType: "image/png", data: new Uint8Array([1, 2, 3]) }],
    }).then(() => null, (err: unknown) => err as Error & { submissionRejected?: boolean });
    assert.match(refused!.message, /upload failed — Error: <Error><Code>SignatureDoesNotMatch/);
    // Witnessed as not made, so the queue reads its class rather than holding it for reconciliation.
    assert.equal(refused!.submissionRejected, true);
    assert.equal(creates(calls).length, 0, "nothing was created");
  });

  it("refuses a submission whose references did not all resolve to bytes", async () => {
    const { run, calls } = fakeExec([{ match: /generate create/, stdout: JSON.stringify({ id: "job-3" }) }]);
    await assert.rejects(
      new HiggsfieldClient(run, unreachableFetch).submit("", {
        model: "text2image_soul_v2",
        capability: "image",
        params: { prompt: "x", references: ["a.png", "b.png"] },
        imageReferences: [{ name: "a.png", contentType: "image/png", data: new Uint8Array([1]) }],
      }),
      /not every image reference was prepared/,
    );
    assert.equal(calls.length, 0, "nothing was spent proving it");
  });

  it("draws a Seedream 5.5 plate from its reference pictures at the size and shape asked, priced first (issue 3349)", async () => {
    const { run, calls } = fakeExec([
      { match: /generate cost seedream_5_5/, stdout: JSON.stringify({ credits: 1.5 }) },
      ...UPLOADS,
      { match: /generate create seedream_5_5/, stdout: JSON.stringify(["job-s"]) },
    ]);
    const plate = { name: "wide.png", contentType: "image/png" as const, data: new Uint8Array([4]) };
    const accepted = await new HiggsfieldClient(run, unreachableFetch).submit("", {
      model: "seedream_5_5",
      capability: "image",
      params: { prompt: "The same club as the reference, seen from beside the booth.", count: 1, references: ["a.png", "b.png", "c.png"],
        output: { width: 2752, height: 1536, aspect: "16:9", resolution: "2k" } },
      imageReferences: [plate, plate, plate],
    });
    assert.equal(accepted.remoteId, "job-s");
    const create = creates(calls)[0]!;
    assert.equal(flagValue(create, "--aspect_ratio"), "16:9");
    assert.equal(flagValue(create, "--resolution"), "2k");
    assert.deepEqual(create.flatMap((arg, at) => (arg === "--image-references" ? [create[at + 1]] : [])), ["up-1", "up-2", "up-3"]);
    assert.ok(!create.includes("--count"), "an image job's own count is not a flag the route declares");
    // A quote above the row's 1.5 credits at 2k refuses the picture before it is drawn.
    const dear = fakeExec([{ match: /generate cost/, stdout: JSON.stringify({ credits: 3 }) }]);
    await assert.rejects(new HiggsfieldClient(dear.run, unreachableFetch).submit("", {
      model: "seedream_5_5", capability: "image", params: { prompt: "x", output: { aspect: "16:9", resolution: "2k" } },
    }), /now asks 3 credits for this job, above the 1\.5/);
  });

  /*
   * Wan 3.0 (issue 3348): a board of the film, as chapter 1's table was made outside the Studio —
   * the dressed plate and each person's pictures, each speaker's voice sample, the lines in the
   * prompt — priced from Higgsfield's own quote before anything is spent.
   */
  describe("a Wan 3.0 board", () => {
    const AT = "2026-11-29T09:00:00.000Z";
    const voiceBytes = new Uint8Array([7, 7, 7, 7]);
    const voiceSample = (bytes: Uint8Array) => {
      const hash = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
      const technical = { container: "wav", codec: "pcm_s16le", sampleFormat: "s16", sampleRateHz: 48_000, channels: 1, bitDepth: 16, durationSec: 4.2, sizeBytes: bytes.byteLength };
      const checks = Object.fromEntries(["decode", "duration", "technicalFormat", "clipping", "silence", "dcOffset", "truePeak", "lufs", "noiseFloor", "snr",
        "speechPresence", "musicLikelihood", "multipleSpeakers", "transcriptMatch"].map((check) => [check, { outcome: "pass", code: "ok" }]));
      return { schemaVersion: 1, file: `voice/sha256-${hash.slice(7)}.wav`, operationId: "00000000-0000-4000-8000-000000000001", designatedAt: AT,
        warningCodes: [], attestations: [], acknowledgementId: "ack-ade",
        provenance: { schemaVersion: 1, source: { kind: "legacy-character-sample", sheetId: "ade", sourceFile: "voice/clone.wav", legacySource: "cloning-recording",
          legacyDesignatedAt: AT, sourceMediaHash: hash }, sourceTechnical: technical, outputHash: hash, outputTechnical: technical, preparation: [],
          qualityReport: { schemaVersion: 1, sourceHash: hash, analyzer: { id: "arke-pcm-qc", version: 1, policyVersion: 1 }, analyzedAt: AT, technical,
            measurements: { samplePeakDbfs: -3, rmsDbfs: -20, fullScaleSampleCount: 0, leadingSilenceSec: 0, trailingSilenceSec: 0, longestInternalSilenceSec: 0, dcOffset: 0 },
            checks }, createdAt: AT } };
    };
    const plan = { version: 1, disabled: false, route: "wan3_0", problems: [],
      references: [{ intent: "voice-reference", sheetId: "ade", characterName: "Ade", label: "@Audio1", sample: voiceSample(voiceBytes) }] };
    const board = (overrides: Partial<Parameters<HiggsfieldClient["submit"]>[1]> = {}): Parameters<HiggsfieldClient["submit"]>[1] => ({
      model: "wan3_0",
      capability: "video",
      params: {
        prompt: "A 12-second scene: Ade, the man in @Image2, says \"Good evening.\" in the timbre of @Audio1.",
        durationSec: 12, resolution: "720p", aspect: "16:9", sound: true, references: ["plates/wide.png", "references/ade/smile.png"],
        audioReferences: plan, kind: "video", taskMode: "generate", planId: "pl_1", passIndex: 0, provenance: { canonRevision: 3 },
      },
      imageReferences: [
        { name: "wide.png", contentType: "image/png", data: new Uint8Array([1]) },
        { name: "smile.png", contentType: "image/png", data: new Uint8Array([2]) },
      ],
      audioReferences: [{ name: "audio-1.wav", contentType: "audio/wav", data: voiceBytes }],
      ...overrides,
    });

    it("asks Higgsfield's price, then sends the pictures, the voice, the length, the shape and the sound", async () => {
      const { run, calls } = fakeExec([
        { match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 18 }) },
        ...UPLOADS,
        { match: /generate create wan3_0/, stdout: JSON.stringify(["job-w"]) },
      ]);
      encodedVoices.length = 0;
      const accepted = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", board());
      assert.equal(accepted.remoteId, "job-w");
      const cost = calls[0]!, create = creates(calls)[0]!;
      assert.deepEqual(cost.slice(0, 3), ["generate", "cost", "wan3_0"]);
      assert.ok(!cost.includes("--image-references") && !cost.includes("--audio-references"), "the price is asked without the media");
      // Each file goes up on its own before the create, which carries the ids (issue 3388); the
      // WAV voice goes up as the MP3 the host encoded from it (issue 3394).
      const uploaded = calls.filter((argv) => argv[0] === "upload").map((argv) => argv[2]!);
      assert.deepEqual(uploaded.map((file) => file.replace(/^.*[\\/]/, "")), ["reference-1.png", "reference-2.png", "voice-1.mp3"]);
      assert.deepEqual(encodedVoices.map((pair) => pair.map((file) => file.replace(/^.*[\\/]/, ""))), [["voice-1.wav", "voice-1.mp3"]]);
      assert.equal(calls.at(-1), create, "the create comes last");
      assert.deepEqual(create.slice(0, 3), ["generate", "create", "wan3_0"]);
      assert.match(flagValue(create, "--prompt")!, /@Image2.*@Audio1/);
      assert.equal(flagValue(create, "--duration"), "12");
      assert.equal(flagValue(create, "--resolution"), "720p");
      assert.equal(flagValue(create, "--aspect_ratio"), "16:9");
      assert.equal(flagValue(create, "--generate_audio"), "true");
      const pictures = create.flatMap((arg, at) => (arg === "--image-references" ? [create[at + 1]!] : []));
      assert.deepEqual(pictures, ["up-1", "up-2"], "in the order @Image1, @Image2");
      assert.equal(flagValue(create, "--audio-references"), "up-v1");
      assert.equal(existsSync(uploaded[2]!), false, "the voice's temporary copy does not outlive the submission");
      // The coordinator's own fields are not Wan's, and the CLI refuses an undeclared flag.
      for (const flag of ["--kind", "--taskMode", "--planId", "--passIndex", "--provenance", "--audioReferences", "--references", "--aspect", "--sound", "--durationSec"]) {
        assert.ok(!create!.includes(flag), `${flag} stayed home`);
      }
    });

    /*
     * Issue 3450. A board that opens on the board before sends that board's last frame as its
     * first picture, beside everything else, so it is the first file that goes up and @Image1 in
     * the words. What the take keeps of it (`openedOn`) is the Studio's, and never a flag.
     */
    it("sends the last frame of the board before as the first picture, and keeps its record home", async () => {
      const uploads: Array<{ name: string; bytes: number[] }> = [];
      const calls: string[][] = [];
      const run: CommandRunner = async (args) => {
        calls.push([...args]);
        if (args[1] === "cost") return { code: 0, stdout: JSON.stringify({ credits: 18 }), stderr: "" };
        if (args[0] === "upload") {
          uploads.push({ name: args[2]!.replace(/^.*[\\/]/, ""), bytes: [...await readFile(args[2]!)] });
          return { code: 0, stdout: JSON.stringify({ id: `up-${uploads.length}` }), stderr: "" };
        }
        return { code: 0, stdout: JSON.stringify(["job-f"]), stderr: "" };
      };
      const carried = board({
        params: {
          ...board().params,
          prompt: "@Image1: the last frame of the shot before this clip. Carries on from @Image1 at the same moment. Ade, the man in @Image3, says \"Good evening.\" in the timbre of @Audio1.",
          references: ["artifacts/boundary-sh_14-000000f1.png", "plates/wide.png", "references/ade/smile.png"],
          openedOn: { takeId: "tk_01J8G0000000000000000000S3", shotId: "sh_13", artifact: { id: "ar_01J8G0000000000000000000F1", hash: "sha256:0011223344556677" }, atSec: 10 },
        },
        imageReferences: [
          { name: "boundary.png", contentType: "image/png", data: new Uint8Array([9]) },
          { name: "wide.png", contentType: "image/png", data: new Uint8Array([1]) },
          { name: "smile.png", contentType: "image/png", data: new Uint8Array([2]) },
        ],
      });
      await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", carried);
      assert.deepEqual(uploads.map((upload) => [upload.name, upload.bytes]),
        [["reference-1.png", [9]], ["reference-2.png", [1]], ["reference-3.png", [2]], ["voice-1.mp3", [7, 7, 7, 7]]], "the frame first, then every picture and the voice");
      const create = creates(calls)[0]!;
      assert.deepEqual(create.flatMap((arg, at) => (arg === "--image-references" ? [create[at + 1]!] : [])), ["up-1", "up-2", "up-3"]);
      assert.equal(flagValue(create, "--audio-references"), "up-4");
      assert.match(flagValue(create, "--prompt")!, /^@Image1: the last frame of the shot before this clip\./);
      assert.ok(!create.some((arg) => /openedOn|taskMode|startFrame|frameArtifact/.test(arg)), "it is a picture among the pictures: no flag says otherwise");
      assert.ok(!calls[0]!.some((arg) => arg.includes("openedOn")), "nor is the price asked with it");
    });

    it("reads the length as the Bench files it, the route's own word, for the job and its price (Codex on PR 3362)", async () => {
      const { run, calls } = fakeExec([
        { match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 18 }) },
        ...UPLOADS,
        { match: /generate create wan3_0/, stdout: JSON.stringify(["job-b"]) },
      ]);
      // A Bench take: `duration` is `choice.wire`, and there is no `durationSec` at all.
      const bench = board();
      const { durationSec: _seconds, ...rest } = bench.params;
      bench.params = { ...rest, duration: "12" };
      await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", bench);
      assert.equal(flagValue(calls[0]!, "--duration"), "12", "the price is asked for the length chosen");
      assert.equal(flagValue(creates(calls)[0]!, "--duration"), "12");
      // A word the row never offered is no length at all: nothing is priced or sent for it.
      const odd = fakeExec([...UPLOADS, { match: /generate create/, stdout: JSON.stringify(["job-c"]) }]);
      const strange = board();
      strange.params = { ...rest, duration: "45" };
      await new HiggsfieldClient(odd.run, unreachableFetch, toMp3).submit("", strange);
      assert.ok(odd.calls.every((argv) => argv[0] === "upload" || argv[1] === "create"), "nothing was priced");
      assert.equal(flagValue(creates(odd.calls)[0]!, "--duration"), undefined);
    });

    it("refuses a job Higgsfield now prices above the estimate, before anything is made", async () => {
      const { run, calls } = fakeExec([
        { match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 30 }) },
        { match: /generate create/, stdout: JSON.stringify(["job-x"]) },
      ]);
      const refused = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", board()).then(() => null, (err: unknown) => err as Error & { submissionRejected?: boolean });
      assert.match(refused!.message, /now asks 30 credits for this job, above the 18/);
      assert.equal(calls.length, 1, "nothing was uploaded or made");
      // Witnessed as not made (Codex on PR 3362): Higgsfield takes no idempotency key, so a plain
      // error was an uncertain submit, and the queue asked whether a clip existed over the reason.
      assert.equal(refused!.submissionRejected, true);
      // A price check that could not be asked made nothing either, so the queue reads its class.
      const down = fakeExec([{ match: /generate cost/, code: 1, stderr: "connect ETIMEDOUT" }]);
      const failed = await new HiggsfieldClient(down.run, unreachableFetch, toMp3).submit("", board()).then(() => null, (err: unknown) => err as Error & { submissionRejected?: boolean });
      assert.match(failed!.message, /price check failed/);
      assert.equal(failed!.submissionRejected, true);
      assert.equal(down.calls.length, 1, "only the price was asked");
    });

    it("makes nothing when the job is cancelled while its price is asked (Codex on PR 3362)", async () => {
      const cancel = new AbortController();
      const calls: string[][] = [];
      const run: CommandRunner = async (args) => {
        calls.push([...args]);
        // The person cancels while Higgsfield is quoting: the queue aborts the submit's signal.
        if (args[1] === "cost") { cancel.abort(); return { code: 0, stdout: JSON.stringify({ credits: 18 }), stderr: "" }; }
        return { code: 0, stdout: JSON.stringify(["job-z"]), stderr: "" };
      };
      await assert.rejects(new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", board({ signal: cancel.signal })), { name: "AbortError" });
      assert.equal(calls.length, 1, "nothing was uploaded, and the clip was never asked for");
    });

    it("prices each size at its own rate", async () => {
      const { run, calls } = fakeExec([
        { match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 36 }) },
        ...UPLOADS,
        { match: /generate create/, stdout: JSON.stringify(["job-y"]) },
      ]);
      const hd = board();
      hd.params = { ...hd.params, resolution: "1080p" };
      await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", hd);
      assert.equal(creates(calls).length, 1, "12 s at 1080p is 36 credits, as priced");
    });

    it("waits out Higgsfield's concurrent-job refusal rather than holding the job as uncertain (issue 3401)", async () => {
      // A fifth Wan job was refused before anything was made, and the queue held it for the person.
      const { run, calls } = fakeExec([
        { match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 18 }) },
        ...UPLOADS,
        { match: /generate create wan3_0/, code: 3, stderr: 'Error: {"actions":[{"type":"upgrade_plan"}],"billing_period":"annual","concurrent_jobs_limit":4,"error_type":"rate_limit_reached","job_set_type":"wan3_0","plan_type":"ultimate","use_unlim":false}' },
      ]);
      const refused = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", board()).then(() => null, (err: unknown) => err);
      assert.ok(refused instanceof ProviderBusyError, "a busy account, not an uncertain submit");
      assert.match(refused.message, /already running 4 jobs/);
      assert.equal(refused.submissionRejected, true, "witnessed: nothing was made");
      assert.equal(creates(calls).length, 1);
      // Any other create failure stays uncertain: Higgsfield takes no idempotency key.
      const other = fakeExec([{ match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 18 }) }, ...UPLOADS,
        { match: /generate create wan3_0/, code: 1, stderr: "Error: connection reset" }]);
      const lost = await new HiggsfieldClient(other.run, unreachableFetch, toMp3).submit("", board()).then(() => null, (err: unknown) => err);
      assert.ok(!(lost instanceof ProviderBusyError));
    });

    it("refuses a WAV voice before anything is asked when the host has no MP3 encoder, and when it fails (issue 3394)", async () => {
      // Higgsfield signs a WAV's upload for a .mp3 object and refuses the bytes: thirteen voiced
      // boards of 2026-11-30 failed that way.
      const { run, calls } = fakeExec([{ match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 18 }) }, ...UPLOADS,
        { match: /generate create wan3_0/, stdout: JSON.stringify(["job-n"]) }]);
      const refused = await new HiggsfieldClient(run, unreachableFetch).submit("", board()).then(() => null, (err: unknown) => err as Error & { submissionRejected?: boolean });
      assert.match(refused!.message, /voice samples go up as MP3, and this host has no encoder for them/);
      assert.equal(refused!.submissionRejected, true);
      assert.equal(calls.length, 0, "nothing was priced or uploaded");
      // An encoder that fails makes nothing either, and says so.
      const broken: HiggsfieldVoiceEncoder = async () => { throw new Error("Unknown encoder 'libmp3lame'"); };
      const failed = await new HiggsfieldClient(run, unreachableFetch, broken).submit("", board()).then(() => null, (err: unknown) => err as Error & { submissionRejected?: boolean });
      assert.match(failed!.message, /could not be converted to MP3 — Unknown encoder 'libmp3lame'/);
      assert.equal(failed!.submissionRejected, true);
      assert.equal(creates(calls).length, 0, "no clip was asked for");
      // An MP3 sample goes up as it is, with no encoder at all.
      const mp3 = fakeExec([{ match: /generate cost wan3_0/, stdout: JSON.stringify({ credits: 18 }) }, ...UPLOADS,
        { match: /generate create wan3_0/, stdout: JSON.stringify(["job-m"]) }]);
      const asMp3 = board({ audioReferences: [{ name: "audio-1.mp3", contentType: "audio/mpeg", data: voiceBytes }] });
      assert.equal((await new HiggsfieldClient(mp3.run, unreachableFetch).submit("", asMp3)).remoteId, "job-m");
      assert.equal(flagValue(creates(mp3.calls)[0]!, "--audio-references"), "up-v1");
    });

    it("refuses voice bytes that are not the ones reviewed, and media it has no path for", async () => {
      const { run, calls } = fakeExec([{ match: /generate/, stdout: JSON.stringify({ credits: 18 }) }]);
      const client = new HiggsfieldClient(run, unreachableFetch);
      await assert.rejects(client.submit("", board({ audioReferences: [{ name: "a.wav", contentType: "audio/wav", data: new Uint8Array([9]) }] })),
        /do not match the reviewed binding/);
      await assert.rejects(client.submit("", board({ audioReferences: [] })), /incomplete audio reference plan/);
      await assert.rejects(client.submit("", board({ imageReferences: [], params: { ...board().params, references: [] } })), /unsupported audio reference route or budget/,
        "a voice rides only beside the speakers' pictures");
      await assert.rejects(client.submit("", board({ videoReferences: [{ contentType: "video/mp4", data: new Uint8Array([1]) }] })),
        (err: Error & { submissionRejected?: boolean }) => /pictures and voice samples only/.test(err.message) && err.submissionRejected === true,
        "refused before anything was sent, and said so");
      assert.equal(calls.length, 0, "nothing was asked of Higgsfield for any of them");
    });

    /*
     * Issue 3537. Happy Wan takes the same job at its own ceilings: a scene of up to ten speakers
     * carries ten voices, cited @Audio1 to @Audio10, priced at Happy Wan's own rate. The shared
     * plan held three until Codex's review of PR 3538, so a fourth voice failed validation in
     * every parser before it reached the route's own count.
     */
    const voicePlan = (count: number, route: string) => {
      const bytes = Array.from({ length: count }, (_, i) => new Uint8Array([7, 7, 7, i + 1]));
      const plan = { version: 1, disabled: false, route, problems: [],
        references: bytes.map((b, i) => ({ intent: "voice-reference", sheetId: `speaker-${i + 1}`, characterName: `Speaker ${i + 1}`, label: `@Audio${i + 1}`, sample: voiceSample(b) })) };
      return { plan, clips: bytes.map((data, i) => ({ name: `audio-${i + 1}.mp3`, contentType: "audio/mpeg" as const, data })) };
    };

    it("sends the same reviewed Wan pictures and voices through MartLLM under the approved cap", async () => {
      const route = "alibaba/happy-wan/reference-to-video";
      const { plan, clips } = voicePlan(10, route);
      const take = board({ model: "happy-wan-martllm", audioReferences: clips, idempotencyKey: "job-key", maxCostMicroUsd: 930_000 });
      take.params.audioReferences = plan;
      const bodies: Record<string, unknown>[] = [];
      const client = createProviderClients({ fetch: async (url, init) => {
        assert.equal(url, "https://api.martllm.com/v1/video/generations");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer secret");
        const body = JSON.parse(String(init?.body));
        bodies.push(body);
        if (body.validate) return Response.json({ valid: true, cost_usd: 0.91, within_max_cost: true });
        assert.equal(new Headers(init?.headers).get("idempotency-key"), "job-key");
        return Response.json({ id: "j-1", status: "queued" }, { status: 202 });
      } }).martllm!;
      const result = await client.submit("secret", take);
      assert.equal(result.remoteId, "j-1");
      assert.deepEqual(bodies[1], {
        model: route, prompt: take.params.prompt, duration_seconds: 12, aspect_ratio: "16:9", resolution: "720p",
        input_images: ["data:image/png;base64,AQ==", "data:image/png;base64,Ag=="],
        audio_url: clips.map(clip => "data:audio/mpeg;base64," + Buffer.from(clip.data).toString("base64")),
        audio: true, max_cost: 0.93,
      });
      assert.deepEqual(bodies[0], { ...bodies[1], validate: true });
      take.audioReferences = clips.slice().reverse();
      await assert.rejects(client.submit("secret", take), /reviewed binding/);
      assert.equal(bodies.length, 2);
    });

    it("sends a Happy Wan take with ten voices, at its own price", async () => {
      const { plan, clips } = voicePlan(10, "happy_wan");
      const { run, calls } = fakeExec([
        // 12 s at 720p is 33 credits on the row, so a quote of 33 is the price accepted.
        { match: /generate cost happy_wan/, stdout: JSON.stringify({ credits: 33 }) },
        ...UPLOADS.filter((upload) => !/voice/.test(String(upload.match))),
        ...clips.map((_, i) => ({ match: new RegExp(`^upload create .*voice-${i + 1}\\.mp3 `), stdout: JSON.stringify({ id: `up-v${i + 1}`, type: "audio" }) })),
        { match: /generate create happy_wan/, stdout: JSON.stringify(["job-h"]) },
      ]);
      const take = board({ model: "happy_wan", audioReferences: clips });
      take.params = { ...take.params, audioReferences: plan };
      const accepted = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", take);
      assert.equal(accepted.remoteId, "job-h");
      const create = creates(calls)[0]!;
      assert.deepEqual(create.slice(0, 3), ["generate", "create", "happy_wan"]);
      const voices = create.flatMap((arg, at) => (arg === "--audio-references" ? [create[at + 1]!] : []));
      assert.deepEqual(voices, clips.map((_, i) => `up-v${i + 1}`), "in the order @Audio1 to @Audio10");

      // Wan 3 refuses even three of them before asking anything: two is its budget.
      const three = voicePlan(3, "wan3_0");
      const refused = fakeExec([]);
      const wan3 = board({ audioReferences: three.clips });
      wan3.params = { ...wan3.params, audioReferences: three.plan };
      await assert.rejects(new HiggsfieldClient(refused.run, unreachableFetch, toMp3).submit("", wan3), /unsupported audio reference route or budget/);
      assert.equal(refused.calls.length, 0);
    });

    it("validates a plan of four to ten voices, and no more, wherever a plan is read", () => {
      const happy = SHIPPED_MANIFEST.models.find((row) => row.provider === "higgsfield" && row.id === "happy_wan")!;
      for (const count of [4, 7, 10]) {
        const { plan } = voicePlan(count, "happy_wan");
        assert.ok(CharacterAudioPlanSchema.safeParse(plan).success, `${count} voices parse`);
        // Each sample is 4.2 s: ten are 42 s, inside Happy Wan's 45.
        assert.equal(referenceInputProblem(happy, { references: ["a.png"], audioReferences: plan }), null, `${count} voices are admitted`);
      }
      const eleven = voicePlan(11, "happy_wan").plan;
      assert.equal(CharacterAudioPlanSchema.safeParse(eleven).success, false, "past the model's ten");
      assert.equal(referenceInputProblem(happy, { references: ["a.png"], audioReferences: eleven }), "Invalid reviewed character audio.");
    });
  });

  /**
   * Seed Audio 1.5 through Higgsfield (issue 3519): a script performed from the characters' voice
   * clips, on the account the film's boards are paid from.
   */
  describe("a Seed Audio 1.5 scene", () => {
    const ife = new Uint8Array([5, 5, 5]), ade = new Uint8Array([6, 6, 6]);
    const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
    const scene = (overrides: Partial<Parameters<HiggsfieldClient["submit"]>[1]> = {}): Parameters<HiggsfieldClient["submit"]>[1] => ({
      model: "seed_audio_1_5",
      capability: "scene-audio",
      params: {
        prompt: 'Ife uses reference audio 1. Ade uses reference audio 2.\nIfe: "Do you cook?"\nAde: "Yes."',
        referenceMedia: [{ kind: "audio", file: "voices/ife.mp3", durationSec: 7, hash: hash(ife) },
          { kind: "audio", file: "voices/ade.wav", durationSec: 4.2, hash: hash(ade) }],
        planId: "pl_s", provenance: { canonRevision: 4 },
      },
      mediaAudioReferences: [{ name: "ife.mp3", contentType: "audio/mpeg", durationSec: 7, data: ife },
        { name: "ade.wav", contentType: "audio/wav", durationSec: 4.2, data: ade }],
      ...overrides,
    });
    const VOICES = [
      { match: /^upload create .*voice-1\.mp3 /, stdout: JSON.stringify({ id: "up-ife", type: "audio" }) },
      { match: /^upload create .*voice-2\.mp3 /, stdout: JSON.stringify({ id: "up-ade", type: "audio" }) },
    ];

    it("is a priced Higgsfield row and a capability the provider declares", () => {
      const row = SHIPPED_MANIFEST.models.find((m) => m.provider === "higgsfield" && m.id === "seed_audio_1_5")!;
      assert.equal(row.capability, "scene-audio");
      assert.ok(PROVIDERS.higgsfield.capabilities.includes("scene-audio"));
      assert.equal(row.accepts.referenceImages, 0, "Higgsfield's route takes no picture");
      assert.equal(row.accepts.referenceAudio, 6);
      assert.deepEqual(row.pricing, { kind: "perSecond", microUsdPerSecond: 23_800 });
      // Estimated at its ceiling, as fal's row is: the script, not the person, sets the length.
      assert.equal(estimateMicroUsd(row, {}), 360 * 23_800);
    });

    it("asks the price, sends the voices up as MP3 in order, and creates with the mode and the translation setting said out loud", async () => {
      const { run, calls } = fakeExec([
        { match: /generate cost seed_audio_1_5/, stdout: JSON.stringify({ credits: 7.93 }) },
        ...VOICES,
        { match: /generate create seed_audio_1_5/, stdout: JSON.stringify(["job-s"]) },
      ]);
      encodedVoices.length = 0;
      const accepted = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", scene());
      assert.equal(accepted.remoteId, "job-s");
      const cost = calls[0]!, create = creates(calls)[0]!;
      assert.deepEqual(cost.slice(0, 3), ["generate", "cost", "seed_audio_1_5"]);
      assert.ok(!cost.includes("--audio-references"), "the price is asked without the voices");
      assert.deepEqual(calls.filter((argv) => argv[0] === "upload").map((argv) => argv[2]!.replace(/^.*[\\/]/, "")), ["voice-1.mp3", "voice-2.mp3"]);
      assert.deepEqual(encodedVoices.map((pair) => pair.map((file) => file.replace(/^.*[\\/]/, ""))), [["voice-2.wav", "voice-2.mp3"]],
        "only the WAV is encoded");
      assert.equal(calls.at(-1), create, "the create comes last");
      assert.match(flagValue(create, "--prompt")!, /reference audio 1/);
      // Without these the CLI refuses every Seed Audio create on its own defaults (2026-12-07).
      assert.equal(flagValue(create, "--mode"), "generate");
      assert.equal(flagValue(create, "--dialogue_enhancement"), "off");
      assert.equal(flagValue(create, "--format"), "wav");
      assert.deepEqual(create.filter((_, i) => create[i - 1] === "--audio-references"), ["up-ife", "up-ade"]);
      for (const internal of ["--planId", "--provenance", "--referenceMedia", "--durationSec"]) assert.ok(!create.includes(internal), internal);
    });

    it("refuses a quote above the ceiling it was admitted at, before anything goes up", async () => {
      const { run, calls } = fakeExec([{ match: /generate cost seed_audio_1_5/, stdout: JSON.stringify({ credits: 999 }) }, ...VOICES]);
      const refused = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", scene()).then(() => null, (err: unknown) => err as Error);
      assert.match(refused!.message, /now asks 999 credits/);
      assert.equal(calls.filter((argv) => argv[0] === "upload").length, 0);
    });

    it("refuses clips that are not the reviewed ones, a picture, and a clip with no binding", async () => {
      const { run, calls } = fakeExec([{ match: /generate/, stdout: JSON.stringify({ credits: 1 }) }]);
      const client = new HiggsfieldClient(run, unreachableFetch, toMp3);
      const swapped = scene({ mediaAudioReferences: [{ name: "ife.mp3", contentType: "audio/mpeg", durationSec: 7, data: ade }, scene().mediaAudioReferences![1]!] });
      await assert.rejects(client.submit("", swapped), /do not match the reviewed binding/);
      const longer = scene({ mediaAudioReferences: [{ ...scene().mediaAudioReferences![0]!, durationSec: 7.5 }, scene().mediaAudioReferences![1]!] });
      await assert.rejects(client.submit("", longer), /do not match the reviewed binding/);
      await assert.rejects(client.submit("", scene({ mediaAudioReferences: [scene().mediaAudioReferences![0]!] })), /incomplete scene voice clips/);
      await assert.rejects(client.submit("", scene({ params: { ...scene().params, references: ["portrait.png"] },
        imageReferences: [{ name: "portrait.png", contentType: "image/png", data: new Uint8Array([1]) }] })), /image|picture|reference/i);
      await assert.rejects(client.submit("", scene({ videoReferences: [{ contentType: "video/mp4", data: new Uint8Array([1]) }] })),
        /only a script and its reviewed voice clips/);
      await assert.rejects(client.submit("", scene({ params: { ...scene().params, prompt: "  " } })), /script/);
      assert.equal(calls.length, 0, "nothing was asked of Higgsfield for any of them");
    });

    it("files a WAV result as a .wav", async () => {
      const { run } = fakeExec([{ match: /generate get/, stdout: JSON.stringify({ id: "s", status: "completed", result_url: "https://assets.test/scene.wav" }) }]);
      const fetchImpl: FetchLike = async () => new Response(new Uint8Array([82, 73, 70, 70]), { status: 200, headers: { "content-type": "audio/wav" } });
      const artifacts = await new HiggsfieldClient(run, fetchImpl).fetchArtifacts("", "s");
      assert.deepEqual(artifacts.map((a) => [a.name, a.contentType]), [["output-1.wav", "audio/wav"]]);
    });
  });

  /**
   * Seed Audio 1.5's stem separation through Higgsfield (issue 3564): a clip's sound split so the
   * Cut keeps its dialogue without the music, with the arguments that passed the CLI on 2026-12-08.
   */
  describe("a Seed Audio 1.5 separation", () => {
    const recording = new Uint8Array([7, 7, 7, 7]);
    const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
    const separation = (overrides: Partial<Parameters<HiggsfieldClient["submit"]>[1]> = {}): Parameters<HiggsfieldClient["submit"]>[1] => ({
      model: "seed_audio_1_5_separation",
      capability: "sound-separation",
      params: {
        prompt: "Separate the dialogue from the background music. Keep every spoken word; remove the music completely.",
        referenceMedia: [{ kind: "audio", file: ".staging/remove-music/film/a.mp3", durationSec: 20.04, hash: `sha256:${hash(recording)}` }],
        durationSec: 20.04, clipId: "cl_a", from: { kind: "take", takeId: "tk_a" }, inSec: 0,
      },
      mediaAudioReferences: [{ name: "audio-1.mp3", contentType: "audio/mpeg", durationSec: 20.04, data: recording }],
      ...overrides,
    });
    const UPLOAD = { match: /^upload create .*recording\.mp3 /, stdout: JSON.stringify({ id: "up-rec", type: "audio" }) };

    it("is a row of its own, under a capability no scene picker offers, priced by the recording's seconds", () => {
      const row = SHIPPED_MANIFEST.models.find((m) => m.provider === "higgsfield" && m.id === "seed_audio_1_5_separation")!;
      assert.equal(row.capability, "sound-separation");
      assert.ok(PROVIDERS.higgsfield.capabilities.includes("sound-separation"));
      assert.equal(row.accepts.referenceAudio, 1);
      assert.deepEqual(row.pricing, { kind: "perSecond", microUsdPerSecond: 1_325 });
      assert.ok(!SHIPPED_MANIFEST.models.some((m) => m.capability === "scene-audio" && m.id === row.id));
      // Every quote Higgsfield gave sits at or under the price the Studio shows for the same recording.
      for (const [seconds, credits] of [[20.04, 0.56], [22.04, 0.61], [28.05, 0.77], [35.04, 0.96], [36.04, 0.98], [60, 1.59], [600, 15.86]] as const) {
        const priced = estimateMicroUsd(row, { durationSec: separationPricedSeconds(seconds) }) / HIGGSFIELD_MICRO_USD_PER_CREDIT;
        assert.ok(credits <= priced + 0.01, `${seconds} s was quoted ${credits}, priced ${priced}`);
      }
    });

    it("sends the recording up as MP3, asks the price with it, and creates as seed_audio_1_5 with every setting the CLI's rules want", async () => {
      const { run, calls } = fakeExec([
        UPLOAD,
        { match: /generate cost seed_audio_1_5 /, stdout: JSON.stringify({ credits: 0.56 }) },
        { match: /generate create seed_audio_1_5 /, stdout: JSON.stringify(["job-sep"]) },
      ]);
      const accepted = await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", separation());
      assert.equal(accepted.remoteId, "job-sep");
      assert.deepEqual(calls.map((argv) => argv.slice(0, 2).join(" ")), ["upload create", "generate cost", "generate create"]);
      const cost = calls[1]!, create = creates(calls)[0]!;
      assert.equal(cost[2], "seed_audio_1_5", "the job type, not the row's id");
      assert.equal(create[2], "seed_audio_1_5");
      // The price goes by the recording's length, so it is asked with the recording.
      assert.equal(flagValue(cost, "--audio-references"), "up-rec");
      assert.equal(flagValue(create, "--audio-references"), "up-rec");
      // Without each of these the CLI refused the separation on its own rules (2026-12-08).
      for (const [flag, value] of [["--mode", "stem_separation"], ["--format", "wav"], ["--dialogue_enhancement", "off"], ["--speech_rate", "0"],
        ["--loudness_rate", "0"], ["--pitch_rate", "0"], ["--batch_size", "1"]] as const) assert.equal(flagValue(create, flag), value, flag);
      assert.match(flagValue(create, "--prompt")!, /Separate the dialogue/);
      for (const internal of ["--clipId", "--from", "--inSec", "--referenceMedia", "--durationSec"]) assert.ok(!create.includes(internal), internal);
    });

    it("encodes a WAV recording to MP3 before it goes up", async () => {
      const { run, calls } = fakeExec([
        UPLOAD,
        { match: /generate cost/, stdout: JSON.stringify({ credits: 0.56 }) },
        { match: /generate create/, stdout: JSON.stringify(["job-wav"]) },
      ]);
      encodedVoices.length = 0;
      await new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", separation({
        mediaAudioReferences: [{ name: "audio-1.wav", contentType: "audio/wav", durationSec: 20.04, data: recording }],
      }));
      assert.deepEqual(encodedVoices.map((pair) => pair.map((file) => file.replace(/^.*[\\/]/, ""))), [["recording.wav", "recording.mp3"]]);
      assert.equal(calls[0]![2]!.replace(/^.*[\\/]/, ""), "recording.mp3");
    });

    it("refuses a quote above the price shown, and makes nothing", async () => {
      const { run, calls } = fakeExec([UPLOAD, { match: /generate cost/, stdout: JSON.stringify({ credits: 3 }) }]);
      await assert.rejects(new HiggsfieldClient(run, unreachableFetch, toMp3).submit("", separation()), /now asks 3 credits/);
      assert.equal(creates(calls).length, 0);
    });

    it("refuses a recording that is not the one priced, a second one, a voice, and a missing prompt, before anything goes up", async () => {
      const { run, calls } = fakeExec([{ match: /./, stdout: JSON.stringify({ credits: 0.1, id: "x" }) }]);
      const client = new HiggsfieldClient(run, unreachableFetch, toMp3);
      const other = new Uint8Array([8, 8, 8, 8]);
      await assert.rejects(client.submit("", separation({ mediaAudioReferences: [{ name: "a.mp3", contentType: "audio/mpeg", durationSec: 20.04, data: other }] })),
        /does not match the one priced/);
      await assert.rejects(client.submit("", separation({ mediaAudioReferences: [{ name: "a.mp3", contentType: "audio/mpeg", durationSec: 25, data: recording }] })),
        /does not match the one priced/);
      const two = separation().params["referenceMedia"] as unknown[];
      await assert.rejects(client.submit("", separation({ params: { ...separation().params, referenceMedia: [...two, ...two] } })), /one recording/);
      await assert.rejects(client.submit("", separation({ audioReferences: [{ name: "v.mp3", contentType: "audio/mpeg", data: recording }] })), /one recording/);
      await assert.rejects(client.submit("", separation({ params: { ...separation().params, prompt: " " } })), /prompt/);
      const long = { kind: "audio", file: "a.mp3", durationSec: 121, hash: `sha256:${hash(recording)}` };
      await assert.rejects(client.submit("", separation({ params: { ...separation().params, referenceMedia: [long] } })), /up to 120 seconds/);
      assert.equal(calls.length, 0, "nothing was asked of Higgsfield for any of them");
    });

    it("is offered with the account's other work, and refused with it when the account cannot pay", async () => {
      const signedIn = fakeExec([{ match: /account status/, stdout: JSON.stringify({ credits: 12 }) }]);
      const probes = await new HiggsfieldClient(signedIn.run, unreachableFetch).validateKey("");
      assert.equal(probes.find((probe) => probe.capability === "sound-separation")?.available, true);
      const broke = fakeExec([{ match: /account status/, stdout: JSON.stringify({ credits: 0 }) }]);
      const none = await new HiggsfieldClient(broke.run, unreachableFetch).validateKey("");
      assert.equal(none.find((probe) => probe.capability === "sound-separation")?.available, false);
    });
  });

  it("maps job status onto the queue's states, and names one it does not know", async () => {
    const states = async (status: string) => {
      const { run } = fakeExec([{ match: /generate get/, stdout: JSON.stringify({ id: "j", status }) }]);
      return new HiggsfieldClient(run, unreachableFetch).poll("", "j");
    };
    assert.deepEqual(await states("completed"), { state: "succeeded" });
    assert.deepEqual(await states("queued"), { state: "queued" });
    // A charged board's first poll said "waiting", and the job was failed and left unwatched (issue 3394).
    assert.deepEqual(await states("waiting"), { state: "queued" });
    assert.deepEqual(await states("in_progress"), { state: "running" });
    assert.deepEqual(await states("canceled"), { state: "cancelled" });
    assert.equal((await states("failed")).state, "failed");
    // Loud, like fal's: only "completed" has been seen against a live account, so an
    // unrecognised value must surface with the provider's own word rather than poll forever.
    const surprise = await states("marinating");
    assert.equal(surprise.state, "failed");
    assert.match(surprise.error!, /unexpected status "marinating"/);
  });

  it("downloads the result url and ignores the thumbnail beside it", async () => {
    const { run } = fakeExec([
      {
        match: /generate get/,
        stdout: JSON.stringify({
          id: "j",
          status: "completed",
          result_url: "https://assets.test/full.png",
          min_result_url: "https://assets.test/thumb.webp",
        }),
      },
    ]);
    const fetched: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      fetched.push(url);
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } });
    };
    const artifacts = await new HiggsfieldClient(run, fetchImpl).fetchArtifacts("", "j");
    assert.deepEqual(fetched, ["https://assets.test/full.png"]);
    assert.deepEqual(
      artifacts.map((a) => a.name),
      ["output-1.png"],
    );
  });

  it("reports a signed-out CLI as a provider fault, not a work failure (R-4)", async () => {
    const { run } = fakeExec([{ match: /generate get/, code: 1, stderr: "Session expired" }]);
    await assert.rejects(new HiggsfieldClient(run, unreachableFetch).poll("", "j"), (err: unknown) => {
      assert.ok(err instanceof ProviderAuthError);
      return true;
    });
  });

  it("validates on the free account probe, and says so when the account cannot pay", async () => {
    const ok = fakeExec([
      { match: /account status/, stdout: JSON.stringify({ credits: 12.5, email: "someone@example.test" }) },
    ]);
    assert.deepEqual(await new HiggsfieldClient(ok.run, unreachableFetch).validateKey(""), [
      { capability: "image", available: true },
      { capability: "video", available: true },
      { capability: "scene-audio", available: true },
      { capability: "sound-separation", available: true },
    ]);
    // Never a real generation (§2.4): the probe reads the balance and nothing else.
    assert.deepEqual(ok.calls[0]!.slice(0, 2), ["account", "status"]);

    const broke = fakeExec([{ match: /account status/, stdout: JSON.stringify({ credits: 0 }) }]);
    const probes = await new HiggsfieldClient(broke.run, unreachableFetch).validateKey("");
    assert.equal(probes[0]!.available, false);
    assert.match(probes[0]!.reason!, /no credit/);

    const out = fakeExec([{ match: /account status/, code: 1, stderr: "Not authenticated" }]);
    const signedOut = await new HiggsfieldClient(out.run, unreachableFetch).validateKey("");
    assert.equal(signedOut[0]!.available, false);
    assert.match(signedOut[0]!.reason!, /auth login/);
  });

  it("cancel spends nothing, because the CLI has no cancel verb", async () => {
    const { run, calls } = fakeExec([]);
    await new HiggsfieldClient(run, unreachableFetch).cancel("", "j");
    assert.deepEqual(calls, []);
  });

  it("declares nothing it cannot honour — a listing without our key cannot reconcile", async () => {
    const { run } = fakeExec([]);
    assert.deepEqual(new HiggsfieldClient(run, unreachableFetch).declarations, {
      supportsIdempotencyKey: false,
      supportsLookupByKey: false,
      supportsListRecent: false,
      reportsCost: false,
    });
  });
});

describe("fal continuation dispatch (SPEC-019 R-50, issues 461 and 629)", () => {
  const submit = async (over: Partial<Parameters<FalClient["submit"]>[1]> = {}, durationSec = 7) => {
    let sent: Record<string, unknown> = {};
    let endpoint = "";
    const fetchImpl: FetchLike = async (url, init) => {
      endpoint = url;
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
    };
    await new FalClient(fetchImpl).submit("k", {
      model: "veo-3.1",
      capability: "video",
      params: {
        prompt: "the tide turns",
        references: [],
        taskMode: "continue",
        route: "fal-ai/veo3.1/extend-video",
        continuedFrom: "tk_01J8F0000000000000000000B2",
        durationSec,
      },
      videoSource: { contentType: "video/mp4", data: new Uint8Array([0, 1, 2, 3]) },
      ...over,
    });
    return { sent, endpoint };
  };

  it("sends the footage as video_url, on the sibling route, and nothing of ours beside it", async () => {
    const { sent, endpoint } = await submit();
    assert.match(endpoint, /fal-ai\/veo3\.1\/extend-video$/, "the mode is a route, not a field (T-1)");
    assert.equal(sent["video_url"], "data:video/mp4;base64,AAECAw==");
    // The sibling route accepts exactly seven seconds, independently of generation's 4s/6s/8s.
    assert.equal(sent["duration"], "7s");
    // Ours, not fal's: the edge is recorded on the take, and the footage already travelled above.
    assert.ok(!("continuedFrom" in sent), "the predecessor id is never sent to a provider");
    assert.ok(!("taskMode" in sent));
    assert.ok(!("route" in sent));
    assert.ok(!("references" in sent));
  });

  it("refuses without the footage rather than extending nothing", async () => {
    // Silently dropping it would submit a paid text-to-video request under a continuation's name,
    // which is the failure the whole capability is built to avoid.
    await assert.rejects(() => submit({ videoSource: undefined }), /needs the footage being extended/);
  });

  it("refuses a generation-only duration before enqueueing the continuation", async () => {
    await assert.rejects(() => submit({}, 6), /cannot be asked for 6s.*offers 7s/);
  });

  it("refuses a clip over the inline ceiling, early and by name", async () => {
    await assert.rejects(
      () => submit({ videoSource: { contentType: "video/mp4", data: new Uint8Array(49 * 1024 * 1024) } }),
      /over the inline limit/,
    );
  });
});

describe("fal motion references ride in the field the row names (issue 852)", () => {
  const clip = { contentType: "video/mp4" as const, data: new Uint8Array([0, 1, 2, 3]) };
  const submit = async (over: Partial<Parameters<FalClient["submit"]>[1]> = {}) => {
    let sent: Record<string, unknown> = {};
    let endpoint = "";
    const fetchImpl: FetchLike = async (url, init) => {
      endpoint = url;
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-2" }), { status: 200 });
    };
    await new FalClient(fetchImpl).submit("k", {
      model: "minimax-h3",
      capability: "video",
      params: { prompt: "the tide turns", references: [], continuedFrom: "tk_01J8F0000000000000000000B2", durationSec: 6 },
      videoReferences: [clip],
      ...over,
    });
    return { sent, endpoint };
  };

  it("lands a clip alone on the reference route, in reference_video_urls, with nothing of ours beside it", async () => {
    const { sent, endpoint } = await submit();
    assert.match(endpoint, /minimax\/h3\/reference-to-video$/, "a clip alone is still a reference dispatch");
    assert.deepEqual(sent["reference_video_urls"], ["data:video/mp4;base64,AAECAw=="]);
    assert.ok(!("video_url" in sent), "not the extend route's field — H3 has no such route");
    assert.ok(!("reference_image_urls" in sent), "no pictures were sent, so no picture array");
    assert.ok(!("continuedFrom" in sent) && !("videoReferences" in sent), "the edge and the paths are ours");
    assert.equal(sent["duration"], 6);
  });

  it("keeps the pictures in their own array beside the clip", async () => {
    const { sent } = await submit({
      params: { prompt: "x", references: ["a.png"], continuedFrom: "tk_01J8F0000000000000000000B2", durationSec: 6 },
      imageReferences: [{ name: "a.png", contentType: "image/png", data: new Uint8Array([9]) }],
    });
    assert.deepEqual(sent["reference_image_urls"], ["data:image/png;base64,CQ=="]);
    assert.deepEqual(sent["reference_video_urls"], ["data:video/mp4;base64,AAECAw=="]);
  });

  it("refuses a row that names no video field, and a frame route, rather than dropping the clip", async () => {
    // Seedance has a reference route and publishes video seconds, but names no field for the
    // clip — the exact row the budget's field gate exists for.
    await assert.rejects(
      () => submit({ model: "wan-2.7", params: { prompt: "x", references: [], durationSec: 5 } }),
      /names no field for a video reference/,
    );
    await assert.rejects(
      () =>
        submit({
          params: { prompt: "x", references: ["a.png"], taskMode: "first-frame", route: "minimax/h3/image-to-video", durationSec: 6 },
          imageReferences: [{ name: "a.png", contentType: "image/png", data: new Uint8Array([9]) }],
        }),
      /rides on the reference route, not first-frame/,
    );
  });
});

describe("fal submit/poll round-trip carries the endpoint in the remote id", () => {
  it("polls the endpoint-scoped status url", async () => {
    const seen: string[] = [];
    let sent: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (url, init) => {
      seen.push(url);
      if (url.endsWith("/status")) return new Response(JSON.stringify({ status: "IN_PROGRESS" }), { status: 200 });
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-9" }), { status: 200 });
    };
    const client = new FalClient(fetchImpl);
    const submitted = await client.submit("k", {
      model: "flux-2-pro",
      capability: "image",
      params: {
        prompt: "x",
        references: [],
        referenceRoles: [],
        artDirection: { version: 1 },
        continuedFrom: "tk_01J8F0000000000000000000B2",
        output: { width: 1024, height: 1280, aspect: "4:5", resolution: "1MP" },
      },
    });
    assert.equal(submitted.remoteId, "fal-ai/flux-2-pro::req-9");
    assert.deepEqual(sent["image_size"], { width: 1024, height: 1280 });
    assert.ok(!("aspect_ratio" in sent));
    assert.ok(!("resolution" in sent));
    assert.ok(!("output" in sent));
    assert.ok(!("references" in sent));
    assert.ok(!("referenceRoles" in sent));
    assert.ok(!("artDirection" in sent));
    assert.ok(!("continuedFrom" in sent));
    const poll = await client.poll("k", submitted.remoteId);
    assert.equal(poll.state, "running");
    assert.match(seen[1]!, /fal-ai\/flux-2-pro\/requests\/req-9\/status/);
  });

  it("asks for a video length in the route's own word, never our field name", async () => {
    // Read from the schemas: every fal video route declares `duration` as a string out of a
    // fixed list, and the lists disagree. We sent `durationSec` as a number, a field none of
    // them declares — so every video dispatch ran at the provider's default length while the
    // estimate had been computed from the seconds the scene planned.
    const bodyFor = async (model: string, durationSec: number): Promise<Record<string, unknown>> => {
      let sent: Record<string, unknown> = {};
      const client = new FalClient(async (_url, init) => {
        sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
      });
      await client.submit("k", {
        model,
        capability: "video",
        params: { prompt: "the harbour at dusk", references: [], durationSec },
      });
      return sent;
    };

    const seedance = await bodyFor("seedance-2.0", 6);
    assert.equal(seedance["duration"], "6", "seedance counts in bare seconds");
    assert.ok(!("durationSec" in seedance), "our own field name never reaches the wire");

    const veo = await bodyFor("veo-3.1", 8);
    assert.equal(veo["duration"], "8s", "veo wants the s");

    const kling = await bodyFor("kling-3-pro", 5);
    assert.equal(kling["duration"], "5");
  });

  it("dispatches a music job to its own route, carrying the lyrics the route requires", async () => {
    // The first capability here that is neither image nor video, so it is worth proving the
    // whole path rather than assuming it: the route id has no `fal-ai/` prefix, `lyrics` is a
    // required field with no analogue in any earlier dispatch, and the length is a number in a
    // continuous range rather than a member of a published enum.
    let url = "";
    let sent: Record<string, unknown> = {};
    const client = new FalClient(async (requested, init) => {
      url = requested;
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-music" }), { status: 200 });
    });
    const submitted = await client.submit("k", {
      model: "minimax-music-3",
      capability: "music",
      params: {
        prompt: "slow gospel soul, 68 bpm, Rhodes and brushed drums",
        lyrics: "[verse]\nthe harbour keeps what the tide forgets",
        durationSec: 180,
        references: [],
      },
    });

    assert.match(url, /minimax\/music-3$/, "the route carries no fal-ai prefix");
    assert.equal(sent["prompt"], "slow gospel soul, 68 bpm, Rhodes and brushed drums");
    // Required by Music3Input. A pass-through field, but the one whose absence 422s the job.
    assert.equal(sent["lyrics"], "[verse]\nthe harbour keeps what the tide forgets");
    // A number, not "180": the schema types `duration` as a number.
    assert.equal(sent["duration"], 180);
    assert.equal(typeof sent["duration"], "number");
    assert.ok(!("durationSec" in sent), "our own field name never reaches the wire");
    assert.ok(!("references" in sent), "an empty reference list is ours, not fal's");
    // The remote id carries the endpoint so polling knows where to look.
    assert.match(submitted.remoteId, /minimax\/music-3/);
  });

  it("refuses a length the route does not offer, rather than dropping it", async () => {
    // Sending nothing is the bug this replaced: the provider's default length runs while the
    // estimate was computed from the seconds the job carries. The reachable case is a job
    // journalled before an upgrade, still holding an unsnapped 6.5s.
    let fetches = 0;
    const client = new FalClient(async () => {
      fetches += 1;
      return new Response(JSON.stringify({ request_id: "req" }), { status: 200 });
    });
    await assert.rejects(
      client.submit("k", {
        model: "veo-3.1",
        capability: "video",
        params: { prompt: "x", references: [], durationSec: 6.5 },
      }),
      /veo-3\.1 cannot be asked for 6\.5s/,
    );
    assert.equal(fetches, 0, "refused before the money moves");
  });

  it("refuses references for a model with no edit route, before any network call", async () => {
    let fetches = 0;
    const client = new FalClient(async () => {
      fetches += 1;
      return new Response(JSON.stringify({ request_id: "req" }), { status: 200 });
    });
    await assert.rejects(
      client.submit("k", {
        model: "flux-2-pro",
        capability: "image",
        params: { prompt: "x", references: ["references/maren-kest/main.png"] },
      }),
      /flux-2-pro has no reference-image route/,
    );
    assert.equal(fetches, 0);
  });

  it("a job carrying references lands on the edit route, inlined as data URIs", async () => {
    const seen: string[] = [];
    let sent: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (url, init) => {
      seen.push(url);
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-4" }), { status: 200 });
    };
    const submitted = await new FalClient(fetchImpl).submit("k", {
      model: "nano-banana-2",
      capability: "image",
      params: {
        prompt: "x",
        references: ["references/maren-kest/main.png"],
        output: { width: 1024, height: 1280, aspect: "4:5", resolution: "2K" },
      },
      imageReferences: [{ name: "main.png", contentType: "image/png", data: new Uint8Array([1, 2, 3]) }],
    });
    assert.match(seen[0]!, /fal-ai\/nano-banana-2\/edit$/);
    assert.deepEqual(sent["image_urls"], ["data:image/png;base64,AQID"]);
    assert.equal(sent["resolution"], "2K");
    // The remote id carries the edit route, so polling and cancelling stay endpoint-scoped.
    assert.equal(submitted.remoteId, "fal-ai/nano-banana-2/edit::req-4");
    assert.ok(!("references" in sent));
  });

  it("the same model with no references stays on the text route", async () => {
    const seen: string[] = [];
    let sent: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (url, init) => {
      seen.push(url);
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-5" }), { status: 200 });
    };
    await new FalClient(fetchImpl).submit("k", {
      model: "nano-banana-2",
      capability: "image",
      params: { prompt: "x", references: [], output: { width: 1024, height: 1280, aspect: "4:5", resolution: "1K" } },
    });
    assert.match(seen[0]!, /fal-ai\/nano-banana-2$/);
    assert.ok(!("image_urls" in sent));
  });

  it("refuses to submit when a promised reference did not resolve to bytes", async () => {
    let fetches = 0;
    const client = new FalClient(async () => {
      fetches += 1;
      return new Response(JSON.stringify({ request_id: "req" }), { status: 200 });
    });
    await assert.rejects(
      client.submit("k", {
        model: "nano-banana-2",
        capability: "image",
        params: { prompt: "x", references: ["a.png", "b.png"] },
        imageReferences: [{ name: "a.png", contentType: "image/png", data: new Uint8Array([1]) }],
      }),
      /not every image reference was prepared/,
    );
    assert.equal(fetches, 0);
  });

  it("refuses an inline payload too large to be a reference", async () => {
    let fetches = 0;
    const client = new FalClient(async () => {
      fetches += 1;
      return new Response(JSON.stringify({ request_id: "req" }), { status: 200 });
    });
    await assert.rejects(
      client.submit("k", {
        model: "nano-banana-2",
        capability: "image",
        params: { prompt: "x", references: ["huge.png"] },
        imageReferences: [
          { name: "huge.png", contentType: "image/png", data: new Uint8Array(9 * 1024 * 1024) },
        ],
      }),
      /over the inline limit/,
    );
    assert.equal(fetches, 0);
  });
});

describe("provider artifact filenames match their declared image format", () => {
  it("fal preserves JPEG and WebP extensions", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const fetchImpl: FetchLike = async (url) => {
      if (url.endsWith("/requests/req-1")) {
        return new Response(JSON.stringify({
          images: [
            { url: "https://assets.test/a", content_type: "image/jpeg" },
            { url: "https://assets.test/b", content_type: "image/webp" },
          ],
        }), { status: 200 });
      }
      return new Response(bytes, { status: 200 });
    };
    const artifacts = await new FalClient(fetchImpl).fetchArtifacts("k", "fal-ai/flux-2-pro::req-1");
    assert.deepEqual(artifacts.map((artifact) => artifact.name), ["output-1.jpg", "output-2.webp"]);
  });

  it("higgsfield names the file from the served content type, not the url", async () => {
    // The result url carries no extension we can trust, so the download's own content type is
    // what decides — a webp landing as ".png" is a file nothing downstream opens.
    const { run } = fakeExec([
      { match: /generate get/, stdout: JSON.stringify({ id: "j", result_url: "https://assets.test/a" }) },
    ]);
    const fetchImpl: FetchLike = async () =>
      new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/webp" } });
    const artifacts = await new HiggsfieldClient(run, fetchImpl).fetchArtifacts("", "j");
    assert.deepEqual(artifacts.map((artifact) => artifact.name), ["output-1.webp"]);
  });
});

describe("the CLI can arrive after the app has started (issue 137)", () => {
  it("binds on first use, not at launch, so an install does not need a restart", async () => {
    let installed = false;
    let probes = 0;
    const runner = lazyHiggsfieldRunner(
      async () => {
        probes += 1;
        return installed ? { command: "C:/app/hf.exe", source: "bundled" as const, version: "1.1.22" } : null;
      },
      () => async () => ({ code: 0, stdout: "{}", stderr: "" }),
    );

    // Before: the remedy, not an ENOENT — an absent CLI is not the shot having failed (R-4).
    const missing = await runner(["account", "status"]);
    assert.equal(missing.code, null);
    assert.match(missing.stderr, /not installed/);

    installed = true;
    assert.equal((await runner(["account", "status"])).code, 0);
    // And once bound it stays bound: discovery is not re-run on every call.
    await runner(["account", "status"]);
    assert.equal(probes, 2);
  });
});

describe("which account the provider bills (issue 137)", () => {
  /** The shape `workspace list --json` really returns, taken from a live account. */
  const LIVE = JSON.stringify([
    {
      id: "92d16af0-3eee-4d61-9632-8ef1f2ab9771",
      name: null,
      plan_type: "ultimate",
      credits: 0.5,
      is_selected: true,
      user_role: "owner",
    },
  ]);

  it("maps the CLI's field names, and keeps a personal account's null name", async () => {
    const rows = await higgsfieldWorkspaces("hf", async () => ({ code: 0, stdout: LIVE, stderr: "" }));
    assert.deepEqual(rows, [
      {
        id: "92d16af0-3eee-4d61-9632-8ef1f2ab9771",
        // Null, not the id: a personal context has no name, and printing a UUID at somebody
        // is not a better answer than saying so.
        name: null,
        plan: "ultimate",
        credits: 0.5,
        role: "owner",
        selected: true,
      },
    ]);
  });

  it("treats an unreadable listing as no picker, never as a fault", async () => {
    const failed = await higgsfieldWorkspaces("hf", async () => ({ code: 1, stdout: "", stderr: "nope" }));
    assert.deepEqual(failed, []);
    const garbage = await higgsfieldWorkspaces("hf", async () => ({ code: 0, stdout: "not json", stderr: "" }));
    assert.deepEqual(garbage, []);
    const wrongShape = await higgsfieldWorkspaces("hf", async () => ({ code: 0, stdout: '{"a":1}', stderr: "" }));
    assert.deepEqual(wrongShape, []);
    // A row with no id cannot be selected, so it is dropped rather than shown unusable.
    const noId = await higgsfieldWorkspaces("hf", async () => ({ code: 0, stdout: '[{"name":"x"}]', stderr: "" }));
    assert.deepEqual(noId, []);
  });

  it("unset is its own verb — clearing is not setting an empty id", async () => {
    const seen: string[][] = [];
    const run = async (_c: string, args: readonly string[]) => {
      seen.push([...args]);
      return { code: 0, stdout: "", stderr: "" };
    };
    await higgsfieldSelectWorkspace("hf", "ws-1", run);
    await higgsfieldSelectWorkspace("hf", null, run);
    assert.deepEqual(seen[0]?.slice(0, 3), ["workspace", "set", "ws-1"]);
    assert.deepEqual(seen[1]?.slice(0, 2), ["workspace", "unset"]);
  });

  it("a refused change says what the tool said", async () => {
    await assert.rejects(
      () =>
        higgsfieldSelectWorkspace("hf", "ws-1", async () => ({
          code: 1,
          stdout: "",
          stderr: "you are not a member of that workspace",
        })),
      /not a member/,
    );
  });
});

describe("fal frame task modes (issue 305 §3; SPEC-019 T-1)", () => {
  const frame = (name: string) => ({ name, contentType: "image/png" as const, data: new Uint8Array([1, 2, 3]) });

  /*
   * Issue 3450. Where a clip is made from references, the last frame of the shot before is one
   * more reference picture and the first of them, on the reference route, never a first frame.
   * What the take keeps of it is ours: fal forwards any field it is handed.
   */
  it("carries the last frame of the shot before as the first reference picture, and nothing of its record", async () => {
    let url = "";
    let sent: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (u, init) => {
      url = String(u);
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
    };
    await new FalClient(fetchImpl).submit("k", {
      model: "seedance-2.0",
      capability: "video",
      params: {
        prompt: "Carries on from @Image1 at the same moment.",
        references: ["artifacts/boundary-sh_14-000000f1.png", "references/maren-kest/model-sheet-v4.png"],
        openedOn: { takeId: "tk_01J8G0000000000000000000S3", shotId: "sh_13", artifact: { id: "ar_01J8G0000000000000000000F1", hash: "sha256:0011223344556677" }, atSec: 10 },
        durationSec: 5,
      },
      imageReferences: [{ name: "boundary.png", contentType: "image/png", data: new Uint8Array([9]) }, frame("model-sheet-v4.png")],
    });
    assert.ok(url.endsWith("/reference-to-video"), url);
    const pictures = Object.values(sent).find((value): value is string[] => Array.isArray(value) && value.length === 2 && String(value[0]).startsWith("data:image/png"));
    assert.deepEqual(pictures, ["data:image/png;base64,CQ==", "data:image/png;base64,AQID"], "the frame first");
    assert.ok(!("image_url" in sent), "not the first-frame route's field");
    assert.ok(!("openedOn" in sent), "ours, not fal's");
  });

  it("dispatches to the mode's own route and names the frames the route's way", async () => {
    // Field names read from the route's published schema: image-to-video takes `image_url`
    // (start, required) and `end_image_url` — never the edit siblings' `image_urls`.
    let url = "";
    let sent: Record<string, unknown> = {};
    const fetchImpl: FetchLike = async (u, init) => {
      url = String(u);
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
    };
    const client = new FalClient(fetchImpl);
    const result = await client.submit("k", {
      model: "seedance-2.0",
      capability: "video",
      params: {
        prompt: "the tide going still",
        references: ["a.png", "b.png"],
        taskMode: "first-and-last-frame",
        route: "bytedance/seedance-2.0/image-to-video",
      },
      imageReferences: [frame("a.png"), frame("b.png")],
    });
    assert.ok(url.endsWith("/bytedance/seedance-2.0/image-to-video"), url);
    assert.ok(String(sent["image_url"]).startsWith("data:image/png"));
    assert.ok(String(sent["end_image_url"]).startsWith("data:image/png"));
    assert.ok(!("image_urls" in sent), "frame modes never send the edit siblings' field");
    assert.ok(!("taskMode" in sent) && !("route" in sent), "ours, not fal's");
    assert.equal(result.remoteId, "bytedance/seedance-2.0/image-to-video::req-1");
  });

  it("a first-frame dispatch with the wrong image count refuses before fetch", async () => {
    const client = new FalClient(fakeFetch([]));
    await assert.rejects(
      () =>
        client.submit("k", {
          model: "seedance-2.0",
          capability: "video",
          params: {
            prompt: "x",
            references: ["a.png", "b.png"],
            taskMode: "first-frame",
            route: "bytedance/seedance-2.0/image-to-video",
          },
          imageReferences: [frame("a.png"), frame("b.png")],
        }),
      /first-frame needs 1 frame image/,
    );
  });

  it("a video dispatch speaks the routes' own word for the shape, for every family that offers one (issue 389)", async () => {
    // The failure this ends: the studio's `aspect` key passed through verbatim, a field no fal
    // route ever declared, so the chosen ratio never reached the model at all.
    const families = SHIPPED_MANIFEST.models.filter(
      (m) => m.capability === "video" && m.provider === "fal" && (m.limits.aspects?.length ?? 0) > 0,
    );
    assert.ok(families.length >= 6, "seedance ×3, veo ×2, minimax, wan, kling ×2 curate shapes");
    for (const row of families) {
      let sent: Record<string, unknown> = {};
      const client = new FalClient(async (_u, init) => {
        sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
      });
      const aspect = row.limits.aspects!.includes("9:16") ? "9:16" : row.limits.aspects![0]!;
      await client.submit("k", { model: row.id, capability: "video", params: { prompt: "x", aspect } });
      assert.equal(sent["aspect_ratio"], aspect, `${row.id} receives the shape as aspect_ratio`);
      assert.ok(!("aspect" in sent), `${row.id}: our key never rides the wire`);

      // And a dispatch that chose no shape sends none — the route's own default runs.
      await client.submit("k", { model: row.id, capability: "video", params: { prompt: "x" } });
      assert.ok(!("aspect_ratio" in sent) && !("aspect" in sent), `${row.id} sends no shape unasked`);
    }
  });

  it("every shipped frame family dispatches no-frame, first-frame and first-and-last on its own routes (issue 154)", async () => {
    // Driven from the manifest itself, so a family the sync adds is covered the day it lands and
    // a family it drops fails here by name rather than silently losing coverage.
    const families = SHIPPED_MANIFEST.models.filter(
      (m) => m.capability === "video" && m.provider === "fal" && m.modes?.["first-frame"] !== undefined,
    );
    assert.ok(families.length >= 4, "seedance ×3, minimax, wan are curated today");
    for (const row of families) {
      let url = "";
      let sent: Record<string, unknown> = {};
      const client = new FalClient(async (u, init) => {
        url = String(u);
        sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        return new Response(JSON.stringify({ request_id: "req-1" }), { status: 200 });
      });

      // No frame: the default text route, no image field of any kind.
      await client.submit("k", { model: row.id, capability: "video", params: { prompt: "x" } });
      assert.ok(!("image_url" in sent) && !("image_urls" in sent), `${row.id} text route carries no image`);

      // First frame: the mode's own route, the route's own field, and our bookkeeping stripped.
      const one = frameDispatchFor(row, 1)!;
      await client.submit("k", {
        model: row.id,
        capability: "video",
        params: {
          prompt: "x",
          references: ["artifacts/boundary.png"],
          taskMode: one.mode,
          ...(one.route !== null ? { route: one.route } : {}),
          startFrame: "artifacts/boundary.png",
          frameArtifact: { id: "ar_x", hash: "sha256:0011223344556677" },
        },
        imageReferences: [frame("boundary.png")],
      });
      assert.ok(url.endsWith(`/${one.route}`), `${row.id} lands on ${one.route}`);
      assert.ok(String(sent[one.fields.start]).startsWith("data:image/png"), `${row.id} sends ${one.fields.start}`);
      assert.ok(!("startFrame" in sent) && !("frameArtifact" in sent), `${row.id}: ours, not fal's`);

      // First and last, where the family declares it.
      const two = frameDispatchFor(row, 2);
      if (two !== null) {
        await client.submit("k", {
          model: row.id,
          capability: "video",
          params: {
            prompt: "x",
            references: ["a.png", "b.png"],
            taskMode: two.mode,
            ...(two.route !== null ? { route: two.route } : {}),
          },
          imageReferences: [frame("a.png"), frame("b.png")],
        });
        assert.ok(String(sent[two.fields.start]).startsWith("data:image/png"), `${row.id} sends the start`);
        assert.ok(String(sent[two.fields.end!]).startsWith("data:image/png"), `${row.id} sends the end`);
      }
    }
  });
});

describe("fal's queue is keyed on the app, not the route", () => {
  /**
   * Submit takes the full path; status, result and cancel take the first two segments alone.
   * fal's per-endpoint OpenAPI templates the full path for all four and the server answers 405
   * to it — which stayed invisible while every shipped route had exactly two segments. Every
   * video route has more, so every video job submitted, was charged, and then failed on its
   * first status read with the result still sitting in the queue.
   */
  const seen: string[] = [];
  const recording: FetchLike = async (url) => {
    seen.push(String(url));
    return new Response(JSON.stringify({ status: "COMPLETED", request_id: "r1" }), { status: 200 });
  };

  it("submits to the route and polls the app", async () => {
    seen.length = 0;
    const client = new FalClient(recording);
    await client.poll("k", "fal-ai/wan/v2.7/text-to-video::abc");
    assert.equal(seen[0], "https://queue.fal.run/fal-ai/wan/requests/abc/status");
  });

  it("fetches results and cancels under the same app path", async () => {
    seen.length = 0;
    const client = new FalClient(async (url) => {
      seen.push(String(url));
      return new Response(JSON.stringify({ video: {} }), { status: 200 });
    });
    await client.fetchArtifacts("k", "bytedance/seedance-2.0/text-to-video::xyz").catch(() => {});
    assert.equal(seen[0], "https://queue.fal.run/bytedance/seedance-2.0/requests/xyz/status".replace("/status", ""));
    seen.length = 0;
    await client.cancel("k", "minimax/h3/image-to-video::q9").catch(() => {});
    assert.equal(seen[0], "https://queue.fal.run/minimax/h3/requests/q9/cancel");
  });

  it("leaves a two-segment route exactly as it was", async () => {
    seen.length = 0;
    const client = new FalClient(recording);
    await client.poll("k", "fal-ai/flux-2-pro::abc");
    assert.equal(seen[0], "https://queue.fal.run/fal-ai/flux-2-pro/requests/abc/status");
  });
});

describe("local speech rides the same queue as the cloud (design 70)", () => {
  const WAV = (() => {
    const out = Buffer.alloc(52);
    out.write("RIFF", 0); out.writeUInt32LE(44, 4); out.write("WAVE", 8);
    out.write("fmt ", 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
    out.writeUInt32LE(8000, 24); out.writeUInt32LE(16000, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
    out.write("data", 36); out.writeUInt32LE(8, 40);
    return new Uint8Array(out);
  })();
  const okFetch = (seen: { url?: string; body?: string }) =>
    (async (url: string, init?: { body?: string }) => {
      seen.url = String(url);
      seen.body = init?.body;
      return new Response(WAV);
    }) as unknown as FetchLike;

  it("synthesises through the sidecar and hands back a WAV take", async () => {
    const seen: { url?: string; body?: string } = {};
    const client = new KokoroClient(okFetch(seen), () => "http://127.0.0.1:7777");
    const submitted = await client.submit("", {
      model: "kokoro-82m",
      params: { voiceId: "af_heart", text: "the tide-clock", voiceSettings: { speed: 0.92 } },
    } as never);
    assert.equal(seen.url, "http://127.0.0.1:7777/tts");
    // The sidecar's own vocabulary: `voice`, and the shaping flattened alongside it.
    assert.deepEqual(JSON.parse(seen.body ?? "{}"), { voice: "af_heart", text: "the tide-clock", speed: 0.92 });
    // Synchronous bytes go inline to the queue's durable landing path; no process-memory id is
    // presented as recoverable work.
    const artifacts = submitted.artifacts!;
    assert.equal(artifacts[0]?.name, "speech.wav");
    assert.equal(artifacts[0]?.contentType, "audio/wav");
    assert.match((await client.poll("", submitted.remoteId)).error ?? "", /returned by submit/);
  });

  it("refuses with the remedy when local voice is not running", async () => {
    const client = new KokoroClient(okFetch({}), () => null);
    await assert.rejects(
      () => client.submit("", { model: "kokoro-82m", params: { voiceId: "af_heart", text: "x" } } as never),
      /local voice is not running/,
    );
    // And says so as availability rather than as a failed generation.
    assert.deepEqual(await client.validateKey(), [
      { capability: "voice-tts", available: false, reason: "the Voxa sidecar is not running" },
    ]);
  });

  it("probes Kokoro engine readiness rather than treating HTTP 200 as availability", async () => {
    const client = new KokoroClient(
      async () => new Response(JSON.stringify({
        ok: true,
        engineStatus: { kokoro: { ready: false, reason: "Kokoro weights failed to load" } },
      }), { status: 200 }),
      () => "http://127.0.0.1:7777",
    );
    assert.deepEqual(await client.validateKey(), [
      { capability: "voice-tts", available: false, reason: "Kokoro weights failed to load" },
    ]);
  });

  it("accepts Kokoro readiness even when another engine makes aggregate health false", async () => {
    const client = new KokoroClient(
      async () => new Response(JSON.stringify({
        ok: false,
        engineStatus: { kokoro: { ready: true }, whisper: { ready: false } },
      }), { status: 200 }),
      () => "http://127.0.0.1:7777",
    );
    assert.deepEqual(await client.validateKey(), [{ capability: "voice-tts", available: true }]);
  });

  it("can route queue-backed synthesis through the host's shared Voxa scheduler", async () => {
    let rawFetches = 0;
    const spoken: Array<{ voiceId: string; text: string; params?: Record<string, number> }> = [];
    const client = new KokoroClient(
      async () => {
        rawFetches += 1;
        throw new Error("the provider fetch should not own synthesis when the host adapter is present");
      },
      () => "http://127.0.0.1:7777",
      async (input) => {
        spoken.push(input);
        return WAV;
      },
    );

    await client.submit("", {
      model: "kokoro-82m",
      params: { voiceId: "af_bella", text: "under the harbour", voiceSettings: { speed: 0.9 } },
    } as never);
    assert.equal(rawFetches, 0);
    assert.deepEqual(spoken, [{ voiceId: "af_bella", text: "under the harbour", params: { speed: 0.9 } }]);
  });

  it("passes queue cancellation to the host's shared Voxa scheduler", async () => {
    let signal: AbortSignal | undefined;
    const client = new KokoroClient(
      async () => { throw new Error("raw fetch must not run"); },
      () => "http://127.0.0.1:7777",
      async (_input, options) => {
        signal = options?.signal;
        return new Promise<Uint8Array>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
        });
      },
    );
    const controller = new AbortController();
    const pending = client.submit("", {
      model: "kokoro-82m",
      capability: "voice-tts",
      signal: controller.signal,
      params: { voiceId: "af_bella", text: "under the harbour" },
    });
    controller.abort();
    await assert.rejects(pending, /cancelled/);
    assert.equal(signal, controller.signal);
  });

  it("will not file bytes that are not a WAV", async () => {
    // A port that belongs to something other than Voxa answers 200 with anything at all; the
    // bytes would otherwise be filed as a take and played as silence.
    const notWav = (async () => new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]))) as unknown as FetchLike;
    const client = new KokoroClient(notWav, () => "http://127.0.0.1:7777");
    await assert.rejects(
      () => client.submit("", { model: "kokoro-82m", params: { voiceId: "af_heart", text: "x" } } as never),
      /did not answer with a WAV/,
    );
  });
});

describe("a song reaches the route, and comes back (design turn 73)", () => {
  it("sends prompt and lyrics as the route's own fields, and the length as `duration`", async () => {
    // minimax/music-3's schema requires both `prompt` and `lyrics`, and declares `duration` a
    // number rather than the string enum every video route uses. Our `durationSec` is ours, not
    // fal's, and must not reach the wire under that name.
    let sent: Record<string, unknown> = {};
    const client = new FalClient(async (_url, init) => {
      sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ request_id: "req-song" }), { status: 200 });
    });
    const submitted = await client.submit("k", {
      model: "minimax-music-3",
      capability: "music",
      params: { prompt: "Slow sea shanty, close harmony", lyrics: "[verse]\nSalt in the rope", durationSec: 60 },
    });
    assert.equal(submitted.remoteId, "minimax/music-3::req-song");
    assert.equal(sent["prompt"], "Slow sea shanty, close harmony");
    assert.equal(sent["lyrics"], "[verse]\nSalt in the rope");
    assert.equal(sent["duration"], 60, "the route's own word, as a number");
    assert.ok(!("durationSec" in sent), "our field name never reaches the wire");
  });

  it("refuses a length the route does not offer rather than running at another one", async () => {
    const client = new FalClient(async () => new Response(JSON.stringify({ request_id: "r" }), { status: 200 }));
    await assert.rejects(
      client.submit("k", {
        model: "minimax-music-3",
        capability: "music",
        params: { prompt: "p", lyrics: "l", durationSec: 45 },
      }),
      /cannot be asked for 45s/,
    );
  });

  it("fetches the audio result — the payload names it `audio`, not `images` or `video`", async () => {
    // Before this, fetchArtifacts read only `images` and `video`. A music job submitted, was
    // charged, polled COMPLETED and handed back nothing at all.
    const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02]);
    const client = new FalClient(async (url) => {
      if (String(url).includes("fal.media")) return new Response(wav, { status: 200 });
      return new Response(
        JSON.stringify({ audio: { url: "https://fal.media/files/song.wav", content_type: "audio/wav" } }),
        { status: 200 },
      );
    });
    const artifacts = await client.fetchArtifacts("k", "minimax/music-3::req-song");
    assert.equal(artifacts.length, 1, "the song came back");
    assert.equal(artifacts[0]!.contentType, "audio/wav");
    assert.equal(artifacts[0]!.name, "output-1.wav", "named wav, not bin — the extension is read from the type");
    assert.deepEqual([...artifacts[0]!.data], [...wav]);
  });

  it("falls back to wav when the payload declares no content type, rather than to bytes-with-no-name", async () => {
    const client = new FalClient(async (url) => {
      if (String(url).includes("fal.media")) return new Response(new Uint8Array([1]), { status: 200 });
      return new Response(JSON.stringify({ audio: { url: "https://fal.media/files/song" } }), { status: 200 });
    });
    const artifacts = await client.fetchArtifacts("k", "minimax/music-3::req");
    assert.equal(artifacts[0]!.name, "output-1.wav");
  });
});

describe("local transcription rides the same queue as the cloud (issue 462)", () => {
  const RECORDING = { contentType: "audio/webm", data: new Uint8Array([1, 2, 3, 4]) };
  const sttFetch = (seen: { url?: string; contentType?: string; body?: unknown }, text = "the tide-clock") =>
    (async (url: string, init?: { headers?: Record<string, string>; body?: unknown }) => {
      seen.url = String(url);
      seen.contentType = init?.headers?.["Content-Type"];
      seen.body = init?.body;
      return new Response(JSON.stringify({ text }), { status: 200 });
    }) as unknown as FetchLike;

  it("transcribes through the sidecar and hands back a transcript artifact", async () => {
    const seen: { url?: string; contentType?: string; body?: unknown } = {};
    const client = new WhisperCppClient(sttFetch(seen), () => "http://127.0.0.1:7777");
    const submitted = await client.submit("", {
      model: "whisper-large-v3",
      capability: "voice-stt",
      params: {},
      audioSource: RECORDING,
    });
    assert.equal(seen.url, "http://127.0.0.1:7777/stt");
    // The recording's own type is what the engine is told; the bytes go up raw, not JSON-wrapped.
    assert.equal(seen.contentType, "audio/webm");
    assert.deepEqual([...(seen.body as Uint8Array)], [...RECORDING.data]);
    // Synchronous text goes inline to the queue's durable landing path; no process-memory id is
    // presented as recoverable work.
    const artifacts = submitted.artifacts!;
    assert.equal(artifacts[0]?.name, "transcript.txt");
    assert.match(artifacts[0]?.contentType ?? "", /^text\/plain/);
    assert.equal(new TextDecoder().decode(artifacts[0]!.data), "the tide-clock");
    assert.match((await client.poll("", submitted.remoteId)).error ?? "", /returned by submit/);
  });

  it("refuses with the remedy when local transcription is not running", async () => {
    const client = new WhisperCppClient(sttFetch({}), () => null);
    await assert.rejects(
      () =>
        client.submit("", {
          model: "whisper-large-v3",
          capability: "voice-stt",
          params: {},
          audioSource: RECORDING,
        }),
      /local transcription is not running/,
    );
    // And says so as availability rather than as a failed transcription.
    assert.deepEqual(await client.validateKey(), [
      { capability: "voice-stt", available: false, reason: "the Voxa sidecar is not running" },
    ]);
  });

  /**
   * The whole of issue 462. `whispercpp` takes no credential, so its status is `configured` at
   * birth and stays `untested` — which deriveCapabilityAvailability reads as *available*. Before
   * this client, nothing could ever move it off that, and voice-stt was offered by a table row
   * with no runtime behind it.
   */
  it("probes Whisper engine readiness rather than treating HTTP 200 as availability", async () => {
    const client = new WhisperCppClient(
      async () =>
        new Response(
          JSON.stringify({
            ok: true,
            engineStatus: {
              kokoro: { ready: true },
              whisper: { ready: false, reason: "the dictation model has not been downloaded yet" },
            },
          }),
          { status: 200 },
        ),
      () => "http://127.0.0.1:7777",
    );
    assert.deepEqual(await client.validateKey(), [
      { capability: "voice-stt", available: false, reason: "the dictation model has not been downloaded yet" },
    ]);
  });

  it("reads a late answer from a sidecar that was ready as busy, twice, and then as gone (issue 1620)", async () => {
    let answer: "ready" | "late" | "refused" = "ready";
    const client = new WhisperCppClient(
      async () => {
        if (answer === "late") throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
        if (answer === "refused") throw new TypeError("fetch failed");
        return new Response(JSON.stringify({ engineStatus: { whisper: { ready: true } } }), { status: 200 });
      },
      () => "http://127.0.0.1:7777",
    );
    const available = async () => (await client.validateKey())[0]!.available;
    assert.equal(await available(), true);
    answer = "late";
    assert.equal(await available(), true, "busy splitting a grouped read, not gone");
    assert.equal(await available(), true);
    assert.equal(await available(), false, "a third late answer in a row is a sidecar that is not answering");
    answer = "ready";
    assert.equal(await available(), true);
    answer = "refused";
    assert.equal(await available(), false, "a refusal is never busy");
    answer = "late";
    assert.equal(await available(), false, "late after a refusal: it was not ready to be busy");
  });

  it("accepts Whisper readiness even when another engine makes aggregate health false", async () => {
    const client = new WhisperCppClient(
      async () =>
        new Response(
          JSON.stringify({ ok: false, engineStatus: { kokoro: { ready: false }, whisper: { ready: true } } }),
          { status: 200 },
        ),
      () => "http://127.0.0.1:7777",
    );
    assert.deepEqual(await client.validateKey(), [{ capability: "voice-stt", available: true }]);

    // The probe set has to be the provider table's own list: a capability the table declares but
    // the client never probes reads as locked, because an absent probe is read as unavailable.
    assert.deepEqual(
      (await client.validateKey()).map((p) => p.capability),
      [...PROVIDERS.whispercpp.capabilities],
    );
  });

  it("keeps the recording off `params`, so nothing journals what must not persist", async () => {
    // SPEC-018 R-13: the transcript is the artefact, the audio is a buffer. `params` is written
    // verbatim into the durable job row, so audio there would outlive the transcript.
    const client = new WhisperCppClient(sttFetch({}), () => "http://127.0.0.1:7777");
    await assert.rejects(
      () =>
        client.submit("", {
          model: "whisper-large-v3",
          capability: "voice-stt",
          params: { audioBase64: Buffer.from(RECORDING.data).toString("base64") },
        }),
      /audioSource is required/,
    );
  });

  it("can route queue-backed transcription through the host's shared Voxa client", async () => {
    let rawFetches = 0;
    const heard: Array<{ audio: Uint8Array; contentType: string }> = [];
    const client = new WhisperCppClient(
      async () => {
        rawFetches += 1;
        throw new Error("the provider fetch should not own transcription when the host adapter is present");
      },
      () => "http://127.0.0.1:7777",
      async (input) => {
        heard.push(input);
        return "under the harbour";
      },
    );
    await client.submit("", {
      model: "whisper-large-v3",
      capability: "voice-stt",
      params: {},
      audioSource: RECORDING,
    });
    assert.equal(rawFetches, 0);
    assert.deepEqual(heard, [{ audio: RECORDING.data, contentType: "audio/webm" }]);
  });

  it("passes queue cancellation to the host's shared Voxa client", async () => {
    let signal: AbortSignal | undefined;
    const client = new WhisperCppClient(
      async () => {
        throw new Error("raw fetch must not run");
      },
      () => "http://127.0.0.1:7777",
      async (_input, options) => {
        signal = options?.signal;
        return new Promise<string>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
        });
      },
    );
    const controller = new AbortController();
    const pending = client.submit("", {
      model: "whisper-large-v3",
      capability: "voice-stt",
      signal: controller.signal,
      params: {},
      audioSource: RECORDING,
    });
    controller.abort();
    await assert.rejects(pending, /cancelled/);
    assert.equal(signal, controller.signal);
  });

  it("will not file a transcript that is not one", async () => {
    // A port that belongs to something other than Voxa answers 200 with anything at all; the
    // body would otherwise be filed as the transcript of a recording it never heard.
    const client = new WhisperCppClient(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      () => "http://127.0.0.1:7777",
    );
    await assert.rejects(
      () =>
        client.submit("", {
          model: "whisper-large-v3",
          capability: "voice-stt",
          params: {},
          audioSource: RECORDING,
        }),
      /did not answer with a transcript/,
    );
  });

  it("names silence rather than landing an artifact the verifier calls an empty download", async () => {
    const client = new WhisperCppClient(sttFetch({}, "   "), () => "http://127.0.0.1:7777");
    await assert.rejects(
      () =>
        client.submit("", {
          model: "whisper-large-v3",
          capability: "voice-stt",
          params: {},
          audioSource: RECORDING,
        }),
      /no speech was detected/,
    );
  });
});

/**
 * The invariant issue 462 asks for: the provider table and the client registry cannot disagree
 * silently. A row carrying a capability with no client behind it is a capability the app can
 * offer and then fail — and for a keyless provider it is worse than that, because
 * `deriveCapabilityAvailability` reads `configured` + `untested` as *available*, so nothing ever
 * finds out. Asserted over the fullest wiring, since sidecar- and engine-backed clients are
 * legitimately absent when their runtime is not wired.
 */
describe("the provider table and the registry cannot drift apart (issue 462)", () => {
  const unreachable = () => Promise.reject(new Error("no call is made while building the registry"));
  const fullyWired = () =>
    createProviderClients({
      fetch: unreachable as unknown as FetchLike,
      higgsfield: unreachable as unknown as CommandRunner,
      codexImage: { status: unreachable, generate: unreachable },
      voxa: () => null,
      ming: { status: unreachable, synthesize: unreachable },
      comfyui: { baseUrl: () => null, preflight: unreachable as unknown as () => Promise<never> },
    });

  it("builds a client for every capability-carrying entry in PROVIDERS", () => {
    const clients = fullyWired();
    const missing = (Object.keys(PROVIDERS) as ProviderId[]).filter(
      (id) => PROVIDERS[id].capabilities.length > 0 && clients[id] === undefined,
    );
    assert.deepEqual(missing, [], "every capability the table offers must resolve to a client under some wiring");
  });

  it("builds no client the table does not list, and each answers to its own id", () => {
    for (const [id, client] of Object.entries(fullyWired())) {
      assert.ok(id in PROVIDERS, `${id} is built but is not in the provider table`);
      assert.equal(client!.id, id, `${id} was registered under another provider's id`);
    }
  });

  it("declares every provider in the declarations table too", () => {
    const missing = (Object.keys(PROVIDERS) as ProviderId[]).filter((id) => PROVIDER_DECLARATIONS[id] === undefined);
    assert.deepEqual(missing, [], "reconciliation strategy is chosen from declarations; an absent row has none");
  });

  it("keeps Ming absent without host synthesis wiring", () => {
    assert.equal(createProviderClients({ fetch: unreachable as unknown as FetchLike }).ming, undefined);
  });

  it("uses the engine-specific fetch for ComfyUI without changing cloud transports", async () => {
    let sharedCalls = 0;
    let comfyCalls = 0;
    const clients = createProviderClients({
      fetch: async () => {
        sharedCalls += 1;
        return new Response("{}", { status: 200 });
      },
      comfyui: {
        fetch: async () => {
          comfyCalls += 1;
          return new Response(JSON.stringify({ system: { comfyui_version: "0.33.1" } }), { status: 200 });
        },
        baseUrl: () => "http://127.0.0.1:8188",
        preflight: async () => ({ ok: true }),
      },
    });

    await clients.comfyui!.validateKey("");

    assert.equal(comfyCalls, 1);
    assert.equal(sharedCalls, 0);
  });

  it("applies host transport only to cloud clients, never Ollama or another local engine", async () => {
    const scopes: ProviderTransportScope[] = [];
    let localCalls = 0;
    const clients = createProviderClients({
      ollama: () => "http://127.0.0.1:11434",
      fetch: async () => {
        localCalls += 1;
        return new Response(JSON.stringify({ models: [{ name: "llama3.1" }] }), { status: 200 });
      },
      transport: {
        run(scope, operation) {
          scopes.push(scope);
          return operation(async () =>
            new Response(JSON.stringify({ data: [{ id: "gpt-5.2" }, { id: "gpt-image-2" }] }), { status: 200 }),
          );
        },
      },
    });
    await clients.openai!.validateKey("k");
    await clients.ollama!.validateKey("");
    assert.deepEqual(scopes, [{ provider: "openai", operation: "validate" }]);
    assert.equal(localCalls, 1);
  });

  it("applies the HTTP transport to Higgsfield downloads, never its CLI calls", async () => {
    const scopes: ProviderTransportScope[] = [];
    const clients = createProviderClients({
      fetch: async () => {
        throw new Error("Higgsfield's download bypassed the host transport");
      },
      higgsfield: async (args) => ({
        code: 0,
        stdout: JSON.stringify(args[0] === "account" ? { credits: 1 } : { result_url: "https://result.example/out.png" }),
        stderr: "",
      }),
      transport: {
        run(scope, operation) {
          scopes.push(scope);
          return operation(async () =>
            new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } }),
          );
        },
      },
    });

    await clients.higgsfield!.validateKey("");
    assert.deepEqual(scopes, []);
    const artifacts = await clients.higgsfield!.fetchArtifacts("", "job-1");
    assert.equal(artifacts[0]?.contentType, "image/png");
    assert.deepEqual(scopes, [{ provider: "higgsfield", operation: "fetch-artifacts" }]);
  });
});

describe("openai names what a 4xx said (issue 906)", () => {
  // Read from a real founding build: the hub reported "image generation failed (HTTP 400)"
  // about a safety refusal the author could have recomposed around, had anything said so.
  const submit = (body: unknown) =>
    new OpenAiClient(async () => new Response(JSON.stringify(body), { status: 400 })).submit("k", {
      model: "gpt-image-2",
      capability: "image",
      params: { prompt: "x", references: ["references/a.png"] },
      imageReferences: [{ name: "a.png", contentType: "image/png", data: Uint8Array.from([1]) }],
    });

  it("reports a moderation refusal as one, with the stage and what to do", async () => {
    const refusal = {
      error: {
        message: "Your request was rejected by the safety system...",
        type: "image_generation_user_error",
        code: "moderation_blocked",
        moderation_details: { moderation_stage: "output", categories: ["other"] },
      },
    };
    await assert.rejects(submit(refusal), (error: Error & { submissionRejected?: boolean }) => {
      assert.equal(error.submissionRejected, true, "still a witnessed rejection, never retried");
      assert.match(error.message, /safety system refused the picture it made/);
      assert.match(error.message, /recompose/);
      assert.ok(!error.message.includes("HTTP 400"));
      return true;
    });
  });

  it("carries OpenAI's own message for any other rejection", async () => {
    await assert.rejects(submit({ error: { message: "Unknown parameter: 'references'.", type: "invalid_request_error" } }), {
      message: "openai: image generation failed (HTTP 400): Unknown parameter: 'references'.",
    });
    await assert.rejects(submit({ error: "rejected" }), { message: "openai: image generation failed (HTTP 400)" });
  });
});
