import { z } from "zod";
import type { ZodType } from "zod";
import type { ClientMessage } from "./frames.js";
import { ProductionCardPreviewSchema } from "./production-card-preview.js";
import {
  ConversationActionIdSchema,
  ConversationIdSchema,
  IsoDateTimeSchema,
  Sha256Schema,
  SlugSchema,
  TurnIdSchema,
  UlidSchema,
} from "./ids.js";

/** The closed parity classes required by SPEC-041 R-47. */
export const ArkeCommandClassificationSchema = z.enum([
  "supported-by-arke",
  "human-only-control-plane",
  "read-only",
  "out-of-scope-global",
]);
export type ArkeCommandClassification = z.infer<typeof ArkeCommandClassificationSchema>;

/** Arke acts only inside an open creative workspace. */
export const ArkeActionScopeSchema = z.enum(["world", "production"]);
export type ArkeActionScope = z.infer<typeof ArkeActionScopeSchema>;

export const ArkeCardFamilySchema = z.enum([
  "authored-diff",
  "command",
  "destructive",
  "take-review",
  "generation",
  "host-action",
  "setting",
  // A paired agent's card that installs a managed component (SPEC-067 R-30). Never Arke's own.
  "setup",
]);
export type ArkeCardFamily = z.infer<typeof ArkeCardFamilySchema>;

/** Existing durable authorities. The common action protocol never replaces one of these. */
export const ArkeActionAuthoritySchema = z.enum([
  "world-store",
  "proposal-manager",
  "bible",
  "reference-kit",
  "voice",
  "production-store",
  "scene-store",
  "chapter-store",
  "frame-run",
  "dispatch-plan",
  "routing",
  "board",
  "take-review",
  "timeline",
  "audio-cut",
  "audio-spine",
  "artifact-store",
  "extraction",
  "bench",
  "job-queue",
  "export",
  "host",
  "release-target",
  // Local setup: the managed components the Studio installs (SPEC-067 R-30).
  "setup",
]);
export type ArkeActionAuthority = z.infer<typeof ArkeActionAuthoritySchema>;

export const ArkePermissionReasonSchema = z.enum([
  "authored-change",
  "destructive-change",
  "spend-and-compute",
  "external-network-action",
  "privacy-sensitive",
  "host-file-access",
  "export",
  "world-administration",
]);
export type ArkePermissionReason = z.infer<typeof ArkePermissionReasonSchema>;

/** Records that may have to be read completely before an action can be prepared. */
export const ArkeReadRequirementSchema = z.enum([
  "world-metadata",
  "canon",
  "sheets",
  "bible",
  "art-direction",
  "references",
  "artifacts",
  "voices",
  "production-metadata",
  "series",
  "story",
  "seasons",
  "episodes",
  "chapters",
  "scenes",
  "shots",
  "stage",
  "place-plan",
  "boards",
  "takes",
  "frame-runs",
  "performances",
  "voice-samples",
  "generation-routes",
  "audio-cut",
  "editor-requests",
  "timeline",
  "audio",
  "subtitles",
  "spine",
  "routing",
  "plans",
  "jobs",
  "founding-build",
  "exports",
  "bench",
  "readiness",
  "conversation-candidate",
]);
export type ArkeReadRequirement = z.infer<typeof ArkeReadRequirementSchema>;

/** Named seams make an unavailable operation discoverable without pretending it is safe. */
export const ArkeBlockingSeamSchema = z.enum([
  "typed-sheet-target",
  "typed-media-target",
  "typed-world-target",
  "typed-scene-target",
  "typed-chapter-target",
  "typed-routing-command",
  "typed-audio-command",
  "typed-audio-spine-command",
  "typed-artifact-source",
  "durable-generation-quote",
  "coordinator-owned-generation-quote",
  "complete-timeline-read",
  "complete-spine-read",
  "release-target-connector",
  "no-model-action",
]);
export type ArkeBlockingSeam = z.infer<typeof ArkeBlockingSeamSchema>;

export type ArkeCapabilitySupport =
  | { readonly state: "available" }
  | {
      readonly state: "blocked";
      readonly blockingSeams: readonly ArkeBlockingSeam[];
      readonly reason: string;
    };

