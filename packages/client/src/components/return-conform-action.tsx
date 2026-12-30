import { useEffect, useRef, useState } from "react";
import { returnPictureAndVoices, returnPictureChange, returnVoiceChange, slotShiftsDialogue, ulid, type ProductionBundle, type topviewReturnReview, type WorldBundle } from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { pauseComparison } from "./return-conform-preview.js";
import { Button } from "./ui.js";

function useConform(worldId: string, productionId: string | undefined, sourceInFrame?: number) {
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
  function apply(sourceId: string, expectedDigest: string, groupId: string, sound?: "take" | "master" | "picture-and-take") {
    if (!productionId || !connected || pending.current || isRemoteSession()) return;
    const requestId = ulid();
    pending.current = requestId;
    setNotice("");
    setBusy(true);
    if (send({ kind: "apply-return-conform", requestId, worldId, productionId, sourceId, expectedDigest, groupId, sourceInFrame, ...(sound ? { sound } : {}) })) return;
    pending.current = null;
    setBusy(false);
    setNotice("Reconnect to Studio to update the Cut.");
  }
  return { busy, notice, connected, apply };
}

/** Keep the decision local until the director confirms this exact comparison. */
export function ReturnPauseDecision({ pauses, confirm, connected, withPicture }: {
  pauses: { speaker: string; shift: number; approvedFrame: number; workingFrame: number;
    changes: { side: "before" | "after"; master: number; words: number }[];
    dip?: { startFrame: number; endFrame: number } | undefined }[];
  confirm: () => void; connected: boolean; withPicture?: boolean;
}) {
  const [reviewing, setReviewing] = useState(false);
  if (!reviewing) return <Button size="sm" disabled={!connected} onClick={() => setReviewing(true)}>Review pause change</Button>;
  return <>
    {pauses.map(({ speaker, shift, approvedFrame, workingFrame, dip, changes }) => <div key={approvedFrame}>
      <p>{speaker} starts {Math.abs(shift)} {Math.abs(shift) === 1 ? "frame" : "frames"} {shift < 0 ? "early" : "late"}.
        {" "}The first word moves from Cut frame {approvedFrame} to {workingFrame}.</p>
      {changes.map(({ side, master, words }) => <p key={side}>
        {side === "before" ? "Before the line" : "After the line"} · {pauseComparison(master, words)}
      </p>)}
      {dip && <p>Speech first lowers the background under the returned words at source frames {dip.startFrame}–{dip.endFrame - 1}.
        The background clips stay in place.</p>}
    </div>)}
    <p>There isn’t enough spare footage to align the dialogue. Try return dialogue in mix and listen to the whole exchange.
      Confirmation uses the take’s dialogue for every line in this pass. {withPicture
        ? "The picture and voices will change together." : "The picture stays on its approved frames."}</p>
    <Button size="sm" variant="outline" onClick={() => setReviewing(false)}>Cancel</Button>{" "}
    <Button size="sm" disabled={!connected} onClick={confirm}>
      {withPicture ? "Confirm timing and use picture and dialogue" : "Confirm timing and use take dialogue"}
    </Button>
  </>;
}

