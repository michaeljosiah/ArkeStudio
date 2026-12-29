import { useEffect, useRef, useState } from "react";
import { returnPictureChange, slotShiftsDialogue, ulid, type topviewReturnReview, type WorldBundle } from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { Button } from "./ui.js";

/** Active only after the director compares or plays a proposed cut.
 * No spend, sound replacement or delivery approval is part of this edit. */
export function ReturnConformAction({ world, review, groupId, sourceInFrame, disabled }: {
  world: WorldBundle; review: NonNullable<ReturnType<typeof topviewReturnReview>>; groupId?: string | undefined; disabled: boolean;
  sourceInFrame?: number | undefined;
}) {
  const worldId = world.meta.worldId, productionId = review.retake?.record.productionId;
  const production = world.productions.find(item => item.meta.id === productionId);
  const change = groupId && production && returnPictureChange(production, review, groupId, sourceInFrame);
  const connected = useConnection() === "open";
  const pending = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => onEvent("return-conform.result", event => {
    if (event.worldId !== worldId || event.requestId !== pending.current) return;
    pending.current = null;
    setBusy(false);
    setNotice(event.reason);
  }), [worldId]);
  useEffect(() => {
    if (connected || !pending.current) return;
    pending.current = null;
    setBusy(false);
    setNotice("Reconnect and check the Cut before continuing.");
  }, [connected]);
  function apply() {
    if (!change || !productionId || disabled || !connected || pending.current || isRemoteSession()) return;
    const requestId = ulid();
    pending.current = requestId;
    setNotice("");
    setBusy(true);
    const { sourceId, expectedDigest, groupId } = change;
    if (send({ kind: "apply-return-conform", requestId, worldId, productionId, sourceId, expectedDigest, groupId, sourceInFrame })) return;
    pending.current = null;
    setBusy(false);
    setNotice("Reconnect to Studio to use the proposed cuts.");
  }
  if (!groupId && !notice && !busy) return null;
  return <section aria-label="Apply proposed picture">
    {notice && <p role="status">{notice}</p>}
    {busy ? <p role="status">Updating the Cut…</p> : !groupId ? null :
      sourceInFrame !== undefined && slotShiftsDialogue(review, groupId, sourceInFrame) ?
      <p>Preview only. Moving picture under dialogue needs a new sync review. Try the planned start.</p> :
      !change || isRemoteSession() ?
      <p>Preview only. Check the filed segments, picture findings and current edit in Studio.</p> : <>
      <p>{sourceInFrame === undefined ? "Replace the drawings in" :
        <>Use source frames {sourceInFrame}–{change.proposal.sourceEnd - 1} for</>}{" "}
        scene frames {change.proposal.sceneStart}–{change.proposal.sceneStart + change.proposal.duration - 1}.
        Keep the approved sound. The return stays muted. Undo restores picture and timing together.</p>
      <Button size="sm" disabled={disabled || !connected} onClick={apply}>
        {sourceInFrame === undefined ? "Use proposed cuts muted" : "Use slot muted"}
      </Button>
    </>}
  </section>;
}
