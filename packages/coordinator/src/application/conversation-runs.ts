import { searchCustomSheets } from "../extensions/sheets.js";
import { productionSetupBrief } from "../productions/setup-brief.js";
import { inspectTakeScore } from "../productions/take-request.js";
import { designDramaDraft } from "../productions/drama-sound-design.js";
import type { ImageJsonRunner } from "../harness/review-task.js";
import { DRAMA_SOUND_DESIGN_SCHEMA_VERSION } from "@arke-studio/contracts";
import { SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION } from "../productions/setup-adaptation.js";
import { assertAdaptableSource, assertSourceReadForPlan, fenceAdaptableSource } from "../productions/setup.js";
import { validateProductionPlan } from "../world-chat/production-readiness.js";
import { cutLookProblem } from "../world-chat/cut-look.js";
import { createPreparedSession } from "../harness/session-files.js";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type RunId, type WorldChatCheckReceipt, applyBibleEdits, BENCH_CHAT_SCHEMA_VERSION, CONVERSATIONAL_PROPS_SCHEMA_VERSION, CHAT_SEQUENCING_SCHEMA_VERSION, PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION, PRODUCTION_TIMELINE_CHAT_SCHEMA_VERSION } from "@arke-studio/contracts";
import { benchReadRows } from "../bench/chat-reads.js";
import { readVersionHistory } from "../world-chat/version-history.js";
import { WORLD_RESULT_USE_SCHEMA_VERSION } from "@arke-studio/contracts";
import { frameRunReadRows } from "../world-chat/production-reads.js";
import { readAudioRights } from "../audio/rights.js";
import { readPlanRecords } from "../productions/plans.js";
import { readContinuity } from "../productions/continuity.js";
import { readVoices } from "../productions/voices.js";
import { readAudiobook } from "../productions/audiobook.js";
import { readAudiobookQuiet } from "../productions/audiobook-quiet.js";
import type { AudioMediaTools } from "../audio/media-tools.js";
import { productionOfContext, stageEditorRequests } from "../productions/editor-requests.js";
import { measureEditorRequestSound } from "../productions/timeline-sound.js";
import { applySceneEdits, sceneVersionFor } from "../productions/scene-edits.js";
import { BibleStaleError, readBible } from "../world/bible.js";
import { MarkdownFile } from "../world/text-files.js";
import { toExtendedLength } from "../world/paths.js";
import { SCENE_DUB_SCHEMA_VERSION } from "../world/commit.js";
import { chapterDraftingBrief } from "../world-chat/chapter-brief.js";
import { WorldChatService } from "../world-chat/service.js";
import { describeEntryContext } from "../world-chat/entry-context.js";
import { budgetFor, currentLookContext } from "../world-chat/context.js";
import { QueryLeaseRegistry } from "../world-chat/lease.js";
import { RetrievalError, WorldChatRetrieval } from "../world-chat/retrieval.js";
import { ConversationImages } from "../world-chat/images.js";
import { ConversationMediaInspection } from "../world-chat/media-inspection.js";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import type { AgentSpeechReader, AgentSpeechTextReader } from "../media/agent-speech.js";
import type { AgentAudioListener } from "../media/agent-listening.js";
import type { ImageRenditionMaker } from "../world-chat/image-rendition.js";
import { LeaseDeniedError } from "../world-chat/lease.js";
import { WorldChatAttachmentStore, MAX_TEXT_PER_RUN_CHARS } from "../world-chat/attachments.js";
import { planFor } from "../world-chat/check-plan.js";
import { createRunScratch, removeRunScratch } from "../world-chat/run-scratch.js";
import { prepareWorldChatActions, type PreparedWorldChatAction, type WorldChatActionTurn } from "../world-chat/actions.js";
import { readComicDrafts } from "../productions/graphic-novel.js";
import type { ScriptReader } from "../productions/graphic-novel-script-reader.js";
import { makeConversationSummariser } from "../world-chat/summarisation.js";
import type { WorldStore } from "../world/store.js";
import type { RunDeps } from "../world-chat/run.js";
import type { RetrievalDeps } from "../world-chat/retrieval.js";
import type { WorldQueryServer } from "../harness/world-query.js";
import type { SessionInput } from "../harness/session-files.js";
import type { ConversationActionLifecycle } from "../arke-actions/lifecycle.js";
import type { BoundOwnCard, OwnCards } from "./own-cards.js";
import type { VoiceBackgroundContext } from "../voice/background.js";
import type { LeasedTools } from "../harness/world-query.js";

