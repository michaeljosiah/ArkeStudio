import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { castCompositionMatches, creditText, dialogueRequestIssue, isStagePicture, matchesSentTake, remakeDifference, takeCueTimes, takeMediaInputs, takeReferencePieces, takeRequestChanges, takeSizes, ulid, type AnimaticApproval, type AnimaticRange,
  resolvePerformanceLine, sha256Hex, type ChatTakeScore, type DomainEvent, type TakeBinding, type TakeRequest, type TopviewDecision, type TopviewQuote } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { send, useConnection, useStoreSelector } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { CompositionMatch, TopviewApproval } from "./editor-topview.js";
import { useTakePreviews } from "./take-previews.js";

type Inspection = Extract<DomainEvent, { type: "take-score.result" }>["result"];

function useTakeRoute() {
  return useStoreSelector(store => store.state?.app.manifest?.takeRoutes?.[0]);
}

export function MakeFinal({ record, request, worldId, urlFor, previousLikenesses }: {
  record: AnimaticApproval; request: TakeRequest; worldId: string; urlFor: (path: string) => string | null;
  previousLikenesses?: string[] | undefined;
}) {
  const [open, setOpen] = useState(false);
  const connected = useConnection() === "open";
  const sizes = useTakeRoute()?.resolutions;
  if (isRemoteSession() || !sizes || !takeSizes(sizes, request.resolution).length) return null;
  return <div className="fy-taketiming">
    <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Close remake" : "Make final"}
    </Button>
    {open && !connected && <p role="status">Reconnect and check Activity before trying again.</p>}
    {open && <>
      <p>Remake the whole {request.resolution}p take. A new generation can change the performance.
        The original stays on file. To enlarge the same frames, use Upscale where available.</p>
      <TakeRequestPanel record={record} clipIds={request.pieces.map(piece => piece.clipId)} remake={request} previousLikenesses={previousLikenesses}
        worldId={worldId} urlFor={urlFor} disabled={!connected} />
    </>}
  </div>;
}

type Cut = {
  slots: readonly Pick<AnimaticRange["slots"][number], "clipId" | "shotId" | "number" | "startFrame" | "endFrame">[];
  onSeek: (seconds: number) => void;
};

/** The sealed request can outlive a change to an earlier scene. Use the
 * current slot for navigation and the request for every displayed cue. */
