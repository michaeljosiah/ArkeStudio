import { useState } from "react";
import { ulid, type FrameRate, type ProductionTimeline, type SoundRide, type SoundRideShape, type TimelineClipCommand, type TimelineTrack } from "@arke-studio/contracts";
import { EffectNumberField, EffectTimeField } from "./editor-effect-fields.js";

/*
 * A track's rides and its one loudness, on the lane and in the Inspector (SPEC-038 R-84, R-89).
 *
 * A ride is the track's level over time: the film's song up through a montage, a dip under one
 * line. It belongs to the track, so it is drawn on the track's lane across the frames it covers,
 * over whatever clips are there, and edited with the track's level where a selected sound clip
 * shows its track. No design turn drew these rows; they follow the fades' typed times and the
 * level's stepper.
 */

const signed = (db: number) => `${db > 0 ? "+" : ""}${db} dB`;

/**
 * The rides across a lane: each a band the width of the frames it covers, its slopes the ramps,
 * up for a rise and hanging down for a dip, and its figure beside it. They take no pointer: a
 * clip under a ride is still the thing a press moves.
 */
export function RideMarks({ track, span }: { track: Pick<TimelineTrack, "rides">; span: number }) {
  if (!track.rides?.length) return null;
  const percent = (frames: number) => `${(frames / Math.max(span, 1)) * 100}%`;
  return <>
    {track.rides.map((ride) => (
      // Its times are where they are set, in the Inspector; the band takes no pointer, so it carries no tip a pointer could not reach.
      <span key={ride.id} className={`fy-ride${ride.db < 0 ? " fy-ride--dip" : ""}`} data-ride={ride.id} aria-hidden="true"
        style={{ left: percent(ride.startFrame), width: percent(ride.durationFrames),
          ["--ride-in" as string]: `${(ride.inFrames / ride.durationFrames) * 100}%`, ["--ride-out" as string]: `${(ride.outFrames / ride.durationFrames) * 100}%` }}>
        <b>{signed(ride.db)}</b>
      </span>
    ))}
  </>;
}

/**
 * A track's rides in the Inspector: each its level, where it starts and ends, and its two ramps,
 * as typed figures; Add puts one at the playhead to be set from there. Every edit sends the whole
 * ride, as the command takes it, and a field refuses a ramp that would not fit before it sends.
 */
export function TrackRides({ track, frameRate, playheadFrame, disabled, onCommands, resetToken }: {
  track: TimelineTrack; frameRate: FrameRate; playheadFrame: number; disabled: boolean;
  onCommands: (commands: TimelineClipCommand[], label?: string) => void;
  resetToken?: number | string;
}) {
  const rides = track.rides ?? [];
  const send = (ride: SoundRide, patch: Partial<SoundRideShape>, label: string) => onCommands([{ kind: "sound-ride", trackId: track.id, rideId: ride.id,
    ride: { startFrame: ride.startFrame, durationFrames: ride.durationFrames, db: ride.db, inFrames: ride.inFrames, outFrames: ride.outFrames, ...patch } }], label);
  const add = () => {
    // Two seconds, a few decibels up, half a second each way: a start that is quick to move to what the scene needs.
    const length = Math.max(2, Math.round(2 * frameRate)), ramp = Math.max(1, Math.min(Math.round(frameRate / 2), Math.floor(length / 2)));
    onCommands([{ kind: "sound-ride", trackId: track.id, rideId: `rd_${ulid()}`, ride: { startFrame: Math.max(0, playheadFrame), durationFrames: length, db: 3, inFrames: ramp, outFrames: ramp } }], "Add ride");
  };
  return <section className="fx-inspector" aria-label="Rides">
    <h3>Rides</h3>
    {rides.map((ride, index) => {
      const end = ride.startFrame + ride.durationFrames;
      return <div key={ride.id} className="fy-rides__ride" role="group" aria-label={`Ride ${index + 1}`}>
        <EffectNumberField label="Level" suffix="dB" value={ride.db} min={-60} max={12} step={0.5} disabled={disabled} resetToken={resetToken}
          onCommit={(db) => send(ride, { db }, db === 0 ? "Remove ride" : "Set ride level")} />
        <EffectTimeField label="From" value={ride.startFrame} frameRate={frameRate} max={end - ride.inFrames - ride.outFrames} disabled={disabled} resetToken={resetToken}
          onCommit={(from) => send(ride, { startFrame: from, durationFrames: end - from }, "Move ride")} />
        <EffectTimeField label="To" value={end} frameRate={frameRate} min={ride.startFrame + ride.inFrames + ride.outFrames} disabled={disabled} resetToken={resetToken}
          onCommit={(to) => send(ride, { durationFrames: to - ride.startFrame }, "Move ride")} />
        <EffectTimeField label="Ramp in" value={ride.inFrames} frameRate={frameRate} min={1} max={ride.durationFrames - ride.outFrames} disabled={disabled} resetToken={resetToken}
          onCommit={(inFrames) => send(ride, { inFrames }, "Set ride ramp")} />
        <EffectTimeField label="Ramp out" value={ride.outFrames} frameRate={frameRate} min={1} max={ride.durationFrames - ride.inFrames} disabled={disabled} resetToken={resetToken}
          onCommit={(outFrames) => send(ride, { outFrames }, "Set ride ramp")} />
        <button type="button" className="fy-takepick__use" aria-label={`Remove ride ${index + 1}`} disabled={disabled}
          onClick={() => onCommands([{ kind: "sound-ride", trackId: track.id, rideId: ride.id, ride: null }], "Remove ride")}>Remove</button>
      </div>;
    })}
    <button type="button" className="fy-takepick__use" disabled={disabled} onClick={add}>Add ride</button>
  </section>;
}

