import { useCallback, useEffect, useRef, useState } from "react";
import {
  trimCeilingSec,
  cueAtSec,
  PRESETS,
  type SubtitleStyle,
  type RenderPlan,
  type TimelineLetterbox,
  type TimelinePictureLook,
} from "@arke-studio/contracts";
import { cx } from "../components/ui.js";
import {
  Play,
} from "../components/icons.js";
import { clock } from "../components/player.js";
import { PreviewPictureLayers } from "../lib/preview-picture-layers.js";
import { useScrubDrag } from "../lib/timeline-drag.js";
import { spanAt, type PlaybackSpan } from "../lib/cut-playback.js";
import {
  setShotTrim,
} from "../lib/store.js";
import { type Transport } from "./editor-transport.js";
import { EffectCutPreview } from "./editor-effect-preview.js";
import { playFrom, viewerClock } from "../lib/viewer-range.js";
import { LetterboxBars, LookGrain, lookPictureClass } from "./editor-look.js";
import type { EffectAnalysisContext } from "./editor-effect-analysis.js";
import type { EffectAuthoringProps } from "../lib/editor-effect-authoring.js";

// ---- Cut (24a) -------------------------------------------------------------

/** A tenth of a second: editorial rather than per-frame, and it lands on a frame at 10/20/30fps. */
const TRIM_STEP_SEC = 0.1;

interface CutPreviewProps {
  onPicture?: ((seconds: number) => void) | undefined;
  slug: string | undefined;
  spans: PlaybackSpan[];
  totalSec: number;
  restartToken: number;
  transport: Transport;
  cueStyle?: SubtitleStyle | null;
  cueAt?: ((sec: number) => ReturnType<typeof cueAtSec>) | null;
  compact?: boolean;
  plan?: RenderPlan | null;
  analysisContext?: EffectAnalysisContext;
  effectControls?: EffectAuthoringProps;
  /** Pictures the plan names that the media route does not hold: a title's draft, by its path (SPEC-065 R-32). */
  pictureUrls?: ReadonlyMap<string, string>;
  /**
   * The centre Play button gives way while a title is selected and the film is paused (turn 277
   * rule 4): a centred title is drawn where it sits. Space and the transport still play.
   */
  hidePlay?: boolean;
  /**
   * A scene open in the Cut (design turn 293c): Watch and Play start at its top, and the time
   * reads from its first frame to its last. The clock under it is still the film's.
   */
  range?: { startSec: number; endSec: number } | null;
}

export function CutPreview(props: CutPreviewProps) {
  const { restartToken, ...preview } = props;
  const observedRestart = useRef(restartToken);
  const { seek, setPlaying } = props.transport;
  // Watch belongs to this stable owner. Changing the renderer for Current/Suggested must not
  // replay an earlier Watch command, and an initially nonzero token is not a new command.
  useEffect(() => {
    if (observedRestart.current === restartToken) return;
    observedRestart.current = restartToken;
    if (restartToken === 0) return;
    seek(props.range?.startSec ?? 0);
    setPlaying(true);
  }, [restartToken, seek, setPlaying]);
  // The look and the bars go to whichever of the two draws the film: they belong to the plan, not to a renderer (SPEC-038 R-45..R-50, R-73).
  return preview.plan?.effectRender
    ? <EffectCutPreview {...preview} plan={preview.plan} projection={preview.plan.effectRender} />
    : <LegacyCutPreview {...preview} look={preview.plan?.pictureLook} letterbox={preview.plan?.letterbox}
      frameHeight={PRESETS[preview.plan?.preset ?? "review-cut"].height} />;
}