function ScoreTiming({ score, worldId, cut, sent }: { score: TakeRequest; worldId: string; cut?: Cut; sent?: boolean }) {
  // Whereabouts are a local check against the current shot. They never
  // belong to a provider request or to the record of an earlier order.
  const production = useStoreSelector(store => {
    const world = store.state?.world;
    if (sent || world?.meta.worldId !== worldId) return;
    return world.productions.find(item => item.meta.id === score.productionId);
  });
  const scene = production?.scenes.find(item => item.id === score.sceneId);
  const shots = scene && "shots" in scene ? scene.shots : undefined;
  // A reaction can show another shot and one guide file can carry several
  // readings. Follow the recorded line only while its authoring source matches.
  const sourceShot = (performanceId: string) => {
    if (!cut || !scene || !("shots" in scene)) return;
    const target = production?.performances.find(read => read.id === performanceId)?.target;
    if (target?.sceneId !== scene.id || target.productionId !== score.productionId) return;
    const line = resolvePerformanceLine(scene, target.shotId, target.blockId);
    if (!line.ok || line.speakerSheetId !== target.speakerSheetId || "sha256:" + sha256Hex(line.text) !== target.authoredTextHash) return;
    return shots?.find(shot => shot.id === target.shotId);
  };
  const slotFor = (piece: TakeRequest["pieces"][number]) =>
    cut?.slots.find(item => item.clipId === piece.clipId && item.shotId === piece.shotId);
  return <>
    {score.pieces.map((piece, index) => {
      const slot = slotFor(piece);
      const notes = shots?.find(shot => shot.id === piece.shotId)?.whereabouts;
      const opens = notes?.opens?.trim(), ends = notes?.ends?.trim();
      const override = score.promptOverrides?.find(item => item.clipId === piece.clipId);
      const previous = score.pieces[index - 1];
      const gapStart = previous && previous.sceneStart + previous.takeEnd - previous.takeStart;
      return <div key={piece.clipId}>
        {gapStart !== undefined && gapStart < piece.sceneStart && <p>
          {gapStart + 1 === piece.sceneStart ? `Scene frame ${gapStart} stays` : `Scene frames ${gapStart}–${piece.sceneStart - 1} stay`} in the Cut between these shots.
        </p>}
        {cut && slot ? <div className="fy-taketiming__piece">
          <Button size="sm" variant="ghost" onClick={() => cut.onSeek(slot.startFrame / score.frameRate)}>Go to shot {slot.number}</Button>
          <Link to={`/w/${worldId}/p/${score.productionId}/scenes/${score.sceneId}/shots/${slot.shotId}`}>Edit shot {slot.number}</Link>
        </div> : <strong>Shot {index + 1} in take</strong>}
        <p>Take frames {piece.takeStart}–{piece.takeEnd - 1} · Scene frames {piece.sceneStart}–{piece.sceneStart + piece.takeEnd - piece.takeStart - 1}</p>
        {cut && slot && <p>Cut frames {slot.startFrame}–{slot.endFrame - 1}</p>}
        {(opens || ends || notes?.jump) && <div className="fy-taketiming__positions">
          <strong>Continuity · Local only</strong>
          {notes?.jump && <p>Intentional jump in time or place</p>}
          {opens && <p>Opens · {opens}</p>}
          {ends && <p>Ends · {ends}</p>}
        </div>}
        {override && <p><strong>Manual video prompt</strong>
          {override.staleSheets.map(sheet => <span key={sheet.sheetId}> · {sheet.sheetId} changed from v{sheet.from} to v{sheet.to}</span>)}
          {!sent && override.staleSheets.length > 0 && " · Check the prompt against the newer sheets before pricing."}
        </p>}
        {sent && <p>Approved Cut frames {piece.startFrame}–{piece.endFrame - 1}</p>}
      </div>;
    })}
    {score.dialogueCues?.map((cue, index) => {
      // A saved order may predate the fix for a cue rounded to the end of a take.
      const first = Math.min(cue.startFrame, score.durationFrames - 1);
      const last = Math.max(first, cue.endFrame - 1);
      const { direction } = cue;
      const guide = cue.guide ?? cue.localMaster;
      const short = guide && (guide.sourceOutSec - guide.sourceInSec) * score.frameRate < 1 - 1e-9;
      // Non-neighbouring shots can be consecutive on the take clock.
      const piece = score.pieces.find(item => item.takeStart <= first && first < item.takeEnd);
      const slot = piece && slotFor(piece);
      const source = sourceShot(cue.performanceId);
      return <div key={index}>
        <p><strong>{cue.speaker}</strong> · {cue.wholeReading ? "Full line" : "Excerpt"} · {short && "Less than one frame · "}
          {first === last ? `Take frame ${first}` : `Take frames ${first}–${last}`}</p>
        <p>“{cue.text}”</p>
        {direction && <div className="fy-taketiming__acting">
          <strong>Direction for {direction.shots.length === 1 ? "shot" : "shots"} {direction.shots.join(", ")}</strong>
          {direction.playing && <p>Playing · {direction.playing}</p>}
          {direction.body && <p>Body · {direction.body}</p>}
          {direction.eyes && <p>Eyes · {direction.eyes}</p>}
          {direction.listener && <p>Listener · {direction.listener}</p>}
        </div>}
        {guide && <p>{cue.guide?.name ?? "Local master"} · {takeCueTimes(guide.sourceInSec, guide.sourceOutSec).join("–")} s
          {guide.startSample !== null && guide.endSample !== null && guide.endSample > guide.startSample &&
            (guide.endSample === guide.startSample + 1 ? ` · Sample ${guide.startSample}` : ` · Samples ${guide.startSample}–${guide.endSample - 1}`)}</p>}
        {cut && piece && slot && <div className="fy-taketiming__piece">
          <Button size="sm" variant="ghost" aria-label={`Go to ${cue.speaker}’s cue at take frame ${first}`}
            onClick={() => cut.onSeek((slot.startFrame + first - piece.takeStart) / score.frameRate)}>
            Go to cue
          </Button>
          {source && <Link to={`/w/${worldId}/p/${score.productionId}/scenes/${score.sceneId}/shots/${source.id}?view=direction`}>
            Edit direction in shot {source.number}
          </Link>}
        </div>}
      </div>;
    })}
  </>;
}

