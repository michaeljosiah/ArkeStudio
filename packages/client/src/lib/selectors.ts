import { useEffect } from "react";
import { orderedShots, type ProductionBundle, type Sheet, type Shot, type WorldBundle } from "@arke-studio/contracts";
import { openWorld, useConnection, useWorld } from "./store.js";
import type { TakeDecision } from "../domain/domain.js";

export type PendingEpisode = { id: string; title: string; order: number | null };

/**
 * Episodes staged in a proposal but not yet accepted (turn 92): a wrap-up writes one of these
 * before it is an episode on disk, so anything computing the next free order has to include it
 * too, or two paths can hand out the same order to two different episodes (issue 947).
 */
export function pendingEpisodes(
  world: WorldBundle | null,
  prodId: string | undefined,
  production: ProductionBundle | null,
): PendingEpisode[] {
  const stems = new Set(Object.values(production?.episodeFiles ?? {}));
  const prefix = `productions/${prodId}/episodes/`;
  return (world?.proposals ?? []).flatMap((sp) =>
    sp.proposal.targets.flatMap((t) => {
      // Prefix and suffix rather than a built pattern: a production id interpolated into a
      // regular expression is a pattern the caller did not write, and `\.` inside a template
      // literal is just a dot, so the escape that looked like it was there never was.
      if (!t.path.startsWith(prefix) || !t.path.endsWith(".json")) return [];
      const stem = t.path.slice(prefix.length, -".json".length);
      if (stem.length === 0 || stem.includes("/") || stems.has(stem)) return [];
      // The gate labels its review fields for reading — "Title", "Order" — so they are matched
      // case-insensitively rather than by the record's own key names.
      const fields = sp.review?.targets.flatMap((rt) => rt.fields) ?? [];
      const field = (name: string) => fields.find((f) => f.field.toLowerCase() === name)?.proposed;
      const title = field("title") ?? sp.proposal.summary;
      const order = Number(field("order") ?? Number.NaN);
      return [{ id: sp.proposal.id, title, order: Number.isFinite(order) ? order : null }];
    }),
  );
}

/** The next free episode order, counting both written episodes and ones staged but not yet accepted. */
export function nextEpisodeOrder(
  world: WorldBundle | null,
  prodId: string | undefined,
  production: ProductionBundle | null,
): number {
  const episodes = production?.episodes ?? [];
  return Math.max(0, ...episodes.map((e) => e.order), ...pendingEpisodes(world, prodId, production).map((e) => e.order ?? 0)) + 1;
}

/** Ask the coordinator for the routed world whenever the open one differs. */
export function useOpenWorldGuard(worldId: string | undefined): WorldBundle | null {
  const connection = useConnection();
  const world = useWorld();
  useEffect(() => {
    if (!worldId || connection !== "open") return;
    if (world?.meta.worldId !== worldId) openWorld(worldId);
  }, [worldId, connection, world?.meta.worldId]);
  return world && world.meta.worldId === worldId ? world : null;
}

export function useSheet(worldId: string | undefined, sheetId: string | undefined): Sheet | null {
  const world = useOpenWorldGuard(worldId);
  return world?.sheets.find((s) => s.id === sheetId) ?? null;
}

export function useProduction(
  worldId: string | undefined,
  productionId: string | undefined,
): { world: WorldBundle | null; production: ProductionBundle | null } {
  const world = useOpenWorldGuard(worldId);
  return {
    world,
    production: world?.productions.find((p) => p.meta.id === productionId) ?? null,
  };
}

/** Latest review decision per take — later reviews.jsonl lines win (§2.3.6). */
export function takeDecisions(production: ProductionBundle): Record<string, TakeDecision> {
  const map: Record<string, TakeDecision> = {};
  for (const take of production.takes) map[take.id] = "pending";
  for (const review of production.reviews) {
    map[review.takeId] = review.decision === "accept" ? "accepted" : "rejected";
  }
  return map;
}

type Artifacts = WorldBundle["artifacts"];
const artifactsById = new WeakMap<Artifacts, Map<string, Artifacts[number]>>();

/** An artifact by id from an index built once per artifacts array, for lookups inside a loop (issue 2783). */
export function artifactById(artifacts: Artifacts, id: string | null | undefined): Artifacts[number] | undefined {
  if (id === null || id === undefined) return undefined;
  let index = artifactsById.get(artifacts);
  if (index === undefined) {
    index = new Map(artifacts.map((artifact) => [artifact.id, artifact]));
    artifactsById.set(artifacts, index);
  }
  return index.get(id);
}

