import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import {
  characterLabels,
  cutFrames,
  dubCheckCount,
  DUB_CHECK_FRAMES,
  estimateMicroUsd,
  formatMicroUsd,
  orderedShots,
  productionShape,
  sceneSoundBoard,
  scoreDubPlan,
  soundBoardPlace,
  soundBoardTakeAt,
  type ArtifactSidecar,
  type DubCheckEffect,
  type ManifestModel,
  type ProductionBundle,
  type ProductionTimeline,
  type SceneRecord,
  type SceneScore,
  type ScorePatch,
  type ScoreSpot,
  type ScoreSpotPatch,
  type SoundBoard,
  type WorldBundle,
} from "@arke-studio/contracts";
import { mediaUrl } from "../../lib/media.js";
import { moveDubEffect, subscribeDubMoved, subscribeSceneWatch, useStoreSelector, watchSceneSound } from "../../lib/store.js";
import { characterPortraitPath, Portrait } from "../../components/portrait.js";
import { Check, ChevronLeft, ChevronRight, Play, Trash } from "../../components/icons.js";
import { shotPicturePath, takePicturePath } from "./boards.js";
import { sceneHeading, scoreColours } from "./score.js";
import { DUB_SPLIT_MODEL, LayOnCutPress, sceneDubState, useDubCheck } from "./lay-dub.js";

/*
 * The Score's Sound view (design turn 294): the scene as it is cut, on its own clock, a lane for each
 * person who speaks with the Score's lines on it, then Effects, Room and Music.
 *
 * Step 2 of its build adds cues, placed by hand (294b). A press on the Effects, Room or Music lane
 * opens an empty cue there; a press on a mark opens it. An open cue shows the frame it sits on, runs a
 * line down the board through that moment, and is moved a frame either way (Shift: a second), made
 * loud or soft, near or far, seen or not, and deleted. A line is timed the same way: opened, then
 * nudged, or moved by a press on its speaker's lane. Each cue is kept in its take's own seconds, so a
 * trim in the Cut never moves it; one whose moment the cut no longer plays is kept, and counted.
 *
 * The scene allows one write in flight, and a nudge is a press, so the open cue is edited here and
 * written a moment after the last change: a run of nudges is one version of the scene, not twenty.
 */

/** A ruler that reads: a step of whole seconds that puts five or six marks across the scene. */
function rulerStep(sec: number): number {
  for (const step of [1, 2, 5, 10, 15, 30, 60, 120, 300]) if (sec / step <= 6) return step;
  return 600;
}
const clock = (sec: number) => sec < 60 ? `${Math.round(sec * 10) / 10} s` : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
/** To the frame: a nudge has to show. */
const fine = (sec: number) => `${sec.toFixed(2)} s`;
const WRITE_AFTER_MS = 350;
type Lane = ScoreSpot["lane"];