export function ReturnVoiceAction({ world, production, sourceId }: {
  world: WorldBundle; production: ProductionBundle; sourceId: string;
}) {
  const { busy, notice, connected, apply } = useConform(world.meta.worldId, production.meta.id);
  if (isRemoteSession()) return null;
  const change = returnVoiceChange(production, world.artifacts, sourceId);
  const pair = !change && returnPictureAndVoices(production, world.artifacts, sourceId);
  const place = () => { if (pair) apply(sourceId, pair.expectedDigest, pair.groupId, "picture-and-take"); };
  return <section aria-label="Dialogue on the Cut">
    {notice && <p role="status">{notice}</p>}
    {busy ? <p role="status">Updating the Cut…</p> : pair ? <>
      <strong>Picture and dialogue · {pair.proposal.slots.map(slot => slot.shotId).join(" · ")}</strong>
      <p>Try return dialogue in mix. Listen for the right speakers. The checked lines replace the masters in this edit.
        Undo restores the previous pictures and recordings together.</p>
      {pair.proposal.moves.map(move => <p key={move.clipId}>{move.shotId} starts at scene frame {move.sceneStart}
        {" "}instead of {move.approvedStart}.</p>)}
      {pair.shift > 0 && <p>Start picture and dialogue at source frame {pair.shift} to keep the approved pauses.</p>}
      {pair.checked.pauses.length ? <ReturnPauseDecision key={pair.expectedDigest} withPicture
        pauses={pair.checked.pauses} connected={connected} confirm={place} />
        : <Button size="sm" disabled={!connected} onClick={place}>Use picture and checked dialogue</Button>}
    </> : !change ?
      <p>Keep the master. Use the complete muted picture and check each line’s words, first word and end against the approved recordings.</p>
      : change.checked?.pauses.length ? <ReturnPauseDecision key={change.expectedDigest} pauses={change.checked.pauses} connected={connected}
          confirm={() => apply(sourceId, change.expectedDigest, change.groupId, change.sound)} /> : <>
      <p>{change.shift ? <>The line starts late. Try return dialogue in mix from source frame {change.shift}.
        Start picture and voice together there. Both cuts and the approved pauses stay in place.</>
        : change.restorePicture ? "Restore the recordings and the original picture start together."
        : change.sound === "take"
        ? "The words and measured line edges match. Listen for the right speakers and any stray sound. Replace only those voices on the Cut. Keep the recordings on file."
        : "The Cut plays the take during dialogue. Restore the original recordings without changing the picture."}</p>
      <Button size="sm" disabled={!connected} onClick={() => apply(sourceId, change.expectedDigest, change.groupId, change.sound)}>
        {change.shift ? "Use picture and dialogue from frame " + change.shift
          : change.restorePicture ? "Restore master and picture start"
          : change.sound === "take" ? "Use checked take dialogue" : "Restore master dialogue"}
      </Button>
    </>}
  </section>;
}

/** Active only after the director compares or plays a proposed cut.
 * No spend, sound replacement or delivery approval is part of this edit. */
export function ReturnConformAction({ world, review, groupId, sourceInFrame, disabled }: {
  world: WorldBundle; review: NonNullable<ReturnType<typeof topviewReturnReview>>; groupId?: string | undefined; disabled: boolean;
  sourceInFrame?: number | undefined;
}) {
  const productionId = review.retake?.record.productionId;
  const { busy, notice, connected, apply } = useConform(world.meta.worldId, productionId, sourceInFrame);
  const production = world.productions.find(item => item.meta.id === productionId);
  const change = groupId && production && returnPictureChange(production, review, groupId, sourceInFrame);
  if (!groupId && !notice && !busy) return null;
  return <section aria-label="Apply proposed picture">
    {notice && <p role="status">{notice}</p>}
    {busy ? <p role="status">Updating the Cut…</p> : !groupId ? null :
      sourceInFrame !== undefined && slotShiftsDialogue(review, groupId, sourceInFrame) ?
      <p>Preview only. Moving picture under dialogue needs a new sync review. Try the planned start.</p> :
      !change || isRemoteSession() ?
      <p>Preview only. Check the filed segments, picture findings and current edit in Studio.</p> : <>
      <p>{sourceInFrame === undefined ? "Replace the picture in" :
        <>Use source frames {sourceInFrame}–{change.proposal.sourceEnd - 1} for</>}{" "}
        scene frames {change.proposal.sceneStart}–{change.proposal.sceneStart + change.proposal.duration - 1}.
        Keep the approved sound. The return stays muted. Undo restores picture and timing together.</p>
      <Button size="sm" disabled={disabled || !connected} onClick={() => apply(change.sourceId, change.expectedDigest, change.groupId)}>
        {sourceInFrame !== undefined ? "Use slot muted" : change.proposal.moves.length ? "Use proposed cuts muted" : "Use all shots muted"}
      </Button>
    </>}
  </section>;
}
