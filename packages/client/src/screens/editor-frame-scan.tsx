import { useState } from "react";
import type { ExportPlan } from "@arke-studio/contracts";
import { useFilmstrip } from "../lib/filmstrip.js";
import { SCAN_MOST_FRAMES, SCAN_STEPS, scanClock, scanPicture, scanTimes, type ScanPicture } from "../lib/frame-scan.js";
import { mediaUrl } from "../lib/media.js";
import { CutDialog } from "./editor-responsive.js";

/** A tile's frame is decoded this tall: twice the timeline's filmstrip, enough to tell who sits where. */
const TILE_HEIGHT_PX = 108;
/** The stretch a scan opens on, from the playhead. */
const OPENING_SEC = 15;

/**
 * The Cut's frame scan (issue 3356, SPEC-039 R-47): from and to, a step, and the cut's picture at every step as
 * a tile stamped with its time. A tile shows the playhead there. Fields and tiles only: what a
 * scan is for is in the issue and the comments, not on the screen.
 */
export function FrameScan({ plan, slug, fromSec, filmSec, onShow, aspect = "16 / 9" }: {
  plan: ExportPlan; slug: string | undefined; fromSec: number; filmSec: number; onShow: (sec: number) => void; aspect?: string;
}) {
  const [from, setFrom] = useState(() => Math.max(0, Math.min(fromSec, filmSec)));
  const [to, setTo] = useState(() => Math.min(filmSec, Math.max(0, fromSec) + OPENING_SEC));
  const [step, setStep] = useState<number>(1.5);
  const { times, cut } = scanTimes(from, Math.min(to, filmSec), step);
  const seconds = (value: string, fallback: number) => { const parsed = Number(value); return Number.isFinite(parsed) ? Math.max(0, Math.min(filmSec, parsed)) : fallback; };
  return (
    <div className="fy-exsheet fy-scan" data-testid="frame-scan">
      <div className="fy-exsheet__row">
        <span className="fy-exsheet__name">From</span>
        <input className="fy-exsheet__select fy-scan__sec" type="number" min={0} max={filmSec} step={.1} aria-label="From, seconds" value={from}
          onChange={(event) => setFrom(seconds(event.target.value, from))} />
        <span className="fy-exsheet__name">To</span>
        <input className="fy-exsheet__select fy-scan__sec" type="number" min={0} max={filmSec} step={.1} aria-label="To, seconds" value={to}
          onChange={(event) => setTo(seconds(event.target.value, to))} />
      </div>
      <div className="fy-exsheet__row">
        <span className="fy-exsheet__name">Every</span>
        <span className="fy-exsheet__opts" role="group" aria-label="Step">
          {SCAN_STEPS.map((value) => (
            <button key={value} type="button" className="fy-exsheet__chip" aria-pressed={step === value} onClick={() => setStep(value)}>{`${value} s`}</button>
          ))}
        </span>
      </div>
      {cut && <div className="fy-exsheet__warn" role="status">{`First ${SCAN_MOST_FRAMES} frames`}</div>}
      <div className="fy-scan__grid">
        {times.map((at) => <ScanTile key={at} slug={slug} picture={scanPicture(plan, at)} atSec={at} onShow={onShow}
          aspect={aspect} />)}
      </div>
    </div>
  );
}

function ScanTile({ slug, picture, atSec, onShow, aspect }: { slug: string | undefined; picture: ScanPicture; atSec: number; onShow: (sec: number) => void; aspect: string }) {
  const { base, over } = picture, clock = scanClock(atSec);
  const src = base.kind === "clip" && slug !== undefined ? mediaUrl(slug, base.path) : null;
  // One frame of the clip, at its own source time: the timeline's strip machinery, asked for a single column.
  const [frame] = useFilmstrip({ src, inSec: base.kind === "clip" ? Math.max(0, base.sourceSec - .005) : 0, durationSec: .01, widthPx: TILE_HEIGHT_PX * 2, heightPx: TILE_HEIGHT_PX });
  const still = base.kind === "still" && slug !== undefined ? mediaUrl(slug, base.path) : null;
  return (
    <button type="button" className="fy-scan__tile" data-at={atSec} aria-label={`Show ${clock}`} onClick={() => onShow(atSec)}>
      {/* A fixed 16:9 tile let a wide insert over a vertical film fill it, hiding the film it sits on. */}
      <span className="fy-scan__frame" style={{ aspectRatio: aspect }}>
        {frame ? <img src={frame} alt="" draggable={false} /> : still ? <img src={still} alt="" draggable={false} /> : base.kind === "none" && base.label ? <span className="fy-scan__slate">{base.label}</span> : null}
        {over && slug !== undefined && <img className="fy-scan__over" src={mediaUrl(slug, over)} alt="" draggable={false} />}
      </span>
      <span className="fy-mono fy-scan__time">{clock}</span>
    </button>
  );
}

/** The scan as the Cut opens it: a sheet over the editor, closed on the way to the time a tile shows. */
export function FrameScanSheet({ open, onClose, plan, slug, fromSec, filmSec, onShow, aspect }: {
  open: boolean; onClose: () => void; plan: ExportPlan | null; slug: string | undefined; fromSec: number; filmSec: number; onShow: (sec: number) => void; aspect?: string;
}) {
  if (!open) return null;
  return (
    <CutDialog open={open} title="Frame scan" onClose={onClose} width={760}>
      {plan === null || filmSec <= 0
        ? <div className="fy-exsheet"><div className="fy-exsheet__warn" role="status">Nothing to scan</div></div>
        : <FrameScan plan={plan} slug={slug} fromSec={fromSec} filmSec={filmSec} aspect={aspect} onShow={(sec) => { onShow(sec); onClose(); }} />}
    </CutDialog>
  );
}
