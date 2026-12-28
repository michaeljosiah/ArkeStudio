import { useEffect, useMemo, useRef, useState } from "react";
import {
  audibleTracks, calculateDialogueTiming, continuousDialoguePicture, dialogueIntersects, dialogueSlots, effectiveAudioRole, secondsToFrames, ulid,
  sameShotReading, type PerformanceRecord, type ProductionBundle,
} from "@arke-studio/contracts";
import { send, subscribePerformanceResults } from "../lib/store.js";

/** SPEC-069 R-17. Add one whole, selected read. Replacing an edit or approving
 * overlap requires a separate decision through the existing placement tools. */
function proposeRead(production: ProductionBundle, performance: PerformanceRecord, leadInSec: number) {
  const state = production.timeline;
  if (state?.status !== "ready" || !state.hash) return { why: "Save the Cut before placing dialogue." };
  const { timeline } = state;
  const picture = dialogueSlots(production);
  const slots = picture.filter(slot => slot.shotId === performance.target.shotId);
  if (slots.length !== 1) return { why: "Place this shot once on Picture before adding the read." };
  const calculated = calculateDialogueTiming(slots[0]!, performance.provenance.outputTechnical.durationSec, leadInSec);
  if (!calculated.ok) return { why: calculated.reason };
  const timing = calculated.timing;
  if (timing.audioOverflowSec > 0) {
    if (slots[0]!.sceneId !== performance.target.sceneId || !continuousDialoguePicture(timing, picture)) {
      return { why: "The read runs past this shot. Adjust the lead-in or extend Picture first." };
    }
    timing.intent.overflow = { mode: "across-cuts" };
  }
  const voices = new Set(production.takes.filter(take => take.kind === "voice" &&
    take.coversShots.includes(performance.target.shotId)).map(take => take.id));
  const audible = new Set(audibleTracks(timeline));
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.source.kind === "performance" && (clip.source.performanceId === performance.id ||
        (clip.source.shotId === performance.target.shotId && sameShotReading(production, clip.source.performanceId, performance) !== "different"))) {
        return { why: "This shot already has a performance. Review its placement in the Cut." };
      }
      if (clip.source.kind === "take" && voices.has(clip.source.takeId)) {
        return { why: "A voice take for this shot is already on the Cut. Review it before adding another read." };
      }
      if (audible.has(track) && effectiveAudioRole(track, clip) === "dialogue" && dialogueIntersects(clip, timeline.frameRate, timing, production.takes)) {
        return { why: "Dialogue already plays here. Review the overlap in the Cut." };
      }
    }
  }
  return {
    startFrame: secondsToFrames(timing.speechStartSec, timeline.frameRate),
    endFrame: secondsToFrames(timing.speechEndSec, timeline.frameRate), timing,
    request: { productionId: production.meta.id, performanceId: performance.id,
      expectedTimelineRevision: timeline.revision, expectedTimelineHash: state.hash,
      expectedSelectionHash: production.performanceReview.selectionHash, leadInSec, timing: timing.intent },
  };
}

export function SelectedReadPlacement({ production, performance, worldId }: {
  production: ProductionBundle; performance: PerformanceRecord; worldId: string;
}) {
  const [review, setReview] = useState<string | null>(null);
  const [lead, setLead] = useState("0");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  useEffect(() => subscribePerformanceResults(result => {
    if (pending.current !== result.requestId) return;
    pending.current = null;
    setBusy(false);
    setReview(null);
    setNotice(result.reason ?? result.status);
  }), []);
  const state = production.timeline;
  const signature = JSON.stringify([worldId, production.meta.id, state?.status === "ready" && state.hash,
    production.performanceReview.selectionHash, performance.id, performance.provenance.outputHash]);
  const proposal = useMemo(() => review === signature
    ? proposeRead(production, performance, lead.trim() ? Number(lead) : NaN) : null,
    [review, signature, production, performance, lead]);
  if (!proposal) return <>
    <button type="button" className="fy-tlbtn fy-tlbtn--text" disabled={busy}
      onClick={() => { setReview(signature); setNotice(""); setLead("0"); }}>Review placement</button>
    {(notice || review !== null) && <span className="fy-artrow__why" role="status">{notice || "The edit changed. Review again."}</span>}
  </>;
  const place = () => {
    if (!proposal.request || pending.current) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    if (!send({ kind: "place-selected-performance", requestId, worldId, ...proposal.request })) {
      pending.current = null;
      setBusy(false);
      setNotice("The studio is disconnected.");
    }
  };
  return <>
    <label className="fy-artrow__lead">Lead-in (seconds) <input type="number" min="0" step="any" value={lead}
      disabled={busy} onChange={event => setLead(event.currentTarget.value)} /></label>
    <span className="fy-artrow__why" role="status">{proposal.request
      ? `Dialogue · Cut frame ${proposal.startFrame} · ${proposal.timing.spokenSec.toFixed(3)}s. ` +
        (proposal.timing.intent.overflow.mode === "across-cuts"
          ? `Continues across Picture to frame ${proposal.endFrame}. `
          : "") + "Existing sound stays on."
      : proposal.why}</span>
    <button className="fy-tlbtn fy-tlbtn--text" type="button" disabled={busy || !proposal.request} onClick={place}>Place selected read</button>
    <button className="fy-tlbtn fy-tlbtn--text" type="button" disabled={busy} onClick={() => setReview(null)}>Cancel</button>
    {notice && <span role="status" className="fy-artrow__why">{notice}</span>}
  </>;
}