export interface ConversationRunDependencies {
  extensions?: RetrievalDeps["extensions"];
  voiceTools?: (context: VoiceBackgroundContext) => LeasedTools | undefined;
  shutdownSignal?: AbortSignal;
  audioStudio?: NonNullable<RetrievalDeps["getAudioStudio"]>;
  /** Where a production's song changes (issue 3099), for get_spine: measured once and kept by the coordinator. */
  songSections?: NonNullable<RetrievalDeps["getSongSections"]>;
  boardLimits?: NonNullable<RetrievalDeps["getBoardLimits"]>;
  /** The host's audio tools, so a take that is not WAV can still be measured for get_chapter's audiobook section. */
  audioMediaTools?: AudioMediaTools;
  adapter: RunDeps["adapter"];
  sessionInput: SessionInput;
  scratchRoot: string;
  summaryDir: string;
  /** Studio selection is consulted only to refuse leases after navigation. */
  activeStore(): WorldStore | null;
  query: Pick<WorldQueryServer, "start" | "attachLease" | "detachLease" | "leasedUrl"> & Partial<Pick<WorldQueryServer, "attachTools" | "detachTools">>;
  actions: ConversationActionLifecycle;
  /** Applies the cards that cost nothing and take nothing away (SPEC-041 R-17a). Absent, every card waits for the person. */
  ownCards?: Pick<OwnCards, "bound">;
  jobs: NonNullable<RetrievalDeps["getJobs"]>;
  generationRoutes?: NonNullable<RetrievalDeps["getGenerationRouteRows"]>;
  voiceCatalogue?: NonNullable<RetrievalDeps["getVoiceCatalogue"]>;
  buildItems?: NonNullable<RetrievalDeps["getBuildItems"]>;
  exports: NonNullable<RetrievalDeps["getExports"]>;
  actionExports: NonNullable<NonNullable<Parameters<typeof prepareWorldChatActions>[3]>["getExports"]>;
  researchAllowed: NonNullable<RetrievalDeps["researchAllowed"]>;
  /** The reader of Arke's comic drafts (SPEC-064 R-64); null when no harness can read. */
  comicScriptReader?: () => ScriptReader | null;
  dramaSoundModel?: (turnModel?: string) => string | undefined;
  dramaSoundDesigner?: () => ImageJsonRunner | null;
  imageRenditionMaker?: ImageRenditionMaker;
  agentMediaTools?: AgentMediaTools;
  agentSpeechReader?: AgentSpeechReader;
  /** The local recogniser's text alone, for a stretch of film sound whose words it cannot place in time. */
  agentSpeechText?: AgentSpeechTextReader;
  agentAudioListener?: AgentAudioListener;
  agentSpeechReady?: (signal: AbortSignal) => Promise<boolean>;
  imageInspectionAllowed?: (provider: string) => Promise<boolean>;
  publishImageDisclosure?: (conversationId: import("@arke-studio/contracts").ConversationId) => Promise<void>;
  resolveLanguageModel: NonNullable<RunDeps["resolveLanguageModel"]>;
  onTurnFailed: NonNullable<RunDeps["onTurnFailed"]>;
  onProgress: NonNullable<RunDeps["onProgress"]>;
  onTurnSaved?: RunDeps["onTurnSaved"];
  onToolDiagnostic?: (detail: { runId: string; phase: "session" | "catalog"; sessionId?: string; configured?: boolean; tools?: readonly string[] }) => void;
}

/** One world's leased reads: the registry that mints its leases and the surface they reach. */
export interface ConversationReads {
  leases: QueryLeaseRegistry;
  retrieval: WorldChatRetrieval;
  images: ConversationImages;
  media: ConversationMediaInspection;
  attachments: WorldChatAttachmentStore;
}

/**
 * The read half of a runner, on its own, so a paired agent's thread reads through exactly the
 * retrieval an Arke turn does (SPEC-067). Each caller gets its own registry: a lease belongs to the
 * set that minted it, and one set shared between two owners would let either verify the other's.
 */
