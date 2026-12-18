import assert from "node:assert/strict";
import { it } from "node:test";
import { ClientStateSchema, OPENCODE_AVAILABILITY, type ClientState } from "@arke-studio/contracts";
import { studioStatus } from "../../src/application/agent-studio-status.js";
import { emptyClientState } from "../client-state.js";

const AT = "2026-11-30T09:00:00.000Z";
const HOME = "C:\\Users\\maren";

/**
 * A Studio as one stands after a week of use: a managed ComfyUI, a weight set the disk refused, a
 * model half fetched, a user's own Claude Code, one key, one sign-in. Every place the app state
 * keeps something an agent must not have is filled in — install folders, executable paths, engine
 * addresses, the account a tool is signed in as, a device code — so the first test says what is
 * given and the second that none of the rest is. Parsed by the contracts' own schema, so a field
 * renamed there fails here rather than passing on a stale shape.
 */
function studio(): ClientState {
  return ClientStateSchema.parse(emptyClientState({
    version: "0.5.141",
    health: {
      coordinator: { status: "healthy" },
      harness: { status: "healthy" },
      voice: { status: "unhealthy", reason: `Voxa exited: cannot open ${HOME}\\AppData\\Roaming\\Arke Studio\\voxa\\kokoro-v1.0.onnx` },
    },
    onboarding: {
      plan: { version: 1, persona: "guided", step: "done", writing: "account", harness: "claude", account: "openai", modelId: null, media: true, voice: true },
      workspace: { path: `${HOME}\\Documents\\Arke Worlds`, ready: true, detail: null },
      localModel: { modelId: "gemma4-12b-balanced", endpoint: "http://127.0.0.1:11434", ready: true, detail: "Ready." },
    },
    setup: {
      running: true, diskFreeMb: 48_200, diskCheckedAt: AT,
      localAi: { ready: false, engines: { comfyui: { installed: true, healthy: true, detail: null }, ollama: { installed: false, healthy: false, detail: "Waiting for installation." } } },
      components: [
        { id: "comfyui-runtime", displayName: "ComfyUI", purpose: "Makes pictures and video on this machine", sizeMb: 2_100, installedMb: 6_400,
          installLocation: `${HOME}\\AppData\\Roaming\\Arke Studio\\runtimes\\comfyui`, state: "ready", bytesDone: 0, bytesTotal: 0, bytesPerSecond: null,
          pauseSupported: false, engine: "comfyui", installedVersion: "0.3.48", pinnedVersion: "0.3.48", currency: "current", removable: true,
          files: [{ key: "ComfyUI_windows_portable.7z", sizeMb: 2_100, bytesDone: 0 }],
          leftovers: [{ path: `${HOME}\\AppData\\Roaming\\Arke Studio\\runtimes\\comfyui.partial`, sizeMb: 12 }] },
        { id: "comfyui-weights-wan-2.2-i2v", displayName: "Wan 2.2 weights", purpose: "Video from a picture", sizeMb: 28_000,
          installLocation: "D:\\AI Models\\diffusion_models", state: "blocked", bytesDone: 0, bytesTotal: 0, bytesPerSecond: null, pauseSupported: false,
          detail: "Needs 28,000 MB on D: and 9,100 MB is free.", blockedBy: "disk", blockedVolumeRoot: "D:", blockedNeedMb: 28_000, blockedFreeMb: 9_100, blockedAt: AT,
          engine: "comfyui", requires: ["comfyui-runtime"], caveat: "Needs 16 GB of VRAM." },
        { id: "ollama-gemma4-12b", displayName: "Gemma 4 12B", purpose: "Writes with you, on this machine", sizeMb: 8_000, installLocation: null,
          state: "downloading", bytesDone: 2_000_000_000, bytesTotal: 8_000_000_000, bytesPerSecond: 12_000_000, pauseSupported: true,
          engine: "ollama", provides: ["gemma4-12b-balanced"], requires: ["ollama-runtime"],
          repairReview: { revision: "a".repeat(64), componentDigest: "b".repeat(64), policyRevision: 1, downloadBytes: 0, peakBytes: 0, interruptsWork: false } },
        { id: "higgsfield-cli", displayName: "Higgsfield CLI", purpose: "Runs Higgsfield jobs", sizeMb: 40, installLocation: null,
          state: "failed", bytesDone: 0, bytesTotal: 0, bytesPerSecond: null, pauseSupported: false, provider: "higgsfield",
          detail: `Could not write ${HOME}\\AppData\\Local\\higgsfield\\higgsfield.exe because access was denied.` },
      ],
    },
    comfyui: {
      engine: { source: "managed", state: "ready", locality: "local", location: "127.0.0.1:8188", version: "0.3.48", instanceId: "c0ffee".repeat(6),
        detail: null, detected: [{ location: "C:\\ComfyUI_windows_portable", version: "0.3.40" }] },
      recipes: [], checkedAt: AT,
    },
    ollama: { source: "user-url", state: "failed", url: "http://127.0.0.1:11434", version: null, detail: "http://127.0.0.1:11434/api/version did not answer." },
    voiceRuntime: {
      backend: "voxa", source: "bundled", configured: true, bundledAvailable: true, executableName: "voxa.exe", version: "0.9.2", protocolVersion: 1,
      architecture: "x64", expectedArchitecture: "x64", processState: "failed", endpointCompatible: true, failureCategory: "kokoro-model-missing",
      detail: "The Kokoro model is missing.", configurationWarning: null, engines: ["whisper"],
      engineStatus: { kokoro: { state: "missing", detail: "kokoro-v1.0.onnx was not found." }, whisper: { state: "ready" }, phonemizer: { state: "ready" } },
    },
    harness: {
      engine: "claude", claudePath: `${HOME}\\.local\\bin\\claude.exe`, codexPath: null, launchEngine: "claude",
      harnesses: [
        OPENCODE_AVAILABILITY,
        { id: "claude", label: "Claude Code", installed: true, version: "2.1.227", source: "configured", blocked: null, bundled: false },
        { id: "codex", label: "Codex", installed: false, version: "0.40.0", source: "path", bundled: false,
          blocked: `Codex 0.40.0 at ${HOME}\\AppData\\Roaming\\npm\\codex.cmd is older than 0.45.0.` },
      ],
    },
    harnessInfo: { generation: "claude", source: "configured", version: "2.1.227", beta: false },
    providers: [
      { id: "fal", configured: true, credentialFingerprint: "DEADBEEF", validation: "valid", lastValidated: AT, fault: null,
        probes: [{ capability: "image", available: true }, { capability: "video", available: false, reason: "no video access for key 5f3c…9a1e" }] },
      { id: "openai", configured: true, validation: "invalid", probes: [], fault: "Incorrect API key provided: sk-proj-********************9a1e", faultKind: "credential" },
      { id: "elevenlabs", configured: false, validation: "untested", probes: [], fault: null },
      { id: "comfyui", configured: true, validation: "valid", probes: [{ capability: "image", available: true }], fault: null },
    ],
    providerTools: [{
      provider: "higgsfield", state: "ready", executableName: "higgsfield.exe", source: "path", version: "1.4.0", account: "maren@example.com",
      detail: null, signInCommand: "higgsfield auth login",
      workspaces: [{ id: "ws_8842", name: "Maren Kest", plan: "Creator", credits: 1200, role: "owner", selected: true }],
    }],
    vendorAuth: {
      available: true, reason: null, carry: "unavailable", carryDetail: `Sign-ins in ${HOME}\\.local\\share\\opencode cannot be shared.`,
      vendors: [
        { id: "openai", name: "OpenAI", needsSignIn: false,
          methods: [{ id: "chatgpt-browser", kind: "oauth", label: "ChatGPT Pro/Plus (browser)", fields: [] }],
          connections: [{ kind: "stored", id: "cred_01JABCDEF", label: "maren@example.com" }, { kind: "env", name: "OPENAI_API_KEY" }] },
        { id: "github-copilot", name: "GitHub Copilot", needsSignIn: true, methods: [], connections: [] },
      ],
      signIn: { vendor: "github-copilot", method: "GitHub", phase: "waiting", instructions: "Enter code 8F2A-91CD at https://github.com/login/device", codeEntry: false, detail: null },
    },
    manifest: {
      manifestVersion: 9, generated: "2026-07-28",
      models: [{
        id: "seedance-2.0", provider: "fal", capability: "video", displayName: "Seedance 2.0",
        accepts: { referenceImages: 4, referenceRoles: false, startFrame: true, endFrame: true },
        limits: { maxDurationSec: 15, resolutions: ["720p", "1080p"], aspects: ["16:9"] },
        pricing: { kind: "perSecond", microUsdPerSecond: 21667 },
      }],
    },
    routing: {
      defaults: { video: "seedance-2.0", llm: "gemma4-12b-balanced" },
      faults: [{ capability: "image", modelId: "flux-retired", reason: "flux-retired is no longer in the model list." }],
    },
  }));
}

