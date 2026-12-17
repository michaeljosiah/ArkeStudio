import {
  crowdedPassages, readingLeavesOutDialogue, resolveTellStretch, tellPassageRanges, tellStretches, tellStrip,
  type ChapterReview, type PlacedTell, type ReviewTells, type TellKind, type TellPassage, type TellStretch,
} from "@arke-studio/contracts";

type Range = { start: number; end: number };
export interface PassageMark extends Range {
  changed?: boolean;
  tells: Array<Range & { kind: TellKind }>;
}
export interface PassageView {
  state: "original" | "changed" | "unlocated" | "checking" | "failed" | "stopped" | "cleared" | "crowded";
  count: TellStretch;
  before?: TellStretch;
  comparable: boolean;
  busy: boolean;
  detail?: string;
  range: (Range & { text: string }) | null;
  marks: PassageMark[];
  checkedReading?: ReviewTells;
  decision?: "intentional" | "dismissed";
}

export function marksIn(reading: ReviewTells, text: string, origin: number, passages: readonly TellPassage[]): PassageMark[] {
  return passages.map(p => ({
    start: p.start + origin, end: p.end + origin,
    tells: reading.tells.filter(t => t.start >= p.start && t.end <= p.end && text.startsWith(t.quote, t.start))
      .map(t => ({ start: t.start + origin, end: t.end + origin, kind: t.kind })),
  }));
}

/** This summary drives only the working manuscript. The saved original chapter reading stays
 * available in the report. Exact manuscript words are necessary for a successful check to apply. */
export function manuscriptPassageViews(review: ChapterReview, live: string, originalRanges = review.tells && tellPassageRanges(review.body, review.tells)): Map<string, PassageView> {
  const views = new Map<string, PassageView>();
  const reading = review.tells;
  if (!reading || !originalRanges) return views;
  const comparable = readingLeavesOutDialogue(review.tasks.find(t => t.specialist === "prose")?.skill);
  for (const passage of reading.passages) {
    const old = originalRanges.get(passage.id);
    const range = old ? resolveTellStretch(review.body, live, old) : null;
    const check = review.passageChecks?.[passage.id];
    const busy = check?.task.state === "running" || check?.task.state === "pending";
    const same = range && old && range.text === review.body.slice(old.start, old.end);
    const checked = !!range && !!check && range.text === check.text;
    const view: PassageView = { state: range ? (same ? "original" : "changed") : "unlocated",
      range, marks: [], count: check?.densest ?? check?.before ?? passage.densest, comparable, busy };
    const originalDecision = review.passageDecisions?.[passage.id]?.decision;
    if (same && old && range) {
      view.count = passage.densest;
      view.marks = marksIn(reading, review.body, range.start - old.start, [passage]);
      if (originalDecision) view.decision = originalDecision;
    } else if (!old && review.body === live) {
      view.state = "original";
      view.marks = marksIn(reading, review.body, 0, [passage]);
      if (originalDecision) view.decision = originalDecision;
    } else if (range) {
      const mark = resolveTellStretch(review.body, live, passage) ?? range;
      view.marks = [{ start: mark.start, end: mark.end, changed: true, tells: [] }];
    }
    if (checked && check && range) {
      if (busy) view.state = "checking";
      else if (check.task.state === "complete" && check.reading && check.densest) {
        view.state = check.reading.passages.length ? "crowded" : "cleared";
        view.count = check.densest; view.before = check.before; view.checkedReading = check.reading;
        view.marks = marksIn(check.reading, check.text, range.start, check.reading.passages);
        if (check.decision) view.decision = check.decision.decision;
        else delete view.decision;
      } else {
        view.state = check.task.state === "cancelled" ? "stopped" : "failed";
        view.detail = check.task.detail ?? "No completed reading was recorded.";
      }
    } else if (busy) view.detail = "A check is running on earlier saved words.";
    views.set(passage.id, view);
  }
  return views;
}

/** Combine checked excerpts only when the original chapter accounts for every word between
 * them. Otherwise the strip is explicitly historical; the selected excerpt has its own result. */
export function manuscriptTellStrip(review: ChapterReview, live: string, ranges: Map<string, Range>, views: Map<string, PassageView>) {
  const original = review.tells!;
  const historical = { bars: original.strip, historical: true };
  const checked = Array.from(views.entries()).filter(([, view]) => view.checkedReading);
  if (!checked.length) return { bars: original.strip, historical: live !== review.body };
  const tells: PlacedTell[] = [];
  let oldEnd = 0, liveEnd = 0;
  const addOriginal = (end: number) => {
    for (const tell of original.tells) {
      if (tell.start < oldEnd || tell.start >= end) continue;
      const start = tell.start + liveEnd - oldEnd, finish = tell.end + liveEnd - oldEnd;
      if (live.slice(start, finish) !== review.body.slice(tell.start, tell.end)) return false;
      tells.push({ ...tell, start, end: finish });
    }
    return true;
  };
  for (const [id, view] of checked) {
    const old = ranges.get(id), now = view.range;
    if (!old || !now || !view.comparable || old.start < oldEnd || now.start < liveEnd ||
      review.body.slice(oldEnd, old.start) !== live.slice(liveEnd, now.start) || !addOriginal(old.start)) return historical;
    for (const tell of view.checkedReading!.tells) tells.push({ ...tell, start: tell.start + now.start, end: tell.end + now.start });
    oldEnd = old.end; liveEnd = now.end;
  }
  if (review.body.slice(oldEnd) !== live.slice(liveEnd) || !addOriginal(review.body.length)) return historical;
  const passages = crowdedPassages(tellStretches(live, tells, original.stretchWords), tells, original.line, original.kindLine);
  return { bars: tellStrip(live, tells, passages, original.stretchWords), historical: false };
}
