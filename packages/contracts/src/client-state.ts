import { ProductionSpendProjectionSchema } from "./production-spend.js";
import { AudiobookActivitySchema } from "./audiobook-activity.js";
import { EMPTY_GUIDE_RECORD, GuideRecordSchema } from "./world-guide.js";
import { valueSchema } from "./value-schema.js";
import { AudioDramaRecordSchema, EpisodeScriptSchema, EpisodeTakesSchema } from "./audio-drama.js";
import { ScreenAdaptationRecordSchema } from "./screen-adaptation.js";
import { ComicPageRecordSchema, ComicScriptSchema, ComicSettingsSchema } from "./graphic-novel.js";
import { MusicRecordSchema } from "./music.js";
import { DesignedVoiceSchema } from "./designed-voice.js";
import { StageReviewSchema } from "./human-decision.js";
import { AdapterLibraryStateSchema } from "./adapters.js";
import { BorrowedImageOriginSchema } from "./take.js";
import { TakeDialogueFeedbackSchema } from "./take-feedback.js";
import { FindingReviewSchema } from "./return-picture.js";
import { ReturnSyncReviewSchema } from "./return-sync.js";
import { TakeChecksRecordSchema } from "./take-checks.js";
import { PerformanceWordCheckSchema } from "./performance-words.js";
import { JoinKeySchema, JoinVerdictRecordSchema } from "./join-verdicts.js";
import { TakeLookKeySchema, TakeLookRecordSchema } from "./take-looks.js";
import { RehearsalSessionSchema } from "./rehearsal.js";
import { PerformanceBibleStateSchema } from "./performance-bible.js";
import { PerformanceRecordSchema, PerformanceReviewStateSchema, emptyPerformanceReviewState } from "./performance.js";
import { AnimaticApprovalSchema } from "./animatic-approval.js";
import { FinalSceneReviewSchema } from "./final-scene.js";
import { z } from "zod";
import { EffectAnalysisProjectionSchema } from "./editor-effect-analysis.js";
import { ImageInspectionSettingsSchema } from "./world-chat-images.js";
import { ModelResidencySchema } from "./local-ai.js";
import { ProductionNarrativeSchema } from "./production-narrative.js";
import { AudiobookBookSchema } from "./audiobook.js";
import { HarnessStatusSchema } from "./harness.js";
import { ModelInfoSchema } from "./adapter.js";
import { OnboardingStatusSchema } from "./onboarding.js";
import { HarnessModelStatusSchema } from "./harness-models.js";
import { ProductionSpineSchema } from "./spine.js";
import { TakeMediaInfoRecordSchema } from "./media.js";
import { ProposalIdSchema, TakeIdSchema } from "./ids.js";
import { CutFileSchema } from "./cut.js";
import { TimelineStateSchema } from "./timeline.js";
import { EditorRequestSchema } from "./editor-request.js";
import { EffectProposalFamilyViewSchema } from "./editor-effect-proposal.js";
import { TransitionProposalFamilySchema } from "./editor-transition-proposal.js";
import { PictureProposalFamilySchema } from "./editor-picture-proposal.js";
import { WorldChatSummarySchema, WorldChatWorkspaceSchema } from "./world-chat.js";
import { ArtifactSidecarSchema } from "./artifact.js";
import { BenchPresetSchema, BenchSessionSummarySchema, BenchWorkspaceSchema } from "./bench.js";
import { ArtDirectionRecordSchema, ResolvedArtDirectionSchema } from "./art-direction.js";
import { EMPTY_BIBLE, WorldBibleSchema } from "./bible.js";
import { ChangeRecordSchema } from "./change.js";
import { ComfyUiStatusSchema } from "./comfyui.js";
import { OllamaRuntimeStatusSchema } from "./ollama.js";
import { AceMusicRuntimeStatusSchema } from "./cut-music.js";
import { StorageHealthSnapshotSchema } from "./storage-health.js";
import { SystemResourcesSchema } from "./system-resources.js";
import { ExtensionCatalogueSchema } from "./extensions.js";
import { RecoveryHistorySnapshotSchema } from "./recovery-incidents.js";
import { RecoveryPolicySnapshotSchema } from "./recovery-settings.js";
import { LocalSamplingSettingsSchema } from "./local-sampling.js";
import { FoundingBuildStateSchema } from "./founding-build.js";
import { FrameRunStateSchema } from "./frame-run.js";
import { HealthStatusSchema, WorldOpenPhaseSchema } from "./events.js";
import { AccountStateSchema, SIGNED_OUT } from "./account.js";
import { GenesisIdSchema, IsoDateTimeSchema, SlugSchema, UlidSchema } from "./ids.js";
import { JobSummarySchema } from "./job-summary.js";
import { LedgerEntrySchema, QueueStatusSchema } from "./job.js";
import { ModelManifestSchema } from "./manifest.js";
import {
  ProposalSchema,
  RipplePreviewSchema,
  proposalDecisionOf,
  type ProposalConversationState,
  type ProposalDecision,
} from "./proposal.js";
import { ProviderStatusSchema, ProviderToolStatusSchema } from "./provider.js";
import {
  LocalRuntimeStatusSchema,
  AppearanceSettingsSchema,
  ActivitySeenSchema,
  BackgroundNotificationPreferenceSchema,
  NOTHING_SEEN,
  ManifestDriftSchema,
  RoutingDefaultsSchema,
  ModelAvailabilitySchema,
  RoutingFaultSchema,
  SpendStatusSchema,
  NarratorSettingsSchema,
  ProviderPlansSchema,
  PAID_PLANS,
} from "./settings.js";
import { SetupStatusSchema } from "./setup.js";
import { VendorAuthStatusSchema, vendorAuthUnavailable } from "./vendor-auth.js";
import { ReferenceKitSchema } from "./reference.js";
import { PropSchema } from "./prop.js";
import { PlacePlanSchema } from "./place-plan.js";
import { RoutingSchema, TraversalEvidenceSchema } from "./routing.js";
import { SelectionsSchema } from "./scene.js";
import { SceneRecordSchema } from "./scene-flow.js";
import { EpisodeIdSchema, SceneIdSchema } from "./ids.js";
import { HistoricalReviewDecisionSchema as ReviewDecisionSchema, TakeSchema } from "./take.js";
import { ClonedVoiceSchema, VoiceRuntimeStatusSchema } from "./voice.js";
import { IDLE_UPDATE_STATE, UpdateStateSchema } from "./update.js";
import { sheetDir } from "./sheet-shapes.js";
import {
  CanonEntrySchema,
  ChapterSummarySchema,
  EpisodeSchema,
  ProductionSchema,
  ProseStyleSchema,
  StoryProgressSchema,
  SeasonSchema,
  SeriesSchema,
  SheetSchema,
  StoryOverviewSchema,
  WorldMetaSchema,
  type SheetKind,
} from "./world.js";

