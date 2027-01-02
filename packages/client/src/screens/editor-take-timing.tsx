import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import {
  canSuggestTake, ChatTakeScoreSchema, isStagePicture, takeCueTimes, topviewSentTake,
  animaticDecision, approvedTakeRange, latestAnimatic, captureAnimaticRange, happyWanDuration, productionFrameRate, suggestTakeGroups, takeGuideIssue, takeTiming,
  finalSceneForReview, planPictureCut, sceneFootageIssue, type AnimaticRange, type ChatTakeScore, type ArtifactSidecar, type ProductionBundle, type SceneStretch, type TimelineClipCommand,
} from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { takesForShot } from "../lib/selectors.js";
import { AnimaticReview } from "./editor-animatic-review.js";
import { FinalScenePlayer } from "./editor-final-scene.js";
import { SourceMeasurement } from "./editor-media-measurement.js";
import { TakeRequestPanel, type TakeDraft } from "./editor-take-request.js";
import { DrawMissingShot } from "./scene-workspace/frame-run.js";

const SavedScenePreview = lazy(() => import("./scene-workspace/saved-scene-preview.js"));
const DrawingRehearsal = lazy(() => import("./editor-drawing-rehearsal.js"));

type Props = {
  sceneTab?: "Animatic" | "Takes";
  onWatchShot?: (seconds: number) => void;
  previewError: string | null;
  stretch: SceneStretch | null;
  slug: string | undefined;
  pauseCut: () => void;
  worldId: string;
  sceneFrame: number | null;
  playing?: boolean;
  disabled: boolean;
  urlFor: (path: string) => string | null;
  production: ProductionBundle;
  sceneId: string;
  artifacts: readonly ArtifactSidecar[];
  readLabels: ReadonlyMap<string, string>;
  onSeek: (seconds: number) => void;
  onInspectPicture: (clipId: string) => void;
  onReviewLayout: () => void;
  onPlaceReadings?: (() => void) | undefined;
  onCommands: (commands: TimelineClipCommand[], label: string) => void;
};