function ReferenceUse({ score, binding, shots }: { score: TakeRequest; binding: TakeBinding; shots?: readonly { id: string; number: number }[] }) {
  const shotName = (id: string) => {
    const shot = shots?.find(item => item.id === id);
    if (shot) return "Shot " + shot.number;
    const index = score.pieces.findIndex(piece => piece.shotId === id);
    return index < 0 ? "another shot" : "Shot " + (index + 1) + " in take";
  };
  const shot = (binding.role === "guide" ? "Recorded for " : "") + shotName(binding.shotId);
  const room = binding.role !== "room" ? "" : binding.viewId ? " · View" : binding.lookId ? " · Plate" : "";
  const look = binding.role === "wardrobe" ? " · Costume" : binding.role === "body" ? " · Body reference" : "";
  const playback = binding.playsIn ? " · Plays over " + binding.playsIn.map(shotName).join(", ") : "";
  const frames = takeReferencePieces(score.pieces, binding).map(piece => piece.takeStart + "–" + (piece.takeEnd - 1));
  const picture = frames.length ? " · Take picture frames " + frames.join(", ") : "";
  const label = `${binding.role} · ${binding.subject}${room}${look} · ${shot}${playback}${picture}`;
  const prop = binding.propState;
  if (binding.role !== "prop" || !prop) return <p>{label}</p>;
  return <details>
    <summary>{label} · Prop IDs</summary>
    <p>Prop · {prop.propId}</p>
    {prop.stateId && <p>State · {prop.stateId}</p>}
    {prop.referenceId && <p>Reference · {prop.referenceId}</p>}
  </details>;
}

function ScorePlan({ score }: { score: TakeRequest }) {
  // HappyWan starts on frame zero. Whole-second rounding adds only a tail.
  const { durationFrames: frames, tailFrames: tail } = score;
  const trim = tail === 1 ? `Trim the last frame (${frames}).` : `Trim ${tail} frames from the end (${frames}–${frames + tail - 1}).`;
  return <>
    <p>Keep {frames} {frames === 1 ? "frame" : "frames"} ({(frames / score.frameRate).toFixed(3)} s).{" "}
      {tail === 0 ? "No spare frames at either end." : "No spare frames at the start. " + trim}
    </p>
    <p>{score.sound === "local-master" ? "Voice recordings stay local. Mute the return and check the picture against the Cut’s master sound."
      : score.sound === "checked-return-or-master"
      ? "Request spoken dialogue. Keep the master until you check the returned words and timing and choose the take’s sound."
      : "Mute the return and keep the Cut’s master sound."} Voice matching is unverified.</p>
  </>;
}

/** The saved order can outlive both the approval media and the live
 * references. Never illustrate it with today's files or price. */
export function SentTakeScore({ decision }: { decision: TopviewDecision }) {
  const { request: score, quote, approval, approvedAt } = decision;
  if (!matchesSentTake(decision)) return <p>Sent Take Score unavailable. The saved request, approval or quote changed.</p>;
  const matches = castCompositionMatches(score);
  return <details aria-label="Sent Take Score" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
    <summary>Sent Take Score · {score.provider} {score.model}</summary>
    <p>{score.resolution}p · {score.aspectRatio} · {score.frameRate} fps · {score.duration} s</p>
    <p>Approved {approvedAt} · Quoted {creditText(quote.payableMicros)} credits
      {approval.budgetMicros !== undefined && <> · Budget {creditText(approval.budgetMicros)} credits</>}
    </p>
    <ScorePlan score={score} />
    <ScoreTiming score={score} worldId={approval.worldId} sent />
    <strong>Generation prompt</strong>
    <pre className="fy-scoresent__prompt">{score.prompt}</pre>
    <ol aria-label="Sent references">
      {takeMediaInputs(score).map(item => <li key={item.name}>
        <strong>{item.name}</strong>{item.durationSec && <> · {item.durationSec.toFixed(3)} s</>}
        {approval.compositionLikenesses?.includes(item.digest) && <p>Director marked and kept a likeness in this picture.</p>}
        {matches.filter(match => match.name === item.name).map(match => <CompositionMatch key={match.name} {...match} />)}
        {item.bindings.map((binding, i) => <ReferenceUse key={i} score={score} binding={binding} />)}
        <code>{item.digest}</code>
      </li>)}
    </ol>
    <p>Destination · {score.endpoint}</p>
    <p>Request digest · <code>{quote.digest}</code></p>
  </details>;
}

