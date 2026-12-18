import {
  CapabilitySchema, PROVIDERS, transferProgress,
  type Capability, type ClientState, type HarnessEngine, type ProviderId, type SetupComponent,
} from "@arke-studio/contracts";
import { scrubAbsolutePaths } from "../redact.js";

/**
 * What Arke Studio has set up, for a paired outside agent (SPEC-067 R-12): setup components,
 * engines, harness detection, providers, routing defaults and vendor sign-ins. It is read before an
 * agent proposes work, so a card is not prepared for an engine that is not installed or a provider
 * that has no key.
 *
 * An allow-list, written out field by field. Nothing here spreads an object of the app state: that
 * state is the Studio's own screen data, and it carries install folders, executable paths, engine
 * addresses, account names and a sign-in's device code beside the facts worth giving. A field added
 * to the app state tomorrow reaches an agent only when somebody names it here.
 *
 * Three kinds of string leave, and each has its own gate:
 *
 * - a closed vocabulary (a state, a source, a capability) is copied, because the contracts already
 *   say every value it can hold;
 * - an identifier or a version (`ident`) is given only when it is shaped like one, and is otherwise
 *   left out with whatever it named;
 * - a sentence (`prose`) — a blocker, a health reason — is built from subprocess output and
 *   `Error.message`, so it is scrubbed of paths, addresses, file names and anything key-shaped
 *   before it goes.
 *
 * The result carries no filesystem path at all (R-11, R-13), where the Studio's own diagnostics keep
 * a few. A bare volume root in a sentence (`D:`) is the one thing kept: a disk blocker has to say
 * which drive, and a drive letter is nobody's secret.
 */

type App = ClientState["app"];

/** The registered-secret scrub the coordinator holds (`SecretRegistry.scrub`); identity without one. */
export type SecretScrub = (text: string) => string;

interface Health { status: App["health"]["coordinator"]["status"]; reason?: string }

export interface AgentStudioComponent {
  id: string;
  name: string;
  purpose?: string;
  state: SetupComponent["state"];
  /** The download as published. */
  downloadMb: number;
  /** Peak disk, where that differs from the download. */
  diskMb?: number;
  /** 0..100, while it is being fetched or installed. */
  percent?: number;
  engine?: NonNullable<SetupComponent["engine"]>;
  provider?: ProviderId;
  /** The manifest models this component makes available. */
  provides?: string[];
  requires?: string[];
  installedVersion?: string;
  pinnedVersion?: string;
  currency?: NonNullable<SetupComponent["currency"]>;
  /** Why it is where it is, whenever its state owes a reason. */
  reason?: string;
  caveat?: string;
  blocked?: { by?: NonNullable<SetupComponent["blockedBy"]>; needMb?: number; freeMb?: number };
}

export interface AgentStudioStatus {
  version: string | null;
  /** Null on a host with no local setup to report. */
  setup: { running: boolean; diskFreeMb: number | null; components: AgentStudioComponent[] } | null;
  health: { coordinator: Health; harness: Health; voice: Health };
  /** Each null until the Studio has looked for it. */
  engines: {
    comfyui: { state: string; source: string; locality: "local" | "remote"; version: string | null; reason?: string } | null;
    ollama: { state: string; source: string; version: string | null; reason?: string } | null;
    voice: {
      state: string; source: string; backend?: string; version: string | null; failure: string | null; reason?: string;
      parts: Record<"kokoro" | "whisper" | "phonemizer", { state: string; reason?: string }>;
    } | null;
  };
  harness: {
    /** What is wired now; it changes only when the Studio restarts. */
    running: { engine: HarnessEngine; version: string | null; beta: boolean } | null;
    /** What Settings has chosen, which may wait on a restart. Null until detection has run. */
    chosen: HarnessEngine | null;
    /** Null until detection has run: it costs a subprocess, so it waits for somebody to ask. */
    detected: Array<{ id: HarnessEngine; name: string; installed: boolean; bundled: boolean; version: string | null; blocked?: string }> | null;
  };
  providers: Array<{ id: ProviderId; name: string; local: boolean; configured: boolean; validation: string; capabilities: Capability[] }>;
  routing: {
    defaults: Array<{ capability: Capability; model: string; provider?: import("@arke-studio/contracts").ManifestModel["provider"]; name?: string }>;
    faults: Array<{ capability: Capability; model: string; reason: string }>;
  };
  signIns: { available: boolean; vendors: Array<{ id: string; name: string; connected: boolean; needsSignIn: boolean }> };
}