export interface ArkeActionSupport {
  /** Whether a strict, model-safe payload can represent this operation. */
  readonly preparation: ArkeCapabilitySupport;
  /** Whether every record required to fence the payload can currently be read completely. */
  readonly reads: ArkeCapabilitySupport;
  /** Whether the existing authority has an exact semantic command seam. */
  readonly execution: ArkeCapabilitySupport;
}

export type ClientMessageKind = ClientMessage["kind"];
export type ClientMessageOfKind<K extends ClientMessageKind> = Extract<ClientMessage, { kind: K }>;

/** Stable authority and target identifiers cannot smuggle host paths into cards or tombstones. */
export const ConversationActionSemanticIdSchema = z
  .string()
  .min(1)
  .max(300)
  .refine((value) => value.trim() === value && ![...value].some(
    (character) => character === "\\" || character === "/" || character.charCodeAt(0) < 32,
  ), {
    message: "expected a semantic identifier without path separators",
  });

/** Metadata shared by registered client commands and intended authorities with no client seam yet. */
export interface ArkeActionDescriptor<K extends string, TAction extends { kind: K }> {
  readonly kind: K;
  readonly schema: ZodType<TAction>;
  readonly scope: ArkeActionScope;
  readonly cardFamily: ArkeCardFamily;
  readonly authority: ArkeActionAuthority;
  readonly permissionReason: ArkePermissionReason;
  readonly requiredReads: readonly ArkeReadRequirement[];
  readonly support: ArkeActionSupport;
  readonly inThreadCard?: "plan" | "stage" | "voice-sample" | "proposal" | "editor-request" | "extraction";
}

export interface ArkeSupportedClientCommand<K extends ClientMessageKind>
  extends ArkeActionDescriptor<K, ClientMessageOfKind<K>> {
  readonly classification: "supported-by-arke";
  /** Model action kinds, or the existing typed turn-result channels that reach this authority. */
  readonly reachedBy: readonly string[];
  /** Reachable catalogue inputs, omitting host-supplied fields; transport owns the complete human command. */
  readonly conversationSchema: z.ZodType<Partial<ClientMessageOfKind<K>>>;
}

export interface ArkeExcludedClientCommand<K extends ClientMessageKind> {
  readonly kind: K;
  readonly schema: ZodType<ClientMessageOfKind<K>>;
  readonly classification: Exclude<ArkeCommandClassification, "supported-by-arke">;
  readonly reason: string;
  /** SPEC-051 R-23: the human control surface, without exposing it to model preparation. */
  readonly inThreadCard?: "plan" | "stage" | "voice-sample" | "proposal" | "editor-request" | "extraction";
}

export type ArkeClientCommandDescriptor<K extends ClientMessageKind = ClientMessageKind> =
  | ArkeSupportedClientCommand<K>
  | ArkeExcludedClientCommand<K>;

/** A coordinator-owned observation supplied to preparation, never a model-authored fence. */
export const ArkeReadObservationSchema = z
  .object({
    requirement: ArkeReadRequirementSchema,
    target: ConversationActionSemanticIdSchema,
    revisionOrDigest: z.string().min(1).max(200),
    complete: z.boolean(),
    /** Coordinator-issued receipt proving this target page was served; absent on legacy intents. */
    receiptId: z.string().regex(/^check_[0-9A-HJKMNP-TV-Z]{26}$/).optional(),
  })
  .strict();
export type ArkeReadObservation = z.infer<typeof ArkeReadObservationSchema>;

export interface ArkePreparedAction<TPreview> {
  readonly preview: TPreview;
  readonly baseObservations: readonly ArkeReadObservation[];
}

/** Preparation is pure preview work; issue #805 supplies the durable decision envelope around it. */
export interface ArkeActionAdapter<
  K extends string,
  TAction extends { kind: K },
  TPreview,
> {
  readonly descriptor: ArkeActionDescriptor<K, TAction>;
  prepare(
    action: TAction,
    observations: readonly ArkeReadObservation[],
  ): Promise<ArkePreparedAction<TPreview>>;
}

// ---------------------------------------------------------------------------
// Durable conversation actions (SPEC-041 R-11..R-21, R-35..R-45)
// ---------------------------------------------------------------------------

