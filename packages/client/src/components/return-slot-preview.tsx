import { memo } from "react";
import { returnCueSlip, returnDialogueAudition, type ReturnWindow, type topviewReturnReview } from "@arke-studio/contracts";
import { Button } from "./ui.js";

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;
export type SlotPreview = { clipId: string; start: number; origin: "Suggested" | "Manual" | "First word" };
function frames(n: number) {
  return n + (n === 1 ? " frame" : " frames");
}

/** Only preview intervals. The separate apply action owns the edit. */
export const ReturnSlotPreview = memo(function ReturnSlotPreview({ shotName, review, preview, compare, play, playing, slotButtons }: {
  shotName: (id: string) => string;
  review: Review; preview: SlotPreview | null; compare: (value: SlotPreview | null, last?: boolean) => void;
  play: () => void; playing: boolean;
  slotButtons?: Map<string, HTMLButtonElement>;
}) {
  const { mapping, dialogue } = review;
  if (!mapping) return <p>Slot preview needs a current approved scene and measured return.</p>;
  if (mapping.reason) return <p>Slot preview unavailable. {mapping.reason}</p>;
  const render = (slot: ReturnWindow) => {
    const { clipId, shotId, sceneStart, duration, sourceIn, sourceEnd, suggestedIn, missing } = slot;
    const active = preview?.clipId === clipId ? preview : null;
    const start = active?.start ?? suggestedIn;
    const cue = review.info?.hasAudio ? returnCueSlip(slot, dialogue) : null;
    const heading = shotName(shotId) + " · scene frames " + sceneStart + "–" + (sceneStart + duration - 1);
    return <div key={clipId} role="group" aria-label={heading} style={{ marginBlock: 8 }}>
      <strong>{heading}</strong>
      <p>Measured picture · {frames(Math.max(0, sourceEnd - sourceIn))} available · {frames(duration)} needed</p>
      {start === null ? <p>Short by {frames(missing)}. Keep the drawing or previous picture.</p> : <>
        <p>{active?.origin ?? "Suggested"} source frames {start}–{start + duration - 1}
          {" · "}{frames(start - sourceIn)} spare before · {frames(sourceEnd - start - duration)} after</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          <Button size="sm" variant="outline" ref={button => {
            if (button) slotButtons?.set(clipId, button);
            else slotButtons?.delete(clipId);
          }} onClick={() => compare({ clipId, start, origin: active?.origin ?? "Suggested" })}>
            {active ? "Show first frame" : "Preview slot"}
          </Button>
          {active && <>
            <Button size="sm" variant="outline" onClick={() => compare(active, true)}>Show last frame</Button>
            <Button size="sm" disabled={playing} onClick={play}>Play slot muted</Button>
            <Button size="sm" variant="ghost" onClick={() => compare(null)}>Restore plan</Button>
          </>}
        </div>
        {active && sourceEnd - sourceIn > duration && <>
          <label>Source in frame
            <input type="range" min={sourceIn} max={sourceEnd - duration} step={1} value={start}
              style={{ width: "100%" }} onChange={event => compare({ clipId, start: event.currentTarget.valueAsNumber, origin: "Manual" })} />
          </label>
          <Button size="sm" disabled={start <= sourceIn} onClick={() => compare({ clipId, start: start - 1, origin: "Manual" })}>Use earlier frame</Button>{" "}
          <Button size="sm" disabled={start + duration >= sourceEnd} onClick={() => compare({ clipId, start: start + 1, origin: "Manual" })}>Use later frame</Button>
        </>}
      </>}
      {cue?.kind === "fits" && (cue.shift !== 0 || returnDialogueAudition(review, { clipId, start: cue.start })) && <p>
        <Button size="sm" variant="outline" onClick={() => compare({ clipId, start: cue.start, origin: "First word" })}>
          {cue.measured ? "Compare first word with master" : "Compare first word at cue"}
        </Button>
        {" "}Try source frame {cue.start}.{!cue.measured && " The guide can include leading silence."}
      </p>}
      {cue?.kind === "short" && <p>Aligning the first word would need
        {cue.before > 0 && " " + frames(cue.before) + " more before"}
        {cue.before > 0 && cue.after > 0 && " and"}
        {cue.after > 0 && " " + frames(cue.after) + " more after"} the available picture.</p>}
      {cue?.kind === "different" && <p>The lines need different offsets. One slip cannot align them all.</p>}
      {cue?.kind === "split" && <p>Aligning the first word would cut through speech.</p>}
    </div>;
  };
  return <section aria-label="Slot preview">
    <strong>Slot preview</strong>
    <p>Compare one shot at normal speed. Preview leaves the Cut unchanged.</p>
    {mapping.windows.map(render)}
  </section>;
});
