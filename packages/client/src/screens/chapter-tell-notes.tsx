import { TELL_KINDS, TELL_LABELS, type ChapterReview, type ReviewTells, type TellKind } from "@arke-studio/contracts";
import { manuscriptPassageViews, type PassageView } from "../lib/chapter-passage-checks.js";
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

export function manuscriptTellMarks(review: ChapterReview, live: string, current: string | null, kind: TellKind | null,
  views = manuscriptPassageViews(review, live), bars = live === review.body ? review.tells!.strip.map(bar => bar.start) : []): TellMarks {
  const reading = review.tells!;
  const passages: TellMarkPassage[] = [];
  for (const [index, passage] of reading.passages.entries()) {
    const view = views.get(passage.id);
    for (const mark of view?.marks ?? []) {
      passages.push({ id: passage.id, number: index + 1, ...mark, kept: !!view?.decision });
    }
  }
  // The strip uses the reviewed chapter clock. Anchors from that chapter cannot be used on different prose.
  return { body: live, passages, bars, passage: current, kind };
}

export interface ChapterTellNoteProps {
  reading: ReviewTells;
  current: string | null;
  kind: TellKind | null;
  decision?: "intentional" | "dismissed";
  changed: boolean;
  view?: PassageView;
  historicalStrip?: boolean;
  waiting?: boolean;
  error?: string;
  canCheck?: boolean;
  needsSave?: boolean;
  onCheck?: () => void;
  onStop?: () => void;
  rewrite?: { onPress: () => void; disabled: boolean };
  rewriteStatus?: React.ReactNode;
  disabled: boolean;
  onPick: (id: string) => void;
  onKind: (kind: TellKind | null) => void;
  onJump?: (start: number) => void;
  onDecide: (decision: "intentional" | "dismissed" | "open") => void;
}

function sparseReading({ tells, words }: ReviewTells): string {
  const tellCount = `${tells.length} ${tells.length === 1 ? "tell" : "tells"}`;
  const wordCount = `${words.toLocaleString("en-GB")} ${words === 1 ? "word" : "words"}`;
  return `None crowded. ${tellCount} in ${wordCount}${tells.length > 1 ? ", spread out" : ""}.`;
}

export function ChapterTellNote({ reading, current, kind, decision, changed, view, historicalStrip, waiting, error, canCheck, needsSave, onCheck, onStop, rewrite, rewriteStatus, disabled, onPick, onKind, onJump, onDecide }: ChapterTellNoteProps) {
  const index = reading.passages.findIndex(passage => passage.id === current);
  const passage = reading.passages[index];
  const state = view?.state ?? (changed ? "changed" : "original");
  const original = state === "original", checked = state === "cleared" || state === "crowded";
  const density = view?.count ?? passage?.densest;
  const counts = density?.byKind;
  const label = { original: decision === "intentional" ? "Intentional" : decision === "dismissed" ? "Dismissed" : "Crowded",
    changed: "Changed", unlocated: "Changed", checking: "Checking…", failed: "Check failed", stopped: "Check stopped",
    cleared: "Cleared", crowded: decision === "intentional" ? "Intentional" : decision === "dismissed" ? "Dismissed" : "Still crowded" }[state];
  const navigate = (by: number) => onPick(reading.passages[(index + reading.passages.length + by) % reading.passages.length]!.id);
  return <section className="fy-tell-note" aria-label="AI tells in the manuscript">
    {historicalStrip && <small>Original chapter strip</small>}
    <TellStrip reading={reading} {...(onJump ? { onJump } : {})} />
    <header>
      <strong>{passage ? `${index + 1}. AI tells` : "AI tells"}</strong>
      {passage && !rewriteStatus && <span role="status">{waiting ? "Starting check…" : label}</span>}
      <details className="fy-tell-help"><summary>What counts</summary><div><dl>{TELL_KINDS.map(k => <div key={k}><dt>{TELL_LABELS[k]}</dt><dd>{EXPLANATIONS[k]}</dd></div>)}</dl>
        <p>Flagged at {reading.line} in any {reading.stretchWords} words, or {reading.kindLine} of one kind. The line is provisional.</p>
      </div></details>
      {reading.passages.length > 1 && <nav aria-label="Crowded passages">
        <button type="button" aria-label="Previous crowded passage" onClick={() => navigate(-1)}>‹</button>
        <button type="button" aria-label="Next crowded passage" onClick={() => navigate(1)}>›</button>
      </nav>}
    </header>
    {rewriteStatus ?? (passage && counts && density ? <>
      <p>{!original && !checked ? "Previously " : ""}<strong>{density.count}</strong> in {density.words} words
        {checked && view?.before && view.comparable && <> · was {view.before.count}</>} · Line {reading.line}</p>
      {checked && !view?.comparable && <p>Original review included dialogue. This check counts narration.</p>}
      {state === "unlocated" && <p>The passage can no longer be located. Review the current chapter to place it again.</p>}
      {view?.detail && <p>{view.detail}</p>}
      {error && <p role="alert">{error}</p>}
      {(original || state === "crowded") && !decision && <div className="fy-tell-kinds">{TELL_KINDS.filter(k => counts[k] > 0).map(k => (
        <button key={k} type="button" aria-pressed={kind === k} onClick={() => onKind(kind === k ? null : k)}>
          <span>{TELL_LABELS[k]}</span><i aria-hidden="true" data-crowded={counts[k] >= reading.kindLine}>{Array.from({ length: Math.min(7, counts[k]) }, () => "●").join("")}</i>
          <b>{counts[k]}</b>
        </button>
      ))}</div>}
      {(original || state === "crowded") && <div className="fy-note__acts">{decision
        ? <Button disabled={disabled} onClick={() => onDecide("open")}>Reopen</Button>
        : <>{rewrite && <Button disabled={rewrite.disabled} onClick={rewrite.onPress}>Rewrite</Button>}<Button disabled={disabled} onClick={() => onDecide("intentional")}>Intentional</Button><Button disabled={disabled} onClick={() => onDecide("dismissed")}>Dismiss</Button></>}
      </div>}
      {onStop ? <Button onClick={onStop}>Stop check</Button> :
        onCheck && view?.range && !original && <Button disabled={!canCheck || waiting} onClick={onCheck}>Check again</Button>}
      {needsSave && view?.range && !original && !view.busy && <small>Save the passage to check these words.</small>}
    </> : <p>{changed ? "The chapter has changed since this check." : sparseReading(reading)}</p>)}
  </section>;
}
