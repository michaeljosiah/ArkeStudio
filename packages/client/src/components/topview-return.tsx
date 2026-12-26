import { useCallback, useEffect, useRef, useState } from "react";
import { creditText, findingWindow, topviewFrame, topviewReturnReview, type ProductionBundle, type Take, type WorldBundle } from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { Button } from "./ui.js";
import { ReturnPictureStrip } from "./return-picture-strip.js";

function edgeLabel(edge?: "cut" | "plan" | "take") {
  return edge === "cut" ? "Detected cut" : edge === "plan" ? "Plan only" : edge === "take" ? "Continuous shot" : "No internal cut";
}

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

function ReturnSpeech({ review, frame, seek }: { review: Review; frame: number; seek: (at: number) => void }) {
  const { cues, heard, differences, unavailable } = review.dialogue;
  const jump = (at: number, label: string) =>
    <Button size="sm" variant="outline" disabled={at >= (review.sourceFrames ?? 0)} onClick={() => seek(at)}>{label} · {at}</Button>;
  const active = heard.filter(word => frame >= word.frame && frame < word.endFrame);
  const count = (n: number) => n + (n === 1 ? " frame" : " frames");
  return <section aria-label="Return dialogue">
    <strong>Dialogue · source frames</strong>
    {unavailable && <p>{unavailable} Word comparison unavailable.</p>}
    {!unavailable && <p>{differences.length ? "Check the highlighted words." : heard.some(word => word.probability < .5)
      ? "Review the uncertain words in the local transcript." : heard.length
      ? "The transcript follows the approved words in order." : "No words expected or detected in the checked sound."}</p>}
    {cues.map(({ speaker, text, startFrame, endFrame, firstWordFrame, lastWordEnd, wholeReading }, i) =>
      <p key={i}>{jump(startFrame, "Cue")} {speaker} · {text} {!wholeReading && "(excerpt)"}
        {frame >= startFrame && frame < endFrame && <strong> · In cue</strong>}
        {firstWordFrame !== undefined && <> {jump(firstWordFrame, "First word")}
          {firstWordFrame !== startFrame && <> · {count(Math.abs(firstWordFrame - startFrame))} {firstWordFrame < startFrame ? "before" : "after"} cue start</>}</>}
        {lastWordEnd !== undefined && lastWordEnd > endFrame && <> · Speech runs {count(lastWordEnd - endFrame)} past the cue</>}
      </p>)}
    {heard.length > 0 && <>
      <p>Heard here · {active.map(word => word.text).join(" ") || "—"}</p>
      <details><summary>Local transcript · jump to a word</summary>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {heard.map((word, i) => <Button key={i} size="sm" variant={active.includes(word) ? "secondary" : "ghost"}
            disabled={word.frame >= (review.sourceFrames ?? 0)} onClick={() => seek(word.frame)}>
            {word.text} · {word.frame}{word.probability < .5 ? " · uncertain" : ""}
          </Button>)}
        </div>
      </details>
    </>}
    {differences.length > 0 && <ul>{differences.map(({ frame: at, text, kind }, i) =>
      <li key={i}>{jump(at, kind === "extra" ? "Extra word" : "Missing from cue")} <mark>{text}</mark></li>)}</ul>}
    <p>Speaker identity is unverified. A cue can include leading silence. The approved master stays in the mix.</p>
  </section>;
}