function LegacyCutPreview({
  onPicture,
  slug,
  spans,
  totalSec,
  transport,
  cueStyle = null,
  cueAt = null,
  compact = false,
  hidePlay = false,
  range = null,
  look,
  letterbox,
  frameHeight = PRESETS["review-cut"].height,
}: {
  onPicture?: ((seconds: number) => void) | undefined;
  slug: string | undefined;
  spans: PlaybackSpan[];
  totalSec: number;
  transport: Transport;
  hidePlay?: boolean;
  range?: { startSec: number; endSec: number } | null;
  /** The film's look, approximated: a filter on the picture elements, grain over them and under the cue. */
  look?: TimelinePictureLook | undefined;
  /** The film's bars, over the grain and under the cue, sized in rows of a frame `frameHeight` high (SPEC-038 R-73). */
  letterbox?: TimelineLetterbox | undefined;
  frameHeight?: number;
  /** The saved subtitle style, worn in full so the preview and the burn-in agree (SPEC-038 R-26). */
  cueStyle?: SubtitleStyle | null;
  /** The cue at a film second, read on the frame clock like the picture (round three). */
  cueAt?: ((sec: number) => ReturnType<typeof cueAtSec>) | null;
  compact?: boolean;
}) {
  const pictureHost = useRef<HTMLSpanElement>(null);
  const layers = useRef<PreviewPictureLayers | null>(null);
  const refresh = useRef<(() => void) | null>(null);
  const { playing, time, timeRef, setPlaying, seek, discontinuityRef } = transport;
  /*
   * Subtitles change on the same frame loop as the picture: `time` reaches React four times a
   * second, which would open and close every cue up to a quarter second late against the sound
   * it captions. The lookup travels through a ref so the loops never restart for it, and the
   * state only moves when the cue does.
   */
  const cueAtRef = useRef(cueAt);
  cueAtRef.current = cueAt;
  const [liveCue, setLiveCue] = useState<ReturnType<typeof cueAtSec>>(() => cueAt?.(timeRef.current) ?? null);
  const syncCue = useCallback((at: number) => {
    const next = cueAtRef.current?.(at) ?? null;
    setLiveCue((previous) => (previous?.id === next?.id && previous?.text === next?.text ? previous : next));
  }, []);
  useEffect(() => {
    syncCue(timeRef.current);
  }, [cueAt, syncCue, timeRef]);

  const pictureClass = cx("fy-cutviewer__video", lookPictureClass(look));
  useEffect(() => {
    if (!pictureHost.current) return;
    const stack = new PreviewPictureLayers(pictureHost.current);
    layers.current = stack;
    return () => { stack.destroy(); layers.current = null; };
  }, [slug]);

  // Paint all layers from the transport's frame clock. React's slower clock drives the labels.
  useEffect(() => {
    let animation: number | undefined, disposed = false;
    const ready = () => { if (!disposed && !playing) paint(performance.now()); };
    const paint = (nowMs: number) => {
      const at = timeRef.current;
      layers.current?.paint(spanAt(spans, at), slug, pictureClass, at, playing, nowMs, discontinuityRef?.current, ready);
      if (playing && onPicture && layers.current?.showing(at, 0.08)) onPicture(at);
      syncCue(at);
    };
    const tick = (nowMs: number) => {
      paint(nowMs);
      animation = requestAnimationFrame(tick);
    };
    refresh.current = ready;
    paint(performance.now());
    if (playing) animation = requestAnimationFrame(tick);
    return () => { disposed = true; refresh.current = null; if (animation !== undefined) cancelAnimationFrame(animation); };
  }, [playing, spans, slug, timeRef, discontinuityRef, pictureClass, syncCue, onPicture]);
  useEffect(() => { refresh.current?.(); }, [time]);

  const current = spanAt(spans, time);
  const showing = slug && current?.path;
  return (
    <div className="fy-cutviewer">
      <span ref={pictureHost} />
      <LookGrain look={look} />
      <LetterboxBars letterbox={letterbox} frameHeight={frameHeight} />
      {!showing && (
        <span className="fy-cutviewer__empty">
          {current ? current.label : "nothing here yet"}
        </span>
      )}
      {liveCue !== null && (
        <span
          className={cx("fy-cutviewer__cue", cueStyle?.background === "box" && "fy-cutviewer__cue--box")}
          data-cue={liveCue.id}
          aria-live="off"
          // The saved style, every field of it, so the preview and the burn-in agree (round
          // three): colour, a size and margin relative to the picture, and the decoration.
          style={
            cueStyle === null
              ? undefined
              : {
                  color: cueStyle.color,
                  fontSize: `${(cueStyle.relativeSize * 100).toFixed(2)}cqh`,
                  bottom: `${(cueStyle.bottomMargin * 100).toFixed(2)}%`,
                  textShadow: cueStyle.background === "outline" ? "0 0 3px var(--neutral-950), 0 0 6px var(--neutral-950)" : "none",
                }
          }
        >
          {liveCue.text}
        </span>
      )}
      {!playing && !hidePlay && <button
        type="button"
        className="fy-playbtn"
        aria-label="Play"
        onClick={() => {
          const from = playFrom(timeRef.current, totalSec, range);
          if (from !== null) seek(from);
          setPlaying(true);
        }}
      >
        <Play size={22} />
      </button>}
      <span className="fy-viewer__tag">
        {compact ? current?.label.match(/SHOT \d+/i)?.[0].replace(/SHOT/i, "SH") ?? clock(viewerClock(time, totalSec, range).at)
          : <>{clock(viewerClock(time, totalSec, range).at)} / {clock(viewerClock(time, totalSec, range).of)}{current ? ` · ${current.label}` : ""}</>}
      </span>
    </div>
  );
}

