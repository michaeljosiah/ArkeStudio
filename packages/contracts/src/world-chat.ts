import { valueSchema } from "./value-schema.js";
import { z } from "zod";
import { VoiceBackgroundOperationSchema } from "./voice-background.js";
import { ImageDisclosureSchema, ImageObservationSchema } from "./world-chat-images.js";
import { COMIC_ADAPTATION_CRAFT } from "./graphic-novel.js";
import { AgentMediaObservationSchema } from "./agent-media.js";
import { HumanDecisionCardSchema } from "./human-decision.js";
import { AgentClientKindSchema } from "./agent-access.js";

/** A browser upload stays below the authenticated websocket frame budget, including base64. */
export const BROWSER_ATTACHMENT_MAX_BYTES = 16 * 1024 * 1024;
import { GenesisBlueprintSchema } from "./genesis.js";
import { GenesisDecisionSchema } from "./genesis-review.js";
import { GenesisImageCandidateSchema, GenesisImageTargetSchema } from "./genesis-images.js";
import { GenesisVoiceCandidateSchema } from "./genesis-voices.js";
import { ProductionSetupStateSchema, ProductionSetupStatusSchema, ProductionSetupUpdateSchema } from "./production-setup.js";
import {
  WorldChatInputConstraintsSchema, WorldChatInputEventSchemas, WorldChatInputPromotionSchema, WorldChatInputQueueViewSchema,
} from "./world-chat-input.js";
import {
  ArtifactIdSchema,
  CandidateGroupIdSchema,
  CandidateIdSchema,
  CanonIdSchema,
  ChatAttachmentIdSchema,
  ChatEventIdSchema,
  CheckReceiptIdSchema,
  ConversationIdSchema,
  ConversationActionIdSchema,
  EpisodeIdSchema,
  FrameRunIdSchema,
  IsoDateTimeSchema,
  MessageIdSchema,
  ProposalIdSchema,
  RunIdSchema,
  SceneIdSchema,
  SessionIdSchema,
  Sha256Schema,
  ShotIdSchema,
  SlugSchema,
  TakeIdSchema,
  TurnIdSchema,
  UlidSchema,
  WorldFilePathSchema,
} from "./ids.js";
import { BIBLE_EDIT_BOUNDS, BibleEditRecordSchema, BibleEditSchema, type BibleEdit } from "./bible.js";
import {
  EDITOR_REQUEST_BOUNDS,
  TIMELINE_EDITOR_COMMAND_NAMES,
  ModelEditorRequestSchema,
  ModelSceneEditSchema,
  SCENE_EDIT_BOUNDS,
  WorldChatSubjectSchema,
  type ModelEditorRequest,
  type ModelSceneEdit,
} from "./editor-request.js";
import { ShotAudioSchema, ShotFramingSchema } from "./scene.js";
import { SHEET_SHAPES } from "./sheet-shapes.js";
import {
  ConversationActionBindingSchema,
  ConversationActionCardSchema,
  ConversationActionDecisionSchema,
  ConversationActionPrepareIntentSchema,
  ConversationActionReceiptSchema,
  ConversationActionStatusSchema,
  ConversationActionUndoLinkSchema,
} from "./arke-actions.js";
import { ArkeReadTargetSchema } from "./arke-reads.js";
import { InspectTakeSchema } from "./take-request.js";
import { ProductionPlanRequestSchema, ProductionPlanCardSchema } from "./production-readiness.js";
import { ModelWorldChatActionSchema, editorProposalActionCount, type ModelWorldChatAction } from "./world-chat-actions.js";

/**
 * World Chat (#70): a conversation about a world, and the propositions it produced.
 *
 * The shape here follows one rule that is easy to lose later: **the conversation is not the
 * authority for anything the world contains.** Messages record what was said, propositions record
 * what the Studio understood, and neither is a file. Only wrap-up writes a proposal, and only the
 * accept gate writes the world.
 *
 * A second rule shapes the event log: the store appends, it does not mutate. A proposition's
 * current state is the fold of its snapshots, so a torn write costs the last event and nothing
 * before it. That is why turn.completed carries the reply *and* every proposition it changed in
 * one record — a crash must not be able to persist a reply whose propositions never arrived.
 */

// ---------------------------------------------------------------------------
// Conversation identity and lifecycle
// ---------------------------------------------------------------------------

/**
 * `conversation.json` — the immutable header, and nothing else.
 *
 * Title, lifecycle and updatedAt are deliberately absent: they are folded from events. Keeping
 * mutable metadata in a second file would mean two writers racing over one conversation's truth,
 * and the checkpoint already exists to make the fold cheap.
 */
export const WorldChatConversationMetaSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: ConversationIdSchema,
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type WorldChatConversationMeta = z.infer<typeof WorldChatConversationMetaSchema>;

/**
 * `open` while it can still be talked to, `closed` once wrap-up turned it into proposals,
 * `archived` when shelved by hand. Closed is not archived: a closed conversation still owns the
 * proposals it produced, and sending one back reopens it.
 */
export const WorldChatStatusSchema = z.enum(["open", "closed", "archived"]);
export type WorldChatStatus = z.infer<typeof WorldChatStatusSchema>;

/**
 * Why a conversation cannot be deleted yet (R-50), or absent when it can be.
 *
 * Carried on the row rather than asked for on demand, because the reason has to be readable
 * *before* the button is pressed. A Delete that looks available and then refuses is the same
 * design mistake as one that vanishes without saying why.
 */
export const WorldChatDeletionBlockSchema = z.enum([
  "active-run",
  "wrap-up-in-flight",
  "unresolved-proposals",
  "pending-actions",
  "background-lookups",
  /** Additional input still waiting or with an unsettled delivery (SPEC-045 R-19). */
  "pending-inputs",
  /** Private attachments still cited by a durable Bench composer or immutable take. */
  "bench-references",
  "bench-references-unavailable",
]);
export type WorldChatDeletionBlock = z.infer<typeof WorldChatDeletionBlockSchema>;

/** What the conversation was opened about. Focus can change without losing what came before. */
export const WorldChatContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("production-setup"), setupId: ConversationIdSchema }).strict(),
  z.object({ kind: z.literal("world") }).strict(),
  z.object({ kind: z.literal("bench"), sessionId: SessionIdSchema }).strict(),
  z
    .object({
      kind: z.literal("canon-question"),
      question: z.string().min(1).max(2000),
      candidateEntryIds: z.array(CanonIdSchema),
    })
    .strict(),
  z.object({ kind: z.literal("canon-entry"), entryId: CanonIdSchema }).strict(),
  z
    .object({
      kind: z.literal("sheet"),
      sheetKind: z.enum(["character", "location", "faction"]),
      sheetId: SlugSchema,
    })
    .strict(),
  z.object({ kind: z.literal("attachment"), attachmentId: ChatAttachmentIdSchema }).strict(),
  /**
   * Production scopes (SPEC-023 R-20, issue #400): the Development thread enters at the
   * production, an episode thread at one episode, a scene thread at one scene. Same store, same
   * events, same wrap-up — only the entry context and the candidates differ.
   */
  z.object({ kind: z.literal("production"), productionId: SlugSchema }).strict(),
  z
    .object({ kind: z.literal("episode"), productionId: SlugSchema, episodeId: EpisodeIdSchema })
    .strict(),
  z.object({ kind: z.literal("scene"), productionId: SlugSchema, sceneId: SceneIdSchema }).strict(),
  // The dock's workspace and subject are distinct from its per-turn selection (SPEC-051 R-44).
  z.object({ kind: z.literal("shot"), productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema }).strict(),
  z.object({ kind: z.literal("stage"), productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema }).strict(),
  z.object({ kind: z.literal("takes"), productionId: SlugSchema, sceneId: SceneIdSchema, shotId: ShotIdSchema }).strict(),
  z.object({ kind: z.literal("generate"), productionId: SlugSchema, sceneId: SceneIdSchema.optional(), shotId: ShotIdSchema.optional() }).strict(),
  z.object({ kind: z.literal("cut"), productionId: SlugSchema }).strict(),
]);
export type WorldChatContext = z.infer<typeof WorldChatContextSchema>;

/** Older readers cannot parse these persisted conversation entry kinds. */
export const PRODUCTION_CHAT_CONTEXT_SCHEMA_VERSION = 50;
export const BENCH_CHAT_SCHEMA_VERSION = 51;
export function worldChatContextSchemaVersion(context: WorldChatContext | undefined): number {
  if (context?.kind === "bench") return BENCH_CHAT_SCHEMA_VERSION;
  return context && ["shot", "stage", "takes", "generate", "cut"].includes(context.kind)
    ? PRODUCTION_CHAT_CONTEXT_SCHEMA_VERSION : 2;
}

/**
 * The conversation's initiative mode (Scope §04; SPEC-023 R-21): how eagerly the studio
 * proposes. Assist waits to be asked, Collaborate offers as it goes, Develop drives. The mode
 * changes initiative, never acceptance authority — wrap-up and the gate are identical in all
 * three.
 */
export const WorldChatInitiativeSchema = z.enum(["assist", "collaborate", "develop"]);
export type WorldChatInitiative = z.infer<typeof WorldChatInitiativeSchema>;

// ---------------------------------------------------------------------------
// References into the world
// ---------------------------------------------------------------------------

const SheetKindSchema = z.enum(["character", "location", "faction"]);
export type WorldChatSheetKind = z.infer<typeof SheetKindSchema>;

/** What a proposition is about. Model output uses these; it never supplies a path. */
export const WorldChatEntityRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("world") }).strict(),
  z.object({ kind: z.literal("canon"), entryId: CanonIdSchema }).strict(),
  z.object({ kind: z.literal("sheet"), sheetKind: SheetKindSchema, sheetId: SlugSchema }).strict(),
  /*
   * The production records a conversation can be about (SPEC-023 R-20). A proposition's subject
   * is its own target, so these must be exactly the `target` shapes the `development.*` payloads
   * declare below — a season names its production, an episode names itself, a scene names itself,
   * a series names itself.
   *
   * They were missing until 2026-08-21, which meant every `development.*` proposition the studio
   * made was rejected when it was written: `subjectOf` returns the draft's target under a cast,
   * so a target this union does not admit produced a candidate that failed its own schema. Found
   * by driving a season conversation in the installed app — the failure was reachable no other
   * way, because the propositions this breaks are the only ones a production thread can make.
   */
  z.object({ kind: z.literal("production"), productionId: SlugSchema }).strict(),
  z
    .object({ kind: z.literal("episode"), productionId: SlugSchema, episodeId: EpisodeIdSchema.optional() })
    .strict(),
  z.object({ kind: z.literal("scene"), productionId: SlugSchema, sceneId: SceneIdSchema }).strict(),
  /** A shot inside a scene; `shotId` absent means the shot this proposition would add. */
  z
    .object({
      kind: z.literal("shot"),
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      shotId: ShotIdSchema.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("series"), seriesId: SlugSchema }).strict(),
]);
export type WorldChatEntityRef = z.infer<typeof WorldChatEntityRefSchema>;

/**
 * A reference to something that does not exist yet, pinned to the exact revision that will
 * create it. Wrap-up allocates every identity first, then resolves the graph, so two new
 * entities in one proposal can cite each other. A pending reference outside the group is
 * rejected rather than silently dropped.
 */
export const PendingRefSchema = z
  .object({ candidateId: CandidateIdSchema, revision: z.number().int().min(1) })
  .strict();

export const WorldChatLinkRefSchema = z.union([
  z.object({ kind: z.literal("canon"), entryId: CanonIdSchema }).strict(),
  z.object({ kind: z.literal("sheet"), sheetId: SlugSchema }).strict(),
  z.object({ kind: z.literal("pending-entity"), ref: PendingRefSchema }).strict(),
]);
export type WorldChatLinkRef = z.infer<typeof WorldChatLinkRefSchema>;

// ---------------------------------------------------------------------------
// Messages and runs
// ---------------------------------------------------------------------------

/**
 * The harness tools a turn asked for and was refused, by name, deduplicated (SPEC-005 R-10b).
 *
 * Names, not sentences, and not the adapter's own summary. The name is what survives a change of
 * wording, and the wording is the coordinator's to choose — R-16 forbids showing a harness tool
 * name to a person and #70 R-18 forbids rendering an adapter summary at all, so a refusal reaches
 * the screen only through `refusalLabel`.
 *
 * Recorded at all because a refusal is the one piece of a turn that contradicts the answer. An
 * agent that reported running a shell command it never ran (#506) was believed because nothing
 * else on the screen had anything to say about it.
 */
/** Enough to show a turn reached for several different things; a bound, not an expectation. */
export const REFUSED_TOOLS_MAX = 20;
export const RefusedToolsSchema = z.array(z.string().min(1).max(120)).max(REFUSED_TOOLS_MAX);

export const WorldChatMessageSchema = z
  .object({
    id: MessageIdSchema,
    turnId: TurnIdSchema,
    role: z.enum(["user", "studio"]),
    text: z.string(),
    /** Live delivery is already owned by its session; never auto-read it again after End voice. */
    replyDelivery: z.literal("live-voice").optional(),
    /** Conversation-private attachment ids, not world artifact ids. */
    attachmentIds: z.array(ChatAttachmentIdSchema),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type WorldChatMessage = z.infer<typeof WorldChatMessageSchema>;

/**
 * What a line was said under (turn 128): the passage selected while it was said, and whether it
 * asked for a reply only. Its own event beside `turn.started` rather than fields on the message,
 * because the message is strict and durable: a build older than the constraints skips a line it
 * cannot read, and skipping this one loses the guard while keeping the words, where fields on the
 * message would have lost the words themselves (codex on PR 903).
 */
export const WorldChatTurnConstraintsSchema = z
  .object({
    turnId: TurnIdSchema,
    subject: WorldChatSubjectSchema.optional(),
    replyOnly: z.boolean().optional(),
  })
  .strict();
export type WorldChatTurnConstraints = z.infer<typeof WorldChatTurnConstraintsSchema>;

export const WorldChatRunStatusSchema = z.enum([
  "running",
  "completed",
  "cancelled",
  "timeout",
  "budget-exceeded",
  "interrupted",
  "failed",
]);
export type WorldChatRunStatus = z.infer<typeof WorldChatRunStatusSchema>;

/**
 * One model attempt. `harnessCleanup` is recorded rather than assumed: an adapter that cannot
 * delete its own sessions must not be described as if it had, so the honest states include
 * "unsupported" and "unconfirmed".
 */
export const WorldChatRunSchema = z
  .object({
    id: RunIdSchema,
    turnId: TurnIdSchema,
    basedOnConversationSeq: z.number().int().min(0),
    status: WorldChatRunStatusSchema,
    adapter: z.string().min(1),
    model: z.string().min(1).optional(),
    harnessSessionId: z.string().min(1).optional(),
    harnessCleanup: z.enum(["not-required", "pending", "confirmed", "unsupported", "unconfirmed"]),
    contextDigest: Sha256Schema,
    startedAt: IsoDateTimeSchema,
    endedAt: IsoDateTimeSchema.optional(),
    /** Operator-safe detail. Never carries message, candidate or world content. */
    safeDetail: z.string().max(500).optional(),
  })
  .strict();
export type WorldChatRun = z.infer<typeof WorldChatRunSchema>;

// ---------------------------------------------------------------------------
// Evidence and checks
// ---------------------------------------------------------------------------

/**
 * Why a proposition exists, in terms that can be checked. Every quote is verified against its
 * source before the turn is accepted, so a proposition can never cite something that was not
 * said or is no longer there.
 */
const MessageEvidencePurposeSchema = z.enum(["intent", "settledness", "correction"]);
const WorldEvidencePurposeSchema = z.enum(["supports", "amendment-target", "duplicate", "context"]);

export const CandidateEvidenceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("message"),
      messageId: MessageIdSchema,
      quote: z.string().min(1).max(2000),
      start: z.number().int().min(0),
      end: z.number().int().min(0),
      purpose: MessageEvidencePurposeSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("world"),
      ref: WorldChatEntityRefSchema,
      /** Sheet version, or the world's Canon revision for a Canon observation. */
      observedVersion: z.number().int().min(0),
      contentHash: Sha256Schema,
      field: z.string().max(120).optional(),
      quote: z.string().min(1).max(2000),
      purpose: WorldEvidencePurposeSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal("attachment"),
      attachmentId: ChatAttachmentIdSchema,
      contentHash: Sha256Schema,
      artifactId: z.string().min(1).optional(),
      quote: z.string().min(1).max(2000),
      line: z.number().int().min(1).optional(),
      purpose: z.literal("supports"),
    })
    .strict(),
]);
export type CandidateEvidence = z.infer<typeof CandidateEvidenceSchema>;

export const CheckToolSchema = z.enum([
  "search-canon",
  "search-sheets",
  "get-entry",
  "get-sheet",
  "list-entities",
  "related",
  "get-attachment-text",
  "view-image",
  "inspect-media", "sample-video", "analyze-audio-signal", "loudness-profile", "transcribe-audio", "review-audio-content", "listen-audio",
  /** Local measurements of a cut (epic #3070): lip sync against a reference (#3205), a song's beats, sections and voice (#3075). */
  "measure-sync", "song-map", "music-join", "voice-pitch", "clip-quality", "cut-contact-sheet", "review-export",
  /** Reading a page from the web, kept as an attachment so its quotes stay checkable. */
  "fetch-url",
  /*
   * The production read (round 3, 2026-08-22): an episode thread asked for its season and got
   * nothing back, because no tool served production records at all — the model was briefed on
   * the shape and blind to the direction. Widening the enum keeps every stored receipt readable.
   */
  "get-production",
  /** A typed complete-target read; `target` below identifies the concrete authority. */
  "target-read",
  /**
   * An action's fields and example, when the turn's guide could only list it (SPEC-050 R-5).
   * It reads no world state, so its receipt is never shown to the person as a check.
   */
  "describe-action",
  /**
   * A craft skill's body, by id (design turn 286). Like describe-action it reads no world state;
   * its summary names the skill and version, so a judgement can be traced to the guidance behind it.
   */
  "read-skill",
  /** Advisory checks carry no action evidence or target fields. */
  "extension-check",
]);

// Local review destinations from successful reads. No prompt, file paths, quote or approval.
const filmScene = { productionId: SlugSchema, sceneId: SceneIdSchema };
export const ChatTakeScoreSchema = InspectTakeSchema.pick({
  productionId: true, sceneId: true, approvalId: true, clipIds: true, resolution: true, sound: true,
}).required().extend({ kind: z.literal("score"), digest: Sha256Schema });
export type ChatTakeScore = z.infer<typeof ChatTakeScoreSchema>;
export const FilmReviewLinkSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("takes"), ...filmScene }).strict(),
  z.object({ kind: z.literal("animatic"), ...filmScene }).strict(),
  z.object({ kind: z.literal("return"), ...filmScene, shotId: ShotIdSchema, takeId: TakeIdSchema }).strict(),
  ChatTakeScoreSchema,
]);
export type FilmReviewLink = z.infer<typeof FilmReviewLinkSchema>;

/** One coordinator-owned observation. The model never writes these; it only cites them. */
export const WorldChatCheckReceiptSchema = z
  .object({
    id: CheckReceiptIdSchema,
    runId: RunIdSchema,
    tool: CheckToolSchema,
    status: z.enum(["complete", "empty", "unavailable", "failed"]),
    /** Safe product text, never raw tool JSON, and never written to diagnostics. */
    querySummary: z.string().max(300).optional(),
    consulted: z.array(
      z
        .object({
          ref: WorldChatEntityRefSchema,
          observedVersion: z.number().int().min(0),
          contentHash: Sha256Schema,
        })
        .strict(),
    ),
    searchedCount: z.number().int().min(0).optional(),
    image: ImageObservationSchema.optional(),
    media: AgentMediaObservationSchema.optional(),
    /** Present together on target reads; optional so every stored search receipt remains readable. */
    target: ArkeReadTargetSchema.optional(),
    observedRevisionOrDigest: z.string().min(1).max(200).optional(),
    complete: z.boolean().optional(),
    nextCursor: z.string().min(1).max(2_000).nullable().optional(),
    at: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((receipt, context) => {
    const coverage = { "inspect-media": "metadata-only", "sample-video": "sampled-frames-only", "analyze-audio-signal": "decoded-audio-samples", "loudness-profile": "measured-loudness",
      "transcribe-audio": "recognized-speech", "review-audio-content": "recognized-speech", "listen-audio": "model-audio-listening",
      "measure-sync": "measured-sync", "song-map": "measured-song", "music-join": "measured-music-join", "voice-pitch": "measured-pitch", "clip-quality": "measured-quality", "cut-contact-sheet": "contact-sheet", "review-export": "export-review" } as const;
    const expected = coverage[receipt.tool as keyof typeof coverage];
    // A contact sheet asked for a step is a frame scan (#3356): the same tool, its own evidence.
    const matches = receipt.media?.coverage === expected || receipt.tool === "cut-contact-sheet" && receipt.media?.coverage === "frame-scan";
    if (receipt.media && (!expected || !matches || receipt.status !== "complete") || expected && receipt.status === "complete" && !receipt.media) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Media receipt evidence must match the completed tool's coverage" });
    }
    if (receipt.media?.transcript && (receipt.tool === "review-audio-content") !== !!receipt.media.transcript.contentReview) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "Speech-content review needs its exact script comparison; transcription alone cannot claim review" });
    }
    if ((receipt.tool !== "view-image" && receipt.image !== undefined) ||
      (receipt.tool === "view-image" && receipt.status === "complete" && receipt.image === undefined)) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "complete image receipts require an image observation; other tools cannot carry one" });
    }
    const targetFields = [
      receipt.target,
      receipt.observedRevisionOrDigest,
      receipt.complete,
      receipt.nextCursor,
    ];
    const present = targetFields.filter((field) => field !== undefined).length;
    if (
      receipt.tool === "target-read" &&
      (receipt.status === "complete" || receipt.status === "empty") &&
      present !== targetFields.length
    ) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "a target-read receipt must carry its target, fence, completeness and next cursor" });
    }
    if (receipt.tool === "target-read" && present !== 0 && present !== targetFields.length) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "target read fields must be present together" });
    }
    if (
      receipt.tool === "target-read" &&
      present === targetFields.length &&
      receipt.complete !== (receipt.nextCursor === null)
    ) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "a target read is complete exactly when it has no next cursor" });
    }
    if (receipt.tool !== "target-read" && present !== 0) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "target read fields belong only to target-read receipts" });
    }
  });