/**
 * The read model the client renders (SPEC-001 §2.6). One snapshot shape; events fold into it.
 * View state (which tab, which panel) never lives here — this is world and app state only.
 */

export const ComponentHealthSchema = z
  .object({
    status: HealthStatusSchema,
    reason: z.string().optional(),
  })
  .strict();
export type ComponentHealth = z.infer<typeof ComponentHealthSchema>;

export const AppHealthSchema = z
  .object({
    coordinator: ComponentHealthSchema,
    harness: ComponentHealthSchema,
    voice: ComponentHealthSchema,
  })
  .strict();
export type AppHealth = z.infer<typeof AppHealthSchema>;

/** What the world picker lists without loading the full bundle. */
export const WorldSummarySchema = z
  .object({
    worldId: UlidSchema,
    slug: SlugSchema,
    name: z.string().min(1),
    logline: z.string().optional(),
    counts: z
      .object({
        characters: z.number().int().min(0),
        locations: z.number().int().min(0),
        factions: z.number().int().min(0),
        canonEntries: z.number().int().min(0),
        productions: z.number().int().min(0),
      })
      .strict(),
    /**
     * Needs-you counts for a CLOSED world (SPEC-014 R-7, D4): computed when the world last
     * passed through, labelled as-of that time, never presented as current. The open world's
     * items are precise and come from its bundle instead.
     */
    attention: z
      .object({
        unreviewedTakes: z.number().int().min(0),
        /** Unattended open proposals as of this snapshot; the field name remains wire-compatible. */
        openProposals: z.number().int().min(0),
        asOf: IsoDateTimeSchema,
      })
      .strict()
      .optional(),
    /**
     * The world's accepted key art, world-relative, or null when it has none.
     *
     * The picker renders closed worlds, so it has no bundle to ask — which is why every card
     * used to point at the literal string `world-art.png` and show a placeholder for any world
     * that had chosen something else. Carried here so the card can show what was actually set.
     */
    keyArt: z.string().nullable().default(null),
    updated: IsoDateTimeSchema,
  })
  .strict();
export type WorldSummary = z.infer<typeof WorldSummarySchema>;

