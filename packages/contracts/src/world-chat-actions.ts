import { ScorePatchSchema } from "./score-record.js";
import { PlacePlanChangeSchema } from "./place-plan.js";
import { TraversalEvidenceSchema, UnavailableChoiceSchema } from "./routing.js";
import { StoryFactSchema, StoryPredicateSchema, StoryEffectSchema, StoryPresentationSchema, StoryEndingSchema } from "./story-state-schema.js";
import { z } from "zod";
import { AudioStudioProposalInputSchema } from "./audio-arrangement-schema.js";
import { DraftScriptBlockSchema } from "./audio-drama.js";
import { COMIC_LIMITS, ComicChapterPlanSchema, ComicModeSchema, ComicScriptReadSchema, DraftComicPageSchema } from "./graphic-novel.js";
import { PropAuthoringChangeSchema, PropIdSchema, PropStateIdSchema } from "./prop.js";
export { ProductionCreationPlanSchema, type ProductionCreationPlan } from "./production-creation.js";
import { ProductionCreationPlanSchema, type ProductionCreationPlan } from "./production-creation.js";
import { ProductionLookInputSchema } from "./production-look.js";
import { ArkeReadObservationSchema, ConversationActionSemanticIdSchema, type ArkeReadObservation } from "./arke-actions.js";
import { AudioPolicySchema, FailureModesSchema, KeyArtIntentSchema } from "./art-direction.js";
import { BenchModeSchema, BenchParamsSchema } from "./bench.js";
import { MusicSequenceSchema, MusicTrackEditSchema } from "./music.js";
import { BibleEditSchema } from "./bible.js";
import { DialogueTimingIntentSchema, ExportPresetSchema } from "./cut.js";
import { CutRangeSchema } from "./cut-range.js";
import { JoinVerdictInputSchema, MAX_JOIN_VERDICTS } from "./join-verdicts.js";
import { MAX_TAKE_LOOKS, TakeLookInputSchema, TakeLookKeySchema, TakeLookPhotosSchema } from "./take-looks.js";
import { FitsInMbSchema } from "./send-copy.js";
import { CadencePlanObjectSchema } from "./cadence.js";
import { PerformanceIdSchema } from "./performance.js";
import { DeliverySchema } from "./voice.js";
import { VoiceSampleSourceSchema } from "./voice-sample.js";
import { ModelEditorRequestSchema, ModelSceneEditSchema, type ModelEditorRequest, type ModelEditorRequestInput } from "./editor-request.js";
import { ModelEffectProposalSchema, EffectArrangementScopeSchema, EffectVersionRefSchema } from "./editor-effect-proposal.js";
import { ModelTransitionProposalSchema } from "./editor-transition-proposal.js";
import { ModelPictureProposalSchema } from "./editor-picture-proposal.js";
import {
  ArtifactIdSchema,
  CandidateIdSchema,
  CanonIdSchema,
  CheckReceiptIdSchema,
  ChatAttachmentIdSchema,
  ConversationActionIdSchema,
  EpisodeIdSchema,
  FrameRunIdSchema,
  SceneIdSchema,
  SessionIdSchema,
  SlugSchema,
  ShotIdSchema,
  TakeIdSchema,
  UlidSchema,
} from "./ids.js";
import { STAGED_REFERENCE_KEY } from "./planning.js";
import { CompilationFormatSchema, ReferenceAngleSchema, ViewReferencesSchema } from "./reference.js";
import { CapabilitySchema } from "./provider.js";
import { ScriptBlockSchema, ShotFramingSchema } from "./scene.js";
import { SceneCommandSchema } from "./scene-operations.js";
import { SceneRecordSchema, type SceneRecord } from "./scene-flow.js";
import { AudioSpineCommandSchema } from "./spine.js";
import { LanguageTagSchema, SidecarFormatSchema, SubtitleOutputModeSchema } from "./subtitles.js";
import { TimelineClipIdSchema, TimelineTrackIdSchema } from "./timeline.js";
import { MAX_MUSIC_TRACKS } from "./world-package.js";
import {
  CHARACTER_ROLE_MAX,
  FrameRateSchema,
  ProductionMediumSchema,
  SheetKindSchema,
  SheetStatusSchema,
  WorldAuthoredFieldChangesSchema,
  ChapterImpliesWriteSchema,
  ChapterVoicePinSchema,
} from "./world.js";

const CandidateRevisionSchema = z
  .object({ candidateId: CandidateIdSchema, revision: z.number().int().min(1) })
  .strict();

const CompleteReadIdsSchema = z.array(CheckReceiptIdSchema).min(1).max(8);
export const TurnActionRefSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION = 57;
export const PRODUCTION_TIMELINE_CHAT_SCHEMA_VERSION = 58;
export const ProductionTimelineOperationSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("assemble"), sceneIds: z.array(SceneIdSchema).min(1).max(40) }).strict(),
  z.object({ operation: z.literal("overlay-place"), artifactId: ArtifactIdSchema, trackId: TimelineTrackIdSchema,
    startFrame: z.number().int().nonnegative(), durationFrames: z.number().int().positive(), sourceInFrames: z.number().int().nonnegative().default(0) }).strict(),
  z.object({ operation: z.literal("overlay-move"), clipId: TimelineClipIdSchema, startFrame: z.number().int().nonnegative() }).strict(),
  z.object({ operation: z.literal("overlay-split-audio"), clipId: TimelineClipIdSchema }).strict(),
  z.object({ operation: z.literal("overlay-rejoin-audio"), clipId: TimelineClipIdSchema, audioClipId: TimelineClipIdSchema }).strict(),
  z.object({ operation: z.literal("overlay-remove"), clipId: TimelineClipIdSchema }).strict(),
  z.object({ operation: z.literal("transcribe"), trackId: TimelineTrackIdSchema, language: LanguageTagSchema }).strict(),
  z.object({ operation: z.literal("undo") }).strict(),
  z.object({ operation: z.literal("redo") }).strict(),
]);
export const ProductionTimelineModelActionSchema = z.object({ kind: z.literal("production-timeline-operation"),
  productionId: SlugSchema, request: ProductionTimelineOperationSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const ActionSequencingShape = { ref: TurnActionRefSchema.optional(), after: z.array(TurnActionRefSchema).max(24).optional() };
export const CHAT_SEQUENCING_SCHEMA_VERSION = 55;
const SemanticIdsSchema = z.array(ConversationActionSemanticIdSchema).max(40);
const StagedReferenceKeySchema = z.string().min(1).max(120).regex(STAGED_REFERENCE_KEY);
const SheetSectionChangeSchema = z
  .object({ heading: z.string().min(1).max(120), body: z.string() })
  .strict();
const SettledCanonTypeSchema = z.enum(["rule", "lore", "location", "faction", "timeline", "tone"]);

const CanonChangeSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("create"),
      entryType: SettledCanonTypeSchema,
      title: z.string().min(1).max(160),
      statement: z.string().trim().min(1),
      links: z.array(z.union([CanonIdSchema, SlugSchema])).default([]),
    })
    .strict(),
  z
    .object({
      operation: z.literal("amend"),
      entryId: CanonIdSchema,
      changes: z
        .object({
          entryType: SettledCanonTypeSchema.optional(),
          title: z.string().min(1).max(160).optional(),
          statement: z.string().trim().min(1).optional(),
          links: z.array(z.union([CanonIdSchema, SlugSchema])).optional(),
        })
        .strict()
        .refine((changes) => Object.keys(changes).length > 0, "a Canon amendment must change at least one field"),
    })
    .strict(),
  z
    .object({
      operation: z.literal("open-thread"),
      title: z.string().min(1).max(160),
      question: z.string().trim().min(1),
      consideredEntryIds: z.array(CanonIdSchema).default([]),
    })
    .strict(),
  z
    .object({
      operation: z.literal("settle-thread"),
      entryId: CanonIdSchema,
      resolvedType: SettledCanonTypeSchema,
      statement: z.string().trim().min(1),
    })
    .strict(),
  z
    .object({
      operation: z.literal("set-status"),
      entryId: CanonIdSchema,
      change: z.discriminatedUnion("status", [
        z.object({ status: z.literal("open") }).strict(),
        z.object({ status: z.literal("settled"), resolvedType: SettledCanonTypeSchema }).strict(),
      ]),
    })
    .strict(),
  z
    .object({
      operation: z.literal("set-considered-entries"),
      entryId: CanonIdSchema,
      consideredEntryIds: z.array(CanonIdSchema),
    })
    .strict(),
]);

const SheetAuthoredChangesSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    role: z.string().max(CHARACTER_ROLE_MAX).nullable().optional(),
    billing: z.string().max(80).nullable().optional(),
    region: z.string().max(120).nullable().optional(),
    canonRules: z.array(CanonIdSchema).optional(),
    links: z.array(SlugSchema).optional(),
    sections: z.array(SheetSectionChangeSchema).optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, "a sheet edit must change at least one field");

const SheetChangeSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("create"),
      sheetType: SheetKindSchema,
      name: z.string().trim().min(1).max(120),
      role: z.string().max(CHARACTER_ROLE_MAX).optional(),
      billing: z.string().max(80).optional(),
      region: z.string().max(120).optional(),
      canonRules: z.array(CanonIdSchema).default([]),
      links: z.array(SlugSchema).default([]),
      sections: z.array(SheetSectionChangeSchema),
      /** A Production Chat guest remains a world sheet owned by that production. */
      productionId: SlugSchema.optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal("edit"),
      sheetType: SheetKindSchema,
      sheetId: SlugSchema,
      changes: SheetAuthoredChangesSchema,
    })
    .strict(),
  z
    .object({
      operation: z.literal("relationship"),
      from: z.object({ sheetType: SheetKindSchema, sheetId: SlugSchema }).strict(),
      to: z.union([
        z.object({ kind: z.literal("sheet"), sheetId: SlugSchema }).strict(),
        z.object({ kind: z.literal("canon"), entryId: CanonIdSchema }).strict(),
      ]),
      linkAction: z.enum(["add", "remove"]),
      proseEdits: z
        .array(
          z
            .object({
              sheetType: SheetKindSchema,
              sheetId: SlugSchema,
              sectionHeading: z.string().min(1).max(120),
              body: z.string(),
            })
            .strict(),
        )
        .default([]),
    })
    .strict(),
  z
    .object({
      operation: z.literal("rename"),
      sheetType: SheetKindSchema,
      sheetId: SlugSchema,
      name: z.string().trim().min(1).max(120),
    })
    .strict(),
  z
    .object({
      operation: z.literal("set-status"),
      sheetType: SheetKindSchema,
      sheetId: SlugSchema,
      status: SheetStatusSchema,
    })
    .strict(),
  z
    .object({
      operation: z.literal("duplicate"),
      sheetType: SheetKindSchema,
      sheetId: SlugSchema,
      newName: z.string().trim().min(1).max(120),
    })
    .strict(),
  z
    .object({
      operation: z.literal("promote-guest"),
      sheetType: SheetKindSchema,
      sheetId: SlugSchema,
    })
    .strict(),
]);

const ArtDirectionChangesSchema = z
  .object({
    description: z.string().trim().min(1).optional(),
    masterLook: z.enum(["keep", "clear"]).optional(),
    audio: AudioPolicySchema.optional(),
    failureModes: FailureModesSchema.optional(),
    keyArtIntent: KeyArtIntentSchema
      .refine(
        (intent) => Boolean(intent.prompt || intent.subject || intent.moment),
        "key-art intent must contain a prompt, subject or moment",
      )
      .nullable()
      .optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, "an art-direction action must change at least one field");

const ArtifactMetadataChangeSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("add-links"),
      artifactId: ArtifactIdSchema,
      links: SemanticIdsSchema.min(1),
    })
    .strict(),
  z
    .object({
      operation: z.literal("set-owner"),
      artifactId: ArtifactIdSchema,
      productionId: SlugSchema.nullable(),
    })
    .strict(),
]);

const ReferenceImportSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("location-view-candidate"), sheetId: SlugSchema }).strict(),
  z.object({ operation: z.literal("main-photo-candidate"), sheetId: SlugSchema }).strict(),
  z.object({ operation: z.literal("main-photo"), sheetId: SlugSchema }).strict(),
  z.object({ operation: z.literal("character-sheet"), sheetId: SlugSchema }).strict(),
]);

const ReferenceResultUseSchema = z.discriminatedUnion("operation", [
  z
    .object({
      operation: z.literal("choose-anchor"),
      sheetId: SlugSchema,
      selection: z.discriminatedUnion("source", [
        z.object({ source: z.literal("take"), takeId: TakeIdSchema }).strict(),
        z.object({ source: z.literal("candidate"), candidateIndex: z.number().int().min(1) }).strict(),
      ]),
    })
    .strict(),
  z
    .object({
      operation: z.literal("accept-location-view"),
      sheetId: SlugSchema,
      selection: z.discriminatedUnion("source", [
        z.object({ source: z.literal("take"), takeId: TakeIdSchema }).strict(),
        z.object({ source: z.literal("candidate"), candidateIndex: z.number().int().min(1) }).strict(),
      ]),
      name: z.string().trim().min(1).max(80),
      establishing: z.boolean().optional(),
      replaceExistingName: z.boolean().optional(),
    })
    .strict(),
  z.object({ operation: z.literal("accept-character-sheet"), sheetId: SlugSchema, takeId: TakeIdSchema }).strict(),
  z.object({ operation: z.literal("accept-character-look"), sheetId: SlugSchema, takeId: TakeIdSchema }).strict(),
]);

const ReferenceChangeSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("promote-look"), sheetId: SlugSchema, lookId: ConversationActionSemanticIdSchema }).strict(),
  z
    .object({
      operation: z.literal("attach-look"),
      sheetId: SlugSchema,
      lookId: ConversationActionSemanticIdSchema,
      scope: z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("production"), productionId: SlugSchema }).strict(),
          z.object({ kind: z.literal("scene"), productionId: SlugSchema, sceneId: ConversationActionSemanticIdSchema }).strict(),
        ])
        .nullable(),
    })
    .strict(),
  z
    .object({
      operation: z.literal("designate-compilation"),
      sheetId: SlugSchema,
      compilation: z.object({ format: CompilationFormatSchema, compiledAt: z.string().datetime() }).strict(),
    })
    .strict(),
]);

const ReferenceGenerationSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("establish-look"), sheetId: SlugSchema, count: z.number().int().min(1).max(8) }).strict(),
  z
    .object({
      operation: z.literal("location-view"),
      sheetId: SlugSchema,
      name: z.string().trim().min(1).max(80),
      prompt: z.string().trim().max(2_000).optional(),
      count: z.number().int().min(1).max(8),
      establishing: z.boolean().optional(),
      /**
       * Pictures the view is drawn from besides the place's own, each with what it gives (issue
       * 3456): another place's view, a prop, a person. A card that carries them raises the world
       * to `VIEW_REFERENCES_SCHEMA_VERSION`; one without is the card it always was.
       */
      references: ViewReferencesSchema.optional(),
    })
    .strict(),
  z
    .object({
      operation: z.literal("main-photo"),
      sheetId: SlugSchema,
      prompt: z.string().trim().min(1).max(2_000),
      count: z.number().int().min(1).max(8),
      identityReferenceIds: SemanticIdsSchema.max(4),
    })
    .strict(),
  z.object({ operation: z.literal("character-sheet"), sheetId: SlugSchema, styleOverride: z.string().trim().min(1).max(4_000).optional() }).strict(),
  z
    .object({
      operation: z.literal("character-looks"),
      sheetId: SlugSchema,
      lookKind: z.enum(["costume", "pose-expression", "condition-age"]),
      mode: z.enum(["stay-close", "push-it"]),
      prompt: z.string().trim().min(1).max(2_000),
      count: z.number().int().min(1).max(8),
      /**
       * Pictures the look is drawn from after the main photo and the body reference, each with
       * what it gives (issue 3464): a coat worn in another look, a prop, a place. A card that
       * carries them raises the world to `LOOK_REFERENCES_SCHEMA_VERSION`; one without is the card
       * it always was.
       */
      references: ViewReferencesSchema.optional(),
    })
    .strict(),
  z.object({ operation: z.literal("missing-tiles"), sheetId: SlugSchema, group: z.enum(["head", "body"]) }).strict(),
  z.object({ operation: z.literal("regenerate-tile"), sheetId: SlugSchema, angle: ReferenceAngleSchema }).strict(),
]);

