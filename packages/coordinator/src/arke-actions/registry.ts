import { AgentFileInboxPayloadSchema, AgentSetupInstallActionSchema, AgentStandingApprovalActionSchema, AgentUseFiledPicturePayloadSchema, WorldChatChapterReviewActionSchema, WorldChatProductionJoinVerdictsActionSchema, WorldChatProductionVoicePinsActionSchema } from "@arke-studio/contracts";
import { WorldChatProductionTakeLooksActionSchema } from "@arke-studio/contracts";
import { ProductionAudioStudioProposeModelActionSchema, WorldChatAudioStudioProposalActionSchema, ProductionPicturesProposeModelActionSchema, WorldChatPictureProposalActionSchema } from "@arke-studio/contracts";
import { ProductionTimelineModelActionSchema, WorldChatProductionTimelineActionSchema, WorldChatProductionTimelineTranscribeActionSchema,
  ProductionTransitionsProposeModelActionSchema, WorldChatTransitionProposalActionSchema, ProductionEffectsProposeModelActionSchema, WorldChatEffectProposalActionSchema } from "@arke-studio/contracts";
import { WorldChatBenchKeepActionSchema, WorldChatBenchSelectActionSchema, WorldChatBenchDiscardActionSchema } from "@arke-studio/contracts";
import { WorldChatProductionAudioGenerationActionSchema, WorldChatProductionPerformanceActionSchema, WorldChatProductionAudioCueActionSchema,
  ProductionAudioGenerationModelActionSchema, ProductionPerformanceModelActionSchema, ProductionAudioEditModelActionSchema, ProductionAudioCueModelActionSchema } from "@arke-studio/contracts";
import { WorldChatProductionStageConstructActionSchema, WorldChatPropAuthoringActionSchema, WorldChatPropReferenceActionSchema } from "@arke-studio/contracts";
import {
  ClientMessageSchema,
  CanonIdSchema,
  BIBLE_EDIT_BOUNDS,
  ChatSceneCommandSchema,
  ModelEditorRequestSchema,
  BenchGenerationModelActionSchema,
  AudioSpineModelActionSchema,
  WorldChatBibleActionSchema,
  WorldChatEditorRequestActionSchema,
  WorldChatProposalActionSchema,
  WorldChatSceneActionSchema,
  WorldChatArtDirectionActionSchema,
  WorldChatArtDirectionRestoreActionSchema,
  WorldChatArtifactExtractionActionSchema,
  WorldChatArtifactExtractionReviewActionSchema,
  WorldChatArtifactExtractionStopActionSchema,
  WorldChatArtifactImportActionSchema,
  WorldChatArtifactMetadataActionSchema,
  WorldChatArtifactReferenceActionSchema,
  WorldChatCanonActionSchema,
  WorldChatCanonRestoreActionSchema,
  WorldChatCanonRetireActionSchema,
  WorldChatProductionChapterActionSchema,
  WorldChatProductionChapterOrderActionSchema,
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
  WorldChatProductionSceneActionSchema,
  WorldChatProductionSceneDeleteActionSchema,
  WorldChatProductionSceneOrderActionSchema,
  WorldChatProductionSceneRestoreActionSchema,
  WorldChatProductionSeasonActionSchema,
  WorldChatProductionSeriesActionSchema,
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
  WorldChatProductionStagePlayblastActionSchema,
  WorldChatProductionRoutingActionSchema,
  WorldChatProductionTraversalActionSchema,
  WorldChatProductionBranchCanonActionSchema,
  WorldChatProductionInteractiveExportActionSchema,
  WorldChatProductionCutExportActionSchema,
  WorldChatProductionComicMakeActionSchema,
  WorldChatProductionComicModeActionSchema,
  WorldChatProductionComicExportActionSchema,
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
  WorldChatSheetActionSchema,
  WorldChatSheetRestoreActionSchema,
  WorldChatSheetRetireActionSchema,
  WorldChatVoiceAssignmentActionSchema,
  WorldChatVoiceAuditionActionSchema,
  WorldChatVoiceCloneActionSchema,
  WorldChatVoiceClipReviewActionSchema,
  WorldChatWorldArchiveActionSchema,
  WorldChatWorldExportActionSchema,
  WorldChatWorldMetadataActionSchema,
  WorldChatAudioSpineActionSchema,
  WorldChatProductionMusicActionSchema,
  WorldChatBenchGenerationActionSchema,
  ProductionRoutingModelActionSchema,
  ProductionTraversalModelActionSchema,
  ProductionBranchCanonModelActionSchema,
  ProductionInteractiveExportModelActionSchema,
  ProductionCutExportModelActionSchema,
  ProductionComicMakeModelActionSchema,
  ProductionComicModeModelActionSchema,
  ProductionComicExportModelActionSchema,
  ProductionExportCancelModelActionSchema,
  ProductionBoardExportModelActionSchema,
  type ArkeActionAuthority,
  type ArkeActionScope,
  type ArkeActionSupport,
  type ArkeBlockingSeam,
  type ArkeCardFamily,
  type ArkeClientCommandDescriptor,
  type ArkeCommandClassification,
  type ArkePermissionReason,
  type ArkeReadRequirement,
  type ArkeSupportedClientCommand,
  type ClientMessageKind,
  type ClientMessageOfKind,
  type ModelWorldChatAction,
} from "@arke-studio/contracts";
import { z } from "zod";

type SupportedMetadata = Omit<ArkeSupportedClientCommand<ClientMessageKind>, "kind" | "schema" | "reachedBy" | "conversationSchema">;
type ExcludedMetadata = {
  readonly classification: Exclude<ArkeCommandClassification, "supported-by-arke">;
  readonly reason: string;
  readonly inThreadCard?: "plan" | "stage" | "voice-sample" | "proposal" | "editor-request" | "extraction" | "performance";
};
type CommandMetadata = SupportedMetadata | ExcludedMetadata;

const AVAILABLE = { state: "available" } as const;

function blocked(blockingSeams: readonly ArkeBlockingSeam[], reason: string) {
  return { state: "blocked", blockingSeams, reason } as const;
}

function action(
  scope: ArkeActionScope,
  cardFamily: ArkeCardFamily,
  authority: ArkeActionAuthority,
  permissionReason: ArkePermissionReason,
  requiredReads: readonly ArkeReadRequirement[],
  support: Partial<ArkeActionSupport> = {},
): SupportedMetadata {
  return {
    classification: "supported-by-arke",
    scope,
    cardFamily,
    authority,
    permissionReason,
    requiredReads,
    support: {
      preparation: support.preparation ?? AVAILABLE,
      reads: support.reads ?? AVAILABLE,
      execution: support.execution ?? AVAILABLE,
    },
  };
}

const readOnly = (reason: string): ExcludedMetadata => ({ classification: "read-only", reason });
const humanOnly = (reason: string, inThreadCard?: ExcludedMetadata["inThreadCard"]): ExcludedMetadata => ({
  classification: "human-only-control-plane",
  reason,
  ...(inThreadCard ? { inThreadCard } : {}),
});
const globalOnly = (reason: string): ExcludedMetadata => ({
  classification: "out-of-scope-global",
  reason,
});

const QUERY = "This command retrieves or projects state and does not mutate a creative target.";
const HUMAN_DECISION = "This is a user decision, approval, recovery, or conversation control; Arke cannot invoke it.";
const GLOBAL_OPERATION = "This changes application, account, credential, installation, or pre-world state outside an open world.";
const RECURSIVE_AGENT = "This launches or controls another authoring turn; Arke must propose the underlying typed change instead.";
const GENERATION_QUOTE = blocked(
  ["durable-generation-quote"],
  "A durable coordinator-owned quote and permission-card binding are required before this generation can be prepared.",
);
const SHEET_TARGET = blocked(
  ["typed-sheet-target"],
  "The client command still targets a sheet by path; a typed sheet kind and id seam is required for Arke.",
);
const MEDIA_TARGET = blocked(
  ["typed-media-target"],
  "The client command still selects media by a free filename; a typed candidate or artifact id seam is required for Arke.",
);
const SCENE_TARGET = blocked(
  ["typed-scene-target"],
  "The client command still targets a scene file directly; a typed scene id seam is required for Arke.",
);
const CHAPTER_TARGET = blocked(
  ["typed-chapter-target"],
  "The client command still targets chapter files directly; a typed chapter id seam is required for Arke.",
);
const ARTIFACT_SOURCE = blocked(
  ["typed-artifact-source"],
  "The client command carries a host path; Arke requires a picker-mediated or already-filed artifact id seam.",
);
const COMPLETE_TIMELINE_READ = AVAILABLE;

/**
 * The explicit parity fixture. Every ClientMessage discriminator appears once, even when the
 * honest answer is that it is read-only, global, or reserved for the person at the controls.
 */
