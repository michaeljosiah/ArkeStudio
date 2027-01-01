import { useEffect, useMemo, useRef, useState } from "react";
import {
  calculateDialogueTiming, dialoguePictureIssue, dialogueOverlapIssue, dialogueSlots, dialogueTimingProblems, effectiveAudioRole, secondsToFrames, ulid,
  audibleTracks, performanceClipFrames, performanceClipTiming, performanceWords, resolvePerformanceLine, sameShotReading, soundFrames,
  performanceLineKey, type PerformanceRecord, type ProductionBundle, type ReturnSyncReview, type TimelineClip,
} from "@arke-studio/contracts";
import { send, subscribePerformanceResults } from "../lib/store.js";

/** A reaction may show a different shot from the one that owns the line. */
export function syncRepairReading(production: ProductionBundle, sceneId: string, { performanceId, masterHash }: ReturnSyncReview["interval"]) {
  const state = production.timeline;
  const read = production.performances.find(item => item.id === performanceId);
  if (state?.status !== "ready" || !read || read.target.sceneId !== sceneId || read.provenance.outputHash !== masterHash ||
    production.performanceReview.selections[performanceLineKey(read.target)]?.performanceId !== performanceId) return null;
  const uses = state.timeline.tracks.flatMap(track => track.clips.filter(clip =>
    clip.source.kind === "performance" && clip.source.performanceId === performanceId));
  const clip = uses[0];
  return uses.length === 1 && clip?.source.kind === "performance" && !clip.source.takeSound &&
    clip.source.shotId === read.target.shotId && clip.source.sourceHash === masterHash ? clip : null;
}

/** SPEC-069 R-12, R-14. Only offer the ordinary placement command for an intact read.
 * Its delete and place would otherwise drop trims, mix edits or a paired overlap. */
