import { useEffect, useMemo, useRef, useState } from "react";
import {
  auditionMusic, CutMusicSchema, cutMusicDuration, fitSceneMusic, placeSceneMusic, sceneMusicBrief,
  sceneMusicWindows, secondsToFrames, ulid, type ArtifactSidecar, type BenchSessionSummary,
  type BenchTake, type ProductionBundle, type ProductionTimeline, type RenderAudioItem, type ScoreFit,
  type TimelineCommand,
} from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { AceMusicControls, aceMusicLabel } from "../components/ace-music.js";
import { mediaUrl } from "../lib/media.js";
import { auditionKey, initialAudition, rememberAudition } from "../lib/score-audition.js";
import { cancelJob, sendBenchKeep, sendBenchOpen, sendCutMusic, subscribeQueueResults, useBench, useStoreSelector } from "../lib/store.js";
import type { CutTransport } from "./editor-transport.js";

interface ScoreProps {
  worldId: string;
  slug: string;
  production: ProductionBundle;
  timeline: ProductionTimeline;
  sessions: readonly BenchSessionSummary[];
  artifacts: readonly ArtifactSidecar[];
  transport: CutTransport;
  playhead: number;
  filmSec: number;
  disabled: boolean;
  fence: string;
  onMonitor: (cue: RenderAudioItem | null) => void;
  onCommands: (commands: TimelineCommand[], label: string) => void;
}

function numberText(value: number) { return String(Number(value.toFixed(3))); }

const STILL_MAKING = new Set(["allocating", "queued", "submitting", "running"]);
const QUEUED = "Queued in Activity. You can leave the Cut while the music is made.";