const CLIENT_COMMAND_METADATA = {
  "check-onboarding": globalOnly(GLOBAL_OPERATION),
  "import-world": globalOnly(GLOBAL_OPERATION),
  "save-onboarding": globalOnly(GLOBAL_OPERATION),
  "chapter-review-start": action("production", "command", "production-store", "external-network-action", ["chapters"]),
  "chapter-review-read": readOnly("Reads retained chapter review findings."),
  "chapter-review-preflight": readOnly("Checks chapter review models and source coverage without inference."),
  "chapter-review-cancel": humanOnly("Stopping specialist work belongs to the person."),
  "chapter-review-recheck": humanOnly("The author chooses whether to spend a call rechecking an edited passage."),
  "chapter-review-rewrite": humanOnly("The author requests a proposed rewrite and its prose check."),
  "chapter-review-decide": humanOnly("Accepting intentional ambiguity or dismissing a finding belongs to the person."),
  "manuscript-review-start": humanOnly("A full manuscript review requires the author's explicit request."),
  "manuscript-review-read": readOnly("Reads retained manuscript review reports and history."),
  "manuscript-review-resume": humanOnly("Continuing unstarted paid review stages belongs to the person."),
  "manuscript-review-cancel": humanOnly("Stopping a manuscript review belongs to the person."),
  "manuscript-review-decide": humanOnly("Editorial decisions belong to the author."),
  "manuscript-review-export": humanOnly("Exporting the private report belongs to the author."),
  hello: readOnly("Transport handshake handled before coordinator dispatch."),
  "open-world": readOnly("Opens an existing world for reading; it does not alter that world."),
  "create-world": globalOnly("World creation happens before there is an open-world scope for Arke."),
  "read-sheet-section": readOnly(QUERY),
  "read-sheet-page": readOnly(QUERY),
  "read-bible-section": readOnly(QUERY),
  "read-prose": readOnly(QUERY),
  "read-prose-page": readOnly(QUERY),
  "stop-prose-page": readOnly(QUERY),
  "generate-world-image": action("world", "generation", "job-queue", "spend-and-compute", ["world-metadata", "art-direction"]),
  "upload-world-image": action("world", "host-action", "host", "host-file-access", ["world-metadata"]),
  "use-world-image": action("world", "authored-diff", "world-store", "authored-change", ["world-metadata", "references"], { preparation: MEDIA_TARGET }),
  "discard-world-image": action("world", "destructive", "world-store", "destructive-change", ["world-metadata", "references"]),
  "generate-master-look": action("world", "generation", "job-queue", "spend-and-compute", ["art-direction", "references"]),
  "browse-reference-images": readOnly("Lists image files without opening another world."),
  "browse-world-artifacts": readOnly("Lists another world's placeable files without opening it."),
  "pick-staged-reference": action("world", "host-action", "host", "host-file-access", ["references"]),
  "clear-staged-reference": action("world", "command", "world-store", "destructive-change", ["references"]),
  "upload-master-look": action("world", "host-action", "host", "host-file-access", ["art-direction"]),
  "use-master-look": action("world", "authored-diff", "proposal-manager", "authored-change", ["art-direction", "references"], { preparation: MEDIA_TARGET }),
  "discard-master-look": action("world", "destructive", "world-store", "destructive-change", ["art-direction", "references"]),
  "archive-world": action("world", "destructive", "world-store", "world-administration", ["world-metadata", "jobs"]),
  "install-sample-world": globalOnly(GLOBAL_OPERATION),
  "voice-conversation": globalOnly("Live voice requires an authenticated human requester; model tools cannot open or control capture."),
  "cancel-voice-background": globalOnly("Background voice cancellation requires its scoped human control; the voice role has its own bounded cancellation tool."),
  "studio-assistant": globalOnly("Studio conversations require a separate authenticated owner reply channel; world tools cannot invoke them."),
  "cancel-sample-world-download": globalOnly(GLOBAL_OPERATION),
  "discard-sample-world-download": globalOnly(GLOBAL_OPERATION),
  "refresh-sample-world-download": globalOnly(GLOBAL_OPERATION),
  "reconcile-external-edit": humanOnly("Adopting an external filesystem edit is a human recovery control."),
  "stage-sheet-edit": action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets", "canon"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "restore-sheet-version": action("world", "authored-diff", "world-store", "authored-change", ["sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "stage-art-direction-change": action("world", "authored-diff", "proposal-manager", "authored-change", ["art-direction"]),
  "set-art-direction": action("world", "authored-diff", "proposal-manager", "authored-change", ["art-direction"]),
  "proposal-accept": humanOnly(HUMAN_DECISION, "proposal"),
  "proposal-discard": humanOnly(HUMAN_DECISION, "proposal"),
  "proposal-rebase": humanOnly(HUMAN_DECISION, "proposal"),
  "proposal-resolve-conflict": humanOnly(HUMAN_DECISION, "proposal"),
  "proposal-mark-seen": humanOnly(HUMAN_DECISION, "proposal"),
  "proposal-resolve-choice": humanOnly(HUMAN_DECISION, "proposal"),
  "proposal-update-field": humanOnly(HUMAN_DECISION),
  "proposal-update-passage": humanOnly(HUMAN_DECISION),
  "world-chat-open": readOnly("Selects a conversation projection; it does not mutate creative state."),
  "conversation-action-decide": humanOnly("Only the local person may approve or deny a prepared conversation action."),
  "conversation-take-review-prepare": humanOnly("Only the person may select a landed result to prepare its separate take review."),
  "world-chat-send": humanOnly("Only the person may add a user message; Arke cannot converse with or prompt itself."),
  "world-chat-send-status": readOnly("Asks whether a sent line was taken; it changes nothing."),
  "world-chat-input": humanOnly("Only the person may queue a user message."),
  "world-chat-input-status": readOnly("Checks the original durable input receipt; starts no model work."),
  "world-chat-input-remove": humanOnly("Only the person may remove queued words."),
  "world-chat-input-continue": humanOnly("Only the person may continue paused messages."),
  "production-setup": humanOnly("The setup lifecycle belongs to the author; setup turns can update only their draft."),
  "save-production-narrative": humanOnly("The film narrative editor saves the author's reviewed text against its version."),
  "keep-screen-source": humanOnly("The author has compared a changed chapter and chosen to keep the screen adaptation."),
  "world-chat-wrap-up": humanOnly(HUMAN_DECISION),
  "world-chat-save-point": humanOnly(HUMAN_DECISION),
  "world-chat-reject-point": humanOnly(HUMAN_DECISION),
  "world-chat-open-media": humanOnly(HUMAN_DECISION),
  "world-chat-retry-turn": humanOnly(HUMAN_DECISION),
  "proposal-send-back": humanOnly(HUMAN_DECISION, "proposal"),
  "world-chat-cancel": humanOnly(HUMAN_DECISION),
  "world-chat-create": humanOnly("Conversation creation is a human control; Arke cannot recursively create a conversation."),
  "world-chat-delete": humanOnly(HUMAN_DECISION),
  "world-chat-set-initiative": humanOnly(HUMAN_DECISION),
  "world-chat-archive": humanOnly(HUMAN_DECISION),
  "world-chat-unarchive": humanOnly(HUMAN_DECISION),
  "world-chat-attach": humanOnly("Attaching private host material to a conversation is a human evidence-control gesture."),
  "world-chat-upload": humanOnly("Uploading device-selected private evidence belongs to the person."),
  "world-chat-attach-files": humanOnly("Opening the private conversation attachment picker is a human evidence-control gesture."),
  "world-chat-promote-attachment": humanOnly("Only the person may file private conversation evidence into the world."),
  "draft-with-studio": humanOnly(RECURSIVE_AGENT),
  "authoring-cancel": humanOnly(HUMAN_DECISION),
  "setup-skip": globalOnly(GLOBAL_OPERATION),
  "adapter-command": humanOnly("Adapter access and content acknowledgements are human controls."),
  "setup-retry": globalOnly(GLOBAL_OPERATION),
  "setup-pause": globalOnly(GLOBAL_OPERATION),
  "setup-resume": globalOnly(GLOBAL_OPERATION),
  "setup-repair": globalOnly(GLOBAL_OPERATION),
  "setup-cancel": globalOnly(GLOBAL_OPERATION),
  "genesis-chat": globalOnly("Genesis is a pre-world conversation and cannot be targeted from an open world."),
  "genesis-list": globalOnly("Founding drafts are app-scoped."),
  "genesis-load": globalOnly("Founding drafts are app-scoped."),
  "genesis-review": globalOnly("Founding content review is pre-world."),
  "genesis-images": globalOnly("Images belong to a pre-world conversation."),
  "genesis-voices": globalOnly("Voices belong to a pre-world conversation."),
  "genesis-readiness": globalOnly("Readiness belongs to a pre-world conversation."),
  "genesis-readiness-leave": globalOnly("Unresolved choices belong to a pre-world conversation."),
  "genesis-voice-generate": globalOnly("Auditions belong to a pre-world conversation."),
  "genesis-voice-decide": globalOnly("Voice decisions belong to a pre-world conversation."),
  "genesis-imports": globalOnly("Imports belong to a pre-world conversation."),
  "genesis-import-resolve": globalOnly("Import review belongs to a pre-world conversation."),
  "genesis-image-generate": globalOnly("Generation belongs to a pre-world conversation."),
  "genesis-image-decide": globalOnly("Image decisions belong to a pre-world conversation."),
  "genesis-propose-world": globalOnly("Form values become reviewable founding proposals."),
  "genesis-decide": globalOnly("Founding content decisions belong to the author."),
  "genesis-discard": globalOnly("Genesis sandbox lifecycle is outside an open world."),
  "plan-founding-build": globalOnly("Founding plans create a world and are outside an open-world scope."),
  "begin-founding-build": globalOnly("Founding creates a world and cannot be approved by Arke inside one."),
  "stop-founding-build": humanOnly("Stopping an in-flight founding build is a human recovery control."),
  "plan-key-art": readOnly(QUERY),
  "generate-look-preview": globalOnly("The preview belongs to a pre-world genesis sandbox."),
  "run-build-item": action("world", "generation", "job-queue", "spend-and-compute", ["world-metadata", "sheets", "art-direction", "references", "jobs", "founding-build"]),
  "dismiss-build-notice": humanOnly("Dismissing a user-facing completion notice is a human interface control."),
  "permission-reply": humanOnly("A model may never answer or remember a harness permission request."),
  "canon-ask": readOnly(QUERY),
  "canon-search": readOnly(QUERY),
  "canon-refs": readOnly(QUERY),
  "stage-canon-entry": action("world", "authored-diff", "proposal-manager", "authored-change", ["canon"]),
  "stage-canon-amendment": action("world", "authored-diff", "proposal-manager", "authored-change", ["canon"]),
  "open-thread": action("world", "authored-diff", "proposal-manager", "authored-change", ["canon"]),
  "settle-thread": action("world", "authored-diff", "proposal-manager", "authored-change", ["canon"]),
  "retire-entity": action("world", "destructive", "world-store", "destructive-change", ["canon", "sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "undo-single-act": action("world", "command", "world-store", "authored-change", ["canon", "sheets", "art-direction"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "canon-contradictions": readOnly(QUERY),
  "create-sheet-from-sentence": action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets", "canon"], {
    preparation: blocked(["typed-sheet-target"], "The client shape includes a settle bypass; Arke needs a typed sheet draft that can only prepare a card."),
  }),
  "promote-guest": action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "duplicate-sheet": action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "set-sheet-status": action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "rename-world": action("world", "authored-diff", "world-store", "authored-change", ["world-metadata"]),
  "set-world-model": action("world", "setting", "world-store", "authored-change", ["world-metadata"]),
  "rename-sheet": action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "assign-voice": action("world", "setting", "proposal-manager", "authored-change", ["sheets", "voices"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "set-sheet-narration": action("world", "setting", "proposal-manager", "authored-change", ["sheets"], { preparation: SHEET_TARGET, execution: SHEET_TARGET }),
  "sheet-refs": readOnly(QUERY),
  "set-credential": globalOnly(GLOBAL_OPERATION),
  "clear-credential": globalOnly(GLOBAL_OPERATION),
  "set-provider-plan": globalOnly(GLOBAL_OPERATION),
  "validate-provider": readOnly("Checks provider capability without changing a creative target."),
  "sign-in-provider-tool": globalOnly(GLOBAL_OPERATION),
  "cancel-provider-tool-sign-in": globalOnly(GLOBAL_OPERATION),
  "refresh-provider-tool": readOnly("Refreshes provider availability without changing a creative target."),
  "select-provider-workspace": globalOnly(GLOBAL_OPERATION),
  "refresh-vendor-auth": readOnly("Refreshes vendor connection status without changing a creative target."),
  "begin-vendor-sign-in": globalOnly(GLOBAL_OPERATION),
  "submit-vendor-sign-in-code": globalOnly(GLOBAL_OPERATION),
  "submit-vendor-key": globalOnly(GLOBAL_OPERATION),
  "cancel-vendor-sign-in": globalOnly(GLOBAL_OPERATION),
  "remove-vendor-connection": globalOnly(GLOBAL_OPERATION),
  "set-routing-default": globalOnly(GLOBAL_OPERATION),
  "set-model-enabled": globalOnly(GLOBAL_OPERATION),
  "set-research-web": globalOnly(GLOBAL_OPERATION),
  "set-image-inspection": humanOnly("Cloud image disclosure policy belongs to the person."),
  "set-world-image-inspection": humanOnly("World image disclosure policy belongs to the person."),
  "set-local-sampling": globalOnly(GLOBAL_OPERATION),
  "set-agent-config": globalOnly(GLOBAL_OPERATION),
  "list-harness-models": readOnly(QUERY),
  "set-spend-threshold": globalOnly(GLOBAL_OPERATION),
  "detect-runtimes": readOnly(QUERY),
  "detect-harnesses": readOnly(QUERY),
  "set-harness-engine": globalOnly(GLOBAL_OPERATION),
  "choose-claude-executable": globalOnly(GLOBAL_OPERATION),
  "clear-claude-executable": globalOnly(GLOBAL_OPERATION),
  "choose-codex-executable": globalOnly(GLOBAL_OPERATION),
  "clear-codex-executable": globalOnly(GLOBAL_OPERATION),
  "choose-voxa-executable": globalOnly(GLOBAL_OPERATION),
  "clear-voxa-executable": globalOnly(GLOBAL_OPERATION),
  "use-bundled-voxa": globalOnly(GLOBAL_OPERATION),
  "restart-voxa": globalOnly(GLOBAL_OPERATION),
  "choose-comfyui-path": globalOnly(GLOBAL_OPERATION),
  "choose-comfyui-models-dir": globalOnly(GLOBAL_OPERATION),
  "clear-comfyui-models-dir": globalOnly(GLOBAL_OPERATION),
  "set-speech-backend": globalOnly(GLOBAL_OPERATION),
  "set-comfyui-url": globalOnly(GLOBAL_OPERATION),
  "clear-comfyui-engine": globalOnly(GLOBAL_OPERATION),
  "set-ollama-url": globalOnly(GLOBAL_OPERATION),
  "clear-ollama-engine": globalOnly(GLOBAL_OPERATION),
  "ace-music-setup": globalOnly(GLOBAL_OPERATION),
  "ollama-update-runtime": globalOnly(GLOBAL_OPERATION),
  "ollama-refresh": readOnly(QUERY),
  "use-detected-comfyui": globalOnly(GLOBAL_OPERATION),
  "comfyui-refresh": readOnly(QUERY),
  "comfyui-restart": globalOnly(GLOBAL_OPERATION),
  "comfyui-update-runtime": globalOnly(GLOBAL_OPERATION),
  "setup-install": globalOnly(GLOBAL_OPERATION),
  "setup-remove": globalOnly(GLOBAL_OPERATION),
  "comfyui-verify-recipe": readOnly(QUERY),
  "repair-voice-models": globalOnly(GLOBAL_OPERATION),
  "open-model-folder": globalOnly(GLOBAL_OPERATION),
  "open-engine-log": globalOnly(GLOBAL_OPERATION),
  "test-local-voice": readOnly("Produces a transient local test read and does not change a creative target."),
  "set-prompt-tools": globalOnly(GLOBAL_OPERATION),
  "prompt-history-read": readOnly(QUERY),
  "prompt-request-inspect": readOnly(QUERY),
  "prompt-history-restore": humanOnly("Restoring a prompt is a direct human scene edit."),
  "set-background-notifications": globalOnly(GLOBAL_OPERATION),
  "mark-inbox-seen": globalOnly(GLOBAL_OPERATION),
  "settle-file-problems": globalOnly(GLOBAL_OPERATION),
  "mark-whats-new-seen": globalOnly(GLOBAL_OPERATION),
  "creator-publishing-list": humanOnly("Creator receipts are private account operations."),
  "creator-publishing-prepare": humanOnly("Selecting an edition for cloud review is a direct human action."),
  "creator-publishing-submit": humanOnly("Cloud submission requires the creator to confirm exact bytes and distribution permission."),
  "creator-publishing-control": humanOnly("Cloud transfer and receipt controls are direct human actions."),
  "account-sign-in": globalOnly(GLOBAL_OPERATION),
  "account-create": globalOnly(GLOBAL_OPERATION),
  "account-cancel-sign-in": globalOnly(GLOBAL_OPERATION),
  "account-sign-out": globalOnly(GLOBAL_OPERATION),
  "account-open": globalOnly(GLOBAL_OPERATION),
  "set-appearance-theme": globalOnly(GLOBAL_OPERATION),
  "set-narrator": globalOnly(GLOBAL_OPERATION),
  "create-prop": action("world", "command", "reference-kit", "authored-change", ["references", "sheets"]),
  "add-prop-state": action("world", "command", "reference-kit", "authored-change", ["references"]),
  "import-prop-state-candidate": humanOnly("Importing a prop image requires the person's host picker."),
  "accept-prop-state": humanOnly("Accepting a prop image is a human review decision."),
  "cancel-job": humanOnly("Cancelling a globally addressed job is a human recovery control until jobs have a world-confined action seam."),
  "list-provider-calls": readOnly(QUERY),
  "retry-job-finalization": humanOnly(HUMAN_DECISION),
  "delete-job": globalOnly("Activity-history deletion is application-global and does not delete a creative result."),
  "resolve-held-job": humanOnly(HUMAN_DECISION),
  "recover-failed-job": humanOnly(HUMAN_DECISION),
  "queue-resume": humanOnly("Resuming a provider queue is an explicit human spend-recovery confirmation."),
  "establish-look": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "choose-anchor": action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references", "takes"]),
  "generate-location-view": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "import-location-view-candidate": action("world", "host-action", "host", "host-file-access", ["sheets", "references"]),
  // No model action yet: the person chooses the world's picture on the location's Reference page
  // (issue 3372), and it lands as a candidate the existing accept then names.
  "import-location-view-from-artifact": action("world", "command", "reference-kit", "authored-change", ["sheets", "references", "artifacts"]),
  "accept-location-view": action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references", "takes"]),
  // Production Chat reaches the same camera writer through a scene-optional, location-bound read.
  "place-plan": action("world", "command", "reference-kit", "authored-change", ["place-plan"]),
  "export-place-plan": action("world", "command", "export", "export", ["sheets", "scenes", "stage", "exports"]),
  "import-main-photo-candidate": action("world", "host-action", "host", "host-file-access", ["sheets", "references"]),
  "import-main-photo": action("world", "host-action", "host", "host-file-access", ["sheets", "references"]),
  "import-character-sheet": action("world", "host-action", "host", "host-file-access", ["sheets", "references"]),
  "import-character-look": humanOnly("The person selects the image bytes and reviews the imported look in the character gallery."),
  "generate-main-photo": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "generate-character-sheet": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "accept-character-sheet": action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references", "takes"]),
  "generate-character-looks": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "accept-character-look": action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references", "takes"]),
  "rename-character-look": action("world", "authored-diff", "reference-kit", "authored-change", ["sheets", "references"]),
  "reject-reference-take": action("world", "take-review", "take-review", "authored-change", ["sheets", "takes"]),
  "promote-character-look": action("world", "authored-diff", "reference-kit", "authored-change", ["sheets", "references"]),
  "attach-character-look": action("world", "authored-diff", "reference-kit", "authored-change", ["sheets", "references", "production-metadata", "scenes"]),
  // No model action yet: the person names the body reference on More looks (issue 3473). Arke
  // reads it in list_references, and a look it proposes rides it as one made on the page does.
  "set-character-body-reference": action("world", "authored-diff", "reference-kit", "authored-change", ["sheets", "references"]),
  "lock-tile": action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references"]),
  "generate-missing-tiles": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "regenerate-tile": action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  "compile-grid": action("world", "command", "reference-kit", "spend-and-compute", ["sheets", "references"]),
  "designate-compilation": action("world", "authored-diff", "reference-kit", "authored-change", ["sheets", "references"], { preparation: MEDIA_TARGET }),
  "set-style-override": action("world", "setting", "reference-kit", "authored-change", ["sheets", "art-direction"]),
  "voice-candidates": readOnly(QUERY),
  "voice-catalogue": readOnly(QUERY),
  "catalogue-voice-preview": humanOnly("The voice picker states the preview price before the person's Play gesture."),
  "stop-catalogue-voice-preview": humanOnly("Stops the person's transient voice audition."),
  "voice-line": action("production", "generation", "voice", "privacy-sensitive", ["sheets", "voices", "scenes", "shots"]),
  "voice-preview": action("world", "generation", "voice", "privacy-sensitive", ["sheets", "voices"], { preparation: GENERATION_QUOTE }),
  "transcribe-dictation": readOnly("Returns transient local transcription and does not mutate a creative target."),
  "create-production": action("world", "command", "production-store", "authored-change", ["world-metadata", "series"]),
  "propose-story-overview": action("production", "authored-diff", "proposal-manager", "authored-change", ["production-metadata", "series"]),
  "draft-story-overview": humanOnly(RECURSIVE_AGENT),
  "propose-season": action("production", "authored-diff", "proposal-manager", "authored-change", ["production-metadata", "seasons", "episodes"]),
  "create-episode": action("production", "command", "production-store", "authored-change", ["production-metadata", "episodes"]),
  "propose-episode": action("production", "authored-diff", "proposal-manager", "authored-change", ["production-metadata", "episodes", "scenes"]),
  "reorder-episodes": action("production", "command", "production-store", "authored-change", ["episodes"]),
  "draft-scene": humanOnly(RECURSIVE_AGENT),
  "create-scene": action("production", "command", "scene-store", "authored-change", ["production-metadata", "episodes", "scenes"]),
  "restore-scene": action("production", "authored-diff", "scene-store", "authored-change", ["scenes"]),
  "delete-scene": action("production", "destructive", "scene-store", "destructive-change", ["scenes", "episodes", "takes", "routing"]),
  "scene-command": { ...action("production", "command", "scene-store", "authored-change", ["scenes", "shots", "stage", "boards"]), inThreadCard: "stage" },
  "create-chapter": action("production", "command", "chapter-store", "authored-change", ["chapters"]),
  // An audio drama episode script saved whole by the score (SPEC-057 R-83): the author's editor.
  // Hearing lines spends on the author's press and its quote (SPEC-057 R-26); deciding a take is theirs.
  "hear-drama-lines": humanOnly("Hearing lines spends at the author's press, against the quote they saw."),
  "decide-drama-take": humanOnly(HUMAN_DECISION),
  "set-drama-role": humanOnly("A role's voice and notes are the author's casting."),
  "publish-drama-edition": humanOnly("Publishing an edition is the author's release."),
  "list-drama-editions": humanOnly("A screen's read of its editions."),
  "read-drama-source": humanOnly("A screen's read of the text a scene was adapted from."),
  "set-drama-verdict": humanOnly("What becomes of a chapter is the author's call; Arke proposes scripts."),
  "decide-drama-note": humanOnly(HUMAN_DECISION),
  "generate-drama-sound": humanOnly("Making a sound spends at the author's press, against the quote they saw."),
  "remove-clip-music": humanOnly("Removing a clip's music spends at the author's press, against the quote they saw."),
  "watch-scene-sound": humanOnly("A screen's own drawing of a scene to watch, made on this machine at no cost."),
  "move-dub-effect": humanOnly("Moving a dub's sound onto its cue is an edit of the Cut at the author's press."),
  "check-dub": humanOnly("A screen's own measurement of its scene's dub against its cues."),
  "lay-dub-on-cut": humanOnly("Splitting a dub and laying it on the Cut spends at the author's press, against the quote they saw."),
  "save-episode-script": humanOnly("A direct episode script save is the author's editor; Arke's script changes are reviewed proposals."),
  "save-comic-script": humanOnly("A direct comic script save is the author's editor; Arke's script changes are reviewed proposals."),
  "set-comic-settings": action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  "quote-comic-page": readOnly(QUERY),
  "make-comic-page": action("production", "generation", "job-queue", "spend-and-compute", ["production-metadata"]),
  "stop-comic-make": humanOnly("Stopping a run is the author's press on its card."),
  "set-comic-lettering": humanOnly("Where a page's words stand is the author's hand; Arke's placing has a press of its own."),
  "place-comic-lettering": humanOnly("Arke places words when the author presses for it, looking at the panels with the image reader they allowed."),
  "finish-comic-page": humanOnly("Which image is the finished page is the author's decision."),
  "check-comic-take": humanOnly("Checking a page sends its picture to the image reader the author allowed."),
  "export-comic": action("production", "host-action", "export", "export", ["production-metadata"]),
  "accept-comic-take": humanOnly("Which take is the page, and any override of its findings, is the author's decision."),
  "see-comic-warning": humanOnly("Saying a page's warning was looked at is the author's word."),
  "save-chapter": action("production", "authored-diff", "chapter-store", "authored-change", ["chapters"], { preparation: CHAPTER_TARGET, execution: CHAPTER_TARGET }),
  // The chapter workspace's own commands (turn 126): a read, and an undo shaped like the bible's.
  "open-chapter": readOnly(QUERY),
  "read-chapter-version": readOnly(QUERY),
  "restore-chapter": action("production", "authored-diff", "chapter-store", "authored-change", ["chapters"], { preparation: CHAPTER_TARGET, execution: CHAPTER_TARGET }),
  "retire-chapter": action("production", "command", "chapter-store", "authored-change", ["chapters"], { preparation: CHAPTER_TARGET, execution: CHAPTER_TARGET }),
  "restore-chapter-retired": action("production", "command", "chapter-store", "authored-change", ["chapters"], { preparation: CHAPTER_TARGET, execution: CHAPTER_TARGET }),
  "edit-chapter-plan": action("production", "authored-diff", "chapter-store", "authored-change", ["chapters"], { preparation: CHAPTER_TARGET, execution: CHAPTER_TARGET }),
  "save-bible": action("world", "authored-diff", "bible", "authored-change", ["bible"]),
  "restore-bible": action("world", "authored-diff", "bible", "authored-change", ["bible"]),
  "set-guide-entry": humanOnly("What a reader of the world may see is the author's to choose (SPEC-059 R-2)."),
  "set-guide-teasers": humanOnly("What anyone sees of a world before installing it is the author's to choose (SPEC-059 R-26)."),
  "set-guide-story": humanOnly("When a reader may read the rest of the Guide is the author's to choose (SPEC-059 R-41)."),
  // Draft writes a description marked as a draft for the author to read (SPEC-059 R-40): the page's, never a conversation's.
  "draft-guide-description": humanOnly("A description every reader is given is the author's to accept (SPEC-059 R-40)."),
  "export-guide-alone": humanOnly("A package of what the Guide makes public is the author's own press on the Guide page (SPEC-059 R-10)."),
  "stop-guide-drafting": humanOnly("Stops the author's own Draft run on the Guide page (SPEC-059 R-40)."),
  // A music production's tracks (SPEC-060 R-5 – R-7): authored changes World Chat reaches through
  // production-music (R-19). Draft with Arke is the page's; in a conversation Arke writes the words.
  "music-track-add": action("production", "command", "production-store", "authored-change", ["production-metadata", "artifacts"]),
  "music-track-update": action("production", "command", "production-store", "authored-change", ["production-metadata"]),
  "music-track-remove": action("production", "command", "production-store", "authored-change", ["production-metadata"]),
  "music-tracks-reorder": action("production", "command", "production-store", "authored-change", ["production-metadata"]),
  "music-set-cover": action("production", "command", "production-store", "authored-change", ["production-metadata", "artifacts"]),
  "music-draft-lyrics": readOnly("Returns a lyrics draft without changing the track."),
  "read-music-heard-in": readOnly(QUERY),
  "render-music": readOnly(QUERY),
  // A track's composer, editor and the album's sequence (SPEC-060 R-9 – R-13): the composer
  // spends as the Bench does; the editor and the sequence are authored changes to music.json.
  "music-track-make": action("production", "generation", "bench", "spend-and-compute", ["bench", "artifacts", "jobs", "production-metadata"]),
  "music-track-choose": action("production", "command", "production-store", "authored-change", ["production-metadata", "artifacts", "bench"]),
  "music-track-edit": action("production", "command", "production-store", "authored-change", ["production-metadata"]),
  "music-sequence-set": action("production", "command", "production-store", "authored-change", ["production-metadata"]),
  "read-music-takes": readOnly(QUERY),
  "read-music-waveform": readOnly(QUERY),
  "measure-production-media": humanOnly("Measure a selected source locally without generating or uploading media."),
  "song-sections": readOnly("Measures where the production's song changes for the Cut's offer and changes nothing; Arke reads the same from get_spine."),
  "list-guide-voice-lines": readOnly(QUERY),
  "reorder-chapters": action("production", "command", "chapter-store", "authored-change", ["chapters"], { preparation: CHAPTER_TARGET, execution: CHAPTER_TARGET }),
  "reorder-scenes": action("production", "command", "production-store", "authored-change", ["scenes", "episodes"]),
  "set-production-aspect": action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  "set-production-clips": action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  "set-production-look": action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  "set-production-model": action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  "frame-run-quote": readOnly("Computes a quote and changes no target or spend authority."),
  "frame-run-start": action("production", "generation", "frame-run", "spend-and-compute", ["production-metadata", "scenes", "shots", "boards", "references", "jobs"]),
  "frame-run-pause": action("production", "command", "frame-run", "external-network-action", ["jobs"]),
  "frame-run-resume": action("production", "generation", "frame-run", "spend-and-compute", ["jobs"]),
  "frame-run-cancel": action("production", "command", "frame-run", "external-network-action", ["jobs"]),
  "frame-run-retry-step": action("production", "generation", "frame-run", "spend-and-compute", ["jobs"]),
  "frame-run-retry-cell": action("production", "generation", "frame-run", "spend-and-compute", ["jobs", "shots"]),
  "frame-run-list": readOnly(QUERY),
  "frame-run-dismiss": humanOnly("Dismissing a run from the person's workspace is a human interface control."),
  "dispatch-scene-planned": action("production", "generation", "dispatch-plan", "spend-and-compute", ["scenes", "shots", "references", "plans", "jobs"]),
  "plan-continue": humanOnly("Continuing a review-gated plan is an explicit human authorization.", "plan"),
  "plan-reconfirm": humanOnly("Reconfirming changed spend is an explicit human authorization.", "plan"),
  "plan-cancel": action("production", "command", "dispatch-plan", "external-network-action", ["plans", "jobs"]),
  "list-plans": readOnly(QUERY),
  "save-routing": action("production", "command", "routing", "authored-change", ["routing", "scenes"], {
    preparation: blocked(["typed-routing-command"], "Routing is still submitted as unknown JSON; semantic route-edit commands are required."),
    execution: blocked(["typed-routing-command"], "Routing has no semantic command seam for an action adapter."),
  }),
  "routing-command": humanOnly("The branch map's hand edit; Arke changes routing through production-routing, which applies the same closed commands."),
  "record-traversal": action("production", "command", "routing", "authored-change", ["routing", "scenes"]),
  "list-routing-findings": readOnly(QUERY),
  "propose-branch-canon": action("production", "authored-diff", "proposal-manager", "authored-change", ["routing", "scenes", "canon"]),
  "export-interactive": action("production", "host-action", "export", "export", ["routing", "scenes", "artifacts", "exports"]),
  "compile-scene-board": action("production", "command", "board", "spend-and-compute", ["scenes", "shots", "boards"], { preparation: SCENE_TARGET, execution: SCENE_TARGET }),
  "export-scene-board": action("production", "host-action", "export", "export", ["scenes", "shots", "boards", "exports"], { preparation: SCENE_TARGET, execution: SCENE_TARGET }),
  "dispatch-scene": readOnly("Retired compatibility command: refuses without spending; use dispatch-scene-planned."),
  "record-review": action("production", "take-review", "take-review", "authored-change", ["takes", "shots", "sheets"]),
  "accept-take": action("production", "take-review", "take-review", "authored-change", ["takes", "shots", "scenes"]),
  "import-shot-frame": action("production", "host-action", "host", "host-file-access", ["shots", "takes"]),
  "clear-shot-frame": action("production", "command", "take-review", "authored-change", ["shots", "takes"]),
  "stage-construct": humanOnly("Construction starts from the Stage review surface.", "stage"),
  "stage-inspection": humanOnly("Only the renderer supplies construction inspection frames.", "stage"),
  "stage-construct-cancel": humanOnly("The person can stop Stage construction.", "stage"),
  "stage-review-discard": humanOnly("Only the person can discard a constructed Stage draft.", "stage"),
  "stage-playblast": action("production", "host-action", "scene-store", "host-file-access", ["scenes", "shots", "stage"], { preparation: ARTIFACT_SOURCE }),
  "conversation-action-stage-playblast-complete": humanOnly("Only the renderer may complete an approved Stage recording handoff.", "stage"),
  "stage-animatic": humanOnly("Only the Stage renders and files a board's animatic.", "stage"),
  "reject-take": action("production", "take-review", "take-review", "authored-change", ["takes", "shots", "sheets"]),
  "set-trim": action("production", "command", "take-review", "authored-change", ["takes", "shots"]),
  "timeline-move-picture": action("production", "command", "timeline", "authored-change", ["timeline", "shots"], { reads: COMPLETE_TIMELINE_READ }),
  "timeline-command": action("production", "command", "timeline", "authored-change", ["timeline", "shots", "takes", "artifacts", "subtitles", "audio"], { reads: COMPLETE_TIMELINE_READ }),
  "editor-transition-proposal": humanOnly("Only the person may review, adjust, apply or discard transition proposals."),
  "editor-picture-proposal": humanOnly("Only the person may review, adjust, apply or discard transition proposals."),
  "editor-request-decide": humanOnly("Only the person may accept or reject an existing Arke editor request.", "editor-request"),
  "editor-effect-analysis": humanOnly("The editor prepares local audio analysis; this does not apply an arrangement or release protection."),
  "editor-effect-proposal": humanOnly("Only the authenticated editor can review, adjust, release, discard or apply an exact effects version."),
  "timeline-history": action("production", "command", "timeline", "authored-change", ["timeline"], { reads: COMPLETE_TIMELINE_READ }),
  // The Cut's Use as the song (#3088): the person's direct spine command, the one Arke's card applies.
  "spine-command": action("production", "command", "audio-spine", "authored-change", ["spine"]),
  "text-draft": readOnly("Draws a title's unsaved words for the window typing them and changes nothing; Arke proposes titles through editor requests."),
  "text-typefaces": readOnly("Sends the typeface files to the window whose Typeface menu draws them; nothing is changed."),
  "world-cleanup": humanOnly("Running a clean-up plan, restoring, emptying the hold and Put back on shelf are the person's, in the Studio that holds the world (SPEC-066 R-2)."),
  "save-audio-tracks": action("production", "command", "audio-cut", "authored-change", ["audio", "timeline"], {
    preparation: blocked(["typed-audio-command"], "Audio tracks are still submitted as unknown cut JSON; semantic audio commands are required."),
    execution: blocked(["typed-audio-command"], "The audio cut has no semantic command seam for an action adapter."),
  }),
  "upload-artifacts": action("world", "host-action", "host", "host-file-access", ["artifacts"]),
  "borrow-artifacts": action("world", "host-action", "host", "host-file-access", ["artifacts"]),
  "borrow-takes": action("world", "host-action", "host", "host-file-access", ["artifacts"]),
  "restore-artifact": humanOnly("Restore artifacts from the shelf Retired filter."),
  "retire-artifact": humanOnly("Retire artifacts from the shelf's current-use confirmation."),
  "place-overlay": action("production", "command", "timeline", "authored-change", ["timeline", "artifacts"], { reads: COMPLETE_TIMELINE_READ }),
  "move-overlay": action("production", "command", "timeline", "authored-change", ["timeline", "artifacts"], { reads: COMPLETE_TIMELINE_READ }),
  "split-overlay-audio": action("production", "command", "timeline", "authored-change", ["timeline", "artifacts", "audio"], { reads: COMPLETE_TIMELINE_READ }),
  "rejoin-overlay-audio": action("production", "command", "timeline", "authored-change", ["timeline", "artifacts", "audio"], { reads: COMPLETE_TIMELINE_READ }),
  "remove-overlay": action("production", "destructive", "timeline", "destructive-change", ["timeline", "artifacts"], { reads: COMPLETE_TIMELINE_READ }),
  "export-cut": action("production", "host-action", "export", "export", ["production-metadata", "timeline", "takes", "audio", "subtitles", "exports"], { reads: COMPLETE_TIMELINE_READ }),
  "timeline-transcribe": action("production", "generation", "timeline", "privacy-sensitive", ["timeline", "audio", "subtitles"], { reads: COMPLETE_TIMELINE_READ }),
  "timeline-assemble": action("production", "command", "timeline", "authored-change", ["timeline", "scenes", "shots", "takes", "spine"], { reads: COMPLETE_TIMELINE_READ }),
  "cancel-export": action("world", "command", "export", "external-network-action", ["exports"]),
  "export-world": action("world", "host-action", "export", "export", ["world-metadata", "artifacts", "exports"]),
  "file-artifact": action("world", "host-action", "artifact-store", "host-file-access", ["artifacts"], { preparation: ARTIFACT_SOURCE }),
  "attach-files": action("world", "host-action", "host", "host-file-access", ["artifacts"]),
  "genesis-attach": globalOnly("Genesis attachments belong to a pre-world sandbox."),
  "genesis-attach-files": globalOnly("Genesis attachments belong to a pre-world sandbox."),
  "clone-voice": action("world", "generation", "voice", "privacy-sensitive", ["voices", "sheets", "artifacts"]),
  "design-voice": humanOnly("Custom voice creation requires the author's explicit published-rate estimate confirmation."),
  "hear-designed-voice": humanOnly("A custom audition requires a separately confirmed speech quote."),
  "save-designed-voice": humanOnly("The author chooses which verified voice identity to keep."),
  "list-designed-voices": readOnly("The project's designed voices, listed for the author to import one by name."),
  "stage-voice-clip": action("world", "host-action", "voice", "privacy-sensitive", ["voices"]),
  "discard-voice-clip": humanOnly("Discarding a temporary clip is part of the person's host recording workflow."),
  "delete-voice": humanOnly("Deleting a cloned voice removes its recording here and its copies on vendor accounts; that is the person's decision (SPEC-046 R-15)."),
  "import-folder": action("world", "host-action", "artifact-store", "host-file-access", ["artifacts"], { preparation: ARTIFACT_SOURCE }),
  "extract-artifact": action("world", "generation", "extraction", "external-network-action", ["artifacts", "canon", "sheets"]),
  "stop-extraction": action("world", "command", "extraction", "external-network-action", ["artifacts", "jobs"]),
  // Continuity (turn 129): a derivation over a chapter's prose in extraction's discipline, kept
  // beside the chapter and never written into the world's authored files.
  "derive-continuity": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets"]),
  "stop-continuity": action("production", "command", "extraction", "external-network-action", ["chapters"]),
  // The cast of lines (turn 130): the same discipline, turned on speech.
  "cast-voices": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets"]),
  "stop-voices": action("production", "command", "extraction", "external-network-action", ["chapters"]),
  // A correction to the cast (turn 155): the author's word on who speaks, written beside the
  // derived lines and never into the world.
  "set-voice-pin": action("production", "command", "extraction", "authored-change", ["chapters", "sheets"]),
  // The audiobook (design turn 146, SPEC-047): a chapter read into kept takes is a generation
  // that may leave the machine; stopping it and choosing the reading are commands on the record.
  "read-audiobook-chapter": action("production", "generation", "voice", "external-network-action", ["chapters", "sheets"]),
  "stop-audiobook": action("production", "command", "voice", "external-network-action", ["chapters"]),
  "set-audiobook-reading": action("production", "command", "voice", "external-network-action", ["chapters"]),
  "set-audiobook-requests": action("production", "command", "voice", "external-network-action", ["chapters"]),
  // Direction beside the prose (SPEC-047 R-6..R-10): a block's plan set by hand and a card
  // accepted whole are commands on the record; directing a chapter is the cast's derivation
  // turned on performance — a model run over the prose that writes nothing.
  // A take a person recorded (turn 155c): chosen on this machine, prepared and checked here, and
  // kept under the rights given once; nothing leaves the machine.
  "set-audiobook-recorded": action("production", "command", "voice", "authored-change", ["chapters"]),
  "export-audiobook-script": action("production", "command", "voice", "export", ["chapters"]),
  "preview-audiobook-script": readOnly(QUERY),
  "stage-audiobook-lines": action("production", "command", "voice", "host-file-access", ["chapters"]),
  "keep-audiobook-lines": action("production", "command", "voice", "privacy-sensitive", ["chapters"]),
  "discard-audiobook-lines": action("production", "command", "voice", "host-file-access", []),
  "stage-audiobook-take": action("production", "command", "voice", "host-file-access", ["chapters"]),
  "keep-audiobook-take": action("production", "command", "voice", "privacy-sensitive", ["chapters"]),
  "keep-audiobook-split": action("production", "command", "voice", "authored-change", ["chapters"]),
  "set-audiobook-credits": action("production", "command", "voice", "authored-change", ["chapters"]),
  "discard-audiobook-take": action("production", "command", "voice", "host-file-access", []),
  // One narrator performs the cast, and a narrator for the book (turn 155g/h): notes and the
  // narrator are commands on the book record; the quote reads; hearing a line may leave the machine.
  "set-audiobook-note": action("production", "command", "voice", "authored-change", ["chapters"]),
  "set-audiobook-narrator": action("production", "command", "voice", "external-network-action", ["chapters"]),
  "set-audiobook-chapter-narrator": action("production", "command", "voice", "external-network-action", ["chapters"]),
  "quote-audiobook-narrator": readOnly(QUERY),
  "hear-audiobook-line": action("production", "generation", "voice", "external-network-action", ["chapters", "sheets"]),
  "set-audiobook-block": action("production", "command", "voice", "external-network-action", ["chapters"]),
  // Block seams (turn 198): Join, Split and Reset are commands on the chapter's record; nothing is read.
  "set-audiobook-seam": action("production", "command", "voice", "authored-change", ["chapters"]),
  "reset-audiobook-seams": action("production", "command", "voice", "authored-change", ["chapters"]),
  "group-chapter-beats": action("production", "command", "voice", "authored-change", ["chapters"]),
  "direct-chapter": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets"]),
  "discard-direction": action("production", "command", "extraction", "external-network-action", ["chapters"]),
  // The director reads the book (turn 184): what it would read is a query; the book note and
  // the chapter notes are commands on the book record; drafting speaker notes asks the model.
  "preview-direction": readOnly(QUERY),
  "set-audiobook-reading-note": action("production", "command", "voice", "authored-change", ["chapters"]),
  "draft-audiobook-speaker-notes": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets"]),
  // The door and the book (SPEC-047 R-29, R-16): a read of every chapter's state, and the
  // chapter's run over the whole book.
  "open-audiobook": readOnly(QUERY),
  "open-audiobook-credits": readOnly(QUERY),
  // The book as a listener hears it, and a picture on a block (turn 186): a read, and a command on the record.
  "open-audiobook-listening": readOnly(QUERY),
  "quote-audiobook-motion": readOnly(QUERY),
  "make-audiobook-motion": action("production", "generation", "bench", "spend-and-compute", ["chapters", "references", "artifacts", "bench"]),
  "stop-audiobook-motion": action("production", "command", "bench", "spend-and-compute", ["chapters"]),
  "choose-audiobook-motion": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  "audiobook-word-timing": action("production", "command", "voice", "spend-and-compute", ["chapters", "artifacts"]),
  "audiobook-words": action("production", "command", "voice", "spend-and-compute", ["chapters", "artifacts"]),
  "set-audiobook-picture": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  "move-audiobook-picture": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  "set-audiobook-picture-focus": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  // The chapter's look (turn 191c): read by the writing service (no picture provider, nothing spent), then the author's lines.
  "derive-audiobook-look": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets"]),
  "set-audiobook-look": action("production", "command", "voice", "authored-change", ["chapters"]),
  "link-audiobook-character": action("production", "command", "voice", "authored-change", ["chapters"]),
  // A kit look chosen for a character in a chapter (turn 193): a pointer on the chapter's record; the look is the kit's and stays unattached.
  "choose-audiobook-look": action("production", "command", "voice", "authored-change", ["chapters"]),
  "read-audiobook-looks": readOnly(QUERY),
  // A picture suggested for a block (turn 191a): read by the writing service, nothing spent; made through the Bench on the price shown.
  "suggest-audiobook-picture": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets", "references"]),
  // Illustrate this chapter (turn 191b): read by the writing service and held; accepted, it makes the pictures one at a time on the one confirmed total.
  "illustrate-chapter": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets", "references"]),
  "refresh-illustration-references": readOnly(QUERY),
  "discard-illustration": action("production", "command", "extraction", "external-network-action", ["chapters"]),
  "accept-illustration": action("production", "generation", "bench", "spend-and-compute", ["chapters", "sheets", "references", "artifacts", "bench"]),
  "stop-illustration": action("production", "command", "bench", "spend-and-compute", ["chapters"]),
  "make-audiobook-picture": action("production", "generation", "bench", "spend-and-compute", ["chapters", "sheets", "references", "artifacts", "bench"]),
  // Picture shapes (design turn 235): the book's shapes are a command on its record; a Tall, one or
  // the book's missing ones, is made through the Bench as any picture is, and stopping is a command.
  "set-audiobook-picture-shapes": action("production", "command", "bench", "authored-change", ["chapters"]),
  "make-audiobook-tall-picture": action("production", "generation", "bench", "spend-and-compute", ["chapters", "artifacts", "bench"]),
  "make-audiobook-tall-pictures": action("production", "generation", "bench", "spend-and-compute", ["chapters", "artifacts", "bench"]),
  "stop-audiobook-tall-pictures": action("production", "command", "bench", "spend-and-compute", ["chapters"]),
  // Update prompt (turn 193d): one person's clothing words rewritten by the writing service for the look chosen for one picture; nothing spent.
  "rewrite-audiobook-picture-prompt": action("production", "generation", "extraction", "external-network-action", ["chapters", "sheets", "references"]),
  // Timing on the blocks (turn 187): a command on the record, and the chapter's mix rendered into the cache.
  "set-audiobook-timing": action("production", "command", "voice", "authored-change", ["chapters"]),
  "set-audiobook-reaction": action("production", "command", "voice", "authored-change", ["chapters"]),
  "set-audiobook-bed": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  "set-audiobook-sound": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  "render-audiobook-mix": readOnly(QUERY),
  "read-audio-studio": readOnly(QUERY),
  "read-audio-heard": readOnly(QUERY),
  "record-audio-heard": humanOnly("Only the person's own listening records what of a mix was heard."),
  "read-audio-studio-source": readOnly(QUERY),
  "preview-audio-studio": readOnly(QUERY),
  "stop-audio-studio-preview": readOnly(QUERY),
  "decide-audio-studio-proposal": humanOnly("Only the authenticated editor can keep or apply a reviewed Audio Studio proposal."),
  "edit-audio-studio": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  // Propose timing (turn 187b): read off the chapter, nothing spent; its acceptance is a command on the record.
  "propose-audiobook-timing": readOnly(QUERY),
  "accept-audiobook-timing": action("production", "command", "voice", "authored-change", ["chapters", "artifacts"]),
  // The audiobook's web package and the world's packages (turn 186e): a file the host writes, and a read.
  "export-audiobook-player": action("production", "host-action", "export", "export", ["chapters", "artifacts", "exports"]),
  "export-audiobook-chapters": action("production", "host-action", "export", "export", ["chapters", "artifacts", "exports"]),
  // An interactive movie's or a visual novel's story package reads its routing and scenes too (SPEC-058 R-89).
  "export-arke-player": action("production", "host-action", "export", "export", ["chapters", "routing", "scenes", "artifacts", "exports"]),
  "export-audiobook-video": action("production", "host-action", "export", "export", ["chapters", "artifacts", "exports"]),
  "read-audiobook-video": readOnly(QUERY),
  // What Export → Arke Player would make of a story (turn 245a – 245c): read the way the export reads it, nothing made.
  "read-story-export": readOnly(QUERY),
  "list-web-packages": readOnly(QUERY),
  "read-audiobook-book": action("production", "generation", "voice", "external-network-action", ["chapters", "sheets"]),
  "stop-audiobook-book": action("production", "command", "voice", "external-network-action", ["chapters"]),
  "accept-direction": action("production", "command", "voice", "external-network-action", ["chapters"]),
  // A manuscript out and in (turn 131): a file the host writes, a file the host picks.
  "list-story-publications": readOnly(QUERY),
  "publish-story": humanOnly("Publication source changes and edition creation require the author’s explicit review."),
  "export-manuscript": action("production", "host-action", "export", "export", ["chapters", "exports"]),
  "open-exports-folder": globalOnly(GLOBAL_OPERATION),
  "pick-manuscript": humanOnly("Opening the manuscript picker is a human evidence-control gesture."),
  "import-manuscript": action("production", "host-action", "artifact-store", "host-file-access", ["chapters"]),
  "reread-manuscript": action("production", "command", "artifact-store", "host-file-access", ["chapters"]),
  "cancel-manuscript": action("production", "command", "artifact-store", "host-file-access", ["chapters"]),
  "resolve-extraction": humanOnly("Only the person can resolve extracted facts and their open choices.", "extraction"),
  "check-updates": readOnly(QUERY),
  "download-update": globalOnly(GLOBAL_OPERATION),
  "install-update-and-restart": globalOnly(GLOBAL_OPERATION),
  "install-update-on-close": globalOnly(GLOBAL_OPERATION),
  "acknowledge-update": globalOnly(GLOBAL_OPERATION),
  "generate-diagnostics": globalOnly(GLOBAL_OPERATION),
  "recovery-set-mode": humanOnly(HUMAN_DECISION),
  "recovery-set-advanced": humanOnly(HUMAN_DECISION),
  "recovery-set-preferences": humanOnly(HUMAN_DECISION),
  "recovery-history-control": humanOnly(HUMAN_DECISION),
  "recovery-action": humanOnly("A host owner reviews the exact service retry before approving it."),
  "recovery-history-read": globalOnly(GLOBAL_OPERATION),
  // One real, priced request to learn whether a reader can group (design turn 185): a person runs it.
  "probe-grouped-read": humanOnly("The grouped-read probe spends one request so a person can listen to it."),
  "refresh-diagnostics": readOnly(QUERY),
  "production-spend-refresh": readOnly(QUERY),
  "refresh-system-resources": humanOnly("The System overview samples local host resources as a bounded UI observation."),
  "open-data-folder": globalOnly(GLOBAL_OPERATION),
  "bench-open": humanOnly("Opening or implicitly creating a Bench session is a human workspace control."),
  "bench-open-subject": humanOnly("Opening a subject in Bench is a human handoff control, not an action on that subject."),
  "bench-rebuild-subject": action("production", "command", "bench", "authored-change", ["bench", "production-metadata", "scenes", "shots", "boards"]),
  "bench-new-session": humanOnly("Creating a blank Bench workspace is a human workspace control."),
  "bench-close": readOnly("Closes only the current Bench projection."),
  "bench-set-title": action("world", "command", "bench", "authored-change", ["bench"]),
  "bench-compose": action("world", "command", "bench", "authored-change", ["bench", "references"]),
  "bench-add-reference": action("world", "command", "bench", "authored-change", ["bench", "references", "artifacts", "takes"]),
  "bench-remove-reference": action("world", "command", "bench", "destructive-change", ["bench", "references"]),
  "bench-upload-references": action("world", "host-action", "host", "host-file-access", ["bench", "references", "artifacts"]),
  "bench-enhance-brief": readOnly("Returns an optional draft prompt without changing the Bench composer."),
  "bench-draft-lyrics": readOnly("Returns a lyrics draft without changing the Bench composer."),
  "bench-preset-save": globalOnly("Bench presets are application-global rather than world-scoped creative state."),
  "bench-preset-delete": globalOnly("Bench presets are application-global rather than world-scoped creative state."),
  "bench-dispatch": action("world", "generation", "bench", "spend-and-compute", ["bench", "references", "artifacts", "voices", "jobs"]),
  "bench-rerun": action("world", "generation", "bench", "spend-and-compute", ["bench", "takes", "jobs"], { preparation: GENERATION_QUOTE }),
  "bench-keep": action("world", "command", "bench", "authored-change", ["bench", "takes", "artifacts"]),
  "bench-use-reference": humanOnly("Selecting an existing Bench image into a character kit is an explicit author choice."),
  "bench-accept": action("production", "take-review", "bench", "authored-change", ["bench", "takes", "scenes", "shots", "boards"]),
  "bench-discard": action("world", "destructive", "bench", "destructive-change", ["bench", "takes"]),
  "bench-clear-view": action("world", "destructive", "bench", "destructive-change", ["bench", "takes"]),
  "bench-take-files": readOnly(QUERY),
  "bench-upscale": action("world", "generation", "bench", "spend-and-compute", ["bench", "takes", "jobs"], { preparation: GENERATION_QUOTE }),
  // Deleting removes files from disk after the person's one confirm (design turn 180); nothing
  // can be restored from the session afterwards, so the confirm is the person's, not Arke's.
  "bench-delete": humanOnly("Deleting a take's files is confirmed by the person who sees the file list."),
  "bench-select-take": action("world", "command", "bench", "authored-change", ["bench", "takes"]),
  // The brush is the person's: Arke's own fix, from a note, is its card (design turn 297d), a later step.
  "bench-fix-spot": humanOnly("Fix a spot is marked on the picture by the person who sees it."),
  "bench-follow-spot": humanOnly("A take's spot is pressed on its frame by the person who sees it."),
  "stage-artifact-reference": action("world", "command", "world-store", "authored-change", ["artifacts", "references"]),
  "attach-files-correlated": action("world", "host-action", "host", "host-file-access", ["artifacts"]),
  "convert-performance": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "plan-table-read": readOnly(QUERY),
  "prepare-table-read": action("production", "generation", "voice", "spend-and-compute", ["scenes", "sheets", "voices"]),
  "save-rehearsal-note": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "designate-performance-bible": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "clear-performance-bible": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "prepare-performance-generation": action("production", "generation", "voice", "spend-and-compute", ["scenes", "sheets", "voices"]),
  "generate-performance": action("production", "generation", "voice", "spend-and-compute", ["scenes", "sheets", "voices"]),
  "cancel-performance-generation": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "propose-performance-duration": action("production", "command", "scene-store", "authored-change", ["performances", "scenes"]),
  "place-selected-performance": action("production", "command", "timeline", "authored-change", ["performances", "scenes", "timeline"]),
  "clear-performance-selection": action("production", "command", "production-store", "authored-change", ["performances"]),
  "quote-topview": humanOnly("Only the director requests a live price for this Take Score."),
  "approve-topview-take": humanOnly("Sending the approved references and spending Topview credits require the director."),
  "inspect-take-score": humanOnly("The director inspects the approved scene and its local estimate."),
  "approve-animatic": humanOnly("The director approves the scene they watched."),
  "review-final-scene": humanOnly("Only the director can confirm watching the finished scene."),
  "check-performance-words": humanOnly("The director checks the recording and explains any exception."),
  "review-return-finding": humanOnly("Only a reviewer can flag a picture problem, allow an exception or reopen a finding."),
  "review-return-sync": humanOnly("Only a reviewer can judge a watched passage against the approved voice."),
  "restore-topview-return": humanOnly("The director restores the previous picture from Take diagnostics or with a cited rejection."),
  "apply-return-conform": humanOnly("The director chooses picture and checked dialogue together, muted picture, checked dialogue or the original recordings."),
  "review-performance": humanOnly("Only the person can audition and review a performance.", "performance"),
  "purge-performance": humanOnly("Only the person can purge performance media.", "performance"),
  "keep-performance-recording": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "keep-guide-reading": humanOnly("Only the director can choose and attest to a guide excerpt."),
  "resume-character-voice-sample": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions.", "voice-sample"),
  "prepare-character-voice-sample": action("production", "generation", "voice", "spend-and-compute", ["sheets", "voices", "voice-samples"]),
  "accept-character-voice-sample": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions.", "voice-sample"),
  "clear-character-voice-sample": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "withdraw-character-voice-sample": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "generate-character-voice-sample": action("production", "generation", "voice", "spend-and-compute", ["sheets", "references"]),
  "prepare-master-audio-reference": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "prepare-performance-audio-reference": humanOnly("The audio panel owns explicit source audition, rights, review and spend decisions."),
  "cancel-key-art-prompt": humanOnly(HUMAN_DECISION),
  "record-dialogue-feedback": humanOnly(HUMAN_DECISION),
  "check-take": readOnly("Checking a take measures it and records what was found beside it; it changes no take, shot or choice, and Arke reads the result with list_takes."),
  // Issue 3410: Arke cuts a board again by accepting it on a take-review card, which cuts it where its picture cuts first.
  "recut-board": action("production", "take-review", "take-review", "authored-change", ["takes", "shots", "scenes"]),
  "propose-shot-visual-facts": humanOnly("The user confirms authored on-screen facts; citations and generated inference cannot establish them."),
} as const satisfies Record<ClientMessageKind, CommandMetadata>;

export type ArkeClientCommandRegistry = {
  readonly [K in ClientMessageKind]: ArkeClientCommandDescriptor<K>;
};

// Some authorities predate actions[]: Bible edits, editor requests and authored proposals
// still arrive in their own typed result channels. Name those paths rather than falsely
// blocking working controls or inventing model action kinds (SPEC-050 R-7..R-9).
// A shared authority is not enough: imports that leave candidates unselected do not reach
// atomic import-and-select commands, and chapter edits cannot restore or retire a chapter.
type ConversationPath = ModelWorldChatAction["kind"] | "bibleEdits" | "editorRequests" | "sceneEdits" | "candidateOperations";
const COMMAND_MODEL_PATHS = {
  "timeline-assemble": ["production-timeline-operation"],
  "timeline-history": ["production-timeline-operation"],
  "timeline-transcribe": ["production-timeline-operation"],
  "place-overlay": ["production-timeline-operation"],
  "move-overlay": ["production-timeline-operation"],
  "split-overlay-audio": ["production-timeline-operation"],
  "rejoin-overlay-audio": ["production-timeline-operation"],
  "remove-overlay": ["production-timeline-operation"],
  "voice-line": ["production-audio-generation"],
  "prepare-table-read": ["production-audio-generation"],
  "prepare-performance-generation": ["production-audio-generation"],
  "generate-performance": ["production-audio-generation"],
  "prepare-character-voice-sample": ["production-audio-generation"],
  "generate-character-voice-sample": ["production-audio-generation"],
  "propose-performance-duration": ["production-performance-command"],
  "place-selected-performance": ["production-performance-command"],
  "clear-performance-selection": ["production-performance-command"],
  "use-world-image": ["reference-world-image-result-use"],
  "discard-world-image": ["reference-image-discard"],
  "pick-staged-reference": ["reference-image-import"],
  "upload-master-look": ["reference-image-import"],
  "use-master-look": ["reference-master-look-result-use"],
  "discard-master-look": ["reference-image-discard"],
  "archive-world": ["world-archive"],
  "stage-sheet-edit": ["sheet", "candidateOperations"],
  "restore-sheet-version": ["sheet-restore"],
  "stage-art-direction-change": ["art-direction", "candidateOperations"],
  "set-art-direction": ["art-direction"],
  "stage-canon-entry": ["canon", "candidateOperations"],
  "stage-canon-amendment": ["canon", "candidateOperations"],
  "open-thread": ["canon"],
  "settle-thread": ["canon"],
  "retire-entity": ["canon-retire", "sheet-retire"],
  "create-sheet-from-sentence": ["sheet", "candidateOperations"],
  "promote-guest": ["sheet"],
  "duplicate-sheet": ["sheet"],
  "set-sheet-status": ["sheet"],
  "rename-world": ["world-metadata"],
  "rename-sheet": ["sheet"],
  "assign-voice": ["voice-assignment"],
  "set-sheet-narration": ["sheet"],
  "create-prop": ["prop-authoring"],
  "add-prop-state": ["prop-authoring"],
  "establish-look": ["reference-generation"],
  "choose-anchor": ["reference-result-use"],
  "generate-location-view": ["reference-generation"],
  "import-location-view-candidate": ["reference-import"],
  "accept-location-view": ["reference-result-use"],
  "import-main-photo-candidate": ["reference-import"],
  "import-main-photo": ["reference-import"],
  "import-character-sheet": ["reference-import"],
  "generate-main-photo": ["reference-generation"],
  "generate-character-sheet": ["reference-generation"],
  "accept-character-sheet": ["reference-result-use"],
  "generate-character-looks": ["reference-generation"],
  "accept-character-look": ["reference-result-use"],
  "reject-reference-take": ["reference-review"],
  "promote-character-look": ["reference-change"],
  "attach-character-look": ["reference-change"],
  "lock-tile": ["reference-tile-lock"],
  "generate-missing-tiles": ["reference-generation"],
  "regenerate-tile": ["reference-generation"],
  "compile-grid": ["reference-compile"],
  "designate-compilation": ["reference-change"],
  "set-style-override": ["reference-style"],
  "voice-preview": ["voice-audition"],
  "create-production": ["production-create"],
  "music-track-add": ["production-music"],
  "music-track-update": ["production-music"],
  "music-track-remove": ["production-music"],
  "music-tracks-reorder": ["production-music"],
  "music-set-cover": ["production-music"],
  "propose-story-overview": ["production-overview", "candidateOperations"],
  "propose-season": ["production-season", "candidateOperations"],
  "create-episode": ["production-episode", "candidateOperations"],
  "propose-episode": ["production-episode", "candidateOperations"],
  "reorder-episodes": ["production-episode-order"],
  "create-scene": ["production-scene"],
  "restore-scene": ["production-scene-restore"],
  "delete-scene": ["production-scene-delete"],
  "scene-command": ["production-scene-command"],
  "place-plan": ["production-place-plan"],
  "chapter-review-start": ["chapter-review"],
  "set-voice-pin": ["production-voice-pins"],
  "create-chapter": ["production-chapter"],
  "save-chapter": ["production-chapter"],
  "edit-chapter-plan": ["production-chapter"],
  "save-bible": ["bibleEdits"],
  "reorder-chapters": ["production-chapter-order"],
  "reorder-scenes": ["production-scene-order"],
  "set-production-aspect": ["production-metadata"],
  "set-production-clips": ["production-metadata"],
  "set-production-look": ["production-metadata"],
  "set-production-model": ["production-model"],
  "record-traversal": ["production-routing-traversal"],
  "propose-branch-canon": ["production-branch-canon"],
  "export-interactive": ["production-interactive-export"],
  "compile-scene-board": ["production-board-compile"],
  "export-scene-board": ["production-board-export"],
  "frame-run-start": ["production-frame-run-start"],
  "frame-run-pause": ["production-frame-run-pause"],
  "frame-run-resume": ["production-frame-run-resume"],
  "frame-run-cancel": ["production-frame-run-cancel"],
  "frame-run-retry-step": ["production-frame-run-retry-step"],
  "frame-run-retry-cell": ["production-frame-run-retry-cell"],
  "dispatch-scene-planned": ["production-scene-dispatch"],
  "plan-cancel": ["production-plan-cancel"],
  "accept-take": ["production-take-review"],
  "recut-board": ["production-take-review"],
  "bench-accept": ["production-take-file"],
  "clear-shot-frame": ["production-shot-frame-clear"],
  "stage-playblast": ["production-stage-playblast"],
  "reject-take": ["production-take-review"],
  "set-trim": ["production-take-trim"],
  "timeline-move-picture": ["editorRequests"],
  "timeline-command": ["editorRequests"],
  "spine-command": ["audio-spine-command"],
  "upload-artifacts": ["artifact-import"],
  "export-cut": ["production-cut-export"],
  "export-comic": ["production-comic-export"],
  "make-comic-page": ["production-comic-make"],
  "set-comic-settings": ["production-comic-mode"],
  "cancel-export": ["production-export-cancel"],
  "export-world": ["world-export"],
  "file-artifact": ["artifact-import"],
  "clone-voice": ["voice-clone"],
  "import-folder": ["artifact-import"],
  "extract-artifact": ["artifact-extraction"],
  "stop-extraction": ["artifact-extraction-stop"],
  "bench-dispatch": ["bench-generation"],
  // A track's takes are a Bench generation naming the track; the rest are typed actions (SPEC-060).
  "music-track-make": ["bench-generation"],
  "music-track-choose": ["music-track-choose"],
  "music-track-edit": ["music-track-edit"],
  "music-sequence-set": ["music-sequence-set"],
  "bench-rerun": ["bench-generation"],
  "bench-keep": ["bench-keep"],
  "bench-select-take": ["bench-select"],
  "bench-discard": ["bench-discard"],
  "generate-world-image": ["image-generation"],
  "generate-master-look": ["image-generation"],
  "run-build-item": ["build-item-run"],
  "stage-artifact-reference": ["artifact-reference"],
} as const satisfies Partial<Record<ClientMessageKind, readonly ConversationPath[]>>;

function commandReachability(kind: ClientMessageKind, metadata: SupportedMetadata) {
  const reachedBy: readonly ConversationPath[] = COMMAND_MODEL_PATHS[kind as keyof typeof COMMAND_MODEL_PATHS] ?? [];
  if (reachedBy.length > 0) return { reachedBy, support: metadata.support };
  const preparation = metadata.support.preparation;
  return {
    reachedBy,
    support: {
      ...metadata.support,
      preparation: blocked(
        preparation.state === "blocked" ? [...preparation.blockingSeams, "no-model-action"] : ["no-model-action"],
        `${kind} has no model action or typed turn-result channel. Cannot prepare it from conversation.${preparation.state === "blocked" ? ` ${preparation.reason}` : ""}`,
      ),
    },
  };
}

function conversationCommandSchema(kind: ClientMessageKind, schema: z.ZodDiscriminatedUnionOption<"kind">): z.ZodTypeAny {
  // Reach can cover fewer variants than the person's control: editor requests cannot detach
  // live-source audio, and ordinary imports do not place media or choose borrowed paths.
  switch (kind) {
    case "timeline-command": return schema.extend({ commands: ModelEditorRequestSchema.shape.commands });
    case "scene-command": return schema.omit({ stageReviewId: true }).extend({ command: ChatSceneCommandSchema });
    case "stage-art-direction-change":
    case "set-art-direction": return schema.extend({ masterLook: z.null().optional() });
    case "open-thread": return schema.extend({ candidates: z.array(CanonIdSchema).max(10).default([]) });
    case "save-bible": return schema.extend({ text: z.string().max(BIBLE_EDIT_BOUNDS.text) });
    case "upload-artifacts": return schema.omit({ editor: true, sourcePaths: true, browserFiles: true });
    case "pick-staged-reference": return schema.omit({ image: true, worldFile: true });
    // A conversation's import opens the person's picker and nothing else (issue 3146): a dropped
    // file's path is the host's to name, and a studio picture is chosen in the picker's own screen.
    case "import-main-photo-candidate":
    case "import-character-sheet": return schema.omit({ sourcePath: true, image: true });
    case "import-main-photo": return schema.omit({ sourcePath: true });
    case "clone-voice": return schema.omit({ language: true, clipId: true, consent: true });
    case "bench-dispatch": return schema.omit({ confirmedSpeechMicroUsd: true, voiceUploadConfirmedFor: true });
    default: return schema;
  }
}

function buildClientRegistry(): ArkeClientCommandRegistry {
  const schemas = new Map<ClientMessageKind, z.ZodDiscriminatedUnionOption<"kind">>();
  for (const option of ClientMessageSchema.options) {
    const field = option.shape.kind as z.ZodLiteral<string>;
    if (zodTypeName(field) !== "ZodLiteral" || typeof field.value !== "string") {
      throw new Error("ClientMessageSchema has an option without a literal kind");
    }
    const kind = field.value as ClientMessageKind;
    if (schemas.has(kind)) throw new Error(`ClientMessageSchema repeats ${kind}`);
    schemas.set(kind, option);
  }

  const built: Partial<Record<ClientMessageKind, ArkeClientCommandDescriptor>> = {};
  for (const kind of Object.keys(CLIENT_COMMAND_METADATA) as ClientMessageKind[]) {
    const schema = schemas.get(kind);
    if (!schema) throw new Error(`Arke command registry classifies unknown command ${kind}`);
    const metadata = CLIENT_COMMAND_METADATA[kind];
    built[kind] = {
      kind, schema, ...metadata,
      ...(metadata.classification === "supported-by-arke" ? { ...commandReachability(kind, metadata), conversationSchema: conversationCommandSchema(kind, schema) } : {}),
    } as ArkeClientCommandDescriptor;
  }
  for (const kind of schemas.keys()) {
    if (!(kind in built)) throw new Error(`Arke command registry does not classify ${kind}`);
  }
  return Object.freeze(built) as ArkeClientCommandRegistry;
}

export const ARKE_CLIENT_COMMAND_REGISTRY = buildClientRegistry();

/** Internal preparation shapes, kept out of client-command parity and the model catalogue. */
const WORLD_CHAT_ACTION_REGISTRY = {
  // A paired agent's install of a managed component (SPEC-067 R-30; application/agent-setup-card.ts).
  // Here so the lifecycle binds it as a card. No model action maps to it: worldChatActionDescriptor`n  // prefixes world-chat-, and this kind is reached only from an agent's prepare_action.
  "agent-setup-install": {
    kind: "agent-setup-install",
    schema: AgentSetupInstallActionSchema,
    ...action("world", "setup", "setup", "external-network-action", []),
  },
  // A paired agent's standing approval (SPEC-067 R-25a; application/agent-standing-card.ts). As the
  // install above: bound as a card, and reached only from an agent's prepare_action. A command
  // card under an authority every build has, so its first use raises no world.
  "agent-standing-approval": {
    kind: "agent-standing-approval",
    schema: AgentStandingApprovalActionSchema,
    ...action("world", "command", "world-store", "world-administration", []),
  },
  // A paired agent's two ways to bring a file in with no file dialog (SPEC-067 R-11, R-35; issue 3670;
  // application/agent-file-cards.ts). As the two above: bound as cards, reached only from an agent's
  // prepare_action, and command cards under authorities every build has.
  "agent-file-inbox": {
    kind: "agent-file-inbox",
    schema: AgentFileInboxPayloadSchema,
    ...action("world", "command", "artifact-store", "authored-change", []),
  },
  "agent-use-filed-picture": {
    kind: "agent-use-filed-picture",
    schema: AgentUseFiledPicturePayloadSchema,
    ...action("world", "command", "reference-kit", "authored-change", []),
  },
  "world-chat-proposal": {
    kind: "world-chat-proposal",
    schema: WorldChatProposalActionSchema,
    ...action("world", "authored-diff", "proposal-manager", "authored-change", []),
  },
  "world-chat-bible-edit": {
    kind: "world-chat-bible-edit",
    schema: WorldChatBibleActionSchema,
    ...action("world", "authored-diff", "bible", "authored-change", ["bible"]),
  },
  "world-chat-scene-edit": {
    kind: "world-chat-scene-edit",
    schema: WorldChatSceneActionSchema,
    ...action("production", "authored-diff", "scene-store", "authored-change", ["scenes"]),
  },
  "world-chat-editor-request": {
    kind: "world-chat-editor-request",
    schema: WorldChatEditorRequestActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline"]),
  },
  "world-chat-transition-proposal": { kind: "world-chat-transition-proposal", schema: WorldChatTransitionProposalActionSchema, ...action("production", "command", "timeline", "authored-change", ["timeline", "editor-requests"]) },
  "world-chat-picture-proposal": { kind: "world-chat-picture-proposal", schema: WorldChatPictureProposalActionSchema, ...action("production", "command", "timeline", "authored-change", ["timeline", "editor-requests"]) },
  "world-chat-audio-studio-proposal": { kind: "world-chat-audio-studio-proposal", schema: WorldChatAudioStudioProposalActionSchema, ...action("production", "command", "voice", "authored-change", ["chapters"]) },
  "world-chat-effect-proposal": {
    kind: "world-chat-effect-proposal", schema: WorldChatEffectProposalActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline", "editor-requests"]),
  },
  "world-chat-world-metadata": {
    kind: "world-chat-world-metadata",
    schema: WorldChatWorldMetadataActionSchema,
    ...action("world", "authored-diff", "world-store", "authored-change", ["world-metadata", "art-direction"]),
  },
  "world-chat-canon": {
    kind: "world-chat-canon",
    schema: WorldChatCanonActionSchema,
    ...action("world", "authored-diff", "proposal-manager", "authored-change", ["canon", "sheets"]),
  },
  "world-chat-canon-retire": {
    kind: "world-chat-canon-retire",
    schema: WorldChatCanonRetireActionSchema,
    ...action("world", "destructive", "world-store", "destructive-change", ["canon", "sheets"]),
  },
  "world-chat-canon-restore": {
    kind: "world-chat-canon-restore",
    schema: WorldChatCanonRestoreActionSchema,
    ...action("world", "authored-diff", "world-store", "authored-change", ["canon", "sheets"]),
  },
  "world-chat-sheet": {
    kind: "world-chat-sheet",
    schema: WorldChatSheetActionSchema,
    ...action("world", "authored-diff", "proposal-manager", "authored-change", ["sheets", "canon"]),
  },
  "world-chat-sheet-retire": {
    kind: "world-chat-sheet-retire",
    schema: WorldChatSheetRetireActionSchema,
    ...action("world", "destructive", "world-store", "destructive-change", ["sheets", "canon"]),
  },
  "world-chat-sheet-restore": {
    kind: "world-chat-sheet-restore",
    schema: WorldChatSheetRestoreActionSchema,
    ...action("world", "authored-diff", "world-store", "authored-change", ["sheets", "canon"]),
  },
  "world-chat-art-direction": {
    kind: "world-chat-art-direction",
    schema: WorldChatArtDirectionActionSchema,
    ...action("world", "authored-diff", "proposal-manager", "authored-change", ["art-direction"]),
  },
  "world-chat-art-direction-restore": {
    kind: "world-chat-art-direction-restore",
    schema: WorldChatArtDirectionRestoreActionSchema,
    ...action("world", "authored-diff", "world-store", "authored-change", ["art-direction"]),
  },
  "world-chat-artifact-import": {
    kind: "world-chat-artifact-import",
    schema: WorldChatArtifactImportActionSchema,
    ...action("world", "host-action", "artifact-store", "host-file-access", ["artifacts"]),
  },
  "world-chat-artifact-metadata": {
    kind: "world-chat-artifact-metadata",
    schema: WorldChatArtifactMetadataActionSchema,
    ...action("world", "authored-diff", "artifact-store", "authored-change", ["artifacts", "production-metadata"]),
  },
  "world-chat-artifact-extraction": {
    kind: "world-chat-artifact-extraction",
    schema: WorldChatArtifactExtractionActionSchema,
    ...action("world", "command", "extraction", "external-network-action", ["artifacts", "canon", "sheets"]),
  },
  "world-chat-artifact-extraction-stop": {
    kind: "world-chat-artifact-extraction-stop",
    schema: WorldChatArtifactExtractionStopActionSchema,
    ...action("world", "command", "extraction", "external-network-action", ["artifacts"]),
  },
  "world-chat-artifact-extraction-review": {
    kind: "world-chat-artifact-extraction-review",
    schema: WorldChatArtifactExtractionReviewActionSchema,
    ...action("world", "take-review", "extraction", "authored-change", ["artifacts", "canon", "sheets"], {
      preparation: blocked(["no-model-action"], "Extraction choices belong to the person's in-thread review card."),
      execution: blocked(["no-model-action"], "Extraction choices belong to the person's in-thread review card."),
    }),
  },
  "world-chat-artifact-reference": {
    kind: "world-chat-artifact-reference",
    schema: WorldChatArtifactReferenceActionSchema,
    ...action("world", "command", "world-store", "authored-change", ["artifacts", "references"]),
  },
  "world-chat-reference-import": {
    kind: "world-chat-reference-import",
    schema: WorldChatReferenceImportActionSchema,
    ...action("world", "host-action", "host", "host-file-access", ["sheets", "references"]),
  },
  "world-chat-reference-result-use": {
    kind: "world-chat-reference-result-use",
    schema: WorldChatReferenceResultUseActionSchema,
    ...action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references"]),
  },
  "world-chat-reference-review": {
    kind: "world-chat-reference-review",
    schema: WorldChatReferenceReviewActionSchema,
    ...action("world", "take-review", "take-review", "authored-change", ["sheets", "references"]),
  },
  "world-chat-reference-change": {
    kind: "world-chat-reference-change",
    schema: WorldChatReferenceChangeActionSchema,
    ...action("world", "authored-diff", "reference-kit", "authored-change", ["sheets", "references"]),
  },
  "world-chat-reference-tile-lock": {
    kind: "world-chat-reference-tile-lock",
    schema: WorldChatReferenceTileLockActionSchema,
    ...action("world", "take-review", "reference-kit", "authored-change", ["sheets", "references"]),
  },
  "world-chat-reference-compile": {
    kind: "world-chat-reference-compile",
    schema: WorldChatReferenceCompileActionSchema,
    ...action("world", "command", "reference-kit", "spend-and-compute", ["sheets", "references"]),
  },
  "world-chat-reference-style": {
    kind: "world-chat-reference-style",
    schema: WorldChatReferenceStyleActionSchema,
    ...action("world", "setting", "reference-kit", "authored-change", ["sheets", "art-direction", "references"]),
  },
  "world-chat-reference-generation": {
    kind: "world-chat-reference-generation",
    schema: WorldChatReferenceGenerationActionSchema,
    ...action("world", "generation", "job-queue", "spend-and-compute", ["sheets", "art-direction", "references"]),
  },
  "world-chat-reference-image-import": {
    kind: "world-chat-reference-image-import",
    schema: WorldChatReferenceImageImportActionSchema,
    ...action("world", "host-action", "host", "host-file-access", ["references"]),
  },
  "world-chat-reference-world-image-result-use": {
    kind: "world-chat-reference-world-image-result-use",
    schema: WorldChatReferenceWorldImageResultUseActionSchema,
    ...action("world", "take-review", "world-store", "authored-change", ["references", "world-metadata"]),
  },
  "world-chat-reference-master-look-result-use": {
    kind: "world-chat-reference-master-look-result-use",
    schema: WorldChatReferenceMasterLookResultUseActionSchema,
    ...action("world", "take-review", "proposal-manager", "authored-change", ["references", "art-direction"]),
  },
  "world-chat-reference-image-discard": {
    kind: "world-chat-reference-image-discard",
    schema: WorldChatReferenceImageDiscardActionSchema,
    ...action("world", "destructive", "world-store", "destructive-change", ["references"]),
  },
  "world-chat-voice-assignment": {
    kind: "world-chat-voice-assignment",
    schema: WorldChatVoiceAssignmentActionSchema,
    ...action("world", "setting", "voice", "authored-change", ["sheets", "voices"]),
  },
  "world-chat-prop-authoring": {
    kind: "world-chat-prop-authoring", schema: WorldChatPropAuthoringActionSchema,
    ...action("world", "command", "reference-kit", "authored-change", ["references", "sheets"]),
  },
  "world-chat-prop-reference": {
    kind: "world-chat-prop-reference", schema: WorldChatPropReferenceActionSchema,
    ...action("world", "take-review", "reference-kit", "authored-change", ["references", "artifacts"]),
  },
  "world-chat-voice-audition": {
    kind: "world-chat-voice-audition",
    schema: WorldChatVoiceAuditionActionSchema,
    ...action("world", "generation", "voice", "privacy-sensitive", ["sheets", "voices"], {
      execution: GENERATION_QUOTE,
    }),
  },
  "world-chat-voice-clone": {
    kind: "world-chat-voice-clone",
    schema: WorldChatVoiceCloneActionSchema,
    ...action("world", "host-action", "voice", "privacy-sensitive", ["sheets", "voices"]),
  },
  "world-chat-voice-clip-review": {
    kind: "world-chat-voice-clip-review",
    schema: WorldChatVoiceClipReviewActionSchema,
    ...action("production", "take-review", "take-review", "authored-change", ["takes", "sheets"]),
  },
  "world-chat-world-archive": {
    kind: "world-chat-world-archive",
    schema: WorldChatWorldArchiveActionSchema,
    ...action("world", "destructive", "world-store", "world-administration", ["world-metadata"]),
  },
  "world-chat-world-export": {
    kind: "world-chat-world-export",
    schema: WorldChatWorldExportActionSchema,
    ...action("world", "host-action", "export", "export", ["world-metadata", "artifacts"]),
  },
  "world-chat-production-style": {
    kind: "world-chat-production-style",
    schema: WorldChatProductionStyleActionSchema,
    ...action("production", "setting", "production-store", "authored-change", ["production-metadata", "art-direction"]),
  },
  "world-chat-production-create": {
    kind: "world-chat-production-create",
    schema: WorldChatProductionCreateActionSchema,
    ...action("world", "command", "production-store", "authored-change", ["production-metadata", "series"]),
  },
  "world-chat-production-metadata": {
    kind: "world-chat-production-metadata",
    schema: WorldChatProductionMetadataActionSchema,
    // The timeline is read only for a frame-rate change (world-chat/actions.ts `actionRequirements`):
    // a cut's timeline runs to thousands of entries, and a look or a title must not wait on it.
    ...action("production", "authored-diff", "production-store", "authored-change", ["production-metadata", "series"]),
  },
  "world-chat-production-model": {
    kind: "world-chat-production-model",
    schema: WorldChatProductionModelActionSchema,
    ...action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  },
  // A music track's take, its edit and the album's sequence (SPEC-060 R-10 – R-13).
  "world-chat-music-track-choose": { kind: "world-chat-music-track-choose", schema: WorldChatMusicTrackChooseActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["production-metadata", "bench"]) },
  "world-chat-music-track-edit": { kind: "world-chat-music-track-edit", schema: WorldChatMusicTrackEditActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["production-metadata"]) },
  "world-chat-music-sequence-set": { kind: "world-chat-music-sequence-set", schema: WorldChatMusicSequenceActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["production-metadata"]) },
  "world-chat-production-series": {
    kind: "world-chat-production-series",
    schema: WorldChatProductionSeriesActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["production-metadata", "series"]),
  },
  "world-chat-production-overview": {
    kind: "world-chat-production-overview",
    schema: WorldChatProductionOverviewActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["story"]),
  },
  "world-chat-production-prose-style": {
    kind: "world-chat-production-prose-style",
    schema: WorldChatProductionProseStyleActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["story"]),
  },
  "world-chat-production-episode-script": {
    kind: "world-chat-production-episode-script",
    schema: WorldChatProductionEpisodeScriptActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["production-metadata"]),
  },
  "world-chat-production-comic-script": {
    kind: "world-chat-production-comic-script",
    schema: WorldChatProductionComicScriptActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["production-metadata"]),
  },
  "world-chat-production-season": {
    kind: "world-chat-production-season",
    schema: WorldChatProductionSeasonActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["seasons"]),
  },
  "world-chat-production-episode": {
    kind: "world-chat-production-episode",
    schema: WorldChatProductionEpisodeActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["episodes"]),
  },
  "world-chat-production-chapter": {
    kind: "world-chat-production-chapter",
    schema: WorldChatProductionChapterActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["chapters", "story"]),
  },
  "world-chat-production-scene": {
    kind: "world-chat-production-scene",
    schema: WorldChatProductionSceneActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["scenes"]),
  },
  "world-chat-production-episode-order": {
    kind: "world-chat-production-episode-order",
    schema: WorldChatProductionEpisodeOrderActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["episodes"]),
  },
  "world-chat-chapter-review": { kind: "world-chat-chapter-review", schema: WorldChatChapterReviewActionSchema,
    ...action("production", "command", "production-store", "external-network-action", ["chapters"]),
  },
  "world-chat-production-voice-pins": { kind: "world-chat-production-voice-pins", schema: WorldChatProductionVoicePinsActionSchema,
    ...action("production", "command", "extraction", "authored-change", ["chapters", "sheets"]),
  },
  "world-chat-production-chapter-order": {
    kind: "world-chat-production-chapter-order",
    schema: WorldChatProductionChapterOrderActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["chapters"]),
  },
  "world-chat-production-scene-order": {
    kind: "world-chat-production-scene-order",
    schema: WorldChatProductionSceneOrderActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["scenes"]),
  },
  "world-chat-production-scene-delete": {
    kind: "world-chat-production-scene-delete",
    schema: WorldChatProductionSceneDeleteActionSchema,
    ...action("production", "destructive", "production-store", "destructive-change", ["scenes"]),
  },
  "world-chat-production-scene-restore": {
    kind: "world-chat-production-scene-restore",
    schema: WorldChatProductionSceneRestoreActionSchema,
    ...action("production", "authored-diff", "production-store", "authored-change", ["scenes"]),
  },
  "world-chat-production-scene-command": {
    kind: "world-chat-production-scene-command",
    schema: WorldChatProductionSceneCommandActionSchema,
    ...action("production", "command", "scene-store", "authored-change", ["scenes"]),
  },
  "world-chat-production-place-plan": {
    kind: "world-chat-production-place-plan", schema: WorldChatProductionPlacePlanActionSchema,
    ...action("production", "authored-diff", "reference-kit", "authored-change", ["place-plan"]),
  },
  "world-chat-production-place-plan-remove": {
    kind: "world-chat-production-place-plan-remove", schema: WorldChatProductionPlacePlanRemoveActionSchema,
    ...action("production", "destructive", "reference-kit", "destructive-change", ["place-plan"]),
  },
  "world-chat-production-board-compile": {
    kind: "world-chat-production-board-compile",
    schema: WorldChatProductionBoardCompileActionSchema,
    ...action("production", "command", "board", "authored-change", ["scenes", "takes", "artifacts"]),
  },
  "world-chat-production-board-export": {
    kind: "world-chat-production-board-export",
    schema: WorldChatProductionBoardExportActionSchema,
    ...action("production", "host-action", "export", "export", ["scenes", "takes", "artifacts"]),
  },
  "world-chat-production-take-import": {
    kind: "world-chat-production-take-import",
    schema: WorldChatProductionTakeImportActionSchema,
    ...action("production", "host-action", "host", "host-file-access", ["scenes", "takes"]),
  },
  "world-chat-production-frame-run-start": { kind: "world-chat-production-frame-run-start", schema: WorldChatProductionFrameRunStartActionSchema,
    ...action("production", "generation", "frame-run", "spend-and-compute", ["scenes", "takes"]) },
  "world-chat-production-frame-run-pause": { kind: "world-chat-production-frame-run-pause", schema: WorldChatProductionFrameRunPauseActionSchema,
    ...action("production", "command", "frame-run", "external-network-action", ["jobs"]) },
  "world-chat-production-frame-run-resume": { kind: "world-chat-production-frame-run-resume", schema: WorldChatProductionFrameRunResumeActionSchema,
    ...action("production", "generation", "frame-run", "spend-and-compute", ["jobs"]) },
  "world-chat-production-frame-run-cancel": { kind: "world-chat-production-frame-run-cancel", schema: WorldChatProductionFrameRunCancelActionSchema,
    ...action("production", "command", "frame-run", "external-network-action", ["jobs"]) },
  "world-chat-production-frame-run-retry-step": { kind: "world-chat-production-frame-run-retry-step", schema: WorldChatProductionFrameRunRetryStepActionSchema,
    ...action("production", "generation", "frame-run", "spend-and-compute", ["jobs"]) },
  "world-chat-production-frame-run-retry-cell": { kind: "world-chat-production-frame-run-retry-cell", schema: WorldChatProductionFrameRunRetryCellActionSchema,
    ...action("production", "generation", "frame-run", "spend-and-compute", ["jobs"]) },
  "world-chat-production-scene-dispatch": { kind: "world-chat-production-scene-dispatch", schema: WorldChatProductionSceneDispatchActionSchema,
    ...action("production", "generation", "dispatch-plan", "spend-and-compute", ["scenes", "takes"]) },
  "world-chat-production-plan-cancel": { kind: "world-chat-production-plan-cancel", schema: WorldChatProductionPlanCancelActionSchema,
    ...action("production", "command", "dispatch-plan", "external-network-action", ["plans"]) },
  "world-chat-production-take-generation": {
    kind: "world-chat-production-take-generation",
    schema: WorldChatProductionTakeGenerationActionSchema,
    ...action("production", "generation", "job-queue", "spend-and-compute", ["scenes", "takes"]),
  },
  "world-chat-production-take-file": {
    kind: "world-chat-production-take-file", schema: WorldChatProductionTakeFileActionSchema,
    ...action("production", "take-review", "bench", "authored-change", ["scenes", "takes"]),
  },
  "world-chat-production-shot-frame-clear": {
    kind: "world-chat-production-shot-frame-clear", schema: WorldChatProductionShotFrameClearActionSchema,
    ...action("production", "command", "take-review", "authored-change", ["scenes", "takes"]),
  },
  "world-chat-production-take-review": {
    kind: "world-chat-production-take-review",
    schema: WorldChatProductionTakeReviewActionSchema,
    ...action("production", "take-review", "take-review", "authored-change", ["takes"]),
  },
  "world-chat-production-take-trim": {
    kind: "world-chat-production-take-trim",
    schema: WorldChatProductionTakeTrimActionSchema,
    ...action("production", "command", "take-review", "authored-change", ["takes"]),
  },
  // What a page of joins showed (issue 3451): a judgement a person approves, with nothing made
  // and nothing spent. It names no read: a join's key is given only by the page it was looked at on.
  "world-chat-production-join-verdicts": {
    kind: "world-chat-production-join-verdicts", schema: WorldChatProductionJoinVerdictsActionSchema,
    ...action("production", "command", "take-review", "authored-change", []),
  },
  // What a take's strip showed of its acting (issue 3452), as a join's verdict is filed: nothing
  // made or spent, and no read named, since a take's key is given only by the strip it was seen on.
  "world-chat-production-take-looks": {
    kind: "world-chat-production-take-looks", schema: WorldChatProductionTakeLooksActionSchema,
    ...action("production", "command", "take-review", "authored-change", []),
  },
  "world-chat-production-stage-construct": {
    kind: "world-chat-production-stage-construct", schema: WorldChatProductionStageConstructActionSchema,
    ...action("production", "host-action", "scene-store", "authored-change", ["scenes"]),
  },
  "world-chat-production-stage-playblast": {
    kind: "world-chat-production-stage-playblast",
    schema: WorldChatProductionStagePlayblastActionSchema,
    ...action("production", "host-action", "scene-store", "host-file-access", ["scenes"]),
  },
  "world-chat-audio-spine-command": {
    kind: "world-chat-audio-spine-command",
    schema: WorldChatAudioSpineActionSchema,
    ...action("production", "command", "audio-spine", "authored-change", ["spine"]),
  },
  "world-chat-production-music": {
    kind: "world-chat-production-music",
    schema: WorldChatProductionMusicActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["production-metadata"]),
  },
  "world-chat-production-timeline-transcribe": { kind: "world-chat-production-timeline-transcribe", schema: WorldChatProductionTimelineTranscribeActionSchema,
    ...action("production", "generation", "timeline", "privacy-sensitive", ["timeline", "scenes", "takes", "artifacts"]) },
  "world-chat-production-timeline-operation": { kind: "world-chat-production-timeline-operation", schema: WorldChatProductionTimelineActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline", "scenes", "takes", "artifacts"]) },
  // Its operations read nothing in common (issue 3409): a line reads the scenes, sheets and voices it
  // is spoken from, a film's sound only the route that makes it. Each operation's reads are required
  // where the turn's action is checked, and the guide names them; this is what every one must have.
  "world-chat-production-audio-generation": { kind: "world-chat-production-audio-generation", schema: WorldChatProductionAudioGenerationActionSchema,
    ...action("production", "generation", "job-queue", "spend-and-compute", []) },
  "world-chat-production-performance-command": { kind: "world-chat-production-performance-command", schema: WorldChatProductionPerformanceActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["performances", "scenes"]) },
  "world-chat-production-audio-cue": { kind: "world-chat-production-audio-cue", schema: WorldChatProductionAudioCueActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline"]) },
  "world-chat-production-routing": {
    kind: "world-chat-production-routing",
    schema: WorldChatProductionRoutingActionSchema,
    ...action("production", "command", "routing", "authored-change", ["routing", "scenes"]),
  },
  "world-chat-production-routing-traversal": {
    kind: "world-chat-production-routing-traversal",
    schema: WorldChatProductionTraversalActionSchema,
    ...action("production", "command", "routing", "authored-change", ["routing", "scenes"]),
  },
  "world-chat-production-branch-canon": {
    kind: "world-chat-production-branch-canon",
    schema: WorldChatProductionBranchCanonActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["routing", "scenes", "canon"]),
  },
  "world-chat-production-interactive-export": {
    kind: "world-chat-production-interactive-export",
    schema: WorldChatProductionInteractiveExportActionSchema,
    ...action("production", "host-action", "export", "export", ["routing", "scenes", "takes", "exports"]),
  },
  "world-chat-production-comic-make": {
    kind: "world-chat-production-comic-make", schema: WorldChatProductionComicMakeActionSchema,
    ...action("production", "generation", "job-queue", "spend-and-compute", ["production-metadata"]),
  },
  "world-chat-production-comic-mode": {
    kind: "world-chat-production-comic-mode", schema: WorldChatProductionComicModeActionSchema,
    ...action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  },
  "world-chat-production-comic-export": {
    kind: "world-chat-production-comic-export", schema: WorldChatProductionComicExportActionSchema,
    ...action("production", "host-action", "export", "export", ["production-metadata"]),
  },
  "world-chat-production-cut-export": {
    kind: "world-chat-production-cut-export",
    schema: WorldChatProductionCutExportActionSchema,
    ...action("production", "host-action", "export", "export", ["timeline", "episodes", "exports"]),
  },
  "world-chat-production-export-cancel": {
    kind: "world-chat-production-export-cancel",
    schema: WorldChatProductionExportCancelActionSchema,
    ...action("production", "command", "export", "external-network-action", ["exports"]),
  },
  "world-chat-image-generation": {
    kind: "world-chat-image-generation", schema: WorldChatImageGenerationActionSchema,
    ...action("world", "generation", "job-queue", "spend-and-compute", ["world-metadata", "sheets", "art-direction", "references"]),
  },
  "world-chat-build-item-run": {
    kind: "world-chat-build-item-run", schema: WorldChatBuildItemRunActionSchema,
    ...action("world", "generation", "job-queue", "spend-and-compute", ["world-metadata", "sheets", "art-direction", "references", "jobs", "founding-build"]),
  },
  "world-chat-bench-keep": { kind: "world-chat-bench-keep", schema: WorldChatBenchKeepActionSchema,
    ...action("world", "command", "bench", "authored-change", ["bench", "artifacts"]) },
  "world-chat-bench-select": { kind: "world-chat-bench-select", schema: WorldChatBenchSelectActionSchema,
    ...action("world", "command", "bench", "authored-change", ["bench"]) },
  "world-chat-bench-discard": { kind: "world-chat-bench-discard", schema: WorldChatBenchDiscardActionSchema,
    ...action("world", "destructive", "bench", "destructive-change", ["bench"]) },
  "world-chat-bench-generation": {
    kind: "world-chat-bench-generation",
    schema: WorldChatBenchGenerationActionSchema,
    ...action("world", "generation", "bench", "spend-and-compute", ["jobs", "generation-routes"]),
  },
} as const;