function proposeRead(production: ProductionBundle, performance: PerformanceRecord, leadInSec: number, partner?: TimelineClip) {
  const state = production.timeline;
  if (state?.status !== "ready" || !state.hash) return { why: "Save the Cut before placing dialogue." };
  const { timeline } = state;
  const picture = dialogueSlots(production);
  const slots = picture.filter(slot => slot.shotId === performance.target.shotId);
  if (slots.length !== 1) return { why: "Place this shot once on Picture before adding the read." };
  const previous = timeline.tracks.flatMap(track => track.clips.flatMap(clip => {
    const source = clip.source;
    return source.kind === "performance" && source.shotId === performance.target.shotId &&
      sameShotReading(production, source.performanceId, performance) === "same" ? [{ track, clip, source }] : [];
  }))[0];
  const canStartEarly = slots[0]!.previousStartSec !== undefined && slots[0]!.sceneId === performance.target.sceneId;
  const blocked = (why: string) => ({ why, previous: previous?.clip, request: undefined, canStartEarly });
  let previousFrames;
  if (previous) {
    const { track, clip, source } = previous;
    const prior = performanceClipTiming(clip, production.performances, slots, timeline.frameRate);
    if (!prior.ok) return blocked(prior.reason);
    previousFrames = soundFrames({ startSec: prior.timing.speechStartSec, endSec: prior.timing.speechEndSec }, timeline.frameRate);
    const scene = production.scenes.find(item => item.id === performance.target.sceneId);
    const line = scene && resolvePerformanceLine(scene, performance.target.shotId, performance.target.blockId);
    const defaultLabel = source.label === "Performance " + source.performanceId ||
      (line?.ok && source.label === `${line.speakerSheetId} · ${line.text}`);
    if (source.takeSound || !defaultLabel || effectiveAudioRole(track, clip) !== "dialogue" ||
      clip.startFrame !== secondsToFrames(prior.timing.speechStartSec, timeline.frameRate) ||
      clip.durationFrames !== performanceClipFrames(prior.timing.spokenSec, timeline.frameRate) ||
      clip.sourceInFrames || source.timing.sourceRange || (source.timing.overflow.mode === "overlap" && !partner) ||
      source.timing.postHandle.kind !== "tail" || source.timing.postHandle.durationSec ||
      clip.gainDb || clip.soundFade || clip.soundGate || clip.soundTame || clip.loop || clip.linkedClipId ||
      clip.performanceSourceClipId || clip.anchor || track.temporary || !audibleTracks(timeline).includes(track)) {
      return blocked("Review the existing edit in the Cut before changing this reading.");
    }
    if (source.performanceId === performance.id) {
      if (leadInSec === source.leadInSec) {
        return blocked(`Cut frames ${clip.startFrame}–${clip.startFrame + clip.durationFrames - 1}. Change the lead-in to move this reading.`);
      }
    } else {
      const words = line?.ok && performanceWords(performance, line.text, production.performanceWordChecks);
      if (!words || (words.status !== "match" && words.status !== "exception")) {
        return blocked("Check the selected reading against the script in Animatic before replacing the audio.");
      }
      leadInSec = source.leadInSec;
    }
  }
  if (leadInSec < 0 && !canStartEarly) return blocked("Start the read over an adjacent picture in its original scene.");
  const calculated = calculateDialogueTiming(slots[0]!, performance.provenance.outputTechnical.durationSec, leadInSec,
    partner ? previous?.source.timing : undefined);
  if (!calculated.ok) return blocked(calculated.reason);
  const timing = calculated.timing;
  const startFrame = secondsToFrames(timing.speechStartSec, timeline.frameRate);
  const endFrame = startFrame + performanceClipFrames(timing.spokenSec, timeline.frameRate);
  // A fractional lead-in can put the last sample in the next clip even
  // when the rounded editor rectangles only touch.
  const audibleFrames = soundFrames({ startSec: timing.speechStartSec, endSec: timing.speechEndSec }, timeline.frameRate);
  if (timing.audioOverflowSec > 0) {
    if (slots[0]!.sceneId !== performance.target.sceneId) return blocked("Check the scene for this reading before playing it across cuts.");
    const gap = dialoguePictureIssue(timing, picture, timeline.frameRate);
    if (gap) return blocked(gap);
    if (!partner) timing.intent.overflow = { mode: "across-cuts" };
  }
  const voices = new Set(production.takes.filter(take => take.kind === "voice" &&
    take.coversShots.includes(performance.target.shotId)).map(take => take.id));
  const audible = new Set(audibleTracks(timeline));
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if (clip === previous?.clip) continue;
      if (previous && clip.performanceSourceClipId === previous.clip.id) {
        return blocked("Review the existing edit. A picture clip uses this recording for master playback.");
      }
      if (previous?.track === track && clip.startFrame < Math.max(endFrame, audibleFrames.end) &&
        clip.startFrame + clip.durationFrames > Math.min(startFrame, audibleFrames.start)) {
        return blocked("The reading would run into another clip on this lane. Adjust the lead-in or review the edit in the Cut.");
      }
      if (clip.id === partner?.id) continue;
      if (clip.source.kind === "performance" && (clip.source.performanceId === performance.id ||
        (clip.source.shotId === performance.target.shotId && sameShotReading(production, clip.source.performanceId, performance) !== "different"))) {
        return blocked("This shot already has a performance. Review its placement in the Cut.");
      }
      if (clip.source.kind === "take" && voices.has(clip.source.takeId)) {
        return blocked("A voice take for this shot is already on the Cut. Review it before adding another read.");
      }
      if (audible.has(track) && effectiveAudioRole(track, clip) === "dialogue") {
        const collision = dialogueOverlapIssue(clip, timeline.frameRate, timing, production.takes);
        if (collision) return blocked(collision);
      }
    }
  }
  return {
    startFrame, endFrame, audibleFrames, previous: previous?.clip, previousFrames, timing, canStartEarly, pairNote: "",
    request: { productionId: production.meta.id, performanceId: performance.id,
      expectedTimelineRevision: timeline.revision, expectedTimelineHash: state.hash,
      expectedSelectionHash: production.performanceReview.selectionHash, leadInSec, timing: timing.intent },
  };
}

type PlacedRead = { performance: PerformanceRecord; clip: TimelineClip; name: string };

/** R-14. Only move an existing mutual overlap. Never infer a link from adjacent clips. */
function proposePair(production: ProductionBundle, performance: PerformanceRecord, current: TimelineClip,
  placed: PlacedRead[], lead: number) {
  const source = current.source, state = production.timeline;
  const blocked = (why: string) => ({ why, request: undefined, previous: current, canStartEarly: undefined });
  const missing = "Review both selected readings and their overlap in the Cut.";
  if (state?.status !== "ready" || source.kind !== "performance" || source.timing.overflow.mode !== "overlap") return blocked(missing);
  const { withShotId } = source.timing.overflow;
  const matches = placed.filter(({ performance: other, clip }) =>
    other.target.sceneId === performance.target.sceneId && other.target.shotId === withShotId &&
    clip.source.kind === "performance" && clip.source.timing.overflow.mode === "overlap" &&
    clip.source.timing.overflow.withShotId === source.shotId);
  const partner = matches[0];
  if (matches.length !== 1 || partner?.clip.source.kind !== "performance") return blocked(missing);
  const picture = dialogueSlots(production);
  const first = performanceClipTiming(current, production.performances, picture, state.timeline.frameRate);
  const second = performanceClipTiming(partner.clip, production.performances, picture, state.timeline.frameRate);
  const end = picture.at(-1)?.endSec ?? 0;
  if (!first.ok || !second.ok || dialogueTimingProblems([first.timing, second.timing], picture, end).length) return blocked(missing);
  const a = proposeRead(production, performance, lead, partner.clip);
  if (!a.request) return a;
  const b = proposeRead(production, partner.performance, partner.clip.source.leadInSec + (lead - source.leadInSec), current);
  if (!b.request || !b.previousFrames) return blocked(partner.name + " · " + (b.why ?? missing));
  const [problem] = dialogueTimingProblems([a.timing, b.timing], picture, end);
  if (problem) return blocked(problem);
  const { performanceId, leadInSec, timing } = b.request;
  const pairNote = `Move ${partner.name} from ${b.previousFrames.start}–${b.previousFrames.end - 1} to ${b.audibleFrames.start}–${b.audibleFrames.end - 1}. ` +
    "Keep the overlap and picture timing." +
    (leadInSec < 0 && lead >= 0 ? " The other line starts early. Saving requires a version of Studio that supports pre-laps, even after Undo." : "");
  return { ...a, pairNote,
    request: { ...a.request, partner: { performanceId, leadInSec, timing } } };
}