export function conversationReads(store: WorldStore, deps: ConversationRunDependencies,
  options: { isRunActive?: (runId: RunId) => boolean; now?: () => number } = {}): ConversationReads {
  const leases = new QueryLeaseRegistry(() => deps.activeStore()?.worldId ?? null, options.now, options.isRunActive);
  const attachments = new WorldChatAttachmentStore(store.dir);
  const images = new ConversationImages(store, leases, { adapter: deps.adapter,
    ...(deps.imageRenditionMaker ? { maker: deps.imageRenditionMaker } : {}),
    allowed: provider => deps.imageInspectionAllowed?.(provider) ?? Promise.resolve(false),
    publish: id => deps.publishImageDisclosure?.(id) ?? Promise.resolve(),
  });
  const media = new ConversationMediaInspection(store, leases, { tools: deps.agentMediaTools, listener: deps.agentAudioListener, speech: deps.agentSpeechReader, speechText: deps.agentSpeechText, speechReady: deps.agentSpeechReady, images,
    publish: id => deps.publishImageDisclosure?.(id) ?? Promise.resolve(), });
  const retrieval = new WorldChatRetrieval({
    extensions: deps.extensions,
    searchCustomSheets: query => deps.extensions ? searchCustomSheets(store.dir, deps.extensions, query) : Promise.resolve(undefined),
    readMedia: (lease, name, args) => media.read(lease, name, args),
    getCutRepeatRows: (lease, productionId, revision, block, fingerprint) => media.cutRepeats(lease, productionId, revision, block, fingerprint),
    readImage: (lease, args) => images.read(lease, args),
    leases,
    // The same window the prompt is budgeted from: a run that may be handed a whole library
    // should be able to page back through it as well.
    textBudgetChars: () =>
      Math.max(MAX_TEXT_PER_RUN_CHARS, budgetFor(deps.adapter?.knownInputTokenLimit?.() ?? undefined)),
    getBundle: () => deps.activeStore()?.getBundle() ?? null,
    inspectTake: message => inspectTakeScore(deps.activeStore() === store ? store : null, message),
    timelineReadGeneration: () => deps.activeStore()?.timelineReadGeneration,
    getIndex: () => deps.activeStore()?.getIndex() ?? null,
    getConversationDrafts: async lease => {
      const loaded = await new WorldChatService(store.dir).load(lease.conversationId);
      if (!loaded || loaded.problems.length > 0) throw new RetrievalError("unavailable", "The retained conversation drafts could not be read completely.");
      return { candidates: loaded.candidates, groups: loaded.groups };
    },
    getBenchRows: sessionId => benchReadRows(store.dir, sessionId),
    getVersions: target => store.ownedRead(() => readVersionHistory(store.dir, store.getBundle(), target)),
    getGenerationRouteRows: deps.generationRoutes,
    getVoiceCatalogue: deps.voiceCatalogue,
    getFrameRunRows: (productionId) => frameRunReadRows(store, productionId, deps.jobs()),
    getAudioRights: () => readAudioRights(store),
    getPlans: async (productionId) => readPlanRecords(store, productionId, deps.jobs()),
    ...(deps.songSections ? { getSongSections: deps.songSections } : {}),
    ...(deps.boardLimits ? { getBoardLimits: deps.boardLimits } : {}),
    getJobs: () => deps.jobs(),
    getBuildItems: () => deps.buildItems?.() ?? [],
    getExports: () => deps.exports(),
    ...(deps.audioStudio ? { getAudioStudio: deps.audioStudio } : {}),
    getChapterBody: async (productionId, chapterFile) => {
      try {
        const raw = await readFile(
          toExtendedLength(join(store.dir, "productions", productionId, "chapters", `${chapterFile}.md`)),
          "utf8",
        );
        return MarkdownFile.parse(raw).body;
      } catch {
        return null;
      }
    },
    // The record beside a chapter (turn 129), for get_chapter: the bundle has only its stamp.
    getChapterContinuity: async (productionId, chapterFile) => {
      const record = await readContinuity(store, productionId, chapterFile);
      return record === "unreadable" ? null : record;
    },
    getChapterVoices: async (productionId, chapterFile) => {
      const record = await readVoices(store, productionId, chapterFile);
      return record === "unreadable" ? null : record;
    },
    // The beats a chapter was grouped by (design turn 201), the units an adaptation reads (SPEC-052).
    getChapterBeats: async (productionId, chapterFile) => {
      const record = await readAudiobook(store, productionId, chapterFile);
      return record === null || record === "unreadable" ? null : record.beats ?? [];
    },
    // Where its reading goes quiet and breathy (SPEC-047 R-196), measured from the takes on disk.
    // Stopped when this world closes as well as at shutdown, so no read of a closed world's
    // artifacts or conversion of them outlives its ownership (codex on PR 2941).
    getChapterQuiet: (productionId, chapterFile) => readAudiobookQuiet(store, productionId, chapterFile, {
      ...(deps.audioMediaTools ? { tools: deps.audioMediaTools } : {}),
      signal: AbortSignal.any([store.closingSignal, ...(deps.shutdownSignal ? [deps.shutdownSignal] : [])]) }),
    attachments,
    findAttachment: async (lease, id) => {
      const loaded = await new WorldChatService(store.dir).load(lease.conversationId);
      return loaded?.attachments.find((a) => a.id === id) ?? null;
    },
    researchAllowed: deps.researchAllowed,
  });
  return { leases, retrieval, images, media, attachments };
}