type Takes = ProductionBundle["takes"];
const takesByShot = new WeakMap<Takes, Map<string, Takes>>();

/**
 * A shot's takes, from an index built once per takes array. Structural sharing keeps the array
 * the same object until a take changes, and this filtered every take for every shot on every
 * render, 17 callers deep through `acceptedTakeId` (issue 2783). The list is shared: copy it
 * before sorting or reversing.
 */
export function takesForShot(production: ProductionBundle, shotId: string): Takes {
  let index = takesByShot.get(production.takes);
  if (index === undefined) {
    index = new Map();
    for (const take of production.takes) {
      if (take.boardSheetParent === true || (take.kind === "clip" && take.segment === undefined && take.coversShots.length > 1)) continue;
      for (const shot of new Set(take.coversShots)) {
        const list = index.get(shot);
        if (list === undefined) index.set(shot, [take]);
        else list.push(take);
      }
    }
    takesByShot.set(production.takes, index);
  }
  return index.get(shotId) ?? [];
}

type Scenes = ProductionBundle["scenes"];
const shotsByScenes = new WeakMap<Scenes, Map<string, Shot>>();

export function shotById(production: Pick<ProductionBundle, "scenes"> | null | undefined, shotId: string | undefined): Shot | null {
  if (!production || shotId === undefined) return null;
  let index = shotsByScenes.get(production.scenes);
  if (index === undefined) {
    index = new Map();
    for (const scene of production.scenes) {
      let shots;
      try { shots = orderedShots(scene); } catch { continue; }
      for (const shot of shots) index.set(shot.id, shot);
    }
    shotsByScenes.set(production.scenes, index);
  }
  return index.get(shotId) ?? null;
}


/**
 * A shot's number as its scene shows it, the shot's own `number` (the scene's rows and the Takes view
 * print it; it need not start at 1); null for a shot the production no longer holds. An id is not a
 * number: Gold on Gold's fifteenth shot is `sh_499`, and the Generate bench, the dashboard and the
 * editor's inspector called it "Shot 499" (0.5.141).
 */
export function shotNumberOf(production: Pick<ProductionBundle, "scenes"> | null | undefined, shotId: string): number | null {
  return shotById(production, shotId)?.number ?? null;
}

/** "shot 15" by its place in its scene, or by its id's own digits for a shot no scene holds. */
export function shotLabel(production: Pick<ProductionBundle, "scenes"> | null | undefined, shotId: string, word = "shot"): string {
  return `${word} ${shotNumberOf(production, shotId) ?? shotId.replace(/^sh_/, "")}`;
}

/** The ordered takes the review grid can show, shared with the editor's take numbering. */
export function reviewableTakesForShot(production: ProductionBundle, shotId: string) {
  return takesForShot(production, shotId).filter(
    (take) => mediaTakeFor(production, take) !== null || take.completedAt === undefined,
  );
}

/** The take that owns the bytes for a selectable take; pass segments own only a time range. */
export function mediaTakeFor(
  production: Pick<ProductionBundle, "takes">,
  take: ProductionBundle["takes"][number],
): (ProductionBundle["takes"][number] & { media: string }) | null {
  const passTakeId = take.segment?.passTakeId;
  const mediaTake = passTakeId === undefined
    ? take
    : production.takes.find((candidate) => candidate.id === passTakeId);
  return mediaTake?.media === undefined
    ? null
    : mediaTake as ProductionBundle["takes"][number] & { media: string };
}

export function acceptedTakeId(production: ProductionBundle, shotId: string): string | null {
  const accepted = production.selections[shotId]?.acceptedTakeId ?? null;
  return accepted !== null && takesForShot(production, shotId).some((take) => take.id === accepted)
    ? accepted
    : null;
}

/** The day-one/established split the production dashboard renders (§8.2). */
export function isDayOne(production: ProductionBundle): boolean {
  /*
   * What makes a production started is anything the gate has written to it, which for an episodic
   * one is its season and its episodes long before it is ever a scene (turn 93). Counting scenes,
   * takes and chapters alone left a season with a question, an ending and three written episodes
   * still opening on "Nothing written yet" — offering to shape the thing that had just been
   * shaped, while the Season screen next door said 3 written.
   */
  return (
    production.scenes.length === 0 &&
    production.takes.length === 0 &&
    production.chapters.length === 0 &&
    production.episodes.length === 0 &&
    production.season?.question === undefined &&
    production.season?.ending === undefined
  );
}