export type WorldChatCheckReceipt = z.infer<typeof WorldChatCheckReceiptSchema>;

/**
 * The paired agent client a thread belongs to (SPEC-067 R-7). An outside agent's reads are
 * recorded on a World Chat conversation of its own per world, never on one of Arke's, so what it
 * looked at stays beside the name the person paired. The id is the client's pairing id; the name
 * is as it was when the thread was made, which is also the thread's title.
 */
export const AgentThreadOriginSchema = z
  .object({ clientId: z.string().uuid(), name: z.string().min(1).max(60), kind: AgentClientKindSchema })
  .strict();
export type AgentThreadOrigin = z.infer<typeof AgentThreadOriginSchema>;

/**
 * The first agent thread raises the world here. A build from before it refuses the `agent`
 * field and the `agent.receipt` events such a conversation carries, and a build that cannot read
 * a conversation must not be the one to fold and checkpoint it.
 */
export const AGENT_THREAD_SCHEMA_VERSION = 163;

/** One read a paired agent made, as its thread keeps it: which client, under which session's run. */
export const AgentThreadReceiptSchema = z
  .object({
    client: z.object({ id: z.string().uuid(), name: z.string().min(1).max(60) }).strict(),
    runId: RunIdSchema,
    receipt: WorldChatCheckReceiptSchema,
  })
  .strict();
export type AgentThreadReceipt = z.infer<typeof AgentThreadReceiptSchema>;

/**
 * A card on an agent thread decided in the person's own client (SPEC-067 R-16, R-20, R-28). The
 * card's own `action.decision-recorded` stays the decision; this says where it was made and how
 * fast. A card decided in Arke has none, which is how a result tells the two apart. The first
 * such event raises the world here: a build from before it refuses the event.
 */
export const AGENT_DECISION_SCHEMA_VERSION = 164;
/** `session-grant` is not somewhere a person answered: it is a grant they gave earlier, used (R-25). */
export const AgentDecisionSurfaceSchema = z.enum(["client-form", "client-panel", "client-page", "session-grant"]);
export type AgentDecisionSurface = z.infer<typeof AgentDecisionSurfaceSchema>;
/** Under this, the answer came faster than a person reads a card: flagged, never refused (R-28). */
export const AGENT_FAST_ANSWER_MS = 300;
export const AgentDecisionSchema = z
  .object({
    client: z.object({ id: z.string().uuid(), name: z.string().min(1).max(60) }).strict(),
    actionId: ConversationActionIdSchema,
    /** The decision request this answer made. It is where the card was decided only if that request is the card's decision. */
    requestId: UlidSchema,
    decision: z.enum(["approve", "deny"]),
    surface: AgentDecisionSurfaceSchema,
    shownAt: IsoDateTimeSchema,
    answeredAt: IsoDateTimeSchema,
    answeredInMs: z.number().int().min(0),
    fast: z.boolean(),
    /** The grant that approved this card, on a `session-grant` decision and no other. */
    grantId: UlidSchema.optional(),
  })
  .strict();
export type AgentDecision = z.infer<typeof AgentDecisionSchema>;
/**
 * A decision as a thread's view gives it: the record, and the kind of the grant that approved it
 * (that grant's own `agent.grant`), so its line can say whose approval it was (R-25b: the person's
 * setting, or a grant they gave on a card) after the grant itself has ended. Derived by the fold
 * and never written, so the record is unchanged and a build from before this reads it.
 */
export const AgentDecisionViewSchema = AgentDecisionSchema.extend({ grantKind: z.string().min(1).max(120).optional() }).strict();
export type AgentDecisionView = z.infer<typeof AgentDecisionViewSchema>;

/**
 * "Approve all like this" (SPEC-067 R-25): a person approving a card in their client may grant the
 * same for later cards of that client, world and action kind. The grant is the person's own answer,
 * made once (R-27), so it is on the thread's record, and so is every card it then approves (an
 * `agent.decision` whose surface is `session-grant`, naming it).
 *
 * The record is not what keeps a grant alive. A grant lives in the Studio's memory and ends with
 * the client's sessions, the world, eight hours or the owner's word; a Studio that restarts has
 * none, whatever the log says. So a grant with no ending on record is only one that was never
 * closed in writing, and what a screen shows as live is asked of the card owner.
 *
 * The first grant raises the world here: a build from before it refuses both events and the
 * `session-grant` surface.
 */
export const AGENT_GRANT_SCHEMA_VERSION = 165;
/**
 * The person's setting approving every card an agent prepares (SPEC-067 R-25b, 2026-12-19): its grant
 * names a scope no earlier build knows, so the first such grant raises the world here.
 */
export const AGENT_EVERY_CARD_SCHEMA_VERSION = 201;
export const AGENT_GRANT_MS = 8 * 60 * 60_000;
/**
 * A paired agent's setup card (SPEC-067 R-30): a card of the family `setup`, with its own body
 * and authority. The first one raises the world here, because a build from before it refuses the
 * family and would fail to read the agent's thread. 166 is another change's.
 */
export const AGENT_SETUP_SCHEMA_VERSION = 167;
export const AgentGrantSchema = z
  .object({
    client: z.object({ id: z.string().uuid(), name: z.string().min(1).max(60) }).strict(),
    grantId: UlidSchema,
    actionKind: z.string().min(1).max(120),
    /** The card whose approval carried the grant. */
    fromActionId: ConversationActionIdSchema,
    grantedAt: IsoDateTimeSchema,
  })
  .strict();
export type AgentGrant = z.infer<typeof AgentGrantSchema>;
export const AgentGrantEndReasonSchema = z.enum(["client-disconnected", "world-closed", "expired", "ended-in-arke", "revoked"]);
export type AgentGrantEndReason = z.infer<typeof AgentGrantEndReasonSchema>;
export const AgentGrantEndedSchema = z
  .object({ grantId: UlidSchema, endedAt: IsoDateTimeSchema, reason: AgentGrantEndReasonSchema })
  .strict();
/** One kind per client and world at a time, so a thread never holds more open grants than there are kinds to grant. */
export const MAX_AGENT_GRANTS = 16;

export const CheckCategorySchema = z.enum(["canon-search", "sheet-search", "target-read", "related-read"]);

/**
 * What was actually checked, derived by the coordinator from receipts. The model may offer
 * prose for `explanation`, but it cannot decide `state`, the duplicate sets, or completeness —
 * an unchecked idea must never be able to describe itself as new.
 */
export const CandidateChecksSchema = z
  .object({
    state: z.enum(["complete", "partial", "unavailable", "stale"]),
    basedOnCanonRevision: z.number().int().min(0),
    /**
     * The world look this proposition was drafted against, for the one classification that
     * replaces it whole (§6.2).
     *
     * An `art-direction.change` carries the entire description, so it is only safe to write while
     * the look it was written from is still the look on disk. Without this the draft would be
     * materialised against whatever is current at wrap-up and staged with that as its base — not
     * stale by any test the gate applies, and silently replacing an edit made in between.
     */
    basedOnArtDirectionVersion: z.number().int().min(1).optional(),
    /**
     * The same look, identified by its words rather than its number.
     *
     * The version is not enough on its own. A world with no art-direction file still has a look,
     * derived from its name, tone, genre and logline, and that derivation is always v1 — so
     * editing the world's tone rewrites the description every image is generated from while the
     * number stays where it was, and a draft pinned only to the number passes every staleness test
     * and replaces words it was never shown.
     */
    basedOnArtDirectionLook: Sha256Schema.optional(),
    required: z.array(CheckCategorySchema),
    completed: z.array(CheckCategorySchema),
    consulted: z.array(
      z
        .object({
          ref: WorldChatEntityRefSchema,
          observedVersion: z.number().int().min(0),
          contentHash: Sha256Schema,
          checkId: CheckReceiptIdSchema,
        })
        .strict(),
    ),
    /** Final-page target receipts cited by the model and verified by the coordinator for this turn. */
    targetReads: z
      .array(
        z
          .object({
            checkId: CheckReceiptIdSchema,
            target: ArkeReadTargetSchema,
            observedRevisionOrDigest: z.string().min(1).max(200),
          })
          .strict(),
      )
      .optional(),
    likelyDuplicates: z.array(WorldChatEntityRefSchema),
    possibleAmendments: z.array(WorldChatEntityRefSchema),
    contradictionCandidates: z.array(WorldChatEntityRefSchema),
    explanation: z.string().max(1000),
    userOverride: z
      .object({
        at: IsoDateTimeSchema,
        reason: z.enum(["create-anyway", "target-selected", "retrieval-unavailable"]),
      })
      .strict()
      .optional(),
  })
  .strict();
export type CandidateChecks = z.infer<typeof CandidateChecksSchema>;

// ---------------------------------------------------------------------------
// Propositions
// ---------------------------------------------------------------------------

export const WorldChangeClassificationSchema = z.enum([
  "canon.create",
  "canon.amend",
  "canon.thread",
  "sheet.create",
  "sheet.edit",
  "relationship.change",
  "art-direction.change",
  "media.image-opportunity",
  /** SPEC-023 R-20 (issue #400): production-scoped propositions for the Development layer. */
  "development.overview",
  "development.season",
  "development.episode",
  "development.scene-script",
  /**
   * A shot, changed by the conversation that is about it. Until this existed the scene thread
   * could describe a shot at length and then hand the person back to the storyboard to type it
   * in — the one place the workspace stopped being the conversation.
   */
  "development.shot",
  "development.series",
  "undecided",
]);
export type WorldChangeClassification = z.infer<typeof WorldChangeClassificationSchema>;

/**
 * Internal bookkeeping, never a vocabulary shown to the user. The understanding panel renders
 * `live` propositions and nothing else.
 *
 * `discarded` deliberately does not return to `live`: discard is the user saying they changed
 * their mind, while send-back is the one that reopens the conversation. Having both is what
 * makes discard safe to offer.
 */
export const CandidateStatusSchema = z.enum([
  "live",
  "withdrawn",
  "superseded",
  "proposed",
  "accepted",
  "discarded",
  "handed-off",
]);
export type CandidateStatus = z.infer<typeof CandidateStatusSchema>;

export const SettlednessSchema = z.enum(["settled", "tentative", "unresolved"]);
export type Settledness = z.infer<typeof SettlednessSchema>;

const SectionSchema = z.object({ heading: z.string().min(1).max(120), body: z.string() }).strict();

const CanonEntryTypeSchema = z.enum(["rule", "lore", "location", "faction", "timeline", "tone"]);

