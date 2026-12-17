import {
  clipLoopProblem, soundAnchorProblem,
  type ArtifactSidecar, type ProductionTimeline, type TimelineClip, type TimelineClipCommand, type TimelineTrack,
} from "@arke-studio/contracts";

/*
 * A sound clip's Loop and Anchor rows (design turn 296; SPEC-038 R-102, SPEC-043 R-23). Both sit with
 * Gate and Tame, and read as they do: a word, and a press that turns it on or off.
 */

/** A clip as a row names it: its source's own label, as the lanes show it. */
const clipLabel = (clip: TimelineClip): string => clip.source.label;

/** The picture a sound would follow: the clip under its first frame, on the lowest Picture track that has one there. */
export function pictureUnder(timeline: Pick<ProductionTimeline, "tracks">, frame: number): TimelineClip | null {
  for (const track of [...timeline.tracks].filter(row => row.kind === "picture").sort((a, b) => a.order - b.order)) {
    const clip = track.clips.find(row => row.startFrame <= frame && frame < row.startFrame + row.durationFrames);
    if (clip !== undefined) return clip;
  }
  return null;
}

/** Loop: a placed sound file plays round again for as long as it is drawn (SPEC-038 R-102). */
export function ClipLoop({ clip, track, artifacts, disabled, onCommands }: {
  clip: TimelineClip; track: TimelineTrack; artifacts: readonly ArtifactSidecar[]; disabled: boolean;
  onCommands: (commands: TimelineClipCommand[], label?: string) => void;
}) {
  // Only a sound file loops; a take's sound is cut for its shot, and the row is not offered for it (R-103).
  if (clip.source.kind !== "artifact") return null;
  const looped = clip.loop === true;
  const artifactId = clip.source.artifactId;
  const measured = (artifacts.find(artifact => artifact.id === artifactId)?.mediaInfo?.durationSec ?? 0) > 0;
  // A gated or tamed sound, or one never measured, cannot come round: the press is off, and its tip says why.
  const problem = looped ? null : clipLoopProblem(track.kind, clip) ?? (measured ? null : "This sound's length is not measured");
  return <div className="fy-cutinspect__row">
    <span>Loop</span>
    <strong>
      <button type="button" className="fy-takepick__use" aria-label={looped ? "Stop looping" : "Loop sound"} aria-pressed={looped} disabled={disabled || problem !== null}
        title={problem ?? undefined} onClick={() => onCommands([{ kind: "set-clip-loop", clipId: clip.id, loop: !looped }], looped ? "Stop looping" : "Loop sound")}>
        {looped ? "On" : "Off"}
      </button>
    </strong>
  </div>;
}

/** Anchor: the sound goes where its picture's frame goes (SPEC-043 R-23); the row names the picture it follows. */
export function ClipAnchor({ clip, track, timeline, disabled, onCommands }: {
  clip: TimelineClip; track: TimelineTrack; timeline: Pick<ProductionTimeline, "tracks">; disabled: boolean;
  onCommands: (commands: TimelineClipCommand[], label?: string) => void;
}) {
  // A reviewed performance keeps its own timing; the row is not offered for it (R-23).
  if (soundAnchorProblem(track.kind, clip) !== null) return null;
  const held = clip.anchor === undefined ? null : timeline.tracks.flatMap(row => row.clips).find(row => row.id === clip.anchor!.clipId) ?? null;
  const under = held === null ? pictureUnder(timeline, clip.startFrame) : null;
  return <div className="fy-cutinspect__row">
    <span>Anchor</span>
    <strong>
      {held !== null && <span className="fy-soundfollow__picture">{clipLabel(held)}</span>}
      {held !== null
        ? <button type="button" className="fy-takepick__use" aria-label={`Free from ${clipLabel(held)}`} aria-pressed disabled={disabled}
            onClick={() => onCommands([{ kind: "anchor-sound", clipId: clip.id, to: null }], "Free sound from its picture")}>Free</button>
        : <button type="button" className="fy-takepick__use" aria-label={under === null ? "No picture under this sound" : `Anchor to ${clipLabel(under)}`} aria-pressed={false}
            disabled={disabled || under === null} title={under === null ? "No picture under this sound" : undefined}
            onClick={() => under !== null && onCommands([{ kind: "anchor-sound", clipId: clip.id, to: under.id }], "Anchor sound to its picture")}>Anchor</button>}
    </strong>
  </div>;
}