/** The only actor in the current single-user product. It is assigned by the coordinator. */
export const LOCAL_ACTOR_ID = "local-user" as const;
export const LocalActorIdSchema = z.literal(LOCAL_ACTOR_ID);
export type LocalActorId = z.infer<typeof LocalActorIdSchema>;

export const ConversationActionStatusSchema = z.enum([
  "pending",
  "approved",
  "awaiting-host",
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
  "denied",
  "stale",
  "superseded",
]);
export type ConversationActionStatus = z.infer<typeof ConversationActionStatusSchema>;

export const ConversationActionFinalStatusSchema = z.enum([
  "completed",
  "failed",
  "cancelled",
  "denied",
  "stale",
  "superseded",
]);
export type ConversationActionFinalStatus = z.infer<typeof ConversationActionFinalStatusSchema>;

export const ConversationActionDecisionKindSchema = z.enum(["approve", "deny"]);
export type ConversationActionDecisionKind = z.infer<typeof ConversationActionDecisionKindSchema>;

/** A stable semantic target, never a renderer- or model-supplied host path. */
export const ConversationActionTargetSchema = z
  .object({
    kind: z.string().min(1).max(80),
    id: ConversationActionSemanticIdSchema,
    label: z.string().min(1).max(200).optional(),
  })
  .strict();
export type ConversationActionTarget = z.infer<typeof ConversationActionTargetSchema>;

const ShownLineSchema = z
  .object({ label: z.string().min(1).max(200), detail: z.string().max(4_000).optional() })
  .strict();

export const ArkeAuthoredDiffBodySchema = z
  .object({
    family: z.literal("authored-diff"),
    fields: z
      .array(
        z
          .object({
            label: z.string().min(1).max(200),
            before: z.string().max(20_000).nullable(),
            after: z.string().max(20_000).nullable(),
          })
          .strict(),
      )
      .min(1),
    conflicts: z.array(z.string().min(1).max(1_000)).default([]),
    openChoices: z.array(z.string().min(1).max(1_000)).default([]),
  })
  .strict();

export const ArkeCommandBodySchema = z
  .object({
    family: z.literal("command"),
    commands: z.array(ShownLineSchema).min(1),
    expectedResult: z.string().min(1).max(4_000),
    undoAvailable: z.boolean(),
    pictureStrip: z.array(z.object({ id: z.string().min(1), label: z.string().min(1).max(500), startFrame: z.number().int().nonnegative(), durationFrames: z.number().int().positive() }).strict()).max(10_000).optional(),
  })
  .strict();

export const ArkeDestructiveBodySchema = z
  .object({
    family: z.literal("destructive"),
    removed: z.array(z.string().min(1).max(500)).min(1),
    retained: z.array(z.string().min(1).max(500)).default([]),
    dependentChanges: z.array(z.string().min(1).max(1_000)).default([]),
    blockers: z.array(z.string().min(1).max(1_000)).default([]),
    undoAvailable: z.boolean(),
  })
  .strict();

