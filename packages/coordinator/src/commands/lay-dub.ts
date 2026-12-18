import type { ClientState, DomainEvent, Job, ModelManifest } from "@arke-studio/contracts";
import { describeCoordinatorError } from "../errors/user-message.js";
import type { MediaProbe } from "../media/probe.js";
import { layDubOnCut, type LayDubResult } from "../productions/lay-dub.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import type { FfmpegRunner } from "../takes/export.js";
import type { WorldStore } from "../world/store.js";
import type { CommandContext } from "./context.js";
import type { CommandModule } from "./router.js";

type DubLaid = Extract<DomainEvent, { type: "dub.laid" }>;

/**
 * Lay on Cut (design turn 294, step 5): a scene's dub split, priced first and then run against the
 * token quoted, and its voices, effects and room laid on the Cut as one timeline revision. Every press
 * is answered with its own `dub.laid` by requestId, as Remove music answers with `clip.music`, so a
 * closed world is said here rather than refused by the router (`any-world`).
 */
export function layDubCommands(ctx: Pick<CommandContext, "openStore" | "emit" | "nowIso" | "refreshWorldSnapshot">, deps: {
  manifest: () => ModelManifest | null | undefined;
  app: () => ClientState["app"];
  ffmpeg: FfmpegRunner | null;
  mediaProbe: MediaProbe | null;
  enqueue: (requestId: string, input: EnqueueInput) => Promise<{ jobIds: string[]; reason?: string }>;
  waitForJob: (jobId: string, signal?: AbortSignal) => Promise<Job>;
  jobs: () => readonly Job[];
  stillOpen: (store: WorldStore) => boolean;
  /** Aborts as the Studio stops: a press waiting on a split lets its command end. */
  stopping: AbortSignal;
}) {
  // The presses under way, so a second press on the same dub joins the first.
  const running = new Map<string, Promise<LayDubResult>>();
  return {
    "lay-dub-on-cut": {
      scope: "any-world",
      async handle(msg) {
        const ids = { worldId: msg.worldId, productionId: msg.productionId, sceneId: msg.sceneId, requestId: msg.requestId };
        const say = (result: Omit<DubLaid, "at" | "type" | keyof typeof ids>) => ctx.emit({ at: ctx.nowIso(), type: "dub.laid", ...ids, ...result });
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) return say({ disposition: "refused", reason: "That world is not open" });
        try {
          const result = await layDubOnCut(store, msg.productionId, {
            sceneId: msg.sceneId,
            ...(msg.quoteOnly !== undefined ? { quoteOnly: msg.quoteOnly } : {}),
            ...(msg.quoteToken !== undefined ? { quoteToken: msg.quoteToken } : {}),
          }, {
            worldId: msg.worldId, models: deps.manifest()?.models ?? [], ffmpeg: deps.ffmpeg, mediaProbe: deps.mediaProbe,
            unavailable: (model) => {
              const app = deps.app();
              if (app.models.disabled.includes(model.id)) return `${model.displayName} is turned off in AI models`;
              const runtime = app.providers.find(provider => provider.id === model.provider);
              const refused = runtime?.probes.find(probe => probe.capability === "sound-separation" && !probe.available);
              if (!runtime?.configured || runtime.fault !== null || runtime.validation !== "valid" || refused) return refused?.reason ?? "fal is not ready. Check it in Settings";
              return null;
            },
            enqueue: async (input) => {
              const queued = await deps.enqueue(msg.requestId, input);
              if (queued.jobIds[0] === undefined) throw new Error(queued.reason ?? "The split could not be queued");
              return queued.jobIds[0];
            },
            waitForJob: deps.waitForJob,
            jobs: (match) => deps.jobs().filter(match),
            onRunning: () => say({ disposition: "running" }),
            signal: AbortSignal.any([store.closingSignal, deps.stopping]),
            running,
          });
          // Only while this world is still the open one: a split finishing after the author moved on never reopens the world they left.
          if (result.disposition === "made" && deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
          say(result);
        } catch (error) {
          say({ disposition: "refused", reason: describeCoordinatorError(error) });
          if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
        }
      },
    },
  } satisfies CommandModule;
}
