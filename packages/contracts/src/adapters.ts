import { z } from "zod";

// SPEC-021 / SPEC-033, issue 1248. Bytes, compatibility and permission are independent facts.
const Digest = z.string().regex(/^[a-f0-9]{64}$/);
const Id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/);
export const AdapterSelectionSchema = z.object({
  releaseId: Id, sha256: Digest, strength: z.number().finite().min(0).max(2),
}).strict();
export const AdapterSelectionsSchema = z.array(AdapterSelectionSchema).max(14).superRefine((rows, ctx) => {
  if (new Set(rows.map(row => row.sha256)).size !== rows.length) ctx.addIssue({ code: "custom", message: "An adapter can be selected only once." });
});
export type AdapterSelection = z.infer<typeof AdapterSelectionSchema>;

/**
 * A trusted catalogue preset expands to frozen, ordered members; it grants no member permission.
 * Its strengths are the starting values only. Each member may be tuned within its own pairing's
 * range, because the publisher's guidance is a range and a combination is where tuning matters
 * most: fourteen members pinned at 1 each washed H3 out to a flat field (2026-09-30).
 */
export const AdapterBundleSchema = z.object({
  id: Id, displayName: z.string().min(1), recipeId: Id, status: z.literal("experimental"),
  description: z.string().min(1), selections: AdapterSelectionsSchema.refine(rows => rows.length > 1),
  /** Starts selected on a video draft that has not chosen yet, with adult content on (one per recipe). */
  default: z.literal(true).optional(),
}).strict();
export type AdapterBundle = z.infer<typeof AdapterBundleSchema>;

export function matchingAdapterBundle(selected: readonly AdapterSelection[], recipeId: string, bundles: readonly AdapterBundle[]): AdapterBundle | undefined {
  return bundles.find(bundle => bundle.recipeId === recipeId && bundle.selections.length === selected.length &&
    bundle.selections.every((row, index) => row.releaseId === selected[index]?.releaseId && row.sha256 === selected[index]?.sha256));
}

export function adapterCombinationProblem(selected: readonly AdapterSelection[], recipeId: string, bundles: readonly AdapterBundle[]): string | null {
  return selected.length <= 1 || matchingAdapterBundle(selected, recipeId, bundles) ? null : "Only a catalogue-declared experimental bundle can combine adapters.";
}

/** The current adapter catalogue is adult-classified; persisted choices retain that label even after removal. */
export function hasAdultAdapter(params: unknown): boolean {
  return !!params && typeof params === "object" && "adapters" in params && Array.isArray(params.adapters) && params.adapters.length > 0;
}

export const AdapterReleaseSchema = z.object({
  id: Id, adapterId: Id, publisher: z.string().min(1), displayName: z.string().min(1),
  /** The plain name the studio shows; displayName stays the publisher's, for the pack's file list. */
  label: z.string().min(1).optional(),
  source: z.object({ repository: z.string().regex(/^[\w.-]+\/[\w.-]+$/), revision: z.string().regex(/^[a-f0-9]{40}$/),
    file: z.string().regex(/^[\w.-]+\.safetensors$/), bytes: z.number().int().positive().safe(), sha256: Digest }).strict(),
  license: z.object({ name: z.string().min(1), url: z.string().url() }).strict(),
  classification: z.enum(["general", "adult"]), baseFamily: z.literal("minimax-h3"),
  availability: z.enum(["current", "withdrawn"]).default("current"),
  supersedes: z.array(Id), assessedAt: z.string().datetime(),
  compatibility: z.array(z.object({
    recipeId: Id, state: z.enum(["unverified", "verified", "owner-approved", "incompatible"]), reason: z.string().min(1),
    ownerApproval: z.object({ approvedAt: z.string().datetime(), generation: z.enum(["completed", "memory-blocked", "not-run"]) }).strict().optional(),
    evidence: z.string().min(1).optional(), minStrength: z.number().min(0).max(2).optional(), maxStrength: z.number().min(0).max(2).optional(),
    /** The publisher's suggested starting strength, where it states one; always inside the range. */
    recommendedStrength: z.number().min(0).max(2).optional(),
    minEngineVersion: z.string().optional(), exercisedThroughVersion: z.string().optional(),
    hardware: z.object({ minVramMb: z.number().int().positive(), minFreeVramMb: z.number().int().positive(),
      minMemMb: z.number().int().positive(), minFreeMemMb: z.number().int().positive() }).strict().optional(),
  }).strict()).superRefine((rows, ctx) => {
    for (const row of rows) if (row.state === "owner-approved" && (!row.ownerApproval || !row.evidence ||
      row.minStrength === undefined || row.maxStrength === undefined || row.minStrength > row.maxStrength)) {
      ctx.addIssue({ code: "custom", message: "Owner approval needs its date, actual generation outcome, evidence and bounded strength." });
    }
    for (const row of rows) if (row.recommendedStrength !== undefined && (row.minStrength === undefined || row.maxStrength === undefined ||
      row.recommendedStrength < row.minStrength || row.recommendedStrength > row.maxStrength)) {
      ctx.addIssue({ code: "custom", message: "A recommended strength must sit inside the pairing's strength range." });
    }
    for (const row of rows) if (row.state === "verified" && (!row.evidence || row.minStrength === undefined || row.maxStrength === undefined ||
      row.minStrength > row.maxStrength || !row.minEngineVersion || !row.exercisedThroughVersion || !row.hardware)) {
      ctx.addIssue({ code: "custom", message: "Verified compatibility needs evidence, engine versions, hardware floors and measured parameter bounds." });
    }
  }),
}).strict();
export type AdapterRelease = z.infer<typeof AdapterReleaseSchema>;

