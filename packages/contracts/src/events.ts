import { PromptToolsResultSchema } from "./prompt-tools.js";
import { WorldChatInputQueueViewSchema } from "./world-chat-input.js";
import { TopviewResultSchema } from "./topview.js";
import { TakeRequestSchema } from "./take-request.js";
import { MediaMeasurementResultSchema } from "./media-measurement.js";
import { SongSectionsResultSchema } from "./song-sections.js";
import { GuideVoiceLineSchema } from "./world-guide.js";
import { OnboardingStatusSchema } from "./onboarding.js";
import { ArkePlayerReleaseSchema } from "./arke-player-release.js";
import { StoryExportBlockerSchema, StoryExportMadeSchema, StoryExportStateSchema } from "./story-export.js";
import { DramaEditionSchema } from "./audio-drama-edition.js";
import { ChapterReviewSchema, ChapterReviewPreflightSchema } from "./chapter-review.js";
import { ManuscriptReviewSchema, ManuscriptReviewHistorySchema } from "./manuscript-review.js";
import { DramaRequestSchema } from "./audio-drama.js";
import { ComicModeSchema } from "./graphic-novel.js";
import { StoryEditionSchema, StoryPublishResultSchema } from "./story-publication.js";
import { AudiobookActivitySchema } from "./audiobook-activity.js";
import { valueSchema } from "./value-schema.js";
import { StageConstructionDraftSchema } from "./stage-construction.js";
import { CreatorPublishingStateSchema } from "./creator-publishing.js";
import { AccountStateSchema } from "./account.js";
import { MasterAudioReviewSchema, PreparedPerformanceAudioReviewSchema } from "./audio-reference.js";
import { PromptReviewSchema } from "./prompt-review.js";
import { TableReadPlanSchema } from "./rehearsal.js";
import { PerformanceGenerationQuoteSchema } from "./performance.js";
import { PerformanceRecordSchema } from "./performance.js";
import { VoiceSampleReviewSchema } from "./voice-sample.js";
import { ChapterContinuitySchema, ChapterVoicesSchema } from "./world.js";
import { AudiobookDirectionInputSchema, AudiobookDoorSchema, AudiobookPriceLineSchema, ChapterAudiobookSchema, DirectionReadsSchema } from "./audiobook.js";
import { AudiobookCreditsViewSchema } from "./audiobook-credits.js";
import { AudiobookListeningSchema, AudiobookScopeSchema } from "./audiobook-listening.js";
import { AudiobookMotionQuoteSchema } from "./audiobook-motion-quote.js";
import { AudiobookWordTimingStateSchema } from "./audiobook-word-timing.js";
import { AudiobookWordsStateSchema } from "./audiobook-words.js";
import { AudiobookVideoProgressSchema, AudiobookVideoResultSchema, AudiobookVideoStateSchema } from "./audiobook-video.js";
import { ChapterReferenceCoverageSchema } from "./audiobook-reference-coverage-schema.js";
import { IllustrationProgressSchema, IllustrationProposalSchema, PICTURE_PROMPT_MAX, PictureSuggestionSchema } from "./audiobook-illustrate.js";
import { TimingProposalSchema } from "./audiobook-timing-proposal.js";
import { AudioHeardSchema, AudioWaveformSchema, AudioSourceSchema, AudioStudioSnapshotSchema } from "./audio-arrangement-schema.js";
import { PERFORMANCE_NOTE_MAX } from "./cadence.js";
import { FreePlanShortSchema } from "./provider-plans.js";
import { z } from "zod";
import { EffectAnalysisProjectionSchema } from "./editor-effect-analysis.js";
import { EffectReviewResultSchema } from "./editor-effect-review.js";
import { TransitionReviewResultSchema } from "./editor-transition-proposal.js";
import { PictureReviewResultSchema } from "./editor-picture-proposal.js";
import { ModelResidencySchema } from "./local-ai.js";
import { WorldImageReferenceSchema } from "./world-image-references.js";
import { ArtifactKindSchema } from "./artifact.js";
import { BorrowableArtifactSchema } from "./editor-media.js";
import { AskCandidateSchema, AskResultSchema } from "./ask.js";
import { BENCH_FOLLOW_FRAMES_MOST, BenchFollowRunSchema, BenchFollowStateSchema, BenchPresetSchema } from "./bench.js";
import { FilmDeliveryReviewSchema } from "./film-delivery.js";
import { MusicHeardRowSchema, MusicTakeViewSchema, MusicWaveformSchema } from "./music.js";
import { ChangeRecordSchema } from "./change.js";
import { ComfyUiStatusSchema } from "./comfyui.js";
import { OllamaRuntimeStatusSchema } from "./ollama.js";
import { AceMusicRuntimeStatusSchema } from "./cut-music.js";
import { StorageHealthSnapshotSchema } from "./storage-health.js";
import { SystemResourcesSchema } from "./system-resources.js";
import { ExtensionCatalogueSchema } from "./extensions.js";
import { RecoveryHistorySnapshotSchema, RecoveryNoticeSchema } from "./recovery-incidents.js";
import { RecoveryPolicySnapshotSchema, RecoveryCommandResultSchema, RecoveryHistoryPageSchema } from "./recovery-settings.js";
import { RecoveryActionResultSchema } from "./recovery-actions.js";
import { DiagnosticsSnapshotSchema } from "./diagnostics.js";
import { BuildReviewSchema, FoundingBuildStateSchema } from "./founding-build.js";
import { GenesisBlueprintSchema } from "./genesis.js";
import { GenesisContentReviewSchema } from "./genesis-review.js";
import { GenesisImagesSchema } from "./genesis-images.js";
import { GenesisVoicesSchema } from "./genesis-voices.js";
import { GenesisReadinessSchema } from "./genesis-readiness.js";
import { GenesisImportsSchema } from "./genesis-imports.js";
import { FrameRunQuoteSchema, FrameRunStateSchema } from "./frame-run.js";
import { HarnessStatusSchema } from "./harness.js";
import {
  IsoDateTimeSchema,
  CandidateIdSchema,
  ArtifactIdSchema,
  ConversationIdSchema,
  FrameRunIdSchema,
  JobIdSchema,
  ProposalIdSchema,
  SceneIdSchema,
  ShotIdSchema,
  SlugSchema,
  SessionIdSchema,
  TakeIdSchema,
  UlidSchema,
} from "./ids.js";
import { JobSummarySchema as JobSchema } from "./job-summary.js";
import { LedgerEntrySchema, QueueStatusSchema, ReconcileActionSchema } from "./job.js";
import { ModelChoicesSchema, ProviderIdSchema, ProviderStatusSchema, ProviderToolStatusSchema } from "./provider.js";
import { ProviderCallRecordSchema } from "./provider-call.js";
import { RippleItemSchema } from "./proposal.js";
import { ShotSelectionSchema } from "./scene.js";
import {
  ActivitySeenSchema,
  LocalRuntimeStatusSchema,
  ThemePreferenceSchema,
  BackgroundNotificationPreferenceSchema,
  ManifestDriftSchema,
  ModelAvailabilitySchema,
  RoutingDefaultsSchema,
  RoutingFaultSchema,
  SpendStatusSchema,
} from "./settings.js";
import { SetupStatusSchema } from "./setup.js";
import { AdapterLibraryStateSchema } from "./adapters.js";
import { VendorAuthStatusSchema } from "./vendor-auth.js";
import { HistoricalReviewDecisionSchema as ReviewDecisionSchema, TakeSchema } from "./take.js";
import { DesignedVoiceSchema } from "./designed-voice.js";
import {
  RankedVoiceSchema,
  VoiceAudioFormatSchema,
  VoiceCandidateSchema,
  VoiceRuntimeStatusSchema,
} from "./voice.js";
import { NarratorSettingsSchema, ProviderPlansSchema } from "./settings.js";
import { ModelManifestSchema } from "./manifest.js";
import { UpdateStateSchema } from "./update.js";
import { MediaOpportunityMediumSchema } from "./world-chat.js";
import { ProductionSetupStateSchema } from "./production-setup.js";
import { SingleActOperationSchema, SingleActUndoSchema } from "./single-act.js";
import { ConversationActionDecisionResultSchema, ConversationTakeReviewPreparationResultSchema } from "./arke-actions.js";
import { DubCheckSchema } from "./score-dub-check.js";

/**
 * The normalised domain-event union (SPEC-001 R-2, R-3). Everything the coordinator pushes to
 * clients after the snapshot is one of these, schema-validated at the boundary — a malformed
 * event fails loudly rather than propagating a partial object.
 */

export const HealthComponentSchema = z.enum(["coordinator", "harness", "voice"]);
export type HealthComponent = z.infer<typeof HealthComponentSchema>;

export const HealthStatusSchema = z.enum(["starting", "healthy", "unhealthy", "unavailable"]);
export type HealthStatus = z.infer<typeof HealthStatusSchema>;

const base = { at: IsoDateTimeSchema };

/** The parts of a world's open a window is told about (issue 1844), in the order they run. */
export const WorldOpenPhaseSchema = z.enum(["reading", "checking", "conversations", "finishing"]);
export type WorldOpenPhase = z.infer<typeof WorldOpenPhaseSchema>;

export const QueueCommandSchema = z.enum([
  // An audio drama's sound for a cue (SPEC-057 R-41).
  "generate-drama-sound",
  // A clip's music removed in the Cut (issue 3564).
  "remove-clip-music",
  // A scene's dub split and laid on the Cut (design turn 294, step 5).
  "lay-dub-on-cut",
  "design-voice",
  "hear-designed-voice",
  "dispatch-scene",
  "voice-preview",
  "genesis-voice-generate",
  "voice-line",
  "read-sheet-section",
  "read-sheet-page",
  "read-bible-section",
  "read-prose",
  "read-prose-page",
  "chapter-review-start", "chapter-review-read", "chapter-review-cancel", "chapter-review-decide", "chapter-review-preflight", "chapter-review-recheck", "chapter-review-rewrite",
  "manuscript-review-start", "manuscript-review-read", "manuscript-review-resume", "manuscript-review-cancel", "manuscript-review-decide", "manuscript-review-export",
  "read-audiobook-chapter",
  "read-audiobook-book",
  "generate-world-image",
  "upload-world-image",
  "generate-master-look",
  "generate-look-preview",
  "genesis-image-generate",
  "upload-master-look",
  "pick-staged-reference",
  "establish-look",
  "generate-main-photo",
  "generate-character-sheet",
  "generate-character-voice-sample",
  "convert-performance",
  "generate-performance",
  "prepare-table-read",
  "generate-location-view",
  "generate-character-looks",
  "generate-missing-tiles",
  "regenerate-tile",
  "bench-dispatch",
  "bench-rerun",
  "bench-upscale",
  "bench-upload-references",
  "upload-artifacts",
  "borrow-artifacts",
  "borrow-takes",
  "import-shot-frame",
  "clear-shot-frame",
]);
export type QueueCommand = z.infer<typeof QueueCommandSchema>;

// The genesis draft and blueprint schemas moved to ./genesis.js with the blueprint work
// (SPEC-031 §1.3); the domain event below is what still ties them to this file.