const VoiceSelectionSchema = z
  .object({
    provider: ConversationActionSemanticIdSchema,
    model: ConversationActionSemanticIdSchema,
    voiceId: ConversationActionSemanticIdSchema,
    label: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

const VoiceClipReviewActionSchema = z
  .object({
    kind: z.literal("voice-clip-review"),
    productionId: SlugSchema,
    takeId: TakeIdSchema,
    review: z.discriminatedUnion("decision", [
      z.object({ decision: z.literal("accept"), shotId: ShotIdSchema }).strict(),
      z
        .object({
          decision: z.literal("reject"),
          shotId: ShotIdSchema.optional(),
          citation: z
            .object({ sheet: SlugSchema, field: z.string().trim().min(1).max(200), note: z.string().trim().min(1).max(1_000).optional() })
            .strict(),
        })
        .strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ReferenceImportActionSchema = z
  .object({ kind: z.literal("reference-import"), change: ReferenceImportSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ReferenceResultUseActionSchema = z
  .object({ kind: z.literal("reference-result-use"), change: ReferenceResultUseSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ReferenceReviewActionSchema = z
  .object({
    kind: z.literal("reference-review"),
    takeId: TakeIdSchema,
    decision: z.literal("reject"),
    field: z.string().trim().min(1).max(200),
    note: z.string().trim().min(1).max(1_000).optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ReferenceChangeActionSchema = z
  .object({ kind: z.literal("reference-change"), change: ReferenceChangeSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ReferenceTileLockActionSchema = z
  .object({
    kind: z.literal("reference-tile-lock"),
    sheetId: SlugSchema,
    angle: ReferenceAngleSchema,
    name: z.string().trim().min(1).max(120).optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ReferenceCompileActionSchema = z
  .object({ kind: z.literal("reference-compile"), sheetId: SlugSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ReferenceStyleActionSchema = z
  .object({ kind: z.literal("reference-style"), sheetId: SlugSchema, style: z.string().trim().min(1).max(500).nullable(), checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ReferenceGenerationActionSchema = z
  .object({ kind: z.literal("reference-generation"), request: ReferenceGenerationSchema, modelId: z.string().min(1).max(300).optional(), checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ImageGenerationActionSchema = z.object({
  kind: z.literal("image-generation"),
  modelId: z.string().min(1).max(300).optional(),
  request: z.discriminatedUnion("operation", [
    z.object({ operation: z.literal("world-image"), prompt: z.string().trim().min(1).max(20_000).optional(), count: z.number().int().min(1).max(8) }).strict(),
    z.object({ operation: z.literal("master-look"), prompt: z.string().trim().min(1).max(20_000).optional(), count: z.number().int().min(1).max(8), aspect: z.string().min(1).max(20).optional() }).strict(),
    z.object({ operation: z.literal("prop-state"), propId: PropIdSchema, stateId: PropStateIdSchema, prompt: z.string().trim().min(1).max(2_000), count: z.number().int().min(1).max(8) }).strict(),
  ]),
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const BuildItemRunActionSchema = z.object({
  kind: z.literal("build-item-run"), itemKey: z.string().min(1).max(300), checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ReferenceImageTargetSchema = z.discriminatedUnion("surface", [
  z.object({ surface: z.literal("world-image") }).strict(),
  z.object({ surface: z.literal("master-look") }).strict(),
  z.object({ surface: z.literal("staged-reference"), key: StagedReferenceKeySchema }).strict(),
]);
const ReferenceImageImportActionSchema = z
  .object({ kind: z.literal("reference-image-import"), target: ReferenceImageTargetSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ReferenceWorldImageResultUseActionSchema = z
  .object({
    kind: z.literal("reference-world-image-result-use"),
    candidateIndex: z.number().int().min(1).optional(),
    benchTake: z.object({ sessionId: SessionIdSchema, takeId: TakeIdSchema }).strict().optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ReferenceMasterLookResultUseActionSchema = z
  .object({
    kind: z.literal("reference-master-look-result-use"),
    candidateIndex: z.number().int().min(1).optional(),
    benchTake: z.object({ sessionId: SessionIdSchema, takeId: TakeIdSchema }).strict().optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ReferenceImageDiscardActionSchema = z
  .object({ kind: z.literal("reference-image-discard"), target: ReferenceImageTargetSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();

const WorldMetadataModelActionSchema = z.object({ kind: z.literal("world-metadata"), changes: WorldAuthoredFieldChangesSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const CanonModelActionSchema = z.object({ kind: z.literal("canon"), change: CanonChangeSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const CanonRetireModelActionSchema = z.object({ kind: z.literal("canon-retire"), entryId: CanonIdSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const CanonRestoreModelActionSchema = z.object({ kind: z.literal("canon-restore"), entryId: CanonIdSchema, version: z.number().int().min(1), checkReceiptIds: CompleteReadIdsSchema }).strict();
const SheetModelActionSchema = z.object({ kind: z.literal("sheet"), change: SheetChangeSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const SheetRetireModelActionSchema = z.object({ kind: z.literal("sheet-retire"), sheetType: SheetKindSchema, sheetId: SlugSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const SheetRestoreModelActionSchema = z.object({ kind: z.literal("sheet-restore"), sheetType: SheetKindSchema, sheetId: SlugSchema, version: z.number().int().min(1), checkReceiptIds: CompleteReadIdsSchema }).strict();
const ArtDirectionModelActionSchema = z.object({ kind: z.literal("art-direction"), changes: ArtDirectionChangesSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const ArtDirectionRestoreModelActionSchema = z.object({ kind: z.literal("art-direction-restore"), version: z.number().int().min(1), checkReceiptIds: CompleteReadIdsSchema }).strict();

const SeasonDefaultsSchema = z
  .object({
    episodeCount: z.number().int().min(1).optional(),
    episodeSecondsMin: z.number().positive().optional(),
    episodeSecondsMax: z.number().positive().optional(),
    hookWindowSec: z.number().positive().optional(),
    episodeEnding: z.string().min(1).optional(),
    exportPreset: z.string().min(1).optional(),
  })
  .strict();

const SeasonArcSchema = z
  .object({
    id: SlugSchema,
    title: z.string().trim().min(1).max(200),
    note: z.string().max(1_000).optional(),
    setup: EpisodeIdSchema.optional(),
    turn: EpisodeIdSchema.optional(),
    payoff: EpisodeIdSchema.optional(),
  })
  .strict();

const EpisodePromiseSchema = z
  .object({
    opens: z.string().max(1_000).optional(),
    turn: z.string().max(1_000).optional(),
    closes: z.string().max(1_000).optional(),
  })
  .strict();

const EpisodeLinkedSchema = z
  .object({ closesInto: EpisodeIdSchema.optional(), opensFrom: EpisodeIdSchema.optional() })
  .strict();

const EpisodeReleaseSchema = z
  .object({
    title: z.string().optional(),
    description: z.string().optional(),
    thumbnailTakeId: TakeIdSchema.optional(),
    tags: z.array(z.string().min(1)).optional(),
    recap: z.string().optional(),
    teaser: z.string().optional(),
    crops: z.array(z.object({ label: z.string().min(1), aspect: z.string().min(1) }).strict()).optional(),
    metadata: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const SceneInheritsSchema = z
  .object({
    location: SlugSchema.optional(),
    timeOfDay: z.string().optional(),
    tone: z.string().optional(),
  })
  .strict();

/*
 * A scene edit's inherited context, per field (issue 3153). Asked to clear four scenes' places,
 * Arke sent `location: ""` twice and both turns failed on the slug: the edit had no way to say
 * none. Null clears one field and an absent field keeps its value, as `edit-scene` does.
 */
const SceneInheritsEditSchema = z
  .object({
    location: SlugSchema.nullable().optional().describe("A location sheet id, or null to leave the scene with no location."),
    timeOfDay: z.string().nullable().optional(),
    tone: z.string().nullable().optional(),
  })
  .strict()
  .describe("Per field: a field left out keeps its value; null clears it.");

const ScriptBlocksSchema = z.array(ScriptBlockSchema).max(200).superRefine((blocks, context) => {
  const seen = new Set<string>();
  for (const [index, block] of blocks.entries()) {
    if (seen.has(block.id)) {
      context.addIssue({ code: "custom", path: [index, "id"], message: "script block ids must be unique" });
    }
    seen.add(block.id);
  }
});

const ProductionCreateModelActionSchema = z
  .object({
    kind: z.literal("production-create"),
    production: z
      .object({
        title: z.string().trim().min(1).max(200),
        medium: ProductionMediumSchema,
        productionKind: z.string().trim().min(1).max(120).optional(),
        seriesTitle: z.string().trim().min(1).max(200).optional(),
        aspect: z.string().trim().min(1).max(20).optional(),
        frameRate: FrameRateSchema.optional(),
        defaults: SeasonDefaultsSchema.optional(),
        logline: z.string().trim().min(1).max(1_000).optional(),
        /** The production a music Soundtrack is for (SPEC-060 R-3); music only, and a soundtrack needs one. */
        soundtrackFor: SlugSchema.optional(),
      })
      .strict(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionMetadataChangesSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    medium: ProductionMediumSchema.optional(),
    productionKind: z.string().trim().min(1).max(120).nullable().optional(),
    seriesId: SlugSchema.nullable().optional(),
    status: z.string().trim().min(1).max(120).optional(),
    aspect: z.string().trim().min(1).max(20).optional(),
    frameRate: FrameRateSchema.optional(),
    /** Issue 3185: whether clips open on frames or are made from the cast and place pictures. */
    clipsFrom: z.enum(["frames", "references"]).optional(),
    /** Design turn 287: the production's look, whole; null clears it. */
    look: ProductionLookInputSchema.nullable().optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, "a production metadata action must change at least one field");

const ProductionMetadataModelActionSchema = z
  .object({
    kind: z.literal("production-metadata"),
    productionId: SlugSchema,
    changes: ProductionMetadataChangesSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionModelModelActionSchema = z
  .object({
    kind: z.literal("production-model"),
    productionId: SlugSchema,
    capability: CapabilitySchema,
    modelId: z.string().min(1).nullable(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

// A music production's track (SPEC-060 R-10 – R-13, design turn 238i – 238k): choose one of its
// finished takes, set its trim, fades and sections, or set the album's joins and loudness. Each is
// the page's own write of music.json; the takes themselves are never changed.
// `baseHash` is get_production's `music.baseHash`: a card is stale once the album it read has
// changed, so it never writes over a newer edit.
const MusicBaseHashSchema = z.string().min(1).max(200);
const MusicTrackChooseModelActionSchema = z.object({
  kind: z.literal("music-track-choose"), productionId: SlugSchema, trackId: SlugSchema,
  sessionId: SessionIdSchema, takeId: TakeIdSchema, baseHash: MusicBaseHashSchema, checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const MusicTrackEditModelActionSchema = z.object({
  kind: z.literal("music-track-edit"), productionId: SlugSchema, trackId: SlugSchema,
  ...MusicTrackEditSchema.shape, baseHash: MusicBaseHashSchema, checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const MusicSequenceModelActionSchema = z.object({
  kind: z.literal("music-sequence-set"), productionId: SlugSchema,
  ...MusicSequenceSchema.shape, baseHash: MusicBaseHashSchema, checkReceiptIds: CompleteReadIdsSchema,
}).strict();

const ProductionSeriesModelActionSchema = z
  .object({
    kind: z.literal("production-series"),
    productionId: SlugSchema,
    change: z.discriminatedUnion("operation", [
      z
        .object({
          operation: z.literal("create"),
          title: z.string().trim().min(1).max(200),
          engine: z.string().trim().min(1).max(4_000).optional(),
          continuity: z.string().trim().min(1).max(4_000).optional(),
          seasons: z.array(SlugSchema).default([]),
        })
        .strict(),
      z
        .object({
          operation: z.literal("edit"),
          seriesId: SlugSchema,
          changes: z
            .object({
              title: z.string().trim().min(1).max(200).optional(),
              engine: z.string().trim().min(1).max(4_000).nullable().optional(),
              continuity: z.string().trim().min(1).max(4_000).nullable().optional(),
              seasons: z.array(SlugSchema).optional(),
            })
            .strict()
            .refine((changes) => Object.keys(changes).length > 0, "a Series edit must change at least one field"),
        })
        .strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionOverviewModelActionSchema = z
  .object({
    kind: z.literal("production-overview"),
    productionId: SlugSchema,
    changes: z
      .object({
        question: z.string().trim().min(1).max(2_000).nullable().optional(),
        ending: z.string().trim().min(1).max(2_000).nullable().optional(),
        logline: z.string().min(1).max(1_000).nullable().optional(),
        spine: z.string().min(1).max(4_000).nullable().optional(),
        acts: z.array(z.object({ title: z.string().min(1).max(200), summary: z.string().max(2_000).optional() }).strict()).max(20).nullable().optional(),
        targetLength: z.string().min(1).max(120).nullable().optional(),
      })
      .strict()
      .refine((changes) => Object.keys(changes).length > 0, "an overview action must change at least one field"),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionSeasonModelActionSchema = z
  .object({
    kind: z.literal("production-season"),
    productionId: SlugSchema,
    changes: z
      .object({
        question: z.string().min(1).max(1_000).nullable().optional(),
        ending: z.string().min(1).max(2_000).nullable().optional(),
        direction: z.string().min(1).max(4_000).nullable().optional(),
        arcs: z.array(SeasonArcSchema).max(40).nullable().optional(),
        defaults: SeasonDefaultsSchema.nullable().optional(),
      })
      .strict()
      .refine((changes) => Object.keys(changes).length > 0, "a season action must change at least one field"),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionEpisodeModelActionSchema = z
  .object({
    kind: z.literal("production-episode"),
    productionId: SlugSchema,
    change: z.discriminatedUnion("operation", [
      z
        .object({
          operation: z.literal("create"),
          title: z.string().trim().min(1).max(200),
          order: z.number().int().min(1).optional(),
          promise: EpisodePromiseSchema.optional(),
          scenes: z.array(SceneIdSchema).default([]),
          linked: EpisodeLinkedSchema.optional(),
          release: EpisodeReleaseSchema.optional(),
        })
        .strict(),
      z
        .object({
          operation: z.literal("edit"),
          episodeId: EpisodeIdSchema,
          changes: z
            .object({
              title: z.string().trim().min(1).max(200).optional(),
              order: z.number().int().min(1).optional(),
              promise: EpisodePromiseSchema.nullable().optional(),
              scenes: z.array(SceneIdSchema).optional(),
              linked: EpisodeLinkedSchema.nullable().optional(),
              release: EpisodeReleaseSchema.nullable().optional(),
            })
            .strict()
            .refine((changes) => Object.keys(changes).length > 0, "an episode edit must change at least one field"),
        })
        .strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ChapterDrawsSchema = z
  .object({ sheets: z.array(SlugSchema), canon: z.array(CanonIdSchema) })
  .strict();

const ProductionChapterModelActionSchema = z
  .object({
    kind: z.literal("production-chapter"),
    productionId: SlugSchema,
    change: z.discriminatedUnion("operation", [
      z.object({
        operation: z.literal("outline"),
        chapters: z.array(z.object({
          title: z.string().trim().min(1).max(200),
          synopsis: z.string().trim().min(1).max(600),
          viewpointCharacter: z.string().trim().max(200).optional().describe("Character sheet id from the current cast (lowercase kebab-case), or an unambiguous character name. Omit when unknown; close third is prose style, not a character."),
          when: z.string().trim().max(80).optional(),
        }).strict()).min(1).max(100),
      }).strict().describe("Append a planned outline as one proposal: chapters in order, with synopses and no prose. Existing chapters are kept. Readers decide in the first two chapters whether to go on: plan the book's central question into chapters 1 and 2, happening in the present, and end each on a turn."),
      z
        .object({
          operation: z.literal("create"),
          title: z.string().trim().min(1).max(200),
          order: z.number().int().min(1),
          body: z.string(),
          status: z.string().trim().min(1).max(120).default("planned"),
          draws: ChapterDrawsSchema.optional(),
          synopsis: z.string().trim().max(600).optional().describe("What this chapter is for, in a line or two; it steers the draft and the accepted draft keeps it."),
          viewpointCharacter: z.string().trim().max(200).optional().describe("Character sheet id from the current cast (lowercase kebab-case), or an unambiguous character name. Omit when unknown. Narrative style such as close third belongs in production-prose-style.pov."),
          when: z.string().trim().max(80).optional().describe("Story-time, in the story's own words."),
          implies: ChapterImpliesWriteSchema.optional().describe(
            "Facts about the world this prose implies but the world does not yet hold, each a kind and one sentence. They are listed on the chapter for the author to propose separately; this action never writes them into the world.",
          ),
        })
        .strict(),
      z
        .object({
          operation: z.literal("edit"),
          chapterId: SlugSchema,
          changes: z
            .object({
              title: z.string().trim().min(1).max(200).optional(),
              status: z.string().trim().min(1).max(120).optional(),
              body: z.string().optional(),
              draws: ChapterDrawsSchema.nullable().optional(),
              synopsis: z.string().trim().max(600).nullable().optional(),
              viewpointCharacter: z.string().trim().max(200).nullable().optional().describe("Character sheet id or unambiguous name; null clears the viewpoint character. Narrative style belongs in production-prose-style.pov."),
              when: z.string().trim().max(80).nullable().optional(),
              implies: ChapterImpliesWriteSchema.nullable().optional().describe(
                "Facts about the world this prose implies but the world does not yet hold; listed on the chapter for the author to propose, never written into the world by this action.",
              ),
              /*
               * A revision is a passage, never a chapter (turn 128): one span quoted exactly
               * from the live body and the words that replace it. The coordinator applies it
               * when the draft is staged and refuses by name unless `find` occurs exactly once,
               * so the staged file is the whole chapter with one span changed and the card says so.
               */
              passage: z
                .object({
                  find: z.string().min(1).max(1_200).describe("The passage to replace, quoted exactly as the chapter holds it."),
                  with: z.string().max(2_400).describe("The words that take its place; empty removes the passage."),
                  paragraph: z.number().int().min(1).optional().describe(
                    "The paragraph the passage is in, counted from 1 by blank lines, when the ask named it (About this passage in chapter 07, paragraph 3). The passage is looked for there and only there. Without it the passage must occur exactly once in the chapter.",
                  ),
                })
                .strict()
                .optional()
                .describe(
                  "Replace one passage and nothing else. Use this for any change smaller than the chapter — a sentence tightened, a paragraph recast — instead of resending the body. Never with body.",
                ),
            })
            .strict()
            .refine((changes) => Object.keys(changes).length > 0, "a chapter edit must change at least one field")
            .refine((changes) => changes.body === undefined || changes.passage === undefined, "a chapter edit carries a body or a passage, never both")
            // A passage travels alone (codex, round four): the card says only the span is written,
            // so a status or a synopsis riding beside it would be a change the card did not show.
            .refine((changes) => changes.passage === undefined || Object.keys(changes).length === 1, "a passage travels alone: an edit that carries one carries nothing else"),
        })
        .strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionSceneModelActionSchema = z
  .object({
    kind: z.literal("production-scene"),
    productionId: SlugSchema,
    change: z.discriminatedUnion("operation", [
      z
        .object({
          operation: z.literal("create"),
          title: z.string().trim().min(1).max(200),
          episodeId: EpisodeIdSchema.optional(),
          synopsis: z.string().max(2_000).optional(),
          status: z.string().trim().min(1).max(120).default("draft"),
          inherits: SceneInheritsSchema.optional(),
          defaults: ShotFramingSchema.optional(),
          scriptBlocks: ScriptBlocksSchema.optional(),
        })
        .strict(),
      z
        .object({
          operation: z.literal("edit"),
          sceneId: SceneIdSchema,
          changes: z
            .object({
              title: z.string().trim().min(1).max(200).optional(),
              synopsis: z.string().max(2_000).nullable().optional(),
              status: z.string().trim().min(1).max(120).optional(),
              inherits: SceneInheritsEditSchema.nullable().optional(),
              defaults: ShotFramingSchema.nullable().optional(),
            })
            .strict()
            .refine((changes) => Object.keys(changes).length > 0, "a scene edit must change at least one field"),
        })
        .strict(),
      z
        .object({
          operation: z.literal("replace-script"),
          sceneId: SceneIdSchema,
          blocks: ScriptBlocksSchema,
          // The scene's Score over the new blocks (epic 3511 slice 8): an adaptation's script and
          // its direction land on one card, and are approved together.
          score: ScorePatchSchema.optional().describe("The scene's Score as a set-score patch over these blocks: beats from a block, each line's staves by block id, set-ups, locks, sound."),
        })
        .strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

const ProductionEpisodeOrderModelActionSchema = z
  .object({ kind: z.literal("production-episode-order"), productionId: SlugSchema, orderedIds: z.array(EpisodeIdSchema).min(1), checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ChapterReviewModelActionSchema = z.object({ kind: z.literal("chapter-review"), productionId: SlugSchema,
  chapterId: SlugSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
// Who speaks a chapter's lines (issue 3233): the speaker menu's own pins (SPEC-012 R-62..R-64),
// one chapter's list in one card, written one after another on approval.
const ProductionVoicePinsModelActionSchema = z.object({ kind: z.literal("production-voice-pins"), productionId: SlugSchema,
  chapterId: SlugSchema, pins: z.array(ChapterVoicePinSchema).min(1).max(400), checkReceiptIds: CompleteReadIdsSchema }).strict();
const ProductionChapterOrderModelActionSchema = z
  .object({ kind: z.literal("production-chapter-order"), productionId: SlugSchema, orderedIds: z.array(SlugSchema).min(1), checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ProductionSceneOrderModelActionSchema = z
  .object({ kind: z.literal("production-scene-order"), productionId: SlugSchema, orderedIds: z.array(SceneIdSchema).min(1), checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ProductionSceneDeleteModelActionSchema = z
  .object({ kind: z.literal("production-scene-delete"), productionId: SlugSchema, sceneId: SceneIdSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ProductionSceneRestoreModelActionSchema = z
  .object({ kind: z.literal("production-scene-restore"), productionId: SlugSchema, sceneId: SceneIdSchema, version: z.number().int().min(1), checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const ProductionStyleModelActionSchema = z
  .object({
    kind: z.literal("production-style"),
    productionId: SlugSchema,
    style: z.string().trim().min(1).max(4_000).nullable(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

/**
 * The style the book is written in (turn 128), settled in Develop the way the overview is and
 * kept in `prose-style.json` beside it. `production-style` is the look of a filmed production;
 * this is the prose. Each field clears with null; the sizes are turn 128's.
 */
const ProductionProseStyleModelActionSchema = z
  .object({
    kind: z.literal("production-prose-style"),
    productionId: SlugSchema,
    changes: z
      .object({
        pov: z.string().trim().min(1).max(120).nullable().optional().describe("first, close third, omniscient, or the author's own words."),
        tense: z.string().trim().min(1).max(40).nullable().optional(),
        voice: z.string().trim().min(1).max(2_000).nullable().optional().describe("How the sentences go: length, what comes before feeling, what a metaphor may draw on, how dialogue behaves."),
        samples: z.array(z.string().trim().min(1).max(1_200)).max(6).nullable().optional().describe("Passages that sound like the book, quoted from it or written for it."),
      })
      .strict()
      .refine((changes) => Object.keys(changes).length > 0, "a prose style action must change at least one field"),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

/**
 * An audio drama episode's script, written whole (SPEC-057 R-9, R-54): the pilot's first draft, a
 * review note's Fix, or any change the author asks for. Staged as a proposal the author keeps or
 * discards in the score; the script is untouched until then.
 */
const ProductionEpisodeScriptModelActionSchema = z
  .object({
    kind: z.literal("production-episode-script"),
    listeningBrief: z.string().trim().min(1).max(1600).optional()
      .describe("Carry the author's requested sound perspective and performance changes into the specialist and repair passes."),
    maxNarrationWords: z.number().int().nonnegative().max(100000).optional()
      .describe("A narrator word ceiling requested by the author or taken from an agreed reference script. Omit when there is no agreed ceiling."),
    productionId: SlugSchema,
    episode: z.number().int().min(1).max(200),
    title: z.string().trim().max(160).optional(),
    baseHash: z.string().min(1).nullable()
      .describe("The episode script's baseHash exactly as get_production read it; null for an episode with no script yet."),
    // Empty is a script too (codex on PR 1874), as the score can save one.
    blocks: z.array(DraftScriptBlockSchema).max(4_000)
      .describe("The whole script after the change, in order, and only here: never in the reply. Keep every block you do not change exactly as read, id included. Draft the requested chapter in full unless the author asks for a single scene. A new block has no id, or a short key of your own (new-1) when a bed's until must name it. Only what is said goes in words; how it is said goes in direction."),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

/**
 * A graphic novel chapter's pages, written whole (SPEC-064 R-13, turn 249d): prose turned into
 * pages, or any change the author asks for. Staged as a draft the author keeps or discards in
 * Pages; the chapter's script is untouched until then, and nothing in a draft can be made.
 */
const ProductionComicScriptModelActionSchema = z
  .object({
    kind: z.literal("production-comic-script"),
    productionId: SlugSchema,
    chapter: z.string().min(1).max(200).describe("The graphic novel's own chapter id, as get_production lists it."),
    baseHash: z.string().min(1).nullable()
      .describe("The chapter's comic script baseHash exactly as get_production read it; null for a chapter with no pages yet."),
    pages: z.array(DraftComicPageSchema).max(COMIC_LIMITS.pagesPerChapter)
      .describe("Every page of the chapter after the change, in reading order, and only here: never in the reply. Keep each unchanged page, panel and line with its id. A new one has no id. Each panel's description is what is drawn; each line's text is exactly what is lettered. Cite each panel's source: the story and chapter it adapts and its paragraph numbers. Empty when this draft is the chapter's plan alone."),
    plan: ComicChapterPlanSchema.optional()
      .describe("The chapter's page plan, sent alone with no pages before any pages are drafted (SPEC-064 R-60): every passage with keep, cut, merge, show or invent and why; each page's change and the turn it ends on; what the reader is shown or told and on which page; and every line that would lean on a cut or on something not yet shown. Leave it out when drafting pages: the kept plan stays."),
    /** Written by the studio from its cold read of the pages, never by Arke (R-64); whatever Arke sends here is dropped. */
    read: ComicScriptReadSchema.optional().describe("Never send this. The studio fills it."),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

// Visual facts are the person's reviewed assertions (SPEC-051 R-46). Keep the shared scene
// vocabulary intact for the shot panel, but never offer these fields to a conversation.
type SceneCommandOption = (typeof SceneCommandSchema.options)[number];
const insertShotCommand = SceneCommandSchema.options.find((option): option is Extract<SceneCommandOption, { shape: { kind: z.ZodLiteral<"insert-shot"> } }> => option.shape.kind.value === "insert-shot")!;
const editShotCommand = SceneCommandSchema.options.find((option): option is Extract<SceneCommandOption, { shape: { kind: z.ZodLiteral<"edit-shot"> } }> => option.shape.kind.value === "edit-shot")!;
const ChatInsertShotCommandSchema = insertShotCommand.extend({ shot: insertShotCommand.shape.shot.omit({ visualFacts: true }) });
const ChatEditShotCommandSchema = editShotCommand.extend({ change: editShotCommand.shape.change.omit({ visualFacts: true }) });
type ChatSceneCommandOption = Exclude<SceneCommandOption, typeof insertShotCommand | typeof editShotCommand> | typeof ChatInsertShotCommandSchema | typeof ChatEditShotCommandSchema;
const ChatShotTargetSchema = z.union([ShotIdSchema, z.string().regex(/^ref:[a-z][a-z0-9-]{0,31}$/)]);
const ChatShotAnchorSchema = z.union([z.object({ before: ChatShotTargetSchema }).strict(),
  z.object({ after: ChatShotTargetSchema }).strict(), z.object({ atStart: z.literal(true) }).strict()]);
export const ChatSceneCommandSchema = z.discriminatedUnion("kind", SceneCommandSchema.options.map((option): ChatSceneCommandOption => {
  const authored = option.shape.kind.value === "insert-shot" ? ChatInsertShotCommandSchema :
    option.shape.kind.value === "edit-shot" ? ChatEditShotCommandSchema : option;
  const targets: z.ZodRawShape = {};
  for (const field of ["shotId", "fromShotId", "toShotId"]) if (field in authored.shape) targets[field] = ChatShotTargetSchema;
  for (const field of ["at", "to"]) if (field in authored.shape) targets[field] = ChatShotAnchorSchema;
  if ("members" in authored.shape) targets.members = z.array(ChatShotTargetSchema).min(1);
  // Target refs resolve to strings before the strict persisted SceneCommandSchema is parsed.
  return authored.extend(targets) as unknown as ChatSceneCommandOption;
}) as [ChatSceneCommandOption, ...ChatSceneCommandOption[]]);

const [nativeAddPosition, nativeEditPosition, removePosition] = PlacePlanChangeSchema.options;
// The Stage solves framing words alongside its coordinates; a numeric chat edit must not author them independently.
const addPosition = nativeAddPosition.omit({ words: true }), editPosition = nativeEditPosition.omit({ words: true });
const ProductionPlacePlanModelActionSchema = z.object({
  kind: z.literal("production-place-plan"), productionId: SlugSchema, sheetId: SlugSchema,
  sceneId: SceneIdSchema.optional(), change: z.discriminatedUnion("op", [addPosition, editPosition, removePosition]), checkReceiptIds: CompleteReadIdsSchema,
}).strict();

const ProductionSceneCommandModelActionSchema = z
  .object({
    kind: z.literal("production-scene-command"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    command: ChatSceneCommandSchema.optional(),
    commands: z.array(ChatSceneCommandSchema).min(1).max(24).optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ProductionBoardCompileModelActionSchema = z
  .object({
    kind: z.literal("production-board-compile"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const ProductionBoardExportModelActionSchema = z
  .object({
    kind: z.literal("production-board-export"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/**
 * A take from outside: a still for the shot's frame (the default), or with `media: "clip"` a
 * video made on a route the Studio does not have. A clip may hold a run of consecutive shots
 * (`throughShotId` is the last of them), as one made on another site as a board does; it is filed
 * as that clip and a segment a shot, cut where its picture cuts. `artifactId` names a video
 * already on the shelf, so nobody has to pick the file again. What made it and the words it was
 * made from are said here because the Studio sent nothing: they are the take's only record of them.
 */
const ProductionTakeImportModelActionSchema = z
  .object({
    kind: z.literal("production-take-import"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    shotId: ShotIdSchema,
    media: z.enum(["frame", "clip"]).optional(),
    throughShotId: ShotIdSchema.optional(),
    artifactId: ArtifactIdSchema.optional(),
    madeWith: z.string().trim().min(1).max(120).optional(),
    prompt: z.string().trim().min(1).max(20_000).optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/** The fields of a take import that only a clip has; a still carrying one is refused when its card is prepared. */
export const CLIP_IMPORT_FIELDS = ["throughShotId", "artifactId", "madeWith", "prompt"] as const;
const ProductionFrameRunStartModelActionSchema = z.object({
  kind: z.literal("production-frame-run-start"), productionId: SlugSchema,
  sceneId: SceneIdSchema, mode: z.enum(["per-shot", "board"]), scope: z.enum(["missing", "all"]), modelId: z.string().min(1).max(300).optional(), shotId: ShotIdSchema.optional(),
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionFrameRunPauseModelActionSchema = z.object({
  kind: z.literal("production-frame-run-pause"), productionId: SlugSchema,
  runId: FrameRunIdSchema,
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionFrameRunResumeModelActionSchema = z.object({
  kind: z.literal("production-frame-run-resume"), productionId: SlugSchema,
  runId: FrameRunIdSchema,
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionFrameRunCancelModelActionSchema = z.object({
  kind: z.literal("production-frame-run-cancel"), productionId: SlugSchema,
  runId: FrameRunIdSchema,
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionFrameRunRetryStepModelActionSchema = z.object({
  kind: z.literal("production-frame-run-retry-step"), productionId: SlugSchema,
  runId: FrameRunIdSchema, stepIndex: z.number().int().min(0),
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionFrameRunRetryCellModelActionSchema = z.object({
  kind: z.literal("production-frame-run-retry-cell"), productionId: SlugSchema,
  runId: FrameRunIdSchema, stepIndex: z.number().int().min(0), shotId: ShotIdSchema,
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionSceneDispatchModelActionSchema = z.object({
  kind: z.literal("production-scene-dispatch"), productionId: SlugSchema,
  sceneId: SceneIdSchema, mode: z.enum(["per-shot", "whole-scene"]), policy: z.enum(["review-gated", "pre-authorized"]), modelId: z.string().min(1).max(300).optional(), audioReferencesDisabled: z.boolean().optional(), resolution: z.string().min(1).max(200).optional(),
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionPlanCancelModelActionSchema = z.object({
  kind: z.literal("production-plan-cancel"), productionId: SlugSchema,
  planId: z.string().regex(/^pl_[0-9A-HJKMNP-TV-Z]{26}$/),
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();

const ProductionTakeGenerationModelActionSchema = z
  .object({
    kind: z.literal("production-take-generation"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    target: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("shot"), shotId: ChatShotTargetSchema }).strict(),
      z.object({ kind: z.literal("board"), memberShotIds: z.array(ChatShotTargetSchema).min(1) }).strict(),
    ]),
    mode: z.enum(["image", "video"]),
    modelId: z.string().min(1).max(300).optional(),
    count: z.number().int().min(1).max(8).optional(),
    retakeOf: TakeIdSchema.optional(),
    instruction: z.string().trim().min(1).max(2_000).optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ProductionTakeReviewModelActionSchema = z
  .object({
    kind: z.literal("production-take-review"),
    productionId: SlugSchema,
    takeId: TakeIdSchema,
    review: z.discriminatedUnion("decision", [
      z.object({ decision: z.literal("accept"), shotId: ShotIdSchema }).strict(),
      z
        .object({
          decision: z.literal("reject"),
          shotId: ShotIdSchema.optional(),
          citation: z
            .object({
              sheet: SlugSchema,
              field: z.string().trim().min(1).max(200),
              note: z.string().trim().min(1).max(1_000).optional(),
            })
            .strict(),
        })
        .strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ProductionTakeFileModelActionSchema = z.object({
  kind: z.literal("production-take-file"), productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema,
  sessionId: SessionIdSchema, takeId: TakeIdSchema, checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionShotFrameClearModelActionSchema = z.object({
  kind: z.literal("production-shot-frame-clear"), productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema,
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionTakeTrimModelActionSchema = z
  .object({
    kind: z.literal("production-take-trim"),
    productionId: SlugSchema,
    shotId: ShotIdSchema,
    takeId: TakeIdSchema,
    trimInSec: z.number().min(0),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/**
 * What a page of joins showed (issue 3451): each join by the key the page gave it, and whether it
 * holds. Only a page gives a key, so a verdict cannot be filed for a join nobody was shown, and a
 * key is of the join as it stood: edit either side and the key names nothing in the cut.
 */
const ProductionJoinVerdictsModelActionSchema = z
  .object({
    kind: z.literal("production-join-verdicts"),
    productionId: SlugSchema,
    verdicts: z.array(JoinVerdictInputSchema).min(1).max(MAX_JOIN_VERDICTS)
      .refine((verdicts) => new Set(verdicts.map((verdict) => verdict.key)).size === verdicts.length, "A join is given one verdict"),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/**
 * What a take's strip showed of its acting (issue 3452): each take by the key its strip gave, and
 * the four answers. Only a strip gives a key, so nothing is filed for a take nobody looked at, and
 * a key is of the take as it stood: trim it, or change the shot's words it was judged against, and
 * the key names no take.
 */
const ProductionTakeLooksModelActionSchema = z
  .object({
    kind: z.literal("production-take-looks"),
    productionId: SlugSchema,
    looks: z.array(TakeLookInputSchema).min(1).max(MAX_TAKE_LOOKS)
      .refine((looks) => new Set(looks.map((look) => look.key)).size === looks.length, "A take is given one look"),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ProductionStageConstructModelActionSchema = z.object({
  kind: z.literal("production-stage-construct"), productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema,
  instruction: z.string().max(4000), preserve: z.enum(["blocking", "camera", "none"]), checkReceiptIds: CompleteReadIdsSchema,
}).strict();
const ProductionStagePlayblastModelActionSchema = z
  .object({
    kind: z.literal("production-stage-playblast"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    shotId: ShotIdSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/** The person approves a sealed quote; the model supplies no price, rights, QC or upload consent. */
export const ProductionAudioGenerationRequestSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("voice-line"), shotId: ShotIdSchema, modelId: z.string().min(1).optional(), delivery: DeliverySchema.optional() }).strict(),
  z.object({ operation: z.literal("performance"), sceneId: SceneIdSchema, shotId: ShotIdSchema, blockId: z.string().min(1).optional(),
    direction: CadencePlanObjectSchema.omit({ schemaVersion: true, sourceTextHash: true }).optional() }).strict(),
  z.object({ operation: z.literal("table-read"), sceneId: SceneIdSchema }).strict(),
  z.object({ operation: z.literal("voice-sample"), sheetId: SlugSchema, modelId: z.string().min(1), script: z.string().trim().min(1).max(2000),
    durationSec: z.number().int().min(5).max(10) }).strict(),
  z.object({ operation: z.literal("prepare-voice-sample"), sheetId: SlugSchema, source: VoiceSampleSourceSchema }).strict(),
  /**
   * A film's own sound (issue 3409): an effect of 0.5 to 30 seconds, or a place's ambience made as
   * two seamless loops of 30 s and 23 s, filed on the production's shelf. `heard` is what the
   * audience hears in plain words and `prompt` is what is sent, held to the model's own limit when
   * it is quoted. An ambience is its two loops, so it takes no length and no loop of its own; a
   * sound left at null is made at the length it is priced at. Each loop's saved name is the name
   * and its seconds, so the name stops short of the 120 characters a sound's record keeps.
   */
  z.object({ operation: z.literal("sound"), cue: z.enum(["sound", "ambience"]), name: z.string().trim().min(1).max(100),
    heard: z.string().trim().min(1).max(600), prompt: z.string().trim().min(1).max(2_000),
    durationSec: z.number().min(0.5).max(30).nullable().optional(), loop: z.boolean().optional() }).strict(),
]);
export const ProductionAudioGenerationModelActionSchema = z.object({ kind: z.literal("production-audio-generation"),
  productionId: SlugSchema, request: ProductionAudioGenerationRequestSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
export const ProductionPerformanceCommandSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("propose-duration"), performanceId: PerformanceIdSchema,
    leadInSec: z.number().finite().nonnegative(), timing: DialogueTimingIntentSchema }).strict(),
  z.object({ operation: z.literal("place-selected"), performanceId: PerformanceIdSchema,
    leadInSec: z.number().finite().nonnegative(), timing: DialogueTimingIntentSchema }).strict(),
  z.object({ operation: z.literal("clear-selection"), lineKey: z.string().min(1).max(300) }).strict(),
]);
export const ProductionPerformanceModelActionSchema = z.object({ kind: z.literal("production-performance-command"),
  productionId: SlugSchema, command: ProductionPerformanceCommandSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
/** Audio edits share the canonical typed timeline vocabulary and its editor-request decision. */
export const ProductionAudioEditModelActionSchema = z.object({ kind: z.literal("production-audio-edit"),
  productionId: SlugSchema, request: ModelEditorRequestSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
/** Chat may propose a bounded scope; reviewed human authority still comes only from the host. */
export const ProductionAudioStudioProposeModelActionSchema = z.object({ kind: z.literal("production-audio-studio-propose"),
  productionId: SlugSchema, chapterId: z.string().min(1).max(160), proposal: AudioStudioProposalInputSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
export const ProductionEffectsProposeModelActionSchema = z.object({ kind: z.literal("production-effects-propose"),
  productionId: SlugSchema, scope: EffectArrangementScopeSchema.optional(), proposal: ModelEffectProposalSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
export const ProductionTransitionsProposeModelActionSchema = z.object({ kind: z.literal("production-transitions-propose"),
  productionId: SlugSchema, proposal: ModelTransitionProposalSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
export const ProductionPicturesProposeModelActionSchema = z.object({ kind: z.literal("production-pictures-propose"),
  productionId: SlugSchema, proposal: ModelPictureProposalSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
/** Count every model entry point that prepares an editor request, not just one result array. */
export function editorProposalActionCount(actions: readonly { kind: string; request?: unknown }[]): number {
  return actions.filter(action => ["production-audio-studio-propose", "production-pictures-propose", "production-transitions-propose", "production-effects-propose", "production-audio-edit", "production-audio-cue"].includes(action.kind) ||
    (action.kind === "production-timeline-operation" && !["transcribe", "undo", "redo"].includes((action.request as { operation?: string } | undefined)?.operation ?? ""))).length;
}
export const ProductionAudioCueModelActionSchema = z.object({ kind: z.literal("production-audio-cue"), productionId: SlugSchema,
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("generation"), actionRef: TurnActionRefSchema, outputIndex: z.number().int().min(0).max(23).default(0) }).strict(),
    z.object({ kind: z.literal("bench-take"), sessionId: SessionIdSchema, takeId: TakeIdSchema }).strict(),
    z.object({ kind: z.literal("artifact"), artifactId: ArtifactIdSchema }).strict(),
    z.object({ kind: z.literal("take"), takeId: TakeIdSchema }).strict(),
  ]),
  trackId: TimelineTrackIdSchema, clipId: TimelineClipIdSchema.optional(), startFrame: z.number().int().nonnegative(),
  durationFrames: z.number().int().positive(), sourceInFrames: z.number().int().nonnegative().default(0),
  gainDb: z.number().min(-60).max(12).default(0), role: z.enum(["dialogue", "music", "ambience"]),
  checkReceiptIds: CompleteReadIdsSchema,
}).strict();

export const AudioSpineModelActionSchema = z
  .object({
    kind: z.literal("audio-spine-command"),
    productionId: SlugSchema,
    /**
     * Null creates the first spine; every other command names the exact live revision.
     *
     * A refinement rather than min(1) so the turn's corrective line carries this sentence (issue
     * 3081): a minimum is reported as "needs at least 1", and Arke, told that about a create, sent
     * 1 — which the authority refuses, because a spine that does not exist has no revision.
     */
    baseRevision: z.number().int()
      .refine((revision) => revision >= 1, "use null to create the first spine; otherwise the live revision from get_spine")
      .nullable(),
    command: AudioSpineCommandSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export type AudioSpineModelAction = z.infer<typeof AudioSpineModelActionSchema>;

/**
 * A music production's album (SPEC-060 R-5 – R-7, R-19): a track added from the shelf, a track's
 * title or lyrics, a track removed, the tracks in a new order, or the cover — one command a card,
 * each the album page's own. Lyrics are plain text; Arke drafts them in its own words and sets them
 * here, as Draft with Arke's words reach a track only when they are kept.
 */
export const MusicAlbumCommandSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add-track"), artifactId: ArtifactIdSchema, makeAlbum: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal("update-track"), trackId: SlugSchema, title: z.string().trim().min(1).max(200).optional(), lyrics: z.string().max(20_000).optional() }).strict(),
  z.object({ kind: z.literal("remove-track"), trackId: SlugSchema }).strict(),
  z.object({ kind: z.literal("reorder-tracks"), order: z.array(SlugSchema).min(1).max(MAX_MUSIC_TRACKS) }).strict(),
  z.object({ kind: z.literal("set-cover"), artifactId: ArtifactIdSchema.nullable() }).strict(),
]);
export type MusicAlbumCommand = z.infer<typeof MusicAlbumCommandSchema>;
export const ProductionMusicModelActionSchema = z
  .object({ kind: z.literal("production-music"), productionId: SlugSchema, command: MusicAlbumCommandSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
export type ProductionMusicModelAction = z.infer<typeof ProductionMusicModelActionSchema>;

const RoutingChoiceIdSchema = z.string().regex(/^ch_[a-z0-9-]+$/, "expected ch_<slug>");
const RoutingGroupIdSchema = z.string().regex(/^grp_[a-z0-9-]+$/, "expected grp_<slug>");
const NonEmptyRoutingChangesSchema = <T extends z.ZodRawShape>(shape: T, message: string) =>
  z.object(shape).strict().refine((changes) => Object.keys(changes).length > 0, message);

/** Closed semantic edits replace the legacy whole-routing JSON submission. */
export const RoutingCommandSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("set-facts"), baseVersion: z.number().int().min(1).optional(), facts: z.array(StoryFactSchema).max(32) }).strict(),
  z.object({ operation: z.literal("set-presentation"), baseVersion: z.number().int().min(1).optional(), presentation: StoryPresentationSchema }).strict(),
  z.object({ operation: z.literal("set-ending-variants"), baseVersion: z.number().int().min(1).optional(), sceneId: SceneIdSchema, title: z.string().min(1), variants: z.array(StoryEndingSchema).min(1) }).strict(),
  z.object({ operation: z.literal("set-start"), sceneId: SceneIdSchema }).strict(),
  z
    .object({
      operation: z.literal("add-choice"),
      choice: z.object({ id: RoutingChoiceIdSchema, from: SceneIdSchema, label: z.string().trim().min(1), to: SceneIdSchema, when: StoryPredicateSchema.optional(), effects: z.array(StoryEffectSchema).max(32).optional(), unavailable:UnavailableChoiceSchema.optional() }).strict(),
    })
    .strict(),
  z
    .object({
      operation: z.literal("edit-choice"),
      baseVersion: z.number().int().min(1).optional(),
      choiceId: RoutingChoiceIdSchema,
      changes: NonEmptyRoutingChangesSchema(
        { from: SceneIdSchema.optional(), label: z.string().trim().min(1).optional(), to: SceneIdSchema.optional(), when: StoryPredicateSchema.nullable().optional(), effects: z.array(StoryEffectSchema).max(32).optional(), unavailable:UnavailableChoiceSchema.nullable().optional() },
        "a choice edit must change at least one field",
      ),
    })
    .strict(),
  z.object({ operation: z.literal("remove-choice"), choiceId: RoutingChoiceIdSchema }).strict(),
  z.object({ operation: z.literal("set-ending"), sceneId: SceneIdSchema, title: z.string().trim().min(1) }).strict(),
  z.object({ operation: z.literal("clear-ending"), sceneId: SceneIdSchema }).strict(),
  z.object({ operation: z.literal("exclude-scene"), sceneId: SceneIdSchema, reason: z.string().trim().min(1) }).strict(),
  z.object({ operation: z.literal("include-scene"), sceneId: SceneIdSchema }).strict(),
  z
    .object({
      operation: z.literal("add-group"),
      group: z.object({ id: RoutingGroupIdSchema, title: z.string().trim().min(1), scenes: z.array(SceneIdSchema) }).strict(),
    })
    .strict(),
  z
    .object({
      operation: z.literal("edit-group"),
      groupId: RoutingGroupIdSchema,
      changes: NonEmptyRoutingChangesSchema(
        { title: z.string().trim().min(1).optional(), scenes: z.array(SceneIdSchema).optional() },
        "a group edit must change at least one field",
      ),
    })
    .strict(),
  z.object({ operation: z.literal("remove-group"), groupId: RoutingGroupIdSchema }).strict(),
]);
export type RoutingCommand = z.infer<typeof RoutingCommandSchema>;

export const ProductionRoutingModelActionSchema = z
  .object({
    kind: z.literal("production-routing"),
    productionId: SlugSchema,
    command: RoutingCommandSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const ProductionTraversalModelActionSchema = z
  .object({
    kind: z.literal("production-routing-traversal"),
    productionId: SlugSchema,
    choiceId: RoutingChoiceIdSchema,
    from: SceneIdSchema,
    to: SceneIdSchema,
    route: z.array(SceneIdSchema).min(1),
    story: TraversalEvidenceSchema.shape.story,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const ProductionBranchCanonModelActionSchema = z
  .object({
    kind: z.literal("production-branch-canon"),
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    route: z.array(SceneIdSchema).min(1),
    title: z.string().trim().min(1).max(160),
    body: z.string().trim().min(1),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const ProductionInteractiveExportModelActionSchema = z
  .object({
    kind: z.literal("production-interactive-export"),
    productionId: SlugSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const ProductionCutExportModelActionSchema = z
  .object({
    kind: z.literal("production-cut-export"),
    productionId: SlugSchema,
    scope: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("production") }).strict(),
      z.object({ kind: z.literal("episode"), episodeId: EpisodeIdSchema }).strict(),
      /**
       * A stretch of the cut alone, such as one chapter of a film (issue 3427), in the timeline's
       * frames. A card holding one raises the world to `CUT_RANGE_SCHEMA_VERSION`; an empty stretch,
       * or one past the cut's end, is refused when the card is prepared, in the export's own words.
       */
      z.object({ kind: z.literal("range"), ...CutRangeSchema.shape }).strict(),
    ]),
    preset: ExportPresetSchema,
    subtitles: z
      .object({
        trackId: TimelineTrackIdSchema,
        mode: SubtitleOutputModeSchema,
        sidecar: SidecarFormatSchema.optional(),
      })
      .strict()
      .optional(),
    /** A copy that fits this many megabytes, as the export sheet's Fits in makes one (SPEC-038 R-76). */
    fitsInMb: FitsInMbSchema.optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/** A graphic novel made by Arke on one priced card (turn 270a): a chapter, a page or one panel again. */
export const ProductionComicMakeModelActionSchema = z
  .object({
    kind: z.literal("production-comic-make"),
    productionId: SlugSchema,
    target: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("chapter"), chapter: z.string().min(1).max(200) }).strict(),
      z.object({ kind: z.literal("page"), page: z.string().min(1).max(40) }).strict(),
      z.object({ kind: z.literal("panel"), page: z.string().min(1).max(40), panel: z.string().min(1).max(40) }).strict(),
    ]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/** How the book's pages are made (turn 270e). Pages already made stay as they are. */
export const ProductionComicModeModelActionSchema = z
  .object({
    kind: z.literal("production-comic-mode"),
    productionId: SlugSchema,
    mode: ComicModeSchema,
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/** The book, or one chapter of it, as files (turn 270e). Only accepted pages can go. */
export const ProductionComicExportModelActionSchema = z
  .object({
    kind: z.literal("production-comic-export"),
    productionId: SlugSchema,
    chapter: z.string().min(1).max(200).optional(),
    formats: z.array(z.enum(["cbz", "pdf", "epub"])).min(1).max(3),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const ProductionExportCancelModelActionSchema = z
  .object({
    kind: z.literal("production-export-cancel"),
    productionId: SlugSchema,
    exportId: z.string().regex(/^ex_[0-9A-HJKMNP-TV-Z]{26}$/),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
export const BenchChatReferenceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("artifact"), artifactId: ArtifactIdSchema, role: z.enum(["reference", "start-frame", "end-frame"]) }).strict(),
  z.object({ kind: z.literal("take"), sessionId: SessionIdSchema, takeId: TakeIdSchema, role: z.enum(["reference", "start-frame", "end-frame"]) }).strict(),
  z.object({ kind: z.literal("kit"), sheetId: SlugSchema, image: z.enum(["main-photo", "character-sheet", "establish"]), role: z.enum(["reference", "start-frame", "end-frame"]) }).strict(),
  z.object({ kind: z.literal("attachment"), attachmentId: ChatAttachmentIdSchema, role: z.enum(["reference", "start-frame", "end-frame"]) }).strict(),
  z.object({ kind: z.literal("session-token"), token: z.string().regex(/^(Image|Video|Audio) [1-9][0-9]*$/), role: z.enum(["reference", "start-frame", "end-frame"]) }).strict(),
]);
export type BenchChatReference = z.infer<typeof BenchChatReferenceSchema>;

export const BenchGenerationModelActionSchema = z
  .object({
    kind: z.literal("bench-generation"),
    productionId: SlugSchema.optional(),
    cueRole: z.enum(["music", "ambience"]).optional(),
    /**
     * A music production's track asking for takes (SPEC-060 R-9, 238i): music only, made in the
     * album's own session and tagged to the track, so they are its takes as its composer's are.
     */
    musicTrack: z.object({ productionId: SlugSchema, trackId: SlugSchema }).strict().optional(),
    sessionId: SessionIdSchema.optional(),
    /** Rerun repeats this take's immutable request through a new quoted card. */
    rerunTakeId: TakeIdSchema.optional(),
    composer: z
      .object({
        mode: BenchModeSchema,
        provider: z.string().trim().min(1).max(200),
        model: z.string().trim().min(1).max(300),
        params: BenchParamsSchema,
        brief: z.string().max(100_000),
        references: z.array(BenchChatReferenceSchema).max(16).optional(),
      })
      .strict(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();

export const BenchKeepModelActionSchema = z.object({ kind: z.literal("bench-keep"), sessionId: SessionIdSchema, takeId: TakeIdSchema,
  checkReceiptIds: CompleteReadIdsSchema }).strict();
export const BenchSelectModelActionSchema = z.object({ kind: z.literal("bench-select"), sessionId: SessionIdSchema, takeId: TakeIdSchema,
  checkReceiptIds: CompleteReadIdsSchema }).strict();
export const BenchDiscardModelActionSchema = z.object({ kind: z.literal("bench-discard"), sessionId: SessionIdSchema, takeId: TakeIdSchema,
  checkReceiptIds: CompleteReadIdsSchema }).strict();

export const PropAuthoringModelActionSchema = z.object({
  kind: z.literal("prop-authoring"), change: PropAuthoringChangeSchema, checkReceiptIds: CompleteReadIdsSchema,
}).strict();

export const PropReferenceModelActionSchema = z.object({
  kind: z.literal("prop-reference"), propId: PropIdSchema, stateId: PropStateIdSchema,
  artifactId: ArtifactIdSchema, replace: z.boolean().default(false), checkReceiptIds: CompleteReadIdsSchema,
}).strict();
// Named rather than written inline in the union below (#2824): the prepared actions bound these
// by position, and reordering the union would have rebound them silently.
const ArtifactImportModelActionSchema = z
  .object({
    kind: z.literal("artifact-import"),
    source: z.enum(["files", "folder"]),
    links: SemanticIdsSchema.default([]),
    productionId: SlugSchema.nullable().optional(),
    allowLarge: z.boolean().optional(),
    supersedes: ArtifactIdSchema.optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ArtifactMetadataModelActionSchema = z.object({ kind: z.literal("artifact-metadata"), change: ArtifactMetadataChangeSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const ArtifactExtractionModelActionSchema = z.object({ kind: z.literal("artifact-extraction"), artifactId: ArtifactIdSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const ArtifactExtractionStopModelActionSchema = z.object({ kind: z.literal("artifact-extraction-stop"), artifactId: ArtifactIdSchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
const ArtifactExtractionReviewModelActionSchema = z
  .object({
    kind: z.literal("artifact-extraction-review"),
    artifactId: ArtifactIdSchema,
    candidateHash: z.string().regex(/^[a-f0-9]{16}$/),
    decision: z.enum(["accept", "reject"]),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const ArtifactReferenceModelActionSchema = z.object({ kind: z.literal("artifact-reference"), artifactId: ArtifactIdSchema, key: StagedReferenceKeySchema, checkReceiptIds: CompleteReadIdsSchema }).strict();
/**
 * The world's inbox (issue 3670): a folder inside the world, `incoming/inbox`, that the person or
 * a program of theirs puts files in, and an action that files what it holds as artifacts by name.
 * It is how a picture or a recording comes in with nobody at the computer's file dialog, which a
 * paired agent on the same PC cannot use and a person away from their desk cannot answer.
 *
 * A name, never a path (SPEC-041 R-108): one file directly in that one folder. Nothing a model
 * writes can reach outside it, so the action reads no more of the computer than the import a
 * person picks for, and what it files is exactly what somebody chose to put there.
 */
export const WORLD_INBOX_DIR = "incoming/inbox";
export const INBOX_FILES_MAX = 40;
const InboxFileNameSchema = z.string().min(1).max(200)
  // No separator, no drive, nothing a folder's name could be read out of, and no control character (asked without a regex, which the linter refuses them in).
  .refine(name => name === name.trim() && !name.startsWith(".") && !/[\\/:*?"<>|]/.test(name) && ![...name].some(char => char.charCodeAt(0) < 32),
    "a file's own name in the inbox, with no folder in it");
const ArtifactInboxModelActionSchema = z
  .object({
    kind: z.literal("artifact-inbox"),
    files: z.array(InboxFileNameSchema).min(1).max(INBOX_FILES_MAX),
    links: SemanticIdsSchema.default([]),
    productionId: SlugSchema.nullable().optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
/**
 * A picture already filed in the world, used where `reference-import` uses one the person picks:
 * a character's main photo or character sheet, a candidate for either, or a candidate view of a
 * location (issue 3670, after issue 3372 did the last of these for a paired phone). The same
 * change, with the artifact named in place of the picker, so it opens nothing on the PC.
 */
const ReferenceArtifactUseModelActionSchema = z
  .object({ kind: z.literal("reference-artifact-use"), artifactId: ArtifactIdSchema, change: ReferenceImportSchema, checkReceiptIds: CompleteReadIdsSchema })
  .strict();
const VoiceAssignmentModelActionSchema = z
  .object({
    kind: z.literal("voice-assignment"),
    sheetType: SheetKindSchema,
    sheetId: SlugSchema,
    voice: VoiceSelectionSchema.nullable(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const VoiceAuditionModelActionSchema = z
  .object({
    kind: z.literal("voice-audition"),
    sheetId: SlugSchema,
    voice: VoiceSelectionSchema,
    text: z.string().trim().min(1).max(2_000).optional(),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const VoiceCloneModelActionSchema = z
  .object({
    kind: z.literal("voice-clone"),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(1_000),
    sheetId: SlugSchema.optional(),
    recordingGesture: z.literal("required"),
    checkReceiptIds: CompleteReadIdsSchema,
  })
  .strict();
const WorldArchiveModelActionSchema = z.object({ kind: z.literal("world-archive"), checkReceiptIds: CompleteReadIdsSchema }).strict();
const WorldExportModelActionSchema = z.object({ kind: z.literal("world-export"), checkReceiptIds: CompleteReadIdsSchema }).strict();

export const ModelWorldChatActionSchema = z.discriminatedUnion("kind", [
  WorldMetadataModelActionSchema.extend(ActionSequencingShape),
  CanonModelActionSchema.extend(ActionSequencingShape),
  CanonRetireModelActionSchema.extend(ActionSequencingShape),
  CanonRestoreModelActionSchema.extend(ActionSequencingShape),
  SheetModelActionSchema.extend(ActionSequencingShape),
  SheetRetireModelActionSchema.extend(ActionSequencingShape),
  SheetRestoreModelActionSchema.extend(ActionSequencingShape),
  ArtDirectionModelActionSchema.extend(ActionSequencingShape),
  ArtDirectionRestoreModelActionSchema.extend(ActionSequencingShape),
  ArtifactImportModelActionSchema.extend(ActionSequencingShape),
  ArtifactMetadataModelActionSchema.extend(ActionSequencingShape),
  ArtifactExtractionModelActionSchema.extend(ActionSequencingShape),
  ArtifactExtractionStopModelActionSchema.extend(ActionSequencingShape),
  ArtifactExtractionReviewModelActionSchema.extend(ActionSequencingShape),
  ArtifactReferenceModelActionSchema.extend(ActionSequencingShape),
  ReferenceImportActionSchema.extend(ActionSequencingShape),
  ReferenceResultUseActionSchema.extend(ActionSequencingShape),
  ReferenceReviewActionSchema.extend(ActionSequencingShape),
  ReferenceChangeActionSchema.extend(ActionSequencingShape),
  ReferenceTileLockActionSchema.extend(ActionSequencingShape),
  ReferenceCompileActionSchema.extend(ActionSequencingShape),
  ReferenceStyleActionSchema.extend(ActionSequencingShape),
  ReferenceGenerationActionSchema.extend(ActionSequencingShape),
  ReferenceImageImportActionSchema.extend(ActionSequencingShape),
  ReferenceWorldImageResultUseActionSchema.extend(ActionSequencingShape),
  ReferenceMasterLookResultUseActionSchema.extend(ActionSequencingShape),
  ReferenceImageDiscardActionSchema.extend(ActionSequencingShape),
  VoiceAssignmentModelActionSchema.extend(ActionSequencingShape),
  VoiceAuditionModelActionSchema.extend(ActionSequencingShape),
  VoiceCloneModelActionSchema.extend(ActionSequencingShape),
  VoiceClipReviewActionSchema.extend(ActionSequencingShape),
  WorldArchiveModelActionSchema.extend(ActionSequencingShape),
  WorldExportModelActionSchema.extend(ActionSequencingShape),
  ProductionCreateModelActionSchema.extend(ActionSequencingShape),
  ProductionMetadataModelActionSchema.extend(ActionSequencingShape),
  ProductionModelModelActionSchema.extend(ActionSequencingShape),
  MusicTrackChooseModelActionSchema.extend(ActionSequencingShape),
  MusicTrackEditModelActionSchema.extend(ActionSequencingShape),
  MusicSequenceModelActionSchema.extend(ActionSequencingShape),
  ProductionSeriesModelActionSchema.extend(ActionSequencingShape),
  ProductionOverviewModelActionSchema.extend(ActionSequencingShape),
  ProductionSeasonModelActionSchema.extend(ActionSequencingShape),
  ProductionEpisodeModelActionSchema.extend(ActionSequencingShape),
  ProductionChapterModelActionSchema.extend(ActionSequencingShape),
  ProductionSceneModelActionSchema.extend(ActionSequencingShape),
  ProductionEpisodeOrderModelActionSchema.extend(ActionSequencingShape),
  ProductionChapterOrderModelActionSchema.extend(ActionSequencingShape),
  ProductionSceneOrderModelActionSchema.extend(ActionSequencingShape),
  ProductionSceneDeleteModelActionSchema.extend(ActionSequencingShape),
  ProductionSceneRestoreModelActionSchema.extend(ActionSequencingShape),
  ProductionStyleModelActionSchema.extend(ActionSequencingShape),
  ProductionProseStyleModelActionSchema.extend(ActionSequencingShape),
  ProductionEpisodeScriptModelActionSchema.extend(ActionSequencingShape),
  ProductionComicScriptModelActionSchema.extend(ActionSequencingShape),
  ProductionSceneCommandModelActionSchema.extend(ActionSequencingShape),
  ProductionPlacePlanModelActionSchema.extend(ActionSequencingShape),
  ProductionBoardCompileModelActionSchema.extend(ActionSequencingShape),
  ProductionBoardExportModelActionSchema.extend(ActionSequencingShape),
  ProductionTakeImportModelActionSchema.extend(ActionSequencingShape),
  ProductionFrameRunStartModelActionSchema.extend(ActionSequencingShape),
  ProductionFrameRunPauseModelActionSchema.extend(ActionSequencingShape),
  ProductionFrameRunResumeModelActionSchema.extend(ActionSequencingShape),
  ProductionFrameRunCancelModelActionSchema.extend(ActionSequencingShape),
  ProductionFrameRunRetryStepModelActionSchema.extend(ActionSequencingShape),
  ProductionFrameRunRetryCellModelActionSchema.extend(ActionSequencingShape),
  ProductionSceneDispatchModelActionSchema.extend(ActionSequencingShape),
  ProductionPlanCancelModelActionSchema.extend(ActionSequencingShape),
  ProductionTakeGenerationModelActionSchema.extend(ActionSequencingShape),
  ProductionTakeFileModelActionSchema.extend(ActionSequencingShape),
  ProductionShotFrameClearModelActionSchema.extend(ActionSequencingShape),
  ProductionTakeReviewModelActionSchema.extend(ActionSequencingShape),
  ProductionTakeTrimModelActionSchema.extend(ActionSequencingShape),
  ProductionJoinVerdictsModelActionSchema.extend(ActionSequencingShape),
  ProductionTakeLooksModelActionSchema.extend(ActionSequencingShape),
  ProductionStagePlayblastModelActionSchema.extend(ActionSequencingShape),
  ProductionStageConstructModelActionSchema.extend(ActionSequencingShape),
  AudioSpineModelActionSchema.extend(ActionSequencingShape),
  ProductionRoutingModelActionSchema.extend(ActionSequencingShape),
  ProductionTraversalModelActionSchema.extend(ActionSequencingShape),
  ProductionBranchCanonModelActionSchema.extend(ActionSequencingShape),
  ProductionInteractiveExportModelActionSchema.extend(ActionSequencingShape),
  ProductionCutExportModelActionSchema.extend(ActionSequencingShape),
  ProductionComicMakeModelActionSchema.extend(ActionSequencingShape),
  ProductionComicModeModelActionSchema.extend(ActionSequencingShape),
  ProductionComicExportModelActionSchema.extend(ActionSequencingShape),
  ProductionExportCancelModelActionSchema.extend(ActionSequencingShape),
  BenchGenerationModelActionSchema.extend(ActionSequencingShape),
  BenchKeepModelActionSchema.extend(ActionSequencingShape),
  BenchSelectModelActionSchema.extend(ActionSequencingShape),
  BenchDiscardModelActionSchema.extend(ActionSequencingShape),
  PropAuthoringModelActionSchema.extend(ActionSequencingShape),
  PropReferenceModelActionSchema.extend(ActionSequencingShape),
  ImageGenerationActionSchema.extend(ActionSequencingShape),
  BuildItemRunActionSchema.extend(ActionSequencingShape),
  ProductionAudioGenerationModelActionSchema.extend(ActionSequencingShape),
  ProductionPerformanceModelActionSchema.extend(ActionSequencingShape),
  ProductionAudioEditModelActionSchema.extend(ActionSequencingShape),
  ProductionAudioStudioProposeModelActionSchema.extend(ActionSequencingShape),
  ProductionEffectsProposeModelActionSchema.extend(ActionSequencingShape),
  ProductionTransitionsProposeModelActionSchema.extend(ActionSequencingShape),
  ProductionPicturesProposeModelActionSchema.extend(ActionSequencingShape),
  ProductionAudioCueModelActionSchema.extend(ActionSequencingShape),
  ProductionTimelineModelActionSchema.extend(ActionSequencingShape),
  ChapterReviewModelActionSchema.extend(ActionSequencingShape),
  ProductionVoicePinsModelActionSchema.extend(ActionSequencingShape),
  ProductionMusicModelActionSchema.extend(ActionSequencingShape),
  ArtifactInboxModelActionSchema.extend(ActionSequencingShape),
  ReferenceArtifactUseModelActionSchema.extend(ActionSequencingShape),
]);
export type ModelWorldChatAction = z.infer<typeof ModelWorldChatActionSchema>;

export interface WorldChatDependencyPreview {
  scenes: Array<{ productionId: string; scene: SceneRecord }>;
  expectedObservations: ArkeReadObservation[];
}
export const WorldChatDependencyPreviewSchema: z.ZodType<WorldChatDependencyPreview, z.ZodTypeDef, unknown> = z.object({
  scenes: z.array(z.object({ productionId: SlugSchema, scene: SceneRecordSchema }).strict()).min(1).max(24),
  expectedObservations: z.array(ArkeReadObservationSchema),
}).strict();
const preparedAction = <K extends string, T extends z.ZodTypeAny>(kind: K, action: T) => z
  .object({ kind: z.literal(kind), worldId: UlidSchema, productionId: SlugSchema.optional(), action,
    dependencyPreview: WorldChatDependencyPreviewSchema.optional(),
  })
  .strict();

export const WorldChatWorldMetadataActionSchema = preparedAction(
  "world-chat-world-metadata",
  WorldMetadataModelActionSchema,
);
export const WorldChatPropAuthoringActionSchema = preparedAction("world-chat-prop-authoring", PropAuthoringModelActionSchema);
export const WorldChatPropReferenceActionSchema = preparedAction("world-chat-prop-reference", PropReferenceModelActionSchema);
export const WorldChatCanonActionSchema = preparedAction("world-chat-canon", CanonModelActionSchema);
export const WorldChatCanonRetireActionSchema = preparedAction("world-chat-canon-retire", CanonRetireModelActionSchema);
export const WorldChatCanonRestoreActionSchema = preparedAction("world-chat-canon-restore", CanonRestoreModelActionSchema);
export const WorldChatSheetActionSchema = preparedAction("world-chat-sheet", SheetModelActionSchema);
export const WorldChatSheetRetireActionSchema = preparedAction("world-chat-sheet-retire", SheetRetireModelActionSchema);
export const WorldChatSheetRestoreActionSchema = preparedAction("world-chat-sheet-restore", SheetRestoreModelActionSchema);
export const WorldChatArtDirectionActionSchema = preparedAction("world-chat-art-direction", ArtDirectionModelActionSchema);
export const WorldChatArtDirectionRestoreActionSchema = preparedAction("world-chat-art-direction-restore", ArtDirectionRestoreModelActionSchema);
export const WorldChatArtifactImportActionSchema = preparedAction("world-chat-artifact-import", ArtifactImportModelActionSchema.extend(ActionSequencingShape));
export const WorldChatArtifactMetadataActionSchema = preparedAction("world-chat-artifact-metadata", ArtifactMetadataModelActionSchema.extend(ActionSequencingShape));
export const WorldChatArtifactExtractionActionSchema = preparedAction("world-chat-artifact-extraction", ArtifactExtractionModelActionSchema.extend(ActionSequencingShape));
export const WorldChatArtifactExtractionStopActionSchema = preparedAction("world-chat-artifact-extraction-stop", ArtifactExtractionStopModelActionSchema.extend(ActionSequencingShape));
export const WorldChatArtifactExtractionReviewActionSchema = preparedAction("world-chat-artifact-extraction-review", ArtifactExtractionReviewModelActionSchema.extend(ActionSequencingShape));
export const WorldChatArtifactReferenceActionSchema = preparedAction("world-chat-artifact-reference", ArtifactReferenceModelActionSchema.extend(ActionSequencingShape));
export const WorldChatReferenceImportActionSchema = preparedAction("world-chat-reference-import", ReferenceImportActionSchema);
export const WorldChatArtifactInboxActionSchema = preparedAction("world-chat-artifact-inbox", ArtifactInboxModelActionSchema.extend(ActionSequencingShape));
export const WorldChatReferenceArtifactUseActionSchema = preparedAction("world-chat-reference-artifact-use", ReferenceArtifactUseModelActionSchema.extend(ActionSequencingShape));
export const WorldChatReferenceResultUseActionSchema = preparedAction("world-chat-reference-result-use", ReferenceResultUseActionSchema);
export const WorldChatReferenceReviewActionSchema = preparedAction("world-chat-reference-review", ReferenceReviewActionSchema);
export const WorldChatReferenceChangeActionSchema = preparedAction("world-chat-reference-change", ReferenceChangeActionSchema);
export const WorldChatReferenceTileLockActionSchema = preparedAction("world-chat-reference-tile-lock", ReferenceTileLockActionSchema);
export const WorldChatReferenceCompileActionSchema = preparedAction("world-chat-reference-compile", ReferenceCompileActionSchema);
export const WorldChatReferenceStyleActionSchema = preparedAction("world-chat-reference-style", ReferenceStyleActionSchema);
export const WorldChatReferenceGenerationActionSchema = preparedAction("world-chat-reference-generation", ReferenceGenerationActionSchema);
export const WorldChatImageGenerationActionSchema = preparedAction("world-chat-image-generation", ImageGenerationActionSchema);
export const WorldChatBuildItemRunActionSchema = preparedAction("world-chat-build-item-run", BuildItemRunActionSchema);
export const WorldChatReferenceImageImportActionSchema = preparedAction("world-chat-reference-image-import", ReferenceImageImportActionSchema);
export const WorldChatReferenceWorldImageResultUseActionSchema = preparedAction("world-chat-reference-world-image-result-use", ReferenceWorldImageResultUseActionSchema);
export const WorldChatReferenceMasterLookResultUseActionSchema = preparedAction("world-chat-reference-master-look-result-use", ReferenceMasterLookResultUseActionSchema);
export const WorldChatReferenceImageDiscardActionSchema = preparedAction("world-chat-reference-image-discard", ReferenceImageDiscardActionSchema);
export const WorldChatVoiceAssignmentActionSchema = preparedAction("world-chat-voice-assignment", VoiceAssignmentModelActionSchema.extend(ActionSequencingShape));
export const WorldChatVoiceAuditionActionSchema = preparedAction("world-chat-voice-audition", VoiceAuditionModelActionSchema.extend(ActionSequencingShape));
export const WorldChatVoiceCloneActionSchema = preparedAction("world-chat-voice-clone", VoiceCloneModelActionSchema.extend(ActionSequencingShape));
export const WorldChatVoiceClipReviewActionSchema = preparedAction("world-chat-voice-clip-review", VoiceClipReviewActionSchema);
export const WorldChatWorldArchiveActionSchema = preparedAction("world-chat-world-archive", WorldArchiveModelActionSchema.extend(ActionSequencingShape));
export const WorldChatWorldExportActionSchema = preparedAction("world-chat-world-export", WorldExportModelActionSchema.extend(ActionSequencingShape));
// Name the complete frozen plan once in the prepared-action declaration (TS7056).
const CreationPlanPayloadSchema: z.ZodType<ProductionCreationPlan, z.ZodTypeDef, z.input<typeof ProductionCreationPlanSchema>> = ProductionCreationPlanSchema;
export const WorldChatProductionCreateActionSchema = z
  .object({
    kind: z.literal("world-chat-production-create"),
    worldId: UlidSchema,
    action: ProductionCreateModelActionSchema,
    plan: CreationPlanPayloadSchema,
    dependencyPreview: WorldChatDependencyPreviewSchema.optional(),
  })
  .strict();
export const WorldChatProductionMetadataActionSchema = preparedAction("world-chat-production-metadata", ProductionMetadataModelActionSchema);
export const WorldChatProductionModelActionSchema = preparedAction("world-chat-production-model", ProductionModelModelActionSchema);
export const WorldChatMusicTrackChooseActionSchema = preparedAction("world-chat-music-track-choose", MusicTrackChooseModelActionSchema);
export const WorldChatMusicTrackEditActionSchema = preparedAction("world-chat-music-track-edit", MusicTrackEditModelActionSchema);
export const WorldChatMusicSequenceActionSchema = preparedAction("world-chat-music-sequence-set", MusicSequenceModelActionSchema);
export const WorldChatProductionSeriesActionSchema = preparedAction("world-chat-production-series", ProductionSeriesModelActionSchema);
export const WorldChatProductionOverviewActionSchema = preparedAction("world-chat-production-overview", ProductionOverviewModelActionSchema);
export const WorldChatProductionProseStyleActionSchema = preparedAction("world-chat-production-prose-style", ProductionProseStyleModelActionSchema);
export const WorldChatProductionEpisodeScriptActionSchema = preparedAction("world-chat-production-episode-script", ProductionEpisodeScriptModelActionSchema);
export const WorldChatProductionComicScriptActionSchema = preparedAction("world-chat-production-comic-script", ProductionComicScriptModelActionSchema);
export const WorldChatProductionSeasonActionSchema = preparedAction("world-chat-production-season", ProductionSeasonModelActionSchema);
export const WorldChatProductionEpisodeActionSchema = preparedAction("world-chat-production-episode", ProductionEpisodeModelActionSchema);
export const WorldChatProductionChapterActionSchema = preparedAction("world-chat-production-chapter", ProductionChapterModelActionSchema);
export const WorldChatProductionSceneActionSchema = preparedAction("world-chat-production-scene", ProductionSceneModelActionSchema);
export const WorldChatProductionEpisodeOrderActionSchema = preparedAction("world-chat-production-episode-order", ProductionEpisodeOrderModelActionSchema);
export const WorldChatChapterReviewActionSchema = preparedAction("world-chat-chapter-review", ChapterReviewModelActionSchema);
export const WorldChatProductionVoicePinsActionSchema = preparedAction("world-chat-production-voice-pins", ProductionVoicePinsModelActionSchema);
export const WorldChatProductionChapterOrderActionSchema = preparedAction("world-chat-production-chapter-order", ProductionChapterOrderModelActionSchema);
export const WorldChatProductionSceneOrderActionSchema = preparedAction("world-chat-production-scene-order", ProductionSceneOrderModelActionSchema);
export const WorldChatProductionSceneDeleteActionSchema = preparedAction("world-chat-production-scene-delete", ProductionSceneDeleteModelActionSchema);
export const WorldChatProductionSceneRestoreActionSchema = preparedAction("world-chat-production-scene-restore", ProductionSceneRestoreModelActionSchema);
export const WorldChatProductionStyleActionSchema = preparedAction("world-chat-production-style", ProductionStyleModelActionSchema);
// Old pending cards remain readable; their executor rechecks the current conversation policy.
export const WorldChatProductionSceneCommandActionSchema = preparedAction("world-chat-production-scene-command", ProductionSceneCommandModelActionSchema.extend({
  command: SceneCommandSchema.optional(), commands: z.array(SceneCommandSchema).min(1).max(24).optional(),
})).extend({ scenePlan: z.object({ before: SceneRecordSchema, after: SceneRecordSchema,
  expectedObservations: z.array(ArkeReadObservationSchema),
}).strict().optional() });
export const WorldChatProductionPlacePlanActionSchema = preparedAction("world-chat-production-place-plan",
  ProductionPlacePlanModelActionSchema.extend({ change: z.discriminatedUnion("op", [addPosition, editPosition]) }));
export const WorldChatProductionPlacePlanRemoveActionSchema = preparedAction("world-chat-production-place-plan-remove",
  ProductionPlacePlanModelActionSchema.extend({ change: removePosition }));
export const WorldChatProductionBoardCompileActionSchema = preparedAction("world-chat-production-board-compile", ProductionBoardCompileModelActionSchema);
export const WorldChatProductionBoardExportActionSchema = preparedAction("world-chat-production-board-export", ProductionBoardExportModelActionSchema);
export const WorldChatProductionTakeImportActionSchema = preparedAction("world-chat-production-take-import", ProductionTakeImportModelActionSchema);
export const WorldChatProductionFrameRunStartActionSchema = preparedAction("world-chat-production-frame-run-start", ProductionFrameRunStartModelActionSchema);
export const WorldChatProductionFrameRunPauseActionSchema = preparedAction("world-chat-production-frame-run-pause", ProductionFrameRunPauseModelActionSchema);
export const WorldChatProductionFrameRunResumeActionSchema = preparedAction("world-chat-production-frame-run-resume", ProductionFrameRunResumeModelActionSchema);
export const WorldChatProductionFrameRunCancelActionSchema = preparedAction("world-chat-production-frame-run-cancel", ProductionFrameRunCancelModelActionSchema);
export const WorldChatProductionFrameRunRetryStepActionSchema = preparedAction("world-chat-production-frame-run-retry-step", ProductionFrameRunRetryStepModelActionSchema);
export const WorldChatProductionFrameRunRetryCellActionSchema = preparedAction("world-chat-production-frame-run-retry-cell", ProductionFrameRunRetryCellModelActionSchema);
export const WorldChatProductionSceneDispatchActionSchema = preparedAction("world-chat-production-scene-dispatch", ProductionSceneDispatchModelActionSchema);
export const WorldChatProductionPlanCancelActionSchema = preparedAction("world-chat-production-plan-cancel", ProductionPlanCancelModelActionSchema);
export const WorldChatProductionTakeGenerationActionSchema = preparedAction("world-chat-production-take-generation", ProductionTakeGenerationModelActionSchema);
export const WorldChatProductionTakeFileActionSchema = preparedAction("world-chat-production-take-file", ProductionTakeFileModelActionSchema);
export const WorldChatProductionShotFrameClearActionSchema = preparedAction("world-chat-production-shot-frame-clear", ProductionShotFrameClearModelActionSchema);
export const WorldChatProductionTakeReviewActionSchema = preparedAction("world-chat-production-take-review", ProductionTakeReviewModelActionSchema);
export const WorldChatProductionTakeTrimActionSchema = preparedAction("world-chat-production-take-trim", ProductionTakeTrimModelActionSchema);
export const WorldChatProductionJoinVerdictsActionSchema = preparedAction("world-chat-production-join-verdicts", ProductionJoinVerdictsModelActionSchema);
/*
 * The photos each look's faces were held against, by its key, as the strip the turn was shown
 * opened on them (issue 3498; review of PR 3499). Frozen when the card is made, so a photo replaced
 * before approval makes the card stale rather than being filed as if it had been compared.
 * Optional, so a card made before it reads as it did.
 */
export const WorldChatProductionTakeLooksActionSchema = preparedAction("world-chat-production-take-looks", ProductionTakeLooksModelActionSchema).extend({
  photos: z.record(TakeLookKeySchema, TakeLookPhotosSchema).optional(),
});
export const WorldChatProductionStageConstructActionSchema = preparedAction("world-chat-production-stage-construct", ProductionStageConstructModelActionSchema);
export const WorldChatProductionStagePlayblastActionSchema = preparedAction("world-chat-production-stage-playblast", ProductionStagePlayblastModelActionSchema);
export const WorldChatAudioSpineActionSchema = preparedAction("world-chat-audio-spine-command", AudioSpineModelActionSchema);
export const WorldChatProductionAudioGenerationActionSchema = preparedAction("world-chat-production-audio-generation", ProductionAudioGenerationModelActionSchema);
export const WorldChatProductionTimelineActionSchema = preparedAction("world-chat-production-timeline-operation", ProductionTimelineModelActionSchema).extend({
  frozenHash: z.string().min(1),
  historyEntryDigest: z.string().min(1).optional(),
});
export const WorldChatProductionTimelineTranscribeActionSchema = WorldChatProductionTimelineActionSchema.extend({ kind: z.literal("world-chat-production-timeline-transcribe") });
export const WorldChatProductionPerformanceActionSchema = preparedAction("world-chat-production-performance-command", ProductionPerformanceModelActionSchema).extend({
  frozen: z.object({ sceneVersion: z.number().int().positive().nullable(), timelineRevision: z.number().int().nonnegative().nullable(),
    timelineHash: z.string().nullable(), selectionHash: z.string().nullable(), reviewHash: z.string().nullable(), performanceHash: z.string().nullable() }).strict(),
});
export const WorldChatProductionAudioCueActionSchema = preparedAction("world-chat-production-audio-cue", ProductionAudioCueModelActionSchema).extend({
  sourceActionId: ConversationActionIdSchema.optional(),
  timelineRevision: z.number().int().nonnegative(), timelineHash: z.string().min(1),
});
export const WorldChatProductionRoutingActionSchema = preparedAction("world-chat-production-routing", ProductionRoutingModelActionSchema);
export const WorldChatProductionTraversalActionSchema = preparedAction("world-chat-production-routing-traversal", ProductionTraversalModelActionSchema);
export const WorldChatProductionBranchCanonActionSchema = preparedAction("world-chat-production-branch-canon", ProductionBranchCanonModelActionSchema);
export const WorldChatProductionInteractiveExportActionSchema = preparedAction("world-chat-production-interactive-export", ProductionInteractiveExportModelActionSchema);
export const WorldChatProductionCutExportActionSchema = preparedAction("world-chat-production-cut-export", ProductionCutExportModelActionSchema);
export const WorldChatProductionComicMakeActionSchema = preparedAction("world-chat-production-comic-make", ProductionComicMakeModelActionSchema);
export const WorldChatProductionComicModeActionSchema = preparedAction("world-chat-production-comic-mode", ProductionComicModeModelActionSchema);
export const WorldChatProductionComicExportActionSchema = preparedAction("world-chat-production-comic-export", ProductionComicExportModelActionSchema);
export const WorldChatProductionExportCancelActionSchema = preparedAction("world-chat-production-export-cancel", ProductionExportCancelModelActionSchema);
export const WorldChatBenchGenerationActionSchema = preparedAction("world-chat-bench-generation", BenchGenerationModelActionSchema);
export const WorldChatBenchKeepActionSchema = preparedAction("world-chat-bench-keep", BenchKeepModelActionSchema);
export const WorldChatBenchSelectActionSchema = preparedAction("world-chat-bench-select", BenchSelectModelActionSchema);
export const WorldChatBenchDiscardActionSchema = preparedAction("world-chat-bench-discard", BenchDiscardModelActionSchema);
export const WorldChatProductionMusicActionSchema = preparedAction("world-chat-production-music", ProductionMusicModelActionSchema);

export type WorldChatWorldMetadataAction = z.infer<typeof WorldChatWorldMetadataActionSchema>;
export type WorldChatCanonAction = z.infer<typeof WorldChatCanonActionSchema>;
export type WorldChatCanonRetireAction = z.infer<typeof WorldChatCanonRetireActionSchema>;
export type WorldChatCanonRestoreAction = z.infer<typeof WorldChatCanonRestoreActionSchema>;
export type WorldChatSheetAction = z.infer<typeof WorldChatSheetActionSchema>;
export type WorldChatSheetRetireAction = z.infer<typeof WorldChatSheetRetireActionSchema>;
export type WorldChatSheetRestoreAction = z.infer<typeof WorldChatSheetRestoreActionSchema>;
export type WorldChatArtDirectionAction = z.infer<typeof WorldChatArtDirectionActionSchema>;
export type WorldChatArtDirectionRestoreAction = z.infer<typeof WorldChatArtDirectionRestoreActionSchema>;
export type WorldChatArtifactImportAction = z.infer<typeof WorldChatArtifactImportActionSchema>;
export type WorldChatArtifactMetadataAction = z.infer<typeof WorldChatArtifactMetadataActionSchema>;
export type WorldChatArtifactExtractionAction = z.infer<typeof WorldChatArtifactExtractionActionSchema>;
export type WorldChatArtifactExtractionStopAction = z.infer<typeof WorldChatArtifactExtractionStopActionSchema>;
export type WorldChatArtifactExtractionReviewAction = z.infer<typeof WorldChatArtifactExtractionReviewActionSchema>;
export type WorldChatArtifactReferenceAction = z.infer<typeof WorldChatArtifactReferenceActionSchema>;
export type WorldChatReferenceImportAction = z.infer<typeof WorldChatReferenceImportActionSchema>;
export type WorldChatArtifactInboxAction = z.infer<typeof WorldChatArtifactInboxActionSchema>;
export type WorldChatReferenceArtifactUseAction = z.infer<typeof WorldChatReferenceArtifactUseActionSchema>;
export type WorldChatReferenceResultUseAction = z.infer<typeof WorldChatReferenceResultUseActionSchema>;
export type WorldChatReferenceReviewAction = z.infer<typeof WorldChatReferenceReviewActionSchema>;
export type WorldChatReferenceChangeAction = z.infer<typeof WorldChatReferenceChangeActionSchema>;
export type WorldChatReferenceTileLockAction = z.infer<typeof WorldChatReferenceTileLockActionSchema>;
export type WorldChatReferenceCompileAction = z.infer<typeof WorldChatReferenceCompileActionSchema>;
export type WorldChatReferenceStyleAction = z.infer<typeof WorldChatReferenceStyleActionSchema>;
export type WorldChatReferenceGenerationAction = z.infer<typeof WorldChatReferenceGenerationActionSchema>;
export type WorldChatImageGenerationAction = z.infer<typeof WorldChatImageGenerationActionSchema>;
export type WorldChatBuildItemRunAction = z.infer<typeof WorldChatBuildItemRunActionSchema>;
export type WorldChatReferenceImageImportAction = z.infer<typeof WorldChatReferenceImageImportActionSchema>;
export type WorldChatReferenceWorldImageResultUseAction = z.infer<typeof WorldChatReferenceWorldImageResultUseActionSchema>;
export type WorldChatReferenceMasterLookResultUseAction = z.infer<typeof WorldChatReferenceMasterLookResultUseActionSchema>;
export type WorldChatReferenceImageDiscardAction = z.infer<typeof WorldChatReferenceImageDiscardActionSchema>;
export type WorldChatVoiceAssignmentAction = z.infer<typeof WorldChatVoiceAssignmentActionSchema>;
export type WorldChatVoiceAuditionAction = z.infer<typeof WorldChatVoiceAuditionActionSchema>;
export type WorldChatVoiceCloneAction = z.infer<typeof WorldChatVoiceCloneActionSchema>;
export type WorldChatVoiceClipReviewAction = z.infer<typeof WorldChatVoiceClipReviewActionSchema>;
export type WorldChatWorldArchiveAction = z.infer<typeof WorldChatWorldArchiveActionSchema>;
export type WorldChatWorldExportAction = z.infer<typeof WorldChatWorldExportActionSchema>;
export type WorldChatProductionCreateAction = z.infer<typeof WorldChatProductionCreateActionSchema>;
export type WorldChatProductionMetadataAction = z.infer<typeof WorldChatProductionMetadataActionSchema>;
export type WorldChatProductionModelAction = z.infer<typeof WorldChatProductionModelActionSchema>;
export type WorldChatMusicTrackChooseAction = z.infer<typeof WorldChatMusicTrackChooseActionSchema>;
export type WorldChatMusicTrackEditAction = z.infer<typeof WorldChatMusicTrackEditActionSchema>;
export type WorldChatMusicSequenceAction = z.infer<typeof WorldChatMusicSequenceActionSchema>;
export type WorldChatProductionSeriesAction = z.infer<typeof WorldChatProductionSeriesActionSchema>;
export type WorldChatProductionOverviewAction = z.infer<typeof WorldChatProductionOverviewActionSchema>;
export type WorldChatProductionProseStyleAction = z.infer<typeof WorldChatProductionProseStyleActionSchema>;
export type WorldChatProductionEpisodeScriptAction = z.infer<typeof WorldChatProductionEpisodeScriptActionSchema>;
export type WorldChatProductionComicScriptAction = z.infer<typeof WorldChatProductionComicScriptActionSchema>;
export type WorldChatProductionSeasonAction = z.infer<typeof WorldChatProductionSeasonActionSchema>;
export type WorldChatProductionEpisodeAction = z.infer<typeof WorldChatProductionEpisodeActionSchema>;
export type WorldChatProductionChapterAction = z.infer<typeof WorldChatProductionChapterActionSchema>;
export type WorldChatProductionSceneAction = z.infer<typeof WorldChatProductionSceneActionSchema>;
export type WorldChatProductionEpisodeOrderAction = z.infer<typeof WorldChatProductionEpisodeOrderActionSchema>;
export type WorldChatProductionChapterOrderAction = z.infer<typeof WorldChatProductionChapterOrderActionSchema>;
export type WorldChatProductionSceneOrderAction = z.infer<typeof WorldChatProductionSceneOrderActionSchema>;
export type WorldChatProductionSceneDeleteAction = z.infer<typeof WorldChatProductionSceneDeleteActionSchema>;
export type WorldChatProductionSceneRestoreAction = z.infer<typeof WorldChatProductionSceneRestoreActionSchema>;
export type WorldChatProductionStyleAction = z.infer<typeof WorldChatProductionStyleActionSchema>;
export type WorldChatProductionSceneCommandAction = z.infer<typeof WorldChatProductionSceneCommandActionSchema>;
export type WorldChatProductionBoardCompileAction = z.infer<typeof WorldChatProductionBoardCompileActionSchema>;
export type WorldChatProductionBoardExportAction = z.infer<typeof WorldChatProductionBoardExportActionSchema>;
export type WorldChatProductionTakeImportAction = z.infer<typeof WorldChatProductionTakeImportActionSchema>;
export type WorldChatProductionFrameRunStartAction = z.infer<typeof WorldChatProductionFrameRunStartActionSchema>;
export type WorldChatProductionFrameRunPauseAction = z.infer<typeof WorldChatProductionFrameRunPauseActionSchema>;
export type WorldChatProductionFrameRunResumeAction = z.infer<typeof WorldChatProductionFrameRunResumeActionSchema>;
export type WorldChatProductionFrameRunCancelAction = z.infer<typeof WorldChatProductionFrameRunCancelActionSchema>;
export type WorldChatProductionFrameRunRetryStepAction = z.infer<typeof WorldChatProductionFrameRunRetryStepActionSchema>;
export type WorldChatProductionFrameRunRetryCellAction = z.infer<typeof WorldChatProductionFrameRunRetryCellActionSchema>;
export type WorldChatProductionSceneDispatchAction = z.infer<typeof WorldChatProductionSceneDispatchActionSchema>;
export type WorldChatProductionPlanCancelAction = z.infer<typeof WorldChatProductionPlanCancelActionSchema>;
export type WorldChatProductionTakeGenerationAction = z.infer<typeof WorldChatProductionTakeGenerationActionSchema>;
export type WorldChatProductionTakeFileAction = z.infer<typeof WorldChatProductionTakeFileActionSchema>;
export type WorldChatProductionShotFrameClearAction = z.infer<typeof WorldChatProductionShotFrameClearActionSchema>;
export type WorldChatProductionTakeReviewAction = z.infer<typeof WorldChatProductionTakeReviewActionSchema>;
export type WorldChatProductionTakeTrimAction = z.infer<typeof WorldChatProductionTakeTrimActionSchema>;
export type WorldChatProductionJoinVerdictsAction = z.infer<typeof WorldChatProductionJoinVerdictsActionSchema>;
export type WorldChatProductionTakeLooksAction = z.infer<typeof WorldChatProductionTakeLooksActionSchema>;
export type WorldChatProductionStagePlayblastAction = z.infer<typeof WorldChatProductionStagePlayblastActionSchema>;
export type WorldChatAudioSpineAction = z.infer<typeof WorldChatAudioSpineActionSchema>;
export type WorldChatProductionRoutingAction = z.infer<typeof WorldChatProductionRoutingActionSchema>;
export type WorldChatProductionTraversalAction = z.infer<typeof WorldChatProductionTraversalActionSchema>;
export type WorldChatProductionBranchCanonAction = z.infer<typeof WorldChatProductionBranchCanonActionSchema>;
export type WorldChatProductionInteractiveExportAction = z.infer<typeof WorldChatProductionInteractiveExportActionSchema>;
export type WorldChatProductionCutExportAction = z.infer<typeof WorldChatProductionCutExportActionSchema>;
export type WorldChatProductionComicMakeAction = z.infer<typeof WorldChatProductionComicMakeActionSchema>;
export type WorldChatProductionExportCancelAction = z.infer<typeof WorldChatProductionExportCancelActionSchema>;
export type WorldChatBenchGenerationAction = z.infer<typeof WorldChatBenchGenerationActionSchema>;
export type WorldChatBenchKeepAction = z.infer<typeof WorldChatBenchKeepActionSchema>;
export type WorldChatBenchSelectAction = z.infer<typeof WorldChatBenchSelectActionSchema>;
export type WorldChatBenchDiscardAction = z.infer<typeof WorldChatBenchDiscardActionSchema>;
export type WorldChatProductionMusicAction = z.infer<typeof WorldChatProductionMusicActionSchema>;

/** Existing World Chat outputs after coordinator validation, before an authority prepares them. */
export const WorldChatProposalActionSchema = z
  .object({
    kind: z.literal("world-chat-proposal"),
    worldId: UlidSchema,
    candidate: CandidateRevisionSchema,
    members: z.array(CandidateRevisionSchema).min(1),
  })
  .strict();
export type WorldChatProposalAction = z.infer<typeof WorldChatProposalActionSchema>;

export const WorldChatBibleActionSchema = z
  .object({
    kind: z.literal("world-chat-bible-edit"),
    worldId: UlidSchema,
    baseVersion: z.number().int().min(1),
    edits: z.array(BibleEditSchema).min(1),
  })
  .strict();
export type WorldChatBibleAction = z.infer<typeof WorldChatBibleActionSchema>;

export const WorldChatSceneActionSchema = z
  .object({
    kind: z.literal("world-chat-scene-edit"),
    worldId: UlidSchema,
    productionId: SlugSchema,
    sceneId: z.string().min(1),
    baseVersion: z.number().int().min(1),
    edit: ModelSceneEditSchema,
  })
  .strict();
export type WorldChatSceneAction = z.infer<typeof WorldChatSceneActionSchema>;

/**
 * Arke's request, typed by its name where the prepared actions carry it. Written out in full, the
 * command union it holds made `WorldChatPreparedActionSchema`'s declaration pass the 1,000,000
 * characters the engine's declaration build writes for one type (TS7056) once a picture's reframe
 * and mirror and the film's letterbox joined it (SPEC-038 R-71, R-74). It is the same schema; only
 * the declaration names it.
 */
const EditorRequestPayloadSchema: z.ZodType<ModelEditorRequest, z.ZodTypeDef, ModelEditorRequestInput> = ModelEditorRequestSchema;

export const WorldChatEditorRequestActionSchema = z
  .object({
    kind: z.literal("world-chat-editor-request"),
    worldId: UlidSchema,
    productionId: SlugSchema,
    request: EditorRequestPayloadSchema,
  })
  .strict();
export type WorldChatEditorRequestAction = z.infer<typeof WorldChatEditorRequestActionSchema>;
export const WorldChatAudioStudioProposalActionSchema = z.object({ kind: z.literal("world-chat-audio-studio-proposal"),
  worldId: UlidSchema, productionId: SlugSchema, chapterId: z.string().min(1).max(160), proposal: AudioStudioProposalInputSchema }).strict();
export const WorldChatEffectProposalActionSchema = z.object({ kind: z.literal("world-chat-effect-proposal"),
  worldId: UlidSchema, productionId: SlugSchema, proposal: ModelEffectProposalSchema, scope: EffectArrangementScopeSchema,
  reviewed: EffectVersionRefSchema.optional() }).strict();
export const WorldChatTransitionProposalActionSchema = z.object({ kind: z.literal("world-chat-transition-proposal"),
  worldId: UlidSchema, productionId: SlugSchema, proposal: ModelTransitionProposalSchema }).strict();
export const WorldChatPictureProposalActionSchema = z.object({ kind: z.literal("world-chat-picture-proposal"),
  worldId: UlidSchema, productionId: SlugSchema, proposal: ModelPictureProposalSchema }).strict();

export const WorldChatPreparedActionSchema = z.discriminatedUnion("kind", [
  WorldChatPropAuthoringActionSchema,
  WorldChatPropReferenceActionSchema,
  WorldChatProposalActionSchema,
  WorldChatBibleActionSchema,
  WorldChatSceneActionSchema,
  WorldChatEditorRequestActionSchema,
  WorldChatAudioStudioProposalActionSchema,
  WorldChatEffectProposalActionSchema,
  WorldChatTransitionProposalActionSchema,
  WorldChatPictureProposalActionSchema,
  WorldChatWorldMetadataActionSchema,
  WorldChatCanonActionSchema,
  WorldChatCanonRetireActionSchema,
  WorldChatCanonRestoreActionSchema,
  WorldChatSheetActionSchema,
  WorldChatSheetRetireActionSchema,
  WorldChatSheetRestoreActionSchema,
  WorldChatArtDirectionActionSchema,
  WorldChatArtDirectionRestoreActionSchema,
  WorldChatArtifactImportActionSchema,
  WorldChatArtifactMetadataActionSchema,
  WorldChatArtifactExtractionActionSchema,
  WorldChatArtifactExtractionStopActionSchema,
  WorldChatArtifactExtractionReviewActionSchema,
  WorldChatArtifactReferenceActionSchema,
  WorldChatReferenceImportActionSchema,
  WorldChatReferenceResultUseActionSchema,
  WorldChatReferenceReviewActionSchema,
  WorldChatReferenceChangeActionSchema,
  WorldChatReferenceTileLockActionSchema,
  WorldChatReferenceCompileActionSchema,
  WorldChatReferenceStyleActionSchema,
  WorldChatReferenceGenerationActionSchema,
  WorldChatImageGenerationActionSchema,
  WorldChatBuildItemRunActionSchema,
  WorldChatReferenceImageImportActionSchema,
  WorldChatReferenceWorldImageResultUseActionSchema,
  WorldChatReferenceMasterLookResultUseActionSchema,
  WorldChatReferenceImageDiscardActionSchema,
  WorldChatVoiceAssignmentActionSchema,
  WorldChatVoiceAuditionActionSchema,
  WorldChatVoiceCloneActionSchema,
  WorldChatVoiceClipReviewActionSchema,
  WorldChatWorldArchiveActionSchema,
  WorldChatWorldExportActionSchema,
  WorldChatProductionCreateActionSchema,
  WorldChatProductionMetadataActionSchema,
  WorldChatProductionModelActionSchema,
  WorldChatMusicTrackChooseActionSchema,
  WorldChatMusicTrackEditActionSchema,
  WorldChatMusicSequenceActionSchema,
  WorldChatProductionSeriesActionSchema,
  WorldChatProductionOverviewActionSchema,
  WorldChatProductionProseStyleActionSchema,
  WorldChatProductionEpisodeScriptActionSchema,
  WorldChatProductionComicScriptActionSchema,
  WorldChatProductionSeasonActionSchema,
  WorldChatProductionEpisodeActionSchema,
  WorldChatProductionChapterActionSchema,
  WorldChatProductionSceneActionSchema,
  WorldChatProductionEpisodeOrderActionSchema,
  WorldChatChapterReviewActionSchema,
  WorldChatProductionVoicePinsActionSchema,
  WorldChatProductionChapterOrderActionSchema,
  WorldChatProductionSceneOrderActionSchema,
  WorldChatProductionSceneDeleteActionSchema,
  WorldChatProductionSceneRestoreActionSchema,
  WorldChatProductionStyleActionSchema,
  WorldChatProductionSceneCommandActionSchema,
  WorldChatProductionPlacePlanActionSchema,
  WorldChatProductionPlacePlanRemoveActionSchema,
  WorldChatProductionBoardCompileActionSchema,
  WorldChatProductionBoardExportActionSchema,
  WorldChatProductionTakeImportActionSchema,
  WorldChatProductionFrameRunStartActionSchema,
  WorldChatProductionFrameRunPauseActionSchema,
  WorldChatProductionFrameRunResumeActionSchema,
  WorldChatProductionFrameRunCancelActionSchema,
  WorldChatProductionFrameRunRetryStepActionSchema,
  WorldChatProductionFrameRunRetryCellActionSchema,
  WorldChatProductionSceneDispatchActionSchema,
  WorldChatProductionPlanCancelActionSchema,
  WorldChatProductionTakeGenerationActionSchema,
  WorldChatProductionTakeFileActionSchema,
  WorldChatProductionShotFrameClearActionSchema,
  WorldChatProductionTakeReviewActionSchema,
  WorldChatProductionTakeTrimActionSchema,
  WorldChatProductionJoinVerdictsActionSchema,
  WorldChatProductionTakeLooksActionSchema,
  WorldChatProductionStagePlayblastActionSchema,
  WorldChatProductionStageConstructActionSchema,
  WorldChatAudioSpineActionSchema,
  WorldChatProductionRoutingActionSchema,
  WorldChatProductionTraversalActionSchema,
  WorldChatProductionBranchCanonActionSchema,
  WorldChatProductionInteractiveExportActionSchema,
  WorldChatProductionCutExportActionSchema,
  WorldChatProductionComicMakeActionSchema,
  WorldChatProductionComicModeActionSchema,
  WorldChatProductionComicExportActionSchema,
  WorldChatProductionExportCancelActionSchema,
  WorldChatBenchGenerationActionSchema,
  WorldChatBenchKeepActionSchema,
  WorldChatBenchSelectActionSchema,
  WorldChatBenchDiscardActionSchema,
  WorldChatProductionAudioGenerationActionSchema,
  WorldChatProductionPerformanceActionSchema,
  WorldChatProductionAudioCueActionSchema,
  WorldChatProductionTimelineActionSchema,
  WorldChatProductionTimelineTranscribeActionSchema,
  WorldChatProductionMusicActionSchema,
  WorldChatArtifactInboxActionSchema,
  WorldChatReferenceArtifactUseActionSchema,
]);
export type WorldChatPreparedAction = z.infer<typeof WorldChatPreparedActionSchema>;
