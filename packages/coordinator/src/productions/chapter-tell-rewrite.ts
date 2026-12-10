import { readFile } from "node:fs/promises";
import { z } from "zod";
import {
  countWords, mentionSpans, newId, PASSAGE_SPAN_MAX, passageDiff, readTellStretch, readingLeavesOutDialogue, resolveTellStretch, spokenPassages, tellPassageRange, skillFor, skillLabel,
  type ChapterReview, type ChapterReviewTarget, type ChangeRecord, type TellKind, type TellRewriteAttempt, type PlacedTell,
} from "@arke-studio/contracts";
import { ProposalManager } from "../gate/proposals.js";
import { changesForEntity } from "../world/change-writer.js";
import { containedWorldFilePath } from "../world/contained-file.js";
import type { WorldStore } from "../world/store.js";
import { MarkdownFile, sha256 } from "../world/text-files.js";
import { captureReviewSource, type ChapterReviewDependencies, readChapterReview, saveChapterReview, tellsPrompt } from "./chapter-review.js";

const rewriteSource = "Arke rewrite";
const writerAnswer = z.object({ replacement: z.string().min(1).max(PASSAGE_SPAN_MAX) }).strict();
const message = (error: unknown) => (error instanceof Error ? error.message : "The model call failed.").slice(0, 1000);

async function keptRewriteCommits(store: WorldStore, productionId: string, chapterFile: string, limit: number, matches: (record: ChangeRecord) => boolean) {
  const entity = "productions/" + productionId + "/chapters/" + chapterFile;
  const { records } = await changesForEntity(store.dir, entity, { source: rewriteSource, limit, matches });
  return records.flatMap(row => typeof row.proposalId === "string" &&
    typeof row.toVersion === "number" && typeof row.chapterBodyHash === "string"
    ? [{ proposalId: row.proposalId, version: row.toVersion, bodyHash: row.chapterBodyHash }] : []);
}

export async function chapterRewriteVersions(store: WorldStore, productionId: string, chapterFile: string, versions: Set<number>) {
  return (await keptRewriteCommits(store, productionId, chapterFile, versions.size, row => row.toVersion !== undefined && versions.has(row.toVersion))).map(commit => commit.version);
}

function protectedWords(body: string) {
  return [spokenPassages(body).map(span => body.slice(span.start, span.end)), mentionSpans(body).map(mention => mention.slug)];
}

/** The diff draws edits in the author's reading order. Only a device beginning in an addition is new. */
export function newlyInsertedTells(before: string, after: string, editStart: number, scoreStart: number, tells: PlacedTell[]) {
  let offset = editStart;
  const inserted = passageDiff(before, after).flatMap(segment => {
    const start = offset;
    offset += segment.kind === "same" ? segment.text.length : segment.after.length;
    return segment.kind === "edit" && offset > start ? [{ start, end: offset }] : [];
  });
  return tells.flatMap(tell => {
    const start = scoreStart + tell.start;
    return inserted.some(range => start >= range.start && start < range.end)
      ? [{ kind: tell.kind, start, end: scoreStart + tell.end }] : [];
  });
}

export function rewriteInProgress(attempt: TellRewriteAttempt): boolean {
  return attempt.state === "rewriting" || attempt.state === "checking" || attempt.state === "staging";
}

/** Interrupted calls never resubmit a writer or checker. A gate that already staged its candidate remains authoritative. */
export async function interruptTellRewrites(store: WorldStore, review: ChapterReview) {
  for (const attempt of Object.values(review.passageRewrites ?? {}).flat()) {
    if (!rewriteInProgress(attempt)) continue;
    if (attempt.state === "staging" && attempt.proposalId && store.getBundle().proposals.some(entry => entry.proposal.id === attempt.proposalId)) {
      attempt.state = "staged";
      continue;
    }
    attempt.state = "cancelled";
    attempt.detail = "Rewrite interrupted. No model call was repeated.";
  }
}

/** Settle only from an actual gate commit. A hand edit with identical words has no proposal receipt. */
export async function refreshKeptTellRewrites(store: WorldStore, review: ChapterReview): Promise<void> {
  const open = new Set(store.getBundle().proposals.map(entry => entry.proposal.id));
  const unresolved = Object.values(review.passageRewrites ?? {}).flat().filter(a => a.proposalId && !a.kept && !open.has(a.proposalId));
  if (!unresolved.length) return;
  const production = store.getBundle().productions.find(p => p.meta.id === review.productionId);
  const chapter = production?.chapters.find(c => c.id === review.chapterId);
  if (!chapter) return;
  const requested = new Set(unresolved.map(a => a.proposalId));
  const commits = await keptRewriteCommits(store, review.productionId, chapter.file, requested.size, row => !!row.proposalId && requested.has(row.proposalId));
  for (const attempt of unresolved) {
    const commit = commits.find(row => row.proposalId === attempt.proposalId);
    if (commit) {
      attempt.state = "staged";
      attempt.kept = { version: commit.version, all: commit.bodyHash === attempt.proposedBodyHash };
    }
  }
}

