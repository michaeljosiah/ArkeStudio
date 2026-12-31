import { useMemo, useState } from "react";
import {
  DEFAULT_SHOT_SEC, animaticPictures, captureAnimaticRange, characterLabels, cutFrames, effectiveFraming, framingClause, orderedShots,
  performanceLineKey, pickableArtifacts, productionAspect, resolvePerformanceLine, sceneSoundBoard, sceneUnderLook,
  scoreCoverage, sha256Hex, stagePlayblastIsStale, stageSourceFingerprintInput,
  type ProductionBundle, type SceneRecord, type SceneScore, type ScoreLine, type WorldBundle,
} from "@arke-studio/contracts";
import { mediaUrl } from "../../lib/media.js";
import { artifactsForProduction } from "../../lib/artifact-view.js";
import { mediaTakeFor, reviewableTakesForShot } from "../../lib/selectors.js";
import { shotPicturePath, takePicturePath } from "./boards.js";
import { sceneHeading } from "./score.js";

function Picture({ src, title }: { src: string | null; title: string }) {
  const [failed, fail] = useState(false);
  return src && !failed ? <img src={src} alt={title} onError={() => fail(true)} /> : <p>Picture unavailable</p>;
}

const seconds = (value: number) => Number(value.toFixed(3)) + " s";

/** Read the open Score and the existing Sound board. No command callbacks,
 * provider fields or generated HTML belong in the printed report. */
