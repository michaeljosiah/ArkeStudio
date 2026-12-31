import { TopviewApprovalSchema, TopviewCheckSchema } from "./topview.js";
import { InspectTakeSchema } from "./take-request.js";
import { ReviewFindingSchema } from "./return-picture.js";
import { ReviewReturnSyncSchema } from "./return-sync.js";
import { VoiceConversationCommandSchema, VoiceConversationResponseSchema, type VoiceConversationResponse } from "./voice-conversation.js";
import { PromptTargetSchema, PromptInspectSourceSchema } from "./prompt-tools.js";
import { ProductionLookInputSchema } from "./production-look.js";
import { ReviewedSkillSchema } from "./extensions.js";
import { WORLD_CHAT_INPUT_BOUNDS, WorldChatInputRequestSchema, WorldChatInputRoutingSchema } from "./world-chat-input.js";
import { MediaMeasurementSourceSchema } from "./media-measurement.js";
import { Sha256Schema as MeasurementHashSchema } from "./ids.js";
import { TraversalEvidenceSchema } from "./routing.js";
import { OnboardingPlanSchema } from "./onboarding.js";
import { DraftGuideDescriptionRequestSchema, GuideVoiceLinesRequestSchema, SetGuideEntrySchema, SetGuideStorySchema, SetGuideTeasersSchema } from "./world-guide.js";
import { ARKE_PLAYER_PICTURE_SIZES } from "./world-package.js";
import { ArkePlayerPartRequestSchema } from "./arke-player-release.js";
import { ChapterReviewDecisionSchema, ChapterReviewChecksSchema, ChapterReviewPassageIdSchema } from "./chapter-review.js";
import { TellKindSchema } from "./chapter-tells.js";
import { ManuscriptReviewDecisionSchema } from "./manuscript-review.js";
import { StoryPublishActionSchema } from "./story-publication.js";
import { valueSchema } from "./value-schema.js";
import { BrowserMediaFilesSchema } from "./browser-media-import.js";
import { SamplingSettingSchema } from "./local-sampling.js";
import { ReviewCitationSchema } from "./take.js";
import { VoiceDesignDraftSchema } from "./designed-voice.js";
import { GenesisDraftSchema } from "./genesis.js";
import { GenesisImportResolveSchema } from "./genesis-imports.js";
import { GenesisImageTargetSchema } from "./genesis-images.js";
import { CreatorPublishingFormSchema } from "./creator-publishing.js";
import { AccountPageSchema } from "./account.js";
import { StageReferenceFrameSchema } from "./scene.js";
import { isManuscriptLanguage } from "./manuscript.js";
import { AudiobookDirectionInputSchema, AudiobookReaderSchema, AudiobookReadingSchema, AudiobookTurnPlaceSchema } from "./audiobook.js";
import { AudiobookCreditDetailsSchema, CREDIT_WORDS_MAX } from "./audiobook-credits.js";
import { AudiobookPictureSourceSchema } from "./audiobook-pictures.js";
import { AudiobookScopeSchema } from "./audiobook-listening.js";
import { AudiobookVideoOptionsSchema } from "./audiobook-video.js";
import { AudiobookMotionQuoteSchema } from "./audiobook-motion-quote.js";
import { LOOK_LINE_MAX, LookTargetSchema, PictureOwnLooksSchema } from "./audiobook-look.js";
import { ILLUSTRATION_ROWS_MAX, PICTURE_PROMPT_MAX, PictureShotSchema, PictureReuseSchema } from "./audiobook-illustrate.js";
import { BedInputSchema, BlockSoundInputSchema, BlockTimingInputSchema, ReactionInputSchema } from "./audiobook-timing.js";
import { TimingProposalSchema } from "./audiobook-timing-proposal.js";
import { AudioArrangementEditSchema } from "./audio-arrangement-schema.js";
import { StageInspectionFrameSchema } from "./stage-construction.js";
import { DialogueFailureTagSchema } from "./take-feedback.js";
import { ShotVisualFactsSchema } from "./shot-visual-facts.js";
import { MasterAudioBindingSchema, MasterAudioRequestSchema, PerformanceAudioRequestSchema } from "./audio-reference.js";
import { DialogueTimingIntentSchema, ExportPresetSchema } from "./cut.js";
import { CutRangeSchema } from "./cut-range.js";
import { FitsInMbSchema } from "./send-copy.js";
import { AudioAttestationSchema, AudioRangeSchema, FullSha256Schema } from "./audio.js";
import { RehearsalIdSchema } from "./rehearsal.js";
import { PerformanceReferenceRoleSchema } from "./performance-bible.js";
import { PerformanceDeliverySchema } from "./voice.js";
import { CADENCE_NOTE_MAX, PERFORMANCE_NOTE_MAX, CadencePlanSchema } from "./cadence.js";
import { PerformanceIdSchema } from "./performance.js";
import { VoiceSampleSourceSchema } from "./voice-sample.js";
import { z } from "zod";
import { RecoveryModeSchema, RecoveryAdvancedSettingsSchema } from "./recovery-policy.js";
import { RecoveryHistoryCommandSchema, RecoveryHistoryQuerySchema } from "./recovery-settings.js";
import { RecoveryActionCommandSchema } from "./recovery-actions.js";
import { CharacterAliasesInputSchema } from "./world.js";
import { RoutingCommandSchema } from "./world-chat-actions.js";
import { BENCH_FIX_MARKS_MOST, BENCH_FOLLOW_PRESSES_MOST, BenchModeSchema, BenchParamsSchema, BenchSpotMarkSchema, CutMusicSchema, WorldFilePathSchema } from "./bench.js";
import { MusicSequenceSchema, MusicTrackEditSchema } from "./music.js";
import { AudioSpineCommandSchema } from "./spine.js";
import { ClientStateSchema, type ClientState } from "./client-state.js";
import { AdapterActionSchema } from "./adapters.js";
import { MAX_CLIP_LANE } from "./cut.js";
import {
  TimelineClipIdSchema,
  TimelineCommandSchema,
  TimelineMoveDirectionSchema,
  TimelineSourceFingerprintSchema,
  TimelineTrackIdSchema,
} from "./timeline.js";
import { EditorRequestIdSchema, WorldChatSubjectSchema } from "./editor-request.js";
import { EffectReviewCommandSchema } from "./editor-effect-review.js";
import { TransitionReviewCommandSchema } from "./editor-transition-proposal.js";
import { PictureReviewCommandSchema } from "./editor-picture-proposal.js";
import { LanguageTagSchema, SidecarFormatSchema, SubtitleOutputModeSchema } from "./subtitles.js";
import { DomainEventSchema, type DomainEvent } from "./events.js";
import { DramaDeliverySchema } from "./audio-drama-edition.js";
import { DramaChapterDecisionSchema, DramaReviewDecisionSchema, DramaRoleKeySchema, DramaRoleSchema, EpisodeScriptBlockSchema, MissingVoiceChoiceSchema } from "./audio-drama.js";
import { COMIC_LIMITS, ComicAttemptCapSchema, ComicModeSchema, ComicPageSchema, ComicReadingSchema, ComicStyleSchema, ComicTypefaceSchema, LetteringPlacementSchema, LetteringThresholdsSchema } from "./graphic-novel.js";
import { ArtifactIdSchema, CandidateIdSchema, ChatAttachmentIdSchema, ConversationIdSchema, EpisodeIdSchema, FrameRunIdSchema, GenesisIdSchema, JobIdSchema, PresetIdSchema, SceneIdSchema, SessionIdSchema, ShotIdSchema, SlugSchema, TakeIdSchema, TurnIdSchema, UlidSchema, prefixedIdSchema } from "./ids.js";
import { PropIdSchema, PropStateIdSchema, PropStateSelectionSchema } from "./prop.js";
import { ProseReadSourceSchema, CHAPTER_GOAL_LIMITS } from "./prose.js";
import { BROWSER_ATTACHMENT_MAX_BYTES } from "./world-chat.js";
import { SceneCommandSchema } from "./scene-operations.js";
import { PlacePictureBindingSchema, PlacePlanChangeSchema, PlacePlanSourceSchema, PlanPrintPositionsSchema } from "./place-plan.js";
import { SizeTierSchema } from "./manifest.js";
import { PencilLayoutSchema } from "./frame-run.js";
import { CapabilitySchema, ModelChoicesSchema, ProviderIdSchema } from "./provider.js";
import { ReferenceAngleSchema, ViewReferencesSchema } from "./reference.js";
import { HarnessEngineSchema } from "./harness.js";
import { BackgroundNotificationPreferenceSchema, NarratorSettingsSchema, ThemePreferenceSchema } from "./settings.js";
import { MAX_IMAGE_PREVIEWS, STAGED_REFERENCE_KEY } from "./planning.js";
import { CHARACTER_ROLE_MAX, SHORT_NAME_MAX, FrameRateSchema, ProductionFormatSchema, ProductionMediumSchema, ChapterImpliesWriteSchema, CHAPTER_PLAN_LIMITS } from "./world.js";
import { DeliverySchema } from "./voice.js";
import { WorldChatContextSchema, WorldChatInitiativeSchema } from "./world-chat.js";
import { ProductionSetupCommandSchema } from "./production-setup.js";
import { NarrativeFieldsSchema } from "./production-narrative.js";
import { SingleActOperationSchema, SingleActUndoSchema } from "./single-act.js";
import { DecideConversationActionSchema, PrepareConversationTakeReviewSchema } from "./arke-actions.js";
import { StudioAssistantCommandSchema, StudioAssistantResponseSchema, type StudioAssistantResponse } from "./studio-assistant.js";
import { SnapshotPageSchema, type SnapshotPage } from "./snapshot-page.js";
import { TextDraftAnswerSchema, TextDraftCommandSchema, TextTypefaceBytesSchema, TextTypefacesCommandSchema, type TextDraftAnswer, type TextTypefaceBytes } from "./editor-text-draft.js";
import { WorldCleanupAnswerSchema, WorldCleanupCommandSchema, type WorldCleanupAnswer } from "./world-cleanup.js";

/**
 * Coordinator transport (SPEC-001 §2.5): one `snapshot` frame then events and requester-only
 * Studio replies. Private replies never enter shared app/world state. Sequence
 * numbers monotonic per connection. A reconnecting client sends its last-seen sequence and
 * receives a fresh snapshot — partial replay is deliberately not offered (D4).
 */

/**
 * The bounds on a partial accept's frame (PR 1232), shared so a screen can decline a keep the
 * transport would drop: a frame past them is refused without an answer, and a screen holding its
 * controls for one would wait for ever.
 */
export const PASSAGE_SPAN_MAX = 20_000;
export const PASSAGE_KEPT_MAX = 2_400;

/**
 * Named rather than inferred: the snapshot carries the whole client state and the event every
 * domain event, and inferred together they outgrew what the compiler will write into the engine's
 * bundled declarations (TS7056, once the graphic novel's events joined the studio assistant's
 * frame). Naming the parts keeps the declaration a reference to them.
 */
export type Frame =
  | { kind: "snapshot"; seq: number; state: ClientState; retainedHistory?: ("jobs" | "ledger")[] | undefined; collectionSnapshot?: number | undefined; resume?: string | undefined }
  | { kind: "snapshot-page"; seq: number; snapshot: number; page: SnapshotPage }
  | { kind: "event"; seq: number; event: DomainEvent }
  | { kind: "studio-assistant"; seq: number; requestId: string; response: StudioAssistantResponse }
  | { kind: "voice-conversation"; seq: number; session: string; response: VoiceConversationResponse }
  // A text draft and the typeface files answer the window that asked and no other (SPEC-065 R-32).
  | { kind: "text-draft"; seq: number; requestId: string; answer: TextDraftAnswer }
  | { kind: "text-typefaces"; seq: number; requestId: string; faces: TextTypefaceBytes[] }
  // A clean-up plan names world paths: it goes to the Studio window that asked (SPEC-066 R-2, R-17).
  | { kind: "world-cleanup"; seq: number; requestId: string; answer: WorldCleanupAnswer };

export const FrameSchema: z.ZodType<Frame, z.ZodTypeDef, unknown> = valueSchema(z.discriminatedUnion("kind", [
  // `resume` names the collections this barrier completed, for a reconnect to present (issue 2798).
  z.object({ kind: z.literal("snapshot"), seq: z.number().int().min(1), state: ClientStateSchema, retainedHistory: z.array(z.enum(["jobs", "ledger"])).optional(), collectionSnapshot: z.number().int().min(1).optional(), resume: z.string().max(64).optional() }).strict(),
  z.object({ kind: z.literal("snapshot-page"), seq: z.number().int().min(1), snapshot: z.number().int().min(1), page: SnapshotPageSchema }).strict(),
  z.object({ kind: z.literal("event"), seq: z.number().int().min(1), event: DomainEventSchema }).strict(),
  z.object({ kind: z.literal("voice-conversation"), seq: z.number().int().min(1), session: z.string().uuid(), response: VoiceConversationResponseSchema }).strict(),
  z.object({ kind: z.literal("studio-assistant"), seq: z.number().int().min(1), requestId: z.string().uuid(), response: StudioAssistantResponseSchema }).strict(),
  z.object({ kind: z.literal("text-draft"), seq: z.number().int().min(1), requestId: z.string().uuid(), answer: TextDraftAnswerSchema }).strict(),
  z.object({ kind: z.literal("text-typefaces"), seq: z.number().int().min(1), requestId: z.string().uuid(), faces: TextTypefaceBytesSchema }).strict(),
  z.object({ kind: z.literal("world-cleanup"), seq: z.number().int().min(1), requestId: z.string().uuid(), answer: WorldCleanupAnswerSchema }).strict(),
]));

/** What a client may send up. Commands arrive with their owning specs. */
/** A staged-reference key, as strictly as the coordinator needs it to be — it becomes a folder. */
const StagedReferenceKeySchema = z.string().min(1).max(120).regex(STAGED_REFERENCE_KEY);

/**
 * Where the editor's import lands and what fences it (SPEC-043 R-1, R-3). A bare frame is the
 * base Picture track; a named lane or the new-lane strip carry the frame with them (issue 1035).
 * See `MediaDestination`.
 */
export const EditorImportSchema = z.object({
  productionId: SlugSchema, baseRevision: z.number().int().nonnegative().nullable(),
  sourceFingerprint: TimelineSourceFingerprintSchema,
  destination: z.union([
    z.enum(["library", "append"]),
    z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    z.object({ trackId: TimelineTrackIdSchema, frame: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).strict(),
    z.object({ newTrack: z.literal(true), frame: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) }).strict(),
  ]),
}).strict();
export type EditorImport = z.infer<typeof EditorImportSchema>;

export const AudioStudioImportSchema = z.object({
  productionId: SlugSchema, chapterFile: z.string().min(1).max(1000), base: z.string().regex(/^[a-f0-9]{64}$/),
  destination: z.union([z.literal("library"), z.object({
    trackId: z.string().min(1).max(160).nullable(), at: z.number().int().min(0).max(4_147_200_000),
  }).strict()]),
}).strict();
export type AudioStudioImport = z.infer<typeof AudioStudioImportSchema>;

/** Import a file as a music production's track (SPEC-060 R-6, 238d): filed to the production, probed, then added. */
export const MusicImportSchema = z.object({ productionId: SlugSchema, makeAlbum: z.boolean().optional() }).strict();
export type MusicImport = z.infer<typeof MusicImportSchema>;

/**
 * A picture already in the studio, named the way the reference picker lists it (issue 972): a
 * world's slug and the image's path inside that world. Only the name crosses; the coordinator
 * checks the picture is still offered there and reads the bytes itself.
 */
const StudioImageSchema = z.object({ slug: SlugSchema, path: z.string().min(1) }).strict();