/** Avoid building another plan for every transport tick or a closed inspector. */
export function TakeTimingPreview({ production, sceneId, artifacts, previewError, stretch, readLabels, onSeek, onInspectPicture, onReviewLayout, onPlaceReadings, onCommands, sceneTab, onWatchShot, ...review }: Props) {
  const { state, key } = useLocation();
  const opened = sceneTab === "Takes" && state?.worldId === review.worldId ? ChatTakeScoreSchema.safeParse(state.chatScore).data : undefined;
  const chatScore = opened?.productionId === production.meta.id && opened.sceneId === sceneId ? opened : undefined;
  const [open, setOpen] = useState(!!sceneTab);
  const [watch, setWatch] = useState<string | null>(null);
  // Keep the last local comparison for each ordered group while this
  // scene stays open. An approval change still unmounts the price form.
  const drafts = useMemo(() => new Map<string, TakeDraft>(), [review.worldId, production.meta.id, sceneId]);
  // The film monitor can fail on an unrelated scene. Offer the same
  // saved scene player as Preview only if the scoped plan succeeds.
  const player = previewError && review.slug && stretch && production.timeline?.status === "ready"
    ? { slug: review.slug, range: stretch, timeline: production.timeline.timeline } : null;
  const canWatch = !!player;
  const capture = useMemo<ReturnType<typeof captureAnimaticRange> | null>(() => {
    if (!open) return null;
    const result = captureAnimaticRange(production, artifacts, sceneId);
    return previewError && !canWatch && result.ok ? { ok: false, reason: previewError } : result;
  }, [open, production, sceneId, artifacts, previewError, canWatch]);
  const approval = latestAnimatic(production, sceneId);
  const decision = useMemo(() => capture?.ok ? animaticDecision(production, capture.range) : null, [production, capture]);
  const current = useMemo(() => approval && capture?.ok && decision
    ? approvedTakeRange(production, artifacts, capture.range, approval, decision) : null,
    [approval, artifacts, capture, decision, production]);
  const prepared = current && chatScore?.approvalId === approval?.requestId ? chatScore : undefined;
  const gap = useMemo(() => approval && capture?.ok ? sceneFootageIssue(production, capture.range) : null,
    [approval, capture, production]);
  const final = useMemo(() => approval && !gap && capture?.ok ? finalSceneForReview(production, artifacts, capture.range) : null,
    [approval, gap, capture, production, artifacts]);
  const watching = final?.ok && !final.reviewed && !review.disabled && watch === final.digest;
  const watchingScene = canWatch && capture?.ok && watch === "scene";
  useEffect(() => { if (!watching && !watchingScene) setWatch(null); }, [watching, watchingScene]);
  return (
    <div className="fy-taketiming">
      {!sceneTab && <Button variant="secondary" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>Take Score timing</Button>}
      {!sceneTab && open && <p><Link to={`/w/${review.worldId}/p/${production.meta.id}/scenes/${sceneId}?film=${current ? "Takes" : "Animatic"}`}>Open full scene workflow</Link></p>}
      {chatScore && !prepared && <p role="alert">The animatic changed since Arke prepared this take. Review the scene before building a new Take Score.</p>}
      {sceneTab === "Takes" && !current && <p>Watch and approve this scene in Animatic before building a Take Score.</p>}
      {onPlaceReadings && !watching && <Button size="sm" variant="primary" disabled={review.disabled}
        onClick={() => { review.pauseCut(); onPlaceReadings(); }}>Place selected readings</Button>}
      {player && capture?.ok && !watching && <>
        <p>The whole film needs repair. You can still review this scene.</p>
        <Button size="sm" onClick={() => { review.pauseCut(); setWatch("scene"); }}>Watch saved Cut</Button>
        {watchingScene && <Suspense fallback={<p>Opening saved Cut…</p>}>
          <SavedScenePreview key={player.timeline.revision} {...player} production={production} artifacts={artifacts}
            worldId={review.worldId} close={() => setWatch(null)} />
        </Suspense>}
      </>}
      {sceneTab === "Animatic" && onWatchShot && capture?.ok && !watching && <div className="fy-film-strip" role="group" aria-label="Watch from a shot">
        {capture.range.slots.map(slot => {
          const { plan, startFrame } = capture.range;
          const image = slot.still && review.urlFor(slot.path);
          return <button key={slot.clipId} type="button" disabled={!review.slug}
            onClick={() => onWatchShot((slot.startFrame - startFrame) / plan.frameRate)}>
            {image ? <img src={image} alt="" loading="lazy" /> : <span>{workingPicture(production, sceneId, slot).name}</span>}
            Shot {slot.number} · {Number(((slot.endFrame - slot.startFrame) / plan.frameRate).toFixed(2))}s
          </button>;
        })}
      </div>}
      {sceneTab !== "Takes" && open && !watching && (!previewError || capture?.ok) && <AnimaticReview {...review} production={production} sceneId={sceneId} onSeek={onSeek} onCommands={onCommands} range={capture?.ok ? capture.range : null}
        missingPictures={!!capture && !capture.ok && !!capture.pictureGaps?.length}
        incompleteAudio={capture?.ok ? undefined : capture?.temporary}
        decision={current && !decision?.ok ? animaticDecision(production, current.range) : decision}
        current={current} mixRevision={final?.ok ? final.mixRevision : undefined} />}
      {approval && capture?.ok && <div aria-label="Scene footage" role="group">
        {gap ? <p>Shot {gap.number} · {gap.reason}{" "}
          <Button size="sm" variant="ghost" onClick={() => onSeek(gap.frame / capture.range.plan.frameRate)}>
            Go to Cut frame {gap.frame}
          </Button>{" "}
          <Link to={`/w/${review.worldId}/p/${production.meta.id}/scenes/${sceneId}/shots/${gap.shotId}`}>Open shot {gap.number}</Link>
        </p> : <p>{capture.range.slots.some(slot => slot.finalStill) ? "Picture" : "Footage"} covers Cut frames {capture.range.startFrame}–{capture.range.endFrame - 1}.{" "}
          {final?.ok && final.reviewed ? "Final review saved." : "Final review still needed."}</p>}
        {final && !final.ok && <p>{final.reason}</p>}
        {final?.ok && !final.reviewed && <Button size="sm" disabled={review.disabled || !review.slug}
          onClick={() => { review.pauseCut(); setWatch(final.digest); }}>Watch final scene</Button>}
        {watching && review.slug && production.timeline?.status === "ready" && <FinalScenePlayer key={final.digest}
          range={capture.range} review={final} onSeek={onSeek}
          analysisContext={{ worldId: review.worldId, production, artifacts, timeline: production.timeline.timeline }}
          worldId={review.worldId} slug={review.slug} urlFor={review.urlFor} close={() => setWatch(null)} />}
        {gap?.measure && <SourceMeasurement worldId={review.worldId} production={production} artifacts={artifacts}
          source={{ kind: "take", takeId: gap.measure }} disabled={review.disabled} />}
      </div>}
      {sceneTab !== "Takes" && capture?.ok && capture.range.slots.length > 1 && production.timeline?.status === "ready" &&
        <PictureCut key={production.timeline.timeline.revision} range={capture.range} production={production}
          artifacts={artifacts} disabled={review.disabled} onCommands={onCommands} />}
      {capture && !capture.ok && capture.layout && <div role="group" aria-label="Shot placement">
        <p>{capture.reason}</p>
        {capture.layout.unplaced.map(shot => <p key={shot.shotId}>
          Shot {shot.number} is not on Picture.{" "}
          <Link to={`/w/${review.worldId}/p/${production.meta.id}/scenes/${sceneId}/shots/${shot.shotId}`}>Open shot {shot.number}</Link>
        </p>)}
        {capture.layout.gaps.map(({ startFrame, endFrame }) => <p key={startFrame}>
          Picture is empty at {endFrame === startFrame + 1 ? `Cut frame ${startFrame}` : `Cut frames ${startFrame}–${endFrame - 1}`}.{" "}
          <Button size="sm" variant="ghost" onClick={() => onSeek(startFrame / productionFrameRate(production.meta))}>
            Go to Cut frame {startFrame}
          </Button>
        </p>)}
        <p>Adjust Picture by hand or review a new layout in script order before applying it.</p>
        <Button size="sm" variant="outline" disabled={review.disabled} onClick={() => {
          review.pauseCut();
          onReviewLayout();
        }}>Review scene layout</Button>
      </div>}
      {capture && !(sceneTab === "Animatic" && capture.ok) && (capture.ok
        ? <Group initial={prepared} key={(prepared ? key : "") + (current?.range ?? capture.range).slots.map(slot => slot.clipId + (slot.finalStill ? ":still" : canSuggestTake(slot) ? "" : ":footage")).join("/")}
            range={capture.range} onSeek={onSeek}
            rehearsal={slots => <Suspense fallback={null}><DrawingRehearsal key={slots.map(slot => slot.clipId).join("/")} production={production}
              artifacts={artifacts} range={capture.range} slots={slots} worldId={review.worldId} urlFor={review.urlFor}
              disabled={review.disabled} onCommands={onCommands} /></Suspense>}
            production={production} worldId={review.worldId} references={current?.range ?? capture.range} reviewed={final?.ok === true && final.reviewed}
            request={(ids, hasDialogue) => current && approval && <TakeRequestPanel
              key={JSON.stringify([review.worldId, production.meta.id, approval.requestId, ids])} record={approval} hasDialogue={hasDialogue}
              prepared={prepared && JSON.stringify(ids) === JSON.stringify(prepared.clipIds) ? prepared : undefined}
              clipIds={ids} drafts={drafts} worldId={review.worldId} disabled={review.disabled} urlFor={review.urlFor}
              cut={{ slots: capture.range.slots, onSeek }} />}
            readLabels={readLabels} />
        : capture.pictureGaps ? <ul aria-label="Missing pictures">{capture.pictureGaps.map(gap =>
          <li key={gap.startFrame}>
            <Button size="sm" variant="ghost" onClick={() => onSeek(gap.startFrame / productionFrameRate(production.meta))}>
              Go to shot {gap.number}
            </Button>{" "}
            Cut frames {gap.startFrame}–{gap.endFrame - 1} ·{" "}
            {gap.repair}{" "}
            {gap.canDraw && !review.disabled && <DrawMissingShot key={gap.shotId} production={production} worldId={review.worldId}
              sceneId={sceneId} shotId={gap.shotId} number={gap.number} pauseCut={review.pauseCut} />}
            {gap.replacementClipId && <Button size="sm" variant="outline" onClick={() => {
              review.pauseCut();
              onSeek(gap.startFrame / productionFrameRate(production.meta));
              onInspectPicture(gap.replacementClipId!);
            }}>Select Picture clip</Button>}{" "}
            <Link to={`/w/${review.worldId}/p/${production.meta.id}/scenes/${sceneId}/shots/${gap.shotId}`}>Open shot {gap.number}</Link>
          </li>)}</ul> : !capture.layout && <p role="status">{capture.reason}</p>)}
    </div>
  );
}

