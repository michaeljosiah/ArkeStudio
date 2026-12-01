import type { ConversationId, FrameRunState, WorldChatSummary } from "@arke-studio/contracts";
import { serialiseSceneConversation } from "../bench/outcome.js";
import type { WorldStore } from "../world/store.js";
import { conversationDir, WorldChatStore } from "../world-chat/store.js";
import { FRAME_RUN_OUTCOME_SCHEMA_VERSION } from "../world/commit.js";

/**
 * Where a run's narration lives, and whether this call is what put it there. Every emit of a
 * terminal run asks, so most answers find it already written: those changed nothing, and the
 * caller has nothing to publish for them (issue 3167).
 */
export interface FrameRunOutcomeRecord {
  conversationId: ConversationId;
  recorded: boolean;
}

/** Append one terminal frame-run narration to its scene's Arke thread. */
export async function recordFrameRunOutcome(
  store: WorldStore,
  state: FrameRunState,
): Promise<FrameRunOutcomeRecord> {
  if (state.status !== "completed" && state.status !== "cancelled") {
    throw new Error("only a terminal frame run has an outcome");
  }
  // Asked first of the logs alone (issue 3441). Every open asks once per finished run, and so does
  // every listing, and nearly every answer is that the narration is already there. Asked through
  // the gate, each answer rediscovered every conversation twice: the owner's world, with 250
  // finished runs, spent twelve minutes of each open on it, holding the gate all the while. Only a
  // narration found whole in its thread's log ends here; anything else asks again under the gate,
  // which decides as it always has.
  const recorded = await alreadyRecorded(store, state);
  if (recorded !== null) return { conversationId: recorded, recorded: false };
  // The schema commit must precede ownership: ensureSchemaVersion enters the store queue itself.
  // A close between the two phases is then refused by the write gate before conversation bytes move.
  await store.ensureSchemaVersion(FRAME_RUN_OUTCOME_SCHEMA_VERSION, "frame-run-outcome");
  // Only the conversation log moves, which the scan never reads (issue 1840). ownedWrite's full
  // rescan was paid on every call, and listing a production's runs asks once per past run, so
  // each listing held the write gate a frame-run start waits on for a scan per run (issue 3167).
  return store.operationalWrite(() =>
    serialiseSceneConversation(
      store.dir,
      state.productionId,
      state.run.sceneId,
      () => recordFrameRunOutcomeUnserialised(store, state),
    ),
  );
}

const outcomeRequest = (state: FrameRunState) => `frame-run-outcome:${state.run.id}`;

/** The scene's threads a run narrates into, newest first: the same choice under the gate or not. */
function matchingThreads(summaries: readonly WorldChatSummary[], state: FrameRunState): WorldChatSummary[] {
  const run = state.run;
  return summaries
    .filter(
      (summary) => {
        const context = summary.entryContext;
        if (context === undefined || !("sceneId" in context) || context.productionId !== state.productionId || context.sceneId !== run.sceneId) return false;
        const shotId = "shotId" in context ? context.shotId : undefined;
        return shotId === undefined || run.steps.some(step => step.updateShotIds.includes(shotId));
      },
    )
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

/**
 * The thread that already holds this run's narration, from the store's conversation rows and the
 * logs' bytes, or null. A thread the rows do not know yet, or a line still being written, reads as
 * not found, never as found, so the worst a stale row costs is the gated path below.
 */
async function alreadyRecorded(store: WorldStore, state: FrameRunState): Promise<ConversationId | null> {
  // A closing world is refused below, as it was before anything was asked without the gate.
  if (store.isClosed()) return null;
  for (const summary of matchingThreads(store.getBundle().conversations, state)) {
    if (await new WorldChatStore(conversationDir(store.dir, summary.id)).hasRequest(outcomeRequest(state))) return summary.id;
  }
  return null;
}

async function recordFrameRunOutcomeUnserialised(
  store: WorldStore,
  state: FrameRunState,
): Promise<FrameRunOutcomeRecord> {
  const run = state.run;
  const requestId = outcomeRequest(state);
  const matching = matchingThreads((await store.discoverConversations()).summaries, state);

  for (const summary of matching) {
    const log = new WorldChatStore(conversationDir(store.dir, summary.id));
    const { events } = await log.read();
    if (events.some((event) => event.requestId === requestId)) return { conversationId: summary.id, recorded: false };
  }

  let conversationId = matching.find((summary) => summary.status !== "archived")?.id;
  if (conversationId === undefined) {
    conversationId = `cv_${run.id.slice(3)}` as ConversationId;
    const production = store.getBundle().productions.find((candidate) => candidate.meta.id === state.productionId);
    const scene = production?.scenes.find((candidate) => candidate.id === run.sceneId);
    const log = new WorldChatStore(conversationDir(store.dir, conversationId));
    await log.create(conversationId, store.now());
    await log.append(
      {
        type: "conversation.created",
        title: `Arke · Scene ${scene?.number ?? run.sceneId}`,
        entryContext: { kind: "scene", productionId: state.productionId, sceneId: run.sceneId },
      },
      { at: store.now(), requestId: `frame-run-outcome-thread:${run.id}` },
    );
  }

  const suffix = run.id.slice(3);
  await new WorldChatStore(conversationDir(store.dir, conversationId)).append(
    {
      type: "frame-run.outcome-recorded",
      message: {
        id: `msg_${suffix}`,
        turnId: `turn_${suffix}`,
        role: "studio",
        text: frameRunNarration(state),
        attachmentIds: [],
        createdAt: store.now(),
      },
      report: { runId: run.id, productionId: state.productionId, sceneId: run.sceneId },
    },
    { at: store.now(), requestId },
  );
  return { conversationId, recorded: true };
}

function frameRunNarration(state: FrameRunState): string {
  const filed = `${state.filedShots} shot${state.filedShots === 1 ? "" : "s"}`;
  if (state.status === "cancelled") {
    return state.filedShots === 0
      ? "The frame run was cancelled before any frames were filed."
      : `The frame run was cancelled after filing frames for ${filed}.`;
  }
  if (state.failedShots > 0) {
    const failed = `${state.failedShots} shot${state.failedShots === 1 ? "" : "s"}`;
    return state.filedShots === 0
      ? `The frame run finished with ${failed} still needing another try.`
      : `The frame run finished with frames filed for ${filed} and ${failed} still needing another try.`;
  }
  if (state.supersededShots > 0) {
    const preserved = `${state.supersededShots} newer frame${state.supersededShots === 1 ? "" : "s"}`;
    return state.filedShots === 0
      ? `The frame run finished and left ${preserved} in place.`
      : `The frame run finished with frames filed for ${filed} and ${preserved} left in place.`;
  }
  return state.filedShots === 0
    ? "The frame run finished without filing a frame."
    : `The frame run finished with frames filed for ${filed}.`;
}