const PROSE_LIMIT = 300;
const REMOVED = "[removed]";
const IDENT = /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,95}$/;
const HEX_RUN = /[0-9a-f]{32,}/i;
/** Any scheme://, whole: an engine's address can carry a token in its path as easily as in its query. */
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;
/** An email, or a user@host. */
const AT_TOKEN = /\S*@\S*/g;
const KEY_PREFIX = /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{8,}/g;
/** A named file with no folder in front of it, which the path rule does not see. */
const FILE_NAME = /[^\s"'<>|\\/]+\.(?:safetensors|gguf|ckpt|onnx|pth|pt|bin|dat|db|sqlite|json|jsonl|ya?ml|toml|env|pem|key|log|txt|exe|dll|zip|7z|tar|gz)(?![\w-])/gi;
/** Long enough and mixed enough to be a key, a token or a digest, whoever issued it. */
const LONG_TOKEN = /[A-Za-z0-9_+/=-]{24,}/g;

/** The shapes an identifier must not have either: registered secrets first, so nothing splits one. */
function shapes(text: string, scrub: SecretScrub): string {
  return scrubAbsolutePaths(scrub(text).replace(ADDRESS, "[address]"))
    .replace(AT_TOKEN, REMOVED).replace(KEY_PREFIX, REMOVED).replace(FILE_NAME, "[file]");
}

function prose(value: unknown, scrub: SecretScrub): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = shapes(value, scrub).replace(LONG_TOKEN, run => /\d/.test(run) ? REMOVED : run).trim();
  if (!text) return undefined;
  return text.length > PROSE_LIMIT ? `${text.slice(0, PROSE_LIMIT)}…` : text;
}

/** An id or a version as it stands, or nothing: one that had to be altered is not the id any more. */
function ident(value: unknown, scrub: SecretScrub): string | undefined {
  return typeof value === "string" && IDENT.test(value) && !HEX_RUN.test(value) && shapes(value, scrub) === value ? value : undefined;
}

const idents = (values: readonly string[] | undefined, scrub: SecretScrub): string[] | undefined => {
  const kept = (values ?? []).flatMap(value => ident(value, scrub) ?? []);
  return kept.length ? kept : undefined;
};

/** Optional fields are left out rather than sent as undefined, so the answer says only what it knows. */
function given<T extends object>(fields: T): { [K in keyof T]?: NonNullable<T[K]> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null)) as { [K in keyof T]?: NonNullable<T[K]> };
}

function component(c: SetupComponent, scrub: SecretScrub): AgentStudioComponent | null {
  const id = ident(c.id, scrub);
  if (id === undefined) return null;
  const moving = c.state === "downloading" || c.state === "paused" || c.state === "installing";
  const blocked = given({ by: c.blockedBy, needMb: c.blockedNeedMb, freeMb: c.blockedFreeMb });
  return {
    id, name: prose(c.displayName, scrub) ?? id, state: c.state, downloadMb: c.sizeMb,
    ...given({
      purpose: prose(c.purpose, scrub), diskMb: c.installedMb, percent: moving ? transferProgress(c).percent : undefined,
      engine: c.engine, provider: c.provider, provides: idents(c.provides, scrub), requires: idents(c.requires, scrub),
      installedVersion: ident(c.installedVersion, scrub), pinnedVersion: ident(c.pinnedVersion, scrub), currency: c.currency,
      reason: prose(c.detail, scrub), caveat: prose(c.caveat, scrub),
      blocked: Object.keys(blocked).length ? blocked : undefined,
    }),
  };
}