/**
 * A turn's proposed actions, checked and made into intents and payloads exactly as a World Chat
 * run makes them, with the schema boundaries their payloads need raised first. Shared with a
 * paired agent's `prepare_action` (SPEC-067 R-14), so an outside client's card is the card Arke
 * would have prepared from the same proposal, and refused by the same checks.
 */
export async function prepareTurnActions(
  store: WorldStore, actionLifecycle: ConversationActionLifecycle, deps: ConversationRunDependencies, turn: WorldChatActionTurn,
): Promise<PreparedWorldChatAction[]> {
  // Arke's comic drafts are read cold before they are prepared, so the author sees the reader's
  // questions beside the draft (SPEC-064 R-64, R-65).
  await readComicDrafts(store, turn, deps.comicScriptReader?.() ?? null, store.closingSignal, () => new Date().toISOString());
  const actionDeps = { getGenerationRouteRows: deps.generationRoutes, getExports: () => deps.actionExports(), getJobs: () => deps.jobs(), getBuildItems: () => deps.buildItems?.() ?? [] };
  let prepared = prepareWorldChatActions(store, actionLifecycle, turn, actionDeps);
  if (turn.actions.some(a => a.kind === "production-episode-script")) {
    // Validate scope, receipts and base hashes before giving any manuscript to the specialist.
    const actions = [];
    for (const action of turn.actions) actions.push(action.kind === "production-episode-script"
      ? await designDramaDraft(store, action, deps.dramaSoundDesigner?.() ?? null, turn.signal ?? store.closingSignal, deps.dramaSoundModel?.(turn.model) ?? turn.model)
      : action);
    turn.signal?.throwIfAborted();
    prepared = prepareWorldChatActions(store, actionLifecycle, { ...turn, actions }, actionDeps);
    if (actions.some(a => a.kind === "production-episode-script" && a.blocks.some(b => "design" in b && b.design))) {
      await store.ensureSchemaVersion(DRAMA_SOUND_DESIGN_SCHEMA_VERSION, "drama-sound-design");
    }
  }
  if (turn.actions.some(action => action.kind === "production-timeline-operation") || prepared.some(item => item.payload.kind === "world-chat-editor-request")) await store.ensureSchemaVersion(PRODUCTION_TIMELINE_CHAT_SCHEMA_VERSION, "production-chat-timeline");
  if (turn.actions.some(action => action.kind.startsWith("production-audio-") || action.kind === "production-performance-command") || prepared.some(item => item.payload.kind === "world-chat-bench-generation" && item.payload.action.productionId)) await store.ensureSchemaVersion(PRODUCTION_AUDIO_CHAT_SCHEMA_VERSION, "world-chat");
  // A turn that asks for a dub keeps an operation a build before the dub cannot read (codex on PR 3731).
  if (turn.actions.some(action => action.kind === "production-audio-generation" && action.request.operation === "dub")) await store.ensureSchemaVersion(SCENE_DUB_SCHEMA_VERSION, "production-chat-dub");
  if (prepared.some(item => item.intent.dependencies.length > 0 || (item.payload.kind === "world-chat-production-scene-command" && item.payload.scenePlan))) {
    await store.ensureSchemaVersion(CHAT_SEQUENCING_SCHEMA_VERSION, "world-chat");
  }
  if (prepared.some(item => item.payload.kind.startsWith("world-chat-bench-"))) await store.ensureSchemaVersion(BENCH_CHAT_SCHEMA_VERSION, "world-chat");
  if (turn.actions.some(action => action.kind === "prop-authoring" || action.kind === "prop-reference")) await store.ensureSchemaVersion(CONVERSATIONAL_PROPS_SCHEMA_VERSION, "world-chat");
  return prepared;
}