export type TakeDraft = Pick<TakeRequest, "resolution" | "sound"> & { request: TakeRequest | undefined; marked: string[] };

/** A previous inspection can restore settings and warnings, never consent. */
export function TakeRequestPanel({ record, clipIds, drafts, worldId, urlFor, disabled, retake, remake, previousLikenesses, cut, hasDialogue, prepared }: {
  prepared?: ChatTakeScore | undefined;
  record: AnimaticApproval; clipIds: string[]; worldId: string; urlFor: (path: string) => string | null; disabled: boolean;
  drafts?: Map<string, TakeDraft>;
  retake?: { sourceId: string; resolution: TakeRequest["resolution"]; sound?: TakeRequest["sound"]; sent?: TopviewDecision };
  remake?: TakeRequest;
  previousLikenesses?: string[] | undefined;
  hasDialogue?: boolean;
  cut?: Cut;
}) {
  const route = useTakeRoute();
  const page = useStoreSelector(store => store.state?.world?.productions.find(item => item.meta.id === record.productionId)
    ?.scenes.find(item => item.id === record.sceneId));
  const sizes = takeSizes(route?.resolutions ?? [480, 720, 1080], remake?.resolution);
  // Remakes and retakes may already have footage on the Cut. Only the
  // original scene approval names the reference for the requested slots.
  const blockouts = useMemo(() => {
    try {
      const { slots } = JSON.parse(record.snapshot) as AnimaticRange;
      return slots.filter(isStagePicture);
    } catch { return []; }
  }, [record.snapshot]);
  const cameras = blockouts.filter(slot => clipIds.includes(slot.clipId));
  const camera = cameras[0];
  const [chosen, choose] = useState<string>();
  const cameraClipId = route?.maxVideo === 1 && cameras.length === 1 && camera?.clipId === chosen ? chosen : undefined;
  const needsCamera = !!camera && !cameraClipId;
  const group = JSON.stringify(clipIds);
  const [draft] = useState(() => drafts?.get(group));
  const preferred = remake ? sizes.at(-1)! : retake?.resolution ?? prepared?.resolution ?? draft?.resolution ?? 720;
  const [resolution, setResolution] = useState(sizes.includes(preferred) ? preferred : sizes[0]!);
  const [sound, setSound] = useState<TakeRequest["sound"]>(remake?.sound ?? retake?.sound ?? prepared?.sound ?? draft?.sound ?? "mute-return-keep-master");
  const [result, show] = useState<Inspection | null>(null);
  const resetRemake = useCallback(() => { show(null); }, []);
  const sent = retake?.sent && matchesSentTake(retake.sent) ? retake.sent : undefined;
  // Rebuilding the score clears authorization. Keep warnings on unchanged picture bytes.
  const [marked, setMarked] = useState(sent?.approval.compositionLikenesses ?? previousLikenesses ?? draft?.marked ?? []);
  const [inspected, remember] = useState<TakeRequest | undefined>(draft?.request);
  useEffect(() => {
    // A director can choose to keep a voice local before rebuilding.
    drafts?.set(group, { request: result?.ok ? result.request : inspected, resolution, sound, marked });
  }, [drafts, group, result, inspected, resolution, sound, marked]);
  const previous = inspected ?? sent?.request;
  const lastQuote = useRef<TopviewQuote | null>(null);
  const discard = () => {
    if (result?.ok) remember(result.request);
    show(null);
  };
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const locked = disabled || busy || waiting;
  const inspectionBlocked = locked || needsCamera;
  const pending = useRef<{ id: string; expected?: string | undefined } | null>(null);
  useEffect(() => {
    if (disabled && pending.current) {
      pending.current = null;
      setBusy(false);
      show({ ok: false, reason: "Review the current group and build the Take Score again." });
    }
  }, [disabled]);
  useEffect(() => onEvent("take-score.result", event => {
    if (event.worldId !== worldId || event.productionId !== record.productionId || event.requestId !== pending.current?.id) return;
    const { expected } = pending.current;
    pending.current = null;
    setBusy(false);
    show(expected && event.result.ok && expected !== event.result.digest
      ? { ok: false, reason: "The Take Score changed since Arke prepared it. Build a new score to review the changes." }
      : event.result);
  }), [worldId, record.productionId]);
  const inspect = (size: TakeRequest["resolution"], choice = sound, expected?: string) => {
    if (pending.current || inspectionBlocked || !sizes.includes(size)) return;
    setResolution(size);
    setSound(choice);
    const retakeFor = retake?.sourceId ?? remake?.retakeFor;
    const requestId = ulid();
    pending.current = { id: requestId, expected };
    setBusy(true);
    discard();
    if (send({ kind: "inspect-take-score", requestId, worldId, productionId: record.productionId, sceneId: record.sceneId,
      approvalId: record.requestId, clipIds, resolution: size, sound: choice, ...(cameraClipId ? { cameraClipId } : {}),
      ...(retakeFor ? { retakeFor } : {}) })) return;
    setBusy(false);
    pending.current = null;
    show({ ok: false, reason: "Reconnect to Studio to inspect this take." });
  };
  // The reply opens a local inspection once. Pricing and consent always start fresh.
  const opening = useRef(prepared);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const proposal = opening.current;
    if (!proposal || inspectionBlocked) return;
    opening.current = undefined;
    panel.current?.scrollIntoView({ block: "start" });
    if (!sizes.includes(proposal.resolution)) {
      show({ ok: false, reason: "This resolution is no longer available. Choose a size and rebuild the Take Score." });
      return;
    }
    inspect(proposal.resolution, proposal.sound, proposal.digest);
  });
  const score = result?.ok && result.request;
  const difference = score && remake ? remakeDifference(remake, score) : null;
  const previews = useTakePreviews(score && !difference ? score : null, urlFor);
  const changes = score && previous ? takeRequestChanges(previous, score) : [];
  const speechIssue = result?.ok && result.dialogueOverlap
    ? "The voices overlap. Keep the master sound or choose a take with separate lines."
    : score && dialogueRequestIssue(score);
  return <section ref={panel} className="fy-taketiming__review" aria-label="Take Score request">
    <strong>Take Score · Topview HappyWan</strong>
    <label>Resolution
      <select disabled={locked} value={resolution} onChange={event => {
        discard();
        setResolution(Number(event.target.value) as TakeRequest["resolution"]);
      }}>
        {sizes.map(size => <option key={size} value={size}>{size}p</option>)}
      </select>
    </label>
    {camera && (route?.maxVideo !== 1 ? <p>This route cannot use a Stage movie. Approve a drawing for shot {camera.number} or change route.</p>
      : cameras.length > 1 ? <p>Split this take or approve a drawing. HappyWan accepts one Stage movie per take.</p>
      : <>
        <label><input type="checkbox" name="cameraReference" disabled={locked} checked={!!cameraClipId}
          onChange={event => { discard(); choose(event.target.checked ? camera.clipId : undefined); }} />
          Use the Stage camera clip for shot {camera.number}</label>
        <p>The silent movie guides framing, timing and placement. The published rate is higher with video.
          To use a drawing, choose it in the Cut and approve the scene again.</p>
      </>)}
    {!remake && (hasDialogue || !!retake?.sent?.request.dialogueCues?.length || sound === "local-master" || (score && !!score.dialogueCues?.length)) && <>
      <label><input type="checkbox" name="localMaster" disabled={locked} checked={sound === "local-master"}
        onChange={event => { discard(); setSound(event.target.checked ? "local-master" : "mute-return-keep-master"); }} />
        Keep voice recordings local</label>
      <p>{sound === "local-master" ? "Topview still receives the words, timing, direction and selected pictures if you approve."
        : "If you approve, Topview receives the complete recordings as guides, even when the return is muted."}</p>
    </>}
    {!remake && route && sizes.length > 1 &&
      <Button size="sm" variant="outline" disabled={inspectionBlocked} onClick={() => inspect(sizes[0]!)}>Draft · {sizes[0]}p</Button>}
    <Button size="sm" disabled={inspectionBlocked} onClick={() => inspect(resolution)}>{busy ? "Checking media…" : result ? "Refresh Take Score" : "Build Take Score"}</Button>
    {draft?.request && !result && !busy && <p>Build the Take Score to compare with this group’s previous draft.</p>}
    {result && !result.ok && <p role="status">{result.reason}</p>}
    {!remake && sound === "checked-return-or-master" &&
      <Button size="sm" variant="outline" disabled={inspectionBlocked} onClick={() => inspect(resolution, "mute-return-keep-master")}>Rebuild with master only</Button>}
    {difference && <p role="alert">{difference} Review a new Take Score in the Cut.</p>}
    {score && result?.ok && !difference && <>
      {retake && !sent && <p role="status">Studio can’t verify the original order. Sent comparison unavailable.</p>}
      {previous && changes.length > 0 && <div role="status">
        <strong>{inspected ? "Since the previous Take Score" : "Since the sent Take Score"}</strong>
        <ul>{changes.map(change => <li key={change}>{change}</li>)}</ul>
        {previous.prompt !== score.prompt && <details><summary>Previous generation prompt</summary><pre>{previous.prompt}</pre></details>}
      </div>}
      {remake && <p>{remake.resolution}p → {score.resolution}p · Estimated credits {(remake.estimate.totalHundredths / 100).toFixed(2)} → {(score.estimate.totalHundredths / 100).toFixed(2)}.
        Same prompt, references, timing and sound. Check the new price before approving.</p>}
      <p>{score.aspectRatio} · Omni Reference · {score.duration} s · one output</p>
      <ScorePlan score={score} />
      {!remake && score.sound === "mute-return-keep-master" && !!score.dialogueCues?.length &&
        (speechIssue ? <p>{speechIssue}</p> :
          <Button size="sm" variant="outline" disabled={inspectionBlocked} onClick={() => inspect(resolution, "checked-return-or-master")}>Rebuild with spoken dialogue</Button>)}
      <details><summary>Local estimate · {(score.estimate.totalHundredths / 100).toFixed(2)} credits</summary>
        {(score.estimate.hundredthsPerSecond / 100).toFixed(2)} credits/s at the published rate. Check the live price before approval.
      </details>
      <p>{page && <>Scene {page.number} · {page.title} · </>}{score.frameRate} fps</p>
      <ScoreTiming score={score} worldId={worldId} cut={cut} />
      <p>Check every composition for likenesses. Use featureless figures for acting. Confirm rights to all pictures and voices before sending.</p>
      {takeMediaInputs(score).map(item => {
        return <figure key={item.name}>
          {previews.media(item)}
          <figcaption><strong>{item.name}</strong>{item.durationSec && <> · {item.durationSec.toFixed(3)} s</>}
            {item.boundarySilence && <p>
              {item.boundarySilence.leadingSec >= 1 && <>{item.boundarySilence.leadingSec.toFixed(2)} s of silence at the start. </>}
              {item.boundarySilence.trailingSec >= 1 && <>{item.boundarySilence.trailingSec.toFixed(2)} s of silence at the end. </>}
              Listen to the full guide before keeping the pause.
            </p>}
            {item.bindings.map((binding, i) => <ReferenceUse key={i} score={score} binding={binding} shots={page && "shots" in page ? page.shots : undefined} />)}
            <details><summary>Source files and digest</summary>
              {item.bindings.map((binding, i) => <p key={i}>{binding.path}</p>)}{item.digest}
            </details>
          </figcaption>
        </figure>;
      })}
      <details open><summary>Generation prompt</summary><pre>{score.prompt}</pre></details>
      <details><summary>Resolved request and digest</summary>{result.digest}<pre>{JSON.stringify(score, null, 2)}</pre></details>
      <TopviewApproval key={result.digest} score={score} digest={result.digest} worldId={worldId}
        marked={marked} setMarked={setMarked}
        disabled={disabled || needsCamera || !previews.ready} lastQuote={lastQuote} sentQuote={sent?.quote} busy={waiting} setBusy={setWaiting}
        resetRemake={remake ? resetRemake : undefined} />
    </>}
  </section>;
}
