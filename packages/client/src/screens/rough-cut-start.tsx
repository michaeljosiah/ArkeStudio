import { basePictureTrack, deriveCut, seedStoryPictureTimeline, type ProductionBundle, type TimelineCommand } from "@arke-studio/contracts";
import { useMemo, useState } from "react";
import { Button } from "../components/ui.js";
import { seconds } from "../lib/format.js";

/** Keep each chosen take and its trim fixed from preview through approval. */
export function roughCutPlacements(production: ProductionBundle) {
  const story = deriveCut(production);
  const track = basePictureTrack(seedStoryPictureTimeline(production))!;
  const entries = new Map(story.entries.map((entry) => [entry.shot.id, entry]));
  return track.clips.flatMap((clip) => {
    if (clip.source.kind !== "shot") return [];
    const entry = entries.get(clip.source.shotId)!;
    const offsetSec = production.selections[entry.shot.id]?.trimInSec ?? 0;
    const command: TimelineCommand | null = entry.media && entry.takeId ? {
      kind: "place", trackId: track.id, clip: { ...clip, source: {
        kind: "take", takeId: entry.takeId, label: clip.source.label, offsetSec,
      } },
    } : null;
    return [{ shot: entry.shot, sceneNumber: entry.sceneNumber, durationSec: entry.durationSec, command }];
  });
}

export function RoughCutStart({ production, disabled, error, onApprove, onImport, onOpen }: {
  production: ProductionBundle;
  disabled: boolean;
  error: string | null;
  onApprove: (commands: TimelineCommand[]) => void;
  onImport?: () => void;
  onOpen: () => void;
}) {
  const rows = useMemo(() => roughCutPlacements(production), [production]);
  const commands = rows.flatMap((row) => row.command ? [row.command] : []);
  const signature = JSON.stringify(commands);
  const [review, setReview] = useState<string | null>(null);
  const reviewing = review === signature;
  const gaps = rows.length - commands.length;
  // A human timeline batch accepts up to 50 commands. Show its exact extent before approval.
  const firstBatch = commands.slice(0, 50);
  return <section className="fy-prodmain" data-screen="cut" aria-label="Start a rough cut">
    <h1 className="fy-h1">Start your cut</h1>
    <p>{commands.length} selected {commands.length === 1 ? "take" : "takes"} · {gaps} {gaps === 1 ? "shot needs" : "shots need"} footage</p>
    {review !== null && !reviewing && <p role="status">The selections or timings changed. Prepare the rough cut again.</p>}
    {error && <p role="alert">{error}</p>}
    {reviewing ? <>
      <h2>Proposed placements</h2>
      <p>Selected takes keep their story positions. Missing shots leave gaps between clips.</p>
      {commands.length > firstBatch.length && <p>Approve the first {firstBatch.length} placements here. The remaining {commands.length - firstBatch.length} stay available in the editor.</p>}
      <ol>{rows.map(({ shot, sceneNumber, durationSec, command }) =>
        <li key={shot.id}>Scene {sceneNumber} · Shot {shot.number} · {shot.title} · {seconds(durationSec)} · {command === null ? "Gap" : firstBatch.includes(command) ? "Place selected take" : "Later"}</li>)}</ol>
      <Button variant="primary" disabled={disabled} onClick={() => onApprove(firstBatch)}>Approve {firstBatch.length === 1 ? "placement" : "placements"}</Button>{" "}
      <Button onClick={() => setReview(null)}>Dismiss</Button>
    </> : commands.length > 0 && <Button variant="primary" onClick={() => setReview(signature)}>Prepare rough cut</Button>}
    <p>{onImport && <><Button disabled={disabled} onClick={onImport}>Import footage</Button>{" "}</>}
      <Button onClick={onOpen}>Open full editor</Button></p>
  </section>;
}