/** A production with everything its screens render. */
export const ProductionBundleSchema = valueSchema(z
  .object({
    rehearsals: z.array(RehearsalSessionSchema).default([]),
    rehearsalHashes: z.record(z.string(), z.string()).optional(),
    performances: z.array(PerformanceRecordSchema).default([]),
    animaticApprovals: z.array(AnimaticApprovalSchema).optional(),
    finalSceneReviews: z.array(FinalSceneReviewSchema).optional(),
    performanceWordChecks: z.array(PerformanceWordCheckSchema).optional(),
    findingReviews: z.array(FindingReviewSchema).optional(),
    returnSyncReviews: z.array(ReturnSyncReviewSchema).optional(),
    performanceReview: PerformanceReviewStateSchema.default(emptyPerformanceReviewState),
    meta: ProductionSchema,
    story: StoryOverviewSchema.nullable(),
    narrative: ProductionNarrativeSchema.nullable().optional(),
    /** audio-drama.json — an audio drama's plan and source (SPEC-057 R-7), or null. */
    audioDrama: AudioDramaRecordSchema.nullable().optional(),
    adaptation: ScreenAdaptationRecordSchema.optional(),
    /** music.json — a music production's cover, loudness and tracks (SPEC-060 R-4), or null. */
    music: MusicRecordSchema.nullable().optional(),
    /**
     * An audio drama's episode scripts (SPEC-057 R-11, R-83), whole, as a scene's script is: the
     * score renders from these. `hash` is the file's, the base its next save is fenced on.
     */
    episodeScripts: z.array(z.object({ file: z.string().min(1), hash: z.string().min(1), script: EpisodeScriptSchema }).strict()).optional(),
    /** Each episode's takes (SPEC-057 R-29): the kept take and any waiting, by script block. */
    episodeTakes: z.array(EpisodeTakesSchema).optional(),
    /** comic.json — a graphic novel's reading, page shape and checks (SPEC-064 R-12), or null. */
    comic: ComicSettingsSchema.nullable().optional(),
    /** Each chapter's comic script (SPEC-064 R-10), with the hash its next save is fenced on. */
    comicScripts: z.array(z.object({ chapter: z.string().min(1), hash: z.string().min(1), script: ComicScriptSchema }).strict()).optional(),
    /** Each page's takes and what the author chose (SPEC-064 R-26), by page id. */
    comicPages: z.array(z.object({ page: z.string().min(1), hash: z.string().min(1), record: ComicPageRecordSchema }).strict()).optional(),
    /**
     * prose-style.json — the style the book is written in, or null when none (turn 128).
     * Optional rather than defaulted so a bundle from before it existed still types as one.
     */
    proseStyle: ProseStyleSchema.nullable().optional(),
    progress: z.union([StoryProgressSchema, z.object({ unreadable: z.literal(true) }).strict()]).optional(),
    /** `.audiobook/book.json` — the book's reading, narrator or cast (turn 146, SPEC-047 R-11); absent means the narrator's. */
    audiobook: AudiobookBookSchema.optional(),
    /** season.json — the season beside its production, or null when none (SPEC-023 R-10). */
    season: SeasonSchema.nullable().default(null),
    /** routing.json — Interactive video's one graph authority, or null (epic #401, brief §2). */
    routing: RoutingSchema.nullable().default(null),
    /** Derived from the durable preview journal; export findings use these same rows. */
    routingTraversals: z.array(TraversalEvidenceSchema).optional(),
    /** story.md — freeform treatment / script prose, per format (§2.2). */
    treatment: z.string().nullable(),
    chapters: z.array(ChapterSummarySchema),
    /**
     * Scene records as the R-1 union (SPEC-029 §3.3 step 3): a graph scene crosses the wire
     * with its `flow`, and order is derived where it is read — `linearizeSceneFlow` /
     * `orderedShots` — never carried as a second authority beside it.
     */
    scenes: z.array(SceneRecordSchema),
    /**
     * Scene id → the actual on-disk file stem (issue #387). Captured at scan so no consumer
     * ever reconstructs a path from number and slug — the stem is the address the save, board,
     * override, and dispatch commands use, and a file named off-pattern stays reachable.
     * Defaulted: a read path, and bundles from before it existed must still parse.
     */
    sceneFiles: z.record(SceneIdSchema, z.string().min(1)).default({}),
    /** Episodes in explicit order (SPEC-023 R-12); empty for non-episodic productions. */
    episodes: z.array(EpisodeSchema).default([]),
    /** Episode id → on-disk file stem, captured at scan like sceneFiles. */
    episodeFiles: z.record(EpisodeIdSchema, z.string().min(1)).default({}),
    takes: z.array(TakeSchema),
    reviews: z.array(ReviewDecisionSchema),
    feedback: z.array(TakeDialogueFeedbackSchema).optional(),
    selections: SelectionsSchema,
    /** `spine.json`, or null for every production that is not cut to a track (#253). */
    spine: ProductionSpineSchema.nullable().default(null),
    /** `cut.json` — dialogue/score/ambience placement, which the spine does not own. */
    cut: CutFileSchema.default({ audio: [], overlays: [] }),
    /** `timeline.json`, absent until the first editable Picture command (SPEC-037). */
    timeline: TimelineStateSchema.optional(),
    /** `editor-requests.json` — Arke's staged edits and their compact audit (SPEC-039 R-35, R-36). */
    editorRequests: z.array(EditorRequestSchema).default([]),
    effectFamilies: z.array(EffectProposalFamilyViewSchema).optional(),
    transitionFamilies: z.array(TransitionProposalFamilySchema).optional(),
    pictureFamilies: z.array(PictureProposalFamilySchema).optional(),
    editorRequestState: z.discriminatedUnion("status", [z.object({ status: z.literal("absent") }).strict(),
      z.object({ status: z.literal("ready") }).strict(), z.object({ status: z.literal("invalid"), message: z.string().max(500) }).strict()]).optional(),
    /**
     * Measured media per take, read from the sidecars beside them (#253). Carried on the bundle
     * rather than on `TakeSchema` so the client and the pure cut helpers can see a duration
     * without anything having rewritten an immutable take to put it there.
     */
    takeMediaInfo: z.record(TakeIdSchema, TakeMediaInfoRecordSchema).default({}),
    /**
     * Each take's newest checks (design turn 287, after a take), read from `take-checks.jsonl`.
     * Keyed by take, as the media facts are; `currentTakeChecks` says whether they are of the
     * media the take has now. Optional, as `feedback` is: a production nobody has checked a take
     * of carries none.
     */
    takeChecks: z.record(TakeIdSchema, TakeChecksRecordSchema).optional(),
    /**
     * Each join's newest verdict (issue 3451), read from `join-verdicts.jsonl` and keyed by the
     * join's key; `currentJoinVerdict` finds the one for a join as the cut has it now. Optional,
     * as the checks are: a production nobody has looked at a join of carries none.
     */
    joinVerdicts: z.record(JoinKeySchema, JoinVerdictRecordSchema).optional(),
    /**
     * Each take's newest look at its acting (issue 3452), read from `take-looks.jsonl` and keyed by
     * the take's look key; `currentTakeLook` finds the one for a take as it stands. Optional, as
     * the verdicts are: a production nobody has looked at a take of carries none.
     */
    takeLooks: z.record(TakeLookKeySchema, TakeLookRecordSchema).optional(),
  })
  .strict());
