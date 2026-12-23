import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  animaticDecision, animaticDigest, pictureAtSec, retainedMediaPath, ulid,
  type AnimaticApproval, type AnimaticRange, type ProductionBundle, type RenderPlan,
} from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { send } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { usePlanAudio } from "../lib/plan-audio.js";
import { useCutTransport } from "./editor-transport.js";

type ReviewProps = {
  production: ProductionBundle;
  range: AnimaticRange | null;
  sceneId: string;
  worldId: string;
  disabled: boolean;
  playheadFrame: number;
  urlFor: (path: string) => string | null;
};

export function AnimaticReview({ production, range, sceneId, worldId, disabled, playheadFrame, urlFor }: ReviewProps) {
  const history = production.animaticApprovals?.filter(item => item.sceneId === sceneId) ?? [];
  const latest = history.at(-1);
  const decision = useMemo(() => range && animaticDecision(production, range), [production, range]);
  const [selected, select] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  useEffect(() => onEvent("animatic.result", result => {
    if (result.worldId !== worldId || result.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    setMessage(result.reason);
  }), [worldId]);
  const approve = async () => {
    if (!decision?.ok || pending.current || disabled) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    setMessage("");
    try {
      const expectedDigest = await animaticDigest(decision.snapshot);
      if (send({ kind: "approve-animatic", requestId, worldId, productionId: production.meta.id,
        sceneId, expectedDigest, previousId: latest?.requestId ?? null })) return;
    } catch { /* Offline or no digest support. Leave review available. */ }
    pending.current = null;
    setBusy(false);
    setMessage("Reconnect to Studio to approve the saved scene.");
  };
  const current = decision?.ok && latest?.snapshot === decision.snapshot;
  const record = history.find(item => item.requestId === selected);
  return <section className="fy-taketiming__review" aria-label="Animatic approval">
    <strong>{current ? "Approved animatic" : latest ? "The scene has changed since approval" : "Review this scene"}</strong>
    {decision && !decision.ok && <p>{decision.reason}</p>}
    {decision?.ok && !current && <>
      <p>Watch the saved Cut first. Approval keeps this screenplay, picture and sound together. It spends no credits.</p>
      <Button size="sm" disabled={disabled || busy} onClick={approve}>{busy ? "Saving…" : "Approve animatic"}</Button>
    </>}
    {message && <p role="status">{message}</p>}
    {!!history.length && <select aria-label="Compare approved animatic" value={selected} onChange={event => select(event.target.value)}>
      <option value="">Compare a previous approval…</option>
      {history.map((item, index) => <option key={item.requestId} value={item.requestId}>Version {index + 1} · {new Date(item.approvedAt).toLocaleString()}</option>)}
    </select>}
    {record && <Baseline key={record.requestId} record={record} urlFor={urlFor} sceneFrame={Math.max(0, playheadFrame - (range?.startFrame ?? 0))} />}
  </section>;
}

/** Resolve only the retained copies. Replacing or removing an original cannot silently
 * change a previous comparison. The full mix runs through the Cut's audio monitor. */
function Baseline({ record, urlFor, sceneFrame }: { record: AnimaticApproval; urlFor: ReviewProps["urlFor"]; sceneFrame: number }) {
  const plan = useMemo(() => (JSON.parse(record.snapshot) as { plan: RenderPlan }).plan, [record]);
  const transport = useCutTransport(plan.totalSec);
  const retained = useCallback((path: string) => {
    const copy = retainedMediaPath(record, path);
    return copy ? urlFor(copy) : null;
  }, [record, urlFor]);
  usePlanAudio({ plan, playing: transport.playing, timeRef: transport.timeRef, discontinuityRef: transport.discontinuityRef, urlFor: retained });
  const last = Math.max(0, plan.totalSec - 1 / plan.frameRate);
  const picture = pictureAtSec(plan, Math.min(last, transport.time));
  const src = picture?.path && retained(picture.path);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current && picture && Math.abs(video.current.currentTime - picture.sourceSec) > 0.01) video.current.currentTime = picture.sourceSec;
  }, [picture]);
  return <>
    {src ? picture?.still ? <img alt="Approved picture" src={src} /> : <video muted ref={video} src={src} playsInline /> : <p>Picture unavailable</p>}
    <span>Approved frame {Math.round(Math.min(last, transport.time) * plan.frameRate)}</span>
    <Button variant="secondary" size="sm" onClick={() => {
      if (!transport.playing && transport.time >= last) transport.seek(0);
      transport.setPlaying(!transport.playing);
    }}>{transport.playing ? "Pause approval" : "Play approval"}</Button>
    <Button size="sm" variant="ghost" disabled={sceneFrame / plan.frameRate > last + 1e-6}
      onClick={() => { transport.setPlaying(false); transport.seek(sceneFrame / plan.frameRate); }}>Match Cut frame</Button>
  </>;
}
