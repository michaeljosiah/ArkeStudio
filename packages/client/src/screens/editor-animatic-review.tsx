import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  narrationFindings, openingFinding, pendingTopviewTake, turnFindings,
  isWorldImagePath, namedWithoutCitation, shotPlaces, takeCastPictures, takeRoomPicture, takeShotCast,
  effectiveAudioRole, filmReadingPlan, sceneDialogueGuides, type RehearsalLine, type SceneRecord, type TimelineClipCommand, type WorldBundle,
  performanceClipFrames, productionFrameRate, type FrameRate,
  orderedShots, performanceLineKey, performanceWords, readingSelectionConflict, resolvePerformanceLine, sameVoiceAssignment, wordDifferences,
  type animaticDecision, type approvedTakeRange, type finalSceneForReview, animaticDigest, retainedMediaPath, temporaryAudio, ulid,
  animaticContinuity, animaticPictureChanges, animaticScriptChanges, animaticSoundChanges, scoreCoverage, screenplayEntryShots,
  type AnimaticApproval, type AnimaticIssue, type AnimaticRange, type ProductionBundle, type RenderPlan,
} from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { scenePauseComparison } from "../components/return-conform-preview.js";
import { openActivityPanel } from "../lib/activity-panel.js";
import { send, useStoreSelector } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { usePlanAudio } from "../lib/plan-audio.js";
import { spanAt } from "../lib/cut-playback.js";
import { planSpans } from "../lib/plan-playback.js";
import { PreviewPictureLayers } from "../lib/preview-picture-layers.js";
import { useCutTransport } from "./editor-transport.js";
import { Audition, SoundApproval, type Listening } from "./editor-sound-approval.js";
import { GenerateLineSheet, RecordLineSheet, useLineReader } from "./scene-workspace/line-doors.js";

function DialogueGuide({ guide, disabled, onCommands }: {
  guide: ReturnType<typeof sceneDialogueGuides>[number];
  disabled: boolean;
  onCommands: NonNullable<ReviewProps["onCommands"]>;
}) {
  const [review, setReview] = useState(false);
  const { source, startFrame, durationFrames } = guide.clip;
  return <div role="group" aria-label="Set aside dialogue">
    <p>{source.label} · Cut frames {startFrame}–{startFrame + durationFrames - 1} · {guide.track}</p>
    {review ? <>
      <p>Move this recording to its own muted track. Other clips stay in place. Undo puts it back.</p>
      <Button size="sm" variant="ghost" onClick={() => setReview(false)}>Cancel</Button>
      <Button size="sm" disabled={disabled} onClick={() => onCommands(guide.commands(`cl_${ulid()}`), "Set aside dialogue guide")}>Move to muted track</Button>
    </> : <Button size="sm" variant="secondary" disabled={disabled} onClick={() => setReview(true)}>Set aside as guide</Button>}
  </div>;
}

/** Show the same reference choices before approval as the Take Score uses. */
const TakePreparation = memo(function TakePreparation({ world, production, scene }: { world: WorldBundle; production: ProductionBundle; scene: SceneRecord }) {
  const root = "/w/" + world.meta.worldId;
  const fromScene = `?attach=scene:${production.meta.id}:${scene.id}&film=Animatic`;
  const issues = new Map<string, React.ReactNode>();
  for (const shot of orderedShots(scene)) {
    const edit = <Link to={root + "/p/" + production.meta.id + "/scenes/" + scene.id + "/shots/" + shot.id}>Edit shot {shot.number}</Link>;
    const { visible } = takeShotCast(shot, world.sheets);
    const names = namedWithoutCitation(shot.description, world.sheets, visible).filter(item => item.sheet.type === "character");
    if (!shot.visualFacts && names.length) issues.set(shot.id, <>
      {edit} · {names.map(item => item.name).join(", ")} {names.length === 1 ? "is" : "are"} named but off screen.
      Use @ in the shot description to include anyone visible. Leave a voice off screen only if intended.
    </>);
    for (const id of shotPlaces(scene, shot, world.sheets)) {
      const { file, place, view } = takeRoomPicture(world, production.meta.id, scene, shot, id);
      if (view?.stale || !file || !isWorldImagePath(file)) issues.set("room:" + id, <>
        {view?.stale ? edit : <Link to={root + "/locations/" + id + "/reference" + fromScene}>{place?.name ?? "Location"}</Link>}
        {" "}· Choose a {view?.stale ? "current room view" : "room picture"}.
      </>);
    }
    for (const id of new Set([...visible, ...(!shot.visualFacts ? names.map(item => item.sheet.id) : [])])) {
      const { face, body, wardrobe, sheet } = takeCastPictures(world, production.meta.id, scene.id, shot, id);
      const needs = [!face && "main photo", !body && "body reference", !wardrobe && "costume"].filter(Boolean);
      if (needs.length) issues.set("cast:" + id + ":" + needs.join(), <>
        <Link to={root + "/cast/" + id + (face ? "/looks" : "/kit") + fromScene}>{sheet?.name ?? "Cast member"}</Link>
        {" "}· If visible, add {needs.join(", ")}. {(!body || !wardrobe) && "One full-length Costume look can be both the body reference and the film costume."}
      </>);
    }
  }
  return issues.size ? <section className="fy-take-prep" aria-label="Before ordering a take">
    <strong>Before ordering a take</strong>
    {Array.from(issues, ([key, item]) => <p key={key}>{item}</p>)}
  </section> : null;
});

