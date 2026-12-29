import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cueAtSec, ulid, type AnimaticRange, type finalSceneForReview } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { usePlanAudio } from "../lib/plan-audio.js";
import { planSpans } from "../lib/plan-playback.js";
import { send } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import type { EffectAnalysisContext } from "./editor-effect-analysis.js";
import { CutPreview } from "./editor-preview.js";
import { CutDialog } from "./editor-responsive.js";
import { useCutTransport } from "./editor-transport.js";

type Props = {
  range: AnimaticRange;
  review: Extract<ReturnType<typeof finalSceneForReview>, { ok: true }>;
  worldId: string;
  analysisContext: EffectAnalysisContext;
  slug: string;
  urlFor: (path: string) => string | null;
  onSeek: (seconds: number) => void;
  close: () => void;
};

// A running clock alone cannot show that a shot decoded or a line played.
// Allow ordinary frame drops, but never miss a whole shot or a sound cue.
function viewing(start: number, end: number, label: string) {
  let last = start, seen = false;
  return {
    start, end, label,
    sample(at: number) {
      if (at >= start && at < end && at >= last && at - last <= .25) {
        last = at;
        seen = true;
      }
    },
    complete: () => seen && end - last <= .25,
  };
}

function firstMissed(windows: ReturnType<typeof viewing>[], origin: number, fps: number) {
  const missed = windows.filter(item => !item.complete()).sort((a, b) => a.start - b.start)[0];
  if (!missed) return null;
  // A sound may start between frames. Include both partial edges.
  const start = origin + Math.floor(missed.start * fps + 1e-6);
  const last = origin + Math.ceil(missed.end * fps - 1e-6) - 1;
  const interval = last > start ? `frames ${start}–${last}` : `frame ${start}`;
  return { start, message: `${missed.label} · Cut ${interval} didn’t play through. Check the source and watch again.` };
}

/** One run of the saved range. Closing the sheet or changing its digest
 * starts the next viewing with fresh decoders and no previous evidence. */
export function FinalScenePlayer({ range, review, worldId, slug, urlFor, close, onSeek, analysisContext }: Props) {
  // Identical snapshots from unrelated activity must not reset the monitor.
  const [plan] = useState(review.plan);
  const cueAt = useCallback((at: number) => cueAtSec(plan, at), [plan]);
  const transport = useCutTransport(plan.totalSec);
  const { timeRef, discontinuityRef, playing, setPlaying } = transport;
  const [error, fail] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef<string | null>(null);
  const spans = useMemo(() => planSpans(plan), [plan]);
  const [picture] = useState(() => [
    ...range.slots.map(slot => viewing((slot.startFrame - range.startFrame) / plan.frameRate,
      (slot.endFrame - range.startFrame) / plan.frameRate, `Shot ${slot.number} · ${slot.title}`)),
    ...spans.map(span => viewing(span.startSec, span.endSec, `Picture · ${span.label}`)),
  ]);
  const [sound] = useState(() => new Map(plan.audio.map(item => {
    const label = item.clipId && range.cues[item.clipId]?.label;
    return [item, viewing(item.startSec, item.endSec, label ? `Sound · ${label}` : "Sound")];
  })));
  const onPicture = useCallback((at: number) => {
    for (const window of picture) window.sample(at);
  }, [picture]);
  usePlanAudio({ plan, timeRef, discontinuityRef, playing, urlFor,
    onMediaError: () => fail("Sound unavailable. Check the source and play again."),
    onVoicePlaying: (item, at) => sound.get(item)?.sample(at) });
  useEffect(() => {
    if (!playing) return;
    const hidden = () => {
      if (document.hidden) fail("Playback was interrupted. Watch the scene again.");
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, [playing]);
  useEffect(() => { if (error) setPlaying(false); }, [error, setPlaying]);
  useEffect(() => onEvent("final-scene.result", event => {
    if (event.worldId !== worldId || event.requestId !== pending.current) return;
    pending.current = null;
    setSaving(false);
    if (event.status === "saved") close();
    else fail(event.reason);
  }), [worldId, close]);
  const ended = !playing && transport.time >= plan.totalSec;
  const missing = ended && !error ? firstMissed([...picture, ...sound.values()], range.startFrame, plan.frameRate) : null;
  const complete = ended && !error && picture.length > 0 && !missing;
  const save = () => {
    if (!complete || pending.current) return;
    const requestId = ulid();
    pending.current = requestId;
    if (send({ kind: "review-final-scene", requestId, worldId, productionId: range.productionId,
      sceneId: range.sceneId, expectedDigest: review.digest, previousId: review.previousId })) setSaving(true);
    else { pending.current = null; fail("Reconnect to Studio and watch the saved Cut again."); }
  };
  return <CutDialog open title="Final scene review" onClose={close} width={760}>
    <div className="fy-exsheet" onErrorCapture={() => fail("Picture unavailable. Check the source and play again.")}>
      <CutPreview slug={slug} plan={plan} transport={transport} totalSec={plan.totalSec} spans={spans}
        analysisContext={analysisContext} cueAt={cueAt} cueStyle={plan.subtitles?.style ?? null}
        hidePlay restartToken={0} onPicture={onPicture} />
      <p>Cut frames {range.startFrame}–{range.endFrame - 1} · {plan.frameRate} fps</p>
      {!plan.subtitles && analysisContext.timeline.tracks.some(track => track.kind === "subtitle" && track.cues?.length) &&
        <p>This review covers picture and sound. Check subtitles separately for the chosen export.</p>}
      <p role="status">{error || (complete ? "Confirm only if you saw the whole scene and the sound was right."
        : missing ? missing.message
        : ended ? "Picture unavailable. Check the source and watch again."
        : "Watch the scene through the last frame. Check the cuts, dialogue and pauses.")}</p>
      <div className="fy-exsheet__row">
        <Button variant="ghost" onClick={close}>Close</Button>
        {missing && <Button variant="ghost" onClick={() => { close(); onSeek(missing.start / plan.frameRate); }}>
          Go to Cut frame {missing.start}
        </Button>}
        {!ended && !error && <Button onClick={() => setPlaying(!playing)}>{playing ? "Pause" : transport.time ? "Resume" : "Play scene"}</Button>}
        <Button disabled={!complete || saving} onClick={save}>{saving ? "Saving…" : "Confirm final review"}</Button>
      </div>
    </div>
  </CutDialog>;
}
