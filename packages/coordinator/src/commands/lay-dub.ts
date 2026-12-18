import type { ClientState, DomainEvent, DubCheck, Job, ModelManifest } from "@arke-studio/contracts";
import { describeCoordinatorError } from "../errors/user-message.js";
import type { AgentMediaTools } from "../media/agent-media-tools.js";
import type { MediaProbe } from "../media/probe.js";
import { checkSceneDub, dubCheckKey, moveDubEffect } from "../productions/dub-check.js";
import { renderSceneWatch } from "../productions/scene-watch.js";
import { layDubOnCut, type LayDubResult } from "../productions/lay-dub.js";
import type { EnqueueInput } from "../queue/dispatcher.js";
import type { FfmpegRunner } from "../takes/export.js";
import type { WorldStore } from "../world/store.js";
import type { CommandContext } from "./context.js";
import type { CommandModule } from "./router.js";

type DubLaid = Extract<DomainEvent, { type: "dub.laid" }>;
type DubChecked = Extract<DomainEvent, { type: "dub.checked" }>;
type DubMoved = Extract<DomainEvent, { type: "dub.moved" }>;
type SceneWatch = Extract<DomainEvent, { type: "scene.watch" }>;
/** The checks kept, by what they are of, so reopening the Sound view measures nothing again. */
const CHECKS_KEPT = 24;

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
  /** The checks after a dub measure on this machine: without the media tools there are none. */
  agentMediaTools?: AgentMediaTools | null;
  /** The Studio's own transcriber, when one is set up: the words are checked only then. */
  transcriber?: () => ((wav: Uint8Array, signal: AbortSignal) => Promise<string>) | undefined;
}) {
  const checks = new Map<string, Promise<DubCheck | null>>();
  // A Watch drawing under way, by world, production, scene and mode: a second press joins it.
  const watching = new Map<string, Promise<{ file: string }>>();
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
    "watch-scene-sound": {
      scope: "any-world",
      async handle(msg) {
        const ids = { worldId: msg.worldId, productionId: msg.productionId, sceneId: msg.sceneId, mode: msg.mode, requestId: msg.requestId };
        const say = (result: Omit<SceneWatch, "at" | "type" | keyof typeof ids>) => ctx.emit({ at: ctx.nowIso(), type: "scene.watch", ...ids, ...result });
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) return say({ reason: "That world is not open" });
        if (!deps.ffmpeg) return say({ reason: "Watch needs the Studio's media tools" });
        const key = JSON.stringify([msg.worldId, msg.productionId, msg.sceneId, msg.mode]);
        try {
          let run = watching.get(key);
          if (run === undefined) {
            run = renderSceneWatch(store, msg.productionId, msg.sceneId, msg.mode, deps.ffmpeg, AbortSignal.any([store.closingSignal, deps.stopping]));
            watching.set(key, run);
            void run.finally(() => { if (watching.get(key) === run) watching.delete(key); }).catch(() => {});
          }
          say(await run);
        } catch (error) {
          say({ reason: describeCoordinatorError(error) });
        }
      },
    },
    "move-dub-effect": {
      scope: "any-world",
      async handle(msg) {
        const ids = { worldId: msg.worldId, productionId: msg.productionId, sceneId: msg.sceneId, spotId: msg.spotId, requestId: msg.requestId };
        const say = (result: Omit<DubMoved, "at" | "type" | keyof typeof ids>) => ctx.emit({ at: ctx.nowIso(), type: "dub.moved", ...ids, ...result });
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) return say({ reason: "That world is not open" });
        const tools = deps.agentMediaTools;
        if (!tools) return say({ reason: "Moving a sound needs the Studio's media tools" });
        try {
          const moved = await moveDubEffect(store, msg.productionId, msg.sceneId, msg.spotId, msg.back === true,
            { tools, signal: AbortSignal.any([store.closingSignal, deps.stopping]) });
          if (deps.stillOpen(store)) await ctx.refreshWorldSnapshot(msg.worldId);
          say(moved);
        } catch (error) {
          say({ reason: describeCoordinatorError(error) });
        }
      },
    },
    "check-dub": {
      scope: "any-world",
      async handle(msg) {
        const ids = { worldId: msg.worldId, productionId: msg.productionId, sceneId: msg.sceneId, requestId: msg.requestId };
        const say = (result: Omit<DubChecked, "at" | "type" | keyof typeof ids>) => ctx.emit({ at: ctx.nowIso(), type: "dub.checked", ...ids, ...result });
        const store = ctx.openStore();
        if (!store || store.worldId !== msg.worldId) return say({ reason: "That world is not open" });
        const tools = deps.agentMediaTools;
        if (!tools) return say({ reason: "The checks need the Studio's media tools" });
        const transcribe = deps.transcriber?.();
        try {
          const key = dubCheckKey(store, msg.productionId, msg.sceneId, transcribe !== undefined);
          if (key === null) return say({});
          let run = checks.get(key);
          if (run === undefined) {
            run = checkSceneDub(store, msg.productionId, msg.sceneId, { tools, mediaProbe: deps.mediaProbe,
              ...(transcribe ? { transcribe } : {}), signal: AbortSignal.any([store.closingSignal, deps.stopping]) });
            checks.set(key, run);
            // A check that failed is measured again next time; the oldest kept goes first.
            run.catch(() => { if (checks.get(key) === run) checks.delete(key); });
            while (checks.size > CHECKS_KEPT) checks.delete(checks.keys().next().value!);
          }
          const check = await run;
          say(check === null ? {} : { check });
        } catch (error) {
          say({ reason: describeCoordinatorError(error) });
        }
      },
    },
  } satisfies CommandModule;
}
