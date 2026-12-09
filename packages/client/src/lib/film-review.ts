import { orderedShots, type ProductionBundle, type Shot, type Take } from "@arke-studio/contracts";
import { reviewableTakesForShot } from "./selectors.js";

export interface FilmReviewTarget {
  scene: ProductionBundle["scenes"][number];
  shot: Shot;
  take: Take;
}

export function filmReviewTargets(production: ProductionBundle) {
  const targets = new Map<string, FilmReviewTarget>();
  for (const scene of production.scenes) {
    for (const shot of orderedShots(scene)) {
      for (const take of reviewableTakesForShot(production, shot.id)) {
        if (!targets.has(take.id)) targets.set(take.id, { scene, shot, take });
      }
    }
  }
  return targets;
}

export function filmReviewQuery({ scene, shot, take }: FilmReviewTarget): string {
  return "?" + new URLSearchParams({ view: "review", scene: scene.id, shot: shot.id, take: take.id });
}