function PictureCut({ range, production, artifacts, disabled, onCommands }:
  Pick<Props, "production" | "artifacts" | "disabled" | "onCommands"> & { range: AnimaticRange }) {
  const [index, setIndex] = useState(1);
  const [frame, setFrame] = useState<string | null>(null);
  const shot = range.slots[index]!;
  const start = shot.startFrame - range.startFrame;
  const edit = useMemo(() => frame && Number(frame) !== start
    ? planPictureCut(production, artifacts, range, shot.clipId, Number(frame)) : null,
    [artifacts, frame, production, range, shot.clipId, start]);
  return <details className="fy-taketiming__boundary" aria-label="Move a picture cut">
    <summary>Move a picture cut</summary>
    <label>Start of shot
      <select value={index} onChange={event => { setIndex(Number(event.target.value)); setFrame(null); }}>
        {range.slots.slice(1).map((slot, i) => <option key={slot.clipId} value={i + 1}>Shot {slot.number} · {slot.title}</option>)}
      </select>
    </label>
    <label>Scene frame
      <input type="number" step="1" value={frame ?? start} onChange={event => setFrame(event.target.value)} />
    </label>
    {edit && <p role="status">{edit.ok ? <>
      Shot {shot.number} · {start} → {Number(frame)} · {Math.abs(edit.delta)} {Math.abs(edit.delta) === 1 ? "frame" : "frames"} {edit.delta < 0 ? "earlier" : "later"}.
      {" "}Sound stays in place. Review the new cut before generating.
      {edit.createsPreLap && " Dialogue will start over the previous shot. Saving requires a version of Studio that supports pre-laps, even after Undo."}
    </> : edit.reason}</p>}
    <Button size="sm" disabled={disabled || !edit?.ok}
      onClick={() => { if (edit?.ok) onCommands(edit.commands, "Move cut to shot " + shot.number); }}>Move cut</Button>
  </details>;
}