type ReviewProps = {
  performancesOnly?: boolean;
  production: ProductionBundle;
  range: AnimaticRange | null;
  missingPictures?: boolean;
  incompleteAudio?: ReturnType<typeof temporaryAudio>;
  decision: ReturnType<typeof animaticDecision> | null;
  current: ReturnType<typeof approvedTakeRange>;
  mixRevision?: Extract<ReturnType<typeof finalSceneForReview>, { ok: true }>["mixRevision"];
  sceneId: string;
  worldId: string;
  disabled: boolean;
  sceneFrame: number | null;
  playing?: boolean;
  pauseCut?: () => void;
  onSeek: (seconds: number) => void;
  onCommands?: (commands: TimelineClipCommand[], label: string) => void;
  urlFor: (path: string) => string | null;
};

export function AnimaticReview({ production, range, missingPictures, incompleteAudio, decision: played, current, mixRevision, sceneId, worldId, disabled, sceneFrame, playing, pauseCut, urlFor, onSeek, onCommands, performancesOnly }: ReviewProps) {
  const decision = mixRevision?.decision ?? played;
  const pauses = (current ?? mixRevision)?.pauses;
  const history = production.animaticApprovals?.filter(item => item.sceneId === sceneId) ?? [];
  const latest = history.at(-1);
  const temporary = range ? temporaryAudio(production, range.plan) : incompleteAudio;
  const [selected, select] = useState("");
  const [message, setMessage] = useState("");
  const joins = useMemo(() => range ? animaticContinuity(production, range) : [], [production, range]);
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  useEffect(() => onEvent("animatic.result", result => {
    if (result.worldId !== worldId || result.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    setMessage(result.reason);
  }), [worldId]);
  const stems = range?.sources.filter(source => source.separated) ?? [];
  const approve = async (speechFree: { artifactId: string; hash: string }[]) => {
    if (!decision?.ok || mixRevision || pending.current || disabled) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    setMessage("");
    try {
      const expectedDigest = await animaticDigest(decision.snapshot);
      if (send({ kind: "approve-animatic", requestId, worldId, productionId: production.meta.id,
        ...(speechFree.length ? { speechFree } : {}),
        sceneId, expectedDigest, previousId: latest?.requestId ?? null })) return;
    } catch { /* Offline or no digest support. Leave review available. */ }
    pending.current = null;
    setBusy(false);
    setMessage("Reconnect to Studio to approve the saved scene.");
  };
  const record = history.find(item => item.requestId === selected);
  const [active, listen] = useState("");
  const hold = playing ? "Pause the Cut to listen." : record ? "Close the approval comparison to listen." : "";
  const world = useStoreSelector(store => store.state?.world);
  const scene = production.scenes.find(item => item.id === sceneId);
  const readings = useMemo(() => scene && world?.meta.worldId === worldId
    ? filmReadingPlan(production, scene, world.sheets) : null, [scene, world, worldId, production]);
  // An open recording or quote belongs to one speaker and one version of the words.
  const lineKey = (line: RehearsalLine) => JSON.stringify([worldId, production.meta.id, line.id, line.speakerSheetId, line.text]);
  const readingDisabled = disabled || busy || !!hold || !!active;
  // Start recording with missing pictures. Keep the same keyed
  // controls when the last picture arrives during a recording.
  const checks: { issue?: AnimaticIssue; line?: RehearsalLine | undefined; blockId?: string | undefined }[] =
    decision && !decision.ok && range ? decision.issues.map(issue => ({
      issue, line: issue.missingLine ? readings?.missing.get(issue.missingLine) : undefined, blockId: issue.unlinkedBlockId,
    })) : missingPictures && readings ? [
      ...Array.from(readings.missing.values(), line => ({ line })),
      ...Array.from(readings.unlinked.keys(), blockId => ({ blockId })),
    ] : [];
  const openLine = (blockId: string, hasIssue: boolean) => {
    const line = readings?.unlinked.get(blockId);
    if (!line) return null;
    return <>
      {!hasIssue && <>Link “{line.text.slice(0, 65)}” to a shot before choosing its reading. </>}
      <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}?view=score&block=${encodeURIComponent(blockId)}`}>
        Open dialogue {line.number} in Read
      </Link>
    </>;
  };
  const importedDialogue = decision && !decision.ok && range?.plan.audio.some(item => item.role === "dialogue");
  // Keep the route to the screenplay when the guide is set aside first.
  const mutedDialogue = range && production.timeline?.status === "ready" && production.timeline.timeline.tracks.some(track =>
    track.muted && track.clips.some(clip => clip.source.kind === "artifact" && effectiveAudioRole(track, clip) === "dialogue" &&
      clip.startFrame < range.endFrame && clip.startFrame + clip.durationFrames > range.startFrame));
  const guides = useMemo(() => importedDialogue && range && world?.meta.worldId === worldId
    ? sceneDialogueGuides(production, range, world.artifacts) : [], [importedDialogue, range, production, world, worldId]);
  const { opening, turns, narration } = useMemo(() => {
    if (!scene || !range?.slots[0]) return { opening: null, turns: [], narration: [] };
    return {
      opening: openingFinding(production, scene, range.slots[0].shotId),
      narration: narrationFindings(production, scene, { order: range.slots.map(slot => slot.shotId) }),
      turns: turnFindings(production, scene, { shotIds: new Set(range.slots.map(slot => slot.shotId)) }),
    };
  }, [production, range, scene]);
  return <section className="fy-taketiming__review" aria-label="Animatic approval">
    {performancesOnly ? <p>Record, import or generate each line. Listen before choosing a reading. Place selected readings together when ready.</p> :
      <strong>{current ? "Approved animatic" : latest ? "The scene has changed since approval" : "Review this scene"}</strong>}
    {temporary && temporary.length > 0 && <details>
      <summary>Temporary sound · {temporary.length} {temporary.length === 1 ? "clip" : "clips"}</summary>
      <p>These tracks play in the animatic. Replace or mute them, or clear Temporary track before delivery.</p>
      {temporary.map(({ name, startFrame, endFrame }, i) => <Button key={i} size="sm" variant="ghost"
        onClick={() => onSeek(startFrame / productionFrameRate(production.meta))}>
        {name} · Go to Cut {endFrame === startFrame + 1 ? `frame ${startFrame}` : `frames ${startFrame}–${endFrame - 1}`}
      </Button>)}
    </details>}
    {!!current?.replacements.size && <p>The Cut plays the selected footage. The Take Score keeps the approved picture references.</p>}
    {!current && latest && range?.slots.some(slot => !slot.still && !slot.path.startsWith("artifacts/")) && <p>
      Your approved version is saved. Only a verified return matching its Take Score can replace a drawing without a new review.
      Compare the approved version below before approving this edit.
    </p>}
    {mixRevision && <p>Final review uses the new mix and keeps the checked dialogue. New orders still need a matching animatic.</p>}
    {range && pauses?.map(({ clipId, approvedFrame, workingFrame, lastWord, changes }) =>
      <div key={`${clipId}:${approvedFrame}`} role="group" aria-label="Confirmed pause change">
        <strong>Confirmed pause change · Shot {range.slots.find(slot => slot.clipId === clipId)?.number}</strong>
        <p>{approvedFrame !== workingFrame && <>The first word moved from Cut frame {approvedFrame} to {workingFrame}. </>}
          {lastWord && (lastWord.approved === lastWord.working
            ? <>The end of the last word stayed at Cut frame {lastWord.working}. </>
            : <>The end of the last word moved from Cut frame {lastWord.approved} to {lastWord.working}. </>)}
          The approved animatic keeps the original reading.</p>
        {changes.map(pause => <p key={pause.side}>{scenePauseComparison(pause, "line")}</p>)}
        {approvedFrame !== workingFrame && <Button size="sm" variant="ghost" onClick={() => onSeek(workingFrame / range.plan.frameRate)}>
          Go to Cut frame {workingFrame}
        </Button>}
        {lastWord && <Button size="sm" variant="ghost" onClick={() => onSeek(lastWord.working / range.plan.frameRate)}>
          Go to Cut frame {lastWord.working}
        </Button>}
      </div>)}
    {(importedDialogue || mutedDialogue || missingPictures) && scene &&
      !scene.script?.blocks.some(block => block.kind === "dialogue") && screenplayEntryShots(production, scene).length > 0 &&
      <p><Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}?view=score`}>Open screenplay</Link>
        {" "}and choose Shot coverage → Add dialogue if this scene has spoken lines.
        {importedDialogue && " Keep the imported track for reference while you prepare the readings."}</p>}
    {!!checks.length && <ul aria-label="Animatic checks">{checks.map(({ issue, line, blockId }, index) =>
      <li key={line ? lineKey(line) : index}>
        {issue && range ? <>
          <Button size="sm" variant="ghost" onClick={() => onSeek(issue.startFrame / range.plan.frameRate)}>
            Go to scene frame {issue.startFrame - range.startFrame}
          </Button>{" "}
          Cut {issue.endFrame === issue.startFrame + 1 ? `frame ${issue.startFrame}` : `frames ${issue.startFrame}–${issue.endFrame - 1}`} · {issue.reason}{" "}
          {issue.shotId && <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}?view=storyboard&shot=${encodeURIComponent(issue.shotId)}`}>Open shot</Link>}
        </> : line && <>“{line.text}”</>}
        {blockId && openLine(blockId, !!issue)}
        {line && world && scene && <ReadingActions world={world} production={production} scene={scene} line={line} disabled={readingDisabled} />}
        {issue?.words && <WordCheck key={JSON.stringify([worldId, production.meta.id, issue.words])}
          words={issue.words} worldId={worldId} productionId={production.meta.id} disabled={disabled} />}
      </li>)}</ul>}
    {onCommands && guides.map(guide => <DialogueGuide key={JSON.stringify([worldId, production.meta.id, sceneId, guide.revision, guide.clip.id])}
      guide={guide} disabled={readingDisabled} onCommands={onCommands} />)}
    {decision && !decision.ok && range && !checks.length && <p>{decision.reason}</p>}
    {range && decision && decision.speechTrims.length > 0 && <ul aria-label="Trimmed speech">
      {decision.speechTrims.map(({ performanceId, reason, frames }) => <li key={performanceId}>
        {reason}{" "}
        {frames.map(frame => <Button key={frame} size="sm" variant="ghost" onClick={() => onSeek(frame / range.plan.frameRate)}>
          Go to Cut frame {frame}
        </Button>)}
      </li>)}
    </ul>}
    {opening && range && <p>
      Suggestion · {opening.message}{" "}
      <Button size="sm" variant="ghost" onClick={() => onSeek(range.startFrame / range.plan.frameRate)}>Go to opening</Button>{" "}
      <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}?view=storyboard&shot=${encodeURIComponent(opening.about)}`}>Open first shot</Link>
    </p>}
    {range && turns.map(note => {
      const slot = range.slots.find(item => item.shotId === note.shotId);
      return <p key={note.beat}>
        Suggestion · {note.message}{" "}
        {slot && <Button size="sm" variant="ghost" onClick={() => onSeek(slot.startFrame / range.plan.frameRate)}>
          Go to shot {slot.number}
        </Button>}{" "}
        <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}?view=score&beat=${note.beat}`}>Direct beat {note.beat}</Link>
      </p>;
    })}
    {range && narration.map(note => {
      const slot = range.slots.find(item => item.shotId === note.shotId);
      return <p key={note.message}>
        Suggestion · {note.message} “{note.text}”{" "}
        {slot && <Button size="sm" variant="ghost" onClick={() => onSeek(slot.startFrame / range.plan.frameRate)}>
          Go to shot {slot.number}
        </Button>}{" "}
        <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}?view=score`}>Check coverage in Score</Link>
      </p>;
    })}
    {range && joins.length > 0 && <ul aria-label="Continuity across cuts">
      {joins.map(({ before, after, moved }) => <li key={after.clipId}>
        <strong>Check continuity · Shots {before.number} and {after.number}</strong>
        <p>Cut frames {before.endFrame - 1}–{after.startFrame}</p>
        {moved.map(move => <p key={move.sheet}>@{move.sheet} · {move.ends} → {move.opens}</p>)}
        <p>Match the opening to the previous ending or mark a jump in time or place.</p>
        <Button size="sm" variant="ghost" onClick={() => onSeek(after.startFrame / range.plan.frameRate)}>
          Go to frame {after.startFrame}
        </Button>{" "}
        <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${sceneId}/shots/${after.shotId}`}>Edit shot {after.number}</Link>
      </li>)}
    </ul>}
    {decision?.ok && decision.wordExceptions.map(id => {
      const check = production.performanceWordChecks?.find(item => item.requestId === id);
      return check && <p key={id}>Kept despite “{check.comparison.observedText}” · {check.reason}</p>;
    })}
    {!performancesOnly && world && scene && <TakePreparation world={world} production={production} scene={scene} />}
    {!performancesOnly && latest && !current && <ScriptChanges record={latest} production={production} worldId={worldId} range={range} onSeek={onSeek} />}
    {latest && !current && range && <PictureChanges record={latest} range={range} onSeek={onSeek} />}
    {latest && !current && range && <SoundChanges record={latest} range={range} onSeek={onSeek} />}
    {!performancesOnly && latest && !current && <PendingTakes worldId={worldId} productionId={production.meta.id} sceneId={sceneId} range={range} />}
    <OtherReadings key={sceneId} production={production} sceneId={sceneId} worldId={worldId} disabled={disabled || busy}
      urlFor={urlFor} active={active} listen={listen} hold={hold} />
    {scene && world && !!readings?.retakes.length && <details open={performancesOnly}>
      <summary>{performancesOnly ? "Selected readings" : "Retake a line"}</summary>
      <p>A new reading goes to Other readings for review. The cast, selected reading and Cut stay as they are.</p>
      {active && <p>Close the audition before recording or requesting a quote.</p>}
      <ul>{readings.retakes.map(line => <li key={lineKey(line)}>
        <ReadingActions world={world} production={production} scene={scene} line={line} disabled={readingDisabled} retake />
      </li>)}</ul>
    </details>}
    {decision?.ok && range && decision.readings.length > 0 && <details>
      <summary>Measure dialogue pauses</summary>
      {!!pauses?.length && <p>These measurements describe the approved readings. The Cut plays the confirmed changes above.</p>}
      <p>Measure the first and last words locally to compare pauses with a returned take. This is optional and leaves approval unchanged.</p>
      {decision.readings.map(({ label, measured, ...words }) => <div key={words.performanceId}>
        {label}
        {measured ? <>
          {measured.pauseFrames !== undefined && <> · Pause before this line · {measured.pauseFrames} {measured.pauseFrames === 1 ? "frame" : "frames"}</>}
          {" "}<Button size="sm" variant="ghost" onClick={() => onSeek(measured.startFrame / range.plan.frameRate)}>
            {measured.clipped ? "Review cue at frame " + measured.startFrame : `Cut frames ${measured.startFrame}–${measured.endFrame - 1}`}
          </Button>
        </> : <WordCheck words={words} measureTiming
          worldId={worldId} productionId={production.meta.id} disabled={disabled} />}
      </div>)}
    </details>}
    {decision?.ok && !current && !mixRevision && range && <>
      <p>Watch the saved Cut first. Approval keeps this screenplay, picture and sound together. It spends no credits.</p>
      <SoundApproval key={JSON.stringify([worldId, sceneId, stems])} sources={stems} range={range}
        active={active} listen={listen} hold={hold}
        urlFor={urlFor} onSeek={onSeek} approve={approve} busy={busy} disabled={disabled} />
    </>}
    {message && <p role="status">{message}</p>}
    {!performancesOnly && !!history.length && <select aria-label="Compare approved animatic" value={selected} onChange={event => select(event.target.value)}>
      <option value="">Compare a previous approval…</option>
      {history.map((item, index) => <option key={item.requestId} value={item.requestId}>Version {index + 1} · {new Date(item.approvedAt).toLocaleString()}</option>)}
    </select>}
    {record && <Baseline key={record.requestId} record={record} urlFor={urlFor} cutPlaying={!!playing} pauseCut={pauseCut}
      sceneFrame={sceneFrame} />}
  </section>;
}

type ChangeProps = {
  record: AnimaticApproval; range: AnimaticRange; onSeek: (seconds: number) => void;
};

function ScriptChanges({ record, production, worldId, range, onSeek }:
  Pick<ReviewProps, "production" | "worldId" | "range" | "onSeek"> & { record: AnimaticApproval }) {
  const scene = production.scenes.find(item => item.id === record.sceneId);
  const sheets = useStoreSelector(store => store.state?.world?.sheets);
  const changes = useMemo(() => scene && animaticScriptChanges(record, scene), [record, scene]);
  if (!scene || !changes) return <p>Screenplay comparison unavailable. Check the scene in Score before approving again.</p>;
  if (!changes.length) return null;
  const coverage = scoreCoverage(scene);
  const describe = (line: NonNullable<(typeof changes)[number]["after"]>) => {
    const name = line.kind === "action" ? "Action" : sheets?.find(sheet => sheet.id === line.speaker)?.name ?? line.speaker ?? "Missing speaker";
    return `${line.number} · ${name} · ${line.text}`;
  };
  return <details>
    <summary>Screenplay changes since approval · {changes.length}</summary>
    <ul aria-label="Screenplay changes">
      {changes.map(({ id, before, after, reasons }) => <li key={id}>
        <strong>{reasons.join(" · ")}</strong>
        {before && <p>Approved · {describe(before)}</p>}
        {after && <p>Now · {describe(after)}</p>}
        {range?.slots.filter(slot => coverage.get(id)?.some(link => link.shot.id === slot.shotId)).map(slot =>
          <Button key={slot.clipId} size="sm" variant="ghost" onClick={() => onSeek(slot.startFrame / range.plan.frameRate)}>
            Shot {slot.number} · Go to Cut frame {slot.startFrame}
          </Button>)}
      </li>)}
    </ul>
    <Link to={`/w/${worldId}/p/${production.meta.id}/scenes/${scene.id}?view=score`}>Check coverage in Score</Link>
  </details>;
}

function SoundChanges({ record, range, onSeek }: ChangeProps) {
  const changes = useMemo(() => animaticSoundChanges(record, range), [record, range]);
  if (!changes) return <p>Sound details unavailable. Compare the previous approval before approving again.</p>;
  const { cues, mix } = changes;
  if (!cues.length && !mix.length) return null;
  const settings = {
    speechFirst: ["Speech first", ""], duckingDb: ["Ducking", " dB"], lookAheadMs: ["Look ahead", " ms"],
    releaseMs: ["Release", " ms"], limiterCeilingDb: ["Limiter ceiling", " dB"], targetLufs: ["Target loudness", " LUFS"],
  } as const;
  const value = (item: boolean | number | undefined, unit: string) =>
    item === undefined ? "Off" : typeof item === "number" ? item + unit : item ? "On" : "Off";
  const describe = (item: NonNullable<(typeof cues)[number]["after"]>) => {
    const file = item.path.split("/").at(-1);
    const id = item.hash?.replace(/^sha256:/, "").slice(0, 8) ?? item.sourceId;
    const trim = item.sourceInSec ? ` · From ${item.sourceInSec.toFixed(3)} s` : "";
    return `${item.label} · ${item.role} · ${file} · ${id} · Scene frames ${item.start}–${item.end - 1} at ${item.fps} fps · ${item.gainDb} dB${trim}`;
  };
  return <details>
    <summary>Sound changes since approval · {cues.length + mix.length}</summary>
    <ul aria-label="Sound changes">
      {cues.map(({ key, before, after, reasons }) => <li key={key}>
        <strong>{reasons.join(" · ")}</strong>
        {before && <p>Approved · {describe(before)}</p>}
        {after && <>
          <p>Now · {describe(after)}</p>
          <Button variant="ghost" size="sm" onClick={() => onSeek((range.startFrame + after.start) / after.fps)}>
            Go to Cut frame {range.startFrame + after.start}
          </Button>
        </>}
      </li>)}
      {mix.map(({ key, before, after }) => {
        const [label, unit] = settings[key];
        return <li key={key}>{label} · {value(before, unit)} → {value(after, unit)}</li>;
      })}
    </ul>
  </details>;
}

function PictureChanges({ record, range, onSeek }: ChangeProps) {
  const changes = useMemo(() => animaticPictureChanges(record, range), [record, range]);
  if (!changes) return <p>Picture details unavailable. Compare the previous approval before approving again.</p>;
  if (!changes.length) return null;
  const windowText = (item: NonNullable<(typeof changes)[number]["after"]>, picture: boolean) => {
    const file = picture ? ` · ${item.path.split("/").at(-1)} · ${item.hash?.replace(/^sha256:/, "").slice(0, 8) ?? item.sourceId}` : "";
    const trim = item.sourceInSec ? ` · From ${item.sourceInSec.toFixed(3)} s` : "";
    return `Shot ${item.number} · ${item.kind}${file} · Scene frames ${item.start}–${item.end - 1} at ${item.fps} fps${trim}`;
  };
  return <details>
    <summary>Picture changes since approval · {changes.length}</summary>
    <ul aria-label="Picture changes">{changes.map(({ key, before, after, reasons }) => <li key={key}>
      <strong>{reasons.join(" · ")}</strong>
      {before && <p>Approved · {windowText(before, reasons.includes("Picture"))}</p>}
      {after && <>
        <p>Now · {windowText(after, reasons.includes("Picture"))}</p>
        <Button variant="ghost" size="sm" onClick={() => onSeek((range.startFrame + after.start) / after.fps)}>
          Go to Cut frame {range.startFrame + after.start}
        </Button>
      </>}
    </li>)}</ul>
  </details>;
}

/** Reapproval cannot cancel an order or settle an uncertain charge. The
 * queue summary identifies the scene without exposing the sealed prompt. */
function PendingTakes({ worldId, productionId, sceneId, range }: {
  worldId: string; productionId: string; sceneId: string; range: AnimaticRange | null;
}) {
  const jobs = useStoreSelector(store => store.state?.app.jobs);
  const pending = jobs?.filter(job => {
    if (job.worldId !== worldId || job.productionId !== productionId || !pendingTopviewTake(job)) return false;
    const source = job.params?.provenance as { sceneId?: unknown } | undefined;
    return source?.sceneId === sceneId;
  });
  if (!pending?.length) return null;
  return <section aria-label="Pending scene takes">
    <strong>Topview work for this scene</strong>
    <p>A new approval won’t cancel earlier orders. Check their status and charges in Activity before ordering again.</p>
    <ul>{pending.map(job => {
      const orders = job.topviewRanges?.length
        ? job.topviewRanges.map(ordered => ({ shotId: ordered.shotId, ordered }))
        : [...new Set(job.target.coversShots)].map(shotId => ({ shotId, ordered: undefined }));
      const status = job.cancellationUncertain || job.status === "needs-reconciliation" ? "Check outcome and charge"
        : job.finalization?.status === "pending" ? "Preparing result" : job.status;
      return <li key={job.id}>
        {status} · <code>{job.id}</code>
        {orders.map(({ shotId, ordered }) => {
          const matches = range?.slots.filter(slot => slot.shotId === shotId && (!ordered || slot.clipId === ordered.clipId));
          const clip = matches?.length === 1 ? matches[0] : undefined;
          return <p key={ordered?.clipId ?? shotId}>
            {clip ? "Shot " + clip.number : shotId}
            {ordered && <> · Approved frames {ordered.startFrame}–{ordered.endFrame - 1}</>}
            {clip ? <> · Current Cut frames {clip.startFrame}–{clip.endFrame - 1}</> : " · Current range unavailable"}
          </p>;
        })}
      </li>;
    })}</ul>
    <Button size="sm" variant="outline" onClick={() => openActivityPanel("inbox")}>Check Activity</Button>
  </section>;
}

function readingPosition(scene: SceneRecord, shot: ReturnType<typeof orderedShots>[number], blockId?: string) {
  const lines = scene.script?.blocks.filter(block => block.kind === "dialogue" && block.text.trim() &&
    shot.covers?.some(cover => cover.blockId === block.id)) ?? [];
  return "Shot " + shot.number + (lines.length > 1 ? " · Line " + (lines.findIndex(block => block.id === blockId) + 1) : "");
}

const LineVoiceDialog = lazy(() => import("./character-voice.js").then(module => ({ default: module.LineVoiceDialog })));

const ReadingActions = memo(function ReadingActions({ world, production, scene, line, disabled, retake }: {
  world: WorldBundle; production: ProductionBundle; scene: SceneRecord; line: RehearsalLine; disabled: boolean; retake?: boolean;
}) {
  const sheet = world.sheets.find(item => item.id === line.speakerSheetId);
  const model = useLineReader(world, sheet);
  const connected = useStoreSelector(store => store.connection === "open");
  const [open, setOpen] = useState<"record" | "generate" | "voice" | null>(null);
  const close = useCallback(() => setOpen(null), []);
  useEffect(() => {
    if (open === "voice" && (sheet?.voice || disabled || !connected)) close();
  }, [open, sheet?.voice, disabled, connected, close]);
  const shot = orderedShots(scene).find(item => item.id === line.shotId);
  if (!sheet || !shot) return null;
  const review = sheet.name + " · " + readingPosition(scene, shot, line.blockId);
  const props = { world, production, scene, sheet, review, lines: [{ ...line, number: shot.number }], onClose: close };
  return <div role="group" aria-label={review}>
    {review}{retake && <p>“{line.text}”</p>}{" "}
    <Button size="sm" variant="ghost" disabled={disabled || !connected} onClick={() => setOpen("record")}>{retake ? "Record again" : "Record a line"}</Button>
    {model && <Button size="sm" variant="ghost" disabled={disabled || !connected} onClick={() => setOpen("generate")}>{retake ? "Generate again" : "Generate a line"}</Button>}
    {!model && <p>{sheet.voice ? "This voice is unavailable." : "To generate a line, assign a voice for this character across the world."}{" "}
      {!sheet.voice && <Button size="sm" variant="secondary" disabled={disabled || !connected} onClick={() => setOpen("voice")}>
        Choose {sheet.name}’s voice
      </Button>}{" "}
      <Link to={`/w/${world.meta.worldId}/cast/${sheet.id}/voice`}>{sheet.name}’s voice settings</Link>
    </p>}
    {open === "voice" && !sheet.voice && <Suspense fallback={<span role="status">Opening voices…</span>}>
      <LineVoiceDialog world={world} sheet={sheet} onClose={close} />
    </Suspense>}
    {open === "record" && <RecordLineSheet {...props} />}
    {open === "generate" && model && <GenerateLineSheet {...props} model={model} />}
  </div>;
});

function recordingLength(seconds: number | null | undefined, rate: FrameRate) {
  if (!seconds || seconds <= 0) return "Length unknown";
  const frames = performanceClipFrames(seconds, rate);
  return `${seconds.toFixed(3)} s · ${frames} ${frames === 1 ? "frame" : "frames"}`;
}

const OtherReadings = memo(function OtherReadings({ production, sceneId, worldId, disabled, urlFor, active, listen, hold }:
  Listening & Pick<ReviewProps, "production" | "sceneId" | "worldId" | "disabled" | "urlFor">) {
  const sheets = useStoreSelector(store => store.state?.world?.sheets);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  useEffect(() => onEvent("performance.result", result => {
    if (result.worldId !== worldId || result.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    setNotice(result.status === "reviewed" ? "Reading selected. Choose Place selected readings to add it to the Cut. To replace an existing line, open Library → Audio."
      : result.reason ?? result.status);
  }), [worldId]);
  const scene = production.scenes.find(item => item.id === sceneId);
  if (!scene) return null;
  const shots = orderedShots(scene);
  const { reviews, selections, reviewHash, selectionHash } = production.performanceReview;
  function choose(performanceId: string, textHash: string, hash: string | null, exceptionId?: string) {
    if (!hash || disabled || pending.current) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    setNotice("");
    if (send({ kind: "review-performance", worldId, productionId: production.meta.id, requestId, decision: "accept",
      performanceId, expectedReviewHash: reviewHash, expectedSelectionHash: selectionHash,
      checkedReading: { hash, textHash, ...(exceptionId ? { exceptionId } : {}) } })) {
      listen("");
      return;
    }
    pending.current = null;
    setBusy(false);
    setNotice("Reconnect to Studio to choose this reading.");
  }
  const rate = production.timeline?.status === "ready" ? production.timeline.timeline.frameRate : productionFrameRate(production.meta);
  const recordings = new Map(production.performances.map(read => [read.id, read]));
  const items = production.performances.flatMap(read => {
    const target = read.target;
    if (target.productionId !== production.meta.id || target.sceneId !== sceneId) return [];
    const selected = selections[performanceLineKey(target)]?.performanceId ?? null;
    if (selected === read.id || reviews.findLast(item => item.performanceId === read.id)?.decision === "reject") return [];
    const sheet = sheets?.find(item => item.id === target.speakerSheetId);
    if (read.kind !== "scratch" && !sameVoiceAssignment(sheet?.voice, read.voiceAssignment)) return [];
    const line = resolvePerformanceLine(scene, target.shotId, target.blockId);
    if (!line.ok || line.speakerSheetId !== target.speakerSheetId || line.blockId !== target.blockId) return [];
    const words = performanceWords(read, line.text, production.performanceWordChecks);
    if (words.status === "stale") return [];
    const conflict = readingSelectionConflict(scene, target, selections);
    const shot = shots.find(item => item.id === target.shotId)!;
    const speaker = sheet?.name ?? target.speakerSheetId;
    const source = read.kind === "scratch" ? "Recording" : read.kind === "generated-tts" ? "Generated voice" : "Converted voice";
    return [<li key={read.id}>
      {readingPosition(scene, shot, target.blockId)} · {speaker} · “{line.text}”
      <p>{source} · {new Date(read.createdAt).toLocaleString()}</p>
      <p>Whole recording · {recordingLength(read.provenance.outputTechnical.durationSec, rate)}
        {selected && <><br />Selected recording · {recordingLength(recordings.get(selected)?.provenance.outputTechnical.durationSec, rate)}</>}
      </p>
      {words.status === "unchecked" && <WordCheck worldId={worldId} productionId={production.meta.id}
        disabled={disabled || busy} alternateFor={selected}
        {...(!hold && active !== read.id && { onListen: () => listen(read.id) })} words={{ performanceId: read.id, expectedHash: read.provenance.outputHash,
          expectedTextHash: target.authoredTextHash }} />}
      {words.status === "mismatch" && <p>Transcript “{words.comparison.observedText}”. {wordDifferences(words)}</p>}
      {words.status === "match" && <p>Transcript matches the script. Listen for missed or repeated words.</p>}
      {words.status === "exception" && <p>Reviewed exception · {words.check.reason}</p>}
      {words.status === "unavailable" && <p>No usable word comparison.</p>}
      {conflict && <p>{conflict}</p>}
      {hold ? null : active !== read.id
        ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => listen(read.id)}>Hear reading</Button>
        : <>
          <Audition key={JSON.stringify([read.provenance.outputHash, target.authoredTextHash, selectionHash, reviewHash,
            words.status === "exception" ? words.check.requestId : null])}
            label="Alternate reading" startOnLoad hash={read.provenance.outputHash}
            url={urlFor(`productions/${production.meta.id}/performances/${read.id}/${read.file}`)}>
            {heard => !conflict && (words.status === "match" || words.status === "exception") && <>
              <p role="status">{heard ? "Ready to choose. Check that the line was spoken once, in order." : "Play the full reading at normal speed to enable Choose for this line."}</p>
              <Button size="sm" disabled={disabled || busy || !heard}
                onClick={() => choose(read.id, target.authoredTextHash, heard,
                  words.status === "exception" ? words.check.requestId : undefined)}>Choose for this line</Button>
            </>}
          </Audition>
          <Button size="sm" variant="ghost" onClick={() => listen("")}>Close audition</Button>
        </>}
    </li>];
  });
  return <>
    {notice && <p role="status">{notice}</p>}
    {!!items.length && <details open={items.length <= 2} onToggle={event => {
      if (!event.currentTarget.open && active.startsWith("pf_")) listen("");
    }}>
      <summary>Other readings ({items.length})</summary>
      <p>Check words before choosing a reading. This leaves the selected reading and the Cut unchanged.</p>
      {hold && <p>{hold}</p>}
      <ul>{items}</ul>
    </details>}
  </>;
});

function WordCheck({ words, worldId, productionId, disabled, measureTiming, alternateFor, onListen }: {
  onListen?: () => void;
  alternateFor?: string | null;
  measureTiming?: true;
  words: NonNullable<AnimaticIssue["words"]>; worldId: string; productionId: string; disabled: boolean;
}) {
  const { transcript, ...target } = words;
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  useEffect(() => onEvent("performance.result", result => {
    if (result.worldId !== worldId || result.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    setNotice(result.reason ?? result.status);
  }), [worldId]);
  const check = async () => {
    if (pending.current || disabled || (transcript && !reason.trim())) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    setNotice("");
    try {
      if (send({ kind: "check-performance-words", worldId, productionId, requestId, ...target,
        ...(alternateFor !== undefined ? { alternateFor } : {}),
        ...(measureTiming ? { measureTiming } : {}),
        ...(transcript ? { exception: { expectedTranscriptHash: await animaticDigest(transcript), reason: reason.trim() } } : {}) })) {
        onListen?.();
        return;
      }
    } catch { /* Keep the typed reason on a failed send. */ }
    pending.current = null;
    setBusy(false);
    setNotice("Reconnect to Studio to check this recording.");
  };
  return <div>
    {transcript && <>
      <p>Transcript “{transcript}”</p>
      <p>Listen on the Cut. Choose another reading, or explain what the transcriber got wrong.</p>
      <label>Reason for exception <input value={reason} maxLength={1000} disabled={busy || disabled}
        onChange={event => setReason(event.currentTarget.value)} /></label>{" "}
    </>}
    <Button size="sm" variant="ghost" disabled={busy || disabled || (!!transcript && !reason.trim())} onClick={check}>
      {busy ? "Checking…" : measureTiming ? "Measure speech locally" : transcript ? "Keep with exception"
        : onListen ? "Check words locally and listen" : "Check words locally"}
    </Button>
    {notice && <p role="status">{notice}</p>}
  </div>;
}

/** Resolve only the retained copies. Replacing or removing an original cannot silently
 * change a previous comparison. The full mix runs through the Cut's audio monitor. */
function Baseline({ record, urlFor, sceneFrame, cutPlaying, pauseCut }: {
  record: AnimaticApproval; urlFor: ReviewProps["urlFor"]; sceneFrame: number | null;
  cutPlaying: boolean; pauseCut: ReviewProps["pauseCut"];
}) {
  const plan = useMemo(() => (JSON.parse(record.snapshot) as { plan: RenderPlan }).plan, [record]);
  const transport = useCutTransport(plan.totalSec);
  const retained = useCallback((path: string) => {
    const copy = retainedMediaPath(record, path);
    return copy ? urlFor(copy) : null;
  }, [record, urlFor]);
  // Only one mix should be audible. A return to the Cut leaves the comparison
  // paused at its own frame, even when the Cut stops again.
  const { setPlaying, timeRef, discontinuityRef } = transport;
  const [failed, setFailed] = useState(false);
  const missing = useMemo(() => plan.audio.some(item => !retained(item.path)), [plan, retained]);
  const unavailable = failed || missing;
  const playing = transport.playing && !cutPlaying && !unavailable;
  useEffect(() => { if (cutPlaying || unavailable) setPlaying(false); }, [cutPlaying, unavailable, setPlaying]);
  usePlanAudio({ plan, playing, timeRef, discontinuityRef, urlFor: retained, onMediaError: () => setFailed(true) });
  const last = Math.max(0, plan.totalSec - 1 / plan.frameRate);
  const host = useRef<HTMLSpanElement>(null);
  const spans = useMemo(() => planSpans(plan), [plan]);
  const pausedAt = playing ? null : transport.time;
  useEffect(() => {
    if (!host.current) return;
    const layers = new PreviewPictureLayers(host.current, retained);
    let animation: number | undefined;
    const ready = () => paint(performance.now());
    const paint = (now: number) => {
      const at = Math.min(last, timeRef.current);
      layers.paint(spanAt(spans, at), undefined, "fy-cutviewer__video", at, playing, now, discontinuityRef?.current, ready);
    };
    const tick = (now: number) => { paint(now); animation = requestAnimationFrame(tick); };
    ready();
    if (playing && typeof requestAnimationFrame === "function") animation = requestAnimationFrame(tick);
    return () => {
      if (animation !== undefined) cancelAnimationFrame(animation);
      layers.destroy();
    };
  }, [spans, retained, last, playing, timeRef, discontinuityRef, pausedAt]);
  const source = spanAt(spans, Math.min(last, transport.time))?.path;
  return <>
    <span ref={host} className="fy-taketiming__baseline" role="group" aria-label="Approved picture" />
    {(!source || !retained(source)) && <p>Picture unavailable</p>}
    {unavailable && <p role="alert">Approved sound unavailable. Check the saved audio files and reopen this comparison.</p>}
    <span>Approved frame {Math.round(Math.min(last, transport.time) * plan.frameRate)}</span>
    <Button variant="secondary" size="sm" disabled={unavailable} onClick={() => {
      if (!playing && cutPlaying) pauseCut?.();
      if (!playing && transport.time >= last) transport.seek(0);
      setPlaying(!playing);
    }}>{playing ? "Pause approval" : "Play approval"}</Button>
    <Button size="sm" variant="ghost" disabled={sceneFrame === null || sceneFrame / plan.frameRate > last + 1e-6}
      onClick={() => { if (sceneFrame !== null) { transport.setPlaying(false); transport.seek(sceneFrame / plan.frameRate); } }}>Match Cut frame</Button>
  </>;
}