export type ProductionBundle = z.infer<typeof ProductionBundleSchema>;

/** A staged proposal plus its advisory ripple preview, as the panel renders it. */
export const StagedProposalSchema = z
  .object({
    proposal: ProposalSchema,
    ripple: RipplePreviewSchema.nullable(),
    /** Present for art-direction proposals so review renders the proposed record, not a guess. */
    artDirection: ArtDirectionRecordSchema.optional(),
    /** Complete staged scene candidates, keyed by their world-relative target path (SPEC-029 R-37). */
    scenes: z.record(z.string().min(1), SceneRecordSchema).optional(),
    /** Arke's whole episode script, by target path, for the score's tracked draft (SPEC-057 R-54). */
    episodeScripts: z.record(z.string().min(1), EpisodeScriptSchema).optional(),
    /** Arke's whole chapter of comic pages, by target path, for Pages' draft (SPEC-064 R-13, turn 249d). */
    comicScripts: z.record(z.string().min(1), ComicScriptSchema).optional(),
    /**
     * What this proposal would change, field by field (#70 §11.5).
     *
     * Computed from the captured base and the proposed files, so the screen shows what will
     * happen rather than what a summary claims will happen.
     */
    review: z
      .object({
        /** The saved brief still has no authored prose; not an acceptable sheet. */
        requiresDraft: z.boolean().optional(),
        targets: z.array(
          z
            .object({
              path: z.string().min(1),
              label: z.string(),
              kind: z.string(),
              action: z.enum(["create", "amend"]),
              fields: z.array(
                z
                  .object({
                    field: z.string().min(1),
                    before: z.string().nullable(),
                    proposed: z.string().nullable(),
                    /** Sheet identity/setup fields, kept available beside the authored prose. */
                    metadata: z.boolean().optional(),
                  })
                  .strict(),
              ),
            })
            .strict(),
        ),
      })
      .strict()
      .optional(),
  })
  .strict();
export type StagedProposal = z.infer<typeof StagedProposalSchema>;

/**
 * A file that failed to parse — the world still opens; the failure is named (SPEC-002 R-2). A
 * `conflict` is the other kind: a record that loaded and stands, but says the same word as
 * another (two props answering to one mention, issue 1116), for a person to rename — never
 * skipped, so never described as unreadable. A `history` problem is a past version's snapshot
 * that is missing or disagrees with its record: the live record is whole and in use, so it is
 * listed and never announced (design turn 268). `label` names the record when its path would not.
 */
export const WorldProblemSchema = z
  .object({
    path: z.string().min(1),
    message: z.string().min(1),
    kind: z.enum(["unreadable", "conflict", "history"]).optional(),
    label: z.string().min(1).optional(),
  })
  .strict();
export type WorldProblem = z.infer<typeof WorldProblemSchema>;

/** A file changed while the world was closed, awaiting explicit reconciliation (SPEC-002 R-28). */
export const ExternalEditSchema = z
  .object({
    path: z.string().min(1),
    kind: z.enum(["modified", "created", "deleted"]),
    refusal: z.string().min(1).max(300).optional(),
  })
  .strict();
export type ExternalEdit = z.infer<typeof ExternalEditSchema>;

