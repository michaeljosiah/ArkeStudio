import { memo, useState } from "react";
import { pictureExclusions, RETURN_STRIP_COLUMNS, type topviewReturnReview, type ReturnPictureFinding } from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { useConnection } from "../lib/store.js";
import { TakeRequestPanel } from "../screens/editor-take-request.js";
import { Button } from "./ui.js";

const label: Record<ReturnPictureFinding, string> = {
  flash: "Possible flash", flare: "Possible flare", change: "Abrupt picture change",
};

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

export const ReturnPictureStrip = memo(function ReturnPictureStrip({ review, slug, worldId, seek }: {
  review: Review; slug: string; worldId: string; seek: (frame: number, seconds: number) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [preparing, prepare] = useState(false);
  const connected = useConnection() === "open";
  const { picture, retake } = review;
  if (!picture) return <p>Continuity strip unavailable. People and light changes are unchecked.</p>;
  const { samples, width, height } = picture;
  const findings = samples.filter(sample => sample.finding);
  const exclusions = pictureExclusions(samples);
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
      <p>Review these changes before using the footage.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {findings.map(item => <Button key={item.index} size="sm" variant="outline" onClick={() => seek(item.frame, item.at)}>
          {label[item.finding!]} · frame {item.frame}
        </Button>)}
      </div>
      {isRemoteSession() ? <p>Open Studio on the host to prepare a retake.</p> : retake ? <>
        <Button size="sm" aria-expanded={preparing} onClick={() => prepare(!preparing)}>
          {preparing ? "Close retake" : "Prepare retake"}
        </Button>
        {preparing && <div className="fy-taketiming">
          <p>Retake exclusions</p>
          <ul>{exclusions.map(text => <li key={text}>{text}</li>)}</ul>
          <p>Build a new Take Score for the same shots. Generation requires a fresh price and approval.</p>
          <TakeRequestPanel key={retake.sourceId} retake={retake} record={retake.record} worldId={worldId}
            clipIds={review.slots.map(slot => slot.clipId)} urlFor={path => mediaUrl(slug, path)} disabled={!connected} />
        </div>}
      </> : <p>Review the current scene approval before preparing a retake.</p>}
    </> : <p>No sudden light or picture changes flagged.</p>}
  </section>;
});
