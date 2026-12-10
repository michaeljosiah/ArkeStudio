import { TELL_KINDS, TELL_LABELS, locateReviewedPassage, type ChapterReview, type ReviewTells, type TellKind } from "@arke-studio/contracts";
import { TellStrip } from "../components/chapter-tells.js";
import type { TellMarks, TellMarkPassage } from "../components/editor/tell-marks.js";
import { Button } from "../components/ui.js";

const EXPLANATIONS: Record<TellKind, string> = {
  three: "Three parallel details or phrases give a sentence its rhythm.",
  list: "A series of items accumulates where one detail might do the work.",
  metaphor: "A figure or comparison recasts the image.",
  notxy: "A correction sets one description against another.",
  pivot: "A short line turns or sums up the preceding thought.",
  shorthand: "A feeling is named or summed up in a quotable line.",
};

export function manuscriptTellMarks(review: ChapterReview, live: string, current: string | null, kind: TellKind | null): TellMarks {
  const reading = review.tells!;
  const passages: TellMarkPassage[] = [];
  for (const [index, passage] of reading.passages.entries()) {
    const range = locateReviewedPassage(review.body, live, passage);
    if (!range) continue;
    const delta = range.start - passage.start;
    const tells = reading.tells.filter(tell => tell.start >= passage.start && tell.end <= passage.end &&
      review.body.startsWith(tell.quote, tell.start)).map(tell => ({ kind: tell.kind, start: tell.start + delta, end: tell.end + delta }));
    passages.push({ id: passage.id, number: index + 1, ...range, kept: !!review.passageDecisions?.[passage.id], tells });
  }
  // The strip uses the reviewed chapter clock. Anchors from that chapter cannot be used on different prose.
  return { body: live, passages, bars: live === review.body ? reading.strip.map(bar => bar.start) : [], passage: current, kind };
}

export interface ChapterTellNoteProps {
  reading: ReviewTells;
  current: string | null;
  kind: TellKind | null;
  decision?: "intentional" | "dismissed";
  changed: boolean;
  disabled: boolean;
  onPick: (id: string) => void;
  onKind: (kind: TellKind | null) => void;
  onJump?: (start: number) => void;
  onDecide: (decision: "intentional" | "dismissed" | "open") => void;
}

export function ChapterTellNote({ reading, current, kind, decision, changed, disabled, onPick, onKind, onJump, onDecide }: ChapterTellNoteProps) {
  const index = reading.passages.findIndex(passage => passage.id === current);
  const passage = reading.passages[index];
  const counts = passage?.densest.byKind;
  const navigate = (by: number) => onPick(reading.passages[(index + reading.passages.length + by) % reading.passages.length]!.id);
  return <section className="fy-tell-note" aria-label="AI tells in the manuscript">
    <TellStrip reading={reading} {...(onJump ? { onJump } : {})} />
    <header>
      <strong>{passage ? `${index + 1}. AI tells` : "AI tells"}</strong>
      {passage && <span>{changed ? "Changed" : decision === "intentional" ? "Intentional" : decision === "dismissed" ? "Dismissed" : "Crowded"}</span>}
      <details className="fy-tell-help"><summary>What counts</summary><div><dl>{TELL_KINDS.map(k => <div key={k}><dt>{TELL_LABELS[k]}</dt><dd>{EXPLANATIONS[k]}</dd></div>)}</dl>
        <p>Flagged at {reading.line} in any {reading.stretchWords} words, or {reading.kindLine} of one kind. The line is provisional.</p>
      </div></details>
      {reading.passages.length > 1 && <nav aria-label="Crowded passages">
        <button type="button" aria-label="Previous crowded passage" onClick={() => navigate(-1)}>‹</button>
        <button type="button" aria-label="Next crowded passage" onClick={() => navigate(1)}>›</button>
      </nav>}
    </header>
    {passage && counts ? <>
      <p>{changed ? "Previously " : ""}<strong>{passage.densest.count}</strong> in {passage.densest.words} words · Line {reading.line}</p>
      {!changed && !decision && <div className="fy-tell-kinds">{TELL_KINDS.filter(k => counts[k] > 0).map(k => (
        <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(kind === k ? null : k)}>
          <span>{TELL_LABELS[k]}</span><i aria-hidden="true" data-crowded={counts[k] >= reading.kindLine}>{Array.from({ length: Math.min(7, counts[k]) }, () => "●").join("")}</i>
          <b>{counts[k]}</b>
        </button>
      ))}</div>}
      {!changed && <div className="fy-note__acts">{decision
        ? <Button disabled={disabled} onClick={() => onDecide("open")}>Reopen</Button>
        : <><Button disabled={disabled} onClick={() => onDecide("intentional")}>Intentional</Button><Button disabled={disabled} onClick={() => onDecide("dismissed")}>Dismiss</Button></>}
      </div>}
    </> : <p>{changed ? "The chapter has changed since this check." : `None crowded. ${reading.tells.length} tells in ${reading.words.toLocaleString("en-GB")} words, spread out.`}</p>}
  </section>;
}
