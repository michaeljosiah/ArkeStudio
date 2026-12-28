import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  AUDIO_TRACK_KINDS,
  audibleTracks,
  basePictureTrack,
  clipSceneIds,
  cutToASong,
  deriveCut,
  effectiveAudioRole,
  episodeAnimaticProgress,
  episodePictureClips,
  episodeTimelineRange,
  orderedShots,
  orderedTrackClips,
  sceneInsertionFrame,
  sceneSetUps,
  sceneStretches,
  sceneUnderLook,
  setUpRepeats,
  sortScenes,
  storyShotFrames,
  type ArtifactSidecar,
  type FrameRate,
  type ProductionBundle,
  type ProductionTimeline,
  type CutChecksInput,
  type SceneStretch,
  type Shot,
} from "@arke-studio/contracts";
import { Check, ChevronDown, Film } from "../components/icons.js";
import { clock as playerClock } from "../components/player.js";
import { Button, cx } from "../components/ui.js";
import { mediaUrl } from "../lib/media.js";
import { posterize } from "../lib/poster.js";
import type { PictureClipView } from "./editor-timeline.js";

/*
 * The Cut by scene (design turn 293). The Cut keeps one timeline for the whole film; a scene
 * opened in it is that timeline's stretch for the scene, not a copy, so everything here reads the
 * one record and nothing writes a second. The scenes are listed in story order, each with its
 * first picture, its length and its shots, and a scene not yet on the timeline is listed too.
 */

/** One scene of the film, as the picker, the strip and the scene's own panel read it. */
export interface CutScene {
  sceneId: string;
  number: number;
  title: string;
  /** Its stretch of the base Picture track; null while none of it is on the timeline. */
  stretch: SceneStretch | null;
  /** The stretch's length, or the shots' planned length while it has none. */
  frames: number;
  /** The scene's shots in the story. */
  shots: number;
  /** How many of them have a clip on the base Picture track. */
  placed: number;
  /** The scene's first picture, world-relative: its first clip's, or its first shot's take while it is not laid out. */
  picture: string | null;
  /** The scene's shots as the story plans them, each with its still where a take is accepted: what a scene not laid out shows. */
  planned: Array<{ shotId: string; title: string; frames: number; picture: string | null }>;
}

/** Every scene in story order, read from the record the Cut edits. */
export function cutScenes(production: ProductionBundle, timeline: ProductionTimeline | null, views: readonly PictureClipView[], frameRate: FrameRate): CutScene[] {
  const stretches = timeline === null ? new Map<string, SceneStretch>() : sceneStretches(production, timeline);
  const posters = new Map(views.map((view) => [view.clip.id as string, view.poster]));
  const takes = new Map(production.takes.map((take) => [take.id as string, take]));
  /*
   * What is on the base track, as the scene and shots it shows: a shot's own clip or every shot a
   * take covers, each under the scene its clip is of. Two scenes can hold one shot id (issue 718), and
   * placing it in one places nothing of the other (codex on PR 3533).
   */
  const ofScene = timeline === null ? new Map<string, string>() : clipSceneIds(production, timeline);
  // The derived cut names each story shot's accepted take, so a scene not laid out still has its pictures.
  const stills = new Map(deriveCut(production).entries.flatMap((entry) => (entry.media ? [[entry.shot.id, posterize(entry.media.path)] as const] : [])));
  const base = timeline === null ? null : basePictureTrack(timeline);
  const onTimeline = new Set((base?.clips ?? []).flatMap((clip) => {
    const sceneId = ofScene.get(clip.id), source = clip.source;
    if (sceneId === undefined) return [];
    // A shot clip with no accepted take is a gap the Cut draws dashed, not a placed shot: the
    // whole film's count already says so, and a scene reading "6 of 6" over five gaps did not.
    const shots = source.kind === "shot" ? (stills.has(source.shotId) ? [source.shotId] : [])
      : source.kind === "performance" ? [source.shotId]
      : source.kind === "take" ? (takes.get(source.takeId)?.coversShots ?? []) : [];
    return shots.map((shotId) => `${sceneId}:${shotId}`);
  }));
  const stillOf = (shotId: string): string | null => stills.get(shotId) ?? null;
  return sortScenes(production.scenes).map((scene) => {
    let shots: Shot[] = [];
    try { shots = orderedShots(scene); } catch { /* a flow that will not order has no shots to list */ }
    const stretch = stretches.get(scene.id) ?? null;
    const planned = shots.map((shot) => ({ shotId: shot.id, title: shot.title, frames: storyShotFrames(shot.durationSec, frameRate), picture: stillOf(shot.id) }));
    const first = stretch?.clipIds.find((clipId) => posters.get(clipId));
    return {
      sceneId: scene.id,
      number: scene.number,
      title: scene.title,
      stretch,
      frames: stretch === null ? planned.reduce((sum, shot) => sum + shot.frames, 0) : stretch.endFrame - stretch.startFrame,
      shots: shots.length,
      placed: shots.filter((shot) => onTimeline.has(`${scene.id}:${shot.id}`)).length,
      picture: (first !== undefined ? posters.get(first) : null) ?? planned.find((shot) => shot.picture !== null)?.picture ?? null,
      planned,
    };
  });
}

