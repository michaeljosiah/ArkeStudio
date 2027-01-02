import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  canonicalJson, ulid, type AnimaticRange, type ApprovedSound, type RenderAudioItem, type returnSyncIntervals, type ReturnSyncReview,
} from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { Button } from "./ui.js";

export type Passage = ReturnType<typeof returnSyncIntervals>[number];
type Decision = ReturnSyncReview["decision"];
type Mouth = NonNullable<Extract<Decision, { kind: "exception" }>["mouth"]>;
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
  if (sound.returnPath) return null;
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

export function frameDifference(frames: number) {
  if (!frames) return "same frame";
  const count = Math.abs(frames);
  return count + (count === 1 ? " frame" : " frames") + (frames < 0 ? " early" : " late");
}

export function ReturnSyncReviewPanel({ shotName, passages, voiceIds, worldId, productionId, frame, seek, watch, watched, playing, repairs }: {
  shotName: (id: string) => string;
  voiceIds?: ReadonlySet<string> | null;
  passages: Passage[]; worldId: string; productionId: string; frame: number | null; seek: (frame: number) => void;
  watch: (item: Passage) => void; watched: string | null; playing: boolean;
  repairs?: (item: Passage) => ReactNode;
}) {
  const connected = useConnection() === "open";
  const pending = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Mouth | undefined>>({});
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
    const mouth = drafts[keyOf(item)];
    if (mouth && (decision.kind === "matched" || decision.kind === "repair" || decision.kind === "exception")) {
      decision = { ...decision, mouth };
    }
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
      const marks = open ? drafts[key] : "mouth" in decision ? decision.mouth : undefined;
      const inShot = frame !== null && frame >= item.picture.start && frame < item.picture.end;
      const heading = shotName(item.shotId) + " · source frames " + sourceIn + "–" + (sourceEnd - 1);
      return <div role="group" aria-label={heading} key={key} style={{ marginBlock: 8, overflowWrap: "anywhere" }}>
        <strong>{heading} · {open && voiceIds?.has(item.interval.performanceId)
          ? "Take dialogue on Cut · Master comparison optional" : label[decision?.kind ?? "reopen"]}</strong>
        <p>{item.label} · Scene frames {sceneStart}–{sceneStart + sourceEnd - sourceIn - 1}</p>
        {decision?.kind === "exception" && <p>{decision.reason}</p>}
        {(marks || (open && !remote)) && <details>
          <summary>Visible speech{marks ? " · marked" : " · optional"}</summary>
          {open && <p>Step through source frames {item.picture.start}–{item.picture.end - 1}.
            Mark the first and last mouth movements you can see. Leave hidden frames unmarked.
            Watch with master to save the marks with your decision.</p>}
          {(["first", "last"] as const).map(edge => {
            const mark = marks?.[edge];
            if (!open && !mark) return null;
            const master = mark ? mark.master : item.master[edge];
            const original = item.originalMaster?.[edge];
            const valid = inShot && (edge === "first" ? frame <= (marks?.last?.source ?? Infinity)
              : frame >= (marks?.first?.source ?? 0));
            return <div key={edge} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 4, marginBlock: 4 }}>
              {open && <Button size="sm" variant="outline" disabled={disabled || !valid} onClick={() => {
                if (valid) setDrafts({ ...drafts, [key]: { ...marks, [edge]: { source: frame, master } } });
              }}>Mark {edge}</Button>}
              {mark && <Button size="sm" variant="ghost" onClick={() => seek(mark.source)}>
                {edge === "first" ? "First" : "Last"} visible frame {mark.source}</Button>}
              <span>{master === undefined ? "No measured " + edge + " word here" :
                "Master " + master + (mark ? " · " + frameDifference(mark.source - master) : "")}</span>
              {mark && master !== undefined && master === item.master[edge] && original !== undefined && original !== master &&
                <span>Before trim · Master {original} · {frameDifference(mark.source - original)}</span>}
            </div>;
          })}
          {open && marks && <Button size="sm" variant="ghost" disabled={disabled}
            onClick={() => setDrafts({ ...drafts, [key]: undefined })}>Clear marks</Button>}
        </details>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <Button size="sm" variant="outline" onClick={() => seek(sourceIn)}>Go to frame {sourceIn}</Button>
          <Button size="sm" variant="outline" aria-disabled={playing || saving}
            onClick={() => { if (!playing && !saving) watch(item); }}>Watch with master</Button>
          {!open && <Button size="sm" disabled={disabled} variant="ghost" onClick={() => decide(item, { kind: "reopen" })}>Reopen sync review</Button>}
        </div>
        {decision?.kind === "repair" && repairs?.(item)}
        {open && watched === key && <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBlock: 6 }}>
            {(["matched", "repair", "offscreen"] as const).map(kind =>
              <Button key={kind} size="sm" disabled={disabled || (!!marks && kind === "offscreen")}
                onClick={() => decide(item, { kind })}>{label[kind]}</Button>)}
          </div>
          {marks && <p>Clear the visible marks to choose off-screen.</p>}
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