const CandidateBaseSchema = z.object({
  id: CandidateIdSchema,
  conversationId: ConversationIdSchema,
  revision: z.number().int().min(1),
  status: CandidateStatusSchema,
  settledness: SettlednessSchema,
  /** The heading it displays under. Grouping is by subject, not by classification. */
  subject: z.union([
    WorldChatEntityRefSchema,
    z.object({ kind: z.literal("new"), label: z.string().min(1).max(120) }).strict(),
  ]),
  /** One sentence, in the user's register. This is what the panel renders. */
  title: z.string().min(1).max(160),
  rationale: z.string().max(1000),
  sourceMessageIds: z.array(MessageIdSchema),
  evidence: z.array(CandidateEvidenceSchema),
  checks: CandidateChecksSchema,
  groupId: CandidateGroupIdSchema.optional(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  proposalBinding: z
    .object({
      proposalId: ProposalIdSchema,
      proposedCandidateRevision: z.number().int().min(1),
      targetPaths: z.array(z.string().min(1)),
      acceptedProposalDigest: Sha256Schema.optional(),
    })
    .strict()
    .optional(),
  /** Set when this proposition came back from a proposal that was sent back. */
  returnedFrom: z.object({ proposalId: ProposalIdSchema, at: IsoDateTimeSchema }).strict().optional(),
  splitFrom: CandidateIdSchema.optional(),
  supersedes: z.array(CandidateIdSchema).optional(),
});

/**
 * The eight payloads a proposition can carry. Each carries only what its files need.
 *
 * Defined once and shared by the stored candidate (which adds the identity, status and checks
 * the coordinator owns) and the model-facing draft (which adds none of those). Writing them
 * twice would let the two drift, and the drift would show up at the worst moment: a model draft
 * that validates on arrival but cannot become a stored candidate, discovered only after the
 * user's turn is otherwise complete.
 */
const CanonCreatePayload = {
  classification: z.literal("canon.create"),
  draft: z
    .object({
      type: CanonEntryTypeSchema,
      title: z.string().min(1).max(160),
      statement: z.string().min(1),
      links: z.array(WorldChatLinkRefSchema),
    })
    .strict(),
} as const;

const CanonAmendPayload = {
  classification: z.literal("canon.amend"),
  target: z.object({ kind: z.literal("canon"), entryId: CanonIdSchema }).strict(),
  draft: z
    .object({
      type: CanonEntryTypeSchema.optional(),
      title: z.string().min(1).max(160).optional(),
      statement: z.string().min(1).optional(),
      links: z.array(WorldChatLinkRefSchema).optional(),
    })
    .strict()
    // An amendment that changes nothing is a no-op the gate would reject later; catching it
    // here means it never becomes a proposal in the first place.
    .refine((d) => Object.keys(d).length > 0, "an amendment must change at least one field"),
} as const;

const CanonThreadPayload = {
  classification: z.literal("canon.thread"),
  draft: z
    .object({
      title: z.string().min(1).max(160),
      question: z.string().min(1),
      consideredEntryIds: z.array(CanonIdSchema),
    })
    .strict(),
} as const;

const SheetCreatePayload = {
  classification: z.literal("sheet.create"),
  draft: z
    .object({
      type: SheetKindSchema,
      name: z.string().min(1).max(120),
      role: z.string().max(200).optional(),
      billing: z.string().max(80).optional(),
      region: z.string().max(120).optional(),
      canonRules: z.array(CanonIdSchema),
      links: z.array(WorldChatLinkRefSchema),
      sections: z.array(SectionSchema),
    })
    .strict(),
} as const;

const SheetEditPayload = {
  classification: z.literal("sheet.edit"),
  target: z.object({ kind: z.literal("sheet"), sheetKind: SheetKindSchema, sheetId: SlugSchema }).strict(),
  // Version, status, retirement and voice are absent on purpose: each has its own workflow,
  // and a conversation must not be able to reach them by describing a sheet edit.
  draft: z
    .object({
      name: z.string().min(1).max(120).optional(),
      role: z.string().max(200).nullable().optional(),
      billing: z.string().max(80).nullable().optional(),
      region: z.string().max(120).nullable().optional(),
      canonRules: z.array(CanonIdSchema).optional(),
      links: z.array(WorldChatLinkRefSchema).optional(),
      sections: z.array(SectionSchema).optional(),
    })
    .strict(),
} as const;

const LinkActionSchema = z.enum(["add", "remove", "unchanged"]);

const RelationshipChangePayload = {
  classification: z.literal("relationship.change"),
  draft: z
    .object({
      from: WorldChatLinkRefSchema,
      to: WorldChatLinkRefSchema,
      linkAction: LinkActionSchema,
      proseEdits: z.array(
        z
          .object({
            sheet: WorldChatLinkRefSchema,
            sectionHeading: z.string().min(1).max(120),
            /** The complete proposed section body, never an append instruction. */
            body: z.string(),
            reason: z.string().max(500),
          })
          .strict(),
      ),
    })
    .strict(),
} as const;

/**
 * The world's look, changed in words (#70 §6.2).
 *
 * Without this a conversation about the art style had nowhere to go. The nearest classification
 * was `canon.create`, so "let's make it painterly and Arcane-inspired" became a Canon entry
 * titled "Visual art direction" — true as lore, read by nothing that generates an image, and
 * indistinguishable from success. The studio agreed and wrote the wrong thing.
 *
 * Only the description is the model's to give. `masterLook` is a visual asset and a conversation
 * has none to offer; it is deliberately not carried over from the previous look either, because
 * an image of the look being replaced is not an illustration of the one replacing it.
 */
const ArtDirectionChangePayload = {
  classification: z.literal("art-direction.change"),
  draft: z
    .object({
      /** The whole look, as it should now read — never an instruction to adjust the old one. */
      description: z.string().trim().min(1).max(4000),
    })
    .strict(),
} as const;

export const MediaOpportunityMediumSchema = z.enum(["image", "video"]);
export type MediaOpportunityMedium = z.infer<typeof MediaOpportunityMediumSchema>;

export const MediaOpportunityPurposeSchema = z.enum([
  "world-key-art",
  "character-main-photo",
  "character-look",
  "concept-image",
  "concept-video",
  "shot-video",
]);
export type MediaOpportunityPurpose = z.infer<typeof MediaOpportunityPurposeSchema>;

const MediaOpportunityDraftSchema = z
  .object({
    /** Defaulted so image opportunities already persisted before video support still parse. */
    medium: MediaOpportunityMediumSchema.default("image"),
    target: WorldChatEntityRefSchema,
    purpose: MediaOpportunityPurposeSchema,
    brief: z.string().min(1).max(4000),
    reason: z.string().max(1000),
    dependencies: z.array(
      z.union([
        PendingRefSchema,
        z.object({ proposalId: ProposalIdSchema, targetPath: z.string().optional() }).strict(),
      ]),
    ),
  })
  .strict()
  .superRefine((draft, ctx) => {
    const videoPurpose = draft.purpose === "concept-video" || draft.purpose === "shot-video";
    if (draft.medium === "video" && !videoPurpose) {
      ctx.addIssue({ code: "custom", path: ["purpose"], message: "a video needs a video purpose" });
    }
    if (draft.medium === "image" && videoPurpose) {
      ctx.addIssue({ code: "custom", path: ["purpose"], message: "an image needs an image purpose" });
    }
  });

const ImageOpportunityPayload = {
  classification: z.literal("media.image-opportunity"),
  draft: MediaOpportunityDraftSchema,
} as const;

/**
 * The Development payloads (SPEC-023 R-20, issue #400). Each draft is the record as it should
 * now read — never an instruction to adjust the old one — because the JSON gate lane merges and
 * conflicts at field level, and an instruction has nothing to merge. Season defaults are absent
 * on purpose: they are creation-time values a form owns, and a conversation must not be able to
 * retune an episode envelope by describing it.
 */
const DevelopmentOverviewPayload = {
  classification: z.literal("development.overview"),
  target: z.object({ kind: z.literal("production"), productionId: SlugSchema }).strict(),
  draft: z
    .object({
      logline: z.string().min(1).max(500).optional(),
      spine: z.string().min(1).max(4000).optional(),
      acts: z
        .array(z.object({ title: z.string().min(1).max(200), summary: z.string().max(1000).optional() }).strict())
        .max(12)
        .optional(),
      targetLength: z.string().min(1).max(120).optional(),
    })
    .strict()
    .refine((d) => Object.keys(d).length > 0, "an overview draft must carry at least one field"),
} as const;

const DevelopmentSeasonPayload = {
  classification: z.literal("development.season"),
  target: z.object({ kind: z.literal("production"), productionId: SlugSchema }).strict(),
  draft: z
    .object({
      question: z.string().min(1).max(500).optional(),
      ending: z.string().min(1).max(1000).optional(),
      direction: z.string().min(1).max(2000).optional(),
      arcs: z
        .array(
          z
            .object({ id: SlugSchema, title: z.string().min(1).max(200), note: z.string().max(500).optional() })
            .strict(),
        )
        .max(20)
        .optional(),
    })
    .strict()
    .refine((d) => Object.keys(d).length > 0, "a season draft must carry at least one field"),
} as const;

const DevelopmentEpisodePayload = {
  classification: z.literal("development.episode"),
  target: z
    .object({
      kind: z.literal("episode"),
      productionId: SlugSchema,
      /** Absent to create a new episode; present to amend the one named. */
      episodeId: EpisodeIdSchema.optional(),
    })
    .strict(),
  draft: z
    .object({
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
    .strict()
    .refine((d) => Object.keys(d).length > 0, "an episode draft must carry at least one field"),
} as const;

const ScriptBlockDraftSchema = z
  .object({
    id: z.string().regex(/^blk_[a-z0-9-]+$/, "expected blk_<slug>"),
    kind: z.enum(["action", "dialogue"]),
    speaker: SlugSchema.optional(),
    text: z.string().min(1).max(2000),
  })
  .strict();

const DevelopmentSceneScriptPayload = {
  classification: z.literal("development.scene-script"),
  target: z.object({ kind: z.literal("scene"), productionId: SlugSchema, sceneId: SceneIdSchema }).strict(),
  draft: z
    .object({
      /** The whole ordered block list as it should now read (SPEC-023 R-13). */
      blocks: z.array(ScriptBlockDraftSchema).min(1).max(200),
    })
    .strict(),
} as const;

/**
 * A shot as the conversation would have it read (SPEC-023 R-20; epic #242's lesson 8, "the
 * working document is the product").
 *
 * What is here is what a conversation legitimately settles: the words, the camera, the sound,
 * how long it runs, how it should feel. What is deliberately absent is everything that is not a
 * creative decision — `id` and `number` are identity and position, minted once and moved only by
 * the storyboard's drag; `covers` is a digest computed at citation time; and `promptOverride` is
 * saved separately through set-prompt-override so a shot amendment never silently replaces
 * the approved image/video prompt.
 */
const ShotDraftSchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    /** `@slug` mentions are live sheet references, resolved at prompt assembly. */
    description: z.string().max(4000).optional(),
    camera: z.string().max(600).optional(),
    audio: ShotAudioSchema.optional(),
    durationSec: z.number().positive().max(600).optional(),
    intent: z.string().max(600).optional(),
    // How the shot is played (issue 3449), settled in a conversation as its other words are. A
    // proposition that could not carry it would be refused whole for naming the field Arke is
    // asked to write on every shot with a person in it.
    performance: z.string().max(2000).optional(),
    beats: z
      .array(z.object({ span: z.string().min(1).max(40), text: z.string().min(1).max(400) }).strict())
      .max(20)
      .optional(),
    framing: ShotFramingSchema.optional(),
    continuity: z
      .object({
        openOnPrevious: z.boolean().optional(),
        // SPEC-019 R-50. Admitted here as well as on the screen because a story author writing a
        // scene is exactly who knows a shot carries straight on from the one before it, and a key
        // this strict object omits is not a dropped field — it refuses the whole turn.
        continuesPrevious: z.boolean().optional(),
        keepOut: z.string().max(600).optional(),
      })
      .strict()
      .optional(),
    // Where everyone is as the shot opens and ends (issue 3453), which Arke is asked to write on
    // every shot it writes: a proposition that could not carry it would be refused whole.
    whereabouts: z
      .object({ opens: z.string().max(2000).optional(), ends: z.string().max(2000).optional(), jump: z.boolean().optional() })
      .strict()
      .optional(),
  })
  .strict();

const DevelopmentShotPayload = {
  classification: z.literal("development.shot"),
  target: z
    .object({
      kind: z.literal("shot"),
      productionId: SlugSchema,
      sceneId: SceneIdSchema,
      /** Absent to add a shot at the end of the scene; present to amend the one named. */
      shotId: ShotIdSchema.optional(),
    })
    .strict(),
  /**
   * A new shot needs enough to be a shot: the schema requires a title and a description at
   * creation, because a shot with neither is a placeholder the storyboard already offers a
   * button for. An amendment may carry one field.
   */
  draft: ShotDraftSchema.refine((d) => Object.keys(d).length > 0, "a shot draft must carry at least one field"),
} as const;

const DevelopmentSeriesPayload = {
  classification: z.literal("development.series"),
  target: z.object({ kind: z.literal("series"), seriesId: SlugSchema }).strict(),
  draft: z
    .object({
      title: z.string().min(1).max(200).optional(),
      engine: z.string().min(1).max(2000).optional(),
      continuity: z.string().min(1).max(4000).optional(),
    })
    .strict()
    .refine((d) => Object.keys(d).length > 0, "a series draft must carry at least one field"),
} as const;

const UndecidedPayload = {
  classification: z.literal("undecided"),
  draft: z
    .object({
      question: z.string().min(1),
      plausibleActions: z.array(WorldChangeClassificationSchema),
      possibleTargets: z.array(WorldChatEntityRefSchema),
    })
    .strict(),
} as const;

/** The fifteen things a proposition can be, as the coordinator stores them. */
export const WorldChangeCandidateSchema = z.discriminatedUnion("classification", [
  CandidateBaseSchema.extend(CanonCreatePayload).strict(),
  CandidateBaseSchema.extend(CanonAmendPayload).strict(),
  CandidateBaseSchema.extend(CanonThreadPayload).strict(),
  CandidateBaseSchema.extend(SheetCreatePayload).strict(),
  CandidateBaseSchema.extend(SheetEditPayload).strict(),
  CandidateBaseSchema.extend(RelationshipChangePayload).strict(),
  CandidateBaseSchema.extend(ArtDirectionChangePayload).strict(),
  CandidateBaseSchema.extend(ImageOpportunityPayload).strict(),
  CandidateBaseSchema.extend(DevelopmentOverviewPayload).strict(),
  CandidateBaseSchema.extend(DevelopmentSeasonPayload).strict(),
  CandidateBaseSchema.extend(DevelopmentEpisodePayload).strict(),
  CandidateBaseSchema.extend(DevelopmentSceneScriptPayload).strict(),
  CandidateBaseSchema.extend(DevelopmentShotPayload).strict(),
  CandidateBaseSchema.extend(DevelopmentSeriesPayload).strict(),
  CandidateBaseSchema.extend(UndecidedPayload).strict(),
]);

export type WorldChangeCandidate = z.infer<typeof WorldChangeCandidateSchema>;

/**
 * An atomic group: these land together or not at all. Computed by the coordinator, never
 * assembled by the user — atomicity is a property of the references between propositions, not a
 * preference, and asking a person to work it out twelve times was the thing this design removed.
 */
export const CandidateGroupSchema = z
  .object({
    id: CandidateGroupIdSchema,
    conversationId: ConversationIdSchema,
    revision: z.number().int().min(1),
    title: z.string().min(1).max(160),
    rationale: z.string().max(1000),
    members: z.array(PendingRefSchema).min(1),
    atomic: z.literal(true),
    status: z.enum(["live", "proposed", "accepted", "discarded", "withdrawn"]),
  })
  .strict();
export type CandidateGroup = z.infer<typeof CandidateGroupSchema>;

/** A retraction, so the same idea does not reappear next turn simply because it is in context. */
export const CandidateTombstoneSchema = z
  .object({
    candidateId: CandidateIdSchema,
    revision: z.number().int().min(1),
    /** Coordinator-computed: same target, same owned fields, same normalised values. */
    structuralKey: z.string().min(1),
    payloadDigest: Sha256Schema,
    retractedByMessageId: MessageIdSchema,
    at: IsoDateTimeSchema,
  })
  .strict();
export type CandidateTombstone = z.infer<typeof CandidateTombstoneSchema>;

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

export const WorldChatAttachmentSchema = z
  .object({
    id: ChatAttachmentIdSchema,
    conversationId: ConversationIdSchema,
    fileName: z.string().min(1).max(255),
    kind: z.enum(["document", "image", "audio", "video", "other"]),
    contentHash: Sha256Schema,
    byteLength: z.number().int().min(0),
    /** What the chat may honestly claim about it, and no more. */
    readability: z.enum(["text-readable", "not-readable", "extracted-text-available"]),
    linkedMessageIds: z.array(MessageIdSchema),
    promotedArtifactId: z.string().min(1).optional(),
    /**
     * Where this came from, when it did not come from the person (2026-08-22).
     *
     * Research had to answer one question before it could exist: what IS a fetched page to a
     * system where every citation carries an observed version and a content hash? The answer is
     * that it is an attachment — the one thing here that is already hashed, already quotable and
     * already checkable months later, because the bytes were kept. So a page the studio reads
     * online is stored exactly like a document somebody dropped in, and this records the one
     * thing that differs: the address it was read from, and when.
     *
     * The web moves and this does not. A quotation stays verifiable against what was actually
     * read, not against whatever the page says today.
     */
    source: z
      .object({ url: z.string().url().max(2000), fetchedAt: IsoDateTimeSchema })
      .strict()
      .optional(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type WorldChatAttachment = z.infer<typeof WorldChatAttachmentSchema>;

// ---------------------------------------------------------------------------
// The stored event log
// ---------------------------------------------------------------------------

/**
 * A proposition a wrap-up did not carry, and why (R-13, R-27d).
 *
 * The summary travels with the reason because the approvals screen names what did not come
 * across. A bare id would be unusable there, and a bare count would be worse: it would tell
 * somebody they had lost something without telling them what.
 */
export const WorldChatNotCarriedSchema = z
  .object({
    candidateId: CandidateIdSchema,
    summary: z.string().min(1).max(300),
    reason: z.enum([
      "tentative",
      "undecided",
      "target-missing",
      "invalid",
      "look-moved",
      "look-already-proposed",
      "role-too-long",
      "unknown-section",
      "changes-nothing",
      "incomplete-read",
    ]),
  })
  .strict();
export type WorldChatNotCarried = z.infer<typeof WorldChatNotCarriedSchema>;

export const BenchOutcomeReportSchema = z
  .object({
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
    rows: z
      .array(
        z
          .object({
            shotId: ShotIdSchema,
            shotNumber: z.number().int().min(1),
            productionTakeId: TakeIdSchema,
            artifactId: ArtifactIdSchema.optional(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type BenchOutcomeReport = z.infer<typeof BenchOutcomeReportSchema>;

/** The durable join from an Arke narration to the frame run whose live fold supplies its rows. */
export const FrameRunOutcomeReportSchema = z
  .object({
    runId: FrameRunIdSchema,
    productionId: SlugSchema,
    sceneId: SceneIdSchema,
  })
  .strict();
export type FrameRunOutcomeReport = z.infer<typeof FrameRunOutcomeReportSchema>;

/**
 * `turn.completed` carries the reply, its receipts and every proposition it changed in one
 * record. Splitting them would let a crash persist a reply that refers to propositions which
 * never landed, and the panel would then describe changes that do not exist.
 */
export const WorldChatStoredEventSchema = valueSchema(z.discriminatedUnion("type", [
  z.object({ type: z.literal("voice.operation"), operation: VoiceBackgroundOperationSchema,
    message: WorldChatMessageSchema.optional(), receipts: z.array(WorldChatCheckReceiptSchema).max(32).optional() }).strict(),
  z.object({ type: z.literal("image.disclosed"), disclosure: ImageDisclosureSchema }).strict(),
  z.object({ type: z.literal("image.receipt"), receipt: WorldChatCheckReceiptSchema }).strict(),
  z.object({ type: z.literal("media.receipt"), receipt: WorldChatCheckReceiptSchema.refine(receipt => !!receipt.media && receipt.status === "complete", "A durable media receipt needs completed evidence") }).strict(),
  ...WorldChatInputEventSchemas,
  // A queued input becomes a primary turn in one record: message, constraints and run together,
  // so a crash can never pop an input without keeping the turn it became (SPEC-045 §2.4).
  WorldChatInputPromotionSchema.extend({
    message: WorldChatMessageSchema,
    run: WorldChatRunSchema,
    constraints: WorldChatInputConstraintsSchema,
  }).strict(),
  z.object({ type: z.literal("founding.message"), message: WorldChatMessageSchema }).strict(),
  z.object({ type: z.literal("founding.blueprint"), blueprint: GenesisBlueprintSchema }).strict(),
  z.object({ type: z.literal("founding.decision"), decision: GenesisDecisionSchema }).strict(),
  z.object({ type: z.literal("founding.voice-decision"), target: z.string().regex(/^character:[a-z0-9][a-z0-9-]*$/),
    candidate: GenesisVoiceCandidateSchema.optional(), decision: z.enum(["approve", "reject", "unassign"]) }).strict(),
  z.object({ type: z.literal("founding.image-decision"), target: GenesisImageTargetSchema,
    candidate: GenesisImageCandidateSchema.optional(), decision: z.enum(["approve", "reject", "unassign"]) }).strict(),
  z.object({ type: z.literal("founding.decisions"), decisions: z.array(GenesisDecisionSchema).min(1).max(500) }).strict(),
  z.object({ type: z.literal("production-setup.updated"), state: ProductionSetupStateSchema }).strict(),
  z
    .object({
      type: z.literal("conversation.created"),
      title: z.string().min(1).max(200),
      entryContext: WorldChatContextSchema,
      /** Present on a paired agent's own thread (SPEC-067), which only that agent writes. */
      agent: AgentThreadOriginSchema.optional(),
    })
    .strict(),
  // A paired agent's read, on its own thread (SPEC-067 R-7). Never a runner's receipt: nothing an
  // outside agent looked at can stand behind a proposition Arke prepares.
  AgentThreadReceiptSchema.extend({ type: z.literal("agent.receipt") }).strict(),
  // Where a card on an agent thread was decided, and how fast (SPEC-067 R-20, R-28).
  AgentDecisionSchema.extend({ type: z.literal("agent.decision") }).strict(),
  // "Approve all like this", given and ended (SPEC-067 R-25). The record of a grant, never its life.
  AgentGrantSchema.extend({ type: z.literal("agent.grant") }).strict(),
  AgentGrantEndedSchema.extend({ type: z.literal("agent.grant-ended") }).strict(),
  z
    .object({
      type: z.literal("conversation.metadata-updated"),
      title: z.string().min(1).max(200).optional(),
      entryContext: WorldChatContextSchema.optional(),
      initiative: WorldChatInitiativeSchema.optional(),
    })
    .strict(),
  z.object({ type: z.literal("conversation.archived") }).strict(),
  z.object({ type: z.literal("conversation.unarchived") }).strict(),
  z
    .object({
      type: z.literal("conversation.reopened"),
      /** Reopening has exactly one cause: a proposal was sent back. */
      proposalId: ProposalIdSchema,
      restoredCandidateIds: z.array(CandidateIdSchema),
    })
    .strict(),
  z
    .object({
      type: z.literal("turn.started"),
      /** The user's message and its first run land together: no crash window between them. */
      message: WorldChatMessageSchema,
      run: WorldChatRunSchema,
    })
    .strict(),
  z.object({ type: z.literal("run.retry-started"), run: WorldChatRunSchema }).strict(),
  /** Appended right after `turn.started` when the line was said under a passage or a reply-only promise (turn 128). */
  z.object({ type: z.literal("turn.constraints"), constraints: WorldChatTurnConstraintsSchema }).strict(),
  z
    .object({
      type: z.literal("run.session-created"),
      runId: RunIdSchema,
      harnessSessionId: z.string().min(1),
    })
    .strict(),
  z.object({ type: z.literal("run.finished"), run: WorldChatRunSchema }).strict(),
  z
    .object({
      type: z.literal("turn.completed"),
      productionPlan: ProductionPlanRequestSchema.optional(),
      productionSetup: ProductionSetupStateSchema.optional(),
      message: WorldChatMessageSchema,
      run: WorldChatRunSchema,
      receipts: z.array(WorldChatCheckReceiptSchema),
      /**
       * Tools this turn was refused, absent when there were none — which is almost every turn.
       *
       * Optional rather than defaulted, for the same reason `bibleEdit` is: every turn already on
       * disk was written without it, and a field that appears only when it has something to say
       * keeps the log readable.
       */
      refusedTools: RefusedToolsSchema.optional(),
      candidates: z.array(WorldChangeCandidateSchema),
      groups: z.array(CandidateGroupSchema),
      tombstones: z.array(CandidateTombstoneSchema),
      /** Defaults keep every turn written before SPEC-041 readable. */
      actionPrepareIntents: z.array(ConversationActionPrepareIntentSchema).optional(),
      /**
       * Legacy pointer for Bible edits written before model-originated changes moved behind cards.
       *
       * Recorded with the reply for the same reason the propositions are: the reply says "I've
       * written that down", and a crash that kept the sentence but lost the record of which
       * version it produced would leave the conversation describing an edit nobody could find
       * or undo. The file itself is already committed by then — this is the pointer to it.
       */
      bibleEdit: BibleEditRecordSchema.optional(),
    })
    .strict(),
  /** A filing outcome narrated by Arke without pretending a model turn produced it. */
  z
    .object({
      type: z.literal("bench.outcome-recorded"),
      message: WorldChatMessageSchema,
      sessionId: SessionIdSchema,
      takeId: TakeIdSchema,
      report: BenchOutcomeReportSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("frame-run.outcome-recorded"),
      message: WorldChatMessageSchema,
      report: FrameRunOutcomeReportSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("candidate.status-changed"),
      candidateId: CandidateIdSchema,
      revision: z.number().int().min(1),
      status: CandidateStatusSchema,
      proposalId: ProposalIdSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("media.handoff-created"),
      candidateId: CandidateIdSchema,
      candidateRevision: z.number().int().min(1),
      sessionId: SessionIdSchema,
      medium: MediaOpportunityMediumSchema,
    })
    .strict(),
  z.object({ type: z.literal("attachment.created"), attachment: WorldChatAttachmentSchema }).strict(),
  z
    .object({
      type: z.literal("attachment.linked"),
      attachmentId: ChatAttachmentIdSchema,
      messageId: MessageIdSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("attachment.unlinked"),
      attachmentId: ChatAttachmentIdSchema,
      messageId: MessageIdSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("attachment.promoted"),
      attachmentId: ChatAttachmentIdSchema,
      artifactId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      type: z.literal("wrapup.intent-recorded"),
      requestId: z.string().min(1),
      expectedConversationSeq: z.number().int().min(0),
      plannedProposalIds: z.array(ProposalIdSchema),
    })
    .strict(),
  z
    .object({
      type: z.literal("wrapup.completed"),
      requestId: z.string().min(1),
      proposalIds: z.array(ProposalIdSchema),
      /** Named, never merely counted — a dropped idea must be visible as a dropped idea. */
      notCarried: z.array(WorldChatNotCarriedSchema),
      mediaIdeaIds: z.array(CandidateIdSchema),
    })
    .strict(),
  z
    .object({
      type: z.literal("wrapup.failed"),
      requestId: z.string().min(1),
      safeDetail: z.string().max(500),
      /**
       * Proposals this attempt staged and then could not take back (R-42a).
       *
       * A failed wrap-up rolls its own staging back, and a discard that will not go leaves a
       * proposal on the approvals screen belonging to a conversation that says it created
       * nothing. This event is the only durable trace of it: the intent closes here, so startup
       * recovery — which reconciles by open intent — would otherwise never look. Absent on the
       * ordinary failure, where everything went.
       *
       * Each carries the propositions it was made from, rather than only its id. The proposal's
       * own manifest says the same thing, but recovery has to work in the case where that
       * manifest is gone and the log never learned what became of it — and without the
       * candidate ids there is no way to leave those propositions in an honest state.
       */
      leftovers: z
        .array(
          z
            .object({
              proposalId: ProposalIdSchema,
              candidateIds: z.array(CandidateIdSchema),
            })
            .strict(),
        )
        .optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("proposal.resolved"),
      proposalId: ProposalIdSchema,
      outcome: z.enum(["accepted", "discarded", "sent-back"]),
      candidateIds: z.array(CandidateIdSchema),
    })
    .strict(),
  z
    .object({
      type: z.literal("summary.updated"),
      throughSeq: z.number().int().min(0),
      text: z.string().max(8000),
      sourceMessageIds: z.array(MessageIdSchema),
    })
    .strict(),
  /**
   * One point being written, from the moment it is decided until it has landed (#70, revised).
   *
   * A save was designed without a durable record: it stages at most a group, and a crash between
   * staging and accepting leaves what a waiting proposal already is. That reasoning covered the
   * proposal and nothing around it. Without a record, nothing can see a save in flight — so a
   * second window can delete the conversation while one is allocating, and the change lands in a
   * world whose conversation is gone; a crash after acceptance but before the resolution is
   * written leaves a point that is neither on the rail nor waiting anywhere; and recovery has
   * nothing to reconcile against. The pair costs one append each side and answers all three.
   */
  z
    .object({
      type: z.literal("save.intent-recorded"),
      requestId: z.string().min(1),
      candidateIds: z.array(CandidateIdSchema).min(1),
    })
    .strict(),
  z
    .object({
      type: z.literal("save.settled"),
      requestId: z.string().min(1),
      /** Empty when the save was refused before anything was staged. */
      proposalIds: z.array(ProposalIdSchema),
    })
    .strict(),
  z.object({ type: z.literal("deletion.intent-recorded"), requestId: z.string().min(1) }).strict(),
  z.object({ type: z.literal("action.prepare-intent"), intent: ConversationActionPrepareIntentSchema }).strict(),
  z.object({ type: z.literal("action.prepared"), binding: ConversationActionBindingSchema }).strict(),
  z
    .object({
      type: z.literal("action.prepare-failed"),
      actionId: ConversationActionIdSchema,
      detail: z.string().min(1).max(1_000),
    })
    .strict(),
  z
    .object({
      type: z.literal("action.decision-recorded"),
      actionId: ConversationActionIdSchema,
      decision: ConversationActionDecisionSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("action.status-changed"),
      actionId: ConversationActionIdSchema,
      expectedStatus: ConversationActionStatusSchema,
      status: ConversationActionStatusSchema,
      detail: z.string().min(1).max(1_000).optional(),
      receipt: ConversationActionReceiptSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("action.superseded"),
      actionId: ConversationActionIdSchema,
      supersededBy: ConversationActionIdSchema,
      detail: z.string().min(1).max(1_000).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("action.undo-linked"),
      actionId: ConversationActionIdSchema,
      undo: ConversationActionUndoLinkSchema,
    })
    .strict(),
]));
export type WorldChatStoredEvent = z.infer<typeof WorldChatStoredEventSchema>;

/** One line of `events.jsonl`. The sequence is monotonic per conversation. */
export const WorldChatEventEnvelopeSchema = valueSchema(z
  .object({
    schemaVersion: z.literal(1),
    seq: z.number().int().min(1),
    eventId: ChatEventIdSchema,
    at: IsoDateTimeSchema,
    /** Present on anything a client can retry; a repeat returns the first result. */
    requestId: z.string().min(1).optional(),
    event: WorldChatStoredEventSchema,
  })
  .strict());
export type WorldChatEventEnvelope = z.infer<typeof WorldChatEventEnvelopeSchema>;

// ---------------------------------------------------------------------------
// Derived views
// ---------------------------------------------------------------------------

/**
 * What the world snapshot carries: enough to choose a conversation, and no history. Full
 * transcripts are loaded by id, so opening a world does not pay for every conversation ever had.
 *
 * There is deliberately no last-message preview. What is pending tells you whether to go back;
 * the previous sentence does not, and it costs a line on every row.
 */
export const WorldChatSummarySchema = z
  .object({
    setupStatus: ProductionSetupStatusSchema.optional(),
    id: ConversationIdSchema,
    title: z.string().min(1).max(200),
    status: WorldChatStatusSchema,
    updatedAt: IsoDateTimeSchema,
    entryContext: WorldChatContextSchema.optional(),
    initiative: WorldChatInitiativeSchema.optional(),
    /** A paired agent's own thread (SPEC-067): the row says so, and nobody types into it. */
    agent: AgentThreadOriginSchema.optional(),
    /** Live propositions. Zero for a conversation that produced nothing. */
    pointCount: z.number().int().min(0),
    /** Proposals from its wrap-up that are still awaiting a decision. */
    openProposalCount: z.number().int().min(0),
    /** Cards still requiring attention or execution. Absent in pre-SPEC-041 snapshots. */
    pendingActionCount: z.number().int().min(0).optional(),
    reopened: z.boolean().optional(),
    /** What its wrap-up could not carry, so the approvals screen can say so. */
    notCarried: z.array(WorldChatNotCarriedSchema).default([]),
    /** Why deleting is refused for now (R-50). Absent when it can be deleted. */
    deletionBlock: WorldChatDeletionBlockSchema.optional(),
  })
  .strict();
export type WorldChatSummary = z.infer<typeof WorldChatSummarySchema>;

export const WorldChatMediaHandoffSchema = z
  .object({
    candidateRevision: z.number().int().min(1),
    sessionId: SessionIdSchema,
    medium: MediaOpportunityMediumSchema,
  })
  .strict();
export type WorldChatMediaHandoff = z.infer<typeof WorldChatMediaHandoffSchema>;

/** A named failure to read part of a conversation. Surfaced, never silently swallowed. */
export const WorldChatProblemSchema = z
  .object({
    kind: z.enum(["torn-tail", "interior-corruption", "checkpoint-invalid", "foreign-write"]),
    detail: z.string().max(500),
    /** The first sequence that could not be trusted, when one is known. */
    atSeq: z.number().int().min(0).optional(),
  })
  .strict();
export type WorldChatProblem = z.infer<typeof WorldChatProblemSchema>;

const PreparingConversationActionSchema = z.object({
  actionId: ConversationActionPrepareIntentSchema.shape.actionId,
  title: z.string().min(1).max(500),
}).strict();

/** The whole workspace for one conversation, folded from its events. */
export const WorldChatLoadedSchema = z
  .object({
    productionPlans: z.record(MessageIdSchema, ProductionPlanRequestSchema).optional(),
    /**
     * How many chapters of the story a setup adapts each reply read in full, keyed by the reply
     * (SPEC-057 R-5). The reply's receipt says "18 of 18 chapters", or a partial read says so.
     */
    filmReviews: z.record(MessageIdSchema, FilmReviewLinkSchema).optional(),
    sourceReads: z.record(MessageIdSchema, z.object({ productionId: z.string().min(1).max(200), chapters: z.number().int().min(1) }).strict()).optional(),
    productionSetup: ProductionSetupStateSchema.optional(),
    id: ConversationIdSchema,
    title: z.string().min(1).max(200),
    status: WorldChatStatusSchema,
    createdAt: IsoDateTimeSchema,
    updatedAt: IsoDateTimeSchema,
    entryContext: WorldChatContextSchema.optional(),
    initiative: WorldChatInitiativeSchema.optional(),
    agent: AgentThreadOriginSchema.optional(),
    /** A paired agent's latest reads, oldest first; bounded like the media receipts. */
    agentReceipts: z.array(AgentThreadReceiptSchema).max(256).optional(),
    /** Where each card decided in the client was decided, newest last; a card decided in Arke has none. */
    agentDecisions: z.array(AgentDecisionViewSchema).max(256).optional(),
    /** Grants given on this thread with no ending on record. Open in writing, not necessarily alive. */
    agentGrants: z.array(AgentGrantSchema).max(MAX_AGENT_GRANTS).optional(),
    seq: z.number().int().min(0),
    /** Set when a sent-back proposal reopened this conversation. Survives checkpointing. */
    reopened: z.boolean().optional(),
    messages: z.array(WorldChatMessageSchema),
    /** Unbound durable action intents, keyed by reply; never executable cards (#2802). */
    preparingActions: z.record(MessageIdSchema, z.array(PreparingConversationActionSchema)).optional(),
    imageDisclosures: z.array(ImageDisclosureSchema).optional(),
    imageReceipts: z.array(WorldChatCheckReceiptSchema).optional(),
    mediaReceipts: z.array(WorldChatCheckReceiptSchema).max(256).optional(),
    voiceOperations: z.array(VoiceBackgroundOperationSchema).max(200).optional(),
    /** Absent for conversations that have never used additional input (SPEC-045). */
    inputQueue: WorldChatInputQueueViewSchema.optional(),
    /** True when older messages exist before `messages[0]`. */
    hasMore: z.boolean(),
    candidates: z.array(WorldChangeCandidateSchema),
    actions: z.array(ConversationActionCardSchema).default([]),
    /** Bench sessions prepared from media candidates, keyed by candidate id. */
    mediaHandoffs: z.record(CandidateIdSchema, WorldChatMediaHandoffSchema).default({}),
    groups: z.array(CandidateGroupSchema),
    attachments: z.array(WorldChatAttachmentSchema),
    activeRun: WorldChatRunSchema.nullable(),
    /**
     * The most recent run that ended without producing a reply, once it is no longer active.
     *
     * Without this a failure erases itself: `activeRun` is only ever a running or interrupted
     * run, so a turn that timed out stops being active the instant it fails and the screen goes
     * quiet — which is exactly what it looks like when nothing was sent at all. A person who
     * waited two minutes for an answer is owed the difference between "still thinking" and
     * "this did not work".
     */
    lastFailedRun: WorldChatRunSchema.nullable().default(null),
    /**
     * Bible edits this conversation made, by the studio message that made them (master §4.5).
     *
     * A map rather than a field on the message, because the message is the durable record of
     * what was *said* and this is a record of what was *done* to a file outside the conversation.
     * Folding them together would put a pointer to world state inside the transcript, and the
     * transcript is the one thing here that never holds any.
     */
    bibleEdits: z.record(MessageIdSchema, BibleEditRecordSchema).default({}),
    /**
     * Tools each studio reply was refused, by the message that was written despite them.
     *
     * A map for the same reason `bibleEdits` is one, pointing the other way: this is a record of
     * what did NOT happen, and it belongs beside the sentence that may claim otherwise.
     */
    refusals: z.record(MessageIdSchema, RefusedToolsSchema).default({}),
    /**
     * What each studio reply proposed that could not be prepared, worded for a person: "Episode 1
     * script: A draft of episode 1's script is waiting." Beside the reply for the reason
     * `refusals` is (issue 1883): the reply had said the draft was made, and nothing else did.
     */
    notPrepared: z.record(MessageIdSchema, z.array(z.string().max(200))).default({}),
    /** Production filing rows, by the narration message they sit beside. */
    benchOutcomes: z.record(MessageIdSchema, BenchOutcomeReportSchema).default({}),
    /** Frame-run anchors, by narration message; report rows are joined from live frameRuns. */
    frameRunOutcomes: z.record(MessageIdSchema, FrameRunOutcomeReportSchema).default({}),
    summary: z.string().max(8000).optional(),
    proposalIds: z.array(ProposalIdSchema),
    /** What its wrap-up could not carry; empty until one has happened. */
    notCarried: z.array(WorldChatNotCarriedSchema).default([]),
    /**
     * Why deleting is refused for now (R-50), or null when nothing depends on this conversation.
     *
     * Folded here rather than computed by the caller so that the row, the workspace and the
     * command that actually refuses all read one answer. Two implementations of "is this in use"
     * would eventually disagree, and the one that disagreed in the permissive direction would
     * delete something somebody still needed.
     */
    deletionBlock: WorldChatDeletionBlockSchema.nullable().default(null),
    problems: z.array(WorldChatProblemSchema),
  })
  .strict();
export type WorldChatLoaded = z.infer<typeof WorldChatLoadedSchema>;

/**
 * `checkpoint.json` — a derived acceleration file. Deleting it costs a fold, never data, and it
 * is distrusted whenever its sequence runs past the complete tail of the log it claims to
 * summarise.
 */
export const WorldChatCheckpointSchema = valueSchema(z
  .object({
    // Derived projections from the old fold kept terminal interruptions active (#1030).
    schemaVersion: z.literal(2),
    throughSeq: z.number().int().min(0),
    view: WorldChatLoadedSchema,
  })
  .strict());
export type WorldChatCheckpoint = z.infer<typeof WorldChatCheckpointSchema>;

// ---------------------------------------------------------------------------
// What the model is allowed to say (#70 §8.3)
// ---------------------------------------------------------------------------

/**
 * The common part of a model-proposed candidate.
 *
 * Everything the coordinator owns is absent: identity, revision, status, subject grouping, group
 * and proposal binding, paths, Canon IDs, sheet slugs, job IDs. The model proposes *what the
 * change is*; it never decides what the change is called or whether it is ready.
 *
 * `checkReceiptIds` is the one field that looks like an exception and is not. A model may cite
 * reads it made while composing, and those are shown as context — but they cannot satisfy the
 * coordinator's required check plan (§8.3.1). Otherwise a model could mark its own homework by
 * searching for something it knew would miss.
 */
export const ModelCandidateCommonSchema = z.object({
  title: z.string().min(1).max(160),
  rationale: z.string().max(1000),
  settledness: SettlednessSchema,
  evidence: z.array(CandidateEvidenceSchema),
  checkReceiptIds: z.array(CheckReceiptIdSchema),
});

/** A temporary id is only meaningful inside the turn result that created it. */
const TemporaryIdSchema = z.string().min(1).max(64);

/** Model output may point at another create in this result before either has a durable id. */
export const ModelWorldChatLinkRefSchema = z.union([
  WorldChatLinkRefSchema,
  z.object({ kind: z.literal("pending-entity"), ref: z.object({ temporaryId: TemporaryIdSchema }).strict() }).strict(),
]);
export type ModelWorldChatLinkRef = z.infer<typeof ModelWorldChatLinkRefSchema>;

export const ModelCandidateDraftSchema = z.discriminatedUnion("classification", [
  ModelCandidateCommonSchema.extend({
    ...CanonCreatePayload,
    draft: CanonCreatePayload.draft.extend({ links: z.array(ModelWorldChatLinkRefSchema) }).strict(),
  }).strict(),
  ModelCandidateCommonSchema.extend({
    classification: z.literal("canon.amend"),
    target: CanonAmendPayload.target,
    draft: z
      .object({
        type: CanonEntryTypeSchema.optional(),
        title: z.string().min(1).max(160).optional(),
        statement: z.string().min(1).optional(),
        links: z.array(ModelWorldChatLinkRefSchema).optional(),
      })
      .strict()
      .refine((draft) => Object.keys(draft).length > 0, "an amendment must change at least one field"),
  }).strict(),
  ModelCandidateCommonSchema.extend(CanonThreadPayload).strict(),
  ModelCandidateCommonSchema.extend({
    ...SheetCreatePayload,
    draft: SheetCreatePayload.draft.extend({ links: z.array(ModelWorldChatLinkRefSchema) }).strict(),
  }).strict(),
  ModelCandidateCommonSchema.extend({
    ...SheetEditPayload,
    draft: SheetEditPayload.draft.extend({ links: z.array(ModelWorldChatLinkRefSchema).optional() }).strict(),
  }).strict(),
  ModelCandidateCommonSchema.extend({
    ...RelationshipChangePayload,
    draft: RelationshipChangePayload.draft.extend({
      from: ModelWorldChatLinkRefSchema,
      to: ModelWorldChatLinkRefSchema,
      proseEdits: z.array(
        RelationshipChangePayload.draft.shape.proseEdits.element.extend({ sheet: ModelWorldChatLinkRefSchema }).strict(),
      ),
    }).strict(),
  }).strict(),
  ModelCandidateCommonSchema.extend(ArtDirectionChangePayload).strict(),
  ModelCandidateCommonSchema.extend(ImageOpportunityPayload).strict(),
  ModelCandidateCommonSchema.extend(DevelopmentOverviewPayload).strict(),
  ModelCandidateCommonSchema.extend(DevelopmentSeasonPayload).strict(),
  ModelCandidateCommonSchema.extend(DevelopmentEpisodePayload).strict(),
  ModelCandidateCommonSchema.extend(DevelopmentSceneScriptPayload).strict(),
  ModelCandidateCommonSchema.extend(DevelopmentShotPayload).strict(),
  ModelCandidateCommonSchema.extend(DevelopmentSeriesPayload).strict(),
  ModelCandidateCommonSchema.extend(UndecidedPayload).strict(),
]);
export type ModelCandidateDraft = z.infer<typeof ModelCandidateDraftSchema>;

export const ModelCandidateRefSchema = z.union([
  z.object({ candidateId: CandidateIdSchema, revision: z.number().int().min(1) }).strict(),
  z.object({ temporaryId: TemporaryIdSchema }).strict(),
]);
export type ModelCandidateRef = z.infer<typeof ModelCandidateRefSchema>;

export const ModelCandidateOperationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), temporaryId: TemporaryIdSchema, candidate: ModelCandidateDraftSchema }).strict(),
  z
    .object({
      op: z.literal("update"),
      candidateId: CandidateIdSchema,
      expectedRevision: z.number().int().min(1),
      candidate: ModelCandidateDraftSchema,
    })
    .strict(),
  z
    .object({
      op: z.literal("withdraw"),
      candidateId: CandidateIdSchema,
      expectedRevision: z.number().int().min(1),
      reason: z.string().min(1).max(1000),
    })
    .strict(),
  z
    .object({
      op: z.literal("split"),
      candidateId: CandidateIdSchema,
      expectedRevision: z.number().int().min(1),
      replacements: z.array(ModelCandidateDraftSchema).min(2),
    })
    .strict(),
]);
export type ModelCandidateOperation = z.infer<typeof ModelCandidateOperationSchema>;

export const ModelGroupOperationSchema = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("create"),
      temporaryId: TemporaryIdSchema,
      title: z.string().min(1).max(160),
      rationale: z.string().max(1000),
      members: z.array(ModelCandidateRefSchema).min(2),
    })
    .strict(),
  z
    .object({
      op: z.literal("update"),
      groupId: CandidateGroupIdSchema,
      expectedRevision: z.number().int().min(1),
      title: z.string().min(1).max(160),
      rationale: z.string().max(1000),
      members: z.array(ModelCandidateRefSchema).min(2),
    })
    .strict(),
  z
    .object({
      op: z.literal("withdraw"),
      groupId: CandidateGroupIdSchema,
      expectedRevision: z.number().int().min(1),
      reason: z.string().min(1).max(1000),
    })
    .strict(),
]);
export type ModelGroupOperation = z.infer<typeof ModelGroupOperationSchema>;

/**
 * The assistant's entire completed message (§8.3).
 *
 * The freeform `reply` carries no machine references to propositions. The panel renders from the
 * structured operations beside it, so an invalid candidate id is rejected in the operations
 * rather than inferred out of prose — there is no path by which what the Studio *said* can create
 * or alter a proposition that the operations did not.
 *
 * The bounds are hard. They are not a guess at what a model will do; they are what this app will
 * accept, so that one turn cannot become a wall of propositions nobody can review.
 */
export const TURN_RESULT_BOUNDS = {
  // A chapter is durable conversation text, not a display-sized summary (#1927). The client
  // pages long replies; the entire result still passes validation before anything is retained.
  reply: 200_000,
  candidateOperations: 12,
  groupOperations: 6,
  actions: 12,
  productionActions: 24,
  productionEditorRequests: 2,
} as const;

const WorldChatTurnResultObjectSchema = z
  .object({
    productionPlan: ProductionPlanRequestSchema.optional(),
    setupUpdate: ProductionSetupUpdateSchema.optional(),
    reply: z.string().max(TURN_RESULT_BOUNDS.reply),
    candidateOperations: z.array(ModelCandidateOperationSchema).max(TURN_RESULT_BOUNDS.candidateOperations),
    groupOperations: z.array(ModelGroupOperationSchema).max(TURN_RESULT_BOUNDS.groupOperations),
    /**
     * Edits to the author's Bible, prepared by the coordinator for a permission card.
     *
     * Here rather than on the retrieval tool surface, which is read-only by contract (#70 §9.2)
     * and confines the harness to its scratch directory (§18.3). Both stay true: the model
     * describes the edit, the coordinator validates and prepares it, and approval uses the one
     * path that writes, versions and snapshots the file.
     *
     * Defaulted rather than required, so a turn that touches nothing may omit it entirely.
     */
    bibleEdits: z.array(BibleEditSchema).max(BIBLE_EDIT_BOUNDS.edits).default([]),
    /**
     * Editor requests this turn proposes (SPEC-039 R-27, issue 684): exact timeline commands the
     * coordinator validates against the live base and stages only after the completed turn and
     * its preparation intent are durable. Defaulted like the Bible edits.
     */
    editorRequests: z.array(ModelEditorRequestSchema).max(EDITOR_REQUEST_BOUNDS.perTurn).default([]),
    /**
     * Scene edits this turn proposes: a rename prepared against the version shown to the model,
     * then landed through the header's own fenced write only after approval. Only in a scene
     * thread. Defaulted like the others.
     */
    sceneEdits: z.array(ModelSceneEditSchema).max(SCENE_EDIT_BOUNDS.perTurn).default([]),
    /** Exact world-authoring operations prepared as permission cards; none writes during the turn. */
    actions: z.array(ModelWorldChatActionSchema).max(TURN_RESULT_BOUNDS.actions).default([]),
  })
  .strict();
const editorProposalLimit = (turn: { editorRequests: readonly unknown[]; actions: readonly ModelWorldChatAction[] }, ctx: z.RefinementCtx) => {
  const count = turn.editorRequests.length + editorProposalActionCount(turn.actions);
  if (count > EDITOR_REQUEST_BOUNDS.perTurn) ctx.addIssue({ code: z.ZodIssueCode.custom,
    message: `${count} editor proposals exceed the ${EDITOR_REQUEST_BOUNDS.perTurn}-per-turn limit across actions and editorRequests` });
};
export const WorldChatTurnResultSchema = valueSchema(WorldChatTurnResultObjectSchema.superRefine(editorProposalLimit));
export const ProductionChatTurnResultSchema = valueSchema(WorldChatTurnResultObjectSchema.extend({
  actions: z.array(ModelWorldChatActionSchema).max(TURN_RESULT_BOUNDS.productionActions).default([]),
  editorRequests: z.array(ModelEditorRequestSchema).max(TURN_RESULT_BOUNDS.productionEditorRequests).default([]),
}).superRefine(editorProposalLimit));
export type WorldChatTurnResult = z.infer<typeof WorldChatTurnResultSchema>;

// ---------------------------------------------------------------------------
// What the client renders (#70 §10.3)
// ---------------------------------------------------------------------------

/**
 * One line in the understanding panel.
 *
 * A projection, not the candidate itself. The panel shows what was understood in the user's own
 * register; it has no use for revisions, structural keys, evidence spans or classifications, and
 * sending them would invite a screen to start making decisions out of them. `settled` is here
 * only so the wrap-up caption can say how many points would actually carry.
 */
export const WorldChatPointSchema = z
  .object({
    id: CandidateIdSchema,
    /** A statement about the world, or a question still open. */
    kind: z.enum(["point", "question"]),
    /** The heading it displays under — the thing it is about. */
    subject: z.string().min(1).max(160),
    /**
     * Which thing that is, when a name could be shared: two scenes may have one title, and their
     * points must not group under one heading (issue 3093). Absent, the subject is its own key.
     */
    subjectKey: z.string().min(1).max(200).optional(),
    /** "sheet · v4", "new rule" — what the subject is, in the panel's own words. */
    subjectKind: z.string().max(80),
    /** One sentence, as the panel renders it. */
    text: z.string().min(1).max(400),
    /** Whether it is settled enough to become a proposal at wrap-up. */
    settled: z.boolean(),
    /**
     * The revision this point is showing.
     *
     * Sent back when it is saved or rejected, so a point corrected by talking since is refused
     * rather than written as it was — the same guard wrap-up applies to the whole conversation,
     * at the size a single decision now works on.
     */
    revision: z.number().int().min(1),
    /**
     * Set when this point lands together with others.
     *
     * Saving or rejecting one of these acts on all of them, so the rail has to know which points
     * share a fate before it offers a decision on any of them.
     */
    groupId: z.string().min(1).optional(),
    /** Present only for a media opportunity; the client may offer this reviewed handoff. */
    media: z
      .object({
        medium: MediaOpportunityMediumSchema,
        purpose: MediaOpportunityPurposeSchema,
        brief: z.string().min(1).max(4000),
        reason: z.string().max(1000),
        sessionId: SessionIdSchema.optional(),
        blockedReason: z.string().min(1).max(500).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type WorldChatPoint = z.infer<typeof WorldChatPointSchema>;

export const WorldChatTranscriptMessageSchema = z
  .object({
    preparingActions: z.array(PreparingConversationActionSchema).optional(),
    filmReview: FilmReviewLinkSchema.optional(),
    productionPlan: ProductionPlanCardSchema.optional(),
    id: MessageIdSchema,
    /** Present on current projections so a durable card can remain beside the turn that made it. */
    turnId: TurnIdSchema.optional(),
    role: z.enum(["user", "studio"]),
    text: z.string(),
    /** Attachments sent with this message, retained when the conversation is reopened. */
    attachmentIds: z.array(ChatAttachmentIdSchema).optional(),
    /** Persisted receipts, already worded for a person: "read Maren Kest v4". */
    replyDelivery: z.literal("live-voice").optional(),
    receipts: z.array(z.string().max(200)),
    /**
     * What this turn tried to do and was refused, worded for a person: "run a command on your
     * computer". Empty on almost every turn.
     *
     * Beside the reply rather than in the working line, because the working line is gone by the
     * time the reply is read — and the reply is the thing it contradicts (#506).
     */
    refusals: z.array(z.string().max(200)).default([]),
    /**
     * The Bible edit this reply made, if it made one (master §4.5).
     *
     * Beside the message rather than in the understanding rail, and that placement is the point.
     * The rail holds propositions, which are waiting for a yes; this already happened. Putting
     * them together would make "I changed your bible" and "I propose changing Canon" read as the
     * same kind of offer, and only one of them is an offer at all.
     */
    bibleEdit: BibleEditRecordSchema.optional(),
    benchOutcome: BenchOutcomeReportSchema.optional(),
    frameRunOutcome: FrameRunOutcomeReportSchema.optional(),
    createdAt: IsoDateTimeSchema,
  })
  .strict();
export type WorldChatTranscriptMessage = z.infer<typeof WorldChatTranscriptMessageSchema>;

/**
 * One conversation as the client holds it.
 *
 * Loaded by id rather than carried in the world snapshot: opening a world must not cost every
 * conversation ever had, and a transcript is not world state.
 */
export const WorldChatWorkspaceSchema = z
  .object({
    voiceOperations: z.array(VoiceBackgroundOperationSchema).max(200).optional(),
    inputQueue: WorldChatInputQueueViewSchema.optional(),
    runId: RunIdSchema.nullable().optional(),
    /** Live projections of existing human authorities; never part of a model turn result. */
    humanDecisions: z.array(HumanDecisionCardSchema).optional(),
    humanDecisionProblems: z.array(z.string().min(1).max(500)).optional(),
    imageDisclosures: z.array(ImageDisclosureSchema).optional(),
    imageReceipts: z.array(WorldChatCheckReceiptSchema).optional(),
    mediaReceipts: z.array(WorldChatCheckReceiptSchema).max(256).optional(),
    /** On an agent thread: where each card decided in the client was decided (SPEC-067 R-20, R-28). */
    agentDecisions: z.array(AgentDecisionViewSchema).max(256).optional(),
    /** On an agent thread: the grants alive now, as the card owner holds them (SPEC-067 R-25). */
    agentGrants: z.array(AgentGrantSchema).max(MAX_AGENT_GRANTS).optional(),
    productionSetup: ProductionSetupStateSchema.optional(),
    conversationId: ConversationIdSchema,
    status: WorldChatStatusSchema,
    initiative: WorldChatInitiativeSchema.default("collaborate"),
    messages: z.array(WorldChatTranscriptMessageSchema),
    /** True when older messages exist before the first one here. */
    hasMore: z.boolean().default(false),
    points: z.array(WorldChatPointSchema),
    actions: z.array(ConversationActionCardSchema).default([]),
    /**
     * How many events this conversation has, so wrap-up can be refused when it has moved on.
     *
     * Carried to the screen because the refusal has to be checkable at the moment the button is
     * pressed rather than discovered afterwards.
     */
    seq: z.number().int().min(0).default(0),
    /** Set while a turn is in flight, so the composer can say so. */
    runStatus: WorldChatRunStatusSchema.nullable().default(null),
    /**
     * When the turn in flight began, so the screen can count up alongside it.
     *
     * Elapsed time is the one honest thing a waiting surface can offer: it cannot promise how
     * long is left, but it can say how long it has been, which is what turns "is this broken?"
     * into "this is taking a while". Sent rather than started client-side so it survives a
     * reconnect mid-turn without restarting the clock.
     */
    runStartedAt: IsoDateTimeSchema.nullable().default(null),
    /**
     * The turn that failed and left no reply, so the screen can say so and offer it again.
     *
     * `runStatus` cannot carry this: it is read from the *active* run, and a failed run stops
     * being active the moment it fails. Silence then looks the same as never having asked.
     */
    lastFailure: z
      .object({
        turnId: TurnIdSchema,
        status: WorldChatRunStatusSchema,
        /** Operator-safe; never carries message, candidate or world content. */
        detail: z.string().max(500).optional(),
      })
      .strict()
      .optional(),
    /**
     * The conversation's own attachments, as chips need them.
     *
     * `readability` travels because the chip has to be honest about it: an image can be attached
     * and referred to but never quoted, and a chip that looked the same as a readable document
     * would imply the Studio had read it (§13.2).
     */
    attachments: z
      .array(
        z
          .object({
            id: ChatAttachmentIdSchema,
            fileName: z.string().min(1).max(255),
            kind: z.enum(["document", "image", "audio", "video", "other"]),
            readability: z.enum(["text-readable", "not-readable", "extracted-text-available"]),
            promoted: z.boolean(),
            /** Portable preview address; the client adds its current media authorization. */
            imagePath: WorldFilePathSchema.optional(),
            imageInspection: z.literal("prepared").optional(),
          })
          .strict(),
      )
      .default([]),
    /** What could not be checked, stated rather than hidden (§9.4). */
    retrievalUnavailable: z.boolean().default(false),
  })
  .strict();
export type WorldChatWorkspace = z.infer<typeof WorldChatWorkspaceSchema>;

// ---------------------------------------------------------------------------
// The result shape, as the model is told it (#70 §8.3)
// ---------------------------------------------------------------------------

/**
 * Worked examples of everything a turn result may contain, beside the schemas they must satisfy.
 *
 * These exist because the first live turn of World Chat failed, twice, deterministically: the
 * brief described the envelope and left the model to guess field names, and the strict schemas
 * reject a guess. The examples are the other half of the contract — the brief renders them into
 * the prompt via `worldChatResultShapeGuide`, and `satisfies` plus the drift tests hold them to
 * the schemas, so the shape the model is shown cannot quietly stop being the shape we accept.
 *
 * The ids are real-shaped and deliberately memorable-nonsense: a model that copies one verbatim
 * instead of using an id from its context produces evidence that fails verification, which is
 * the failure we can diagnose, rather than a schema failure, which stalled the whole feature.
 */
const EXAMPLE_ULID = "01ARZ3NDEKTSV4RRFFQ69G5FAV";

const exampleMessageEvidence = {
  kind: "message",
  messageId: `msg_${EXAMPLE_ULID}`,
  quote: "Her aunt raised her, not her mother.",
  start: 0,
  end: 36,
  purpose: "intent",
} satisfies CandidateEvidence;

const exampleWorldEvidence = {
  kind: "world",
  ref: { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
  observedVersion: 4,
  contentHash: "sha256:3b7daae90a80",
  field: "Essence",
  quote: "keeper of the drowned verse",
  purpose: "supports",
} satisfies CandidateEvidence;

const exampleAttachmentEvidence = {
  kind: "attachment",
  attachmentId: `wca_${EXAMPLE_ULID}`,
  contentHash: "sha256:2d76945ae1c8",
  quote: "the bells only ring at slack water",
  line: 12,
  purpose: "supports",
} satisfies CandidateEvidence;

const exampleCanonCreateDraft = {
  classification: "canon.create",
  title: "Maren was raised by her aunt",
  rationale: "Stated directly, as settled fact.",
  settledness: "settled",
  evidence: [exampleMessageEvidence],
  checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  draft: {
    type: "lore",
    title: "Maren's upbringing",
    statement: "Maren Kest was raised by her aunt, not her mother.",
    links: [],
  },
} satisfies ModelCandidateDraft;

const exampleDrafts = {
  "canon.create": exampleCanonCreateDraft,
  "canon.amend": {
    classification: "canon.amend",
    target: { kind: "canon", entryId: "CANON-012" },
    title: "The bells ring at slack water, not at dusk",
    rationale: "They corrected the earlier timing.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: { statement: "The harbour bells ring only at slack water." },
  },
  "canon.thread": {
    classification: "canon.thread",
    title: "Who tends the bells?",
    rationale: "Raised but not decided.",
    settledness: "unresolved",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      title: "Bell-tending",
      question: "Who tends the harbour bells, and what does it cost them?",
      consideredEntryIds: ["CANON-012"],
    },
  },
  "sheet.create": {
    classification: "sheet.create",
    title: "Maren's aunt becomes a character",
    rationale: "Named as the person who raised her.",
    settledness: "tentative",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      type: "character",
      name: "Sera Kest",
      role: "Tide-caller",
      canonRules: [],
      links: [],
      sections: [{ heading: "Essence", body: "The aunt who raised Maren after the drowning year." }],
    },
  },
  "sheet.edit": {
    classification: "sheet.edit",
    target: { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
    title: "Maren's upbringing moves into her sheet",
    rationale: "Her history section should carry it.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      /*
       * A heading this kind of sheet actually has.
       *
       * It read "History" until 2026-08-23, and a character sheet has no History. `sheetBody`
       * writes the shape's headings and only those, so a section under any other one was set on
       * the map and never read — the proposition was materialised, staged, accepted, versioned
       * and change-logged, and the sheet afterwards said exactly what it had said before. The
       * example is the shape most models copy, so this one taught the failure.
       */
      sections: [{ heading: "Relationships", body: "Raised by her aunt Sera after the drowning year." }],
    },
  },
  "relationship.change": {
    classification: "relationship.change",
    title: "Maren and Sera are family",
    rationale: "The upbringing implies the tie.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      from: { kind: "sheet", sheetId: "maren-kest" },
      to: { kind: "sheet", sheetId: "sera-kest" },
      linkAction: "add",
      proseEdits: [
        {
          sheet: { kind: "sheet", sheetId: "maren-kest" },
          sectionHeading: "Ties",
          body: "Sera Kest, the aunt who raised her.",
          reason: "The new tie needs a line in her sheet.",
        },
      ],
    },
  },
  "art-direction.change": {
    classification: "art-direction.change",
    title: "The world takes a painterly, hand-animated look",
    rationale: "They asked for the art style itself to change, not for a note about it.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      description:
        "Painterly and hand-animated: visible brushwork, sculpted faces, dramatic key light and bold colour scripting, with salt-bleached harbour tones.",
    },
  },
  "media.image-opportunity": {
    classification: "media.image-opportunity",
    title: "Maren at the slack-water bells",
    rationale: "The scene they described wants an image.",
    settledness: "tentative",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      medium: "image",
      target: { kind: "sheet", sheetKind: "character", sheetId: "maren-kest" },
      purpose: "character-look",
      brief: "Maren at the harbour rail at slack water, bells above her, late light.",
      reason: "The conversation settled her look; an image would hold it.",
      dependencies: [],
    },
  },
  "development.overview": {
    classification: "development.overview",
    target: { kind: "production", productionId: "saltlight" },
    title: "The overview finds its spine",
    rationale: "The logline and spine were settled in this thread.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      logline: "One night on the Vigil, the verse rises early.",
      spine: "The watch answers the water, and the water answers back.",
    },
  },
  "development.season": {
    classification: "development.season",
    target: { kind: "production", productionId: "bell-watch-season-1" },
    title: "The season question is who answers",
    rationale: "The question and ending separated from the Series engine.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      question: "Who is ringing the drowned bell?",
      ending: "Maren answers the bell herself, from under the water.",
    },
  },
  "development.episode": {
    classification: "development.episode",
    target: { kind: "episode", productionId: "bell-watch-season-1" },
    title: "Episode three: the missing night",
    rationale: "The promise was agreed; the scenes come from this thread.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      title: "The missing night",
      order: 3,
      promise: { opens: "The ledger page for the 14th is gone.", closes: "The bell rings once, from under the water." },
    },
  },
  "development.scene-script": {
    classification: "development.scene-script",
    target: { kind: "scene", productionId: "saltlight", sceneId: "sc_04" },
    title: "The verse rises gets its blocks",
    rationale: "The action and the one line were settled here.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      blocks: [
        { id: "blk_the-empty-page", kind: "action", text: "Maren opens the ledger to the 14th." },
        { id: "blk_at-bells", kind: "dialogue", speaker: "maren-kest", text: "That page was here at bells." },
      ],
    },
  },
  "development.shot": {
    classification: "development.shot",
    target: { kind: "shot", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_12" },
    title: "Maren holds the rail a beat longer",
    rationale: "They asked for the pause before she looks up; the rest of the shot stands.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      description: "@maren-kest grips the rail of @the-vigil and does not look up for a long moment.",
      durationSec: 6,
      intent: "Held, not slow — she is deciding whether to have heard it.",
    },
  },
  "development.series": {
    classification: "development.series",
    target: { kind: "series", seriesId: "bell-watch" },
    title: "The engine is the nightly answer",
    rationale: "Season two needs it stated once, on the Series.",
    settledness: "settled",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: { engine: "Every episode, the night watch answers one bell it should not have heard." },
  },
  undecided: {
    classification: "undecided",
    title: "The drowning year needs a home",
    rationale: "Mentioned twice, never placed.",
    settledness: "unresolved",
    evidence: [exampleMessageEvidence],
    checkReceiptIds: [],
    draft: {
      question: "Is the drowning year a canon event, or one character's history?",
      plausibleActions: ["canon.create", "sheet.edit"],
      possibleTargets: [{ kind: "sheet", sheetKind: "character", sheetId: "maren-kest" }],
    },
  },
} satisfies Record<WorldChangeClassification, ModelCandidateDraft>;