/** The open world, in full — a world is small enough to send whole (SPEC-001 D4). */
export const WorldBundleSchema = valueSchema(z
  .object({
    meta: WorldMetaSchema,
    artDirection: ResolvedArtDirectionSchema,
    /**
     * The author's Bible, whole (master §4.5). Always present as a record; `present: false` when the
     * world has no `bible.md` yet, which is every world created before it existed. Carried on the
     * bundle rather than fetched, because the screen that edits it and the turn that loads it both
     * want the same text and a world is already sent whole (SPEC-001 D4).
     *
     * Defaulted, not required: this schema is a read path, and a bundle from a build that predates
     * the bible must still parse rather than taking a whole world down with it.
     */
    bible: WorldBibleSchema.default(EMPTY_BIBLE),
    /**
     * What Arke Player may show of the world (SPEC-059 R-8): `guide.json`'s choices, whole. Defaulted
     * as the bible is, so a bundle from a build that predates the Guide still parses.
     */
    guide: GuideRecordSchema.default(EMPTY_GUIDE_RECORD),
    sheets: z.array(SheetSchema),
    canon: z.array(CanonEntrySchema),
    referenceKits: z.array(ReferenceKitSchema),
    performanceBibles: z.array(PerformanceBibleStateSchema).optional(),
    /** Prop records, references/<propId>/prop.json (design turn 105; issue 535). Defaulted: a read path. */
    props: z.array(PropSchema).default([]),
    /** Each place's plan, references/<sheetId>/plan.json (design turn 285; issue 2302). Defaulted: a read path. */
    placePlans: z.array(PlacePlanSchema).default([]),
    referenceTakes: z.array(TakeSchema).default([]),
    referenceReviews: z.array(ReviewDecisionSchema).default([]),
    /** Unaccepted candidates found on disk, grouped by sheet id — or by prop id (issue 535), which is no slug. */
    referenceCandidates: z.record(z.string().min(1), z.array(z.string())).default({}),
    artifacts: z.array(ArtifactSidecarSchema),
    /**
     * The world's cloned voices (SPEC-022 §2.3). Carried on the bundle because the picker ranks
     * them against a sheet and a world is already sent whole — the same reason the bible is here.
     *
     * Defaulted: this schema is a read path, and every world created before voices existed must
     * still parse. A world with no `voices/voices.json` simply has none.
     */
    clonedVoices: z.array(ClonedVoiceSchema).default([]),
    designedVoices: z.array(DesignedVoiceSchema).optional(),
    productions: z.array(ProductionBundleSchema),
    /**
     * series/<slug>.json records (SPEC-023 R-9). Defaulted: this schema is a read path, and
     * every world created before Series existed must still parse.
     */
    series: z.array(SeriesSchema).default([]),
    proposals: z.array(StagedProposalSchema),
    /**
     * Conversation rows only — never transcripts. Opening a world must not cost every
     * conversation ever had, so the full workspace is loaded by id when one is chosen.
     */
    conversations: z.array(WorldChatSummarySchema).default([]),
    /** Bench session rows, same split as conversations: enough to resume, never the takes. */
    benchSessions: z.array(BenchSessionSummarySchema).default([]),
    /** Recent tail of changes.jsonl, newest last. */
    changes: z.array(ChangeRecordSchema),
    /** Files that failed to parse; the valid entities are still usable (SPEC-002 R-2). */
    problems: z.array(WorldProblemSchema).default([]),
    /**
     * Key images waiting for a yes, world-relative, by name (design 65).
     *
     * A list rather than one, because a generation now asks for up to four and the whole point
     * of asking for four is choosing between them. Read from the disk, because the disk is the
     * truth: deriving it from the job record made the offer come back on every visit, over a
     * file that had already been used or thrown away. A world whose candidate predates the
     * count carries its single `candidate.png` here as a one-element list — the shape changed,
     * nothing on disk did.
     */
    keyArtCandidates: z.array(z.string()).default([]),
    /**
     * The accepted key art, world-relative, or null. A path rather than a boolean because it
     * is no longer always `world-art.png`: an uploaded image keeps the format its bytes carry,
     * and a file named for a format it is not is the one thing every other import path refuses.
     */
    keyArt: z.string().nullable().default(null),
    /**
     * When those bytes last changed, as an mtime — null when there is no key art.
     *
     * Carried because the path cannot answer it: an uploaded PNG replacing a PNG keeps the same
     * name, and a picture already on screen at that URL is never re-requested, so the frame goes
     * on showing what was replaced. The renderer puts this in the media URL, which makes a new
     * picture a new URL.
     */
    keyArtVersion: z.number().nullable().default(null),
    /**
     * Master looks waiting for a yes, world-relative, by name. Generated or uploaded, the same
     * offer either way: accepting one is a look change, so it lands as the next version's image.
     * A list for the same reason key art's is (design 65) — an upload contributes one.
     */
    masterLookCandidates: z.array(z.string()).default([]),
    /**
     * Images staged for a generation to look at, by surface key, world-relative (design 67).
     *
     * One per key, replaced by picking again. On disk rather than in the renderer's memory for
     * the same reason a candidate is: a reference that survives a reload is one the person can
     * still see they attached — and the bytes never cross into the client either way.
     *
     * This was a single `masterLookReference`, because the master look was the only surface with
     * anywhere to put one. That absence had been read as a reason the other five dialogs could
     * not offer a reference at all, which had it backwards: the dialog asks for a picture to look
     * at, so every surface it serves needs somewhere to keep one.
     */
    stagedReferences: z.record(z.string(), z.string()).default({}),
    /** Descriptive origin of copied pictures, keyed by their local file; never a foreign link. */
    stagedReferenceOrigins: z.record(z.string(), BorrowedImageOriginSchema).default({}),
    /** Closed-world edits awaiting reconciliation (SPEC-002 R-28). */
    externalEdits: z.array(ExternalEditSchema).default([]),
  })
  .strict());
export type WorldBundle = z.infer<typeof WorldBundleSchema>;