export const ArkeTakeReviewBodySchema = z
  .object({
    family: z.literal("take-review"),
    mediaKind: z.enum(["image", "video", "audio", "document"]),
    mediaId: ConversationActionSemanticIdSchema,
    destination: z.string().min(1).max(500),
    currentSelection: z.string().max(500).nullable(),
    currentMediaPath: z.string().min(1).max(1_000).optional(),
    reason: z.string().max(2_000).optional(),
    mediaPath: z.string().min(1).max(1_000).optional(),
    posterPath: z.string().min(1).max(1_000).optional(),
    scene: z.string().min(1).max(500).optional(),
    shot: z.string().min(1).max(500).optional(),
    reviewHistory: z.array(z.string().min(1).max(1_000)).max(100).optional(),
    rejectionCitation: z
      .object({
        sheet: z.string().min(1).max(200),
        field: z.string().min(1).max(200),
        note: z.string().min(1).max(1_000).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const WorldMediaPathSchema = z.string().min(1).max(1_000)
  .refine((value) => !value.startsWith("/") && !value.includes("\\") && !value.includes("://") && !/^[a-zA-Z]:/.test(value) && !value.split("/").includes(".."), "expected a world-relative media path");

/**
 * One shot of a clip, as its card shows it before anything is made (SPEC-041 R-75a).
 *
 * A card that showed only the prompt asked for a yes to several thousand words. The owner of a film
 * approved eleven clips that way and found, in the cut, a man checking his watch as he walked up to
 * a woman: the prompt had said so, and nobody reads a prompt for what each person does. Shot by shot
 * with the picture it starts from, the same request is read in seconds.
 *
 * `picture` is there only when that picture is sent with the request; a shot whose frame the route
 * does not carry shows none, because a storyboard of pictures the model never sees is a promise the
 * clip will not keep. The seconds are the clip's own clock, which is where the cuts are asked for.
 */
export const ArkeGenerationShotSchema = z
  .object({
    shotId: ConversationActionSemanticIdSchema,
    number: z.number().int().min(1),
    title: z.string().min(1).max(300),
    startSec: z.number().min(0),
    endSec: z.number().positive(),
    picture: WorldMediaPathSchema.optional(),
    camera: z.string().min(1).max(2_000).optional(),
    action: z.string().min(1).max(8_000).optional(),
    beats: z.array(z.object({ span: z.string().min(1).max(100), text: z.string().min(1).max(2_000) }).strict()).max(40).optional(),
    line: z.object({ speaker: z.string().min(1).max(200).optional(), text: z.string().min(1).max(4_000) }).strict().optional(),
  })
  .strict()
  .refine((shot) => shot.endSec > shot.startSec, "a shot ends after it starts");
export type ArkeGenerationShot = z.infer<typeof ArkeGenerationShotSchema>;
/**
 * A world is raised to this boundary before it holds a card with shot rows. The card's body is
 * strict, so a build from before the rows would not draw the card without them: it would refuse
 * the conversation the card is in.
 */
export const CLIP_STORYBOARD_SCHEMA_VERSION = 156;

export const ArkeGenerationBodySchema = z
  .object({
    family: z.literal("generation"),
    medium: z.enum(["image", "video", "audio", "document", "board"]),
    purpose: z.string().min(1).max(300),
    prompt: z.string().min(1).max(100_000),
    exclusions: z.array(z.string().min(1).max(2_000)).optional(),
    references: z
      .array(z.object({ id: ConversationActionSemanticIdSchema, role: z.string().min(1).max(200) }).strict())
      .default([]),
    provider: z.string().min(1).max(200),
    model: z.string().min(1).max(300),
    options: z.array(z.object({ label: z.string().min(1).max(200), value: z.string().max(20_000) }).strict()).optional(),
    quantity: z.number().int().min(1),
    output: z.string().min(1).max(500),
    dimensions: z.string().min(1).max(200).optional(),
    durationSec: z.number().positive().optional(),
    audioPolicy: z.string().min(1).max(1_000).optional(),
    privacy: z.array(z.string().min(1).max(1_000)).optional(),
    cost: z.string().min(1).max(500),
    quoteDigest: Sha256Schema.optional(),
    quoteExpiresAt: IsoDateTimeSchema.optional(),
    estimatedMicroUsd: z.number().int().min(0).optional(),
    currency: z.literal("USD").optional(),
    enforceableCapMicroUsd: z.number().int().min(0).optional(),
    estimateMayVary: z.boolean().optional(),
    deterministicInputs: z.array(z.string().min(1).max(1_000)).optional(),
    cancellationSupported: z.boolean().optional(),
    /** The clip's shots in the order they play; absent on every card that is not a clip of named shots. */
    storyboard: z.array(ArkeGenerationShotSchema).min(1).max(60).optional(),
  })
  .strict();
export type ArkeGenerationBody = z.infer<typeof ArkeGenerationBodySchema>;

export const ArkeGenerationResultSchema = z
  .object({
    id: ConversationActionSemanticIdSchema,
    medium: z.enum(["image", "video", "audio", "document", "board"]),
    status: z.enum(["completed", "failed", "cancelled", "unattempted"]),
    description: z.string().min(1).max(1_000),
    mediaPath: z.string().min(1).max(1_000)
      .refine((value) => !value.startsWith("/") && !value.includes("\\") && !value.includes("://") && !/^[a-zA-Z]:/.test(value) && !value.split("/").includes(".."), "expected a world-relative media path")
      .optional(),
    posterPath: z.string().min(1).max(1_000)
      .refine((value) => !value.startsWith("/") && !value.includes("\\") && !value.includes("://") && !/^[a-zA-Z]:/.test(value) && !value.split("/").includes(".."), "expected a world-relative poster path")
      .optional(),
    detail: z.string().min(1).max(1_000).optional(),
  })
  .strict();

export const ArkeGenerationReceiptDetailSchema = z
  .object({
    authorized: z.number().int().min(1),
    completed: z.number().int().min(0),
    failed: z.number().int().min(0),
    cancelled: z.number().int().min(0),
    unattempted: z.number().int().min(0),
    actualMicroUsd: z.number().int().min(0).nullable(),
    results: z.array(ArkeGenerationResultSchema).max(100),
  })
  .strict()
  .superRefine((detail, ctx) => {
    if (detail.completed + detail.failed + detail.cancelled + detail.unattempted !== detail.authorized) {
      ctx.addIssue({ code: "custom", message: "generation outcome counts must equal the authorized count" });
    }
    if (detail.results.length !== detail.completed + detail.failed + detail.cancelled) {
      ctx.addIssue({ code: "custom", path: ["results"], message: "generation results must describe every attempted item" });
    }
  });

export const ArkeHostActionBodySchema = z
  .object({
    family: z.literal("host-action"),
    action: z.string().min(1).max(500),
    effect: z.string().min(1).max(2_000),
  })
  .strict();

export const ArkeSettingBodySchema = z
  .object({
    family: z.literal("setting"),
    setting: z.string().min(1).max(300),
    current: z.string().max(4_000).nullable(),
    proposed: z.string().max(4_000).nullable(),
    consequences: z.array(z.string().min(1).max(1_000)).default([]),
  })
  .strict();

/**
 * Installing a managed component, as a paired agent's card states it (SPEC-067 R-30; design turn
 * 290, rules 8 and 9). The rows are what the card does, so it needs no sentence of its own: what
 * the install adds with the dependencies first, the download, the peak on disk, the free space
 * on each volume it lands on, the hardware it needs and what this machine has, and each added
 * component's licence and source. Sizes are megabytes; the screen prints them. `blocked` names
 * the one fact that stops the install, in the words its Approve carries as a title.
 */
export const ArkeSetupBodySchema = z
  .object({
    family: z.literal("setup"),
    componentId: z.string().min(1).max(200),
    adds: z.array(z.object({
      name: z.string().min(1).max(200),
      version: z.string().min(1).max(60).optional(),
      downloadMb: z.number().int().min(0),
      licence: z.string().min(1).max(120),
      source: z.string().min(1).max(200),
    }).strict()).min(1).max(24),
    downloadMb: z.number().int().min(0),
    diskMb: z.number().int().min(0),
    /** One row a volume: `shortMb` above zero is the volume that cannot hold its share. */
    free: z.array(z.object({ volume: z.string().min(1).max(60), freeMb: z.number().int().min(0), shortMb: z.number().int().min(0) }).strict()).max(8),
    needs: z.string().min(1).max(200).nullable(),
    machine: z.string().min(1).max(200).nullable(),
    blocked: z.object({ fact: z.enum(["disk", "hardware"]), reason: z.string().min(1).max(200) }).strict().optional(),
  })
  .strict();
export type ArkeSetupBody = z.infer<typeof ArkeSetupBodySchema>;

/** Closed body families prevent an unknown action from becoming an approvable JSON dump. */
export const ConversationActionBodySchema = z.discriminatedUnion("family", [
  ArkeAuthoredDiffBodySchema,
  ArkeCommandBodySchema,
  ArkeDestructiveBodySchema,
  ArkeTakeReviewBodySchema,
  ArkeGenerationBodySchema,
  ArkeHostActionBodySchema,
  ArkeSettingBodySchema,
  ArkeSetupBodySchema,
]);
export type ConversationActionBody = z.infer<typeof ConversationActionBodySchema>;

export const ConversationActionShownProjectionSchema = z
  .object({
    title: z.string().min(1).max(200),
    consequence: z.string().min(1).max(4_000),
    affectedTargets: z.array(ConversationActionTargetSchema).min(1),
    ripples: z.array(z.string().min(1).max(2_000)).default([]),
    permissionReason: ArkePermissionReasonSchema,
    body: ConversationActionBodySchema,
    productionPreview: ProductionCardPreviewSchema.optional(),
  })
  .strict();
export type ConversationActionShownProjection = z.infer<typeof ConversationActionShownProjectionSchema>;

/** The stable pointer to whichever existing authority owns the payload and execution state. */
export const ConversationActionAuthorityBindingSchema = z
  .object({ kind: ArkeActionAuthoritySchema, id: ConversationActionSemanticIdSchema })
  .strict();
export type ConversationActionAuthorityBinding = z.infer<typeof ConversationActionAuthorityBindingSchema>;

const ConversationActionIntentFields = {
  actionId: ConversationActionIdSchema,
  conversationId: ConversationIdSchema,
  turnId: TurnIdSchema,
  worldId: UlidSchema,
  productionId: SlugSchema.optional(),
  actorId: LocalActorIdSchema,
  scope: ArkeActionScopeSchema,
  actionKind: z.string().min(1).max(120),
  authorityKind: ArkeActionAuthoritySchema,
  cardFamily: ArkeCardFamilySchema,
  targets: z.array(ConversationActionTargetSchema).min(1),
  payloadDigest: Sha256Schema,
  baseObservations: z.array(ArkeReadObservationSchema),
  dependencies: z.array(ConversationActionIdSchema).default([]),
  createdAt: IsoDateTimeSchema,
} as const;

/** Enough durable identity to reconcile preparation without copying an authority's writable payload. */
export const ConversationActionPrepareIntentSchema = z.object(ConversationActionIntentFields).strict();
export type ConversationActionPrepareIntent = z.infer<typeof ConversationActionPrepareIntentSchema>;

export const SHEET_CREATION_CARD_REVIEW_SCHEMA_VERSION = 99;
const SheetCreationProseFieldsSchema = z.array(z.number().int().nonnegative()).min(1);

export const ConversationActionBindingSchema = z
  .object({
    ...ConversationActionIntentFields,
    authority: ConversationActionAuthorityBindingSchema,
    authorityRevision: z.number().int().min(0),
    previewDigest: Sha256Schema,
    shown: ConversationActionShownProjectionSchema,
    sheetCreationProseFields: SheetCreationProseFieldsSchema.optional(),
    approvalBlockedReason: z.string().min(1).max(1_000).optional(),
    status: z.literal("pending"),
    preparedAt: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((binding, ctx) => {
    if (binding.authority.kind !== binding.authorityKind) {
      ctx.addIssue({ code: "custom", path: ["authority", "kind"], message: "authority kind differs from intent" });
    }
    if (binding.shown.body.family !== binding.cardFamily) {
      ctx.addIssue({ code: "custom", path: ["shown", "body", "family"], message: "card body family differs from binding" });
    }
    if (binding.sheetCreationProseFields) {
      const body = binding.shown.body, indices = binding.sheetCreationProseFields;
      if (body.family !== "authored-diff" || body.fields.some(field => field.before !== null) ||
        indices.some(index => index >= body.fields.length) || new Set(indices).size !== indices.length) {
        ctx.addIssue({ code: "custom", path: ["sheetCreationProseFields"], message: "expected unique field indices for a creation review" });
      }
    }
  });
export type ConversationActionBinding = z.infer<typeof ConversationActionBindingSchema>;

export const ConversationActionDecisionSchema = z
  .object({
    requestId: UlidSchema,
    decision: ConversationActionDecisionKindSchema,
    actorId: LocalActorIdSchema,
    expectedConversationSeq: z.number().int().min(0),
    expectedStatus: z.enum(["pending", "stale"]),
    decidedAt: IsoDateTimeSchema,
  })
  .strict();
export type ConversationActionDecision = z.infer<typeof ConversationActionDecisionSchema>;

export const ConversationActionReceiptSchema = z
  .object({
    kind: z.string().min(1).max(100),
    id: ConversationActionSemanticIdSchema,
    summary: z.string().min(1).max(2_000),
    digest: Sha256Schema.optional(),
    generation: ArkeGenerationReceiptDetailSchema.optional(),
  })
  .strict();
export type ConversationActionReceipt = z.infer<typeof ConversationActionReceiptSchema>;

/** Deletion retains the durable pointer, not receipt prose that may name a host path. */
export const ConversationActionTombstoneReceiptSchema = ConversationActionReceiptSchema.omit({ summary: true, generation: true });
export type ConversationActionTombstoneReceipt = z.infer<typeof ConversationActionTombstoneReceiptSchema>;

export const ConversationActionUndoLinkSchema = z
  .object({
    kind: z.string().min(1).max(100),
    id: ConversationActionSemanticIdSchema,
    linkedAt: IsoDateTimeSchema,
  })
  .strict();
export type ConversationActionUndoLink = z.infer<typeof ConversationActionUndoLinkSchema>;

/** The fold overlays append-only lifecycle events on this immutable prepared binding. */
export const ConversationActionRecordSchema = z
  .object({
    ...ConversationActionIntentFields,
    authority: ConversationActionAuthorityBindingSchema,
    authorityRevision: z.number().int().min(0),
    previewDigest: Sha256Schema,
    shown: ConversationActionShownProjectionSchema,
    sheetCreationProseFields: SheetCreationProseFieldsSchema.optional(),
    approvalBlockedReason: z.string().min(1).max(1_000).optional(),
    status: ConversationActionStatusSchema,
    preparedAt: IsoDateTimeSchema,
    decision: ConversationActionDecisionSchema.optional(),
    statusDetail: z.string().max(1_000).optional(),
    receipt: ConversationActionReceiptSchema.optional(),
    supersededBy: ConversationActionIdSchema.optional(),
    undo: ConversationActionUndoLinkSchema.optional(),
  })
  .strict();
export type ConversationActionRecord = z.infer<typeof ConversationActionRecordSchema>;

/** The renderer gets coordinator-derived controls, never authority payload or mutable options. */
export const ConversationCardMediaSchema = z.object({
  kind: z.enum(["image", "video", "audio", "document"]),
  path: ArkeGenerationResultSchema.shape.mediaPath.unwrap(),
  poster: ArkeGenerationResultSchema.shape.posterPath.unwrap().optional(),
  alt: z.string().min(1).max(1_000), role: z.string().min(1).max(200),
}).strict();
/** Presentation bindings to the sealed quote; these never enter the durable decision envelope. */
export const ConversationGenerationWorkSchema = z.object({
  jobKeys: z.array(UlidSchema).min(1).max(100),
  media: z.array(ConversationCardMediaSchema).max(100),
  results: z.array(ArkeGenerationResultSchema).max(100).optional(),
}).strict();
export type ConversationGenerationWork = z.infer<typeof ConversationGenerationWorkSchema>;
export type ConversationCardMedia = z.infer<typeof ConversationCardMediaSchema>;
export const ConversationExportStateSchema = z.object({
  status: z.enum(["running", "done", "failed", "cancelled"]), percent: z.number().min(0).max(100),
  output: ConversationCardMediaSchema.shape.path.refine(path => path.startsWith("exports/"), "expected an export media address").nullable(),
}).strict();
/**
 * A card's `blockedReason` while the cards it depends on are still to finish. A numbered list of
 * cards says which ones instead ("After 1 to 4") and drops this sentence by matching it, so it is
 * shared rather than spelled twice; a card drawn alone has no numbers to give and shows it.
 */
export const CARD_WAITS_ON_EARLIER_CARD = "Waiting for the card before it.";
export const ConversationActionCardSchema = ConversationActionRecordSchema.extend({
  availableDecisions: z.array(ConversationActionDecisionKindSchema),
  blockedReason: z.string().min(1).max(1_000).optional(),
  generationWork: ConversationGenerationWorkSchema.optional(),
  exportState: ConversationExportStateSchema.optional(),
}).strict();
export type ConversationActionCard = z.infer<typeof ConversationActionCardSchema>;

/** Selecting a landed result prepares a review; this gesture never accepts a take. */
export const PrepareConversationTakeReviewSchema = z.object({
  kind: z.literal("conversation-take-review-prepare"), worldId: UlidSchema,
  conversationId: ConversationIdSchema, sourceActionId: ConversationActionIdSchema,
  takeId: ConversationActionSemanticIdSchema, shotId: ConversationActionSemanticIdSchema,
  expectedConversationSeq: z.number().int().nonnegative(), requestId: UlidSchema,
}).strict();
export type PrepareConversationTakeReview = z.infer<typeof PrepareConversationTakeReviewSchema>;
export const ConversationTakeReviewPreparationResultSchema = z.object({
  worldId: UlidSchema, conversationId: ConversationIdSchema, requestId: UlidSchema,
  actionId: ConversationActionIdSchema.optional(), detail: z.string().max(1_000).optional(),
}).strict();

/** The content-minimising world-scoped audit retained after a conversation is deleted. */
export const ConversationActionTombstoneSchema = z
  .object({
    actionId: ConversationActionIdSchema,
    actorId: LocalActorIdSchema,
    actionKind: z.string().min(1).max(120),
    status: ConversationActionFinalStatusSchema,
    decision: ConversationActionDecisionKindSchema.optional(),
    decidedAt: IsoDateTimeSchema.optional(),
    authority: ConversationActionAuthorityBindingSchema,
    payloadDigest: Sha256Schema,
    previewDigest: Sha256Schema,
    receipt: ConversationActionTombstoneReceiptSchema.optional(),
  })
  .strict();
export type ConversationActionTombstone = z.infer<typeof ConversationActionTombstoneSchema>;

/**
 * What a paired agent's grant reaches (SPEC-067 R-25, R-25a, R-25b): authored changes, generation
 * that has nothing to pay, or every card. Which cards each takes is `agentGrantCovers`, in
 * production-card-preview.ts beside Arke's own group rule. Every card is the person's setting's
 * alone (the owner, 2026-12-19: "It's becoming a real pain having to approve cards. I want to get
 * rid of that whole process"): an agent asks for the first two in a standing approval, never for it.
 */
export const AgentGrantScopeSchema = z.enum(["changes", "free-generation", "everything"]);
export type AgentGrantScope = z.infer<typeof AgentGrantScopeSchema>;
/** What an agent may ask for in a standing approval: the two narrow scopes, never every card. */
export const AgentStandingScopeSchema = z.enum(["changes", "free-generation"]);

/** The one renderer frame that may cross the conversation permission boundary. */
export const DecideConversationActionSchema = z
  .object({
    kind: z.literal("conversation-action-decide"),
    worldId: UlidSchema,
    conversationId: ConversationIdSchema,
    actionId: ConversationActionIdSchema,
    expectedConversationSeq: z.number().int().min(0),
    expectedStatus: z.enum(["pending", "stale"]),
    decision: ConversationActionDecisionKindSchema,
    requestId: UlidSchema,
    /** The paired gateway always adds this restriction; only stored action facts decide its scope. */
    hostActions: z.literal("refuse").optional(),
    groupApprovalTurnId: TurnIdSchema.optional(),
    /** A grant is approving this card (SPEC-067 R-25): a restriction as the two above are, checked against the card the lifecycle folds itself. */
    agentGrant: AgentGrantScopeSchema.optional(),
    /** Arke's own rule is applying this card with nobody asked (SPEC-041 R-17a): a restriction as the others are, checked against the card the lifecycle folds itself. */
    ownRule: z.literal(true).optional(),
  })
  .strict();
export type DecideConversationAction = z.infer<typeof DecideConversationActionSchema>;

export const ConversationActionDecisionRefusalSchema = z.enum([
  "host-only",
  "wrong-world",
  "unknown-conversation",
  "wrong-conversation",
  "unknown-action",
  "sequence-mismatch",
  "status-mismatch",
  "actor-mismatch",
  "dependency-blocked",
  "stale",
  "adapter-unavailable",
  "request-conflict",
  "authority-mismatch",
  "validation-refused",
]);
export type ConversationActionDecisionRefusal = z.infer<typeof ConversationActionDecisionRefusalSchema>;

export const ConversationActionDecisionResultSchema = z
  .object({
    worldId: UlidSchema,
    conversationId: ConversationIdSchema,
    actionId: ConversationActionIdSchema,
    requestId: UlidSchema,
    disposition: z.enum(["recorded", "refused"]),
    decision: ConversationActionDecisionKindSchema.optional(),
    status: ConversationActionStatusSchema.optional(),
    reason: ConversationActionDecisionRefusalSchema.optional(),
    detail: z.string().min(1).max(1_000).optional(),
    deduplicated: z.boolean().default(false),
  })
  .strict();
export type ConversationActionDecisionResult = z.infer<typeof ConversationActionDecisionResultSchema>;
