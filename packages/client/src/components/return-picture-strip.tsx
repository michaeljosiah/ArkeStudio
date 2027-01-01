import { memo, useEffect, useRef, useState, type Ref } from "react";
import { findingWindow, retakeExclusions, RETURN_STRIP_COLUMNS, returnSpeakerCue, topviewFrame, ulid, type topviewReturnReview,
  type ReturnPictureFinding, type ReturnSyncReview } from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { TakeRequestPanel } from "../screens/editor-take-request.js";
import { Button } from "./ui.js";

const label: Record<ReturnPictureFinding, string> = {
  flash: "Possible flash", flare: "Possible flare", change: "Abrupt picture change",
};

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

type Sample = NonNullable<Review["picture"]>["samples"][number];

function reportLabel(issue: NonNullable<Sample["reported"]>) {
  return issue === "wrong-speaker" ? "Reported wrong speaker" : "Reported impossible " + issue;
}

function findingLabel(item: Sample) {
  if (item.reported) return reportLabel(item.reported);
  if (item.peopleChanged && item.finding) return item.finding === "change" ? "Check people" : label[item.finding] + " · Check people";
  return item.finding ? label[item.finding] : "Frame";
}

// The sent plan supplies comparison labels only. A voice guide can belong to
// someone off screen, and a handle outside the edit has no planned cast.
function plannedCast(review: Review, frame: number) {
  const planned = topviewFrame(review.slots, frame);
  if (!planned) return "Outside the planned shots";
  const names = new Set<string>();
  for (const input of review.decision.request.inputImages) {
    for (const { role, shotId, subject } of input.bindings) {
      if (shotId === planned.shotId && (role === "face" || role === "body" || role === "wardrobe")) names.add(subject);
    }
  }
  return `Planned scene frame ${planned.sceneFrame} · ` + (names.size ? "Cast references · " + [...names].join(", ") : "No cast references");
}