// A saved approval can still contain the drawing after footage replaces it on Picture.
// Follow the working slot. A segment opens in Takes by its own ID, not the pass owning the file.
function workingPicture(production: ProductionBundle, scene: string, slot: AnimaticRange["slots"][number]) {
  if (slot.finalStill) return { name: "Final still" };
  if (slot.still) return { name: "Drawing · Provisional" };
  const shot = slot.shotId;
  if (isStagePicture(slot)) return { name: "Stage blockout · Provisional",
    action: "Edit Stage", path: `scenes/${scene}/shots/${shot}?view=stage` };
  const accepted = production.selections[shot]?.acceptedTakeId;
  const take = takesForShot(production, shot).find(item => item.id === accepted);
  if (!take || (take.segment?.passTakeId ?? take.id) !== slot.sourceId) return { name: "Footage", footage: true };
  const working = topviewSentTake(production, take, shot)?.decision.approval.useCheckedReturn &&
    !production.reviews.some(row => row.takeId === take.id && row.decision === "accept");
  return { name: take.provider === "topview" ? "Topview return" : "Footage · " + take.provider, footage: true, working,
    action: "Watch in Takes", path: "generate?" + new URLSearchParams({ scene, shot, take: take.id }) };
}

function Group({ range, references, onSeek, request, rehearsal, readLabels, production, worldId, reviewed, initial }: Pick<Props, "onSeek" | "readLabels" | "production" | "worldId"> & {
  initial?: ChatTakeScore | undefined;
  range: AnimaticRange; references: AnimaticRange; reviewed: boolean; request: (ids: string[], hasDialogue: boolean) => React.ReactNode;
  rehearsal: (slots: AnimaticRange["slots"]) => React.ReactNode;
}) {
  const { slots, plan } = range;
  const pictures = useMemo(() => slots.map(slot => workingPicture(production, range.sceneId, slot)),
    [slots, range.sceneId, production]);
  const groups = useMemo(() => suggestTakeGroups(references, production.performances), [references, production.performances]);
  const timingOnly = useMemo(() => new Set(references.slots.filter(slot => !slot.finalStill && !canSuggestTake(slot))
    .map(slot => slot.clipId)), [references]);
  const [selection, setSelection] = useState(() => {
    if (initial) return new Set(initial.clipIds);
    const first = slots.findIndex(slot => !slot.finalStill);
    const preview = groups[0]?.slots ?? slots.slice(first, first + 2).filter(slot => !slot.finalStill);
    return new Set(preview.map(slot => slot.clipId));
  });
  const selected = groups.findIndex(group => group.slots.length === selection.size && group.slots.every(slot => selection.has(slot.clipId)));
  const timing = useMemo(() => takeTiming(range, slots.filter(slot => selection.has(slot.clipId)).map(slot => slot.clipId)),
    [range, selection, slots]);
  const selectedFootage = useMemo(() => slots.filter(slot => selection.has(slot.clipId) && timingOnly.has(slot.clipId)),
    [slots, selection, timingOnly]);
  const footage = selectedFootage[0];
  const seconds = timing.ok && !footage && happyWanDuration(timing.durationFrames, plan.frameRate);
  const guideIssue = useMemo(() => timing.ok && takeGuideIssue(production.performances,
    timing.audio.filter(cue => cue.role === "dialogue").map(cue => cue.sourceId)), [timing, production.performances]);
  const tail = timing.ok && seconds ? seconds * plan.frameRate - timing.durationFrames : 0;
  if (!groups.length && !timingOnly.size) return <p>Every shot uses a final still. No video take is needed.</p>;
  return (
    <>
      <p>Preview from the saved Cut · {plan.frameRate} fps. Choose neighbouring shots or repeat one set-up.</p>
      {groups.length > 0 && <label>Suggested takes
        <select value={selected} aria-label="Suggested takes" style={{ minWidth: 0, flex: 1 }} onChange={event => {
          const group = groups[Number(event.target.value)];
          if (group) setSelection(new Set(group.slots.map(slot => slot.clipId)));
        }}>
          {selected < 0 && <option value={-1} disabled>Custom selection</option>}
          {groups.map((group, i) => <option key={i} value={i}>
            {i + 1} · {group.slots.length === 1 ? "Shot" : "Shots"} {group.slots.map(slot => slot.number).join(", ")} · {group.seconds === null ? "Too long" : group.seconds + " s"}
          </option>)}
        </select>
      </label>}
      <div role="group" aria-label="Shots in this take">
        {slots.map((slot, index) => {
          const picture = pictures[index]!;
          return <div className="fy-taketiming__piece" key={slot.clipId}>
            <label>
              <input type="checkbox" checked={selection.has(slot.clipId)} disabled={slot.finalStill} onChange={() => {
                const next = new Set(selection);
                if (next.has(slot.clipId)) next.delete(slot.clipId);
                else next.add(slot.clipId);
                setSelection(next);
              }} />
              <span>{slot.number} · {slot.title} · Set-up {slot.setUp}<br />{picture.name}
                {timingOnly.has(slot.clipId) && " · Timing only"}
                {picture.working && !reviewed && " · Not yet watched"}
                {picture.footage && !reviewed && " · Awaiting final review"}</span>
            </label>
            {picture.path && <Link to={`/w/${worldId}/p/${production.meta.id}/${picture.path}`}
              aria-label={`${picture.action} for shot ${slot.number}`}>{picture.action}</Link>}
          </div>;
        })}
      </div>
      {!timing.ok ? <p role="status">{timing.reason}</p> : <>
        <p role="status"><strong>{timing.durationFrames} frames · {(timing.durationFrames / plan.frameRate).toFixed(3)} s</strong></p>
        {footage ? <><p>{selectedFootage.length === 1 ? "Shot " + footage.number + " uses" : selectedFootage.length + " shots use"} footage for timing only.
          Choose drawings or a Stage blockout to build a Take Score.</p>
          {rehearsal(selectedFootage)}</>
          : seconds ? <p>HappyWan would request {seconds} s{tail ? " · Trim " + tail + (tail === 1 ? " frame" : " frames") + " from the end" : ""}</p>
          : <p role="status">This selection exceeds 45 seconds. Choose fewer shots, divide a long shot into separate shots in the scene or change route.</p>}
        {!footage && guideIssue && <p role="status">For voice guides · {guideIssue} Each complete recording counts once, even if only an excerpt plays.</p>}
        {timing.pieces.map(piece => (
          <div className="fy-taketiming__piece" key={piece.clipId}>
            <Button size="sm" variant="ghost" onClick={() => onSeek(piece.startFrame / plan.frameRate)}>Shot {piece.number}</Button>
            <span>Take {piece.takeStart}–{piece.takeEnd - 1}<br />Scene {piece.sceneStart}–{piece.sceneStart + piece.takeEnd - piece.takeStart - 1}</span>
          </div>
        ))}
        <p className="fy-cutinspect__eyebrow">SOUND IN THIS TAKE</p>
        {timing.audio.length === 0 && <p>No audio in the preview.</p>}
        {timing.audio.map((cue, index) => {
          const [start, end] = takeCueTimes(cue.startSec, cue.endSec);
          const [source] = takeCueTimes(cue.sourceInSec, cue.sourceInSec + (cue.endSec - cue.startSec));
          return <p key={index}>{cue.role} · {start}–{end} s<br />
            {(cue.clipId && readLabels.get(cue.clipId)) || cue.label || cue.path.split("/").at(-1)} from {source} s
            {cue.sourceSample !== null && <> · sample {cue.sourceSample}</>}
          </p>;
        })}
        {!!plan.unmeasuredAudio?.length && <p>Some scene sound is unmeasured and excluded from playback.</p>}
        {!footage && request(timing.pieces.map(piece => piece.clipId), timing.audio.some(item => item.role === "dialogue"))}
      </>}
    </>
  );
}
