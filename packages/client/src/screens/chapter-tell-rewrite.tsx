import { TELL_KINDS, TELL_LABELS, sha256Hex, type ChapterReview, type TellRewriteAttempt } from "@arke-studio/contracts";
import { Button } from "../components/ui.js";
import { marksIn, type PassageView } from "../lib/chapter-passage-checks.js";

export function rewriteForProposal(review: ChapterReview | null, proposalId: string | null) {
  if (!proposalId) return null;
  for (const [passageId, attempts] of Object.entries(review?.passageRewrites ?? {})) {
    const attempt = attempts.find(a => a.proposalId === proposalId);
    if (attempt) return { passageId, attempts, attempt };
  }
  return null;
}

export function rewriteBusy(attempt: TellRewriteAttempt | undefined) {
  return attempt?.state === "rewriting" || attempt?.state === "checking" || attempt?.state === "staging";
}

export function matchesRewriteBody(attempt: TellRewriteAttempt, body: string | null) {
  return body !== null && !!attempt.proposedBodyHash && attempt.proposedBodyHash === "sha256:" + sha256Hex(body);
}

export function rewriteVerdict(attempt: TellRewriteAttempt, matches: boolean) {
  if (!matches || attempt.checkError || !attempt.after || attempt.stillCrowded === undefined) return "Not checked";
  return attempt.stillCrowded ? "Still crowded" : "Under the line";
}

export function rewriteEvidenceLabel(attempt: TellRewriteAttempt, matches: boolean) {
  const verdict = rewriteVerdict(attempt, matches);
  if (verdict === "Not checked" || !attempt.after) return "AI tells · Not checked";
  const count = attempt.beforeIncludesDialogue ? `${attempt.after.count} in narration` : `${attempt.before.count} → ${attempt.after.count}`;
  return `AI tells ${count} · ${verdict.toLowerCase()}`;
}

/** A gate receipt identifies which saved version was actually accepted. A fresh stretch check
 * on the current text supersedes it. A partial or subsequently edited keep needs its own check. */
export function applyKeptRewrites(review: Pick<ChapterReview, "passageRewrites">, views: Map<string, PassageView>, version: number, text: string) {
  const accepted = new Map<string, TellRewriteAttempt>();
  let hash: string | undefined;
  for (const [id, attempts] of Object.entries(review.passageRewrites ?? {})) {
    const attempt = attempts.filter(a => a.kept && a.kept.version <= version).at(-1);
    const view = views.get(id);
    if (!view || !attempt || view.checkedReading || ["checking", "failed", "stopped"].includes(view.state)) continue;
    const sameRange = !!view.range && !!attempt.proposedStretchHash && "sha256:" + sha256Hex(view.range.text) === attempt.proposedStretchHash;
    if (attempt.kept?.all && (sameRange || (hash ??= "sha256:" + sha256Hex(text)) === attempt.proposedBodyHash)) {
      accepted.set(id, attempt);
      view.state = attempt.checkError || !attempt.after ? "changed" : attempt.stillCrowded ? "crowded" : "cleared";
      view.marks = [];
      if (attempt.after) { view.count = attempt.after; view.before = attempt.before; }
      if (sameRange && view.range && view.state === "crowded" && attempt.crowdedReading) {
        const reading = attempt.crowdedReading;
        view.checkedReading = reading;
        view.marks = marksIn(reading, view.range.text, view.range.start, reading.passages);
      }
    } else {
      view.state = view.range ? "changed" : "unlocated";
      if (view.range) view.marks = [{ start: view.range.start, end: view.range.end, changed: true, tells: [] }];
      if (attempt.kept?.all === false) view.detail = "Only some edits were kept. Check the saved passage again.";
    }
  }
  return accepted;
}

export function RewriteResult({ attempt, matches, onStop, partial = false }: {
  attempt: TellRewriteAttempt; matches: boolean; onStop?: () => void; partial?: boolean;
}) {
  const active = rewriteBusy(attempt);
  const phases: Partial<Record<TellRewriteAttempt["state"], string>> = { rewriting: "Rewriting…", checking: "Checking the rewrite…", staging: "Preparing tracked edits…", cancelled: "Rewrite stopped", failed: "Rewrite failed" };
  const verdict = rewriteVerdict(attempt, matches);
  const status = phases[attempt.state] ?? (partial ? "Changed" : attempt.kept?.all && verdict === "Under the line" ? "Cleared" : verdict);
  const measured = status === "Under the line" || status === "Still crowded" || status === "Cleared";
  return <section className="fy-rewrite-result" aria-label="Rewrite check">
    <strong role="status">{status}</strong>
    {attempt.tellKind && <small>Focus · {TELL_LABELS[attempt.tellKind]}</small>}
    {measured && attempt.after && <>
      {attempt.beforeIncludesDialogue && <p>Original reading included dialogue · {attempt.before.count} in {attempt.before.words} words</p>}
      <p>{attempt.beforeIncludesDialogue ? <><b>{attempt.after.count}</b> narration tells</> : <b>{attempt.before.count} → {attempt.after.count}</b>} in {attempt.after.words} words</p>
      <dl>{TELL_KINDS.filter(k => attempt.before.byKind[k] || attempt.after!.byKind[k]).map(k => {
        const added = attempt.newTells?.filter(tell => tell.kind === k).length ?? 0;
        return <div key={k}><dt>{TELL_LABELS[k]}</dt><dd>{!attempt.beforeIncludesDialogue && <>{attempt.before.byKind[k]} → </>}{attempt.after!.byKind[k]}</dd>{added > 0 && <dd>{added} new</dd>}</div>;
      })}</dl>
    </>}
    {status === "Not checked" && <p>{attempt.checkError ?? "These words have no matching completed reading."}</p>}
    {(attempt.state === "failed" || attempt.state === "cancelled") && attempt.detail && <p>{attempt.detail}</p>}
    {partial && <p>Only some edits were kept. Check the saved passage again.</p>}
    {active && onStop && <Button onClick={onStop}>Stop</Button>}
  </section>;
}

/** The tracked diff owns the markup. Only new evidence intersecting this insertion is painted,
 * preserving cross-kind overlaps and never extending an underline into unchanged/deleted words. */
export function markedInsertion(text: string, start: number, tells: NonNullable<TellRewriteAttempt["newTells"]> | undefined) {
  const end = start + text.length;
  const crossing = tells?.filter(tell => tell.start < end && start < tell.end);
  if (!crossing?.length) return text;
  const stops = [...new Set([start, end, ...crossing.flatMap(tell => [Math.max(start, tell.start), Math.min(end, tell.end)])])].sort((a,b) => a-b);
  return stops.slice(0, -1).map((from, i) => {
    const to = stops[i + 1]!, words = text.slice(from - start, to - start);
    const kinds = crossing.filter(tell => tell.start <= from && to <= tell.end).map(tell => TELL_LABELS[tell.kind]);
    return kinds.length ? <span key={from} className="fy-tell-mark fy-tell-mark--new" title={kinds.join(", ")}>{words}</span> : words;
  });
}