/** A spot's fields as the patch sets them: every field named, so a write leaves nothing behind. */
function spotPatch(spot: ScoreSpot, previous?: ScoreSpot): ScoreSpotPatch {
  const what = spot.what?.trim();
  return {
    lane: spot.lane, takeId: spot.takeId, atSec: spot.atSec, endSec: spot.endSec ?? null, what: what || null, blockId: spot.blockId ?? null,
    ...(spot.followWord || previous?.followWord ? { followWord: spot.followWord ?? null } : {}),
    loud: spot.loud ?? null, near: spot.near ?? null, offScreen: spot.offScreen === true, dip: spot.dip === true, none: spot.none === true, by: spot.by,
  };
}
const sameSpot = (a: ScoreSpot, b: ScoreSpot) => JSON.stringify(spotPatch(a)) === JSON.stringify(spotPatch(b));
/** What a cue needs before it is worth keeping: an effect, a bed or music says what it is. */
const complete = (spot: ScoreSpot) => spot.lane === "line" || spot.dip === true || spot.none === true || (spot.what?.trim() ?? "") !== "";
const newSpotId = () => `sp_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
/** A bed under the whole scene, and the scene's no music: they are the scene's, and have no moment of their own. */
const sceneWide = (spot: ScoreSpot) => spot.endSec === undefined && ((spot.lane === "room" && spot.dip !== true) || (spot.lane === "music" && spot.none === true));

export function SceneScoreSound({ world, production, scene, score, artifacts, timeline, locked, suspended = false, proposed, refusalVersion, onScore, dubModel: givenDubModel, splitModel: givenSplitModel, onAskArke }: {
  world: WorldBundle;
  production: ProductionBundle;
  scene: SceneRecord;
  score: SceneScore;
  artifacts: readonly ArtifactSidecar[];
  timeline: ProductionTimeline;
  locked: boolean;
  suspended?: boolean;
  /**
   * The cues a card waiting in the dock would leave changed (Arke's Spot scene, design turn 294a): the
   * scene drawn is the scene as the card would leave it, and these are drawn outlined until it is decided.
   */
  proposed?: ReadonlySet<string>;
  refusalVersion: number;
  onScore: (patch: ScorePatch) => boolean;
  /**
   * Asks Arke for the scene's Dub card from the head's press (design turn 294b, 294c), priced by the
   * dubbing route the Studio has on; the route is read here, in this view's own chunk, so the scene
   * page's start-up script does not carry the dub. A route given is used as it is (the tests).
   */
  onAskArke?: (text: string) => void;
  dubModel?: ManifestModel;
  /** The split Lay on Cut sends a dub to; as with `dubModel`, one given is used as it is (the tests). */
  splitModel?: ManifestModel;
}) {
  const models = useStoreSelector(store => store.state?.app.manifest?.models);
  const disabled = useStoreSelector(store => store.state?.app.models.disabled);
  const dubModel = givenDubModel ?? models?.find(model => model.capability === "scene-dub" && !(disabled ?? []).includes(model.id));
  // Once the dub is back, the head lays it on the Cut (294d): split by the route the Studio has on.
  const splitModel = givenSplitModel ?? models?.find(model => model.provider === "fal" && model.id === DUB_SPLIT_MODEL && !(disabled ?? []).includes(model.id));
  const dubState = useMemo(() => sceneDubState(artifacts, timeline, production.meta.id, scene.id), [artifacts, timeline, production.meta.id, scene.id]);
  const onDub = onAskArke === undefined ? undefined
    : () => onAskArke(`Dub scene ${scene.number}, "${scene.title}": read get_scene_sound and propose one production-audio-generation card, operation dub, for this scene. Don't make anything else.`);
  // The scene's shots in its order, each with the blocks it covers: a scene whose flow will not order has none to offer.
  const shots = useMemo(() => { try { return orderedShots(scene); } catch { return []; } }, [scene]);
  const saved = useMemo(() => scene.score?.spots ?? [], [scene.score?.spots]);
  // The open cue as it is being edited, and whether the person has changed it since it opened.
  const [draft, setDraft] = useState<ScoreSpot | null>(null);
  const [touched, setTouched] = useState(false);
  const spots = useMemo(() => draft === null || !touched ? saved : [...saved.filter(spot => spot.id !== draft.id), draft], [saved, draft, touched]);
  const board = useMemo(() => sceneSoundBoard({ production, timeline, sceneId: scene.id, score, shots, spots, artifacts: world.artifacts }),
    [production, timeline, scene.id, shots, score, spots, world.artifacts]);
  const colours = useMemo(() => scoreColours(scene, world.sheets), [scene, world.sheets]);
  const labels = useMemo(() => characterLabels(world.sheets), [world.sheets]);

  // Written a moment after the last change, once nothing else is in flight; a refusal puts back what is kept.
  const write = useRef(onScore);
  write.current = onScore;
  useEffect(() => {
    if (draft === null || !touched || locked || !complete(draft)) return;
    const kept = saved.find(spot => spot.id === draft.id);
    if (kept !== undefined && sameSpot(kept, draft)) return;
    const timer = setTimeout(() => write.current({ spots: { [draft.id]: spotPatch(draft, kept) } }), WRITE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [draft, touched, locked, saved]);
  // A cue left before its write was due is written as it is left: switching cues, closing one, or leaving the view.
  const pending = useRef<() => void>(() => {});
  pending.current = () => {
    if (draft === null || !touched || locked || !complete(draft)) return;
    const kept = saved.find(spot => spot.id === draft.id);
    if (kept === undefined || !sameSpot(kept, draft)) write.current({ spots: { [draft.id]: spotPatch(draft, kept) } });
  };
  const flush = () => pending.current();
  useEffect(() => () => pending.current(), []);
  // The record answers the open cue (codex on PR 3700). Once a write lands, the draft is clean again; a
  // clean draft follows what others write to its cue (another window, Arke), and closes if they delete
  // it. Only an edit the record has not yet taken is written, so nothing is ever written back over it.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (draft === null) return;
    const kept = saved.find(spot => spot.id === draft.id);
    if (kept !== undefined) seen.current = draft.id;
    if (touched) {
      if (kept !== undefined && sameSpot(kept, draft)) setTouched(false);
      return;
    }
    if (kept !== undefined && !sameSpot(kept, draft)) setDraft(kept);
    else if (kept === undefined && seen.current === draft.id) setDraft(null);
  }, [saved, draft, touched]);
  const refusals = useRef(refusalVersion);
  useEffect(() => {
    if (refusals.current === refusalVersion) return;
    refusals.current = refusalVersion;
    setTouched(false);
    setDraft(current => current === null ? null : saved.find(spot => spot.id === current.id) ?? null);
  }, [refusalVersion, saved]);

  // The checks after a dub (rule 9), once it is split: asked again a moment after a cue or a lane changes.
  const checkOf = useMemo(() => board === null || dubState === null || dubState.stems.length === 0 ? null : JSON.stringify([dubState.stems, dubState.placed, board.startFrame,
    // The speaker too: a line given to another is held to another voice (codex on PR 3775).
    board.lanes.flatMap(row => row.lines.map(line => [line.key, line.speaker, line.atSec, line.endSec, line.text])),
    board.cues.map(cue => [cue.spot.id, cue.spot.lane, cue.atSec ?? null, cue.endSec ?? null, cue.outside])]), [board, dubState]);
  const check = useDubCheck(world.meta.worldId, production.meta.id, scene.id, checkOf);
  const checked = useMemo(() => check === null ? null : {
    lines: new Map(check.lines.map(line => [line.key, line] as const)),
    effects: new Map(check.effects.map(effect => [effect.spotId, effect] as const)),
    room: new Map(check.room.map(bed => [bed.spotId, bed] as const)),
    count: dubCheckCount(check),
    unasked: check.unasked.length,
  }, [check]);
  // Listening (294d): Watch draws the scene as the Cut plays it with its dub, or with the takes' own sound,
  // and plays it above the board, its playhead running down the board as it plays.
  const [listen, setListen] = useState<"dub" | "original">("dub");
  const [watch, setWatch] = useState<{ mode: "dub" | "original"; requestId: string; file?: string; reason?: string } | null>(null);
  const [watchSec, setWatchSec] = useState<number | null>(null);
  const watchPlayer = useRef<HTMLVideoElement>(null);
  // Sheet keeps the editor mounted. Pause a running preview and suppress autoplay
  // on a late response without losing the position or requesting another render.
  useEffect(() => {
    if (suspended) watchPlayer.current?.pause();
  }, [suspended]);
  useEffect(() => subscribeSceneWatch((event) => {
    setWatch(current => current === null || event.requestId !== current.requestId ? current
      : { ...current, ...(event.file !== undefined ? { file: event.file } : {}), ...(event.reason !== undefined ? { reason: event.reason } : {}) });
  }), []);
  const watchAs = (mode: "dub" | "original") => {
    const requestId = watchSceneSound(world.meta.worldId, production.meta.id, scene.id, mode);
    setWatchSec(null);
    setWatch(requestId === null ? { mode, requestId: "", reason: "The studio is disconnected" } : { mode, requestId });
  };
  // Moving an effect's sound onto its cue on the Cut, or back (rule 9): one press, answered as `dub.moved`.
  const [moving, setMoving] = useState<{ requestId: string; spotId: string } | null>(null);
  const [moveNote, setMoveNote] = useState<{ spotId: string; text: string } | null>(null);
  useEffect(() => subscribeDubMoved((event) => {
    if (moving === null || event.requestId !== moving.requestId) return;
    setMoving(null);
    setMoveNote(event.reason === undefined ? null : { spotId: event.spotId, text: event.reason });
  }), [moving]);
  const move = (spotId: string, back: boolean) => {
    if (moving !== null) return;
    const requestId = moveDubEffect(world.meta.worldId, production.meta.id, scene.id, spotId, back);
    if (requestId === null) setMoveNote({ spotId, text: "The studio is disconnected" });
    else { setMoveNote(null); setMoving({ requestId, spotId }); }
  };
  if (board === null) return null;
  const heardMark = <i className="fy-sound__ok" aria-label="Heard"><Check size={9} /></i>;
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

  const open = (spot: ScoreSpot) => { flush(); setDraft(spot); setTouched(false); };
  const close = () => { flush(); setDraft(null); setTouched(false); };
  const change = (next: ScoreSpot) => { setDraft(next); setTouched(true); };
  const isOpen = (id: string) => draft?.id === id;
  // Where a board time falls, as a cue's moment in its take: null on a clip that plays no take (a title, a still).
  const pressedAt = (event: MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const atSec = Math.min(board.sec, Math.max(0, (event.clientX - rect.left) / rect.width * board.sec));
    const shot = board.shots.find(row => atSec >= row.atSec && atSec < row.atSec + row.sec);
    const take = soundBoardTakeAt(board, atSec);
    return take === null || shot?.clock === undefined ? null : { ...take, endSec: Math.round((shot.clock.inSec + shot.sec * shot.clock.speed) * 1000) / 1000 };
  };
  // A press on an empty stretch of a lane: a new cue there, or, on a person's lane, the open line moved there.
  const pressLane = (lane: Lane, speaker?: string) => (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || locked) return;
    const at = pressedAt(event);
    if (at === null) return;
    if (lane === "line") {
      if (draft?.lane === "line" && board.lanes.find(row => row.speaker === speaker)?.lines.some(line => line.key === openLineKey)) {
        change({ ...draft, takeId: at.takeId, atSec: at.sec, ...(draft.endSec === undefined ? {} : { endSec: Math.round((at.sec + draft.endSec - draft.atSec) * 1000) / 1000 }) });
      }
      return;
    }
    flush();
    const bed = saved.find(spot => spot.lane === "room" && spot.dip !== true);
    // The room's first cue is its bed, under the whole scene; once it has one, a press is where it falls away, to the end of that shot.
    const spot: ScoreSpot = lane === "room" && bed !== undefined ? { id: newSpotId(), lane, takeId: at.takeId, atSec: at.sec, endSec: at.endSec, dip: true, by: "person" }
      : lane === "music" ? { id: newSpotId(), lane, takeId: at.takeId, atSec: at.sec, endSec: at.endSec, by: "person" }
      : { id: newSpotId(), lane, takeId: at.takeId, atSec: at.sec, by: "person" };
    setDraft(spot);
    // A fall-away says what it is by being one; it is kept the moment it is placed.
    setTouched(spot.dip === true);
  };

  // A line opened: its spot, or a new one where the line is drawn now, kept only once it is changed.
  const lineSpot = (blockId: string, atSec: number): ScoreSpot | null => {
    const kept = saved.find(spot => spot.lane === "line" && spot.blockId === blockId);
    if (kept !== undefined) return kept;
    const take = soundBoardTakeAt(board, atSec);
    return take === null ? null : { id: newSpotId(), lane: "line", takeId: take.takeId, atSec: take.sec, blockId, by: "person" };
  };
  const linesByKey = new Map(board.lanes.flatMap(lane => lane.lines.map(line => [line.key, line] as const)));
  const blockOfKey = new Map(score.beats.flatMap(beat => beat.lines).flatMap(line => line.blockId === undefined ? [] : [[line.key, line.blockId] as const]));
  const openLineKey = draft?.lane === "line" ? [...linesByKey.values()].find(line => blockOfKey.get(line.key) === draft.blockId)?.key : undefined;

  // The open cue's moment on the board, the shot under it, and a frame of it in its take.
  const shape = productionShape(production.meta);
  const lines = !production.spine && (shape.kind === "film" || shape.isEpisodic)
    ? [...linesByKey.values()].flatMap(line => line.blockId && line.hasReading
      ? [{ id: line.blockId, label: nameOf(line.speaker) + " · " + line.text.slice(0, 90) }] : []) : [];
  const linkedAt = draft?.followWord ? board.cues.find(cue => cue.spot.id === draft.id)?.atSec : undefined;
  const placed = draft === null || sceneWide(draft) ? undefined : !draft.followWord ? soundBoardPlace(board, draft.takeId, draft.atSec)
    : linkedAt === undefined ? undefined : { sec: linkedAt };
  const under = placed === undefined ? undefined : board.shots.findIndex(row => placed.sec >= row.atSec && placed.sec < row.atSec + row.sec);
  // A nudge lands on a frame of the cut, whichever take plays there: counted from frames, a run of them never drifts.
  const nudge = (frames: number) => {
    if (draft === null || draft.followWord || placed === undefined || locked) return;
    const frame = Math.min(Math.round(board.sec * board.frameRate) - 1, Math.max(0, Math.round(placed.sec * board.frameRate) + frames));
    const take = soundBoardTakeAt(board, frame / board.frameRate);
    if (take === null) return;
    change({ ...draft, takeId: take.takeId, atSec: take.sec, ...(draft.endSec === undefined ? {} : { endSec: Math.round((take.sec + draft.endSec - draft.atSec) * 1000) / 1000 }) });
  };
  // Deleting is never a write of the cue first: an unkept cue is let go of, a kept one taken away (codex on PR 3700).
  const remove = () => {
    if (draft === null) return;
    if (saved.some(spot => spot.id === draft.id) && !write.current({ spots: { [draft.id]: null } })) return;
    setDraft(null);
    setTouched(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (draft === null) return;
    if ((event.target as HTMLElement).tagName === "SELECT") return;
    const typing = ["INPUT", "TEXTAREA"].includes((event.target as HTMLElement).tagName);
    if (event.key === "Escape") { close(); event.stopPropagation(); return; }
    if (typing) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      nudge((event.key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? board.frameRate : 1));
      event.preventDefault();
      event.stopPropagation();
    } else if ((event.key === "Delete" || event.key === "Backspace") && !locked) {
      remove();
      event.preventDefault();
    }
  };

  const toggle = (id: string, spot: () => ScoreSpot | null) => () => {
    if (isOpen(id)) { close(); return; }
    const next = spot();
    if (next !== null) open(next);
  };
  const cueMark = (cue: SoundBoard["cues"][number]): ReactNode => {
    const { spot } = cue;
    if (cue.outside || cue.atSec === undefined) return null;
    const pressed = isOpen(spot.id);
    const common = { type: "button" as const, "aria-pressed": pressed, onClick: toggle(spot.id, () => spot), title: spot.what,
      "data-proposed": proposed?.has(spot.id) ? "true" : undefined };
    if (spot.lane === "effect") {
      const next = board.cues.filter(other => other.spot.lane === "effect" && !other.outside && (other.atSec ?? 0) > cue.atSec!).map(other => other.atSec!).sort((a, b) => a - b)[0] ?? board.sec;
      // Checked: heard on its frame, so many frames off it, or not heard (rule 9).
      const judged = checked?.effects.get(spot.id);
      const on = judged?.heard === true && judged.offsetFrames !== null && Math.abs(judged.offsetFrames) <= DUB_CHECK_FRAMES;
      const off = judged?.heard === true && !on && judged.offsetFrames !== null ? judged.offsetFrames : null;
      // Moved onto its cue (294d): the frames it was off, as the board said them before the move.
      const moved = on && judged?.movedFrames !== undefined ? -judged.movedFrames : null;
      return <button key={spot.id} {...common} className="fy-sound__fx" style={{ left: pct(cue.atSec), maxWidth: `calc(${pct(next - cue.atSec)} - 4px)` }}
        data-heard={judged === undefined ? undefined : on ? "yes" : off !== null ? "off" : "no"} data-moved={moved === null ? undefined : "true"}
        title={judged !== undefined && !judged.heard ? `${spot.what} · Not heard` : moved !== null ? `${spot.what} · Moved onto its cue` : spot.what}>
        {moved !== null ? <i className="fy-sound__moved fy-mono">{frames(moved)}</i> : on ? heardMark : off !== null ? <i className="fy-sound__off fy-mono">{frames(off)}</i> : null}<span>{spot.what}</span></button>;
    }
    if (spot.lane === "room") {
      if (spot.dip === true) return <button key={spot.id} {...common} className="fy-sound__dip" style={{ left: pct(cue.atSec), width: pct((cue.endSec ?? board.sec) - cue.atSec) }}>Falls away</button>;
      const bed = checked?.room.get(spot.id);
      return <button key={spot.id} {...common} className="fy-sound__room" style={{ left: pct(cue.atSec), width: pct((cue.endSec ?? board.sec) - cue.atSec) }}
        data-heard={bed === undefined ? undefined : bed.heard ? "yes" : "no"} title={bed !== undefined && !bed.heard ? `${spot.what} · Not heard` : spot.what}>
        {bed?.heard === true ? heardMark : null}<span>{spot.what}</span></button>;
    }
    if (spot.none === true) return <button key={spot.id} {...common} className="fy-sound__none" style={{ left: pct(cue.atSec), width: pct((cue.endSec ?? board.sec) - cue.atSec) }}>None</button>;
    return <button key={spot.id} {...common} className="fy-sound__music" style={{ left: pct(cue.atSec), width: pct((cue.endSec ?? Math.min(board.sec, cue.atSec + 2)) - cue.atSec) }}><span>{spot.what}</span></button>;
  };
  const lane = (kind: Exclude<Lane, "line">, label: string) => (
    <div className="fy-sound__row" data-lane={kind} key={kind}>
      <span className="fy-sound__label">{label}</span>
      <div className="fy-sound__track" data-pressable={locked ? undefined : "true"} onClick={pressLane(kind)}>
        {(() => {
          const levels = kind === "effect" ? check?.levels?.effects : kind === "room" ? check?.levels?.room : undefined;
          return levels === undefined || check?.levels === undefined ? null : <Wave levels={levels} stepSec={check.levels.stepSec} sec={board.sec} />;
        })()}
        {board.cues.filter(cue => cue.spot.lane === kind).map(cueMark)}
      </div>
    </div>
  );

  // A recording can time a line. Only a saved spot counts towards enabling a dub.
  const cues = board.lanes.reduce((count, row) => count + row.lines.filter(line => line.timed && line.spotId).length, 0) + board.cues.filter(cue => !cue.outside).length;
  const away = board.unplaced + board.outside;
  const held = board.cues.filter(cue => cue.spot.followWord && cue.outside);
  // The dub's price as its card will quote it: each part's whole seconds at the route's rate.
  const dubPrice = dubModel === undefined || held.length ? undefined : scoreDubPlan({ board, speakers: [] }).parts
    .reduce((sum, part) => sum + estimateMicroUsd(dubModel, { durationSec: Math.ceil(part.toSec - part.fromSec) }), 0);
  return (
    <section className="fy-score fy-sound" aria-label="Score" data-testid="scene-score" data-view="sound" onKeyDown={onKeyDown}>
      {heading === null ? null : <p className="fy-score__slug">{heading}</p>}
      <div className="fy-sound__head">
        <span className="fy-sound__sum fy-mono">{clock(board.sec)} · {board.shots.length} {board.shots.length === 1 ? "shot" : "shots"}{checked !== null ? ` · ${checked.count.heard} of ${checked.count.cues} cues heard` : cues > 0 ? ` · ${cues} ${cues === 1 ? "cue" : "cues"}` : ""}{away > 0 ? ` · ${away} not in the cut` : ""}{checked !== null && checked.unasked > 0 ? ` · ${checked.unasked} not asked for` : ""}</span>
        {dubState?.laid === true ? <>
          {/* The dub laid, it is listened to (294d): as the Cut plays it, or with the takes' own sound. */}
          <div className="fy-sw__layouts fy-sound__ab" role="group" aria-label="Listen to">
            {(["dub", "original"] as const).map(mode => <button key={mode} type="button" aria-pressed={listen === mode}
              onClick={() => { setListen(mode); if (watch !== null && watch.mode !== mode) watchAs(mode); }}>{mode === "dub" ? "Dub" : "Original"}</button>)}
          </div>
          <button type="button" className="ui-btn ui-btn--outline ui-btn--sm fy-sound__watchpress" aria-pressed={watch !== null}
            aria-busy={watch !== null && watch.file === undefined && watch.reason === undefined ? true : undefined}
            onClick={() => { if (watch !== null) { setWatch(null); setWatchSec(null); } else watchAs(listen); }}><Play size={13} />Watch</button>
        </> : null}
        {dubState !== null && !dubState.laid && splitModel !== undefined ? (
          <LayOnCutPress worldId={world.meta.worldId} productionId={production.meta.id} sceneId={scene.id} artifacts={artifacts}
            parts={dubState.parts} split={dubState.split} model={splitModel} locked={locked} refusal={dubState.refusal} />
        ) : onDub === undefined || dubModel === undefined ? null : (
          <button type="button" className="ui-btn ui-btn--primary ui-btn--sm fy-sound__dub" disabled={locked || cues === 0 || !!held.length || touched} onClick={onDub}>
            Dub scene{dubPrice === undefined || cues === 0 ? "" : ` · ${formatMicroUsd(dubPrice)}`}
          </button>
        )}
      </div>
      {held.length > 0 && <p>Choose Measure speech locally in the animatic review, or check that the sound fits in the scene.{" "}
        {held.map(({ spot }) => <button key={spot.id} type="button" className="ui-btn ui-btn--outline ui-btn--sm"
          aria-pressed={isOpen(spot.id)} onClick={toggle(spot.id, () => spot)}>Review {spot.dip ? "room dip" : spot.what || "effect"}</button>)}
      </p>}
      {watch === null ? null : watch.file !== undefined && slug !== undefined
        ? <video key={watch.file} ref={watchPlayer} className="fy-sound__watch" src={mediaUrl(slug, watch.file)} controls autoPlay={!suspended} playsInline data-mode={watch.mode}
            onTimeUpdate={event => setWatchSec(event.currentTarget.currentTime)} onEnded={() => setWatchSec(null)} />
        : watch.reason !== undefined ? <p className="fy-sound__note" role="status">{watch.reason}</p> : null}
      {board.lanes.some(row => row.lines.some(line => !line.timed)) && <small>Outlined lines use rehearsal timing.</small>}
      <div className="fy-sound__board" data-dubbed={check?.levels === undefined ? undefined : "true"}>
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
        {board.lanes.map(row => {
          const colour = colours.get(row.speaker) ?? "var(--foreground)";
          return <div key={row.speaker} className="fy-sound__row" data-lane={row.speaker} style={{ "--who": colour } as CSSProperties}>
            <span className="fy-sound__label">
              {slug === undefined ? null : <span className="fy-sound__face"><Portrait worldSlug={slug} path={characterPortraitPath(world, row.speaker)} label="" radius={999} /></span>}
              {nameOf(row.speaker)}
            </span>
            <div className="fy-sound__track" onClick={pressLane("line", row.speaker)}>
              {check?.levels?.voices === undefined ? null
                : <Wave levels={check.levels.voices} stepSec={check.levels.stepSec} sec={board.sec} within={row.lines.map(line => [line.atSec, line.endSec] as const)} />}
              {row.lines.map((line, index) => {
                const blockId = blockOfKey.get(line.key);
                // At least as long as it is heard, and as long as its words need up to the speaker's next line, as the design draws it.
                const room = Math.max(line.endSec, row.lines.slice(index + 1).map(next => next.atSec).find(at => at > line.atSec) ?? board.sec) - line.atSec;
                const id = line.spotId ?? `line:${line.key}`;
                const pressed = openLineKey === line.key;
                // Checked: heard where it is timed, in the speaker's voice, with its words (rule 9).
                const judged = checked?.lines.get(line.key);
                const right = judged !== undefined && judged.heard && judged.voice !== "wrong" && judged.words !== "wrong";
                const why = judged === undefined || right ? null : !judged.heard ? "Not heard" : judged.voice === "wrong" ? "Another voice" : judged.said ? `Heard “${judged.said}”` : "Other words";
                const timing = line.cutFrames ? cutFrames(line.cutFrames) : null;
                return <button key={line.key} type="button" className="fy-sound__line" data-timed={line.timed ? "true" : "false"} aria-pressed={pressed}
                  title={[line.text, timing, line.cueFrame !== undefined && "Sound cue at Cut frame " + line.cueFrame, why].filter(Boolean).join(" · ")}
                  data-heard={judged === undefined ? undefined : right ? "yes" : "no"}
                  data-proposed={line.spotId !== undefined && proposed?.has(line.spotId) ? "true" : undefined}
                  style={{ left: pct(line.atSec), minWidth: pct(line.endSec - line.atSec),
                    maxWidth: line.cutFrames ? pct(line.endSec - line.atSec) : `calc(${pct(room)} - 4px)` }}
                  onClick={blockId === undefined ? undefined : () => { if (pressed) close(); else { const spot = lineSpot(blockId, line.atSec); if (spot !== null) open(spot); } }}
                  data-cue={id}>
                  {right ? heardMark : null}<span>{line.text}</span>{line.added ? <i className="fy-score__added" title="Added to the book's words">+</i> : null}
                </button>;
              })}
            </div>
          </div>;
        })}
        {lane("effect", "Effects")}
        {lane("room", "Room")}
        {lane("music", "Music")}
        {placed === undefined ? null : <span className="fy-sound__play" style={{ "--at": placed.sec / board.sec } as CSSProperties} />}
        {watchSec === null ? null : <span className="fy-sound__play fy-sound__play--watch" style={{ "--at": Math.min(1, watchSec / board.sec) } as CSSProperties} />}
      </div>
      {draft === null ? null : (
        <CuePanel
          spot={draft}
          lines={lines}
          board={board}
          placed={placed}
          shotNumber={under === undefined || under < 0 ? undefined : under + 1}
          kept={saved.some(spot => spot.id === draft.id)}
          locked={locked}
          words={draft.lane === "line" ? linesByKey.get(openLineKey ?? "")?.text : undefined}
          frame={frameOf(production, slug, draft, board, under, picture, linkedAt)}
          onChange={change}
          onNudge={nudge}
          onDelete={remove}
          heard={draft.lane !== "effect" || placed === undefined ? undefined : heardOf(checked?.effects.get(draft.id), placed.sec, moving?.spotId === draft.id,
            moveNote?.spotId === draft.id ? moveNote.text : null, back => move(draft.id, back))}
        />
      )}
    </section>
  );
}

