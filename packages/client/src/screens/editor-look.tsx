import { describeTimelineCommand, LETTERBOX_MAX, LETTERBOX_MIN, letterboxBarRows, letterboxPercent, type TimelineCommand, type TimelineLetterbox, type TimelinePictureLook } from "@arke-studio/contracts";
import { EffectNumberField } from "./editor-effect-fields.js";

/*
 * The Cut's look (SPEC-038 R-45..R-50) and its letterbox (R-72..R-75): the panel that sets them,
 * and what the Viewer wears for them.
 *
 * The Viewer's look is an approximation by design. The export grades and grains the finished
 * picture in FFmpeg; here a CSS filter and a layer of noise stand in for it, on the elements that
 * show the picture and never in the frames the shared renderer draws, which are held to fixed
 * digests and compared with the export's. The bars are no approximation: two black bands as many
 * rows of the frame tall as the export draws, over the picture and its grain and under the cue.
 */

const GRADES: ReadonlyArray<[TimelinePictureLook["grade"], string]> = [[undefined, "Off"], ["film", "Film"]];
const GRAINS: ReadonlyArray<[TimelinePictureLook["grain"], string]> = [[undefined, "Off"], ["light", "Light"], ["medium", "Medium"]];
/** What On starts from: the film's first chapter, 40 lines of 720 and 60 of 1080. */
const LETTERBOX_START: TimelineLetterbox = { height: 0.0556 };

/**
 * The film's one look and its letterbox, set with no clip selected, beside the mix: all three
 * belong to the whole film, and the panel wears the mix panel's classes because it is the same
 * kind of thing.
 */
export function LookPanel({ look, letterbox, disabled, onCommands, resetToken }: {
  look: TimelinePictureLook | undefined;
  letterbox?: TimelineLetterbox | undefined;
  disabled: boolean;
  onCommands: (commands: TimelineCommand[], label?: string) => void;
  resetToken?: number | string;
}) {
  // The whole look goes each time, and the last part turned off sends none: no record holds an empty look.
  const set = (part: TimelinePictureLook) => {
    const grade = "grade" in part ? part.grade : look?.grade, grain = "grain" in part ? part.grain : look?.grain;
    // The chip already pressed asks for the look the film has, which the coordinator would refuse as no change.
    if (grade === look?.grade && grain === look?.grain) return;
    const command: TimelineCommand = { kind: "set-picture-look", look: grade || grain ? { ...(grade ? { grade } : {}), ...(grain ? { grain } : {}) } : null };
    onCommands([command], describeTimelineCommand(command));
  };
  const bars = (next: TimelineLetterbox | null) => {
    // As with the look, the chip already pressed is the film as it is, and sends nothing.
    if (next === null ? letterbox === undefined : letterbox !== undefined && next.height === letterbox.height) return;
    const command: TimelineCommand = { kind: "set-letterbox", letterbox: next };
    onCommands([command], describeTimelineCommand(command));
  };
  return (
    <div className="fy-mixpanel" aria-label="Look">
      <div className="fy-cutinspect__eyebrow">LOOK</div>
      <div className="fy-cutinspect__rows">
        <div className="fy-cutinspect__row fy-framestep" role="group" aria-label="Grade">
          <span>Grade</span>
          <strong>
            {GRADES.map(([grade, label]) => (
              <button key={label} type="button" className="fy-takepick__use" aria-label={`Grade ${label.toLowerCase()}`} aria-pressed={look?.grade === grade} disabled={disabled} onClick={() => set({ grade })}>
                {label}
              </button>
            ))}
          </strong>
        </div>
        <div className="fy-cutinspect__row fy-framestep" role="group" aria-label="Grain">
          <span>Grain</span>
          <strong>
            {GRAINS.map(([grain, label]) => (
              <button key={label} type="button" className="fy-takepick__use" aria-label={`Grain ${label.toLowerCase()}`} aria-pressed={look?.grain === grain} disabled={disabled} onClick={() => set({ grain })}>
                {label}
              </button>
            ))}
          </strong>
        </div>
        <div className="fy-cutinspect__row fy-framestep" role="group" aria-label="Letterbox">
          <span>Letterbox</span>
          <strong>
            <button type="button" className="fy-takepick__use" aria-label="Letterbox off" aria-pressed={letterbox === undefined} disabled={disabled} onClick={() => bars(null)}>Off</button>
            <button type="button" className="fy-takepick__use" aria-label="Letterbox on" aria-pressed={letterbox !== undefined} disabled={disabled} onClick={() => { if (letterbox === undefined) bars(LETTERBOX_START); }}>On</button>
          </strong>
        </div>
      </div>
      {/* Each bar's height, in percent of the frame's: it waits for bars to size, as Even power waits for a fade. */}
      {letterbox !== undefined && <EffectNumberField label="Bar height" value={letterboxPercent(letterbox)} min={LETTERBOX_MIN * 100} max={LETTERBOX_MAX * 100} step={0.01} suffix="%"
        slider disabled={disabled} resetToken={resetToken} onCommit={value => bars({ height: Math.round(value * 100) / 10000 })} />}
    </div>
  );
}

/**
 * The letterbox over the picture: a bar at the top and the bottom of the frame, each as many rows
 * of a frame `frameHeight` high as the export draws (SPEC-038 R-73), drawn after the grain and
 * before the cue. Its box is the frame: the compositor's stage, or in a plain cut's Viewer the
 * production's shape contained in the box, where its pictures are contained.
 */
export function LetterboxBars({ letterbox, frameHeight }: { letterbox: TimelineLetterbox | null | undefined; frameHeight: number }) {
  if (!letterbox) return null;
  const height = `${Number((letterboxBarRows(letterbox, frameHeight) / frameHeight * 100).toFixed(4))}%`;
  return <span className="fy-letterbox" aria-hidden="true">
    <span className="fy-letterbox__bar fy-letterbox__bar--top" style={{ height }} />
    <span className="fy-letterbox__bar fy-letterbox__bar--bottom" style={{ height }} />
  </span>;
}

/** What a picture element wears under a grade. Only the picture: the cue and the controls over it keep their colour. */
export const lookPictureClass = (look: TimelinePictureLook | null | undefined): string | false => look?.grade === "film" && "fy-cutlook-film";

/** The grain, drawn after the picture and before whatever sits on it, so it lies over one and under the other. */
export function LookGrain({ look }: { look: TimelinePictureLook | null | undefined }) {
  return look?.grain ? <span className={`fy-cutlook-grain fy-cutlook-grain--${look.grain}`} aria-hidden="true" /> : null;
}
