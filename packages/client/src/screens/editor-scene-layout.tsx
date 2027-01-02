import { useMemo, useState } from "react";
import {
  applyTimelineCommands, assembleSceneCommands, assembleSceneWithReads, orderedShots, sceneAssemblyDigest, storyShotFrames,
  type ArtifactSidecar, type ProductionBundle, type ProductionTimeline, type TimelineClip,
} from "@arke-studio/contracts";
import { EditorDialog } from "../components/editor-dialog.js";
import { Button } from "../components/ui.js";
import { useStoreSelector } from "../lib/store.js";

/** Use the actual Undo entry. A ripple also reaches clips on other tracks
 * and can remove a hand-placed recording that never belonged to a shot. */
function preview(production: ProductionBundle, timeline: ProductionTimeline, sceneId: string, artifacts: readonly ArtifactSidecar[], again: boolean) {
  try {
    const assembly = again ? assembleSceneCommands({ production, timeline, sceneId, artifacts, again })
      : assembleSceneWithReads({ production, timeline, sceneId, artifacts });
    if ("refused" in assembly) return { refused: assembly.refused };
    const next = applyTimelineCommands(timeline, assembly.commands);
    const entry = next.history.undo.at(-1);
    if (entry?.kind !== "change") return { refused: "There are no layout changes to review." };
    const scene = production.scenes.find(item => item.id === sceneId);
    const planned = new Map(!again && scene ? orderedShots(scene).map(shot =>
      [shot.id, storyShotFrames(shot.durationSec, timeline.frameRate)] as const) : []);
    return { entry, planned, digest: sceneAssemblyDigest(production, timeline, sceneId, assembly),
      tracks: new Map([...timeline.tracks, ...next.tracks].map(track =>
        [track.id, track.temporary ? `${track.name} · temporary` : track.name])) };
  } catch (error) {
    if (error instanceof Error && error.message === "the command changes nothing") return { refused: "The shots are already in position." };
    return { refused: error instanceof Error ? error.message : "Check this scene on the Cut." };
  }
}

function clipLine(clip: TimelineClip, names: ReadonlyMap<string, string>, planned?: ReadonlyMap<string, number>) {
  const { source } = clip;
  const [id, ...words] = source.label.split(" · ");
  const title = source.kind === "shot" ? "Shot " + source.shotNumber + (source.label.startsWith("blk_") ? "" : " · " + source.label)
    : source.kind === "performance" && words.length && names.has(id!) ? [names.get(id!), ...words].join(" · ") : source.label;
  const hold = source.kind === "shot" && planned?.get(source.shotId);
  const extra = hold ? clip.durationFrames - hold : 0;
  return [
    title, `frames ${clip.startFrame}–${clip.startFrame + clip.durationFrames - 1}`,
    extra > 0 && `hold ${extra} extra frame${extra === 1 ? "" : "s"} for dialogue`,
    clip.sourceInFrames && `from source frame ${clip.sourceInFrames}`,
    source.kind === "shot" && source.animaticBlockoutId && "Stage blockout",
    clip.gainDb !== undefined && `${clip.gainDb} dB`, clip.audio === "mute" && "muted",
    clip.speed && `${clip.speed}×`, clip.reverse && "reversed", clip.loop && "loop",
    clip.fade && "picture fade", clip.soundFade && "audio fade", clip.anchor && "anchored",
    clip.soundGate && "gated", clip.soundTame && "tamed", clip.role,
    clip.motion && "motion", clip.visual && "appearance", clip.reframe && "reframed", clip.mirror && "mirrored",
  ].filter(Boolean).join(" · ");
}