it("says what the Studio has set up, field by field", () => {
  assert.deepEqual(studioStatus(studio().app), {
    version: "0.5.141",
    setup: {
      running: true, diskFreeMb: 48_200,
      components: [
        { id: "comfyui-runtime", name: "ComfyUI", purpose: "Makes pictures and video on this machine", state: "ready", downloadMb: 2_100, diskMb: 6_400,
          engine: "comfyui", installedVersion: "0.3.48", pinnedVersion: "0.3.48", currency: "current" },
        { id: "comfyui-weights-wan-2.2-i2v", name: "Wan 2.2 weights", purpose: "Video from a picture", state: "blocked", downloadMb: 28_000,
          engine: "comfyui", requires: ["comfyui-runtime"], reason: "Needs 28,000 MB on D: and 9,100 MB is free.", caveat: "Needs 16 GB of VRAM.",
          blocked: { by: "disk", needMb: 28_000, freeMb: 9_100 } },
        { id: "ollama-gemma4-12b", name: "Gemma 4 12B", purpose: "Writes with you, on this machine", state: "downloading", downloadMb: 8_000, percent: 25,
          engine: "ollama", provides: ["gemma4-12b-balanced"], requires: ["ollama-runtime"] },
        { id: "higgsfield-cli", name: "Higgsfield CLI", purpose: "Runs Higgsfield jobs", state: "failed", downloadMb: 40, provider: "higgsfield",
          reason: "Could not write [path] because access was denied." },
      ],
    },
    health: {
      coordinator: { status: "healthy" }, harness: { status: "healthy" },
      voice: { status: "unhealthy", reason: "Voxa exited: cannot open [path]" },
    },
    engines: {
      comfyui: { state: "ready", source: "managed", locality: "local", version: "0.3.48" },
      ollama: { state: "failed", source: "user-url", version: null, reason: "[address] did not answer." },
      voice: { state: "failed", source: "bundled", backend: "voxa", version: "0.9.2", failure: "kokoro-model-missing", reason: "The Kokoro model is missing.",
        parts: { kokoro: { state: "missing", reason: "[file] was not found." }, whisper: { state: "ready" }, phonemizer: { state: "ready" } } },
    },
    harness: {
      running: { engine: "claude", version: "2.1.227", beta: false },
      chosen: "claude",
      detected: [
        { id: "opencode", name: "OpenCode", installed: true, bundled: true, version: null },
        { id: "claude", name: "Claude Code", installed: true, bundled: false, version: "2.1.227" },
        { id: "codex", name: "Codex", installed: false, bundled: false, version: "0.40.0", blocked: "Codex 0.40.0 at [path] is older than 0.45.0." },
      ],
    },
    providers: [
      { id: "fal", name: "FAL", local: false, configured: true, validation: "valid", capabilities: ["image", "video", "music", "scene-audio", "scene-dub", "sound-separation"] },
      { id: "openai", name: "OpenAI", local: false, configured: true, validation: "invalid", capabilities: ["llm", "image"] },
      { id: "elevenlabs", name: "ElevenLabs", local: false, configured: false, validation: "untested", capabilities: ["voice-tts", "voice-clone", "voice-conversion", "sound-effect", "music"] },
      { id: "comfyui", name: "ComfyUI", local: true, configured: true, validation: "valid", capabilities: ["image", "video"] },
    ],
    routing: {
      defaults: [
        { capability: "video", model: "seedance-2.0", provider: "fal", name: "Seedance 2.0" },
        { capability: "llm", model: "gemma4-12b-balanced" },
      ],
      faults: [{ capability: "image", model: "flux-retired", reason: "flux-retired is no longer in the model list." }],
    },
    signIns: {
      available: true,
      vendors: [
        { id: "openai", name: "OpenAI", connected: true, needsSignIn: false },
        { id: "github-copilot", name: "GitHub Copilot", connected: false, needsSignIn: true },
      ],
    },
  });
});

