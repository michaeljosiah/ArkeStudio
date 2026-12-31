import { useMemo, useState } from "react";
import { Link } from "react-router";
import { drawingRehearsal, type AnimaticRange, type ArtifactSidecar, type ProductionBundle, type TimelineClipCommand } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";

export default function DrawingRehearsal({ production, range, slots, artifacts, worldId, disabled, onCommands, urlFor }: {
  production: ProductionBundle; range: AnimaticRange; slots: AnimaticRange["slots"]; artifacts: readonly ArtifactSidecar[];
  worldId: string; disabled: boolean; onCommands: (commands: TimelineClipCommand[], label: string) => void;
  urlFor: (path: string) => string | null;
}) {
  const [review, setReview] = useState<string | null>(null);
  const plans = useMemo(() => slots.map(slot => ({ slot, plan: drawingRehearsal(production, artifacts, range, slot.clipId) })),
    [production, artifacts, range, slots]);
  const ready = plans.flatMap(({ slot, plan }) => plan?.command ? [{ slot, command: plan.command, drawing: plan.drawing }] : []);
  const first = ready[0];
  const blocked = plans.find(item => item.plan?.reason);
  const repair = blocked ? <p>Shot {blocked.slot.number} · {blocked.plan?.reason}{" "}
    <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${range.sceneId}/shots/${blocked.slot.shotId}`}>
      Open shot {blocked.slot.number}</Link></p> : null;
  if (!first) return repair;
  const many = ready.length > 1;
  const digest = ready.map(item => item.command.setAside.digest).join("/");
  if (review !== digest) return <>{repair}
    <Button size="sm" disabled={disabled} onClick={() => setReview(digest)}>
      {many ? "Review drawings for " + ready.length + " shots" : "Review drawing for shot " + first.slot.number}
    </Button>
  </>;
  return <div role="group" aria-label={many ? "Review drawings" : "Review drawing"}>
    {ready.map(({ slot, drawing }) => {
      const src = urlFor(drawing);
      return <div key={slot.clipId}>
        {src && <img src={src} alt={"Drawing for shot " + slot.number} style={{ maxWidth: "100%", maxHeight: 140 }} />}
        <p>Shot {slot.number} · Cut frames {slot.startFrame}–{slot.endFrame - 1}</p>
      </div>;
    })}
    {ready.length < slots.length && <p>Only the shots shown here will change.</p>}
    <p>{many ? "The muted takes stay in Takes. Undo restores all their trims and selections." :
      "The muted take stays in Takes. Undo restores the take and its trim."} Timing and sound stay in place.
      Review the scene again before a new Take Score.</p>
    <div className="fy-animatic-choice">
      <Button size="sm" disabled={disabled} onClick={() => onCommands(ready.map(item => item.command),
        many ? "Rehearse " + ready.length + " shots with drawings" : "Rehearse shot " + first.slot.number + " with its drawing")}>
        {many ? "Rehearse with " + ready.length + " drawings" : "Rehearse with drawing"}</Button>
      <Button size="sm" variant="secondary" onClick={() => setReview(null)}>Cancel</Button>
    </div>
  </div>;
}
