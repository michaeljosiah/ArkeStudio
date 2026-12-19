import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { BENCH_FIX_MARKS_MOST, BENCH_FOLLOW_PRESSES_MOST, type BenchFollowRun, type BenchFollowState, type BenchSpotMark, type BenchTake } from "@arke-studio/contracts";
import { BenchTransport } from "./bench-player.js";
import { Brush, Check } from "./icons.js";
import { Button } from "./ui.js";
import { sendBenchFixSpot, sendBenchFollowSpot, subscribeBenchSpotFixed, subscribeBenchSpotFollowed, subscribeCommandFailures } from "../lib/store.js";

/**
 * Fix a spot (design turn 297): a brush among a finished picture's or take's tools. While it is
 * on, a press on a picture marks a spot, a drag marks a run of them, and the bar under the picture
 * paints them out. On a take (297c) the press is on a paused frame: the spot is followed through
 * the take at once, and where it was followed shows under the player, eight frames up close,
 * before anything is made. The coordinator fills on this computer, free; the fix lands as the next
 * take, and the take it came from is left as it was.
 */

/** Where a take's spot was followed (design turn 297c), as the coordinator answered. */
export interface FollowView {
  frames: number;
  runs: BenchFollowRun[];
  crops: Array<{ frame: number; state: BenchFollowState }>;
  sprite: string | null;
  /** Frames followed surely, and frames painted but worth a look. */
  followed: number;
  toCheck: number;
}

/** Each brush size's radius on screen, in CSS pixels: what a press covers is what the ring shows. */
export const BRUSH_PX = { small: 6, medium: 12, large: 22 } as const;
export type BrushSize = keyof typeof BRUSH_PX;

export interface FixSpot {
  on: boolean;
  marks: BenchSpotMark[];
  size: BrushSize;
  pending: boolean;
  refusal: string | null;
  toggle(): void;
  setSize(size: BrushSize): void;
  mark(mark: BenchSpotMark): void;
  cancel(): void;
  fix(): void;
  /** On a take (design turn 297c): where its spot was followed, and whether a follow is under way. */
  video: boolean;
  follow: FollowView | null;
  following: boolean;
  /** The close-ups as they are, or as Local would leave them. */
  show: "before" | "after";
  setShow(show: "before" | "after"): void;
  /** The frame a close-up or a stretch to check asks the player to show, with when it was asked. */
  seek: { frame: number; at: number } | null;
  seekTo(frame: number): void;
}

const followView = (answer: { frames?: number; runs?: BenchFollowRun[]; crops?: FollowView["crops"]; sprite?: string }): FollowView => {
  const runs = answer.runs ?? [];
  const count = (state: BenchFollowState) => runs.filter((run) => run.state === state).reduce((sum, run) => sum + run.to - run.from + 1, 0);
  return { frames: answer.frames ?? 1, runs, crops: answer.crops ?? [], sprite: answer.sprite ?? null, followed: count("followed"), toCheck: count("check") };
};