function ApprovedPicture({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <p>Approved picture unavailable.</p>
    : <img src={src} alt="Approved composition" style={{ width: "100%" }} onError={() => setFailed(true)} />;
}

type Playback = { onPlay?: ((video: HTMLVideoElement) => void) | undefined };

export function ReturnMonitor({ world, review, onPlay }: { world: WorldBundle | null | undefined; review: Review } & Playback) {
  const slug = world?.meta.slug;
  const video = useRef<HTMLVideoElement>(null);
  const [cursor, setCursor] = useState(review.piece.takeStart);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const watching = useRef<{ at: number; startSec: number; endSec: number } | null>(null);
  const [watchedAt, watched] = useState<number | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  // A partial final frame is still reviewable. It does not supply a whole
  // frame of coverage to the placement checks.
  const length = review.info ? Math.ceil(review.info.durationSec * review.fps - 1e-6) : 0;
  const frame = Math.min(cursor, Math.max(0, length - 1));
  const planned = topviewFrame(review.slots, frame);
  const position = useRef(frame / review.fps);
  const seek = useCallback((at: number, seconds = at / review.fps) => {
    watching.current = null;
    position.current = seconds;
    const player = video.current;
    if (player?.readyState) {
      if (!player.paused) player.pause();
      player.currentTime = seconds;
    }
    setCursor(at);
  }, [review.fps]);
  const play = useCallback((muted: boolean) => {
    const player = video.current;
    if (!player) return;
    setBlocked(false);
    player.muted = muted;
    void player.play().catch((error: unknown) => {
      if (error instanceof Error && error.name === "AbortError") return;
      watching.current = null;
      player.muted = true;
      setBlocked(true);
    });
  }, []);
  const audition = () => {
    const player = video.current;
    if (!player) return;
    if (playing) { player.pause(); return; }
    if (watching.current) return;
    if (player.ended) seek(0);
    play(false);
  };
  const watch = useCallback((at: number) => {
    if (!review.picture || !video.current?.paused || watching.current) return;
    const interval = findingWindow(at, review.picture.durationSec);
    seek(Math.floor(interval.startSec * review.fps), interval.startSec);
    watching.current = { at, ...interval };
    watched(null);
    setIncomplete(false);
    play(true);
  }, [review.picture, review.fps, seek, play]);
  const finishWatch = (player: HTMLVideoElement) => {
    const interval = watching.current;
    if (!interval || (!player.ended && player.currentTime < interval.endSec)) return;
    watching.current = null;
    if (!player.paused) player.pause();
    const ranges = player.played;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= interval.startSec + .02 && ranges.end(i) >= interval.endSec - .02) {
        watched(interval.at);
        return;
      }
    }
    setIncomplete(true);
  };
  // The diagnostics sheet stays mounted when closed. Stop the source as
  // soon as its monitor is dismissed or another candidate is selected.
  useEffect(() => {
    const player = video.current;
    return () => { player?.pause(); };
  }, [review.sourcePath, review.info?.hasVideo, failed, slug]);
  useEffect(() => {
    const player = video.current;
    if (!playing || !player?.requestVideoFrameCallback) return;
    const follow: VideoFrameRequestCallback = (_, { mediaTime }) => {
      if (player.paused) return;
      setCursor(Math.floor(mediaTime * review.fps + 1e-6));
      id = player.requestVideoFrameCallback(follow);
    };
    let id = player.requestVideoFrameCallback(follow);
    return () => player.cancelVideoFrameCallback(id);
  }, [playing, review.fps, failed]);
  if (!world || !slug || !review.sourcePath || !review.info?.hasVideo || length < 1) {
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
          aria-label="Returned picture" style={{ width: "100%" }} src={mediaUrl(slug, review.sourcePath)}
          onPlay={event => { onPlay?.(event.currentTarget); setPlaying(true); }}
          onPause={event => {
            const player = event.currentTarget;
            if (player.ended) finishWatch(player);
            watching.current = null;
            player.muted = true;
            setPlaying(false);
          }}
          onEnded={event => finishWatch(event.currentTarget)}
          onSeeking={event => {
            const interval = watching.current;
            if (interval && Math.abs(event.currentTarget.currentTime - interval.startSec) > .02) {
              watching.current = null;
              setIncomplete(true);
            }
          }}
          onTimeUpdate={event => {
            const player = event.currentTarget;
            if (!player.paused && !("requestVideoFrameCallback" in player)) setCursor(Math.floor(event.currentTarget.currentTime * review.fps));
            if (!player.seeking) finishWatch(player);
          }}
          onLoadedMetadata={event => { event.currentTarget.currentTime = position.current; }} onError={() => setFailed(true)} />}</div>
    </div>
    <label>Source frame {frame}{planned && <> · {planned.shotId} · Scene frame {planned.sceneFrame}</>}
      <input type="range" min={0} max={length - 1} step={1} value={frame} style={{ width: "100%" }}
        aria-label="Return frame at Cut speed" onChange={event => seek(event.currentTarget.valueAsNumber)} />
    </label>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {!failed && (review.info.hasAudio || playing) && <Button size="sm" onClick={audition}>{playing ? "Pause return" : "Listen to return"}</Button>}
      <Button size="sm" disabled={frame === 0} onClick={() => seek(frame - 1)}>Previous frame</Button>
      <Button size="sm" disabled={frame >= length - 1} onClick={() => seek(frame + 1)}>Next frame</Button>
      {review.slots.map(slot => <Button key={slot.clipId} size="sm" variant="outline" disabled={slot.takeStart >= length}
        onClick={() => seek(slot.takeStart)}>{slot.shotId} · {slot.takeStart}</Button>)}
      {review.cuts?.map((at, i) => <Button key={i} size="sm" variant="outline" disabled={at >= length}
        onClick={() => seek(at)}>Detected · {at}</Button>)}
    </div>
    {review.findings.length > 0 && <ul>{review.findings.map(({ frame: at, message }, i) =>
      <li key={i}><Button size="sm" variant="ghost" disabled={at >= length} onClick={() => seek(at)}>Frame {at}</Button> {message}</li>)}</ul>}
    {blocked && <p role="status">Could not play the return.</p>}
    {incomplete && <p role="status">Watch the full change without skipping before allowing an exception.</p>}
    <ReturnPictureStrip review={review} worldId={world.meta.worldId} slug={slug} seek={seek}
      watch={failed || playing ? undefined : watch} watchedAt={failed ? null : watchedAt} />
    <ReturnSpeech review={review} frame={frame} seek={seek} />
  </section>;
}

export function TopviewReturn({ production, take, shotId, world, onPlay }: { production: ProductionBundle; take: Take; shotId: string; world?: WorldBundle | null } & Playback) {
  const review = topviewReturnReview(production, take, shotId, world?.artifacts);
  if (!review) return <p>The original Topview request or shot mapping is unavailable.</p>;
  // Playback evidence expires when the measured source, approval or decisions change.
  const monitorKey = JSON.stringify([world?.meta.worldId, take.id, shotId, review.picture?.sourceHash, review.picture?.durationSec,
    review.retake?.record.requestId, review.retake?.record.digest,
    review.picture?.samples.filter(item => item.finding).map(item => [item.at, item.finding, item.records.at(-1)?.requestId])]);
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
    <ReturnMonitor key={monitorKey} world={world} review={review} onPlay={onPlay} />
    <p>Check continuity and sync against the approved animatic. These measurements do not place footage.</p>
  </section>;
}
