import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { BENCH_FIX_MARKS_MOST, type BenchSpotMark, type BenchTake } from "@arke-studio/contracts";
import { Brush } from "./icons.js";
import { Button } from "./ui.js";
import { sendBenchFixSpot, subscribeBenchSpotFixed, subscribeCommandFailures } from "../lib/store.js";

/**
 * Fix a spot (design turn 297): a brush among a finished picture's tools. While it is on, a press
 * on the picture marks a spot, a drag marks a run of them, and the bar under the picture paints
 * them out. The coordinator outlines what was pressed inside the marks and fills it on this
 * computer, free; the fix lands as the next take, and the take it came from is left as it was.
 */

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
}

/** The brush's state for the take on the wall; another take selected puts it away. */
export function useFixSpot(worldId: string, sessionId: string, take: BenchTake | null, applies: boolean): FixSpot {
  const [onFor, setOnFor] = useState<string | null>(null);
  const [marks, setMarks] = useState<BenchSpotMark[]>([]);
  const [size, setSize] = useState<BrushSize>("medium");
  const [pending, setPending] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  pendingRef.current = pending;
  const takeId = take?.id ?? null;
  useEffect(() => {
    setOnFor(null);
    setMarks([]);
    setRefusal(null);
    setPending(null);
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
    // A press the coordinator could not carry out at all ends as a failed command, not an
    // answer; without this the button would stay on "Fixing…" for good (codex on PR 3786).
    const failed = subscribeCommandFailures((failure) => {
      if (failure.command !== "bench-fix-spot" || failure.requestId === null || failure.requestId !== pendingRef.current) return;
      setPending(null);
      setRefusal(failure.reason);
    });
    return () => { fixed(); failed(); };
  }, []);
  const on = applies && takeId !== null && onFor === takeId;
  return {
    on,
    marks: on ? marks : [],
    size,
    pending: pending !== null,
    refusal: on ? refusal : null,
    toggle: () => {
      setRefusal(null);
      setPending(null);
      setMarks([]);
      setOnFor(on ? null : takeId);
    },
    setSize,
    mark: (mark) => {
      setRefusal(null);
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
      setMarks([]);
      setRefusal(null);
      setPending(null);
    },
    fix: () => {
      if (takeId === null || marks.length === 0 || pending !== null) return;
      const requestId = sendBenchFixSpot(worldId, sessionId, takeId, marks);
      if (requestId === null) setRefusal("Not connected - try again.");
      else setPending(requestId);
    },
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
      <div className="fy-bench__mode fy-bench__fixsizes" role="group" aria-label="Brush">
        {(Object.keys(BRUSH_PX) as BrushSize[]).map((size) => (
          <button key={size} type="button" aria-pressed={fix.size === size} aria-label={SIZE_NAME[size]} onClick={() => fix.setSize(size)}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r={DOT[size]} fill="currentColor" /></svg>
          </button>
        ))}
      </div>
      {fix.refusal !== null && (
        <span role="alert" className="fy-bench__toolrefusal" data-testid="bench-fix-refusal">{fix.refusal}</span>
      )}
      <span style={{ flex: 1 }} />
      <Button variant="outline" onClick={fix.cancel}>Cancel</Button>
      <Button variant="primary" data-testid="bench-fix" disabled={fix.marks.length === 0 || fix.pending} onClick={fix.fix}>
        {fix.pending ? "Fixing…" : "Fix · free"}
      </Button>
    </div>
  );
}
