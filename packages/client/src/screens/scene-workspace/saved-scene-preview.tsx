import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  animaticLayers, basePictureTrack, buildAnimaticPreview, cueAtSec, defaultExportPreset, orderedTrackClips,
  timelineUsesCompositor, type ArtifactSidecar, type ProductionBundle, type ProductionTimeline, type RenderPlan, type SceneStretch,
} from "@arke-studio/contracts";
import { Button } from "../../components/ui.js";
import { playbackSnapshot, togglePlayback, usePlayback } from "../../lib/audio.js";
import { mediaUrl } from "../../lib/media.js";
import { usePlanAudio } from "../../lib/plan-audio.js";
import { planSpans } from "../../lib/plan-playback.js";
import { CutPreview } from "../editor-preview.js";
import { CutDialog } from "../editor-responsive.js";
import { useCutTransport } from "../editor-transport.js";

interface Props {
  production: ProductionBundle;
  timeline: ProductionTimeline;
  artifacts: readonly ArtifactSidecar[];
  range: SceneStretch;
  worldId: string;
  slug: string;
  startAt?: number;
  close: () => void;
}

/** SPEC-069 R-19. Keep the authored Preview and its strip intact. The
 * saved scene owns one range of the Cut, with its own zero for seeking. */
export default function SavedScenePreview(props: Props) {
  const { production, artifacts, range: { startFrame, endFrame }, timeline, close } = props;
  const preview = useMemo(() => {
    const result = buildAnimaticPreview({ production, timeline: production.timeline, artifacts,
      preset: timelineUsesCompositor(timeline) ? defaultExportPreset(production.meta) : "review-cut",
      scope: { kind: "range", startFrame, endFrame } });
    if (result.ok && result.plan.effectRender) result.plan.effectRender = animaticLayers(result.plan.effectRender);
    return result;
  }, [production, artifacts, timeline, startFrame, endFrame]);
  const { status } = usePlayback();
  // Preserve the table read's queue and position without playing it
  // over the mix. A pending line can start after opening the dialog.
  useEffect(() => {
    if (status === "playing" && playbackSnapshot().status === "playing") togglePlayback();
  }, [status]);
  return <CutDialog open title="Saved Cut" width={820} onClose={close}>
    {preview.ok ? <SavedScenePlayer {...props} plan={preview.plan} /> : <p role="alert">{preview.reason}</p>}
  </CutDialog>;
}

export function SavedScenePlayer({ plan, range, production, artifacts, timeline, slug, worldId, startAt = 0, close }: Props & { plan: RenderPlan }) {
  const transport = useCutTransport(plan.totalSec);
  const { playing, setPlaying, seek, timeRef, discontinuityRef } = transport;
  const openedAt = useRef(0);
  useEffect(() => {
    if (openedAt.current === startAt) return;
    openedAt.current = startAt;
    seek(startAt);
  }, [startAt, seek]);
  const urlFor = useCallback((path: string) => mediaUrl(slug, path), [slug]);
  const [missing, setMissing] = useState(false);
  usePlanAudio({ plan, playing, timeRef, discontinuityRef, urlFor, onMediaError: () => {
    setPlaying(false);
    setMissing(true);
  } });
  const shots = useMemo(() => {
    const picture = basePictureTrack(timeline);
    const ids = new Set(range.clipIds);
    return picture ? orderedTrackClips(picture).filter(clip => ids.has(clip.id)) : [];
  }, [range, timeline]);
  const spans = useMemo(() => planSpans(plan).map(span => {
    if (!span.path) return span;
    const start = range.startFrame + Math.round(span.startSec * plan.frameRate);
    const end = range.startFrame + Math.round(span.endSec * plan.frameRate);
    const clip = shots.find(item => item.startFrame <= start && end <= item.startFrame + item.durationFrames);
    return clip?.source.kind === "shot" ? { ...span, label: "Shot " + clip.source.shotNumber } : span;
  }), [plan, shots, range.startFrame]);
  const last = range.endFrame - range.startFrame - 1;
  const frame = Math.min(last, Math.floor(transport.time * plan.frameRate + 1e-7));
  const label = `Scene frame ${frame} · Cut frame ${frame + range.startFrame}`;
  const aspect = (production.meta.aspect ?? "16:9").replace(":", "/");
  return <div className="fy-saved-scene" style={{ "--cut-aspect": aspect } as CSSProperties}>
    <CutPreview slug={slug} plan={plan} spans={spans} totalSec={plan.totalSec} transport={transport} restartToken={0}
      cueStyle={plan.subtitles?.style ?? null} cueAt={at => cueAtSec(plan, at)} hidePlay
      analysisContext={{ production, artifacts, timeline, worldId }} />
    <span>{label} · {plan.frameRate} fps</span>
    <input type="range" aria-label="Frame in saved scene" min={0} max={last} step={1} value={frame} aria-valuetext={label}
      onChange={event => seek(Number(event.target.value) / plan.frameRate)} />
    {missing && <p role="alert">Sound unavailable. Check the files on the Cut and reopen this preview.</p>}
    <div>
      <Button disabled={missing} onClick={() => {
        if (!playing && timeRef.current >= plan.totalSec) seek(0);
        setPlaying(!playing);
      }}>{playing ? "Pause" : "Play"}</Button>
      <Button variant="secondary" onClick={() => { setPlaying(false); seek(0); }}>Restart</Button>
      <Button variant="secondary" aria-pressed={transport.loop} onClick={() => transport.setLoop(value => !value)}>Loop scene</Button>
      <Button variant="ghost" onClick={close}>Close</Button>
    </div>
    <div role="group" aria-label="Seek to a saved shot">
      {shots.map(clip => <Button key={clip.id} variant="outline" size="sm"
        onClick={() => seek((clip.startFrame - range.startFrame) / plan.frameRate)}>
        {clip.source.kind === "shot" ? "Shot " + clip.source.shotNumber : clip.source.label}
      </Button>)}
    </div>
  </div>;
}
