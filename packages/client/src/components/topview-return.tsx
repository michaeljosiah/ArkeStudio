import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import {
  creditText, findingWindow, previewReturnSlot, returnPictureProposals, returnCadence, returnCueSlip, returnLineGaps, returnSoundRange, returnWordTimings, topviewFrame, topviewReturnReview,
  approvedReturnSound, returnDialogueAudition, returnScenePauses, returnSyncIntervals, syncRepairReading, takeDialogueIds, type ApprovedSound, type ProductionBundle, type ReturnConform, type Take, type WorldBundle,
} from "@arke-studio/contracts";
import { mediaUrl } from "../lib/media.js";
import { isRemoteSession } from "../lib/remote-session.js";
import { shotLabel } from "../lib/selectors.js";
import { pictureSeekSec } from "../lib/cut-playback.js";
import { onMediaReady, syncMediaElement } from "../lib/playback-engine.js";
import { Button } from "./ui.js";
import { ReturnPictureStrip } from "./return-picture-strip.js";
import { ReturnSlotPreview, type SlotPreview } from "./return-slot-preview.js";
import { pauseComparison, ReturnConformPreview, scenePauseComparison } from "./return-conform-preview.js";
import { ReturnConformAction, ReturnVoiceAction } from "./return-conform-action.js";
import { ReturnApprovedSound } from "./return-approved-sound.js";
import { ReturnRestoration } from "./return-restoration.js";
import { frameDifference, ReturnSyncReviewPanel, watchSync, type Passage } from "./return-sync-review.js";
import { MakeFinal, SentTakeScore } from "../screens/editor-take-request.js";

function edgeLabel(edge?: "cut" | "plan" | "take") {
  return edge === "cut" ? "Detected cut" : edge === "plan" ? "Plan only" : edge === "take" ? "Continuous shot" : "No internal cut";
}

type Review = NonNullable<ReturnType<typeof topviewReturnReview>>;

function OriginalTiming({ review, shotName }: { review: Review; shotName: (id: string) => string }) {
  const { slots, cuts, mapping, dialogue, info, fps } = review;
  if (slots.length < 2 && !dialogue.cues.length) return null;
  // Pair only the complete scan with its verified segments. An extra or
  // missing transition can shift every subsequent shot by one.
  const paired = mapping?.windows.length === slots.length && cuts?.length === slots.length - 1;
  const lines = info?.hasAudio ? returnWordTimings(dialogue) : null;
  const compare = (planned: number, observed: number) =>
    planned + " → " + observed + " · " + frameDifference(observed - planned);
  return <details>
    <summary>Timing before trims</summary>
    <p>Take Score → original file · Frames from zero at {fps} fps</p>
    {slots.slice(1).map(({ clipId, shotId, takeStart }, i) => <p key={clipId}>
      Cut to {shotName(shotId)} · {paired ? compare(takeStart, cuts[i]!) : takeStart + " · No confirmed match"}
    </p>)}
    {dialogue.cues.map(({ speaker }, i) => {
      const line = lines?.length === dialogue.cues.length ? lines[i] : undefined;
      return <p key={i}>Line {i + 1} · {speaker} · {line?.master ? <>
        First spoken frame {compare(line.master.firstWordFrame, line.firstWordFrame)} · Last spoken frame {compare(line.master.lastWordEnd - 1, line.lastWordEnd - 1)}
      </> : info?.hasAudio === false && !dialogue.heard.length ? "Silent file" : "Word comparison unavailable"}</p>;
    })}
    {!!dialogue.cues.length && <p>Names follow the script. Check the speaker and visible movement separately.</p>}
  </details>;
}