export function studioStatus(app: App, scrub: SecretScrub = text => text): AgentStudioStatus {
  const health = (h: App["health"]["coordinator"]): Health => ({ status: h.status, ...given({ reason: prose(h.reason, scrub) }) });
  const comfyui = app.comfyui?.engine, ollama = app.ollama, voice = app.voiceRuntime;
  const part = (p: NonNullable<App["voiceRuntime"]>["engineStatus"]["kokoro"]) => ({ state: p.state, ...given({ reason: prose(p.detail, scrub) }) });
  return {
    version: ident(app.version, scrub) ?? null,
    setup: app.setup ? {
      running: app.setup.running, diskFreeMb: app.setup.diskFreeMb,
      components: app.setup.components.flatMap(c => component(c, scrub) ?? []),
    } : null,
    health: { coordinator: health(app.health.coordinator), harness: health(app.health.harness), voice: health(app.health.voice) },
    engines: {
      comfyui: comfyui ? { state: comfyui.state, source: comfyui.source, locality: comfyui.locality,
        version: ident(comfyui.version, scrub) ?? null, ...given({ reason: prose(comfyui.detail, scrub) }) } : null,
      ollama: ollama ? { state: ollama.state, source: ollama.source, version: ident(ollama.version, scrub) ?? null,
        ...given({ reason: prose(ollama.detail, scrub) }) } : null,
      voice: voice ? { state: voice.processState, source: voice.source, ...given({ backend: voice.backend }),
        version: ident(voice.version, scrub) ?? null, failure: voice.failureCategory, ...given({ reason: prose(voice.detail, scrub) }),
        parts: { kokoro: part(voice.engineStatus.kokoro), whisper: part(voice.engineStatus.whisper), phonemizer: part(voice.engineStatus.phonemizer) } } : null,
    },
    harness: {
      // `v2` is the generation the bundled harness is launched as; every other surface calls it OpenCode.
      running: app.harnessInfo ? { engine: app.harnessInfo.generation === "v2" ? "opencode" : app.harnessInfo.generation,
        version: ident(app.harnessInfo.version, scrub) ?? null, beta: app.harnessInfo.beta } : null,
      chosen: app.harness?.engine ?? null,
      detected: app.harness ? app.harness.harnesses.map(h => ({ id: h.id, name: prose(h.label, scrub) ?? h.id, installed: h.installed,
        bundled: h.bundled, version: ident(h.version, scrub) ?? null, ...given({ blocked: prose(h.blocked, scrub) }) })) : null,
    },
    // Names, locality and capabilities come from the provider table, which is authored; only whether a
    // credential is stored and how its last test went come from this machine.
    providers: app.providers.flatMap(status => {
      const info = PROVIDERS[status.id];
      return info ? [{ id: status.id, name: info.displayName, local: info.local, configured: status.configured,
        validation: status.validation, capabilities: [...info.capabilities] }] : [];
    }),
    routing: {
      defaults: CapabilitySchema.options.flatMap(capability => {
        const model = ident(app.routing.defaults[capability], scrub);
        if (model === undefined) return [];
        const row = app.manifest?.models.find(m => m.id === model);
        return [{ capability, model, ...(row ? { provider: row.provider, ...given({ name: prose(row.displayName, scrub) }) } : {}) }];
      }),
      faults: app.routing.faults.flatMap(fault => {
        const model = ident(fault.modelId, scrub);
        return model === undefined ? [] : [{ capability: fault.capability, model, reason: prose(fault.reason, scrub) ?? "" }];
      }),
    },
    signIns: {
      available: app.vendorAuth.available,
      // Connected as Settings says it: a sign-in the harness keeps. A key handed over at launch is the
      // provider's `configured`, above.
      vendors: app.vendorAuth.vendors.flatMap(vendor => {
        const id = ident(vendor.id, scrub);
        return id === undefined ? [] : [{ id, name: prose(vendor.name, scrub) ?? id, connected: vendor.connections.some(c => c.kind === "stored"), needsSignIn: vendor.needsSignIn }];
      }),
    },
  };
}