export const ClientStateSchema = valueSchema(z
  .object({
    app: z
      .object({
        version: z.string(),
        onboarding: OnboardingStatusSchema.nullable().optional(),
        health: AppHealthSchema,
        jobs: z.array(JobSummarySchema),
        audiobookActivity: z.array(AudiobookActivitySchema).optional(),
        ledger: z.array(LedgerEntrySchema),
        /**
         * True when the ledger file exists and the read that produced `ledger` failed
         * (SPEC-032 R-21). Folding that failure into an empty array made an unreadable ledger
         * indistinguishable from a quiet one, and the spend correlation reported a clean
         * fortnight off a lie. Defaulted so payloads from before the field still parse — and a
         * missing field reads as available. Deliberately latched for the session: entries
         * appended later land beside the flag, but cannot restore the history the failed read
         * lost, so only a successful re-read could honestly clear it and none exists yet.
         */
        ledgerUnavailable: z.boolean().default(false),
        /** Provider configuration as Settings renders it — never key material (SPEC-008 R-6). */
        providers: z.array(ProviderStatusSchema).default([]),
        /**
         * Providers whose credential lives in a tool we drive rather than in `credentials.dat`
         * (issue #137). Empty until something is discovered, so a build with no such provider
         * carries nothing.
         */
        providerTools: z.array(ProviderToolStatusSchema).default([]),
        /**
         * Vendor sign-in through the harness (SPEC-030): the vendors with a connection, which
         * one authoring uses, and any sign-in under way. Unavailable-with-reason on a lane
         * that cannot sign anybody in — never simply missing (R-12, §2.6).
         */
        vendorAuth: VendorAuthStatusSchema.default(() =>
          vendorAuthUnavailable("the harness has not started"),
        ),
        /** The shipped model manifest, whole: pickers and estimates read it locally (R-15). */
        manifest: ModelManifestSchema.nullable().default(null),
        routing: z
          .object({
            defaults: RoutingDefaultsSchema,
            faults: z.array(RoutingFaultSchema),
            /**
             * Local capability defaults Cloud AI can no longer offer (SPEC-033 R-66, R-80).
             *
             * Not a routing default and not a fault. It is what a production with no choice of
             * its own inherits — R-80's first branch, where the local-or-cloud choice exists and
             * the concrete model id is carried rather than thrown away. The dispatch picker
             * consults it; Cloud AI states it until a default is set for that capability.
             */
          })
          .strict()
          .default({ defaults: {}, faults: [] }),
        /**
         * Which models this studio offers. Stored as the exceptions, so an empty list means the
         * whole manifest is on — the state a fresh install and an untouched settings file share.
         */
        models: ModelAvailabilitySchema.default({ disabled: [] }),
        /** Saved bench setups (issue 305 §3), app-level — reusable across worlds. */
        presets: z.array(BenchPresetSchema).default([]),
        /**
         * The agent roster as it will actually run: the shipped brief, the user's override if
         * there is one, and the model each will use. The screen never has to guess which of the
         * two is in force, because both are here.
         */
        agents: z
          .array(
            z
              .object({
                name: z.string().min(1),
                description: z.string().min(1),
                shippedBrief: z.string().min(1),
                brief: z.string().min(1),
                /** Absent → whatever the harness is configured with. */
                model: z.string().min(1).optional(),
                edited: z.boolean(),
              })
              .strict(),
          )
          .default([]),
        /** What the harness says it can run, when it has been asked. Empty until then. */
        harnessModels: z.array(ModelInfoSchema).default([]),
        harnessModelStatus: HarnessModelStatusSchema.default({ status: "idle" }),
        /**
         * Which harness is wired, from launch-time discovery (issue 327 §9): name, source,
         * version, and — when a v2 binary was found but failed the build gate — the rejected
         * version, so Settings can say "found but too old" instead of "not installed"
         * (SPEC-005 R-1). Null until a host supplies it.
         *
         * `claude` is the bring-your-own lane: the user's own Claude Code, opted into rather
         * than discovered, and never a fallback. It carries `beta: false` and no rejected
         * version, both of which are v2-generation concepts.
         */
        harnessInfo: z
          .object({
            generation: z.enum(["v2", "claude", "codex"]),
            source: z.enum(["configured", "path", "bundled"]),
            version: z.string().nullable(),
            beta: z.boolean(),
            rejectedV2Version: z.string().nullable().optional(),
          })
          .strict()
          .nullable()
          .default(null),
        spend: SpendStatusSchema.nullable().default(null),
        promptTools: z.boolean().optional(),
        backgroundNotifications: BackgroundNotificationPreferenceSchema.default("issues-only"),
        /** What Activity's panel remembers (SPEC-014 R-25); the bell's foreground dot reads it. */
        activitySeen: ActivitySeenSchema.default(NOTHING_SEEN),
        /**
         * The Arke account (design turn 151). Signed out until there is a cloud to sign in to;
         * defaulted so payloads from before the field parse, and read as signed out.
         */
        account: AccountStateSchema.default(SIGNED_OUT),
        /** Whether the Studio may read a page online when a conversation asks it to (SPEC-005 R-10). */
        research: z.object({ web: z.boolean() }).strict().default({ web: false }),
        imageInspection: ImageInspectionSettingsSchema.optional(),
        appearance: AppearanceSettingsSchema.default({ theme: "system" }),
        /** Who reads the app's prose aloud. Null is the shipped local voice, and free. */
        narrator: NarratorSettingsSchema.default(null),
        /** What plan the author says each free-tier provider's key is on (design turn 182). */
        providerPlans: ProviderPlansSchema.default(PAID_PLANS),
        runtime: LocalRuntimeStatusSchema.nullable().default(null),
        residency: z.array(ModelResidencySchema).optional(),
        /**
         * Which engines this machine has, and which is chosen (SPEC-005 R-1). Null until the
         * screen asks — detection costs a subprocess, so it is not done on every boot for a
         * screen most sessions never open.
         *
         * Distinct from `harnessInfo` above, which says what is wired RIGHT NOW and only
         * changes on restart. This is what could be wired, and is what Settings offers.
         */
        harness: HarnessStatusSchema.nullable().default(null),
        /** The ComfyUI engine and its recipes (SPEC-021 §2.12) — one result, read everywhere. */
        comfyui: ComfyUiStatusSchema.nullable().default(null),
        ollama: OllamaRuntimeStatusSchema.nullable().optional(),
        aceMusic: AceMusicRuntimeStatusSchema.optional(),
        storageHealth: StorageHealthSnapshotSchema.nullable().optional(),
        systemResources: SystemResourcesSchema.nullable().optional(),
        extensions: ExtensionCatalogueSchema.optional(),
        recoveryHistory: RecoveryHistorySnapshotSchema.nullable().optional(),
        recoveryPolicy: RecoveryPolicySnapshotSchema.nullable().optional(),
        /** Sampling per local recipe and its measured times (design turn 177); absent before the host seeds it. */
        localSampling: LocalSamplingSettingsSchema.optional(),
        adapters: AdapterLibraryStateSchema.nullable().optional(),
        voiceRuntime: VoiceRuntimeStatusSchema.nullable().default(null),
        drift: z.array(ManifestDriftSchema).default([]),
        /** Per-provider queue state: pauses with reasons, held counts (SPEC-009 R-8, R-11). */
        queues: z.array(QueueStatusSchema).default([]),
        /** Local-runtime setup: what is being fetched onto this machine, and how far along. */
        setup: SetupStatusSchema.nullable().default(null),
        /** Desktop-owned update lifecycle, retained so reloads cannot lose an install-ready update. */
        update: UpdateStateSchema.default(IDLE_UPDATE_STATE),
        /**
         * First-run environment verification (SPEC-016 R-2). It lives in the snapshot, not only
         * in its event: the check runs once at start-up — before the window exists in a packaged
         * build — so a client that connects afterwards would otherwise never learn the outcome.
         */
        env: z
          .object({
            pathBudgetOk: z.boolean(),
            pathBudgetDetail: z.string().nullable(),
            diskFreeMb: z.number().nullable(),
            nativeIndexOk: z.boolean(),
            nativeIndexDetail: z.string().nullable(),
          })
          .strict()
          .nullable()
          .default(null),
        /**
         * The sample world this build carries (SPEC-016 R-6). In the snapshot for the same
         * reason `env` is: whether there is one to install is settled at start-up, so a
         * Settings pane opened long afterwards can say what it knows instead of asking.
         */
        sampleWorld: z
          .object({
            available: z.boolean(),
            installing: z.boolean(),
            cancellable: z.boolean().optional(),
            download: z.object({ version: z.string(), bytes: z.number().int().positive(), summary: z.string(),
              requiredBytes: z.number().int().nonnegative().optional(), freeBytes: z.number().int().nonnegative().nullable().optional(),
              retainedBytes: z.number().int().nonnegative().optional(),
              hasRetainedData: z.boolean().optional(),
            }).strict().optional(),
            /** What the last attempt did, in words. Null until one has been made. */
            note: z.object({ text: z.string().min(1), refused: z.boolean() }).strict().nullable(),
          })
          .strict()
          .default({ available: false, installing: false, note: null }),
        /**
         * Founding builds the coordinator knows about (SPEC-031): the run in flight, and any
         * completed one whose notice is still outstanding. In the snapshot so a client that
         * reconnects mid-build returns to the building screen without an event replay (R-33).
         */
        builds: z.array(FoundingBuildStateSchema).default([]),
        /**
         * Which genesis founded each world, harvested from every build record at startup before
         * settled builds are pruned (issue 531). A founding preview is paid for before its world
         * exists and its ledger entry keeps the genesis it was spent under, so this is the join that
         * keeps that money the world's after a restart — a fact about the world, kept regardless
         * of whether the build is still activity. Defaulted: a read path.
         */
        worldGenesis: z.record(UlidSchema, GenesisIdSchema).default({}),
      })
      .strict(),
    worlds: z.array(WorldSummarySchema),
    /** Disposable audio readiness; feature arrays travel only through authenticated media. */
    effectAnalyses: z.array(EffectAnalysisProjectionSchema).optional(),
    /** Null until a world is opened. */
    world: WorldBundleSchema.nullable(),
    /** App-root accounting projection, never persisted in a world (#250). */
    productionSpend: ProductionSpendProjectionSchema.optional(),
    /**
     * Why the last world asked for is not the one above (issue 571).
     *
     * In the snapshot rather than only in its event, for the same reason `env` and `builds` are:
     * the request is fire-and-forget, so a client that asks and then re-renders — or reconnects —
     * would otherwise have nothing to distinguish a refusal from a world still opening, and would
     * wait on the loader indefinitely. Cleared the moment any world opens.
     */
    worldOpenFailure: z
      .object({ worldId: UlidSchema, reason: z.string().min(1) })
      .strict()
      .nullable()
      .default(null),
    /**
     * The world whose open is still under way, and which part of it (issue 3386).
     *
     * The world is on screen before its open is over: the bundle is published before the open
     * checks the world's conversations, and a large world spent eight minutes checking them. No
     * conversation can start a turn until the open is over — the coordinator holds every send for
     * it — so a composer must be able to say so, and a composer is drawn from the snapshot. The
     * open's own progress events say the same thing, but only in passing: a snapshot carrying the
     * world was taken for the end of the open, and the composer took a line it would then sit on
     * for minutes without a word. Cleared by `world.opened` and `world.open-failed`.
     */
    worldOpening: z
      .object({ worldId: UlidSchema, phase: WorldOpenPhaseSchema })
      .strict()
      .nullable()
      .default(null),
    /**
     * The one conversation currently open, or null.
     *
     * Deliberately singular. A creator reads one conversation at a time, and holding every
     * transcript a world has ever had would make opening the world cost more the longer they use
     * it — the same reason the world snapshot carries conversation rows and not their contents.
     */
    worldChat: WorldChatWorkspaceSchema.nullable().default(null),
    /** Retained, unkept Stage drafts shared by the thread and Stage screen. */
    stageReviews: z.array(StageReviewSchema).optional(),
    /** Approved Stage handoffs survive closing their source conversation during navigation. */
    stagePlayblastRequests: z.array(z.object({
      worldId: z.string().min(1),
      conversationId: z.string().min(1),
      actionId: z.string().min(1),
      productionId: z.string().min(1),
      sceneId: z.string().min(1),
      shotId: z.string().min(1),
    }).strict()).optional(),
    stageConstructionRequests: z.array(z.object({
      worldId: z.string().min(1),
      conversationId: z.string().min(1),
      actionId: z.string().min(1),
      productionId: z.string().min(1),
      sceneId: z.string().min(1),
      shotId: z.string().min(1),
      instruction: z.string(),
      preserve: z.enum(["blocking", "camera", "none"]),
    }).strict()).optional(),
    /** The open bench session, or null. One at a time, mirroring worldChat (issue 305 §5.3). */
    bench: BenchWorkspaceSchema.nullable().default(null),
    /**
     * Proposals an authoring turn is writing into *right now* (issue 239).
     *
     * Not on the bundle, because it is not on the disk: a scan can see the proposal directory and
     * cannot see whether an agent is still filling it. It is asked of the running service every
     * time the state is read, so a rescan mid-draft cannot answer stale, and it lives beside
     * `worldChat` and `bench` because it is a live projection rather than world content.
     *
     * The client folds authoring activity from events, which a reload throws away while the run
     * carries on. Without this a returning client cannot tell "still being written" from
     * "finished", and offers Accept and Discard over a half-written proposal.
     */
    authoringRuns: z.array(ProposalIdSchema).default([]),
    /** Active and completed-but-undismissed frame runs survive navigation and reconnects. */
    frameRuns: z.array(FrameRunStateSchema).default([]),
  })
  .strict());
