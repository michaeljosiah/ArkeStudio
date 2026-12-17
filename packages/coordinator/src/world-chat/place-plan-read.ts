import { MAX_PLACE_POSITIONS, orderedShots, placePictureStale, productionAspect, shotNudged,
  type WorldBundle } from "@arke-studio/contracts";
import { conversationActionDigest } from "../arke-actions/digest.js";
import { productionReadFence, type ProductionReadRow } from "./production-reads.js";

/** A place read without a scene cannot stand in for the scene read that seeds a first set. */
export const placePlanTargetId = (productionId: string, sheetId: string, sceneId?: string) =>
  `${productionId}:place-plan:${sheetId}${sceneId === undefined ? "" : `:${sceneId}`}`;

/** Null means the requested target is out of reach. An in-scope location without a Plan has a real empty state. */
export function placePlanReadRows(bundle: WorldBundle, productionId: string, sheetId: string, sceneId?: string): ProductionReadRow[] | null {
  const production = bundle.productions.find(p => p.meta.id === productionId);
  const sheet = bundle.sheets.find(s => s.id === sheetId && s.type === "location" && (s.production === undefined || s.production === productionId));
  if (!production || !sheet) return null;
  const scene = sceneId === undefined ? undefined : production.scenes.find(s => s.id === sceneId && s.inherits?.location === sheetId);
  if (sceneId !== undefined && !scene) return null;
  const plan = bundle.placePlans.find(p => p.sheetId === sheetId);
  const sets = plan?.sets ?? scene?.blocking?.sets ?? [];
  const positions = plan?.positions ?? [];
  const seeds: ProductionReadRow[] = [];
  let firstPosition: string | undefined;
  if (!plan && scene) {
    firstPosition = sets.length && production.sceneFiles[scene.id]
      ? "The first position takes this scene's shared set."
      : "This scene has no saved shared set to use yet. Build one on the Stage.";
  } else if (!plan) {
    for (const source of production.scenes) {
      if (source.inherits?.location !== sheetId || !source.blocking?.sets.length || !production.sceneFiles[source.id]) continue;
      seeds.push({ key: `1:seed:${source.id}`, value: { kind: "seed-scene", sceneId: source.id,
        number: source.number, title: source.title, setPieces: source.blocking.sets.length } });
    }
    firstPosition = seeds.length ? "Read this location with a listed seed scene's sceneId to add its first position."
      : "No scene in this production has a saved shared set here yet. Build one on the Stage of a scene set here.";
  }
  const rows: ProductionReadRow[] = [{ key: "0:place", value: {
    kind: "place-plan", productionId, sheetId, name: sheet.name, sceneId: sceneId ?? null, aspect: productionAspect(production.meta),
    state: plan ? "ready" : "uninitialized", setVersion: plan?.version ?? null, setPieces: sets.length,
    positions: positions.length, nextPosition: plan?.next ?? 1, maxPositions: MAX_PLACE_POSITIONS,
    ...(firstPosition ? { firstPosition } : {}),
  } }, ...seeds];
  // A mesh's transform and extents locate it for a camera. Its digest still fences a changed
  // shape, without making a camera edit page through thousands of individual triangle indices.
  sets.forEach(({ vertices, triangles, ...piece }, index) => {
    rows.push({ key: `2:set:${index}`, value: { kind: "set-piece", index, ...piece,
      ...(vertices || triangles ? { mesh: { vertices: vertices?.length ?? 0, triangles: Math.floor((triangles?.length ?? 0) / 3),
        digest: conversationActionDigest({ vertices, triangles }) } } : {}) } });
  });
  if (plan) for (const position of plan.positions) {
    const { pictures, ...camera } = position;
    rows.push({ key: `3:position:${position.n}`, value: { kind: "camera-position", ...camera,
      pictures: (pictures ?? []).map(picture => ({ aspect: picture.aspect, sourceTakeId: picture.sourceTakeId,
        acceptedAt: picture.acceptedAt, stale: placePictureStale(plan, position, picture) })) } });
  }
  if (scene) {
    for (const figure of scene.blocking?.cast ?? [])
      rows.push({ key: `4:cast:${figure.sheetId}`, value: { kind: "cast-mark", ...figure } });
    const byNumber = new Map(positions.map(position => [position.n, position]));
    for (const shot of orderedShots(scene)) {
      const staging = shot.staging;
      if (staging?.position === undefined) continue;
      const position = byNumber.get(staging.position);
      rows.push({ key: `5:shot:${shot.id}`, value: { kind: "shot-position", shotId: shot.id, number: shot.number,
        n: staging.position, status: !position ? "removed" : shotNudged(position, staging) ? "nudged" : "at-position" } });
    }
  }
  return rows;
}

export function placePlanFence(bundle: WorldBundle, productionId: string, sheetId: string, sceneId?: string): string {
  return productionReadFence(placePlanReadRows(bundle, productionId, sheetId, sceneId) ?? []);
}