function ReturnSpeech({ review, frame, guideFrame, sourceIn, pictureOffset, seek }: {
  review: Review; frame: number; guideFrame: number; sourceIn: number | null; pictureOffset: number; seek: (at: number) => void;
}) {
  const { cues, heard, differences, unavailable } = review.dialogue;
  const silent = review.info?.hasAudio === false && !heard.length;
  // Only guide positions follow the picture trim. Transcript words
  // already use source frames and must keep their measured positions.
  const sourceCues = pictureOffset ? cues.map(cue => ({ ...cue,
    startFrame: cue.startFrame + pictureOffset, endFrame: cue.endFrame + pictureOffset })) : cues;
  const cadence = useMemo(() => review.info?.hasAudio ? returnCadence(review.dialogue) : null, [review]);
  const gaps = useMemo(() => review.info?.hasAudio ? returnLineGaps(review.slots, review.dialogue) : [], [review]);
  const pauses = useMemo(() => sourceIn === null ? null : returnScenePauses(review.sceneSpeech, review.slots, review.dialogue, sourceIn), [review, sourceIn]);
  const jump = (at: number, label: string) =>
    <Button size="sm" variant="outline" disabled={at >= (review.sourceFrames ?? 0)} onClick={() => seek(at)}>{label} · {at}</Button>;
  const active = heard.filter(word => frame >= word.frame && frame < word.endFrame);
  const count = (n: number) => n + (n === 1 ? " frame" : " frames");
  const pace = (index: number) => {
    const change = cadence?.get(index);
    if (!change) return null;
    const { durationDelta, word } = change;
    return <> · <strong>Check pace</strong>
      {durationDelta !== 0 && <> · {count(Math.abs(durationDelta))} {durationDelta > 0 ? "longer" : "shorter"} than the master{" "}
        {jump(cues[index]!.lastWordEnd! - 1, "Last spoken frame")}</>}
      {word && <> · {jump(word.frame, "“" + word.text + "”")} starts {count(Math.abs(word.delta))}{" "}
        {word.delta > 0 ? "later" : "earlier"} when the first words align</>}
    </>;
  };
  return <section aria-label="Return dialogue">
    <strong>{silent ? "Approved cues" : "Dialogue"} · source frames</strong>
    {silent ? <p>This file is silent. Compare the picture with the approved sound.</p>
      : unavailable ? <p>{unavailable} Word comparison unavailable.</p>
      : <p>{differences.length ? "Check the highlighted words." : heard.some(word => word.probability < .5)
      ? "Review the uncertain words in the local transcript." : heard.length
      ? "The transcript follows the approved words in order." : "No words expected or detected in the checked sound."}</p>}
    {sourceCues.map(({ speaker, text, startFrame, endFrame, firstWordFrame, lastWordEnd, wholeReading, master }, i) =>
      <p key={i}>{jump(startFrame, "Cue")} {speaker} · {text} {!wholeReading && "(excerpt)"}
        {guideFrame >= startFrame && guideFrame < endFrame && <strong> · In cue</strong>}
        {firstWordFrame !== undefined && <> {jump(firstWordFrame, "First word")}
          {master ? <> · Master starts at {master.firstWordFrame + pictureOffset}</>
            : firstWordFrame !== startFrame && <> · {count(Math.abs(firstWordFrame - startFrame))} {firstWordFrame < startFrame ? "before" : "after"} cue start</>}</>}
        {lastWordEnd !== undefined && lastWordEnd > endFrame && <> · Speech runs {count(lastWordEnd - endFrame)} past the cue</>}
        {pace(i)}
      </p>)}
    {gaps.length > 0 && <>
      <strong>Between lines</strong>
      <p>Compare gaps between guides with gaps between spoken words. Guides can include silence.</p>
      {gaps.map(({ cue, guideFrames, wordFrames, masterFrames }) => <p key={cue}>
        {jump(cues[cue]!.firstWordFrame!, "Next line")} {cues[cue]!.speaker}
        {masterFrames === undefined
          ? <> · Guide gap {count(guideFrames)} · Words {wordFrames < 0 ? "overlap by " : "apart by "}{count(Math.abs(wordFrames))}</>
          : <> · {pauseComparison(masterFrames, wordFrames)}</>}
      </p>)}
    </>}
    {!!pauses?.length && <>
      <strong>Pauses in the approved scene</strong>
      <p>Compare with the approved scene from source frame {sourceIn}. The Cut stays unchanged.</p>
      {pauses.map(pause => <p key={pause.side}>{scenePauseComparison(pause, "take")}</p>)}
    </>}
    {heard.length > 0 && <>
      <p>Heard here · {active.map(word => word.text).join(" ") || "—"}</p>
      <details><summary>Local transcript · jump to a word</summary>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {heard.map((word, i) => <Button key={i} size="sm" variant={active.includes(word) ? "secondary" : "ghost"}
            disabled={word.frame >= (review.sourceFrames ?? 0)} onClick={() => seek(word.frame)}>
            {word.text} · {word.frame}{word.probability < .5 ? " · uncertain" : ""}
          </Button>)}
        </div>
      </details>
    </>}
    {!silent && differences.length > 0 && <ul>{differences.map(({ frame: at, text, kind }, i) =>
      <li key={i}>{jump(kind === "extra" ? at : at + pictureOffset, kind === "extra" ? "Extra word" : "Missing from cue")} <mark>{text}</mark></li>)}</ul>}
    {!silent && <p>Speaker identity is unverified. A cue can include leading silence. Listening leaves the Cut unchanged.</p>}
  </section>;
}

