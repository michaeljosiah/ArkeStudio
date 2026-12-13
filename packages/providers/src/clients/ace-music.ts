import { ACE_MUSIC_MODEL_ID, isRiffWave, wavChunks, wavFormat, type ManifestModel } from "@arke-studio/contracts";
import { ProviderBusyError, ProviderRequestRejectedError, type ArtifactFetchOptions, type FetchLike,
  type PollResult, type ProviderClient, type SubmitRequest } from "../types.js";

// Only offered explicitly in the Cut. A personal loopback service must never become
// the default destination for unrelated music prompts or a paid route's fallback.
export const ACE_MUSIC_MODEL: ManifestModel = {
  id: ACE_MUSIC_MODEL_ID, provider: "acemusic", capability: "music", displayName: "ACE Music V1 Flash",
  accepts: { referenceImages: 0, startFrame: false, endFrame: false },
  limits: { maxDurationSec: 124, maxPromptChars: 2000, audioFormat: "wav", musicInstrumental: true },
  pricing: { kind: "unmetered" },
};

const validPort = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 23765 && value <= 23784;
const validLength = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 10 && value <= 124;

// The address is fixed. Even a restored journal cannot redirect polling, retrieval or cancellation.
function session(remote: string) {
  const match = /^(\d{5}):(\d{2,3}):([0-9a-f]{32})$/i.exec(remote);
  if (!match || !validPort(Number(match[1])) || !validLength(Number(match[2]))) throw new Error("Invalid ACE Music session.");
  return { port: Number(match[1]), duration: Number(match[2]), id: match[3]!, path: "sessions/" + match[3] };
}

class AceHttpError extends Error {
  constructor(readonly status: number) { super("ACE Music returned HTTP " + status + "."); }
}

async function bounded(response: Response, limit: number) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new AceHttpError(response.status);
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new Error("ACE Music exceeded the response limit.");
      }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(parts, size);
}

function checkRecording(data: Buffer, duration: number) {
  const invalid = new Error("ACE Music did not return a complete 48 kHz stereo WAV.");
  if (!isRiffWave(data) || data.readUInt32LE(4) !== data.length - 8) throw invalid;
  let format, size;
  for (const chunk of wavChunks(data)) {
    if (chunk.at + chunk.size > data.length) throw invalid;
    if (chunk.id === "fmt ") {
      if (format) throw invalid;
      format = wavFormat(data, chunk.at, chunk.size);
    }
    if (chunk.id === "data") {
      if (size !== undefined) throw invalid;
      size = chunk.size;
    }
  }
  if (!format || !size || format.rate !== 48000 || format.channels !== 2 || format.code !== 1 ||
    ![16, 24, 32].includes(format.bits) || format.blockAlign !== format.bits / 4 ||
    size % format.blockAlign || size > (duration + 1) * format.rate * format.blockAlign) throw invalid;
}

export class AceMusicClient implements ProviderClient {
  readonly id = "acemusic" as const;
  readonly declarations = {
    supportsIdempotencyKey: false, supportsLookupByKey: false, supportsListRecent: false, reportsCost: false,
  };
  constructor(private readonly get: FetchLike) {}

  async validateKey() {
    // No background port discovery. Only the Cut knows which service the author chose.
    return [{ capability: "music" as const, available: false, reason: "Choose a running local ACE Music service in the Cut." }];
  }

  private request(port: number, path: string, signal?: AbortSignal, body?: object) {
    const timeout = AbortSignal.timeout(path.endsWith("/wav") ? 60000 : 15000);
    return this.get("http://127.0.0.1:" + port + "/api/" + path, {
      redirect: "error", credentials: "omit", signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  }

  private async json(port: number, path: string, signal?: AbortSignal, body?: object): Promise<Record<string, unknown>> {
    const value = JSON.parse((await bounded(await this.request(port, path, signal, body), 262144)).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid ACE Music response.");
    return value;
  }

  async submit(_key: string, request: SubmitRequest) {
    const { port, seed, prompt, durationSec: duration, lyrics } = request.params;
    if (request.capability !== "music" || request.model !== ACE_MUSIC_MODEL_ID || !validPort(port) ||
        !validLength(duration) || typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > 2147483647 ||
        typeof prompt !== "string" || !prompt.trim() || prompt.length > 2000 || lyrics !== "") {
      throw new ProviderRequestRejectedError("Check the ACE Music instrumental brief, seed, duration and port.");
    }
    let info;
    try {
      const identity = await this.json(port, "identity", request.signal);
      if (identity.service !== "acemusic") throw new Error();
      info = await this.json(port, "info", request.signal);
    } catch {
      throw new ProviderRequestRejectedError("Start ACE Music locally and check port " + port + ". No brief was sent.");
    }
    if (info.readiness === "warming" || info.readiness === "loading" || info.busy ||
        (Array.isArray(info.running) && info.running.length) || (Array.isArray(info.queued) && info.queued.length)) {
      throw new ProviderBusyError("Waiting for local ACE Music to finish loading or generating.", { witnessed: true, patienceMs: 15 * 60000 });
    }
    if (info.readiness !== "ready") throw new ProviderRequestRejectedError("Check the model in ACE Music. No brief was sent.");
    // From here a lost reply is ambiguous. The queue holds it for reconciliation.
    const result = await this.json(port, "sessions", request.signal, {
      caption: prompt.trim(), lyrics: "", seed, duration, max_duration: duration, batch: 1, concurrency: 1,
    });
    if (typeof result.id !== "string" || !/^[a-f0-9]{32}$/i.test(result.id)) throw new Error("Unconfirmed ACE Music submission.");
    return { remoteId: port + ":" + duration + ":" + result.id, acceptedAt: new Date().toISOString() };
  }

  async poll(_key: string, remote: string): Promise<PollResult> {
    let target;
    try { target = session(remote); }
    catch { return { state: "failed", error: "Invalid ACE Music session." }; }
    const { port, id, path } = target;
    let result;
    try { result = await this.json(port, path); }
    catch (error) {
      if (error instanceof AceHttpError && error.status === 404) {
        return { state: "failed", error: "Session " + id + " is missing from the local ACE Music library." };
      }
      throw error;
    }
    if (result.id !== id) return { state: "failed", error: "ACE Music returned a different session." };
    switch (result.status) {
      case "created": case "queued": return { state: "queued" };
      case "running": return { state: "running" };
      case "complete": return { state: "succeeded", costMicroUsd: 0 };
      case "stopped": return { state: "cancelled" };
      default: return { state: "failed", error: "ACE Music did not finish the take. Check session " + id + " in its library." };
    }
  }

  async fetchArtifacts(_key: string, remote: string, _context?: unknown, options?: ArtifactFetchOptions) {
    const { port, duration, path } = session(remote);
    // A stopped song also has a downloadable (partial) WAV. Recheck on recovery.
    if ((await this.poll(_key, remote)).state !== "succeeded") throw new Error("ACE Music has no complete recording.");
    const data = await bounded(await this.request(port, path + "/wav", options?.signal), (duration + 1) * 48000 * 8 + 65536);
    checkRecording(data, duration);
    return [{ name: "score.wav", contentType: "audio/wav", data }];
  }

  async cancel(_key: string, remote: string) {
    const { port, path } = session(remote);
    await this.json(port, path + "/stop", undefined, {});
  }
}
