import { useEffect, useState } from "react";
import type { ClientMessage, mutedDialogueGuides } from "@arke-studio/contracts";
import { Button } from "../../components/ui.js";
import { dismissClip, playClip, togglePlayback, usePlayback } from "../../lib/audio.js";
import { mediaUrl } from "../../lib/media.js";

type Guide = ReturnType<typeof mutedDialogueGuides>[number];
export type Excerpt = Extract<ClientMessage, { kind: "keep-guide-reading" }>["guide"];

/** The marks read from zero on the trimmed guide. Playback and the saved
 * source both use absolute seconds in the original audio file. */
export default function GuideExcerpt({ guide, slug, excerpt, choose }: {
  guide: Guide; slug: string; excerpt: Excerpt | null; choose: (excerpt: Excerpt) => void;
}) {
  const [start, setStart] = useState(""), [end, setEnd] = useState("");
  const player = usePlayback();
  const id = "guide/" + guide.clipId;
  useEffect(() => () => dismissClip(id), [id, excerpt]);
  const current = player.clip?.id === id ? player.clip.range : undefined;
  const listen = (label: string, range: Excerpt["range"] | null) => {
    const playing = current && player.status === "playing" && current.inSec === range?.inSec && current.outSec === range.outSec;
    return <Button size="sm" disabled={!range} onClick={() => {
      if (playing) togglePlayback();
      else if (range) void playClip({ id, url: mediaUrl(slug, "artifacts/" + guide.file.file, { v: guide.file.hash }),
        title: guide.label, range });
    }}>{playing ? "Pause" : "Play"} {label}</Button>;
  };
  if (excerpt) return <div className="fy-linedoor__actions">
    {listen("excerpt", excerpt.range)}
    <span>{(excerpt.range.inSec - guide.inSec).toFixed(3)}–{(excerpt.range.outSec - guide.inSec).toFixed(3)} s</span>
  </div>;
  const at = current ? player.currentTime - guide.inSec : -1;
  const duration = guide.outSec - guide.inSec;
  const range = start && end && Number(start) >= 0 && Number(end) > Number(start) && Number(end) <= duration &&
    (Number(start) > 0 || Number(end) < duration) ? { inSec: guide.inSec + Number(start), outSec: guide.inSec + Number(end) } : null;
  const mark = (label: string, value: string, set: (seconds: string) => void) =>
    <div className="fy-linedoor__actions">
      <label>{label} (s) <input type="number" min={0} max={duration} step="any" value={value}
        onChange={event => set(event.target.value)} /></label>
      <Button size="sm" variant="ghost" disabled={at < 0 || at > duration} onClick={() => set(String(Number(at.toFixed(6))))}>{label} here</Button>
    </div>;
  return <>
    <p className="fy-linedoor__note">Listen for one clean line. The clip runs from 0 to {Math.floor(duration * 1000) / 1000} seconds.
      Other voices, music and noise in that part will come with it.</p>
    <div className="fy-linedoor__actions">
      {listen("guide", { inSec: guide.inSec, outSec: guide.outSec })}
      {at >= 0 && <span>{at.toFixed(3)} s</span>}
    </div>
    {mark("Start", start, setStart)}
    {mark("End", end, setEnd)}
    <div className="fy-linedoor__actions">
      {listen("excerpt", range)}
      <Button size="sm" variant="primary" disabled={!range} onClick={() => range && choose({
        clipId: guide.clipId, revision: guide.revision, artifactId: guide.file.id, hash: guide.file.hash, range,
      })}>Use excerpt</Button>
    </div>
  </>;
}
