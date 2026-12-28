import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  animaticDecision, latestAnimatic, matchesAnimatic, captureAnimaticRange, productionFrameRate, takeTiming, type AnimaticRange, type ArtifactSidecar, type ProductionBundle,
} from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { AnimaticReview } from "./editor-animatic-review.js";
import { TakeRequestPanel } from "./editor-take-request.js";

type Props = {
  worldId: string;
  playheadFrame: number;
  disabled: boolean;
  urlFor: (path: string) => string | null;
  production: ProductionBundle;
  sceneId: string;
  artifacts: readonly ArtifactSidecar[];
  onSeek: (seconds: number) => void;
};

/** Review only. Avoid building another plan for every transport tick or a closed inspector. */
export function TakeTimingPreview({ production, sceneId, artifacts, onSeek, ...review }: Props) {
  const [open, setOpen] = useState(false);
  const capture = useMemo(() => open ? captureAnimaticRange(production, artifacts, sceneId) : null,
    [open, production, sceneId, artifacts]);
  const approval = latestAnimatic(production, sceneId);
  const current = useMemo(() => {
    if (!approval || !capture?.ok) return null;
    const decision = animaticDecision(production, capture.range);
    return decision.ok && matchesAnimatic(approval, decision.snapshot) ? approval : null;
  }, [approval, capture, production]);
  return (
    <div className="fy-taketiming">
      <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>Take Score timing</Button>
      {open && <AnimaticReview {...review} production={production} sceneId={sceneId} onSeek={onSeek} range={capture?.ok ? capture.range : null} />}
      {capture && (capture.ok
        ? <Group key={capture.range.slots.map(slot => slot.clipId).join("/")} range={capture.range} onSeek={onSeek}
            request={ids => current && <TakeRequestPanel key={current.requestId + ids.join("/")} record={current}
              clipIds={ids} worldId={review.worldId} disabled={review.disabled} urlFor={review.urlFor}
              cut={{ slots: capture.range.slots, onSeek }} />} />
        : capture.pictureGaps ? <ul aria-label="Missing pictures">{capture.pictureGaps.map(gap =>
          <li key={gap.startFrame}>
            <Button size="sm" variant="ghost" onClick={() => onSeek(gap.startFrame / productionFrameRate(production.meta))}>
              Go to shot {gap.number}
            </Button>{" "}
            Cut frames {gap.startFrame}–{gap.endFrame - 1} ·{" "}
            {gap.repair}{" "}
            <Link to={`/w/${review.worldId}/p/${production.meta.id}/scenes/${sceneId}/shots/${gap.shotId}`}>Open shot {gap.number}</Link>
          </li>)}</ul> : <p role="status">{capture.reason}</p>)}
    </div>
  );
}

function Group({ range, onSeek, request }: { range: AnimaticRange; onSeek: Props["onSeek"]; request: (ids: string[]) => React.ReactNode }) {
  const { slots, plan } = range;
  const [selection, setSelection] = useState(() => new Set(slots.slice(0, 2).map(slot => slot.clipId)));
  const timing = useMemo(() => takeTiming(range, slots.filter(slot => selection.has(slot.clipId)).map(slot => slot.clipId)),
    [range, selection, slots]);
  return (
    <>
      <p>Preview from the saved Cut · {plan.frameRate} fps. Choose neighbouring shots or repeat one set-up.</p>
      <div role="group" aria-label="Shots in this take">
        {slots.map(slot => (
          <label key={slot.clipId}>
            <input type="checkbox" checked={selection.has(slot.clipId)} onChange={() => {
              const next = new Set(selection);
              if (next.has(slot.clipId)) next.delete(slot.clipId);
              else next.add(slot.clipId);
              setSelection(next);
            }} />
            {slot.number} · {slot.title} · Set-up {slot.setUp}
          </label>
        ))}
      </div>
      {!timing.ok ? <p role="status">{timing.reason}</p> : <>
        <p role="status"><strong>{timing.durationFrames} frames · {(timing.durationFrames / plan.frameRate).toFixed(3)} s</strong></p>
        {timing.pieces.map(piece => (
          <div className="fy-taketiming__piece" key={piece.clipId}>
            <Button size="sm" variant="ghost" onClick={() => onSeek(piece.startFrame / plan.frameRate)}>Shot {piece.number}</Button>
            <span>Take {piece.takeStart}–{piece.takeEnd - 1}<br />Scene {piece.sceneStart}–{piece.sceneStart + piece.takeEnd - piece.takeStart - 1}</span>
          </div>
        ))}
        <p className="fy-cutinspect__eyebrow">SOUND IN THIS TAKE</p>
        {timing.audio.length === 0 && <p>No audio in the preview.</p>}
        {timing.audio.map((cue, index) => (
          <p key={index}>{cue.role} · {cue.startSec.toFixed(3)}–{cue.endSec.toFixed(3)} s<br />
            {cue.label || cue.path.split("/").at(-1)} from {cue.sourceInSec.toFixed(3)} s
            {cue.sourceSample !== null && <> · sample {cue.sourceSample}</>}
          </p>
        ))}
        {!!plan.unmeasuredAudio?.length && <p>Some scene sound is unmeasured and excluded from playback.</p>}
        {request(timing.pieces.map(piece => piece.clipId))}
      </>}
    </>
  );
}
