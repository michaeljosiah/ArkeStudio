import { useEffect, useMemo, useRef, useState } from "react";
import { returnPictureAndVoices, returnPictureChange, returnVoiceChange, slotShiftsDialogue, ulid, type PauseRevision, type ProductionBundle, type topviewReturnReview, type WorldBundle } from "@arke-studio/contracts";
import { isRemoteSession } from "../lib/remote-session.js";
import { shotLabel } from "../lib/selectors.js";
import { send, useConnection } from "../lib/store.js";
import { onEvent } from "../lib/store/events.js";
import { scenePauseComparison } from "./return-conform-preview.js";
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
export function ReturnPauseDecision({ pauses, confirm, connected, withPicture, singleShot, movesCuts, sourceIn = 0 }: {
  pauses: (Omit<PauseRevision, "clipId"> & { speaker: string; shift: number;
    cues?: string[];
    dip?: { startFrame: number; endFrame: number } | undefined })[];
  confirm: () => void; connected: boolean; withPicture?: boolean; singleShot?: boolean; movesCuts?: boolean; sourceIn?: number;
}) {
  const [reviewing, setReviewing] = useState(false);
  if (!reviewing) return <Button size="sm" disabled={!connected} onClick={() => setReviewing(true)}>Review pause change</Button>;
  const changesPicture = withPicture || sourceIn > 0;
  return <>
    {sourceIn > 0 && <p>Start picture and dialogue at source frame {sourceIn}.
      {movesCuts ? " Check the proposed cuts above." : " The cuts stay in place."}</p>}
    {pauses.map(({ speaker, shift, approvedFrame, workingFrame, lastWord, dip, changes, cues }) => <div key={approvedFrame}>
      {shift === 0 ? <p>{speaker} starts on time at Cut frame {approvedFrame}.</p>
        : <p>{speaker} starts {Math.abs(shift)} {Math.abs(shift) === 1 ? "frame" : "frames"} {shift < 0 ? "early" : "late"}.
          {" "}The first word moves from Cut frame {approvedFrame} to {workingFrame}.</p>}
      {lastWord && <p>The end of the last word {lastWord.approved === lastWord.working
        ? <>stays at Cut frame {lastWord.working}.</>
        : <>moves from Cut frame {lastWord.approved} to {lastWord.working}.</>}</p>}
      {changes.map(pause => <p key={pause.side}>{scenePauseComparison(pause, "line")}</p>)}
      {cues?.map((text, index) => <p key={index}>Sound cue · {text} {shift === 0 ? "stays at" : "follows the first word to"} Cut frame {workingFrame}.</p>)}
      {dip && <p>Speech first lowers the background under the returned words at source frames {dip.startFrame}–{dip.endFrame - 1}.
        The background clips stay in place.</p>}
    </div>)}
    <p>{pauses.some(pause => pause.shift !== 0) && "There isn’t enough spare footage to align the dialogue. "}
      {singleShot ? "Try slot dialogue in mix. Confirmation uses the take’s dialogue only in this shot. Other shots keep their sound."
        : "Try return dialogue in mix and listen to the whole exchange. Confirmation uses the take’s dialogue for every line in this pass."}
      {" "}{changesPicture
        ? "The picture and voices will change together." : "The picture stays on its approved frames."}</p>
    <Button size="sm" variant="outline" onClick={() => setReviewing(false)}>Cancel</Button>{" "}
    <Button size="sm" disabled={!connected} onClick={confirm}>
      {changesPicture ? "Confirm timing and use picture and dialogue" : "Confirm timing and use take dialogue"}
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
  const sourceIn = pair ? pair.proposal.sourceIn + pair.shift : 0;
  const place = () => { if (pair) apply(sourceId, pair.expectedDigest, pair.groupId, "picture-and-take"); };
  return <section aria-label="Dialogue on the Cut">
    {notice && <p role="status">{notice}</p>}
    {busy ? <p role="status">Updating the Cut…</p> : pair ? <>
      <strong>Picture and dialogue · {pair.proposal.slots.map(slot => shotLabel(production, slot.shotId, "Shot")).join(" · ")}</strong>
      <p>Try return dialogue in mix. Listen for the right speakers. The checked lines replace the masters in this edit.
        Undo restores the previous pictures and recordings together.</p>
      {pair.proposal.moves.map(move => <p key={move.clipId}>{shotLabel(production, move.shotId, "Shot")} starts at scene frame {move.sceneStart}
        {" "}instead of {move.approvedStart}.</p>)}
      {sourceIn > 0 && !pair.checked.pauses.length && <p>Start picture and dialogue at source frame {sourceIn} to keep the approved pauses.</p>}
      {pair.checked.pauses.length ? <ReturnPauseDecision key={pair.expectedDigest} withPicture sourceIn={sourceIn} movesCuts={pair.proposal.moves.length > 0}
        pauses={pair.checked.pauses} connected={connected} confirm={place} />
        : <Button size="sm" disabled={!connected} onClick={place}>Use picture and checked dialogue</Button>}
    </> : !change ?
      <p>Check each line against its master. To try one shot from a longer take, look for Compare first word with master in Slot preview.</p>
      : change.checked?.pauses.length ? <ReturnPauseDecision key={change.expectedDigest} pauses={change.checked.pauses} connected={connected} sourceIn={change.shift}
          singleShot={change.checked.singleShot} confirm={() => apply(sourceId, change.expectedDigest, change.groupId, change.sound)} /> : <>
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
export function ReturnConformAction({ world, review, groupId, sourceInFrame, firstWord, disabled }: {
  world: WorldBundle; review: NonNullable<ReturnType<typeof topviewReturnReview>>; groupId?: string | undefined; disabled: boolean;
  sourceInFrame?: number | undefined; firstWord?: boolean;
}) {
  const productionId = review.retake?.record.productionId;
  const { busy, notice, connected, apply } = useConform(world.meta.worldId, productionId, sourceInFrame);
  const production = world.productions.find(item => item.meta.id === productionId);
  const change = groupId && production && returnPictureChange(production, review, groupId, sourceInFrame);
  const sourceId = review.retake?.sourceId;
  const pair = useMemo(() => firstWord && groupId && sourceInFrame !== undefined && production && sourceId && !isRemoteSession() &&
    returnPictureAndVoices(production, world.artifacts, sourceId, { clipId: groupId, start: sourceInFrame }),
  [firstWord, groupId, sourceInFrame, production, world.artifacts, sourceId]);
  const master = firstWord && change && (change.shiftedMaster || pair) && !isRemoteSession() ? change : null;
  if (!groupId && !notice && !busy) return null;
  return <section aria-label="Apply proposed picture">
    {notice && <p role="status">{notice}</p>}
    {busy ? <p role="status">Updating the Cut…</p> : !groupId ? null : pair || master ? <>
      {pair && <>
        <p>Use source frames {pair.proposal.sourceIn}–{pair.proposal.sourceEnd - 1} for {shotLabel(production, pair.proposal.slots[0]!.shotId, "Shot")}.
          The checked dialogue replaces the master in this shot. Other shots stay in place.
          Undo restores the picture and recording together.</p>
        {pair.checked.pauses.length ? <ReturnPauseDecision key={pair.expectedDigest} withPicture singleShot
          pauses={pair.checked.pauses} connected={connected && !disabled} sourceIn={pair.proposal.sourceIn}
          confirm={() => apply(pair.sourceId, pair.expectedDigest, pair.groupId, "picture-and-take")} />
          : <Button size="sm" disabled={disabled || !connected}
            onClick={() => apply(pair.sourceId, pair.expectedDigest, pair.groupId, "picture-and-take")}>
            Use this shot and checked dialogue
          </Button>}
      </>}
      {master && <>
        <p>Use source frames {master.proposal.sourceIn}–{master.proposal.sourceEnd - 1} with the original recording.
          The movie stays muted. Watch with master to check sync before delivery.</p>
        <Button size="sm" variant="outline" disabled={disabled || !connected}
          onClick={() => apply(master.sourceId, master.expectedDigest, master.groupId)}>
          Use this shot with master dialogue
        </Button>
      </>}
    </> :
      sourceInFrame !== undefined && slotShiftsDialogue(review, groupId, sourceInFrame) ?
      <p>Preview only. Moving picture under dialogue needs a new sync review. Try the planned start.</p> :
      !change || isRemoteSession() ?
      <p>Preview only. Check the filed segments, picture findings and current edit in Studio.</p> : <>
      <p>{sourceInFrame === undefined && !change.proposal.sourceIn ? "Replace the picture in" :
        <>Use source frames {change.proposal.sourceIn}–{change.proposal.sourceEnd - 1} for</>}{" "}
        scene frames {change.proposal.sceneStart}–{change.proposal.sceneStart + change.proposal.duration - 1}.
        Keep the approved sound. The return stays muted. Undo restores picture and timing together.</p>
      <Button size="sm" disabled={disabled || !connected} onClick={() => apply(change.sourceId, change.expectedDigest, change.groupId)}>
        {sourceInFrame !== undefined ? "Use slot muted" : change.proposal.moves.length ? "Use proposed cuts muted" : "Use all shots muted"}
      </Button>
    </>}
  </section>;
}
