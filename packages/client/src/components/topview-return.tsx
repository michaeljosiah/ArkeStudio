import { useEffect, useRef, useState } from "react";
import { creditText, topviewFrame, topviewReturnReview, type ProductionBundle, type Take, type WorldBundle } from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { Button } from "./ui.js";

function edgeLabel(edge?: "cut" | "plan" | "take") {
  return edge === "cut" ? "Detected cut" : edge === "plan" ? "Plan only" : edge === "take" ? "Continuous shot" : "No internal cut";
}

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

function ApprovedPicture({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <p>Approved picture unavailable.</p>
    : <img src={src} alt="Approved composition" style={{ width: "100%" }} onError={() => setFailed(true)} />;
}

function ReturnMonitor({ slug, review }: { slug: string | undefined; review: Review }) {
  const video = useRef<HTMLVideoElement>(null);
  const [cursor, seek] = useState(review.piece.takeStart);
  const [failed, setFailed] = useState(false);
  const length = review.sourceFrames ?? 0;
  const frame = Math.min(cursor, Math.max(0, length - 1));
  const planned = topviewFrame(review.slots, frame);
  const time = frame / review.fps;
  useEffect(() => {
    if (video.current?.readyState) video.current.currentTime = time;
  }, [time]);
  if (!slug || !review.sourcePath || !review.info?.hasVideo || length < 1) {
    return review.findings.length ? <ul>{review.findings.map(({ frame, message }, i) =>
      <li key={i}>Frame {frame} · {message}</li>)}</ul> : null;
  }
  return <section aria-label="Compare approved picture and return">
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
      <div>Approved picture
        {planned?.picture ? <ApprovedPicture key={planned.picture} src={mediaUrl(slug, planned.picture)} />
          : <p>{planned ? "Approved picture unavailable." : "Outside the planned edit."}</p>}</div>
      <div>Returned picture
        {failed ? <p>Return preview unavailable.</p> : <video muted playsInline preload="metadata" ref={video}
          aria-label="Returned picture, muted" style={{ width: "100%" }} src={mediaUrl(slug, review.sourcePath)}
          onLoadedMetadata={event => { event.currentTarget.currentTime = time; }} onError={() => setFailed(true)} />}</div>
    </div>
    <label>Source frame {frame}{planned && <> · {planned.shotId} · Scene frame {planned.sceneFrame}</>}
      <input type="range" min={0} max={length - 1} step={1} value={frame} style={{ width: "100%" }}
        aria-label="Return frame at Cut speed" onChange={event => seek(event.currentTarget.valueAsNumber)} />
    </label>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      <Button size="sm" disabled={frame === 0} onClick={() => seek(frame - 1)}>Previous frame</Button>
      <Button size="sm" disabled={frame >= length - 1} onClick={() => seek(frame + 1)}>Next frame</Button>
      {review.slots.map(slot => <Button key={slot.clipId} size="sm" variant="outline" disabled={slot.takeStart >= length}
        onClick={() => seek(slot.takeStart)}>{slot.shotId} · {slot.takeStart}</Button>)}
      {review.cuts?.map((at, i) => <Button key={i} size="sm" variant="outline" disabled={at >= length}
        onClick={() => seek(at)}>Detected · {at}</Button>)}
    </div>
    {review.findings.length > 0 && <ul>{review.findings.map(({ frame: at, message }, i) =>
      <li key={i}><Button size="sm" variant="ghost" disabled={at >= length} onClick={() => seek(at)}>Frame {at}</Button> {message}</li>)}</ul>}
  </section>;
}

export function TopviewReturn({ production, take, shotId, world }: { production: ProductionBundle; take: Take; shotId: string; world?: WorldBundle | null }) {
  const review = topviewReturnReview(production, take, shotId, world?.artifacts);
  if (!review) return <p>The original Topview request or shot mapping is unavailable.</p>;
  return <section aria-label="Topview return">
    <strong>Topview return · {review.fps} fps Cut</strong>
    <p>Scene frame {review.piece.sceneStart} · {review.wanted} frames needed</p>
    <p>Planned source frames {review.piece.takeStart}–{review.piece.takeEnd - 1}
      {!review.unresolved && review.end !== null && review.end > review.start &&
        <> · {take.segment ? "Filed segment" : "Full file"} {review.start}–{review.end - 1}</>}</p>
    {review.cut && <p>Start · {edgeLabel(review.cut.in)} · End · {edgeLabel(review.cut.out)}</p>}
    <p>Requested {review.requestedFrames} frames
      {review.info && <> · File {review.info.durationSec.toFixed(3)} s · {review.sourceFrames} frames at Cut speed · {review.info.hasAudio ? "Source audio present" : "Silent file"}</>}</p>
    <p>Whole take · Estimate {creditText(review.estimateMicros)} credits
      {review.budgetMicros !== undefined && <> · Budget {creditText(review.budgetMicros)} credits</>}
      {review.cost.actualMicroUsd === null ? " · Charge unconfirmed" : " · Recorded cost $" + (review.cost.actualMicroUsd / 1e6).toFixed(6)}</p>
    {review.issues.length > 0 && <ul>{review.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
    {review.cuts && <p>Planned cuts {review.slots.length - 1} · Detected in the file {review.cuts.length}</p>}
    <ReturnMonitor key={take.id + shotId} slug={world?.meta.slug} review={review} />
    <p>Check continuity and sync against the approved animatic. These measurements do not place footage.</p>
  </section>;
}
