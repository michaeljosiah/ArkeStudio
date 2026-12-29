import { PictureAppearanceInspector } from "./editor-picture-appearance.js";
import { PictureMotionInspector } from "./editor-picture-motion.js";
import { PictureReframeInspector } from "./editor-picture-reframe.js";
import { ClipSpeedInspector } from "./editor-clip-speed.js";
import {
  clipRetimed, resolvedAuthoredDuration, transitionStill,
} from "@arke-studio/contracts";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "../components/ui.js";
import { useCutLayout } from "./editor-responsive.js";
import { PageSheet } from "../components/page-sheet.js";
import { ChevronRight, Film } from "../components/icons.js";
import {
  deriveCut,
  deriveSpineCut,
  trimCeilingSec,
  type FrameRate,
  type AnimaticPictureChoice,
  type ProductionBundle,
  type ProductionTimeline,
  type ResolvedPictureCut,
  type TimelineClip,
  type TimelineClipId,
  type TimelineCommand,
  type TimelineTrackId,
  type SourceLengthFrames,
  AUDIO_TRACK_KINDS,
  type TimelineTrack,
  type ArtifactSidecar,
} from "@arke-studio/contracts";
import { reviewableTakesForShot, shotLabel } from "../lib/selectors.js";
import {
  PictureClipTiming,
  DetachAudio,
  TakePicker,
} from "./editor-timeline.js";
import { ClipGain, ClipSoundFade, ClipSoundMeasure, MixPanel, AudioClipSettings, PictureOwnSound } from "./editor-audio.js";
import { ClipAnchor, ClipLoop } from "./editor-sound-follow.js";
import { LookPanel } from "./editor-look.js";
import { LayRoomPanel } from "./editor-room-panel.js";
import { CueInspector, SubtitleSources } from "./editor-subtitles.js";
import { TrimStrip } from "./editor-preview.js";
import { SourceMeasurement, measurementSubject } from "./editor-media-measurement.js";
import { TextInspector, type TextInspectorContext } from "./editor-text-inspector.js";

/**
 * What the Cut has selected. `texts` is several titles at once (SPEC-065 R-31), always two or
 * more: one title alone is a `picture` like any clip on a Picture track.
 */
export type CutSelection = { kind: "picture"; id: string } | { kind: "cue"; id: string } | { kind: "effect"; id: string } | { kind: "texts"; ids: readonly string[] };

function InspectorRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fy-cutinspect__row">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