/**
 * The one authored edit, shared by both clocks (80a, 81a).
 *
 * What differs between them is the figures — the song fixes a window and the story authors a
 * slot — so those arrive as text and everything else is identical, which is what "switching
 * between a short film and a music video must not move a single row" means in practice.
 */
export function TrimStrip({
  worldId,
  prodId,
  shotId,
  heading,
  title,
  figures,
  trim,
  ceiling,
  disabled = false,
}: {
  worldId: string;
  prodId: string;
  shotId: string;
  heading: string;
  title: string;
  figures: string;
  trim: number;
  ceiling: ReturnType<typeof trimCeilingSec> | null;
  disabled?: boolean;
}) {
  // A pointer may still be held when Suggested opens. Its old callback must not write Current,
  // including after the person closes review before releasing that same pointer.
  const authority = useRef({ worldId, prodId, shotId, trim, disabled, epoch: 0 });
  if (authority.current.worldId !== worldId || authority.current.prodId !== prodId || authority.current.shotId !== shotId ||
    authority.current.trim !== trim || authority.current.disabled !== disabled) {
    authority.current = { worldId, prodId, shotId, trim, disabled, epoch: authority.current.epoch + 1 };
  }
  const epoch = authority.current.epoch;
  // Something must survive the trim, so the last whole step before the ceiling is the ceiling here.
  const maxTrim =
    ceiling?.ok && ceiling.ceilingSec !== undefined
      ? Math.max(0, ceiling.ceilingSec - TRIM_STEP_SEC)
      : undefined;
  const trimmable = ceiling?.ok === true && !disabled;
  const commit = (next: number) => {
    if (!trimmable || authority.current.disabled || authority.current.epoch !== epoch) return;
    if (next !== trim) setShotTrim(worldId, prodId, shotId, next);
  };
  const stepTrim = (delta: number) => {
    const wanted = Math.round((trim + delta) * 1000) / 1000;
    commit(Math.max(0, maxTrim === undefined ? wanted : Math.min(wanted, maxTrim)));
  };
  /*
   * Dragging the figure is the gesture; the steppers stay for precision and for a keyboard.
   * `pixelsPerSecond` is deliberately coarse -- the strip is not a timeline, so a drag across it
   * is worth a few seconds rather than the whole cut.
   */
  const drag = useScrubDrag({
    value: trim,
    pixelsPerSecond: 40,
    min: 0,
    ...(maxTrim !== undefined ? { max: maxTrim } : {}),
    onCommit: commit,
  });
  return (
    <div className="fy-cutsel">
      <span className="fy-mono">{heading}</span>
      <span className="fy-cutsel__label">{title}</span>
      <span className="fy-h1row__push" />
      <span className="fy-mono">{figures}</span>
      <span className="fy-trim">
        <span className="fy-trim__label">TRIM IN</span>
        <button
          type="button"
          className="fy-trim__step"
          disabled={!trimmable || trim <= 0}
          aria-label="less trim"
          onClick={() => stepTrim(-TRIM_STEP_SEC)}
        >
          −
        </button>
        <span
          className={cx(
            "fy-trim__value",
            trimmable && "fy-trim__value--drag",
            drag.dragging && "fy-trim__value--dragging",
          )}
          onPointerDown={trimmable ? drag.onPointerDown : undefined}
          role={trimmable ? "slider" : undefined}
          aria-label={trimmable ? "trim in" : undefined}
          aria-disabled={!trimmable}
          aria-valuenow={drag.display}
          aria-valuemin={0}
          {...(maxTrim !== undefined ? { "aria-valuemax": maxTrim } : {})}
        >
          {drag.display.toFixed(1)}s
        </span>
        <button
          type="button"
          className="fy-trim__step"
          disabled={!trimmable || (maxTrim !== undefined && trim >= maxTrim)}
          aria-label="more trim"
          onClick={() => stepTrim(TRIM_STEP_SEC)}
        >
          +
        </button>
      </span>
    </div>
  );
}