function ApprovedPicture({ src, seconds, running }: { src: string; seconds: number | undefined; running: boolean }) {
  const [failed, setFailed] = useState(false);
  const camera = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = camera.current;
    return () => { player?.pause(); };
  }, [failed]);
  useEffect(() => {
    const player = camera.current;
    if (!player || seconds === undefined) return;
    const sync = () => syncMediaElement(player, { src, targetSec: pictureSeekSec(seconds, Infinity), playing: running,
      nowMs: performance.now(), discontinuity: running ? -1 : seconds });
    onMediaReady(player, () => { if (camera.current === player) sync(); });
    sync();
  }, [src, seconds, running]);
  return failed ? <p>Approved picture unavailable.</p>
    : seconds !== undefined ? <video ref={camera} muted playsInline aria-label="Approved Stage blockout"
      style={{ width: "100%" }} onError={() => setFailed(true)} />
    : <img src={src} alt="Approved composition" style={{ width: "100%" }} onError={() => setFailed(true)} />;
}

type Playback = { onPlay?: ((video: HTMLVideoElement) => void) | undefined };

type MonitorProps = { world: WorldBundle | null | undefined; review: Review } & Playback;

// A transcript can arrive while the director is stepping through the shot.
// Keep only the cursor. Remount playback so no watch counts against new evidence.
export function ReturnMonitor({ evidenceKey, ...props }: MonitorProps & { evidenceKey?: string }) {
  const [cursor, setCursor] = useState(props.review.piece.takeStart);
  return <MonitorPlayback key={evidenceKey} {...props} cursor={cursor} setCursor={setCursor} />;
}

