import { createHash } from "node:crypto";
import { access, mkdir, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  buildFfmpegArgs, buildRenderPlan, migrateLegacyCut, originalSoundTimeline, sceneDubSet, ulid,
} from "@arke-studio/contracts";
import { graphInFile, type FfmpegRunner } from "../takes/export.js";
import { fromPortable, toExtendedLength } from "../world/paths.js";
import type { WorldStore } from "../world/store.js";
import { dubLanesOf } from "./dub-check.js";
import { sceneBoardFor } from "./scene-dub.js";

/*
 * Watch (design turn 294d; SPEC-036 R-57): the scene's stretch of the Cut drawn on this machine to be
 * watched in the Sound view, with its dub as the Cut plays it (Dub), or with the takes' own sound in
 * its place (Original). The Cut is never changed: Original is drawn from a copy with the dub's lanes
 * taken off and the takes unmuted. It is drawn at the review size, and kept until the scene's Cut
 * changes, so a second Watch of the same stretch plays at once.
 */

export type WatchMode = "dub" | "original";

export async function renderSceneWatch(store: WorldStore, productionId: string, sceneId: string, mode: WatchMode,
  runner: FfmpegRunner, signal: AbortSignal): Promise<{ file: string }> {
  const read = sceneBoardFor(store, productionId, sceneId);
  if (!read.ok) throw new Error(read.refusal);
  const { production, board, scene } = read;
  const artifacts = store.getBundle().artifacts;
  let timeline = migrateLegacyCut(read.timeline, production, artifacts).timeline;
  const stretch = { startFrame: board.startFrame, endFrame: board.endFrame };
  if (mode === "original") {
    const set = sceneDubSet(artifacts, productionId, sceneId);
    const lanes = set === null || "refusal" in set ? [] : set.parts.flatMap(part => Object.values(dubLanesOf(artifacts, part.artifactId)).map(stem => stem.id));
    timeline = originalSoundTimeline(timeline, stretch, new Set(lanes));
  }
  const planned = buildRenderPlan({ production, artifacts, timeline: { status: "ready", timeline }, scope: { kind: "range", ...stretch }, preset: "review-cut" });
  if (!planned.ok) throw new Error(planned.reason);
  const plan = planned.plan;
  if ((plan.unmeasuredAudio ?? []).length > 0) {
    const named = plan.unmeasuredAudio!.map(item => item.label).slice(0, 3).join(", ");
    throw new Error(`The sound of ${named} is not measured yet, so it would play silent. Reopen the world so the Studio measures it, then watch again.`);
  }
  if (plan.effectRender) throw new Error(`A clip in scene ${scene.number} plays at another speed or backwards, which Watch cannot draw yet. Watch it in the Cut.`);
  // Kept by what it shows: the same stretch drawn the same way is the same file.
  const key = createHash("sha256").update(JSON.stringify(plan)).digest("hex").slice(0, 16);
  const dir = `.staging/scene-watch/${productionId}`, stem = `${sceneId}-${mode}-`, file = `${dir}/${stem}${key}.mp4`;
  const absolute = (path: string) => toExtendedLength(join(store.dir, fromPortable(path)));
  if (await access(absolute(file)).then(() => true, () => false)) return { file };
  await mkdir(absolute(dir), { recursive: true });
  // Only the newest drawing of a scene's stretch is kept: one drawn against an older Cut is let go.
  for (const old of await readdir(absolute(dir)).catch(() => [] as string[])) {
    if (old.startsWith(stem) && old.endsWith(".mp4")) await rm(absolute(`${dir}/${old}`), { force: true }).catch(() => {});
  }
  const path = join(store.dir, fromPortable(file)), drawing = `${path}.${ulid()}.mp4`, graph = `${drawing}.ffgraph`;
  try {
    const args = buildFfmpegArgs(plan, store.dir, drawing, runner.slateFont);
    await runner.run(await graphInFile(args, runner, graph, signal), () => {}, signal);
    await rename(toExtendedLength(drawing), toExtendedLength(path));
  } finally {
    await rm(toExtendedLength(drawing), { force: true }).catch(() => {});
    await rm(toExtendedLength(graph), { force: true }).catch(() => {});
  }
  return { file };
}