/** The frame a cue sits on: its take at its moment, or the picture of the shot it falls in. */
function frameOf(production: ProductionBundle, slug: string | undefined, spot: ScoreSpot, board: SoundBoard, under: number | undefined,
  picture: (shotId: string | undefined, takeId: string | undefined) => string | null, linkedAt?: number): { video?: string; sec: number; still: string | null } {
  const source = !spot.followWord ? { takeId: spot.takeId, sec: spot.atSec } : linkedAt === undefined ? null : soundBoardTakeAt(board, linkedAt);
  const take = production.takes.find(candidate => candidate.id === source?.takeId);
  const shot = under === undefined || under < 0 ? undefined : board.shots[under];
  const still = shot === undefined ? null : picture(shot.shotId, shot.takeId);
  const video = typeof take?.media === "string" && slug !== undefined ? mediaUrl(slug, `productions/${production.meta.id}/takes/${take.id}/${take.media}`) : undefined;
  return { ...(video === undefined ? {} : { video }), sec: source?.sec ?? 0, still };
}

const LOUD = [["Soft", "soft"], ["Normal", "normal"], ["Loud", "loud"]] as const;
const NEAR = [["Close", "close"], ["Room", "room"], ["Far", "far"]] as const;

/**
 * A lane's sound under its cues (294d): a level every tenth of a second, drawn as one path of bars as the
 * Cut draws a clip's, and only within `within` where it is given (a speaker's lines on the one voices lane).
 */