/**
 * Assemble the existing writing state machine without Coordinator or UI events.
 * This first extraction still uses a local WorldStore; it is not a cloud authoring API.
 * The caller owns runner caching and shutdown, and supplies host policy and tool delivery.
 */
export function conversationRunDependencies(store: WorldStore, deps: ConversationRunDependencies): RunDeps {
  const toolDiagnostic: NonNullable<ConversationRunDependencies["onToolDiagnostic"]> = detail => {
    try { deps.onToolDiagnostic?.(detail); } catch { /* A diagnostic sink cannot change a writing turn. */ }
  };
  const { leases, retrieval, images, media, attachments } = conversationReads(store, deps);
  const receipts = new Map<string, WorldChatCheckReceipt[]>();
  /** Which token each run is reading under, so releasing it stops resolving at the server too. */
  const tokenByRun = new Map<string, string>();

  const actionLifecycle = deps.actions;
  const summarise = deps.adapter?.readiness().ready
    ? makeConversationSummariser(
        deps.adapter,
        deps.sessionInput,
        deps.summaryDir,
      )
    : undefined;
  return {
    closingSignal: deps.shutdownSignal ? AbortSignal.any([store.closingSignal, deps.shutdownSignal]) : store.closingSignal,
    adapter: deps.adapter ?? null,
    /*
     * A look can only be rewritten by something that can read it — see currentLookContext.
     *
     * From this runner's own world, not from whichever store happens to be open: a turn can
     * still be reading when somebody opens another world, and the provider's selection would
     * have followed them. That would put world B's look, verbatim, in world A's prompt — one
     * world's content shown while talking about another, and an invitation to rewrite A's look
     * into B's words.
     */
    worldContext: () => currentLookContext(store.getBundle().artDirection),
    // A turn held to a passage or to a reply fences this runner's own world first (codex on
    // PR 903), for the same reason as the look above: never whichever world is open now.
    raiseSchemaBoundary: (version) => store.raiseSchemaBoundary(version, "world-chat-constraints"),
    validateProductionPlan: async ({ request, entryContext, receipts }) => {
      const exports = await deps.exports();
      validateProductionPlan(store.getBundle(), exports, request, entryContext, receipts);
    },
    // Read at the same instant as the look above, and from the same world, so what a draft
    // says it was based on is what the model was actually shown — the words as well as the
    // number, because a derived look is v1 however often the world's tone is edited under it.
    artDirectionLook: () => {
      const look = store.getBundle().artDirection;
      return { version: look.version, description: look.description };
    },
    /*
     * Straight off the disk, and from this runner's own world for the same reason as above.
     *
     * Not from the bundle: `bible.md` is the one authored file the app expects to be edited
     * outside it, and the Studio's own edits land mid-conversation. The bundle is refreshed by
     * a rescan, and a turn assembled between an edit and that rescan would show the model a
     * bible one version behind the one it is about to be checked against — which fails the
     * write it was meant to enable.
     */
    bible: async () => {
      const current = await readBible(store.dir);
      return { version: current.version, text: current.text };
    },
    validateBibleEdits: async ({ edits, baseVersion }) => {
      const current = await readBible(store.dir);
      if (current.version !== baseVersion) throw new BibleStaleError(baseVersion, current.version);
      applyBibleEdits(current.text, edits);
    },
    validateEditorRequests: async ({ conversationId, entryContext, requests }) => {
      await stageEditorRequests(store, { conversationId, entryContext, requests, now: store.now(), dryRun: true });
    },
    // A gate and a clip set to a loudness, measured from the clips' own sound before the dry run above (SPEC-038 R-60).
    measureEditorRequests: ({ entryContext, requests }) =>
      measureEditorRequestSound(store, productionOfContext(entryContext), requests, deps.agentMediaTools, store.closingSignal),
    sceneVersion: (context) => sceneVersionFor(store, context),
    validateSceneEdits: ({ entryContext, edits, baseVersion }) =>
      applySceneEdits(store, { entryContext, edits, baseVersion, dryRun: true }),
    prepareActions: turn => prepareTurnActions(store, actionLifecycle, deps, turn),
    bindActions: async (actions) => {
      // Every binding appends to the same conversation, and proposal staging is also guarded per
      // conversation. Run them in turn; any failed intent remains durable for startup recovery.
      const bound: BoundOwnCard[] = [];
      for (const action of actions) {
        const card = await actionLifecycle.bindIntent(action.intent, action.payload).catch(() => null);
        if (card) bound.push({ card, payload: action.payload });
      }
      // Only once every card of the answer is there: one may wait for another made with it.
      await deps.ownCards?.bound(bound);
    },
    ...(summarise ? { summarise } : {}),
    extensions: deps.extensions,
    prepare: async ({ conversationId, runId, attachmentIds, productionId, reviewedSkill }) => {
      // The catalogue can now retain Bench-source cards. Raise before leased metadata reads,
      // so this host's own schema commit cannot stale the first approval in an older world.
      await store.ensureSchemaVersion(WORLD_RESULT_USE_SCHEMA_VERSION, "world-chat-result-use");
      const lease = leases.mint({
        worldId: store.worldId,
        conversationId,
        runId,
        ...(productionId !== undefined ? { productionId } : {}),
        allowedAttachmentIds: attachmentIds,
        extensionTools: deps.extensions?.toolGrants.lease(store, "arke"),
        ...(reviewedSkill ? { reviewedSkill } : {}),
      });
      /*
       * Started, not merely asked for.
       *
       * `leasedUrl` answers null until the server is up, and this was the only authoring flow
       * that never started it — so whether World Chat could look anything up depended on
       * whether some other flow had happened to start it first. Open a world and go straight to
       * a conversation and the agent had no arke-world tools at all: it could not find the sheet
       * behind a name, so it could not target an edit at one, and it said so rather than
       * guessing an id. Every other caller starts the server before taking a URL from it.
       */
      await deps.query.start().catch(() => {
        /* a turn without retrieval is worse than one with it, and better than no turn at all */
      });
      /*
       * The run's reads, reachable (#70 §8.2).
       *
       * Registering the lease with the server is what makes the URL below answer anything: it
       * routes `/mcp/<token>` to this conversation's retrieval and records every receipt against
       * the run that earned it. Without it the address was live and every request 404'd.
       */
      deps.query.attachLease(lease.token, {
        retrieval,
        productionId: lease.productionId,
        onToolsListed: tools => toolDiagnostic({ runId, phase: "catalog", tools }),
        onReceipt: (receipt) => {
          const seen = receipts.get(receipt.runId) ?? [];
          receipts.set(receipt.runId, [...seen, receipt]);
        },
      });
      tokenByRun.set(runId, lease.token);
      // Without a configured app root — a dev or test coordinator — the OS temp directory
      // still satisfies what §8.2 actually requires: somewhere outside the world.
      const cwd = await createRunScratch({ appRoot: deps.scratchRoot, conversationId, runId });
      return { cwd, leaseToken: lease.token };
    },
    release: async ({ conversationId, runId }) => {
      const token = tokenByRun.get(runId);
      if (token) {
        deps.query.detachLease(token);
        deps.query.detachTools?.(token);
        tokenByRun.delete(runId);
      }
      leases.revokeRun(runId);
      images.release(runId); media.release(runId);
      retrieval.forgetRun(runId);
      receipts.delete(runId);
      await removeRunScratch(deps.scratchRoot, conversationId, runId);
    },
    chapterBrief: ({ leaseToken, productionId, chapterId, budgetChars, draft }) => chapterDraftingBrief(
      store.getBundle(), productionId, chapterId, async (tool, args) => {
        const outcome = await retrieval.call(leaseToken, tool, args);
        const seen = receipts.get(outcome.receipt.runId) ?? [];
        receipts.set(outcome.receipt.runId, [...seen, outcome.receipt]);
        return outcome;
      }, budgetChars, draft ? { impliedFacts: false, manuscript: true } : {},
    ),
    checkSetupUpdate: async (update, { draft, receipts }) => {
      assertAdaptableSource(store, update);
      await fenceAdaptableSource(store, update);
      if (draft.adaptation) await store.ensureSchemaVersion(SCREEN_ADAPTATION_DRAFT_SCHEMA_VERSION, "production-setup");
      assertSourceReadForPlan(store.getBundle(), update, draft, receipts);
    },
    setupBrief: ({ leaseToken, draft, budgetChars }) => productionSetupBrief(
      store.getBundle(), draft, async (tool, args) => {
        const outcome = await retrieval.call(leaseToken, tool, args);
        const seen = receipts.get(outcome.receipt.runId) ?? [];
        receipts.set(outcome.receipt.runId, [...seen, outcome.receipt]);
        return outcome;
      }, budgetChars,
    ),
    receiptsFor: (runId) => receipts.get(runId) ?? [],
    cutLookProblem: (actions, runReceipts) => cutLookProblem(store.getBundle(), actions, runReceipts),
    resolveLanguageModel: deps.resolveLanguageModel,
    assertVoiceOwnership: () => store.assertOwnership(),
    createSession: async ({ cwd, runId, model, variant, signal, agent, voiceContext }) => {
      const token = tokenByRun.get(runId);
      const url = token ? (deps.query.leasedUrl(token) ?? undefined) : undefined;
      if (agent === "voice-companion" && !deps.query.attachTools) throw new Error("Scoped voice tools are unavailable.");
      if (agent === "voice-companion" && token) {
        const lease = leases.verify(token);
        if (voiceContext && voiceContext.conversationId !== lease.conversationId) throw new Error("The spoken conversation scope changed.");
        const tools = voiceContext && model ? deps.voiceTools?.({ ...voiceContext, worldId: store.worldId, runId, model, ...(variant ? { variant } : {}) }) : undefined;
        deps.query.attachTools!(token, { tools: tools?.tools ?? [], call: async (name, args) => {
          signal?.throwIfAborted(); leases.verify(token); await store.assertOwnership();
          if (!tools) throw new Error("Background tools are unavailable.");
          return tools.call(name, args);
        } });
      }
      const session = await createPreparedSession(
        deps.adapter!,
        cwd,
        deps.sessionInput({
          ...(url ? { worldQueryUrl: url } : {}),
          ...(model !== undefined ? { model } : {}),
          ...(model !== undefined && variant !== undefined ? { modelVariant: variant } : {}),
          agent: agent ?? "world-builder",
        }),
        { purpose: "world-chat", agent: agent ?? "world-builder" },
        undefined,
        signal,
      );
      if (!agent) { images.start(runId, session.sessionId, signal); media.start(runId, signal ?? store.closingSignal); }
      toolDiagnostic({ runId, phase: "session", sessionId: session.sessionId, configured: url !== undefined });
      return session;
    },
    prepareImages: async ({ leaseToken, attachments: selected }) => {
      const parts: import("@arke-studio/contracts").MessagePart[] = [], descriptions: string[] = [];
      const selectedImages = selected.filter(a => a.kind === "image" || a.kind === "video");
      for (const [index, attachment] of selectedImages.entries()) {
        if (index >= 8) { descriptions.push(`${attachment.id}: unreadable in this message (8-image limit); use view_image to inspect it.`); continue; }
        try {
          const outcome = await retrieval.call(leaseToken, "view_image", { kind: "attachment", id: attachment.id });
          const seen = receipts.get(outcome.receipt.runId) ?? [];
          receipts.set(outcome.receipt.runId, [...seen, outcome.receipt]);
          if (outcome.imageContent) {
            const observation = outcome.receipt.image!;
            const label = `${observation.id}: ${observation.label}${observation.posterOnly ? " (poster frame only; no motion or audio)" : ""}`;
            parts.push({ type: "text", text: label }, ...outcome.imageContent.map(image => ({ type: "image" as const, mimeType: image.mimeType, data: image.data })));
            descriptions.push(`${label}: supplied as image pixels below. Stored text readability does not describe these pixels.`);
          } else descriptions.push(`${attachment.id} (${attachment.fileName}): unreadable. ${JSON.stringify(outcome.result)}`);
        } catch (error) {
          if (error instanceof LeaseDeniedError) throw error;
          descriptions.push(`${attachment.id} (${attachment.fileName}): unreadable. view_image could not prepare these bytes; do not guess their contents.`);
        }
      }
      if (parts.length) await images.validate(leases.verify(leaseToken));
      return { parts, description: descriptions.join("\n") };
    },
    runCheckPlan: async ({ draft, leaseToken }) => {
      const plan = planFor(draft);
      const produced: WorldChatCheckReceipt[] = [];
      /*
       * A call that failed is a check that could not run, not a check nobody asked for.
       *
       * Swallowing the error dropped its receipt, so the category stayed merely *missing* — and
       * missing reads as `partial`, which readiness refuses. The receipt the error carries makes
       * it `unavailable` instead, which deliberately does not block: a broken index is shown to
       * the person and left to their judgement rather than turned into a broken app (§9.4).
       */
      const run = async (tool: string, args: Record<string, unknown>) => {
        try {
          produced.push((await retrieval.call(leaseToken, tool, args)).receipt);
        } catch (err) {
          const receipt = (err as { receipt?: WorldChatCheckReceipt }).receipt;
          if (receipt) produced.push(receipt);
        }
      };

      for (const [category, query] of Object.entries(plan.queries)) {
        await run(category === "sheet-search" ? "search_sheets" : "search_canon", { query });
      }
      for (const target of plan.targets) {
        // Only the world's own entities have a tool to read them. The production records a
        // subject may now name (turn 95's fix) have no `get_entry`/`get_sheet` equivalent, so
        // they are skipped exactly as `world` is rather than reaching a nonexistent call.
        if (target.kind !== "canon" && target.kind !== "sheet") continue;
        const id = target.kind === "canon" ? target.entryId : target.sheetId;
        await run(target.kind === "canon" ? "get_entry" : "get_sheet", { id });
        /*
         * What else touches this entity, when the plan says the answer depends on it.
         *
         * `related-read` is required by `relationship.change` and satisfied by exactly one tool,
         * which nothing here ever called — so every relationship a conversation described stayed
         * `partial` for ever and could not be written. The classification existed, was proposed,
         * reached the rail, and refused with "there is not enough behind it to write it down".
         */
        if (plan.required.includes("related-read")) await run("related", { id });
      }
      // This runner's own world, for the same reason worldContext reads from it: the provider's
      // selection follows whatever the person opened while the turn was still running.
      return { receipts: produced, canonRevision: store.getBundle().meta.canonRevision };
    },
    describeEntry: (context) => describeEntryContext(context, store.getBundle()),
    onTurnFailed: deps.onTurnFailed,
    onProgress: deps.onProgress,
    ...(deps.onTurnSaved ? { onTurnSaved: deps.onTurnSaved } : {}),
    evidenceSources: (messages) => ({
      messages,
      bundle: store.getBundle(),
      // The runner supplies these from the fold: it knows which attachments this run was
      // given, and reading every attachment a conversation ever had would be both wasteful
      // and wrong.
      attachments: [],
      attachmentText: new Map(),
    }),
    readAttachmentText: async (attachment) => {
      // Whole. What reaches the model is the prompt budget's decision, taken against the
      // window with every other section in view — not a per-document cut made before it.
      return attachments.readWholeText(attachment).catch(() => null);
    },
    // Whatever this run pulled through get_attachment_text, so a passage the model paged to is
    // quotable even though the prompt only ever inlined the document's opening.
    attachmentReadsFor: (runId) => retrieval.textReadBy(runId),
    now: () => new Date().toISOString(),
  };
}