function MonitorPlayback({ world, review, onPlay, cursor, setCursor }: MonitorProps & {
  cursor: number; setCursor: (frame: number) => void;
}) {
  const slug = world?.meta.slug;
  const source = world?.productions?.find(item => item.meta.id === review.decision.request.productionId);
  const shotName = useCallback((id: string) => shotLabel(source, id, "Shot"), [source]);
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [sound, setSound] = useState<ApprovedSound | null>(null);
  const [running, setRunning] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [mixFailed, setMixFailed] = useState(false);
  const syncRecord = review.revisedSync?.record ?? review.remake?.record;
  const productionId = syncRecord?.productionId;
  const production = world?.productions?.find(item => item.meta.id === productionId);
  const reviews = production?.returnSyncReviews;
  const cut = production?.timeline;
  const voiceIds = useMemo(() => cut?.status === "ready" && review.retake ?
    takeDialogueIds(cut.timeline, review.retake.sourceId) : null, [cut, review.retake]);
  const passages = useMemo(() => returnSyncIntervals(review, reviews), [review, reviews]);
  const slotButtons = useRef(new Map<string, HTMLButtonElement>());
  const retakeButton = useRef<HTMLButtonElement>(null);
  const sync = useRef<ReturnType<typeof watchSync>>(null);
  const [syncKey, setSyncKey] = useState<string | null>(null);
  const [syncInterrupted, setSyncInterrupted] = useState(false);
  const finishSync = useCallback((player: HTMLVideoElement) => {
    if (!sync.current) return;
    const key = sync.current.complete(player);
    sync.current = null;
    setSyncKey(key);
    setSyncInterrupted(!key);
  }, []);
  const watching = useRef<{ at: number; startSec: number; endSec: number } | null>(null);
  const [watchedAt, watched] = useState<number | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  // A partial final frame is still reviewable. It does not supply a whole
  // frame of coverage to the placement checks.
  const length = review.info ? Math.ceil(review.info.durationSec * review.fps - 1e-6) : 0;
  const frame = Math.min(cursor, Math.max(0, length - 1));
  const [preview, showPreview] = useState<SlotPreview | null>(null);
  const placed = review.conform?.slots.length === 1 ? review.conform.slots[0] : undefined;
  const placedGroup = !placed && review.conform ? review.conform : null;
  const [compared, showGroup] = useState<ReturnConform | null>(null);
  const proposals = useMemo(() => returnPictureProposals(review), [review]);
  const group = compared && proposals.find(item => item.id === compared.id && JSON.stringify(item) === JSON.stringify(compared));
  const previewEnd = useRef<number | null>(null);
  const selected = review.mapping?.windows.find(slot => slot.clipId === preview?.clipId);
  const mapped = useMemo(() => {
    if (!preview || !selected) return null;
    if (preview.origin === "First word") {
      const slip = review.info?.hasAudio && returnCueSlip(selected, review.dialogue);
      if (!slip || slip.kind !== "fits" || slip.start !== preview.start) return null;
    }
    return previewReturnSlot(selected, preview.start);
  }, [preview, selected, review]);
  // Both sides must show the same scene time, even when a different
  // source in point was chosen to cover a neighbouring shot.
  const sequence = mapped ? null : group ?? placedGroup;
  const pictureOffset = sequence ? sequence.sourceIn - sequence.plannedIn : 0;
  const approvedFrame = sequence ? sequence.plannedIn + frame - sequence.sourceIn
    : mapped ? mapped.plannedIn + frame - mapped.takeStart : sound?.returnPath ? frame - sound.sourceIn : frame;
  const planned = topviewFrame(review.slots, approvedFrame);
  const comparedShot = sequence?.moves.length ? topviewFrame(sequence.slots, frame) : null;
  const slots = review.revisedSync?.windows ?? (mapped ? [mapped] : sequence?.slots ?? review.slots);
  const interval = returnSoundRange(slots, frame, review.sourceFrames ?? 0);
  const { sourceIn, sourceEnd, sceneStart } = interval ?? {};
  const soundRecord = review.revisedSync?.record ?? review.approved;
  const approvedSound = useMemo(() => approvedReturnSound(soundRecord, review.fps,
    sourceIn === undefined || sourceEnd === undefined || sceneStart === undefined ? null : { sourceIn, sourceEnd, sceneStart }),
  [soundRecord, review.fps, sourceIn, sourceEnd, sceneStart]);
  const dialogueMix = useMemo(() => {
    if (!mapped) return returnDialogueAudition(review);
    return preview?.origin === "First word" ? returnDialogueAudition(review, preview) : null;
  }, [review, mapped, preview]);
  // A frame seek samples inside its picture. Timed viewing intervals keep their own start.
  const position = useRef(pictureSeekSec(frame / review.fps, Infinity));
  const seek = useCallback((at: number, seconds = pictureSeekSec(at / review.fps, Infinity)) => {
    sync.current = null;
    setSyncKey(null);
    setSyncInterrupted(false);
    setSound(null);
    setRunning(false);
    watching.current = null;
    previewEnd.current = null;
    showPreview(null);
    showGroup(null);
    position.current = seconds;
    const player = video.current;
    if (player?.readyState) {
      if (!player.paused) player.pause();
      player.currentTime = seconds;
    }
    setCursor(at);
  }, [review.fps, setCursor]);
  const compare = useCallback((value: SlotPreview | null, last = false) => {
    const slot = review.mapping?.windows.find(item => item.clipId === (value ?? preview)?.clipId);
    if (!slot) return;
    if (!value) { seek(slot.plannedIn); return; }
    const interval = previewReturnSlot(slot, value.start);
    if (!interval) return;
    seek(last ? interval.takeEnd - 1 : interval.takeStart);
    showPreview(value);
  }, [review.mapping, preview, seek]);
  const compareGroup = useCallback((proposal: ReturnConform, sceneFrame: number) => {
    if (sceneFrame < proposal.sceneStart || sceneFrame >= proposal.sceneStart + proposal.duration) return;
    seek(proposal.sourceIn + sceneFrame - proposal.sceneStart);
    showGroup(proposal);
  }, [seek]);
  const closeGroup = useCallback(() => {
    if (group) seek(group.plannedIn);
  }, [group, seek]);
  const step = (at: number) => {
    seek(at);
    if (mapped && at >= mapped.takeStart && at < mapped.takeEnd) showPreview(preview);
    if (group && at >= group.sourceIn && at < group.sourceEnd) showGroup(group);
  };
  const jump = pictureOffset ? step : seek;
  const play = useCallback((muted: boolean) => {
    const player = video.current;
    if (!player) return;
    setBlocked(false);
    setMixFailed(false);
    player.muted = muted;
    void player.play().catch((error: unknown) => {
      if (error instanceof Error && error.name === "AbortError") return;
      sync.current = null;
      watching.current = null;
      previewEnd.current = null;
      player.muted = true;
      setSound(null);
      setBlocked(true);
    });
  }, []);
  const playSlot = useCallback(() => {
    if (!mapped || !preview || !video.current?.paused || watching.current) return;
    compare(preview);
    previewEnd.current = mapped.takeEnd;
    play(true);
  }, [mapped, preview, compare, play]);
  const playGroup = useCallback((proposal: ReturnConform) => {
    if (!video.current?.paused || watching.current) return;
    compareGroup(proposal, proposal.sceneStart);
    previewEnd.current = proposal.sourceEnd;
    play(true);
  }, [compareGroup, play]);
  const stopSlot = useCallback((player: HTMLVideoElement, seconds: number) => {
    const end = previewEnd.current;
    if (end === null || seconds * review.fps + 1e-6 < end) return false;
    finishSync(player);
    previewEnd.current = null;
    player.pause();
    player.currentTime = pictureSeekSec((end - 1) / review.fps, end / review.fps);
    setCursor(end - 1);
    return true;
  }, [review.fps, finishSync]);
  const seekPassage = (at: number) => {
    seek(at);
    if (placed && placed.takeStart <= at && at < placed.takeEnd) {
      showPreview({ clipId: placed.clipId, start: placed.takeStart, origin: "First word" });
    }
  };
  const playPassage = (item: Passage) => {
    if (!video.current?.paused || watching.current || previewEnd.current !== null) return;
    const mix = approvedReturnSound(syncRecord, review.fps, item.interval);
    seekPassage(item.interval.sourceIn);
    sync.current = mix && watchSync(item, mix);
    if (!mix || !sync.current) { setMixFailed(true); return; }
    video.current.scrollIntoView?.({ block: "nearest" });
    setMixFailed(false);
    previewEnd.current = mix.sourceEnd;
    setSound(mix);
  };
  const playPrepared = useCallback(() => {
    if (sync.current && video.current?.paused) play(true);
  }, [play]);
  const preparing = !!sound && !!sync.current && !playing;
  const playMix = (mix: ApprovedSound | null) => {
    const player = video.current;
    if (!mix || !player?.paused || watching.current || previewEnd.current !== null) return;
    if (mix.returnPath) {
      seek(mix.sourceIn);
      if (mapped) showPreview(preview);
    } else player.currentTime = pictureSeekSec(frame / review.fps, mix.sourceEnd / review.fps);
    previewEnd.current = mix.sourceEnd;
    setSound(mix);
    setRunning(false);
    play(true);
  };
  const audition = () => {
    const player = video.current;
    if (!player) return;
    if (playing) { player.pause(); return; }
    if (watching.current || previewEnd.current !== null) return;
    showPreview(null);
    showGroup(null);
    if (player.ended) seek(0);
    play(false);
  };
  const watch = useCallback((at: number) => {
    if (!review.picture || !video.current?.paused || watching.current) return;
    const interval = findingWindow(at, review.picture.durationSec);
    seek(Math.floor(interval.startSec * review.fps), interval.startSec);
    watching.current = { at, ...interval };
    watched(null);
    setIncomplete(false);
    play(true);
  }, [review.picture, review.fps, seek, play]);
  const finishWatch = useCallback((player: HTMLVideoElement) => {
    const interval = watching.current;
    if (!interval || (!player.ended && player.currentTime < interval.endSec)) return;
    watching.current = null;
    if (!player.paused) player.pause();
    const ranges = player.played;
    for (let i = 0; i < ranges.length; i++) {
      if (ranges.start(i) <= interval.startSec + .02 && ranges.end(i) >= interval.endSec - .02) {
        watched(interval.at);
        return;
      }
    }
    setIncomplete(true);
  }, []);
  // The diagnostics sheet stays mounted when closed. Stop the source as
  // soon as its monitor is dismissed or another candidate is selected.
  useEffect(() => {
    const player = video.current;
    return () => { player?.pause(); };
  }, [review.sourcePath, review.info?.hasVideo, failed, slug]);
  useEffect(() => {
    const player = video.current;
    if (!playing || !player?.requestVideoFrameCallback) return;
    const follow: VideoFrameRequestCallback = (_, { mediaTime }) => {
      if (player.paused || stopSlot(player, mediaTime)) return;
      setCursor(Math.floor(mediaTime * review.fps + 1e-6));
      if (!player.seeking) finishWatch(player);
      if (player.paused) return;
      id = player.requestVideoFrameCallback(follow);
    };
    let id = player.requestVideoFrameCallback(follow);
    return () => player.cancelVideoFrameCallback(id);
  }, [playing, review.fps, failed, stopSlot, setCursor, finishWatch]);
  if (!world || !slug || !review.sourcePath || !review.info?.hasVideo || length < 1) {
    return review.findings.length ? <ul>{review.findings.map(({ frame, message }, i) =>
      <li key={i}>Frame {frame} · {message}</li>)}</ul> : null;
  }
  return <section aria-label="Compare approved picture and return">
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
      <div>{review.revisedSync ? "Original approved picture" : "Approved picture"}
        {planned?.picture ? <ApprovedPicture key={planned.picture} src={mediaUrl(slug, planned.picture)} running={running}
          seconds={planned.cameraFrame === undefined ? undefined : planned.cameraFrame / review.fps} />
          : <p>{planned ? "Approved picture unavailable." : "Outside the planned edit."}</p>}</div>
      <div>Returned picture
        {failed ? <p>Return preview unavailable.</p> : <video muted playsInline preload="metadata" ref={video}
          aria-label="Returned picture" style={{ width: "100%" }} src={mediaUrl(slug, review.sourcePath)}
          onPlay={event => { onPlay?.(event.currentTarget); setPlaying(true); }}
          onPlaying={() => setRunning(true)}
          onWaiting={() => {
            if (sync.current && running) { sync.current = null; setSyncInterrupted(true); }
            setRunning(false);
          }}
          onPause={event => {
            const player = event.currentTarget;
            if (player.ended) { finishWatch(player); finishSync(player); }
            sync.current = null;
            previewEnd.current = null;
            watching.current = null;
            player.muted = true;
            setPlaying(false);
            setRunning(false);
            setSound(null);
          }}
          onEnded={event => finishWatch(event.currentTarget)}
          onSeeking={event => {
            setRunning(false);
            if (sync.current && (running || Math.abs(event.currentTarget.currentTime - sync.current.start) > .02)) {
              sync.current = null;
              setSyncInterrupted(true);
            }
            const interval = watching.current;
            if (interval && Math.abs(event.currentTarget.currentTime - interval.startSec) > .02) {
              watching.current = null;
              setIncomplete(true);
            }
          }}
          onTimeUpdate={event => {
            const player = event.currentTarget;
            if (!player.seeking && stopSlot(player, player.currentTime)) return;
            if (!player.paused && !("requestVideoFrameCallback" in player)) setCursor(Math.floor(event.currentTarget.currentTime * review.fps));
            if (!player.seeking) finishWatch(player);
          }}
          onLoadedMetadata={event => { event.currentTarget.currentTime = position.current; }}
          onError={() => { setFailed(true); setSound(null); }} />}</div>
    </div>
    {sound && <ReturnApprovedSound sound={sound} video={video} slug={slug} running={running}
      prepareVoice={sync.current?.voice} onPrepared={playPrepared}
      onVoicePlaying={(item, at, audio) => sync.current?.sample(item, at, audio)} onMediaError={() => {
      sync.current = null;
      previewEnd.current = null;
      video.current?.pause();
      setSound(null);
      setMixFailed(true);
    }} />}
    <label>Source frame {frame}{planned && <> · {comparedShot && "Approved "}{shotName(planned.shotId)} · {review.revisedSync ? "Original scene" : "Scene"} frame {planned.sceneFrame}</>}{mapped && " · Slot preview"}
      {review.revisedSync && interval && <> · Revised scene frame {interval.sceneStart + frame - interval.sourceIn}</>}
      {comparedShot && <> · {group ? "Proposed" : "On Cut"} {shotName(comparedShot.shotId)}</>}
      <input type="range" min={0} max={length - 1} step={1} value={frame} style={{ width: "100%", margin: 0 }}
        aria-label="Return frame at Cut speed" onChange={event => step(event.currentTarget.valueAsNumber)} />
    </label>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {!failed && !sound && (review.info.hasAudio || playing) && <Button size="sm" onClick={audition}>{playing ? "Pause return" : "Listen to return"}</Button>}
      {!failed && (sound || (approvedSound && !playing)) && <Button size="sm"
        onClick={preparing ? () => seek(frame) : sound ? () => video.current?.pause() : () => playMix(approvedSound)}>
        {preparing ? "Cancel watch" : sound ? "Pause return" : "Play with approved sound"}
      </Button>}
      {!failed && !playing && !sound && !group && dialogueMix &&
        <Button size="sm" variant="outline" onClick={() => playMix(dialogueMix)}>
          {mapped ? "Try slot dialogue in mix" : "Try return dialogue in mix"}
          {dialogueMix.sourceIn > 0 && " · Start at source frame " + dialogueMix.sourceIn}
        </Button>}
      <Button size="sm" disabled={frame === 0} onClick={() => step(frame - 1)}>Previous frame</Button>
      <Button size="sm" disabled={frame >= length - 1} onClick={() => step(frame + 1)}>Next frame</Button>
      {review.slots.map(slot => <Button key={slot.clipId} size="sm" variant="outline" disabled={slot.takeStart + pictureOffset >= length}
        onClick={() => jump(slot.takeStart + pictureOffset)}>{shotName(slot.shotId)} · {slot.takeStart + pictureOffset}</Button>)}
      {review.cuts?.map((at, i) => <Button key={i} size="sm" variant="outline" disabled={at >= length}
        onClick={() => jump(at)}>Detected · {at}</Button>)}
    </div>
    {!failed && !group && !mapped && dialogueMix?.shortBackgroundFrames.map(at => <p key={at}>
      <Button size="sm" variant="outline" onClick={() => seek(at)}>First word · frame {at}</Button>{" "}
      A background clip is too short for the full dip. The dialogue preview keeps the original dip for this line.
      Compare with the approved sound.
    </p>)}
    <OriginalTiming shotName={shotName} review={review} />
    {placed && <p>The Cut uses {shotName(placed.shotId)} from source frames {placed.takeStart}–{placed.takeEnd - 1}.
      {" "}Both cuts stay in place.</p>}
    {placedGroup && <p>The Cut uses source frames {placedGroup.sourceIn}–{placedGroup.sourceEnd - 1}.
      {!placedGroup.moves.length && " The approved cuts stay in place."}</p>}
    {review.conform?.moves.map(move => <p key={move.clipId}>The Cut uses the measured transition at scene frame {move.sceneStart}.
      {" "}The approved Take Score keeps frame {move.approvedStart}.</p>)}
    {review.findings.length > 0 && <ul>{review.findings.map(({ frame: at, message }, i) =>
      <li key={i}><Button size="sm" variant="ghost" disabled={at >= length} onClick={() => seek(at)}>Frame {at}</Button> {message}</li>)}</ul>}
    {blocked && <p role="status">Could not play the return.</p>}
    {mixFailed && <p role="status">Could not play this mix. Check the saved media and try again.</p>}
    {sound && <p role="status">{preparing ? "Loading the approved voice…" : sound.returnPath
      ? "Preview · Return audio during dialogue only · Master voices muted" +
        (sound.sourceIn ? " · Picture and voice start at source frame " + sound.sourceIn : "")
      : "Approved mix · Return muted · Through source frame " + (sound.sourceEnd - 1)}</p>}
    {incomplete && <p role="status">Watch the full change without skipping before allowing an exception.</p>}
    {syncInterrupted && <p role="status">The voice and picture didn’t play together throughout. Watch the passage again.</p>}
    {!failed && review.revisedSync && passages.length > 0 && <p>Watch with master uses the revised animatic. Check each passage against the new mix.</p>}
    {!failed && productionId && passages.length > 0 && <ReturnSyncReviewPanel shotName={shotName} passages={passages} voiceIds={voiceIds}
      frame={group || (mapped && mapped.takeStart !== placed?.takeStart) ? null : frame}
      worldId={world.meta.worldId} productionId={productionId} seek={seekPassage} watch={playPassage} watched={syncKey} playing={playing || preparing}
      repairs={({ interval, latest }) => {
        const slot = review.mapping?.windows.find(window => window.clipId === interval.clipId);
        const { sceneId } = review.decision.request;
        const cutLink = latest && `/w/${world.meta.worldId}/p/${productionId}/cut?scene=${sceneId}&syncReview=${latest.requestId}`;
        return <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
          {slot && !review.mapping?.reason && <Button size="sm" variant="outline" disabled={playing || preparing} onClick={() => {
            if (placed?.clipId === slot.clipId) seekPassage(placed.takeStart);
            else compare(preview?.clipId === slot.clipId ? preview : { clipId: slot.clipId, start: slot.plannedIn, origin: "Suggested" });
            slotButtons.current.get(slot.clipId)?.focus();
          }}>Go to slot preview</Button>}
          {cutLink && <Link to={cutLink}>Open passage on the Cut for a cutaway</Link>}
          {cutLink && production && !isRemoteSession() && syncRepairReading(production, sceneId, interval) &&
            <Link to={cutLink + "&repair=reading"}>Review reading timing on the Cut</Link>}
          {review.picture && review.retake && !isRemoteSession() && <Button size="sm" variant="outline" disabled={playing || preparing}
            onClick={() => retakeButton.current?.focus()}>Go to retake</Button>}
        </div>;
      }} />}
    {!failed && <ReturnConformPreview shotName={shotName} proposals={proposals} active={group?.id ?? null} playing={playing}
      compare={compareGroup} play={playGroup} close={closeGroup} />}
    {!failed && <ReturnSlotPreview shotName={shotName} review={review} preview={mapped ? preview : null} compare={compare} play={playSlot} playing={playing} slotButtons={slotButtons.current} />}
    {!failed && !review.conform && <ReturnConformAction world={world} review={review} groupId={group?.id ?? mapped?.clipId}
      sourceInFrame={mapped?.takeStart} firstWord={preview?.origin === "First word"} disabled={playing || preparing} />}
    <ReturnPictureStrip review={review} worldId={world.meta.worldId} slug={slug} seek={seek} retakeButton={retakeButton}
      syncReviews={world.productions?.find(item => item.meta.id === review.retake?.record.productionId)?.returnSyncReviews}
      watch={failed || playing ? undefined : watch} watchedAt={failed ? null : watchedAt} />
    <ReturnSpeech review={review} frame={frame} guideFrame={pictureOffset ? frame : approvedFrame} pictureOffset={pictureOffset}
      sourceIn={mapped || placed ? null : sequence?.sourceIn ?? dialogueMix?.sourceIn ?? 0} seek={jump} />
  </section>;
}

