import { memo, useEffect, useRef, useState } from "react";
import { findingWindow, retakeExclusions, RETURN_STRIP_COLUMNS, ulid, type topviewReturnReview,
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

export const ReturnPictureStrip = memo(function ReturnPictureStrip({ review, slug, worldId, seek, watch, watchedAt, syncReviews }: {
  review: Review; slug: string; worldId: string; seek: (frame: number, seconds: number) => void;
  watch?: ((at: number) => void) | undefined; watchedAt?: number | null;
  syncReviews?: readonly ReturnSyncReview[] | undefined;
}) {
  const [failed, setFailed] = useState(false);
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
  const decide = (item: Sample) => {
    const target = item.excepted ? review.reopenFinding : retake;
    if (!target || !connected || pending.current || isRemoteSession() || !item.finding) return;
    if (!item.excepted && (watchedAt !== item.at || !reason.trim())) return;
    const requestId = ulid();
    pending.current = requestId;
    setSaving(true);
    setNotice("");
    if (send({ kind: "review-return-finding", worldId, requestId, productionId: target.record.productionId,
      sourceId: target.sourceId, sourceHash: picture.sourceHash, approvalId: target.record.requestId,
      approvalDigest: target.record.digest, previousId: item.records.at(-1)?.requestId ?? null,
      at: item.at, finding: item.finding, decision: item.excepted ? { kind: "reopen" } :
        { kind: "allow", reason: reason.trim(), ...findingWindow(item.at, picture.durationSec) } })) return;
    pending.current = null;
    setSaving(false);
    setNotice("Reconnect to Studio to save the decision.");
  };
  const { samples, width, height } = picture;
  const findings = samples.filter(sample => sample.finding);
  const exclusions = retakeExclusions(review, syncReviews);
  const url = mediaUrl(slug, picture.path);
  const tile = (item: typeof samples[number], title: string) => {
    const { index, frame, at, finding } = item;
    return <button key={index} type="button" aria-label={title + " · frame " + frame}
      style={{ flex: "0 0 auto", padding: 4, borderRadius: 6, cursor: "pointer", color: "inherit",
        background: "var(--card)", border: finding ? "2px solid var(--primary)" : "1px solid var(--border)" }}
      onClick={() => seek(frame, at)}>
      {!failed && <span style={{ position: "relative", display: "block", overflow: "hidden", width: 96, aspectRatio: width + "/" + height }}>
        <img alt="" src={url} onError={() => setFailed(true)} style={{ position: "absolute", maxWidth: "none",
          width: RETURN_STRIP_COLUMNS * 100 + "%", height: "auto",
          left: -(index % RETURN_STRIP_COLUMNS) * 100 + "%", top: -Math.floor(index / RETURN_STRIP_COLUMNS) * 100 + "%" }} />
      </span>}
      {title} · {frame}
    </button>;
  };
  return <section aria-label="Picture continuity">
    <strong>Picture continuity</strong>
    <p>Compare who is present at each end. Check entrances and exits on the strip. People are not identified automatically.</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {tile(samples[0]!, "First")}{tile(samples.at(-1)!, "Last")}
    </div>
    {failed && <p role="status">Thumbnails unavailable. Select a frame to see the original footage.</p>}
    <p>Every quarter second · source frames</p>
    <div style={{ display: "flex", gap: 4, overflowX: "auto", paddingBlock: 4 }}>
      {samples.map(sample => tile(sample, sample.finding ? label[sample.finding] : "Frame"))}
    </div>
    {findings.length > 0 ? <>
      <p>Watch each change with up to a second on either side. After playback, you can explain why a change is acceptable.</p>
      {findings.map(item => {
        const latest = item.records.at(-1)?.decision;
        return <div key={item.index} role="group" aria-label={label[item.finding!] + " at frame " + item.frame} style={{ marginBlock: 8 }}>
          <Button size="sm" variant="outline" onClick={() => seek(item.frame, item.at)}>
            {label[item.finding!]} · frame {item.frame}
          </Button>{" "}
          <Button size="sm" variant="ghost" disabled={!watch || saving} onClick={() => watch?.(item.at)}>Watch change</Button>
          {item.excepted && latest?.kind === "allow" && <p>Exception allowed · {latest.reason}</p>}
          {item.records.length > 1 && <details><summary>Decision history</summary>
            {item.records.map(row => <p key={row.requestId}>{row.ts} · {row.decision.kind === "allow"
              ? "Allowed · " + row.decision.reason : "Reopened"}</p>)}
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
      {notice && <p role="status">{notice}</p>}
      {findings.every(item => item.excepted) && <p>All flagged picture changes have recorded exceptions.</p>}
    </> : <p>No sudden light or picture changes flagged.</p>}
    {(findings.length > 0 || exclusions.length > 0) && <div>
      {isRemoteSession() ? <p>Open Studio on the host to record a decision or prepare a retake.</p> : !retake ?
        <p>Check the approved edit before allowing an exception or preparing a retake.</p> : exclusions.length > 0 && <>
        {findings.every(item => item.excepted) && <p>Review the dialogue before requesting another performance.</p>}
        <Button size="sm" aria-expanded={preparing} onClick={() => prepare(!preparing)}>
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
