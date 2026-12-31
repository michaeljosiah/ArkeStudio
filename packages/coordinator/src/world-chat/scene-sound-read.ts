import { orderedShots, sceneScore, sceneSoundBoard, sceneUnderLook, soundBoardRead, type WorldBundle } from "@arke-studio/contracts";
import { productionReadFence, type ProductionReadRow } from "./production-reads.js";

/*
 * get_scene_sound (design turn 294, step 3; SPEC-036 R-52): the scene's Sound board as Arke reads it
 * to spot the scene. The board the Sound view draws, built by the same contracts code from the same
 * records, so a cue Arke places from it lands where the person sees it. Its own suffix and fence: it
 * reads the cut as well as the scene, and a card that cites it is checked again on both.
 */
export const SCENE_SOUND_SUFFIX = "sound";
export const sceneSoundTargetId = (productionId: string, sceneId: string): string => `${productionId}:${sceneId}:${SCENE_SOUND_SUFFIX}`;

export function sceneSoundRows(bundle: WorldBundle, productionId: string, sceneId: string): ProductionReadRow[] {
  const production = bundle.productions.find((candidate) => candidate.meta.id === productionId);
  const scene = production?.scenes.find((candidate) => candidate.id === sceneId);
  if (!production || !scene) return [];
  const timeline = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  const names = new Map(bundle.sheets.map((sheet) => [sheet.id, sheet.name]));
  // The Score's beats only group its lines; the board reads every line either way.
  const score = sceneScore({ scene, beats: [], defaults: sceneUnderLook(scene, production.meta.look).defaults, nameOf: (sheetId) => names.get(sheetId) });
  const spots = scene.score?.spots ?? [];
  const board = timeline === null ? null : sceneSoundBoard({ production, artifacts: bundle.artifacts, timeline, sceneId, score, spots, shots: orderedShots(scene) });
  if (board === null) return [{ key: "cut", value: { onCut: false, spots: spots.length } }];
  const read = soundBoardRead(board, spots);
  const numbered = (index: number) => String(index).padStart(4, "0");
  return [
    { key: "cut", value: { onCut: true, frameRate: read.frameRate, sec: read.sec, shots: read.shots.length, lines: read.lines.length, cues: read.cues.length, unplaced: read.unplaced, outside: read.outside } },
    ...read.shots.map((shot, index) => ({ key: `shot:${numbered(index)}`, value: shot })),
    ...read.lines.map((line, index) => ({ key: `line:${numbered(index)}`, value: line })),
    ...read.cues.map((cue) => ({ key: `cue:${cue.id}`, value: cue })),
  ];
}

export function sceneSoundFence(bundle: WorldBundle, productionId: string, sceneId: string): string {
  return productionReadFence(sceneSoundRows(bundle, productionId, sceneId));
}