/** The brush's state for the take on the wall; another take selected puts it away. */
export function useFixSpot(worldId: string, sessionId: string, take: BenchTake | null, applies: boolean): FixSpot {
  const [onFor, setOnFor] = useState<string | null>(null);
  const [marks, setMarks] = useState<BenchSpotMark[]>([]);
  const [size, setSize] = useState<BrushSize>("medium");
  const [pending, setPending] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [follow, setFollow] = useState<FollowView | null>(null);
  const [following, setFollowing] = useState<string | null>(null);
  const [show, setShow] = useState<"before" | "after">("after");
  const [seek, setSeek] = useState<{ frame: number; at: number } | null>(null);
  const pendingRef = useRef<string | null>(null);
  pendingRef.current = pending;
  const followingRef = useRef<string | null>(null);
  followingRef.current = following;
  const takeId = take?.id ?? null;
  const video = take?.request.mode === "video";
  const forget = () => {
    setMarks([]);
    setRefusal(null);
    setPending(null);
    setFollow(null);
    setFollowing(null);
    setSeek(null);
  };
  useEffect(() => {
    setOnFor(null);
    forget();
  }, [takeId]);
  useEffect(() => {
    const fixed = subscribeBenchSpotFixed((answer) => {
      if (answer.requestId !== pendingRef.current) return;
      setPending(null);
      if (answer.reason !== undefined) { setRefusal(answer.reason); return; }
      // The fix is the next take and the wall moves to it; the brush is put away with it.
      setOnFor(null);
      setMarks([]);
    });
    const followed = subscribeBenchSpotFollowed((answer) => {
      if (answer.requestId !== followingRef.current) return;
      setFollowing(null);
      if (answer.reason !== undefined) { setRefusal(answer.reason); setFollow(null); return; }
      setFollow(followView(answer));
    });
    // A press the coordinator could not carry out at all ends as a failed command, not an
    // answer; without this the button would stay on "Fixing…" for good (codex on PR 3786).
    const failed = subscribeCommandFailures((failure) => {
      if (failure.requestId === null) return;
      if (failure.command === "bench-follow-spot" && failure.requestId === followingRef.current) {
        setFollowing(null);
        setRefusal(failure.reason);
        return;
      }
      if (failure.command !== "bench-fix-spot" || failure.requestId !== pendingRef.current) return;
      setPending(null);
      setRefusal(failure.reason);
    });
    return () => { fixed(); followed(); failed(); };
  }, []);
  const on = applies && takeId !== null && onFor === takeId;
  return {
    on,
    marks: on ? marks : [],
    size,
    pending: pending !== null,
    refusal: on ? refusal : null,
    toggle: () => {
      forget();
      setOnFor(on ? null : takeId);
    },
    setSize,
    mark: (mark) => {
      setRefusal(null);
      if (video) {
        // A take's press is one place on one frame; pressed again near it on that frame, it moves.
        // Each press is followed at once, every press together (design turn 297c).
        if (takeId === null || mark.frame === undefined) return;
        const kept = marks.filter((other) => other.frame !== mark.frame || Math.hypot(other.x - mark.x, other.y - mark.y) > mark.r * 2);
        const next = [...kept, mark].slice(-BENCH_FOLLOW_PRESSES_MOST);
        setMarks(next);
        const requestId = sendBenchFollowSpot(worldId, sessionId, takeId, next);
        if (requestId === null) setRefusal("Not connected - try again.");
        else setFollowing(requestId);
        return;
      }
      setMarks((current) => {
        if (current.length >= BENCH_FIX_MARKS_MOST) return current;
        // A drag lays a mark every half a brush, so a long stroke stays a handful of marks.
        const last = current.at(-1);
        if (last !== undefined && last.r === mark.r && Math.hypot(last.x - mark.x, last.y - mark.y) < mark.r / 2) return current;
        return [...current, mark];
      });
    },
    cancel: () => {
      setOnFor(null);
      forget();
    },
    fix: () => {
      if (takeId === null || marks.length === 0 || pending !== null) return;
      if (video && (following !== null || follow === null || follow.followed + follow.toCheck === 0)) return;
      const requestId = sendBenchFixSpot(worldId, sessionId, takeId, marks);
      if (requestId === null) setRefusal("Not connected - try again.");
      else setPending(requestId);
    },
    video,
    follow: on ? follow : null,
    following: on && following !== null,
    show,
    setShow,
    seek: on ? seek : null,
    seekTo: (frame) => setSeek({ frame, at: Date.now() }),
  };
}

/** The tool on the take's row: the brush, pressed while it is on. */
export function FixSpotTool({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="fy-bench__rowicon fy-tip"
      data-tip="Fix a spot"
      aria-label="Fix a spot"
      aria-pressed={on}
      data-testid="bench-fix-spot"
      onClick={onToggle}
    >
      <Brush size={14} />
    </button>
  );
}

/**
 * The picture while the brush is on, in a box its own shape, so a mark is a share of the picture
 * wherever it is drawn: each press a disc the brush's size, and the ring following the pointer.
 */