function Wave({ levels, stepSec, sec, within }: { levels: readonly number[]; stepSec: number; sec: number; within?: ReadonlyArray<readonly [number, number]> }) {
  let path = "";
  levels.forEach((level, index) => {
    const at = index * stepSec;
    if (level < 0.02 || (within !== undefined && !within.some(([from, to]) => at >= from && at < to))) return;
    path += `M${index} ${(50 - level * 48).toFixed(1)}h0.7v${(level * 96).toFixed(1)}h-0.7z`;
  });
  return path === "" ? null : <svg className="fy-sound__wave" viewBox={`0 0 ${Math.max(1, Math.round(sec / stepSec))} 100`} preserveAspectRatio="none" aria-hidden="true"><path d={path} /></svg>;
}

/** A signed frame count as the board says it: "+12 fr", "−3 fr". */
const frames = (count: number) => `${count > 0 ? "+" : count < 0 ? "−" : ""}${Math.abs(count)} fr`;

/** The cue panel's Heard row for a checked effect: where its sound was heard, and Move or Undo. */
function heardOf(judged: DubCheckEffect | undefined, at: number | undefined, busy: boolean, note: string | null, onMove: (back: boolean) => void):
  { text: string; action?: { label: "Move" | "Undo"; run: () => void }; busy: boolean; note: string | null } | undefined {
  if (judged === undefined) return undefined;
  if (!judged.heard || judged.offsetFrames === null) return { text: "Not heard", busy, note };
  // In 294d's words: "3 frames late · moved to 19.6 s".
  const off = (count: number) => `${Math.abs(count)} ${Math.abs(count) === 1 ? "frame" : "frames"} ${count > 0 ? "late" : "early"}`;
  const on = Math.abs(judged.offsetFrames) <= DUB_CHECK_FRAMES;
  if (on && judged.movedFrames !== undefined) {
    return { text: `${off(-judged.movedFrames)}${at === undefined ? "" : ` · moved to ${at.toFixed(1)} s`}`, action: { label: "Undo", run: () => onMove(true) }, busy, note };
  }
  if (on) return { text: "On its frame", busy, note };
  return { text: off(judged.offsetFrames), action: { label: "Move", run: () => onMove(false) }, busy, note };
}

