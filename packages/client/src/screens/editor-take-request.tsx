import { useEffect, useRef, useState } from "react";
import { ulid, type AnimaticApproval, type DomainEvent, type TakeRequest } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { send } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { TopviewApproval } from "./editor-topview.js";

type Inspection = Extract<DomainEvent, { type: "take-score.result" }>["result"];

/** Changing a group, approval or resolution discards its inspection and quote. */
export function TakeRequestPanel({ record, clipIds, worldId, urlFor, disabled, retake }: {
  record: AnimaticApproval; clipIds: string[]; worldId: string; urlFor: (path: string) => string | null; disabled: boolean;
  retake?: { sourceId: string; resolution: TakeRequest["resolution"] };
}) {
  const [resolution, setResolution] = useState<TakeRequest["resolution"]>(retake?.resolution ?? 720);
  const [result, show] = useState<Inspection | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  useEffect(() => onEvent("take-score.result", event => {
    if (event.worldId !== worldId || event.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    show(event.result);
  }), [worldId]);
  const inspect = () => {
    if (pending.current || disabled) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    show(null);
    if (send({ kind: "inspect-take-score", requestId, worldId, productionId: record.productionId, sceneId: record.sceneId,
      approvalId: record.requestId, clipIds, resolution, ...(retake ? { retakeFor: retake.sourceId } : {}) })) return;
    setBusy(false);
    pending.current = null;
    show({ ok: false, reason: "Reconnect to Studio to inspect this take." });
  };
  const score = result?.ok && result.request;
  return <section className="fy-taketiming__review" aria-label="Take Score request">
    <strong>Take Score · Topview HappyWan</strong>
    <label>Resolution
      <select disabled={busy} value={resolution} onChange={event => {
        show(null);
        setResolution(Number(event.target.value) as TakeRequest["resolution"]);
      }}>
        {[480, 720, 1080].map(size => <option key={size} value={size}>{size}p</option>)}
      </select>
    </label>
    <Button size="sm" disabled={busy || disabled} onClick={inspect}>{busy ? "Checking media…" : result ? "Refresh Take Score" : "Build Take Score"}</Button>
    {result && !result.ok && <p role="status">{result.reason}</p>}
    {score && result?.ok && <>
      <p>{score.aspectRatio} · Omni Reference · {score.duration} s · one output</p>
      <p>Keep {score.durationFrames} frames. Trim {score.tailFrames} from the end. Mute the return and keep the Cut’s master sound. Voice matching is unverified.</p>
      <details><summary>Local estimate · {(score.estimate.totalHundredths / 100).toFixed(2)} credits</summary>
        {(score.estimate.hundredthsPerSecond / 100).toFixed(2)} credits/s at the published rate. Check the live price before approval.
      </details>
      <p>Scene {score.sceneId} · {score.frameRate} fps</p>
      {score.pieces.map(piece => <p key={piece.clipId}>{piece.shotId} · Take frames {piece.takeStart}–{piece.takeEnd - 1} · Scene frame {piece.sceneStart}</p>)}
      <p>Check every composition for likenesses. Use featureless figures for acting. Confirm rights to all pictures and voices before sending.</p>
      {[...score.inputImages, ...score.inputAudios].map(item => {
        const url = urlFor(item.bindings[0]!.path);
        return <figure key={item.name}>
          {url ? item.durationSec ? <audio controls preload="none" src={url} /> : <img loading="lazy" src={url} alt={item.name} /> : "Media unavailable"}
          <figcaption><strong>{item.name}</strong>
            {item.bindings.map((binding, i) => <p key={i}>{binding.role} · {binding.subject} · {binding.shotId}</p>)}
            <details><summary>Source files and digest</summary>
              {item.bindings.map((binding, i) => <p key={i}>{binding.path}</p>)}{item.digest}
            </details>
          </figcaption>
        </figure>;
      })}
      <details open><summary>Generation prompt</summary><pre>{score.prompt}</pre></details>
      <details><summary>Resolved request and digest</summary>{result.digest}<pre>{JSON.stringify(score, null, 2)}</pre></details>
      <TopviewApproval key={result.digest} score={score} digest={result.digest} worldId={worldId} disabled={disabled} />
    </>}
  </section>;
}