export type ClientState = z.infer<typeof ClientStateSchema>;

// ---------------------------------------------------------------------------
// Work that has been asked for and has not landed (issue 228)
// ---------------------------------------------------------------------------

/**
 * A sheet the studio was asked to draft, between the asking and the arrival.
 *
 * The gap is real and it is long: staging the skeleton takes milliseconds, but the agent that
 * writes the sheet runs for seconds to minutes. Through all of it the sheet is in `.proposals/`
 * and not in `world.sheets`, so every list that reads `world.sheets` — Cast, Locations,
 * Factions, the hub fan — correctly showed nothing, and therefore showed its *empty state*. A
 * submitted action looked like a failed one, and the obvious response was to submit it again.
 *
 * Nothing new is recorded to fix that. The proposal is already in the snapshot the moment the
 * request lands; this reads the pending sheets back out of it.
 */
export interface PendingSheet {
  requiresDraft?: boolean;
  proposalId: string;
  /** What it will be called, taken from the staged file rather than from the request. */
  name: string;
  /** Where it will live once accepted, world-relative. */
  path: string;
  /** The production it will belong to, if it is a guest (SPEC-020 R-8). */
  production?: string;
  /** The effective place that owns its decision now, including orphaned World Chat drafts. */
  decision: ProposalDecision;
}

