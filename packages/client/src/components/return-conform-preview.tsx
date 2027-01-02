import { memo } from "react";
import type { ReturnConform, ReturnScenePause } from "@arke-studio/contracts";
import { Button } from "./ui.js";

function change(delta: number) {
  if (!delta) return "on cue";
  const n = Math.abs(delta);
  return n + (n === 1 ? " frame" : " frames") + (delta < 0 ? " earlier" : " later");
}

function gapChange(guide: number, words: number) {
  const delta = words - guide;
  const n = Math.abs(delta);
  return delta === 0 ? "same length" : n + (n === 1 ? " frame" : " frames") + (delta < 0 ? " shorter" : " longer");
}

export function scenePauseComparison(pause: ReturnScenePause, context: "line" | "take") {
  const before = pause.side === "before";
  const label = pause.sceneEdge ? (before ? "Scene start to first word" : "Last word to scene end")
    : context === "take" ? (before ? "Before this take" : "After this take")
    : before ? "Before the line" : "After the line";
  return label + " · " + pauseComparison(pause.master, pause.words);
}

export function pauseComparison(master: number, words: number) {
  const count = (n: number) => n + (n === 1 ? " frame" : " frames");
  return "Master pause " + count(master) + " · " + (words < 0 ? "Return overlaps by " + count(-words)
    : "Return pause " + count(words) + " · " + gapChange(master, words));
}

/** Compare the proposed footage to the drawing at the same approved
 * scene frame. No selection, timeline command or approval lives here. */
export const ReturnConformPreview = memo(function ReturnConformPreview({ shotName, proposals, active, playing, compare, play, close }: {
  shotName: (id: string) => string;
  proposals: ReturnConform[]; active: string | null; playing: boolean;
  compare: (proposal: ReturnConform, sceneFrame: number) => void;
  play: (proposal: ReturnConform) => void; close: () => void;
}) {
  if (!proposals.length) return null;
  const matched = proposals.every(proposal => !proposal.moves.length);
  const shifted = matched && proposals[0]!.sourceIn > 0;
  return <section aria-label="Neighbouring cuts">
    <strong>{shifted ? "Keep the approved cuts" : matched ? "Picture cuts match the plan" : "Compare neighbouring cuts"}</strong>
    <p>{matched ? "Check the shots together at the approved timing." : "Try a different cut at normal speed. The outside frames stay fixed."}
      {" "}Playback is muted and leaves the edit unchanged.</p>
    {proposals.map(proposal => {
      const { id, slots, sceneStart, duration, moves, lines } = proposal;
      return <div key={id} style={{ marginBlock: 8 }}>
        <strong>{slots.map(slot => shotName(slot.shotId)).join(" · ")} · scene frames {sceneStart}–{sceneStart + duration - 1}</strong>
        {shifted && <p>Start at source frame {proposal.sourceIn} to line up the cuts. Check sync with the masters before delivery.</p>}
        {moves.map(slot => <div key={slot.clipId} style={{ marginBlock: 6 }}>
          <p>{shotName(slot.shotId)} would start {change(slot.sceneStart - slot.approvedStart)}.</p>
          <Button size="sm" variant="outline" onClick={() => compare(proposal, slot.approvedStart)}>Approved cut · {slot.approvedStart}</Button>{" "}
          <Button size="sm" variant="outline" onClick={() => compare(proposal, slot.sceneStart)}>Proposed cut · {slot.sceneStart}</Button>
        </div>)}
        {lines === null ? <p>Picture comparison only. Dialogue timing is unverified.</p> : lines.length > 0 && <>
          <p>{lines[0]!.masterFrame !== undefined ? "Compare the measured words in the master and return."
            : "Compare the approved guides with the returned words. Guides can include silence."} No pause or cue has moved.</p>
          {lines.map(({ speaker, guideFrame, masterFrame, wordFrame, delta, gap }, index) =>
            <div key={index}>
              <Button size="sm" variant="ghost" onClick={() => compare(proposal, wordFrame)}>{speaker} · first word {wordFrame}</Button>
              {" "}{masterFrame !== undefined ? "Master " + masterFrame : "Guide " + guideFrame} · {change(delta)}
              {gap && (gap.master !== undefined ? <p>{pauseComparison(gap.master, gap.words)}</p>
                : <p>Guide gap {gap.guide} frames · {gap.words < 0 ? "Words overlap by " + -gap.words + " frames"
                  : "Word gap " + gap.words + " frames · " + gapChange(gap.guide, gap.words)}</p>)}
            </div>)}
        </>}
        <Button size="sm" disabled={playing} onClick={() => play(proposal)}>{matched ? "Play shots together" : "Play proposed cuts"}</Button>{" "}
        {active === id && <Button size="sm" variant="outline" onClick={close}>Return to approved plan</Button>}
      </div>;
    })}
  </section>;
});