export const ClientMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("import-world"), requestId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("check-onboarding"), scope: z.literal("workspace").optional() }).strict(),
  z.object({ kind: z.literal("save-onboarding"), plan: OnboardingPlanSchema,
    action: z.enum(["save", "install", "finish", "extend"]).default("save"),
    /** Only for extend. Bind the approval to the completed plan and reviewed destinations. */
    review: z.string().min(1).optional(),
    /** Deliberate acceptance of a writer whose files were already present. Skip never sets this. */
    verifyLocal: z.literal(true).optional() }).strict(),
  StudioAssistantCommandSchema,
  VoiceConversationCommandSchema,
  TextDraftCommandSchema,
  TextTypefacesCommandSchema,
  WorldCleanupCommandSchema,
  ProductionSetupCommandSchema,
  z.object({ kind: z.literal("keep-screen-source"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema,
    target: z.union([z.object({ episodeId: EpisodeIdSchema }).strict(), z.object({ sceneId: SceneIdSchema }).strict()]),
    expectedVersion: z.number().int().positive(), storyId: SlugSchema, chapterId: SlugSchema,
    previousHash: FullSha256Schema, reviewedHash: FullSha256Schema }).strict(),
  z.object({ kind: z.literal("save-production-narrative"), worldId: UlidSchema, productionId: SlugSchema,
    requestId: UlidSchema, expectedVersion: z.number().int().min(1).nullable(), narrative: NarrativeFieldsSchema }).strict(),
  z.object({ kind: z.literal("stage-construct"), conversationId: z.string().optional(), actionId: z.string().optional(), worldId: z.string(), productionId: z.string(), sceneId: z.string(), shotId: z.string(), requestId: z.string().uuid(), instruction: z.string().max(4000), preserve: z.enum(["blocking", "camera", "place", "none"]), baseVersion: z.number().int().positive() }).strict(),
  z.object({ kind: z.literal("stage-inspection"), worldId: z.string(), requestId: z.string().uuid(), round: z.number().int().min(1).max(2), frames: z.array(StageInspectionFrameSchema).min(3).max(8) }).strict(),
  z.object({ kind: z.literal("stage-construct-cancel"), worldId: z.string(), requestId: z.string().uuid() }).strict(),

  // `resumable`: this window reads resume tokens; `resume`: the last barrier whose collections it holds (issue 2798).
  z.object({ kind: z.literal("hello"), lastSeq: z.number().int().min(0).optional(), token: z.string().max(64).optional(), retainHistory: z.boolean().optional(), pagedSnapshots: z.boolean().optional(), resumable: z.boolean().optional(), resume: z.string().max(64).optional() }).strict(),
  z.object({ kind: z.literal("open-world"), worldId: UlidSchema }).strict(),
  /** SPEC-002: create a world folder under the app root. */
  z
    .object({
      kind: z.literal("create-world"),
      name: z.string().min(1).max(200),
      logline: z.string().max(500).optional(),
      tone: z.string().max(200).optional(),
      genre: z.string().max(200).optional(),
      /**
       * The look, asked for during genesis rather than inferred from the logline (SPEC-017,
       * design turn 38). Absent when the author chose "Decide later": the world then has no
       * recorded look and falls back to one derived from tone and genre, which is a different
       * state from having chosen, and is shown as such.
       */
      artDirection: z.string().trim().min(1).max(2000).optional(),
      /**
       * The Bible the founding conversation wrote, born as v1 with the world (master §4.5).
       *
       * Absent means no bible, which is the ordinary state of a world begun by typing a name:
       * there was no conversation, so there is nothing of the author's to keep. Editable the
       * moment the world opens, like every later version — this is a starting point, not a
       * decision, and it is the only genesis field that is never inferred.
       */
      bible: z.string().trim().min(1).max(8000).optional(),
      /**
       * Begun from a genesis conversation: whatever was attached to it waits in that sandbox
       * and is filed into the world as it opens. Without this the files would be swept with
       * the sandbox, and handing something over would have meant nothing.
       */
      genesisId: GenesisIdSchema.optional(),
      /**
       * The models chosen on the genesis card (design turn 153). Held by the screen until the
       * world exists, and sent with every frame that spends or founds, so the preview, the
       * review's prices and the press all read the same choice. Absent entries follow Settings.
       */
      models: ModelChoicesSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("read-sheet-section"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      /*
       * The reader names a section — the prose never travels; the server reads the authoritative
       * sheet.
       *
       * Free text, not the closed `Essence | Appearance` pair it began as (issue 857). The pair
       * was honest while those were the only two sections anyone had drawn a control beside, but
       * it also meant a location's Look, a faction's Wants and a character's Relationships could
       * not be heard at all — prose people read, on screens with no way to listen. The set a
       * sheet actually offers is whatever its shape declares, so the check that matters is the
       * bible's: is the section there, and does it have words in it.
       */
      sectionHeading: z.string().min(1),
      confirmationToken: z.string().min(1).optional(),
      /**
       * A cloned narrator (issue 1215): the vendor its recording may go to, answered once per
       * voice and vendor and carried back on the frame that asked, as the voiced page carries it.
       */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** Read in the shipped narrator, this request only: what a free plan's limit offers (design turn 182). */
      defaultNarrator: z.literal(true).optional(),
    })
    .strict(),
  /**
   * The whole sheet, read in order (issue 859).
   *
   * The order travels because the screen declares it. Deriving it from the sheet — or worse,
   * from the DOM — would make the narration follow the layout, and voice whatever decorative
   * thing happens to sit between two paragraphs. The screen already knows which blocks are
   * prose and which order it reads them in; that list is the whole difference between this
   * frame and pressing the per-block control twice.
   *
   * One frame carrying the list rather than one frame per block: handlers run concurrently
   * here, and several local syntheses at once is how the one small on-device model is felled.
   * It is also the only way the cost of the page can be stated once, before any of it starts.
   */
  z
    .object({
      kind: z.literal("read-sheet-page"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      /**
       * The blocks the screen reads, in the order it reads them. Never derived server-side.
       *
       * Free text for the same reason the single-section read is (issue 857): a sheet's readable
       * set is whatever its shape declares, so a location's Look and Sound make a page as
       * honestly as a character's Essence and Appearance.
       */
      sections: z.array(z.string().min(1)).min(1).max(12),
      confirmationToken: z.string().min(1).optional(),
      /** A cloned narrator's vendor, answered (issue 1215). */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** Read in the shipped narrator, this request only: what a free plan's limit offers (design turn 182). */
      defaultNarrator: z.literal(true).optional(),
    })
    .strict(),
  /**
   * The same for a section of the bible (2026-08-24).
   *
   * A separate frame rather than a widened `read-sheet-section`, because the two differ in the
   * one field that matters: a sheet's readable sections are a closed pair the app authored, and
   * a bible's headings belong to whoever wrote it. Folding them together would have meant a
   * `sheetId` that is sometimes absent and an enum that is sometimes a free string — two
   * optional fields standing in for one real distinction.
   *
   * Asked for by an author who had the whole arc in the bible and no way to hear it: the sheets
   * could be read aloud and the one long-form document in the world could not.
   */
  /**
   * Read a piece of the world's other authored prose aloud (issue 857).
   *
   * Read-aloud reached the bible and the sheets and nothing else, which left the text people
   * spend a working session inside — a canon entry, a scene's script, a season's answer, Arke's
   * own replies — with no way to listen to it. It is an access feature before it is a
   * convenience, and the default narrator reads on this machine for nothing, so the usual
   * objection to widening a control does not apply here.
   *
   * One frame with a named source rather than five, which is the opposite call from the one the
   * bible got, and for the reason stated there: the objection to folding two frames together was
   * a `sheetId` that is sometimes absent and an enum that is sometimes free text. A discriminated
   * source has neither — each arm names exactly the ids that address its own record, and adding a
   * sixth kind of prose adds an arm rather than a frame, a queue command and a handler.
   *
   * The prose still never travels: every arm is an address, and the coordinator reads the
   * authoritative record off disk. A source that no longer resolves is a refusal, not a guess.
   */
  z
    .object({
      kind: z.literal("read-prose"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      source: ProseReadSourceSchema,
      confirmationToken: z.string().min(1).optional(),
      /** A cloned narrator's vendor, answered (issue 1215). */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** Read in the shipped narrator, this request only: what a free plan's limit offers (design turn 182). */
      defaultNarrator: z.literal(true).optional(),
    })
    .strict(),
  /**
   * The same, read as a page (issue 859).
   *
   * A production overview is one document whose cards are its blocks, and a season record is
   * three answers on one line — read through, they are a listen rather than four or three
   * presses. The list is the screen's, in the order the screen draws it: nothing here works out
   * what a page contains, because a page's shape is the thing only the screen knows.
   *
   * One frame carrying the ordered list, for the reasons `read-sheet-page` gives: several local
   * syntheses started in the same tick fell the one on-device model, and a page's price can only
   * be stated once if the whole page is asked for at once.
   */
  z
    .object({
      kind: z.literal("read-prose-page"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      /** Addresses, never words — the same rule one source at a time already follows. */
      /*
       * Twelve covered every page there was until a chapter became one (turn 126): its blocks
       * are its paragraphs, and a dialogue-heavy chapter has hundreds. The cap guards the wire,
       * not the engine — a page is narrated one block at a time whatever its length — so it is
       * sized by the frame: a source is an address of under a hundred bytes, and a thousand of
       * them is a novella's worth of paragraphs in well under a hundred kilobytes. The screen
       * caps what it sends at the same figure, so a longer chapter reads its first thousand
       * rather than sending a frame the schema drops on the floor (codex, PR 879).
       */
      sources: z.array(ProseReadSourceSchema).min(1).max(1000),
      confirmationToken: z.string().min(1).optional(),
      /** A cloned voice on a voiced page (turn 130), or a cloned narrator (issue 1215): where its recording may go. */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** Read in the shipped narrator, this request only: what a free plan's limit offers (design turn 182). */
      defaultNarrator: z.literal(true).optional(),
    })
    .strict(),
  /**
   * Stop a page read this window started (codex, PR 879). A chapter is narrated a paragraph at a
   * time and can run to a thousand blocks; the Stop control clears playback on the client, and
   * this is what tells the coordinator not to synthesise the rest.
   */
  z
    .object({
      kind: z.literal("stop-prose-page"),
      worldId: UlidSchema,
      requestId: UlidSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("read-bible-section"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      // Named, never sent: the prose does not travel, the server reads the bible on disk. Free
      // text because `splitBible` takes the author's own `## ` headings as it finds them.
      sectionHeading: z.string().min(1),
      confirmationToken: z.string().min(1).optional(),
      /** A cloned narrator's vendor, answered (issue 1215). */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** Read in the shipped narrator, this request only: what a free plan's limit offers (design turn 182). */
      defaultNarrator: z.literal(true).optional(),
    })
    .strict(),
  /**
   * Archive a world: out of the library, still on the disk. The folder moves to `archive/`
   * whole, so what comes next — recovery, or deleting it for good — is a decision taken later
   * and somewhere else, never a side effect of tidying up.
   */
  /**
   * The world's key image, from what the world already says about itself: name, logline, tone
   * and genre become one image job through the ordinary queue — estimated before it runs,
   * recorded in the ledger, cancellable like anything else that spends.
   */
  z
    .object({
      kind: z.literal("generate-world-image"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      /** Override the routed model for this generation only. */
      modelId: z.string().min(1).optional(),
      /**
       * The words, when the author wrote them (design 64).
       *
       * Absent is the long-standing path: the harness writes the prompt from the world's brief,
       * falling back to the plain assembly. Present outranks both — an author who has opened the
       * box and edited it has said what the picture is, and an art-director rewrite on top of
       * that would be the studio's taste in front of theirs. The standing constraint suffix is
       * still appended either way; it is not the author's to drop.
       */
      prompt: z.string().min(1).max(20000).optional(),
      promptReviewId: z.string().uuid().optional(),
      /**
       * How many to make, 1–4 (design 65). Absent is one, so every caller written before the
       * count still asks for exactly what it used to.
       */
      count: z.number().int().min(1).max(MAX_IMAGE_PREVIEWS).optional(),
      // No size here: a world image carries no output spec at all today, so the provider's own
      // default is what runs. Offering a control that changed nothing would be worse than not
      // offering one.
    })
    .strict(),
  /**
   * Or bring your own key art. The counterpart to generating it: an author who already has the
   * image — a frame, a painting, a photograph — should not have to ask a model for one.
   */
  z.object({ kind: z.literal("upload-world-image"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  /**
   * Keep one of the candidates that came back — it becomes the world's key art.
   *
   * `file` names which, world-relative, now that a generation may land four (design 65). Absent
   * means the only one there is, which is what every caller meant while there could only be one.
   */
  z.object({ kind: z.literal("use-world-image"), worldId: UlidSchema, file: z.string().min(1).optional() }).strict(),
  /** Or do not: every candidate is deleted and the world keeps the image it had. */
  z.object({ kind: z.literal("discard-world-image"), worldId: UlidSchema }).strict(),
  /**
   * SPEC-017: the world look as a picture. The record has carried a `masterLook` since the look
   * was versioned; these are the first way to put one there.
   *
   * The prompt defaults to the look's own description, unedited — a picture of the look written
   * from different words would not be a picture of it. It can be overridden for one generation,
   * because a description is a brief for every take and this is a brief for one image; the
   * standing safety clause is added on top either way and is not the author's to drop.
   */
  z
    .object({
      kind: z.literal("generate-master-look"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      /** Override the routed model for this generation only. */
      modelId: z.string().min(1).optional(),
      /** Override the look's own words for this generation only. Absent means send the look. */
      prompt: z.string().min(1).max(4000).optional(),
      /** The size, in the normalised tier vocabulary. Absent leaves it to the provider. */
      tier: SizeTierSchema.optional(),
      /**
       * The shape, as the model's own manifest spells it — "16:9". Validated against that model
       * rather than against a list here: which ratios exist is a property of the row, and a
       * shape it does not take is dropped rather than sent.
       */
      aspect: z.string().min(1).max(16).optional(),
      /**
       * How many to make, 1–4 (design 65). Absent is one. Every one of them is priced and
       * charged, which is why the dialog states the figure for the set rather than for one.
       */
      count: z.number().int().min(1).max(MAX_IMAGE_PREVIEWS).optional(),
    })
    .strict(),
  /**
   * Stage an image for a generation to look at (design 67). The host opens the picker and copies
   * what comes back into the world, so no path and no bytes cross into the renderer — it learns
   * only that a reference is now staged, from the snapshot.
   *
   * One per key, like the candidate: picking again replaces it. The key names the surface, and is
   * validated here because it becomes a directory: a fixed vocabulary plus an optional sheet slug,
   * never anything typed.
   */
  z
    .object({
      kind: z.literal("pick-staged-reference"),
      image: StudioImageSchema.optional(),
      worldFile: z.string().min(1).max(1024).optional(),
      worldId: UlidSchema,
      requestId: UlidSchema,
      key: StagedReferenceKeySchema,
    })
    .strict(),
  z.object({ kind: z.literal("browse-reference-images"), requestId: UlidSchema, slug: SlugSchema }).strict(),
  /** Unstage it. That generation goes back to being made from words alone. */
  z
    .object({ kind: z.literal("clear-staged-reference"), worldId: UlidSchema, key: StagedReferenceKeySchema })
    .strict(),
  /**
   * Or bring your own. Opens the host's file picker: the renderer never handles the bytes, and
   * the format is decided by reading them rather than by trusting the name.
   */
  z.object({ kind: z.literal("upload-master-look"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  /**
   * Keep the candidate. Accepting is a look change, not a file copy: the image lands as the next
   * version's master look, with the same history, ripples and change record any other look
   * change produces.
   */
  z
    .object({
      kind: z.literal("use-master-look"),
      worldId: UlidSchema,
      /** Which candidate, world-relative, now that a generation may land four (design 65). */
      file: z.string().min(1).optional(),
    })
    .strict(),
  /** Or do not: every candidate is deleted and the look keeps the image it had, or none. */
  z.object({ kind: z.literal("discard-master-look"), worldId: UlidSchema }).strict(),
  z.object({ kind: z.literal("archive-world"), worldId: UlidSchema }).strict(),
  /**
   * Install the sample world (SPEC-016 R-6). No arguments: which world ships is a property of
   * the build, and offering a choice the build cannot honour would be offering a lie. Asking
   * twice is not an error — the second copy is a world of its own, slugged accordingly.
   */
  z.object({ kind: z.literal("install-sample-world") }).strict(),
  z.object({ kind: z.literal("cancel-sample-world-download") }).strict(),
  z.object({ kind: z.literal("discard-sample-world-download") }).strict(),
  z.object({ kind: z.literal("refresh-sample-world-download") }).strict(),
  /** SPEC-002: adopt one closed-world edit — snapshot, bump, log (R-28). */
  z
    .object({ kind: z.literal("reconcile-external-edit"), worldId: UlidSchema, path: z.string().min(1) })
    .strict(),
  /** SPEC-040: merge into a present draft, or stage and accept, as one correlated form action. */
  z
    .object({
      kind: z.literal("stage-sheet-edit"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      /** World-relative sheet path, e.g. "characters/maren-kest.md". */
      path: z.string().min(1),
      summary: z.string().min(1).max(300),
      /** Full form or changed sections. Omitted sections are preserved; this is not a body replacement. */
      sections: z.array(z.object({ heading: z.string().min(1), body: z.string() }).strict()).min(1),
      /** Only these sections change, on the live sheet or a present draft. Empty body clears a named section. */
      dirtyHeadings: z.array(z.string().min(1)),
      /**
       * Characters only. The one frontmatter field the form edits, bounded here because this is
       * the write path: an over-long role is refused before it reaches disk, where the read
       * schema would have to tolerate it (SPEC-007 R-6). Empty string clears the field.
       */
      role: z.string().trim().max(CHARACTER_ROLE_MAX).optional(),
    })
    .strict(),
  /** SPEC-040 R-24: undo one accepted sheet form edit by restoring its outgoing version. */
  z
    .object({
      kind: z.literal("restore-sheet-version"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      path: z.string().min(1),
      version: z.number().int().min(1),
    })
    .strict(),
  /** SPEC-017: changing the shared world look is staged, never written as a field edit. */
  z
    .object({
      kind: z.literal("stage-art-direction-change"),
      worldId: UlidSchema,
      description: z.string().trim().min(1).max(4000),
      /** World-relative path of a master look already admitted to the world. */
      masterLook: z.string().min(1).nullable().optional(),
    })
    .strict(),
  /**
   * The human's own action (the assign-voice rule): a look the user set on the art-direction
   * screen applies at once — versioned, rippled, recorded in history — but is never staged as
   * a proposal for the same person to accept. Agents keep staging.
   */
  z
    .object({
      kind: z.literal("set-art-direction"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      description: z.string().trim().min(1).max(4000),
      masterLook: z.string().min(1).nullable().optional(),
    })
    .strict(),
  /** SPEC-004: gate decisions. confirmRipples carries the authoritative signature on re-confirm (R-10). */
  z
    .object({
      kind: z.literal("proposal-accept"),
      worldId: UlidSchema,
      proposalId: z.string().min(1),
      confirmRipples: z.string().optional(),
      /**
       * The draft revision the person decided on. Present, a proposal that has moved past it is
       * refused as stale rather than accepted — an accept a screen sends on the author's behalf
       * (the part of a passage kept, then accepted) must land on the revision it observed.
       */
      expectedDraftRevision: z.number().int().min(1).optional(),
      /** Echoed on a refusal, so the screen that pressed knows the answer is its own (PR 1232). */
      requestId: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({ kind: z.literal("proposal-discard"), worldId: UlidSchema, proposalId: z.string().min(1) })
    .strict(),
  z
    .object({ kind: z.literal("proposal-rebase"), worldId: UlidSchema, proposalId: z.string().min(1) })
    .strict(),
  z
    .object({
      kind: z.literal("proposal-resolve-conflict"),
      worldId: UlidSchema,
      proposalId: z.string().min(1),
      path: z.string().min(1),
      field: z.string().min(1),
      choice: z.enum(["mine", "theirs"]),
    })
    .strict(),
  /** SPEC-004 R-7: the user has seen the merged result; the proposal becomes acceptable again. */
  z
    .object({ kind: z.literal("proposal-mark-seen"), worldId: UlidSchema, proposalId: z.string().min(1) })
    .strict(),
  /** Answer a proposal-local question against the exact draft revision shown on Approvals. */
  z
    .object({
      kind: z.literal("proposal-resolve-choice"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      proposalId: z.string().min(1),
      choiceId: z.string().min(1),
      optionId: z.string().min(1),
      expectedDraftRevision: z.number().int().min(1),
    })
    .strict(),
  /**
   * #70 §11.4.1, §12.1: change one field of a staged proposal before accepting it.
   *
   * `field` is the label the review projection showed — "Title", "Statement", "Name", a section
   * heading — because the person is editing the line they were looking at, not a file offset.
   *
   * `expectedDraftRevision` is refused when stale rather than merged. Two people, or two windows,
   * editing the same proposal must not silently combine into a version neither of them read: the
   * losing edit comes back and says so. `requestId` makes the retry after that idempotent.
   */
  z
    .object({
      kind: z.literal("proposal-update-field"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      proposalId: z.string().min(1),
      path: z.string().min(1),
      field: z.string().min(1),
      value: z.string().max(20_000),
      expectedDraftRevision: z.number().int().min(1),
    })
    .strict(),
  /**
   * Keep part of a staged passage revision (turn 128): which of the revision's edits the reviewer
   * kept, by their index in `passageDiff` of the span. The gate finds the span itself, from the
   * base the chapter was staged against and the staged chapter, takes the same edits apart and
   * composes the passage from the ones named — so what lands can only be the reviewed edits, and
   * the rest of the chapter cannot be touched from here. `before` and `after` are the span as the
   * screen drew it, refused when they are not what the gate finds, so choices made among the edits
   * of a different passage are never applied to this one. The revision fence and the idempotent
   * retry are `proposal-update-field`'s.
   */
  z
    .object({
      kind: z.literal("proposal-update-passage"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      proposalId: z.string().min(1),
      path: z.string().min(1),
      // The span as drawn is the replacement widened to whole words at both ends, so it can run
      // past the 2,400 the model's replacement is held to (codex on PR 1232); the gate compares
      // it with the span it finds, so the bound is only there to keep the frame sane.
      before: z.string().max(PASSAGE_SPAN_MAX),
      after: z.string().max(PASSAGE_SPAN_MAX),
      kept: z.array(z.number().int().min(0)).max(PASSAGE_KEPT_MAX),
      expectedDraftRevision: z.number().int().min(1),
    })
    .strict(),
  /**
   * #70: open one conversation's workspace, or close the open one.
   *
   * A null id closes it. The client holds one conversation at a time, so leaving a screen should
   * release the transcript rather than accumulate every conversation the session has visited.
   */
  z
    .object({
      kind: z.literal("world-chat-open"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema.nullable(),
    })
    .strict(),
  DecideConversationActionSchema,
  PrepareConversationTakeReviewSchema,
  /**
   * #70 §10.1.1: say something, and take a turn.
   *
   * `expectedConversationSeq` is refused when stale rather than silently re-planned: the reply
   * must be to the conversation the person was actually looking at.
   */
  z
    .object({
      kind: z.literal("world-chat-send"),
      reviewedSkill: ReviewedSkillSchema.optional(),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
      text: z.string().min(1).max(WORLD_CHAT_INPUT_BOUNDS.text),
      attachmentIds: z.array(z.string().min(1)).max(20).default([]),
      /** This turn's language-model override; absent uses the production's remembered choice. */
      modelId: z.string().min(1).optional(),
      /**
       * This turn's effort for whichever model answers, in the harness's own name for it (design
       * turn 195). Absent uses the effort the production kept for that model, else the harness's.
       */
      variant: z.string().min(1).optional(),
      /** What is selected on the timeline while they talk (SPEC-039 R-26); the subject of "this". */
      subject: WorldChatSubjectSchema.optional(),
      /**
       * A line that asks for a reply and nothing else (turn 128): findings, not a proposal. The
       * coordinator refuses any authored action the turn comes back with, so a quick ask that
       * promises to stage nothing cannot be talked into staging something.
       */
      replyOnly: z.boolean().optional(),
    })
    .strict(),
  /**
   * Where a sent line stands, asked again after a rejoin that may have lost its answer (PR 1232).
   * Answered with `world-chat.send-result`: taken, or not known to be taken — declined, or never
   * received. A line still being taken is answered when it is, as it would have been anyway.
   */
  z
    .object({
      kind: z.literal("world-chat-send-status"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
    })
    .strict(),
  z.object({ kind: z.literal("world-chat-input"), worldId: UlidSchema, conversationId: ConversationIdSchema,
    input: WorldChatInputRequestSchema }).strict(),
  z.object({ kind: z.literal("world-chat-input-status"), worldId: UlidSchema, conversationId: ConversationIdSchema,
    requestId: z.string().min(1).max(200) }).strict(),
  z.object({ kind: z.literal("world-chat-input-remove"), worldId: UlidSchema, conversationId: ConversationIdSchema,
    requestId: z.string().min(1).max(200), messageId: z.string().min(1), revision: z.number().int().min(0) }).strict(),
  z.object({ kind: z.literal("world-chat-input-continue"), worldId: UlidSchema, conversationId: ConversationIdSchema,
    requestId: z.string().min(1).max(200), revision: z.number().int().min(0), routing: WorldChatInputRoutingSchema }).strict(),
  /**
   * #70 §10.1.1: turn the conversation into proposals and close it.
   *
   * One command. A stale `expectedConversationSeq` is refused rather than silently re-planned,
   * because what gets written must be what the person was last shown.
   */
  z
    .object({
      kind: z.literal("world-chat-wrap-up"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
      expectedConversationSeq: z.number().int().min(0),
    })
    .strict(),
  /**
   * Write one point into the world, from the conversation it was understood in.
   *
   * The design this replaces decided twice — once to turn a whole conversation into proposals,
   * once to approve them on another screen — and both decisions were about everything at once.
   * In practice a conversation produces a dozen points of which two are wrong, and the only way
   * to say so was to carry all twelve to a second screen and reject two there. Deciding where the
   * point is, as it arrives, is fewer steps and the same authority.
   *
   * Saving is writing: this stages the proposition and accepts it in one motion, exactly as the
   * art-direction form does for a look the person typed themselves. The conversation stays open —
   * only Accept all closes it.
   *
   * `expectedCandidateRevision` is the revision the rail was showing. A point that has been
   * corrected by talking since is refused rather than written as it was.
   */
  z
    .object({
      kind: z.literal("world-chat-save-point"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
      candidateId: z.string().min(1),
      expectedCandidateRevision: z.number().int().min(1),
      /**
       * What the rail was showing for every member of this point's atomic group.
       *
       * A group lands together, so saving one writes all of them. Without the revisions it showed
       * for each, a sibling corrected in another window would be written unseen as part of a save
       * nobody made about it.
       */
      expectedGroupRevisions: z
        .array(z.object({ candidateId: z.string().min(1), revision: z.number().int().min(1) }).strict())
        .max(40)
        .optional(),
    })
    .strict(),
  /**
   * Drop one point. It is not written, and it stops being offered.
   *
   * Distinct from correcting it by talking, which is how a point that is nearly right gets fixed.
   * This is for one that should not exist at all, and it is reversible only by saying it again.
   */
  z
    .object({
      kind: z.literal("world-chat-reject-point"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
      candidateId: z.string().min(1),
      expectedCandidateRevision: z.number().int().min(1),
      /** As for a save: rejecting a grouped point drops its siblings, so it names them too. */
      expectedGroupRevisions: z
        .array(z.object({ candidateId: z.string().min(1), revision: z.number().int().min(1) }).strict())
        .max(40)
        .optional(),
    })
    .strict(),
  /** Prepare or reopen a Bench session from a durable media candidate. Nothing is dispatched. */
  z
    .object({
      kind: z.literal("world-chat-open-media"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      conversationId: ConversationIdSchema,
      candidateId: CandidateIdSchema,
      expectedCandidateRevision: z.number().int().min(1),
    })
    .strict(),
  /**
   * #70 §10.1.1: run a failed turn again.
   *
   * Names an existing failed, cancelled or interrupted turn and starts a new run against it. No
   * second user message is appended — messages are immutable and the person already said this
   * once; asking them to retype it to recover from our timeout would be the app charging them
   * for its own failure.
   */
  z
    .object({
      kind: z.literal("world-chat-retry-turn"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
      turnId: TurnIdSchema,
    })
    .strict(),
  /** #70 R-34a: return a proposal to the conversation it came from, and reopen it. */
  z
    .object({
      kind: z.literal("proposal-send-back"),
      worldId: UlidSchema,
      proposalId: z.string().min(1),
    })
    .strict(),
  /** #70: stop the turn in flight. Local and immediate. */
  z
    .object({
      kind: z.literal("world-chat-cancel"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
    })
    .strict(),
  /** #70: create a conversation, optionally about something in particular. */
  z
    .object({
      kind: z.literal("world-chat-create"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      title: z.string().min(1).max(200),
      entryContext: WorldChatContextSchema.optional(),
    })
    .strict(),
  /**
   * #70 R-50 §15.1: delete a conversation permanently.
   *
   * The `requestId` names the tombstone the directory is renamed to, which is what makes a
   * repeated Delete idempotent rather than a second deletion of something already gone. The
   * coordinator rechecks the preconditions itself: the row carries a reason so the button can
   * say why it is unavailable, but a row is a snapshot and a turn may have started since.
   */
  z
    .object({
      kind: z.literal("world-chat-delete"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      conversationId: ConversationIdSchema,
    })
    .strict(),
  /**
   * #70 §15.1: shelve a conversation, reversibly and losing nothing.
   *
   * The answer whenever Delete is refused, which is most of the time a conversation has done
   * anything: proposals from its wrap-up outlive it and hold deletion open until they are
   * decided. No `requestId` — appending the same lifecycle event twice folds to the same status.
   */
  z
    .object({
      kind: z.literal("world-chat-set-initiative"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
      initiative: WorldChatInitiativeSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("world-chat-archive"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
    })
    .strict(),
  /** #70 §15.1: take it back off the shelf. */
  z
    .object({
      kind: z.literal("world-chat-unarchive"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
    })
    .strict(),
  /**
   * #70 §10.1.1, §13.1: hand a file to one conversation, privately.
   *
   * Host-mediated exactly as artifact filing is: the window holds the dropped File, the host
   * resolves where it lives, and only the path crosses on this frame — the renderer never sees
   * one (SPEC-001 R-9). What lands is conversation-private workspace, not a world artifact: a
   * document dropped in to think out loud with has not been agreed to anything.
   */
  z
    .object({
      kind: z.literal("world-chat-attach"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
      sourcePath: z.string().min(1),
    })
    .strict(),
  /** Device-selected bytes; a paired browser never supplies a host path (turn 171). */
  z.object({
    kind: z.literal("world-chat-upload"),
    requestId: z.string().min(1).optional(),
    worldId: UlidSchema,
    conversationId: ConversationIdSchema,
    name: z.string().min(1).max(255),
    data: z.string().min(4).max(4 * Math.ceil(BROWSER_ATTACHMENT_MAX_BYTES / 3))
      .regex(/^[A-Za-z0-9+/]*={0,2}$/).refine(value => value.length % 4 === 0 && value.length / 4 * 3 - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0) <= BROWSER_ATTACHMENT_MAX_BYTES),
  }).strict(),
  /** #70 §13.1: the same gesture through the host's picker, for people who do not drag. */
  z
    .object({
      kind: z.literal("world-chat-attach-files"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
    })
    .strict(),
  /** #70 §13.1: explicitly copy private conversation evidence into the world's artifact shelf. */
  z
    .object({
      kind: z.literal("world-chat-promote-attachment"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
      attachmentId: ChatAttachmentIdSchema,
      requestId: z.string().min(1),
    })
    .strict(),
  /** SPEC-005: stage a proposal and run an authoring agent inside it. */
  z
    .object({
      kind: z.literal("draft-with-studio"),
      worldId: UlidSchema,
      /** World-relative target path the draft revises, e.g. "characters/maren-kest.md". */
      path: z.string().min(1),
      instruction: z.string().min(1).max(4000),
      summary: z.string().min(1).max(300),
      /**
       * Continue the conversation on an existing proposal instead of staging a new one — the
       * proposal's session persists between turns, so the agent keeps its context.
       */
      proposalId: z.string().min(1).optional(),
    })
    .strict(),
  /** SPEC-005 R-13: cancellation is immediate and leaves the proposal intact. */
  z
    .object({ kind: z.literal("authoring-cancel"), worldId: UlidSchema, proposalId: z.string().min(1) })
    .strict(),
  /** Local-runtime setup: leave one out, try one again, pause/resume, replace one, or stop the lot. */
  z.object({ kind: z.literal("setup-skip"), componentId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("adapter-command"), command: AdapterActionSchema }).strict(),
  z.object({ kind: z.literal("setup-retry"), componentId: z.string().min(1) }).strict(),
  /** Replace the Arke-managed ComfyUI tree with the pinned version, an explicit choice (SPEC-021 R-20; issue 592). */
  z.object({ kind: z.literal("comfyui-update-runtime") }).strict(),
  z.object({ kind: z.literal("setup-pause"), componentId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("setup-resume"), componentId: z.string().min(1) }).strict(),
  /**
   * Discard what is on disk for one component and fetch it again. Retry trusts what is already
   * there — presence is completion — so it is no answer to a file that arrived intact and is
   * the wrong bytes. Repair is the answer to a digest that did not match.
   */
  z.object({ kind: z.literal("setup-repair"), componentId: z.string().min(1), revision: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ kind: z.literal("setup-cancel") }).strict(),
  /** Genesis conversation: shape a world that does not exist yet, in a sandbox session. */
  z
    .object({
      kind: z.literal("genesis-chat"),
      genesisId: GenesisIdSchema,
      requestId: z.string().min(1).optional(),
      text: z.string().min(1).max(4000),
      modelId: z.string().min(1).optional(),
    })
    .strict(),
  /** The genesis conversation is over (begun or abandoned) — the sandbox is removed. */
  z.object({ kind: z.literal("genesis-discard"), genesisId: GenesisIdSchema }).strict(),
  z.object({ kind: z.literal("genesis-list") }).strict(),
  z.object({ kind: z.literal("genesis-load"), genesisId: GenesisIdSchema }).strict(),
  z.object({ kind: z.literal("genesis-review"), genesisId: GenesisIdSchema, requestId: z.string().min(1).optional() }).strict(),
  z.object({ kind: z.literal("genesis-images"), genesisId: GenesisIdSchema, models: ModelChoicesSchema.optional() }).strict(),
  z.object({ kind: z.literal("genesis-voices"), genesisId: GenesisIdSchema }).strict(),
  z.object({ kind: z.literal("genesis-readiness"), genesisId: GenesisIdSchema }).strict(),
  z.object({ kind: z.literal("genesis-readiness-leave"), genesisId: GenesisIdSchema, requestId: UlidSchema, digest: z.string(), findingId: z.string() }).strict(),
  z.object({ kind: z.literal("genesis-voice-generate"), genesisId: GenesisIdSchema, requestId: UlidSchema, intentId: z.string(), digest: z.string() }).strict(),
  z.object({ kind: z.literal("genesis-voice-decide"), genesisId: GenesisIdSchema, requestId: UlidSchema,
    target: z.string().regex(/^character:[a-z0-9][a-z0-9-]*$/), candidateId: z.string().optional(), hash: z.string().optional(),
    decision: z.enum(["approve", "reject", "unassign"]) }).strict(),
  z.object({ kind: z.literal("genesis-imports"), genesisId: GenesisIdSchema }).strict(),
  z.object({ kind: z.literal("genesis-import-resolve"), genesisId: GenesisIdSchema, resolution: GenesisImportResolveSchema }).strict(),
  z.object({ kind: z.literal("genesis-image-generate"), genesisId: GenesisIdSchema, requestId: UlidSchema,
    intentId: z.string().min(1), digest: z.string().min(1), models: ModelChoicesSchema.optional() }).strict(),
  z.object({ kind: z.literal("genesis-image-decide"), genesisId: GenesisIdSchema, requestId: UlidSchema, target: GenesisImageTargetSchema,
    candidateId: z.string().optional(), hash: z.string().optional(), decision: z.enum(["approve", "reject", "unassign"]) }).strict(),
  z.object({ kind: z.literal("genesis-propose-world"), genesisId: GenesisIdSchema, draft: GenesisDraftSchema }).strict(),
  z.object({
    kind: z.literal("genesis-decide"), genesisId: GenesisIdSchema, requestId: UlidSchema,
    choices: z.array(z.object({ key: z.string().min(1), digest: z.string().regex(/^sha256:[a-f0-9]{64}$/) }).strict()).min(1).max(300),
    decision: z.enum(["approve", "reject"]),
  }).strict(),
  /**
   * The review before the press (SPEC-031 R-10..R-12): fold the blueprint, check every
   * precondition, compile the plan. Answered by a `build.plan` event; nothing is created.
   */
  z
    .object({
      kind: z.literal("plan-founding-build"),
      generateImages: z.boolean().optional(),
      genesisId: GenesisIdSchema,
      requestId: UlidSchema,
      /**
       * The look as the author left the words step, read the same way the press reads it.
       * The review asks R-54's carry question against the words the world would actually be
       * founded on, so a preview the author then rewrote is named as lost, not as carried.
       */
      look: z.string().trim().max(2000).optional(),
      models: ModelChoicesSchema.optional(),
    })
    .strict(),
  /**
   * The press (SPEC-031 R-13, R-16): one aggregate authorization covering every acceptance
   * in the run. Idempotent on the request id — a second press, a replayed frame or a resumed
   * session joins the existing run rather than starting a second one. The coordinator drives
   * everything from this one frame (R-17); the renderer never sequences a build.
   */
  z
    .object({
      kind: z.literal("begin-founding-build"),
      generateImages: z.boolean().optional(),
      approvalDigest: z.string().optional(),
      genesisId: GenesisIdSchema,
      requestId: UlidSchema,
      /**
       * The look as the author left the words step: absent keeps the blueprint's, non-empty
       * is their rewrite, and the empty string is "Decide later" — founded with no look.
       * The record holds what was actually founded on, which is what the carried preview's
       * staleness test reads (R-54).
       */
      look: z.string().trim().max(2000).optional(),
      /** Written into world.json as the world is created, and read by the build's image route. */
      models: ModelChoicesSchema.optional(),
    })
    .strict(),
  /** The author's Stop — the only halt a run has (SPEC-031 R-35). */
  z.object({ kind: z.literal("stop-founding-build"), worldId: UlidSchema }).strict(),
  /**
   * What key art would carry and drop, before anything is paid for (SPEC-031 R-59, R-60;
   * SPEC-010 R-15): the dialog names the drop before the user commits, and opens its prompt
   * box with the words the dispatch would actually compose. Answered by a world-image.plan
   * event; nothing is created.
   */
  z.object({ kind: z.literal("plan-key-art"), worldId: UlidSchema, requestId: UlidSchema, modelId: z.string().min(1).optional(), draftAlternative: z.boolean().optional() }).strict(),
  z.object({kind:z.literal("cancel-key-art-prompt"),worldId:UlidSchema}).strict(),
  /**
   * One picture of the look, from inside the founding conversation (SPEC-031 R-50, R-51).
   * The agent proposes; a person presses — the estimate is on the control, and the prompt is
   * the look's own words unrewritten (R-52). Lands in the sandbox; carries in at Begin only
   * if the look it was made from is the look the world is founded on (R-53, R-54).
   */
  z
    .object({
      kind: z.literal("generate-look-preview"),
      genesisId: GenesisIdSchema,
      requestId: UlidSchema,
      models: ModelChoicesSchema.optional(),
    })
    .strict(),
  /**
   * Run one build item — or, with no key, everything runnable that has not landed, which is
   * how a text-only build's images run later "in one press" (SPEC-031 R-11, R-48, R-49). A
   * retry and a first run are the same operation with the same landing: settled, anchored,
   * designated — never a proposal or a candidate.
   */
  z
    .object({
      kind: z.literal("run-build-item"),
      worldId: UlidSchema,
      itemKey: z.string().min(1).max(200).optional(),
      requestId: UlidSchema,
    })
    .strict(),
  /** The completion notice is dismissed (SPEC-031 R-45). It stays dismissed across restarts. */
  z.object({ kind: z.literal("dismiss-build-notice"), worldId: UlidSchema }).strict(),
  /** SPEC-005 R-16: a human's decision on a harness backstop prompt. */
  z
    .object({
      kind: z.literal("permission-reply"),
      permissionId: z.string().min(1),
      decision: z.enum(["once", "always", "reject"]),
    })
    .strict(),
  /** SPEC-006: ask canon. The answer (or refusal) arrives as a canon.answer event. */
  z
    .object({
      kind: z.literal("canon-ask"),
      worldId: UlidSchema,
      askId: z.string().min(1).max(64),
      question: z.string().min(1).max(2000),
    })
    .strict(),
  /** SPEC-006 R-18: list search over the same retrieval path Q&A uses. */
  z
    .object({
      kind: z.literal("canon-search"),
      worldId: UlidSchema,
      searchId: z.string().min(1).max(64),
      query: z.string().min(1).max(500),
    })
    .strict(),
  /** SPEC-006 §2.5: an entry's computed detail — cited-by and speculative ripples. */
  z.object({ kind: z.literal("canon-refs"), worldId: UlidSchema, entryId: z.string().min(1) }).strict(),
  /** SPEC-006: stage a new entry (settled on accept) through the gate. */
  z
    .object({
      kind: z.literal("stage-canon-entry"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      entryType: z.enum(["rule", "lore", "location", "faction", "timeline", "tone"]),
      title: z.string().min(1).max(200),
      statement: z.string().min(1).max(5000),
    })
    .strict(),
  /** SPEC-006: stage an amendment to an existing entry. */
  z
    .object({
      kind: z.literal("stage-canon-amendment"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      entryId: z.string().min(1),
      statement: z.string().min(1).max(5000),
    })
    .strict(),
  /** SPEC-006 R-13/R-14: open a question as a thread — id allocated now, citable immediately. */
  z
    .object({
      kind: z.literal("open-thread"),
      worldId: UlidSchema,
      title: z.string().min(1).max(200),
      question: z.string().min(1).max(5000),
      candidates: z.array(z.string()).max(10).default([]),
    })
    .strict(),
  /** SPEC-006 R-15: stage the settlement of an open thread. */
  z
    .object({
      kind: z.literal("settle-thread"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      entryId: z.string().min(1),
      resolvedType: z.enum(["rule", "lore", "location", "faction", "timeline", "tone"]),
      statement: z.string().min(1).max(5000),
    })
    .strict(),
  /** SPEC-006 R-19: retire an entity — stays resolvable, drops out of retrieval. */
  z.object({ kind: z.literal("retire-entity"), worldId: UlidSchema, path: z.string().min(1) }).strict(),
  /** Apply the exact inverse returned by a successful single act (SPEC-040 R-24). */
  z
    .object({
      kind: z.literal("undo-single-act"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      operation: SingleActOperationSchema,
      path: z.string().min(1),
      undo: SingleActUndoSchema,
    })
    .strict(),
  /** Contradiction candidates are shown while composing canon, never after acceptance. */
  z
    .object({
      kind: z.literal("canon-contradictions"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      title: z.string().min(1).max(200),
      statement: z.string().min(1).max(5000),
      excludeEntryId: z.string().min(1).optional(),
    })
    .strict(),
  /** SPEC-007 R-10: create a sheet from a sentence — lands as a sketch through the gate. */
  z
    .object({
      kind: z.literal("create-sheet-from-sentence"),
      worldId: UlidSchema,
      sheetType: z.enum(["character", "location", "faction"]),
      name: z.string().min(1).max(200),
      sentence: z.string().min(1).max(2000),
      /** Explicit manual sketch (true) or AI draft (false); omitted preserves older callers. */
      manual: z.boolean().optional(),
      /**
       * Settle it as soon as it is drafted, without asking. Used when beginning a world: the
       * author already said yes to this cast by pressing Begin, and a sheet is a sketch that
       * can be changed by typing in it. Asking six times in a row for permission to write down
       * what they just described is a toll, not a gate.
       *
       * Everywhere else the gate stands. Joining the cast later is a deliberate act, and the
       * review is the point of it.
       */
      settle: z.boolean().optional(),
      /**
       * SPEC-020 R-1: file this as a guest of that production rather than into the world's cast.
       * The sheet is a full sheet either way; this decides only where it is shown.
       */
      production: SlugSchema.optional(),
    })
    .strict(),
  /**
   * SPEC-020 R-14: promote a guest into the world. Clears `production` and nothing else — no
   * file moves, no slug changes, no version resets, so every citation survives it.
   */
  z.object({ kind: z.literal("promote-guest"), worldId: UlidSchema, requestId: UlidSchema, path: z.string().min(1) }).strict(),
  /** SPEC-007 R-12: duplicate a sheet — sketch, origin recorded at the source's version. */
  z
    .object({
      kind: z.literal("duplicate-sheet"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      path: z.string().min(1),
      newName: z.string().min(1).max(200),
    })
    .strict(),
  /** SPEC-007 R-6/R-8: lock or unlock through the gate, with the ripple. */
  z
    .object({
      kind: z.literal("set-sheet-status"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      path: z.string().min(1),
      status: z.enum(["sketch", "locked"]),
    })
    .strict(),
  /** SPEC-007 R-2/R-3: rename edits frontmatter only — the id and file never move. */
  z
    .object({
      /**
       * Rename the world — its label, never its folder. The directory is the address every
       * path, artifact and lock resolves through, so a rename changes the word on the screen
       * and nothing else.
       */
      kind: z.literal("rename-world"),
      worldId: UlidSchema,
      name: z.string().min(1).max(120),
    })
    .strict(),
  z
    .object({
      kind: z.literal("rename-sheet"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      path: z.string().min(1),
      name: z.string().min(1).max(200),
      /** A character's short name (design turn 194, rule 12b): absent leaves it, empty or null puts the default back. */
      shortName: z.string().trim().max(SHORT_NAME_MAX).nullable().optional(),
      /** Explicit character identity names: absent leaves them, empty removes them. */
      aliases: CharacterAliasesInputSchema.optional(),
    })
    .strict(),
  /** The human's own action: assigning (or clearing) a voice commits straight to the sheet —
   *  it still versions and ripples, but does not stage a proposal for the same person to accept. */
  z
    .object({
      kind: z.literal("assign-voice"),
      /** Correlates the terminal assignment result; a refusal must not leave Assign spinning. */
      requestId: UlidSchema,
      worldId: UlidSchema,
      path: z.string().min(1),
      voice: z
        .object({
          provider: z.string().min(1),
          /** Optional only for an older renderer; the coordinator migrates before writing. */
          model: z.string().min(1).optional(),
          voiceId: z.string().min(1),
          label: z.string().optional(),
        })
        .strict()
        .nullable(),
    })
    .strict(),
  /**
   * A character's narration (design turn 200, SPEC-047 R-165): how a narrator plays them under
   * `performed`, written straight to the sheet as a voice is. Null or empty clears it.
   */
  z
    .object({
      kind: z.literal("set-sheet-narration"),
      worldId: UlidSchema,
      path: z.string().min(1),
      narration: z.string().trim().max(PERFORMANCE_NOTE_MAX).nullable(),
    })
    .strict(),
  /** SPEC-007 R-16: a sheet's computed detail — refs and incoming links from the index. */
  z.object({ kind: z.literal("sheet-refs"), worldId: UlidSchema, sheetId: z.string().min(1) }).strict(),
  /**
   * SPEC-008 R-5: store a credential. Write-only — no message or event ever carries one back,
   * and the plaintext exists in the main process for the write alone (R-8).
   */
  z
    .object({
      kind: z.literal("set-credential"),
      provider: ProviderIdSchema,
      key: z.string().min(1).max(4096),
    })
    .strict(),
  z.object({ kind: z.literal("clear-credential"), provider: ProviderIdSchema }).strict(),
  /** SPEC-008 R-3: probe per capability; the answer is what the key unlocks, not that it authenticates. */
  z.object({ kind: z.literal("validate-provider"), provider: ProviderIdSchema }).strict(),
  /**
   * Providers whose credential lives in a tool we drive (issue #137). Signing in opens a
   * browser and can take minutes, so it is three messages rather than one: start it, stop
   * waiting on it, and re-ask where things stand.
   */
  z.object({ kind: z.literal("sign-in-provider-tool"), provider: ProviderIdSchema }).strict(),
  z.object({ kind: z.literal("cancel-provider-tool-sign-in"), provider: ProviderIdSchema }).strict(),
  z.object({ kind: z.literal("refresh-provider-tool"), provider: ProviderIdSchema }).strict(),
  /** Which account the provider bills. null hands billing back to the personal context. */
  z
    .object({
      kind: z.literal("select-provider-workspace"),
      provider: ProviderIdSchema,
      workspaceId: z.string().min(1).nullable(),
    })
    .strict(),
  /**
   * Vendor sign-in through the harness (SPEC-030). Same split as the provider tools above and
   * for the same reason: a sign-in opens a browser and can take minutes, so starting, giving
   * up, and re-asking are separate messages. Vendor and method ids are the harness's own
   * strings (R-7), so no closed enum can carry them.
   */
  z.object({ kind: z.literal("refresh-vendor-auth") }).strict(),
  z
    .object({
      kind: z.literal("begin-vendor-sign-in"),
      vendor: z.string().min(1).max(128),
      /** The oauth method's id. Key methods go through submit-vendor-key instead. */
      method: z.string().min(1).max(128),
      /** Answers to the method's form fields, when it has any — keyed by field key. */
      answers: z.record(z.string().max(2048)).optional(),
    })
    .strict(),
  /**
   * The one-time code a `code`-mode attempt handed the person to bring back. Write-only and
   * passed straight through to the harness; nothing retains or echoes it (R-1).
   */
  z
    .object({
      kind: z.literal("submit-vendor-sign-in-code"),
      vendor: z.string().min(1).max(128),
      code: z.string().min(1).max(512),
    })
    .strict(),
  /**
   * The typed-secret method (§2.2): the key goes to the harness in one call and is not
   * retained. Write-only — no message or event ever carries it back.
   */
  z
    .object({
      kind: z.literal("submit-vendor-key"),
      vendor: z.string().min(1).max(128),
      key: z.string().min(1).max(4096),
      answers: z.record(z.string().max(2048)).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("cancel-vendor-sign-in") }).strict(),
  /** Remove a stored connection — performed by the harness, never a file deletion (R-9a). */
  z
    .object({
      kind: z.literal("remove-vendor-connection"),
      vendor: z.string().min(1).max(128),
      credential: z.string().min(1).max(256),
    })
    .strict(),
  /** SPEC-008 R-20: a routing default is a concrete model, displayed as its provider (D1). */
  z
    .object({
      kind: z.literal("set-routing-default"),
      capability: CapabilitySchema,
      modelId: z.string().min(1),
    })
    .strict(),
  /**
   * Offer a model, or stop offering it. A model switched off appears in no picker and cannot be
   * chosen as a routing default; one that is already routed becomes a named fault rather than
   * being silently re-routed to something else.
   */
  z
    .object({
      kind: z.literal("set-model-enabled"),
      modelId: z.string().min(1),
      enabled: z.boolean(),
    })
    .strict(),
  /** Whether the Studio may read a page online when a conversation asks it to (SPEC-005 R-10). */
  z
    .object({
      kind: z.literal("set-research-web"),
      enabled: z.boolean(),
    })
    .strict(),
  z.object({ kind: z.literal("set-image-inspection"), enabled: z.boolean(), provider: z.string().min(1).max(200).optional() }).strict(),
  z.object({ kind: z.literal("set-world-image-inspection"), worldId: UlidSchema, enabled: z.boolean() }).strict(),
  /**
   * Sampling for one local recipe on this device (design turn 177). Null returns the recipe to
   * Fast, its shipped values. New jobs only: nothing queued or taken changes.
   */
  z
    .object({
      kind: z.literal("set-local-sampling"),
      recipeId: z.string().min(1).max(200),
      sampling: SamplingSettingSchema.nullable(),
    })
    .strict(),
  /**
   * Configure one agent: which model runs it, and what it is for. Clearing a field returns
   * that half to the shipped default. The confinement rules are not addressable here.
   */
  z
    .object({
      kind: z.literal("set-agent-config"),
      agent: z.string().min(1).max(64),
      /** null clears the override and returns the agent to the harness's own model. */
      model: z.string().min(1).nullable().optional(),
      /** null clears the override and returns the agent to its shipped brief. */
      brief: z.string().min(1).max(8000).nullable().optional(),
    })
    .strict(),
  /** Ask the harness what it can run — providers, their models, and its own defaults. */
  z.object({ kind: z.literal("list-harness-models") }).strict(),
  /** SPEC-008 R-19: the rolling spend threshold — alerts, never blocks (D10). */
  z
    .object({
      kind: z.literal("set-spend-threshold"),
      thresholdMicroUsd: z.number().int().min(0),
      periodDays: z.number().int().min(1).max(365),
      /** Hear's one-press limit (issue 1882); absent keeps the one set. */
      onePressMicroUsd: z.number().int().min(0).max(100_000_000).optional(),
    })
    .strict(),
  /** SPEC-008 R-22: re-run local runtime detection on demand. */
  z.object({ kind: z.literal("detect-runtimes") }).strict(),
  /**
   * Look for the harnesses this machine has. Discovery only — finding a binary and reading its
   * version — and deliberately NOT the confinement probe, which spends a real turn against the
   * user's subscription. Opening a settings screen must not cost anybody a request.
   */
  z.object({ kind: z.literal("detect-harnesses") }).strict(),
  /**
   * Choose the engine. The coordinator refuses a harness it has not found, so this is a request
   * rather than an instruction — the screen disabling the control is a courtesy, not the rule.
   */
  z.object({ kind: z.literal("set-harness-engine"), engine: HarnessEngineSchema }).strict(),
  /** Point Arke at a Claude Code the PATH does not carry. The host owns the file dialog. */
  z.object({ kind: z.literal("choose-claude-executable") }).strict(),
  z.object({ kind: z.literal("clear-claude-executable") }).strict(),
  z.object({ kind: z.literal("choose-codex-executable") }).strict(),
  z.object({ kind: z.literal("clear-codex-executable") }).strict(),
  /** Voxa configuration stays host-owned: none of these messages contains a filesystem path. */
  z.object({ kind: z.literal("set-speech-backend"), backend: z.enum(["voxa", "pipecat"]) }).strict(),
  z.object({ kind: z.literal("cancel-voice-background"), worldId: UlidSchema, conversationId: ConversationIdSchema,
    operationId: prefixedIdSchema("vop"), requestId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("choose-voxa-executable") }).strict(),
  z.object({ kind: z.literal("clear-voxa-executable") }).strict(),
  z.object({ kind: z.literal("use-bundled-voxa") }).strict(),
  z.object({ kind: z.literal("restart-voxa") }).strict(),
  /**
   * The ComfyUI engine (SPEC-021 §2.2). Filesystem paths never originate in the renderer:
   * choosing a path or models folder goes through the host's own picker, and adopting a
   * detected install names a location the host itself discovered and just published — the
   * coordinator refuses one it did not.
   */
  z.object({ kind: z.literal("choose-comfyui-path") }).strict(),
  z.object({ kind: z.literal("choose-comfyui-models-dir") }).strict(),
  z.object({ kind: z.literal("clear-comfyui-models-dir") }).strict(),
  z.object({ kind: z.literal("set-comfyui-url"), url: z.string().min(1).max(2000) }).strict(),
  z.object({ kind: z.literal("clear-comfyui-engine") }).strict(),
  z.object({ kind: z.literal("set-ollama-url"), url: z.string().min(1).max(2000) }).strict(),
  z.object({ kind: z.literal("clear-ollama-engine") }).strict(),
  z.object({ kind: z.literal("ace-music-setup"), action: z.enum(["choose", "disconnect", "release"]) }).strict(),
  z.object({ kind: z.literal("ollama-refresh") }).strict(),
  z.object({ kind: z.literal("ollama-update-runtime") }).strict(),
  z.object({ kind: z.literal("use-detected-comfyui"), location: z.string().min(1) }).strict(),
  /** Re-read node classes and dependency identity on demand — the Settings refresh. */
  z.object({ kind: z.literal("comfyui-refresh") }).strict(),
  /**
   * SPEC-033 R-70: restart the engine. Distinct from refresh, which re-measures the engine that
   * is running — this stops the supervised child and resolves the selection again, which is the
   * only thing that helps an engine that came up wrong.
   */
  z.object({ kind: z.literal("comfyui-restart") }).strict(),
  /**
   * SPEC-028 R-5's one-action activation, over the whole declared closure (SPEC-033 R-40).
   * Distinct from `setup-retry`, which starts one component and leaves a dependant blocked on a
   * runtime nobody asked for.
   */
  z.object({ kind: z.literal("setup-install"), componentId: z.string().min(1) }).strict(),
  /** SPEC-033 R-43: give the disk back, and say what went and what would not. */
  z.object({ kind: z.literal("setup-remove"), componentId: z.string().min(1) }).strict(),
  /** Re-read node classes and re-hash one recipe's pins (§2.5): the "Re-verify" affordance. */
  z.object({ kind: z.literal("comfyui-verify-recipe"), recipeId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("repair-voice-models") }).strict(),
  z.object({ kind: z.literal("open-model-folder") }).strict(),
  /** Open what a spawned engine said, host-owned end to end (SPEC-033 R-70; issue 585). */
  z.object({ kind: z.literal("open-engine-log"), engine: z.enum(["comfyui", "voxa", "ollama", "ace-music"]) }).strict(),
  z.object({ kind: z.literal("test-local-voice"), requestId: UlidSchema }).strict(),
  z
    .object({
      kind: z.literal("set-background-notifications"),
      preference: BackgroundNotificationPreferenceSchema,
    })
    .strict(),
  /** The Inbox was opened: the instant the bell's foreground dot measures against (SPEC-014 R-25). */
  z.object({ kind: z.literal("mark-inbox-seen") }).strict(),
  z.object({ kind: z.literal("settle-file-problems"), worldId: z.string().min(1), paths: z.array(z.string().min(1)) }).strict(),
  /** What's new was read up to this bundled release (SPEC-014 R-25). */
  z.object({ kind: z.literal("mark-whats-new-seen"), version: z.string().min(1) }).strict(),
  /**
   * The Arke account (design turn 151). Sign-in and creation are a browser handoff, as vendor
   * sign-in is; the app never carries a password. Cancel takes back a handoff still waiting on
   * the browser, or clears the refusal a rejected one left. Open puts one of the account's own
   * pages in the system browser — the app draws no billing and no profile form.
   */
  z.object({ kind: z.literal("creator-publishing-list"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("creator-publishing-prepare"), worldId: UlidSchema, productionId: SlugSchema, exportId: z.string().regex(/^ap_[0-9A-HJKMNP-TV-Z]{26}$/), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("creator-publishing-submit"), worldId: UlidSchema, candidateId: z.string().uuid(), form: CreatorPublishingFormSchema, replace: z.string().uuid().optional(), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("creator-publishing-control"), worldId: UlidSchema, id: z.string().uuid(), action: z.enum(["pause", "resume", "cancel", "refresh"]), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("account-sign-in") }).strict(),
  z.object({ kind: z.literal("account-create") }).strict(),
  z.object({ kind: z.literal("account-cancel-sign-in") }).strict(),
  z.object({ kind: z.literal("account-sign-out") }).strict(),
  z.object({ kind: z.literal("account-open"), page: AccountPageSchema }).strict(),
  z
    .object({
      kind: z.literal("set-appearance-theme"),
      preference: ThemePreferenceSchema,
    })
    .strict(),
  /**
   * Choose who reads the app's prose aloud (asked for 2026-08-17). Null returns to the shipped
   * local voice, which costs nothing — the point of having a default at all.
   */
  z
    .object({
      kind: z.literal("set-narrator"),
      voice: NarratorSettingsSchema,
    })
    .strict(),
  /**
   * The author's statement of a free-tier provider's plan (design turn 182). Setting Google to
   * Free again also clears a billed mark: it is the author saying so again. A plan the provider
   * does not have (Google's free credit, Mistral's Free) is ignored by the coordinator.
   */
  z.object({ kind: z.literal("set-provider-plan"), provider: z.enum(["google", "mistral"]), plan: z.enum(["paid", "free", "free-credit"]) }).strict(),
  /** SPEC-009 R-14: cancel a job in any non-terminal state; remote cancel attempted where supported. */
  z.object({ kind: z.literal("cancel-job"), jobId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("list-provider-calls"), jobId: JobIdSchema.nullable() }).strict(),
  z.object({ kind: z.literal("retry-job-finalization"), jobId: z.string().min(1) }).strict(),
  /**
   * Drop a finished job from Activity's history (SPEC-014 R-13). Ignored for anything the state
   * cannot perform it on — non-terminal work is cancelled, not deleted. The ledger entry and any
   * landed files stay: this removes a row, not what it produced or what it cost.
   */
  z.object({ kind: z.literal("delete-job"), jobId: z.string().min(1) }).strict(),
  /**
   * SPEC-009 R-4/D4: resolve a job held as needs-reconciliation. "resubmit" accepts the stated
   * duplicate risk; "discard" abandons the attempt (its ledger entry still lands, R-15).
   */
  z
    .object({
      kind: z.literal("resolve-held-job"),
      jobId: z.string().min(1),
      decision: z.enum(["resubmit", "discard"]),
    })
    .strict(),
  /**
   * Ask the provider again about a failed job it had accepted (issue 3397): read by its remote id,
   * never sent again. Ignored for a job `canRecoverFailedJob` refuses; a provider that says it
   * failed, or does not answer, is said on the toaster and leaves the job as it was.
   */
  z.object({ kind: z.literal("recover-failed-job"), jobId: z.string().min(1) }).strict(),
  /** SPEC-009 D7: resume a paused provider queue — the message IS the explicit confirmation. */
  z.object({ kind: z.literal("queue-resume"), provider: z.string().min(1) }).strict(),
  /** SPEC-010 R-5: generate first-look candidates from the sheet text and the world's style. */
  z
    .object({
      kind: z.literal("establish-look"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      count: z.number().int().min(1).max(8),
    })
    .strict(),
  /** SPEC-010 D2: the chosen candidate becomes the anchor — the most consequential accept. */
  z
    .object({
      kind: z.literal("choose-anchor"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      selection: z.discriminatedUnion("source", [
        z.object({ source: z.literal("legacy-portrait") }).strict(),
        z.object({ source: z.literal("take"), takeId: TakeIdSchema }).strict(),
        z
          .object({
            source: z.literal("candidate"),
            file: z.string().regex(/^[^/\\]+\.(?:png|jpe?g|webp)$/i, "expected an image filename"),
          })
          .strict(),
      ]),
    })
    .strict(),
  /**
   * Location views (#243, design turn 57). Deliberately their own commands rather than the
   * character ones with a different sheet id: a location is generated from its Look, anchored to
   * an establishing view rather than a face, and named — none of which the main-photo commands
   * carry, and pretending otherwise would make one screen's copy wrong on the other.
   */
  z
    .object({
      kind: z.literal("generate-location-view"),
      modelId: z.string().min(1).optional(),
      tier: SizeTierSchema.optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      /** What this angle is called; becomes the view's name when it is accepted. */
      name: z.string().trim().min(1).max(80),
      /** Optional extra direction for this angle. */
      prompt: z.string().trim().max(2000).optional(),
      count: z.number().int().min(1).max(MAX_IMAGE_PREVIEWS),
      /** Replace the establishing view rather than adding an angle beside it. */
      establishing: z.boolean().optional(),
      /**
       * Pictures the view is drawn from besides the place's own establishing view, each with what
       * it gives (issue 3456). Absent, the request is the one it always was.
       */
      references: ViewReferencesSchema.optional(),
      positionPicture: PlacePictureBindingSchema.extend({ jpegBase64: z.string().min(1).max(4_000_000) }).optional(),
    })
    .strict(),
  /**
   * The host picker, landing a candidate view — never accepted in the same motion, and so
   * carrying no name: naming *is* the acceptance, and asking for one here would put the
   * duplicate-name confirmation behind a file dialog that has already closed.
   */
  z
    .object({
      kind: z.literal("import-location-view-candidate"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
    })
    .strict(),
  /**
   * A picture already filed in the world, landed as a candidate view the way the host picker's
   * file is (issue 3372). Its own command rather than an option on the one above, because that
   * one opens a dialog on the computer and stays there: this names its picture by artifact id,
   * so a paired device can send it with nobody at the computer. Naming and accepting stay with
   * `accept-location-view`, establishing or not.
   */
  z
    .object({
      kind: z.literal("import-location-view-from-artifact"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      artifactId: ArtifactIdSchema,
    })
    .strict(),
  /**
   * Accept a candidate as an active view and rebuild the sheet.
   *
   * `replaceExistingName` is the confirmation the design turn requires: without it a colliding
   * name refuses, because superseding an angle somebody may still want is a loss they would
   * only notice later, in a shot.
   *
   * The selection is the same union `choose-anchor` carries, for the same reason (issue 274): a
   * generated view lands in `candidates/` and only becomes a take when its job finalizes, so a
   * finalization that never ran leaves a picture somebody paid for with no take to name it by.
   * Accepting one by filename records the take from its job first, then accepts that.
   */
  z
    .object({
      kind: z.literal("accept-location-view"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      selection: z.discriminatedUnion("source", [
        z.object({ source: z.literal("take"), takeId: TakeIdSchema }).strict(),
        z
          .object({
            source: z.literal("candidate"),
            file: z.string().regex(/^[^/\\]+\.(?:png|jpe?g|webp)$/i, "expected an image filename"),
          })
          .strict(),
      ]),
      name: z.string().trim().min(1).max(80),
      establishing: z.boolean().optional(),
      replaceExistingName: z.boolean().optional(),
    })
    .strict(),
  /**
   * One change to a place's camera positions (design turn 285; issue 2302). A place's first plan
   * takes its set from the scene the change was made in, named by `from`; without a plan and
   * without a scene that has a set there is nothing to stand a camera in, and it is refused.
   * The set itself is never written here: it moves with a Stage edit in a scene set there.
   */
  z
    .object({
      kind: z.literal("place-plan"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      from: PlacePlanSourceSchema.optional(),
      change: PlacePlanChangeSchema,
    })
    .strict(),
  /** A still of the scene or location Plan. The host chooses its path and files it in the open world. */
  z.object({
    kind: z.literal("export-place-plan"), worldId: UlidSchema, requestId: UlidSchema, sheetId: SlugSchema,
    scene: z.object({ productionId: SlugSchema, sceneId: SceneIdSchema, version: z.number().int().positive() }).strict().optional(),
    setVersion: z.number().int().positive(), positions: PlanPrintPositionsSchema,
    png: z.string().min(4).max(16 * 1024 * 1024).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }).strict(),
  /** A prop is born as a name with no states (design turn 105; issue 537); states are added by name. */
  z.object({ kind: z.literal("create-prop"), worldId: UlidSchema, name: z.string().trim().min(1).max(80) }).strict(),
  z
    .object({
      kind: z.literal("add-prop-state"),
      worldId: UlidSchema,
      propId: PropIdSchema,
      name: z.string().trim().min(1).max(80),
    })
    .strict(),
  /** Ask the host picker for one image for a prop state; it lands as a pending take, never straight as the reference. */
  z
    .object({
      kind: z.literal("import-prop-state-candidate"),
      worldId: UlidSchema,
      propId: PropIdSchema,
      stateId: PropStateIdSchema,
    })
    .strict(),
  /**
   * Accept a candidate or a pending take as one prop state's reference (design turn 105; issue
   * 535). `replace` is the confirmation a state that already has its reference requires — the
   * same asking-first that `replaceExistingName` is for a colliding location view.
   */
  z
    .object({
      kind: z.literal("accept-prop-state"),
      worldId: UlidSchema,
      propId: PropIdSchema,
      stateId: PropStateIdSchema,
      selection: PropStateSelectionSchema,
      replace: z.boolean().optional(),
    })
    .strict(),
  /**
   * Ask the trusted host picker for an image; it lands as a candidate, never straight as identity.
   *
   * Two other sources take the picker's place (issue 3146), and the picker is asked only when
   * neither is named. `sourcePath` is a file dropped in the dialog: the desktop preload resolves
   * the dropped File and adds the path as the frame leaves, the way it does for an attachment, so
   * the renderer never holds one (SPEC-001 R-9). `image` is a picture already in the studio, used
   * as the photo itself rather than as a reference for a generated one.
   */
  z
    .object({
      kind: z.literal("import-main-photo-candidate"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      sourcePath: z.string().min(1).optional(),
      image: StudioImageSchema.optional(),
    })
    .strict(),
  /**
   * The whole main photo, brought in by hand (PR #241).
   *
   * Distinct from `import-main-photo-candidate`, which adds one option to a set the user then
   * chooses from. Here the choosing already happened — in the host's own file dialog, on a file
   * the user pointed at — so the picked image becomes the identity anchor in the same motion.
   * The dialog IS the confirmation; a second "are you sure" would be asking twice. A file dropped
   * on the slot is the same choice made another way, and arrives as `sourcePath` (issue 3146).
   */
  z
    .object({
      kind: z.literal("import-main-photo"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      sourcePath: z.string().min(1).optional(),
    })
    .strict(),
  /**
   * The same hand-carried route for the composite: no provider, no cost, no review step. It takes
   * a dropped file and a picture already in the studio the way the candidate above does.
   */
  z
    .object({
      kind: z.literal("import-character-sheet"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      sourcePath: z.string().min(1).optional(),
      image: StudioImageSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("generate-main-photo"),
      /** Override the routed model for this generation only. */
      modelId: z.string().min(1).optional(),
      /** Output size, as the normalised tier the user picked. */
      tier: SizeTierSchema.optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      prompt: z.string().trim().min(1).max(2000),
      count: z.number().int().min(1).max(MAX_IMAGE_PREVIEWS),
      identityReferences: z.array(z.string().min(1)).max(4),
    })
    .strict(),
  z.object({ kind: z.literal("convert-performance"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema,
    performanceId: PerformanceIdSchema, expectedHash: z.string().min(1), expectedVoiceId: z.string().min(1),
    modelId: z.literal("eleven_multilingual_sts_v2"), retention: z.enum(["provider-history", "zero-retention"]),
    confirmedMicroUsd: z.number().int().nonnegative(), cloudBasis: z.enum(["self", "authorized", "licensed"]),
    warningCodes: z.array(z.string()).max(20), singleSpeaker: z.boolean(), wordingConfirmed: z.boolean() }).strict(),
  /**
   * Design turn 287: measure a take as it would be on arrival (a take filed from the Bench, or one
   * checked before). `owed` measures only what its checks are from before (issue 3452), into them.
   */
  z.object({ kind: z.literal("check-take"), worldId: UlidSchema, productionId: SlugSchema, takeId: TakeIdSchema, owed: z.literal(true).optional() }).strict(),
  /** Issue 3410: cut a landed board again where its picture cuts; the take is its clip or any of its segments. */
  z.object({ kind: z.literal("recut-board"), worldId: UlidSchema, productionId: SlugSchema, takeId: TakeIdSchema }).strict(),
  z.object({ kind: z.literal("record-dialogue-feedback"), worldId: UlidSchema, requestId: UlidSchema, productionId: SlugSchema,
    takeId: TakeIdSchema, shotId: ShotIdSchema, tags: z.array(DialogueFailureTagSchema).min(1), recommendationIds: z.array(z.string().min(1)), note: z.string().max(1000).optional() }).strict(),
  z.object({ kind: z.literal("propose-shot-visual-facts"), worldId: UlidSchema, requestId: UlidSchema, productionId: SlugSchema,
    sceneId: SceneIdSchema, shotId: ShotIdSchema, expectedSceneVersion: z.number().int().positive(), visualFacts: ShotVisualFactsSchema.nullable() }).strict(),
  z.object({ kind: z.literal("plan-table-read"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema }).strict(),
  z.object({ kind: z.literal("prepare-table-read"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
    confirmationToken: FullSha256Schema, confirmedMicroUsd: z.number().int().nonnegative() }).strict(),
  z.object({ kind: z.literal("save-rehearsal-note"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema,
    sceneId: SceneIdSchema, rehearsalId: RehearsalIdSchema, expectedHash: z.string().nullable(), lineId: z.string().min(1).max(300), body: z.string().trim().min(1).max(4000).nullable() }).strict(),
  z.object({ kind: z.literal("designate-performance-bible"), requestId: UlidSchema, worldId: UlidSchema, sheetId: SlugSchema,
    slotId: SlugSchema, expectedHash: z.string().nullable(), expectedRevision: z.number().int().nonnegative(), label: z.string().trim().min(1).max(80),
    delivery: PerformanceDeliverySchema, role: PerformanceReferenceRoleSchema, productionId: SlugSchema, performanceId: PerformanceIdSchema,
    expectedPerformanceHash: FullSha256Schema, acceptedReviewAt: z.string(), cloudBasis: z.enum(["self", "authorized", "licensed"]),
    warningCodes: z.array(z.string()).max(20), singleSpeaker: z.boolean(), noMusic: z.boolean() }).strict(),
  z.object({ kind: z.literal("clear-performance-bible"), requestId: UlidSchema, worldId: UlidSchema, sheetId: SlugSchema,
    slotId: SlugSchema, expectedHash: z.string().nullable(), expectedRevision: z.number().int().nonnegative() }).strict(),
  z.object({ kind: z.literal("prepare-performance-generation"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema, blockId: z.string().min(1).optional(),
    expectedSceneVersion: z.number().int().positive(), expectedVoiceId: z.string().min(1), modelId: z.string().min(1), cadencePlan: CadencePlanSchema }).strict(),
  z.object({ kind: z.literal("generate-performance"), requestId: UlidSchema, worldId: UlidSchema,
    operationId: z.string().uuid(), confirmedMicroUsd: z.number().int().nonnegative(),
    // A cloned voice through a hosted reader asks the vendor's question here, as the voice-line
    // does (SPEC-046 R-16, issue 1149): the token the confirmation frame handed back.
    voiceUploadConfirmedFor: z.string().min(1).optional() }).strict(),
  z.object({ kind: z.literal("cancel-performance-generation"), worldId: UlidSchema, operationId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("propose-performance-duration"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, performanceId: PerformanceIdSchema, expectedSceneVersion: z.number().int().positive(),
    leadInSec: z.number().finite().nonnegative(), timing: DialogueTimingIntentSchema }).strict(),
  TopviewCheckSchema,
  TopviewApprovalSchema,
  InspectTakeSchema,
  z.object({ kind: z.literal("apply-return-conform"), worldId: UlidSchema, productionId: SlugSchema,
    requestId: UlidSchema, sourceId: TakeIdSchema, groupId: z.string().min(1).max(200),
    sourceInFrame: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    sound: z.enum(["take", "master", "picture-and-take"]).optional(),
    expectedDigest: FullSha256Schema }).strict(),
  ReviewFindingSchema,
  ReviewReturnSyncSchema,
  z.object({ kind: z.literal("restore-topview-return"), worldId: UlidSchema, productionId: SlugSchema,
    requestId: UlidSchema, takeId: TakeIdSchema, shotId: ShotIdSchema,
    baseRevision: z.number().int().nonnegative(), timelineHash: FullSha256Schema,
    citation: ReviewCitationSchema.extend({ field: z.literal("appearance") }).optional() }).strict(),
  z.object({ kind: z.literal("check-performance-words"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, performanceId: PerformanceIdSchema, expectedHash: FullSha256Schema,
    alternateFor: PerformanceIdSchema.nullable().optional(),
    expectedTextHash: FullSha256Schema, measureTiming: z.literal(true).optional(), exception: z.object({
      expectedTranscriptHash: FullSha256Schema, reason: z.string().trim().min(1).max(1000),
    }).strict().optional() }).strict(),
  z.object({ kind: z.literal("review-final-scene"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, sceneId: SceneIdSchema, expectedDigest: FullSha256Schema, previousId: UlidSchema.nullable() }).strict(),
  z.object({ kind: z.literal("approve-animatic"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, sceneId: SceneIdSchema, expectedDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    speechFree: z.array(z.object({ artifactId: ArtifactIdSchema, hash: z.string().regex(/^sha256:[a-f0-9]{64}$/) }).strict()).optional(),
    previousId: UlidSchema.nullable() }).strict(),
  z.object({ kind: z.literal("place-selected-performance"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, performanceId: PerformanceIdSchema, expectedTimelineRevision: z.number().int().nonnegative(),
    expectedTimelineHash: z.string().min(1), expectedSelectionHash: z.string().nullable(),
    partner: z.object({ performanceId: PerformanceIdSchema, leadInSec: z.number().finite(), timing: DialogueTimingIntentSchema }).strict().optional(),
    leadInSec: z.number().finite(), timing: DialogueTimingIntentSchema }).strict(),
  z.object({ kind: z.literal("clear-performance-selection"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, lineKey: z.string().min(1).max(300), expectedSelectionHash: z.string().nullable() }).strict(),
  z.object({ kind: z.literal("review-performance"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, performanceId: PerformanceIdSchema, decision: z.enum(["accept", "reject"]), note: z.string().max(1000).optional(),
    checkedReading: z.object({ hash: FullSha256Schema, textHash: FullSha256Schema, exceptionId: UlidSchema.optional() }).strict().optional(),
    expectedReviewHash: z.string().nullable(), expectedSelectionHash: z.string().nullable(),
    // An accept from the character dialog also chooses the read for the scene (SPEC-044 R-15):
    // a generated line arrives unreviewed and one press accepts, selects and chooses.
    select: z.boolean().optional(), expectedSceneVersion: z.number().int().positive().optional() }).strict(),
  z.object({ kind: z.literal("purge-performance"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, performanceId: PerformanceIdSchema }).strict(),
  // A guide can supply only a local, unselected alternative for review.
  z.object({ kind: z.literal("keep-guide-reading"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema, blockId: z.string().min(1).optional(),
    expectedSceneVersion: z.number().int().positive(), select: z.literal(false),
    guide: z.object({ clipId: TimelineClipIdSchema, revision: z.number().int().nonnegative(),
      artifactId: ArtifactIdSchema, hash: MeasurementHashSchema, range: AudioRangeSchema }).strict(),
    captureBasis: z.enum(["self", "authorized", "licensed"]),
    attestations: z.tuple([z.literal("single-speaker"), z.literal("no-music")]) }).strict(),
  z.object({ kind: z.literal("keep-performance-recording"), requestId: UlidSchema, worldId: UlidSchema,
    productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema, blockId: z.string().min(1).optional(),
    expectedSceneVersion: z.number().int().positive(), spoolId: z.string().uuid(),
    captureBasis: z.enum(["self", "authorized", "licensed"]),
    // Keep selects (SPEC-044 R-15): accept, select the line and choose it as the character's
    // voice in one request. Attestations and the cloud basis are said here, once (R-14).
    select: z.boolean().optional(),
    attestations: z.array(AudioAttestationSchema.shape.kind).optional(),
    cloudBasis: z.enum(["self", "authorized", "licensed"]).optional() }).strict(),
  z.object({ kind: z.literal("resume-character-voice-sample"), requestId: UlidSchema, worldId: UlidSchema,
    sheetId: SlugSchema, operationId: z.string().uuid() }).strict(),
  z.object({ kind: z.literal("prepare-character-voice-sample"), requestId: UlidSchema, worldId: UlidSchema,
    sheetId: SlugSchema, source: VoiceSampleSourceSchema }).strict(),
  z.object({ kind: z.literal("accept-character-voice-sample"), requestId: UlidSchema, worldId: UlidSchema,
    sheetId: SlugSchema, operationId: z.string().uuid(), warningCodes: z.array(z.string()).max(20),
    singleSpeaker: z.boolean(), noMusic: z.boolean(),
    rightsBasis: z.enum(["self", "authorized", "licensed"]).nullable() }).strict(),
  z.object({ kind: z.literal("clear-character-voice-sample"), requestId: UlidSchema, worldId: UlidSchema,
    sheetId: SlugSchema, expectedHash: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("withdraw-character-voice-sample"), requestId: UlidSchema, worldId: UlidSchema,
    sheetId: SlugSchema, expectedHash: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("generate-character-voice-sample"), requestId: UlidSchema, worldId: UlidSchema,
    sheetId: SlugSchema, modelId: z.string().min(1), script: z.string().trim().min(1).max(2000),
    durationSec: z.number().int().min(5).max(10), confirmedMicroUsd: z.number().int().min(0) }).strict(),
  /** SPEC-017: one composite generation, conditioned on the accepted main photo. */
  z
    .object({
      kind: z.literal("generate-character-sheet"),
      /** Override the routed model for this generation only. */
      modelId: z.string().min(1).optional(),
      /** Output size, as the normalised tier the user picked. */
      tier: SizeTierSchema.optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      styleOverride: z.string().trim().min(1).max(4000).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("accept-character-sheet"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  /** Optional looks stay outside identity until promotion or scoped attachment. */
  z
    .object({
      kind: z.literal("generate-character-looks"),
      /** Override the routed model for this generation only. */
      modelId: z.string().min(1).optional(),
      /** Output size, as the normalised tier the user picked. */
      tier: SizeTierSchema.optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      lookKind: z.enum(["costume", "pose-expression", "condition-age"]),
      mode: z.enum(["stay-close", "push-it"]),
      prompt: z.string().trim().min(1).max(2000),
      count: z.number().int().min(1).max(MAX_IMAGE_PREVIEWS),
      /**
       * A look for a chapter's pictures (design turn 193, SPEC-047 R-112): `full-body` makes the
       * candidates full length on a plain ground, from the main photo and the clothing line in
       * `prompt`; `close` makes the look's head-and-shoulders view of one candidate (`closeOf.takeId`)
       * or of an accepted look (`closeOf.lookId`), one picture. Absent is the Cast page's exploration.
       */
      framing: z.enum(["full-body", "close"]).optional(),
      closeOf: z.object({ takeId: TakeIdSchema.optional(), lookId: z.string().min(1).optional() }).strict().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("accept-character-look"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      takeId: TakeIdSchema,
      name: z.string().trim().max(60).optional(),
      /** A close view made for a chapter's look (R-118): filed on the same look as its `closeFile`. */
      closeTakeId: TakeIdSchema.optional(),
      /** `takeId` is a close view (made by Make close view) for the accepted look with this id, not a look of its own. */
      closeFor: z.string().min(1).optional(),
      /** The chapter that asked for the look chooses it for the character in the same press (R-112). */
      choose: z.object({ productionId: SlugSchema, chapterFile: z.string().min(1), key: z.string().min(1).max(120), name: z.string().min(1).max(120).optional(), sheet: SlugSchema.optional() }).strict().optional(),
    })
    .strict(),
  /** A finished image lands for the ordinary look review; no identity is accepted by import. */
  z.object({
    kind: z.literal("import-character-look"), worldId: UlidSchema, requestId: UlidSchema,
    sheetId: SlugSchema, name: z.string().trim().min(1).max(60),
    lookKind: z.enum(["costume", "pose-expression", "condition-age"]),
    files: BrowserMediaFilesSchema.refine(files => files.length === 1, "Choose one image for this look."),
  }).strict(),
  z
    .object({
      kind: z.literal("rename-character-look"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      sheetId: SlugSchema,
      lookId: z.string().min(1),
      name: z.string().trim().max(60),
      expectedName: z.string().min(1).max(60).nullable(),
    })
    .strict(),
  /** Issue 3473: one accepted look named as the character's body reference; null names none. */
  z
    .object({
      kind: z.literal("set-character-body-reference"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      lookId: z.string().min(1).nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("reject-reference-take"),
      worldId: UlidSchema,
      takeId: z.string().min(1),
      field: z.string().min(1).max(200),
      note: z.string().max(1000).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("promote-character-look"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      lookId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal("attach-character-look"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      lookId: z.string().min(1),
      scope: z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("production"), productionId: SlugSchema }).strict(),
          z
            .object({ kind: z.literal("scene"), productionId: SlugSchema, sceneId: z.string().min(1) })
            .strict(),
        ])
        .nullable(),
    })
    .strict(),
  /** SPEC-010 R-3: admit a generated tile to the reference set. */
  z
    .object({
      kind: z.literal("lock-tile"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      angle: ReferenceAngleSchema,
      name: z.string().optional(),
    })
    .strict(),
  /** SPEC-010 R-18: batch-generate missing tiles for a group; body is head-gated (R-7). */
  z
    .object({
      kind: z.literal("generate-missing-tiles"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      group: z.enum(["head", "body"]),
    })
    .strict(),
  /** SPEC-010 R-4: regenerate one tile; acceptance supersedes, never overwrites. */
  z
    .object({
      kind: z.literal("regenerate-tile"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      angle: ReferenceAngleSchema,
    })
    .strict(),
  /** SPEC-010 R-10: compile the classic grid — local, free, deterministic. */
  z.object({ kind: z.literal("compile-grid"), worldId: UlidSchema, sheetId: SlugSchema }).strict(),
  /** SPEC-010 R-13: pin the compilation that rides along with dispatches. */
  z
    .object({
      kind: z.literal("designate-compilation"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      file: z.string().min(1),
    })
    .strict(),
  /** SPEC-010 R-16: per-sheet rendering-style override; canon stays untouched. */
  z
    .object({
      kind: z.literal("set-style-override"),
      worldId: UlidSchema,
      sheetId: SlugSchema,
      style: z.string().max(500).nullable(),
    })
    .strict(),
  /** SPEC-011 R-7: rank the voice catalogue against the sheet's written voice. */
  z.object({ kind: z.literal("voice-candidates"), worldId: UlidSchema, sheetId: SlugSchema }).strict(),
  z.object({ kind: z.literal("design-voice"), requestId: UlidSchema, worldId: UlidSchema,
    draft: VoiceDesignDraftSchema, confirmedEstimateMicroUsd: z.number().int().nonnegative(),
  }).strict(),
  z.object({ kind: z.literal("save-designed-voice"), requestId: UlidSchema, worldId: UlidSchema,
    jobId: z.string().regex(/^jb_[0-9A-HJKMNP-TV-Z]{26}$/).optional(), remoteId: z.string().regex(/^voice_[A-Za-z0-9_-]{1,200}$/).optional(),
  }).strict(),
  /** The voices designed in the connected Google project, by name (design turn 204, issue 1635). */
  z.object({ kind: z.literal("list-designed-voices"), requestId: UlidSchema, worldId: UlidSchema }).strict(),
  z.object({ kind: z.literal("hear-designed-voice"), requestId: UlidSchema, worldId: UlidSchema,
    model: z.string().min(1), voiceId: z.string().min(1), text: z.string().trim().min(1).max(4000),
    confirmedSpeechMicroUsd: z.number().int().nonnegative(),
  }).strict(),
  /**
   * The plain catalogue, for the bench (design 70). Deliberately NOT `voice-candidates`: that
   * one ranks the catalogue against a character's written voice, which is the wrong question
   * for a voice that is only reading. No sheet id, and nothing ranked.
   */
  /**
   * `worldId` is optional because the catalogue is the app's — local presets plus whatever the
   * stored keys unlock. A world only adds `usedBy`, so Settings can ask for it with no world
   * open. It could not, at first: an empty id failed frame validation and the request was
   * dropped, leaving the picker reading a catalogue that never arrived.
   */
  z.object({ kind: z.literal("voice-catalogue"), worldId: UlidSchema.optional(), refresh: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal("catalogue-voice-preview"), requestId: UlidSchema,
    provider: z.string().min(1), model: z.string().min(1), voiceId: z.string().min(1),
    maxMicroUsd: z.number().int().nonnegative(),
  }).strict(),
  z.object({ kind: z.literal("stop-catalogue-voice-preview"), requestId: UlidSchema }).strict(),
  /**
   * Speak a shot's line in its character's own voice (SPEC-011 R-14). The voice is not a
   * parameter: it is the speaker's, read from their sheet at dispatch, so a retake keeps it by
   * construction and only the delivery can change.
   */
  z
    .object({
      kind: z.literal("voice-line"),
      confirmedSpeechMicroUsd: z.number().int().nonnegative().safe().optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      shotId: z.string().min(1),
      /** This line's model override; it must still host the speaker's assigned voice. */
      modelId: z.string().min(1).optional(),
      /** Opaque engine instance explicitly approved as a remote biometric-upload destination. */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** One of DELIVERIES; absent leaves the read at the provider's own default. */
      delivery: DeliverySchema.optional(),
    })
    .strict(),
  /**
   * SPEC-011 R-9/R-10: audition one candidate with the character's line. Cloud previews cost;
   * the client shows the stated figure before this message is sent.
   */
  z
    .object({
      kind: z.literal("voice-preview"),
      quoteToken: z.string().min(1).max(256).optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      sheetId: SlugSchema,
      /**
       * A provider id, not the two voice providers that existed when this was written (SPEC-022).
       * The closed pair meant a cloned voice could be OFFERED by the catalogue and never ASKED FOR
       * — the wire had no way to name it — which is the same assumption the preview cache key and
       * `SpeechSpec.provider` carried, one layer further out.
       *
       * `ProviderIdSchema` rather than a free string: the coordinator still refuses a provider that
       * cannot preview, and a typo should fail at the frame rather than reach that check.
       */
      provider: ProviderIdSchema,
      model: z.string().min(1),
      voiceId: z.string().min(1),
      /** Opaque engine instance explicitly approved as a remote biometric-upload destination. */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /**
       * The character's narration (design turn 200, R-168): the line read as a narrator plays
       * them, the note leading it as a book sends it — a tag, a style, or held where the reader
       * takes neither.
       */
      note: z.string().trim().min(1).max(PERFORMANCE_NOTE_MAX).optional(),
    })
    .strict(),
  /** SPEC-011 R-17: local push-to-talk transcription. Audio goes to loopback, nowhere else. */
  z
    .object({
      kind: z.literal("transcribe-dictation"),
      requestId: z.string().min(1),
      audioBase64: z.string().min(1).max(8_000_000),
      contentType: z.string().min(1),
    })
    .strict(),
  /**
   * SPEC-012 R-1/R-2: a production is a lens over the world — nothing is copied.
   * SPEC-023 R-1/R-2/R-5: `medium` is step one of the dialog; `productionKind` the named
   * format beneath it; the Microdrama path also names its Series and its editable defaults.
   * `format` stays for compatibility and is only consulted when `medium` is absent.
   */
  z
    .object({
      kind: z.literal("create-production"),
      worldId: UlidSchema,
      /** Correlates the production.create-result event; redelivery is idempotent (#384). */
      requestId: UlidSchema.optional(),
      title: z.string().min(1).max(200),
      format: ProductionFormatSchema.optional(),
      medium: ProductionMediumSchema.optional(),
      productionKind: z.string().min(1).max(80).optional(),
      seriesTitle: z.string().min(1).max(200).optional(),
      aspect: z.string().min(1).max(20).optional(),
      frameRate: FrameRateSchema.optional(),
      defaults: z
        .object({
          episodeCount: z.number().int().min(1).optional(),
          episodeSecondsMin: z.number().positive().optional(),
          episodeSecondsMax: z.number().positive().optional(),
          hookWindowSec: z.number().positive().optional(),
          episodeEnding: z.string().min(1).optional(),
          exportPreset: z.string().min(1).optional(),
        })
        .strict()
        .optional(),
      logline: z.string().max(500).optional(),
      /** The production a Soundtrack is for (SPEC-060 R-3): music only, written to its `music.json`. */
      soundtrackFor: SlugSchema.optional(),
      /** A graphic novel from the door's Start empty (turn 272): Panel by panel, with one chapter. */
      startEmpty: z.literal(true).optional(),
    })
    .strict(),
  /**
   * issue #385: the structured overview is authored through the gate. Direct editing stages a
   * story-overview proposal from named fields; nothing is written live before acceptance.
   */
  z
    .object({
      kind: z.literal("propose-story-overview"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      productionId: SlugSchema,
      logline: z.string().min(1).max(500).optional(),
      spine: z.string().min(1).max(4000).optional(),
      targetLength: z.string().min(1).max(120).optional(),
      acts: z
        .array(z.object({ title: z.string().min(1).max(200), summary: z.string().max(1000).optional() }).strict())
        .max(12)
        .optional(),
    })
    .strict(),
  /** issue #385: AI drafting of the overview — stages the same proposal kind, writes nothing live. */
  z
    .object({
      kind: z.literal("draft-story-overview"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      instruction: z.string().min(1).max(2000),
    })
    .strict(),
  /** issue #397: the season record, staged through the gate from named fields. */
  z
    .object({
      kind: z.literal("propose-season"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      productionId: SlugSchema,
      question: z.string().min(1).max(500).optional(),
      ending: z.string().min(1).max(1000).optional(),
      direction: z.string().min(1).max(2000).optional(),
      arcs: z
        .array(
          z
            .object({
              id: SlugSchema,
              title: z.string().min(1).max(200),
              note: z.string().max(500).optional(),
              // Episode ids, as SeasonSchema requires (ep_<slug>): a free string here parsed at
              // the transport and then failed the gate's season lane — refused far from the
              // field that caused it. The frame now speaks the schema's own vocabulary.
              setup: EpisodeIdSchema.optional(),
              turn: EpisodeIdSchema.optional(),
              payoff: EpisodeIdSchema.optional(),
            })
            .strict(),
        )
        .max(20)
        .optional(),
    })
    .strict(),
  /**
   * Make an episode, live (issue #728). No proposal: the press is the decision, the same way
   * `create-scene` is, and an episode staged for review left the rail's press disabled until
   * someone found the approvals screen.
   */
  z
    .object({
      kind: z.literal("create-episode"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /** The name it is born with; absent, its number. Whitespace is not a name. */
      title: z.string().trim().min(1).max(200).optional(),
      order: z.number().int().min(1).optional(),
    })
    .strict(),
  /** issue #397: one episode — a create mints identity from the title; an amend names its id. */
  z
    .object({
      kind: z.literal("propose-episode"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      productionId: SlugSchema,
      episodeId: z.string().optional(),
      title: z.string().min(1).max(200).optional(),
      order: z.number().int().min(1).optional(),
      promise: z
        .object({
          opens: z.string().max(500).optional(),
          turn: z.string().max(500).optional(),
          closes: z.string().max(500).optional(),
        })
        .strict()
        .optional(),
      scenes: z.array(SceneIdSchema).optional(),
    })
    .strict(),
  /** issue #397: reorder episodes by stable id — order fields rewrite, nothing renames. */
  z
    .object({
      kind: z.literal("reorder-episodes"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      orderedIds: z.array(z.string().min(1)).min(1),
    })
    .strict(),
  /** SPEC-012 R-7: draft a scene in conversation; accepting creates shots, dispatches nothing. */
  z
    .object({
      kind: z.literal("draft-scene"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      brief: z.string().min(1).max(2000),
    })
    .strict(),
  /**
   * Make a scene, empty, and open it (SPEC-036 R-37). No brief and no proposal: the record is
   * written live under a placeholder title, and the workspace is where it gets built. The answer
   * is `scene.create-result`, correlated by requestId, so the sender can open the scene it made
   * rather than guessing which one arrived in the next snapshot.
   */
  z
    .object({
      kind: z.literal("create-scene"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** The episode it joins; absent, the scene belongs to no episode yet. */
      episodeId: EpisodeIdSchema.optional(),
      /** The name it is born with; absent, `Untitled`. Whitespace is not a name. */
      title: z.string().trim().min(1).max(200).optional(),
    })
    .strict(),
  /** Turn 97: undo. v<n> comes back as a new version; nothing between it and now is lost. */
  z
    .object({
      kind: z.literal("restore-scene"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /** A scanner-compatible stem, never a path. */
      sceneFile: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
      version: z.number().int().min(1),
    })
    .strict(),
  /**
   * Remove a scene. Refused in words while accepted footage or a branch-map edge still depends
   * on it; otherwise the file goes, and the episode memberships and shot selections that were
   * only bookkeeping about it go in the same commit. History keeps the file.
   */
  z
    .object({
      kind: z.literal("delete-scene"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /** A scanner-compatible stem, never a path. */
      sceneFile: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
    })
    .strict(),
  /**
   * One scene edit, named (SPEC-029 R-36).
   *
   * Every command says what happened and carries the scene version it was composed against, so a scene
   * that moved refuses the command rather than merging edges by array position (R-62), and the
   * coordinator commits exactly one validated record or writes nothing at all (R-61).
   *
   * The payload is shot ids and shot fields — never nodes and edges. There is deliberately no
   * "save graph" command: arbitrary graph JSON is what these exist to replace.
   */
  z
    .object({
      kind: z.literal("scene-command"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /** A scanner-compatible stem, never a path. */
      sceneFile: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
      /**
       * The scene this was composed against, by id — the stem alone cannot say which scene it
       * is. Deleting a scene frees its id and its stem for a new one drafted at the same path,
       * and a delayed command would otherwise pass a version check into a different scene.
       */
      sceneId: SceneIdSchema,
      baseVersion: z.number().int().min(1),
      command: SceneCommandSchema,
      /** Correlates the person's Keep with its constructed review authority. */
      stageReviewId: z.string().uuid().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("stage-review-discard"), worldId: UlidSchema, reviewId: z.string().uuid() }).strict(),
  z
    .object({
      kind: z.literal("create-chapter"),
      /**
       * Answered by `chapter.create-result`, correlated by requestId, so the press that made the
       * chapter can open it (turn 126; the shape SPEC-036 R-37 gave `New scene`).
       */
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      title: z.string().min(1).max(200),
      order: z.number().int().min(1),
    })
    .strict(),
  /**
   * Open a chapter: the body and its version, fetched on demand and answered by
   * `chapter.open-result` (turn 126). The summary in the bundle stays body-free on purpose.
   */
  z.object({ kind: z.literal("chapter-review-start"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, requestId: UlidSchema, checks: ChapterReviewChecksSchema.optional(), recoverFrom: z.string().uuid().optional() }).strict(),
  z.object({ kind: z.literal("chapter-review-recheck"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema,
    requestId: UlidSchema, reviewId: z.string().uuid(), passageId: ChapterReviewPassageIdSchema, baseHash: z.string().regex(/^sha256:[a-f0-9]{64}$/) }).strict(),
  z.object({ kind: z.literal("chapter-review-rewrite"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema,
    requestId: UlidSchema, reviewId: z.string().uuid(), passageId: ChapterReviewPassageIdSchema,
    baseHash: z.string().regex(/^sha256:[a-f0-9]{64}$/), tellKind: TellKindSchema.optional() }).strict(),
  z.object({ kind: z.literal("chapter-review-preflight"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, requestId: UlidSchema, checks: ChapterReviewChecksSchema.optional() }).strict(),
  z.object({ kind: z.literal("manuscript-review-start"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, brief: z.string().max(6000) }).strict(),
  z.object({ kind: z.literal("manuscript-review-read"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, reviewId: UlidSchema.optional() }).strict(),
  z.object({ kind: z.literal("manuscript-review-resume"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, reviewId: UlidSchema }).strict(),
  z.object({ kind: z.literal("manuscript-review-cancel"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("manuscript-review-decide"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, reviewId: UlidSchema, findingId: z.string().max(100), decision: ManuscriptReviewDecisionSchema }).strict(),
  z.object({ kind: z.literal("manuscript-review-export"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, reviewId: UlidSchema }).strict(),
  z.object({ kind: z.literal("chapter-review-read"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("chapter-review-cancel"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("chapter-review-decide"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, requestId: UlidSchema,
    reviewId: z.string().uuid(), findingId: z.union([z.string().uuid(), ChapterReviewPassageIdSchema]), decision: ChapterReviewDecisionSchema, note: z.string().max(1000).optional() }).strict(),
  z
    .object({
      kind: z.literal("open-chapter"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterId: SlugSchema,
    })
    .strict(),
  /**
   * Compare versions (SPEC-056 R-13): the prose of one kept version of a chapter, read only. The
   * answer is `chapter.version-result`, by requestId. Restoring stays `restore-chapter`.
   */
  z
    .object({
      kind: z.literal("read-chapter-version"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      version: z.number().int().min(1),
    })
    .strict(),
  /** SPEC-012 R-5: direct authoring saves in place — no proposal, no version cut. */
  z
    .object({
      kind: z.literal("save-chapter"),
      /** Present when the sender wants `chapter.save-result` back: the editor needs the new base. */
      requestId: UlidSchema.optional(),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      body: z.string(),
      /**
       * The hash of the file the editor read (turn 126). A direct save keeps the version, so
       * the version cannot say whether the file moved underneath the editor; the committer's
       * base hash can, and a save against a moved base is refused rather than merged — SPEC-002
       * R-27, the rule the Bible's `baseVersion` stands in for.
       */
      baseHash: z.string().min(1).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("retire-chapter"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) }).strict(),
  /**
   * An audio drama's episode script, saved whole by the score (SPEC-057 R-83). Fenced like a
   * chapter save: `baseHash` is the file the editor read, null for an episode with no script yet,
   * and a save against a moved base is refused rather than merged. A direct save keeps the version.
   */
  /**
   * Hear an audio drama's lines (SPEC-057 R-25..R-28, design turn 230g/h). `quoteOnly` prices the
   * selection and names any speaker with no voice, making nothing; a press then sends the token it
   * was quoted. `decisions` say what to do about a speaker with no voice — nothing substitutes on
   * its own. `retake` makes a new take beside a current one, to wait for the author.
   */
  z
    .object({
      kind: z.literal("hear-drama-lines"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      episode: z.number().int().min(1).max(200),
      blocks: z.array(UlidSchema).min(1).max(400),
      /** The saved script's hash the press was priced from: a line edited since is refused, not heard old. */
      scriptHash: z.string().min(1),
      quoteOnly: z.boolean().optional(),
      quoteToken: z.string().min(1).max(200).optional(),
      decisions: z.record(SlugSchema, MissingVoiceChoiceSchema).optional(),
      retake: z.boolean().optional(),
    })
    .strict(),
  /**
   * Make a sound for an audio drama's cue (SPEC-057 R-39..R-42, design turn 230x/y): priced first
   * (`quoteOnly`), made against the token quoted. An ambience is made as two seamless loops; music
   * with Eleven Music. Each is saved as a production artifact under `name`.
   */
  z
    .object({
      kind: z.literal("generate-drama-sound"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      cue: z.enum(["sound", "ambience", "music"]),
      heard: z.string().max(600),
      prompt: z.string().trim().min(1).max(2_000),
      durationSec: z.number().min(0.5).max(300).nullable(),
      loop: z.boolean().optional(),
      name: z.string().trim().min(1).max(120),
      quoteOnly: z.boolean().optional(),
      quoteToken: z.string().min(1).max(200).optional(),
    })
    .strict(),
  /**
   * Remove the music from a clip's own sound in the Cut (issue 3564): priced first (`quoteOnly`),
   * then run against the token quoted. The dialogue is filed as the production's artifact and
   * replaces the clip's sound as one timeline revision. Answered as `clip.music`.
   */
  z
    .object({
      kind: z.literal("remove-clip-music"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      clipId: TimelineClipIdSchema,
      quoteOnly: z.boolean().optional(),
      quoteToken: z.string().min(1).max(200).optional(),
    })
    .strict(),
  /**
   * Check a scene's dub (design turn 294, rule 9; SPEC-036 R-55): each cue judged against its lane
   * of the split dub, measured on this machine at no cost. Answered as `dub.checked`.
   */
  z.object({ kind: z.literal("check-dub"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema }).strict(),
  /**
   * Move an effect's sound onto its cue on the Cut (design turn 294, rule 9; SPEC-036 R-56), or with
   * `back` move it back where the dub put it, as one timeline revision. Answered as `dub.moved`.
   */
  /**
   * Watch a scene's stretch of the Cut (design turn 294d, SPEC-036 R-57): as the Cut plays it with its
   * dub laid (`dub`), or with the takes' own sound in its place (`original`), drawn on this machine.
   * Answered as `scene.watch` with the file to play.
   */
  z.object({ kind: z.literal("watch-scene-sound"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
    mode: z.enum(["dub", "original"]) }).strict(),
  z.object({ kind: z.literal("move-dub-effect"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, sceneId: SceneIdSchema,
    spotId: z.string().min(1).max(80), back: z.boolean().optional() }).strict(),
  /**
   * Lay a scene's dub on the Cut (design turn 294, step 5; SPEC-036 R-54): its split priced first
   * (`quoteOnly`), then run against the token quoted. Each part's voices, effects and room are filed
   * as the production's artifacts and laid on tracks of their own, the takes' sound muted, as one
   * timeline revision. Answered as `dub.laid`.
   */
  z
    .object({
      kind: z.literal("lay-dub-on-cut"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      quoteOnly: z.boolean().optional(),
      quoteToken: z.string().min(1).max(200).optional(),
    })
    .strict(),
  /**
   * A role as this production plays it (SPEC-057 R-55..R-60, R-85): its voice here, How they sound,
   * the narrator's version and a hidden identity. Kept in `audio-drama.json`; null clears the role.
   */
  z
    .object({
      kind: z.literal("set-drama-role"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      role: DramaRoleKeySchema,
      value: DramaRoleSchema.nullable(),
    })
    .strict(),
  /** An audio drama's edition (SPEC-057 R-71..R-76): the ready episodes, published and frozen. */
  z
    .object({
      kind: z.literal("publish-drama-edition"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      name: z.string().trim().min(1).max(120),
      delivery: DramaDeliverySchema,
      episodes: z.array(z.number().int().min(1).max(200)).min(1).max(200),
      /** Each separable track as its own file too (issue 1882); off unless asked for. */
      stems: z.boolean().optional(),
    })
    .strict(),
  z.object({ kind: z.literal("list-drama-editions"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema }).strict(),
  /** The exact chapter text a scene was adapted from, by the hash it was pinned at (SPEC-057 R-65). */
  z
    .object({
      kind: z.literal("read-drama-source"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      hash: z.string().min(1).max(200),
    })
    .strict(),
  /** What became of a source chapter (SPEC-057 R-61): kept in `audio-drama.json`; null clears it. */
  z
    .object({
      kind: z.literal("set-drama-verdict"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapter: z.string().min(1).max(200),
      value: DramaChapterDecisionSchema.nullable(),
    })
    .strict(),
  /** A review note decided Intentional or Dismiss (R-53); null opens it again. */
  z
    .object({
      kind: z.literal("decide-drama-note"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      key: z.string().min(1).max(200),
      decision: DramaReviewDecisionSchema.nullable(),
    })
    .strict(),
  /** The author's answer to a take that waits (R-30): keep the new one, or the one kept before. */
  z
    .object({
      kind: z.literal("decide-drama-take"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      episode: z.number().int().min(1).max(200),
      block: UlidSchema,
      keep: z.enum(["new", "kept"]),
      /** The waiting take the author heard: a different one waiting now is not decided. */
      waiting: ArtifactIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("save-episode-script"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      episode: z.number().int().min(1).max(200),
      title: z.string().trim().max(160),
      blocks: z.array(EpisodeScriptBlockSchema).max(4_000),
      baseHash: z.string().min(1).nullable(),
    })
    .strict(),
  z.object({ kind: z.literal("restore-chapter-retired"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) }).strict(),
  /** A graphic novel chapter's comic script, saved whole and fenced on the file the editor read (SPEC-064 R-10). */
  z
    .object({
      kind: z.literal("save-comic-script"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapter: SlugSchema,
      pages: z.array(ComicPageSchema).max(COMIC_LIMITS.pagesPerChapter),
      baseHash: z.string().min(1).nullable(),
    })
    .strict(),
  /**
   * What a page would cost and send, before anything is spent (SPEC-064 R-19, R-23, R-27). Asking
   * also files a page that landed while the app was closed (R-25).
   */
  z
    .object({
      kind: z.literal("quote-comic-page"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      mode: ComicModeSchema.optional(),
      /** Panel by panel: this panel's price alone (R-37a). */
      panel: UlidSchema.optional(),
    })
    .strict(),
  /** One page made on the price its press showed (R-22, R-25, R-27). */
  z
    .object({
      kind: z.literal("make-comic-page"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      mode: ComicModeSchema.optional(),
      /**
       * The most the press may spend. With `untilPasses` it covers every attempt: the page is made
       * again until its lettering passes, up to the book's cap (D-6, R-27).
       */
      confirmedMicroUsd: z.number().int().min(0),
      untilPasses: z.literal(true).optional(),
      /** Panel by panel: this panel alone; absent makes every panel not yet accepted (R-37a). */
      panel: UlidSchema.optional(),
    })
    .strict(),
  /** The words over a page's panels, placed by the author or an Undo of Arke's placing (R-38a, R-39a). */
  z
    .object({
      kind: z.literal("set-comic-lettering"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      placements: z.array(LetteringPlacementSchema).max(COMIC_LIMITS.letteringPerPage),
      /** This is the Undo of Arke's placing, so what it kept for one is let go. */
      undoesPlacing: z.literal(true).optional(),
    })
    .strict(),
  /** Arke places every unplaced line of one page, or of a chapter's ready pages; no picture credit (R-39a). */
  z
    .object({
      kind: z.literal("place-comic-lettering"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      target: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("page"), page: UlidSchema }).strict(),
        z.object({ kind: z.literal("chapter"), chapter: z.string().min(1).max(200) }).strict(),
      ]),
    })
    .strict(),
  /**
   * Accept page (R-48a): the one image the client flattened from the panels and words, filed as the
   * page's take. `hash` is the page as the client drew it, so an edit meanwhile refuses it. The client
   * draws it because the balloons on screen are its canvas: what is placed is what ships.
   */
  z
    .object({
      kind: z.literal("finish-comic-page"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      hash: z.string().min(1).max(80),
      jpegBase64: z.string().min(1).max(40_000_000),
    })
    .strict(),
  /** The book as CBZ and/or PDF from the accepted pages (SPEC-064 R-47, R-49). */
  z.object({ kind: z.literal("export-comic"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, formats: z.array(z.enum(["cbz", "pdf", "epub"])).min(1).max(3) }).strict(),
  /** Read a take back and check its lettering again (R-29). */
  z.object({ kind: z.literal("check-comic-take"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, page: UlidSchema, take: UlidSchema }).strict(),
  /** Keep a take as the page (R-26); past findings or an unchecked take only with an override (R-33). */
  z
    .object({
      kind: z.literal("accept-comic-take"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      page: UlidSchema,
      take: UlidSchema,
      override: z.object({ findings: z.array(z.string().min(1).max(80)).max(200), reason: z.string().trim().min(1).max(400).optional() }).strict().optional(),
    })
    .strict(),
  /** A review warning on a take marked Seen (SPEC-064 R-69, turn 253c): looked at, not fixed. */
  z.object({ kind: z.literal("see-comic-warning"), requestId: UlidSchema, worldId: UlidSchema, productionId: SlugSchema, page: UlidSchema, take: UlidSchema,
    warning: z.enum(["layout", "continuity", "likeness"]) }).strict(),
  /** How a graphic novel reads and how its pages are checked (SPEC-064 R-12, R-31). */
  z
    .object({
      kind: z.literal("set-comic-settings"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      settings: z.object({
        reading: ComicReadingSchema.optional(),
        aspect: z.string().min(3).max(12).optional(),
        mode: ComicModeSchema.optional(),
        typeface: ComicTypefaceSchema.optional(),
        thresholds: LetteringThresholdsSchema.optional(),
        cap: ComicAttemptCapSchema.optional(),
        /** The book's style (R-21a); `null` is World look, the world's art direction alone. */
        style: ComicStyleSchema.nullable().optional(),
      }).strict(),
    })
    .strict(),
  /**
   * The plan on the chapter (turn 127): title, synopsis, point of view, story-time and the facts
   * it implies, saved in place as the prose is — no proposal, no version cut. `null` clears a
   * field. The sizes here are the writer's; the read path has none.
   */
  z
    .object({
      kind: z.literal("edit-chapter-plan"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      changes: z
        .object({
          title: z.string().trim().min(1).max(200).optional(),
          synopsis: z.string().trim().max(CHAPTER_PLAN_LIMITS.synopsis).nullable().optional(),
          pov: SlugSchema.nullable().optional(),
          when: z.string().trim().max(CHAPTER_PLAN_LIMITS.when).nullable().optional(),
          implies: ChapterImpliesWriteSchema.nullable().optional(),
          // The chapter's own goal and chosen picture (SPEC-056 R-50): a whole number of words in
          // range, and a world-relative image file the coordinator checks exists. null clears.
          goal: z.number().int().min(CHAPTER_GOAL_LIMITS.min).max(CHAPTER_GOAL_LIMITS.max).nullable().optional(),
          picture: z.string().trim().min(1).max(400).nullable().optional(),
        })
        .strict()
        .refine((changes) => Object.keys(changes).length > 0, "a plan edit must change at least one field"),
    })
    .strict(),
  /** Undo for a chapter (turn 126): v<n> comes back as a new version, nothing between is lost. */
  z
    .object({
      kind: z.literal("restore-chapter"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      version: z.number().int().min(1),
    })
    .strict(),
  /**
   * R-BIBLE-2: the author's Bible saves in place, like chapter prose — no proposal, no approval.
   *
   * Unlike chapter prose it *does* cut a version on every save, and that is the point: the
   * version and its `.history/` snapshot are what stand in for the accept step, for the author
   * here and for the Studio's own edits. `baseVersion` is what the editor had loaded, so a save
   * written against a bible that has since moved is refused rather than merged.
   */
  z
    .object({
      kind: z.literal("save-bible"),
      worldId: UlidSchema,
      text: z.string(),
      baseVersion: z.number().int().min(1).optional(),
    })
    .strict(),
  /** R-HIST-2: undo. v<n> comes back as a new version; nothing between it and now is lost. */
  z
    .object({
      kind: z.literal("restore-bible"),
      worldId: UlidSchema,
      /**
       * 0 undoes the edit that started the bible, and empties it (2026-08-22).
       *
       * The undo card sends back the `fromVersion` it was given, so a bound of 1 here made the
       * button on the one edit that starts a bible unparseable — dropped at the wire, no undo,
       * no refusal, nothing on screen. Widened rather than special-cased on the client: the
       * card's contract is "send back what you were shown".
       */
      version: z.number().int().min(0),
    })
    .strict(),
  /** SPEC-012 R-4: reorder via frontmatter — no file renamed, no history path moved. */
  z
    .object({
      kind: z.literal("reorder-chapters"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      orderedFiles: z.array(z.string().min(1)).min(1),
    })
    .strict(),
  /** issue #387: reorder scenes by stable id — order fields rewrite, nothing renames. */
  z
    .object({
      kind: z.literal("reorder-scenes"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      orderedIds: z.array(SceneIdSchema).min(1),
    })
    .strict(),
  /** issue 389: change the aspect a production delivers in — normalized and refused by name. */
  z
    .object({
      kind: z.literal("set-production-aspect"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      aspect: z.string().min(1).max(20),
    })
    .strict(),
  /**
   * Design turn 288a: the production's look, written whole from Production settings. `null` clears
   * it. Choosing a preset is the client's `applyLookPreset`, so what is written is what was shown.
   */
  z
    .object({
      kind: z.literal("set-production-look"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      look: ProductionLookInputSchema.nullable(),
    })
    .strict(),
  /** issue 3185: what the production's clips are made from — frames, or the cast and place pictures. */
  z
    .object({
      kind: z.literal("set-production-clips"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      clipsFrom: z.enum(["frames", "references"]),
    })
    .strict(),
  /**
   * Which model this world's own work reaches for (design turn 153). `null` clears it, which is
   * how the world goes back to following Settings — never by writing the default's id.
   */
  z
    .object({
      kind: z.literal("set-world-model"),
      worldId: UlidSchema,
      capability: CapabilitySchema,
      modelId: z.string().min(1).nullable(),
    })
    .strict(),
  /**
   * SPEC-033 R-74: which model this production reaches for, per capability. `modelId: null`
   * clears the choice, which is different from setting one — it puts the production back on
   * whatever the picker would have opened on anyway.
   */
  z
    .object({
      kind: z.literal("set-production-model"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      capability: CapabilitySchema,
      modelId: z.string().min(1).nullable(),
      /**
       * The effort kept with the model, for a language model (design turn 195). Absent leaves what
       * the production already kept for that model; clearing the choice clears every kept effort.
       */
      variant: z.string().min(1).optional(),
    })
    .strict(),
  /** Compile the exact server-side price and option identity before authorization. */
  z
    .object({
      kind: z.literal("frame-run-quote"),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      mode: z.enum(["per-shot", "board"]),
      modelId: z.string().min(1),
      scope: z.enum(["missing", "all"]),
      /** A singular row action quotes only this shot; absent means scene scope. */
      shotId: ShotIdSchema.optional(),
      pencilLayout: PencilLayoutSchema.optional(),
    })
    .strict(),
  /** SPEC-036 §2.7: authorize the exact quote; the coordinator recompiles before spending. */
  z
    .object({
      kind: z.literal("frame-run-start"),
      requestId: UlidSchema,
      quoteId: UlidSchema,
      quoteSignature: z.string().regex(/^sha256:[0-9a-f]{64}$/),
      quotedMicroUsd: z.number().int().min(0),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      mode: z.enum(["per-shot", "board"]),
      modelId: z.string().min(1),
      scope: z.enum(["missing", "all"]),
      shotId: ShotIdSchema.optional(),
      pencilLayout: PencilLayoutSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("frame-run-pause"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("frame-run-resume"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("frame-run-cancel"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("frame-run-retry-step"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
      stepIndex: z.number().int().min(0),
    })
    .strict(),
  z
    .object({
      kind: z.literal("frame-run-retry-cell"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
      stepIndex: z.number().int().min(0),
      shotId: ShotIdSchema,
    })
    .strict(),
  /** Refresh a production's active and completed-but-undismissed runs. */
  z
    .object({
      kind: z.literal("frame-run-list"),
      worldId: UlidSchema,
      productionId: SlugSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("frame-run-dismiss"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      runId: FrameRunIdSchema,
    })
    .strict(),
  /** SPEC-024 R-12: create a durable dispatch plan — idempotent by requestId, durable before spend. */
  z.object({ kind: z.literal("prepare-master-audio-reference"), worldId: UlidSchema, requestId: UlidSchema,
    productionId: SlugSchema, binding: MasterAudioBindingSchema }).strict(),
  z.object({ kind: z.literal("prepare-performance-audio-reference"), worldId: UlidSchema, requestId: UlidSchema,
    productionId: SlugSchema, performanceId: PerformanceIdSchema, expectedHash: FullSha256Schema, range: AudioRangeSchema }).strict(),
  z.object({ kind: z.literal("set-prompt-tools"), enabled: z.boolean() }).strict(),
  z.object({ kind: z.literal("measure-production-media"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema,
    source: MediaMeasurementSourceSchema, expectedHash: MeasurementHashSchema.optional() }).strict(),
  /**
   * Where the production's song changes (#3099, SPEC-041 R-68): asked by the Cut for a song with
   * no sections marked, answered by `song.sections`. It measures and writes nothing; a section is
   * on the spine only once the person sends it as a spine command.
   */
  z.object({ kind: z.literal("song-sections"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  PromptTargetSchema.extend({ kind: z.literal("prompt-history-read"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  PromptTargetSchema.extend({ kind: z.literal("prompt-history-restore"), worldId: UlidSchema, requestId: UlidSchema,
    assembledHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    baseVersion: z.number().int().positive(), baseHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    sourceVersion: z.number().int().positive(), sourceHash: z.string().regex(/^sha256:[a-f0-9]{64}$/) }).strict(),
  z.object({ kind: z.literal("prompt-request-inspect"), worldId: UlidSchema, requestId: UlidSchema, source: PromptInspectSourceSchema }).strict(),
  z.object({ kind: z.literal("production-spend-refresh"), worldId: UlidSchema }).strict(),
  z
    .object({
      kind: z.literal("dispatch-scene-planned"),
      acknowledgedRecommendationIds: z.array(z.string().min(1)).optional(),
      audioReferencesDisabled: z.boolean().optional(),
      performanceAudio: z.array(PerformanceAudioRequestSchema).max(100).optional(),
      masterAudio: z.array(MasterAudioRequestSchema).max(100).optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().min(1),
      mode: z.enum(["per-shot", "whole-scene"]),
      modelId: z.string().min(1),
      policy: z.enum(["review-gated", "pre-authorized"]),
      resolution: z.string().min(1).optional(),
      tier: SizeTierSchema.optional(),
    })
    .strict(),
  /** SPEC-024 R-16: the visible act a review-gated plan requires before its next pass. */
  z
    .object({
      kind: z.literal("plan-continue"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      planId: z.string().min(1),
      passIndex: z.number().int().min(0),
    })
    .strict(),
  /** SPEC-024 R-17: the fresh act that covers an estimate the authorization did not. */
  z
    .object({
      kind: z.literal("plan-reconfirm"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      planId: z.string().min(1),
      passIndex: z.number().int().min(0),
    })
    .strict(),
  /** SPEC-024 R-25: stop all future materialisation; landed work is untouched. */
  z
    .object({
      kind: z.literal("plan-cancel"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      planId: z.string().min(1),
    })
    .strict(),
  /** SPEC-024 R-10: ask for the folded states of a production's plans. */
  z
    .object({
      kind: z.literal("list-plans"),
      worldId: UlidSchema,
      productionId: SlugSchema,
    })
    .strict(),
  /** Epic 401 (brief §2): save the routing record — strict parse IS the no-state import gate. */
  z
    .object({
      kind: z.literal("save-routing"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      routing: z.unknown(),
    })
    .strict(),
  /**
   * The branch map's hand edits (design turn 157): one closed routing command, the same set world
   * chat's production-routing action applies, applied to the file on disk rather than a whole
   * routing composed from the copy the map last saw — two quick edits both land.
   */
  z
    .object({
      kind: z.literal("routing-command"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      command: RoutingCommandSchema,
    })
    .strict(),
  /** Epic 401 (brief §4/§5): one preview traversal, appended durably. */
  z
    .object({
      kind: z.literal("record-traversal"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      choiceId: z.string().min(1),
      from: SceneIdSchema,
      to: SceneIdSchema,
      route: z.array(SceneIdSchema),
      story: TraversalEvidenceSchema.shape.story,
    })
    .strict(),
  /** Epic 401 (brief §4): ask for the named findings. */
  z
    .object({
      kind: z.literal("list-routing-findings"),
      worldId: UlidSchema,
      productionId: SlugSchema,
    })
    .strict(),
  /** Epic 401 (brief §7): promote a branch outcome to canon — explicit, gated, route named. */
  z
    .object({
      kind: z.literal("propose-branch-canon"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      route: z.array(SceneIdSchema),
      title: z.string().min(1).max(200),
      body: z.string().min(1).max(4000),
    })
    .strict(),
  /** Epic 401 (brief §6): export the self-hostable package; refused while blockers stand. */
  z
    .object({
      kind: z.literal("export-interactive"),
      worldId: UlidSchema,
      productionId: SlugSchema,
    })
    .strict(),
  /** SPEC-012 R-11/R-12: compile the board — local, free, scene-version stamped. */
  z
    .object({
      kind: z.literal("compile-scene-board"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().min(1),
    })
    .strict(),
  /** SPEC-012 R-13: export files exactly one artifact; recompiling files none. */
  z
    .object({
      kind: z.literal("export-scene-board"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().min(1),
    })
    .strict(),
  /** SPEC-012 R-17..R-20: dispatch what the dialog planned — per shot or whole scene. */
  z
    .object({
      kind: z.literal("dispatch-scene"),
      acknowledgedRecommendationIds: z.array(z.string().min(1)).optional(),
      audioReferencesDisabled: z.boolean().optional(),
      performanceAudio: z.array(PerformanceAudioRequestSchema).max(100).optional(),
      masterAudio: z.array(MasterAudioRequestSchema).max(100).optional(),
      requestId: UlidSchema,
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().min(1),
      mode: z.enum(["per-shot", "whole-scene"]),
      modelId: z.string().min(1),
      resolution: z.string().optional(),
      /** Stills: the size tier, which the plan turns into real output dimensions. */
      tier: SizeTierSchema.optional(),
    })
    .strict(),
  /** SPEC-012 R-22: accept/reject from the contact sheet; the full loop is SPEC-013's. */
  z
    .object({
      kind: z.literal("record-review"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      takeId: z.string().min(1),
      shotId: ShotIdSchema.optional(),
      decision: z.enum(["accept", "reject"]),
      citation: z
        .object({ sheet: SlugSchema, field: z.string().optional(), note: z.string().optional() })
        .strict()
        .optional(),
    })
    .strict(),
  /** SPEC-013 R-9: accept = decision + selection in one commit; continuity chains (R-12). */
  z
    .object({
      kind: z.literal("accept-take"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      takeId: z.string().min(1),
      shotId: ShotIdSchema,
    })
    .strict(),
  /** Bring one image into a shot's Variants and accept it through the ordinary still path. */
  z
    .object({
      kind: z.literal("import-shot-frame"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      shotId: ShotIdSchema,
      /** Filling a gap on the Cut never authorizes replacing a later selection. */
      emptySlot: z.object({ sceneId: SceneIdSchema, sceneVersion: z.number().int().positive() }).strict().optional(),
      requestId: UlidSchema,
    })
    .strict(),
  /**
   * The reverse of the chain (issue 851): drop the still this shot opens on so it dispatches
   * from its own references again. Nothing else removes one — the frame family only ever files
   * frames — so a shot handed a boundary still by an accept had no way back short of redrawing
   * over it. The artifact itself stays on the shelf; this clears the pointer.
   */
  z
    .object({
      kind: z.literal("clear-shot-frame"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      shotId: ShotIdSchema,
      requestId: UlidSchema,
    })
    .strict(),
  /**
   * File the playblast and opening frame the Stage rendered onto its shot. The bytes arrive the
   * way a pasted picture does — spooled by the host, which appends their paths — and all
   * artifacts are pinned through one versioned scene write, so a stale scene refuses them by
   * name rather than pinning a move onto keys that have since changed.
   */
  z
    .object({
      kind: z.literal("stage-playblast"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
      sceneId: SceneIdSchema,
      baseVersion: z.number().int().min(1),
      shotId: ShotIdSchema,
      /** The staging version the playblast was rendered from — what the pin records. */
      stagingVersion: z.number().int().min(1),
      /** The shot length, aspect and lens the recording baked in, so a later edit reads as stale. */
      durationSec: z.number().positive(),
      aspect: z.string().min(1).max(20),
      lens: z.string().max(80).optional(),
      sourcePath: z.string().min(1),
      openingFrameSourcePath: z.string().min(1),
      referenceFrames: z.array(StageReferenceFrameSchema.extend({ sourcePath: z.string().min(1) })).min(2),
      /** The look the frames were drawn in (issue 1825); absent is Greybox. */
      look: z.enum(["greybox", "lit", "plate"]).optional(),
    })
    .strict(),
  /** A board's cut animatic the Stage rendered (issue 1824, design turn 229g), filed and pinned on the scene's boards. */
  z
    .object({
      kind: z.literal("stage-animatic"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneFile: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
      sceneId: SceneIdSchema,
      baseVersion: z.number().int().min(1),
      members: z.array(ShotIdSchema).min(2).max(24),
      stagings: z.array(z.object({ shotId: ShotIdSchema, version: z.number().int().min(1), durationSec: z.number().positive(), lens: z.string().max(80) }).strict()).min(2).max(24),
      durationSec: z.number().positive(),
      aspect: z.string().min(1).max(20),
      look: z.enum(["greybox", "lit", "plate"]).optional(),
      sourcePath: z.string().min(1),
      openingFrameSourcePath: z.string().min(1),
      /** The desktop's finishing step always adds this list; a board files no extra stills. */
      referenceFrames: z.array(StageReferenceFrameSchema.extend({ sourcePath: z.string().min(1) })).max(0).optional(),
    })
    .strict(),
  /** Renderer completion for an approved World Chat Stage action; private spool paths never enter the card. */
  z
    .object({
      kind: z.literal("conversation-action-stage-playblast-complete"),
      worldId: UlidSchema,
      conversationId: ConversationIdSchema,
      actionId: z.string().regex(/^act_[0-9A-HJKMNP-TV-Z]{26}$/),
      status: z.enum(["completed", "failed", "cancelled"]),
      detail: z.string().min(1).max(1_000).optional(),
      productionId: SlugSchema.optional(),
      sceneFile: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/).optional(),
      sceneId: SceneIdSchema.optional(),
      baseVersion: z.number().int().min(1).optional(),
      shotId: ShotIdSchema.optional(),
      stagingVersion: z.number().int().min(1).optional(),
      durationSec: z.number().positive().optional(),
      aspect: z.string().min(1).max(20).optional(),
      lens: z.string().max(80).optional(),
      sourcePath: z.string().min(1).optional(),
      openingFrameSourcePath: z.string().min(1).optional(),
      referenceFrames: z.array(StageReferenceFrameSchema.extend({ sourcePath: z.string().min(1) })).min(2).optional(),
      /** The look the frames were drawn in (issue 1825); absent is Greybox. */
      look: z.enum(["greybox", "lit", "plate"]).optional(),
    })
    .strict(),
  /** SPEC-013 R-10: rejection requires the cited sheet and field; selection untouched. */
  z
    .object({
      kind: z.literal("reject-take"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      takeId: z.string().min(1),
      shotId: ShotIdSchema.optional(),
      citation: ReviewCitationSchema.extend({ field: z.string().min(1) }),
    })
    .strict(),
  /**
   * SPEC-013 R-8, #253: where a shot starts inside its selected media.
   *
   * The only authored edit the cut offers. It writes the selection, never the take (R-1) and
   * never the anchor — the take is immutable and the anchor is the window on the track.
   */
  z
    .object({
      kind: z.literal("set-trim"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      shotId: ShotIdSchema,
      /** Seconds from the material's own start. Trim is from the in-point only; there is no out. */
      trimInSec: z.number().min(0).finite(),
    })
    .strict(),
  /** SPEC-037: materialise if needed, then move one Picture clip by one position. */
  z
    .object({
      kind: z.literal("timeline-move-picture"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      clipId: TimelineClipIdSchema,
      direction: TimelineMoveDirectionSchema,
      /** Null means the command was composed against the unsaved first assembly. */
      baseRevision: z.number().int().min(0).nullable(),
      sourceFingerprint: TimelineSourceFingerprintSchema,
    })
    .strict(),
  /**
   * SPEC-037 R-18, R-24 (issue #679): one completed action as one batch of semantic commands.
   *
   * The batch lands as one revision and one Undo entry or not at all. `baseRevision` null with the
   * source fingerprint materialises the first assembly under the same command, exactly as the
   * one-position move does.
   */
  z
    .object({
      kind: z.literal("timeline-command"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /**
       * Empty only with a null `baseRevision`: it materialises the first assembly as it stands
       * (SPEC-037 R-13), which is how a music-timed production opens on the timeline before any
       * edit. Against a saved record an empty batch changes nothing and is refused.
       */
      commands: z.array(valueSchema(TimelineCommandSchema)).max(50),
      baseRevision: z.number().int().min(0).nullable(),
      sourceFingerprint: TimelineSourceFingerprintSchema,
      /** What the history entry calls this action; derived from the commands when absent. */
      label: z.string().min(1).max(160).optional(),
    })
    .strict(),
  /** Local derived work; neither preparation nor cancellation is an editor mutation. */
  z.object({ kind: z.literal("editor-effect-analysis"), worldId: UlidSchema, productionId: SlugSchema,
    effectId: TimelineClipIdSchema, action: z.enum(["prepare", "retry", "cancel"]), requestId: z.string().min(1).max(128),
    expectedSourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict(),
  EffectReviewCommandSchema,
  TransitionReviewCommandSchema,
  PictureReviewCommandSchema,
  /**
   * SPEC-039 R-29: the only Accept/Reject boundary for one of Arke's editor requests. The
   * coordinator checks the request exists, is pending and still applies before anything lands;
   * a forged message with a made-up id, or one against a moved timeline, is refused by name.
   */
  z
    .object({
      kind: z.literal("editor-request-decide"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: EditorRequestIdSchema,
      decision: z.enum(["accept", "reject"]),
    })
    .strict(),
  /** SPEC-037: move one durable Picture history entry between Undo and Redo. */
  z
    .object({
      kind: z.literal("timeline-history"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      action: z.enum(["undo", "redo"]),
      baseRevision: z.number().int().min(0),
    })
    .strict(),
  /**
   * The song's own control (#3088, SPEC-041 R-68): one semantic spine command from the Studio,
   * through the same version-fenced authority Arke's audio-spine card applies. Before it, a person
   * could make a song the master track only by asking Arke for a card. `baseRevision` is null to
   * create the spine and the live revision for every other command; a stale one is refused.
   */
  z
    .object({
      kind: z.literal("spine-command"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      baseRevision: z.number().int().min(1).nullable(),
      command: AudioSpineCommandSchema,
    })
    .strict(),
  /** SPEC-013 R-16/R-17: cut.json holds audio tracks and placement only. */
  z
    .object({
      kind: z.literal("save-audio-tracks"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      cut: z.unknown(),
    })
    .strict(),
  /**
   * 82a: file new artifacts into the world from the artifact panel.
   *
   * The host opens the picker and the renderer never sees the bytes, the same arrangement key art
   * has. They land on the **world's** shelf by default, not the production's: an artifact laid
   * over one cut is still the world's, and the panel beside the cut says so by being the world's.
   *
   * `production` is the exception, and the only one (design 134): a production's own artifacts
   * page files into that production, because it is the page that shows what a production owns and
   * a surface that shows a scope has to be able to add to it. Absent means the world, so every
   * existing caller is unchanged; the three states are `file-artifact`'s.
   */
  z.object({
    kind: z.literal("upload-artifacts"), worldId: UlidSchema, requestId: UlidSchema,
    // Null preserves the original position of a dropped File without a native path.
    sourcePaths: z.array(z.string().min(1).nullable()).min(1).max(16).optional(),
    /** Authenticated local-browser selection; no host path or native picker is required. */
    browserFiles: BrowserMediaFilesSchema.optional(),
    production: SlugSchema.nullable().optional(),
    editor: EditorImportSchema.optional(),
    audioStudio: AudioStudioImportSchema.optional(),
    music: MusicImportSchema.optional(),
  }).strict(),
  /**
   * Another world's placeable files, for the Cut's Library to browse (issue 1033): names, kinds,
   * lengths and pictures, never paths. Answered by `world.artifacts`.
   */
  z.object({ kind: z.literal("browse-world-artifacts"), requestId: UlidSchema, slug: SlugSchema }).strict(),
  /**
   * Copy files from another world into this one and file them here (issue 1033), the way the
   * reference picker borrows an image (#972): the coordinator resolves the world and the file,
   * copies the bytes through ordinary filing with `importedFrom: world:<slug>` as provenance,
   * and then places or lists them exactly as an upload would. No host path crosses the wire.
   */
  z.object({
    kind: z.literal("borrow-artifacts"), worldId: UlidSchema, requestId: UlidSchema, slug: SlugSchema,
    /** Artifact file names within the source world's `artifacts/`. */
    files: z.array(z.string().min(1)).min(1).max(16),
    editor: EditorImportSchema,
  }).strict(),
  /**
   * Copy accepted takes of another production of this world into this production's Library
   * (issue 2953): `productionId` is where the takes are, `editor.productionId` the one being
   * cut. A copy through ordinary filing with `importedFrom: production:<id>`, never a reference,
   * so a later take there changes nothing here and the source production is never written.
   */
  z.object({
    kind: z.literal("borrow-takes"), worldId: UlidSchema, requestId: UlidSchema, productionId: SlugSchema,
    takeIds: z.array(TakeIdSchema).min(1).max(16),
    editor: EditorImportSchema,
  }).strict(),
  /**
   * 82a: place an artifact over the picture for a window.
   *
   * The only stored position on the cut. It amends turn 80's third binding for this lane alone —
   * a shot still cannot be dragged, because where a shot sits is the story's answer or the song's.
   */
  z
    .object({
      kind: z.literal("place-overlay"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      artifactId: ArtifactIdSchema,
      startSec: z.number().min(0).finite(),
      endSec: z.number().positive().finite(),
      /** Which lane received the drop; absent lands it on the bottom one. */
      lane: z.number().int().min(0).max(MAX_CLIP_LANE).optional(),
    })
    .strict(),
  /** 82a, lanes: move a clip already placed, which is the same act as placing it. */
  z
    .object({
      kind: z.literal("move-overlay"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      overlayId: prefixedIdSchema("ov"),
      startSec: z.number().min(0).finite(),
      endSec: z.number().positive().finite(),
      /** Absent leaves it on the lane it is on, so trimming need not restate that. */
      lane: z.number().int().min(0).max(MAX_CLIP_LANE).optional(),
    })
    .strict(),
  /** Lanes: separate a clip's sound onto the lane below, as two clips over one file. */
  z
    .object({
      kind: z.literal("split-overlay-audio"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      overlayId: prefixedIdSchema("ov"),
    })
    .strict(),
  /** Lanes: the exact inverse — the picture carries its own sound again and the twin goes. */
  z
    .object({
      kind: z.literal("rejoin-overlay-audio"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      overlayId: prefixedIdSchema("ov"),
    })
    .strict(),
  /** 82a: remove the placement. The artifact is untouched — it was only ever cited. */
  z
    .object({
      kind: z.literal("remove-overlay"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      overlayId: prefixedIdSchema("ov"),
    })
    .strict(),
  /** SPEC-013 R-19..R-21: local render of the derived cut; gaps become labelled slates. */
  z
    .object({
      kind: z.literal("export-cut"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      /** One episode's deliverable (issue #396); absent exports the production-wide cut. */
      episodeId: z.string().optional(),
      /** The saved timeline revision shown when this export was requested; null means legacy derivation. */
      timelineRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
      preset: ExportPresetSchema,
      /** Which subtitle track to deliver and how (SPEC-038 R-27); absent delivers none. */
      subtitles: z
        .object({
          trackId: TimelineTrackIdSchema,
          mode: SubtitleOutputModeSchema,
          sidecar: SidecarFormatSchema.optional(),
        })
        .strict()
        .optional(),
      /**
       * A copy that fits this many megabytes, in place of the preset's quality (SPEC-038 R-76, issue
       * 3354): 720p at most, in two passes, refused before it renders when the film is too long.
       */
      fitsInMb: FitsInMbSchema.optional(),
      /**
       * A stretch of the cut alone, in whole frames of the timeline (issue 3427): its picture, sound
       * and subtitles from `startFrame` up to `endFrame`, and a copy that fits a size sized from its
       * own length. Absent exports the whole cut, as every older client asks.
       */
      range: CutRangeSchema.optional(),
    })
    .strict(),
  /**
   * SPEC-038 R-25 (issue 683): draft a subtitle track from the Dialogue clips' speech. Explicit,
   * never automatic, and ordinary editable text once it exists; the draft records the model that
   * heard it without making that model the subtitle authority.
   */
  z
    .object({
      kind: z.literal("timeline-transcribe"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      baseRevision: z.number().int().min(0),
      language: LanguageTagSchema,
      trackId: TimelineTrackIdSchema,
    })
    .strict(),
  /**
   * Arke assembles one scene onto the timeline (SPEC-039, decided 2026-09-02): the scene
   * workspace's Generate hands off here, and the editor sends it as it opens. One revision,
   * one Undo entry, its notes on the entry; refused when the scene is already on the timeline.
   * `again` lays out a scene that is on it afresh, in place of its stretch (design turn 293c).
   */
  z
    .object({
      kind: z.literal("timeline-assemble"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      sceneId: z.string().min(1),
      baseRevision: z.number().int().min(0).nullable(),
      sourceFingerprint: z.string().min(1),
      again: z.literal(true).optional(),
      assemblyDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("cancel-export"), worldId: UlidSchema, exportId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("stop-comic-make"), worldId: UlidSchema, run: z.string().min(1).max(100) }).strict(),
  /** SPEC-013 R-22: a folder that reopens identically elsewhere — history kept, caches dropped. */
  z.object({ kind: z.literal("export-world"), worldId: UlidSchema }).strict(),
  /** SPEC-015 R-19: remove shelf membership while retaining bytes and provenance. */
  z
    .object({
      kind: z.literal("retire-artifact"),
      worldId: UlidSchema,
      artifactId: ArtifactIdSchema,
    })
    .strict(),
  z.object({ kind: z.literal("restore-artifact"), worldId: UlidSchema, artifactId: ArtifactIdSchema }).strict(),
  /** SPEC-015 R-1/R-6: file one artifact; large files come back needing stated-size consent. */
  z
    .object({
      kind: z.literal("file-artifact"),
      worldId: UlidSchema,
      sourcePath: z.string().min(1),
      links: z.array(z.string()).optional(),
      allowLarge: z.boolean().optional(),
      /** Files a replacement recording what it supersedes (R-5). */
      supersedes: z.string().optional(),
      /**
       * Who owns the filed artifact (SPEC-020 R-11). Three states, all meaningful:
       * a slug files it to that production, `null` files it to the world *explicitly*, and
       * absent leaves ownership to whatever the artifact already had.
       *
       * The distinction between `null` and absent is what makes the documented escape hatch work
       * (§2.5): re-filing scoped material from a world surface must be able to say "the world's",
       * and dedup returns an existing sidecar rather than creating one, so silence cannot mean it.
       */
      production: SlugSchema.nullable().optional(),
    })
    .strict(),
  /**
   * Attach from a chat: the host opens the picker and files what comes back. No path crosses
   * into the renderer in either direction — it asks, and learns only that artifacts now exist.
   */
  z
    .object({
      kind: z.literal("attach-files"),
      worldId: UlidSchema,
      links: z.array(z.string()).optional(),
      /** Ownership for everything the picker returns — same three states as `file-artifact`. */
      production: SlugSchema.nullable().optional(),
    })
    .strict(),
  /**
   * The same two gestures before a world exists. A genesis conversation has no world to file
   * into, so what is attached waits in the sandbox — which is also the agent's own working
   * directory, so it can read what you handed it — and moves into the world at Begin.
   */
  z
    .object({ kind: z.literal("genesis-attach"), genesisId: GenesisIdSchema, sourcePath: z.string().min(1) })
    .strict(),
  z.object({ kind: z.literal("genesis-attach-files"), genesisId: GenesisIdSchema }).strict(),
  /** SPEC-015 R-9..R-11: stage one — file everything, exclude system files, report all of it. */
  /**
   * SPEC-022 T-10: make a voice from a recording.
   *
   * `consent` is `z.literal(true)`, not a boolean. The model cannot tell whether the speaker in a
   * clip agreed to be cloned and neither can the app, so the wire refuses an unconsented clone
   * rather than leaving it to a handler that might forget — there is no way to spell the frame
   * that would carry `false`.
   *
   * `description` is required for the same reason `newClonedVoice` refuses without one:
   * `rankVoices` buries a candidate with no attributes, so a voice cloned FOR a character would
   * sink below every preset when ranked against her.
   */
  z
    .object({
      kind: z.literal("clone-voice"),
      transcript: z.string().trim().min(1).max(4000).optional(),
      worldId: UlidSchema,
      /**
       * A clip already staged by `stage-voice-clip`, never a path. The renderer has no path to
       * give: for a chosen file the host owns the dialog and what it returns (SPEC-001 R-9), and
       * for a recording there was never a file at all. Staging settles both before the name is
       * typed, which is also the order 74c draws.
       */
      clipId: z.string().min(1),
      name: z.string().min(1),
      description: z.string().min(1),
      consent: z.literal(true),
      /** The recording's language (ISO 639-1), for the reader that saves the voice under one (issue 1163); English when not said. */
      language: z.string().regex(/^[a-z]{2}$/).optional(),
      /** The sheet this was cloned while casting — a link for provenance, never ownership. */
      sheetId: SlugSchema.optional(),
    })
    .strict(),
  /**
   * SPEC-022 T-10: choose the clip, before anything is named.
   *
   * Two gestures reach the same staging point. `recorded` carries bytes because the renderer
   * genuinely holds them — the same shape `transcribe-dictation` already sends. `chosen` carries
   * nothing: the host opens its own picker and keeps the path, and what comes back to the
   * renderer is a name and a duration it can draw, never somewhere on disk.
   *
   * Staging validates the clip on arrival rather than at Save, so 74c can refuse a clip while it
   * is still the only thing on screen instead of losing a typed name to a refusal.
   */
  z
    .object({
      kind: z.literal("stage-voice-clip"),
      worldId: UlidSchema,
      requestId: z.string().min(1),
      source: z.discriminatedUnion("from", [
        z.object({ from: z.literal("chosen") }).strict(),
        z
          .object({
            from: z.literal("recorded"),
            audioBase64: z.string().min(1).max(8_000_000),
            contentType: z.string().min(1),
          })
          .strict(),
      ]),
    })
    .strict(),
  /** Let a staged clip go: the dialog was cancelled, and the temp file should not outlive it. */
  z.object({ kind: z.literal("discard-voice-clip"), clipId: z.string().min(1) }).strict(),
  /**
   * Delete a cloned voice (SPEC-046 R-15, issue 1162): the clip and the library entry go in one
   * commit, then every copy a hosted reader keeps on its account, best-effort. Refused while a
   * character's sheet still names the voice — the assignment is cleared on the sheet, never
   * silently here — and the provenance artifact stays: it records that a recording existed.
   */
  z.object({ kind: z.literal("delete-voice"), requestId: UlidSchema, worldId: UlidSchema, voiceId: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("import-folder"), worldId: UlidSchema, sourcePath: z.string().min(1) }).strict(),
  /** SPEC-015 R-12..R-14: stage two — grounded extraction into a pending batch. */
  z
    .object({ kind: z.literal("extract-artifact"), worldId: UlidSchema, artifactId: z.string().min(1) })
    .strict(),
  /** Stop reading it. The turn is interrupted and the file stays filed, unread. */
  z
    .object({ kind: z.literal("stop-extraction"), worldId: UlidSchema, artifactId: z.string().min(1) })
    .strict(),
  /**
   * Continuity after a chapter (turn 129): derived by a press, never by a save, one run per
   * chapter at a time, stoppable the way extraction is.
   */
  z
    .object({ kind: z.literal("derive-continuity"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) })
    .strict(),
  z
    .object({ kind: z.literal("stop-continuity"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) })
    .strict(),
  /**
   * The cast of lines (turn 130): cast by a press, never by a save, one run per chapter at a time,
   * stoppable. `changed` casts only the paragraphs edited since the cast (design turn 198, SPEC-012
   * R-68), worked out when the run starts, and merges their lines into the record.
   */
  z
    .object({ kind: z.literal("cast-voices"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), scope: z.literal("changed").optional() })
    .strict(),
  z
    .object({ kind: z.literal("stop-voices"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) })
    .strict(),
  /**
   * A correction to the cast (design turn 155, SPEC-012 R-62..R-65): the span — its paragraph,
   * words and occurrence — given a speaker, given to narration, or cleared of the author's pin.
   * Answered with `voices.record`, the record or the refusal in one clause.
   */
  z
    .object({
      kind: z.literal("set-voice-pin"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      paragraph: z.number().int().min(0),
      occurrence: z.number().int().min(0),
      quote: z.string().min(1).max(600),
      speaker: z.string().min(1).max(120).optional(),
      sheet: SlugSchema.optional(),
      narration: z.literal(true).optional(),
      clear: z.literal(true).optional(),
    })
    .strict(),
  /**
   * The audiobook (design turn 146, SPEC-047): read a chapter into kept takes — every block
   * that is not made, in reading order, priced once and confirmed by token when any of it is a
   * cloud voice — stop the run, leaving the takes made so far standing, and choose the book's
   * reading. One run per chapter at a time, keyed like the cast's.
   */
  z
    .object({
      kind: z.literal("read-audiobook-chapter"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      confirmationToken: z.string().min(1).optional(),
      /** A cloned voice among the readers: the remote engine its recording may go to (SPEC-022, SPEC-046). */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
      /** These blocks alone, made again whatever their state — the panel's `Make again` (SPEC-047 R-30). */
      blocks: z.array(z.string().min(1)).min(1).max(400).optional(),
      /**
       * Cast the paragraphs left to cast before a word is read (design turn 198, SPEC-012 R-69): the
       * confirm's ticked `Cast 2 paragraphs first`. Priced first, cast once the price is answered.
       */
      castFirst: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({ kind: z.literal("stop-audiobook"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) })
    .strict(),
  z
    .object({ kind: z.literal("set-audiobook-reading"), worldId: UlidSchema, productionId: SlugSchema, reading: AudiobookReadingSchema })
    .strict(),
  /** The shapes the book's pictures are made in (design turn 235a, SPEC-047 R-195): turning one on or off makes and removes nothing. */
  z
    .object({ kind: z.literal("set-audiobook-picture-shapes"), worldId: UlidSchema, productionId: SlugSchema, shapes: z.array(z.enum(["wide", "tall"])).min(1).max(2) })
    .strict(),
  /**
   * A block's picture made Tall (design turn 235, SPEC-047 R-196): recomposed from the picture it
   * has now, which rides as the reference, on the price the press showed. Answered as
   * `audiobook.picture-made` under the same id.
   */
  z
    .object({ kind: z.literal("make-audiobook-tall-picture"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1).max(40), confirmedMicroUsd: z.number().int().min(0), requestId: UlidSchema })
    .strict(),
  /**
   * `Make 290 tall` (235a, R-199): a Tall for every picture of the book without one, or with one
   * from an earlier picture, each from its current picture, one at a time. Followed through
   * `audiobook.tall-progress`, stopped by `stop-audiobook-tall-pictures`.
   */
  z
    .object({ kind: z.literal("make-audiobook-tall-pictures"), worldId: UlidSchema, productionId: SlugSchema, confirmedMicroUsd: z.number().int().min(0), requestId: UlidSchema })
    .strict(),
  z.object({ kind: z.literal("stop-audiobook-tall-pictures"), worldId: UlidSchema, productionId: SlugSchema }).strict(),
  /** The book's requests for a groupable reader (design turn 185d): several blocks a request, or one. */
  z
    .object({ kind: z.literal("set-audiobook-requests"), worldId: UlidSchema, productionId: SlugSchema, requests: z.enum(["grouped", "per-paragraph"]) })
    .strict(),
  /**
   * A grouped read's cut whose words did not match, kept as the block's take as it is (design
   * turn 185c): the author heard it and keeps it. Answered as `audiobook.record`.
   */
  z
    .object({ kind: z.literal("keep-audiobook-split"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1), requestId: UlidSchema.optional() })
    .strict(),
  /**
   * A speaker recorded by a person, or given back to their voice (design turn 155, SPEC-047
   * R-37): `narrator`, a sheet id, or a name no sheet carries. The book's choice, kept beside
   * `reading`; their blocks wait for a recording rather than being made.
   */
  z
    .object({ kind: z.literal("set-audiobook-recorded"), worldId: UlidSchema, productionId: SlugSchema, speaker: z.string().min(1).max(120), recorded: z.boolean() })
    .strict(),
  /**
   * How the narrator plays a character under `performed` (design turn 155g, SPEC-047 R-44):
   * a phrase of at most 60 characters on the book record, keyed by sheet id or a name no sheet
   * carries; null takes it away. Changing it makes that speaker's lines stale (R-45).
   */
  z
    .object({ kind: z.literal("set-audiobook-note"), worldId: UlidSchema, productionId: SlugSchema, speaker: z.string().min(1).max(120), note: z.string().min(1).max(PERFORMANCE_NOTE_MAX).nullable() })
    .strict(),
  /**
   * The book's own narrator (design turn 155h, SPEC-047 R-46), or null for the app's. Written
   * on the book record and nothing made; the takes a switch leaves current are the record's
   * choice again without a call (R-48). With `chapterId` (R-195), that chapter's own narrator is
   * cleared in the same write, so a chapter switched back to the book's narrator follows it:
   * one write, because two frames racing on the book record could keep either.
   */
  z
    .object({ kind: z.literal("set-audiobook-narrator"), worldId: UlidSchema, productionId: SlugSchema, voice: AudiobookReaderSchema.nullable(), chapterId: SlugSchema.optional() })
    .strict(),
  /**
   * A chapter's own narrator (SPEC-047 R-195), or null to read it in the book's narrator again.
   * Written on the book record and nothing made, as the book's narrator is (R-46, R-48).
   */
  z
    .object({ kind: z.literal("set-audiobook-chapter-narrator"), worldId: UlidSchema, productionId: SlugSchema, chapterId: SlugSchema, voice: AudiobookReaderSchema.nullable() })
    .strict(),
  /**
   * What a narrator switch would do, before it is made (R-46): the blocks that go stale across
   * the book, the direction the new reader cannot express, the price of reading the book
   * again, and the takes kept. Answered by `audiobook.narrator-quote`; nothing written. With a
   * chapter it is that chapter's switch (R-195): its blocks, its direction, its price, and
   * `voice: null` is the book's narrator rather than the app's. `clears` is the book's switch
   * made from a chapter with its own narrator, which `set-audiobook-narrator` with that
   * `chapterId` lets go in the same write: the quote weighs both (codex on PR 2168).
   */
  z
    .object({ kind: z.literal("quote-audiobook-narrator"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, voice: AudiobookReaderSchema.nullable(), chapterId: SlugSchema.optional(), clears: SlugSchema.optional() })
    .strict(),
  /**
   * A block heard as it would be read (R-45, R-46): its words with its direction and, under
   * `performed`, its speaker's note, in the narrator's voice or the voice given — a preview,
   * cached, never a take. The press on a priced button is the consent to a cloud reader's
   * price. Answered by `audiobook.heard`.
   */
  z
    .object({
      kind: z.literal("hear-audiobook-line"),
      quoteToken: z.string().min(1).max(256).optional(),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1),
      voice: AudiobookReaderSchema.optional(),
      /**
       * The block as the chapter's held proposal would send it (design turn 184b, SPEC-047
       * R-55): its proposed direction, the cast and notes the proposal carries. Kept as the
       * block's take when the proposal is accepted unchanged.
       */
      proposed: z.literal(true).optional(),
    })
    .strict(),
  /**
   * Direction beside the prose (SPEC-047 R-6..R-10): one block's plan set by hand, or cleared;
   * a chapter directed by the model — a derivation in the cast's discipline whose result is a
   * card accepted whole or discarded; and the acceptance, which writes the record and nothing
   * else. The coordinator supplies every hash from the block's words and refuses a control the
   * block's reader declares unsupported, so nothing reaches a run that could only flag it.
   */
  /**
   * A take a person recorded (design turn 155c, SPEC-047 R-34..R-36): the host's picker chooses
   * the file, the coordinator prepares and checks it and answers `audiobook.take-staged` under
   * the window's `requestId`; `keep` files it as the block's take under the rights given once,
   * answered as `audiobook.record` with the same id; `discard` lets the staged copy go.
   */
  z
    .object({
      kind: z.literal("stage-audiobook-take"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1),
      requestId: UlidSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("keep-audiobook-take"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      basis: z.enum(["self", "authorized", "licensed"]),
      performer: z.string().trim().min(1).max(80).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("discard-audiobook-take"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  /**
   * A recorded speaker's lines out and back (design turn 155d, SPEC-047 R-39): the script as a
   * PDF under `exports/`, answered `audiobook.script`; files the host's picker chooses, matched
   * by the id in each name and checked, answered `audiobook.lines-staged`; the files kept under
   * the rights given once, answered `audiobook.lines-kept`; or let go.
   */
  z
    .object({
      kind: z.literal("export-audiobook-script"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      speaker: z.string().min(1).max(120),
      label: z.string().min(1).max(120),
      scope: z.enum(["awaiting", "all"]),
      requestId: UlidSchema,
    })
    .strict(),
  z.object({ kind: z.literal("preview-audiobook-script"), worldId: UlidSchema, productionId: SlugSchema, speaker: z.string().min(1).max(120), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("stage-audiobook-lines"), worldId: UlidSchema, productionId: SlugSchema, speaker: z.string().min(1).max(120), requestId: UlidSchema }).strict(),
  z
    .object({
      kind: z.literal("keep-audiobook-lines"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      basis: z.enum(["self", "authorized", "licensed"]),
      performer: z.string().trim().min(1).max(80).optional(),
      files: z.array(z.string().min(1).max(260)).max(400),
    })
    .strict(),
  z.object({ kind: z.literal("discard-audiobook-lines"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  z
    .object({
      kind: z.literal("set-audiobook-block"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1),
      direction: AudiobookDirectionInputSchema.nullable(),
      /** Echoed on the record's answer, so a window can tell its own write's answer from another's. */
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * Join or Split pressed on a gap between two of the chapter's lines (design turn 198, SPEC-047
   * R-147..R-150): the gap named by the turns either side and the hash of their words as the press
   * saw them. A press the gap does not offer, a limit, or words changed since are refused. Answered
   * as `audiobook.record`.
   */
  z
    .object({
      kind: z.literal("set-audiobook-seam"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      press: z.enum(["join", "split"]),
      anchor: z.object({ before: AudiobookTurnPlaceSchema, after: AudiobookTurnPlaceSchema, textHash: z.string().min(1).max(200) }).strict(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /** Reset (design turn 198, R-151): every seam of the chapter back to the automatic split. Answered as `audiobook.record`. */
  z.object({ kind: z.literal("reset-audiobook-seams"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema.optional() }).strict(),
  /**
   * Group by beats (SPEC-047 R-172): the director names where each beat of the chapter begins and
   * the blocks of a beat are joined, the chapter's seams replaced. Answered as `audiobook.beats`,
   * the record as `audiobook.record`.
   */
  z.object({ kind: z.literal("group-chapter-beats"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema.optional() }).strict(),
  z
    .object({
      kind: z.literal("direct-chapter"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      /**
       * What the sheet's `Also` asks for (design turn 184a, SPEC-047 R-52, R-54): the lines cast
       * first, under `performed` or `cast`, so the one proposal carries who speaks and how; and the
       * missing speaker notes drafted from the sheets. A chapter note is no longer drafted (R-53).
       */
      cast: z.literal(true).optional(),
      speakerNotes: z.literal(true).optional(),
    })
    .strict(),
  /** What `Direct this chapter` would read (design turn 184a, R-51), answered as `direction.reads`; nothing run. */
  z.object({ kind: z.literal("preview-direction"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema }).strict(),
  /**
   * The book note, or with `chapterFile` that chapter's note taken away (design turn 184, SPEC-047
   * R-53): at most 300 characters on the book record; null takes it away. A chapter note is only
   * cleared now, never written. Changing either makes the blocks it leads stale.
   */
  z
    .object({
      kind: z.literal("set-audiobook-reading-note"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1).optional(),
      note: z.string().min(1).max(CADENCE_NOTE_MAX).nullable(),
    })
    .strict(),
  /** The missing speaker notes drafted from the speakers' sheets (design turn 184c, R-54), answered as `audiobook.speaker-notes`; an author's note is never replaced. */
  z.object({ kind: z.literal("draft-audiobook-speaker-notes"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  /**
   * The door (SPEC-047 R-29): a row a chapter with its counts, the voices and the price, answered
   * as `audiobook.door`; and the book read as one run (R-16, R-17) — every chapter with prose in
   * order, priced once, stopped and resumed like a chapter's.
   */
  z.object({ kind: z.literal("open-audiobook"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  /**
   * The book as a listener hears it (design turn 186, SPEC-047 R-66..R-71): the made chapters in
   * order with their takes, gaps and pictures, answered as `audiobook.listening`. Nothing written.
   */
  z.object({ kind: z.literal("open-audiobook-listening"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, scope: AudiobookScopeSchema.optional() }).strict(),
  /**
   * The audiobook's opening and closing credits (design turn 252, SPEC-047 R-210 – R-213): their
   * details, words and states, answered as `audiobook.credits`. Read as a chapter is, by
   * `read-audiobook-chapter` naming `audiobook-credits`. Nothing written by opening.
   */
  z.object({ kind: z.literal("open-audiobook-credits"), worldId: UlidSchema, productionId: SlugSchema }).strict(),
  /**
   * A detail set, or a credit's words written over its draft (R-211); words set to null go back
   * to the draft. A detail changed redrafts every credit whose words were never written over.
   * Answered as `audiobook.credits`.
   */
  z
    .object({
      kind: z.literal("set-audiobook-credits"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      details: AudiobookCreditDetailsSchema.optional(),
      words: z
        .object({
          opening: z.string().max(CREDIT_WORDS_MAX).nullable().optional(),
          closing: z.string().max(CREDIT_WORDS_MAX).nullable().optional(),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ kind: z.literal("quote-audiobook-motion"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1), model: z.string().min(1), params: AudiobookMotionQuoteSchema.shape.params, prompt: AudiobookMotionQuoteSchema.shape.prompt, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("make-audiobook-motion"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1), quote: AudiobookMotionQuoteSchema, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("stop-audiobook-motion"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("choose-audiobook-motion"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1), choice: z.enum(["candidate", "still", "behavior"]), behavior: z.enum(["repeat", "hold"]), artifactId: z.string().optional(), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("audiobook-word-timing"), worldId: UlidSchema, productionId: SlugSchema, action: z.enum(["read", "status", "prepare", "stop"]), chapters: z.array(SlugSchema).optional(), blocks: z.array(z.object({ chapterId: SlugSchema, key: z.string().min(1) }).strict()).min(1).optional(), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("audiobook-words"), worldId: UlidSchema, productionId: SlugSchema, action: z.enum(["read", "check", "stop"]), chapters: z.array(SlugSchema).min(1).max(1000).optional(), blocks: z.array(z.object({ chapterId: SlugSchema, key: z.string().min(1).max(200) }).strict()).min(1).max(10000).optional(), requestId: UlidSchema }).strict(),
  /**
   * A picture set on a block, or taken off it with null (design turn 186c, R-69): a picture the
   * world holds, by its world-relative path, and the tab it was chosen on. Answered as
   * `audiobook.record` with the same id.
   */
  z
    .object({
      kind: z.literal("set-audiobook-picture"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1),
      picture: z.object({ file: z.string().min(1).max(1000), source: AudiobookPictureSourceSchema, tallFrom: z.string().min(1).max(1000).optional() }).strict().nullable(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * A picture moved along the words (design turn 237, SPEC-047 R-205): from where it stands to the
   * start of another sentence, by their picture keys — a block's own or a mark's. It keeps its
   * picture, shapes, look, shot, focus and motion. A place with a picture already, or words no
   * longer there, is refused. Answered as `audiobook.record`.
   */
  z
    .object({
      kind: z.literal("move-audiobook-picture"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      from: z.string().min(1).max(40),
      to: z.string().min(1).max(40),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * Where a block's picture's subject stands (design turn 197b): dragged in the video's preview,
   * kept on the picture, `null` back to the centre. Answered as `audiobook.record`.
   */
  z
    .object({
      kind: z.literal("set-audiobook-picture-focus"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1),
      focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict().nullable(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * A picture suggested for a block (design turn 191a, SPEC-047 R-99): the writing service reads
   * the block, the chapter around it, who is in it and their look, and drafts one editable
   * prompt, with who rides as a reference, the model, the ratio and the price. Nothing is made
   * and nothing is spent. Answered as `audiobook.picture-suggestion` under the same id.
   */
  z.object({ kind: z.literal("suggest-audiobook-picture"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), block: z.string().min(1).max(40), requestId: UlidSchema }).strict(),
  /**
   * A suggestion made (R-99): the prompt as the author left it and who is in it, through the
   * Bench as any image is, filed on the block as its picture. `confirmedMicroUsd` is the price
   * the press showed: a price that has moved past it is refused, not spent. Answered as
   * `audiobook.picture-made` under the same id.
   */
  z
    .object({
      kind: z.literal("make-audiobook-picture"),
      reuse: PictureReuseSchema.optional(),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1).max(40),
      prompt: z.string().min(1).max(PICTURE_PROMPT_MAX),
      who: z.array(z.string().min(1).max(120)).max(24),
      /** The frame the suggestion named (design turn 193, R-118): which of each look's images rides. */
      frame: z.string().max(120).optional(),
      /** The suggestion's shot, kept on the picture it makes so its card still shows it (design turn 194g). */
      shot: PictureShotSchema.optional(),
      /**
       * The looks chosen for this picture alone (design turn 193d, SPEC-047 R-146), by person: a kit
       * look's id or the main photo. Each rides for that person in place of the chapter's choice and
       * is stamped `only`. Absent, the block's held choices are used, else the picture's own.
       */
      looks: PictureOwnLooksSchema.optional(),
      confirmedMicroUsd: z.number().int().min(0),
      requestId: UlidSchema,
      /**
       * Its Tall too (design turn 235, R-196): made from the picture once it lands, answered as
       * `audiobook.picture-made` under this id. Held by the coordinator with the request, never by
       * a window, so another block opened meanwhile cannot take it (codex on PR 2166).
       */
      tall: z.object({ requestId: UlidSchema, confirmedMicroUsd: z.number().int().min(0) }).strict().optional(),
    })
    .strict(),
  /**
   * Update prompt (design turn 193d, SPEC-047 R-146): a person's look for this picture is not the
   * one the prompt was written for, so the writing service rewrites that person's clothing words
   * from the look now chosen — `from` and `to` each a kit look's id or the main photo — and leaves
   * every other word as the author has it. Nothing is made or spent. Answered as
   * `audiobook.picture-prompt` under the same id.
   */
  z
    .object({
      kind: z.literal("rewrite-audiobook-picture-prompt"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1).max(40),
      prompt: z.string().min(1).max(PICTURE_PROMPT_MAX),
      changes: z
        .array(z.object({ key: z.string().min(1).max(120), from: z.string().min(1).max(120), to: z.string().min(1).max(120) }).strict())
        .min(1)
        .max(24),
      requestId: UlidSchema,
    })
    .strict(),
  /**
   * Illustrate this chapter (design turn 191b, SPEC-047 R-101): the writing service reads the
   * chapter, its cast and places, the look and the art direction, and proposes where the pictures
   * go and what each shows — sparse, never over a picture the author set. Held until accepted or
   * discarded; nothing is made or spent by reading. Answered as `illustration.finished`.
   */
  z.object({ kind: z.literal("illustrate-chapter"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) }).strict(),
  z.object({ kind: z.literal("refresh-illustration-references"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), proposalId: z.string().min(1).max(64) }).strict(),
  z.object({ kind: z.literal("discard-illustration"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) }).strict(),
  /**
   * The proposal accepted (R-102): the rows left unskipped, made one at a time through the Bench
   * under ONE confirm of the total (`confirmedMicroUsd` is the price Accept showed), each filed on
   * its block as it lands. A row held for a missing reference goes only if named in `without`.
   * Answered as `illustration.progress`.
   */
  z
    .object({
      kind: z.literal("accept-illustration"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      proposalId: z.string().min(1).max(64),
      blocks: z.array(z.string().min(1).max(40)).max(ILLUSTRATION_ROWS_MAX),
      without: z.array(z.string().min(1).max(40)).max(ILLUSTRATION_ROWS_MAX).optional(),
      confirmedMicroUsd: z.number().int().min(0),
    })
    .strict(),
  /** Stop keeps what is made and costs nothing more (R-102). */
  z.object({ kind: z.literal("stop-illustration"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) }).strict(),
  /**
   * The chapter read for its look (design turn 191c, SPEC-047 R-98): the place, the time and the
   * light and what each character wears here, asked of the writing service once and kept on the
   * chapter's record — the author's own lines never replaced. Nothing is spent. Answered as
   * `audiobook.record` under the same id, or refused there in one clause.
   */
  z.object({ kind: z.literal("derive-audiobook-look"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema }).strict(),
  /**
   * One line of the look written by the author (R-98): the place's, or one character's; null takes
   * the line away. Written lines are the author's for good. Answered as `audiobook.record`.
   */
  z
    .object({
      kind: z.literal("set-audiobook-look"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      target: LookTargetSchema,
      text: z.string().max(LOOK_LINE_MAX * 2).nullable(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /** Explicit identity choice for an existing unresolved chapter line; no new sheet or reference is made. */
  z.object({ kind: z.literal("link-audiobook-character"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), key: z.string().min(1).max(120), expectedName: z.string().min(1).max(120), expectedHash: z.string().min(1).max(128), sheetId: SlugSchema, requestId: UlidSchema }).strict(),
  /**
   * Which chapters of the book chose each kit look (design turn 193, SPEC-047 R-114): read from the
   * chapters' records, nothing changed. Answered as `audiobook.looks` under the same id.
   */
  z.object({ kind: z.literal("read-audiobook-looks"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, coverage: z.boolean().optional() }).strict(),
  /**
   * A kit look chosen for a character in this chapter (design turn 193, SPEC-047 R-112), or the
   * choice taken away with null. Chosen by pointer; the look stays unattached (SPEC-017 R-18). The
   * character's line becomes the look's own clothing line. Answered as `audiobook.record`.
   *
   * From a block's look menu (design turn 193d, R-146) it names the `block`: with `only`, the look
   * (null: the main photo) is chosen for that block's picture alone and held on the block until it
   * is made, the chapter left as it is; without, it is the chapter's choice, as above, and that
   * block's picture follows it — any look chosen for it alone for this person is let go.
   */
  z
    .object({
      kind: z.literal("choose-audiobook-look"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      key: z.string().min(1).max(120),
      name: z.string().min(1).max(120).optional(),
      sheet: SlugSchema.optional(),
      lookId: z.string().min(1).max(120).nullable(),
      block: z.string().min(1).max(40).optional(),
      only: z.literal(true).optional(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * One block's timing set by the author (design turn 187, SPEC-047 R-81): its start, the pause
   * after it, plays under another block, its take's trim, its grouped cut's nudge, or reset.
   * Answered as `audiobook.record` with the same id, or refused there in one clause.
   */
  z
    .object({
      kind: z.literal("set-audiobook-timing"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      block: z.string().min(1).max(40),
      timing: BlockTimingInputSchema,
      requestId: UlidSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("read-audio-studio"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema }).strict(),
  /**
   * Spans of an episode's saved mix that just played whole, in seconds, on the base they were
   * heard on (design turn 230o, issue 1882). The person's own listening; a stale base records nothing.
   */
  z.object({ kind: z.literal("record-audio-heard"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), base: z.string().regex(/^[a-f0-9]{64}$/),
    spans: z.array(z.tuple([z.number().min(0), z.number().min(0)])).min(1).max(50) }).strict(),
  /** What of an episode's mix has been heard, for the script's Review (issue 1882): answered as `audio-studio.heard`. */
  z.object({ kind: z.literal("read-audio-heard"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("decide-audio-studio-proposal"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema, id: z.string().min(1).max(160), version: z.number().int().min(1), decision: z.enum(["keep", "apply"]) }).strict(),
  z.object({ kind: z.literal("edit-audio-studio"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema, base: z.string().regex(/^[a-f0-9]{64}$/), edit: AudioArrangementEditSchema }).strict(),
  z.object({ kind: z.literal("read-audio-studio-source"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema, file: z.string().min(1).max(1000), expectedHash: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(), waveform: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal("preview-audio-studio"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema,
    base: z.string().regex(/^[a-f0-9]{64}$/), edit: AudioArrangementEditSchema.optional(), solo: z.array(z.string().min(1).max(160)).max(128).optional(),
    window: z.object({ from: z.number().int().nonnegative(), to: z.number().int().positive() }).strict().optional() }).strict(),
  z.object({ kind: z.literal("stop-audio-studio-preview"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  /**
   * A reaction, a bed or a sound at a block set, changed (by its key) or taken away (null) —
   * design turn 187, SPEC-047 R-83, R-84. A new one takes the next free key. Answered as
   * `audiobook.record` with the same id, or refused there in one clause.
   */
  z
    .object({
      kind: z.literal("set-audiobook-reaction"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      key: z.string().min(1).max(40).nullable(),
      reaction: ReactionInputSchema.nullable(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("set-audiobook-bed"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      key: z.string().min(1).max(40).nullable(),
      bed: BedInputSchema.nullable(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("set-audiobook-sound"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      key: z.string().min(1).max(40).nullable(),
      sound: BlockSoundInputSchema.nullable(),
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * Propose timing (design turn 187b, SPEC-047 R-86): read off the chapter as it stands — the
   * takes' ends heard on this machine, the words, the cast — answered as
   * `audiobook.timing-proposal`. Nothing written, nothing spent.
   */
  z.object({ kind: z.literal("propose-audiobook-timing"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1), requestId: UlidSchema }).strict(),
  /** The proposal accepted whole (R-86): written by Arke where the author's timing does not stand; answered as `audiobook.record`. */
  z
    .object({
      kind: z.literal("accept-audiobook-timing"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      proposal: TimingProposalSchema,
      requestId: UlidSchema.optional(),
    })
    .strict(),
  /**
   * The chapter as it sounds with its timing (R-85): rendered by the one mixer, or a window of it
   * around a block, and answered as `audiobook.mix` with the file to play. Nothing is written to
   * the world but its cache.
   */
  z
    .object({
      kind: z.literal("render-audiobook-mix"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      requestId: UlidSchema,
      window: z.object({ from: z.number().min(0), to: z.number().positive() }).strict().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("read-audiobook-book"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      confirmationToken: z.string().min(1).optional(),
      voiceUploadConfirmedFor: z.string().min(1).optional(),
    })
    .strict(),
  z.object({ kind: z.literal("stop-audiobook-book"), worldId: UlidSchema, productionId: SlugSchema }).strict(),
  /** The card put away: the coordinator holds a proposal until it is accepted or discarded, so a window that reconnects sees it again. */
  z.object({ kind: z.literal("discard-direction"), worldId: UlidSchema, productionId: SlugSchema, chapterFile: z.string().min(1) }).strict(),
  z
    .object({
      kind: z.literal("accept-direction"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      /** The card's acceptance, named, so its answer — the record, or the refusal — is this one's and no other write's (codex on PR 1186). */
      requestId: UlidSchema,
      /** The prose the directions were made for: a chapter that moved since refuses them. */
      hash: z.string().min(1),
      directions: z.record(z.string().min(1), AudiobookDirectionInputSchema),
      /** The card accepted, by the name the coordinator gave it (codex on PR 1476): its held cast and drafted notes are written only for that card. */
      proposalId: z.string().min(1).max(64).optional(),
    })
    .strict(),
  /**
   * A manuscript out and a manuscript in (turn 131, SPEC-012 §2.4.3). The export lands under
   * the world's `exports/` and reports through `export.progress`; the import is read by the host
   * and shown before anything is written, then appended in one commit.
   */
  z.object({ kind: z.literal("list-story-publications"), requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("publish-story"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, input: StoryPublishActionSchema }).strict(),
  z.object({
      kind: z.literal("export-manuscript"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      format: z.enum(["docx", "epub"]),
      /** The EPUB's language, as the sheet named it — a BCP 47 tag in full shape (codex on PR 916); the world records none. */
      language: z.string().refine(isManuscriptLanguage, "expected a BCP-47 language tag").optional(),
    })
    .strict(),
  /** The world's exports folder, or with `dir` one package in it (design turn 186e): a single folder name, never a path. */
  z
    .object({
      kind: z.literal("open-exports-folder"),
      worldId: UlidSchema,
      dir: z.string().regex(/^[A-Za-z0-9._-]+$/).optional(),
      /** A video or the completed audiobook player, opened by the host. */
      file: z.union([z.literal("player.html"), z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*\.mp4$/)]).optional(),
    })
    .strict(),
  /**
   * The audiobook as the player (design turn 186e, SPEC-047 R-72): a web package of the chapters
   * read whole, their audio and their pictures, answered as `audiobook.exported`.
   */
  z
    .object({
      kind: z.literal("export-audiobook-player"),
      scope: AudiobookScopeSchema.optional(),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** The package's id, chosen by the window so it can find the package again after a reconnect lost the answer. */
      exportId: z.string().regex(/^ab_[0-9A-HJKMNP-TV-Z]{26}$/).optional(),
    })
    .strict(),
  /** Retail chapter files, SPEC-047 R-22–R-28; same scoped result event and cancellation owner. */
  z.object({ kind: z.literal("export-audiobook-chapters"), scope: AudiobookScopeSchema.optional(), worldId: UlidSchema,
    productionId: SlugSchema, requestId: UlidSchema, exportId: z.string().regex(/^ab_[0-9A-HJKMNP-TV-Z]{26}$/).optional() }).strict(),
  /**
   * The world package for Arke Player (design turn 233, SPEC-058 R-1 – R-8): the book and the
   * illustrated narration of the chapters read whole, in one ZIP under `exports/`, answered as
   * `arke-player.exported` and followed in Activity through `export.progress`.
   */
  z
    .object({
      kind: z.literal("export-arke-player"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** Chosen by the window, so it can find the package again after a reconnect lost the answer. */
      exportId: z.string().regex(/^ap_[0-9A-HJKMNP-TV-Z]{26}$/),
      /**
       * The book and the pictures' loops are each the author's to leave out (233a); the pictures' Size
       * (235d), full when absent; and Release (236d): absent for the whole world, else a part of the
       * chapters named, with the author's schedule.
       */
      options: z.object({ book: z.boolean(), motion: z.boolean(), size: z.enum(ARKE_PLAYER_PICTURE_SIZES).optional(), part: ArkePlayerPartRequestSchema.optional() }).strict(),
    })
    .strict(),
  /**
   * A world's guide alone for Arke Player (SPEC-059 R-10, design turn 276g): the world and its public
   * Guide in one ZIP under `exports/`, with no production, made from the Guide page's Export and
   * answered as `guide-alone.exported`.
   */
  z.object({ kind: z.literal("export-guide-alone"), worldId: UlidSchema, requestId: UlidSchema, exportId: z.string().regex(/^ap_[0-9A-HJKMNP-TV-Z]{26}$/) }).strict(),
  /**
   * What Export → Arke Player would make of an interactive movie or a visual novel (design turn
   * 245a – 245c, SPEC-058 R-89): its rows, its estimate and what stands in the way, at the picture
   * Size chosen, answered as `story.export-state`. Nothing is made.
   */
  z.object({ kind: z.literal("read-story-export"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, size: z.enum(ARKE_PLAYER_PICTURE_SIZES).optional() }).strict(),
  /**
   * The audiobook as a video (design turn 197, SPEC-047): the chapters read whole rendered to MP4
   * on this machine, one a chapter or one for the book, answered as `audiobook.video-exported`
   * and followed in Activity through `export.progress`.
   */
  z
    .object({
      kind: z.literal("export-audiobook-video"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      /** Chosen by the window, so it can find the render again after a reconnect lost the answer. */
      exportId: z.string().regex(/^vb_[0-9A-HJKMNP-TV-Z]{26}$/),
      options: AudiobookVideoOptionsSchema,
    })
    .strict(),
  /** What a video render with these options would make, and this machine's rates: answered as `audiobook.video-state`. */
  z.object({ kind: z.literal("read-audiobook-video"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema, options: AudiobookVideoOptionsSchema }).strict(),
  /** The world's web packages — interactive, visual novel and audiobook — answered as `web-packages.listed`. */
  z.object({ kind: z.literal("list-web-packages"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  /** One entry of the world's Guide (SPEC-059 R-4, R-8): what is public and when, written to `guide.json`. */
  z.object({ kind: z.literal("set-guide-entry"), worldId: UlidSchema, change: SetGuideEntrySchema }).strict(),
  /** The Guide's teasers (SPEC-059 R-24, R-27), replaced whole in the author's order. */
  z.object({ kind: z.literal("set-guide-teasers"), worldId: UlidSchema, change: SetGuideTeasersSchema }).strict(),
  /** The story every public section of the Guide waits for (SPEC-059 R-41). */
  z.object({ kind: z.literal("set-guide-story"), worldId: UlidSchema, change: SetGuideStorySchema }).strict(),
  /** Draft (SPEC-059 R-40): one entry's description, or every public one still without, answered as `guide.drafting`. */
  z.object({ kind: z.literal("draft-guide-description"), ...DraftGuideDescriptionRequestSchema.shape }).strict(),
  /** Stop (274c): ends the world's Draft run after the description being written now is abandoned. */
  z.object({ kind: z.literal("stop-guide-drafting"), worldId: UlidSchema }).strict(),
  /**
   * A music production's tracks (SPEC-060 R-5 – R-7, design turn 238). Each writes `music.json`
   * through the production store. Adding a second track to a Single makes it an Album only when
   * the person said so (`makeAlbum`): a Single holds one track.
   */
  z.object({ kind: z.literal("music-track-add"), worldId: UlidSchema, productionId: SlugSchema, artifactId: ArtifactIdSchema, makeAlbum: z.boolean().optional() }).strict(),
  z.object({
    kind: z.literal("music-track-update"),
    worldId: UlidSchema,
    productionId: SlugSchema,
    trackId: SlugSchema,
    title: z.string().trim().min(1).max(200).optional(),
    /** Plain text; an empty string clears them. */
    lyrics: z.string().max(20_000).optional(),
  }).strict(),
  z.object({ kind: z.literal("music-track-remove"), worldId: UlidSchema, productionId: SlugSchema, trackId: SlugSchema }).strict(),
  /** The tracks in their new order, every one of them. */
  z.object({ kind: z.literal("music-tracks-reorder"), worldId: UlidSchema, productionId: SlugSchema, order: z.array(SlugSchema).min(1).max(64) }).strict(),
  /** The album's cover (R-5): an image on the shelf, or null to clear it. */
  z.object({ kind: z.literal("music-set-cover"), worldId: UlidSchema, productionId: SlugSchema, artifactId: ArtifactIdSchema.nullable() }).strict(),
  /** Draft with Arke (R-7): the lyricist's words for a track, answered as `music.lyrics-drafted`. */
  z.object({ kind: z.literal("music-draft-lyrics"), worldId: UlidSchema, productionId: SlugSchema, trackId: SlugSchema, requestId: UlidSchema, description: z.string().trim().min(1).max(2_000) }).strict(),
  /** Where each track is heard in the world's other productions (R-14), answered as `music.heard-in`. */
  z.object({ kind: z.literal("read-music-heard-in"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  /** Play all (R-8): the album rendered as the export renders it, answered as `music.rendered`. */
  z.object({ kind: z.literal("render-music"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  /**
   * A track's composer (design turn 238i, SPEC-060 R-9): takes made in the album's own Bench
   * session at the Bench's quote, tagged to the track. Answered as the Bench answers a dispatch
   * (`queue.result` by requestId), then `music.takes`.
   */
  z.object({
    kind: z.literal("music-track-make"),
    worldId: UlidSchema,
    productionId: SlugSchema,
    trackId: SlugSchema,
    requestId: UlidSchema,
    composer: z.object({ provider: z.string().min(1), model: z.string().min(1), params: BenchParamsSchema, brief: z.string().max(4_000) }).strict(),
  }).strict(),
  /** Choose a take as its track's (238i, R-10): kept to the shelf if it is not yet, and played from there. */
  z.object({ kind: z.literal("music-track-choose"), worldId: UlidSchema, productionId: SlugSchema, trackId: SlugSchema, sessionId: SessionIdSchema, takeId: TakeIdSchema, requestId: UlidSchema }).strict(),
  /**
   * The track editor's Save (238j, R-11): its trim, fades and sections, applied at render and
   * never to the take. A null trim plays the whole source.
   */
  z.object({ kind: z.literal("music-track-edit"), worldId: UlidSchema, productionId: SlugSchema, trackId: SlugSchema, ...MusicTrackEditSchema.shape }).strict(),
  /**
   * The album's sequence (238k, R-13): each track's join to the next — a gap, a crossfade, or
   * back to back — and its loudness target.
   */
  z.object({ kind: z.literal("music-sequence-set"), worldId: UlidSchema, productionId: SlugSchema, ...MusicSequenceSchema.shape }).strict(),
  /** The takes of the album's Bench session by track (238i), answered as `music.takes`. */
  z.object({ kind: z.literal("read-music-takes"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  /** A waveform of a world audio file (238j, 238k), answered as `music.waveform`. */
  z.object({ kind: z.literal("read-music-waveform"), worldId: UlidSchema, file: z.string().min(1).max(1000), requestId: UlidSchema }).strict(),
  /** The sentences a character speaks in takes of chapters read whole (R-6), answered as `guide.voice-lines`. */
  z.object({ kind: z.literal("list-guide-voice-lines"), ...GuideVoiceLinesRequestSchema.shape }).strict(),
  z.object({ kind: z.literal("pick-manuscript"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  z.object({ kind: z.literal("import-manuscript"), worldId: UlidSchema, productionId: SlugSchema, requestId: UlidSchema }).strict(),
  /** The same file read again at the level the person chose (turn 131): the held document, nothing written. */
  z
    .object({
      kind: z.literal("reread-manuscript"),
      worldId: UlidSchema,
      productionId: SlugSchema,
      requestId: UlidSchema,
      headingLevel: z.enum(["title", "subtitle", "heading1", "heading2", "document"]),
    })
    .strict(),
  z.object({ kind: z.literal("cancel-manuscript"), worldId: UlidSchema, requestId: UlidSchema }).strict(),
  /** SPEC-015 R-15: per-candidate resolution; accepts commit individually, rejects leave no trace. */
  z
    .object({
      kind: z.literal("resolve-extraction"),
      worldId: UlidSchema,
      artifactId: z.string().min(1),
      candidateHash: z.string().min(1),
      decision: z.enum(["accept", "reject"]),
    })
    .strict(),
  /** SPEC-016 R-12: check for an update; nothing installs without the user. */
  z.object({ kind: z.literal("check-updates") }).strict(),
  /** SPEC-016 R-13: download the update now. */
  z.object({ kind: z.literal("download-update") }).strict(),
  /** Shut local work down safely, then hand the downloaded update to the installer. */
  z.object({ kind: z.literal("install-update-and-restart") }).strict(),
  /** Arm the downloaded update for installation after the next confirmed clean close. */
  z.object({ kind: z.literal("install-update-on-close") }).strict(),
  /** Clear a one-time successful-update notification after the renderer presents it. */
  z.object({ kind: z.literal("acknowledge-update") }).strict(),
  /** SPEC-016 R-15: a diagnostics bundle safe to paste publicly. */
  z.object({ kind: z.literal("generate-diagnostics") }).strict(),
  /**
   * SPEC-032 R-33's on-demand half: opening the Diagnostics view asks for a fresh derivation,
   * so a quiet session's staleness marks and derivation instant are current when somebody
   * finally looks. Coalesced like any other trigger; never a timer.
   */
  z.object({ kind: z.literal("refresh-diagnostics") }).strict(),
  /** Turn 240: resource-only UI observations never accelerate storage or provider probing. */
  z.object({ kind: z.literal("refresh-system-resources") }).strict(),
  /** Host presentation/policy controls; opening an incident never invokes these. */
  z.object({ kind: z.literal("recovery-set-mode"), requestId: UlidSchema, mode: RecoveryModeSchema }).strict(),
  z.object({ kind: z.literal("recovery-set-advanced"), requestId: UlidSchema, settings: RecoveryAdvancedSettingsSchema }).strict(),
  z.object({ kind: z.literal("recovery-set-preferences"), requestId: UlidSchema,
    preferences: z.object({ transientMuted: z.boolean().optional(), desktopOptIn: z.boolean().optional() }).strict() }).strict(),
  z.object({ kind: z.literal("recovery-history-control"), requestId: UlidSchema, command: RecoveryHistoryCommandSchema }).strict(),
  z.object({ kind: z.literal("recovery-history-read"), requestId: UlidSchema, query: RecoveryHistoryQuerySchema }).strict(),
  RecoveryActionCommandSchema,
  /**
   * The grouped-read probe (design turn 185): the same few consecutive blocks of a chapter read
   * as one request three ways — every turn its whole style, the notes once with each later turn
   * its own direction, and that with a run under one direction merged into one turn — in the
   * book's narrator, and answered `probe.grouped-read` with each file, its length and what this
   * machine heard. A diagnostic sent from the scripts, never drawn: three real, priced requests
   * a person runs once to choose how a groupable reader packs.
   */
  z
    .object({
      kind: z.literal("probe-grouped-read"),
      requestId: UlidSchema,
      productionId: SlugSchema,
      chapterFile: z.string().min(1),
      /** The first block to read; absent picks the first run that holds a line and narration. */
      from: z.string().min(1).optional(),
      count: z.number().int().min(2).max(8).optional(),
    })
    .strict(),
  /** SPEC-016 R-17: open the data location in the file manager. */
  z.object({ kind: z.literal("open-data-folder") }).strict(),

  // ---- the bench (issue 305) ----------------------------------------------
  /**
   * Open a session: by id from a durable URL, or with none — which resumes the world's most
   * recently updated session and creates one only when the world has none. The answer is the
   * snapshot's `bench` workspace; nothing is queued and nothing is spent.
   */
  z
    .object({ kind: z.literal("bench-open"), worldId: UlidSchema, sessionId: SessionIdSchema.optional() })
    .strict(),
  /** Prepare a fresh production-bound session from authoritative scene state. Nothing is spent. */
  z
    .object({
      kind: z.literal("bench-open-subject"),
      /** A checklist handoff must still be needed when the coordinator prepares the shot. */
      requireMissingStartFrame: z.literal(true).optional(),
      worldId: UlidSchema,
      requestId: UlidSchema,
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      subject: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("shot"), shotId: ShotIdSchema }).strict(),
        z.object({ kind: z.literal("board"), memberShotIds: z.array(ShotIdSchema).min(1) }).strict(),
      ]),
      /**
       * A shot opens in image mode (SPEC-036 R-23) unless the Stage asks for video — `Render
       * with this` wants the clip, with the playblast riding and the move written as beats.
       * Ignored for a board, which is video by definition.
       */
      mode: z.enum(["image", "video"]).optional(),
    })
    .strict(),
  /** Reassemble a subject session's words from the current production and script. */
  z
    .object({
      kind: z.literal("bench-rebuild-subject"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
    })
    .strict(),
  /** Clear-the-bench: a NEW session. The old one keeps running; nothing is cancelled by this. */
  z.object({
    kind: z.literal("bench-new-session"),
    worldId: UlidSchema,
    picture: z.object({ source: PictureReuseSchema, prompt: z.string().min(1).max(PICTURE_PROMPT_MAX) }).strict().optional(),
    /**
     * A fresh image session set to a shape, with words to start from: Make cover opens one at
     * 1:1 for a music cover (SPEC-060 R-5, call 5), so the cover is made square, never cut.
     */
    image: z.object({ aspect: z.string().min(1).max(20), brief: z.string().max(4_000) }).strict().optional(),
  }).strict(),
  z.object({ kind: z.literal("bench-close"), worldId: UlidSchema }).strict(),
  z
    .object({
      kind: z.literal("bench-set-title"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      title: z.string().max(200).nullable(),
    })
    .strict(),
  /** The composer, whole. Debounced by the client; each landing replaces the previous state. */
  z
    .object({
      kind: z.literal("bench-compose"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      mode: BenchModeSchema,
      provider: z.string(),
      model: z.string(),
      params: BenchParamsSchema,
      brief: z.string().max(100_000),
    })
    .strict(),
  /**
   * Attach already-filed sources, in the order picked. Token allocation is the coordinator's:
   * re-adding a source the registry knows restores its old token; a new source takes the next
   * number of its kind. Each pick's `replace` names the active token that gives way when the
   * set is at the model's ceiling. One message on purpose — the picker commits a checked set
   * together, and N separate frames would race each other's token allocation.
   */
  z
    .object({
      kind: z.literal("bench-add-reference"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      picks: z
        .array(
          z
            .object({
              source: z.discriminatedUnion("source", [
                z.object({ source: z.literal("artifact"), artifactId: z.string().min(1) }).strict(),
                z.object({ source: z.literal("take"), takeId: TakeIdSchema }).strict(),
                // A picture that lives in the world without being an artifact — everything under
                // a character. No hash here: the client names the file, the coordinator reads the
                // bytes and hashes what it actually found.
                z.object({ source: z.literal("world-file"), path: WorldFilePathSchema }).strict(),
              ]),
              replace: z.string().optional(),
            })
            .strict(),
        )
        .min(1)
        .max(24),
      /** Which lane the picks land in. Absent is the reference lane (issue 305 §3). */
      lane: z.enum(["reference", "keyframe"]).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("bench-remove-reference"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      token: z.string().min(1),
      /** Which lane loses the token. Absent is the reference lane (issue 305 §3). */
      lane: z.enum(["reference", "keyframe"]).optional(),
    })
    .strict(),
  /**
   * Host file dialog → file into the world on arrival → attach each as a reference. The filing
   * outcome returns as `artifact.filed-batch` under this requestId; cancelling the picker later
   * does not unfile what landed (issue 305 §4).
   */
  z
    .object({
      kind: z.literal("bench-upload-references"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      allowLarge: z.boolean().optional(),
      /** Which lane the uploads attach to. Absent is the reference lane (issue 305 §3). */
      lane: z.enum(["reference", "keyframe"]).optional(),
    })
    .strict(),
  /**
   * The art director rewrites the author's ask for the chosen model, grounded in the world's
   * look and settled canon. Answered by `bench.brief-enhanced` under this requestId — the
   * enhanced words land in the composer only by the author's hand, never by surprise.
   */
  z
    .object({
      kind: z.literal("bench-enhance-brief"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      brief: z.string().min(1).max(100_000),
      provider: z.string().min(1),
      model: z.string().min(1),
    })
    .strict(),
  /**
   * "Write for me" (design turn 73): a description of what the song is about, drafted into
   * lyrics. Answered by `bench.lyrics-drafted` under this requestId, and the answer opens a
   * dialog — nothing reaches the song until the author presses Use these words, so a
   * generation can never carry words nobody read.
   *
   * The style rides along because a draft written blind to the arrangement is a draft written
   * for a different song, but it is optional: a style is not required to describe a subject.
   */

  z
    .object({
      kind: z.literal("bench-draft-lyrics"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      /** What the song is about, in the author's words. */
      description: z.string().min(1).max(4000),
      /** The composer's STYLE line, when one has been written. */
      style: z.string().max(4000).optional(),
      provider: z.string().min(1),
      model: z.string().min(1),
    })
    .strict(),
  /**
   * Save the composer's current setup as a preset (issue 305 §3). Saving under an existing
   * name replaces that preset; the coordinator validates the model against the manifest.
   */
  z
    .object({
      kind: z.literal("bench-preset-save"),
      requestId: UlidSchema,
      name: z.string().min(1).max(80),
      mode: BenchModeSchema,
      provider: z.string().min(1),
      model: z.string().min(1),
      params: BenchParamsSchema,
      brief: z.string().max(100_000).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("bench-preset-delete"),
      requestId: UlidSchema,
      presetId: PresetIdSchema,
    })
    .strict(),
  /** Dispatch the composer as written. Count N reserves N takes and enqueues N jobs. */
  z
    .object({
      kind: z.literal("bench-dispatch"),
      /** A fresh, production-owned batch. The coordinator binds it to this request id. */
      cutMusic: z.object({ productionId: SlugSchema, window: CutMusicSchema }).strict().optional(),
      confirmedSpeechMicroUsd: z.number().int().nonnegative().safe().optional(),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      /** The exact draft this press reviewed; persisted before the coordinator plans the job. */
      composer: z
        .object({
          mode: BenchModeSchema,
          provider: z.string(),
          model: z.string(),
          params: BenchParamsSchema,
          brief: z.string().max(100_000),
        })
        .strict(),
      /** Opaque engine instance explicitly approved as a remote biometric-upload destination. */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
    })
    .strict(),
  /** A new numbered take from an old take's immutable snapshot. Always exactly one. */
  z
    .object({
      kind: z.literal("bench-rerun"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
      /** Opaque engine instance explicitly approved as a remote biometric-upload destination. */
      voiceUploadConfirmedFor: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("bench-keep"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  z.object({ kind: z.literal("bench-use-reference"), worldId: UlidSchema, sessionId: SessionIdSchema,
    takeId: TakeIdSchema, sheetId: SlugSchema, image: z.enum(["main-photo", "character-sheet"]), requestId: UlidSchema }).strict(),
  /** Subject sessions file into production; the world-scoped bench keeps using bench-keep. */
  z
    .object({
      kind: z.literal("bench-accept"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("bench-discard"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  /**
   * What Delete would remove (design turn 180): each file in the take's media folder and its
   * size, answered by `bench.take-files`. A question rather than a field on the take, because the
   * folder holds more than the one file the take records — a video's poster sits beside it — and
   * the confirm has to name everything that goes.
   */
  z
    .object({
      kind: z.literal("bench-take-files"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  /**
   * Upscale a finished video take to 1080p (design turn 178): a new take beside its source, made
   * by the local upscaler. Answered like a dispatch, by `queue.enqueue-result` under this requestId.
   */
  z
    .object({
      kind: z.literal("bench-upscale"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  /**
   * Paint marked spots out of a finished picture take (design turn 297): a new take beside its
   * source, made on this computer and free. Answered by `bench.spot-fixed` under this requestId.
   */
  z
    .object({
      kind: z.literal("bench-fix-spot"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
      marks: z.array(BenchSpotMarkSchema).min(1).max(BENCH_FIX_MARKS_MOST),
    })
    .strict(),
  /**
   * Follow the spots pressed on a finished take through its frames (design turn 297c), and show
   * where, without making anything: answered by `bench.spot-followed` under this requestId. Each
   * press names its frame. A later follow of the same session stops an earlier one.
   */
  z
    .object({
      kind: z.literal("bench-follow-spot"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
      marks: z.array(BenchSpotMarkSchema.required({ frame: true })).min(1).max(BENCH_FOLLOW_PRESSES_MOST),
    })
    .strict(),
  /** Remove a take from the session and its files from disk. Answered by `bench.take-deleted`. */
  z
    .object({
      kind: z.literal("bench-delete"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("bench-clear-view"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("bench-select-take"),
      worldId: UlidSchema,
      sessionId: SessionIdSchema,
      requestId: UlidSchema,
      takeId: TakeIdSchema,
    })
    .strict(),
  /**
   * Stage an already-filed artifact on a standard generation surface's reference slot
   * (issue 305 §4): the staged path becomes the artifact's own file, no copy is made, and
   * clearing the slot later removes a pointer rather than the artifact.
   */
  z
    .object({
      kind: z.literal("stage-artifact-reference"),
      worldId: UlidSchema,
      key: StagedReferenceKeySchema,
      artifactId: z.string().min(1),
    })
    .strict(),
  /**
   * The GenerationDialog picker's upload lane: host dialog → file into the world → answer with
   * `artifact.filed-batch`. Unlike bench-upload-references this attaches nothing anywhere;
   * what to do with the ids is the caller's.
   */
  z
    .object({
      kind: z.literal("attach-files-correlated"),
      worldId: UlidSchema,
      requestId: UlidSchema,
      links: z.array(z.string()).optional(),
      allowLarge: z.boolean().optional(),
    })
    .strict(),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;
