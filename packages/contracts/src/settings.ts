import { z } from "zod";
import { OnboardingPlanSchema } from "./onboarding.js";
import { ImageInspectionSettingsSchema } from "./world-chat-images.js";
import { BenchPresetSchema } from "./bench.js";
import { IsoDateTimeSchema } from "./ids.js";
import { LocalSamplingSettingsSchema } from "./local-sampling.js";
import { HarnessEngineSchema } from "./harness.js";
import { CapabilitySchema, ProviderIdSchema } from "./provider.js";
import { OllamaSettingsSchema } from "./ollama.js";

/**
 * App-level settings (SPEC-008 §2.7, §2.10): routing defaults that resolve to concrete models
 * (R-20, D1), and the spend threshold that alerts but never blocks (R-19, D10).
 */

/** capability → concrete model id. Displayed by provider name; stored as the model (D1). */
export const RoutingDefaultsSchema = z.record(CapabilitySchema, z.string().min(1));
export type RoutingDefaults = z.infer<typeof RoutingDefaultsSchema>;

/** A default whose model has left the manifest — a Settings fault, not a dispatch failure (§2.7). */
export const RoutingFaultSchema = z
  .object({
    capability: CapabilitySchema,
    modelId: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();
export type RoutingFault = z.infer<typeof RoutingFaultSchema>;

export const SpendSettingsSchema = z
  .object({
    /** 0 disables the alert. */
    thresholdMicroUsd: z.number().int().min(0),
    /** The rolling window the threshold is evaluated over, across all worlds (R-19). */
    periodDays: z.number().int().min(1).max(365),
    /**
     * The most one press of an audio drama's Hear makes without asking first (SPEC-057 §1.4,
     * issue 1882): above it the decision opens with the price. 0 asks every time. Absent, it is
     * `HEAR_ONE_PRESS_LIMIT_MICRO_USD`, $0.50.
     */
    onePressMicroUsd: z.number().int().min(0).max(100_000_000).optional(),
  })
  .strict();
export type SpendSettings = z.infer<typeof SpendSettingsSchema>;

export const BackgroundNotificationPreferenceSchema = z.enum([
  "background-results-and-issues",
  "issues-only",
  "off",
]);
export type BackgroundNotificationPreference = z.infer<typeof BackgroundNotificationPreferenceSchema>;

export const ThemePreferenceSchema = z.enum(["system", "light", "dark"]);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

/**
 * Which harness runs the work. Only ever set to a harness the coordinator confirmed is on the
 * machine — see `HarnessAvailability`. Defaults to the one inside the installer, so doing
 * nothing keeps the behaviour every existing install already has.
 */
export const HarnessSettingsSchema = z
  .object({
    engine: HarnessEngineSchema.default("opencode"),
    /**
     * An explicit path to Claude Code, for when PATH does not carry it.
     *
     * Not a convenience. A GUI app inherits whatever environment launched it, and an install
     * living somewhere like `~/.local/bin` can be perfectly present and still invisible to the
     * app — leaving a screen that says "not here" about something the user can see on disk,
     * with nothing to do about it. This is the something.
     */
    claudePath: z.string().min(1).nullable().default(null),
    codexPath: z.string().min(1).nullable().default(null),
  })
  .strict();
export type HarnessSettings = z.infer<typeof HarnessSettingsSchema>;

/**
 * What Activity's panel remembers (SPEC-014 R-25): when the Inbox was last opened, and the last
 * bundled release read. Two facts and never a row — the queue stays derived (SPEC-014 D1), and
 * these only decide whether the bell's foreground dot is lit.
 */
export const ActivitySeenSchema = z
  .object({
    // Validated, not merely typed: the guard around this pair only resets what fails to parse,
    // and a string that is not an instant would compare lexically against every job stamp —
    // `not-a-date` sorts above `2026-…` forever, and the bell's dot would never light again.
    inboxSeenAt: IsoDateTimeSchema.nullable().default(null),
    whatsNewSeenVersion: z.string().regex(/^\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?$/).nullable().default(null),
    /** The paths each world's file-problem notice has already told someone about (design turn 268). */
    fileProblems: z.record(z.string(), z.array(z.string().min(1))).optional(),
  })
  .strict();
export type ActivitySeen = z.infer<typeof ActivitySeenSchema>;
export const NOTHING_SEEN: ActivitySeen = { inboxSeenAt: null, whatsNewSeenVersion: null };

export const AppearanceSettingsSchema = z
  .object({
    theme: ThemePreferenceSchema.default("system"),
  })
  .strict();
export type AppearanceSettings = z.infer<typeof AppearanceSettingsSchema>;

const VoxaSettingsValueSchema = z
  .object({
    /** Legacy settings key remains readable; backend selection never reinterprets a personal executable. */
    backend: z.enum(["voxa", "pipecat"]).optional(),
    executablePath: z.string().min(1).nullable().default(null),
    /** Advanced arguments are always discrete spawn arguments, never a shell command line. */
    extraArgs: z.array(z.string()).default([]),
  })
  .strict();

/**
 * Voxa models have one managed root. Strip the former half-supported override while preserving
 * the rest of a persisted Voxa block; the next settings write completes the migration on disk.
 */
export const VoxaSettingsSchema = z.preprocess((value) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const { modelRoot: _modelRoot, ...migrated } = value as Record<string, unknown>;
  return migrated;
}, VoxaSettingsValueSchema);
export type VoxaSettings = z.infer<typeof VoxaSettingsSchema>;

/**
 * Where the ComfyUI engine is (SPEC-021 §2.2). Path and URL are both user direction, and both
 * beat the managed install (D5); they are separate fields because they mean different things —
 * a path is spawned and supervised, a URL is probed and never spawned (D13).
 */
export const ComfyUiSettingsSchema = z
  .object({
    /** An install Arke launches as its own supervised child. */
    enginePath: z.string().min(1).nullable().default(null),
    /** An already-running engine. Probed, never spawned; wins over `enginePath` when both are set. */
    engineUrl: z.string().min(1).nullable().default(null),
    /**
     * The models folder presence detection, downloads and pre-flight verification all resolve
     * against (§2.4). null → `<engineRoot>/models`. For a URL engine this is the explicit
     * filesystem mapping D13 requires — the user's assertion that this folder is the one the
     * engine reads — and without it recipes stay disabled with verification stated unavailable.
     */
    modelsDir: z.string().min(1).nullable().default(null),
  })
  .strict();
export type ComfyUiSettings = z.infer<typeof ComfyUiSettingsSchema>;

/**
 * What the user has changed about an agent. Absent fields mean "as shipped": no model pins the
 * agent to whatever the harness is configured with, and no brief leaves the shipped one alone.
 *
 * The brief is only what the agent is FOR. The confinement rules — stay in your folder, do not
 * restate canon, do not stamp versions — are not here and cannot be edited, because the accept
 * gate assumes them and an agent talked out of them fails in ways that look like our bugs.
 */
export const AgentSettingsSchema = z
  .object({
    /** "provider/model" as the harness names it, e.g. "github-copilot/claude-sonnet-4.6". */
    model: z.string().min(1).optional(),
    brief: z.string().min(1).max(8000).optional(),
  })
  .strict();
export type AgentSettings = z.infer<typeof AgentSettingsSchema>;

/**
 * Which of a provider's models this studio offers. Stored as the exceptions, not the roster:
 * every model in the manifest is available until it is switched off, so a settings file written
 * before this existed keeps behaving exactly as it did, and a manifest that grows does not need
 * anyone to opt in to what it added.
 */
export const ModelAvailabilitySchema = z
  .object({ disabled: z.array(z.string().min(1)).default([]) })
  .strict();
export type ModelAvailability = z.infer<typeof ModelAvailabilitySchema>;

/**
 * The voice the app reads its own prose in (design 70; asked for 2026-08-17).
 *
 * A third role, and deliberately not either of the other two. A **character voice** lives on a
 * sheet and answers who speaks; a **reading voice** is chosen per take on the bench and belongs
 * to one recording. The narrator is neither: it reads text *about* the world rather than lines
 * *in* it, which is why reading a sheet section aloud in that character's own voice — the
 * behaviour this replaces — described Bray in Bray's voice, and refused entirely for the many
 * characters who have no voice at all.
 *
 * It carries its provider, the way a sheet's assignment does. Routing chooses a *model* and can
 * disagree with a voice's provider; the narrator wins, because a voice that resolves to a
 * provider that cannot say it is the silent-mismatch failure this codebase keeps paying for.
 *
 * Null means the local default: unmetered, so pressing "read aloud" never spends. Cloud is an
 * opt-in the user makes with the per-character price in front of them — no other preference in
 * this app spends money on a passive action, and this one must not be the first.
 */
/**
 * The fields of a designed voice the narrator needs to be listed, resolved and read anywhere —
 * `DesignedVoiceSchema`'s, repeated here rather than imported so settings stays a leaf of the
 * contracts' import graph.
 */
export const NarratorDesignedVoiceSchema = z
  .object({
    id: z.string().regex(/^dv_[0-9A-HJKMNP-TV-Z]{26}$/),
    revision: z.number().int().positive(),
    name: z.string().min(1).max(1000),
    description: z.string().min(1).max(16000),
    language: z.string().min(1).max(64),
    model: z.enum(["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"]),
    remoteId: z.string().regex(/^voice_[A-Za-z0-9_-]{1,200}$/),
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type NarratorDesignedVoice = z.infer<typeof NarratorDesignedVoiceSchema>;

export const NarratorSettingsSchema = z
  .object({
    provider: z.string().min(1),
    /** Optional only for narrator choices persisted before concrete voice targets. */
    model: z.string().min(1).optional(),
    voiceId: z.string().min(1),
    label: z.string().min(1).optional(),
    /**
     * The world a cloned narrator belongs to (issue 1215, SPEC-046 R-37). A cloned voice's id is
     * unique within one world only, so the same id in another world is somebody else's
     * recording; `set-narrator` records the world on a cloned choice and every read applies the
     * choice in that world alone. Absent on a preset, which reads wherever its reader does.
     */
    worldId: z.string().min(1).optional(),
    /**
     * A designed Gemini voice chosen as the narrator, kept with the choice (SPEC-049 R-12): the
     * world record's identity and its Google binding, so the voice narrates in every world and
     * not only the one that saved it. A designed voice is the account's — the binding is checked
     * against the key before every read — where a clone is a recording on one world's disk. The
     * world's own record stays authoritative where the world has it; the sample path is the
     * world's and is not copied. Written by `set-narrator` only; a client cannot supply it.
     */
    designed: NarratorDesignedVoiceSchema.optional(),
  })
  .strict()
  .nullable();
export type NarratorSettings = z.infer<typeof NarratorSettingsSchema>;

/**
 * What plan the author says a provider's key is on (design turn 182). No provider says through
 * its API which plan a key is on, so this is the author's statement, kept here beside the key
 * rather than in the credentials file, and only for providers whose speech has a free tier.
 * Paid is the default, and a file from before this existed parses as all-paid.
 *
 * Google's Free makes Gemini Flash TTS and Flash-Lite TTS reads cost nothing; Mistral's Free
 * credit draws Voxtral reads from the month's $10 allowance without asking. `googleBilledAt` is
 * when a read on a key marked Free was billed or refused for payment: from then on Google reads
 * are priced again until the author says Free once more — the switch itself is never turned off
 * unasked, and a read is never priced free after a charge without the author saying so again.
 * `googleKeySetAt` is when a Google key was last saved: the free day's count starts there, since
 * a new key may be another project with its own quota (codex on PR 1475).
 */
export const ProviderPlansSchema = z
  .object({
    google: z.enum(["paid", "free"]).default("paid"),
    mistral: z.enum(["paid", "free-credit"]).default("paid"),
    googleBilledAt: z.string().datetime({ offset: true }).nullable().default(null),
    googleKeySetAt: z.string().datetime({ offset: true }).nullable().default(null),
  })
  .strict();
export type ProviderPlans = z.infer<typeof ProviderPlansSchema>;
export const PAID_PLANS: ProviderPlans = { google: "paid", mistral: "paid", googleBilledAt: null, googleKeySetAt: null };

const AppSettingsObjectSchema = z
  .object({
    /** Null preserves pre-journey installations. New files explicitly receive the welcome plan. */
    onboarding: OnboardingPlanSchema.nullable().optional(),
    /** SPEC-016 R-30. Host-issued consent for one local check, separate from editable progress. */
    onboardingWriter: z.object({
      id: z.string().min(1), modelId: z.string().min(1), checking: z.boolean(),
      /** Null identifies this profile's managed service. Its loopback port is allocated on each launch. */
      endpoint: z.string().min(1).nullable(),
    }).strict().optional(),
    /**
     * Whether the studio may go online when asked to research (2026-08-22, widened 2026-08-23).
     *
     * Off, because this app runs on your machine and reads your world off your disk, and going
     * online is a different promise from the one it makes by default.
     *
     * On, it may now SEARCH as well as fetch a page you name. It could only fetch a named URL
     * before, which sounds like a smaller promise and mostly worked as a broken one: asking it to
     * go and find out how something is done meant finding the pages yourself and pasting them in,
     * and the one link it did pick on its own was dead. Nobody asking for research is asking for
     * that. What it reads is not canon and reaches the world only through the accept gate, the
     * same as everything else, and it is told to cite the URL a claim came from so you can check
     * it — see WEB_RESEARCH_RULE.
     *
     * Two surfaces answer to this one switch. The `fetch_url` tool asks per call, so switching it
     * off stops the next call. Harness sessions take their confinement when they open, so
     * switching it off reaches the next session rather than the running one.
     */
    research: z.object({ web: z.boolean().default(false) }).strict().default({ web: false }),
    imageInspection: ImageInspectionSettingsSchema.default({}),
    routing: RoutingDefaultsSchema.default({}),
    /**
     * Local capability defaults SPEC-033 R-66 parked here, read on load and then dropped.
     *
     * Kept in the schema only so an installation carrying one still parses. R-15 makes a local
     * default reachable on the screen that sets it, so the condition R-66 existed for cannot
     * arise, and the migration puts each entry back where the person originally chose it. The
     * field is never written again.
     */
    clearedLocalRouting: RoutingDefaultsSchema.default({}),
    models: ModelAvailabilitySchema.default({ disabled: [] }),
    spend: SpendSettingsSchema.default({ thresholdMicroUsd: 0, periodDays: 7 }),
    /** Optional production tuning controls; absent on older installations means off. */
    promptTools: z.preprocess(value => value === true, z.boolean()).optional(),
    backgroundNotifications: BackgroundNotificationPreferenceSchema.default("issues-only"),
    /** Guarded like appearance: a malformed pair costs two dots, never the settings file. */
    activity: z
      .preprocess(
        (value) => (ActivitySeenSchema.safeParse(value).success ? value : NOTHING_SEEN),
        ActivitySeenSchema,
      )
      .default(NOTHING_SEEN),
    appearance: z
      .preprocess(
        (value) => (AppearanceSettingsSchema.safeParse(value).success ? value : {}),
        AppearanceSettingsSchema,
      )
      .default({ theme: "system" }),
    voxa: z
      .preprocess(
        (value) => (VoxaSettingsSchema.safeParse(value).success ? value : {}),
        VoxaSettingsSchema,
      )
      .default({ executablePath: null, extraArgs: [] }),
    /** null endpoint selects the Arke-managed runtime; malformed overrides refuse on load. */
    ollama: OllamaSettingsSchema.default({}),
    /** Where the ComfyUI engine is (SPEC-021 §2.2); guarded the same way voxa is. */
    comfyui: z
      .preprocess(
        (value) => (ComfyUiSettingsSchema.safeParse(value).success ? value : {}),
        ComfyUiSettingsSchema,
      )
      .default({ enginePath: null, engineUrl: null, modelsDir: null }),
    /** The voice the app reads text aloud in. Null uses the local default (see the schema). */
    narrator: z
      .preprocess(
        (value) => (NarratorSettingsSchema.safeParse(value).success ? value : null),
        NarratorSettingsSchema,
      )
      .default(null),
    /**
     * Each free-tier provider's plan (design turn 182). Guarded like the narrator: a malformed
     * block reads as all-paid — the conservative answer, since paid asks before it spends —
     * never as the loss of the settings file.
     */
    plans: z
      .preprocess(
        (value) => (ProviderPlansSchema.safeParse(value).success ? value : PAID_PLANS),
        ProviderPlansSchema,
      )
      .default(PAID_PLANS),
    /**
     * Sampling per local recipe, and this machine's measured times for it (design turn 177). A
     * device setting: it lives here beside the engine, never in a world. Guarded like voxa, so a
     * malformed block costs the choices, never the settings file.
     */
    localSampling: z
      .preprocess(
        (value) => (LocalSamplingSettingsSchema.safeParse(value).success ? value : {}),
        LocalSamplingSettingsSchema,
      )
      .default({ choices: {}, timings: {} }),
    /**
     * Which engine runs authoring work. Guarded and defaulted: a settings file written before
     * there was a choice has no `harness` key at all, and a strict parse that threw over it
     * would hand the user back a default file, losing their routing and spend choices to a
     * feature they never used.
     */
    harness: z
      .preprocess(
        (value) => {
          // Retiring an engine must not discard executable paths for the remaining choices.
          const next = value !== null && typeof value === "object" && (value as { engine?: unknown }).engine === "arke"
            ? { ...value, engine: "opencode" } : value;
          return HarnessSettingsSchema.safeParse(next).success ? next : { engine: "opencode" };
        },
        HarnessSettingsSchema,
      )
      .default({ engine: "opencode" }),
    /** Per-agent overrides, keyed by roster name. */
    agents: z.record(z.string().min(1), AgentSettingsSchema).default({}),
    /**
     * Saved bench setups (issue 305 §3). Guarded per entry: one preset a future build cannot
     * read drops alone, because a corrupt row that takes the whole settings file down would
     * cost the user their routing and spend choices with it.
     */
    presets: z
      .preprocess(
        (value) => (Array.isArray(value) ? value.filter((r) => BenchPresetSchema.safeParse(r).success) : []),
        z.array(BenchPresetSchema),
      )
      .default([]),
  })
  .strict();

/**
 * Saved bench setups were called `recipes` until SPEC-021 gave that word a precise and quite
 * different meaning — a pinned, versioned local generation definition. The stored key is
 * migrated on read rather than left to fail: the object above is `.strict()`, so an untouched
 * settings file carrying the old key would throw, and the catch around it would hand the user
 * back a default file — losing their routing, spend and appearance choices to a rename.
 */
export const AppSettingsSchema = z.preprocess((value) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const raw = value as Record<string, unknown>;
  const { internal: _retiredInternal, ...withoutRetired } = raw;
  if (!("recipes" in withoutRetired)) return withoutRetired;
  // The legacy key is ALWAYS removed, not only when it is the one being read: leaving it in
  // place fails the strict parse below, and a thrown parse costs the whole settings file. A
  // file carrying both keeps `presets` — the newer key is the one the app last wrote.
  const { recipes, ...rest } = withoutRetired;
  return "presets" in rest ? rest : { ...rest, presets: recipes };
}, AppSettingsObjectSchema);
export type AppSettings = z.infer<typeof AppSettingsSchema>;

/** Rolling spend as evaluated on the last ledger append (R-19). */
export const SpendStatusSchema = z
  .object({
    settings: SpendSettingsSchema,
    /** Spend inside the rolling window, all worlds, actual-where-reported. */
    rollingMicroUsd: z.number().int().min(0),
    /** True while the rolling spend sits at or over a non-zero threshold. */
    alerted: z.boolean(),
    /**
     * True when the ledger read behind this evaluation failed (R-19; SPEC-032 R-21). The
     * figure and the alert above are then computed over nothing — a rolling zero and an
     * un-fired alert that must not be presented as a quiet window. Carried on the status
     * itself, not looked up beside it, because the evaluation re-reads the file: the seeded
     * `app.ledgerUnavailable` is latched to the boot read, and the two can honestly differ.
     * Defaulted so payloads from before the field still parse — as a read that worked.
     */
    ledgerUnavailable: z.boolean().default(false),
  })
  .strict();
export type SpendStatus = z.infer<typeof SpendStatusSchema>;

/** Repeated estimate/actual divergence for one model — the manifest went stale (R-13, §2.11). */
export const ManifestDriftSchema = z
  .object({
    modelId: z.string().min(1),
    provider: ProviderIdSchema,
    /** Provider-reported samples the judgement is based on. */
    samples: z.number().int().min(1),
    /** Median divergence as parts-per-thousand of the estimate, integer (R-14 discipline). */
    medianDivergencePerMille: z.number().int().min(0),
  })
  .strict();
export type ManifestDrift = z.infer<typeof ManifestDriftSchema>;

// ---------------------------------------------------------------------------
// Local runtimes (R-22, D11, D12)
// ---------------------------------------------------------------------------

/** Measured machine figures; null means the probe failed → unknown, never unavailable (D12). */
export const RuntimeProbesSchema = z
  .object({
    vramMb: z.number().int().min(0).nullable(),
    memMb: z.number().int().min(0).nullable(),
    /**
     * Free disk where the app lives. Kept because the machine header states it and the install
     * guard turns on it — but SPEC-033 R-17 took it out of the fit calculation: it is the one
     * floor the model itself moves, so a 40 GB model on a 50 GB volume would turn a verdict
     * `insufficient` the instant it finished installing.
     */
    diskFreeMb: z.number().int().min(0).nullable(),
    /**
     * What this machine reports it can accelerate with — `["cuda"]`, `["metal"]`, and so on.
     *
     * Absent and `null` both mean unmeasured — an older payload never carried the field, and a
     * probe that failed answers null. `[]` is the only reading that can refuse a model: SPEC-033
     * R-22 forbids a refusing verdict drawn from an unmeasured probe, and a machine whose
     * adapter list could not be read is not a machine without a graphics card.
     */
    accelerators: z.array(z.string().min(1)).nullable().optional(),
    /**
     * Dedicated VRAM per accelerator family, where the adapter read could tell the cards apart.
     * The flat `vramMb` above is the machine-wide maximum, and on a two-vendor machine that
     * figure can belong to a card a row's declared accelerator cannot use — a 24 GB Radeon
     * beside an 8 GB GeForce read as 24 GB of CUDA without this. Absent or null means the probe
     * could not separate adapters, and the flat figure stands alone.
     */
    vramMbByAccelerator: z.record(z.string().min(1), z.number().int().min(0)).nullable().optional(),
    /** `process.platform` as the host reports it. Absent or null means it was not stated. */
    platform: z.string().min(1).nullable().optional(),
  })
  .strict();
export type RuntimeProbes = z.infer<typeof RuntimeProbesSchema>;

/**
 * Can this machine run this model (SPEC-033 R-16)? A property of a model and a machine alone —
 * never of whether it is installed, whether its engine is running, or whether anyone turned it
 * off (R-14). Those are three other axes with three other owners.
 *
 * `insufficient` and `unsupported` are kept apart on purpose. A machine short of VRAM can be
 * given more, and the remedy is the smaller models for that capability; a machine with no
 * supported accelerator cannot, and offering it smaller models would be a lie of omission.
 */
export const FitVerdictSchema = z.enum([
  "runs-well",
  "runs-slowly",
  "insufficient",
  "unsupported",
  "unknown",
]);
export type FitVerdict = z.infer<typeof FitVerdictSchema>;

/**
 * Which machine the work actually runs on (SPEC-033 R-9). A property of the **resolved engine**,
 * not of `PROVIDERS[x].local` — that flag stays `true` for every ComfyUI recipe while the
 * concrete engine may be a URL on another continent, and reading locality off it would judge
 * another computer's work against this machine's VRAM.
 */
export const LocalitySchema = z.enum(["local", "remote"]);
export type Locality = z.infer<typeof LocalitySchema>;

/**
 * One local model as the gate judged it.
 *
 * `state` was `ready | disabled | unknown` and carried two questions in one word — *can this
 * machine run it* here, and *can this recipe dispatch right now* over in `RecipeReadiness`.
 * SPEC-033 §2.2 splits them: this row answers fit and nothing else, and eligibility stays
 * SPEC-028 R-35's to answer. Nothing on disk carried the old spelling — the status is derived
 * from a fresh probe on every detection and never written to a settings file — so the rename
 * costs no migration, only the call sites.
 */
export const LocalRuntimeModelSchema = z
  .object({
    modelId: z.string().min(1),
    provider: ProviderIdSchema,
    displayName: z.string().min(1),
    capability: CapabilitySchema,
    /** Where the work would run. `remote` carries no fit verdict at all (R-15). */
    locality: LocalitySchema,
    /** Absent exactly when `locality` is `remote` — stated as *served elsewhere*, not `unknown`. */
    fit: FitVerdictSchema.optional(),
    /** The verdict's figures, always both: "Needs 16 GB VRAM · this machine has 12 GB" (R-19). */
    reason: z.string().optional(),
    /** The cloud alternative worth noting, when one exists. */
    cloudAlternative: z.string().optional(),
  })
  .strict();
export type LocalRuntimeModel = z.infer<typeof LocalRuntimeModelSchema>;

export const LocalRuntimeStatusSchema = z
  .object({
    probes: RuntimeProbesSchema,
    /** Strict ISO: SPEC-032 carries this instant in finding facts, whose schema refuses looser. */
    detectedAt: IsoDateTimeSchema,
    models: z.array(LocalRuntimeModelSchema),
    /**
     * capability → the one model id recommended for it (R-35, R-38). Authored order, measured
     * filter: absent for a capability where nothing runs well here, which is an absence rather
     * than a fault (R-37).
     */
    recommended: z.record(CapabilitySchema, z.string().min(1)).default({}),
  })
  .strict();
export type LocalRuntimeStatus = z.infer<typeof LocalRuntimeStatusSchema>;
