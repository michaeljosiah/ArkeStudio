import { readToolsFor } from "./action-guide.js";
import { beforeShotNotes } from "./before-shot.js";
import { preparePlacePlanAction, placePlanActionPreview, executePlacePlanAction, completedPlacePlanAction } from "./place-plan.js";
import { placePlanTargetId, placePlanFence } from "./place-plan-read.js";
import { DEFAULT_AUDIO_DRAMA_PLAN, PLACE_PLAN_CHAT_SCHEMA_VERSION, WorldChatChapterReviewActionSchema } from "@arke-studio/contracts";
import { productionCardPreview } from "./production-card-preview.js";
import { previewCarriesSceneScore, previewCarriesShotPerformance, previewCarriesShotView, previewCarriesShotWhereabouts, SCENE_SCORE_SCHEMA_VERSION, SHOT_PERFORMANCE_SCHEMA_VERSION, SHOT_VIEW_SCHEMA_VERSION, SHOT_WHEREABOUTS_SCHEMA_VERSION } from "../productions/scene-record.js";
import { PRODUCTION_CARD_PREVIEW_SCHEMA_VERSION, PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION, SHEET_CREATION_CARD_REVIEW_SCHEMA_VERSION } from "@arke-studio/contracts";
import { CUT_RANGE_SCHEMA_VERSION, LOOK_REFERENCES_SCHEMA_VERSION, SEND_COPY_SCHEMA_VERSION, VIEW_REFERENCES_SCHEMA_VERSION, sendCopyRate } from "@arke-studio/contracts";
import { WorldChatProductionTimelineActionSchema, WorldChatProductionTimelineTranscribeActionSchema, PRODUCTION_TIMELINE_CHAT_SCHEMA_VERSION } from "@arke-studio/contracts";
import { compileProductionTimelineRequest, historyDigestFromCommitSource, discardProductionTranscriptionQuote, productionHistoryDigest, freezeProductionTimeline, productionTimelineBody, executeProductionTimeline } from "./production-timeline.js";
import type { TranscriptionPorts } from "../productions/transcription.js";
import { WorldChatBenchKeepActionSchema, WorldChatBenchSelectActionSchema, WorldChatBenchDiscardActionSchema } from "@arke-studio/contracts";
import { WorldChatProductionAudioGenerationActionSchema, WorldChatProductionPerformanceActionSchema, WorldChatProductionAudioCueActionSchema, PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION } from "@arke-studio/contracts";
import { freezeProductionPerformance, productionPerformanceBody, executeProductionPerformance } from "./production-performance.js";
import { freezeProductionAudioCue, productionAudioCueBody, executeProductionAudioCue } from "./production-audio-cue.js";
import { WorldChatProductionMusicActionSchema } from "@arke-studio/contracts";
import { JOIN_VERDICT_NAMES, WorldChatProductionJoinVerdictsActionSchema } from "@arke-studio/contracts";
import { fileJoinVerdicts, JOIN_CHANGED, joinsNamed } from "../productions/join-verdicts.js";
import { TAKE_LOOK_ANSWER_NAMES, TAKE_LOOK_ANSWERS, TAKE_LOOK_ITEMS, TAKE_LOOK_NAMES, takeLookShot, WorldChatProductionTakeLooksActionSchema } from "@arke-studio/contracts";
import { fileTakeLooks, TAKE_LOOK_CHANGED, takeLookPhotosByKey, takesLooked } from "../productions/take-looks.js";
import { clockLabel } from "../media/contact-sheet.js";
import { CLIP_IMPORT_FIELDS } from "@arke-studio/contracts";
import { executeProductionMusic, musicAlbumCard } from "./production-music.js";
import { frameRunReadRows, performanceReadRows, voiceSampleReadRows, audioCutReadRows, editorRequestReadRows, productionReadFence } from "./production-reads.js";
import { readAudioRightsSync } from "../audio/rights.js";
import type { ProductionBatchControls } from "./production-batch.js";
import { readPlanRecords } from "../productions/plans.js";
import { editMusicTrack, musicRecordFence, setMusicSequence } from "../productions/music.js";
import { WorldChatProductionStageConstructActionSchema, WorldChatPropAuthoringActionSchema, WorldChatPropReferenceActionSchema, checkPropName, newId, pickableArtifacts } from "@arke-studio/contracts";
import { createProp, addPropState, renameProp, acceptPropStateReference } from "../references/props.js";
import { artifactShortHash } from "../artifacts/short-hash.js";
import { isDeepStrictEqual } from "node:util";
import { sceneCommandBatchCandidate, CHAT_SEQUENCING_SCHEMA_VERSION } from "@arke-studio/contracts";
import { readContainedImageReferences } from "../world/reference-files.js";
import { readFile, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  ART_DIRECTION_PATH,
  ArtDirectionRecordSchema,
  CanonEntrySchema,
  deriveArtDirectionDescription,
  buildRenderPlan,
  clockTime,
  legacyArtifactScopeRefusal,
  LOOK_PRESET_NAMES,
  productionFrameRate,
  type ProductionLook,
  productionShape,
  SceneRecordSchema,
  orderedShots,
  routingFindings,
  sceneDeleteBlockers,
  SheetSchema,
  sortScenes,
  WorldMetaSchema,
  ClientMessageSchema,
  describeEditorRequestDigest,
  ModelWorldChatActionSchema,
  applyBibleEdits,
  sheetDir,
  splitBible,
  WorldChatArtDirectionActionSchema,
  WorldChatArtDirectionRestoreActionSchema,
  WorldChatArtifactExtractionActionSchema,
  WorldChatArtifactExtractionReviewActionSchema,
  WorldChatArtifactExtractionStopActionSchema,
  WorldChatArtifactImportActionSchema,
  WorldChatArtifactMetadataActionSchema,
  WorldChatArtifactReferenceActionSchema,
  WorldChatArtifactInboxActionSchema,
  WorldChatReferenceArtifactUseActionSchema,
  WorldChatBibleActionSchema,
  WorldChatCanonActionSchema,
  WorldChatCanonRestoreActionSchema,
  WorldChatCanonRetireActionSchema,
  WorldChatEditorRequestActionSchema,
  WorldChatAudioStudioProposalActionSchema,
  WorldChatEffectProposalActionSchema,
  editorProposalActionCount,
  WorldChatProposalActionSchema,
  WorldChatProductionChapterActionSchema,
  WorldChatProductionChapterOrderActionSchema,
  WorldChatProductionVoicePinsActionSchema,
  WorldChatProductionCreateActionSchema,
  WorldChatProductionEpisodeActionSchema,
  WorldChatProductionEpisodeOrderActionSchema,
  WorldChatProductionMetadataActionSchema,
  WorldChatProductionModelActionSchema,
  WorldChatMusicSequenceActionSchema,
  WorldChatMusicTrackChooseActionSchema,
  WorldChatMusicTrackEditActionSchema,
  WorldChatProductionOverviewActionSchema,
  WorldChatProductionProseStyleActionSchema,
  WorldChatProductionEpisodeScriptActionSchema,
  WorldChatProductionComicScriptActionSchema,
  WorldChatProductionComicMakeActionSchema,
  WorldChatProductionComicModeActionSchema,
  WorldChatProductionComicExportActionSchema,
  type WorldChatSubject,
  WorldChatProductionSceneActionSchema,
  WorldChatProductionSceneDeleteActionSchema,
  WorldChatProductionSceneOrderActionSchema,
  WorldChatProductionSceneRestoreActionSchema,
  WorldChatProductionSeasonActionSchema,
  WorldChatProductionSeriesActionSchema,
  WorldChatProductionStyleActionSchema,
  WorldChatProductionSceneCommandActionSchema,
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
  WorldChatProductionStagePlayblastActionSchema,
  WorldChatProductionRoutingActionSchema,
  WorldChatProductionTraversalActionSchema,
  WorldChatProductionBranchCanonActionSchema,
  WorldChatProductionInteractiveExportActionSchema,
  WorldChatProductionCutExportActionSchema,
  WorldChatProductionExportCancelActionSchema,
  WorldChatReferenceChangeActionSchema,
  WorldChatReferenceCompileActionSchema,
  WorldChatReferenceGenerationActionSchema,
  WorldChatImageGenerationActionSchema,
  WorldChatBuildItemRunActionSchema,
  WorldChatReferenceImageDiscardActionSchema,
  WorldChatReferenceImageImportActionSchema,
  WorldChatReferenceImportActionSchema,
  WorldChatReferenceMasterLookResultUseActionSchema,
  WorldChatReferenceResultUseActionSchema,
  WorldChatReferenceReviewActionSchema,
  WorldChatReferenceStyleActionSchema,
  WorldChatReferenceTileLockActionSchema,
  WorldChatReferenceWorldImageResultUseActionSchema,
  WorldChatSceneActionSchema,
  WorldChatSheetActionSchema,
  WorldChatSheetRestoreActionSchema,
  WorldChatSheetRetireActionSchema,
  WorldChatWorldMetadataActionSchema,
  WorldChatAudioSpineActionSchema,
  WorldChatBenchGenerationActionSchema,
  WorldChatVoiceAssignmentActionSchema,
  WorldChatVoiceAuditionActionSchema,
  WorldChatVoiceCloneActionSchema,
  WorldChatVoiceClipReviewActionSchema,
  WorldChatWorldArchiveActionSchema,
  WorldChatWorldExportActionSchema,
  WorldChatPreparedActionSchema,
  type BibleEdit,
  type CandidateId,
  type CandidateGroup,
  type ConversationActionCard,
  type ConversationActionPrepareIntent,
  type ConversationActionReceipt,
  type ConversationActionTarget,
  type ConversationId,
  type ArkeReadObservation,
  type ArkeReadRequirement,
  type ChapterVoicePin,
  type ArkeGenerationBody,
  type ModelWorldChatAction,
  type WorldChatArtDirectionRestoreAction,
  type WorldChatCanonRestoreAction,
  type WorldChatCanonRetireAction,
  type WorldChatSheetRestoreAction,
  type WorldChatSheetRetireAction,
  type WorldChatWorldMetadataAction,
  type WorldChatReferenceImageDiscardAction,
  type WorldChatReferenceImageImportAction,
  type WorldChatReferenceImportAction,
  type WorldChatReferenceResultUseAction,
  type WorldChatVoiceAssignmentAction,
  type WorldChatProductionTakeImportAction,
  type WorldChatProductionCutExportAction,
  type WorldChatBenchGenerationAction,
  type ModelEditorRequest,
  type ModelSceneEdit,
  type ProposalId,
  type Proposal,
  type TurnId,
  type WorldChangeCandidate,
  type WorldChatContext,
  type WorldChatCheckReceipt,
  type WorldChatPreparedAction,
} from "@arke-studio/contracts";
import { resolveCandidate } from "../artifacts/extraction.js";
import { describeRefusal } from "../errors/refusal.js";
import { inboxFile, inboxPath, inboxSize, takeFromInbox, type InboxFile } from "../artifacts/inbox.js";
import { describeCoordinatorError } from "../errors/user-message.js";
import {
  ATTACHABLE_EXTENSIONS,
  addLinks,
  fileArtifact,
  importFolder,
  setOwner,
} from "../artifacts/filing.js";
import type {
  ConversationActionAuthorityAdapter,
  ConversationActionExecutionOutcome,
  PreparedConversationActionAuthority,
} from "../arke-actions/lifecycle.js";
import { ConversationActionLifecycle, ConversationActionPreparationError, conversationActionDigest } from "../arke-actions/lifecycle.js";
import type { ProductionTakeFiling } from "./production-take-filing.js";
import { chainAcceptedTake, clearShotFrame } from "../takes/boundary.js";
import type { GenerationQuotes } from "./generation-quotes.js";
import { buildItemsFence, type ArkeBuildItemRead } from "./target-reads.js";
import {
  acceptDecided,
  explainAcceptRefusal,
  landed,
  type AcceptOutcome,
  type ProposalManager,
} from "../gate/proposals.js";
import {
  decideEditorRequest,
  productionOfContext,
  readEditorRequest,
  readEditorRequestByAction,
  stageEditorRequests,
  previewProductionEditorRequest,
  productionEditorCardPreview,
  validateEditorRequest,
} from "../productions/editor-requests.js";
import { applySceneEdits, sceneOfContext } from "../productions/scene-edits.js";
import {
  appendTraversal,
  applyRoutingCommand,
  exportInteractiveWithProgress,
  hasTraversalRequest,
  interactiveExportCompleted,
  interactiveFindings,
  proposeBranchCanon,
  saveRouting,
  type BeatVoices,
} from "../productions/interactive.js";
import {
  createProductionFromPlan,
  deleteScene,
  planProductionCreation,
  reorderChapters,
  reorderEpisodes,
  reorderScenes,
  restoreScene,
  setProductionModel,
  setProductionStyle,
  updateProductionMetadata,
  validateProductionMetadataChanges,
  compileBoard,
  exportBoard,
  landBoard,
} from "../productions/ops.js";
import { AudioSpineCommandRefused, applyProductionSpineCommand, applySpineCommand, previewAudioSpineCommand, type AudioSpineCommandPreview } from "../productions/spine.js";
import type { WorldBundle } from "@arke-studio/contracts";
import { SceneCommandRefused, applySceneCommand, applySceneCommands, plannedShotIds, sceneCommandFrom } from "../productions/scene-commands.js";
import { afterTakeCard, sceneActionCommands, sequenceTurnActions, dependencyPreviewWorld, shotDeletionBlockers, TAKE_CARDS, type TurnActionGroup } from "./action-sequencing.js";
import { modelActionInputRefusal } from "./model-action-input.js";
import { filePlayblast, conversationStagePlayblastArtifact } from "../productions/stage-playblast.js";
import {
  acceptCharacterLook,
  acceptCharacterSheet,
  acceptLocationView,
  attachCharacterLook,
  chooseAnchor,
  compileGrid,
  designate,
  landGrid,
  lockTile,
  promoteCharacterLook,
  readKit,
  setStyleOverride,
} from "../references/kit.js";
import { acceptMainPhoto } from "../references/main-photo.js";
import {
  pendingReferenceTake,
  recordReferenceReview,
  referenceReviewDecision,
} from "../references/takes.js";
import { stagedReferenceDir } from "../references/master-look.js";
import { applyVoiceAssignment } from "../sheets/authoring.js";
import { acceptPass, acceptTake, isBackingPass, passSegments, rejectTake, setTrim } from "../takes/review.js";
import { acceptStill } from "../takes/drawn-frame.js";
import { posterNameFor } from "../takes/poster.js";
import type { BoundaryFrameMaker } from "../takes/boundary.js";
import type { BoardCuts } from "../takes/board-cuts.js";
import type { Take } from "@arke-studio/contracts";
import { AUDIO_EXTENSIONS as CLONEABLE_AUDIO_EXTENSIONS, cloneVoice } from "../voice/library.js";
import type { MediaProbe } from "../media/probe.js";
import { atomicWriteFile } from "../world/atomic.js";
import { readBible, applyTurnBibleEdits } from "../world/bible.js";
import { readChanges } from "../world/change-writer.js";
import { CommitStaleError, GUIDE_THEMES_SCHEMA_VERSION, MUSIC_COMPOSER_SCHEMA_VERSION, type CommitResult } from "../world/commit.js";
import {
  WorldStateStaleError,
  type WorldStatePrecondition,
  type WorldStore,
} from "../world/store.js";
import { MarkdownFile } from "../world/text-files.js";
import { toExtendedLength } from "../world/paths.js";
import { foldConversation } from "./fold.js";
import { shotSceneKey } from "./materialise.js";
import { evaluateReadiness } from "./readiness.js";
import { sendBack } from "./resolution.js";
import { conversationDir, WorldChatStore } from "./store.js";
import { takeReviewInspectionReason } from "./take-review-inspection.js";
import {
  artDirectionFence,
  artifactsFence,
  bibleFence,
  canonFence,
  chaptersFence,
  episodesFence,
  productionMetadataFence,
  productionsFence,
  referencesFence,
  referenceKitFence,
  referenceKitTargetId,
  REFERENCE_KIT_TARGET_PREFIX,
  routingFence,
  sceneFence,
  shotsFence,
  stageFence,
  boardsFence,
  sceneOrderFence,
  sceneScriptFence,
  scenesFence,
  SCENE_ORDER_TARGET_SUFFIX,
  SCRIPT_AGAINST_CHAPTER_SUFFIX,
  scriptAgainstChapterFence,
  seasonFence,
  seriesFence,
  sheetsFence,
  storyFence,
  audioStudioSubjectFence,
  chapterFence,
  spineFence,
  spineMediaFence,
  SPINE_MEDIA_TARGET_SUFFIX,
  timelineFence,
  chainedTakesFence,
  chainedTakesTargetId,
  isChainedTakesTarget,
  isSceneTakesTarget,
  takesReadFence,
  takesTargetId,
  voicesFence,
  worldMetadataFence,
  exportsFence,
  jobsFence,
  plansFence,
  type ArkeExportReadRecord,
} from "./target-reads.js";
import { benchChatSessionId, completeBenchChatAction } from "../bench/chat-session.js";
import type { BenchChatControls } from "../bench/chat-controls.js";
import { benchReadRows } from "../bench/chat-reads.js";
import { benchImageResult, type BenchImageSource } from "./bench-image-result.js";
import { WORLD_RESULT_USE_SCHEMA_VERSION } from "@arke-studio/contracts";
import { transitionProposalConversationAdapter } from "./transition-proposals.js";
import { pictureProposalConversationAdapter } from "./picture-proposals.js";
import { WorldChatTransitionProposalActionSchema } from "@arke-studio/contracts";
import { WorldChatPictureProposalActionSchema } from "@arke-studio/contracts";
import { audioStudioProposalConversationAdapter } from "./audio-studio-proposals.js";
import { effectProposalConversationAdapter } from "./effect-proposals.js";
import { effectOnlyTurnProblem, effectProposalRequestContext } from "./effect-proposal-scope.js";
import type { EditorEffectDependencies } from "../productions/editor-effect-dependencies.js";
import { CHAPTER_WORD_COUNT_LABEL, measuredChapterWords, proposedChapterWords } from "@arke-studio/contracts";
import { comicBook } from "@arke-studio/contracts";
import { comicExportBlockers } from "../productions/comic-export.js";
import { setComicSettings } from "../productions/graphic-novel.js";
import { bookAuthoringRefusal, comicScriptDraft, episodeScriptDraft, foldedText, resolveChapterViewpointEdit, stageWorldChatProductionAuthoredAction } from "./production-authoring.js";
import {
  stageWorldChatArtDirectionAction,
  stageWorldChatCanonAction,
  stageWorldChatSheetAction,
} from "./world-authoring.js";

const makeTitle = (quantity: number, medium: "image" | "video" | "audio" | "document" | "board") =>
  `Make ${quantity} ${{ image: "picture", video: "clip", audio: "sound", document: "document", board: "board" }[medium]}${quantity === 1 ? "" : "s"}`;

export interface PreparedWorldChatAction {
  readonly intent: ConversationActionPrepareIntent;
  readonly payload: WorldChatPreparedAction;
}

export interface WorldChatActionTurn {
  /** Resolved writing model of the run, supplied by the host. */
  readonly model?: string;
  readonly signal?: AbortSignal;
  readonly conversationId: ConversationId;
  readonly turnId: TurnId;
  readonly entryContext: WorldChatContext | undefined;
  readonly existingCandidates: readonly WorldChangeCandidate[];
  readonly existingGroups: readonly CandidateGroup[];
  readonly candidates: readonly WorldChangeCandidate[];
  readonly groups: readonly CandidateGroup[];
  readonly bibleEdits: readonly BibleEdit[];
  readonly bibleBaseVersion: number;
  readonly sceneEdits: readonly ModelSceneEdit[];
  readonly sceneBaseVersion: number | null;
  readonly editorRequests: readonly ModelEditorRequest[];
  readonly actions: readonly ModelWorldChatAction[];
  /** Present on live runs; absent only on callers created before complete target receipts. */
  readonly receipts?: readonly WorldChatCheckReceipt[];
  /**
   * What was selected while the line was said (turn 128): a passage revision the model returns
   * is held against it, so the action can only aim at the words the author pointed at.
   */
  readonly subject?: WorldChatSubject;
  /** The line asked for a reply and nothing else (turn 128): an action it returns is refused. */
  readonly replyOnly?: boolean;
  readonly at: string;
}

export interface WorldChatActionAdapterDeps {
  readonly importSpace?: import("../storage/import-files.js").ImportFileSpace;
  /** Choose a music track's take (SPEC-060 R-10): kept to the shelf as Keep keeps one, then the track's. */
  readonly chooseMusicTake?: (productionId: string, trackId: string, sessionId: string, takeId: string, baseHash: string) => Promise<void>;
  readonly reconcileChapterReview?: (productionId: string, chapterId: string, requestId: string) => Promise<{ id: string; summary: string } | null>;
  readonly reviewChapter?: (productionId: string, chapterId: string, requestId: string) => Promise<{ id: string; summary: string }>;
  /** Corrections to a chapter's cast (issue 3233), written one after another as the speaker menu writes each; the first refused stops the rest. */
  readonly setVoicePins?: (productionId: string, chapterId: string, pins: readonly ChapterVoicePin[]) => Promise<{ written: number; refused?: string }>;
  readonly audioStudioOptions?: { ffmpeg?: import("../takes/export.js").FfmpegRunner };
  readonly audioStudioChanged?: (productionId: string, chapterId: string) => Promise<void>;
  readonly effectDependencies?: EditorEffectDependencies;
  readonly getGenerationRouteRows?: () => readonly import("./production-reads.js").ProductionReadRow[];
  readonly activePlans?: import("../productions/scene-commands.js").SceneCommandDeps["activePlans"];
  readonly pickFiles?: (input: { accept: readonly string[] }) => Promise<readonly string[]>;
  readonly pickFolder?: () => Promise<string | null>;
  readonly mediaProbe?: MediaProbe;
  readonly extractArtifact?: (
    artifactId: string,
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
  ) => Promise<{ found: number; dropped: number; outcome: string }>;
  readonly stopExtraction?: (artifactId: string) => void;
  readonly importReference?: (
    change: WorldChatReferenceImportAction["action"]["change"],
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
    /** A picture the world already holds, in place of one the person picks (issue 3670): nothing opens on the PC. */
    filed?: { artifactId: string },
  ) => Promise<{ status: "completed" | "cancelled" | "failed"; id?: string; detail?: string }>;
  readonly importReferenceImage?: (
    target: WorldChatReferenceImageImportAction["action"]["target"],
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
  ) => Promise<{ status: "completed" | "cancelled" | "failed"; id?: string; detail?: string }>;
  readonly useWorldImage?: (
    candidateIndex: number,
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
    benchTake?: BenchImageSource,
  ) => Promise<boolean>;
  readonly useMasterLook?: (
    candidateIndex: number,
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
    benchTake?: BenchImageSource,
  ) => Promise<boolean>;
  readonly useReferenceCandidate?: (
    change: WorldChatReferenceResultUseAction["action"]["change"],
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
  ) => Promise<{ status: "completed" | "failed"; id?: string; detail?: string }>;
  readonly discardReferenceImage?: (
    target: WorldChatReferenceImageDiscardAction["action"]["target"],
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
  ) => Promise<boolean>;
  readonly archiveWorld?: () => Promise<{ id: string }>;
  readonly exportWorld?: (actionId: string) => Promise<{ id: string }>;
  readonly inFlightWorldJobs?: () => number;
  readonly voiceAvailable?: (voice: NonNullable<WorldChatVoiceAssignmentAction["action"]["voice"]>) => Promise<boolean>;
  readonly boundaryFrameMaker?: BoundaryFrameMaker;
  /**
   * Where a board's picture cuts, read from its pass's own verified bytes (issue 3410): accepting
   * a board cuts it there first. Absent on a host without picture tools, where it is accepted as cut.
   */
  readonly passCuts?: (productionId: string, pass: Take) => Promise<BoardCuts | null>;
  /** Check takes a card made, in the background, as a landed take is checked (design turn 287). */
  readonly checkTakes?: (productionId: string, takeIds: readonly string[]) => void;
  readonly importProductionTake?: (
    action: WorldChatProductionTakeImportAction["action"],
    mutation: { source: string; requestId: string; precondition: WorldStatePrecondition },
  ) => Promise<{ status: "completed" | "cancelled" | "failed"; id?: string; detail?: string }>;
  readonly getExports?: () => readonly ArkeExportReadRecord[];
  readonly getJobs?: () => readonly import("@arke-studio/contracts").Job[];
  readonly getBuildItems?: () => readonly ArkeBuildItemRead[];
  readonly generationQuotes?: GenerationQuotes;
  readonly productionGenerationQuotes?: GenerationQuotes;
  readonly productionAudioQuotes?: GenerationQuotes;
  readonly transcription?: TranscriptionPorts;
  readonly productionBatchQuotes?: GenerationQuotes;
  readonly productionBatchControls?: ProductionBatchControls;
  readonly productionTakeFiling?: ProductionTakeFiling;
  readonly buildGenerationQuotes?: GenerationQuotes;
  readonly benchControls?: BenchChatControls;
  readonly benchGenerationQuotes?: GenerationQuotes;
  readonly quoteBenchGeneration?: (
    action: WorldChatBenchGenerationAction["action"],
    createdAt: string,
  ) => Promise<{ body: ArkeGenerationBody; authorityRevision: number }>;
  readonly dispatchBenchGeneration?: (
    action: WorldChatBenchGenerationAction["action"],
    actionId: string,
  ) => Promise<ConversationActionExecutionOutcome>;
  readonly reconcileBenchGeneration?: (action: ConversationActionCard) => Promise<ConversationActionExecutionOutcome | null>;
  /** A graphic novel's Arke cards (turn 270). */
  readonly comicMake?: {
    quote(productionId: string, target: import("../productions/graphic-novel.js").ComicMakeTarget, options: { afterModeCard: boolean }): Promise<
      | (Extract<import("../productions/graphic-novel.js").ComicMakeQuote, { ok: true }> & { provider: string; modelName: string; costLabel: string })
      | { ok: false; reason: string }>;
    start(action: import("@arke-studio/contracts").WorldChatProductionComicMakeAction["action"], card: ConversationActionCard): Promise<ConversationActionExecutionOutcome>;
    running(run: string): boolean;
    exportBook(action: { productionId: string; chapter?: string | undefined; formats: ReadonlyArray<"cbz" | "pdf" | "epub"> }, requestId: string): Promise<Array<{ file: string }>>;
  };
  readonly startProductionExport?: (
    action: WorldChatProductionCutExportAction["action"],
    card: ConversationActionCard,
  ) => Promise<ConversationActionExecutionOutcome>;
  readonly cancelExport?: (exportId: string) => boolean;
  /**
   * A visual novel's prepared voices for its package (turn 174), scene by scene — the same resolver
   * the branch map's export uses, so the two exports cannot ship different packages.
   */
  readonly interactiveExportVoices?: (productionId: string) => BeatVoices | undefined;
  readonly onExportProgress?: (event: Extract<import("@arke-studio/contracts").DomainEvent, { type: "export.progress" }>) => void | Promise<void>;
}

function completeObservation(
  receipts: readonly WorldChatCheckReceipt[],
  requirement: "bible" | "timeline",
  target: string,
  expectedFence?: string,
) {
  const receipt = receipts.findLast((entry) =>
    entry.tool === "target-read" &&
    (entry.status === "complete" || entry.status === "empty") &&
    entry.complete === true &&
    entry.nextCursor === null &&
    entry.target?.requirement === requirement &&
    entry.target.id === target &&
    entry.observedRevisionOrDigest !== undefined &&
    (expectedFence === undefined || entry.observedRevisionOrDigest === expectedFence));
  return receipt
    ? {
        requirement,
        target,
        revisionOrDigest: receipt.observedRevisionOrDigest!,
        complete: true as const,
        receiptId: receipt.id,
      }
    : null;
}

const WORLD_ACTION_REQUIREMENTS: Record<ModelWorldChatAction["kind"], readonly ArkeReadRequirement[]> = {
  "prop-authoring": ["references", "sheets"],
  "prop-reference": ["references", "artifacts"],
  "world-metadata": ["world-metadata", "art-direction"],
  canon: ["canon", "sheets"],
  "canon-retire": ["canon", "sheets"],
  "canon-restore": ["canon", "sheets"],
  sheet: ["sheets", "canon"],
  "sheet-retire": ["sheets", "canon"],
  "sheet-restore": ["sheets", "canon"],
  "art-direction": ["art-direction"],
  "art-direction-restore": ["art-direction"],
  "artifact-import": ["artifacts"],
  "artifact-metadata": ["artifacts", "production-metadata"],
  "artifact-extraction": ["artifacts", "canon", "sheets"],
  "artifact-extraction-stop": ["artifacts"],
  "artifact-extraction-review": ["artifacts", "canon", "sheets"],
  "artifact-reference": ["artifacts", "references"],
  "artifact-inbox": ["artifacts"],
  "reference-artifact-use": ["sheets", "references", "artifacts"],
  "reference-import": ["sheets", "references"],
  "reference-result-use": ["sheets", "references"],
  "reference-review": ["sheets", "references"],
  "reference-change": ["sheets", "references"],
  "reference-tile-lock": ["sheets", "references"],
  "reference-compile": ["sheets", "references"],
  "reference-style": ["sheets", "art-direction", "references"],
  "reference-generation": ["sheets", "art-direction", "references"],
  "image-generation": ["world-metadata", "sheets", "art-direction", "references"],
  "build-item-run": ["world-metadata", "sheets", "art-direction", "references", "jobs", "founding-build"],
  "reference-image-import": ["references"],
  "reference-world-image-result-use": ["references", "world-metadata"],
  "reference-master-look-result-use": ["references", "art-direction"],
  "reference-image-discard": ["references"],
  "voice-assignment": ["sheets", "voices"],
  "voice-audition": ["sheets", "voices"],
  "voice-clone": ["sheets", "voices"],
  "voice-clip-review": ["takes", "sheets"],
  "world-archive": ["world-metadata"],
  "world-export": ["world-metadata", "artifacts"],
  "production-create": ["production-metadata", "series"],
  "production-metadata": ["production-metadata", "series"],
  "production-model": ["production-metadata"],
  "music-track-choose": ["production-metadata", "bench"],
  "music-track-edit": ["production-metadata"],
  "music-sequence-set": ["production-metadata"],
  "production-series": ["production-metadata", "series"],
  "production-overview": ["story"],
  "production-prose-style": ["story"],
  // The script is read through get_production; its metadata read names the production it writes.
  "production-episode-script": ["production-metadata"],
  "production-comic-script": ["production-metadata"],
  "production-comic-make": ["production-metadata"],
  "production-comic-mode": ["production-metadata"],
  "production-comic-export": ["production-metadata"],
  "production-season": ["seasons"],
  "production-episode": ["episodes"],
  // The story read carries the prose style (turn 128): a draft or a revision that never saw it
  // cannot be said to hold to it, so the read is required, not hoped for.
  "production-chapter": ["chapters", "story"],
  "production-scene": ["scenes"],
  "production-episode-order": ["episodes"],
  "chapter-review": ["chapters"],
  "production-voice-pins": ["chapters", "sheets"],
  "production-chapter-order": ["chapters"],
  "production-scene-order": ["scenes"],
  "production-scene-delete": ["scenes"],
  "production-scene-restore": ["scenes"],
  "production-style": ["production-metadata", "art-direction"],
  "production-scene-command": ["scenes"],
  "production-place-plan": ["place-plan"],
  "production-board-compile": ["scenes", "takes", "artifacts"],
  "production-board-export": ["scenes", "takes", "artifacts"],
  "production-take-import": ["scenes", "takes"],
  "production-frame-run-start": ["scenes", "takes"],
  "production-frame-run-pause": ["jobs"],
  "production-frame-run-resume": ["jobs"],
  "production-frame-run-cancel": ["jobs"],
  "production-frame-run-retry-step": ["jobs"],
  "production-frame-run-retry-cell": ["jobs"],
  "production-scene-dispatch": ["scenes", "takes"],
  "production-plan-cancel": ["plans"],
  "production-take-generation": ["scenes", "takes"],
  "production-take-file": ["scenes", "takes"],
  "production-shot-frame-clear": ["scenes", "takes"],
  "production-take-review": ["takes"],
  "production-take-trim": ["takes"],
  // Fenced on its joins' own keys, which only a page of them gives (issue 3451): no read of the cut says more.
  "production-join-verdicts": [],
  // Fenced on its takes' own keys, which only a strip of each gives (issue 3452), as the joins' verdicts are.
  "production-take-looks": [],
  "production-stage-playblast": ["scenes"],
  "production-stage-construct": ["scenes"],
  "audio-spine-command": ["spine"],
  "production-routing": ["routing", "scenes"],
  "production-routing-traversal": ["routing", "scenes"],
  "production-branch-canon": ["routing", "scenes", "canon"],
  "production-interactive-export": ["routing", "scenes", "takes", "exports"],
  "production-cut-export": ["timeline", "episodes", "exports"],
  "production-export-cancel": ["exports"],
  "bench-keep": ["bench", "artifacts"],
  "bench-select": ["bench"],
  "bench-discard": ["bench"],
  "bench-generation": ["jobs", "generation-routes"],
  "production-audio-generation": ["scenes", "sheets", "voices"],
  "production-performance-command": ["performances", "scenes", "timeline"],
  "production-audio-edit": ["timeline"],
  "production-transitions-propose": ["timeline", "editor-requests"],
  "production-pictures-propose": ["timeline", "editor-requests"],
  "production-audio-studio-propose": ["chapters"],
  "production-effects-propose": ["timeline", "editor-requests"],
  "production-timeline-operation": ["timeline", "scenes", "takes", "artifacts"],
  "production-audio-cue": ["timeline"],
  "production-music": ["production-metadata"],
};

/**
 * What an action needs read, by what it changes. A production-metadata card reads the timeline
 * only to refuse a frame-rate change once a timeline exists; a cut's timeline can run to thousands
 * of entries read twenty at a time, so a look, a title or a status must not wait on it (0.5.133,
 * Gold on Gold: asked to set the film's look, Arke stopped at the first of about 160 pages of its
 * 3,171-entry timeline and could not write the card).
 */
function actionRequirements(action: ModelWorldChatAction): readonly ArkeReadRequirement[] {
  if (action.kind === "production-metadata" && action.changes.frameRate !== undefined) {
    return [...WORLD_ACTION_REQUIREMENTS[action.kind], "timeline"];
  }
  // A film's sound is made from its words alone, by the route that prices it (issue 3409): it reads
  // that route, and none of the scenes, sheets and voices a line is spoken from.
  if (action.kind === "production-audio-generation" && action.request.operation === "sound") return ["generation-routes"];
  return WORLD_ACTION_REQUIREMENTS[action.kind];
}

/**
 * The one kit an action reads and writes in the reference library, when there is one (issue 3295,
 * SPEC-041 R-118), so a complete read of that kit alone stands for the whole library's. A look, a
 * location view, a main photo, a character sheet, tiles, an import, a result, a review or a style
 * each lands in its own sheet's kit and reads nothing of another's: generation lands in that kit's
 * folders and draws on its photo, views and staged pictures, and the authorities refuse a take or
 * preview of another sheet. A main photo drawn from another sheet's takes reads that kit too, so it
 * keeps the whole read, as do actions on world pictures, props and staged slots. The owner's library
 * had passed 1,300 rows twenty at a time, and no look or location view card could be put up at all.
 */
function referenceKitOf(store: WorldStore, action: ModelWorldChatAction): string | null {
  switch (action.kind) {
    case "reference-generation": {
      const request = action.request;
      if (request.operation !== "main-photo") return request.sheetId;
      const takes = store.getBundle().referenceTakes;
      return request.identityReferenceIds.every((id) => takes.find((take) => take.id === id)?.reference?.sheetId === request.sheetId)
        ? request.sheetId : null;
    }
    case "reference-import":
    case "reference-result-use":
    case "reference-change": return action.change.sheetId;
    case "reference-tile-lock":
    case "reference-compile":
    case "reference-style": return action.sheetId;
    // A review names its take, and the take its sheet.
    case "reference-review": return store.getBundle().referenceTakes.find((take) => take.id === action.takeId)?.reference?.sheetId ?? null;
    default: return null;
  }
}

/**
 * The other kits a new view names a picture from (issue 3456), each read as its own kit is: a
 * view drawn with another place's picture, or a person's, reads those kits too, and their kit
 * reads stand beside its own in place of the whole library, which in the owner's world no turn
 * can finish. A picture that is in no sheet's kit (a prop's, one on the shelf) is held by the
 * card's quote, which pins its bytes, and asks for no read of its own. A new look that names
 * another kit's picture is held the same way (issue 3464).
 */
function borrowedKitsOf(store: WorldStore, action: ModelWorldChatAction): string[] {
  if (action.kind !== "reference-generation" || (action.request.operation !== "location-view" && action.request.operation !== "character-looks")) return [];
  const own = action.request.sheetId;
  const sheets = new Set(store.getBundle().sheets.map((sheet) => sheet.id));
  const named = (action.request.references ?? []).flatMap((reference) => {
    const owner = /^references\/([^/]+)\//.exec(reference.file)?.[1];
    return owner !== undefined && owner !== own && sheets.has(owner) ? [owner] : [];
  });
  return [...new Set(named)];
}

/**
 * Where a card's reads of the takes end, when they end inside one scene (issue 3380, SPEC-041
 * R-130), so a complete read of that scene's takes stands for the production's. Each of these
 * reads only the scene's share (`sceneTakeShare`): a still or a clip reads its shots' choices and
 * is held to its retake's shots, and a board is packed from the scene's own shots; a frame run and
 * a dispatch plan read the scene's choices and the footage chosen before each of its shots, never
 * a shot before the scene's first; a Bench take filed on a shot is accepted there, seeds the
 * scene's next shot and clears what continued the take it replaces; an import reads only the take
 * it makes. A card that reads no takes but its own shot's may stand on that shot's read: a still
 * or a clip of one shot (its choice, the takes made for it, its line's recording), an import, a
 * cleared frame. A board packs the whole scene and an accept seeds the next shot, so those need
 * the scene's. The owner's film had 805 rows of takes, more than a turn could read, and no video
 * card could be put up at all.
 *
 * A review and a trim name a take and a shot but no scene, so theirs is the scene that holds the
 * shot. An accepted clip reads what a filed one does (`applyTakeAcceptance`): the shot's choice,
 * the one before it that a continuation must still follow, every choice that continued the take
 * it replaces, and the next shot it seeds, so it needs the scene's. A still's acceptance files the
 * shot's own frame and nothing else (`acceptStill`: no seed, no sweep), and a rejection appends a
 * review: with the take and its pass, the shot's choice and the take's review history the card
 * shows, those read only the shot's share. A trim reads the shot's choice, the take it names and
 * that take's pass and measured length (`trimCeilingSec`). A review of a take for a shot it was
 * not made for reads a take outside that shot's share, so it keeps the production's read, as does
 * every other card that reads takes. A shot whose id two scenes share has no one scene: there only
 * its own read stands, and only for what reads that shot alone.
 */
function takesScopeOf(store: WorldStore, action: ModelWorldChatAction): { productionId: string; sceneId?: string; shotId?: string } | null {
  switch (action.kind) {
    case "production-take-generation": return { productionId: action.productionId, sceneId: action.sceneId,
      ...(action.target.kind === "shot" ? { shotId: action.target.shotId } : {}) };
    case "production-take-import":
    case "production-shot-frame-clear": return { productionId: action.productionId, sceneId: action.sceneId, shotId: action.shotId };
    case "production-take-file":
    case "production-frame-run-start":
    case "production-scene-dispatch": return { productionId: action.productionId, sceneId: action.sceneId };
    case "production-take-review": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === action.productionId);
      const take = production?.takes.find((candidate) => candidate.id === action.takeId);
      const shotId = action.review.shotId ?? take?.coversShots[0];
      if (!production || !take || shotId === undefined || !take.coversShots.includes(shotId)) return null;
      const shotOnly = action.review.decision === "reject" || take.kind === "frame" || take.kind === "still";
      const sceneId = sceneHolding(production, shotId);
      return sceneId === undefined ? shotOnly ? { productionId: action.productionId, shotId } : null
        : { productionId: action.productionId, sceneId, ...(shotOnly ? { shotId } : {}) };
    }
    case "production-take-trim": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === action.productionId);
      if (!production) return null;
      const sceneId = sceneHolding(production, action.shotId);
      return { productionId: action.productionId, shotId: action.shotId, ...(sceneId !== undefined ? { sceneId } : {}) };
    }
    default: return null;
  }
}

/** The one scene that holds a shot, or none where no scene does or two scenes share its id. */
function sceneHolding(production: WorldBundle["productions"][number], shotId: string): string | undefined {
  const holding = production.scenes.filter((scene) => orderedShots(scene).some((shot) => shot.id === shotId));
  return holding.length === 1 ? holding[0]!.id : undefined;
}

export function currentWorldObservation(
  store: WorldStore,
  requirement: ArkeReadRequirement,
  target?: string,
  deps: WorldChatActionAdapterDeps = {},
): { target: string; fence: string } | null {
  const bundle = store.getBundle();
  switch (requirement) {
    case "place-plan": {
      if (!target) return null;
      const [productionId, kind, sheetId, sceneId, extra] = target.split(":");
      if (!productionId || kind !== "place-plan" || !sheetId || extra !== undefined || target !== placePlanTargetId(productionId, sheetId, sceneId)) return null;
      return { target, fence: placePlanFence(bundle, productionId, sheetId, sceneId) };
    }
    case "bench": {
      const id = target ?? store.worldId;
      return { target: id, fence: productionReadFence(benchReadRows(store.dir, id === store.worldId ? undefined : id)) };
    }
    case "generation-routes": return deps.getGenerationRouteRows ? { target: store.worldId, fence: productionReadFence(deps.getGenerationRouteRows()) } : null;
    case "world-metadata": return { target: store.worldId, fence: worldMetadataFence(bundle) };
    case "canon": return { target: store.worldId, fence: canonFence(bundle) };
    case "sheets": return { target: store.worldId, fence: sheetsFence(bundle) };
    case "bible": return { target: "bible", fence: bibleFence(bundle) };
    case "art-direction": return { target: "art-direction", fence: artDirectionFence(bundle) };
    case "references": return target?.startsWith("prop:")
      ? { target, fence: referencesFence(bundle, target.slice(5)) }
      : target?.startsWith(REFERENCE_KIT_TARGET_PREFIX)
        ? { target, fence: referenceKitFence(bundle, target.slice(REFERENCE_KIT_TARGET_PREFIX.length)) }
        : { target: store.worldId, fence: referencesFence(bundle) };
    case "artifacts": return target?.startsWith("artifact:")
      ? { target, fence: artifactsFence(bundle, target.slice(9)) } : { target: store.worldId, fence: artifactsFence(bundle) };
    case "voices": return { target: store.worldId, fence: voicesFence(bundle) };
    case "production-metadata": {
      const productionId = target ?? store.worldId;
      return productionId === store.worldId
        ? { target: store.worldId, fence: productionsFence(bundle) }
        : { target: productionId, fence: productionMetadataFence(bundle, productionId) };
    }
    case "series": return { target: store.worldId, fence: seriesFence(bundle) };
    case "story": {
      const targetId = target ?? store.worldId;
      const [productionId, section] = targetId.split(":");
      return { target: targetId, fence: storyFence(bundle.productions.find((candidate) => candidate.meta.id === productionId), section === "overview" ? section : undefined) };
    }
    case "seasons": {
      const productionId = target ?? store.worldId;
      return { target: productionId, fence: seasonFence(bundle.productions.find((candidate) => candidate.meta.id === productionId)) };
    }
    case "episodes": {
      const productionId = target ?? store.worldId;
      return { target: productionId, fence: episodesFence(bundle.productions.find((candidate) => candidate.meta.id === productionId)) };
    }
    case "chapters": {
      // `productionId:chapterId` is one chapter's read (get_chapter), fenced on that chapter
      // alone; the bare production id is the list (codex on PR 899).
      const targetId = target ?? store.worldId;
      const [productionId, chapterId, section] = targetId.split(":");
      const production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
      if (chapterId) {
        const canonical = canonicalChapterId(store, productionId!, chapterId);
        return { target: `${productionId}:${canonical}${section === "plan" || section === "ending" || section === "audio-studio" ? `:${section}` : ""}`,
          fence: section === "audio-studio" ? audioStudioSubjectFence(production, canonical) : chapterFence(production, canonical) };
      }
      return { target: targetId, fence: chaptersFence(production, section === "plan" ? section : undefined) };
    }
    case "scenes": {
      const targetId = target ?? store.worldId;
      const [productionId, sceneId, suffix, ...chapter] = targetId.split(":");
      const production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
      // A scene's script held to a chapter (issue 3509), on the script's fence and the chapter's.
      if (productionId && sceneId && suffix === SCRIPT_AGAINST_CHAPTER_SUFFIX && chapter.length === 2) {
        return { target: targetId, fence: scriptAgainstChapterFence(bundle, productionId, sceneId, chapter[0]!, chapter[1]!) };
      }
      if (sceneId && suffix === "script") return { target: targetId, fence: sceneScriptFence(production, sceneId) };
      if (sceneId && suffix === undefined) return { target: targetId, fence: sceneFence(production, sceneId) };
      // A one-scene card's scene-order fence (issue 3149); never a read's target.
      if (targetId === `${productionId}${SCENE_ORDER_TARGET_SUFFIX}`) return { target: targetId, fence: sceneOrderFence(production) };
      return { target: targetId, fence: scenesFence(production) };
    }
    // A scene's shots, stage and boards reads (`production:scene:shots` and so on), each on its own fence.
    case "shots":
    case "stage":
    case "boards": {
      const targetId = target ?? store.worldId;
      const [productionId, sceneId, suffix, ...rest] = targetId.split(":");
      if (!productionId || !sceneId || suffix !== requirement || rest.length > 0) return null;
      const production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
      const fenceOf = requirement === "shots" ? shotsFence : requirement === "stage" ? stageFence : boardsFence;
      return { target: targetId, fence: fenceOf(production, sceneId) };
    }
    case "timeline": {
      const productionId = target ?? store.worldId;
      return { target: productionId, fence: timelineFence(bundle.productions.find((candidate) => candidate.meta.id === productionId), bundle.artifacts, store.timelineReadGeneration) };
    }
    case "spine": {
      const productionId = target ?? store.worldId;
      // A chained spine card's fence on the shots and tracks alone (issue 3103); never a read's target.
      if (productionId.endsWith(SPINE_MEDIA_TARGET_SUFFIX)) {
        const owner = productionId.slice(0, -SPINE_MEDIA_TARGET_SUFFIX.length);
        return { target: productionId, fence: spineMediaFence(bundle.productions.find((candidate) => candidate.meta.id === owner), bundle.artifacts) };
      }
      return { target: productionId, fence: spineFence(bundle.productions.find((candidate) => candidate.meta.id === productionId), bundle.artifacts) };
    }
    // The production's takes, one scene's or one shot's (issue 3380), each on the fence its read signed,
    // and a chained card's read of them on the fence of the takes the cards it waits on leave (issue 3417).
    case "takes": {
      const targetId = target ?? store.worldId;
      const fence = isChainedTakesTarget(targetId) ? chainedTakesFence(bundle, targetId) : takesReadFence(bundle, targetId);
      return fence === null ? null : { target: targetId, fence };
    }
    case "routing": {
      const productionId = target ?? store.worldId;
      return { target: productionId, fence: routingFence(bundle.productions.find((candidate) => candidate.meta.id === productionId)) };
    }
    case "exports": {
      if (!deps.getExports) return null;
      const targetId = target ?? store.worldId;
      return {
        target: targetId,
        fence: exportsFence(deps.getExports(), store.worldId, targetId === store.worldId ? undefined : targetId),
      };
    }
    case "jobs": {
      if (!deps.getJobs) return null;
      const targetId = target ?? store.worldId;
      return {
        target: targetId,
        fence: jobsFence(deps.getJobs(), store.worldId, targetId === store.worldId ? undefined : targetId),
      };
    }
    case "frame-runs": {
      const productionId = target ?? store.worldId;
      return { target: productionId, fence: productionReadFence(frameRunReadRows(store, productionId, deps.getJobs?.() ?? [])) };
    }
    case "voice-samples": return { target: store.worldId, fence: productionReadFence(voiceSampleReadRows(bundle, readAudioRightsSync(store))) };
    case "performances":
    case "audio-cut":
    case "editor-requests": {
      const productionId = target ?? store.worldId;
      const production = bundle.productions.find(entry => entry.meta.id === productionId);
      const rows = requirement === "performances" ? performanceReadRows(production)
        : requirement === "audio-cut" ? audioCutReadRows(production) : editorRequestReadRows(production);
      return { target: productionId, fence: productionReadFence(rows) };
    }
    case "plans": {
      const productionId = target ?? store.worldId;
      return { target: productionId, fence: plansFence(readPlanRecords(store, productionId, deps.getJobs?.() ?? [])) };
    }
    case "founding-build": return { target: store.worldId, fence: buildItemsFence(deps.getBuildItems?.() ?? []) };
    default: return null;
  }
}

function productionActionTargets(
  store: WorldStore,
  action: ModelWorldChatAction,
): Array<{ requirement: ArkeReadRequirement; target: string }> {
  const worldId = store.worldId;
  switch (action.kind) {
    case "production-create": return [
      { requirement: "production-metadata", target: worldId },
      { requirement: "series", target: worldId },
    ];
    case "production-metadata": return [
      { requirement: "production-metadata", target: action.productionId },
      { requirement: "series", target: worldId },
      ...(action.changes.frameRate !== undefined ? [{ requirement: "timeline" as const, target: action.productionId }] : []),
    ];
    case "production-model":
    case "music-track-edit":
    case "music-sequence-set":
    case "production-episode-script":
    case "production-comic-make":
    case "production-comic-mode":
    case "production-comic-export":
    case "production-comic-script": return [{ requirement: "production-metadata", target: action.productionId }];
    case "music-track-choose": return [{ requirement: "production-metadata", target: action.productionId }, { requirement: "bench", target: action.sessionId }];
    case "production-series": return [
      { requirement: "production-metadata", target: action.productionId },
      { requirement: "series", target: worldId },
    ];
    case "production-overview":
    case "production-prose-style": return [{ requirement: "story", target: action.productionId }];
    case "production-season": return [
      { requirement: "seasons", target: action.productionId },
      ...(action.changes.arcs !== undefined && action.changes.arcs !== null
        ? [{ requirement: "episodes" as const, target: action.productionId }]
        : []),
    ];
    case "production-episode": return [
      { requirement: "episodes", target: action.productionId },
      ...((action.change.operation === "create" && action.change.scenes.length > 0) ||
          (action.change.operation === "edit" && action.change.changes.scenes !== undefined)
        ? [{ requirement: "scenes" as const, target: action.productionId }]
        : []),
    ];
    case "production-chapter": {
      const draws = action.change.operation === "create" ? action.change.draws : action.change.operation === "edit" ? action.change.changes.draws : undefined;
      const resolvesViewpoint = action.change.operation === "outline"
        ? action.change.chapters.some((chapter) => chapter.viewpointCharacter !== undefined)
        : action.change.operation === "create" ? action.change.viewpointCharacter !== undefined
        : action.change.changes.viewpointCharacter != null;
      // A passage is quoted from a read of that chapter (turn 128), so the read is required by
      // name, and its fence is the chapter's own hash: a chapter saved since the quote was taken
      // sends the model back to read it again rather than to guess.
      const quotedFrom = action.change.operation === "edit" && action.change.changes.passage !== undefined
        ? [{ requirement: "chapters" as const, target: `${action.productionId}:${canonicalChapterId(store, action.productionId, action.change.chapterId)}` }]
        : [];
      return [
        { requirement: "chapters", target: action.productionId },
        ...quotedFrom,
        { requirement: "story", target: action.productionId },
        ...(draws || resolvesViewpoint ? [{ requirement: "sheets" as const, target: worldId }] : []),
        ...(draws ? [{ requirement: "canon" as const, target: worldId }] : []),
      ];
    }
    case "production-scene": return [
      {
        requirement: "scenes",
        target: action.change.operation === "create"
          ? action.productionId
          : action.change.operation === "replace-script"
            ? `${action.productionId}:${action.change.sceneId}:script`
            : `${action.productionId}:${action.change.sceneId}`,
      },
      ...(action.change.operation === "create" && action.change.episodeId !== undefined
        ? [{ requirement: "episodes" as const, target: action.productionId }]
        : []),
    ];
    case "production-episode-order": return [{ requirement: "episodes", target: action.productionId }];
    case "chapter-review": return [{ requirement: "chapters", target: action.productionId }];
    // The chapter's own read carries its prose and its cast lines, which name a line as a pin does.
    case "production-voice-pins": return [
      { requirement: "chapters", target: `${action.productionId}:${canonicalChapterId(store, action.productionId, action.chapterId)}` },
      { requirement: "sheets", target: worldId },
    ];
    case "production-chapter-order": return [{ requirement: "chapters", target: action.productionId }];
    case "production-scene-order": return [{ requirement: "scenes", target: action.productionId }];
    case "production-scene-delete":
    case "production-scene-restore": return [{ requirement: "scenes", target: `${action.productionId}:${action.sceneId}` }];
    case "production-style": return [
      { requirement: "production-metadata", target: action.productionId },
      { requirement: "art-direction", target: "art-direction" },
    ];
    case "production-scene-command": return [
      { requirement: "scenes", target: `${action.productionId}:${action.sceneId}` },
    ];
    case "production-place-plan": return [{ requirement: "place-plan", target: placePlanTargetId(action.productionId, action.sheetId, action.sceneId) }];
    case "production-board-compile":
    case "production-board-export": return [
      { requirement: "scenes", target: `${action.productionId}:${action.sceneId}` },
      { requirement: "takes", target: action.productionId },
      { requirement: "artifacts", target: worldId },
    ];
    case "production-take-import":
    case "production-take-file":
    case "production-shot-frame-clear":
    case "production-frame-run-start":
    case "production-scene-dispatch":
    case "production-take-generation": return [
      { requirement: "scenes", target: `${action.productionId}:${action.sceneId}` },
      { requirement: "takes", target: action.productionId },
    ];
    case "production-frame-run-pause": return [{ requirement: "jobs", target: action.productionId }];
    case "production-frame-run-resume": return [{ requirement: "jobs", target: action.productionId }];
    case "production-frame-run-cancel": return [{ requirement: "jobs", target: action.productionId }];
    case "production-frame-run-retry-step": return [{ requirement: "jobs", target: action.productionId }];
    case "production-frame-run-retry-cell": return [{ requirement: "jobs", target: action.productionId }];
    case "production-plan-cancel": return [{ requirement: "plans", target: action.productionId }];
    case "production-take-review":
    case "production-take-trim": return [{ requirement: "takes", target: action.productionId }];
    case "production-stage-construct":
    case "production-stage-playblast": return [
      { requirement: "scenes", target: `${action.productionId}:${action.sceneId}` },
    ];
    case "audio-spine-command": return [{ requirement: "spine", target: action.productionId }];
    case "production-timeline-operation": return [{ requirement: "timeline", target: action.productionId }, { requirement: "scenes", target: action.productionId }, { requirement: "takes", target: action.productionId }, { requirement: "artifacts", target: worldId }];
    case "production-audio-studio-propose": return [{ requirement: "chapters", target: `${action.productionId}:${canonicalChapterId(store, action.productionId, action.chapterId)}:audio-studio` }];
    case "production-audio-edit": return [{ requirement: "timeline", target: action.productionId }];
    case "production-transitions-propose":
    case "production-pictures-propose":
    case "production-effects-propose": return [{ requirement: "timeline", target: action.productionId }, { requirement: "editor-requests", target: action.productionId }];
    case "production-audio-cue": return [{ requirement: "timeline", target: action.productionId },
      ...(action.source.kind === "bench-take" ? [{ requirement: "bench" as const, target: action.source.sessionId }] : []),
      ...(action.source.kind === "artifact" ? [{ requirement: "artifacts" as const, target: worldId }] : []),
      ...(action.source.kind === "take" ? [{ requirement: "takes" as const, target: action.productionId }] : [])];
    // The album as get_production_metadata reads it, and the shelf a track or cover comes from.
    case "production-music": return [{ requirement: "production-metadata", target: action.productionId },
      ...(action.command.kind === "add-track" || (action.command.kind === "set-cover" && action.command.artifactId !== null) ? [{ requirement: "artifacts" as const, target: worldId }] : [])];
    case "production-performance-command": return [{ requirement: "performances", target: action.productionId },
      { requirement: "scenes", target: action.productionId }, ...(action.command.operation === "place-selected" ? [{ requirement: "timeline" as const, target: action.productionId }] : [])];
    case "production-audio-generation": return action.request.operation === "sound" ? [{ requirement: "generation-routes", target: worldId }] : [{ requirement: "scenes", target: action.productionId },
      { requirement: "sheets", target: worldId }, { requirement: "voices", target: worldId },
      ...(action.request.operation === "prepare-voice-sample" ? [{ requirement: "voice-samples" as const, target: worldId }] : []),
      ...(action.request.operation === "table-read" ? [{ requirement: "performances" as const, target: action.productionId }] : [])];
    case "production-routing":
    case "production-routing-traversal": return [
      { requirement: "routing", target: action.productionId },
      { requirement: "scenes", target: action.productionId },
    ];
    case "production-branch-canon": return [
      { requirement: "routing", target: action.productionId },
      { requirement: "scenes", target: action.productionId },
      { requirement: "canon", target: worldId },
    ];
    case "production-interactive-export": return [
      { requirement: "routing", target: action.productionId },
      { requirement: "scenes", target: action.productionId },
      { requirement: "takes", target: action.productionId },
      { requirement: "exports", target: action.productionId },
    ];
    case "production-cut-export": return [
      { requirement: "timeline", target: action.productionId },
      { requirement: "episodes", target: action.productionId },
      { requirement: "exports", target: action.productionId },
    ];
    case "production-export-cancel": return [{ requirement: "exports", target: action.productionId }];
    case "reference-world-image-result-use":
    case "reference-master-look-result-use": return action.benchTake ? [{ requirement: "bench", target: action.benchTake.sessionId }] : [];
    case "bench-keep": return [{ requirement: "bench", target: action.sessionId }, { requirement: "artifacts", target: worldId }];
    case "bench-select":
    case "bench-discard": return [{ requirement: "bench", target: action.sessionId }];
    case "bench-generation": return [{ requirement: "jobs", target: worldId }, { requirement: "generation-routes", target: worldId },
      ...(action.composer.params.kind === "voice" ? [{ requirement: "voices" as const, target: worldId }] : []),
      ...(action.sessionId ? [{ requirement: "bench" as const, target: action.sessionId }] : []),
      ...(action.composer.references?.some(ref => ref.kind === "artifact") ? [{ requirement: "artifacts" as const, target: worldId }] : []),
      ...(action.composer.references?.some(ref => ref.kind === "kit") ? [{ requirement: "references" as const, target: worldId }] : []),
      ...[...new Set(action.composer.references?.flatMap(ref => ref.kind === "take" && ref.sessionId !== action.sessionId ? [ref.sessionId] : []) ?? [])].map(target => ({ requirement: "bench" as const, target }))];
    default: return [];
  }
}

/** Receipts of looking at pictures or reading a craft skill: never a target read, never cause to refuse a citation. */
const LOOK_RECEIPT_TOOLS: ReadonlySet<string> = new Set([
  "read-skill", "sample-video", "inspect-media", "cut-contact-sheet", "review-export", "loudness-profile", "song-map", "music-join", "clip-quality", "voice-pitch", "measure-sync",
  // A picture looked at, a people sheet among them (issue 3451): what a join's verdict is judged from, cited beside its page of joins.
  "view-image",
]);

function worldActionObservations(
  store: WorldStore,
  receipts: readonly WorldChatCheckReceipt[],
  action: ModelWorldChatAction,
  deps: WorldChatActionAdapterDeps = {},
): ArkeReadObservation[] {
  const receiptProblems: string[] = [];
  const observations = action.checkReceiptIds.flatMap((id): ArkeReadObservation[] => {
    const receipt = receipts.find((entry) => entry.id === id);
    /*
     * A look is evidence of looking, not a read of the target (design turn 286). The cut-look
     * check makes a change beside a take read the continuity skill and sample frames first, and
     * the model then cites those receipts as its grounds; refused as "a search or draw", the
     * change failed with no attempt left (0.5.130). They are left out of the citation, not
     * refused: the reads the action needs are still required below, and the look itself is held
     * by the check against this turn's receipts.
     */
    if (receipt && LOOK_RECEIPT_TOOLS.has(receipt.tool)) return [];
    if (
      !receipt ||
      receipt.tool !== "target-read" ||
      (receipt.status !== "complete" && receipt.status !== "empty") ||
      receipt.complete !== true ||
      receipt.nextCursor !== null ||
      !receipt.target ||
      !receipt.observedRevisionOrDigest
    ) {
      /*
       * Which receipt, and why, because the one corrective turn can only fix what it is told.
       * A chapter brief shows the model its draws' receipts beside the reads it may cite, and a
       * draft that cited one of them was refused as a whole with this sentence and nothing else
       * (2026-10-07, twice in one session). The id is the run's own and carries no world content.
       */
      const why = !receipt ? "is not a receipt from this turn"
        : receipt.tool !== "target-read" ? "is a search or draw, not a read of a target"
        : receipt.nextCursor !== null || receipt.complete !== true ? "is an earlier page; read on to the last page and cite that one"
        : "is not a complete read";
      // Which reads would do (issue 1888): told only that a drama's get_production receipt was a
      // search or draw, Arke cited it again; the read this action needs is named, not guessed.
      const needs = receipt && receipt.tool !== "target-read" ? readToolsFor(actionRequirements(action)) : [];
      receiptProblems.push(`A world action requires the final receipt from a complete target read: ${id} ${why}. Cite only those receipts.${needs.length ? ` This change needs ${needs.join(", ")}.` : ""}`);
      return [];
    }
    const current = currentWorldObservation(store, receipt.target.requirement, receipt.target.id, deps);
    if (
      !current ||
      current.target !== receipt.target.id ||
      current.fence !== receipt.observedRevisionOrDigest
    ) {
      receiptProblems.push(`The complete ${receipt.target.requirement} read is no longer current (receipt ${id}, target ${receipt.target.id}).`);
      return [];
    }
    return [{
      requirement: receipt.target.requirement,
      target: receipt.target.id,
      revisionOrDigest: receipt.observedRevisionOrDigest,
      complete: true as const,
      receiptId: receipt.id,
    }];
  });
  // One scene's or one shot's takes is the takes read only on a card whose reads of them it covers
  // (issue 3380, SPEC-041 R-130). Cited elsewhere it is context, fenced on what it showed, and
  // never stands for the production's read a card needs.
  const takesScope = takesScopeOf(store, action);
  const takesReads = takesScope === null ? [] : [takesScope.sceneId, takesScope.shotId]
    .flatMap((scope) => scope === undefined ? [] : [takesTargetId(takesScope.productionId, scope)]);
  const stands = (observation: ArkeReadObservation) =>
    observation.requirement !== "takes" || !observation.target.includes(":") || takesReads.includes(observation.target);
  const observed = new Set(observations.filter(stands).map((observation) => observation.requirement));
  // A narrow read is sufficient only for what it names, never a substitute for another action's
  // complete inventory: one prop and its image for a prop binding, one kit for an action on that
  // kit alone (issue 3295, SPEC-041 R-118). Whole-inventory receipts remain supported.
  const kit = referenceKitOf(store, action);
  // A view that names another kit's picture reads that kit beside its own (issue 3456), and so
  // does a look (issue 3464).
  const borrowedKits = borrowedKitsOf(store, action);
  const readsKit = (sheetId: string) => observations.some((observation) => observation.requirement === "references" &&
    (observation.target === store.worldId || observation.target === referenceKitTargetId(sheetId)));
  if (kit !== null && borrowedKits.length > 0) {
    const made = action.kind === "reference-generation" && action.request.operation === "character-looks" ? "look" : "view";
    for (const sheetId of [kit, ...borrowedKits]) {
      if (!readsKit(sheetId)) receiptProblems.push(sheetId === kit
        ? `This ${made}'s own kit is not read. Read list_references with sheetId ${sheetId}, or the complete inventory.`
        : `This ${made} names a picture of ${sheetId}, whose kit is not read. Read list_references with sheetId ${sheetId}, or the complete inventory.`);
    }
  }
  for (const observation of observations) {
    if (observation.requirement === "chapters" && observation.target.endsWith("::plan") &&
        action.kind !== "production-chapter" && action.kind !== "production-chapter-order") {
      receiptProblems.push("This chapter-plan inventory covers chapter authoring and ordering only. Read the full chapter inventory for this action.");
    }
    if ((observation.requirement === "references" || observation.requirement === "artifacts") && observation.target !== store.worldId) {
      const expected = action.kind === "prop-reference" ? observation.requirement === "references" ? `prop:${action.propId}` : `artifact:${action.artifactId}`
        : observation.requirement === "references" && kit !== null ? referenceKitTargetId(kit) : null;
      if (observation.requirement === "references" && borrowedKits.some((sheetId) => observation.target === referenceKitTargetId(sheetId))) continue;
      // Which read would do, by name, because the one corrective turn can only fix what it is told.
      if (observation.target !== expected) {
        receiptProblems.push(action.kind === "prop-reference"
          ? "This scoped inventory read does not cover the action's exact prop and image. Read its target or the complete inventory."
          : kit !== null && observation.requirement === "references"
            ? `This scoped inventory read does not cover the kit this action changes. Read list_references with sheetId ${kit}, or the complete inventory.`
            : "This scoped inventory read covers one kit, prop or image, not this action. Read the complete inventory.");
      }
    }
  }
  const missing = actionRequirements(action).filter((requirement) => !observed.has(requirement));
  const wrongTargets = productionActionTargets(store, action).filter((required) =>
    !missing.includes(required.requirement) &&
    !observations.some((observation) =>
      observation.requirement === required.requirement &&
      (observation.target === required.target ||
        ((action.kind === "production-chapter" || action.kind === "production-chapter-order") && required.requirement === "chapters" &&
          required.target === action.productionId && observation.target === `${required.target}::plan`) ||
        (action.kind === "production-chapter" && required.requirement === "story" && observation.target === `${required.target}:overview`) ||
        // get_scene returns the whole script, block ids and all, so its read covers a script
        // replacement; fenced on the whole scene, it is the stricter of the two. Arke reached for
        // it five turns running and the script-only target refused each (issue 3230).
        (action.kind === "production-scene" && required.requirement === "scenes" && required.target.endsWith(":script") &&
          observation.target === required.target.slice(0, -":script".length)) ||
        (required.requirement === "takes" && takesReads.includes(observation.target)))));
  // Which takes read would do, by name: told only that it needed the production's, Arke began 805
  // rows it could not finish (issue 3380).
  const takesWanted = takesScope === null ? null : `A ${action.kind} action requires a complete current takes read: list_takes for ${takesScope.productionId} with ${
    [takesScope.sceneId === undefined ? null : `sceneId ${takesScope.sceneId}`, takesScope.shotId === undefined ? null : `shotId ${takesScope.shotId}`]
      .filter((scope) => scope !== null).join(" or with ")}, or for the whole production.`;
  // One corrective turn should discover every prerequisite, not spend a full draft learning
  // about sheets and then another learning about canon. Invalid receipts never count as reads.
  const problems = [
    ...missing.map(requirement => requirement === "takes" && takesWanted !== null ? takesWanted : `A ${action.kind} action requires a complete current ${requirement} read.`),
    ...wrongTargets.map(required => required.requirement === "takes" && takesWanted !== null ? takesWanted
      : `A ${action.kind} action requires the complete current ${required.requirement} read for ${required.target}.`),
    ...receiptProblems,
  ];
  if (problems.length) {
    throw new Error([...new Set(problems)].join(" "));
  }
  return withSceneOrderFence(store, action, [...new Map(observations.map((observation) => [observation.receiptId, observation])).values()]);
}

/**
 * A card for one scene keeps the production's scene list it cited only for which scenes there are
 * and where each sits (issue 3149). The list's own fence covers every scene's contents, so the
 * hook and outro cards of one turn each went stale the moment the other was approved, with nothing
 * either depends on changed. What the card does depend on is fenced elsewhere: its own scene by its
 * required read, and the production facts its commands consult (shot numbers, sheets, pictures) by
 * the dry run its approval repeats. The list was current a moment ago, checked above, so the order
 * taken here is the order it showed.
 */
function withSceneOrderFence(store: WorldStore, action: ModelWorldChatAction, observations: ArkeReadObservation[]): ArkeReadObservation[] {
  const scenes = productionActionTargets(store, action).filter(required => required.requirement === "scenes").map(required => required.target.split(":"));
  const productionId = scenes[0]?.[0];
  if (productionId === undefined || scenes.some(([owner, sceneId]) => owner !== productionId || !sceneId)) return observations;
  const production = store.getBundle().productions.find(candidate => candidate.meta.id === productionId);
  return observations.map(observation => observation.requirement === "scenes" && observation.target === productionId
    ? { ...observation, target: `${productionId}${SCENE_ORDER_TARGET_SUFFIX}`, revisionOrDigest: sceneOrderFence(production) }
    : observation);
}

function preparedWorldPayload(
  store: WorldStore,
  action: Exclude<ModelWorldChatAction, { kind: "production-place-plan" }>,
  productionId?: string,
  at = store.now(),
  actionId?: string,
  subject?: WorldChatSubject,
): WorldChatPreparedAction {
  const worldId = store.worldId;
  const common = { worldId, ...(productionId !== undefined ? { productionId } : {}), action };
  switch (action.kind) {
    case "world-metadata": return WorldChatWorldMetadataActionSchema.parse({ kind: "world-chat-world-metadata", ...common });
    case "canon": return WorldChatCanonActionSchema.parse({ kind: "world-chat-canon", ...common });
    case "canon-retire": return WorldChatCanonRetireActionSchema.parse({ kind: "world-chat-canon-retire", ...common });
    case "canon-restore": return WorldChatCanonRestoreActionSchema.parse({ kind: "world-chat-canon-restore", ...common });
    case "sheet": return WorldChatSheetActionSchema.parse({ kind: "world-chat-sheet", ...common });
    case "sheet-retire": return WorldChatSheetRetireActionSchema.parse({ kind: "world-chat-sheet-retire", ...common });
    case "sheet-restore": return WorldChatSheetRestoreActionSchema.parse({ kind: "world-chat-sheet-restore", ...common });
    case "art-direction": return WorldChatArtDirectionActionSchema.parse({ kind: "world-chat-art-direction", ...common });
    case "art-direction-restore": return WorldChatArtDirectionRestoreActionSchema.parse({ kind: "world-chat-art-direction-restore", ...common });
    case "artifact-import": return WorldChatArtifactImportActionSchema.parse({ kind: "world-chat-artifact-import", ...common });
    case "artifact-metadata": return WorldChatArtifactMetadataActionSchema.parse({ kind: "world-chat-artifact-metadata", ...common });
    case "artifact-extraction": return WorldChatArtifactExtractionActionSchema.parse({ kind: "world-chat-artifact-extraction", ...common });
    case "artifact-extraction-stop": return WorldChatArtifactExtractionStopActionSchema.parse({ kind: "world-chat-artifact-extraction-stop", ...common });
    case "artifact-extraction-review": return WorldChatArtifactExtractionReviewActionSchema.parse({ kind: "world-chat-artifact-extraction-review", ...common });
    case "artifact-reference": return WorldChatArtifactReferenceActionSchema.parse({ kind: "world-chat-artifact-reference", ...common });
    case "reference-import": return WorldChatReferenceImportActionSchema.parse({ kind: "world-chat-reference-import", ...common });
    case "artifact-inbox": return WorldChatArtifactInboxActionSchema.parse({ kind: "world-chat-artifact-inbox", ...common });
    case "reference-artifact-use": return WorldChatReferenceArtifactUseActionSchema.parse({ kind: "world-chat-reference-artifact-use", ...common });
    case "reference-result-use": return WorldChatReferenceResultUseActionSchema.parse({ kind: "world-chat-reference-result-use", ...common });
    case "reference-review": return WorldChatReferenceReviewActionSchema.parse({ kind: "world-chat-reference-review", ...common });
    case "reference-change": return WorldChatReferenceChangeActionSchema.parse({ kind: "world-chat-reference-change", ...common });
    case "reference-tile-lock": return WorldChatReferenceTileLockActionSchema.parse({ kind: "world-chat-reference-tile-lock", ...common });
    case "reference-compile": return WorldChatReferenceCompileActionSchema.parse({ kind: "world-chat-reference-compile", ...common });
    case "reference-style": return WorldChatReferenceStyleActionSchema.parse({ kind: "world-chat-reference-style", ...common });
    case "reference-generation": return WorldChatReferenceGenerationActionSchema.parse({ kind: "world-chat-reference-generation", ...common });
    case "image-generation": return WorldChatImageGenerationActionSchema.parse({ kind: "world-chat-image-generation", ...common });
    case "build-item-run": return WorldChatBuildItemRunActionSchema.parse({ kind: "world-chat-build-item-run", ...common });
    case "reference-image-import": return WorldChatReferenceImageImportActionSchema.parse({ kind: "world-chat-reference-image-import", ...common });
    case "reference-world-image-result-use": return WorldChatReferenceWorldImageResultUseActionSchema.parse({ kind: "world-chat-reference-world-image-result-use", ...common });
    case "reference-master-look-result-use": return WorldChatReferenceMasterLookResultUseActionSchema.parse({ kind: "world-chat-reference-master-look-result-use", ...common });
    case "reference-image-discard": return WorldChatReferenceImageDiscardActionSchema.parse({ kind: "world-chat-reference-image-discard", ...common });
    case "voice-assignment": return WorldChatVoiceAssignmentActionSchema.parse({ kind: "world-chat-voice-assignment", ...common });
    case "prop-authoring": return WorldChatPropAuthoringActionSchema.parse({ kind: "world-chat-prop-authoring", ...common });
    case "prop-reference": return WorldChatPropReferenceActionSchema.parse({ kind: "world-chat-prop-reference", ...common });
    case "voice-audition": return WorldChatVoiceAuditionActionSchema.parse({ kind: "world-chat-voice-audition", ...common });
    case "voice-clone": return WorldChatVoiceCloneActionSchema.parse({ kind: "world-chat-voice-clone", ...common });
    case "voice-clip-review": return WorldChatVoiceClipReviewActionSchema.parse({ kind: "world-chat-voice-clip-review", ...common });
    case "world-archive": return WorldChatWorldArchiveActionSchema.parse({ kind: "world-chat-world-archive", ...common });
    case "world-export": return WorldChatWorldExportActionSchema.parse({ kind: "world-chat-world-export", ...common });
    case "production-create": return WorldChatProductionCreateActionSchema.parse({
      kind: "world-chat-production-create",
      worldId,
      action,
      plan: planProductionCreation(store.getBundle(), action.production, at),
    });
    case "production-metadata": return WorldChatProductionMetadataActionSchema.parse({ kind: "world-chat-production-metadata", ...common });
    case "production-model": return WorldChatProductionModelActionSchema.parse({ kind: "world-chat-production-model", ...common });
    case "music-track-choose": return WorldChatMusicTrackChooseActionSchema.parse({ kind: "world-chat-music-track-choose", ...common });
    case "music-track-edit": return WorldChatMusicTrackEditActionSchema.parse({ kind: "world-chat-music-track-edit", ...common });
    case "music-sequence-set": return WorldChatMusicSequenceActionSchema.parse({ kind: "world-chat-music-sequence-set", ...common });
    case "production-series": return WorldChatProductionSeriesActionSchema.parse({ kind: "world-chat-production-series", ...common });
    case "production-overview": return WorldChatProductionOverviewActionSchema.parse({ kind: "world-chat-production-overview", ...common });
    case "production-prose-style": return WorldChatProductionProseStyleActionSchema.parse({ kind: "world-chat-production-prose-style", ...common });
    case "production-episode-script": return WorldChatProductionEpisodeScriptActionSchema.parse({ kind: "world-chat-production-episode-script", ...common });
    case "production-comic-script": return WorldChatProductionComicScriptActionSchema.parse({ kind: "world-chat-production-comic-script", ...common });
    case "production-comic-make": return WorldChatProductionComicMakeActionSchema.parse({ kind: "world-chat-production-comic-make", ...common });
    case "production-comic-mode": return WorldChatProductionComicModeActionSchema.parse({ kind: "world-chat-production-comic-mode", ...common });
    case "production-comic-export": return WorldChatProductionComicExportActionSchema.parse({ kind: "world-chat-production-comic-export", ...common });
    case "production-season": return WorldChatProductionSeasonActionSchema.parse({ kind: "world-chat-production-season", ...common });
    case "production-episode": return WorldChatProductionEpisodeActionSchema.parse({ kind: "world-chat-production-episode", ...common });
    case "production-chapter": return WorldChatProductionChapterActionSchema.parse({ kind: "world-chat-production-chapter", ...common });
    case "production-scene": return WorldChatProductionSceneActionSchema.parse({ kind: "world-chat-production-scene", ...common });
    case "production-episode-order": return WorldChatProductionEpisodeOrderActionSchema.parse({ kind: "world-chat-production-episode-order", ...common });
    case "chapter-review": return WorldChatChapterReviewActionSchema.parse({ kind: "world-chat-chapter-review", ...common });
    case "production-voice-pins": return WorldChatProductionVoicePinsActionSchema.parse({ kind: "world-chat-production-voice-pins", ...common });
    case "production-chapter-order": return WorldChatProductionChapterOrderActionSchema.parse({ kind: "world-chat-production-chapter-order", ...common });
    case "production-scene-order": return WorldChatProductionSceneOrderActionSchema.parse({ kind: "world-chat-production-scene-order", ...common });
    case "production-scene-delete": return WorldChatProductionSceneDeleteActionSchema.parse({ kind: "world-chat-production-scene-delete", ...common });
    case "production-scene-restore": return WorldChatProductionSceneRestoreActionSchema.parse({ kind: "world-chat-production-scene-restore", ...common });
    case "production-style": return WorldChatProductionStyleActionSchema.parse({ kind: "world-chat-production-style", ...common });
    case "production-scene-command": return WorldChatProductionSceneCommandActionSchema.parse({ kind: "world-chat-production-scene-command", ...common });
    case "production-board-compile": return WorldChatProductionBoardCompileActionSchema.parse({ kind: "world-chat-production-board-compile", ...common });
    case "production-board-export": return WorldChatProductionBoardExportActionSchema.parse({ kind: "world-chat-production-board-export", ...common });
    case "production-take-import": return WorldChatProductionTakeImportActionSchema.parse({ kind: "world-chat-production-take-import", ...common });
    case "production-take-file": return WorldChatProductionTakeFileActionSchema.parse({ kind: "world-chat-production-take-file", ...common });
    case "production-shot-frame-clear": return WorldChatProductionShotFrameClearActionSchema.parse({ kind: "world-chat-production-shot-frame-clear", ...common });
    case "production-frame-run-start": return WorldChatProductionFrameRunStartActionSchema.parse({ kind: "world-chat-production-frame-run-start", ...common });
    case "production-frame-run-pause": return WorldChatProductionFrameRunPauseActionSchema.parse({ kind: "world-chat-production-frame-run-pause", ...common });
    case "production-frame-run-resume": return WorldChatProductionFrameRunResumeActionSchema.parse({ kind: "world-chat-production-frame-run-resume", ...common });
    case "production-frame-run-cancel": return WorldChatProductionFrameRunCancelActionSchema.parse({ kind: "world-chat-production-frame-run-cancel", ...common });
    case "production-frame-run-retry-step": return WorldChatProductionFrameRunRetryStepActionSchema.parse({ kind: "world-chat-production-frame-run-retry-step", ...common });
    case "production-frame-run-retry-cell": return WorldChatProductionFrameRunRetryCellActionSchema.parse({ kind: "world-chat-production-frame-run-retry-cell", ...common });
    case "production-scene-dispatch": return WorldChatProductionSceneDispatchActionSchema.parse({ kind: "world-chat-production-scene-dispatch", ...common });
    case "production-plan-cancel": return WorldChatProductionPlanCancelActionSchema.parse({ kind: "world-chat-production-plan-cancel", ...common });
    case "production-take-generation": return WorldChatProductionTakeGenerationActionSchema.parse({ kind: "world-chat-production-take-generation", ...common });
    case "production-take-review": return WorldChatProductionTakeReviewActionSchema.parse({ kind: "world-chat-production-take-review", ...common });
    case "production-take-trim": return WorldChatProductionTakeTrimActionSchema.parse({ kind: "world-chat-production-take-trim", ...common });
    case "production-join-verdicts": return WorldChatProductionJoinVerdictsActionSchema.parse({ kind: "world-chat-production-join-verdicts", ...common });
    // The photos each look's faces were held against, frozen with the card (issue 3498): its strip was named by them.
    case "production-take-looks": {
      const photos = takeLookPhotosByKey(store.getBundle(), store.getBundle().productions.find((production) => production.meta.id === action.productionId), action.looks);
      return WorldChatProductionTakeLooksActionSchema.parse({ kind: "world-chat-production-take-looks", ...common, ...(photos !== null ? { photos } : {}) });
    }
    case "production-stage-construct": return WorldChatProductionStageConstructActionSchema.parse({ kind: "world-chat-production-stage-construct", ...common });
    case "production-stage-playblast": return WorldChatProductionStagePlayblastActionSchema.parse({ kind: "world-chat-production-stage-playblast", ...common });
    case "audio-spine-command": return WorldChatAudioSpineActionSchema.parse({ kind: "world-chat-audio-spine-command", ...common });
    case "production-audio-generation": return WorldChatProductionAudioGenerationActionSchema.parse({ kind: "world-chat-production-audio-generation", ...common });
    case "production-performance-command": return WorldChatProductionPerformanceActionSchema.parse({ kind: "world-chat-production-performance-command", ...common, frozen: freezeProductionPerformance(store, action) });
    case "production-timeline-operation": return action.request.operation === "transcribe"
      ? WorldChatProductionTimelineTranscribeActionSchema.parse({ kind: "world-chat-production-timeline-transcribe", ...common, frozenHash: freezeProductionTimeline(store, action) })
      : ["undo", "redo"].includes(action.request.operation)
      ? WorldChatProductionTimelineActionSchema.parse({ kind: "world-chat-production-timeline-operation", ...common, frozenHash: freezeProductionTimeline(store, action), historyEntryDigest: productionHistoryDigest(store, action) })
      : WorldChatEditorRequestActionSchema.parse({ kind: "world-chat-editor-request", worldId, productionId: action.productionId, request: compileProductionTimelineRequest(store, action, actionId) });
    case "production-audio-edit": return WorldChatEditorRequestActionSchema.parse({ kind: "world-chat-editor-request", worldId, productionId: action.productionId, request: action.request });
    case "production-transitions-propose": return WorldChatTransitionProposalActionSchema.parse({ kind: "world-chat-transition-proposal", worldId, productionId: action.productionId, proposal: action.proposal });
    case "production-pictures-propose": return WorldChatPictureProposalActionSchema.parse({ kind: "world-chat-picture-proposal", worldId, productionId: action.productionId, proposal: action.proposal });
    case "production-audio-studio-propose": return WorldChatAudioStudioProposalActionSchema.parse({ kind: "world-chat-audio-studio-proposal", worldId, productionId: action.productionId, chapterId: action.chapterId, proposal: action.proposal });
    case "production-effects-propose": {
      return WorldChatEffectProposalActionSchema.parse({ kind: "world-chat-effect-proposal", worldId, productionId: action.productionId,
        proposal: action.proposal, ...effectProposalRequestContext(store.getBundle(), action.productionId, action.scope, subject) });
    }
    case "production-audio-cue": return WorldChatProductionAudioCueActionSchema.parse({ kind: "world-chat-production-audio-cue", ...common, ...freezeProductionAudioCue(store, action.productionId) });
    case "production-music": return WorldChatProductionMusicActionSchema.parse({ kind: "world-chat-production-music", ...common });
    case "production-routing": return WorldChatProductionRoutingActionSchema.parse({ kind: "world-chat-production-routing", ...common });
    case "production-routing-traversal": return WorldChatProductionTraversalActionSchema.parse({ kind: "world-chat-production-routing-traversal", ...common });
    case "production-branch-canon": return WorldChatProductionBranchCanonActionSchema.parse({ kind: "world-chat-production-branch-canon", ...common });
    case "production-interactive-export": return WorldChatProductionInteractiveExportActionSchema.parse({ kind: "world-chat-production-interactive-export", ...common });
    case "production-cut-export": return WorldChatProductionCutExportActionSchema.parse({ kind: "world-chat-production-cut-export", ...common });
    case "production-export-cancel": return WorldChatProductionExportCancelActionSchema.parse({ kind: "world-chat-production-export-cancel", ...common });
    case "bench-keep": return WorldChatBenchKeepActionSchema.parse({ kind: "world-chat-bench-keep", ...common });
    case "bench-select": return WorldChatBenchSelectActionSchema.parse({ kind: "world-chat-bench-select", ...common });
    case "bench-discard": return WorldChatBenchDiscardActionSchema.parse({ kind: "world-chat-bench-discard", ...common });
    case "bench-generation": return WorldChatBenchGenerationActionSchema.parse({ kind: "world-chat-bench-generation", ...common });
  }
}

function scopedWorldAction(
  store: WorldStore,
  action: ModelWorldChatAction,
  productionId: string | undefined,
): ModelWorldChatAction {
  if (action.kind === "production-place-plan" && !productionId) throw new Error("A camera edit needs the location's Plan in a bound Production Chat.");
  const declaredProductionId = actionProduction(action, undefined);
  if (productionId && declaredProductionId && declaredProductionId !== productionId) {
    throw new Error(action.kind === "production-style"
      ? "A Production Chat action cannot change another production's style."
      : "A Production Chat action cannot change another production.");
  }
  let sheetIds: Array<string | undefined> = [];
  if (action.kind === "sheet") {
    if (action.change.operation === "relationship") {
      sheetIds = [
        action.change.from.sheetId,
        ...(action.change.to.kind === "sheet" ? [action.change.to.sheetId] : []),
        ...action.change.proseEdits.map((edit) => edit.sheetId),
      ];
    } else if (action.change.operation !== "create") {
      sheetIds = [action.change.sheetId];
    }
  } else if (
    action.kind === "sheet-retire" || action.kind === "sheet-restore" ||
    action.kind === "reference-tile-lock" || action.kind === "reference-compile" ||
    action.kind === "reference-style" || action.kind === "voice-assignment" || action.kind === "voice-audition"
  ) {
    sheetIds = [action.sheetId];
  } else if (action.kind === "reference-import" || action.kind === "reference-result-use" || action.kind === "reference-change") {
    sheetIds = [action.change.sheetId];
  } else if (action.kind === "reference-generation") {
    sheetIds = [action.request.sheetId];
  } else if (action.kind === "reference-review") {
    sheetIds = [store.getBundle().referenceTakes.find((take) => take.id === action.takeId)?.reference?.sheetId];
  } else if (action.kind === "voice-clone") {
    sheetIds = [action.sheetId];
  } else if (action.kind === "production-audio-generation" && "sheetId" in action.request) {
    sheetIds = [action.request.sheetId];
  }
  if (productionId) {
    for (const sheetId of sheetIds) {
      const sheet = sheetId ? store.getBundle().sheets.find((candidate) => candidate.id === sheetId) : undefined;
      if (sheet?.production !== undefined && sheet.production !== productionId) {
        throw new Error("A Production Chat action cannot change another production's cast or references.");
      }
    }
  }
  const artifactId = action.kind === "artifact-import"
    ? action.supersedes
    : action.kind === "artifact-metadata"
    ? action.change.artifactId
    : action.kind === "artifact-extraction" || action.kind === "artifact-extraction-stop" ||
        action.kind === "artifact-extraction-review" || action.kind === "artifact-reference" || action.kind === "reference-artifact-use"
      ? action.artifactId
      : undefined;
  if (productionId && artifactId) {
    const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === artifactId);
    if (artifact?.production !== undefined && artifact.production !== productionId) {
      throw new Error("A Production Chat action cannot change another production's artifact.");
    }
  }
  if (productionId) {
    const stagedKey = (action.kind === "reference-image-import" || action.kind === "reference-image-discard") &&
      action.target.surface === "staged-reference"
      ? action.target.key
      : action.kind === "artifact-reference"
        ? action.key
        : undefined;
    if (stagedKey && store.getBundle().sheets.some((sheet) =>
      sheet.production !== undefined && sheet.production !== productionId && stagedKey.endsWith(`--${sheet.id}`))) {
      throw new Error("A Production Chat action cannot stage a reference for another production's cast.");
    }
  }
  if (action.kind === "sheet" && action.change.operation === "create") {
    if (productionId && action.change.productionId && action.change.productionId !== productionId) {
      throw new Error("A Production Chat action cannot create cast for another production.");
    }
    return productionId && action.change.productionId === undefined
      ? ModelWorldChatActionSchema.parse({ ...action, change: { ...action.change, productionId } })
      : action;
  }
  if (action.kind === "artifact-import" && productionId) {
    if (typeof action.productionId === "string" && action.productionId !== productionId) {
      throw new Error("A Production Chat action cannot file an artifact for another production.");
    }
    return action.productionId === undefined
      ? ModelWorldChatActionSchema.parse({ ...action, productionId })
      : action;
  }
  if (
    action.kind === "artifact-metadata" &&
    action.change.operation === "set-owner" &&
    productionId &&
    typeof action.change.productionId === "string" &&
    action.change.productionId !== productionId
  ) throw new Error("A Production Chat action cannot reassign an artifact to another production.");
  if (
    action.kind === "reference-change" &&
    action.change.operation === "attach-look" &&
    action.change.scope &&
    productionId &&
    action.change.scope.productionId !== productionId
  ) throw new Error("A Production Chat action cannot attach a look to another production.");
  if (action.kind === "production-style" && productionId && action.productionId !== productionId) {
    throw new Error("A Production Chat action cannot change another production's style.");
  }
  if (action.kind === "voice-clip-review" && productionId && action.productionId !== productionId) {
    throw new Error("A Production Chat action cannot review another production's voice clip.");
  }
  if (action.kind === "bench-generation" && action.musicTrack !== undefined) {
    const { productionId: album, trackId } = action.musicTrack;
    if (action.composer.mode !== "music" || action.composer.params.kind !== "music") throw new Error("A track's takes are music.");
    if (productionId && album !== productionId) throw new Error("A Production Chat action cannot make another production's takes.");
    const record = store.getBundle().productions.find((production) => production.meta.id === album)?.music;
    if (!record?.tracks.some((track) => track.id === trackId)) throw new Error("That track is no longer on the album.");
    // The album's session when it has one (SPEC-060 R-9); otherwise approval makes it, as Bench does.
    const { sessionId: _asked, ...rest } = action;
    // The track rides in each reservation, as the composer's does (codex on PR 2191).
    return ModelWorldChatActionSchema.parse({ ...rest, productionId: album, composer: { ...action.composer, params: { ...action.composer.params, track: trackId } },
      ...(record.session !== undefined ? { sessionId: record.session } : {}) });
  }
  if (action.kind === "bench-generation" && action.composer.mode === "music" && productionId && !action.productionId) return ModelWorldChatActionSchema.parse({ ...action, productionId });
  return action;
}

function actionProduction(action: ModelWorldChatAction, contextProductionId: string | undefined): string | undefined {
  if (action.kind === "production-create") return undefined;
  if (contextProductionId) return contextProductionId;
  if ("productionId" in action && typeof action.productionId === "string") return action.productionId;
  if (action.kind === "artifact-import" && typeof action.productionId === "string") return action.productionId;
  if (action.kind === "artifact-metadata" && action.change.operation === "set-owner") {
    return action.change.productionId ?? undefined;
  }
  if (action.kind === "sheet" && action.change.operation === "create") return action.change.productionId;
  if (action.kind === "reference-change" && action.change.operation === "attach-look") {
    return action.change.scope?.productionId;
  }
  return undefined;
}

/**
 * A chapter's canonical id from either spelling (codex on PR 899): `get_chapter` and the chapter
 * edit both accept the frontmatter id or the file stem, and a receipt is matched by exact target,
 * so both sides name the chapter the same way or a current read is refused as missing.
 */
function canonicalChapterId(store: WorldStore, productionId: string, chapterId: string): string {
  const production = store.getBundle().productions.find((candidate) => candidate.meta.id === productionId);
  return production?.chapters.find((chapter) => chapter.id === chapterId || chapter.file === chapterId)?.id ?? chapterId;
}

/**
 * A passage revision is held to the passage that was selected (turn 128, codex round three): the
 * selection, the chapter and the paragraph exist as a structured subject on the turn, not only
 * in the words said, so an action that comes back naming another chapter, another paragraph, or
 * words outside the selection is refused by name rather than staged. Whitespace is folded on both
 * sides, because the selection is rendered text and the quote is the file's.
 */
function heldToPassage(store: WorldStore, action: ModelWorldChatAction, subject: WorldChatSubject | undefined): void {
  if (subject?.kind !== "passage") return;
  if (action.kind !== "production-chapter" || action.change.operation !== "edit" || action.change.changes.passage === undefined) return;
  const passage = action.change.changes.passage;
  // Both spellings of a chapter resolve to its id before they are compared (codex, round four):
  // the subject names the id, the edit may name the file stem, and both mean one chapter.
  const asked = canonicalChapterId(store, action.productionId, subject.chapterId);
  const named = canonicalChapterId(store, action.productionId, action.change.chapterId);
  if (named !== asked) {
    throw new Error(`This ask was about a passage in chapter ${asked}; the revision names ${named}.`);
  }
  // A paragraph the ask named must come back on the action, not only match when present: an
  // action without one falls back to the whole chapter, where a twin of the selected words could
  // be the one changed after the author typed over the selected copy.
  if (subject.paragraph !== undefined && passage.paragraph === undefined) {
    throw new Error(`This ask was about paragraph ${subject.paragraph} of chapter ${asked}; the revision must name that paragraph.`);
  }
  if (subject.paragraph !== undefined && passage.paragraph !== undefined && passage.paragraph !== subject.paragraph) {
    throw new Error(`This ask was about paragraph ${subject.paragraph} of chapter ${asked}; the revision names paragraph ${passage.paragraph}.`);
  }
  // Folded as the replacement matcher folds (codex on PR 903, round four): whitespace, and then
  // the emphasis markers too, so a quote of the file's `__not__` is within a selection the
  // editor served as `**not**` — the same fallback the matcher advertises, or the guard would
  // refuse what the matcher would have found.
  const within = foldedText(subject.text, false).includes(foldedText(passage.find, false))
    || foldedText(subject.text, true).includes(foldedText(passage.find, true));
  if (!within) {
    throw new Error("The revision's passage is not within the words this ask was about; quote from the selection, or ask about the chapter instead.");
  }
}

function musicTrackTitle(store: WorldStore, productionId: string, trackId: string): string {
  return store.getBundle().productions.find((production) => production.meta.id === productionId)?.music?.tracks.find((track) => track.id === trackId)?.title ?? trackId;
}

function worldActionTargets(
  store: WorldStore,
  action: ModelWorldChatAction,
  fallbackId: string,
): ConversationActionTarget[] {
  switch (action.kind) {
    case "world-metadata": return [{ kind: "world", id: "metadata", label: "World metadata" }];
    case "prop-authoring": return [{ kind: "prop", id: "propId" in action.change ? action.change.propId : fallbackId, label: action.change.name }];
    case "prop-reference": return [{ kind: "prop", id: action.propId, label: action.stateId }, { kind: "artifact", id: action.artifactId, label: action.artifactId }];
    case "canon-retire":
    case "canon-restore": return [{ kind: "canon", id: action.entryId, label: action.entryId }];
    case "canon": {
      const change = action.change;
      const id = "entryId" in change ? change.entryId : fallbackId;
      return [{ kind: "canon", id, label: "title" in change ? change.title : id }];
    }
    case "sheet-retire":
    case "sheet-restore": return [{ kind: action.sheetType, id: action.sheetId, label: action.sheetId }];
    case "sheet": {
      const change = action.change;
      if (change.operation === "relationship") {
        const targets = [
          { kind: change.from.sheetType, id: change.from.sheetId, label: change.from.sheetId },
          ...change.proseEdits.map((edit) => ({ kind: edit.sheetType, id: edit.sheetId, label: edit.sheetId })),
        ];
        return [...new Map(targets.map((target) => [`${target.kind}:${target.id}`, target])).values()];
      }
      const id = "sheetId" in change ? change.sheetId : fallbackId;
      return [{ kind: "sheetType" in change ? change.sheetType : "sheet", id, label: "name" in change ? change.name : id }];
    }
    case "art-direction":
    case "art-direction-restore": return [{ kind: "art-direction", id: "art-direction", label: "Art direction" }];
    case "artifact-import": return [
      { kind: "artifact-import", id: fallbackId, label: action.source === "folder" ? "Artifact folder" : "Artifact files" },
      ...(action.supersedes ? [{ kind: "artifact", id: action.supersedes, label: action.supersedes }] : []),
    ];
    case "artifact-metadata": return [{ kind: "artifact", id: action.change.artifactId, label: action.change.artifactId }];
    case "artifact-extraction":
    case "artifact-extraction-stop": return [{ kind: "artifact", id: action.artifactId, label: action.artifactId }];
    case "artifact-extraction-review": return [{ kind: "extraction-candidate", id: action.candidateHash, label: action.candidateHash }];
    case "artifact-reference": return [{ kind: "artifact", id: action.artifactId, label: action.artifactId }];
    case "reference-import": return [{ kind: "sheet", id: action.change.sheetId, label: action.change.sheetId }];
    case "artifact-inbox": return [{ kind: "artifact-import", id: fallbackId, label: "Inbox files" }];
    case "reference-artifact-use": return [
      { kind: "sheet", id: action.change.sheetId, label: action.change.sheetId },
      { kind: "artifact", id: action.artifactId, label: action.artifactId },
    ];
    case "reference-result-use": {
      const selection = "selection" in action.change
        ? action.change.selection
        : { source: "take" as const, takeId: action.change.takeId };
      const id = selection.source === "take" ? selection.takeId : `candidate:${selection.candidateIndex}`;
      return [
        { kind: "sheet", id: action.change.sheetId, label: action.change.sheetId },
        { kind: selection.source, id, label: id },
      ];
    }
    case "reference-review": return [{ kind: "take", id: action.takeId, label: action.takeId }];
    case "reference-change": {
      const change = action.change;
      return [{ kind: "sheet", id: change.sheetId, label: change.sheetId }];
    }
    case "reference-tile-lock": return [{ kind: "sheet", id: action.sheetId, label: action.sheetId }];
    case "reference-compile": return [{ kind: "sheet", id: action.sheetId, label: action.sheetId }];
    case "reference-style": return [{ kind: "sheet", id: action.sheetId, label: action.sheetId }];
    case "reference-generation": return [{ kind: "sheet", id: action.request.sheetId, label: action.request.sheetId }];
    case "image-generation": return action.request.operation === "prop-state"
      ? [{ kind: "world", id: action.request.propId, label: action.request.propId }]
      : [{ kind: "world", id: store.worldId, label: "World images" }];
    case "build-item-run": return [{ kind: "world", id: store.worldId, label: action.itemKey }];
    case "reference-image-import": return [{
      kind: action.target.surface,
      id: action.target.surface === "staged-reference" ? action.target.key : fallbackId,
      label: action.target.surface === "staged-reference" ? action.target.key : action.target.surface,
    }];
    case "reference-world-image-result-use": return [{ kind: "world-image", id: action.benchTake?.takeId ?? `candidate:${action.candidateIndex}`, label: "World key art" }];
    case "reference-master-look-result-use": return [{ kind: "master-look", id: action.benchTake?.takeId ?? `candidate:${action.candidateIndex}`, label: "World master look" }];
    case "reference-image-discard": return [{
      kind: action.target.surface,
      id: action.target.surface === "staged-reference" ? action.target.key : fallbackId,
      label: action.target.surface === "staged-reference" ? action.target.key : action.target.surface,
    }];
    case "voice-assignment": return [{ kind: action.sheetType, id: action.sheetId, label: action.sheetId }];
    case "voice-audition": return [{ kind: "character", id: action.sheetId, label: action.sheetId }];
    case "voice-clone": return [{ kind: "voice", id: fallbackId, label: action.name }];
    case "voice-clip-review": return [
      { kind: "take", id: action.takeId, label: action.takeId },
      { kind: "production", id: action.productionId, label: action.productionId },
    ];
    case "world-archive":
    case "world-export": return [{ kind: "world", id: fallbackId, label: action.kind === "world-archive" ? "World archive" : "World export" }];
    case "production-create": return [{ kind: "production", id: fallbackId, label: action.production.title }];
    case "production-metadata": {
      const seriesIds = action.changes.seriesId === undefined
        ? []
        : [
            ...store.getBundle().series
              .filter((series) => series.seasons.includes(action.productionId))
              .map((series) => series.id),
            ...(action.changes.seriesId ? [action.changes.seriesId] : []),
          ];
      return [
        { kind: "production", id: action.productionId, label: action.productionId },
        ...[...new Set(seriesIds)].map((id) => ({ kind: "series", id, label: id })),
      ];
    }
    case "production-model": return [{ kind: "production", id: action.productionId, label: `${action.capability} model` }];
    case "music-track-choose":
    case "music-track-edit": return [{ kind: "production", id: action.productionId, label: musicTrackTitle(store, action.productionId, action.trackId) }];
    case "music-sequence-set": return [{ kind: "production", id: action.productionId, label: "Sequence" }];
    case "production-series": return [{
      kind: "series",
      id: action.change.operation === "edit" ? action.change.seriesId : fallbackId,
      label: action.change.operation === "edit" ? action.change.seriesId : action.change.title,
    }];
    case "production-overview": return [{ kind: "story", id: action.productionId, label: "Story overview" }];
    case "production-prose-style": return [{ kind: "story", id: action.productionId, label: "Prose style" }];
    case "production-episode-script": return [{ kind: "production", id: action.productionId, label: `Episode ${action.episode} script` }];
    case "production-comic-script":
    case "production-comic-make":
    case "production-comic-mode":
    case "production-comic-export": return [{ kind: "production", id: action.productionId, label: "Pages" }];
    case "production-season": return [{ kind: "season", id: action.productionId, label: "Season" }];
    case "production-episode": return [{
      kind: "episode",
      id: action.change.operation === "edit" ? action.change.episodeId : fallbackId,
      label: action.change.operation === "edit" ? action.change.episodeId : action.change.title,
    }];
    case "production-chapter": return action.change.operation === "outline"
      ? action.change.chapters.map((chapter, index) => ({ kind: "chapter" as const, id: `${fallbackId}-${index}`, label: chapter.title }))
      : [{
      kind: "chapter",
      id: action.change.operation === "edit" ? action.change.chapterId : fallbackId,
      label: action.change.operation === "edit" ? action.change.chapterId : action.change.title,
    }];
    case "production-scene": return [
      {
        kind: "scene",
        id: action.change.operation === "create" ? fallbackId : action.change.sceneId,
        label: action.change.operation === "create" ? action.change.title : action.change.sceneId,
      },
      ...(action.change.operation === "create" && action.change.episodeId
        ? [{ kind: "episode", id: action.change.episodeId, label: action.change.episodeId }]
        : []),
    ];
    case "production-episode-order": return action.orderedIds.map((id) => ({ kind: "episode", id, label: id }));
    case "chapter-review":
    case "production-voice-pins": return [{ kind: "chapter", id: action.chapterId, label: action.chapterId }];
    case "production-chapter-order": {
      const titles = new Map(store.getBundle().productions.find(p => p.meta.id === action.productionId)?.chapters.map(c => [c.id, c.title]));
      return action.orderedIds.map((id) => ({ kind: "chapter", id, label: clipped(titles.get(id) ?? id, 200) ?? id }));
    }
    case "production-scene-order": return action.orderedIds.map((id) => ({ kind: "scene", id, label: id }));
    case "production-scene-delete":
    case "production-scene-restore": return [{ kind: "scene", id: action.sceneId, label: action.sceneId }];
    case "production-style": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-scene-command": return [{ kind: "scene", id: action.sceneId, label: action.sceneId }];
    case "production-place-plan": return [{ kind: "sheet", id: action.sheetId, label: action.sheetId },
      ...(action.sceneId ? [{ kind: "scene", id: action.sceneId, label: action.sceneId }] : [])];
    case "production-board-compile":
    case "production-board-export": return [{ kind: "scene", id: action.sceneId, label: action.sceneId }];
    case "production-take-import": return [{ kind: "shot", id: action.shotId, label: action.shotId }];
    case "production-frame-run-start": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-frame-run-pause": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-frame-run-resume": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-frame-run-cancel": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-frame-run-retry-step": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-frame-run-retry-cell": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-scene-dispatch": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-plan-cancel": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-take-generation": return action.target.kind === "shot"
      ? [{ kind: "shot", id: action.target.shotId, label: action.target.shotId }]
      : action.target.memberShotIds.map((shotId) => ({ kind: "shot", id: shotId, label: shotId }));
    case "production-take-file": return [{ kind: "take", id: action.takeId, label: action.takeId }, { kind: "shot", id: action.shotId, label: action.shotId }];
    case "production-shot-frame-clear": return [{ kind: "shot", id: action.shotId, label: action.shotId }];
    case "production-take-review": return [
      { kind: "take", id: action.takeId, label: action.takeId },
      ...(action.review.shotId ? [{ kind: "shot", id: action.review.shotId, label: action.review.shotId }] : []),
    ];
    case "production-take-trim": return [
      { kind: "take", id: action.takeId, label: action.takeId },
      { kind: "shot", id: action.shotId, label: action.shotId },
    ];
    case "production-stage-construct":
    case "production-stage-playblast": return [
      { kind: "scene", id: action.sceneId, label: action.sceneId },
      { kind: "shot", id: action.shotId, label: action.shotId },
    ];
    case "audio-spine-command": return [{ kind: "audio-spine", id: action.productionId, label: "Audio spine" }];
    case "production-routing": return [{ kind: "routing", id: action.productionId, label: "Branch routing" }];
    case "production-routing-traversal": return [
      { kind: "choice", id: action.choiceId, label: action.choiceId },
      { kind: "routing", id: action.productionId, label: "Branch routing" },
    ];
    case "production-branch-canon": return [
      { kind: "scene", id: action.sceneId, label: action.sceneId },
      { kind: "canon", id: fallbackId, label: action.title },
    ];
    case "production-interactive-export":
    case "production-join-verdicts":
    case "production-take-looks":
    case "production-cut-export": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-export-cancel": return [{ kind: "export", id: action.exportId, label: action.exportId }];
    case "bench-keep":
    case "bench-select":
    case "bench-discard": return [{ kind: "bench-session", id: action.sessionId, label: "Bench session" }, { kind: "bench-take", id: action.takeId, label: "Bench take" }];
    case "bench-generation": return [{ kind: "bench-session", id: benchChatSessionId(action, fallbackId), label: "Bench session" }];
    case "production-performance-command":
    case "production-timeline-operation":
    case "production-audio-edit":
    case "production-transitions-propose":
    case "production-pictures-propose":
    case "production-effects-propose":
    case "production-audio-studio-propose":
    case "production-audio-cue": return [{ kind: "production", id: action.productionId, label: action.productionId }];
    case "production-music": {
      const command = action.command;
      const artifactId = command.kind === "add-track" ? command.artifactId : command.kind === "set-cover" ? command.artifactId : null;
      return [
        { kind: "production", id: action.productionId, label: action.productionId },
        ...(command.kind === "update-track" || command.kind === "remove-track" ? [{ kind: "track", id: command.trackId, label: command.trackId }] : []),
        ...(artifactId !== null ? [{ kind: "artifact", id: artifactId, label: artifactId }] : []),
      ];
    }
    case "production-audio-generation": return [{ kind: "production", id: action.productionId, label: action.productionId },
      ...("sheetId" in action.request ? [{ kind: "sheet", id: action.request.sheetId, label: action.request.sheetId }] : [])];
  }
}

function actionPolicyRefusal(store: WorldStore, action: ModelWorldChatAction): string | null {
  const refusal = modelActionInputRefusal(action);
  if (refusal) return refusal;
  if (action.kind === "production-overview" || action.kind === "production-prose-style") {
    const refused = bookAuthoringRefusal(store.getBundle().productions.find((production) => production.meta.id === action.productionId));
    if (refused) return refused;
  }
  if (action.kind !== "production-scene-command") return null;
  const { productionId, sceneId } = action;
  const scene = store.getBundle().productions.find((production) => production.meta.id === productionId)?.scenes.find((candidate) => candidate.id === sceneId);
  for (const command of sceneActionCommands(action)) {
    const shot = command.kind === "duplicate-shot" && scene && orderedShots(scene).find(candidate => candidate.id === command.shotId);
    if (shot && shot.visualFacts) return "Duplicating this shot would copy visual facts. Use the shot panel so the person can review them.";
  }
  return null;
}

/** Build strict, digest-bound intents. This is pure and runs before `turn.completed` is appended. */
export function prepareWorldChatActions(
  store: WorldStore,
  lifecycle: ConversationActionLifecycle,
  turn: WorldChatActionTurn,
  deps: WorldChatActionAdapterDeps = {},
): PreparedWorldChatAction[] {
  const editorCount = turn.editorRequests.length + editorProposalActionCount(turn.actions);
  if (editorCount > 2) throw new Error(`${editorCount} editor proposals exceed the 2-per-turn limit across all result paths`);
  const scopeProblem = effectOnlyTurnProblem(turn.subject, turn);
  if (scopeProblem) throw new Error(scopeProblem);
  // A quick ask that promised a reply and nothing else (turn 128) is held to the promise here,
  // whatever the model returned and through whichever channel — candidates, bible edits, scene
  // edits, editor requests or actions: `Hold this against the style` stages nothing.
  if (
    turn.replyOnly === true &&
    (turn.actions.length > 0 || turn.candidates.length > 0 || turn.groups.length > 0 || turn.bibleEdits.length > 0 || turn.sceneEdits.length > 0 || turn.editorRequests.length > 0)
  ) {
    throw new Error("This ask was for a reply only; nothing is staged from it. Say what you would change, and the author will ask for it.");
  }
  // Check the entire action list before creating any intent, including when a valid sibling
  // comes first. The runtime input policy also protects callers outside turn-result parsing.
  for (const action of turn.actions) {
    const refusal = actionPolicyRefusal(store, action);
    if (refusal) throw new Error(refusal);
    // A verdict is of the join its page showed (issue 3451). Refused here, before any card is made,
    // Arke hears why in the turn it can still ask for the page again in.
    if (action.kind === "production-join-verdicts" &&
      joinsNamed(store.getBundle().productions.find((production) => production.meta.id === action.productionId), action.verdicts) === null) throw new Error(JOIN_CHANGED);
    // So is a take's look of the take its strip showed (issue 3452): trimmed since, or its shot's words changed, the key names no take.
    if (action.kind === "production-take-looks" &&
      takesLooked(store.getBundle().productions.find((production) => production.meta.id === action.productionId), action.looks) === null) throw new Error(TAKE_LOOK_CHANGED);
  }
  const contextProductionId = productionOfContext(turn.entryContext) ?? undefined;
  // Reviewed as their executor records them (`world-chat:<conversation>`), so a card waiting on take
  // cards is checked against the reviews they will write (issue 3417).
  const groups = sequenceTurnActions(store.getBundle(), turn.actions.map(action => scopedWorldAction(store, action, contextProductionId)),
    { by: `world-chat:${turn.conversationId}`, at: turn.at });
  const actionIds = groups.map(() => newId("act"));
  const prepared: PreparedWorldChatAction[] = [];
  const candidateById = new Map(turn.existingCandidates.map((candidate) => [candidate.id, candidate]));
  for (const candidate of turn.candidates) candidateById.set(candidate.id, candidate);
  const groupById = new Map(turn.existingGroups.map((group) => [group.id, group]));
  for (const group of turn.groups) groupById.set(group.id, group);

  const ready = new Set(
    evaluateReadiness([...candidateById.values()], store.getBundle()).carried.map((candidate) => candidate.id),
  );
  const changed = new Set(turn.candidates.map((candidate) => candidate.id));
  const claimed = new Set<string>();
  const settles = (candidate: WorldChangeCandidate): boolean =>
    changed.has(candidate.id) && ready.has(candidate.id) && candidate.status === "live";
  for (const candidate of turn.candidates) {
    if (!settles(candidate)) continue;
    const group = candidate.groupId ? groupById.get(candidate.groupId) : undefined;
    /*
     * Shots this turn settles for one scene are one card (issue 3087). Four cards for four shots
     * were each staged against the same scene version, so approving the first made the other
     * three stale. In the conversation's order, which is the order they were laid out in and the
     * order they are inserted.
     */
    const scene = shotSceneKey(candidate);
    const members = group?.status === "live"
      ? group.members.map((member) => candidateById.get(member.candidateId)).filter((one): one is WorldChangeCandidate => one !== undefined)
      : scene !== undefined
        ? [...candidateById.values()].filter((one) => settles(one) && shotSceneKey(one) === scene)
        : [candidate];
    if (members.length === 0 || members.some((member) => !ready.has(member.id))) continue;
    const key = group ? `group:${group.id}` : scene ?? `candidate:${candidate.id}`;
    if (claimed.has(key)) continue;
    claimed.add(key);
    const payload = {
      kind: "world-chat-proposal" as const,
      worldId: store.worldId,
      candidate: { candidateId: candidate.id, revision: candidate.revision },
      members: members.map((member) => ({ candidateId: member.id, revision: member.revision })),
    };
    prepared.push({
      payload,
      intent: lifecycle.createIntent({
        conversationId: turn.conversationId,
        turnId: turn.turnId,
        worldId: store.worldId,
        actionKind: payload.kind,
        targets: members.map((member) => ({ kind: "world-change", id: member.id, label: member.title })),
        payload,
        baseObservations: [...new Map(
          members.flatMap((member) => (member.checks.targetReads ?? []).map((read) => [
            read.checkId,
            {
              requirement: read.target.requirement,
              target: read.target.id,
              revisionOrDigest: read.observedRevisionOrDigest,
              complete: true as const,
              receiptId: read.checkId,
            },
          ] as const)),
        ).values()],
        createdAt: turn.at,
      }),
    });
  }

  const plannedProductionIds = new Set<string>();
  const plannedSeriesIds = new Set<string>();
  for (const [index, group] of groups.entries()) {
    const rawAction = group.action;
    const scoped = scopedWorldAction(store, rawAction, contextProductionId);
    const action = scoped.kind === "bench-generation" ? completeBenchChatAction(store.dir, scoped) : scoped;
    heldToPassage(store, action, turn.subject);
    const productionId = actionProduction(action, contextProductionId);
    if (action.kind === "production-chapter" && action.change.operation === "edit") {
      resolveChapterViewpointEdit(store, action.productionId, action.change.changes.viewpointCharacter);
    }
    const actionId = actionIds[index]!;
    const baseObservations = withChainedTakesFence(withSpineMediaFence(worldActionObservations(store, turn.receipts ?? [], action, deps), action, group, store.getBundle()), action, group);
    // Checked whole before the turn completes (issue 1883): refused only at staging, a draft was
    // lost behind a reply that said it had been written, and Arke never heard why.
    if (action.kind === "production-episode-script") episodeScriptDraft(store, action);
    if (action.kind === "production-comic-script") comicScriptDraft(store, action);
    let payload = action.kind === "production-place-plan" ? preparePlacePlanAction(store, action)
      : preparedWorldPayload(store, action, productionId, turn.at, actionId, turn.subject);
    if (payload.kind === "world-chat-production-audio-cue" && payload.action.source.kind === "generation") {
      const ref = payload.action.source.actionRef;
      const parentIndex = groups.findIndex(parent => parent.members.some(member => member.ref === ref));
      if (parentIndex < 0 || parentIndex >= index || !group.dependencies.includes(parentIndex)) throw new Error("A cue source must name an earlier generation action in after.");
      const parent = groups[parentIndex]!.action;
      // A made sound is placed from the shelf by its artifact id (issue 3409), which only its completed card names.
      if ((parent.kind !== "bench-generation" || parent.composer.mode !== "music") && (parent.kind !== "production-audio-generation" || parent.request.operation !== "voice-line")) throw new Error("A cue dependency must generate music or a shot voice line. Place a made sound by its artifact id once its card has completed.");
      if (actionProduction(parent, contextProductionId) !== payload.action.productionId) throw new Error("The cue generation belongs to another production.");
      const role = parent.kind === "bench-generation" ? parent.cueRole ?? "music" : "dialogue";
      if (payload.action.role !== role) throw new Error("Keep the generated cue's audio role.");
      payload = WorldChatProductionAudioCueActionSchema.parse({ ...payload, sourceActionId: actionIds[parentIndex] });
    }
    if (group.dependencyPreview && "action" in payload) {
      const projected = Object.create(store) as WorldStore;
      projected.getBundle = () => group.dependencyPreview!.beforeBundle;
      const expectedObservations = baseObservations.map(observation => !fencedOnScene(observation) ? observation :
        { ...observation, revisionOrDigest: currentWorldObservation(projected, observation.requirement, observation.target, deps)!.fence });
      payload = WorldChatPreparedActionSchema.parse({ ...payload, dependencyPreview: { scenes: group.dependencyPreview.scenes, expectedObservations } });
    }
    if (payload.kind === "world-chat-production-scene-command" && group.scene) {
      const projected = Object.create(store) as WorldStore;
      projected.getBundle = () => group.scene!.beforeBundle;
      const expectedObservations = baseObservations.map(observation => !fencedOnScene(observation) ? observation :
        { ...observation, revisionOrDigest: currentWorldObservation(projected, observation.requirement, observation.target, deps)!.fence });
      payload = WorldChatProductionSceneCommandActionSchema.parse({ ...payload,
        scenePlan: { before: group.scene.before, after: group.scene.after, expectedObservations } });
    }
    if (payload.kind === "world-chat-production-create") {
      if (plannedProductionIds.has(payload.plan.production.id)) {
        throw new Error("Two production creations in one turn cannot claim the same fixed identity.");
      }
      plannedProductionIds.add(payload.plan.production.id);
      if (payload.plan.series.operation === "create") {
        if (plannedSeriesIds.has(payload.plan.series.record.id)) {
          throw new Error("Two production creations in one turn cannot create the same fixed Series identity.");
        }
        plannedSeriesIds.add(payload.plan.series.record.id);
      }
    }
    prepared.push({
      payload,
      intent: lifecycle.createIntent({
        conversationId: turn.conversationId,
        turnId: turn.turnId,
        worldId: store.worldId,
        ...(productionId !== undefined ? { productionId } : {}),
        actionId,
        dependencies: group.dependencies.map(parent => actionIds[parent]!),
        actionKind: payload.kind,
        targets: [
          ...worldActionTargets(
            store,
            action,
            payload.kind === "world-chat-production-create" ? payload.plan.production.id : action.kind === "bench-generation" ? actionId : `${turn.turnId}:${index + 1}`,
          ),
          ...(payload.kind === "world-chat-production-create" && payload.plan.series.operation !== "none"
            ? [{ kind: "series", id: payload.plan.series.record.id, label: payload.plan.series.record.title }]
            : []),
        ],
        payload,
        baseObservations,
        createdAt: turn.at,
      }),
    });
  }

  if (turn.bibleEdits.length > 0) {
    const replacesWholeBible = turn.bibleEdits.some((edit) => edit.op === "replace-document");
    const read = completeObservation(turn.receipts ?? [], "bible", "bible", bibleFence(store.getBundle()));
    if (turn.receipts !== undefined && replacesWholeBible && read === null) {
      throw new Error("A whole Bible replacement requires a complete current Bible read.");
    }
    const payload = {
      kind: "world-chat-bible-edit" as const,
      worldId: store.worldId,
      baseVersion: turn.bibleBaseVersion,
      edits: [...turn.bibleEdits],
    };
    prepared.push({
      payload,
      intent: lifecycle.createIntent({
        conversationId: turn.conversationId,
        turnId: turn.turnId,
        worldId: store.worldId,
        actionKind: payload.kind,
        targets: [{ kind: "bible", id: "bible", label: "Bible" }],
        payload,
        baseObservations: read
          ? [read]
          : [{ requirement: "bible", target: "bible", revisionOrDigest: `v${turn.bibleBaseVersion}`, complete: true }],
        createdAt: turn.at,
      }),
    });
  }

  const scene = sceneOfContext(turn.entryContext);
  if (scene && turn.sceneBaseVersion !== null) {
    for (const edit of turn.sceneEdits) {
      const payload = {
        kind: "world-chat-scene-edit" as const,
        worldId: store.worldId,
        productionId: scene.productionId,
        sceneId: scene.sceneId,
        baseVersion: turn.sceneBaseVersion,
        edit,
      };
      prepared.push({
        payload,
        intent: lifecycle.createIntent({
          conversationId: turn.conversationId,
          turnId: turn.turnId,
          worldId: store.worldId,
          productionId: scene.productionId,
          actionKind: payload.kind,
          targets: [{ kind: "scene", id: scene.sceneId, label: "Scene" }],
          payload,
          baseObservations: [{ requirement: "scenes", target: scene.sceneId, revisionOrDigest: `v${turn.sceneBaseVersion}`, complete: true }],
          createdAt: turn.at,
        }),
      });
    }
  }

  const productionId = productionOfContext(turn.entryContext);
  if (productionId) {
    const production = store.getBundle().productions.find((one) => one.meta.id === productionId);
    const read = completeObservation(turn.receipts ?? [], "timeline", productionId, timelineFence(production, store.getBundle().artifacts, store.timelineReadGeneration));
    if (turn.receipts !== undefined && turn.editorRequests.length > 0 && read === null) {
      throw new Error("A timeline request requires a complete current timeline read.");
    }
    for (const request of turn.editorRequests) {
      const payload = {
        kind: "world-chat-editor-request" as const,
        worldId: store.worldId,
        productionId,
        request,
      };
      prepared.push({
        payload,
        intent: lifecycle.createIntent({
          conversationId: turn.conversationId,
          turnId: turn.turnId,
          worldId: store.worldId,
          productionId,
          actionKind: payload.kind,
          targets: [{ kind: "timeline", id: productionId, label: "Timeline" }],
          payload,
          baseObservations: read
            ? [read]
            : [{ requirement: "timeline", target: productionId, revisionOrDigest: timelineFence(production, store.getBundle().artifacts, store.timelineReadGeneration), complete: true }],
          createdAt: turn.at,
        }),
      });
    }
  }
  return prepared;
}

const clipped = (value: string | null, max = 20_000): string | null =>
  value === null || value.length <= max ? value : `${value.slice(0, max - 1)}…`;

async function proposalProjection(
  store: WorldStore,
  gate: ProposalManager,
  intent: Pick<ConversationActionPrepareIntent, "targets" | "actionKind">,
  proposalId: string,
  preparing = true,
  includeChapterWords = true,
): Promise<PreparedConversationActionAuthority> {
  const { proposal, review, ripple, scenePreview } = await gate.project(proposalId);
  if (proposal.kind === "comic-script") for (const target of review.targets) {
    const path = /^productions\/([^/]+)\/comic\/([^/]+)\.json$/.exec(target.path);
    const chapter = path && store.getBundle().productions.find(p => p.meta.id === path[1])?.chapters.find(c => c.id === path[2]);
    if (chapter) target.label = chapter.title;
  }
  const productionPreview = scenePreview ? { kind: "scene" as const, ...scenePreview } : undefined;
  if (productionPreview) await store.ensureSchemaVersion(PRODUCTION_CARD_PREVIEW_SCHEMA_VERSION, "production-card-preview");
  if (previewCarriesShotView(productionPreview)) await store.ensureSchemaVersion(SHOT_VIEW_SCHEMA_VERSION, "shot-view");
  if (previewCarriesShotPerformance(productionPreview)) await store.ensureSchemaVersion(SHOT_PERFORMANCE_SCHEMA_VERSION, "shot-performance");
  if (previewCarriesShotWhereabouts(productionPreview)) await store.ensureSchemaVersion(SHOT_WHEREABOUTS_SCHEMA_VERSION, "shot-whereabouts");
  if (previewCarriesSceneScore(productionPreview)) await store.ensureSchemaVersion(SCENE_SCORE_SCHEMA_VERSION, "scene-score");
  const fields = review.targets.flatMap((target) =>
    // A script's JSON is the review's, for the changes its lines do not show; on the card it was
    // printed whole beside the readable script and the draft in the score (issue 1888).
    target.fields.filter((field) => !((proposal.kind === "episode-script" || proposal.kind === "comic-script") && field.field === "Script JSON")).map((field) => ({
      label: `${target.label}: ${field.field}`.slice(0, 200),
      before: clipped(field.before),
      after: clipped(field.proposed),
    })),
  );
  if (includeChapterWords && intent.actionKind === "world-chat-production-chapter") fields.unshift(...proposedChapterWords(review.targets).map(change => ({
    label: `${CHAPTER_WORD_COUNT_LABEL}${change.title}`.slice(0, 200), before: String(change.before), after: String(change.after),
  })));
  // Outline omissions use chapter positions, so even 100 entries fit in one review field.
  if (proposal.kind === "chapter-draft" && proposal.summary.includes("viewpoint character left unset")) {
    fields.push({ label: "Viewpoint characters", before: null, after: clipped(proposal.summary) });
  }
  // Proposal files are removed after a decision. Keep only the reading order with the binding,
  // so both authoring paths retain the same review after acceptance, denial and reopening.
  const proseFields = review.targets.length > 0 && review.targets.every(target => target.action === "create" && target.kind.endsWith(" sheet"))
    ? review.targets.flatMap(target => target.fields).flatMap((field, index) => field.metadata ? [] : [index]) : [];
  if (preparing && proseFields.length > 0) await store.ensureSchemaVersion(SHEET_CREATION_CARD_REVIEW_SCHEMA_VERSION, "sheet-creation-card-review");
  return {
    authority: { kind: "proposal-manager", id: proposal.id },
    authorityRevision: proposal.draftRevision,
    ...(proseFields.length > 0 ? { sheetCreationProseFields: proseFields } : {}),
    shown: {
      ...(productionPreview ? { productionPreview } : {}),
      title: proposal.summary.slice(0, 200),
      consequence: proposal.targets.length === 1
        ? "Writes one reviewed world record."
        : `Writes ${proposal.targets.length} reviewed world records atomically.`,
      affectedTargets: [...intent.targets],
      ripples: (ripple?.items ?? []).map((item) => item.summary.slice(0, 2_000)),
      permissionReason: "authored-change",
      body: {
        family: "authored-diff",
        fields: fields.length > 0 ? fields : [{ label: "Change", before: null, after: proposal.summary.slice(0, 20_000) }],
        conflicts: (proposal.conflicts ?? []).map((conflict) => `${conflict.field} has conflicting edits.`),
        openChoices: (proposal.openChoices ?? []).map((choice) => choice.question),
      },
    },
  };
}

const preparationPath = (store: WorldStore, authority: "bible" | "scene" | "world", actionId: string): string =>
  join(store.dir, ".history", authority, "prepared", `${actionId}.json`);

async function writePreparation(store: WorldStore, authority: "bible" | "scene" | "world", actionId: string, payload: WorldChatPreparedAction): Promise<void> {
  if (payload.kind === "world-chat-production-place-plan" || payload.kind === "world-chat-production-place-plan-remove") await store.ensureSchemaVersion(PLACE_PLAN_CHAT_SCHEMA_VERSION, "production-chat-place-plan");
  if (payload.kind === "world-chat-production-timeline-operation" || payload.kind === "world-chat-production-timeline-transcribe") await store.ensureSchemaVersion(PRODUCTION_TIMELINE_CHAT_SCHEMA_VERSION, "production-chat-timeline");
  if (["world-chat-production-audio-generation", "world-chat-production-performance-command", "world-chat-production-audio-cue"].includes(payload.kind)) await store.ensureSchemaVersion(PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION, "production-chat-audio");
  // A music creation plan or an album card (SPEC-060 R-19): a build before them opens the world
  // and cannot read the preparation, so the pending card would be lost (codex on PR 2190).
  if (payload.kind === "world-chat-production-music" || (payload.kind === "world-chat-production-create" && payload.plan.music !== undefined)) await store.ensureSchemaVersion(GUIDE_THEMES_SCHEMA_VERSION, "world-chat-music");
  // A music track's cards, and takes asked for a track, carry fields a build before the composer cannot read (codex on PR 2191).
  if (["world-chat-music-track-choose", "world-chat-music-track-edit", "world-chat-music-sequence-set"].includes(payload.kind)
    || (payload.kind === "world-chat-bench-generation" && payload.action.musicTrack !== undefined)) await store.ensureSchemaVersion(MUSIC_COMPOSER_SCHEMA_VERSION, "music-takes");
  // A copy that fits a size (issue 3354): a build before the field cannot read the card that asks for one.
  if (payload.kind === "world-chat-production-cut-export" && payload.action.fitsInMb !== undefined) await store.ensureSchemaVersion(SEND_COPY_SCHEMA_VERSION, "send-copy");
  // And a stretch of the cut (issue 3427): a build before the range scope cannot read the card. The whole cut or an episode raises nothing.
  if (payload.kind === "world-chat-production-cut-export" && payload.action.scope.kind === "range") await store.ensureSchemaVersion(CUT_RANGE_SCHEMA_VERSION, "cut-range");
  // A view that names its references (issue 3456): a build before the field cannot read the card. A view with none raises nothing.
  if (payload.kind === "world-chat-reference-generation" && payload.action.request.operation === "location-view" && payload.action.request.references !== undefined) await store.ensureSchemaVersion(VIEW_REFERENCES_SCHEMA_VERSION, "view-references");
  // And a look that names its references (issue 3464). A look with none raises nothing.
  if (payload.kind === "world-chat-reference-generation" && payload.action.request.operation === "character-looks" && payload.action.request.references !== undefined) await store.ensureSchemaVersion(LOOK_REFERENCES_SCHEMA_VERSION, "look-references");
  if ((payload.kind === "world-chat-production-scene-command" && payload.scenePlan) || ("dependencyPreview" in payload && payload.dependencyPreview)) {
    await store.ensureSchemaVersion(CHAT_SEQUENCING_SCHEMA_VERSION, "world-chat-sequencing");
    // A prepared payload under .history: ownership and order, never a world rescan (issue 2780).
    await store.derivedWrite(() => atomicWriteFile(preparationPath(store, authority, actionId), `${JSON.stringify(payload, null, 2)}\n`));
    return;
  }
  await atomicWriteFile(preparationPath(store, authority, actionId), `${JSON.stringify(payload, null, 2)}\n`);
}

async function readPreparation(store: WorldStore, authority: "bible" | "scene" | "world", intent: ConversationActionPrepareIntent): Promise<WorldChatPreparedAction | null> {
  const raw = await readFile(preparationPath(store, authority, intent.actionId), "utf8").catch(() => null);
  if (raw === null) return null;
  const parsed = authority === "bible"
    ? WorldChatBibleActionSchema.safeParse(JSON.parse(raw))
    : authority === "scene"
      ? WorldChatSceneActionSchema.safeParse(JSON.parse(raw))
      : WorldChatPreparedActionSchema.safeParse(JSON.parse(raw));
  return parsed.success && conversationActionDigest(parsed.data) === intent.payloadDigest ? parsed.data : null;
}

async function removePreparation(store: WorldStore, authority: "bible" | "scene" | "world", actionId: string): Promise<void> {
  await rm(preparationPath(store, authority, actionId), { force: true });
  if (authority === "world") await discardProductionTranscriptionQuote(store, actionId);
}

async function committedAction(store: WorldStore, actionId: string): Promise<{ commitId: string; toVersion?: number; source?: string } | null> {
  const record = (await readChanges(join(store.dir, "changes.jsonl"))).find(
    (line) => {
      const value = line as Record<string, unknown>;
      return value["requestId"] === actionId ||
        (typeof value["source"] === "string" && value["source"].endsWith(`:${actionId}`));
    },
  ) as (Record<string, unknown> & { toVersion?: number }) | undefined;
  return record && typeof record["commitId"] === "string"
    ? { commitId: record["commitId"], ...(typeof record["source"] === "string" ? { source: record["source"] } : {}), ...(record.toVersion !== undefined ? { toVersion: record.toVersion } : {}) }
    : null;
}

async function settledProposal(store: WorldStore, proposalId: string): Promise<{ id: string; summary: string } | null> {
  const record = (await readChanges(join(store.dir, "changes.jsonl"))).find(
    (line) => (line as Record<string, unknown>)["proposalId"] === proposalId,
  ) as Record<string, unknown> | undefined;
  if (!record) return null;
  return typeof record["commitId"] === "string"
    ? { id: record["commitId"], summary: "The proposal was accepted." }
    : record["settled"] === "already-live"
      ? { id: proposalId, summary: "The world already contained this proposal." }
      : null;
}

async function recordBoundProposalResolution(
  store: WorldStore,
  action: ConversationActionCard,
  outcome: "accepted" | "discarded",
  now: () => string,
): Promise<void> {
  const log = new WorldChatStore(conversationDir(store.dir, action.conversationId));
  if (!(await log.readMeta())) return;
  await log.append(
    {
      type: "proposal.resolved",
      proposalId: action.authority.id as ProposalId,
      outcome,
      candidateIds: action.targets.map((target) => target.id as CandidateId),
    },
    { at: now(), requestId: `conversation-action-proposal:${action.actionId}:${outcome}` },
  ).catch(() => {
    /* the proposal authority has already settled; conversation bookkeeping is best-effort */
  });
}

async function settleSaveAttempt(
  store: WorldStore,
  intent: ConversationActionPrepareIntent,
  proposalIds: readonly string[],
  now: () => string,
): Promise<void> {
  const log = new WorldChatStore(conversationDir(store.dir, intent.conversationId));
  if (!(await log.readMeta())) return;
  let open = false;
  for (const envelope of (await log.read()).events) {
    if (envelope.event.type === "save.intent-recorded" && envelope.event.requestId === intent.actionId) {
      open = true;
    }
    if (envelope.event.type === "save.settled" && envelope.event.requestId === intent.actionId) {
      open = false;
    }
  }
  if (!open) return;
  await log.append(
    { type: "save.settled", requestId: intent.actionId, proposalIds: [...proposalIds] as ProposalId[] },
    { at: now(), requestId: `conversation-action-save:${intent.actionId}` },
  );
}

async function conversationCandidates(store: WorldStore, action: ConversationActionCard): Promise<WorldChangeCandidate[]> {
  const log = new WorldChatStore(conversationDir(store.dir, action.conversationId));
  const meta = await log.readMeta();
  if (!meta) return [];
  return foldConversation(meta.id, meta.createdAt, (await log.read()).events).view.candidates.filter((candidate) =>
    action.targets.some((target) => target.id === candidate.id),
  );
}

async function editorRequestForAction(store: WorldStore, actionId: string) {
  return (await Promise.all(
    store.getBundle().productions.map(async (production) =>
      readEditorRequestByAction(store, production.meta.id, actionId).catch(() => null)),
  )).find((request) => request?.actionId === actionId) ?? null;
}

function savedStoryReviewObservations(action: Pick<ConversationActionCard, "productionId" | "baseObservations">) {
  return { baseObservations: action.baseObservations.filter(observation =>
    !((observation.requirement === "story" && [action.productionId, `${action.productionId}:overview`].includes(observation.target))
      || (observation.requirement === "chapters" && [action.productionId, `${action.productionId}::plan`].includes(observation.target)))) };
}

const STORY_PROPOSAL_KINDS: readonly string[] = ["world-chat-production-overview", "world-chat-production-prose-style", "world-chat-production-chapter"];
const SHEET_PROPOSAL_KINDS: readonly string[] = ["world-chat-sheet"];
const SHEET_PREFIXES = (["character", "location", "faction"] as const).map((kind) => `${sheetDir(kind)}/`);

/**
 * Sheet cards fence on the whole sheet collection, so when Arke offers several in one turn the
 * first approval moved every other card's read, and each was discarded as stale although nothing
 * it showed had changed (issue 3213). Their siblings are the turn's other sheet cards, and the
 * only writes they excuse are in the three sheet folders, as a story card's are in its production.
 */
function siblingScope(action: Pick<ConversationActionCard, "actionKind" | "productionId">) {
  if (STORY_PROPOSAL_KINDS.includes(action.actionKind)) return { kinds: STORY_PROPOSAL_KINDS, prefixes: [`productions/${action.productionId}/`] };
  if (SHEET_PROPOSAL_KINDS.includes(action.actionKind)) return { kinds: SHEET_PROPOSAL_KINDS, prefixes: SHEET_PREFIXES };
  return undefined;
}

/**
 * The reads a sheet card holds once its own turn's siblings are what moved the sheets read, or
 * undefined when they are not. The collection is fenced again rather than dropped, and the fence is
 * read before the change log: a write before it shows in the log and fails the sibling check, and
 * a write after it, even one queued ahead of this acceptance, fails the gate's precondition (codex
 * on PR 3222). Canon and every other read stay as they were prepared.
 */
async function siblingSheetObservations(store: WorldStore, action: ConversationActionCard) {
  const fence = sheetsFence(store.getBundle());
  if (!await siblingAccepted(store, action)) return undefined;
  return { baseObservations: action.baseObservations.map((observation) =>
    observation.requirement === "sheets" ? { ...observation, revisionOrDigest: fence } : observation) };
}

const SHEET_ID_TAKEN = "Another sheet now has this name.";

/**
 * Whether a sheet this proposal creates takes the id of another sheet. Ids are global across the
 * three folders, and a create allocates its id against the sheets there were when it was staged,
 * not its siblings: a character and a location of one name, offered in one turn, both become
 * `harbour` in different folders, so the gate's target check passes both. The collection read used
 * to refuse the second, and a relaxed one must too (codex on PR 3222).
 */
function sheetIdTaken(store: WorldStore, proposal: Proposal): boolean {
  // Lowercased as `uniqueSlug` compares them.
  const taken = new Map(store.getBundle().sheets.map((sheet) => [sheet.id.toLowerCase(), `${sheetDir(sheet.type)}/${sheet.id}.md`]));
  return proposal.targets.some((target) => {
    if (target.baseHash !== null || !SHEET_PREFIXES.some((prefix) => target.path.startsWith(prefix))) return false;
    const path = taken.get(target.path.slice(target.path.indexOf("/") + 1).replace(/\.md$/, "").toLowerCase());
    return path !== undefined && path !== target.path;
  });
}

/**
 * Whether another card of this card's own turn is what moved its collection reads: one was
 * accepted, and nothing but this turn's cards has touched the production, or the sheets, since. An
 * edit from anywhere else keeps the refusal, and an earlier one would have stopped the first
 * sibling too.
 */
async function siblingAccepted(store: WorldStore, action: ConversationActionCard): Promise<boolean> {
  const scope = siblingScope(action);
  if (!scope) return false;
  const log = new WorldChatStore(conversationDir(store.dir, action.conversationId));
  const meta = await log.readMeta();
  if (!meta) return false;
  const siblings = new Set(foldConversation(meta.id, meta.createdAt, (await log.read()).events).view.actions
    .filter((other) => other.actionId !== action.actionId && other.turnId === action.turnId && other.status === "completed" && scope.kinds.includes(other.actionKind))
    .map((other) => other.authority.id));
  if (siblings.size === 0) return false;
  const changes = (await readChanges(join(store.dir, "changes.jsonl"))) as Array<{ entity?: string; path?: string; proposalId?: string }>;
  const first = changes.findIndex((change) => change.proposalId !== undefined && siblings.has(change.proposalId));
  if (first < 0) return false;
  return changes.slice(first).every((change) => {
    const path = change.path ?? change.entity ?? "";
    return !scope.prefixes.some((prefix) => path.startsWith(prefix)) || (change.proposalId !== undefined && siblings.has(change.proposalId));
  });
}

/** Native review relaxes only collection context; cited cast and exact chapter reads still fence the write. */
export async function savedStoryProposalPrecondition(store: WorldStore, proposal: Proposal): Promise<WorldStatePrecondition | undefined> {
  if (!proposal.source.startsWith("world-chat-action:") || !["story-overview", "prose-style", "chapter-draft"].includes(proposal.kind)) return undefined;
  const owner = proposal.decision?.mode === "attended" ? proposal.decision.owner : undefined;
  if (owner?.kind !== "world-chat") return () => "The proposal's conversation cannot be verified.";
  const log = new WorldChatStore(conversationDir(store.dir, owner.conversationId));
  const meta = await log.readMeta();
  const card = meta && foldConversation(meta.id, meta.createdAt, (await log.read()).events).view.actions.find(action =>
    proposal.source === `world-chat-action:${action.actionId}` && action.authority.id === proposal.id);
  if (!card || card.status !== "pending") return () => "The proposal no longer has a pending conversation action.";
  return observationPrecondition(store, savedStoryReviewObservations(card));
}

function observationsCurrent(
  store: WorldStore,
  action: Pick<ConversationActionPrepareIntent, "baseObservations">,
  deps: WorldChatActionAdapterDeps = {},
): { ok: true } | { ok: false; reason: "stale"; detail: string } {
  for (const observation of action.baseObservations) {
    const current = currentWorldObservation(store, observation.requirement, observation.target, deps);
    if (!current) return { ok: false, reason: "stale", detail: `The ${observation.requirement} read can no longer be verified.` };
    if (
      !observation.complete ||
      current.target !== observation.target ||
      current.fence !== observation.revisionOrDigest
    ) return { ok: false, reason: "stale", detail: `The ${observation.requirement} changed after this action was prepared.` };
  }
  return { ok: true };
}

/**
 * The reads fenced on a scene's contents, which a card waiting on another scene card checks against
 * the scene its dependencies leave, not the one it read (ArkeStudio PR 3316's review): the scene
 * itself, and its shots, stage and boards since those reads gained fences of their own.
 */
const SCENE_SCOPED_READS: ReadonlySet<string> = new Set(["scenes", "shots", "stage", "boards"]);

/**
 * Those, and one scene's takes (issue 3380, SPEC-041 R-131): its share is the takes of the shots
 * the scene holds, so a shot that a card before it deletes takes its takes out of the read, and
 * the card after it would go stale on the change it waited for.
 */
function fencedOnScene(observation: Pick<ArkeReadObservation, "requirement" | "target">): boolean {
  return SCENE_SCOPED_READS.has(observation.requirement) || (observation.requirement === "takes" && isSceneTakesTarget(observation.target));
}

/** A dependent scene's future fence is validated at approval. Its original read was checked
 * before the turn completed; preparation must also survive partially completed dependencies. So
 * must a chained take card's (issue 3417): its takes hold their fence only once the cards before it land. */
function preparationObservations(payload: WorldChatPreparedAction, intent: ConversationActionPrepareIntent) {
  const dependent = (payload.kind === "world-chat-production-scene-command" && payload.scenePlan) || ("dependencyPreview" in payload && payload.dependencyPreview);
  const chained = intent.baseObservations.some(chainedTakesRead);
  const observed = dependent || chained
    ? { baseObservations: intent.baseObservations.filter(observation => !(dependent && fencedOnScene(observation)) && !chainedTakesRead(observation)) }
    : intent;
  // A media fence taken against the scenes the dependencies leave is checked at approval, as
  // their scene reads are.
  return withoutChainedSpineRead(payload, intent, observed, Boolean(dependent));
}

function approvalObservations(payload: WorldChatPreparedAction, action: Pick<ConversationActionPrepareIntent, "baseObservations" | "dependencies">) {
  // The catalog reads are checked at preparation. Once the card has sealed
  // its exact history or dialogue inputs, those replace the broad catalog fences.
  if ((payload.kind === "world-chat-production-timeline-operation" || payload.kind === "world-chat-production-timeline-transcribe")
      && payload.frozenHash.startsWith("timeline-v2:")) {
    return {baseObservations:action.baseObservations.filter(read => !["timeline", "artifacts", "scenes", "takes"].includes(read.requirement))};
  }
  const observed = payload.kind === "world-chat-production-scene-command" && payload.scenePlan ? { baseObservations: payload.scenePlan.expectedObservations } :
    "dependencyPreview" in payload && payload.dependencyPreview ? { baseObservations: payload.dependencyPreview.expectedObservations } : action;
  return withoutChainedSpineRead(payload, action, observed, false);
}

/**
 * A spine card that waits on other cards is fenced on the spine by its own base revision, not by
 * its spine read (issue 3103). The read was taken before the cards it waits on, so once they land
 * it no longer matches, and a card chained after a create could never be approved. The revision is
 * the exact fence on the spine itself, checked when the card is previewed and again when it applies.
 * The read's other rows, every shot and track it showed, keep their own fence (codex on PR 3129):
 * the spine authority checks only that a shot exists, so a shot rewritten after the card was
 * prepared would otherwise be pinned without anyone seeing the change.
 */
function withoutChainedSpineRead<T extends Pick<ConversationActionPrepareIntent, "baseObservations">>(
  payload: WorldChatPreparedAction,
  action: Pick<ConversationActionPrepareIntent, "dependencies">,
  observed: T,
  mediaLater: boolean,
): T | { baseObservations: T["baseObservations"] } {
  if (payload.kind !== "world-chat-audio-spine-command" || action.dependencies.length === 0) return observed;
  return { baseObservations: observed.baseObservations.filter(observation => observation.requirement !== "spine" ||
    (observation.target === spineMediaTarget(payload.action.productionId) && !mediaLater)) };
}

const spineMediaTarget = (productionId: string) => `${productionId}${SPINE_MEDIA_TARGET_SUFFIX}`;

/**
 * The fence a chained spine card keeps in place of its spine read: the shots and tracks that read
 * showed, as the cards it waits on leave them. A spine card changes neither, so only scene cards
 * before it can, and their dry run is the bundle it is taken against.
 */
function withSpineMediaFence(
  observations: ArkeReadObservation[],
  action: ModelWorldChatAction,
  group: Pick<TurnActionGroup, "dependencies" | "dependencyPreview">,
  bundle: WorldBundle,
): ArkeReadObservation[] {
  if (action.kind !== "audio-spine-command" || group.dependencies.length === 0) return observations;
  const projected = group.dependencyPreview?.beforeBundle ?? bundle;
  return [...observations, { requirement: "spine", target: spineMediaTarget(action.productionId), complete: true,
    revisionOrDigest: spineMediaFence(projected.productions.find((production) => production.meta.id === action.productionId), projected.artifacts) }];
}

/**
 * A take review's or a trim's takes reads, when it waits on take cards in its turn, fenced on the
 * takes those cards leave instead of the takes it read (issue 3417, SPEC-041 R-131).
 *
 * Arke read Midnight Kitchen's takes once and put up an accept card for each of its boards, the
 * person approving them in order. Each card cited the one read of the scene, and the first accept
 * changed the scene's choices, so all sixteen cards after it read "Needs a fresh review": a scene
 * of seventeen boards took seventeen turns. Chained with after, each is now checked against the
 * read as the cards before it change it, by the rules their approval applies. The read itself is
 * checked as Arke cited it when the turn is prepared (`worldActionObservations`). Only a review and
 * a trim are chained so: they show and change nothing but the choices and reviews this fence
 * covers, where a generation's quote is fixed from the takes it was prepared against.
 */
function withChainedTakesFence(observations: ArkeReadObservation[], action: ModelWorldChatAction, group: Pick<TurnActionGroup, "chainedTakes">): ArkeReadObservation[] {
  if (!group.chainedTakes || !TAKE_CARDS.has(action.kind)) return observations;
  const projected = group.chainedTakes.beforeBundle;
  return observations.map((observation) => {
    if (observation.requirement !== "takes") return observation;
    const target = chainedTakesTargetId(observation.target);
    const fence = chainedTakesFence(projected, target);
    return fence === null ? observation : { ...observation, target, revisionOrDigest: fence };
  });
}

const chainedTakesRead = (observation: Pick<ArkeReadObservation, "requirement" | "target">): boolean =>
  observation.requirement === "takes" && isChainedTakesTarget(observation.target);

const UNAPPLIED: ReadonlySet<ConversationActionCard["status"]> = new Set<ConversationActionCard["status"]>(["failed", "cancelled", "denied", "stale", "superseded"]);

/**
 * The world with the spine as the spine cards this card waits on will leave it (issue 3103).
 *
 * Arke pinned a scene's four shots as four set-anchor cards chained with after, each naming the
 * revision the one before it leaves. Only the first prepared: each was previewed against the live
 * spine, still at the earlier revision. Scene cards get a dry run carried in their payload; a
 * spine card needs none, because each card's base revision says exactly which spine it applies
 * to. The cards it waits on are read back from their own preparations and applied in turn order,
 * each only when its base revision is the spine's so far: one that has landed is already live and
 * is passed over by that same check. At approval every one has landed, so the live spine is the
 * one previewed here, and the preview matches.
 */
async function spineAfterDependencies(
  store: WorldStore,
  bundle: WorldBundle,
  card: Pick<ConversationActionPrepareIntent, "conversationId" | "dependencies">,
  productionId: string,
): Promise<WorldBundle> {
  if (card.dependencies.length === 0) return bundle;
  const log = new WorldChatStore(conversationDir(store.dir, card.conversationId));
  const meta = await log.readMeta();
  if (!meta) return bundle;
  const actions = foldConversation(meta.id, meta.createdAt, (await log.read()).events).view.actions;
  const byId = new Map(actions.map((action) => [action.actionId, action]));
  const waitedOn = new Set<string>();
  const visit = (id: string): void => {
    if (waitedOn.has(id)) return;
    waitedOn.add(id);
    for (const parent of byId.get(id)?.dependencies ?? []) visit(parent);
  };
  for (const id of card.dependencies) visit(id);
  const production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
  let spine = production?.spine ?? null;
  const before = spine;
  // Conversation order is turn order, and an after names only an earlier card.
  for (const action of actions) {
    if (!waitedOn.has(action.actionId) || action.actionKind !== "world-chat-audio-spine-command" || UNAPPLIED.has(action.status)) continue;
    const prepared = await readPreparation(store, "world", action);
    if (prepared?.kind !== "world-chat-audio-spine-command" || prepared.action.productionId !== productionId) continue;
    if (prepared.action.baseRevision !== (spine?.revision ?? null)) continue;
    try {
      spine = applySpineCommand(production, spine, prepared.action.command, store.now());
    } catch {
      // That card says why on its own; this one is previewed against the spine before it.
    }
  }
  return spine === before ? bundle
    : { ...bundle, productions: bundle.productions.map((production) => production.meta.id === productionId ? { ...production, spine } : production) };
}

/**
 * The world with the choices as the take cards a review or a trim waits on will leave them (issue
 * 3417), for the card's preview. A board's remake chained after the board shows the segment it
 * replaces, which the board's own accept selects, not the choice before either: shown the one
 * before, it would show something else the moment that accept landed, and go stale for it.
 *
 * As `spineAfterDependencies` does, the cards it waits on are read back from their preparations
 * and applied in turn order. One that has landed has none left, and its change is already live; at
 * approval every one has landed, so the preview is taken against the takes as they are.
 */
async function takesAfterDependencies(
  store: WorldStore,
  bundle: WorldBundle,
  card: Pick<ConversationActionPrepareIntent, "conversationId" | "dependencies">,
  payload: WorldChatPreparedAction,
): Promise<WorldBundle> {
  if (card.dependencies.length === 0 || !("action" in payload) || !TAKE_CARDS.has(payload.action.kind)) return bundle;
  const log = new WorldChatStore(conversationDir(store.dir, card.conversationId));
  const meta = await log.readMeta();
  if (!meta) return bundle;
  const actions = foldConversation(meta.id, meta.createdAt, (await log.read()).events).view.actions;
  const byId = new Map(actions.map((action) => [action.actionId, action]));
  const waitedOn = new Set<string>();
  const visit = (id: string): void => {
    if (waitedOn.has(id)) return;
    waitedOn.add(id);
    for (const parent of byId.get(id)?.dependencies ?? []) visit(parent);
  };
  for (const id of card.dependencies) visit(id);
  let projected = bundle;
  for (const action of actions) {
    if (!waitedOn.has(action.actionId) || UNAPPLIED.has(action.status)) continue;
    if (action.actionKind !== "world-chat-production-take-review" && action.actionKind !== "world-chat-production-take-trim") continue;
    const prepared = await readPreparation(store, "world", action);
    if (prepared?.kind === "world-chat-production-take-review" || prepared?.kind === "world-chat-production-take-trim") {
      projected = afterTakeCard(projected, prepared.action);
    }
  }
  return projected;
}

/**
 * Whether a chained review still shows what it showed, its take's history aside from the reviews
 * the cards it waits on have since written (Codex on PR 3435). A review card shows its take's
 * whole history, and a card before it in the chain can review the same take: a board's pass
 * rejected for two of its shots. That review is written when its own card is approved, at a time
 * no preview can know, so the history the second card showed gained a line and the card went
 * stale with its read still holding. The history may grow only by lines appended after those it
 * showed, each recorded by this conversation; the chained takes fence, checked first, has held
 * every review of the take to the changes of the cards it waits on. Everything else must match.
 */
function chainedReviewPreviewHolds(action: ConversationActionCard, shown: PreparedConversationActionAuthority["shown"]): boolean {
  if (action.actionKind !== "world-chat-production-take-review" || !action.baseObservations.some(chainedTakesRead)) return false;
  if (action.shown.body.family !== "take-review" || shown.body.family !== "take-review") return false;
  const showed = action.shown.body.reviewHistory?.length ?? 0, history = shown.body.reviewHistory ?? [];
  const reviewer = ` · world-chat:${action.conversationId}`;
  if (history.length <= showed || !history.slice(showed).every((line) => line.endsWith(reviewer))) return false;
  return conversationActionDigest({ ...shown, body: { ...shown.body, reviewHistory: history.slice(0, showed) } }) === action.previewDigest;
}

/**
 * A shot deletion its authority is bound to refuse is not offered (issue 3136).
 *
 * The turn's dry run has already refused it, which is where Arke hears why and can do something
 * about it. This is the same check where the card is bound, for a pin or an accepted take that
 * landed in between and for a card recovered after a restart, against what the cards it waits on
 * leave: the scenes their dry runs fixed, and the song after the spine cards among them, so
 * "unpin these shots, then delete them" is still two cards in one turn. Not asked at approval: a
 * blocker that arrives after the card was shown is the authority's to refuse, in its own words
 * on the failed card.
 */
async function refuseBlockedShotDeletion(store: WorldStore, intent: ConversationActionPrepareIntent, payload: WorldChatPreparedAction): Promise<void> {
  if (payload.kind !== "world-chat-production-scene-command") return;
  const commands = sceneActionCommands(payload.action);
  if (!commands.some(command => command.kind === "delete-shot")) return;
  const { productionId, sceneId } = payload.action;
  const bundle = await spineAfterDependencies(store, dependencyPreviewWorld(store.getBundle(), payload.dependencyPreview), intent, productionId);
  const scene = payload.scenePlan?.before ?? bundle.productions.find(production => production.meta.id === productionId)?.scenes.find(candidate => candidate.id === sceneId);
  if (!scene) return;
  const blockers = shotDeletionBlockers(bundle, productionId, scene, commands);
  if (blockers.length > 0) throw new ConversationActionPreparationError(describeRefusal(new SceneCommandRefused(blockers)) ?? blockers.join(" "));
}

function dependencyScenesCurrent(store: WorldStore, payload: WorldChatPreparedAction): string | null {
  if (!("dependencyPreview" in payload) || !payload.dependencyPreview) return null;
  for (const { productionId, scene } of payload.dependencyPreview.scenes) {
    const actual = store.getBundle().productions.find(p => p.meta.id === productionId)?.scenes.find(s => s.id === scene.id);
    if (!actual || !isDeepStrictEqual(actual, scene)) return "A dependency's actual scene result differs from this preview.";
  }
  return null;
}

function observationPrecondition(
  store: WorldStore,
  action: Pick<ConversationActionPrepareIntent, "baseObservations">,
  deps: WorldChatActionAdapterDeps = {},
): WorldStatePrecondition {
  return () => {
    const current = observationsCurrent(store, action, deps);
    return current.ok ? null : current.detail;
  };
}

function shownValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

/** A production's clip source as its card reads it (issue 3185): absent has always meant frames. */
function clipsWords(clipsFrom: "frames" | "references" | undefined): string {
  return clipsFrom === "references" ? "From references" : "From frames";
}

/**
 * A production's look as its card reads it (design turn 287): the preset, then the choices, then
 * the count of its own checks. The whole look is one row, because it is written whole.
 */
function lookWords(look: ProductionLook | null | undefined): string {
  if (!look || Object.keys(look).length === 0) return "None";
  const parts = [
    look.preset ? LOOK_PRESET_NAMES[look.preset] : undefined,
    [look.camera?.kind, look.camera?.strength, look.camera?.pushOnBeat ? "push in on a beat" : undefined].filter(Boolean).join(" "),
    look.light?.key ? `${look.light.key} key` : undefined,
    [look.lens?.length, look.lens?.focus].filter(Boolean).join(", "),
    look.performance?.style,
    look.checks && look.checks.length > 0 ? `${look.checks.length} own check${look.checks.length === 1 ? "" : "s"}` : undefined,
  ].filter((part): part is string => typeof part === "string" && part.length > 0);
  return parts.length > 0 ? parts.join(" · ") : "Words only";
}

function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  labels: Record<string, string> = {},
) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ label: labels[key] ?? key, before: clipped(shownValue(before[key])), after: clipped(shownValue(after[key])) }));
}

function requireExactOrder(current: readonly string[], proposed: readonly string[], label: string): void {
  if (
    proposed.length !== current.length ||
    new Set(proposed).size !== proposed.length ||
    proposed.some((id) => !current.includes(id))
  ) {
    throw new Error(`${label} order must contain every current id exactly once.`);
  }
  if (proposed.every((id, index) => id === current[index])) {
    throw new Error(`The ${label.toLowerCase()} are already in that order.`);
  }
}

function canonView(raw: string): { label: string; fields: Record<string, unknown> } {
  const doc = MarkdownFile.parse(raw);
  const entry = CanonEntrySchema.parse({ ...doc.data, body: doc.body.trim() });
  return {
    label: `${entry.id}: ${entry.title}`,
    fields: {
      type: entry.type,
      title: entry.title,
      status: entry.status,
      links: entry.links,
      retired: entry.retired ?? false,
      statement: entry.body,
    },
  };
}

function sheetView(raw: string): { label: string; fields: Record<string, unknown> } {
  const doc = MarkdownFile.parse(raw);
  const sheet = SheetSchema.parse({ ...doc.data, sections: doc.sections() });
  return {
    label: sheet.name,
    fields: {
      name: sheet.name,
      status: sheet.status,
      role: sheet.role,
      billing: sheet.billing,
      region: sheet.region,
      canonRules: sheet.canonRules,
      links: sheet.links,
      owner: sheet.production ?? "world",
      origin: sheet.origin,
      voice: sheet.voice,
      retired: sheet.retired ?? false,
      sections: sheet.sections,
    },
  };
}

function artDirectionFields(direction: {
  description: string;
  masterLook?: string;
  audio: unknown;
  failureModes: readonly string[];
  keyArtIntent?: unknown;
}): Record<string, unknown> {
  return {
    description: direction.description,
    masterLook: direction.masterLook,
    audio: direction.audio,
    failureModes: direction.failureModes,
    keyArtIntent: direction.keyArtIntent,
  };
}

function artDirectionView(raw: string): { label: string; fields: Record<string, unknown> } {
  const direction = ArtDirectionRecordSchema.parse(JSON.parse(raw));
  return { label: `Art direction v${direction.version}`, fields: artDirectionFields(direction) };
}

async function historyContent(store: WorldStore, path: string): Promise<string> {
  const raw = await readFile(join(store.dir, ...path.split("/")), "utf8").catch(() => null);
  if (raw === null) throw new Error(`No history snapshot exists at ${path}.`);
  return raw;
}

async function metadataProjection(
  store: WorldStore,
  intent: ConversationActionPrepareIntent,
  payload: WorldChatWorldMetadataAction,
): Promise<PreparedConversationActionAuthority> {
  const before = store.getBundle().meta;
  const next: Record<string, unknown> = { ...before };
  for (const [key, value] of Object.entries(payload.action.changes)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  const after = WorldMetaSchema.parse(next);
  const fields = diffFields(before, after, { name: "Name", logline: "Logline", tone: "Tone", genre: "Genre" });
  if (fields.length === 0) throw new Error("The world metadata already has those values.");
  const ripples = store.getBundle().artDirection.derived && deriveArtDirectionDescription(before) !== deriveArtDirectionDescription(after)
    ? [`The metadata-derived art direction changes to: ${deriveArtDirectionDescription(after)}`]
    : [];
  await writePreparation(store, "world", intent.actionId, payload);
  return {
    authority: { kind: "world-store", id: intent.actionId },
    authorityRevision: 0,
    shown: {
      title: fields.length === 1 ? `Change world ${fields[0]!.label.toLowerCase()}` : "Change world metadata",
      consequence: "Updates the world's authored metadata without changing its identity or folder.",
      affectedTargets: [...intent.targets],
      ripples,
      permissionReason: "authored-change",
      body: {
        family: "authored-diff",
        fields,
        conflicts: [],
        openChoices: [],
      },
    },
  };
}

async function retirementProjection(
  store: WorldStore,
  intent: ConversationActionPrepareIntent,
  payload: WorldChatCanonRetireAction | WorldChatSheetRetireAction,
): Promise<PreparedConversationActionAuthority> {
  const bundle = store.getBundle();
  const canon = payload.kind === "world-chat-canon-retire";
  const entity = canon
    ? bundle.canon.find((entry) => entry.id === payload.action.entryId)
    : bundle.sheets.find((sheet) => sheet.id === payload.action.sheetId && sheet.type === payload.action.sheetType);
  if (!entity) throw new Error("The entity to retire is not in this world.");
  const id = entity.id;
  const version = "version" in entity
    ? entity.version
    : Math.max(entity.introducedAt, entity.settledAt ?? 0, entity.amendedAt ?? 0);
  const alreadyRetired = entity.retired === true;
  const dependents = canon
    ? [
        ...bundle.canon.filter((entry) => entry.id !== id && entry.links.includes(id)).map((entry) => entry.id),
        ...bundle.sheets.filter((sheet) => sheet.canonRules.includes(id)).map((sheet) => sheet.id),
      ]
    : [
        ...bundle.canon.filter((entry) => entry.links.includes(id)).map((entry) => entry.id),
        ...bundle.sheets.filter((sheet) => sheet.id !== id && sheet.links.includes(id)).map((sheet) => sheet.id),
      ];
  const blockers = alreadyRetired ? [`${id} is already retired.`] : [];
  await writePreparation(store, "world", intent.actionId, payload);
  return {
    authority: { kind: "world-store", id: intent.actionId },
    authorityRevision: version,
    ...(blockers.length > 0 ? { approvalBlockedReason: blockers[0] } : {}),
    shown: {
      title: `Retire ${"title" in entity ? entity.title : entity.name}`,
      consequence: "Removes this entity from active authoring and retrieval without deleting its file, identity, citations, or history.",
      affectedTargets: [...intent.targets],
      ripples: dependents.length > 0 ? [`${dependents.length} linked record${dependents.length === 1 ? " keeps" : "s keep"} resolving this retired identity.`] : [],
      permissionReason: "destructive-change",
      body: {
        family: "destructive",
        removed: [`${id} from active pickers, retrieval, and future suggestions`],
        retained: ["The entity file and stable identity", "All version history", "Existing citations and links"],
        dependentChanges: dependents.length > 0 ? [`Linked records remain unchanged: ${dependents.join(", ")}`] : ["No linked records change"],
        blockers,
        undoAvailable: true,
      },
    },
  };
}

async function restoreProjection(
  store: WorldStore,
  intent: ConversationActionPrepareIntent,
  payload: WorldChatCanonRestoreAction | WorldChatSheetRestoreAction | WorldChatArtDirectionRestoreAction,
): Promise<PreparedConversationActionAuthority> {
  let label: string;
  let version: number;
  let ripples: string[];
  let before: Record<string, unknown>;
  let after: Record<string, unknown>;
  if (payload.kind === "world-chat-canon-restore") {
    const live = await readFile(join(store.dir, "canon", `${payload.action.entryId}.md`), "utf8");
    const snapshot = await historyContent(store, `.history/canon/${payload.action.entryId}/v${payload.action.version}.md`);
    const current = canonView(live);
    label = current.label;
    version = store.getBundle().meta.canonRevision;
    ripples = ["Canon advances to a new revision; linked records and future dispatches see the restored content."];
    before = current.fields;
    after = canonView(snapshot).fields;
  } else if (payload.kind === "world-chat-sheet-restore") {
    const path = `${sheetDir(payload.action.sheetType)}/${payload.action.sheetId}.md`;
    const live = await readFile(join(store.dir, ...path.split("/")), "utf8");
    const snapshot = await historyContent(store, `.history/${sheetDir(payload.action.sheetType)}/${payload.action.sheetId}/v${payload.action.version}.md`);
    const current = sheetView(live);
    label = current.label;
    version = store.getBundle().sheets.find((sheet) => sheet.id === payload.action.sheetId)!.version;
    ripples = ["Future uses see the restored sheet as a new version; accepted takes stay pinned to their recorded versions."];
    before = current.fields;
    after = sheetView(snapshot).fields;
  } else {
    const current = store.getBundle().artDirection;
    const historical = current.history.find((entry) => entry.version === payload.action.version);
    const snapshot = historical
      ? { label: `Art direction v${historical.version}`, fields: artDirectionFields(historical) }
      : artDirectionView(await historyContent(store, `.history/art-direction/v${payload.action.version}.json`));
    label = `Art direction v${current.version}`;
    version = current.version;
    ripples = ["Reference kits and future generations pick up the restored look; accepted assets remain pinned to their recorded versions."];
    before = artDirectionFields(current);
    after = snapshot.fields;
  }
  const fields = diffFields(before, after);
  await writePreparation(store, "world", intent.actionId, payload);
  return {
    authority: { kind: "world-store", id: intent.actionId },
    authorityRevision: version,
    shown: {
      title: `Restore ${label} from v${payload.action.version}`,
      consequence: "Restores the selected snapshot as a new version and retains every later version in history.",
      affectedTargets: [...intent.targets],
      ripples,
      permissionReason: "authored-change",
      body: {
        family: "authored-diff",
        fields: fields.length > 0 ? fields : [{ label: "Content", before: "Current", after: "Same in selected version" }],
        conflicts: [],
        openChoices: [],
      },
    },
  };
}

function semanticVoice(voice: { provider: string; model?: string; voiceId: string; label?: string }): string {
  return voice.label ?? `${voice.provider} · ${voice.model ?? "default"} · ${voice.voiceId}`;
}

async function sharedResourceProjection(
  store: WorldStore,
  intent: ConversationActionPrepareIntent,
  payload: WorldChatPreparedAction,
  deps: WorldChatActionAdapterDeps,
): Promise<PreparedConversationActionAuthority> {
  let authority: PreparedConversationActionAuthority["authority"];
  let authorityRevision = 0;
  let approvalBlockedReason: string | undefined;
  let shown: PreparedConversationActionAuthority["shown"];
  const dependency = "dependencyPreview" in payload ? payload.dependencyPreview : undefined;
  const bundle = await takesAfterDependencies(store, dependencyPreviewWorld(store.getBundle(), dependency), intent, payload);

  switch (payload.kind) {
    case "world-chat-artifact-import": {
      const folder = payload.action.source === "folder";
      if (folder && (payload.action.supersedes !== undefined || payload.action.allowLarge !== undefined)) {
        throw new Error("Replacement and large-file consent apply to a single selected artifact, not a folder import.");
      }
      if (payload.action.supersedes && !bundle.artifacts.some((artifact) => artifact.id === payload.action.supersedes)) {
        throw new Error("The artifact being replaced is no longer in this world.");
      }
      authority = { kind: "artifact-store", id: intent.actionId };
      if ((folder && !deps.pickFolder) || (!folder && !deps.pickFiles)) {
        approvalBlockedReason = "This import needs the desktop host's file picker.";
      }
      shown = {
        title: folder ? "Import an artifact folder" : "Import artifact files",
        consequence: payload.action.supersedes
          ? "Opens a host-owned picker after approval and files one immutable replacement linked to the artifact it supersedes."
          : "Opens a host-owned picker after approval and copies only the files selected there into this world.",
        affectedTargets: [...intent.targets],
        ripples: [
          ...(payload.action.productionId ? [`The imported artifacts belong to ${payload.action.productionId}.`] : []),
          ...(payload.action.allowLarge ? ["This approval includes the existing large-file storage consent."] : []),
        ],
        permissionReason: "host-file-access",
        body: {
          family: "host-action",
          action: folder ? "Choose one folder on this device" : "Choose files on this device",
          effect: "The model, card, and conversation receive artifact IDs only; host paths and file bytes remain inside the coordinator.",
        },
      };
      break;
    }
    case "world-chat-artifact-metadata": {
      const artifact = bundle.artifacts.find((candidate) => candidate.id === payload.action.change.artifactId);
      if (!artifact) throw new Error("That artifact is no longer in this world.");
      authority = { kind: "artifact-store", id: intent.actionId };
      const change = payload.action.change;
      const fields = change.operation === "add-links"
        ? [{ label: "Links", before: JSON.stringify(artifact.links), after: JSON.stringify([...new Set([...artifact.links, ...change.links])]) }]
        : [{ label: "Owner", before: artifact.production ?? "World", after: change.productionId ?? "World" }];
      shown = {
        title: change.operation === "add-links" ? "Link the artifact" : "Change artifact ownership",
        consequence: "Updates the artifact sidecar while keeping its immutable media and provenance unchanged.",
        affectedTargets: [...intent.targets],
        ripples: change.operation === "set-owner" ? ["Ownership changes where the artifact appears and what extraction may author."] : [],
        permissionReason: "authored-change",
        body: { family: "authored-diff", fields, conflicts: [], openChoices: [] },
      };
      break;
    }
    case "world-chat-artifact-extraction":
      authority = { kind: "extraction", id: intent.actionId };
      if (!bundle.artifacts.some((artifact) => artifact.id === payload.action.artifactId)) {
        throw new Error("That artifact is no longer in this world.");
      }
      if (!deps.extractArtifact) approvalBlockedReason = "Artifact extraction is unavailable in this authoring session.";
      shown = {
        title: "Extract grounded facts from the artifact",
        consequence: "Reads the filed document and offers only mechanically verified, quoted candidates for separate review.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "external-network-action",
        body: {
          family: "command",
          commands: [{ label: "Read and verify the filed artifact" }],
          expectedResult: "A pending extraction batch; no Canon or sheet change lands in this step.",
          undoAvailable: false,
        },
      };
      break;
    case "world-chat-artifact-extraction-stop":
      authority = { kind: "extraction", id: intent.actionId };
      if (!deps.stopExtraction) approvalBlockedReason = "No active extraction controller is available.";
      shown = {
        title: "Stop artifact extraction",
        consequence: "Stops the in-flight reading and leaves the filed artifact unchanged.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "external-network-action",
        body: {
          family: "command",
          commands: [{ label: "Stop reading" }],
          expectedResult: "The extraction stops without deleting the artifact.",
          undoAvailable: false,
        },
      };
      break;
    case "world-chat-artifact-extraction-review": {
      authority = { kind: "extraction", id: intent.actionId };
      const artifact = bundle.artifacts.find((candidate) => candidate.id === payload.action.artifactId);
      const candidate = artifact?.extraction?.pending.find((entry) => entry.hash === payload.action.candidateHash);
      if (!artifact || !candidate) throw new Error("That extraction candidate is no longer pending.");
      shown = {
        title: `${payload.action.decision === "accept" ? "Accept" : "Reject"} extracted ${candidate.kind}`,
        consequence: payload.action.decision === "accept"
          ? "Applies this one grounded candidate through the existing Canon or sheet proposal authority."
          : "Records this candidate as decided and writes no authored record.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "document",
          mediaId: candidate.hash,
          destination: candidate.kind === "canon" ? "World Canon" : `${artifact.production ?? "World"} ${candidate.kind} sheets`,
          currentSelection: null,
          reason: candidate.name,
        },
      };
      break;
    }
    case "world-chat-artifact-reference": {
      authority = { kind: "world-store", id: intent.actionId };
      const artifact = bundle.artifacts.find((candidate) => candidate.id === payload.action.artifactId);
      if (!artifact || (artifact.kind !== "image" && artifact.kind !== "board")) {
        throw new Error("That artifact cannot be used as an image reference.");
      }
      shown = {
        title: "Stage the artifact as a reference",
        consequence: "Points the named generation slot at the existing artifact without copying or changing it.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [{ label: `Stage ${artifact.id} for ${payload.action.key}` }],
          expectedResult: "The reference slot resolves to this artifact until it is cleared or replaced.",
          undoAvailable: true,
        },
      };
      break;
    }
    case "world-chat-artifact-inbox": {
      authority = { kind: "artifact-store", id: intent.actionId };
      const names = payload.action.files;
      // One file on a disk that folds case is one file whichever way it is spelled.
      if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) throw new ConversationActionPreparationError("Name each inbox file once.");
      const files: InboxFile[] = [];
      for (const name of names) {
        const file = await inboxFile(store.dir, name);
        if ("refused" in file) throw new ConversationActionPreparationError(file.refused);
        files.push(file);
      }
      shown = {
        title: files.length === 1 ? "File one inbox file" : `File ${files.length} inbox files`,
        consequence: "Copies the named files from this world's inbox folder onto the shelf as artifacts, and takes them out of the inbox.",
        affectedTargets: [...intent.targets],
        ripples: payload.action.productionId ? [`The filed artifacts belong to ${payload.action.productionId}.`] : [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          // Its size is on the card so that a file changed under the same name stales the card (the preview is compared at Approve).
          commands: files.map((file) => ({ label: file.name, detail: `${file.kind} · ${inboxSize(file.bytes)}` })),
          expectedResult: "Each becomes an artifact with an id of its own. A file the shelf already holds is not filed twice.",
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-reference-artifact-use": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const change = payload.action.change;
      const artifact = pickableArtifacts(bundle.artifacts).find((candidate) => candidate.id === payload.action.artifactId);
      if (!artifact || (artifact.kind !== "image" && artifact.kind !== "board")) {
        throw new ConversationActionPreparationError("That artifact is not a picture on this world's shelf.");
      }
      const sheet = bundle.sheets.find((candidate) => candidate.id === change.sheetId);
      if (!sheet) throw new ConversationActionPreparationError("That sheet is not in this world.");
      if ((change.operation === "location-view-candidate") !== (sheet.type === "location") || (change.operation !== "location-view-candidate" && sheet.type !== "character")) {
        throw new ConversationActionPreparationError(change.operation === "location-view-candidate"
          ? "A location view can only be added to a location." : "A main photo or character sheet can only be given to a character.");
      }
      if (!deps.importReference) approvalBlockedReason = "References cannot be changed in this host.";
      const what = { "main-photo": "main photo", "main-photo-candidate": "main photo candidate", "character-sheet": "character sheet", "location-view-candidate": "view candidate" }[change.operation];
      shown = {
        title: `Use a filed picture as ${sheet.name}'s ${what}`,
        consequence: change.operation.endsWith("candidate")
          ? "Copies the picture into the sheet's references as an unreviewed take; using it remains a separate action."
          : "Copies the picture into the sheet's references and accepts it there, as an imported picture is.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [{ label: `${sheet.name} · ${what}`, detail: artifact.file }],
          expectedResult: change.operation.endsWith("candidate")
            ? "The picture waits among the sheet's candidates. The artifact stays on the shelf as it was."
            : "The sheet's reference is this picture until another is chosen. The artifact stays on the shelf as it was.",
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-reference-import":
      authority = { kind: "host", id: intent.actionId };
      if (!deps.importReference) approvalBlockedReason = "This reference import needs the desktop host's image picker.";
      shown = {
        title: `Import ${payload.action.change.operation.replaceAll("-", " ")}`,
        consequence: "Opens a host-owned image picker after approval; no host path or image bytes enter the conversation.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "host-file-access",
        body: {
          family: "host-action",
          action: "Choose one image on this device",
          effect: payload.action.change.operation.endsWith("candidate")
            ? "The image lands as an unreviewed take; using it remains a separate action."
            : "The chosen image is imported through the existing reference authority.",
        },
      };
      break;
    case "world-chat-reference-result-use": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const selection = "selection" in payload.action.change
        ? payload.action.change.selection
        : { source: "take" as const, takeId: payload.action.change.takeId };
      const take = selection.source === "take"
        ? bundle.referenceTakes.find((candidate) => candidate.id === selection.takeId)
        : undefined;
      const candidate = selection.source === "candidate"
        ? bundle.referenceCandidates[payload.action.change.sheetId]?.[selection.candidateIndex - 1]
        : undefined;
      if (!take && !candidate) throw new Error("That reference result is no longer available.");
      if (selection.source === "candidate" && !deps.useReferenceCandidate) {
        approvalBlockedReason = "Raw reference candidate recovery is unavailable.";
      }
      const kit = bundle.referenceKits.find((candidate) => candidate.sheetId === payload.action.change.sheetId);
      const currentSelection = kit?.mainPhoto?.sourceTakeId ??
        kit?.compilations.find((compilation) => compilation.file === kit.designatedCompilation && compilation.accepted)?.source ??
        null;
      shown = {
        title: payload.action.change.operation.replaceAll("-", " "),
        consequence: "Uses one already-generated or imported result through the reference kit's existing review and history authority.",
        affectedTargets: [...intent.targets],
        ripples: ["Generation approval never selects this result; this card is the separate artistic decision."],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "image",
          mediaId: take?.id ?? `reference-candidate:${payload.action.change.sheetId}:${selection.source === "candidate" ? selection.candidateIndex : 0}`,
          destination: `${payload.action.change.sheetId} reference kit`,
          currentSelection: currentSelection === null ? null : String(currentSelection),
        },
      };
      break;
    }
    case "world-chat-reference-review": {
      authority = { kind: "take-review", id: intent.actionId };
      const take = bundle.referenceTakes.find((candidate) => candidate.id === payload.action.takeId);
      if (!take) throw new Error("That reference take is no longer available.");
      shown = {
        title: "Reject the reference take",
        consequence: "Appends the ordinary cited review decision and retains the take and its provenance.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "image",
          mediaId: take.id,
          destination: take.reference?.sheetId ?? "Reference review history",
          currentSelection: null,
          reason: payload.action.note ?? payload.action.field,
        },
      };
      break;
    }
    case "world-chat-reference-change": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const change = payload.action.change;
      const kit = await readKit(store, change.sheetId);
      if (!kit) throw new Error("That reference kit is no longer available.");
      let field: { label: string; before: string | null; after: string | null };
      let title: string;
      if (change.operation === "promote-look") {
        const look = kit.kit.looks?.find((candidate) => candidate.id === change.lookId);
        if (!look) throw new Error("That accepted look is no longer available.");
        field = { label: "Identity anchor", before: kit.kit.mainPhoto?.sourceTakeId ?? null, after: look.sourceTakeId ?? null };
        title = "Promote the character look";
      } else if (change.operation === "attach-look") {
        const look = kit.kit.looks?.find((candidate) => candidate.id === change.lookId);
        if (!look) throw new Error("That accepted look is no longer available.");
        field = {
          label: "Attached scope",
          before: look.attachedTo ? JSON.stringify(look.attachedTo) : null,
          after: change.scope ? JSON.stringify(change.scope) : null,
        };
        title = change.scope ? "Attach the character look" : "Detach the character look";
      } else {
        const compilation = kit.kit.compilations.find((candidate) =>
          candidate.accepted &&
          candidate.format === change.compilation.format &&
          candidate.compiledAt === change.compilation.compiledAt);
        if (!compilation) throw new Error("That accepted compilation is no longer available.");
        const current = kit.kit.compilations.find((candidate) => candidate.file === kit.kit.designatedCompilation);
        field = {
          label: "Designated compilation",
          before: current ? `${current.format} · ${current.compiledAt}` : null,
          after: `${compilation.format} · ${compilation.compiledAt}`,
        };
        title = "Designate the compilation";
      }
      shown = {
        title,
        consequence: "Updates the existing reference kit and retains prior takes, compilations, and review history.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: { family: "authored-diff", fields: [field], conflicts: [], openChoices: [] },
      };
      break;
    }
    case "world-chat-reference-tile-lock": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const kit = await readKit(store, payload.action.sheetId);
      const tile = kit?.kit.tiles.find((candidate) =>
        candidate.status === "generated" &&
        candidate.angle === payload.action.angle &&
        (payload.action.name === undefined || candidate.name === payload.action.name));
      if (!tile) throw new Error("That generated reference tile is no longer available.");
      shown = {
        title: `Lock the ${payload.action.angle} tile`,
        consequence: "Accepts this generated tile into the reference set and retains any superseded history.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "image",
          mediaId: tile.sourceTakeId ?? `tile:${payload.action.angle}:${payload.action.name ?? "unnamed"}`,
          destination: `${payload.action.sheetId} reference kit`,
          currentSelection: null,
        },
      };
      break;
    }
    case "world-chat-reference-compile": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const sheet = bundle.sheets.find((candidate) => candidate.id === payload.action.sheetId);
      const kit = await readKit(store, payload.action.sheetId);
      if (!sheet || !kit?.kit.tiles.some((tile) => tile.status === "locked")) {
        throw new Error("That sheet has no locked reference tiles to compile.");
      }
      authorityRevision = sheet.version;
      shown = {
        title: "Compile the reference grid",
        consequence: "Builds the deterministic local grid from locked tiles and records it in the existing kit.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "spend-and-compute",
        body: {
          family: "command",
          commands: [{ label: "Compile locked tiles" }],
          expectedResult: "A local accepted compilation; no provider is called and no money is spent.",
          undoAvailable: true,
        },
      };
      break;
    }
    case "world-chat-reference-style": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const kit = await readKit(store, payload.action.sheetId);
      shown = {
        title: payload.action.style === null ? "Clear the sheet style" : "Set the sheet style",
        consequence: "Changes only this sheet's rendering override; world Canon and accepted assets remain unchanged.",
        affectedTargets: [...intent.targets],
        ripples: ["Future reference generations for this sheet use the resulting style."],
        permissionReason: "authored-change",
        body: {
          family: "setting",
          setting: "Sheet rendering style",
          current: kit?.kit.styleOverride ?? null,
          proposed: payload.action.style,
          consequences: ["Existing accepted references remain pinned to their recorded provenance."],
        },
      };
      break;
    }
    case "world-chat-image-generation":
    case "world-chat-build-item-run":
    case "world-chat-reference-generation": {
      authority = { kind: "job-queue", id: intent.actionId };
      const quotes = payload.kind === "world-chat-build-item-run" ? deps.buildGenerationQuotes : deps.generationQuotes;
      if (!quotes) throw new Error("The coordinator cannot quote this generation.");
      const body = await quotes.prepare(payload.action, intent.actionId, intent.createdAt);
      if (body.quoteExpiresAt && Date.parse(body.quoteExpiresAt) <= Date.parse(store.now())) approvalBlockedReason = "This generation quote expired. Prepare a fresh card.";
      shown = {
        title: makeTitle(body.quantity, body.medium),
        consequence: payload.kind === "world-chat-build-item-run" ? "Retries this founding item under its existing installation decision." : "Approving queues the quoted generation inputs; results await separate selection.",
        affectedTargets: [...intent.targets], ripples: [body.output], permissionReason: "spend-and-compute", body,
      };
      break;
    }
    case "world-chat-reference-image-import": {
      authority = { kind: "host", id: intent.actionId };
      if (!deps.importReferenceImage) approvalBlockedReason = "Reference image import is unavailable in this host.";
      const target = payload.action.target;
      const label = target.surface === "world-image"
        ? "key art candidate"
        : target.surface === "master-look"
          ? "master look candidate"
          : `${target.key} staged reference`;
      shown = {
        title: `Import a ${label}`,
        consequence: "Opens the trusted host picker only after approval and copies one validated image into the world's pending reference area.",
        affectedTargets: [...intent.targets],
        ripples: ["Import does not accept a key-art or master-look candidate; selection remains a separate card."],
        permissionReason: "host-file-access",
        body: {
          family: "host-action",
          action: "Choose one image on this device",
          effect: "The selected path and bytes remain in the trusted host and never enter the model payload, card, or conversation log.",
        },
      };
      break;
    }
    case "world-chat-reference-world-image-result-use": {
      authority = { kind: "world-store", id: intent.actionId };
      if ((payload.action.candidateIndex === undefined) === (payload.action.benchTake === undefined)) throw new Error("Choose one pending candidate or one Bench take.");
      const bench = payload.action.benchTake ? await benchImageResult(store, payload.action.benchTake) : null;
      if (bench) { await store.ensureSchemaVersion(WORLD_RESULT_USE_SCHEMA_VERSION, "bench-image-result-use"); }
      else if (!bundle.keyArtCandidates[payload.action.candidateIndex! - 1]) {
        throw new Error("That key art candidate is no longer available.");
      }
      if (!deps.useWorldImage) approvalBlockedReason = "Key art selection is unavailable.";
      const keyArtPicture = bench?.mediaPath ?? bundle.keyArtCandidates[payload.action.candidateIndex! - 1];
      shown = {
        title: "Use as key art",
        consequence: "It becomes the world's picture. Any other previews are discarded.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "image",
          mediaId: payload.action.benchTake?.takeId ?? `world-image-candidate:${payload.action.candidateIndex}`,
          ...(keyArtPicture ? { mediaPath: keyArtPicture } : {}),
          ...(bundle.keyArt ? { currentMediaPath: bundle.keyArt } : {}),
          destination: "World key art",
          currentSelection: bundle.keyArt === null ? null : "Current key art",
        },
      };
      break;
    }
    case "world-chat-reference-master-look-result-use": {
      authority = { kind: "proposal-manager", id: intent.actionId };
      if ((payload.action.candidateIndex === undefined) === (payload.action.benchTake === undefined)) throw new Error("Choose one pending candidate or one Bench take.");
      const bench = payload.action.benchTake ? await benchImageResult(store, payload.action.benchTake) : null;
      if (bench) { await store.ensureSchemaVersion(WORLD_RESULT_USE_SCHEMA_VERSION, "bench-image-result-use"); }
      else if (!bundle.masterLookCandidates[payload.action.candidateIndex! - 1]) {
        throw new Error("That master look candidate is no longer available.");
      }
      if (!deps.useMasterLook) approvalBlockedReason = "Master look selection is unavailable.";
      const masterLookPicture = bench?.mediaPath ?? bundle.masterLookCandidates[payload.action.candidateIndex! - 1];
      shown = {
        title: "Use as master look",
        consequence: "New pictures follow this look. The old look stays in its history.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "image",
          mediaId: payload.action.benchTake?.takeId ?? `master-look-candidate:${payload.action.candidateIndex}`,
          ...(masterLookPicture ? { mediaPath: masterLookPicture } : {}),
          ...(bundle.artDirection.masterLook ? { currentMediaPath: bundle.artDirection.masterLook } : {}),
          destination: "World master look",
          currentSelection: bundle.artDirection.masterLook ? "Current master look" : null,
        },
      };
      break;
    }
    case "world-chat-reference-image-discard": {
      authority = { kind: "world-store", id: intent.actionId };
      if (!deps.discardReferenceImage) approvalBlockedReason = "Reference image removal is unavailable.";
      const target = payload.action.target;
      const available = target.surface === "world-image"
        ? bundle.keyArtCandidates.length > 0
        : target.surface === "master-look"
          ? bundle.masterLookCandidates.length > 0
          : bundle.stagedReferences[target.key] !== undefined;
      if (!available) throw new Error("That pending reference image is no longer available.");
      const label = target.surface === "world-image"
        ? "pending key art candidates"
        : target.surface === "master-look"
          ? "pending master look candidates"
          : `${target.key} staged reference`;
      shown = {
        title: `Discard ${label}`,
        consequence: "Removes only the pending or staged image; accepted key art, look history, and generated takes remain unchanged.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "destructive-change",
        body: {
          family: "destructive",
          removed: [label],
          retained: ["Accepted reference assets", "Reference and art-direction history"],
          dependentChanges: [],
          blockers: [],
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-voice-assignment": {
      authority = { kind: "voice", id: intent.actionId };
      const sheet = bundle.sheets.find((candidate) =>
        candidate.id === payload.action.sheetId && candidate.type === payload.action.sheetType);
      if (!sheet) throw new Error("That sheet is no longer available.");
      authorityRevision = sheet.version;
      if (payload.action.voice && !deps.voiceAvailable) {
        approvalBlockedReason = "The current voice catalogue cannot validate this assignment.";
      }
      shown = {
        title: payload.action.voice ? "Assign the voice" : "Remove the voice",
        consequence: "Versions the character sheet through the existing voice-assignment authority and preserves its ripple history.",
        affectedTargets: [...intent.targets],
        ripples: ["Future dialogue generation uses the resulting assignment; existing takes stay pinned."],
        permissionReason: "authored-change",
        body: {
          family: "setting",
          setting: "Character voice",
          current: sheet.voice ? semanticVoice(sheet.voice) : null,
          proposed: payload.action.voice ? semanticVoice(payload.action.voice) : null,
          consequences: ["Existing generated dialogue is not replaced."],
        },
      };
      break;
    }
    case "world-chat-prop-authoring": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const change = payload.action.change;
      const existing = "propId" in change ? bundle.props.find(prop => prop.id === change.propId) : undefined;
      if ("propId" in change && !existing) throw new Error("The prop is no longer available.");
      if ((change.operation === "create" || change.operation === "rename") &&
        !checkPropName(change.name, bundle.props.filter(prop => prop.id !== existing?.id), bundle.sheets).ok) throw new Error("The prop name is already in use.");
      if (change.operation === "rename-state" && !existing?.states.some(state => state.id === change.stateId)) throw new Error("The state is no longer available.");
      if (change.operation === "create" && new Set(change.states.map(name => name.toLowerCase())).size !== change.states.length) throw new Error("State names must be distinct.");
      if ((change.operation === "add-state" || change.operation === "rename-state") && existing?.states.some(state =>
        (change.operation !== "rename-state" || state.id !== change.stateId) && state.name.toLowerCase() === change.name.toLowerCase())) throw new Error("That state name already exists.");
      shown = {
        title: change.operation === "create" ? "Create a prop and its states" : "Change a prop",
        consequence: "Saves the displayed prop and state names through the prop domain. References are approved separately.",
        affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change",
        body: { family: "command", commands: [
          { label: change.operation, detail: change.name },
          ...(change.operation === "rename-state" ? [{ label: "Current state", detail: existing!.states.find(state => state.id === change.stateId)!.name }] : []),
          ...(existing ? [{ label: "Current prop", detail: existing.name + " · " + existing.states.map(state => state.name).join(", ") }] : []),
          ...(change.operation === "create" ? change.states.map(name => ({ label: "State", detail: name })) : []),
        ], expectedResult: "The exact names shown are saved with stable prop and state identities.", undoAvailable: false },
      };
      break;
    }
    case "world-chat-prop-reference": {
      authority = { kind: "reference-kit", id: intent.actionId };
      const prop = bundle.props.find(prop => prop.id === payload.action.propId);
      const state = prop?.states.find(state => state.id === payload.action.stateId);
      const artifact = pickableArtifacts(bundle.artifacts).find(artifact => artifact.id === payload.action.artifactId);
      if (!prop || !state || !artifact || !["image", "board"].includes(artifact.kind)) throw new Error("The prop, state, or image artifact is unavailable.");
      if (state.reference && !payload.action.replace) throw new Error("This state already has a reference; propose an explicit replacement.");
      const path = `artifacts/${artifact.file}`;
      const [image] = await readContainedImageReferences(store.dir, [path]);
      if (artifactShortHash(image!.data) !== artifact.hash) throw new Error("The artifact image changed.");
      shown = {
        title: payload.action.replace ? "Replace the prop state reference" : "Use this prop state reference",
        consequence: "Links the retained artifact and accepts an immutable reference for this exact state.",
        affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change",
        body: { family: "take-review", mediaKind: "image", mediaId: artifact.id, mediaPath: path,
          destination: prop.name + " · " + state.name, currentSelection: state.reference?.id ?? null },
      };
      break;
    }
    case "world-chat-voice-audition":
      authority = { kind: "voice", id: intent.actionId };
      shown = {
        title: "Generate a voice audition",
        consequence: "Describes a privacy-sensitive audio preview only; a coordinator-owned route and quote are required before it can run.",
        affectedTargets: [...intent.targets],
        ripples: ["The audition does not assign the voice. Assignment remains a separate typed action."],
        permissionReason: "privacy-sensitive",
        body: {
          family: "generation",
          medium: "audio",
          purpose: `Audition ${semanticVoice(payload.action.voice)}`,
          prompt: payload.action.text ?? "Use the character's coordinator-selected audition line.",
          references: [],
          provider: payload.action.voice.provider,
          model: payload.action.voice.model,
          quantity: 1,
          output: "Transient voice audition",
          cost: "Pending durable quote",
        },
      };
      break;
    case "world-chat-voice-clone":
      authority = { kind: "voice", id: intent.actionId };
      if (!deps.pickFiles) approvalBlockedReason = "Voice cloning needs the desktop host's recording picker.";
      shown = {
        title: `Clone the voice “${payload.action.name}”`,
        consequence: "A voice recording is biometric-like identity data. Approve only with the recorded speaker's informed consent; the recording is copied into this world and may be sent to the selected voice provider when used.",
        affectedTargets: [...intent.targets],
        ripples: payload.action.sheetId ? [`The clone records ${payload.action.sheetId} as provenance, not ownership.`] : [],
        permissionReason: "privacy-sensitive",
        body: {
          family: "host-action",
          action: "Choose the consented speaker recording after approval",
          effect: "The required host gesture keeps its path and bytes out of the model, card, and conversation log; cancelling creates no voice.",
        },
      };
      break;
    case "world-chat-voice-clip-review": {
      authority = { kind: "take-review", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const take = production?.takes.find((candidate) => candidate.id === payload.action.takeId);
      if (!production || !take || take.kind !== "voice") {
        throw new Error("That voice clip is no longer available for review.");
      }
      if (production.reviews.some((review) => review.takeId === take.id)) {
        throw new Error("That voice clip has already been reviewed.");
      }
      shown = {
        title: `${payload.action.review.decision === "accept" ? "Accept" : "Reject"} the voice clip`,
        consequence: payload.action.review.decision === "accept"
          ? "Records the review and selects this immutable voice take for the named shot in one commit."
          : "Appends the cited rejection while leaving the current shot selection unchanged.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind: "audio",
          mediaId: take.id,
          destination: payload.action.review.shotId ?? production.meta.id,
          currentSelection: payload.action.review.shotId
            ? production.selections[payload.action.review.shotId]?.acceptedTakeId ?? null
            : null,
          ...(payload.action.review.decision === "reject"
            ? { reason: `${payload.action.review.citation.sheet} · ${payload.action.review.citation.field}${payload.action.review.citation.note ? ` · ${payload.action.review.citation.note}` : ""}` }
            : {}),
        },
      };
      break;
    }
    case "world-chat-world-archive": {
      authority = { kind: "world-store", id: intent.actionId };
      const inFlight = deps.inFlightWorldJobs?.() ?? 0;
      const blockers = inFlight > 0 ? [`${inFlight} world job${inFlight === 1 ? " is" : "s are"} still running.`] : [];
      if (!deps.archiveWorld) approvalBlockedReason = "World archiving is unavailable in this host.";
      else if (blockers[0]) approvalBlockedReason = blockers[0];
      shown = {
        title: `Archive ${bundle.meta.name}`,
        consequence: "Moves the whole world out of the active library. Its files, identities, conversations, and history are retained.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "world-administration",
        body: {
          family: "destructive",
          removed: ["The world from the active library"],
          retained: ["All world files", "Version history", "Conversation cards and receipts"],
          dependentChanges: ["No creative record is deleted or rewritten."],
          blockers,
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-world-export":
      authority = { kind: "export", id: intent.actionId };
      if (!deps.exportWorld) approvalBlockedReason = "World export is unavailable in this host.";
      shown = {
        title: `Export ${bundle.meta.name}`,
        consequence: "Copies a portable world with authored history while excluding caches, locks, staging, and private conversation working files.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "export",
        body: {
          family: "host-action",
          action: "Create a portable world export",
          effect: "The destination is chosen by the trusted host and is never written into the model payload, card, or conversation log.",
        },
      };
      break;
    case "world-chat-production-create": {
      authority = { kind: "production-store", id: intent.actionId };
      const plan = payload.plan;
      shown = {
        title: `Create ${plan.production.title}`,
        consequence: "Creates the fixed production identity and every shown initial record atomically, without replanning after approval.",
        affectedTargets: [...intent.targets],
        ripples: [
          plan.series.operation === "none"
            ? "No Series record changes."
            : plan.series.operation === "create"
              ? `Creates Series ${plan.series.record.title} with this production as its first season.`
              : `Adds this production to Series ${plan.series.record.title}.`,
        ],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [
            { label: `Create production ${plan.production.id}`, detail: `${plan.production.title} · ${productionShape(plan.production).medium}` },
            {
              label: "Initial season",
              detail: plan.initialSeason === null ? "None" : "Initial season",
            },
            // What an audio drama is created holding (SPEC-057 D-2): the default plan, written
            // verbatim by the authority, so what is approved is what is written (codex on PR 1866).
            ...(productionShape(plan.production).isAudioDrama ? [{
              label: "Audio drama plan",
              detail: `${DEFAULT_AUDIO_DRAMA_PLAN.episodes} episodes, about ${DEFAULT_AUDIO_DRAMA_PLAN.minutes} minutes each · narrator, pilot and secrets not yet decided`,
            }] : []),
            // What a music production is created holding (SPEC-060 R-3, R-4): an empty album, and a
            // soundtrack the production it is for.
            ...(plan.music !== undefined ? [{
              label: "Album",
              detail: `${productionShape(plan.production).displayLabel}${plan.music.for !== undefined ? ` · for ${bundle.productions.find((candidate) => candidate.meta.id === plan.music!.for)?.meta.title ?? plan.music.for}` : ""} · no tracks yet`,
            }] : []),
            {
              label: "Series consequence",
              detail: plan.series.operation === "none"
                ? "None"
                : `${plan.series.operation}: ${plan.series.record.title}`,
            },
          ],
          expectedResult: `Production ${plan.production.id} exists with exactly the shown metadata${plan.initialSeason ? ", initial season" : ""}${productionShape(plan.production).isAudioDrama ? ", audio drama plan" : ""}${plan.series.operation === "none" ? "" : ", and Series consequence"}.`,
          undoAvailable: true,
        },
      };
      break;
    }
    case "world-chat-production-metadata": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      validateProductionMetadataChanges(production, payload.action.changes);
      const currentSeries = bundle.series.find((series) => series.seasons.includes(production.meta.id))?.id ?? null;
      const currentShape = productionShape(production.meta);
      const before = {
        title: production.meta.title,
        medium: currentShape.medium,
        productionKind: currentShape.kind,
        seriesId: currentSeries,
        status: production.meta.status,
        aspect: production.meta.aspect ?? null,
        frameRate: productionFrameRate(production.meta),
        clipsFrom: clipsWords(production.meta.clipsFrom),
        look: lookWords(production.meta.look),
      };
      const after = { ...before, ...payload.action.changes,
        ...(payload.action.changes.clipsFrom !== undefined ? { clipsFrom: clipsWords(payload.action.changes.clipsFrom) } : {}),
        ...(payload.action.changes.look !== undefined ? { look: lookWords(payload.action.changes.look) } : {}) };
      if (
        payload.action.changes.seriesId !== undefined &&
        payload.action.changes.seriesId !== null &&
        !bundle.series.some((series) => series.id === payload.action.changes.seriesId)
      ) throw new Error("That Series is no longer in this world.");
      const fields = diffFields(before, after, {
        title: "Title",
        medium: "Medium",
        productionKind: "Kind",
        seriesId: "Series",
        status: "Status",
        aspect: "Aspect",
        frameRate: "Frame rate",
        clipsFrom: "Clips",
        look: "Look",
      });
      // A look rewritten with the same choices but other words, cutting or own checks reads alike in
      // a row: still a change, and the card must say so whatever else it changes (codex on PR 3302).
      if (payload.action.changes.look !== undefined && !fields.some((field) => field.label === "Look")
        && JSON.stringify(payload.action.changes.look ?? null) !== JSON.stringify(production.meta.look ?? null)) {
        fields.push({ label: "Look", before: lookWords(production.meta.look), after: `${lookWords(payload.action.changes.look)} · details changed` });
      }
      if (fields.length === 0) throw new Error("The production metadata already has those values.");
      shown = {
        title: `Change ${production.meta.title} metadata`,
        consequence: "Updates the world-owned production record and, when requested, its Series membership in one commit.",
        affectedTargets: [...intent.targets],
        ripples: [
          ...(payload.action.changes.frameRate !== undefined ? ["Future frame-based work uses the new production frame rate."] : []),
          ...(payload.action.changes.seriesId !== undefined ? ["Series season membership changes atomically with production metadata."] : []),
        ],
        permissionReason: "authored-change",
        body: { family: "authored-diff", fields, conflicts: [], openChoices: [] },
      };
      break;
    }
    case "world-chat-music-track-choose":
    case "world-chat-music-track-edit":
    case "world-chat-music-sequence-set": {
      authority = { kind: "production-store", id: intent.actionId };
      const record = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId)?.music;
      if (!record) throw new Error("That music production is no longer in this world.");
      // The album as the card read it (codex on PR 2191): a newer edit is never written over.
      if (musicRecordFence(record) !== payload.action.baseHash) throw new Error("The album changed since it was read. Read get_production again.");
      const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
      if (payload.kind === "world-chat-music-sequence-set") {
        const joins = payload.action.joins.map((join) => `${musicTrackTitle(store, payload.action.productionId, join.trackId)}: ${join.next === null ? "back to back" : "gapMs" in join.next ? `${join.next.gapMs / 1000} s gap` : `${join.next.crossfadeMs / 1000} s crossfade`}`);
        shown = {
          title: "Set the album's sequence",
          consequence: "Changes what comes between the tracks and the album's loudness target; the takes are unchanged.",
          affectedTargets: [...intent.targets],
          ripples: ["Play all and the next export render the new sequence."],
          permissionReason: "authored-change",
          body: { family: "command", commands: [{ label: `Loudness ${payload.action.loudness} LUFS` }, ...joins.map((label) => ({ label: label.slice(0, 200) }))], expectedResult: "The album plays with these joins.", undoAvailable: false },
        };
        break;
      }
      const track = record.tracks.find((candidate) => candidate.id === payload.action.trackId);
      if (!track) throw new Error("That track is no longer on the album.");
      if (payload.kind === "world-chat-music-track-choose") {
        if (record.session !== payload.action.sessionId) throw new Error("That take is not this album's.");
        shown = {
          title: `Choose a take for ${track.title}`.slice(0, 200),
          consequence: "Keeps the take on the world's shelf if it is not already, and makes it the track. Its trim is clipped to the take; its sections stay.",
          affectedTargets: [...intent.targets],
          ripples: ["The take it replaces stays on the shelf."],
          permissionReason: "authored-change",
          body: { family: "command", commands: [{ label: `Take ${payload.action.takeId}` }], expectedResult: `${track.title} plays the chosen take.`.slice(0, 200), undoAvailable: false },
        };
        break;
      }
      const edit = payload.action;
      shown = {
        title: `Edit ${track.title}`.slice(0, 200),
        consequence: "Sets the track's trim, fades and sections; the take itself is never changed.",
        affectedTargets: [...intent.targets],
        ripples: ["Play all and the next export render the edit."],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [
            { label: edit.trim === null ? "Plays the whole take" : `Trim ${clock(edit.trim.startMs)} – ${clock(edit.trim.endMs)}` },
            { label: `Fade in ${edit.fadeInMs / 1000} s · fade out ${edit.fadeOutMs / 1000} s` },
            ...edit.sections.map((section) => ({ label: `${section.label.slice(0, 100)} at ${clock(section.atMs)}` })),
          ],
          expectedResult: `${track.title} is saved with this edit.`.slice(0, 200),
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-production-model": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const current = production.meta.models?.[payload.action.capability] ?? null;
      if (current === payload.action.modelId) throw new Error("That model assignment is already set.");
      shown = {
        title: `${payload.action.modelId === null ? "Clear" : "Set"} the ${payload.action.capability} model`,
        consequence: "Changes where this production routes future work for one capability.",
        affectedTargets: [...intent.targets],
        ripples: ["Accepted work remains pinned to the model and provenance it already recorded."],
        permissionReason: "authored-change",
        body: {
          family: "setting",
          setting: `${payload.action.capability} model`,
          current,
          proposed: payload.action.modelId,
          consequences: ["World-wide routing defaults are unchanged."],
        },
      };
      break;
    }
    case "world-chat-chapter-review": {
      authority = { kind: "production-store", id: intent.actionId };
      const chapter = bundle.productions.find(p => p.meta.id === payload.action.productionId)?.chapters.find(c => c.id === payload.action.chapterId && !c.retired);
      if (!chapter) throw new Error("The chapter is no longer available.");
      shown = { title: `Review ${chapter.title}`, consequence: "Uses configured script, AI tells and visual specialists: the saved chapter goes to the script and AI tells reviewers in one model call each. Selected images may be sent to the permitted image-inspection provider. Saves advisory findings; changes no prose or media.",
        affectedTargets: [...intent.targets], ripples: [], permissionReason: "external-network-action",
        body: { family: "command", commands: [{ label: "Review saved chapter and selected pictures" }], expectedResult: "Evidence-backed findings and an AI tells count in Chapter review; audio delivery is not listened to.", undoAvailable: false } };
      break;
    }
    case "world-chat-production-voice-pins": {
      // Who speaks a chapter's lines (issue 3233): each correction as the speaker menu writes it.
      authority = { kind: "extraction", id: intent.actionId };
      const { productionId, chapterId, pins } = payload.action;
      const chapter = bundle.productions.find(p => p.meta.id === productionId)?.chapters.find(c => (c.id === chapterId || c.file === chapterId) && !c.retired);
      if (!chapter) throw new Error("The chapter is no longer available.");
      if (!deps.setVoicePins) approvalBlockedReason = "Corrections to the cast are unavailable in this session.";
      shown = { title: `Set who speaks ${pins.length} line${pins.length === 1 ? "" : "s"} in ${chapter.title}`.slice(0, 200),
        consequence: "Corrects who speaks each line beside the chapter's cast, in order. The prose is unchanged; the first correction refused stops the rest.",
        affectedTargets: [...intent.targets], ripples: ["Takes made for the old speaker go stale."], permissionReason: "authored-change",
        body: { family: "command", commands: pins.map((pin) => ({ label: `${pin.narration === true ? "Narration" : pin.speaker}: ${pin.quote}`.slice(0, 200), detail: `Paragraph ${pin.paragraph + 1}` })),
          expectedResult: "Each line is read by the speaker named here.", undoAvailable: false } };
      break;
    }
    case "world-chat-production-music": {
      // The album page's own commands (SPEC-060 R-19), checked against the album as it is now.
      authority = { kind: "production-store", id: intent.actionId };
      const card = musicAlbumCard(bundle, payload);
      shown = { title: card.title, consequence: card.consequence, affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change", body: card.body };
      break;
    }
    case "world-chat-production-episode-order":
    case "world-chat-production-chapter-order":
    case "world-chat-production-scene-order": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const label = payload.kind === "world-chat-production-episode-order"
        ? "Episodes"
        : payload.kind === "world-chat-production-chapter-order"
          ? "Chapters"
          : "Scenes";
      const current = payload.kind === "world-chat-production-episode-order"
        ? [...production.episodes].sort((a, b) => a.order - b.order).map((episode) => episode.id)
        : payload.kind === "world-chat-production-chapter-order"
          ? [...production.chapters].sort((a, b) => a.order - b.order).map((chapter) => chapter.id)
          : sortScenes(production.scenes).map((scene) => scene.id);
      requireExactOrder(current, payload.action.orderedIds, label);
      shown = {
        title: `Reorder ${label.toLowerCase()}`,
        consequence: `Reorders the ${label.toLowerCase()} shown below.`,
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: payload.action.orderedIds.map((id, index) => ({ label: clipped(`${index + 1}. ${intent.targets.find(target => target.id === id)?.label ?? id}`, 200) ?? id })),
          expectedResult: `${label} appear in exactly this order.`,
          undoAvailable: true,
        },
      };
      break;
    }
    case "world-chat-production-scene-delete": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      if (!production || !scene) throw new Error("That scene is no longer in this production.");
      const blockers = sceneDeleteBlockers(production, scene);
      approvalBlockedReason = blockers[0];
      shown = {
        title: `Delete ${scene.title}`,
        consequence: "Deletes the scene through the existing blocker-aware operation and retains its version history.",
        affectedTargets: [...intent.targets],
        ripples: ["Episode membership and shot selections owned by this scene are repaired in the same commit."],
        permissionReason: "destructive-change",
        body: {
          family: "destructive",
          removed: [`Scene ${scene.id} from the production`],
          retained: ["Scene version history", "Takes, reviews, and immutable spend history"],
          dependentChanges: ["Episode membership and scene-owned shot selections are removed atomically."],
          blockers,
          undoAvailable: true,
        },
      };
      authorityRevision = scene.version;
      break;
    }
    case "world-chat-production-scene-restore": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      const stem = production?.sceneFiles[payload.action.sceneId];
      if (!production || !scene || !stem) throw new Error("That scene is no longer in this production.");
      const snapshot = SceneRecordSchema.parse(JSON.parse(await historyContent(
        store,
        `.history/productions/${production.meta.id}/scenes/${stem}/v${payload.action.version}.json`,
      )));
      const fields = diffFields(scene, snapshot);
      shown = {
        title: `Restore ${scene.title} from v${payload.action.version}`,
        consequence: "Restores the complete historical scene as a new version without deleting later history.",
        affectedTargets: [...intent.targets],
        ripples: ["Script, shot, inherited-context, and Stage data in that snapshot return together."],
        permissionReason: "authored-change",
        body: {
          family: "authored-diff",
          fields: fields.length > 0 ? fields : [{ label: "Scene", before: "Current", after: "Same in selected version" }],
          conflicts: [],
          openChoices: [],
        },
      };
      authorityRevision = scene.version;
      break;
    }
    case "world-chat-production-style": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      if ((production.meta.styleOverride ?? null) === payload.action.style) {
        throw new Error("The production style already has that value.");
      }
      shown = {
        title: payload.action.style === null ? "Clear the production style" : "Set the production style",
        consequence: "Updates the production's scoped style through its world-owned production metadata authority.",
        affectedTargets: [...intent.targets],
        // A shot's prompt never has the style pasted in (SPEC-012 R-14, issue 942): Arke reads it
        // when it writes the prompt. "Future generations inherit this style" promised a music
        // video's frames a look they were then drawn without (issue 3188).
        ripples: productionShape(production.meta).hasScenes
          ? [
              `Shot prompts Arke writes from now on use ${payload.action.style === null ? "the world look" : "this style"}; it is not added to frame or clip prompts.`,
              "Accepted assets remain pinned.",
            ]
          : ["Future production generations inherit this style; accepted assets remain pinned."],
        permissionReason: "authored-change",
        body: {
          family: "setting",
          setting: "Production style",
          current: production.meta.styleOverride ?? null,
          proposed: payload.action.style,
          consequences: ["The world art direction is not copied or changed."],
        },
      };
      break;
    }
    case "world-chat-production-place-plan":
    case "world-chat-production-place-plan-remove": {
      const preview = await placePlanActionPreview(store, payload, intent.targets);
      authority = { kind: "reference-kit", id: preview.changeDigest };
      shown = preview.shown;
      break;
    }
    case "world-chat-production-scene-command": {
      authority = { kind: "scene-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      if (!production || !scene || !production.sceneFiles[scene.id]) {
        throw new Error("That scene is no longer in this production.");
      }
      const commands = sceneActionCommands(payload.action);
      if (payload.scenePlan) {
        const result = payload.scenePlan.after;
        const rows = commands.map(command => ({ label: command.kind.replaceAll("-", " ") }));
        shown = { title: `Edit ${result.title}`, consequence: `Applies ${commands.length} scene command${commands.length === 1 ? "" : "s"} atomically at one version boundary.`,
          affectedTargets: [...intent.targets], ripples: commands.some(command => command.kind === "delete-shot")
            ? ["The authority rechecks takes, selections and active plans before deleting any shot."] : [],
          permissionReason: "authored-change", body: { family: "command",
            commands: rows,
            expectedResult: `The resulting shot list above is scene ${result.id} at v${result.version}. All commands land together.`, undoAvailable: true } };
        if (shown.body.family === "command" && !shown.body.commands.length) shown.body.commands.push({ label: "The scene has no shots." });
        authorityRevision = payload.scenePlan.before.version;
        break;
      }
      if (commands.length !== 1) throw new Error("This batch has no frozen scene plan.");
      const command = commands[0]!;
      const namedShot = "shotId" in command ? command.shotId : undefined;
      if (namedShot !== undefined && !orderedShots(scene).some((shot) => shot.id === namedShot)) {
        throw new Error(`Shot ${namedShot} is no longer in this scene.`);
      }
      shown = {
        title: `${command.kind.replaceAll("-", " ")} in ${scene.title}`,
        consequence: "Applies this one semantic command and versions the complete validated scene.",
        affectedTargets: [...intent.targets],
        ripples: command.kind === "delete-shot"
          ? ["The authority rechecks takes, selections, and active plans before deleting the shot."]
          : [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [{ label: command.kind.replaceAll("-", " "), detail: "Review the resulting scene below." }],
          expectedResult: `Scene ${scene.id} advances from v${scene.version} only if the semantic operation remains valid.`,
          undoAvailable: true,
        },
      };
      authorityRevision = scene.version;
      break;
    }
    case "world-chat-production-board-compile":
    case "world-chat-production-board-export": {
      const exporting = payload.kind === "world-chat-production-board-export";
      authority = { kind: exporting ? "export" : "board", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      if (!production || !scene || !production.sceneFiles[scene.id]) {
        throw new Error("That scene is no longer in this production.");
      }
      shown = exporting
        ? {
            title: `Export the board for ${scene.title}`,
            consequence: "Compiles the current selected frames locally and files one immutable board artifact.",
            affectedTargets: [...intent.targets],
            ripples: [
              `Scope: scene ${scene.id}.`,
              "Preset/output: one PNG board snapshot.",
              "Overwrite/destructive effects: none; the artifact is immutable.",
              "Privacy/network: selected local frames are compiled locally and no provider is contacted.",
              "Cancellation: not supported once the local board compilation begins.",
            ],
            permissionReason: "export",
            body: {
              family: "host-action",
              action: "File one board snapshot in this world",
              effect: "No external provider runs and no destination path comes from the model.",
            },
          }
        : {
            title: `Compile the board for ${scene.title}`,
            consequence: "Compiles selected and pinned frames locally, then records the result on the scene.",
            affectedTargets: [...intent.targets],
            ripples: [],
            permissionReason: "authored-change",
            body: {
              family: "command",
              commands: [{ label: `Compile ${orderedShots(scene).length} shot cells` }],
              expectedResult: "The scene points at a fresh deterministic board image; takes and selections remain unchanged.",
              undoAvailable: false,
            },
          };
      authorityRevision = scene.version;
      break;
    }
    case "world-chat-production-take-import": {
      authority = { kind: "host", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      const shot = scene && orderedShots(scene).find((candidate) => candidate.id === payload.action.shotId);
      if (!production || !scene || !shot) throw new Error("That shot is no longer in this scene.");
      if (payload.action.media === "clip") {
        // A clip made outside (2026-11-26): one shot's, or a run of consecutive shots made as one.
        const ordered = orderedShots(scene), first = ordered.indexOf(shot);
        const last = payload.action.throughShotId === undefined ? first : ordered.findIndex((candidate) => candidate.id === payload.action.throughShotId);
        // Said in words Arke can act on: a refusal with no reason is prepared again the same way.
        if (last < first) throw new ConversationActionPreparationError("throughShotId is not a later shot of this scene.");
        const onShelf = payload.action.artifactId === undefined ? undefined : bundle.artifacts.find((artifact) => artifact.id === payload.action.artifactId);
        if (payload.action.artifactId !== undefined && onShelf?.kind !== "video") throw new ConversationActionPreparationError("That artifact is not a video on the shelf.");
        if (!deps.importProductionTake) approvalBlockedReason = "This clip import needs the desktop host.";
        const shots = last === first ? `shot ${shot.number}` : `shots ${shot.number} to ${ordered[last]!.number}`;
        shown = {
          title: `Import a clip for ${shots}`,
          consequence: onShelf ? "Copies the video from the shelf and records it as an immutable take." : "Opens a host-owned file picker and records the chosen video as an immutable take.",
          affectedTargets: [...intent.targets],
          ripples: [last === first ? "The clip is checked as it lands. It is not accepted or placed by this action."
            : "The clip is filed whole and as one take a shot, cut where its picture cuts; each is checked as it lands. Nothing is accepted or placed."],
          permissionReason: "host-file-access",
          body: {
            family: "host-action",
            action: onShelf ? `Use ${onShelf.file} from the shelf` : "Choose one video on this device",
            effect: "The host path and bytes stay outside the conversation; only the new take ID is returned.",
          },
        };
        break;
      }
      const clipOnly = CLIP_IMPORT_FIELDS.filter((key) => payload.action[key] !== undefined);
      if (clipOnly.length > 0) throw new ConversationActionPreparationError(`${clipOnly.join(", ")} ${clipOnly.length === 1 ? "is" : "are"} for a clip: set media to "clip".`);
      if (!deps.importProductionTake) approvalBlockedReason = "This take import needs the desktop host's image picker.";
      shown = {
        title: `Import a frame take for ${shot.title}`,
        consequence: "Opens a host-owned image picker and records the chosen image as an immutable take.",
        affectedTargets: [...intent.targets],
        ripples: ["The imported take is not selected, accepted, or placed by this action."],
        permissionReason: "host-file-access",
        body: {
          family: "host-action",
          action: "Choose one image on this device",
          effect: "The host path and bytes stay outside the conversation; only the new take ID is returned.",
        },
      };
      break;
    }
    case "world-chat-production-frame-run-start":
    case "world-chat-production-frame-run-resume":
    case "world-chat-production-frame-run-retry-step":
    case "world-chat-production-frame-run-retry-cell":
    case "world-chat-production-scene-dispatch": {
      authority = { kind: payload.action.kind === "production-scene-dispatch" ? "dispatch-plan" : "frame-run", id: intent.actionId };
      if (!deps.productionBatchQuotes) throw new Error("Production batch generation is unavailable.");
      const body = await deps.productionBatchQuotes.prepare(payload.action, intent.actionId, intent.createdAt);
      shown = { title: body.purpose, consequence: "Runs the quoted production work after approval.", affectedTargets: [...intent.targets], ripples: [], permissionReason: "spend-and-compute", body };
      break;
    }
    case "world-chat-production-frame-run-pause":
    case "world-chat-production-frame-run-cancel":
    case "world-chat-production-plan-cancel": {
      if (!deps.productionBatchControls) throw new Error("Production batch controls are unavailable.");
      authority = { kind: payload.action.kind === "production-plan-cancel" ? "dispatch-plan" : "frame-run", id: payload.action.kind === "production-plan-cancel" ? payload.action.planId : payload.action.runId };
      const body = await deps.productionBatchControls.prepare(payload.action);
      shown = { title: "Review production control", consequence: body.expectedResult, affectedTargets: [...intent.targets], ripples: [], permissionReason: "external-network-action", body };
      break;
    }
    case "world-chat-production-audio-generation": {
      if (!deps.productionAudioQuotes) throw new Error("Production audio generation is unavailable.");
      const body = await deps.productionAudioQuotes.prepare(payload.action, intent.actionId, intent.createdAt);
      authority = { kind: "job-queue", id: intent.actionId };
      shown = { title: body.purpose, consequence: body.output, affectedTargets: [...intent.targets], ripples: [], permissionReason: "spend-and-compute", body };
      break;
    }
    case "world-chat-production-timeline-transcribe":
    case "world-chat-production-timeline-operation": {
      const body = await productionTimelineBody(store, payload, deps.transcription ?? {}, intent.actionId);
      authority = { kind: "timeline", id: intent.actionId };
      shown = { title: body.family === "generation" ? body.purpose : body.commands[0]!.label, consequence: body.family === "generation" ? body.output : body.expectedResult, affectedTargets: [...intent.targets], ripples: [], permissionReason: body.family === "generation" ? "privacy-sensitive" : "authored-change", body };
      break;
    }
    case "world-chat-production-performance-command": {
      const body = await productionPerformanceBody(store, payload);
      authority = { kind: "timeline", id: intent.actionId };
      shown = { title: "Review performance command", consequence: body.expectedResult, affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change", body };
      break;
    }
    case "world-chat-production-audio-cue": {
      const body = productionAudioCueBody(store, payload);
      authority = { kind: "timeline", id: intent.actionId };
      shown = { title: "Review audio cue placement", consequence: body.expectedResult, affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change", body };
      break;
    }
    case "world-chat-production-take-generation": {
      authority = { kind: "job-queue", id: intent.actionId };
      if (!deps.productionGenerationQuotes) approvalBlockedReason = "The production generation quote source is unavailable.";
      const scope = dependency ? { conversationId: intent.conversationId,
        sceneDependencies: dependency.scenes.map(({ productionId, scene }) => ({ productionId, sceneId: scene.id })) } : undefined;
      const body = await deps.productionGenerationQuotes?.prepare(payload.action, intent.actionId, intent.createdAt, scope, dependency ? bundle : undefined);
      // An expired quote blocks approval here, as it does on every other generation card, so the
      // approval is refused in these words. Fifteen production cards prepared at 04:27 were
      // approved at 15:01; the expiry was found only while executing, as a plain Error, and the
      // card said "The authority failed while executing the approved action." (issue 3387).
      if (body?.quoteExpiresAt && Date.parse(body.quoteExpiresAt) <= Date.parse(store.now())) approvalBlockedReason = "This generation quote expired. Prepare a fresh card.";
      // Design turn 287: what the shots still have to fix before they are made, on the card itself.
      const target = payload.action.target;
      const checked = beforeShotNotes(bundle, payload.action.productionId, payload.action.sceneId,
        target.kind === "shot" ? [target.shotId] : target.memberShotIds, payload.action.mode);
      shown = {
        title: payload.action.retakeOf ? "Generate a retake" : "Generate production takes",
        consequence: "Dispatches the quoted image or video jobs and files immutable candidates on the named shots.",
        affectedTargets: [...intent.targets], ripples: [...checked, "Results await a separate take-review decision; selections remain unchanged."],
        permissionReason: "spend-and-compute",
        body: body ?? { family: "generation", medium: payload.action.mode, purpose: "Production generation", prompt: "Unavailable",
          provider: "Unavailable", model: "Unavailable", quantity: 1, references: [], output: "Unselected candidate takes", cost: "Quote unavailable" },
      };
      break;
    }
    case "world-chat-production-take-file": {
      authority = { kind: "bench", id: payload.action.sessionId };
      if (!deps.productionTakeFiling) throw new Error("Bench take filing is unavailable.");
      const body = await deps.productionTakeFiling.prepare(payload.action, intent.actionId);
      shown = { title: "File and accept a Bench take", consequence: "Copies the reviewed Bench result into the shot and records acceptance and selection together.",
        affectedTargets: [...intent.targets], ripples: ["The Bench result and its original settings remain available.",
          ...(body.mediaKind === "video" ? ["Acceptance can seed the following shot when its frame slot is empty."] : [])], permissionReason: "authored-change", body };
      break;
    }
    case "world-chat-production-shot-frame-clear": {
      authority = { kind: "take-review", id: intent.actionId };
      const production = bundle.productions.find(p => p.meta.id === payload.action.productionId);
      const scene = production?.scenes.find(s => s.id === payload.action.sceneId);
      const shot = scene && orderedShots(scene).find(s => s.id === payload.action.shotId);
      if (!production || !scene || !shot) throw new Error("That shot is no longer available.");
      const selected = production.selections[shot.id];
      shown = { title: `Clear the start frame for ${shot.title}`, consequence: "Clears the start-frame pointer; the immutable image and accepted video take remain available.",
        affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change",
        body: { family: "command", commands: [{ label: "Clear start frame", detail: `${selected?.startFrameArtifactId ?? selected?.startFrameTakeId ?? "None"} → None` }],
          expectedResult: "The shot has no selected start frame.", undoAvailable: false } };
      break;
    }
    case "world-chat-production-take-review": {
      authority = { kind: "take-review", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const take = production?.takes.find((candidate) => candidate.id === payload.action.takeId);
      if (!production || !take) throw new Error("That take is no longer in this production.");
      const shotId = payload.action.review.shotId ?? take.coversShots[0];
      const located = shotId === undefined
        ? undefined
        : production.scenes.flatMap((scene) => orderedShots(scene).map((shot) => ({ scene, shot })))
            .find((candidate) => candidate.shot.id === shotId);
      if (payload.action.review.decision === "accept" && !located) {
        throw new Error("The destination shot is no longer in this production.");
      }
      const sourceTake = take.media !== undefined
        ? take
        : take.segment !== undefined
          ? production.takes.find((candidate) => candidate.id === take.segment!.passTakeId)
          : undefined;
      const mediaPath = sourceTake?.media
        ? `productions/${production.meta.id}/takes/${sourceTake.id}/${sourceTake.media}`
        : undefined;
      const mediaKind = take.kind === "clip" ? "video" as const : take.kind === "voice" ? "audio" as const : "image" as const;
      const selection = located ? production.selections[located.shot.id] : undefined;
      const currentSelection = mediaKind === "image" ? selection?.startFrameTakeId ?? selection?.startFrameArtifactId ?? null : selection?.acceptedTakeId ?? null;
      const history = production.reviews
        .filter((review) => review.takeId === take.id)
        .map((review) => `${review.ts} · ${review.decision}${review.shotId ? ` for ${review.shotId}` : ""} · ${review.by}`);
      // A board's pass is accepted across its shots, each taking its own segment (issue 3405):
      // the card says so, and a pass that cannot be is refused here rather than on Approve.
      const board = payload.action.review.decision === "accept" && isBackingPass(take)
        ? (() => {
            let members: ReturnType<typeof passSegments>;
            try { members = passSegments(production, take.id); }
            catch (error) {
              throw new ConversationActionPreparationError(`That board take can't be accepted whole: ${error instanceof Error ? error.message : String(error)}. Accept each shot's own take instead.`);
            }
            return members.map(({ shotId }) => located?.scene ? orderedShots(located.scene).find((shot) => shot.id === shotId) : undefined);
          })()
        : null;
      if (board !== null && board.some((shot) => shot === undefined)) throw new ConversationActionPreparationError("That board take's shots are no longer all in one scene.");
      const boardShots = board === null ? "" : `shots ${board[0]!.number}–${board.at(-1)!.number}`;
      shown = {
        title: `${payload.action.review.decision === "accept" ? "Accept" : "Reject"} ${take.id}`,
        consequence: board !== null
          ? deps.passCuts
            ? `Cuts this board where its picture cuts, wherever a cut matches its plan, then records acceptance of it and selects each of its ${board.length} shots' segments, in one change through the take authority.`
            : `Records acceptance of this board take and selects each of its ${board.length} shots' own segments, in one change through the take authority.`
          : payload.action.review.decision === "accept"
          ? "Records acceptance and changes the destination selection atomically through the take authority."
          : "Appends a cited rejection without changing the take or current selection.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "take-review",
          mediaKind,
          mediaId: take.id,
          reason: await takeReviewInspectionReason(store, intent, production, take),
          destination: board !== null && located ? `${located.scene.title} · ${boardShots}` : located ? `${located.scene.title} · ${located.shot.title}` : production.meta.title,
          currentSelection,
          ...(mediaPath ? { mediaPath } : {}),
          ...(mediaKind === "video" && sourceTake?.media
            ? { posterPath: `productions/${production.meta.id}/takes/${sourceTake.id}/${posterNameFor(sourceTake.media)}` }
            : {}),
          ...(located ? { scene: `${located.scene.number} · ${located.scene.title}`, shot: board !== null ? boardShots : `${located.shot.number} · ${located.shot.title}` } : {}),
          reviewHistory: history,
          ...(payload.action.review.decision === "reject" ? { rejectionCitation: payload.action.review.citation } : {}),
        },
      };
      break;
    }
    case "world-chat-production-take-trim": {
      authority = { kind: "take-review", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const selection = production?.selections[payload.action.shotId];
      if (!production || selection?.acceptedTakeId !== payload.action.takeId) {
        throw new Error("That take is no longer selected for this shot.");
      }
      shown = {
        title: `Trim ${payload.action.shotId}`,
        consequence: "Changes only where the selected footage starts; the immutable take and review history remain unchanged.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [{ label: `Set trim-in to ${payload.action.trimInSec}s`, detail: payload.action.takeId }],
          expectedResult: `Shot ${payload.action.shotId} starts ${payload.action.trimInSec}s into the selected take.`,
          undoAvailable: true,
        },
      };
      break;
    }
    case "world-chat-production-join-verdicts": {
      // What a page of joins showed (issue 3451). Each line names its join as the cut has it now,
      // so a card whose join was edited on either side is refused here, and stale at approval.
      authority = { kind: "take-review", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const joins = joinsNamed(production, payload.action.verdicts);
      if (production?.timeline?.status !== "ready" || joins === null) throw new Error(JOIN_CHANGED);
      const rate = production.timeline.timeline.frameRate, verdicts = payload.action.verdicts;
      const counted = (["holds", "does-not-hold", "deliberate"] as const).flatMap((verdict) => {
        const count = verdicts.filter((one) => one.verdict === verdict).length;
        return count === 0 ? [] : [`${count} ${verdict === "holds" ? (count === 1 ? "holds" : "hold") : verdict === "does-not-hold" ? (count === 1 ? "does not hold" : "do not hold") : "deliberate"}`];
      });
      shown = {
        title: `File ${verdicts.length} join verdict${verdicts.length === 1 ? "" : "s"}`,
        consequence: "Records what was seen at each join beside the cut. The cut is not changed, and a verdict stops counting once either side of its join is edited.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          // The time is the page's own label for the pair, so a line can be found on the page it was judged from.
          commands: verdicts.map((verdict, i) => ({ label: `${clockLabel(joins[i]!.cutFrame / rate)} · ${joins[i]!.before.label} → ${joins[i]!.after.label}`.slice(0, 200),
            detail: `${JOIN_VERDICT_NAMES[verdict.verdict]}${verdict.note !== undefined ? ` · ${verdict.note}` : ""}` })),
          expectedResult: counted.join(" · "),
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-production-take-looks": {
      // What a take's strip showed of its acting (issue 3452). Each line names its take as it stands,
      // so a card whose take was trimmed, or whose shot's words changed, is refused here and stale at approval.
      authority = { kind: "take-review", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const takes = takesLooked(production, payload.action.looks), looks = payload.action.looks;
      if (production === undefined || takes === null) throw new Error(TAKE_LOOK_CHANGED);
      const counted = TAKE_LOOK_ANSWERS.performance.flatMap((answer) => {
        const count = looks.filter((look) => look.performance.answer === answer).length;
        return count === 0 ? [] : [`${count} ${TAKE_LOOK_ANSWER_NAMES[answer]!.toLowerCase()}`];
      });
      shown = {
        title: `File ${looks.length} take look${looks.length === 1 ? "" : "s"}`,
        consequence: "Records what was seen of each take's acting beside it. The take is not changed, and a look stops counting once the take is trimmed again or its shot's note, description, camera words or whereabouts change.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: looks.map((look, i) => {
            const shot = takeLookShot(production, takes[i]!)?.shot;
            return { label: `${shot ? `Shot ${shot.number} · ${shot.title}` : "Take"} · ${takes[i]!.id}`.slice(0, 200),
              detail: TAKE_LOOK_ITEMS.map((item) => `${TAKE_LOOK_NAMES[item]}: ${TAKE_LOOK_ANSWER_NAMES[look[item].answer]}${look[item].note !== undefined ? ` (${look[item].note})` : ""}`).join(" · ") };
          }),
          expectedResult: counted.join(" · "),
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-production-stage-construct": {
      authority = { kind: "scene-store", id: intent.actionId };
      const production = bundle.productions.find(p => p.meta.id === payload.action.productionId);
      const scene = production?.scenes.find(s => s.id === payload.action.sceneId);
      const shot = scene && orderedShots(scene).find(s => s.id === payload.action.shotId);
      if (!shot || !scene) throw new Error("That Stage shot is no longer available.");
      // A tool build may run eight minutes and the single-reply build five (StageConstructor), and
      // which runs is not known until it starts: the card names the longer (issue 1865).
      shown = { title: `Construct the blockout for ${shot.title}`, consequence: "Uses the configured language model for up to eight minutes, then opens an editable Stage draft. Keep applies it to this shot.", affectedTargets: [...intent.targets], ripples: [], permissionReason: "authored-change", body: { family: "host-action", action: payload.action.instruction, effect: `Preserve ${payload.action.preserve}. Inspect rendered views before human review.` } };
      authorityRevision = scene.version;
      break;
    }
    case "world-chat-production-stage-playblast": {
      authority = { kind: "scene-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      const shot = scene && orderedShots(scene).find((candidate) => candidate.id === payload.action.shotId);
      if (!production || !scene || !shot) throw new Error("That Stage shot is no longer available.");
      if (!shot.staging) throw new Error("Stage the shot before preparing a playblast.");
      shown = {
        title: `Record a playblast for ${shot.title}`,
        consequence: "Asks the renderer to record the current Stage, then files the MP4, opening frame, and staging pin atomically.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "host-file-access",
        body: {
          family: "host-action",
          action: "Record the current Stage",
          effect: "Renderer-owned temporary paths stay outside the model and are accepted only by the existing version-fenced filing authority.",
        },
      };
      authorityRevision = scene.version;
      break;
    }
    case "world-chat-production-routing": {
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const next = applyRoutingCommand(production.routing, payload.action.command);
      const knownScenes = new Set(production.scenes.map((scene) => scene.id));
      const namedScenes = [next.start, ...next.choices.flatMap((choice) => [choice.from, choice.to]), ...next.endings.map((ending) => ending.sceneId), ...next.excluded.map((entry) => entry.sceneId), ...next.groups.flatMap((group) => group.scenes)];
      const missing = namedScenes.find((sceneId) => !knownScenes.has(sceneId));
      if (missing) throw new Error(`Scene ${missing} is no longer in this production.`);
      const findings = routingFindings(next, production.scenes);
      authority = { kind: "routing", id: intent.actionId };
      authorityRevision = production.routing?.version ?? 0;
      shown = {
        title: `${payload.action.command.operation.replaceAll("-", " ")} in branch routing`,
        consequence: `Applies one semantic routing command and writes routing v${next.version}.`,
        affectedTargets: [...intent.targets],
        ripples: findings.map((finding) => `${finding.severity === "blocks" ? "Blocks publication" : "Warning"}: ${finding.detail}`),
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [{
            label: payload.action.command.operation.replaceAll("-", " "),
            detail: clipped(JSON.stringify(payload.action.command), 4_000) ?? undefined,
          }],
          expectedResult: `The complete path-free routing graph advances to v${next.version}.`,
          undoAvailable: true,
        },
      };
      break;
    }
    case "world-chat-production-routing-traversal": {
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const routing = production?.routing;
      if (!production || !routing) throw new Error("That production has no routing to traverse.");
      const choice = routing.choices.find((candidate) => candidate.id === payload.action.choiceId);
      if (!choice || choice.from !== payload.action.from || choice.to !== payload.action.to) {
        throw new Error("That routing choice no longer has the shown endpoints.");
      }
      if (payload.action.route[0] !== routing.start) throw new Error("The traversal route must begin at the routing start.");
      if (payload.action.route.at(-1) !== choice.from) throw new Error("The traversal route must end at the choice origin.");
      const invalidStep = payload.action.route.slice(1).find((sceneId, index) =>
        !routing.choices.some((candidate) => candidate.from === payload.action.route[index] && candidate.to === sceneId));
      if (invalidStep) throw new Error("The traversal route is not connected by the current choices.");
      authority = { kind: "routing", id: intent.actionId };
      authorityRevision = routing.version;
      shown = {
        title: `Record traversal of ${choice.label}`,
        consequence: "Appends one durable preview traversal; it changes no scene, choice, or accepted media.",
        affectedTargets: [...intent.targets],
        ripples: ["The evidence may clear the named untraversed-edge and unvisited-route findings."],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: [{ label: `${choice.from} to ${choice.to}`, detail: `Route: ${payload.action.route.join(" -> ")}` }],
          expectedResult: `Choice ${choice.id} has traversal evidence for routing v${routing.version}.`,
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-production-interactive-export": {
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const blockers = (await interactiveFindings(store, production)).filter((finding) => finding.severity === "blocks");
      authority = { kind: "export", id: `iv_${intent.actionId.slice(4)}` };
      authorityRevision = production.routing?.version ?? 0;
      approvalBlockedReason = blockers[0]?.detail;
      shown = {
        title: `Export ${production.meta.title} as an interactive package`,
        consequence: "Creates one self-contained offline web package inside this world's exports, without replacing an existing package.",
        affectedTargets: [...intent.targets],
        ripples: [
          "Scope: complete interactive production.",
          "Preset: self-hostable web package.",
          "Outputs: player.html, manifest.json, and accepted scene media.",
          "Privacy/network: copies accepted media locally; no provider or network target is contacted.",
          "Cancellation: not supported once the local package copy begins.",
          ...blockers.map((finding) => `Blocks export: ${finding.detail}`),
        ],
        permissionReason: "export",
        body: {
          family: "host-action",
          action: "Build a new local interactive package",
          effect: "The fixed destination is world-owned and path-free to the model; existing exports are never overwritten.",
        },
      };
      break;
    }
    case "world-chat-production-cut-export": {
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const timeline = production.timeline;
      const spineDelivery = production.spine !== null && (timeline === undefined || timeline.status === "absent");
      const projected = spineDelivery && payload.action.scope.kind === "production"
        ? null
        : buildRenderPlan({
            production,
            artifacts: bundle.artifacts,
            timeline,
            scope: payload.action.scope,
            preset: payload.action.preset,
            ...(payload.action.subtitles ? { subtitles: payload.action.subtitles } : {}),
          });
      if (projected?.ok === false) approvalBlockedReason = projected.reason;
      if (projected === null) approvalBlockedReason ??= legacyArtifactScopeRefusal(production, bundle.artifacts, timeline, payload.action.scope) ?? undefined;
      if (!deps.startProductionExport) approvalBlockedReason ??= "Local video export is unavailable in this host.";
      // A copy that fits a size is refused on the card as the export refuses it (SPEC-038 R-77): from
      // the plan's length, or the song's where the song is the clock and there is no plan yet.
      const fitsInMb = payload.action.fitsInMb;
      if (fitsInMb !== undefined) {
        const songSec = production.spine ? bundle.artifacts.find((artifact) => artifact.id === production.spine?.trackArtifactId)?.mediaInfo?.durationSec : undefined;
        const seconds = projected?.ok ? projected.plan.totalSec : songSec;
        const fit = seconds === undefined ? null : sendCopyRate(seconds, fitsInMb, projected?.ok ? projected.plan.audio.length > 0 : true);
        if (fit?.ok === false) approvalBlockedReason ??= fit.reason;
      }
      const sized = fitsInMb === undefined ? "" : ` to fit ${fitsInMb} MB`;
      const sidecar = payload.action.subtitles && (payload.action.subtitles.mode === "sidecar" || payload.action.subtitles.mode === "burn-in+sidecar")
        ? payload.action.subtitles.sidecar ?? "srt"
        : null;
      authority = { kind: "export", id: `ex_${intent.actionId.slice(4)}` };
      authorityRevision = timeline?.status === "ready" ? timeline.timeline.revision : 0;
      // A stretch is said by its frames and, where the plan could cut it, how long it runs (issue 3427).
      // A stretch the export would refuse is refused here before anything renders, in the plan's words.
      const asked = payload.action.scope;
      const scope = asked.kind === "episode" ? `episode ${asked.episodeId}`
        : asked.kind === "range" ? `frames ${asked.startFrame} to ${asked.endFrame}${projected?.ok ? ` (${clockTime(projected.plan.totalSec)})` : ""}`
          : "complete production";
      shown = {
        title: `Export ${scope} as ${payload.action.preset}${sized}`,
        consequence: "Renders the shown delivery scope into a new staged MP4 and publishes it atomically inside this world's exports.",
        affectedTargets: [...intent.targets],
        ripples: [
          `Scope: ${scope}.`,
          `Preset: ${payload.action.preset}.`,
          ...(fitsInMb === undefined ? [] : [`Size: a copy that fits ${fitsInMb} MB, at most 720p, encoded in two passes.`]),
          `Outputs: MP4${sidecar ? ` and ${sidecar.toUpperCase()} subtitle sidecar` : ""}.`,
          "Overwrite/destructive effects: none; each attempt receives a new export identity.",
          "Privacy/network: local media is read by the local encoder; no provider or release target is contacted.",
          "Cancellation: supported while the export is queued or running; staged partial files are removed.",
        ],
        permissionReason: "export",
        body: {
          family: "host-action",
          action: `Render ${scope} with the ${payload.action.preset} preset${sized}`,
          effect: approvalBlockedReason ?? "Creates only the listed local outputs and returns a path-free export receipt.",
        },
      };
      break;
    }
    case "world-chat-production-comic-make": {
      authority = { kind: "job-queue", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const quote = await deps.comicMake?.quote(payload.action.productionId, payload.action.target, { afterModeCard: intent.dependencies.length > 0 });
      if (!quote) approvalBlockedReason = "Making pages is unavailable in this host.";
      else if (!quote.ok) approvalBlockedReason = quote.reason;
      const ready = quote?.ok ? quote : null;
      const target = payload.action.target;
      const chapter = target.kind === "chapter" ? production.chapters.find((candidate) => candidate.id === target.chapter) : undefined;
      const number = target.kind === "chapter" ? 0 : comicBook(production).find((entry) => entry.id === target.page)?.number ?? 0;
      const index = target.kind === "panel" ? (comicBook(production).find((entry) => entry.id === target.page)?.page.panels.findIndex((panel) => panel.id === target.panel) ?? -1) + 1 : 0;
      shown = {
        title: target.kind === "chapter" ? `Make chapter ${chapter?.order ?? ""}`.trim() : target.kind === "page" ? `Make page ${number}` : `Make panel ${index} again`,
        consequence: "Draws the panels, redraws faults and places the words. Faults left and Accept page stay yours.",
        affectedTargets: [...intent.targets],
        ripples: ready?.missing.length ? [`No picture of ${ready.missing.join(", ")}`] : [],
        permissionReason: "spend-and-compute",
        body: {
          family: "generation", medium: "image", purpose: "Graphic novel panels",
          prompt: "Each panel's own brief, as Pages shows it.",
          provider: ready?.provider ?? "Unavailable", model: ready?.modelName ?? "Unavailable",
          quantity: Math.max(1, ready?.panels ?? 1), references: [],
          // The pages the run covers, which the card counts from.
          // Fenced on the briefs it was priced for, unless it waits on a card: the brief it redraws may be what that card changes (turn 270d).
          ...(ready ? { deterministicInputs: [...ready.pages, ...(intent.dependencies.length > 0 ? [] : [`briefs:${ready.briefs}`])] } : {}),
          options: !ready ? [] : target.kind === "panel" ? [{ label: "Other panels", value: "Stay" }] : [
            { label: "Pages", value: String(ready.pages.length) },
            { label: "Panels", value: String(ready.panels) },
            { label: "Lines", value: String(ready.lines) },
            { label: "Redraws", value: `Up to ${ready.redraws}` },
          ],
          output: "Panels filed on their pages", cost: ready?.costLabel ?? "Quote unavailable",
          ...(ready ? { estimatedMicroUsd: ready.baseMicroUsd, currency: "USD" as const, enforceableCapMicroUsd: ready.capMicroUsd } : {}),
          cancellationSupported: true,
        },
      };
      break;
    }
    case "world-chat-production-comic-mode": {
      authority = { kind: "production-store", id: intent.actionId };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const name = (mode: string) => mode === "overlay" ? "Panel by panel" : "Whole page";
      const made = comicBook(production).filter((entry) => entry.take !== undefined).length;
      shown = {
        title: `Use ${name(payload.action.mode)}`,
        consequence: "Applies to a page the next time it is made.",
        affectedTargets: [...intent.targets],
        ripples: made > 0 ? [`${made} ${made === 1 ? "page" : "pages"} made stay as they are`] : [],
        permissionReason: "authored-change",
        body: { family: "setting", setting: "Mode", current: name(production.comic?.mode ?? "baked"), proposed: name(payload.action.mode), consequences: [] },
      };
      break;
    }
    case "world-chat-production-comic-export": {
      authority = { kind: "export", id: `ex_${intent.actionId.slice(4)}` };
      const production = bundle.productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const wanted = payload.action.chapter;
      const blockers = comicExportBlockers(production, wanted);
      if (blockers.length > 0) approvalBlockedReason = blockers.slice(0, 3).join("; ");
      if (!deps.comicMake) approvalBlockedReason ??= "Export is unavailable in this host.";
      const chapter = wanted === undefined ? undefined : production.chapters.find((candidate) => candidate.id === wanted);
      const count = comicBook(production).filter((entry) => wanted === undefined || entry.chapter === wanted).length;
      const files = payload.action.formats.map((format) => format.toUpperCase()).join(", ");
      shown = {
        title: chapter ? `Export chapter ${chapter.order}` : `Export ${production.meta.title}`,
        consequence: "Writes new files to this world's exports.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "export",
        body: { family: "host-action", action: `${count} ${count === 1 ? "page" : "pages"} · ${files}`, effect: "No cost" },
      };
      break;
    }
    case "world-chat-production-export-cancel": {
      const record = deps.getExports?.().find((candidate) =>
        candidate.id === payload.action.exportId &&
        candidate.worldId === store.worldId &&
        candidate.productionId === payload.action.productionId);
      if (!record) throw new Error("That export is no longer targetable in this production.");
      if (record.status !== "running") throw new Error("That export is no longer running.");
      authority = { kind: "export", id: record.id };
      if (!deps.cancelExport) approvalBlockedReason = "The active export controller is unavailable.";
      shown = {
        title: `Cancel export ${record.id}`,
        consequence: "Requests cancellation and removes staged partial output; completed exports are not deleted.",
        affectedTargets: [...intent.targets],
        ripples: ["This does not undo or roll back any other delivery card."],
        permissionReason: "external-network-action",
        body: {
          family: "command",
          commands: [{ label: "Cancel the running local export" }],
          expectedResult: "The export settles as cancelled and leaves no partial output.",
          undoAvailable: false,
        },
      };
      break;
    }
    case "world-chat-bench-keep":
    case "world-chat-bench-select":
    case "world-chat-bench-discard": {
      if (!deps.benchControls) throw new Error("Bench take controls are unavailable.");
      authority = { kind: "bench", id: payload.action.sessionId };
      const body = deps.benchControls.prepare(payload.action);
      shown = { title: payload.action.kind === "bench-keep" ? "Keep a Bench take" : payload.action.kind === "bench-select" ? "Select a Bench take" : "Discard a Bench take",
        consequence: body.family === "command" ? body.expectedResult : "Marks this candidate discarded; its immutable media remains.", affectedTargets: [...intent.targets], ripples: [],
        permissionReason: payload.action.kind === "bench-discard" ? "destructive-change" : "authored-change", body };
      break;
    }
    case "world-chat-bench-generation": {
      authority = { kind: "bench", id: benchChatSessionId(payload.action, intent.actionId) };
      if (!deps.quoteBenchGeneration && !deps.benchGenerationQuotes) {
        approvalBlockedReason = "The coordinator cannot quote this Bench generation.";
        shown = {
          title: "Generate in Bench",
          consequence: "No work can dispatch until the coordinator prepares an immutable quote.",
          affectedTargets: [...intent.targets],
          ripples: ["No result is selected or filed by generation alone."],
          permissionReason: "spend-and-compute",
          body: {
            family: "generation",
            medium: payload.action.composer.mode === "image" ? "image" : payload.action.composer.mode === "video" ? "video" : "audio",
            purpose: "Bench generation",
            prompt: payload.action.composer.brief || "No creative brief",
            references: [],
            provider: payload.action.composer.provider,
            model: payload.action.composer.model,
            quantity: "count" in payload.action.composer.params ? payload.action.composer.params.count : 1,
            output: "Immutable Bench takes",
            cost: "Quote unavailable",
          },
        };
        break;
      }
      const quote = deps.benchGenerationQuotes
        ? { body: await deps.benchGenerationQuotes.prepare(payload.action, intent.actionId, intent.createdAt, { conversationId: intent.conversationId }), authorityRevision: 0 }
        : await deps.quoteBenchGeneration!(payload.action, intent.createdAt);
      authorityRevision = quote.authorityRevision;
      if (!deps.dispatchBenchGeneration && !deps.benchGenerationQuotes) approvalBlockedReason = "Bench dispatch is unavailable.";
      if (quote.body.quoteExpiresAt && Date.parse(quote.body.quoteExpiresAt) <= Date.parse(store.now())) {
        approvalBlockedReason = "This generation quote expired. Prepare a fresh card.";
      }
      const musicTrack = payload.action.musicTrack;
      shown = {
        title: musicTrack !== undefined
          ? `Make ${quote.body.quantity} ${quote.body.quantity === 1 ? "take" : "takes"} for ${musicTrackTitle(store, musicTrack.productionId, musicTrack.trackId)}`.slice(0, 200)
          : makeTitle(quote.body.quantity, quote.body.medium),
        consequence: "Approving durably reserves Bench takes before the existing queue may contact the provider.",
        affectedTargets: [...intent.targets],
        ripples: ["Results remain immutable and unselected; using one elsewhere requires its own typed action."],
        permissionReason: "spend-and-compute",
        body: quote.body,
      };
      break;
    }
    case "world-chat-audio-spine-command": {
      authority = { kind: "audio-spine", id: intent.actionId };
      let preview: AudioSpineCommandPreview;
      const spineBundle = await spineAfterDependencies(store, bundle, intent, payload.action.productionId);
      try {
        preview = previewAudioSpineCommand(spineBundle, payload.action, store.now());
      } catch (error) {
        // The authority's own reason, not "could not prepare" (issue 3081, as 1883 was for
        // production authoring): a spine created with a revision of 1 was refused for a reason
        // nobody saw, and Arke concluded the card would take nothing lower.
        if (error instanceof AudioSpineCommandRefused) throw new ConversationActionPreparationError(error.reason);
        throw error;
      }
      authorityRevision = preview.authorityRevision;
      shown = {
        title: preview.title.slice(0, 200),
        consequence: preview.consequence,
        affectedTargets: [...intent.targets],
        ripples: payload.action.command.kind === "delete-spine"
          ? ["A saved Cut keeps its clips and their order."]
          : [],
        permissionReason: "authored-change",
        body: {
          family: "command",
          commands: preview.commands.map((command) => ({
            label: command.label.slice(0, 200),
            ...(command.detail !== undefined ? { detail: clipped(command.detail, 4_000) ?? undefined } : {}),
          })),
          expectedResult: preview.expectedResult,
          undoAvailable: false,
        },
      };
      break;
    }
    default:
      throw new Error("That shared-resource action cannot be projected.");
  }

  const productionPreview = productionCardPreview(bundle, payload);
  if (productionPreview) {
    await store.ensureSchemaVersion(productionPreview.kind === "export" ? PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION : PRODUCTION_CARD_PREVIEW_SCHEMA_VERSION, "production-card-preview");
    // A shot's view in the card's scene is the field's first write (issue 3367).
    if (previewCarriesShotView(productionPreview)) await store.ensureSchemaVersion(SHOT_VIEW_SCHEMA_VERSION, "shot-view");
    // And a shot's performance note, which Arke writes on its shot cards (issue 3449).
    if (previewCarriesShotPerformance(productionPreview)) await store.ensureSchemaVersion(SHOT_PERFORMANCE_SCHEMA_VERSION, "shot-performance");
    // And where everyone is as each shot opens and ends, which Arke writes on every shot (issue 3453).
    if (previewCarriesShotWhereabouts(productionPreview)) await store.ensureSchemaVersion(SHOT_WHEREABOUTS_SCHEMA_VERSION, "shot-whereabouts");
    // And a scene's Score, which Arke proposes on one card (epic 3511).
    if (previewCarriesSceneScore(productionPreview)) await store.ensureSchemaVersion(SCENE_SCORE_SCHEMA_VERSION, "scene-score");
    shown = { ...shown, productionPreview };
  }
  await writePreparation(store, "world", intent.actionId, payload);
  return {
    authority,
    authorityRevision,
    shown,
    ...(approvalBlockedReason !== undefined ? { approvalBlockedReason } : {}),
  };
}

function referenceMutationOptions(
  action: ConversationActionCard,
  precondition: WorldStatePrecondition,
) {
  return {
    source: `world-chat:${action.conversationId}:${action.actionId}`,
    requestId: action.actionId,
    precondition,
  };
}

async function applyReferenceResult(
  store: WorldStore,
  payload: WorldChatReferenceResultUseAction,
  action: ConversationActionCard,
  precondition: WorldStatePrecondition,
): Promise<void> {
  const change = payload.action.change;
  const bundle = store.getBundle();
  const sheet = bundle.sheets.find((candidate) => candidate.id === change.sheetId);
  if (!sheet) throw new Error("That sheet is no longer available.");
  const options = referenceMutationOptions(action, precondition);

  if (change.operation === "choose-anchor") {
    if (change.selection.source !== "take") throw new Error("That raw candidate requires its recovery authority.");
    const result = await acceptMainPhoto(
      store,
      sheet,
      bundle,
      change.selection,
      null,
      { commitAnchor: (owned, sheetId, input) => chooseAnchor(owned, sheetId, input, options) },
    );
    if (result.status === "failed") throw new Error(result.error);
    return;
  }

  let takeId: string;
  if (change.operation === "accept-location-view") {
    if (change.selection.source !== "take") throw new Error("That raw candidate requires its recovery authority.");
    takeId = change.selection.takeId;
  } else {
    takeId = change.takeId;
  }
  const expectedKind = change.operation === "accept-location-view"
    ? "location-view"
    : change.operation === "accept-character-sheet"
      ? "sheet"
      : "look";
  const take = pendingReferenceTake(
    bundle.referenceTakes,
    bundle.referenceReviews,
    takeId,
    change.sheetId,
    expectedKind,
  );
  if (!take?.media || basename(take.media) !== take.media) throw new Error("That reference take is unavailable or already decided.");
  const media = `references/${change.sheetId}/takes/${take.id}/${take.media}`;
  if (!(await stat(toExtendedLength(join(store.dir, media))).catch(() => null))) {
    throw new Error("That reference take's media is unavailable.");
  }
  const review = referenceReviewDecision(store.now(), take, "accept");

  if (change.operation === "accept-location-view") {
    if (sheet.type !== "location") throw new Error("A location view can only be accepted for a location.");
    const frozen = take.params["provenance"] as { sheets?: Record<string, number> } | undefined;
    const sheetVersion = frozen?.sheets?.[change.sheetId] ?? take.provenance.sheets[change.sheetId];
    if (sheetVersion === undefined) throw new Error("That take does not record the location version it depicts.");
    await acceptLocationView(store, sheet, {
      id: `lv_${take.id.slice(3)}`,
      name: change.name,
      file: `takes/${take.id}/${take.media}`,
      takeId: take.id,
      sheetVersion,
      artDirectionVersion: take.provenance.artDirectionVersion ?? bundle.artDirection.version,
      ...(change.establishing !== undefined ? { establishing: change.establishing } : {}),
      ...(change.replaceExistingName !== undefined ? { replaceExistingName: change.replaceExistingName } : {}),
      review,
    }, options);
    return;
  }

  if (change.operation === "accept-character-sheet") {
    const frozen = take.params["provenance"] as { sheets?: Record<string, number>; anchorFile?: string } | undefined;
    const sheetVersion = frozen?.sheets?.[change.sheetId] ?? take.provenance.sheets[change.sheetId];
    if (sheetVersion === undefined || (take.provider !== "user" && !frozen?.anchorFile)) {
      throw new Error("That take does not record the character identity it was generated from.");
    }
    await acceptCharacterSheet(store, sheet, {
      file: `takes/${take.id}/${take.media}`,
      takeId: take.id,
      sheetVersion,
      ...(frozen?.anchorFile ? { anchorFile: frozen.anchorFile } : {}),
      artDirectionVersion: take.provenance.artDirectionVersion ?? bundle.artDirection.version,
      review,
    }, options);
    return;
  }

  const lookKind = take.params["lookKind"];
  const lookPrompt = take.params["lookPrompt"];
  if (
    (lookKind !== "costume" && lookKind !== "pose-expression" && lookKind !== "condition-age") ||
    typeof lookPrompt !== "string" ||
    lookPrompt.trim() === ""
  ) throw new Error("That take does not record the look it was generated for.");
  await acceptCharacterLook(store, change.sheetId, {
    id: take.id,
    file: `takes/${take.id}/${take.media}`,
    kind: lookKind,
    prompt: lookPrompt.trim(),
    ...(take.jobId ? { jobId: take.jobId } : {}),
    takeId: take.id,
    artDirectionVersion: take.provenance.artDirectionVersion ?? bundle.artDirection.version,
    review,
  }, options);
}

async function executeSharedResource(
  store: WorldStore,
  gate: ProposalManager | null,
  payload: WorldChatPreparedAction,
  action: ConversationActionCard,
  precondition: WorldStatePrecondition,
  now: () => string,
  deps: WorldChatActionAdapterDeps,
): Promise<ConversationActionExecutionOutcome> {
  const options = referenceMutationOptions(action, precondition);
  switch (payload.kind) {
    case "world-chat-artifact-import": {
      if (payload.action.source === "folder") {
        const folder = await deps.pickFolder?.();
        if (!folder) return { status: "cancelled", detail: "No folder was selected." };
        const stale = precondition();
        if (stale) throw new WorldStateStaleError(stale);
        const report = await importFolder(store, folder, deps.mediaProbe, () => store.isClosed(), deps.importSpace);
        await store.commit({ kind: "world-chat-artifact-import", source: options.source, files: [], requestId: action.actionId });
        return {
          status: "completed",
          receipt: {
            kind: "artifact-import",
            id: action.actionId,
            summary: `Imported ${report.filed.length} and reused ${report.deduplicated.length} artifact files; ${report.excluded.length} were excluded.`,
          },
        };
      }
      const selected = await deps.pickFiles?.({ accept: ATTACHABLE_EXTENSIONS }) ?? [];
      if (selected.length === 0) return { status: "cancelled", detail: "No files were selected." };
      if (payload.action.supersedes !== undefined && selected.length !== 1) {
        return { status: "failed", detail: "Choose one file for an artifact replacement." };
      }
      const artifactIds: string[] = [];
      let refused = 0;
      for (const [index, sourcePath] of selected.entries()) {
        const filed = await fileArtifact(store, {
          ...(deps.importSpace ? { importSpace: deps.importSpace } : {}),
          sourcePath,
          links: payload.action.links,
          ...(payload.action.allowLarge !== undefined ? { allowLarge: payload.action.allowLarge } : {}),
          ...(payload.action.supersedes !== undefined ? { supersedes: payload.action.supersedes } : {}),
          ...(payload.action.productionId !== undefined ? { production: payload.action.productionId } : {}),
          ...(deps.mediaProbe !== undefined ? { mediaProbe: deps.mediaProbe } : {}),
          mutation: index === 0
            ? { ...options, requestId: `${action.actionId}:${index + 1}` }
            : { source: options.source, requestId: `${action.actionId}:${index + 1}` },
        });
        if (filed.outcome === "filed" || filed.outcome === "deduplicated") artifactIds.push(filed.artifact.id);
        else refused += 1;
      }
      if (artifactIds.length === 0) return { status: "failed", detail: "None of the selected files could be filed." };
      await store.commit({ kind: "world-chat-artifact-import", source: options.source, files: [], requestId: action.actionId });
      return {
        status: "completed",
        receipt: {
          kind: "artifact-import",
          id: artifactIds[0]!,
          summary: `Filed ${artifactIds.length} artifact${artifactIds.length === 1 ? "" : "s"}${refused > 0 ? `; ${refused} were refused` : ""}.`,
        },
      };
    }
    case "world-chat-artifact-metadata": {
      const change = payload.action.change;
      const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === change.artifactId);
      if (!artifact) throw new Error("That artifact is no longer in this world.");
      if (
        change.operation === "set-owner" &&
        change.productionId !== null &&
        !store.getBundle().productions.some((production) => production.meta.id === change.productionId)
      ) throw new Error("That production is no longer in this world.");
      const updated = change.operation === "add-links"
        ? await addLinks(store, artifact, change.links, options)
        : await setOwner(store, artifact, change.productionId, options);
      return {
        status: "completed",
        receipt: { kind: "artifact", id: updated.id, summary: "The artifact metadata was updated." },
      };
    }
    case "world-chat-artifact-extraction": {
      if (!deps.extractArtifact) return { status: "failed", detail: "Artifact extraction is unavailable." };
      const result = await deps.extractArtifact(payload.action.artifactId, options);
      if (result.outcome === "no-text" || result.outcome === "unavailable") {
        return { status: "failed", detail: result.outcome === "no-text" ? "That artifact has no readable text." : "Artifact extraction is unavailable." };
      }
      return {
        status: "completed",
        receipt: {
          kind: "extraction",
          id: payload.action.artifactId,
          summary: `Extraction finished with ${result.found} candidate${result.found === 1 ? "" : "s"} and ${result.dropped} dropped claim${result.dropped === 1 ? "" : "s"}.`,
        },
      };
    }
    case "world-chat-artifact-extraction-stop":
      deps.stopExtraction?.(payload.action.artifactId);
      return { status: "completed", receipt: { kind: "extraction", id: payload.action.artifactId, summary: "The extraction stop was requested." } };
    case "world-chat-artifact-extraction-review": {
      if (!gate) return { status: "failed", detail: "The proposal authority is unavailable." };
      const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === payload.action.artifactId);
      if (!artifact) throw new Error("That artifact is no longer in this world.");
      await resolveCandidate(
        store,
        gate,
        artifact,
        payload.action.candidateHash,
        payload.action.decision,
        options,
      );
      return {
        status: "completed",
        receipt: {
          kind: "extraction-review",
          id: payload.action.candidateHash,
          summary: `The extraction candidate was ${payload.action.decision === "accept" ? "accepted" : "rejected"}.`,
        },
      };
    }
    case "world-chat-artifact-reference": {
      const artifact = store.getBundle().artifacts.find((candidate) => candidate.id === payload.action.artifactId);
      if (!artifact || (artifact.kind !== "image" && artifact.kind !== "board")) {
        throw new Error("That artifact cannot be used as an image reference.");
      }
      await store.gateOp(async () => {
        const stale = precondition();
        if (stale) throw new WorldStateStaleError(stale);
        await rm(toExtendedLength(join(store.dir, stagedReferenceDir(payload.action.key))), { recursive: true, force: true });
        await atomicWriteFile(
          join(store.dir, stagedReferenceDir(payload.action.key), "artifact.json"),
          Buffer.from(JSON.stringify({ file: artifact.file }), "utf8"),
        );
      });
      return { status: "completed", receipt: { kind: "staged-reference", id: artifact.id, summary: "The artifact was staged as a reference." } };
    }
    case "world-chat-artifact-inbox": {
      const artifactIds: string[] = [];
      const refusals: string[] = [];
      for (const [index, name] of payload.action.files.entries()) {
        const file = await inboxFile(store.dir, name);
        if ("refused" in file) { refusals.push(file.refused); continue; }
        const filed = await fileArtifact(store, {
          ...(deps.importSpace ? { importSpace: deps.importSpace } : {}),
          sourcePath: join(inboxPath(store.dir), name),
          links: payload.action.links,
          ...(payload.action.productionId !== undefined ? { production: payload.action.productionId } : {}),
          ...(deps.mediaProbe !== undefined ? { mediaProbe: deps.mediaProbe } : {}),
          mutation: index === 0
            ? { ...options, requestId: `${action.actionId}:${index + 1}` }
            : { source: options.source, requestId: `${action.actionId}:${index + 1}` },
        });
        if (filed.outcome === "filed" || filed.outcome === "deduplicated") {
          artifactIds.push(filed.artifact.id);
          // On the shelf now, so it waits no longer. A file left behind is only filed again to no effect.
          await takeFromInbox(store.dir, name);
        } else refusals.push(filed.reason);
      }
      if (artifactIds.length === 0) return { status: "failed", detail: refusals[0] ?? "None of the inbox files could be filed." };
      await store.commit({ kind: "world-chat-artifact-import", source: options.source, files: [], requestId: action.actionId });
      return {
        status: "completed",
        receipt: {
          kind: "artifact-import",
          id: artifactIds[0]!,
          summary: `Filed ${artifactIds.length} artifact${artifactIds.length === 1 ? "" : "s"}: ${artifactIds.join(", ")}${refusals.length > 0 ? `; ${refusals.length} could not be filed` : ""}.`,
        },
      };
    }
    case "world-chat-reference-artifact-use": {
      if (!deps.importReference) return { status: "failed", detail: "References cannot be changed in this host." };
      const result = await deps.importReference(payload.action.change, options, { artifactId: payload.action.artifactId });
      if (result.status !== "completed") return { status: result.status, detail: result.detail };
      return {
        status: "completed",
        receipt: { kind: "reference-import", id: result.id ?? action.actionId, summary: "The filed picture was added to the sheet's references." },
      };
    }
    case "world-chat-reference-import": {
      if (!deps.importReference) return { status: "failed", detail: "Reference import is unavailable." };
      const result = await deps.importReference(payload.action.change, options);
      if (result.status !== "completed") return { status: result.status, detail: result.detail };
      return {
        status: "completed",
        receipt: { kind: "reference-import", id: result.id ?? action.actionId, summary: "The reference image was imported." },
      };
    }
    case "world-chat-reference-result-use": {
      const change = payload.action.change;
      if ("selection" in change && change.selection.source === "candidate") {
        if (!deps.useReferenceCandidate) return { status: "failed", detail: "Raw reference candidate recovery is unavailable." };
        const result = await deps.useReferenceCandidate(change, options);
        if (result.status === "failed") return { status: "failed", detail: result.detail };
        return {
          status: "completed",
          receipt: { kind: "reference-result", id: result.id ?? action.actionId, summary: "The selected reference result was accepted." },
        };
      }
      await applyReferenceResult(store, payload, action, precondition);
      const takeId = "selection" in change
        ? change.selection.source === "take"
          ? change.selection.takeId
          : action.actionId
        : change.takeId;
      return {
        status: "completed",
        receipt: {
          kind: "reference-result",
          id: takeId,
          summary: "The selected reference result was accepted.",
        },
      };
    }
    case "world-chat-reference-review": {
      const take = store.getBundle().referenceTakes.find((candidate) => candidate.id === payload.action.takeId);
      if (!take) throw new Error("That reference take is no longer available.");
      await recordReferenceReview(
        store,
        take,
        "reject",
        { field: payload.action.field, ...(payload.action.note ? { note: payload.action.note } : {}) },
        options,
      );
      return { status: "completed", receipt: { kind: "reference-review", id: take.id, summary: "The reference take was rejected with its citation retained." } };
    }
    case "world-chat-reference-change": {
      const change = payload.action.change;
      const sheet = store.getBundle().sheets.find((candidate) => candidate.id === change.sheetId);
      if (!sheet) throw new Error("That sheet is no longer available.");
      if (change.operation === "promote-look") {
        await promoteCharacterLook(store, sheet, change.lookId, options);
      } else if (change.operation === "attach-look") {
        if (
          change.scope &&
          !store.getBundle().productions.some((production) => production.meta.id === change.scope!.productionId)
        ) throw new Error("That production is no longer in this world.");
        await attachCharacterLook(store, change.sheetId, change.lookId, change.scope, options);
      } else {
        const kit = await readKit(store, change.sheetId);
        const compilation = kit?.kit.compilations.find((candidate) =>
          candidate.accepted &&
          candidate.format === change.compilation.format &&
          candidate.compiledAt === change.compilation.compiledAt);
        if (!compilation) throw new Error("That accepted compilation is no longer available.");
        await designate(store, change.sheetId, compilation.file, options);
      }
      return { status: "completed", receipt: { kind: "reference-kit", id: change.sheetId, summary: "The reference kit was updated." } };
    }
    case "world-chat-reference-tile-lock":
      await lockTile(store, payload.action.sheetId, payload.action.angle, payload.action.name, options);
      return { status: "completed", receipt: { kind: "reference-kit", id: payload.action.sheetId, summary: "The generated tile was locked into the reference set." } };
    case "world-chat-reference-compile": {
      const sheet = store.getBundle().sheets.find((candidate) => candidate.id === payload.action.sheetId);
      if (!sheet) throw new Error("That sheet is no longer available.");
      const result = await compileGrid(store, sheet, now);
      await landGrid(store, sheet, result, options);
      return { status: "completed", receipt: { kind: "reference-compilation", id: payload.action.sheetId, summary: "The deterministic reference grid was compiled." } };
    }
    case "world-chat-reference-style":
      await setStyleOverride(store, payload.action.sheetId, payload.action.style, options);
      return { status: "completed", receipt: { kind: "reference-kit", id: payload.action.sheetId, summary: "The sheet style was updated." } };
    case "world-chat-reference-image-import": {
      if (!deps.importReferenceImage) return { status: "failed", detail: "Reference image import is unavailable." };
      const result = await deps.importReferenceImage(payload.action.target, options);
      if (result.status !== "completed") return { status: result.status, detail: result.detail };
      return {
        status: "completed",
        receipt: { kind: "reference-image-import", id: result.id ?? action.actionId, summary: "The image was imported into the pending reference area." },
      };
    }
    case "world-chat-reference-world-image-result-use": {
      if (!await deps.useWorldImage?.(payload.action.candidateIndex ?? 0, options, payload.action.benchTake)) {
        return { status: "failed", detail: "That key art candidate could not be selected." };
      }
      return { status: "completed", receipt: { kind: "world-image", id: action.actionId, summary: "It's the world's key art now." } };
    }
    case "world-chat-reference-master-look-result-use": {
      if (!await deps.useMasterLook?.(payload.action.candidateIndex ?? 0, options, payload.action.benchTake)) {
        return { status: "failed", detail: "That master look candidate could not be selected." };
      }
      return { status: "completed", receipt: { kind: "master-look", id: action.actionId, summary: "It's the world's master look now." } };
    }
    case "world-chat-reference-image-discard": {
      if (!await deps.discardReferenceImage?.(payload.action.target, options)) {
        return { status: "failed", detail: "That pending reference image could not be removed." };
      }
      return { status: "completed", receipt: { kind: "reference-image-discard", id: action.actionId, summary: "The pending reference image was removed." } };
    }
    case "world-chat-reference-generation":
    case "world-chat-image-generation":
      return deps.generationQuotes?.dispatch(payload.action, action.actionId) ?? { status: "failed", detail: "The generation quote source is unavailable." };
    case "world-chat-build-item-run":
      return deps.buildGenerationQuotes?.dispatch(payload.action, action.actionId) ?? { status: "failed", detail: "The founding quote source is unavailable." };
    case "world-chat-voice-audition":
      return { status: "failed", detail: "A durable coordinator-owned generation quote is required." };
    case "world-chat-bench-keep":
    case "world-chat-bench-select":
    case "world-chat-bench-discard":
      return deps.benchControls?.execute(payload.action, action.actionId, precondition) ?? { status: "failed", detail: "Bench controls are unavailable." };
    case "world-chat-bench-generation":
      if (deps.benchGenerationQuotes) return deps.benchGenerationQuotes.dispatch(payload.action, action.actionId);
      return deps.dispatchBenchGeneration?.(payload.action, action.actionId) ?? {
        status: "failed",
        detail: "Bench dispatch is unavailable.",
      };
    case "world-chat-voice-assignment": {
      if (payload.action.voice && !(await deps.voiceAvailable?.(payload.action.voice))) {
        return { status: "failed", detail: "That voice is no longer available." };
      }
      const result = await applyVoiceAssignment(
        store,
        {
          path: `${sheetDir(payload.action.sheetType)}/${payload.action.sheetId}.md`,
          voice: payload.action.voice,
        },
        options,
      );
      return { status: "completed", receipt: { kind: "sheet-version", id: result.commitId, summary: payload.action.voice ? "The voice was assigned." : "The voice assignment was removed." } };
    }
    case "world-chat-prop-authoring": {
      const change = payload.action.change;
      let id: string;
      if (change.operation === "create") {
        const prop = await createProp(store, change.name, { ...options, id: `prop_${action.actionId.slice(4)}`,
          states: change.states.map(name => ({ id: newId("pst"), name })) });
        if (!prop) throw new Error("That prop name is no longer available.");
        id = prop.id;
      } else if (change.operation === "add-state") {
        const state = await addPropState(store, change.propId, change.name, { ...options, id: `pst_${action.actionId.slice(4)}` });
        if (!state) throw new Error("The prop is no longer available.");
        id = state.id;
      } else {
        await renameProp(store, change.propId, change.name, change.operation === "rename-state" ? change.stateId : undefined, options);
        id = change.propId;
      }
      return { status: "completed", receipt: { kind: "prop", id, summary: "The approved prop change was saved." } };
    }
    case "world-chat-prop-reference": {
      const input = payload.action;
      const prop = store.getBundle().props.find(prop => prop.id === input.propId);
      const artifact = store.getBundle().artifacts.find(artifact => artifact.id === input.artifactId);
      const state = prop?.states.find(state => state.id === input.stateId);
      if (!prop || !state || !artifact) throw new Error("The target or source is unavailable.");
      const result = await acceptPropStateReference(store, { propId: input.propId, stateId: input.stateId,
        selection: { source: "artifact", artifactId: artifact.id, artifactHash: artifact.hash, expectedReferenceId: state.reference?.id ?? null }, replace: input.replace }, options);
      if (result.status !== "accepted") throw new Error(result.reason);
      return { status: "completed", receipt: { kind: "prop-reference", id: result.takeId, summary: "The image was approved for this state and linked from its artifact." } };
    }
    case "world-chat-voice-clone": {
      const selected = await deps.pickFiles?.({ accept: [...CLONEABLE_AUDIO_EXTENSIONS] }) ?? [];
      if (selected.length === 0) return { status: "cancelled", detail: "No recording was selected." };
      if (selected.length !== 1) return { status: "failed", detail: "Choose one consented speaker recording." };
      const result = await cloneVoice(store, store.getBundle().clonedVoices, {
        sourcePath: selected[0]!,
        name: payload.action.name,
        description: payload.action.description,
        consent: true,
        ...(payload.action.sheetId !== undefined ? { sheetId: payload.action.sheetId } : {}),
        mutation: options,
      });
      if (!result.ok) return { status: "failed", detail: result.reason };
      return { status: "completed", receipt: { kind: "voice", id: result.voice.id, summary: "The consented recording was cloned into the world's voice library." } };
    }
    case "world-chat-voice-clip-review": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const take = production?.takes.find((candidate) => candidate.id === payload.action.takeId);
      if (!production || !take || take.kind !== "voice") throw new Error("That voice clip is no longer available for review.");
      if (payload.action.review.decision === "accept") {
        await acceptTake(store, production, {
          takeId: take.id,
          shotId: payload.action.review.shotId,
          by: "user",
        }, options);
      } else {
        await rejectTake(store, production, {
          takeId: take.id,
          ...(payload.action.review.shotId !== undefined ? { shotId: payload.action.review.shotId } : {}),
          by: "user",
          citation: payload.action.review.citation,
        }, options);
      }
      return {
        status: "completed",
        receipt: {
          kind: "voice-review",
          id: take.id,
          summary: `The voice clip was ${payload.action.review.decision === "accept" ? "accepted" : "rejected"}.`,
        },
      };
    }
    case "world-chat-world-archive": {
      const inFlight = deps.inFlightWorldJobs?.() ?? 0;
      if (inFlight > 0) return { status: "failed", detail: "World jobs are still running." };
      if (!deps.archiveWorld) return { status: "failed", detail: "World archiving is unavailable." };
      const archived = await deps.archiveWorld();
      return { status: "completed", receipt: { kind: "world-archive", id: archived.id, summary: "The world was archived with its history retained." } };
    }
    case "world-chat-world-export": {
      if (!deps.exportWorld) return { status: "failed", detail: "World export is unavailable." };
      const exported = await deps.exportWorld(action.actionId);
      await store.commit({ kind: "world-chat-world-export", source: options.source, files: [], requestId: action.actionId });
      return { status: "completed", receipt: { kind: "world-export", id: exported.id, summary: "The portable world export completed." } };
    }
    case "world-chat-production-create": {
      const result = await createProductionFromPlan(store, payload.plan, options);
      return {
        status: "completed",
        receipt: { kind: "production", id: payload.plan.production.id, summary: `Created ${payload.plan.production.title} in commit ${result.commitId}.` },
      };
    }
    case "world-chat-production-metadata": {
      const result = await updateProductionMetadata(
        store,
        payload.action.productionId,
        payload.action.changes,
        options,
      );
      return {
        status: "completed",
        receipt: { kind: "production", id: payload.action.productionId, summary: `The production metadata was updated in commit ${result.commitId}.` },
      };
    }
    case "world-chat-music-track-choose": {
      const stale = precondition();
      if (stale) throw new WorldStateStaleError(stale);
      if (!deps.chooseMusicTake) throw new Error("Choosing a take is unavailable on this host.");
      await deps.chooseMusicTake(payload.action.productionId, payload.action.trackId, payload.action.sessionId, payload.action.takeId, payload.action.baseHash);
      return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary: "The take is the track's now." } };
    }
    case "world-chat-music-track-edit":
    case "world-chat-music-sequence-set": {
      const stale = precondition();
      if (stale) throw new WorldStateStaleError(stale);
      if (payload.kind === "world-chat-music-track-edit") {
        const { trim, fadeInMs, fadeOutMs, sections } = payload.action;
        await editMusicTrack(store, payload.action.productionId, payload.action.trackId, { trim, fadeInMs, fadeOutMs, sections }, { ...options, baseHash: payload.action.baseHash });
        return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary: "The track's edit was saved." } };
      }
      await setMusicSequence(store, payload.action.productionId, { loudness: payload.action.loudness, joins: payload.action.joins }, { ...options, baseHash: payload.action.baseHash });
      return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary: "The album's sequence was saved." } };
    }
    case "world-chat-production-model":
      await setProductionModel(
        store,
        payload.action.productionId,
        payload.action.capability,
        payload.action.modelId,
        options,
      );
      return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary: "The production model assignment was updated." } };
    case "world-chat-production-episode-order":
      await reorderEpisodes(store, payload.action.productionId, payload.action.orderedIds, options);
      return { status: "completed", receipt: { kind: "production-order", id: payload.action.productionId, summary: "The episodes were reordered." } };
    case "world-chat-chapter-review": {
      const stale = precondition();
      if (stale) throw new WorldStateStaleError(stale);
      if (!deps.reviewChapter) throw new Error("Chapter review is unavailable on this host.");
      const result = await deps.reviewChapter(payload.action.productionId, payload.action.chapterId, action.actionId);
      return { status: "completed", receipt: { kind: "chapter-review", id: result.id, summary: result.summary } };
    }
    case "world-chat-production-voice-pins": {
      const stale = precondition();
      if (stale) throw new WorldStateStaleError(stale);
      if (!deps.setVoicePins) throw new Error("Corrections to the cast are unavailable on this host.");
      const { productionId, chapterId, pins } = payload.action;
      const result = await deps.setVoicePins(productionId, chapterId, pins);
      // Each correction is its own write, so the ones before a refusal stand and are said.
      if (result.refused !== undefined) return { status: "failed", detail: `${result.written} of ${pins.length} corrections written; the next was refused: ${result.refused}.` };
      return { status: "completed", receipt: { kind: "voice-pins", id: chapterId, summary: `${pins.length} correction${pins.length === 1 ? "" : "s"} written to the chapter's cast.` } };
    }
    case "world-chat-production-chapter-order": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const files = payload.action.orderedIds.map((id) => {
        const chapter = production.chapters.find((candidate) => candidate.id === id);
        if (!chapter) throw new Error(`Chapter ${id} is no longer in this production.`);
        return chapter.file;
      });
      await reorderChapters(store, payload.action.productionId, files, options);
      return { status: "completed", receipt: { kind: "production-order", id: payload.action.productionId, summary: "The chapters were reordered." } };
    }
    case "world-chat-production-scene-order":
      await reorderScenes(store, payload.action.productionId, payload.action.orderedIds, options);
      return { status: "completed", receipt: { kind: "production-order", id: payload.action.productionId, summary: "The scenes were reordered." } };
    case "world-chat-production-scene-delete": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const sceneFile = production?.sceneFiles[payload.action.sceneId];
      if (!sceneFile) throw new Error("That scene is no longer in this production.");
      await deleteScene(store, {
        productionId: payload.action.productionId,
        sceneFile,
        ...options,
      });
      return { status: "completed", receipt: { kind: "scene", id: payload.action.sceneId, summary: "The scene was deleted with its history retained." } };
    }
    case "world-chat-production-scene-restore": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const sceneFile = production?.sceneFiles[payload.action.sceneId];
      if (!sceneFile) throw new Error("That scene is no longer in this production.");
      await restoreScene(store, {
        productionId: payload.action.productionId,
        sceneFile,
        version: payload.action.version,
        ...options,
      });
      return { status: "completed", receipt: { kind: "scene-version", id: payload.action.sceneId, summary: "The selected scene snapshot was restored as a new version." } };
    }
    case "world-chat-production-style":
      await setProductionStyle(
        store,
        payload.action.productionId,
        payload.action.style,
        options,
      );
      return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary: "The production style was updated." } };
    case "world-chat-production-place-plan":
    case "world-chat-production-place-plan-remove":
      return executePlacePlanAction(store, payload, action.authority.id, options);
    case "world-chat-production-scene-command": {
      const refusal = actionPolicyRefusal(store, payload.action);
      if (refusal) return { status: "failed", detail: refusal };
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      const sceneFile = production?.sceneFiles[payload.action.sceneId];
      if (!scene || !sceneFile) throw new Error("That scene is no longer in this production.");
      if (payload.scenePlan) {
        await applySceneCommands(store, { productionId: payload.action.productionId, sceneFile, sceneId: scene.id,
          baseVersion: payload.scenePlan.before.version, commands: sceneActionCommands(payload.action).map(sceneCommandFrom),
          expectedBefore: payload.scenePlan.before, expectedAfter: payload.scenePlan.after, requestId: action.actionId,
          precondition,
        }, deps.activePlans ? { activePlans: deps.activePlans } : {});
        return { status: "completed", receipt: { kind: "scene-version", id: `${scene.id}-v${payload.scenePlan.after.version}`,
          summary: "The approved scene-command batch was applied atomically." } };
      }
      const command = sceneCommandFrom(sceneActionCommands(payload.action)[0]!);
      await applySceneCommand(store, {
        productionId: payload.action.productionId,
        sceneFile,
        sceneId: payload.action.sceneId,
        baseVersion: scene.version,
        command,
        requestId: action.actionId,
      }, deps.activePlans ? { activePlans: deps.activePlans } : {});
      return { status: "completed", receipt: { kind: "scene-version", id: `${scene.id}-v${scene.version + 1}`, summary: "The semantic scene command was applied." } };
    }
    case "world-chat-production-board-compile":
    case "world-chat-production-board-export": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const scene = production?.scenes.find((candidate) => candidate.id === payload.action.sceneId);
      const sceneFile = production?.sceneFiles[payload.action.sceneId];
      if (!production || !scene || !sceneFile) throw new Error("That scene is no longer in this production.");
      const png = await compileBoard(store, production, scene, store.getBundle().artifacts);
      if (payload.kind === "world-chat-production-board-compile") {
        await landBoard(store, production.meta.id, sceneFile, png, now, {
          ...options,
          sceneId: scene.id,
          baseVersion: scene.version,
        });
        return { status: "completed", receipt: { kind: "board", id: scene.id, summary: "The scene board was compiled locally." } };
      }
      const file = await exportBoard(store, production.meta.id, scene, png, now, options);
      return { status: "completed", receipt: { kind: "board-export", id: file, summary: "One immutable board artifact was filed." } };
    }
    case "world-chat-production-take-import": {
      if (!deps.importProductionTake) return { status: "failed", detail: payload.action.media === "clip" ? "The desktop host is unavailable." : "The desktop image picker is unavailable." };
      const result = await deps.importProductionTake(payload.action, options);
      return result.status === "completed"
        ? { status: "completed", receipt: { kind: "take", id: result.id ?? action.actionId, summary: result.detail ?? "The image was recorded as an unselected immutable take." } }
        : { status: result.status, detail: result.detail };
    }
    case "world-chat-production-frame-run-start":
    case "world-chat-production-frame-run-resume":
    case "world-chat-production-frame-run-retry-step":
    case "world-chat-production-frame-run-retry-cell":
    case "world-chat-production-scene-dispatch":
      return deps.productionBatchQuotes?.dispatch(payload.action, action.actionId) ?? { status: "failed", detail: "Production batch generation is unavailable." };
    case "world-chat-production-frame-run-pause":
    case "world-chat-production-frame-run-cancel":
    case "world-chat-production-plan-cancel":
      return deps.productionBatchControls?.execute(payload.action, action.actionId, precondition) ?? { status: "failed", detail: "Production batch controls are unavailable." };
    case "world-chat-production-audio-generation":
      return deps.productionAudioQuotes?.dispatch(payload.action, action.actionId) ?? { status: "failed", detail: "The production audio quote is unavailable." };
    case "world-chat-production-timeline-transcribe":
    case "world-chat-production-timeline-operation":
      return executeProductionTimeline(store, payload, action, deps.transcription ?? {});
    case "world-chat-production-performance-command":
      return executeProductionPerformance(store, payload, action);
    case "world-chat-production-audio-cue":
      return executeProductionAudioCue(store, payload, action, deps.benchControls, precondition, deps.mediaProbe);
    case "world-chat-production-take-generation":
      return deps.productionGenerationQuotes?.dispatch(payload.action, action.actionId) ?? { status: "failed", detail: "The production generation quote is unavailable." };
    case "world-chat-production-take-file": {
      const filed = await deps.productionTakeFiling?.file(payload.action, action.actionId, precondition);
      if (!filed) throw new Error("Bench take filing is unavailable.");
      if (!filed.benchRecorded) return { status: "running", detail: "Production filing is durable; its Bench link needs reconciliation." };
      return { status: "completed", receipt: { kind: "production-take-file", id: filed.productionTakeIds[0]!, summary: "The Bench take was filed and accepted on the reviewed shot." } };
    }
    case "world-chat-production-shot-frame-clear": {
      const cleared = await clearShotFrame(store, payload.action.productionId, payload.action.shotId, { ...options, precondition });
      if (!cleared.ok) throw new Error(cleared.reason);
      return { status: "completed", receipt: { kind: "shot-frame", id: payload.action.shotId, summary: "The shot's start frame was cleared." } };
    }
    case "world-chat-production-take-review": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const take = production?.takes.find((candidate) => candidate.id === payload.action.takeId);
      if (!production || !take) throw new Error("That take is no longer in this production.");
      if (payload.action.review.decision === "accept") {
        if (take.kind === "frame" || take.kind === "still") {
          const accepted = await acceptStill(store, production, {
            takeId: take.id,
            shotId: payload.action.review.shotId,
            by: `world-chat:${action.conversationId}`,
            ...(deps.boundaryFrameMaker ? { toPng: deps.boundaryFrameMaker } : {}),
            source: options.source,
            requestId: options.requestId,
            precondition: options.precondition,
          });
          if (!accepted.outcome.ok) throw new Error(accepted.outcome.reason);
          if ("superseded" in accepted.outcome) return { status: "stale", detail: accepted.outcome.reason };
        } else if (isBackingPass(take)) {
          // A board is accepted as its picture cuts it (issue 3410): cut there first where it is
          // not, and the new segments are the ones its shots select, in the one change approved.
          const measured = deps.passCuts ? await deps.passCuts(production.meta.id, take).catch(() => null) : null;
          const { decisions, recut } = await acceptPass(store, production, { takeId: take.id, by: `world-chat:${action.conversationId}`, measured }, options);
          if (recut !== null && recut.takes.length > 0) deps.checkTakes?.(production.meta.id, recut.takes.map((segment) => segment.id));
          // The board's last shot owes the shot after it the frame it ended on (issue 154), as a
          // board accepted on the Bench does. Until issue 3450 this accept cut none, so the next
          // board had nothing to open on. Best effort: the accept stands whatever comes of it.
          const lastShotId = take.coversShots.at(-1);
          if (lastShotId !== undefined) await chainAcceptedTake(store, production.meta.id, lastShotId, deps.boundaryFrameMaker).catch(() => undefined);
          const shots = decisions.length - 1;
          return { status: "completed", receipt: { kind: "take-review", id: take.id,
            summary: recut === null
              ? `The board take was accepted, and each of its ${shots} shots selected its own segment.${deps.passCuts ? " Its picture could not be read for its cuts, so it is cut as it was." : ""}`
              : `The board take was accepted${recut.takes.length > 0 ? `, cut again where its picture cuts (${recut.takes.length} new segment${recut.takes.length === 1 ? "" : "s"})` : ""}, and each of its ${shots} shots selected its own segment. ${recut.onCuts} of its ${recut.boundaries} cuts are where the picture cuts${recut.onCuts < recut.boundaries ? "; the rest stay where the plan put them" : ""}.` } };
        } else {
          await acceptTake(store, production, {
            takeId: take.id,
            shotId: payload.action.review.shotId,
            by: `world-chat:${action.conversationId}`,
          }, options);
          // The shot after it is owed the frame this take ends on (issue 154), as an accept in the
          // Takes view cuts it (issue 3450). Best effort: the accept stands whatever comes of it.
          await chainAcceptedTake(store, production.meta.id, payload.action.review.shotId, deps.boundaryFrameMaker).catch(() => undefined);
        }
      } else {
        await rejectTake(store, production, {
          takeId: take.id,
          ...(payload.action.review.shotId ? { shotId: payload.action.review.shotId } : {}),
          by: `world-chat:${action.conversationId}`,
          citation: payload.action.review.citation,
        }, options);
      }
      return { status: "completed", receipt: { kind: "take-review", id: take.id, summary: `The take was ${payload.action.review.decision === "accept" ? "accepted and selected" : "rejected with its citation"}.` } };
    }
    case "world-chat-production-take-trim": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production || production.selections[payload.action.shotId]?.acceptedTakeId !== payload.action.takeId) {
        throw new Error("That take is no longer selected for this shot.");
      }
      await setTrim(store, production, {
        shotId: payload.action.shotId,
        trimInSec: payload.action.trimInSec,
      }, options);
      return { status: "completed", receipt: { kind: "take-trim", id: payload.action.shotId, summary: "The selected take's trim-in was updated." } };
    }
    case "world-chat-production-join-verdicts": {
      // Checked again inside the write: an edit between approval and here makes the card stale, and nothing is filed.
      // The receipt counts the card's verdicts, which is what the record holds once this returns: a run after one
      // cut short files only the lines that one lost.
      const { verdicts, productionId } = payload.action;
      await fileJoinVerdicts(store, productionId, verdicts, { by: `world-chat:${action.conversationId}`, requestId: action.actionId, precondition });
      return { status: "completed", receipt: { kind: "join-verdicts", id: productionId, summary: `${verdicts.length} join verdict${verdicts.length === 1 ? "" : "s"} filed beside the cut.` } };
    }
    case "world-chat-production-take-looks": {
      // Checked again inside the write, as a join's verdicts are: a trim or a new note between approval and here files nothing.
      const { looks, productionId } = payload.action;
      // So is a main photo replaced since the card was made: the faces were held against the photos it froze.
      await fileTakeLooks(store, productionId, looks, { by: `world-chat:${action.conversationId}`, requestId: action.actionId, precondition, photos: payload.photos });
      return { status: "completed", receipt: { kind: "take-looks", id: productionId, summary: `${looks.length} take look${looks.length === 1 ? "" : "s"} filed beside the takes.` } };
    }
    case "world-chat-production-stage-construct": return { status: "awaiting-host", detail: "Waiting for the Stage construction surface." };
    case "world-chat-production-stage-playblast": {
      return { status: "awaiting-host", detail: "Waiting for the desktop renderer to record the Stage." };
    }
    case "world-chat-production-routing": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const routing = applyRoutingCommand(production.routing, payload.action.command);
      await saveRouting(store, production.meta.id, routing, options);
      return {
        status: "completed",
        receipt: { kind: "routing-version", id: `${production.meta.id}:v${routing.version}`, summary: `Routing v${routing.version} was written.` },
      };
    }
    case "world-chat-production-routing-traversal": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const routing = production?.routing;
      const choice = routing?.choices.find((candidate) => candidate.id === payload.action.choiceId);
      if (!production || !routing || !choice || choice.from !== payload.action.from || choice.to !== payload.action.to) {
        throw new Error("That routing choice no longer has the shown endpoints.");
      }
      if (payload.action.route[0] !== routing.start) throw new Error("The traversal route must begin at the routing start.");
      await appendTraversal(store, production.meta.id, {
        ts: now(),
        routingVersion: routing.version,
        choiceId: choice.id,
        from: choice.from,
        to: choice.to,
        route: payload.action.route,
        ...(payload.action.story ? { story: { ...payload.action.story, provenance: "automated" as const } } : {}),
      }, { requestId: action.actionId, precondition });
      return {
        status: "completed",
        receipt: { kind: "routing-traversal", id: action.actionId, summary: `Traversal evidence was recorded for ${choice.id}.` },
      };
    }
    case "world-chat-production-interactive-export": {
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      if (!production) throw new Error("That production is no longer in this world.");
      const voices = deps.interactiveExportVoices?.(production.meta.id);
      const result = await exportInteractiveWithProgress(store, production, now, {
        exportId: action.authority.id,
        precondition,
        ...(deps.onExportProgress ? { onProgress: deps.onExportProgress } : {}),
        ...(voices === undefined ? {} : { voices }),
      });
      return result.ok
        ? {
            status: "completed",
            receipt: { kind: "interactive-export", id: result.id, summary: "The offline interactive package completed." },
          }
        : { status: "failed", detail: result.blockers.join(" ").slice(0, 1_000) };
    }
    case "world-chat-production-cut-export":
      if (!deps.startProductionExport) return { status: "failed", detail: "Local video export is unavailable." };
      return deps.startProductionExport(payload.action, action);
    case "world-chat-production-comic-make":
      if (!deps.comicMake) return { status: "failed", detail: "Making pages is unavailable." };
      return deps.comicMake.start(payload.action, action);
    case "world-chat-production-comic-mode":
      await setComicSettings(store, payload.action.productionId, { mode: payload.action.mode });
      return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary: `Mode is now ${payload.action.mode === "overlay" ? "Panel by panel" : "Whole page"}.` } };
    case "world-chat-production-comic-export": {
      if (!deps.comicMake) return { status: "failed", detail: "Export is unavailable." };
      const files = await deps.comicMake.exportBook(payload.action, action.actionId);
      return { status: "completed", receipt: { kind: "comic-export", id: action.authority.id, summary: files.map((file) => file.file).join(", ") } };
    }
    case "world-chat-production-export-cancel":
      return deps.cancelExport?.(payload.action.exportId)
        ? {
            status: "completed",
            receipt: { kind: "export-cancellation", id: payload.action.exportId, summary: "Cancellation was requested for the running export." },
          }
        : { status: "failed", detail: "That export is no longer running in this coordinator." };
    case "world-chat-audio-spine-command": {
      const result = await applyProductionSpineCommand(store, payload.action, {
        source: `world-chat:${action.conversationId}:${action.actionId}`,
        requestId: action.actionId,
        precondition,
      });
      return {
        status: "completed",
        receipt: {
          kind: "audio-spine",
          id: result.commit.commitId,
          summary: result.spine === null ? "The audio spine was deleted." : `The audio spine advanced to revision ${result.spine.revision}.`,
        },
      };
    }
    case "world-chat-production-music": {
      const summary = await executeProductionMusic(store, payload, options);
      return { status: "completed", receipt: { kind: "production", id: payload.action.productionId, summary } };
    }
    default:
      return { status: "failed", detail: "That shared-resource action cannot execute." };
  }
}

export function worldChatActionAdapters(
  store: WorldStore,
  gate: ProposalManager | null,
  now: () => string,
  deps: WorldChatActionAdapterDeps = {},
): ConversationActionAuthorityAdapter[] {
  const proposal: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-proposal",
    prepare: async ({ intent, payload }) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      const action = WorldChatProposalActionSchema.parse(payload);
      const staged = await saveProposalPoint(store, gate, intent, action.candidate, action.members, now);
      return proposalProjection(store, gate, intent, staged);
    },
    recoverPreparation: async (intent) => {
      if (!gate) return null;
      const found = (await gate.listOpen()).filter((candidate) =>
        candidate.worldChatOrigins?.some((origin) => origin.requestId === intent.actionId),
      );
      if (found.length !== 1) return null;
      await settleSaveAttempt(store, intent, [found[0]!.id], now);
      return proposalProjection(store, gate, intent, found[0]!.id);
    },
    abandonPreparation: async (intent) => {
      if (!gate) return;
      const found = (await gate.listOpen()).filter((candidate) =>
        candidate.worldChatOrigins?.some((origin) => origin.requestId === intent.actionId),
      );
      for (const candidate of found) await sendBack(store, gate, candidate, now);
      await settleSaveAttempt(store, intent, found.map((candidate) => candidate.id), now);
    },
    validate: async (action) => {
      if (!gate) return { ok: false, reason: "blocked", detail: "The proposal authority is unavailable." };
      const checked = await gate.validatePending(action.authority.id, action.authorityRevision);
      return checked.ok
        ? { ok: true }
        : { ok: false, reason: checked.stale ? "stale" : "blocked", detail: checked.detail };
    },
    execute: async (action) => {
      if (!gate) return { status: "failed", detail: "The proposal authority is unavailable." };
      const proposal = await gate.readManifest(action.authority.id);
      const outcome = await acceptDecided(gate, proposal.id);
      if (landed(outcome)) {
        await recordBoundProposalResolution(store, action, "accepted", now);
        const id = outcome.status === "accepted" ? outcome.result.commitId : proposal.id;
        return {
          status: "completed",
          receipt: { kind: "proposal", id, summary: outcome.status === "accepted" ? "The proposal was accepted." : "The world already contained this proposal." },
        };
      }
      return outcome.status === "stale"
        ? { status: "stale", detail: explainAcceptRefusal(outcome) }
        : { status: "failed", detail: explainAcceptRefusal(outcome) };
    },
    deny: async (action) => {
      if (!gate) return;
      const proposal = await gate.readManifest(action.authority.id).catch(() => null);
      if (!proposal) return;
      await recordBoundProposalResolution(store, action, "discarded", now);
      await gate.discard(proposal.id);
    },
    /*
     * A stale card's proposal goes back to the conversation with it (issue 3104, SPEC-040 R-14).
     *
     * Left open, it kept a live Accept in the scene's dock and the Storyboard drew its scene, a
     * snapshot from before the scene moved, over the real one: one shot shown where four had
     * landed. Sent back, its points are live on the rail again and can be saved against the
     * scene as it is now. Only while the proposal is still the one the card prepared: a revision
     * made on it since belongs to whoever made it, and is theirs to decide.
     *
     * Checked and removed under one gate (codex on PR 3124): checked here and discarded later, an
     * edit queued in between landed and was then deleted. The points go back, as `returnToRail`
     * sends them, before the directory goes, so an interrupted removal leaves them live beside a
     * proposal still standing to be decided, and startup finishes it.
     */
    settleStale: async (action) => {
      if (!gate) return;
      const log = new WorldChatStore(conversationDir(store.dir, action.conversationId));
      if (!(await log.readMeta())) return;
      await gate.discardRevision(action.authority.id, action.authorityRevision, async (proposal) => {
        await log.append(
          {
            type: "proposal.resolved",
            proposalId: proposal.id as ProposalId,
            outcome: "sent-back",
            candidateIds: (proposal.worldChatOrigins ?? []).map((origin) => origin.candidateId as CandidateId),
          },
          { at: now(), requestId: `conversation-action-proposal:${action.actionId}:sent-back` },
        );
      });
    },
    reconcile: async (action) => {
      if (!gate) return null;
      if ((await gate.listOpen()).some((proposal) => proposal.id === action.authority.id)) return null;
      const settled = await settledProposal(store, action.authority.id);
      if (settled) {
        await recordBoundProposalResolution(store, action, "accepted", now);
        return { status: "completed", receipt: { kind: "proposal", ...settled } };
      }
      const candidates = await conversationCandidates(store, action);
      if (candidates.length > 0 && candidates.every((candidate) => candidate.status === "accepted")) {
        return { status: "completed", receipt: { kind: "proposal", id: action.authority.id, summary: "The proposal was accepted." } };
      }
      const discarded = (await readChanges(join(store.dir, "changes.jsonl"))).some(
        (record) => record.entity === `.proposals/${action.authority.id}` && record.discarded === true,
      );
      if (discarded || candidates.some((candidate) => candidate.status === "discarded")) {
        return { status: "cancelled", detail: "The proposal was discarded outside this card." };
      }
      return null;
    },
  };

  const bibleProjection = async (intent: ConversationActionPrepareIntent, payload: WorldChatPreparedAction) => {
    const action = WorldChatBibleActionSchema.parse(payload);
    const current = await readBible(store.dir);
    if (current.version !== action.baseVersion) throw new Error("The Bible changed while this action was prepared.");
    let previewText = current.text;
    const fields = action.edits.map((edit) => {
      const before = edit.op === "replace-document"
        ? previewText
        : splitBible(previewText).sections.find(
            (section) => section.heading.trim().toLowerCase() === edit.heading.trim().toLowerCase(),
          )?.body ?? null;
      previewText = applyBibleEdits(previewText, [edit]).text;
      const after = edit.op === "replace-document"
        ? previewText
        : splitBible(previewText).sections.find(
            (section) => section.heading.trim().toLowerCase() === edit.heading.trim().toLowerCase(),
          )?.body ?? null;
      return {
        label: (edit.op === "replace-document" ? "Whole Bible" : edit.heading).slice(0, 200),
        before: clipped(before),
        after: clipped(after),
      };
    });
    const headings = action.edits.map((edit) => edit.op === "replace-document" ? "the whole Bible" : edit.heading);
    await writePreparation(store, "bible", intent.actionId, action);
    return {
      authority: { kind: "bible" as const, id: intent.actionId },
      authorityRevision: action.baseVersion,
      shown: {
        title: headings.length === 1 ? `Edit ${headings[0]}` : `Edit ${headings.length} Bible sections`,
        consequence: "Versions the Bible after applying the shown section edits.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change" as const,
        body: {
          family: "authored-diff" as const,
          fields,
          conflicts: [],
          openChoices: [],
        },
      },
    };
  };
  const bible: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-bible-edit",
    prepare: ({ intent, payload }) => bibleProjection(intent, WorldChatBibleActionSchema.parse(payload)),
    recoverPreparation: async (intent) => {
      const payload = await readPreparation(store, "bible", intent);
      return payload ? bibleProjection(intent, payload) : null;
    },
    abandonPreparation: (intent) => removePreparation(store, "bible", intent.actionId),
    validate: async (action) => {
      const prepared = await readPreparation(store, "bible", action);
      if (!prepared) return { ok: false, reason: "blocked", detail: "The prepared Bible edit is unavailable." };
      const current = await readBible(store.dir);
      if (current.version === action.authorityRevision) return { ok: true };
      await removePreparation(store, "bible", action.actionId);
      return { ok: false, reason: "stale", detail: "The Bible changed after this edit was prepared." };
    },
    execute: async (action) => {
      const prepared = WorldChatBibleActionSchema.parse(await readPreparation(store, "bible", action));
      const record = await applyTurnBibleEdits(store, prepared.edits, {
        source: `world-chat:${action.conversationId}`,
        baseVersion: prepared.baseVersion,
        requestId: action.actionId,
      });
      await removePreparation(store, "bible", action.actionId);
      return {
        status: "completed",
        receipt: { kind: "bible-version", id: `bible-v${record!.toVersion}`, summary: `Bible v${record!.toVersion} was written.` },
      };
    },
    deny: (action) => removePreparation(store, "bible", action.actionId),
    reconcile: async (action) => {
      const commit = await committedAction(store, action.actionId);
      return commit
        ? { status: "completed", receipt: { kind: "bible-version", id: `bible-v${commit.toVersion ?? action.authorityRevision + 1}`, summary: "The Bible edit completed." } }
        : null;
    },
  };

  const sceneProjection = async (intent: ConversationActionPrepareIntent, payload: WorldChatPreparedAction) => {
    const action = WorldChatSceneActionSchema.parse(payload);
    await applySceneEdits(store, {
      entryContext: { kind: "scene", productionId: action.productionId, sceneId: action.sceneId },
      edits: [action.edit],
      baseVersion: action.baseVersion,
      dryRun: true,
    });
    const production = store.getBundle().productions.find((one) => one.meta.id === action.productionId);
    const before = production?.scenes.find((one) => one.id === action.sceneId)?.title ?? null;
    await writePreparation(store, "scene", intent.actionId, action);
    return {
      authority: { kind: "scene-store" as const, id: intent.actionId },
      authorityRevision: action.baseVersion,
      shown: {
        title: "Rename the scene",
        consequence: "Changes the scene title and versions the scene.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change" as const,
        body: {
          family: "authored-diff" as const,
          fields: [{ label: "Title", before, after: action.edit.title }],
          conflicts: [],
          openChoices: [],
        },
      },
    };
  };
  const scene: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-scene-edit",
    prepare: ({ intent, payload }) => sceneProjection(intent, WorldChatSceneActionSchema.parse(payload)),
    recoverPreparation: async (intent) => {
      const payload = await readPreparation(store, "scene", intent);
      return payload ? sceneProjection(intent, payload) : null;
    },
    abandonPreparation: (intent) => removePreparation(store, "scene", intent.actionId),
    validate: async (action) => {
      const prepared = await readPreparation(store, "scene", action);
      if (!prepared) return { ok: false, reason: "blocked", detail: "The prepared scene edit is unavailable." };
      const input = WorldChatSceneActionSchema.parse(prepared);
      const current = store.getBundle().productions
        .find((one) => one.meta.id === input.productionId)?.scenes.find((one) => one.id === input.sceneId)?.version;
      return current === input.baseVersion
        ? { ok: true }
        : { ok: false, reason: "stale", detail: "The scene changed after this rename was prepared." };
    },
    execute: async (action) => {
      const prepared = WorldChatSceneActionSchema.parse(await readPreparation(store, "scene", action));
      await applySceneEdits(store, {
        entryContext: { kind: "scene", productionId: prepared.productionId, sceneId: prepared.sceneId },
        edits: [prepared.edit],
        baseVersion: prepared.baseVersion,
        requestId: action.actionId,
      });
      await removePreparation(store, "scene", action.actionId);
      return {
        status: "completed",
        receipt: { kind: "scene-version", id: `${prepared.sceneId}-v${prepared.baseVersion + 1}`, summary: `The scene was renamed at v${prepared.baseVersion + 1}.` },
      };
    },
    deny: (action) => removePreparation(store, "scene", action.actionId),
    reconcile: async (action) => {
      const commit = await committedAction(store, action.actionId);
      return commit
        ? { status: "completed", receipt: { kind: "scene-version", id: commit.commitId, summary: "The scene rename completed." } }
        : null;
    },
  };

  const editorProjection = (
    intent: ConversationActionPrepareIntent,
    request: Pick<ReturnType<typeof editorRequestForAction> extends Promise<infer T> ? NonNullable<T> : never, "id" | "productionId" | "summary" | "commands" | "baseRevision">,
  ): PreparedConversationActionAuthority => {
    const preview = previewProductionEditorRequest(store, request.productionId, { summary: request.summary, commands: request.commands }, now());
    if (!preview.ok) throw new Error(`The editor request can no longer be previewed: ${preview.reason}`);
    const result = [request.summary, ...describeEditorRequestDigest(preview.digest, preview.timeline.frameRate)].join("\n");
    return {
      authority: { kind: "timeline", id: request.id },
      authorityRevision: request.baseRevision ?? 0,
      shown: {
        title: request.summary.slice(0, 200),
        consequence: "Applies every shown effect atomically as one timeline revision and one Undo entry.",
        affectedTargets: [...intent.targets],
        ripples: [],
        permissionReason: "authored-change",
        productionPreview: productionEditorCardPreview(store, request.productionId, { summary: request.summary, commands: request.commands }, now()),
        body: {
          family: "command",
          commands: preview.digest.effects.map((effect) => ({
            label: effect.label.slice(0, 200),
            ...(effect.detail !== undefined ? { detail: clipped(effect.detail, 4_000) ?? undefined } : {}),
          })),
          expectedResult: clipped(result, 4_000) ?? request.summary.slice(0, 4_000),
          undoAvailable: true,
          pictureStrip: preview.timeline.tracks.filter(t => t.kind === "picture").flatMap(t => [...t.clips].sort((a,b) => a.startFrame - b.startFrame).map(c => ({ id: c.id, label: (c.source.label ?? c.id).slice(0,500), startFrame: c.startFrame, durationFrames: c.durationFrames }))),
        },
      },
    };
  };
  const editor: ConversationActionAuthorityAdapter = {
    actionKind: "world-chat-editor-request",
    prepare: async ({ intent, payload }) => {
      const action = WorldChatEditorRequestActionSchema.parse(payload);
      await store.ensureSchemaVersion(PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION, "production-timeline-card-preview");
      const [request] = await stageEditorRequests(store, {
        conversationId: intent.conversationId,
        actionId: intent.actionId,
        entryContext: { kind: "production", productionId: action.productionId },
        requests: [action.request],
        now: now(),
      });
      if (!request) throw new Error("The editor request was not staged.");
      return editorProjection(intent, request);
    },
    recoverPreparation: async (intent) => {
      const action = await editorRequestForAction(store, intent.actionId);
      if (!action) return null;
      await store.ensureSchemaVersion(PRODUCTION_TIMELINE_CARD_SCHEMA_VERSION, "production-timeline-card-preview");
      return editorProjection(intent, action);
    },
    abandonPreparation: async (intent) => {
      const request = await editorRequestForAction(store, intent.actionId);
      if (!request || request.status !== "pending") return;
      await decideEditorRequest(store, {
        productionId: request.productionId,
        requestId: request.id,
        decision: "reject",
        now: now(),
      });
    },
    validate: async (action) => {
      const current = observationsCurrent(store, action);
      if (!current.ok) return current;
      const checked = await validateEditorRequest(store, action.productionId!, action.authority.id);
      return checked.ok
        ? { ok: true }
        : { ok: false, reason: checked.stale ? "stale" : "blocked", detail: checked.detail };
    },
    execute: async (action) => {
      const request = await decideEditorRequest(store, {
        productionId: action.productionId!,
        requestId: action.authority.id,
        decision: "accept",
        now: now(),
      });
      return {
        status: "completed",
        receipt: { kind: "editor-request", id: request.id, summary: `The timeline request completed at revision ${request.resultRevision}.` },
      };
    },
    deny: async (action) => {
      const current = await readEditorRequest(store, action.productionId!, action.authority.id);
      if (!current || current.status !== "pending") return;
      await decideEditorRequest(store, {
        productionId: action.productionId!,
        requestId: action.authority.id,
        decision: "reject",
        now: now(),
      });
    },
    reconcile: async (action) => {
      const request = await readEditorRequest(store, action.productionId!, action.authority.id);
      if (request?.status === "accepted") {
        return { status: "completed", receipt: { kind: "editor-request", id: request.id, summary: "The timeline request completed." } };
      }
      if (request?.status === "rejected") return { status: "cancelled", detail: "The editor request was rejected outside this card." };
      if (request?.status === "stale") return { status: "stale", detail: request.reason ?? "The editor request became stale." };
      return null;
    },
  };

  const proposalBacked = <T extends WorldChatPreparedAction>(
    actionKind: string,
    parse: (value: unknown) => T,
    stage: (
      intent: ConversationActionPrepareIntent,
      payload: T,
      precondition: WorldStatePrecondition,
    ) => Promise<{ id: string }>,
  ): ConversationActionAuthorityAdapter => ({
    actionKind,
    prepare: async ({ intent, payload }) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      const current = observationsCurrent(store, intent);
      // Said as it is (issue 1883): a read gone stale is Arke's to read again, not an unknown failure.
      if (!current.ok) throw new ConversationActionPreparationError(current.detail);
      const staged = await stage(intent, parse(payload), observationPrecondition(store, intent));
      return proposalProjection(store, gate, intent, staged.id);
    },
    recoverPreparation: async (intent) => {
      if (!gate) return null;
      const current = observationsCurrent(store, intent);
      if (!current.ok) throw new Error(current.detail);
      const found = (await gate.listOpen()).filter((candidate) => candidate.source === `world-chat-action:${intent.actionId}`);
      return found.length === 1 ? proposalProjection(store, gate, intent, found[0]!.id) : null;
    },
    abandonPreparation: async (intent) => {
      if (!gate) return;
      const found = (await gate.listOpen()).filter((candidate) => candidate.source === `world-chat-action:${intent.actionId}`);
      for (const candidate of found) await gate.discard(candidate.id);
    },
    validate: async (action) => {
      if (!gate) return { ok: false, reason: "blocked", detail: "The proposal authority is unavailable." };
      const current = observationsCurrent(store, action);
      // An accepted sibling can move the story/chapters collection without changing this draft.
      // Keep that draft for an explicit native review; chat approval still requires its reads.
      const canReviewSaved = STORY_PROPOSAL_KINDS.includes(action.actionKind)
        && observationsCurrent(store, savedStoryReviewObservations(action)).ok;
      // A sheet card has no saved review to fall back on, so its siblings are asked first: their
      // landing is the one move of the sheets read that keeps it, and anything else discards it as
      // before (issue 3213).
      const relaxedSheets = !current.ok && SHEET_PROPOSAL_KINDS.includes(action.actionKind) ? await siblingSheetObservations(store, action) : undefined;
      const sheetSiblings = relaxedSheets !== undefined && observationsCurrent(store, relaxedSheets).ok;
      if (!current.ok && !canReviewSaved && !sheetSiblings) {
        await gate.discard(action.authority.id);
        return current;
      }
      const checked = await gate.validatePending(action.authority.id, action.authorityRevision);
      if (!checked.ok && checked.stale) await gate.discard(action.authority.id);
      if (!checked.ok) {
        return { ok: false, reason: checked.stale ? "stale" : "blocked", detail: checked.detail };
      }
      // Older pending bindings have no count fields. Keep their original preview format so
      // upgrading does not mistake an unchanged draft for a stale one and discard it.
      const currentProjection = await proposalProjection(store, gate, action, action.authority.id, false, measuredChapterWords(action).length > 0);
      if (conversationActionDigest(currentProjection.shown) !== action.previewDigest) {
        await gate.discard(action.authority.id);
        return { ok: false, reason: "stale", detail: "The proposal preview changed after this card was prepared." };
      }
      if (sheetSiblings && sheetIdTaken(store, await gate.readManifest(action.authority.id))) {
        await gate.discard(action.authority.id);
        return { ok: false, reason: "stale", detail: SHEET_ID_TAKEN };
      }
      // ...unless the move was its own turn's: a card Arke offered beside this one, approved first, is
      // no reason to send the author to a full review (turn 270e, round 95).
      if (!current.ok && !sheetSiblings && !await siblingAccepted(store, action)) return { ok: false, reason: "blocked", detail: "Story context changed. Review the saved proposal before accepting. No regeneration is needed." };
      return { ok: true };
    },
    execute: async (action) => {
      if (!gate) return { status: "failed", detail: "The proposal authority is unavailable." };
      const proposal = await gate.readManifest(action.authority.id);
      // Only story and sheet cards have siblings; every other kind keeps its full precondition.
      const relaxed = SHEET_PROPOSAL_KINDS.includes(action.actionKind)
        ? await siblingSheetObservations(store, action)
        : STORY_PROPOSAL_KINDS.includes(action.actionKind) && await siblingAccepted(store, action) ? savedStoryReviewObservations(action) : undefined;
      // Read after the fence, so a sibling landing later fails the precondition instead.
      if (relaxed && SHEET_PROPOSAL_KINDS.includes(action.actionKind) && sheetIdTaken(store, proposal)) {
        await gate.discard(proposal.id);
        return { status: "stale", detail: SHEET_ID_TAKEN };
      }
      const outcome = await gate.accept(proposal.id, {
        precondition: observationPrecondition(store, relaxed ?? action),
      }).catch((error): AcceptOutcome => {
        if (error instanceof WorldStateStaleError) {
          return { status: "stale", stalePaths: [], detail: error.detail };
        }
        throw error;
      });
      if (landed(outcome)) {
        const id = outcome.status === "accepted" ? outcome.result.commitId : proposal.id;
        return {
          status: "completed",
          receipt: {
            kind: "proposal",
            id,
            summary: outcome.status === "accepted" ? "The reviewed world change was accepted." : "The world already contained this change.",
          },
        };
      }
      await gate.discard(proposal.id);
      return outcome.status === "stale" || outcome.status === "needs-reconfirm"
        ? { status: "stale", detail: explainAcceptRefusal(outcome) }
        : { status: "failed", detail: explainAcceptRefusal(outcome) };
    },
    deny: async (action) => {
      if (!gate) return;
      await gate.discard(action.authority.id).catch(() => {});
    },
    reconcile: async (action) => {
      if (!gate) return null;
      if ((await gate.listOpen()).some((candidate) => candidate.id === action.authority.id)) return null;
      const settled = await settledProposal(store, action.authority.id);
      return settled
        ? { status: "completed", receipt: { kind: "proposal", ...settled } }
        : { status: "cancelled", detail: "The proposal was discarded outside this card." };
    },
  });

  const direct = <T extends WorldChatPreparedAction>(
    actionKind: string,
    parse: (value: unknown) => T,
    project: (intent: ConversationActionPrepareIntent, payload: T) => Promise<PreparedConversationActionAuthority>,
    execute: (
      payload: T,
      action: ConversationActionCard,
      precondition: WorldStatePrecondition,
    ) => Promise<CommitResult>,
    receipt: (result: CommitResult | null) => ConversationActionReceipt,
    undo?: (action: ConversationActionCard) => { readonly kind: string; readonly id: string } | null,
  ): ConversationActionAuthorityAdapter => ({
    actionKind,
    prepare: async ({ intent, payload }) => {
      const current = observationsCurrent(store, intent);
      if (!current.ok) throw new Error(current.detail);
      return project(intent, parse(payload));
    },
    recoverPreparation: async (intent) => {
      const payload = await readPreparation(store, "world", intent);
      return payload ? project(intent, parse(payload)) : null;
    },
    abandonPreparation: (intent) => removePreparation(store, "world", intent.actionId),
    validate: async (action) => {
      const payload = await readPreparation(store, "world", action);
      if (!payload) return { ok: false, reason: "blocked", detail: "The prepared world change is unavailable." };
      try {
        parse(payload);
      } catch {
        return { ok: false, reason: "blocked", detail: "The prepared world change is invalid." };
      }
      const current = observationsCurrent(store, action);
      if (!current.ok) await removePreparation(store, "world", action.actionId);
      return current;
    },
    execute: async (action) => {
      const existing = await committedAction(store, action.actionId);
      if (existing) {
        await removePreparation(store, "world", action.actionId);
        return { status: "completed", receipt: receipt(null) };
      }
      const payload = parse(await readPreparation(store, "world", action));
      try {
        const result = await execute(payload, action, observationPrecondition(store, action));
        await removePreparation(store, "world", action.actionId);
        return { status: "completed", receipt: receipt(result) };
      } catch (error) {
        if (error instanceof WorldStateStaleError || error instanceof CommitStaleError) {
          await removePreparation(store, "world", action.actionId);
          return {
            status: "stale",
            detail: error instanceof WorldStateStaleError ? error.detail : describeCoordinatorError(error),
          };
        }
        throw error;
      }
    },
    deny: (action) => removePreparation(store, "world", action.actionId),
    reconcile: async (action) => {
      const committed = await committedAction(store, action.actionId);
      return committed ? { status: "completed", receipt: receipt(null) } : null;
    },
    ...(undo ? { undo } : {}),
  });

  const sharedResource = (actionKind: WorldChatPreparedAction["kind"]): ConversationActionAuthorityAdapter => {
    const abandon = async (id: string) => {
      await deps.generationQuotes?.abandon(id);
      await deps.productionGenerationQuotes?.abandon(id);
      await deps.productionAudioQuotes?.abandon(id);
      await deps.productionBatchQuotes?.abandon(id);
      await deps.productionTakeFiling?.abandon(id);
      await deps.buildGenerationQuotes?.abandon(id);
      await deps.benchGenerationQuotes?.abandon(id);
      await removePreparation(store, "world", id);
    };
    const parse = (value: unknown): WorldChatPreparedAction => {
      const payload = WorldChatPreparedActionSchema.parse(value);
      if (payload.kind !== actionKind) throw new Error("The prepared shared-resource action has the wrong kind.");
      return payload;
    };
    return {
      actionKind,
      ...(actionKind === "world-chat-production-take-generation" ? { obsoletePermissionReasons: ["authored-change" as const] } : {}),
      prepare: async ({ intent, payload }) => {
        const input = parse(payload);
        const current = observationsCurrent(store, preparationObservations(input, intent), deps);
        if (!current.ok) throw new Error(current.detail);
        await refuseBlockedShotDeletion(store, intent, input);
        return sharedResourceProjection(store, intent, input, deps);
      },
      recoverPreparation: async (intent) => {
        const payload = await readPreparation(store, "world", intent);
        if (!payload) return null;
        const input = parse(payload);
        const current = observationsCurrent(store, preparationObservations(input, intent), deps);
        if (!current.ok) throw new Error(current.detail);
        await refuseBlockedShotDeletion(store, intent, input);
        return sharedResourceProjection(store, intent, input, deps);
      },
      abandonPreparation: (intent) => abandon(intent.actionId),
      ...(actionKind === "world-chat-production-timeline-transcribe" ? { settleFailed: (action: ConversationActionCard) => removePreparation(store, "world", action.actionId) } : {}),
      validate: async (action) => {
        const payload = await readPreparation(store, "world", action);
        if (!payload) return { ok: false, reason: "blocked", detail: "The prepared shared-resource action is unavailable." };
        // A card prepared before this policy was introduced may still be pending on disk.
        if ("action" in payload) {
          const refusal = actionPolicyRefusal(store, payload.action);
          if (refusal) return { ok: false, reason: "blocked", detail: refusal };
        }
        const input = parse(payload);
        const expected = approvalObservations(input, action);
        const current = observationsCurrent(store, expected, deps);
        if (!current.ok) {
          await removePreparation(store, "world", action.actionId);
          return current;
        }
        let projection: PreparedConversationActionAuthority;
        try {
          const dependencyChanged = dependencyScenesCurrent(store, input);
          if (dependencyChanged) throw new Error(dependencyChanged);
          if (input.kind === "world-chat-production-scene-command" && input.scenePlan) {
            const scene = store.getBundle().productions.find(p => p.meta.id === input.action.productionId)?.scenes.find(s => s.id === input.action.sceneId);
            if (!scene || !isDeepStrictEqual(scene, input.scenePlan.before) || !isDeepStrictEqual(
              sceneCommandBatchCandidate(store.getBundle(), input.action.productionId, scene, sceneActionCommands(input.action).map(sceneCommandFrom),
                plannedShotIds(input.scenePlan.before, input.scenePlan.after)), input.scenePlan.after)) {
              throw new Error("The dependency result or fixed shot identities differ from this preview.");
            }
          }
          projection = await sharedResourceProjection(store, action, input, deps);
        } catch {
          await removePreparation(store, "world", action.actionId);
          return { ok: false, reason: "stale", detail: "The shared resource changed after this card was prepared." };
        }
        if (projection.approvalBlockedReason) {
          return { ok: false, reason: "blocked", detail: projection.approvalBlockedReason };
        }
        if ((input.kind === "world-chat-production-place-plan" || input.kind === "world-chat-production-place-plan-remove") && projection.authority.id !== action.authority.id) {
          await removePreparation(store, "world", action.actionId);
          return { ok: false, reason: "stale", detail: "The location Plan or a scene sharing its set changed after review." };
        }
        if (conversationActionDigest(projection.shown) !== action.previewDigest && !chainedReviewPreviewHolds(action, projection.shown)) {
          await removePreparation(store, "world", action.actionId);
          return { ok: false, reason: "stale", detail: "The action preview changed after this card was prepared." };
        }
        return { ok: true };
      },
      execute: async (action) => {
        const payload = parse(await readPreparation(store, "world", action));
        try {
          const outcome = await executeSharedResource(
            store,
            gate,
            payload,
            action,
            () => dependencyScenesCurrent(store, payload) ?? observationPrecondition(store, approvalObservations(payload, action), deps)(),
            now,
            deps,
          );
          if (outcome.status !== "awaiting-host") {
            await removePreparation(store, "world", action.actionId);
          }
          return outcome;
        } catch (error) {
          if (error instanceof WorldStateStaleError || error instanceof CommitStaleError) {
            await removePreparation(store, "world", action.actionId);
            return {
              status: "stale",
              detail: error instanceof WorldStateStaleError ? error.detail : describeCoordinatorError(error),
            };
          }
          throw error;
        }
      },
      deny: (action) => abandon(action.actionId),
      reconcile: async (action) => {
        if (action.actionKind === "world-chat-chapter-review") {
          const prepared = WorldChatChapterReviewActionSchema.safeParse(await readPreparation(store, "world", action));
          if (!prepared.success) return null;
          const payload = prepared.data;
          const result = await deps.reconcileChapterReview?.(payload.action.productionId, payload.action.chapterId, action.actionId);
          return result ? { status: "completed", receipt: { kind: "chapter-review", id: result.id, summary: result.summary } } : null;
        }
        if (["world-chat-production-timeline-operation", "world-chat-production-timeline-transcribe"].includes(action.actionKind) && action.status !== "pending") {
          const committed = await committedAction(store, action.actionId);
          if (committed) {
            const payload = await readPreparation(store, "world", action);
            const digest = historyDigestFromCommitSource(committed.source) ?? (payload && "historyEntryDigest" in payload ? payload.historyEntryDigest : undefined);
            return { status: "completed", receipt: { kind: digest ? "timeline-history" : "timeline-command", id: action.actionId, ...(digest ? { digest } : {}), summary: "The approved timeline operation is durable." } };
          }
        }
        if (["world-chat-production-frame-run-pause", "world-chat-production-frame-run-cancel", "world-chat-production-plan-cancel"].includes(action.actionKind)) return deps.productionBatchControls?.reconcile(action) ?? null;
        if (action.actionKind === "world-chat-production-take-file") {
          const filed = await deps.productionTakeFiling?.reconcile(action.actionId);
          if (filed) return { status: "completed", receipt: { kind: "production-take-file", id: filed.productionTakeIds[0]!, summary: "The Bench take was filed and accepted on the reviewed shot." } };
        }
        if (action.actionKind === "world-chat-production-frame-run-start" || action.actionKind === "world-chat-production-frame-run-resume" || action.actionKind === "world-chat-production-frame-run-retry-step" || action.actionKind === "world-chat-production-frame-run-retry-cell" || action.actionKind === "world-chat-production-scene-dispatch") return deps.productionBatchQuotes?.reconcile(action) ?? null;
        if (action.actionKind === "world-chat-production-take-generation") return deps.productionGenerationQuotes?.reconcile(action) ?? null;
        if (action.actionKind === "world-chat-production-audio-generation") return deps.productionAudioQuotes?.reconcile(action) ?? null;
        if (action.actionKind === "world-chat-production-audio-cue" && action.status !== "pending") {
          const payload = WorldChatProductionAudioCueActionSchema.safeParse(await readPreparation(store, "world", action));
          if (payload.success) return executeProductionAudioCue(store, payload.data, action, deps.benchControls, () => null, deps.mediaProbe);
          const request = await editorRequestForAction(store, action.actionId);
          if (request) return { status: "completed", receipt: { kind: "editor-request", id: request.id, summary: "Cue placement staged for human review." } };
        }
        if (action.actionKind === "world-chat-production-performance-command" && action.status !== "pending") {
          const proposal = store.getBundle().proposals.find(value => value.proposal.worldChatOrigins?.some(origin => origin.requestId === action.actionId));
          if (proposal) return { status: "completed", receipt: { kind: "proposal", id: proposal.proposal.id, summary: "Duration proposal staged for human review." } };
          const timeline = store.getBundle().productions.find(value => value.meta.id === action.productionId)?.timeline;
          const placed = timeline?.status === "ready" && [...timeline.timeline.history.undo, ...timeline.timeline.history.redo]
            .some(entry => entry.kind === "change" && entry.requestId === action.actionId);
          const cleared = await committedAction(store, action.actionId);
          if (placed || cleared) {
            await removePreparation(store, "world", action.actionId);
            return { status: "completed", receipt: { kind: "performance-command", id: action.actionId, summary: "The approved performance command completed." } };
          }
        }
        if (action.actionKind === "world-chat-production-routing-traversal" && action.productionId) {
          if (await hasTraversalRequest(store, action.productionId, action.actionId)) {
            await removePreparation(store, "world", action.actionId);
            return {
              status: "completed",
              receipt: { kind: "routing-traversal", id: action.actionId, summary: "The traversal evidence was recorded." },
            };
          }
        }
        if (action.actionKind === "world-chat-production-interactive-export" && action.productionId) {
          if (await interactiveExportCompleted(store, action.productionId, action.authority.id)) {
            await removePreparation(store, "world", action.actionId);
            return {
              status: "completed",
              receipt: { kind: "interactive-export", id: action.authority.id, summary: "The offline interactive package completed." },
            };
          }
        }
        // A run the app closed on is not resumed: what it made stays on the pages, and the card says it stopped.
        if (action.actionKind === "world-chat-production-comic-make" && action.status === "running" && deps.comicMake?.running(action.authority.id) !== true) {
          return { status: "failed", detail: "The app closed during this run. The panels already made are kept." };
        }
        if (action.actionKind === "world-chat-production-cut-export") {
          const record = deps.getExports?.().find((candidate) => candidate.id === action.authority.id);
          if (record?.status === "done") {
            return {
              status: "completed",
              receipt: { kind: "production-export", id: record.id, summary: "The local production export completed." },
            };
          }
          if (record?.status === "cancelled") return { status: "cancelled", detail: "The local production export was cancelled." };
          if (record?.status === "failed") return { status: "failed", detail: "The local production export failed." };
          if (!record && action.status !== "pending") {
            return { status: "failed", detail: "No durable local export result survived restart." };
          }
        }
        if (action.actionKind === "world-chat-production-export-cancel") {
          const record = deps.getExports?.().find((candidate) => candidate.id === action.authority.id);
          if (action.status === "pending" && record?.status !== "running") {
            return { status: "stale", detail: "The target export is no longer running." };
          }
          if (record?.status === "cancelled") {
            return {
              status: "completed",
              receipt: { kind: "export-cancellation", id: record.id, summary: "The export cancellation completed." },
            };
          }
          if (record?.status === "done" || record?.status === "failed") {
            return { status: "stale", detail: "The export finished before cancellation could be reconciled." };
          }
        }
        if (["world-chat-bench-keep", "world-chat-bench-select", "world-chat-bench-discard"].includes(action.actionKind)) return deps.benchControls?.reconcile(action) ?? null;
        if (action.actionKind === "world-chat-bench-generation") {
          if (deps.benchGenerationQuotes) {
            const reconciled = await deps.benchGenerationQuotes.reconcile(action);
            if (reconciled) return reconciled;
          }
          return deps.reconcileBenchGeneration?.(action) ?? null;
        }
        if (action.actionKind === "world-chat-reference-generation" || action.actionKind === "world-chat-image-generation") return deps.generationQuotes?.reconcile(action) ?? null;
        if (action.actionKind === "world-chat-build-item-run") return deps.buildGenerationQuotes?.reconcile(action) ?? null;
        const committed = await committedAction(store, action.actionId);
        if (committed) await removePreparation(store, "world", action.actionId);
        if (committed && (action.actionKind === "world-chat-production-place-plan" || action.actionKind === "world-chat-production-place-plan-remove")) {
          const sheet = action.targets.find(target => target.kind === "sheet");
          return sheet ? completedPlacePlanAction(sheet.id) : null;
        }
        if (committed && action.actionKind === "world-chat-production-stage-playblast") {
          const id = await conversationStagePlayblastArtifact(store, action.actionId, action.productionId, action.targets.find(target => target.kind === "shot")?.id);
          return { status: "completed", receipt: { kind: "stage-playblast", id: id ?? committed.commitId, summary: "The playblast and opening frame were filed and pinned atomically." } };
        }
        return committed
          ? {
              status: "completed",
              receipt: { kind: action.authority.kind, id: committed.commitId, summary: "The shared-resource action completed." },
            }
          : null;
      },
      ...(actionKind === "world-chat-production-stage-construct" ? {
        completeHost: async (action: ConversationActionCard, value: unknown): Promise<ConversationActionExecutionOutcome> => {
          const input = value as { kind?: string; shotId?: string; sceneId?: string; status?: string; detail?: string };
          const prepared = WorldChatProductionStageConstructActionSchema.safeParse(await readPreparation(store, "world", action));
          if (!prepared.success || input.kind !== "stage-constructor-result" || input.shotId !== prepared.data.action.shotId || input.sceneId !== prepared.data.action.sceneId) return { status: "failed", detail: "The Stage construction did not match the approved shot." };
          await removePreparation(store, "world", action.actionId);
          return input.status === "ready" ? { status: "completed", receipt: { kind: "stage-draft", id: action.actionId, summary: "Constructed and inspected an editable Stage draft. Keep applies it." } } : { status: "failed", detail: input.detail ?? "Stage construction stopped." };
        },
      } : {}),
      ...(actionKind === "world-chat-production-stage-playblast"
        ? {
            completeHost: async (action: ConversationActionCard, value: unknown): Promise<ConversationActionExecutionOutcome> => {
              const parsed = ClientMessageSchema.safeParse(value);
              const message = parsed.success ? parsed.data : null;
              if (
                message?.kind !== "conversation-action-stage-playblast-complete" ||
                message.worldId !== action.worldId ||
                message.conversationId !== action.conversationId ||
                message.actionId !== action.actionId
              ) {
                await removePreparation(store, "world", action.actionId);
                return { status: "failed", detail: "The Stage completion did not match this approved action." };
              }
              if (message.status !== "completed") {
                await removePreparation(store, "world", action.actionId);
                return { status: message.status, detail: message.detail ?? "The Stage recording did not complete." };
              }
              const existing = await committedAction(store, action.actionId);
              if (existing) {
                await removePreparation(store, "world", action.actionId);
                return {
                  status: "completed",
                  receipt: {
                    kind: "stage-playblast",
                    id: await conversationStagePlayblastArtifact(store, action.actionId, action.productionId, action.targets.find(target => target.kind === "shot")?.id) ?? existing.commitId,
                    summary: "The playblast and opening frame were already filed and pinned atomically.",
                  },
                };
              }
              const parsedPreparation = WorldChatProductionStagePlayblastActionSchema.safeParse(
                await readPreparation(store, "world", action),
              );
              if (!parsedPreparation.success) {
                await removePreparation(store, "world", action.actionId);
                return { status: "failed", detail: "The prepared Stage action is unavailable." };
              }
              const prepared = parsedPreparation.data;
              if (
                message.productionId !== prepared.action.productionId ||
                message.sceneId !== prepared.action.sceneId ||
                message.shotId !== prepared.action.shotId ||
                message.sceneFile === undefined ||
                message.baseVersion === undefined ||
                message.stagingVersion === undefined ||
                message.durationSec === undefined ||
                message.aspect === undefined ||
                message.sourcePath === undefined ||
                message.openingFrameSourcePath === undefined ||
                message.referenceFrames === undefined
              ) {
                await removePreparation(store, "world", action.actionId);
                return { status: "failed", detail: "The Stage completion was incomplete or named another target." };
              }
              try {
                const outcome = await filePlayblast(store, {
                  productionId: message.productionId,
                  sceneFile: message.sceneFile,
                  sceneId: message.sceneId,
                  baseVersion: message.baseVersion,
                  shotId: message.shotId,
                  stagingVersion: message.stagingVersion,
                  sourcePath: message.sourcePath,
                  openingFrameSourcePath: message.openingFrameSourcePath,
                  referenceFrames: message.referenceFrames,
                  durationSec: message.durationSec,
                  aspect: message.aspect,
                  ...(message.lens !== undefined ? { lens: message.lens } : {}),
                  ...(message.look !== undefined ? { look: message.look } : {}),
                }, {
                  ...(deps.mediaProbe ? { mediaProbe: deps.mediaProbe } : {}),
                  source: `world-chat:${action.conversationId}:${action.actionId}`,
                  requestId: action.actionId,
                  precondition: observationPrecondition(store, action),
                });
                await removePreparation(store, "world", action.actionId);
                return outcome.outcome === "filed"
                  ? {
                      status: "completed",
                      receipt: {
                        kind: "stage-playblast",
                        id: outcome.artifacts[0].id,
                        summary: "The playblast and opening frame were filed and pinned atomically.",
                      },
                    }
                  : { status: "stale", detail: outcome.reason };
              } catch (error) {
                const committed = await committedAction(store, action.actionId);
                await removePreparation(store, "world", action.actionId);
                if (committed) {
                  return {
                    status: "completed",
                    receipt: {
                      kind: "stage-playblast",
                      id: await conversationStagePlayblastArtifact(store, action.actionId, action.productionId, action.targets.find(target => target.kind === "shot")?.id) ?? committed.commitId,
                      summary: "The playblast and opening frame were filed and pinned atomically.",
                    },
                  };
                }
                if (error instanceof WorldStateStaleError || error instanceof CommitStaleError) {
                  return {
                    status: "stale",
                    detail: error instanceof WorldStateStaleError ? error.detail : describeCoordinatorError(error),
                  };
                }
                return { status: "failed", detail: "The host could not file the Stage recording." };
              }
            },
          }
        : {}),
    };
  };

  const sharedResources = [
    "world-chat-prop-authoring",
    "world-chat-prop-reference",
    "world-chat-artifact-import",
    "world-chat-artifact-metadata",
    "world-chat-artifact-extraction",
    "world-chat-artifact-extraction-stop",
    "world-chat-artifact-extraction-review",
    "world-chat-artifact-reference",
    "world-chat-artifact-inbox",
    "world-chat-reference-artifact-use",
    "world-chat-reference-import",
    "world-chat-reference-result-use",
    "world-chat-reference-review",
    "world-chat-reference-change",
    "world-chat-reference-tile-lock",
    "world-chat-reference-compile",
    "world-chat-reference-style",
    "world-chat-reference-generation",
    "world-chat-image-generation",
    "world-chat-build-item-run",
    "world-chat-reference-image-import",
    "world-chat-reference-world-image-result-use",
    "world-chat-reference-master-look-result-use",
    "world-chat-reference-image-discard",
    "world-chat-voice-assignment",
    "world-chat-voice-audition",
    "world-chat-voice-clone",
    "world-chat-voice-clip-review",
    "world-chat-world-archive",
    "world-chat-world-export",
    "world-chat-production-create",
    "world-chat-production-metadata",
    "world-chat-production-model",
    "world-chat-music-track-choose",
    "world-chat-music-track-edit",
    "world-chat-music-sequence-set",
    "world-chat-production-episode-order",
    "world-chat-chapter-review",
    "world-chat-production-voice-pins",
    "world-chat-production-chapter-order",
    "world-chat-production-scene-order",
    "world-chat-production-scene-delete",
    "world-chat-production-scene-restore",
    "world-chat-production-style",
    "world-chat-production-scene-command",
    "world-chat-production-place-plan",
    "world-chat-production-place-plan-remove",
    "world-chat-production-board-compile",
    "world-chat-production-board-export",
    "world-chat-production-take-import",
    "world-chat-production-take-generation",
    "world-chat-production-frame-run-start",
    "world-chat-production-frame-run-pause",
    "world-chat-production-frame-run-resume",
    "world-chat-production-frame-run-cancel",
    "world-chat-production-frame-run-retry-step",
    "world-chat-production-frame-run-retry-cell",
    "world-chat-production-scene-dispatch",
    "world-chat-production-plan-cancel",
    "world-chat-production-take-file",
    "world-chat-production-shot-frame-clear",
    "world-chat-production-take-review",
    "world-chat-production-take-trim",
    "world-chat-production-join-verdicts",
    "world-chat-production-take-looks",
    "world-chat-production-stage-playblast",
    "world-chat-production-stage-construct",
    "world-chat-audio-spine-command",
    "world-chat-production-timeline-operation", "world-chat-production-timeline-transcribe",
    "world-chat-production-audio-generation", "world-chat-production-performance-command", "world-chat-production-audio-cue",
    "world-chat-production-routing",
    "world-chat-production-routing-traversal",
    "world-chat-production-interactive-export",
    "world-chat-production-cut-export",
    "world-chat-production-comic-make",
    "world-chat-production-comic-mode",
    "world-chat-production-comic-export",
    "world-chat-production-export-cancel",
    "world-chat-bench-generation",
    "world-chat-bench-keep", "world-chat-bench-select", "world-chat-bench-discard",
    "world-chat-production-music",
  ] satisfies readonly WorldChatPreparedAction["kind"][];

  const canonAction = proposalBacked(
    "world-chat-canon",
    (value) => WorldChatCanonActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatCanonAction(store, gate, intent, payload, precondition);
    },
  );
  const sheetAction = proposalBacked(
    "world-chat-sheet",
    (value) => WorldChatSheetActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatSheetAction(store, gate, intent, payload, precondition);
    },
  );
  const artDirectionAction = proposalBacked(
    "world-chat-art-direction",
    (value) => WorldChatArtDirectionActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatArtDirectionAction(store, gate, intent, payload, precondition);
    },
  );
  const productionSeries = proposalBacked(
    "world-chat-production-series",
    (value) => WorldChatProductionSeriesActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionOverview = proposalBacked(
    "world-chat-production-overview",
    (value) => WorldChatProductionOverviewActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionProseStyle = proposalBacked(
    "world-chat-production-prose-style",
    (value) => WorldChatProductionProseStyleActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionComicScript = proposalBacked(
    "world-chat-production-comic-script",
    (value) => WorldChatProductionComicScriptActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionEpisodeScript = proposalBacked(
    "world-chat-production-episode-script",
    (value) => WorldChatProductionEpisodeScriptActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionSeason = proposalBacked(
    "world-chat-production-season",
    (value) => WorldChatProductionSeasonActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionEpisode = proposalBacked(
    "world-chat-production-episode",
    (value) => WorldChatProductionEpisodeActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionChapter = proposalBacked(
    "world-chat-production-chapter",
    (value) => WorldChatProductionChapterActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionScene = proposalBacked(
    "world-chat-production-scene",
    (value) => WorldChatProductionSceneActionSchema.parse(value),
    (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      return stageWorldChatProductionAuthoredAction(store, gate, intent, payload, precondition);
    },
  );
  const productionBranchCanon = proposalBacked(
    "world-chat-production-branch-canon",
    (value) => WorldChatProductionBranchCanonActionSchema.parse(value),
    async (intent, payload, precondition) => {
      if (!gate) throw new Error("The proposal authority is unavailable.");
      const production = store.getBundle().productions.find((candidate) => candidate.meta.id === payload.action.productionId);
      const routing = production?.routing;
      if (!production || !routing || !production.scenes.some((scene) => scene.id === payload.action.sceneId)) {
        throw new Error("That branch outcome is no longer in this production.");
      }
      if (payload.action.route[0] !== routing.start || payload.action.route.at(-1) !== payload.action.sceneId) {
        throw new Error("A branch Canon route must run from the routing start to the outcome scene.");
      }
      const disconnected = payload.action.route.slice(1).find((sceneId, index) =>
        !routing.choices.some((choice) => choice.from === payload.action.route[index] && choice.to === sceneId));
      if (disconnected) throw new Error("The branch Canon route is not connected by the current choices.");
      const result = await proposeBranchCanon(store, gate, {
        productionId: production.meta.id,
        sceneId: payload.action.sceneId,
        route: payload.action.route,
        title: payload.action.title,
        body: payload.action.body,
      }, {
        source: `world-chat-action:${intent.actionId}`,
        conversationId: intent.conversationId,
        precondition,
      });
      return { id: result.proposalId };
    },
  );
  const worldMetadata = direct(
    "world-chat-world-metadata",
    (value) => WorldChatWorldMetadataActionSchema.parse(value),
    (intent, payload) => metadataProjection(store, intent, payload),
    (payload, action, precondition) => store.updateWorldMetadata(payload.action.changes, `world-chat:${action.conversationId}`, action.actionId, precondition),
    (result) => ({ kind: "world-metadata", id: result?.commitId ?? "world-metadata", summary: "The world metadata was updated." }),
  );
  const canonRetire = direct(
    "world-chat-canon-retire",
    (value) => WorldChatCanonRetireActionSchema.parse(value),
    (intent, payload) => retirementProjection(store, intent, payload),
    (payload, action, precondition) => store.retire(`canon/${payload.action.entryId}.md`, `world-chat:${action.conversationId}`, action.actionId, precondition),
    (result) => ({ kind: "canon-retirement", id: result?.commitId ?? "canon-retirement", summary: "The Canon entry was retired with its history retained." }),
    (action) => ({ kind: "canon-version", id: `${action.targets[0]!.id}:v${action.authorityRevision}` }),
  );
  const sheetRetire = direct(
    "world-chat-sheet-retire",
    (value) => WorldChatSheetRetireActionSchema.parse(value),
    (intent, payload) => retirementProjection(store, intent, payload),
    (payload, action, precondition) => store.retire(`${sheetDir(payload.action.sheetType)}/${payload.action.sheetId}.md`, `world-chat:${action.conversationId}`, action.actionId, precondition),
    (result) => ({ kind: "sheet-retirement", id: result?.commitId ?? "sheet-retirement", summary: "The sheet was retired with its history retained." }),
    (action) => ({ kind: "sheet-version", id: `${action.targets[0]!.kind}:${action.targets[0]!.id}:v${action.authorityRevision}` }),
  );
  const canonRestore = direct(
    "world-chat-canon-restore",
    (value) => WorldChatCanonRestoreActionSchema.parse(value),
    (intent, payload) => restoreProjection(store, intent, payload),
    (payload, action, precondition) => store.restoreVersion(`canon/${payload.action.entryId}.md`, payload.action.version, `world-chat:${action.conversationId}`, action.actionId, precondition),
    (result) => ({ kind: "canon-version", id: result?.commitId ?? "canon-version", summary: "The selected Canon snapshot was restored as a new revision." }),
  );
  const sheetRestore = direct(
    "world-chat-sheet-restore",
    (value) => WorldChatSheetRestoreActionSchema.parse(value),
    (intent, payload) => restoreProjection(store, intent, payload),
    (payload, action, precondition) => store.restoreVersion(`${sheetDir(payload.action.sheetType)}/${payload.action.sheetId}.md`, payload.action.version, `world-chat:${action.conversationId}`, action.actionId, precondition),
    (result) => ({ kind: "sheet-version", id: result?.commitId ?? "sheet-version", summary: "The selected sheet snapshot was restored as a new version." }),
  );
  const artDirectionRestore = direct(
    "world-chat-art-direction-restore",
    (value) => WorldChatArtDirectionRestoreActionSchema.parse(value),
    (intent, payload) => restoreProjection(store, intent, payload),
    (payload, action, precondition) => store.restoreVersion(ART_DIRECTION_PATH, payload.action.version, `world-chat:${action.conversationId}`, action.actionId, precondition),
    (result) => ({ kind: "art-direction-version", id: result?.commitId ?? "art-direction-version", summary: "The selected art direction was restored as a new version." }),
  );

  // Every authority here refuses through the same classes, so each card reads them the same way
  // (issue 3135): a deletion its authority refused said only that the authority had failed.
  return [
    proposal,
    bible,
    scene,
    editor,
    audioStudioProposalConversationAdapter(store, deps.audioStudioOptions, deps.audioStudioChanged),
    effectProposalConversationAdapter(store, deps.effectDependencies, now),
    transitionProposalConversationAdapter(store, deps.effectDependencies),
    pictureProposalConversationAdapter(store, deps.effectDependencies),
    worldMetadata,
    canonAction,
    canonRetire,
    canonRestore,
    sheetAction,
    sheetRetire,
    sheetRestore,
    artDirectionAction,
    artDirectionRestore,
    productionSeries,
    productionOverview,
    productionProseStyle,
    productionEpisodeScript,
    productionComicScript,
    productionSeason,
    productionEpisode,
    productionChapter,
    productionScene,
    productionBranchCanon,
    ...sharedResources.map(sharedResource),
  ].map((adapter) => ({ ...adapter, refusal: describeRefusal }));
}

async function saveProposalPoint(
  store: WorldStore,
  gate: ProposalManager,
  intent: ConversationActionPrepareIntent,
  candidate: { candidateId: string; revision: number },
  members: readonly { candidateId: string; revision: number }[],
  now: () => string,
): Promise<string> {
  const { savePoint } = await import("./wrapup.js");
  const staged = await savePoint({
    store,
    gate,
    conversationId: intent.conversationId,
    requestId: intent.actionId,
    candidateId: candidate.candidateId,
    expectedCandidateRevision: candidate.revision,
    expectedGroupRevisions: [...members],
    // A card's members are its group's or, for shots settled together, the shots (issue 3087).
    together: [...members],
    now,
  });
  if (staged.proposalIds.length !== 1) throw new Error("A conversation action must bind one proposal authority.");
  return staged.proposalIds[0]!;
}

export async function stageConstructionHandoff(store: WorldStore, action: ConversationActionCard) {
  const parsed = WorldChatProductionStageConstructActionSchema.safeParse(await readPreparation(store, "world", action));
  return parsed.success ? parsed.data.action : null;
}
