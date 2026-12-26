import { creditText, topviewReturnReview, type ProductionBundle, type Take } from "@arke-studio/contracts";

function edgeLabel(edge?: "cut" | "plan" | "take") {
  return edge === "cut" ? "Detected cut" : edge === "plan" ? "Plan only" : edge === "take" ? "Continuous shot" : "No internal cut";
}

export function TopviewReturn({ production, take, shotId }: { production: ProductionBundle; take: Take; shotId: string }) {
  const review = topviewReturnReview(production, take, shotId);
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
    <p>Check continuity and sync against the approved animatic. These measurements do not place footage.</p>
  </section>;
}