export const DomainEventSchema = valueSchema(z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("world.import-result"), requestId: z.string(), worldId: z.string().optional(), reason: z.string().optional(), cancelled: z.boolean().optional() }).strict(),
  z.object({ ...base, type: z.literal("onboarding.changed"), onboarding: OnboardingStatusSchema }).strict(),
  z.object({ ...base, type: z.literal("reference.look-renamed"), worldId: UlidSchema, sheetId: SlugSchema,
    lookId: z.string().min(1), requestId: UlidSchema, error: z.string().optional() }).strict(),
  z.object({ ...base, type: z.literal("production-narrative.saved"), worldId: UlidSchema,
    productionId: SlugSchema, requestId: UlidSchema }).strict(),
  z.object({ ...base, type: z.literal("production-setup.result"), worldId: UlidSchema,
    setupId: ConversationIdSchema, requestId: UlidSchema, state: ProductionSetupStateSchema.optional(),
    detail: z.string().optional() }).strict(),
  z.object({ ...base, type: z.literal("reference.images"), requestId: UlidSchema,
    slug: SlugSchema, images: z.array(WorldImageReferenceSchema), error: z.string().optional() }).strict(),
  /** Another world's placeable files, as the Cut's Library lists them (issue 1033). */
  z.object({ ...base, type: z.literal("world.artifacts"), requestId: UlidSchema,
    slug: SlugSchema, artifacts: z.array(BorrowableArtifactSchema), error: z.string().optional() }).strict(),
  /** Unexpected command failures are transient notices, never evidence of rollback (#926). */
  z.object({ ...base, type: z.literal("command.failed"), command: z.string(),
    requestId: z.string().nullable(), reason: z.string() }).strict(),
  z.object({ type: z.literal("stage.construction"), at: z.string(), worldId: z.string(), requestId: z.string(), sceneId: z.string(), shotId: z.string(), baseVersion: z.number(), status: z.enum(["working", "inspect", "ready", "failed"]), detail: z.string(), round: z.number().int(), draft: StageConstructionDraftSchema.optional(),
    /** A tool build's step as it lands (issue 1823, design turn 229f): the working log's line, and the calls so far. */
    step: z.object({ label: z.string().max(200), detail: z.string().max(200).optional() }).strict().optional(), calls: z.number().int().nonnegative().optional() }).strict(),

  /** A world was opened into the coordinator; the follow-up snapshot carries its bundle. */
  z.object({ ...base, type: z.literal("world.opened"), worldId: UlidSchema }).strict(),
  /**
   * A world was asked for and did not open (issue 571).
   *
   * The counterpart to `world.opened`, and it exists because its absence was indistinguishable
   * from a slow open: a world whose derived `.index/` made `WorldStore.open` throw sat on
   * "opening the world" forever, with nothing in any log and no way to tell stuck from slow.
   * The reason is the error's message, which the store already words for a person.
   */
  z
    .object({ ...base, type: z.literal("world.open-failed"), worldId: UlidSchema, reason: z.string().min(1) })
    .strict(),
  /**
   * Which part of a world's open is under way (issue 1844).
   *
   * A large world opened behind one unchanging "opening the world" for up to two minutes, which
   * is also what a hang looks like. Transient, like `world-chat.progress`: it has no durable home
   * and needs none, and the open's own `world.opened` or `world.open-failed` ends it.
   *
   * While the world is read, `done` is how many record files the scan has read so far and `total`
   * how many the world held when it was last opened: an estimate, absent on a first open, and
   * outrun by a world that has grown since.
   */
  z
    .object({
      ...base,
      type: z.literal("world.open-progress"),
      worldId: UlidSchema,
      phase: WorldOpenPhaseSchema,
      done: z.number().int().nonnegative().optional(),
      total: z.number().int().nonnegative().optional(),
    })
    .strict(),
  /** Correlated answer to a reviewed chat-to-Bench handoff. It never means Generate was pressed. */
  z
    .object({
      ...base,
      type: z.literal("world-chat.media-opened"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
      candidateId: CandidateIdSchema,
      requestId: UlidSchema,
      medium: MediaOpportunityMediumSchema,
      sessionId: SessionIdSchema.nullable(),
      reason: z.string().max(500).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("conversation-action.decision-result"),
      ...ConversationActionDecisionResultSchema.shape,
    })
    .strict(),
  z.object({ ...base, type: z.literal("conversation-action.take-review-prepared"),
    ...ConversationTakeReviewPreparationResultSchema.shape }).strict(),

  /** Correlated outcome for any SPEC-040 single act, including its exact reachable inverse. */
  z
    .object({
      ...base,
      type: z.literal("single-act.result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      operation: SingleActOperationSchema,
      path: z.string().min(1),
      disposition: z.enum(["accepted", "merged", "undone", "refused"]),
      proposalId: ProposalIdSchema.optional(),
      reason: z.string().min(1).optional(),
      ripples: z.array(RippleItemSchema).min(1).optional(),
      undo: SingleActUndoSchema.optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("provider-calls.ready"),
      jobId: JobIdSchema.nullable(),
      calls: z.array(ProviderCallRecordSchema),
    })
    .strict(),

  /**
   * A version-fenced scene command was refused. The reason is already worded for a person.
   */
  z
    .object({
      ...base,
      type: z.literal("scene.write-refused"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().min(1),
      reason: z.string().min(1),
    })
    .strict(),

  /** Authoritative consequences of a no-preview World Chat accept; transient news, never a task. */
  z
    .object({
      ...base,
      type: z.literal("world-chat.ripples"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
      requestId: z.string().min(1),
      items: z.array(RippleItemSchema).min(1),
    })
    .strict(),

  /** One sheet form press: accepted, merged into the proposal already there, undone, or refused. */
  z
    .object({
      ...base,
      type: z.literal("sheet.edit-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      path: z.string().min(1),
      action: z.enum(["edit", "undo"]),
      disposition: z.enum(["accepted", "merged", "restored", "refused"]),
      proposalId: ProposalIdSchema.optional(),
      reason: z.string().min(1).optional(),
      ripples: z.array(RippleItemSchema).optional(),
      undoVersion: z.number().int().min(1).optional(),
    })
    .strict(),

  /**
   * The correlated answer to one create-scene request: the scene is durable and this is its id,
   * or nothing was written and this is why.
   */
  z
    .object({
      ...base,
      type: z.literal("scene.create-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      disposition: z.enum(["created", "failed"]),
      sceneId: SceneIdSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /** The answer to one `create-chapter` press, so the sender can open what it made (turn 126). */
  z
    .object({
      ...base,
      type: z.literal("chapter.create-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      disposition: z.enum(["created", "failed"]),
      chapterId: SlugSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /**
   * A chapter's body, answered to the screen that asked for it (turn 126).
   *
   * The one place prose travels to the client: the summary is body-free so the bundle is not
   * the book, and the editor holds what it read here — `version` for the foot, `hash` for the
   * save's base — until the next snapshot says the record moved.
   */
  z.object({ type: z.literal("chapter-review.updated"), at: z.string(), worldId: z.string(), productionId: z.string(), chapterId: z.string(),
    review: ChapterReviewSchema.nullable(), error: z.string().optional(), preflight: ChapterReviewPreflightSchema.optional(), requestId: UlidSchema.optional() }).strict(),
  z.object({ type: z.literal("manuscript-review.updated"), at: z.string(), worldId: z.string(), productionId: z.string(),
    review: ManuscriptReviewSchema.nullable(), history: ManuscriptReviewHistorySchema, error: z.string().optional(),
    requestId: UlidSchema.optional(), pdf: z.string().max(20000000).optional() }).strict(),
  z
    .object({
      ...base,
      type: z.literal("chapter.open-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      disposition: z.enum(["opened", "failed"]),
      body: z.string().optional(),
      version: z.number().int().min(1).optional(),
      hash: z.string().min(1).optional(),
      /**
       * The earlier versions a snapshot actually exists for, ascending. Derived from history on
       * disk rather than counted down from the version number: an imported chapter can be v4
       * with no v1–v3 to put back, and a Restore that always fails is worse than none.
       */
      versions: z.array(z.number().int().min(1)).optional(),
      /** Versions created by keeping a checked passage-rewrite proposal. */
      rewriteVersions: z.array(z.number().int().min(1)).optional(),
      /**
       * The continuity record beside the chapter (turn 129, SPEC-012 R-42): the lines come with
       * the chapter, because the summary in the bundle carries only the stamp and the placings.
       */
      continuity: ChapterContinuitySchema.optional(),
      /** A record is there but cannot be read; the panel says so rather than offering a first run. */
      continuityUnreadable: z.literal(true).optional(),
      /** The cast of lines beside the chapter (turn 130), for the same reason. */
      voices: ChapterVoicesSchema.optional(),
      voicesUnreadable: z.literal(true).optional(),
      /** The audiobook record beside the chapter (turn 146, SPEC-047 R-1): the takes come with the chapter; the bundle carries the stamp. */
      audiobook: ChapterAudiobookSchema.optional(),
      audiobookUnreadable: z.literal(true).optional(),
      /**
       * The takes the record names that are not on the shelf — sidecar gone or retired, or the
       * media gone from a world carried by hand (SPEC-047 R-14). The window cannot look at the
       * media itself, and without this it would show a block made that cannot play and hide the
       * press that would make it again (codex on PR 1183).
       */
      audiobookMissing: z.array(ArtifactIdSchema).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  z.object({ ...base, type: z.literal("prompt-tools.changed"), enabled: z.boolean() }).strict(),
  z.object({ ...base, type: z.literal("media.measured"), worldId: UlidSchema, requestId: UlidSchema, result: MediaMeasurementResultSchema }).strict(),
  /** The song's length, tempo and proposed section starts, for the window that asked (#3099). */
  z.object({ ...base, type: z.literal("song.sections"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, result: SongSectionsResultSchema }).strict(),
  z.object({ ...base, type: z.literal("prompt-tools.result"), requestId: UlidSchema, worldId: UlidSchema, result: PromptToolsResultSchema }).strict(),

  /** One kept version's prose, for Compare (SPEC-056 R-13). */
  z
    .object({
      ...base,
      type: z.literal("chapter.version-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      version: z.number().int().min(1),
      disposition: z.enum(["read", "failed"]),
      body: z.string().optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /**
   * What became of one save (turn 126). A save keeps the version but changes the bytes, so the
   * editor needs the new hash before its next save can name a base; a refusal says the file
   * moved underneath it and the text on screen was not written.
   */
  z
    .object({
      ...base,
      type: z.literal("chapter.save-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      disposition: z.enum(["saved", "refused"]),
      version: z.number().int().min(1).optional(),
      hash: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * `hear-drama-lines` answered (SPEC-057 R-25..R-28): a quote with its token and what each request
   * sends; the speakers who have no voice; or the lines made — their takes arrive with the world.
   */
  z
    .object({
      ...base,
      type: z.literal("drama.heard"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      episode: z.number().int().min(1),
      disposition: z.enum(["quoted", "made", "refused"]),
      quote: z.object({ token: z.string().min(1), estimatedMicroUsd: z.number().int().min(0), requests: z.array(DramaRequestSchema) }).strict().optional(),
      missing: z.array(z.object({ speaker: SlugSchema, name: z.string(), blocks: z.array(UlidSchema) }).strict()).optional(),
      made: z.array(UlidSchema).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `generate-drama-sound` answered (SPEC-057 R-39..R-42): the price and what is sent, or the artifacts made. */
  z
    .object({
      ...base,
      type: z.literal("drama.sound"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      disposition: z.enum(["quoted", "made", "refused"]),
      quote: z.object({
        token: z.string().min(1),
        estimatedMicroUsd: z.number().int().min(0),
        requests: z.array(z.object({ engine: z.string(), prompt: z.string(), durationSec: z.number().optional(), loop: z.boolean().optional(),
          estimatedMicroUsd: z.number().int().min(0) }).strict()),
      }).strict().optional(),
      artifactIds: z.array(z.string()).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * `remove-clip-music` answered (issue 3564): the price and the seconds sent, the separation
   * started, or the dialogue made — placed in the Cut, or kept on the shelf with the reason.
   */
  z
    .object({
      ...base,
      type: z.literal("clip.music"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      clipId: z.string().min(1),
      disposition: z.enum(["quoted", "running", "made", "refused"]),
      quote: z.object({ token: z.string().min(1), estimatedMicroUsd: z.number().int().min(0), durationSec: z.number().positive() }).strict().optional(),
      artifactId: z.string().min(1).optional(),
      placed: z.boolean().optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * `lay-dub-on-cut` answered (design turn 294, step 5; SPEC-036 R-54): the split's price and the
   * seconds it splits, the split started, or the dub laid on the Cut, or kept on the shelf with the
   * reason. `music` says the split heard music the dub was told not to play; it is left off the Cut.
   */
  z
    .object({
      ...base,
      type: z.literal("dub.laid"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      disposition: z.enum(["quoted", "running", "made", "refused"]),
      quote: z.object({ token: z.string().min(1), estimatedMicroUsd: z.number().int().min(0), durationSec: z.number().positive() }).strict().optional(),
      placed: z.boolean().optional(),
      music: z.boolean().optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * `check-dub` answered (design turn 294, rule 9; SPEC-036 R-55): each cue of the scene judged
   * against its lane of the split dub, or why it could not be. No dub split yet answers with neither.
   */
  z
    .object({
      ...base,
      type: z.literal("dub.checked"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      check: DubCheckSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `watch-scene-sound` answered (SPEC-036 R-57): the world file of the scene drawn as asked, or why it was not. */
  z.object({ ...base, type: z.literal("scene.watch"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
    mode: z.enum(["dub", "original"]), file: z.string().min(1).max(400).optional(), reason: z.string().min(1).optional() }).strict(),
  /** `move-dub-effect` answered (SPEC-036 R-56): the frames the sound was moved by, or why it was not. */
  z.object({ ...base, type: z.literal("dub.moved"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
    spotId: z.string().min(1).max(80), frames: z.number().int().min(-1_000_000).max(1_000_000).optional(), reason: z.string().min(1).optional() }).strict(),
  /** An edition published or refused, by name (SPEC-057 R-72). */
  z.object({ ...base, type: z.literal("drama.edition"), requestId: UlidSchema, edition: DramaEditionSchema.optional(), refused: z.string().min(1).optional() }).strict(),
  /**
   * The production's editions, and what each saved episode arrangement would be refused for
   * (issue 1882): the show page's Mixed agrees with Publish, which checks the same sources live.
   */
  z.object({ ...base, type: z.literal("drama.editions"), requestId: UlidSchema, editions: z.array(DramaEditionSchema),
    mixes: z.array(z.object({ episode: z.number().int().min(1).max(200), issues: z.array(z.string().max(300)).max(20),
      /** The lanes the saved arrangement plays, so Publish counts its stems (issue 1882). */
      lanes: z.number().int().min(0).max(128).optional() }).strict()).optional() }).strict(),
  /** `read-drama-source` answered: the text, or why it is not kept. */
  z
    .object({
      ...base,
      type: z.literal("drama.source"),
      requestId: UlidSchema,
      body: z.string().optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `save-episode-script` answered: the new base on success, the reason on refusal (SPEC-057). */
  z
    .object({
      ...base,
      type: z.literal("episode-script.save-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      episode: z.number().int().min(1),
      disposition: z.enum(["saved", "refused"]),
      version: z.number().int().min(1).optional(),
      hash: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /** `quote-comic-page` answered: the price, the brief as it is sent, and who rides (SPEC-064 R-19, R-23). */
  z
    .object({
      ...base,
      type: z.literal("comic.page-quote"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      quote: z.discriminatedUnion("ok", [
        z.object({
          ok: z.literal(true),
          model: z.string().min(1),
          modelName: z.string().min(1),
          mode: ComicModeSchema,
          aspect: z.string().min(1),
          microUsd: z.number().int().min(0),
          brief: z.string(),
          riding: z.array(z.string().min(1)),
          /** Named on the page with no picture that rides (R-19). */
          missing: z.array(z.string().min(1)),
        }).strict(),
        z.object({ ok: z.literal(false), reason: z.string().min(1) }).strict(),
      ]),
    })
    .strict(),
  /**
   * A page being made (R-25): making, then checking with the take that landed while its lettering is
   * read (design turn 251c), then made with its take, or failed by name.
   */
  z
    .object({
      ...base,
      type: z.literal("comic.page-made"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      state: z.enum(["making", "checking", "made", "failed"]),
      /** Which try of Try until it passes this is, from 1 (R-27). */
      attempt: z.number().int().min(1).optional(),
      /** The panel this is about, in Panel by panel (R-37a). */
      panel: UlidSchema.optional(),
      /** Whether the take's lettering passed its check, once checked. */
      passed: z.boolean().optional(),
      take: UlidSchema.optional(),
      sessionId: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `export-comic` answered: the files made, or what holds the book, one clause a page (R-49). */
  z
    .object({
      ...base,
      type: z.literal("comic.exported"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      result: z.discriminatedUnion("ok", [
        z.object({ ok: z.literal(true), files: z.array(z.object({ format: z.enum(["cbz", "pdf", "epub"]), file: z.string().min(1) }).strict()) }).strict(),
        z.object({ ok: z.literal(false), reason: z.string().min(1), blockers: z.array(z.string().min(1)).max(500).default([]) }).strict(),
      ]),
    })
    .strict(),
  /** `check-comic-take`, `accept-comic-take` and `see-comic-warning` answered (R-29, R-33, R-69). */
  z
    .object({
      ...base,
      type: z.literal("comic.take-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      take: UlidSchema,
      disposition: z.enum(["checked", "accepted", "seen", "refused"]),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `set-comic-lettering` and `finish-comic-page` answered (R-38a, R-48a). */
  z
    .object({
      ...base,
      type: z.literal("comic.page-lettered"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      disposition: z.enum(["saved", "finished", "refused"]),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `place-comic-lettering`, Arke's placing (R-39a): placing, then how many lines on how many pages, or why not. */
  z
    .object({
      ...base,
      type: z.literal("comic.lettering-placed"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      state: z.enum(["placing", "placed", "failed"]),
      lines: z.number().int().min(0).optional(),
      pages: z.number().int().min(0).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `save-comic-script` answered: the new base on success, the reason on refusal (SPEC-064 R-10). */
  z
    .object({
      ...base,
      type: z.literal("comic-script.save-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapter: SlugSchema,
      disposition: z.enum(["saved", "refused"]),
      version: z.number().int().min(1).optional(),
      hash: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /** A revision- or source-fenced timeline command was refused and no timeline bytes changed. */
  EffectReviewResultSchema,
  TransitionReviewResultSchema,
  PictureReviewResultSchema,
  z
    .object({
      ...base,
      type: z.literal("timeline.command-refused"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      reason: z.string().min(1).max(500),
    })
    .strict(),

  /**
   * The correlated answer to one create-production request (issue #384): success carries the
   * actual slug only after the commit is durable; failure names its reason and navigates
   * nowhere. A redelivered request id receives the same slug it got the first time.
   */
  z
    .object({
      ...base,
      type: z.literal("production.create-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      disposition: z.enum(["created", "failed"]),
      slug: SlugSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /** A durable dispatch plan was created — or refused, in the compiler's words (SPEC-024 R-12). */
  z
    .object({
      ...base,
      type: z.literal("production.plan-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      disposition: z.enum(["created", "failed"]),
      planId: z.string().min(1).optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /** The folded states of a production's dispatch plans (SPEC-024 R-10) — disk truth, no timer. */
  z
    .object({
      ...base,
      type: z.literal("production.plan-state"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      states: z.array(z.custom<import("./dispatch-plan.js").PlanState>()),
    })
    .strict(),

  /** One frame run's folded record and queue facts; null removes a dismissed run. */
  z
    .object({
      ...base,
      type: z.literal("production.frame-run-quote"),
      quote: FrameRunQuoteSchema,
    })
    .strict(),

  /** Correlated authorization result; clients keep the dialog open until this arrives. */
  z
    .object({
      ...base,
      type: z.literal("production.frame-run-start-result"),
      requestId: UlidSchema,
      quoteId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      disposition: z.enum(["accepted", "refused"]),
      runId: FrameRunIdSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),

  /** One frame run's folded record and queue facts; null removes a dismissed run. */
  z
    .object({
      ...base,
      type: z.literal("production.frame-run"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
      state: FrameRunStateSchema.nullable(),
    })
    .strict(),

  /** Interactive video's named findings (epic 401, brief §4) — evidence, never a score. */
  z
    .object({
      ...base,
      type: z.literal("production.routing-findings"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      findings: z.array(z.custom<import("./routing.js").RoutingFinding>()),
    })
    .strict(),

  /** The self-hostable export finished, or refused in the blockers' words (epic 401, brief §6). */
  z
    .object({
      ...base,
      type: z.literal("production.interactive-export-result"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      disposition: z.enum(["exported", "refused"]),
      dir: z.string().min(1).optional(),
      blockers: z.array(z.string()).optional(),
    })
    .strict(),

  /** Transient Settings test result. Audio is never written to the change log or diagnostics. */
  z
    .object({
      ...base,
      type: z.literal("voice.runtime-test"),
      requestId: UlidSchema,
      status: z.enum(["testing", "ready", "failed"]),
      detail: z.string(),
      audioBase64: z.string().nullable(),
    })
    .strict(),

  z
    .object({
      ...base,
      type: z.literal("proposal.staged"),
      worldId: UlidSchema,
      proposalId: ProposalIdSchema,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("proposal.resolved"),
      worldId: UlidSchema,
      proposalId: ProposalIdSchema,
      outcome: z.enum(["accepted", "discarded"]),
    })
    .strict(),

  /** An accept did not land; the reason is stated and the client decides what to offer (SPEC-004). */
  z
    .object({
      ...base,
      type: z.literal("proposal.blocked"),
      worldId: UlidSchema,
      proposalId: ProposalIdSchema,
      reason: z.enum([
        "stale",
        "needs-reconfirm",
        "no-op",
        "pending-review",
        "unresolved-conflicts",
        "open-choices",
        "target-retired",
        /** Authored content broke a bound the gate enforces, e.g. an over-long role (SPEC-007 R-18). */
        "invalid",
        /**
         * #70 §11.4.1: an in-place edit left a journal record that cannot be read, so what the
         * proposal's files now say is unknown. Accepting is refused rather than guessed.
         */
        "draft-unresolved",
        /**
         * An authoring turn is writing into this proposal now, so its files are mid-flight
         * (issue 239). Accepting would commit half a sheet and discarding would take the
         * working directory out from under the agent — both are refused until the run ends.
         */
        "drafting",
        /**
         * The proposal's draft moved on since the press (PR 1232): the newer one is to be read.
         * Not the world moving, so nothing is offered to rebase.
         */
        "draft-changed",
      ]),
      detail: z.string().optional(),
      /**
       * The request refused, when the command carried one (PR 1232): a notice for the same
       * proposal can come from another window's command, and only its own answers a screen.
       */
      requestId: z.string().min(1).optional(),
      /** On needs-reconfirm: the authoritative set and its signature to echo back (R-10). */
      authoritativeSignature: z.string().optional(),
    })
    .strict(),

  /** Full row on every transition — jobs are small and the client never patches by hand. */
  z.object({ ...base, type: z.literal("job.updated"), job: JobSchema }).strict(),
  /** A succeeded job's artifacts and coordinator follow-on are ready for use. */
  z.object({ ...base, type: z.literal("job.ready"), job: JobSchema }).strict(),
  /** The user dropped a finished job from Activity's history (SPEC-014 R-13). The id, not a row. */
  z.object({ ...base, type: z.literal("job.deleted"), jobId: JobIdSchema }).strict(),

  /** One correlated acknowledgement after all durable enqueue attempts for a user action. */
  z
    .object({
      ...base,
      type: z.literal("queue.enqueue-result"),
      requestId: UlidSchema,
      command: QueueCommandSchema,
      disposition: z.enum(["accepted", "partial", "rejected", "not-queued"]),
      requestedCount: z.number().int().min(0),
      acceptedJobIds: z.array(JobIdSchema),
      failures: z.array(z.object({ index: z.number().int().min(0), reason: z.string().min(1) }).strict()),
    })
    .strict(),

  /**
   * A cloned recording would cross to a user-directed remote ComfyUI engine. The renderer must
   * show the safe destination label, then echo the opaque instance token on the retried action.
   * No job exists and no clip has been read for provider transport when this is emitted.
   */
  z
    .object({
      ...base,
      type: z.literal("voice.upload-confirmation-required"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      command: QueueCommandSchema,
      destinationLabel: z.string().min(1).max(512),
      confirmationToken: z.string().min(1).max(256),
      /** For a hosted reader: what the vendor does with the clip, in its own terms (SPEC-046 R-17). */
      destinationNotice: z.string().min(1).max(1024).optional(),
    })
    .strict(),

  /** Result of the deliberate main-photo acceptance action (SPEC-017 R-12, issue #71). */
  z
    .object({
      ...base,
      type: z.literal("main-photo.acceptance"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      /**
       * "cancelled" is the answer to a file dialog closed without a choice. It says nothing to
       * the user — there is nothing to say — but a client that marked the button busy on the
       * press has no other way to learn it may stop (PR review).
       */
      status: z.enum(["accepted", "failed", "cancelled"]),
      reason: z.string().optional(),
      candidateRetained: z.boolean(),
    })
    .strict(),

  /**
   * Result of bringing a character sheet in by hand (PR #241).
   *
   * A generated sheet reports through the queue and then through its review; an uploaded one
   * passes neither, so without this the only answer to "did my file take?" is whether the card
   * happens to change. The main photo learned that lesson as `main-photo.acceptance`.
   */
  z
    .object({
      ...base,
      type: z.literal("character-sheet.acceptance"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      /** As above: a closed dialog is reported so the button that opened it can stop waiting. */
      status: z.enum(["accepted", "failed", "cancelled"]),
      reason: z.string().optional(),
    })
    .strict(),

  /**
   * An uploaded location view landed, or did not (#243). A candidate, never an acceptance — the
   * take arrives unreviewed like a generated one, so the screen has one accept path and not two.
   * Reported all the same: a refused file and a dead button look identical without it.
   */
  z
    .object({
      ...base,
      type: z.literal("location-view.upload"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      status: z.enum(["landed", "failed", "cancelled"]),
      reason: z.string().optional(),
    })
    .strict(),

  z.object({
    ...base, type: z.literal("character-look.imported"), worldId: UlidSchema, sheetId: SlugSchema,
    requestId: UlidSchema, status: z.enum(["landed", "failed"]), takeId: TakeIdSchema.optional(), reason: z.string().optional(),
  }).strict(),

  /** A provider queue paused, resumed, or its held count moved (SPEC-009 R-8, R-11). */
  z.object({ ...base, type: z.literal("queue.status"), queue: QueueStatusSchema }).strict(),
  /** What start-up reconciliation resolved, reported once (SPEC-009 R-18). */
  z.object({ ...base, type: z.literal("queue.reconciled"), report: z.array(ReconcileActionSchema) }).strict(),

  /**
   * Every voice the world can read with (design 70), unranked. `usedBy` is stated so the picker
   * can say a character already uses a voice — data on the row, not a warning, and choosing it
   * still only reads.
   */
  z
    .object({
      ...base,
      type: z.literal("voice.catalogue"),
      errors: z.array(z.string()).optional(),
      worldId: UlidSchema.optional(),
      voices: z.array(VoiceCandidateSchema.extend({ usedBy: z.array(z.string()).default([]) }).strict()),
    })
    .strict(),
  z.object({ ...base, type: z.literal("voice.catalogue-preview"), requestId: UlidSchema,
    status: z.enum(["loading", "queued", "ready", "failed"]),
    file: z.string().optional(), error: z.string().optional(),
  }).strict(),
  z.object({ ...base, type: z.literal("dialogue.result"), requestId: UlidSchema, worldId: UlidSchema, status: z.enum(["saved", "proposed", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("rehearsal.result"), plan: TableReadPlanSchema.optional(), requestId: UlidSchema, worldId: UlidSchema,
    status: z.enum(["saved", "planned", "refused"]), reason: z.string() }).strict(),
  TopviewResultSchema,
  z.object({ ...base, type: z.literal("take-score.result"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema,
    result: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), request: TakeRequestSchema, digest: z.string(), dialogueOverlap: z.literal(true).optional() }).strict(),
      z.object({ ok: z.literal(false), reason: z.string() }).strict(),
    ]) }).strict(),
  z.object({ ...base, type: z.literal("return-sync.result"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["saved", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("return-finding.result"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["saved", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("return-conform.result"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["applied", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("return-restoration.result"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["restored", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("final-scene.result"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["saved", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("animatic.result"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["approved", "refused"]), reason: z.string() }).strict(),
  z.object({ ...base, type: z.literal("performance.result"), audioReference: PreparedPerformanceAudioReviewSchema.optional(), masterAudioReference: MasterAudioReviewSchema.optional(), quote: PerformanceGenerationQuoteSchema.optional(), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, status: z.enum(["kept", "purged", "reviewed", "prepared", "queued", "refused"]), performance: PerformanceRecordSchema.optional(), reason: z.string().optional() }).strict(),
  z.object({ ...base, type: z.literal("voice.sample-result"), requestId: UlidSchema, worldId: UlidSchema,
    operationId: z.string().uuid().optional(),
    sheetId: SlugSchema, status: z.enum(["prepared", "assigned", "cleared", "withdrawn", "refused"]),
    review: VoiceSampleReviewSchema.optional(), reason: z.string().optional() }).strict(),
  /** A direct voice assignment committed or refused. Every request receives exactly one result. */
  z
    .object({
      ...base,
      type: z.literal("voice.assignment-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      status: z.enum(["assigned", "cleared", "refused"]),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** Who reads the app's prose aloud changed; null is the shipped local voice. */
  z.object({ ...base, type: z.literal("narrator.changed"), voice: NarratorSettingsSchema }).strict(),
  /**
   * A provider's plan changed (design turn 182), with the manifest as it now prices: a Free key's
   * reads are quoted at $0 everywhere the manifest is read, so the two travel together.
   */
  z.object({ ...base, type: z.literal("provider-plans.changed"), plans: ProviderPlansSchema, manifest: ModelManifestSchema.nullable() }).strict(),
  /** Ranked voice candidates for a sheet, matched attributes shown (SPEC-011 R-7, R-8). */
  z
    .object({
      ...base,
      type: z.literal("voice.candidates"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      extracted: z.array(z.string()),
      ranked: z.array(RankedVoiceSchema),
      previewLine: z.object({ text: z.string(), source: z.enum(["own-line", "drafted", "stock"]) }).strict(),
      /** Stated before any preview that will incur a charge (R-10); null when no cloud model. */
      cloudPreviewMicroUsd: z.number().int().min(0).nullable(),
      /** Exact preflight price by concrete provider/model/voice target. */
      previewMicroUsdByVoice: z.record(z.string(), z.number().int().min(0)).default({}),
      previewQuoteByVoice: z.record(z.string(), z.string().min(1)).optional(),
      /**
       * What a first read through a reader adds, by the same key (SPEC-046 R-14, R-34): a
       * slot-keeping reader's clone charge, said on the row before the preview that would incur it.
       */
      notices: z.record(z.string(), z.string().min(1)).default({}),
    })
    .strict(),
  /** Correlated synthesis result for candidate previews and authoritative sheet reads. */
  z
    .object({
      ...base,
      type: z.literal("voice.audio"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      /**
       * Absent for a bible read, which belongs to the world rather than to anybody in it
       * (2026-08-24), and for every `prose` read, which addresses a canon entry, a scene, a
       * production record or a conversation reply instead (issue 857). Candidate previews and
       * sheet sections still name a sheet; the client keys these by `requestId`, so nothing
       * downstream was using this to find the reply.
       */
      sheetId: SlugSchema.optional(),
      sheetVersion: z.number().int().min(1),
      purpose: z.enum(["candidate-preview", "sheet-section", "sheet-page", "bible-section", "prose", "audiobook"]),
      sectionHeading: z.string().min(1).optional(),
      /**
       * Which piece of a long read this is, and how many there are (2026-08-24).
       *
       * A ten-minute section takes about ten minutes to synthesise locally, so it arrives as a
       * run of these rather than one clip at the end — the first plays while the rest are still
       * being made. Absent for anything short enough to be a single piece, which is every read
       * that existed before this.
       */
      part: z.number().int().min(0).optional(),
      parts: z.number().int().min(1).optional(),
      provider: ProviderIdSchema,
      model: z.string().min(1),
      voiceId: z.string().min(1),
      format: VoiceAudioFormatSchema,
      status: z.enum(["confirmation-required", "ready", "failed"]),
      file: z.string().nullable(),
      cached: z.boolean(),
      characterCount: z.number().int().min(0),
      estimatedMicroUsd: z.number().int().min(0),
      confirmationToken: z.string().min(1).optional(),
      /** The cloud voices a priced page would send its words to, by label and provider (R-47). */
      voices: z.array(z.object({ label: z.string().min(1), provider: z.string().min(1) }).strict()).optional(),
      /**
       * A cloned voice reads what is priced (issue 1215): its recording goes to the reader with
       * the words, and the confirmation says so before the price is answered. On a quote only —
       * a read the cache holds sends nothing.
       */
      voiceReference: z.boolean().optional(),
      /**
       * What a first read through a slot-keeping reader adds (SPEC-046 R-14, R-34), said on the
       * read that incurs it rather than only on the candidate row that named it — one entry a
       * voice, never joined and cut: a vendor's clone charge is not in the estimate, so this is
       * the whole of its disclosure. Bounded by a page's blocks, since a voice needs a block to
       * be on the page (`read-prose-page` takes a thousand sources).
       */
      notices: z.array(z.string().min(1).max(512)).max(1000).optional(),
      /** A read on Google's free plan the day cannot cover: asked in this confirm rather than started (design turn 182 follow-up). */
      freePlan: FreePlanShortSchema.optional(),
      error: z.string().optional(),
    })
    .strict(),
  /** A preview is ready (or failed): the cached file replays without a provider call (R-10). */
  z
    .object({
      ...base,
      type: z.literal("voice.preview"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      provider: ProviderIdSchema,
      model: z.string().min(1),
      voiceId: z.string().min(1),
      format: VoiceAudioFormatSchema,
      file: z.string().nullable(),
      error: z.string().nullable(),
    })
    .strict(),
  /** Local transcription result — editable text, never auto-submitted (SPEC-011 R-17, R-18). */
  z
    .object({
      ...base,
      type: z.literal("dictation.result"),
      requestId: z.string().min(1),
      text: z.string().nullable(),
      error: z.string().nullable(),
    })
    .strict(),
  /** Import stage one's report: filed, excluded and why — a silent import is a partial one (SPEC-015 R-11). */
  z
    .object({
      ...base,
      type: z.literal("import.report"),
      worldId: UlidSchema,
      filed: z.array(z.object({ name: z.string(), kind: z.string() }).strict()),
      deduplicated: z.array(z.string()),
      excluded: z.array(z.object({ name: z.string(), reason: z.string() }).strict()),
      needsConsent: z.array(z.object({ name: z.string(), sizeBytes: z.number() }).strict()),
    })
    .strict(),
  /** A large file awaiting stated-size consent, or a filing refusal (SPEC-015 R-6). */
  /**
   * SPEC-022 T-10: a clip is staged and waiting to be named — or was refused before it could be.
   *
   * `fileName` and `seconds` are what 74c draws. Neither is a path: a staged clip lives in a temp
   * file the coordinator holds by `clipId`, and the renderer never learns where. A refusal names
   * the clip that failed so the dialog can say which one, and leaves `clipId` null.
   */
  z
    .object({
      at: IsoDateTimeSchema,
      type: z.literal("voice.clip-staged"),
      worldId: UlidSchema,
      requestId: z.string(),
      clipId: z.string().nullable(),
      fileName: z.string().nullable(),
      /** Length of the clip, when it could be read from the bytes; null when it could not. */
      seconds: z.number().nullable(),
      /** Why not — stated in the words the check refused with, never a generic failure. */
      reason: z.string().nullable(),
    })
    .strict(),
  /** SPEC-022 T-10: the outcome of making a voice from a recording. */
  z
    .object({
      at: IsoDateTimeSchema,
      type: z.literal("voice.cloned"),
      worldId: UlidSchema,
      /** The voice that now exists, or null when the clone was refused. */
      voiceId: z.string().nullable(),
      label: z.string().nullable(),
      /** Why not — the same words `newClonedVoice` refuses with, never a generic failure. */
      reason: z.string().nullable(),
    })
    .strict(),
  z.object({ ...base, type: z.literal("voice.designed-saved"), requestId: UlidSchema, worldId: UlidSchema,
    voice: DesignedVoiceSchema.nullable(), reason: z.string().nullable(),
  }).strict(),
  z.object({ ...base, type: z.literal("voice.design-audition"), requestId: UlidSchema, worldId: UlidSchema, file: z.string().min(1) }).strict(),
  /**
   * The voices designed in the connected Google project (design turn 204, issue 1635), each as
   * Google lists it — its ID, name, language, model and how long it reads — or why there are none.
   */
  z.object({ ...base, type: z.literal("voice.designed-listed"), requestId: UlidSchema, worldId: UlidSchema,
    voices: z.array(z.object({ remoteId: z.string().regex(/^voice_[A-Za-z0-9_-]{1,200}$/), name: z.string().min(1).max(1000),
      language: z.string().max(64), model: z.string().min(1).max(200), expiresAt: z.string().max(64) }).strict()).max(500).nullable(),
    reason: z.string().nullable(),
  }).strict(),
  /**
   * The outcome of deleting a cloned voice (SPEC-046 R-15): the library's part first, then each
   * copy a hosted reader kept — removed, or kept with the vendor's reason. A copy the vendor
   * would not give up never blocks the delete here; it is reported once, on this event.
   */
  z
    .object({
      ...base,
      type: z.literal("voice.deleted"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      voiceId: z.string().min(1),
      status: z.enum(["deleted", "refused"]),
      /** Why not — the characters still reading with it, or what the library said. */
      reason: z.string().min(1).optional(),
      copies: z
        .array(z.object({ provider: z.string().min(1), removed: z.boolean(), reason: z.string().min(1).optional() }).strict())
        .default([]),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("artifact.notice"),
      worldId: UlidSchema,
      sourcePath: z.string(),
      outcome: z.enum(["needs-consent", "refused"]),
      reason: z.string(),
      sizeBytes: z.number().nullable(),
      /**
       * The scope the refused filing was attempted at, so a surface can tell its own refusals
       * from another's.
       *
       * A `needs-consent` notice is an offer to retry, and the retry restates a scope. Without
       * this the notices are one undifferentiated list: a large file refused on the world's shelf
       * would offer `Copy it anyway` inside a production and re-file the bytes as that
       * production's. `null` is the world, absent is a filing that stated no opinion.
       */
      production: SlugSchema.nullable().optional(),
    })
    .strict(),

  /**
   * A correlated filing request's answer (issue 305 §4): the ids of what landed, in the order
   * it was picked. A file that was refused or needs consent holds its position as null — the
   * refusal itself arrives as artifact.notice — so the caller can still line ids up with what
   * it asked for. Cancelling the host dialog answers with an empty list, not silence.
   */
  z
    .object({
      ...base,
      type: z.literal("artifact.filed-batch"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      artifactIds: z.array(z.string().min(1).nullable()),
    })
    .strict(),

  /**
   * One file landed in the world by attaching it to a conversation. The chat shows a chip for
   * it; the snapshot carries the artifact itself. Carries no path — the name it was given in
   * the world is the only name the renderer needs.
   */
  z
    .object({
      ...base,
      type: z.literal("artifact.attached"),
      worldId: UlidSchema,
      artifactId: z.string().min(1),
      file: z.string().min(1),
      kind: ArtifactKindSchema,
      /** Filed already under this content: the same material, not a second copy. */
      deduplicated: z.boolean(),
    })
    .strict(),

  /**
   * A world left the library. Carries where it went by folder name rather than by path — enough
   * to find it beside the others, without handing the renderer a location on disk.
   */
  z
    .object({
      ...base,
      type: z.literal("world.archived"),
      worldId: UlidSchema,
      name: z.string().min(1),
      folder: z.string().min(1),
    })
    .strict(),
  /** Archiving refused, and why — a world with work still running is not tidied away. */
  z
    .object({
      ...base,
      type: z.literal("world.archive-refused"),
      worldId: UlidSchema,
      reason: z.string().min(1),
    })
    .strict(),

  /**
   * The sample world landed in the library (SPEC-016 R-6). Carries the slug because a second
   * install is `the-undersong-2`, and a screen that says otherwise would be naming a folder
   * that is not there.
   */
  z
    .object({
      ...base,
      type: z.literal("sample-world.installed"),
      worldId: UlidSchema,
      slug: SlugSchema,
      name: z.string().min(1),
    })
    .strict(),
  /** Installing refused, and why — a build without the sample world says so rather than stalling. */
  z
    .object({
      ...base,
      type: z.literal("sample-world.refused"),
      reason: z.string().min(1),
    })
    .strict(),

  /**
   * Reading a document for facts (SPEC-015 stage two), as the chat sees it. Extraction was
   * silent before: it ran, wrote a batch into the artifact and said nothing, so a screen could
   * only find out by noticing the snapshot had changed. These two events are what let the offer
   * under the composer say "reading…", "14 found", or "nothing this file evidences".
   */
  z
    .object({
      ...base,
      type: z.literal("extraction.started"),
      worldId: UlidSchema,
      artifactId: z.string().min(1),
      file: z.string().min(1),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("extraction.finished"),
      worldId: UlidSchema,
      artifactId: z.string().min(1),
      file: z.string().min(1),
      /**
       * Every ending is named. "nothing" and "no-text" are not failures and must not read as
       * one; "stopped" is the user's own doing; "unavailable" is the harness, not the file.
       */
      outcome: z.enum(["found", "nothing", "no-text", "stopped", "unavailable", "failed"]),
      /** Offered, after verification — never what the model claimed. */
      found: z.number().int().min(0),
      /** Quotes that did not appear in the document, dropped before anyone saw them (D3). */
      dropped: z.number().int().min(0),
      reason: z.string().optional(),
    })
    .strict(),

  /**
   * Continuity derived for a chapter (turn 129, SPEC-012 §2.4.1): started, then finished with a
   * named ending. "derived" carries the record itself, so the open panel has the lines without a
   * second read, and how many characters were placed, lines dropped and characters cut;
   * "stopped" is the author's own doing; "unavailable" is the harness; "failed" names its
   * reason. Every ending short of "derived" leaves the last record standing.
   */
  z
    .object({
      ...base,
      type: z.literal("continuity.started"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("continuity.finished"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      outcome: z.enum(["derived", "stopped", "unavailable", "failed"]),
      placed: z.number().int().min(0),
      dropped: z.number().int().min(0),
      omitted: z.number().int().min(0),
      cut: z.number().int().min(0),
      record: ChapterContinuitySchema.optional(),
      reason: z.string().optional(),
    })
    .strict(),

  /** The cast of lines (turn 130): started, then finished with a named ending, as continuity's. */
  z
    .object({
      ...base,
      type: z.literal("voices.started"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("voices.finished"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      outcome: z.enum(["cast", "stopped", "unavailable", "failed"]),
      lines: z.number().int().min(0),
      dropped: z.number().int().min(0),
      omitted: z.number().int().min(0),
      record: ChapterVoicesSchema.optional(),
      reason: z.string().optional(),
    })
    .strict(),
  /** A pin written or refused (SPEC-012 R-62): the record as it now stands, or why not, in one clause. */
  z
    .object({
      ...base,
      type: z.literal("voices.record"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      record: ChapterVoicesSchema.optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),

  /**
   * A chapter read into kept takes (design turn 146, SPEC-047 R-16..R-18): started with what
   * the run will make; priced once when any of it is a cloud voice, naming each voice, its
   * provider and its share; a progress event per block as its take lands or is flagged; then
   * finished with a named ending. Keyed like continuity's and the cast's runs.
   */
  z.object({ ...base, type: z.literal("audiobook.activity"), run: AudiobookActivitySchema }).strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.started"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      /** The run's request, which a cloned voice's upload confirmation is asked under (SPEC-022, SPEC-046). */
      requestId: UlidSchema,
      /** How many blocks the run will make, of how many the chapter has. */
      toMake: z.number().int().min(0),
      blocks: z.number().int().min(0),
      /**
       * Replayed to a renderer that connects while the run is going, with the counts the run
       * has reached (`made`): a window that already holds the run keeps what it knows, and one
       * that does not learns how far a run is and that it can be stopped. A replay reaches every
       * refresh, not only a reconnect, so without this mark it would reset a run's progress and
       * flip a finished run back to going.
       */
      replayed: z.literal(true).optional(),
      made: z.number().int().min(0).optional(),
      /**
       * The requests the run makes (design turn 185): every request, grouped or one block's part,
       * and the blocks of each grouped one in reading order — the margin's brackets. Absent on a
       * run whose reader reads per paragraph.
       */
      requests: z.number().int().min(0).optional(),
      groups: z.array(z.array(z.string().min(1)).min(2).max(400)).max(2000).optional(),
      /** The request the run has reached, on a replay. */
      request: z.number().int().min(0).optional(),
    })
    .strict(),
  /** A grouped request begins (design turn 185b): its place among the run's requests and its blocks, so the margin darkens its bracket. */
  z
    .object({
      ...base,
      type: z.literal("audiobook.request"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      index: z.number().int().min(1),
      of: z.number().int().min(1),
      keys: z.array(z.string().min(1)).min(1).max(400),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.priced"),
      previews: z.array(z.object({ request: z.number().int().positive(), endpoint: z.string(), body: z.object({ model_id: z.string(), text: z.string(), voice_settings: z.record(z.number()).optional() }).strict() }).strict()).optional(),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      characters: z.number().int().min(0),
      estimatedMicroUsd: z.number().int().min(0),
      confirmationToken: z.string().min(1),
      /** Every cloud voice the words would go to, once each, with its share (R-17). */
      voices: z.array(
        z.object({ label: z.string().min(1), provider: z.string().min(1), characters: z.number().int().min(0), estimatedMicroUsd: z.number().int().min(0) }).strict(),
      ),
      /** What a first read through a slot-keeping reader adds (SPEC-046 R-14), a line a voice and vendor, said on the read that incurs it. Unbounded like `voices`: a chapter's voices are its cast's. */
      notices: z.array(z.string().min(1).max(512)).optional(),
      /** A chapter on Google's free plan the day cannot cover, as on `voice.audio`. */
      freePlan: FreePlanShortSchema.optional(),
      /** The requests the read makes, and as many as it would make a block a request (design turn 185a). */
      requests: z.number().int().min(0).optional(),
      perParagraph: z.number().int().min(0).optional(),
      groupingUnavailable: z.literal(true).optional(),
      /** The paragraphs a read asked to cast first will cast once the price is answered (design turn 198): the confirm's `Cast 2 paragraphs first`. */
      toCast: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.progress"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      block: z.string().min(1),
      outcome: z.enum(["made", "adopted", "flagged"]),
      reason: z.string().optional(),
      made: z.number().int().min(0),
      toMake: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.finished"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      outcome: z.enum(["read", "stopped", "unavailable", "failed", "refused"]),
      made: z.number().int().min(0),
      flagged: z.number().int().min(0),
      record: ChapterAudiobookSchema.optional(),
      reason: z.string().optional(),
    })
    .strict(),
  /**
   * The record written outside a run (SPEC-047 R-6, R-10): a block's direction set or cleared,
   * a chapter's directions accepted. The window that asked, and every other, takes the record
   * as a run's finished one — the newer wins — or hears why nothing was written.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.script"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** World-relative, under `exports/`. */
      output: z.string().min(1).optional(),
      lines: z.number().int().min(0).optional(),
      chapters: z.number().int().min(0).optional(),
      recorded: z.number().int().min(0).optional(),
      awaiting: z.number().int().min(0).optional(),
      /** Chapters whose cast is not current, so their lines could not be named. */
      notCast: z.number().int().min(0).optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.lines-staged"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** A row a file (R-39): the line it matched and its checks, or the one clause it was refused in. */
      rows: z
        .array(
          z
            .object({
              file: z.string().min(1),
              id: z.string().min(1).optional(),
              quote: z.string().optional(),
              words: z.enum(["match", "differ", "unchecked"]).optional(),
              differences: z.number().int().min(0).optional(),
              rmsDbfs: z.number().nullable().optional(),
              samplePeakDbfs: z.number().nullable().optional(),
              refused: z.string().min(1).optional(),
            })
            .strict(),
        )
        .max(400),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.lines-kept"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      kept: z.number().int().min(0),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * What a narrator switch would do (design turn 155h, SPEC-047 R-46), answering
   * `quote-audiobook-narrator`: blocks that go stale across the book, direction controls the
   * new reader would hold of those directed, the price of reading the book again, the takes
   * kept on the shelf. Flat numbers, so the event union stays within the declaration build.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.narrator-quote"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      stale: z.number().int().min(0).optional(),
      held: z.number().int().min(0).optional(),
      directed: z.number().int().min(0).optional(),
      estimatedMicroUsd: z.number().int().min(0).optional(),
      kept: z.number().int().min(0).optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /** A block heard as it would be read (R-45, R-46): the file to play, world-relative, or why not. */
  z
    .object({
      ...base,
      type: z.literal("audiobook.heard"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      file: z.string().min(1).optional(),
      cached: z.boolean().optional(),
      quote: z.object({ token: z.string().min(1), estimatedMicroUsd: z.number().int().nonnegative().safe(), parts: z.number().int().positive() }).strict().optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.take-staged"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      block: z.string().min(1),
      requestId: UlidSchema,
      /**
       * The file's own name and what it is, as brought in, and the checks on the prepared file
       * as the dialog shows them (SPEC-047 R-35) — figures and outcomes, never a refusal unless a
       * check is a hard incompatibility. Deliberately flat: the foundation's own report and
       * comparison schemas make the event union too large for the engine's declaration build.
       */
      file: z.string().min(1).optional(),
      durationSec: z.number().min(0).nullable().optional(),
      sampleRateHz: z.number().int().positive().nullable().optional(),
      channels: z.number().int().positive().nullable().optional(),
      rmsDbfs: z.number().nullable().optional(),
      samplePeakDbfs: z.number().nullable().optional(),
      noiseFloor: z.enum(["pass", "informational", "warning", "hard-incompatibility", "unavailable", "not-applicable"]).optional(),
      /** The words heard against the block's: `match`, `differ` with how many, or `unchecked`. */
      words: z.enum(["match", "differ", "unchecked"]).optional(),
      differences: z.number().int().min(0).optional(),
      /** Why the file cannot be a take, in one clause. */
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * The audiobook's credits as the page and the sheet draw them (design turn 252, SPEC-047
   * R-210 – R-213), answering `open-audiobook-credits` and `set-audiobook-credits`, and sent again
   * when a credits read ends. `refused` says in one clause why a write was not made.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.credits"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      credits: AudiobookCreditsViewSchema.optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.record"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      /** The write this answers, when it was named: a card's acceptance takes only its own answer. */
      requestId: UlidSchema.optional(),
      record: ChapterAudiobookSchema.optional(),
      /** Why the write was refused — a control the reader cannot express, prose that moved — when it was. */
      refused: z.string().min(1).optional(),
      /** How many controls a direction lost to its reader's row, when a whole chapter was accepted (R-10). */
      dropped: z.number().int().min(0).optional(),
    })
    .strict(),
  /**
   * A chapter's blocks grouped by beats (SPEC-047 R-172): how many blocks it had and has, and the
   * beats the director named — each with its first block, how many blocks it joined and their
   * expected seconds — or why nothing was grouped. The record itself is answered as `audiobook.record`.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.beats"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      requestId: UlidSchema.optional(),
      /** `grouping` when the director starts reading (design turn 201, rule 3), then how it ended. */
      outcome: z.enum(["grouping", "grouped", "unavailable", "refused", "failed"]),
      before: z.number().int().min(0).optional(),
      after: z.number().int().min(0).optional(),
      beats: z
        .array(z.object({ start: z.string().min(1), blocks: z.number().int().min(1), seconds: z.number().min(0), name: z.string().min(1).max(80).optional(), whose: z.string().min(1).max(120).optional() }).strict())
        .max(4000)
        .optional(),
      /** Beat starts the director named that the chapter does not hold, dropped and counted. */
      dropped: z.number().int().min(0).optional(),
      /** Beats begun where it named none: a scene break, a gap no join crosses, or the length cap. */
      cut: z.number().int().min(0).optional(),
      summary: z.string().optional(),
      reason: z.string().optional(),
    })
    .strict(),
  /**
   * The looks a book's chapters have chosen (design turn 193, SPEC-047 R-114), answered to the
   * window that asked: for each kit look, the chapters (by their number) that chose it, so a
   * picker can say `chapters 3, 5`. Nothing was changed or spent.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.looks"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      usage: z.record(z.string().min(1).max(120), z.array(z.number().int().min(0)).max(400)),
      coverage: z.array(ChapterReferenceCoverageSchema).optional(),
    })
    .strict(),
  /**
   * A picture suggested for a block (design turn 191a, SPEC-047 R-99), answered to the window that
   * asked: the prompt with who is in it, their look, the model, the ratio and the price — or why
   * not. Nothing was made or spent.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.picture-suggestion"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      suggestion: PictureSuggestionSchema.optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * Update prompt answered (design turn 193d, SPEC-047 R-146), to the window that asked: the prompt
   * with the changed people's clothing words rewritten from the look now chosen for this picture,
   * every other word as it was — or why not. Nothing was made or spent.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.picture-prompt"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      block: z.string().min(1).max(40),
      prompt: z.string().min(1).max(PICTURE_PROMPT_MAX).optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * A suggested picture on its way to its block (R-99): `making` while the Bench works, `made` with
   * the record it now stands in, or `failed` with its reason — held, never retried unasked.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.picture-made"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      block: z.string().min(1).max(40),
      state: z.enum(["making", "made", "failed"]),
      /** The Bench session the picture was made in, so a window can open it. */
      sessionId: z.string().min(1).optional(),
      record: ChapterAudiobookSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** `Illustrate this chapter` reading the chapter (design turn 191b, SPEC-047 R-101); replayed to a window that connects while it runs. */
  z.object({ ...base, type: z.literal("illustration.started"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema }).strict(),
  /**
   * The proposal (R-101), held until accepted or discarded and replayed to a window that connects:
   * where the pictures go and what each shows, priced and not made. Sent again with what is left
   * when an accepted run ends with a picture held or stopped.
   */
  z
    .object({
      ...base,
      type: z.literal("illustration.finished"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      outcome: z.enum(["proposed", "stopped", "unavailable", "failed"]),
      proposal: IllustrationProposalSchema.optional(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  z.object({ ...base, type: z.literal("audiobook.motion"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, block: z.string(), state: z.enum(["quoted", "making", "review", "chosen", "failed"]), quote: AudiobookMotionQuoteSchema.optional(), reason: z.string().optional() }).strict(),
  z.object({ ...base, type: z.literal("audiobook.word-timing"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, state: AudiobookWordTimingStateSchema }).strict(),
  z.object({ ...base, type: z.literal("audiobook.words"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, state: AudiobookWordsStateSchema }).strict(),
  /**
   * `Make 290 tall` (design turn 235a, SPEC-047 R-199): the book's missing Tall pictures made one at
   * a time, how many, how many landed, what was refused and why, as Illustrate's run says it.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.tall-progress"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      state: z.enum(["making", "done", "stopped"]),
      total: z.number().int().min(0),
      made: z.number().int().min(0),
      failed: z.array(z.object({ chapterId: SlugSchema, block: z.string().min(1).max(40), reason: z.string().min(1) }).strict()).max(500),
      /** The run was refused before it began, in one clause. */
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /** An accepted proposal made one picture at a time (design turn 191d, R-102): how many, what has landed, what was held and why. */
  z
    .object({
      ...base,
      type: z.literal("illustration.progress"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      progress: IllustrationProgressSchema,
      /** The run was refused before it began, in one clause. */
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * `Direct this chapter` (SPEC-047 R-10): the model asked for a direction per block in the
   * cast's discipline, every control checked against the block's reader; what verifies is
   * offered as one card, accepted whole through `accept-direction` or discarded in the window.
   * Nothing is written by the run itself.
   */
  /**
   * The door's answer (SPEC-047 R-29): what every chapter stands at, who reads, and what a
   * press would spend — or, when the door could not be read, no door and the reason, so the
   * window is never left opening.
   */
  z.object({ ...base, type: z.literal("audiobook.door"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, door: AudiobookDoorSchema.nullable(), refused: z.string().min(1).optional() }).strict(),
  /** The audiobook's web package (design turn 186e): where it was written and what it holds, or what stood in the way. */
  z
    .object({
      ...base,
      type: z.literal("audiobook.exported"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      result: z.union([
        z.object({ ok: z.literal(true), id: z.string().min(1), dir: z.string().min(1), file: z.string().min(1), chapters: z.number().int().min(1), pictures: z.number().int().min(0), bytes: z.number().int().min(0), joined: z.boolean(), scope: AudiobookScopeSchema.optional(), chapterIds: z.array(SlugSchema).min(1).optional() }).strict(),
        z.object({ ok: z.literal(false), blockers: z.array(z.string().min(1)).min(1) }).strict(),
      ]),
    })
    .strict(),
  /**
   * The world package for Arke Player (design turn 233c, SPEC-058 R-7): the ZIP written under
   * `exports/` with its length and digest and what it holds, or each thing that stood in the way.
   */
  z
    .object({
      ...base,
      type: z.literal("arke-player.exported"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      exportId: z.string().regex(/^ap_[0-9A-HJKMNP-TV-Z]{26}$/),
      result: z.union([
        z.object({
          ok: z.literal(true),
          file: z.string().min(1),
          bytes: z.number().int().min(0),
          sha256: z.string().regex(/^[0-9a-f]{64}$/),
          edition: z.string().min(1),
          chapters: z.number().int().min(0),
          pictures: z.number().int().min(0),
          book: z.boolean(),
          guide: z.boolean().optional(),
          /** A part's number after the edition it follows (236e). */
          part: z.number().int().min(1).optional(),
          /** A music production's tracks (SPEC-060 R-15). */
          tracks: z.number().int().min(0).optional(),
          /** An interactive movie's or a visual novel's package, read back route by route (245d, SPEC-058 R-89). */
          story: StoryExportMadeSchema.optional(),
          /**
           * What the read-back found (turn 276, SPEC-058 R-103): the package's schema and how many
           * files it holds. Absent on a result rebuilt from Publications' list after a reconnect.
           */
          schema: z.number().int().min(1).optional(),
          files: z.number().int().min(0).optional(),
        }).strict(),
        z.object({
          ok: z.literal(false),
          blockers: z.array(z.string().min(1)).min(1),
          /** A story's blockers with what clears each (245c); `blockers` says the same in words. */
          problems: z.array(StoryExportBlockerSchema).optional(),
        }).strict(),
      ]),
    })
    .strict(),
  /**
   * A world's guide alone made (SPEC-059 R-10, design turn 276g): the ZIP under `exports/`, what it
   * holds and what the read-back found, or each thing that stood in the way.
   */
  z
    .object({
      ...base,
      type: z.literal("guide-alone.exported"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      exportId: z.string().regex(/^ap_[0-9A-HJKMNP-TV-Z]{26}$/),
      result: z.union([
        z.object({
          ok: z.literal(true),
          file: z.string().min(1),
          bytes: z.number().int().min(0),
          sha256: z.string().regex(/^[0-9a-f]{64}$/),
          edition: z.string().min(1),
          characters: z.number().int().min(0),
          places: z.number().int().min(0),
          lore: z.number().int().min(0),
          schema: z.number().int().min(1).optional(),
          files: z.number().int().min(0).optional(),
        }).strict(),
        z.object({ ok: z.literal(false), blockers: z.array(z.string().min(1)).min(1) }).strict(),
      ]),
    })
    .strict(),
  /**
   * What Export → Arke Player would make of an interactive movie or a visual novel (design turn
   * 245a – 245c, SPEC-058 R-89), read the way the export reads it; or none, and why.
   */
  z.object({ ...base, type: z.literal("story.export-state"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, state: StoryExportStateSchema.nullable(), refused: z.string().min(1).optional() }).strict(),
  /** The audiobook's video (design turn 197e): the files made and how many chapters were encoded, or what stood in the way. */
  z
    .object({
      ...base,
      type: z.literal("audiobook.video-exported"),
      /** Absent on a render resumed after a restart, which no window asked for. */
      requestId: UlidSchema.optional(),
      worldId: UlidSchema,
      productionId: SlugSchema,
      exportId: z.string().min(1),
      result: AudiobookVideoResultSchema,
    })
    .strict(),
  /** What a video render would make (design turn 197a): each chapter read whole and whether it is already rendered, and this machine's rates. */
  z.object({ ...base, type: z.literal("audiobook.video-state"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, state: AudiobookVideoStateSchema.nullable(), refused: z.string().min(1).optional() }).strict(),
  /** A character's lines to choose a voice line from (SPEC-059 R-6), in manuscript order. */
  z.object({ ...base, type: z.literal("guide.voice-lines"), requestId: UlidSchema, worldId: UlidSchema, character: SlugSchema, lines: z.array(GuideVoiceLineSchema), refused: z.string().min(1).optional() }).strict(),
  /**
   * Draft's progress (SPEC-059 R-40): the entry being drafted and the chapter it is drafted up to,
   * then, with `finished`, how many were drafted of how many and why the last that failed did. Each
   * description reaches the Guide through the world's snapshot; this says only where the run is.
   */
  z
    .object({
      ...base,
      type: z.literal("guide.drafting"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      of: z.number().int().min(0),
      done: z.number().int().min(0),
      failed: z.number().int().min(0),
      entry: z.object({ entryKind: z.enum(["characters", "locations", "factions"]), id: SlugSchema }).strict().optional(),
      /** The chapter of the meeting, as the Guide numbers it. */
      chapter: z.number().int().min(1).optional(),
      finished: z.boolean(),
      reason: z.string().min(1).optional(),
    })
    .strict(),
  /** The world's web packages, newest first (design turn 186e). */
  z
    .object({
      ...base,
      type: z.literal("web-packages.listed"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      packages: z.array(z.object({
        /** `comic` is one of a graphic novel's files, its CBZ, PDF or EPUB (design turn 276 rule 7). */
        kind: z.enum(["interactive", "visual-novel", "audiobook", "audiobook-chapters", "audiobook-video", "arke-player", "comic"]),
        productionId: SlugSchema,
        title: z.string(),
        dir: z.string().min(1),
        exportedAt: z.string().min(1),
        scope: AudiobookScopeSchema.optional(),
        chapterIds: z.array(SlugSchema).min(1).optional(),
        /** An Arke Player package (turn 233e): the export that made it, its file under `exports/`, its length and its SHA-256 to copy. */
        exportId: z.string().min(1).optional(),
        file: z.string().min(1).optional(),
        bytes: z.number().int().min(0).optional(),
        sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
        /** What it holds, as Publications says it: `12 chapters · 131 pictures · the book`. */
        holds: z.string().optional(),
        /** The same as numbers, so a window that lost the export's answer shows the package it made. */
        chapters: z.number().int().min(0).optional(),
        pictures: z.number().int().min(0).optional(),
        book: z.boolean().optional(),
        /** Whether it carries the world's guide (SPEC-059 R-15). */
        guide: z.boolean().optional(),
        /** What an Arke Player release held, so Release knows what the next part follows (SPEC-058 R-43). */
        release: ArkePlayerReleaseSchema.optional(),
        /** A music production's package (SPEC-060 R-15): its tracks and how long they play. */
        tracks: z.number().int().min(0).optional(),
        durationMs: z.number().int().min(0).optional(),
        /** A story's package (SPEC-058 R-89): its scenes, the routes read back and its endings. */
        story: StoryExportMadeSchema.optional(),
      }).strict()),
      /**
       * The exports still being made on this machine, by id: a window that lost an export's answer
       * in a reconnect, and finds no package, knows from this whether to wait or say it ended.
       */
      running: z.array(z.string().min(1)).max(1000).optional(),
    })
    .strict(),
  /** The book as a listener hears it (design turn 186), answered to the window that asked; or none, and why. */
  z.object({ ...base, type: z.literal("story.editions"), requestId: UlidSchema, editions: z.array(StoryEditionSchema), error: z.string().optional() }).strict(),
  z.object({ ...base, type: z.literal("story.published"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, result: StoryPublishResultSchema }).strict(),
  z.object({ ...base, type: z.literal("audiobook.listening"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, listening: AudiobookListeningSchema.nullable(), refused: z.string().min(1).optional() }).strict(),
  /** Arke's timing for a chapter (design turn 187b, R-86), answered to the window that asked; or none, and why. */
  z
    .object({
      ...base,
      type: z.literal("audiobook.timing-proposal"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      proposal: TimingProposalSchema.nullable(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * The chapter's mix rendered (design turn 187, R-85): the world-relative file, how long it is and
   * where on the chapter's clock it starts; or none, and why, in one clause.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.mix"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      mix: z.object({ file: z.string().min(1), seconds: z.number().min(0), from: z.number().min(0) }).strict().nullable(),
      issues: z.array(z.string()).optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /** What of an episode's mix has been heard (issue 1882), or null while nothing of the mix as it is has been. */
  z.object({ ...base, type: z.literal("audio-studio.heard"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema,
    heard: AudioHeardSchema.nullable() }).strict(),
  z.object({ ...base, type: z.literal("audio-studio.state"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema,
    studio: AudioStudioSnapshotSchema.nullable(), source: AudioSourceSchema.nullable(), waveform: AudioWaveformSchema.optional(), refused: z.string().optional() }).strict(),
  /**
   * The book read as one run (SPEC-047 R-16..R-18): started under the run's request (a cloned
   * voice's consent is asked under it), priced once for every chapter's cloud blocks, a chapter
   * at a time — each chapter's own events say how far it is — and finished with the counts.
   */
  z
    .object({
      ...base,
      type: z.literal("audiobook.book-started"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** The chapters with something to make, of the chapters with prose. */
      chapters: z.number().int().min(0),
      blocks: z.number().int().min(0),
      /** On a replay, how many chapters the book is past, so a window that rejoins is not told `0 of 0` until the next chapter ends. */
      done: z.number().int().min(0).optional(),
      replayed: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.book-priced"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapters: z.number().int().min(0),
      blocks: z.number().int().min(0),
      cloudBlocks: z.number().int().min(0),
      characters: z.number().int().min(0),
      estimatedMicroUsd: z.number().int().min(0),
      confirmationToken: z.string().min(1),
      voices: z.array(AudiobookPriceLineSchema),
      /** As on `audiobook.priced`: a first read's clone charge, a line a voice and vendor, across the book's chapters. Unbounded like `voices`. */
      notices: z.array(z.string().min(1).max(512)).optional(),
      /** As on `audiobook.priced`: the book weighed whole against Google's free day. */
      freePlan: FreePlanShortSchema.optional(),
      /** As on `audiobook.priced`: the requests the book makes, and a block a request. */
      requests: z.number().int().min(0).optional(),
      perParagraph: z.number().int().min(0).optional(),
      groupingUnavailable: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.book-progress"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      /** Chapters finished so far, of the chapters the run set out to read. */
      done: z.number().int().min(0),
      chapters: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("audiobook.book-finished"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      outcome: z.enum(["read", "stopped", "unavailable", "failed"]),
      /** Chapters read to the end, and chapters refused under `cast` and left for their rows to say why. */
      chaptersRead: z.number().int().min(0),
      chaptersRefused: z.number().int().min(0),
      made: z.number().int().min(0),
      flagged: z.number().int().min(0),
      reason: z.string().optional(),
    })
    .strict(),
  /** Directions re-checked against changed readers (SPEC-047 R-13): how many controls were dropped, across how many chapters. */
  z
    .object({ ...base, type: z.literal("audiobook.conformed"), worldId: UlidSchema, productionId: SlugSchema, dropped: z.number().int().min(0), held: z.number().int().min(0).optional(), chapters: z.number().int().min(0) })
    .strict(),
  z
    .object({ ...base, type: z.literal("direction.started"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("direction.finished"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      outcome: z.enum(["directed", "stopped", "unavailable", "failed"]),
      /** The prose the directions were made for, carried back on acceptance. */
      hash: z.string().min(1).optional(),
      chapterVersion: z.number().int().min(1).optional(),
      directed: z.number().int().min(0),
      /** Blocks the model did not address, and controls its reader could not express, dropped and counted. */
      dropped: z.number().int().min(0),
      /** The model's one or two sentences on what it did, said on the card. */
      summary: z.string().optional(),
      proposed: z.record(z.string().min(1), AudiobookDirectionInputSchema).optional(),
      /** The proposal's own name (codex on PR 1476): echoed on acceptance, so what it carries besides its directions goes only with it. */
      proposalId: z.string().min(1).max(64).optional(),
      /** The lines the proposal casts first (design turn 184a, SPEC-047 R-54): written only when it is accepted. */
      cast: z.object({ lines: z.number().int().min(0), speakers: z.number().int().min(0) }).strict().optional(),
      /** The cast itself, so a window draws the proposal on the blocks that cast makes, not on the ones the record's cast makes (codex on PR 1479). */
      castRecord: ChapterVoicesSchema.optional(),
      /** Speaker notes drafted from the sheets for speakers with none (R-54); written on acceptance, never over an author's. */
      speakerNotes: z.record(z.string().min(1).max(120), z.string().min(1).max(PERFORMANCE_NOTE_MAX)).optional(),
      reason: z.string().optional(),
    })
    .strict(),
  /** What `Direct this chapter` would read (design turn 184a, R-51), or why it cannot run. */
  z
    .object({
      ...base,
      type: z.literal("direction.reads"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
      requestId: UlidSchema,
      reads: DirectionReadsSchema.optional(),
      refused: z.string().min(1).optional(),
    })
    .strict(),
  /** Speaker notes drafted from the sheets (design turn 184c, R-54): how many, or why not. */
  z
    .object({
      ...base,
      type: z.literal("audiobook.speaker-notes"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      drafted: z.number().int().min(0),
      refused: z.string().min(1).optional(),
    })
    .strict(),

  /**
   * A manuscript read for import (turn 131): what the file holds, before anything is written —
   * or why it could not be read. Held by request until imported or cancelled.
   */
  z
    .object({
      ...base,
      type: z.literal("manuscript.read-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      fileName: z.string().min(1).optional(),
      words: z.number().int().min(0).optional(),
      chapters: z.array(z.object({ title: z.string().min(1), words: z.number().int().min(0) }).strict()).optional(),
      /** The style that started chapters, as the sheet names it; absent for a document with none. */
      headingLevel: z.string().min(1).optional(),
      /** Headings above the chapter level, the book's name or a part's, left out and counted. */
      leftOut: z.number().int().min(0).optional(),
      /** Every level the document uses, with its count and whether chapters were found at it: the sheet's segment. */
      levels: z
        .array(z.object({ level: z.enum(["title", "subtitle", "heading1", "heading2", "document"]), label: z.string().min(1), count: z.number().int().min(0), chosen: z.boolean() }).strict())
        .optional(),
      /** Footnote and endnote references, not carried and said so. */
      notes: z.number().int().min(0).optional(),
      /** Hyperlinks, their labels kept and their targets not, said so. */
      links: z.number().int().min(0).optional(),
      /** The picker was closed without a file: no action, and the sheet closes. */
      cancelled: z.literal(true).optional(),
      /** The highest order there is: the chapters would follow it. */
      after: z.number().int().min(0).optional(),
      reason: z.string().optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("manuscript.import-result"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      created: z.number().int().min(0).optional(),
      after: z.number().int().min(0).optional(),
      reason: z.string().optional(),
    })
    .strict(),

  /**
   * One file handed to a genesis conversation. Outcome rather than two event types: there is
   * no world yet, so there is no artifact to name and nothing to look up — a chip and, when it
   * would not go, the reason, is the whole of what the screen can say.
   */
  z
    .object({
      ...base,
      type: z.literal("genesis.attachment"),
      genesisId: z.string().min(1),
      name: z.string().min(1),
      kind: ArtifactKindSchema,
      outcome: z.enum(["waiting", "refused"]),
      reason: z.string().optional(),
    })
    .strict(),

  /**
   * A file World Chat would not take (#70 §13.2).
   *
   * Only the refusal travels. An attachment that lands is already in the conversation's own
   * event log and arrives on the next workspace load, so announcing it here as well would give
   * the screen two sources for one fact — and they would eventually disagree. A refusal has no
   * such home: nothing was written, so if this does not say it, nothing does.
   */
  /**
   * Whether a line sent into a conversation was taken as a turn, answered for its `requestId`
   * (PR 1232). The coordinator can decline a send without appending anything — a turn already
   * running from another window, the conversation gone — and nothing durable records that, so a
   * screen holding the line (the chapter's selection menu) would otherwise have to infer it from
   * a transcript that is only ever the last few messages.
   */
  z
    .object({
      ...base,
      type: z.literal("world-chat.create-result"),
      worldId: z.string().min(1),
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema.optional(),
      detail: z.string().optional(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("world-chat.send-result"),
      conversationId: z.string().min(1),
      requestId: z.string().min(1),
      admitted: z.boolean(),
      /** The turn the line became, when taken: the transcript names it, so a screen can tell its own line from the same words said again. */
      turnId: z.string().min(1).optional(),
      /**
       * What refused a line not taken, as a label for "Not sent · …" beneath the box the line goes
       * back to (issue 3442): `a reply is running`, `world closed`. Absent on an older coordinator.
       */
      detail: z.string().min(1).max(200).optional(),
    })
    .strict(),
  z.object({ ...base, type: z.literal("world-chat.input-result"), worldId: z.string().min(1),
    conversationId: z.string().min(1), requestId: z.string().min(1), admitted: z.boolean(),
    detail: z.string().optional(), uncertain: z.boolean().optional(), queue: WorldChatInputQueueViewSchema.optional() }).strict(),

  z
    .object({
      ...base,
      type: z.literal("world-chat.upload-result"),
      requestId: z.string().min(1),
      worldId: z.string().min(1),
      conversationId: z.string().min(1),
      reason: z.string().optional(),
    }).strict(),

  z.object({ ...base,
      type: z.literal("world-chat.attachment-refused"),
      conversationId: z.string().min(1),
      name: z.string().min(1),
      reason: z.string().min(1),
    })
    .strict(),

  /**
   * A wrap-up the coordinator would not perform (#70 §11.3).
   *
   * Like a refused attachment, this has no durable home: a refused wrap-up writes nothing, closes
   * nothing and leaves the conversation exactly as it was, so the next workspace load carries no
   * trace of it. Without this the refusal reached only the log, and the screen — which had already
   * moved to the proposals it was promised — showed an empty list. That is the same thing a
   * broken button looks like.
   *
   * `reason` is the machine-readable why; `detail` is already the words to show.
   *
   * `requestId` names the attempt this answers. Events reach every connected client, and two
   * windows on one conversation would otherwise have the second one's refusal settle the first
   * one's wrap-up — freeing a screen whose proposals are still being written.
   */
  z
    .object({
      ...base,
      type: z.literal("world-chat.wrap-up-refused"),
      conversationId: z.string().min(1),
      requestId: z.string().min(1),
      reason: z.enum([
        "stale",
        "nothing-to-carry",
        "materialise",
        "too-many",
        "in-flight",
        "look-already-proposed",
        "leftovers",
        "unknown",
      ]),
      detail: z.string().min(1).max(300),
    })
    .strict(),

  /**
   * What the studio is doing, while it is doing it (#70 §15.3).
   *
   * A turn takes as long as a model takes, and until this existed the screen showed nothing at
   * all for the whole of it — which is exactly what having sent nothing looks like. Transient by
   * design: it has no durable home and needs none, because a finished turn is described by its
   * receipts and its reply, not by what it was doing halfway through.
   *
   * `label` is already the words to show. The raw tool summary never crosses this boundary: those
   * strings name entities, and R-18 reserves that for coordinator-computed receipts.
   */
  z
    .object({
      ...base,
      type: z.literal("world-chat.progress"),
      conversationId: z.string().min(1),
      label: z.string().min(1).max(120),
    })
    .strict(),

  /** Export lifecycle (SPEC-013 R-21): progress, and a terminal status with the output path. */
  z
    .object({
      ...base,
      type: z.literal("export.progress"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /** Set when this export is one episode's deliverable (SPEC-023 R-24, issue #396). */
      episodeId: z.string().optional(),
      exportId: z.string().min(1),
      status: z.enum(["running", "done", "cancelled", "failed"]),
      /** The source record snapshot captured when this export began, for current readiness. */
      sourceFingerprint: z.string().min(1).max(200).optional(),
      filmDelivery: FilmDeliveryReviewSchema.optional(),
      deliveryKind: z.enum(["video", "manuscript", "interactive", "audiobook-video"]).optional(),
      percent: z.number().min(0).max(100),
      /** An audiobook video's place (design turn 197d): the chapter in hand and the length done, for Activity. */
      video: AudiobookVideoProgressSchema.optional(),
      /** What Activity calls the export and the step in hand (233b): `Arke Player · The Ledger of Nights`, `Fitting pictures · 54 of 131`. */
      label: z.string().min(1).max(200).optional(),
      step: z.string().min(1).max(200).optional(),
      output: z.string().nullable(),
      /** The subtitle sidecar delivered beside the video, when one was (SPEC-038 R-27). */
      sidecar: z.string().optional(),
      /** How big the film it made is, once it is made (issue 3354): a copy made to fit a size says what it came to. */
      bytes: z.number().int().min(0).optional(),
      error: z.string().nullable(),
    })
    .strict(),

  z.object({ ...base, type: z.literal("editor-effect.analysis"), worldId: UlidSchema, productionId: SlugSchema,
    analysis: EffectAnalysisProjectionSchema.nullable() }).strict(),
  /** First-run environment verification (SPEC-016 R-2, D4): checked once, reported plainly. */
  z
    .object({
      ...base,
      type: z.literal("env.check"),
      pathBudgetOk: z.boolean(),
      pathBudgetDetail: z.string().nullable(),
      diskFreeMb: z.number().int().nullable(),
      nativeIndexOk: z.boolean(),
      nativeIndexDetail: z.string().nullable(),
    })
    .strict(),
  /** Desktop-owned update lifecycle (SPEC-016 R-12, R-13). */
  z
    .object({
      ...base,
      type: z.literal("update.status"),
      update: UpdateStateSchema,
    })
    .strict(),
  /** A diagnostics bundle, already through the redaction boundary (SPEC-016 R-15, D9). */
  z.object({ ...base, type: z.literal("diagnostics.ready"), bundle: z.string() }).strict(),
  /**
   * The derived findings snapshot (SPEC-032 R-33): re-derived when any source changes, at most
   * once per tick, and broadcast only when what it states has changed. Replayed to a fresh
   * connection like held permissions are, so a reloading client is never blind until the next
   * change. Transient — never journalled.
   */
  z
    .object({ ...base, type: z.literal("diagnostics.snapshot"), snapshot: DiagnosticsSnapshotSchema })
    .strict(),
  /**
   * What the grouped-read probe found (design turn 185): the blocks read, and for each packing
   * the request's outcome and HTTP status, the audio's length, and what the local transcriber
   * heard, beside the turns that were sent — so a person can listen and choose. Files are
   * world-relative under the world's folder, kept for listening; nothing is filed as a take.
   */
  z
    .object({
      ...base,
      type: z.literal("probe.grouped-read"),
      requestId: UlidSchema,
      worldId: UlidSchema.optional(),
      /** The world's folder name, so a script can say where the files are. */
      worldFolder: z.string().optional(),
      outcome: z.enum(["succeeded", "failed", "refused"]),
      reason: z.string().optional(),
      voice: z.object({ provider: z.string().min(1), model: z.string().min(1), voiceId: z.string().min(1), label: z.string().optional() }).strict().optional(),
      blocks: z.array(z.object({ key: z.string(), who: z.string(), text: z.string() }).strict()).optional(),
      variants: z
        .array(
          z
            .object({
              id: z.enum(["A", "B", "C"]),
              packing: z.enum(["full", "deltas", "merged"]),
              outcome: z.enum(["succeeded", "failed", "not sent"]),
              turns: z.array(z.object({ text: z.string(), instructions: z.string().optional() }).strict()),
              jobId: z.string().optional(),
              httpStatus: z.number().int().optional(),
              reason: z.string().optional(),
              seconds: z.number().nonnegative().optional(),
              file: z.string().optional(),
              transcript: z.string().optional(),
              /** Why no transcript: no local transcriber, or it failed. */
              transcriptUnavailable: z.string().optional(),
              costMicroUsd: z.number().int().nonnegative().nullable().optional(),
            })
            .strict(),
        )
        .optional(),
    })
    .strict(),

  /** The sidecar's four degradation states, each with its copy (SPEC-011 §2.10). */
  z
    .object({
      ...base,
      type: z.literal("voice.sidecar"),
      state: z.enum(["not-started", "downloading", "unavailable", "ready"]),
      detail: z.string(),
      runtime: VoiceRuntimeStatusSchema.nullable().optional(),
    })
    .strict(),

  z
    .object({
      ...base,
      type: z.literal("take.recorded"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      take: TakeSchema,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("review.recorded"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      review: ReviewDecisionSchema,
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("selection.changed"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      shotId: ShotIdSchema,
      selection: ShotSelectionSchema,
    })
    .strict(),

  z.object({ ...base, type: z.literal("ledger.appended"), entry: LedgerEntrySchema }).strict(),

  /** Provider configuration or validation changed — the full set, never a patch (SPEC-008 R-2, R-3). */
  z
    .object({ ...base, type: z.literal("provider.status"), providers: z.array(ProviderStatusSchema) })
    .strict(),
  /**
   * An external tool's presence or sign-in changed (issue #137). Separate from provider.status
   * because it changes on its own schedule — a token expiring, a login finishing minutes after
   * it started — and carries what to do about it rather than only whether it works.
   */
  z
    .object({ ...base, type: z.literal("provider.tool-status"), tools: z.array(ProviderToolStatusSchema) })
    .strict(),
  /**
   * The vendor sign-in surface, whole each time (SPEC-030). Whole deliberately: a renderer
   * that merged patches could hold a vendor list no harness ever reported.
   */
  z.object({ ...base, type: z.literal("vendor-auth.status"), auth: VendorAuthStatusSchema }).strict(),
  /** Routing defaults or their faults changed (SPEC-008 R-20, §2.7). */
  z
    .object({
      ...base,
      type: z.literal("routing.changed"),
      routing: RoutingDefaultsSchema,
      faults: z.array(RoutingFaultSchema),
      /** Cleared local defaults travel with the change that can retire one (SPEC-033 R-66). */
    })
    .strict(),
  /**
   * Which models this studio offers changed. Faults ride along because switching one off can
   * strand a routing default, and the two are read together (SPEC-008 §2.7).
   */
  z
    .object({
      ...base,
      type: z.literal("models.changed"),
      models: ModelAvailabilitySchema,
      faults: z.array(RoutingFaultSchema),
    })
    .strict(),
  /** Correlated result of preparing a subject-bound Bench session. */
  z
    .object({
      ...base,
      type: z.literal("bench.subject-opened"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      sessionId: SessionIdSchema.nullable(),
      reason: z.string().optional(),
    })
    .strict(),
  z.object({ ...base, type: z.literal("bench.reference-used"), worldId: UlidSchema, sessionId: SessionIdSchema,
    takeId: TakeIdSchema, requestId: UlidSchema, accepted: z.boolean(), reason: z.string().optional() }).strict(),
  /** Correlated result of filing a subject take into production. */
  z
    .object({
      ...base,
      type: z.literal("bench.subject-accepted"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      takeId: TakeIdSchema,
      requestId: UlidSchema,
      accepted: z.boolean(),
      reason: z.string().optional(),
    })
    .strict(),
  /** What a take's Delete would remove, by name and size; `reason` instead when it cannot go. */
  z
    .object({
      ...base,
      type: z.literal("bench.take-files"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      takeId: TakeIdSchema,
      requestId: UlidSchema,
      files: z.array(z.object({ name: z.string().min(1), bytes: z.number().int().nonnegative() }).strict()),
      reason: z.string().optional(),
    })
    .strict(),
  /**
   * Correlated result of following a take's spot (design turn 297c): the take's frames as
   * stretches (followed, to check, not followed), eight frames up close as one picture (before on
   * the top row, after below, each `crop` wide), and which frames they are; or why not.
   */
  z
    .object({
      ...base,
      type: z.literal("bench.spot-followed"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
      frames: z.number().int().min(1).optional(),
      runs: z.array(BenchFollowRunSchema).max(BENCH_FOLLOW_FRAMES_MOST).optional(),
      crops: z.array(z.object({ frame: z.number().int().min(0), state: BenchFollowStateSchema }).strict()).max(8).optional(),
      sprite: z.string().startsWith("data:image/jpeg;base64,").max(400_000).optional(),
      reason: z.string().optional(),
    })
    .strict(),
  /** Correlated result of fixing a spot (design turn 297): the new take, or why not in one clause. */
  z
    .object({
      ...base,
      type: z.literal("bench.spot-fixed"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema.optional(),
      reason: z.string().optional(),
    })
    .strict(),
  /** Correlated result of deleting a take; a refusal carries its one clause. */
  z
    .object({
      ...base,
      type: z.literal("bench.take-deleted"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      takeId: TakeIdSchema,
      requestId: UlidSchema,
      deleted: z.boolean(),
      reason: z.string().optional(),
    })
    .strict(),
  /** The enhancer's answer: the rewritten prompt, or null with why not (never silence). */
  z
    .object({
      ...base,
      type: z.literal("bench.brief-enhanced"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      prompt: z.string().nullable(),
      reason: z.string().optional(),
    })
    .strict(),

  /**
   * The lyrics helper's answer: the draft, or null with why not (never silence).
   *
   * A draft, deliberately — not an edit. It lands in a dialog beside the words the author
   * already has, and only replaces them by their hand (design turn 73).
   */
  z
    .object({
      ...base,
      type: z.literal("bench.lyrics-drafted"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      lyrics: z.string().nullable(),
      reason: z.string().optional(),
    })
    .strict(),
  /** A track's lyrics, drafted by the lyricist (SPEC-060 R-7): shown with Use these words, written only then. */
  z.object({ ...base, type: z.literal("music.lyrics-drafted"), worldId: UlidSchema, productionId: SlugSchema, trackId: SlugSchema, requestId: UlidSchema, lyrics: z.string().nullable(), reason: z.string().optional() }).strict(),
  /** Where each of a music production's tracks is heard in the world's other productions (SPEC-060 R-14), by track id. */
  z.object({ ...base, type: z.literal("music.heard-in"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, tracks: z.record(SlugSchema, z.array(MusicHeardRowSchema)) }).strict(),
  /**
   * Play all (SPEC-060 R-8): the album rendered as the export renders it, one world file, with
   * where each track starts in it; or why it could not be made.
   */
  z.object({
    ...base,
    type: z.literal("music.rendered"),
    worldId: UlidSchema,
    productionId: SlugSchema,
    requestId: UlidSchema,
    result: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), file: z.string().min(1).max(1000), durationMs: z.number().int().min(0), starts: z.array(z.object({ trackId: SlugSchema, atMs: z.number().int().min(0) }).strict()) }).strict(),
      z.object({ ok: z.literal(false), reason: z.string().max(2000) }).strict(),
    ]),
  }).strict(),
  /**
   * A music production's takes (SPEC-060 R-9, R-10): every take of its Bench session, by the
   * track that asked for it. Answers `read-music-takes`, and is said again, with a null requestId,
   * whenever the session moves, so a queued take is seen to finish.
   */
  z.object({ ...base, type: z.literal("music.takes"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema.nullable(), takes: z.array(MusicTakeViewSchema) }).strict(),
  /** A world audio file's waveform (238j, 238k), or why it could not be read. */
  z.object({ ...base, type: z.literal("music.waveform"), worldId: UlidSchema, requestId: UlidSchema, file: z.string().min(1).max(1000), waveform: MusicWaveformSchema.nullable(), reason: z.string().max(500).optional() }).strict(),
  /** Saved bench setups changed (issue 305 §3): the whole list rides, it is small. */
  z.object({ ...base, type: z.literal("presets.changed"), presets: z.array(BenchPresetSchema) }).strict(),
  /** Rolling spend re-evaluated on a ledger append or a settings change (SPEC-008 R-19, D10). */
  z.object({ ...base, type: z.literal("spend.status"), spend: SpendStatusSchema }).strict(),
  z
    .object({
      ...base,
      type: z.literal("background-notifications.changed"),
      preference: BackgroundNotificationPreferenceSchema,
    })
    .strict(),
  /** What Activity's panel remembers, after either mark (SPEC-014 R-25). */
  z.object({ ...base, type: z.literal("activity.seen"), seen: ActivitySeenSchema }).strict(),
  /** The Arke account moved: a handoff begun, come back or refused, a sign-out (design turn 151). */
  z.object({ ...base, type: z.literal("account.changed"), account: AccountStateSchema }).strict(),
  z.object({ ...base, type: z.literal("creator-publishing.changed"), worldId: UlidSchema, requestId: UlidSchema.optional(), state: CreatorPublishingStateSchema }).strict(),
  z
    .object({
      ...base,
      type: z.literal("appearance.changed"),
      preference: ThemePreferenceSchema,
    })
    .strict(),
  /** Local runtime detection completed (SPEC-008 R-22, D12). */
  z.object({ ...base, type: z.literal("runtime.status"), runtime: LocalRuntimeStatusSchema }).strict(),
  z.object({ ...base, type: z.literal("local-ai.residency"), residency: z.array(ModelResidencySchema) }).strict(),
  /**
   * What harnesses exist here and which one is chosen, together in one message. Sending them
   * separately would let a screen hold a choice the availability no longer supports — exactly
   * the state this feature exists to prevent.
   */
  z.object({ ...base, type: z.literal("harness.status"), harness: HarnessStatusSchema }).strict(),
  /** The ComfyUI engine and its recipes, whole each time (SPEC-021 §2.12). */
  z.object({ ...base, type: z.literal("comfyui.status"), comfyui: ComfyUiStatusSchema }).strict(),
  z.object({ ...base, type: z.literal("ollama.status"), ollama: OllamaRuntimeStatusSchema }).strict(),
  z.object({ ...base, type: z.literal("ace-music.status"), aceMusic: AceMusicRuntimeStatusSchema }).strict(),
  z.object({ ...base, type: z.literal("storage.health"), health: StorageHealthSnapshotSchema }).strict(),
  z.object({ ...base, type: z.literal("system.resources"), resources: SystemResourcesSchema }).strict(),
  z.object({ ...base, type: z.literal("extensions.changed"), catalogue: ExtensionCatalogueSchema, manifest: ModelManifestSchema.optional() }).strict(),
  z.object({ ...base, type: z.literal("recovery.history"), history: RecoveryHistorySnapshotSchema }).strict(),
  z.object({ ...base, type: z.literal("recovery.notice"), notice: RecoveryNoticeSchema }).strict(),
  z.object({ ...base, type: z.literal("recovery.policy"), policy: RecoveryPolicySnapshotSchema }).strict(),
  z.object({ ...base, type: z.literal("recovery.command-result"), result: RecoveryCommandResultSchema }).strict(),
  z.object({ ...base, type: z.literal("recovery.action-result"), result: RecoveryActionResultSchema }).strict(),
  z.object({ ...base, type: z.literal("recovery.history-page"), requestId: UlidSchema, page: RecoveryHistoryPageSchema }).strict(),
  /** Estimate-versus-actual divergence crossed the drift threshold (SPEC-008 R-13, §2.11). */
  z.object({ ...base, type: z.literal("manifest.drift"), reports: z.array(ManifestDriftSchema) }).strict(),

  /** Agent progress in product language: canon checks, drafting steps (SPEC-005 R-15). */
  z
    .object({
      ...base,
      type: z.literal("authoring.progress"),
      worldId: UlidSchema,
      proposalId: ProposalIdSchema,
      line: z.string().min(1),
    })
    .strict(),
  /** Authoring session lifecycle over a proposal — endings always carry a reason (SPEC-005 R-13). */
  z
    .object({
      ...base,
      type: z.literal("authoring.status"),
      worldId: UlidSchema,
      proposalId: ProposalIdSchema,
      status: z.enum(["running", "completed", "cancelled", "timeout", "budget-exceeded", "failed"]),
      detail: z.string().optional(),
    })
    .strict(),
  /**
   * One turn of the conversation over a proposal: the user's instruction going in, the gate's
   * reply coming back. The proposal's session persists between turns, so chat surfaces are a
   * running conversation with the same agent, not a series of strangers.
   */
  z
    .object({
      ...base,
      type: z.literal("authoring.turn"),
      worldId: UlidSchema,
      proposalId: ProposalIdSchema,
      role: z.enum(["user", "gate"]),
      text: z.string().min(1),
    })
    .strict(),
  /** Local-runtime setup progress: one event per change, the whole picture each time. */
  z.object({ ...base, type: z.literal("setup.status"), setup: SetupStatusSchema }).strict(),
  z.object({ ...base, type: z.literal("adapters.changed"), adapters: AdapterLibraryStateSchema }).strict(),
  /** Genesis conversation turns — before any world exists, in the sandbox (SPEC-005). */
  z.object({
    ...base, type: z.literal("genesis.loaded"), genesisId: z.string().min(1), revision: z.number().int().nonnegative().optional(),
    conversationId: ConversationIdSchema, worldId: UlidSchema.optional(),
    founding: z.boolean().optional(),
    frozenModels: ModelChoicesSchema.optional(),
    frozenGenerateImages: z.boolean().optional(),
    formHandoff: z.enum(["pending", "completed"]).optional(),
    turns: z.array(z.object({ id: z.string(), role: z.enum(["user", "gate"]), text: z.string(), at: IsoDateTimeSchema }).strict()),
    blueprint: GenesisBlueprintSchema,
    attachments: z.array(z.object({ name: z.string(), kind: ArtifactKindSchema }).strict()),
    status: z.enum(["running", "completed", "failed"]), detail: z.string().optional(),
  }).strict(),
  z.object({ ...base, type: z.literal("genesis.discarded"), genesisId: z.string().min(1) }).strict(),
  z.object({ ...base, type: z.literal("genesis.review"), genesisId: z.string().min(1), requestId: z.string().min(1).optional(), review: GenesisContentReviewSchema }).strict(),
  z.object({ ...base, type: z.literal("genesis.chat-result"), genesisId: z.string().min(1), requestId: z.string().min(1), accepted: z.boolean(), detail: z.string().optional() }).strict(),
  z.object({ ...base, type: z.literal("genesis.review-error"), genesisId: z.string().min(1), area: z.enum(["content", "readiness", "voices"]), requestId: z.string().min(1).optional(), detail: z.string() }).strict(),
  z.object({ ...base, type: z.literal("genesis.image-error"), genesisId: z.string().min(1), detail: z.string() }).strict(),
  z.object({ ...base, type: z.literal("genesis.images"), genesisId: z.string().min(1), images: GenesisImagesSchema }).strict(),
  z.object({ ...base, type: z.literal("genesis.voices"), genesisId: z.string().min(1), voices: GenesisVoicesSchema }).strict(),
  z.object({ ...base, type: z.literal("genesis.readiness"), genesisId: z.string().min(1), review: GenesisReadinessSchema }).strict(),
  z.object({ ...base, type: z.literal("genesis.import-error"), genesisId: z.string().min(1), detail: z.string() }).strict(),
  z.object({ ...base, type: z.literal("genesis.imports"), genesisId: z.string().min(1), imports: GenesisImportsSchema }).strict(),
  z
    .object({
      ...base,
      type: z.literal("genesis.turn"),
      genesisId: z.string().min(1),
      messageId: z.string().optional(),
      role: z.enum(["user", "gate"]),
      text: z.string().min(1),
    })
    .strict(),
  /** Genesis session lifecycle — endings always carry a reason. */
  z
    .object({
      ...base,
      type: z.literal("genesis.status"),
      genesisId: z.string().min(1),
      status: z.enum(["running", "completed", "cancelled", "timeout", "budget-exceeded", "failed"]),
      detail: z.string().optional(),
    })
    .strict(),
  /**
   * The genesis turn in flight, one verb at a time — the same working surface world chat has.
   * The label arrives already worded; the client never invents one.
   */
  z
    .object({
      ...base,
      type: z.literal("genesis.progress"),
      genesisId: z.string().min(1),
      label: z.string().min(1),
    })
    .strict(),
  /**
   * The blueprint-so-far, folded from the sandbox directory after each turn (SPEC-031 R-2).
   * Everything here is proposed; nothing exists until "Begin in this world" walks it through
   * the ordinary creation gates.
   */
  z
    .object({
      ...base,
      type: z.literal("genesis.blueprint"),
      revision: z.number().int().nonnegative().optional(),
      genesisId: z.string().min(1),
      blueprint: GenesisBlueprintSchema,
    })
    .strict(),
  /**
   * The review before the press (SPEC-031 R-12): what will be created counted by kind, how
   * many generations, spend as one figure — or the refusal, stated on the way in (R-11).
   */
  z
    .object({
      ...base,
      type: z.literal("build.plan"),
      genesisId: z.string().min(1),
      requestId: UlidSchema,
      plan: BuildReviewSchema.nullable(),
      reason: z.string().optional(),
    })
    .strict(),
  /**
   * What key art would carry and drop, computed for the dialog before the press (SPEC-031
   * R-59, R-60; SPEC-010 R-15) — and the composed words its prompt box should open with.
   */
  z
    .object({
      ...base,
      type: z.literal("world-image.plan"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      prompt: z.string(),
      promptReviewId: z.string().uuid().optional(), modelId:z.string().optional(), fixedConstraints:z.string().optional(),
      candidate:z.string().optional(), review:PromptReviewSchema.optional(), reason:z.string().optional(),
      sources:z.array(z.object({kind:z.enum(["accepted-world","user-instruction"]),ref:z.string(),text:z.string()}).strict()).optional(),
      carried: z.array(z.object({ name: z.string(), role: z.string() }).strict()),
      dropped: z.array(z.object({ name: z.string(), reason: z.string() }).strict()),
    })
    .strict(),
  /**
   * A founding build's whole picture, each time it changes (SPEC-031 §1.8). The fold is the
   * truth; this is its projection — the client never sequences or invents build state.
   */
  z
    .object({
      ...base,
      type: z.literal("build.state"),
      state: FoundingBuildStateSchema,
    })
    .strict(),

  /** A grounded answer, a refusal with receipts, or honest unavailability (SPEC-006). */
  z
    .object({
      ...base,
      type: z.literal("canon.answer"),
      worldId: UlidSchema,
      askId: z.string().min(1),
      result: AskResultSchema,
    })
    .strict(),
  /** List-search results over the same retrieval path (SPEC-006 R-18). */
  z
    .object({
      ...base,
      type: z.literal("canon.search"),
      worldId: UlidSchema,
      searchId: z.string().min(1),
      searched: z.number().int().min(0),
      floorCleared: z.boolean(),
      candidates: z.array(AskCandidateSchema),
    })
    .strict(),
  /** Advisory lexical overlaps for a canon form, returned before its deciding press (SPEC-040 R-9b). */
  z
    .object({
      ...base,
      type: z.literal("canon.contradictions"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      candidates: z.array(
        z.object({ entryId: z.string().min(1), title: z.string().min(1), statement: z.string() }).strict(),
      ),
    })
    .strict(),
  /** An entry's computed detail: cited-by, history and speculative ripples (SPEC-006 §2.5). */
  z
    .object({
      ...base,
      type: z.literal("canon.refs"),
      worldId: UlidSchema,
      entryId: z.string().min(1),
      citedBy: z
        .object({
          sheets: z.array(z.object({ id: z.string(), atVersion: z.number().nullable() }).strict()),
          entries: z.array(z.string()),
          productions: z.array(z.string()),
        })
        .strict(),
      /**
       * This entry's change lines, oldest first — read per entity, not sliced off a global tail
       * (issue 289). `ClientState.changes` is a recent-activity window, so a bulk write like a
       * migration pushes older records out of it and an entry's History panel reports nothing
       * while its records sit intact on disk.
       *
       * Bounded, and `historyTruncated` says when the bound bit. An entry with more changes than
       * one response should carry is a real thing, and a screen showing a window of a history as
       * though it were the whole of it is the same untruth this issue is about.
       */
      history: z.array(ChangeRecordSchema),
      /** Whether older records for this entry exist beyond the ones carried here. */
      historyTruncated: z.boolean(),
      /**
       * The canon revision this answer describes. Answering reads the change log, so two asked
       * of the same entry can be in flight at once and the older can come back last; the reader
       * keeps the answer describing the later revision rather than the one that arrived later.
       */
      canonRevision: z.number().int(),
      ripples: z.array(
        z.object({ kind: z.string(), summary: z.string(), targets: z.array(z.string()) }).strict(),
      ),
    })
    .strict(),

  /** A sheet's computed detail: refs, versions cited, incoming links (SPEC-007 R-4, R-16). */
  z
    .object({
      ...base,
      type: z.literal("sheet.refs"),
      worldId: UlidSchema,
      sheetId: z.string().min(1),
      tiles: z.number().int().min(0),
      productions: z.array(z.string()),
      artifacts: z.array(z.string()),
      scenes: z.array(z.string()),
      takesByVersion: z.record(z.string(), z.number().int()),
      /** Sheets that link here — reverse lookup from the index, never a second stored edge. */
      incomingLinks: z.array(z.string()),
    })
    .strict(),

  /** A harness permission backstop prompt, in Studio's language (SPEC-005 R-16, R-17). */
  z
    .object({
      ...base,
      type: z.literal("permission.pending"),
      permissionId: z.string().min(1),
      /** What the agent is asking to do, already translated for the user. */
      description: z.string().min(1),
      actionClass: z.string().min(1),
      /** Whether this known, allowed action may create a durable grant. */
      rememberable: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...base,
      type: z.literal("permission.settled"),
      permissionId: z.string().min(1),
      decision: z.enum(["once", "always", "reject"]),
      /** True when a remembered grant answered without prompting; recorded, revocable. */
      remembered: z.boolean(),
    })
    .strict(),

  /** Supervised-child and harness health — what powers degraded mode (SPEC-001 R-6). */
  z
    .object({
      ...base,
      type: z.literal("health.changed"),
      component: HealthComponentSchema,
      status: HealthStatusSchema,
      reason: z.string().optional(),
    })
    .strict(),
]));
export type DomainEvent = z.infer<typeof DomainEventSchema>;
export type WebPackagesListed = Extract<DomainEvent, { type: "web-packages.listed" }>;