/**
 * One episode of a series, as the picker and the Cut read it (design turn 295): its scenes, and its
 * stretch of the one film timeline from the first of them on it to the last. An episode open in the
 * Cut is that stretch, as a scene is; nothing is copied.
 */
export interface CutEpisode {
  episodeId: string;
  order: number;
  title: string;
  /** Its scenes as the season lists them, those the film has. */
  scenes: (CutScene & { episodePosition: number })[];
  /** Count missing entries too, so the denominator agrees with the last scene number. */
  sceneCount: number;
  /** From the first frame of its first scene on the timeline to the last frame of its last; null while none is on it. */
  stretch: { startFrame: number; endFrame: number } | null;
  /** The stretch's length, or its scenes' planned length while it has none. */
  frames: number;
  shots: number;
  placed: number;
  /** Its first picture: its first scene's that has one. */
  picture: string | null;
  /** Why it is not one range of the film (another episode's picture inside it), as Export episode says it; null when it is. */
  refusal: string | null;
}

/** Every episode in the season's order, read from the scenes the Cut already reads. */
export function cutEpisodes(production: ProductionBundle, timeline: ProductionTimeline | null, scenes: readonly CutScene[]): CutEpisode[] {
  const byId = new Map(scenes.map((scene) => [scene.sceneId, scene]));
  return [...production.episodes].sort((a, b) => a.order - b.order).map((episode) => {
    const mine = episode.scenes.flatMap((sceneId, index) => {
      const scene = byId.get(sceneId);
      return scene ? [{ ...scene, episodePosition: index + 1 }] : [];
    });
    /*
     * Its stretch is drawn from its own clips, as Export episode reads them, not from its scenes'
     * stretches: a whole take covering two of its scenes is its clip and neither scene's (codex on
     * PR 3688), and an episode of nothing else read as not laid out.
     */
    const clips = timeline === null ? [] : episodePictureClips(production, timeline, episode.id);
    const stretch = clips.length === 0 ? null
      : { startFrame: clips[0]!.startFrame, endFrame: Math.max(...clips.map((clip) => clip.startFrame + clip.durationFrames)) };
    // Asked whenever there is a timeline: a scene listed in two episodes refuses both, the one that has no clips for it too.
    const range = timeline === null ? null : episodeTimelineRange(production, timeline, episode.id);
    return {
      episodeId: episode.id,
      order: episode.order,
      title: episode.title,
      scenes: mine,
      sceneCount: episode.scenes.length,
      stretch,
      frames: stretch === null ? mine.reduce((sum, scene) => sum + scene.frames, 0) : stretch.endFrame - stretch.startFrame,
      shots: mine.reduce((sum, scene) => sum + scene.shots, 0),
      placed: mine.reduce((sum, scene) => sum + scene.placed, 0),
      picture: mine.find((scene) => scene.picture !== null)?.picture ?? null,
      refusal: range !== null && !range.ok && range.empty !== true ? range.reason : null,
    };
  });
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A length or a place in the film as the Cut says it, to the nearest second: 4:29, as the rail rounds it (issue 707). */
export const clock = (seconds: number) => playerClock(Math.round(seconds));

/** A scene's name as the Cut writes it: its number, then its title. */
/** A new episode is titled "Episode 01" (productions `ops.ts`); under "Episode 1" that only says it twice. */
export const episodeTitle = (episode: Pick<CutEpisode, "order" | "title">): string | null =>
  new RegExp(`^episode\\s*0*${episode.order}$`, "i").test(episode.title.trim()) ? null : episode.title;
export const sceneName = (scene: Pick<CutScene, "number" | "title">) => `${scene.number} · ${scene.title}`;

/**
 * The Cut's title is the scene picker (293a–c): The cut, or the scene it is open on, with the
 * whole film and every scene a press away. A series lists each episode above its scenes (295), and
 * an episode opens as its stretch of the film as a scene does. The line under the title is the
 * film's, or the open scene's or episode's with The cut (and a scene's episode) as the way back.
 */
export function CutTitle({ compact, scenes, episodes = [], open, openEpisode = null, filmFrames, filmShots, frameRate, slug, meta, onScene, onEpisode, onWhole }: {
  compact: boolean;
  scenes: readonly CutScene[];
  /** The season's episodes, each with its scenes; empty for a film that is not a series. */
  episodes?: readonly CutEpisode[];
  /** The scene the Cut is open on; null for the whole film or an episode. */
  open: CutScene | null;
  /** The episode the Cut is open on; null for the whole film or a scene. */
  openEpisode?: CutEpisode | null;
  filmFrames: number;
  filmShots: number;
  frameRate: FrameRate;
  slug: string | undefined;
  /** The line under a whole film's title. */
  meta: string;
  onScene: (sceneId: string) => void;
  onEpisode?: (episodeId: string) => void;
  onWhole: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  /*
   * The rows in the order they show: the whole film, then each episode with its scenes under it,
   * then any scene no episode lists; a film that is not a series lists its scenes alone.
   */
  const listed = new Set(episodes.flatMap((episode) => episode.scenes.map((scene) => scene.sceneId)));
  type Row = { kind: "film" } | { kind: "episode"; episode: CutEpisode } | { kind: "scene"; scene: CutScene; within: boolean };
  const rows: Row[] = [{ kind: "film" }, ...episodes.flatMap((episode): Row[] => [{ kind: "episode", episode }, ...episode.scenes.map((scene): Row => ({ kind: "scene", scene, within: true }))]),
    ...scenes.filter((scene) => !listed.has(scene.sceneId)).map((scene): Row => ({ kind: "scene", scene, within: false }))];
  const isOpen = (row: Row) => row.kind === "film" ? open === null && openEpisode === null
    : row.kind === "episode" ? openEpisode?.episodeId === row.episode.episodeId : open?.sceneId === row.scene.sceneId;
  useEffect(() => {
    if (!menu) return;
    // The open row takes focus, so arrows and Enter work from the first key, and a press anywhere
    // else takes the focus away and so closes the list (below).
    const at = rows.findIndex(isOpen);
    queueMicrotask(() => items.current[Math.max(0, at)]?.focus());
    // Only as it opens: the rows are the ones it opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu]);
  const choose = (row: Row) => {
    setMenu(false);
    if (row.kind === "film") onWhole(); else if (row.kind === "episode") onEpisode?.(row.episode.episodeId); else onScene(row.scene.sceneId);
  };
  const onMenuKey = (event: React.KeyboardEvent) => {
    const list = items.current.filter((item): item is HTMLButtonElement => item !== null);
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") { setMenu(false); wrap.current?.querySelector<HTMLButtonElement>(".fy-cutpick")?.focus(); }
    else if (event.key === "ArrowDown") list[(index + 1) % list.length]?.focus();
    else if (event.key === "ArrowUp") list[(index - 1 + list.length) % list.length]?.focus();
    else if (event.key === "Home") list[0]?.focus();
    else if (event.key === "End") list[list.length - 1]?.focus();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const sec = (frames: number) => frames / frameRate;
  // The episode a scene open in the Cut belongs to, as its second way back.
  const parent = open === null ? null : episodes.find((episode) => episode.scenes.some((scene) => scene.sceneId === open.sceneId)) ?? null;
  items.current.length = rows.length;
  return (
    <div className="fy-cuthead__title fy-cutpick-title" ref={wrap}
      onBlur={(event) => { if (menu && !wrap.current?.contains(event.relatedTarget as Node | null)) setMenu(false); }}>
      <button type="button" className="fy-cutpick" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((value) => !value)}>
        <h1>{open !== null ? sceneName(open) : openEpisode !== null ? `Episode ${openEpisode.order}` : compact ? "Cut" : "The cut"}</h1>
        <ChevronDown size={12} />
      </button>
      <span className="fy-cuthead__meta">
        {open === null && openEpisode === null ? meta : <>
          <button type="button" className="fy-cutpick__up" onClick={onWhole}>The cut</button>
          {parent !== null && onEpisode && <>{" › "}<button type="button" className="fy-cutpick__up" onClick={() => onEpisode(parent.episodeId)}>Episode {parent.order}</button></>}
          {open !== null
            ? open.stretch === null
              ? ` · ${clock(sec(open.frames))} planned · not laid out`
              : ` · ${clock(sec(open.frames))} · ${count(open.shots, "shot")} · from ${clock(sec(open.stretch.startFrame))}`
            // An episode's title goes under its number: "Episode 2 · The creek" did not fit the head beside its presses.
            : openEpisode!.stretch === null
              ? `${episodeTitle(openEpisode!) === null ? "" : ` · ${openEpisode!.title}`} · ${clock(sec(openEpisode!.frames))} planned · not laid out`
              : `${episodeTitle(openEpisode!) === null ? "" : ` · ${openEpisode!.title}`} · ${clock(sec(openEpisode!.frames))} · ${count(openEpisode!.sceneCount, "scene")} · from ${clock(sec(openEpisode!.stretch.startFrame))}`}
        </>}
      </span>
      {menu && (
        <div className="fy-cutpick__menu" role="menu" aria-label={episodes.length > 0 ? "Episodes and scenes" : "Scenes"} onKeyDown={onMenuKey}>
          {rows.map((row, index) => {
            const ref = (item: HTMLButtonElement | null) => { items.current[index] = item; };
            if (row.kind === "film") return <div key="film">
              <button type="button" role="menuitem" ref={ref} className="fy-cutpick__row fy-cutpick__row--film" onClick={() => choose(row)}>
                <span className="fy-cutpick__mark">{isOpen(row) && <Check size={12} />}</span>
                <span className="fy-cutpick__name">Whole film</span>
                <span className="fy-cutpick__meta fy-mono">{clock(sec(filmFrames))} · {count(filmShots, "shot")}</span>
              </button>
              <div className="fy-cutpick__rule" role="separator" />
            </div>;
            if (row.kind === "episode") {
              const episode = row.episode;
              return (
                <button type="button" role="menuitem" key={episode.episodeId} ref={ref} onClick={() => choose(row)}
                  className={cx("fy-cutpick__row fy-cutpick__row--episode", isOpen(row) && "fy-cutpick__row--on")}>
                  {episode.picture !== null && slug ? <img alt="" src={mediaUrl(slug, episode.picture)} /> : <span className="fy-cutpick__blank" />}
                  <span className="fy-cutpick__name"><b>Episode {episode.order}</b>{episodeTitle(episode)}</span>
                  <span className="fy-cutpick__meta fy-mono">{episode.refusal !== null && <span className="fy-dot fy-dot--warn" title={episode.refusal} />}{clock(sec(episode.frames))} · {count(episode.sceneCount, "scene")}</span>
                </button>
              );
            }
            const scene = row.scene;
            return (
              <button type="button" role="menuitem" key={scene.sceneId} ref={ref} onClick={() => choose(row)}
                className={cx("fy-cutpick__row", row.within && "fy-cutpick__row--within", isOpen(row) && "fy-cutpick__row--on")}>
                {scene.picture !== null && slug ? <img alt="" src={mediaUrl(slug, scene.picture)} /> : <span className="fy-cutpick__blank" />}
                <span className="fy-cutpick__name"><b>{scene.number}</b>{scene.title}</span>
                <span className="fy-cutpick__meta fy-mono">{clock(sec(scene.frames))} · {count(scene.shots, "shot")}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * The scene strip over the picture track (293a): each scene on the timeline a band as wide as it
 * runs, with its first picture, its number, its name and its length. A press opens the scene.
 */
export function SceneStrip({ scenes, totalFrames, frameRate, slug, openId, onScene }: {
  scenes: readonly CutScene[];
  totalFrames: number;
  frameRate: FrameRate;
  slug: string | undefined;
  openId: string | null;
  /** Null where a scene cannot be opened (a phone), so the bands are labels only. */
  onScene: ((sceneId: string) => void) | null;
}) {
  const span = Math.max(totalFrames, 1);
  return (
    <div className="fy-track fy-track--scenes">
      <span className="fy-track__label" />
      <div className="fy-scenes fy-scenes--framed fy-scenestrip">
        {scenes.flatMap((scene) => {
          if (scene.stretch === null) return [];
          const style = { left: `${(scene.stretch.startFrame / span) * 100}%`, width: `${(scene.frames / span) * 100}%`, "--cut-band-start": scene.stretch.startFrame / span } as CSSProperties;
          const body = <>
            {scene.picture !== null && slug && <img alt="" src={mediaUrl(slug, scene.picture)} />}
            <span className="fy-sceneband__name"><b>{scene.number}</b>{scene.title}</span>
            <span className="fy-sceneband__len fy-mono">{clock(scene.frames / frameRate)}</span>
          </>;
          return [onScene === null
            ? <div key={scene.sceneId} className="fy-scenes__band fy-sceneband" style={style} title={sceneName(scene)}>{body}</div>
            : <button type="button" key={scene.sceneId} className={cx("fy-scenes__band fy-sceneband", openId === scene.sceneId && "fy-sceneband--on")} style={style}
              title={sceneName(scene)} aria-label={`Open ${sceneName(scene)}`} onClick={() => onScene(scene.sceneId)}>{body}</button>];
        })}
      </div>
    </div>
  );
}

/**
 * A scene open in the Cut stands between its neighbours on the film's timeline (293c): each a
 * hatched cap at its end, a press to open it. Pinned over the scene's stretch while the lanes
 * under it scroll, as the lane labels are.
 */
export function SceneCaps({ before, open, after, slug, viewWidth, gutter, onScene }: {
  before: CutScene | null;
  open: CutScene;
  after: CutScene | null;
  slug: string | undefined;
  /** The canvas's own width: the caps span what can be seen of the lanes, not the whole film. */
  viewWidth: number;
  gutter: number;
  onScene: (sceneId: string) => void;
}) {
  const picture = (scene: CutScene) => (scene.picture !== null && slug ? <img alt="" src={mediaUrl(slug, scene.picture)} /> : null);
  return (
    <div className="fy-track fy-track--scenes">
      <span className="fy-track__label" />
      <div className="fy-scenes fy-scenecaps" style={{ left: gutter, ...(viewWidth > gutter ? { width: viewWidth - gutter, flex: "none" } : {}) }}>
        {before ? <button type="button" className="fy-scenecap fy-scenecap--in" onClick={() => onScene(before.sceneId)} aria-label={`Open ${sceneName(before)}`}>‹ {picture(before)}{sceneName(before)}</button> : <span />}
        <span className="fy-scenecaps__here">{sceneName(open)}</span>
        {after ? <button type="button" className="fy-scenecap fy-scenecap--out" onClick={() => onScene(after.sceneId)} aria-label={`Open ${sceneName(after)}`}>{sceneName(after)} ›{picture(after)}</button> : <span />}
      </div>
    </div>
  );
}

/** The scenes on either side of one on the film's timeline: the nearest that end before it starts, and start after it ends. */
export function sceneNeighbours(scenes: readonly CutScene[], open: CutScene): { before: CutScene | null; after: CutScene | null } {
  const placed = scenes.filter((scene) => scene.stretch !== null && scene.sceneId !== open.sceneId);
  if (open.stretch === null) return { before: null, after: null };
  const start = open.stretch.startFrame;
  const before = placed.filter((scene) => scene.stretch!.startFrame < start).sort((a, b) => b.stretch!.startFrame - a.stretch!.startFrame)[0] ?? null;
  const after = placed.filter((scene) => scene.stretch!.startFrame > start).sort((a, b) => a.stretch!.startFrame - b.stretch!.startFrame)[0] ?? null;
  return { before, after };
}

/**
 * The scene's stretch fitted to the width (293c). The lanes stay the film's, laid out over the
 * whole timeline as they always are, so every press, drag and drop on them still names a frame
 * of the film; the canvas is widened so the scene's stretch fills what can be seen, and scrolled
 * to it, and kept from scrolling past either end. Nothing is copied or offset.
 */
export function useSceneWindow(canvas: RefObject<HTMLDivElement | null>, stretch: { startFrame: number; endFrame: number } | null, input: {
  totalFrames: number; zoom: number; gutter: number;
  /** Whether the lanes are drawn: the rough-cut start shows none, and its canvas mounts only when it leaves (codex on PR 3533). */
  visible: boolean;
}): { width: string | null; viewWidth: number; factor: number } {
  const { totalFrames, zoom, gutter, visible } = input;
  const [viewWidth, setViewWidth] = useState(0);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null || !visible) return;
    const read = () => setViewWidth(element.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [canvas, visible]);
  const frames = stretch === null ? 0 : Math.max(1, stretch.endFrame - stretch.startFrame);
  /** How much wider than the film at this zoom the lanes are drawn, so the scene's stretch fills the view. */
  const factor = stretch === null ? 1 : Math.max(totalFrames, frames) / frames;
  const scale = zoom * factor;
  const start = stretch?.startFrame ?? 0;
  useLayoutEffect(() => {
    const element = canvas.current;
    if (element === null || stretch === null || viewWidth === 0) return;
    const lane = Math.max(0, element.clientWidth - gutter);
    const from = (lane * scale * start) / Math.max(totalFrames, frames);
    const to = from + lane * (zoom - 1);
    element.scrollLeft = from;
    // A wheel, a drag of the canvas or a page after the playhead stays inside the scene.
    const keep = () => {
      if (element.scrollLeft < from - 1) element.scrollLeft = from;
      else if (element.scrollLeft > to + 1) element.scrollLeft = to;
    };
    element.addEventListener("scroll", keep);
    return () => element.removeEventListener("scroll", keep);
  }, [canvas, stretch === null, start, frames, scale, zoom, gutter, viewWidth, totalFrames]);
  return { width: stretch === null ? null : `calc(${gutter}px + (100% - ${gutter}px) * ${scale})`, viewWidth, factor };
}

/** The scene's own length and start, as the film's frames say them. */
export function useSceneRange(open: { stretch: { startFrame: number; endFrame: number } | null } | null, frameRate: FrameRate): { startSec: number; endSec: number } | null {
  const start = open?.stretch?.startFrame, end = open?.stretch?.endFrame;
  return useMemo(() => (start === undefined || end === undefined ? null : { startSec: start / frameRate, endSec: end / frameRate }), [start, end, frameRate]);
}

/**
 * A scene not yet on the timeline opens empty, its shots waiting as ghosts (293e): each shot's
 * still, dashed and grey, in its planned length across the lane. Nothing here is the record;
 * Lay out puts the shots on it.
 */
export function SceneGhosts({ scene, slug }: { scene: CutScene; slug: string | undefined }) {
  const total = Math.max(1, scene.frames);
  let at = 0;
  return (
    <div className="fy-track" data-track="picture">
      <span className="fy-track__label">
        <span className="fy-track__icon" aria-hidden="true"><Film size={11} /></span>
        <span className="fy-track__name">Picture</span>
      </span>
      <div className="fy-track__lane fy-sceneghosts" aria-label={`${scene.title}, not laid out`}>
        {scene.planned.map((shot) => {
          const style = { left: `${(at / total) * 100}%`, width: `${(shot.frames / total) * 100}%` };
          at += shot.frames;
          return (
            <span key={shot.shotId} className="fy-sceneghost" style={style} title={shot.title}>
              {shot.picture !== null && slug && <img alt="" src={mediaUrl(slug, shot.picture)} />}
              <span className="fy-sceneghost__tag">{shot.title}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** What the scene's own panel says (293c, 293e), each with whether it holds. */
export interface SceneFacts {
  length: string;
  shots: { text: string; ok: boolean };
  /** Its set-ups against turn 291's rule, none twice in a row; null for a film cut to a song, where a jump is the style. */
  setUps: { text: string; ok: boolean } | null;
  /** How it comes in and goes out of its neighbours; a scene not laid out says where it goes instead. */
  in: string | null;
  out: string | null;
  goes: string | null;
  /** The room under it: its Ambience, by name. */
  room: string;
}

/**
 * The scene, read for its panel from the record the Cut edits. Nothing here is decoded: the
 * room is what the Ambience under it is called, a join is a cut unless a crossfade is filed on it.
 */
export function sceneFacts(input: {
  production: ProductionBundle;
  timeline: ProductionTimeline | null;
  scene: CutScene;
  scenes: readonly CutScene[];
  frameRate: FrameRate;
  /** The shelf, as the Checks are given it: a placed file is a shot's by its links. */
  artifacts?: CutChecksInput["artifacts"];
}): SceneFacts {
  const { production, timeline, scene, scenes, frameRate, artifacts } = input;
  const stretch = scene.stretch;
  const length = stretch === null ? `${clock(scene.frames / frameRate)} planned` : `${clock(scene.frames / frameRate)} · from ${clock(stretch.startFrame / frameRate)}`;
  const shots = { text: `${scene.placed} of ${scene.shots} placed`, ok: scene.shots > 0 && scene.placed === scene.shots };
  const record = production.scenes.find((candidate) => candidate.id === scene.sceneId);
  let story: Shot[] = [];
  try { if (record) story = orderedShots(record); } catch { /* a flow that will not order has no set-ups to read */ }
  let setUps: SceneFacts["setUps"] = null;
  if (record && story.length > 0 && !cutToASong(production)) {
    const read = sceneSetUps(story, sceneUnderLook(record, production.meta.look).defaults, record.score?.setUps ?? []);
    const named = (repeats: readonly string[]) => repeats.length === 0 ? { text: `${read.setUps.length} · none twice in a row`, ok: true }
      : { text: `${read.setUps.length} · ${[...new Set(repeats)].join(", ")} twice in a row`, ok: false };
    if (stretch !== null && timeline !== null) {
      /*
       * Laid out, its joins are judged by the Checks' own rule (contracts setUpRepeats): one set-up
       * by staged position or the Score's letter, only where there is a cut, a take placed whole
       * coming in on its first shot and going out on its last. Read apart, the panel called a
       * board's unbroken take "twice in a row" while the Checks passed it (the editor review).
       * Nothing to judge leaves the row out, as the Checks leave their item out.
       */
      const judged = setUpRepeats({ production, timeline, ...(artifacts ? { artifacts } : {}) }, stretch);
      if (judged !== null && judged.judged > 0) setUps = named(judged.twice.map((repeat) => repeat.setUp ?? `shots ${repeat.shots.join(", ")}`));
    } else {
      // Not laid out, in the story's order: what the Score plans to cut.
      const order = story.map((shot) => shot.id), twice: string[] = [];
      for (let index = 1; index < order.length; index++) {
        const before = read.setUpOf.get(order[index - 1]!), after = read.setUpOf.get(order[index]!);
        if (before !== undefined && before === after) twice.push(after);
      }
      setUps = named(twice);
    }
  }
  const base = timeline === null ? null : basePictureTrack(timeline);
  const ordered = base === null ? [] : orderedTrackClips(base);
  let goes: string | null = null;
  if (stretch === null) {
    /*
     * Where Lay out will put it, said by the scenes that will stand either side of it there: the
     * frame is sceneInsertionFrame's, and its neighbours are read off the timeline at that frame,
     * not off the story, since placed scenes can stand in another order than the story's (codex on
     * PR 3534: with 3 before 1 on the timeline, scene 2 goes after 1, not "between 1 and 3").
     */
    const at = timeline === null ? 0 : sceneInsertionFrame(production, timeline, scene.sceneId).frame;
    const placed = scenes.filter((candidate) => candidate.stretch !== null);
    const earlier = placed.filter((candidate) => candidate.stretch!.endFrame <= at).sort((a, b) => b.stretch!.endFrame - a.stretch!.endFrame)[0];
    const later = placed.filter((candidate) => candidate.stretch!.startFrame >= at).sort((a, b) => a.stretch!.startFrame - b.stretch!.startFrame)[0];
    goes = earlier && later ? `between ${earlier.number} and ${later.number}` : earlier ? `after ${earlier.number}` : later ? `before ${later.number}`
      : ordered.some((clip) => clip.startFrame < at) ? "at the end" : "first";
  }
  const join = (left: string | undefined, right: string | undefined) => left !== undefined && right !== undefined
    && (timeline?.transitions ?? []).some((value) => value.leftClipId === left && value.rightClipId === right) ? "dissolve" : "cut";
  const first = stretch?.clipIds[0], last = stretch?.clipIds[stretch.clipIds.length - 1];
  const previous = stretch === null ? undefined : [...ordered].reverse().find((clip) => clip.startFrame + clip.durationFrames <= stretch.startFrame);
  const next = stretch === null ? undefined : ordered.find((clip) => clip.startFrame >= stretch.endFrame);
  const joined = (clip: typeof previous, frame: number, side: "in" | "out") => clip !== undefined && (side === "in" ? clip.startFrame + clip.durationFrames === frame : clip.startFrame === frame);
  /*
   * The picture across the join, named as what it is: the scene its clip is of, or, for a title or
   * an imported picture that is no scene's, the clip itself. The nearest scene on the timeline is not
   * always the picture beside the join (codex on PR 3534).
   */
  const sceneOfClip = timeline === null ? new Map<string, string>() : clipSceneIds(production, timeline);
  const across = (clip: NonNullable<typeof previous>) => {
    const owner = scenes.find((candidate) => candidate.sceneId === sceneOfClip.get(clip.id));
    return owner === undefined ? clip.source.label : sceneName(owner);
  };
  const inText = stretch === null ? null : joined(previous, stretch.startFrame, "in")
    ? `${join(previous!.id, first)} from ${across(previous!)}` : stretch.startFrame === 0 ? "the film's first frame" : "from black";
  // A hole the track keeps past its last clip is black the film still plays (codex on PR 3534).
  const outText = stretch === null ? null : joined(next, stretch.endFrame, "out")
    ? `${join(last, next!.id)} to ${across(next!)}` : next === undefined && (base?.endFrame ?? 0) <= stretch.endFrame ? "the film's last frame" : "to black";
  // The room: what plays under the scene's stretch as Ambience, by its role or on an Ambience lane, by the name it is placed under.
  let room = "none";
  if (timeline !== null && stretch !== null) {
    const beds = audibleTracks(timeline).filter((track) => AUDIO_TRACK_KINDS.has(track.kind)).flatMap((track) => track.clips
      .filter((clip) => (track.kind === "ambience" || effectiveAudioRole(track, clip) === "ambience") && clip.startFrame < stretch.endFrame && clip.startFrame + clip.durationFrames > stretch.startFrame));
    const names = [...new Set(beds.map((clip) => clip.source.label))];
    if (names.length > 0) room = names.length === 1 ? names[0]! : `${names[0]} · ${names.length - 1} more`;
  }
  return { length, shots, setUps, in: inText, out: outText, goes, room };
}

/**
 * The scene's own panel, over the film's settings (293c): its length and start, its shots placed,
 * its set-ups, how it comes in and goes out, its room; Open scene page and Lay out again.
 */
export function ScenePanel({ scene, facts, disabled, onOpenPage, onLayOutAgain, timing }: {
  timing?: ReactNode;
  scene: CutScene;
  facts: SceneFacts;
  disabled: boolean;
  onOpenPage: () => void;
  onLayOutAgain: (() => void) | null;
}) {
  const row = (label: string, value: string, ok?: boolean) => (
    <div className="fy-cutinspect__row" key={label}>
      <span>{label}</span>
      <strong>{ok !== undefined && <span className={`fy-dot fy-dot--${ok ? "ok" : "warn"}`} />}{value}</strong>
    </div>
  );
  return (
    <div className="fy-scenepanel" data-testid="scene-panel">
      <div className="fy-cutinspect__eyebrow">SCENE {scene.number}</div>
      <h2>{scene.title}</h2>
      <div className="fy-cutinspect__rows fy-scenepanel__rows">
        {row("Length", facts.length)}
        {row("Shots", facts.shots.text, facts.shots.ok)}
        {facts.setUps !== null && row("Set-ups", facts.setUps.text, facts.setUps.ok)}
        {facts.in !== null && row("In", facts.in)}
        {facts.out !== null && row("Out", facts.out)}
        {facts.goes !== null && row("Goes", facts.goes)}
        {row("Room", facts.room)}
      </div>
      <div className="fy-scenepanel__actions">
        <Button variant="secondary" size="sm" onClick={onOpenPage}>Open scene page</Button>
        {onLayOutAgain !== null && <Button variant="ghost" size="sm" disabled={disabled} onClick={onLayOutAgain}>Lay out again</Button>}
      </div>
      {timing}
      <div className="fy-cutinspect__eyebrow fy-scenepanel__film">THE FILM</div>
    </div>
  );
}

/**
 * An episode open in the Cut has its own panel over the film's settings (295), as a scene has
 * (293c): its length and start, its scenes and shots on the timeline, whether it is one range of
 * the film, and Export episode.
 */
export function EpisodePanel({ episode, frameRate, onExport, animatic }: {
  episode: CutEpisode;
  frameRate: FrameRate;
  onExport: (() => void) | null;
  animatic?: {
    production: ProductionBundle;
    artifacts: readonly ArtifactSidecar[];
    onScene: (sceneId: string) => void;
    onSeek: (seconds: number) => void;
  };
}) {
  const { production, artifacts } = animatic ?? {};
  const progress = useMemo(() => production && artifacts ? episodeAnimaticProgress(production, artifacts, episode.episodeId) : null,
    [production, artifacts, episode.episodeId]);
  const next = progress?.next;
  const count = episode.sceneCount;
  const laid = episode.scenes.filter((scene) => scene.stretch !== null).length;
  const row = (label: string, value: string, ok?: boolean) => (
    <div className="fy-cutinspect__row" key={label}>
      <span>{label}</span>
      <strong>{ok !== undefined && <span className={`fy-dot fy-dot--${ok ? "ok" : "warn"}`} />}{value}</strong>
    </div>
  );
  return (
    <div className="fy-scenepanel" data-testid="episode-panel">
      <div className="fy-cutinspect__eyebrow">EPISODE {episode.order}</div>
      {episodeTitle(episode) !== null && <h2>{episode.title}</h2>}
      <div className="fy-cutinspect__rows fy-scenepanel__rows">
        {row("Length", episode.stretch === null ? `${clock(episode.frames / frameRate)} planned` : `${clock(episode.frames / frameRate)} · from ${clock(episode.stretch.startFrame / frameRate)}`)}
        {row("Scenes", `${laid} of ${count} laid out`, count > 0 && laid === count)}
        {progress && row("Final review", `${progress.rows.filter(item => item.step === "reviewed").length} of ${count} scenes`)}
        {row("Shots", `${episode.placed} of ${episode.shots} placed`, episode.shots > 0 && episode.placed === episode.shots)}
        {episode.stretch !== null && row("Range", episode.refusal === null ? "one stretch of the film" : "another episode inside it", episode.refusal === null)}
      </div>
      {onExport !== null && (
        <div className="fy-scenepanel__actions">
          <Button variant="secondary" size="sm" disabled={episode.stretch === null || episode.refusal !== null} onClick={onExport}>Export episode</Button>
        </div>
      )}
      {animatic && next && <button type="button" className="fy-episode-next" onClick={() => animatic.onScene(next.sceneId)}>
        Next · Scene {next.position} · {next.title}
        <span>{next.action}</span>
      </button>}
      {animatic && progress && count > 0 && <details className="fy-episode-seek">
        <summary>Find a scene in this episode</summary>
        {progress.rows.map(item => {
          const scene = episode.scenes.find(scene => scene.episodePosition === item.position);
          if (!scene) return <p key={item.position}>Scene {item.position} · Missing scene. {item.action}</p>;
          const start = scene.stretch?.startFrame;
          const offset = episode.stretch && !episode.refusal && start !== undefined ? start - episode.stretch.startFrame : null;
          return <div key={item.position} className="fy-episode-seek__row">
            <button type="button" className="fy-episode-seek__position" disabled={offset === null}
              onClick={() => start !== undefined && animatic.onSeek(start / frameRate)}>
              Scene {item.position} · {item.title}
              <span>{start === undefined ? "Not laid out" : offset === null ? "Check episode order" : `Episode frame ${offset} · Cut frame ${start}`}</span>
            </button>
            <span>{item.action}</span>
            <button type="button" className="fy-episode-seek__open" onClick={() => animatic.onScene(item.sceneId)}>
              Open scene {item.position}
            </button>
          </div>;
        })}
      </details>}
      <div className="fy-cutinspect__eyebrow fy-scenepanel__film">THE FILM</div>
    </div>
  );
}