export function FixSpotPicture({ src, alt, size, marks, onMark }: {
  src: string;
  alt: string;
  size: BrushSize;
  marks: readonly BenchSpotMark[];
  onMark: (mark: BenchSpotMark) => void;
}) {
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const pressing = useRef(false);
  const at = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return null;
    const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return null;
    return { x, y, r: Math.min(0.25, BRUSH_PX[size] / box.width), px: { x: event.clientX - box.left, y: event.clientY - box.top } };
  };
  const place = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = at(event);
    if (point === null) return;
    onMark({ x: point.x, y: point.y, r: point.r });
  };
  return (
    <div
      className="fy-bench__fixpic"
      data-testid="bench-fix-picture"
      // Sized against the wall's own box (a size container), so the box is the picture, not a letterbox round it.
      style={{ "--fix-aspect": `${natural?.width ?? 16} / ${natural?.height ?? 9}`, "--fix-aspect-w": natural?.width ?? 16, "--fix-aspect-h": natural?.height ?? 9 } as CSSProperties}
      onPointerDown={(event) => {
        pressing.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        place(event);
      }}
      onPointerMove={(event) => {
        const point = at(event);
        setPointer(point === null ? null : point.px);
        if (pressing.current) place(event);
      }}
      onPointerUp={() => { pressing.current = false; }}
      onPointerCancel={() => { pressing.current = false; }}
      onPointerLeave={() => setPointer(null)}
    >
      <img
        src={src}
        alt={alt}
        className="fy-bench__image"
        draggable={false}
        onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      />
      {marks.map((mark, index) => (
        <span
          key={index}
          className="fy-bench__fixmark"
          aria-hidden="true"
          style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.r * 200}%` }}
        />
      ))}
      {pointer !== null && (
        <span
          className="fy-bench__fixbrush"
          aria-hidden="true"
          style={{ left: pointer.x, top: pointer.y, width: BRUSH_PX[size] * 2, height: BRUSH_PX[size] * 2 }}
        />
      )}
    </div>
  );
}

const DOT: Record<BrushSize, number> = { small: 2, medium: 3.5, large: 5 };
const SIZE_NAME: Record<BrushSize, string> = { small: "Small brush", medium: "Brush", large: "Large brush" };

/**
 * The bar in place of the wall's actions while the brush is on (design 297a): the fill, the
 * brush's size, Cancel and Fix with its price. Model is drawn and off until a model declares
 * the edit task mode; Local is the fill there is.
 */
export function FixSpotBar({ fix }: { fix: FixSpot }) {
  return (
    <div className="fy-bench__wallactions fy-bench__fixbar" data-testid="bench-fix-bar">
      <div className="fy-bench__mode" role="group" aria-label="Fill">
        <button type="button" aria-pressed="true">Local</button>
        <button type="button" aria-pressed="false" disabled title="No model fills a spot yet">Model</button>
      </div>
      {/* A take's spot is pressed once, not painted; there is no brush to size (297c). */}
      {!fix.video && (
        <div className="fy-bench__mode fy-bench__fixsizes" role="group" aria-label="Brush">
          {(Object.keys(BRUSH_PX) as BrushSize[]).map((size) => (
            <button key={size} type="button" aria-pressed={fix.size === size} aria-label={SIZE_NAME[size]} onClick={() => fix.setSize(size)}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r={DOT[size]} fill="currentColor" /></svg>
            </button>
          ))}
        </div>
      )}
      {fix.refusal !== null && (
        <span role="alert" className="fy-bench__toolrefusal" data-testid="bench-fix-refusal">{fix.refusal}</span>
      )}
      <span style={{ flex: 1 }} />
      <Button variant="outline" onClick={fix.cancel}>Cancel</Button>
      <Button
        variant="primary"
        data-testid="bench-fix"
        disabled={fix.marks.length === 0 || fix.pending || (fix.video && (fix.following || fix.follow === null || fix.follow.followed + fix.follow.toCheck === 0))}
        onClick={fix.fix}
      >
        {fix.pending ? "Fixing…" : "Fix · free"}
      </Button>
    </div>
  );
}

/** A take's frame for a time on its player: the frame shown, counted from 0. */
export const frameAt = (seconds: number, frameRate: number) => (Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds * frameRate + 0.01)) : 0);

/**
 * A take while the brush is on (design turn 297c): paused, and a press on the picture marks the
 * spot on the frame showing; each press is a pin on its own frame. The transport under it plays
 * and seeks as the Bench player's does, to find the frame to press.
 */
export function FixSpotTake({ src, frameRate, marks, seek, onPress }: {
  src: string;
  frameRate: number;
  marks: readonly BenchSpotMark[];
  seek: { frame: number; at: number } | null;
  onPress: (mark: BenchSpotMark) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [playing, setPlaying] = useState(false);
  const shown = frameAt(time, frameRate);
  useEffect(() => {
    const el = video.current;
    if (seek === null || el === null) return;
    el.pause?.();
    // The middle of the frame, so the frame shown is the frame named.
    el.currentTime = (seek.frame + 0.5) / frameRate;
    setTime(el.currentTime);
  }, [seek?.at]);
  const toggle = () => {
    const el = video.current;
    if (el === null) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };
  return (
    <>
      <div
        className="fy-bench__fixpic fy-bench__fixpic--take"
        data-testid="bench-fix-take"
        style={{ "--fix-aspect": `${natural?.width ?? 16} / ${natural?.height ?? 9}`, "--fix-aspect-w": natural?.width ?? 16, "--fix-aspect-h": natural?.height ?? 9 } as CSSProperties}
        onPointerDown={(event) => {
          const el = video.current;
          const box = event.currentTarget.getBoundingClientRect();
          if (el === null || box.width <= 0 || box.height <= 0) return;
          el.pause?.();
          const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
          if (x < 0 || y < 0 || x > 1 || y > 1) return;
          onPress({ x, y, r: Math.min(0.25, BRUSH_PX.medium / box.width), frame: frameAt(el.currentTime, frameRate) });
        }}
      >
        <video
          ref={video}
          src={src}
          className="fy-bench__image"
          playsInline
          preload="auto"
          onLoadedMetadata={(event) => {
            const el = event.currentTarget;
            setNatural({ width: el.videoWidth, height: el.videoHeight });
            setLength(Number.isFinite(el.duration) ? el.duration : 0);
          }}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onSeeked={(event) => setTime(event.currentTarget.currentTime)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        {marks.filter((mark) => mark.frame === shown).map((mark, index) => (
          <span key={index} className="fy-bench__fixpin" aria-hidden="true" style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }} />
        ))}
      </div>
      <BenchTransport
        playing={playing}
        elapsed={time}
        length={length}
        onToggle={toggle}
        onSeek={(fraction) => {
          const el = video.current;
          if (el === null || length === 0) return;
          el.currentTime = Math.min(1, Math.max(0, fraction)) * length;
        }}
      />
    </>
  );
}

/**
 * Where a take's spot was followed (design turn 297c), under the player: how many frames, how
 * many to check, a bar the length of the take (followed, to check, not followed), and eight frames
 * up close, each ticked or marked "?", shown as they are or as Local would leave them. A close-up
 * or a stretch to check shows that frame on the player, to be pressed again.
 */
export function FixSpotFollow({ fix }: { fix: FixSpot }) {
  const view = fix.follow;
  if (view === null && !fix.following) return null;
  const n = view?.crops.length ?? 0;
  return (
    <div className="fy-bench__spotfollow" data-testid="bench-spot-follow">
      <div className="fy-bench__spotfollowhead">
        {view !== null && <span className="fy-mono">{view.followed} of {view.followed + view.toCheck} frames</span>}
        {view !== null && view.toCheck > 0 && <span className="fy-mono fy-bench__tocheck">{view.toCheck} to check</span>}
        {fix.following && <span className="fy-mono">Following…</span>}
        <span style={{ flex: 1 }} />
        {view !== null && view.sprite !== null && n > 0 && (
          <div className="fy-bench__mode" role="group" aria-label="Show">
            <button type="button" aria-pressed={fix.show === "before"} onClick={() => fix.setShow("before")}>Before</button>
            <button type="button" aria-pressed={fix.show === "after"} onClick={() => fix.setShow("after")}>After</button>
          </div>
        )}
      </div>
      {view !== null && (
        <div className="fy-bench__cover" aria-label="Where the spot was followed">
          {view.runs.map((run) => (
            <span
              key={run.from}
              className={`fy-bench__cover--${run.state}`}
              style={{ left: `${(run.from / view.frames) * 100}%`, width: `${((run.to - run.from + 1) / view.frames) * 100}%` }}
              onClick={run.state === "check" ? () => fix.seekTo(run.from) : undefined}
            />
          ))}
        </div>
      )}
      {view !== null && view.sprite !== null && n > 0 && (
        <div className="fy-bench__crops">
          {view.crops.map((crop, index) => (
            <button
              key={crop.frame}
              type="button"
              className={`fy-bench__crop${crop.state === "check" ? " fy-bench__crop--check" : ""}`}
              aria-label={`Frame ${crop.frame + 1}`}
              onClick={() => fix.seekTo(crop.frame)}
              style={{
                backgroundImage: `url("${view.sprite}")`,
                backgroundSize: `${n * 100}% 200%`,
                backgroundPosition: `${n > 1 ? (index / (n - 1)) * 100 : 0}% ${fix.show === "after" ? 100 : 0}%`,
              }}
            >
              <i>{crop.state === "check" ? "?" : <Check size={10} />}</i>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