export interface ArkeBlockedAuthoritySeam {
  readonly kind: string;
  readonly scope: ArkeActionScope;
  readonly cardFamily: ArkeCardFamily;
  readonly authority: ArkeActionAuthority;
  readonly permissionReason: ArkePermissionReason;
  readonly requiredReads: readonly ArkeReadRequirement[];
  readonly support: ArkeActionSupport;
}

/** Typed authorities that do not have a ClientMessage command to classify (SPEC-041 R-52). */
export const ARKE_AUTHORITY_ACTION_REGISTRY = {
  "production-transitions-propose": { kind: "production-transitions-propose", schema: ProductionTransitionsProposeModelActionSchema, ...action("production", "command", "timeline", "authored-change", ["timeline", "editor-requests"]) },
  "production-pictures-propose": { kind: "production-pictures-propose", schema: ProductionPicturesProposeModelActionSchema, ...action("production", "command", "timeline", "authored-change", ["timeline", "editor-requests"]) },
  "production-audio-studio-propose": { kind: "production-audio-studio-propose", schema: ProductionAudioStudioProposeModelActionSchema, ...action("production", "command", "voice", "authored-change", ["chapters"]) },
  "production-effects-propose": { kind: "production-effects-propose", schema: ProductionEffectsProposeModelActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline", "editor-requests"]) },
  "production-timeline-operation": { kind: "production-timeline-operation", schema: ProductionTimelineModelActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline", "scenes", "takes", "artifacts"]) },
  // By operation, as its prepared action's entry says (issue 3409).
  "production-audio-generation": { kind: "production-audio-generation", schema: ProductionAudioGenerationModelActionSchema,
    ...action("production", "generation", "job-queue", "spend-and-compute", []) },
  "production-performance-command": { kind: "production-performance-command", schema: ProductionPerformanceModelActionSchema,
    ...action("production", "command", "production-store", "authored-change", ["performances", "scenes"]) },
  "production-audio-edit": { kind: "production-audio-edit", schema: ProductionAudioEditModelActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline"]) },
  "production-audio-cue": { kind: "production-audio-cue", schema: ProductionAudioCueModelActionSchema,
    ...action("production", "command", "timeline", "authored-change", ["timeline"]) },
  "bench-generation": {
    kind: "bench-generation",
    schema: BenchGenerationModelActionSchema,
    ...action("world", "generation", "bench", "spend-and-compute", ["jobs", "generation-routes"]),
  },
  "audio-spine-command": {
    kind: "audio-spine-command",
    schema: AudioSpineModelActionSchema,
    ...action("production", "command", "audio-spine", "authored-change", ["spine"]),
  },
  "production-routing": {
    kind: "production-routing",
    schema: ProductionRoutingModelActionSchema,
    ...action("production", "command", "routing", "authored-change", ["routing", "scenes"]),
  },
  "production-routing-traversal": {
    kind: "production-routing-traversal",
    schema: ProductionTraversalModelActionSchema,
    ...action("production", "command", "routing", "authored-change", ["routing", "scenes"]),
  },
  "production-branch-canon": {
    kind: "production-branch-canon",
    schema: ProductionBranchCanonModelActionSchema,
    ...action("production", "authored-diff", "proposal-manager", "authored-change", ["routing", "scenes", "canon"]),
  },
  "production-interactive-export": {
    kind: "production-interactive-export",
    schema: ProductionInteractiveExportModelActionSchema,
    ...action("production", "host-action", "export", "export", ["routing", "scenes", "takes", "exports"]),
  },
  "production-board-export": {
    kind: "production-board-export",
    schema: ProductionBoardExportModelActionSchema,
    ...action("production", "host-action", "export", "export", ["scenes", "takes", "artifacts"]),
  },
  "production-comic-make": {
    kind: "production-comic-make", schema: ProductionComicMakeModelActionSchema,
    ...action("production", "generation", "job-queue", "spend-and-compute", ["production-metadata"]),
  },
  "production-comic-mode": {
    kind: "production-comic-mode", schema: ProductionComicModeModelActionSchema,
    ...action("production", "setting", "production-store", "authored-change", ["production-metadata"]),
  },
  "production-comic-export": {
    kind: "production-comic-export", schema: ProductionComicExportModelActionSchema,
    ...action("production", "host-action", "export", "export", ["production-metadata"]),
  },
  "production-cut-export": {
    kind: "production-cut-export",
    schema: ProductionCutExportModelActionSchema,
    ...action("production", "host-action", "export", "export", ["timeline", "episodes", "exports"]),
  },
  "production-export-cancel": {
    kind: "production-export-cancel",
    schema: ProductionExportCancelModelActionSchema,
    ...action("production", "command", "export", "external-network-action", ["exports"]),
  },
} as const;

/** Intended authorities whose semantic boundary is not implemented yet. */
export const ARKE_BLOCKED_AUTHORITY_SEAMS: Readonly<Record<string, ArkeBlockedAuthoritySeam>> = {
  "world-release-target": {
    kind: "world-release-target",
    scope: "world",
    cardFamily: "host-action",
    authority: "release-target",
    permissionReason: "external-network-action",
    requiredReads: ["exports"],
    support: {
      preparation: blocked(["release-target-connector"], "No world-scoped ReleaseTarget connector is installed."),
      reads: blocked(["release-target-connector"], "Release targets cannot be enumerated without a connector."),
      execution: blocked(["release-target-connector"], "Publishing requires the SPEC-025 ReleaseTarget authority."),
    },
  },
  "production-release-target": {
    kind: "production-release-target",
    scope: "production",
    cardFamily: "host-action",
    authority: "release-target",
    permissionReason: "external-network-action",
    requiredReads: ["production-metadata", "exports"],
    support: {
      preparation: blocked(["release-target-connector"], "No production-scoped ReleaseTarget connector is installed."),
      reads: blocked(["release-target-connector"], "Release targets cannot be enumerated without a connector."),
      execution: blocked(["release-target-connector"], "Publishing requires the SPEC-025 ReleaseTarget authority."),
    },
  },
};

export const ARKE_ACTION_REGISTRY = Object.freeze({
  clientCommands: ARKE_CLIENT_COMMAND_REGISTRY,
  authorities: ARKE_AUTHORITY_ACTION_REGISTRY,
  blockedAuthorities: ARKE_BLOCKED_AUTHORITY_SEAMS,
});

export interface ModelActionField {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
}

export interface ModelActionCatalogueEntry {
  readonly kind: string;
  readonly description: string;
  readonly scope: ArkeActionScope;
  readonly cardFamily: ArkeCardFamily;
  readonly authority: ArkeActionAuthority;
  readonly permissionReason: ArkePermissionReason;
  readonly requiredReads: readonly ArkeReadRequirement[];
  readonly support: ArkeActionSupport;
  readonly reachedBy?: readonly string[];
  /** Empty while preparation is blocked, so unsafe legacy fields are not advertised to the model. */
  readonly fields: readonly ModelActionField[];
}

function zodTypeName(schema: z.ZodTypeAny): string {
  return (schema._def as { typeName?: string }).typeName ?? "";
}

function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  for (;;) {
    const typeName = zodTypeName(current);
    if (typeName === "ZodOptional" || typeName === "ZodNullable") {
      current = (current as z.ZodOptional<z.ZodTypeAny> | z.ZodNullable<z.ZodTypeAny>).unwrap();
      continue;
    }
    if (typeName === "ZodDefault") {
      current = (current as z.ZodDefault<z.ZodTypeAny>).removeDefault();
      continue;
    }
    if (typeName === "ZodCatch") {
      current = (current as z.ZodCatch<z.ZodTypeAny>).removeCatch();
      continue;
    }
    if (typeName === "ZodEffects") {
      current = (current as z.ZodEffects<z.ZodTypeAny>).innerType();
      continue;
    }
    return current;
  }
}

function objectType(schema: z.ZodObject<z.ZodRawShape>, depth: number): string {
  const fields = Object.entries(schema.shape).map(([name, field]) => {
    const typed = field as z.ZodTypeAny;
    return `${name}: ${schemaType(typed, depth + 1)}${typed.isOptional() ? "?" : ""}`;
  });
  return `{${fields.join(", ")}}`;
}

/** A bounded signature derived from the schema itself, including nested union option names. */
function schemaType(schema: z.ZodTypeAny, depth = 0): string {
  const current = unwrap(schema);
  const typeName = zodTypeName(current);
  if (typeName === "ZodLiteral") return JSON.stringify((current as z.ZodLiteral<unknown>).value);
  if (typeName === "ZodEnum") {
    return ((current as z.ZodEnum<[string, ...string[]]>).options as string[])
      .map((option: string) => JSON.stringify(option))
      .join(" | ");
  }
  if (typeName === "ZodString") return "string";
  if (typeName === "ZodNumber") return "number";
  if (typeName === "ZodBoolean") return "boolean";
  if (typeName === "ZodNull") return "null";
  if (typeName === "ZodUnknown") return "unknown";
  if (typeName === "ZodArray") {
    return `array<${schemaType((current as z.ZodArray<z.ZodTypeAny>).element, depth + 1)}>`;
  }
  if (typeName === "ZodRecord") {
    return `record<string, ${schemaType((current as z.ZodRecord).valueSchema, depth + 1)}>`;
  }
  if (typeName === "ZodDiscriminatedUnion") {
    const union = current as z.ZodDiscriminatedUnion<string, z.ZodDiscriminatedUnionOption<string>[]>;
    return (union.options as Array<z.ZodObject<z.ZodRawShape>>)
      .map((option: z.ZodObject<z.ZodRawShape>) => {
        const discriminator = option.shape[union.discriminator] as z.ZodLiteral<unknown> | undefined;
        const label = discriminator && zodTypeName(discriminator) === "ZodLiteral"
          ? String(discriminator.value)
          : "option";
        return depth >= 3 ? label : `${label} ${objectType(option, depth + 1)}`;
      })
      .join(" | ");
  }
  if (typeName === "ZodUnion") {
    // Each alternative once. A shot named by id or by another card's ref is two strings, and
    // read "string | string" at every shot target of a scene command: a hundred words of the
    // guide's share of a turn that said nothing, in a guide two characters under that share when
    // a shot gained its performance note (issue 3449).
    return [...new Set((current as z.ZodUnion<[z.ZodTypeAny, ...z.ZodTypeAny[]]>).options
      .map((option: z.ZodTypeAny) => schemaType(option, depth + 1)))]
      .join(" | ");
  }
  if (typeName === "ZodObject") {
    return depth >= 3 ? "object" : objectType(current as z.ZodObject<z.ZodRawShape>, depth + 1);
  }
  return "value";
}

/** The payload fields a model sends, read off the schema the coordinator validates. */
export function modelActionFields(schema: z.ZodTypeAny): readonly ModelActionField[] {
  return fieldsFor(schema);
}

/**
 * One internal preparation shape as its callers read it. Named because the type these lookups
 * inferred, a union of every entry with its payload schema, outgrew what the engine's declaration
 * build will write out (TS7056): main's Engine package check was red from 2026-11-20 while
 * typecheck and every test passed.
 */
export type WorldChatActionDescriptor = SupportedMetadata & {
  readonly kind: string;
  readonly schema: z.ZodTypeAny;
};

/** The prepared-action descriptor behind one model action kind, keyed as the model sends it. */
export function worldChatActionDescriptor(modelKind: string): WorldChatActionDescriptor | undefined {
  const key = modelKind === "production-audio-studio-propose" ? "world-chat-audio-studio-proposal" : modelKind === "production-pictures-propose" ? "world-chat-picture-proposal" : modelKind === "production-transitions-propose" ? "world-chat-transition-proposal" : modelKind === "production-audio-edit" ? "world-chat-editor-request" : modelKind === "production-effects-propose" ? "world-chat-effect-proposal" : `world-chat-${modelKind}`;
  return Object.prototype.hasOwnProperty.call(WORLD_CHAT_ACTION_REGISTRY, key)
    ? WORLD_CHAT_ACTION_REGISTRY[key as keyof typeof WORLD_CHAT_ACTION_REGISTRY]
    : undefined;
}

function fieldsFor(schema: z.ZodTypeAny): readonly ModelActionField[] {
  const object = unwrap(schema);
  if (zodTypeName(object) !== "ZodObject") return [];
  return Object.entries((object as z.ZodObject<z.ZodRawShape>).shape)
    .filter(([name]) => name !== "kind")
    .map(([name, field]) => {
      const typed = field as z.ZodTypeAny;
      return { name, type: schemaType(typed), optional: typed.isOptional() };
    });
}

/** The model-facing projection has no separately maintained command list or field vocabulary. */
export function modelActionCatalogue(): readonly ModelActionCatalogueEntry[] {
  const entries: ModelActionCatalogueEntry[] = [];
  // The widened descriptor, not the union of one per command kind: reading fields off that union
  // cost about 8 s of every typecheck that reaches this file (issue 2788).
  for (const descriptor of Object.values(ARKE_CLIENT_COMMAND_REGISTRY) as readonly ArkeClientCommandDescriptor[]) {
    if (descriptor.classification !== "supported-by-arke") continue;
    entries.push({
      kind: descriptor.kind,
      description: descriptor.kind.replaceAll("-", " "),
      scope: descriptor.scope,
      cardFamily: descriptor.cardFamily,
      authority: descriptor.authority,
      permissionReason: descriptor.permissionReason,
      requiredReads: descriptor.requiredReads,
      support: descriptor.support,
      reachedBy: descriptor.reachedBy,
      fields: descriptor.support.preparation.state === "available" ? fieldsFor(descriptor.conversationSchema) : [],
    });
  }
  for (const descriptor of Object.values(ARKE_AUTHORITY_ACTION_REGISTRY)) {
    entries.push({
      kind: descriptor.kind,
      description: descriptor.kind.replaceAll("-", " "),
      scope: descriptor.scope,
      cardFamily: descriptor.cardFamily,
      authority: descriptor.authority,
      permissionReason: descriptor.permissionReason,
      requiredReads: descriptor.requiredReads,
      support: descriptor.support,
      fields: fieldsFor(descriptor.schema),
    });
  }
  for (const descriptor of Object.values(ARKE_BLOCKED_AUTHORITY_SEAMS)) {
    entries.push({
      ...descriptor,
      description: descriptor.kind.replaceAll("-", " "),
      fields: [],
    });
  }
  return entries;
}

function supportLabel(support: ArkeActionSupport): string {
  return (["preparation", "reads", "execution"] as const)
    .map((part) => {
      const value = support[part];
      return value.state === "available"
        ? `${part}=available`
        : `${part}=blocked(${value.blockingSeams.join(", ")}): ${value.reason}`;
    })
    .join("; ");
}

/** Text suitable for a model instruction, generated entirely from the registry projection. */
export function modelActionCatalogueText(): string {
  return modelActionCatalogue()
    .map((entry) => {
      const fields = entry.fields.length === 0
        ? "payload unavailable"
        : entry.fields.map((field) => `${field.name}: ${field.type}${field.optional ? " (optional)" : ""}`).join("; ");
      const reads = entry.requiredReads.length === 0 ? "none" : entry.requiredReads.join(", ");
      const reach = entry.reachedBy ? ` reached by: ${entry.reachedBy.join(", ") || "none"};` : "";
      return `- ${entry.kind} [${entry.scope}; ${entry.cardFamily}; ${entry.authority}; ${entry.permissionReason}]${reach} reads: ${reads}; ${supportLabel(entry.support)}; ${fields}`;
    })
    .join("\n");
}

/** A typed lookup for coordinator adapters; unknown action kinds fail closed. */
export function arkeClientCommand<K extends ClientMessageKind>(
  kind: K,
): ArkeClientCommandDescriptor<K> {
  return ARKE_CLIENT_COMMAND_REGISTRY[kind];
}

/** Kept local to this boundary so arbitrary strings never acquire a descriptor by assertion. */
export function findArkeClientCommand(kind: string): ArkeClientCommandDescriptor | undefined {
  // Indexed by the whole kind union, the mapped registry is past what the checker will represent
  // (TS2590) once ClientMessage passed five hundred commands; a lookup by string reads it as the
  // record it is at runtime.
  const registry = ARKE_CLIENT_COMMAND_REGISTRY as unknown as Readonly<Record<string, ArkeClientCommandDescriptor>>;
  return Object.prototype.hasOwnProperty.call(registry, kind)
    ? registry[kind]
    : undefined;
}

export function findArkeAction(kind: string): ArkeClientCommandDescriptor | WorldChatActionDescriptor | undefined {
  const client = findArkeClientCommand(kind);
  if (client) return client;
  return Object.prototype.hasOwnProperty.call(WORLD_CHAT_ACTION_REGISTRY, kind)
    ? WORLD_CHAT_ACTION_REGISTRY[kind as keyof typeof WORLD_CHAT_ACTION_REGISTRY]
    : undefined;
}

type _EveryClientCommandIsClassified = Exclude<ClientMessageKind, keyof typeof CLIENT_COMMAND_METADATA> extends never
  ? true
  : false;
type _NoInventedClientCommand = Exclude<keyof typeof CLIENT_COMMAND_METADATA, ClientMessageKind> extends never
  ? true
  : false;
export const ARKE_CLIENT_COMMAND_COMPILE_TIME_PARITY: _EveryClientCommandIsClassified & _NoInventedClientCommand = true;

// This alias is useful to adapter implementations without widening their payload back to ClientMessage.
export type RegisteredClientAction<K extends ClientMessageKind> = ClientMessageOfKind<K>;
