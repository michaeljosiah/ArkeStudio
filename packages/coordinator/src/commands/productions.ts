import type { ClientState, ConversationId, DomainEvent, SongSectionsResult } from "@arke-studio/contracts";
import { measureProductionMedia } from "../media/measurement.js";
import type { MediaProbe } from "../media/probe.js";
import { saveProductionNarrative } from "../productions/narrative.js";
import { keepScreenSource } from "../productions/screen-source-review.js";
import { setProductionClipsFrom, setProductionLook } from "../productions/ops.js";
import { handleProductionSetupCommand } from "../productions/setup-command.js";
import { applyProductionSpineCommand } from "../productions/spine.js";
import type { WorldChatRunner } from "../world-chat/run.js";
import type { WorldStore } from "../world/store.js";
import type { CommandContext } from "./context.js";
import type { CommandModule } from "./router.js";

/**
 * A production's spend refreshed, its media measured, its narrative saved, its setup turn run, its
 * song measured, its song clock changed and what its clips are made from set. Each but the last
 * two checks its world itself: the spend refresh is sent on its own and is dropped without a word
 * once its world is no longer shown, and the rest answer a world that is not open in their own
 * words. The spine and clips commands are the router's open-world kind, as are a take's check and
 * a board cut again.
 */
export function productionCommands(ctx: CommandContext, deps: {
  mediaProbe: MediaProbe | null;
  runtimeStop: AbortSignal;
  backgroundWork: Set<Promise<unknown>>;
  shownWorldId: () => string | undefined;
  scheduleProductionSpend(): Promise<void>;
  broadcastSnapshot(options?: { immediate?: boolean }): void;
  worldOpensSettled(): Promise<void>;
  worldChatRunner(store: WorldStore, conversationId: ConversationId): WorldChatRunner;
  refreshConversations(store: WorldStore): Promise<void>;
  openWorldChat(store: WorldStore, conversationId: ConversationId): Promise<void>;
  stillOpen(store: WorldStore): boolean;
  songSections(store: WorldStore, productionId: string): Promise<SongSectionsResult>;
  worldChat: () => ClientState["worldChat"];
  setWorldChat(worldChat: ClientState["worldChat"]): void;
  checkTake(store: WorldStore, productionId: string, takeId: string, options?: { owed?: boolean }): Promise<"checked" | "not-checkable" | "changed">;
  recutBoard(store: WorldStore, productionId: string, takeId: string, requestId?: string): Promise<void>;
}) {
  return {
    "check-take": {
      scope: "open-world",
      async handle(msg, store) {
        // Design turn 287: the take's checks, run again or for a take that landed without them (one
        // filed from the Bench). A refusal throws to the router, which says it under the take's press.
        // Owed, only the items its checks are from before (issue 3452).
        const status = await deps.checkTake(store, msg.productionId, msg.takeId, msg.owed ? { owed: true } : {});
        if (status === "not-checkable") throw new Error("Only a clip of one shot is checked.");
        if (status === "changed") throw new Error("The take changed while it was checked. Check it again.");
      },
    },
    "recut-board": {
      scope: "open-world",
      async handle(msg, store) {
        // Issue 3410: a landed board cut again where its picture cuts, from the press on one of its
        // segments. New segments only, and no choice moves; a refusal throws to the router, which
        // says it under the press, and the snapshot shows the board as it is either way.
        try {
          await deps.recutBoard(store, msg.productionId, msg.takeId);
        } finally {
          if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
        }
      },
    },
    "production-spend-refresh": {
      scope: "any-world",
      async handle(msg) {
        if (deps.shownWorldId() === msg.worldId) await deps.scheduleProductionSpend();
      },
    },
    "measure-production-media": {
      scope: "any-world",
      async handle(msg) {
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) {
          ctx.emit({ at: ctx.nowIso(), type: "media.measured", worldId: msg.worldId, requestId: msg.requestId, result: { status: "failed", reason: "unavailable" } });
          return;
        }
        const work = measureProductionMedia(store, msg.productionId, msg.source, deps.mediaProbe, msg.expectedHash, deps.runtimeStop);
        deps.backgroundWork.add(work);
        try {
          const result = await work;
          if (deps.stillOpen(store)) {
            if (result.status === "measured") await ctx.refreshWorldSnapshot(store.worldId);
            if (deps.stillOpen(store)) ctx.emit({ at: ctx.nowIso(), type: "media.measured", worldId: msg.worldId, requestId: msg.requestId, result });
          }
        } finally { deps.backgroundWork.delete(work); }
      },
    },
    "keep-screen-source": {
      scope: "open-world",
      async handle(msg, store) {
        await keepScreenSource(store, msg);
        if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
      },
    },
    "save-production-narrative": {
      scope: "any-world",
      async handle(msg) {
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) throw new Error("Open this production's world before editing its narrative.");
        await saveProductionNarrative(store, msg.productionId, msg.expectedVersion, msg.narrative);
        await ctx.refreshWorldSnapshot(msg.worldId);
        deps.broadcastSnapshot({ immediate: true });
        ctx.emit({ type: "production-narrative.saved", at: ctx.nowIso(), worldId: msg.worldId,
          productionId: msg.productionId, requestId: msg.requestId });
      },
    },
    "spine-command": {
      scope: "open-world",
      async handle(msg, store) {
        // Use as the song (#3088): the authority Arke's audio-spine card applies, so the person's
        // press passes the card's checks — this production's track, known to carry sound and
        // measured, every marker and anchor inside it, and the revision it was composed against.
        // A refusal throws to the router, which says it on the toaster under this request.
        try {
          await applyProductionSpineCommand(store, msg, { source: "studio", requestId: msg.requestId });
        } finally {
          if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
        }
      },
    },
    "set-production-clips": {
      scope: "open-world",
      async handle(msg, store) {
        // What the production's clips are made from (issue 3185): a refusal throws to the router,
        // which says it under this request, and the snapshot shows the production unchanged.
        try {
          await setProductionClipsFrom(store, msg.productionId, msg.clipsFrom);
        } finally {
          if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
        }
      },
    },
    "set-production-look": {
      scope: "open-world",
      async handle(msg, store) {
        // The production's look (design turn 288a), whole, as Production settings shows it. A refusal
        // throws to the router, which says it under this request; the snapshot shows the look as it is.
        try {
          await setProductionLook(store, msg.productionId, msg.look);
        } finally {
          if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
        }
      },
    },
    "song-sections": {
      scope: "any-world",
      async handle(msg) {
        // Where the song changes (#3099), for the Cut's offer. Answered in its own event, measured
        // or not, so the window that asked is never left waiting on a world that has closed. It
        // reads the song and writes nothing; a mark reaches the spine only as a spine command.
        const answer = (result: SongSectionsResult) => ctx.emit({ at: ctx.nowIso(), type: "song.sections", worldId: msg.worldId,
          productionId: msg.productionId, requestId: msg.requestId, result });
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) { answer({ status: "unavailable", reason: "That world is no longer open." }); return; }
        const work = deps.songSections(store, msg.productionId);
        deps.backgroundWork.add(work);
        try { answer(await work); } finally { deps.backgroundWork.delete(work); }
      },
    },
    "production-setup": {
      scope: "any-world",
      async handle(msg) {
        // A setup turn is a World Chat run like any other, and recovery repairs setups too.
        await deps.worldOpensSettled();
        const store = ctx.openStore();
        try {
          if (!store || store.worldId !== msg.worldId) throw new Error("Open the world this production setup belongs to.");
          const state = await handleProductionSetupCommand(store, msg,
            () => deps.worldChatRunner(store, msg.setupId),
            async id => { await deps.refreshConversations(store); await deps.openWorldChat(store, id); });
          if (!deps.stillOpen(store)) return;
          await ctx.refreshWorldSnapshot(msg.worldId);
          await deps.refreshConversations(store);
          if (state.status === "discarded") deps.setWorldChat(null);
          else await deps.openWorldChat(store, msg.setupId);
          ctx.emit({ type: "production-setup.result", at: ctx.nowIso(), worldId: msg.worldId,
            setupId: msg.setupId, requestId: msg.requestId, state });
          deps.broadcastSnapshot();
        } catch (error) {
          let detail = error instanceof Error ? error.message : "This production setup could not be updated.";
          let state: Extract<DomainEvent, { type: "production-setup.result" }>["state"];
          // A refusal can reset review or leave an uncertain creation locked. Publish the
          // durable state before answering so the rail cannot offer actions from the old review.
          if (store && store.worldId === msg.worldId && deps.stillOpen(store) && !store.isClosed()) {
            try {
              await ctx.refreshWorldSnapshot(msg.worldId);
              await deps.refreshConversations(store);
              await deps.openWorldChat(store, msg.setupId);
              const workspace = deps.worldChat();
              if (workspace?.conversationId === msg.setupId) state = workspace.productionSetup;
            } catch {
              detail += " Reopen this setup to refresh its current state.";
            }
          }
          ctx.emit({ type: "production-setup.result", at: ctx.nowIso(), worldId: msg.worldId,
            setupId: msg.setupId, requestId: msg.requestId, state, detail });
        }
      },
    },
  } satisfies CommandModule;
}