export function CutScore(props: ScoreProps) {
  const { worldId, production, timeline, playhead, filmSec, sessions } = props;
  const rate = timeline.frameRate;
  const runtime = useStoreSelector(store => store.state?.app.aceMusic);
  const windows = useMemo(() => sceneMusicWindows(production.scenes, timeline), [production.scenes, timeline]);
  const here = windows.find(item => item.startFrame !== undefined && playhead >= item.startFrame && playhead < item.startFrame + item.frames);
  const batches = sessions.filter(s => s.subject?.kind === "production" && s.subject.productionId === production.meta.id && s.subject.cutMusic);
  const latest = batches[0]?.subject;
  const saved = latest?.kind === "production" ? latest.cutMusic : undefined;
  const [sceneId, setSceneId] = useState<string>(saved ? saved.sceneId ?? "" : here?.scene.id ?? "");
  const [start, setStart] = useState(() => numberText(saved ? saved.startFrame / saved.frameRate : (here?.startFrame ?? playhead) / rate));
  const [length, setLength] = useState(() => numberText(saved ? saved.frames / saved.frameRate :
    Math.min(120, here ? here.frames / rate : Math.max(0, filmSec - playhead / rate) || 20)));
  const [brief, setBrief] = useState(() => sceneMusicBrief(windows.find(item => item.scene.id === sceneId)?.scene));
  const [port, setPort] = useState("23765");
  const [count, setCount] = useState(1);
  const [seed, setSeed] = useState(() => saved ? String((saved.seed + batches[0]!.takeCount) % 2147483646) : "42");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [compose, setCompose] = useState(false);
  const [choice, choose] = useState<string | null>(null);
  const batch = batches.find(s => s.id === choice) ?? batches[0];
  const bench = useBench();
  const session = bench?.worldId === worldId && bench.session.id === batch?.id ? bench.session : null;
  const selected = windows.find(item => item.scene.id === sceneId);

  useEffect(() => {
    if (batch) sendBenchOpen(worldId, batch.id);
  }, [worldId, batch?.id]);
  useEffect(() => subscribeQueueResults(result => {
    if (result.requestId !== waiting) return;
    setWaiting(null);
    if (result.disposition === "rejected") {
      setNotice(result.failures[0]?.reason ?? "Could not start local music.");
    } else {
      choose("sess_" + result.requestId);
      setCompose(false);
      setNotice(QUEUED);
      setSeed(value => String((Number(value) + count) % 2147483646));
    }
  }), [waiting, count]);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      setWaiting(null);
      setNotice("No confirmation. Check Activity and earlier takes before trying again.");
    }, 30000);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  function selectScene(id: string) {
    const item = windows.find(entry => entry.scene.id === id);
    setSceneId(id);
    setBrief(sceneMusicBrief(item?.scene));
    setStart(numberText((item?.startFrame ?? playhead) / rate));
    setLength(numberText(Math.min(120, item ? item.frames / rate : Math.max(0, filmSec - playhead / rate) || 20)));
    setNotice("");
  }
  function recall(id: string) {
    const item = batches.find(entry => entry.id === id);
    const saved = item?.subject?.kind === "production" && item.subject.cutMusic;
    if (!saved) return;
    choose(id);
    setSceneId(saved.sceneId ?? "");
    setStart(numberText(saved.startFrame / saved.frameRate));
    setLength(numberText(saved.frames / saved.frameRate));
    setBrief(sceneMusicBrief(windows.find(item => item.scene.id === saved.sceneId)?.scene));
    setNotice("Using the timing saved with these takes. Check the current picture.");
  }

  const range = CutMusicSchema.safeParse({
    ...(sceneId ? { sceneId } : {}), frameRate: rate, startFrame: start ? Math.round(Number(start) * rate) : -1,
    frames: Math.round(Number(length) * rate), seed: seed ? Number(seed) : -1, port: Number(port),
  });
  const valid = range.success && range.data.seed + count - 1 <= 2147483647 && (!sceneId || !!selected);
  const submit = () => {
    if (!valid || !range.success || !brief.trim() || waiting) return;
    const sent = sendCutMusic(worldId, production.meta.id, range.data, brief, count);
    setWaiting(sent?.requestId ?? null);
    setNotice(sent ? "" : "Reconnect to Studio to generate music.");
  };
  const timing = <>
    <label>Score for<select value={sceneId} onChange={event => selectScene(event.target.value)}>
      <option value="">Custom range</option>
      {windows.map(({ scene }) => <option value={scene.id} key={scene.id}>{scene.number} · {scene.title}</option>)}
    </select></label>
    <div className="fy-score__row">
      <label>Start (s)<input type="number" min={0} step="any" value={start} onChange={e => setStart(e.target.value)} /></label>
      <label>Length (s)<input type="number" min={1 / rate} max={120} step="any" value={length} onChange={e => setLength(e.target.value)} /></label>
    </div>
    <div className="fy-score__row">
      <button type="button" className="fy-score__link" onClick={() => setStart(numberText(playhead / rate))}>From playhead</button>
      {selected && <button type="button" className="fy-score__link" onClick={() => selectScene(sceneId)}>Reset scene</button>}
    </div>
    {selected && selected.startFrame === undefined && <small>Unplaced scene · Check its planned length and start.</small>}
  </>;
  return <div className="fy-score" aria-label="Scene music">
    <div className="fy-score__heading"><strong>Scene music</strong><span role="status">{runtime ? aceMusicLabel(runtime) : "Local · ACE Music"}</span></div>
    {runtime?.state === "starting" && <small>ACE Music is loading. You can keep editing while it warms up.</small>}
    {runtime?.state === "failed" && batch && !compose && <AceMusicControls status={runtime} />}
    {batch && <div className="fy-score__switch" role="group" aria-label="Score tools">
      <button type="button" aria-pressed={!compose} onClick={() => setCompose(false)}>Takes</button>
      <button type="button" aria-pressed={compose} onClick={() => setCompose(true)}>Generate</button>
    </div>}
    {(!batch || compose) && <>
    {timing}
    <label>Instrumental brief<textarea rows={4} maxLength={2000} placeholder="Describe the mood and instruments" value={brief} onChange={e => setBrief(e.target.value)} /></label>
    {!brief && selected && !sceneMusicBrief(selected.scene) && <small>This scene calls for silence. Enter a brief only to override it.</small>}
    <div className="fy-score__row">
      <label>Takes<select value={count} disabled={!!waiting} onChange={e => setCount(Number(e.target.value))}>{[1, 2, 3].map(n => <option key={n}>{n}</option>)}</select></label>
      <label>First seed<input type="number" min={0} max={2147483648 - count} value={seed} disabled={!!waiting} onChange={e => setSeed(e.target.value)} /></label>
    </div>
    <details open={runtime && (!runtime.configured || runtime.state === "failed")}>
      <summary>ACE Music V1 Flash · {port}</summary>
      {runtime ? <AceMusicControls status={runtime} /> : <p>Start ACE Music on this computer.</p>}
      <p>Only the brief and generation settings go to its local library. No cloud fallback.</p>
      <label>Local port<input type="number" min={23765} max={23784} value={port} onChange={e => setPort(e.target.value)} /></label>
    </details>
    <Button variant="primary" disabled={!!waiting || !valid || !brief.trim() || props.disabled} onClick={submit}>
      {waiting ? "Queuing…" : "Generate in background"}
    </Button>
    <small>{valid && range.success ? `$0 · ${cutMusicDuration(range.data)} s per take including trim room · one at a time` : "Check start, length (up to 120 s), seed and port (23765–23784)."}</small>
    </>}
    {/* A take that failed at once (no ACE Music) left this beside its failure. */}
    {notice && !(notice === QUEUED && session?.takes.length && session.takes.every(t => !STILL_MAKING.has(t.status))) && <p role="status">{notice}</p>}
    {batch && !compose && <>
      {batches.length > 1 && <label>Saved batches<select value={batch.id} onChange={e => recall(e.target.value)}>
        {batches.map(b => <option key={b.id} value={b.id}>{b.title} · {new Date(b.updatedAt).toLocaleString()}</option>)}
      </select></label>}
      <details className="fy-score__timing">
        <summary>Edit timing · {selected?.scene.title || "Custom range"} · {start || "—"} s + {length || "—"} s</summary>
        <div>{timing}
          <button className="fy-score__link" type="button" onClick={() => recall(batch.id)}>Use saved timing</button>
        </div>
      </details>
      {session ? <ScoreTakes key={session.id} {...props} sessionId={session.id} takes={session.takes}
        startFrame={start ? Math.round(Number(start) * rate) : -1} frames={Math.round(Number(length) * rate)}
        onBrief={value => { setBrief(value); setCompose(true); }} /> : <small>Opening takes…</small>}
    </>}
  </div>;
}