export function TopviewReturn({ production, take, shotId, world, onPlay }: { production: ProductionBundle; take: Take; shotId: string; world?: WorldBundle | null } & Playback) {
  const review = topviewReturnReview(production, take, shotId, world?.artifacts);
  if (!review) return <p>The original Topview request or shot mapping is unavailable.</p>;
  // Playback evidence expires when the measured source, approval or decisions change.
  const sourceKey = JSON.stringify([world?.meta.worldId, take.id, shotId, review.fps, review.sourcePath,
    review.picture?.sourceHash, review.picture?.durationSec,
    review.approved?.digest, review.sourceHash, review.mapping, review.conform?.moves, review.slots.map(slot => slot.segmentId),
    review.info?.hasAudio, review.retake?.record.requestId, review.retake?.record.digest,
    review.revisedSync?.record.requestId, review.revisedSync?.record.digest,
    review.picture?.samples.filter(item => item.finding).map(item => [item.at, item.finding, item.records.at(-1)?.requestId])]);
  const monitorKey = JSON.stringify([sourceKey, review.dialogue.cues.map(cue => [cue.firstWordFrame, cue.lastWordEnd, cue.master]),
    review.dialogue.unavailable, review.dialogue.differences.length, review.dialogue.heard.some(word => word.probability < .5)]);
  return <section aria-label="Topview return">
    <strong>Topview return · {review.fps} fps Cut</strong>
    {review.decision.approval.useCheckedReturn && !review.unresolved && production.selections[shotId]?.acceptedTakeId !== take.id &&
      <p>Off the Cut. Working placement requires every local check and a matching visual review for every shot in the original session.
        You can still compare the return here.</p>}
    <SentTakeScore decision={review.decision} />
    <p>Scene frame {review.piece.sceneStart} · {review.wanted} frames needed</p>
    <p>Planned source frames {review.piece.takeStart}–{review.piece.takeEnd - 1}
      {!review.unresolved && review.end !== null && review.end > review.start &&
        <> · {take.segment ? "Filed segment" : "Full file"} {review.start}–{review.end - 1}</>}</p>
    {review.cut && <p>Start · {edgeLabel(review.cut.in)} · End · {edgeLabel(review.cut.out)}</p>}
    <p>Requested {review.requestedFrames} frames
      {review.info && <> · File {review.info.durationSec.toFixed(3)} s · {review.sourceFrames} frames at Cut speed · {review.info.hasAudio ? "Source audio present" : "Silent file"}</>}</p>
    <p>Whole take · Estimate {creditText(review.estimateMicros)} credits
      {review.budgetMicros !== undefined && <> · Budget {creditText(review.budgetMicros)} credits</>}
      {review.cost.actualMicroUsd === null ? " · Charge unconfirmed" : " · Recorded cost $" + (review.cost.actualMicroUsd / 1e6).toFixed(6)}</p>
    {review.issues.length > 0 && <ul>{review.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
    {world && review.changedScene && review.dialogue.cues.length > 0 && production.scenes.some(scene => scene.id === review.changedScene) &&
      <p>Sync review needs the approved edit.{" "}
        <Link to={`/w/${world.meta.worldId}/p/${production.meta.id}/cut?scene=${encodeURIComponent(review.changedScene)}`}>Compare this scene in the Cut</Link>.
        {" "}Open Animatic → Take Score timing. To review the original passage, restore the approved scene, including its timing and sound.
      </p>}
    {review.cuts && <p>Planned cuts {review.slots.length - 1} · Detected in the file {review.cuts.length}</p>}
    <ReturnMonitor key={sourceKey} evidenceKey={monitorKey} world={world} review={review} onPlay={onPlay} />
    {world && review.decision.request.sound === "checked-return-or-master" &&
      <ReturnVoiceAction key={take.id} world={world} production={production} sourceId={take.segment?.passTakeId ?? take.id} />}
    {world && review.remake && <MakeFinal key={"final:" + monitorKey} {...review.remake} worldId={world.meta.worldId}
      previousLikenesses={review.decision.approval.compositionLikenesses}
      urlFor={path => mediaUrl(world.meta.slug, path)} />}
    {world && <ReturnRestoration key={[world.meta.worldId, production.meta.id, take.id, shotId].join("/")}
      worldId={world.meta.worldId} production={production} takeId={take.id} shotId={shotId} />}
    <p>Check continuity and sync against the approved animatic. These measurements do not place footage.</p>
  </section>;
}