it("answers a Studio that has looked for nothing yet", () => {
  const status = studioStatus(emptyClientState({ version: "0.5.141" }).app);
  assert.equal(status.setup, null);
  assert.deepEqual(status.engines, { comfyui: null, ollama: null, voice: null });
  assert.deepEqual(status.harness, { running: null, chosen: null, detected: null });
  assert.deepEqual(status.routing, { defaults: [], faults: [] });
  assert.deepEqual(status.signIns, { available: false, vendors: [] });
});

/** Every string anywhere in an answer, keys included: what a client's model would read. */
function everyString(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) everyString(item, out);
  else if (value !== null && typeof value === "object") for (const [key, item] of Object.entries(value)) { out.push(key); everyString(item, out); }
  return out;
}

const LEAKS: Array<[string, RegExp]> = [
  ["a marker", /SECRET/], ["a Windows path", /:\\/], ["a home folder", /\/Users\/|\/home\//], ["an address", /:\/\//], ["an email", /@/],
  ["a key", /\bsk[-_]/], ["a digest", /[0-9a-f]{32,}/i], ["a credential fingerprint", /DEADBEEF/], ["an executable", /\.exe\b/i],
];
function assertNoLeak(status: unknown, what: string): void {
  for (const text of everyString(status)) for (const [name, shape] of LEAKS) assert.ok(!shape.test(text), `${what}: ${name} in ${JSON.stringify(text)}`);
}

/** One string carrying every shape a secret or a path arrives in, each with the marker inside it. */
const hostile = (n: number) => `Could not open ${HOME}\\AppData\\Roaming\\Arke Studio\\SECRET-${n}\\credentials.dat or /Users/maren/Library/SECRET-${n}/token.json `
  + `for maren.SECRET-${n}@example.com with sk-SECRET${n}abcdefghijklmnop at https://example.com/cb?token=SECRET-${n} (${"0123456789abcdef".repeat(3)})`;

/** The ids an answer is keyed by. Hostile, their rows are dropped whole, which hides what the rest of the row would have given. */
const KEYED = [/^setup\.components\.\d+\.id$/, /^vendorAuth\.vendors\.\d+\.id$/, /^routing\.defaults\.\w+$/, /^routing\.faults\.\d+\.modelId$/, /^manifest\.models\.\d+\.id$/, /^version$/];

/**
 * The same Studio with every string the contracts leave open replaced by `hostile`. Which strings
 * those are is asked of the schema, one at a time: a replacement it refuses (a state, a provider
 * id, a timestamp) is put back. So a field added to the app state later is hostile here without
 * anyone listing it, and one the projection starts copying fails below.
 */
function poisoned(keepKeyed: boolean): ClientState {
  const state = structuredClone(studio());
  let n = 0;
  const walk = (node: unknown, path: string[]): void => {
    if (node === null || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      const at = [...path, key];
      if (typeof value !== "string") { walk(value, at); continue; }
      if (keepKeyed && KEYED.some(keyed => keyed.test(at.join(".")))) continue;
      (node as Record<string, unknown>)[key] = hostile(++n);
      if (!ClientStateSchema.safeParse(state).success) (node as Record<string, unknown>)[key] = value;
    }
  };
  walk(state.app, []);
  assert.ok(n > 60, `${n} strings were replaced`);
  return state;
}

it("gives no path, address, account, key or digest, whatever the app state holds", () => {
  assertNoLeak(studioStatus(studio().app), "a real Studio");

  const kept = studioStatus(poisoned(true).app);
  assertNoLeak(kept, "hostile strings under real ids");
  // The rows are all still there, so it is their contents that were looked at.
  assert.deepEqual(kept.setup?.components.map(c => c.id), ["comfyui-runtime", "comfyui-weights-wan-2.2-i2v", "ollama-gemma4-12b", "higgsfield-cli"]);
  assert.equal(kept.setup?.components[1]?.reason, "Could not open [path] or [path] for [removed] with [removed] at [address] ([removed])");
  assert.deepEqual(kept.signIns.vendors.map(v => v.id), ["openai", "github-copilot"]);
  assert.deepEqual(kept.routing.defaults.map(d => d.model), ["seedance-2.0", "gemma4-12b-balanced"]);
  assert.equal(kept.harness.detected?.length, 3);

  const all = studioStatus(poisoned(false).app);
  assertNoLeak(all, "hostile strings everywhere");
  // An id that is not shaped like one names nothing, so its row goes with it.
  assert.equal(all.version, null);
  assert.deepEqual(all.setup?.components, []);
  assert.deepEqual(all.signIns.vendors, []);
  assert.deepEqual(all.routing, { defaults: [], faults: [] });
});

it("scrubs a registered secret that has no shape of its own, and refuses one offered as an id", () => {
  const secret = "correct horse battery staple";
  const state = studio();
  state.app.health.harness = { status: "unhealthy", reason: `The key ${secret} was rejected.` };
  state.app.setup!.components[0]!.id = "hunter2";
  state.app.routing.defaults.image = "sk-live-abcdefghijkl";
  const status = studioStatus(state.app, text => text.replaceAll(secret, "[redacted]").replaceAll("hunter2", "[redacted]"));
  assert.equal(status.health.harness.reason, "The key [redacted] was rejected.");
  assert.ok(!status.setup!.components.some(c => c.name === "ComfyUI"), "a component whose id is a secret is left out whole");
  assert.deepEqual(status.routing.defaults.map(d => d.capability), ["video", "llm"]);
});