/** "New location: The Bell Market" → "The Bell Market". */
function nameFromSummary(summary: string): string | null {
  const at = summary.indexOf(": ");
  const tail = at > 0 ? summary.slice(at + 2).trim() : "";
  return tail.length > 0 ? tail : null;
}

/** "locations/the-bell-market.md" → "the bell market". The last resort, never the first. */
function nameFromPath(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/i, "").replace(/-/g, " ");
}

/**
 * The sheets of one kind that are on their way (issue 228).
 *
 * Matched on the target path, because that is what decides which list a sheet lands in — the
 * summary is display copy and the slug is not a type.
 *
 * Creation comes from the target's review action, falling back to its captured null base when a
 * malformed draft has no review. Proposal kind is deliberately irrelevant: older handlers have
 * mislabelled valid targets, while the captured base still says whether the file already existed.
 */
/**
 * The pending sheets the world itself is waiting on (SPEC-020 R-8). A guest under review is not
 * the world's business, and showing it on the hub for the length of its review would undo the
 * scoping the moment it mattered most — while the thing is new and most conspicuous.
 */
export function pendingWorldSheets(pending: PendingSheet[]): PendingSheet[] {
  return pending.filter((p) => p.production === undefined);
}

/** The pending guests of one production, for the group drawn beside its cast (R-9). */
export function pendingGuestsOf(pending: PendingSheet[], productionId: string): PendingSheet[] {
  return pending.filter((p) => p.production === productionId);
}

export function pendingSheets(
  proposals: readonly StagedProposal[],
  kind: SheetKind,
  conversations: readonly ProposalConversationState[] = [],
): PendingSheet[] {
  const prefix = `${sheetDir(kind)}/`;
  const pending: PendingSheet[] = [];
  for (const staged of proposals) {
    for (const target of staged.proposal.targets) {
      if (!target.path.startsWith(prefix)) continue;
      const reviewed = staged.review?.targets.find((candidate) => candidate.path === target.path);
      // The target says whether a sheet is being created. Kind is display/provenance data and
      // legacy handlers assigned it incorrectly, so it must not decide this projection.
      if (reviewed ? reviewed.action !== "create" : target.baseVersion !== null || target.baseHash !== null) continue;
      pending.push({
        proposalId: staged.proposal.id,
        ...(staged.review?.requiresDraft ? { requiresDraft: true } : {}),
        name: reviewed?.label ?? nameFromSummary(staged.proposal.summary) ?? nameFromPath(target.path),
        path: target.path,
        ...(staged.proposal.production !== undefined ? { production: staged.proposal.production } : {}),
        decision: proposalDecisionOf(staged.proposal, conversations),
      });
    }
  }
  return pending;
}
