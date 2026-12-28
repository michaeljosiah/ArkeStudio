import { useEffect, useRef, useState } from "react";
import {
  canonicalJson, ulid, type AnimaticRange, type RenderAudioItem, type returnSyncIntervals, type ReturnSyncReview,
} from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import type { ApprovedSound } from "./return-approved-sound.js";
import { Button } from "./ui.js";

export type Passage = ReturnType<typeof returnSyncIntervals>[number];
type Decision = ReturnSyncReview["decision"];
const label = { matched: "Matched", repair: "Needs repair", offscreen: "Deliberately off-screen",
  exception: "Reviewed exception", reopen: "Needs review" };

const keyOf = ({ interval, latest }: Passage) => canonicalJson([interval, latest?.requestId ?? null]);

function covered(ranges: TimeRanges, start: number, end: number, slack: number) {
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= start + slack && ranges.end(i) >= end - slack) return true;
  }
  return false;
}

/** Use a fresh audio element for the review. Require the chosen master
 * itself to play in step with the video, including across any overlap. */
export function watchSync(passage: Passage, sound: ApprovedSound) {
  const { cues } = JSON.parse(sound.record.snapshot) as AnimaticRange;
  const { frameRate: fps } = sound.mix;
  const voice = sound.mix.audio.find(item => item.role === "dialogue" && item.clipId &&
    cues[item.clipId]?.sourceId === passage.interval.performanceId);
  if (!voice) return null;
  const slack = Math.min(1 / fps, (voice.endSec - voice.startSec) / 4);
  let audio: HTMLAudioElement | null = null;
  let last = voice.startSec;
  return {
    voice, start: sound.sourceIn / fps,
    sample(item: RenderAudioItem, at: number, element: HTMLAudioElement) {
      if (item !== voice || at - last > 2 / fps || at < last) return;
      last = at;
      audio = element;
    },
    complete(video: HTMLVideoElement) {
      if (!audio || audio.error || !video.muted || last < voice.endSec - 2 / fps ||
        !covered(audio.played, voice.sourceInSec, voice.sourceInSec + voice.endSec - voice.startSec, slack) ||
        !covered(video.played, sound.sourceIn / fps, sound.sourceEnd / fps, slack)) return null;
      return keyOf(passage);
    },
  };
}

export function ReturnSyncReviewPanel({ passages, worldId, productionId, seek, watch, watched, playing }: {
  passages: Passage[]; worldId: string; productionId: string; seek: (frame: number) => void;
  watch: (item: Passage) => void; watched: string | null; playing: boolean;
}) {
  const connected = useConnection() === "open";
  const pending = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => { setReason(""); }, [watched]);
  useEffect(() => onEvent("return-sync.result", event => {
    if (event.worldId !== worldId || event.requestId !== pending.current) return;
    pending.current = null;
    setSaving(false);
    setNotice(event.reason);
  }), [worldId]);
  useEffect(() => {
    if (connected || !pending.current) return;
    pending.current = null;
    setSaving(false);
    setNotice("Reconnect and check the latest decision.");
  }, [connected]);
  const remote = isRemoteSession();
  const disabled = remote || !connected || playing || saving;
  const decide = (item: Passage, decision: Decision) => {
    if (disabled || pending.current || (decision.kind !== "reopen" && watched !== keyOf(item))) return;
    const requestId = ulid();
    pending.current = requestId;
    setSaving(true);
    setNotice("");
    if (send({ kind: "review-return-sync", requestId, worldId, productionId, previousId: item.latest?.requestId ?? null,
      interval: item.interval, decision })) return;
    pending.current = null;
    setSaving(false);
    setNotice("Reconnect to Studio to save the decision.");
  };
  return <section aria-label="Review sync with the master">
    <strong>Review sync with the master</strong>
    <p>Watch each passage with the return muted. Check the speaker’s mouth against the approved voice.
      {remote && " Save decisions on the host computer."}</p>
    {passages.map(item => {
      const { sourceIn, sourceEnd, sceneStart } = item.interval;
      const decision = item.latest?.decision;
      const open = !decision || decision.kind === "reopen";
      const key = keyOf(item);
      const heading = item.shotId + " · source frames " + sourceIn + "–" + (sourceEnd - 1);
      return <div role="group" aria-label={heading} key={key} style={{ marginBlock: 8, overflowWrap: "anywhere" }}>
        <strong>{heading} · {label[decision?.kind ?? "reopen"]}</strong>
        <p>{item.label} · Scene frames {sceneStart}–{sceneStart + sourceEnd - sourceIn - 1}</p>
        {decision?.kind === "exception" && <p>{decision.reason}</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <Button size="sm" variant="outline" onClick={() => seek(sourceIn)}>Go to frame {sourceIn}</Button>
          <Button size="sm" variant="outline" aria-disabled={playing || saving}
            onClick={() => { if (!playing && !saving) watch(item); }}>Watch with master</Button>
          {!open && <Button size="sm" disabled={disabled} variant="ghost" onClick={() => decide(item, { kind: "reopen" })}>Reopen sync review</Button>}
        </div>
        {decision?.kind === "repair" && <p>Try a trim in Preview slot, cut to a reaction on the Cut or review a retake below.</p>}
        {open && watched === key && <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBlock: 6 }}>
            {(["matched", "repair", "offscreen"] as const).map(kind =>
              <Button key={kind} size="sm" disabled={disabled} onClick={() => decide(item, { kind })}>{label[kind]}</Button>)}
          </div>
          <label>Reason for a sync exception
            <textarea style={{ width: "100%" }} maxLength={500} value={reason} disabled={disabled}
              onInput={event => setReason(event.currentTarget.value)} />
          </label>
          <Button size="sm" disabled={disabled || !reason.trim()} variant="outline"
            onClick={() => decide(item, { kind: "exception", reason: reason.trim() })}>Allow sync exception</Button>
        </>}
      </div>;
    })}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