export function CutInspector({
  worldId,
  prodId,
  production,
  cut,
  spineCut,
  artifacts,
  selection,
  selectedClip,
  animaticAudio,
  animaticChoice,
  selectedRead,
  selectedTrack,
  savedPictureOrder,
  frameRate,
  commandsDisabled,
  appearanceDisabled,
  appearanceRevision,
  appearanceScopeLabel,
  onCommands,
  timeline,
  subtitleView,
  onViewSubtitles,
  onTranscribe,
  onFill,
  mintClipId,
  sourceLength,
  nameOf,
  onScrub,
  selectedTexts = [],
  text,
  playheadFrame = 0,
  scene,
  ripple = false,
}: {
  worldId: string | undefined;
  prodId: string | undefined;
  production: ProductionBundle | null | undefined;
  cut: ReturnType<typeof deriveCut> | null;
  spineCut: ReturnType<typeof deriveSpineCut> | null;
  artifacts: readonly ArtifactSidecar[];
  selection: CutSelection | null;
  /** The selected clip on any timeline track, when the selection is one. */
  selectedClip: TimelineClip | null;
  animaticChoice?: AnimaticPictureChoice | undefined;
  animaticAudio?: boolean;
  selectedRead?: string | null;
  selectedTrack: TimelineTrack | null;
  savedPictureOrder: boolean;
  frameRate: FrameRate;
  commandsDisabled: boolean;
  appearanceDisabled?: boolean;
  appearanceRevision?: string;
  appearanceScopeLabel?: string;
  onCommands: (commands: TimelineCommand[], label?: string) => void;
  timeline: ProductionTimeline | null;
  subtitleView: TimelineTrackId | null;
  onViewSubtitles: (trackId: TimelineTrackId | null) => void;
  onTranscribe: ((trackId: TimelineTrackId, language: string) => void) | null;
  /** The export sheet (R-24): the cut view's preset row opens it. */
  /** A gap in the `Needs a decision` list selects its clip, where the takes are chosen (R-22). */
  onFill: (clipId: TimelineClipId) => void;
  /**
   * A scene open in the Cut (design turn 293c): its own panel stands where the cut's heading
   * does, over the film's own settings, which stay the film's.
   */
  scene?: React.ReactNode;
  /** Inside a scene a picture clip's trims ripple (design turn 293d, SPEC-037 R-48). */
  ripple?: boolean;
  mintClipId: () => TimelineClipId;
  /** Measured source lengths, so a typed Out stops where the source does. */
  sourceLength: SourceLengthFrames;
  /** The name a placed file is known by (issue 1005), beside the file the record cites. */
  nameOf: (artifact: ArtifactSidecar) => string;
  /** Bring the viewer to the edge a stepped or typed trim moved (issue 1036). */
  onScrub: (frame: number) => void;
  /** The titles selected together, as the lanes draw them, when the selection is several. */
  selectedTexts?: readonly { clip: TimelineClip; track: TimelineTrack }[];
  /** What the text Inspector needs beyond this one: the draft, Add's focus, the refusal routing. */
  text?: TextInspectorContext;
  playheadFrame?: number;
}) {
  const { compact } = useCutLayout();
  // The phone's In and Out are source times, typed as an offset from the head. A clip at another
  // speed or backwards has no such offset (its head may be its source's end), so it keeps the
  // timeline's own times, as the wide Inspector shows them.
  const pictureSourceTimes = compact && !(selectedClip !== null && clipRetimed(selectedClip));
  const [takesOpen, setTakesOpen] = useState(false);
  const selectedCue =
    selection?.kind === "cue" && timeline !== null
      ? (timeline.tracks
          .flatMap((track) => (track.cues ?? []).map((cue) => ({ track, cue })))
          .find(({ cue }) => cue.id === selection.id) ?? null)
      : null;
  if (selectedCue !== null && production) {
    return <CueInspector track={selectedCue.track} cue={selectedCue.cue} frameRate={frameRate} production={production} disabled={commandsDisabled} onCommands={onCommands} />;
  }
  const selectedSpine =
    selection?.kind === "picture"
      ? (spineCut?.segments.find(
          (segment) => segment.kind === "clip" && segment.shotId === selection.id,
        ) ?? null)
      : null;
  const clipShotId = selectedClip?.source.kind === "shot" ? selectedClip.source.shotId : null;
  const selectedStory =
    selection?.kind === "picture" && spineCut === null
      ? ((cut as ResolvedPictureCut | null)?.entries.find((entry) => entry.clipId === selection.id) ??
        (clipShotId !== null ? (cut?.entries.find((entry) => entry.shot.id === clipShotId) ?? null) : null))
      : null;
  const selectedShotId = selectedSpine?.shotId ?? clipShotId ?? selectedStory?.shot.id ?? null;
  const selectedTakeId = selectedSpine?.takeId ?? selectedStory?.takeId ??
    (selectedClip?.source.kind === "take" ? selectedClip.source.takeId : null) ??
    (selectedShotId ? production?.selections[selectedShotId]?.acceptedTakeId : null) ?? null;
  const shotTakes = production && selectedShotId ? reviewableTakesForShot(production, selectedShotId) : [];
  const takeIndex = shotTakes.findIndex((take) => take.id === selectedTakeId);
  const directTake = selectedClip?.source.kind === "take" ? production?.takes.find(take => take.id === selectedTakeId) : undefined;
  const takeLabel = takeIndex >= 0
    ? `Take ${takeIndex + 1} · ${shotTakes[takeIndex]!.model}`
    : directTake ? directTake.model : selectedTakeId ? "Take unavailable" : "no accepted take";
  const ceiling =
    production && selectedShotId && selectedTakeId
      ? trimCeilingSec(production, selectedShotId, selectedTakeId)
      : null;
  const trim = selectedShotId ? (production?.selections[selectedShotId]?.trimInSec ?? 0) : 0;
  const takeSubject = production && selectedTakeId ? measurementSubject(production, artifacts, { kind: "take", takeId: selectedTakeId }) : null;
  const physicalSec = takeSubject?.info?.durationSec;
  const takeSec = physicalSec !== undefined && takeSubject?.segment
    ? Math.max(0, Math.min(takeSubject.segment.outSec, physicalSec) - takeSubject.segment.inSec) : physicalSec;
  const measurementSource = selectedClip?.source.kind === "artifact" ? { kind: "artifact" as const, artifactId: selectedClip.source.artifactId }
    : selectedTakeId ? { kind: "take" as const, takeId: selectedTakeId } : null;
  const measurement = worldId && production && measurementSource
    ? <SourceMeasurement worldId={worldId} production={production} artifacts={artifacts} source={measurementSource} disabled={commandsDisabled}
        onChooseTake={clipShotId && selectedTrack?.kind === "picture" ? () => setTakesOpen(true) : undefined} /> : null;

  if (selectedClip && selectedTrack && selectedTrack.kind !== "picture" && production) {
    const label = selectedClip.source.label;
    const artifact = selectedClip.source.kind === "artifact" ? (artifacts.find((candidate) => candidate.id === (selectedClip.source.kind === "artifact" ? selectedClip.source.artifactId : "")) ?? null) : null;
    return (
      <div className={`fy-cutinspect${compact && selectedClip ? " fy-cutinspect--compact" : ""}`}>
        <div className="fy-cutinspect__eyebrow">{selectedTrack.kind.toUpperCase()} CLIP</div>
        <h2>{artifact ? nameOf(artifact) : selectedRead ?? label}</h2>
        <div className="fy-cutinspect__rows">
          <InspectorRow label="Track">{selectedTrack.name}</InspectorRow>
          <InspectorRow label="Source">{artifact?.file ?? (selectedClip.source.kind === "take" ? selectedClip.source.takeId : label)}</InspectorRow>
          {selectedClip.source.kind === "take" && selectedClip.source.sheetId !== undefined && (
            <InspectorRow label="Voice">{selectedClip.source.sheetId}{selectedClip.source.voiceAssignedAtVersion !== undefined ? ` · sheet v${selectedClip.source.voiceAssignedAtVersion}` : ""}</InspectorRow>
          )}
        </div>
        {measurement}
        <PictureClipTiming clip={selectedClip} clips={selectedTrack?.clips ?? [selectedClip]} frameRate={frameRate} disabled={commandsDisabled} onCommands={onCommands} onScrub={onScrub} sourceLength={sourceLength} timeline={timeline} ripple={ripple} sourceTimes={compact} />
        {AUDIO_TRACK_KINDS.has(selectedTrack.kind) && <ClipGain clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} />}
        {AUDIO_TRACK_KINDS.has(selectedTrack.kind) && <ClipSoundMeasure key={`measure-${selectedClip.id}`} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} />}
        {/* Loop and Anchor sit with Gate and Tame, and read as they do (design turn 296). */}
        {AUDIO_TRACK_KINDS.has(selectedTrack.kind) && <ClipLoop clip={selectedClip} track={selectedTrack} artifacts={artifacts} disabled={commandsDisabled} onCommands={onCommands} />}
        {AUDIO_TRACK_KINDS.has(selectedTrack.kind) && timeline !== null && <ClipAnchor clip={selectedClip} track={selectedTrack} timeline={timeline} disabled={commandsDisabled} onCommands={onCommands} />}
        {AUDIO_TRACK_KINDS.has(selectedTrack.kind) && <ClipSoundFade key={`fade-${selectedClip.id}`} clip={selectedClip} frameRate={frameRate} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />}
        {AUDIO_TRACK_KINDS.has(selectedTrack.kind) && timeline !== null && (
          <AudioClipSettings clip={selectedClip} track={selectedTrack} disabled={commandsDisabled} onCommands={onCommands} timeline={timeline} frameRate={frameRate} playheadFrame={playheadFrame}
            showTemporary={!!animaticAudio || !!selectedTrack.temporary} />
        )}
        <p className="fy-cutinspect__note">
          {selectedTrack.kind === "dialogue"
            ? "The Voice role lowers Music and Ambience clips while speech-first mixing is on."
            : "Choose an optional role to control speech-first mixing. Unspecified sound keeps its level."}
        </p>
      </div>
    );
  }

  if (selectedClip && selectedTrack && selectedTrack.kind === "picture" && selectedClip.source.kind === "artifact" && production) {
    const artifact = artifacts.find((candidate) => candidate.id === (selectedClip.source.kind === "artifact" ? selectedClip.source.artifactId : "")) ?? null;
    return (
      <div className={`fy-cutinspect${compact && selectedClip ? " fy-cutinspect--compact" : ""}`}>
        <div className="fy-cutinspect__eyebrow">PLACED PICTURE</div>
        <h2>{artifact ? nameOf(artifact) : selectedClip.source.label}</h2>
        <div className="fy-cutinspect__rows">
          <InspectorRow label="Track">{selectedTrack.name}</InspectorRow>
          <InspectorRow label="Source">{artifact?.file ?? selectedClip.source.artifactId}</InspectorRow>
          <InspectorRow label="Type">{artifact?.kind ?? "missing"}</InspectorRow>
          {/* A switch, not a statement (SPEC-038 R-90): muted without detaching it; a clip at another speed plays none either way (SPEC-037 R-41). */}
          {artifact?.kind === "video" && artifact.mediaInfo?.hasAudio !== false && <PictureOwnSound clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} />}
        </div>
        <PictureClipTiming clip={selectedClip} clips={selectedTrack?.clips ?? [selectedClip]} frameRate={frameRate} disabled={commandsDisabled} onCommands={onCommands} onScrub={onScrub} sourceLength={sourceLength} timeline={timeline} ripple={ripple} sourceTimes={pictureSourceTimes} />
        {measurement}
        {artifact?.kind === "video" && <ClipSpeedInspector key={`speed-${selectedClip.id}`} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />}
        <PictureMotionInspector key={`motion-${selectedClip.id}`} clip={selectedClip} still={transitionStill(selectedClip, artifacts)} frameRate={frameRate} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />
        {(artifact?.kind === "video" || artifact?.kind === "image" || artifact?.kind === "board") && <PictureReframeInspector key={`reframe-${selectedClip.id}`} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />}
        {selectedClip && selectedTrack?.kind === "picture" && <PictureAppearanceInspector key={selectedClip.id} clip={selectedClip} frameRate={frameRate} disabled={appearanceDisabled ?? commandsDisabled} onCommands={onCommands} resetToken={appearanceRevision ?? timeline?.revision} scopeLabel={appearanceScopeLabel} />}
        {timeline && selectedTrack?.kind === "picture" && <DetachAudio production={production} timeline={timeline} artifacts={artifacts} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} mintClipId={mintClipId} />}
      </div>
    );
  }

  // A title shows its words and its look, then what a still shows, and no control that would
  // refuse (SPEC-065 R-2, R-14 – R-17, R-31): no source, take, in-point or sound. Several titles
  // show the look they share, and a change reaches all of them at once.
  const titles = selection?.kind === "texts"
    ? selectedTexts.flatMap(({ clip, track }) => (clip.source.kind === "text" ? [{ clip: { ...clip, source: clip.source }, track }] : []))
    : selectedClip && selectedTrack && selectedTrack.kind === "picture" && selectedClip.source.kind === "text"
      ? [{ clip: { ...selectedClip, source: selectedClip.source }, track: selectedTrack }] : [];
  if (titles.length > 0 && production && text) {
    return <TextInspector key={titles.map(({ clip }) => clip.id).join(" ")} clips={titles} timeline={timeline} artifacts={artifacts} frameRate={frameRate}
      disabled={commandsDisabled} appearanceDisabled={appearanceDisabled ?? commandsDisabled} appearanceRevision={appearanceRevision} appearanceScopeLabel={appearanceScopeLabel}
      onCommands={onCommands} onScrub={onScrub} sourceLength={sourceLength} playheadFrame={playheadFrame} text={text} />;
  }

  if ((selectedShotId || selectedClip) && production && worldId && prodId) {
    const sceneNumber = selectedSpine?.sceneNumber ?? selectedStory?.sceneNumber ?? (selectedClip?.source.kind === "shot" ? selectedClip.source.sceneNumber : 0);
    const chosen = selectedClip?.source.kind === "shot" ? selectedClip.source.animaticBlockoutId : undefined;
    const blockoutId = animaticChoice?.blockoutId;
    const blockout = chosen !== undefined && chosen === blockoutId;
    const choosePicture = (picture: "drawing" | "blockout" | "still") => {
      if (selectedClip && animaticChoice) onCommands([{
        kind: "choose-animatic-picture", clipId: selectedClip.id, picture, drawingId: animaticChoice.drawingId, blockoutId: animaticChoice.blockoutId,
      }]);
    };
    const title = selectedSpine?.label ?? selectedStory?.shot.title ?? selectedClip?.source.label ?? "Picture clip";
    const duration = selectedSpine
      ? selectedSpine.endSec - selectedSpine.startSec
      : selectedClip
        ? selectedClip.durationFrames / frameRate
        : resolvedAuthoredDuration(selectedStory ?? {});
    return (
      <div className={`fy-cutinspect${compact && selectedClip ? " fy-cutinspect--compact" : ""}`}>
        <div className="fy-cutinspect__eyebrow">PICTURE CLIP</div>
        <h2>{compact && selectedClip?.source.kind === "shot" ? `Shot ${selectedClip.source.shotNumber} · ` : ""}{title}</h2>
        {animaticChoice && selectedClip && clipShotId && <div className="fy-taketiming" role="group" aria-label="Animatic picture">
          <strong>Animatic picture</strong>
          {animaticChoice.hasStage && !blockoutId && !animaticChoice.finalStill && <p>Check the shot length and speed or export a new blockout in Stage.
            {animaticChoice.drawingId && " The drawing plays for now."}</p>}
          {blockoutId && !animaticChoice.drawingId &&
            <p>{chosen && !blockout ? "Stage has a new blockout. The previous choice is unavailable." : "Playing the Stage blockout."}</p>}
          <div className="fy-animatic-choice">
            {blockoutId && animaticChoice.drawingId && (["drawing", "blockout"] as const).map(picture => {
              const active = picture === "blockout" ? blockout : !blockout && !animaticChoice.finalStill;
              return <Button key={picture} size="sm" variant={active ? "primary" : "secondary"}
                aria-pressed={active} disabled={commandsDisabled || active} onClick={() => choosePicture(picture)}>
                {picture === "blockout" ? "Blockout" : "Drawing"}</Button>;
            })}
            {blockoutId && !animaticChoice.drawingId && chosen && !blockout &&
              <Button size="sm" disabled={commandsDisabled} onClick={() => choosePicture("blockout")}>Use new blockout</Button>}
            {animaticChoice.canKeepStill && !blockout && <Button size="sm" disabled={commandsDisabled}
              onClick={() => choosePicture(animaticChoice.finalStill ? "drawing" : "still")}>
              {animaticChoice.finalStill ? "Use as drawing" : "Keep as final still"}
            </Button>}
            {animaticChoice.hasStage && <Link to={`/w/${worldId}/p/${prodId}/scenes/${animaticChoice.sceneId}/shots/${clipShotId}?view=stage`}>Edit Stage</Link>}
          </div>
          <p>{animaticChoice.finalStill ? "Final still. This image holds for the clip in export. Review the scene again."
            : "Rehearsal only. Review the scene again after changing its picture."}</p>
        </div>}
        <div className="fy-cutinspect__rows">
          {sceneNumber > 0 && <InspectorRow label="Scene">SC {sceneNumber}</InspectorRow>}
          {selectedShotId && <InspectorRow label="Shot">{shotLabel(production, selectedShotId)}</InspectorRow>}
          <InspectorRow label="Take"><span title={selectedTakeId ?? undefined}>{takeLabel}</span></InspectorRow>
          <InspectorRow label={selectedSpine ? "Window" : "Shot length"}>{duration.toFixed(1)}s</InspectorRow>
          {takeSec !== undefined && <InspectorRow label="Take length">{takeSec.toFixed(1)}s</InspectorRow>}
          {/* A shot's take or a placed take plays its own sound unless it is muted here (SPEC-038 R-90): a clip take not known to be
              silent, so neither a still's nor a gap's clip offers a sound it has not got. */}
          {selectedClip && selectedTrack?.kind === "picture" && timeline !== null && takeSubject !== null && takeSubject.info?.hasAudio !== false &&
            <PictureOwnSound clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} />}
        </div>
        {measurement}
        {selectedClip && (<>
          <PictureClipTiming clip={selectedClip} clips={selectedTrack?.clips ?? [selectedClip]} frameRate={frameRate} disabled={commandsDisabled} onCommands={onCommands} onScrub={onScrub} sourceLength={sourceLength} timeline={timeline} ripple={ripple} sourceTimes={pictureSourceTimes} />
        {selectedTrack?.kind === "picture" && <ClipSpeedInspector key={`speed-${selectedClip.id}`} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />}
        {selectedTrack?.kind === "picture" && <PictureMotionInspector key={`motion-${selectedClip.id}`} clip={selectedClip} still={false} frameRate={frameRate} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />}
        {selectedTrack?.kind === "picture" && <PictureReframeInspector key={`reframe-${selectedClip.id}`} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline?.revision} />}
        {selectedClip && selectedTrack?.kind === "picture" && <PictureAppearanceInspector key={selectedClip.id} clip={selectedClip} frameRate={frameRate} disabled={appearanceDisabled ?? commandsDisabled} onCommands={onCommands} resetToken={appearanceRevision ?? timeline?.revision} scopeLabel={appearanceScopeLabel} />}
        {timeline && selectedTrack?.kind === "picture" && <DetachAudio production={production} timeline={timeline} artifacts={artifacts} clip={selectedClip} disabled={commandsDisabled} onCommands={onCommands} mintClipId={mintClipId} />}
        </>)}
        {selectedShotId && !savedPictureOrder && (
          <TrimStrip
            worldId={worldId}
            prodId={prodId}
            shotId={selectedShotId}
            heading={`SC ${sceneNumber} · ${shotLabel(production, selectedShotId)}`}
            title={title}
            figures={`${takeLabel} · ${selectedSpine ? "budget" : "shot"} ${duration.toFixed(1)}s${takeSec !== undefined && !selectedSpine ? ` · take ${takeSec.toFixed(1)}s` : ""}`}
            trim={trim}
            ceiling={ceiling}
            disabled={commandsDisabled}
          />
        )}
        {selectedClip && clipShotId !== null && !compact && (
          <TakePicker
            production={production}
            shotId={clipShotId}
            disabled={commandsDisabled}
            onSwitch={(takeId) => onCommands([{ kind: "switch-take", shotId: clipShotId, takeId }], "Switch take")}
          />
        )}
        {selectedClip && clipShotId && <>
          {compact && <button type="button" className="fy-cut-take-open" onClick={() => setTakesOpen(true)}><Film size={18} /><b>{takeIndex >= 0 ? `Take ${takeIndex + 1}` : "Choose take"}</b><span>{takeIndex >= 0 ? shotTakes[takeIndex]!.model : ""}</span><ChevronRight size={16} /></button>}
          <PageSheet open={takesOpen} onClose={() => setTakesOpen(false)} title="Replace take" className="fy-cut-sheet"><TakePicker production={production} shotId={clipShotId} disabled={commandsDisabled}
            onSwitch={takeId => { onCommands([{ kind: "switch-take", shotId: clipShotId, takeId }], "Switch take"); setTakesOpen(false); }} /></PageSheet>
        </>}
        <p className="fy-cutinspect__note">
          {savedPictureOrder
            ? "Picture order is owned by the saved timeline. The accepted take still resolves from this shot; the clip's own in and out points are authored here."
            : "Picture order follows the story and accepted shot selections until the first timeline edit. The first edit saves the whole assembly and applies the change."}
        </p>
      </div>
    );
  }

  return (
    <div className={`fy-cutinspect${compact && selectedClip ? " fy-cutinspect--compact" : ""}`}>
      {scene ?? <>
        <div className="fy-cutinspect__eyebrow">CUT</div>
        <h2>{production?.meta.title ?? "Opening production…"}</h2>
      </>}
      {/*
        Two of the three things design turn 122 sends away have gone, because neither is the
        selection: the cut's own summary — duration, clips, lanes, coverage — is the header two
        inches away, and `Export preset` belongs behind `Export film`, which is where a person
        goes to change it; it was here because the pane had room, which is the worst reason for
        anything to be anywhere.

        `Needs a decision` stays, against the turn, and the turn is what is wrong until the
        build catches up. It argued the list was the gap's third statement and could go because
        the gap is selectable and selecting it settles it — but `Fill` exists nowhere else in
        the editor, so this list is the only route from "a gap exists" to the clip with its takes
        shown. It goes when the gap carries its own control in the lane, which is what 121 drew.

        What stays besides is authoring: the mix, the look and the subtitle sources are things
        this panel *does*, not things it reports.
      */}
      {cut !== null && spineCut === null && (() => {
        // Text has no media and needs none: it is drawn, not chosen (SPEC-065 R-3).
        const open = (cut as ResolvedPictureCut).entries.filter((entry) => entry.hole !== true && entry.media === null && entry.text !== true);
        if (open.length === 0) return null;
        return (
          <div className="fy-cutinspect__decisions" data-testid="needs-decision">
            <div className="fy-cutinspect__eyebrow fy-cutinspect__eyebrow--warn">NEEDS A DECISION</div>
            {open.map((entry) => (
              <div key={entry.clipId ?? entry.shot.id} className="fy-cutinspect__decision">
                <span className="fy-mono">SC {entry.sceneNumber} · SH {entry.shot.number}</span>
                <span className="fy-cutinspect__decisiontitle">{entry.shot.title}</span>
                {entry.clipId !== undefined && (
                  <button type="button" className="fy-takepick__use" onClick={() => onFill(entry.clipId!)}>
                    Fill
                  </button>
                )}
              </div>
            ))}
          </div>
        );
      })()}
      {timeline !== null && <MixPanel mix={timeline.mix} disabled={commandsDisabled} onCommands={onCommands} />}
      {timeline !== null && <LookPanel look={timeline.pictureLook} letterbox={timeline.letterbox} disabled={commandsDisabled} onCommands={onCommands} resetToken={timeline.revision} />}
      {timeline !== null && <LayRoomPanel timeline={timeline} artifacts={artifacts} frameRate={frameRate} playheadFrame={playheadFrame}
        disabled={commandsDisabled} nameOf={nameOf} onCommands={onCommands} mintClipId={mintClipId} />}
      {timeline !== null && (
        <SubtitleSources
          timeline={timeline}
          frameRate={frameRate}
          viewedTrackId={subtitleView}
          onViewTrack={onViewSubtitles}
          disabled={commandsDisabled}
          onCommands={onCommands}
          onTranscribe={onTranscribe}
        />
      )}
      <p className="fy-cutinspect__note">No clip selected.</p>
    </div>
  );
}