/** How many clips the last press of the row left as they were, read from the entry that recorded it. */
function leftAsTheyWere(timeline: ProductionTimeline | null, track: TimelineTrack): string[] {
  const last = timeline?.history.undo.at(-1);
  if (last?.kind !== "change" || !last.label.startsWith(`Set every clip on ${track.name} to `)) return [];
  return (last.notes ?? []).filter((note) => note.startsWith("Left as it was: "));
}

/**
 * Every clip on the track to one loudness (SPEC-038 R-89): one press, one command and one Undo,
 * where a scene of sixty lines was sixty. The coordinator measures each clip as the film plays it
 * and sets its gain; what it could not measure it leaves, and the row says how many.
 */
export function TrackLoudness({ track, timeline, disabled, onCommands }: {
  track: TimelineTrack; timeline: ProductionTimeline | null; disabled: boolean;
  onCommands: (commands: TimelineClipCommand[], label?: string) => void;
}) {
  const [lufs, setLufs] = useState(-20);
  const label = `Set every clip on ${track.name} to ${lufs} LUFS`, left = leftAsTheyWere(timeline, track);
  // The eighth line of a long list says how many more there were.
  const more = Number(left.at(-1)?.match(/^Left as it was: and (\d+) more/)?.[1] ?? 0), count = left.length - (more > 0 ? 1 : 0) + more;
  return <>
    <div className="fy-cutinspect__row fy-framestep">
      <span>Every clip</span>
      <strong>
        <button type="button" className="fy-trim__step" aria-label="Every clip 1 LUFS quieter" disabled={disabled || lufs <= -50} onClick={() => setLufs((value) => Math.max(-50, value - 1))}>
          −
        </button>
        <span className="fy-mono">{lufs} LUFS</span>
        <button type="button" className="fy-trim__step" aria-label="Every clip 1 LUFS louder" disabled={disabled || lufs >= -5} onClick={() => setLufs((value) => Math.min(-5, value + 1))}>
          +
        </button>
        <button type="button" className="fy-takepick__use" aria-label={label} disabled={disabled || track.clips.length === 0}
          onClick={() => onCommands([{ kind: "match-loudness", trackId: track.id, lufs }], label)}>
          Set
        </button>
      </strong>
    </div>
    {count > 0 && <p className="fy-cutinspect__note" title={left.map((note) => note.slice("Left as it was: ".length)).join("\n")}>{count} left as {count === 1 ? "it was" : "they were"}</p>}
  </>;
}