function CuePanel({ spot, board, lines, placed, shotNumber, kept, locked, words, frame, onChange, onNudge, onDelete, heard }: {
  spot: ScoreSpot;
  board: SoundBoard;
  lines: { id: string; label: string }[];
  placed: { sec: number } | undefined;
  shotNumber: number | undefined;
  kept: boolean;
  locked: boolean;
  words: string | undefined;
  frame: { video?: string; sec: number; still: string | null };
  onChange: (spot: ScoreSpot) => void;
  onNudge: (frames: number) => void;
  onDelete: () => void;
  heard?: ReturnType<typeof heardOf>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // The Score scrolls inside the page: a cue opened under the fold is brought just into view.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { panel.current?.scrollIntoView?.({ block: "nearest" }); }, [spot.id]);
  // The frame follows the cue as it is nudged: the take seeks rather than reloads.
  useEffect(() => { if (video.current !== null && Number.isFinite(frame.sec)) video.current.currentTime = frame.sec; }, [frame.sec, frame.video]);
  const set = (fields: Partial<ScoreSpot>) => {
    const next = { ...spot, ...fields } as Record<string, unknown>;
    for (const [key, value] of Object.entries(fields)) if (value === undefined) delete next[key];
    onChange(next as ScoreSpot);
  };
  const seg = (label: string, options: readonly (readonly [string, string])[], on: string | undefined, pick: (value: string) => void) => (
    <div className="fy-sound__cuerow"><span>{label}</span>
      <div className="fy-sw__layouts fy-sound__seg" role="group" aria-label={label}>
        {options.map(([text, value]) => <button key={value} type="button" aria-pressed={on === value} disabled={locked} onClick={() => pick(value)}>{text}</button>)}
      </div>
    </div>
  );
  const wide = sceneWide(spot);
  const canFollow = spot.lane === "effect" || (spot.lane === "room" && spot.dip && spot.endSec !== undefined);
  const titled = spot.lane === "line" ? <h3>{words}</h3>
    : spot.dip === true ? <h3>Falls away</h3>
    : spot.none === true ? <h3>None</h3>
    : <input className="fy-sound__what" value={spot.what ?? ""} placeholder="What is heard" aria-label="What is heard" disabled={locked} autoFocus={!kept}
        onChange={event => set({ what: event.target.value })} />;
  return (
    <div className="fy-sound__cue" data-testid="sound-cue" ref={panel}>
      {frame.video !== undefined
        ? <video ref={video} className="fy-sound__frame" src={frame.video} poster={frame.still ?? undefined} preload="auto" muted playsInline aria-hidden="true" onLoadedMetadata={event => { event.currentTarget.currentTime = frame.sec; }} />
        : frame.still === null ? <span className="fy-sound__frame" /> : <img className="fy-sound__frame" src={frame.still} alt="" draggable={false} />}
      <div className="fy-sound__cuebody">
        <div className="fy-sound__cuetop">
          {titled}
          {kept ? <span className="fy-sound__from">{spot.by === "arke" ? "Arke" : "You"}</span> : null}
          <span className="fy-sound__push" />
          {spot.lane === "music" ? <button type="button" className="ui-btn ui-btn--outline ui-btn--sm" aria-pressed={spot.none === true} disabled={locked}
            onClick={() => spot.none === true ? set({ none: undefined }) : set({ none: true, what: undefined, endSec: undefined })}>None</button> : null}
          {kept ? <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" aria-label="Delete" title="Delete" disabled={locked} onClick={onDelete}><Trash size={14} /></button> : null}
        </div>
        {canFollow && (lines.length > 0 || spot.followWord) && (
          <label className="fy-sound__cuerow">Follow first word
            <select aria-label="Follow first word" disabled={locked} value={spot.followWord ?? ""}
              onChange={event => set({ followWord: event.target.value || undefined })}>
              <option value="">Keep take time</option>
              {spot.followWord && !lines.some(line => line.id === spot.followWord) && <option value={spot.followWord}>Line unavailable</option>}
              {lines.map(line => <option key={line.id} value={line.id}>{line.label}</option>)}
            </select>
          </label>
        )}
        {wide ? null : (
          <div className="fy-sound__cuerow"><span>At</span>
            <b className="fy-mono">{placed === undefined ? "Not in the cut" : spot.followWord
              ? `Cut frame ${board.startFrame + Math.round(placed.sec * board.frameRate)}`
              : `${fine(placed.sec)}${shotNumber === undefined ? "" : ` · shot ${shotNumber}`}`}</b>
            {!spot.followWord && <>
            <button type="button" className="ui-btn ui-btn--outline ui-btn--sm fy-sound__nudge" aria-label="A frame earlier" title="A frame earlier (Shift: a second)" disabled={locked || placed === undefined} onClick={event => onNudge(event.shiftKey ? -board.frameRate : -1)}><ChevronLeft size={14} /></button>
            <button type="button" className="ui-btn ui-btn--outline ui-btn--sm fy-sound__nudge" aria-label="A frame later" title="A frame later (Shift: a second)" disabled={locked || placed === undefined} onClick={event => onNudge(event.shiftKey ? board.frameRate : 1)}><ChevronRight size={14} /></button>
            </>}
          </div>
        )}
        {heard === undefined ? null : (
          <div className="fy-sound__cuerow" data-row="heard"><span>Heard</span>
            <b className="fy-mono">{heard.text}</b>
            {heard.action === undefined ? null : <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" disabled={locked || heard.busy} aria-busy={heard.busy || undefined}
              onClick={heard.action.run}>{heard.action.label}</button>}
            {heard.note === null ? null : <span className="fy-sound__note" role="status">{heard.note}</span>}
          </div>
        )}
        {spot.lane === "line" || spot.lane === "effect" || (spot.lane === "room" && spot.dip !== true) ? seg("Loud", LOUD, spot.loud ?? "normal", value => set({ loud: value === "normal" ? undefined : value as ScoreSpot["loud"] })) : null}
        {spot.lane === "line" || spot.lane === "effect" || (spot.lane === "room" && spot.dip !== true) ? seg("Near", NEAR, spot.near, value => set({ near: value as ScoreSpot["near"] })) : null}
        {spot.lane === "line" || spot.lane === "effect" ? seg("Seen", [["On screen", "on"], ["Off", "off"]], spot.offScreen === true ? "off" : "on", value => set({ offScreen: value === "off" ? true : undefined })) : null}
      </div>
    </div>
  );
}
