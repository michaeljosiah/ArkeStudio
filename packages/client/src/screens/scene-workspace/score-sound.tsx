import { useMemo, type CSSProperties } from "react";
import { characterLabels, orderedShots, sceneSoundBoard, type ArtifactSidecar, type ProductionBundle, type ProductionTimeline, type SceneRecord, type SceneScore, type WorldBundle } from "@arke-studio/contracts";
import { mediaUrl } from "../../lib/media.js";
import { characterPortraitPath, Portrait } from "../../components/portrait.js";
import { shotPicturePath, takePicturePath } from "./boards.js";
import { sceneHeading, scoreColours } from "./score.js";

/*
 * The Score's Sound view (design turn 294a, step 1 of its build): the scene as it is cut, on its own
 * clock, a lane for each person who speaks with the Score's lines on it, then Effects, Room and Music.
 * It reads the scene's stretch of the cut and the Score and writes nothing. Until cues come (the next
 * step), a line sits in the shot that plays it, drawn outlined as the design draws what is not yet
 * settled; Effects, Room and Music wait for theirs.
 */

/** A ruler that reads: a step of whole seconds that puts five or six marks across the scene. */
function rulerStep(sec: number): number {
  for (const step of [1, 2, 5, 10, 15, 30, 60, 120, 300]) if (sec / step <= 6) return step;
  return 600;
}
const clock = (sec: number) => sec < 60 ? `${Math.round(sec * 10) / 10} s` : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;

export function SceneScoreSound({ world, production, scene, score, artifacts, timeline }: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  score: SceneScore;
  artifacts: readonly ArtifactSidecar[];
  timeline: ProductionTimeline;
}) {
  // The scene's shots in its order, each with the blocks it covers: a scene whose flow will not order has none to offer.
  const shots = useMemo(() => { try { return orderedShots(scene); } catch { return []; } }, [scene]);
  const board = useMemo(() => sceneSoundBoard({ production, timeline, sceneId: scene.id, score, shots }), [production, timeline, scene.id, shots, score]);
  const colours = useMemo(() => scoreColours(scene, world.sheets), [scene, world.sheets]);
  const labels = useMemo(() => characterLabels(world.sheets), [world.sheets]);
  if (board === null) return null;
  const heading = sceneHeading(world, scene);
  const slug = world.meta.slug;
  const pct = (sec: number) => `${(sec / board.sec) * 100}%`;
  const step = rulerStep(board.sec);
  const ticks = Array.from({ length: Math.floor(board.sec / step) + 1 }, (_, index) => index * step).filter(sec => sec < board.sec);
  // The take a clip plays by its own choice is its picture; a shot's clip plays the shot's accepted take (codex on PR 3699).
  const picture = (shotId: string | undefined, takeId: string | undefined) => {
    const path = takeId !== undefined ? takePicturePath(production, takeId) : shotId === undefined ? null : shotPicturePath(production, artifacts, shotId);
    return path === null || slug === undefined ? null : mediaUrl(slug, path);
  };
  const nameOf = (sheetId: string) => labels.get(sheetId)?.label ?? world.sheets.find(sheet => sheet.id === sheetId)?.name ?? sheetId;
  const empty = (lane: string) => <div className="fy-sound__row" data-lane={lane} key={lane}><span className="fy-sound__label">{lane}</span><div className="fy-sound__track" /></div>;
  return (
    <section className="fy-score fy-sound" aria-label="Score" data-testid="scene-score" data-view="sound">
      {heading === null ? null : <p className="fy-score__slug">{heading}</p>}
      <div className="fy-sound__head">
        <span className="fy-sound__sum fy-mono">{clock(board.sec)} · {board.shots.length} {board.shots.length === 1 ? "shot" : "shots"}{board.unplaced > 0 ? ` · ${board.unplaced} not in the cut` : ""}</span>
      </div>
      <div className="fy-sound__board" data-timed="false">
        <div className="fy-sound__row fy-sound__row--ruler"><span className="fy-sound__label" /><div className="fy-sound__track">
          {ticks.map(sec => <span key={sec} className="fy-sound__tick fy-mono" style={{ left: pct(sec) }}>{sec === 0 ? "0" : clock(sec)}</span>)}
        </div></div>
        <div className="fy-sound__row fy-sound__row--strip"><span className="fy-sound__label" /><div className="fy-sound__track">
          {board.shots.map(shot => {
            const src = picture(shot.shotId, shot.takeId);
            return <span key={shot.clipId} className="fy-sound__shot" style={{ left: pct(shot.atSec), width: pct(shot.sec) }} title={shot.setUp === undefined ? shot.title : `Set-up ${shot.setUp} · ${shot.title}`}>
              {src === null ? null : <img src={src} alt="" draggable={false} loading="lazy" />}
              {shot.setUp === undefined ? null : <b>{shot.setUp}</b>}
            </span>;
          })}
        </div></div>
        {board.lanes.map(lane => {
          const colour = colours.get(lane.speaker) ?? "var(--foreground)";
          return <div key={lane.speaker} className="fy-sound__row" data-lane={lane.speaker} style={{ "--who": colour } as CSSProperties}>
            <span className="fy-sound__label">
              {slug === undefined ? null : <span className="fy-sound__face"><Portrait worldSlug={slug} path={characterPortraitPath(world, lane.speaker)} label="" radius={999} /></span>}
              {nameOf(lane.speaker)}
            </span>
            <div className="fy-sound__track">
              {lane.lines.map(line => (
                <span key={line.key} className="fy-sound__line" title={line.text} style={{ left: pct(line.atSec), width: pct(line.endSec - line.atSec) }}>
                  <span>{line.text}</span>{line.added ? <i className="fy-score__added" title="Added to the book's words">+</i> : null}
                </span>
              ))}
            </div>
          </div>;
        })}
        {empty("Effects")}
        {empty("Room")}
        {empty("Music")}
      </div>
    </section>
  );
}