export function DirectionSheet({ world, production, scene, score, proposed, selected }: {
  world: WorldBundle; production: ProductionBundle; scene: SceneRecord; score: SceneScore; proposed: boolean; selected?: string;
}) {
  const shots = orderedShots(scene);
  const timeline = production.timeline?.status === "ready" ? production.timeline.timeline : null;
  const board = timeline && sceneSoundBoard({ production, artifacts: world.artifacts, timeline, sceneId: scene.id, score, shots, spots: scene.score?.spots });
  const capture = useMemo(() => captureAnimaticRange(production, world.artifacts, scene.id), [production, world.artifacts, scene.id]);
  const frames = useMemo(() => timeline && animaticPictures(production, world.artifacts, timeline).frames, [production, world.artifacts, timeline]);
  const shelf = pickableArtifacts(artifactsForProduction(world.artifacts, production.meta.id));
  const aspect = productionAspect(production.meta);
  const duration = board ? board.sec : shots.reduce((sum, shot) => sum + (shot.durationSec ?? DEFAULT_SHOT_SEC), 0);
  const episode = production.episodes.find(item => item.scenes.includes(scene.id));
  const labels = characterLabels(world.sheets);
  const coverage = scoreCoverage(scene);
  const lines = score.beats.flatMap(beat => beat.lines);
  const sound = scene.score?.sound;
  const look = sceneUnderLook(scene, production.meta.look);
  const takes = new Map(production.takes.map(take => [take.id, take]));
  const chosen = Object.entries(production.performanceReview.selections).filter(([, entry]) => entry.target.sceneId === scene.id && entry.performanceId);
  const readings = new Map(production.performances.map(item => [item.id, item]));
  const placed = new Map(board?.lanes.flatMap(row => row.lines.map(line => [line.key, line] as const)));

  function reading(line: ScoreLine) {
    const matches = chosen.filter(([, { target }]) => line.blockId ? target.blockId === line.blockId : !target.blockId && target.shotId === line.shotId);
    if (!matches.length) return "No selected reading";
    const [key, selection] = matches[0]!;
    const read = readings.get(selection.performanceId!);
    if (matches.length !== 1 || !read || performanceLineKey(read.target) !== key ||
      read.target.productionId !== production.meta.id) return "Check reading";
    const words = resolvePerformanceLine(scene, read.target.shotId, read.target.blockId);
    if (!words.ok || read.target.sceneId !== scene.id || words.blockId !== line.blockId || read.target.blockId !== line.blockId ||
      production.performanceReview.reviews.findLast(item => item.performanceId === read.id)?.decision !== "accept" ||
      read.target.speakerSheetId !== line.speaker || words.speakerSheetId !== read.target.speakerSheetId ||
      "sha256:" + sha256Hex(words.text) !== read.target.authoredTextHash) return "Reading needs review";
    const length = read.provenance.outputTechnical.durationSec;
    const label = length ? "Recording · " + seconds(length) : "Recording length unknown";
    const range = !proposed && placed.get(line.key)?.cutFrames;
    return range ? label + " · " + cutFrames(range) : label;
  }

  const showLine = (line: ScoreLine) => {
    const stave = line.staves;
    const cueFrame = proposed ? undefined : placed.get(line.key)?.cueFrame;
    // A new beat can begin halfway through one shot, or before there is a picture.
    const beat = score.beats.find(item => item.lines[0] === line);
    return <div key={line.key} className="fy-direction-sheet__line">
      {beat?.intent && beat.number > 1 && <p>{beat.intent}</p>}
      {beat?.sound && <p><b>Sound</b> {beat.sound}</p>}
      {line.kind === "dialogue" ? <>
        <strong>{labels.get(line.speaker ?? "")?.label ?? "Check speaker"} · “{line.text}”</strong>
        <small>{reading(line)}</small>
      </> : <p>{line.text}</p>}
      {stave?.playing && <p><b>Playing</b> {stave.playing}</p>}
      {stave?.body && <p><b>Body</b> {stave.body}</p>}
      {stave?.eyes && <p><b>Eyes</b> {stave.eyes}</p>}
      {stave?.listener && <p><b>Listener</b> {stave.listener}</p>}
      {stave?.pauseSec !== undefined && <p><b>Pause</b> {seconds(stave.pauseSec)}</p>}
      {sound?.cues?.filter(cue => cue.blockId === line.blockId).map((cue, i) => <p key={i}><b>Sound</b> {cue.text}
        {cueFrame !== undefined && <> · Cut frame {cueFrame}</>}
      </p>)}
    </div>;
  };
  const unplaced = lines.filter(line => !line.shotId);
  return <article className="fy-direction-sheet" aria-label="Direction sheet">
    <header>
      <small>{production.meta.title} · {episode && `Episode ${episode.order} · `}Scene {scene.number} · v{scene.version}{proposed && " · Proposed"}</small>
      <h2>{scene.title}</h2>
      <p>{[sceneHeading(world, scene), board ? "Cut" : "Planned", seconds(duration)].filter(Boolean).join(" · ")}</p>
      {scene.score?.goingIn && <p>{scene.score.goingIn}</p>}
      {score.beats[0]?.intent && <p>{score.beats[0].intent}</p>}
      <button type="button" className="fy-direction-sheet__print" onClick={() => window.print()}>Print report</button>
    </header>
    {shots.map(shot => {
      const clips = board?.shots.filter(clip => clip.shotId === shot.id ||
        (clip.takeId && takes.get(clip.takeId)?.coversShots.includes(shot.id))) ?? [];
      const accepted = production.selections[shot.id]?.acceptedTakeId;
      const choices = reviewableTakesForShot(production, shot.id);
      const label = (id: string | null | undefined) => {
        if (!id) return "No selected take";
        const number = choices.findIndex(take => take.id === id) + 1;
        return number ? `Take ${number}` : "Check take";
      };
      const take = takes.get(clips[0]?.takeId ?? accepted ?? "");
      const poster = take && mediaTakeFor(production, take);
      const pin = shot.staging?.playblast;
      const frame = clips[0] && frames?.get(clips[0].clipId);
      let picture: string | null;
      if (frame?.still) picture = frame.path;
      else if (frame) {
        const opening = shelf.find(item => item.id === pin?.openingFrameArtifactId && item.kind === "image");
        picture = opening ? "artifacts/" + opening.file : null;
      } else picture = poster ? takePicturePath(production, poster.id) : shotPicturePath(production, world.artifacts, shot.id);
      const gap = !capture.ok && capture.pictureGaps?.find(slot => slot.shotId === shot.id);
      const setup = score.setUps.find(item => item.letter === score.setUpOf.get(shot.id));
      const framing = effectiveFraming(look, shot);
      const camera = [shot.camera || setup?.camera, framingClause(framing)].filter(Boolean).join(" · ");
      // A production Look influences the prompt. Stage draws with the scene and shot lens.
      const staleStage = shot.staging && pin && (stagePlayblastIsStale(scene, shot.staging, {
        durationSec: shot.durationSec ?? DEFAULT_SHOT_SEC, aspect, lens: effectiveFraming(scene, shot).lens,
      }) || (pin.sourceFingerprint && pin.sourceFingerprint !== sha256Hex(stageSourceFingerprintInput(scene, shot, aspect))));
      const stale = shot.covers?.some(cover => !coverage.get(cover.blockId)?.some(link => link.shot.id === shot.id && link.status === "fresh"));
      const content = lines.filter(line => line.shotId === shot.id);
      return <section key={shot.id} aria-label={`Shot ${shot.number}`} aria-current={shot.id === selected || undefined}>
        <div><Picture key={picture} src={picture ? mediaUrl(world.meta.slug, picture) : null} title={`Shot ${shot.number} · ${shot.title}`} />
          {gap && <p>Picture needs review. {gap.repair}</p>}
          {staleStage && <p>Blockout needs review</p>}
        </div>
        <div>
          <small>Shot {shot.number}{setup && ` · Camera ${setup.letter}`}{shot.id === selected && " · Selected"}</small>
          <h3>{shot.title}</h3>
          {clips.length ? clips.map(clip => <p key={clip.clipId}>
            {frames?.get(clip.clipId)?.still === false ? "Stage blockout" : label(clip.takeId ?? accepted)} · {seconds(clip.atSec)}–{seconds(clip.atSec + clip.sec)}
            {clip.takeId && (takes.get(clip.takeId)?.coversShots.length ?? 0) > 1 && " · Shared clip"}
          </p>) : <p>{label(accepted)} · {board ? "Outside the Cut" : "Planned · " + seconds(shot.durationSec ?? DEFAULT_SHOT_SEC)}</p>}
          {stale && <b>Check coverage</b>}
          {shot.intent && <p>{shot.intent}</p>}
          {shot.description && !content.some(line => line.kind === "action") && <p>{shot.description}</p>}
          {content.map(showLine)}
          {shot.audio?.kind === "silence" && <strong>Silent beat</strong>}
          {shot.audio?.kind === "sfx" && shot.audio.line && <p><b>Sound</b> {shot.audio.line}</p>}
          {shot.performance && <p><b>Performance</b> {shot.performance}</p>}
          <p><b>Camera</b> {camera || "Framing not set"}</p>
          {shot.audio?.ambience && <p><b>Ambience</b> {shot.audio.ambience}</p>}
          {shot.audio?.effects && <p><b>Effects</b> {shot.audio.effects}</p>}
        </div>
      </section>;
    })}
    {!!unplaced.length && <aside><h3>Without a shot</h3>{unplaced.map(showLine)}</aside>}
    <footer>
      <h3>Sound</h3>
      {sound?.bed && <p>{sound.bed}</p>}
      {sound?.music && <p><b>Music</b> {sound.music}</p>}
      {board && board.cues.map(({ spot, atSec, endSec, outside }) => <p key={spot.id}>
        {outside ? (spot.followWord ? "Check first word and duration" : "Outside the Cut") : atSec === undefined ? "Scene" : seconds(atSec)}
        {endSec !== undefined && <>–{seconds(endSec)}</>} · {spot.dip ? "Falls away" : spot.none ? "No music" : spot.what ?? spot.lane}
        {spot.followWord && atSec !== undefined && <> · First word at Cut frame {board.startFrame + Math.round(atSec * board.frameRate)}</>}
      </p>)}
      {!sound && (!board || !board.cues.length) && <p>No scene cues yet</p>}
    </footer>
  </article>;
}