export const ReturnPictureStrip = memo(function ReturnPictureStrip({ review, slug, worldId, seek, watch, watchedAt, syncReviews, retakeButton }: {
  review: Review; slug: string; worldId: string; seek: (frame: number, seconds: number) => void;
  watch?: ((at: number) => void) | undefined; watchedAt?: number | null;
  syncReviews?: readonly ReturnSyncReview[] | undefined;
  retakeButton?: Ref<HTMLButtonElement>;
}) {
  const [failed, setFailed] = useState(false);
  const [selectedAt, select] = useState<number | null>(null);
  const [preparing, prepare] = useState(false);
  const connected = useConnection() === "open";
  const { picture, retake } = review;
  const pending = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => { setReason(""); }, [watchedAt]);
  useEffect(() => onEvent("return-finding.result", event => {
    if (event.worldId !== worldId || event.requestId !== pending.current) return;
    pending.current = null;
    setSaving(false);
    setNotice(event.reason);
  }), [worldId]);
  useEffect(() => {
    if (!connected && pending.current) {
      pending.current = null;
      setSaving(false);
      setNotice("Reconnect and check the latest decision.");
    }
  }, [connected]);
  if (!picture) return <p>Continuity strip unavailable. People and light changes are unchecked.</p>;
  const decide = (item: Sample, issue?: Sample["reported"]) => {
    const target = item.excepted ? review.reopenFinding : retake;
    if (!target || !connected || pending.current || isRemoteSession()) return;
    if (issue ? !item.canFlag : !item.finding) return;
    if (!item.excepted && (watchedAt !== item.at || (!issue && !reason.trim()))) return;
    const requestId = ulid();
    pending.current = requestId;
    setSaving(true);
    setNotice("");
    if (send({ kind: "review-return-finding", worldId, requestId, productionId: target.record.productionId,
      sourceId: target.sourceId, sourceHash: picture.sourceHash, approvalId: target.record.requestId,
      approvalDigest: target.record.digest, previousId: item.records.at(-1)?.requestId ?? null,
      at: item.at, finding: item.finding ?? "change", decision: issue
        ? { kind: "flag", issue, ...findingWindow(item.at, picture.durationSec) }
        : item.excepted ? { kind: "reopen" } :
        { kind: "allow", reason: reason.trim(), ...findingWindow(item.at, picture.durationSec) } })) return;
    pending.current = null;
    setSaving(false);
    setNotice("Reconnect to Studio to save the decision.");
  };
  const { samples, width, height } = picture;
  const selected = samples.find(item => item.at === selectedAt);
  const expected = selected && returnSpeakerCue(review.dialogue, selected.frame);
  const findings = samples.filter(sample => sample.finding);
  const exclusions = retakeExclusions(review, syncReviews);
  const url = mediaUrl(slug, picture.path);
  const flag = (item: Sample) => {
    if (!item.canFlag || !retake || isRemoteSession() || watchedAt !== item.at) return null;
    const cue = returnSpeakerCue(review.dialogue, item.frame);
    return <div>
      {cue && <>
        <p>Flag this frame if someone else mouths the line. The speaker can be off screen.</p>
        <Button size="sm" disabled={!connected || saving} onClick={() => decide(item, "wrong-speaker")}>Flag wrong speaker</Button>
      </>}
      <p>Did someone appear or vanish without a way in or out? Flag this frame to hold the picture for review.</p>
      <Button size="sm" disabled={!connected || saving} onClick={() => decide(item, "entrance")}>Flag impossible entrance</Button>{" "}
      <Button size="sm" disabled={!connected || saving} onClick={() => decide(item, "exit")}>Flag impossible exit</Button>
    </div>;
  };
  const tile = (item: typeof samples[number], title: string) => {
    const { index, frame, at, finding, counts } = item;
    const detections = counts && `Faces ${counts.faces} · Bodies ${counts.bodies}`;
    return <button key={index} type="button" aria-label={title + " · frame " + frame + (detections ? " · " + detections : "")}
      style={{ flex: "0 0 auto", padding: 4, borderRadius: 6, cursor: "pointer", color: "inherit",
        background: "var(--card)", border: finding ? "2px solid var(--primary)" : "1px solid var(--border)" }}
      onClick={() => { select(at); seek(frame, at); }}>
      {!failed && <span style={{ position: "relative", display: "block", overflow: "hidden", width: 96, aspectRatio: width + "/" + height }}>
        <img alt="" src={url} onError={() => setFailed(true)} style={{ position: "absolute", maxWidth: "none",
          width: RETURN_STRIP_COLUMNS * 100 + "%", height: "auto",
          left: -(index % RETURN_STRIP_COLUMNS) * 100 + "%", top: -Math.floor(index / RETURN_STRIP_COLUMNS) * 100 + "%" }} />
      </span>}
      {title} · {frame}
      {detections && <small style={{ display: "block" }}>{detections}</small>}
    </button>;
  };
  return <section aria-label="Picture continuity">
    <strong>Picture continuity</strong>
    <p>Compare who is present at each end. Check entrances and exits on the strip. People are not identified automatically.</p>
    <p>{samples[0]!.counts ? "Face and body counts can miss people or count the same person twice. Check each shot."
      : "Face and body counts unavailable. Check each shot."}</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {[samples[0]!, samples.at(-1)!].map((item, i) => <div key={item.index} style={{ flex: "1 1 112px", minWidth: 0 }}>
        {tile(item, i ? "Last" : "First")}
        <div style={{ overflowWrap: "anywhere" }}>{plannedCast(review, item.frame)}</div>
      </div>)}
    </div>
    {failed && <p role="status">Thumbnails unavailable. Select a frame to see the original footage.</p>}
    <p>Every quarter second · source frames</p>
    <div style={{ display: "flex", gap: 4, overflowX: "auto", paddingBlock: 4 }}>
      {samples.map(sample => tile(sample, findingLabel(sample)))}
    </div>
    {selected && <div style={{ overflowWrap: "anywhere" }}>
      <p role="status">Selected source frame {selected.frame} · {plannedCast(review, selected.frame)}</p>
      {expected && <p>Expected speaker · {expected.speaker} · {expected.text} · {expected.measured
        ? "Returned word timing" : "Planned timing"}</p>}
      {!selected.finding && <Button size="sm" variant="ghost" disabled={!watch || saving}
        onClick={() => watch?.(selected.at)}>Watch around frame {selected.frame}</Button>}
      {!selected.finding && flag(selected)}
    </div>}
    {findings.length > 0 ? <>
      <p>Watch each change with up to a second on either side. After playback, you can explain why a change is acceptable.</p>
      {findings.map(item => {
        const latest = item.records.at(-1)?.decision;
        return <div key={item.index} role="group" aria-label={findingLabel(item) + " at frame " + item.frame} style={{ marginBlock: 8 }}>
          <Button size="sm" variant="outline" onClick={() => { select(item.at); seek(item.frame, item.at); }}>
            {findingLabel(item)} · frame {item.frame}
          </Button>{" "}
          <Button size="sm" variant="ghost" disabled={!watch || saving} onClick={() => { select(item.at); watch?.(item.at); }}>Watch change</Button>
          {flag(item)}
          {item.excepted && latest?.kind === "allow" && <p>Exception allowed · {latest.reason}</p>}
          {item.records.length > 1 && <details><summary>Decision history</summary>
            {item.records.map(row => <p key={row.requestId}>{row.ts} · {row.decision.kind === "allow"
              ? "Allowed · " + row.decision.reason : row.decision.kind === "flag" ? reportLabel(row.decision.issue) : "Reopened"}</p>)}
          </details>}
          {!isRemoteSession() && (item.excepted ?
            review.reopenFinding && <Button size="sm" disabled={!connected || saving} onClick={() => decide(item)}>Reopen finding</Button>
            : retake && watchedAt === item.at && <div>
              <label>Why is this change acceptable?
                <textarea maxLength={500} value={reason} disabled={saving} onInput={event => setReason(event.currentTarget.value)} />
              </label>
              <Button size="sm" disabled={!connected || saving || !reason.trim()} onClick={() => decide(item)}>Allow exception</Button>
            </div>)}
        </div>;
      })}
      {findings.every(item => item.excepted) && <p>All flagged picture changes have recorded exceptions.</p>}
    </> : <p>No sudden light or picture changes flagged.</p>}
    {notice && <p role="status">{notice}</p>}
    {(findings.length > 0 || exclusions.length > 0) && <div>
      {isRemoteSession() ? <p>Open Studio on the host to record a decision or prepare a retake.</p> : !retake ?
        <p>Check the approved edit before allowing an exception or preparing a retake.</p> : exclusions.length > 0 && <>
          {findings.every(item => item.excepted) && <p>Check the shots and any dialogue against the sent Take Score.</p>}
        <Button ref={retakeButton} size="sm" aria-expanded={preparing} onClick={() => prepare(!preparing)}>
          {preparing ? "Close retake" : "Prepare retake"}
        </Button>
        {preparing && <div className="fy-taketiming">
          <p>Retake exclusions</p>
          <ul>{exclusions.map(text => <li key={text}>{text}</li>)}</ul>
          <p>Build a new Take Score for the same shots. Generation requires a fresh price and approval.</p>
          <TakeRequestPanel key={retake.sourceId + JSON.stringify(exclusions)} retake={{ ...retake, sent: review.decision }} record={retake.record} worldId={worldId}
            clipIds={review.slots.map(slot => slot.clipId)} urlFor={path => mediaUrl(slug, path)} disabled={!connected} />
        </div>}
      </>}
    </div>}
  </section>;
});