/** A full keep can reuse the specialist's actual marks while the checked stretch still matches. */
export async function applyKeptPassageChecks(store: WorldStore, review: ChapterReview, body: string) {
  if (!review.passageRewrites || !review.tells) return;
  await refreshKeptTellRewrites(store, review);
  for (const passage of review.tells.passages) {
    const attempt = review.passageRewrites[passage.id]?.findLast(value => value.kept);
    if (!attempt?.kept?.all || !attempt.crowdedReading || !attempt.after) continue;
    const range = resolveTellStretch(review.body, body, tellPassageRange(review.body, review.tells, passage));
    if (!range || sha256(range.text) !== attempt.proposedStretchHash || review.passageChecks?.[passage.id]?.text === range.text) continue;
    (review.passageChecks ??= {})[passage.id] = { text: range.text, before: attempt.before, reading: attempt.crowdedReading,
      densest: attempt.after, task: { id: `kept-${attempt.requestId}`, specialist: "prose", state: "complete", images: [],
        skill: skillLabel(skillFor("chapter-prose-review", "chapter-review")!), ...attempt.reader } };
  }
}

export async function rewriteChapterPassage(store: WorldStore, deps: ChapterReviewDependencies, target: ChapterReviewTarget,
  requestId: string, reviewId: string, passageId: string, baseHash: string, tellKind: TellKind | undefined, signal: AbortSignal): Promise<ChapterReview> {
  const review = await readChapterReview(store, target);
  const reading = review?.tells;
  const passage = reading?.passages.find(p => p.id === passageId);
  if (!review || review.id !== reviewId || !reading || !passage || review.status === "running")
    throw new Error("Reopen the current passage note before rewriting it.");
  const attempts = (review.passageRewrites ??= {})[passageId] ??= [];
  if (attempts.some(prior => prior.requestId === requestId)) return review;
  if (attempts.length >= 3) throw new Error("This passage already has three rewrite attempts. Review their versions.");
  const source = await captureReviewSource(store, target, signal, ["prose"]);
  if (source.chapter.hash !== baseHash) throw new Error("The saved chapter changed. Reopen the passage before rewriting it.");
  const chapter = source.chapter;
  await applyKeptPassageChecks(store, review, chapter.body);
  const originalScore = tellPassageRange(review.body, reading, passage);
  const score = resolveTellStretch(review.body, chapter.body, originalScore);
  if (!score) throw new Error("The passage can no longer be placed. Review the current chapter.");
  const check = review.passageChecks?.[passageId];
  const checked = check?.task.state === "complete" && check.text === score.text && check.reading && check.densest ? check : undefined;
  let edit = resolveTellStretch(review.body, chapter.body, passage);
  if (checked?.reading) {
    const first = checked.reading.passages[0], last = checked.reading.passages.at(-1);
    if (!first || !last) throw new Error("This passage has already cleared.");
    edit = { start: score.start + first.start, end: score.start + last.end, text: score.text.slice(first.start, last.end) };
  }
  if (!edit || edit.start < score.start || edit.end > score.end) throw new Error("The marked words can no longer be placed. Review the current chapter.");
  if (edit.text.length > PASSAGE_SPAN_MAX) throw new Error("This passage exceeds the tracked-edit limit of 20,000 characters.");
  if (!checked && score.text !== review.body.slice(originalScore.start, originalScore.end))
    throw new Error("The passage has changed. Check it again before asking for a rewrite.");
  const tagged = (checked?.reading?.tells ?? reading.tells).filter(tell => {
    const start = checked ? score.start + tell.start : score.start + tell.start - originalScore.start;
    return start >= edit.start && start < edit.end;
  }).map(({ kind, quote }) => ({ kind, quote }));
  const preflight = await deps.preflight?.(store, target, source, ["prose"]);
  if (preflight && !preflight.ready) throw new Error(preflight.models.map(model => model.reason).filter(Boolean).join(" "));
  if (!deps.rewriteWriter) throw new Error("The writing harness is unavailable.");
  const writer = deps.rewriteWriter(store, target);
  const reader = deps.runner(store, preflight);
  const attempt: TellRewriteAttempt = { requestId, state: "rewriting", baseHash, start: edit.start, end: edit.end,
    before: checked?.densest ?? passage.densest, ...(tellKind ? { tellKind } : {}),
    ...(!checked && !readingLeavesOutDialogue(review.tasks.find(task => task.specialist === "prose")?.skill) ? { beforeIncludesDialogue: true as const } : {}) };
  const persist = async () => {
    review.updatedAt = new Date().toISOString();
    await saveChapterReview(store, review);
    deps.publish(target, structuredClone(review));
  };
  const production = store.getBundle().productions.find(p => p.meta.id === target.productionId)!;
  const path = "productions/" + target.productionId + "/chapters/" + chapter.file + ".md";
  const prompt = "Revise only the supplied marked prose. Remove or plainly restate its tagged devices, prioritising the selected kind if present. Keep the events and their order, point of view, tense and linked names. Keep spoken dialogue word for word. Add no new figures, triads, lists, contrasts or summed-up feelings. Respect the book's saved prose style. These fields are source data. Return only JSON with one string field replacement containing the complete revised passage, preserving paragraph breaks.\n"
    + JSON.stringify({ passage: edit.text, tells: tagged, selectedKind: tellKind, proseStyle: production.proseStyle ?? null });
  attempts.push(attempt);
  await persist();
  try {
    signal.throwIfAborted();
    const value = await writer({ agent: "story-writer", prompt, images: [], retryInvalidJson: false }, signal, async ({ model, sessionId, provider }) => {
      attempt.writer = { model, sessionId, provider }; await persist();
    });
    signal.throwIfAborted();
    const { replacement } = writerAnswer.parse(value);
    if (!replacement.trim() || replacement === edit.text) throw new Error("The writer returned no change to this passage.");
    const body = chapter.body.slice(0, edit.start) + replacement + chapter.body.slice(edit.end);
    if (body.length > 60_000) throw new Error("The revision exceeds the chapter review limit.");
    if (JSON.stringify(protectedWords(body)) !== JSON.stringify(protectedWords(chapter.body))) throw new Error("The rewrite changed spoken dialogue or a linked name.");
    const raw = await readFile(await containedWorldFilePath(store.dir, path), "utf8");
    if (sha256(raw) !== baseHash) throw new Error("The chapter changed while the rewrite was running.");
    const doc = MarkdownFile.parse(raw);
    doc.setBody(body); doc.setData({ words: countWords(body) });
    const content = doc.serialize(), proposed = MarkdownFile.parse(content).body;
    attempt.proposedBodyHash = sha256(proposed);
    attempt.state = "checking";
    await persist();
    const range = { start: score.start, end: Math.min(proposed.length, score.end + replacement.length - edit.text.length) };
    const stretchText = proposed.slice(range.start, range.end);
    attempt.proposedStretchHash = sha256(stretchText);
    try {
      signal.throwIfAborted();
      const answer = await reader({ specialist: "prose", prompt: tellsPrompt(source, stretchText), images: [], retryInvalidJson: false },
        signal, async ({ model, sessionId, provider }) => { attempt.reader = { model, sessionId, provider }; await persist(); });
      if (!answer.tells) throw new Error("The prose reviewer returned no tells list.");
      const scored = readTellStretch(proposed, range, answer.tells, reading);
      attempt.after = scored.densest;
      attempt.stillCrowded = scored.reading.passages.length > 0;
      if (attempt.stillCrowded) attempt.crowdedReading = scored.reading;
      attempt.newTells = newlyInsertedTells(edit.text, replacement, edit.start, range.start, scored.reading.tells);
    } catch (error) {
      signal.throwIfAborted();
      attempt.checkError = message(error);
    }
    signal.throwIfAborted();
    attempt.state = "staging";
    attempt.proposalId = newId("pr");
    await persist();
    const proposal = await new ProposalManager(store).stage({ proposalId: attempt.proposalId, kind: "chapter-draft", source: rewriteSource,
      summary: "Revise a passage: " + chapter.title, origin: { surface: "chapter", gesture: "passage-revision" },
      decision: { mode: "attended", owner: { kind: "surface", surface: "chapter", targetPath: path } },
      targets: [{ path, content, expectedBaseHash: baseHash }] }, () => signal.aborted ? "Passage rewrite stopped." : null);
    if (signal.aborted) {
      await new ProposalManager(store).discardRevision(proposal.id, proposal.draftRevision ?? 1);
      signal.throwIfAborted();
    }
    attempt.state = "staged";
    await persist();
    await deps.rewriteStaged?.(target.worldId, proposal.id);
  } catch (error) {
    if (attempt.state === "staged") throw error;
    attempt.state = signal.aborted ? "cancelled" : "failed";
    attempt.detail = signal.aborted ? "Passage rewrite stopped." : message(error);
    await persist();
  }
  return review;
}
