import { setTimeout as delay } from "node:timers/promises";

// A user-started ACE Music service owns its library and GPU. This client may stop
// only the individual session it just created. It never discovers or starts a server.
async function readBounded(response, limit) {
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > limit) throw new Error("The ACE response exceeded the audition limit.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

export function sessionOptions({ caption, seconds, seed }) {
  if (typeof caption !== "string" || !caption.trim() || caption.length > 2000) throw new Error("Enter a music brief of up to 2,000 characters.");
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 120) throw new Error("Choose up to two minutes.");
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw new Error("Choose a positive 31-bit seed or zero.");
  // Leave a tail for the editor. An early ending can still fall short.
  const duration = Math.max(10, Math.ceil(seconds + 4));
  return { caption: caption.trim(), lyrics: "", seed, duration, max_duration: duration, batch: 1, concurrency: 1 };
}

export async function generate(request, signal, send = fetch) {
  const options = sessionOptions(request);
  if (!Number.isInteger(request.port) || request.port < 23765 || request.port > 23784) throw new Error("Use ACE’s local port, 23765–23784.");
  const base = "http://127.0.0.1:" + request.port + "/api/";
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15 * 60_000)]);
  async function call(path, body, abort = deadline, wav = false) {
    const timeout = AbortSignal.any([abort, AbortSignal.timeout(wav ? 60_000 : 15_000)]);
    const response = await send(base + path, {
      ...(body ? { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
      redirect: "error", signal: timeout, credentials: "omit",
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("ACE returned HTTP " + response.status + " for " + path + ".");
    }
    const data = await readBounded(response, wav ? (options.duration + 1) * 48000 * 8 + 65536 : 256 * 1024);
    return wav ? data : JSON.parse(data.toString("utf8"));
  }
  let identity;
  try {
    identity = await call("identity");
  } catch (error) {
    if (deadline.aborted) throw error;
    throw new Error("No ACE Music service on port " + request.port + ". Start ACE locally and check its port.");
  }
  if (identity?.service !== "acemusic") throw new Error("This port does not identify as ACE Music.");
  const info = await call("info");
  if (info.readiness === "warming") {
    const time = Number.isFinite(info.warmup_seconds) ? " (" + Math.floor(info.warmup_seconds) + " s)" : "";
    throw new Error("ACE is warming up" + time + ". Try again when the service reports ready. No brief was sent.");
  }
  if (info.readiness !== "ready") throw new Error("ACE is not ready. Check model loading in the ACE app.");
  if (info.busy || info.queued?.length || info.running?.length) throw new Error("ACE is busy. Wait for the current job to finish.");

  const started = Date.now();
  let session;
  try {
    session = await call("sessions", options);
    if (typeof session?.id !== "string" || !/^[a-f0-9]{32}$/i.test(session.id)) throw new Error("Invalid ACE session.");
  } catch (error) {
    throw new Error("Submission unconfirmed. Check ACE’s library before trying again. " + error.message);
  }
  const path = "sessions/" + session.id;
  try {
    let status = session.status;
    while (["created", "queued", "running"].includes(status)) {
      await delay(750, undefined, { signal: deadline });
      const next = await call(path);
      if (next.id !== session.id) throw new Error("ACE returned a different session.");
      status = next.status;
    }
    if (status !== "complete") throw new Error("ACE session " + session.id + " ended with status " + status + ".");
    const data = await call(path + "/wav", undefined, deadline, true);
    const elapsedMs = Date.now() - started;
    // v0.1.2 reports null LM fields in staged mode after unloading the worker.
    // Keep only applied settings. The full responses include private machine paths.
    let backend = info.lm_backend, precision = info.flash_precision, staged;
    if (backend === null || precision === null) {
      const metadata = AbortSignal.any([deadline, AbortSignal.timeout(3000)]);
      const [launch, startup] = await Promise.all(["launch", "startup"].map(key =>
        call(key, undefined, metadata).catch(() => undefined)));
      const applied = launch?.applied;
      if (typeof applied?.staged === "boolean") staged = applied.staged;
      if (typeof applied?.precision === "string") precision ??= applied.precision;
      const lm = Array.isArray(startup?.models) && startup.models.find(model =>
        model?.status === "loaded" && typeof model.name === "string" && model.name.startsWith("Language model"));
      if (typeof lm?.backend === "string") backend ??= lm.backend;
    }
    return {
      data, id: session.id, version: identity.version, options,
      backend, precision, staged, audioBackend: info.audio_backend, audioDevice: info.audio_device, elapsedMs,
    };
  } catch (error) {
    if (deadline.aborted) {
      try {
        await call(path + "/stop", {}, AbortSignal.timeout(4000));
      } catch {
        throw new Error("Stop unconfirmed. Check ACE session " + session.id + ".");
      }
      throw new Error(signal.aborted ? "Generation cancelled." : "ACE timed out after 15 minutes.");
    }
    throw new Error(error.message + " Check ACE session " + session.id + " before retrying.");
  }
}