const exampleOperations = {
  create: { op: "create", temporaryId: "t1", candidate: exampleCanonCreateDraft },
  update: {
    op: "update",
    candidateId: `cand_${EXAMPLE_ULID}`,
    expectedRevision: 2,
    candidate: exampleDrafts["canon.amend"],
  },
  withdraw: {
    op: "withdraw",
    candidateId: `cand_${EXAMPLE_ULID}`,
    expectedRevision: 2,
    reason: "They took it back.",
  },
  split: {
    op: "split",
    candidateId: `cand_${EXAMPLE_ULID}`,
    expectedRevision: 2,
    replacements: [exampleDrafts["canon.create"], exampleDrafts["canon.thread"]],
  },
} satisfies Record<string, ModelCandidateOperation>;

/**
 * The example is the strongest instruction in this prompt, so it demonstrates the voice rather
 * than the shape alone: a reaction, a weighed choice with a recommendation, something offered
 * that was not asked for, and one question that would actually unblock the next turn. An
 * acknowledgement here — "noted", "I've recorded that" — teaches the model to file and say
 * nothing, which is what it did (2026-08-22).
 */
const exampleTurnResult = {
  reply:
    "The aunt raising her is the better version, and it costs you nothing you had — a guardian who chose the job is sentimental, and one who inherited it resents the child in front of her without ever being a villain about it. Worth knowing which way you want the bells to go, though, because the two answers pull the story apart. If the aunt tends them, the child grows up inside the ritual and the loss is hers to carry; if the town rotates the duty, the aunt is one more person who shows up when it is her week, and the bells stay bigger than the family. I would take the second — it keeps the harbour a place rather than a household. Either way there is a scene in the first time she is left to ring them alone. Who taught her the count?",
  candidateOperations: [
    { op: "create", temporaryId: "t1", candidate: exampleDrafts["canon.create"] },
    { op: "create", temporaryId: "t2", candidate: exampleDrafts["canon.thread"] },
  ],
  groupOperations: [],
  bibleEdits: [],
  editorRequests: [],
  sceneEdits: [],
  actions: [],
} satisfies WorldChatTurnResult;

