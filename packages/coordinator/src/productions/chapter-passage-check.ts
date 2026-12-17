import { type ChapterReview, type ChapterReviewTarget, type PassageCheck, type ReviewTask, readTellStretch, resolveTellStretch, skillFor, skillLabel, tellPassageRange } from "@arke-studio/contracts";
import { sha256 } from "../world/text-files.js";
import type { WorldStore } from "../world/store.js";
import { captureReviewSource, type ChapterReviewDependencies, readChapterReview, saveChapterReview, tellsPrompt } from "./chapter-review.js";
import { hasChapterReviewResponse, newChapterReviewResponse, retainCompletedResponse, saveChapterReviewResponse } from "./chapter-review-response.js";
import { applyKeptPassageChecks } from "./chapter-tell-rewrite.js";

/** Called under the same per-chapter reservation as a whole review. Only the writer can start it. */
export async function checkChapterPassage(store: WorldStore, deps: ChapterReviewDependencies, target: ChapterReviewTarget,
  requestId: string, reviewId: string, passageId: string, baseHash: string, signal: AbortSignal): Promise<ChapterReview> {
  const review = await readChapterReview(store, target);
  const reading = review?.tells;
  const passage = reading?.passages.find(value => value.id === passageId);
  if (!review || review.id !== reviewId || review.status === "running" || !reading || !passage)
    throw new Error("Reopen the current passage note before checking it.");
  const task: ReviewTask = { id: `prose-${passageId}-${requestId}`, specialist: "prose", state: "running", images: [],
    skill: skillLabel(skillFor("chapter-prose-review", "chapter-review")!) };
  // The response record is written before dispatch. Even if another check has since replaced
  // the note, replaying an old request can never charge for a second reading.
  if (await hasChapterReviewResponse(store, review, task)) {
    const previous = review.passageChecks?.[passageId]?.task;
    if (previous?.id === task.id && previous.state === "running") {
      previous.state = "cancelled";
      previous.detail = "Passage check interrupted. Check again to retry.";
      await saveChapterReview(store, review);
    }
    deps.publish(target, review);
    return review;
  }
  const source = await captureReviewSource(store, target, signal, ["prose"]);
  if (source.chapter.hash !== baseHash) throw new Error("The chapter changed. Save and reopen the passage before checking.");
  await applyKeptPassageChecks(store, review, source.chapter.body);
  const bounds = tellPassageRange(review.body, reading, passage);
  const range = resolveTellStretch(review.body, source.chapter.body, bounds);
  if (!range) throw new Error("This passage can no longer be placed. Review the current chapter to find its passages.");
  const preflight = await deps.preflight?.(store, target, source, ["prose"]);
  if (preflight && !preflight.ready) throw new Error(preflight.models.map(route => route.reason).filter(Boolean).join(" "));
  const prompt = tellsPrompt(source, range.text);
  task.inputHash = sha256(prompt);
  const record = newChapterReviewResponse(review, task);
  const last = review.passageChecks?.[passageId];
  const check: PassageCheck = { text: range.text, before: last?.densest ?? last?.before ?? passage.densest, task };
  if (last?.text === range.text && last.decision) check.decision = last.decision;
  if (review.passageDecisions) {
    if (range.text === review.body.slice(bounds.start, bounds.end) && review.passageDecisions[passageId])
      check.decision = review.passageDecisions[passageId];
    delete review.passageDecisions[passageId];
    if (!Object.keys(review.passageDecisions).length) delete review.passageDecisions;
  }
  (review.passageChecks ??= {})[passageId] = check;
  const persist = async () => {
    review.updatedAt = new Date().toISOString();
    await saveChapterReview(store, review);
    deps.publish(target, structuredClone(review));
  };
  if (source.chapter.hash !== review.sourceHash) {
    review.stale = true;
    if (!review.staleReasons.includes("Chapter text or metadata changed.")) review.staleReasons.push("Chapter text or metadata changed.");
  }
  await saveChapterReviewResponse(store, review, task, record);
  await persist();
  try {
    signal.throwIfAborted();
    const answer = await deps.runner(store, preflight)({ specialist: "prose", prompt, images: [], retryInvalidJson: false,
      completedResponse: async text => {
        retainCompletedResponse(record, text);
        await saveChapterReviewResponse(store, review, task, record);
      } }, signal, async receipt => {
        Object.assign(task, receipt);
        Object.assign(record, { sessionId: task.sessionId, model: task.model, provider: task.provider });
        await saveChapterReviewResponse(store, review, task, record);
        await persist();
      });
    signal.throwIfAborted();
    if (!answer.tells) throw new Error("The prose reviewer returned no tells list.");
    record.answer = answer;
    await saveChapterReviewResponse(store, review, task, record);
    const result = readTellStretch(source.chapter.body, range, answer.tells, reading);
    check.reading = result.reading;
    check.densest = result.densest;
    task.state = "complete";
    task.completedAt = new Date().toISOString();
  } catch (error) {
    task.state = signal.aborted ? "cancelled" : "failed";
    task.detail = signal.aborted ? "Passage check stopped." : error instanceof Error ? error.message.slice(0, 1000) : "Passage check failed.";
  }
  await persist();
  return review;
}