interface TakesProps extends ScoreProps {
  sessionId: string;
  takes: readonly BenchTake[];
  startFrame: number;
  frames: number;
  onBrief: (brief: string) => void;
}

function ScoreTakes({ worldId, slug, production, sessionId, takes, timeline, transport, filmSec, onMonitor, onCommands,
  disabled, fence, startFrame, frames, artifacts, onBrief }: TakesProps) {
  const jobs = useStoreSelector(store => store.state?.app.jobs);
  const key = auditionKey(worldId, production.meta.id, sessionId);
  const [audition, setAudition] = useState(() => initialAudition(key, takes, timeline, startFrame));
  const [measurements, measure] = useState<Record<string, number>>({});
  const [listen, setListen] = useState(false);
  const [message, setMessage] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const [pending, setPending] = useState<{ id: string; revision: number; fence: string; fit: ScoreFit; label: string } | null>(null);
  const ready = takes.filter(t => t.status === "succeeded" && t.media && t.disposition !== "discarded");
  const take = ready.find(t => t.id === audition.picked) ?? ready[0];
  const path = take?.media ? `.sessions/${sessionId}/media/${take.id}/${take.media.file}` : "";
  const rate = timeline.frameRate;
  const duration = take ? take.media?.info?.durationSec ?? measurements[take.id] : undefined;
  const available = duration && Number.isFinite(duration) ? secondsToFrames(duration, rate) : 0;
  const settings = take && audition.settings[take.id];
  const offset = secondsToFrames(settings?.offsetSec ?? 0, rate);
  const level = settings?.level ?? -12;
  function pick(id: string, adjustment?: { offsetSec: number; level: number }) {
    const next = { picked: id, settings: adjustment ? { ...audition.settings, [id]: adjustment } : audition.settings };
    setAudition(next);
    rememberAudition(key, next);
  }
  const fit = useMemo(() => {
    if (!available || !Number.isSafeInteger(startFrame) || startFrame < 0 || !(frames >= 1 && frames <= 120 * rate)) return null;
    return fitSceneMusic(startFrame, frames, rate, available, offset, level);
  }, [available, startFrame, frames, rate, offset, level]);
  const cue = useMemo(() => fit && path ? auditionMusic(path, fit, rate) : null, [path, fit, rate]);
  const canListen = cue && cue.startSec < filmSec;
  useEffect(() => {
    onMonitor(listen && canListen ? cue : null);
    return () => onMonitor(null);
  }, [listen, canListen, cue, onMonitor]);
  useEffect(() => {
    if (!listen || !cue) return;
    if (!transport.playing) setListen(false);
    else if (!canListen || transport.time >= cue.endSec) {
      transport.setPlaying(false);
      setListen(false);
    }
  }, [listen, canListen, cue, transport.playing, transport.time, transport.setPlaying]);
  const stop = () => {
    audio.current?.pause();
    if (listen) transport.setPlaying(false);
    setListen(false);
  };

  // Keep files the immutable source once. Placement must still name the exact Cut the
  // person clicked on, even if the copy finished after someone else's edit.
  const sent = useRef(false);
  useEffect(() => {
    if (!pending || sent.current) return;
    const kept = takes.find(t => t.id === pending.id)?.keptArtifactId;
    const artifact = kept && artifacts.find(a => a.id === kept);
    if (disabled || pending.fence !== fence || pending.revision !== timeline.revision) {
      setPending(null);
      setMessage("The Cut changed. Check the placement and add again.");
    } else if (artifact) {
      sent.current = true;
      onCommands(placeSceneMusic(timeline, artifact, pending.fit, `cl_${ulid()}`, pending.label), "Add scene music");
      setPending(null);
    }
  }, [pending, takes, artifacts, timeline, disabled, fence, onCommands]);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      setPending(null);
      setMessage("Could not confirm the saved recording. Check the Library before adding again.");
    }, 30000);
    return () => window.clearTimeout(timer);
  }, [pending]);
  function add() {
    if (!take || !fit || disabled || pending) return;
    stop();
    sent.current = false;
    setMessage("");
    setPending({ id: take.id, revision: timeline.revision, fence, fit, label: "ACE Music · Seed " + take.request.requestedSeed });
    if (!take.keptArtifactId || !artifacts.some(a => a.id === take.keptArtifactId)) sendBenchKeep(worldId, sessionId, take.id);
  }

  return <section className="fy-score__takes" aria-label="Audition takes">
    {takes.map(item => {
      const job = jobs?.find(j => j.id === item.jobId);
      const status = job?.status ?? item.status;
      const ready = !!item.media && item.disposition !== "discarded" && item.status === "succeeded";
      const active = ["queued", "running", "submitting"].includes(status);
      return <div key={item.id} className="fy-score__take">
        <button type="button" disabled={!!pending || !ready} aria-pressed={item.id === take?.id} onClick={() => { pick(item.id); setMessage(""); }}>
          <strong>{String.fromCharCode(64 + item.n)} · Seed {item.request.requestedSeed}</strong>
          <span>{ready ? item.media?.info ? numberText(item.media.info.durationSec) + " s" : "Ready" : item.disposition === "discarded" ? "Discarded" : status}</span>
        </button>
        {active && item.jobId && <button type="button" className="fy-score__link" onClick={() => cancelJob(item.jobId!)}>Cancel</button>}
        {!ready && (job?.error || item.error) && <small>{job?.error || item.error}</small>}
      </div>;
    })}
    {take && <>
      <button type="button" className="fy-score__link" onClick={() => onBrief(take.request.brief)}>Reuse this brief</button>
      <label>Full recording<audio key={path} ref={audio} preload="metadata" controls src={mediaUrl(slug, path)}
        onPlay={() => { transport.setPlaying(false); setListen(false); }}
        onLoadedMetadata={e => { const sec = e.currentTarget.duration; if (Number.isFinite(sec)) measure(old => ({ ...old, [take.id]: sec })); }}
        onError={() => setMessage("This recording could not be played. Check the local take in Activity.")} /></label>
      {fit && cue && <>
        {fit.durationFrames < frames && <small>Short take · Music ends before the selected range.</small>}
        {available > frames && <label>Start within take · {numberText(fit.sourceInFrames / rate)} s
          <input aria-label="Start within take" type="range" min={0} max={available - frames} step={1} value={fit.sourceInFrames}
            onChange={e => pick(take.id, { offsetSec: Number(e.target.value) / rate, level })} /></label>}
        <label>Music level · {level} dB<input aria-label="Music level" type="range" min={-36} max={0} value={level}
          onChange={e => pick(take.id, { offsetSec: fit.sourceInFrames / rate, level: Number(e.target.value) })} /></label>
        <small>{numberText(cue.startSec)} – {numberText(cue.endSec)} s · Fades{timeline.mix.speechFirst ? " · Duck under speech" : ""}</small>
        <div className="fy-score__actions">
        <Button disabled={!canListen || !!pending} onClick={() => {
          if (listen) { stop(); return; }
          audio.current?.pause();
          transport.seek(cue.startSec);
          setListen(true);
          transport.setPlaying(true);
        }}>{listen ? "Stop audition" : "Audition with Cut"}</Button>
        <Button variant="primary" disabled={disabled || !!pending} onClick={add}>{pending ? "Saving…" : "Add to timeline"}</Button>
        </div>
      </>}
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