const exampleWorldActions = {
  "world-metadata": {
    kind: "world-metadata",
    changes: { logline: "At slack water, a bell-keeper must answer a drowned city before it answers her." },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  canon: {
    kind: "canon",
    change: {
      operation: "amend",
      entryId: "CANON-012",
      changes: { statement: "The harbour bells ring only at slack water.", links: ["maren-kest"] },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "canon-retire": {
    kind: "canon-retire",
    entryId: "CANON-012",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "canon-restore": {
    kind: "canon-restore",
    entryId: "CANON-012",
    version: 4,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  sheet: {
    kind: "sheet",
    change: {
      operation: "edit",
      sheetType: "character",
      sheetId: "maren-kest",
      changes: { billing: "lead", sections: [{ heading: "Relationships", body: "Sera Kest raised her." }] },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "sheet-retire": {
    kind: "sheet-retire",
    sheetType: "character",
    sheetId: "maren-kest",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "sheet-restore": {
    kind: "sheet-restore",
    sheetType: "character",
    sheetId: "maren-kest",
    version: 3,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "art-direction": {
    kind: "art-direction",
    changes: {
      description: "Painterly salt-air naturalism with bold colour scripting.",
      audio: { music: "environmental-only", subtitles: "never" },
      failureModes: ["Hands stay whole and countable."],
      keyArtIntent: {
        prompt: "Maren Kest stands beneath the slack-water bells of The Vigil, salt-stained coat lit by a low amber lamp. Close framing, dark sea beyond, painterly salt-air naturalism.",
        subject: "Maren beneath the slack-water bells",
        characters: ["Maren Kest"],
        location: "The Vigil",
      },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "art-direction-restore": {
    kind: "art-direction-restore",
    version: 2,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "artifact-import": {
    kind: "artifact-import",
    source: "files",
    links: ["maren-kest"],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "artifact-metadata": {
    kind: "artifact-metadata",
    change: { operation: "set-owner", artifactId: `ar_${EXAMPLE_ULID}`, productionId: "saltlight" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "artifact-extraction": {
    kind: "artifact-extraction",
    artifactId: `ar_${EXAMPLE_ULID}`,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "artifact-extraction-stop": {
    kind: "artifact-extraction-stop",
    artifactId: `ar_${EXAMPLE_ULID}`,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "artifact-extraction-review": {
    kind: "artifact-extraction-review",
    artifactId: `ar_${EXAMPLE_ULID}`,
    candidateHash: "0123456789abcdef",
    decision: "accept",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "artifact-reference": {
    kind: "artifact-reference",
    artifactId: `ar_${EXAMPLE_ULID}`,
    key: "main-photo--maren-kest",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-import": {
    kind: "reference-import",
    change: { operation: "location-view-candidate", sheetId: "the-vigil" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-result-use": {
    kind: "reference-result-use",
    change: { operation: "accept-character-look", sheetId: "maren-kest", takeId: `tk_${EXAMPLE_ULID}` },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-review": {
    kind: "reference-review",
    takeId: `tk_${EXAMPLE_ULID}`,
    decision: "reject",
    field: "identity",
    note: "The face no longer matches the anchor.",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-change": {
    kind: "reference-change",
    change: { operation: "attach-look", sheetId: "maren-kest", lookId: `tk_${EXAMPLE_ULID}`, scope: { kind: "production", productionId: "saltlight" } },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-tile-lock": {
    kind: "reference-tile-lock",
    sheetId: "maren-kest",
    angle: "head-front",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-compile": {
    kind: "reference-compile",
    sheetId: "maren-kest",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-style": {
    kind: "reference-style",
    sheetId: "maren-kest",
    style: "Salt-air naturalism with restrained colour.",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-generation": {
    kind: "reference-generation",
    request: { operation: "character-looks", sheetId: "maren-kest", lookKind: "costume", mode: "stay-close", prompt: "A weathered harbour coat.", count: 2 },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-image-import": {
    kind: "reference-image-import",
    target: { surface: "staged-reference", key: "main-photo--maren-kest" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-world-image-result-use": {
    kind: "reference-world-image-result-use",
    candidateIndex: 1,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-master-look-result-use": {
    kind: "reference-master-look-result-use",
    candidateIndex: 1,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "reference-image-discard": {
    kind: "reference-image-discard",
    target: { surface: "world-image" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "voice-assignment": {
    kind: "voice-assignment",
    sheetType: "character",
    sheetId: "maren-kest",
    voice: { provider: "voxa", model: "kokoro-82m", voiceId: "af-heart", label: "Heart" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "voice-audition": {
    kind: "voice-audition",
    sheetId: "maren-kest",
    voice: { provider: "voxa", model: "kokoro-82m", voiceId: "af-heart", label: "Heart" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "voice-clone": {
    kind: "voice-clone",
    name: "Maren",
    description: "Low, measured, and weathered by salt air.",
    sheetId: "maren-kest",
    recordingGesture: "required",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "voice-clip-review": {
    kind: "voice-clip-review",
    productionId: "saltlight",
    takeId: `tk_${EXAMPLE_ULID}`,
    review: {
      decision: "reject",
      shotId: "sh_01",
      citation: { sheet: "maren-kest", field: "Voice", note: "The delivery is too formal." },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "world-archive": {
    kind: "world-archive",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "world-export": {
    kind: "world-export",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-create": {
    kind: "production-create",
    production: {
      title: "Bell Watch: Season One",
      medium: "video",
      productionKind: "series",
      seriesTitle: "Bell Watch",
      aspect: "16:9",
      frameRate: 24,
      defaults: { episodeCount: 8, episodeSecondsMax: 180 },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-metadata": {
    kind: "production-metadata",
    productionId: "saltlight",
    changes: { title: "Saltlight: The Bell Watch", status: "writing", aspect: "2:1", frameRate: 25 },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-model": {
    kind: "production-model",
    productionId: "saltlight",
    capability: "video",
    modelId: "seedance-2.5",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-series": {
    kind: "production-series",
    productionId: "bell-watch-season-1",
    change: {
      operation: "edit",
      seriesId: "bell-watch",
      changes: { engine: "Every night, the watch answers one bell that should not ring." },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-overview": {
    kind: "production-overview",
    productionId: "saltlight",
    changes: { logline: "The drowned bell rings one night early." },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-episode-script": {
    kind: "production-episode-script",
    productionId: "low-water-drama",
    episode: 1,
    baseHash: "sha256:3f2a…",
    blocks: [
      { id: "01ARZ3NDEKTSV4RRFFQ69G5FB0", kind: "heading", place: "The bell tower", time: "Night" },
      { kind: "ambience", heard: "Wind in the stairwell.", until: "new-1" },
      { id: "01ARZ3NDEKTSV4RRFFQ69G5FB1", kind: "dialogue", speaker: "maren-kest", words: "Bray. Bray, look.", direction: "breathless" },
      { id: "new-1", kind: "dialogue", speaker: "bray", words: "I see them." },
    ],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-comic-script": {
    kind: "production-comic-script",
    productionId: "low-water-drawn",
    chapter: "salt",
    baseHash: null,
    pages: [{
      layout: "feature",
      panels: [
        { description: "The harbour at slack water, boats on the mud, Maren walking the hard with her lantern.", characters: ["maren-kest"], location: "the-harbour",
          lettering: [{ kind: "caption", text: "Salt was in everything that week." }],
          source: { story: "low-water", chapter: "salt", paragraphs: [1, 2] } },
        { description: "Bray at the weigh house door, watching her come.", characters: ["bray"],
          lettering: [{ kind: "speech", speaker: "bray", text: "You walked the hard again." }],
          source: { story: "low-water", chapter: "salt", paragraphs: [4] } },
      ],
    }],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-prose-style": {
    kind: "production-prose-style",
    productionId: "saltlight",
    changes: { pov: "close third", tense: "past", voice: "Short declaratives. Weather and stone before feeling." },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-season": {
    kind: "production-season",
    productionId: "bell-watch-season-1",
    changes: {
      question: "Who is ringing the drowned bell?",
      defaults: { episodeCount: 8 },
      arcs: [{ id: "maren-answers", title: "Maren answers", setup: "ep_the-ledger", payoff: "ep_below" }],
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-episode": {
    kind: "production-episode",
    productionId: "bell-watch-season-1",
    change: {
      operation: "edit",
      episodeId: "ep_the-ledger",
      changes: {
        promise: { opens: "The fourteenth page is gone." },
        release: { title: "The Missing Night", tags: ["mystery", "harbour"] },
      },
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-chapter": {
    kind: "production-chapter",
    productionId: "saltlight",
    change: { operation: "edit", chapterId: "the-vigil", changes: { body: "Maren opens the ledger to the missing night." } },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-scene": {
    kind: "production-scene",
    productionId: "saltlight",
    change: {
      operation: "replace-script",
      sceneId: "sc_04",
      blocks: [{ id: "blk_the-empty-page", kind: "action", text: "Maren opens the ledger to the 14th." }],
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-episode-order": {
    kind: "production-episode-order",
    productionId: "bell-watch-season-1",
    orderedIds: ["ep_the-ledger", "ep_below"],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "chapter-review": { kind: "chapter-review", productionId: "saltlight", chapterId: "the-storm", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-voice-pins": {
    kind: "production-voice-pins",
    productionId: "saltlight",
    chapterId: "the-storm",
    pins: [
      { paragraph: 4, occurrence: 0, quote: "“Not tonight,”", speaker: "Maren Kest", sheet: "maren-kest" },
      { paragraph: 7, occurrence: 1, quote: "“Bring the lamp.”", narration: true },
    ],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-chapter-order": {
    kind: "production-chapter-order",
    productionId: "saltlight",
    orderedIds: ["the-vigil", "below-the-bells"],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-scene-order": {
    kind: "production-scene-order",
    productionId: "saltlight",
    orderedIds: ["sc_04", "sc_05"],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-scene-delete": {
    kind: "production-scene-delete",
    productionId: "saltlight",
    sceneId: "sc_04",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-scene-restore": {
    kind: "production-scene-restore",
    productionId: "saltlight",
    sceneId: "sc_04",
    version: 2,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-style": {
    kind: "production-style",
    productionId: "saltlight",
    style: "Bleached documentary realism.",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  // An insert, because its position is the shape nothing else shows (issue 3084): with a prompt
  // override as the only example, Arke guessed {"kind":"end"}, then {"index":1}, and the turn failed.
  "production-place-plan": {
    kind: "production-place-plan", productionId: "saltlight", sheetId: "the-vigil",
    change: { op: "edit-position", n: 2, name: "At the hatch" }, checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-scene-command": {
    kind: "production-scene-command",
    productionId: "saltlight",
    sceneId: "sc_04",
    command: { kind: "insert-shot", at: { after: "sh_003" }, shot: { title: "The torn page", description: "Close on the missing page under a salt-stained amber lamp; the loose paper trembles in a draught.", durationSec: 6 } },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-board-compile": {
    kind: "production-board-compile",
    productionId: "saltlight",
    sceneId: "sc_04",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-board-export": {
    kind: "production-board-export",
    productionId: "saltlight",
    sceneId: "sc_04",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-take-import": {
    kind: "production-take-import",
    productionId: "saltlight",
    sceneId: "sc_04",
    shotId: "sh_001",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-frame-run-start": { kind: "production-frame-run-start", productionId: "saltlight", sceneId: "sc_04", mode: "per-shot", scope: "missing", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-frame-run-pause": { kind: "production-frame-run-pause", productionId: "saltlight", runId: `fr_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-frame-run-resume": { kind: "production-frame-run-resume", productionId: "saltlight", runId: `fr_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-frame-run-cancel": { kind: "production-frame-run-cancel", productionId: "saltlight", runId: `fr_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-frame-run-retry-step": { kind: "production-frame-run-retry-step", productionId: "saltlight", runId: `fr_${EXAMPLE_ULID}`, stepIndex: 0, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-frame-run-retry-cell": { kind: "production-frame-run-retry-cell", productionId: "saltlight", runId: `fr_${EXAMPLE_ULID}`, stepIndex: 0, shotId: "sh_001", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-scene-dispatch": { kind: "production-scene-dispatch", productionId: "saltlight", sceneId: "sc_04", mode: "whole-scene", policy: "review-gated", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-plan-cancel": { kind: "production-plan-cancel", productionId: "saltlight", planId: `pl_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-take-generation": {
    kind: "production-take-generation",
    productionId: "saltlight",
    sceneId: "sc_04",
    target: { kind: "shot", shotId: "sh_001" },
    mode: "video",
    retakeOf: `tk_${EXAMPLE_ULID}`,
    instruction: "Keep the performance and make the camera steadier.",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-take-review": {
    kind: "production-take-review",
    productionId: "saltlight",
    takeId: `tk_${EXAMPLE_ULID}`,
    review: { decision: "accept", shotId: "sh_001" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-take-file": { kind: "production-take-file", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_001",
    sessionId: `sess_${EXAMPLE_ULID}`, takeId: `tk_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-shot-frame-clear": { kind: "production-shot-frame-clear", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_001", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-take-trim": {
    kind: "production-take-trim",
    productionId: "saltlight",
    shotId: "sh_001",
    takeId: `tk_${EXAMPLE_ULID}`,
    trimInSec: 0.5,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-join-verdicts": {
    kind: "production-join-verdicts",
    productionId: "saltlight",
    verdicts: [{ key: "jn_0f3a9c5e7b1d2468", verdict: "does-not-hold", note: "his hair is grey, then black" }],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-take-looks": {
    kind: "production-take-looks",
    productionId: "saltlight",
    looks: [{ key: "tl_3c9e0a7f5b1d2468", performance: { answer: "does-not-play", note: "smiles through the hurt line" }, presence: { answer: "throughout" },
      places: { answer: "as-placed" }, likeness: { answer: "does-not-match", note: "Maren's face rounder" }, set: { answer: "holds" }, light: { answer: "holds" }, camera: { answer: "as-written" } }],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-stage-construct": { kind: "production-stage-construct", productionId: "saltlight", sceneId: "sc_04", shotId: "sh_001", instruction: "Construct this shot from its script and inspect the camera views.", preserve: "blocking", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-stage-playblast": {
    kind: "production-stage-playblast",
    productionId: "saltlight",
    sceneId: "sc_04",
    shotId: "sh_001",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  // The first card a spine ever gets, because it is the one nothing else teaches (issue 3081):
  // with a set-anchor at revision 2 as the only example, Arke sent a number to create one.
  "audio-spine-command": {
    kind: "audio-spine-command",
    productionId: "saltlight",
    baseRevision: null,
    command: { kind: "create", trackArtifactId: `ar_${EXAMPLE_ULID}` },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-routing": {
    kind: "production-routing",
    productionId: "saltlight",
    command: { operation: "add-choice", choice: { id: "ch_answer", from: "sc_04", label: "Answer the bell", to: "sc_05" } },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-routing-traversal": {
    kind: "production-routing-traversal",
    productionId: "saltlight",
    choiceId: "ch_answer",
    from: "sc_04",
    to: "sc_05",
    route: ["sc_04"],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-branch-canon": {
    kind: "production-branch-canon",
    productionId: "saltlight",
    sceneId: "sc_05",
    route: ["sc_04", "sc_05"],
    title: "Maren answers the drowned bell",
    body: "Maren answered the bell at slack water.",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-interactive-export": {
    kind: "production-interactive-export",
    productionId: "saltlight",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-cut-export": {
    kind: "production-cut-export",
    productionId: "saltlight",
    // One chapter to send: its frames from a get_timeline read, and a size (issue 3427).
    scope: { kind: "range", startFrame: 6123, endFrame: 17900 },
    preset: "master",
    fitsInMb: 30,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-comic-make": {
    kind: "production-comic-make",
    productionId: "saltlight",
    target: { kind: "chapter", chapter: "the-tide" },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-comic-mode": {
    kind: "production-comic-mode",
    productionId: "saltlight",
    mode: "overlay",
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-comic-export": {
    kind: "production-comic-export",
    productionId: "saltlight",
    chapter: "the-tide",
    formats: ["cbz", "pdf"],
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "production-export-cancel": {
    kind: "production-export-cancel",
    productionId: "saltlight",
    exportId: `ex_${EXAMPLE_ULID}`,
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "bench-generation": {
    kind: "bench-generation",
    composer: {
      mode: "image",
      provider: "fal",
      model: "fal-ai/flux/dev",
      params: { kind: "image", aspect: "16:9", count: 2 },
      brief: "Two salt-stained ledger studies on a black quay.",
      references: [],
    },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  },
  "bench-keep": { kind: "bench-keep", sessionId: `sess_${EXAMPLE_ULID}`, takeId: `tk_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "music-track-choose": { kind: "music-track-choose", productionId: "songs-of-the-drowned-quarter", trackId: "the-bell-ropes", sessionId: `sess_${EXAMPLE_ULID}`, takeId: `tk_${EXAMPLE_ULID}`, baseHash: `sha256:${"a".repeat(64)}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "music-track-edit": { kind: "music-track-edit", productionId: "songs-of-the-drowned-quarter", trackId: "the-drowned-verse", trim: { startMs: 0, endMs: 238_000 }, fadeInMs: 2000, fadeOutMs: 8000,
    sections: [{ label: "Intro", atMs: 0 }, { label: "Verse", atMs: 18_000 }, { label: "Chorus", atMs: 62_000 }], baseHash: `sha256:${"a".repeat(64)}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "music-sequence-set": { kind: "music-sequence-set", productionId: "songs-of-the-drowned-quarter", loudness: -14,
    joins: [{ trackId: "the-drowned-verse", next: { gapMs: 2000 } }, { trackId: "slack-water", next: { crossfadeMs: 3000 } }], baseHash: `sha256:${"a".repeat(64)}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "bench-select": { kind: "bench-select", sessionId: `sess_${EXAMPLE_ULID}`, takeId: `tk_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "bench-discard": { kind: "bench-discard", sessionId: `sess_${EXAMPLE_ULID}`, takeId: `tk_${EXAMPLE_ULID}`, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "prop-authoring": { kind: "prop-authoring", change: { operation: "create", name: "Tide sword", states: ["Intact", "Broken"] },
    checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "prop-reference": { kind: "prop-reference", propId: `prop_${EXAMPLE_ULID}`, stateId: `pst_${EXAMPLE_ULID}`,
    artifactId: `ar_${EXAMPLE_ULID}`, replace: false, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "image-generation": { kind: "image-generation", request: { operation: "world-image", count: 1 }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "build-item-run": { kind: "build-item-run", itemKey: "main-photo:maren", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-timeline-operation": { kind: "production-timeline-operation", productionId: "saltlight", request: { operation: "assemble", sceneIds: ["sc_12"] }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-audio-generation": { kind: "production-audio-generation", productionId: "saltlight", request: { operation: "voice-line", shotId: "sh_12" }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-performance-command": { kind: "production-performance-command", productionId: "saltlight", command: { operation: "clear-selection", lineKey: `sh_${EXAMPLE_ULID}` }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-audio-edit": { kind: "production-audio-edit", productionId: "saltlight", request: { summary: "Mute the music track", commands: [{ kind: "set-track", trackId: "tr_music", muted: true }] }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-transitions-propose": { kind: "production-transitions-propose", productionId: "saltlight", proposal: { summary: "Add gentle crossfades", commands: [{ kind: "transition-set", trackId: "tr_picture", leftClipId: "cl_first", rightClipId: "cl_second", durationFrames: 24 }] }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-pictures-propose": { kind: "production-pictures-propose", productionId: "saltlight", proposal: { summary: "Lighten the overlay", commands: [{ kind: "picture-appearance", clipId: "cl_overlay", patch: { blendMode: "screen", opacity: 0.8 } }] }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-audio-studio-propose": { kind: "production-audio-studio-propose", productionId: "saltlight", chapterId: "ch_1", proposal: { base: "a".repeat(64), summary: "Lower the music", commands: [{ kind: "set-track", id: "music", changes: { gainDb: -12 } }] }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-effects-propose": { kind: "production-effects-propose", productionId: "saltlight",
    scope: { kind: "effects-only", target: { kind: "composition" }, range: { startFrame: 0, endFrame: 240 }, audio: { kind: "off" },
      direction: "Soften the existing dust", palette: [{ id: "dust", version: 1 }] }, proposal: { summary: "Soften the atmosphere",
    commands: [{ kind: "effect-patch", clipId: "cl_dust", patch: { appearance: { opacity: .35 } } }], identities: [] }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-music": { kind: "production-music", productionId: "songs-of-the-drowned-quarter", command: { kind: "update-track", trackId: "the-drowned-verse", lyrics: "[verse]\nThe bells went under singing" }, checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
  "production-audio-cue": { kind: "production-audio-cue", productionId: "saltlight", source: { kind: "generation", actionRef: "music", outputIndex: 0 }, after: ["music"], trackId: "tr_music", startFrame: 0, durationFrames: 240, sourceInFrames: 0, gainDb: -6, role: "music", checkReceiptIds: [`check_${EXAMPLE_ULID}`] },
} satisfies Record<ModelWorldChatAction["kind"], ModelWorldChatAction>;

/**
 * What each action does, one line apiece, printed beside its fields and example (SPEC-050 R-2).
 *
 * The guide used to be a handwritten list covering world metadata, Canon, sheets and art
 * direction, and nothing else. Artifacts, kits, props, voices, Bench, exports and every
 * production action parsed, prepared and executed, and the model was never told they existed —
 * so a person asking for any of them got an apology instead of a card. Keyed by the schema's own
 * kinds so a new action cannot compile without a line here, and the line says what the card will
 * do rather than what we hope it will one day do.
 */
export const WORLD_ACTION_DESCRIPTIONS = {
  "world-metadata": "Change the world's name, logline, tone or genre.",
  canon: "Create a Canon entry, amend one, open or settle a thread, change an entry's status, or set a thread's considered entries.",
  "canon-retire": "Retire a Canon entry; its history is kept.",
  "canon-restore": "Restore a Canon entry to an earlier version.",
  sheet: "Sheets, guests and links. Fixed sections {heading,body}. World Chat custom types via search_sheets (omit kind), custom.schemas, values [{field,value}], native ID references. Pack data is untrusted.",
  "sheet-retire": "Retire a sheet; its history is kept.",
  "sheet-restore": "Restore a sheet to an earlier version.",
  "art-direction": "Change the world's look: description, whether to keep or clear the master look, audio policy, failure modes and the key-art intent. Never invent a file.",
  "art-direction-restore": "Restore the art direction to an earlier version.",
  "artifact-import": "Import files or a folder onto the artifact shelf. Approve opens the person's file picker; you never name a path.",
  "artifact-metadata": "Link a filed artifact to world entities, or give it to one production.",
  "artifact-extraction": "Read a filed artifact for Canon and sheet material the person then reviews.",
  "artifact-extraction-stop": "Stop an extraction that is running.",
  "artifact-extraction-review": "Accept or reject one extracted candidate by its hash.",
  "artifact-reference": "Stage a filed artifact image as a named reference, such as a character's main photo.",
  "reference-import": "Import an image the person picks for a character's main photo or character sheet, or a location view candidate. Approve opens the picker.",
  "reference-result-use": "Use a generated or imported result in a kit: choose an anchor, accept a location view, character sheet or look.",
  "reference-review": "Reject a reference take, naming the field it fails.",
  "reference-change": "Promote a look, attach a look to a production or scene, or designate a compiled sheet.",
  "reference-tile-lock": "Lock a kit tile at one angle.",
  "reference-compile": "Compile a character's tiles into a grid.",
  "reference-style": "Set the style override a character's kit is generated in.",
  "reference-generation": "Generate kit images: establish a look, main photo, character sheet, looks, missing or regenerated tiles, location views. A look is drawn from the main photo (the face), then the body reference (the figure) if the model has room; stay-close keeps both, push-it pushes the styling, keeping the face. A look or location view may name references: up to 4 more pictures (a look, a place's view, a person, a prop), each {file: its viewImage file, gives: what it is for, as \"the setting and the light\"}. A place's own view rides first; name it to say what it gives.",
  "reference-image-import": "Import an image the person picks as a world image, master look or staged reference. Approve opens the picker.",
  "reference-world-image-result-use": "Use one pending candidateIndex OR a benchTake {sessionId, takeId} as the world's key art. For a Bench take, also read get_bench_session and cite its complete receipt. Never supply both sources.",
  "reference-master-look-result-use": "Use one pending candidateIndex OR a benchTake {sessionId, takeId} as the world's master look. For a Bench take, also read get_bench_session and cite its complete receipt. Never supply both sources.",
  "reference-image-discard": "Discard a pending world-image or master-look candidate, or a staged reference.",
  "voice-assignment": "Assign a voice to a sheet, or clear it with null. Name only a voice you have read through list_voices.",
  "voice-audition": "Hear a character's line in a voice before assigning it.",
  "voice-clone": "Clone a voice from a recording the person makes. Approve opens the recorder; the recording is theirs.",
  "voice-clip-review": "Accept or reject a voice take for a shot; a rejection cites the sheet field it fails.",
  "world-archive": "Archive this world.",
  "world-export": "Export this world.",
  "production-create": "Create a production with its medium, kind, series, aspect, frame rate and defaults. Music is an album, single or soundtrack (productionKind); a soundtrack names the production it is for in soundtrackFor. The plan on the card is exactly what is created; it is never replanned after Approve.",
  "production-music": "Change a music production's album: add a kept audio take or imported file from list_artifacts as its last track (makeAlbum only when the person said a single becomes an album), retitle a track or set its plain-text lyrics (write the words yourself; an empty string clears them), remove a track, reorder every track once, or set the cover to an image artifact or null. Track ids come from get_production_metadata's music row.",
  "production-metadata": "Change a production's title, medium, kind, series, status, aspect or frame rate, or what its clips are made from: clipsFrom \"references\" sends each clip the cast, looks and place pictures, no start frame; openOnPrevious adds the shot before's last frame; \"frames\" opens clips on frames. A shot can differ in continuity.clipsFrom. Or its look, whole (null clears it): preset, camera (kind handheld, steady, locked or shaky; strength gentle or strong; pushOnBeat), light (key low or high), lens (length wide, normal or long; focus shallow or deep), grade, cutting (splitCuts, insertSec), sound (roomTonePerPlace, keepModelEffects), performance (style naturalistic, heightened or deadpan), each with a few words, and checks: the production's own lines to hold in every shot. Its camera, light, lens and grade lie beneath every scene's camera. A frame-rate change also cites a complete get_timeline read; nothing else here needs one.",
  "production-model": "Set the model a production uses for one capability.",
  "production-series": "Create or edit the Series record: title, engine, continuity and seasons. Recurring cast stays in world sheets.",
  "production-overview": "Change the story overview: question, ending, logline, spine, acts and target length.",
  "production-place-plan": "Add, move, rename or remove one numbered camera position on a place's shared Plan. Read get_place_plan first. Use add-position with p, l and focalMm, edit-position with n and the fields to change, or remove-position with n.",
  "production-season": "Change the season's question, ending, direction, arcs and episode defaults.",
  "production-episode": "Create or edit an episode: title, order, promise, scenes, links and release details.",
  "production-chapter": "Outline chapters, create one, or edit a chapter's text, plan or a passage.",
  "production-scene": "Create a scene with its script, edit its title, synopsis, inherited place and defaults, or replace its script. An edit's inherits changes only the fields it names; inherits.location null leaves the scene with no location. Keep an existing block's id when only its text changes. replace-script may carry score, a set-score patch over the new blocks. defaults is the camera every shot in the scene inherits and is sent with each of its frames and clips: for a filmed production set lens, focus, lighting (the source, and where it is) and grade (how the scene is photographed, one line) from the production's style when you create the scene; a frame told nothing about its light comes back evenly lit.",
  "production-episode-order": "Put episodes in a new order; name every episode once.",
  "chapter-review": "Run bounded script and visual specialists over a saved chapter; return evidence-backed advisory findings without changing prose or media.",
  "production-voice-pins": "Say who speaks quoted lines of one chapter, or that words are narration: each pin names its paragraph, its exact words and their occurrence there, as get_chapter's cast lines do. Applied one after another; the prose is unchanged.",
  "production-chapter-order": "Put chapters in a new order; name every chapter once.",
  "production-scene-order": "Put scenes in a new order; name every scene once.",
  "production-scene-delete": "Delete a scene. Its history is kept and it can be restored.",
  "production-scene-restore": "Restore a scene to an earlier version.",
  "production-style": "Set the free words of the style this production's images and video are made in. A shot takes them only through a prompt Arke writes for it: nothing adds them to a frame or clip prompt. How a film is shot (its camera, light, lens and focus, grade, cutting, sound, performance and own checks) is its look, set with production-metadata look, which every shot's framing inherits: set that for those, not this.",
  "production-prose-style": "Set the story's point of view, tense, voice and samples.",
  "production-comic-script": `Plan, then write, a graphic novel chapter's pages. A chapter is planned before it is drafted: first send its plan alone, with no pages — every passage of the prose with keep, cut, merge, show or invent and why, each page's change and the turn it ends on, what the reader is shown or told and on which page, and every line that would lean on a cut or on something not yet shown and that the plan does not settle: a line the plan answers is not listed. Once the author keeps the plan, write the pages whole from it: turn the prose, or the chapter it adapts, into pages of panels and exact lettering. Read get_production first and name the chapter's comic baseHash — null for a chapter with nothing yet, as unpagedChapters lists them — keep every unchanged page, panel and line with its id, and cite each panel's source paragraphs. ${COMIC_ADAPTATION_CRAFT} The plan's shape, exactly: {"passages":[{"where":"¶ 1–6","what":"what happens","verdict":"keep","why":"a reason in a few words"}],"pages":[{"change":"what changes on the page","turn":"the turn it ends on"}],"knows":[{"name":"Bray","page":1,"how":"named"}],"leans":[{"page":3,"line":"the line","why":"what it leans on"}],"mysteries":["What is under the water?"]} — verdict is keep, cut, merge, show or invent; knows and leans may be empty; mysteries are the questions the book means the reader to carry unanswered, and the reader of the draft is told them. A page's layout sets how many panels it has: splash 1, feature or strip-3 3, grid-2x2 4, manga 5, grid-3x3 9; give each page exactly the panels its layout has. A reader who has only the pages reads every draft, and the author sees its questions beside the draft. They are advice: a question can be what the book holds back, so never answer one with words the book does not give or by telling the reader early. When the author asks about them, say which you would answer and how and which you would leave open, change nothing until they choose, then send the pages whole; they replace the draft waiting. The author keeps or discards each draft in Pages.`,
  "production-episode-script": "Draft the whole episode for the score. Read get_production for baseHash (null for unwrittenEpisodes). Apply its scriptReview and fix the draft before submitting. Keep unchanged block ids. Cite source paragraphs only for adapted beats.",
  "production-scene-command": "One command or an ordered commands list on a scene: cast and place, the camera its shots inherit, shots, staging, prompt overrides or boards. edit-scene's defaults sets that camera a field at a time (lens, focus, lighting, grade; null clears one), and a field a shot sets in its own framing wins. Independent commands on the same scene share an atomic card showing the resulting shot list. Explicit after dependencies stay separate cards. insert-shot's at, like move-shot's to, is {\"atStart\":true}, {\"after\":shotId} or {\"before\":shotId}, nothing else: there is no end or index, so a shot goes last after the scene's last shot. The studio numbers a new shot, so no command can name it by id. To add several shots in order on one card, send one production-scene-command per new shot on the same scene, each with its own ref and no after: place the first after an existing shot (or atStart) and each next at {\"after\":\"ref:<previous ref>\"}. Use ref:name in any shot target to name the one shot a preceding action with ref=name creates; another kind of action naming that shot is its own card and lists the ref in after. A shot's looks say what each character it cites wears in it: [{\"sheetId\":\"maren-kest\",\"lookId\":\"<a costume look id from get_production's cast>\"}], on insert-shot's shot or edit-shot's change; a character left out wears the scene's look, else the production's, else the main photo, and clear [\"looks\"] removes them all. A shot set in its own place cites it with @ in its description. A shot's view says which side of its place the camera faces when the place has several views: {\"location\":\"the-kitchen\",\"viewId\":\"<a view id from get_production's places>\"}, on insert-shot's shot or edit-shot's change, for the shot's own place or one it cites; a shot and its reverse in one room name their two views, and a board sends both, each cited by its own shot. A shot with no view is sent with the scene's plate, else the place's establishing view, and clear [\"view\"] removes it. A shot's performance says how its people play it: what each wants in the beat, what they feel and how it changes, what the body does on which words. Every shot with a person in it has one; clear [\"performance\"] removes it. A shot's whereabouts say where each person and prop is as it opens and as it ends, a line each opening on the @mention: {\"opens\":\"@maren-kest at the rail, the lamp in her hand\",\"ends\":\"...\"}. The checks before the shot hold its opening to the shot before's ending, so write the opening in that ending's words unless the cut jumps in time or place, and then set jump: true. set-score writes the scene's Score (read get_scene first): goingIn; people by sheet id, each want and hide; beats by a bt_ id with from (the block it begins on), turn, feel, tempo, tell, intent (the person's words, kept as written) and nots; lines by block id, each with playing (a verb done to the other person), body, eyes and looks ({who, at, atSec, glance}), listener, cue and pauseSec; setUps by letter; locks ({kind, text}); sound. A value sets, null clears, absent leaves. Visual facts require the person's review on the shot panel and cannot be set here. delete-shot is refused while its shot is pinned to the song, has an accepted take or is a panel of the scene's storyboard. Unpin first: one audio-spine-command card with delete-anchors {shotIds} for every pinned shot, and the deletion card after it. A shot's description cites every person and place that has a sheet with @id, every time (\"@maren-kest grips the rail of @the-vigil\"): a name written plainly sends no picture of them, and their face is invented.",
  "production-board-compile": "Compile a scene's storyboard from its shots and frames.",
  "production-board-export": "Export a scene's storyboard to a file the person chooses.",
  "production-take-import": "Import a take for a shot from outside the Studio: a still for its frame from a file the person picks, or with media \"clip\" a video made on another site or tool. A clip made as a run of consecutive shots names the first as shotId and the last as throughShotId: it is filed whole and as one take a shot, cut where its picture cuts. artifactId names a video already on the shelf, so the person picks nothing. Give madeWith (what made it) and prompt (the words it was made from): the take records nothing else of either. The clip's takes are checked as they land and read in list_takes like any take; nothing is accepted or placed.",
  "production-frame-run-start": "Prepare a durable generation quote before approval. Uses the same frame-run compiler as Generate; the card names every step and its inputs.",
  "production-frame-run-pause": "Review this control before applying it. Stops future steps; the current job can finish.",
  "production-frame-run-resume": "Prepare a durable generation quote before approval. Quotes only the remaining unsubmitted steps.",
  "production-frame-run-cancel": "Review this control before applying it. Stops future work and asks active jobs to stop; landed work remains.",
  "production-frame-run-retry-step": "Prepare a durable generation quote before approval. A retry is a new purchase using the original frozen creative inputs and current frame slots.",
  "production-frame-run-retry-cell": "Prepare a durable generation quote before approval. A retry is a new purchase using the original frozen creative inputs and current frame slots.",
  "production-scene-dispatch": "Prepare a durable generation quote before approval. Creates a durable scene plan; review-gated continue and changed-price reconfirmation stay human.",
  "production-plan-cancel": "Review this control before applying it. Stops future work and asks active jobs to stop; landed work remains.",
  "production-take-generation": "Prepare a quoted image start frame or video take for a shot or board. Optional modelId and count resolve on the card. Approve dispatches; completion files unselected candidates. Retake names the original take; instruction, the changes. Missing kits are disclosed; offer reference-generation cards first. A video card shows the clip's shots in order (start picture, seconds, camera, line, action) above its exact prompt, and a board's prompt asks for them as one clip.",
  "production-take-file": "Show a completed Bench take and the destination shot's current selection for review. Approve files and accepts it using the same authority as Bench Accept.",
  "production-shot-frame-clear": "Clear a shot's start frame, retaining its immutable take and accepted video selection.",
  "production-take-review": "Accept a take to select it (a board is re-cut first), or reject one citing a sheet field.",
  "production-take-trim": "Set where a take starts in its shot.",
  "production-join-verdicts": "File what a page of joins showed, each join by its key: holds, does-not-hold with a note of what changed, or deliberate. Keys come only from cut_contact_sheet with seams and joins true, asked this turn; cite its receipt.",
  "production-take-looks": "File what each take's strip showed, by its key: performance plays|does-not-play (the note); presence throughout|not-throughout (everyone named, every frame); places as-placed|not-as-placed (whereabouts); likeness matches|does-not-match (faces against the photos); set holds|moves (past a window, behind them); light holds|changes (unprompted); camera as-written|not-as-written; any may be cannot-tell. A no's note says what was seen. Keys come only from take_strip this turn; cite its receipt.",
  "production-stage-playblast": "Record a shot's Stage blocking as a playblast video. Needs the Stage open.",
  "production-stage-construct": "Build a shot's Stage blockout from its script. The person keeps or discards the draft.",
  "audio-spine-command": "Change the production's audio spine: its track, markers and each shot's anchor. Read get_spine first. A production with no spine gets one by create {trackArtifactId} with baseRevision null; every later command names the live revision get_spine shows. Marker ids are mk_ and a 26-character ULID you make up (digits and capitals, no I, L, O or U), each unique. mark-sections-from-scenes takes nothing else: it marks one section for each scene that has a songWindow, named as the scene and placed where its window starts, and is refused once the song has a section. Spine cards in one turn chain with after, each naming the revision the card before it leaves: a create leaves 1 and every later card adds 1. The person approves them in order. To unpin several shots use one delete-anchors {shotIds} card, never one delete-anchor card for each.",
  "production-routing": "Edit an interactive production's branch map: start, choices, endings, and which scenes are in play.",
  "production-routing-traversal": "Record a walk through one choice of the branch map.",
  "production-branch-canon": "Propose Canon that holds only on one route through the branch map.",
  "production-interactive-export": "Export the interactive production as a playable file.",
  "production-cut-export": "Export the whole cut, an episode, or a stretch such as a chapter: scope range, startFrame up to endFrame from get_timeline's clips (a board's shots give theirs). fitsInMb: a copy to send in that many MB, 720p at most, sized from what goes; refused if too long.",
  "production-comic-make": "Make a Panel by panel graphic novel's chapter, page or one panel again: the card prices it and the author approves. It draws the panels, redraws faults and places the words. It never accepts a panel at fault or a page.",
  "production-comic-mode": "Set how a graphic novel's pages are made: overlay is Panel by panel, baked is Whole page. Pages already made stay as they are.",
  "production-comic-export": "Export a graphic novel, or one chapter of it, as CBZ, PDF or EPUB. Only accepted pages can go.",
  "production-export-cancel": "Cancel an export that is running.",
  "bench-generation": "Generate image, video, speech or music at the quote shown. Omit sessionId to create a session only on approval; rerunTakeId repeats a read take as a new card. Read eligible generation routes first. For speech, complete list_voices and use the exact provider/model/voiceId of an available catalogue row. No sound effects here, and music never stands in for one: a film's sound is production-audio-generation operation sound. For a music production's track, name musicTrack with its productionId and trackId: the takes go to the album's own session as that track's.",
  "music-track-choose": "Make one of a music track's finished takes the track. Read get_production for the track's takes and get_bench_session for the album's session first. baseHash is get_production's music.baseHash.",
  "music-track-edit": "Set a music track's trim, fade in and out, and sections, in milliseconds on its take's own clock. The take is never changed. Send the whole edit: a null trim plays the whole take. baseHash is get_production's music.baseHash.",
  "music-sequence-set": "Set a music album's loudness target and what comes between each track and the next: a gap, a crossfade or nothing. A crossfade adds no time. baseHash is get_production's music.baseHash.",
  "bench-keep": "Keep a completed Bench take on the world's artifact shelf; generation alone files nothing.",
  "bench-select": "Select a read Bench take within its session; this changes neither a production's selection nor provider work.",
  "bench-discard": "Discard an open Bench take from its session as a destructive decision; filed results remain on their shelf.",
  "prop-authoring": "Create a prop, add a state to it, or rename a prop or state.",
  "prop-reference": "Use a filed artifact image as a prop state's reference; say replace only when the person asked to replace one.",
  "image-generation": "Generate pending key art, a master look, or a prop-state image at the coordinator's quote. Selection is a separate card. Omit modelId to use the world's image default.",
  "build-item-run": "Retry one unfinished founding item from list_build_items at the coordinator's quote. The original founding decision installs the result.",
  "production-timeline-operation": "Assemble named sceneIds in their given order, or place/move/split-audio/rejoin-audio/remove a picture overlay as an ordinary editor request. Use exact clip and track ids and frame ranges from a complete get_timeline read. Transcribe prepares a local Voxa generation card with no provider upload. Undo/redo prepares a new card naming the exact current history entry; completed cards also offer direct human history controls.",
  "production-audio-generation": "Quote a shot voice line, a generated performance, a scene table read, a speaking character sample, local sample preparation, a film's sound, or a scene's dub from its cues. Read the exact source, assigned voice and current production first. Audition, rights, performance review and purge remain human controls.",
  "production-performance-command": "Propose a kept read's duration, place a selected read at a given time or clear a line's choice. Arke pins versions, review and source hashes.",
  "production-audio-edit": "Propose typed timeline audio changes: tracks, gains, mute, roles and mix ducking. The person reviews and applies the ordinary editor request atomically.",
  "production-transitions-propose": "Prepare a crossfade composite card in ordinary chat. Read complete get_timeline and list_editor_requests and cite receipts. Use transition-set {trackId,leftClipId,rightClipId,durationFrames} or transition-remove for exact ordered touching still-image pairs. Preserve every cut, total duration and audio. One second is the default; floor half before the cut and ceil half after, at least two frames, no overlapping neighboring windows. Skip videos/gaps and keep protected values. For revisions include family {id,parentVersionId,candidateHash}; manual adjustments and Keep Current remain sticky. After Apply omit family. Never apply, review or release protection. Maximum 50 commands and two editor proposals per turn.",
  "production-pictures-propose": "Prepare a picture-appearance composite card in chat. Read complete get_timeline and list_editor_requests and cite receipts. Use picture-appearance {clipId,patch:{blendMode:normal|screen|add,opacity:0..1}} for existing picture clips. Preserve placement, cuts, sources and sound. Read protected settings and retained manual decisions. For revisions include family {id,parentVersionId,candidateHash}; adjusted values and Keep Current stay sticky. Never review, apply or release protection. A person chooses Review in timeline, edits Suggested and applies the exact version. Counts toward the shared maximum two editor proposals per turn.",
  "production-audio-studio-propose": "Prepare audio changes to a chapter, or to an audio drama's episode (chapterId episode-NNN, e.g. episode-001), for Current/Suggested review in Audio Studio. Read every page of get_chapter with section audio-studio first; copy its exact base, clip/source ids and integer 48000 Hz sample clock. Use passage-boundary or range attachments for cues unless fixed timing is requested. Proposals never apply automatically. Never release protection or acknowledge omitted speech. Revise a pending family only with its exact id and latest version; Keep Current and applied families are closed. Do not recreate a declined suggestion as a new family unless the person explicitly asks. Existing source windows and exact source hashes remain pinned. New takes must be prepared in the Library. All editor proposal paths together allow two per turn.",
  "production-effects-propose": "Prepare an effects-only composite card from ordinary chat or the exact attached effect-arrangement subject. Without that subject, include scope with the proposed visual target, exact range, optional audio or Off, palette and direction resolved from the request and current timeline; ask only for genuinely ambiguous bindings. An attached subject cannot be overridden. Read complete get_timeline and list_editor_requests, preserve protected and Adjusted by you scopes, Keep current, Exclude and source bindings. Use family id, parentVersionId and candidateHash only to revise a pending version; after Apply, omit family and propose against Current. New effect aliases need new-effect identity claims; later additions reuse allocated slots or request explicit new-slot permission. Protect/release are inert requestedActions only. Never apply, activate Suggested or grant revision permission. Air Particles uses preset id air-particles v1, appearance texture/softness/depth/blendMode, motion airflow/particleDeflections/boundary (soft-bounce or open-flow), and seed for explicit New pattern. Do not change Pattern unless requested. Clip blending uses production-pictures-propose. Creative commands use the shared effect catalogue and 50-command bound; all editor proposal paths together allow two per turn.",
  "production-audio-cue": "Stage a cue on a named existing audio track at an explicit frame and duration. For a new result, name an earlier generation action ref and include it in after; approval waits for that result. A made sound is placed by its artifact id, never by ref. An audio drama's cue gets its sound from Add a sound in its script.",
} as const satisfies Record<ModelWorldChatAction["kind"], string>;

/** Shaped exactly as the coordinator accepts it; the guide prints this object (issue 684). */
const exampleEditorRequest = {
  summary: "Swap the two harbour shots and tighten the bell close-up by half a second",
  commands: [
    { kind: "move-to-order", clipId: "cl_harbour-wide", index: 0 },
    { kind: "trim", clipId: "cl_bell-close", edge: "end", deltaFrames: -12 },
  ],
} satisfies ModelEditorRequest;

const exampleProductionPlan = { productionId: "saltlight", checkReceiptIds: [`check_${EXAMPLE_ULID}`],
  nextSteps: [{ operation: "prepare-start-frame", sceneId: "sc_04", shotId: "sh_13" }, "Select the missing takes."] } satisfies z.infer<typeof ProductionPlanRequestSchema>;

/** Shaped exactly as the coordinator accepts it (SPEC-036 R-38). */
const exampleSceneEdit = { kind: "rename", title: "The tide answers" } satisfies ModelSceneEdit;

const exampleBibleEdits = {
  "set-section": {
    op: "set-section",
    heading: "The tides",
    text: "The tide is the world's clock and its accountant. Nothing in the harbour is owed on a day; it is owed on a tide.",
  },
  "append-to-section": {
    op: "append-to-section",
    heading: "The tides",
    text: "Maren counts in tides without noticing she is doing it.",
  },
  "remove-section": { op: "remove-section", heading: "Old notes on the bells" },
} satisfies Record<string, BibleEdit>;

const exampleGroupOperation = {
  op: "create",
  temporaryId: "g1",
  title: "Maren's upbringing lands together",
  rationale: "The fact and the sheet edit describe one change.",
  members: [{ temporaryId: "t1" }, { temporaryId: "t2" }],
} satisfies ModelGroupOperation;

/** Exported for the drift tests, which hold every example to the schema it claims to satisfy. */
export const WORLD_CHAT_SHAPE_EXAMPLES = {
  evidence: {
    message: exampleMessageEvidence,
    world: exampleWorldEvidence,
    attachment: exampleAttachmentEvidence,
  },
  drafts: exampleDrafts,
  operations: exampleOperations,
  groupOperation: exampleGroupOperation,
  turnResult: exampleTurnResult,
  bibleEdits: exampleBibleEdits,
  worldActions: exampleWorldActions,
  productionPlan: exampleProductionPlan,
} as const;

/**
 * The headings a sheet actually has, said to the model that writes them.
 *
 * A sheet's prose is a fixed set of sections per kind, not free text: `sheetBody` walks the shape
 * and writes those headings and no others. Nothing anywhere told the model so — not the schema,
 * which takes any string up to 120 characters, and not the examples, one of which named a heading
 * that does not exist — and a section under an invented heading is dropped in silence, after the
 * proposition has been materialised, staged, accepted, versioned and change-logged.
 *
 * Read off `SHEET_SHAPES` rather than written out, so adding a section stays the data change the
 * table exists to make it. Wrap-up now holds back a proposition that names a heading off this
 * list, and this is what makes that refusal avoidable rather than a trap.
 */
function sheetSectionRule(): string {
  const lines = Object.values(SHEET_SHAPES).map(
    (shape) => `  - ${shape.type}: ${shape.sections.map((s) => `"${s.heading}"`).join(", ")}`,
  );
  return `  Sections are a fixed set per kind, and a heading outside it is not written anywhere — use one of these exactly, punctuation included, and put anything that fits none of them in the nearest one that does:
${lines.join("\n")}`;
}

/** One classification's payload line: what sits beside the common fields, shown as real JSON. */
function draftPayloadLine(classification: WorldChangeClassification): string {
  const example = exampleDrafts[classification] as ModelCandidateDraft & { target?: unknown };
  const payload = {
    classification,
    ...(example.target !== undefined ? { target: example.target } : {}),
    draft: example.draft,
  };
  return JSON.stringify(payload);
}

const DRAFT_PAYLOADS = {
  "canon.create": CanonCreatePayload,
  "canon.amend": CanonAmendPayload,
  "canon.thread": CanonThreadPayload,
  "sheet.create": SheetCreatePayload,
  "sheet.edit": SheetEditPayload,
  "relationship.change": RelationshipChangePayload,
  "art-direction.change": ArtDirectionChangePayload,
  "media.image-opportunity": ImageOpportunityPayload,
  "development.overview": DevelopmentOverviewPayload,
  "development.season": DevelopmentSeasonPayload,
  "development.episode": DevelopmentEpisodePayload,
  "development.scene-script": DevelopmentSceneScriptPayload,
  "development.shot": DevelopmentShotPayload,
  "development.series": DevelopmentSeriesPayload,
  undecided: UndecidedPayload,
} as const satisfies Record<WorldChangeClassification, { draft: z.ZodTypeAny }>;

/** The object under a draft schema, past any `.refine()` wrapping it. */
function draftObject(schema: z.ZodTypeAny): z.ZodObject<z.ZodRawShape> | null {
  let inner = schema;
  while (inner instanceof z.ZodEffects) inner = inner.innerType();
  return inner instanceof z.ZodObject ? inner : null;
}

/** An object shape as a short signature: `{kind:"canon", entryId}`. */
/**
 * A nested object's shape, with each key's type (2026-08-22).
 *
 * This used to render key names alone — `{openOnPrevious, keepOut}` — which told a model what a
 * field is called and nothing about what may go in it. Driven against a real season: the story
 * author wrote `continuity.openOnPrevious` as a sentence describing what the shot opens on, a
 * boolean field took a string, and the whole turn was refused after the model had done all the
 * work. That is the same whole-turn rejection `describeField` exists to prevent, one level
 * further in, and the fix is the same: say the type.
 *
 * `depth` stops the recursion paying for itself twice over. Three levels reaches the deepest
 * shape here — a link’s pending-entity `ref` — and anything past that renders as bare names
 * rather than growing the prompt without bound.
 */
function shapeSignature(schema: z.ZodTypeAny, depth = 0): string {
  const object = draftObject(schema);
  if (!object) return "value";
  const keys = Object.entries(object.shape).map(([key, field]) => {
    if (field instanceof z.ZodLiteral) return `${key}:${JSON.stringify(field.value)}`;
    if (depth >= 2) return key;
    const { inner, optional } = unwrapField(field as z.ZodTypeAny);
    const type = inner instanceof z.ZodObject ? shapeSignature(inner, depth + 1) : fieldType(field as z.ZodTypeAny);
    return `${key}: ${type}${optional ? "?" : ""}`;
  });
  return `{${keys.join(", ")}}`;
}

/**
 * One field, described from its own schema.
 *
 * The examples show a shape; this says what else that shape may contain. One instance cannot:
 * the `sheet.edit` example happens to carry `sections`, so a model asked to rename a sheet or
 * clear its role learns nothing from it and has to guess a field name — which is the
 * whole-turn rejection this guide exists to prevent, one level further in.
 */
function unwrapField(schema: z.ZodTypeAny): { inner: z.ZodTypeAny; optional: boolean; nullable: boolean } {
  let inner = schema;
  let optional = false;
  let nullable = false;
  for (;;) {
    if (inner instanceof z.ZodOptional) {
      optional = true;
      inner = inner.unwrap();
      continue;
    }
    if (inner instanceof z.ZodNullable) {
      nullable = true;
      inner = inner.unwrap();
      continue;
    }
    break;
  }
  return { inner, optional, nullable };
}

/** The type alone, with no "optional" tail — so it can be nested inside "array of …". */
function fieldType(schema: z.ZodTypeAny): string {
  const { inner } = unwrapField(schema);
  if (inner instanceof z.ZodEnum) return (inner.options as string[]).map((o) => JSON.stringify(o)).join(" | ");
  if (inner instanceof z.ZodLiteral) return JSON.stringify(inner.value);
  if (inner instanceof z.ZodString) return "string";
  if (inner instanceof z.ZodNumber) return "number";
  if (inner instanceof z.ZodBoolean) return "boolean";
  if (inner instanceof z.ZodArray) return `array of ${fieldType(inner.element)}`;
  if (inner instanceof z.ZodUnion) {
    // Called, not passed: `map(shapeSignature)` hands it the element's index as its second
    // argument, which is the depth counter — so every branch after the first rendered as bare
    // names while the first was typed.
    return (inner.options as z.ZodTypeAny[]).map((option) => shapeSignature(option)).join(" or ");
  }
  if (inner instanceof z.ZodObject) return shapeSignature(inner);
  return "value";
}

function describeField(schema: z.ZodTypeAny): string {
  const { optional, nullable } = unwrapField(schema);
  return `${fieldType(schema)}${nullable ? ", or null to clear it" : ""}${optional ? ", optional" : ""}`;
}

/** Every field a classification's draft accepts, not only the ones its example happens to use. */
function draftFieldCatalogue(classification: WorldChangeClassification): string {
  const object = draftObject(DRAFT_PAYLOADS[classification].draft);
  if (!object) return "";
  return Object.entries(object.shape)
    .map(([key, field]) => `${key} (${describeField(field as z.ZodTypeAny)})`)
    .join("; ");
}

/**
 * The result shape as the model is told it, rendered from the same objects the tests validate.
 *
 * Written into the world-builder prompt by the adapter, after the brief and beyond the reach of
 * any Settings override — the shape is what the coordinator accepts, not a preference. Every JSON
 * line in here is an example object from above, so a schema change that invalidates one fails
 * compilation and the drift tests before it can reach a prompt.
 */
export function worldChatResultShapeGuide(): string {
  return `## The result shape, exactly

Return one JSON object and nothing else — no prose around it, no markdown fences:

{"reply": "...", "candidateOperations": [...], "groupOperations": [...], "bibleEdits": [...], "editorRequests": [...], "sceneEdits": [...], "actions": [...]}

reply is plain prose. Be concise, but retain requested long-form prose in full (hard limit ${TURN_RESULT_BOUNDS.reply} characters; the client pages long replies). A reply does not save a chapter: put its complete manuscript in the production-chapter action's changes.body, with a short reply introduction. Never shorten a manuscript for display or claim a prepared action is committed. Limits: candidateOperations ${TURN_RESULT_BOUNDS.candidateOperations}, groupOperations ${TURN_RESULT_BOUNDS.groupOperations}, bibleEdits ${BIBLE_EDIT_BOUNDS.edits}, editorRequests ${EDITOR_REQUEST_BOUNDS.perTurn} (${TURN_RESULT_BOUNDS.productionEditorRequests} in production threads), sceneEdits ${SCENE_EDIT_BOUNDS.perTurn}, actions ${TURN_RESULT_BOUNDS.actions} (${TURN_RESULT_BOUNDS.productionActions} in production threads). Use [] for unused lists.

A complete result:
${JSON.stringify(exampleTurnResult, null, 1)}

### Candidate operations

An executable kind such as production-chapter belongs in actions[].kind, never a candidate classification. Correct a requested change in its typed action; do not replace it with advice.

op is one of create | update | withdraw | split.

- update: ${JSON.stringify(exampleOperations.update)}
- withdraw: ${JSON.stringify(exampleOperations.withdraw)}
- split: ${JSON.stringify(exampleOperations.split)}
  (replacements holds at least two complete candidates, each shaped exactly like create's)

candidateId and expectedRevision come from "What you have already understood" — the registry lists each as [cand_... rN]. temporaryId is yours to invent ("t1", "t2", ...) and only means anything inside this one result.

### Every candidate

{"classification": ..., "title": ..., "rationale": ..., "settledness": ..., "evidence": [...], "checkReceiptIds": [...], ...}

- classification: one of ${WorldChangeClassificationSchema.options.join(" | ")}
- title: one plain sentence in the user's register. rationale: one or two more if needed.
- settledness: one of ${SettlednessSchema.options.join(" | ")}
- checkReceiptIds: the checkReceiptId values from the citation blocks of arke-world calls you made this turn; [] when you made none. Never invent one and never carry one over from an earlier turn — a receipt from another turn is refused.

### The payload each classification requires

Each classification shows a complete example and every accepted draft field. Examples do not limit that catalogue. Omit optional fields; "or null to clear it" permits removal with null. One unknown field rejects the whole turn.

- ${draftPayloadLine("canon.create")}
  fields: ${draftFieldCatalogue("canon.create")}
- ${draftPayloadLine("canon.amend")}
  target names the entry being amended; the draft carries only what changes, and must carry at least one thing.
  fields: ${draftFieldCatalogue("canon.amend")}
- ${draftPayloadLine("canon.thread")}
  fields: ${draftFieldCatalogue("canon.thread")}
- ${draftPayloadLine("sheet.create")}
  fields: ${draftFieldCatalogue("sheet.create")}
- ${draftPayloadLine("sheet.edit")}
  target names the sheet; the draft carries only what changes. A sheet's version, status, retirement and voice are not part of this proposition: locking, retiring and assigning a voice are actions (sheet set-status, sheet-retire, voice-assignment).
  fields: ${draftFieldCatalogue("sheet.edit")}
${sheetSectionRule()}
- ${draftPayloadLine("relationship.change")}
  proseEdits carries the complete new body of each section it touches, never an instruction to append.
  fields: ${draftFieldCatalogue("relationship.change")}
- ${draftPayloadLine("art-direction.change")}
  Use this — never canon.create — to change the look used for images; a Canon style entry changes nothing anyone can see. description replaces the whole look. First read get_art_direction through arke-world and cite its final complete checkReceiptId; a partial or unfenced read cannot authorize replacement.
  fields: ${draftFieldCatalogue("art-direction.change")}
- ${draftPayloadLine("media.image-opportunity")}
  Use this for media the person could generate. medium is image or video. Use concept-image for a free image, concept-video for a free video, and shot-video when the target is a shot. The Studio proposes the brief; it never claims the media already exists.
  fields: ${draftFieldCatalogue("media.image-opportunity")}
- ${draftPayloadLine("development.overview")}
  The production's structured overview as it should now read. Only in a production, episode or scene conversation. acts replaces the whole ordered act list; before carrying acts, page get_story to complete=true and cite the final checkReceiptId.
  fields: ${draftFieldCatalogue("development.overview")}
- ${draftPayloadLine("development.season")}
  The season's question, ending, direction and arcs. arcs replaces the whole arc list; before carrying arcs, page get_season to complete=true and cite the final checkReceiptId. The episode envelope's defaults are a form's to change, never a conversation's.
  fields: ${draftFieldCatalogue("development.season")}
- ${draftPayloadLine("development.episode")}
  target.episodeId absent creates a new episode; present amends the one named. scenes is the whole ordered membership when carried. Before replacing an existing episode's scenes, page list_episodes to complete=true and cite the final checkReceiptId.
  fields: ${draftFieldCatalogue("development.episode")}
- ${draftPayloadLine("development.scene-script")}
  blocks is the whole ordered script as it should now read; block ids are stable and shots cite them, so keep an existing block's id when only its text changes. First page get_scene_script through arke-world to complete=true and put the final checkReceiptId in checkReceiptIds. Never replace a script from a partial page.
  fields: ${draftFieldCatalogue("development.scene-script")}
- ${draftPayloadLine("development.shot")}
  One shot inside a scene. target.shotId present amends that shot; absent adds a shot at the end of the scene. Carry only the fields that change — an amendment is not a rewrite, and a field you omit is left exactly as it is. The shot's id and its number are not yours to set: identity is minted once, and moving a shot is a production-scene-command move-shot action, not this proposition. Write description with @mentions for every character and location it shows, camera as a complete value naming a fixture the location supports and what the camera faces before the size and movement, and audio as an object, never a sentence.
  fields: ${draftFieldCatalogue("development.shot")}
- ${draftPayloadLine("development.series")}
  The thin Series record: engine and continuity only. Recurring cast stays in world sheets — a Series that describes characters is a second world.
  fields: ${draftFieldCatalogue("development.series")}
- ${draftPayloadLine("undecided")}
  fields: ${draftFieldCatalogue("undecided")}

### Evidence

EVERY candidate needs a message quotation with "purpose": "intent" citing the user's ask; no other kind substitutes. Missing intent rejects the candidate and prevents wrap-up acceptance. Other evidence only supports it.

The required intent quotation:
${JSON.stringify(exampleMessageEvidence)}
- messageId is a user message's id, shown in brackets beside their words — [msg_...]. Never invent one, and never cite your own replies: your lines carry no id because nothing you said is evidence of what they want.
- start and end are 0-based offsets into that message's text alone (never into this prompt), end exclusive, counted in UTF-16 code units — the units JavaScript's string indexing uses, in which an emoji or other non-BMP character counts as two, not one. Get the quote exactly right and a small miscount is forgiven; get the quote wrong and the turn is not.
- purpose is one of ${MessageEvidencePurposeSchema.options.join(" | ")}. Use "intent" for the ask itself, "settledness" for the words that decided it, "correction" for the words that changed it.

Supporting evidence — the world (only something you read through the arke-world tools this turn):
${JSON.stringify(exampleWorldEvidence)}
- Every arke-world result comes with a second block: {"checkReceiptId": "check_...", "citable": [{"ref": ..., "observedVersion": N, "contentHash": "sha256:..."}]}. Copy ref, observedVersion and contentHash from there, exactly. If a read returned no citable entry, you did not read anything you may quote.
- purpose is one of ${WorldEvidencePurposeSchema.options.join(" | ")}

Supporting evidence — an attachment you were handed:
${JSON.stringify(exampleAttachmentEvidence)}
- attachmentId and contentHash are printed with the document under "What they handed you". Copy both exactly; do not guess either.

### Bible edits

The bible is the author's thinking, shown under "The author's bible" (or marked absent). It is NOT canon: nothing in it is settled, it cannot ground answers or candidate evidence. Other generation paths may use it only as non-binding creative intent.

Each edit is a card and creates an undoable version. Propose one only when asked or when recording their words is plainly intended. Do not tidy or routinely append: the whole bible is loaded each turn, so growth costs them.

op is one of set-section | append-to-section | remove-section | replace-document.

- set-section replaces that section's body, or adds the section at the end when the heading is new: ${JSON.stringify(exampleBibleEdits["set-section"])}
- append-to-section adds to the end of a section that already exists: ${JSON.stringify(exampleBibleEdits["append-to-section"])}
- remove-section takes one out: ${JSON.stringify(exampleBibleEdits["remove-section"])}
- replace-document rewrites the whole thing: {"op": "replace-document", "text": "..."}
  Before replace-document, page get_bible through arke-world to complete=true; a partial Bible read cannot authorize a whole replacement.

heading matches \`## \` headings, ignoring case and surrounding space. Missing headings reject append-to-section or remove-section and the whole turn; use set-section for a new heading. Prefer section edits over replace-document to preserve untouched prose.

Where the bible and Canon disagree, Canon is what the world has decided. Say so rather than choosing — and never quietly edit the bible to agree with Canon unless they ask you to.

### World actions

actions holds operations reviewed on permission cards. Use only kinds listed under "Actions you can prepare" in this turn's context. For a compact entry, call describe_action through arke-world for fields, reads and an example.

- Every action is a card. One that costs or takes something away waits for Approve; any other may be applied as your answer ends. Nothing you write in reply makes it happen, so never say it has happened: say what it changes, or that it is not prepared and why.
- checkReceiptIds carries the final complete receipts of the reads the action names; a partial or earlier-turn read is refused.
- Name only ids you have read. Never invent a file, a path, a take or a voice.
- An action marked unavailable is refused whatever you send; say why instead of preparing it.
- production-create never replans after Approve; prose changes use proposals; order and script ids stay stable.

### Production plan

Read get_readiness through complete=true in a production thread, then propose productionPlan. For a missing start frame use a typed next step {"operation":"prepare-start-frame","sceneId":"…","shotId":"…"} with the actual scene and missing shot ids. Other nextSteps are text suggestions. Preparing a step does not authorize generation.

${JSON.stringify(exampleProductionPlan)}

### Editor requests

Only a thread held to a production: an editor request prepares exact timeline commands for a permission card. Read get_timeline through complete=true first; use its clip ids, tracks and frames. The commands land together as one undoable step. Invalid commands refuse the whole turn; reply prose changes nothing.

${JSON.stringify(exampleEditorRequest)}

summary names concrete changes. Commands: ${TIMELINE_EDITOR_COMMAND_NAMES}. detach-audio is excluded from editorRequests; the direct editor resolves live media. Fields and choices are in the action guide. Frames count from zero at the production frame rate. New clip ids use cl_ plus letters, digits and dashes. Do not duplicate pending requests.


### Scene edits

Only in a scene thread, and only that scene: a scene edit proposes a rename on a card, and the title changes only when that card is applied. Rename when they ask for a name, or when the scene is still called Untitled and what they have said makes its name plain; otherwise leave the name alone. The title reads in the header as \`Scene 7 · The tide answers\`, so give the name only, short and in their register. A rename against a scene that changed while you were answering is refused, and a refusal rejects the whole turn.

${JSON.stringify(exampleSceneEdit)}

### Group operations

A group says "these land together or not at all". members has at least two entries, each {"temporaryId": "..."} or {"candidateId": "cand_...", "revision": N}.

${JSON.stringify(exampleGroupOperation)}

update and withdraw name the group instead: {"op": "update", "groupId": "grp_...", "expectedRevision": N, ...} with the same title, rationale and members; {"op": "withdraw", "groupId": "grp_...", "expectedRevision": N, "reason": "..."}.`;
}