export const AdultAcknowledgementSchema = z.object({ adultAge: z.literal(true), explicitChoice: z.literal(true), rightsAndConsent: z.literal(true) }).strict();
export const AdultContentSchema = z.object({ enabled: z.boolean(), acknowledgedAt: z.string().datetime().nullable(), acknowledgementVersion: z.literal(1) }).strict();
export const ADULT_CONTENT_OFF = { enabled: false, acknowledgedAt: null, acknowledgementVersion: 1 } as const;

/**
 * A per-byte decision. Only "disabled" and "removal-requested" still mean anything: the user's
 * Disable and Remove write them, and they block. The compliance assessment that produced
 * "allowed" verdicts, with their policy revisions and expiries, was removed at the owner's
 * direction (2026-09-30). The fields stay parseable because existing decisions.jsonl journals
 * hold those records, and an unparseable line fails the whole journal closed.
 */
export const AdapterDecisionSchema = z.object({
  sha256: Digest, decision: z.enum(["allowed", "disabled", "removal-requested"]), reason: z.string().min(1).max(1000),
  policyRevision: z.string().min(1).max(200), assessedAt: z.string().datetime(), expiresAt: z.string().datetime().optional(),
}).strict().superRefine((row, ctx) => {
  if (row.expiresAt && row.expiresAt <= row.assessedAt) ctx.addIssue({ code: "custom", message: "Expiry must follow assessment." });
});
export type AdapterDecision = z.infer<typeof AdapterDecisionSchema>;

export const AdapterLibraryStateSchema = z.object({
  revision: z.number().int().nonnegative(), adultContent: AdultContentSchema,
  entries: z.array(z.object({ release: AdapterReleaseSchema, decision: AdapterDecisionSchema.nullable(),
    removed: z.boolean(), installed: z.boolean(), owned: z.boolean(), reason: z.string().nullable(),
  }).strict()), bundles: z.array(AdapterBundleSchema).optional(), error: z.string().nullable(),
}).strict();
export type AdapterLibraryState = z.infer<typeof AdapterLibraryStateSchema>;

export const AdapterActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("refresh") }).strict(),
  z.object({ action: z.literal("enable"), acknowledgement: AdultAcknowledgementSchema }).strict(),
  z.object({ action: z.literal("disable-content") }).strict(),
  z.object({ action: z.literal("install"), releaseIds: z.array(Id).min(1).max(100) }).strict(),
  z.object({ action: z.literal("disable"), releaseId: Id }).strict(),
  z.object({ action: z.literal("restore"), releaseId: Id }).strict(),
  z.object({ action: z.literal("remove"), releaseId: Id, deleteOwnedFile: z.boolean() }).strict(),
]);
export type AdapterAction = z.infer<typeof AdapterActionSchema>;

/** Usable once adult content is acknowledged, unless withdrawn or the user blocked these exact bytes. */
export function adapterPolicyProblem(release: AdapterRelease, content: z.infer<typeof AdultContentSchema>, decision: AdapterDecision | null,
  removed: boolean): string | null {
  if (removed) return "Removed from this studio.";
  if (release.availability === "withdrawn") return "This release is no longer in the reviewed publisher inventory.";
  if (release.classification === "adult" && (!content.enabled || !content.acknowledgedAt)) return "Adult content is off.";
  // A retired "allowed" verdict grants nothing now; a blocking decision still holds for its bytes.
  if (decision && decision.sha256 === release.source.sha256 && decision.decision !== "allowed") return decision.reason;
  return null;
}

/** The name a picker or bundle row shows: the catalogue's plain label, else the publisher's name. */
export function adapterLabel(release: Pick<AdapterRelease, "label" | "displayName">): string {
  return release.label ?? release.displayName;
}

/** Whether Arke has checked this pairing (verified or owner-approved). Untested pairings still run, labelled. */
export function adapterPairingTested(release: AdapterRelease, recipeId: string): boolean {
  const state = release.compatibility.find(item => item.recipeId === recipeId)?.state;
  return state === "verified" || state === "owner-approved";
}

/** Where a new choice of this adapter starts: the publisher's suggestion, else 1 held inside the range. */
export function adapterStartingStrength(release: AdapterRelease, recipeId: string): number {
  const row = release.compatibility.find(item => item.recipeId === recipeId);
  return row?.recommendedStrength ?? Math.min(row?.maxStrength ?? 1, Math.max(row?.minStrength ?? 0, 1));
}

export function adapterCompatibilityProblem(release: AdapterRelease, recipeId: string, strength: number): string | null {
  const row = release.compatibility.find(item => item.recipeId === recipeId);
  if (!row) return "This adapter does not support the selected recipe.";
  if (row.state === "incompatible") return row.reason;
  // An untested pairing runs, labelled as untested where it is chosen (owner's direction,
  // 2026-12-18). Its range is the publisher's where the catalogue records one, else the schema's.
  const min = row.minStrength ?? 0, max = row.maxStrength ?? 2;
  if (strength < min || strength > max) return `Adapter strength must be between ${min} and ${max}.`;
  return null;
}
