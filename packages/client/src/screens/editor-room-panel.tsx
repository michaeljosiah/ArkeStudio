import { useState } from "react";
import { roomFrames, trackEndFrame, ulid, type ArtifactSidecar, type FrameRate, type ProductionTimeline, type TimelineClipCommand, type TimelineClipId,
  type TimelineTrackId } from "@arke-studio/contracts";
import { EffectTimeField } from "./editor-effect-fields.js";

const LAID = "Lay a room", LAID_TAMED = "Lay a tamed room";

/**
 * What the room last laid from here said of its beds, read from the entry that recorded it, as the
 * track's loudness row reads what it left (SPEC-038 R-92): a room that will still repeat says the
 * bed it needs and the bed it has unheard, so the place's sound can be made longer.
 */
function laidSaid(timeline: ProductionTimeline): readonly string[] {
  const last = timeline.history.undo.at(-1);
  return last?.kind === "change" && (last.label === LAID || last.label === LAID_TAMED) ? last.notes ?? [] : [];
}

/**
 * A room laid from the Inspector (SPEC-038 R-88).
 *
 * `lay-room` laid beds well, and only Arke could call it: a person who wanted a room under a scene
 * asked for one in words. Here it is the same command, asked for with the beds the Library holds,
 * a stretch of the film, a loudness, one layer or two, and whether the room tames its own events.
 * The coordinator measures every bed before anything is laid, as it does for Arke, so what lands
 * is the room the command would lay from either side. It sits with the mix, with nothing selected:
 * a room belongs to a stretch of the film, not to a clip. No design turn drew it; it follows the
 * mix panel's rows and the fades' typed times.
 */
export function LayRoomPanel({ timeline, artifacts, frameRate, playheadFrame, disabled, nameOf, onCommands, mintClipId }: {
  timeline: ProductionTimeline; artifacts: readonly ArtifactSidecar[]; frameRate: FrameRate; playheadFrame: number; disabled: boolean;
  nameOf: (artifact: ArtifactSidecar) => string;
  onCommands: (commands: TimelineClipCommand[], label?: string) => void;
  mintClipId: () => TimelineClipId;
}) {
  // The beds a person has put in the Library, in its order: what they chose to cut with.
  const beds = timeline.library.flatMap((item) => {
    if (item.kind !== "artifact") return [];
    const artifact = artifacts.find((candidate) => candidate.id === item.artifactId);
    return artifact?.kind === "audio" ? [artifact] : [];
  });
  const filmEnd = Math.max(0, ...timeline.tracks.map((track) => trackEndFrame(track)));
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [from, setFrom] = useState(() => Math.min(Math.max(0, playheadFrame), filmEnd));
  const [to, setTo] = useState(filmEnd);
  const [lufs, setLufs] = useState(-33);
  const [layers, setLayers] = useState<1 | 2>(1);
  const [tame, setTame] = useState(true);
  const { least } = roomFrames(frameRate), length = to - from, picked = beds.filter((bed) => chosen.includes(bed.id));
  const lay = () => {
    // The room tracks already there that are free over this stretch, in their order, so the next scene's room goes on the
    // same tracks as the last; new ones where there are not enough. A track the room cannot use is refused by the command.
    const free = [...timeline.tracks].sort((a, b) => a.order - b.order)
      .filter((track) => track.kind === "ambience" && track.ducks === false && !track.clips.some((clip) => clip.startFrame < to && clip.startFrame + clip.durationFrames > from));
    const trackIds = Array.from({ length: layers * 2 }, (_, index) => free[index]?.id ?? (`tr_${ulid()}` as TimelineTrackId));
    onCommands([{ kind: "lay-room", clipId: mintClipId(), trackIds: trackIds as [TimelineTrackId, TimelineTrackId] | [TimelineTrackId, TimelineTrackId, TimelineTrackId, TimelineTrackId],
      sources: picked.map((bed) => ({ artifactId: bed.id, label: nameOf(bed).slice(0, 200) || bed.file })), startFrame: from, durationFrames: length, lufs,
      ...(tame ? { tame: true as const } : {}) }], tame ? LAID_TAMED : LAID);
  };
  return (
    <section className="fy-mixpanel" aria-label="Room">
      <div className="fy-cutinspect__eyebrow">ROOM</div>
      {beds.length === 0 ? <p className="fy-cutinspect__note">No sound in the Library</p> : <>
        <div className="fy-cutinspect__rows" role="group" aria-label="Beds">
          {beds.map((bed) => {
            const on = chosen.includes(bed.id), seconds = bed.mediaInfo?.durationSec;
            return <div key={bed.id} className="fy-cutinspect__row">
              <span className="fy-mixpanel__bed" title={nameOf(bed)}>{nameOf(bed)}{seconds !== undefined ? ` · ${seconds.toFixed(1)}s` : ""}</span>
              <strong>
                <button type="button" className="fy-takepick__use" aria-pressed={on} aria-label={`${on ? "Leave out" : "Use"} ${nameOf(bed)}`} disabled={disabled}
                  onClick={() => setChosen((current) => on ? current.filter((id) => id !== bed.id) : [...current, bed.id])}>
                  {on ? "In" : "Out"}
                </button>
              </strong>
            </div>;
          })}
        </div>
        <EffectTimeField label="From" value={from} frameRate={frameRate} max={Math.max(0, to - least)} disabled={disabled} onCommit={setFrom} />
        <EffectTimeField label="To" value={to} frameRate={frameRate} min={from + least} disabled={disabled} onCommit={setTo} />
        <div className="fy-cutinspect__rows">
          <div className="fy-cutinspect__row fy-framestep">
            <span>Loudness</span>
            <strong>
              <button type="button" className="fy-trim__step" aria-label="Room 1 LUFS quieter" disabled={disabled || lufs <= -50} onClick={() => setLufs((value) => Math.max(-50, value - 1))}>
                −
              </button>
              <span className="fy-mono">{lufs} LUFS</span>
              <button type="button" className="fy-trim__step" aria-label="Room 1 LUFS louder" disabled={disabled || lufs >= -5} onClick={() => setLufs((value) => Math.min(-5, value + 1))}>
                +
              </button>
            </strong>
          </div>
          <div className="fy-cutinspect__row">
            <span>Layers</span>
            <strong>
              {([1, 2] as const).map((count) => (
                <button key={count} type="button" className="fy-takepick__use" aria-pressed={layers === count} aria-label={`${count === 1 ? "One layer" : "Two layers"}`} disabled={disabled}
                  onClick={() => setLayers(count)}>{count === 1 ? "One" : "Two"}</button>
              ))}
            </strong>
          </div>
          <div className="fy-cutinspect__row">
            <span>Tame</span>
            <strong>
              <button type="button" className="fy-takepick__use" aria-pressed={tame} aria-label={tame ? "Room tames its events" : "Room keeps its events"} disabled={disabled}
                onClick={() => setTame((value) => !value)}>{tame ? "On" : "Off"}</button>
            </strong>
          </div>
        </div>
        <button type="button" className="fy-takepick__use" disabled={disabled || picked.length === 0 || length < least} onClick={lay}>Lay room</button>
        {laidSaid(timeline).map((note) => <p key={note} className="fy-cutinspect__note">{note}</p>)}
      </>}
    </section>
  );
}
