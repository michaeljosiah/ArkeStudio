import { useEffect, useRef, useState } from "react";
import { returnRestoration, ulid, type ProductionBundle } from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { reviewableTakesForShot, shotLabel } from "../lib/selectors.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { Button } from "./ui.js";

function range(value: { startFrame: number; durationFrames: number }) {
  return value.startFrame + "–" + (value.startFrame + value.durationFrames - 1);
}

/** The rejection sheet can include feedback with the reviewed restoration.
 * Never fall back to a generic Undo. */
export function ReturnRestoration({ worldId, production, takeId, shotId, rejection }: {
  worldId: string; production: ProductionBundle; takeId: string; shotId: string;
  rejection?: { citation: { sheet: string; field: "appearance"; note: string }; onBusy: (busy: boolean) => void; onRestored: () => void };
}) {
  const connected = useConnection() === "open";
  const [reviewing, review] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef<string | null>(null);
  const productionId = production.meta.id;
  const onBusy = rejection?.onBusy, onRestored = rejection?.onRestored;
  useEffect(() => onEvent("return-restoration.result", event => {
    if (event.worldId !== worldId || event.productionId !== productionId || event.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    onBusy?.(false);
    review(null);
    setNotice(event.reason);
    if (event.status === "restored") onRestored?.();
  }), [worldId, productionId, onBusy, onRestored]);
  useEffect(() => {
    if (connected) return;
    review(null);
    if (!pending.current) return;
    pending.current = null;
    setBusy(false);
    onBusy?.(false);
    setNotice("Reconnect and check the current Cut before continuing.");
  }, [connected, onBusy]);

  const previousTake = (shot: string, id: string) => {
    const index = reviewableTakesForShot(production, shot).findIndex(item => item.id === id);
    return index < 0 ? "Previous take" : "Previous take " + (index + 1);
  };
  const selected = production.selections[shotId]?.acceptedTakeId === takeId;
  if (!selected && !notice && !busy) return null;
  const plan = returnRestoration(production, takeId, shotId);
  const dialogue = !!plan?.dialogue.length;
  const restore = () => {
    if (!plan || reviewing !== plan.timelineHash || !connected || pending.current || isRemoteSession()) return;
    const requestId = ulid();
    pending.current = requestId;
    setBusy(true);
    onBusy?.(true);
    setNotice("");
    if (send({ kind: "restore-topview-return", requestId, worldId, productionId, takeId, shotId,
      ...(rejection && { citation: rejection.citation }),
      baseRevision: plan.baseRevision, timelineHash: plan.timelineHash })) return;
    pending.current = null;
    setBusy(false);
    onBusy?.(false);
    setNotice("Reconnect to Studio to restore the previous picture.");
  };
  return <section aria-label="Restore picture">
    {notice && <p role="status">{notice}</p>}
    {busy ? <p role="status">Restoring the previous picture…</p> : !selected ? null : isRemoteSession() ?
      <p>Open Studio on the host to restore the previous picture.</p> : !plan ?
      <p>Studio can’t restore this picture separately from other edits. Review the selection in the Cut.</p>
      : reviewing !== plan.timelineHash ?
        <Button size="sm" variant="outline" disabled={!connected} onClick={() => {
          setNotice("");
          review(plan.timelineHash);
        }}>Review restoration</Button> : <>
        <strong>{rejection ? `Reject for ${shotLabel(production, shotId, "Shot")} and undo this placement?` : "Undo this return placement?"}</strong>
        {plan.laterPlacements > 0 && <p>Later independent takes will stay on the Cut.</p>}
        {plan.laterMixEdits > 0 && <p>Your later mix settings will stay in place.</p>}
        <ul>
          {plan.selections.map(({ shotId, previous, picture, continuity }) => <li key={shotId}>
            {shotLabel(production, shotId, "Shot")}{picture && <> · {previous?.acceptedTakeId ? previousTake(shotId, previous.acceptedTakeId) : "Previous picture"}
              {previous?.trimInSec ? " · trim " + previous.trimInSec + " s" : ""}</>}
            {continuity && " · Restore continuity frame"}
          </li>)}
          {plan.changes.map(({ shotId, from, to, restoreSound }) =>
            <li key={shotId + from.startFrame}>{shotLabel(production, shotId, "Shot")} · Cut frames {range(from)}
              {range(from) !== range(to) && " → " + range(to)}
              {from.sourceFrame !== null && " · Current take from source frame " + from.sourceFrame}
              {to.sourceFrame !== null && " · Previous take from source frame " + to.sourceFrame}
              {restoreSound && " · Restore the previous sound setting"}</li>)}
          {plan.dialogue.map(({ clipId, startFrame, source, speaker }) =>
            <li key={clipId}>Restore master dialogue · {speaker} · Cut frame {startFrame}
              {source.takeSound?.pauseDigest && " · Restore approved timing"}</li>)}
        </ul>
        <p>The take, review history and charge stay on file. {plan.combined
          ? <>Redo restores picture and take dialogue together.{plan.soundUndos.length > 0 && " Redo again for later voice choices."}</>
          : plan.soundUndos.length > 1
          ? `Redo restores the picture first, then your ${plan.soundUndos.length} dialogue choices in order.`
          : dialogue
          ? "Redo once for the picture and again for the take’s dialogue."
          : "You can redo this edit in the Cut."}</p>
        <Button size="sm" variant="outline" onClick={() => review(null)}>{rejection ? "Back" : "Cancel"}</Button>{" "}
        <Button size="sm" disabled={!connected} onClick={restore}>
          {rejection ? "Reject and restore picture" : "Restore previous picture"}{dialogue && " and dialogue"}
        </Button>
      </>}
  </section>;
}
