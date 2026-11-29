import { describeTimelineCommand, PICTURE_REFRAME_MAX, type PictureReframe, type TimelineClip, type TimelineCommand } from "@arke-studio/contracts";
import { EffectNumberField } from "./editor-effect-fields.js";

/** Where an enlargement is held from before a person moves it: the middle of the picture. */
const CENTRED = { x: 0.5, y: 0.5 };
const hundredths = (value: number) => Math.round(value * 100) / 100;

/**
 * A picture clip's reframe and mirror (SPEC-038 R-71): how much closer, where it is held from,
 * and whether it is turned over. The anchor waits for a size, as a move's amount waits for a move.
 * Drawn for a still or a video on a Picture track; a title has neither.
 */
export function PictureReframeInspector({ clip, disabled, onCommands, resetToken }: {
  clip: TimelineClip; disabled: boolean; onCommands: (commands: TimelineCommand[], label?: string) => void; resetToken?: number | string;
}) {
  const reframe = clip.reframe;
  const send = (command: TimelineCommand) => onCommands([command], describeTimelineCommand(command));
  // The record keeps hundredths; a figure that rounds to the window the clip has sends nothing the coordinator would refuse as no change.
  const frame = (next: PictureReframe) => {
    const zoom = hundredths(next.zoom), x = hundredths(next.x), y = hundredths(next.y);
    if (zoom <= 1 ? reframe === undefined : reframe !== undefined && zoom === reframe.zoom && x === reframe.x && y === reframe.y) return;
    send({ kind: "set-clip-reframe", clipId: clip.id, reframe: zoom <= 1 ? null : { zoom, x, y } });
  };
  return <section className="fx-inspector picture-reframe" aria-label="Reframe">
    <h3>Reframe</h3>
    <EffectNumberField label="Size" value={reframe?.zoom ?? 1} min={1} max={PICTURE_REFRAME_MAX} step={0.01} suffix="x" slider disabled={disabled} resetToken={resetToken}
      onCommit={zoom => frame({ ...(reframe ?? CENTRED), zoom })} />
    {reframe && <EffectNumberField label="Across" value={Math.round(reframe.x * 100)} min={0} max={100} step={1} suffix="%" slider disabled={disabled} resetToken={resetToken}
      onCommit={across => frame({ ...reframe, x: across / 100 })} />}
    {reframe && <EffectNumberField label="Down" value={Math.round(reframe.y * 100)} min={0} max={100} step={1} suffix="%" slider disabled={disabled} resetToken={resetToken}
      onCommit={down => frame({ ...reframe, y: down / 100 })} />}
    <div className="fy-cutinspect__row">
      <span>Mirror</span>
      <strong>
        <button type="button" className="fy-takepick__use" aria-label="Mirror" aria-pressed={clip.mirror === true} disabled={disabled}
          onClick={() => send({ kind: "set-clip-mirror", clipId: clip.id, mirror: clip.mirror !== true })}>
          {clip.mirror ? "On" : "Off"}
        </button>
      </strong>
    </div>
  </section>;
}