export function SelectedReadPlacement({ production, performance, worldId, current, placed }: {
  production: ProductionBundle; performance: PerformanceRecord; worldId: string; current: TimelineClip | undefined;
  placed: PlacedRead[] | undefined;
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
  const moving = current?.source.kind === "performance" ? current.source : null;
  const signature = JSON.stringify([worldId, production.meta.id, state?.status === "ready" && state.hash,
    production.performanceReview.selectionHash, performance.id, performance.provenance.outputHash]);
  const proposal = useMemo(() => {
    if (review !== signature) return null;
    const seconds = lead.trim() ? Number(lead) : NaN;
    return placed && current ? proposePair(production, performance, current, placed, seconds)
      : proposeRead(production, performance, seconds);
  }, [review, signature, production, performance, lead, current, placed]);
  if (!proposal) return <>
    <button type="button" className="fy-tlbtn fy-tlbtn--text" disabled={busy}
      onClick={() => { setReview(signature); setNotice(""); setLead(String(moving?.leadInSec ?? 0)); }}>
      {moving ? "Review timing" : "Review placement"}</button>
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
  const canAdjust = !proposal.previous || moving;
  let message = proposal.why;
  if (proposal.request) {
    const prior = proposal.previousFrames;
    if (prior) {
      const oldRange = `Cut frames ${prior.start}–${prior.end - 1}`;
      const nextRange = `${proposal.audibleFrames.start}–${proposal.audibleFrames.end - 1}`;
      message = (moving ? `Move this reading from ${oldRange} to ${nextRange}.`
        : `Replace the reading at ${oldRange} with the selected reading at ${nextRange}.`) +
        " " + (proposal.pairNote || "Other lines stay in place. Review the pause again.");
    } else {
      message = `Dialogue · Cut frame ${proposal.startFrame} · ${proposal.timing.spokenSec.toFixed(3)}s. ` +
        (proposal.timing.intent.overflow.mode === "across-cuts" ? `Continues across Picture to frame ${proposal.endFrame}. ` : "") +
        "Existing sound stays on.";
    }
  }
  return <>
    {canAdjust && <label className="fy-artrow__lead">Lead-in (seconds) <input type="number" min={proposal.canStartEarly ? undefined : 0} step="any" value={lead}
      disabled={busy} onChange={event => setLead(event.currentTarget.value)} /></label>}
    {canAdjust && proposal.canStartEarly && <span className="fy-artrow__why">
      {proposal.request && proposal.request.leadInSec < 0
        ? `Starts ${-proposal.request.leadInSec}s before the shot. Saving this edit requires a version of Studio that supports pre-laps, even after Undo.`
        : "Use a negative lead-in to start over the previous shot."}
    </span>}
    <span className="fy-artrow__why" role="status">{message}</span>
    {proposal.request?.timing.overflow.mode === "across-cuts" && <span className="fy-artrow__why">
      Saving requires a version of Studio that supports dialogue across cuts, even after Undo.
    </span>}
    <button className="fy-tlbtn fy-tlbtn--text" type="button" disabled={busy || !proposal.request} onClick={place}>
      {placed ? "Move both readings on Cut" : moving ? "Move reading on Cut" : proposal.previous ? "Replace reading on Cut" : "Place selected read"}
    </button>
    <button className="fy-tlbtn fy-tlbtn--text" type="button" disabled={busy} onClick={() => setReview(null)}>Cancel</button>
    {notice && <span role="status" className="fy-artrow__why">{notice}</span>}
  </>;
}