export function SceneLayoutReview({ production, timeline, sceneId, artifacts, again, disabled, onApply, onClose, addReadings, onReadings }: {
  addReadings: boolean;
  onReadings: () => void;
  production: ProductionBundle;
  timeline: ProductionTimeline;
  sceneId: string;
  artifacts: readonly ArtifactSidecar[];
  again: boolean;
  disabled: boolean;
  onApply: (digest: string) => void;
  onClose: () => void;
}) {
  const proposal = useMemo(() => preview(production, timeline, sceneId, artifacts, again), [production, timeline, sceneId, artifacts, again]);
  const sheets = useStoreSelector(store => store.state?.world?.sheets);
  const names = new Map(sheets?.map(sheet => [sheet.id, sheet.name]));
  const [opened] = useState(proposal.digest);
  const { entry, tracks } = proposal;
  const current = entry && proposal.digest === opened;
  const verb = (before: unknown, after: unknown) => !before ? "Add" : !after ? "Remove" : "Change";
  const scene = production.scenes.find(item => item.id === sceneId);
  return <EditorDialog open title="Review scene layout" subtitle={scene ? `Scene ${scene.number} · ${scene.title}` : ""}
    width={560} onClose={onClose}>
    {current ? <div className="fy-scene-layout" tabIndex={0} role="region" aria-label="Changes on the Cut">
        <p>{again ? "Lay out the shots in script order." : addReadings ?
          "Keep the current shot timings. Add the selected readings to Dialogue and mute the sound on those picture clips." :
          "Start the first recording with its shot. On a shared shot, play the selected readings in screenplay order with no added pause. Mute the take and hold the picture for the full recordings."} Check what happens to the other tracks and later scenes. Undo restores the previous layout in one step.</p>
        {entry.clips.map(({ trackId, before, after }) => <p key={(before ?? after)!.id}>
          <strong>{verb(before, after)} · {tracks.get(trackId)}</strong>
          {before && <span>Before · {clipLine(before, names)}</span>}
          {after && <span>After · {clipLine(after, names, before ? undefined : proposal.planned)}</span>}
        </p>)}
        {entry.cues.map(({ before, after }) => <p key={(before ?? after)!.id}>
          <strong>{verb(before, after)} subtitle</strong>
          {before && <span>Before · {before.text} · frames {before.startFrame}–{before.endFrame - 1}</span>}
          {after && <span>After · {after.text} · frames {after.startFrame}–{after.endFrame - 1}</span>}
        </p>)}
        {entry.tracks.map(({ trackId, before, after }) => <p key={trackId}>{verb(before, after)} track · {tracks.get(trackId)}
          {before?.endFrame !== after?.endFrame && <span>End frame · {before?.endFrame ?? "automatic"} → {after?.endFrame ?? "automatic"}</span>}
          {before?.rides && <span>Volume changes before · {before.rides.map(ride => ride.startFrame).join(", ")}</span>}
          {after?.rides && <span>Volume changes after · {after.rides.map(ride => ride.startFrame).join(", ")}</span>}
        </p>)}
        {entry.effectClips?.map(({ trackId, before, after }) => <p key={(before ?? after)!.id}>
          <strong>{verb(before, after)} effect · {tracks.get(trackId)}</strong>
          {before && <span>Before · frames {before.startFrame}–{before.startFrame + before.durationFrames - 1} · {before.cueOverrides.length} beat corrections</span>}
          {after && <span>After · frames {after.startFrame}–{after.startFrame + after.durationFrames - 1} · {after.cueOverrides.length} beat corrections</span>}
        </p>)}
        {entry.library && <p>Library · {entry.library.before.length} → {entry.library.after.length} items</p>}
        {entry.transitions?.before.filter(join => !entry.transitions!.after.some(next =>
          next.leftClipId === join.leftClipId && next.rightClipId === join.rightClipId)).map(join =>
          <p key={join.leftClipId}>Remove {join.durationFrames}-frame crossfade · {join.leftClipId} → {join.rightClipId}</p>)}
      </div>
      : <p className="fy-scene-layout" role="alert">{proposal.refused ?? "The layout changed. Close this review and check the new layout."}</p>}
    <div className="fy-scene-layout__actions">
      <Button onClick={onClose}>Cancel</Button>
      {again && addReadings && <Button disabled={disabled} onClick={onReadings}>Place selected readings</Button>}
      {current && opened && <Button variant="primary" disabled={disabled} onClick={() => onApply(opened)}>{!again && addReadings ? "Add to Dialogue" : "Apply layout"}</Button>}
    </div>
  </EditorDialog>;
}
