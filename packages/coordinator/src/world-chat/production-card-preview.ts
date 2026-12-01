import { DEFAULT_AUDIO_DRAMA_PLAN, buildRenderPlan, PRESETS, productionShape, productionFrameRate, sceneCommandBatchCandidate, sendCopyFrame,
  type Production, type ProductionCardPreview, type WorldBundle, type WorldChatPreparedAction } from "@arke-studio/contracts";
import { sceneActionCommands } from "./action-sequencing.js";
import { sceneCommandFrom } from "../productions/scene-commands.js";

/** Renderable records come from the same frozen candidate the authority will execute. */
export function productionCardPreview(world: WorldBundle, payload: WorldChatPreparedAction): ProductionCardPreview | undefined {
  if (payload.kind === "world-chat-production-create") {
    const plan = payload.plan;
    return metadataPreview(world, plan.production, plan.series.operation === "none" ? null : plan.series.record.title,
      plan.initialSeason ? "Season" : null, productionShape(plan.production).isAudioDrama
        // An audio drama counts the episodes of the plan it is created holding (SPEC-057 D-2).
        ? plan.initialContent?.audioDrama?.plan.episodes ?? DEFAULT_AUDIO_DRAMA_PLAN.episodes
        : plan.initialContent?.episodes.length ?? plan.initialSeason?.defaults?.episodeCount ?? 0);
  }
  if (payload.kind === "world-chat-production-metadata") {
    const current = world.productions.find(p => p.meta.id === payload.action.productionId);
    if (!current) throw new Error("The production preview is unavailable.");
    // A look cleared with null is absent on the record (design turn 287).
    const { look, ...changes } = payload.action.changes;
    const meta = { ...current.meta, ...changes, ...(changes.productionKind !== undefined ? { kind: changes.productionKind ?? undefined } : {}),
      ...(look !== undefined ? { look: look ?? undefined } : {}) };
    const series = changes.seriesId === undefined ? world.series.find(s => s.seasons.includes(meta.id)) : world.series.find(s => s.id === changes.seriesId);
    return metadataPreview(world, meta, series?.title ?? null, current.season ? "Season" : null, current.episodes.length);
  }
  if (payload.kind === "world-chat-production-scene-command") {
    const before = payload.scenePlan?.before ?? world.productions.find(p => p.meta.id === payload.action.productionId)?.scenes.find(s => s.id === payload.action.sceneId);
    if (!before) throw new Error("The scene preview is unavailable.");
    const after = payload.scenePlan?.after ?? sceneCommandBatchCandidate(world, payload.action.productionId, before,
      sceneActionCommands(payload.action).map(sceneCommandFrom));
    return { kind: "scene", before, after };
  }
  if (payload.kind === "world-chat-production-board-compile" || payload.kind === "world-chat-production-board-export" ||
      payload.kind === "world-chat-production-stage-construct" || payload.kind === "world-chat-production-stage-playblast") {
    const scene = world.productions.find(p => p.meta.id === payload.action.productionId)?.scenes.find(s => s.id === payload.action.sceneId);
    if (!scene) throw new Error("The scene preview is unavailable.");
    return { kind: "scene", before: scene, after: scene };
  }
  if (payload.kind === "world-chat-production-cut-export") {
    const production = world.productions.find(p => p.meta.id === payload.action.productionId);
    if (!production) throw new Error("The export preview is unavailable.");
    const action = payload.action;
    const episodeId = action.scope.kind === "episode" ? action.scope.episodeId : null;
    // A stretch's plan is the stretch (issue 3427): its duration below is the stretch's own.
    const plan = buildRenderPlan({ production, artifacts: world.artifacts, timeline: production.timeline, scope: action.scope, preset: action.preset,
      ...(action.subtitles ? { subtitles: action.subtitles } : {}) });
    // A copy that fits a size is the film's picture made smaller: the card names the frame it is made at.
    const frame = PRESETS[action.preset];
    const shown = action.fitsInMb === undefined ? frame : sendCopyFrame(frame.width, frame.height);
    // The song's length stands in for the whole film's alone, never for a stretch's.
    return { kind: "export", preset: action.preset, durationSec: plan.ok ? plan.plan.totalSec : production.spine && action.scope.kind !== "range" ? world.artifacts.find(a => a.id === production.spine?.trackArtifactId)?.mediaInfo?.durationSec ?? null : null,
      subtitles: action.subtitles ? `${action.subtitles.mode} · ${action.subtitles.trackId}${action.subtitles.sidecar ? ` · ${action.subtitles.sidecar}` : ""}` : "None",
      dimensions: `${shown.width} × ${shown.height}`, frameRate: productionFrameRate(production.meta),
      scope: episodeId ? `Episode ${production.episodes.find(e => e.id === episodeId)?.title ?? episodeId}`
        : action.scope.kind === "range" ? `Frames ${action.scope.startFrame} to ${action.scope.endFrame}` : "Complete production",
      ...(action.fitsInMb !== undefined ? { fitsInMb: action.fitsInMb } : {}) };
  }
  return undefined;
}

function metadataPreview(world: WorldBundle, meta: Production, series: string | null, season: string | null, episodes: number): ProductionCardPreview {
  const shape = productionShape(meta);
  return { kind: "production", title: meta.title, medium: shape.medium, productionKind: shape.kind,
    aspect: meta.aspect ?? "16:9", frameRate: productionFrameRate(meta), series, season, episodes,
    style: meta.styleOverride ?? world.artDirection?.description ?? null, model: meta.models?.llm ?? null };
}
