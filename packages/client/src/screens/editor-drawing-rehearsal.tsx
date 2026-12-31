import { useMemo, useState } from "react";
import { Link } from "react-router";
import { drawingRehearsal, type AnimaticRange, type ArtifactSidecar, type ProductionBundle, type TimelineClipCommand } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";

export default function DrawingRehearsal({ production, range, slot, artifacts, worldId, disabled, onCommands, urlFor }: {
  production: ProductionBundle; range: AnimaticRange; slot: AnimaticRange["slots"][number]; artifacts: readonly ArtifactSidecar[];
  worldId: string; disabled: boolean; onCommands: (commands: TimelineClipCommand[], label: string) => void;
  urlFor: (path: string) => string | null;
}) {
  const [review, setReview] = useState<string | null>(null);
  const plan = useMemo(() => drawingRehearsal(production, artifacts, range, slot.clipId), [production, artifacts, range, slot.clipId]);
  if (!plan) return null;
  if (!plan.command) return <p>{plan.reason} <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${range.sceneId}/shots/${slot.shotId}`}>
    Open shot {slot.number}</Link></p>;
  const { command } = plan;
  const digest = command.setAside.digest;
  if (review !== digest) return <Button size="sm" disabled={disabled} onClick={() => setReview(digest)}>
    Review drawing for shot {slot.number}</Button>;
  const src = urlFor(plan.drawing);
  return <div role="group" aria-label="Review drawing">
    {src && <img src={src} alt={"Drawing for shot " + slot.number} style={{ maxWidth: "100%", maxHeight: 140 }} />}
    <p>Use this drawing for shot {slot.number} on Cut frames {slot.startFrame}–{slot.endFrame - 1}?
      The muted take stays in Takes. Timing and sound stay in place. Undo restores the take and its trim.
      Review the scene again before a new Take Score.</p>
    <div className="fy-animatic-choice">
      <Button size="sm" disabled={disabled} onClick={() => onCommands([command], "Rehearse shot " + slot.number + " with its drawing")}>
        Rehearse with drawing</Button>
      <Button size="sm" variant="secondary" onClick={() => setReview(null)}>Cancel</Button>
    </div>
  </div>;
}
